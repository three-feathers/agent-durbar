/**
 * Spec 120 T560 slice 5 (FR-441, FR-442, FR-449; Changes 2026-12-25): the MCP texts other than the tool list (that is `test:mcptools-as-sent`) are shown as the server or
 * agent app sent them, and only the exact held values become `••••••`: a server's status error (`hideMcpEvent`, an `mcp` event), a tool card's output (failed,
 * finished, and a streaming update), replayed history, a file edit's paths and diffs, the context report's names, the restart, end, resume and sign-in errors, the tool list's
 * name, description and error, and the guard that never names a held value as a missing variable. No mask of `redact.ts` runs here: a token-shaped text, a URL query, a flag
 * value and a home path that are NOT held come out as sent. The order is hide first, then the form the window shows, then Durbar's own size cut (300, 50,000), so a value across
 * a cut leaves no head and a value split by a control or hidden character or a terminal sequence is hidden whole. Work per event is counted in steps, never timed; past
 * the bound the text is hidden whole, while an ordinary 50,000-character output with colours, tabs and line ends and 20 held values is still shown.
 * `npm run test:mcp-as-sent`. No credits, no Electron, no network.
 *
 * Each assert has a name. Each MUTANT is a text replacement on a COMPILED module (written beside it as a temporary copy; the modules that load it are copied to load it) and
 * must fail at its own named assert (only that check is run on it); a missing anchor or a mutant that does not apply fails this test. Token-like data and held values are built
 * at run time.
 */
import './mcpshown-base';
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { randomBytes, randomUUID } from 'crypto';
import { pathToFileURL } from 'url';
import { BASE } from './mcpshown-base';
import { HELD_MARK, HELD_UNCHECKED, HELD_UNCHECKED_NEUTRAL, hideHeld } from '../src/main/heldvalues';
import { GlobalLists, sessionGlobalFor } from '../src/main/mcpglobalio';
import { globalFiles } from '../src/main/mcpglobal';
import { ShownError } from '../src/shared/shownerror';
import type { AgentEvent } from '../src/adapters/types';
import type { AgentInfo } from '../src/shared/api';
import { maskNoteText } from '../src/shared/redact';
import type * as ShownMod from '../src/main/mcpshown';
import type * as ToolsMod from '../src/main/mcptoolsop';
import type * as SessionMod from '../src/main/mcpsession';
import type * as SignInMod from '../src/main/mcpsignin';
import type * as ContextMod from '../src/main/mcpcontextop';
import type * as TokenMod from '../src/main/mcptoken';
import type * as HeldMod from '../src/main/heldvalues';
import type * as StoreMod from '../src/main/mcpstore';
import type * as IpcMod from '../src/main/mcpipc';
import type * as ArgsMod from '../src/main/toolargs';
import type * as ErrMod from '../src/main/ipcerror';
import type * as OpsMod from '../src/main/agentops';
import { tmpDir } from './test-tmp';
import * as os from 'os';

/** the compiled modules under test; a mutant run loads copies of them */
interface Mods { shown: typeof ShownMod; tools: typeof ToolsMod; session: typeof SessionMod; signin: typeof SignInMod; context: typeof ContextMod; token: typeof TokenMod; held: typeof HeldMod; store: typeof StoreMod; ipc: typeof IpcMod; args: typeof ArgsMod; err: typeof ErrMod; ops: typeof OpsMod }
const NAMES = ['mcpshown', 'mcptoolsop', 'mcpsession', 'mcpsignin', 'mcpcontextop', 'mcptoken', 'heldvalues', 'mcpstore', 'mcpipc', 'toolargs', 'ipcerror', 'agentops'] as const;
const DIR = path.join(__dirname, '..', 'src', 'main');
const KEY: Record<(typeof NAMES)[number], keyof Mods> = { mcpshown: 'shown', mcptoolsop: 'tools', mcpsession: 'session', mcpsignin: 'signin', mcpcontextop: 'context', mcptoken: 'token', heldvalues: 'held', mcpstore: 'store', mcpipc: 'ipc', toolargs: 'args', ipcerror: 'err', agentops: 'ops' };

/** every console line of the run (`failText` logs the class of each error it shows), read by the matrix: no value may be in one */
const logged: string[] = [];
console.warn = (...a: unknown[]): void => { logged.push(a.map(String).join(' ')); };
/** the IPC handlers of the last `registerMcpIpc`, called as the app's own window */
type Handler = (e: unknown, ...a: unknown[]) => unknown;
const handlers = new Map<string, Handler>();
const FRAME = { url: pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
const ask = (channel: string, ...a: unknown[]): unknown => (handlers.get(channel) as Handler)({ senderFrame: FRAME, sender: { mainFrame: FRAME } }, ...a);
// a stand-in for electron, before `mcpipc` is loaded (as test-marker-mcp does)
{
  const electronPath = require.resolve('electron');
  const fake = {
    ipcMain: { handle: (c: string, fn: Handler) => { handlers.set(c, fn); }, on: () => undefined },
    app: { getVersion: () => '0.0.0', getPath: () => os.tmpdir() },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => undefined },
    safeStorage: { isEncryptionAvailable: () => false, encryptString: (t: string) => Buffer.from(t), decryptString: (b: Buffer) => b.toString() },
  };
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
}

/** n random letters of one case */
const letters = (n: number): string => Array.from(randomBytes(n), (b) => 'abcdefghijklmnopqrstuvwxyz'[b % 26]).join('');
const hex = (n: number): string => randomBytes(n).toString('hex');
/** a token-shaped text that is NOT held */
const TK = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4P5q6R7s8T9u0';
const HOMEP = '/' + 'home' + '/' + 'someone' + hex(2) + '/notes/db.sqlite';
const URL_Q = 'https://api.example.invalid/v1/list?session=' + 'plainvalue' + hex(3);
const FLAG = 'spawn failed: node server.js --token ' + 'plainflag' + hex(3);
/** the planted held value, and one of words (a cut before the hide would leave its first words) */
const HELD = 'held-' + hex(8);
const HELD_WORDS = 'Ra7 Mn8 Qp9 Tz6 Wk5 ' + hex(4);
const HELD_CTRL = 'ctlAbc' + '1' + '\u0001' + hex(5);
const SECRETS = [HELD, HELD_WORDS, HELD_CTRL];
/** 20 held values that start with common letters (the cost probe) */
const LETTERS = Array.from({ length: 20 }, (_x, i) => 'etaoinsrhl'[i % 10] + hex(11));
/** 20 held values that start with a run of `a`: a text of `a`s and TABs makes every start a long search */
const MANY = Array.from({ length: 20 }, (_x, i) => 'a'.repeat(30) + 'b' + i);

type Call = Extract<AgentEvent, { type: 'toolCall' }>;
const card = (output: string, o: Partial<Call> = {}): Call => ({ type: 'toolCall', sessionId: 's1', timestamp: 1, callId: 'c1', tool: 'srv-search', phase: 'failed', mcpServer: 'srv', mcpTool: 'search', output, ...o }) as Call;
const outOf = (e: AgentEvent): string => (e as Call).output as string;
const status = (error: string): AgentEvent => ({ type: 'mcp', sessionId: 's1', timestamp: 1, servers: [{ name: 'srv', status: 'failed', error }] }) as AgentEvent;
const errOf = (e: AgentEvent): string => (e as { servers: { error: string }[] }).servers[0].error;
const throwing = (): readonly string[] => { throw new Error('no values'); };

/** an ordinary tool output: prose lines with colours, tabs and line ends, about `n` characters (never a held value) */
const WORDS = 'the tool reads files and lists issues for a repository with care each line ends here and a result follows'.split(' ');
function ordinary(n: number): string {
  let o = ''; let x = 7;
  while (o.length < n) {
    x = (x * 1103515245 + 12345) & 0x7fffffff;
    const w = WORDS[x % WORDS.length];
    const k = (x >> 8) % 14;
    o += k === 0 ? `\x1b[32m${w}\x1b[0m ` : k === 1 ? `${w}\t` : k === 2 ? `${w}.\n` : k === 3 ? `${w}\r\n` : k === 4 ? `\t${w}\n  ` : `${w} `;
  }
  return o.slice(0, n);
}

/** issue #2443: a held value that contains a shorter held one */
const overlapping = (): { tok: string; suf: string; values: string[] } => {
  const tok = 'tok' + hex(5) + 'Z', suf = 'suf-' + hex(5) + 'Z'; // no end is the start of another value
  return { tok, suf, values: [`Bearer ${tok}`, `Bearer ${tok},${suf}`, tok] };
};

/** issue #2443: starts through the real guard, and the three ways a start's error reaches the window */
const viaGuard = (m: Mods, text: string, held: readonly string[], opts: object) => async (): Promise<void> => {
  await m.ops.startGuardOp({ refusal: async () => undefined, held: () => held } as never, { id: 'codex', start: async () => { throw new ShownError(text); } } as never, opts as never);
};
function startWays(m: Mods, start: () => Promise<void>, values: readonly string[]): (() => Promise<string>)[] {
  const router = (live: boolean) => ({ forAgent: () => ({ displayName: 'Fake', capabilities: { resume: true }, isLive: () => live, startMcpSignIn: async () => { throw new Error('not reached'); } }) });
  return [
    async () => (await m.session.mcpRestartSessionOp({ agents, router: router(true), busy: () => false, secrets: () => values, endSession: async () => undefined, resume: start } as never, new Set(), 'a1', true)).error ?? '',
    async () => {
      const r = await m.signin.mcpSignInOp({ agents, router: router(false), live: () => [{ name: 'notes', status: 'needs-auth' }], secrets: () => values, blocked: () => true, ensureLive: start } as never, new m.signin.McpSignInStore(() => 0, async () => undefined), 'a1', 'notes');
      return r.ok ? '' : r.error;
    },
    () => start().then(() => '', (e: unknown) => m.err.failText(e, 'agents')),
  ];
}
type Overlap = ReturnType<typeof overlapping>;
function withHeld(m: Mods, fn: (o: Overlap) => void): void {
  const o = overlapping();
  m.held.setHeldSource(() => o.values);
  try { fn(o); } finally { m.held.setHeldSource(undefined); }
}
/** the same pair as the real collector gives it: the whole header value and its parts, and the same credential alone */
function collected(m: Mods): Overlap {
  const { tok, suf } = overlapping();
  const header = `Bearer ${tok},${suf}`;
  const values = [`Bearer ${tok}`, ...m.held.heldOfServers({ a: { headers: { Authorization: header } } }), ...m.held.heldOfServers({ b: { headers: { Authorization: `Bearer ${tok}` } } })];
  if (!values.includes(header) || !values.includes(tok)) throw new Error('the collector must hold the whole value and the shorter one');
  return { tok, suf, values };
}
const outwardOf = (m: Mods, values: readonly string[]) => (e: object): AgentEvent => m.args.createOutward({ of: () => [...values], ofMcp: () => [...values], ofError: () => [...values] })({ sessionId: 's1', timestamp: 1, ...e } as never);
/** check name to an event with an app's text in one field */
const EVENT_TEXTS: Record<string, (text: string) => object> = {
  eventStatusSplit: (text) => ({ type: 'status', status: 'error', intent: text }),
  eventSubagentSplit: (text) => ({ type: 'subagent', phase: 'failed', error: text }),
  eventRemoteSplit: (text) => ({ type: 'remote', on: false, reason: text }),
  eventSandboxSplit: (text) => ({ type: 'sandbox', sandbox: { reason: text } }),
  eventNoticeSplit: (text) => ({ type: 'sandbox', notice: { text } }),
};
const overlapSinks = (m: Mods, values: readonly string[]): [string, (t: string) => string][] => [
  ['server error', (t) => m.shown.shownError(t, values) as string],
  ['op error', (t) => m.shown.shownOpError(t, values, 'own')],
  ['event error', (t) => errOf(m.shown.hideMcpEvent(status(t), () => values))],
  ['card output', (t) => outOf(m.shown.hideMcpEvent(card(t), () => values))],
  ['history output', (t) => m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: t }] }, values).items[0].output],
  ['edit diff', (t) => m.shown.shownEdit({ files: [{ path: 'a.txt', diff: t }] } as never, values).files[0].diff as string],
  ['edit path', (t) => m.shown.shownEdit({ files: [{ path: t }] } as never, values).files[0].path],
  ['edit movedTo', (t) => m.shown.shownEdit({ files: [{ path: 'a', movedTo: t }] } as never, values).files[0].movedTo as string],
];
/** `end` at the end of what is read of a card's output */
const padTo = (m: Mods, end: string): string => 'word '.repeat(m.shown.MCP_CARD_READ).slice(0, m.shown.MCP_CARD_READ - end.length) + end;
/** what follows a cut, by name */
const CUT_ENDS: Record<string, string> = { Truncated: ' [truncated]', Hidden: '…\u200b', Lines: '\n… 12 more lines not shown' };
const cutReaders = (m: Mods, values: readonly string[]): [string, (t: string) => string][] => [
  ['failText', (t) => m.err.failText(new ShownError(t), 'agents')],
  ['start error', (t) => (m.err.hideStartError(new ShownError(t), {} as never, () => values) as Error).message],
  ['reply', (t) => m.held.hideHeldNow(t, m.shown.hideHeldText)],
  ...Object.entries(EVENT_TEXTS).map(([name, make]): [string, (t: string) => string] => [name, (t) => JSON.stringify(outwardOf(m, values)(make(t)))]),
  ...overlapSinks(m, values),
];

const info = { id: 'a1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo;
const agents = new Map([['a1', info]]);
/** a fake adapter whose operations throw `msg` as a ShownError */
const failing = (msg: string): never => ({
  displayName: 'Fake', isLive: () => true, capabilities: { resume: true },
  restartMcpServer: async () => { throw new ShownError(msg); },
  listMcpTools: async () => { throw new ShownError(msg); },
}) as never;

/** the asserts, in order; each resolves or throws an AssertionError whose message starts with its name */
const checks: [string, (m: Mods) => Promise<void> | void][] = [
  // ---- status error (an `mcp` event; the `agents:mcp` row)
  ['statusAsSent', (m) => {
    const t = `401 ${TK} at ${HOMEP}; ${URL_Q}; ${FLAG}`;
    assert.strictEqual(errOf(m.shown.hideMcpEvent(status(t), () => SECRETS)), t, 'statusAsSent');
  }],
  ['statusHeldHidden', (m) => assert.strictEqual(errOf(m.shown.hideMcpEvent(status(`bad ${HELD} end`), () => SECRETS)), `bad ${HELD_MARK} end`, 'statusHeldHidden')],
  // the hide before the 300 cut: a value of words across character 300 leaves none of its words
  ['statusHideBeforeCut', (m) => {
    const pad = 'a '.repeat(147);
    const out = errOf(m.shown.hideMcpEvent(status(pad + HELD_WORDS + ' tail'), () => SECRETS));
    assert.ok(!out.includes('Ra7') && out.startsWith(pad) && out.length <= 320, `statusHideBeforeCut: ${out.slice(-30)}`);
  }],
  // a value split by a zero-width space, a control character, an escape sequence: the whole text is hidden
  ['statusSplitHidden', (m) => {
    const got = [HELD.slice(0, 6) + '​' + HELD.slice(6), HELD.slice(0, 6) + '\x1b[0m' + HELD.slice(6), HELD.slice(0, 6) + '\t' + HELD.slice(6), HELD.slice(0, 9) + '\n' + HELD.slice(9)]
      .map((v) => errOf(m.shown.hideMcpEvent(status('fail ' + v), () => SECRETS)));
    assert.deepStrictEqual(got, [HELD_MARK, HELD_MARK, HELD_MARK, HELD_MARK], 'statusSplitHidden');
  }],
  // a held value with a control character inside, as sent
  ['statusCtrlValueHidden', (m) => assert.strictEqual(errOf(m.shown.hideMcpEvent(status(`x ${HELD_CTRL} y`), () => SECRETS)), `x ${HELD_MARK} y`, 'statusCtrlValueHidden')],
  ['statusUnreadable', (m) => assert.strictEqual(errOf(m.shown.hideMcpEvent(status('boom ' + HELD), throwing)), HELD_UNCHECKED_NEUTRAL, 'statusUnreadable')],
  ['statusRowHidden', (m) => {
    const r = m.session.agentMcpReply({ a: info, ad: undefined, live: [{ name: 'srv', status: 'failed', error: `bad ${HELD} ${TK}` }], off: new Set(), secrets: SECRETS, cli: [], extras: [], ambientDisabled: new Set() } as never);
    assert.strictEqual(r.servers.find((x) => x.name === 'srv')?.error, `bad ${HELD_MARK} ${TK}`, 'statusRowHidden');
  }],
  // ---- a tool card's output
  ['cardAsSent', (m) => {
    const t = `got ${TK} from ${HOMEP}; ${URL_Q}; ${FLAG}`;
    assert.deepStrictEqual(['failed', 'complete', 'update'].map((p) => outOf(m.shown.hideMcpEvent(card(t, { phase: p as Call['phase'] }), () => SECRETS))), [t, t, t], 'cardAsSent');
  }],
  ['cardHeldHidden', (m) => assert.deepStrictEqual(['failed', 'complete', 'update'].map((p) => outOf(m.shown.hideMcpEvent(card(`a ${HELD} b`, { phase: p as Call['phase'] }), () => SECRETS))), Array(3).fill(`a ${HELD_MARK} b`), 'cardHeldHidden')],
  // the 50,000 cut: a value across it leaves no head, a longer text is cut (hide first, then cut)
  ['cardHideBeforeCut', (m) => {
    const pad = 'w '.repeat((m.shown.MCP_CARD_MAX_CHARS - 10) / 2);
    const out = outOf(m.shown.hideMcpEvent(card(pad + HELD_WORDS + ' tail ' + 'z '.repeat(100)), () => SECRETS));
    const head = out.slice(pad.length - 10);
    assert.ok(out.startsWith(pad) && !head.includes('Ra7') && !head.includes('Mn8') && out.length <= m.shown.MCP_CARD_MAX_CHARS + 20, `cardHideBeforeCut: ${head.slice(0, 40)}`);
  }],
  // a long value of non-token characters across the cut, in a text a megabyte long: read to the card limit, not whole
  ['cardBigRead', (m) => {
    m.shown.splitWork.read = 0;
    const out = outOf(m.shown.hideMcpEvent(card('?a=&'.repeat(250_000)), () => SECRETS));
    assert.ok(out.length <= m.shown.MCP_CARD_MAX_CHARS + 20 && m.shown.splitWork.read <= m.shown.MCP_CARD_READ, `cardBigRead: ${m.shown.splitWork.read} read`);
  }],
  ['cardSplitHidden', (m) => {
    const got = [HELD.slice(0, 5) + '​' + HELD.slice(5), HELD.slice(0, 5) + '\x1b[31m' + HELD.slice(5), HELD.slice(0, 12) + '\r\n' + HELD.slice(12)]
      .map((v) => outOf(m.shown.hideMcpEvent(card('ok then ' + v + ' done'), () => SECRETS)));
    assert.deepStrictEqual(got, Array(3).fill(HELD_MARK), 'cardSplitHidden');
  }],
  // D: an ordinary 50,000-character output with colours, tabs and line ends and 20 held values is shown (colours dropped, nothing hidden), within the counted bound
  ['cardOrdinaryShown', (m) => {
    const t = ordinary(50_000);
    m.shown.splitWork.steps = 0;
    const out = outOf(m.shown.hideMcpEvent(card(t), () => LETTERS));
    assert.ok(out !== HELD_MARK && out.length > 40_000 && out.includes('repository') && !out.includes(HELD_MARK) && !out.includes('\x1b[') && out.includes('\t') && out.includes('\r\n'), `cardOrdinaryShown: ${out.length} characters`);
    assert.ok(m.shown.splitWork.steps <= m.shown.SPLIT_STEPS_MAX / 4, `cardOrdinaryShown: ${m.shown.splitWork.steps} steps`);
  }],
  // D: the same output with a held value planted in it: only the value is hidden
  ['cardOrdinaryHeld', (m) => {
    const t = ordinary(20_000) + ' ' + LETTERS[3] + ' ' + ordinary(20_000);
    const out = outOf(m.shown.hideMcpEvent(card(t), () => LETTERS));
    assert.ok(out !== HELD_MARK && out.includes(` ${HELD_MARK} `) && !out.includes(LETTERS[3]) && out.includes('repository'), 'cardOrdinaryHeld');
  }],
  // D: work is counted, not timed: a hostile 50,000-character output (`a` and TAB, 20 values that start with `a`) is hidden whole, and the work stops near the bound
  ['cardBoundHidden', (m) => {
    m.shown.splitWork.steps = 0;
    const out = outOf(m.shown.hideMcpEvent(card('a\t'.repeat(25_000)), () => MANY));
    assert.ok(out === HELD_MARK && m.shown.splitWork.steps >= m.shown.SPLIT_STEPS_MAX && m.shown.splitWork.steps <= m.shown.SPLIT_STEPS_MAX + 100_000, `cardBoundHidden: ${m.shown.splitWork.steps} steps`);
  }],
  ['cardUnreadable', (m) => assert.strictEqual(outOf(m.shown.hideMcpEvent(card('boom ' + HELD), throwing)), HELD_UNCHECKED_NEUTRAL, 'cardUnreadable')],
  // the policy word comes from the hidden text, a start and a card of no MCP server are the same object
  ['cardSameObjects', (m) => {
    const a = card('x', { phase: 'start' }); const b = card('x', { mcpServer: undefined });
    const s = { type: 'status', sessionId: 's1', timestamp: 1, status: 'idle' } as unknown as AgentEvent;
    assert.ok(m.shown.hideMcpEvent(a, () => SECRETS) === a && m.shown.hideMcpEvent(b, () => SECRETS) === b && m.shown.hideMcpEvent(s, () => SECRETS) === s, 'cardSameObjects');
  }],
  // ---- replayed history
  ['historyAsSent', (m) => {
    const h = { items: [{ type: 'tool', failed: true, output: `got ${TK} ${URL_Q}` }, { type: 'tool', failed: false, output: HELD }] };
    const out = m.shown.hideMcpHistory(h, SECRETS);
    assert.deepStrictEqual([out.items[0].output, out.items[1] === h.items[1]], [`got ${TK} ${URL_Q}`, true], 'historyAsSent');
  }],
  ['historyHeldHidden', (m) => assert.strictEqual(m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: `x ${HELD} y` }] }, SECRETS).items[0].output, `x ${HELD_MARK} y`, 'historyHeldHidden')],
  ['historyCutHidden', (m) => {
    const pad = 'w '.repeat((m.shown.MCP_CARD_MAX_CHARS - 10) / 2);
    const o = m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: pad + HELD_WORDS + ' tail ' + 'z '.repeat(100) }] }, SECRETS).items[0].output as string;
    assert.ok(!o.slice(pad.length - 10).includes('Ra7') && !o.slice(pad.length - 10).includes('Mn8'), 'historyCutHidden');
  }],
  ['historySplitHidden', (m) => assert.strictEqual(m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: 'a ' + HELD.slice(0, 5) + '​' + HELD.slice(5) }] }, SECRETS).items[0].output, HELD_MARK, 'historySplitHidden')],
  ['historyUnreadable', (m) => assert.strictEqual(m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: 'a ' + HELD }] }, throwing).items[0].output, HELD_UNCHECKED_NEUTRAL, 'historyUnreadable')],
  // ---- a file edit's paths and diffs
  ['editAsSent', (m) => {
    const edit = { files: [{ path: HOMEP, kind: 'edit' as const, diff: `@@\n+t=${TK}\n+u=${URL_Q}\n`, added: 2, removed: 0 }] };
    const out = outOf0(m.shown.hideMcpEvent(card('', { phase: 'update', mcpServer: undefined, output: undefined, edit } as Partial<Call>), () => SECRETS));
    assert.deepStrictEqual(out, edit.files[0], 'editAsSent');
  }],
  ['editHeldHidden', (m) => {
    const edit = { files: [{ path: `/w/${HELD}.env`, kind: 'move' as const, movedTo: `/w/${HELD}.bak`, diff: `@@\n+K=${HELD}\n`, added: 1, removed: 0 }], partial: true };
    const f = outOf0(m.shown.hideMcpEvent(card('', { phase: 'update', mcpServer: undefined, output: undefined, edit } as Partial<Call>), () => SECRETS));
    assert.deepStrictEqual([f.path, f.movedTo, f.diff, f.added], [`/w/${HELD_MARK}.env`, `/w/${HELD_MARK}.bak`, `@@\n+K=${HELD_MARK}\n`, 1], 'editHeldHidden');
  }],
  ['editSplitHidden', (m) => {
    const edit = { files: [{ path: '/w/a.ts', kind: 'edit' as const, diff: '@@\n+K=' + HELD.slice(0, 7) + '​' + HELD.slice(7) + '\n', added: 1, removed: 0 }] };
    assert.strictEqual(outOf0(m.shown.hideMcpEvent(card('', { phase: 'complete', mcpServer: undefined, output: undefined, edit } as Partial<Call>), () => SECRETS)).diff, HELD_MARK, 'editSplitHidden');
  }],
  // ---- a tool call's arguments (slice 6): main's `outward` on the real store, wiring and held reader; `maskValuesFor` is what they used before (review of PR 2442)
  ['argsClosedTooLong', (m) => {
    const pw = 'pw' + hex(9), url = `https://bob:${pw}@h.example.invalid/x`;
    const r = feedEnv(m, 'claude', { BASE_ADDRESS: url, ...Object.fromEntries(Array.from({ length: 200 }, (_x, i) => ['PLAIN' + i, 'v' + i + ' ' + 'word '.repeat(100)])) }); // over PARTS_READ_MAX: the password in the URL is not read out of it
    const e = { type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase: 'start', timestamp: 1, args: { command: `curl https://bob:${pw}@other.example.invalid/y`, n: 73519264 } } as unknown as AgentEvent;
    assert.ok(JSON.stringify(m.args.argsAsSentEvent(e, () => r.mcp.maskValuesFor('s1'))).includes(pw), 'argsClosedTooLongControl');
    assert.ok(!JSON.stringify(m.args.createOutward(r.held)(e)).includes(pw), 'argsClosedTooLong');
  }],
  ['argsNeverUnlock', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent);
    const e = { type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase: 'start', timestamp: 1, args: { command: `echo ${r.V}` } } as unknown as AgentEvent;
    const out = JSON.stringify(m.args.createOutward(r.held)(e));
    assert.deepStrictEqual([r.prompts.n, out.includes(r.V)], [0, false], 'argsNeverUnlock');
    r.store.forSession(r.ws);
    assert.deepStrictEqual((m.args.createOutward(r.held)(e) as unknown as { args: unknown }).args, { command: `echo ${HELD_MARK}` }, 'argsOpenAfterUnlock');
  }],
  ['editUnreadable', (m) => {
    const edit = { files: [{ path: '/w/a.ts', kind: 'edit' as const, diff: '@@\n+K=' + HELD + '\n', added: 1, removed: 0 }] };
    const f = outOf0(m.shown.hideMcpEvent(card('', { phase: 'update', mcpServer: undefined, output: undefined, edit } as Partial<Call>), throwing));
    assert.deepStrictEqual([f.path, f.diff], [HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL], 'editUnreadable');
  }],
  ['editNoValues', (m) => {
    const edit = { files: [{ path: '/w/a.ts', kind: 'edit' as const, diff: '@@\n+x\n', added: 1, removed: 0 }] };
    assert.strictEqual(m.shown.shownEdit(edit, []), edit, 'editNoValues');
  }],
  // ---- the tool list (its own suite pins the rest): name, description and error
  ['toolListHeldHidden', async (m) => {
    const r = await list(m, [{ name: 'get_' + HELD, description: 'Uses ' + HELD + ' for reads' }]);
    assert.deepStrictEqual(r.tools, [{ name: 'get_' + HELD_MARK, description: 'Uses ' + HELD_MARK + ' for reads' }], 'toolListHeldHidden');
  }],
  ['toolListLineSplitHidden', async (m) => {
    const r = await list(m, [{ name: 'nl', description: 'use ' + HELD.slice(0, 9) + '\n' + HELD.slice(9) + ' tail' }]);
    assert.strictEqual(r.tools?.[0].description, HELD_MARK, 'toolListLineSplitHidden');
  }],
  ['toolListAsSent', async (m) => {
    const r = await list(m, [{ name: TK, description: `Reads ${TK} at ${HOMEP}` }]);
    assert.deepStrictEqual(r.tools, [{ name: TK, description: `Reads ${TK} at ${HOMEP}` }], 'toolListAsSent');
  }],
  // ---- the context report's names
  ['ctxNameAsSent', (m) => assert.deepStrictEqual([m.context.cleanName(TK, SECRETS), m.context.cleanName('notes server', SECRETS)], [TK, 'notes server'], 'ctxNameAsSent')],
  ['ctxNameHeldHidden', (m) => {
    const n = m.context.cleanName('get_' + HELD, SECRETS);
    assert.ok(/^get_•••••• #[0-9a-f]{8}$/.test(n) && !n.includes(HELD), `ctxNameHeldHidden: ${n}`);
  }],
  // the LAST hide: a name that reads as the value only once the control or zero-width character is stripped
  ['ctxNameLastHide', (m) => {
    const got = [HELD.slice(0, 5) + '​' + HELD.slice(5), HELD.slice(0, 5) + '\x07' + HELD.slice(5)].map((n) => m.context.cleanName(n, SECRETS));
    assert.ok(got.every((n) => /^•{6} #[0-9a-f]{8}$/.test(n)), `ctxNameLastHide: ${got.join(' | ')}`);
  }],
  // a held value with a control character inside, as sent; a value split by control or hidden characters: the whole name is hidden
  ['ctxNameSplitHidden', (m) => {
    const got = [`x_${HELD_CTRL}`, HELD.slice(0, 5) + '­' + HELD.slice(5), HELD.slice(0, 5) + '\x01' + HELD.slice(5), HELD.slice(0, 5) + '​' + HELD.slice(5)].map((n) => m.context.cleanName(n, SECRETS));
    assert.ok(got.every((n) => !n.includes('held-') && !n.includes('ctlAbc') && n.includes(HELD_MARK)), `ctxNameSplitHidden: ${got.join(' | ')}`);
  }],
  // ---- the ops' error texts (`failText` runs first and still has its own mask until T563: the fixtures are texts it leaves alone)
  ['opsErrorAsSent', async (m) => {
    const t = 'could not reach https://api.example.invalid/v1/list?page=2 (code 7)';
    assert.deepStrictEqual(await opsErrors(m, t), [t, t, t], 'opsErrorAsSent');
  }],
  ['opsErrorHeldHidden', async (m) => assert.deepStrictEqual(await opsErrors(m, `no ${HELD} here`), Array(3).fill(`no ${HELD_MARK} here`), 'opsErrorHeldHidden')],
  ['opsErrorSplitHidden', async (m) => assert.deepStrictEqual(await opsErrors(m, 'no ' + HELD.slice(0, 6) + '​' + HELD.slice(6)), Array(3).fill(HELD_MARK), 'opsErrorSplitHidden')],
  ['opsErrorCutHidden', async (m) => {
    const got = await opsErrors(m, 'a '.repeat(147) + HELD_WORDS + ' tail');
    assert.ok(got.every((x) => !x.includes('Ra7') && !x.includes('Mn8')), 'opsErrorCutHidden');
  }],
  ['signInAsSent', (m) => {
    const t = 'sign-in failed (code 7) while reading ' + URL_Q.split('?')[0].replace('https://api.example.invalid/v1/list', 'a list');
    assert.strictEqual(m.signin.signInErrorText(new ShownError(t), SECRETS, 'x'), t, 'signInAsSent');
    // the sign-in's own `[address hidden]` stays (it is not a shape mask of this slice)
    assert.strictEqual(m.signin.signInErrorText(new ShownError('sign-in failed at https://x.example.invalid/cb'), SECRETS, 'x'), 'sign-in failed at [address hidden]', 'signInAsSent');
  }],
  ['signInHeldHidden', (m) => assert.strictEqual(m.signin.signInErrorText(new ShownError(`no ${HELD} here`), SECRETS, 'x'), `no ${HELD_MARK} here`, 'signInHeldHidden')],
  // ---- `unsetVars` never names a held value
  ['unsetVarsHeldNotNamed', (m) => {
    const e = { headers: [] as [string, string][], texts: [`\${${'HELD_NAME_' + 'ABCDEFGH'}}`, '${OPEN_TOKEN}'] };
    assert.deepStrictEqual(m.token.unsetVars(e as never, () => false, ['HELD_NAME_ABCDEFGH']), ['OPEN_TOKEN'], 'unsetVarsHeldNotNamed');
  }],
  // ---- review round 1 (items 1, 2, 4, 5): the held values of a real McpStore reloaded from disk, behind `held.ofMcp` and `held.of`, through `hideMcpEvent` and `hideMcpHistory`
  // 1(b) the vault is still locked: the MCP texts are the neutral sentence (a locked value can be in a text)
  ['lockedNeutral', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent);
    const ev = outOf(m.shown.hideMcpEvent(card('echo ' + r.V), (id) => r.held.ofMcp(id)));
    const hist = m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: 'echo ' + r.V }] }, () => r.held.ofMcp('s1')).items[0].output;
    const st = errOf(m.shown.hideMcpEvent(status('echo ' + r.V), (id) => r.held.ofMcp(id)));
    assert.deepStrictEqual([ev, hist, st], Array(3).fill(HELD_UNCHECKED_NEUTRAL), 'lockedNeutral');
    assert.strictEqual(r.store.noPrompt(), false, 'lockedNeutral: the reader did not unlock the vault');
  }],
  // 1(a) Resume as the first action: the start has no agent yet (`optionsFor` for a draft id) and unlocks the vault; the chat then hides the value
  ['resumeUnlocks', (m) => {
    const r = rig(m);
    const o = r.mcp.optionsFor('', { agent: r.agent, sessionId: 's1' });
    assert.deepStrictEqual(Object.keys(o.mcpServers), ['echo'], 'resumeUnlocks: a resume passes the folder\'s extra (issue #2423)');
    r.agents.set('s1', r.agent);
    assert.strictEqual(r.store.noPrompt(), true, 'resumeUnlocks: the start unlocked the vault');
    const ev = outOf(m.shown.hideMcpEvent(card('echo ' + r.V), (id) => r.held.ofMcp(id)));
    const hist = m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: 'echo ' + r.V }] }, () => r.held.ofMcp('s1')).items[0].output;
    assert.deepStrictEqual([ev, hist], Array(2).fill('echo ' + HELD_MARK), 'resumeUnlocks');
  }],
  // 2: a list read while locked is not served after the vault unlocked (same clock: inside the 2 seconds)
  ['cacheUnlocked', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent);
    assert.ok(!r.held.of('s1').includes(r.V), 'cacheUnlocked: locked: not known');
    r.store.forSession(r.ws);
    assert.ok(r.held.of('s1').includes(r.V), 'cacheUnlocked');
  }],
  // 2: a token saved and echoed within 2 seconds (the store's revision keys the cache)
  ['cacheSaved', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.store.forSession(r.ws);
    r.held.of('s1');
    const V2 = 'nw' + hex(9);
    assert.ok(r.store.upsert(r.ws, { name: 'second', transport: 'stdio', command: 'node', args: ['s.js'], env: [{ key: 'KEY2', value: V2 }] }).ok, 'cacheSaved: saved');
    assert.ok(r.held.of('s1').includes(V2), 'cacheSaved');
  }],
  // 2: an agent that is not known yet is not cached: the resume start reads for an id that `agents.set` adds a moment later
  ['cacheUnknownAgent', (m) => {
    const r = rig(m); r.store.forSession(r.ws);
    assert.deepStrictEqual(r.held.of('s1'), [], 'cacheUnknownAgent: not known yet');
    r.agents.set('s1', r.agent);
    assert.ok(r.held.of('s1').includes(r.V), 'cacheUnknownAgent');
  }],
  // 2: a restart reads the agent app's list again, inside the 2 seconds too (the start epoch keys the cache)
  ['cacheRestart', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.store.forSession(r.ws);
    r.user.u = { type: 'http', url: 'https://x.example.invalid/mcp', headers: { 'X-Key': r.T1 } } as never;
    r.mcp.optionsFor('s1');
    assert.ok(r.held.of('s1').includes(r.T1), 'cacheRestart: first start');
    r.user.u = { type: 'http', url: 'https://x.example.invalid/mcp', headers: { 'X-Key': r.T2 } } as never;
    r.mcp.optionsFor('s1');
    assert.ok(r.held.of('s1').includes(r.T2), 'cacheRestart');
  }],
  // 4: a value rotated away and a user list that cannot be read now: what the starts sent is still held
  ['rotatedKept', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.store.forSession(r.ws);
    r.user.u = { type: 'http', url: 'https://x.example.invalid/mcp', headers: { 'X-Key': r.T1 } } as never;
    r.mcp.optionsFor('s1');
    delete r.user.u; r.unreadable.on = true; r.clock.t += 5000;
    assert.ok(r.held.of('s1').includes(r.T1), 'rotatedKept');
    assert.strictEqual(outOf(m.shown.hideMcpEvent(card('echo ' + r.T1), (id) => r.held.ofMcp(id))), 'echo ' + HELD_MARK, 'rotatedKept: hidden in a card');
  }],
  // 4: an entry is dropped with its folder's last agent (main memory only, as `copilotSeen`)
  ['rotatedDropped', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.store.forSession(r.ws);
    r.user.u = { type: 'http', url: 'https://x.example.invalid/mcp', headers: { 'X-Key': r.T1 } } as never;
    r.mcp.optionsFor('s1'); r.agents.delete('s1');
    r.look(); r.clock.t += 120_000; r.look(); // missed first, then a minute gone
    r.agents.set('s1', r.agent); delete r.user.u; r.clock.t += 3000;
    assert.ok(!r.held.of('s1').includes(r.T1), 'rotatedDropped');
  }],
  // 3: the folder's accepted `.mcp.json` servers are sent too (`folderSetupStart`, noted at the start): literal header values and references
  ['folderSetupSent', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.store.forSession(r.ws);
    const B = 'tk' + hex(9); const R = 'rf' + hex(9);
    process.env.DURBAR_T_FOLDER_TOKEN = R;
    try {
      r.mcp.noteFolderSetup(r.agent, 'claude', { fs: { type: 'http', url: 'https://x.example.invalid/mcp?k=${DURBAR_T_FOLDER_TOKEN}', headers: { Authorization: 'Bearer ' + B } } as never });
      const got = r.held.of('s1');
      assert.ok(got.includes('Bearer ' + B) && got.includes(B) && got.includes(R), 'folderSetupSent');
    } finally { delete process.env.DURBAR_T_FOLDER_TOKEN; }
  }],
  // 3: Codex's own entry names variables (`bearer_token_env_var`, `env_http_headers`, `env_vars`) and has literal `http_headers` and `env`
  ['codexSources', (m) => {
    const B = 'cb' + hex(9); const H = 'ch' + hex(9); const E = 'ce' + hex(9); const L = 'cl' + hex(9); const X = 'cx' + hex(9);
    const env = { DURBAR_T_CX_BEARER: B, DURBAR_T_CX_HDR: H, DURBAR_T_CX_TOKEN: E };
    const got = m.held.codexReferencedValues({ bearer_token_env_var: 'DURBAR_T_CX_BEARER', env_http_headers: { 'X-Org-Token': 'DURBAR_T_CX_HDR' }, env_vars: ['DURBAR_T_CX_TOKEN', 'DURBAR_T_CX_NONE'], http_headers: { 'X-Api-Key': L }, env: { LIT_TOKEN: X } }, env);
    assert.ok([B, H, E, L, X].every((v) => got.includes(v)) && got.length === 5, `codexSources: ${got.length}`);
    assert.deepStrictEqual(m.held.codexReferencedValues(undefined, env), [], 'codexSources: no entry');
  }],
  ['refEnvForm', (m) => assert.strictEqual(m.held.referencedValues({ env: { K: '${env:DURBAR_T_X_TOKEN}' } }, { DURBAR_T_X_TOKEN: 'xv' + hex(9) }).length, 1, 'refEnvForm')],
  ['refDefaultForm', (m) => assert.strictEqual(m.held.referencedValues({ env: { K: '${DURBAR_T_X_TOKEN:-fallback}' } }, { DURBAR_T_X_TOKEN: 'xv' + hex(9) }).length, 1, 'refDefaultForm')],
  ['refBareForm', (m) => assert.strictEqual(m.held.referencedValues({ env: { K: 'a $DURBAR_T_X_TOKEN b' } }, { DURBAR_T_X_TOKEN: 'xv' + hex(9) }).length, 1, 'refBareForm')],
  // 3 and 6: `command`, `args` and `url` are read, with every reference form
  ['refSources', (m) => {
    const env = { DURBAR_T_A_TOKEN: 'a' + hex(9), DURBAR_T_B_TOKEN: 'b' + hex(9), DURBAR_T_C_TOKEN: 'c' + hex(9), DURBAR_T_D_TOKEN: 'd' + hex(9), DURBAR_T_E_TOKEN: 'e' + hex(9), DURBAR_T_F_TOKEN: 'f' + hex(9) };
    const spec = { type: 'stdio' as const, command: 'run $DURBAR_T_A_TOKEN', args: ['--x=${DURBAR_T_B_TOKEN}', '${env:DURBAR_T_C_TOKEN}', '${DURBAR_T_D_TOKEN:-fallback}'], url: 'https://x.example.invalid/?k=${DURBAR_T_E_TOKEN}', env: { P: 'pre-${DURBAR_T_F_TOKEN}' } };
    const got = m.held.referencedValues(spec, env);
    assert.ok(Object.values(env).every((v) => got.includes(v)) && got.length === 6, `refSources: ${got.length}`);
    assert.deepStrictEqual(m.held.referencedValues({ env: { A: '$5 and ${NOT A NAME}' } }, env), [], 'refSources: not a reference');
  }],
  // a plain value ('Production') is held only under a secret-looking variable name ...
  ['refSecretVarName', (m) => assert.deepStrictEqual(m.held.referencedValues({ env: { MODE: '${DURBAR_T_API_TOKEN}' } }, { DURBAR_T_API_TOKEN: 'Production' }), ['DURBAR_T_API_TOKEN=Production'], 'refSecretVarName')],
  // ... or under a secret-looking env or header name
  ['refSecretKeyName', (m) => assert.deepStrictEqual(m.held.referencedValues({ env: { API_TOKEN: '${DURBAR_T_MODE}' } }, { DURBAR_T_MODE: 'Production' }), ['API_TOKEN=Production'], 'refSecretKeyName')],
  ['refPlainNotHeld', (m) => assert.deepStrictEqual(m.held.referencedValues({ env: { MODE: '${DURBAR_T_MODE}' } }, { DURBAR_T_MODE: 'Production' }), [], 'refPlainNotHeld')],
  // 6: the values `knownSecretValues` holds (the folder's, while the vault is locked) include what the references of a value the store knows resolve to
  ['knownRefs', (m) => {
    const R = 'kr' + hex(9);
    process.env.DURBAR_T_KNOWN_TOKEN = R;
    try {
      const r = rig(m, { env: [{ key: 'MCP_TOKEN', value: '${DURBAR_T_KNOWN_TOKEN}' }] });
      r.store.forSession(r.ws); // the values are known in memory
      assert.ok(r.store.knownSecretValues(r.ws).includes(R), 'knownRefs');
    } finally { delete process.env.DURBAR_T_KNOWN_TOKEN; }
  }],
  // ---- review round 2: which values are held for an agent, and when they can be read
  // R1: the vault is locked and the chat's only server with a secret is switched off for it: the start does not pass it, so live errors, cards and edits are shown; history stays strict
  ['lockedOffShown', (m) => {
    const r = rig(m, { off: ['echo'] }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill('plain words'), 'lockedOffShown');
    assert.strictEqual(past(m, r, 'plain words'), HELD_UNCHECKED_NEUTRAL, 'lockedOffShown: history');
    assert.strictEqual(r.prompts.n, 0, 'lockedOffShown: no prompt');
  }],
  // R1: the same for an extra with the name of a Copilot CLI server (any case), at the start of a new, a resumed and a known chat
  ['lockedTakenShown', (m) => {
    for (const start of [{}, { sessionId: 's1' }, undefined]) {
      const r = rig(m); fs.writeFileSync(r.files.copilot, JSON.stringify({ mcpServers: { Echo: { type: 'http', url: 'https://x.example.invalid/mcp' } } }));
      if (start) r.mcp.optionsFor('', { agent: r.agent, ...start });
      r.agents.set('s1', r.agent);
      if (!start) r.mcp.optionsFor('s1');
      assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill('plain words'), 'lockedTakenShown');
      assert.strictEqual(r.prompts.n, 0, 'lockedTakenShown: no prompt');
    }
  }],
  // R1, R7: an extra that is off in the folder, or whose command changed since it was trusted, was never passed: nothing is neutral, history neither
  ['lockedNotEnabled', (m) => {
    const r = rig(m, { stored: (e) => { e.enabled = false; } }); r.agents.set('s1', r.agent);
    assert.deepStrictEqual([...live(m, r, 'plain words'), past(m, r, 'plain words')], Array(6).fill('plain words'), 'lockedNotEnabled');
  }],
  ['lockedNotTrusted', (m) => {
    const r = rig(m, { stored: (e) => { e.command = 'other'; } }); r.agents.set('s1', r.agent);
    assert.deepStrictEqual([...live(m, r, 'plain words'), past(m, r, 'plain words')], Array(6).fill('plain words'), 'lockedNotTrusted');
  }],
  // R1: a new session starts before it has an id: that start reads the vault, so the first error is shown with the value hidden, before any tool call
  ['newSessionReads', (m) => {
    const r = rig(m); r.mcp.optionsFor('', { agent: r.agent }); r.agents.set('s1', r.agent);
    assert.deepStrictEqual(live(m, r, `echo ${r.V} end`), Array(5).fill(`echo ${HELD_MARK} end`), 'newSessionReads');
    assert.strictEqual(r.prompts.n, 1, 'newSessionReads: one prompt');
  }],
  // R7: a resumed start honours the switches saved for that session: the server that is off raises no prompt
  ['resumeSavedOff', (m) => {
    const r = rig(m, { off: ['echo'] });
    assert.deepStrictEqual(r.mcp.optionsFor('', { agent: r.agent, sessionId: 's1' }).disabledMcpServers, ['echo'], 'resumeSavedOff: still disabled');
    assert.strictEqual(r.prompts.n, 0, 'resumeSavedOff');
  }],
  // R1: the person switches the server on for the running chat: the vault is read then, and the reader's entry of a moment ago is not served
  ['switchOnReads', async (m) => {
    const r = rig(m, { off: ['echo'] }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    live(m, r, 'plain words');
    assert.strictEqual(((await ask('agents:setMcp', 's1', 'echo', true)) as { ok: boolean }).ok, true, 'switchOnReads: switched');
    assert.deepStrictEqual(live(m, r, `echo ${r.V} end`), Array(5).fill(`echo ${HELD_MARK} end`), 'switchOnReads');
  }],
  // R1: switching it off again starts a new entry too (no neutral text left from the locked one)
  ['switchOffShown', async (m) => {
    const r = rig(m); r.agents.set('s1', r.agent);
    assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill(HELD_UNCHECKED_NEUTRAL), 'switchOffShown: locked');
    await ask('agents:setMcp', 's1', 'echo', false);
    assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill('plain words'), 'switchOffShown');
  }],
  // R2: the vault is locked because of another folder: a Codex agent's own values are held all the same
  ['codexOtherLocked', (m) => {
    const r = rig(m, { app: 'codex', lock: 'other' }); r.write('codex', r.T1); r.agents.set('s1', r.agent);
    assert.strictEqual(r.store.noPrompt(), false, 'codexOtherLocked: locked');
    assert.deepStrictEqual(live(m, r, `echo ${r.T1} end`), Array(5).fill(`echo ${HELD_MARK} end`), 'codexOtherLocked');
    assert.ok(r.held.all().includes(r.T1), 'codexOtherLocked: all()');
    assert.strictEqual(r.prompts.n, 0, 'codexOtherLocked: no prompt');
  }],
  // R7: and with the vault open
  ['codexOpen', (m) => {
    const r = rig(m, { app: 'codex' }); r.store.forSession(r.ws); r.write('codex', r.T1); r.agents.set('s1', r.agent);
    assert.deepStrictEqual(live(m, r, `echo ${r.T1} end`), Array(5).fill(`echo ${HELD_MARK} end`), 'codexOpen');
  }],
  // ---- review of PR 2424: where a reference stands decides
  // every shape of the two reviews: the value is public, whatever refers to it (its own key, `args`, a `url`, Codex's `env_vars`), and as a literal of `.mcp.json` or Codex
  ['publicNotHeld', (m) => {
    const home = '/home/' + 'someone';
    const shapes: Array<[string, string]> = [
      ['GOOGLE_APPLICATION_CREDENTIALS', home + '/.config/gcloud/adc.json'], ['SSH_KEY_PATH', home + '/.ssh/id_ed25519'], ['API_KEY_FILE', home + '/key'], ['GIT_AUTHOR_NAME', 'Jane Doe'], ['GIT_AUTHOR_EMAIL', 'jane@example.com'],
      ['GITHUB_REPOSITORY', 'owner/repo'], ['PROJECT_ID', 'my-gcp-project-123'], ['NODE_OPTIONS', '--max-old-space-size=4096'], ['SESSION_NAME', 'work'], ['TOKEN_NAME', 'ci *main*'], ['KEY_ID', 'mykey'], ['AWS_ACCESS_KEY_ID', 'plainident'], ['TOKEN_URL', 'https://login.example.com/oauth/token'],
      ['AUTH_DOMAIN', 'example.com'], ['SSH_AUTH_SOCK', '/tmp/ssh-XXabc123/agent.1'], ['PASSWORD_STORE_DIR', home + '/.password-store'], ['SECRET_FILE', home + '/secret'], ['CREDENTIALS_DIR', 'C:\\Users\\someone\\creds'], ['SECRET_PLACE', '~/x1/y'], ['AUTH_SERVER', 'https://login.example.com/oauth2/v2.0'],
      ['HOME', home], ['PWD', '/tmp/work-' + 'aB3dE5gH'], ['AUTH_PAGE', 'https://login.example.com/x?client_ref=' + 'a1b2c3d4e5f6a7b8'], ['PATH', home + '/bin:/usr/bin'], ['PWD', home + '/app-2024-build-17'], ['XDG_SESSION_ID', '3456'], ['SESSION_ID', 'work'], ['Path', 'C:\\Windows'], ['LC_ALL', 'Some One-1'], ['XDG_SESSION_TYPE', 'wayland'], ['DESKTOP_SESSION', 'ubuntu'], ['PROJECT_DIR', home + '/app-2024-build-17'], ['LOG_LEVEL', 'info'], ['PORT', '3000'],
    ];
    for (const [n, v] of shapes) {
      const ref = '${' + n + '}'; const env = { [n]: v };
      assert.deepStrictEqual(m.held.referencedValues({ env: { [n]: ref }, args: [ref, '--dir=' + ref, '--name', ref], command: ref, url: 'https://x.example.invalid/' + ref + '?p=' + ref }, env), [], `publicNotHeld: ${n}`);
      assert.deepStrictEqual([m.held.codexReferencedValues({ env_vars: [n], env: { [n]: v } }, env), m.held.listedValues([{ env: { [n]: v } }], {})], [[], []], `publicNotHeld: listed ${n}`);
    }
    assert.deepStrictEqual(m.held.referencedValues({ env: { AUTH_URL: '${API_BASE}/token', GOOGLE_APPLICATION_CREDENTIALS: '${HOME}/x', API_KEY: '${HOME}', API_TOKEN: 'pre-${PROJECT}' } }, { API_BASE: 'https://api.example.com', HOME: home, PROJECT: 'my-gcp-project-123' }), [], 'publicNotHeld: a part of a longer text, or a path');
  }],
  // Vikram 2: an edit path and a saved note keep the home folder, with the extra saved in the store
  ['homeKept', (m) => {
    const home = '/home/' + 'someone' + hex(2);
    process.env.DURBAR_T_HOME = home;
    try {
      const r = rig(m, { env: [{ key: 'GOOGLE_APPLICATION_CREDENTIALS', value: '${DURBAR_T_HOME}/.config/gcloud/adc.json' }] });
      r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
      const text = 'see ' + home + '/proj/README.md';
      assert.deepStrictEqual([editOf(m, r, text).path, maskNoteText(text, [...r.store.knownSecretValues(r.ws), ...r.mcp.maskValuesFor('s1')]).text], [text, text], 'homeKept');
    } finally { delete process.env.DURBAR_T_HOME; }
  }],
  // each place of a credential: the whole value of a credential-like name, after a scheme, a flag, a setting or a header in args, a URL's user-info and query; and the variable's own name anywhere
  ['credentialPlaces', (m) => {
    const v = 'some value ' + hex(9);
    const env = { X: v, USER: 'someuser', GITHUB_TOKEN: v };
    const held = (s: object): string[] => m.held.referencedValues(s, env);
    const places: Array<[string, object]> = [
      ['whole', { env: { API_TOKEN: '${X}' } }], ['whole padded', { headers: { 'X-Api-Key': ' $X ' } }], ['bearer', { headers: { Authorization: 'Bearer ${X}' } }], ['basic', { headers: { authorization: 'basic: ${env:X}' } }], ['flag', { args: ['--token', '${X}'] }], ['flag=', { args: ['--api-key=${X}'] }],
      ['flag in a text', { args: ['-c', 'srv --token "${X}" --fast'] }], ['command', { command: 'srv --token ${X}' }], ['setting', { args: ['run', '-e', 'API_KEY=${X}', 'img'] }], ['header', { args: ['--header', 'Authorization: Bearer ${X}'] }], ['header tight', { args: ['--header', 'Authorization:${X}'] }], ['json', { env: { OPTS: '{"apiKey": "${X}"}' } }],
      ['cookie', { headers: { Accept: 'session=${X}; a=b' } }], ['password', { url: 'https://u:${X}@example.invalid/p' }], ['query', { url: 'https://example.invalid/p?a=1&access_token=${X}' }], ['name', { args: ['${GITHUB_TOKEN}'] }], ['name in a path', { url: 'https://example.invalid/${GITHUB_TOKEN}/mcp' }],
    ];
    for (const [what, s] of places) assert.deepStrictEqual(held(s), [v], `credentialPlaces: ${what}`);
    const key = 'aB3' + hex(9);
    for (const url of ['https://${X}@example.invalid/p', 'https://${X}:@example.invalid', 'https://${X}:x-oauth-basic@example.invalid']) assert.deepStrictEqual(m.held.referencedValues({ url }, { X: key }), [key], `credentialPlaces: user ${url}`);
    assert.deepStrictEqual([m.held.referencedValues({ url: 'https://${X}:@example.invalid' }, { X: 'odd user!' }), m.held.referencedValues({ url: 'https://${X}@example.invalid' }, { X: 'jane.doe' }), m.held.referencedValues({ url: 'https://me:${X}@example.invalid' }, { X: 'postgres' })], [['odd user!'], [], [':postgres@']], 'credentialPlaces: plain users and passwords');
    assert.deepStrictEqual(held({ env: { API_TOKEN: '${USER}' } }), ['API_TOKEN=someuser'], 'credentialPlaces: API_TOKEN=${USER}');
    for (const s of [{ args: ['${X}', '--name', '${X}', '--no-token', '${X}', '--key-file=${X}', '--token', 'a', '${X}', 'token ${X}'] }, { url: 'https://${X}:pw@example.invalid/${X}?page=${X}#${X}' }, { headers: { 'X-Thing': '${X}' } }, { env: { API_TOKEN: '${X}/more' } }]) assert.deepStrictEqual(held(s), [], 'credentialPlaces: not one');
  }],
  // any one scheme word before a whole reference, in a header or an env, and in free text only after an authorization header; the credential of the variable's own `ApiKey <credential>` too
  ['anyScheme', (m) => {
    const c = 'plainvalue'; // not a key: that is held as a part too; so its written form
    const held = (s: object, v: string = c): string[] => m.held.referencedValues(s, { X: v });
    for (const text of ['ApiKey ${X}', 'token ${X}', 'Digest ${X}', 'Api-Key_2: ${X}', ' AWS4-HMAC-SHA256  $X ', 'a'.repeat(32) + ' ${X}']) for (const k of ['Authorization', 'Proxy-Authorization', 'API_TOKEN']) assert.deepStrictEqual(held({ headers: { [k]: text } }), [`${k}=${c}`], `anyScheme: ${k}: ${text}`);
    for (const text of ['my own ${X}', '1x ${X}', 'ApiKey${X}', 'Api.Key ${X}', 'a'.repeat(33) + ' ${X}', 'ApiKey ${X} more']) assert.deepStrictEqual(held({ headers: { Authorization: text } }, 'some words'), [], `anyScheme: not a scheme: ${text}`);
    assert.deepStrictEqual(held({ headers: { 'X-Thing': 'ApiKey ${X}' } }), [], 'anyScheme: an ordinary name');
  }],
  ['anySchemeArgs', (m) => {
    const c = 'cr' + hex(9);
    const held = (...args: string[]): string[] => m.held.referencedValues({ args }, { X: c });
    for (const a of ['Authorization: ApiKey ${X}', 'Proxy-Authorization=Digest ${X}', '{"authorization": "ApiKey ${X}"}', 'Authorization:ApiKey:${X}']) assert.deepStrictEqual(held('--header', a), [c], `anySchemeArgs: ${a}`);
    for (const a of ['use the key ${X}', 'API_KEY=my ${X}', '--token my ${X}', 'authorization with ${X}', 'Authorization: my own ${X}', 'note: see ${X}']) assert.deepStrictEqual(held(a), [], `anySchemeArgs: prose: ${a}`);
  }],
  ['anySchemePart', (m) => {
    const c = 'cr' + hex(9); const v = 'ApiKey ' + c;
    const held = (s: object, x = v): string[] => m.held.referencedValues(s, { X: x, MY_TOKEN: x });
    for (const s of [{ headers: { Authorization: '${X}' } }, { args: ['--header', 'Authorization:${X}'] }, { args: ['--header', 'Authorization: Custom ${X}'] }]) assert.deepStrictEqual(held(s), [v, c], 'anySchemePart');
    assert.deepStrictEqual([m.held.codexReferencedValues({ env_http_headers: { Authorization: 'X' } }, { X: v }), m.held.listedValues([{ headers: { Authorization: v } }], {})], [[v, c], [v, c]], 'anySchemePart: Codex and literals');
    assert.deepStrictEqual([held({ args: ['${MY_TOKEN}'] }), held({ headers: { Authorization: '${X}' } }, 'ApiKey Production'), m.held.credentialPart(v)], [[v, c], ['Authorization=ApiKey Production'], undefined], 'anySchemePart: the name alone, a plain word, other callers');
    assert.deepStrictEqual(m.held.listedValues([{ headers: { Authorization: 'ApiKey ${NONE_DURBAR_T}' } }], {}), [], 'anySchemePart: only a reference');
    assert.deepStrictEqual([held({ headers: { Authorization: 'ApiKey ${X}' } }, '/home/someone/x'), held({ headers: { Authorization: 'ApiKey ${X}' } }, 'https://x.example.invalid/a')], [[], []], 'anySchemePart: a path or an address');
  }],
  // a session id is held only when it looks like a key: the whole value under such a name, the variable's own name, Codex and a literal
  ['sessionIds', (m) => {
    const id = 'a1' + hex(10);
    const forms = (n: string, v: string): string[][] => [m.held.referencedValues({ headers: { [n]: '${X}' } }, { X: v }), m.held.referencedValues({ args: ['${' + n.replace(/-/g, '_') + '}'] }, { [n.replace(/-/g, '_')]: v }), m.held.codexReferencedValues({ env_http_headers: { [n]: 'X' } }, { X: v }), m.held.listedValues([{ headers: { [n]: v } }], {})];
    for (const n of ['X-Session-Id', 'Mcp-Session-Id', 'SESSION_ID', 'sessionId']) assert.deepStrictEqual(forms(n, id), Array(4).fill([id]), `sessionIds: ${n}`);
    for (const [n, v] of [['XDG_SESSION_ID', '3'], ['XDG_SESSION_ID', '1234'], ['SESSION_ID', 'work'], ['SESSION_ID', 'odd value!'], ['PROJECT_ID', id], ['SESSION_ID', '/home/someone/app-2024-build-17']]) assert.deepStrictEqual(forms(n, v), Array(4).fill([]), `sessionIds: not ${n}=${v.slice(0, 5)}`);
    assert.deepStrictEqual([forms('SESSION_NAME', id), forms('DEPLOY_TOKEN_USER', id)], [Array(4).fill([id]), Array(4).fill([id])], 'sessionIds: a public end with a key');
    assert.deepStrictEqual([m.held.referencedValues({ headers: { 'X-Session-Id': 'a/${X}' } }, { X: 'work' }), m.held.referencedValues({ headers: { 'X-Session-Id': 'a/${X}' } }, { X: id })], [[], []], 'sessionIds: a part');
  }],
  // the forms in an error, a tool result and an edit, whole and credential part, through the reader
  ['newFormsHidden', (m) => {
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    const [c, id] = ['cr' + hex(9), 'a1' + hex(10)];
    Object.assign(process.env, { DURBAR_T_ONE: r.T1, DURBAR_T_TWO: r.T2, DURBAR_T_OWN: 'ApiKey ' + c, DURBAR_T_SID: id });
    try {
      r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'http', url: 'https://x.example.invalid', headers: { Authorization: 'ApiKey ${DURBAR_T_ONE}', 'Proxy-Authorization': 'Digest ${DURBAR_T_TWO}', 'X-Api-Key': '${DURBAR_T_OWN}', 'Mcp-Session-Id': '${DURBAR_T_SID}' } } });
      for (const v of [r.T1, r.T2, 'ApiKey ' + c, c, id]) assert.deepStrictEqual(live(m, r, `x ${v} y`), Array(5).fill(`x ${HELD_MARK} y`), 'newFormsHidden');
    } finally { for (const n of ['ONE', 'TWO', 'OWN', 'SID']) delete process.env['DURBAR_T_' + n]; }
  }],
  // the literals of the three lists held whole: a server that echoes only the credential of `ApiKey <credential>`; under an ordinary name it stays shown
  ['claudeSchemeLiteral', (m) => {
    const [c, g] = ['cr' + hex(9), 'gr' + hex(9)];
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    fs.writeFileSync(r.files.claude, JSON.stringify({ mcpServers: { a: { type: 'http', url: 'https://x.example.invalid', headers: { Authorization: 'ApiKey ' + c, 'X-Greeting': 'hello ' + g } } } }));
    assert.deepStrictEqual([live(m, r, `x ${c}`), live(m, r, `x ${g}`), live(m, r, `x ApiKey ${c}`), live(m, r, `x hello ${g}`)], [Array(5).fill(`x ${HELD_MARK}`), Array(5).fill(`x ${g}`), Array(5).fill(`x ${HELD_MARK}`), Array(5).fill(`x ${HELD_MARK}`)], 'claudeSchemeLiteral');
  }],
  ['copilotSchemeLiteral', (m) => {
    const [c, g] = ['cr' + hex(9), 'gr' + hex(9)];
    const r = rig(m, { app: 'copilot' }); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    fs.writeFileSync(r.files.copilot, JSON.stringify({ mcpServers: { a: { type: 'http', url: 'https://x.example.invalid', headers: { 'Proxy-Authorization': 'Digest ' + c, 'X-Greeting': 'hello ' + g } } } }));
    assert.deepStrictEqual([live(m, r, `x ${c}`), live(m, r, `x ${g}`)], [Array(5).fill(`x ${HELD_MARK}`), Array(5).fill(`x ${g}`)], 'copilotSchemeLiteral');
  }],
  // typed: switched on, and switched off for the chat (then only the folder's known values count)
  ['typedSchemeLiteral', (m) => {
    for (const off of [[], ['echo']]) {
      const [c, g] = ['cr' + hex(9), 'gr' + hex(9)];
      const r = rig(m, { off, env: [{ key: 'API_TOKEN', value: 'ApiKey ' + c }, { key: 'GREETING', value: 'hello ' + g }] }); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
      assert.deepStrictEqual([live(m, r, `x ${c}`), live(m, r, `x ${g}`)], [Array(5).fill(`x ${HELD_MARK}`), Array(5).fill(`x ${g}`)], 'typedSchemeLiteral');
    }
  }],
  // what a start sent (a start's error), and the limits of the part
  ['startSchemeLiteral', (m) => {
    const c = 'cr' + hex(9);
    const of = (v: string, k = 'Authorization'): string[] => m.held.heldOfServers({ a: { headers: { [k]: v } } });
    assert.deepStrictEqual([of('ApiKey ' + c), of('ApiKey ' + c, 'X-Greeting')], [['ApiKey ' + c, c], ['ApiKey ' + c]], 'startSchemeLiteral');
    for (const v of ['ApiKey /home/someone/a1', 'ApiKey https://x.example.invalid/a1', 'https://x.example.invalid/a1', 'C:\\Users\\someone1', 'ApiKey Production', 'ApiKey abc1234', 'my own ' + c]) assert.deepStrictEqual(of(v), [v], `startSchemeLiteral: only the whole: ${v.slice(0, 12)}`);
  }],
  // ---- review of PR 2424, round 2: one rule for every source
  // every source x every shape of a credential: hidden alone in an error, a tool result and an edit, whatever the source (one chat per source, with every shape; each secret its own)
  ['everySourceHides', (m) => {
    for (const source of SOURCES) {
      const shapes = credentialShapes();
      const r = feed(m, source, Object.fromEntries(shapes.map(([, name, value]) => [name, value])));
      try {
        for (const [what, name, , secret] of shapes) assert.ok(!JSON.stringify(live(m, r, `x ${secret} y`)).includes(JSON.stringify(secret).slice(1, -1)), `everySourceHides: ${source}, ${what} (${name})`);
        assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill('plain words'), `everySourceHides: ${source}: plain words`);
      } finally { unfeed(); }
    }
  }],
  // every source x every ordinary value: shown, also in a saved note; a typed list holds the whole value it always held, and nothing else
  ['everySourceShows', (m) => {
    const values = ordinaryValues();
    for (const source of SOURCES) {
      const r = feed(m, source, Object.fromEntries(values.map(([name, value]) => [name, value])));
      try {
        const typed = (name: string): boolean => source === 'typed' || source === 'typedOff' || source === 'claude' || (source === 'copilot' && (m.held.nameKind(name) === 'strong' || name.startsWith('PROMPT') || name === 'SCHEMA')); // whole values, as on `main`
        const known = [...r.store.knownSecretValues(r.ws), ...r.mcp.maskValuesFor('s1')];
        for (const [name, value, said] of values) {
          const text = typed(name) || value.includes('://') ? said : `${said} ${value}`; // an address with a plain password reads `:postgres@` hidden, so only its words are said
          assert.deepStrictEqual([...live(m, r, text), maskNoteText(text, known).text], Array(6).fill(text), `everySourceShows: ${source}, ${name}=${value.slice(0, 20)}`);
        }
        const whole = new Set(values.filter(([k, v]) => typed(k) || v.includes('://')).map(([, v]) => v));
        assert.deepStrictEqual(known.filter((x) => !whole.has(x) && !/^:.*@$|^\w+=/.test(x) && ![...whole].some((w) => /^token:/i.test(w) && w.endsWith(x))), [], `everySourceShows: ${source}: only whole values and written forms`);
      } finally { unfeed(); }
    }
  }],
  // finding 1, as reported: the secret with other text around it
  ['insideTypedValues', (m) => {
    const [t, pw, key] = ['tk' + hex(9), 'pw' + hex(9), 'ky' + hex(9)];
    const vals = m.held.mcpSecretValues({ a: { env: { OPENAPI_MCP_HEADERS: JSON.stringify({ Authorization: 'Bearer ' + t }), DATABASE_URL: `postgres://app:${pw}@db.example.invalid/x`, API_BASE: `https://x.example.invalid/v1?api_key=${key}` } } });
    assert.deepStrictEqual([`401 ${t}`, `postgres://app:${pw}@db.example.invalid:5432/x`, `https://x.example.invalid/v2/items?api_key=${key}`].map((x) => hideHeld(x, vals)), [`401 ${HELD_MARK}`, `postgres://app:${HELD_MARK}@db.example.invalid:5432/x`, `https://x.example.invalid/v2/items?api_key=${HELD_MARK}`], 'insideTypedValues');
  }],
  // R1: the places in a value and in args, url and command
  ['textPlaces', (m) => {
    const c = 'cr' + hex(8);
    const of = (v: string): string[] => m.held.listedValues([{ env: { PLAIN: v } }], {});
    for (const v of [`{"a":{"apiKey":"${c}"}}`, `[{"name":"X-Api-Key","value":"${c}"}]`, `["--token","${c}"]`, `{"h":"Bearer ${c}"}`, `{"x":"{\\"password\\":\\"${c}\\"}"}`, `Server=db;Password=${c};User=me`, `X-Api-Key: ${c}`, `Authorization: ApiKey ${c}`, `env=API_KEY=${c}`, `see https://u:${c}@x.example.invalid/ here`, `password="${c}"`, `https://x.example.invalid/cb#access_token=${c}`]) assert.ok(of(v).includes(c), `textPlaces: ${v.replace(c, '...')}`);
    for (const v of [`{"name":"${c}"}`, `user=${c}`, `see ${c}`, '{"token":"${X}"}', 'token=${X}', 'password: see']) assert.deepStrictEqual(of(v), [], `textPlaces: not one: ${v.replace(c, '...')}`);
    const args = (...a: string[]): string[] => m.held.listedValues([{ args: a } as never], {});
    assert.deepStrictEqual([args('--token', c), args('--api-key=' + c), args('-e', 'API_KEY=' + c), args('--no-token', c), args('--name', c), args('--token', '${X}'), args('--max-tokens', '4096')], [[c], [c], [c], [], [], [], []], 'textPlaces: args');
    assert.deepStrictEqual([m.held.listedValues([{ url: 'https://x.example.invalid/?token=' + c } as never], {}), m.held.codexReferencedValues({ url: 'https://x.example.invalid/?token=' + c, args: ['--token', c + 'b'] }, {})], [[c], [c, c + 'b']], 'textPlaces: url and Codex');
  }],
  // finding 2: a base64 key that starts with `/` is no path, over many random keys; a path is one
  ['slashKeys', (m) => {
    let lost = 0;
    for (let i = 0; i < 600; i++) { const k = '/' + randomBytes(30).toString('base64').slice(0, 39); if (!m.held.referencedValues({ env: { AWS_SECRET_ACCESS_KEY: '${X}' } }, { X: k }).includes(k)) lost++; }
    assert.strictEqual(lost, 0, 'slashKeys');
    const of = (v: string): string[] => m.held.referencedValues({ env: { PASSWORD: '${X}' } }, { X: v });
    for (const v of ['~/' + 'aB3dE5g' + 'H9mN1', './' + 'aB3dE5g' + 'H9', '/aBcD/xy' + 'Zt/QwEr']) assert.deepStrictEqual(of(v), [v], 'slashKeys: held');
    for (const v of ['/home/someone/.config/gcloud/adc.json', '~/.ssh/id_ed25519', 'C:\\Users\\someone\\MyApp', '/usr/bin:/home/someone/bin', '../keys/README']) assert.deepStrictEqual(of(v), [], `slashKeys: a path: ${v}`);
  }],
  // round 3, finding 1: images and flags in args, and the pairs of a text, in both directions
  ['pairPlaces', (m) => {
    const c = 'cr' + hex(9);
    const args = (...a: string[]): string[] => m.held.listedValues([{ args: a } as never], {});
    for (const a of [['run', '-i', 'ghcr.io/acme/mcp-token:latest'], ['acme/mcp-onepassword:latest'], ['acme/api-token:stable'], ['ghcr.io/acme/vault-secret:v2beta1'], ['--set-secrets=API=api-key:latest'], ['--require-token', 'server.js'], ['--with-credentials', 'include'], ['acme/api-token:' + c], ['me@token:' + c]]) {
      const text = 'latest stable v2beta1 server.js include api-key:latest acme/api-token:stable';
      const vals = args(...a);
      assert.deepStrictEqual([hideHeld(text, vals), maskNoteText(text, vals).text, vals.includes(c)], [text, text, false], `pairPlaces: ${a.join(' ').replace(c, '...')}`);
    }
    for (const a of [['-H', `X-Extra: Api-Key: ${c}`], ['--header', `Token: ${c}`], ['-e', `API_KEY=${c}`]]) assert.deepStrictEqual(args(...a), [c], `pairPlaces: ${a[1].replace(c, '...')}`);
    const of = (v: string): string[] => m.held.listedValues([{ env: { PLAIN: v } }], {});
    assert.deepStrictEqual([of(`auth:\n  token: ${c}`), of(`token:\n  ${c}\n`), of(`token:\n${c}`)], [[c], [c], []], 'pairPlaces: lines');
  }],
  // round 3, findings 3 and 5, and P1: what is ordinary
  ['ordinaryWords', (m) => {
    const of = (v: string): string[] => m.held.listedValues([{ env: { SIGNING_KEY: v } }], {});
    for (const v of ['cl100k_base', 'X-Api-Key', 'my-gcp-project-123', 'packages/app', '@acme/auth', 'acme/auth:1.2', 'jane@example.invalid', 'created:desc', 'Jane Doe', 'Ctrl+K', 'GPIO17', '[PAD]', 'a-'.repeat(40)]) assert.deepStrictEqual(of(v), [], `ordinaryWords: ${v}`);
    for (const v of ['AB12C-DE34F-' + 'GH56J-KL78M', 'ABCD-EFGH-' + 'JK12-MNPQ', 'a1b2-' + 'c3d4', 'a-'.repeat(40) + 'b']) assert.deepStrictEqual(of(v), [v], `ordinaryWords: held: ${v.slice(0, 12)}`);
    assert.deepStrictEqual([m.held.listedValues([{ env: { DB_PASSWORD: 'postgres' } }], {}), m.held.referencedValues({ env: { DB_PASSWORD: '${X}' } }, { X: 'changeit' }), m.held.mcpSecretValues({ a: { env: { DB_PASSWORD: 'postgres' } } }), m.held.copilotListValues([{ env: { DB_PASSWORD: 'postgres' } }])], [['DB_PASSWORD=postgres'], ['DB_PASSWORD=changeit'], ['postgres'], ['postgres']], 'ordinaryWords: the written form, and the typed lists');
    assert.strictEqual(hideHeld('DB_PASSWORD=postgres runs postgres', ['DB_PASSWORD=postgres']), `${HELD_MARK} runs postgres`, 'ordinaryWords: only the written form');
  }],
  // round 4: a made password under a strong name, in every written place; the same under a loose name, and plain words under a strong one, are words
  ['madePasswords', (m) => {
    const of = (k: string, v: string): string[] => m.held.listedValues([{ env: { [k]: v } }], {});
    for (const v of [letters(16), letters(16).toUpperCase(), [4, 4, 4, 4].map(letters).join(' '), [4, 4, 4, 4].map(letters).join('-'), '482913', 'pin 4829' + '13', 'k8x2' + 'm9q4', 'k8x2-' + 'm9q4', 'k8x2-' + 'mnop', '4abc' + 'defg', 'ab12' + 'cdef', 'Winter' + '24']) assert.deepStrictEqual(of('DB_PASSWORD', v), [v], `madePasswords: ${v.length} characters`);
    for (const v of ['hunter2', 'cl100k', 'changeit', 'postgres16', 'hunter22', 'cl100k_base', 'utf8mb4_bin', 'my-gcp-project-123', 'X-Api-Key', '2024-12-27', 'sha256', letters(15), 'beta-2024', '12345', 'v2beta1', 'Winter-2024']) assert.deepStrictEqual(of('DB_PASSWORD', v), [`DB_PASSWORD=${v}`], `madePasswords: ordinary: ${v}`);
    for (const v of ['ab12' + 'cdef', 'utf8mb4_bin', '2024-12-27', 'sha256', 'OAuth2', 'MyAppDb2', letters(16), letters(20), '482913', 'Sesión', 'größer', 'gro' + '\u0308' + 'ßer', 'don’t', "don't", '東京', '********']) assert.deepStrictEqual(of('SIGNING_KEY', v), [], `madePasswords: loose: ${v}`);
    for (const v of [letters(21), 'a1b' + '2024']) assert.deepStrictEqual(of('SIGNING_KEY', v), v.length > 20 ? [v] : [], 'madePasswords: loose, the length of a word');
    assert.deepStrictEqual([m.held.codexReferencedValues({ bearer_token_env_var: 'X' }, { X: 'k8x2' + 'm9q4' }), of('API_TOKEN', 'Bearer word'), of('AUTH_HEADER_B_SECRET', 'Bearer ' + 'k8x2' + 'm9q4')], [['k8x2' + 'm9q4'], ['Bearer word'], ['Bearer ' + 'k8x2' + 'm9q4', 'k8x2' + 'm9q4']], 'madePasswords: bearer');
  }],
  ['madeKeysEverywhere', (m) => {
    const N = 'abcdefghijklmnopqrstuvwxyz0123456789'; const mixed = (n: number): string => { for (;;) { const v = Array.from(randomBytes(n), (b) => N[b % 36]).join(''); if (/\d[a-z]/.test(v)) return v; } };
    const digits = (n: number): string => Array.from(randomBytes(n), (b) => String(b % 10)).join('');
    const kinds: Record<string, () => string> = { 'letters 16': () => letters(16), 'capitals 16': () => letters(16).toUpperCase(), 'letters 24': () => letters(24), 'app password': () => [4, 4, 4, 4].map(letters).join(' '), 'app password, hyphens': () => [4, 4, 4, 4].map(letters).join('-'), 'digits 6': () => digits(6), 'digits 10': () => digits(10), 'mixed 8': () => mixed(8), 'mixed 12': () => mixed(12), 'mixed 4-4': () => { const v = mixed(8); return v.slice(0, 4) + '-' + v.slice(4); } };
    const places: Record<string, (v: string) => string[]> = {
      typed: (v) => m.held.mcpSecretValues({ a: { env: { DB_PASSWORD: v } } }), copilot: (v) => m.held.copilotListValues([{ env: { DB_PASSWORD: v } }]), listed: (v) => m.held.listedValues([{ env: { DB_PASSWORD: v } }], {}), codex: (v) => m.held.codexReferencedValues({ env: { DB_PASSWORD: v } }, {}), reference: (v) => m.held.referencedValues({ env: { DB_PASSWORD: '${X}' } }, { X: v }),
      name: (v) => m.held.referencedValues({ args: ['${DB_PASSWORD}'] }, { DB_PASSWORD: v }), argument: (v) => m.held.listedValues([{ args: ['--password', v] } as never], {}), json: (v) => m.held.mcpSecretValues({ a: { env: { H: JSON.stringify({ password: v }) } } }), pair: (v) => m.held.listedValues([{ env: { H: `password="${v}"` } }], {}), url: (v) => m.held.listedValues([{ env: { H: `postgres://u:${encodeURIComponent(v)}@db.example.invalid` } }], {}),
    };
    for (const [kind, make] of Object.entries(kinds)) for (let i = 0; i < 50; i++) { const v = make(); for (const [place, held] of Object.entries(places)) assert.ok(held(v).includes(v), `madeKeysEverywhere: ${kind}, ${place}`); }
  }],
  // acceptance c of round 3: random keys in every place; the share that is lost (over many more keys: base64, hex and UUID under 0.2%, base64url of 16 bytes 0.2%, license keys 0.5%)
  ['randomKeys', (m) => {
    const C = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'; const pick = (n: number): string => Array.from(randomBytes(n), (b) => C[b % 36]).join('');
    const kinds: Record<string, () => string> = {
      base64: () => randomBytes(32).toString('base64'), 'base64, 40': () => randomBytes(30).toString('base64'), 'slash base64': () => '/' + randomBytes(30).toString('base64').slice(0, 39), base64url: () => randomBytes(32).toString('base64url'), 'base64url, 16 bytes': () => randomBytes(16).toString('base64url'),
      hex: () => hex(16), 'hex, 8 bytes': () => hex(8), uuid: () => randomUUID(), 'license 4x4': () => [4, 4, 4, 4].map(pick).join('-'), 'license 4x5': () => [5, 5, 5, 5].map(pick).join('-'),
    };
    const places: Record<string, (v: string) => string[]> = {
      typed: (v) => m.held.mcpSecretValues({ a: { env: { API_SECRET: v } } }), copilot: (v) => m.held.copilotListValues([{ env: { SIGNING_KEY: v } }]), listed: (v) => m.held.listedValues([{ env: { SIGNING_KEY: v } }], {}), codex: (v) => m.held.codexReferencedValues({ http_headers: { 'X-Api-Key': v } }, {}),
      reference: (v) => m.held.referencedValues({ env: { API_SECRET: '${X}' } }, { X: v }), argument: (v) => m.held.listedValues([{ args: ['--api-key', v] } as never], {}), part: (v) => m.held.referencedValues({ env: { API_KEY: 'p-${X}' } }, { X: v }), session: (v) => m.held.listedValues([{ headers: { 'X-Session-Id': v } }], {}),
      user: (v) => m.held.listedValues([{ env: { REPO: `https://${encodeURIComponent(v)}@x.example.invalid` } }], {}), json: (v) => m.held.mcpSecretValues({ a: { env: { H: JSON.stringify({ api_key: v }) } } }),
    };
    const N = 300;
    for (const [kind, make] of Object.entries(kinds)) {
      let lost = 0;
      for (let i = 0; i < N; i++) { const v = make(); for (const held of Object.values(places)) if (!held(v).includes(v)) lost++; }
      const share = lost / (N * Object.keys(places).length);
      assert.ok(share <= (kind.startsWith('license') ? 0.03 : 0.02), // the limits leave room for chance: 300 keys
         `randomKeys: ${kind}: ${(100 * share).toFixed(1)}% lost`);
    }
  }],
  ['lettersKey', (m) => { const k = 'aBcDxYqW' + 'zTrEpLmN'; assert.deepStrictEqual(m.held.listedValues([{ headers: { 'X-Session-Id': k } }], {}), [k], 'lettersKey'); }],
  ['plusSegment', (m) => { const k = '/abcdef+' + 'ghijkl/mnop'; assert.deepStrictEqual([m.held.listedValues([{ env: { API_SECRET: k + '!' } }], {}), m.held.listedValues([{ env: { API_SECRET: '/abcdef/ghijkl/mnop!' } }], {})], [[k + '!'], []], 'plusSegment'); }],
  // acceptance b of round 3: ordinary servers hide nothing in ordinary text, from any source
  ['corpusShown', (m) => {
    const root = path.join(__dirname, '..', '..');
    const corpus = ['README.md', 'AGENTS.md', 'CONTRIBUTING.md', 'docs/agent-notes.md', 'src/main/mcpstore.ts', 'src/main/mcpipc.ts', 'src/shared/mcp.ts', 'src/renderer/screens.js', 'package.json'].map((f) => fs.readFileSync(path.join(root, f), 'utf8').slice(0, 60_000)).concat([
      'La sesión empieza cuando añades el valor. No escribas la contraseña en el chat: el administrador la guarda. Usa OAuth2 o Auth0, y Base64 solo para imágenes. Reunión del Sprint24: ********.',
      'Das Passwort muss größer als acht Zeichen sein. Für die Prüfung genügt ein Schlüssel; Müller öffnet die Sitzung mit OAuth2 oder Auth0. Base64 ist keine Verschlüsselung. Don’t share it: ****.',
    ]);
    const env = { ...Object.fromEntries(ordinaryValues().map(([k, v]) => [k, v])), POSTGRES_PASSWORD: 'postgres', NODE_ENV: 'test', PORT: '3000', DATABASE_URL: 'postgres://postgres:postgres@localhost:5432/app', AUTH_HEADER: 'Bearer token', GOOGLE_APPLICATION_CREDENTIALS: '/home/someone/.config/gcloud/adc.json', AWS_ACCESS_KEY_ID: 'example', HOOKS: 'pre-commit', AUTH_KIND: 'OAuth2', KEY_FORMAT_B: 'Base64', OLD_PASSWORD: '****', NOTE: 'Password: größer als acht. Token: añade el valor. Secret: don’t share it. Clave: ********' };
    const servers = [{ command: 'docker', args: ['run', '-i', '--rm', '-e', 'POSTGRES_PASSWORD=postgres', '--env', 'API_TOKEN', '--require-token', 'ghcr.io/acme/mcp-token:latest', 'server'], env }, { url: 'https://x.example.invalid/mcp?token=test', headers: { 'X-Api-Key': 'test', Accept: 'application/json' } }];
    const whole = new Set(Object.values(env).concat(['test', 'application/json']));
    const vars = Object.fromEntries(Object.entries(env).map(([k, v]) => ['V_' + k, v]));
    const sources: Record<string, string[]> = {
      listed: m.held.listedValues(servers as never, {}), codex: m.held.codexReferencedValues({ ...servers[0], http_headers: servers[1].headers }, {}), reference: m.held.referencedValues({ env: Object.fromEntries(Object.keys(env).map((k) => [k, '${V_' + k + '}'])), args: Object.keys(vars).flatMap((k) => [/[A-Z][a-z]+\d/.test(vars[k]) ? '--session' : '--token', '${' + k + '}']) } as never, vars),
      typed: m.held.mcpSecretValues(Object.fromEntries(servers.entries()) as never).filter((v) => !whole.has(v)), copilot: m.held.copilotListValues(servers as never).filter((v) => !whole.has(v)),
    };
    for (const [source, vals] of Object.entries(sources)) for (const [i, text] of corpus.entries()) {
      const forms = vals.filter((v) => text.includes(v)); // a written form that the text really has (`POSTGRES_PASSWORD=postgres`) would be hidden by decision: the corpus has none
      assert.deepStrictEqual([forms, hideHeld(text, vals) === text], [[], true], `corpusShown: ${source}, text ${i}`);
    }
  }],
  // round 5 (Vikram): an ordinary password after a flag is hidden as written, from a reference and from a literal
  ['flagForms', (m) => {
    const pw = 'change' + 'it';
    const said = [`--password ${pw}`, `--password=${pw}`];
    const held: Record<string, string[]> = {
      argument: m.held.listedValues([{ args: ['--password', pw] } as never], {}),
      joined: m.held.listedValues([{ args: ['--password=' + pw] } as never], {}),
      inText: m.held.listedValues([{ env: { PLAIN: 'db --password=' + pw } }], {}),
      typed: m.held.mcpSecretValues({ a: { env: {}, args: ['--password', pw] } } as never),
      reference: m.held.referencedValues({ args: ['--password', '${X}'] }, { X: pw }),
      referenceJoined: m.held.referencedValues({ args: ['--password=${X}'] }, { X: pw }),
      referenceInText: m.held.referencedValues({ command: 'db --password ${X}' }, { X: pw }),
    };
    for (const [from, vals] of Object.entries(held)) for (const s of said) assert.strictEqual(hideHeld(`ran db ${s} and failed`, vals), `ran db ${HELD_MARK} and failed`, `flagForms: ${from}, ${s}`);
    assert.deepStrictEqual(m.held.listedValues([{ args: ['-token', pw] } as never], {}), [`token=${pw}`, `-token ${pw}`, `-token=${pw}`], 'flagForms: the dashes as written');
    assert.deepStrictEqual(m.held.listedValues([{ args: ['--password', '--verbose'] } as never], {}), ['password=--verbose'], 'flagForms: the next argument is a flag');
    assert.deepStrictEqual(m.held.listedValues([{ args: ['--user', pw, '--mode=' + pw] } as never], {}), [], 'flagForms: an ordinary name');
  }],
  // round 5: a dashed `--pwd` is a password flag; the variable `PWD` stays ordinary
  ['pwdFlag', (m) => {
    const pw = 'change' + 'it';
    const forms = [`pwd=${pw}`, `--pwd ${pw}`, `--pwd=${pw}`];
    const held = [
      m.held.listedValues([{ args: ['--pwd', pw] } as never], {}),
      m.held.listedValues([{ args: ['--pwd=' + pw] } as never], {}),
      m.held.referencedValues({ args: ['--pwd', '${X}'] }, { X: pw }),
      m.held.listedValues([{ env: { PLAIN: JSON.stringify(['--pwd', pw]) } }], {}),
    ];
    for (const vals of held) assert.deepStrictEqual([...vals].sort(), [...forms].sort(), 'pwdFlag');
    const made = 'k8x2' + 'm9q4';
    assert.ok(m.held.listedValues([{ args: ['--pwd', made] } as never], {}).includes(made), 'pwdFlag: a made password');
    const word = 'some' + 'folder';
    assert.deepStrictEqual([m.held.listedValues([{ env: { PWD: word } }], {}), m.held.referencedValues({ args: ['${PWD}'], env: { PWD: '${PWD}' } }, { PWD: word }), m.held.referencedValues({ args: ['--pwd', '${PWD}'] }, { PWD: '/home/someone/work' })], [[], [], []], 'pwdFlag: the variable');
  }],
  // round 5 (Vikram): a passphrase under a strong name, in a URL's password or in a bearer variable is held alone
  ['passphrases', (m) => {
    const p = ['correct', 'horse', 'battery', 'staple'].join(' ');
    const held: Record<string, string[]> = {
      env: m.held.listedValues([{ env: { DB_PASSPHRASE: p } }], {}),
      argument: m.held.listedValues([{ args: ['--password', p] } as never], {}),
      url: m.held.referencedValues({ url: 'https://u:${X}@x.example.invalid' }, { X: p }),
      urlLiteral: m.held.listedValues([{ url: `https://u:${encodeURIComponent(p)}@x.example.invalid` } as never], {}),
      bearer: m.held.codexReferencedValues({ bearer_token_env_var: 'X' }, { X: p }),
      reference: m.held.referencedValues({ env: { API_TOKEN: '${X}' } }, { X: p }),
      two: m.held.listedValues([{ env: { DB_PASSWORD: p } }], {}),
    };
    for (const [from, vals] of Object.entries(held)) assert.strictEqual(hideHeld(`bad passphrase "${p}", retry`, vals), `bad passphrase "${HELD_MARK}", retry`, `passphrases: ${from}`);
    const alone = (name: string, v: string): boolean => m.held.listedValues([{ env: { [name]: v } }], {}).includes(v);
    assert.deepStrictEqual([alone('DB_PASSWORD', 'correct horse')], [true], 'passphrases: two words');
    assert.deepStrictEqual([alone('NOTE', p), alone('SESSION_NAME', p)], [false, false], 'passphrases: another name');
    assert.deepStrictEqual([alone('API_TOKEN', 'ApiKey Production'), alone('API_TOKEN', '**** ****')], [false, false], 'passphrases: one word');
    assert.deepStrictEqual([alone('API_TOKEN', 'my keys/the file'), alone('API_TOKEN', 'my keys\\the file')], [false, false], 'passphrases: a path');
  }],
  // round 5 (Paco): a long run of digits is not part of a word
  ['longDigits', (m) => {
    const values = ['deadbeefcafe' + 'babe1234', 'tufeee' + '94699685685116', 'sk' + '1234567890'.repeat(4), 'AKIAZZZZ' + '12345678901234'];
    for (const v of values) for (const name of ['X-Key', 'SIGNING_KEY']) assert.deepStrictEqual([m.held.listedValues([{ env: { [name]: v } }], {}), m.held.copilotListValues([{ env: { [name]: v } }])], [[v], [v]], `longDigits: ${name}=${v.slice(0, 8)}`);
  }],
  // round 5: a long word with 3 digits is a word under a loose name
  ['threeDigits', (m) => assert.deepStrictEqual(m.held.listedValues([{ env: { SIGNING_KEY: 'serviceaccount' + '123' } }], {}), [], 'threeDigits')],
  // spec 019 T726: events before `agents.set` (a first start): the error texts of an unknown agent fail closed; known, they are as sent with the values hidden
  ['unknownErrorClosed', (m) => {
    const r = rig(m, {});
    const events = (): unknown[] => [{ type: 'status', status: 'error', intent: 'k ' + r.V }, { type: 'subagent', phase: 'failed', error: 'k ' + r.V }, { type: 'remote', on: false, reason: 'k ' + r.V }]
      .map((x) => { const e = m.held.hideHeldInEvent({ ...x, sessionId: 's1' }, (id) => r.held.of(id), (id) => r.held.ofError(id)) as { intent?: string; error?: string; reason?: string }; return e.intent ?? e.error ?? e.reason; });
    assert.deepStrictEqual(events(), Array(3).fill(HELD_UNCHECKED_NEUTRAL), 'unknownErrorClosed: before agents.set');
    r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.deepStrictEqual(events(), Array(3).fill('k ' + HELD_MARK), 'unknownErrorClosed: a known agent');
  }],
  // round 5 (Paco): a resumed chat whose app may bring a saved server back: its live texts close while a value of the folder cannot be read
  ['resumedUnread', (m) => {
    for (const app of ['copilot', 'codex', 'claude'] as const) {
      const shut = app !== 'claude';
      const restored = rig(m, { refuse: true, app }); restored.agents.set('s1', restored.agent); restored.mcp.optionsFor('s1', { agent: restored.agent, sessionId: 's1' });
      const previous = rig(m, { refuse: true, app }); previous.mcp.optionsFor('', { agent: previous.agent, sessionId: 's1' }); previous.agents.set('s1', previous.agent);
      const fresh = rig(m, { refuse: true, app }); fresh.agents.set('s1', fresh.agent); fresh.mcp.optionsFor('s1');
      for (const [how, r] of Object.entries({ restored, previous })) assert.deepStrictEqual(live(m, r, 'k ' + r.V), Array(5).fill(shut ? HELD_UNCHECKED_NEUTRAL : 'k ' + r.V), `resumedUnread: ${app}, ${how}`);
      assert.deepStrictEqual(live(m, fresh, 'k ' + fresh.V), Array(5).fill('k ' + fresh.V), `resumedUnread: ${app}, a new chat`);
      // the events that are no MCP text: an error's words close with the rest, the activity line does not
      const events = (r: Rig, t: string): unknown[] => [{ type: 'status', status: 'error', intent: t }, { type: 'status', status: 'working', intent: t }, { type: 'subagent', error: t }, { type: 'remote', reason: t }]
        .map((x) => { const e = m.held.hideHeldInEvent({ ...x, sessionId: 's1' }, (id) => r.held.of(id), (id) => r.held.ofError(id)) as { intent?: string; error?: string; reason?: string }; return e.intent ?? e.error ?? e.reason; });
      for (const [how, r] of Object.entries({ restored, previous })) assert.deepStrictEqual(events(r, 'k ' + r.V), shut ? [HELD_UNCHECKED_NEUTRAL, 'k ' + r.V, HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL] : Array(4).fill('k ' + r.V), `resumedUnread: ${app}, ${how}, events`);
      assert.deepStrictEqual(events(fresh, 'k ' + fresh.V), Array(4).fill('k ' + fresh.V), `resumedUnread: ${app}, a new chat, events`);
      restored.store.remove(restored.ws, 'echo');
      assert.deepStrictEqual(live(m, restored, 'plain words'), Array(5).fill('plain words'), `resumedUnread: ${app}, removed`);
      const known = rig(m, { app }); known.agents.set('s1', known.agent); known.mcp.optionsFor('s1', { agent: known.agent, sessionId: 's1' });
      assert.deepStrictEqual(live(m, known, 'k ' + known.V), Array(5).fill('k ' + HELD_MARK), `resumedUnread: ${app}, a value that can be read`);
    }
    const caps = (file: string, name: string): boolean | undefined => (require(path.join(DIR, '..', 'adapters', file)) as Record<string, { resumeLoadsOnlyGivenMcp?: boolean }>)[name].resumeLoadsOnlyGivenMcp;
    assert.deepStrictEqual([caps('claude.js', 'CLAUDE_CAPABILITIES'), caps('copilot.js', 'COPILOT_CAPABILITIES'), caps('codex.js', 'CODEX_CAPABILITIES')], [true, undefined, undefined], 'resumedUnread: who says so');
    const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
    assert.ok(main.includes('const earlier = a.resumeLast ? a.id : undefined;') && main.includes('...startOptionsFor(a, earlier), ...(resume ?'), 'resumedUnread: a restored chat is named to the start');
    const failed = { type: 'status', sessionId: 's1', status: 'error', intent: 'bad ' + HELD } as unknown as AgentEvent;
    const sent = m.args.createOutward({ of: () => [], ofMcp: () => [], ofError: throwing })(failed) as unknown as { intent: string };
    assert.ok(main.includes('const outward = createOutward(held);') && !sent.intent.includes(HELD), 'resumedUnread: the window gets the closing reader');
  }],
  // round 5: a joined argument is one name and value, blanks and all; `+` in a query is a blank
  ['joinedArgs', (m) => {
    const p = ['correct', 'horse', 'battery', 'staple'].join(' ');
    for (const args of [['--password=' + p], ['-e', 'DB_PASSWORD=' + p], ['--password="' + p + '"']]) for (const [from, vals] of Object.entries({ listed: m.held.listedValues([{ args } as never], {}), typed: m.held.mcpSecretValues({ a: { env: {}, args } } as never) })) assert.strictEqual(hideHeld(`bad ${p}, retry`, vals), `bad ${HELD_MARK}, retry`, `joinedArgs: ${from}, ${args[0].slice(0, 6)}`);
    assert.deepStrictEqual(m.held.listedValues([{ args: ['--note=' + p, 'MODE=two words', '--require-token=true'] } as never], {}), [], 'joinedArgs: other names');
    const plus = p.replace(/ /g, '+');
    for (const [from, vals] of Object.entries({ argument: m.held.listedValues([{ args: ['https://x.example.invalid/?password=' + plus] } as never], {}), env: m.held.listedValues([{ env: { PLAIN: 'https://x.example.invalid/?password=' + plus } }], {}), url: m.held.listedValues([{ url: 'https://x.example.invalid/?password=' + plus } as never], {}) })) assert.deepStrictEqual([plus, p].map((x) => hideHeld(`got ${x}.`, vals)), [`got ${HELD_MARK}.`, `got ${HELD_MARK}.`], `joinedArgs: query, ${from}`);
  }],
  // round 5: an extra that a start skips (switched off, not trusted) has no say on a resumed chat
  ['unreadSkipped', (m) => {
    const of = (change: (rec: Record<string, unknown>) => void): unknown[] => {
      const r = rig(m, { app: 'codex', stored: (rec) => { rec.env = [{ key: 'API_KEY', unread: true }]; change(rec); } }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1', { agent: r.agent, sessionId: 's1' });
      return live(m, r, 'plain words');
    };
    assert.deepStrictEqual(of(() => undefined), Array(5).fill(HELD_UNCHECKED_NEUTRAL), 'unreadSkipped: enabled and trusted');
    assert.deepStrictEqual(of((rec) => { rec.enabled = false; }), Array(5).fill('plain words'), 'unreadSkipped: switched off');
    assert.deepStrictEqual(of((rec) => { delete rec.trust; }), Array(5).fill('plain words'), 'unreadSkipped: not trusted');
  }],
  // finding 6: a reference that is a part
  ['partReference', (m) => {
    const k = 'aB3' + hex(9);
    const of = (s: object, x = k): string[] => m.held.referencedValues(s, { X: x, DEPLOY_TOKEN_USER: x });
    for (const s of [{ env: { API_KEY: 'pre-${X}' } }, { headers: { Authorization: 'Basic ${U}:${X}' } }, { headers: { Cookie: 'sid=${X}; a=b' } }, { args: ['${DEPLOY_TOKEN_USER}'] }]) assert.deepStrictEqual(of(s), [k], 'partReference');
    assert.deepStrictEqual([of({ env: { API_KEY: '${X}/x' } }, '/home/someone1234567/app-2024'), of({ env: { API_KEY: 'pre-${X}' } }, 'my-gcp-project-123'), of({ env: { PLAIN: 'pre-${X}' } })], [[], [], []], 'partReference: not one');
  }],
  // finding 7: a value with no saved copy is unread after a restart: no secret store, one that is gone, one that fails; in this run it is known
  ['noSecretStore', (m) => {
    for (const noStore of ['none', 'gone', 'encrypt'] as const) {
      const r = rig(m, { noStore }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
      assert.deepStrictEqual([...live(m, r, 'x ' + r.V), past(m, r, 'x ' + r.V)], [...Array(5).fill('x ' + r.V), HELD_UNCHECKED_NEUTRAL], `noSecretStore: ${noStore}`);
      assert.ok(!fs.readFileSync(path.join(r.root, 'mcp.json'), 'utf8').includes(r.V), 'noSecretStore: no value on disk');
      assert.ok(r.store.upsert(r.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env: [{ key: 'API_KEY', value: r.T1 }] }, 'echo').ok, 'noSecretStore: saved');
      assert.deepStrictEqual([...live(m, r, 'x ' + r.T1), past(m, r, 'x ' + r.T1)], Array(6).fill('x ' + HELD_MARK), 'noSecretStore: entered again');
    }
    const empty = rig(m, { noStore: 'none', env: [{ key: 'API_KEY', value: '' }] }); empty.agents.set('s1', empty.agent);
    assert.deepStrictEqual([...live(m, empty, 'plain words'), past(m, empty, 'plain words')], Array(6).fill('plain words'), 'noSecretStore: an empty value is known');
  }],
  // finding 8: the two texts that say a value is missing say what to do
  ['rowSaysWhatToDo', (m) => {
    const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    const screens = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'screens.js'), 'utf8');
    const code = /\$\{v\.needsSecrets\?('<span class="mtag warn" title=".*?needs secrets<\/span>'):''\}/.exec(screens)?.[1] ?? "''";
    const row = (r: Rig): string => { const v = r.store.list(r.ws)[0]; return v.needsSecrets ? (new Function('v', 'return ' + code) as (x: unknown) => string)(v) : ''; };
    const title = row(r);
    assert.ok(/earlier sessions hide details/.test(title), 'rowSaysWhatToDo: unread');
    // never saved, so nothing earlier had it; and an empty value known in this run is not missing
    const never = rig(m, { env: [{ key: 'API_KEY', value: '' }] });
    assert.ok(/Enter them again/.test(row(never)) && !/earlier sessions/.test(row(never)), 'rowSaysWhatToDo: not unread');
    assert.ok(never.store.upsert(never.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env: [{ key: 'API_KEY', value: '' }] }, 'echo').ok && row(never) === '', 'rowSaysWhatToDo: empty and known');
    for (const t of [title, r.store.forSession(r.ws).skipped[0].reason]) assert.ok(/nter them again/.test(t) && /remove or switch off the server/.test(t), `rowSaysWhatToDo: ${t}`);
  }],
  // finding 9: too much text to read for parts fails closed, for every source and at a start; and a text is read once
  ['tooMuchText', (m) => {
    const many = (n: number): Record<string, string> => Object.fromEntries(Array.from({ length: n }, (_x, i) => ['PLAIN' + i, 'v' + i + ' ' + 'word '.repeat(800)]));
    const t0 = process.cpuUsage();
    for (const source of ['claude', 'copilot', 'mcpjson', 'codex'] as const) {
      const r = feedEnv(m, source, many(200));
      assert.deepStrictEqual([...live(m, r, 'plain words'), past(m, r, 'plain words')], Array(6).fill(HELD_UNCHECKED_NEUTRAL), `tooMuchText: ${source}`);
    }
    assert.ok(process.cpuUsage(t0).user / 1000 < 3000, 'tooMuchText: not read');
    const typed = rig(m, { env: Object.entries(many(40)).map(([key, value]) => ({ key, value })) }); typed.agents.set('s1', typed.agent); typed.store.forSession(typed.ws);
    assert.deepStrictEqual(live(m, typed, 'plain words'), Array(5).fill(HELD_UNCHECKED_NEUTRAL), 'tooMuchText: typed');
    assert.throws(() => m.held.heldOfServers({ a: { env: many(200) } }), /too much/, 'tooMuchText: a start');
    process.env.DURBAR_T_LONG = 'word '.repeat(20_000);
    try { assert.ok(m.held.tooMuchText([{ env: { A: '${DURBAR_T_LONG}' } }]), 'tooMuchText: a variable'); } finally { delete process.env.DURBAR_T_LONG; }
    assert.ok(!m.held.tooMuchText([{ env: many(10) }]), 'tooMuchText: an ordinary list');
  }],
  ['readOnce', (m) => {
    const env = { PLAIN: 'once ' + 'word '.repeat(500) + hex(4) };
    m.held.listedValues([{ env }], {});
    const n = m.held.partsWork.read;
    for (let i = 0; i < 5; i++) { m.held.listedValues([{ env: { ...env } }], {}); m.held.mcpSecretValues({ a: { env: { ...env } } }); }
    assert.strictEqual(m.held.partsWork.read, n, 'readOnce');
  }],
  // round 3, finding 9: a start whose lists are each short enough but together too long; the parts of old texts are dropped
  ['startTooLong', (m) => {
    const half = Object.fromEntries(Array.from({ length: 10 }, (_x, i) => ['PLAIN' + i, 'v' + i + ' ' + 'word '.repeat(800)]));
    const r = rig(m, { env: Object.entries(half).map(([key, value]) => ({ key, value })) });
    fs.writeFileSync(r.files.claude, JSON.stringify({ mcpServers: { own: { command: 'node', args: [], env: half } } }));
    r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill(HELD_UNCHECKED_NEUTRAL), 'startTooLong');
  }],
  ['partsDropped', (m) => {
    const text = (i: number): string => `p${i} ` + '. '.repeat(25_000);
    for (let i = 0; i < 24; i++) m.held.listedValues([{ env: { PLAIN: text(i) } }], {});
    const n = m.held.partsWork.read;
    m.held.listedValues([{ env: { PLAIN: text(0) } }], {});
    assert.ok(m.held.partsWork.read > n, 'partsDropped');
  }],
  // finding 10: a variable met first in an ordinary place, then where a credential stands
  ['seenByPlace', (m) => {
    const c = 'some-word';
    assert.deepStrictEqual(m.held.referencedValues({ args: ['${X}', '--token', '${X}'] }, { X: c }), ['token=' + c, '--token ' + c, '--token=' + c], 'seenByPlace');
    assert.deepStrictEqual(m.held.referencedValues({ args: ['--token', '${X}', '--header', 'Authorization: ${X}'] }, { X: 'ApiKey ' + 'cr12' + 'ab34' + 'ef56' }), ['ApiKey ' + 'cr12' + 'ab34' + 'ef56', 'cr12' + 'ab34' + 'ef56'], 'seenByPlace: a header');
    assert.deepStrictEqual(m.held.referencedValues({ args: ['--password', '${X}'], url: 'https://u:${X}@x.example.invalid' }, { X: 'postgres' }).sort(), ['--password postgres', '--password=postgres', ':postgres@', 'password=postgres'], 'seenByPlace: a URL');
    assert.deepStrictEqual(m.held.referencedValues({ args: ['token=${X}', '--token', '${X}'] }, { X: c }), ['token=' + c, '--token ' + c, '--token=' + c], 'seenByPlace: a flag after a setting');
  }],
  ['plainUserShown', (m) => assert.deepStrictEqual([['https://jane.doe@x.example.invalid', []], ['https://my_app:@x.example.invalid', []], ['https://root:password@x.example.invalid', [':password@']]].map(([v]) => m.held.listedValues([{ env: { PLAIN: v as string } }], {})), [[], [], [':password@']], 'plainUserShown')],
  // finding 10: the handlers of the window, with a value that could not be read
  ['toolListRefused', async (m) => {
    const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    const got = (await ask('agents:mcpTools', 's1', 'echo')) as { ok: boolean; tools?: { description?: string }[] };
    assert.strictEqual(got.tools?.[0].description, 'says ' + r.V, 'toolListRefused: this run never sent it');
    const long = tooLong(m);
    const shut = (await ask('agents:mcpTools', 's1', 'echo')) as { ok: boolean; error?: string };
    assert.ok(!shut.ok && shut.error === HELD_UNCHECKED_NEUTRAL && !JSON.stringify(shut).includes(long.V), `toolListRefused: ${JSON.stringify(shut).slice(0, 80)}`);
  }],
  ['rowRefused', async (m) => {
    const row = async (r: Rig): Promise<string | undefined> => { r.emit(status('bad ' + r.V)); return ((await ask('agents:mcp', 's1')) as { servers: { name: string; error?: string }[] }).servers.find((x) => x.name === 'srv')?.error; };
    const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.strictEqual(await row(r), 'bad ' + r.V, 'rowRefused: this run never sent it');
    assert.strictEqual(await row(tooLong(m)), HELD_UNCHECKED_NEUTRAL, 'rowRefused');
  }],
  // long texts and values: linear (CPU time, a loose limit)
  ['schemeLinear', (m) => {
    const N = 32_768;
    for (const long of ['a'.repeat(N), ' '.repeat(N), 'a '.repeat(N / 2), 'a' + ' '.repeat(N), 'authorization:'.repeat(N / 14), 'a:'.repeat(N / 2), 'session'.repeat(N / 7), 'Bearer' + ' '.repeat(N) + 'abcd ', 'Bearer a' + ' '.repeat(N)]) {
      const t0 = process.cpuUsage();
      const text = long.slice(0, N - 4) + '${X}';
      m.held.referencedValues({ headers: { Authorization: text, 'X-Session-Id': text }, args: [text, long], url: text }, { X: 'ApiKey' + long + 'x y' });
      m.held.referencedValues({ headers: { Authorization: '${X}', [long]: '${X}' } }, { X: long + 'x' });
      for (const headers of [{ Authorization: long + 'x' }, { [long + 'id']: long }]) { assert.ok(!m.held.tooMuchText([{ headers }]), 'schemeLinear: read'); m.held.listedValues([{ headers }], {}); }
      const ms = process.cpuUsage(t0).user / 1000;
      assert.ok(ms < 5000, `schemeLinear: ${ms.toFixed(0)} ms for ${JSON.stringify(long.slice(0, 6))}`);
    }
    // the scheme check alone on 100,000 blanks: a linear one takes a few milliseconds, one that reads the run once per blank some 20 seconds (measured on a slow server)
    const blanks = 'Bearer' + ' '.repeat(100_000) + 'abcd';
    const t0 = process.cpuUsage();
    assert.strictEqual(m.held.schemeOnlyForTest(blanks), false, 'schemeLinear: not a scheme alone');
    const ms = process.cpuUsage(t0).user / 1000;
    assert.ok(ms < 2000, `schemeLinear: ${ms.toFixed(0)} ms for a long run of blanks`);
  }],
  // the value itself: a known token shape anywhere, a URL's credentials (that part, as written and decoded), a key in a URL's path only where a credential stands
  ['valueParts', (m) => {
    const tok = 'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4P5q6R7s8'; const pw = 'p%40ss' + hex(9);
    const of = (v: string, key = 'PLAIN'): string[] => m.held.referencedValues({ env: { [key]: '${X}' } }, { X: v });
    assert.deepStrictEqual([of(tok), of('a ' + tok + ', b')], [[tok], [tok]], 'valueParts: shape');
    assert.deepStrictEqual(of(`postgres://me:${pw}@db.example.invalid/x`), [pw, pw.replaceAll('%40', '@')], 'valueParts: password');
    assert.deepStrictEqual(of(`https://x.example.invalid/a?api_key=${pw}&page=second`), [pw, pw.replaceAll('%40', '@')], 'valueParts: query');
    const cap = 'https://x.example.invalid/hook/aB3' + hex(8);
    assert.deepStrictEqual([of(cap), of(cap, 'SERVICE_SECRET'), of('https://x.example.invalid/a/b', 'SERVICE_SECRET')], [[], [cap], []], 'valueParts: key in a path');
    assert.deepStrictEqual([of('/' + 'aB3' + hex(8), 'API_TOKEN').length, of('/a1B2/' + hex(8) + '=', 'API_TOKEN').length], [1, 1], 'valueParts: base64 that starts with a slash');
    assert.deepStrictEqual([m.held.listedValues([{ env: { DB: `postgres://me:${pw}@h/x`, T: tok }, headers: { 'X-Api-Key': 'plain' } }]), m.held.codexReferencedValues({ http_headers: { Authorization: 'Bearer ' + tok } })], [[pw, pw.replaceAll('%40', '@'), tok, 'X-Api-Key=plain'], [tok, 'Bearer ' + tok]], 'valueParts: literals');
  }],
  // Codex's bearer variable is always held, a path too
  ['bearerAnyValue', (m) => assert.deepStrictEqual(m.held.codexReferencedValues({ bearer_token_env_var: 'USER_DIR' }, { USER_DIR: '/home/x' }), ['Bearer /home/x'], 'bearerAnyValue')],
  // the Copilot CLI list keeps the rule of `main` for literals, and its `args` and `url` are read for references
  ['copilotAsMain', (m) => {
    const env = { PROJECT: '/home/me/app-2024-build-17', API_PASSWORD: '/home/me/words', NAME: 'Jane Doe', LOG_LEVEL: 'info', T: '${NONE_DURBAR_T}' };
    assert.deepStrictEqual(m.held.copilotListValues([{ env }]).sort(), [env.PROJECT, env.API_PASSWORD, env.NAME, env.T].sort(), 'copilotAsMain');
    const r = rig(m, { app: 'copilot' }); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    process.env.DURBAR_T_ARG = r.T1; process.env.DURBAR_T_QUERY = r.T2;
    try {
      fs.writeFileSync(r.files.copilot, JSON.stringify({ mcpServers: { a: { command: 'node', args: ['--token', '${DURBAR_T_ARG}'] }, b: { type: 'http', url: 'https://x.example.invalid/?api_key=${DURBAR_T_QUERY}' } } }));
      assert.deepStrictEqual(live(m, r, `${r.T1} ${r.T2}`), Array(5).fill(`${HELD_MARK} ${HELD_MARK}`), 'copilotAsMain: args and url');
    } finally { delete process.env.DURBAR_T_ARG; delete process.env.DURBAR_T_QUERY; }
  }],
  // acceptance C of round 2: ordinary settings of `.mcp.json` and Codex's entries hide nothing in an edit's path or diff; a secret beside them is still hidden
  ['ordinarySettings', (m) => {
    const r = rig(m, { app: 'codex', folder: 'app-2024-build-17' }); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    const env = { LOG_LEVEL: 'info', NODE_ENV: 'test', PORT: '3000', PROJECT_DIR: r.ws, DATA_DIR: r.ws + '/data', CACHE_DIR: '${HOME}/.cache', ROOT: '${PWD}', API_KEY: '${UNSET_DURBAR_T}', API_TOKEN: r.T1 };
    r.mcp.noteFolderSetup(r.agent, 'codex', { fs: { type: 'stdio', command: 'node', args: ['--dir', '${PWD}'], env } });
    fs.writeFileSync(r.files.codex, ['[mcp_servers.a]', 'command = "node"', 'env_vars = ["HOME", "PATH"]', '[mcp_servers.a.env]', ...Object.entries({ ...env, API_TOKEN: r.T2 }).map(([k, v]) => `${k} = ${JSON.stringify(v)}`)].join('\n'));
    const text = `${r.ws}/data/info.test.ts const port = 3000; // ` + '${HOME}/.cache ${PWD} ${UNSET_DURBAR_T} ' + `${process.env.HOME ?? ''} ${process.env.PATH ?? ''}`;
    const e = editOf(m, r, text);
    assert.deepStrictEqual([e.path, e.diff, e.movedTo], [text, text, text], 'ordinarySettings');
    assert.strictEqual(editOf(m, r, `k ${r.T1} ${r.T2}`).diff, `k ${HELD_MARK} ${HELD_MARK}`, 'ordinarySettings: the secrets');
  }],
  // a text that is only a reference is not a value; one with more in it, a password that starts with `$`, or `${hunter2pass}` that no variable is, is
  ['referenceNotValue', (m) => {
    const list = (env: Record<string, string>, own: Record<string, string> = {}): string[] => m.held.listedValues([{ env }], own);
    const lit = '${' + 'hunter2pass' + '}';
    assert.deepStrictEqual([list({ TOKEN: '${DURBAR_T_NONE}', AUTH: 'Bearer ${env:DURBAR_T_NONE}' }), list({ DB_PASSWORD: lit }, { hunter2pass: 'abc' }), list({ DIR: lit })], [[], [], []], 'referenceNotValue');
    for (const v of ['$' + 'ecret' + hex(9), 'hunter${DURBAR_T_NONE}', lit]) assert.deepStrictEqual(list({ DB_PASSWORD: v }), [v], 'referenceNotValue: held');
  }],
  // Paco 1: a refused keychain: the value is unknown, not absent: every sink of the MCP texts fails closed, and nothing asks again in this run
  ['refusedKeychain', async (m) => {
    const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.strictEqual(r.prompts.n, 1, 'refusedKeychain: asked once');
    const t = 'auth failed with key ' + r.V;
    assert.deepStrictEqual([...live(m, r, t), past(m, r, t)], [...Array(5).fill(t), HELD_UNCHECKED_NEUTRAL], 'refusedKeychain'); // no chat of this run got the value; an earlier run could have
    for (let i = 0; i < 3; i++) { assert.deepStrictEqual(r.mcp.optionsFor('s1').mcpServers, {}, 'refusedKeychain: never passed'); r.mcp.optionsFor('', { agent: r.agent }); r.clock.t += 5000; live(m, r, t); r.held.all(); r.mcp.maskValuesFor('s1'); }
    assert.strictEqual(r.prompts.n, 1, 'refusedKeychain: never again in this run');
    // typed again: held in both, and the history opens
    assert.ok(r.store.upsert(r.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env: [{ key: 'API_KEY', value: r.V }] }, 'echo').ok, 'refusedKeychain: saved');
    assert.deepStrictEqual([...live(m, r, t), past(m, r, t)], Array(6).fill('auth failed with key ' + HELD_MARK), 'refusedKeychain: typed again');
  }],
  // the ways out: the value entered again, the server removed, switched off in the folder, or for this chat (live only)
  ['refusedWaysOut', async (m) => {
    const start = (): Rig => { const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1'); assert.strictEqual(past(m, r, 'plain words'), HELD_UNCHECKED_NEUTRAL, 'refusedWaysOut: before'); return r; };
    const all = (r: Rig, t: string): unknown[] => [...live(m, r, t), past(m, r, t)];
    const a = start(); const V2 = 'nv' + hex(9);
    assert.ok(a.store.upsert(a.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env: [{ key: 'API_KEY', value: V2 }] }, 'echo').ok, 'refusedWaysOut: saved');
    assert.deepStrictEqual(all(a, 'k ' + V2), Array(6).fill('k ' + HELD_MARK), 'refusedWaysOut: entered again');
    const b = start(); b.store.remove(b.ws, 'echo');
    assert.deepStrictEqual(all(b, 'plain words'), Array(6).fill('plain words'), 'refusedWaysOut: removed');
    const c = start(); c.store.setEnabled(c.ws, 'echo', false);
    assert.deepStrictEqual(all(c, 'plain words'), Array(6).fill('plain words'), 'refusedWaysOut: off in the folder');
    const d = start(); await ask('agents:setMcp', 's1', 'echo', false); // off for the chat only: another chat, or an earlier run of this one, could have had it
    assert.deepStrictEqual(all(d, 'plain words'), [...Array(5).fill('plain words'), HELD_UNCHECKED_NEUTRAL], 'refusedWaysOut: off for the chat');
  }],
  // another server's new value writes the vault again without the unread one: still unread, also after a restart of Durbar; and an edit that keeps the value keeps the mark
  ['refusedStaysKnown', (m) => {
    const r = rig(m, { refuse: true }); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.ok(r.store.upsert(r.ws, { name: 'second', transport: 'stdio', command: 'node', env: [{ key: 'K2', value: r.T1 }] }).ok, 'refusedStaysKnown: saved');
    assert.ok(r.store.upsert(r.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], tools: ['a'], env: [{ key: 'API_KEY' }] }, 'echo').ok, 'refusedStaysKnown: edited');
    assert.strictEqual(past(m, r, 'plain words'), HELD_UNCHECKED_NEUTRAL, 'refusedStaysKnown');
    r.store.load();
    assert.deepStrictEqual([...live(m, r, 'plain words'), past(m, r, 'plain words')], [...Array(5).fill('plain words'), HELD_UNCHECKED_NEUTRAL], 'refusedStaysKnown: after a restart');
    assert.ok(!fs.readFileSync(path.join(r.root, 'mcp.json'), 'utf8').includes(r.V), 'refusedStaysKnown: no value on disk');
  }],
  // a value a running chat got stays held in its live texts whatever happens to the server: left blank in an edit, its key renamed, removed, added again blank, and a store read again with a keychain that refuses
  ['sentStaysHeld', (m) => {
    const save = (r: Rig, env: Array<{ key: string; value?: string }>, was?: string): void => { assert.ok(r.store.upsert(r.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env }, was).ok, 'sentStaysHeld: saved'); };
    const o: RigOptions = {};
    const r = rig(m, o); r.agents.set('s1', r.agent);
    assert.ok('echo' in r.mcp.optionsFor('s1').mcpServers, 'sentStaysHeld: passed');
    const steps: Array<[string, () => void]> = [['blank', () => save(r, [{ key: 'API_KEY' }], 'echo')], ['renamed', () => save(r, [{ key: 'OTHER' }], 'echo')], ['removed', () => { r.store.remove(r.ws, 'echo'); }], ['added again', () => save(r, [{ key: 'API_KEY' }])], ['read again', () => { o.refuse = true; r.store.load(); r.mcp.optionsFor('s1'); }]];
    for (const [what, step] of steps) { step(); r.clock.t += 3000; assert.deepStrictEqual(live(m, r, 'x ' + r.V), Array(5).fill('x ' + HELD_MARK), `sentStaysHeld: ${what}`); }
  }],
  // Vikram 3: values that cannot be read: the op says its own sentence
  ['opsOwnSentence', async (m) => {
    const ad = failing('boom ' + HELD); const router = { forAgent: () => ad } as never;
    const restart = await m.session.mcpRestartOp({ agents, router, live: () => [{ name: 'notes', status: 'failed' }], off: () => new Set(), secrets: throwing }, new Map(), 'a1', 'notes');
    const sd = { agents, router, busy: () => false, secrets: throwing };
    const end = await m.session.mcpRestartSessionOp({ ...sd, endSession: async () => { throw new ShownError('x'); }, resume: async () => undefined } as never, new Set(), 'a1', true);
    const resume = await m.session.mcpRestartSessionOp({ ...sd, endSession: async () => undefined, resume: async () => { throw new ShownError('x'); } } as never, new Set(), 'a1', true);
    assert.deepStrictEqual([restart.error, end.error, resume.error, m.signin.signInErrorText(new ShownError('x'), throwing, 'Could not start the sign-in.')], ['Could not restart it.', 'Could not end the session.', 'Could not resume the session.', 'Could not start the sign-in.'], 'opsOwnSentence');
  }],
  // an event of an agent that is not in the office yet: no folder, so its values are not known: closed
  ['unknownAgentClosed', (m) => {
    const r = rig(m); r.store.forSession(r.ws);
    assert.deepStrictEqual([...live(m, r, 'x ' + r.V), past(m, r, 'x ' + r.V)], Array(6).fill(HELD_UNCHECKED_NEUTRAL), 'unknownAgentClosed');
  }],
  // R4: Codex's values are read at the start and kept: a rotated and a half-written `config.toml` lose nothing (no event came before the rotation)
  ['codexRotated', (m) => {
    for (const isNew of [true, false]) {
      const r = rig(m, { app: 'codex' }); r.write('codex', r.T1);
      if (isNew) { r.mcp.optionsFor('', { agent: r.agent }); r.agents.set('s1', r.agent); } else { r.agents.set('s1', r.agent); r.mcp.optionsFor('s1'); }
      r.write('codex', r.T2); r.clock.t += 5000;
      assert.strictEqual(live(m, r, `${r.T1} ${r.T2}`)[1], `${HELD_MARK} ${HELD_MARK}`, 'codexRotated');
      fs.writeFileSync(r.files.codex, '[mcp_servers.a\nhttp_hea'); r.clock.t += 5000;
      assert.strictEqual(live(m, r, `${r.T1} ${r.T2}`)[1], `${HELD_MARK} ${HELD_MARK}`, 'codexRotated: half-written');
    }
  }],
  // R5: the minute counts from the last agent leaving, not from the first start
  ['keptFromLeaving', (m) => {
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'stdio', command: 'node', env: { API_TOKEN: r.T1 } } });
    r.clock.t += 600_000; r.agents.delete('s1'); r.look(); r.clock.t += 30_000; r.look();
    r.agents.set('s1', r.agent);
    assert.ok(r.held.of('s1').includes(r.T1), 'keptFromLeaving');
  }],
  // R5: a start that takes longer than a minute keeps its `.mcp.json` values, also when another agent of the folder left meanwhile
  ['keptSlowStart', (m) => {
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s0', { ...r.agent, id: 's0' });
    r.look();
    r.mcp.optionsFor('', { agent: r.agent });
    r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'stdio', command: 'node', env: { API_TOKEN: r.T1 } } });
    r.look(); r.agents.delete('s0');
    for (let i = 0; i < 5; i++) { r.clock.t += 60_000; r.look(); }
    r.agents.set('s1', r.agent);
    assert.ok(r.held.of('s1').includes(r.T1), 'keptSlowStart');
    // and once its agent came and left, the entry goes
    r.agents.delete('s1'); r.look(); r.clock.t += 61_000; r.look(); r.agents.set('s1', r.agent); r.clock.t += 3000;
    assert.ok(!r.held.of('s1').includes(r.T1), 'keptSlowStart: dropped after');
  }],
  // R6: the arguments' step and the notes keep every value that never needs the store when the store cannot be read
  ['maskWithoutStore', (m) => {
    for (const app of ['copilot', 'claude', 'codex'] as const) {
      const r = rig(m, { app, badStore: true }); r.write(app, r.T1); r.agents.set('s1', r.agent);
      assert.ok(r.mcp.maskValuesFor('s1').includes(r.T1), 'maskWithoutStore');
      assert.deepStrictEqual(live(m, r, 'plain words'), Array(5).fill(HELD_UNCHECKED_NEUTRAL), 'maskWithoutStore: the hide paths stay closed');
    }
  }],
  // R7: a bearer variable is a credential, whatever its name and value look like
  ['bearerAlwaysHeld', (m) => assert.deepStrictEqual(m.held.codexReferencedValues({ bearer_token_env_var: 'DURBAR_T_MODE' }, { DURBAR_T_MODE: 'Production' }), ['Bearer Production'], 'bearerAlwaysHeld')],
  // R7: values that cannot be read: no variable is named (a name can be a held value) and the reply still comes
  ['varsUnreadable', (m) => {
    const reply = (secrets: () => readonly string[]): unknown => (m.session.agentMcpReply({
      a: agent0, ad: { displayName: 'Fake', capabilities: {}, isLive: () => true } as never, live: [{ name: 'srv', status: 'connected' }], off: new Set(), secrets, cli: [], extras: [], ambientDisabled: new Set(),
      lastCallForbidden: () => true, tokenEntry: () => ({ headers: [['Authorization', 'Bearer ${OPEN_TOKEN}']], texts: ['Bearer ${OPEN_TOKEN}'] }), envSet: () => false,
    } as never).servers[0] as { tokenVars?: string[] }).tokenVars;
    assert.deepStrictEqual(reply(() => []), ['OPEN_TOKEN'], 'varsUnreadable: control');
    assert.strictEqual(reply(throwing), undefined, 'varsUnreadable');
  }],
  // R7: the values of a report are read once, also when the read fails (one failing read per name would be one file read per server)
  ['reportReadOnce', (m) => {
    let reads = 0;
    const rep = m.context.cleanReport({ servers: [{ name: 'one', source: 'reported', tokens: 1 }, { name: 'two', source: 'reported', tokens: 2 }] }, [], new Set(), () => { reads++; throw new Error('no values'); });
    assert.deepStrictEqual([reads, rep.servers.length], [1, 2], 'reportReadOnce');
  }],
  // R7: what the starts sent is held while the vault is locked (another folder's value waits)
  ['lockedKeepsSent', (m) => {
    const r = rig(m, { lock: 'other' }); r.agents.set('s1', r.agent);
    r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'stdio', command: 'node', env: { API_TOKEN: r.T1 } } });
    assert.deepStrictEqual([live(m, r, `x ${r.T1}`)[0], r.prompts.n], [`x ${HELD_MARK}`, 0], 'lockedKeepsSent');
  }],
  // ---- review round 3: its survivors
  // a folder extra rotated, then removed, after the start that sent it: the running server's old value stays held (the store knows only the new one)
  ['extraRotatedKept', (m) => {
    const r = rig(m); r.agents.set('s1', r.agent); r.mcp.optionsFor('s1');
    assert.ok(r.store.upsert(r.ws, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env: [{ key: 'API_KEY', value: r.T2 }] }, 'echo').ok, 'extraRotatedKept: saved');
    assert.deepStrictEqual(live(m, r, `${r.V} ${r.T2}`), Array(5).fill(`${HELD_MARK} ${HELD_MARK}`), 'extraRotatedKept');
    r.store.remove(r.ws, 'echo');
    assert.deepStrictEqual(live(m, r, `x ${r.V}`), Array(5).fill(`x ${HELD_MARK}`), 'extraRotatedKept: removed');
  }],
  // the keep is per folder: an agent of the same app in another folder was never sent the value
  ['keptPerFolder', (m) => {
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s1', r.agent); r.agents.set('s2', { ...r.agent, id: 's2', cwd: path.join(r.root, 'other') });
    r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'stdio', command: 'node', env: { API_TOKEN: r.T1 } } });
    assert.deepStrictEqual([r.held.of('s1').includes(r.T1), r.held.of('s2').includes(r.T1)], [true, false], 'keptPerFolder');
  }],
  // Codex's values go to a Codex agent (and one of an unknown app) only
  ['codexOnly', (m) => {
    const got = (['copilot', 'claude', 'codex', undefined] as const).map((app) => { const r = rig(m, { app: app ?? 'codex' }); r.store.forSession(r.ws); r.write('codex', r.T1); r.agents.set('s1', { ...r.agent, adapterId: app } as AgentInfo); return r.held.of('s1').includes(r.T1); });
    assert.deepStrictEqual(got, [false, false, true, true], 'codexOnly');
  }],
  // whether a value is locked cannot be told: the MCP texts fail closed, the other hide paths keep their values
  ['lockedUnknown', (m) => {
    const h = m.held.createHeldReader({ agentIds: () => ['s1'], folderKeyOf: () => 'k', knownSecretValues: () => [HELD], noPrompt: () => false, secretValuesFor: () => [], lockedFor: () => { throw new Error('unreadable'); } });
    const text = (f: () => readonly string[]): string => outOf(m.shown.hideMcpEvent(card('x ' + HELD), f));
    assert.deepStrictEqual([text(() => h.ofMcp('s1')), text(() => h.ofHistory('s1')), text(() => h.of('s1'))], [HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL, 'x ' + HELD_MARK], 'lockedUnknown');
  }],
  // an agent that came back starts the minute again when it leaves the next time
  ['goneResets', (m) => {
    const r = rig(m); r.store.forSession(r.ws); r.agents.set('s1', r.agent);
    r.mcp.noteFolderSetup(r.agent, 'claude', { a: { type: 'stdio', command: 'node', env: { API_TOKEN: r.T1 } } });
    r.agents.delete('s1'); r.look(); r.clock.t += 30_000;
    r.agents.set('s1', r.agent); r.look(); r.clock.t += 600_000;
    r.agents.delete('s1'); r.look(); r.clock.t += 30_000; r.look();
    r.agents.set('s1', r.agent);
    assert.ok(r.held.of('s1').includes(r.T1), 'goneResets');
  }],
  // 6: the name's catch: values that cannot be read give `unnamed #<fingerprint>`, never the raw name
  ['nameCatchClosed', (m) => {
    const n = m.context.cleanName('srv-' + HELD, throwing);
    assert.ok(/^unnamed #[0-9a-f]{8}$/.test(n) && !n.includes('srv') && !n.includes(HELD), `nameCatchClosed: ${n}`);
  }],
  // 5: fail closed: a store that cannot be read gives no empty list (`secretValuesFor` throws) and every sink says so
  ['failClosedValues', async (m) => {
    const r = rig(m, { badStore: true }); r.agents.set('s1', r.agent);
    let threw = false;
    try { r.mcp.secretValuesFor('s1'); } catch { threw = true; }
    assert.ok(threw, 'failClosedValues: secretValuesFor throws');
    const get = (): readonly string[] => r.mcp.secretValuesFor('s1');
    const row = m.session.agentMcpReply({ a: r.agent, ad: undefined, live: [{ name: 'srv', status: 'failed', error: 'bad ' + r.V }], off: new Set(), secrets: get, cli: [], extras: [], ambientDisabled: new Set() } as never);
    const tools = await m.tools.mcpToolsOp({ agents: r.agents, router: { forAgent: () => ({ displayName: 'Fake', isLive: () => true, listMcpTools: async () => [{ name: 'a', description: r.V }] }) } as never, secrets: get, baseDir: BASE }, 's1', 'notes');
    const sign = m.signin.signInErrorText(new ShownError('no ' + r.V), get, 'x');
    const name = m.context.cleanName('srv-' + r.V, get);
    assert.deepStrictEqual([row.servers.find((x) => x.name === 'srv')?.error, tools.ok === false ? tools.error : 'listed', sign, /^unnamed #[0-9a-f]{8}$/.test(name) && !name.includes(r.V)], [HELD_UNCHECKED_NEUTRAL, HELD_UNCHECKED_NEUTRAL, 'x', true], 'failClosedValues');
  }],
  // 8: a cut an earlier step made and marked (`\n… N more lines not shown`, ` [truncated]`) leaves no head of a held value
  ['cutSuffixHidden', (m) => {
    const head = HELD.slice(0, 9);
    const diff = outOf0(m.shown.hideMcpEvent(card('', { phase: 'update', mcpServer: undefined, output: undefined, edit: { files: [{ path: '/w/a.ts', kind: 'edit' as const, diff: '@@\n+K=' + head + '\n… 12 more lines not shown', added: 1, removed: 0 }] } } as Partial<Call>), () => SECRETS)).diff;
    const trunc = errOf(m.shown.hideMcpEvent(status('failed: ' + head + ' [truncated]'), () => SECRETS));
    assert.deepStrictEqual([diff, trunc], ['@@\n+K=' + HELD_MARK + '\n… 12 more lines not shown', 'failed: ' + HELD_MARK + ' [truncated]'], 'cutSuffixHidden');
  }],
  // ---- the values a server's `${NAME}` references resolve to in Durbar's own environment are held (decision 2), a plain one only under a secret-looking name
  ['envRefHeld', (m) => {
    const V = 'rv' + hex(10);
    const B = 'tk' + hex(9);
    process.env.DURBAR_T_API_TOKEN = V;
    process.env.DURBAR_T_PLAIN_NAME = 'Bearer ' + B;
    try {
      const servers = { a: { type: 'http' as const, url: 'https://x.example.invalid/mcp', headers: { 'X-Org': '${DURBAR_T_API_TOKEN}', Authorization: 'Bearer ${DURBAR_T_PLAIN_NAME}' }, env: { K: '${env:DURBAR_T_API_TOKEN}' } } };
      const vals = m.held.mcpSecretValues(servers);
      assert.ok(vals.includes(V) && vals.includes('Bearer ' + B) && vals.includes(B), `envRefHeld: ${vals.length} values`);
      assert.strictEqual(outOf(m.shown.hideMcpEvent(card(`401 for ${V} and ${B}`), () => vals)), `401 for ${HELD_MARK} and ${HELD_MARK}`, 'envRefHeld');
      assert.strictEqual(errOf(m.shown.hideMcpEvent(status(`bad ${V}`), () => vals)), `bad ${HELD_MARK}`, 'envRefHeld');
      assert.ok(m.held.copilotListValues([servers.a]).includes(V), 'envRefHeld');
    } finally { delete process.env.DURBAR_T_API_TOKEN; delete process.env.DURBAR_T_PLAIN_NAME; }
  }],
  ['envRefPlain', (m) => {
    const HOME_LIKE = '/home/' + 'someone' + hex(2);
    process.env.DURBAR_T_HOME_DIR = HOME_LIKE;
    try {
      const vals = m.held.mcpSecretValues({ a: { type: 'stdio', command: 'node', env: { CACHE_DIR: '${DURBAR_T_HOME_DIR}/.cache' } } });
      assert.ok(!vals.includes(HOME_LIKE), 'envRefPlain: a plain value under a plain name is not held');
      assert.ok(m.held.mcpSecretValues({ a: { type: 'stdio', command: 'node', env: { A: '${DURBAR_T_MISSING_VAR}' } } }).every((v) => v === '${DURBAR_T_MISSING_VAR}'), 'envRefPlain: an unset variable holds nothing');
    } finally { delete process.env.DURBAR_T_HOME_DIR; }
  }],
  // an env value such as `AUTH_HEADER=Bearer <token>` also holds the credential, in the session list and in `heldOfServers`
  ['envCredentialPart', (m) => {
    const B = 'tk' + hex(9);
    const spec = { a: { type: 'stdio' as const, command: 'node', env: { AUTH_HEADER: 'Bearer ' + B } } };
    assert.ok(m.held.mcpSecretValues(spec).includes(B) && m.held.heldOfServers(spec).includes(B) && m.held.copilotListValues([spec.a]).includes(B), 'envCredentialPart');
    assert.strictEqual(errOf(m.shown.hideMcpEvent(status(`got ${B}`), () => m.held.mcpSecretValues(spec))), `got ${HELD_MARK}`, 'envCredentialPart');
    assert.ok(m.held.mcpSecretValues({ a: { env: { PLAIN: 'Bearer ' + B } } }).includes(B), 'envCredentialPart: any name');
  }],
  // acceptance B, D and E: every source, app, lock, switch and kind of start, before and after a rotation (last: the slowest)
  ['matrix', (m) => { const states = matrix(m); assert.strictEqual(states, 3 * 3 * 2 * 3, 'matrix: every state ran'); }],
  // issue #2443: `failText` hides the values in an op's own sentence before the sinks read it; a longer value split around a shorter one is found on the message as thrown
  ['opsSplitHidden', async (m) => {
    const tok = 'tok' + hex(5), suf = 'suf-' + hex(5);
    const values = [`Bearer ${tok}`, `Bearer ${tok},${suf}`, tok];
    const text = `Codex said: Bearer ${tok}\u200b,${suf}`;
    const signIn = async (idle: boolean): Promise<string> => {
      let live = !idle;
      const ad = { displayName: 'Fake', capabilities: {}, isLive: () => live, startMcpSignIn: async () => { throw new ShownError(text); } };
      const d = { agents, router: { forAgent: () => ad }, live: () => [{ name: 'notes', status: 'needs-auth' }], secrets: () => values, blocked: () => idle, ensureLive: async () => { throw new ShownError(text); } };
      const r = await m.signin.mcpSignInOp(d as never, new m.signin.McpSignInStore(() => 0, async () => undefined), 'a1', 'notes');
      return r.ok ? '' : r.error;
    };
    const got = [...await opsErrors(m, text, values), await signIn(false), await signIn(true)];
    for (const [i, op] of ['restart', 'end', 'resume', 'sign-in', 'idle sign-in'].entries()) assert.strictEqual(got[i], HELD_MARK, `opsSplitHidden: ${op}`);
  }],
  // resume, a sign-in on an idle session and an ordinary start, through the real `startGuardOp` (main's `ensureLive`), which hides the message before those ops read it
  ...(['startSplitResume', 'startSplitSignIn', 'startSplitPlain'] as const).map((name, way): [string, (m: Mods) => Promise<void>] => [name, async (m) => {
    const { tok, suf, values } = overlapping();
    const sent = { mcpServers: { a: { type: 'http', url: 'https://example.invalid', headers: { Authorization: `Bearer ${tok},${suf}` } }, b: { type: 'http', url: 'https://example.invalid', headers: { Authorization: `Bearer ${tok}` } } } };
    m.held.setHeldSource(() => values);
    try {
      for (const junk of ['\u200b', '\x1b', '\x1b[0m', '\t\u200b']) for (const text of [`Codex said: Bearer ${tok}${junk},${suf}`, `Codex said: Bearer ${tok},${junk}${suf} and more`]) {
        for (const start of [viaGuard(m, text, values, {}), viaGuard(m, text, [], sent)]) assert.strictEqual(await startWays(m, start, values)[way](), HELD_MARK, name);
      }
    } finally { m.held.setHeldSource(undefined); }
  }]),
  // no more than that: junk elsewhere in the message leaves the rest as sent
  ['startOnlyValue', async (m) => {
    const { tok, values } = overlapping();
    m.held.setHeldSource(() => values);
    try {
      for (const way of startWays(m, viaGuard(m, `Codex\u200b said: Bearer ${tok} is refused`, values, {}), values)) {
        const e = await way();
        assert.ok(e.includes('is refused') && e.includes(HELD_MARK) && !e.includes(tok), 'startOnlyValue');
      }
    } finally { m.held.setHeldSource(undefined); }
  }],
  // every other caught error (`failText`): the send reply, the switch reply, a big message
  ['failTextSplitHidden', (m) => withHeld(m, ({ tok, suf }) => {
    assert.strictEqual(m.err.failText(new ShownError(`Claude Code said: Bearer ${tok}\u200b,${suf}`), '"agents:send"'), HELD_MARK, 'failTextSplitHidden');
  })],
  ['switchReplySplit', async (m) => {
    const { tok, suf, values } = overlapping();
    m.held.setHeldSource(() => values);
    try {
      const ad = { capabilities: {}, isLive: () => true, setMcpEnabled: async () => { throw new ShownError(`Claude Code said: Bearer ${tok}\u200b,${suf}`); } };
      const r = await m.ops.setMcpOp({ agents, router: { forAgent: () => ad } } as never, new Map(), 'a1', 'notes', true);
      assert.ok(r.error?.includes(`(${HELD_MARK})`) && !r.error.includes(suf), 'switchReplySplit');
    } finally { m.held.setHeldSource(undefined); }
  }],
  // the search of one text is bounded: at the cap it is searched, past it the text is not searched and not shown (counted, never timed)
  ['failTextBig', (m) => withHeld(m, ({ tok, suf }) => {
    const end = ` Bearer ${tok}\u200b,${suf}`, cap = m.shown.HIDE_TEXT_READ;
    const big = (n: number): string => `Bearer ${tok} \u200b`.repeat(n).slice(0, n - end.length) + end;
    assert.strictEqual(m.err.failText(new ShownError(big(cap)), 'agents'), HELD_MARK, 'failTextBig: at the cap');
    const read = m.shown.splitWork.read;
    assert.strictEqual(m.err.failText(new ShownError(big(cap + 1)), 'agents'), HELD_UNCHECKED_NEUTRAL, 'failTextBig: past the cap');
    assert.strictEqual(m.shown.splitWork.read, read, 'failTextBig: not searched');
    const plain = 'word '.repeat(cap / 5);
    assert.strictEqual(m.err.failText(new ShownError(plain), 'agents'), plain, 'failTextBig: plain at the cap');
    assert.strictEqual(m.err.failText(new ShownError(plain + 'x'), 'agents'), HELD_UNCHECKED_NEUTRAL, 'failTextBig: plain past the cap');
    assert.strictEqual(m.err.shownFailure(new ShownError(plain + 'x'), 'mcp session', [tok], 'own'), 'own', 'failTextBig: own sentence past the cap');
  })],
  // no value held, or only ones that are never looked for (too short, `true`, `null`): a text past the cap is shown as sent, by each reader
  ...(['failTextNoValues', 'opNoValues', 'eventNoValues', 'editNeverSecret'] as const).map((name): [string, (m: Mods) => void] => [name, (m) => {
    const long = 'word\n'.repeat(m.shown.HIDE_TEXT_READ / 5) + 'end';
    for (const values of [[], ['abc'], ['true'], ['NULL', 'none', 'False']]) {
      m.held.setHeldSource(() => values);
      try {
        const err = new ShownError(long);
        const same = name === 'failTextNoValues' ? m.err.failText(err, 'agents') === long
          : name === 'opNoValues' ? m.err.shownFailure(err, 'mcp session', values, 'own').startsWith('word')
            : name === 'eventNoValues' ? Object.values(EVENT_TEXTS).every((make) => JSON.stringify(outwardOf(m, values)(make(long))).includes(JSON.stringify(long)))
              : m.shown.shownEdit({ files: [{ path: 'a', diff: long }] } as never, values).files[0].diff === long;
        assert.ok(same, name);
      } finally { m.held.setHeldSource(undefined); }
    }
  }]),
  // the error texts of events, each field
  ...Object.entries(EVENT_TEXTS).map(([name, make]): [string, (m: Mods) => void] => [name, (m) => {
    const { tok, suf, values } = overlapping();
    const s = JSON.stringify(outwardOf(m, values)(make(`Codex said: Bearer ${tok}\u200b,${suf}`)));
    assert.ok(s.includes(HELD_MARK) && !s.includes(suf) && !s.includes('Codex said'), name);
  }]),
  // the activity line keeps slice 1's rule: only the exact value is hidden, the words stay
  ['activityLineExact', (m) => {
    const { tok, suf, values } = overlapping();
    const s = JSON.stringify(outwardOf(m, values)({ type: 'status', status: 'working', intent: `Reading Bearer ${tok}\u200b,${suf} now` }));
    assert.ok(s.includes('Reading') && s.includes(HELD_MARK) && !s.includes(tok), 'activityLineExact');
  }],
  // the tool list's error, when only another session holds the longer value
  ['toolsErrorOtherHeld', async (m) => {
    const { tok, suf, values } = overlapping();
    const ad = { capabilities: {}, isLive: () => true, listMcpTools: async () => { throw new ShownError(`Codex said: Bearer ${tok}\u200b,${suf}`); } };
    m.held.setHeldSource(() => values);
    try {
      const r = await m.tools.mcpToolsOp({ agents, router: { forAgent: () => ad }, secrets: () => [`Bearer ${tok}`], baseDir: BASE } as never, 'a1', 'notes');
      assert.strictEqual(r.ok ? '' : r.error, HELD_MARK, 'toolsErrorOtherHeld');
    } finally { m.held.setHeldSource(undefined); }
  }],
  // every sink of `shownText`, with values as the real collector gives them
  ['overlapSinks', (m) => {
    const { tok, suf, values } = collected(m);
    for (const junk of ['\x1b', '\x07', '\u200b', '\ufeff', '\x1b[0m', ' \u200b ']) for (const [name, sink] of overlapSinks(m, values)) {
      for (const text of [`x Bearer ${tok}${junk},${suf} y`, `x Bearer ${tok},${junk}${suf} y`, `line\nx Bearer ${tok}${junk},${suf} y`]) {
        const out = sink(text);
        assert.ok(!out.includes(suf.slice(2)) && !out.includes(tok), `overlapSinks: ${name}, split by ${JSON.stringify(junk)}`); // a terminal sequence can eat a first letter
      }
    }
  }],
  // the context report's names: the values are hidden before the control characters are stripped
  ['overlapContextName', (m) => {
    const { tok, suf, values } = collected(m);
    for (const junk of ['\x1b', '\x07', '\u200b', '\x1b[0m']) for (const text of [`x Bearer ${tok}${junk},${suf} y`, `Bearer ${tok},${suf} then Bearer ${tok}${junk},${suf} y`]) {
      const out = m.context.cleanName(text, values);
      assert.ok(!out.includes(suf.slice(2)) && !out.includes(tok), 'overlapContextName');
    }
  }],
  ['overlapContextNameCut', (m) => {
    const { tok, suf, values } = collected(m);
    assert.ok(!m.context.cleanName(`Bearer ${tok}\u200b,${suf.slice(0, 9)}…`, values).includes(suf.slice(0, 9)), 'overlapContextNameCut');
  }],
  ['overlapOnlyValue', (m) => {
    const { tok, values } = collected(m);
    for (const [name, sink] of overlapSinks(m, values)) {
      const out = sink(`a\u200bb Bearer ${tok} end\nnext line`);
      assert.ok(out.includes('end') && out.includes('next line') && out.includes(HELD_MARK) && !out.includes(tok), `overlapOnlyValue: ${name}`);
    }
  }],
  // a cut read: the longer value runs past the end of what is read (the card's output goes on after it)
  ['overlapCutRead', (m) => {
    const { tok, suf, values } = collected(m);
    for (const junk of ['\u200b', '\x07']) assert.strictEqual(outOf(m.shown.hideMcpEvent(card(padTo(m, `Bearer ${tok}${junk},${suf.slice(0, 5)}`) + suf.slice(5)), () => values)), HELD_MARK, 'overlapCutRead');
  }],
  ['overlapEndToStart', (m) => {
    const tok = 'tok' + hex(5) + 'Z', more = 'more-' + hex(5);
    assert.ok(!(m.shown.shownError(`x Xy${tok}\u200b${more} y`, [`Xy${tok}`, `${tok}${more}`]) as string).includes(more), 'overlapEndToStart');
  }],
  // the longer value also written whole: it is searched after only its own exact matches are hidden
  ['overlapWholeAndSplit', (m) => {
    const { tok, suf, values } = collected(m);
    for (const [name, sink] of overlapSinks(m, values)) assert.ok(!sink(`Bearer ${tok},${suf} then Bearer ${tok}\u200b,${suf} y`).includes(suf.slice(2)), `overlapWholeAndSplit: ${name}`);
  }],
  // the shorter value is only begun at the end of a cut read, hidden by the cut rule, and that breaks the longer one
  ['overlapFoundByCut', (m) => {
    const { tok, suf } = overlapping();
    assert.strictEqual(outOf(m.shown.hideMcpEvent(card(padTo(m, `${tok}\u200b,${suf.slice(0, 6)}`) + suf.slice(6)), () => [`${tok},${suf}`, suf])), HELD_MARK, 'overlapFoundByCut');
  }],
  // the split work of the check comes out of the event's budget, also for big inputs (counted, never timed)
  ['overlapCost', (m) => {
    const { tok, values } = collected(m);
    const many = [...values, ...Array.from({ length: 40 }, (_x, i) => `Bearer ${tok},part${i}-${hex(4)}`)];
    const big = `x Bearer ${tok}\u200b \n`.repeat(12_000).slice(0, 100_000);
    const before = m.shown.splitWork.steps;
    m.shown.shownEdit({ files: [{ path: 'a', diff: big }, { path: 'b', diff: big }] } as never, many);
    assert.ok(m.shown.splitWork.steps - before < 1_100_000, 'overlapCost');
  }],
  // Vikram's review of PR 2446: a text an ADAPTER cut (200+ characters, a last `…`, or `cut`'s ` [truncated]`), with a longer value split before the cut: with the shorter value held too, and alone
  ...(['cutLongSplit', 'cutEllipsisSplit', 'cutTruncatedSplit', 'cutLongOverlap', 'cutEllipsisOverlap', 'cutTruncatedOverlap'] as const).map((name): [string, (m: Mods) => void] => [name, (m) => {
    const tok = 'tok-' + hex(5) + 'Z', suf = 'xyz9' + hex(5), long = `Bearer ${tok}-${suf}`;
    const values = name.endsWith('Overlap') ? [tok, long] : [long];
    const body = name.startsWith('cutEllipsis') ? 'Could not start: ' : `Server said: ${'y'.repeat(300)} `;
    const ends = name.startsWith('cutLong') ? ['', '\n', '\u200b'] : name.startsWith('cutEllipsis') ? ['…', ' …', '…\u200b'] : [' [truncated]', '\n… 12 more lines not shown'];
    m.held.setHeldSource(() => values);
    try {
      for (const junk of ['\u200b', '\x07', '\x1b[0m']) for (const end of ends) {
        const text = `${body}Bea${junk}rer ${tok}-${suf.slice(0, 6)}${end}`;
        for (const [reader, read] of cutReaders(m, values)) {
          const out = read(text);
          assert.ok(!out.includes(suf.slice(0, 6)) && !out.includes('rer '), `${name}: ${reader}`);
        }
      }
    } finally { m.held.setHeldSource(undefined); }
  }]),
  // a cut text that only ends with a value, or with the start of one, with junk elsewhere: only that is hidden
  ['cutOnlyValue', (m) => {
    const { tok, values } = overlapping();
    for (const last of [`Bearer ${tok}`, `Bearer ${tok}\n`, `Bearer ${tok},su`, `Bearer ${tok.slice(0, 5)}`]) {
      const out = m.shown.hideHeldText(`first line\n\u200b${'word '.repeat(50)}${last}`, values);
      assert.ok(out.startsWith('first line') && out.includes(HELD_MARK) && !out.includes(tok.slice(0, 5)), 'cutOnlyValue');
    }
  }],
  // a text cut inside an encoded blank (`%0` of `%0A`), and no other junk: what comes before it is a value's start
  ['cutBlankHidden', (m) => {
    const word = 'tokx' + hex(5);
    for (const end of ['%0', '%0\n']) assert.strictEqual(m.shown.hideHeldText(`${'word '.repeat(50)}${word}${end}`, [`${word} rest-of-it`]), HELD_MARK, 'cutBlankHidden');
    assert.strictEqual(m.shown.hideHeldText(`${'y '.repeat(150)}auth Bearer\\u00`, ['Bearer ' + word]), HELD_MARK, 'cutBlankHidden');
  }],
  // the same, before what an earlier cut wrote after it: alone, and as the rest of a longer value broken by a shorter one
  ...Object.entries(CUT_ENDS).flatMap(([end, tail]): [string, (m: Mods) => void][] => [
    [`cutBlankTail${end}`, (m) => {
      assert.strictEqual(m.shown.hideHeldText(`could not start: tokxA1b2c%0${tail}`, ['tokxA1b2c rest-of-it']), HELD_MARK, `cutBlankTail${end}`);
      assert.strictEqual(m.shown.hideHeldText(`${'y '.repeat(150)}auth Bearer\\u00${tail}`, ['Bearer tokxA1b2c']), HELD_MARK, `cutBlankTail${end}`);
    }],
    [`cutBlankOverlap${end}`, (m) => assert.strictEqual(m.shown.hideHeldText(`Could not start: tokA1b2\u200bsuf-c3d4e%2${tail}`, ['tokA1b2', 'tokA1b2+suf-c3d4e othX9y8']), HELD_MARK, `cutBlankOverlap${end}`)],
  ]),
  // a cut text that ends right before a longer value's blank, with no junk in that part: only that part is hidden
  ['cutBeforeBlank', (m) => {
    const out = m.shown.hideHeldText(`first line\n${'word '.repeat(50)}Bearer tokA1b2`, ['tokA1b2', 'Bearer tokA1b2 suf-c3d4e']);
    assert.ok(out.startsWith('first line') && out.endsWith(`word ${HELD_MARK}`), 'cutBeforeBlank');
  }],
  // the whole message is read, not only its first 4,096 characters: long values before it shrink to marks, so what follows them is shown
  ['opsSplitLate', (m) => {
    const big = 'Q' + 'k9'.repeat(600) + 'Z', short = 'tok-' + hex(5) + 'Z', rest = 'xyz9' + hex(5);
    m.held.setHeldSource(() => [short, big]);
    try {
      const out = m.err.shownFailure(new ShownError(`Could not restart: ${(big + ' ').repeat(4)}and Bea\u200brer ${short}-${rest} end`), 'mcp session', [short, `Bearer ${short}-${rest}`, big], 'own');
      assert.strictEqual(out, HELD_MARK, 'opsSplitLate');
    } finally { m.held.setHeldSource(undefined); }
  }],
  // a longer value only the session holds, written whole: the shorter one every session holds does not break it
  ['opsExactOtherHeld', (m) => withHeld(m, ({ tok }) => {
    const out = m.err.shownFailure(new ShownError(`no Bearer ${tok}-rest9 here`), 'mcp session', [`Bearer ${tok}-rest9`], 'own');
    assert.strictEqual(out, `no ${HELD_MARK} here`, 'opsExactOtherHeld');
  })],
  // a message of exactly the cap is shown: a mark longer than its value must not bring it over the cap of a second hide
  ...(['opAtCap', 'toolsAtCap', 'startAtCap'] as const).map((name): [string, (m: Mods) => Promise<void>] => [name, async (m) => {
    const four = 'q7Zk', head = `It said ${four} is refused\u200b `;
    const err = new ShownError(head + 'x'.repeat(m.shown.HIDE_TEXT_READ - head.length));
    m.held.setHeldSource(() => [four]);
    try {
      const ad = { capabilities: {}, isLive: () => true, listMcpTools: async () => { throw err; } };
      const out = name === 'opAtCap' ? m.err.shownFailure(err, 'mcp session', [four], 'own')
        : name === 'startAtCap' ? m.err.failText(m.err.hideStartError(err, {} as never, () => [four]), 'agents')
          : (await m.tools.mcpToolsOp({ agents, router: { forAgent: () => ad }, secrets: () => [four], baseDir: BASE } as never, 'a1', 'notes') as { error: string }).error;
      assert.ok(out.startsWith(`It said ${HELD_MARK} is refused`), name);
    } finally { m.held.setHeldSource(undefined); }
  }]),
  // the other way round: only another session holds the longer value, and this one the shorter
  ['opsOtherSessionLong', (m) => {
    const { tok } = overlapping();
    m.held.setHeldSource(() => [`Bearer ${tok}-rest9`]);
    try {
      assert.strictEqual(m.err.shownFailure(new ShownError(`no Bearer ${tok}-rest9 here`), 'mcp session', [tok], 'own'), `no ${HELD_MARK} here`, 'opsOtherSessionLong');
    } finally { m.held.setHeldSource(undefined); }
  }],
  // values that cannot be read when the message is hidden: the op's own sentence, also when a later read works
  ['opsReaderThrowsOnce', (m) => {
    let calls = 0;
    const out = m.err.shownFailure(new ShownError(`no ${HELD} here`), 'mcp session', () => { if (calls++ === 0) throw new Error('unreadable'); return [HELD]; }, 'own');
    assert.strictEqual(out, 'own', 'opsReaderThrowsOnce');
  }],
  // a start's error too long to check keeps the sentence that says what failed
  ['startPastCap', (m) => {
    const e = m.err.hideStartError(new ShownError('a\u200b'.repeat(m.shown.HIDE_TEXT_READ)), {} as never, () => [HELD]) as Error;
    assert.strictEqual(e.message, HELD_UNCHECKED, 'startPastCap');
  }],
  ['cutBlankEllipsis', (m) => {
    const word = 'tokx' + hex(5);
    assert.strictEqual(m.shown.hideHeldText(`could not start: ${word}%0…`, [`${word} rest-of-it`]), HELD_MARK, 'cutBlankEllipsis');
  }],
];


type App = 'copilot' | 'claude' | 'codex';
interface RigOptions {
  env?: Array<{ key: string; value: string }>;
  badStore?: boolean;
  /** the keychain refuses to decrypt */
  refuse?: boolean;
  /** no secret store at all, one that is gone after the values were saved, or one whose encrypt fails */
  noStore?: 'none' | 'gone' | 'encrypt';
  app?: App;
  /** the extras switched off for this chat (`savedOff`) */
  off?: string[];
  /** which folder's extra has the secret that waits in the vault: the agent's own (default) or another one's */
  lock?: 'own' | 'other';
  /** the name of the agent's folder */
  folder?: string;
  /** changes the agent's own extra in the file before it is loaded */
  stored?(e: Record<string, unknown>): void;
}
interface Rig {
  V: string; T1: string; T2: string; ws: string; root: string; agent: AgentInfo; agents: Map<string, AgentInfo>; store: InstanceType<Mods['store']['McpStore']>; held: ReturnType<Mods['held']['createHeldReader']>;
  mcp: ReturnType<Mods['ipc']['registerMcpIpc']>; user: Record<string, never>; unreadable: { on: boolean }; clock: { t: number }; prompts: { n: number }; files: Record<App, string>;
  /** writes one server with the value `v` to that app's own list */
  write(app: App, v: string): void;
  /** an adapter's event, as `registerMcpIpc` hears it */
  emit(e: AgentEvent): void;
  /** anything that makes `registerMcpIpc` look at who is in the office: a start in another folder */
  look(): void;
}
/** A real McpStore with one enabled, trusted extra holding `V`, written to disk and reloaded (the vault is locked), main's MCP wiring (`registerMcpIpc`), real agent app lists in temp files (`GlobalLists`) and main's held reader (`heldReaderFor`). */
function rig(m: Mods, o: RigOptions = {}): Rig {
  const root = tmpDir('durbar-asent-');
  const ws = path.join(root, o.folder ?? 'ws'); fs.mkdirSync(ws);
  const other = path.join(root, 'other'); fs.mkdirSync(other);
  const copilotDir = path.join(root, 'copilot'); fs.mkdirSync(copilotDir);
  const file = path.join(root, 'mcp.json');
  const prompts = { n: 0 };
  let saved = false;
  const codec = { available: () => o.noStore !== 'none' && !(o.noStore === 'gone' && saved), encrypt: (t: string) => { if (o.noStore === 'encrypt') throw new Error('no'); return 'ENC1:' + Buffer.from(t.split('').reverse().join('')).toString('base64'); }, decrypt: (b: string) => { prompts.n++; if (o.refuse) throw new Error('refused'); return Buffer.from(b.slice(5), 'base64').toString().split('').reverse().join(''); } };
  const V = 'vt' + hex(10);
  const writer = new m.store.McpStore(file, codec); writer.load();
  const secret = o.env ?? [{ key: 'API_KEY', value: V }];
  const add = (dir: string, env: Array<{ key: string; value: string }>): void => {
    assert.ok(writer.upsert(dir, { name: 'echo', transport: 'stdio', command: 'node', args: ['e.js'], env }).ok, 'the extra is saved');
    assert.ok(writer.setEnabled(dir, 'echo', true, true).ok, 'the extra is enabled and trusted');
  };
  add(ws, o.lock === 'other' ? [] : secret);
  if (o.lock === 'other') add(other, secret);
  if (o.stored) {
    const doc = JSON.parse(fs.readFileSync(file, 'utf8')) as { folders: Record<string, Record<string, unknown>[]> };
    o.stored(doc.folders[ws][0]);
    fs.writeFileSync(file, JSON.stringify(doc));
  }
  prompts.n = 0; saved = true;
  const store = new m.store.McpStore(file, codec); store.load();
  const app = o.app ?? 'claude';
  const agent = { id: 's1', name: 'Ana', cwd: ws, permMode: 'ask', model: 'auto', adapterId: app } as AgentInfo;
  const agents = new Map<string, AgentInfo>();
  const user: Record<string, never> = {};
  const unreadable = { on: false };
  const clock = { t: 1_000_000 };
  const live = o.badStore ? (Object.assign(Object.create(store), { forSession: () => { throw new Error('unreadable store'); } }) as typeof store) : store;
  const cfg = globalFiles({ CLAUDE_CONFIG_DIR: root, CODEX_HOME: root, DURBAR_COPILOT_DIR: copilotDir }, root);
  const files = { copilot: cfg.copilot.file, claude: cfg.claude.file, codex: cfg.codex.file };
  const lists = new GlobalLists(() => cfg);
  const off = [...(o.off ?? [])];
  let emit: (e: AgentEvent) => void = () => undefined;
  const mcp = m.ipc.registerMcpIpc({
    rendererBase: BASE, store: () => live, agents, router: { onEvent: (fn: (e: AgentEvent) => void) => { emit = fn; return () => undefined; }, forAgent: () => ({ id: app, displayName: 'Fake', capabilities: app === 'claude' ? { resumeLoadsOnlyGivenMcp: true } : {}, isLive: () => true, setMcpEnabled: async () => undefined, listMcpTools: async () => [{ name: 'a', description: 'says ' + V }] }), adapterIdOf: () => app } as never, dev: { DURBAR_COPILOT_DIR: copilotDir } as never,
    appOf: (id) => agents.get(id)?.adapterId, now: () => clock.t, savedOff: { read: () => off, readFor: () => off, write: () => undefined },
    globalFor: (id, asked) => { if (unreadable.on) throw new Error('unreadable list'); return { ...sessionGlobalFor(asked ?? agents.get(id)?.adapterId, lists, store.ambientDisabled()), ...user } as never; },
    codexEntries: () => lists.allEntryValues('codex'),
  });
  const held = m.ipc.heldReaderFor({ agents, store: () => store, mcp, now: () => clock.t });
  let size = 0;
  const write = (a: App, v: string): void => {
    const pad = ' '.repeat(++size); // `GlobalLists` reads a file again when its size or time changed: two writes in one tick need another size
    fs.writeFileSync(files[a], a === 'codex' ? `# ${pad}\n[mcp_servers.own]\nurl = "https://x.example.invalid/mcp"\nhttp_headers = { "X-Key" = "${v}" }\n` : JSON.stringify({ pad, mcpServers: { own: { type: 'http', url: 'https://x.example.invalid/mcp', headers: { 'X-Key': v } } } }));
  };
  return { V, T1: 'tu' + hex(9), T2: 'tv' + hex(9), ws, root, agent, agents, store, held, mcp, user, unreadable, clock, prompts, files, write, emit: (e) => emit(e), look: () => mcp.noteFolderSetup({ ...agent, cwd: other }, 'claude', {}) };
}
/** every way a value reaches a session: a typed extra (on, and off for the chat), Claude Code's list, the Copilot CLI list, `.mcp.json`, Codex, and a reference in `.mcp.json` */
const SOURCES = ['typed', 'typedOff', 'claude', 'copilot', 'mcpjson', 'codex', 'reference'] as const;
type Source = (typeof SOURCES)[number];
/** An open chat whose one server has `env`, through the real files, store and start. */
function feedEnv(m: Mods, source: Source, env: Record<string, string>): Rig {
  const app = source === 'copilot' || source === 'codex' ? source : 'claude';
  const typed = source === 'typed' || source === 'typedOff';
  const r = rig(m, { app, off: source === 'typedOff' ? ['echo'] : [], env: typed ? Object.entries(env).map(([key, value]) => ({ key, value })) : [] });
  if (source === 'claude' || source === 'copilot') fs.writeFileSync(r.files[source], JSON.stringify({ mcpServers: { own: { command: 'node', args: [], env } } }));
  if (source === 'codex') fs.writeFileSync(r.files.codex, ['[mcp_servers.own]', 'command = "node"', '[mcp_servers.own.env]', ...Object.entries(env).map(([k, v]) => `${JSON.stringify(k)} = ${JSON.stringify(v)}`)].join('\n'));
  r.store.forSession(r.ws);
  r.mcp.optionsFor('', { agent: r.agent });
  if (source === 'mcpjson' || source === 'reference') r.mcp.noteFolderSetup(r.agent, app, { own: { type: 'stdio', command: 'node', env } });
  r.agents.set('s1', r.agent);
  return r;
}
/** `feedEnv`; for `reference` each value is a variable of Durbar's own environment (`unfeed` removes them) */
const FED = 'DURBAR_T_FEED_';
/** a chat whose list is too long to be read for parts */
const tooLong = (m: Mods): Rig => feedEnv(m, 'claude', Object.fromEntries(Array.from({ length: 200 }, (_x, i) => ['PLAIN' + i, 'v' + i + ' ' + 'word '.repeat(100)])));
function feed(m: Mods, source: Source, env: Record<string, string>): Rig {
  if (source !== 'reference') return feedEnv(m, source, env);
  return feedEnv(m, source, Object.fromEntries(Object.entries(env).map(([k, v], i) => { process.env[FED + i] = v; return [k, '${' + FED + i + '}']; })));
}
const unfeed = (): void => { for (const k of Object.keys(process.env)) if (k.startsWith(FED)) delete process.env[k]; };
/** what, the name, the value, the secret in it: new secrets on each call, none used twice */
const credentialShapes = (): Array<[string, string, string, string]> => {
  const c = (): string => 'cr' + hex(9); const key = (): string => 'aB3' + hex(9); const tok = 'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0' + 'K1l2M3n4P5q6R7s8'; const slash = '/' + 'aB3dE5gH9mN1' + 'qQ/3sT5vW7xY9zA1' + 'bC3dE5fG7';
  const shape = (what: string, name: string, value: (x: string) => string, secret: string): [string, string, string, string] => [what, name, value(secret), secret];
  const same = (x: string): string => x;
  return [
    shape('JSON headers', 'OPENAPI_MCP_HEADERS', (x) => JSON.stringify({ Authorization: 'Bearer ' + x }), c()), shape('JSON key', 'PLAIN_A', (x) => JSON.stringify({ a: [{ api_key: x }] }), c()), shape('URL password', 'DATABASE_URL', (x) => `postgres://app:${x}@db.example.invalid/x`, c()),
    shape('URL query', 'API_BASE', (x) => `https://x.example.invalid/v1?api_key=${x}`, c()), shape('shape in a text', 'PLAIN_B', (x) => `use ${x}, please`, tok), shape('slash key', 'AWS_SECRET_ACCESS_KEY', same, slash), shape('tilde password', 'PASSWORD', same, '~/' + key()),
    shape('token as user', 'REPO_A', (x) => `https://${x}:@x.example.invalid/r`, key()), shape('token before a fixed word', 'REPO_B', (x) => `https://${x}:x-oauth-basic@x.example.invalid/r`, key()), shape('strong name', 'API_TOKEN', same, 'pr!duction' + hex(1)), shape('glued name', 'APITOKEN', same, 'st@ging!' + hex(1)),
    shape('pin', 'PIN_CODE', same, '482913'), shape('letters', 'SMTP_PASSWORD', same, letters(16)), shape('app password', 'GMAIL_APP_PASSWORD', same, [4, 4, 4, 4].map(letters).join(' ')), shape('app password, hyphens', 'APP_PASSWORD', same, [4, 4, 4, 4].map(letters).join('-')), shape('short made password', 'DB_PASS', same, 'k8x2' + 'm9q4'), shape('short groups', 'DB_PASS_B_SECRET', same, 'q7w3-' + 'e5r9'), shape('word with digits', 'DB_SECRET', same, 'Winter' + '24'),
    shape('made URL password', 'DB_URL', (x) => `postgres://me:${x}@db.example.invalid/x`, 'z4x8' + 'c2v6'), shape('slash password', 'DB_PASSWORD', same, '/p4ss!word'), shape('license key', 'LICENSE_TOKEN', same, 'AB12C-DE34F-' + 'GH56J-KL78M'), shape('YAML', 'CONFIG', (x) => `auth:\n  token: ${x}`, c()), shape('YAML, CRLF', 'CONFIG_B', (x) => `auth:\r\n  token:\r\n    ${x}`, c()),
    shape('header lines', 'LINES', (x) => `Accept:\nToken: ${x}`, c()), shape('a header in a header', 'LINES_B', (x) => `header: X-Api-Key: ${x}`, c()), shape('scheme', 'Authorization', (x) => 'ApiKey ' + x, c()), shape('known scheme', 'AUTH_HEADER', (x) => 'Bearer ' + x, c()), shape('session id', 'SESSION_ID', same, key()), shape('cookie', 'Cookie', (x) => `sid=${x}; theme=dark`, key()),
    shape('connection text', 'CONN', (x) => `Server=db;Password=${x};User=me`, c()), shape('loose name', 'SIGNING_KEY', same, key()),
  ];
};
/** the name, the value, and text that must stay readable (with the value itself where the list does not hold every whole value) */
const ordinaryValues = (): Array<[string, string, string]> => [
  ...('MAX_TOKENS=4096 MAX_OUTPUT_TOKENS=8192 TOKENS_PER_MINUTE=60000 TOKENIZER=cl100k_base SEED=12345 PRIMARY_KEY=user_id SORT_KEY=created PARTITION_KEY=tenant CACHE_KEY=default AUTH_SERVER=auth.example.invalid AUTH_BACKEND=database AUTH_STRATEGY=oauth '
    + 'AUTH_PLUGIN=oidc SESSION=work SESSION_STORE=redis SESSION_DRIVER=file CSRF_COOKIE=csrftoken TOKEN_HEADER=Authorization API_KEY_HEADER=X-Api-Key SECRET_BACKEND=vault PASSWORD_POLICY=strong HOOK_EVENT=push PASS_THROUGH=enabled POSTGRES_PASSWORD=changeit REDIS_PASSWORD=hunter2 CACHE_KEY_B=packages/app AUTH_PACKAGE=@acme/auth AUTH_IMAGE=acme/auth:1.2 AUTH_ADMIN=jane@example.invalid SORT_KEY_B=created:desc KEY_BINDING=Ctrl+K LED_PIN=GPIO17 PAD_TOKEN=[PAD] AUTH_VERSION_B=OAuth2 AUTH_PROVIDER_B=Auth0 KEY_ENCODING=Base64 SESSION_LABEL=Sprint24 AUTH_LOGIN=Admin1 KEY_STAGE=Prod1 SESSION_DB=MyAppDb2 SESSION_TITLE=Sesión API_KEY=********').split(' ').map((x): [string, string, string] => [x.split('=')[0], x.split('=')[1], 'plain text']),
  ['PUBLIC_KEY', hex(16), 'plain text'], ['SESSION_OWNER', 'Jane Doe', 'plain text'], ['PROMPT', 'Never print a password: must be kept. Token: required.', 'it must be required'], ['PROMPT_B', 'Token: añade el valor. Password: größer als 8. Secret: don’t say it', 'añade größer don’t say it'], ['PROMPT_C', 'Password: ' + 'gro\u0308ßer', 'gro\u0308ßer'], ['SCHEMA', '{"token":"string","password":"required"}', 'a required string'],
  ['DB_A', 'postgresql://postgres:postgres@localhost/app', 'the postgres user of app'], ['DB_B', 'mysql://root:password@db.example.invalid', 'root has a password'], ['DB_C', 'mongodb://admin:admin@db.example.invalid', 'an admin page'], ['DB_D', 'postgres://my_app@db.example.invalid/x', 'my_app runs'], ['REPO', 'https://jane.doe@x.example.invalid/r', 'jane.doe wrote'],
];

const agent0 = { id: 's1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo;
/** what the window gets of an edit whose path, new path and diff are `t` */
const editOf = (m: Mods, r: Rig, t: string): Edit => outOf0(m.shown.hideMcpEvent(card('', { phase: 'update', mcpServer: undefined, output: undefined, edit: { files: [{ path: t, movedTo: t, kind: 'edit', diff: t, added: 1, removed: 0 }] } } as Partial<Call>), (id) => r.held.ofMcp(id)));
/** `t` in every live sink: a status error, a failed card, an edit's path, new path and diff */
const live = (m: Mods, r: Rig, t: string): unknown[] => {
  const e = editOf(m, r, t);
  return [errOf(m.shown.hideMcpEvent(status(t), (id) => r.held.ofMcp(id))), outOf(m.shown.hideMcpEvent(card(t), (id) => r.held.ofMcp(id))), e.path, e.movedTo, e.diff];
};
/** `t` in replayed history */
const past = (m: Mods, r: Rig, t: string): string | undefined => m.shown.hideMcpHistory({ items: [{ type: 'tool', failed: true, output: t }] }, () => r.held.ofHistory('s1')).items[0].output;

/**
 * Acceptance B: agent app x lock (`open`: the vault is open before the start; `own`, `other`: a value of that folder waits in it) x the extra on or off for this chat x a new, a
 * resumed or a restarted session. Before the start (a chat that is already in the office), after it, after every list was rotated and after every list was half-written: no
 * held value in any sink, ordinary text as sent, and history only neutral while a value of the folder is locked. No probe asks for a prompt; the whole run asks for one at most.
 */
function matrix(m: Mods): number {
  let states = 0;
  for (const app of ['copilot', 'claude', 'codex'] as const) for (const lock of ['open', 'own', 'other'] as const) for (const on of [true, false]) for (const start of ['new', 'resumed', 'restarted'] as const) {
    const at = `matrix: ${app}, vault ${lock}, server ${on ? 'on' : 'off'}, ${start}`;
    const r = rig(m, { app, lock: lock === 'other' ? 'other' : 'own', off: on || start === 'new' ? [] : ['echo'] }); // a new session has no saved switches: the person switches it off after the start
    const REF = 'rf' + hex(9); const [F1, F2] = ['fa' + hex(9), 'fb' + hex(9)];
    process.env.DURBAR_T_MATRIX_TOKEN = REF;
    try {
      const setup = (v: string): void => r.mcp.noteFolderSetup(r.agent, app, { fs: { type: 'stdio', command: 'node', args: ['--k=${DURBAR_T_MATRIX_TOKEN}'], env: { API_TOKEN: v, LOG_LEVEL: 'info' } } });
      if (lock === 'open') r.store.forSession(r.ws);
      const plain = 'level info, port 3000 in ' + r.ws + '/src/a.ts';
      const probe = (when: string, values: readonly string[]): void => {
        const n = r.prompts.n;
        const neutral = !r.store.noPrompt() && lock === 'own' && on; // only before the start of a chat whose server is on
        const strict = !r.store.noPrompt() && lock === 'own';
        for (const v of values) {
          const got = [...live(m, r, `a ${v} b`), past(m, r, `a ${v} b`)];
          assert.ok(!JSON.stringify(got).includes(v), `${at}, ${when}: a held value is shown`);
          assert.deepStrictEqual(got.slice(0, 5), Array(5).fill(neutral ? HELD_UNCHECKED_NEUTRAL : `a ${HELD_MARK} b`), `${at}, ${when}: live`);
        }
        assert.deepStrictEqual(live(m, r, plain), Array(5).fill(neutral ? HELD_UNCHECKED_NEUTRAL : plain), `${at}, ${when}: ordinary text`);
        assert.strictEqual(past(m, r, plain), strict ? HELD_UNCHECKED_NEUTRAL : plain, `${at}, ${when}: history`);
        r.held.all();
        assert.strictEqual(r.prompts.n, n, `${at}, ${when}: a hide path decrypted`);
      };
      r.write(app, r.T1);
      const reads = lock === 'own' && (on || start === 'new'); // the start reads the vault; else the extra is off for the chat: never read, never sent
      const extra = lock === 'open' || reads ? [r.V] : [];
      if (start === 'restarted') { r.agents.set('s1', r.agent); probe('before the start', [r.T1, ...(lock === 'own' && on ? [r.V] : [])]); }
      r.mcp.optionsFor(start === 'restarted' ? 's1' : '', { agent: r.agent, ...(start === 'resumed' ? { sessionId: 's1' } : {}) });
      setup(F1);
      r.agents.set('s1', r.agent);
      if (!on && start === 'new') void ask('agents:setMcp', 's1', 'echo', false);
      if (reads) assert.strictEqual(r.store.noPrompt(), true, `${at}: the start read the vault`);
      const all = [r.T1, F1, REF, ...extra];
      // every list changes before the first event: what the start read counts
      r.write(app, r.T2); r.clock.t += 5000;
      probe('rotated', [...all, r.T2]);
      setup(F2);
      fs.writeFileSync(r.files[app], '{ "mcpServers": { half'); r.clock.t += 5000;
      probe('half-written', [...all, r.T2, F2]);
      assert.strictEqual(r.prompts.n, reads || lock === 'open' ? 1 : 0, `${at}: prompts`);
      // E: no value in a log line, in the reader's error or in clear text in the store's file
      let said = logged.join('\n') + fs.readFileSync(path.join(r.root, 'mcp.json'), 'utf8');
      try { r.held.ofHistory('s1'); } catch (e) { said += String(e) + String((e as Error).stack); }
      assert.ok([...all, r.V, r.T2, F2].every((v) => !said.includes(v)), `${at}: a value in a log, an error or on disk`);
      states++;
    } finally { delete process.env.DURBAR_T_MATRIX_TOKEN; }
  }
  return states;
}

type Edit = { path: string; movedTo?: string; diff?: string; added: number };
const outOf0 = (e: AgentEvent): Edit => (e as unknown as { edit: { files: Edit[] } }).edit.files[0];

async function list(m: Mods, tools: { name: string; description?: string }[]): Promise<Awaited<ReturnType<Mods['tools']['mcpToolsOp']>>> {
  const ad = { displayName: 'Fake', isLive: () => true, listMcpTools: async () => tools };
  return m.tools.mcpToolsOp({ agents, router: { forAgent: () => ad } as never, secrets: () => SECRETS, baseDir: BASE }, 'a1', 'notes');
}

/** the restart, end and resume errors of one text (`mcpRestartOp`, `mcpRestartSessionOp` ending and resuming) */
async function opsErrors(m: Mods, text: string, values: readonly string[] = SECRETS): Promise<string[]> {
  const ad = failing(text);
  const router = { forAgent: () => ad } as never;
  const restart = await m.session.mcpRestartOp({ agents, router, live: () => [{ name: 'notes', status: 'failed' }], off: () => new Set(), secrets: () => values }, new Map(), 'a1', 'notes');
  const sd = { agents, router, busy: () => false, secrets: () => values };
  const end = await m.session.mcpRestartSessionOp({ ...sd, endSession: async () => { throw new ShownError(text); }, resume: async () => undefined } as never, new Set(), 'a1', true);
  const resume = await m.session.mcpRestartSessionOp({ ...sd, endSession: async () => undefined, resume: async () => { throw new ShownError(text); } } as never, new Set(), 'a1', true);
  return [restart.error ?? '', end.error ?? '', resume.error ?? ''];
}

/** Mutants: a text replacement on one compiled module. `dies` is the assert that must fail first. */
const SH = 'mcpshown';
const RD = 'require("../shared/redact")';
const mutants: { name: string; file: (typeof NAMES)[number]; from: string; to: string; dies: string }[] = [
  // the status error not hidden
  { name: 'mcpStatusNotHidden', file: SH, from: 'error: shownError(x.error, values, budget, baseDir)', to: 'error: x.error', dies: 'statusHeldHidden' },
  // the arguments read by the reader that is not closed by a locked value
  { name: 'argsLenientReader', file: 'toolargs', from: '() => v.mcp(e.sessionId)', to: '() => v.text(e.sessionId)', dies: 'argsClosedTooLong' },
  { name: 'argsReaderUnlocks', file: 'heldvalues', from: 'd.noPrompt() ? d.secretValuesFor(id) :', to: 'true ? d.secretValuesFor(id) :', dies: 'argsNeverUnlock' },
  // the card output not hidden
  { name: 'mcpCardNotHidden', file: SH, from: 'output: shownMcp(e.output, values, exports.MCP_CARD_MAX_CHARS, exports.MCP_CARD_READ, budget, baseDir)', to: 'output: e.output', dies: 'cardHeldHidden' },
  // history not hidden
  { name: 'mcpHistoryNotHidden', file: SH, from: 'output: shownMcp(it.output, values, exports.MCP_CARD_MAX_CHARS, exports.MCP_CARD_READ, (0, exports.newSplitBudget)(), baseDir)', to: 'output: it.output', dies: 'historyHeldHidden' },
  // an edit not hidden
  { name: 'mcpEditNotHidden', file: SH, from: 'if (e.edit)\n        out = { ...out, edit: shownEdit(e.edit, values, budget, baseDir) };', to: '', dies: 'editHeldHidden' },
  // the tool list: the session's values not given to the description
  { name: 'mcpToolListNotHidden', file: 'mcptoolsop', from: 'secrets = d.secrets(a.id);', to: 'secrets = [];', dies: 'toolListHeldHidden' },
  // the tool list: the first line before the hide
  { name: 'mcpToolListLineFirst', file: 'mcptoolsop', from: 'const whole = typeof t.description === \'string\' ? (0, mcpshown_1.shownText)(md, t.description.slice(Math.max(0, t.description.search(/\\S/))), secrets, Infinity, exports.MCP_DESC_READ, budget) : undefined;', to: 'const whole = typeof t.description === \'string\' ? (0, mcpshown_1.shownText)(md, String(t.description.split(/\\r?\\n/).find((l) => l.trim()) ?? \'\'), secrets, Infinity, exports.MCP_DESC_READ, budget) : undefined;', dies: 'toolListLineSplitHidden' },
  // the context name: the held values not hidden
  // issue #2443: one mutant per place
  { name: 'mcpOpThrownUnread', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...more(), ...(0, heldvalues_1.heldNow)()])', dies: 'opsSplitHidden: restart' },
  { name: 'opReadCapped', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', to: '(0, mcpshown_1.shownError)(err.message, more()) === \'••••••\' ? \'••••••\' : require(\'./heldvalues\').hideHeld(err.message, (0, heldvalues_1.heldNow)())', dies: 'opsSplitLate' },
  { name: 'opOwnListLeftOut', file: 'ipcerror', from: '[...more(), ...(0, heldvalues_1.heldNow)()]', to: '[...(0, heldvalues_1.heldNow)()]', dies: 'opsExactOtherHeld' },
  { name: 'opEverySessionLeftOut', file: 'ipcerror', from: '[...more(), ...(0, heldvalues_1.heldNow)()]', to: '[...more()]', dies: 'opsOtherSessionLong' },
  { name: 'opReaderThrowOpen', file: 'ipcerror', from: 'catch {\n        return heldvalues_1.HELD_UNCHECKED_NEUTRAL;', to: 'catch {\n        return err.message;', dies: 'opsReaderThrowsOnce' },
  { name: 'startPastCapNeutral', file: 'ipcerror', from: 't === heldvalues_1.HELD_UNCHECKED_NEUTRAL ? heldvalues_1.HELD_UNCHECKED : t', to: 't', dies: 'startPastCap' },
  { name: 'opHiddenTwice', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', to: '(0, mcpshown_1.hideHeldText)((0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap), (0, heldvalues_1.heldNow)(), baseDir, cap)', dies: 'opAtCap' },
  { name: 'toolsHiddenTwice', file: 'mcptoolsop', from: 'failTextWith)(err, \'mcp tools\'', to: 'failTextWith)(new shownerror_1.ShownError((0, mcpshown_1.hideHeldText)(err.message, secrets)), \'mcp tools\'', dies: 'toolsAtCap' },
  { name: 'startCappedAgain', file: 'ipcerror', from: 'hiddenStarts.has(err) ? Infinity : mcpshown_1.HIDE_TEXT_READ', to: 'mcpshown_1.HIDE_TEXT_READ', dies: 'startAtCap' },
  { name: 'bigSearched', file: 'mcpshown', from: 'if (text.length > cap)', to: 'if (text.length > cap && shownText((0, exports.shownMd)(baseDir), text, values, Infinity, Infinity, (0, exports.newSplitBudget)()))', dies: 'failTextBig: not searched' },
  { name: 'blankEndIsSplit', file: 'mcpshown', from: '&& !hiddenEnd(q - k))\n                    return true; // the value runs past the cut read right before', to: ')\n                    return true; // the value runs past the cut read right before', dies: 'cutBeforeBlank' },
  { name: 'blankTailWhole Truncated', file: 'mcpshown', from: 'body(asSent).slice(0, -tail)', to: 'asSent.slice(0, -tail)', dies: 'cutBlankTailTruncated' },
  { name: 'blankOverlapWhole Truncated', file: 'mcpshown', from: 'body(raw).slice(0, -tail)', to: 'raw.slice(0, -tail)', dies: 'cutBlankOverlapTruncated' },
  { name: 'blankTailWhole Hidden', file: 'mcpshown', from: 'body(asSent).slice(0, -tail)', to: 'asSent.slice(0, -tail)', dies: 'cutBlankTailHidden' },
  { name: 'blankOverlapWhole Hidden', file: 'mcpshown', from: 'body(raw).slice(0, -tail)', to: 'raw.slice(0, -tail)', dies: 'cutBlankOverlapHidden' },
  { name: 'blankTailWhole Lines', file: 'mcpshown', from: 'body(asSent).slice(0, -tail)', to: 'asSent.slice(0, -tail)', dies: 'cutBlankTailLines' },
  { name: 'blankOverlapWhole Lines', file: 'mcpshown', from: 'body(raw).slice(0, -tail)', to: 'raw.slice(0, -tail)', dies: 'cutBlankOverlapLines' },
  { name: 'opUnread restart', file: 'mcpsession', from: '(0, ipcerror_1.shownFailure)(err, \'mcp session\', () => d.secrets(a.id), \'Could not restart it.\')', to: '(0, ipcerror_1.failText)(err, \'mcp session\')', dies: 'opsSplitHidden: restart' },
  { name: 'opUnread end', file: 'mcpsession', from: '(0, ipcerror_1.shownFailure)(err, \'mcp session\', () => d.secrets(a.id), \'Could not end the session.\')', to: '(0, ipcerror_1.failText)(err, \'mcp session\')', dies: 'opsSplitHidden: end' },
  { name: 'opUnread resume', file: 'mcpsession', from: '(0, ipcerror_1.shownFailure)(err, \'mcp session\', () => d.secrets(a.id), \'Could not resume the session.\')', to: '(0, ipcerror_1.failText)(err, \'mcp session\')', dies: 'opsSplitHidden: resume' },
  { name: 'opUnread sign-in', file: 'mcpsignin', from: 'signInErrorText(err, () => d.secrets(a.id), \'Could not start the sign-in.\')', to: '(0, ipcerror_1.failText)(err, \'x\')', dies: 'opsSplitHidden: sign-in' },
  { name: 'opUnread idle sign-in', file: 'mcpsignin', from: 'signInErrorText(err, () => d.secrets(a.id), NOT_RUNNING)', to: '(0, ipcerror_1.failText)(err, \'x\')', dies: 'opsSplitHidden: idle sign-in' },
  { name: 'startHideBeforeSplit startSplitResume', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...(0, heldvalues_1.heldOfServers)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...(0, heldvalues_1.heldOfServers)', dies: 'startSplitResume' },
  { name: 'startHideBeforeSplit startSplitSignIn', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...(0, heldvalues_1.heldOfServers)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...(0, heldvalues_1.heldOfServers)', dies: 'startSplitSignIn' },
  { name: 'startHideBeforeSplit startSplitPlain', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...(0, heldvalues_1.heldOfServers)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...(0, heldvalues_1.heldOfServers)', dies: 'startSplitPlain' },
  { name: 'hideTextAlwaysWhole', file: 'mcpshown', from: '(0, exports.newSplitBudget)()) === heldvalues_1.HELD_MARK)', to: '(0, exports.newSplitBudget)()) !== \'\')', dies: 'startOnlyValue' },
  { name: 'failTextHideBeforeSplit', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...more(), ...(0, heldvalues_1.heldNow)()])', dies: 'failTextSplitHidden' },
  { name: 'hideTextUncapped', file: 'mcpshown', from: 'if (text.length > cap)', to: 'if (false)', dies: 'failTextBig: past the cap' },
  { name: 'hideTextCapsJunkOnly', file: 'mcpshown', from: 'if (text.length > cap)', to: 'if (text.length > cap && JUNK_ANY.test(text))', dies: 'failTextBig: plain past the cap' },
  { name: 'opNeutralShown', file: 'mcpshown', from: '!t || t === heldvalues_1.HELD_UNCHECKED_NEUTRAL ? own : t', to: '!t ? own : t', dies: 'failTextBig: own sentence past the cap' },
  { name: 'capCountsNeverSecret failTextNoValues', file: 'mcpshown', from: 'if ((0, heldvalues_1.holdsNothing)(forms))', to: 'if (!values.some((v) => typeof v === \'string\' && v.length >= 4))', dies: 'failTextNoValues' },
  { name: 'capCountsNeverSecret opNoValues', file: 'mcpshown', from: 'if ((0, heldvalues_1.holdsNothing)(forms))', to: 'if (!values.some((v) => typeof v === \'string\' && v.length >= 4))', dies: 'opNoValues' },
  { name: 'capCountsNeverSecret eventNoValues', file: 'mcpshown', from: 'if ((0, heldvalues_1.holdsNothing)(forms))', to: 'if (!values.some((v) => typeof v === \'string\' && v.length >= 4))', dies: 'eventNoValues' },
  { name: 'hideTextCapsNoValues', file: 'mcpshown', from: 'if ((0, heldvalues_1.holdsNothing)(forms))', to: 'if (false)', dies: 'failTextNoValues' },
  { name: 'editCountsNeverSecret', file: 'mcpshown', from: '(0, heldvalues_1.holdsNothing)((0, heldvalues_1.heldForms)(vals))', to: '!vals.some((v) => typeof v === \'string\' && v.length >= 4)', dies: 'editNeverSecret' },
  { name: 'switchReplyRaw', file: 'agentops', from: '(0, ipcerror_1.failText)(err, \'mcp toggle\', \'it was not accepted\')', to: 'String(err.message)', dies: 'switchReplySplit' },
  { name: 'eventHideBeforeSplit', file: 'toolargs', from: 'v.text, v.error, mcpshown_1.hideHeldText)', to: 'v.text, v.error)', dies: 'eventStatusSplit' },
  { name: 'eventSubagentRaw', file: 'heldvalues', from: 'x.type === \'subagent\' ? \'error\'', to: 'x.type === \'subagent\' ? undefined', dies: 'eventSubagentSplit' },
  { name: 'eventRemoteRaw', file: 'heldvalues', from: 'x.type === \'remote\' ? \'reason\'', to: 'x.type === \'remote\' ? undefined', dies: 'eventRemoteSplit' },
  { name: 'eventSandboxRaw', file: 'heldvalues', from: 'hide(x.sandbox.reason)', to: 'x.sandbox.reason', dies: 'eventSandboxSplit' },
  { name: 'eventNoticeRaw', file: 'heldvalues', from: 'hide(x.notice.text)', to: 'x.notice.text', dies: 'eventNoticeSplit' },
  { name: 'activityLineWhole', file: 'heldvalues', from: '(activity ? hideHeld : hideText)(t,', to: 'hideText(t,', dies: 'activityLineExact' },
  { name: 'toolsErrorHideBeforeSplit', file: 'ipcerror', from: '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', to: 'require(\'./heldvalues\').hideHeld(err.message, [...more(), ...(0, heldvalues_1.heldNow)()])', dies: 'toolsErrorOtherHeld' },
  { name: 'overlapUnchecked', file: 'mcpshown', from: 'if (asSent !== raw && splitOverlap(', to: 'if (false && splitOverlap(', dies: 'overlapSinks: server error' },
  { name: 'contextNameUnchecked', file: 'mcpcontextop', from: 'if ((0, mcpshown_1.heldOverlap)(', to: 'if (false && (0, mcpshown_1.heldOverlap)(', dies: 'overlapContextName' },
  { name: 'contextNameCutWhole', file: 'mcpshown', from: 'forms, budget, {}, (0, heldvalues_1.looksCut)(text) ? \'cut\' : false)', to: 'forms, budget, {}, false)', dies: 'overlapContextNameCut' },
  { name: 'overlapAlwaysWhole', file: 'mcpshown', from: 'return splitAt(md, text, union,', to: 'return true || splitAt(md, text, union,', dies: 'overlapOnlyValue: server error' },
  { name: 'overlapReadWhole', file: 'mcpshown', from: 'cutTail ? \'read\' :', to: 'cutTail ? false :', dies: 'overlapCutRead' },
  { name: 'overlapContainedOnly', file: 'mcpshown', from: ' || meets(x, y) || meets(y, x)', to: '', dies: 'overlapEndToStart' },
  { name: 'overlapOwnSkipped', file: 'mcpshown', from: 'else if (splitAt(md, own[i]', to: 'else if (false && splitAt(md, own[i]', dies: 'overlapWholeAndSplit: server error' },
  { name: 'overlapCutNotFound', file: 'mcpshown', from: ' || (cut && mayHold(text, o, true) && (0, heldvalues_1.hideForms)(text, o.exact, opts) !== text)', to: '', dies: 'overlapFoundByCut' },
  { name: 'overlapBudgetNotShared', file: 'mcpshown', from: 'budget.left -= k;', to: 'budget.left -= 0;', dies: 'overlapCost' },
  { name: 'adapterCutWhole cutLongSplit', file: 'mcpshown', from: 'cutRaw ? \'cut\' : false;', to: 'false;', dies: 'cutLongSplit: start error' },
  { name: 'adapterCutWhole cutEllipsisSplit', file: 'mcpshown', from: 'cutRaw ? \'cut\' : false;', to: 'false;', dies: 'cutEllipsisSplit: start error' },
  { name: 'ellipsisNotBefore', file: 'mcpshown', from: 'splitHeld(t.slice(0, (0, heldvalues_1.cutEndOf)(t).end), sw,', to: 'splitHeld(t, sw,', dies: 'cutEllipsisSplit: start error' },
  { name: 'truncatedNotACut', file: 'heldvalues', from: 'const t = CUT_SUFFIX.exec(text.slice(Math.max(0, end - 48), end));', to: 'const t = null;', dies: 'cutTruncatedSplit: start error' },
  { name: 'adapterCutOverlapWhole cutTruncatedOverlap', file: 'mcpshown', from: 'forms, budget, opts, end)', to: 'forms, budget, opts, false)', dies: 'cutTruncatedOverlap: failText' },
  { name: 'adapterCutOverlapWhole cutLongOverlap', file: 'mcpshown', from: 'forms, budget, opts, end)', to: 'forms, budget, opts, false)', dies: 'cutLongOverlap: failText' },
  { name: 'adapterCutOverlapWhole cutEllipsisOverlap', file: 'mcpshown', from: 'forms, budget, opts, end)', to: 'forms, budget, opts, false)', dies: 'cutEllipsisOverlap: failText' },
  { name: 'cutStartIsSplit', file: 'mcpshown', from: 'if (!exact)\n            return false;', to: 'if (exact || !exact)\n            return false;', dies: 'cutOnlyValue' },
  { name: 'encTailGateDropped', file: 'mcpshown', from: ' || encTail(text.slice(0, (0, heldvalues_1.cutEndOf)(text).end)) > 0;', to: ';', dies: 'cutBlankHidden' },
  { name: 'encTailAtTheEnd', file: 'mcpshown', from: '(end === \'cut\' ? t.slice(0, (0, heldvalues_1.cutEndOf)(t).end) : t)', to: 't', dies: 'cutBlankEllipsis' },
  { name: 'mcpContextNameNotHidden', file: 'mcpcontextop', from: 'masked = (0, mcpshown_1.shownText)(md, (0, mcpcost_1.stripUnsafe)((0, heldvalues_1.hideHeld)(raw.slice(0, mcptoolsop_1.MCP_NAME_READ), secrets)), secrets,', to: 'masked = (0, mcpshown_1.shownText)(md, (0, mcpcost_1.stripUnsafe)(raw.slice(0, mcptoolsop_1.MCP_NAME_READ)), [],', dies: 'ctxNameHeldHidden' },
  // the context name: no last hide over the stripped name
  { name: 'mcpContextLastHideDropped', file: 'mcpcontextop', from: 'masked = (0, mcpshown_1.shownText)(md, (0, mcpcost_1.stripUnsafe)((0, heldvalues_1.hideHeld)(raw.slice(0, mcptoolsop_1.MCP_NAME_READ), secrets)), secrets,', to: 'masked = (0, mcpshown_1.shownText)(md, (0, mcpcost_1.stripUnsafe)((0, heldvalues_1.hideHeld)(raw.slice(0, mcptoolsop_1.MCP_NAME_READ), secrets)), [],', dies: 'ctxNameLastHide' },
  // the ops' errors not hidden (restart, end, resume)
  // the sign-in error not hidden
  // unsetVars skips its guard
  { name: 'mcpUnsetVarsSkipped', file: 'mcptoken', from: '(0, heldvalues_1.hideHeld)(n, secrets) !== n', to: 'false', dies: 'unsetVarsHeldNotNamed' },
  // a `${NAME}` reference's value not held
  { name: 'mcpEnvRefDropped', file: 'heldvalues', from: '...placedValues(s), ...referencedValues(s)])', to: '...placedValues(s)])', dies: 'knownRefs' },
  // the same for the lists taken by the Copilot list's rule (`.mcp.json`)
  // the credential of an env value not held
  { name: 'mcpEnvCredentialDropped', file: 'heldvalues', from: 'const c = credentialPart(v); // under any name', to: 'const c = undefined; // under any name', dies: 'envCredentialPart' },
  // review round 1: the vault is still locked and the MCP texts do not say so
  { name: 'mcpLockedNotChecked', file: 'heldvalues', from: 'const ofMcp = (id) => { const e = entry(id); return open(e.v, e.locked); };', to: 'const ofMcp = (id) => entry(id).v;', dies: 'lockedNeutral' },
  // a resume start does not unlock the vault
  { name: 'mcpResumeNoUnlock', file: 'mcpipc', from: 'store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name));', to: '!known && start?.sessionId ? { mcpServers: {}, disabledMcpServers: [...offNow], skipped: [] } : store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name));', dies: 'resumeUnlocks' },
  // the cache not keyed on the store's revision, nor on the start epoch
  { name: 'mcpCacheNoRevision', file: 'heldvalues', from: "\\u0000${d.revision?.() ?? ''}", to: '', dies: 'cacheSaved' },
  { name: 'mcpCacheNoEpoch', file: 'heldvalues', from: "\\u0000${d.epochOf?.(id) ?? ''}", to: '', dies: 'cacheRestart' },
  // what the starts sent is not kept, or never dropped
  { name: 'mcpUserListNotKept', file: 'mcpipc', from: 'addAll(s.values, (0, heldvalues_1.mcpSecretValues)(user));', to: '', dies: 'claudeSchemeLiteral' },
  { name: 'mcpSentNeverDropped', file: 'mcpipc', from: '> KEEP_MS)', to: '> Infinity)', dies: 'rotatedDropped' },
  // `secretValuesFor` answers with no folder values instead of throwing
  { name: 'mcpValuesFailOpen', file: 'mcpipc', from: 'store().forSession(keyOf(a), offSet(agentId) ?? [], (c?.servers ?? []).map((x) => x.name)).mcpServers', to: '{}', dies: 'failClosedValues' },
  // the name's catch returns the raw name
  { name: 'mcpNameCatchRaw', file: 'mcpcontextop', from: "catch {\n        return `unnamed #${(0, crypto_1.createHash)('sha256').update(raw).digest('hex').slice(0, 8)}`;", to: 'catch {\n        return raw;', dies: 'nameCatchClosed' },
  // `knownSecretValues` without the references of a value the store holds
  { name: 'mcpKnownNothing', file: 'mcpstore', from: 'for (const v of (0, heldvalues_1.mcpSecretValues)({ x: McpStore.known(r) }))', to: 'for (const v of [])', dies: 'cacheSaved' },
  // each reference form, and each rule for a plain value
  { name: 'mcpRefEnvForm', file: 'heldvalues', from: '\\$\\{(?:env:)?([A-Za-z_][A-Za-z0-9_]{0,63})(?:', to: '\\$\\{([A-Za-z_][A-Za-z0-9_]{0,63})(?:', dies: 'refEnvForm' },
  { name: 'mcpRefDefaultForm', file: 'heldvalues', from: '(?::-[^}]{0,2000})?\\}', to: '\\}', dies: 'refDefaultForm' },
  { name: 'mcpRefBareForm', file: 'heldvalues', from: '|\\$([A-Za-z_][A-Za-z0-9_]{0,63})/g', to: '/g', dies: 'refBareForm' },
  // review round 2, R1: the locked question ignores the chat's switches, the Copilot CLI names, `enabled` or trust; or history is as lax as a live event
  { name: 'mcpLockedIgnoresOff', file: 'mcpipc', from: '{ off: offSet(agentId) ?? [], reserved: lastCliNames }', to: '{ off: [], reserved: lastCliNames }', dies: 'lockedOffShown' },
  { name: 'mcpLockedIgnoresTaken', file: 'mcpipc', from: '{ off: offSet(agentId) ?? [], reserved: lastCliNames }', to: '{ off: offSet(agentId) ?? [], reserved: [] }', dies: 'lockedTakenShown' },
  { name: 'mcpHistoryLax', file: 'mcpipc', from: 'strict ? store().hasLockedFor(keyOf(a)) :', to: '', dies: 'lockedOffShown' },
  { name: 'mcpLockedIgnoresEnabled', file: 'mcpstore', from: '!r.enabled || off.has(r.name)', to: 'off.has(r.name)', dies: 'lockedNotEnabled' },
  { name: 'mcpLockedIgnoresTrust', file: 'mcpstore', from: "return this.isTrusted(r) ? undefined : 'untrusted';", to: 'return undefined;', dies: 'lockedNotTrusted' },
  // R1: a new session's start reads nothing; the start ignores the names of the Copilot CLI list, or the switches saved for the resumed session; the switch reads nothing
  { name: 'mcpNewSessionNoRead', file: 'mcpipc', from: 'store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name));', to: '!known && !start?.sessionId ? { mcpServers: {}, disabledMcpServers: [...offNow], skipped: [] } : store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name));', dies: 'newSessionReads' },
  { name: 'mcpStartIgnoresTaken', file: 'mcpipc', from: 'store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name))', to: 'store().forSession(keyOf(a), offNow, [])', dies: 'lockedTakenShown' },
  { name: 'mcpStartIgnoresSavedOff', file: 'mcpipc', from: 'store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name))', to: 'store().forSession(keyOf(a), known ? offNow : [], c.servers.map((x) => x.name))', dies: 'resumeSavedOff' },
  { name: 'mcpSwitchNoRead', file: 'mcpipc', from: 'openVault(a, [...(offSet(id) ?? [])], lastCliNames);', to: ';', dies: 'switchOnReads' },
  { name: 'mcpSwitchNoBump', file: 'mcpipc', from: 'saveOff(id);\n            bump(id);', to: 'saveOff(id);', dies: 'switchOffShown' },
  // R2, R7: the values that need no vault are not asked while it is locked; Codex's entries are not read
  { name: 'mcpLockedNoAppValues', file: 'heldvalues', from: 'd.appValuesFor?.(id) ?? []', to: '[]', dies: 'codexOtherLocked' },
  { name: 'mcpCodexNotRead', file: 'mcpipc', from: 'deps.codexEntries?.() ?? []', to: '[]', dies: 'codexOtherLocked' },
  { name: 'mcpOpenNoAppValues', file: 'mcpipc', from: '.mcpServers), s.copilot, s.values);', to: '.mcpServers));', dies: 'cacheRestart' },
  // R3: the list rule, the ordinary names, the reference text and the agent's own folder
  // round 3: the exemptions under a secret-looking name, and its survivors
  { name: 'mcpExtraNotKept', file: 'mcpipc', from: 'for (const v of (0, heldvalues_1.mcpSecretValues)(passed))', to: 'for (const v of [])', dies: 'extraRotatedKept' },
  { name: 'mcpSentForgotten', file: 'mcpipc', from: 'for (const v of (0, heldvalues_1.mcpSecretValues)(passed))', to: 'for (const v of [])', dies: 'sentStaysHeld' },
  { name: 'mcpKeptNoFolder', file: 'mcpipc', from: '`${folderKey}\\u0000${app ?? \'\'}`', to: '`${app ?? \'\'}`', dies: 'keptPerFolder' },
  { name: 'mcpCodexForAll', file: 'mcpipc', from: "app === undefined || app === 'codex'", to: 'true', dies: 'codexOnly' },
  { name: 'mcpLockedErrOpen', file: 'heldvalues', from: 'return d.lockedFor?.(id, strict) === true;\n    }\n    catch {\n        return true;', to: 'return d.lockedFor?.(id, strict) === true;\n    }\n    catch {\n        return false;', dies: 'lockedUnknown' },
  { name: 'mcpGoneNotReset', file: 'mcpipc', from: 's.gone = undefined;', to: ';', dies: 'goneResets' },
  // R4: the start of a new session reads the lists of no app
  { name: 'mcpStartKeepsNothing', file: 'mcpipc', from: 'const keep = keepApp(agentId, a, app, c);', to: 'const keep = known ? keepApp(agentId, a, app, c) : keptFor(keyOf(a), app);', dies: 'codexRotated' },
  // R5: the minute counts from the last look at all, or a start in flight does not count
  { name: 'mcpDropAtOnce', file: 'mcpipc', from: 's.gone ??= now', to: 's.gone ?? 0', dies: 'keptFromLeaving' },
  { name: 'mcpStartNotCounted', file: 'mcpipc', from: 'if (ids.size || s.starts)', to: 'if (ids.size)', dies: 'keptSlowStart' },
  // R6: the masks that must not lose an event fall back to nothing
  { name: 'mcpMaskFallbackEmpty', file: 'mcpipc', from: 'return appValuesFor(agentId);', to: 'return [];', dies: 'maskWithoutStore' },
  // R7: the survivors of round 2
  { name: 'mcpVarsCatchOpen', file: 'mcpsession', from: 'return (0, mcptoken_1.unsetVars)(e, i.envSet, secrets());\n    }\n    catch {\n        return [];', to: 'return (0, mcptoken_1.unsetVars)(e, i.envSet, secrets());\n    }\n    catch {\n        return (0, mcptoken_1.unsetVars)(e, i.envSet, []);', dies: 'varsUnreadable' },
  { name: 'mcpReportReadsAgain', file: 'mcpcontextop', from: 'got = { err: true };', to: 'throw new Error();', dies: 'reportReadOnce' },
  { name: 'mcpFolderSetupNotKept', file: 'mcpipc', from: 'addAll(s.values, (0, heldvalues_1.listedValues)(Object.values(servers ?? {})));', to: '', dies: 'folderSetupSent' },
  // review of PR 2424: the places, the names, the parts of a value, and the literals
  { name: 'mcpWholeIgnored', file: 'heldvalues', from: '...(whole ? [k] : [])', to: '...[]', dies: 'refSecretKeyName' },
  { name: 'mcpNotWhole', file: 'heldvalues', from: "m.index <= 256 && WHOLE_BEFORE.test(before) && after.trim() === ''", to: 'true', dies: 'anyScheme' },
  { name: 'mcpVarNameIgnored', file: 'heldvalues', from: 'for (const n of [name, ', to: 'for (const n of [', dies: 'refSecretVarName' },
  { name: 'mcpPlaceIgnored', file: 'heldvalues', from: 'if (place?.name !== undefined)', to: 'if (false)', dies: 'credentialPlaces' },
  { name: 'mcpEveryPlace', file: 'heldvalues', from: '...(alone ? wholeParts(v) : [])', to: '...wholeParts(v)', dies: 'refPlainNotHeld' },
  { name: 'mcpNamesBareRule', file: 'heldvalues', from: ' && !PUBLIC_END.test(last)', to: '', dies: 'publicNotHeld' },
  { name: 'mcpPwdIsPassword', file: 'heldvalues', from: 'const NOT_SECRET = /^(?:(?:OLD)?PWD|DESKTOP_SESSION)$|', to: 'const NOT_SECRET = /', dies: 'publicNotHeld' },
  { name: 'mcpPathHeld', file: 'heldvalues', from: 'if (pathLike(v) && !(', to: 'if (false && !(', dies: 'slashKeys' },
  { name: 'mcpUrlHeld', file: 'heldvalues', from: 'if (url && !url.keyPath)', to: 'if (false)', dies: 'publicNotHeld' },
  { name: 'mcpUrlPartsShown', file: 'heldvalues', from: '...[...v.matchAll(URL_IN_TEXT)].flatMap((m) => urlCredentials(m[0])?.values ?? [])', to: '', dies: 'everySourceHides' },
  { name: 'mcpShapeShown', file: 'heldvalues', from: '...shapeValues(v), ', to: '', dies: 'everySourceHides' },
  { name: 'mcpBearerPlainAlone', file: 'heldvalues', from: 'plainPassword(bearer) ? [`Bearer ${bearer}`] :', to: '', dies: 'bearerAlwaysHeld' },
  { name: 'mcpNoFlagNegated', file: 'heldvalues', from: '!/^--?no-/i.test(n[1])', to: 'true', dies: 'credentialPlaces' },
  { name: 'mcpUserBeforePassword', file: 'heldvalues', from: "(place?.url === 'user' && keyLike(v))", to: "place?.url === 'user'", dies: 'credentialPlaces' },
  { name: 'mcpKnownSchemesOnly', file: 'heldvalues', from: 'new RegExp(`^\\\\s*(?:${ANY_SCHEME})?$`)', to: "new RegExp(`^\\\\s*${SCHEME_END}$`, 'i')", dies: 'anyScheme' },
  { name: 'mcpTwoWordScheme', file: 'heldvalues', from: 'new RegExp(`^\\\\s*(?:${ANY_SCHEME})?$`)', to: 'new RegExp(`^\\\\s*(?:${ANY_SCHEME})*$`)', dies: 'anyScheme' },
  { name: 'mcpAuthHeaderKnownOnly', file: 'heldvalues', from: 'AUTH_BEFORE.test(before)', to: 'false', dies: 'anySchemeArgs' },
  { name: 'mcpAnySchemeInProse', file: 'heldvalues', from: '[\\\\w-]*authorization["\']?', to: '[\\\\w-]+["\']?', dies: 'anySchemeArgs' },
  { name: 'mcpSchemePartShown', file: 'heldvalues', from: 'credentialPart(v) ?? schemePart(v)', to: 'credentialPart(v)', dies: 'anySchemePart' },
  { name: 'mcpCopilotSchemeShown', file: 'heldvalues', from: 'T560 slice 5)\n            if (whole)\n                out.add(v);\n            if (c)\n                out.add(c);\n            if (parts)', to: 'T560 slice 5)\n            if (whole)\n                out.add(v);\n            if (c)\n                out.add(c);\n            if (false)', dies: 'copilotSchemeLiteral' },
  { name: 'mcpSchemeRefHeld', file: 'heldvalues', from: ' || ONE_SCHEME.test(rest)', to: '', dies: 'anySchemePart' },
  { name: 'mcpSessionIdShown', file: 'heldvalues', from: ' && keyLike(v);\n}', to: ' && false;\n}', dies: 'sessionIds' },
  { name: 'mcpSessionIdAlways', file: 'heldvalues', from: ' && keyLike(v);\n}', to: ';\n}', dies: 'sessionIds' },
  { name: 'mcpFolderSetupListRule', file: 'mcpipc', from: '(0, heldvalues_1.listedValues)(Object.values(servers ?? {}))', to: '(0, heldvalues_1.copilotListValues)(Object.values(servers ?? {}))', dies: 'everySourceShows' },
  { name: 'mcpLooseOrdinary', file: 'heldvalues', from: "return !(kind === 'strong' ? plainPassword(v) : ordinary(v));", to: 'return true;', dies: 'everySourceShows' },
  { name: 'mcpReferenceHeld', file: 'heldvalues', from: ' || onlyReference(k, v, env)', to: '', dies: 'anySchemePart' },
  { name: 'mcpSchemeBlankRuns', file: 'heldvalues', from: '\\S{0,3})?$/i;', to: '\\S{0,3})?\\s*$/i;', dies: 'schemeLinear' },
  { name: 'mcpLiteralBracesShown', file: 'heldvalues', from: 'return nameKind(name) === undefined ||', to: 'return true ||', dies: 'referenceNotValue' },
  { name: 'mcpListRefDropped', file: 'heldvalues', from: '...placedValues(s), ...referencedValues(s, env)])', to: '...placedValues(s)])', dies: 'folderSetupSent' },
  { name: 'mcpCopilotRefDropped', file: 'heldvalues', from: '...placedValues(m), ...referencedValues(m)])', to: '...placedValues(m)])', dies: 'copilotAsMain' },
  // a value that could not be decrypted counts as known, is forgotten by a save or an edit, or the handlers do not ask
  { name: 'mcpRefusedOpen', file: 'mcpstore', from: '!start && s.unread === true', to: 'false', dies: 'refusedKeychain' },
  { name: 'mcpUnreadLocksLive', file: 'mcpstore', from: '!start && s.unread === true', to: 's.unread === true', dies: 'refusedStaysKnown' },
  { name: 'mcpLockedNotCounted', file: 'mcpstore', from: '(waits(s) || unread(s))', to: 'unread(s)', dies: 'lockedNeutral' },
  { name: 'mcpRefusedRowOpen', file: 'mcpipc', from: 'if (lockedFor(agentId))', to: 'if (false)', dies: 'toolListRefused' },
  { name: 'mcpUnreadForgotten', file: 'mcpstore', from: 's.value === undefined && s.unread ? { unread: true } : {}', to: '{}', dies: 'refusedStaysKnown' },
  { name: 'mcpUnreadLostInEdit', file: 'mcpstore', from: '...(o?.unread ? { unread: true } : {})', to: '', dies: 'refusedStaysKnown' },
  // the ops' errors: shown raw, or the neutral sentence in place of the op's own; an unknown agent open
  { name: 'mcpOpsErrorRaw', file: 'ipcerror', from: 'return (0, mcpshown_1.shownOpError)(shape(text), values, own);', to: 'return String(err.message);', dies: 'opsErrorHeldHidden' },
  { name: 'mcpOpsErrorNotHidden', file: SH, from: 'const t = shownError(text, values)?.trim();', to: "const t = typeof values === 'function' && (() => { try { values(); } catch { return true; } return false; })() ? undefined : String(text);", dies: 'overlapSinks: op error' },
  { name: 'mcpOpsNeutral', file: SH, from: 't === heldvalues_1.HELD_UNCHECKED_NEUTRAL', to: 'false', dies: 'opsOwnSentence' },
  { name: 'mcpUnknownOpen', file: 'heldvalues', from: 'return { v: read(id), locked: true };', to: 'return { v: read(id), locked: false };', dies: 'unknownAgentClosed' },
  { name: 'mcpUnknownHistoryOpen', file: 'heldvalues', from: 'd.folderKeyOf(id) === undefined || lockedNow(id, true)', to: 'lockedNow(id, true)', dies: 'unknownAgentClosed' },
  // review of PR 2424, round 2
  { name: 'mcpTypedPartsShown', file: 'heldvalues', from: 'holds the token too\n            if (c)\n                out.add(c);\n            if (parts)', to: 'holds the token too\n            if (c)\n                out.add(c);\n            if (false)', dies: 'claudeSchemeLiteral' },
  { name: 'mcpJsonNotRead', file: 'heldvalues', from: 'json = JSON.parse(v);', to: ';', dies: 'textPlaces' },
  { name: 'mcpPairsNotRead', file: 'heldvalues', from: 'let m = pairs.exec(v); m; m', to: 'let m = null; m; m', dies: 'textPlaces' },
  { name: 'mcpFlagsNotRead', file: 'heldvalues', from: '...flagValues(args).flatMap(', to: '...[].flatMap(', dies: 'textPlaces' },
  { name: 'mcpRandomPath', file: 'heldvalues', from: ' && !v.split(/[\\\\/:]+/).some(randomSegment)', to: '', dies: 'everySourceHides' },
  { name: 'mcpRandomLetters', file: 'heldvalues', from: ' || randomLetters(s);', to: ';', dies: 'slashKeys' },
  { name: 'mcpStrongPlainAlone', file: 'heldvalues', from: "return kind === 'strong' ? writtenForms(name, v, flag) : [];", to: "return kind === 'strong' ? [v] : [];", dies: 'ordinaryWords' },
  { name: 'mcpWrittenFormShown', file: 'heldvalues', from: "return kind === 'strong' ? writtenForms(name, v, flag) : [];", to: 'return [];', dies: 'ordinaryWords' },
  { name: 'mcpPublicKeyHeld', file: 'heldvalues', from: '|public[-_. ]?key$/i', to: '/i', dies: 'everySourceShows' },
  { name: 'mcpPlainPasswordAlone', file: 'heldvalues', from: 'plainPassword(p) ? [`:${p}@`] : decoded(p)', to: 'decoded(p)', dies: 'credentialPlaces' },
  { name: 'mcpLoneUserHeld', file: 'heldvalues', from: '(keyLike(user) || (colon >= 0 && !pass && !plainPassword(user)) ?', to: '(user ?', dies: 'everySourceShows' },
  { name: 'mcpEmptyPasswordUser', file: 'heldvalues', from: '(colon >= 0 && !pass && !plainPassword(user))', to: '(colon >= 0 && !pass)', dies: 'plainUserShown' },
  { name: 'mcpTokenUserShown', file: 'heldvalues', from: '(keyLike(user) || (colon >= 0 && !pass && !plainPassword(user)) ?', to: '(false ?', dies: 'everySourceHides' },
  { name: 'mcpPartShown', file: 'heldvalues', from: 'const alone = part ||', to: 'const alone =', dies: 'partReference' },
  { name: 'mcpPartAnyValue', file: 'heldvalues', from: 'nameKind(k) !== undefined && keyLike(v)', to: 'nameKind(k) !== undefined', dies: 'publicNotHeld' },
  { name: 'mcpCookiePartShown', file: 'heldvalues', from: '.map((m) => m[1]).filter(keyLike)', to: '.filter(() => false)', dies: 'everySourceHides' },
  { name: 'mcpNoStoreKnown', file: 'mcpstore', from: "(s.value === undefined ? s.unread : s.value !== '')", to: '(s.value === undefined && s.unread)', dies: 'noSecretStore' },
  { name: 'mcpGoneStoreKnown', file: 'mcpstore', from: 'for (const s of waiting)\n                s.unread = true;', to: '', dies: 'noSecretStore' },
  { name: 'mcpTooMuchRead', file: 'heldvalues', from: 'let left = exports.PARTS_READ_MAX;', to: 'let left = Infinity;', dies: 'tooMuchText' },
  { name: 'mcpTooMuchShown', file: 'mcpipc', from: '?.tooLong === true ||', to: '?.tooLong === 1 ||', dies: 'tooMuchText' },
  { name: 'mcpTooMuchTyped', file: 'mcpstore', from: '(0, heldvalues_1.tooMuchText)(passed.map((r) => McpStore.known(r))) ||', to: '', dies: 'tooMuchText' },
  { name: 'mcpReadAgain', file: 'heldvalues', from: 'if (known)\n        return known;', to: '', dies: 'readOnce' },
  { name: 'mcpSeenByName', file: 'heldvalues', from: "const kind = [whole ? k : '', alone, place?.name, place?.flag, place?.url, name].join(' ');", to: 'const kind = name;', dies: 'seenByPlace' },
  { name: 'mcpToolListOpen', file: 'mcpipc', from: 'secrets: shownValuesFor, orgTool', to: 'secrets: secretValuesFor, orgTool', dies: 'toolListRefused' },
  { name: 'mcpRowOpen', file: 'mcpipc', from: 'secrets: () => shownValuesFor(a.id)', to: 'secrets: () => secretValuesFor(a.id)', dies: 'rowRefused' },
  // round 3 of PR 2424
  { name: 'mcpPairAfterSlash', file: 'heldvalues', from: '(?<![\\w.\\/@-])', to: '(?<![\\w.-])', dies: 'pairPlaces' },
  { name: 'mcpPairNoNextName', file: 'heldvalues', from: "if (m[2].endsWith(':') && m[2].length <= 65)", to: 'if (false)', dies: 'pairPlaces' },
  { name: 'mcpPairNoNextLine', file: 'heldvalues', from: '(?:\\r?\\n[ \\t]+)?(?!', to: '(?!', dies: 'pairPlaces' },
  { name: 'mcpIdentifierMixed', file: 'heldvalues', from: 'mixed.length === 1 &&', to: 'mixed.length > 0 && mixed.every((w) => w.length <= 8) &&', dies: 'ordinaryWords' },
  { name: 'mcpLicenseKeyShown', file: 'heldvalues', from: '|| LICENSE_KEY.test(v)', to: '', dies: 'ordinaryWords' },
  { name: 'mcpIdentifierAnyLength', file: 'heldvalues', from: 'v.length > IDENTIFIER_MAX ||', to: '', dies: 'ordinaryWords' },
  { name: 'mcpNoPieces', file: 'heldvalues', from: 'v.split(/[\\/\\\\:@+=()[\\]<>\\s]+/).every(identifier)', to: 'identifier(v)', dies: 'ordinaryWords' },
  { name: 'mcpRandomLettersLost', file: 'heldvalues', from: '(tokenLike(v) || (v.length >= 16 && randomLetters(v)))', to: 'tokenLike(v)', dies: 'lettersKey' },
  { name: 'mcpSlashPassword', file: 'heldvalues', from: '&& !(PASS_END.test(name) && /^[\\\\/][^\\\\/]+$/.test(v))', to: '', dies: 'everySourceHides' },
  { name: 'mcpBase64Path', file: 'heldvalues', from: ' || /[+=]/.test(s)', to: '', dies: 'plusSegment' },
  { name: 'mcpStartTooLong', file: 'mcpipc', from: 'keep.tooLong ||= (0, heldvalues_1.tooMuchText)(Object.values(passed));', to: '', dies: 'startTooLong' },
  { name: 'mcpPartsKept', file: 'heldvalues', from: 'if (partsChars > PARTS_KEEP)', to: 'if (false)', dies: 'partsDropped' },
  { name: 'mcpRowAlwaysEarlier', file: 'mcpstore', from: 's.value === undefined && s.unread) ?', to: 's.value === undefined) ?', dies: 'rowSaysWhatToDo' },
  { name: 'mcpRowEmptyMissing', file: 'mcpstore', from: 's.value === undefined && !this.isSet(s)', to: '!this.isSet(s)', dies: 'rowSaysWhatToDo' },
  // round 4 of PR 2424
  { name: 'mcpMadeLetters', file: 'heldvalues', from: '(?<![A-Za-z])(?:[a-z]{16,}|[A-Z]{16,})(?![A-Za-z])|', to: '', dies: 'madePasswords' },
  { name: 'mcpMadeDigits', file: 'heldvalues', from: '(?![A-Za-z])|\\d{6}/', to: '(?![A-Za-z])/', dies: 'madePasswords' },
  { name: 'mcpMadeGroups', file: 'heldvalues', from: '|| /^[A-Za-z]{4}(?:[ -][A-Za-z]{4}){3}$/.test(v)', to: '', dies: 'madePasswords' },
  { name: 'mcpMadeChanges', file: 'heldvalues', from: 'r.length >= 8 && /\\d[A-Za-z]/.test(r)', to: 'false', dies: 'madePasswords' },
  { name: 'mcpMadeEven', file: 'heldvalues', from: "(even ? [groups.join('')] : [])", to: '[]', dies: 'madePasswords' },
  { name: 'mcpMadeBothCases', file: 'heldvalues', from: 'runs.some(tokenLike) ||', to: '', dies: 'madePasswords' },
  { name: 'mcpMadeUrlPassword', file: 'heldvalues', from: 'plainPassword(p) ? [`:${p}@`]', to: 'ordinary(p) ? [`:${p}@`]', dies: 'madeKeysEverywhere' },
  { name: 'mcpMadeBearer', file: 'heldvalues', from: 'plainPassword(bearer)', to: 'ordinary(bearer)', dies: 'madePasswords' },
  { name: 'mcpBearerWordForm', file: 'heldvalues', from: "&& !(kind === 'strong' && KNOWN_SCHEME.test(v))", to: '', dies: 'madePasswords' },
  { name: 'mcpWordDigits', file: 'heldvalues', from: "/^\\D{3,}\\d{1,3}$/.test(w) ? w.replace(/\\d+$/, '') : w", to: 'w', dies: 'madePasswords' },
  // round 5 of PR 2424
  { name: 'mcpLongDigits', file: 'heldvalues', from: '/^\\D{3,}\\d{1,3}$/', to: '/^.{3,}\\d{1,3}$/', dies: 'longDigits' },
  { name: 'mcpNoFlagForms', file: 'heldvalues', from: '[`${flag} ${v}`, `${flag}=${v}`]', to: '[]', dies: 'flagForms' },
  { name: 'mcpFlagBeforeFlag', file: 'heldvalues', from: 'flag && !/^--?[A-Za-z]/.test(v)', to: 'flag', dies: 'flagForms' },
  { name: 'mcpFlagArgument', file: 'heldvalues', from: 'heldAs(k, v, flag)', to: 'heldAs(k, v)', dies: 'flagForms' },
  { name: 'mcpFlagInText', file: 'heldvalues', from: 'out.push(...heldAs(k, x, flag));', to: 'out.push(...heldAs(k, x));', dies: 'flagForms' },
  { name: 'mcpFlagReference', file: 'heldvalues', from: 'heldAs(place.name, v, place.flag)', to: 'heldAs(place.name, v)', dies: 'flagForms' },
  { name: 'mcpFlagAsVariable', file: 'heldvalues', from: 'nameKind(flag ?? name)', to: 'nameKind(name)', dies: 'pwdFlag' },
  { name: 'mcpFlagPlaceAsVariable', file: 'heldvalues', from: "nameKind(n[1].startsWith('-') ? n[1] : name)", to: 'nameKind(name)', dies: 'pwdFlag' },
  { name: 'mcpJoinedArgPart', file: 'heldvalues', from: '...args.flatMap(joinedValue),', to: '', dies: 'joinedArgs' },
  { name: 'mcpQueryPlusKept', file: 'heldvalues', from: "nameKind(name) === 'strong' && passphrase(spaced)", to: 'false', dies: 'joinedArgs' },
  { name: 'mcpUnreadOfSkipped', file: 'mcpstore', from: '!this.startSkips(r, new Set(), new Set()) && ', to: '', dies: 'unreadSkipped' },
  { name: 'mcpThreeWords', file: 'heldvalues', from: '.length >= 2;', to: '.length >= 3;', dies: 'passphrases' },
  { name: 'mcpSeenWithoutFlag', file: 'heldvalues', from: 'place?.name, place?.flag, place?.url', to: 'place?.name, place?.url', dies: 'seenByPlace' },
  { name: 'mcpTwoDigits', file: 'heldvalues', from: '\\d{1,3}$/.test(w)', to: '\\d{1,2}$/.test(w)', dies: 'threeDigits' },
  { name: 'mcpErrorEventsOpen', file: 'heldvalues', from: '|| d.restorable?.(id) === true)', to: ')', dies: 'resumedUnread' },
  { name: 'mcpUnknownErrorOpen', file: 'heldvalues', from: 'd.folderKeyOf(id) === undefined || d.restorable?.(id) === true', to: 'd.restorable?.(id) === true', dies: 'unknownErrorClosed' },
  { name: 'mcpErrorStatusOpen', file: 'heldvalues', from: 'const values = activity ? valuesFor', to: "const values = x.type === 'status' ? valuesFor", dies: 'resumedUnread' },
  { name: 'mcpRestorableUnwired', file: 'mcpipc', from: 'restorable: d.mcp.restorable,', to: '', dies: 'resumedUnread' },
  { name: 'mcpNoPassphrase', file: 'heldvalues', from: 'passphrase(v) || ', to: '', dies: 'passphrases' },
  { name: 'mcpPassphrasePath', file: 'heldvalues', from: '!/[\\\\/]/.test(v) && ', to: '', dies: 'passphrases' },
  { name: 'mcpPassphraseScheme', file: 'heldvalues', from: 'Digest|Negotiate|ApiKey', to: 'Digest|Negotiate', dies: 'passphrases' },
  { name: 'mcpResumedOpen', file: 'mcpipc', from: ' || mayRestore(agentId, keyOf(a))', to: '', dies: 'resumedUnread' },
  { name: 'mcpResumeNotNoted', file: 'mcpipc', from: 'resumed.add(start.sessionId);', to: ';', dies: 'resumedUnread' },
  { name: 'mcpUnreadNotAsked', file: 'mcpstore', from: 's.value === undefined && s.unread === true));', to: 'false));', dies: 'resumedUnread' },
  { name: 'mcpWordLength', file: 'heldvalues', from: '(?=.{1,20}$)', to: '', dies: 'madePasswords' },
  { name: 'mcpAsciiWords', file: 'heldvalues', from: "(/^[A-Za-z]*$/.test(w) ? w :", to: "(/^[A-Za-z]*$/.test(w) ? w : true ? '!' :", dies: 'madePasswords' },
  { name: 'mcpMarksNotWords', file: 'heldvalues', from: ".normalize('NFC')", to: ".normalize('NFD').replace(/\\p{M}+/gu, '!')", dies: 'madePasswords' },
  { name: 'mcpApostropheNotWord', file: 'heldvalues', from: "|(?<=\\p{L})['’](?=\\p{L})", to: '', dies: 'madePasswords' },
  { name: 'mcpSignsHeld', file: 'heldvalues', from: '!/[\\p{L}\\p{N}]/u.test(v) ||', to: '', dies: 'madePasswords' },
  // the two suffixes an earlier cut writes
  { name: 'mcpCutSuffixIgnored', file: 'heldvalues', from: 'const t = CUT_SUFFIX.exec(text.slice(Math.max(0, end - 48), end));', to: 'const t = null;', dies: 'cutSuffixHidden' },
  // the cut before the hide (a value across the 300 cut leaves its head)
  { name: 'mcpCutBeforeHide', file: SH, from: "typeof text === 'string' ? text : String(text)", to: '(0, redact_1.cut)(String(text), max)', dies: 'statusHideBeforeCut' },
  // the getter open: unreadable values show the text
  { name: 'mcpGetterOpen', file: SH, from: 'catch {\n        return heldvalues_1.HELD_UNCHECKED_NEUTRAL;\n    }\n}\n/** A server', to: 'catch {\n        return String(text);\n    }\n}\n/** A server', dies: 'statusUnreadable' },
  // a shape mask comes back on a card, an error, an edit: the token that is not held must show
  { name: 'mcpShapeStillMasked', file: SH, from: "return (0, redact_1.cut)(out, max).replace(exports.TRUNCATED_END, '');", to: `return ${RD}.redact((0, redact_1.cut)(out, max)).replace(exports.TRUNCATED_END, '');`, dies: 'statusAsSent' },
  // the home-path mask comes back
  { name: 'mcpHomePathStillMasked', file: SH, from: "return (0, redact_1.cut)(out, max).replace(exports.TRUNCATED_END, '');", to: `return ${RD}.maskHomePaths((0, redact_1.cut)(out, max)).replace(exports.TRUNCATED_END, '');`, dies: 'statusAsSent' },
];

/** runs the one check a mutant must die at (every check for every mutant took minutes; the real modules run them all): its name when it fails at its own assert */
async function failureOf(m: Mods, dies: string): Promise<string | undefined> {
  const check = dies.split(':')[0]; // `dies` is the check's name, or its name and the one assert's own words
  assert.strictEqual(checks.filter(([name]) => name === check).length, 1, `one check named ${check}`);
  for (const [name, fn] of checks) {
    if (name !== check) continue;
    try { await fn(m); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw new Error(`check ${name} threw ${e instanceof Error ? e.name + ': ' + e.message : typeof e}, not an assertion`);
      const said = String(e.message).split(/[\s:]/)[0];
      if (said !== name) throw new Error(`check ${name} failed with another message: ${String(e.message).slice(0, 200)}`);
      return dies.includes(':') && String(e.message).split('\n')[0].startsWith(dies) ? dies : name;
    }
  }
  return undefined;
}

/** copies of every module under test, each loading the copies of the others, the named one mutated */
function loadCopies(mutated?: { file: (typeof NAMES)[number]; from: string; to: string }): { mods: Mods; files: string[] } {
  const tag = `.mutant-${process.pid}`;
  const files: string[] = [];
  const mods: Partial<Mods> = {};
  for (const n of NAMES) {
    let src = fs.readFileSync(path.join(DIR, n + '.js'), 'utf8');
    if (mutated && mutated.file === n) {
      assert.strictEqual(src.split(mutated.from).length, 2, `anchor of the mutant in ${n}.js must be there exactly once`);
      src = src.split(mutated.from).join(mutated.to);
    }
    for (const o of NAMES) src = src.split(`require("./${o}")`).join(`require("./${o}${tag}")`);
    const f = path.join(DIR, n + tag + '.js');
    fs.writeFileSync(f, src);
    files.push(f);
  }
  try {
    for (const n of NAMES) (mods as Record<string, unknown>)[KEY[n]] = require(path.join(DIR, n + tag + '.js'));
  } catch (e) { cleanup(files); throw e; }
  return { mods: mods as Mods, files };
}
function cleanup(files: string[]): void {
  for (const f of files) { fs.rmSync(f, { force: true }); delete require.cache[f]; }
}

async function main(): Promise<void> {
  // the real modules: every assert passes
  const real: Mods = { shown: require(path.join(DIR, 'mcpshown.js')), tools: require(path.join(DIR, 'mcptoolsop.js')), session: require(path.join(DIR, 'mcpsession.js')), signin: require(path.join(DIR, 'mcpsignin.js')), context: require(path.join(DIR, 'mcpcontextop.js')), token: require(path.join(DIR, 'mcptoken.js')), held: require(path.join(DIR, 'heldvalues.js')), store: require(path.join(DIR, 'mcpstore.js')), ipc: require(path.join(DIR, 'mcpipc.js')), args: require(path.join(DIR, 'toolargs.js')), err: require(path.join(DIR, 'ipcerror.js')), ops: require(path.join(DIR, 'agentops.js')) };
  for (const [, fn] of checks) await fn(real);

  let killed = 0;
  for (const mu of mutants) {
    const { mods, files } = loadCopies(mu);
    try {
      const died = await failureOf(mods, mu.dies);
      assert.strictEqual(died, mu.dies, `mutant ${mu.name} must die at ${mu.dies}, died at ${died ?? 'nothing (survived)'}`);
      killed++;
    } finally { cleanup(files); }
  }
  assert.strictEqual(killed, mutants.length);
  assert.strictEqual(checks.length, 200);
  assert.strictEqual(mutants.length, 237);
  console.log(`test-mcp-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
}

main().catch((e) => { console.error(e); process.exit(1); });
