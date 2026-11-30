/**
 * Spec 058 (FR-493): names that match Object.prototype members (`constructor`, `toString`, `valueOf`, `hasOwnProperty`, `__proto__`) are
 * treated as ordinary names wherever a map is keyed by a server, tool or environment name. Run by `npm run test:mcpsession`.
 * Each site runs for real (pure functions, a scratch folder, the real IPC registration with a fake ipcMain, the real sign-in refresher with
 * fake dependencies); no agent app, no account, no credits. Each fixed site has a text mutant that puts the unsafe read or write back and
 * must die at the intended assert text: only an AssertionError counts as a kill (rules 20, 21).
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { FakeAdapter } from '../src/adapters/fake';
import { codexMcpConfig } from '../src/adapters/codexMcp';
import { mcpConfigOf } from '../src/adapters/claude';
import { acceptedFor, readCodexMcpToml } from '../src/main/foldersetup';
import type { ScanResult } from '../src/main/foldersetup';
import { addToText, globalFiles, mergeSessionServers, readGlobal, uncopyable } from '../src/main/mcpglobal';
import { GlobalLists } from '../src/main/mcpglobalio';
import { agentMcpReply } from '../src/main/mcpsession';
import type { McpReplyInput } from '../src/main/mcpsession';
import { McpStore } from '../src/main/mcpstore';
import { McpSignInRefresher, signInKey } from '../src/main/mcpsigninrefresh';
import { parseMcpConfig } from '../src/shared/mcpimport';
import type { AgentInfo } from '../src/shared/api';
import type { McpServerSpec } from '../src/shared/mcp';
import type { AgentEvent } from '../src/adapters/types';

const NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'];
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);
const H = 60 * 60_000;
const tick = async (n = 10): Promise<void> => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const SRC = path.join(__dirname, '..', 'src');
type Check = (m: never) => void | Promise<void>;

async function main(): Promise<void> {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-proto-names-'));
  try {
    await run(ws);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

async function run(ws: string): Promise<void> {
  const ad = new FakeAdapter({ capabilities: { mcpStart: 'session', mcpToggleApplies: 'live' } });
  const sid = await ad.start({ workspace: ws, quiet: true });
  // The real IPC registration reads electron; a fake one is put in the require cache once (as test-mcp-token-1638 does).
  const electronPath = require.resolve('electron');
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  require.cache[electronPath] = {
    id: electronPath, filename: electronPath, loaded: true,
    exports: {
      ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined },
      app: { getVersion: () => '0.0.0', getPath: () => os.tmpdir() },
      dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
      shell: { openExternal: async () => assert.fail('never the browser') },
      safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
    },
  } as unknown as NodeJS.Module;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);

  const W = (want: string, fn: () => void): void => assert.doesNotThrow(fn, want);

  // ---- agentMcpReply ----
  const REPLY = 'agentMcpReply treats the names as ordinary names';
  const offDoc = JSON.parse('{"constructor":["t1"],"__proto__":["t2"]}') as Record<string, string[]>;
  const replyOf = (R: typeof agentMcpReply, toolsOff: Record<string, string[]>) => R({
    a: { id: sid, name: 'Ana', cwd: ws, permMode: 'ask', model: 'auto' } as AgentInfo, ad, live: [], off: new Set(), secrets: [],
    cli: NAMES.map((name) => ({ name, enabled: true })), extras: [], ambientDisabled: new Set(), toolsOff,
  } as McpReplyInput);
  const checkReply = (M: { agentMcpReply: typeof agentMcpReply }): void => {
    W(REPLY, () => {
      const none = replyOf(M.agentMcpReply, {});
      assert.deepStrictEqual(none.servers.map((s) => s.name).sort(), [...NAMES].sort(), REPLY);
      assert.ok(none.servers.every((s) => s.toolsOff === undefined), `${REPLY}: no inherited function is a tools-off list`);
    });
    const some = replyOf(M.agentMcpReply, offDoc);
    const by = (n: string) => some.servers.find((s) => s.name === n);
    assert.deepStrictEqual(by('constructor')?.toolsOff, ['t1'], `${REPLY}: an own entry is read`);
    assert.deepStrictEqual(by('__proto__')?.toolsOff, ['t2'], `${REPLY}: an own __proto__ entry is read`);
    assert.strictEqual(by('toString')?.toolsOff, undefined, `${REPLY}: a name with no entry has none`);
  };

  // ---- McpStore: setToolsOff and forSession ----
  const STORE = 'clearing the last tool of a prototype-like name drops the folder entry';
  const FORSESSION = 'forSession keeps a switched-off prototype-like name in the disabled list';
  const checkStore = (M: { McpStore: typeof McpStore }): void => {
    const store = new M.McpStore(path.join(ws, 'mcp.json'));
    const key = path.join(ws, 'folder');
    for (const n of NAMES.filter((x) => x !== '__proto__')) {
      assert.ok(store.setToolsOff(key, n, ['a']).ok && store.toolsOffFor(key)[n]?.[0] === 'a', 'setToolsOff keeps tools off for an ordinary name');
      assert.ok(store.setToolsOff(key, n, []).ok, 'setToolsOff clears');
      assert.strictEqual((store as unknown as { toolsOff: Map<string, unknown> }).toolsOff.has(key), false, STORE);
    }
    const s = store.forSession(key, NAMES, []);
    assert.deepStrictEqual([...s.disabledMcpServers].sort(), [...NAMES].sort(), FORSESSION);
  };

  // ---- codexMcpConfig ----
  const CODEX = 'codexMcpConfig keeps every prototype-like name as its own entry';
  const checkCodex = (M: { codexMcpConfig: typeof codexMcpConfig }): void => {
    W(CODEX, () => {
      const specs = JSON.parse('{"__proto__":{"url":"https://a.example/mcp"},"constructor":{"command":"x"},"toString":{"url":"https://b.example/mcp"}}') as Record<string, McpServerSpec>;
      const c = M.codexMcpConfig(specs, ['hasOwnProperty'], { valueOf: ['t'] })!.mcp_servers;
      assert.deepStrictEqual(Object.keys(c).sort(), ['__proto__', 'constructor', 'hasOwnProperty', 'toString', 'valueOf'], `${CODEX}: servers`);
      assert.deepStrictEqual(c.hasOwnProperty, { enabled: false }, `${CODEX}: disabled`);
      assert.deepStrictEqual(c.valueOf, { disabled_tools: ['t'] }, `${CODEX}: tools off`);
    });
    const only = (name: string, f: () => ReturnType<typeof codexMcpConfig>): void => {
      assert.deepStrictEqual(Object.keys(f()!.mcp_servers).sort(), ['__proto__', 'constructor'], `${CODEX}: ${name}`);
    };
    only('servers alone', () => M.codexMcpConfig(JSON.parse('{"__proto__":{"command":"x"},"constructor":{"command":"y"}}') as Record<string, McpServerSpec>));
    only('disabled alone', () => M.codexMcpConfig(undefined, ['__proto__', 'constructor']));
    only('tools off alone', () => M.codexMcpConfig(undefined, [], JSON.parse('{"__proto__":["a"],"constructor":["b"]}') as Record<string, string[]>));
    only('url servers alone', () => M.codexMcpConfig(JSON.parse('{"__proto__":{"url":"https://a.example/m"},"constructor":{"url":"https://b.example/m"}}') as Record<string, McpServerSpec>));
  };

  // ---- mergeSessionServers ----
  const MERGE = 'mergeSessionServers keeps a global server named like a prototype member';
  const checkMerge = (M: { mergeSessionServers: typeof mergeSessionServers }): void => {
    const glob = JSON.parse('{"__proto__":{"url":"https://a.example/mcp"},"valueOf":{"url":"https://b.example/mcp"}}') as Record<string, McpServerSpec>;
    const merged = M.mergeSessionServers(glob, JSON.parse('{"constructor":{"url":"https://c.example/mcp"}}') as Record<string, McpServerSpec>);
    assert.deepStrictEqual(Object.keys(merged).sort(), ['__proto__', 'constructor', 'valueOf'], MERGE);
  };

  // ---- acceptedFor and readCodexMcpToml (folder setup) ----
  const ACC = 'acceptedFor accepts a folder-setup server named like a prototype member';
  const checkAcc = (M: { acceptedFor: typeof acceptedFor }): void => {
    const scan: ScanResult = { items: [], raw: new Map(), problems: [] };
    for (const n of NAMES) {
      scan.items.push({ id: n, app: 'any', kind: 'mcp', supported: true } as never);
      scan.raw.set(n, { kind: 'mcp', name: n, spec: { url: `https://${n.toLowerCase().replace(/_/g, '')}.example/mcp` } as McpServerSpec });
    }
    assert.deepStrictEqual(Object.keys(M.acceptedFor(scan, new Set(NAMES), 'claude').mcpServers).sort(), [...NAMES].sort(), ACC);
  };
  const FSENV = 'readCodexMcpToml keeps env names like prototype members';
  const TABLE = '[mcp_servers.a]\ncommand = "x"\n[mcp_servers.a.env]\n__proto__ = "1"\nconstructor = "2"\ntoString = "3"\n';
  const checkFsEnv = (M: { readCodexMcpToml: typeof readCodexMcpToml }): void => {
    const env = M.readCodexMcpToml(TABLE)[0].spec.env ?? {};
    assert.deepStrictEqual(Object.keys(env).sort(), ['__proto__', 'constructor', 'toString'], FSENV);
  };

  // ---- Codex TOML read (readGlobal) ----
  const ENVK = 'readGlobal keeps env names like prototype members';
  const ODDK = 'readGlobal flags an env name whose value is not a string, also for a prototype-like name';
  const checkToml = (M: { readGlobal: typeof readGlobal; uncopyable: typeof uncopyable }): void => {
    const inline = M.readGlobal('codex', '[mcp_servers.a]\ncommand = "x"\nenv = { constructor = "1", "__proto__" = "2", toString = "3" }\n');
    assert.ok(inline.ok && inline.servers[0].envKeys.slice().sort().join() === '__proto__,constructor,toString', `${ENVK} (inline)`);
    const table = M.readGlobal('codex', TABLE);
    assert.ok(table.ok && table.servers[0].envKeys.slice().sort().join() === '__proto__,constructor,toString', `${ENVK} (table)`);
    const odd = M.readGlobal('codex', '[mcp_servers.a]\ncommand = "x"\nenv = { constructor = 5, Z = "1" }\n');
    assert.ok(odd.ok && M.uncopyable('codex', odd.values.get('a')!).includes('env.constructor'), ODDK);
  };

  // ---- the agent app's own list: a scratch .claude.json read by GlobalLists, then the CLI config text ----
  const CLAUDE = 'a server named like a prototype member in the Claude Code list reaches the session';
  const CLAUDECFG = 'the Claude Code CLI config text keeps a server named like a prototype member';
  const checkClaudeList = (M: { GlobalLists: typeof GlobalLists }): void => {
    const d = fs.mkdtempSync(path.join(ws, 'claude-'));
    fs.writeFileSync(path.join(d, '.claude.json'), '{"mcpServers":{"__proto__":{"command":"x","args":[]},"constructor":{"command":"y"},"ok":{"command":"z"}}}');
    const lists = new M.GlobalLists(() => globalFiles({ DURBAR_CLAUDE_CONFIG_DIR: d }, d));
    assert.deepStrictEqual(Object.keys(lists.sessionServers('claude', new Set())).sort(), ['__proto__', 'constructor', 'ok'], CLAUDE);
  };
  const checkClaudeCfg = (M: { mcpConfigOf: typeof mcpConfigOf }): void => {
    const cfg = M.mcpConfigOf(JSON.parse('{"__proto__":{"type":"stdio","command":"x"},"constructor":{"type":"http","url":"https://a.example/m"}}') as Record<string, McpServerSpec>);
    assert.deepStrictEqual(Object.keys((JSON.parse(cfg ?? '{"mcpServers":{}}') as { mcpServers: object }).mcpServers).sort(), ['__proto__', 'constructor'], CLAUDECFG);
    const remote = M.mcpConfigOf(JSON.parse('{"__proto__":{"type":"http","url":"https://b.example/m"}}') as Record<string, McpServerSpec>);
    assert.deepStrictEqual(Object.keys((JSON.parse(remote ?? '{"mcpServers":{}}') as { mcpServers: object }).mcpServers), ['__proto__'], `${CLAUDECFG} (remote)`);
  };

  // ---- server env and headers of an imported file ----
  const IMPORT = 'an imported server keeps an env name like a prototype member';
  const checkImport = (M: { parseMcpConfig: typeof parseMcpConfig }): void => {
    const p = M.parseMcpConfig('{"mcpServers":{"s":{"command":"x","env":{"__proto__":"1","constructor":"2"}}}}');
    assert.ok(p.ok, IMPORT);
    assert.deepStrictEqual(Object.keys(p.ok ? p.candidates[0].env ?? {} : {}).sort(), ['__proto__', 'constructor'], IMPORT);
  };

  // ---- addToText (JSON list edit): `__proto__` is refused by the name rule, the others are written ----
  for (const n of NAMES.filter((x) => x !== '__proto__')) {
    const r = addToText('claude', '{"mcpServers":{}}', { name: n, command: 'x', args: [] } as never, 'ref');
    assert.ok(r.ok && own(JSON.parse(r.text).mcpServers, n), `addToText writes a server named ${n} as an own member`);
  }

  // ---- the real sign-in refresher: a server checked a minute ago is not checked again ----
  const HEALTH = 'the sign-in refresher remembers a check of a prototype-like server name';
  const checkRefresher = async (M: { McpSignInRefresher: typeof McpSignInRefresher }): Promise<void> => {
    for (const name of ['__proto__', 'constructor']) {
      const checks: string[] = [];
      const t = { now: 50 * H };
      const view = { adapterId: 'copilot', takesPart: true, renewable: true, canCheck: true, live: true, busy: false, readOnly: false, servers: () => [{ name, status: 'connected', transport: 'http', key: signInKey('copilot', name, `https://${name}.example/mcp`) }] };
      const r = new M.McpSignInRefresher({
        now: () => t.now, on: () => true, platform: 'linux', view: () => view,
        timers: { set: () => ({}), clear: () => undefined },
        check: (_id: string, n: string) => { checks.push(n); return Promise.resolve('ok' as const); },
        reconnect: async () => ({ ok: true }), after: () => ({ status: 'connected' }), push: () => undefined, log: () => undefined, nudge: async () => undefined, diagnostics: () => false,
      } as never);
      r.checkChat('a');
      await tick();
      t.now += 60_000;
      r.checkChat('a');
      await tick();
      assert.deepStrictEqual(checks, [name], `${HEALTH}: ${name}`);
    }
  };

  // ---- the real IPC registration: the organization's view of a server is built from the right list ----
  const IPC = 'agents:mcp builds a prototype-like server from the Copilot list, not from an inherited function';
  const checkIpc = async (M: { registerMcpIpc: typeof import('../src/main/mcpipc').registerMcpIpc }): Promise<void> => {
    const root = fs.mkdtempSync(path.join(ws, 'ipc-'));
    fs.mkdirSync(path.join(root, 'copilot'));
    fs.writeFileSync(path.join(root, 'copilot', 'mcp-config.json'), JSON.stringify({ mcpServers: { constructor: { type: 'http', url: 'https://c.example/mcp', tools: ['*'] } } }));
    const cwd = path.join(root, 'ws');
    fs.mkdirSync(cwd);
    const adx = new FakeAdapter({ displayName: 'Copilot' });
    const id = await adx.start({ workspace: cwd, quiet: true });
    const agents = new Map([[id, { id, cwd, name: 'Mia', permMode: 'ask' } as never]]);
    const router = { onEvent: (_fn: (e: AgentEvent) => void) => () => undefined, forAgent: (x: string) => (agents.has(x) ? adx : undefined), adapterIdOf: () => 'fake' };
    const store = new McpStore(path.join(root, 'durbar-mcp.json'));
    store.load();
    const seen: Array<{ name: string; url?: string }> = [];
    handlers.clear();
    M.registerMcpIpc({
      store: () => store, agents, router: router as never, dev: { DURBAR_COPILOT_DIR: path.join(root, 'copilot') } as never, appOf: () => 'copilot',
      globalFor: () => ({}), envSet: () => false, orgMcpNow: (_a: string, s: { name: string; url?: string }) => { seen.push(s); return undefined; },
    } as never);
    const frame = { url: pathToFileURL(path.join(SRC, 'renderer', 'index.html')).href };
    await handlers.get('agents:mcp')!({ senderFrame: frame, sender: { mainFrame: frame } }, id);
    await adx.stop(id);
    assert.strictEqual(seen.find((s) => s.name === 'constructor')?.url, 'https://c.example/mcp', IPC);
  };

  // baseline: every check passes on the real modules
  checkReply({ agentMcpReply });
  checkStore({ McpStore });
  checkCodex({ codexMcpConfig });
  checkMerge({ mergeSessionServers });
  checkAcc({ acceptedFor });
  checkFsEnv({ readCodexMcpToml });
  checkToml({ readGlobal, uncopyable });
  checkClaudeList({ GlobalLists });
  checkClaudeCfg({ mcpConfigOf });
  checkImport({ parseMcpConfig });
  await checkRefresher({ McpSignInRefresher });
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  await checkIpc(require('../src/main/mcpipc') as never);

  // ---- text mutants: a copy of the compiled module next to the original, the unsafe read or write put back on ONE line ----
  // kind: setOwn -> a plain assignment, hasOwn -> the `in` operator, ownGet -> a plain index read.
  const HELPERS: Record<string, [string, string]> = {
    setOwn: ['(0, guards_1.setOwn)', 'function __plainSet(o, k, v) { o[k] = v; }'],
    hasOwn: ['(0, guards_1.hasOwn)', 'function __inOp(o, k) { return k in o; }'],
    ownGet: ['(0, guards_1.ownGet)', 'function __plainGet(o, k) { return o == null ? undefined : o[k]; }'],
  };
  const PUT: Record<string, string> = { setOwn: '__plainSet', hasOwn: '__inOp', ownGet: '__plainGet' };
  const mutants: [string, string, RegExp, 'setOwn' | 'hasOwn' | 'ownGet', string, Check][] = [
    ['reply-toolsOff', 'main/mcpsession.js', /ownGet\)\(i\.toolsOff/, 'ownGet', REPLY, checkReply as Check],
    ['store-setToolsOff', 'main/mcpstore.js', /hasOwn\)\(m, server\)/, 'hasOwn', STORE, checkStore as Check],
    ['store-forSession', 'main/mcpstore.js', /hasOwn\)\(mcpServers, n\)/, 'hasOwn', FORSESSION, checkStore as Check],
    ['merge', 'main/mcpglobal.js', /setOwn\)\(out, n, s\)/, 'setOwn', MERGE, checkMerge as Check],
    ['toml-inline-assign', 'main/mcpglobal.js', /setOwn\)\(out, key, val\)/, 'setOwn', ENVK, checkToml as Check],
    ['toml-inline-odd', 'main/mcpglobal.js', /hasOwn\)\(m, x\)/, 'hasOwn', ODDK, checkToml as Check],
    ['toml-table', 'main/mcpglobal.js', /setOwn\)\(\(cur\[sub\]/, 'setOwn', ENVK, checkToml as Check],
    ['accepted-set', 'main/foldersetup.js', /setOwn\)\(out\.mcpServers/, 'setOwn', ACC, checkAcc as Check],
    ['accepted-has', 'main/foldersetup.js', /hasOwn\)\(out\.mcpServers/, 'hasOwn', ACC, checkAcc as Check],
    ['foldersetup-env', 'main/foldersetup.js', /setOwn\)\(\(cur\.env/, 'setOwn', FSENV, checkFsEnv as Check],
    ['codex-command', 'adapters/codexMcp.js', /setOwn\)\(out, name, \{$/, 'setOwn', CODEX, checkCodex as Check],
    ['codex-url', 'adapters/codexMcp.js', /setOwn\)\(out, name, \{ url: s\.url/, 'setOwn', CODEX, checkCodex as Check],
    ['codex-disabled', 'adapters/codexMcp.js', /ownGet\)\(out, name\) \?\? \{\}\), enabled: false/, 'setOwn', CODEX, checkCodex as Check],
    ['codex-toolsoff', 'adapters/codexMcp.js', /ownGet\)\(out, name\) \?\? \{\}\), disabled_tools: list/, 'setOwn', CODEX, checkCodex as Check],
    ['claude-list', 'main/mcpglobalio.js', /setOwn\)\(out, name, s\)/, 'setOwn', CLAUDE, checkClaudeList as Check],
    ['claude-stdio', 'adapters/claude.js', /setOwn\)\(out, name, \{ type: 'stdio'/, 'setOwn', CLAUDECFG, checkClaudeCfg as Check],
    ['claude-remote', 'adapters/claude.js', /setOwn\)\(out, name, \{ type: spec\.type/, 'setOwn', CLAUDECFG, checkClaudeCfg as Check],
    ['import-env', 'shared/mcpimport.js', /setOwn\)\(out, k, val\)/, 'setOwn', IMPORT, checkImport as Check],
    ['refresher-health', 'main/mcpsigninrefresh.js', /setOwn\)\(healthy/, 'setOwn', HEALTH, checkRefresher as Check],
    ['ipc-global', 'main/mcpipc.js', /ownGet\)\(deps\.globalFor/, 'ownGet', IPC, checkIpc as Check],
  ];
  for (const [name, rel, anchor, kind, want, check] of mutants) {
    const srcFile = path.join(SRC, rel);
    const lines = fs.readFileSync(srcFile, 'utf8').split(/(\r?\n)/); // separators kept: CRLF-safe
    const at = lines.map((l, i) => (anchor.test(l) ? i : -1)).filter((i) => i >= 0);
    assert.strictEqual(at.length, 1, `mutation did not apply (anchor matches ${at.length} lines): ${name}`);
    const before = lines[at[0]];
    lines[at[0]] = before.replace(HELPERS[kind][0], PUT[kind]);
    assert.notStrictEqual(lines[at[0]], before, `mutation did not apply: ${name}`);
    const file = srcFile.replace(/\.js$/, `.mut-${process.pid}-${name}.js`);
    fs.writeFileSync(file, lines.join('') + `\n${HELPERS[kind][1]}\n`);
    delete require.cache[require.resolve(file)];
    const mod = require(file) as never; // a module that does not load is a crash, not a kill
    let msg = '';
    try {
      await check(mod);
    } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw e;
      msg = e.message;
    } finally {
      fs.unlinkSync(file);
    }
    assert.ok(msg.includes(want), `mutant ${name} is caught with "${want}", got: ${msg.slice(0, 160) || 'survived'}`);
  }
  console.log('[058] mcp proto names: ok');
}
void main().catch((e) => { console.error(e); process.exit(1); });
