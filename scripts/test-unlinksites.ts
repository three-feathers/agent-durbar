/**
 * Spec 111 FR-494 (T654), the sites of `unlinkFile` (atomicwrite.ts): a file of Durbar's own folder is removed with `unlink`, never `rmSync(p, { force: true })`, which on Node 22
 * removes a folder swapped in at the path. Real file system in a temp folder; text mutants restore `rmSync` at each fixed site.
 * `fs.rmSync` is replaced for the whole run by what Node 22 does for a folder (a recursive delete), so the result does not depend on the
 * Node version running the test (Node 24 refuses the folder, which would let a mutant survive). No credits.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { unlinkFile } from '../src/main/atomicwrite';

const realRm = fs.rmSync;
(fs as { rmSync: typeof fs.rmSync }).rmSync = ((p: fs.PathLike, o?: fs.RmOptions) => realRm(p, { ...o, recursive: true })) as typeof fs.rmSync; // Node 22's fallback
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-111-unlinksites-'));
const dir = path.join(__dirname, '..', 'src', 'main'); // dist-scripts/src/main: the compiled modules
let n = 0;

/** a folder with a child where a file is expected */
const swapped = (p: string): string => { fs.mkdirSync(p, { recursive: true }); const c = path.join(p, 'child.txt'); fs.writeFileSync(c, 'content'); return c; };
const intact = (child: string, what: string): void => { assert.ok(fs.existsSync(child) && fs.readFileSync(child, 'utf8') === 'content', `${what}: the folder's content is intact`); n++; };
const tpl = (name: string): Record<string, unknown> => ({ name, members: [{ name: 'Architect', role: 'Designs', app: 'copilot', permMode: 'ask', sendBrief: true, brief: 'Check it.' }] });
const realTeamFs = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  openSync: (f: string, fl: string) => fs.openSync(f, fl), fstatSync: (fd: number) => fs.fstatSync(fd), readSync: fs.readSync, closeSync: fs.closeSync,
  mkdirSync: fs.mkdirSync, lstatSync: (p: string) => fs.lstatSync(p), writeFileSync: fs.writeFileSync, renameSync: fs.renameSync, unlinkSync: (p: string) => fs.unlinkSync(p),
  rmSync: (p: string, o: fs.RmOptions) => fs.rmSync(p, o), readdirSync: (d: string) => fs.readdirSync(d),
  fsyncFile: (f: string) => { const fd = fs.openSync(f, 'r+'); try { fs.fsyncSync(fd); } finally { fs.closeSync(fd); } }, ...extra,
});

/** each scenario takes the path of the module to load (the real one or a mutant) and fails an assert when a swapped folder is lost */
type Scenario = (mod: string) => void;
let seq = 0;
const fresh = (): string => path.join(root, `case${++seq}`);

const teamBadPrune: Scenario = (mod) => {
  const { TeamTemplateStore } = require(mod) as typeof import('../src/main/teamstore');
  const d = fresh(); fs.mkdirSync(d); const file = path.join(d, 'team-templates.json');
  const bad = (i: number): string => path.join(d, `team-templates.bad-2019-01-0${i}T00-00-00-000Z.json`);
  for (let i = 2; i <= 6; i++) fs.writeFileSync(bad(i), '{}');
  const child = swapped(bad(1)); // the oldest set-aside name is a folder now; the stat the store took said "a file" (the swap came after it)
  fs.writeFileSync(file, '{"format": "agent-durbar-team-templates", "schemaV');
  const lie = (p: string): { isFile(): boolean } => (p === bad(1) ? { isFile: () => true } : fs.lstatSync(p));
  const s = new TeamTemplateStore(file, { fs: realTeamFs({ lstatSync: lie }) as never });
  assert.ok(s.takeToast(), 'the broken file was set aside'); n++;
  intact(child, 'set-aside pruning');
  assert.ok(!fs.existsSync(bad(2)), 'a regular old set-aside file is still pruned'); n++;
};
const teamOwnTemp: Scenario = (mod) => {
  const { TeamTemplateStore } = require(mod) as typeof import('../src/main/teamstore');
  const d = fresh(); const file = path.join(d, 'team-templates.json'); fs.mkdirSync(d);
  const s = new TeamTemplateStore(file, { fs: realTeamFs() as never, pid: 4242, alive: () => true });
  const child = swapped(`${file}.4242.tmp`);
  const r = s.put(tpl('A'));
  assert.ok(!r.ok, 'a folder at the temp name: the save fails'); n++;
  intact(child, 'own temp name');
  fs.rmSync(`${file}.4242.tmp`, { recursive: true });
  assert.ok(s.put(tpl('A')).ok, 'with the folder gone the save works'); n++;
};
const teamStaleTemp: Scenario = (mod) => {
  const { TeamTemplateStore } = require(mod) as typeof import('../src/main/teamstore');
  const d = fresh(); const file = path.join(d, 'team-templates.json'); fs.mkdirSync(d);
  const child = swapped(`${file}.2147483646.tmp`); // a dead pid's temp name, a folder
  const old = `${file}.2147483645.tmp`; fs.writeFileSync(old, 'brief');
  new TeamTemplateStore(file, { fs: realTeamFs() as never, alive: () => false });
  intact(child, 'stale temp swapped for a folder');
  assert.ok(!fs.existsSync(old), 'the stale temp file is removed'); n++;
};
const schedulesStale: Scenario = (mod) => {
  const { removeStaleTemps } = require(mod) as typeof import('../src/main/schedules');
  const d = fresh(); const file = path.join(d, 'durbar-schedules.json'); fs.mkdirSync(d);
  const child = swapped(`${file}.2147483646.tmp`);
  removeStaleTemps(file, { fs: { readdirSync: (x: string) => fs.readdirSync(x), unlinkSync: (p: string) => fs.unlinkSync(p), rmSync: (p: string, o: fs.RmOptions) => fs.rmSync(p, o) } as never, pid: 1, alive: () => false });
  intact(child, 'schedules stale temp');
};
const doorDiscard: Scenario = (mod) => {
  const { discardAside } = require(mod) as typeof import('../src/main/doormigrate');
  const d = fresh(); fs.mkdirSync(d); const file = path.join(d, 'held.json');
  const child = swapped(`${file}.bad`); fs.writeFileSync(`${file}.bad.1`, 'x');
  assert.strictEqual(discardAside(file), false, 'a folder is not discarded, and says so'); n++;
  intact(child, 'discardAside');
  assert.ok(!fs.existsSync(`${file}.bad.1`), 'a kept-aside file is discarded'); n++;
};
const usageTmp: Scenario = (mod) => {
  const { UsageStore } = require(mod) as typeof import('../src/main/usagestore');
  const d = fresh(); fs.mkdirSync(d); const file = path.join(d, 'usage.json');
  const child = swapped(`${file}.tmp`);
  new UsageStore(file).load();
  intact(child, 'usage .tmp');
};
const crashTmp: Scenario = (mod) => {
  const { CrashMarker } = require(mod) as typeof import('../src/main/crashmarker');
  const d = fresh(); fs.mkdirSync(d);
  const child = swapped(path.join(d, 'durbar-running.2147483646.json.tmp'));
  const m = new CrashMarker(d, { pid: 77, alive: () => false });
  m.begin();
  intact(child, 'crash marker temp of a dead run');
  const own = path.join(d, 'durbar-running.77.json'); // the own marker is replaced by a folder before the clean exit
  fs.rmSync(own, { force: true }); const c2 = swapped(own);
  m.clear();
  intact(c2, 'crash marker clear');
};

const real = (name: string): string => path.join(dir, name);
const scenarios: [Scenario, string][] = [[teamBadPrune, 'teamstore.js'], [teamOwnTemp, 'teamstore.js'], [teamStaleTemp, 'teamstore.js'], [schedulesStale, 'schedules.js'], [doorDiscard, 'doormigrate.js'], [usageTmp, 'usagestore.js'], [crashTmp, 'crashmarker.js']];
try {
  // 1. the helper itself, on the real file system
  const f = path.join(root, 'one.txt'); fs.writeFileSync(f, 'x');
  unlinkFile(fs, process.platform, f); assert.ok(!fs.existsSync(f), 'a file is removed'); n++;
  unlinkFile(fs, process.platform, f); n++; // missing: no error
  const child = swapped(path.join(root, 'folder'));
  assert.throws(() => unlinkFile(fs, process.platform, path.join(root, 'folder')), (e: NodeJS.ErrnoException) => ['EISDIR', 'EPERM', 'EACCES'].includes(String(e.code)), 'a folder: refused, not removed'); n++;
  intact(child, 'unlinkFile on a folder');
  assert.throws(() => unlinkFile({ unlinkSync: () => { throw Object.assign(new Error('x'), { code: 'EBUSY' }); } }, 'win32', f), /x/, 'another error is thrown'); n++;
  assert.throws(() => unlinkFile({ unlinkSync: () => { throw new Error('no code'); } }, 'linux', f), /no code/, 'an error without a code is thrown'); n++;
  if (process.platform !== 'win32') {
    const target = path.join(root, 'tdir'); const tc = swapped(target); const link = path.join(root, 'dirlink'); fs.symlinkSync(target, link, 'dir');
    unlinkFile(fs, process.platform, link); assert.ok(!fs.existsSync(link), 'a link is removed as a link'); n++;
    intact(tc, 'the link target');
  }

  // 2. every site on the real modules
  for (const [sc, m] of scenarios) sc(real(m));

  // 3. text mutants: restore rmSync(force) at one site; the scenario of that site must die at its own assert text
  const mutants: { name: string; mod: string; from: string; to: string; scenario: Scenario; dies: RegExp }[] = [
    { name: 'teamstore pruning with rmSync', mod: 'teamstore.js', from: 'this.removeFile(path.join(dir, f.name));', to: 'this.fs.rmSync(path.join(dir, f.name), { force: true });', scenario: teamBadPrune, dies: /set-aside pruning: the folder's content is intact/ },
    { name: 'teamstore atomic io with rmSync', mod: 'teamstore.js', from: 'rmSync: (p) => this.removeFile(p),', to: 'rmSync: (p, o) => this.fs.rmSync(p, o),', scenario: teamOwnTemp, dies: /a folder at the temp name: the save fails/ },
    { name: 'stale temp with rmSync (schedules)', mod: 'schedules.js', from: 'unlinkFile)(io.fs, process.platform, path.join(dir, name));', to: 'unlinkFile)({ unlinkSync: (p) => io.fs.rmSync(p, { force: true }) }, process.platform, path.join(dir, name));', scenario: schedulesStale, dies: /schedules stale temp: the folder's content is intact/ },
    { name: 'discardAside with rmSync', mod: 'doormigrate.js', from: '(0, atomicwrite_1.unlinkFile)(fs, process.platform, f);', to: 'fs.rmSync(f, { force: true });', scenario: doorDiscard, dies: /a folder is not discarded, and says so/ },
    { name: 'usage store temp with rmSync', mod: 'usagestore.js', from: '(0, atomicwrite_1.unlinkFile)(fs, process.platform, `${this.file}.tmp`);', to: 'fs.rmSync(`${this.file}.tmp`, { force: true });', scenario: usageTmp, dies: /usage \.tmp: the folder's content is intact/ },
    { name: 'crash marker sweep with rmSync', mod: 'crashmarker.js', from: '(0, atomicwrite_1.unlinkFile)(fs, process.platform, file);', to: 'fs.rmSync(file, { force: true });', scenario: crashTmp, dies: /crash marker temp of a dead run: the folder's content is intact/ },
    { name: 'crash marker clear with rmSync', mod: 'crashmarker.js', from: '(0, atomicwrite_1.unlinkFile)(fs, process.platform, this.file);', to: 'fs.rmSync(this.file, { force: true });', scenario: crashTmp, dies: /crash marker clear: the folder's content is intact/ },
  ];
  let killed = 0;
  for (const m of mutants) {
    const src = fs.readFileSync(real(m.mod), 'utf8');
    const mutated = src.split(m.from).join(m.to);
    if (mutated === src) throw new Error(`mutation did not apply: ${m.name}`);
    const file = real(m.mod.replace(/\.js$/, '.mutant-unlinksites.js'));
    fs.writeFileSync(file, mutated);
    try {
      delete require.cache[file];
      let died = '';
      try { m.scenario(file); } catch (e) { died = String((e as Error).message); }
      assert.ok(m.dies.test(died), `mutant NOT killed at the intended assert: ${m.name} (got: ${died || 'no failure'})`);
      killed++;
    } finally { delete require.cache[file]; fs.rmSync(file, { force: true }); }
  }

  // 4. sites with no reachable swap in a test (a failed write's cleanup): the source must not remove a file with rmSync(force).
  // The whole text is scanned (CRLF or LF, a call may span lines), not line by line.
  const srcDir = path.join(__dirname, '..', '..', 'src', 'main');
  const forceCalls = (text: string): string[] => (text.match(/\brmSync\s*\((?:[^()]|\([^()]*\))*\)/g) ?? []).filter((c) => /force/.test(c) && !/recursive/.test(c));
  const pin = (f: string, text: string): void => assert.deepStrictEqual(forceCalls(text), [], `${f} removes a file with rmSync(force)`);
  for (const f of ['settings.ts', 'charstore.ts', 'teamstore.ts', 'schedules.ts', 'crashmarker.ts', 'doormigrate.ts', 'usagestore.ts', 'mcp/auth.ts']) { pin(f, fs.readFileSync(path.join(srcDir, f), 'utf8')); n++; }
  // settings.ts and charstore.ts no longer remove a temp themselves (FR-497, FR-498: atomicWriteSync does); both stay in the scanned list above, and a site left with the text is usagestore.ts
  const from = 'try { unlinkFile(fs, process.platform, `${this.file}.tmp`); }';
  const pinMutants: [string, string, string][] = [
    ['usagestore.ts', 'one line', 'try { fs.rmSync(`${this.file}.tmp`, { force: true }); }'],
    ['usagestore.ts', 'two lines LF', 'try { fs.rmSync(`${this.file}.tmp`,\n  { force: true }); }'],
    ['usagestore.ts', 'two lines CRLF', 'try { fs.rmSync(\r\n  `${this.file}.tmp`, { force: true }); }'],
  ];
  for (const [f, how, to] of pinMutants) {
    const text = fs.readFileSync(path.join(srcDir, f), 'utf8');
    const mutated = text.split(from).join(to);
    if (mutated === text) throw new Error(`mutation did not apply: ${f} ${how}`);
    let died = '';
    try { pin(f, mutated); } catch (e) { died = String((e as Error).message); }
    assert.ok(new RegExp(`${f.replace('.', '\\.')} removes a file with rmSync\\(force\\)`).test(died), `pin mutant NOT killed at the intended assert: ${f} ${how} (got: ${died || 'no failure'})`);
    killed++;
  }
  console.log(`test-unlinksites: ${n} checks passed, ${killed} mutants killed`);
} finally {
  (fs as { rmSync: typeof fs.rmSync }).rmSync = realRm;
  fs.rmSync(root, { recursive: true, force: true });
}
