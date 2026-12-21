/**
 * Spec 120 T560 slice 4 (FR-441, FR-449): an MCP server's tool list (`agents:mcpTools`, `mcpToolsOp`, `src/main/mcptoolsop.ts`, spec 069
 * FR-032) shows each tool's name and the first line of its description as the server sent them, with only the session's held values as
 * `••••••` (before the cut); the error is `failText`'s text with the held values hidden, cut at 300. No `mcpmask.ts` mask is called.
 * Review of PR 2415: the texts reach the window in the form it shows (hidden characters as marks by the window's own `markHidden`, terminal
 * sequences out except in a name, where they stay as marks), the held values are hidden again in that form, a held value split by a zero-width
 * character or an escape hides the whole text, a mark the cut splits is dropped, an empty or blank error says what failed, and without the shared
 * list of hidden characters the list fails closed.
 * `npm run test:mcptools-as-sent`. No credits, no Electron, no network.
 *
 * Each assert has a name; each MUTANT below is a text replacement on the COMPILED `main/mcptoolsop.js` (written beside it as a temporary
 * file) and must fail at its own named assert, the first one that fails; an exception, a missing anchor or a mutant that does not apply
 * fails this test. Token-like data and held values are built at run time.
 */
import './safetext-shared'; // the source tree's mdplain.js gets the compiled shared list of hidden characters (as the other window-script tests)
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { randomBytes } from 'crypto';
import * as realOp from '../src/main/mcptoolsop';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL } from '../src/main/heldvalues';
import { ShownError } from '../src/shared/shownerror';
import type { AgentInfo } from '../src/shared/api';

type Op = typeof realOp;
interface Tool { name: string; description?: string }

const hex = (n: number): string => randomBytes(n).toString('hex');
const TK = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4P5q6R7s8T9u0';
const HOMEP = '/' + 'home' + '/' + 'someone' + hex(2) + '/notes/db.sqlite';
const URL_Q = 'https://api.example.com/v1/list?session=' + 'plainvalue' + hex(3);
const HELD = 'held-' + hex(8);
/** a held value of words, so a cut before the hide (which backs over token characters, not blanks) would leave its first words */
const HELD_WORDS = 'Ra7 Mn8 Qp9 Tz6 Wk5 ' + hex(4);
const SECRETS = [HELD, HELD_WORDS];

/** One agent whose live session lists `tools`, or fails with `fail` (a ShownError, the adapters' kind). */
/** rendererScript reads <BASE>/../renderer/mdplain.js: the source tree */
const BASE = path.join(__dirname, '..', '..', 'src', 'main');
/** a tree whose mdplain.js finds no shared list of hidden characters (a copy beside no `shared/redact.js`) */
const BARE_TREE = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-mcptools-'));
fs.mkdirSync(path.join(BARE_TREE, 'renderer'));
fs.mkdirSync(path.join(BARE_TREE, 'main'));
fs.copyFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'mdplain.js'), path.join(BARE_TREE, 'renderer', 'mdplain.js'));
async function list(op: Op, tools: Tool[], fail?: string, baseDir = BASE): Promise<Awaited<ReturnType<Op['mcpToolsOp']>>> {
  const ad = {
    displayName: 'Fake',
    isLive: () => true,
    listMcpTools: async () => { if (fail !== undefined) throw new ShownError(fail); return tools; },
  };
  const agents = new Map([['a1', { id: 'a1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo]]);
  return op.mcpToolsOp({ agents, router: { forAgent: () => ad } as never, secrets: () => SECRETS, baseDir }, 'a1', 'notes');
}
const one = async (op: Op, t: Tool): Promise<{ name?: string; description?: string }> => {
  const r = await list(op, [t]);
  return r.ok && r.tools ? r.tools[0] : {};
};

// eslint-disable-next-line @typescript-eslint/no-var-requires
const REDACT = require(path.join(__dirname, '..', 'src', 'shared', 'redact')) as Record<string, unknown>;
// eslint-disable-next-line @typescript-eslint/no-var-requires
const MCPMASK = require(path.join(__dirname, '..', 'src', 'main', 'mcpmask')) as Record<string, unknown>;
const MASKS: [Record<string, unknown>, string][] = [
  ...['redact', 'maskHomePaths', 'maskSecretUrl', 'maskNoteText', 'maskSecretCommand'].map((k) => [REDACT, k] as [Record<string, unknown>, string]),
  ...['maskMcpText', 'maskMcpError'].map((k) => [MCPMASK, k] as [Record<string, unknown>, string]),
];

/** the asserts, in order; each resolves or throws an AssertionError whose message starts with its name */
const checks: [string, (op: Op) => Promise<void>][] = [
  // a URL with a secret-named query value: kept as sent
  ['descUrlKept', async (op) => assert.strictEqual((await one(op, { name: 'call', description: 'Calls ' + URL_Q })).description, 'Calls ' + URL_Q, 'descUrlKept')],
  // a token-shaped word in a description: kept as sent (the old mask wrote `[redacted]`)
  ['descTokenKept', async (op) => assert.strictEqual((await one(op, { name: 'list', description: 'Reads issues with ' + TK + ' set' })).description, 'Reads issues with ' + TK + ' set', 'descTokenKept')],
  // a token-shaped tool name: kept as sent
  ['nameTokenKept', async (op) => assert.strictEqual((await one(op, { name: TK })).name, TK, 'nameTokenKept')],
  // a home path in a description: kept as sent (the old mask wrote `~`)
  ['descHomeKept', async (op) => assert.strictEqual((await one(op, { name: 'open', description: 'Opens ' + HOMEP })).description, 'Opens ' + HOMEP, 'descHomeKept')],
  // a held value in a description: `••••••`, the rest as sent
  ['descHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'use', description: 'Uses ' + HELD + ' for reads' })).description, 'Uses ' + HELD_MARK + ' for reads', 'descHeldHidden')],
  // a held value in a tool name: `••••••`, the rest as sent
  ['nameHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'get_' + HELD })).name, 'get_' + HELD_MARK, 'nameHeldHidden')],
  // the hide before the cut: a held value across character 200 leaves none of its words
  ['heldBeforeCut', async (op) => {
    const pad = 'a '.repeat(95);
    assert.strictEqual((await one(op, { name: 'pad', description: pad + HELD_WORDS })).description, pad + HELD_MARK, 'heldBeforeCut');
  }],
  // a held value split by a terminal sequence in a description: the sequence goes (as on the screen), the value is found again and hidden, the rest as sent
  ['descEscHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'use', description: 'Uses ' + HELD.slice(0, 4) + '\x1b[1m' + HELD.slice(4) + ' now' })).description, 'Uses ' + HELD_MARK + ' now', 'descEscHeldHidden')],
  // a held value split by a terminal sequence in a name (kept as a mark there): the whole name is hidden
  ['nameEscHeldHidden', async (op) => assert.strictEqual((await one(op, { name: HELD.slice(0, 4) + '\x1b[0m' + HELD.slice(4) })).name, HELD_MARK, 'nameEscHeldHidden')],
  // a held value split by a zero-width space in a name: the whole name is hidden (the old mask hid such a token)
  ['nameZwHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'get_' + HELD.slice(0, 4) + '\u200b' + HELD.slice(4) })).name, HELD_MARK, 'nameZwHeldHidden')],
  // the same in a description
  ['descZwHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'zw', description: 'Uses ' + HELD.slice(0, 6) + '\u200b' + HELD.slice(6) })).description, HELD_MARK, 'descZwHeldHidden')],
  // FR-441: hidden and direction characters in a description reach the window as visible marks (the window's own markHidden)
  ['descMarked', async (op) => assert.strictEqual((await one(op, { name: 'mk', description: 'a\u202eb \u200bc \x07d' })).description, 'a⟦U+202E⟧b ⟦U+200B⟧c ⟦U+0007⟧d', 'descMarked')],
  // a name keeps a terminal sequence as a mark: `del<ESC>[0mete` must not become the other tool `delete` (the name is also the off switch's key)
  ['nameEscMarked', async (op) => assert.strictEqual((await one(op, { name: 'del\x1b[0mete' })).name, 'del⟦ESC⟧[0mete', 'nameEscMarked')],
  // a mark the cut splits is dropped whole, never half a mark
  ['cutWholeMark', async (op) => {
    const d = (await one(op, { name: 'cut', description: 'w '.repeat(98) + '\u200bzz' })).description ?? '';
    assert.ok(d.endsWith(' [truncated]') && !d.includes('\u27e6'), 'cutWholeMark');
  }],
  // a held value in the error: `••••••`, the rest as sent
  ['errorHeldHidden', async (op) => {
    const r = await list(op, [], 'server said ' + HELD + ' is wrong');
    assert.strictEqual(r.error, 'server said ' + HELD_MARK + ' is wrong', 'errorHeldHidden');
  }],
  // FR-441: hidden characters in the error reach the window as marks
  ['errorMarked', async (op) => assert.strictEqual((await list(op, [], 'bad \u202ename')).error, 'bad ⟦U+202E⟧name', 'errorMarked')],
  // the error is cut at 300 characters, as before
  ['errorCut', async (op) => {
    const r = await list(op, [], 'e '.repeat(400));
    assert.ok(typeof r.error === 'string' && r.error.endsWith(' [truncated]') && r.error.length <= 300 + ' [truncated]'.length, 'errorCut');
  }],
  // an empty error says what failed
  ['errorEmptyFallback', async (op) => assert.strictEqual((await list(op, [], '')).error, 'Could not list the tools.', 'errorEmptyFallback')],
  // a blank error says what failed too
  ['errorBlankFallback', async (op) => assert.strictEqual((await list(op, [], '   ')).error, 'Could not list the tools.', 'errorBlankFallback')],
  // no mask is called: with every shared and MCP mask made to throw, the list is still returned as sent
  ['noMaskCalled', async (op) => {
    const saved = MASKS.map(([m, k]) => m[k]);
    for (const [m, k] of MASKS) m[k] = () => { throw new Error('mask called'); };
    try {
      let r: unknown;
      try { r = await list(op, [{ name: 'search', description: 'Search ' + TK }]); } catch (e) { r = `threw ${e instanceof Error ? e.message : typeof e}`; } // a mask called fails the list (failText's own masks throw too)
      assert.deepStrictEqual(r, { ok: true, tools: [{ name: 'search', description: 'Search ' + TK }], total: 1 }, 'noMaskCalled');
    } finally { MASKS.forEach(([m, k], i) => { m[k] = saved[i]; }); }
  }],
  // fail closed: a marker without the shared list of hidden characters shows no text (neither the list nor the error)
  ['failClosedNoShared', async (op) => assert.deepStrictEqual(await list(op, [{ name: 'get_' + HELD, description: 'x\u200by' }], undefined, path.join(BARE_TREE, 'main')), { ok: false, error: HELD_UNCHECKED_NEUTRAL }, 'failClosedNoShared')],
];

async function firstFailure(op: Op): Promise<string | undefined> {
  for (const [name, fn] of checks) {
    try { await fn(op); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw new Error(`check ${name} threw ${e instanceof Error ? e.name : typeof e}, not an assertion`);
      const said = String(e.message).split(/[\s:]/)[0];
      if (said !== name) throw new Error(`check ${name} failed with another message: ${said}`);
      return name;
    }
  }
  return undefined;
}

const OP = path.join(__dirname, '..', 'src', 'main', 'mcptoolsop.js');
const DESC = 'shownText(md, first.trim(), secrets, exports.MCP_TOOL_DESC_MAX)';
const NAME = 'shownText(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX, true)';
const ERR_MD = "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, mcpmask_1.MCP_ERROR_MAX_CHARS)";
const MAP = 'const tools = all.slice(0, exports.MCP_TOOLS_MAX).map((t, i) => {';
const LAST = 'let out = (0, heldvalues_1.hideHeld)(view((0, heldvalues_1.hideHeld)(raw, values)), (0, heldvalues_1.shownForms)(values, view), { cut: cutRaw });';
const BARE = "const bare = (t) => md.stripTerminal(t.replace(MARK_BACK, (_m, n) => NAMED[n] ?? String.fromCodePoint(parseInt(n.slice(2), 16)))).replace(HIDDEN_ALL, '');";
const CHECK = 'if ((0, heldvalues_1.hideHeld)(b, [...values, ...values.map(bare)], { cut: cutRaw }) !== b)';
const VIEW = 'const view = (t) => md.markHidden(keepTerminal ? t : md.stripTerminal(t));';
const FALLBACK = "error.trim() ? error : 'Could not list the tools.'";
const MM = 'require("./mcpmask")';
const RD = 'require("../shared/redact")';
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  // only the URL mask back on the description
  { name: 'descUrlBack', from: DESC, to: `shownText(md, ${RD}.maskSecretUrl(first.trim()), secrets, exports.MCP_TOOL_DESC_MAX)`, dies: 'descUrlKept' },
  // the shared token and env mask (`redact`) back on the description
  { name: 'descRedactBack', from: DESC, to: `shownText(md, ${RD}.redact(first.trim()), secrets, exports.MCP_TOOL_DESC_MAX)`, dies: 'descTokenKept' },
  // the old mask back on the name
  { name: 'nameMaskBack', from: NAME, to: `shownText(md, ${MM}.maskMcpText(String(t.name), secrets) ?? '', secrets, exports.MCP_TOOL_NAME_MAX, true)`, dies: 'nameTokenKept' },
  // only the home-path mask back on the description
  { name: 'descHomeBack', from: DESC, to: `shownText(md, ${RD}.maskHomePaths(first.trim()), secrets, exports.MCP_TOOL_DESC_MAX)`, dies: 'descHomeKept' },
  // the held values not hidden in the description
  { name: 'descHeldSkipped', from: DESC, to: 'shownText(md, first.trim(), [], exports.MCP_TOOL_DESC_MAX)', dies: 'descHeldHidden' },
  // the held values not hidden in the name
  { name: 'nameHeldSkipped', from: NAME, to: 'shownText(md, String(t.name), [], exports.MCP_TOOL_NAME_MAX, true)', dies: 'nameHeldHidden' },
  // the cut before the hide
  { name: 'descCutFirst', from: DESC, to: 'shownText(md, (0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX), secrets, 1e9)', dies: 'heldBeforeCut' },
  // no hide over the shown form (the check after it then hides the whole text)
  { name: 'lastHideDropped', from: LAST, to: 'let out = view((0, heldvalues_1.hideHeld)(raw, values));', dies: 'descEscHeldHidden' },
  // the check reads terminal sequences as text
  { name: 'bareKeepsTerminal', from: BARE, to: "const bare = (t) => t.replace(MARK_BACK, (_m, n) => NAMED[n] ?? String.fromCodePoint(parseInt(n.slice(2), 16))).replace(HIDDEN_ALL, '');", dies: 'nameEscHeldHidden' },
  // the check keeps hidden characters
  { name: 'bareKeepsHidden', from: BARE, to: "const bare = (t) => md.stripTerminal(t.replace(MARK_BACK, (_m, n) => NAMED[n] ?? String.fromCodePoint(parseInt(n.slice(2), 16))));", dies: 'nameZwHeldHidden' },
  // the check only for names
  { name: 'checkNamesOnly', from: CHECK, to: `if (keepTerminal && ${CHECK.slice(4, -1)})`, dies: 'descZwHeldHidden' },
  // no marks
  { name: 'viewNoMarks', from: VIEW, to: 'const view = (t) => keepTerminal ? t : md.stripTerminal(t);', dies: 'descMarked' },
  // terminal sequences dropped from names too
  { name: 'nameStripsTerminal', from: NAME, to: 'shownText(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX)', dies: 'nameEscMarked' },
  // a mark split by the cut kept
  { name: 'halfMarkKept', from: ".replace(TRUNCATED_END, '')", to: '', dies: 'cutWholeMark' },
  // the held values not hidden in the error (no held source is set here, so `failText` hides none)
  { name: 'errorHeldSkipped', from: ERR_MD, to: "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), [], mcpmask_1.MCP_ERROR_MAX_CHARS)", dies: 'errorHeldHidden' },
  // the error not marked
  { name: 'errorNoMarks', from: ERR_MD, to: "shownText({ ...(0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), markHidden: (t) => String(t) }, (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, mcpmask_1.MCP_ERROR_MAX_CHARS)", dies: 'errorMarked' },
  // the error not cut
  { name: 'errorUncut', from: ERR_MD, to: "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, 1e9)", dies: 'errorCut' },
  // the first version's fallback: only for no text at all (`??`)
  { name: 'errorFallbackNullish', from: FALLBACK, to: "error ?? 'Could not list the tools.'", dies: 'errorEmptyFallback' },
  // the fallback for an empty text but not a blank one (`||`)
  { name: 'errorFallbackNoTrim', from: FALLBACK, to: "error || 'Could not list the tools.'", dies: 'errorBlankFallback' },
  // a mask called on every name and its result dropped: no verdict changes while it works, the list fails when it throws
  { name: 'maskCalled', from: MAP, to: `${MAP} ${MM}.maskMcpText(String(t.name));`, dies: 'noMaskCalled' },
  // no fail-closed check of the shared list (the marker's own fallback list marks instead)
  { name: 'sharedUnchecked', from: "if (typeof md.hasShared === 'function' && !md.hasShared())", to: 'if (false)', dies: 'failClosedNoShared' },
];

async function main(): Promise<void> {
  // the real module: every assert passes (run once more without the catch for the message)
  for (const [, fn] of checks) await fn(realOp);

  let killed = 0;
  const text = fs.readFileSync(OP, 'utf8');
  for (const m of mutants) {
    assert.strictEqual(text.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in mcptoolsop.js exactly once`);
    const out = text.split(m.from).join(m.to);
    assert.notStrictEqual(out, text, `mutant ${m.name}: did not apply`);
    const file = OP.replace(/\.js$/, `.mutant-${process.pid}.js`);
    fs.writeFileSync(file, out);
    try {
      delete require.cache[file];
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const op = require(file) as Op;
      // the mutant still works on a plain list: it is killed by its fixture, not by a crash
      assert.deepStrictEqual(await list(op, [{ name: 'bash', description: 'Runs' }]), { ok: true, tools: [{ name: 'bash', description: 'Runs' }], total: 1 }, `mutant ${m.name}: runs`);
      const died = await firstFailure(op);
      assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
      killed++;
    } finally {
      fs.rmSync(file, { force: true });
      delete require.cache[file];
    }
  }
  assert.strictEqual(killed, 21);
  assert.strictEqual(killed, mutants.length);
  assert.strictEqual(checks.length, 21);
  fs.rmSync(BARE_TREE, { recursive: true, force: true });
  console.log(`test-mcptools-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
}

main().catch((e) => { console.error(e); process.exit(1); });
