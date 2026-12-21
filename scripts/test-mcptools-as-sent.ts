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
import { MCP_DESC_READ, MCP_NAME_READ, SPLIT_STEPS_MAX } from '../src/main/mcptoolsop';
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
/** a held value with digits after its sixth character, for `\x1b[` + digits */
const HELD_DIGITS = 'kqWxyz' + '0123456789' + hex(4);
/** a held value with a control character inside */
const HELD_CTRL = 'ctlAbc' + '1' + '\u0001' + hex(5);
const SECRETS = [HELD, HELD_WORDS, HELD_DIGITS, HELD_CTRL];
/** 20 held values that start with a run of `a` (Paco's cost probe): a text of `a`s and a TAB makes every start a long search */
const MANY = Array.from({ length: 20 }, (_x, i) => 'a'.repeat(30) + 'b' + i);

/** One agent whose live session lists `tools`, or fails with `fail` (a ShownError, the adapters' kind). */
/** rendererScript reads <BASE>/../renderer/mdplain.js: the source tree */
const BASE = path.join(__dirname, '..', '..', 'src', 'main');
/** a tree whose mdplain.js finds no shared list of hidden characters (a copy beside no `shared/redact.js`) */
const BARE_TREE = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-mcptools-'));
fs.mkdirSync(path.join(BARE_TREE, 'renderer'));
fs.mkdirSync(path.join(BARE_TREE, 'main'));
fs.copyFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'mdplain.js'), path.join(BARE_TREE, 'renderer', 'mdplain.js'));
async function list(op: Op, tools: Tool[], fail?: string, baseDir = BASE, secrets: readonly string[] = SECRETS): Promise<Awaited<ReturnType<Op['mcpToolsOp']>>> {
  const ad = {
    displayName: 'Fake',
    isLive: () => true,
    listMcpTools: async () => { if (fail !== undefined) throw new ShownError(fail); return tools; },
  };
  const agents = new Map([['a1', { id: 'a1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo]]);
  return op.mcpToolsOp({ agents, router: { forAgent: () => ad } as never, secrets: () => secrets, baseDir }, 'a1', 'notes');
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
  // a held value split by a terminal sequence in a name (kept as a mark there): the whole name is hidden
  ['nameEscHeldHidden', async (op) => assert.strictEqual((await one(op, { name: HELD.slice(0, 4) + '\x1b[0m' + HELD.slice(4) })).name, HELD_MARK, 'nameEscHeldHidden')],
  // a held value split by a zero-width space in a name: the whole name is hidden (the old mask hid such a token)
  ['nameZwHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'get_' + HELD.slice(0, 4) + '\u200b' + HELD.slice(4) })).name, HELD_MARK, 'nameZwHeldHidden')],
  // the same in a description
  ['descZwHeldHidden', async (op) => assert.strictEqual((await one(op, { name: 'zw', description: 'Uses ' + HELD.slice(0, 6) + '\u200b' + HELD.slice(6) })).description, HELD_MARK, 'descZwHeldHidden')],
  // Paco's review of PR 2415: a held value split by a TAB in a name (the window shows a blank): the whole name is hidden
  ['nameTabHidden', async (op) => assert.strictEqual((await one(op, { name: HELD.slice(0, 7) + '\t' + HELD.slice(7) })).name, HELD_MARK, 'nameTabHidden')],
  // a held value across the description's first line break: the whole description is hidden (the first line is a cut; Paco's review of PR 2415)
  ['descFirstLineSplitHidden', async (op) => assert.strictEqual((await one(op, { name: 'nl', description: 'use ' + HELD.slice(0, 9) + '\n' + HELD.slice(9) + ' tail' })).description, HELD_MARK, 'descFirstLineSplitHidden')],
  // a lone ESC in a description (stripTerminal would eat the character after it): the whole description is hidden; also a CR in another
  ['descLoneEscHidden', async (op) => {
    const got = [await one(op, { name: 'e', description: 'use ' + HELD.slice(0, 9) + '\x1b' + HELD.slice(9) + ' tail' }), await one(op, { name: 'r', description: 'use ' + HELD.slice(0, 7) + '\r' + HELD.slice(7) + ' tail' })].map((t) => t.description);
    assert.deepStrictEqual(got, [HELD_MARK, HELD_MARK], 'descLoneEscHidden');
  }],
  // the split search is bounded: a text that would take more than SPLIT_STEPS_MAX steps is hidden whole (fail closed), not searched on
  ['splitBudgetClosed', async (op) => assert.strictEqual((await one(op, { name: 'b', description: '\x1bk'.repeat(2500) })).description, HELD_MARK, 'splitBudgetClosed')],
  // a cut read: a value's start before the cut, with junk running past the read, hides the whole description
  ['descCutSplitHidden', async (op) => assert.strictEqual((await one(op, { name: 'cr', description: 'use ' + HELD.slice(0, 8) + '\x1b[0m'.repeat(1100) + HELD.slice(8) })).description, HELD_MARK, 'descCutSplitHidden')],
  // Paco's review of PR 2415 (cost): ONE step budget for the whole list, counted (never timed): 100 descriptions that each need about 250,000 steps spend at most the one budget
  ['callBudgetShared', async (op) => {
    op.splitWork.steps = 0;
    await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: 'a'.repeat(400) + '\t' })), undefined, BASE, MANY);
    assert.ok(op.splitWork.steps <= SPLIT_STEPS_MAX + 1000, `callBudgetShared: ${op.splitWork.steps} steps`);
  }],
  // a spent budget hides every later text with a control or hidden character whole (fail closed); a plain text after it is still shown
  ['budgetOutHidden', async (op) => {
    const r = await list(op, [...Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: 'a'.repeat(400) + '\t' })), { name: 'u', description: 'ok\tgo' }, { name: 'p', description: 'plain words' }], undefined, BASE, MANY);
    assert.deepStrictEqual(r.tools?.slice(-2).map((t) => t.description), [HELD_MARK, 'plain words'], 'budgetOutHidden');
  }],
  // each text is read up to its bound, not whole: 500 tools of 64 KiB descriptions and 2 KiB names read at most 500 x (MCP_DESC_READ + MCP_NAME_READ) characters
  ['readBounded', async (op) => {
    op.splitWork.read = 0;
    await list(op, Array.from({ length: 500 }, (_x, i) => ({ name: 'n'.repeat(2048) + i, description: 'x'.repeat(65536) })));
    assert.ok(op.splitWork.read <= 500 * (MCP_DESC_READ + MCP_NAME_READ), `readBounded: ${op.splitWork.read} characters`);
  }],
  // FR-441: hidden and direction characters in a description reach the window as visible marks (the window's own markHidden)
  ['descMarked', async (op) => assert.strictEqual((await one(op, { name: 'mk', description: 'a\u202eb \u200bc \x07d' })).description, 'a⟦U+202E⟧b ⟦U+200B⟧c ⟦U+0007⟧d', 'descMarked')],
  // text that shows the same as a held value with a control character inside (its mark typed out): hidden by the last hide, the rest as sent
  ['descShownFormHidden', async (op) => assert.strictEqual((await one(op, { name: 'use', description: 'Uses ' + HELD_CTRL.slice(0, 7) + '⟦U+0001⟧' + HELD_CTRL.slice(8) + ' now' })).description, 'Uses ' + HELD_MARK + ' now', 'descShownFormHidden')],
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
  // `\x1b[` before digits in the error (the CSI would eat the digits): the whole error is hidden
  ['errorCsiDigitsHidden', async (op) => assert.strictEqual((await list(op, [], 'bad ' + HELD_DIGITS.slice(0, 6) + '\x1b[' + HELD_DIGITS.slice(6) + ' end')).error, HELD_MARK, 'errorCsiDigitsHidden')],
  // FR-441: hidden characters in the error reach the window as marks
  ['errorMarked', async (op) => assert.strictEqual((await list(op, [], 'bad \u202ename')).error, 'bad ⟦U+202E⟧name', 'errorMarked')],
  // the error is cut at 300 characters, as before
  ['errorCut', async (op) => {
    const r = await list(op, [], 'e '.repeat(400));
    assert.ok(typeof r.error === 'string' && r.error.endsWith(' [truncated]') && r.error.length <= 300 + ' [truncated]'.length, 'errorCut');
  }],
  // a mark the error's cut splits is dropped whole
  ['errorWholeMark', async (op) => {
    const e = (await list(op, [], 'w '.repeat(148) + '\u200bzz')).error ?? '';
    assert.ok(e.endsWith(' [truncated]') && !e.includes('\u27e6'), 'errorWholeMark');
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
const DESC = 'shownText(md, t.description.slice(Math.max(0, t.description.search(/\\S/))), secrets, Infinity, exports.MCP_DESC_READ, budget)';
const NAME = 'shownText(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)';
const ERR_MD = "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, mcpmask_1.MCP_ERROR_MAX_CHARS, exports.MCP_ERROR_READ, (0, exports.newSplitBudget)())";
const MAP = 'const tools = all.slice(0, exports.MCP_TOOLS_MAX).map((t, i) => {';
const LAST = 'let out = (0, heldvalues_1.hideHeld)(view(asSent), (0, heldvalues_1.shownForms)(values, view), { cut: cutRaw });';
const CHECK = 'if (splitHeld(asSent, words, md.TERMINAL, budget, cutTail))';
const CONTROL_PUSH = 'if (CONTROL_ONE.test(t))\n        out.push(1);';
const HIDDEN_PUSH = 'if (h)\n        out.push(h[0].length);';
const INTRO_PUSH = 'if (INTRO_ONE.test(t))\n        out.push(2);';
const TERM_PUSH = 'if (m && m[0].length)\n        out.push(m[0].length);';
const EACH_JUNK = 'for (const k of junkAt(t, p, term))';
const VIEW = 'const view = (t) => md.markHidden(keepTerminal ? t : md.stripTerminal(t));';
const FALLBACK = "error.trim() ? error : 'Could not list the tools.'";
const MM = 'require("./mcpmask")';
const RD = 'require("../shared/redact")';
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  // only the URL mask back on the description
  { name: 'descUrlBack', from: DESC, to: `shownText(md, ${RD}.maskSecretUrl(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descUrlKept' },
  // the shared token and env mask (`redact`) back on the description
  { name: 'descRedactBack', from: DESC, to: `shownText(md, ${RD}.redact(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descTokenKept' },
  // the old mask back on the name
  { name: 'nameMaskBack', from: NAME, to: `shownText(md, ${MM}.maskMcpText(String(t.name), secrets) ?? '', secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)`, dies: 'nameTokenKept' },
  // only the home-path mask back on the description
  { name: 'descHomeBack', from: DESC, to: `shownText(md, ${RD}.maskHomePaths(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descHomeKept' },
  // the held values not hidden in the description
  { name: 'descHeldSkipped', from: DESC, to: 'shownText(md, t.description.slice(Math.max(0, t.description.search(/\\S/))), [], Infinity, exports.MCP_DESC_READ, budget)', dies: 'descHeldHidden' },
  // the held values not hidden in the name
  { name: 'nameHeldSkipped', from: NAME, to: 'shownText(md, String(t.name), [], exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)', dies: 'nameHeldHidden' },
  // the cut before the hide
  { name: 'descCutFirst', from: DESC, to: 'shownText(md, (0, redact_1.cut)(t.description, exports.MCP_TOOL_DESC_MAX), secrets, Infinity, exports.MCP_DESC_READ, budget)', dies: 'heldBeforeCut' },
  // the first line taken before the hide (the first version): a value across a line break leaves its head
  { name: 'firstLineFirst', from: DESC, to: "shownText(md, String(t.description.split(/\\r?\\n/).find((l) => l.trim()) ?? ''), secrets, Infinity, exports.MCP_DESC_READ, budget)", dies: 'descFirstLineSplitHidden' },
  // no hide over the shown form (the check after it then hides the whole text)
  { name: 'lastHideDropped', from: LAST, to: 'let out = view(asSent);', dies: 'descShownFormHidden' },
  // the check only for names
  // no work bound on the split search
  { name: 'splitUnbounded', from: 'budget.left -= k; return budget.left < 0;', to: 'budget.left -= k; return false;', dies: 'splitBudgetClosed' },
  // one budget per text again (the first version): a list of many such texts does many budgets of work
  { name: 'perTextBudget', from: CHECK, to: 'if (splitHeld(asSent, words, md.TERMINAL, (0, exports.newSplitBudget)(), cutTail))', dies: 'callBudgetShared' },
  // a spent budget shows the text instead of hiding it
  { name: 'budgetOutShown', from: 'if (budget.left <= 0)\n        return true;', to: 'if (budget.left <= 0)\n        return false;', dies: 'budgetOutHidden' },
  // the whole 64 KiB read again
  { name: 'descReadFull', from: 'exports.MCP_DESC_READ = 4096;', to: 'exports.MCP_DESC_READ = 65536;', dies: 'readBounded' },
  // a cut read not treated as cut: a value's start before the cut, in junk, shows
  { name: 'cutEndIgnored', from: CHECK, to: 'if (splitHeld(asSent, words, md.TERMINAL, budget, false))', dies: 'descCutSplitHidden' },
  // a whole terminal sequence not junk: a value split by `\x1b[0m` in a name (kept as marks there) shows in pieces
  { name: 'junkNoTerminal', from: TERM_PUSH, to: 'if (false) out.push(0);', dies: 'nameEscHeldHidden' },
  // hidden characters not junk: a value split by a zero-width space
  { name: 'junkNoHidden', from: HIDDEN_PUSH, to: 'if (false) out.push(0);', dies: 'nameZwHeldHidden' },
  { name: 'checkNamesOnly', from: CHECK, to: `if (keepTerminal && ${CHECK.slice(4, -1)})`, dies: 'descZwHeldHidden' },
  // controls not junk (TAB, CR and LF are not in the shared hidden list): a value split by a TAB shows as words
  { name: 'junkNoControls', from: CONTROL_PUSH, to: 'if (false) out.push(0);', dies: 'nameTabHidden' },
  // only the longest junk token tried: a lone ESC (whose next character a terminal sequence would eat) leaves the value
  { name: 'lastJunkOnly', from: EACH_JUNK, to: 'for (const k of junkAt(t, p, term).slice(-1))', dies: 'descLoneEscHidden' },
  // an ESC with its introducer not junk: `\x1b[` before digits leaves the value
  { name: 'junkNoIntro', from: INTRO_PUSH, to: 'if (false) out.push(0);', dies: 'errorCsiDigitsHidden' },
  // no marks
  { name: 'viewNoMarks', from: VIEW, to: 'const view = (t) => keepTerminal ? t : md.stripTerminal(t);', dies: 'descMarked' },
  // terminal sequences dropped from names too
  { name: 'nameStripsTerminal', from: NAME, to: 'shownText(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget)', dies: 'nameEscMarked' },
  // a mark split by the cut kept
  { name: 'halfMarkKept', from: "(0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX).replace(TRUNCATED_END, '')", to: '(0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX)', dies: 'cutWholeMark' },
  // the same in the name and error cut
  { name: 'halfMarkKeptError', from: "return (0, redact_1.cut)(out, max).replace(TRUNCATED_END, '');", to: 'return (0, redact_1.cut)(out, max);', dies: 'errorWholeMark' },
  // the held values not hidden in the error (no held source is set here, so `failText` hides none)
  { name: 'errorHeldSkipped', from: ERR_MD, to: "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), [], mcpmask_1.MCP_ERROR_MAX_CHARS, exports.MCP_ERROR_READ, (0, exports.newSplitBudget)())", dies: 'errorHeldHidden' },
  // the error not marked
  { name: 'errorNoMarks', from: ERR_MD, to: "shownText({ ...(0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), markHidden: (t) => String(t) }, (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, mcpmask_1.MCP_ERROR_MAX_CHARS, exports.MCP_ERROR_READ, (0, exports.newSplitBudget)())", dies: 'errorMarked' },
  // the error not cut
  { name: 'errorUncut', from: ERR_MD, to: "shownText((0, convsearch_1.rendererScript)('mdplain.js', d.baseDir), (0, ipcerror_1.failText)(err, 'mcp tools'), secrets, 1e9, exports.MCP_ERROR_READ, (0, exports.newSplitBudget)())", dies: 'errorCut' },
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
  assert.strictEqual(killed, 31);
  assert.strictEqual(killed, mutants.length);
  assert.strictEqual(checks.length, 31);
  fs.rmSync(BARE_TREE, { recursive: true, force: true });
  console.log(`test-mcptools-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
}

main().catch((e) => { console.error(e); process.exit(1); });
