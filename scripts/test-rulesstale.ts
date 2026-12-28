/**
 * Spec 114 T018 (FR-026, FR-027, Q2 b): the rules changed note. Real FolderStore (a temp file), real `folderFirstSent`, real rules sources and the real chain
 * (`FirstMessage`), fake rules state, fake chats and floors. Nothing is sent by the check: it only pushes `rules:stale`. `npm run test:rulesstale`.
 *
 * Mutants: `RULESSTALE_MUTANT=<name>` rewrites one anchor (exactly once, else exit 99) in a compiled module (a copy next to it, removed at exit) and the file runs
 * again: it must fail in the section named in MUTANTS.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import { spawnSync } from 'child_process';
import type { rulesStale } from '../src/main/rulesstale';
import type { FirstMessage } from '../src/main/firstmessage';
import type { folderFirstSent } from '../src/main/rulessource';
import type { FolderStore } from '../src/main/folders';
void (0 as unknown as [typeof rulesStale, FirstMessage, typeof folderFirstSent, FolderStore]);

const COMPILED = path.join(__dirname, '..', 'src');
const MUTANTS: Record<string, { mod?: string; file?: string; from: string; to: string; section: string }> = {
  restoredSkipped: { file: 'src/main/main.ts', from: 'live: () => [...agents.keys()],', to: 'live: () => [...agents.values()].filter((a) => router.forAgent(a.id)?.isLive(a.id) === true).map((a) => a.id),', section: 'restored' },
  emptyCurrentLost: { mod: 'main/folders', from: 'const cur = parseCurrent(o.current);', to: 'const cur = ((x) => (x && x.length ? x : undefined))(parseCurrent(o.current));', section: 'norules' },
  autoSend: { mod: 'main/rulesstale', from: 'notified.set(id, s.sig);', to: 'notified.set(id, s.sig); d.record.replace(id, s.fresh, "0123456789abcdef");', section: 'push' },
  noteForSkipped: { mod: 'main/rulesstale', from: '!e || e.skipped || !key', to: '!e || !key', section: 'none' },
  askKeepsNotified: { mod: 'main/rulesstale', from: 'notified.clear();', to: '', section: 'reload' },
  firstFramesOverwritten: { mod: 'main/folders', from: 'let parts = old.parts.map((p) => ({ ...p }));', to: 'let parts = [];', section: 'first' },
  noRulesLeftIgnored: { mod: 'main/rulesstale', from: 'if (e.current === undefined && !had.length)', to: 'if (!had.length)', section: 'norules' },
  droppedPartCounted: { mod: 'main/rulesstale', from: 'if (part && !(0, firstmessage_1.partDropped)(part))', to: 'if (part)', section: 'masked' },
  oldKeyRecordKept: { mod: 'main/folders', from: '{ ...found, parts: [], keyId: undefined, floor: undefined }', to: 'found', section: 'unknown' },
  replaceKeepsSkipped: { mod: 'main/folders', from: '|| old.skipped || old.keyId !== stamp.keyId', to: '|| old.keyId !== stamp.keyId', section: 'none' },
  movedNameRaw: { mod: 'main/rulesstale', from: "from: oneLine(names.get(e.floor) ?? '')", to: "from: (names.get(e.floor) ?? '')", section: 'moved' },
  renameNoCheck: { file: 'src/main/ipc/floors.ts', from: "if (r?.ok) deps.rulesStale?.check(); // spec 114 T018: the floor's name is inside", to: "if (false) deps.rulesStale?.check(); // spec 114 T018: the floor's name is inside", section: 'rename' },
  renameIgnoresGeneral: { mod: 'main/rulesstale', from: ' && hg === fg;', to: ';', section: 'rename' },
  renamedNameRaw: { mod: 'main/rulesstale', from: 'from: oneLine(was), to: oneLine(now.name)', to: 'from: was, to: now.name', section: 'rename' },
  renamedAsChanged: { mod: 'main/rulesstale', from: 'isRenameOnly(agentId, was, had, fresh)', to: 'false', section: 'rename' },
  noRulesWhileMasked: { mod: 'main/rulesstale', from: '...(blocks.length || hadDropped.length ? [] : neverHad)]', to: ']', section: 'masked' },
  droppedInUpdatedBody: { mod: 'main/rulesstale', from: '[...blocks, ...hadDropped,', to: '[...blocks,', section: 'masked' },
  currentReadAtCommit: { mod: 'main/rulesstale', from: 'd.record.replace(p.agentId, p.fresh, p.digest)', to: 'd.record.replace(p.agentId, freshOf(p.agentId), p.digest)', section: 'duringsend' },
  noteEveryRepaint: { mod: 'main/rulesstale', from: 'if (notified.get(id) === s.sig)', to: 'if (false)', section: 'once' },
  keyIdIgnored: { mod: 'main/rulesstale', from: 'e.keyId !== key', to: 'false', section: 'unknown' },
};
const mutantName = process.env.RULESSTALE_MUTANT || '';
const M = mutantName ? MUTANTS[mutantName] : undefined;
if (mutantName && !M) { console.error('unknown mutant ' + mutantName); process.exit(1); }
const cleanup: string[] = [];
process.on('exit', () => { for (const f of cleanup) fs.rmSync(f, { force: true }); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(mod: string): any {
  const file = path.join(COMPILED, mod + '.js');
  if (M && M.mod === mod) {
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    const hits = text.split(M.from).length - 1;
    if (hits !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName} anchor found ${hits} times`); process.exit(99); }
    const copy = path.join(path.dirname(file), `${path.basename(file, '.js')}.mutant-${process.pid}.js`);
    const mutated = text.split(M.from).join(M.to);
    try { new vm.Script(mutated, { filename: copy }); } catch (e) { console.error('mutant is not valid JavaScript: ' + (e as Error).message); process.exit(99); }
    fs.writeFileSync(copy, mutated); cleanup.push(copy);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(copy);
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(file);
}
/** a repo source text, with the mutant applied when it names this file */
function source(rel: string): string {
  let t = fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8').replace(/\r\n/g, '\n');
  if (M && M.file === rel) {
    if (t.split(M.from).length - 1 !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName}`); process.exit(99); }
    t = t.split(M.from).join(M.to);
  }
  return t;
}
const fm = load('main/firstmessage');
const rsrc = load('main/rulessource');
const stale = load('main/rulesstale');
const fstore = load('main/folders');

let checks = 0;
let failed = 0;
const ok = (c: unknown, m: string): void => { checks++; assert.ok(c, m); };
const eq0 = (a: unknown, b: unknown, m: string): void => { checks++; assert.strictEqual(a, b, m); };
async function section(name: string, fn: () => Promise<void> | void): Promise<void> {
  try { await fn(); } catch (e) { failed++; console.error(`SECTION ${name} FAILED: ${(e as Error).message}`); }
}

const KEY_A = Buffer.alloc(32, 7);
const KEY_B = Buffer.alloc(32, 9);
let key = KEY_A;
fm.setDigestKeySource(() => key);

/* eslint-disable @typescript-eslint/no-explicit-any */
interface Rig {
  store: any; rec: ReturnType<typeof folderFirstSent>; first: any; stale: ReturnType<typeof rulesStale>; pushes: Array<{ agentId: string; kind: string; from?: string; to?: string }>;
  rules: { general: string; floors: Record<string, string> }; floorOf: Record<string, string>; names: Record<string, string>; ws: string; live: Set<string>;
}
function rig(dir: string, name: string, sidOf: (id: string) => string = (id) => id): Rig {
  const ws = path.join(dir, name);
  const store = new fstore.FolderStore(path.join(dir, name + '.json'));
  store.load();
  store.upsert({ workspace: ws, permMode: 'read-only' });
  const r = { general: 'Answer in short plain sentences.', floors: { f1: 'Floor words for Client A.', f2: 'Other words for Personal.' } as Record<string, string> };
  const floorOf: Record<string, string> = { [ws]: 'f1' };
  const names: Record<string, string> = { f1: 'Client A', f2: 'Personal' };
  const rec = rsrc.folderFirstSent({ store: () => store, target: (id: string) => ({ ws, sid: sidOf(id) }), keyId: () => fm.digestKeyId(), floorIdOf: (w: string) => floorOf[w] });
  const src = {
    state: () => ({ general: { text: r.general, from: 'own', send: true, chars: 1, lines: 1 }, floors: Object.entries(r.floors).filter(([, t]) => t !== '').map(([floor, text]) => ({ floor, text, from: 'own', send: true, chars: 1, lines: 1 })) }),
    floorOf: () => ({ id: floorOf[ws], name: names[floorOf[ws]] }),
  };
  const sources = rsrc.rulesSources({ ...src, keyOf: rec.keyOf, sameKey: rec.sameKey, sent: rec.sent });
  const pushes: Rig['pushes'] = [];
  const live = new Set<string>(['A']);
  const s = stale.rulesStale({ rules: sources, src, record: rec, live: () => [...live], floors: () => Object.entries(names).map(([id, n]) => ({ id, name: n })), push: (v: Rig['pushes'][number]) => pushes.push(v) });
  const first = new fm.FirstMessage([...sources, s.source]);
  return { store, rec, first, stale: s, pushes, rules: r, floorOf, names, ws, live };
}
/** the first message goes (general and floor rules), as main's send does: take, then commit */
function sendFirst(r: Rig, id: string): void {
  const p = r.first.preview(id);
  assert.ok(p && p.id, 'a first preview');
  const t = r.first.take(id, p.id);
  assert.ok(t && t.commit, 'taken');
  t.commit();
}
const digestsOf = (r: Rig, id: string): string => JSON.stringify(r.store.firstSentOf(r.ws, id)?.parts);

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-stale-'));
  try {
    await section('keyid', () => {
      const r = rig(dir, 'keyid');
      sendFirst(r, 'A');
      const e = r.store.firstSentOf(r.ws, 'A');
      ok(e && /^[0-9a-f]{8}$/.test(e.keyId ?? ''), 'a key id of 8 hex characters is on the record');
      ok(e.keyId === fm.digestKeyId(), 'it is this install key id');
      ok(e.floor === 'f1', 'the floor id is on the record');
      ok(!JSON.stringify(e).includes(KEY_A.toString('hex')), 'the key itself is never on the record');
      key = KEY_B;
      ok(fm.digestKeyId() !== e.keyId, 'another key has another id');
      eq0(fm.digestKeyId(Buffer.alloc(32, 7)), '614d1b4e', 'the key id of a fixed key is pinned: HMAC(key, "durbar-key-id"), 8 hex, not a slice of the key');
      key = KEY_A;
      const file = fs.readFileSync(path.join(dir, 'keyid.json'), 'utf8');
      ok(!file.includes(KEY_A.toString('hex')), 'the key is not in the folder file');
    });

    await section('push', async () => {
      const r = rig(dir, 'push');
      sendFirst(r, 'A');
      const before = digestsOf(r, 'A');
      r.stale.check();
      ok(r.pushes.length === 0, 'rules unchanged: no note');
      r.rules.general = 'Answer in long sentences.';
      r.stale.check();
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'changed' && r.pushes[0].agentId === 'A', 'changed digests: one push');
      ok(digestsOf(r, 'A') === before, 'the check changed no record (nothing is sent by itself)');
      const p = r.first.preview('A');
      ok(p === undefined || p.none === true, 'no first-message preview comes out of a stale session');
      const u = r.first.preview('A', { updated: true });
      ok(u && u.parts && u.parts[0] === 'updated' && /^\[Updated rules [0-9a-f]{16} from Agent Durbar/.test(u.text) && u.text.includes('Answer in long sentences.'), 'the updated preview is the Updated rules frame with the new text');
      ok(digestsOf(r, 'A') === before, 'the preview changed no record');
    });

    await section('once', () => {
      const r = rig(dir, 'once');
      sendFirst(r, 'A');
      r.rules.general = 'New words.';
      r.stale.check(); r.stale.check(); r.stale.check();
      ok(r.pushes.length === 1, 'repeated rules:changed for the same change: one push');
      r.rules.general = 'Newer words.';
      r.stale.check();
      ok(r.pushes.length === 2 && r.pushes[1].kind === 'changed', 'a second change can show the note again');
      r.rules.general = 'Answer in short plain sentences.'; // back to what the chat got
      r.stale.check();
      ok(r.pushes.length === 3 && r.pushes[2].kind === 'none', 'rules that match again clear the note');
      r.stale.check();
      ok(r.pushes.length === 3, 'and say it once');
    });

    await section('moved', () => {
      const r = rig(dir, 'moved');
      sendFirst(r, 'A');
      r.floorOf[r.ws] = 'f2';
      r.stale.snapshot();
      r.stale.check();
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'moved' && r.pushes[0].from === 'Client A' && r.pushes[0].to === 'Personal', 'a moved folder: the moved note with the floor names');
      r.stale.check();
      ok(r.pushes.length === 1, 'once');
      // a deleted floor can still be named (the names were remembered)
      const q = rig(dir, 'moved2');
      sendFirst(q, 'A');
      q.stale.snapshot();
      delete q.names.f1; delete q.rules.floors.f1; q.floorOf[q.ws] = 'f2';
      q.stale.check();
      ok(q.pushes.length === 1 && q.pushes[0].kind === 'moved' && q.pushes[0].from === 'Client A', 'the floor that was deleted is still named');
      // a floor name with a line break or separator is one line in the note
      const nm = rig(dir, 'moved4');
      nm.names.f1 = 'Cli\u2028ent\nA';
      sendFirst(nm, 'A');
      nm.stale.snapshot(); nm.floorOf[nm.ws] = 'f2'; nm.stale.check();
      ok(nm.pushes.length === 1 && nm.pushes[0].from === 'Cli ent A', 'the old floor name is one line: ' + JSON.stringify(nm.pushes[0]?.from));
      // two floors without rules: nothing the chat got differs, so no note
      const z = rig(dir, 'moved3');
      z.rules.floors = {};
      sendFirst(z, 'A');
      z.floorOf[z.ws] = 'f2';
      z.stale.check();
      ok(z.pushes.length === 0, 'a move that changes none of the rules gets no note');
    });

    await section('none', () => {
      const r = rig(dir, 'none');
      r.live.add('B'); r.live.add('C');
      sendFirst(r, 'A');
      // B: no record (not started); C: skipped with parts on the record (a skip is on disk)
      // a record that is skipped AND holds parts under this key id (the skip came first, a part was recorded after)
      ok(r.store.skipFirstSent(r.ws, 'C'), 'C is recorded skipped');
      ok(r.store.recordFirstSent(r.ws, 'C', 'general', fm.partDigestOf(rsrc.rulesSources({ state: () => ({ general: { text: 'Answer in short plain sentences.', from: 'own', send: true, chars: 1, lines: 1 }, floors: [] }), floorOf: () => undefined })[0].build('C')), { keyId: fm.digestKeyId() }), 'a part recorded');
      const c = r.store.firstSentOf(r.ws, 'C');
      ok(c.skipped === true && c.parts.length > 0 && c.keyId === fm.digestKeyId(), 'a skipped record that holds parts under this key id');
      ok(r.store.replaceFirstSent(r.ws, 'C', [], '0123456789abcdef', { keyId: fm.digestKeyId() }) === false, 'an Updated send never rewrites a skipped record');
      ok(r.store.firstSentOf(r.ws, 'C').skipped === true && !r.store.firstSentOf(r.ws, 'C').parts.some((x: { kind: string }) => x.kind === 'updated'), 'and leaves it as it was');
      const skipOnly = rig(dir, 'none2');
      skipOnly.live.add('B');
      skipOnly.store.skipFirstSent(skipOnly.ws, 'B');
      skipOnly.rules.general = 'Changed.';
      skipOnly.stale.check();
      ok(skipOnly.pushes.length === 0, 'a session only skipped gets none');
      r.rules.general = 'Changed words.';
      r.stale.check();
      ok(r.pushes.filter((x) => x.agentId === 'B').length === 0, 'a not-started session gets none');
      ok(r.pushes.filter((x) => x.agentId === 'C').length === 0, 'a skipped session gets none');
      ok(r.pushes.filter((x) => x.agentId === 'A').length === 1, 'the session that got the rules gets one');
      r.live.delete('A');
      r.rules.general = 'Changed again.';
      r.stale.check();
      ok(r.pushes.length === 1, 'a session that is not live gets none');
    });

    await section('unknown', () => {
      const r = rig(dir, 'unknown');
      // a record written before T018: parts and no key id
      r.store.recordFirstSent(r.ws, 'A', 'general', '0123456789abcdef');
      ok(r.store.firstSentOf(r.ws, 'A').keyId === undefined, 'a record written without a key id stays without one');
      r.store.recordFirstSent(r.ws, 'A', 'floor', 'fedcba9876543210', { keyId: fm.digestKeyId() });
      ok(r.store.firstSentOf(r.ws, 'A').keyId === undefined, 'a later write does not make it known');
      r.stale.check();
      ok(r.pushes.length === 0, 'a record without a key id gets no note');
      // a record under another key id starts again: its digests mean nothing under this key
      r.store.recordFirstSent(r.ws, 'K', 'general', '0123456789abcdef', { keyId: 'aaaaaaaa' });
      r.store.recordFirstSent(r.ws, 'K', 'floor', 'fedcba9876543210', { keyId: 'bbbbbbbb' });
      const k = r.store.firstSentOf(r.ws, 'K');
      ok(k.keyId === 'bbbbbbbb' && k.parts.length === 1 && k.parts[0].kind === 'floor', 'a record under another key id is not kept: it starts again under the new one');
      // a record of another key
      const q = rig(dir, 'unknown2');
      sendFirst(q, 'A');
      key = KEY_B;
      q.rules.general = 'Different.';
      q.stale.check();
      ok(q.pushes.length === 0, 'a record under another key id gets no note');
      key = KEY_A;
      q.stale.check();
      ok(q.pushes.length === 1, 'the same key id and other digests is changed');
    });

    await section('sent', async () => {
      const r = rig(dir, 'sent');
      sendFirst(r, 'A');
      r.rules.general = 'Updated words.';
      r.stale.check();
      ok(r.pushes.length === 1, 'the note');
      const old = digestsOf(r, 'A');
      const u = r.first.preview('A', { updated: true });
      ok(u && u.id, 'the updated preview');
      const t = r.first.take('A', u.id);
      ok(t && t.text === u.text && t.parts.join() === 'updated', 'take gives exactly the previewed text');
      ok(digestsOf(r, 'A') === old, 'nothing is recorded before the send went');
      t.commit();
      const e = r.store.firstSentOf(r.ws, 'A');
      ok(e.keyId === fm.digestKeyId(), 'the same key id');
      ok(digestsOf(r, 'A') !== old && e.parts.some((p: { kind: string }) => p.kind === 'updated'), 'new digests and the frame digest');
      ok(r.pushes.length === 2 && r.pushes[1].kind === 'none', 'the note is cleared');
      const again = r.first.preview('A', { updated: true });
      ok(again === undefined || again.none === true, 'nothing more to add');
      r.stale.check();
      ok(r.pushes.length === 2, 'the record is current');
      // the history gate takes the frame off the replayed bubble: the digest of the frame is in the record
      const nonce = /^\[Updated rules ([0-9a-f]{16}) /.exec(u.text)![1];
      ok(e.parts.some((p: { kind: string; digest: string }) => p.kind === 'updated' && p.digest === fm.partDigest(u.text, nonce)), 'the frame digest is the one the history gate computes');
      // a second change after that shows the note again
      r.rules.general = 'Third words.';
      r.stale.check();
      ok(r.pushes.length === 3 && r.pushes[2].kind === 'changed', 'a second change shows it again');
      // a send refused after the rules changed again: the preview no longer matches
      const u2 = r.first.preview('A', { updated: true });
      r.rules.general = 'Fourth words.';
      const t2 = r.first.take('A', u2.id);
      ok(t2 && t2.refused === 'rulesChanged', 'a preview that no longer matches is refused');
    });

    /** the digest of a block of a first-message preview text, the way the history gate computes it */
    const blockDigest = (text: string, head: RegExp): string => { const b = text.split('\n\n').find((x) => head.test(x)) as string; const nonce = (/^\[[A-Za-z ]+ ([0-9a-f]{16}) /.exec(b) as RegExpExecArray)[1]; return fm.partDigest(b, nonce); };

    await section('first', () => {
      const r = rig(dir, 'first');
      const p = r.first.preview('A'); const t = r.first.take('A', p.id); t.commit();
      const g = blockDigest(p.text, /^\[General rules /), f = blockDigest(p.text, /^\[Floor rules /);
      ok(r.rec.lookup.has('A', 'general', g) && r.rec.lookup.has('A', 'floor', f), 'the first frames match before an update');
      r.rules.general = 'Other words.'; r.rules.floors.f1 = 'Other floor words.'; r.stale.check();
      const u = r.first.preview('A', { updated: true }); r.first.take('A', u.id).commit();
      ok(r.rec.lookup.has('A', 'general', g) && r.rec.lookup.has('A', 'floor', f), 'FR-051: the first frames still match after an Updated send (the replay still strips the first bubble)');
      const again = new fstore.FolderStore(path.join(dir, 'first.json')); again.load();
      const e = again.firstSentOf(r.ws, 'A');
      ok(e.current && e.current.length === 2 && e.parts.some((x: { kind: string }) => x.kind === 'general') && e.parts.some((x: { kind: string }) => x.kind === 'updated'), 'after a restart the record holds the first frames, the updated frame and the current digests');
      r.stale.check();
      ok(r.pushes.filter((x) => x.kind !== 'none').length === 1, 'the stale compare uses the current digests: no second note');
    });

    await section('duringsend', () => {
      const r = rig(dir, 'duringsend');
      sendFirst(r, 'A');
      r.rules.general = 'Second words.'; r.stale.check();
      const u = r.first.preview('A', { updated: true });
      const t = r.first.take('A', u.id);
      r.rules.general = 'Third words, written while the send runs.';
      t.commit();
      eq0(r.pushes[r.pushes.length - 1].kind, 'changed', 'rules edited while an Updated send runs: the note stays, the chat got the older words');
    });

    await section('norules', () => {
      const r = rig(dir, 'norules');
      sendFirst(r, 'A');
      r.rules.general = ''; r.rules.floors = {};
      r.stale.check();
      const u = r.first.preview('A', { updated: true });
      ok(u && /No rules apply to this chat now\./.test(u.text), 'the no-rules frame');
      r.first.take('A', u.id).commit();
      ok(r.store.firstSentOf(r.ws, 'A').current.length === 0, 'the record says the chat has no rules now');
      const disk = new fstore.FolderStore(path.join(dir, 'norules.json')); disk.load();
      const de = disk.firstSentOf(r.ws, 'A');
      ok(de.current !== undefined && de.current.length === 0, 'read back from disk the record still says no rules (an empty list is kept)');
      const n = r.pushes.length;
      r.stale.check();
      ok(r.pushes.length === n, 'nothing to say while no rules exist');
      r.rules.general = 'NEW RULES';
      r.stale.check();
      ok(r.pushes[r.pushes.length - 1].kind === 'changed', 'rules added later are a change: a note');
      const up = r.first.preview('A', { updated: true });
      ok(up && up.parts[0] === 'updated' && up.text.includes('NEW RULES'), 'and an Updated rules preview');
      const fp = r.first.preview('A');
      ok(fp === undefined || fp.none === true, 'the first message never goes again');
    });

    await section('restored', () => {
      // a chat that was running (agent id 'chat-1', Codex thread 'thread-1'), then Durbar restarted: the restored, not started chat has the saved id 'thread-1' as its id, and the session id falls back to it
      const first = rig(dir, 'restored', (id) => (id === 'chat-1' ? 'thread-1' : id));
      first.live.clear(); first.live.add('chat-1');
      sendFirst(first, 'chat-1');
      ok(first.store.firstSentOf(first.ws, 'thread-1') !== undefined, 'the record is keyed by the thread id');
      const after = rig(dir, 'restored'); // the next run: same folder file, the chat is `thread-1`, nothing is live
      after.live.clear(); after.live.add('thread-1');
      ok(after.store.firstSentOf(after.ws, 'thread-1') !== undefined, 'the restored chat finds its record by its own id');
      after.rules.general = 'Changed while Durbar was closed.';
      after.stale.check();
      ok(after.pushes.length === 1 && after.pushes[0].agentId === 'thread-1' && after.pushes[0].kind === 'changed', 'the restored chat gets its note before its first message');
      after.stale.ask();
      ok(after.pushes.length === 2, 'the startup ask covers it');
      const main = source('src/main/main.ts');
      ok(main.includes('live: () => [...agents.keys()],') && !/live: \(\) => \[\.\.\.agents\.values\(\)\]\.filter\(\(a\) => router\.forAgent\(a\.id\)\?\.isLive/.test(main), 'main does not limit the walk to live sessions');
    });

    await section('rename', () => {
      const r = rig(dir, 'rename');
      sendFirst(r, 'A');
      r.stale.snapshot(); // floors:rename snapshots the old name first
      r.names.f1 = 'Client B';
      r.stale.check(); // floors:rename runs the check
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'renamed' && r.pushes[0].from === 'Client A' && r.pushes[0].to === 'Client B', 'a renamed floor is a change at once, and the note says the floor was renamed: ' + JSON.stringify(r.pushes[0]));
      const q = rig(dir, 'rename2');
      sendFirst(q, 'A');
      q.stale.snapshot(); q.names.f1 = 'Client B'; q.rules.floors.f1 = 'Other floor words.'; q.stale.check();
      ok(q.pushes.length === 1 && q.pushes[0].kind === 'changed', 'a rename together with a text change is plain "changed"');
      // a rename together with a change of the general rules: the general change must not hide behind "that floor is now called"
      const g = rig(dir, 'rename3');
      sendFirst(g, 'A');
      g.stale.snapshot(); g.names.f1 = 'Client B'; g.rules.general = 'Different general rules.'; g.stale.check();
      ok(g.pushes.length === 1 && g.pushes[0].kind === 'changed', 'a rename plus a general rules change is plain "changed": ' + JSON.stringify(g.pushes[0]));
      // the names in a renamed note are one line (a line break or a separator becomes a space), as in the moved note
      const n = rig(dir, 'rename4');
      n.names.f1 = 'Cli\u2028ent\nA';
      sendFirst(n, 'A');
      n.stale.snapshot(); n.names.f1 = 'New\u2029Na\nme'; n.stale.check();
      ok(n.pushes.length === 1 && n.pushes[0].kind === 'renamed' && n.pushes[0].from === 'Cli ent A' && n.pushes[0].to === 'New Na me', 'the renamed names are one line: ' + JSON.stringify(n.pushes[0]));
      const floors = source('src/main/ipc/floors.ts');
      const at = floors.indexOf("ipcHandle('floors:rename'");
      ok(at > 0 && floors.slice(at, at + 500).includes('if (r?.ok) deps.rulesStale?.check();') && floors.slice(at, at + 500).includes('deps.rulesStale?.snapshot();'), 'floors:rename snapshots the old name and runs the stale check');
    });

    await section('masked', () => {
      const r = rig(dir, 'masked');
      const secret = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'; // built at run time: a secret-shaped test value
      r.rules.general = 'Use this token: ' + secret;
      const p = r.first.preview('A');
      ok(p && p.parts.join() === 'floor', 'masking drops the general part from the first message: ' + JSON.stringify(p && p.parts));
      r.first.take('A', p.id).commit();
      r.stale.check(); r.stale.check();
      ok(r.pushes.length === 0, 'a part masking dropped at the first send is not counted: no note that never clears');
      r.rules.floors.f1 = 'Changed floor words.';
      r.stale.check();
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'changed', 'a real change still gives the note');
      const u = r.first.preview('A', { updated: true });
      ok(u && Array.isArray(u.parts) && u.parts.join() === 'updated' && !u.text.includes(secret) && u.text.includes('Changed floor words.'), 'the update leaves the dropped part out too');
      // the chat got "Answer briefly." and the general rules now hold text masking drops: the update must NOT say "no rules" (nor go): the chain drops it with its reason
      const m = rig(dir, 'masked2');
      m.rules.floors = {}; m.rules.general = 'Answer briefly.';
      sendFirst(m, 'A');
      m.rules.general = 'Use this token: ' + secret;
      m.stale.check();
      ok(m.pushes.length === 1 && m.pushes[0].kind === 'changed', 'the check says the rules changed');
      const mu = m.first.preview('A', { updated: true });
      ok(mu && mu.none === true && Array.isArray(mu.dropped) && mu.dropped.length === 1 && mu.dropped[0].kind === 'updated' && mu.parts === undefined && mu.text === undefined, 'the update is dropped with the chain\'s own reason, never sent as "no rules": ' + JSON.stringify(mu));
      ok(!JSON.stringify(mu).includes('No rules apply'), 'no "no rules" text');
      // masking left out the only text there is (the chat never got it): still never "no rules"
      const m3 = rig(dir, 'masked4');
      m3.rules.general = 'Use this token: ' + secret;
      sendFirst(m3, 'A'); // only the floor part went
      m3.rules.floors = {};
      m3.stale.check();
      ok(m3.pushes.length === 1 && m3.pushes[0].kind === 'changed', 'the floor rules went: a change');
      const mu3 = m3.first.preview('A', { updated: true });
      ok(mu3 && mu3.none === true && Array.isArray(mu3.dropped) && !JSON.stringify(mu3).includes('No rules apply'), 'the update is dropped, never "no rules", while masked text exists');
      // and with a floor that still has rules, the dropped general part the chat had is not silently left out either
      const m2 = rig(dir, 'masked3');
      m2.rules.general = 'Answer briefly.';
      sendFirst(m2, 'A');
      m2.rules.general = 'Use this token: ' + secret;
      m2.stale.check();
      const mu2 = m2.first.preview('A', { updated: true });
      ok(mu2 && mu2.none === true && Array.isArray(mu2.dropped), 'a part the chat had that masking drops now drops the whole update, even with other parts');
    });

    await section('reload', () => {
      const r = rig(dir, 'reload');
      r.live.clear();
      sendFirst(r, 'A');
      r.rules.general = 'Changed while away.';
      r.stale.check();
      ok(r.pushes.length === 0, 'a chat outside the walked set has no note');
      r.live.add('A'); r.stale.check();
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'changed', 'it gets its note once it is walked');
      r.stale.check();
      ok(r.pushes.length === 1, 'once');
      r.stale.ask();
      ok(r.pushes.length === 2 && r.pushes[1].agentId === 'A', 'a reloaded window asks again and gets the note once');
      r.stale.ask();
      ok(r.pushes.length === 3, 'every ask answers (the window has forgotten), nothing is sent');
      const main = source('src/main/main.ts');
      ok(main.includes('rulesStaleCheck.check(); // spec 114 T018: a restored chat is live now'), 'main checks when a session becomes live');
      ok(main.includes('live: () => [...agents.keys()],'), 'main walks every main chat, a restored one that has not started too');
      ok(main.includes('rulesStaleAsk: () => rulesStaleCheck.ask()'), 'main answers the window\'s ask');
      const pre = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'preload', 'preload.ts'), 'utf8');
      ok(pre.includes("rulesStaleAsk: () => ipcRenderer.invoke('rules:staleAsk')"), 'the preload has the ask');
    });

    await section('limits', () => {
      const r = rig(dir, 'limits');
      sendFirst(r, 'A');
      r.rules.floors = {}; // the floor's rules are gone
      r.stale.check();
      ok(r.pushes.length === 1 && r.pushes[0].kind === 'changed', 'a floor whose rules went is a change');
      r.rules.general = ''; r.stale.check();
      const u = r.first.preview('A', { updated: true });
      ok(u && /No rules apply to this chat now\./.test(u.text), 'with no rules left the frame says so');
    });

    await section('cap', () => {
      const r = rig(dir, 'cap');
      const p0 = r.first.preview('A'); r.first.take('A', p0.id).commit();
      const g = blockDigest(p0.text, /^\[General rules /);
      const frames: string[] = [];
      for (let i = 0; i < 6; i++) {
        r.rules.general = 'Version ' + i; r.stale.check();
        const u = r.first.preview('A', { updated: true });
        const nonce = (/^\[Updated rules ([0-9a-f]{16}) /.exec(u.text) as RegExpExecArray)[1];
        frames.push(fm.partDigest(u.text, nonce));
        r.first.take('A', u.id).commit();
      }
      const has = frames.map((d) => r.rec.lookup.has('A', 'updated', d));
      ok(has.join() === 'false,true,true,true,true,true', 'on the sixth send the oldest frame drops and shows as written: ' + has.join());
      ok(r.rec.lookup.has('A', 'general', g), 'the first frame is kept');
    });
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  if (failed > 0) { console.error(`rulesstale: ${failed} section(s) failed`); process.exit(1); }
  if (M) { console.error('MUTANT NOT KILLED: ' + mutantName); process.exit(0); }
  let killed = 0;
  for (const name of Object.keys(MUTANTS)) {
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { RULESSTALE_MUTANT: name }), encoding: 'utf8', timeout: 120000 });
    assert.notStrictEqual(r.status, 99, `mutant did not apply: ${name}: ${r.stderr.slice(0, 200)}`);
    assert.notStrictEqual(r.status, 0, 'mutant NOT killed: ' + name);
    const died = [...r.stderr.matchAll(/SECTION (\w+) FAILED/g)].map((x) => x[1]);
    assert.ok(died.includes(MUTANTS[name].section), `mutant "${name}" must die in section "${MUTANTS[name].section}", it died in: ${died.join(',') || r.stderr.slice(0, 200)}`);
    killed++;
  }
  console.log(`rulesstale: ${checks} checks passed, ${killed} mutants killed`);
})().catch((e) => { console.error(e); process.exit(1); });
