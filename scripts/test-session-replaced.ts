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

type Mods = { FirstMessage: typeof FirstMessage; follow: typeof followReplacedSession; memorySource: typeof memorySource };
const real: Mods = { FirstMessage, follow: followReplacedSession, memorySource };

async function rig(m: Mods) {
  const root = tmpDir('durbar-replaced-');
  const ws = path.join(root, 'work');
  fs.mkdirSync(ws);
  const server = new FakeCodexServer({});
  const ad = new CodexAdapter({ spawn: server.spawn, locate: async () => ({ path: path.join(os.tmpdir(), 'fake-codex-bin'), version: '0.163.0' }), platform: 'linux', env: {}, appVersion: '9.9.9', closeGraceMs: 20, killGraceMs: 20 });
  const sid = await ad.start({ workspace: ws, permissionMode: 'read-only', quiet: true });
  const store = new FolderStore(path.join(root, 'folders.json'));
  store.load();
  store.upsert({ workspace: ws, permMode: 'read-only' });
  const agents = new Map<string, AgentInfo>([[sid, { id: sid, cwd: ws, name: 'work', adapterId: 'codex' } as AgentInfo]]);
  const resumeIdFor = (id: string): string => ad.resumeIdOf(id) ?? id;
  const target = sessionTarget<AgentInfo>({ agent: (id) => agents.get(id), wsKey: () => ws, resumeIdFor });
  const record = folderFirstSent({ store: () => store, target, keyId: () => '0123abcd' });
  const sent = new NoteSentStore(path.join(root, 'note-sent.json'));
  const rules = rulesSources({ state: () => ({ general: { text: 'Be brief.', from: 'you', send: true }, floors: [] }) as never, floorOf: () => undefined, sent: record.sent, keyOf: record.keyOf, sameKey: record.sameKey });
  const memory = m.memorySource({ roots: () => [root], startRoots: () => [root], names: () => [], keyOf: (id, dir) => fingerprint('codex', resumeIdFor(id), dir), sent });
  const first = new m.FirstMessage([...rules, memory], { skipped: (id) => record.skipped(id) });
  const notes = new NotesStore(path.join(root, 'notes'));
  const ops = new NotesOps({ agents, store: () => notes, resumeIdFor, adapterIdOf: () => 'codex', folderValues: () => [], sessionValues: () => [] });
  const follow = (): Promise<void> => m.follow({ adapter: () => ad, resumeIdFor, chat: () => ({ ws, src: 'codex' }), store: () => store, notes: () => ops }, sid);
  return { root, ws, server, ad, sid, store, record, sent, first, ops, follow, resumeIdFor };
}

/** The first message of a chat, after a mode switch: rules, memory note, a note and a name saved before it. */
async function firstMessage(m: Mods): Promise<void> {
  const r = await rig(m);
  const { sid, ws, store } = r;
  assert.ok(store.setSessionName(ws, 'codex', sid, 'Mine', { inApp: true }));
  store.addOpenSession(ws, sid, 'codex');
  const saved = await r.ops.save(sid, { role: 'user', ord: 0, text: 'remember this' });
  assert.ok(saved.ok, 'a note saved before the first message');
  const preview = r.first.preview(sid);
  assert.ok(preview && 'id' in preview);
  r.ad.setPermMode(sid, 'ask');
  await sendWithFirstMessage(r.ad, sid, { text: 'hi' }, (n) => r.first.take(sid, preview.id, n));
  await r.server.flush();
  const to = r.resumeIdFor(sid);
  assert.notStrictEqual(to, sid, 'the empty thread was replaced');
  assert.strictEqual(store.firstSentOf(ws, to)?.parts.length, 1, 'the rules record is under the new thread');
  assert.strictEqual(store.firstSentOf(ws, sid), undefined, 'none under the old one');
  assert.ok(r.sent.has(fingerprint('codex', to, r.root)), 'the memory note record is under the new thread');
  await r.follow();
  assert.strictEqual(store.sessionNameOf(ws, 'codex', to)?.name, 'Mine', 'the name follows');
  assert.strictEqual(store.sessionNameOf(ws, 'codex', sid), undefined, 'the name leaves the old id');
  assert.strictEqual(r.server.names.get(to), 'Mine', 'the app is told the name of the new thread');
  const list = await r.ops.list(sid);
  assert.ok('notes' in list);
  assert.strictEqual(list.notes[0].source?.session, to, 'the note links to the new thread');
  assert.ok(!store.load().some((f) => f.openSessions?.some((x) => x.id === sid)), 'the old id is not restored');
  await r.ad.dispose();
}

/** The person turned the rules off before the first message. */
async function skipped(m: Mods): Promise<void> {
  const r = await rig(m);
  assert.ok(r.record.skip(r.sid).ok);
  r.ad.setPermMode(r.sid, 'ask');
  await r.ad.send(r.sid, { text: 'hi' });
  await r.server.flush();
  await r.follow();
  assert.strictEqual(r.store.firstSentOf(r.ws, r.resumeIdFor(r.sid))?.skipped, true, 'the skip follows');
  assert.deepStrictEqual(r.ad.takeReplacedResumeIds(r.sid), [], 'taken once');
  await r.ad.dispose();
}

async function main(): Promise<void> {
  for (const check of [firstMessage, skipped]) await check(real);
  const mutant = (module: string, name: string, from: string, to: string): Record<string, unknown> => {
    const file = require.resolve(`../src/main/${module}`);
    const src = fs.readFileSync(file, 'utf8');
    assert.strictEqual(src.split(from).length, 2, `the anchor of the mutant is there once: ${name}`);
    const copy = file.replace(/\.js$/, `.mutant-t729-${process.pid}.js`);
    try {
      fs.writeFileSync(copy, src.replace(from, () => to));
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      return require(copy) as Record<string, unknown>;
    } finally {
      delete require.cache[copy];
      fs.rmSync(copy, { force: true });
    }
  };
  await assert.rejects(firstMessage({ ...real, FirstMessage: mutant('firstmessage', 'commit', '=> followKey(agentId, k)', '=> 0').FirstMessage as typeof FirstMessage }), /the rules record is under the new thread/);
  await assert.rejects(firstMessage({ ...real, memorySource: mutant('memorynote', 'memory key', 'keyFor(agentId, folder); }', 'keyFor("x", folder); }').memorySource as typeof memorySource }), /memory note record is under the new thread/);
  await assert.rejects(firstMessage({ ...real, follow: (async () => undefined) }), /the name follows/);
  // main calls it after every send that went (typed, scheduled and automatic sends all end in `noteLastSession`)
  const mainTs = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  assert.match(mainTs, /function noteLastSession\([^\n]*\n\s*if \(!a\) return;\n\s*void followReplacedSession\(sessionMove, a\.id\);/);
  console.log('session replaced: ok');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
