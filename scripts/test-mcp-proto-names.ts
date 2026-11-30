/**
 * Spec 058 (#2217): a server named like an Object.prototype member (`constructor`, `__proto__`, `toString`, `hasOwnProperty`, `valueOf`)
 * is an ordinary name. `npm run test:mcpprotonames`. Pure functions and a temp folder: no runtime, no account, no credits.
 * Each fixed site has a text mutant that puts the unsafe read back and must die at the intended assert text (rules 20, 21).
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FakeAdapter } from '../src/adapters/fake';
import { codexMcpConfig } from '../src/adapters/codexMcp';
import { acceptedFor } from '../src/main/foldersetup';
import type { ScanResult } from '../src/main/foldersetup';
import { addToText, mergeSessionServers, readGlobal } from '../src/main/mcpglobal';
import { agentMcpReply } from '../src/main/mcpsession';
import type { McpReplyInput } from '../src/main/mcpsession';
import { McpStore } from '../src/main/mcpstore';
import type { AgentInfo } from '../src/shared/api';
import type { McpServerSpec } from '../src/shared/mcp';

const NAMES = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'valueOf'];
const own = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

function reply(R: typeof agentMcpReply, ws: string, sid: string, ad: FakeAdapter, toolsOff: Record<string, string[]> | undefined) {
  const base: McpReplyInput = {
    a: { id: sid, name: 'Ana', cwd: ws, permMode: 'ask', model: 'auto' } as AgentInfo, ad, live: [], off: new Set(), secrets: [],
    cli: NAMES.map((name) => ({ name, enabled: true })), extras: [], ambientDisabled: new Set(), ...(toolsOff ? { toolsOff } : {}),
  };
  return R(base);
}

async function main(): Promise<void> {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-proto-names-'));
  const ad = new FakeAdapter({ capabilities: { mcpStart: 'session', mcpToggleApplies: 'live' } });
  const sid = await ad.start({ workspace: ws, quiet: true });
  const offDoc = JSON.parse('{"constructor":["t1"],"__proto__":["t2"]}') as Record<string, string[]>;
  const REPLY = 'agentMcpReply treats the names as ordinary names';
  const checkReply = (R: typeof agentMcpReply): void => {
    const none = reply(R, ws, sid, ad, {});
    assert.deepStrictEqual(none.servers.map((s) => s.name).sort(), [...NAMES].sort(), REPLY);
    assert.ok(none.servers.every((s) => s.toolsOff === undefined), `${REPLY}: no inherited function is a tools-off list`);
    const some = reply(R, ws, sid, ad, offDoc);
    const by = (n: string) => some.servers.find((s) => s.name === n);
    assert.deepStrictEqual(by('constructor')?.toolsOff, ['t1'], `${REPLY}: an own entry is read`);
    assert.deepStrictEqual(by('__proto__')?.toolsOff, ['t2'], `${REPLY}: an own __proto__ entry is read`);
    assert.strictEqual(by('toString')?.toolsOff, undefined, `${REPLY}: a name with no entry has none`);
  };
  checkReply(agentMcpReply);

  // McpStore.setToolsOff: clearing the last tool of a server named like a prototype member leaves no empty folder entry
  const STORE = 'clearing the last tool of a prototype-like name drops the folder entry';
  const checkStore = (S: { McpStore: typeof McpStore }): void => {
    const store = new S.McpStore(path.join(ws, 'mcp.json'));
    const key = path.join(ws, 'folder');
    for (const n of NAMES.filter((x) => x !== '__proto__')) {
      assert.ok(store.setToolsOff(key, n, ['a']).ok && store.toolsOffFor(key)[n]?.[0] === 'a', 'setToolsOff keeps tools off for an ordinary name');
      assert.ok(store.setToolsOff(key, n, []).ok, 'setToolsOff clears');
      assert.strictEqual((store as unknown as { toolsOff: Map<string, unknown> }).toolsOff.has(key), false, STORE);
    }
  };
  checkStore({ McpStore });

  // codexMcpConfig
  const CODEX = 'codexMcpConfig keeps every prototype-like name as its own entry';
  const checkCodex = (C: { codexMcpConfig: typeof codexMcpConfig }): void => {
    const specs = JSON.parse('{"__proto__":{"url":"https://a.example/mcp"},"constructor":{"command":"x"},"toString":{"url":"https://b.example/mcp"}}') as Record<string, McpServerSpec>;
    const codex = C.codexMcpConfig(specs, ['hasOwnProperty'], { valueOf: ['t'] })!.mcp_servers;
    assert.deepStrictEqual(Object.keys(codex).sort(), ['__proto__', 'constructor', 'hasOwnProperty', 'toString', 'valueOf'], CODEX);
    assert.deepStrictEqual(codex.hasOwnProperty, { enabled: false }, CODEX);
    assert.deepStrictEqual(codex.valueOf, { disabled_tools: ['t'] }, CODEX);
    assert.deepStrictEqual(Object.keys(C.codexMcpConfig(undefined, ['__proto__', 'constructor'])!.mcp_servers).sort(), ['__proto__', 'constructor'], CODEX);
  };
  checkCodex({ codexMcpConfig });

  // mergeSessionServers
  const MERGE = 'mergeSessionServers keeps a global server named like a prototype member';
  const checkMerge = (G: { mergeSessionServers: typeof mergeSessionServers }): void => {
    const glob = JSON.parse('{"__proto__":{"url":"https://a.example/mcp"},"valueOf":{"url":"https://b.example/mcp"}}') as Record<string, McpServerSpec>;
    const merged = G.mergeSessionServers(glob, JSON.parse('{"constructor":{"url":"https://c.example/mcp"}}') as Record<string, McpServerSpec>);
    assert.deepStrictEqual(Object.keys(merged).sort(), ['__proto__', 'constructor', 'valueOf'], MERGE);
  };
  checkMerge({ mergeSessionServers });

  // acceptedFor
  const ACC = 'acceptedFor accepts a folder-setup server named like a prototype member';
  const checkAcc = (F: { acceptedFor: typeof acceptedFor }): void => {
    const scan: ScanResult = { items: [], raw: new Map(), problems: [] };
    for (const n of NAMES) {
      scan.items.push({ id: n, app: 'any', kind: 'mcp', supported: true } as never);
      scan.raw.set(n, { kind: 'mcp', name: n, spec: { url: `https://${n.toLowerCase().replace(/_/g, '')}.example/mcp` } as McpServerSpec });
    }
    assert.deepStrictEqual(Object.keys(F.acceptedFor(scan, new Set(NAMES), 'claude').mcpServers).sort(), [...NAMES].sort(), ACC);
  };
  checkAcc({ acceptedFor });

  // addToText (JSON list edit)
  for (const n of NAMES.filter((x) => x !== '__proto__')) {
    const r = addToText('claude', '{"mcpServers":{}}', { name: n, command: 'x', args: [] } as never, 'ref');
    assert.ok(r.ok && own(JSON.parse(r.text).mcpServers, n), `addToText writes a server named ${n} as an own member`);
  }

  // readGlobal (Codex TOML): an env name like a prototype member is kept
  const TOML = '[mcp_servers.a]\ncommand = "x"\nenv = { constructor = "1", "__proto__" = "2", toString = "3" }\n';
  const ENVK = 'readGlobal keeps env names like prototype members';
  const checkToml = (G: { readGlobal: typeof readGlobal }): void => {
    const r = G.readGlobal('codex', TOML);
    assert.ok(r.ok && r.servers[0].envKeys.slice().sort().join() === '__proto__,constructor,toString', ENVK);
  };
  checkToml({ readGlobal });

  // The two sites whose state is private (a class field, an IPC closure) are read as text of the compiled file.
  const SRC = path.join(__dirname, '..', 'src');
  const textCheck = (rel: string, bad: RegExp, what: string) => (): void => {
    assert.ok(!bad.test(fs.readFileSync(path.join(SRC, rel), 'utf8')), what);
  };
  const IPC = 'mcpipc reads the global list by own key';
  const HEALTH = 'mcpsigninrefresh stores health by own key';
  textCheck('main/mcpipc.js', /\?\.\(agentId\)\?\.\[name\]/, IPC)();
  textCheck('main/mcpsigninrefresh.js', /healthy\[x\.name\]\s*=/, HEALTH)();

  // text mutants: each loads its own copy of the compiled module next to the original (the require cache is cleared before every load)
  const mutants: [string, string, RegExp, string, string, ((m: never) => void) | 'text'][] = [
    ['reply-toolsOff', 'main/mcpsession.js', /\(0,\s*guards_1\.ownGet\)\(i\.toolsOff,\s*e\.name\)/, 'i.toolsOff?.[e.name]', REPLY, (m: { agentMcpReply: typeof agentMcpReply }) => checkReply(m.agentMcpReply)],
    ['store-in', 'main/mcpstore.js', /!\(0,\s*guards_1\.hasOwn\)\(m,\s*server\)/, '!(server in m)', STORE, checkStore as (m: never) => void],
    ['merge-assign', 'main/mcpglobal.js', /\(0,\s*guards_1\.setOwn\)\(out,\s*n,\s*s\)/, '(out[n] = s)', MERGE, checkMerge as (m: never) => void],
    ['toml-assign', 'main/mcpglobal.js', /\(0,\s*guards_1\.setOwn\)\(out,\s*key,\s*val\)/, '(out[key] = val)', ENVK, checkToml as (m: never) => void],
    ['accepted-assign', 'main/foldersetup.js', /\(0,\s*guards_1\.setOwn\)\(out\.mcpServers,\s*r\.name,\s*r\.spec\)/, '(out.mcpServers[r.name] = r.spec)', ACC, checkAcc as (m: never) => void],
    ['codex-disabled', 'adapters/codexMcp.js', /\(0,\s*guards_1\.setOwn\)\(out,\s*name,\s*\{\s*\.\.\.\(\(0,\s*guards_1\.ownGet\)\(out,\s*name\)\s*\?\?\s*\{\}\),\s*enabled:\s*false\s*\}\)/, '(out[name] = { ...(out[name] ?? {}), enabled: false })', CODEX, checkCodex as (m: never) => void],
    ['ipc-read', 'main/mcpipc.js', /\(0,\s*guards_1\.ownGet\)\(deps\.globalFor\?\.\(agentId\),\s*name\)/, 'deps.globalFor?.(agentId)?.[name]', IPC, 'text'],
    ['health-assign', 'main/mcpsigninrefresh.js', /\(0,\s*guards_1\.setOwn\)\(healthy,\s*x\.name,\s*h\)/, '(healthy[x.name] = h)', HEALTH, 'text'],
  ];
  for (const [name, rel, re, to, want, run] of mutants) {
    const srcFile = path.join(SRC, rel);
    const text = fs.readFileSync(srcFile, 'utf8');
    const mut = text.replace(re, to);
    assert.notStrictEqual(mut, text, `mutation did not apply: ${name}`);
    const file = srcFile.replace(/\.js$/, `.mut-${process.pid}-${name}.js`);
    fs.writeFileSync(file, mut);
    delete require.cache[require.resolve(file)];
    const mod = run === 'text' ? undefined : (require(file) as never); // a module that does not load is a crash, not a kill
    let msg = '';
    try {
      if (run === 'text') assert.ok(!(name === 'ipc-read' ? /\?\.\(agentId\)\?\.\[name\]/ : /healthy\[x\.name\]\s*=/).test(mut), want);
      else run(mod as never);
    } catch (e) { msg = e instanceof assert.AssertionError ? e.message : `${want}: threw ${String((e as Error).message)}`; }
    fs.unlinkSync(file);
    assert.ok(msg.includes(want), `mutant ${name} is caught with "${want}", got: ${msg.slice(0, 120)}`);
  }
  fs.rmSync(ws, { recursive: true, force: true });
  console.log('[058] mcp proto names: ok');
}
void main().catch((e) => { console.error(e); process.exit(1); });
