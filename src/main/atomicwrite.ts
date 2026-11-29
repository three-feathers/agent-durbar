/*
 * Spec 060 FR-482 (#1620): the one atomic file write the stores in src/main share. A temp file beside the target (created new, never
 * followed through a planted link), the bytes flushed to disk, a rename over the target (one retry on Windows when a virus scanner or
 * indexer holds the file), the folder flushed on POSIX (best effort), the temp file removed on any failure. A failure leaves the old
 * file whole. No Electron import, no logging (the stores hold prompts, keys and session data), no shell, no path built from user text:
 * the caller passes the target; the temp name is the target plus a pid, random hex and `.tmp`, or a name the caller fixes.
 * The calls go through `AtomicIo`, so a store's own test double (an in-memory file system, a failing rename) still fits.
 */
import * as nodeFs from 'fs';
import * as crypto from 'crypto';
import * as path from 'path';

export interface AtomicIo {
  /** Creates `tmp` NEW (fails when it exists), writes all of `data`, flushes it to disk (best effort); `mode` applies at creation. */
  writeNew(tmp: string, data: string | Buffer, mode: number): void;
  renameSync(from: string, to: string): void;
  rmSync(p: string, opts: { force: true }): void;
  /** Flushes the folder after the rename (POSIX; best effort). Absent: not flushed (Windows has no folder flush). */
  flushDir?(dir: string): void;
  platform: NodeJS.Platform;
  /** A short blocking pause (the Windows rename retry); injected so a test does not wait. */
  pause(ms: number): void;
}

export interface AtomicOptions {
  /** File mode of the new file; default 0o600 (owner only). */
  mode?: number;
  /** A fixed temp name, for a store that removes a dead process's leftovers by name. Default: `<file>.<pid>.<random hex>.tmp`. */
  tmp?: string;
  /** Runs after the temp file is written and before the rename; a throw stops the write, removes the temp file and is rethrown. */
  beforeRename?: () => void;
}

/** What `nodeAtomicIo` needs from `fs`; a store's own narrower fs fits. */
export type AtomicFs = Pick<typeof nodeFs, 'openSync' | 'writeSync' | 'fsyncSync' | 'closeSync' | 'renameSync' | 'rmSync'> & { fchmodSync?: typeof nodeFs.fchmodSync };

export const pauseSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** `AtomicIo` over `node:fs` (or a subset of it). On POSIX the file mode is set exactly (the umask cannot take bits away). */
export function nodeAtomicIo(fs: AtomicFs = nodeFs, platform: NodeJS.Platform = process.platform, pause: (ms: number) => void = pauseSync): AtomicIo {
  return {
    platform,
    pause,
    renameSync: (a, b) => fs.renameSync(a, b),
    rmSync: (p, o) => fs.rmSync(p, o),
    writeNew(tmp, data, mode) {
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
      const fd = fs.openSync(tmp, 'wx', mode);
      try {
        let off = 0;
        while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
        if (platform !== 'win32' && fs.fchmodSync) fs.fchmodSync(fd, mode);
        try { fs.fsyncSync(fd); } catch { /* best effort */ }
      } finally {
        fs.closeSync(fd);
      }
    },
    flushDir: platform === 'win32' ? undefined : (dir) => {
      const fd = fs.openSync(dir, 'r');
      try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
    },
  };
}

/** Windows: a rename that fails with EPERM, EBUSY or EACCES is tried once more after 200 ms; any other failure, or any other OS, throws at once. */
export function renameRetrying(io: Pick<AtomicIo, 'renameSync' | 'platform' | 'pause'>, from: string, to: string): void {
  try {
    io.renameSync(from, to);
  } catch (e) {
    const code = (e as { code?: string } | null)?.code ?? '';
    if (io.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(code)) {
      io.pause(200);
      io.renameSync(from, to);
    } else throw e;
  }
}

export const tempNameFor = (file: string, pid: number = process.pid): string => `${file}.${pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

/** Writes `data` to `file` through a temp file and a rename. Throws on failure (after removing the temp file); the old file is then as it was. */
export function atomicWriteSync(file: string, data: string | Buffer, io: AtomicIo = nodeAtomicIo(), opts: AtomicOptions = {}): void {
  const tmp = opts.tmp ?? tempNameFor(file);
  try {
    if (opts.tmp !== undefined) io.rmSync(tmp, { force: true }); // a leftover keeps its own mode (or is a link): always create a new one
    io.writeNew(tmp, data, opts.mode ?? 0o600);
    opts.beforeRename?.();
    renameRetrying(io, tmp, file);
  } catch (e) {
    try { io.rmSync(tmp, { force: true }); } catch { /* nothing to clean */ }
    throw e;
  }
  try { io.flushDir?.(path.dirname(file)); } catch { /* best effort: the file is renamed; only a power cut could lose the new name */ }
}
