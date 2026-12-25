/**
 * Spec 083 T041 (FR-050..FR-054, issue 699): the `.durbar/notes/notes.md` mirror in main (`src/main/notesfile.ts`), its import into the
 * store and the switch gate in `NotesOps`. `npm run test:notesfile`. Real temp folders under the OS temp folder and a counting fake
 * `fs` that can swap files between two checks; the FIFO cases run in a child process with a time limit, so a blocking open fails
 * this suite instead of hanging it. No Electron, no git process, no credits. Fake secrets are built at run time (push protection).
 */
import * as assert from 'assert';
import * as nodeFs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { createHash } from 'crypto';
import { execFileSync, spawnSync } from 'child_process';
import type { AgentInfo } from '../src/shared/api';
import { CUT_LINE, NOTES_LIMITS, type Note } from '../src/shared/notes';
import { NOTES_MD_UNREADABLE, parseNotesMd, writeNotesMd } from '../src/shared/notesmd';
import { readCapped } from '../src/shared/cappedread';
import { COUNT_UNREADABLE, NotesFile, syncNotesFile, type NotesFileFs } from '../src/main/notesfile';
import { NotesStore } from '../src/main/notesstore';
import { NotesOps } from '../src/main/notesops';

const GH = 'gh' + 'p_' + 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5';
const KNOWN = 'plain-' + 'folder-value-42';
const posix = process.platform !== 'win32';
// the real path of the temp root (macOS: /var is a link to /private/var; Windows: 8.3 short names like RUNNER~1), so the paths the
// tests build are the same ones the module sees after its own realpath, on every OS
const realOf = (p: string): string => (nodeFs.realpathSync.native ?? nodeFs.realpathSync)(p);
const root = realOf(nodeFs.mkdtempSync(path.join(os.tmpdir(), 'durbar-notesfile-')));
let seq = 0;
const fresh = (name = 'proj'): string => { const d = path.join(root, `c${++seq}`, name); nodeFs.mkdirSync(d, { recursive: true }); return d; };
const sha = (b: Buffer | string): string => createHash('sha256').update(b).digest('hex');
const md = (folder: string): string => path.join(folder, '.durbar', 'notes', 'notes.md');
const must = <T extends { ok: boolean }>(r: T): Extract<T, { ok: true }> => { assert.ok(r.ok, JSON.stringify(r)); return r as Extract<T, { ok: true }>; };
const ROOT = path.join(__dirname, '..', '..');
const FS_METHODS = ['readdirSync', 'realpathSync', 'lstatSync', 'statSync', 'openSync', 'fstatSync', 'readSync', 'writeSync', 'fsyncSync', 'closeSync', 'renameSync', 'unlinkSync', 'mkdirSync'] as const;
type Method = typeof FS_METHODS[number];

/** A fake fs that counts every call and lets a test change a call (to swap a file between two checks). */
function countingFs(): { fs: NotesFileFs; calls: { m: Method; p: string; a: unknown[] }[]; hook: Partial<Record<Method, (real: (...a: unknown[]) => unknown, ...a: unknown[]) => unknown>> } {
  const calls: { m: Method; p: string; a: unknown[] }[] = [];
  const hook: Partial<Record<Method, (real: (...a: unknown[]) => unknown, ...a: unknown[]) => unknown>> = {};
  const fake: Record<string, unknown> = {};
  for (const m of FS_METHODS) {
    const real = (...a: unknown[]): unknown => (nodeFs[m] as unknown as (...x: unknown[]) => unknown)(...a);
    fake[m] = (...a: unknown[]): unknown => { calls.push({ m, p: typeof a[0] === 'string' ? a[0] : '#' + String(a[0]), a }); const h = hook[m]; return h ? h(real, ...a) : real(...a); };
  }
  return { fs: fake as unknown as NotesFileFs, calls, hook };
}
const canLink = ((): boolean => { try { const t = path.join(root, 'probe'); nodeFs.symlinkSync(root, t, 'dir'); nodeFs.unlinkSync(t); return true; } catch { return false; } })();
/** One clock for every store and file here: each call is one second later, so no two times tie (never the wall clock's milliseconds). */
let tick = Date.parse('2026-10-31T09:00:00.000Z');
const canFifo = process.platform !== 'win32' && spawnSync('mkfifo', ['--help']).error === undefined;
const tickClock = (): Date => new Date(tick += 1000);
const skip = (why: string): void => console.log(`  (skipped: ${why})`);

let failures = 0;
async function test(name: string, fn: () => unknown): Promise<void> {
  try { await fn(); console.log(`ok - ${name}`); } catch (e) { failures++; console.log(`not ok - ${name}\n  ${(e as Error).stack?.split('\n').slice(0, 4).join('\n  ')}`); }
}

/** A store, a file and the folder they belong to. */
function rig(opts: { file?: ConstructorParameters<typeof NotesFile>[0]; now?: () => Date; rand?: (n: number) => number } = {}): { store: NotesStore; file: NotesFile; folder: string; key: string; c: ReturnType<typeof countingFs> } {
  const folder = fresh();
  const c = countingFs();
  const store = new NotesStore(path.join(folder, '..', 'userdata', 'notes'), { now: opts.now ?? tickClock, rand: opts.rand });
  const file = new NotesFile({ fs: c.fs, now: tickClock, ...opts.file });
  return { store, file, folder, key: folder, c };
}
const cycle = (r: { store: NotesStore; file: NotesFile; folder: string; key: string }, values: string[] = []): ReturnType<typeof syncNotesFile> =>
  syncNotesFile({ file: r.file, store: r.store, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values, now: tickClock, create: true });
const notesOf = async (s: NotesStore, key: string): Promise<Note[]> => { const v = await s.list(key); assert.ok(v.ok); return (v as Extract<typeof v, { ok: true }>).notes; };

/**
 * Spec 060 FR-518 pins for `NotesFile.syncOut` on the shared atomic helper. Each `says` text is a pin's own: a mutant must throw with it
 * (a crash or another text is not a kill). Real temp folders; `fs` wrappers only count or fail calls. Returns the number of asserts.
 */
async function filePins(NF: typeof NotesFile, modFile: string): Promise<number> {
  let n = 0;
  const pin = (cond: unknown, says: string, detail = ''): void => { n++; if (!cond) throw new Error(`${says}${detail ? ` (${detail})` : ''}`); };
  const S = 'FR-518 notesfile: ';
  const dirOf = (folder: string): string => path.join(folder, '.durbar', 'notes');
  const temps = (folder: string): string[] => nodeFs.readdirSync(dirOf(folder)).filter((f) => f.endsWith('.tmp'));
  const W = (why: string): string => `Could not write .durbar/notes/notes.md: ${why}`;
  const CHANGED = W('it changed while Durbar was writing it; the change is read first');
  /** A folder whose notes.md Durbar already wrote (`old`), and its hash. */
  const start = async (name: string): Promise<{ folder: string; old: string; h: string }> => {
    const folder = fresh(name);
    const w = await new NF({ now: tickClock }).syncOut(folder, 'old text\n', null);
    if (!w.ok) throw new Error(`setup failed: ${JSON.stringify(w)}`);
    return { folder, old: 'old text\n', h: sha('old text\n') };
  };
  const busy = (code: string, times: number, renames: string[], extra: Partial<Record<string, unknown>> = {}): NotesFileFs =>
    ({ ...nodeFs, ...extra, renameSync: (a: string, b: string) => { renames.push(b); if (renames.length <= times) throw Object.assign(new Error('busy'), { code }); nodeFs.renameSync(a, b); } }) as unknown as NotesFileFs;
  // 1. a failed rename (EXDEV, any OS) and a failed write (ENOSPC): refused with the code, the old file whole, the temp removed by the helper
  {
    const { folder, old, h } = await start('fp-xdev');
    const fs = { ...nodeFs, renameSync: () => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); } } as unknown as NotesFileFs;
    const w = await new NF({ fs, now: tickClock }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.code === 'write' && w.error === W('EXDEV'), `${S}a failed rename is refused with its code`, JSON.stringify(w));
    pin(nodeFs.readFileSync(md(folder), 'utf8') === old, `${S}a failed rename leaves the old file whole`);
    pin(temps(folder).length === 0, `${S}a failed rename leaves no temp file`, temps(folder).join());
    const fs2 = { ...nodeFs, writeSync: () => { throw Object.assign(new Error('full'), { code: 'ENOSPC' }); } } as unknown as NotesFileFs;
    const w2 = await new NF({ fs: fs2, now: tickClock }).syncOut(folder, 'new\n', h);
    pin(!w2.ok && w2.error === W('ENOSPC'), `${S}a failed write is refused with its code`, JSON.stringify(w2));
    pin(nodeFs.readFileSync(md(folder), 'utf8') === old && temps(folder).length === 0, `${S}a failed write leaves the old file whole and no temp`, temps(folder).join());
  }
  // 2. the hash re-check runs after the temp is written and BEFORE the rename: an outside edit then refuses (fail-closed, its own reason),
  //    renames nothing, keeps the edit, and leaves no temp file
  {
    const { folder, old, h } = await start('fp-hash');
    let tmpFd = -1;
    const renames: string[] = [];
    const fs = { ...nodeFs,
      openSync: (p: string, ...a: unknown[]) => { const fd = (nodeFs.openSync as (...x: unknown[]) => number)(p, ...a); if (p.endsWith('.tmp')) tmpFd = fd; return fd; },
      closeSync: (fd: number) => { nodeFs.closeSync(fd); if (fd === tmpFd) { tmpFd = -1; nodeFs.appendFileSync(md(folder), 'outside edit\n'); } },
      renameSync: (a: string, b: string) => { renames.push(b); nodeFs.renameSync(a, b); },
    } as unknown as NotesFileFs;
    const w = await new NF({ fs, now: tickClock }).syncOut(folder, 'new\n', h);
    pin(!w.ok, `${S}a changed hash before the rename refuses the write`, JSON.stringify(w));
    pin(!w.ok && w.code === 'changed' && w.error === CHANGED, `${S}the refusal is the re-check's own reason`, JSON.stringify(w));
    pin(renames.length === 0 && nodeFs.readFileSync(md(folder), 'utf8') === old + 'outside edit\n', `${S}a refused check renames nothing and keeps the outside edit`, renames.join());
    pin(temps(folder).length === 0, `${S}a refused check leaves no temp file`, temps(folder).join());
    pin(nodeFs.readdirSync(dirOf(folder)).sort().join() === '.gitignore,notes.md', `${S}a refused check leaves exactly .gitignore and notes.md`, nodeFs.readdirSync(dirOf(folder)).join());
  }
  // 3. the temp name is this module's (hidden, `.notes.md.<pid>.<random>.tmp`), not the helper's visible default
  {
    const folder = fresh('fp-name');
    const opened: string[] = [];
    const fs = { ...nodeFs, openSync: (p: string, ...a: unknown[]) => { if (p.endsWith('.tmp')) opened.push(p); return (nodeFs.openSync as (...x: unknown[]) => number)(p, ...a); } } as unknown as NotesFileFs;
    const w = await new NF({ fs, now: tickClock, pid: 4242, rand: () => 36 ** 5 }).syncOut(folder, 'new\n', null);
    pin(w.ok && opened.join() === path.join(dirOf(folder), '.notes.md.4242.100000.tmp'), `${S}the temp name is hidden and its own`, opened.join());
  }
  // 4. a link already at the temp name (planted in the project) is never written through: the target outside keeps its bytes (POSIX links)
  if (posix && canLink) {
    const { folder, h } = await start('fp-link');
    const victim = path.join(fresh('fp-victim'), 'v.md');
    nodeFs.writeFileSync(victim, 'keep me');
    nodeFs.symlinkSync(victim, path.join(dirOf(folder), '.notes.md.4242.100000.tmp'));
    const w = await new NF({ now: tickClock, pid: 4242, rand: () => 36 ** 5 }).syncOut(folder, 'new\n', h);
    pin(w.ok && nodeFs.readFileSync(md(folder), 'utf8') === 'new\n', `${S}a planted link at the temp name does not stop the write`, JSON.stringify(w));
    pin(nodeFs.readFileSync(victim, 'utf8') === 'keep me' && !nodeFs.lstatSync(md(folder)).isSymbolicLink(), `${S}a planted link at the temp name is not followed`, nodeFs.readFileSync(victim, 'utf8'));
    pin(temps(folder).length === 0, `${S}the planted temp is gone`, temps(folder).join());
  }
  // 5. a folder at the temp name: refused, the folder and its content kept (never emptied), the old file whole
  {
    const { folder, old, h } = await start('fp-dir');
    const planted = path.join(dirOf(folder), '.notes.md.4242.100000.tmp');
    nodeFs.mkdirSync(planted);
    nodeFs.writeFileSync(path.join(planted, 'inside.txt'), 'x');
    const w = await new NF({ now: tickClock, pid: 4242, rand: () => 36 ** 5 }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.code === 'write', `${S}a planted folder at the temp name refuses the write`, JSON.stringify(w));
    pin(nodeFs.readFileSync(path.join(planted, 'inside.txt'), 'utf8') === 'x' && nodeFs.readFileSync(md(folder), 'utf8') === old, `${S}a planted folder keeps its content and the old file`);
  }
  // 6. the temp open: O_CREAT | O_EXCL | O_WRONLY, O_NOFOLLOW where the OS has it, mode 0600
  {
    const folder = fresh('fp-flags');
    const opens: unknown[][] = [];
    const fs = { ...nodeFs, openSync: (p: string, ...a: unknown[]) => { if (p.endsWith('.tmp')) opens.push(a); return (nodeFs.openSync as (...x: unknown[]) => number)(p, ...a); } } as unknown as NotesFileFs;
    const w = await new NF({ fs, now: tickClock }).syncOut(folder, 'new\n', null);
    const k = nodeFs.constants, f = Number(opens[0]?.[0]);
    const want = k.O_CREAT | k.O_EXCL | k.O_WRONLY | (k.O_NOFOLLOW ?? 0);
    pin(w.ok && opens.length === 1 && (f & want) === want, `${S}the temp is opened O_CREAT, O_EXCL, O_WRONLY and O_NOFOLLOW`, JSON.stringify(opens));
    pin(opens[0]?.[1] === 0o600, `${S}the temp is created 0600`, String(opens[0]?.[1]));
  }
  // 7. the mirror carries the inode Durbar wrote (from the temp's own handle), where the drive gives one
  {
    const folder = fresh('fp-id');
    const w = await new NF({ now: tickClock }).syncOut(folder, 'new\n', null);
    const st = nodeFs.lstatSync(md(folder), { bigint: true });
    const want = st.ino > 0n ? `${st.dev}:${st.ino}` : undefined;
    pin(w.ok && w.mirror.id === want && w.mirror.sha256 === sha('new\n'), `${S}the mirror records the inode Durbar wrote`, `${JSON.stringify(w)} want ${want}`);
  }
  // 8. mode 0600 under umask 0 (POSIX file modes; on Windows the folder's ACL applies)
  if (posix) {
    const { folder, h } = await start('fp-mode');
    nodeFs.chmodSync(md(folder), 0o644);
    const prev = process.umask(0);
    let w: Awaited<ReturnType<NotesFile['syncOut']>>;
    try { w = await new NF({ now: tickClock }).syncOut(folder, 'new\n', h); } finally { process.umask(prev); }
    const mode = nodeFs.statSync(md(folder)).mode & 0o777;
    pin(w.ok && mode === 0o600, `${S}notes.md is 0600`, mode.toString(8));
  }
  // 9. Windows (forced): a busy rename is tried once more after one 200 ms pause
  {
    const { folder, h } = await start('fp-win');
    const renames: string[] = [], paused: number[] = [];
    const w = await new NF({ fs: busy('EBUSY', 1, renames), now: tickClock, platform: 'win32', pause: (ms) => { paused.push(ms); } }).syncOut(folder, 'new\n', h);
    pin(w.ok && renames.length === 2, `${S}a busy rename is tried once more on Windows`, `${JSON.stringify(w)} renames=${renames.length}`);
    pin(paused.join() === '200', `${S}one pause of 200 ms before the retry`, paused.join());
    pin(nodeFs.readFileSync(md(folder), 'utf8') === 'new\n' && temps(folder).length === 0, `${S}the retried rename writes notes.md`);
  }
  // 10. the hash re-check runs again after the pause, right before the retry: an outside edit during the wait is kept
  {
    const { folder, old, h } = await start('fp-win-hash');
    const renames: string[] = [];
    const w = await new NF({ fs: busy('EPERM', 1, renames), now: tickClock, platform: 'win32', pause: () => { nodeFs.appendFileSync(md(folder), 'while waiting\n'); } }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.code === 'changed' && w.error === CHANGED && renames.length === 1, `${S}the hash re-check runs again before the Windows retry`, `${JSON.stringify(w)} renames=${renames.length}`);
    pin(nodeFs.readFileSync(md(folder), 'utf8') === old + 'while waiting\n' && temps(folder).length === 0, `${S}a refused retry keeps the outside edit and leaves no temp`, temps(folder).join());
  }
  // 11. the .gitignore check runs again before the retry too
  {
    const { folder, h } = await start('fp-win-ignore');
    const renames: string[] = [];
    const w = await new NF({ fs: busy('EACCES', 1, renames), now: tickClock, platform: 'win32', pause: () => { nodeFs.writeFileSync(path.join(dirOf(folder), '.gitignore'), '!notes.md\n'); } }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.code === 'refused' && w.error === W('.gitignore in .durbar/notes is not "*"') && renames.length === 1, `${S}the .gitignore check runs again before the Windows retry`, `${JSON.stringify(w)} renames=${renames.length}`);
  }
  // 12. busy twice: refused with the code after exactly two renames (no loop), the old file whole, no temp
  {
    const { folder, old, h } = await start('fp-win-twice');
    const renames: string[] = [];
    const w = await new NF({ fs: busy('EBUSY', 9, renames), now: tickClock, platform: 'win32', pause: () => undefined }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.error === W('EBUSY') && renames.length === 2 && nodeFs.readFileSync(md(folder), 'utf8') === old && temps(folder).length === 0, `${S}busy twice is refused after two renames, old file whole, no temp`, `${JSON.stringify(w)} renames=${renames.length}`);
  }
  // 13. not Windows: no retry, no pause
  {
    const { folder, h } = await start('fp-linux');
    const renames: string[] = [], paused: number[] = [];
    const w = await new NF({ fs: busy('EPERM', 1, renames), now: tickClock, platform: 'linux', pause: (ms) => { paused.push(ms); } }).syncOut(folder, 'new\n', h);
    pin(!w.ok && w.error === W('EPERM') && renames.length === 1 && paused.length === 0, `${S}no retry off Windows`, `${JSON.stringify(w)} renames=${renames.length} paused=${paused.join()}`);
  }
  // 14. (FR-519) the folder swapped for a FIFO right after the rename: the folder flush must not block; run in a child process with a time limit
  if (posix && canFifo) {
    const { folder, h } = await start('fp-fifo');
    const away = path.join(folder, '.durbar', 'notes-away');
    const script = `
      const fs = require('fs'); const cp = require('child_process'); const path = require('path');
      const { NotesFile } = require(${JSON.stringify(modFile)});
      const dir = ${JSON.stringify(dirOf(folder))}, away = ${JSON.stringify(away)};
      const wrapped = Object.assign({}, fs, { renameSync: (a, b) => { fs.renameSync(a, b); fs.renameSync(dir, away); cp.execFileSync('mkfifo', [dir]); } });
      new NotesFile({ fs: wrapped }).syncOut(${JSON.stringify(folder)}, 'new\\n', ${JSON.stringify(h)}).then((w) => process.stdout.write(JSON.stringify([w.ok])));`;
    const r = spawnSync(process.execPath, ['-e', script], { timeout: 5000, encoding: 'utf8' });
    pin(r.status === 0 && r.stdout === '[true]', `${S}a folder swapped for a FIFO after the rename does not block the write`, `status ${r.status} signal ${r.signal} out ${r.stdout} err ${(r.stderr ?? '').slice(0, 200)}`);
  }
  return n;
}

async function main(): Promise<void> {
  await test('AC5: no process, no shell, no write outside .durbar/notes, no logging in the module', () => {
    const strip = (s: string): string => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const src = strip(nodeFs.readFileSync(path.join(ROOT, 'src', 'main', 'notesfile.ts'), 'utf8'));
    for (const bad of ['child_process', 'spawn', 'execFile', 'exec(', 'fork(', 'info/exclude', 'console.', 'shell']) assert.ok(!src.includes(bad), `notesfile.ts has no ${bad}`);
    for (const f of ['notesops.ts', 'notesstore.ts']) assert.ok(!strip(nodeFs.readFileSync(path.join(ROOT, 'src', 'main', f), 'utf8')).includes('child_process'), `${f} has no child_process`);
  });

  await test('AC1: while the switch is off nothing stats, reads or writes notes.md (counting fs), and a workspace never gets one', async () => {
    const folder = fresh();
    const c = countingFs();
    const file = new NotesFile({ fs: c.fs, now: tickClock });
    const store = new NotesStore(path.join(folder, '..', 'ud'), { now: tickClock });
    const a = { id: 'a1', name: 'proj', cwd: folder, folders: [folder], permMode: 'read-only', status: 'ready' } as unknown as AgentInfo;
    const w = { ...a, id: 'w1', workspaceFile: path.join(folder, 'x.code-workspace') } as unknown as AgentInfo;
    let on = false;
    const timers: (() => void)[] = [];
    const ops = new NotesOps({ agents: new Map([['a1', a], ['w1', w]]), store: () => store, resumeIdFor: () => '', adapterIdOf: () => 'copilot', folderValues: () => [], sessionValues: () => [], now: tickClock, file: () => file, fileOn: () => on, setTimer: (fn) => { timers.push(fn); } });
    const n = must(await ops.add('a1', { text: 'first idea' }) as { ok: true; note?: Note });
    await ops.list('a1');
    await ops.update('a1', n.note!.id, n.note!.rev, { done: true });
    assert.strictEqual(await ops.syncFile('a1'), undefined);
    assert.deepStrictEqual([c.calls.length, timers.length], [0, 0], 'no fs call and no cycle scheduled while off');
    assert.ok(!nodeFs.existsSync(path.join(folder, '.durbar')));
    on = true;
    await ops.add('w1', { text: 'in a workspace' });
    assert.strictEqual(await ops.syncFile('w1'), undefined, 'a .code-workspace has no project file');
    assert.deepStrictEqual([c.calls.length, timers.length], [0, 0]);
    // on: turning on writes the file (the one cycle that may create it, review 2 of PR 931); a change schedules one cycle (two share it)
    assert.deepStrictEqual(await ops.syncFile('a1', 1, true), {});
    const v = must(await ops.list('a1') as { ok: true; file?: unknown; notes: Note[] });
    assert.deepStrictEqual(v.file, {});
    assert.strictEqual(nodeFs.readFileSync(md(folder), 'utf8'), writeNotesMd(v.notes));
    await ops.add('a1', { text: 'second' });
    await ops.add('a1', { text: 'third' });
    assert.strictEqual(timers.length, 1, 'one cycle for changes within 500 ms');
    timers.shift()!();
    await ops.syncFile('a1');
    assert.strictEqual(nodeFs.readFileSync(md(folder), 'utf8'), writeNotesMd(await notesOf(store, folder)));
    // the file changes right before the rename: the cycle the change scheduled asks for one more
    await ops.add('a1', { text: 'fourth' });
    assert.strictEqual(timers.length, 1);
    c.calls.length = 0;
    let armed = true;
    c.hook.closeSync = (real, fd) => { const out = real(fd); if (armed && c.calls.some((x) => x.m === 'openSync' && x.p.endsWith('.tmp'))) { armed = false; nodeFs.appendFileSync(md(folder), '\n<!-- durbar-note -->\n## from an agent\n\nhi\n'); } return out; };
    timers.shift()!();
    await ops.syncFile('a1', 0); // runs after the fired cycle (one at a time per folder)
    assert.ok(!armed, 'the swap happened');
    assert.strictEqual(timers.length, 1, 'a retry is scheduled');
    timers.shift()!();
    const after = must(await ops.list('a1') as { ok: true; file?: unknown; notes: Note[] });
    assert.deepStrictEqual(after.file, {});
    assert.ok(after.notes.some((x) => x.title === 'from an agent' && x.from === 'file'), 'the outside edit is imported');
    assert.strictEqual(nodeFs.readFileSync(md(folder), 'utf8'), writeNotesMd(after.notes));
    // a file that changes before every rename: one retry, then the cycles stop until the next change or open
    let lastTmp = false;
    c.hook.openSync = (real, p, ...rest) => { lastTmp = typeof p === 'string' && p.endsWith('.tmp'); return real(p, ...rest); };
    c.hook.closeSync = (real, fd) => { const out = real(fd); if (lastTmp) { lastTmp = false; nodeFs.appendFileSync(md(folder), '\nagain\n'); } return out; };
    timers.length = 0;
    must(await store.add(folder, 'proj', { text: 'fifth' })); // straight to the store: something to write, no cycle scheduled
    await ops.syncFile('a1');
    assert.strictEqual(timers.length, 1, 'one retry');
    timers.shift()!();
    await ops.syncFile('a1', 0);
    assert.strictEqual(timers.length, 0, 'no second retry');
    delete c.hook.closeSync;
    delete c.hook.openSync;
  });

  await test('AC1: the temp file is O_CREAT|O_EXCL|O_WRONLY|O_NOFOLLOW 0600, the file and .durbar are owner-only, the mirror is returned and persisted', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'hello' }));
    const st = await cycle(r);
    assert.deepStrictEqual(st.state, {});
    const open = r.c.calls.find((x) => x.m === 'openSync' && x.p.endsWith('.tmp'))!;
    const k = nodeFs.constants;
    const flags = open.a[1] as number;
    for (const [n, f] of [['O_CREAT', k.O_CREAT], ['O_EXCL', k.O_EXCL], ['O_WRONLY', k.O_WRONLY]] as const) assert.ok((flags & f) === f, `temp opened with ${n}`);
    if (k.O_NOFOLLOW !== undefined) assert.ok((flags & k.O_NOFOLLOW) === k.O_NOFOLLOW, 'temp opened with O_NOFOLLOW');
    assert.strictEqual(open.a[2], 0o600);
    if (posix) {
      assert.strictEqual(nodeFs.statSync(md(r.folder)).mode & 0o777, 0o600);
      for (const d of [['.durbar'], ['.durbar', 'notes']]) assert.strictEqual(nodeFs.statSync(path.join(r.folder, ...d)).mode & 0o077, 0, `${d.join('/')} is owner-only`);
    }
    const buf = nodeFs.readFileSync(md(r.folder));
    const m = await r.store.getMirror(r.key);
    assert.deepStrictEqual([m?.sha256, m?.bytes], [sha(buf), buf.length], 'the mirror the store persisted is the file written');
    assert.deepStrictEqual(nodeFs.readdirSync(path.join(r.folder, '.durbar', 'notes')).sort(), ['.gitignore', 'notes.md'], 'no temp file left');
    // restart: a fresh store and file see their own notes.md as unchanged (no import, no write)
    const store2 = new NotesStore(path.join(r.folder, '..', 'userdata', 'notes'), { now: tickClock });
    const c2 = countingFs();
    const st2 = await syncNotesFile({ file: new NotesFile({ fs: c2.fs, now: tickClock }), store: store2, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true });
    assert.deepStrictEqual(st2.state, {});
    assert.ok(!c2.calls.some((x) => x.m === 'renameSync' || x.m === 'writeSync'), 'nothing written after a restart');
    assert.strictEqual((await notesOf(store2, r.key)).length, 1);
  });

  await test('AC1/FR-050: count says how many notes an existing file adds; an unreadable one says so', async () => {
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    nodeFs.writeFileSync(md(r.folder), '# Notes\n\n<!-- durbar-note -->\n## one\n\na\n\n<!-- durbar-note -->\nb\n\n<!-- durbar-note id=n-aaaaaaaaaaaa -->\n## three\n\n<!-- durbar-note -->\n## four\n');
    assert.deepStrictEqual(r.file.count(r.folder), { ok: true, count: 4, exists: true, strayText: 0 });
    assert.deepStrictEqual(r.file.count(r.folder, new Set(['n-aaaaaaaaaaaa'])), { ok: true, count: 3, exists: true, strayText: 0 });
    nodeFs.appendFileSync(md(r.folder), '<<<<<<< HEAD\n');
    assert.deepStrictEqual(r.file.count(r.folder), { ok: false, error: COUNT_UNREADABLE });
    const empty = fresh();
    assert.deepStrictEqual(new NotesFile().count(empty), { ok: true, count: 0, exists: false, strayText: 0 });
    assert.ok(!nodeFs.existsSync(path.join(empty, '.durbar')), 'count never creates .durbar');
  });

  await test('AC2: a .durbar or notes.md that is a link, a .durbar whose real path is outside, a notes.md that is a folder: refused, nothing read or written', async () => {
    if (!canLink) return skip('this account cannot make symbolic links (Windows without the right); the real-path check below still runs');
    const outside = fresh('outside');
    nodeFs.writeFileSync(path.join(outside, 'notes.md'), `<!-- durbar-note -->\n## leak\n\n${GH}\n`);
    const before = nodeFs.readFileSync(path.join(outside, 'notes.md'));
    // .durbar -> outside
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'mine' }));
      nodeFs.symlinkSync(outside, path.join(r.folder, '.durbar'), 'dir');
      const st = await cycle(r);
      assert.match(st.state.error ?? '', /\.durbar is a link/);
      assert.deepStrictEqual(nodeFs.readdirSync(outside), ['notes.md']);
      assert.ok(before.equals(nodeFs.readFileSync(path.join(outside, 'notes.md'))));
      assert.strictEqual((await notesOf(r.store, r.key)).length, 1, 'nothing imported through the link');
    }
    // notes.md -> a file outside
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'mine' }));
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.symlinkSync(path.join(outside, 'notes.md'), md(r.folder), 'file');
      const st = await cycle(r);
      assert.match(st.state.error ?? '', /it is a link/);
      assert.ok(!r.c.calls.some((x) => x.m === 'openSync' && x.p === md(r.folder)), 'the link is never opened');
      assert.ok(before.equals(nodeFs.readFileSync(path.join(outside, 'notes.md'))));
      assert.ok(nodeFs.lstatSync(md(r.folder)).isSymbolicLink(), 'the link is not replaced');
    }
  });

  await test('AC2: .durbar whose real path leads outside (a bind mount, a junction) and notes.md as a folder are refused', async () => {
    const outside = fresh('outside');
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    r.c.hook.realpathSync = (real, p) => (p === path.join(r.folder, '.durbar', 'notes') ? outside : real(p));
    const st = await cycle(r);
    assert.match(st.state.error ?? '', /leads outside the folder/);
    assert.deepStrictEqual(nodeFs.readdirSync(outside), []);
    assert.deepStrictEqual(nodeFs.readdirSync(path.join(r.folder, '.durbar', 'notes')), []);
    delete r.c.hook.realpathSync;
    nodeFs.mkdirSync(md(r.folder));
    const st2 = await cycle(r);
    assert.match(st2.state.error ?? '', /not a regular file/);
  });

  await test('AC2: a folder reached through a link (macOS /var, a linked project) is checked by its real path: written inside it, a linked .durbar still refused', async () => {
    if (!canLink) return skip('this account cannot make symbolic links');
    const r = rig();
    const via = path.join(r.folder, '..', 'via-link');
    nodeFs.symlinkSync(r.folder, via, 'dir');
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    const st = await syncNotesFile({ file: r.file, store: r.store, folderKey: r.key, folderName: 'proj', folderPath: via, values: [], now: tickClock, create: true });
    assert.deepStrictEqual(st.state, {});
    assert.ok(nodeFs.existsSync(md(r.folder)), 'written in the real folder');
    const outside = fresh('outside');
    nodeFs.rmSync(path.join(r.folder, '.durbar'), { recursive: true });
    nodeFs.symlinkSync(outside, path.join(r.folder, '.durbar'), 'dir');
    must(await r.store.add(r.key, 'proj', { text: 'more' }));
    const st2 = await syncNotesFile({ file: r.file, store: r.store, folderKey: r.key, folderName: 'proj', folderPath: via, values: [], now: tickClock, create: true });
    assert.match(st2.state.error ?? '', /\.durbar is a link/);
    assert.deepStrictEqual(nodeFs.readdirSync(outside), []);
  });

  await test('AC2: a Windows junction as .durbar is refused', async () => {
    if (process.platform !== 'win32') return skip('junctions exist only on Windows; the symbolic-link and real-path cases cover this platform');
    const outside = fresh('outside');
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    try { nodeFs.symlinkSync(outside, path.join(r.folder, '.durbar'), 'junction'); } catch (e) { return skip(`could not make a junction here (${(e as { code?: string }).code})`); }
    const st = await cycle(r);
    assert.ok(st.state.error, 'refused');
    assert.deepStrictEqual(nodeFs.readdirSync(outside), []);
  });

  await test('AC2: a FIFO as notes.md is refused at once; readCapped opens non-blocking (child process with a time limit)', async () => {
    if (!posix) return skip('no mkfifo on Windows; the regular-file check still applies');
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    execFileSync('mkfifo', [md(r.folder)]);
    const st = await cycle(r);
    assert.match(st.state.error ?? '', /not a regular file/);
    // a FIFO swapped in between the lstat and the open: the open itself must not block
    const mod = path.join(__dirname, '..', 'src', 'main', 'notesfile.js');
    const code = `
      const fs = require('fs'); const F = require(${JSON.stringify(mod)}); const C = require(${JSON.stringify(path.join(__dirname, '..', 'src', 'shared', 'cappedread.js'))});
      const a = C.readCapped(fs, fs.constants, ${JSON.stringify(md(r.folder))}, 1000);
      const real = fs.lstatSync;
      const lying = Object.assign({}, fs, { lstatSync: (p, o) => p === ${JSON.stringify(md(r.folder))} ? Object.assign(real(process.execPath), { isFile: () => true, isSymbolicLink: () => false, size: 10 }) : real(p, o) });
      const b = new F.NotesFile({ fs: lying }).readBack(${JSON.stringify(r.folder)}, undefined);
      process.stdout.write(JSON.stringify([a.ok, a.code, b.ok]));`;
    const out = execFileSync(process.execPath, ['-e', code], { timeout: 8000, encoding: 'utf8' });
    assert.deepStrictEqual(JSON.parse(out), [false, 'not-file', false], `both refused without blocking (${out})`);
  });

  await test('review: notes.md swapped for a link between the lstat and the read open is refused (O_NOFOLLOW)', async () => {
    if (!posix || !canLink) return skip('no O_NOFOLLOW on Windows (the lstat check is the guard there), or no symbolic links here');
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'base' }));
    await cycle(r);
    const secretFile = path.join(fresh('private'), 'key.txt');
    nodeFs.writeFileSync(secretFile, `<!-- durbar-note -->\n## private\n\nprivate line\n`);
    nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nlocal edit\n');
    let swapped = false;
    r.c.hook.openSync = (real, p, ...rest) => {
      if (!swapped && p === md(r.folder) && !((rest[0] as number) & nodeFs.constants.O_WRONLY)) { swapped = true; nodeFs.unlinkSync(md(r.folder)); nodeFs.symlinkSync(secretFile, md(r.folder), 'file'); }
      return real(p, ...rest);
    };
    const st = await cycle(r);
    assert.ok(swapped);
    assert.match(st.state.error ?? '', /is a link/);
    assert.ok(!(await notesOf(r.store, r.key)).some((n) => n.text.includes('private line')), 'nothing read through the link');
    assert.ok(nodeFs.lstatSync(md(r.folder)).isSymbolicLink() && nodeFs.readFileSync(secretFile, 'utf8').includes('private line'), 'nothing written');
  });

  await test('AC3/AC11/AC16: edits of known ids are imported masked and set fileEdited; done counts; a trailing blank line is no edit; nothing is deleted', async () => {
    const r = rig();
    const a = must(await r.store.add(r.key, 'proj', { text: 'alpha\n\n\n' })).note!;
    const b = must(await r.store.add(r.key, 'proj', { text: 'beta' })).note!;
    const c = must(await r.store.add(r.key, 'proj', { text: 'gamma' })).note!;
    await cycle(r);
    let text = nodeFs.readFileSync(md(r.folder), 'utf8');
    assert.ok(text.includes('\nalpha\n\n<!--'), 'trailing blank lines are not written');
    // a hand edit: beta's text gets a token and a known folder value; gamma marked done; alpha's section removed entirely
    text = text.replace('\nbeta\n', `\nbeta with ${GH} and ${KNOWN}\n`).replace(`id=${c.id} created=${c.createdAt} updated=${c.updatedAt}`, `id=${c.id} created=${c.createdAt} updated=${c.updatedAt} done`);
    const alphaStart = text.indexOf(`<!-- durbar-note id=${a.id}`);
    text = text.slice(0, alphaStart) + text.slice(text.indexOf('<!-- durbar-note', alphaStart + 5));
    nodeFs.writeFileSync(md(r.folder), text);
    const st = await cycle(r, [KNOWN]);
    assert.deepStrictEqual(st.state, {});
    const ns = await notesOf(r.store, r.key);
    const by = (id: string): Note => ns.find((n) => n.id === id)!;
    assert.strictEqual(ns.length, 3, 'a section that is gone deletes nothing');
    assert.deepStrictEqual([by(a.id).rev, by(a.id).fileEdited, by(a.id).text], [1, false, 'alpha\n\n\n']);
    assert.ok(!by(b.id).text.includes(GH) && !by(b.id).text.includes(KNOWN) && by(b.id).text.includes('[redacted]'), 'the edit is masked with the folder values');
    assert.deepStrictEqual([by(b.id).fileEdited, by(b.id).hidden, by(b.id).from], [true, true, 'typed']);
    assert.deepStrictEqual([by(c.id).done, by(c.id).fileEdited], [true, true], 'a done change in the file is an edit (AC16)');
    const disk = nodeFs.readFileSync(md(r.folder), 'utf8');
    assert.ok(!disk.includes(GH) && !disk.includes(KNOWN), 'the file written back is masked');
    assert.ok(disk.includes(`id=${a.id}`), 'the removed section comes back');
    // only trailing blank lines added to a note: no edit
    nodeFs.writeFileSync(md(r.folder), disk.replace('\nalpha\n', '\nalpha\n\n\n   \n'));
    await cycle(r);
    assert.deepStrictEqual([by(a.id).rev, (await notesOf(r.store, r.key)).find((n) => n.id === a.id)!.rev], [1, 1], 'a trailing blank line is never a file edit');
  });

  await test('AC3: new sections are from: file (never typed), a tombstoned id is not imported, a new valid id is kept; conflicts block import and write', async () => {
    const r = rig();
    const gone = must(await r.store.add(r.key, 'proj', { text: 'to delete' })).note!;
    must(await r.store.remove(r.key, 'proj', gone.id, gone.rev));
    await cycle(r);
    const extra = `\n<!-- durbar-note -->\n## From a teammate\n\nplease check ${GH}\n\n<!-- durbar-note id=n-keepmyid0001 created=2001-01-01T00:00:00Z updated=2001-01-01T00:00:00Z -->\n## kept id\n\nbody\n\n<!-- durbar-note id=${gone.id} -->\n## zombie\n\ncome back\n`;
    nodeFs.writeFileSync(md(r.folder), nodeFs.readFileSync(md(r.folder), 'utf8').replace('# Notes\n', '# Notes\n\n## Heading note\n\nunder a heading\n') + extra);
    await cycle(r);
    const ns = await notesOf(r.store, r.key);
    assert.deepStrictEqual(ns.map((n) => [n.title, n.from]).sort(), [['From a teammate', 'file'], ['Heading note', 'file'], ['kept id', 'file']]);
    assert.ok(!JSON.stringify(ns).includes(GH));
    const kept = ns.find((n) => n.title === 'kept id')!;
    assert.strictEqual(kept.id, 'n-keepmyid0001', 'a valid id never seen is kept (no second import after a restart)');
    assert.notStrictEqual(kept.createdAt.slice(0, 4), '2001', 'created= of a new note is ignored');
    assert.ok(!nodeFs.readFileSync(md(r.folder), 'utf8').includes('zombie'), 'the deleted note leaves the file');
    // the same file again (a write that failed): not imported twice
    const again = await cycle(r);
    assert.deepStrictEqual(again.state, {});
    assert.strictEqual((await notesOf(r.store, r.key)).length, 3);
    // an import whose write-back failed: the next cycle does not add the same new notes again
    {
      const w = rig({ file: { platform: 'win32', pause: () => undefined } });
      nodeFs.mkdirSync(path.join(w.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.writeFileSync(md(w.folder), '<!-- durbar-note -->\n## bare one\n\nx\n\n## not a note\n');
      w.c.hook.renameSync = () => { throw Object.assign(new Error('busy'), { code: 'EPERM' }); };
      assert.match((await cycle(w)).state.error ?? '', /EPERM/);
      assert.match((await cycle(w)).state.error ?? '', /EPERM/);
      assert.deepStrictEqual((await notesOf(w.store, w.key)).map((n) => n.title), ['bare one'], 'imported once');
    }
    // a conflict: no import, no write, the state says why
    const withConflict = nodeFs.readFileSync(md(r.folder), 'utf8') + '\n<<<<<<< HEAD\n<!-- durbar-note -->\n## new\n\nx\n';
    nodeFs.writeFileSync(md(r.folder), withConflict);
    must(await r.store.add(r.key, 'proj', { text: 'local change' }));
    const st = await cycle(r);
    assert.strictEqual(st.state.error, NOTES_MD_UNREADABLE);
    assert.strictEqual(nodeFs.readFileSync(md(r.folder), 'utf8'), withConflict, 'not overwritten');
    assert.strictEqual((await notesOf(r.store, r.key)).length, 4, 'nothing imported');
  });

  await test('AC12: created= is ignored and updated= clamped for known ids; an older copy is not an edit', async () => {
    let clock = Date.parse('2026-10-31T10:00:00.000Z');
    const r = rig({ now: () => new Date(clock) });
    const a = must(await r.store.add(r.key, 'proj', { text: 'first' })).note!;
    clock += 60_000;
    const b = must(await r.store.add(r.key, 'proj', { text: 'second' })).note!;
    await cycle(r);
    clock += 60_000;
    const t = nodeFs.readFileSync(md(r.folder), 'utf8').replace(`id=${b.id} created=${b.createdAt} updated=${b.updatedAt}`, `id=${b.id} created=1999-01-01T00:00:00Z updated=9999-12-31T23:59:59Z`).replace('\nsecond\n', '\nsecond, edited\n');
    nodeFs.writeFileSync(md(r.folder), t);
    await cycle(r);
    let ns = await notesOf(r.store, r.key);
    const nb = ns.find((n) => n.id === b.id)!;
    assert.strictEqual(nb.createdAt, b.createdAt, 'created= ignored');
    assert.ok(Date.parse(nb.updatedAt) <= clock && !nb.updatedAt.startsWith('9999'), `updated= clamped (${nb.updatedAt})`);
    assert.deepStrictEqual(ns.map((n) => n.id), [a.id, b.id], 'the order does not change');
    // an older copy (a branch switch): updated= before the stored note's: skipped, and the file is put back
    clock += 60_000;
    must(await r.store.update(r.key, 'proj', a.id, 1, { text: 'first, newer in Durbar' }));
    await cycle(r);
    const old = nodeFs.readFileSync(md(r.folder), 'utf8').replace('first, newer in Durbar', 'first').replace(/(id=[a-z0-9-]+ created=\S+ updated=)\S+/, `$1${a.updatedAt}`);
    nodeFs.writeFileSync(md(r.folder), old);
    const olderSt = await cycle(r);
    assert.match(olderSt.state.info ?? '', /^1 note in notes\.md was an older copy; Durbar's version was kept\.$/, 'the kept version is said, not silent');
    ns = await notesOf(r.store, r.key);
    assert.strictEqual(ns.find((n) => n.id === a.id)!.text, 'first, newer in Durbar', 'an older copy does not roll the note back');
    assert.ok(nodeFs.readFileSync(md(r.folder), 'utf8').includes('first, newer in Durbar'));
  });

  await test('review: a note added in the file without an id is imported once (a retry, a failing write with a second edit, restarts)', async () => {
    const titles = async (st: NotesStore, key: string): Promise<string> => (await notesOf(st, key)).map((n) => n.text).sort().join('|');
    // (a) the file changes right before the rename: the next cycle sees the same id-less section again
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'base' }));
      await cycle(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\n## idea\n\nnew idea text\n');
      r.c.calls.length = 0;
      let armed = true;
      r.c.hook.closeSync = (real, fd) => { const out = real(fd); if (armed && r.c.calls.some((x) => x.m === 'openSync' && x.p.endsWith('.tmp'))) { armed = false; nodeFs.writeFileSync(md(r.folder), nodeFs.readFileSync(md(r.folder), 'utf8').replace('\nbase\n', '\nbase edited\n')); } return out; };
      assert.strictEqual((await cycle(r)).retry, true);
      await cycle(r);
      assert.strictEqual(await titles(r.store, r.key), 'base edited|new idea text');
    }
    // (b) the write keeps failing (EIO) and the person edits the file again in the same process
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'base' }));
      await cycle(r);
      r.c.hook.renameSync = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nidless\n');
      assert.match((await cycle(r)).state.error ?? '', /EIO/);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nsecond\n');
      assert.match((await cycle(r)).state.error ?? '', /EIO/);
      assert.strictEqual(await titles(r.store, r.key), 'base|idless|second');
    }
    // (c) restarts while the write fails: the imported hash is kept in the store, so the same file is not imported again
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'base' }));
      await cycle(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nidless\n');
      const dir = path.join(r.folder, '..', 'userdata', 'notes');
      for (let i = 0; i < 4; i++) {
        const st = new NotesStore(dir, { now: tickClock });
        const c = countingFs();
        c.hook.renameSync = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
        let imports = 0;
        const orig = st.importFile.bind(st);
        st.importFile = (...a: Parameters<NotesStore['importFile']>) => { imports++; return orig(...a); };
        await syncNotesFile({ file: new NotesFile({ fs: c.fs, now: tickClock }), store: st, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true });
        assert.strictEqual(imports, i === 0 ? 1 : 0, `restart ${i}: the same file is imported once`);
        assert.strictEqual(await st.getFileImport(r.key), sha(nodeFs.readFileSync(md(r.folder))));
      }
      assert.strictEqual(await titles(new NotesStore(dir, { now: tickClock }), r.key), 'base|idless');
    }
  });

  await test('review 2: a section without an id edited again before it reached the file is the same note (pairing in order), never a silent merge', async () => {
    const texts = async (st: NotesStore, key: string): Promise<string> => (await notesOf(st, key)).map((n) => n.text).sort().join('|');
    const failing = (r: ReturnType<typeof rig>): void => { r.c.hook.renameSync = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); }; };
    const edit = (r: ReturnType<typeof rig>, from: string, to: string): void => { const t = nodeFs.readFileSync(md(r.folder), 'utf8'); assert.ok(t.includes(from)); nodeFs.writeFileSync(md(r.folder), t.replace(from, to)); };
    const base = async (r: ReturnType<typeof rig>): Promise<void> => { must(await r.store.add(r.key, 'proj', { text: 'base' })); await cycle(r); };
    // the designed retry: the section is edited again right before the rename
    {
      const r = rig();
      await base(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nnew idea text\n');
      r.c.calls.length = 0;
      let armed = true;
      r.c.hook.closeSync = (real, fd) => { const out = real(fd); if (armed && r.c.calls.some((x) => x.m === 'openSync' && x.p.endsWith('.tmp'))) { armed = false; edit(r, 'new idea text\n', 'new idea text/more\n'); } return out; };
      assert.strictEqual((await cycle(r)).retry, true);
      assert.deepStrictEqual((await cycle(r)).state, {});
      assert.strictEqual(await texts(r.store, r.key), 'base|new idea text/more');
    }
    // the write fails, then the same section is edited
    {
      const r = rig();
      await base(r);
      failing(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nidless\n');
      await cycle(r);
      edit(r, '\nidless\n', '\nidless v2\n');
      await cycle(r);
      const ns = await notesOf(r.store, r.key);
      assert.strictEqual(await texts(r.store, r.key), 'base|idless v2');
      assert.ok(ns.find((n) => n.text === 'idless v2')!.fileEdited);
    }
    // two pending notes pair in file order; a changed title is an edit too. The ids sort OPPOSITE to the file order (each new id is
    // made of a lower digit), so only the creation order of one import keeps the pairing right.
    {
      let idCalls = 0;
      const r = rig({ rand: (n) => (n === 36 ? 35 - Math.floor(idCalls++ / 12) : 0) });
      await base(r);
      failing(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\n## Title A\n\none\n\n<!-- durbar-note -->\ntwo\n');
      await cycle(r);
      const before = new Map((await notesOf(r.store, r.key)).map((n) => [n.text, n.id]));
      edit(r, '## Title A\n\none\n', '## Title B\n\none v2\n');
      edit(r, '\ntwo\n', '\ntwo v2\n');
      await cycle(r);
      const after = await notesOf(r.store, r.key);
      assert.strictEqual(after.length, 3);
      assert.deepStrictEqual([after.find((n) => n.id === before.get('one'))?.text, after.find((n) => n.id === before.get('one'))?.title, after.find((n) => n.id === before.get('two'))?.text], ['one v2', 'Title B', 'two v2'], 'each section stays its own note, in order');
      // only the title changed: still the same note
      edit(r, '## Title B\n', '## Title C\n');
      await cycle(r);
      assert.deepStrictEqual((await notesOf(r.store, r.key)).filter((n) => n.text === 'one v2').map((n) => n.title), ['Title C']);
    }
    // pending sections reordered, unchanged: each keeps its note, nothing is marked edited
    {
      const r = rig();
      await base(r);
      failing(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nalpha\n\n<!-- durbar-note -->\nbeta\n');
      await cycle(r);
      const ids = new Map((await notesOf(r.store, r.key)).map((n) => [n.text, n.id]));
      edit(r, '\n<!-- durbar-note -->\nalpha\n\n<!-- durbar-note -->\nbeta\n', '\n<!-- durbar-note -->\nbeta\n\n<!-- durbar-note -->\nalpha\n');
      await cycle(r);
      const after = await notesOf(r.store, r.key);
      assert.deepStrictEqual(after.filter((n) => n.text !== 'base').map((n) => [n.text, n.id === ids.get(n.text), n.fileEdited, n.rev]).sort(), [['alpha', true, false, 1], ['beta', true, false, 1]]);
    }
    // pending survives a restart: a fresh store and file pair the edited section with the same note
    {
      const r = rig();
      await base(r);
      failing(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nsurvivor\n');
      await cycle(r);
      edit(r, '\nsurvivor\n', '\nsurvivor v2\n');
      const c2 = countingFs();
      c2.hook.renameSync = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); };
      const st2 = new NotesStore(path.join(r.folder, '..', 'userdata', 'notes'), { now: tickClock });
      await syncNotesFile({ file: new NotesFile({ fs: c2.fs, now: tickClock }), store: st2, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true });
      assert.strictEqual(await texts(st2, r.key), 'base|survivor v2');
    }
    // a note that reached the file with its id, then its section removed and a new one added in the same save: both stay
    {
      const r = rig();
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\nfrom file X\n');
      await cycle(r);
      const t = nodeFs.readFileSync(md(r.folder), 'utf8');
      const at = t.indexOf('<!-- durbar-note id=');
      assert.ok(at > 0, 'X was written back with its id');
      nodeFs.writeFileSync(md(r.folder), t.slice(0, at) + '<!-- durbar-note -->\nbrand new Y\n');
      const st = await cycle(r);
      assert.deepStrictEqual(st.state, {});
      assert.strictEqual(await texts(r.store, r.key), 'brand new Y|from file X', 'X is not overwritten');
      // the same through a pull of a teammate's file that dropped X and added a note
      nodeFs.writeFileSync(md(r.folder), '# Notes\n\n<!-- durbar-note -->\n## teammate\n\nteammate note\n');
      await cycle(r);
      assert.strictEqual(await texts(r.store, r.key), 'brand new Y|from file X|teammate note');
    }
    // the pending note was changed in Durbar meanwhile: Durbar's version is kept, and the state says so
    {
      let clock = Date.parse('2026-10-31T10:00:00.000Z');
      const r = rig({ now: () => new Date(clock) });
      await base(r);
      failing(r);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nidless\n');
      await cycle(r);
      clock += 60_000;
      const n = (await notesOf(r.store, r.key)).find((x) => x.text === 'idless')!;
      must(await r.store.update(r.key, 'proj', n.id, n.rev, { text: 'changed in Durbar' }));
      clock += 60_000;
      edit(r, '\nidless\n', '\nidless v2\n');
      const st = await cycle(r);
      assert.strictEqual(await texts(r.store, r.key), 'base|changed in Durbar');
      assert.match(st.state.info ?? '', /1 note added in notes\.md was changed in Durbar before reaching the file; Durbar's version was kept/);
    }
    // two equal sections in one file are two notes; equal text with different titles too
    {
      const r = rig();
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\nsame\n\n<!-- durbar-note -->\nsame\n\n<!-- durbar-note -->\n## T1\n\nbody\n\n<!-- durbar-note -->\n## T2\n\nbody\n');
      await cycle(r);
      assert.strictEqual(await texts(r.store, r.key), 'body|body|same|same');
    }
    // a deliberate copy (without the id) of a note already in the file is a new note
    {
      const r = rig();
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\n## idea\n\nidea\n');
      await cycle(r); // imported from the file and written back with its id
      assert.ok(/id=n-/.test(nodeFs.readFileSync(md(r.folder), 'utf8')));
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\n## idea\n\nidea\n');
      await cycle(r);
      assert.strictEqual(await texts(r.store, r.key), 'idea|idea');
    }
    // a typed note that never reached the file is not matched by a file section with the same text
    {
      const r = rig();
      failing(r);
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      const typed = must(await r.store.add(r.key, 'proj', { text: 'typed thing' })).note!;
      nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\ntyped thing\n\n<!-- durbar-note -->\nother text\n');
      await cycle(r);
      const ns = await notesOf(r.store, r.key);
      assert.deepStrictEqual(ns.map((n) => n.text).sort(), ['other text', 'typed thing', 'typed thing']);
      assert.deepStrictEqual([ns.find((n) => n.id === typed.id)!.text, ns.find((n) => n.id === typed.id)!.from], ['typed thing', 'typed'], 'the typed note is not touched');
    }
  });

  await test('review 4: pending ids across two stores, hand-edited and stale ones never let a section overwrite a note', async () => {
    const { parseNotesDoc } = require('../src/shared/notes') as typeof import('../src/shared/notes');
    const dir = (r: ReturnType<typeof rig>): string => path.join(r.folder, '..', 'userdata', 'notes');
    const raw = (r: ReturnType<typeof rig>): { filePending?: string[]; notes: Note[] } => JSON.parse(nodeFs.readFileSync(path.join(dir(r), nodeFs.readdirSync(dir(r)).find((f) => f.endsWith('.json'))!), 'utf8'));
    const eio = (c: ReturnType<typeof countingFs>): void => { c.hook.renameSync = () => { throw Object.assign(new Error('io'), { code: 'EIO' }); }; };
    // two stores on one folder: B still holds X as pending when A's write clears it; B's merge must not bring it back
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'base' }));
      await cycle(r);
      const b = new NotesStore(dir(r), { now: tickClock });
      await notesOf(b, r.key); // B caches the document before X exists, so its next change merges
      eio(r.c);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nX text\n');
      await cycle(r);
      const x = (await notesOf(r.store, r.key)).find((n) => n.text === 'X text')!;
      must(await b.add(r.key, 'proj', { text: 'from B while X is pending' }));
      assert.deepStrictEqual(raw(r).filePending, [x.id], 'a merge keeps a pending id that is still pending');
      await notesOf(b, r.key); // B caches X as pending
      delete r.c.hook.renameSync;
      assert.deepStrictEqual((await cycle(r)).state, {});
      assert.strictEqual(raw(r).filePending, undefined, 'the write cleared it');
      must(await b.add(r.key, 'proj', { text: 'from B after the write' }));
      assert.strictEqual(raw(r).filePending, undefined, 'the merge in B did not bring X back');
      // X's section removed and a new section without an id added: X stays
      const t = nodeFs.readFileSync(md(r.folder), 'utf8');
      const at = t.indexOf(`<!-- durbar-note id=${x.id}`);
      nodeFs.writeFileSync(md(r.folder), t.slice(0, at) + t.slice(t.indexOf('<!-- durbar-note', at + 5)) + '\n<!-- durbar-note -->\nnew Z\n');
      await syncNotesFile({ file: new NotesFile({ now: tickClock }), store: b, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true });
      assert.strictEqual((await notesOf(b, r.key)).find((n) => n.id === x.id)?.text, 'X text');
    }
    // a hand-edited filePending listing every note (and a bogus id): a note in the file and a typed note are never overwritten
    {
      const r = rig();
      nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
      nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\nfrom the file F\n');
      await cycle(r);
      const typed = must(await r.store.add(r.key, 'proj', { text: 'typed T' })).note!; // never written: no cycle after it
      const f = (await notesOf(r.store, r.key)).find((n) => n.text === 'from the file F')!;
      const doc = raw(r);
      const file = path.join(dir(r), nodeFs.readdirSync(dir(r)).find((n) => n.endsWith('.json'))!);
      nodeFs.writeFileSync(file, JSON.stringify({ ...doc, filePending: [f.id, typed.id, 'n-bogus0000000'] }));
      assert.deepStrictEqual(parseNotesDoc(nodeFs.readFileSync(file, 'utf8')).ok && (parseNotesDoc(nodeFs.readFileSync(file, 'utf8')) as { doc: { filePending?: string[] } }).doc.filePending, [f.id, typed.id], 'an id that is not a note is dropped when read');
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\nnew Z\n');
      const fresh2 = new NotesStore(dir(r), { now: tickClock });
      await syncNotesFile({ file: new NotesFile({ now: tickClock }), store: fresh2, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true });
      const ns = await notesOf(fresh2, r.key);
      assert.deepStrictEqual([ns.find((n) => n.id === f.id)?.text, ns.find((n) => n.id === typed.id)?.text, ns.some((n) => n.text === 'new Z')], ['from the file F', 'typed T', true]);
    }
    // a pending note deleted in Durbar leaves the pending list at the next import
    {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'base' }));
      await cycle(r);
      eio(r.c);
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\np1\n');
      await cycle(r);
      const p1 = (await notesOf(r.store, r.key)).find((n) => n.text === 'p1')!;
      must(await r.store.remove(r.key, 'proj', p1.id, p1.rev));
      nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\np2\n');
      await cycle(r);
      assert.ok(!(raw(r).filePending ?? []).includes(p1.id), 'a deleted note is not pending');
    }
  });

  await test('review 2: merging two documents keeps the newer fileImport', () => {
    const { mergeDocs, emptyNotesDoc } = require('../src/shared/notes') as typeof import('../src/shared/notes');
    const older = { ...emptyNotesDoc('p'), fileImport: { sha256: 'a'.repeat(64), at: '2026-10-31T10:00:00.000Z' } };
    const newer = { ...emptyNotesDoc('p'), fileImport: { sha256: 'b'.repeat(64), at: '2026-10-31T11:00:00.000Z' } };
    assert.strictEqual(mergeDocs(older, newer).fileImport?.sha256, 'b'.repeat(64));
    assert.strictEqual(mergeDocs(newer, older).fileImport?.sha256, 'b'.repeat(64));
  });

  await test('AC13/AC14: titles from the file are masked and lose bidi and zero-width characters; texts are masked, then cut', async () => {
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    const RLO = String.fromCharCode(0x202e), ZW = String.fromCharCode(0x200b), BOMC = String.fromCharCode(0xfeff);
    const long = 'w '.repeat(7_990) + GH + '\n' + 'tail\n'.repeat(2_000);
    nodeFs.writeFileSync(md(r.folder), `<!-- durbar-note -->\n## ${RLO}evil${ZW}title ${GH}${BOMC}\n\nshort\n\n<!-- durbar-note -->\n## long one\n\n${long}`);
    await cycle(r);
    const ns = await notesOf(r.store, r.key);
    const t = ns.find((n) => n.text === 'short')!;
    assert.strictEqual(t.title, 'eviltitle [redacted]');
    assert.ok(t.hidden, 'masking a title sets hidden');
    const l = ns.find((n) => n.title === 'long one')!;
    assert.ok(l.text.length <= NOTES_LIMITS.textChars && l.text.endsWith(CUT_LINE), 'cut to the cap with the visible line');
    assert.ok(!l.text.includes(GH.slice(0, 8)), 'a token across the cut leaves no piece (mask, then cut)');
  });

  await test('AC13 + review: a section that cannot be added (too long, over the cap) is not imported AND the file is not overwritten until it is removed', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'base' }));
    await cycle(r);
    const log = 'log line\n'.repeat(Math.ceil((NOTES_LIMITS.inputChars + 1) / 9));
    nodeFs.appendFileSync(md(r.folder), `\n<!-- durbar-note -->\n## pasted log\n\n${log}\n<!-- durbar-note -->\n## small\n\nok\n`);
    const pasted = nodeFs.readFileSync(md(r.folder), 'utf8');
    const st = await cycle(r);
    assert.match(st.state.error ?? '', /^1 section of notes\.md could not be added \(too long\)\. Durbar left the file as it is until they are fixed or removed\.$/);
    assert.strictEqual(nodeFs.readFileSync(md(r.folder), 'utf8'), pasted, 'the pasted log stays in the file');
    must(await r.store.add(r.key, 'proj', { text: 'a change in Durbar' }));
    assert.match((await cycle(r)).state.error ?? '', /could not be added/, 'still refused on the next cycle (after a change too)');
    assert.strictEqual(nodeFs.readFileSync(md(r.folder), 'utf8'), pasted);
    assert.deepStrictEqual((await notesOf(r.store, r.key)).map((n) => n.text).sort(), ['a change in Durbar', 'base', 'ok'], 'the rest is imported once, the log is not');
    // the person removes the log: the next cycle writes
    nodeFs.writeFileSync(md(r.folder), pasted.replace(`\n<!-- durbar-note -->\n## pasted log\n\n${log}`, '\n'));
    assert.deepStrictEqual((await cycle(r)).state, {});
    assert.strictEqual(nodeFs.readFileSync(md(r.folder), 'utf8'), writeNotesMd(await notesOf(r.store, r.key)));
    // over the cap: one over the store's 300, two past the parser's
    const f = rig();
    must(await f.store.add(f.key, 'proj', { text: 'local one' }));
    nodeFs.mkdirSync(path.join(f.folder, '.durbar', 'notes'), { recursive: true });
    let t = '';
    for (let i = 0; i < NOTES_LIMITS.notesPerFolder + 2; i++) t += `<!-- durbar-note -->\n## n${i}\n\nx${i}\n`;
    nodeFs.writeFileSync(md(f.folder), t);
    const fs2 = await cycle(f);
    assert.strictEqual((await notesOf(f.store, f.key)).length, NOTES_LIMITS.notesPerFolder);
    assert.match(fs2.state.error ?? '', /^3 sections of notes\.md could not be added \(over 300 notes\)/);
    assert.strictEqual(nodeFs.readFileSync(md(f.folder), 'utf8'), t, 'not overwritten');
    // overflow alone (the parser's cap, the store not full)
    const o = rig();
    nodeFs.mkdirSync(path.join(o.folder, '.durbar', 'notes'), { recursive: true });
    let t2 = '';
    for (let i = 0; i < NOTES_LIMITS.notesPerFolder + 1; i++) t2 += `<!-- durbar-note -->\n## m${i}\n\ny${i}\n`;
    nodeFs.writeFileSync(md(o.folder), t2);
    assert.match((await cycle(o)).state.error ?? '', /^1 section of notes\.md could not be added \(over 300 notes\)/);
    assert.strictEqual(nodeFs.readFileSync(md(o.folder), 'utf8'), t2);
  });

  await test('review Q1: the file gets the notes masked with the CURRENT folder values; since PR 931 the store is masked too, and a later file read is no edit', async () => {
    const r = rig();
    const n = must(await r.store.add(r.key, 'proj', { text: `deploy with ${KNOWN} today` })).note!; // the value was not known when saved
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    await cycle(r, [KNOWN]);
    const disk = nodeFs.readFileSync(md(r.folder), 'utf8');
    assert.ok(!disk.includes(KNOWN) && disk.includes('deploy with [redacted] today'), 'the shared file never holds the value');
    nodeFs.writeFileSync(md(r.folder), disk + '\n<!-- durbar-note -->\nunrelated new note\n');
    await cycle(r, [KNOWN]);
    const after = (await notesOf(r.store, r.key)).find((x) => x.id === n.id)!;
    assert.deepStrictEqual([after.rev, after.fileEdited], [2, false], 'masked in the store once (review of PR 931), and its copy in the file is not an edit');
    assert.ok(!after.text.includes(KNOWN) && after.hidden, 'the value does not stay in the local store');
    assert.ok(!nodeFs.readFileSync(md(r.folder), 'utf8').includes(KNOWN));
    must(await r.store.update(r.key, 'proj', n.id, after.rev, { text: `now ${KNOWN} again` }));
    await cycle(r, [KNOWN]);
    assert.ok(nodeFs.readFileSync(md(r.folder), 'utf8').includes('now [redacted] again'), 'an edit reaches the file (masked again)');
  });

  await test('AC15/AC7: the byte cap applies before decoding: a file over mdBytes is never read; a file that grows while read is refused', async () => {
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    const fd = nodeFs.openSync(md(r.folder), 'w');
    nodeFs.ftruncateSync(fd, NOTES_LIMITS.mdBytes + 1); // sparse: no 14 MB written
    nodeFs.closeSync(fd);
    const st = await cycle(r);
    assert.strictEqual(st.state.error, NOTES_MD_UNREADABLE);
    assert.ok(!r.c.calls.some((x) => x.m === 'readSync'), 'not one byte read');
    assert.ok(!r.c.calls.some((x) => x.m === 'renameSync'), 'not overwritten');
    // lstat said small (the file grew after it): fstat still caps it before one byte is read or decoded
    const b = rig();
    nodeFs.mkdirSync(path.join(b.folder, '.durbar', 'notes'), { recursive: true });
    const bfd = nodeFs.openSync(md(b.folder), 'w');
    nodeFs.ftruncateSync(bfd, NOTES_LIMITS.mdBytes + 1);
    nodeFs.closeSync(bfd);
    b.c.hook.lstatSync = (real, p, o) => (p === md(b.folder) ? Object.assign(real(p, o) as nodeFs.Stats, { size: 10 }) : real(p, o));
    assert.strictEqual((await cycle(b)).state.error, NOTES_MD_UNREADABLE);
    assert.ok(!b.c.calls.some((x) => x.m === 'readSync'), 'fstat over the cap: not one byte read');
    // fstat says small, the file has more: at most size + 1 bytes are read
    const g = rig();
    nodeFs.mkdirSync(path.join(g.folder, '.durbar', 'notes'), { recursive: true });
    nodeFs.writeFileSync(md(g.folder), 'z'.repeat(5_000));
    g.c.hook.fstatSync = (real, f) => Object.assign(real(f) as nodeFs.Stats, { size: 10 });
    const res = readCapped(g.c.fs, nodeFs.constants, md(g.folder), NOTES_LIMITS.mdBytes);
    assert.deepStrictEqual([res.ok, (res as { code?: string }).code], [false, 'changing']);
    const reads = g.c.calls.filter((x) => x.m === 'readSync').map((x) => x.a[3] as number);
    assert.ok(reads.every((n) => n <= 11), `reads stay within size + 1 (${reads})`);
    // a hard link to a file elsewhere is refused
    const h = rig();
    nodeFs.mkdirSync(path.join(h.folder, '.durbar', 'notes'), { recursive: true });
    const elsewhere = path.join(h.folder, '..', 'private.txt');
    nodeFs.writeFileSync(elsewhere, `<!-- durbar-note -->\n## private\n\n${GH}\n`);
    try { nodeFs.linkSync(elsewhere, md(h.folder)); } catch (e) { return skip(`no hard links here (${(e as { code?: string }).code})`); }
    const hs = await cycle(h);
    assert.match(hs.state.error ?? '', /hard link/);
    assert.strictEqual((await notesOf(h.store, h.key)).length, 0);
  });

  await test('AC15: sections past notesPerFolder are counted without being built; a hostile file at the cap stays within a generous CPU budget', () => {
    let head = '';
    for (let i = 0; i < NOTES_LIMITS.notesPerFolder; i++) head += `<!-- durbar-note -->\n## t${i}\n\nx\n`;
    const over = head + '<!-- durbar-note id=n-aaaaaaaaaaaa -->\n## over\n\n' + 'a\n'.repeat(100_000) + '## heading-like\n'.repeat(1_000);
    // count array pushes during the parse (deterministic, unlike a timing): the 100,000 lines past the cap must never be collected
    const push = Array.prototype.push;
    let pushes = 0;
    Array.prototype.push = function (this: unknown[], ...items: unknown[]): number { pushes++; return push.apply(this, items); };
    let p: ReturnType<typeof parseNotesMd>;
    try { p = parseNotesMd(over); } finally { Array.prototype.push = push; }
    assert.ok(p.ok && p.sections.length === NOTES_LIMITS.notesPerFolder && p.overflow === 1, JSON.stringify(p.ok && [p.sections.length, p.overflow]));
    assert.ok(pushes < 10_000, `${pushes} pushes: the section past the cap was built`);
    const line = '<!-- durbar-note id=n-aaaaaaaaaaaa created=2026-10-31T10:00:00Z updated=2026-10-31T10:00:00Z done -->\n';
    const s = line.repeat(Math.floor(NOTES_LIMITS.mdBytes / line.length));
    const t0 = process.cpuUsage();
    const q = parseNotesMd(s);
    const used = process.cpuUsage(t0);
    const ms = (used.user + used.system) / 1000;
    assert.ok(q.ok && q.sections.length === NOTES_LIMITS.notesPerFolder && q.overflow > 100_000);
    assert.ok(ms < 5_000, `parse took ${ms.toFixed(0)} ms of CPU`);
  });

  await test('AC15: a file that does not parse is not parsed again while its bytes stay the same', async () => {
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\n## a\n\n=======\n');
    assert.strictEqual((await cycle(r)).state.error, NOTES_MD_UNREADABLE);
    const split = String.prototype.split;
    let splits = 0;
    String.prototype.split = function (this: string, ...a: Parameters<typeof split>): string[] { splits++; return split.apply(this, a); } as typeof split;
    let again: Awaited<ReturnType<typeof cycle>>;
    try { again = await cycle(r); } finally { String.prototype.split = split; }
    assert.strictEqual(again.state.error, NOTES_MD_UNREADABLE);
    assert.strictEqual(splits, 0, 'the same conflicting bytes are not parsed again');
    nodeFs.writeFileSync(md(r.folder), '<!-- durbar-note -->\n## a\n\nfixed\n');
    assert.deepStrictEqual((await cycle(r)).state, {}, 'a fixed file is read again');
  });

  await test('AC4: Windows rename retry: EPERM once succeeds after 200 ms, twice gives the FR-053 message, the store is untouched', async () => {
    for (const times of [1, 2]) {
      const sleeps: number[] = [];
      const r = rig({ file: { platform: 'win32', pause: (ms) => { sleeps.push(ms); } } });
      must(await r.store.add(r.key, 'proj', { text: 'hello' }));
      const storeFile = nodeFs.readdirSync(path.join(r.folder, '..', 'userdata', 'notes')).find((f) => f.endsWith('.json'))!;
      const storeBefore = nodeFs.readFileSync(path.join(r.folder, '..', 'userdata', 'notes', storeFile));
      let left = times;
      r.c.hook.renameSync = (real, a, b) => { if (left-- > 0) throw Object.assign(new Error('busy'), { code: 'EPERM' }); return real(a, b); };
      const st = await cycle(r);
      assert.deepStrictEqual(sleeps, [200]);
      if (times === 1) {
        assert.deepStrictEqual(st.state, {});
        assert.ok(nodeFs.existsSync(md(r.folder)));
      } else {
        assert.strictEqual(st.state.error, 'Could not write .durbar/notes/notes.md: EPERM');
        assert.deepStrictEqual(nodeFs.readdirSync(path.join(r.folder, '.durbar', 'notes')), ['.gitignore'], 'temp file removed');
        assert.ok(storeBefore.equals(nodeFs.readFileSync(path.join(r.folder, '..', 'userdata', 'notes', storeFile))), 'the local store is untouched');
      }
    }
    // a change during the 200 ms wait is caught before the second rename
    {
      const r = rig({ file: { platform: 'win32', pause: () => { nodeFs.appendFileSync(md(r.folder), '\n<!-- durbar-note -->\n## while waiting\n\nx\n'); } } });
      must(await r.store.add(r.key, 'proj', { text: 'hello' }));
      await cycle(r);
      must(await r.store.add(r.key, 'proj', { text: 'again' }));
      let left = 1;
      r.c.hook.renameSync = (real, a, b) => { if (left-- > 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(a, b); };
      const st = await cycle(r);
      assert.strictEqual(st.retry, true, 'checked again after the wait');
      assert.ok(nodeFs.readFileSync(md(r.folder), 'utf8').includes('while waiting'), 'the outside edit is not overwritten');
    }
    // not Windows: no retry
    const r = rig({ file: { platform: 'linux', pause: () => { throw new Error('no pause expected'); } } });
    must(await r.store.add(r.key, 'proj', { text: 'hello' }));
    r.c.hook.renameSync = () => { throw Object.assign(new Error('x'), { code: 'EPERM' }); };
    const st = await cycle(r);
    assert.strictEqual(st.state.error, 'Could not write .durbar/notes/notes.md: EPERM');
    assert.strictEqual(r.c.calls.filter((x) => x.m === 'renameSync').length, 1);
  });

  await test('AC6: between the temp write and the rename, a swapped .durbar, a notes.md turned into a link, or a changed hash is caught', async () => {
    const outside = fresh('outside');
    const swaps: [string, (r: ReturnType<typeof rig>) => void, RegExp][] = [
      ['.durbar real path moved outside', (r) => { const d = path.join(r.folder, '.durbar'); r.c.hook.realpathSync = (real, p) => (p === d ? outside : real(p)); }, /leads outside/],
      ['notes.md changed', (r) => { nodeFs.writeFileSync(md(r.folder), nodeFs.readFileSync(md(r.folder), 'utf8') + '\n<!-- durbar-note -->\n## agent added\n\nhi\n'); }, /changed while Durbar was writing/],
    ];
    if (canLink) {
      swaps.push(['.durbar swapped for a link', (r) => { const d = path.join(r.folder, '.durbar'); nodeFs.renameSync(d, d + '-old'); nodeFs.symlinkSync(outside, d, 'dir'); }, /\.durbar is a link/]);
      swaps.push(['notes.md turned into a link', (r) => { nodeFs.unlinkSync(md(r.folder)); nodeFs.writeFileSync(path.join(outside, 'target.md'), 'x'); nodeFs.symlinkSync(path.join(outside, 'target.md'), md(r.folder), 'file'); }, /notes\.md is a link/]);
    } else skip('no symbolic links here: the link swaps are not run');
    for (const [name, swap, why] of swaps) {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'one' }));
      await cycle(r);
      must(await r.store.add(r.key, 'proj', { text: 'two' }));
      r.c.calls.length = 0;
      let armed = true;
      r.c.hook.closeSync = (real, fd) => { const out = real(fd); if (armed && r.c.calls.some((x) => x.m === 'openSync' && x.p.endsWith('.tmp'))) { armed = false; swap(r); } return out; };
      const st = await cycle(r);
      assert.match(st.state.error ?? '', why, name);
      assert.ok(!r.c.calls.some((x) => x.m === 'renameSync'), `${name}: no rename`);
      delete r.c.hook.realpathSync;
      for (const f of nodeFs.readdirSync(outside)) assert.ok(!f.endsWith('.tmp') && f !== 'notes.md', `${name}: nothing landed outside (${f})`);
      if (name === 'notes.md changed') {
        assert.strictEqual(st.retry, true, 'the write runs again next cycle');
        assert.ok(!nodeFs.readdirSync(path.join(r.folder, '.durbar', 'notes')).some((f) => f.endsWith('.tmp')), 'temp file deleted');
        const st2 = await cycle(r);
        assert.deepStrictEqual(st2.state, {});
        const ns = await notesOf(r.store, r.key);
        assert.ok(ns.some((n) => n.title === 'agent added' && n.from === 'file'), 'the outside edit was imported, not overwritten');
        assert.ok(nodeFs.readFileSync(md(r.folder), 'utf8').includes('two'));
      }
      for (const f of nodeFs.readdirSync(outside)) nodeFs.rmSync(path.join(outside, f), { force: true });
    }
  });

  await test('AC7: Durbar never writes a notes.md over mdBytes', async () => {
    const r = rig();
    const big = await r.file.syncOut(r.folder, 'x'.repeat(NOTES_LIMITS.mdBytes + 1), null);
    assert.deepStrictEqual([big.ok, (big as { code?: string }).code], [false, 'cap']);
    assert.ok(!nodeFs.existsSync(path.join(r.folder, '.durbar')), 'nothing created');
  });

  const nd = (folder: string): string => path.join(folder, '.durbar', 'notes');
  const ign = (folder: string): string => path.join(nd(folder), '.gitignore');
  const gitOut = (cwd: string, ...args: string[]): string | undefined => { try { return execFileSync('git', ['-c', 'core.excludesFile=', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull, HOME: cwd } }); } catch { return undefined; } };
  const haveGit = gitOut(root, '--version') !== undefined;

  await test('.gitignore: "*" is created before the first write and kept; a changed, oversized or linked one stops every write; a missing one comes back', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    assert.deepStrictEqual((await cycle(r)).state, {});
    assert.strictEqual(nodeFs.readFileSync(ign(r.folder), 'utf8'), '*\n');
    if (posix) assert.strictEqual(nodeFs.statSync(ign(r.folder)).mode & 0o777, 0o600);
    // an edit by someone: nothing is written until it is "*" again (the notes could be committed otherwise)
    nodeFs.writeFileSync(ign(r.folder), '!notes.md\n');
    must(await r.store.add(r.key, 'proj', { text: 'second' }));
    const before = nodeFs.readFileSync(md(r.folder));
    const st = await cycle(r);
    assert.match(st.state.error ?? '', /\.gitignore in \.durbar\/notes is not "\*"/);
    assert.ok(before.equals(nodeFs.readFileSync(md(r.folder))), 'notes.md not written');
    assert.ok(!nodeFs.readdirSync(nd(r.folder)).some((f) => f.endsWith('.tmp')), 'no temp file left');
    nodeFs.writeFileSync(ign(r.folder), '*'); // no newline: still "*"
    assert.deepStrictEqual((await cycle(r)).state, {});
    nodeFs.writeFileSync(ign(r.folder), '*\n' + '#'.repeat(64));
    must(await r.store.add(r.key, 'proj', { text: 'third' }));
    assert.match((await cycle(r)).state.error ?? '', /\.gitignore is too large/);
    nodeFs.unlinkSync(ign(r.folder)); // gone (a pull, an agent): it comes back before the write
    assert.deepStrictEqual((await cycle(r)).state, {});
    assert.strictEqual(nodeFs.readFileSync(ign(r.folder), 'utf8'), '*\n');
    if (canLink) {
      const elsewhere = path.join(fresh('x'), 'ig');
      nodeFs.writeFileSync(elsewhere, '*\n');
      nodeFs.unlinkSync(ign(r.folder));
      nodeFs.symlinkSync(elsewhere, ign(r.folder), 'file');
      must(await r.store.add(r.key, 'proj', { text: 'fourth' }));
      assert.match((await cycle(r)).state.error ?? '', /\.gitignore is a link/);
      assert.strictEqual(nodeFs.readFileSync(elsewhere, 'utf8'), '*\n', 'the link target is untouched');
    }
  });

  await test('.gitignore: changed after the first check and before the rename: the second check refuses and nothing is replaced', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    assert.deepStrictEqual((await cycle(r)).state, {});
    const before = nodeFs.readFileSync(md(r.folder));
    must(await r.store.add(r.key, 'proj', { text: 'more' }));
    let done = false;
    r.c.hook.fsyncSync = (real, fd) => { const out = real(fd); if (!done) { done = true; nodeFs.writeFileSync(ign(r.folder), '!notes.md\n'); } return out; }; // the temp file is written; the second check is next
    const st = await cycle(r);
    assert.ok(done && /not "\*"/.test(st.state.error ?? ''), JSON.stringify(st));
    assert.ok(before.equals(nodeFs.readFileSync(md(r.folder))), 'notes.md not replaced');
    assert.ok(!nodeFs.readdirSync(nd(r.folder)).some((f) => f.endsWith('.tmp')), 'temp file removed');
  });

  await test('.gitignore: a folder or a hard link in its place is refused; it is created with O_CREAT, O_EXCL and O_NOFOLLOW', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    nodeFs.mkdirSync(ign(r.folder), { recursive: true });
    assert.match((await cycle(r)).state.error ?? '', /\.gitignore is not a regular file/);
    nodeFs.rmdirSync(ign(r.folder));
    const k = nodeFs.constants;
    let seen = false;
    r.c.hook.openSync = (real, p, ...rest) => {
      if (String(p).endsWith('.gitignore') && ((rest[0] as number) & k.O_WRONLY)) { seen = true; const f = rest[0] as number; assert.ok((f & k.O_CREAT) && (f & k.O_EXCL), 'created exclusively'); if (k.O_NOFOLLOW) assert.ok(f & k.O_NOFOLLOW, 'no following'); }
      return real(p, ...rest);
    };
    assert.deepStrictEqual((await cycle(r)).state, {});
    assert.ok(seen);
    if (canLink) {
      const r2 = rig();
      must(await r2.store.add(r2.key, 'proj', { text: 'mine' }));
      nodeFs.mkdirSync(nd(r2.folder), { recursive: true });
      nodeFs.writeFileSync(path.join(r2.folder, 'other'), '*\n');
      nodeFs.linkSync(path.join(r2.folder, 'other'), ign(r2.folder));
      assert.match((await cycle(r2)).state.error ?? '', /\.gitignore has more than one link/);
    }
  });

  await test('.durbar/notes that is a link (at once or swapped before the rename) is refused and nothing lands outside; a file in place of .durbar is refused', async () => {
    if (!canLink) return skip('this account cannot make symbolic links');
    const outside = fresh('outside');
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    nodeFs.mkdirSync(path.join(r.folder, '.durbar'));
    nodeFs.symlinkSync(outside, nd(r.folder), 'dir');
    assert.match((await cycle(r)).state.error ?? '', /notes is a link/);
    assert.deepStrictEqual(nodeFs.readdirSync(outside), [], 'nothing written outside');
    const r2 = rig();
    must(await r2.store.add(r2.key, 'proj', { text: 'mine' }));
    let swapped = false;
    r2.c.hook.fsyncSync = (real, fd) => { const out = real(fd); if (!swapped) { swapped = true; nodeFs.rmSync(nd(r2.folder), { recursive: true }); nodeFs.symlinkSync(outside, nd(r2.folder), 'dir'); } return out; }; // after the temp file is written, before the second check
    const st = await cycle(r2);
    assert.ok(swapped && /notes is a link/.test(st.state.error ?? ''), JSON.stringify(st));
    assert.ok(!nodeFs.existsSync(path.join(outside, 'notes.md')), 'notes.md never landed outside');
    const r3 = rig();
    nodeFs.writeFileSync(path.join(r3.folder, '.durbar'), 'x');
    must(await r3.store.add(r3.key, 'proj', { text: 'mine' }));
    assert.match((await cycle(r3)).state.error ?? '', /\.durbar is not a folder/);
  });

  await test('the choice for git: no .gitignore is created or checked; allowGit removes only a file holding exactly "*"', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    const run = (): ReturnType<typeof syncNotesFile> => syncNotesFile({ file: r.file, store: r.store, folderKey: r.key, folderName: 'proj', folderPath: r.folder, values: [], now: tickClock, create: true, git: true });
    assert.deepStrictEqual((await run()).state, {});
    assert.ok(!nodeFs.existsSync(ign(r.folder)) && nodeFs.existsSync(md(r.folder)), 'notes.md without a .gitignore');
    nodeFs.writeFileSync(ign(r.folder), 'my own rules\n'); // not checked, not touched
    must(await r.store.add(r.key, 'proj', { text: 'more' }));
    assert.deepStrictEqual((await run()).state, {});
    assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), false, 'a .gitignore with other text stays');
    assert.strictEqual(nodeFs.readFileSync(ign(r.folder), 'utf8'), 'my own rules\n');
    nodeFs.writeFileSync(ign(r.folder), '*\n');
    assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), true);
    assert.ok(!nodeFs.existsSync(ign(r.folder)), 'Durbar\'s own is gone');
    assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), false, 'nothing left to remove');
    assert.strictEqual(r.file.allowGit(fresh('none'), 'a:1'), false, 'no .durbar: nothing');
    if (canLink) {
      const other = path.join(fresh('x'), 'ig');
      nodeFs.writeFileSync(other, '*\n');
      nodeFs.symlinkSync(other, ign(r.folder), 'file');
      assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), false, 'a link is never followed or removed');
      assert.ok(nodeFs.existsSync(other));
    }
  });

  await test('real git: git add -A never stages the notes (spaces, NFC and NFD names, leading # and !, *, a tracked .gitignore holding "*"); the choice for git stages them', async () => {
    if (!haveGit) return skip('no git on this machine');
    const file = new NotesFile({ now: tickClock });
    const sync = (repo: string, folder: string, store: NotesStore, git: boolean): ReturnType<typeof syncNotesFile> =>
      syncNotesFile({ file, store, folderKey: folder, folderName: 'proj', folderPath: folder, values: [], now: tickClock, create: true, git });
    for (const name of ['proj', 'my project', 'café', 'café', '#hash', '!bang', 'a*b']) {
      const repo = fresh('repo');
      assert.ok(gitOut(repo, 'init', '-q') !== undefined, 'git init');
      const folder = path.join(repo, name);
      nodeFs.mkdirSync(folder);
      nodeFs.writeFileSync(path.join(folder, 'code.txt'), 'x');
      const store = new NotesStore(path.join(repo, '..', 'userdata', 'notes'), { now: tickClock });
      must(await store.add(folder, 'proj', { text: 'private idea' }));
      assert.deepStrictEqual((await sync(repo, folder, store, false)).state, {}, name);
      gitOut(repo, 'add', '-A');
      const staged = (gitOut(repo, 'diff', '--cached', '--name-only', '-z') ?? '').split('\0').filter(Boolean);
      assert.ok(staged.length === 1 && staged[0].endsWith('code.txt'), `${JSON.stringify(name)}: only code.txt is staged (${JSON.stringify(staged)})`);
      assert.ok(!(gitOut(repo, 'status', '--porcelain', '-uall') ?? '').includes('.durbar'), `${JSON.stringify(name)}: .durbar is not in git status`);
    }
    const repo = fresh('repo2');
    gitOut(repo, 'init', '-q');
    const store = new NotesStore(path.join(repo, '..', 'userdata', 'notes'), { now: tickClock });
    must(await store.add(repo, 'proj', { text: 'shared idea' }));
    assert.deepStrictEqual((await sync(repo, repo, store, true)).state, {});
    gitOut(repo, 'add', '-A');
    assert.ok((gitOut(repo, 'diff', '--cached', '--name-only') ?? '').includes('.durbar/notes/notes.md'), 'the choice for git: staged');
    // a .gitignore already tracked and holding "*" is accepted; one shipped with other text stops the write
    const t = fresh('repo3');
    gitOut(t, 'init', '-q');
    nodeFs.mkdirSync(nd(t), { recursive: true });
    nodeFs.writeFileSync(ign(t), '*\n');
    gitOut(t, 'add', '-f', '.durbar/notes/.gitignore');
    const st3 = new NotesStore(path.join(t, '..', 'userdata', 'notes'), { now: tickClock });
    must(await st3.add(t, 'proj', { text: 'x' }));
    assert.deepStrictEqual((await sync(t, t, st3, false)).state, {});
    gitOut(t, 'add', '-A');
    assert.ok(!(gitOut(t, 'diff', '--cached', '--name-only') ?? '').includes('notes.md'), 'a tracked "*" still ignores notes.md');
    nodeFs.writeFileSync(ign(t), '!notes.md\n');
    nodeFs.unlinkSync(md(t));
    assert.match((await sync(t, t, st3, false)).state.error ?? '', /is not "\*"/);
    assert.ok(!nodeFs.existsSync(md(t)), 'refused: nothing written');
  });

  await test('.gitignore must be exactly "*", "*\\n" or "*\\r\\n": a leading space, tab, VT, FF or NBSP is refused by Durbar and real git stages the notes with each', async () => {
    for (const bad of [' *', '\t*', '\v*', '\f*', ' *', '* x', '**\n', '*\n\n#']) {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'mine' }));
      nodeFs.mkdirSync(nd(r.folder), { recursive: true });
      nodeFs.writeFileSync(ign(r.folder), bad);
      assert.match((await cycle(r)).state.error ?? '', /is not "\*"/, JSON.stringify(bad));
      assert.ok(!nodeFs.existsSync(md(r.folder)), `${JSON.stringify(bad)}: nothing written`);
      assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), false, `${JSON.stringify(bad)}: not deleted as Durbar's`);
      assert.ok(nodeFs.existsSync(ign(r.folder)));
    }
    for (const good of ['*', '*\n', '*\r\n']) {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'mine' }));
      nodeFs.mkdirSync(nd(r.folder), { recursive: true });
      nodeFs.writeFileSync(ign(r.folder), good);
      assert.deepStrictEqual((await cycle(r)).state, {}, JSON.stringify(good));
    }
    if (!haveGit) return skip('no git on this machine');
    for (const [content, stages] of [[' *', true], ['\t*', true], ['\v*', true], ['\f*', true], [' *', true], ['*', false], ['*\n', false], ['*\r\n', false]] as const) {
      const repo = fresh('gitexact');
      gitOut(repo, 'init', '-q');
      nodeFs.mkdirSync(nd(repo), { recursive: true });
      nodeFs.writeFileSync(ign(repo), content);
      nodeFs.writeFileSync(md(repo), 'notes\n');
      gitOut(repo, 'add', '-A');
      const staged = (gitOut(repo, 'diff', '--cached', '--name-only') ?? '').includes('notes.md');
      assert.strictEqual(staged, stages, `git with ${JSON.stringify(content)}: notes.md ${stages ? 'is' : 'is not'} staged`);
    }
  });

  await test('Delete the file: the .gitignore goes only when nothing else is in the folder (a crash leftover stays ignored, real git)', async () => {
    const folder = fresh('del');
    const store = new NotesStore(path.join(folder, '..', 'userdata', 'notes'), { now: tickClock });
    must(await store.add(folder, 'proj', { text: 'secret idea' }));
    await syncNotesFile({ file: new NotesFile({ now: tickClock }), store, folderKey: folder, folderName: 'proj', folderPath: folder, values: [], now: tickClock, create: true });
    const file = new NotesFile({ now: tickClock });
    const mirror = await store.getMirror(folder);
    nodeFs.writeFileSync(path.join(nd(folder), '.notes.md.1.abc.tmp'), 'secret idea\n');
    const res = file.remove(folder, mirror, file.ignoreId(folder));
    assert.deepStrictEqual(res, { removed: true, dirRemoved: false }, JSON.stringify(res));
    assert.strictEqual(nodeFs.readFileSync(ign(folder), 'utf8'), '*\n', 'the .gitignore stays');
    if (haveGit) { gitOut(folder, 'init', '-q'); gitOut(folder, 'add', '-A'); assert.strictEqual((gitOut(folder, 'diff', '--cached', '--name-only') ?? '').trim(), '', 'nothing staged'); }
    nodeFs.unlinkSync(path.join(nd(folder), '.notes.md.1.abc.tmp'));
    assert.deepStrictEqual(file.remove(folder, mirror, file.ignoreId(folder)), { removed: false, dirRemoved: false, why: 'There was no .durbar/notes/notes.md to delete.' });
  });

  await test('a .gitignore Durbar did not make is never deleted (allowGit, Delete the file); the folder then stays', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    assert.deepStrictEqual((await cycle(r)).state, {});
    assert.strictEqual(r.file.allowGit(r.folder, undefined), false);
    assert.ok(nodeFs.existsSync(ign(r.folder)));
    const res = r.file.remove(r.folder, await r.store.getMirror(r.key), undefined);
    assert.deepStrictEqual(res, { removed: true, dirRemoved: false });
    assert.ok(nodeFs.existsSync(ign(r.folder)), 'still there, and the folder with it');
  });

  await test('a notes.md already tracked by git stays tracked: the notes Durbar writes into it are staged (what the dialog says)', async () => {
    if (!haveGit) return skip('no git on this machine');
    const repo = fresh('tracked');
    gitOut(repo, 'init', '-q');
    nodeFs.mkdirSync(nd(repo), { recursive: true });
    nodeFs.writeFileSync(md(repo), writeNotesMd([]));
    gitOut(repo, 'add', '-f', '.durbar/notes/notes.md');
    gitOut(repo, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', 'commit', '-q', '-m', 'x');
    const st = new NotesStore(path.join(repo, '..', 'userdata', 'notes'), { now: tickClock });
    must(await st.add(repo, 'proj', { text: 'private idea' }));
    assert.deepStrictEqual((await syncNotesFile({ file: new NotesFile({ now: tickClock }), store: st, folderKey: repo, folderName: 'proj', folderPath: repo, values: [], now: tickClock, create: true })).state, {});
    gitOut(repo, 'add', '-A');
    assert.ok((gitOut(repo, 'diff', '--cached', '--name-only') ?? '').includes('.durbar/notes/notes.md'), 'git keeps tracking it: staged');
  });

  await test('real path equal to the path (checkDir): a folder whose real path is another folder inside its parent is refused', async () => {
    const r = rig();
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'other'));
    r.c.hook.realpathSync = (real, p) => (p === nd(r.folder) ? path.join(r.folder, '.durbar', 'other') : real(p));
    assert.match((await cycle(r)).state.error ?? '', /notes leads outside the folder/);
    assert.ok(!nodeFs.existsSync(md(r.folder)));
  });

  await test('without O_NOFOLLOW (Windows): a linked .gitignore is refused by the lstat check, allowGit and Delete never follow it, and a swap of .durbar/notes after the read stops the unlink', async () => {
    if (!canLink) return skip('this account cannot make symbolic links');
    const k = { ...nodeFs.constants } as unknown as NonNullable<ConstructorParameters<typeof NotesFile>[0]>['flags'] & { O_NOFOLLOW?: number };
    delete (k as { O_NOFOLLOW?: number }).O_NOFOLLOW;
    const r = rig({ file: { flags: k } });
    must(await r.store.add(r.key, 'proj', { text: 'mine' }));
    assert.deepStrictEqual((await cycle(r)).state, {});
    const target = path.join(fresh('x'), 'ig');
    nodeFs.writeFileSync(target, '*\n');
    nodeFs.unlinkSync(ign(r.folder));
    nodeFs.symlinkSync(target, ign(r.folder), 'file');
    must(await r.store.add(r.key, 'proj', { text: 'again' }));
    assert.match((await cycle(r)).state.error ?? '', /\.gitignore is a link/);
    assert.strictEqual(r.file.allowGit(r.folder, r.file.ignoreId(r.folder)), false);
    assert.ok(nodeFs.lstatSync(ign(r.folder)).isSymbolicLink() && nodeFs.existsSync(target), 'the link and its target stay');
    // a swap of the folder between the read and the unlink: the other folder's .gitignore survives
    const r2 = rig();
    must(await r2.store.add(r2.key, 'proj', { text: 'mine' }));
    assert.deepStrictEqual((await cycle(r2)).state, {});
    const outside = fresh('outside');
    nodeFs.writeFileSync(path.join(outside, '.gitignore'), '*\n');
    let swapped = false;
    r2.c.hook.realpathSync = (real, p) => { if (!swapped && String(p) === ign(r2.folder)) { swapped = true; nodeFs.rmSync(nd(r2.folder), { recursive: true }); nodeFs.symlinkSync(outside, nd(r2.folder), 'dir'); } return real(p); };
    assert.strictEqual(r2.file.allowGit(r2.folder, r2.file.ignoreId(r2.folder)), false);
    assert.ok(swapped && nodeFs.existsSync(path.join(outside, '.gitignore')), 'the other folder\'s .gitignore is not deleted');
  });

  await test('ownership of the .gitignore is device, inode AND birth time: the same inode with another birth time, or another inode, is not Durbar\'s (allowGit and Delete keep it)', async () => {
    const withBirth = (birth: bigint): NotesFileFs => ({ ...nodeFs, lstatSync: (p: nodeFs.PathLike, o?: unknown) => { const st = (nodeFs.lstatSync as (p: nodeFs.PathLike, o?: unknown) => nodeFs.Stats)(p, o); return (o as { bigint?: boolean } | undefined)?.bigint && String(p).endsWith('.gitignore') ? Object.assign(Object.create(st), { birthtimeNs: birth }) : st; } }) as unknown as NotesFileFs;
    const B1 = 2_000_000_000_000_000_000n;
    const setup = async (): Promise<{ folder: string; id: string; store: NotesStore }> => {
      const r = rig();
      must(await r.store.add(r.key, 'proj', { text: 'mine' }));
      assert.deepStrictEqual((await cycle(r)).state, {});
      return { folder: r.folder, id: new NotesFile({ fs: withBirth(B1) }).ignoreId(r.folder)!, store: r.store };
    };
    const a = await setup();
    assert.ok(a.id.endsWith(`:${B1}`), a.id);
    const [dev, ino] = a.id.split(':');
    const other = new NotesFile({ fs: withBirth(B1 + 1n) });
    assert.strictEqual(other.allowGit(a.folder, a.id), false, 'same inode, another birth time: not the file Durbar made');
    assert.strictEqual(new NotesFile({ fs: withBirth(B1) }).allowGit(a.folder, `${dev}:${BigInt(ino) + 1n}:${B1}`), false, 'another inode');
    assert.strictEqual(new NotesFile({ fs: withBirth(B1) }).allowGit(a.folder, `${BigInt(dev) + 1n}:${ino}:${B1}`), false, 'another device');
    assert.ok(nodeFs.existsSync(ign(a.folder)), 'kept');
    const b = await setup();
    const mirror = await b.store.getMirror(b.folder);
    assert.strictEqual(other.remove(b.folder, mirror, b.id).ignoreDropped, undefined, 'Delete the file keeps a .gitignore with another birth time');
    assert.ok(nodeFs.existsSync(ign(b.folder)));
    assert.strictEqual(new NotesFile({ fs: withBirth(B1) }).allowGit(a.folder, a.id), true, 'the same identity: deleted');
  });

  await test('FR-054: stray text before the first note is reported once as info', async () => {
    const r = rig();
    nodeFs.mkdirSync(path.join(r.folder, '.durbar', 'notes'), { recursive: true });
    nodeFs.writeFileSync(md(r.folder), 'random words\n\n<!-- durbar-note -->\n## a\n\nb\n');
    const st = await cycle(r);
    assert.strictEqual(st.state.info, '1 line of text outside notes in notes.md was removed.', 'loud, not silent');
    assert.strictEqual((await cycle(r)).state.info, undefined, 'the file written back has no stray text');
  });
  // ---- spec 060 FR-518 (#1620): notes.md writes through the shared atomic helper; pins run on the real module, then on mutant copies ----
  await test('FR-518: the hash re-check runs before the rename and before the Windows retry; a failed write leaves the old file whole and no temp; pins and mutants', async () => {
    const pins = await filePins(NotesFile, path.join(__dirname, '..', 'src', 'main', 'notesfile.js'));
    console.log(`  FR-518 pins: ${pins} asserts on the real module`);
    assert.strictEqual(pins, (posix && canLink ? 28 : posix ? 25 : 24) + (canFifo ? 1 : 0), 'FR-518 pins: the exact assert count (a deleted or skipped pin shows here)');
    const compiled = path.join(__dirname, '..', 'src', 'main', 'notesfile.js');
    const js = nodeFs.readFileSync(compiled, 'utf8');
    const IO = /\(0, atomicwrite_1\.nodeAtomicIo\)\(this\.fs, this\.platform, this\.pause\)/;
    const CALL = /\(0, atomicwrite_1\.atomicWriteSync\)\(p\.notes, bytes, io, \{ mode: 0o600, tmp, beforeRename: \(\) => \{ late = check\(\); if \(late\)\r?\n\s*throw refused; \} \}\);/;
    const MUT: { name: string; from: RegExp; to: string; says: string; posixOnly?: true; linkOnly?: true; fifoOnly?: true }[] = [
      { name: 'no re-check before the rename', from: /beforeRename: \(\) => \{ late = check\(\); if \(late\)\r?\n\s*throw refused; \}/, to: 'beforeRename: () => { }', says: 'FR-518 notesfile: a changed hash before the rename refuses the write' },
      { name: 'the re-check reason lost', from: /if \(e === refused && late\)\r?\n\s*return late;/, to: '', says: 'FR-518 notesfile: the refusal is the re-check\'s own reason' },
      { name: 'the re-check only once (not before the retry)', from: /beforeRename: \(\) => \{ late = check\(\); if \(late\)\r?\n\s*throw refused; \}/, to: 'beforeRename: ((once) => () => { if (once) return; once = true; late = check(); if (late) throw refused; })(false)', says: 'FR-518 notesfile: the hash re-check runs again before the Windows retry' },
      { name: 'only the hash, not .gitignore, before the retry', from: /beforeRename: \(\) => \{ late = check\(\); if \(late\)\r?\n\s*throw refused; \}/, to: 'beforeRename: ((k) => () => { late = k++ ? this.recheck(p, expect) : check(); if (late) throw refused; })(0)', says: 'FR-518 notesfile: the .gitignore check runs again before the Windows retry' },
      { name: 'hand-rolled write, no cleanup after a failed write', from: CALL, to: '{ io.writeNew(tmp, bytes, 0o600); late = check(); if (late) throw refused; try { this.fs.renameSync(tmp, p.notes); } catch (e2) { this.fs.unlinkSync(tmp); throw e2; } }', says: 'FR-518 notesfile: a failed write leaves the old file whole and no temp' },
      { name: 'hand-rolled write, no cleanup after a refused check', from: CALL, to: '{ try { io.writeNew(tmp, bytes, 0o600); } catch (e2) { this.fs.unlinkSync(tmp); throw e2; } late = check(); if (late) throw refused; try { this.fs.renameSync(tmp, p.notes); } catch (e2) { this.fs.unlinkSync(tmp); throw e2; } }', says: 'FR-518 notesfile: a refused check leaves no temp file' },
      { name: 'hand-rolled write through a planted link', from: CALL, to: "{ try { const fd = this.fs.openSync(tmp, 'w', 0o600); this.fs.writeSync(fd, bytes); id = this.fdId(fd); this.fs.closeSync(fd); late = check(); if (late) throw refused; this.fs.renameSync(tmp, p.notes); } catch (e2) { try { this.fs.unlinkSync(tmp); } catch { } throw e2; } }", says: 'FR-518 notesfile: a planted link at the temp name is not followed', posixOnly: true, linkOnly: true },
      { name: 'temp left after a failed rename', from: IO, to: '{ ...(0, atomicwrite_1.nodeAtomicIo)(this.fs, this.platform, this.pause), rmSync: () => { } }', says: 'FR-518 notesfile: a failed rename leaves no temp file' },
      { name: 'a folder at the temp name emptied', from: IO, to: '{ ...(0, atomicwrite_1.nodeAtomicIo)(this.fs, this.platform, this.pause), rmSync: (x) => this.fs.rmSync(x, { recursive: true, force: true }) }', says: 'FR-518 notesfile: a planted folder at the temp name refuses the write' },
      { name: 'no O_EXCL and no O_NOFOLLOW on the temp', from: /this\.k\.O_CREAT \| this\.k\.O_EXCL \| this\.k\.O_WRONLY \| \(this\.k\.O_NOFOLLOW \?\? 0\), mode\)/, to: 'this.k.O_CREAT | this.k.O_WRONLY, mode)', says: 'FR-518 notesfile: the temp is opened O_CREAT, O_EXCL, O_WRONLY and O_NOFOLLOW' },
      { name: "the helper's visible default temp name", from: /\{ mode: 0o600, tmp, beforeRename/, to: '{ mode: 0o600, beforeRename', says: 'FR-518 notesfile: the temp name is hidden and its own' },
      { name: 'the inode not recorded', from: /\r?\n\s*id = this\.fdId\(fd\);/, to: '', says: 'FR-518 notesfile: the mirror records the inode Durbar wrote' },
      { name: 'mode 0644 asked of the helper', from: /\{ mode: 0o600, tmp,/, to: '{ mode: 0o644, tmp,', says: 'FR-518 notesfile: the temp is created 0600' },
      { name: 'the temp widened to 0644 after the open', from: /(\r?\n\s*)id = this\.fdId\(fd\);/, to: "$1require('fs').fchmodSync(fd, 0o644); id = this.fdId(fd);", says: 'FR-518 notesfile: notes.md is 0600', posixOnly: true },
      { name: 'no Windows retry', from: IO, to: "(0, atomicwrite_1.nodeAtomicIo)(this.fs, 'linux', this.pause)", says: 'FR-518 notesfile: a busy rename is tried once more on Windows' },
      { name: 'the retry on every OS', from: IO, to: "(0, atomicwrite_1.nodeAtomicIo)(this.fs, 'win32', this.pause)", says: 'FR-518 notesfile: no retry off Windows' },
      { name: 'folder flush opens blocking again (FR-519)', from: IO, to: "{ ...(0, atomicwrite_1.nodeAtomicIo)(this.fs, this.platform, this.pause), flushDir: (d) => { const fd = this.fs.openSync(d, 'r'); try { this.fs.fsyncSync(fd); } finally { this.fs.closeSync(fd); } } }", says: 'FR-518 notesfile: a folder swapped for a FIFO after the rename does not block the write', posixOnly: true, fifoOnly: true },
    ];
    const runs = (m: typeof MUT[number]): boolean => (posix || !m.posixOnly) && (canLink || !m.linkOnly) && (canFifo || !m.fifoOnly);
    let killed = 0;
    for (const m of MUT) {
      if (!runs(m)) { console.log(`  FR-518 mutant SKIPPED (${m.fifoOnly ? 'mkfifo' : m.linkOnly ? 'POSIX links' : 'POSIX file modes'}): ${m.name}`); continue; }
      for (const text of [js, js.replace(/\r?\n/g, '\r\n')]) { // a CRLF copy too: the anchors match either line end
        const mutated = text.replace(m.from, m.to);
        if (mutated === text) throw new Error(`mutation did not apply: ${m.name}`);
        const mfile = path.join(path.dirname(compiled), `notesfile.mutant-${process.pid}.js`); // pid-named: a parallel suite never loads this copy
        nodeFs.writeFileSync(mfile, mutated);
        delete require.cache[mfile];
        let msg = '';
        try { await filePins((require(mfile) as typeof import('../src/main/notesfile')).NotesFile, mfile); } catch (e) { msg = (e as Error).message; }
        finally { nodeFs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
        assert.ok(msg.startsWith(m.says), `mutant NOT killed by its pin text: ${m.name} (got: ${msg || 'no failure'}; wanted: ${m.says})`);
        console.log(`  FR-518 mutant killed (${text === js ? 'LF' : 'CRLF'}): ${m.name}: ${msg.split('\n')[0]}`);
        if (text === js) killed++;
      }
    }
    assert.strictEqual(killed, MUT.filter(runs).length, 'every FR-518 mutant ran and died');
    assert.strictEqual(killed, (posix && canLink ? 16 : posix ? 15 : 14) + (canFifo ? 1 : 0), 'FR-518: the exact mutant count');
  });

}

main().then(() => {
  nodeFs.rmSync(root, { recursive: true, force: true });
  if (failures) { console.log(`test-notesfile: ${failures} failed`); process.exit(1); }
  console.log('test-notesfile: all passed');
}, (e) => { console.error(e); process.exit(1); });
