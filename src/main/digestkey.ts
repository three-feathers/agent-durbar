/**
 * Spec 114 FR-025 (T014, review round 2): the per-install key of the `firstSent` digests. A digest is HMAC-SHA256 under this key (first 64 bits), so a digest in
 * `durbar-folders.json` cannot be used to confirm a guess at the rules text by someone who has that file alone. One small file in userData (64 hex characters),
 * written 0600 on macOS and Linux (on Windows the userData folder's permissions apply) through the shared atomic write (`atomicwrite.ts`), read through `readSameFile` (no link followed, capped, identity checked). Never logged, exported or sent
 * over IPC. A missing, malformed, oversized, linked or non-regular file draws a new key that is written; a busy, changing, swapped (replaced between the `lstat` and the open) or otherwise unreadable file is kept and this run uses a key in memory only. Records made under another key match nothing: the history gate strips nothing, and the rules never go again (`has` is true for any record).
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { atomicWriteSync } from './atomicwrite';
import { readSameFile } from './samefileread';

const KEY_FILE_RE = /^[0-9a-f]{64}\s*$/;
export interface DigestKeyDeps { fs?: typeof fs; rand?: () => Buffer; write?: (file: string, text: string) => void }

/**
 * The key of this install: read from `file`, else drawn and written. A new file is written only when the read says the file is `missing`, a link (`link`, `links`), too big, not a regular file or its text
 * is malformed (a directory in its place makes the rename fail: the run key is used); on any other failure (`error`, `changing`, a throw) a key is drawn for this run only and NOTHING is written, so a transient read error
 * (a busy file, a virus scanner) cannot destroy a good key. A key that cannot be written still serves this run (records made under it match nothing after a restart).
 */
export function loadDigestKey(file: string, deps: DigestKeyDeps = {}): Buffer {
  const f = deps.fs ?? fs;
  const first = readKey(f, file);
  if (first.key) return first.key;
  const key = (deps.rand ?? ((): Buffer => randomBytes(32)))();
  if (!first.mayWrite) return key;
  try {
    f.mkdirSync(path.dirname(file), { recursive: true });
    (deps.write ?? ((p: string, t: string): void => atomicWriteSync(p, t, undefined, { mode: 0o600 })))(file, key.toString('hex'));
  } catch { return key; /* kept in memory for this run: a directory in the way makes the rename fail */ }
  // two processes may each have written: the key on disk now is the install's (an unreadable read-back keeps this run's key)
  const back = readKey(f, file).key;
  return back ?? key;
}

/**
 * One read of the key file: the key when it is there and well formed, else whether a new file may be written. It is `readSameFile` (`samefileread.ts`, FR-031): `lstat` first, so a link,
 * a FIFO or a directory is never opened (a link is `link`, replaced: the rename swaps the link entry and never writes through it; this is the only link guard where there is no
 * `O_NOFOLLOW`, Windows), then the capped no-follow read, and the opened file must be the one `lstat` saw (device and inode); a file swapped in between is `vetoed`: transient, nothing is written
 * and this run's key serves. `[KNOWN GAP]` only the last path part is guarded, as in `samefileread.ts`: a parent folder swapped for a link needs write access to userData.
 */
function readKey(f: typeof fs, file: string): { key?: Buffer; mayWrite: boolean } {
  try {
    const r = readSameFile(file, 256, f);
    if (r.ok) {
      const text = r.buf.toString('utf8');
      return KEY_FILE_RE.test(text) ? { key: Buffer.from(text.trim(), 'hex'), mayWrite: false } : { mayWrite: true }; // malformed: replaced
    }
    return { mayWrite: r.code === 'missing' || r.code === 'link' || r.code === 'links' || r.code === 'too-big' || r.code === 'not-file' };
  } catch { return { mayWrite: false }; }
}
