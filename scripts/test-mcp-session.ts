/**
 * Spec 058 (issue #349): per-server Restart and Restart session with these servers, and the `agents:mcp` reply.
 * `npm run test:mcpsession`. Fake adapters and the fake Copilot SDK only: no runtime, no account, no credits.
 *
 *  - `agentMcpReply` (FR-020, FR-005 / T021): errors masked before they leave main; `canRestart` only where it can work;
 *  - `mcpRestartOp` (FR-021): validation, one restart per server at a time, masked error, activity row;
 *  - `mcpRestartSessionOp` (FR-022, FR-027): end then resume the same id, no prompt; refused while busy without confirmation;
 *    a failed resume leaves the agent ended; a sign-in failure says `errorKind: 'auth'`;
 *  - `endSessionOp` (FR-022, FR-023): remote control off first, then the session stops;
 *  - the Copilot adapter (FR-012, SC-003): `rpc.mcp.restartServer` for that name only; off then on only when the runtime does not know
 *    the method (MethodNotFound) or the SDK lacks it; never stopServer or reload.
 */
import './mcpshown-base';
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FakeAdapter } from '../src/adapters/fake';
import type { AgentAdapter, McpServerStatus } from '../src/adapters/types';
import type { AgentInfo } from '../src/shared/api';
import { endSessionOp } from '../src/main/agentops';
import { agentMcpReply, mcpRestartOp, mcpRestartSessionOp, restartReason, validServerName } from '../src/main/mcpsession';
import { mcpHealthUpdate } from '../src/shared/mcphealth';
import { stepsHaveCommand } from '../src/shared/mcp';
import type { McpReplyInput, RestartDeps, RestartSessionDeps } from '../src/main/mcpsession';
import { isMethodNotFound, sdkErrorText } from '../src/adapters/copilot';
import { FakeClient, FakeCopilot } from './fakes/copilot-sdk';
import { ShownError } from '../src/shared/shownerror';

const info = (id: string): AgentInfo => ({ id, name: 'Ana', cwd: '/w', permMode: 'ask', model: 'auto' }) as AgentInfo;
const routerOf = (ad: AgentAdapter | undefined) => ({ forAgent: () => ad });

// A promise that never settles lets Node exit with code 0 before the end: fail instead (review on #473).
let done = false;
process.on('exit', (code) => {
  if (code === 0 && !done) {
    console.error('[058] mcp session: FAIL (exited before the last check; a pending promise never settled)');
    process.exitCode = 1;
  }
});

async function main(): Promise<void> {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-mcp-session-'));
  try {
    // ---- agentMcpReply (FR-020, FR-005; T021's missing reply test) ----
    {
      const ad = new FakeAdapter({ capabilities: { mcpStart: 'session', mcpToggleApplies: 'live' } });
      const sid = await ad.start({ workspace: ws, quiet: true });
      const a = info(sid);
      const secret = 'hdr-value-1234567890';
      const live: McpServerStatus[] = [
        { name: 'notes', status: 'failed', error: `401 from https://user:pw@api.example.com/mcp with Authorization: Bearer ${secret} and ghp_abcdefghijklmnopqrstuvwxyz0123456789` },
        { name: 'web', status: 'connected' },
        { name: 'signed-out', status: 'needs-auth', errorClass: 'auth', error: `needs sign-in at https://x.example.com/?token=${secret}` },
        { name: 'off-one', status: 'disabled' },
        { name: 'rt-only', status: 'connected' },
      ];
      const base: McpReplyInput = {
        a, ad, live, off: new Set(['off-one']), secrets: [secret],
        cli: [{ name: 'notes', enabled: true }, { name: 'web', enabled: true }, { name: 'off-one', enabled: true }, { name: 'later', enabled: true }],
        extras: [{ name: 'local', enabled: true, trusted: false }],
        ambientDisabled: new Set(),
      };
      const r = agentMcpReply(base);
      const by = (n: string) => r.servers.find((x) => x.name === n)!;
      // FR-246 (review of #1731): main's row flag `signInHasCommand` follows the adapter's steps text; without it Claude Code would lose its terminal-steps button silently
      {
        const mk = async (steps: string) => {
          const adS = new FakeAdapter({ capabilities: { mcpStart: 'session', mcpToggleApplies: 'live', mcpSignIn: true, mcpSignInSteps: steps } });
          const sidS = await adS.start({ workspace: ws, quiet: true });
          const rS = agentMcpReply({ ...base, a: info(sidS), ad: adS, cli: [...base.cli, { name: 'signed-out', enabled: true }] });
          return rS.servers.find((x) => x.name === 'signed-out')!;
        };
        const claudeLike = await mk('If Sign in is not available, run `claude mcp login {name}` in a terminal.');
        assert.deepStrictEqual([claudeLike.signInHasCommand, /claude mcp login signed-out/.test(claudeLike.signInSteps ?? '')], [true, true], 'FR-246: a steps text with a command sets signInHasCommand (the terminal-steps button depends on it)');
        const copilotLike = await mk('Sign in is not available for this server from Agent Durbar. Switch it off for this session if you do not need it.');
        assert.strictEqual('signInHasCommand' in copilotLike, false, 'FR-246: a command-less note leaves the flag unset');
        assert.ok(!!copilotLike.signInSteps, 'FR-246: the note itself is still sent');
      }
      const json = JSON.stringify(r);
      assert.ok(!json.includes(secret), 'an extra\'s header value never reaches the window (FR-005)');
      assert.ok(json.includes('ghp_abcdefghijklmnopqrstuvwxyz0123456789'), 'a ghp_ token that is not held is shown as sent (spec 120 T560 slice 5)');
      assert.ok(json.includes('user:pw'), 'URL credentials that are not held are shown as sent');
      assert.ok(by('notes').error && by('notes').error!.includes('••••••'), 'the error stays readable with the held value hidden');
      assert.strictEqual(by('notes').canRestart, true, 'a failed server that is on can be restarted');
      assert.strictEqual(by('web').canRestart, true);
      assert.strictEqual(by('off-one').canRestart, undefined, 'a server switched off for this agent: no Restart (switch it on)');
      assert.strictEqual(by('later').canRestart, undefined, 'a server the running session never reported: no Restart');
      assert.strictEqual(by('local').canRestart, undefined, 'an untrusted extra (off): no Restart');
      assert.strictEqual(by('rt-only').origin, 'runtime');
      // FR-078: which names Agent Durbar itself switched off (at the session start, or here since) ride on the reply; the app's own `disabled` carries neither
      assert.strictEqual(by('off-one').launchedOff, undefined, 'no flag without the sets');
      const r2 = agentMcpReply({ ...base, launchedOff: new Set(['off-one', 'web']), switchedHere: new Set(['notes']) });
      const by2 = (n: string) => r2.servers.find((x) => x.name === n)!;
      assert.strictEqual(by2('off-one').launchedOff, true);
      assert.strictEqual(by2('web').launchedOff, true);
      assert.strictEqual(by2('notes').switchedHere, true);
      assert.strictEqual(by2('notes').launchedOff, undefined);
      assert.strictEqual(by2('rt-only').launchedOff, undefined, 'a server Durbar never disabled has no flag: `disabled` is the app\'s');
      assert.strictEqual(by2('rt-only').switchedHere, undefined);
      // T114: errorClass passes through only when the adapter set it; the app's display name rides on the reply
      assert.strictEqual(by('signed-out').errorClass, 'auth');
      assert.strictEqual(by('signed-out').status, 'needs-auth');
      assert.ok(!JSON.stringify(by('signed-out')).includes(secret), 'a needs-sign-in error is masked too');
      assert.ok(!('errorClass' in by('notes')) && !('errorClass' in by('web')), 'no errorClass unless the adapter said so');
      assert.strictEqual(r.app, ad.displayName, 'the reply names the agent app');
      assert.strictEqual(agentMcpReply({ ...base, ad: undefined }).app, undefined, 'no adapter: no name');
      assert.deepStrictEqual([r.live, r.start, r.toggleApplies, r.canRestartSession], [true, 'session', 'live', true]);
      // Spec 058 FR-092 (issue #603, T142): when each reported state started, whether a failure came after Running, and the transport
      assert.ok(!('since' in by('notes')) && !('afterRunning' in by('notes')) && !('transport' in by('notes')), 'no health given: no fields');
      let health = mcpHealthUpdate(undefined, [{ name: 'notes', status: 'connected' }, { name: 'web', status: 'connected' }], 1000);
      health = mcpHealthUpdate(health, [{ name: 'notes', status: 'failed' }, { name: 'web', status: 'connected' }, { name: 'signed-out', status: 'needs-auth' }], 2000);
      const r3 = agentMcpReply({ ...base, live: live.map((x) => (x.name === 'web' ? { ...x, transport: 'http' } : x)), health });
      const by3 = (n: string) => r3.servers.find((x) => x.name === n)!;
      assert.deepStrictEqual([by3('notes').since, by3('notes').afterRunning], [2000, true], 'failed after Running, at 2000');
      assert.deepStrictEqual([by3('web').since, by3('web').afterRunning], [1000, undefined], 'only a failure after Running carries the flag');
      assert.deepStrictEqual([by3('signed-out').since, by3('signed-out').afterRunning], [2000, undefined], 'first seen as needs-auth: not after running');
      assert.strictEqual(by3('web').transport, 'http');
      assert.ok(!('since' in by3('later')), 'a server with no reported state has no time');
      assert.ok(!('since' in by3('rt-only')), 'no mark for it: no time (never invented)');
      assert.ok(!('transport' in by3('notes')), 'no transport unless the adapter reported one');
      // a mark for another state than the runtime's current one is not shown (a stale mark never dates a new state)
      const stale = agentMcpReply({ ...base, health: mcpHealthUpdate(undefined, [{ name: 'notes', status: 'connected' }], 5) });
      assert.ok(!('since' in stale.servers.find((x) => x.name === 'notes')!), 'mark of another state ignored');

      const noMember = agentMcpReply({ ...base, ad: new FakeAdapter({ omit: ['restartMcpServer'] }) });
      assert.ok(noMember.servers.every((x) => !x.canRestart), 'an agent app without restartMcpServer never offers Restart (Codex, FR-032)');
      await ad.stop(sid);
      const ended = agentMcpReply(base);
      assert.ok(!ended.live && ended.servers.every((x) => !x.canRestart) && ended.canRestartSession === false, 'no running session: no Restart, no Restart session');
      const noResume = new FakeAdapter({ capabilities: { resume: false } });
      const sid2 = await noResume.start({ workspace: ws, quiet: true });
      assert.strictEqual(agentMcpReply({ ...base, a: info(sid2), ad: noResume }).canRestartSession, false, 'an app that cannot resume has no Restart session');
      assert.strictEqual(agentMcpReply({ ...base, ad: undefined }).canRestartSession, false);
    }

    // ---- mcpRestartOp (FR-021) ----
    {
      assert.ok(validServerName('a') && validServerName('x'.repeat(64)));
      assert.ok(!validServerName('') && !validServerName('x'.repeat(65)) && !validServerName(3) && !validServerName(undefined));
      const ad = new FakeAdapter();
      const sid = await ad.start({ workspace: ws, quiet: true });
      const agents = new Map([[sid, info(sid)]]);
      const logged: string[] = [];
      const off = new Set<string>(['quiet']);
      const live: McpServerStatus[] = [{ name: 'notes', status: 'failed' }, { name: 'quiet', status: 'disabled' }, { name: 'rt-off', status: 'disabled' }];
      const d: RestartDeps = { agents, router: routerOf(ad), live: () => live, off: () => off, secrets: () => ['sekret-value-42'], log: (_a, t) => logged.push(t) };
      const running = new Map<string, Promise<import('../src/shared/api').McpRestartResult>>();

      assert.deepStrictEqual(await mcpRestartOp(d, running, 'nope', 'notes'), { ok: false, error: 'Unknown agent or server.' });
      assert.strictEqual((await mcpRestartOp(d, running, sid, 'x'.repeat(65))).ok, false, 'a name over 64 characters is refused');
      assert.strictEqual((await mcpRestartOp(d, running, sid, { toString: () => 'notes' })).ok, false, 'a non-string name is refused');
      assert.match((await mcpRestartOp(d, running, sid, 'other')).error!, /not running in this session/, 'a name the session does not know is refused');
      assert.match((await mcpRestartOp(d, running, sid, 'quiet')).error!, /Switch it on first/);
      assert.match((await mcpRestartOp(d, running, sid, 'rt-off')).error!, /Switch it on first/, 'a server the runtime reports disabled is not started by a Restart');
      assert.strictEqual(ad.restartCalls.length, 0, 'nothing reached the adapter so far');

      assert.deepStrictEqual(await mcpRestartOp(d, running, sid, 'notes'), { ok: true });
      assert.deepStrictEqual(ad.restartCalls, [{ sessionId: sid, name: 'notes' }], 'exactly one per-server restart for the named server (SC-003)');
      assert.deepStrictEqual(logged, ['MCP server notes restarted'], 'one activity row, no error text');

      // one at a time per server (spec 058 FR-209: a promise map): a second caller while the first runs awaits the same restart
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      const slow = new FakeAdapter();
      const sid3 = await slow.start({ workspace: ws, quiet: true });
      slow.restartMcpServer = async (s, n) => { slow.restartCalls.push({ sessionId: s, name: n }); await gate; };
      const d3: RestartDeps = { ...d, agents: new Map([[sid3, info(sid3)]]), router: routerOf(slow) };
      // the second call is not awaited before release(): without the lock it would wait on the gate too, so it must not hang the test
      const first = mcpRestartOp(d3, running, sid3, 'notes');
      const second = mcpRestartOp(d3, running, sid3, 'notes');
      assert.strictEqual(slow.restartCalls.length, 1, 'the second press never reached the adapter while the first runs');
      release();
      const [r1, r2] = await Promise.all([first, second]);
      assert.deepStrictEqual(r1, { ok: true });
      assert.strictEqual(r2, r1, 'the second caller gets the same result as the first (no second restart, no "already restarting")');
      assert.strictEqual(slow.restartCalls.length, 1, 'exactly one restart ran');
      // FR-207: the automatic form passes `auto` to the adapter and writes no "restarted" row (the refresher writes its own)
      const rowsBefore = logged.length;
      assert.deepStrictEqual(await mcpRestartOp(d, running, sid, 'notes', { auto: true }), { ok: true });
      assert.deepStrictEqual(ad.restartCalls[ad.restartCalls.length - 1], { sessionId: sid, name: 'notes', auto: true }, 'the automatic form reaches the adapter as auto');
      assert.strictEqual(logged.length, rowsBefore, 'no "MCP server notes restarted" row for an automatic reconnect');
      assert.strictEqual(running.size, 0, 'the lock is released');
      assert.deepStrictEqual(await mcpRestartOp(d3, running, sid3, 'notes'), { ok: true }, 'after it, the server can be restarted again');

      // the adapter's error is masked and short
      const rows = logged.length;
      ad.failRestart = 'spawn failed: env TOKEN=sekret-value-42 not accepted';
      const bad = await mcpRestartOp(d, running, sid, 'notes');
      assert.strictEqual(bad.ok, false);
      assert.ok(!bad.error!.includes('sekret-value-42') && bad.error!.includes('••••••'), `masked: ${bad.error}`);
      assert.strictEqual(logged.length, rows, 'a failed restart writes no activity row');

      // an app without restartMcpServer (Codex) and a session that is not running
      const codexLike = new FakeAdapter({ displayName: 'Codex', capabilities: { mcpRestart: false } });
      const sid4 = await codexLike.start({ workspace: ws, quiet: true });
      const r4 = await mcpRestartOp({ ...d, agents: new Map([[sid4, info(sid4)]]), router: routerOf(codexLike) }, running, sid4, 'notes');
      assert.match(r4.error!, /^Codex cannot restart one MCP server\. Use Restart session with these servers\.$/);
      await ad.stop(sid);
      assert.match((await mcpRestartOp(d, running, sid, 'notes')).error!, /not running/, 'an ended session: refused, nothing started');
      assert.ok(!ad.isLive(sid), 'no session was started');
    }

    // ---- mcpRestartSessionOp (FR-022, FR-027, SC-004) ----
    {
      const ad = new FakeAdapter();
      const sid = await ad.start({ workspace: ws, quiet: true });
      const a = info(sid);
      const agents = new Map([[sid, a]]);
      const calls: string[] = [];
      let busy = false;
      let resumeError: Error | undefined;
      const logged: string[] = [];
      const d: RestartSessionDeps = {
        agents,
        router: routerOf(ad),
        busy: () => busy,
        endSession: async (id) => { calls.push(`end ${id}`); await ad.stop(id); },
        resume: async (x) => {
          calls.push(`resume ${x.id}`);
          if (resumeError) throw resumeError;
          await ad.start({ workspace: ws, sessionId: x.id, mcpServers: { fresh: { type: 'stdio', command: 'node', args: [] } as never } });
        },
        secrets: () => ['sekret-value-42'],
        log: (_a, t) => logged.push(t),
      };
      const running = new Set<string>();
      const sends = () => calls.filter((c) => c.startsWith('send')).length;
      const realSend = ad.send.bind(ad);
      ad.send = async (id, m) => { calls.push('send'); return realSend(id, m); };

      busy = true;
      assert.deepStrictEqual(await mcpRestartSessionOp(d, running, sid, false), { ok: false, needsConfirm: true }, 'busy without confirmation: ask first');
      assert.deepStrictEqual(calls, [], 'and nothing changed');
      assert.deepStrictEqual(await mcpRestartSessionOp(d, running, sid, 'yes'), { ok: false, needsConfirm: true }, 'only `true` confirms');
      assert.deepStrictEqual(await mcpRestartSessionOp(d, running, sid, true), { ok: true });
      assert.deepStrictEqual(calls, [`end ${sid}`, `resume ${sid}`], 'End session first, then the same id through the resume path');
      assert.ok(ad.isLive(sid), 'the same session id is live again');
      assert.strictEqual(sends(), 0, 'no prompt was sent (a resume spends no AI credits)');
      assert.deepStrictEqual(logged, ['Session restarted with the current MCP servers']);

      busy = false;
      calls.length = 0;
      assert.deepStrictEqual(await mcpRestartSessionOp(d, running, sid, false), { ok: true }, 'idle: no question');
      assert.deepStrictEqual(calls, [`end ${sid}`, `resume ${sid}`]);

      // a failed resume leaves the agent ended; the error is masked; a sign-in failure is marked
      calls.length = 0;
      resumeError = new ShownError('Failed to authenticate. API Error: 401 OAuth access token is invalid.');
      const auth = await mcpRestartSessionOp(d, running, sid, false);
      assert.deepStrictEqual([auth.ok, auth.ended, auth.errorKind], [false, true, 'auth'], `sign-in failure (FR-027): ${JSON.stringify(auth)}`);
      assert.ok(!ad.isLive(sid), 'the agent stays ended, as after End session');
      assert.match((await mcpRestartSessionOp(d, running, sid, false)).error!, /not running/, 'an ended session is not restarted (a message resumes it)');
      await ad.start({ workspace: ws, sessionId: sid, quiet: true });
      resumeError = new ShownError('spawn failed with TOKEN=sekret-value-42');
      const other = await mcpRestartSessionOp(d, running, sid, false);
      assert.deepStrictEqual([other.ok, other.ended, other.errorKind], [false, true, undefined], 'another error is not a sign-in error');
      assert.ok(other.error!.includes('••••••') && !other.error!.includes('sekret-value-42'), 'masked');
      resumeError = undefined;

      // refusals
      assert.deepStrictEqual(await mcpRestartSessionOp(d, running, 'nope', true), { ok: false, error: 'Unknown agent.' });
      const noResume = new FakeAdapter({ displayName: 'Basic', capabilities: { resume: false } });
      const sid2 = await noResume.start({ workspace: ws, quiet: true });
      const nr = await mcpRestartSessionOp({ ...d, agents: new Map([[sid2, info(sid2)]]), router: routerOf(noResume) }, running, sid2, true);
      assert.match(nr.error!, /^Basic cannot resume a session/);
      assert.ok(noResume.isLive(sid2), 'refused: nothing ended');

      // one at a time
      await ad.start({ workspace: ws, sessionId: sid, quiet: true });
      let release!: () => void;
      const gate = new Promise<void>((r) => (release = r));
      let ends = 0;
      const slow: RestartSessionDeps = { ...d, endSession: async (id) => { ends++; await gate; await ad.stop(id); } };
      calls.length = 0;
      // not awaited before release(): without the lock the second call would end the session again and wait on the gate
      const first = mcpRestartSessionOp(slow, running, sid, false);
      const second = mcpRestartSessionOp(slow, running, sid, false);
      assert.strictEqual(ends, 1, 'the second press never started a second End session');
      release();
      const [s1, s2] = await Promise.all([first, second]);
      assert.deepStrictEqual(s1, { ok: true });
      assert.strictEqual(s2.ok, false, 'a second Restart session while one runs is refused');
      assert.match(s2.error!, /already restarting/);
      assert.strictEqual(ends, 1, 'exactly one End session ran');
      assert.deepStrictEqual(calls, [`resume ${sid}`], 'and exactly one resume');
      assert.strictEqual(running.size, 0, 'the lock is released');
    }

    // ---- spec 087 FR-022 (T068, issue #806): `reason` changes words only; one channel; the renderer flow always asks for 'sandbox' ----
    {
      const ad = new FakeAdapter();
      const sid = await ad.start({ workspace: ws, quiet: true });
      const agents = new Map([[sid, info(sid)]]);
      const run = async (reason: unknown, busyNow = false, confirmed: unknown = false) => {
        const calls: string[] = [];
        const logged: string[] = [];
        const d: RestartSessionDeps = {
          agents, router: routerOf(ad), busy: () => busyNow,
          endSession: async (id) => { calls.push(`end ${id}`); await ad.stop(id); },
          resume: async (x) => { calls.push(`resume ${x.id} ${x.permMode}`); await ad.start({ workspace: ws, sessionId: x.id, quiet: true }); },
          secrets: () => [], log: (_a, t) => logged.push(t),
        };
        const r = await mcpRestartSessionOp(d, new Set(), sid, confirmed, reason);
        return { r, calls, logged };
      };
      const MCP_LOG = ['Session restarted with the current MCP servers'];
      const base = await run(undefined);
      assert.deepStrictEqual(base, { r: { ok: true }, calls: [`end ${sid}`, `resume ${sid} ask`], logged: MCP_LOG }, 'reason absent: today\'s behaviour');
      for (const bad of ['mcp', 'Sandbox', 'sandbox ', 'other', 1, null, {}, ['sandbox'], true]) {
        const x = await run(bad);
        assert.deepStrictEqual(x, base, `reason ${JSON.stringify(bad)} counts as 'mcp'`);
      }
      const sbx = await run('sandbox');
      assert.deepStrictEqual([sbx.r, sbx.calls], [base.r, base.calls], "'sandbox': the same calls and result (words only)");
      assert.deepStrictEqual(sbx.logged, ['Session restarted without the OS sandbox'], "'sandbox': its own log line");
      assert.deepStrictEqual((await run('sandbox', true)).r, { ok: false, needsConfirm: true }, "'sandbox' while busy: still needs the confirmation");
      assert.deepStrictEqual((await run('sandbox', true, true)).calls, base.calls, 'confirmed: the same end and resume');
      assert.strictEqual(restartReason('sandbox'), 'sandbox');
      for (const bad of [undefined, 'SANDBOX', 'mcp', 0, {}]) assert.strictEqual(restartReason(bad), 'mcp');
      const noResume = new FakeAdapter({ displayName: 'Basic', capabilities: { resume: false } });
      const sid2 = await noResume.start({ workspace: ws, quiet: true });
      const nrd: RestartSessionDeps = { agents: new Map([[sid2, info(sid2)]]), router: routerOf(noResume), busy: () => false, endSession: async () => undefined, resume: async () => undefined, secrets: () => [] };
      assert.deepStrictEqual(await mcpRestartSessionOp(nrd, new Set(), sid2, true, 'sandbox'), { ok: false, error: 'Basic cannot resume a session, so it cannot be restarted without the OS sandbox.' });
      assert.deepStrictEqual(await mcpRestartSessionOp(nrd, new Set(), sid2, true, 'evil'), { ok: false, error: 'Basic cannot resume a session, so it cannot be restarted with the current servers.' });
      await ad.stop(sid);

      // one channel: main registers agents:mcpRestartSession once and no other restart channel; the preload passes `reason` on it
      const ROOT = path.join(__dirname, '..', '..');
      const src = (f: string) => fs.readFileSync(path.join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'); // Windows checks out CRLF (agent notes, "Static source checks and CRLF")
      const ipcAll = fs.readdirSync(path.join(ROOT, 'src/main/ipc')).filter((f) => f.endsWith('.ts')).map((f) => src('src/main/ipc/' + f)).join('\n') + src('src/main/main.ts');
      const handles = [...ipcAll.matchAll(/ipcHandle\('([^']+)'/g)].map((m) => m[1]);
      assert.strictEqual(handles.filter((c) => c === 'agents:mcpRestartSession').length, 1, 'one registered restart-session channel');
      assert.deepStrictEqual(handles.filter((c) => /sandbox/i.test(c) && /restart|resume|relaunch/i.test(c)), [], 'no second channel for the sandbox restart');
      const pre = src('src/preload/preload.ts');
      assert.ok(pre.includes("agentMcpRestartSession: (id, confirmed, reason) => ipcRenderer.invoke('agents:mcpRestartSession', id, confirmed, reason),"), 'the preload passes reason on the same channel');
      assert.strictEqual((pre.match(/'agents:mcpRestartSession'/g) ?? []).length, 1);
      assert.ok(/ipcHandle\('agents:mcpRestartSession', \(_e, id: unknown, confirmed: unknown, reason: unknown\) =>[\s\S]{0,400}?\}, restartingSessions, id, confirmed, reason\)\);/.test(src('src/main/ipc/agents.ts')), 'main hands reason to the op');
      // the renderer calls the channel only from mcpRestartSessionFlow; the sandbox action goes through that flow and starts nothing itself
      const scr = src('src/renderer/screens.js'), app = src('src/renderer/app.js');
      const flowAt = scr.indexOf('async function mcpRestartSessionFlow('), flowEnd = scr.indexOf('\n  }\n', flowAt);
      const calls = [...scr.matchAll(/agentMcpRestartSession\(/g)].map((m) => m.index!);
      assert.ok(calls.length >= 1 && calls.every((i) => i > flowAt && i < flowEnd), 'screens.js calls agentMcpRestartSession only inside mcpRestartSessionFlow');
      assert.ok(!/agentMcpRestartSession\(/.test(app), 'app.js never calls the channel itself');
      const rw = app.slice(app.indexOf('async function restartWithoutSandbox('), app.indexOf('\n}\n', app.indexOf('async function restartWithoutSandbox(')));
      assert.ok(rw.length > 50 && /window\.DurbarScreens\.restartSession\(a,capsFor\(a\)\.mcpStart,\{reason:'sandbox'/.test(rw), 'the action is the existing flow with reason sandbox');
      assert.ok(!/bridge\.|\.start\(|ensureLive|wake|resumeSession|approvePending|\.send\(/.test(rw), 'and no second path: no bridge call, start, resume, send or approval of its own');

      // the renderer flow itself (screens.js in a bare page stand-in): always asks for 'sandbox', the words, the third argument
      const vm = await import('vm');
      const win: Record<string, unknown> = { DurbarStats: {} };
      const box = vm.createContext({ window: win, self: win, document: { getElementById: () => null }, navigator: {}, console, setTimeout, clearTimeout, Promise });
      vm.runInContext(src('src/renderer/sandboxtext.js'), box);
      vm.runInContext(src('src/renderer/screens.js'), box);
      const asks: Array<{ title: string; body: string; lines: string[]; buttons: Array<{ label: string }> }> = [];
      let answer: unknown = 'ok';
      win.DurbarDialog = () => async (o: { title: string; body: string; lines: string[]; buttons: Array<{ label: string }> }) => { asks.push(JSON.parse(JSON.stringify(o))); return answer; }; // a plain copy (the page stand-in is another realm)
      const bridgeCalls: unknown[][] = [];
      let reply: unknown = { ok: true };
      const toasts: string[] = [];
      const signIns: string[] = [];
      const S = win.DurbarScreens as { init(c: unknown): void; restartSession(a: unknown, start: unknown, h: unknown): Promise<unknown> };
      S.init({ bridge: { agentMcpRestartSession: async (...args: unknown[]) => { bridgeCalls.push(args); return reply; } }, esc: (t: string) => String(t), toast: (t: string) => { toasts.push(t); return { classList: { add: () => undefined } }; }, signInAgain: (_a: unknown, d: string) => signIns.push(d) });
      const h = (reason?: string) => ({ reason, returnFocus: () => null, busy: async () => undefined, onAuth: () => undefined });
      const agent = (o: Record<string, unknown> = {}) => ({ id: 'a1', name: 'Mia', state: 'idle', grants: [], remote: false, pend: new Map(), ...o });
      const reset = () => { asks.length = 0; bridgeCalls.length = 0; toasts.length = 0; signIns.length = 0; answer = 'ok'; reply = { ok: true }; };
      // AC1: Cancel changes nothing and calls nothing (an idle agent with no grants is still asked)
      answer = null;
      assert.strictEqual(await S.restartSession(agent(), 'next-message', h('sandbox')), null);
      assert.strictEqual(asks.length, 1, "'sandbox' always asks, even idle with no grants");
      assert.deepStrictEqual([bridgeCalls, toasts], [[], []], 'Cancel: no call, no toast');
      reset();
      await S.restartSession(agent(), 'next-message', h('sandbox'));
      assert.strictEqual(asks[0].title, 'Restart Mia without the OS sandbox?');
      assert.strictEqual(asks[0].body, 'The conversation continues in a new session in Allow all. Shell commands will no longer be limited to this folder and can reach the network. Nothing is re-sent; send your next message when it is ready.');
      assert.deepStrictEqual(asks[0].lines, ['The conversation is kept and resuming spends no AI credits.', '"Approve for this session" grants are cleared.', 'Its MCP servers start again with your next message.']);
      assert.deepStrictEqual(asks[0].buttons.map((b) => b.label), ['Cancel', 'Restart without the sandbox']);
      assert.deepStrictEqual(bridgeCalls, [['a1', true, 'sandbox']], 'confirmed, with reason sandbox as the third argument');
      assert.deepStrictEqual(toasts, ['Mia: session restarted without the OS sandbox. Its servers start with your next message.']);
      assert.ok(!/MCP/.test(asks[0].title + asks[0].body + asks[0].buttons.map((b) => b.label).join(' ') + toasts.join(' ')), 'no MCP wording in the title, body, buttons or toast');
      reset();
      await S.restartSession(agent({ state: 'working', grants: [{}], remote: true, pend: new Map([['r1', {}], ['r2', {}]]) }), 'session', h('sandbox'));
      assert.deepStrictEqual(asks[0].lines, ['The conversation is kept and resuming spends no AI credits.', 'The running turn stops.', '"Approve for this session" grants are cleared.', 'Remote control turns off.', '2 requests waiting will be denied.'], 'busy, remote control, two waiting requests; no next-message line for an app whose servers start with the session');
      reset();
      await S.restartSession(agent({ pend: new Map([['r1', {}]]) }), 'next-message', h('sandbox'));
      assert.ok(asks[0].lines.includes('1 request waiting will be denied.'));
      reset();
      reply = { ok: false, ended: true, error: 'boom' };
      await S.restartSession(agent(), 'session', h('sandbox'));
      assert.deepStrictEqual(toasts, ['Could not restart without the OS sandbox: boom The session has ended; send a message to resume it.'], 'the failure toast');
      reset();
      reply = { ok: false, ended: true, errorKind: 'auth', error: 'sign in again' };
      await S.restartSession(agent(), 'session', h('sandbox'));
      assert.deepStrictEqual([signIns, toasts], [['sign in again'], []], 'a sign-in failure: the sign-in card, not a toast (FR-027)');
      // AC4: reason absent behaves exactly as today: idle with nothing to lose is not asked, two arguments, the MCP words
      for (const r of [undefined, 'mcp', 'evil']) {
        reset();
        await S.restartSession(agent(), 'next-message', h(r));
        assert.deepStrictEqual([asks.length, bridgeCalls], [0, [['a1', false]]], `reason ${String(r)}: today's call`);
        assert.deepStrictEqual(toasts, ['Mia: session restarted with the current MCP servers. Its servers start with your next message.']);
      }
      // FR-022a: Restart session with these servers on an idle Allow all session with a kept floor (no grants, no remote) still asks and says the floor goes
      const KEPT = { state: 'on', mechanism: 'bubblewrap', untilNewSession: true, covers: ['shell', 'mcp'], verified: false };
      const LIFT = 'The OS sandbox kept from an earlier mode is lifted (Allow all).';
      for (const r of [undefined, 'mcp']) {
        reset();
        answer = null;
        assert.strictEqual(await S.restartSession(agent({ info: { permMode: 'allow', sandbox: KEPT } }), 'session', h(r)), null, `reason ${String(r)} + kept floor: asked, Cancel`);
        assert.strictEqual(asks.length, 1, `reason ${String(r)} + kept floor + idle: it asks`);
        assert.ok(asks[0].lines.includes(LIFT), 'and says the floor is lifted: ' + JSON.stringify(asks[0].lines));
        assert.deepStrictEqual(bridgeCalls, [], 'Cancel: nothing called');
      }
      reset();
      await S.restartSession(agent({ info: { permMode: 'allow', sandbox: KEPT } }), 'session', h());
      assert.deepStrictEqual(bridgeCalls, [['a1', true]], 'confirmed: the same MCP call, confirmed');
      for (const info of [{ permMode: 'ask', sandbox: KEPT }, { permMode: 'allow', sandbox: { ...KEPT, managed: true } }, { permMode: 'allow' }]) {
        reset();
        await S.restartSession(agent({ info }), 'session', h());
        assert.strictEqual(asks.length, 0, `no kept floor to lift (${JSON.stringify(info)}): not asked, as before`);
      }
      reset();
      await S.restartSession(agent({ info: { permMode: 'allow', sandbox: KEPT } }), 'session', h('sandbox'));
      assert.ok(!asks[0].lines.includes(LIFT), 'the sandbox dialog says it in its body, not as this line');
      reset();
      await S.restartSession(agent({ remote: true }), 'session', h());
      assert.strictEqual(asks[0].title, "Restart Mia's session?");
      assert.deepStrictEqual(asks[0].lines, ['The conversation is kept and resuming spends no AI credits.', '"Approve for this session" grants are cleared.', 'Remote control turns off.'], "today's lines");
      assert.deepStrictEqual(bridgeCalls, [['a1', true]]);
    }

    // ---- endSessionOp: End session and Restart session's first step (FR-022, FR-023 "Remote control turns off") ----
    {
      const ad = new FakeAdapter();
      const sid = await ad.start({ workspace: ws, quiet: true });
      const order: string[] = [];
      const realStop = ad.stop.bind(ad);
      ad.stop = async (id) => { order.push(`stop ${id}`); return realStop(id); };
      await endSessionOp({ release: async (id) => { order.push(`release ${id}`); }, router: routerOf(ad) }, sid);
      assert.deepStrictEqual(order, [`release ${sid}`, `stop ${sid}`], 'remote control off first, then the session ends');
      assert.ok(!ad.isLive(sid), 'the session ended');
      order.length = 0;
      await endSessionOp({ release: async () => { order.push('release'); }, router: routerOf(undefined) }, 'gone');
      assert.deepStrictEqual(order, ['release'], 'no adapter: remote control still released, nothing else');
    }

    // ---- Copilot adapter on the fake SDK (FR-012, SC-003) ----
    {
      const client = new FakeClient();
      const ad = new FakeCopilot(client);
      // real 2026-10-21 (T060): the Copilot runtime starts the session's servers with the first message, not at create or resume
      assert.deepStrictEqual([ad.capabilities.mcpRestart, ad.capabilities.mcpStart, ad.capabilities.mcpToggleApplies], [true, 'next-message', 'live']);
      const sid = await ad.start({ workspace: ws, quiet: true });
      const s = client.last;
      const mcpCalls = () => s.calls.filter((c) => c.name.startsWith('mcp.')).map((c) => [c.name, ...c.args]);
      await ad.restartMcpServer(sid, 'notes');
      assert.deepStrictEqual(mcpCalls(), [['mcp.restartServer', { serverName: 'notes' }]], 'one restartServer for that name only, no config (it keeps its own)');
      // an older runtime: SDK 1.0.22 always has the generated method, the runtime answers JSON-RPC MethodNotFound; then that one
      // server off, then on (Q3)
      const mcpRpc = s.rpc.mcp as Record<string, unknown>;
      const realRestart = mcpRpc.restartServer;
      const rejectWith = (e: Error) => { mcpRpc.restartServer = async (x: unknown) => { s.calls.push({ name: 'mcp.restartServer', args: [x] }); throw e; }; };
      rejectWith(Object.assign(new ShownError('Unhandled method session.mcp.restartServer'), { code: -32601 }));
      s.calls.length = 0;
      await ad.restartMcpServer(sid, 'notes');
      assert.deepStrictEqual(mcpCalls(), [['mcp.restartServer', { serverName: 'notes' }], ['mcp.disable', { serverName: 'notes' }], ['mcp.enable', { serverName: 'notes' }]], 'MethodNotFound: disable then enable, that server only');
      rejectWith(new ShownError('Unhandled method session.mcp.restartServer')); // the text alone, as the SDK's own connect check reads it
      s.calls.length = 0;
      await ad.restartMcpServer(sid, 'notes');
      assert.deepStrictEqual(mcpCalls().map((c) => c[0]), ['mcp.restartServer', 'mcp.disable', 'mcp.enable'], '"Unhandled method" text: fallback');
      // any other failure is the restart's own: it is reported, the server is not switched off and on behind the user's back
      rejectWith(new ShownError('MCP server notes failed to start: spawn ENOENT'));
      s.calls.length = 0;
      await assert.rejects(ad.restartMcpServer(sid, 'notes'), /spawn ENOENT/);
      assert.deepStrictEqual(mcpCalls().map((c) => c[0]), ['mcp.restartServer'], 'another error: no fallback');
      // real 2026-10-21 (T060, runtime 1.0.22): the SDK's own prefix is dropped, the runtime's reason is kept (and not a fallback)
      rejectWith(Object.assign(new ShownError('Request session.mcp.restartServer failed with message: failed to spawn MCP server process: No such file or directory (os error 2)'), { code: -32603 }));
      s.calls.length = 0;
      await assert.rejects(ad.restartMcpServer(sid, 'notes'), (e: Error) => e.message === 'failed to spawn MCP server process: No such file or directory (os error 2)');
      assert.deepStrictEqual(mcpCalls().map((c) => c[0]), ['mcp.restartServer'], 'a -32603 spawn failure: no fallback');
      assert.strictEqual(sdkErrorText(new ShownError('plain reason')), 'plain reason');
      assert.ok(!isMethodNotFound(new ShownError('timeout')) && !isMethodNotFound(undefined) && isMethodNotFound({ code: -32601 }));
      // a runtime object without the method at all (an SDK older than 1.0.22's generated client)
      delete mcpRpc.restartServer;
      s.calls.length = 0;
      await ad.restartMcpServer(sid, 'notes');
      assert.deepStrictEqual(mcpCalls(), [['mcp.disable', { serverName: 'notes' }], ['mcp.enable', { serverName: 'notes' }]], 'no method: disable then enable, that server only');
      mcpRpc.restartServer = realRestart;
      assert.ok(!s.calls.some((c) => c.name === 'mcp.stopServer' || c.name === 'mcp.reload'), 'never stopServer (Q2) or reload (all servers)');
      await assert.rejects(ad.restartMcpServer('no-such-session', 'notes'), /not running/, 'not live: rejects, nothing started');
      assert.strictEqual(client.created.length, 1, 'no session was started by a restart');
      await ad.stop(sid);
    }
    // ---- FR-246: the simulator's steps texts agree with the shared `stepsHaveCommand` (sim.ts has no imports and mirrors it with includes('`')) ----
    {
      const simSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'sim.ts'), 'utf8');
      const grab = (app: string): ((n: string) => string) => {
        const m = new RegExp(app + ': \\{ steps: \\((n)?\\) => (.+?), note:').exec(simSrc);
        assert.ok(m, 'sim.ts SIM_SIGN_IN has a ' + app + ' steps text');
        return new Function('n', 'return ' + m![2]) as (n: string) => string;
      };
      assert.deepStrictEqual([stepsHaveCommand(grab('copilot')('x')), stepsHaveCommand(grab('claude')('x'))], [false, true], 'FR-246: the sim texts give the same answer as stepsHaveCommand (Copilot none, Claude one)');
      assert.ok(simSrc.includes("signInHasCommand: true") && /steps\.includes\('`'\)/.test(simSrc), 'FR-246: the sim sets the flag from the same backtick test');
    }
    // ---- Copilot startMcpSignIn on the fake SDK (FR-064, SC-012, T098) ----
    {
      const client = new FakeClient();
      const ad = new FakeCopilot(client);
      assert.deepStrictEqual([ad.capabilities.mcpSignIn, typeof ad.startMcpSignIn, typeof (ad as { cancelMcpSignIn?: unknown }).cancelMcpSignIn], [true, 'function', 'undefined'], 'Copilot: Sign in yes, a cancel call no (its cancelLogin is for owned logins only)');
      {
        const steps = ad.capabilities.mcpSignInSteps ?? '';
        assert.ok(steps.length > 0 && !/`|\/mcp auth|copilot login|run copilot/i.test(steps), 'FR-246: the Copilot row has no CLI command (a CLI sign-in did not carry over): ' + steps);
        assert.strictEqual(steps, "Sign in is not available for this server from Agent Durbar. Switch it off for this session if you do not need it.", 'FR-246: the owner-chosen note (2026-11-14), no CLI mention');
      }
      const sid = await ad.start({ workspace: ws, quiet: true });
      const s = client.last;
      const oauth = () => s.calls.filter((c) => c.name.startsWith('mcp.oauth.')).map((c) => [c.name, ...c.args]);
      // the browser path: exactly one runtime call, with exactly the allowed fields (SC-012)
      assert.deepStrictEqual(await ad.startMcpSignIn(sid, 'agent365-teams'), { kind: 'browser', url: 'https://auth.example.test/authorize?state=abc' });
      assert.deepStrictEqual(oauth(), [['mcp.oauth.login', { serverName: 'agent365-teams', clientName: 'Agent Durbar', callbackSuccessMessage: 'You can close this tab and go back to Agent Durbar.' }]], 'one login call: serverName, clientName, callbackSuccessMessage and nothing else');
      for (const f of ['clientId', 'clientSecret', 'redirectUri', 'grantType', 'forceReauth', 'loginId', 'publicClient', 'expectedInstallationId']) assert.ok(!(f in (s.calls.find((c) => c.name === 'mcp.oauth.login')!.args[0] as object)), `${f} is never sent`);
      // no token path: nothing but `login` is ever called; the session config has no auth-request handler
      assert.ok(oauth().every((c) => c[0] === 'mcp.oauth.login'), 'never handlePendingRequest, complete, prepareLogin, cancelLogin');
      assert.ok(!('onMcpAuthRequest' in client.created[0]), 'no onMcpAuthRequest in the session config (Durbar never sees a token)');
      // Sign in -> Cancel (no runtime call) -> Sign in again: the runtime is asked again, with the same three fields and no forceReauth
      s.calls.length = 0;
      await ad.startMcpSignIn(sid, 'agent365-teams');
      await ad.startMcpSignIn(sid, 'agent365-teams');
      assert.deepStrictEqual(oauth().map((c) => c[0]), ['mcp.oauth.login', 'mcp.oauth.login'], 'each Sign in calls login again');
      assert.ok(oauth().every((c) => !('forceReauth' in (c[1] as object))), 'no forceReauth (what the runtime does with the first listener is T105)');
      // no URL = cached tokens were valid, the server is already connected
      s.loginAnswer = {};
      assert.deepStrictEqual(await ad.startMcpSignIn(sid, 'agent365-teams'), { kind: 'connected' }, 'no authorizationUrl: connected');
      s.loginAnswer = { authorizationUrl: '' };
      assert.deepStrictEqual(await ad.startMcpSignIn(sid, 'x'), { kind: 'connected' }, 'an empty address is the same');
      s.loginAnswer = { authorizationUrl: 42 };
      await assert.rejects(ad.startMcpSignIn(sid, 'x'), /cannot read/, 'a non-string address is refused');
      // the runtime refuses: its reason, without the SDK prefix
      s.loginFail = new ShownError('Request session.mcp.oauth.login failed with message: server x does not use OAuth');
      await assert.rejects(ad.startMcpSignIn(sid, 'x'), (e: Error) => e.message === 'server x does not use OAuth');
      // an older runtime: MethodNotFound, or no `oauth` object at all (no-method mode): a plain message, so main shows the terminal steps
      s.loginFail = Object.assign(new ShownError('Unhandled method session.mcp.oauth.login'), { code: -32601 });
      await assert.rejects(ad.startMcpSignIn(sid, 'x'), /cannot start a sign-in/);
      s.loginFail = undefined;
      delete (s.rpc.mcp as Record<string, unknown>).oauth;
      s.calls.length = 0;
      await assert.rejects(ad.startMcpSignIn(sid, 'x'), /cannot start a sign-in/);
      assert.strictEqual(s.calls.length, 0, 'no method: nothing was called');
      await assert.rejects(ad.startMcpSignIn('no-such-session', 'x'), /not running/, 'not live: rejects, nothing started');
      // refreshMcpStatus (the poll while a sign-in page is open): `rpc.mcp.list`, fed to the mapper as the runtime's own server list
      const seen: unknown[] = [];
      ad.onEvent((e) => { if (e.type === 'mcp') seen.push(e.servers); });
      s.calls.length = 0;
      s.listAnswer = [{ name: 'agent365-teams', status: 'connected' }, { name: 'figma', status: 'needs-auth' }];
      assert.strictEqual(typeof ad.refreshMcpStatus, 'function');
      s.running = false;
      await ad.refreshMcpStatus(sid, 'agent365-teams');
      assert.deepStrictEqual(s.calls.map((c) => c.name), ['mcp.isServerRunning'], 'a server with no client yet: one cheap check, no list (it could start servers)');
      assert.strictEqual(seen.length, 0);
      s.running = true;
      s.calls.length = 0;
      await ad.refreshMcpStatus(sid, 'agent365-teams');
      assert.deepStrictEqual(s.calls.map((c) => c.name), ['mcp.isServerRunning', 'mcp.list'], 'running: then one list call, and nothing that starts or signs in');
      assert.deepStrictEqual((seen[0] as Array<{ name: string; status: string }>).map((x) => [x.name, x.status]), [['agent365-teams', 'connected'], ['figma', 'needs-auth']], 'the usual mcp event follows');
      // review on #598 (issue #364's case): the runtime says `connected` while the tool calls fail with the OAuth challenge. A re-read that
      // still says connected is not "signed in": the row stays needs-auth, the sign-in entry is kept, and only a status event clears it.
      {
        const challenge = 'MCP tool catalog changed before tool "x" could be invoked: Failed to verify cached MCP tools: MCP OAuth challenge required (HTTP 401)';
        s.handler!({ type: 'session.mcp_servers_loaded', data: { servers: [{ name: 'teams', status: 'connected' }] } });
        s.handler!({ type: 'tool.execution_start', data: { toolCallId: 't1', toolName: 'teams-x', mcpServerName: 'teams', mcpToolName: 'x', arguments: {} } });
        s.handler!({ type: 'tool.execution_complete', data: { toolCallId: 't1', success: false, error: { message: challenge } } });
        const lastList = (): Array<{ name: string; status: string }> => seen[seen.length - 1] as Array<{ name: string; status: string }>;
        assert.strictEqual(lastList()[0].status, 'needs-auth');
        const { McpSignInStore } = await import('../src/main/mcpsignin');
        const store = new McpSignInStore(() => 0, async () => undefined);
        store.begin(sid, 'teams', 'https://auth.example.com/a', 'auth.example.com');
        s.listAnswer = [{ name: 'teams', status: 'connected' }];
        for (let i = 0; i < 3; i++) {
          await ad.refreshMcpStatus(sid, 'teams');
          store.onServers(sid, lastList() as never);
        }
        assert.strictEqual(lastList()[0].status, 'needs-auth', 'three polls that say connected leave needs-auth');
        assert.ok(store.has(sid, 'teams'), 'the sign-in entry is kept (no "Signed in")');
        s.handler!({ type: 'session.mcp_server_status_changed', data: { serverName: 'teams', status: 'connected' } });
        store.onServers(sid, lastList() as never);
        assert.ok(lastList()[0].status === 'connected' && !store.has(sid, 'teams'), 'the runtime\'s own status clears it and the entry');
      }
      delete (s.rpc.mcp as Record<string, unknown>).list;
      await ad.refreshMcpStatus(sid); // a runtime without the call: nothing happens
      await ad.refreshMcpStatus('no-such-session');

      await ad.stop(sid);
    }
    done = true;
    console.log('[058] mcp session: PASS');
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
