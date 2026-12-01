/**
 * Characters, separate from themes (spec 077 FR-064..FR-067, FR-070; issue #814). No Electron, no credits. `npm run test:characters`.
 *   - the shared rule (src/shared/characters.ts) and the renderer's copy (theme.js) answer alike;
 *   - kit resolution: every Characters value on every built-in theme, the old Cheeky Crew id, a user pack, unknown values;
 *   - the migration: the old theme becomes Clean Office with Characters = Cheeky, written once; a stored choice is kept; unknown values dropped;
 *   - the settings round trip through the real IPC handlers (`settings:setCharacters`, `settings:get`, `settings:setTheme`) on a stand-in electron.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathToFileURL } from 'url';
import { CHARACTER_CHOICES, CHARACTER_KITS, FLAT_HEAD_SETS, SET_CHOICES, LEGACY_CREW_THEME, PIXEL_CHARACTERS, kitFor, migrateLegacyTheme, parseCharacters } from '../src/shared/characters';
import * as charactersModule from '../src/shared/characters';
import { parseSettings } from '../src/shared/credits';
import { SCENE_KITS } from '../src/shared/themes';

const ROOT = path.resolve(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const T = require(path.join(ROOT, 'src', 'renderer', 'theme.js'));

// --- the two copies of the rule (agent notes: two copies, one corpus) ---
assert.deepStrictEqual(T.CHARACTERS, [...CHARACTER_CHOICES], 'theme.js lists the same Characters values, in the same order');
assert.deepStrictEqual([...CHARACTER_CHOICES], ['theme', 'office', 'minimalist', 'cheeky', 'prehistoric', 'pirate', 'monster', 'royal', 'rebels', 'pixel', 'mine'], 'Office people right after the default (spec 102 FR-321), Retro pixel (FR-320), then My characters (spec 096 FR-040) appended; the crews keep their order (FR-064, FR-072)');
assert.deepStrictEqual(T.FLAT_HEAD_SETS, [...FLAT_HEAD_SETS], 'theme.js names the same Flat-head sets (spec 102 FR-203, T390)');
assert.deepStrictEqual(T.SET_CHOICES, [...SET_CHOICES], 'theme.js names the same set values (spec 102 FR-320, FR-321)');
// spec 102 FR-266, FR-320 (review of #1676): the stored value is `pixel`; `retro` is the SET (and the world and the flag), never a Characters value, and T344's rename is not built: a stored `retro` is dropped like any value off the list (FR-064), in main and in the renderer, with no alias
assert.strictEqual(parseCharacters('retro'), undefined, 'main: a stored retro is dropped (the value is pixel; retro is the set)');
assert.strictEqual(T.parseCharacters('retro'), undefined, 'renderer: a stored retro is dropped (the value is pixel; retro is the set)');
assert.deepStrictEqual(parseSettings('{"characters":"retro"}'), {}, 'main: a settings file holding characters retro reads back with no characters');
assert.strictEqual(CHARACTER_KITS.mine, 'crew', 'spec 096 FR-040: My characters draw the crew kit');
// spec 096 T044: Settings offers the first eight and `mine` only behind the character list; a stored `mine` with no character draws the theme's own (check-characters runs it)
{
  const screens = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'screens.js'), 'utf8').replace(/\r\n/g, '\n');
  const list = /const charItems=\(\)=>\{[\s\S]*?const list=\[([^\n]*)\];/.exec(screens)?.[1] ?? '';
  const offered = [...new Set([...list.matchAll(/\bid:'([a-z]+)'/g)].map((m) => m[1]))];
  assert.ok(offered.length > 0 && !offered.includes('mine'), "the list line holds the choices that are always offered, not 'mine'");
  assert.ok(/if\(mineN>=0\)list\.push\(\{id:'mine'/.test(screens), 'and mine, when the app can list characters (spec 096 T044)');
  assert.ok(!/T\.CHARACTERS|THEME\.CHARACTERS/.test(screens), 'and does not list from theme.js');
  assert.ok(/<small title="\$\{esc\(c\.sub\)\}">\$\{esc\(c\.sub\)\}<\/small>/.test(screens), 'issue 2277: a Characters row\'s second line gives its full text in a title (macOS cuts it)');
  const appJs = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(/THEME\.setCharacters\(drawableCharacters\(CHARS_CHOSEN\)\)/.test(appJs) && /const drawableCharacters=c=>c==='mine'&&!\(CREW&&CREW\.idsFor\('mine'\)\.length\)\?'theme':c;/.test(appJs), "a stored mine with no character draws the theme's own");
}
assert.deepStrictEqual(T.CHARACTER_KITS, { ...CHARACTER_KITS }, 'theme.js maps each choice to the same kit');
assert.strictEqual(T.LEGACY_CREW_THEME, LEGACY_CREW_THEME);
for (const k of Object.values(CHARACTER_KITS)) assert.ok(SCENE_KITS.includes(k) && T.SCENE_KITS.includes(k), `${k} is a scene kit`);

const corpus: unknown[] = [...CHARACTER_CHOICES, 'Mine', 'mine ', 'Cheeky', 'Prehistoric', 'prehistoric ', 'Pirate', 'pirate ', 'Monster', 'monster ', 'Royal', 'royal ', 'Rebels', 'rebels ', ' cheeky', 'crew', 'office', '', null, undefined, 0, {}, [], '__proto__', 'constructor', 'theme\n'];
for (const v of corpus) {
  assert.strictEqual(T.parseCharacters(v), parseCharacters(v), 'parseCharacters agrees on ' + JSON.stringify(v));
  for (const kit of [...SCENE_KITS, undefined, '']) assert.strictEqual(T.kitFor(kit, v), kitFor(kit, v), `kitFor(${kit}, ${JSON.stringify(v)}) agrees`);
}

// --- kit resolution (FR-065): every built-in theme, each value ---
const OWN: Record<string, string> = { 'clean-office': 'office', retro: 'pixel' };
assert.deepStrictEqual(T.list().map((t: { id: string }) => t.id).sort(), Object.keys(OWN).sort(), 'the built-in themes; Cheeky Crew is not one of them (FR-066)');
assert.ok(!T.list().some((t: { id: string; name: string }) => t.id === LEGACY_CREW_THEME || /cheeky/i.test(t.name)), 'Cheeky is not listed as a theme');
for (const [id, own] of Object.entries(OWN)) {
  T.setCharacters('theme');
  T.setTheme(id);
  assert.strictEqual(T.current().id, id);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is ${own}`);
  assert.strictEqual(T.sceneKit(), own, `${id}: The theme's own draws ${own}`);
  T.setCharacters('minimalist');
  assert.strictEqual(T.sceneKit(), 'office', `${id}: Minimalist draws the office kit`);
  T.setCharacters('cheeky');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Cheeky draws the crew kit on top of it`);
  assert.strictEqual(T.current().id, id, `${id}: the theme stays`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by the choice`);
  T.setCharacters('prehistoric');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Prehistoric draws the crew kit on top of it (FR-072)`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by Prehistoric`);
  T.setCharacters('pirate');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Pirate draws the crew kit on top of it (FR-074)`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by Pirate`);
  T.setCharacters('monster');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Monster draws the crew kit on top of it (FR-075)`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by Monster`);
  T.setCharacters('royal');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Royal draws the crew kit on top of it (FR-076)`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by Royal`);
  T.setCharacters('rebels');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: Animal Rebels draws the crew kit on top of it (FR-077)`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by Animal Rebels`);
  T.setCharacters('mine');
  assert.strictEqual(T.sceneKit(), 'crew', `${id}: My characters draw the crew kit on top of it, in any world (spec 096 FR-040)`);
  assert.strictEqual(T.current().id, id, `${id}: the theme stays under My characters`);
  assert.strictEqual(T.themeKit(), own, `${id}: its own kit is unchanged by My characters`);
  T.setCharacters('nonsense');
  assert.strictEqual(T.characters(), 'theme', `${id}: an unknown value is the default`);
  assert.strictEqual(T.sceneKit(), own, `${id}: and draws the theme's own`);
}
// spec 102 FR-320, FR-321 (T290): the two set values parse in main and in the renderer, are kept whatever the flag, and in Flat Retro pixel draws its heads (T390) and so do Office people (T391)
for (const v of ['office', 'pixel']) {
  assert.strictEqual(parseCharacters(v), v, `main keeps ${v}`); assert.strictEqual(T.parseCharacters(v), v, `the renderer keeps ${v}`);
  assert.deepStrictEqual(parseSettings(JSON.stringify({ characters: v })), { characters: v }, `a stored ${v} is read back (main knows no flag: FR-322)`);
  for (const [id, own] of Object.entries(OWN)) { T.setTheme(id); T.setCharacters(v); assert.strictEqual(T.characters(), v, `${id}: ${v} applies`); assert.strictEqual(T.sceneKit(), 'crew', `${id}: ${v} draws the heads of its set in Flat (T390, T391), not ${own}`); }
}
T.setCharacters('theme'); T.setTheme('clean-office');
// a choice applies on top of a user pack too (FR-065)
T.registerUserThemes({ 'my-pixels': { id: 'my-pixels', name: 'My pixels', scene: 'pixel' } });
T.setCharacters('theme');
T.setTheme('my-pixels');
assert.strictEqual(T.current().id, 'my-pixels');
assert.strictEqual(T.sceneKit(), 'pixel', 'a user pack: its own kit by default');
T.setCharacters('cheeky');
assert.strictEqual(T.sceneKit(), 'crew', 'a user pack: Cheeky on top');
// the revision changes with the choice, so every cache key and scene signature does (FR-065)
{
  T.setCharacters('theme');
  const a = T.themeIdForCache();
  T.setCharacters('cheeky');
  const b = T.themeIdForCache();
  T.setCharacters('cheeky');
  assert.notStrictEqual(a, b, 'a new choice changes the cache key');
  assert.strictEqual(T.themeIdForCache(), b, 'the same choice again does not');
  T.setCharacters('prehistoric');
  assert.notStrictEqual(T.themeIdForCache(), b, 'Cheeky to Prehistoric (the same kit) still changes the cache key (FR-072)');
  const pre = T.themeIdForCache();
  T.setCharacters('pirate');
  assert.notStrictEqual(T.themeIdForCache(), pre, 'Prehistoric to Pirate (the same kit) changes the cache key (FR-074)');
  const pir = T.themeIdForCache();
  T.setCharacters('monster');
  assert.notStrictEqual(T.themeIdForCache(), pir, 'Pirate to Monster (the same kit) changes the cache key (FR-075)');
  const mon = T.themeIdForCache();
  T.setCharacters('royal');
  assert.notStrictEqual(T.themeIdForCache(), mon, 'Monster to Royal (the same kit) changes the cache key (FR-076)');
  const roy = T.themeIdForCache();
  T.setCharacters('rebels');
  assert.notStrictEqual(T.themeIdForCache(), roy, 'Royal to Animal Rebels (the same kit) changes the cache key (FR-077)');
}
// the old id in the window (FR-067): Clean Office with Cheeky when the choice is the default; another choice in force is kept
T.setCharacters('theme');
T.setTheme('retro');
assert.strictEqual(T.setTheme(LEGACY_CREW_THEME), 'clean-office', 'the old id applies Clean Office');
assert.strictEqual(T.characters(), 'cheeky', 'with Characters = Cheeky');
assert.strictEqual(T.sceneKit(), 'crew');
T.setCharacters('minimalist');
T.setTheme(LEGACY_CREW_THEME);
assert.strictEqual(T.characters(), 'minimalist', 'a choice in force is not overwritten by the old id');
T.setCharacters('theme');
T.setTheme('nope');
assert.strictEqual(T.current().id, 'clean-office', 'any other unknown theme still falls back to Clean Office');
assert.strictEqual(T.characters(), 'theme', 'and leaves the characters alone');

// --- the pure migration (FR-067) ---
assert.deepStrictEqual(migrateLegacyTheme({ theme: 'cheeky-crew' }), { settings: { characters: 'cheeky' }, changed: true });
assert.deepStrictEqual(migrateLegacyTheme({ theme: 'cheeky-crew', characters: 'minimalist' }), { settings: { characters: 'minimalist' }, changed: true }, 'a stored choice is kept');
assert.deepStrictEqual(migrateLegacyTheme({ theme: 'retro', characters: 'cheeky' }), { settings: { theme: 'retro', characters: 'cheeky' }, changed: false });
assert.deepStrictEqual(migrateLegacyTheme({}), { settings: {}, changed: false });
// the settings file reader drops values off the list (FR-064)
assert.deepStrictEqual(parseSettings('{"characters":"cheeky"}'), { characters: 'cheeky' });
assert.deepStrictEqual(parseSettings('{"characters":"minimalist"}'), { characters: 'minimalist' });
assert.deepStrictEqual(parseSettings('{"characters":"prehistoric"}'), { characters: 'prehistoric' }, 'FR-072');
assert.deepStrictEqual(parseSettings('{"characters":"pirate"}'), { characters: 'pirate' }, 'FR-074');
assert.deepStrictEqual(parseSettings('{"characters":"monster"}'), { characters: 'monster' }, 'FR-075');
assert.deepStrictEqual(parseSettings('{"characters":"royal"}'), { characters: 'royal' }, 'FR-076');
assert.deepStrictEqual(parseSettings('{"characters":"rebels"}'), { characters: 'rebels' }, 'FR-077');
assert.deepStrictEqual(parseSettings('{"characters":"mine"}'), { characters: 'mine' }, 'spec 096 FR-040');
assert.deepStrictEqual(migrateLegacyTheme({ theme: 'cheeky-crew', characters: 'mine' }), { settings: { characters: 'mine' }, changed: true }, 'a stored My characters is kept by the migration');
// spec 096 FR-033: pins in the file; anything else is dropped (there is no characterMotion setting: the global Motion decides, spec 096 Changes 2026-11-05)
assert.deepStrictEqual(parseSettings('{"characterPins":{"/a":"my-0123456789ab"}}'), { characterPins: { '/a': 'my-0123456789ab' } });
assert.deepStrictEqual(parseSettings('{"characterPins":{"rel":"my-0123456789ab","/a":"../x","/b":7},"characterMotion":false}'), {}, 'bad pins and a stray characterMotion are not kept');
for (const bad of ['[]', '"x"', '7', 'null']) assert.deepStrictEqual(parseSettings(`{"characterPins":${bad}}`), {}, 'dropped: ' + bad);
assert.deepStrictEqual(migrateLegacyTheme({ theme: 'cheeky-crew', characters: 'prehistoric' }), { settings: { characters: 'prehistoric' }, changed: true }, 'a stored Prehistoric is kept by the migration');
for (const bad of ['"theme"', '"crew"', '"CHEEKY"', '42', '{}', '["cheeky"]', 'null']) assert.deepStrictEqual(parseSettings(`{"characters":${bad}}`), {}, 'dropped: ' + bad);

// --- spec 102 Changes 2026-11-14 (T347): the Retro Pixel theme is kept; no migration code exists ---
assert.strictEqual((charactersModule as Record<string, unknown>).migrateRetroTheme, undefined, 'T347: no Retro theme migration is exported');
assert.strictEqual((charactersModule as Record<string, unknown>).RETRO_MIGRATION_OPEN, undefined, 'T347: and no second flag');
// eslint-disable-next-line @typescript-eslint/no-require-imports
const CREW = require(path.join(ROOT, 'src', 'renderer', 'crew.js'));
// spec 102 FR-266, FR-320 (T290): the value the migration writes is the value the lists keep and the arcade and the Photo office draw as the Retro pixel set (the SET is `retro`)
assert.strictEqual(PIXEL_CHARACTERS, 'pixel'); assert.strictEqual(T.PIXEL_CHARACTERS, PIXEL_CHARACTERS, 'theme.js has the same PIXEL_CHARACTERS'); assert.strictEqual(CREW.PIXEL_CHARACTERS, PIXEL_CHARACTERS, 'crew.js has the same PIXEL_CHARACTERS');
{
  // an old-theme user who also picked Retro pixel people (stored `pixel`, set `retro`) reads it back, in Flat and the worlds
  const loaded = parseSettings(JSON.stringify({ theme: 'retro', characters: PIXEL_CHARACTERS })).characters, OPEN = { cave: false, retro: true };
  assert.strictEqual(loaded, PIXEL_CHARACTERS, 'T290: a stored pixel reads back (not dropped)');
  assert.strictEqual(parseCharacters(loaded), PIXEL_CHARACTERS, 'T290: it passes parseCharacters');
  assert.strictEqual(T.parseCharacters(loaded), PIXEL_CHARACTERS, 'T290: and the renderer list');
  for (const world of ['photo', 'retro']) assert.strictEqual(CREW.peopleFor(world, loaded, OPEN).set, 'retro', `T290: pixel draws the Retro pixel set (the set is retro) in ${world}`);
  assert.strictEqual(CREW.peopleFor('photo', loaded, OPEN).setName, 'Retro pixel', 'T290: the set keeps its name');
  assert.strictEqual(CREW.peopleFor('photo', loaded, { cave: false, retro: false }).set, 'retro', 'T230: no flag closes it since the flip: the Retro pixel set draws whatever the flags');
  T.setTheme('clean-office'); T.setCharacters(loaded as string);
  assert.strictEqual(T.characters(), PIXEL_CHARACTERS, 'T290: Flat keeps the value'); assert.strictEqual(T.sceneKit(), 'crew', 'T390: and Flat draws the Retro pixel heads (the crew kit), not the theme\'s own figures');
  assert.strictEqual(kitFor('office', PIXEL_CHARACTERS), 'crew', 'T390: the shared rule agrees'); assert.strictEqual(T.kitFor('pixel', PIXEL_CHARACTERS), 'crew', 'T390: on any theme kit');
  T.setCharacters('office'); assert.strictEqual(T.sceneKit(), 'crew', 'T391: Office people draw the heads of their set in Flat'); assert.strictEqual(kitFor('office', 'office'), 'crew', 'T391: the shared rule agrees'); assert.strictEqual(T.kitFor('pixel', 'office'), 'crew', 'T391: on any theme kit');
  assert.deepStrictEqual(T.FLAT_HEAD_SETS, ['office', 'pixel'], 'T391: both set values have Flat heads'); T.setCharacters(PIXEL_CHARACTERS);
  /* T390 mutants, run on the real sources: the Retro pixel heads skipped in Flat (the theme's own figures drawn) and the Flat line left in place must each fail the assertions above and below */
  {
    const themeSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'theme.js'), 'utf8'), screensSrc = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'screens.js'), 'utf8').replace(/\r\n/g, '\n');
    const skip = themeSrc.replace('(!SET_CHOICES.includes(c)||FLAT_HEAD_SETS.includes(c))', '!SET_CHOICES.includes(c)');
    assert.notStrictEqual(skip, themeSrc, 'T390 mutant: the kitFor line is where the test expects it');
    const kitOf = (src: string): string => { const m = { exports: {} as Record<string, unknown> }; new Function('module', 'exports', 'self', src)(m, m.exports, undefined); return (m.exports.kitFor as (a: string, b: string) => string)('office', PIXEL_CHARACTERS); };
    assert.strictEqual(kitOf(themeSrc), 'crew', 'T390: theme.js as built draws the heads in Flat');
    /* T391 mutant: Office people dropped from FLAT_HEAD_SETS draw the theme's own figures (SC-017: a stored value without heads draws as before) */
    const dropOffice = themeSrc.replace("const FLAT_HEAD_SETS=['office',PIXEL_CHARACTERS];", 'const FLAT_HEAD_SETS=[PIXEL_CHARACTERS];');
    assert.notStrictEqual(dropOffice, themeSrc, 'T391 mutant: the FLAT_HEAD_SETS line is where the test expects it');
    const kitOfOffice = (src: string): string => { const m = { exports: {} as Record<string, unknown> }; new Function('module', 'exports', 'self', src)(m, m.exports, undefined); return (m.exports.kitFor as (a: string, b: string) => string)('office', 'office'); };
    assert.strictEqual(kitOfOffice(themeSrc), 'crew', 'T391: theme.js as built draws the Office heads in Flat');
    assert.notStrictEqual(kitOfOffice(dropOffice), 'crew', 'T391 mutant: Office people dropped from the Flat sets draw the theme\'s own figures, which the assertion above rejects');
    assert.notStrictEqual(kitOf(skip), 'crew', 'T390 mutant: skipping the Retro pixel heads in Flat draws the theme\'s own figures, which the assertion above rejects');
    const LINE = 'Flat draws the theme\u2019s own figures until Retro pixel has its flat heads.';
    assert.ok(!screensSrc.includes(LINE) && !/until Retro pixel has its flat heads/.test(screensSrc), 'T390: the Flat line is gone from Settings (charNote)');
    const left = screensSrc.replace("const charNote=()=>{const C=window.DurbarCrew,c=window.THEME.characters();", "const charNote=()=>{const C=window.DurbarCrew,c=window.THEME.characters();if(c===window.THEME.PIXEL_CHARACTERS)return '" + LINE + "';");
    assert.notStrictEqual(left, screensSrc, 'T390 mutant: charNote is where the test expects it');
    assert.ok(left.includes(LINE), 'T390 mutant: the note left in place is caught by the assertion that the line is gone');
  }
  T.setCharacters('theme');
}

async function main(): Promise<void> {
  // --- the store and the IPC handlers, with a stand-in electron ---
  const electronPath = require.resolve('electron');
  const handlers = new Map<string, (e: unknown, ...a: unknown[]) => unknown>();
  const fake = { ipcMain: { handle: (ch: string, fn: (e: unknown, ...a: unknown[]) => unknown) => handlers.set(ch, fn), on: () => undefined }, app: { getVersion: () => '0.0.0-test' } };
  const savedElectron = require.cache[electronPath];
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-chars-'));
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { SettingsStore } = require('../src/main/settings') as typeof import('../src/main/settings');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { register } = require('../src/main/ipc/settings') as typeof import('../src/main/ipc/settings');
    const file = path.join(dir, 'durbar-settings.json');
    const read = (): Record<string, unknown> => JSON.parse(fs.readFileSync(file, 'utf8'));

    // migration on load, once (FR-067)
    fs.writeFileSync(file, JSON.stringify({ version: 1, theme: 'cheeky-crew', seriousMode: true }));
    const s1 = new SettingsStore(file);
    const got = s1.load();
    assert.strictEqual(got.theme, undefined, 'the old theme is gone: Clean Office');
    assert.strictEqual(got.characters, 'cheeky', 'Characters = Cheeky');
    assert.strictEqual(got.seriousMode, true, 'the other settings are untouched');
    const onDisk = read();
    assert.ok(!('theme' in onDisk) && onDisk.characters === 'cheeky', 'written to the file at once: ' + JSON.stringify(onDisk));
    const before = fs.readFileSync(file, 'utf8');
    fs.utimesSync(file, new Date(0), new Date(0));
    new SettingsStore(file).load();
    assert.strictEqual(fs.statSync(file).mtimeMs, 0, 'the next load writes nothing (the migration ran once)');
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before);
    // a later choice is never overwritten by the migration
    assert.deepStrictEqual(s1.setCharacters('theme'), { ok: true, characters: 'theme' });
    assert.strictEqual(new SettingsStore(file).load().characters, undefined, "the theme's own is the default and not written");
    assert.strictEqual(new SettingsStore(file).characters, 'theme');
    // an old file with a stored choice keeps it
    fs.writeFileSync(file, JSON.stringify({ version: 1, theme: 'cheeky-crew', characters: 'minimalist' }));
    assert.strictEqual(new SettingsStore(file).load().characters, 'minimalist', 'a stored choice is kept');
    // spec 102 Changes 2026-11-14 (T347): an old Retro Pixel theme user keeps the theme and Characters; nothing is written, no marker
    {
      const rfile = path.join(dir, 'retro-settings.json');
      for (const odd of [JSON.stringify({ version: 1, theme: 'retro', seriousMode: true }), JSON.stringify({ version: 1, theme: 'retro', characters: 'rebels', future: { keep: 1 } }), JSON.stringify({ version: 1, theme: 'retro', characters: PIXEL_CHARACTERS })]) {
        fs.writeFileSync(rfile, odd, { mode: 0o644 });
        fs.chmodSync(rfile, 0o644);
        fs.utimesSync(rfile, new Date(0), new Date(0));
        const bytes = fs.readFileSync(rfile);
        const ino = fs.statSync(rfile).ino;
        const want = JSON.parse(odd);
        const st0 = new SettingsStore(rfile);
        const loaded = st0.load() as Record<string, unknown>;
        assert.strictEqual(loaded.theme, 'retro', 'T347: the stored theme stays');
        assert.strictEqual(loaded.characters, want.characters, 'T347: Characters is unchanged: ' + String(want.characters));
        assert.ok(!('retroMovePending' in loaded) && !('retroMovePending' in st0), 'T347: no marker, no marker API');
        const st = fs.statSync(rfile);
        assert.strictEqual(st.mtimeMs, 0, 'T347: the file is not written (mtime)');
        assert.ok(fs.readFileSync(rfile).equals(bytes), 'T347: the file bytes are the same');
        assert.strictEqual(st.ino, ino, 'T347: the file is not replaced (inode)');
        assert.deepStrictEqual(fs.readdirSync(path.dirname(rfile)).filter((n) => n.startsWith('retro-settings.json.')), [], 'T347: no temp file');
        // a hand-written marker is not kept or acted on
        assert.deepStrictEqual(parseSettings('{"retroMovePending":true}'), {}, 'T347: a retroMovePending in a file is dropped');
      }
    }
    // unknown values fall back safely
    fs.writeFileSync(file, JSON.stringify({ version: 1, theme: 'gone-theme', characters: 'pirates' }));
    const s2 = new SettingsStore(file);
    assert.deepStrictEqual(s2.load(), { theme: 'gone-theme' }, 'an unknown characters value is dropped (the renderer handles the unknown theme)');
    assert.strictEqual(s2.characters, 'theme');
    fs.writeFileSync(file, '{not json');
    assert.deepStrictEqual(new SettingsStore(file).load(), {}, 'a corrupt file is no settings');

    // spec 035 FR-018: a removed built-in theme (Corporate, the courts) becomes Clean Office once, written at once; Characters and the rest are untouched
    for (const gone of ['corporate', 'durbar-indian', 'durbar-european', 'durbar-japanese']) {
      fs.writeFileSync(file, JSON.stringify({ version: 1, theme: gone, characters: 'prehistoric', seriousMode: true }));
      const sr = new SettingsStore(file);
      const gr = sr.load();
      assert.deepStrictEqual({ theme: gr.theme, characters: gr.characters, seriousMode: gr.seriousMode }, { theme: undefined, characters: 'prehistoric', seriousMode: true }, gone + ': Clean Office, Characters and the rest kept');
      assert.ok(!('theme' in read()) && read().characters === 'prehistoric', gone + ': written to the file at once');
      fs.utimesSync(file, new Date(0), new Date(0));
      new SettingsStore(file).load();
      assert.strictEqual(fs.statSync(file).mtimeMs, 0, gone + ': the next load writes nothing (once)');
      assert.deepStrictEqual(sr.setTheme(gone), { ok: true, theme: 'clean-office' }, gone + ': never stored again');
      assert.ok(!('theme' in read()), gone + ': not in the file after setTheme');
    }
    fs.writeFileSync(file, JSON.stringify({ version: 1, theme: 'retro' }));
    assert.strictEqual(new SettingsStore(file).load().theme, 'retro', 'Retro Pixel stays (FR-019)');
    // review of #948: an unknown id and an already migrated file are left alone and nothing is written; setTheme of a removed id on a file with no theme stores nothing
    for (const body of [{ version: 1, theme: 'not-a-theme', characters: 'cheeky' }, { version: 1, characters: 'cheeky' }]) {
      fs.writeFileSync(file, JSON.stringify(body));
      fs.utimesSync(file, new Date(0), new Date(0));
      const sk = new SettingsStore(file);
      assert.strictEqual(sk.load().theme, body.theme, 'an unknown or absent theme is kept as it is');
      assert.strictEqual(fs.statSync(file).mtimeMs, 0, 'nothing is written for it');
      assert.deepStrictEqual(sk.setTheme('corporate'), { ok: true, theme: 'clean-office' });
      assert.ok(!('theme' in read()) && read().characters === 'cheeky', 'a removed id is never stored and Characters stays');
    }

    // round trip through the handlers
    fs.rmSync(file);
    const store = new SettingsStore(file);
    store.load();
    let runTheme: string | undefined = 'cheeky-crew'; // DURBAR_THEME for this run: the window maps it, main never stores it
    register({ getSettingsStore: () => store, getRunTheme: () => runTheme, clearRunTheme: () => { runTheme = undefined; } });
    assert.ok(handlers.has('settings:setCharacters') && handlers.has('settings:get'), 'the channels are registered');
    const indexUrl = pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href; // ipcguard's own index, as compiled next to it
    const frame = { url: indexUrl };
    const win = { senderFrame: frame, sender: { mainFrame: frame } };
    const call = async (ch: string, ...a: unknown[]): Promise<Record<string, unknown>> => (await handlers.get(ch)!(win, ...a)) as Record<string, unknown>;
    assert.strictEqual((await call('settings:get')).characters, 'theme', 'the default');
    assert.deepStrictEqual(await call('settings:setCharacters', 'cheeky'), { ok: true, characters: 'cheeky' });
    assert.strictEqual((await call('settings:get')).characters, 'cheeky');
    assert.strictEqual(new SettingsStore(file).load().characters, 'cheeky', 'survives a restart');
    for (const junk of ['crew', 'Cheeky', '', null, undefined, 1, {}, ['cheeky'], 'theme ']) {
      assert.deepStrictEqual(await call('settings:setCharacters', junk), { ok: false, characters: 'cheeky' }, 'refused: ' + JSON.stringify(junk));
    }
    assert.strictEqual(new SettingsStore(file).load().characters, 'cheeky', 'a refused value changes nothing on disk');
    assert.deepStrictEqual(await call('settings:setCharacters', 'prehistoric'), { ok: true, characters: 'prehistoric' }, 'FR-072');
    for (const v of ['office', 'pixel']) assert.deepStrictEqual(await call('settings:setCharacters', v), { ok: true, characters: v }, `spec 102 FR-320, FR-321, FR-322: main stores ${v} whatever the retro flag (it knows no flags)`);
    assert.deepStrictEqual(await call('settings:setCharacters', 'prehistoric'), { ok: true, characters: 'prehistoric' }, 'and the next pick replaces it');
    assert.strictEqual(new SettingsStore(file).load().characters, 'prehistoric', 'Prehistoric survives a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'pirate'), { ok: true, characters: 'pirate' }, 'FR-074');
    assert.strictEqual(new SettingsStore(file).load().characters, 'pirate', 'Pirate survives a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'monster'), { ok: true, characters: 'monster' }, 'FR-075');
    assert.strictEqual(new SettingsStore(file).load().characters, 'monster', 'Monster survives a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'royal'), { ok: true, characters: 'royal' }, 'FR-076');
    assert.strictEqual(new SettingsStore(file).load().characters, 'royal', 'Royal survives a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'rebels'), { ok: true, characters: 'rebels' }, 'FR-077');
    assert.strictEqual(new SettingsStore(file).load().characters, 'rebels', 'Animal Rebels survives a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'mine'), { ok: true, characters: 'mine' }, 'spec 096 FR-040');
    assert.strictEqual(new SettingsStore(file).load().characters, 'mine', 'My characters survive a restart');
    assert.deepStrictEqual(await call('settings:setCharacters', 'minimalist'), { ok: true, characters: 'minimalist' });
    assert.deepStrictEqual(await call('settings:setCharacters', 'theme'), { ok: true, characters: 'theme' });
    assert.ok(!('characters' in read()), "the theme's own is not written");
    // the old id through settings:setTheme: the same rule, never stored (FR-067)
    assert.strictEqual((await call('settings:get')).theme, 'cheeky-crew', 'the run theme is reported as given (the window maps it)');
    assert.deepStrictEqual(await call('settings:setTheme', 'cheeky-crew'), { ok: true, theme: 'clean-office', characters: 'cheeky' });
    assert.ok(!('theme' in read()) && read().characters === 'cheeky', 'the old id is not stored: ' + JSON.stringify(read()));
    await call('settings:setCharacters', 'minimalist');
    assert.deepStrictEqual(await call('settings:setTheme', 'cheeky-crew'), { ok: true, theme: 'clean-office', characters: 'minimalist' }, 'a choice in force is kept');
    assert.deepStrictEqual(await call('settings:setTheme', 'retro'), { ok: true, theme: 'retro' });
    assert.strictEqual(new SettingsStore(file).load().characters, 'minimalist', 'a theme change keeps the characters');
    // an unwritable profile: refused, the value in force kept
    const ro = new SettingsStore(path.join(file, 'nope', 'x.json'));
    assert.deepStrictEqual(ro.setCharacters('cheeky'), { ok: false, characters: 'theme' }, 'a failed write is refused, not silently lost');
  } finally {
    if (savedElectron) require.cache[electronPath] = savedElectron;
    else delete require.cache[electronPath];
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log('test-characters: ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
