/**
 * Spec 120 T550 (slice D), T555 (FR-446), T556 (FR-449), FR-450: planted-marker tests for what Durbar says about MCP servers. A marker
 * with a random body, made at run time (no committed shape, no secret format), is planted in every field an MCP server has besides its
 * name; each sink is read back and must hold neither the marker nor any 8-letter piece of it (a cut copy is a leak too).
 * `npm run test:marker-mcp`. No Electron (a stand-in module), no network, no credits.
 *
 *  1. the Durbar MCP read tools (E4, FR-446): all seven tools over deps whose Copilot CLI entries and folder extras carry the marker in
 *     their command, arguments, URL, working directory, tool list, env and header key names and values (a real `McpStore` holding
 *     values, and a view with planted extra fields); each server must be exactly its name, transport, on/off and health;
 *  2. the window (FR-449): main's real MCP IPC handlers (`registerMcpIpc`, spec 069's `ipc/mcpglobal`) on a stand-in for electron, with
 *     env and header values the person entered (folder extras) and values in the agent apps' own lists (Copilot CLI, Claude Code,
 *     Codex) and in a folder's `.vscode/mcp.json`; every reply of every `mcp:*` handler and `agents:mcp` is read back; a held value is
 *     "set" or "not set" only;
 *  3. the log (FR-449): every console line written while those handlers and the store run (save, a restart that reads the file back);
 *  4. the simulator's copy (FR-449): `sim.ts` keeps its own MCP extras and global-list reviews (a page script cannot import main's);
 *     it is run from its source, the way test:marker-activity runs it, and fed the same held values;
 *  5. one mutant per sink, on a copy of its compiled file (or of the simulator's source): each writes the marker into that sink and must
 *     fail at that sink's own assert text (a kill by a compile error, a missing file or another assert is not a kill).
 *
 * The agent app that starts a server gets its values in the session's MCP config: that is what the values are for (spec 019), not a
 * sink. The adapters' debug lines with held values are in test:marker-adapters (the Copilot `mcp:` line).
 */
import './safetext-shared'; // agents:mcpTools marks hidden characters with the source tree's mdplain.js (spec 120 T560 slice 4)
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import * as ts from 'typescript';
import { FakeAdapter } from '../src/adapters/fake';
import { tmpDir } from './test-tmp';

type RT = typeof import('../src/main/mcp/readtools');
type ToolsMod = typeof import('../src/main/mcp/tools');
/** The description check alone, for the description mutants (a copy of tools.js). */
async function descOf(mod: ToolsMod): Promise<void> {
  assert.strictEqual(mod.READ_TOOLS.find((t) => t.name === 'durbar_mcp_state')!.description, MCP_STATE_DESC, SAYS_DESC);
}
type StoreMod = typeof import('../src/main/mcpstore');
type IpcMod = typeof import('../src/main/mcpipc');
type GlobalIpcMod = typeof import('../src/main/ipc/mcpglobal');
type GlobalIoMod = typeof import('../src/main/mcpglobalio');

/** D2: a random body made now, lower-case letters only, so an 8-letter piece cannot turn up by chance in a number, an id or a time. */
const MARKER = 'mk' + Array.from({ length: 24 }, () => String.fromCharCode(97 + randomInt(26))).join(''); // unbiased (CodeQL js/biased-cryptographic-random)
const PIECES = Array.from({ length: MARKER.length - 9 }, (_, i) => MARKER.slice(i + 2, i + 10));
/** The marker, or an 8-letter piece of its body, in `text`. */
const leak = (text: string): string | undefined => (text.includes(MARKER) ? MARKER : PIECES.find((p) => text.includes(p)));
const around = (text: string, hit: string): string => { const i = text.indexOf(hit); return JSON.stringify(text.slice(Math.max(0, i - 80), i + 40)); };

/** Review of #2340 (Q1): a Copilot CLI name is the person's own text, bounded to 48 characters like a folder extra's (`NAME_RE`). */
const LONG_NAME = 'cli-long-' + 'n'.repeat(39) + MARKER;
/** Review of #2340 (R1, R7): the description an MCP client reads, compared whole, so it can promise no field the answer lacks. */
const MCP_STATE_DESC = 'MCP servers Durbar agents use: the Copilot CLI list and per-folder extras, each server\'s name, transport, on/off and health only.';
const SAYS_DESC = 'Durbar MCP read tools: the durbar_mcp_state description names only the fields the answer has';
/** Review of #2340 (R9): a name is cut by code point, so a character outside the BMP is never split. */
const ASTRAL_NAME = 'cli-astral-' + 'a'.repeat(36) + '\u{1F600}' + 'tail';
const SAYS_READ = 'Durbar MCP read tools: no planted marker';
const SAYS_READ_SHAPE = 'Durbar MCP read tools: each server is its name, transport, on/off and health (FR-446)';
const SAYS_WINDOW = 'window (MCP IPC replies): no held value';
const SAYS_LOG = 'log (console lines of the MCP store and IPC): no held value';
const SAYS_ACTIVITY = 'activity lines (mcp-restart rows main saves and shows): no held value';
const SAYS_PUSH = 'window push (mcp-context): no held value';
const SAYS_SIM = 'simulator window (MCP replies): no held value';

// a stand-in for electron, before anything that imports it is loaded (as test-mcp-switchpersist does)
const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
{
  const electronPath = require.resolve('electron');
  const fake = {
    ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined },
    app: { getVersion: () => '0.0.0', getPath: () => os.tmpdir() },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => assert.fail('never the browser') },
    safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
  };
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
}
// eslint-disable-next-line @typescript-eslint/no-require-imports
(require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);

/** A codec as the OS secret store gives one: the values are kept, encrypted (here: reversed and hex, so the file holds no plain marker). */
const codec = { available: () => true, encrypt: (s: string) => Buffer.from([...s].reverse().join('')).toString('hex'), decrypt: (b: string) => [...Buffer.from(b, 'hex').toString()].reverse().join('') };

/** Runs `fn` with every console method captured; returns the lines. */
async function captured(fn: () => Promise<void>): Promise<string[]> {
  const lines: string[] = [];
  const c = console as unknown as Record<string, (...a: unknown[]) => void>;
  const keep: Record<string, (...a: unknown[]) => void> = {};
  for (const k of ['log', 'info', 'warn', 'error', 'debug', 'trace']) { keep[k] = c[k]; c[k] = (...a: unknown[]) => { lines.push(a.map(String).join(' ')); }; }
  try { await fn(); } finally { for (const k of Object.keys(keep)) c[k] = keep[k]; }
  return lines;
}

/** One folder with the agent apps' lists, a `.vscode/mcp.json` and a Copilot CLI list, every value field holding the marker. */
function plantFiles(root: string): { ws: string; copilotDir: string; files: Record<'copilot' | 'claude' | 'codex', { app: 'copilot' | 'claude' | 'codex'; file: string; label: string }> } {
  const ws = path.join(root, 'ws');
  const copilotDir = path.join(root, 'copilot');
  fs.mkdirSync(path.join(ws, '.vscode'), { recursive: true });
  fs.mkdirSync(copilotDir, { recursive: true });
  fs.writeFileSync(path.join(copilotDir, 'mcp-config.json'), JSON.stringify({ mcpServers: {
    wiki: { type: 'http', url: 'https://wiki.example.test/mcp', headers: { Authorization: `Bearer ${MARKER}` } },
    tool: { type: 'stdio', command: 'tool-mcp', args: [], env: { TOOL_KEY: MARKER } },
  } }));
  fs.writeFileSync(path.join(root, 'claude.json'), JSON.stringify({ mcpServers: { cl: { type: 'stdio', command: 'cl-mcp', args: [], env: { CL_KEY: MARKER } } } }));
  fs.writeFileSync(path.join(root, 'config.toml'), `[mcp_servers.cx]\ncommand = "cx-mcp"\n\n[mcp_servers.cx.env]\nCX_KEY = "${MARKER}"\n\n[mcp_servers.cxh]\nurl = "https://cx.example.test/mcp"\nhttp_headers = { "X-Key" = "${MARKER}" }\n`);
  fs.writeFileSync(path.join(ws, '.vscode', 'mcp.json'), JSON.stringify({ servers: { vs: { type: 'stdio', command: 'vs-mcp', env: { VS_KEY: MARKER } } } }));
  return { ws, copilotDir, files: {
    copilot: { app: 'copilot', file: path.join(copilotDir, 'mcp-config.json'), label: '~/.copilot/mcp-config.json' },
    claude: { app: 'claude', file: path.join(root, 'claude.json'), label: '~/.claude.json' },
    codex: { app: 'codex', file: path.join(root, 'config.toml'), label: '~/.codex/config.toml' },
  } };
}

/** The extras the person enters in a folder: env and header values are the marker. */
const EXTRAS = [
  { name: 'srv', transport: 'stdio', command: 'srv-mcp', args: ['--port', '8080'], env: [{ key: 'SRV_KEY', value: MARKER }, { key: 'SRV_EMPTY', value: '' }], headers: [] },
  { name: 'web', transport: 'http', url: 'https://web.example.test/mcp', env: [], headers: [{ key: 'Authorization', value: `Bearer ${MARKER}` }] },
];

/**
 * 1. FR-446: the read tools. The marker is in every field of a server but its name: a real `McpStore` holding entered values, a view
 * with planted fields (as a buggy store would give), and Copilot CLI entries with the marker in command, arguments and URL.
 */
async function readToolsSink(mod: RT, Store: StoreMod, root: string): Promise<void> {
  const ws = path.join(root, `rt-${randomInt(1e9)}`);
  fs.mkdirSync(ws, { recursive: true });
  const store = new Store.McpStore(path.join(ws, 'durbar-mcp.json'), codec);
  store.load();
  for (const x of EXTRAS) assert.ok(store.upsert(ws, x).ok, `read tools: the store takes ${x.name}`);
  const planted = {
    name: 'planted', transport: 'stdio', enabled: true, trusted: true, needsSecrets: false,
    command: `node ${ws}/${MARKER}.js`, args: ['--dir', MARKER, `${ws}/${MARKER}`], url: `https://h.example.test/${MARKER}`, workingDirectory: `${ws}/${MARKER}`,
    tools: [MARKER], env: [{ key: MARKER, set: true, value: MARKER }], headers: [{ key: `X-${MARKER}`, set: false, value: MARKER }], value: MARKER, secretValue: MARKER,
  };
  const deps = {
    folders: () => [{ workspace: ws, permMode: 'read-only', hidden: false, label: 'Room' }],
    agents: () => [],
    tracker: { ensure: () => undefined, get: () => undefined },
    floors: () => ({ floors: [{ id: 'ground', name: 'Ground floor', on: true }], lastFloor: 'ground' }),
    usage: { view: () => ({ since: '2026-12-01T00:00:00.000Z', folders: {} }), keyFor: (k: string) => k },
    settings: () => ({}),
    mcpCli: () => ({ cli: [
      { name: 'cli1', origin: 'copilot-config', transport: 'stdio', command: `node ${ws}/${MARKER}.js`, args: ['--dir', MARKER], enabled: true, env: { K: MARKER } },
      { name: 'cli2', origin: 'copilot-config', transport: 'http', url: `https://h.example.test/mcp?q=${MARKER}`, enabled: false },
      { name: 'github-mcp-server', origin: 'builtin', enabled: true },
      { name: LONG_NAME, origin: 'copilot-config', transport: 'stdio', command: 'x', enabled: true }, // a name from the person's file, past the bound: the marker sits after 48 characters
      { name: ASTRAL_NAME, origin: 'copilot-config', transport: 'stdio', enabled: true }, // 47 characters, then one outside the BMP (two UTF-16 units)
    ], file: { label: '~/.copilot/mcp-config.json', found: true, skipped: 0, error: `could not read /home/u/${MARKER}` }, secretsPersist: true }),
    mcpExtras: (k: string) => (k === ws ? [...store.list(ws), planted] : []),
    windowSim: () => false,
    platform: process.platform,
    extraSecretValues: () => store.knownSecretValues(ws), // the dep the read tools had before FR-446 (extra keys are ignored)
  };
  const h = mod.createReadToolHandlers(deps as never);
  const { READ_TOOLS } = require('../src/main/mcp/tools') as typeof import('../src/main/mcp/tools');
  const raw: string[] = [];
  for (const t of READ_TOOLS) {
    const r = await h[t.name](t.name === 'durbar_request_status' ? { requestId: 'r-1' } : {});
    raw.push(r.content.map((c) => (c as { text: string }).text).join('\n'));
  }
  const all = raw.join('\n');
  const hit = leak(all);
  assert.ok(!hit, `${SAYS_READ} (got ${hit ? around(all, hit) : ''})`);
  const st = JSON.parse(raw[READ_TOOLS.findIndex((t) => t.name === 'durbar_mcp_state')]);
  assert.deepStrictEqual(st.copilotCli.servers, [
    { name: 'cli1', origin: 'copilot-config', transport: 'stdio', enabled: true },
    { name: 'cli2', origin: 'copilot-config', transport: 'http', enabled: false },
    { name: 'github-mcp-server', origin: 'builtin', enabled: true },
    { name: LONG_NAME.slice(0, 48), origin: 'copilot-config', transport: 'stdio', enabled: true },
    { name: 'cli-astral-' + 'a'.repeat(36) + '\u{1F600}', origin: 'copilot-config', transport: 'stdio', enabled: true },
  ], `${SAYS_READ_SHAPE}: the Copilot CLI list`);
  // review of #2340 (R1): the description an MCP client reads promises no field the answer lacks
  const desc = READ_TOOLS.find((t) => t.name === 'durbar_mcp_state')!.description;
  assert.strictEqual(desc, MCP_STATE_DESC, SAYS_DESC); // the whole text: a field word added anywhere fails here (review of #2340, R7)
  assert.deepStrictEqual(st.extras, [{ folder: ws, servers: [
    { name: 'srv', transport: 'stdio', enabled: false, trusted: false, needsSecrets: true },
    { name: 'web', transport: 'http', enabled: false, trusted: false, needsSecrets: false },
    { name: 'planted', transport: 'stdio', enabled: true, trusted: true, needsSecrets: false },
  ] }], `${SAYS_READ_SHAPE}: the folder extras`);
}

/**
 * 2 and 3. FR-449: the window and the log. Main's real MCP IPC handlers on a stand-in for electron; every reply and every console line.
 */
async function windowSink(mods: { store: StoreMod; ipc: IpcMod; gipc: GlobalIpcMod; gio: GlobalIoMod }, root0: string): Promise<WinRun> {
  handlers.clear();
  const root = path.join(root0, `win-${randomInt(1e9)}`);
  fs.mkdirSync(root, { recursive: true });
  const { ws, copilotDir, files } = plantFiles(root);
  const ad = new FakeAdapter({ displayName: 'Copilot', capabilities: { mcpRestart: true, mcpSignIn: true, mcpContext: true, resume: true } as never });
  const sid = await ad.start({ workspace: ws, quiet: true });
  // review of #2340 (Ruben's side, F2): the fakes that take the handlers past their refusal path
  (ad as unknown as { mcpContext: () => Promise<unknown> }).mcpContext = async () => ({ servers: [{ name: 'srv', tokens: 120, source: 'reported' }] });
  const agents = new Map([[sid, { id: sid, cwd: ws, name: 'Mia', permMode: 'read-only', adapterId: 'fake' } as never]]);
  const listeners: Array<(e: unknown) => void> = [];
  const router = { onEvent: (fn: (e: unknown) => void) => { listeners.push(fn); return () => undefined; }, forAgent: (id: string) => (agents.has(id) ? ad : undefined), adapterIdOf: () => 'fake' };
  const storeFile = path.join(root, 'durbar-mcp.json');
  let store = new mods.store.McpStore(storeFile, codec);
  const lists = new mods.gio.GlobalLists(() => files);
  const frame = { url: pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
  const win = { senderFrame: frame, sender: { mainFrame: frame } };
  const call = async (ch: string, ...a: unknown[]): Promise<unknown> => { const fn = handlers.get(ch); assert.ok(fn, `the handler ${ch} is registered`); return fn(win, ...a); };
  const replies: Array<[string, unknown]> = [];
  let fst: any;
  const ask = async (ch: string, ...a: unknown[]): Promise<any> => { const r = await call(ch, ...a); replies.push([ch, r]); return r; };
  /** A handler that may refuse: its error text is a reply to the window too. */
  const tryAsk = async (ch: string, ...a: unknown[]): Promise<any> => { try { return await ask(ch, ...a); } catch (e) { replies.push([ch, String((e as Error)?.message ?? e)]); return undefined; } };
  const activity: string[] = [];
  const pushes: unknown[] = [];
  let restartSession: unknown;
  const { McpCostStore } = require('../src/main/mcpcosts') as typeof import('../src/main/mcpcosts');
  const costStore = new McpCostStore(path.join(root, 'mcp-costs.json'));
  const lines = await captured(async () => {
    store.load();
    const mcp = mods.ipc.registerMcpIpc({
      store: () => store, agents, router: router as never, dev: { DURBAR_COPILOT_DIR: copilotDir } as never, appOf: () => 'copilot',
      rendererBase: path.join(__dirname, '..', '..', 'src', 'main'),
      globalNames: () => Object.fromEntries(lists.state(() => []).apps.map((x) => [x.app, x.servers.map((v) => v.name)])),
      log: (_a, line) => { activity.push(line); }, // the activity rows (`mcp-restart`) main would save and show: recorded, then checked
      pushContext: (id, view) => { pushes.push([id, view]); }, // spec 100: sent to the window, recorded and checked (F2)
      costs: () => costStore,
      openUrl: async () => undefined, // the system browser: never opened, the page is only handed over
    });
    mods.gipc.register({ lists: () => lists, offList: () => store.ambientDisabled(), setOff: (k, off) => store.setAmbientDisabled(k, off) });
    for (const x of EXTRAS) assert.strictEqual((await ask('mcp:upsert', ws, x)).ok, true, `window: the store takes ${x.name}`);
    await ask('mcp:state');
    await ask('mcp:extraNames');
    fst = await ask('mcp:folderState', ws);
    await ask('mcp:setEnabled', ws, 'srv', true, false); // the trust review: what the person confirms
    await ask('mcp:setEnabled', ws, 'srv', true, true);
    await ask('mcp:upsert', ws, { name: 'srv', transport: 'stdio', command: 'srv-mcp', args: ['--port', '8080'], env: [{ key: 'SRV_KEY' }, { key: 'SRV_EMPTY', value: '' }], headers: [] }, 'srv'); // an edit that keeps the value
    const imp = await ask('mcp:importPreview', ws);
    await ask('agents:mcp', sid);
    await ask('mcp:globalState');
    await ask('mcp:globalDiff');
    const gInput = { name: 'gnew', transport: 'stdio', command: 'g-mcp', args: [], env: [{ key: 'G_KEY', value: MARKER }], headers: [] };
    await ask('mcp:globalPreview', gInput, ['copilot', 'claude', 'codex'], 'ref');
    const plain = await ask('mcp:globalPreview', gInput, ['copilot', 'claude', 'codex'], 'plain');
    const gh = { name: 'ghttp', transport: 'http', url: 'https://g.example.test/mcp', env: [], headers: [{ key: 'X-Key', value: MARKER }] };
    await ask('mcp:globalPreview', gh, ['copilot', 'claude', 'codex'], 'plain');
    await ask('mcp:globalPreview', { ...gInput, name: 'cl' }, ['claude'], 'plain'); // a name already in the list: the current entry is shown
    if (plain.ok && plain.token) await ask('mcp:globalApply', plain.token, []); // the person's choice to write plain values into the apps' files
    await ask('mcp:globalState');
    await ask('mcp:globalCopyPreview', 'cl', 'claude', ['copilot', 'codex']);
    await ask('mcp:globalCopyPreview', 'cxh', 'codex', ['claude']);
    const rem = await ask('mcp:globalRemovePreview', 'cl', ['claude']);
    // review of #2340 (Ruben's side, F1): every other MCP handler, on a session whose servers run (an `mcp` event as the adapter sends it)
    for (const fn of listeners) fn({ type: 'mcp', sessionId: sid, servers: [{ name: 'srv', status: 'connected' }, { name: 'web', status: 'needs-auth' }, { name: 'wiki', status: 'connected' }] });
    ad.toolsByServer = { srv: [{ name: 'lookup', description: 'Looks things up' }] };
    await tryAsk('agents:mcp', sid);
    await tryAsk('agents:mcpRestart', sid, 'srv');
    await tryAsk('agents:mcpRefresh', sid, true);
    await tryAsk('agents:mcpTools', sid, 'srv');
    await tryAsk('agents:mcpContext', sid, true);
    await tryAsk('agents:setMcpToolsOff', sid, 'srv', ['lookup']);
    await tryAsk('agents:setMcp', sid, 'srv', false);
    await tryAsk('agents:setMcp', sid, 'srv', true);
    const signIn = await tryAsk('agents:mcpSignIn', sid, 'web');
    await tryAsk('agents:mcpOpenSignIn', sid, 'web', signIn?.host ?? 'auth.example.test');
    await tryAsk('agents:mcpCancelSignIn', sid, 'web');
    await tryAsk('mcp:importApply', ws, (imp?.items ?? []).map((x: { id: string }) => x.id), imp?.digest ?? '');
    await tryAsk('mcp:folderState', ws);
    await tryAsk('mcp:setCli', 'tool', false);
    await tryAsk('mcp:state');
    await tryAsk('mcp:costs');
    if (rem?.token) await tryAsk('mcp:globalRemoveApply', rem.token);
    await tryAsk('mcp:globalSetOff', 'claude', 'cl', true);
    await tryAsk('mcp:remove', ws, 'web');
    await tryAsk('mcp:folderState', ws);
    await ask('mcp:globalDiff');
    // a restart: a new store reads the saved (encrypted) file back
    store = new mods.store.McpStore(storeFile, codec);
    store.load();
    await ask('mcp:folderState', ws);
    await ask('mcp:state');
    // `agents:mcpRestartSession` is registered with the agents' IPC (`ipc/agents.ts`, many unrelated deps): its op is driven with main's wiring for it
    const { mcpRestartSessionOp } = ((mods as { session?: unknown }).session ?? require('../src/main/mcpsession')) as typeof import('../src/main/mcpsession');
    restartSession = await mcpRestartSessionOp({ agents, router: router as never, busy: () => false, endSession: async () => undefined, resume: async () => undefined, secrets: (id) => mcp.secretValuesFor(id), log: (_a, line) => { activity.push(line); } }, new Set(), sid, true);
    replies.push(['agents:mcpRestartSession', restartSession]);
  });
  await ad.dispose?.();
  assert.ok(!fs.readFileSync(storeFile, 'utf8').includes(MARKER), 'the store file holds the values encrypted only');
  assert.ok(handlers.size > 0 && [...handlers.keys()].every((ch) => replies.some(([c]) => c === ch)), `window: every registered MCP handler was driven (not driven: ${[...handlers.keys()].filter((ch) => !replies.some(([c]) => c === ch)).join(', ')})`);
  const reply = (ch: string): any => [...replies].reverse().find(([c, r]) => c === ch && typeof r === 'object')?.[1];
  for (const ch of ['agents:mcpRefresh', 'agents:mcpTools', 'agents:mcpContext', 'mcp:costs', 'agents:mcpSignIn', 'agents:mcpOpenSignIn', 'agents:mcpRestartSession']) assert.ok(reply(ch)?.ok === true, `window: ${ch} reached its success path (got ${JSON.stringify(reply(ch))})`);
  return { replies: JSON.stringify(replies), pushes: JSON.stringify(pushes), nPush: pushes.length, lines, activity, env: fst.servers.find((x: { name: string }) => x.name === 'srv').env };
}

type WinRun = { replies: string; pushes: string; nPush: number; lines: string[]; activity: string[]; env: unknown };
function checkWindow(r: WinRun): void {
  const hit = leak(r.replies);
  assert.ok(!hit, `${SAYS_WINDOW} (got ${hit ? around(r.replies, hit) : ''})`);
  assert.deepStrictEqual(r.env, [{ key: 'SRV_KEY', set: true }, { key: 'SRV_EMPTY', set: false }], 'window: a held value is "set", an empty one "not set" (FR-449)');
}
function checkPush(r: WinRun): void {
  const hit = leak(r.pushes);
  assert.ok(!hit, `${SAYS_PUSH} (got ${hit ? around(r.pushes, hit) : ''})`);
  assert.ok(r.nPush > 0, 'window push: the context figures were pushed');
}
function checkActivity(r: WinRun): void {
  const text = r.activity.join('\n');
  const hit = leak(text);
  assert.ok(!hit, `${SAYS_ACTIVITY} (got ${hit ? around(text, hit) : ''})`);
  assert.ok(r.activity.some((l) => /^MCP server srv restarted$/.test(l)), `activity: the restart row was written (got ${JSON.stringify(r.activity)})`);
}
function checkLog(r: WinRun): void {
  const text = r.lines.join('\n');
  const hit = leak(text);
  assert.ok(!hit, `${SAYS_LOG} (got ${hit ? around(text, hit) : ''})`);
}

/**
 * 4. FR-449 in the simulator's copy: `sim.ts` is run from its source (as test:marker-activity and test:simevents run it) and gets the
 * same held values through its MCP extras and global-list replies. `edit` changes the source first (the simulator's mutants).
 */
async function simSink(edit?: { from: string; to: string }): Promise<void> {
  let src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'sim.ts'), 'utf8').replace(/\r\n/g, '\n');
  if (edit) {
    assert.strictEqual(src.split(edit.from).length, 2, `simulator mutant applies once: ${edit.from.slice(0, 60)}`);
    src = src.replace(edit.from, edit.to);
  }
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
  const win: Record<string, unknown> = { setTimeout: () => 0, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined, location: { search: '' } };
  new Function('window', js)(win);
  const api = (win.__durbarSim as { create(o: Record<string, unknown>): Record<string, (...a: unknown[]) => Promise<any>> }).create({ n: 1, freeze: true });
  const [agent] = await api.listAgents();
  const key = agent.cwd as string;
  const replies: unknown[] = [];
  const ask = async (fn: string, ...a: unknown[]): Promise<any> => { const r = await api[fn](...a); replies.push([fn, r]); return r; };
  for (const x of EXTRAS) assert.strictEqual((await ask('mcpUpsert', key, x)).ok, true, `simulator: takes ${x.name}`);
  const fst = await ask('mcpFolderState', key);
  await ask('mcpSetEnabled', key, 'srv', true, false);
  await ask('mcpSetEnabled', key, 'srv', true, true);
  await ask('mcpUpsert', key, { ...EXTRAS[0], env: [{ key: 'SRV_KEY' }, { key: 'SRV_EMPTY', value: '' }] }, 'srv');
  await ask('mcpState');
  await ask('mcpExtraNames');
  const gInput = { name: 'gnew', transport: 'stdio', command: 'g-mcp', args: [], env: [{ key: 'G_KEY', value: MARKER }], headers: [] };
  const gh = { name: 'ghttp', transport: 'http', url: 'https://g.example.test/mcp', env: [], headers: [{ key: 'X-Key', value: MARKER }] };
  for (const mode of ['ref', 'plain']) for (const i of [gInput, gh]) {
    const p = await ask('mcpGlobalPreview', i, ['copilot', 'claude', 'codex'], mode);
    if (mode === 'plain' && p.ok) await ask('mcpGlobalApply', p.token, []);
  }
  await ask('mcpGlobalState');
  const text = JSON.stringify(replies);
  const hit = leak(text);
  assert.ok(!hit, `${SAYS_SIM} (got ${hit ? around(text, hit) : ''})`);
  assert.deepStrictEqual(fst.servers.find((x: { name: string }) => x.name === 'srv').env, [{ key: 'SRV_KEY', set: true }, { key: 'SRV_EMPTY', set: false }], 'simulator: a held value is "set", an empty one "not set" (FR-449)');
}

/** A mutant: a copy of a compiled module with its sink changed to write the marker; `run` must fail with `says`. */
interface Mutant { name: string; file: string; edits: Array<[RegExp, string]>; run: (mod: unknown) => Promise<void>; says: string }
async function killed(m: Mutant): Promise<void> {
  const src = path.join(__dirname, '..', 'src', m.file);
  const real = fs.readFileSync(src, 'utf8');
  let text = real;
  for (const [from, to] of m.edits) {
    const next = text.replace(from, to);
    if (next === text) throw new Error(`mutation did not apply: ${m.name} (${String(from)})`);
    text = next;
  }
  const mfile = src.replace(/\.js$/, '.mutant.js');
  fs.writeFileSync(mfile, text);
  try {
    delete require.cache[mfile];
    let msg = '';
    try { await m.run(require(mfile)); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its sink's own assert: ${m.name} (got: ${msg || 'no failure'})`);
  } finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
}

/** The module `rel` (from `src`) loaded through a copy of `via` whose require of `rel` points at `rel`'s mutant copy. */
function through(via: string, rel: string, from: RegExp): () => unknown {
  return () => {
    const vsrc = path.join(__dirname, '..', 'src', via);
    const vm = vsrc.replace(/\.js$/, '.viamutant.js');
    const text = fs.readFileSync(vsrc, 'utf8');
    const patched = text.replace(from, (s) => s.replace(rel, `${rel}.mutant`));
    if (patched === text) throw new Error(`mutation did not apply: ${via} requires ${rel}`);
    fs.writeFileSync(vm, patched);
    try { delete require.cache[vm]; return require(vm); } finally { fs.rmSync(vm, { force: true }); }
  };
}

async function main(): Promise<void> {
  const root = tmpDir('durbar-markermcp-');
  const rt = (): RT => require('../src/main/mcp/readtools') as RT;
  const storeMod = (): StoreMod => require('../src/main/mcpstore') as StoreMod;
  const mods = () => ({ store: storeMod(), ipc: require('../src/main/mcpipc') as IpcMod, gipc: require('../src/main/ipc/mcpglobal') as GlobalIpcMod, gio: require('../src/main/mcpglobalio') as GlobalIoMod });
  await readToolsSink(rt(), storeMod(), root);
  const w = await windowSink(mods(), root);
  checkWindow(w);
  checkActivity(w);
  checkPush(w);
  checkLog(w);
  await simSink();
  let n = 4;
  const winRun = async (over: Partial<ReturnType<typeof mods>>): Promise<void> => { const r = await windowSink({ ...mods(), ...over }, root); checkWindow(r); checkActivity(r); checkPush(r); checkLog(r); };
  const mutants: Mutant[] = [
    { name: 'the read tools give a CLI server\'s command and arguments again', file: 'main/mcp/readtools.js', edits: [[/origin: s\.origin, transport: s\.transport,/, 'origin: s.origin, transport: s.transport, command: s.command, args: s.args,']], run: (x) => readToolsSink(x as RT, storeMod(), root), says: SAYS_READ },
    { name: 'the read tools give 12 characters of an extra\'s URL', file: 'main/mcp/readtools.js', edits: [[/needsSecrets: s\.needsSecrets/, 'needsSecrets: s.needsSecrets, url: s.url?.slice(-12)']], run: (x) => readToolsSink(x as RT, storeMod(), root), says: SAYS_READ },
    { name: 'the read tools give the env and header key names again', file: 'main/mcp/readtools.js', edits: [[/needsSecrets: s\.needsSecrets/, 'needsSecrets: s.needsSecrets, envKeys: (s.env ?? []).map((e) => e.key), headerKeys: (s.headers ?? []).map((e) => e.key)']], run: (x) => readToolsSink(x as RT, storeMod(), root), says: SAYS_READ },
    { name: 'the read tools give a CLI server\'s name unbounded', file: 'main/mcp/readtools.js', edits: [[/name: serverName\(s\.name\), origin/, 'name: s.name, origin']], run: (x) => readToolsSink(x as RT, storeMod(), root), says: SAYS_READ },
    { name: 'R7: the description promises the working directory and tools', file: 'main/mcp/tools.js', edits: [[/on\/off and health only\./, 'on/off, health, working directory and tools.']], run: (x) => descOf(x as ToolsMod), says: SAYS_DESC },
    { name: 'R7: the description promises a path', file: 'main/mcp/tools.js', edits: [[/per-folder extras, each/, 'per-folder extras with their path, each']], run: (x) => descOf(x as ToolsMod), says: SAYS_DESC },
    { name: 'the read tools pass the store\'s view through', file: 'main/mcp/readtools.js', edits: [[/servers\.push\(extraView\(x\)\)/, 'servers.push({ ...x, ...extraView(x) })']], run: (x) => readToolsSink(x as RT, storeMod(), root), says: SAYS_READ },
    // the window test makes its stores from the module it is given
    { name: 'the store\'s view keeps the value', file: 'main/mcpstore.js', edits: [[/\(\{ key: s\.key, set: this\.isSet\(s\) \}\)/, '({ key: s.key, set: this.isSet(s), value: s.value })']], run: async (x) => winRun({ store: x as StoreMod }), says: SAYS_WINDOW },
    { name: 'a review of the apps\' lists shows plain values', file: 'main/mcpglobal.js', edits: [[/masked && !refValue\(e\.value\) \? exports\.MASK : \(e\.value \?\? ''\)/, "(e.value ?? '')"]], run: async () => winRun({ gio: through('main/mcpglobalio.js', './mcpglobal', /require\("\.\/mcpglobal"\)/)() as GlobalIoMod }), says: SAYS_WINDOW },
    { name: 'the Copilot CLI view keeps env and header values', file: 'main/mcpfiles.js', edits: [[/url: c\.url, enabled: !disabled\.has\(c\.originalName\)/, 'url: c.url, env: c.env, headers: c.headers, enabled: !disabled.has(c.originalName)']], run: async () => winRun({ ipc: through('main/mcpipc.js', './mcpfiles', /require\("\.\/mcpfiles"\)/)() as IpcMod }), says: SAYS_WINDOW },
    { name: 'F1: the importApply reply carries the folder\'s held values', file: 'main/mcpipc.js', edits: [[/return \(0, mcpimport_1\.applyFolderImport\)\(store\(\), key, dirsOf\(key\), ids, digest, cliNames\(\)\);/, 'return { ...(0, mcpimport_1.applyFolderImport)(store(), key, dirsOf(key), ids, digest, cliNames()), held: store().knownSecretValues(key) };']], run: async (x) => winRun({ ipc: x as IpcMod }), says: SAYS_WINDOW },
    { name: 'F1: the restart activity row carries the folder\'s held values', file: 'main/mcpipc.js', edits: [[/secrets: secretValuesFor, log: deps\.log \}/, 'secrets: secretValuesFor, log: (a, l) => deps.log?.(a, l + " " + store().knownSecretValues(keyOf(a)).join(",")) }']], run: async (x) => { const r = await windowSink({ ...mods(), ipc: x as IpcMod }, root); checkActivity(r); }, says: SAYS_ACTIVITY },
    { name: 'F2: the mcp:costs reply carries the held values', file: 'main/mcpipc.js', edits: [[/return \{ ok: true, costs: c\.all\(\) \};/, 'return { ok: true, costs: c.all(), held: [...agents.values()].flatMap((a) => store().knownSecretValues(keyOf(a))) };']], run: async (x) => winRun({ ipc: x as IpcMod }), says: SAYS_WINDOW },
    { name: 'F2: the agents:mcpContext reply carries the held values', file: 'main/mcpipc.js', edits: [[/\(_e, id, open\) => contexts\.get\(id, open\)\);/, 'async (_e, id, open) => ({ ...(await contexts.get(id, open)), held: [...agents.values()].flatMap((a) => store().knownSecretValues(keyOf(a))) }));']], run: async (x) => winRun({ ipc: x as IpcMod }), says: SAYS_WINDOW },
    { name: 'F2: the agents:mcpSignIn reply carries the held values', file: 'main/mcpipc.js', edits: [[/refresher\.clearBlock\(ad\.id, name\);\n(\s*)return r;/, 'refresher.clearBlock(ad.id, name);\n$1return { ...r, held: [...agents.values()].flatMap((a) => store().knownSecretValues(keyOf(a))) };']], run: async (x) => winRun({ ipc: x as IpcMod }), says: SAYS_WINDOW },
    { name: 'F2: the mcp-context push carries the held values', file: 'main/mcpipc.js', edits: [[/push: \(id, view\) => deps\.pushContext\?\.\(id, view\)/, 'push: (id, view) => deps.pushContext?.(id, { ...view, held: [...agents.values()].flatMap((a) => store().knownSecretValues(keyOf(a))) })']], run: async (x) => { const r = await windowSink({ ...mods(), ipc: x as IpcMod }, root); checkPush(r); }, says: SAYS_PUSH },
    { name: 'F2: the restart-session activity row carries the session\'s held values', file: 'main/mcpsession.js', edits: [[/'Session restarted with the current MCP servers'\);/, "'Session restarted with the current MCP servers ' + d.secrets(a.id).join(','));"]], run: async () => { const r = await windowSink({ ...mods(), session: require(path.join(__dirname, '..', 'src', 'main', 'mcpsession.mutant.js')) } as never, root); checkActivity(r); }, says: SAYS_ACTIVITY },
    { name: 'the store logs what it saves', file: 'main/mcpstore.js', edits: [[/upsert\(key, input, originalName, reserved = \[\]\) \{/, 'upsert(key, input, originalName, reserved = []) { console.warn("MCP store: saving " + JSON.stringify(input));']], run: async (x) => { const r = await windowSink({ ...mods(), store: x as StoreMod }, root); checkLog(r); }, says: SAYS_LOG },
  ];
  for (const m of mutants) { await killed(m); n++; }
  // the simulator's copy: its own mutants, on its source
  const simMutants: Array<{ name: string; from: string; to: string }> = [
    { name: 'the simulator\'s extras keep the value', from: "set: r.value === undefined ? old.some((o) => o.key === r.key && o.set) : r.value !== '' }", to: "set: r.value === undefined ? old.some((o) => o.key === r.key && o.set) : r.value !== '', value: r.value }" },
    { name: 'the simulator\'s review shows plain values', from: "const v = (k: string, hk?: boolean) => (mode === 'ref' ? '${' + (hk ? k.toUpperCase().replace(/[^A-Z0-9_]/g, '_') : k) + '}' : '••••••');", to: "const v = (k: string, hk?: boolean) => (mode === 'ref' ? '${' + (hk ? k.toUpperCase().replace(/[^A-Z0-9_]/g, '_') : k) + '}' : String([...(i.env ?? []), ...(i.headers ?? [])].find((x) => x.key === k)?.value));" },
  ];
  for (const m of simMutants) {
    let msg = '';
    try { await simSink(m); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(SAYS_SIM), `simulator mutant NOT killed by its sink's own assert: ${m.name} (got: ${msg || 'no failure'})`);
    n++;
  }
  console.log(`marker-mcp: ${n} checks passed (${mutants.length + simMutants.length} mutants killed at their sink's own assert)`);
}

main().then(() => { process.exitCode = 0; }).catch((e) => { console.error(e); process.exit(1); });
