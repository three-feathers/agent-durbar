/*
 * Spec 060 FR-482 (#1620): `src/main/atomicwrite.ts` on the REAL file system in a temporary folder (success, a failed write or rename leaves the old
 * file whole, no temp left, mode kept) and with an injected platform and pause (the Windows rename retry); and one source mutant per store: a store
 * that stops writing through `atomicWriteSync` fails here. No credits.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { atomicWriteSync, nodeAtomicIo, renameRetrying, tempNameFor, type AtomicIo } from '../src/main/atomicwrite';
import { tmpDir } from './test-tmp';

const posix = process.platform !== 'win32';
const root = tmpDir('durbar-060-atomic-');
let n = 0;
const ok = (c: unknown, m: string): void => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string): void => { assert.deepStrictEqual(a, b, m); n++; };
const listing = (d: string): string[] => fs.readdirSync(d).sort();
// a throw from the helper is turned into the check's own text (a kill by an uncaught crash is not a kill)
const must = (text: string, fn: () => void): void => { try { fn(); } catch (e) { throw new Error(`${text} (threw ${(e as Error).message.split('\n')[0]})`); } };
const fail = (code: string): Error => Object.assign(new Error(code), { code });

// success: a new file, then over an existing one; nothing else is left in the folder
const d1 = path.join(root, 'one'); fs.mkdirSync(d1);
const f1 = path.join(d1, 'store.json');
atomicWriteSync(f1, 'first');
eq(fs.readFileSync(f1, 'utf8'), 'first', 'new file'); eq(listing(d1), ['store.json'], 'no temp left');
atomicWriteSync(f1, Buffer.from('second'));
eq(fs.readFileSync(f1, 'utf8'), 'second', 'renamed over an existing file (Windows: rename over existing works)'); eq(listing(d1), ['store.json'], 'no temp after the second');
if (posix) { eq(fs.statSync(f1).mode & 0o777, 0o600, 'default mode 0600'); } else console.log('skipped: file modes are POSIX only');

// mode kept, exact: a wide umask cannot take owner bits, a mode is set as asked
if (posix) {
  const old = process.umask(0o077);
  try { const f = path.join(root, 'm.json'); atomicWriteSync(f, 'x', undefined, { mode: 0o640 }); eq(fs.statSync(f).mode & 0o777, 0o640, 'mode 0640 exact under umask 077'); } finally { process.umask(old); }
}

// a write failure leaves the old file whole and removes the temp file
const failing = (over: Partial<AtomicIo>): AtomicIo => ({ ...nodeAtomicIo(), ...over });
const half = failing({ writeNew: (tmp) => { fs.writeFileSync(tmp, 'half'); throw fail('ENOSPC'); } });
assert.throws(() => atomicWriteSync(f1, 'third', half), /ENOSPC/); n++;
eq(fs.readFileSync(f1, 'utf8'), 'second', 'old file whole after a write failure'); eq(listing(d1).filter((x) => x.endsWith('.tmp')), [], 'temp removed after a write failure');
const noRename = failing({ renameSync: () => { throw fail('EXDEV'); } });
assert.throws(() => atomicWriteSync(f1, 'third', noRename), /EXDEV/); n++;
eq(fs.readFileSync(f1, 'utf8'), 'second', 'old file whole after a rename failure'); eq(listing(d1).filter((x) => x.endsWith('.tmp')), [], 'temp removed after a rename failure');
// beforeRename: a throw stops the write, the temp goes, the error is the caller's own
const stop = new Error('changed');
assert.throws(() => atomicWriteSync(f1, 'third', undefined, { beforeRename: () => { throw stop; } }), (e) => e === stop); n++;
eq(fs.readFileSync(f1, 'utf8'), 'second', 'beforeRename throw: old file whole'); eq(listing(d1), ['store.json'], 'beforeRename throw: no temp');

// a fixed temp name: a leftover (with another mode, or a link) is replaced, never followed or written through
const fixed = `${f1}.1234.tmp`;
if (posix) {
  const victim = path.join(d1, 'victim.txt'); fs.writeFileSync(victim, 'keep');
  try { fs.symlinkSync(victim, fixed); atomicWriteSync(f1, 'fourth', undefined, { tmp: fixed }); eq(fs.readFileSync(victim, 'utf8'), 'keep', 'a planted link at the temp name is not written through'); } catch (e) { if ((e as { code?: string }).code !== 'EPERM') throw e; }
  fs.rmSync(victim, { force: true });
}
fs.rmSync(fixed, { force: true }); fs.writeFileSync(fixed, 'stale', { mode: 0o666 });
atomicWriteSync(f1, 'fifth', undefined, { tmp: fixed });
eq(fs.readFileSync(f1, 'utf8'), 'fifth', 'a stale temp is replaced'); eq(listing(d1), ['store.json'], 'stale temp gone');
// the default temp name is the target, the pid, random hex and .tmp; two calls differ
const t1 = tempNameFor(f1, 7); const t2 = tempNameFor(f1, 7);
ok(new RegExp(`^${f1.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')}\\.7\\.[0-9a-f]{12}\\.tmp$`).test(t1), 'temp name shape: ' + t1); ok(t1 !== t2, 'temp names are not repeated');
// an unwritable target folder is an error, not a crash elsewhere
assert.throws(() => atomicWriteSync(path.join(root, 'missing', 'x.json'), 'x')); n++;

// the Windows retry, with an injected platform and pause
for (const platform of ['win32', 'linux', 'darwin'] as NodeJS.Platform[]) {
  for (const code of ['EPERM', 'EBUSY', 'EACCES', 'EXDEV']) {
    const pauses: number[] = []; let tries = 0;
    const io = failing({ platform, pause: (ms) => { pauses.push(ms); }, renameSync: (a, b) => { if (++tries === 1) throw fail(code); fs.renameSync(a, b); } });
    const f = path.join(root, `r-${platform}-${code}.json`);
    const retried = platform === 'win32' && code !== 'EXDEV';
    if (retried) { must(`${platform} ${code}: the rename is retried`, () => atomicWriteSync(f, 'ok', io)); eq(pauses, [200], `${platform} ${code}: one pause of 200 ms`); eq(tries, 2, `${platform} ${code}: renamed again`); eq(fs.readFileSync(f, 'utf8'), 'ok', `${platform} ${code}: written`); }
    else { assert.throws(() => atomicWriteSync(f, 'no', io), new RegExp(code)); n++; eq(pauses, [], `${platform} ${code}: no pause`); eq(tries, 1, `${platform} ${code}: no retry`); ok(!fs.existsSync(f), `${platform} ${code}: nothing written`); }
  }
}
// a second failure is thrown (once, not forever)
{ let tries = 0; const io = failing({ platform: 'win32', pause: () => undefined, renameSync: () => { tries++; throw fail('EBUSY'); } }); assert.throws(() => renameRetrying(io, 'a', 'b'), /EBUSY/); eq(tries, 2, 'one retry only'); }
// the folder flush: POSIX only, after the rename, and its failure is ignored
{
  const calls: string[] = [];
  const io = failing({ platform: 'linux', flushDir: (d) => { calls.push('flush ' + d); }, renameSync: (a, b) => { calls.push('rename'); fs.renameSync(a, b); } });
  atomicWriteSync(path.join(root, 'fl.json'), 'x', io); eq(calls, ['rename', 'flush ' + root], 'flush after the rename');
  must('a failing folder flush does not fail the write', () => atomicWriteSync(path.join(root, 'fl2.json'), 'x', failing({ flushDir: () => { throw fail('EINVAL'); } }))); ok(fs.existsSync(path.join(root, 'fl2.json')), 'a failing folder flush does not fail the write');
  eq(nodeAtomicIo(fs, 'win32').flushDir, undefined, 'Windows: no folder flush'); ok(typeof nodeAtomicIo(fs, 'linux').flushDir === 'function', 'POSIX: folder flush');
}

// REAL fs (every OS, so the windows-latest shard runs it too): a 0o400 file is removed through the real helper. Windows may refuse the plain unlink of a
// read-only file (then the chmod fallback runs) or clear the attribute itself; the line below says which. The assert is the same everywhere: the file is gone, nothing is left.
{
  const rd = path.join(root, 'readonly'); fs.mkdirSync(rd);
  const ro = path.join(rd, 'ro.tmp'); fs.writeFileSync(ro, 'x'); fs.chmodSync(ro, 0o400);
  let chmodRan = false;
  nodeAtomicIo({ ...fs, chmodSync: (p: string, m: number) => { chmodRan = true; fs.chmodSync(p, m); } } as never).rmSync(ro, { force: true });
  console.log(`unlinkFile: ${process.platform} read-only: ${chmodRan ? 'chmod fallback used' : 'plain unlink ok'}`);
  eq(listing(rd), [], 'a read-only file is removed through the real helper (real fs), nothing is left'); n++;
}
// helper pins, run on the real module and on mutant copies of its compiled file. A mutant must fail with the pin's own text: a throw from the
// helper is turned into that text (a kill by an uncaught crash is not a kill).
type Api = typeof import('../src/main/atomicwrite');
const FLUSH_FIFO = 'a folder swapped for a FIFO is flushed without blocking (flushDir opens non-blocking; child process with a time limit)';
const pins = (api: Api, dir: string, modFile: string): void => {
  const f = (name: string): string => path.join(dir, name);
  const real = nodeAtomicIo();
  // exclusive create: an existing file, or a planted link, is refused, never written through
  fs.writeFileSync(f('exist.tmp'), 'old');
  let code = ''; try { api.nodeAtomicIo().writeNew(f('exist.tmp'), 'new', 0o600); } catch (e) { code = (e as { code?: string }).code ?? ''; }
  assert.strictEqual(code, 'EEXIST', 'exclusive create: an existing temp file is refused (EEXIST)');
  assert.strictEqual(fs.readFileSync(f('exist.tmp'), 'utf8'), 'old', 'exclusive create: the existing file is untouched');
  if (posix) {
    fs.writeFileSync(f('victim'), 'keep'); fs.symlinkSync(f('victim'), f('planted.tmp'));
    code = ''; try { api.nodeAtomicIo().writeNew(f('planted.tmp'), 'new', 0o600); } catch (e) { code = (e as { code?: string }).code ?? ''; }
    assert.strictEqual(code, 'EEXIST', 'exclusive create: a planted link is refused (EEXIST)');
    assert.strictEqual(fs.readFileSync(f('victim'), 'utf8'), 'keep', 'exclusive create: the link target is unchanged');
  }
  // a refused chmod (FAT, exFAT, SMB) does not fail the write
  const noChmod = { ...api.nodeAtomicIo({ ...fs, fchmodSync: () => { throw fail('EPERM'); } } as never, 'linux'), flushDir: undefined }; // no folder flush: a Windows runner cannot open a folder, and this pin is about chmod only
  must('a failing fchmod does not fail the write', () => api.atomicWriteSync(f('chmod.json'), 'x', noChmod));
  assert.strictEqual(fs.readFileSync(f('chmod.json'), 'utf8'), 'x', 'a failing fchmod: the file is written');
  // default mode 0600 (POSIX)
  if (posix) { api.atomicWriteSync(f('mode.json'), 'x'); assert.strictEqual(fs.statSync(f('mode.json')).mode & 0o777, 0o600, 'the default file mode is 0600'); }
  // the Windows retry: once on EPERM there, never elsewhere
  for (const platform of ['win32', 'linux'] as NodeJS.Platform[]) {
    let tries = 0; const io = { ...real, platform, pause: () => undefined, renameSync: (a: string, b: string) => { if (++tries === 1) throw fail('EPERM'); fs.renameSync(a, b); } };
    const t = f(`retry-${platform}.json`);
    if (platform === 'win32') { must('win32: an EPERM rename is retried once', () => api.atomicWriteSync(t, 'x', io)); assert.strictEqual(tries, 2, 'win32: the rename ran twice'); }
    else { assert.throws(() => api.atomicWriteSync(t, 'x', io), /EPERM/, 'linux: an EPERM rename is not retried'); assert.strictEqual(tries, 1, 'linux: one rename only'); }
  }
  // FR-516: beforeRename runs again after the Windows pause, before the retry; a throw there stops it (temp removed, old file whole)
  {
    const t = f('recheck-retry.json'); fs.writeFileSync(t, 'old');
    let tries = 0, checks = 0; const stopped = new Error('changed'); const events: string[] = [];
    const io = { ...real, platform: 'win32' as NodeJS.Platform, flushDir: undefined, pause: () => { events.push('pause'); }, renameSync: (a: string, b: string) => { events.push('rename'); if (++tries === 1) throw fail('EBUSY'); fs.renameSync(a, b); } };
    must('win32: the pre-rename check runs again before the retry', () => api.atomicWriteSync(t, 'new', io, { beforeRename: () => { checks++; events.push('check'); } }));
    assert.strictEqual(checks, 2, 'win32: the pre-rename check runs again before the retry (twice in all)');
    assert.deepStrictEqual(events, ['check', 'rename', 'pause', 'check', 'rename'], 'win32: the check runs after the pause, right before the retry (order)');
    tries = 0; checks = 0; let threw: unknown;
    try { api.atomicWriteSync(t, 'newer', io, { beforeRename: () => { if (++checks === 2) throw stopped; } }); } catch (e) { threw = e; }
    assert.strictEqual(threw, stopped, 'win32: a failed check before the retry stops the write');
    assert.strictEqual(tries, 1, 'win32: a failed check before the retry stops the write (one rename only)');
    assert.strictEqual(fs.readFileSync(t, 'utf8'), 'new', 'win32: a failed check before the retry keeps the old file whole');
    assert.deepStrictEqual(fs.readdirSync(dir).filter((x) => x.startsWith('recheck-retry.json.')), [], 'win32: a failed check before the retry leaves no temp');
  }
  // a failing folder flush does not fail the write
  must('a failing folder flush does not fail the write', () => api.atomicWriteSync(f('flush.json'), 'x', { ...real, flushDir: () => { throw fail('EINVAL'); } }));
  assert.ok(fs.existsSync(f('flush.json')), 'a failing folder flush: the file is written');
  // FR-519: the folder flush never blocks. A FIFO at the folder path (swapped in after the rename) must not freeze the caller: run in a child process with a time limit.
  if (!posix) console.log('  skip: the folder flush does not exist on Windows (FIFO pin)');
  else {
    const fifo = f('flush-fifo');
    const mk = spawnSync('mkfifo', [fifo]);
    if (mk.status !== 0) console.log('  skip: mkfifo is not available here (FIFO pin)');
    else {
      const r = spawnSync(process.execPath, ['-e', `const a = require(${JSON.stringify(modFile)}); a.nodeAtomicIo().flushDir(${JSON.stringify(fifo)}); process.stdout.write('done');`], { timeout: 4000, encoding: 'utf8' });
      assert.ok(r.status === 0 && r.stdout === 'done', `${FLUSH_FIFO}: the child did not return in time (status ${r.status}, signal ${r.signal})`);
      fs.writeFileSync(f('flush-file'), 'x'); fs.symlinkSync(dir, f('flush-link'));
      for (const target of [dir, f('flush-file'), f('flush-link'), f('flush-missing')]) must('a flush of a folder, file, link or missing path never throws', () => api.nodeAtomicIo().flushDir!(target));
    }
  }
  // the stale-temp sweep: only `<name>.<dead pid>.<12 hex>.tmp`, never a live or own pid, never another shape or another file's
  const target = f('sweep.json'); const mk = (n: string): string => { fs.writeFileSync(f(n), 'brief'); return n; };
  const deadT = mk('sweep.json.90000001.aaaaaaaaaaaa.tmp'), liveT = mk('sweep.json.90000002.bbbbbbbbbbbb.tmp'), ownT = mk('sweep.json.4242.cccccccccccc.tmp');
  const oddT = mk('sweep.json.abc.tmp'), otherT = mk('other.json.90000001.dddddddddddd.tmp'), fixedT = mk('sweep.json.90000001.tmp');
  const swIo = { ...real, readdirSync: (d: string) => fs.readdirSync(d), alive: (pid: number) => pid === 90000002 };
  api.sweepStaleTemps(target, swIo, 4242);
  const left = fs.readdirSync(dir);
  assert.ok(!left.includes(deadT), 'the sweep removes a dead process\'s temp file');
  assert.ok(left.includes(liveT), 'the sweep keeps a running process\'s temp file');
  assert.ok(left.includes(ownT), 'the sweep keeps our own temp file');
  assert.ok(left.includes(oddT) && left.includes(otherT) && left.includes(fixedT), 'the sweep touches only that exact name shape of that file');
  // the helper's own removal is an unlink: a folder (and what is in it) is never removed, a missing file is fine, a link goes and its target stays
  fs.mkdirSync(f('rmdir.tmp')); fs.writeFileSync(path.join(f('rmdir.tmp'), 'inside.txt'), 'keep');
  try { api.nodeAtomicIo().rmSync(f('rmdir.tmp'), { force: true }); } catch { /* a folder cannot be unlinked: the error is expected */ }
  assert.ok(fs.existsSync(path.join(f('rmdir.tmp'), 'inside.txt')), 'rmSync of a folder keeps the folder and its content');
  let missing = ''; try { api.nodeAtomicIo().rmSync(f('nothing-here.tmp'), { force: true }); } catch (e) { missing = (e as { code?: string }).code ?? 'error'; }
  assert.strictEqual(missing, '', 'rmSync of a missing file is not an error (ENOENT)');
  // Windows (forced platform): a read-only file refuses the unlink with EPERM; the flag is cleared once and the unlink tried once more, never more
  const fakeFs = (code = 'EPERM', persistent = false, dir = false) => {
    const log: string[] = []; let cleared = false;
    return { log, fs: {
      unlinkSync: () => { log.push('unlink'); if (persistent || !cleared) throw Object.assign(new Error(code), { code }); },
      chmodSync: (_p: string, mode: number) => { log.push('chmod ' + mode.toString(8)); cleared = true; },
      lstatSync: () => ({ isFile: () => !dir, isDirectory: () => dir }),
    } };
  };
  const run = (r: { fs: Parameters<Api['unlinkFile']>[0] }, plat: NodeJS.Platform): string => { try { api.unlinkFile(r.fs, plat, 'x'); return ''; } catch (e) { return (e as Error).message; } };
  const CHM = ['unlink', 'chmod 666', 'unlink'];
  { const r = fakeFs(); assert.strictEqual(run(r, 'win32'), '', 'win32: a read-only file is chmod-ed and unlinked once more'); assert.deepStrictEqual(r.log, CHM, 'win32: a read-only file is chmod-ed and unlinked once more'); }
  { const r = fakeFs('EACCES'); assert.strictEqual(run(r, 'win32'), '', 'win32: EACCES is retried the same way'); assert.deepStrictEqual(r.log, CHM, 'win32: EACCES is retried the same way'); }
  { const r = fakeFs('EPERM', true); assert.strictEqual(run(r, 'win32'), 'EPERM', 'win32: a second failure is thrown'); assert.deepStrictEqual(r.log, CHM, 'win32: a second failure does not loop'); }
  { const r = fakeFs(); assert.strictEqual(run(r, 'linux'), 'EPERM', 'linux: an EPERM unlink is not retried'); assert.deepStrictEqual(r.log, ['unlink'], 'linux: an EPERM unlink is not retried'); }
  { const r = fakeFs('EPERM', false, true); assert.strictEqual(run(r, 'win32'), 'EPERM', 'win32: a folder is never chmod-ed or retried'); assert.deepStrictEqual(r.log, ['unlink'], 'win32: a folder is never chmod-ed or retried'); }
  { const r = fakeFs('EBUSY'); assert.strictEqual(run(r, 'win32'), 'EBUSY', 'win32: only EPERM and EACCES are retried'); assert.deepStrictEqual(r.log, ['unlink'], 'win32: only EPERM and EACCES are retried'); }
  { const r = fakeFs(); api.nodeAtomicIo({ ...fs, ...r.fs } as never, 'win32').rmSync('x', { force: true }); assert.deepStrictEqual(r.log, CHM, 'win32: the helper\'s own removal clears a read-only temp'); }
  // a symlink at the path (win32 forced, real lstat and chmod): chmod would follow it and clear the TARGET's read-only flag; it is never chmod-ed, the error is thrown, the link and the target stay
  if (posix) {
    fs.writeFileSync(f('ro-target'), 'keep'); fs.chmodSync(f('ro-target'), 0o400); fs.symlinkSync(f('ro-target'), f('ro-link'));
    const SYM = 'win32: a symlink is never chmod-ed (its target keeps its mode)';
    const symFs = { unlinkSync: () => { throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); }, chmodSync: (p: string, m: number) => fs.chmodSync(p, m), lstatSync: (p: string) => fs.lstatSync(p) };
    let msg = ''; try { api.unlinkFile(symFs, 'win32', f('ro-link')); } catch (e) { msg = (e as Error).message; }
    assert.strictEqual(msg, 'EPERM', SYM);
    assert.strictEqual(fs.statSync(f('ro-target')).mode & 0o777, 0o400, SYM);
    assert.ok(fs.lstatSync(f('ro-link')).isSymbolicLink(), 'win32: the link is left when the unlink is refused');
  }
  // near-miss names are kept (the exact shape only), a matching folder with contents is kept, a matching link goes and its target stays
  const near = ['sweep3.json.90000001.AAAAAAAAAAAA.tmp', 'sweep3.json.90000001.aaaaaaaaaaa.tmp', 'sweep3.json.90000001.aaaaaaaaaaaaa.tmp', 'sweep3.json.090000001.aaaaaaaaaaaa.tmp',
    'sweep3.json.90000001000.aaaaaaaaaaaa.tmp', 'sweep3.json.90000001.aaaaaaaaaaaa.bak', 'sweep3.json.-5.aaaaaaaaaaaa.tmp', 'sweep3.json.90000001.aaaaaaaaaaaa.tmp.x', 'xsweep3.json.90000001.aaaaaaaaaaaa.tmp'];
  for (const nm of near) fs.writeFileSync(f(nm), 'keep');
  const dirT = 'sweep3.json.90000001.bbbbbbbbbbbb.tmp'; fs.mkdirSync(f(dirT)); fs.writeFileSync(path.join(f(dirT), 'inside.txt'), 'keep');
  const linkT = 'sweep3.json.90000001.cccccccccccc.tmp';
  if (posix) { fs.writeFileSync(f('outside.txt'), 'keep'); fs.symlinkSync(f('outside.txt'), f(linkT)); }
  api.sweepStaleTemps(f('sweep3.json'), swIo, 4242);
  for (const nm of near) assert.ok(fs.existsSync(f(nm)), 'the sweep keeps a near-miss name: ' + nm);
  assert.ok(fs.existsSync(path.join(f(dirT), 'inside.txt')), 'the sweep keeps a matching folder and what is in it');
  if (posix) { assert.ok(!fs.existsSync(f(linkT)) && fs.readdirSync(dir).every((x) => x !== linkT), 'the sweep removes a matching link'); assert.strictEqual(fs.readFileSync(f('outside.txt'), 'utf8'), 'keep', 'the sweep never touches a link\'s target'); }
  // the cap counts matching leftovers, not names looked at: a leftover after 1500 other names is still found, and at most 1000 are removed in one call
  const removedNames: string[] = [];
  const capIo = { ...real, alive: () => false, rmSync: (x: string) => { removedNames.push(path.basename(x)); } };
  const junk = Array.from({ length: 1500 }, (_, i) => `junk-${i}.txt`);
  api.sweepStaleTemps(f('cap.json'), { ...capIo, readdirSync: () => [...junk, 'cap.json.90000001.aaaaaaaaaaaa.tmp'] }, 4242);
  assert.deepStrictEqual(removedNames, ['cap.json.90000001.aaaaaaaaaaaa.tmp'], 'a leftover past the 1000th name is still found');
  removedNames.length = 0;
  const many = Array.from({ length: 1100 }, (_, i) => `cap2.json.${90000001 + i}.${String(i).padStart(12, 'a')}.tmp`);
  api.sweepStaleTemps(f('cap2.json'), { ...capIo, readdirSync: () => many }, 4242);
  assert.strictEqual(removedNames.length, 1000, 'at most 1000 matching leftovers are removed in one call');
  const t2 = f('sweep2.json'); mk('sweep2.json.90000001.eeeeeeeeeeee.tmp'); api.sweepStaleTemps(t2, swIo, 4242);
  assert.ok(!fs.existsSync(f('sweep2.json.90000001.eeeeeeeeeeee.tmp')), 'the sweep runs for each file');
  mk('sweep2.json.90000001.ffffffffffff.tmp'); api.sweepStaleTemps(t2, swIo, 4242);
  assert.ok(fs.existsSync(f('sweep2.json.90000001.ffffffffffff.tmp')), 'the sweep runs once per file per process');
  // end to end: a write with the default (random) temp name sweeps a dead process's leftover beside it
  const e2e = mk('e2e.json.90000001.aaaaaaaaaaaa.tmp'); const e2eFile = f('e2e.json');
  must('a default-name write works', () => api.atomicWriteSync(e2eFile, 'x'));
  assert.ok(!fs.existsSync(f(e2e)), 'a default-name write sweeps a dead process\'s leftover temp file');
};
{
  const pd = path.join(root, 'pins'); fs.mkdirSync(pd);
  pins(require('../src/main/atomicwrite') as Api, pd, require.resolve('../src/main/atomicwrite')); n++;
  const srcJs = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'atomicwrite.js'), 'utf8');
  const mfile = path.join(__dirname, '..', 'src', 'main', 'atomicwrite.mutant.js');
  const HM: { name: string; from: RegExp; to: string; says: string }[] = [
    { name: 'exclusive create dropped', from: /openSync\(tmp, 'wx', mode\)/, to: "openSync(tmp, 'w', mode)", says: 'exclusive create: an existing temp file is refused' },
    { name: 'fchmod error thrown', from: /catch \{ \/\* best effort: FAT[^\r\n]*?\*\/ \}/, to: 'catch (e) { throw e; }', says: 'a failing fchmod does not fail the write' },
    { name: 'no Windows retry', from: /io\.platform === 'win32' &&/, to: 'false &&', says: 'win32: an EPERM rename is retried once' },
    { name: 'no re-check before the Windows retry (FR-516)', from: /io\.pause\(200\);\r?\n\s*before\?\.\(\);/, to: 'io.pause(200);', says: 'win32: the pre-rename check runs again before the retry' },
    { name: 'the retry check runs before the pause (FR-516)', from: /io\.pause\(200\);(\r?\n)(\s*)before\?\.\(\);/, to: 'before?.();$1$2io.pause(200);', says: 'win32: the check runs after the pause, right before the retry (order)' },
    { name: 'Windows retry everywhere', from: /io\.platform === 'win32' &&/, to: '', says: 'linux: an EPERM rename is not retried' },
    { name: 'folder flush error thrown', from: /catch \{ \/\* best effort: the file is renamed[^\r\n]*?\*\/ \}/, to: 'catch (e) { throw e; }', says: 'a failing folder flush does not fail the write' },
    { name: 'name pattern loosened (any hex length)', from: /\[0-9a-f\]\{12\}\$\//, to: '[0-9a-f]+$/', says: 'the sweep keeps a near-miss name' },
    { name: 'name pattern loosened (any pid digits)', from: /\[1-9\]\[0-9\]\{0,9\}/, to: '[0-9]+', says: 'the sweep keeps a near-miss name' },
    { name: 'sweep ignores the .tmp ending', from: /name\.endsWith\('\.tmp'\)/, to: 'true', says: 'the sweep keeps a near-miss name' },
    { name: 'sweep removes folders recursively', from: /io\.rmSync\(path\.join\(dir, name\), \{ force: true \}\);/, to: "require('fs').rmSync(path.join(dir, name), { force: true, recursive: true });", says: 'the sweep keeps a matching folder' },
    { name: 'removal is a recursive rmSync again', from: /fs\.unlinkSync\(p\);/, to: 'fs.rmSync(p, { recursive: true, force: true });', says: 'rmSync of a folder keeps the folder and its content' },
    { name: 'no chmod before the retry', from: /fs\.chmodSync\(p, 0o666\);/, to: '', says: 'win32: a read-only file is chmod-ed and unlinked once more' },
    { name: 'the retry is retried', from: /catch \{\s*throw e;\s*\}\s*once\(\);/, to: 'catch { throw e; } try { once(); } catch { once(); }', says: 'win32: a second failure does not loop' },
    { name: 'a folder is chmod-ed too', from: /if \(!fs\.lstatSync\?\.\(p\)\.isFile\(\)\)\s*throw e;/, to: '', says: 'win32: a folder is never chmod-ed or retried' },
    { name: 'folder-only guard (a link is chmod-ed)', from: /if \(!fs\.lstatSync\?\.\(p\)\.isFile\(\)\)\s*throw e;/, to: 'if (fs.lstatSync?.(p).isDirectory()) throw e;', says: 'win32: a symlink is never chmod-ed' },
    { name: 'the retry on every OS', from: /platform !== 'win32' \|\| /, to: '', says: 'linux: an EPERM unlink is not retried' },
    { name: 'a missing file is an error', from: /code !== 'ENOENT'/, to: "code !== 'XX'", says: 'rmSync of a missing file is not an error' },
    { name: 'sweep looks at the first 1000 names only', from: /io\.readdirSync\(dir\)\)/, to: 'io.readdirSync(dir).slice(0, 1000))', says: 'a leftover past the 1000th name is still found' },
    { name: 'sweep has no cap', from: /if \(\+\+removed >= MAX_SWEEP\)\r?\n\s*break;/, to: '', says: 'at most 1000 matching leftovers' },
    { name: 'the write never sweeps', from: /sweepStaleTemps\(file, io\);/, to: 'void 0;', says: 'a default-name write sweeps' },
    { name: 'default mode 0644', from: /opts\.mode \?\? 0o600/, to: 'opts.mode ?? 0o644', says: 'the default file mode is 0600' },
    { name: 'no sweep', from: /if \(!io\.readdirSync \|\| !io\.alive \|\| swept\.has\(file\)\)/, to: 'if (true)', says: 'the sweep removes a dead process' },
    { name: 'sweep removes a live pid', from: /\|\| io\.alive\(pid\)\)/, to: ')', says: 'the sweep keeps a running process' },
    { name: 'sweep removes our own pid', from: /pid === ownPid \|\| /, to: '', says: 'the sweep keeps our own temp file' },
    { name: 'sweep runs on every call', from: /swept\.add\(file\);/, to: '', says: 'the sweep runs once per file per process' },
  ];
  for (const m of HM) {
    if (!posix && m.name === 'default mode 0644') continue; // file modes are POSIX only: the pin is skipped there
    if (!posix && m.name === 'folder-only guard (a link is chmod-ed)') continue; // its pin needs a symlink: POSIX only here (Windows runners may not make links)
    const mutated = srcJs.replace(m.from, m.to);
    if (mutated === srcJs) throw new Error(`mutation did not apply: ${m.name}`);
    fs.writeFileSync(mfile, mutated);
    try {
      delete require.cache[mfile];
      const md = path.join(root, 'pins-' + HM.indexOf(m)); fs.mkdirSync(md);
      let msg = '';
      try { pins(require(mfile) as Api, md, mfile); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(m.says), `mutant NOT killed by its pin text: ${m.name} (got: ${msg || 'no failure'})`);
      console.log(`  mutant killed: ${m.name}: ${msg.split('\n')[0]}`);
      n++;
    } finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
  }
}

// FR-519: the blocking folder open comes back (as before the fix); the FIFO pin must die at its own text, on an LF copy and a CRLF copy of the compiled file. Exactly 2 kills.
{
  const BLOCK = { name: 'folder flush opens blocking again (FR-519)', from: /fd = fs\.openSync\(dir, k\.O_RDONLY[^\r\n]*?\);/, to: "fd = fs.openSync(dir, 'r');" };
  let killed = 0;
  if (!posix) console.log('  skip: FIFO flush mutants (Windows has no folder flush)');
  else for (const eol of ['LF', 'CRLF']) {
    const base = fs.readFileSync(path.join(__dirname, '..', 'src', 'main', 'atomicwrite.js'), 'utf8').replace(/\r\n/g, '\n');
    const text = eol === 'CRLF' ? base.replace(/\n/g, '\r\n') : base;
    const mutated = text.replace(BLOCK.from, BLOCK.to);
    if (mutated === text) throw new Error(`mutation did not apply: ${BLOCK.name} (${eol})`);
    const mf = path.join(__dirname, '..', 'src', 'main', 'atomicwrite.flushmutant.js');
    fs.writeFileSync(mf, mutated);
    try {
      delete require.cache[mf];
      const md = path.join(root, 'flushmut-' + eol); fs.mkdirSync(md);
      let msg = '';
      try { pins(require(mf) as Api, md, mf); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(FLUSH_FIFO), `mutant NOT killed by its pin text: ${BLOCK.name} (${eol}) (got: ${msg || 'no failure'})`);
      console.log(`  mutant killed: ${BLOCK.name} (${eol}): ${msg.split('\n')[0]}`);
      killed++; n++;
    } finally { fs.rmSync(mf, { force: true }); delete require.cache[mf]; }
  }
  assert.strictEqual(killed, posix ? 2 : 0, 'the FIFO flush mutant is killed on both copies');
}
// source mutants: each store must write through the helper. `usesHelper` is the check; the mutant stops using it and must be caught with the intended text.
const STORES: string[] = ['schedules', 'teamstore', 'mcpglobalio', 'mcpstore', 'foldersetupstore', 'activitystore', 'crashmarker', 'notesexport', 'notesstore', 'notesfile']; // grows with each store moved (T627-T631)
const usesHelper = (name: string, src: string): void => {
  assert.ok(/from '\.\/atomicwrite'/.test(src) && /\batomicWriteSync\(/.test(src), `${name} no longer writes through atomicWriteSync`);
  assert.ok(!/\brenameSync\(\s*tmp\b/.test(src), `${name} still renames its own temp file`);
  if (name === 'crashmarker') assert.ok(/tmp: `\$\{this\.file\}\.tmp`/.test(src), 'crashmarker no longer keeps its temp name (TMP_RE reads it)');
};
const mutate = (name: string, src: string, from: RegExp, to: string): string => {
  const out = src.replace(from, to);
  if (out === src) throw new Error(`mutation did not apply: ${name}`);
  return out;
};
for (const name of STORES) {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', name + '.ts'), 'utf8');
  usesHelper(name, src); n++;
  for (const text of [src, src.replace(/\r?\n/g, '\r\n')]) { // CRLF checkouts too
    usesHelper(name, text);
    const m1 = mutate(`${name}: call dropped`, text, /\batomicWriteSync\(/g, 'legacyWrite(');
    assert.throws(() => usesHelper(name, m1), new RegExp(`${name} no longer writes through atomicWriteSync`)); n++;
    if (name === 'crashmarker') { const m3 = mutate('crashmarker: temp name dropped', text, /, \{ tmp: `\$\{this\.file\}\.tmp` \}/, ''); assert.throws(() => usesHelper(name, m3), /crashmarker no longer keeps its temp name/); n++; }
    const m2 = mutate(`${name}: own rename back`, text, /\batomicWriteSync\(/, 'fs.renameSync(tmp, file); atomicWriteSync(');
    assert.throws(() => usesHelper(name, m2), new RegExp(`${name} still renames its own temp file`)); n++;
  }
}
assert.throws(() => mutate('no-op', 'abc', /zzz/, 'y'), /mutation did not apply: no-op/); n++;

console.log(`test-atomicwrite: ${n} checks ok`);
