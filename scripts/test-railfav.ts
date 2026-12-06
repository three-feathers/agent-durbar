/**
 * The rail's favourites and manual order (spec 005 FR-178..FR-189, FR-505, issue #880): the pure rules of `src/renderer/railorder.js`
 * (`arrange`, `stampOrder`, `toggleFav`, `moveIn`, `moveSaid`, `applyMove`, `loadPlace`, `placeJSON`, `prunePlace`) and the page's wiring, read from `app.js`.
 * Favourites first and view-independent; manual order only with the setting; a new session last; an ended or stale id dropped; caps; hostile ids.
 * `npm run test:railfav`. Pure module; runs on any OS; no Electron, no credits.
 */
import assert from 'assert';
import path from 'path';
import fs from 'fs';

process.exitCode = 1;
const ROOT = path.join(__dirname, '..', '..');
type Item = { id: string; room: string; rank?: number; needs?: boolean; since?: number; prio?: number; i?: number };
type Place = { favs: string[]; order: string[] };
type Move = { ids: string[]; pos: number; n: number; moved: boolean; edge: string };
const R = require(path.join(ROOT, 'src', 'renderer', 'railorder.js')) as {
  PLACE_KEY: string; MANUAL_KEY: string; MAX_PLACE: number; MAX_ID: number;
  loadPlace(raw: unknown): Place; placeJSON(p: unknown, ids: unknown, listed?: boolean): string | null; prunePlace(p: Place, ids: string[]): Place;
  toggleFav(favs: unknown, id: unknown): string[]; stampOrder(order: unknown, ids: unknown): string[];
  arrange(items: Item[], sort?: unknown, o?: { favs?: unknown; order?: unknown; manual?: boolean }): { favs: { ids: string[]; needN: number }; groups: { room: string; ids: string[]; needN: number }[] };
  moveIn(ids: string[], id: string, dir: number): Move; moveSaid(name: string, r: Move): string;
  applyMove(p: Place, kind: string, shown: string[], id: string, dir: number): { place: Place; res: Move };
};
const it = (id: string, room: string, rank: number, i: number, o: Partial<Item> = {}): Item => ({ id, room, rank, needs: false, prio: 2, i, ...o });
const base = (): Item[] => [it('a1', 'A', 0, 0), it('a2', 'A', 0, 1), it('a3', 'A', 0, 2), it('b1', 'B', 1, 3), it('b2', 'B', 1, 4)];

assert.strictEqual(R.PLACE_KEY, 'durbar.railPlace');
assert.strictEqual(R.MANUAL_KEY, 'durbar.railManual');

// FAV: favourites are their own group first, in starring order, not repeated in their folder; stale favs are ignored
{
  const r = R.arrange(base(), 'needs', { favs: ['b2', 'a1', 'gone'] });
  assert.deepStrictEqual(r.favs.ids, ['b2', 'a1'], 'FAV: the favourites in starring order, a stale id absent');
  assert.deepStrictEqual(r.groups.map((g) => g.ids), [['a2', 'a3'], ['b1']], 'FAV: favourites are not listed again in their folder');
  const all = R.arrange([it('a1', 'A', 0, 0), it('a2', 'A', 0, 1)], 'needs', { favs: ['a1', 'a2'] });
  assert.deepStrictEqual(all.groups, [], 'FAV: a folder of favourites only is not a group');
  assert.strictEqual(R.arrange(base(), 'needs', {}).favs.ids.length, 0, 'FAV: no favourites, no group');
  const n = R.arrange([it('a1', 'A', 0, 0, { needs: true, since: 5 }), it('a2', 'A', 0, 1)], 'needs', { favs: ['a1'] });
  assert.strictEqual(n.favs.needN, 1, 'FAV: the group counts who needs you');
  assert.strictEqual(n.groups[0].needN, 0, 'FAV: the folder no longer counts a favourite');
}
// MANUAL: the saved order only with the setting
{
  const order = ['a3', 'a1', 'a2', 'b2', 'b1'];
  assert.deepStrictEqual(R.arrange(base(), 'needs', { order, manual: false }).groups.map((g) => g.ids), [['a1', 'a2', 'a3'], ['b1', 'b2']], 'MANUAL off: status order, the saved order is ignored');
  assert.deepStrictEqual(R.arrange(base(), 'needs', { order, manual: true }).groups.map((g) => g.ids), [['a3', 'a1', 'a2'], ['b2', 'b1']], 'MANUAL on: the saved order inside each folder');
  // folders keep FR-194's order: a folder whose session needs you leads even with a manual order
  const n = [it('a1', 'A', 0, 0), it('b1', 'B', 1, 1, { needs: true, since: 1 })];
  assert.deepStrictEqual(R.arrange(n, 'needs', { order: ['a1', 'b1'], manual: true }).groups.map((g) => g.room), ['B', 'A'], 'MANUAL: folders stay in FR-194 order');
  // a session that starts waiting keeps its place (it is already in the order), and is not moved by status
  const w = base(); w[2] = it('a3', 'A', 0, 2, { needs: true, since: 9 });
  assert.deepStrictEqual(R.arrange(w, 'needs', { order: ['a1', 'a2', 'a3', 'b1', 'b2'], manual: true }).groups[0].ids, ['a1', 'a2', 'a3'], 'MANUAL on: a row that starts waiting keeps its place');
  assert.deepStrictEqual(R.arrange(w, 'needs', { order: ['a1', 'a2', 'a3', 'b1', 'b2'], manual: false }).groups[0].ids, ['a3', 'a1', 'a2'], 'MANUAL off: status order applies even with a saved order');
  // a new id (not in the order) goes last in its folder; the order lists no stale id
  assert.deepStrictEqual(R.arrange(base(), 'needs', { order: ['a3', 'a2'], manual: true }).groups[0].ids, ['a3', 'a2', 'a1'], 'MANUAL: ids the order does not know go last, in group order');
  assert.deepStrictEqual(R.stampOrder(['a3', 'a1'], ['a1', 'a2', 'a3', 'a4']), ['a3', 'a1', 'a2', 'a4'], 'stampOrder appends only the unknown');
  assert.deepStrictEqual(R.prunePlace({ favs: ['a1', 'x'], order: ['x', 'a2', 'y'] }, ['a1', 'a2']), { favs: ['a1'], order: ['a2'] }, 'an ended session leaves the favourites and the order');
}
// unstarring (FR-185, Ruben's review of #2275): a favourite keeps its saved place; one never recorded goes to the end of its folder
{
  const inOrder = R.arrange(base(), 'needs', { favs: [], manual: true, order: ['a1', 'a2', 'a3'] }).groups[0].ids;
  assert.deepStrictEqual(inOrder, ['a1', 'a2', 'a3'], 'unstar: a session recorded in the order returns to its saved place');
  const afterStar = R.arrange(base(), 'needs', { favs: ['a2'], manual: true, order: ['a1', 'a2', 'a3'] }).groups[0].ids;
  assert.deepStrictEqual(afterStar, ['a1', 'a3'], 'unstar: while starred it is out of its folder');
  const neverSaved = R.arrange(base(), 'needs', { favs: [], manual: true, order: ['a1', 'a3'] }).groups[0].ids;
  assert.deepStrictEqual(neverSaved, ['a1', 'a3', 'a2'], 'unstar: a session never recorded in the order goes to the end of its folder');
}
// star toggle
{
  assert.deepStrictEqual(R.toggleFav(['a'], 'b'), ['a', 'b'], 'starring appends');
  assert.deepStrictEqual(R.toggleFav(['a', 'b'], 'a'), ['b'], 'unstarring removes');
  assert.deepStrictEqual(R.toggleFav(['a'], ''), ['a'], 'an empty id is not starred');
  assert.deepStrictEqual(R.toggleFav('x', 'b'), ['b'], 'a non-list starts empty');
  const full = Array.from({ length: R.MAX_PLACE }, (_, i) => 'id' + i);
  assert.strictEqual(R.toggleFav(full, 'new').length, R.MAX_PLACE, 'the cap holds');
}
// moves
{
  const m = R.moveIn(['a', 'b', 'c'], 'b', -1);
  assert.deepStrictEqual([m.ids, m.pos, m.n, m.moved], [['b', 'a', 'c'], 1, 3, true], 'up');
  assert.strictEqual(R.moveSaid('C12', m), 'Moved C12 to position 1 of 3');
  assert.strictEqual(R.moveSaid('A', R.moveIn(['a', 'b'], 'a', -1)), 'A is already first');
  assert.strictEqual(R.moveSaid('B', R.moveIn(['a', 'b'], 'b', 1)), 'B is already last');
  assert.strictEqual(R.moveSaid('A', R.moveIn(['a'], 'a', 1)), 'A is the only session');
  assert.strictEqual(R.moveIn(['a', 'b'], 'zz', 1).moved, false, 'an unknown id moves nothing');
  const one = R.applyMove({ favs: [], order: ['a1', 'a2', 'b1', 'a3', 'b2'] }, 'folder', ['a1', 'a2', 'a3'], 'a3', -1);
  assert.deepStrictEqual(one.place.order, ['a1', 'a3', 'b1', 'a2', 'b2'], 'a folder move changes only that folder\'s slots');
  const f = R.applyMove({ favs: ['x', 'y', 'z'], order: [] }, 'fav', ['x', 'y', 'z'], 'z', -1);
  assert.deepStrictEqual(f.place.favs, ['x', 'z', 'y'], 'a favourite moves inside the favourites');
  assert.deepStrictEqual(R.applyMove({ favs: ['x'], order: [] }, 'fav', ['x'], 'x', 1).place.favs, ['x'], 'alone: nothing moves');
}
// persistence: tolerant load, caps, hostile ids
{
  const ok = JSON.stringify({ v: 1, favs: ['a', 'b'], order: ['c', 'a'] });
  assert.deepStrictEqual(R.loadPlace(ok), { favs: ['a', 'b'], order: ['c', 'a'] }, 'a good value loads');
  const empty = { favs: [], order: [] };
  for (const bad of [null, undefined, 3, '', '{', '[]', '{"v":2,"favs":["a"]}', '{"favs":["a"]}', JSON.stringify({ v: 1, favs: 'a', order: {} }), JSON.stringify({ v: 1, favs: [1] })])
    assert.deepStrictEqual(R.loadPlace(bad), empty, 'a bad value loads as empty: ' + String(bad));
  assert.deepStrictEqual(R.loadPlace(JSON.stringify({ v: 1, favs: ['a', 'a', 'b'], order: [] })).favs, ['a', 'b'], 'duplicates are dropped');
  assert.deepStrictEqual(R.loadPlace(JSON.stringify({ v: 1, favs: Array.from({ length: R.MAX_PLACE + 1 }, (_, i) => 'i' + i), order: ['k'] })), { favs: [], order: ['k'] }, 'an oversized list loads as empty');
  assert.deepStrictEqual(R.loadPlace(JSON.stringify({ v: 1, favs: ['x'.repeat(R.MAX_ID + 1)], order: [] })), empty, 'an over-long id loads as empty');
  assert.deepStrictEqual(R.loadPlace({ v: 1, favs: ['a'], order: [] }), { favs: ['a'], order: [] }, 'an object (not text) loads too');
  const hostile = ['__proto__', 'constructor', 'toString', 'hasOwnProperty'];
  const h = R.loadPlace(JSON.stringify({ v: 1, favs: hostile, order: hostile }));
  assert.deepStrictEqual(h.favs, hostile, 'hostile ids are plain ids');
  const items = hostile.map((id, i) => it(id, 'A', 0, i));
  const r = R.arrange(items, 'needs', { favs: ['__proto__'], order: ['constructor', 'toString', 'hasOwnProperty'], manual: true });
  assert.deepStrictEqual(r.favs.ids, ['__proto__']);
  assert.deepStrictEqual(r.groups[0].ids, ['constructor', 'toString', 'hasOwnProperty'], 'hostile ids order like any other');
  assert.strictEqual(({} as Record<string, unknown>).polluted, undefined, 'nothing was polluted');
  assert.strictEqual(R.placeJSON({ favs: [], order: [] }, ['a'], true), null, 'empty state removes the key');
  assert.strictEqual(R.placeJSON(null, ['a'], true), null);
  assert.deepStrictEqual(JSON.parse(R.placeJSON({ favs: ['a', 'gone'], order: ['gone', 'b'] }, ['a', 'b'], true) as string), { v: 1, favs: ['a'], order: ['b'] }, 'stale ids are not stored once the list is loaded');
  assert.deepStrictEqual(JSON.parse(R.placeJSON({ favs: ['a', 'gone'], order: [] }, [], false) as string).favs, ['a', 'gone'], 'before the list loads every saved id is kept');
  assert.ok(String(R.placeJSON({ favs: Array.from({ length: 900 }, (_, i) => 'i' + i), order: [] }, [], false)).length < 8000, 'the stored value is capped');
  assert.doesNotThrow(() => R.arrange(null as unknown as Item[], 'bad', { favs: 5, order: 'x', manual: true }), 'arrange never throws');
}
// the page's wiring, read from app.js
{
  const src = fs.readFileSync(path.join(ROOT, 'src', 'renderer', 'app.js'), 'utf8').replace(/\r\n/g, '\n');
  assert.ok(/\{favs:place\.favs,order:place\.order,manual\}\)/.test(src), 'railGroups passes the setting to arrange');
  assert.ok(/function savePlace\(\)\{[\s\S]*?railRemember\(\)[\s\S]*?\r?\n\}/.test(src), 'the place is saved only when railRemember() allows it');
  assert.ok(/RAIL\.placeJSON\(railPlace\(\),agents\.filter\(x=>!x\.parent\)\.map\(x=>x\.id\),agentsListed\)/.test(src), 'saved ids are pruned only once the list has loaded (agentsListed)');
  assert.ok(/getModifierState\('AltGraph'\)/.test(src) && /!e\.ctrlKey&&!e\.metaKey&&!e\.shiftKey/.test(src), 'Alt+Up/Down ignores Ctrl, Cmd, Shift and AltGr');
  assert.ok(src.includes('aria-label="Favourite: ${esc(x.name)}"') && src.includes('aria-pressed="${!!fav}"'), 'the star is a button with the name "Favourite: <name>" and aria-pressed');
}
process.exitCode = 0;
console.log('railfav tests passed');
