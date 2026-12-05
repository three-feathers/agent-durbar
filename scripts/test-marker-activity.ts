/**
 * Spec 120 FR-450 (T550), FR-443 (T552), D4: the planted-marker test of the activity log (`activity.json`), every row kind. A value
 * invented at run time (random letters, no committed shape, so no mask can be what hides it) is fed in as agent output to each
 * producer of a row: a permission answer of every decision and request kind (`permissionActivity`, what main's permission handler
 * calls), the loop rows (`loopActivity`, through a real `Scheduler` whose pace lines carry it), and every other decision with the
 * value in fields a row does not keep. Each row goes into an `ActivityStore` on a temp folder and the file is read back. An old
 * file whose rows hold the value loses it on the first read. `npm run test:marker-activity`. No credits.
 */
import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { ActivityStore } from '../src/main/activitystore';
import * as ts from 'typescript';
import { ACTIVITY_DECISIONS, isPermissionDecision, permissionActivity, sanitizeActivityRow } from '../src/shared/activity';
import type { ActivityDecision } from '../src/shared/activity';
import { loopActivity } from '../src/main/loopwiring';
import { Scheduler, loopSupport } from '../src/main/schedules';
import { setCapOp, setModeOp } from '../src/main/agentops';
import type { OpsDeps } from '../src/main/agentops';
import type { AgentInfo } from '../src/shared/api';
import type { LoopNote, Schedule } from '../src/main/schedules';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** D2: a fresh marker per call, random letters only. */
const marker = (): string => 'mrk' + Array.from(crypto.randomBytes(20), (b) => LETTERS[b % 26]).join('');
/** Review of #2332 (R2): the whole marker, or an 8-letter piece of its body from either end (a cut copy). */
const has = (text: string, m: string): boolean => text.includes(m) || text.includes(m.slice(3, 11)) || text.includes(m.slice(-8));

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-marker-activity-'));
const noTimer = { setTimer: () => 1, clearTimer: () => undefined };
const who = { agent: 'Ana', folder: '/home/u/work/web-shop', path: '/home/u/work/web-shop', app: 'GitHub Copilot', mode: 'ask' };
let fileNo = 0;
/** A fresh store on its own file. */
const store = (): { st: ActivityStore; file: string } => {
  const file = path.join(dir, `activity-${++fileNo}.json`);
  return { st: new ActivityStore(file, { ...noTimer, env: {} }), file };
};
const covered = new Set<ActivityDecision>();

const MIN = 60_000;

async function main(): Promise<void> {
  // ---- permission rows: every decision, every request kind (FR-443, Q42 option 1) ----
  {
    const answers = [
      { state: 'approved', via: 'user' },
      { state: 'approved', via: 'user', remembered: true },
      { state: 'denied', via: 'user' },
      { state: 'approved', via: 'policy' },
      { state: 'approved', via: 'session' },
      { state: 'approved', via: 'app-review' },
    ];
    for (const ans of answers) {
      const m = marker();
      const requests: Array<{ kind: string; summary: string; word: string }> = [
        { kind: 'shell', summary: `run git push https://x:${m}@example.com/r.git`, word: 'Command' },
        { kind: 'url', summary: `fetch https://example.com/?q=${m}`, word: 'Web address' },
        { kind: 'write', summary: `write /home/u/work/${m}.ts`, word: 'File write' },
        { kind: 'read', summary: `read /home/u/${m}/notes.txt`, word: 'File read' },
        { kind: 'mcp', summary: `mcp github › search {"q":"${m}"}`, word: 'MCP tool' },
        { kind: 'custom-tool', summary: `custom-tool deploy --token ${m}`, word: 'Custom tool' },
        { kind: 'memory', summary: `remember ${m}`, word: 'Request' },
        { kind: `${m}`, summary: m, word: 'Request' },
      ];
      const { st, file } = store();
      const kept: string[] = [];
      for (const req of requests) {
        const row = permissionActivity({ ...ans, kind: req.kind, summary: req.summary });
        assert.ok(row, `a final answer is logged (${JSON.stringify(ans)})`);
        covered.add(row!.decision);
        const r = st.record({ ...who, ...row!, prompt: m, reply: m, output: m });
        assert.ok(r, 'the row is kept');
        kept.push(r!.action);
      }
      st.flush();
      const text = fs.readFileSync(file, 'utf8');
      assert.ok(!has(text, m), `activity.json permission row (${JSON.stringify(ans)}): no command, URL, path or argument text is written: ${text.slice(0, 600)}`);
      // review of #2332 (R2): the exact action of each kind: no name for any of these (none is a bare tool name)
      requests.forEach((req, i) => assert.strictEqual(kept[i], `${req.word} · ${[...req.summary].length} characters`, `FR-443: the row is the kind word and the length (${req.kind})`));
    }
    // FR-443: an MCP or custom tool's name is the one name a permission row keeps; arguments never
    {
      const { st, file } = store();
      const r1 = st.record({ ...who, ...permissionActivity({ state: 'approved', via: 'user', kind: 'mcp', summary: 'mcp github › create_issue' })! });
      const r2 = st.record({ ...who, ...permissionActivity({ state: 'approved', via: 'user', kind: 'custom-tool', summary: 'custom-tool deploy_site' })! });
      const r3 = st.record({ ...who, ...permissionActivity({ state: 'denied', via: 'user', kind: 'mcp', summary: 'mcp create_issue' })! });
      assert.deepStrictEqual([r1!.action, r2!.action, r3!.action], ['MCP tool github › create_issue · 25 characters', 'Custom tool deploy_site · 23 characters', 'MCP tool create_issue · 16 characters'], 'FR-443: the tool name and the length');
      st.flush();
      assert.ok(fs.readFileSync(file, 'utf8').includes('github › create_issue'), 'the tool name is written');
    }
    assert.strictEqual(permissionActivity({ state: 'pending', kind: 'shell', summary: 'run x' }), undefined, 'a pending request is not a row');
    // review of #2332 (R6): one character is singular, and a stored singular row reads back the same
    {
      const one = permissionActivity({ state: 'denied', via: 'user', kind: 'memory', summary: 'x' })!.action;
      assert.strictEqual(one, 'Request · 1 character');
      const { st } = store();
      assert.strictEqual(st.record({ ...who, decision: 'denied', action: one })!.action, 'Request · 1 character', 'the singular form parses back');
    }
  }

  // ---- loop rows: loopActivity and a real Scheduler whose pace lines carry the marker (FR-443, E5) ----
  {
    const m = marker();
    const L = { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 12, endAt: 1 };
    const notes: LoopNote[] = [
      { kind: 'start' },
      { kind: 'pass', pass: 1, next: 1, minutes: 25, reason: `waiting for ${m}`, source: 'agent' },
      { kind: 'pass', pass: 2, next: 1, minutes: 5, reason: `soon ${m}`, source: 'clamped', asked: 2 },
      { kind: 'pass', pass: 3, failed: true, next: 1, minutes: 30, reason: m, source: 'default' },
      { kind: 'skip', why: 'busy' },
      { kind: 'hold', why: 'person' },
      { kind: 'end', reason: 'agent', text: `Stopped by the agent: ${m}` },
    ];
    const { st, file } = store();
    for (const n of notes) {
      const r = loopActivity(n, { loop: L, cap: { amount: 50, unit: 'aiu' } });
      if (r) {
        covered.add(r.decision);
        st.record({ ...who, ...r });
      }
    }
    st.flush();
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!has(text, m), `activity.json loop row: never the agent's pace reason: ${text}`);
    const actions = st.all().map((r) => r.action);
    assert.ok(actions.includes('Loop pass 1 of 12 · next in 25 min'), `FR-443: an agent-paced pass is fixed words and numbers: ${actions.join(' | ')}`);
    assert.ok(actions.includes('Loop pass 2 of 12 · next in 5 min: asked 2 min (minimum)'), 'a clamped ask keeps its numbers');
    assert.ok(actions.includes('Loop: Stopped by the agent'), 'FR-453: the fixed end words');
  }
  {
    // the real producer: the scheduler reads the pace lines, main's loopNote wiring words the rows
    loopSupport.enabled = true;
    const m1 = marker(), m2 = marker();
    let now = 1_000_000_000_000;
    const timers: { at: number; fn: () => void }[] = [];
    const { st, file } = store();
    const sch = new Scheduler({ pausedAll: false, schedules: [] }, {
      now: () => now,
      isBusy: () => false,
      hasSession: () => true,
      capUnitOf: () => 'aiu',
      mono: () => now,
      send: async (_f, _p, s) => { if (s.loop) sch.passLive(s.id, s.loop.passes, s.loop.startedAt); return 's1'; },
      setTimer: (ms, fn) => { const t = { at: now + ms, fn }; timers.push(t); return t; },
      clearTimer: (t) => { const i = timers.indexOf(t as never); if (i >= 0) timers.splice(i, 1); },
      save: () => undefined,
      loopNote: (s: Schedule, n: LoopNote) => { const r = loopActivity(n, s); if (r) { covered.add(r.decision); st.record({ ...who, ...r }); } },
    });
    const advance = async (ms: number): Promise<void> => {
      now += ms;
      for (;;) {
        const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
        if (!due) return;
        timers.splice(timers.indexOf(due), 1);
        due.fn();
        await new Promise((r) => setImmediate(r));
      }
    };
    sch.start();
    const r = sch.save({ folder: '/w', prompt: 'check CI', target: { session: 's1', agent: 'copilot' }, cap: { amount: 50, unit: 'aiu' }, loop: { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 12, endAt: now + 8 * 60 * MIN } }, () => true);
    assert.ok(r.ok, JSON.stringify(r));
    await advance(0);
    sch.turnEnded('s1', { finalText: `done\nLOOP: next 25 min - waiting for ${m1}` });
    await advance(25 * MIN);
    sch.turnEnded('s1', { finalText: `done\nLOOP: stop - ${m2}` });
    await advance(0);
    st.flush();
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(text.includes('loop-pass') && text.includes('loop-end'), `the scheduler's rows are written: ${text}`);
    assert.ok(!has(text, m1) && !has(text, m2), `activity.json loop row (scheduler): never the agent's pace reason: ${text}`);
    sch.stop();
    loopSupport.enabled = false;
  }

  // ---- every other row kind: the mode and limit producers driven; the remote, Autopilot, session-deleted and MCP-restart words go
  // through the store only (their producers take no agent input: read at ipc/remote.ts, autopilotops.ts, prevsessions.ts,
  // mcpsession.ts, mcpsigninrefresh.ts); agent text offered in other fields is never kept. Limit: a planted-value test cannot see an
  // encoded copy (reversed, base64) of the value ----
  {
    const m = marker();
    const { st, file } = store();
    const fixed: Partial<Record<ActivityDecision, string>> = {
      'mode-change': 'Read-only to Ask first',
      'limit-change': 'Spending limit set to 120 AI credits',
      'remote-on': 'Remote control from GitHub turned on',
      'remote-off': 'Remote control from GitHub turned off',
      'session-deleted': 'Session deleted · GitHub Copilot · 1a2b3c4d · last used 2026-12-01',
      'mcp-restart': 'MCP server github restarted',
      'autopilot-on': 'Autopilot on: up to 5 more turns, no spend cap',
      'autopilot-end': 'Autopilot ended: done, after 3 more turns',
      'autopilot-off': 'Autopilot off',
    };
    // the mode and limit producers themselves (agentops), on an agent whose agent-chosen title is the marker: their words never take it
    {
      const a = { id: 's1', name: 'web-shop', title: m, cwd: '/w/web-shop', folders: [], permMode: 'read-only', adapterId: 'copilot' } as unknown as AgentInfo;
      const ad = { isLive: () => false, setPermMode: () => ({ pending: 0 }), capabilities: { capUnit: 'aiu' } };
      const logged: Array<[ActivityDecision, string]> = [];
      const d: OpsDeps = { agents: new Map([[a.id, a]]), router: { forAgent: () => ad as never }, wsKey: (x) => x.cwd, log: (_a, dec, action) => logged.push([dec, action]) };
      assert.ok(setModeOp(d, 's1', 'ask', {}).ok);
      assert.ok((await setCapOp(d, 's1', 120)).ok);
      assert.deepStrictEqual(logged.map((x) => x[0]), ['mode-change', 'limit-change'], 'the real producers logged');
      for (const [decision, action] of logged) st.record({ ...who, decision, action });
    }
    for (const [decision, action] of Object.entries(fixed) as Array<[ActivityDecision, string]>) {
      const r = st.record({ ...who, decision, action, title: m, summary: m, reason: m, prompt: m, reply: m, output: m, stderr: m });
      assert.strictEqual(r?.action, action, `${decision}: the fixed words are kept as today`);
      covered.add(decision);
    }
    st.flush();
    assert.ok(!has(fs.readFileSync(file, 'utf8'), m), 'activity.json other rows: no field outside the row is written');
  }
  assert.deepStrictEqual(ACTIVITY_DECISIONS.filter((d) => !covered.has(d)), [], 'every row kind of ACTIVITY_DECISIONS is fed the marker here');

  // ---- D4: an older file's rows lose their stored action text on the first read ----
  {
    const m = marker();
    const file = path.join(dir, 'old.json');
    const t = '2026-11-20T10:00:00.000Z';
    const old = [
      { t, ...who, action: `run echo ${m}`, decision: 'allowed-once' },
      { t, ...who, action: `fetch https://example.com/${m}`, decision: 'denied' },
      { t, ...who, action: `mcp github › search ${m}`, decision: 'auto-allow-all' },
      { t, ...who, action: 'mcp github › search', decision: 'auto-allow-all' },
      { t, ...who, action: `${m} anything`, decision: 'auto-session-grant' },
      { t, ...who, action: `Loop pass 2 of 12 · next in 25 min: waiting for ${m}`, decision: 'loop-pass' },
      { t, ...who, action: `Loop: Stopped by the agent: ${m}`, decision: 'loop-end' },
      { t, ...who, action: 'Read-only to Ask first', decision: 'mode-change' },
    ];
    fs.writeFileSync(file, JSON.stringify({ version: 1, rows: old }));
    const st = new ActivityStore(file, { ...noTimer, env: {} });
    st.load();
    assert.ok(!has(JSON.stringify(st.all()), m), `D4: no old action text is served after the first read: ${JSON.stringify(st.all())}`);
    st.flush();
    const text = fs.readFileSync(file, 'utf8');
    assert.ok(!has(text, m), `activity.json old rows (D4): rewritten on the first read: ${text}`);
    assert.deepStrictEqual(st.all().map((r) => r.action), ['Command', 'Web address', 'MCP tool', 'MCP tool github › search', 'Request', 'Loop pass 2 of 12 · next in 25 min', 'Loop: Stopped by the agent', 'Read-only to Ask first'], 'D4: the kind, the tool name, the fixed words; no length for an old row (it was not kept)');
  }
}

/**
 * Review of #2332 (Ruben, 1): the simulator's Activity follows main's row shape. `sim.ts` cannot import (a plain page script), so it
 * keeps a copy, `simPermAction`; this runs that copy, from the source, against `permissionActivity` on the same requests (marker
 * included), and reads the simulator's own Activity list back: no planted text, and every permission row is already in main's form.
 */
async function simulator(): Promise<void> {
  const src = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'sim.ts'), 'utf8');
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
  const win: Record<string, unknown> = { setTimeout: () => 0, clearTimeout: () => undefined, setInterval: () => 0, clearInterval: () => undefined, location: { search: '' } };
  const simPermAction = new Function('window', `${js}\nreturn simPermAction;`)(win) as (kind: string, summary: string) => string;
  const m = marker();
  const cases: Array<[string, string]> = [
    ['shell', `run echo ${m}`], ['url', `fetch https://example.com/${m}`], ['write', `write src/${m}.ts`], ['read', `read ${m}`],
    ['mcp', 'mcp github › search'], ['mcp', `mcp github › search {"q":"${m}"}`], ['mcp', 'mcp create_issue'], ['custom-tool', 'custom-tool deploy_site'],
    ['custom-tool', `custom-tool deploy ${m}`], ['memory', m], ['shell', 'x'], ['__proto__', 'y'],
  ];
  for (const [kind, summary] of cases) {
    const want = permissionActivity({ state: 'approved', via: 'user', kind, summary })!.action;
    assert.strictEqual(simPermAction(kind, summary), want, `the simulator's permission row equals main's (${kind}: ${summary.slice(0, 30)})`);
  }
  const api = (win.__durbarSim as { create(o: Record<string, unknown>): { activityList(o?: unknown): Promise<{ rows: Array<{ decision: string; action: string; t: string }> }> } }).create({ n: 1, freeze: true });
  const { rows } = await api.activityList();
  assert.ok(rows.length > 0, 'the simulator has canned rows');
  for (const r of rows) {
    if (!isPermissionDecision(r.decision)) continue;
    assert.strictEqual(sanitizeActivityRow({ ...who, ...r })!.action, r.action, `the simulator's canned permission row is in main's form: ${r.action}`);
  }
}

/**
 * Review of #2332 (Ruben, after 750370934): the simulator's LIVE rows. The simulator is run from its source the way test:simevents runs it;
 * the one line that picks the file an edit request names is pointed at a file whose name is the planted value (a harness substitution of
 * the input only), and every permission flow goes through the live path: Allow all, approved once, denied, approved for the session,
 * the session grant that then approves it, and the app reviewer's approval (each of the four `simLog` sites).
 */
async function simulatorLive(): Promise<void> {
  const m = marker();
  const hook = ": s.files[0]; // \"the other file\"";
  const src0 = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'renderer', 'sim.ts'), 'utf8');
  assert.strictEqual(src0.split(hook).length, 2, 'the harness line (the file an edit request names) is in sim.ts once');
  const src = src0.replace(hook, `: ${JSON.stringify(`src/${m}.ts`)}; // planted`);
  const js = ts.transpileModule(src, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.None } }).outputText;
  const win: Record<string, unknown> = { setTimeout: (f: () => void, ms: number) => setTimeout(f, Math.min(ms, 3)), clearTimeout: (t: NodeJS.Timeout) => clearTimeout(t), setInterval: () => 0, clearInterval: () => undefined, location: { search: '' } };
  new Function('window', js)(win);
  type Ev = { type: string; sessionId: string; permission?: { requestId: string; state: string; summary: string } };
  const api = (win.__durbarSim as { create(o: Record<string, unknown>): {
    listAgents(): Promise<Array<{ id: string; permMode: string }>>;
    onEvent(cb: (e: Ev) => void): void;
    send(id: string, text: string, atts: unknown[]): Promise<unknown>;
    resolvePermission(id: string, req: string, approve: boolean, remember?: boolean): Promise<unknown>;
    setPermMode(id: string, mode: string, o: Record<string, unknown>): Promise<unknown>;
    activityList(o?: unknown): Promise<{ rows: Array<{ decision: string; action: string }> }>;
  } }).create({ n: 3, freeze: true });
  const pending: Ev[] = [];
  api.onEvent((e) => { if (e.permission?.state === 'pending') pending.push(e); }); // a request waits as a needs-permission status that carries it
  const agents = await api.listAgents();
  const ask = agents.find((a) => a.permMode === 'ask')!, allow = agents.find((a) => a !== ask)!;
  await api.setPermMode(allow.id, 'allow', {}); // the simulator's own mode change (one mode-change row)
  const sleep = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
  const pendingFor = async (id: string): Promise<Ev> => {
    for (let i = 0; i < 200; i++) { const e = pending.find((x) => x.sessionId === id && x.permission!.summary.includes(m)); if (e) { pending.splice(pending.indexOf(e), 1); return e; } await sleep(5); }
    throw new Error(`no pending request with the planted file for ${id}`);
  };
  await api.send(allow.id, 'please edit the file', []);
  await sleep(30);
  await api.send(ask.id, 'please edit the file', []);
  const p1 = await pendingFor(ask.id);
  await api.resolvePermission(ask.id, p1.permission!.requestId, true, false);
  await sleep(30);
  await api.send(ask.id, 'please edit the file again', []);
  const p2 = await pendingFor(ask.id);
  await api.resolvePermission(ask.id, p2.permission!.requestId, false);
  await sleep(30);
  // a session-wide grant (approve for this session), then the same request again: the grant approves it (auto-session-grant)
  await api.send(ask.id, 'please edit the file once more', []);
  const p3 = await pendingFor(ask.id);
  await api.resolvePermission(ask.id, p3.permission!.requestId, true, true);
  await sleep(30);
  await api.send(ask.id, 'please edit the file a last time', []);
  await sleep(30);
  // the app's reviewer (spec 003 FR-124) on for the third agent; its first fixed verdict approves once (auto-app-review)
  const review = agents.find((a) => a !== ask && a !== allow)!;
  await api.setPermMode(review.id, 'ask', { assisted: true });
  const waiting = pending.find((x) => x.sessionId === review.id); // the simulator's waiting agent has its own (fixture) request open: answer it first
  if (waiting) await api.resolvePermission(review.id, waiting.permission!.requestId, false);
  const sent = await api.send(review.id, 'please edit the file', []);
  assert.deepStrictEqual(sent, { ok: true }, 'the reviewer agent takes the message');
  for (let i = 0; i < 200 && !(await api.activityList()).rows.some((r) => r.decision === 'auto-app-review' && (r as { agent?: string }).agent === (review as { name?: string }).name); i++) await sleep(5);
  const names = new Set(agents.map((a) => (a as { name?: string }).name));
  const liveCount = async (): Promise<number> => (await api.activityList()).rows.filter((r) => names.has((r as { agent?: string }).agent) && r.decision !== 'mode-change').length;
  for (let i = 0; i < 400 && (await liveCount()) < 7; i++) await sleep(5); // six planted rows and Jonas's fixture answer, under a loaded machine too
  const { rows } = await api.activityList();
  const PERM = ['auto-allow-all', 'allowed-once', 'allowed-session', 'denied', 'auto-session-grant', 'auto-app-review'];
  const want = `File write · ${[...`write src/${m}.ts`].length} characters`;
  // the planted requests' rows: the live agents' (the canned rows are Ana's and Ben's), in main's form or (a leak) holding the planted value
  const live = (rows as Array<{ decision: string; action: string; agent?: string }>).filter((r) => names.has(r.agent) && PERM.includes(r.decision) && (r.action === want || has(r.action, m)));
  const text = JSON.stringify(rows);
  const only = (...d: string[]) => live.filter((r) => d.includes(r.decision));
  assert.ok(!only('auto-allow-all').some((r) => has(r.action, m)), `simulator Activity (Allow all, automatic): no planted text: ${JSON.stringify(only('auto-allow-all'))}`);
  assert.ok(!only('allowed-once', 'allowed-session', 'denied').some((r) => has(r.action, m)), `simulator Activity (approved or denied by the person): no planted text: ${JSON.stringify(only('allowed-once', 'allowed-session', 'denied'))}`);
  assert.ok(!only('auto-session-grant').some((r) => has(r.action, m)), `simulator Activity (session grant, automatic): no planted text: ${JSON.stringify(only('auto-session-grant'))}`);
  assert.ok(!only('auto-app-review').some((r) => has(r.action, m)), `simulator Activity (app reviewer, automatic): no planted text: ${JSON.stringify(only('auto-app-review'))}`);
  assert.deepStrictEqual(live.map((r) => r.decision).sort(), [...PERM].sort(), `every live permission flow made one row: ${JSON.stringify(rows.slice(0, 12).map((r) => [r.decision, (r as { agent?: string }).agent, r.action]))}`);
  assert.deepStrictEqual(live.map((r) => r.action), PERM.map(() => want), 'the live rows are in main\'s form');
  assert.ok(!has(text, m), 'simulator Activity: no planted text anywhere');
}

async function unreadable(): Promise<void> {
  // review of #2332 (R9): an old log that does not parse, or is over the 8 MB read limit, loads as empty and is written over at once (its text does not wait for the next row)
  for (const how of ['corrupt', 'oversize'] as const) {
    const m = marker();
    const file = path.join(dir, `unreadable-${how}.json`);
    const row = JSON.stringify({ t: '2026-11-20T10:00:00.000Z', ...who, action: `run echo ${m}`, decision: 'allowed-once' });
    fs.writeFileSync(file, how === 'corrupt' ? `{"version":1,"rows":[${row},` : `{"version":1,"rows":[${row}],"pad":"${'x'.repeat(8 * 1024 * 1024 + 10)}"}`);
    const st = new ActivityStore(file, { ...noTimer, env: {} });
    st.load();
    assert.strictEqual(st.all().length, 0, `${how}: an empty log`);
    st.flush();
    assert.ok(!has(fs.readFileSync(file, 'utf8'), m), `activity.json unreadable old file (${how}): written over on the first read`);
  }
}

main()
  .then(simulator)
  .then(simulatorLive)
  .then(unreadable)
  .then(() => console.log('marker-activity: ok'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => fs.rmSync(dir, { recursive: true, force: true }));
