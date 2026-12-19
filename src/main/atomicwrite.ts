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
  /** For the stale-temp sweep of default (random) temp names; absent: no sweep. */
  readdirSync?(dir: string): string[];
  /** Whether a process id is running; absent: no sweep. */
  alive?(pid: number): boolean;
}

export interface AtomicOptions {
  /** File mode of the new file; default 0o600 (owner only). */
  mode?: number;
  /** A fixed temp name, for a store that removes a dead process's leftovers by name. Default: `<file>.<pid>.<random hex>.tmp`. */
  tmp?: string;
  /** Runs after the temp file is written and before the rename, and again before the Windows retry (FR-516); a throw stops the write, removes the temp file and is rethrown. */
  beforeRename?: () => void;
}

/** What `nodeAtomicIo` needs from `fs`; a store's own narrower fs fits. */
export type AtomicFs = Pick<typeof nodeFs, 'openSync' | 'writeSync' | 'fsyncSync' | 'closeSync' | 'renameSync' | 'rmSync'> & { unlinkSync?: typeof nodeFs.unlinkSync; chmodSync?: typeof nodeFs.chmodSync; lstatSync?: (p: string) => { isDirectory(): boolean }; fchmodSync?: typeof nodeFs.fchmodSync; readdirSync?: (dir: string) => string[] };

/** What `unlinkFile` needs from `fs`. */
export type UnlinkFs = { unlinkSync: (p: string) => void; chmodSync?: (p: string, mode: number) => void; lstatSync?: (p: string) => { isFile(): boolean } };

/**
 * Removes one file or link, never a folder's content: a missing file is fine (ENOENT, by its code). Windows: a read-only file (a temp made from a
 * 0o400 target) may refuse the unlink with EPERM or EACCES; then the flag is cleared (`chmod 0o666`, only when `lstat` says a plain file: not a folder, link or FIFO)
 * and the unlink is tried ONCE more; a second failure is thrown like any other (the cleanup paths swallow it). The retry is a fallback: on the
 * windows-latest runner the plain unlink of a 0o400 file succeeded (test-atomicwrite logs `unlinkFile: win32 read-only: plain unlink ok` or `chmod fallback used`).
 */
export function unlinkFile(fs: UnlinkFs, platform: NodeJS.Platform, p: string): void {
  const once = (): void => { try { fs.unlinkSync(p); } catch (e) { if ((e as NodeJS.ErrnoException)?.code !== 'ENOENT') throw e; } };
  try { once(); } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code ?? '';
    if (platform !== 'win32' || !['EPERM', 'EACCES'].includes(code) || !fs.chmodSync) throw e;
    try {
      if (!fs.lstatSync?.(p).isFile()) throw e; // only a plain file: chmod follows a link (it would clear the TARGET's flag), a folder or FIFO is none of our business
      fs.chmodSync(p, 0o666);
    } catch { throw e; }
    once();
  }
}

/** Whether a process with this id runs now (EPERM: it runs, as another user). Works on Windows, macOS and Linux. The one copy (crashmarker re-exports it). */
export function pidAlive(pid: number, kill: (pid: number, sig: 0) => unknown = (p, sig) => process.kill(p, sig)): boolean {
  try {
    kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException)?.code === 'EPERM';
  }
}

export const pauseSync = (ms: number): void => { Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms); };

/** `AtomicIo` over `node:fs` (or a subset of it). On POSIX the file mode is set exactly (the umask cannot take bits away). */
export function nodeAtomicIo(fs: AtomicFs = nodeFs, platform: NodeJS.Platform = process.platform, pause: (ms: number) => void = pauseSync): AtomicIo {
  return {
    platform,
    pause,
    readdirSync: fs.readdirSync ? (d) => fs.readdirSync!(d) : undefined,
    alive: (pid) => pidAlive(pid),
    renameSync: (a, b) => fs.renameSync(a, b),
    // unlink, never rmSync: a folder swapped in between a check and the removal must not be emptied (Node's rmSync falls back to a recursive rmdir);
    // a missing file is fine (ENOENT, named here, not `force`); a store's own narrower fs without unlinkSync (a test double) keeps its rmSync
    rmSync: (p, o) => {
      if (!fs.unlinkSync) return fs.rmSync(p, o);
      unlinkFile(fs as UnlinkFs, platform, p);
    },
    writeNew(tmp, data, mode) {
      const buf = typeof data === 'string' ? Buffer.from(data, 'utf8') : data;
      const fd = fs.openSync(tmp, 'wx', mode);
      try {
        let off = 0;
        while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off);
        if (platform !== 'win32' && fs.fchmodSync) { try { fs.fchmodSync(fd, mode); } catch { /* best effort: FAT, exFAT and some SMB mounts refuse chmod; the creation mode already applies */ } }
        try { fs.fsyncSync(fd); } catch { /* best effort */ }
      } finally {
        fs.closeSync(fd);
      }
    },
    flushDir: platform === 'win32' ? undefined : (dir) => flushDirSync(fs, dir),
  };
}

/**
 * FR-519: flushes a folder, never blocking. The folder can be swapped for a FIFO (or a link) between the rename and here; a plain read open of a FIFO waits for a writer and would freeze the main process.
 * O_NONBLOCK returns at once, O_NOFOLLOW refuses a link, O_DIRECTORY (where defined) refuses a non-folder with ENOTDIR; every error is swallowed (best effort, as the flush always was).
 * The one copy: `nodeAtomicIo().flushDir` and the world store's folder flushes (FR-520) call it. Where the OS defines none of the three flags (Windows) the open is a plain O_RDONLY.
 */
export function flushDirSync(fs: Pick<typeof nodeFs, 'openSync' | 'fsyncSync' | 'closeSync'>, dir: string): void {
  const k = nodeFs.constants;
  let fd = -1;
  try {
    fd = fs.openSync(dir, k.O_RDONLY | (k.O_NONBLOCK ?? 0) | (k.O_NOFOLLOW ?? 0) | (k.O_DIRECTORY ?? 0));
    try { fs.fsyncSync(fd); } catch { /* best effort: EINVAL on a FIFO or a file system without folder fsync */ }
  } catch { /* best effort: a missing, swapped or unreadable folder */ } finally {
    if (fd >= 0) { try { fs.closeSync(fd); } catch { /* best effort */ } }
  }
}

/** Windows: a rename that fails with EPERM, EBUSY or EACCES is tried once more after 200 ms; any other failure, or any other OS, throws at once. `before` (the caller's pre-rename check) runs again after the pause, right before the retry (FR-516): a throw there stops it. */
export function renameRetrying(io: Pick<AtomicIo, 'renameSync' | 'platform' | 'pause'>, from: string, to: string, before?: () => void): void {
  try {
    io.renameSync(from, to);
  } catch (e) {
    const code = (e as { code?: string } | null)?.code ?? '';
    if (io.platform === 'win32' && ['EPERM', 'EBUSY', 'EACCES'].includes(code)) {
      io.pause(200);
      before?.();
      io.renameSync(from, to);
    } else throw e;
  }
}

export const tempNameFor = (file: string, pid: number = process.pid): string => `${file}.${pid}.${crypto.randomBytes(6).toString('hex')}.tmp`;

const swept = new Set<string>();
const MAX_SWEEP = 1000;
/**
 * Removes `<name>.<pid>.<12 hex>.tmp` files of dead processes beside `file` (a crash between create and rename leaves one; the MCP store's
 * holds its document). Never our own pid or a running one, only that exact shape, only a file or link (never a folder). The whole folder listing is looked at, and at most MAX_SWEEP matching leftovers are removed per call (the rest at the next start). Once per file per process.
 */
export function sweepStaleTemps(file: string, io: Pick<AtomicIo, 'readdirSync' | 'alive' | 'rmSync'>, ownPid: number = process.pid): void {
  if (!io.readdirSync || !io.alive || swept.has(file)) return;
  swept.add(file);
  try {
    const dir = path.dirname(file), base = path.basename(file) + '.';
    let removed = 0;
    for (const name of io.readdirSync(dir)) {
      const m = name.startsWith(base) && name.endsWith('.tmp') ? /^([1-9][0-9]{0,9})\.[0-9a-f]{12}$/.exec(name.slice(base.length, -4)) : null;
      const pid = m ? Number(m[1]) : 0;
      if (!m || pid === ownPid || io.alive(pid)) continue;
      try { io.rmSync(path.join(dir, name), { force: true }); } catch { /* a folder or a held file: kept */ }
      if (++removed >= MAX_SWEEP) break;
    }
  } catch { /* no folder yet */ }
}

/** Writes `data` to `file` through a temp file and a rename. Throws on failure (after removing the temp file); the old file is then as it was. */
export function atomicWriteSync(file: string, data: string | Buffer, io: AtomicIo = nodeAtomicIo(), opts: AtomicOptions = {}): void {
  if (opts.tmp === undefined) sweepStaleTemps(file, io);
  const tmp = opts.tmp ?? tempNameFor(file);
  try {
    if (opts.tmp !== undefined) io.rmSync(tmp, { force: true }); // a leftover keeps its own mode (or is a link): always create a new one
    io.writeNew(tmp, data, opts.mode ?? 0o600);
    opts.beforeRename?.();
    renameRetrying(io, tmp, file, opts.beforeRename);
  } catch (e) {
    try { io.rmSync(tmp, { force: true }); } catch { /* nothing to clean */ }
    throw e;
  }
  try { io.flushDir?.(path.dirname(file)); } catch { /* best effort: the file is renamed; only a power cut could lose the new name */ }
}
