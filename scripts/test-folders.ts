/** Unit tests for the saved folder list: `npm run test:folders`. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MAX_FOLDER_LABEL } from '../src/shared/names';
import { FolderStore, hasLegacyClosed, adapterOf, parseAdapterId, parseDefaultAgent, parseLabel, labelError, renameFolderOp, MAX_LABEL, parseLastSession, parseOpenSessions, parsePrevMarks, MAX_PREV_MARKS, parseSavedFloors, parseSavedFolders, restoreMode, sessionsToRestore, MAX_OPEN_SESSIONS, MAX_SESSION_NAMES, parseSessionNames, parseSessionModes, modeForSession, MAX_SESSION_MODES, parseFirstSent, MAX_FIRST_SENT, FOLDER_KEY_EXPORTED } from '../src/main/folders';
import { GROUND, GROUND_NAME } from '../src/shared/floors';

const abs = (p: string): string => path.resolve('/', p);
assert.deepStrictEqual(parseSavedFolders('not json'), []);
assert.deepStrictEqual(parseSavedFolders('{"folders":5}'), []);
assert.deepStrictEqual(parseSavedFolders('null'), []);
const parsed = parseSavedFolders(
  JSON.stringify({
    folders: [
      { workspace: abs('a'), permMode: 'ask', hidden: true, model: 'auto', effort: 'high' },
      { workspace: abs('a') }, // duplicate
      { workspace: 'relative/path' }, // not absolute
      { workspace: 5 },
      null,
      'x',
      { workspace: abs('b'), permMode: 'root', effort: 'TURBO!', model: 7 },
    ],
  }),
);
assert.strictEqual(parsed.length, 2);
assert.deepStrictEqual(parsed[0], { workspace: abs('a'), permMode: 'ask', hidden: true, model: 'auto', effort: 'high', contextTier: undefined, maxAiCredits: undefined, floor: undefined, adapterId: undefined });
assert.deepStrictEqual(parsed[1], { workspace: abs('b'), permMode: 'read-only', hidden: false, model: undefined, effort: undefined, contextTier: undefined, maxAiCredits: undefined, floor: undefined, adapterId: undefined }, 'unknown values fall back to safe defaults');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-'));
try {
  const file = path.join(dir, 'sub', 'folders.json');
  const s = new FolderStore(file);
  assert.deepStrictEqual(s.load(), [], 'missing file = empty list');
  s.upsert({ workspace: abs('proj'), permMode: 'allow', model: 'auto' });
  s.upsert({ workspace: abs('other'), permMode: 'read-only' });
  assert.ok(s.setHidden(abs('proj'), true));
  s.upsert({ workspace: abs('proj'), permMode: 'ask' }); // refresh keeps hidden
  assert.ok(!s.setHidden(abs('nope'), true));
  // survives a restart
  const again = new FolderStore(file);
  const l = again.load();
  assert.deepStrictEqual(l.map((f) => [f.workspace, f.permMode, f.hidden]), [[abs('proj'), 'ask', true], [abs('other'), 'read-only', false]]);
  assert.ok(again.remove(abs('proj')));
  assert.ok(!again.remove(abs('proj')));
  assert.deepStrictEqual(new FolderStore(file).load().map((f) => f.workspace), [abs('other')]);
  assert.strictEqual(fs.readdirSync(path.dirname(file)).filter((n) => n.endsWith('.tmp')).length, 0, 'no temp files left behind');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o077, 0, 'file is private');
  // corrupt file
  fs.writeFileSync(file, '{{{');
  assert.deepStrictEqual(new FolderStore(file).load(), []);
  // unwritable location: no throw
  const bad = new FolderStore(path.join(dir, 'sub', 'folders.json', 'x', 'y.json'));
  bad.upsert({ workspace: abs('z'), permMode: 'read-only' });
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
{
  const d2 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders2-'));
  try {
    const f2 = path.join(d2, 'f.json');
    // spec 017 FR-034 (owner decision 2026-10-31: no doors): `closed` in an old file is ignored on read and dropped from the file at the first load
    fs.writeFileSync(f2, JSON.stringify({ version: 1, folders: [{ workspace: abs('r1'), permMode: 'allow', hidden: true, closed: true, floor: 'f-keep', maxAiCredits: 70 }, { workspace: abs('r2'), permMode: 'ask', closed: false }, { workspace: abs('r3') }] }));
    assert.strictEqual(hasLegacyClosed(fs.readFileSync(f2, 'utf8')), true);
    const st = new FolderStore(f2);
    const loaded = st.load();
    assert.ok(loaded.every((f) => !('closed' in f)), 'no folder carries a closed flag after the read');
    assert.deepStrictEqual(loaded.map((f) => [f.workspace, f.permMode, f.hidden, f.maxAiCredits]), [[abs('r1'), 'allow', true, 70], [abs('r2'), 'ask', false, undefined], [abs('r3'), 'read-only', false, undefined]], 'everything else about the folders is kept (closed rooms open; hidden stays hidden)');
    const onDisk = fs.readFileSync(f2, 'utf8');
    assert.strictEqual(hasLegacyClosed(onDisk), false, 'the file no longer carries closed');
    assert.ok(!/"closed"/.test(onDisk), 'not even closed: false');
    assert.deepStrictEqual(new FolderStore(f2).load().map((f) => [f.workspace, f.permMode, f.hidden]), loaded.map((f) => [f.workspace, f.permMode, f.hidden]), 'a second start reads the same');
    // a file without the flag is not rewritten by a load; a damaged file is never written over
    fs.utimesSync(f2, 1000, 1000);
    new FolderStore(f2).load();
    assert.strictEqual(fs.statSync(f2).mtimeMs, 1000 * 1000, 'a load of a file without the flag writes nothing');
    const bad2 = path.join(d2, 'bad.json');
    fs.writeFileSync(bad2, '{"folders": [{"workspace": "x", "closed": true');
    new FolderStore(bad2).load();
    assert.strictEqual(fs.readFileSync(bad2, 'utf8'), '{"folders": [{"workspace": "x", "closed": true', 'a damaged file is left as it is');
    assert.strictEqual(hasLegacyClosed('not json'), false);
    assert.strictEqual(hasLegacyClosed(JSON.stringify({ folders: 'x' })), false);
    // the other saves still work on the same file
    st.upsert({ workspace: abs('r1'), permMode: 'allow' });
    assert.ok(st.setPermMode(abs('r1'), 'allow'));
    assert.strictEqual(new FolderStore(f2).load()[0].permMode, 'allow', 'Allow all is saved as chosen (spec 003 FR-025)');
  } finally {
    fs.rmSync(d2, { recursive: true, force: true });
  }
}
{
  // per-folder credit cap (spec 011): a plain number, validated on read and write
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders3-'));
  try {
    const f3 = path.join(d3, 'f.json');
    const st = new FolderStore(f3);
    st.upsert({ workspace: abs('c1'), permMode: 'ask', maxAiCredits: 45 });
    assert.strictEqual(new FolderStore(f3).load()[0].maxAiCredits, 45, 'cap survives a restart');
    assert.ok(st.setMaxAiCredits(abs('c1'), '60.25'));
    assert.strictEqual(new FolderStore(f3).load()[0].maxAiCredits, 60.25);
    assert.ok(st.setMaxAiCredits(abs('c1'), -1), 'invalid clears');
    assert.strictEqual(new FolderStore(f3).load()[0].maxAiCredits, undefined);
    assert.ok(!st.setMaxAiCredits(abs('nope'), 50));
    assert.strictEqual(parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('x'), maxAiCredits: 'lots' }, { workspace: abs('y'), maxAiCredits: 1e9 }] })).map((f) => f.maxAiCredits).join(','), ',');
  } finally {
    fs.rmSync(d3, { recursive: true, force: true });
  }
}
// spec 003 FR-025/026: the saved mode is restored exactly, Allow all included, flagged "restored" only for Allow all
assert.deepStrictEqual(restoreMode('allow'), { mode: 'allow', restored: true }, 'Allow all comes back as Allow all, flagged');
assert.deepStrictEqual(restoreMode('ask'), { mode: 'ask', restored: false });
assert.deepStrictEqual(restoreMode('read-only'), { mode: 'read-only', restored: false });
{
  const d4 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-mode-'));
  try {
    const f4 = path.join(d4, 'folders.json');
    const st = new FolderStore(f4);
    st.upsert({ workspace: abs('m1'), permMode: 'allow' });
    st.upsert({ workspace: abs('m2'), permMode: 'ask' });
    st.upsert({ workspace: abs('m3'), permMode: 'read-only' });
    const back = new FolderStore(f4).load();
    assert.deepStrictEqual(back.map((f) => f.permMode), ['allow', 'ask', 'read-only'], 'every mode survives a restart exactly');
    assert.ok(st.setPermMode(abs('m2'), 'allow'));
    assert.strictEqual(new FolderStore(f4).load()[1].permMode, 'allow', 'a switch to Allow all is saved as allow');
    st.upsert({ workspace: abs('m1'), permMode: 'read-only' });
    assert.strictEqual(new FolderStore(f4).load()[0].permMode, 'read-only', 'a later choice replaces it (per folder)');
    assert.strictEqual(new FolderStore(f4).load()[2].permMode, 'read-only', 'other folders are untouched');
    // an older file with allow is restored as allow
    fs.writeFileSync(f4, JSON.stringify({ folders: [{ workspace: abs('old'), permMode: 'allow', hidden: false }] }));
    assert.strictEqual(new FolderStore(f4).load()[0].permMode, 'allow');
  } finally {
    fs.rmSync(d4, { recursive: true, force: true });
  }
}
{
  // model choice and context tier (spec 030): saved in our own file only, unknown values dropped
  const d5 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-model-'));
  try {
    const f5 = path.join(d5, 'f.json');
    const st = new FolderStore(f5);
    st.upsert({ workspace: abs('p1'), permMode: 'ask', model: 'auto', effort: 'low', maxAiCredits: 40 });
    assert.ok(st.setModelChoice(abs('p1'), { model: 'sim-deep', effort: 'high', contextTier: 'long' }));
    let back = new FolderStore(f5).load()[0];
    assert.deepStrictEqual([back.model, back.effort, back.contextTier, back.maxAiCredits, back.permMode], ['sim-deep', 'high', 'long', 40, 'ask'], 'only the model choice changes; the cap and mode stay');
    assert.ok(st.setModelChoice(abs('p1'), { model: 'sim-fast' }));
    back = new FolderStore(f5).load()[0];
    assert.deepStrictEqual([back.model, back.effort, back.contextTier], ['sim-fast', 'high', undefined], 'effort kept when not given, tier back to the default');
    assert.ok(st.setModelChoice(abs('p1'), { model: 'sim-deep', effort: null }));
    assert.strictEqual(new FolderStore(f5).load()[0].effort, undefined, 'null clears the effort');
    assert.ok(st.setModelChoice(abs('p1'), { model: 'sim-deep', effort: 'none' }));
    assert.strictEqual(new FolderStore(f5).load()[0].effort, 'none', 'spec 007 FR-008: a model\'s own effort name (none) is saved');
    assert.ok(st.setModelChoice(abs('p1'), { model: 'sim-deep', effort: 'TURBO!' }));
    assert.strictEqual(new FolderStore(f5).load()[0].effort, 'none', 'a malformed effort is not saved (the last one stays)');
    assert.ok(!st.setModelChoice(abs('nope'), { model: 'x' }));
    assert.ok(!st.setModelChoice(abs('p1'), { model: '' }));
    assert.ok(!st.setModelChoice(abs('p1'), { model: 'x'.repeat(101) }));
    // a file with junk or with a tier we do not know
    fs.writeFileSync(f5, JSON.stringify({ folders: [{ workspace: abs('a'), contextTier: 'long' }, { workspace: abs('b'), contextTier: 'huge' }, { workspace: abs('c'), contextTier: 5 }] }));
    assert.deepStrictEqual(new FolderStore(f5).load().map((f) => f.contextTier), ['long', undefined, undefined]);
    // a new session started with the saved folder refreshes the choice (tier included)
    const s2 = new FolderStore(f5);
    s2.load();
    s2.upsert({ workspace: abs('a'), permMode: 'ask', model: 'auto' });
    assert.strictEqual(new FolderStore(f5).load()[0].contextTier, undefined, 'a plain upsert (new session choice) resets the tier');
    // spec 007 FR-016: the Auto tier is remembered per folder agent, kept while it uses another model, junk dropped on load
    assert.ok(s2.setModelChoice(abs('a'), { model: 'auto', autoTier: 'balance' }));
    assert.strictEqual(new FolderStore(f5).load()[0].autoTier, 'balance');
    assert.ok(s2.setModelChoice(abs('a'), { model: 'sim-fast' }));
    assert.deepStrictEqual([new FolderStore(f5).load()[0].model, new FolderStore(f5).load()[0].autoTier], ['sim-fast', 'balance'], 'kept on another model');
    assert.ok(s2.setModelChoice(abs('a'), { model: 'auto', autoTier: 'fast' as never }));
    assert.strictEqual(new FolderStore(f5).load()[0].autoTier, 'balance', 'a name outside the allow-list is not saved');
    s2.upsert({ workspace: abs('a'), permMode: 'ask', model: 'auto' });
    assert.strictEqual(new FolderStore(f5).load()[0].autoTier, 'balance', 'a plain upsert keeps the agent\'s tier');
    assert.ok(!('autoTier' in new FolderStore(f5).load()[1]), 'never written for a folder without one');
    // review on #642: null clears the agent's own tier (Undo to none); setAutoTier (FR-019) changes only the tier
    const keep = new FolderStore(f5).load()[0];
    assert.ok(s2.setModelChoice(abs('a'), { model: 'auto', autoTier: null }));
    assert.ok(!('autoTier' in new FolderStore(f5).load()[0]), 'null clears');
    assert.ok(s2.setAutoTier(abs('a'), 'intelligence'));
    const after = new FolderStore(f5).load()[0];
    assert.deepStrictEqual([after.autoTier, after.model, after.contextTier, after.permMode], ['intelligence', keep.model, keep.contextTier, keep.permMode], 'only the tier changes');
    assert.ok(s2.setAutoTier(abs('a'), 'fast' as never));
    assert.ok(!('autoTier' in new FolderStore(f5).load()[0]), 'an unknown name clears (none of its own)');
    assert.ok(!s2.setAutoTier(abs('nope'), 'balance'));
    fs.writeFileSync(f5, JSON.stringify({ folders: [{ workspace: abs('a'), autoTier: 'intelligence' }, { workspace: abs('b'), autoTier: 'fast' }, { workspace: abs('c'), autoTier: { toString: 'balance' } }, { workspace: abs('d'), autoTier: '__proto__' }] }));
    assert.deepStrictEqual(new FolderStore(f5).load().map((f) => f.autoTier), ['intelligence', undefined, undefined, undefined]);
    // Copilot's own settings are never part of the file
    assert.ok(!fs.readFileSync(f5, 'utf8').match(/repoScope|modelChangeScope|pickerPersistence/));
  } finally {
    fs.rmSync(d5, { recursive: true, force: true });
  }
}
{
  // floors (spec 033): saved in the same file, folders keep everything else, a file from before floors still loads
  const d6 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-floors-'));
  try {
    const f6 = path.join(d6, 'f.json');
    // a file written before this feature: one ground floor, on, every folder on it
    fs.writeFileSync(f6, JSON.stringify({ version: 1, folders: [{ workspace: abs('old1'), permMode: 'ask', hidden: true, model: 'auto', effort: 'high', maxAiCredits: 50 }, { workspace: abs('old2') }] }));
    const st = new FolderStore(f6);
    st.load();
    assert.deepStrictEqual(st.floors(), { floors: [{ id: GROUND, name: GROUND_NAME, on: true }], lastFloor: GROUND });
    assert.strictEqual(st.floorOfFolder(abs('old1')), GROUND);
    assert.strictEqual(st.floorOfFolder(abs('unknown')), GROUND);
    const snapshot = (w: string): unknown => {
      const f = new FolderStore(f6).load().find((x) => x.workspace === w);
      return f && [f.permMode, f.hidden, f.model, f.effort, f.contextTier, f.maxAiCredits];
    };
    const before = snapshot(abs('old1'));
    // create + move + restart
    const c = st.createFloor('Client A');
    assert.ok(c.ok);
    const ca = c.doc.floors[1].id;
    assert.ok(st.moveFolder(abs('old1'), ca));
    assert.ok(!st.moveFolder(abs('old1'), 'f-zzzzzzzz'), 'unknown floor refused');
    assert.ok(!st.moveFolder(abs('nope'), ca), 'unknown folder refused');
    let again = new FolderStore(f6);
    again.load();
    assert.strictEqual(again.floorOfFolder(abs('old1')), ca, 'folder floor survives a restart');
    assert.deepStrictEqual(again.floors().floors.map((f) => f.name), [GROUND_NAME, 'Client A']);
    assert.deepStrictEqual(snapshot(abs('old1')), before, 'moving changes nothing else about the folder (FR-005)');
    // on/off, Only and order survive a restart
    assert.ok(st.createFloor('Personal').ok);
    assert.ok(st.setFloorOn(ca, false).ok);
    const ids = st.floors().floors.map((f) => f.id);
    assert.ok(st.reorderFloors([ids[2], ids[0], ids[1]]).ok);
    again = new FolderStore(f6);
    again.load();
    assert.deepStrictEqual(again.floors().floors.map((f) => [f.name, f.on]), [['Personal', true], [GROUND_NAME, true], ['Client A', false]]);
    assert.ok(st.onlyFloor(ca).ok);
    again = new FolderStore(f6);
    again.load();
    assert.deepStrictEqual(again.floors().floors.map((f) => f.on), [false, false, true], 'Only survives a restart');
    // a new folder goes to the chosen floor, which becomes the default; unknown -> ground
    st.upsert({ workspace: abs('new1'), permMode: 'read-only', floor: ca });
    assert.strictEqual(st.floorOfFolder(abs('new1')), ca);
    assert.strictEqual(st.floors().lastFloor, ca);
    st.upsert({ workspace: abs('new2'), permMode: 'read-only', floor: 'f-zzzzzzzz' });
    assert.strictEqual(st.floorOfFolder(abs('new2')), GROUND);
    st.upsert({ workspace: abs('new1'), permMode: 'ask' }); // refresh keeps the floor
    assert.strictEqual(st.floorOfFolder(abs('new1')), ca);
    // delete: folders back on the ground floor in the same write, no folder lost, lastFloor reset
    assert.ok(!st.deleteFloor(GROUND).ok);
    assert.ok(st.deleteFloor(ca).ok);
    again = new FolderStore(f6);
    const folders = again.load();
    assert.deepStrictEqual(folders.map((f) => f.workspace), [abs('old1'), abs('old2'), abs('new1'), abs('new2')], 'no folder lost (SC-006)');
    assert.ok(folders.every((f) => f.floor === undefined), 'every folder back on the ground floor');
    assert.strictEqual(again.floors().lastFloor, GROUND);
    assert.deepStrictEqual(snapshot(abs('old1')), before);
    // a folder pointing at a floor that is not in the file is on the ground floor
    fs.writeFileSync(f6, JSON.stringify({ version: 1, floors: [{ id: GROUND, name: 'G', on: false }], folders: [{ workspace: abs('x'), floor: 'f-gonegone' }] }));
    const s3 = new FolderStore(f6);
    s3.load();
    assert.strictEqual(s3.floorOfFolder(abs('x')), GROUND);
    assert.strictEqual(s3.floors().floors[0].on, false, 'a ground floor that is off stays off');
    // damaged floors part: folders still load, floors fall back to the default
    assert.deepStrictEqual(parseSavedFloors('{{{'), { floors: [{ id: GROUND, name: GROUND_NAME, on: true }], lastFloor: GROUND });
    assert.deepStrictEqual(parseSavedFloors(JSON.stringify({ floors: 'x', folders: [] })).floors.length, 1);
    // the file holds only floor ids, names and on/off next to the folder data (FR-015)
    const text = fs.readFileSync(f6, 'utf8');
    assert.ok(!/token|secret|prompt/i.test(text));
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f6).mode & 0o077, 0, 'file is private');
  } finally {
    fs.rmSync(d6, { recursive: true, force: true });
  }
}
{
  // adapter id per folder (spec 012 T013, FR-042..FR-044)
  assert.strictEqual(parseAdapterId('codex'), 'codex');
  assert.strictEqual(parseAdapterId('future-agent'), 'future-agent', 'a well-formed unknown id is kept');
  const bad: unknown[] = ['copilot', 'Claude', '', '1x', 'a'.repeat(33), 5, null, undefined];
  for (const v of bad) {
    assert.strictEqual(parseAdapterId(v), undefined, `parseAdapterId(${JSON.stringify(v)})`);
    assert.strictEqual(adapterOf({ adapterId: parseAdapterId(v) }), 'copilot', `adapterOf(${JSON.stringify(v)})`);
  }
  assert.strictEqual(parseAdapterId('a'.repeat(32)), 'a'.repeat(32), '32 chars is the limit');
  assert.strictEqual(adapterOf({ adapterId: 'codex' }), 'codex');
  const parsedA = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('a1'), adapterId: 'codex' }, { workspace: abs('a2'), adapterId: 'copilot' }, { workspace: abs('a3'), adapterId: 'Bad' }] }));
  assert.deepStrictEqual(parsedA.map((f) => f.adapterId), ['codex', undefined, undefined]);

  const d7 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-adapter-'));
  try {
    const f7 = path.join(d7, 'f.json');
    const read = (): { folders: Record<string, unknown>[] } => JSON.parse(fs.readFileSync(f7, 'utf8'));
    // (c) an old Copilot-only file: no adapterId is ever written
    const old = { version: 1, floors: [{ id: GROUND, name: GROUND_NAME, on: true }], lastFloor: GROUND, folders: [{ workspace: abs('o1'), permMode: 'ask', hidden: false, model: 'auto', maxAiCredits: 45 }, { workspace: abs('o2'), permMode: 'read-only', hidden: false }] };
    fs.writeFileSync(f7, JSON.stringify(old, null, 2));
    const before = fs.readFileSync(f7, 'utf8');
    const st = new FolderStore(f7);
    st.load();
    assert.ok(st.setHidden(abs('o1'), true));
    const afterText = fs.readFileSync(f7, 'utf8');
    assert.ok(!afterText.includes('adapterId'), 'Copilot-only file never gets adapterId');
    const expected = JSON.parse(before);
    expected.folders[0].hidden = true;
    assert.deepStrictEqual(JSON.parse(afterText), expected, 'only the change made differs');
    // byte-identical after a plain load and save
    fs.writeFileSync(f7, JSON.stringify({ version: 1, floors: old.floors, lastFloor: GROUND, folders: old.folders }, null, 2));
    const b0 = fs.readFileSync(f7, 'utf8');
    const stB = new FolderStore(f7);
    stB.load();
    assert.ok(stB.setHidden(abs('o1'), false)); // no-op value, forces a save
    assert.strictEqual(fs.readFileSync(f7, 'utf8'), b0, 'load + save of a Copilot-only file is byte-identical');

    // (d) an unknown well-formed id survives a load, another write and a reload
    fs.writeFileSync(f7, JSON.stringify({ version: 1, folders: [{ workspace: abs('u1'), permMode: 'ask', hidden: false, adapterId: 'future-agent' }] }));
    const stD = new FolderStore(f7);
    stD.load();
    assert.ok(stD.setPermMode(abs('u1'), 'allow'));
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'future-agent');
    assert.strictEqual(read().folders[0].adapterId, 'future-agent', 'written back unchanged');

    // (e) upsert
    fs.rmSync(f7);
    const stE = new FolderStore(f7);
    stE.upsert({ workspace: abs('e1'), permMode: 'ask', adapterId: 'codex' });
    assert.strictEqual(stE.get(abs('e1'))?.adapterId, 'codex', 'a new entry can start with an adapter');
    stE.upsert({ workspace: abs('e1'), permMode: 'allow' });
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'codex', 'upsert without adapterId keeps it');
    stE.upsert({ workspace: abs('e1'), permMode: 'allow', adapterId: 'claude' });
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'claude', 'upsert with adapterId sets it');
    stE.upsert({ workspace: abs('e1'), permMode: 'allow', adapterId: 'Bad Id' });
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'claude', 'a malformed id given to upsert keeps the existing value');
    stE.upsert({ workspace: abs('e1'), permMode: 'allow', adapterId: undefined });
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'claude', 'an explicit undefined keeps the existing value');
    stE.upsert({ workspace: abs('e1'), permMode: 'allow', adapterId: 'copilot' });
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, undefined, 'copilot clears the id');
    stE.upsert({ workspace: abs('e3'), permMode: 'ask', adapterId: 'Bad Id' });
    assert.strictEqual(stE.get(abs('e3'))?.adapterId, undefined, 'a new entry with a malformed id gets none');
    stE.upsert({ workspace: abs('e2'), permMode: 'ask' });
    assert.strictEqual(stE.get(abs('e2'))?.adapterId, undefined, 'a new entry gets none');
    assert.ok(!('adapterId' in read().folders[1]) || read().folders[1].adapterId === undefined);
    assert.ok(!fs.readFileSync(f7, 'utf8').includes('"adapterId": "copilot"'));

    // (f) setAdapterId
    fs.rmSync(f7);
    const stF = new FolderStore(f7);
    stF.upsert({ workspace: abs('s1'), permMode: 'ask', model: 'auto', effort: 'high', maxAiCredits: 45 });
    stF.createFloor('Two');
    const fl = stF.floors().floors[1].id;
    assert.ok(stF.moveFolder(abs('s1'), fl));
    assert.ok(stF.setHidden(abs('s1'), true));
    const others = (): unknown => {
      const f = new FolderStore(f7).load()[0];
      return [f.model, f.floor, f.maxAiCredits, f.permMode, f.hidden, f.effort, f.workspace];
    };
    const snap = others();
    assert.ok(stF.setAdapterId(abs('s1'), 'codex'));
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, 'codex');
    assert.deepStrictEqual(others(), snap, 'codex: other fields unchanged');
    assert.ok(stF.setAdapterId(abs('s1'), 'copilot'));
    assert.strictEqual(new FolderStore(f7).load()[0].adapterId, undefined);
    assert.ok(!fs.readFileSync(f7, 'utf8').includes('adapterId'), 'copilot removes the field from the file');
    assert.deepStrictEqual(others(), snap, 'copilot: other fields unchanged');
    assert.ok(stF.setAdapterId(abs('s1'), 'codex'));
    const text = fs.readFileSync(f7, 'utf8');
    assert.ok(!stF.setAdapterId(abs('s1'), 'Bad Id'));
    assert.ok(!stF.setAdapterId(abs('s1'), 5));
    assert.ok(!stF.setAdapterId(abs('s1'), undefined));
    assert.ok(!stF.setAdapterId(abs('s1'), ''));
    assert.strictEqual(fs.readFileSync(f7, 'utf8'), text, 'a refused id leaves the file unchanged');
    assert.ok(!stF.setAdapterId(abs('nope'), 'codex'));
    assert.strictEqual(fs.readFileSync(f7, 'utf8'), text, 'an unknown folder leaves the file unchanged');
    assert.deepStrictEqual(others(), snap);

    // (g) private file
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f7).mode & 0o077, 0, 'file stays private');
  } finally {
    fs.rmSync(d7, { recursive: true, force: true });
  }
}
// spec 006 FR-018: the folder display name
{
  assert.strictEqual(parseLabel('  Client   site '), 'Client site');
  assert.strictEqual(parseLabel(''), undefined);
  assert.strictEqual(parseLabel('   '), undefined);
  assert.strictEqual(parseLabel('x'.repeat(40)), 'x'.repeat(40));
  assert.strictEqual(parseLabel('x'.repeat(41)), undefined);
  assert.strictEqual(parseLabel('é'.repeat(40)), 'é'.repeat(40), 'characters, not UTF-16 units');
  assert.strictEqual(parseLabel('a\u0007b'), undefined, 'no control characters');
  assert.strictEqual(parseLabel(42), undefined);
  // spec 059 delta 2026-10-24: the session-name rule for folder names too (hidden characters, bidi overrides, zero width, C1), refused with a reason by labelError
  for (const v of ['Proj\x07x', 'Proj\u202eexe', 'zero\u200bwidth', 'a\u0085b']) {
    assert.strictEqual(parseLabel(v), undefined, JSON.stringify(v));
    assert.strictEqual(labelError(v), 'Remove control or hidden characters.', JSON.stringify(v));
  }
  assert.strictEqual(labelError('x'.repeat(41)), `Use 1 to ${MAX_LABEL} characters.`);
  assert.strictEqual(labelError('x'.repeat(40)), '');
  assert.strictEqual(labelError(''), '', 'empty is fine: it resets');
  assert.strictEqual(labelError('   '), '');
  assert.strictEqual(labelError(42), `Use 1 to ${MAX_LABEL} characters.`);
  assert.ok(/secret/.test(labelError('ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789')), 'a token-looking name is refused, as for sessions');
  assert.strictEqual(MAX_LABEL, MAX_FOLDER_LABEL, 'one length');
  // the handler's logic (renameFolderOp) with a fake store: an invalid non-empty name never reaches setLabel, so the saved label stays
  {
    const saved = new Map<string, string | undefined>([['/w', 'Kept']]);
    let setCalls = 0;
    const fake = { setLabel: (ws: string, l: unknown) => { setCalls++; const t = parseLabel(l); saved.set(ws, t); return { label: t }; } };
    for (const v of ['Proj\x07x', 'Proj\u202eexe', 'zero\u200bwidth', 'x'.repeat(41), 'ghp_' + 'abcdefghijklmnopqrstuvwxyz0123456789', 42, undefined]) {
      const r = renameFolderOp(fake, '/w', v);
      assert.strictEqual(r.ok, false, JSON.stringify(v));
      assert.ok(!r.ok && typeof r.error === 'string' && r.error.length > 0, `a reason for ${JSON.stringify(v)}`);
      assert.strictEqual(setCalls, 0, `setLabel was not called for ${JSON.stringify(v)}`);
      assert.strictEqual(saved.get('/w'), 'Kept', `the label is unchanged after ${JSON.stringify(v)}`);
    }
    assert.deepStrictEqual(renameFolderOp(fake, '/w', ''), { ok: true, label: undefined }, 'empty resets');
    assert.strictEqual(setCalls, 1); assert.strictEqual(saved.get('/w'), undefined, 'the label is reset');
    assert.deepStrictEqual(renameFolderOp(fake, '/w', '  New   name '), { ok: true, label: 'New name' });
    assert.deepStrictEqual(renameFolderOp(undefined, '/w', 'x'), { ok: false });
    assert.deepStrictEqual(renameFolderOp({ setLabel: () => false }, '/w', 'x'), { ok: false }, 'an unknown folder');
  }
  const d3 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders3-'));
  try {
    const f3 = path.join(d3, 'f.json');
    const st = new FolderStore(f3);
    st.upsert({ workspace: abs('l1'), permMode: 'read-only' });
    assert.deepStrictEqual(st.setLabel(abs('l1'), ' Website '), { label: 'Website' });
    assert.strictEqual(st.setLabel(abs('nope'), 'x'), false);
    assert.strictEqual(new FolderStore(f3).load()[0].label, 'Website', 'the label survives a restart');
    st.upsert({ workspace: abs('l1'), permMode: 'ask' });
    assert.strictEqual(new FolderStore(f3).load()[0].label, 'Website', 'a new session in the folder keeps the label');
    assert.deepStrictEqual(st.setLabel(abs('l1'), ''), { label: undefined });
    assert.strictEqual(new FolderStore(f3).load()[0].label, undefined, 'empty goes back to the folder name');
    const bad = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('l2'), permMode: 'ask', label: 'y'.repeat(41) }, { workspace: abs('l3'), permMode: 'ask', label: { x: 1 } }] }));
    assert.deepStrictEqual(bad.map((f) => f.label), [undefined, undefined], 'a bad saved label is ignored, the folder kept');
  } finally {
    fs.rmSync(d3, { recursive: true, force: true });
  }
}
// spec 043 FR-009: the folder's default agent (an id only)
{
  assert.strictEqual(parseDefaultAgent('pirate'), 'pirate');
  assert.strictEqual(parseDefaultAgent('user:reviewer@v2/x.y-z'), 'user:reviewer@v2/x.y-z');
  assert.strictEqual(parseDefaultAgent(''), undefined);
  assert.strictEqual(parseDefaultAgent('a b'), undefined);
  assert.strictEqual(parseDefaultAgent('x'.repeat(101)), undefined);
  assert.strictEqual(parseDefaultAgent(7), undefined);
  const d4 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-'));
  try {
    const f4 = path.join(d4, 'f.json');
    const st = new FolderStore(f4);
    st.upsert({ workspace: abs('d1'), permMode: 'read-only' });
    assert.deepStrictEqual(st.setDefaultAgent(abs('d1'), 'pirate'), { defaultAgent: 'pirate' });
    assert.strictEqual(st.setDefaultAgent(abs('d1'), 'bad id'), false, 'a bad id changes nothing');
    assert.strictEqual(st.setDefaultAgent(abs('nope'), 'pirate'), false);
    assert.strictEqual(new FolderStore(f4).load()[0].defaultAgent, 'pirate', 'the default survives a restart');
    st.upsert({ workspace: abs('d1'), permMode: 'ask' });
    assert.strictEqual(new FolderStore(f4).load()[0].defaultAgent, 'pirate', 'a new session in the folder keeps the default');
    assert.deepStrictEqual(st.setDefaultAgent(abs('d1'), null), { defaultAgent: undefined });
    assert.ok(!('defaultAgent' in new FolderStore(f4).load()[0]), 'cleared means not written');
    const bad = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('d2'), permMode: 'ask', defaultAgent: 'a b' }, { workspace: abs('d3'), permMode: 'ask', defaultAgent: ['x'] }] }));
    assert.deepStrictEqual(bad.map((f) => f.defaultAgent), [undefined, undefined], 'a bad saved default is ignored, the folder kept');
  } finally {
    fs.rmSync(d4, { recursive: true, force: true });
  }
}
// spec 006 FR-020: the folder's last session (an id and its harness only)
{
  assert.deepStrictEqual(parseLastSession({ id: '5f0c-1', adapterId: 'claude' }), { id: '5f0c-1', adapterId: 'claude' });
  assert.deepStrictEqual(parseLastSession({ id: 'abc', adapterId: 'copilot' }), { id: 'abc' }, 'copilot is the default, not written');
  assert.strictEqual(parseLastSession({ id: '../x' }), undefined);
  assert.strictEqual(parseLastSession({ id: '' }), undefined);
  assert.strictEqual(parseLastSession({ id: 'a'.repeat(101) }), undefined);
  assert.strictEqual(parseLastSession('abc'), undefined);
  assert.deepStrictEqual(parseLastSession({ id: 'abc', adapterId: 'Bad Id' }), { id: 'abc' }, 'a bad harness id falls back to copilot');
  const d5 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-'));
  try {
    const f5 = path.join(d5, 'f.json');
    const st = new FolderStore(f5);
    st.upsert({ workspace: abs('s1'), permMode: 'read-only' });
    assert.strictEqual(st.setLastSession(abs('s1'), 'sess-1', 'claude'), true);
    assert.deepStrictEqual(new FolderStore(f5).load()[0].lastSession, { id: 'sess-1', adapterId: 'claude' }, 'survives a restart');
    const t0 = fs.statSync(f5).mtimeMs;
    fs.utimesSync(f5, new Date(0), new Date(0));
    st.setLastSession(abs('s1'), 'sess-1', 'claude');
    assert.strictEqual(fs.statSync(f5).mtimeMs, 0, 'the same session is not written again');
    assert.ok(t0 > 0);
    st.upsert({ workspace: abs('s1'), permMode: 'ask' });
    assert.strictEqual(new FolderStore(f5).load()[0].lastSession?.id, 'sess-1', 'a new session in the folder keeps it until it gets a message');
    st.clearLastSession(abs('s1'), 'other');
    assert.strictEqual(new FolderStore(f5).load()[0].lastSession?.id, 'sess-1', 'removing another session keeps it');
    st.clearLastSession(abs('s1'), 'sess-1');
    assert.ok(!('lastSession' in new FolderStore(f5).load()[0]), 'removing that session forgets it');
    assert.strictEqual(st.setLastSession(abs('nope'), 'x', undefined), false, 'only saved folders');
    assert.strictEqual(st.setLastSession(abs('s1'), 'bad id', undefined), false, 'a bad id is refused');
  } finally {
    fs.rmSync(d5, { recursive: true, force: true });
  }
}
// spec 052 FR-088: every open session of a folder (at most 6) comes back; files with only lastSession still work
{
  assert.strictEqual(MAX_OPEN_SESSIONS, 6);
  assert.strictEqual(parseOpenSessions('x'), undefined);
  assert.strictEqual(parseOpenSessions([]), undefined);
  assert.deepStrictEqual(parseOpenSessions([{ id: 'a' }, { id: 'a' }, { id: '../x' }, 5, { id: 'b', adapterId: 'claude' }]), [{ id: 'a' }, { id: 'b', adapterId: 'claude' }], 'bad and duplicate entries dropped');
  assert.deepStrictEqual(parseOpenSessions(Array.from({ length: 9 }, (_, i) => ({ id: 's' + i })))?.map((x) => x.id), ['s3', 's4', 's5', 's6', 's7', 's8'], 'the newest 6 kept');
  assert.deepStrictEqual(sessionsToRestore({}), [], 'nothing saved: the folder starts fresh');
  assert.deepStrictEqual(sessionsToRestore({ lastSession: { id: 'L' } }), [{ id: 'L' }], 'an older file with only lastSession');
  assert.deepStrictEqual(sessionsToRestore({ lastSession: { id: 'b' }, openSessions: [{ id: 'a' }, { id: 'b' }, { id: 'c', adapterId: 'codex' }] }), [{ id: 'b' }, { id: 'a' }, { id: 'c', adapterId: 'codex' }], 'the last session first, then the others in order');
  // an older file reads back unchanged
  const old = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('o'), lastSession: { id: 'L1' } }] }));
  assert.ok(!('openSessions' in old[0]));
  assert.deepStrictEqual(sessionsToRestore(old[0]), [{ id: 'L1' }]);
  const d6 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders6-'));
  try {
    const f6 = path.join(d6, 'f.json');
    const st = new FolderStore(f6);
    st.upsert({ workspace: abs('m'), permMode: 'ask' });
    assert.strictEqual(st.addOpenSession(abs('nope'), 'x', undefined), false, 'only saved folders');
    assert.strictEqual(st.addOpenSession(abs('m'), 'bad id', undefined), false, 'a bad id is refused');
    for (const id of ['s1', 's2', 's3']) assert.ok(st.addOpenSession(abs('m'), id, id === 's2' ? 'claude' : undefined));
    st.setLastSession(abs('m'), 's2', 'claude');
    const mtime = fs.statSync(f6).mtimeMs;
    st.addOpenSession(abs('m'), 's1', undefined); // already there: no write
    assert.strictEqual(fs.statSync(f6).mtimeMs, mtime);
    let back = new FolderStore(f6).load()[0];
    assert.deepStrictEqual(back.openSessions, [{ id: 's1' }, { id: 's2', adapterId: 'claude' }, { id: 's3' }], 'survives a restart');
    assert.deepStrictEqual(sessionsToRestore(back).map((x) => x.id), ['s2', 's1', 's3']);
    // past 6, the oldest that is not the last session is dropped
    for (const id of ['s4', 's5', 's6', 's7', 's8']) st.addOpenSession(abs('m'), id, undefined);
    back = new FolderStore(f6).load()[0];
    assert.deepStrictEqual(back.openSessions?.map((x) => x.id), ['s2', 's4', 's5', 's6', 's7', 's8'], 'capped at 6, the last session kept');
    st.removeOpenSession(abs('m'), 's5');
    st.removeOpenSession(abs('m'), 'zz'); // unknown: nothing changes
    back = new FolderStore(f6).load()[0];
    assert.deepStrictEqual(back.openSessions?.map((x) => x.id), ['s2', 's4', 's6', 's7', 's8'], 'a removed session is not restored');
    st.removeOpenSession(abs('m'), 's2');
    back = new FolderStore(f6).load()[0];
    assert.ok(!('lastSession' in back), 'removing the last session forgets it too');
    for (const id of ['s4', 's6', 's7', 's8']) st.removeOpenSession(abs('m'), id);
    assert.ok(!('openSessions' in new FolderStore(f6).load()[0]), 'an empty list is not written');
  } finally {
    fs.rmSync(d6, { recursive: true, force: true });
  }
}
// Spec 006 FR-026: pins and hides of Previous sessions (ids only, strict id shape, cap 200, exclusive, no migration)
{
  const OK = 'a1b2c3d4-0000-4000-8000-000000000001';
  assert.strictEqual(parsePrevMarks('x'), undefined);
  assert.strictEqual(parsePrevMarks([]), undefined);
  assert.deepStrictEqual(
    parsePrevMarks([{ src: 'copilot', id: OK }, { src: 'copilot', id: OK }, { src: 'vscode', id: 'abc123/def-456' }, { src: 'codex', id: 'x' }, null, 5, { src: 'copilot' }, { id: OK }]),
    [{ src: 'copilot', id: OK }, { src: 'vscode', id: 'abc123/def-456' }, { src: 'codex', id: 'x' }],
    'bad shapes dropped, duplicates collapsed',
  );
  // the id allow-list: traversal, drive letters, absolute paths, empty, overlong, control characters, extra fields
  for (const bad of ['../x', '..\\x', 'a/../b', '..', '.hidden', 'C:\\x', 'C:/x', '/etc/passwd', '\\\\host\\share', '', 'a'.repeat(101), 'a\u0000b', 'a\nb', 'a b', 'a/b', 'a.b', 'a:b', '-x', '\u0007'])
    assert.strictEqual(parsePrevMarks([{ src: 'copilot', id: bad }]), undefined, `refused for an agent session: ${JSON.stringify(bad)}`);
  for (const bad of ['abc', 'a/b/c', '../x/y', 'a/..', '../..', '/a/b', 'a\\b/c', 'a/b\u0000', 'C:/a/b', 'a//b'])
    assert.strictEqual(parsePrevMarks([{ src: 'vscode', id: bad }]), undefined, `refused for a VS Code key: ${JSON.stringify(bad)}`);
  assert.strictEqual(parsePrevMarks([{ src: 'Copilot', id: OK }, { src: '../x', id: OK }, { src: '', id: OK }, { src: 'a'.repeat(40), id: OK }]), undefined, 'bad src');
  assert.strictEqual(parsePrevMarks(Array.from({ length: 300 }, (_, i) => ({ src: 'copilot', id: 's' + i })))?.length, MAX_PREV_MARKS);
  assert.strictEqual(parsePrevMarks(Array.from({ length: 300 }, (_, i) => ({ src: 'copilot', id: 's' + i })))?.[0].id, 's100', 'the newest 200 kept');

  const d7 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders7-'));
  try {
    const f7 = path.join(d7, 'f.json');
    const st = new FolderStore(f7);
    st.upsert({ workspace: abs('m'), permMode: 'ask' });
    const reload = (): SavedFolderLike => new FolderStore(f7).load()[0];
    type SavedFolderLike = ReturnType<FolderStore['list']>[number];
    assert.ok(!('prevPinned' in reload()) && !('prevHidden' in reload()), 'no migration: nothing pinned or hidden');
    assert.strictEqual(st.markPrevious(abs('nope'), 'copilot', OK, 'pin'), false, 'only saved folders');
    assert.strictEqual(st.markPrevious(abs('m'), 'copilot', '../x', 'pin'), false, 'a bad id is refused');
    assert.strictEqual(st.markPrevious(abs('m'), 'copilot', OK, 'delete'), false, 'a bad mark is refused');
    assert.strictEqual(st.markPrevious(abs('m'), 'vscode', OK, 'pin'), false, 'a session id is not a VS Code key');
    assert.strictEqual(fs.existsSync(f7) ? fs.readFileSync(f7, 'utf8').includes('prev') : false, false, 'refusals write nothing');
    assert.ok(st.markPrevious(abs('m'), 'copilot', OK, 'pin'));
    assert.ok(st.markPrevious(abs('m'), 'vscode', 'h1/c1', 'hide'));
    assert.deepStrictEqual(reload().prevPinned, [{ src: 'copilot', id: OK }]);
    assert.deepStrictEqual(reload().prevHidden, [{ src: 'vscode', id: 'h1/c1' }], 'survives a restart');
    const mt = fs.statSync(f7).mtimeMs;
    st.markPrevious(abs('m'), 'copilot', OK, 'pin'); // no change: no write
    st.markPrevious(abs('m'), 'copilot', OK, 'unhide');
    st.markPrevious(abs('m'), 'codex', 'zz', 'unpin');
    assert.strictEqual(fs.statSync(f7).mtimeMs, mt, 'no rewrite when unchanged');
    st.markPrevious(abs('m'), 'copilot', OK, 'hide'); // hiding unpins
    assert.ok(!('prevPinned' in reload()));
    assert.deepStrictEqual(reload().prevHidden?.map((x) => x.id), ['h1/c1', OK]);
    st.markPrevious(abs('m'), 'copilot', OK, 'pin'); // pinning unhides
    assert.deepStrictEqual(reload().prevPinned, [{ src: 'copilot', id: OK }]);
    assert.deepStrictEqual(reload().prevHidden?.map((x) => x.id), ['h1/c1']);
    for (let i = 0; i < 205; i++) st.markPrevious(abs('m'), 'copilot', 'p' + i, 'pin');
    assert.strictEqual(reload().prevPinned?.length, MAX_PREV_MARKS, 'capped at 200');
    assert.strictEqual(reload().prevPinned?.[0].id, 'p5', 'the oldest dropped');
    st.dropPrevious(abs('m'), 'vscode', 'h1/c1');
    assert.ok(!('prevHidden' in reload()), 'dropped with the session; an empty list is not written');
    const mt2 = fs.statSync(f7).mtimeMs;
    st.dropPrevious(abs('m'), 'copilot', 'never-there');
    assert.strictEqual(fs.statSync(f7).mtimeMs, mt2);
    st.remove(abs('m'));
    assert.deepStrictEqual(new FolderStore(f7).load(), [], 'the lists go with the folder');
    assert.ok(!fs.readFileSync(f7, 'utf8').includes('p5'));
    if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f7).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(d7, { recursive: true, force: true });
  }
}

// ---- spec 059 FR-005: the user's session names ----
{
  assert.strictEqual(parseSessionNames(undefined), undefined);
  assert.strictEqual(parseSessionNames([]), undefined);
  assert.deepStrictEqual(
    parseSessionNames([
      { src: 'claude', id: 'a1', name: ' First  name ' },
      null,
      'x',
      { src: 'Bad Src', id: 'a2', name: 'x' }, // adapter id rule
      { src: 'claude', id: 'bad id', name: 'x' }, // id rule
      { src: 'claude', id: 'a3', name: 'x'.repeat(61) }, // name rule
      { src: 'claude', id: 'a4', name: 'bad\u0000' },
      { src: 'claude', id: 'a5', name: '' },
      { src: 'codex', id: 'a1', name: 'Other app, same id', inApp: true },
      { src: 'claude', id: 'a1', name: 'Second', pending: true }, // same (src, id): the last wins, at the end
      { src: 'copilot', id: 'a6', name: 'Both flags', inApp: true, pending: true }, // inApp wins
    ]),
    [
      { src: 'codex', id: 'a1', name: 'Other app, same id', inApp: true },
      { src: 'claude', id: 'a1', name: 'Second', pending: true },
      { src: 'copilot', id: 'a6', name: 'Both flags', inApp: true },
    ],
  );
  const many = Array.from({ length: 250 }, (_, i) => ({ src: 'copilot', id: `s${i}`, name: `n${i}` }));
  const kept = parseSessionNames(many) ?? [];
  assert.strictEqual(kept.length, MAX_SESSION_NAMES);
  assert.strictEqual(kept[0].id, 's50', 'the oldest are dropped');
  // tolerant load: a folder with garbage names loads, and an older file has no field
  const loaded = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('a'), sessionNames: 5 }, { workspace: abs('b') }] }));
  assert.ok(!('sessionNames' in loaded[0]) && !('sessionNames' in loaded[1]));

  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-names-'));
  try {
    const f = path.join(d, 'folders.json');
    const st = new FolderStore(f);
    st.upsert({ workspace: abs('m'), permMode: 'ask' });
    assert.strictEqual(st.setSessionName(abs('nope'), 'copilot', 's1', 'x'), false, 'only saved folders');
    assert.strictEqual(st.setSessionName(abs('m'), 'copilot', 'bad id', 'x'), false);
    assert.strictEqual(st.setSessionName(abs('m'), 'copilot', 's1', 'x'.repeat(61)), false);
    assert.ok(st.setSessionName(abs('m'), 'copilot', 's1', 'Billing', { inApp: true }));
    assert.ok(st.setSessionName(abs('m'), 'claude', 's2', 'Other', { pending: true }));
    assert.deepStrictEqual(st.sessionNameOf(abs('m'), 'copilot', 's1'), { src: 'copilot', id: 's1', name: 'Billing', inApp: true });
    assert.strictEqual(st.sessionNameOf(abs('m'), 'codex', 's1'), undefined, 'the adapter is part of the key');
    const mtime = fs.statSync(f).mtimeMs;
    await_sync();
    assert.ok(st.setSessionName(abs('m'), 'claude', 's2', 'Other', { pending: true }));
    assert.strictEqual(fs.statSync(f).mtimeMs, mtime, 'unchanged: no write');
    assert.deepStrictEqual(new FolderStore(f).load()[0].sessionNames?.map((e) => e.id), ['s1', 's2'], 'survives a restart');
    assert.ok(st.setSessionName(abs('m'), 'copilot', 's1', 'Renamed')); // moves to the end, flags reset
    assert.deepStrictEqual(new FolderStore(f).load()[0].sessionNames, [{ src: 'claude', id: 's2', name: 'Other', pending: true }, { src: 'copilot', id: 's1', name: 'Renamed' }]);
    // reset removes; the empty list is not written
    st.setSessionName(abs('m'), 'copilot', 's1', undefined);
    st.dropSessionName(abs('m'), 'claude', 's2');
    assert.ok(!('sessionNames' in new FolderStore(f).load()[0]));
    assert.ok(st.setSessionName(abs('m'), 'copilot', 'zz', undefined), 'removing an unknown name is fine');
    // cap per folder
    for (let i = 0; i < 205; i++) st.setSessionName(abs('m'), 'copilot', `s${i}`, `n${i}`);
    const back = new FolderStore(f).load()[0].sessionNames ?? [];
    assert.strictEqual(back.length, MAX_SESSION_NAMES);
    assert.strictEqual(back[0].id, 's5');
    // gone with the folder
    st.remove(abs('m'));
    assert.strictEqual(st.sessionNameOf(abs('m'), 'copilot', 's204'), undefined);
    assert.ok(!fs.readFileSync(f, 'utf8').includes('s204'));
    // a failed write puts the list back
    st.upsert({ workspace: abs('w'), permMode: 'ask' });
    assert.ok(st.setSessionName(abs('w'), 'copilot', 'k1', 'Keep'));
    fs.rmSync(f);
    fs.mkdirSync(f); // the file path is now a directory: rename onto it fails
    assert.strictEqual(st.setSessionName(abs('w'), 'copilot', 'k2', 'Lost'), false, 'a failed write is reported');
    assert.strictEqual(st.sessionNameOf(abs('w'), 'copilot', 'k2'), undefined, 'and not kept in memory');
    assert.ok(st.sessionNameOf(abs('w'), 'copilot', 'k1'));
  } finally {
    fs.rmSync(d, { recursive: true, force: true });
  }
}
function await_sync(): void {
  const end = Date.now() + 20;
  while (Date.now() < end) { /* make the next write's mtime differ */ }
}
// spec 003 (2026-10-21 delta, owner's report): each session comes back in the mode last chosen for it, not the folder's last one
{
  assert.strictEqual(MAX_SESSION_MODES, 50);
  assert.strictEqual(parseSessionModes('x'), undefined);
  assert.strictEqual(parseSessionModes([]), undefined);
  assert.deepStrictEqual(parseSessionModes([{ id: 'a', mode: 'allow' }, { id: 'a', mode: 'ask' }, { id: '../x', mode: 'allow' }, { id: 'b', mode: 'root' }, 7, { id: 'c', mode: 'read-only' }]), [{ id: 'a', mode: 'ask' }, { id: 'c', mode: 'read-only' }], 'bad entries dropped, the later of two wins');
  assert.strictEqual(parseSessionModes(Array.from({ length: 60 }, (_, i) => ({ id: 's' + i, mode: 'ask' })))?.length, 50, 'the newest 50 kept');
  // the reported case: session A in Allow all, then session B of the same folder switched to Read-only (the folder's mode follows B)
  const f = { sessionModes: [{ id: 'A', mode: 'allow' as const }, { id: 'B', mode: 'read-only' as const }] };
  assert.deepStrictEqual(modeForSession(f, ['A'], 'read-only'), { mode: 'allow', fromSession: true }, 'A comes back in Allow all, its own mode');
  assert.deepStrictEqual(modeForSession(f, ['B'], 'allow'), { mode: 'read-only', fromSession: true }, 'B in Read-only, its own mode');
  assert.deepStrictEqual(modeForSession(f, ['Z'], 'ask'), { mode: 'ask', fromSession: false }, 'nothing remembered: the fallback');
  assert.deepStrictEqual(modeForSession(undefined, [undefined], 'read-only'), { mode: 'read-only', fromSession: false }, 'no folder, no id: the fallback');
  assert.deepStrictEqual(modeForSession({}, ['A'], 'allow'), { mode: 'allow', fromSession: false }, 'an older file without the list: the folder mode, as before');
  // an older file reads back unchanged
  const old = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('o'), permMode: 'allow' }] }));
  assert.ok(!('sessionModes' in old[0]));
  const d8 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders8-'));
  try {
    const f8 = path.join(d8, 'f.json');
    const st = new FolderStore(f8);
    st.upsert({ workspace: abs('m'), permMode: 'read-only' });
    assert.strictEqual(st.setSessionMode(abs('nope'), 'A', 'allow'), false, 'only saved folders');
    assert.strictEqual(st.setSessionMode(abs('m'), 'bad id', 'allow'), false, 'a bad id is refused');
    assert.strictEqual(st.setSessionMode(abs('m'), 'A', 'root' as never), false, 'a bad mode is refused');
    assert.ok(st.setSessionMode(abs('m'), 'A', 'allow'));
    st.setPermMode(abs('m'), 'allow');
    assert.ok(st.setSessionMode(abs('m'), 'B', 'read-only'));
    st.setPermMode(abs('m'), 'read-only');
    const mtime = fs.statSync(f8).mtimeMs;
    st.setSessionMode(abs('m'), 'B', 'read-only'); // unchanged: no write
    assert.strictEqual(fs.statSync(f8).mtimeMs, mtime);
    const back = new FolderStore(f8).load()[0];
    assert.strictEqual(back.permMode, 'read-only', 'the folder mode is the last one chosen anywhere in it');
    assert.deepStrictEqual(modeForSession(back, ['A'], back.permMode), { mode: 'allow', fromSession: true }, 'after a restart A is still Allow all');
    assert.deepStrictEqual(restoreMode(modeForSession(back, ['A'], back.permMode).mode), { mode: 'allow', restored: true }, 'and flagged restored, so the chip says so');
    for (let i = 0; i < 55; i++) st.setSessionMode(abs('m'), 'x' + i, 'ask');
    assert.strictEqual(new FolderStore(f8).load()[0].sessionModes?.length, 50, 'capped at 50');
    assert.ok(!fs.readFileSync(f8, 'utf8').includes('"A"'), 'the oldest dropped');
  } finally {
    fs.rmSync(d8, { recursive: true, force: true });
  }
}
// ---- spec 059 FR-180: no session title is saved (constitution III; spec 120 FR-442); an old file's `sessionTitles` is dropped on the next write ----
{
  const dT = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders-titles-'));
  try {
    const fT = path.join(dT, 'f.json');
    fs.writeFileSync(fT, JSON.stringify({ version: 1, folders: [{ workspace: abs('m'), permMode: 'ask', lastSession: { id: 's1' }, openSessions: [{ id: 's1' }], sessionTitles: [{ id: 's1', title: 'Old title' }] }] }));
    const st = new FolderStore(fT);
    const loaded = st.load();
    assert.strictEqual(loaded.length, 1, 'a file with the old key still loads');
    assert.strictEqual(loaded[0].permMode, 'ask');
    assert.deepStrictEqual(sessionsToRestore(loaded[0]).map((x) => x.id), ['s1'], 'and its sessions still come back');
    assert.ok(!('sessionTitles' in loaded[0]), 'the old key is not kept in memory');
    assert.ok(fs.readFileSync(fT, 'utf8').includes('sessionTitles'), 'loading alone writes nothing');
    // what noteLastSession writes for a session that runs (main.ts): none of it carries a title
    st.setLastSession(abs('m'), 's2', undefined);
    st.addOpenSession(abs('m'), 's2', undefined);
    st.setSessionMode(abs('m'), 's2', 'allow');
    const raw = fs.readFileSync(fT, 'utf8');
    const keys = new Set<string>();
    JSON.parse(raw, (k, v) => (keys.add(k), v));
    assert.ok(![...keys].some((k) => /title/i.test(k)), 'no title key in the saved JSON: ' + [...keys].join(','));
    assert.ok(!raw.includes('Old title'), 'the old title is gone from the file');
  } finally {
    fs.rmSync(dT, { recursive: true, force: true });
  }
}
// ---- spec 059 FR-180: the main.ts wiring, checked as source text (Electron is not loadable here) ----
{
  const noComments = (t: string): string => t.split('\n').map((l) => l.replace(/(^|\s)\/\/.*$/, '')).join('\n');
  const body = (src: string, head: string): string => {
    const at = src.indexOf(head);
    assert.ok(at >= 0, 'found ' + head);
    const end = src.indexOf('\nfunction ', at + 1); // the function's own text, up to the next top-level function (no fixed window: it fits whatever the line endings)
    return src.slice(at, end < 0 ? undefined : end);
  };
  const checkWiring = (raw: string): void => {
    const src = noComments(raw);
    // (a) nothing about titles goes to the folder store anywhere in main.ts
    assert.ok(!/folderStore\??\.\w*[Tt]itle/.test(src), 'main.ts saves no title in the folder store');
    // (b) restoreFolders collects only restored sessions (ls), after the alias, and hands them on after the loop; it lists nothing itself
    const rf = body(src, 'function restoreFolders');
    const al = rf.indexOf('applyStoredAlias(info);');
    const col = rf.indexOf('if (ls) restored.push(info.id);');
    const hand = rf.indexOf('titlesAfterLoad.push(...restored);');
    const loopEnd = rf.lastIndexOf('/* folder gone or not a folder any more */');
    assert.ok(al >= 0 && col > al && loopEnd > col && hand > loopEnd, 'restoreFolders collects restored desks and hands them on after the loop');
    assert.ok(!rf.includes('restoredTitlesOp('), 'no listing during the restore (startup)');
    // (c) the one call runs once the window has loaded, with the list emptied (a second window does not list again)
    assert.strictEqual(src.split('restoredTitlesOp(').length - 1, 1, 'one call');
    const cw = body(src, 'function createWindow');
    const at = cw.indexOf("win.webContents.once('did-finish-load', () => { const ids = titlesAfterLoad.splice(0); if (ids.length) void restoredTitlesOp(");
    assert.ok(at >= 0, 'the titles are read after the window loaded (did-finish-load), from the emptied list');
    const args = cw.slice(at, cw.indexOf('\n', at));
    assert.ok(args.includes(', ids).catch(() => undefined); });'), 'the restored ids, a failure swallowed');
    assert.ok(!args.includes('folderStore'), 'the folder store is not given to it');
    assert.ok(args.includes("push: (a) => toRenderer('agents:title', { id: a.id, title: a.title })"), 'the window is told on its own channel (not agent:event: no last activity)');
    assert.ok(args.includes('held: (id) => !!updateBlocks(id, false)'), 'an app being updated is not asked');
  };
  const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8').replace(/\r\n/g, '\n'); // a Windows checkout has CRLF
  checkWiring(mainSrc);
  const mutate = (from: string, to: string): string => {
    assert.strictEqual(mainSrc.split(from).length - 1, 1, 'the mutant anchor is found once: ' + from);
    const m = mainSrc.replace(from, to);
    assert.notStrictEqual(m, mainSrc, 'the mutant applied');
    return m;
  };
  const dies = (m: string, what: string): void => assert.throws(() => checkWiring(m), assert.AssertionError, 'mutant survives: ' + what);
  dies(mutate('        if (ls) restored.push(info.id);\n', ''), 'restored desks not collected');
  dies(mutate('  titlesAfterLoad.push(...restored);', '  void restored;'), 'not handed on');
  dies(mutate('  titlesAfterLoad.push(...restored);', '  void restoredTitlesOp({ agents, resumeIdFor, router, push: () => undefined }, restored);'), 'listed during the restore (no deferral)');
  dies(mutate("win.webContents.once('did-finish-load', () => { const ids = titlesAfterLoad.splice(0);", "(() => { const ids = titlesAfterLoad.splice(0);"), 'not after the window load');
  dies(mutate('const ids = titlesAfterLoad.splice(0);', 'const ids = [...titlesAfterLoad];'), 'list not emptied');
  dies(mutate('if (ids.length) void restoredTitlesOp(', 'if (ids.length) void (async (..._x: unknown[]) => 0)('), 'titles never asked');
  dies(mutate(', ids).catch(() => undefined); });', ', ids); });'), 'a failure not swallowed');
  dies(mutate("push: (a) => toRenderer('agents:title',", "push: (a) => toRenderer('agent:event',"), 'pushed as an agent event');
  dies(mutate('held: (id) => !!updateBlocks(id, false)', 'held: () => false'), 'update hold ignored');
  dies(mutate('applyStoredAlias(info); // spec 059 FR-014\n        if (ls) restored.push(info.id);', 'if (ls) restored.push(info.id);\n        applyStoredAlias(info); // spec 059 FR-014'), 'collected before the alias');
  dies(mutate('  syncSessionName(a, e.title); // spec 059 FR-011\n', '  syncSessionName(a, e.title); // spec 059 FR-011\n  folderStore?.setSessionTitle(wsKey(a), resumeIdFor(a.id), e.title);\n'), 'a title saved again');
  dies(mutate('void restoredTitlesOp({ agents, resumeIdFor, router, held:', 'void restoredTitlesOp({ agents, resumeIdFor, router, folderStore, held:'), 'the store handed in');
}
// ---- spec 059 FR-180: the window side of `agents:title` (preload and app.js), source text ----
{
  const rd = (rel: string): string => fs.readFileSync(path.join(__dirname, '..', '..', rel), 'utf8').replace(/\r\n/g, '\n');
  const check = (pre: string, app: string): void => {
    assert.ok(pre.includes("onAgentTitle: (cb) => sub('agents:title', cb),"), 'preload subscribes agents:title');
    const at = app.indexOf('if(bridge.onAgentTitle)bridge.onAgentTitle(');
    assert.ok(at >= 0, 'app.js listens');
    const line = app.slice(at, app.indexOf('\n', at));
    assert.ok(line.includes('applyTitle(a,e.title)') && !line.includes('lastEventAt') && !line.includes('onLiveEvent'), 'the title is applied as a runtime title (alias still wins in repaintName), with no activity');
  };
  const pre = rd('src/preload/preload.ts'), app = rd('src/renderer/app.js');
  check(pre, app);
  const mut = (src: string, from: string, to: string): string => {
    assert.strictEqual(src.split(from).length - 1, 1, 'the mutant anchor is found once: ' + from);
    const m = src.replace(from, to);
    assert.notStrictEqual(m, src, 'the mutant applied');
    return m;
  };
  assert.throws(() => check(mut(pre, "sub('agents:title', cb)", "sub('agents:renamed', cb)"), app), assert.AssertionError, 'mutant survives: preload channel');
  assert.throws(() => check(pre, mut(app, 'if(a)applyTitle(a,e.title);', 'if(a)onLiveEvent({type:\'title\',sessionId:a.id,title:e.title});')), assert.AssertionError, 'mutant survives: replayed as an event');
  assert.throws(() => check(pre, mut(app, 'if(bridge.onAgentTitle)bridge.onAgentTitle(', 'if(bridge.onAgentTitleX)bridge.onAgentTitleX(')), assert.AssertionError, 'mutant survives: not listened');
}
// spec 114 T014 (FR-025): `firstSent` on the folder entry: the rules part kinds with 16-hex digests, or skipped, per session id
{
  const hex = (n: number): string => n.toString(16).padStart(16, '0');
  assert.strictEqual(MAX_FIRST_SENT, 50);
  assert.strictEqual(parseFirstSent('x'), undefined);
  assert.strictEqual(parseFirstSent([]), undefined);
  assert.deepStrictEqual(parseFirstSent([
    { id: 'a', parts: [{ kind: 'general', digest: hex(1) }, { kind: 'memory', digest: hex(2) }, { kind: 'floor', digest: 'NOTHEX0123456789' }, { kind: 'floor', digest: hex(3) }, 7, { kind: 'general', digest: hex(4) }] },
    { id: '../x', parts: [{ kind: 'general', digest: hex(1) }] },
    { id: 'b', parts: [] },
    { id: 'c', parts: [{ kind: 'role', digest: hex(1) }] },
    { id: 'd', skipped: true },
    { id: 'e', parts: [{ kind: 'general', digest: hex(5).toUpperCase().replace('0000', '000G') }] },
    { id: 'f', parts: [{ kind: 'floor', digest: hex(6) + '0' }] },
    { id: 'g', parts: [{ kind: 'general', digest: 'ABCDEF0123456789' }] },
    null, 'x',
  ]), [{ id: 'a', parts: [{ kind: 'floor', digest: hex(3) }, { kind: 'general', digest: hex(4) }] }, { id: 'd', parts: [], skipped: true }], 'bad ids, unknown kinds, non-hex or wrong-length digests, empty entries dropped; one part per kind, the later wins');
  assert.strictEqual(parseFirstSent(Array.from({ length: 60 }, (_, i) => ({ id: 's' + i, parts: [{ kind: 'general', digest: hex(i) }] })))?.length, 50, 'the newest 50 kept');
  const old = parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('o'), permMode: 'allow' }] }));
  assert.ok(!('firstSent' in old[0]), 'an older file reads back unchanged');
  assert.ok(parseSavedFolders(JSON.stringify({ folders: [{ workspace: abs('o'), permMode: 'allow', firstSent: [{ id: 'a', parts: [{ kind: 'general', digest: hex(9) }] }] }] }))[0].firstSent, 'the parser of the folder file keeps it');
  const d9 = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-folders9-'));
  try {
    const f9 = path.join(d9, 'f.json');
    const st = new FolderStore(f9);
    st.upsert({ workspace: abs('m'), permMode: 'read-only' });
    assert.strictEqual(st.recordFirstSent(abs('nope'), 'A', 'general', hex(1)), false, 'only saved folders');
    assert.strictEqual(st.recordFirstSent(abs('m'), 'bad id', 'general', hex(1)), false, 'a bad id is refused');
    assert.strictEqual(st.recordFirstSent(abs('m'), 'A', 'memory' as never, hex(1)), false, 'an unknown kind is refused');
    assert.strictEqual(st.recordFirstSent(abs('m'), 'A', 'general', 'a rules text, not a digest'), false, 'a text is refused: only a 16-hex digest is kept');
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'general', hex(1)));
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'floor', hex(2)));
    const mtime = fs.statSync(f9).mtimeMs;
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'floor', hex(2)));
    assert.strictEqual(fs.statSync(f9).mtimeMs, mtime, 'unchanged: no write');
    // the same kind with a new digest replaces the digest and writes (FR-026 relies on it); an identical record writes nothing
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'floor', hex(7)));
    assert.deepStrictEqual(st.firstSentOf(abs('m'), 'A')?.parts, [{ kind: 'general', digest: hex(1) }, { kind: 'floor', digest: hex(7) }], 'a new digest for the same kind replaces it');
    assert.ok(new FolderStore(f9).load()[0].firstSent?.[0].parts.some((x) => x.digest === hex(7)) && !fs.readFileSync(f9, 'utf8').includes(hex(2)), 'and it is written');
    const mt2 = fs.statSync(f9).mtimeMs;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30);
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'floor', hex(7)));
    assert.strictEqual(fs.statSync(f9).mtimeMs, mt2, 'an identical record does not write');
    assert.ok(st.recordFirstSent(abs('m'), 'A', 'floor', hex(2)));
    assert.ok(st.skipFirstSent(abs('m'), 'B'));
    const back = new FolderStore(f9).load()[0];
    assert.deepStrictEqual(back.firstSent, [{ id: 'A', parts: [{ kind: 'general', digest: hex(1) }, { kind: 'floor', digest: hex(2) }] }, { id: 'B', parts: [], skipped: true }], 'round trip after a restart');
    assert.deepStrictEqual(new FolderStore(f9).firstSentOf(abs('m'), 'A') ?? null, null, 'an unloaded store knows nothing');
    const st2 = new FolderStore(f9); st2.load();
    assert.strictEqual(st2.firstSentOf(abs('m'), 'A')?.parts.length, 2);
    assert.strictEqual(st2.firstSentOf(abs('m'), 'Z'), undefined);
    for (let i = 0; i < 55; i++) st2.recordFirstSent(abs('m'), 'x' + i, 'general', hex(i));
    assert.strictEqual(st2.get(abs('m'))?.firstSent?.length, 50, 'the live store itself holds at most 50 (not only the parser on re-read)');
    assert.ok(!st2.get(abs('m'))?.firstSent?.some((x) => x.id === 'A' || x.id === 'x0'), 'the oldest are gone from the live store');
    const capped = new FolderStore(f9).load()[0];
    assert.strictEqual(capped.firstSent?.length, 50, 'capped at 50');
    assert.ok(!fs.readFileSync(f9, 'utf8').includes('"A"') && fs.readFileSync(f9, 'utf8').includes('"x54"'), 'the oldest dropped, the newest kept');
    // spec 114 T019 (D2): forgetSkippedFirstSent removes a record that holds only a skip, never one with a sent part, never an unknown id
    assert.ok(st2.recordFirstSent(abs('m'), 'F1', 'general', hex(3)) && st2.skipFirstSent(abs('m'), 'F1'), 'F1: a sent part, then skipped');
    assert.strictEqual(st2.forgetSkippedFirstSent(abs('m'), 'F1'), false, 'a record with a sent part is never removed'); assert.strictEqual(st2.firstSentOf(abs('m'), 'F1')?.parts.length, 1, 'and keeps its part');
    assert.strictEqual(st2.forgetSkippedFirstSent(abs('m'), 'nope'), false, 'an unknown id: nothing');
    assert.ok(st2.skipFirstSent(abs('m'), 'F2') && st2.forgetSkippedFirstSent(abs('m'), 'F2'), 'a skip-only record is removed');
    const after = new FolderStore(f9).load()[0].firstSent ?? [];
    assert.ok(!after.some((x) => x.id === 'F2') && after.some((x) => x.id === 'F1'), 'F2 is gone on disk, the sent F1 is not');
  } finally {
    fs.rmSync(d9, { recursive: true, force: true });
  }
  assert.strictEqual(FOLDER_KEY_EXPORTED.firstSent, false, 'firstSent is not in the keys a setup export may carry (109 FR-019)');
}
console.log('folders tests passed');
