/** Spec 058 FR-001 / FR-006 (T113): the word, icon and hint of an MCP server's state. `npm run test:mcpwords`. No credits spent. */
import * as assert from 'assert';
import './mcpshown-base';
import { assertCutFirst } from './hang-backstop';
import * as path from 'path';
import * as fs from 'fs';
import { shownError } from '../src/main/mcpshown';
const maskMcpError = (t: string, v: readonly string[] = []): string | undefined => shownError(t, v);

interface Words {
  signInPressNote: (name: unknown, row: unknown, err?: unknown, live?: boolean) => string;
  stateOf: (s: unknown, ctx?: { off?: boolean; defaultOn?: boolean; origin?: string; app?: string; launchedOff?: boolean; switchedHere?: boolean }) => { word: string; icon: string; cls: string };
  offBy: (ctx?: { off?: boolean; defaultOn?: boolean; launchedOff?: boolean; switchedHere?: boolean }) => string;
  iconSvg: (n: string) => string;
  hintFor: (o: { by?: string; status?: string; errorClass?: string; error?: string; app?: string }) => string;
  plain: (t: unknown, n: number) => string;
  ICON_NAMES: string[];
  aggregate: (sessions: unknown[], configured?: unknown) => Agg;
  RANK: string[];
  reasonOf: (x: unknown) => { key: string; word: string } | null;
  whenText: (since: unknown, now?: number) => string;
  diagnostics: (o: unknown) => string;
  fixFor: (key: unknown, ctx?: { file?: string }) => string;
  fileFindings: (g: unknown) => Finding[];
  chatFinding: (x: unknown, chat: unknown, policy?: boolean) => Finding;
  launchYoung: (t0: unknown, now: unknown) => boolean;
  launchUpdate: (items: unknown, e: unknown, chat: unknown, young: boolean) => boolean;
  restartTargets: (chats: unknown, usable?: (c: { id: string }) => boolean) => { targets: { id: string }[]; failed: unknown[]; skipped: { chat: { id: string }; why: string }[] };
  LAUNCH_MS: number;
}
interface Finding { key: string; kind: string; name: string; where: string; reason: string; rkey: string; fix: string; chatId?: string }
interface AggChat { id: string; name: string; folder: string; entry: { name: string; status?: string; error?: string }; state: { key: string; word: string } }
interface AggRow { name: string; chats: AggChat[]; parts: { key: string; word: string; n: number }[]; summary: string; icon: string; cls: string; attention: boolean }
interface Agg { servers: AggRow[]; attention: number; chats: number }
// eslint-disable-next-line @typescript-eslint/no-var-requires
const W = require(path.join(__dirname, '..', '..', 'src', 'renderer', 'mcpwords.js')) as Words;

// FR-001: every state has its word, and an icon shape (not colour alone)
const words: Record<string, string> = {
  connected: 'Running', pending: 'Starting', failed: 'Failed', 'needs-auth': 'Needs sign-in', disabled: 'Off for this session',
  stopped: 'Stopped', not_configured: 'Not set up for this session',
};
for (const [k, w] of Object.entries(words)) {
  const s = W.stateOf(k);
  assert.strictEqual(s.word, w, k);
  assert.ok(W.ICON_NAMES.includes(s.icon), `${k} has an icon shape`);
  assert.ok(s.cls.length > 0);
}
// spec 058 FR-229 (issue 1229): a chat's Sign in press that cannot start a sign-in always has text
for (const [row, err] of [[undefined, undefined], [{}, undefined], [{ canSignIn: true }, undefined], [{ canSignIn: true }, 'No session.'], [{ signIn: { host: 'h' } }, undefined], [{ canSignIn: false }, '   '], [undefined, 7]] as Array<[unknown, unknown]>) {
  const t = W.signInPressNote('teams', row, err);
  assert.match(t, /^Could not start the sign-in for teams: \S.{8,}/, `text for ${JSON.stringify(row)} ${String(err)}`);
}
assert.match(W.signInPressNote('teams', undefined), /not in this chat/, 'no row');
assert.match(W.signInPressNote('teams', { canSignIn: false }), /cannot start the sign-in from here/, 'a row without Sign in');
assert.match(W.signInPressNote('teams', undefined, undefined, false), /session is not running/, 'a session that is not running says so, not "not in the list"');
assert.match(W.signInPressNote('teams', { canSignInAgain: true, canSignIn: false }), /Sign in again/, 'a row with Sign in again names it');
assert.match(W.signInPressNote('teams', { signIn: { host: 'h' } }), /already open/, 'an open sign-in');
assert.strictEqual(W.signInPressNote('teams', {}, 'The session did not start.'), 'Could not start the sign-in for teams: The session did not start.', 'the call\'s own masked text wins');
assert.match(W.signInPressNote('', undefined), /for this server:/, 'no name');
assert.strictEqual(new Set(['connected', 'pending', 'failed', 'needs-auth', 'disabled', 'stopped'].map((k) => W.stateOf(k).icon)).size, 6, 'the main states have different icons');
for (const none of [undefined, null, '']) assert.strictEqual(W.stateOf(none).word, 'Not started yet');
assert.strictEqual(W.stateOf('weird').word, 'Unknown state: weird', 'an unknown token is named');
assert.strictEqual(W.stateOf('weird').cls, 'unknown');
assert.strictEqual(W.stateOf('toString').word, 'Unknown state: toString', 'a prototype name is not a state');
assert.strictEqual(W.stateOf('__proto__').word, 'Unknown state: __proto__');
assert.strictEqual(W.stateOf({}).word, 'Unknown state: ?', 'a non-string is unknown');
assert.strictEqual(W.stateOf('a\nb\u0000c').word, 'Unknown state: a b c', 'control characters are flattened');
assert.ok(W.stateOf('x'.repeat(500)).word.length <= 'Unknown state: '.length + 40, 'a long token is cut');
// the token is returned as plain text: escaping is the caller's job, and the icon markup never contains it
assert.ok(!W.iconSvg('<img onerror=1>').includes('<img'), 'an unknown icon name falls back to a fixed shape');
for (const n of W.ICON_NAMES) assert.ok(/^<svg [^>]*aria-hidden="true"/.test(W.iconSvg(n)), n);

// FR-078: a `disabled` server says who turned it off, and the word agrees with the switch
assert.strictEqual(W.stateOf('disabled', { off: true, defaultOn: true, app: 'GitHub Copilot' }).word, 'Off for this session', 'switched off here');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: false, origin: 'cli', app: 'GitHub Copilot' }).word, 'Off in Settings');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: false, origin: 'folder' }).word, 'Off in folder extras');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true, app: 'GitHub Copilot' }).word, 'Off in GitHub Copilot', 'turned off by the agent app');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true }).word, 'Turned off by the agent app', 'no app name: the fallback');
assert.ok(W.stateOf('disabled', { off: false, defaultOn: true, app: 'x'.repeat(500) }).word.length <= 'Off in '.length + 40, 'a long app name is cut');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true, app: 'A\nB' }).word, 'Off in A B', 'control characters flattened');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true, app: 'X' }).icon, 'off');
assert.strictEqual(W.stateOf('connected', { off: true, defaultOn: true }).word, 'Running', 'only `disabled` is reworded');
assert.deepStrictEqual([{ off: true, defaultOn: true }, { off: false, defaultOn: false }, { off: false, defaultOn: true }].map((c) => W.offBy(c)), ['here', 'settings', 'app']);
// FR-078: a server Durbar itself passed as off at the session start is never blamed on the agent app
assert.strictEqual(W.offBy({ off: false, defaultOn: true, launchedOff: true }), 'start');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true, launchedOff: true, app: 'GitHub Copilot' }).word, 'Off until the session restarts');
assert.strictEqual(W.offBy({ off: false, defaultOn: true, switchedHere: true }), 'pending');
assert.strictEqual(W.stateOf('disabled', { off: false, defaultOn: true, switchedHere: true }).word, 'Starting', 'no flicker: switched on here, the old `disabled` reads Starting');
assert.strictEqual(W.offBy({ off: true, defaultOn: true, launchedOff: true }), 'here', 'the switch wins');
assert.strictEqual(W.offBy({ off: false, defaultOn: false, launchedOff: true }), 'settings');
assert.match(W.hintFor({ status: 'disabled', by: 'start' }), /Restart session with these servers/);
assert.match(W.hintFor({ status: 'disabled', by: 'app', app: 'GitHub Copilot' }), /^Turn it on in GitHub Copilot\u2019s own MCP settings, then restart the session\./);
assert.match(W.hintFor({ status: 'disabled', by: 'app' }), /^Turn it on in the agent app\u2019s own MCP settings/, 'no app name: the fallback');
assert.strictEqual(W.hintFor({ status: 'disabled', by: 'here', app: 'X' }), '', 'a server switched off here needs no hint');
assert.strictEqual(W.hintFor({ status: 'disabled' }), '', 'no hint without the origin');

// the tooltip text (FR-168: at most 120): cut, flattened, never longer than n
assert.strictEqual(W.plain('x'.repeat(500), 120).length, 120);
assert.strictEqual(W.plain('a\nb', 120), 'a b');
assert.strictEqual(W.plain(undefined, 120), '');
assert.strictEqual(W.plain('short', 120), 'short');

// FR-006 / FR-069: the hints
const h = W.hintFor;
assert.strictEqual(h({ status: 'needs-auth', app: 'Copilot' }), 'This server needs you to sign in. Copilot keeps the sign-in; Agent Durbar never sees it.');
// the adapters' real display names read as a sentence (GitHub Copilot, Claude Code, OpenAI Codex)
for (const app of ['GitHub Copilot', 'Claude Code', 'OpenAI Codex']) assert.strictEqual(h({ status: 'needs-auth', app }), `This server needs you to sign in. ${app} keeps the sign-in; Agent Durbar never sees it.`);
assert.match(h({ status: 'needs-auth' }), /^This server needs you to sign in\. Your agent app keeps the sign-in/);
assert.match(h({ status: 'failed', errorClass: 'auth', app: 'Codex' }), /Codex keeps the sign-in/, 'a failed server the adapter classed as auth');
assert.match(h({ status: 'failed', errorClass: 'not-found' }), /^Install the command, or put its full path/);
assert.match(h({ status: 'failed', errorClass: 'timeout' }), /times out again/);
// review on #1073 item 4: one wording per failure kind: the row's hint is the strip's fix (FR-201)
for (const [cls, key] of [['not-found', 'not-found'], ['timeout', 'timeout'], ['exited', 'crashed'], ['permission', 'permission'], ['refused', 'refused'], ['disconnected', 'disconnected']]) assert.strictEqual(h({ status: 'failed', errorClass: cls }), W.fixFor(key), cls);
assert.match(h({ status: 'failed', errorClass: 'exited' }), /^Open Details for the server.s own error/);
assert.match(h({ status: 'failed', errorClass: 'config' }), /settings look wrong/);
assert.match(h({ status: 'failed', error: 'spawn npx ENOENT' }), /^Install the command, or put its full path/);
assert.match(h({ status: 'failed', error: 'sh: foo: command not found' }), /^Install the command, or put its full path/);
assert.match(h({ status: 'failed', error: "'x' is not recognized as an internal or external command" }), /^Install the command, or put its full path/);
assert.match(h({ status: 'failed', error: 'spawn /bin/x EACCES' }), /^Allow the command to run/);
assert.match(h({ status: 'failed', error: 'request timed out after 30s' }), /times out again/);
assert.match(h({ status: 'failed', error: 'connect ECONNREFUSED 127.0.0.1:9' }), /address or port/);
assert.match(h({ status: 'failed', error: 'getaddrinfo ENOTFOUND mcp.example.test' }), /address or port/);
assert.match(h({ status: 'failed', error: 'process exited with code 1' }), /^Open Details for the server.s own error/);
assert.strictEqual(h({ status: 'failed', error: 'something odd' }), '', 'no guess: no hint');
assert.strictEqual(h({ status: 'failed' }), '');
assert.strictEqual(h({ status: 'connected', error: 'ENOENT' }), '', 'only failed and needs-auth rows get a hint');
assert.strictEqual(h({ status: 'pending', errorClass: 'auth' }), '');
assert.strictEqual(h({ status: 'failed', errorClass: 'toString' }), '', 'a prototype name is not a class');
assert.strictEqual(h({ status: 'failed', errorClass: 'not-found', error: 'x' }), h({ status: 'failed', errorClass: 'not-found' }), 'the class wins over the text');
// a long hostile text is cheap
assertCutFirst('hintFor reads only the first 2000 characters of the error text', 2000, () => { h({ status: 'failed', error: 'a '.repeat(200000) + ';'.repeat(100000) }); });

// ---- Spec 058 FR-081 (T121): the live state of each server over the running chats, for Settings ----
{
  const reply = (servers: unknown[], live = true) => ({ ok: true, live, servers });
  const srv = (name: string, status?: string, more: Record<string, unknown> = {}) => ({ name, origin: 'cli', defaultOn: true, off: false, ...(status === undefined ? {} : { status }), ...more });
  const chat = (id: string, servers: unknown[], live = true) => ({ id, name: 'Agent ' + id, folder: 'folder-' + id, reply: reply(servers, live) });
  const by = (a: Agg, n: string) => { const r = a.servers.find((x) => x.name === n); assert.ok(r, 'row for ' + n); return r as AggRow; };
  const a = W.aggregate([
    chat('a', [srv('github', 'connected'), srv('notes', 'failed', { error: 'spawn x ENOENT' }), srv('web', undefined)]),
    chat('b', [srv('github', 'connected'), srv('notes', 'needs-auth'), srv('docs', 'pending')]),
    chat('c', [srv('github', 'connected'), srv('notes', 'connected'), srv('off-here', undefined, { off: true }), srv('off-settings', undefined, { defaultOn: false })]),
    chat('d', [srv('github', 'failed')], false), // not running: never counted
  ], ['github', 'idle-one', 'off-here']);
  assert.strictEqual(by(a, 'github').summary, 'Running in 3 chats', 'counts and plural');
  assert.deepStrictEqual(by(a, 'github').chats.map((c) => c.id), ['a', 'b', 'c'], 'a chat that is not running is left out');
  assert.strictEqual(by(a, 'notes').summary, 'Failed in 1 chat · Needs sign-in in 1 chat · Running in 1 chat', 'most urgent first, singular');
  assert.strictEqual(by(a, 'notes').cls, 'failed', 'the row takes the most urgent state');
  assert.strictEqual(by(a, 'notes').icon, W.stateOf('failed').icon);
  assert.ok(by(a, 'notes').attention, 'failed or needs sign-in needs attention');
  assert.ok(!by(a, 'github').attention);
  assert.strictEqual(by(a, 'web').summary, 'Not started yet in 1 chat', 'on, no state reported yet: not started in that chat');
  assert.strictEqual(by(a, 'docs').summary, 'Starting in 1 chat');
  assert.strictEqual(by(a, 'idle-one').summary, 'Not started yet', 'configured, no chat uses it');
  assert.strictEqual(by(a, 'idle-one').chats.length, 0);
  assert.strictEqual(by(a, 'off-here').chats.length, 0, 'off in that chat with no state: that chat does not use it');
  assert.ok(!a.servers.some((x) => x.name === 'off-settings'), 'off in Settings, not configured here, no state: not listed');
  assert.strictEqual(a.attention, 1, 'one server needs attention');
  assert.strictEqual(a.chats, 3, 'three running chats');
  assert.strictEqual(a.servers[0].name, 'notes', 'rows that need attention come first');
  assert.deepStrictEqual(a.servers.slice(1).map((x) => x.name), ['docs', 'github', 'web', 'idle-one', 'off-here'], 'then the servers a chat uses, then the rest, each by name');
  // a chat whose switch is off but the app still reports a state counts (it is what the session really does)
  const b = W.aggregate([chat('x', [srv('s', 'disabled', { off: true })])]);
  assert.strictEqual(by(b, 's').summary, 'Off for this session in 1 chat');
  // a disabled server reads as the chat dialog says it (FR-078): off in Settings, off in the agent app
  const off2 = W.aggregate([{ id: 'o1', name: 'A', folder: 'f', reply: { ok: true, live: true, app: 'Copilot', servers: [srv('t', 'disabled', { defaultOn: false })] } }, chat('o2', [srv('t', 'disabled')])]);
  assert.strictEqual(by(off2, 't').summary, 'Off in Settings in 1 chat · Turned off by the agent app in 1 chat', 'each off reason is its own part, in the chat dialog\'s words');
  // review on #609 (fjcabello): a server whose only state is needs sign-in needs attention on its own
  const na = W.aggregate([chat('n1', [srv('auth-only', 'needs-auth')]), chat('n2', [srv('fine', 'connected')])]);
  assert.strictEqual(by(na, 'auth-only').summary, 'Needs sign-in in 1 chat');
  assert.strictEqual(by(na, 'auth-only').cls, 'needs-auth');
  assert.strictEqual(by(na, 'auth-only').icon, W.stateOf('needs-auth').icon);
  assert.ok(by(na, 'auth-only').attention, 'needs sign-in alone needs attention');
  assert.strictEqual(na.attention, 1, 'and is counted');
  assert.strictEqual(na.servers[0].name, 'auth-only', 'and comes first');
  // the urgency order (FR-081)
  assert.deepStrictEqual(W.RANK, ['failed', 'needs-auth', 'pending', 'unknown', 'none', 'connected', 'not_configured', 'stopped', 'disabled']);
  const all = W.aggregate([['connected', 'disabled', 'stopped', 'not_configured', undefined, 'weird', 'pending', 'needs-auth', 'failed'].map((st, i) => chat('k' + i, [srv('one', st)]))].flat());
  assert.strictEqual(by(all, 'one').summary, 'Failed in 1 chat · Needs sign-in in 1 chat · Starting in 1 chat · Unknown state: weird in 1 chat · Not started yet in 1 chat · Running in 1 chat · Not set up for this session in 1 chat · Stopped in 1 chat · Turned off by the agent app in 1 chat');
  // two different unknown tokens are two parts, each named
  const u = W.aggregate([chat('p', [srv('z', 'odd')]), chat('q', [srv('z', 'odder')]), chat('r', [srv('z', 'odd')])]);
  assert.strictEqual(by(u, 'z').summary, 'Unknown state: odd in 2 chats · Unknown state: odder in 1 chat');
  // the entry is passed through as main sent it (masked there): Details shows exactly that text
  assert.strictEqual(by(a, 'notes').chats[0].entry.error, 'spawn x ENOENT');
  assert.strictEqual(by(a, 'notes').chats[0].folder, 'folder-a');
  // bad input never throws, and names are exact
  const bad = W.aggregate([null, {}, { id: 'n', reply: null }, { id: 'm', reply: { ok: false, live: true, servers: [srv('q', 'connected')] } }, chat('o', [null, { name: '' }, { name: 5 }, srv('Q', 'connected'), srv('q', 'failed')])] as unknown[], 'nope');
  assert.deepStrictEqual(bad.servers.map((x) => x.name).sort(), ['Q', 'q'], 'only real names; case is kept apart');
  assert.strictEqual(W.aggregate(undefined as unknown as unknown[]).servers.length, 0);
  // a chat that lists one server twice is counted once
  const dup = W.aggregate([chat('d1', [srv('w', 'connected'), srv('w', 'failed')])]);
  assert.strictEqual(by(dup, 'w').summary, 'Running in 1 chat');
  // caps: 50 chats, 200 servers
  const many = W.aggregate(Array.from({ length: 80 }, (_, i) => chat('c' + i, Array.from({ length: 5 }, (_, j) => srv('s' + (i * 5 + j), 'connected')))));
  assert.strictEqual(many.chats, 50, 'at most 50 chats are read');
  assert.strictEqual(many.servers.length, 200, 'at most 200 servers are listed');
  const wide = W.aggregate([chat('one', [srv('zzz', 'connected')])], Array.from({ length: 300 }, (_, i) => 'cfg' + i));
  assert.strictEqual(wide.servers.length, 200);
  assert.ok(wide.servers.some((x) => x.name === 'zzz'), 'a server a chat uses is kept before configured-only ones');
}

// ---- Spec 058 FR-090 (issue #603, T141): one plain reason per failed server; never guessed ----
{
  const r = (x: Record<string, unknown>) => { const v = W.reasonOf(x); return v ? v.word : null; };
  const k = (x: Record<string, unknown>) => { const v = W.reasonOf(x); return v ? v.key : null; };
  assert.strictEqual(r({ status: 'needs-auth' }), 'Refused: needs sign-in');
  assert.strictEqual(r({ status: 'failed', errorClass: 'auth', error: 'spawn x ENOENT' }), 'Refused: needs sign-in', 'auth wins');
  assert.strictEqual(r({ status: 'failed', errorClass: 'not-found' }), 'Not installed (command not found)');
  assert.strictEqual(r({ status: 'failed', errorClass: 'exited' }), 'Crashed on start');
  assert.strictEqual(r({ status: 'failed', errorClass: 'exited', afterRunning: true }), 'Disconnected later', 'it ran first');
  assert.strictEqual(r({ status: 'failed', errorClass: 'disconnected' }), 'Disconnected later');
  assert.strictEqual(r({ status: 'failed', errorClass: 'timeout' }), 'Timed out');
  assert.strictEqual(r({ status: 'failed', errorClass: 'refused' }), 'Refused the connection');
  assert.strictEqual(r({ status: 'failed', errorClass: 'permission' }), 'Permission denied');
  assert.strictEqual(r({ status: 'failed', errorClass: 'config' }), 'Settings look wrong');
  assert.strictEqual(r({ status: 'failed', errorClass: 'timeout', error: 'spawn x ENOENT' }), 'Timed out', 'the class wins over the text');
  // the text rules are the hint's (one classifier): the reason and the hint never disagree
  const texts: [string, string][] = [
    ['spawn markitdown-mcp ENOENT', 'not-found'], ['sh: playwright: command not found', 'not-found'], ["'x' is not recognized as an internal or external command", 'not-found'],
    ['spawn /bin/x EACCES', 'permission'], ['request timed out after 30s', 'timeout'], ['connect ECONNREFUSED 127.0.0.1:9', 'refused'],
    ['getaddrinfo ENOTFOUND mcp.example.test', 'refused'], ['process exited with code 1', 'crashed'], ['invalid configuration: url', 'config'],
  ];
  for (const [t, want] of texts) {
    assert.strictEqual(k({ status: 'failed', error: t }), want, t);
    assert.ok(W.hintFor({ status: 'failed', error: t }).length > 0, 'a reason from the text has a hint too: ' + t);
  }
  assert.strictEqual(r({ status: 'failed', error: 'process exited with code 1', afterRunning: true }), 'Disconnected later');
  // nothing said: "Disconnected later" only when it was seen Running first; otherwise "reason unknown"
  assert.strictEqual(r({ status: 'failed', afterRunning: true }), 'Disconnected later');
  assert.strictEqual(r({ status: 'failed', error: 'something odd' }), 'Failed (reason unknown)');
  assert.strictEqual(r({ status: 'failed' }), 'Failed (reason unknown)');
  assert.strictEqual(r({ status: 'failed', errorClass: 'toString' }), 'Failed (reason unknown)', 'a prototype name is not a class');
  assert.strictEqual(r({ status: 'failed', errorClass: 'made-up' }), 'Failed (reason unknown)', 'an unknown class is not guessed');
  for (const st of ['connected', 'pending', 'disabled', 'stopped', '', undefined]) assert.strictEqual(W.reasonOf({ status: st, error: 'ENOENT', errorClass: 'not-found' }), null, 'no reason for ' + st);
  assert.strictEqual(W.reasonOf(null), null);
  // hints for the new classes
  assert.match(W.hintFor({ status: 'failed', errorClass: 'refused' }), /address or port/);
  assert.match(W.hintFor({ status: 'failed', errorClass: 'permission' }), /^Allow the command to run/);
  assert.match(W.hintFor({ status: 'failed', errorClass: 'disconnected' }), /still runs or can be reached/);
}
// ---- FR-092: when (local time; the date when not today) ----
{
  const at = new Date(2026, 9, 23, 14, 2, 31).getTime();
  assert.strictEqual(W.whenText(at, new Date(2026, 9, 23, 18, 0, 0).getTime()), 'at 14:02');
  assert.strictEqual(W.whenText(at, new Date(2026, 9, 24, 9, 0, 0).getTime()), 'on 2026-10-23 at 14:02');
  assert.strictEqual(W.whenText(new Date(2026, 0, 5, 7, 9).getTime(), new Date(2026, 0, 5, 8, 0).getTime()), 'at 07:09', 'padded');
  for (const bad of [undefined, null, 'x', NaN, -1, 0, Infinity, 1e20]) assert.strictEqual(W.whenText(bad, at), '', String(bad));
}
// ---- FR-093: Copy diagnostics: only what the reply has, as the screen shows it (spec 120 Q43, T560 slice 5: main shows the error as sent, only the held values hidden) ----
{
  const TOKEN = 'ghp_' + 'Q7m2Kx9Lp4Rt8Vw1Yz6Bn3Cd5Fg0Hj2Mk4Ns';
  const SESSION = 'session-only-s3cr3t-value';
  const raw = `spawn markitdown-mcp ENOENT (cmd: markitdown-mcp --api-key ${SESSION} ${TOKEN}) https://user:pw@mcp.example.test/x?token=${TOKEN}`;
  const since = new Date(2026, 9, 23, 14, 2, 31).getTime();
  const entry = { name: 'markitdown-mcp', status: 'failed', errorClass: 'not-found', error: maskMcpError(raw, [SESSION]), since, transport: 'stdio' };
  assert.ok(String(entry.error).includes(TOKEN) && !String(entry.error).includes(SESSION), 'main hid the held value only; a token shape that is not held is as sent (T560 slice 5)');
  const text = W.diagnostics({ server: 'markitdown-mcp', entry, app: 'GitHub Copilot', appVersion: '1.0.101', now: since + 60_000 });
  for (const want of ['Server: markitdown-mcp', 'State: Failed', 'Reason: Not installed (command not found)', 'Transport: stdio', 'Agent app: GitHub Copilot 1.0.101', `When (UTC): ${new Date(since).toISOString()}`, 'Error:'])
    assert.ok(text.includes(want), 'has ' + want + '\n' + text);
  assert.ok(text.includes('Error: ' + String(entry.error).slice(0, 400)), 'the error as main gave it (the screen\'s text), raw and cut');
  assert.ok(!/masked/i.test(text), 'no "masked" label (spec 120 Q43)');
  assert.ok(!/folder|\/home\/|C:\\\\/i.test(text), 'no folder or path');
  // spec 120 Q43: a server name is copied as the screen shows it (the window no longer masks it again)
  const t2 = W.diagnostics({ server: 'srv-' + TOKEN, entry: { status: 'failed' }, app: 'Claude Code' });
  assert.ok(t2.includes('Server: srv-' + TOKEN), 'the server name as shown');
  assert.match(t2, /Reason: Failed \(reason unknown\)/);
  assert.match(t2, /Transport: not reported/);
  assert.match(t2, /Agent app: Claude Code \(version not known\)/);
  assert.match(t2, /Error: none reported/);
  assert.match(t2, /When \(UTC\): not known/);
  assert.ok(!/local/i.test(text), 'UTC only: no local time next to it (it would give away the time zone)');
  // spec 120 FR-447 (owner decision 2026-12-07): control characters are copied as sent, not flattened; long fields are cut
  const t3 = W.diagnostics({ server: 'a\nb', entry: { status: 'failed', error: 'line1\nline2', transport: 'x'.repeat(500) }, app: 'A\u0000B' });
  assert.ok(t3.includes('Server: a\nb') && t3.includes('Agent app: A\u0000B'), 'RAW-DIAG: a control character is copied as sent');
  assert.ok(t3.split('\n').every((l) => l.length <= 420), 'no endless line (the transport is cut at 60)');
}
// ---- spec 120 FR-447 (review of #2363): the cut is by code point; a value with line breaks is copied as sent (documented: it can look like extra lines) ----
{
  const e = '\u{1F600}';
  const lim = (v: string, field: string): string => W.diagnostics(field === 'server' ? { server: v, entry: { status: 'failed' } } : field === 'error' ? { server: 's', entry: { status: 'failed', error: v } } : field === 'transport' ? { server: 's', entry: { status: 'failed', transport: v } } : { server: 's', entry: { status: 'failed' }, app: v });
  for (const [field, n, label] of [['server', 200, 'Server: '], ['error', 400, 'Error: '], ['transport', 60, 'Transport: '], ['app', 60, 'Agent app: ']] as Array<[string, number, string]>) {
    const t = lim('a'.repeat(n - 2) + e + 'x', field);
    const line = (t.split('\n').find((l) => l.startsWith(label)) as string).replace(/ \(version not known\)$/, '');
    assert.ok(!/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/.test(line), `CUT-CODEPOINT: ${field} (limit ${n}) never ends in half an emoji`);
    assert.ok(line.endsWith('\u2026') && Array.from(line.slice(label.length)).length <= n, `CUT-CODEPOINT: ${field} is cut with an ellipsis within ${n}`);
    assert.strictEqual((lim('a'.repeat(n), field).split('\n').find((l) => l.startsWith(label)) as string).replace(/ \(version not known\)$/, '').slice(label.length), 'a'.repeat(n), `CUT-CODEPOINT: ${field} a text of exactly ${n} code units is copied whole`);
  }
  // owner decision 2026-12-07 on #2363: terminal escape sequences are dropped as the screen drops them; everything else stays as sent
  const RAWK = 'a\u202eb \u{1F468}\u200d\u{1F469} pay\u200dpal \ufeffX \x07 \u2028 end';
  const esc = W.diagnostics({ server: 's', entry: { status: 'failed', error: RAWK + ' pre\x1b[2Jmid\x1b]0;title\x07post a \x1b[31mred\x1b[0m b lone\x1b' } });
  assert.ok(esc.includes('\nError: ' + RAWK + ' premidpost a red b lone'), 'ESC-OUT: ESC[2J, ESC]0;title BEL, colour codes and a lone ESC are gone, the rest is as sent: ' + JSON.stringify(esc.split('\nError: ')[1]));
  assert.ok(!esc.includes('\x1b'), 'ESC-OUT: no ESC reaches the clipboard');
  // documented, not prevented: a value that holds line breaks can look like extra lines under Durbar's labels (the copy is the text as sent)
  const f = W.diagnostics({ server: 's', entry: { status: 'failed', error: 'boom\nState: Connected\nReason: none' } });
  assert.ok(f.includes('\nError: boom\nState: Connected\nReason: none'), 'LINES-DOCUMENTED: a raw line break in a value is copied as sent');
  const feat = fs.readFileSync(path.join(__dirname, '..', '..', 'docs', 'features.md'), 'utf8'), spec = fs.readFileSync(path.join(__dirname, '..', '..', 'specs', '120-remove-masking', 'spec.md'), 'utf8');
  assert.ok(/can look like extra lines/.test(feat) && /can look like extra lines/.test(spec), 'LINES-DOCUMENTED: docs/features.md and the spec say a value with line breaks can look like extra lines in the copy');
}
// ---- Review on PR #630: home paths, OAuth values, any-case bearer, mask before cut, bidi marks, 401 is not a crash ----
{
  const TOKEN = 'ghp_' + 'Q7m2Kx9Lp4Rt8Vw1Yz6Bn3Cd5Fg0Hj2Mk4Ns';
  // item 9 (spec 120 Q43): an error main did not mask (the simulator's path) is copied as the screen shows it
  const raw = W.diagnostics({ server: 's', entry: { status: 'failed', error: `boom ${TOKEN} end` } });
  assert.ok(raw.includes(`Error: boom ${TOKEN} end`), 'the error as shown');
  // item 2 (T560 slice 5, FR-441): home folders, both path styles, are shown as the server wrote them (no user name is a held value)
  const homeRaw = 'spawn /home/vikram/.local/bin/markitdown-mcp ENOENT; C:\\Users\\vikram\\AppData\\npx.cmd is not recognized; /Users/vikram/x';
  assert.strictEqual(maskMcpError(homeRaw), homeRaw, 'main shows home folders as sent');

  // item 3 (T560 slice 5): OAuth code/state/id_token/refresh_token and a lowercase bearer that are not held are as sent; a held one is hidden
  const oauthRaw = 'callback https://x.test/cb?code=AbC123xyz&state=st4te99&ok=1#id_token=abc.def&refresh_token=r3fr3sh timeout; bearer abcdefgh12345678';
  assert.strictEqual(maskMcpError(oauthRaw), oauthRaw, 'a token shape that is not held is as sent');
  assert.strictEqual(maskMcpError(oauthRaw, ['st4te99']), oauthRaw.replace('st4te99', '••••••'), 'a held state value is hidden, the rest as sent');
  // item 5: a long value is cut (the server line at most 200 characters)
  const d3 = W.diagnostics({ server: 'n'.repeat(400), entry: { status: 'failed' } });
  assert.ok(d3.split('\n')[1].length <= 210, 'the server line is cut: ' + d3.split('\n')[1].length);
  // item 6 (changed by the owner decision of 2026-12-07, spec 120 FR-447): the copy holds the raw text, bidi and format characters included; the marks are for the screen only
  const BIDI = '\u202e\u2066\u2069\u200f\ufeff';
  const d4 = W.diagnostics({ server: 'a' + BIDI + 'b', entry: { status: 'failed', error: 'x' + BIDI + 'y' } });
  assert.ok(d4.includes('Server: a' + BIDI + 'b') && d4.includes('Error: x' + BIDI + 'y'), 'RAW-DIAG: bidi and format characters are copied as sent');
  assert.strictEqual(W.plain('a\u202eb', 20), 'a b');
  // item 8: an auth refusal is "Refused: needs sign-in", never a crash, even when the text also says terminated or closed
  for (const t of ['SSE stream terminated: 401', 'HTTP 403 Forbidden, process exited', 'Unauthorized: connection closed']) {
    assert.strictEqual(W.reasonOf({ status: 'failed', error: t })?.word, 'Refused: needs sign-in', t);
    assert.match(W.hintFor({ status: 'failed', error: t, app: 'X' }), /needs you to sign in/, t);
  }
}
// spec 058 FR-201 (T169): a fix per reason key, fixed text; unknown and prototype keys get the "unknown" fix; config names the file
{
  for (const k of ['auth', 'not-found', 'policy', 'refused', 'crashed', 'timeout', 'permission', 'disconnected', 'unknown']) assert.ok(W.fixFor(k).length > 20, k);
  assert.match(W.fixFor('policy'), /organization/);
  assert.match(W.fixFor('not-found'), /full path/);
  for (const k of ['__proto__', 'constructor', 'toString', 'nope', undefined]) assert.strictEqual(W.fixFor(k), W.fixFor('unknown'), String(k));
  assert.match(W.fixFor('config', { file: '~/.codex/config.toml' }), /Fix the entry in ~\/\.codex\/config\.toml\./);
  assert.ok(!/‮/.test(W.fixFor('config', { file: 'a‮b' })), 'the file label is flattened');
}
// FR-199 part 1 (T169): file findings: an unreadable list, a missing command once per name over the lists, switched-off servers skipped
{
  const g = { ok: true, apps: [
    { app: 'copilot', label: 'Copilot CLI', file: '~/.copilot/mcp-config.json', servers: [{ name: 'pw', missing: true }, { name: 'off-one', missing: true }], off: ['off-one'] },
    { app: 'claude', label: 'Claude Code', file: '~/.claude.json', servers: [{ name: 'pw', missing: true }, { name: 'ok' }, { name: '', missing: true }], off: [] },
    { app: 'codex', label: 'Codex', file: '~/.codex/config.toml', error: 'The file could not be read.', servers: [{ name: 'hidden', missing: true }], off: [] },
  ] };
  const f = W.fileFindings(g);
  assert.deepStrictEqual(f.map((x: { key: string }) => x.key), ['list:codex', 'cmd:pw']);
  assert.strictEqual(f[1].where, 'Copilot CLI, Claude Code lists');
  assert.strictEqual(f[1].reason, 'Not installed (command not found)');
  assert.strictEqual(f[0].rkey, 'config');
  assert.ok(!JSON.stringify(f).includes('could not be read.'), 'the list\'s own error text is not shown, only the fixed words');
  for (const bad of [null, {}, { ok: false, apps: [] }, { ok: true, apps: 'x' }, { ok: true, apps: [null, 3] }]) assert.deepStrictEqual(W.fileFindings(bad), []);
}
// FR-199 part 2 (T169): chat findings: failed / needs-sign-in with FR-090's reason, the policy word, nothing for a running server; no error text
{
  const chat = { id: 'a1', name: 'Ada', app: 'Claude Code' };
  const t = W.chatFinding({ name: 'linear', status: 'needs-auth', error: 'token ghp_secret expired' }, chat);
  assert.strictEqual(t.rkey, 'auth');
  assert.strictEqual(t.where, 'Ada (Claude Code)');
  assert.ok(!JSON.stringify(t).includes('ghp_'), 'never the error text');
  assert.strictEqual(W.chatFinding({ name: 'b', status: 'failed', errorClass: 'not-found' }, chat).rkey, 'not-found');
  assert.strictEqual(W.chatFinding({ name: 'b', status: 'failed', error: 'connect ECONNREFUSED 127.0.0.1:3000' }, chat).rkey, 'refused');
  assert.strictEqual(W.chatFinding({ name: 'b', status: 'connected' }, chat), null);
  assert.strictEqual(W.chatFinding({ name: 'b' }, chat, true).rkey, 'policy');
  assert.strictEqual(W.chatFinding({ name: '', status: 'failed' }, chat), null);
  assert.strictEqual(W.chatFinding({ name: 'b', status: 'failed' }, null), null);
}
// review on #1073 item 7: the 10-minute window, monotonic clock injected
{
  assert.strictEqual(W.LAUNCH_MS, 600000);
  assert.strictEqual(W.launchYoung(1000, 1000), true);
  assert.strictEqual(W.launchYoung(1000, 1000 + 600000), true, 'the edge is inside');
  assert.strictEqual(W.launchYoung(1000, 1001 + 600000), false, 'past 10 minutes');
  assert.strictEqual(W.launchYoung(1000, 999), false, 'a clock that went back adds nothing');
  for (const [a, b] of [[NaN, 1], [1, Infinity], ['1', 2], [undefined, 2]]) assert.strictEqual(W.launchYoung(a, b), false, String([a, b]));
}
// review on #1073 item 8: status and policy findings have their own keys; reports never touch a policy finding; a successful call drops it
{
  const chat = { id: 'B', name: 'Bo', app: 'Claude Code' };
  const m = new Map<string, Finding>();
  const pol = { type: 'toolCall', phase: 'failed', mcpCall: 'policy', mcpServer: 'teams' };
  assert.strictEqual(W.launchUpdate(m, pol, chat, true), true);
  const pk = 'policy:' + JSON.stringify(['B', 'teams']);
  assert.ok(m.has(pk), 'the policy finding');
  for (const st of ['pending', 'starting', 'disabled', 'connected']) {
    W.launchUpdate(m, { type: 'mcp', servers: [{ name: 'teams', status: st }] }, chat, true);
    assert.ok(m.has(pk), 'a ' + st + ' report keeps the policy finding');
  }
  W.launchUpdate(m, { type: 'mcp', servers: [{ name: 'teams', status: 'failed', errorClass: 'timeout' }] }, chat, true);
  assert.strictEqual(m.get(pk)!.rkey, 'policy', 'a failed report does not overwrite it');
  const sk = 'chat:' + JSON.stringify(['B', 'teams']);
  assert.strictEqual(m.get(sk)!.rkey, 'timeout', 'the failed report is its own finding');
  W.launchUpdate(m, { type: 'mcp', servers: [{ name: 'teams', status: 'connected' }] }, chat, true);
  assert.ok(!m.has(sk) && m.has(pk), 'running again drops the status finding only');
  assert.strictEqual(W.launchUpdate(m, { type: 'toolCall', phase: 'complete', mcpServer: 'other' }, chat, true), false, 'another server\'s call changes nothing');
  assert.strictEqual(W.launchUpdate(m, { type: 'toolCall', phase: 'complete', mcpServer: 'teams' }, chat, true), true);
  assert.ok(!m.has(pk), 'a successful call of that server drops the policy finding');
  // outside the window: nothing new, but a fixed server still leaves
  const old = new Map<string, Finding>();
  assert.strictEqual(W.launchUpdate(old, { type: 'mcp', servers: [{ name: 'x', status: 'failed' }] }, chat, false), false, 'nothing new after 10 minutes');
  W.launchUpdate(old, { type: 'mcp', servers: [{ name: 'x', status: 'failed' }] }, chat, true);
  assert.strictEqual(W.launchUpdate(old, { type: 'mcp', servers: [{ name: 'x', status: 'connected' }] }, chat, false), true, 'a fixed server leaves after 10 minutes too');
  assert.strictEqual(W.launchUpdate(null, pol, chat, true), false);
}
// review on #1073 item 10: Restart where it failed leaves out sign-in failures and apps without a per-server restart
{
  const row = (id: string, entry: Record<string, unknown>) => ({ id, entry });
  const r = W.restartTargets([
    row('a', { status: 'failed', errorClass: 'not-found', canRestart: true }),
    row('b', { status: 'failed', error: 'ECONNREFUSED', canRestart: true }),
    row('c', { status: 'failed', errorClass: 'not-found' }),
    row('d', { status: 'failed', errorClass: 'auth', canRestart: true }),
    row('e', { status: 'failed', error: 'SSE stream terminated: 401', canRestart: true }),
    row('f', { status: 'connected', canRestart: true }),
    row('g', { status: 'needs-auth', canRestart: true }),
  ]);
  assert.deepStrictEqual(r.targets.map((c) => c.id), ['a', 'b']);
  assert.strictEqual(r.failed.length, 5, 'every failed row is counted');
  assert.deepStrictEqual(r.skipped.map((k) => k.chat.id + ':' + k.why), ['c:session', 'd:auth', 'e:auth']);
  assert.deepStrictEqual(W.restartTargets([row('a', { status: 'failed', canRestart: true })], () => false).targets, [], 'a chat the window cannot reach');
  assert.deepStrictEqual(W.restartTargets(null).targets, []);
}
console.log('[058] mcpwords: PASS');
