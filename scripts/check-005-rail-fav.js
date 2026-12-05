/*
 * Spec 005 FR-178..FR-189, FR-505 (issue #880, T099..T112, T678): favourites and the manual order in the rail's List. Simulator only (no AI credits, no
 * agent app). Needs the window's focus (the keyboard steps).
 *
 *   npm run check:ui -- --only check-005-rail-fav
 *   RAILFAV_MUTANT=<name> node scripts/ui-suite.js --only check-005-rail-fav   a patched copy of dist/renderer; the run must die at that mutant's own label
 *     (the driver FAILS, as a mutant must, and prints "RAILFAV_MUTANT <name>: died at <label> (expected ...)"; a patch that changes nothing, a death at another label, or a pass prints a different line). Names: see MUTANTS below.
 *
 * At 1440x900 and 1280x800, 15 agents (frozen clock), a chat open, railstore=1 (the simulator saves rail state only with it):
 *   - every row has its star: a real button beside the row (not inside it), aria-pressed, name "Favourite: <name>", rows keep 30 and 52 px;
 *   - a click stars: a "Favourites" group is the first group, the starred rows in starring order, not repeated in their folder; the same by keyboard
 *     (Enter on the star) and by the row menu (Shift+F10); unstarring puts the row back; each is announced ("<name> is now a favourite");
 *   - the setting "Keep my own order inside folders" (Settings > Display) is off by default; off, Alt+Down moves nothing and says nothing;
 *   - 15 agents with 4 favourites: no overlap, no sideways scroll, text at least 10.5px, the favourites are the first four rows;
 *   - on: Alt+Down / Alt+Up move the row one place inside its folder and inside Favourites, the focus stays on it, the announcement says
 *     "Moved <name> to position N of M" / "<name> is already first" / "<name> is already last" / "<name> is the only session"; with Ctrl, Shift or
 *     Ctrl+Alt (AltGr) nothing moves; a row that starts waiting keeps its place, its colour and word; with the setting off it leads its folder again;
 *   - the order, the favourites and the setting come back after a reload; a saved id of a session that is gone is dropped from the key; a session
 *     the saved order does not know goes last in its folder; without railstore nothing is stored and a stored value is not read.
 * Pictures (OUT or the temp folder): 005-rail-favourites-<w>x<h>.jpg.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const OUT = process.env.OUT || os.tmpdir();

process.exitCode = 1;
const SIZES = [[1440, 900], [1280, 800]];

/* mutants: [from, to] pairs applied to one file of a copy of dist/renderer; `label` is a part of the assert message the run must die at */
const MUTANTS = {
  nogroup: { file: 'railorder.js', p: [['group(list.filter(x=>!isFav.has(x.id)),sort)', 'group(list,sort)']], label: 'favourites are not listed again in their folder' },
  nopressed: { file: 'app.js', p: [['aria-pressed="${!!fav}"', 'aria-pressed="false"']], label: 'the star says it is pressed after a click' },
  manualoff: { file: 'railorder.js', p: [['if(o.manual){', 'if(true){']], label: 'setting off: a waiting row leads its folder again' },
  nostamp: { file: 'app.js', p: [['  if(manual){ /* every shown row has a saved place', '  if(false){ /* every shown row has a saved place']], label: 'setting on: a row that starts waiting keeps its place' },
  noctrl: { file: 'app.js', p: [['&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!(e.getModifierState', '&&e.altKey&&!e.metaKey&&!e.shiftKey&&!(e.getModifierState']], label: 'Ctrl+Alt+Down (AltGr) moves nothing' },
  noshift: { file: 'app.js', p: [['&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!e.shiftKey&&!(e.getModifierState', '&&e.altKey&&!e.ctrlKey&&!e.metaKey&&!(e.getModifierState']], label: 'Shift+Alt+Down moves nothing' },
  noannounce: { file: 'app.js', p: [['  announce(RAIL.moveSaid(x.name,r.res));', '']], label: 'Alt+Down announces the move' },
  norefocus: { file: 'app.js', p: [['  if(now){focusIn(now);SCROLL.reveal(now,{block:\'nearest\'});}', ''], ['  if(fk&&!box.contains(document.activeElement)){', '  if(false){']], label: 'the star keeps the focus' }, // the repaint's own focus restore (renderStrip) is what keeps focus on a moved row and on a star
  nostale: { file: 'app.js', p: [['  if(agentsListed||demoOn){ /* FR-185', '  if(false){ /* FR-185'], ['(all||keep.has(id))', 'true', 'railorder.js']], label: 'a saved id of a session that is gone is dropped from the key' },
  nosaveguard: { file: 'app.js', p: [['if(!RAIL_PLACE_DIRTY||demoOn||!railRemember())return;', 'if(!RAIL_PLACE_DIRTY||demoOn)return;']], label: 'not remembering: the favourites are not stored' },
  newfirst: { file: 'railorder.js', p: [['at.has(a)?at.get(a):Infinity', 'at.has(a)?at.get(a):-1']], label: 'a session the saved order does not know goes last' },
  noload: { file: 'railorder.js', p: [['return {favs:cleanIds(o.favs)||[],order:cleanIds(o.order)||[]};', 'return {favs:[],order:[]};']], label: 'after a reload the Favourites group is back' },
  defaulton: { file: 'app.js', p: [["localStorage.getItem(RAIL.MANUAL_KEY)==='1'", "localStorage.getItem(RAIL.MANUAL_KEY)!=='0'"]], label: 'the setting is off by default: Alt+Down moves nothing' },
};

module.exports = async (ctx) => {
  const MUT = String(process.env.RAILFAV_MUTANT || '');
  let INDEX;
  if (MUT) {
    const m = MUTANTS[MUT];
    assert.ok(m, `RAILFAV_MUTANT is one of ${Object.keys(MUTANTS).join(', ')}, not ${MUT}`);
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-railfav-mutant-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true });
    const f = path.join(copy, 'renderer', m.file);
    let src = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n'); // CRLF-safe: the anchors are LF text
    const files = new Map([[m.file, src]]);
    for (const [from, to, other] of m.p) {
      const name = other || m.file, g = path.join(copy, 'renderer', name);
      if (!files.has(name)) files.set(name, fs.readFileSync(g, 'utf8').replace(/\r\n/g, '\n'));
      const t = files.get(name);
      assert.strictEqual(t.split(from).length - 1, 1, `the ${MUT} mutant finds its text in ${name} once (a no-op mutant would pass)`);
      files.set(name, t.replace(from, () => to));
    }
    for (const [name, t] of files) fs.writeFileSync(path.join(copy, 'renderer', name), t);
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  try {
    await body(ctx, INDEX);
  } catch (e) {
    if (MUT && e && e.name === 'AssertionError' && String(e.message).includes(MUTANTS[MUT].label)) {
      console.log(`RAILFAV_MUTANT ${MUT}: died at "${MUTANTS[MUT].label}" (expected: the driver fails, as a mutant must)`);
      throw e;
    }
    if (MUT) console.log(`RAILFAV_MUTANT ${MUT}: wanted a death at "${MUTANTS[MUT].label}", got: ${String(e && e.message).slice(0, 300)}`);
    throw e;
  }
  if (MUT) { console.log(`RAILFAV_MUTANT ${MUT}: SURVIVED (the run passed)`); process.exitCode = 1; throw new Error(`mutant ${MUT} survived`); }
  console.log('check-005-rail-fav: all checks passed');
  process.exitCode = 0;
};

async function body(ctx, INDEX) {
  const H = helpers(ctx);
  const { js, until } = H;
  const ok = async (expr, what, ms) => { if (!(await until(expr, ms || 8000))) { console.log('[rail-fav] page errors:', JSON.stringify(await js(`window.__durbarErrLog||null`))); assert.ok(false, what); } };
  const emit = (id, e) => js(`window.__durbarSimEmit(Object.assign({timestamp:Date.now(),sessionId:${jsLiteral(id)}},${jsLiteral(e)}))`);
  const layout = () => js(`[...document.querySelectorAll('#stripList .rgrp')].map(g=>({fav:g.classList.contains('rgfav'),head:g.querySelector('.rg-n').textContent,rows:[...g.querySelectorAll('.sitem[data-sw]')].map(r=>r.dataset.sw),tall:g.querySelectorAll('.sitem.tall').length}))`);
  const folders = async () => (await layout()).filter((g) => !g.fav);
  const favIds = async () => ((await layout()).find((g) => g.fav) || { rows: [] }).rows;
  const nameOf = (id) => js(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(id)})+'"]').getAttribute('aria-label').slice('Favourite: '.length)`);
  const said = () => js(`document.getElementById('srAnnounce').textContent`);
  const focusRow = (id) => js(`document.querySelector('#stripList .sitem[data-sw="'+CSS.escape(${jsLiteral(id)})+'"]').focus()`);
  const active = () => js(`document.activeElement&&document.activeElement.dataset?(document.activeElement.dataset.sw||document.activeElement.dataset.star||''):''`);
  const stored = (k) => js(`localStorage.getItem(${jsLiteral(k)})`);
  const starClick = (id) => js(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(id)})+'"]').click()`);
  const pressed = (id) => js(`(document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(id)})+'"]')||{getAttribute:()=>'none'}).getAttribute('aria-pressed')`);
  const open = async (tag, query) => {
    await H.load({ w: tag[0], h: tag[1], query: Object.assign({ railstore: '1' }, query || {}), focus: true, ...(INDEX ? { index: INDEX } : {}) });
    await H.needFocus(`${tag[0]}x${tag[1]}`);
    await js(`document.querySelector('#stage .desk[data-id]').click()`);
    await ok(`document.body.classList.contains('panel-open')&&document.querySelectorAll('#stripList .sitem').length>=15`, `${tag}: a chat is open and the rail lists 15 rows`, 15000);
    await js(`document.activeElement&&document.activeElement.blur()`);
  };
  /* the Settings switch, by a real click on the control the person sees */
  const setSetting = async (want, tag) => {
    await js(`window.DurbarScreens.openSettings()`);
    await ok(`!!document.getElementById('railManualSw')`, `${tag}: Settings > Display has the "Keep my own order inside folders" switch`, 10000);
    const now = (await js(`document.getElementById('railManualSw').getAttribute('aria-checked')`)) === 'true';
    if (now !== want) await js(`document.getElementById('railManualSw').click()`);
    assert.strictEqual(await js(`document.getElementById('railManualSw').getAttribute('aria-checked')`), String(want), `${tag}: the switch says ${want}`);
    await H.key('Escape');
    await ok(`!document.body.classList.contains('screen-open')`, `${tag}: Settings closed`, 5000);
    if (!(await js(`document.body.classList.contains('panel-open')`))) await js(`document.querySelector('#stage .desk[data-id]').click()`);
    await ok(`document.body.classList.contains('panel-open')&&document.querySelectorAll('#stripList .sitem').length>=15`, `${tag}: the chat is open again`, 10000);
    await js(`document.activeElement&&document.activeElement.blur()`);
  };
  /* a key that must change nothing: same layout, same announcement after 300 ms */
  const dead = async (key, mods, what) => {
    const before = JSON.stringify(await layout());
    await js(`document.getElementById('srAnnounce').textContent=''`);
    await H.key(key, mods);
    await js(`new Promise(r=>setTimeout(r,300))`);
    assert.strictEqual(JSON.stringify(await layout()), before, what + ' (the rows moved)');
    assert.ok(!/^Moved |is already (first|last)$|is the only session$/.test(await said()), what + ' (it announced a move)');
  };
  const sayIs = (text, what) => ok(`document.getElementById('srAnnounce').textContent===${jsLiteral(text)}`, what + `: "${text}"`, 4000);

  for (const [w, h] of SIZES) {
    const tag = `${w}x${h}`, T = [w, h];
    await open(T);
    await js(`['durbar.railPlace','durbar.railManual','durbar.railFolds','durbar.railSort'].forEach(k=>localStorage.removeItem(k))`);
    await open(T);
    const L0 = await layout();
    const all0 = L0.flatMap((g) => g.rows);
    assert.strictEqual(all0.length, 15, `${tag}: 15 rows`);
    assert.ok(!L0.some((g) => g.fav), `${tag}: no Favourites group before anyone is starred`);

    // markup: a star beside every row (not inside it), a name, a state, the heights
    const mk = await js(`[...document.querySelectorAll('#stripList .sitem[data-sw]')].map(r=>{const s=r.parentElement.querySelector('.sstar');return {inside:!!r.querySelector('.sstar,button'),beside:!!s&&s.tagName==='BUTTON'&&s.parentElement===r.parentElement&&s.previousElementSibling===r,label:s&&s.getAttribute('aria-label'),pressed:s&&s.getAttribute('aria-pressed'),h:+r.getBoundingClientRect().height.toFixed(1),tall:r.classList.contains('tall')}})`);
    for (const r of mk) {
      assert.ok(!r.inside && r.beside, `${tag}: every row has its star as a button beside it, never inside`);
      assert.ok(/^Favourite: .+/.test(r.label) && r.pressed === 'false', `${tag}: the star is named "Favourite: <name>" and not pressed (${r.label}, ${r.pressed})`);
      assert.strictEqual(r.h, r.tall ? 52 : 30, `${tag}: rows keep their heights`);
    }

    // default OFF: Alt+Down moves nothing and says nothing
    const f0 = (await folders()).find((g) => g.rows.length >= 3);
    assert.ok(f0, `${tag}: a folder with three rows to test with`);
    await focusRow(f0.rows[0]);
    await dead('Down', ['alt'], `${tag}: the setting is off by default: Alt+Down moves nothing`);

    // stars by click, in starring order; picks: the second row of the first three folders, and one row of the last
    const folders0 = await folders();
    const picks = [folders0[0].rows[1], folders0[1].rows[0], folders0[2].rows[1], folders0[folders0.length - 1].rows[0]].filter((x, i, a) => x && a.indexOf(x) === i);
    assert.strictEqual(picks.length, 4, `${tag}: four rows to star`);
    for (let i = 0; i < picks.length; i++) {
      const id = picks[i], nm = await nameOf(id);
      await starClick(id);
      await ok(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(id)})+'"]')&&document.querySelector('#stripList .rgfav')`, `${tag}: the Favourites group appears`);
      assert.strictEqual(await pressed(id), 'true', `${tag}: the star says it is pressed after a click`);
      await sayIs(`${nm} is now a favourite`, `${tag}: starring is announced`);
      assert.deepStrictEqual(await favIds(), picks.slice(0, i + 1), `${tag}: the favourites are in starring order`);
    }
    let L1 = await layout();
    assert.ok(L1[0].fav && L1[0].head === 'Favourites', `${tag}: Favourites is the first group, headed "Favourites"`);
    assert.strictEqual(L1.filter((g) => g.fav).length, 1, `${tag}: one Favourites group`);
    for (const g of L1.filter((x) => !x.fav)) for (const id of g.rows) assert.ok(!picks.includes(id), `${tag}: favourites are not listed again in their folder`);
    assert.strictEqual(L1.flatMap((g) => g.rows).length, 15, `${tag}: still 15 rows, none lost`);
    assert.deepStrictEqual((await js(`[...document.querySelectorAll('#stripList .sitem[data-sw]')].slice(0,4).map(r=>r.dataset.sw)`)), picks, `${tag}: the favourites are the first four rows`);

    // keyboard: Enter on a star unstars and stars again, focus stays on the star; the row menu does the same
    const k = picks[0], kn = await nameOf(k);
    await js(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(k)})+'"]').focus()`);
    await H.key('Return');
    await ok(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(k)})+'"]').getAttribute('aria-pressed')==='false'`, `${tag}: Enter on a star unstars`);
    await sayIs(`${kn} is no longer a favourite`, `${tag}: unstarring is announced`);
    assert.strictEqual(await active(), k, `${tag}: the star keeps the focus`);
    assert.ok(!(await favIds()).includes(k), `${tag}: an unstarred row leaves the group`);
    await focusRow(k);
    await H.key('F10', ['shift']);
    await ok(`!!document.getElementById('railRowMenu')&&document.getElementById('railRowMenu').contains(document.activeElement)`, `${tag}: Shift+F10 opens the row menu with the focus in it`);
    assert.deepStrictEqual(await js(`[...document.querySelectorAll('#railRowMenu button')].map(b=>b.textContent)`), ['Add to favourites'], `${tag}: the menu offers Add to favourites (and no Move items while the setting is off)`);
    await H.key('Escape');
    await ok(`!document.getElementById('railRowMenu')&&document.activeElement.dataset.sw===${jsLiteral(k)}`, `${tag}: Escape closes the menu and the row has the focus`);
    await H.key('F10', ['shift']);
    await ok(`!!document.getElementById('railRowMenu')`, `${tag}: the menu opens again`);
    await H.key('Return');
    await ok(`document.querySelector('#stripList .sstar[data-star="'+CSS.escape(${jsLiteral(k)})+'"]').getAttribute('aria-pressed')==='true'&&!document.getElementById('railRowMenu')`, `${tag}: the menu item stars the row`);
    await sayIs(`${kn} is now a favourite`, `${tag}: the menu's star is announced`);
    assert.deepStrictEqual(await favIds(), [picks[1], picks[2], picks[3], k], `${tag}: a row starred again goes to the end of the favourites`);

    // 4 favourites: fit, no overlap, text size
    const fit = await js(`(()=>{const l=document.getElementById('stripList'),rs=[...l.querySelectorAll('.srow')].map(r=>r.getBoundingClientRect()),bad=[];
      for(let i=1;i<rs.length;i++)if(rs[i].top<rs[i-1].bottom-0.5&&rs[i].left<rs[i-1].right)bad.push('row '+i);
      const inner=[...l.querySelectorAll('.srow')].filter(r=>{const a=r.querySelector('.sitem').getBoundingClientRect(),b=r.querySelector('.sstar').getBoundingClientRect();return a.right>b.left+0.5||b.right>r.getBoundingClientRect().right+0.5||b.height<10}).length;
      const small=[...l.querySelectorAll('.stx b,.sst,.sage,.sreq,.rg-n,.rg-c')].filter(e=>e.getClientRects().length&&parseFloat(getComputedStyle(e).fontSize)<10.5).length;
      const sc=l.querySelector('.sstar').getBoundingClientRect();
      return {bad,inner,small,sideways:l.scrollWidth>l.clientWidth+1,page:document.documentElement.scrollWidth>innerWidth+1||document.documentElement.scrollHeight>innerHeight+1,sw:sc.width,rows:rs.length}})()`);
    assert.deepStrictEqual(fit.bad, [], `${tag}: 15 agents with 4 favourites: no row overlaps another`);
    assert.strictEqual(fit.inner, 0, `${tag}: no star overlaps its row or leaves it`);
    assert.strictEqual(fit.small, 0, `${tag}: all rail text is at least 10.5px`);
    assert.ok(!fit.sideways && !fit.page, `${tag}: no sideways scroll, no page scroll`);
    assert.strictEqual(fit.rows, 15, `${tag}: 15 rows`);
    await H.shot(path.join(OUT, `005-rail-favourites-${tag}.jpg`), { prep: 'calm', blur: true, tag: 'rail-fav', quality: 70 });

    // reload keeps the favourites (railstore=1)
    const favBefore = await favIds();
    await open(T);
    await ok(`!!document.querySelector('#stripList .rgfav')`, `${tag}: after a reload the Favourites group is back`);
    assert.deepStrictEqual(await favIds(), favBefore, `${tag}: after a reload the favourites are back, in order`);
    assert.strictEqual(await pressed(favBefore[0]), 'true', `${tag}: and their stars are pressed`);

    // the setting: off by default in Settings, a click turns it on and stores it
    await js(`window.DurbarScreens.openSettings()`);
    await ok(`!!document.getElementById('railManualSw')`, `${tag}: the switch exists`, 10000);
    assert.strictEqual(await js(`document.getElementById('railManualSw').getAttribute('aria-checked')`), 'false', `${tag}: the setting is off by default`);
    await H.key('Escape');
    await ok(`!document.body.classList.contains('screen-open')`, `${tag}: Settings closed`, 5000);
    await setSetting(true, tag);
    assert.strictEqual(await stored('durbar.railManual'), '1', `${tag}: the setting is stored`);

    // manual keys inside a folder
    const fm = (await folders()).find((g) => g.rows.length >= 3);
    const a = fm.rows[0], b = fm.rows[1], last = fm.rows[fm.rows.length - 1], an = await nameOf(a);
    await focusRow(a);
    await H.key('Down', ['alt']);
    await sayIs(`Moved ${an} to position 2 of ${fm.rows.length}`, `${tag}: Alt+Down announces the move`);
    let cur = (await folders()).find((g) => g.rows.includes(a)).rows;
    assert.deepStrictEqual(cur.slice(0, 2), [b, a], `${tag}: Alt+Down moves the row one place down`);
    assert.strictEqual(await active(), a, `${tag}: the moved row keeps the focus`);
    await H.key('Up', ['alt']);
    await sayIs(`Moved ${an} to position 1 of ${fm.rows.length}`, `${tag}: Alt+Up announces the move`);
    assert.deepStrictEqual((await folders()).find((g) => g.rows.includes(a)).rows, fm.rows, `${tag}: Alt+Up moves it back`);
    await H.key('Up', ['alt']);
    await sayIs(`${an} is already first`, `${tag}: at the top it says so`);
    assert.deepStrictEqual((await folders()).find((g) => g.rows.includes(a)).rows, fm.rows, `${tag}: at the top nothing moves`);
    const ln = await nameOf(last);
    await focusRow(last);
    await H.key('Down', ['alt']);
    await sayIs(`${ln} is already last`, `${tag}: at the bottom it says so`);
    // other modifiers do nothing
    await focusRow(a);
    await dead('Down', ['alt', 'shift'], `${tag}: Shift+Alt+Down moves nothing`);
    await dead('Down', ['alt', 'control'], `${tag}: Ctrl+Alt+Down (AltGr) moves nothing`);
    await dead('Down', ['alt', 'meta'], `${tag}: Cmd+Alt+Down moves nothing`);
    await dead('Down', [], `${tag}: a plain Down moves nothing`);
    // make an order that is not the default: a moves down twice; then favourites
    await focusRow(a); await H.key('Down', ['alt']); await H.key('Down', ['alt']);
    const moved = (await folders()).find((g) => g.rows.includes(a)).rows;
    assert.strictEqual(moved.indexOf(a), 2, `${tag}: two moves put the row third`);
    // Favourites group
    const fv = await favIds();
    await focusRow(fv[0]);
    const f0n = await nameOf(fv[0]);
    await H.key('Down', ['alt']);
    await sayIs(`Moved ${f0n} to position 2 of 4`, `${tag}: Alt+Down in the Favourites group`);
    assert.deepStrictEqual((await favIds()).slice(0, 2), [fv[1], fv[0]], `${tag}: a favourite moves inside the favourites`);
    // a single favourite: "the only session"
    for (const id of (await favIds()).slice(1)) await starClick(id);
    await ok(`document.querySelectorAll('#stripList .rgfav .sitem').length===1`, `${tag}: one favourite left`);
    const back = new Set(fv.slice(1));
    for (const g of await folders()) for (const id of g.rows) if (back.has(id)) assert.ok(g.rows.slice(g.rows.indexOf(id)).every((x) => back.has(x)), `${tag}: a session the saved order does not know goes last in its folder (an unstarred row)`);
    const only = (await favIds())[0], on = await nameOf(only);
    await focusRow(only);
    await H.key('Down', ['alt']);
    await sayIs(`${on} is the only session`, `${tag}: a lone favourite says so`);
    // the row menu has Move items now
    await H.key('F10', ['shift']);
    await ok(`!!document.getElementById('railRowMenu')`, `${tag}: the row menu opens`);
    assert.deepStrictEqual(await js(`[...document.querySelectorAll('#railRowMenu button')].map(b=>b.textContent)`), ['Remove from favourites', 'Move up', 'Move down'], `${tag}: with the setting on the menu adds Move up and Move down`);
    await H.key('Escape');
    await ok(`!document.getElementById('railRowMenu')`, `${tag}: the menu closes`);

    // reload keeps the order, the favourites and the setting
    const orderBefore = JSON.stringify(await layout());
    await open(T);
    assert.strictEqual(JSON.stringify(await layout()), orderBefore, `${tag}: after a reload the manual order and the favourite are back`);
    assert.strictEqual(await stored('durbar.railManual'), '1', `${tag}: the setting survives a reload`);

    // a row that starts waiting keeps its place (setting on); off: it leads its folder
    const fw = (await folders()).find((g) => g.rows.length >= 2 && g.tall === 0);
    assert.ok(fw, `${tag}: a folder of two or more rows where nobody needs you`);
    const wid = fw.rows[fw.rows.length - 1];
    const needing = await js(`document.querySelector('#stripList .sitem[data-sw="'+CSS.escape(${jsLiteral(wid)})+'"]').classList.contains('tall')`);
    assert.ok(!needing, `${tag}: the last row of the folder does not need you yet`);
    await emit(wid, { type: 'status', status: 'needs-permission', intent: 'Waiting for permission: run ls' });
    await ok(`document.querySelector('#stripList .sitem[data-sw="'+CSS.escape(${jsLiteral(wid)})+'"]').classList.contains('tall')`, `${tag}: the row shows that it needs you (tall, its colour and word)`);
    const wordOk = await js(`(()=>{const r=document.querySelector('#stripList .sitem[data-sw="'+CSS.escape(${jsLiteral(wid)})+'"]');const s=r.querySelector('.sage');return r.classList.contains('attn')&&/^(Waiting|Error)/.test(s?s.textContent:'')})()`);
    assert.ok(wordOk, `${tag}: a waiting row keeps its colour and its word`);
    assert.ok(Number(await js(`document.querySelector('#railDoor b').textContent`)) >= 1, `${tag}: Your door counts it`);
    const after = (await folders()).find((g) => g.rows.includes(wid)).rows;
    assert.deepStrictEqual(after, fw.rows, `${tag}: setting on: a row that starts waiting keeps its place`);
    await setSetting(false, tag);
    const off = (await folders()).find((g) => g.rows.includes(wid)).rows;
    assert.strictEqual(off[0], wid, `${tag}: setting off: a waiting row leads its folder again`);
    assert.strictEqual(await stored('durbar.railManual'), null, `${tag}: the setting off removes its key`);
    await emit(wid, { type: 'status', status: 'working', intent: 'Working' });

    // a session the saved order does not know goes last; a saved id that is gone is dropped
    const fs0 = (await folders()).find((g) => g.rows.length >= 3);
    const unknown = fs0.rows[0], others = fs0.rows.slice(1).reverse();
    const real = (await layout()).flatMap((g) => g.rows).filter((id) => id !== unknown);
    await js(`localStorage.setItem('durbar.railManual','1');localStorage.setItem('durbar.railPlace',${jsLiteral(JSON.stringify({ v: 1, favs: ['gone-fav-id'], order: ['gone-order-id', ...others, ...real.filter((x) => !others.includes(x))] }))})`);
    await open(T);
    const after2 = (await folders()).find((g) => g.rows.includes(unknown)).rows;
    assert.strictEqual(after2[after2.length - 1], unknown, `${tag}: a session the saved order does not know goes last in its folder`);
    assert.deepStrictEqual(after2.slice(0, -1), others, `${tag}: the others follow the saved order`);
    await ok(`!(localStorage.getItem('durbar.railPlace')||'').includes('gone-')`, `${tag}: a saved id of a session that is gone is dropped from the key`);
    assert.ok(!(await layout()).some((g) => g.fav), `${tag}: a favourite that is gone shows no group`);

    // hostile saved text loads as nothing and does not break the page
    await js(`localStorage.setItem('durbar.railPlace','{"v":1,"favs":"__proto__","order":{"constructor":1}}')`);
    await open(T);
    assert.strictEqual((await layout()).flatMap((g) => g.rows).length, 15, `${tag}: a hostile saved value changes nothing`);

    // not remembering (no railstore): nothing is stored, a stored value is not read
    await js(`localStorage.setItem('durbar.railPlace',${jsLiteral(JSON.stringify({ v: 1, favs: [all0[0]], order: [] }))});localStorage.setItem('durbar.railManual','1')`);
    await H.load({ w, h, focus: true, ...(INDEX ? { index: INDEX } : {}) });
    await H.needFocus(tag);
    await js(`document.querySelector('#stage .desk[data-id]').click()`);
    await ok(`document.body.classList.contains('panel-open')&&document.querySelectorAll('#stripList .sitem').length>=15`, `${tag}: without railstore a chat opens`, 15000);
    assert.ok(!(await layout()).some((g) => g.fav), `${tag}: not remembering: a stored favourite is not read`);
    await js(`localStorage.removeItem('durbar.railPlace')`);
    await starClick(all0[3]);
    await ok(`!!document.querySelector('#stripList .rgfav')`, `${tag}: a star works for this run`);
    assert.strictEqual(await stored('durbar.railPlace'), null, `${tag}: not remembering: the favourites are not stored`);
    await js(`localStorage.removeItem('durbar.railManual')`);
  }
}
