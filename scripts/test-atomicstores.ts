/**
 * Spec 060 FR-496 (#1620, slice B): `daily.ts` (AppStateStore), `mcpcosts.ts`, `summarydays.ts`, `usagetotalsstore.ts` and `usagestore.ts` write
 * their file through `atomicWriteSync` (src/main/atomicwrite.ts) instead of a hand-rolled temp-and-rename. Real file system in a temp folder; the
 * Windows retry runs with a forced `win32` platform and a rename that fails once. Mutants (compiled copy, `mutation did not apply` on a no-op,
 * CRLF-safe, the require cache cleared before each load) each die at their own pin text. No credits. `npm run test:atomicstores`.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-060-atomicstores-'));
const srcDir = path.join(__dirname, '..', 'src', 'main'); // dist-scripts/src/main: the compiled modules
const realFs = require('fs') as { renameSync: typeof fs.renameSync };
const posix = process.platform !== 'win32';
let seq = 0;
let n = 0;
const fresh = (base: string): { dir: string; file: string } => { const dir = path.join(root, `case${++seq}`); fs.mkdirSync(dir); return { dir, file: path.join(dir, base) }; };
const tmps = (dir: string): string[] => fs.readdirSync(dir).filter((f) => f.endsWith('.tmp'));

interface Case { name: string; mod: string; base: string; fixedTmp: boolean; make(mod: unknown, file: string): () => void }
const toolStart = { type: 'toolCall', phase: 'start', tool: 'bash', callId: 'c' };
const CASES: Case[] = [
  { name: 'daily', mod: 'daily', base: 'state.json', fixedTmp: false, make: (m, f) => { const s = new (m as typeof import('../src/main/daily')).AppStateStore(f); return () => s.setQuitAt(1_700_000_000_000); } },
  { name: 'mcpcosts', mod: 'mcpcosts', base: 'mcp-costs.json', fixedTmp: false, make: (m, f) => { const s = new (m as typeof import('../src/main/mcpcosts')).McpCostStore(f); return () => s.set('copilot', [{ name: 'github', tokens: 5, source: 'reported' }], 1); } },
  { name: 'summarydays', mod: 'summarydays', base: 'days.json', fixedTmp: false, make: (m, f) => { const s = new (m as typeof import('../src/main/summarydays')).SummaryDays(f, () => new Date(2026, 10, 30, 10)); return () => s.add({ files: 1 }); } },
  { name: 'usagetotalsstore', mod: 'usagetotalsstore', base: 'totals.json', fixedTmp: false, make: (m, f) => { const s = new (m as typeof import('../src/main/usagetotalsstore')).UsageTotalsStore(f, { platform: 'linux' }); return () => { s.record('/w/a', 'a', { type: 'usage', inputTokens: 1000, outputTokens: 100, nanoAiu: 5e8 }); s.flush(); }; } },
  { name: 'usagestore', mod: 'usagestore', base: 'usage.json', fixedTmp: true, make: (m, f) => { const s = new (m as typeof import('../src/main/usagestore')).UsageStore(f); return () => { s.record('Ada · app', toolStart); s.flush(); }; } },
];

const withWin32 = <T>(fn: () => T): T => {
  const d = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  try { return fn(); } finally { Object.defineProperty(process, 'platform', d); }
};

/** every scenario for one store; the assert texts start with `FR-496 <name>:` */
function scenarios(c: Case, mod: unknown): void {
  const t = `FR-496 ${c.name}`;
  { // a plain write: whole JSON, private, no temp left
    const { dir, file } = fresh(c.base);
    c.make(mod, file)();
    assert.ok(fs.existsSync(file), `${t}: a plain write creates the file`); n++;
    JSON.parse(fs.readFileSync(file, 'utf8'));
    if (posix) assert.strictEqual(fs.statSync(file).mode & 0o077, 0, `${t}: the file is private (0600)`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: no temp file is left after a write`); n++;
  }
  { // a folder where the file should be: the write fails, nothing leaks, nothing throws, the folder is untouched
    const { dir, file } = fresh(c.base);
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'keep.txt'), 'content');
    c.make(mod, file)();
    assert.strictEqual(fs.readFileSync(path.join(file, 'keep.txt'), 'utf8'), 'content', `${t}: a folder at the target is left alone`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: a failed write leaves no temp file`); n++;
  }
  { // Windows: a busy rename (a scanner holds the file) is retried once, after a pause
    const { dir, file } = fresh(c.base);
    const real = realFs.renameSync; let calls = 0;
    realFs.renameSync = ((a: fs.PathLike, b: fs.PathLike) => { if (++calls === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(a, b); }) as typeof fs.renameSync;
    try { withWin32(() => c.make(mod, file)()); } finally { realFs.renameSync = real; }
    assert.ok(fs.existsSync(file), `${t}: a busy rename is retried once on Windows and the file is written`); n++;
    assert.strictEqual(calls, 2, `${t}: exactly one retry (${calls} renames)`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: no temp file after the retry`); n++;
  }
  if (!c.fixedTmp) { // a dead process's leftover (the helper's name shape) is swept; a live one's and a look-alike stay
    const { dir, file } = fresh(c.base);
    const dead = `${file}.2147483646.0123456789ab.tmp`, alive = `${file}.${process.ppid}.0123456789ab.tmp`, other = `${file}.notes.tmp`;
    for (const f of [dead, alive, other]) fs.writeFileSync(f, 'x');
    c.make(mod, file)();
    assert.ok(!fs.existsSync(dead), `${t}: a dead process's leftover temp is swept`); n++;
    assert.ok(fs.existsSync(alive) && fs.existsSync(other), `${t}: a running process's temp and a look-alike name stay`); n++;
  } else { // the fixed name (load() removes a leftover of it): a leftover is replaced, never written into, and takes the private mode
    const { dir, file } = fresh(c.base);
    const left = `${file}.tmp`;
    fs.writeFileSync(left, 'stale'); if (posix) fs.chmodSync(left, 0o644);
    c.make(mod, file)();
    assert.ok(!fs.existsSync(left), `${t}: the fixed temp name is used and its leftover is gone`); n++;
    if (posix) assert.strictEqual(fs.statSync(file).mode & 0o077, 0, `${t}: a leftover temp does not decide the file's mode`); n++;
    assert.ok(!fs.readFileSync(file, 'utf8').includes('stale'), `${t}: the leftover's bytes are not in the file`); n++;
  }
}

for (const c of CASES) scenarios(c, require(path.join(srcDir, c.mod)));
console.log(`atomicstores: ${n} asserts ok`);

// mutants: each restores or breaks one thing; each must die at its own pin text
const w = String.raw`\(0, atomicwrite_1\.atomicWriteSync\)\(this\.file, `;
const hand = (expr: string, extra = ''): string => `{ const tmp = this.file + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, ${expr}, { mode: 0o600 }); fs.renameSync(tmp, this.file); ${extra}}`;
const MUT: { store: string; name: string; from: RegExp; to: string; says: string }[] = [
  { store: 'daily', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\);`), to: hand('$1'), says: 'FR-496 daily: a failed write leaves no temp file' },
  { store: 'daily', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 daily: a dead process's leftover temp is swept" },
  { store: 'daily', name: 'mode 0644', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-496 daily: the file is private (0600)' },
  { store: 'mcpcosts', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.all\\(\\), null, 1\\))\\);`), to: hand('$1'), says: 'FR-496 mcpcosts: a failed write leaves no temp file' },
  { store: 'mcpcosts', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.all\\(\\), null, 1\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 mcpcosts: a dead process's leftover temp is swept" },
  { store: 'summarydays', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, days: this\\.days \\}\\))\\);`), to: hand('$1'), says: 'FR-496 summarydays: a failed write leaves no temp file' },
  { store: 'summarydays', name: 'mode 0644', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, days: this\\.days \\}\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-496 summarydays: the file is private (0600)' },
  { store: 'usagetotalsstore', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\);`), to: hand('$1'), says: 'FR-496 usagetotalsstore: a failed write leaves no temp file' },
  { store: 'usagetotalsstore', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 usagetotalsstore: a dead process's leftover temp is swept" },
  { store: 'usagestore', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\)), undefined, \\{ tmp: \`\\$\\{this\\.file\\}\\.tmp\` \\}\\);`), to: hand('$1'), says: 'FR-496 usagestore: a failed write leaves no temp file' },
  { store: 'usagestore', name: 'default random temp name (the leftover stays)', from: /, undefined, \{ tmp: `\$\{this\.file\}\.tmp` \}\)/, to: ')', says: 'FR-496 usagestore: the fixed temp name is used and its leftover is gone' },
];
for (const m of MUT) {
  const c = CASES.find((x) => x.name === m.store)!;
  const srcJs = fs.readFileSync(path.join(srcDir, `${c.mod}.js`), 'utf8');
  const mfile = path.join(srcDir, `${c.mod}.mutant.js`);
  const mutated = srcJs.replace(m.from, m.to);
  if (mutated === srcJs) throw new Error(`mutation did not apply: ${m.store}: ${m.name}`);
  fs.writeFileSync(mfile, mutated);
  delete require.cache[mfile];
  let msg = '';
  try { scenarios(c, require(mfile)); } catch (e) { msg = (e as Error).message; }
  finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
  assert.ok(msg.includes(m.says), `mutant NOT killed by its pin text: ${m.store}: ${m.name} (got: ${msg || 'no failure'}; wanted: ${m.says})`);
}
console.log(`atomicstores: ${MUT.length} mutants killed at their pin text`);
fs.rmSync(root, { recursive: true, force: true });
