/**
 * Spec 114 FR-025 (T014, review round 2): the per-install key of the `firstSent` digests. A digest is HMAC-SHA256 under this key (first 64 bits), so a digest in
 * `durbar-folders.json` cannot be used to confirm a guess at the rules text by someone who has that file alone. One small file in userData (64 hex characters),
 * written 0600 on macOS and Linux (on Windows the userData folder's permissions apply) through the shared atomic write (`atomicwrite.ts`), read without following links and capped (`readCapped`, as `notesent.ts`). Never logged, exported or sent
 * over IPC. A missing, unreadable or malformed file draws a new key: records made under the old one match nothing (the history gate strips nothing, the rules go once more).
 */
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { readCapped } from '../shared/cappedread';
import { atomicWriteSync } from './atomicwrite';
import { memoryGitFlags } from './memorygit';

const KEY_FILE_RE = /^[0-9a-f]{64}\s*$/;
export interface DigestKeyDeps { fs?: typeof fs; rand?: () => Buffer; write?: (file: string, text: string) => void }

/**
 * The key of this install: read from `file`, else drawn and written. A new file is written only when the read says the file is `missing`, a link (`link`, `links`) or its text
 * is malformed; on any other failure (`error`, `changing`, `too-big`, `not-file`, a throw) a key is drawn for this run only and NOTHING is written, so a transient read error
 * (a busy file, a virus scanner) cannot destroy a good key. A key that cannot be written still serves this run (records made under it match nothing after a restart).
 */
export function loadDigestKey(file: string, deps: DigestKeyDeps = {}): Buffer {
  const f = deps.fs ?? fs;
  let mayWrite = false;
  try {
    const r = readCapped(f, memoryGitFlags(f.constants), file, 256);
    if (r.ok) {
      const text = r.buf.toString('utf8');
      if (KEY_FILE_RE.test(text)) return Buffer.from(text.trim(), 'hex');
      mayWrite = true; // malformed
    } else mayWrite = r.code === 'missing' || r.code === 'link' || r.code === 'links';
  } catch { mayWrite = false; }
  const key = (deps.rand ?? ((): Buffer => randomBytes(32)))();
  if (!mayWrite) return key;
  try {
    f.mkdirSync(path.dirname(file), { recursive: true });
    (deps.write ?? ((p: string, t: string): void => atomicWriteSync(p, t, undefined, { mode: 0o600 })))(file, key.toString('hex'));
  } catch { /* kept in memory for this run */ }
  return key;
}
