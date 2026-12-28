/**
 * Spec 012 FR-524 (issue #2430): what main filed under a Codex thread that was replaced (it was empty) follows the new thread, through the
 * real first-message chain (`sendWithFirstMessage`), folder store, notes store and adapter. No process, no account: the fake app-server.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { CodexAdapter } from '../src/adapters/codex';
import type { AgentInfo } from '../src/shared/api';
import { sendWithFirstMessage } from '../src/main/agentops';
import { FirstMessage } from '../src/main/firstmessage';
import { FolderStore } from '../src/main/folders';
import { fingerprint, NoteSentStore } from '../src/main/notesent';
import { memorySource } from '../src/main/memorynote';
import { NotesOps } from '../src/main/notesops';
import { NotesStore } from '../src/main/notesstore';
import { folderFirstSent, rulesSources, sessionTarget } from '../src/main/rulessource';
import { followReplacedSession } from '../src/main/sessionmove';
import { FakeCodexServer } from './fakes/codex-app-server';
import { tmpDir } from './test-tmp';

type Mods = { follow: typeof followReplacedSession; FolderStore: typeof FolderStore; NotesStore: typeof NotesStore; NoteSentStore: typeof NoteSentStore; CodexAdapter: typeof CodexAdapter; NotesOps: typeof NotesOps };
const real: Mods = { follow: followReplacedSession, FolderStore, NotesStore, NoteSentStore, CodexAdapter, NotesOps };
type Rig = Awaited<ReturnType<typeof rig>>;

async function rig(m: Mods) {
  const root = tmpDir('durbar-replaced-');
  const ws = path.join(root, 'work');
  fs.mkdirSync(ws);
  const server = new FakeCodexServer({});
  const ad = new m.CodexAdapter({ spawn: server.spawn, locate: async () => ({ path: path.join(os.tmpdir(), 'fake-codex-bin'), version: '0.163.0' }), platform: 'linux', env: {}, appVersion: '9.9.9', closeGraceMs: 20, killGraceMs: 20 });
  const start = { workspace: ws, permissionMode: 'read-only' as const, quiet: true };
  const sid = await ad.start(start);
  const store = new m.FolderStore(path.join(root, 'folders.json'));
  store.load();
  store.upsert({ workspace: ws, permMode: 'read-only' });
  const agents = new Map<string, AgentInfo>();
  for (const id of [sid, OTHER]) agents.set(id, { id, cwd: ws, name: 'work', adapterId: 'codex' } as AgentInfo);
  const resumeIdFor = (id: string): string => ad.resumeIdOf(id) ?? id;
  const target = sessionTarget<AgentInfo>({ agent: (id) => agents.get(id), wsKey: () => ws, resumeIdFor });
  const record = folderFirstSent({ store: () => store, target, keyId: () => '0123abcd' });
  const sent = new m.NoteSentStore(path.join(root, 'note-sent.json'));
  const rules = rulesSources({ state: () => ({ general: { text: 'Be brief.', from: 'you', send: true }, floors: [] }) as never, floorOf: () => undefined, sent: record.sent, keyOf: record.keyOf, sameKey: record.sameKey });
  const memory = memorySource({ roots: () => [root], startRoots: () => [root], names: () => [], keyOf: (id, dir) => fingerprint('codex', resumeIdFor(id), dir), sent });
  const first = new FirstMessage([...rules, memory], { skipped: (id) => record.skipped(id) });
  const notes = new m.NotesStore(path.join(root, 'notes'));
  const ops = new m.NotesOps({ agents, store: () => notes, resumeIdFor, adapterIdOf: () => 'codex', folderValues: () => [], sessionValues: () => [] });
  const noteKey = (id: string): string => fingerprint('codex', id, root);
  const follow = (): Promise<void> => m.follow({ adapter: () => ad, resumeIdFor, chat: () => ({ ws, src: 'codex' }), store: () => store, notes: () => ops, moveMemoryNote: (_id, from, to) => sent.move(noteKey(from), noteKey(to)) }, sid);
  /** the chat's message, after a mode switch reopened it */
  const switchAndSend = async (mode: 'ask' | 'read-only' = 'ask', text = 'hi'): Promise<string> => {
    ad.setPermMode(sid, mode);
    await ad.send(sid, { text });
    await server.flush();
    return resumeIdFor(sid);
  };
  const renames = (): unknown[] => server.requests('thread/name/set').map((r) => (r.params as { name: string }).name);
  return { root, ws, start, server, ad, sid, store, record, sent, first, ops, follow, resumeIdFor, noteKey, switchAndSend, renames };
}

const OTHER = 'thr_other';
const GENERAL = 'a'.repeat(16);
/** Another chat of the same folder with a record of every kind. */
async function other(r: Rig): Promise<() => Promise<void>> {
  assert.ok(r.store.setSessionName(r.ws, 'codex', OTHER, 'Theirs', { inApp: true }));
  assert.ok(r.store.recordFirstSent(r.ws, OTHER, 'general', GENERAL));
  r.store.addOpenSession(r.ws, OTHER, 'codex');
  assert.ok(r.store.setSessionMode(r.ws, OTHER, 'ask'));
  assert.ok(r.store.setSessionMcpOff(r.ws, OTHER, ['theirs']));
  r.sent.commit(r.noteKey(OTHER));
  assert.ok((await r.ops.save(OTHER, { role: 'user', ord: 0, text: 'their note' })).ok);
  return async () => {
    assert.strictEqual(r.store.sessionNameOf(r.ws, 'codex', OTHER)?.name, 'Theirs', 'another chat keeps its name');
    assert.strictEqual(r.store.firstSentOf(r.ws, OTHER)?.parts[0]?.digest, GENERAL, 'another chat keeps its rules record');
    assert.ok(r.store.load().some((f) => f.openSessions?.some((x) => x.id === OTHER)), 'another chat stays open');
    assert.deepStrictEqual(r.store.get(r.ws)?.sessionModes, [{ id: OTHER, mode: 'ask' }], 'only the old id leaves the saved modes');
    assert.deepStrictEqual(r.store.get(r.ws)?.sessionMcpOff, [{ id: OTHER, off: ['theirs'] }], 'only the old id leaves the saved MCP switches');
    assert.ok(r.sent.has(r.noteKey(OTHER)), 'another chat keeps its memory note record');
    assert.deepStrictEqual(await linkOf(r, 'their note'), OTHER, 'another chat keeps its note');
  };
}
async function linkOf(r: Rig, text: string): Promise<string | undefined> {
  const list = await r.ops.list(r.sid);
  assert.ok('notes' in list);
  return list.notes.find((n) => n.text === text)?.source?.session;
}

/** The first message of a chat, after a mode switch: rules, memory note, a note and a name saved before it. */
async function firstMessage(m: Mods): Promise<void> {
  const r = await rig(m);
  const { sid, ws, store } = r;
  const othersKept = await other(r);
  assert.ok(store.setSessionName(ws, 'codex', sid, 'Mine', { inApp: true }));
  store.addOpenSession(ws, sid, 'codex');
  assert.ok(store.setSessionMode(ws, sid, 'ask'));
  assert.ok(store.setSessionMcpOff(ws, sid, ['echo']));
  assert.ok((await r.ops.save(sid, { role: 'user', ord: 0, text: 'remember this' })).ok, 'a note saved before the first message');
  const preview = r.first.preview(sid);
  assert.ok(preview && 'id' in preview);
  r.ad.setPermMode(sid, 'ask');
  await sendWithFirstMessage(r.ad, sid, { text: 'hi' }, (n) => r.first.take(sid, preview.id, n));
  await r.server.flush();
  const to = r.resumeIdFor(sid);
  assert.notStrictEqual(to, sid, 'the empty thread was replaced');
  await r.follow();
  await r.server.flush();
  await othersKept();
  assert.strictEqual(store.firstSentOf(ws, to)?.parts.length, 1, 'the rules record is under the new thread');
  assert.strictEqual(store.firstSentOf(ws, to)?.keyId, '0123abcd', 'the whole record');
  assert.strictEqual(store.firstSentOf(ws, sid), undefined, 'none under the old one');
  assert.ok(r.sent.has(r.noteKey(to)), 'the memory note record is under the new thread');
  assert.ok(!r.sent.has(r.noteKey(sid)), 'no memory note record under the old one');
  assert.strictEqual(r.first.preview(sid), undefined, 'nothing is offered a second time');
  assert.strictEqual(store.sessionNameOf(ws, 'codex', to)?.name, 'Mine', 'the name follows');
  assert.strictEqual(store.sessionNameOf(ws, 'codex', to)?.pending, true, 'the name waits for the title of the app');
  assert.strictEqual(store.sessionNameOf(ws, 'codex', sid), undefined, 'the name leaves the old id');
  assert.strictEqual(r.server.names.get(to), 'Mine', 'the app is told the name of the new thread');
  assert.strictEqual(await linkOf(r, 'remember this'), to, 'the note links to the new thread');
  assert.ok(!store.load().some((f) => f.openSessions?.some((x) => x.id === sid)), 'the old id is not restored');
  assert.strictEqual(store.firstSentOf(ws, to)?.parts.length, 1, 'the move is on disk');
  await r.ad.dispose();
}

/** The person turned the rules off before the first message. */
async function skipped(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.record.skip(r.sid).ok);
  assert.ok(r.store.setSessionName(r.ws, 'codex', r.sid, 'Only here'));
  await r.switchAndSend();
  await r.follow();
  await r.server.flush();
  assert.ok(!r.sent.has(r.noteKey(r.resumeIdFor(r.sid))), 'a chat that never got the memory note has no record of it');
  assert.deepStrictEqual(r.store.sessionNameOf(r.ws, 'codex', r.resumeIdFor(r.sid)), { src: 'codex', id: r.resumeIdFor(r.sid), name: 'Only here' }, 'a name only Durbar has waits for nothing');
  assert.deepStrictEqual(r.renames(), [], 'a name only Durbar has is not handed to the app');
  assert.strictEqual(r.store.firstSentOf(r.ws, r.resumeIdFor(r.sid))?.skipped, true, 'the skip follows');
  assert.deepStrictEqual(r.ad.takeReplacedResumeIds(r.sid), [], 'taken once');
  await r.ad.dispose();
}

/** What the new id got while the send ran is newer: it stays, and the old name is not handed to the app. */
async function newerKept(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.store.setSessionName(r.ws, 'codex', r.sid, 'Old', { inApp: true }));
  assert.ok(r.store.recordFirstSent(r.ws, r.sid, 'general', GENERAL));
  const to = await r.switchAndSend();
  assert.ok(r.store.setSessionName(r.ws, 'codex', to, 'New', { inApp: true }));
  assert.ok(r.store.recordFirstSent(r.ws, to, 'general', 'b'.repeat(16)));
  await r.follow();
  await r.server.flush();
  assert.strictEqual(r.store.sessionNameOf(r.ws, 'codex', to)?.name, 'New', 'a newer name stays');
  assert.deepStrictEqual(r.renames(), [], 'the old name is not handed to the app');
  assert.strictEqual(r.store.firstSentOf(r.ws, to)?.parts[0]?.digest, 'b'.repeat(16), 'a record of the new id stays');
  await r.ad.dispose();
}

/** A skip chosen for the new id while the rules were on their way: the rules went, and the record says both. */
async function skipDuringSend(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.store.recordFirstSent(r.ws, r.sid, 'general', GENERAL));
  const to = await r.switchAndSend();
  assert.ok(r.store.skipFirstSent(r.ws, to));
  await r.follow();
  const e = r.store.firstSentOf(r.ws, to);
  assert.strictEqual(e?.parts[0]?.digest, GENERAL, 'the rules that went are on the record of a skipped id');
  assert.strictEqual(e?.skipped, true, 'and the skip stays');
  await r.ad.dispose();
}

/** Two replacements before a message went: the latest name wins and both ids' notes follow. */
async function twice(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.store.setSessionName(r.ws, 'codex', r.sid, 'First', { inApp: true }));
  assert.ok((await r.ops.save(r.sid, { role: 'user', ord: 0, text: 'one' })).ok);
  await r.ad.stop(r.sid);
  await r.ad.start({ ...r.start, sessionId: r.sid });
  const mid = r.resumeIdFor(r.sid);
  assert.ok(r.store.setSessionName(r.ws, 'codex', mid, 'Second', { inApp: true }));
  assert.ok((await r.ops.save(r.sid, { role: 'user', ord: 1, text: 'two' })).ok);
  const to = await r.switchAndSend();
  assert.strictEqual(new Set([r.sid, mid, to]).size, 3, 'replaced twice');
  await r.follow();
  await r.server.flush();
  assert.strictEqual(r.store.sessionNameOf(r.ws, 'codex', to)?.name, 'Second', 'the latest name wins');
  assert.deepStrictEqual(r.renames(), ['Second'], 'only the latest name is handed to the app');
  assert.deepStrictEqual([await linkOf(r, 'one'), await linkOf(r, 'two')], [to, to], 'the notes of both ids follow');
  await r.ad.dispose();
}

/** The chat is opened on another existing thread: nothing was replaced, so nothing moves to that thread. */
async function otherThread(m: Mods): Promise<void> {
  const r = await rig(m);
  await r.ad.stop(r.sid);
  r.server.threads.set('thr_old', r.server.threads.get(r.sid) as string);
  await r.ad.start({ ...r.start, sessionId: r.sid, resumeSessionId: 'thr_old' });
  assert.strictEqual(r.resumeIdFor(r.sid), 'thr_old');
  assert.deepStrictEqual(r.ad.takeReplacedResumeIds(r.sid), [], 'a session opened on another thread is not a replacement');
  await r.ad.dispose();
}

/** Codex answers `thread/start` with an id that is not a session id: saved notes, names and rules records are not moved to it. */
async function badId(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok((await r.ops.save(r.sid, { role: 'user', ord: 0, text: 'keep my link' })).ok);
  assert.ok(r.store.setSessionName(r.ws, 'codex', r.sid, 'Mine', { inApp: true }));
  const bad = '../thr 2';
  r.server.nextThreadId = bad;
  assert.strictEqual(await r.switchAndSend(), bad, 'the fake answered with the malformed id');
  await r.follow();
  await r.server.flush();
  assert.strictEqual(await linkOf(r, 'keep my link'), r.sid, 'a saved note is not linked to a malformed thread id');
  assert.strictEqual(r.store.sessionNameOf(r.ws, 'codex', r.sid)?.name, 'Mine', 'a name is not moved to a malformed thread id');
  assert.deepStrictEqual(r.renames(), [], 'no name is handed to the app for a malformed thread id');
  await r.ad.dispose();
}

/** The folder file cannot be written: nothing is moved, in memory either. */
async function notWritten(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.store.setSessionName(r.ws, 'codex', r.sid, 'Mine', { inApp: true }));
  assert.ok(r.store.recordFirstSent(r.ws, r.sid, 'general', GENERAL));
  assert.ok(r.store.setSessionMode(r.ws, r.sid, 'ask'));
  assert.ok(r.store.setSessionMcpOff(r.ws, r.sid, ['echo']));
  assert.ok(r.store.addOpenSession(r.ws, r.sid, 'codex'));
  (r.store as unknown as { save(): boolean }).save = () => false;
  assert.strictEqual(r.store.followSessionId(r.ws, 'codex', r.sid, 'thr_9'), undefined);
  assert.strictEqual(r.store.sessionNameOf(r.ws, 'codex', r.sid)?.name, 'Mine', 'a failed write leaves the old records');
  assert.strictEqual(r.store.firstSentOf(r.ws, 'thr_9'), undefined);
  assert.deepStrictEqual(r.store.get(r.ws)?.sessionModes, [{ id: r.sid, mode: 'ask' }], 'a failed write leaves the saved mode');
  assert.deepStrictEqual(r.store.sessionMcpOff(r.ws, r.sid), ['echo'], 'a failed write leaves the saved MCP switches');
  assert.ok(r.store.get(r.ws)?.openSessions?.some((x) => x.id === r.sid), 'a failed write leaves the open session');
  await r.ad.dispose();
}

async function main(): Promise<void> {
  for (const check of [firstMessage, skipped, newerKept, skipDuringSend, twice, otherThread, badId, notWritten]) await check(real);
  let copies = 0;
  const killed = async (module: string, key: keyof Mods, from: string, to: string, check: (m: Mods) => Promise<void>, re: RegExp): Promise<void> => {
    const file = require.resolve(`../src/${module}`);
    const src = fs.readFileSync(file, 'utf8');
    assert.strictEqual(src.split(from).length, 2, `the anchor of the mutant is there once: ${from}`);
    const copy = file.replace(/\.js$/, `.mutant-t730-${process.pid}-${copies++}.js`);
    try {
      fs.writeFileSync(copy, src.replace(from, () => to));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const mod = require(copy) as Record<string, unknown>;
      await assert.rejects(check({ ...real, [key]: mod[key === 'follow' ? 'followReplacedSession' : key] }), re, `mutant: ${from} -> ${to}`);
    } finally {
      fs.rmSync(copy, { force: true });
    }
  };
  await assert.rejects(firstMessage({ ...real, follow: async () => undefined }), /only the old id leaves the saved modes/);
  const F = 'main/folders', S = 'main/sessionmove';
  // records of other chats
  await killed(F, 'FolderStore', 'const sent = cur.firstSent?.find((x) => x.id === from)', 'const sent = cur.firstSent?.[0]', firstMessage, /another chat keeps its rules record/);
  await killed(F, 'FolderStore', 'names.find((x) => x.src === src && x.id === from)', 'names[0]', firstMessage, /another chat keeps its name/);
  await killed(F, 'FolderStore', 'without(cur.openSessions)', 'undefined', firstMessage, /another chat stays open/);
  await killed(F, 'FolderStore', 'cur.sessionModes = without(cur.sessionModes);', '', firstMessage, /leaves the saved modes/);
  await killed(F, 'FolderStore', 'cur.sessionMcpOff = without(cur.sessionMcpOff);', '', firstMessage, /leaves the saved MCP switches/);
  await killed('main/notesent', 'NoteSentStore', '...this.list.filter((x) => x !== from && x !== to), to', 'to', firstMessage, /another chat keeps its memory note record/);
  await killed('main/notesstore', 'NotesStore', 'n.source?.app === app && n.source.session === from', 'n.source?.app === app', firstMessage, /another chat keeps its note/);
  // each record moves
  await killed(F, 'FolderStore', 'if (sent && !newer?.parts.length)', 'if (false)', firstMessage, /the rules record is under the new thread/);
  await killed(S, 'follow', 'd.moveMemoryNote(agentId, old, to);', '', firstMessage, /memory note record is under the new thread/);
  await killed(S, 'follow', 'void ad.renameSession?.(to, name)', 'void Promise.resolve()', firstMessage, /the app is told the name/);
  await killed(S, 'follow', 'moveSession(agentId, old, to)', 'moveSession(agentId, to, to)', firstMessage, /the note links to the new thread/);
  await killed(F, 'FolderStore', '...(forApp ? { pending: true } : {})', '', firstMessage, /the name waits for the title/);
  await killed(F, 'FolderStore', 'forApp ? { pending: true } : {}', '{ pending: true }', skipped, /waits for nothing/);
  await killed('main/notesent', 'NoteSentStore', ' || !this.list.includes(from)', '', skipped, /never got the memory note/);
  // a malformed id gets nothing
  await killed('main/notesops', 'NotesOps', 'if (!(0, sessionid_1.sessionIdOk)(app, to))', 'if (false)', badId, /a saved note is not linked to a malformed thread id/);
  await killed(F, 'FolderStore', 'if (!cur || from === to || !exports.SESSION_ID.test(to))', 'if (!cur || from === to)', badId, /a name is not moved to a malformed thread id/);
  // what the new id has is newer
  await killed(F, 'FolderStore', 'names.some((x) => x.src === src && x.id === to) ? undefined : ', '', newerKept, /the old name is not handed to the app/);
  await killed(F, 'FolderStore', 'if (sent && !newer?.parts.length)', 'if (sent)', newerKept, /a record of the new id stays/);
  await killed(F, 'FolderStore', 'if (sent && !newer?.parts.length)', 'if (sent && !newer)', skipDuringSend, /the rules that went are on the record/);
  await killed(S, 'follow', '.reverse()', '', twice, /the latest name wins/);
  await killed(F, 'FolderStore', 'Object.assign(cur, before);', '', notWritten, /a failed write leaves the old records/);
  await killed(F, 'FolderStore', ', sessionModes: cur.sessionModes', '', notWritten, /a failed write leaves the saved mode/);
  await killed(F, 'FolderStore', ', sessionMcpOff: cur.sessionMcpOff', '', notWritten, /a failed write leaves the saved MCP switches/);
  await killed(F, 'FolderStore', ', openSessions: cur.openSessions', '', notWritten, /a failed write leaves the open session/);
  // only a replaced thread is one
  await killed('adapters/codex', 'CodexAdapter', 'if (emptied !== undefined)', 'if ((emptied ??= this.threadOf.get(live.sid)) !== undefined && emptied !== live.threadId)', otherThread, /is not a replacement/);
  // main calls it after every send that went (typed, scheduled and automatic sends all end in `noteLastSession`), the memory note's key as the chain builds it
  const mainTs = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(mainTs, /function noteLastSession\([^\n]*\n\s*if \(!a\) return;\n\s*void followReplacedSession\(sessionMove, a\.id\);/);
  assert.match(mainTs, /moveMemoryNote: [^\n]*appIdOf\(id\)[^\n]*noteStartRoots\.of\(id\)\[0\][^\n]*move\(fingerprint\(app, from, folder\), fingerprint\(app, to, folder\)\)/);
  console.log('session replaced: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
