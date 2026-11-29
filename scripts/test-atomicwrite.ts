/*
 * Spec 060 FR-482 (#1620): `src/main/atomicwrite.ts` on the REAL file system in a temporary folder (success, a failed write or rename leaves the old
 * file whole, no temp left, mode kept) and with an injected platform and pause (the Windows rename retry); and one source mutant per store: a store
 * that stops writing through `atomicWriteSync` fails here. No credits.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { atomicWriteSync, nodeAtomicIo, renameRetrying, tempNameFor, type AtomicIo } from '../src/main/atomicwrite';
import { tmpDir } from './test-tmp';

const posix = process.platform !== 'win32';
const root = tmpDir('durbar-060-atomic-');
let n = 0;
const ok = (c: unknown, m: string): void => { assert.ok(c, m); n++; };
const eq = (a: unknown, b: unknown, m: string): void => { assert.deepStrictEqual(a, b, m); n++; };
const listing = (d: string): string[] => fs.readdirSync(d).sort();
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
    if (retried) { atomicWriteSync(f, 'ok', io); eq(pauses, [200], `${platform} ${code}: one pause of 200 ms`); eq(tries, 2, `${platform} ${code}: renamed again`); eq(fs.readFileSync(f, 'utf8'), 'ok', `${platform} ${code}: written`); }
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
  atomicWriteSync(path.join(root, 'fl2.json'), 'x', failing({ flushDir: () => { throw fail('EINVAL'); } })); ok(fs.existsSync(path.join(root, 'fl2.json')), 'a failing folder flush does not fail the write');
  eq(nodeAtomicIo(fs, 'win32').flushDir, undefined, 'Windows: no folder flush'); ok(typeof nodeAtomicIo(fs, 'linux').flushDir === 'function', 'POSIX: folder flush');
}

// source mutants: each store must write through the helper. `usesHelper` is the check; the mutant stops using it and must be caught with the intended text.
const STORES: string[] = ['schedules', 'teamstore', 'mcpglobalio', 'mcpstore', 'foldersetupstore', 'activitystore', 'crashmarker']; // grows with each store moved (T627-T631)
const usesHelper = (name: string, src: string): void => {
  assert.ok(/from '\.\/atomicwrite'/.test(src) && /\batomicWriteSync\(/.test(src), `${name} no longer writes through atomicWriteSync`);
  assert.ok(!/\brenameSync\(\s*tmp\b/.test(src), `${name} still renames its own temp file`);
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
    const m2 = mutate(`${name}: own rename back`, text, /\batomicWriteSync\(/, 'fs.renameSync(tmp, file); atomicWriteSync(');
    assert.throws(() => usesHelper(name, m2), new RegExp(`${name} still renames its own temp file`)); n++;
  }
}
assert.throws(() => mutate('no-op', 'abc', /zzz/, 'y'), /mutation did not apply: no-op/); n++;

console.log(`test-atomicwrite: ${n} checks ok`);
