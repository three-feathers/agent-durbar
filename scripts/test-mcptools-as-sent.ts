/**
 * Spec 120 T560 slice 4 (FR-441, FR-449): an MCP server's tool list (`agents:mcpTools`, `mcpToolsOp`, `src/main/mcptoolsop.ts`, spec 069
 * FR-032) shows each tool's name and the first line of its description as the server sent them, with only the session's held values as
 * `••••••` (before the cut); the error is `failText`'s text with the held values hidden, cut at 300. No `mcpmask.ts` mask is called.
 * `npm run test:mcptools-as-sent`. No credits, no Electron, no network.
 *
 * Each assert has a name; each MUTANT below is a text replacement on the COMPILED `main/mcptoolsop.js` (written beside it as a temporary
 * file) and must fail at its own named assert, the first one that fails; an exception, a missing anchor or a mutant that does not apply
 * fails this test. Token-like data and held values are built at run time.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import * as realOp from '../src/main/mcptoolsop';
import { HELD_MARK } from '../src/main/heldvalues';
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
async function list(op: Op, tools: Tool[], fail?: string): Promise<Awaited<ReturnType<Op['mcpToolsOp']>>> {
  const ad = {
    displayName: 'Fake',
    isLive: () => true,
    listMcpTools: async () => { if (fail !== undefined) throw new ShownError(fail); return tools; },
  };
  const agents = new Map([['a1', { id: 'a1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo]]);
  return op.mcpToolsOp({ agents, router: { forAgent: () => ad } as never, secrets: () => SECRETS }, 'a1', 'notes');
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
  // a held value in the error: `••••••`, the rest as sent
  ['errorHeldHidden', async (op) => {
    const r = await list(op, [], 'server said ' + HELD + ' is wrong');
    assert.strictEqual(r.error, 'server said ' + HELD_MARK + ' is wrong', 'errorHeldHidden');
  }],
  // the error is cut at 300 characters, as before
  ['errorCut', async (op) => {
    const r = await list(op, [], 'e '.repeat(400));
    assert.ok(typeof r.error === 'string' && r.error.endsWith(' [truncated]') && r.error.length <= 300 + ' [truncated]'.length, 'errorCut');
  }],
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
const DESC = '(0, redact_1.cut)((0, heldvalues_1.hideHeld)(first.trim(), secrets), exports.MCP_TOOL_DESC_MAX)';
const NAME = '(0, redact_1.cut)((0, heldvalues_1.hideHeld)(String(t.name), secrets), exports.MCP_TOOL_NAME_MAX)';
const ERR = "(0, redact_1.cut)((0, heldvalues_1.hideHeld)((0, ipcerror_1.failText)(err, 'mcp tools'), secrets), mcpmask_1.MCP_ERROR_MAX_CHARS)";
const MAP = 'const tools = all.slice(0, exports.MCP_TOOLS_MAX).map((t, i) => {';
const MM = 'require("./mcpmask")';
const RD = 'require("../shared/redact")';
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  // the shared token and env mask (`redact`) back on the description
  { name: 'descRedactBack', from: DESC, to: `(0, redact_1.cut)(${RD}.redact((0, heldvalues_1.hideHeld)(first.trim(), secrets)), exports.MCP_TOOL_DESC_MAX)`, dies: 'descTokenKept' },
  // the old mask back on the name
  { name: 'nameMaskBack', from: NAME, to: `(0, redact_1.cut)(${MM}.maskMcpText(String(t.name), secrets) ?? '', exports.MCP_TOOL_NAME_MAX)`, dies: 'nameTokenKept' },
  // only the home-path mask back on the description
  { name: 'descHomeBack', from: DESC, to: `(0, redact_1.cut)(${RD}.maskHomePaths((0, heldvalues_1.hideHeld)(first.trim(), secrets)), exports.MCP_TOOL_DESC_MAX)`, dies: 'descHomeKept' },
  // only the URL mask back on the description
  { name: 'descUrlBack', from: DESC, to: `(0, redact_1.cut)(${RD}.maskSecretUrl((0, heldvalues_1.hideHeld)(first.trim(), secrets)), exports.MCP_TOOL_DESC_MAX)`, dies: 'descUrlKept' },
  // the held values not hidden in the description
  { name: 'descHeldSkipped', from: DESC, to: '(0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX)', dies: 'descHeldHidden' },
  // the held values not hidden in the name
  { name: 'nameHeldSkipped', from: NAME, to: '(0, redact_1.cut)(String(t.name), exports.MCP_TOOL_NAME_MAX)', dies: 'nameHeldHidden' },
  // the cut before the hide
  { name: 'descCutFirst', from: DESC, to: '(0, heldvalues_1.hideHeld)((0, redact_1.cut)(first.trim(), exports.MCP_TOOL_DESC_MAX), secrets)', dies: 'heldBeforeCut' },
  // the held values not hidden in the error (no held source is set here, so `failText` hides none)
  { name: 'errorHeldSkipped', from: ERR, to: "(0, redact_1.cut)((0, ipcerror_1.failText)(err, 'mcp tools'), mcpmask_1.MCP_ERROR_MAX_CHARS)", dies: 'errorHeldHidden' },
  // the error not cut
  { name: 'errorUncut', from: ERR, to: "(0, heldvalues_1.hideHeld)((0, ipcerror_1.failText)(err, 'mcp tools'), secrets)", dies: 'errorCut' },
  // a mask called on every name and its result dropped: no verdict changes while it works, the list fails when it throws
  { name: 'maskCalled', from: MAP, to: `${MAP} ${MM}.maskMcpText(String(t.name));`, dies: 'noMaskCalled' },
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
  assert.strictEqual(killed, 10);
  assert.strictEqual(killed, mutants.length);
  assert.strictEqual(checks.length, 10);
  console.log(`test-mcptools-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
}

main().catch((e) => { console.error(e); process.exit(1); });
