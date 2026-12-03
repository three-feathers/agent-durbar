/**
 * Previous sessions: list, pin/hide and delete (spec 006 FR-024..FR-032, issue #368): `npm run test:runtime`. Fake adapter, fake
 * Copilot client and in-memory deps only: nothing is deleted, no session is started, no credits.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { FakeAdapter } from '../src/adapters/fake';
import { CODEX_CAPABILITIES } from '../src/adapters/codex';
import { CLAUDE_CAPABILITIES, CLAUDE_SDK_CAPABILITIES } from '../src/adapters/claude';
import { COPILOT_CAPABILITIES } from '../src/adapters/copilot';
import { FolderStore } from '../src/main/folders';
import { ALREADY_DELETING, BEING_OPENED, IN_OFFICE, NOT_AVAILABLE, NO_DELETE, PrevSessions, listPreviousOp, markOp, openIdsOf } from '../src/main/prevsessions';
import type { PrevDeps } from '../src/main/prevsessions';
import { listedTitle, nextTask, restoredTitlesOp } from '../src/main/restoredtitles';
import type { RestoredTitleDeps } from '../src/main/restoredtitles';
import { sessionIdOk } from '../src/shared/sessionid';
import type { AgentInfo } from '../src/shared/api';
import type { PreviousSession } from '../src/adapters/history';
import { CHANGE_TOOLS, READ_TOOLS } from '../src/main/mcp/tools';
import { FakeClient, TestAdapter } from './fakes/copilot-sdk';
import { ShownError } from '../src/shared/shownerror';

const ROOT = path.resolve(__dirname, '..', '..');
const UUID = (n: number): string => `a1b2c3d4-0000-4000-8000-${String(n).padStart(12, '0')}`;
const abs = (p: string): string => path.resolve('/', p);
const prev = (n: number, days: number): PreviousSession => ({ id: UUID(n), title: `Secret prompt text ${n}`, startTime: Date.UTC(2026, 9, 20 - days), modifiedTime: Date.UTC(2026, 9, 20 - days, 12), branch: 'main' });
const agent = (id: string, cwd = abs('proj')): AgentInfo => ({ id, name: 'proj', cwd, folders: [cwd], permMode: 'read-only', adapterId: 'fake' }) as unknown as AgentInfo;

interface Rig {
  d: PrevDeps;
  ad: FakeAdapter;
  store: FolderStore;
  logged: Array<[string, string]>;
  agents: Map<string, AgentInfo>;
  resume: Map<string, string>;
  sessions: PrevSessions;
  dir: string;
}
function rig(opts: { deleteSession?: boolean; list?: PreviousSession[] } = {}): Rig {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-prev-'));
  const store = new FolderStore(path.join(dir, 'folders.json'));
  store.upsert({ workspace: abs('proj'), permMode: 'read-only' });
  const ad = new FakeAdapter({ capabilities: { deleteSession: opts.deleteSession !== false }, previous: opts.list ?? [prev(1, 2), prev(2, 5), prev(3, 9)] });
  const agents = new Map<string, AgentInfo>([['card-1', agent('card-1')]]);
  const resume = new Map<string, string>();
  const logged: Array<[string, string]> = [];
  const d: PrevDeps = {
    agents,
    router: { forAgent: () => ad, adapterIdOf: () => 'fake' },
    store,
    wsKey: (a) => a.cwd,
    resumeIdFor: (id) => resume.get(id) ?? id,
    appName: () => 'Fake agent',
    log: (_a, dec, action) => logged.push([dec, action]),
  };
  return { d, ad, store, logged, agents, resume, sessions: new PrevSessions(d), dir };
}
const cleanup = (r: Rig): void => fs.rmSync(r.dir, { recursive: true, force: true });

async function main(): Promise<void> {
  // ---- the strict id allow-list (also in the folder store and the adapters)
  {
    for (const ok of [UUID(1), 'thr_0', 'abc-DEF_123', 'a']) assert.ok(sessionIdOk('copilot', ok), ok);
    const bad = ['../x', '..\\x', '..', 'a/../b', 'C:\\x', 'C:/x', 'c:x', '/etc/passwd', '\\\\host\\share', '', 'a'.repeat(101), 'a\u0000b', 'a\nb', 'a\tb', '.x', 'a.b', 'a b', '-x', '%2e%2e', 5, null, undefined, {}];
    for (const id of bad) for (const ad of ['copilot', 'claude', 'codex', 'fake', undefined]) assert.ok(!sessionIdOk(ad, id), `${String(ad)} refuses ${JSON.stringify(id)}`);
  }

  // ---- delete: refused ids never reach the adapter
  {
    // the bad ids are IN the runtime's list, so only the allow-list (not the list re-check) can stop them
    const evil = ['../x', '..\\x', 'C:\\x', '/abs/path', 'a'.repeat(101), 'a\u0000b', 'a\nb'];
    const r = rig({ list: evil.map((id, i) => ({ ...prev(i + 1, 1), id })) });
    for (const id of [...evil, '', 5, null]) {
      const res = await r.sessions.delete('card-1', id);
      assert.strictEqual(res.ok, false, JSON.stringify(id));
    }
    assert.deepStrictEqual(r.ad.deleteCalls, [], 'the adapter was never called for a bad id');
    assert.deepStrictEqual(r.logged, []);
    cleanup(r);
  }

  // ---- delete: no capability, unknown agent
  {
    const r = rig({ deleteSession: false });
    assert.strictEqual(r.ad.deleteSession, undefined, 'no member without the flag');
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: false, error: NO_DELETE });
    assert.deepStrictEqual(await r.sessions.delete('nope', UUID(1)), { ok: false, error: 'unknown agent' });
    assert.deepStrictEqual(await r.sessions.delete(7, UUID(1)), { ok: false, error: 'unknown agent' });
    assert.deepStrictEqual(r.ad.deleteCalls, []);
    cleanup(r);
  }

  // ---- delete: a card that appears while the list is being re-read (e.g. a lazy restore) still stops the delete (review of PR #379)
  {
    const r = rig();
    const orig = r.ad.listPreviousSessions!.bind(r.ad);
    r.ad.listPreviousSessions = async (cwd, exclude) => {
      const list = await orig(cwd, exclude);
      r.agents.set('late-card', agent('late-card'));
      r.resume.set('late-card', UUID(1));
      return list;
    };
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: false, code: 'in-office', agentId: 'late-card', error: IN_OFFICE });
    assert.deepStrictEqual(r.ad.deleteCalls, [], 'the adapter was never asked');
    assert.deepStrictEqual(r.logged, []);
    cleanup(r);
  }

  // ---- delete: refused for a session that still has a card, by every route (Clarifications Q1)
  {
    const r = rig();
    // a card whose Durbar id is the session id
    r.agents.set(UUID(1), agent(UUID(1)));
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: false, code: 'in-office', agentId: UUID(1), error: IN_OFFICE });
    // a card whose resume id is the session id (Codex: the thread id), lazy or ended: it is just a card in the map
    r.agents.set('durbar-x', agent('durbar-x'));
    r.resume.set('durbar-x', UUID(2));
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(2)), { ok: false, code: 'in-office', agentId: 'durbar-x', error: IN_OFFICE });
    // live in the adapter with no card at all
    const sid = await r.ad.start({ workspace: abs('proj'), permissionMode: 'read-only', sessionId: UUID(3) });
    assert.strictEqual(sid, UUID(3));
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(3)), { ok: false, code: 'in-office', error: IN_OFFICE });
    assert.deepStrictEqual(r.ad.deleteCalls, [], 'the adapter was never asked');
    assert.deepStrictEqual(r.logged, [], 'a refusal writes no activity row');
    assert.strictEqual((r.ad as unknown as { previous: unknown[] }).previous.length, 3, 'nothing was deleted');
    // after the card is removed it can go
    r.agents.delete(UUID(1));
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: true });
    cleanup(r);
  }

  // ---- delete: not in this folder's list; adapter error; success drops marks and logs once, with no title
  {
    const r = rig();
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(9)), { ok: false, error: NOT_AVAILABLE });
    assert.deepStrictEqual(r.ad.deleteCalls, [], 'not in the list: not asked');
    // adapter error (the runtime lost it): passed on, nothing else changes
    const orig = r.ad.deleteSession!;
    r.ad.deleteSession = async () => {
      throw new ShownError('session gone\nfrom disk');
    };
    r.store.markPrevious(abs('proj'), 'fake', UUID(1), 'pin');
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: false, error: 'session gone from disk' });
    assert.deepStrictEqual(r.store.get(abs('proj'))?.prevPinned, [{ src: 'fake', id: UUID(1) }], 'the pin stays');
    assert.deepStrictEqual(r.logged, [], 'no row on an error');
    r.ad.deleteSession = orig;
    r.store.addOpenSession(abs('proj'), UUID(1), undefined);
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: true });
    assert.deepStrictEqual(r.ad.deleteCalls, [UUID(1)]);
    assert.ok(!r.store.get(abs('proj'))?.prevPinned, 'the pin went with the session');
    assert.ok(!r.store.get(abs('proj'))?.openSessions, 'and any saved open session');
    assert.deepStrictEqual(r.logged, [['session-deleted', 'Session deleted · Fake agent · a1b2c3d4 · last used 2026-10-18']], 'one row: short id and date, no title');
    assert.ok(!JSON.stringify(r.logged).includes('Secret prompt'), 'the title is never logged');
    assert.deepStrictEqual((await listPreviousOp(r.d, 'card-1')).sessions.map((s) => s.id), [UUID(2), UUID(3)], 'gone from the list');
    cleanup(r);
  }

  // ---- delete: in flight (delete twice, resume and delete)
  {
    const r = rig();
    let release: () => void = () => undefined;
    const gate = new Promise<void>((res) => (release = res));
    const orig = r.ad.deleteSession!;
    r.ad.deleteSession = async (id) => {
      await gate;
      return orig(id);
    };
    const first = r.sessions.delete('card-1', UUID(1));
    await new Promise((res) => setTimeout(res, 5));
    assert.ok(r.sessions.isDeleting(UUID(1)));
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(1)), { ok: false, error: ALREADY_DELETING });
    assert.strictEqual(r.sessions.beginResume(UUID(1)), false, 'resume of an id being deleted is refused');
    assert.strictEqual(r.sessions.beginResume(UUID(2)), true);
    assert.deepStrictEqual(await r.sessions.delete('card-1', UUID(2)), { ok: false, error: BEING_OPENED }, 'delete of an id being resumed is refused');
    r.sessions.endResume(UUID(2));
    release();
    assert.deepStrictEqual(await first, { ok: true });
    assert.strictEqual(r.logged.length, 1, 'one row for one delete');
    assert.ok(!r.sessions.isDeleting(UUID(1)), 'the guard is released');
    cleanup(r);
  }

  // ---- list: open sessions are left out by Durbar id AND resume id (FR-032); marks filtered to present ids
  {
    const r = rig();
    r.agents.set('durbar-x', agent('durbar-x'));
    r.resume.set('durbar-x', UUID(2));
    assert.deepStrictEqual([...openIdsOf(r.d)].sort(), ['card-1', 'durbar-x', UUID(2)].sort());
    r.store.markPrevious(abs('proj'), 'fake', UUID(1), 'pin');
    r.store.markPrevious(abs('proj'), 'fake', UUID(3), 'hide');
    r.store.markPrevious(abs('proj'), 'fake', UUID(8), 'hide'); // not in the list: inert
    r.store.markPrevious(abs('proj'), 'copilot', UUID(1), 'pin'); // another source: not ours
    const l = await listPreviousOp(r.d, 'card-1');
    assert.deepStrictEqual(l.sessions.map((s) => s.id), [UUID(1), UUID(3)], 'the card by resume id is not listed');
    assert.deepStrictEqual([l.pinned, l.hidden], [[UUID(1)], [UUID(3)]]);
    assert.deepStrictEqual(await listPreviousOp(r.d, 'nope'), { ok: false, error: 'unknown agent', sessions: [], pinned: [], hidden: [] });
    cleanup(r);
  }

  // ---- mark
  {
    const r = rig();
    assert.deepStrictEqual(markOp(r.d, 'card-1', 'fake', UUID(1), 'pin'), { ok: true });
    assert.deepStrictEqual(markOp(r.d, 'card-1', 'vscode', 'h1/c1', 'hide'), { ok: true });
    assert.deepStrictEqual(r.store.get(abs('proj'))?.prevPinned, [{ src: 'fake', id: UUID(1) }]);
    assert.strictEqual(markOp(r.d, 'nope', 'fake', UUID(1), 'pin').ok, false, 'unknown agent');
    assert.strictEqual(markOp(r.d, 'card-1', 'codex', UUID(1), 'pin').ok, false, "another agent app's source");
    assert.strictEqual(markOp(r.d, 'card-1', '../x', UUID(1), 'pin').ok, false);
    assert.strictEqual(markOp(r.d, 'card-1', 'fake', UUID(1), 'delete').ok, false, 'unknown action');
    for (const bad of ['../x', '..\\x', 'C:\\x', '/abs', '', 'a'.repeat(101), 'a\u0000b', 'h/c']) assert.strictEqual(markOp(r.d, 'card-1', 'fake', bad, 'pin').ok, false, JSON.stringify(bad));
    for (const bad of ['../x/y', 'a/../b', 'h1', 'h1/c1/c2', '/h/c', 'C:/h/c']) assert.strictEqual(markOp(r.d, 'card-1', 'vscode', bad, 'pin').ok, false, JSON.stringify(bad));
    assert.strictEqual(r.store.get(abs('proj'))?.prevPinned?.length, 1, 'refusals wrote nothing');
    cleanup(r);
  }

  // ---- Copilot: client.deleteSession on a fake client; a live id and a bad id never reach it
  {
    const fake = new FakeClient();
    const ad = new TestAdapter(fake);
    assert.strictEqual(ad.capabilities.deleteSession, true);
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-prev-cop-'));
    try {
      const sid = await ad.start({ workspace: dir, permissionMode: 'read-only', sessionId: UUID(5) });
      fake.onDisk.add(UUID(6));
      await assert.rejects(() => ad.deleteSession!(sid), /open/, 'a live id is refused');
      for (const bad of ['../x', '..\\x', 'C:\\x', '/abs', '', 'a'.repeat(101), 'a\u0000b']) await assert.rejects(() => ad.deleteSession!(bad), /not a session id/, JSON.stringify(bad));
      assert.deepStrictEqual(fake.deleted, [], 'the client was never asked');
      await ad.deleteSession!(UUID(6));
      assert.deepStrictEqual(fake.deleted, [UUID(6)]);
      await assert.rejects(() => ad.deleteSession!(UUID(6)), /not found/, 'the runtime error is passed on');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  // ---- reachability (Vikram's review of #373): only the window's IPC can delete
  {
    const names = [...READ_TOOLS, ...CHANGE_TOOLS].map((t) => t.name);
    assert.ok(!names.some((n) => /delete|prev|history|session/i.test(n)), `no MCP tool deletes or touches previous sessions: ${names.join(', ')}`);
    const read = (rel: string): string => fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n'); // Windows checkouts have CRLF: the line rules below use ^ and $
    const walk = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name)) : /\.(ts|js)$/.test(e.name) ? [path.join(dir, e.name)] : []));
    const DELETE_WORDS = /sessions:delete|deletePrevious|PrevSessions|prevsessions|\.deleteSession\b|deleteSessionOf/;
    // main-process files that other features run through: the MCP server and tools, remote control and channels, schedules, the shared ops
    const guarded = [...walk('src/main/mcp'), 'src/main/mcpipc.ts', 'src/main/mcpstore.ts', 'src/main/mcpfiles.ts', 'src/main/remoteops.ts', 'src/main/schedules.ts', 'src/main/agentops.ts', 'src/main/daily.ts', ...walk('src/shared').filter((f) => !/shared[\\/]api\.ts$/.test(f))]; // api.ts only types the bridge
    for (const f of guarded) assert.ok(!DELETE_WORDS.test(read(f)), `${f} has no path to delete a session`);
    // in src/main only src/main/ipc/previous.ts (the window's IPC, spec 045 FR-060) and prevsessions.ts name it; main.ts only passes the dependencies to it
    // simguard.ts (spec 010 FR-028) only names the capability flag for the simulator's stand-in, whose every member refuses
    // spec 095 (T021): the conversation search's scope takes only `openIdsOf` from prevsessions.ts (open sessions left out), and names no delete
    for (const f of walk('src/main')) if (!/src\/main\/(ipc\/previous|prevsessions|simguard)\.ts$/.test(f.replace(/\\/g, '/'))) assert.ok(!DELETE_WORDS.test(/src\/main\/convscope\.ts$/.test(f.replace(/\\/g, '/')) ? read(f).replace("import { openIdsOf } from './prevsessions';", '') : read(f)), `${f} does not reach the delete`);
    assert.ok(read('src/main/convscope.ts').includes("import { openIdsOf } from './prevsessions';"), 'the search scope imports only openIdsOf from prevsessions.ts');
    assert.ok(!/\.deleteSession\s*\(/.test(read('src/main/simguard.ts')), 'simguard.ts never calls deleteSession');
    // adapters: only the delete members themselves and the router helper
    for (const f of walk('src/adapters')) if (!/\/(copilot|codex|fake|router|types|capabilities)\.ts$/.test(f.replace(/\\/g, '/'))) assert.ok(!/\bdeleteSession\b/.test(read(f)), `${f} does not delete sessions`);
    const main = read('src/main/ipc/previous.ts');
    assert.strictEqual((main.match(/'sessions:delete'/g) ?? []).length, 1, 'one registration');
    assert.ok(/ipcHandle\('sessions:delete'/.test(main), 'registered through ipcHandle (the sender check)');
    assert.strictEqual((main.match(/prevSessions\.delete\(/g) ?? []).length, 1, 'called from that one handler only');
    assert.ok(!/ipcMain\.(handle|on)\('sessions:/.test(main));
    // nothing else in ipc/previous.ts names the delete: every line that does is the single registration (`ipcHandle('sessions:delete', ... prevSessions.delete(`)
    const namers = main.split(/\r?\n/).filter((l) => /deleteSessionOf|\.deleteSession\(|'sessions:delete'|prevSessions\.delete\(/.test(l.replace(/^\s*\/\/.*$/, '')));
    assert.strictEqual(namers.length, 1, `one line in ipc/previous.ts reaches the delete: ${namers.join(' | ')}`);
    assert.ok(/^\s*ipcHandle\('sessions:delete', \(_e, id: unknown, sessionId: unknown\) => prevSessions\.delete\(id, sessionId\)\);$/.test(namers[0]));
    // Known limit (spec 006 R2): this reads source text, so an obfuscated call (a computed property name, a string built at run time) would not be seen.
    // Clarifications Q1: Delete… is offered only on a row of Previous sessions, never on an office card, List-view row, card menu or chat header
    const app = read('src/renderer/app.js');
    const from = app.indexOf('function openPrevMenu(');
    const to = app.indexOf('\nasync function deletePrev(');
    assert.ok(from > 0 && to > from);
    // spec 083: the Notes drawer's own row menu has a Delete… of its own (a note, not a session). It is excluded by its function (up to the next section marker),
    // and proven to be that: it never uses the Previous sessions action name, the session delete or its dialog.
    const nFrom = app.indexOf('function openNoteMenu(');
    const nTo = app.indexOf('\n/* ---- notes in the "/" list', nFrom);
    assert.ok(nFrom > 0 && nTo > nFrom && (nTo <= from || nFrom >= to), 'the notes row menu is found, apart from the Previous sessions menu');
    const notesMenu = app.slice(nFrom, nTo);
    assert.ok(/data-nmact="\$\{act\}"|data-nmact/.test(notesMenu) && !/data-pact|deletePrev|bridge\.deletePrevious|prevItem/.test(notesMenu), 'the notes Delete… is the notes menu\'s own (data-nmact), not Previous sessions\'');
    const cuts = [[from, to], [nFrom, nTo]].sort((x, y) => x[0] - y[0]);
    const outside = app.slice(0, cuts[0][0]) + app.slice(cuts[0][1], cuts[1][0]) + app.slice(cuts[1][1]);
    const inMenu = app.slice(from, to);
    assert.ok(inMenu.includes('Delete…'));
    assert.ok(!/Delete…|data-pact="delete"/.test(outside.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '')), 'no other menu or header offers Delete…');
    assert.strictEqual((app.match(/bridge\.deletePrevious\(/g) ?? []).length, 1, 'one caller of the bridge delete');
    // the renderer sends ids only: the bridge has no path argument for delete
    assert.ok(/deletePrevious: \(id, sessionId\) => ipcRenderer\.invoke\('sessions:delete', id, sessionId\)/.test(read('src/preload/preload.ts')));
  }

  // ---- spec 059 FR-180: a restored "Not started" desk takes its title from the agent app's own listing, nothing saved
  {
    const lazy = (id: string, extra: Partial<AgentInfo> = {}): AgentInfo => ({ ...agent(id), lazy: true, resumeLast: true, ...extra }) as AgentInfo;
    const tRig = (list: PreviousSession[], caps: Record<string, unknown> = { listAtStart: true }): { d: RestoredTitleDeps; ad: FakeAdapter; agents: Map<string, AgentInfo>; pushed: string[]; calls: Array<{ cwd: string; exclude: string[] }> } => {
      const ad = new FakeAdapter({ capabilities: caps, previous: list });
      const calls: Array<{ cwd: string; exclude: string[] }> = [];
      const real = ad.listPreviousSessions!;
      ad.listPreviousSessions = async (cwd, exclude) => (calls.push({ cwd, exclude: [...(exclude ?? [])] }), real(cwd, exclude));
      const agents = new Map<string, AgentInfo>();
      const pushed: string[] = [];
      return { d: { agents, router: { forAgent: () => ad, adapterIdOf: () => 'fake' }, resumeIdFor: (id) => id, push: (a) => pushed.push(`${a.id}=${a.title}`) }, ad, agents, pushed, calls };
    };
    const SN = require(path.join(ROOT, 'src', 'renderer', 'sessionname.js')) as { displayName(alias: unknown, title: unknown, folder: string): string };
    // applied to restored lazy desks: one listing per folder and app, the desk's own id found although it is in the office
    {
      const r = tRig([prev(1, 1), prev(2, 2), { ...prev(3, 3), title: 'Untitled session' }]);
      for (const id of [UUID(1), UUID(2), UUID(3), UUID(4)]) r.agents.set(id, lazy(id));
      r.agents.get(UUID(2))!.alias = 'My name'; // FR-014: the alias still wins
      r.agents.set('other', agent('other', abs('elsewhere'))); // another folder's open session: left out of the listing
      const n = await restoredTitlesOp(r.d, [UUID(1), UUID(2), UUID(3), UUID(4)]);
      assert.strictEqual(n, 2);
      assert.strictEqual(r.calls.length, 1, 'one listing for the folder');
      assert.ok(!r.calls[0].exclude.includes(UUID(1)) && r.calls[0].exclude.includes('other'), 'the desks themselves are not excluded; other open sessions are');
      assert.strictEqual(r.agents.get(UUID(1))!.title, 'Secret prompt text 1', 'the listed title');
      assert.deepStrictEqual(r.pushed, [`${UUID(1)}=Secret prompt text 1`, `${UUID(2)}=Secret prompt text 2`], 'the window is told');
      assert.strictEqual(SN.displayName(r.agents.get(UUID(1))!.alias, r.agents.get(UUID(1))!.title, 'proj #2'), 'Secret prompt text 1');
      assert.strictEqual(SN.displayName(r.agents.get(UUID(2))!.alias, r.agents.get(UUID(2))!.title, 'proj #3'), 'My name', 'the alias still wins (FR-014)');
      assert.strictEqual(r.agents.get(UUID(3))!.title, undefined, "the list's placeholder is no title");
      assert.strictEqual(r.agents.get(UUID(4))!.title, undefined, 'a session not in the listing keeps its folder name');
      assert.strictEqual(SN.displayName(undefined, r.agents.get(UUID(4))!.title, 'proj #4'), 'proj #4');
      assert.strictEqual(listedTitle({ title: 'Untitled session' }), undefined);
      assert.strictEqual(listedTitle(undefined), undefined);
    }
    // deferred: nothing is listed inside the caller's turn (Claude's listing reads files synchronously), and one folder per task
    {
      const r = tRig([prev(1, 1), prev(2, 2)]);
      r.agents.set(UUID(1), lazy(UUID(1)));
      r.agents.set(UUID(2), lazy(UUID(2), { cwd: abs('proj2'), folders: [abs('proj2')] }));
      const p = restoredTitlesOp(r.d, [UUID(1), UUID(2)]);
      assert.strictEqual(r.calls.length, 0, 'deferral: previousSessionsOf is not called before restoredTitlesOp returns');
      for (let i = 0; i < 20; i++) await Promise.resolve();
      assert.strictEqual(r.calls.length, 0, 'deferral: a macrotask, not only a microtask (the window\'s IPC runs first)');
      assert.strictEqual(await p, 2);
      assert.strictEqual(r.calls.length, 2, 'deferral: previousSessionsOf is called after it');
      const t = tRig([prev(1, 1), prev(2, 2)]);
      t.agents.set(UUID(1), lazy(UUID(1)));
      t.agents.set(UUID(2), lazy(UUID(2), { cwd: abs('proj2'), folders: [abs('proj2')] }));
      const order: string[] = [];
      const listing = t.ad.listPreviousSessions!;
      t.ad.listPreviousSessions = async (cwd, ex) => (order.push('list ' + path.basename(cwd)), listing(cwd, ex));
      await restoredTitlesOp({ ...t.d, pause: async () => { order.push('pause'); await nextTask(); } }, [UUID(1), UUID(2)]);
      assert.deepStrictEqual(order, ['pause', 'list proj', 'pause', 'list proj2'], 'one folder per task: a pause before each listing');
      // a listing that never answers (a client start with no timeout) holds back no other folder
      const h = tRig([prev(1, 1), prev(2, 2)]);
      h.agents.set(UUID(1), lazy(UUID(1)));
      h.agents.set(UUID(2), lazy(UUID(2), { cwd: abs('proj2'), folders: [abs('proj2')] }));
      const hListing = h.ad.listPreviousSessions!;
      h.ad.listPreviousSessions = async (cwd, ex) => (path.basename(cwd) === 'proj' ? new Promise<PreviousSession[]>(() => undefined) : hListing(cwd, ex)); // only the second folder reaches the recording listing
      void restoredTitlesOp(h.d, [UUID(1), UUID(2)]); // never resolves: its first folder hangs
      for (let i = 0; i < 10; i++) await nextTask();
      assert.deepStrictEqual([h.calls.map((c) => path.basename(c.cwd)), h.agents.get(UUID(2))!.title, h.pushed], [['proj2'], 'Secret prompt text 2', [`${UUID(2)}=Secret prompt text 2`]], 'a hung folder does not hold back the next: the second folder is listed and titled');
      assert.strictEqual(h.agents.get(UUID(1))!.title, undefined);
    }
    // a failing listing changes nothing
    {
      const r = tRig([prev(1, 1)]);
      r.agents.set(UUID(1), lazy(UUID(1)));
      r.ad.listPreviousSessions = async () => { throw new Error('runtime down'); };
      assert.strictEqual(await restoredTitlesOp(r.d, [UUID(1)]), 0);
      assert.strictEqual(r.agents.get(UUID(1))!.title, undefined);
      assert.deepStrictEqual(r.pushed, []);
    }
    // a desk that started, was removed or got a title while the listing ran is not touched; one that had a title is not even asked
    {
      const r = tRig([prev(1, 1), prev(2, 2), prev(3, 3), prev(4, 4)]);
      for (const id of [UUID(1), UUID(2), UUID(3)]) r.agents.set(id, lazy(id));
      r.agents.set(UUID(4), lazy(UUID(4), { title: 'Own title' }));
      const real = r.ad.listPreviousSessions!;
      r.ad.listPreviousSessions = async (cwd, ex) => {
        const out = await real(cwd, ex);
        r.agents.get(UUID(1))!.lazy = false; // it started (ensureLive)
        r.agents.get(UUID(2))!.title = 'Runtime title'; // its own title event came first
        r.agents.delete(UUID(3)); // removed
        return out;
      };
      assert.strictEqual(await restoredTitlesOp(r.d, [UUID(1), UUID(2), UUID(3), UUID(4)]), 0);
      assert.strictEqual(r.agents.get(UUID(1))!.title, undefined);
      assert.strictEqual(r.agents.get(UUID(2))!.title, 'Runtime title');
      assert.strictEqual(r.agents.get(UUID(4))!.title, 'Own title');
      assert.deepStrictEqual(r.pushed, []);
      const r2 = tRig([prev(1, 1)]);
      r2.agents.set(UUID(1), lazy(UUID(1), { lazy: false }));
      r2.agents.set(UUID(2), lazy(UUID(2), { title: 'Has one' }));
      r2.agents.set(UUID(3), lazy(UUID(3), { resumeLast: undefined })); // a fresh desk, not a restored session
      assert.strictEqual(await restoredTitlesOp(r2.d, [UUID(1), UUID(2), UUID(3), 'gone']), 0);
      assert.strictEqual(r2.calls.length, 0, 'nothing to title: no listing');
    }
    // an app whose listing would start a process (no listAtStart, as Codex), or one that is being updated, is not asked
    {
      const r = tRig([prev(1, 1)], {});
      r.agents.set(UUID(1), lazy(UUID(1)));
      assert.strictEqual(await restoredTitlesOp(r.d, [UUID(1)]), 0);
      assert.strictEqual(r.calls.length, 0, 'not asked without listAtStart');
      const h = tRig([prev(1, 1)]);
      h.agents.set(UUID(1), lazy(UUID(1)));
      const heldFor: Array<string | undefined> = [];
      assert.strictEqual(await restoredTitlesOp({ ...h.d, held: (app) => (heldFor.push(app), true) }, [UUID(1)]), 0);
      assert.deepStrictEqual(heldFor, ['fake']);
      assert.strictEqual(h.calls.length, 0, 'not asked during an update');
      assert.ok(CODEX_CAPABILITIES.history && CODEX_CAPABILITIES.listAtStart !== true, 'Codex is not asked at startup (each thread/list starts an app-server)');
      assert.ok(CLAUDE_CAPABILITIES.listAtStart === true && CLAUDE_SDK_CAPABILITIES.listAtStart === true && COPILOT_CAPABILITIES.listAtStart === true, 'Claude (its own files) and Copilot (its one shared client) are');
    }
  }

  console.log('prevsessions: all checks passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
