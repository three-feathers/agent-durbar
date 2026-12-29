/**
 * Spec 120 T560 slice 4 (FR-441, FR-449): an MCP server's tool list (`agents:mcpTools`, `mcpToolsOp`, `src/main/mcptoolsop.ts`, spec 069
 * FR-032) shows each tool's name and the first line of its description as the server sent them, with only the session's held values as
 * `••••••` (before the cut); the error is `failText`'s text with the held values hidden, cut at 300. No mask of `redact.ts` is called (T560 slice 5: `shownText` and the split check live in `mcpshown.ts`, the other MCP sinks use them too).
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
import { createHash, randomBytes } from 'crypto';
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
/** Ruben's review of PR 2415: a held value with a soft hyphen inside (a hidden character a title does not delete) */
const HELD_SOFT = 'sftAbc' + '\u00ad' + hex(5);
/** a held header value with a blank */
const BEARER_TOK = 'tk' + hex(9);
const HELD_BEARER = 'Bearer ' + BEARER_TOK;
/** a short held value (7 characters) */
const HELD_SHORT = 'q' + hex(3);
/** a held value with characters a URL-encoded echo changes */
const HELD_URLISH = 'pw/' + hex(5) + '+=';
/** a held path in a home folder (failText's maskHomePaths rewrites it) */
const HELD_PATH = '/' + 'home' + '/' + 'bob' + hex(2) + '/' + 'tok' + hex(7);
/** review of PR 2419 (Paco 1): a held `Bearer <token>` whose token has a character a URL echo encodes (`/`) */
const SLASH_TOK = 'tk/' + hex(8);
const HELD_BEARER_SLASH = 'Bearer ' + SLASH_TOK;
/** round 3 (Ruben's repro): a held value of words */
const HELD_PHRASE = 'alpha9 bravo7 charlie5';
const SECRETS = [HELD, HELD_WORDS, HELD_DIGITS, HELD_CTRL, HELD_SOFT, HELD_BEARER, HELD_SHORT, HELD_URLISH, HELD_PATH, HELD_BEARER_SLASH, HELD_PHRASE];
/** 20 held values that start with a run of `a` (Paco's cost probe): a text of `a`s and TABs makes every start a long search */
const MANY = Array.from({ length: 20 }, (_x, i) => 'a'.repeat(30) + 'b' + i);
/** a text that costs the split search about 500,000 steps with MANY */
const COSTLY = 'a\t'.repeat(200);
/** escape sequences the window drops: 4,080 characters before a value, so a value near the read's end is still in the shown 200 */
const PAD = '\x1b[0m'.repeat(1020);
/** Ruben's review of PR 2415 (FR-441): ordinary multi-line prose, about 4,000 characters, and 20 held values that start with common letters */
const PROSE_WORDS = 'the tool reads files and lists issues for a repository with care each line ends here'.split(' ');
const prose = (seed: number): string => { let o = ''; let x = seed; while (o.length < 4000) { x = (x * 1103515245 + 12345) & 0x7fffffff; o += PROSE_WORDS[x % PROSE_WORDS.length] + ((x >> 8) % 12 === 0 ? '.\n' : (x >> 8) % 12 === 1 ? '\n' : ' '); } return o; };
/** the same on every run (a digest, not a random value): the step counts of the prose checks depend on their first characters */
const LETTERS = Array.from({ length: 20 }, (_x, i) => 'etaoinsrhl'[i % 10] + createHash('sha256').update('letters-' + i).digest('hex').slice(0, 22));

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
const MASKS: [Record<string, unknown>, string][] = [
  ...['redact', 'maskHomePaths', 'maskSecretUrl', 'maskNoteText', 'maskSecretCommand'].map((k) => [REDACT, k] as [Record<string, unknown>, string]),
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
  // Paco's review of PR 2415 (cost): ONE step budget for the whole list, counted (never timed): 100 descriptions that each need about 500,000 steps spend at most the one budget
  ['callBudgetShared', async (op) => {
    op.splitWork.steps = 0;
    await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: COSTLY })), undefined, BASE, MANY);
    assert.ok(op.splitWork.steps <= SPLIT_STEPS_MAX + 1000, `callBudgetShared: ${op.splitWork.steps} steps`);
  }],
  // a spent budget hides every later text with a control or hidden character whole (fail closed); a plain text after it is still shown
  ['budgetOutHidden', async (op) => {
    const r = await list(op, [...Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: COSTLY })), { name: 'u', description: 'ok\tgo' }, { name: 'p', description: 'plain words' }], undefined, BASE, MANY);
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
  // Ruben's review of PR 2415 (FR-449), 2: a held `Bearer <token>` with a TAB for its blank and its token split by a TAB, or two spaces and a zero-width space: hidden
  ['bearerBlankHidden', async (op) => {
    const got = [await one(op, { name: 'a', description: 'Authorization:\tBearer\t' + BEARER_TOK.slice(0, 5) + '\t' + BEARER_TOK.slice(5) }), await one(op, { name: 'b', description: 'use Bearer  ' + BEARER_TOK.slice(0, 6) + '\u200b' + BEARER_TOK.slice(6) + ' now' })].map((t) => t.description);
    assert.deepStrictEqual(got, [HELD_MARK, HELD_MARK], 'bearerBlankHidden');
  }],
  // 7: a value split by a blank other than the ordinary space (NBSP, U+3000) or by a combining mark: hidden
  ['oddBlankHidden', async (op) => {
    const got = await Promise.all(['\u00a0', '\u3000', '\u0301'].map((c) => one(op, { name: 'o', description: 'use ' + HELD.slice(0, 6) + c + HELD.slice(6) + ' now' })));
    assert.deepStrictEqual(got.map((t) => t.description), [HELD_MARK, HELD_MARK, HELD_MARK], 'oddBlankHidden');
  }],
  // 3: an echo form (URL-encoded) split by a zero-width space: hidden
  ['echoSplitHidden', async (op) => {
    const u = encodeURIComponent(HELD_URLISH);
    assert.strictEqual((await one(op, { name: 'e', description: 'GET /x?p=' + u.slice(0, 7) + '\u200b' + u.slice(7) })).description, HELD_MARK, 'echoSplitHidden');
  }],
  // 4: a read that ends in half a surrogate pair is cut one character before it: a value split by a zero-width space and running into an astral hidden character is hidden
  ['descCutSurrogateHidden', async (op) => {
    const head = PAD + 'ab' + HELD.slice(0, 5) + '\u200b' + HELD.slice(5, 5 + (MCP_DESC_READ - 1 - PAD.length - 2 - 5 - 1));
    assert.strictEqual(head.length, MCP_DESC_READ - 1, 'descCutSurrogateHidden: fixture');
    assert.strictEqual((await one(op, { name: 's', description: head + '\u{E0001}' + HELD.slice(head.length - PAD.length - 3) + ' tail' })).description, HELD_MARK, 'descCutSurrogateHidden');
  }],
  // 4: an unfinished C1 sequence at the read's end (`\x9d` with no end, `\x9b` with only parameters) is junk up to the end
  ['descCutOpenC1Hidden', async (op) => {
    // the third: the cut right after the ESC of the sequence's `ESC \\` terminator (Ruben's review of PR 2419)
    const got = await Promise.all(['\x9d' + 'q'.repeat(200), '\x9b' + '1'.repeat(200), '\x9d0;t' + 'q'.repeat(76) + '\x1b\\' + HELD.slice(12)].map((tail) => one(op, { name: 'c', description: PAD.slice(0, 4000) + 'ab' + HELD.slice(0, 5) + '\u200b' + HELD.slice(5, 12) + tail })));
    assert.strictEqual((PAD.slice(0, 4000) + 'ab' + HELD.slice(0, 5) + '\u200b' + HELD.slice(5, 12) + '\x9d0;t' + 'q'.repeat(76)).length, MCP_DESC_READ - 1, 'descCutOpenC1Hidden: fixture');
    assert.deepStrictEqual(got.map((t) => t.description), [HELD_MARK, HELD_MARK, HELD_MARK], 'descCutOpenC1Hidden');
  }],
  // Ruben's review: a short held value (7 characters) split by a zero-width space: hidden
  ['shortSplitHidden', async (op) => assert.strictEqual((await one(op, { name: 'p', description: 'pin ' + HELD_SHORT.slice(0, 3) + '\u200b' + HELD_SHORT.slice(3) })).description, HELD_MARK, 'shortSplitHidden')],
  // a held value's own hidden character (a soft hyphen) is not needed: the value without it, split by a zero-width space, is hidden
  ['ctrlWordHidden', async (op) => assert.strictEqual((await one(op, { name: 'w', description: 'key ' + HELD_SOFT.slice(0, 4) + '\u200b' + HELD_SOFT.slice(4, 6) + HELD_SOFT.slice(7) })).description, HELD_MARK, 'ctrlWordHidden')],
  // a never-secret word (`null`) held: split by a zero-width space it is shown, marked
  ['neverSecretShown', async (op) => {
    const r = await list(op, [{ name: 'n', description: 'returns nu\u200bll' }], undefined, BASE, ['null', ...SECRETS]);
    assert.strictEqual(r.tools?.[0].description, 'returns nu⟦U+200B⟧ll', 'neverSecretShown');
  }],
  // a text that looks cut (200+ characters as sent) whose shown form is short: a value's start at its end, split by a terminal sequence, hides the text whole (issue #2443)
  ['descCutRawHidden', async (op) => assert.strictEqual((await one(op, { name: 'cr', description: '\x1b[0m'.repeat(50) + 'x ' + HELD.slice(0, 3) + '\x1b[0m' + HELD.slice(3, 9) })).description, HELD_MARK, 'descCutRawHidden')],
  // a description is read from its first non-blank character: 5,000 line ends before it do not use up the read
  ['descLeadingBlankSkipped', async (op) => assert.strictEqual((await one(op, { name: 'lb', description: '\n'.repeat(5000) + 'Real text' })).description, 'Real text', 'descLeadingBlankSkipped')],
  // a name is read for MCP_NAME_READ characters (a value past the shown 128 is still read)
  ['nameReadBound', async (op) => {
    op.splitWork.read = 0;
    await list(op, [{ name: 'n'.repeat(2048) }]);
    assert.strictEqual(op.splitWork.read, MCP_NAME_READ, `nameReadBound: ${op.splitWork.read} characters`);
  }],
  // 5 (FR-441): an ordinary list (100 tools of 4,000 characters of multi-line prose, 20 held values that start with common letters) keeps every description, for little work
  ['ordinaryListShown', async (op) => {
    op.splitWork.steps = 0;
    const r = await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: prose(i + 1) })), undefined, BASE, LETTERS);
    const hidden = (r.tools ?? []).filter((t) => t.description === HELD_MARK).length;
    assert.ok(hidden === 0 && op.splitWork.steps <= 150_000, `ordinaryListShown: ${hidden} hidden, ${op.splitWork.steps} steps`);
  }],
  // 5: the forms are built once per call, not for each text
  ['formsOncePerCall', async (op) => {
    op.splitWork.forms = 0;
    await list(op, Array.from({ length: 50 }, (_x, i) => ({ name: 't' + i, description: 'd\t' + i })));
    assert.strictEqual(op.splitWork.forms, 1, `formsOncePerCall: ${op.splitWork.forms} builds`);
  }],
  // 1: the junk tokens of each place are read once per text (a table), however many searches pass it
  ['junkReadOnce', async (op) => {
    op.splitWork.junk = 0;
    await list(op, [{ name: 'j', description: COSTLY }], undefined, BASE, MANY);
    assert.ok(op.splitWork.junk <= COSTLY.length + 1 + 'j'.length + 1, `junkReadOnce: ${op.splitWork.junk} reads`);
  }],
  // 8: an unclosed `⟦` in a server's text is the server's: the text after it stays
  ['serverBracketKept', async (op) => {
    const d = (await one(op, { name: 'br', description: '⟦note without end ' + 'word '.repeat(60) })).description ?? '';
    assert.ok(d.startsWith('⟦note without end word word') && d.endsWith(' [truncated]'), `serverBracketKept: ${d.slice(0, 40)}`);
  }],
  // 6: a held home-folder path split by a TAB in the error: hidden whole (checked before failText's home-path mask)
  ['errorPathSplitHidden', async (op) => assert.strictEqual((await list(op, [], 'cannot read ' + HELD_PATH.slice(0, 16) + '\t' + HELD_PATH.slice(16))).error, HELD_MARK, 'errorPathSplitHidden')],
  // 6: the same path whole in the error: `••••••`, the rest as sent (hidden before failText's mask)
  ['errorPathExactHidden', async (op) => assert.strictEqual((await list(op, [], 'cannot read ' + HELD_PATH + ' now')).error, 'cannot read ' + HELD_MARK + ' now', 'errorPathExactHidden')],
  // review of PR 2419 (Paco 1): a held `Bearer <token>` with its blank encoded (`+`, `%09`, `%20%20`, `%C2%A0`, a JSON `\t` or `\u0009` as text): hidden
  ['encBlankHidden', async (op) => {
    const got = await Promise.all(['+', '%09', '%20%20', '%C2%A0', '\\t', '\\u0009', '\\\\t', '%E3%80%80', '\\u3000', '%E2%80%83', '\\u00a0'].map((b) => one(op, { name: 'eb', description: 'auth=Bearer' + b + SLASH_TOK + '&x=1' })));
    assert.deepStrictEqual(got.map((t) => t.description), Array(11).fill(HELD_MARK), 'encBlankHidden');
  }],
  // the same in a URL-encoded echo, whose other characters are encoded too (`/` as `%2F`): the URL form's blank is a blank
  ['encFormBlankHidden', async (op) => assert.strictEqual((await one(op, { name: 'ef', description: 'q=Bearer%09' + encodeURIComponent(SLASH_TOK) })).description, HELD_MARK, 'encFormBlankHidden')],
  // Paco 2: a split of an ordinary space with junk next to it (before or after): hidden
  ['spaceJunkHidden', async (op) => {
    const got = await Promise.all([' \u200b', '\t ', ' \x1b[0m', ' \u00a0', '  \u200b'].map((c) => one(op, { name: 'sj', description: 'use ' + HELD.slice(0, 9) + c + HELD.slice(9) + ' now' })));
    assert.deepStrictEqual(got.map((t) => t.description), Array(5).fill(HELD_MARK), 'spaceJunkHidden');
  }],
  // the gap as stated: where a value is split by ordinary spaces only (here after a zero-width split elsewhere in it), it is shown as sent (marked)
  ['spaceOnlyShown', async (op) => assert.strictEqual((await one(op, { name: 'so', description: 'use ' + HELD.slice(0, 5) + '\u200b' + HELD.slice(5, 9) + '  ' + HELD.slice(9) })).description, 'use ' + HELD.slice(0, 5) + '⟦U+200B⟧' + HELD.slice(5, 9) + '  ' + HELD.slice(9), 'spaceOnlyShown')],
  // Ruben's review of PR 2419: a held value with a soft hyphen sent without it, a TAB elsewhere: hidden (the whole-word check)
  ['wholeWordHidden', async (op) => assert.strictEqual((await one(op, { name: 'ww', description: 'key ' + HELD_SOFT.replace('\u00ad', '') + ' and\tmore' })).description, HELD_MARK, 'wholeWordHidden')],
  // Ruben 4: a text hidden whole gets no shown form (marks, last hide): 100 costly descriptions after a spent budget make no views, only the 100 names and the first few
  ['hiddenNoView', async (op) => {
    op.splitWork.views = 0;
    await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: COSTLY })), undefined, BASE, MANY);
    assert.ok(op.splitWork.views <= 100 + 5, `hiddenNoView: ${op.splitWork.views} views`);
  }],
  // round 3 (Ruben): a cut read that ends right before a blank of a held value of words, with a zero-width character in its first word: hidden
  ['blankCutOpenHidden', async (op) => {
    const d = PAD + 'xy' + 'alph' + '\u200b' + 'a9 bravo7';
    assert.strictEqual(d.length, MCP_DESC_READ, 'blankCutOpenHidden: fixture');
    assert.strictEqual((await one(op, { name: 'bk', description: d + ' charlie5 and more' })).description, HELD_MARK, 'blankCutOpenHidden');
  }],
  // Paco's round-3 verdict (FR-441): ordinary prose joined by encoded blanks (`+`, `%20`, a JSON `\t`), with 20 held values, keeps every description, for little work
  ['encodedProseShown', async (op) => {
    op.splitWork.steps = 0;
    const seps = ['+', '%20', '\\t', ' '];
    const r = await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: prose(i + 1).split(' ').map((w, k) => w + seps[(k + i) % seps.length]).join('') })), undefined, BASE, LETTERS);
    const hidden = (r.tools ?? []).filter((t) => t.description === HELD_MARK).length;
    assert.ok(hidden === 0 && op.splitWork.steps <= 150_000, `encodedProseShown: ${hidden} hidden, ${op.splitWork.steps} steps`);
  }],  // Paco's round-4 verdict (FR-441): indented multi-line prose (an indent after a line end, a space before one) with 20 held values keeps every description, for little work
  ['indentedProseShown', async (op) => {
    op.splitWork.steps = 0;
    const seps = ['\n  ', ' \n', '\r\n    ', ' \n  ', ' '];
    const r = await list(op, Array.from({ length: 100 }, (_x, i) => ({ name: 't' + i, description: prose(i + 1).split(/\s+/).map((w, k) => w + seps[(k + i) % seps.length]).join('') })), undefined, BASE, LETTERS);
    const hidden = (r.tools ?? []).filter((t) => t.description === HELD_MARK).length;
    assert.ok(hidden === 0 && op.splitWork.steps <= 80_000, `indentedProseShown: ${hidden} hidden, ${op.splitWork.steps} steps`);
  }],
  // the same rule keeps a split by line ends next to other junk hidden, with spaces anywhere in the run (and a bare line end)
  ['lineJunkHidden', async (op) => {
    const got = await Promise.all(['\n  \u200b', '  \n\u200b', '\u200b\n  ', ' \n \x1b[0m', '\r\n\t', '\n', '\r\n'].map((c) => one(op, { name: 'lj', description: 'use ' + HELD.slice(0, 1) + c + HELD.slice(1) + ' now' })));
    assert.deepStrictEqual(got.map((t) => t.description), Array(7).fill(HELD_MARK), 'lineJunkHidden');
  }],
  // the gap as stated: a value split by junk elsewhere and by spaces next to a line end only (an indent, a trailing space) is shown as sent (marked)
  ['indentAfterSplitShown', async (op) => {
    const got = await Promise.all(['\n  ', ' \n'].map((c) => one(op, { name: 'ia', description: 'use ' + HELD.slice(0, 1) + '\u200b' + HELD.slice(1, 5) + c + HELD.slice(5) })));
    assert.ok(got.every((t) => t.description !== HELD_MARK), 'indentAfterSplitShown');
  }],
  // Ruben's round-4 delta: a cut read (MCP_ERROR_READ = MCP_DESC_READ) that ends inside an encoded blank (`%2`, a backslash, `\u00`) of a held value of words: hidden
  ['encCutHidden', async (op) => {
    // in the error text, read up to MCP_ERROR_READ (the same read as a description's)
    const got = await Promise.all(['use alpha9+bravo7%2', 'use alpha9%20bravo7\\', 'use alpha9\\u00'].map((s) => list(op, [], 'w'.repeat(MCP_DESC_READ - s.length - 1) + ' ' + s + '0charlie5 and more')));
    assert.deepStrictEqual(got.map((r) => r.error), Array(3).fill(HELD_MARK), 'encCutHidden');
  }],
  // Ruben's round-4 delta: the encoded-blank gate starts from the text's start every time (a match in the text before must not skip the next one)
  ['encGateReset', async (op) => {
    // the texts in their order: the first description has a late encoded blank and a held value (found at once, the gate's position left there), the first name junk
    // and a held value (the gate's encoded-blank test not run), then a short held value split by encoded blanks
    const soft = HELD_SOFT.replace('\u00ad', ''); // found by the whole-word check (wholeWordHidden), not by the exact hide
    const r = await list(op, [{ name: soft + '\u200b', description: 'x'.repeat(60) + '%20 ' + soft }, { name: 'n2', description: 'alpha9+bravo7%20charlie5' }]);
    assert.strictEqual(r.tools?.[1]?.description, HELD_MARK, 'encGateReset');
  }],  // Paco's round-5 verdict: at a line end the skip keeps a value whose next character is its blank (a run of line ends, no spaces, then a split): hidden
  ['lineRunBlankHidden', async (op) => {
    const r = await list(op, [{ name: 'lb', description: 'use abcdQ7\n\nef\u200bgh9Zx2' }], undefined, BASE, ['abcdQ7 efgh9Zx2']);
    assert.strictEqual(r.tools?.[0]?.description, HELD_MARK, 'lineRunBlankHidden');
  }],  // Ruben's round-5 delta: a value skipped at a line end costs a step (counted work): two hostile descriptions of `aa\nX` with 20 held values spend the call's budget
  ['lineSkipCharged', async (op) => {
    op.splitWork.steps = 0;
    const r = await list(op, Array.from({ length: 2 }, (_x, i) => ({ name: 'h' + i, description: 'aa\nX'.repeat(1024) })), undefined, BASE, MANY);
    assert.ok(op.splitWork.steps > SPLIT_STEPS_MAX && r.tools?.[1]?.description === HELD_MARK, `lineSkipCharged: ${op.splitWork.steps} steps`);
  }],
  // Ruben's round-5 delta: an unfinished encoded blank of up to 8 characters is found (`%E2%80%8`)
  ['encTailLong', async (op) => assert.deepStrictEqual(['x%e2%80%8', 'x%e3%80%8', 'x\\\\u300'].map((t) => op.encTail(t)), [8, 8, 6], 'encTailLong')],
  // Ruben's round-5 delta: in any case (`%C2%A`, `\\u00A`)
  ['encTailCase', async (op) => assert.deepStrictEqual(['x%C2%A', 'x\\u00A', 'x%E'].map((t) => op.encTail(t)), [5, 5, 2], 'encTailCase')],
  // issue #2443: a held value that holds a shorter held one, split: name, description and the tool list's own error
  ['descOverlapHidden', async (op) => {
    for (const junk of ['\x1b', '\u200b']) {
      const t = `use Bearer ${BEARER_TOK}${junk},${HELD_SHORT} tail`, v = [HELD_BEARER, `${HELD_BEARER},${HELD_SHORT}`, BEARER_TOK];
      const r = await list(op, [{ name: t, description: t }], undefined, BASE, v);
      assert.ok(r.ok && !JSON.stringify(r).includes(HELD_SHORT), 'descOverlapHidden');
      const e = await list(op, [], t, BASE, v);
      assert.ok(!JSON.stringify(e).includes(HELD_SHORT), 'descOverlapHidden error');
    }
  }],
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
const SHOWN = path.join(__dirname, '..', 'src', 'main', 'mcpshown.js');
const DESC = '(0, mcpshown_1.shownText)(md, t.description.slice(Math.max(0, t.description.search(/\\S/))), secrets, Infinity, exports.MCP_DESC_READ, budget)';
const NAME = '(0, mcpshown_1.shownText)(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)';
const ERR_MD = "(0, mcpshown_1.shownText)(md, (0, ipcerror_1.failTextWith)(err, 'mcp tools', () => secrets, ipcerror_1.IPC_FAILED, d.baseDir), secrets, mcpshown_1.MCP_ERROR_MAX_CHARS, mcpshown_1.MCP_ERROR_READ, budget)";
const ERR_TEXT = "(0, ipcerror_1.failTextWith)(err, 'mcp tools', () => secrets, ipcerror_1.IPC_FAILED, d.baseDir)";
const MAP = 'const tools = all.slice(0, exports.MCP_TOOLS_MAX).map((t, i) => {';
const LAST = 'const out = (0, heldvalues_1.hideForms)(view(asSent), last, { cut: cutRaw });';
const CHECK = 'if (splitAt(md, asSent, forms.split, forms.asSent, budget, end))';
const ODD_PUSH = 'if (o)\n        out.push(o[0].length);';
const WORDS_FILTER = ".filter((w) => w.length >= 4 && !heldvalues_1.NEVER_SECRET.test(w))";
const CONTROL_PUSH = 'if (CONTROL_ONE.test(t))\n        out.push(1);';
const HIDDEN_PUSH = 'if (h)\n        out.push(h[0].length);';
const INTRO_PUSH = 'if (INTRO_ONE.test(t))\n        out.push(2);';
const TERM_PUSH = 'if (m && m[0].length)\n        out.push(m[0].length);';
const EACH_JUNK = 'for (const k of tokensAt(p))';
const VIEW = 'const view = (t) => md.markHidden(keepTerminal ? t : md.stripTerminal(t));';
const FALLBACK = "error.trim() ? error : 'Could not list the tools.'";
const RD = 'require("../shared/redact")';
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  // only the URL mask back on the description
  { name: 'descUrlBack', from: DESC, to: `(0, mcpshown_1.shownText)(md, ${RD}.maskSecretUrl(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descUrlKept' },
  // the shared token and env mask (`redact`) back on the description
  { name: 'descRedactBack', from: DESC, to: `(0, mcpshown_1.shownText)(md, ${RD}.redact(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descTokenKept' },
  // the old mask back on the name
  { name: 'nameMaskBack', from: NAME, to: `(0, mcpshown_1.shownText)(md, ${RD}.redact(String(t.name)), secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)`, dies: 'nameTokenKept' },
  // only the home-path mask back on the description
  { name: 'descHomeBack', from: DESC, to: `(0, mcpshown_1.shownText)(md, ${RD}.maskHomePaths(t.description.slice(Math.max(0, t.description.search(/\\S/)))), secrets, Infinity, exports.MCP_DESC_READ, budget)`, dies: 'descHomeKept' },
  // the held values not hidden in the description
  { name: 'descHeldSkipped', from: DESC, to: '(0, mcpshown_1.shownText)(md, t.description.slice(Math.max(0, t.description.search(/\\S/))), [], Infinity, exports.MCP_DESC_READ, budget)', dies: 'descHeldHidden' },
  // the held values not hidden in the name
  { name: 'nameHeldSkipped', from: NAME, to: '(0, mcpshown_1.shownText)(md, String(t.name), [], exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget, true)', dies: 'nameHeldHidden' },
  // the cut before the hide
  { name: 'descCutFirst', from: DESC, to: '(0, mcpshown_1.shownText)(md, (0, redact_1.cut)(t.description, exports.MCP_TOOL_DESC_MAX), secrets, Infinity, exports.MCP_DESC_READ, budget)', dies: 'heldBeforeCut' },
  // the first line taken before the hide (the first version): a value across a line break leaves its head
  { name: 'firstLineFirst', from: DESC, to: "(0, mcpshown_1.shownText)(md, String(t.description.split(/\\r?\\n/).find((l) => l.trim()) ?? ''), secrets, Infinity, exports.MCP_DESC_READ, budget)", dies: 'descFirstLineSplitHidden' },
  // no hide over the shown form (the check after it then hides the whole text)
  { name: 'lastHideDropped', from: LAST, to: 'const out = view(asSent);', dies: 'descShownFormHidden' },
  // the check only for names
  // no work bound on the split search
  { name: 'splitUnbounded', from: 'budget.left -= k; return budget.left < 0;', to: 'budget.left -= k; return false;', dies: 'splitBudgetClosed' },
  // one budget per text again (the first version): a list of many such texts does many budgets of work
  { name: 'perTextBudget', from: CHECK, to: 'if (splitAt(md, asSent, forms.split, forms.asSent, (0, exports.newSplitBudget)(), end))', dies: 'callBudgetShared' },
  // a spent budget shows the text instead of hiding it
  { name: 'budgetOutShown', from: 'if (budget.left <= 0)\n        return true;', to: 'if (budget.left <= 0)\n        return false;', dies: 'budgetOutHidden' },
  // the whole 64 KiB read again
  { name: 'descReadFull', from: 'exports.MCP_DESC_READ = 4096;', to: 'exports.MCP_DESC_READ = 65536;', dies: 'readBounded' },
  // a cut read not treated as cut: a value's start before the cut, in junk, shows
  { name: 'cutEndIgnored', from: CHECK, to: 'if (splitAt(md, asSent, forms.split, forms.asSent, budget, false))', dies: 'descCutSplitHidden' },
  // a whole terminal sequence not junk: a value split by `\x1b[0m` in a name (kept as marks there) shows in pieces
  { name: 'junkNoTerminal', from: TERM_PUSH, to: 'if (false) out.push(0);', dies: 'nameEscHeldHidden' },
  // hidden characters not junk: a value split by a zero-width space
  { name: 'junkNoHidden', from: HIDDEN_PUSH, to: 'if (false) out.push(0);', dies: 'nameZwHeldHidden' },
  { name: 'checkNamesOnly', from: CHECK, to: `if (keepTerminal && ${CHECK.slice(4, -1)})`, dies: 'descZwHeldHidden' },
  // controls not junk (TAB, CR and LF are not in the shared hidden list): a value split by a TAB shows as words
  { name: 'junkNoControls', from: CONTROL_PUSH, to: 'if (false) out.push(0);', dies: 'nameTabHidden' },
  // only the longest junk token tried: a lone ESC (whose next character a terminal sequence would eat) leaves the value
  { name: 'lastJunkOnly', from: EACH_JUNK, to: 'for (const k of tokensAt(p).slice(-1))', dies: 'descLoneEscHidden' },
  // an ESC with its introducer not junk: `\x1b[` before digits leaves the value
  { name: 'junkNoIntro', from: INTRO_PUSH, to: 'if (false) out.push(0);', dies: 'errorCsiDigitsHidden' },
  // no marks
  { name: 'viewNoMarks', from: VIEW, to: 'const view = (t) => keepTerminal ? t : md.stripTerminal(t);', dies: 'descMarked' },
  // terminal sequences dropped from names too
  { name: 'nameStripsTerminal', from: NAME, to: '(0, mcpshown_1.shownText)(md, String(t.name), secrets, exports.MCP_TOOL_NAME_MAX, exports.MCP_NAME_READ, budget)', dies: 'nameEscMarked' },
  // a mark split by the cut kept
  { name: 'halfMarkKept', from: "(0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX).replace(mcpshown_1.TRUNCATED_END, '')", to: '(0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX)', dies: 'cutWholeMark' },
  // the same in the name and error cut
  { name: 'halfMarkKeptError', from: "return (0, redact_1.cut)(out, max).replace(exports.TRUNCATED_END, '');", to: 'return (0, redact_1.cut)(out, max);', dies: 'errorWholeMark' },
  // the held values not hidden in the error (no held source is set here, so `failText` hides none)
  { name: 'errorHeldSkipped', from: ERR_MD, to: "(0, mcpshown_1.shownText)(md, (0, ipcerror_1.failTextWith)(err, 'mcp tools', () => []), [], mcpshown_1.MCP_ERROR_MAX_CHARS, mcpshown_1.MCP_ERROR_READ, budget)", dies: 'errorHeldHidden' },
  // the error not marked
  { name: 'errorNoMarks', from: ERR_MD, to: "(0, mcpshown_1.shownText)({ ...md, markHidden: (t) => String(t) }, (0, ipcerror_1.failTextWith)(err, 'mcp tools', () => secrets, ipcerror_1.IPC_FAILED, d.baseDir), secrets, mcpshown_1.MCP_ERROR_MAX_CHARS, mcpshown_1.MCP_ERROR_READ, budget)", dies: 'errorMarked' },
  // the error not cut
  { name: 'errorUncut', from: ERR_MD, to: "(0, mcpshown_1.shownText)(md, (0, ipcerror_1.failTextWith)(err, 'mcp tools', () => secrets, ipcerror_1.IPC_FAILED, d.baseDir), secrets, 1e9, mcpshown_1.MCP_ERROR_READ, budget)", dies: 'errorCut' },
  // the first version's fallback: only for no text at all (`??`)
  { name: 'errorFallbackNullish', from: FALLBACK, to: "error ?? 'Could not list the tools.'", dies: 'errorEmptyFallback' },
  // the fallback for an empty text but not a blank one (`||`)
  { name: 'errorFallbackNoTrim', from: FALLBACK, to: "error || 'Could not list the tools.'", dies: 'errorBlankFallback' },
  // Ruben's review of PR 2415: a blank of a value read as the exact character
  { name: 'blankExact', from: "if (w[j] === ' ') {", to: 'if (false) {', dies: 'bearerBlankHidden' },
  // other blanks and combining marks not junk
  { name: 'junkNoOdd', from: ODD_PUSH, to: 'if (false) out.push(0);', dies: 'oddBlankHidden' },
  // the split words from the raw values only (no echo forms)
  { name: 'wordsRawOnly', from: '.flatMap(heldvalues_1.echoForms)', to: '.flatMap((v) => [v])', dies: 'echoSplitHidden' },
  // half a surrogate pair kept at the read's end
  { name: 'halfPairRead', from: 'if (raw.length < text.length && /[\\ud800-\\udbff]$/.test(raw))', to: 'if (false)', dies: 'descCutSurrogateHidden' },
  // an unfinished C1 sequence at a cut end not junk
  { name: 'noOpenTail', from: "if (cutEnd && ((t[p] === '\\x9d' && p > lastStop) || (t[p] === '\\x9b' && p + 1 >= params)))", to: 'if (false)', dies: 'descCutOpenC1Hidden' },
  // Ruben's mutants: split words of 12+ characters only
  { name: 'wordsMin12', from: WORDS_FILTER, to: '.filter((w) => w.length >= 12 && !heldvalues_1.NEVER_SECRET.test(w))', dies: 'shortSplitHidden' },
  // a value's own hidden characters kept in its split word
  { name: 'wordsKeepHidden', from: ".replace(new RegExp(HIDDEN_ANY.source, 'gu'), '')", to: ".replace(new RegExp(HIDDEN_ANY.source, 'gu'), (c) => c)", dies: 'ctrlWordHidden' },
  // the never-secret filter dropped
  { name: 'wordsNeverSecret', from: WORDS_FILTER, to: '.filter((w) => w.length >= 4)', dies: 'neverSecretShown' },
  // a text that looks cut not treated as cut in the last hide
  { name: 'cutRawFalse', from: 'const cutRaw = cutTail || (!whole && (0, heldvalues_1.looksCut)(raw));', to: 'const cutRaw = false;', dies: 'descCutRawHidden' },
  // no leading-blank skip
  { name: 'noLeadingSkip', from: DESC, to: '(0, mcpshown_1.shownText)(md, t.description, secrets, Infinity, exports.MCP_DESC_READ, budget)', dies: 'descLeadingBlankSkipped' },
  // the name read as short as it is shown
  { name: 'nameRead128', from: 'exports.MCP_NAME_READ = 1024;', to: 'exports.MCP_NAME_READ = 128;', dies: 'nameReadBound' },
  // an ordinary space tried as junk (every word boundary a start)
  { name: 'spaceAnchorsAll', from: 'const map = space ? sw.blankStarts : sw.starts;', to: 'const map = sw.starts;', dies: 'ordinaryListShown' },
  // the forms built for each text
  { name: 'formsPerText', from: 'if (f && f.values === values && f.md === md)\n        return f;', to: 'if (false)\n        return f;', dies: 'formsOncePerCall' },
  // the junk tokens read again at each visit
  { name: 'junkUnmemoized', from: 'if (ks)\n            return ks;', to: 'if (false)\n            return ks;', dies: 'junkReadOnce' },
  // the first version's half-mark rule: any `⟦` to the cut
  { name: 'anyBracketCut', from: 'exports.TRUNCATED_END = /⟦(?:E(?:SC?)?|L(?:F)?|C(?:R)?|T(?:AB?)?|U(?:\\+[0-9A-F]{0,6})?)?(?= \\[truncated\\]$)/;', to: 'exports.TRUNCATED_END = /⟦[^⟧]*(?= \\[truncated\\]$)/;', dies: 'serverBracketKept' },
  // the error hidden before its split check (then checked only after failText's masks)
  { name: 'errorCheckedAfter', from: ERR_TEXT, to: "(0, ipcerror_1.failTextWith)(new shownerror_1.ShownError(require('./heldvalues').hideHeld(err.message, secrets)), 'mcp tools', () => [])", dies: 'errorPathSplitHidden' },
  // the error's message given to failText as it came, with only the split check made
  { name: 'errorSourceRaw', from: ERR_TEXT, to: "((0, mcpshown_1.hideHeldText)(err.message, secrets, d.baseDir) === '••••••' ? '••••••' : (0, ipcerror_1.failTextWith)(err, 'mcp tools', () => []))", dies: 'errorPathExactHidden' },
  // review of PR 2419: an encoded blank not a blank in the text
  { name: 'encNotBlank', from: 'ENC_ONE.lastIndex = p;', to: 'ENC_ONE.lastIndex = t.length + 1;', dies: 'encBlankHidden' },
  // an encoded blank not a blank in the split words
  { name: 'encWordsRaw', from: ".replace(new RegExp(ENC_BLANK, 'g'), ' ')", to: '', dies: 'encFormBlankHidden' },
  // ordinary spaces never in a junk run
  { name: 'spaceNeverJunk', from: "if (t[p] === ' ')\n                go(p + 1, SPACE_NEXT[st]);", to: 'if (false)\n                go(p + 1, SPACE_NEXT[st]);', dies: 'spaceJunkHidden' },
  // ordinary spaces alone a junk run
  { name: 'spaceAlwaysJunk', from: 'const SPACE_NEXT = [1, 1, 2, 4, 4];', to: 'const SPACE_NEXT = [2, 2, 2, 4, 4];', dies: 'spaceOnlyShown' },
  // the whole-word check removed
  { name: 'noWholeWord', from: 'if (t.includes(w))\n            return true;', to: 'if (false)\n            return true;', dies: 'wholeWordHidden' },
  // an ESC at the read's end taken as a finished terminator
  { name: 'lastEscStops', from: "t.lastIndexOf('\\x1b', t.length - 2)", to: "t.lastIndexOf('\\x1b')", dies: 'descCutOpenC1Hidden' },
  // the cut read's end before a value's blank not counted
  { name: 'blankCutIgnored', from: "if (cutEnd && j >= 4 && states.has(t.length) && !hiddenEnd(q - k))\n                    return true; // the value runs past the cut read right before its blank (Ruben's review of PR 2419, round 3)", to: 'if (false) return true;', dies: 'blankCutOpenHidden' },
  // `%E3%80%80` (U+3000 URL-encoded) not an encoded blank
  { name: 'encNoIdeoUrl', from: '|[eE]3%80%80)', to: ')', dies: 'encBlankHidden' },
  // `\\u3000` not an encoded blank
  { name: 'encNoIdeoJson', from: '|200[0-9aA]|3000))', to: '|200[0-9aA]))', dies: 'encBlankHidden' },
  // `%E2%80%80`-`%E2%80%8A` (U+2000-U+200A URL-encoded) not encoded blanks
  { name: 'encNoSpacesUrl', from: '|[eE]2%80%8[0-9aA]', to: '', dies: 'encBlankHidden' },
  // `\\u00a0` not an encoded blank
  { name: 'encNoNbspJson', from: '0[aAdD]|[aA]0)|200', to: '0[aAdD])|200', dies: 'encBlankHidden' },
  // an encoded blank a place for every value, not only a value's blank
  { name: 'encAnchorsAll', from: 'if (tryAt(m.index, sw.blankStarts))', to: 'if (tryAt(m.index, sw.starts))', dies: 'encodedProseShown' },
  // round 4: spaces after a line end go on as junk (an indent is a split)
  { name: 'indentIsSplit', from: 'const SPACE_NEXT = [1, 1, 2, 4, 4];', to: 'const SPACE_NEXT = [1, 1, 2, 2, 2];', dies: 'indentAfterSplitShown' },
  // round 4: a line end after spaces is a split (a trailing space)
  { name: 'trailingSpaceSplit', from: 'const LINE_NEXT = [3, 4, 2, 3, 4];', to: 'const LINE_NEXT = [3, 2, 2, 3, 2];', dies: 'indentAfterSplitShown' },
  // round 4: every value tried at a line end
  { name: 'lineSkipDropped', from: "if (nu !== undefined && w[k] !== ' ' && w[k] !== nu)", to: 'if (false)', dies: 'indentedProseShown' },
  // round 5: the line-end skip drops a value whose next character is its blank
  { name: 'lineSkipNoBlank', from: "if (nu !== undefined && w[k] !== ' ' && w[k] !== nu)", to: 'if (nu !== undefined && w[k] !== nu)', dies: 'lineRunBlankHidden' },
  // round 5: a skip at a line end costs no step
  { name: 'lineSkipFree', from: "if (spend(1))\n                    return true; // a skip costs a step too", to: "if (false)\n                    return true; // a skip costs a step too", dies: 'lineSkipCharged' },
  // round 5: encTail looks at 5 characters only
  { name: 'encTailFive', from: 'Math.min(11, t.length)', to: 'Math.min(5, t.length)', dies: 'encTailLong' },
  // round 5: encTail in lower case only
  { name: 'encTailCaseSensitive', from: 'const s = t.slice(-n).toLowerCase();', to: 'const s = t.slice(-n);', dies: 'encTailCase' },
  // round 4: the line-end skip made also where junk follows the spaces and line ends
  { name: 'lineSkipIgnoresJunk', from: 'if (f < t.length && !JUNK_ANY.test(String.fromCodePoint(t.codePointAt(f))))', to: 'if (f < t.length)', dies: 'lineJunkHidden' },
  // round 4: the back-off over spaces only, not over line ends
  { name: 'backSkipSpacesOnly', from: "while (q0 > 0 && (t[q0 - 1] === ' ' || t[q0 - 1] === '\\n' || t[q0 - 1] === '\\r'))", to: "while (q0 > 0 && t[q0 - 1] === ' ')", dies: 'lineJunkHidden' },
  // line ends alone no split (state 3 not an answer)
  { name: 'lineAloneShown', from: 'return new Set([...from, ...seen[2], ...seen[3]]);', to: 'return new Set([...from, ...seen[2]]);', dies: 'descFirstLineSplitHidden' },
  // a cut inside an encoded blank not checked
  { name: 'encCutIgnored', from: 'const tail = cutRaw ? encTail(body(asSent)) : 0;', to: 'const tail = 0;', dies: 'encCutHidden' },
  // the gate's position not reset
  { name: 'encGateNoReset', from: 'ENC_ANY.lastIndex = 0;\n    if (!JUNK_ANY.test(t)', to: 'if (!JUNK_ANY.test(t)', dies: 'encGateReset' },
  // the shown form made before the split check
  { name: 'viewFirst', from: 'if (splitAt(md, asSent, forms.split, forms.asSent, budget, end))\n        return heldvalues_1.HELD_MARK;', to: 'exports.splitWork.views++;\n    (0, heldvalues_1.hideForms)(view(asSent), last, { cut: cutRaw });\n    if (splitAt(md, asSent, forms.split, forms.asSent, budget, end))\n        return heldvalues_1.HELD_MARK;', dies: 'hiddenNoView' },
  // a mask called on every name and its result dropped: no verdict changes while it works, the list fails when it throws
  { name: 'maskCalled', from: MAP, to: `${MAP} ${RD}.redact(String(t.name));`, dies: 'noMaskCalled' },
  // no fail-closed check of the shared list (the marker's own fallback list marks instead)
  { name: 'sharedUnchecked', from: "if (typeof md.hasShared === 'function' && !md.hasShared())", to: 'if (false)', dies: 'failClosedNoShared' },
];

async function main(): Promise<void> {
  // the real module: every assert passes (run once more without the catch for the message)
  for (const [, fn] of checks) await fn(realOp);

  let killed = 0;
  const text = fs.readFileSync(OP, 'utf8');
  const shownSrc = fs.readFileSync(SHOWN, 'utf8');
  for (const m of mutants) {
    // T560 slice 5: `shownText` and the split search live in `mcpshown.js`; a mutant is applied to the file that holds its anchor (a copy of the op then loads the mutant module)
    const inOp = text.split(m.from).length === 2, inShown = shownSrc.split(m.from).length === 2;
    assert.ok(inOp !== inShown, `mutant ${m.name}: its anchor must be in mcptoolsop.js or mcpshown.js exactly once (op ${inOp}, shown ${inShown})`);
    const file = OP.replace(/\.js$/, `.mutant-${process.pid}.js`);
    const shownFile = SHOWN.replace(/\.js$/, `.mutant-${process.pid}.js`);
    // the op hides an error through `ipcerror.js` (`failTextWith`), so a mutant of `mcpshown.js` is loaded by a copy of that one too
    const errFile = OP.replace(/mcptoolsop\.js$/, `ipcerror.mutant-${process.pid}.js`);
    const toMutant = (src: string): string => ['mcpshown', 'ipcerror'].reduce((t, n) => t.split(`require("./${n}")`).join(`require("./${n}.mutant-${process.pid}")`), src);
    const outOp = inOp ? text.split(m.from).join(m.to) : toMutant(text);
    assert.notStrictEqual(outOp, text, `mutant ${m.name}: did not apply`);
    if (inShown) {
      fs.writeFileSync(shownFile, shownSrc.split(m.from).join(m.to));
      fs.writeFileSync(errFile, toMutant(fs.readFileSync(path.join(path.dirname(OP), 'ipcerror.js'), 'utf8')));
    }
    fs.writeFileSync(file, outOp);
    try {
      delete require.cache[file];
      delete require.cache[shownFile];
      delete require.cache[errFile];
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const op = require(file) as Op;
      // the mutant still works on a plain list: it is killed by its fixture, not by a crash
      assert.deepStrictEqual(await list(op, [{ name: 'bash', description: 'Runs' }]), { ok: true, tools: [{ name: 'bash', description: 'Runs' }], total: 1 }, `mutant ${m.name}: runs`);
      const died = await firstFailure(op);
      assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
      killed++;
    } finally {
      fs.rmSync(file, { force: true });
      fs.rmSync(shownFile, { force: true });
      fs.rmSync(errFile, { force: true });
      delete require.cache[file];
      delete require.cache[shownFile];
      delete require.cache[errFile];
    }
  }
  assert.strictEqual(killed, 73);
  assert.strictEqual(killed, mutants.length);
  assert.strictEqual(checks.length, 66);
  fs.rmSync(BARE_TREE, { recursive: true, force: true });
  console.log(`test-mcptools-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
}

main().catch((e) => { console.error(e); process.exit(1); });
