/**
 * Spec 058 FR-489, FR-490 (issue #1638, leftovers of #1621): (1) Codex's token fields (`bearer_token_env_var`, `env_http_headers`,
 * `http_headers`) are read, so a Codex row that failed with a 403 reads "Refused: token not accepted"; (2) a Running server whose last tool
 * call was refused with a 403 and whose entry sends its own token says "last call refused the token" (not "needs sign-in"), with the unset
 * variable by name. A 401, an OAuth entry, an unknown entry, a Durbar sign-in record and an organization policy keep today's words.
 * By behaviour: the pure Codex entry rule; the tracker; `agentMcpReply`; the window's words; the real `registerMcpIpc` reading a scratch
 * Codex `config.toml`; the simulator. Secret safety: fake `ghp_` values in a header never reach any reply or word.
 * `npm run test:mcpsession`.
 */
process.exitCode = 1;
import './mcpshown-base';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import type { AgentEvent, McpServerStatus } from '../src/adapters/types';
import { FakeAdapter } from '../src/adapters/fake';
import type { AgentInfo, AgentMcpEntry } from '../src/shared/api';
import { McpCallTracker } from '../src/main/mcpcall';
import { agentMcpReply } from '../src/main/mcpsession';
import type { McpReplyInput } from '../src/main/mcpsession';
import { isForbiddenCall, isTokenServer, refNames, tokenEntryOfCodex, unsetVars } from '../src/main/mcptoken';
import type { TokenEntry } from '../src/main/mcptoken';
import * as shared from '../src/shared/redact';

interface Words {
  callWord: (c: unknown) => string;
  callHint: (c: unknown, app?: string, vars?: unknown) => string;
  useShared: (m: unknown) => boolean;
}
// eslint-disable-next-line @typescript-eslint/no-var-requires
const W = require(path.join(__dirname, '..', '..', 'src', 'renderer', 'mcpwords.js')) as Words;
assert.strictEqual(W.useShared(shared), true, 'the window takes the shared envVarName rule');

const TOKEN_HDR = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const ERR403 = 'MCP tool call failed: HTTP 403 Forbidden';
const ERR401 = 'MCP tool call failed: HTTP 401 Unauthorized';
const TOKEN_WORDS = 'The server refused the token. Check the header or its variable; Sign in does not change it.';

let done = false;
process.on('exit', (code) => {
  if (code === 0 && !done) { console.error('[058] mcp token 1638: FAIL (exited before the last check)'); process.exitCode = 1; }
});

function codexPure(): void {
  const bearer = tokenEntryOfCodex({ url: 'https://x.example/mcp', bearer_token_env_var: 'X_TOKEN' });
  assert.strictEqual(isTokenServer(bearer), true, 'FR-489: bearer_token_env_var makes a token server');
  assert.deepStrictEqual(refNames(bearer!.texts), ['X_TOKEN'], 'FR-489: bearer_token_env_var names its variable');
  const envh = tokenEntryOfCodex({ url: 'https://x.example/mcp', env_http_headers: { 'X-Custom': 'Y_KEY' } });
  assert.strictEqual(isTokenServer(envh), true, 'FR-489: env_http_headers makes a token server');
  assert.deepStrictEqual(refNames(envh!.texts), ['Y_KEY'], 'FR-489: env_http_headers names its variable');
  const written = tokenEntryOfCodex({ url: 'https://x.example/mcp', http_headers: { 'X-Api-Key': 'plain-written-key-0000' } });
  assert.strictEqual(isTokenServer(written), true, 'FR-489: a written credential header makes a token server');
  assert.strictEqual(isTokenServer(tokenEntryOfCodex({ url: 'https://x.example/mcp', http_headers: { 'X-MCP-Readonly': 'true' } })), false, 'FR-489: a setting header is not a token');
  assert.strictEqual(isTokenServer(tokenEntryOfCodex({ url: 'https://x.example/mcp' })), false, 'FR-489: no token field, no token server');
  assert.strictEqual(isTokenServer(tokenEntryOfCodex({ command: 'npx', env_vars: ['A_TOKEN'] })), false, 'FR-489: a local server is not a token server');
  assert.strictEqual(tokenEntryOfCodex(undefined), undefined, 'FR-489: no entry');
  for (const hostile of ['FOO}${BAR', 'A B', '${X}', 'X'.repeat(70)]) {
    const e = tokenEntryOfCodex({ url: 'https://x.example/mcp', env_http_headers: { 'X-Key': hostile }, bearer_token_env_var: hostile })!;
    assert.deepStrictEqual(refNames(e.texts), [], `FR-489: a hostile Codex variable name is never named (${hostile.slice(0, 8)})`);
    assert.strictEqual(isTokenServer(e), true, 'FR-489: a hostile name still leaves a credential header');
    assert.deepStrictEqual(unsetVars(e, () => false), [], 'FR-489: and no variable is said');
  }
  assert.strictEqual(isTokenServer(tokenEntryOfCodex({ url: 'https://x.example/mcp', bearer_token_env_var: 5 as never })), false, 'FR-489: a non-text field is ignored');
}

function tracker(): void {
  const t = new McpCallTracker();
  const ev = (output: string, phase: 'failed' | 'complete' = 'failed', server = 'x', mcpAuth?: boolean): AgentEvent => ({ type: 'toolCall', sessionId: 's1', timestamp: 1, callId: 'c', tool: 'x', phase, mcpServer: server, output, ...(mcpAuth ? { mcpAuth } : {}) }) as AgentEvent;
  t.onEvent(ev(ERR403));
  assert.strictEqual(t.forbidden('s1', 'x'), true, 'FR-490: a 403 call is remembered as forbidden');
  assert.strictEqual(t.get('s1', 'x'), undefined, 'FR-490: a bare 403 gets no sign-in class (FR-187 unchanged)');
  t.onEvent(ev(ERR403));
  for (const txt of ['Page 403 of 900', 'operation is forbidden by repository rules', '403 forbidden city tours', 'line 403 of input.csv']) {
    t.onEvent(ev(ERR403));
    t.onEvent(ev(txt));
    assert.strictEqual(t.forbidden('s1', 'x'), false, `FR-490: ${txt} is not a refused token`);
    assert.strictEqual(isForbiddenCall(txt), false, `FR-490: isForbiddenCall of ${txt}`);
  }
  assert.strictEqual(isForbiddenCall('status code: 403'), true, 'FR-490: status code 403 is HTTP-shaped');
  for (const yes of ['Error 403: quota', 'error: 403', 'response 403', 'code 403', 'HTTP/1.1 403 Forbidden']) assert.strictEqual(isForbiddenCall(yes), true, `FR-490: ${yes} is HTTP-shaped`);
  assert.strictEqual(isForbiddenCall('error at line 403'), false, 'FR-490: error at line 403 is not HTTP-shaped');
  t.onEvent(ev(ERR403, 'failed', 'x', true));
  assert.strictEqual(t.forbidden('s1', 'x'), false, "FR-490: an adapter's own sign-in class is not re-read");
  assert.strictEqual(t.get('s1', 'x'), 'auth', "FR-490: an adapter's own sign-in class stays auth");
  t.onEvent(ev(ERR401));
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: the newest outcome wins: a 401 is not forbidden');
  assert.strictEqual(t.get('s1', 'x'), 'auth', 'FR-490: a 401 stays a sign-in');
  t.onEvent(ev('403 Forbidden, then 401 Unauthorized'));
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: a text with 401 is not forbidden');
  t.onEvent(ev(ERR403));
  t.onEvent(ev('ok', 'complete'));
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: a successful call clears it');
  t.onEvent(ev(ERR403));
  t.onEvent(ev('timeout'));
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: another kind of failure clears it');
  t.onEvent(ev('Conditional Access blocked this: 403 Forbidden'));
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: an organization policy is never a refused token');
  assert.strictEqual(t.get('s1', 'x'), 'policy', 'FR-490: the policy class stays');
  t.onEvent(ev(ERR403));
  t.onServers('s1', [{ name: 'x', status: 'failed' }]);
  t.onServers('s1', [{ name: 'x', status: 'connected' }]);
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: coming back to connected clears it');
  t.onEvent(ev(ERR403));
  t.onServers('s1', [{ name: 'x', status: 'connected' }]);
  t.onServers('s1', [{ name: 'x', status: 'connected' }]);
  assert.strictEqual(t.forbidden('s1', 'x'), true, 'FR-490: repeated connected reports keep it');
  t.onEvent({ type: 'status', sessionId: 's1', timestamp: 1, status: 'stopped' } as AgentEvent);
  assert.strictEqual(t.forbidden('s1', 'x'), false, 'FR-490: a stopped session drops it');
}

const run = (name: string, extra: Partial<McpServerStatus> = {}): McpServerStatus => ({ name, status: 'connected', source: 'user', transport: 'http', ...extra });

function reply(): void {
  const ad = new FakeAdapter({ displayName: 'Codex', capabilities: { mcpSignIn: true, mcpSignInAgain: true } as never });
  const a = { id: 's1', name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' } as AgentInfo;
  (ad as unknown as { isLive: () => boolean }).isLive = () => true;
  const tok: TokenEntry = { headers: [['Authorization', undefined]], texts: ['Bearer ${MISSING_VAR}'] };
  const entries: Record<string, TokenEntry> = {
    tok, tokset: { headers: [['Authorization', undefined]], texts: ['Bearer ${SET_VAR}'] }, written: { headers: [['X-Api-Key', undefined]], texts: [TOKEN_HDR] },
    oauth: { ...tok, oauth: true }, plain: { headers: [], texts: ['https://plain.example/mcp'] }, tok401: tok, blocked: tok, opened: tok, off: tok, policy: tok,
  };
  entries.again = tok;
  const names = [...Object.keys(entries), 'nolist', 'nocall'];
  const forbidden = new Set(['again', 'tok', 'tokset', 'written', 'oauth', 'plain', 'nolist', 'blocked', 'opened', 'off']);
  const calls: Record<string, 'auth' | 'policy'> = { tok401: 'auth', policy: 'policy', oauth: 'auth', nolist: 'auth' };
  const base: McpReplyInput = {
    a, ad, off: new Set(['off']), secrets: [], ambientDisabled: new Set(), extras: [],
    live: names.map((n) => run(n)),
    cli: names.map((name) => ({ name, enabled: true })),
    serverUrl: (n) => `https://${n}.example/mcp`,
    signInBlocked: (n) => n === 'blocked',
    signIn: (n) => (n === 'opened' ? { host: 'auth.example', opened: true, expiresInMs: 1000 } : undefined),
    tokenEntry: (n) => (Object.prototype.hasOwnProperty.call(entries, n) ? entries[n] : undefined),
    envSet: (n) => n === 'SET_VAR',
    lastCall: (n) => calls[n],
    lastCallForbidden: (n) => forbidden.has(n),
  };
  const r = agentMcpReply(base);
  const by = (n: string): AgentMcpEntry => r.servers.find((x) => x.name === n)!;
  assert.strictEqual(by('tok').lastCall, 'token', 'FR-490: a 403 call on a token server reads token, not sign-in');
  assert.deepStrictEqual(by('tok').tokenVars, ['MISSING_VAR'], 'FR-490: the unset variable by name');
  assert.strictEqual(by('tok').tokenRefused, undefined, 'FR-490: a Running row is not a failed token row');
  assert.strictEqual(by('again').lastCall, 'token', 'FR-490: a remote token row');
  assert.strictEqual(by('again').canSignInAgain, undefined, 'FR-490: no Sign in again on a refused-token Running row');
  assert.strictEqual(by('plain').canSignInAgain, true, 'FR-490: a Running remote row with no token keeps Sign in again (control)');
  assert.strictEqual(by('tokset').lastCall, 'token', 'FR-490: a set variable still reads token');
  assert.strictEqual(by('tokset').tokenVars, undefined, 'FR-490: a set variable is not named');
  assert.strictEqual(by('written').lastCall, 'token', 'FR-490: a written header reads token');
  assert.strictEqual(by('written').tokenVars, undefined, 'FR-490: no variable, no name');
  assert.strictEqual(by('oauth').lastCall, 'auth', 'FR-490: an OAuth entry keeps last call needs sign-in');
  assert.strictEqual(by('plain').lastCall, undefined, 'FR-490: a 403 on an entry with no token is not claimed');
  assert.strictEqual(by('nolist').lastCall, 'auth', 'FR-490: an entry Durbar does not know keeps its class');
  assert.strictEqual(by('tok401').lastCall, 'auth', 'FR-490: a 401 keeps last call needs sign-in');
  assert.strictEqual(by('policy').lastCall, 'policy', 'FR-490: a policy keeps its words');
  assert.strictEqual(by('blocked').lastCall, undefined, 'FR-490: a server with a Durbar sign-in record is not a refused token');
  assert.strictEqual(by('opened').lastCall, undefined, 'FR-490: a server with an open sign-in is not a refused token');
  assert.strictEqual(by('off').lastCall, undefined, 'FR-490: a switched-off server says nothing');
  assert.strictEqual(by('nocall').lastCall, undefined, 'FR-490: no failed call, no words');
  const failed = agentMcpReply({ ...base, live: names.map((n) => run(n, { status: 'failed', error: ERR403 })) });
  assert.strictEqual(failed.servers.find((x) => x.name === 'tok')!.lastCall, undefined, 'FR-490: only a Running row has a last call');
  assert.ok(!JSON.stringify(r).includes(TOKEN_HDR), 'SECRET: no header value in the reply');
}

function words(): void {
  assert.strictEqual(W.callWord('token'), 'last call refused the token', 'WORDS: the Running row says the token was refused');
  assert.strictEqual(W.callHint('token', 'Codex'), TOKEN_WORDS, 'WORDS: the hint is the two sentences of FR-232 (d)');
  const h = W.callHint('token', 'Codex', ['GITHUB_TOKEN']);
  assert.ok(h.startsWith(TOKEN_WORDS) && h.includes('does not see GITHUB_TOKEN:'), 'WORDS: the hint names the unset variable');
  const bad = W.callHint('token', 'Codex', ['k8Jq2LmZ9xPw4RtY7vBn3HcS6dFg1AeU', '<img>']);
  assert.strictEqual(bad, TOKEN_WORDS, 'WORDS: a name that is not a plain variable name is never shown');
  assert.ok(!/sign in again/i.test(W.callHint('token', 'Codex')), 'WORDS: no Sign in again');
  assert.ok(W.callWord('auth') === 'last call needs sign-in' && W.callHint('auth', 'Codex').includes('sign in again'), 'WORDS: auth is unchanged');
}

async function wiring(): Promise<void> {
  const electronPath = require.resolve('electron');
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const fake = {
    ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined },
    app: { getVersion: () => '0.0.0', getPath: () => os.tmpdir() },
    dialog: { showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
    shell: { openExternal: async () => assert.fail('never the browser') },
    safeStorage: { isEncryptionAvailable: () => false, encryptString: (s: string) => Buffer.from(s), decryptString: (b: Buffer) => b.toString() },
  };
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-058-1638-')));
  try {
    /* eslint-disable @typescript-eslint/no-require-imports */
    (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
    const { registerMcpIpc } = require('../src/main/mcpipc') as typeof import('../src/main/mcpipc');
    const { McpStore } = require('../src/main/mcpstore') as typeof import('../src/main/mcpstore');
    const { GlobalLists } = require('../src/main/mcpglobalio') as typeof import('../src/main/mcpglobalio');
    const { globalFiles } = require('../src/main/mcpglobal') as typeof import('../src/main/mcpglobal');
    /* eslint-enable @typescript-eslint/no-require-imports */
    const codexHome = path.join(root, 'codex');
    fs.mkdirSync(codexHome);
    fs.writeFileSync(path.join(codexHome, 'config.toml'), [
      '[mcp_servers.cxbearer]', 'url = "https://cxbearer.example/mcp"', 'bearer_token_env_var = "DURBAR_T1638_MISSING"', '',
      '[mcp_servers.cxenvh]', 'url = "https://cxenvh.example/mcp"', 'env_http_headers = { "X-Api-Key" = "DURBAR_T1638_KEY" }', '',
      '[mcp_servers.cxwritten]', 'url = "https://cxwritten.example/mcp"', `http_headers = { "X-Api-Key" = "${TOKEN_HDR}" }`, '',
      '[mcp_servers.cxreadonly]', 'url = "https://cxreadonly.example/mcp"', 'http_headers = { "X-MCP-Readonly" = "true" }', '',
      '[mcp_servers.cxplain]', 'url = "https://cxplain.example/mcp"', '',
    ].join('\n'));
    const lists = new GlobalLists(() => globalFiles({ CODEX_HOME: codexHome }, root));
    const frame = { url: pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
    const win = { senderFrame: frame, sender: { mainFrame: frame } };
    const ad = new FakeAdapter({ displayName: 'Codex', capabilities: { mcpSignIn: true, mcpSignInAgain: true } as never });
    fs.mkdirSync(path.join(root, 'copilot'));
    const ws = path.join(root, 'ws');
    fs.mkdirSync(ws);
    const sid = await ad.start({ workspace: ws, quiet: true });
    const agents = new Map([[sid, { id: sid, cwd: ws, name: 'Mia', permMode: 'ask' } as never]]);
    const listeners: ((e: AgentEvent) => void)[] = [];
    const router = { onEvent: (fn: (e: AgentEvent) => void) => { listeners.push(fn); return () => undefined; }, forAgent: (id: string) => (agents.has(id) ? ad : undefined), adapterIdOf: () => 'fake' };
    const store = new McpStore(path.join(root, 'durbar-mcp.json'));
    store.load();
    registerMcpIpc({
      store: () => store, agents, router: router as never, dev: { DURBAR_COPILOT_DIR: path.join(root, 'copilot') } as never, appOf: () => 'codex',
      envSet: () => false, codexEntry: (n) => tokenEntryOfCodex(lists.entryValues('codex', n)),
    });
    const send = (e: unknown): void => listeners.forEach((l) => l(e as AgentEvent));
    const names = ['cxbearer', 'cxenvh', 'cxwritten', 'cxreadonly', 'cxplain'];
    // (1) FR-489: started and failed with a 403
    send({ type: 'mcp', sessionId: sid, timestamp: 1, servers: names.map((n) => run(n, { status: 'failed', error: ERR403 })) });
    let rp = (await handlers.get('agents:mcp')!(win, sid)) as { servers: AgentMcpEntry[] };
    let by = (n: string): AgentMcpEntry => rp.servers.find((x) => x.name === n)!;
    assert.deepStrictEqual([by('cxbearer').tokenRefused, by('cxbearer').tokenVars], [true, ['DURBAR_T1638_MISSING']], 'WIRING: a Codex bearer_token_env_var entry is read: token words and the variable');
    assert.deepStrictEqual([by('cxenvh').tokenRefused, by('cxenvh').tokenVars], [true, ['DURBAR_T1638_KEY']], 'WIRING: a Codex env_http_headers entry is read');
    assert.deepStrictEqual([by('cxwritten').tokenRefused, by('cxwritten').tokenVars], [true, undefined], 'WIRING: a Codex written credential header is read');
    assert.strictEqual(by('cxreadonly').tokenRefused, undefined, 'WIRING: a Codex setting header only keeps today\'s words');
    assert.strictEqual(by('cxplain').tokenRefused, undefined, 'WIRING: a Codex entry with no token field keeps today\'s words');
    // (2) FR-490: Running, then a call refused with a 403
    send({ type: 'mcp', sessionId: sid, timestamp: 2, servers: names.map((n) => run(n)) });
    for (const n of names) send({ type: 'toolCall', sessionId: sid, timestamp: 3, callId: 'c' + n, tool: n + '-x', phase: 'failed', mcpServer: n, output: ERR403 });
    rp = (await handlers.get('agents:mcp')!(win, sid)) as { servers: AgentMcpEntry[] };
    by = (n: string): AgentMcpEntry => rp.servers.find((x) => x.name === n)!;
    assert.deepStrictEqual([by('cxbearer').lastCall, by('cxbearer').tokenVars], ['token', ['DURBAR_T1638_MISSING']], 'WIRING: a Running Codex token server whose call got a 403 reads token, with the variable');
    assert.strictEqual(by('cxwritten').lastCall, 'token', 'WIRING: a written header reads token on a Running row');
    assert.strictEqual(by('cxreadonly').lastCall, undefined, 'WIRING: a 403 on a setting-header entry is not claimed');
    assert.strictEqual(by('cxplain').lastCall, undefined, 'WIRING: a 403 on an entry with no token is not claimed');
    send({ type: 'toolCall', sessionId: sid, timestamp: 4, callId: 'z', tool: 'cxbearer-x', phase: 'failed', mcpServer: 'cxbearer', output: ERR401 });
    rp = (await handlers.get('agents:mcp')!(win, sid)) as { servers: AgentMcpEntry[] };
    assert.strictEqual(rp.servers.find((x) => x.name === 'cxbearer')!.lastCall, 'auth', 'WIRING: a later 401 reads last call needs sign-in again');
    assert.ok(!JSON.stringify(rp).includes(TOKEN_HDR), 'SECRET: the Codex header value never leaves main');
    await ad.stop(sid);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function simCopy(): void {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'sim.ts'), 'utf8');
  assert.ok(/simForbiddenCall\(e\.output\) \? 'token'/.test(src) && /e\.mcpAuth !== true && simForbiddenCall/.test(src), 'SIM: a 403 call on a known token server is the word token');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ts = require('typescript') as typeof import('typescript');
  const block = src.slice(src.indexOf('/* mcptoken:begin */'), src.indexOf('/* mcptoken:end */'));
  const sim = new Function(ts.transpileModule(block, { compilerOptions: { target: ts.ScriptTarget.ES2020 } }).outputText + '\nreturn simForbiddenCall;')() as (t: unknown) => boolean;
  for (const t of [ERR403, ERR401, 'Page 403 of 900', 'forbidden by repository rules', '403 forbidden city tours', 'status code: 403', 'Error 403: quota', 'error: 403', 'response 403', 'code 403', 'HTTP/1.1 403 Forbidden', 'error at line 403', 'HTTP 403 then 401', '', undefined, 7]) assert.strictEqual(sim(t), isForbiddenCall(t), `SIM: the copy answers as main for ${String(JSON.stringify(t)).slice(0, 30)}`);
  assert.ok(/c === 'token' && SIM_TOKEN_ENTRIES\[x\.name\]/.test(src), 'SIM: the reply carries the unset variable for a token call');
}

async function main(): Promise<void> {
  codexPure();
  tracker();
  reply();
  words();
  simCopy();
  await wiring();
  done = true;
  process.exitCode = 0;
  console.log('[058] mcp token 1638: PASS');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
