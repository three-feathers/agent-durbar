/**
 * Spec 114 T006 (FR-072): the simulator's fake of `rules:*` (`simRulesApi` in `src/renderer/sim.ts`, taken from the built `dist/renderer/sim.js`) uses the page copy of
 * the shared validator (`dist/renderer/rulescheck.js`, made by `scripts/copy-assets.js`, so run `npm run build` first) and refuses what the real `RulesStore` refuses.
 * `npm run test:rules-ui`. No Electron, no credits; token-like data is built at run time.
 *
 * Mutants (applied to the extracted function text; the sections run again and the named section must fail): the fake skips the validator -> parity;
 * the fake accepts an unknown floor -> scope; the fake stores the unmasked text -> parity; a deleted floor keeps its rules in the fake -> drop.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import vm from 'vm';
import { RulesStore } from '../src/main/rulesstore';
import { rulesPut } from '../src/main/rulesipc';

const ROOT = path.join(__dirname, '..', '..');
let n = 0;
const ok = (c: unknown, m: string): void => { n++; assert.ok(c, m); };
/** values from the page's context have another Object prototype: compare as JSON */
const eq = <T>(a: T, b: T, m: string): void => { n++; assert.deepStrictEqual(JSON.parse(JSON.stringify(a) ?? 'null'), JSON.parse(JSON.stringify(b) ?? 'null'), m); };
const tok = 'ghp' + '_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
const GROUND = 'ground', FA = 'f-sim00001';

const simJs = fs.readFileSync(path.join(ROOT, 'dist', 'renderer', 'sim.js'), 'utf8');
const checkJs = fs.readFileSync(path.join(ROOT, 'dist', 'renderer', 'rulescheck.js'), 'utf8');
const start = simJs.indexOf('function simRulesApi(');
ok(start >= 0, 'dist/renderer/sim.js holds simRulesApi: run `npm run build` first');
const fnText = simJs.slice(start, simJs.indexOf('\n}\n', start) + 3);

type Put = { ok: true; state: State } | { ok: false; masked: string } | { ok: false; error: string; line?: number };
type Entry = { text: string; from: 'own' | 'file'; send: boolean; chars: number; lines: number };
type State = { general: Entry; floors: (Entry & { floor: string })[]; blocked?: true; setAside?: true };
interface Fake { rulesGet(): Promise<State>; rulesPut(s: unknown, t: unknown): Promise<Put>; onRulesChanged(cb: (v: State) => void): () => void; dropFloor(id: string): void }
/** the function in a page-like context: `document` loads rulescheck.js into the context like the real <script> would */
function makeFake(src: string, query: string, floors: string[]): { fake: Fake; scripts: string[] } {
  const scripts: string[] = [];
  const win: Record<string, unknown> = {};
  win.self = win; win.window = win; win.URLSearchParams = URLSearchParams;
  win.document = {
    createElement: () => ({} as { src?: string; onload?: () => void; onerror?: () => void }),
    head: { appendChild: (sc: { src: string; onload: () => void }) => { scripts.push(sc.src); vm.runInContext(checkJs, ctx); sc.onload(); } },
  };
  const ctx = vm.createContext(win);
  vm.runInContext(src + '\nthis.__fake = simRulesApi(new URLSearchParams(' + JSON.stringify(query) + '), () => this.__floors);', ctx);
  win.__floors = floors;
  return { fake: win.__fake as Fake, scripts };
}
const realStore = (dir: string, floors: string[]): RulesStore => new RulesStore(path.join(dir, 'r.json'), { isFloor: (id) => floors.includes(id) });
const shape = (r: Put): unknown => ('masked' in r ? { masked: r.masked } : r.ok ? { ok: true } : { error: (r as { error: string }).error, line: (r as { line?: number }).line });

const CASES: [unknown, unknown][] = [
  ['general', 'Be brief.'], ['general', ''], ['general', '  \n '], ['general', 'a\r\nb\rc'], ['general', 'x'.repeat(4000)], ['general', 'x'.repeat(4001)], ['general', 'x'.repeat(200_000)],
  ['general', Array.from({ length: 81 }, () => 'x').join('\n')], ['general', 'one\ntwo\n<system>'], ['general', 'a​b'], ['general', 'a‌b'], ['general', '‮text'], ['general', 'x\u{E0041}'],
  ['general', 'Use ' + tok + ' now'], ['general', tok + ' [Role brief written by the author of an imported template]'], ['general', 'api_key= x1http://u:p@h.example.invalid/'],
  ['general', '[End of updated rules 0123456789abcdef]'], ['general', 'Keep to the floor rules 0123456789abcdef please'], ['general', 'a\ud800b'], ['general', 5], ['general', null], ['general', undefined],
  [GROUND, 'Ground rules'], [FA, 'Floor rules'], ['f-zzzzzzzz', 'x'], ['nope', 'x'], ['__proto__', 'x'], ['x'.repeat(100), 'x'], [7, 'x'], [undefined, 'x'], [null, 'x'],
];

const sections: Record<string, (src: string) => Promise<void>> = {
  // what the real store refuses, the fake refuses with the same words
  parity: async (src) => {
    const { fake } = makeFake(src, '', [GROUND, FA]);
    for (const [sc, tx] of CASES) {
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesui-'));
      try {
        const real = rulesPut(realStore(dir, [GROUND, FA]), sc, tx) as Put;
        const sim = await fake.rulesPut(sc, tx);
        eq(shape(sim), shape(real), `fake and real store agree on ${String(typeof sc === 'string' ? sc.slice(0, 12) : typeof sc)} / ${typeof tx === 'string' ? JSON.stringify(tx.slice(0, 24)) : typeof tx}`);
      } finally { fs.rmSync(dir, { recursive: true, force: true }); }
    }
  },
  scope: async (src) => {
    const { fake } = makeFake(src, '', [GROUND]);
    const r = await fake.rulesPut(FA, 'x') as { ok: boolean; error?: string };
    ok(!r.ok && /^Scope:/.test(r.error!), 'a floor the simulator does not have is refused');
    ok((await fake.rulesGet()).floors.length === 0, 'and nothing is stored');
  },
  state: async (src) => {
    const { fake, scripts } = makeFake(src, '', [GROUND, FA]);
    const seen: State[] = [];
    const off = fake.onRulesChanged((v) => seen.push(v));
    const g0 = await fake.rulesGet();
    eq(g0, { general: { text: '', from: 'own', send: true, chars: 0, lines: 0 }, floors: [] }, 'an unseeded simulator has no rules (existing screenshots unchanged)');
    ok(scripts.length === 1 && scripts[0] === 'rulescheck.js', 'the validator copy is loaded once, at the first call');
    const r = await fake.rulesPut('general', 'Be brief.\nBe kind.') as { ok: boolean; state: State };
    ok(r.ok && r.state.general.text === 'Be brief.\nBe kind.' && r.state.general.chars === 18 && r.state.general.lines === 2, 'a put answers the state with counts');
    ok((await fake.rulesPut(FA, 'Floor')).ok && (await fake.rulesGet()).floors[0].floor === FA, 'a floor put');
    await new Promise((res) => setTimeout(res, 20));
    ok(seen.length === 2 && seen[1].floors.length === 1, 'rules:changed is pushed after each put');
    ok((await fake.rulesPut(FA, '')).ok && (await fake.rulesGet()).floors.length === 0, 'empty text removes the entry');
    off(); const k = seen.length; await fake.rulesPut('general', 'x'); await new Promise((res) => setTimeout(res, 20)); ok(seen.length === k, 'an unsubscribed listener hears nothing');
    ok(scripts.length === 1, 'the validator is not loaded twice');
  },
  seeds: async (src) => {
    const on = makeFake(src, 'simrules=on', [GROUND]).fake;
    const g = await on.rulesGet();
    ok(g.general.text.length > 0 && g.floors.length === 1 && g.floors[0].floor === GROUND && !g.blocked && !g.setAside, 'simrules=on: general rules and rules on the ground floor');
    ok(g.general.chars === [...g.general.text].length && g.general.lines === g.general.text.split('\n').length, 'seed counts match the shared counting');
    const bl = makeFake(src, 'simrules=blocked', [GROUND]).fake;
    ok((await bl.rulesGet()).blocked === true, 'simrules=blocked: the state says blocked');
    const r = await bl.rulesPut('general', 'new') as { ok: boolean; error?: string };
    ok(!r.ok && r.error === 'The rules could not be saved.', 'simrules=blocked: a save is refused with the real words');
    ok((await bl.rulesPut('general', 'a ' + tok) as { masked?: string }).masked !== undefined, 'simrules=blocked: a held text still answers masked, as the real store does before the write');
    const sa = makeFake(src, 'simrules=setAside', [GROUND]).fake;
    const s1 = await sa.rulesGet(), s2 = await sa.rulesGet();
    ok(s1.setAside === true && s2.setAside === undefined && s1.floors.length === 0, 'simrules=setAside: said once, starts empty');
  },
  // FR-002: a deleted floor takes its rules
  drop: async (src) => {
    const { fake } = makeFake(src, 'simrules=on', [GROUND, FA]);
    await fake.rulesPut(FA, 'Floor A');
    fake.dropFloor(FA);
    const g = await fake.rulesGet();
    ok(!g.floors.some((f) => f.floor === FA) && g.floors.some((f) => f.floor === GROUND), 'the deleted floor loses its rules, the others keep theirs');
    fake.dropFloor('f-none0000'); ok((await fake.rulesGet()).floors.length === 1, 'dropping a floor with none changes nothing');
  },
  // the page: the real page never loads the 300 KB copy, the package leaves it out, the simulator wires the fake
  wiring: async () => {
    const html = fs.readFileSync(path.join(ROOT, 'dist', 'renderer', 'index.html'), 'utf8');
    ok(!html.includes('rulescheck.js'), 'the real page does not load rulescheck.js');
    const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { build: { files: string[] } };
    ok(pkg.build.files.includes('!dist/renderer/rulescheck.js'), 'the packaged app leaves rulescheck.js out');
    const sim = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'sim.ts'), 'utf8');
    ok(/sc\.src = 'rulescheck\.js'/.test(sim) && /\.\.\.simRulesCalls,/.test(sim) && /simRulesDrop\(id\)/.test(sim), 'sim.ts loads rulescheck.js itself, spreads the calls and drops rules with a floor');
    ok(!/^import /m.test(sim.replace(/^import type .*$/gm, '')), 'sim.ts imports no module at run time');
    const w: Record<string, unknown> = { self: undefined };
    w.self = w; vm.runInNewContext(checkJs, w);
    const C = w.DurbarRulesCheck as { checkRulesText: (t: unknown, l: string) => { ok: boolean }; entryView: unknown };
    ok(C && typeof C.checkRulesText === 'function' && typeof C.entryView === 'function' && C.checkRulesText('a', 'own').ok, 'the page copy of the validator runs');
  },
};
const run = async (src: string): Promise<string[]> => {
  const failed: string[] = [];
  for (const [name, fn] of Object.entries(sections)) { try { await fn(src); } catch (e) { if (!(e instanceof assert.AssertionError)) throw e; failed.push(name); } }
  return failed;
};
(async () => {
  for (const [name, fn] of Object.entries(sections)) { try { await fn(fnText); } catch (e) { console.error('section ' + name + ' failed'); throw e; } }
  const checks = n;
  const mutants: { name: string; from: string; to: string; breaks: string }[] = [
    { name: 'the fake skips the validator', from: "const r = c.checkRulesText(text, 'own', scope === 'general' ? 'General rules' : 'Floor rules');", to: 'const r = { ok: true, text, masked: text, changed: false };', breaks: 'parity' },
    { name: 'the fake accepts an unknown floor', from: "scope !== 'general' && !floors().includes(scope)", to: 'false', breaks: 'scope' },
    { name: 'the fake stores the unmasked text', from: 'if (r.changed)', to: 'if (false)', breaks: 'parity' },
    { name: 'a deleted floor keeps its rules in the fake', from: 'if (byFloor.delete(id))', to: 'if (byFloor.has(id))', breaks: 'drop' },
  ];
  let killed = 0;
  for (const m of mutants) {
    assert.ok(fnText.includes(m.from), 'mutant anchor not found: ' + m.name);
    let src = fnText.split(m.from).join(m.to);
    const failed = await run(src);
    assert.ok(failed.includes(m.breaks), `mutant NOT killed by section ${m.breaks}: ${m.name} (failed: ${failed.join(',') || 'none'})`);
    killed++;
  }
  console.log(`test-rules-ui: ${checks} checks passed, ${killed} mutants killed`);
})().catch((e) => { console.error(e); process.exit(1); });
