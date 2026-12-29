/**
 * Spec 120 T560 slice 6 (FR-441, FR-442, FR-449; Changes 2026-12-28): a tool call's arguments reach the window as the agent app sent them, with only the exact held values
 * `••••••`; the old secret masks of the arguments are gone. Kept and not masks: file content next to its path is empty, an argument string over `ARGS_STRING_MAX` is empty
 * (never cut), and depth, nodes, strings and characters are bounded. Work is counted, never timed. `npm run test:toolargs-as-sent`. No credits, no Electron, no network.
 *
 * Each assert has a name. Each MUTANT is a text replacement on the compiled `toolargs.js` (written beside it as a temporary copy) and must fail at the assert whose text starts with its `dies`.
 * Held values and token-shaped data are built at run time.
 */
import './mcpshown-base';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import * as vm from 'vm';
import { randomBytes } from 'crypto';
import { heldOfServers, HELD_MARK, HELD_UNCHECKED_NEUTRAL } from '../src/main/heldvalues';
import { splitWork, SPLIT_STEPS_MAX } from '../src/main/mcpshown';
import { createToolArgCopies } from '../src/main/toolargcopy';
import * as R from '../src/shared/redact';
import { TARGET_INPUT_MAX, brainState, currentStep, initBrain, type BrainMask } from '../src/shared/brainstate';
import './safetext-shared';
import * as Real from '../src/main/toolargs';
import type { AgentEvent } from '../src/adapters/types';

type Mod = typeof Real;
const ROOT = path.join(__dirname, '..', '..');
const DIR = path.join(__dirname, '..', 'src', 'main');
const hex = (n: number): string => randomBytes(n).toString('hex');

/** held values as a start sends them: an env value and a header of an extra */
const ENV = 'env-' + hex(8), HEADER = 'hdr-' + hex(8);
const HELD = heldOfServers({ extra: { env: { API_KEY: ENV }, headers: { Authorization: HEADER } } });
/** text shaped like secrets, none of it held */
const TK = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4P5q6R7s8T9u0';
const PASS = 'plain' + hex(4);
const SHAPED = [`echo ${TK}`, `mysql --password ${PASS} -u root`, `curl https://bob:${PASS}@h.example.invalid/x?token=${TK}`];
const HIDDEN = 'a\u200bb \x1b[31mred\x1b[0m end\r\nnext\tline \u202e';

type Ev = Extract<AgentEvent, { type: 'toolCall' }>;
const ev = (phase: Ev['phase'], args: unknown, extra: Partial<Ev> = {}): Ev => ({ type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase, timestamp: 1, args, ...extra } as Ev);
const shapes = (s: string): unknown[] => [{ command: s }, { command: ['run', s, '--x'] }, { a: { b: [{ c: s }] } }, s];

/* the window's own chip and task line, cut out of app.js */
const APP = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8').split(/\r?\n/);
const one = (head: string): string => { const ls = APP.filter((l) => l.startsWith(head)); assert.strictEqual(ls.length, 1, `app.js has one line ${head}`); return ls[0]; };
const upto = (head: string, end: (l: string) => boolean): string => { const i = APP.findIndex((l) => l.startsWith(head)); assert.ok(i >= 0, head); let j = i; while (!end(APP[j])) j++; return APP.slice(i, j + 1).join('\n'); };
const MD = require(path.join(ROOT, 'src', 'renderer', 'mdplain.js')) as unknown;
function windowFns(): { chipArg(t: string, r: unknown): { label: string; full: string }; toolTask(e: unknown, f: string, max: number): string } {
  const page = [one('const marksClosed='), one('const MDP='), one('const SHORT='), one('const labelText='), one('const toolArg='), one('function toolLabel('),
    upto('const toolKind=', (l) => l.endsWith("return 'tool';};")), one('const OUT_SHOWN='), upto('function chipArg(', (l) => l === '}'), one('const editLabel='), one('const shownTool='),
    upto('function toolTask(', (l) => l.includes('return shownTool(e.tool)'))].join('\n');
  const win = vm.createContext({ window: { DurbarMdPlain: MD, DurbarLiveAct: { toolName: (t: string) => t } }, DurbarCutText: { cutText: (v: string, n: number) => v.slice(0, n) }, EV: { displayPath: (p: string) => ({ name: p }) } });
  vm.runInContext(page + '\nthis.P={chipArg,toolTask};', win);
  return (win as unknown as { P: ReturnType<typeof windowFns> }).P;
}

/** `work`: the counters of the `mcpshown` module that `m` loads (a mutant of `mcpshown.js` has its own) */
const checks: [string, (m: Mod, work: typeof splitWork) => void][] = [
  ['GONE', () => {
    const names = [['toolargs', 'mask'], ['maskTool', 'Args'], ['createToolArgs', 'Masker'], ['maskEvent', 'Args']].map((p) => p.join(''));
    const bad: string[] = [];
    const walk = (d: string): void => {
      for (const f of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, f.name);
        if (f.isDirectory()) { if (f.name !== 'node_modules') walk(p); continue; }
        if (f.name.includes(names[0])) bad.push(p);
        const t = fs.readFileSync(p, 'utf8');
        for (const n of names) if (t.includes(n)) bad.push(`${p}: ${n}`);
      }
    };
    walk(path.join(ROOT, 'src')); walk(path.join(ROOT, 'scripts'));
    assert.deepStrictEqual(bad, [], 'GONE the old mask is named nowhere in src or scripts');
  }],
  ['SHAPED', (m) => {
    for (const s of SHAPED) for (const a of shapes(s)) for (const phase of ['start', 'update'] as const) for (const mcp of [{}, { mcpServer: 'srv', mcpTool: 't' }]) {
      const out = m.argsAsSentEvent(ev(phase, a, mcp), HELD);
      assert.strictEqual(JSON.stringify((out as Ev).args), JSON.stringify(a), `SHAPED secret-shaped text that is not held arrives byte for byte (${phase})`);
    }
  }],
  ['HELD', (m) => {
    for (const v of [ENV, HEADER]) for (const a of shapes(`curl -H 'x: ${v}' tail`)) for (const phase of ['start', 'update', 'complete', 'failed'] as const) {
      const out = JSON.stringify((m.argsAsSentEvent(ev(phase, a, { mcpServer: 'srv' }), () => HELD) as Ev).args);
      assert.ok(!out.includes(v), `HELD no held value arrives (${phase})`);
      assert.ok(out.includes(`curl -H 'x: ${HELD_MARK}' tail`), `HELD the text around it is unchanged: ${out.slice(0, 120)}`);
    }
  }],
  ['FOUR', (m) => {
    assert.deepStrictEqual(m.toolArgsAsSent({ command: 'echo Qz7k now' }, ['Qz7k']), { command: `echo ${HELD_MARK} now` }, 'FOUR a held value of 4 characters is hidden');
  }],
  ['LIST', (m) => {
    const comma = `abcd${hex(3)},efgh${hex(3)}`, blank = `Ra7${hex(3)} Mn8${hex(3)}`;
    const [c1, c2] = comma.split(','), [b1, b2] = blank.split(' ');
    const P = windowFns();
    const R0 = { ...R } as unknown as BrainMask;
    for (const [value, list] of [[comma, ['run', c1, c2]], [comma, [['run', c1], c2]], [comma, [[c1, c2]]], [blank, ['run', b1, b2]], [blank, [b1, b2]]] as const) {
      for (const args of [{ command: list }, list]) {
        const out = (m.argsAsSentEvent(ev('start', args), [value]) as Ev).args;
        const shown = (out as { command?: unknown }).command ?? out;
        const chip = P.chipArg('bash', String(shown));
        const step = currentStep(brainState(initBrain('Ada', R0), ev('start', out), 1_000, R0));
        for (const t of [chip.label, chip.full, JSON.stringify(out), step ? step.target : '', (shown as unknown[]).join(' ')]) assert.ok(!t.includes(value), `LIST a held value across the words of a list does not reach the window: ${JSON.stringify(list).slice(0, 60)}`);
        assert.ok(JSON.stringify(out).includes(HELD_MARK), 'LIST the words are marked');
      }
    }
    const plainList = { command: ['git', 'log', '--oneline'], nested: [['a', 'b'], ['c', 3, null]] };
    assert.deepStrictEqual(m.toolArgsAsSent(plainList, HELD), plainList, 'LIST lists with nothing held are unchanged');
  }],
  ['OVERLAP', (m) => {
    /* values as the real collector gives them: a whole header value and its parts, or a connection string and its password */
    const tok = `tok${hex(4)}`, suf = `suf-${hex(5)}`, pw = `Pw7${hex(5)}`, tail = `Zq8${hex(4)}`;
    const header = `Bearer ${tok},${suf}`, conn = `Server=db.example.invalid,Password=${pw},Extra=${tail}`;
    const both = [`Bearer ${tok}`, ...heldOfServers({ a: { headers: { Authorization: header } } }), ...heldOfServers({ b: { headers: { Authorization: `Bearer ${tok}` } } })];
    const connHeld = [...heldOfServers({ a: { env: { DB_PASSWORD: conn } } }), pw];
    assert.ok(both.includes(header) && connHeld.includes(conn), 'OVERLAP the collector holds the whole values');
    const cases: [string[], unknown, string[]][] = [
      [both, ['run', `Bearer ${tok}`, suf], [tok, suf]], [both, ['run', [`Bearer ${tok}`], suf], [tok, suf]], [both, ['run', 'Bearer', `${tok},${suf}`], [tok, suf]],
      [connHeld, conn.split(','), [pw, tail]], [connHeld, ['connect', ...conn.split(',')], [pw, tail]],
      [both, ['run', `Bearer ${tok}\u200b`, suf], [tok, suf]], [both, ['run', `Bearer ${tok}\x1b[0m`, suf], [tok, suf]],
    ];
    for (const [values, list, parts] of cases) for (const args of [{ command: list }, list, { a: { b: list } }]) {
      const out = JSON.stringify((m.argsAsSentEvent(ev('start', args), values) as Ev).args);
      for (const p of parts) assert.ok(!out.includes(p), `OVERLAP no part of a longer value stays beside a hidden shorter one: ${JSON.stringify(list).slice(0, 80)}`);
    }
    for (const junk of ['\u200b', '\x1b[0m', ' \u200b ', '\ufeff']) {
      const out = m.toolArgsAsSent({ command: `x Bearer ${tok}${junk},${suf} y` }, both) as { command: string };
      assert.ok(!out.command.includes(suf), `OVERLAP nor in one string, split by ${JSON.stringify(junk)}`);
    }
    const three = [...both, `${header},more-${tail}`];
    for (const junk of ['\x1b', '\x1b[0m', '\u200b', '\x07']) for (const [values, text, part] of [
      [both, `x Bearer ${tok}${junk},${suf} y`, suf], [both, `x Bearer ${tok},${junk}${suf} y`, suf],
      [three, `x ${header}${junk},more-${tail} y`, tail], [[`Xy${tok}`, `${tok}${suf}`], `x Xy${tok}${junk}${suf} y`, suf],
    ] as [string[], string, string][]) assert.ok(!(m.toolArgsAsSent(text, values) as string).includes(part), `OVERLAP a longer value split by ${JSON.stringify(junk)} in one string`);
    for (const junk of ['\x1b', '\x07']) assert.ok(!JSON.stringify(m.toolArgsAsSent(['run', `Bearer ${tok}${junk}`, suf], both)).includes(suf), 'OVERLAP nor in a list, a lone control character before the separator');
    for (const sep of [', ', ',', ' ']) {
      const env = `Password=${pw}${sep}tail-${tail}`, values = [...heldOfServers({ a: { env: { DB_PASSWORD: env } } }), pw];
      for (const at of [`Password=${pw}`.length, `Password=${pw}${sep}`.length - 1, `Password=${pw}${sep}`.length]) assert.ok(!(m.toolArgsAsSent(`x ${env.slice(0, at)}\u200b${env.slice(at)} y`, values) as string).includes(tail), `OVERLAP an env value split beside its separator ${JSON.stringify(sep)}`);
    }
    assert.ok(!(m.toolArgsAsSent(`${header} then Bearer ${tok}\u200b,${suf} y`, both) as string).includes(suf), 'OVERLAP a value written whole and split');
    /* two strings of one call, each with its own pair: the searched-together words are kept by which values they are */
    const other = `oth${hex(4)}`, rest = `rst-${hex(5)}`;
    const pairs = [...both, `Bearer ${other}`, `Bearer ${other},${rest}`, other];
    const two = JSON.stringify(m.toolArgsAsSent({ a: `x Bearer ${tok}\u200b,${suf} y`, b: `x Bearer ${other}\u200b,${rest} y` }, pairs));
    assert.ok(!two.includes(suf) && !two.includes(rest), 'OVERLAP two pairs of values in one call');
    /* the read is cut inside an encoded blank after the longer value */
    assert.strictEqual(m.toolArgsAsSent(`${'word '.repeat(60)}${tok}\u200b${suf}%2`, [tok, `${tok}+${suf} ${other}`]), HELD_MARK, 'OVERLAP a text cut inside an encoded blank');
    /* a blank of the shorter value is a tab inside the longer one, which has none there */
    assert.strictEqual(m.toolArgsAsSent('x PREtokfoo\tbarSUFsufZ y', ['foo bar', 'PREtokfoobarSUFsufZ']), HELD_MARK, 'OVERLAP a blank of one value inside the other'); // fixed values: a random end `f` met the start of `foo` 1 time in 16
    const near = { command: `a\u200bb ${tok}\x1b[0m ${tok}\u200b${tok}\nend` };
    assert.deepStrictEqual(m.toolArgsAsSent(near, [tok]), { command: near.command.split(tok).join(HELD_MARK) }, 'OVERLAP junk beside a hidden value alone hides nothing more');
    assert.deepStrictEqual(m.toolArgsAsSent(['run', `Bearer ${tok}`, 'end'], both), ['run', HELD_MARK, 'end'], 'OVERLAP a value inside one word hides that word only');
  }],
  ['NUMBER', (m) => {
    assert.deepStrictEqual(m.toolArgsAsSent(['run', 48151623, 'x'], ['48151623']), [HELD_MARK, HELD_MARK, HELD_MARK], 'NUMBER a held number in a list hides the list');
    assert.deepStrictEqual(m.toolArgsAsSent({ a: [48151623] }, ['48151623']), { a: [HELD_MARK] }, 'NUMBER also alone');
    assert.deepStrictEqual(m.toolArgsAsSent(['run', [48151, 'k'], 9], ['48151,k,9']), [HELD_MARK, [HELD_MARK, HELD_MARK], HELD_MARK], 'NUMBER as a part of a value over the words');
    assert.deepStrictEqual(m.toolArgsAsSent(['run', 7, [8]], ['48151623']), ['run', 7, [8]], 'NUMBER other numbers stay numbers');
  }],
  ['SCALAR', (m) => {
    const P = windowFns(), n = 73519264, held = [String(n)];
    for (const key of ['query', 'path', 'other']) {
      const out = (m.argsAsSentEvent(ev('start', { [key]: n, limit: 200, on: true }), held) as Ev).args as Record<string, unknown>;
      assert.deepStrictEqual(out, { [key]: HELD_MARK, limit: 200, on: true }, 'SCALAR a held number outside a list is hidden, other values keep their type');
      assert.ok(!P.chipArg('bash', String(out[key])).full.includes(String(n)), 'SCALAR the chip does not show it');
    }
    assert.strictEqual(m.toolArgsAsSent(n, held), HELD_MARK, 'SCALAR arguments that are the number');
    for (const v of [`${n}\u200b`, ` ${n} `, '1.5e+30', '-7351.9264']) assert.strictEqual(m.toolArgsAsSent(Number(v.replace(/\u200b/g, '')), ['some-word', v]), HELD_MARK, `SCALAR a held ${JSON.stringify(v)} is found in the number`);
    assert.deepStrictEqual(m.toolArgsAsSent({ a: Number(`9${n}1`), b: BigInt(n), c: -n }, held), { a: HELD_MARK, b: HELD_MARK, c: HELD_MARK }, 'SCALAR a number that holds it is hidden whole');
  }],
  ['KEYS', (m) => {
    const k2 = `x-${ENV}`;
    const sent = { env: { [ENV]: 'x', [HEADER]: 'y', [HELD_MARK]: 'z', [k2]: 'w', PLAIN: '1' }, list: ['a', { [ENV]: 2 }] };
    const out = m.toolArgsAsSent(sent, HELD);
    assert.ok(![ENV, HEADER].some((v) => JSON.stringify(out).includes(v)), 'KEYS no held value arrives as an object key');
    assert.deepStrictEqual(out, { env: { [`${HELD_MARK} (2)`]: 'x', [`${HELD_MARK} (3)`]: 'y', [HELD_MARK]: 'z', [`x-${HELD_MARK}`]: 'w', PLAIN: '1' }, list: ['a', { [HELD_MARK]: 2 }] }, 'KEYS hidden keys that meet are numbered: no entry is lost or replaced');
    assert.ok(!JSON.stringify(m.toolArgsAsSent({ [`${ENV.slice(0, 6)}\u200b${ENV.slice(6)}`]: 1 }, HELD)).includes(ENV.slice(6)), 'KEYS a split value in a key hides the key');
    assert.deepStrictEqual(m.toolArgsAsSent({ path: 'src/a.ts', command: 'ls' }, () => { throw new Error('locked'); }), { path: HELD_UNCHECKED_NEUTRAL, command: HELD_UNCHECKED_NEUTRAL }, 'KEYS the tools\' own argument names stay when the values cannot be read');
    const many = Object.fromEntries(Array.from({ length: 2000 }, (_, i) => [`${ENV}${'\u200b'.repeat(i % 7)}${i}`, i]));
    assert.strictEqual(Object.keys(m.toolArgsAsSent(many, HELD) as object).length, 2000, 'KEYS thousands of hidden keys all stay');
    const wide = { ['k'.repeat(m.ARGS_KEYS_MAX)]: 1 };
    assert.deepStrictEqual(m.toolArgsAsSent(wide, HELD), wide, 'KEYS key characters at the limit are kept');
    assert.strictEqual(m.toolArgsAsSent({ ...wide, k: 1 }, HELD), HELD_UNCHECKED_NEUTRAL, 'KEYS one key character more is the neutral sentence');
  }],
  ['OUTWARD', (m) => {
    const reader = { of: () => HELD, ofMcp: (): string[] => { throw new Error('locked'); }, ofError: () => HELD };
    const e = ev('start', { command: 'curl https://bob:pw@h.example.invalid', query: 73519264 });
    assert.deepStrictEqual((m.createOutward(reader)(e) as Ev).args, { command: HELD_UNCHECKED_NEUTRAL, query: HELD_UNCHECKED_NEUTRAL }, 'OUTWARD the arguments close when the MCP texts\' reader does');
    const card = m.createOutward(reader)(ev('failed', undefined, { mcpServer: 'srv', mcpTool: 't', output: 'raw output', edit: { files: [{ path: 'raw/a.ts', kind: 'edit', diff: '+raw', added: 1, removed: 0 }] } } as unknown as Partial<Ev>)) as unknown as { output: string; edit: { files: { path: string; diff: string }[] } };
    assert.deepStrictEqual([card.output, card.edit.files[0].path, card.edit.files[0].diff], [HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL], 'OUTWARD a failed MCP call\'s output and an edit close with the same reader');
  }],
  ['OBJECT', (m) => {
    assert.deepStrictEqual(m.toolArgsAsSent(['abcd1', 'efgh2', { c: `echo ${ENV}`, k: 'plain' }], ['abcd1,efgh2', ENV]), [HELD_MARK, HELD_MARK, { c: `echo ${HELD_MARK}`, k: 'plain' }], 'OBJECT an object in a hidden list is hidden by its own texts');
  }],
  ['CUTLIST', (m) => {
    /* over 200 characters joined, the last word the start of a held value: no adapter cut the joined text */
    const value = `main-${hex(8)},x y`;
    const list = ['git', 'log', ...Array.from({ length: 40 }, (_, i) => `--opt${i}`), 'origin', 'main'];
    assert.deepStrictEqual(m.toolArgsAsSent({ command: list }, [value]), { command: list }, 'CUTLIST an ordinary list is unchanged');
    const long = 'w '.repeat(120) + 'main';
    assert.deepStrictEqual(m.toolArgsAsSent(['run', long, ENV, 'end'], [value, ENV]), ['run', 'w '.repeat(120) + HELD_MARK, HELD_MARK, 'end'], 'CUTLIST a long word that can be a cut one hides its own end only');
  }],
  ['READS', (m, work) => {
    const words = Array.from({ length: 200 }, (_, i) => `word${i}`), chars = words.join('').length;
    const read = (v: string): number => { work.read = 0; m.toolArgsAsSent(words, [v]); return work.read; };
    assert.strictEqual(read('held-value-1'), chars, 'READS a joined text is not read when no value has its separator and there is no junk');
    assert.strictEqual(read('held,value-1'), chars * 2 + words.length - 1, 'READS one joined text for a value with a comma');
    const v = 'abcdefgh1234';
    for (const list of [['abcd\x1b]0;t', 'u\x07efgh1234'], ['abcd\u200b', 'efgh1234']]) assert.deepStrictEqual(m.toolArgsAsSent(list, [v]), [HELD_MARK, HELD_MARK], 'READS with junk the joined text is read: a sequence or a split goes over the separator');
  }],
  ['SHARED', (m, work) => {
    /* each word alone stays within the split budget, all of them together do not: one budget per event hides the last and stops counting */
    const value = 'a'.repeat(16) + 'b';
    const words = Array.from({ length: 12 }, () => 'a\u200b'.repeat(4_000));
    const args = Object.fromEntries(words.map((w, i) => [`k${i}`, w]));
    work.steps = 0;
    m.toolArgsAsSent({ k: words[0] }, [value]);
    const one = work.steps;
    assert.ok(one < SPLIT_STEPS_MAX && one * words.length > SPLIT_STEPS_MAX * 1.5, `SHARED the words are sized for the test: ${one}`);
    work.steps = 0;
    const out = m.toolArgsAsSent(args, [value]) as Record<string, string>;
    assert.ok(work.steps <= SPLIT_STEPS_MAX * 1.05, `SHARED one split budget for the event: ${work.steps}`);
    assert.strictEqual(out.k11, HELD_MARK, 'SHARED with the budget spent a word with junk is hidden whole');
  }],
  ['STRIPPED', (m) => {
    const value = 'abcd\x1b[0mefgh1234';
    assert.deepStrictEqual(m.toolArgsAsSent({ command: '\x1b[1mabcdefgh1234' }, [value]), { command: HELD_MARK }, 'STRIPPED a value that only the stripped form holds hides the string');
  }],
  ['BRAIN', () => {
    /* every mask of the dock, counted by the characters it is given (a list: all its words) */
    let longest = 0;
    const size = (t: unknown): number => (typeof t === 'string' ? t.length : Array.isArray(t) ? t.reduce((n: number, x) => n + size(x), 0) : 0);
    const mask = Object.fromEntries(Object.entries(R).map(([k, f]) => [k, typeof f === 'function' && /^(?:redact|mask)/.test(k) ? (...a: unknown[]) => { longest = Math.max(longest, size(a[0])); return (f as (...x: unknown[]) => unknown)(...a); } : f])) as unknown as BrainMask;
    const target = (tool: string, args: unknown): string | undefined => currentStep(brainState(initBrain('Ada', mask), { ...ev('start', args), tool }, 1_000, mask))?.target;
    const words = Array.from({ length: 200 }, () => 'p/'.repeat(250));
    for (const [tool, key] of [['view', 'path'], ['web_fetch', 'url'], ['bash', 'command'], ['grep', 'query'], ['web_search', 'query']]) for (const v of ['q'.repeat(100_000), words]) {
      assert.strictEqual(target(tool, { [key]: v }), '[redacted]', `BRAIN an over-long ${key} is the mark`);
      assert.ok(longest <= TARGET_INPUT_MAX, `BRAIN no mask is given an over-long ${key}: ${longest}`);
    }
    assert.strictEqual(target('bash', words), '[redacted]', 'BRAIN a bare list too');
    assert.ok(longest > 0 && longest <= TARGET_INPUT_MAX, `BRAIN counted: ${longest}`);
    assert.strictEqual(target('bash', { command: ['git', 'log'] }), 'git log', 'BRAIN a short list is shown');
    longest = 0;
    target('bash', { command: ['a'.repeat(TARGET_INPUT_MAX - 2), 'b'] });
    assert.ok(longest >= TARGET_INPUT_MAX - 1, 'BRAIN a list at the limit is masked');
  }],
  ['SEQUENCE', (m) => {
    const P = windowFns();
    const v = ENV, split = v.slice(0, 5) + '\u200b' + v.slice(5);
    const texts = [`\x1b]0;${v}\x07done`, `\x1b]8;;https://example.invalid/${v}\x07link`, `\x1bP${v}\x1b\\tail`, `\x1b]0;${v}\x07${HELD_MARK}`, `\x1b]0;${split}\x07done`, `\x1b]0;${split}\x07${HELD_MARK}`, `\x1b[31m${v}\x1b[0m`];
    for (const t of texts) {
      const out = (m.argsAsSentEvent(ev('start', { command: t }), HELD) as Ev).args as { command: string };
      const c = P.chipArg('bash', out.command);
      for (const shown of [out.command, c.label, c.full, P.toolTask({ tool: 'bash', args: out }, '/w', 400)]) {
        assert.ok(!shown.replace(/\u27e6[^\u27e7]*\u27e7/g, '').includes(v) && !shown.includes(v.slice(5)), `SEQUENCE a value inside a terminal sequence does not reach the window: ${JSON.stringify(t).slice(0, 40)}`);
      }
    }
  }],
  ['SPLIT', (m) => {
    const P = windowFns();
    for (const junk of ['\u200b', '\x1b', '\x1b[31m']) for (const v of [ENV, HEADER]) {
      const split = v.slice(0, 5) + junk + v.slice(5);
      for (const a of [{ command: `echo ${split} end` }, { command: ['echo', split] }, { a: { command: split } }]) {
        const out = (m.argsAsSentEvent(ev('start', a), HELD) as Ev).args as Record<string, unknown>;
        const chip = P.chipArg('bash', String(out.command ?? (out.a as Record<string, unknown>).command));
        const task = P.toolTask({ tool: 'bash', args: out.a ?? out }, '/w', 400);
        for (const [what, text] of [['chip line', chip.label], ['open command', chip.full], ['task line', task], ['sent', JSON.stringify(out)]]) {
          assert.ok(!text.replace(/\u27e6[^\u27e7]*\u27e7/g, '').includes(v), `SPLIT ${what} does not read the value split by ${JSON.stringify(junk)}`);
          assert.ok(!text.includes(v.slice(5)), `SPLIT ${what} does not show the value's tail: ${JSON.stringify(junk)}`);
        }
      }
    }
  }],
  ['UNCHANGED', (m, work) => {
    const args = [{ command: HIDDEN, path: 'src/a.ts' }, { command: ['x', HIDDEN], n: 3, b: false, z: null }, { url: 'https://example.invalid/?a=1' }, HIDDEN, JSON.parse('{"__proto__":{"command":"echo"},"a":1}') as unknown];
    for (const a of args) for (const values of [[], HELD, ['abc'], () => HELD]) {
      const out = m.toolArgsAsSent(a, values);
      assert.deepStrictEqual(out, a, `UNCHANGED arguments are the adapter's: ${JSON.stringify(a).slice(0, 80)}`);
      assert.strictEqual(JSON.stringify(out), JSON.stringify(a), 'UNCHANGED byte for byte');
    }
    const p = m.toolArgsAsSent(JSON.parse('{"__proto__":{"command":"echo"},"a":1}'), HELD) as object;
    assert.deepStrictEqual(Object.keys(p), ['__proto__', 'a'], 'UNCHANGED an own __proto__ key stays a key');
    assert.strictEqual(Object.getPrototypeOf(p), Object.prototype, 'UNCHANGED the copy is a plain object');
    const read = work.read;
    m.toolArgsAsSent({ command: HIDDEN }, ['abc', '']);
    assert.strictEqual(work.read, read, 'UNCHANGED with no value of 4+ characters no string is read');
  }],
  ['CLOSED', (m) => {
    const a = { command: `echo ${ENV}`, list: ['one', ENV], n: 2, q: 73519264, [HEADER]: 1, other: 1 };
    const bad = m.toolArgsAsSent(a, () => { throw new Error('vault'); });
    assert.deepStrictEqual(bad, { command: HELD_UNCHECKED_NEUTRAL, [HELD_UNCHECKED_NEUTRAL]: [HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL], n: 2, q: HELD_UNCHECKED_NEUTRAL, [`${HELD_UNCHECKED_NEUTRAL} (2)`]: 1, [`${HELD_UNCHECKED_NEUTRAL} (3)`]: 1 }, 'CLOSED an unreadable held reader leaves no raw string');
    const noMd = m.toolArgsAsSent(a, [...HELD, '73519264'], path.join(__dirname, 'no-such-folder'));
    assert.deepStrictEqual(noMd, bad, 'CLOSED a marker that cannot load leaves no raw string');
    const evil = { command: `echo ${ENV}`, get boom(): string { throw new Error('boom'); } };
    assert.strictEqual(m.toolArgsAsSent(evil, HELD), HELD_UNCHECKED_NEUTRAL, 'CLOSED a throwing argument gives the neutral sentence, not the arguments');
  }],
  ['CONTENT', (m) => {
    for (const values of [[], HELD]) {
      assert.deepStrictEqual(m.toolArgsAsSent({ file_path: 'src/a.ts', content: 'x = 1' }, values), { file_path: 'src/a.ts', content: '' }, 'CONTENT next to a path is empty');
      assert.deepStrictEqual(m.toolArgsAsSent({ path: 'b', old_string: 'a', new_string: 'b' }, values), { path: 'b', old_string: '', new_string: '' }, 'CONTENT an edit\'s texts are empty');
      assert.deepStrictEqual(m.toolArgsAsSent({ content: 'no path' }, values), { content: 'no path' }, 'CONTENT without a path it is kept');
    }
  }],
  ['LIMIT', (m) => {
    assert.strictEqual(m.ARGS_STRING_MAX, 100_000, 'LIMIT per string');
    assert.strictEqual(m.ARGS_CHARS_MAX, 200_000, 'LIMIT in total');
    for (const values of [[], HELD]) {
      const whole = 'w '.repeat(50_000);
      assert.deepStrictEqual(m.toolArgsAsSent({ command: whole }, values), { command: whole }, 'LIMIT a string at the limit is whole');
      assert.deepStrictEqual(m.toolArgsAsSent({ command: whole + 'x', d: 'k' }, values), { command: '', d: 'k' }, 'LIMIT a longer one is empty, never cut');
    }
    const e = ev('start', { command: 'w '.repeat(50_000) + 'x' });
    const store = createToolArgCopies({ write: () => undefined });
    const out = store.see(e, m.argsAsSentEvent(e, HELD)) as Ev & { argsLong?: number };
    assert.strictEqual(out.argsLong, 100_001, 'LIMIT the event carries the length');
    for (const [file, pin] of [['src/renderer/app.js', 'const ARGS_MAX=100000;'], ['src/renderer/sim.ts', 'const lim = 100_000;']]) assert.ok(fs.readFileSync(path.join(ROOT, file), 'utf8').includes(pin), `LIMIT ${file} uses the same number`);
  }],
  ['BUDGET', (m) => {
    const nest = (k: number, leaf: unknown): unknown => (k ? { x: nest(k - 1, leaf) } : leaf);
    const dig = (v: unknown, k: number): unknown => (k ? dig((v as { x: unknown }).x, k - 1) : v);
    for (const values of [[], HELD]) {
      const nodes = (n: number): unknown => ({ a: Array.from({ length: n - 1 }, (_, i) => i) });
      assert.deepStrictEqual(m.toolArgsAsSent(nodes(m.ARGS_NODES_MAX), values), nodes(m.ARGS_NODES_MAX), 'BUDGET nodes at the limit are kept');
      assert.strictEqual(m.toolArgsAsSent(nodes(m.ARGS_NODES_MAX + 1), values), HELD_UNCHECKED_NEUTRAL, 'BUDGET one node more is the neutral sentence');
      const strs = (n: number): unknown => ({ a: Array.from({ length: n }, () => 's') });
      assert.deepStrictEqual(m.toolArgsAsSent(strs(m.ARGS_STRINGS_MAX), values), strs(m.ARGS_STRINGS_MAX), 'BUDGET strings at the limit are kept');
      assert.strictEqual(m.toolArgsAsSent(strs(m.ARGS_STRINGS_MAX + 1), values), HELD_UNCHECKED_NEUTRAL, 'BUDGET one string more is the neutral sentence');
      const big = 'b'.repeat(m.ARGS_STRING_MAX);
      assert.deepStrictEqual(m.toolArgsAsSent({ a: big, b: big }, values), { a: big, b: big }, 'BUDGET characters at the limit are kept');
      assert.strictEqual(m.toolArgsAsSent({ a: big, b: big, c: 'z' }, values), HELD_UNCHECKED_NEUTRAL, 'BUDGET one character more is the neutral sentence');
      assert.deepStrictEqual(m.toolArgsAsSent(nest(7, { y: 'w' }), values), nest(7, { y: 'w' }), 'BUDGET depth 7 is kept');
      assert.strictEqual(dig(m.toolArgsAsSent(nest(9, { y: 'w' }), values), 8), HELD_UNCHECKED_NEUTRAL, 'BUDGET the object at depth 8 is the neutral sentence');
      assert.strictEqual((m.toolArgsAsSent({ x: new Map([['k', 'v']]) }, values) as { x: unknown }).x, HELD_UNCHECKED_NEUTRAL, 'BUDGET a non-plain object is the neutral sentence');
    }
  }],
  ['ORDINARY', (m, work) => {
    const values = Array.from({ length: 20 }, (_, i) => `kv${i}-${hex(10)}`);
    let cmd = '';
    for (let i = 0; cmd.length < 99_900; i++) cmd += `for f in src/*.ts; do\n\techo "file $f ${i}"  # kv note\n    wc -l "$f" | sort\ndone\r\n`;
    work.steps = 0;
    assert.deepStrictEqual(m.toolArgsAsSent({ command: cmd }, values), { command: cmd }, 'ORDINARY a long multi-line command is shown unchanged');
    assert.ok(work.steps < SPLIT_STEPS_MAX, `ORDINARY within the split budget: ${work.steps}`);
  }],
  ['MEMO', (m) => {
    /* main's composition with counted readers: the window's listener, then the log's, for one event */
    let held: readonly string[] = [ENV], fail = false, made = 0;
    const end: (() => void)[] = [];
    const args = (_id: string): readonly string[] => { if (fail) throw new Error('locked'); return [...held]; };
    const outward = m.oncePerEvent({ args }, (e, v) => { made++; return m.argsAsSentEvent(e, () => v.args(e.sessionId)); }, (f) => end.push(f));
    const e = ev('start', { command: `echo ${ENV} ${HEADER}` }), text = (o: AgentEvent): string => JSON.stringify((o as Ev).args);
    const first = outward(e);
    assert.ok(text(first).includes(HEADER) && !text(first).includes(ENV), 'MEMO the first copy hides what is held now');
    assert.ok(outward(e) === first && made === 1, 'MEMO the second listener of one event gets the same copy');
    held = [ENV, HEADER];
    assert.ok(!text(outward(e)).includes(HEADER), 'MEMO a value held since the first listener is hidden for the second');
    fail = true;
    assert.strictEqual((outward(e) as Ev).args && text(outward(e)), JSON.stringify({ command: HELD_UNCHECKED_NEUTRAL }), 'MEMO a reader that fails since then leaves no copy made before');
    fail = false;
    assert.ok(!text(outward(e)).includes(HELD_UNCHECKED_NEUTRAL), 'MEMO nor does a failed copy stay once the values can be read');
    (e as { args: unknown }).args = { command: 'other' };
    assert.strictEqual(text(outward(e)), '{"command":"other"}', 'MEMO an event whose arguments were replaced is read again');
    const before = made;
    outward(ev('start', { command: 'other' })); outward(e);
    assert.strictEqual(made, before + 2, 'MEMO only the last event is kept');
    for (const f of end) f();
    outward(e);
    assert.strictEqual(made, before + 3, 'MEMO nothing is kept after the event\'s listeners');
    held = [];
    const none = ev('start', { command: 'as sent' });
    assert.strictEqual(text(outward(none)), '{"command":"as sent"}', 'MEMO with nothing held the text is as sent');
    fail = true;
    assert.strictEqual(text(outward(none)), JSON.stringify({ command: HELD_UNCHECKED_NEUTRAL }), 'MEMO a reader that fails after it gave no values is not taken for one that still gives none');
    fail = false;
    const plain = { type: 'status', sessionId: 's1', status: 'idle' } as unknown as AgentEvent;
    assert.strictEqual(outward(plain), plain, 'MEMO another event passes through');
  }],
  ['WIRE', (m) => {
    const done = ev('complete', undefined);
    assert.strictEqual(m.argsAsSentEvent(done, HELD), done, 'WIRE an event with no arguments is the same object');
    const other = { type: 'status', sessionId: 's1', status: 'idle' } as unknown as AgentEvent;
    assert.strictEqual(m.argsAsSentEvent(other, HELD), other, 'WIRE another event is the same object');
    const main = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.ts'), 'utf8');
    assert.ok(main.includes('\nconst outward = createOutward(held);'), 'WIRE main\'s outward runs the arguments\' step');
  }],
];

const mutants: { name: string; file?: 'mcpshown'; from: string; to: string; dies: string }[] = [
  { name: 'argsNotHidden', from: '(0, mcpshown_1.heldAsSent)(s, vs, budget, baseDir, whole)', to: 's', dies: 'HELD no held value arrives' },
  { name: 'argsSplitCheckSkipped', from: '(0, mcpshown_1.heldAsSent)(s, vs, budget, baseDir, whole)', to: "require('./heldvalues').hideHeld(s, vs)", dies: 'SPLIT chip line does not' },
  { name: 'argsUnheldChanged', from: '(0, mcpshown_1.heldAsSent)(s, vs, budget, baseDir, whole)', to: '(0, mcpshown_1.shownMcp)(s, vs, Infinity, Infinity, budget, baseDir)', dies: 'UNCHANGED arguments are' },
  { name: 'argsContentKept', from: "skippedContent(o, k) ? '' :", to: 'skippedContent(o, k) ? o[k] :', dies: 'CONTENT next to a path' },
  { name: 'argsBudgetOff', from: 'if (w[key] + k > max)', to: 'if (false)', dies: 'BUDGET one node more' },
  { name: 'argsGetterOpen', from: 'catch {\n        return heldvalues_1.HELD_UNCHECKED_NEUTRAL;', to: 'catch {\n        return args;', dies: 'CLOSED a throwing argument' },
  { name: 'argsLimitCut', from: "return overLimit(v) ? '' :", to: 'return overLimit(v) ? v.slice(0, exports.ARGS_STRING_MAX) :', dies: 'LIMIT a longer one is empty' },
  { name: 'argsJoinUnchecked', from: 'inList ? undefined : acrossWords(v, h)', to: 'undefined', dies: 'LIST a held value across' },
  { name: 'argsBlankJoinUnchecked', from: "[',', ' ']", to: "[',']", dies: 'LIST a held value across' },
  { name: 'argsBudgetPerString', from: '(0, mcpshown_1.heldAsSent)(s, vs, budget, baseDir, whole)', to: '(0, mcpshown_1.heldAsSent)(s, vs, (0, mcpshown_1.newSplitBudget)(), baseDir)', dies: 'SHARED one split budget' },
  { name: 'argsFourSkipped', from: '(0, heldvalues_1.holdsNothing)((0, heldvalues_1.heldForms)(vs))', to: '!vs.some((v) => v.length >= 5)', dies: 'FOUR a held value of 4' },
  { name: 'argsStartOnly', from: 'e.args === undefined)', to: "e.args === undefined || e.phase === 'complete' || e.phase === 'failed')", dies: 'HELD no held value arrives (complete)' },
  { name: 'argsJoinOfHidden', from: 'const t = joined(list, sep);', to: 'const t = joined(list, sep, (s) => h.hide(s, true));', dies: 'OVERLAP no part of a longer value' },
  { name: 'argsJoinCut', from: 'const hidden = h.hide(t, true);', to: 'const hidden = h.hide(t);', dies: 'CUTLIST an ordinary list' },
  { name: 'argsJoinWordCut', from: '(s) => h.hide(s, true)', to: '(s) => h.hide(s)', dies: 'CUTLIST a long word' },
  { name: 'argsNumberUnread', from: "!(sep === ',' && hasNumber(list))", to: 'true', dies: 'NUMBER a held number in a list' },
  { name: 'argsNumberKept', from: "typeof x === 'string' || isNumber(x) ? mark", to: "typeof x === 'string' ? mark", dies: 'NUMBER as a part of a value' },
  { name: 'argsScalarNumberKept', from: 'return inList ? v : hideNumber(v, h);', to: 'return v;', dies: 'SCALAR a held number outside a list' },
  { name: 'argsKeysUnread', from: 'hideIn(o[k], h), keyNames(o, h))', to: 'hideIn(o[k], h))', dies: 'KEYS no held value arrives as' },
  { name: 'argsKeysCollide', from: 'while (taken.has(name))', to: 'while (false)', dies: 'KEYS hidden keys that meet' },
  { name: 'argsPlainKeysHidden', from: '|| PLAIN_KEYS.has(k)', to: '', dies: 'KEYS the tools' },
  { name: 'argsLenientReader', from: '() => v.mcp(e.sessionId)', to: '() => v.text(e.sessionId)', dies: 'OUTWARD the arguments close' },
  { name: 'argsListObjectOpen', from: 'markList(x, mark, h) : hideIn(x, h)', to: 'markList(x, mark, h) : x', dies: 'OBJECT an object in a hidden list' },
  { name: 'argsJoinAlwaysRead', from: '!h.crosses(t, sep) &&', to: 'false &&', dies: 'READS a joined text is not read' },
  { name: 'argsCrossJunkSkipped', file: 'mcpshown', from: 'return JUNK_ANY.test(text) || [', to: 'return [', dies: 'READS with junk' },
  { name: 'argsOverlapUnchecked', file: 'mcpshown', from: 'if (asSent !== raw && splitOverlap(', to: 'if (false && splitOverlap(', dies: 'OVERLAP no part of a longer value stays' },
  { name: 'argsOverlapAllHidden', file: 'mcpshown', from: 'splitAt(md, text, union', to: 'splitAt(md, (0, heldvalues_1.hideForms)(text, call.asSent), union', dies: 'OVERLAP no part of a longer value stays' },
  { name: 'argsOverlapWholeAndSplit', file: 'mcpshown', from: 'else if (splitAt(md, own[i]', to: 'else if (false && splitAt(md, own[i]', dies: 'OVERLAP a value written whole and split' },
  { name: 'argsOverlapOneUnion', file: 'mcpshown', from: 'const key = rest.map((o) => ones.indexOf(o)).join();', to: "const key = '';", dies: 'OVERLAP two pairs of values' },
  { name: 'argsOverlapTailUnchecked', file: 'mcpshown', from: '|| (asSent !== raw && splitOverlap(md, body(raw).slice(0, -tail)', to: '|| (false && splitOverlap(md, body(raw).slice(0, -tail)', dies: 'OVERLAP a text cut inside' },
  { name: 'argsOverlapBlanksKept', file: 'mcpshown', from: "w.replace(/ /g, '')", to: 'w', dies: 'OVERLAP a blank of one value' },
  { name: 'argsOverlapContainedOnly', file: 'mcpshown', from: ' || meets(x, y) || meets(y, x)', to: '', dies: 'OVERLAP a longer value split by' },
  { name: 'memoStaleValues', from: 'last.reads.every(', to: '[].every(', dies: 'MEMO a value held since' },
  { name: 'memoFailureAsEmpty', from: 'catch {\n        return undefined;', to: 'catch {\n        return [];', dies: 'MEMO a reader that fails after it gave no values' },
  { name: 'mcpTextsLenientReader', from: 'v.mcp(e.sessionId)), v.mcp)', to: 'v.mcp(e.sessionId)), v.text)', dies: 'OUTWARD a failed MCP call' },
  { name: 'memoStaleFields', from: 'sameFields(last.fields, e) &&', to: '', dies: 'MEMO an event whose arguments were replaced' },
  { name: 'memoOff', from: 'last && last.e === e &&', to: 'false &&', dies: 'MEMO the second listener' },
  { name: 'memoAnyEvent', from: 'last && last.e === e && sameFields(last.fields, e) &&', to: 'last &&', dies: 'MEMO an event whose' },
  { name: 'memoKept', from: 'if (last === mine)', to: 'if (false)', dies: 'MEMO nothing is kept' },
  { name: 'argsStrippedUnchecked', file: 'mcpshown', from: '(md.stripTerminal(asSent) !== asSent && !nothingMore(false))', to: 'false', dies: 'STRIPPED a value that only' },
];

for (const [, fn] of checks) fn(Real, splitWork);
const compiled = (name: string): string => fs.readFileSync(path.join(DIR, `${name}.js`), 'utf8').replace(/\r\n/g, '\n');
for (const mu of mutants) {
  const src = compiled(mu.file ?? 'toolargs');
  assert.strictEqual(src.split(mu.from).length, 2, `anchor of the mutant ${mu.name} must be there exactly once`);
  const tag = `.mutant-${process.pid}`;
  const file = path.join(DIR, `toolargs${tag}.js`), shown = path.join(DIR, `mcpshown${tag}.js`);
  const changed = src.replace(mu.from, () => mu.to);
  if (mu.file) fs.writeFileSync(shown, changed);
  fs.writeFileSync(file, mu.file ? compiled('toolargs').replace('require("./mcpshown")', `require("./mcpshown${tag}")`) : changed);
  try {
    const m = require(file) as Mod;
    const check = checks.find(([n]) => n === mu.dies.split(' ')[0]) as (typeof checks)[number];
    const work = mu.file ? (require(shown) as { splitWork: typeof splitWork }).splitWork : splitWork;
    let died = 'nowhere';
    try { check[1](m, work); } catch (e) { if (!(e instanceof assert.AssertionError)) throw e; died = e.message; }
    assert.ok(died.startsWith(mu.dies), `mutant ${mu.name} must die at "${mu.dies}", died at: ${died.slice(0, 200)}`);
  } finally { for (const f of [file, shown]) { fs.rmSync(f, { force: true }); delete require.cache[f]; } }
}
assert.strictEqual(checks.length, 26);
assert.strictEqual(mutants.length, 40);
console.log(`test-toolargs-as-sent: ${checks.length} checks passed, ${mutants.length} mutants killed, each at its own assert`);
