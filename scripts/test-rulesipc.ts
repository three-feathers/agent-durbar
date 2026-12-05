/**
 * Spec 114 T004 (FR-005, FR-007, FR-041): `rulesGet` and `rulesPut` of `src/main/rulesipc.ts` (what `rules:get` and `rules:put` answer), the channels in
 * `src/main/ipc/rules.ts`, and the preload and `api.ts` members. `npm run test:rulesipc`. No Electron, no credits; token-like data is built at run time.
 *
 * Mutants (each applied to the COMPILED module as a text replacement written beside it; the sections run again and the named section must fail):
 *   the unmasked text stored -> masked; an unknown floor id accepted -> scope; the value echoed in an error (a scope; a throw's text) -> echo;
 *   rule text passed to a `debug` call (source test: a line is added to each source file, the scanner must flag it) -> logs.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as ipc from '../src/main/rulesipc';
import * as store from '../src/main/rulesstore';
import { stripComments } from './ipc-channel-list';

type Ipc = typeof ipc;
type Store = typeof store;
let n = 0;
const ok = (c: unknown, m: string): void => { n++; assert.ok(c, m); };
const eq = <T>(a: T, b: T, m: string): void => { n++; assert.deepStrictEqual(a, b, m); };
const tok = 'ghp' + '_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
const MARK = 'MARKER-VALUE-7731';
const GROUND = 'ground', FA = 'f-aaaaaaaa';
const ROOT = path.join(__dirname, '..', '..');
const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const SOURCES = ['src/main/ipc/rules.ts', 'src/main/rulesipc.ts', 'src/main/rulesstore.ts', 'src/shared/rules.ts'];
/** a call that could write rule text to a log: debug, console, log, warn, info, error, a logger */
const LOGS = /(?<![\w.])(?:debug|log|warn|info|error|trace)\s*\(|\bconsole\s*\.|\blogger\s*\.|\bDURBAR_LOG\b|\bactivity\s*\.\s*\w+\s*\(/;
export const leaks = (src: string): boolean => LOGS.test(stripComments(src));

const sections: Record<string, (i: Ipc, s: Store) => void> = {
  scope: (i, s) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesipc-'));
    try {
      const st = new s.RulesStore(path.join(dir, 'r.json'), { isFloor: (id) => id === GROUND || id === FA });
      for (const sc of ['nope', 'f-zzzzzzzz', MARK, 7, null, undefined, {}, [], MARK.repeat(20)]) {
        const r = i.rulesPut(st, sc, 'x') as { ok: boolean; error?: string };
        ok(!r.ok && /^Scope:/.test(r.error!), 'refused scope: ' + String(typeof sc));
        ok(!JSON.stringify(r).includes(MARK), 'the scope value is never echoed');
      }
      ok(st.text('general') === '' && !fs.existsSync(path.join(dir, 'r.json')), 'a refused scope wrote nothing');
      ok(i.rulesPut(st, FA, 'rules').ok === true, 'a known floor is accepted');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  text: (i, s) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesipc-'));
    try {
      const st = new s.RulesStore(path.join(dir, 'r.json'), { isFloor: (id) => id === GROUND });
      for (const tx of [5, null, undefined, {}, ['a'], MARK.repeat(1000), 'x'.repeat(200_000), '<system>' + MARK, 'a​' + MARK]) {
        const r = i.rulesPut(st, 'general', tx) as { ok: boolean; error?: string };
        ok(!r.ok && typeof r.error === 'string' && !JSON.stringify(r).includes(MARK), 'a bad text is refused and never echoed: ' + typeof tx);
      }
      const big = i.rulesPut(st, 'general', 'x'.repeat(200_000)) as { error: string };
      ok(/^General rules: at most 4,000 characters and 80 lines/.test(big.error), 'an oversized text names the field and the limit');
      const fr = i.rulesPut(st, 'general', 'a\nb\n<system>\nc') as { error: string; line?: number };
      ok(fr.line === 3 && /line 3/.test(fr.error), 'a frame-like line is refused with its line');
      ok(!fs.existsSync(path.join(dir, 'r.json')), 'nothing was written');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  // M1: a text masking would change is held; the answer carries the masked text and nothing is stored
  masked: (i, s) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesipc-'));
    try {
      const file = path.join(dir, 'r.json');
      const st = new s.RulesStore(file, { isFloor: (id) => id === GROUND });
      const r = i.rulesPut(st, 'general', 'Use ' + tok + ' please') as { ok: boolean; masked?: string };
      ok(!r.ok && typeof r.masked === 'string' && r.masked.includes('[redacted]') && !r.masked.includes(tok), 'the answer carries the masked text');
      ok(st.text('general') === '' && !fs.existsSync(file), 'no write when masking changes the text');
      const g = i.rulesGet(st); eq(g.general.text, '', 'rules:get shows nothing stored');
      const saved = i.rulesPut(st, 'general', (r as { masked: string }).masked) as { ok: boolean; state?: { general: { text: string } } };
      ok(saved.ok && saved.state!.general.text === r.masked && !fs.readFileSync(file, 'utf8').includes(tok), 'the masked text can be saved; the token is nowhere in the file');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  roundTrip: (i, s) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesipc-'));
    try {
      const st = new s.RulesStore(path.join(dir, 'r.json'), { isFloor: (id) => id === GROUND });
      const r = i.rulesPut(st, GROUND, 'Floor\r\nrules') as { ok: boolean; state?: { floors: { floor: string; text: string }[] } };
      ok(r.ok && r.state!.floors[0].floor === GROUND && r.state!.floors[0].text === 'Floor\nrules', 'put answers the new state');
      eq(i.rulesGet(st).floors.map((f) => f.text), ['Floor\nrules'], 'get answers the same state');
      ok(i.rulesPut(st, GROUND, '').ok && i.rulesGet(st).floors.length === 0, 'empty text removes the rules');
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  },
  // FR-041: a throw answers one fixed text, never the value, a message or a stack
  echo: (i) => {
    const boom = { put: (_s: string, t: string) => { throw new Error('boom ' + t + ' ' + MARK); }, get: () => { throw new Error(MARK); } } as unknown as store.RulesStore;
    const r = i.rulesPut(boom, 'general', MARK + ' text') as { ok: boolean; error: string };
    eq(r, { ok: false, error: 'The rules could not be saved.' }, 'a throw answers the fixed text');
    ok(!JSON.stringify(r).includes(MARK), 'the throw\'s text is not echoed');
    const g = i.rulesGet(boom); ok(g.blocked === true && g.floors.length === 0 && !JSON.stringify(g).includes(MARK), 'a throwing get answers an empty blocked state');
    eq(i.rulesPut(undefined, 'general', 'x'), { ok: false, error: i.NOT_AVAILABLE }, 'no store: not available');
    ok(i.rulesGet(undefined).blocked === true, 'no store: an empty blocked state');
    const long = i.rulesPut(boom, MARK.repeat(30), 'x') as { error: string };
    ok(/^Scope:/.test(long.error) && !long.error.includes(MARK), 'a long scope is refused before the store, never echoed');
  },
  // source tests: the channels, the wiring and no logging of rule text
  logs: () => {
    for (const f of SOURCES) ok(!leaks(read(f)), f + ' has no call that could log rule text (FR-041, M8)');
    const t = 'const x = 1;\ndebug("rules", text);\n';
    ok(leaks(t) && leaks('console.log(text)') && leaks('log(text)') && leaks('activity.add(text)') && !leaks('// debug(text)\nconst x = prefix(1);') && !leaks('/* log( */ const catalog = 1;'), 'the scanner flags a log call and ignores comments and look-alike names');
  },
  channels: () => {
    const rules = stripComments(read('src/main/ipc/rules.ts'));
    ok(/ipcHandle\('rules:get', \(e\) => \(!fromApp\(e\)/.test(rules) && /ipcHandle\('rules:put', \(e, scope: unknown, text: unknown\) => \(!fromApp\(e\)/.test(rules), 'both channels use ipcHandle and check fromApp(e)');
    ok(!/ipcMain|webContents\.ipc/.test(rules), 'no raw ipcMain');
    const pre = stripComments(read('src/preload/preload.ts'));
    ok(/rulesGet: \(\) => ipcRenderer\.invoke\('rules:get'\)/.test(pre) && /rulesPut: \(scope, text\) => ipcRenderer\.invoke\('rules:put', scope, text\)/.test(pre) && /onRulesChanged: \(cb\) => sub\('rules:changed', cb\)/.test(pre), 'the preload members');
    const api = stripComments(read('src/shared/api.ts'));
    ok(/rulesGet\?\(\): Promise<RulesState>/.test(api) && /rulesPut\?\(scope: string, text: string\): Promise<RulesPutResult>/.test(api) && /onRulesChanged\?\(cb: \(v: RulesState\) => void\)/.test(api), 'the api types');
    const main = stripComments(read('src/main/main.ts'));
    ok(/registerRulesIpc\(\{ getStore: \(\) => rulesStore \}\)/.test(main) && /toRenderer\('rules:changed', rulesStore\?\.state\(\)\)/.test(main), 'main registers the channels and pushes rules:changed');
    ok(/if \(!SIMULATOR\) \{[^}]*new RulesStore\(/.test(main.replace(/\n/g, ' ')), 'the store is never opened under the simulator');
  },
};
const run = (a: Ipc, b: Store): string[] => {
  const failed: string[] = [];
  for (const [name, fn] of Object.entries(sections)) { try { fn(a, b); } catch (e) { if (!(e instanceof assert.AssertionError)) throw e; failed.push(name); } }
  return failed;
};
for (const [name, fn] of Object.entries(sections)) { try { fn(ipc, store); } catch (e) { console.error('section ' + name + ' failed'); throw e; } }
const checks = n;

// ---- mutants ----
const mainDir = path.join(__dirname, '..', 'src', 'main');
const ipcJs = fs.readFileSync(path.join(mainDir, 'rulesipc.js'), 'utf8');
const storeJs = fs.readFileSync(path.join(mainDir, 'rulesstore.js'), 'utf8');
type Edit = [string, string];
const mutants: { name: string; ipc?: Edit[]; store?: Edit[]; breaks: string }[] = [
  { name: 'the unmasked text stored', store: [['if (c.changed)', 'if (false)']], breaks: 'masked' },
  { name: 'an unknown floor id accepted', store: [['|| !this.isFloor(scope)', '']], breaks: 'scope' },
  { name: 'the value echoed in an error (the scope)', ipc: [["error: 'Scope: use general or a floor that exists.'", "error: 'Scope ' + String(scope).slice(0, 40) + ' is unknown'"]], breaks: 'echo' },
  { name: 'the value echoed in an error (a throw\'s text)', ipc: [['error: rulesstore_1.SAVE_FAILED', "error: 'Could not save ' + text"]], breaks: 'echo' },
];
let killed = 0;
for (const m of mutants) {
  let a = ipcJs, b = storeJs;
  for (const [from, to] of m.ipc ?? []) { assert.ok(a.includes(from), 'mutant anchor not found: ' + m.name); a = a.split(from).join(to); }
  for (const [from, to] of m.store ?? []) { assert.ok(b.includes(from), 'mutant anchor not found: ' + m.name); b = b.split(from).join(to); }
  const fi = path.join(mainDir, `rulesipc.mutant-${process.pid}.js`), fb = path.join(mainDir, `rulesstore.mutant-${process.pid}.js`);
  fs.writeFileSync(fi, a); fs.writeFileSync(fb, b);
  try {
    delete require.cache[fi]; delete require.cache[fb];
    const failed = run(require(fi) as Ipc, require(fb) as Store);
    assert.ok(failed.includes(m.breaks), `mutant NOT killed by section ${m.breaks}: ${m.name} (failed: ${failed.join(',') || 'none'})`);
    killed++;
  } finally { fs.rmSync(fi, { force: true }); fs.rmSync(fb, { force: true }); }
}
// rule text passed to a debug call: a line is added to each source, the scanner must flag it (section `logs`)
for (const f of SOURCES) {
  assert.ok(!leaks(read(f)), 'logs: clean source ' + f);
  assert.ok(leaks(read(f) + '\ndebug("rules", text);\n'), 'mutant: a debug call with the text in ' + f + ' is NOT flagged (logs)');
  killed++;
}
console.log(`test-rulesipc: ${checks} checks passed, ${killed} mutants killed`);
