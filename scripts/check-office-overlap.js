/*
 * Office layout check (spec 001 FR-021, T025): no overlaps, no clipping, no floor overflow.
 *
 *   npm run check:office                       (builds, then runs this file under Electron; xvfb-run on Linux without DISPLAY)
 *   OFFICE_VIEW=real OFFICE_WORLD=retro|cave      the Real office variant in the arcade or the cave; OFFICE_ROOM_ORDER=reversed saves a room order first (spec 097 FR-353)
 *   OFFICE_SHOTS=/path/dir npm run check:office  also saves a screenshot per combination as <dir>/<prefix>-sim15-1440x900-office.png
 *
 * Runs against the simulator only (no AI credits). For SIM=12 and SIM=15, at 1440x900 and 1280x800, and again after expanding a `+N more` chip,
 * it measures the rendered boxes and fails (exit code 1) on:
 *   - two boxes intersecting (desk cards, helper tiles, `+N more`/`Show fewer` chips, helper strips; tolerance 0.5px),
 *   - a box sticking out of its room / floor (clipped by the floor's overflow:hidden),
 *   - a unit that does not contain its own desk and helpers,
 *   - a helper strip with a background, border or a height that is not its content's (the 2026-10-16 `.strip` collision),
 *   - the floor scrolling or the page overflowing (stage data-fit must be ok), text below 10.5px,
 *   - the fixed lobby tiles (spec 001 FR-034/FR-035/FR-038/FR-039): the Boss not in the middle of the row, the coffee corner, Bank and Postbox not last in that order;
 *   - who is at a place (spec 001 FR-036): visitor entries that overlap, stick out of their tile or entry, have no name or tooltip, a count that is not the number of visitors;
 *   - the lobby (spec 024): missing, sticking out of the floor, overlapping a room, not holding its places (5 plus the custom ones, spec 024 FR-026), more than one row of tiles, a missing Add button below 8 tiles or one at 8, a place or slot
 *     sticking out of its tile, a walking figure that is not standing on a slot once the walks have settled, or more figures than empty chairs.
 *   - room headers (spec 001 FR-023/FR-024, also `simrooms=solo`: one agent per folder): two header parts overlapping, or one leaving its header;
 *   - the chat panel (spec 005 SC-001): for every main agent, Copilot-only and mixed kinds, no page overflow and the header's chips and
 *     buttons inside the window without overlapping;
 *   - floors (spec 033, `simfloors=1`): with two or more floors on, a room header without its floor tag; with one floor on,
 *     any floor tag; the top bar controls overlapping each other or sticking out of the window (the Floors button must fit at 1280x800);
 *     a 40-character floor name (renamed through the panel) breaking a room header or the top bar; a floor that is off with agents
 *     waiting for you that does not say so on its row in the Floors panel, or that shows it anywhere else (pills, button) (FR-010, issue #122).
 *
 *   - floor screens (spec 092, `simfloors=1`, `simfloors=ground`): with two or more floors on, each floor screen (reached with PageUp) is checked like the whole office
 *     (the same checks, floor tags on every header), with 15 agents spread over the floors and with all 15 on one floor; the lift panel (phase 2) is on
 *     screen and its width is counted; the per-floor density is compared with the same agents alone with the panel and tag hidden (FR-002, FR-008).
 *   - the All floors view (spec 092 FR-033): every floor that is on in one screen with the lift panel shown, 15 agents spread and 15 on one floor.
 *
 * Fonts: CI runs on Ubuntu, where `system-ui` is DejaVu Sans, which is wider than the macOS fonts (PR #124: the top bar fitted on a
 * Mac and overflowed in CI). To measure like CI on any machine, point OFFICE_FONT_FILE at DejaVuSans.ttf (and optionally
 * OFFICE_FONT_BOLD at DejaVuSans-Bold.ttf, OFFICE_FONT_MONO at DejaVuSansMono.ttf); every page then uses only those fonts:
 *   OFFICE_FONT_FILE=/path/DejaVuSans.ttf OFFICE_FONT_BOLD=/path/DejaVuSans-Bold.ttf OFFICE_FONT_MONO=/path/DejaVuSansMono.ttf npm run check:office
 * On Linux the same effect comes from a fontconfig with only DejaVu and Liberation (Vikram's recipe in PR #124):
 *   printf '<?xml version="1.0"?><!DOCTYPE fontconfig SYSTEM "fonts.dtd"><fontconfig><dir>/usr/share/fonts/truetype/dejavu</dir><dir>/usr/share/fonts/truetype/liberation</dir><cachedir>/tmp/fc-cache</cachedir><include ignore_missing="yes">/etc/fonts/conf.d</include></fontconfig>' > /tmp/fonts.conf
 *   FONTCONFIG_FILE=/tmp/fonts.conf npm run check:office
 * The font files are handed to the page as data (FontFace), so the app's CSP is not touched.
 * An expanded `+N more` is allowed to scroll the floor (the spec says it expands in place) but must still not overlap.
 */
'use strict';
const fs = require('fs');
const { buildProblem } = require('./ensure-electron'); // spec 008 FR-211: one shared build check
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'dist', 'renderer', 'index.html');
const SIZES = [[1440, 900], [1280, 800]];
const SIMS = [12, 15];
const TOL = 0.5;
const { jsLiteral, helpers, darkFixtureProblem } = require('./driver-helpers'); /* jsLiteral lives there (CodeQL js/bad-code-sanitization) */

/* runs inside the page; returns {problems:[...], info:{...}} */
function pageCheck(expanded, expectPlaces) {
  const T = 0.5;
  const stage = document.getElementById('stage'), floor = document.getElementById('floor');
  const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height }; };
  const name = (e) => {
    const id = e.dataset && (e.dataset.id || e.dataset.more);
    const p = e.closest('.unit'), pid = p && p.dataset.key;
    return (e.className && typeof e.className === 'string' ? e.className.split(' ').slice(0, 2).join('.') : e.tagName) + (id ? '[' + id + ']' : pid ? '{' + pid + '}' : '');
  };
  const problems = [];
  const items = [...stage.querySelectorAll('.desk, .helper, .more, .helpers, .liveside, .place, .place-add')].filter((e) => { const b = e.getBoundingClientRect(); return b.width > 0 && b.height > 0; });
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i], b = items[j];
    if (a.contains(b) || b.contains(a)) continue; /* a strip contains its tiles */
    /* `full` density tucks the helper column 2px under its own desk's connector on purpose; its tiles are still checked */
    const own = (x, y) => x.classList.contains('desk') && y.classList.contains('helpers') && x.closest('.unit') === y.closest('.unit');
    if (own(a, b) || own(b, a)) continue;
    const p = R(a), q = R(b);
    const ox = Math.min(p.r, q.r) - Math.max(p.x, q.x), oy = Math.min(p.b, q.b) - Math.max(p.y, q.y);
    if (ox > T && oy > T) problems.push(`overlap ${name(a)} x ${name(b)} by ${ox.toFixed(1)}x${oy.toFixed(1)}px`);
  }
  const fr = R(floor), cs = getComputedStyle(floor);
  const fx0 = fr.x + parseFloat(cs.paddingLeft) - 1, fx1 = fr.r - parseFloat(cs.paddingRight) + 1, fy1 = fr.b - parseFloat(cs.paddingBottom) + 1;
  const inside = (e, box, what) => {
    const p = R(e);
    if (p.x < box.x - 1 || p.r > box.r + 1 || p.y < box.y - 1 || p.b > box.b + 1) problems.push(`${name(e)} sticks out of ${what} (${p.x.toFixed(0)},${p.y.toFixed(0)},${p.r.toFixed(0)},${p.b.toFixed(0)} vs ${box.x.toFixed(0)},${box.y.toFixed(0)},${box.r.toFixed(0)},${box.b.toFixed(0)})`);
  };
  stage.querySelectorAll('.room').forEach((room) => {
    inside(room, { x: fx0, y: -1e9, r: fx1, b: expanded ? 1e9 : fy1 }, 'the floor');
    room.querySelectorAll('.desk, .helper, .more, .helpers, .liveside').forEach((e) => inside(e, R(room), 'its room ' + room.dataset.key));
  });
  stage.querySelectorAll('.unit').forEach((u) => u.querySelectorAll('.desk, .helper, .more, .helpers, .liveside').forEach((e) => inside(e, R(u), 'its unit ' + u.dataset.key)));
  /* lobby (spec 024 FR-004, FR-009) */
  const lobby = stage.querySelector('.lobby');
  if (!lobby) problems.push('no lobby in the office');
  else {
    const L = R(lobby);
    inside(lobby, { x: fx0, y: -1e9, r: fx1, b: expanded ? 1e9 : fy1 }, 'the floor');
    stage.querySelectorAll('.room').forEach((e) => {
      const p = R(e), ox = Math.min(p.r, L.r) - Math.max(p.x, L.x), oy = Math.min(p.b, L.b) - Math.max(p.y, L.y);
      if (ox > T && oy > T) problems.push(`lobby overlaps ${name(e)} by ${ox.toFixed(1)}x${oy.toFixed(1)}px`);
    });
    const places = [...lobby.querySelectorAll('.place')];
    /* spec 001 FR-039: the Boss in the middle of the row; the coffee corner (spec 068), the Bank and the Postbox (when the app has schedules) last */
    const ids = places.map((pl) => pl.dataset.place), post = ids.includes('postbox') ? 1 : 0, tail = post ? ['coffee', 'bank', 'postbox'] : ['coffee', 'bank'];
    if (ids.slice(-tail.length).join() !== tail.join()) problems.push(`the lobby does not end with ${tail.join(', ')}: ${ids.join(', ')}`);
    if (ids.filter((x) => x === 'boss').length !== 1 || ids.indexOf('boss') !== Math.min(expectPlaces, Math.floor((expectPlaces + tail.length + 1) / 2))) problems.push(`the Boss is not in the middle of the lobby: ${ids.join(', ')}`);
    if (places.length !== expectPlaces + 3 + post) problems.push(`lobby has ${places.length} tiles, not ${expectPlaces} places, the Boss, the coffee corner, the Bank${post ? ' and the Postbox' : ''}`);
    /* spec 024 FR-022: custom places make tiles narrower, never a second row; the Add button is there below 8 tiles and gone at 8 */
    const tops = new Set(places.map((pl) => Math.round(R(pl).y)));
    if (tops.size > 1) problems.push(`lobby tiles are on ${tops.size} rows, not one`);
    if (L.h > 60 || L.h < 56) problems.push(`lobby is ${L.h.toFixed(0)}px tall, not 58`); /* spec 001 FR-036: a header row and the visitors under it */
    const addBtns = lobby.querySelectorAll('.place-add');
    if (addBtns.length !== (expectPlaces < 8 ? 1 : 0)) problems.push(`${addBtns.length} Add buttons with ${expectPlaces} places`);
    addBtns.forEach((b) => { inside(b, L, 'the lobby'); if (!b.getAttribute('aria-label')) problems.push('the Add button has no accessible name'); const cs = getComputedStyle(b); if (cs.position === 'static' || !(Number(cs.zIndex) >= 1)) problems.push('the Add button is not above the lobby art band (spec 040 FR-030: positioned, z-index 1)'); });
    /* spec 052 FR-013: a themed place may add its plain name, "Cartridge Bay (Software library): …" */
    const fullName = (t, n) => t.startsWith(n + ':') || t.startsWith(n + ' (');
    places.forEach((pl) => { const n = pl.querySelector('.pn'); if (pl.classList.contains('unnamed')) { if (!/: /.test(pl.getAttribute('aria-label') || '') || !pl.title) problems.push(`the unnamed ${pl.dataset.place} tile has no label`); return; } if (!n || !fullName(pl.getAttribute('aria-label'), n.textContent) || !fullName(pl.title, n.textContent)) problems.push(`place ${pl.dataset.place}: its full name is not in the tooltip and the label`); });
    places.forEach((pl) => { inside(pl, L, 'the lobby'); pl.querySelectorAll('.pic, .pn, .pc, .bw, .prow, .slot, .pv, .pb-l, .pb-r, .pb-line').forEach((e) => inside(e, R(pl), 'its place ' + pl.dataset.place)); });
    /* spec 001 FR-036: who is at a place: entries do not overlap, each shows a name (or initials) that is not cut to nothing, and its tooltip names the agent */
    places.forEach((pl) => {
      const pv = [...pl.querySelectorAll('.pv')].map((e) => [e, R(e)]);
      for (let i = 0; i < pv.length; i++) for (let j = i + 1; j < pv.length; j++) { const p = pv[i][1], q = pv[j][1]; const ox = Math.min(p.r, q.r) - Math.max(p.x, q.x), oy = Math.min(p.b, q.b) - Math.max(p.y, q.y); if (ox > T && oy > T) problems.push(`place ${pl.dataset.place}: visitor entries overlap`); }
      pv.forEach(([e]) => {
        const n = e.querySelector('.pv-n');
        if (e.classList.contains('pv-more')) { if (!/^\d+ more at /.test(e.getAttribute('aria-label') || '') || !(e.title || '').trim()) problems.push(`place ${pl.dataset.place}: "+N" without its names`); return; }
        if (!n || !n.textContent.trim()) { problems.push(`place ${pl.dataset.place}: a visitor entry without a name`); return; }
        const cut = n.scrollWidth > n.clientWidth + 0.5;
        if (cut && (n.classList.contains('pv-i') || n.clientWidth < 18)) problems.push(`place ${pl.dataset.place}: the name "${n.textContent}" is cut to ${n.clientWidth}px`);
        if (!(e.title || '').trim()) problems.push(`place ${pl.dataset.place}: a visitor entry without a tooltip`);
        [...e.querySelectorAll('.pv-n, .pv-a, .slot')].forEach((t) => inside(t, R(e), `a visitor entry at ${pl.dataset.place}`));
      });
      const shown = pl.querySelectorAll('.pv:not(.pv-more)').length, more = pl.querySelector('.pv-more'), n = more ? shown + parseInt(more.textContent.replace(/[^0-9]/g, ''), 10) : shown;
      const count = pl.querySelector('.pc');
      /* issue #737 (spec 001 FR-189): a compact tile (a place under 56 px) draws no count; its "+N" circle holds everyone there (no figure beside it) */
      if (pl.classList.contains('compact')) { if (count || (pl.classList.contains('busy') && !(more && shown === 0)) || (n && !(more && shown === 0))) problems.push(`place ${pl.dataset.place}: a compact tile with a count, or with a figure beside its "+N"`); return; }
      if ((count ? parseInt(count.textContent, 10) : 0) !== n) problems.push(`place ${pl.dataset.place}: count ${count ? count.textContent : 'none'} but ${n} visitors`);
    });
    const slots = [...lobby.querySelectorAll('.slot.on')].map(R);
    const walkers = [...document.querySelectorAll('#walkers .walker')];
    walkers.forEach((w) => {
      const b = R(w), cx = (b.x + b.r) / 2, cy = (b.y + b.b) / 2;
      if (!slots.some((q) => Math.abs((q.x + q.r) / 2 - cx) < 4 && Math.abs((q.y + q.b) / 2 - cy) < 4)) problems.push(`a walking figure is not on a slot (${cx.toFixed(0)},${cy.toFixed(0)})`);
    });
    /* an empty chair means its agent is at a place (a visitor listed in a tile) */
    const who = places.map((pl) => pl.getAttribute('aria-label')).join(', ');
    document.querySelectorAll('#stage .desk.is-away').forEach((d) => { const n = d.querySelector('.name'); if (n && !who.includes(n.textContent.trim())) problems.push(`empty chair of ${n.textContent.trim()} but nobody of that name is at a place`); });
  }
  /* spec 001 FR-025 (T031): a desk name longer than three characters shows at least three of them */
  stage.querySelectorAll('.desk .l1 .name').forEach((n) => {
    const full = n.textContent.trim(); if ([...full].length <= 3 || !n.getClientRects().length) return;
    if (n.scrollWidth <= n.clientWidth + 0.5) return; /* not cut */
    const probe = n.cloneNode(false); probe.textContent = [...full].slice(0, 3).join('') + '…';
    Object.assign(probe.style, { position: 'absolute', visibility: 'hidden', overflow: 'visible', minWidth: '0', maxWidth: 'none', width: 'auto' });
    n.parentNode.appendChild(probe); const need = probe.getBoundingClientRect().width; probe.remove();
    if (n.clientWidth + 0.5 < need) problems.push(`desk name "${full}" shows fewer than three characters (${n.clientWidth}px, needs ${need.toFixed(0)}px)`);
  });
  /* spec 059 FR-020 item 6, FR-025 (issue 636): the rename pencils are shown on every card (body.ren-show) and none covers the status word, pill,
     badge, chat number, draft mark or mode icon, or leaves its unit; they are siblings of the card button and take no layout space. */
  const hadRenShow = document.body.classList.contains('ren-show'); /* put back afterwards: a driver's later screenshot must not show every pencil (PR 631) */
  document.body.classList.add('ren-show');
  stage.querySelectorAll('.unit > .ren[data-ren]').forEach((b) => {
    if (!b.getClientRects().length) return;
    const B0 = R(b), B = { x: B0.x + 4, y: B0.y + 4, r: B0.r - 4, b: B0.b - 4 }, u = b.parentElement, d = u.querySelector(':scope > .desk[data-id]'), who = b.dataset.ren; /* the box is a 24px target (spec 052), the glyph 16px in it: overlaps are judged on the glyph */
    if (B0.w < 23.5 || B0.h < 23.5) problems.push(`pencil ${who} is ${B0.w}x${B0.h}px, under the 24px target`);
    if (!d) { problems.push(`pencil ${who} has no desk sibling`); return; }
    if (b.closest('.desk')) problems.push(`pencil ${who} is inside the card button`);
    const U = R(u), D = R(d);
    if (B.x < U.x - T || B.r > U.r + T || B.y < U.y - T || B.b > U.b + T) problems.push(`pencil ${who} leaves its unit`);
    if (B.x < D.x - T || B.r > D.r + T || B.y < D.y - T || B.b > D.b + T) problems.push(`pencil ${who} leaves its card`);
    const nmEl = d.querySelector('.name'); /* #781: with the mode icon wrapped below the name the pencil must not land on the name's first half (it sits after the name, or over its end at most) */
    if (nmEl && nmEl.getClientRects().length) { const N = R(nmEl); if (N.w > 1 && B.x < N.x + N.w / 2 - T && B.y < N.b - T && B.b > N.y + T) problems.push(`pencil ${who} covers the first half of the name`); }
    /* spec 059 FR-030 (issue #1067): the pencil's whole 24px box, not only its glyph, stays off the name's middle, so a click there (hit-tested, the pencil is invisible until hover) reaches the card */
    if (nmEl && nmEl.getClientRects().length) { const N = R(nmEl); if (N.w > 1) { const mx = N.x + N.w / 2, my = (N.y + N.b) / 2, hit = document.elementFromPoint(mx, my); if (hit && hit.closest('.ren')) problems.push(`pencil ${who} box covers the middle of its name (a click there lands on the pencil)`); if (B0.x < mx - 0.5 && B0.r > mx + 0.5 && B0.y < N.b && B0.b > N.y) problems.push(`pencil ${who} box reaches the middle of its name`); } }
    /* spec 001 FR-185 (issue #850): nor any text of the details column (.gx: Last tool, Usage, Cost, ...), the role or the task line */
    d.querySelectorAll('.stl, .pill, .badge, .chatno, .draft-mark, .modeic, .modebadge, .gx-h, .gx-t, .gx-l, .role, .intent').forEach((e) => {
      if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return;
      const r = R(e); if (r.w < 1 || r.h < 1) return;
      if (B.x < r.r - T && B.r > r.x + T && B.y < r.b - T && B.b > r.y + T) problems.push(`pencil ${who} covers ${name(e)}`);
    });
  });
  if (!hadRenShow) document.body.classList.remove('ren-show');
  /* spec 052 (2026-10-21; real 15-session office at 1280x800): inside a desk card no icon (svg, status dot, warning) and no cost text
     leaves the card or is cut by a clipping ancestor; a cut cost or icon once went unnoticed by every other rule here */
  /* spec 059 FR-020 item 4: a room header's pencil stays inside the header and covers no chip, siren, floor tag, cost or count */
  stage.querySelectorAll('.room-head > .ren[data-renfolder]').forEach((b) => {
    if (!b.getClientRects().length) return;
    const B0 = R(b), B = { x: B0.x + 4, y: B0.y + 4, r: B0.r - 4, b: B0.b - 4 }, hd = b.parentElement, H = R(hd), who = b.dataset.renfolder;
    if (B0.w < 23.5 || B0.h < 23.5) problems.push(`room pencil ${who} is ${B0.w}x${B0.h}px, under the 24px target`);
    if (B.x < H.x - T || B.r > H.r + T || B.y < H.y - T || B.b > H.b + T) problems.push(`room pencil ${who} leaves its header`);
    [...hd.children].filter((e) => e !== b && !e.classList.contains('room-name') && !e.classList.contains('room-path') && e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden').forEach((e) => {
      const r = R(e); if (r.w < 1 || r.h < 1) return;
      if (B.x < r.r - T && B.r > r.x + T && B.y < r.b - T && B.b > r.y + T) problems.push(`room pencil ${who} covers ${name(e)}`);
    });
  });
  stage.querySelectorAll('.desk.card').forEach((d) => {
    const D = R(d), who = (d.querySelector('.name') || {}).textContent || d.dataset.id || '?';
    d.querySelectorAll('svg, .pill i, .warn, [class*="warn"], .use .aiu, .modeic').forEach((e) => {
      if (!e.getClientRects().length || getComputedStyle(e).visibility === 'hidden') return;
      const r = R(e); if (r.w < 1 || r.h < 1) return;
      if (r.x < D.x - 0.5 || r.r > D.r + 0.5) { problems.push(`desk ${who}: ${name(e)} leaves its card`); return; }
      for (let a = e.parentElement; a && a !== d.parentElement; a = a.parentElement) {
        if (!/hidden|clip|auto|scroll/.test(getComputedStyle(a).overflowX)) continue;
        const A = R(a);
        if (r.r > A.r + 0.5 || r.x < A.x - 0.5) { problems.push(`desk ${who}: ${name(e)} is cut by ${name(a)}`); return; }
      }
    });
  });
  /* spec 052 (2026-10-21): a room's name is never cut while its path still takes room (the path, also in the tooltip, goes first) */
  stage.querySelectorAll('.room-head').forEach((hd) => {
    const n = hd.querySelector('.room-name'), p = hd.querySelector('.room-path');
    if (!n || !p || !n.getClientRects().length || !p.getClientRects().length) return;
    const cs = getComputedStyle(n), rg = document.createRange(); rg.selectNodeContents(n); /* spec 001 FR-179: cut by a fraction of a pixel counts (it draws an ellipsis; scrollWidth misses it) */
    const room = n.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    const cut = n.scrollWidth > n.clientWidth + 0.5 || rg.getBoundingClientRect().width > room + 0.01;
    if (cut && p.getBoundingClientRect().width > 12) problems.push(`room "${n.textContent.trim()}": the name is cut while the path still shows (${Math.round(p.getBoundingClientRect().width)}px)`);
  });
  /* spec 001 FR-179 (issue #788): a room name is always readable: when it is cut it still shows at least 8 characters (8ch of its own font);
     a shorter name is shown whole. The pencil of a room header is never over the name (it is in the header's flow, or gone to the menu). */
  stage.querySelectorAll('.room-head').forEach((hd) => {
    const n = hd.querySelector('.room-name'); if (!n || !n.getClientRects().length) return;
    const cs = getComputedStyle(n), key = n.textContent.trim();
    const rg = document.createRange(); rg.selectNodeContents(n);
    const room = n.getBoundingClientRect().width - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - parseFloat(cs.borderLeftWidth) - parseFloat(cs.borderRightWidth);
    if (n.scrollWidth > n.clientWidth + 0.5 || rg.getBoundingClientRect().width > room + 0.01) {
      const c = document.createElement('canvas').getContext('2d'); c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const min = Math.min(8 * c.measureText('0').width, rg.getBoundingClientRect().width), have = room;
      if (have < min - 0.5) problems.push(`room "${key}": the name is narrower than its minimum (${have.toFixed(1)}px of ${min.toFixed(1)}px)`);
    }
    const b = hd.querySelector('.ren[data-renfolder]');
    if (b && b.getClientRects().length) {
      const N = R(n), B = R(b);
      if (B.x < N.r - T && B.r > N.x + T && B.y < N.b - T && B.b > N.y + T) problems.push(`room "${key}": the folder pencil is over the name`);
    }
  });
  /* spec 001 FR-023 (T030): a room header's parts (name, path, dots, +, MCP, AIU, plant, floor tag) never overlap or leave the header */
  stage.querySelectorAll('.room-head').forEach((hd) => {
    const H = R(hd), key = (hd.closest('.room') || {}).dataset?.key || '?';
    const parts = [...hd.children].filter((e) => e.getClientRects().length && R(e).w > 0 && getComputedStyle(e).visibility !== 'hidden'); /* spec 001 FR-179: the rename pencil is in the header's flow now, so it is a part like the others */
    parts.forEach((e) => { const p = R(e), slack = 1; if (p.x < H.x - slack || p.r > H.r + 1) problems.push(`header part ${name(e)} sticks out of the header of ${key}`); });
    for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
      const p = R(parts[i]), q = R(parts[j]);
      const ox = Math.min(p.r, q.r) - Math.max(p.x, q.x), oy = Math.min(p.b, q.b) - Math.max(p.y, q.y);
      if (ox > T && oy > T) problems.push(`header of ${key}: ${name(parts[i])} overlaps ${name(parts[j])} by ${ox.toFixed(1)}px`);
    }
  });
  stage.querySelectorAll('.helpers').forEach((s) => {
    if (!s.classList.contains('hstrip')) return;
    const st = getComputedStyle(s), sr = R(s);
    if (st.backgroundColor !== 'rgba(0, 0, 0, 0)' || st.backgroundImage !== 'none') problems.push(`helper strip ${name(s)} has a background (${st.backgroundColor})`);
    if (parseFloat(st.borderBottomWidth) > 0) problems.push(`helper strip ${name(s)} has a border`);
    let bottom = sr.y; [...s.children].forEach((c) => { bottom = Math.max(bottom, R(c).b); });
    if (Math.abs(sr.b - bottom) > 1.5) problems.push(`helper strip ${name(s)} is ${sr.h.toFixed(0)}px tall but its content ends at ${(bottom - sr.y).toFixed(0)}px`);
  });
  const de = document.documentElement;
  if (de.scrollHeight > innerHeight + 1 || de.scrollWidth > innerWidth + 1) problems.push(`page overflows (${de.scrollWidth}x${de.scrollHeight} in ${innerWidth}x${innerHeight})`);
  if (!expanded) {
    if (stage.dataset.fit !== 'ok' || floor.classList.contains('scrolls')) problems.push(`floor scrolls (fit=${stage.dataset.fit})`);
    if (floor.scrollHeight > floor.clientHeight + 1 || floor.scrollWidth > floor.clientWidth + 1) problems.push(`floor overflows (${floor.scrollWidth}x${floor.scrollHeight} in ${floor.clientWidth}x${floor.clientHeight})`);
  } else if (floor.scrollWidth > floor.clientWidth + 1) problems.push('floor overflows horizontally');
  let minFont = 99;
  stage.querySelectorAll('*').forEach((e) => { if (!e.children.length && e.textContent.trim() && e.getClientRects().length) minFont = Math.min(minFont, parseFloat(getComputedStyle(e).fontSize)); });
  if (minFont < 10.5) problems.push(`text below 10.5px (${minFont}px)`);
  const stageH = R(stage).h;
  return {
    problems,
    info: { d: stage.dataset.d, h: stage.dataset.h, fit: stage.dataset.fit, stageH: Math.round(stageH), floorH: Math.round(floor.clientHeight), desks: stage.querySelectorAll('.desk').length, rooms: stage.querySelectorAll('.room').length, minFont },
  };
}

/* spec 033: floor tags and the top bar; runs inside the page after pageCheck */
function floorsCheck(expectTags) {
  const problems = [];
  const stage = document.getElementById('stage');
  const boxes = [...stage.querySelectorAll('.room-head')];
  boxes.forEach((b) => {
    const t = b.querySelector('.floor-tag');
    if (expectTags && !t) problems.push('no floor tag in ' + (b.querySelector('.room-name, b') || b).textContent.trim());
    if (!expectTags && t) problems.push('floor tag shown with one floor on');
    if (t && t.getClientRects().length && parseFloat(getComputedStyle(t).fontSize) < 10.5) problems.push('floor tag below 10.5px');
  });
  const ctl = [...document.querySelectorAll('.topbar button, .topbar select, .topbar .tgl')].filter((e) => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden');
  const R = (e) => e.getBoundingClientRect();
  ctl.forEach((e) => { const b = R(e); if (b.right > innerWidth + 0.5 || b.left < -0.5) problems.push(`top bar control sticks out: ${(e.id || e.textContent).trim().slice(0, 20)}`); });
  for (let i = 0; i < ctl.length; i++) for (let j = i + 1; j < ctl.length; j++) {
    if (ctl[i].contains(ctl[j]) || ctl[j].contains(ctl[i])) continue;
    const p = R(ctl[i]), q = R(ctl[j]);
    const ox = Math.min(p.right, q.right) - Math.max(p.left, q.left), oy = Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top);
    if (ox > 0.5 && oy > 0.5) problems.push(`top bar overlap ${(ctl[i].id || ctl[i].textContent).trim().slice(0, 16)} x ${(ctl[j].id || ctl[j].textContent).trim().slice(0, 16)}`);
  }
  const btn = document.getElementById('floorsBtn');
  if (!btn || btn.hidden) problems.push('Floors button missing');
  /* spec 052 FR-105 (round 11): the top bar is one row of about 48px, also with the Floors button (its widest case) */
  const tbh = R(document.querySelector('.topbar')).height;
  if (tbh > 52.5) problems.push(`top bar is ${Math.round(tbh)}px tall: it wrapped to a second row`);
  /* every room header keeps the floor tag and the + / MCP buttons inside it (a long tag shrinks, it never pushes them out) */
  stage.querySelectorAll('.room-head').forEach((h) => {
    const hb = R(h);
    [...h.querySelectorAll('.floor-tag, .room-new, .room-mcp, .room-dots, .room-aiu')].forEach((c) => { const b = R(c); if (b.width && (b.right > hb.right + 0.5 || b.left < hb.left - 0.5)) problems.push(`room header part sticks out: ${(c.className || c.tagName).toString().slice(0, 20)}`); });
  });
  return problems;
}

/* spec 033 FR-010 (issue #122): the off floor's row says what waits there; nothing else changes */
function offAttentionCheck() {
  const problems = [];
  const pop = document.getElementById('floorsPop');
  if (pop.hidden) document.getElementById('floorsBtn').click();
  const att = document.querySelector('#floorsPop [data-att="f-personal"]');
  const text = att && !att.hidden ? att.textContent : '';
  if (!/^Off, .*\d+ (waiting|errors?|at spending limit)/.test(text)) problems.push(`no attention text on the off floor's row (got "${text}")`);
  if (document.querySelector('#floorsPop [data-att="ground"]:not([hidden])')) problems.push('attention text on a floor that is on');
  const btn = document.getElementById('floorsBtn').textContent.trim();
  if (btn !== '2/3') problems.push(`button changed: ${btn}`);
  if (/waiting|error/i.test(btn)) problems.push('attention shown on the button');
  document.getElementById('floorsBtn').click();
  return problems;
}

/* The settled page check, shared with the drivers that run against a live simulator (spec 001 T197, issue #1481: shots-001-live-activity read the page once and could land between a lobby re-layout and its repaint).
   `beforeRead(ms)` is an optional async hook called before each read with the ms since the start (measure() uses it for the OFFICE_TEST_STUCK_WALKER cases). */
/* spec 024 T027 (#406): a figure that is still walking (the renderer marks it `.walking`; under load that mark can end while the CSS transition is still running, so a running transition on the figure counts as walking too) is not on a slot yet, and under load
   the walk can still be going when the case is measured. Re-measure while a figure is walking, in small steps for up to SETTLE_MS; a figure
   that has arrived must be on a lit slot (4px), as before. Still walking at the end: "did not reach a slot". No figure walking (motion off): one
   instant measurement (a figure off its slot: two identical reads, FR-191). OFFICE_TEST_STUCK_WALKER=1 adds a figure that never arrives (proves the failure), =late one that arrives after 1.2 s (proves the wait),
   =off one that has arrived off any slot and stays still (proves the FR-191 two-read failure), =moved one that has arrived off a slot and keeps moving
   for 1.2 s, then lands on a lit slot (proves that FR-191 re-measures while the figures or slots move). */
const SETTLE_MS = 3000, NOT_ON_SLOT = 'a walking figure is not on a slot';
const WALK_SIG = `(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const f=(e)=>{const r=e.getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)+','+Math.round(r.width)+','+Math.round(r.height)};
  return [...document.querySelectorAll('#walkers .walker')].map(f).join(';')+'|'+[...document.querySelectorAll('.lobby .slot.on')].map(f).join(';')})()`;
const settledPageCheck = async (ctx, expanded, expectPlaces, beforeRead) => {
  const sleep = ctx.sleep;
  const t0 = Date.now();
  let walkSig = null;
  for (;;) {
    if (beforeRead) await beforeRead(Date.now() - t0);
    const res = await ctx.js(`(${pageCheck.toString()})(${expanded}, ${expectPlaces})`);
    if (!res.problems.some((p) => p.startsWith(NOT_ON_SLOT))) return res;
    const walking = await ctx.js(`[...document.querySelectorAll('#walkers .walker')].some(w=>w.classList.contains('walking')||w.getAnimations().some(a=>a.transitionProperty==='transform'))`);
    if (!walking) {
      /* spec 001 FR-191: arrived (no walking mark, no transition running) and off its slot. The slots can still move after the figure
         arrived (the lobby re-lays out as others come and go), so this is a real failure only when two reads in a row, each after two
         animation frames, see the same figures and the same lit slots; while they differ, re-measure (bounded by SETTLE_MS). */
      const sig = await ctx.js(WALK_SIG);
      if (sig === walkSig) return res;
      walkSig = sig;
      if (Date.now() - t0 >= SETTLE_MS) { res.problems = res.problems.map((p) => (p.startsWith(NOT_ON_SLOT) ? `${p} (the figures or lit slots still moved after ${SETTLE_MS} ms)` : p)); return res; }
    } else walkSig = null;
    if (walking && Date.now() - t0 >= SETTLE_MS) {
      res.problems = res.problems.map((p) => (p.startsWith(NOT_ON_SLOT) ? `a walking figure did not reach a slot within ${SETTLE_MS} ms${p.slice(NOT_ON_SLOT.length)}` : p));
      return res;
    }
    await sleep(100); /* poll interval of this bounded retry loop (SETTLE_MS), not a wait for a state */
  }
};

async function driver(ctx) {
  const H = helpers(ctx); // spec 008 FR-097: shared plumbing
  const shotsDir = process.env.OFFICE_SHOTS || '';
  const prefix = process.env.OFFICE_SHOT_PREFIX || 'office';
  if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const sleep = ctx.sleep;
  /* spec 001 FR-186 (issue #854 A5): no fixed pauses. `must` waits (H.until, polled every 50 ms) for a page condition and fails the run with a clear message;
     `stable` waits until the laid-out office has stopped moving (two reads in a row, each after two animation frames, give the same rects). */
  const must = async (expr, what, ms = 15000) => { if (!(await H.until(expr, ms))) throw new Error(`timed out after ${ms} ms waiting for ${what}`); };
  const LAYOUT_SIG = `(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));const s=document.getElementById('stage');
    return innerWidth+'x'+innerHeight+'|'+(s?s.dataset.d+'/'+s.dataset.h+'/'+s.dataset.fit:'')+'|'+[...document.querySelectorAll('#stage .room,#stage .desk,#stage .more,#stage .room-head,#lift')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)+','+Math.round(r.width)+','+Math.round(r.height)}).join(';')})()`;
  const stable = async (what, ms = 15000) => {
    const end = Date.now() + ms;
    let prev = null;
    for (;;) {
      const now = await ctx.js(LAYOUT_SIG);
      if (now === prev) return;
      if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for the layout to settle (${what})`);
      prev = now;
      await sleep(50);
    }
  };
  /* act, then wait until the layout differs from before (the action must change it), then until it has settled */
  const changed = async (act, what, ms = 15000) => {
    const before = await ctx.js(LAYOUT_SIG);
    await act();
    const end = Date.now() + ms;
    while ((await ctx.js(LAYOUT_SIG)) === before) { if (Date.now() > end) throw new Error(`timed out after ${ms} ms waiting for the layout to change (${what})`); await sleep(50); }
    await stable(what, ms);
  };
  let total = 0, failed = 0;
  /* CI shards (spec 008 delta 2026-10-19): OFFICE_SHARDS=n OFFICE_SHARD=k runs every n-th unit (one window size of one block)
     starting at k, so n parallel jobs cover the whole check. Unset: everything, as before. */
  const SHARDS = Math.max(1, Number(process.env.OFFICE_SHARDS) || 1), SHARD = Number(process.env.OFFICE_SHARD) || 0;
  let unit = 0;
  const ONLY = process.env.OFFICE_ONLY || ''; // a developer aid: OFFICE_ONLY=screens (spec 092 floor screens), =allfloors (spec 092 FR-033, the All floors view) or =floors (spec 033 floors cases) or =resumed (issue #451, a resumed session's long title) or =browser (spec 001 FR-191, the chats and their Browser tab) runs that block alone
  const mine = () => !ONLY && unit++ % SHARDS === SHARD;
  const mineIn = (name) => ONLY === name || mine();
  const mineScreens = () => mineIn('screens');
  if (SHARDS > 1) console.log(`check:office: shard ${SHARD + 1} of ${SHARDS}`);
  let expectPlaces = 5; /* spec 024 FR-026: five built-in places plus simplaces=N custom ones, read from the query of the page just loaded */
  const rows = [];
  /* optional CI-like fonts (see the header): read once, handed to every page as data */
  const fontB64 = (k) => (process.env[k] ? fs.readFileSync(process.env[k]).toString('base64') : '');
  const FONTS = { regular: fontB64('OFFICE_FONT_FILE'), bold: fontB64('OFFICE_FONT_BOLD'), mono: fontB64('OFFICE_FONT_MONO') };
  if (FONTS.regular) console.log('check:office: forcing the fonts from OFFICE_FONT_FILE' + (FONTS.bold ? ' (+bold)' : '') + (FONTS.mono ? ' (+mono)' : ''));
  const forceFonts = async (w, h) => {
    if (!FONTS.regular) return;
    await ctx.js(`(async()=>{const buf=b=>{const s=atob(b),a=new Uint8Array(s.length);for(let i=0;i<s.length;i++)a[i]=s.charCodeAt(i);return a.buffer;};
      const add=async(b,fam,o)=>{if(!b)return;const f=new FontFace(fam,buf(b),o);await f.load();document.fonts.add(f);};
      await add(${jsLiteral(FONTS.regular)},'CheckSans',{weight:'100 599'});
      await add(${jsLiteral(FONTS.bold || FONTS.regular)},'CheckSans',{weight:'600 900'});
      await add(${jsLiteral(FONTS.mono || FONTS.regular)},'CheckMono',{});
      const st=document.createElement('style');st.textContent='*{font-family:CheckSans!important}.room-path,.mono,.lcell.mono,.folder,code,pre,kbd{font-family:CheckMono!important}';document.head.appendChild(st);})()`);
    /* the layout is cached by size: nudge the window so the office is laid out again with the new font */
    ctx.win.setContentSize(w - 1, h); await must(`innerWidth===${w - 1}`, `the window to be ${w - 1}px wide`);
    ctx.win.setContentSize(w, h); await must(`innerWidth===${w}&&innerHeight===${h}`, `the window to be ${w}x${h}`); await stable(`fonts at ${w}x${h}`);
  };
  /* spec 036 FR-005: the theme under test travels in the page address (theme=, usertheme=); after every load the theme on
     screen must be the one asked for, or the run fails (it once measured Clean Office for every theme). */
  const userTheme = process.env.OFFICE_USER_THEME ? JSON.parse(fs.readFileSync(process.env.OFFICE_USER_THEME, 'utf8')) : null;
  const wantTheme = userTheme ? userTheme.id : (process.env.OFFICE_THEME || '');
  /* spec 077 FR-070: OFFICE_CHARACTERS=<value> (theme, minimalist, cheeky, prehistoric, pirate, monster, royal, rebels, mine) puts who sits at the desks in the address too; checked like the theme */
  const wantChars = /^(theme|minimalist|cheeky|prehistoric|pirate|monster|royal|rebels|mine|pixel)$/.test(process.env.OFFICE_CHARACTERS || '') ? process.env.OFFICE_CHARACTERS : '';
  if (process.env.OFFICE_CHARACTERS && !wantChars) throw new Error('OFFICE_CHARACTERS must be theme, minimalist, cheeky, prehistoric, pirate, monster, royal, rebels, mine or pixel');
  /* spec 102 T226 (FR-267): OFFICE_WORLD=retro or cave (with OFFICE_VIEW=real) draws the arcade or the cave, the worlds behind a flag, in the address like the theme; only a listed value (spec 097 Changes 2026-11-14) */
  const wantWorld = process.env.OFFICE_WORLD === 'retro' || process.env.OFFICE_WORLD === 'cave' ? process.env.OFFICE_WORLD : '';
  if (process.env.OFFICE_WORLD && !wantWorld) throw new Error('OFFICE_WORLD must be retro or cave');
  const expectDark = process.env.CHECK_EXPECT_DARK === '1';
  if (expectDark && !userTheme) throw new Error('CHECK_EXPECT_DARK=1 needs OFFICE_USER_THEME: the dark fixture is a user theme');
  const themeQuery = (wantWorld ? '&worldflags=' + wantWorld + '&world=' + wantWorld : '') + (wantTheme ? '&theme=' + encodeURIComponent(wantTheme) : '') + (userTheme ? '&usertheme=' + encodeURIComponent(JSON.stringify(userTheme)) : '') + (wantChars ? '&characters=' + wantChars : '') + (wantChars === 'mine' ? '&simmine=3' : ''); /* spec 096 FR-072: the simulator's three saved characters */
  if (wantChars) console.log('check:office: characters ' + wantChars);
  let motionShown = false;
  if (wantTheme) console.log('check:office: theme ' + wantTheme + (userTheme ? ' (user theme from ' + path.basename(process.env.OFFICE_USER_THEME) + ')' : ''));
  const load = async (query, w, h) => {
    expectPlaces = 5 + Number((/(?:^|&)simplaces=([0-3])(?:&|$)/.exec(query) || [])[1] || 0);
    const qo = Object.fromEntries(new URLSearchParams(query + themeQuery));
    for (const k of ['sim', 'simfreeze']) if (!(k in qo)) qo[k] = undefined; /* the shared load adds sim=15 and simfreeze=1: this check says what it wants */
    await H.load({ w, h, query: qo, ready: 'fit', settle: false });
    if (wantTheme) {
      try { await ctx.waitFor(`window.THEME&&window.THEME.current().id===${jsLiteral(wantTheme)}`, 5000); } catch (e) { /* reported below */ }
      const on = await ctx.js(`({id:window.THEME.current().id,ui:document.documentElement.dataset.ui||'clean',want:(window.THEME.current().manifest||{}).ui||'clean'})`);
      if (on.id !== wantTheme || on.ui !== on.want) throw new Error(`theme ${wantTheme} was not applied (on screen: ${on.id}, data-ui ${on.ui})`);
      /* spec 102 T226: the check-parallel "dark theme" jobs and ci.yml's theme-shard `dark` load check-dark.json: it must be the dark fixture, on a dark page */
      /* CHECK_EXPECT_DARK=1 (set by check-parallel.js and ci.yml's theme-shard for their dark jobs) demands it whatever the file is called; the name check stays for a hand run */
      if (expectDark || (userTheme && path.basename(process.env.OFFICE_USER_THEME) === 'check-dark.json')) { const bad = await darkFixtureProblem(ctx); if (bad) throw new Error(bad); }
    }
    if (wantChars) {
      try { await ctx.waitFor(`window.THEME.characters()===${jsLiteral(wantChars)}`, 5000); } catch (e) { /* reported below */ }
      const ch = await ctx.js(`window.THEME.characters()`);
      if (ch !== wantChars) throw new Error(`characters ${wantChars} were not applied (on screen: ${ch})`);
      /* Cheeky: the kit drawn must be the crew, and the desk scenes on screen (none when every room is closed) must show it, or the run would measure the theme's own figures */
      if (wantChars === 'cheeky' || wantChars === 'mine' || wantChars === 'pixel') {
        const crewOn = `window.THEME.sceneKit()==='crew'&&(()=>{const sc=[...document.querySelectorAll('#stage svg.scene')].filter(s=>s.getClientRects().length);return !sc.length||sc.some(s=>/\\|crew(\\||$)/.test(s.dataset.sig||''));})()`;
        try { await ctx.waitFor(crewOn, 8000); } catch (e) { /* reported below */ }
        if (!(await ctx.js(crewOn))) throw new Error(`characters ${wantChars}: the desks on screen do not draw the crew kit`);
      }
      if (wantChars === 'pixel') { /* spec 102 T472 (review of #2086): Retro pixel's HD heads overlap no other desk and no other head (calm UI: 15 agents, both sizes, light and dark), on top of this check's own rules; OFFICE_MUTANT=pixelbig draws the desk scenes 3x and must fail here */
        if (process.env.OFFICE_MUTANT === 'pixelbig') await ctx.js(`(()=>{const s=document.createElement('style');s.textContent='#stage .desk svg.scene{transform:scale(3);transform-origin:50% 50%}';document.head.appendChild(s);return 1})()`);
        const heads = await ctx.js(`(()=>{const out=[];let n=0;const desks=[...document.querySelectorAll('#stage .desk')].filter(d=>d.getClientRects().length).map(d=>({d,r:d.getBoundingClientRect()}));const seen=[];const hit=(a,b)=>a.x<b.right-0.5&&b.left<a.r-0.5&&a.y<b.bottom-0.5&&b.top<a.b-0.5;
          for(const im of document.querySelectorAll('#stage .desk svg.crew-head image')){if(!im.getClientRects().length)continue;n++;const h=im.closest('svg.crew-head').getBoundingClientRect(),i=im.getBoundingClientRect(),sc=(im.closest('svg.scene')||im.closest('svg')).getBoundingClientRect(),own=im.closest('.desk');
            const v={x:Math.max(h.left,i.left,sc.left),y:Math.max(h.top,i.top,sc.top),r:Math.min(h.right,i.right,sc.right),b:Math.min(h.bottom,i.bottom,sc.bottom)}; /* the head as drawn: clipped by its own box and its scene */
            if(!/sets\\/retro\\/hd\\//.test(im.getAttribute('href')||''))out.push('not an HD head: '+im.getAttribute('href'));
            for(const o of desks)if(o.d!==own&&!o.d.contains(own)&&!own.contains(o.d)&&hit(v,o.r))out.push('a head over another desk: '+JSON.stringify({head:[v.x,v.y,v.r-v.x,v.b-v.y].map(Math.round),desk:[o.r.left,o.r.top,o.r.width,o.r.height].map(Math.round)}));
            for(const w of seen)if(hit(v,{left:w.x,top:w.y,right:w.r,bottom:w.b}))out.push('two heads overlap');seen.push(v);}
          return {n,out,scenes:[...document.querySelectorAll('#stage .desk svg.scene')].filter(x=>x.getClientRects().length).length};})()`);
        if (heads.scenes && !heads.n) throw new Error('characters pixel: desk scenes on screen but no Retro pixel head on a desk'); /* none when every room is closed */
        if (heads.out.length) throw new Error('characters pixel: ' + heads.out.slice(0, 3).join('; '));
      }
    }
    if (!motionShown) { motionShown = true; console.log('check:office: motion ' + ((await ctx.js(`matchMedia('(prefers-reduced-motion: reduce)').matches`)) ? 'reduced' : 'on')); }
    await forceFonts(w, h);
    await stable('after load');
    /* spec 024: agents go to the lobby after 600 ms and the walk takes about 1 s: wait until somebody is there and nobody is walking */
    try { await ctx.waitFor(`!!document.querySelector('.place.busy:not([data-place="coffee"]):not([data-place="boss"]):not([data-place="bank"])')`, 4000); await ctx.waitFor(`!document.querySelector('.walker.walking')`, 4000); await stable('after the walks'); } catch (e) { /* nobody visits in this layout: the checks below still run */ }
  };
  const measure = async (expanded) => {
    const hook = process.env.OFFICE_TEST_STUCK_WALKER; /* '1': never arrives; 'late': arrives on a lit slot after 1.2 s; 'off', 'moved': see above */
    const hooked = hook === '1' || hook === 'late' || hook === 'off' || hook === 'moved';
    if (hooked) await ctx.js(`(()=>{const l=document.getElementById('walkers');if(!l)return;l.querySelectorAll('.walker[data-stuck]').forEach(x=>x.remove());const e=document.createElement('span');e.className=${jsLiteral(hook === 'off' || hook === 'moved' ? 'walker' : 'walker walking')};e.dataset.stuck='1';e.style.transform='translate(3px,3px)';l.appendChild(e);})()`);
    let arrived = false, nudge = 0;
    return settledPageCheck(ctx, expanded, expectPlaces, async (ms) => {
      if (hook === 'moved' && ms < 1200) await ctx.js(`(()=>{const e=document.querySelector('#walkers .walker[data-stuck]');if(e)e.style.transform='translate('+${jsLiteral(3 + (++nudge % 40))}+'px,3px)';})()`);
      if ((hook === 'late' || hook === 'moved') && !arrived && ms >= 1200) {
        arrived = true;
        await ctx.js(`(()=>{const l=document.getElementById('walkers'),e=l&&l.querySelector('.walker[data-stuck]'),s=document.querySelector('.lobby .slot.on');if(!e)return;if(!s){e.remove();return;}const r=s.getBoundingClientRect(),lr=l.getBoundingClientRect();e.style.transform='translate('+Math.round((r.left+r.right)/2-lr.left)+'px,'+Math.round((r.top+r.bottom)/2-lr.top)+'px)';e.classList.remove('walking');})()`);
      }
    });
  };
  const run = async (label, query, w, h, shot) => {
    await load(query, w, h);
    const res = await measure(false);
    total++;
    const bad = res.problems.length;
    if (bad) { failed++; console.log(`FAIL ${label}: ${res.problems.slice(0, 6).join('; ')}${bad > 6 ? ` (+${bad - 6} more)` : ''}`); }
    rows.push({ label, ...res.info, problems: bad });
    if (shotsDir && shot) await ctx.shot(path.join(shotsDir, `${prefix}-${shot}.png`));
    /* expand the first "+N more" in place and check again (overlap must still be 0) */
    const more = await ctx.js(`(()=>{const m=document.querySelector('#stage .more[aria-expanded="false"]');if(!m)return false;m.click();return true})()`);
    if (more) {
      await must(`!document.querySelector('#stage .more[aria-expanded="false"]')||!!document.querySelector('#stage .more[aria-expanded="true"]')`, 'the "+N more" chip to expand');
      await stable('after expanding +N more');
      const r2 = await measure(true);
      total++;
      if (r2.problems.length) { failed++; console.log(`FAIL ${label} +expanded: ${r2.problems.slice(0, 6).join('; ')}`); }
    }
  };
  /* spec 097 FR-091, FR-050, SC-001, SC-002, SC-004 (OFFICE_VIEW=real): the Real office variant, run alone (check-parallel.js adds it as its own
     job): SIM 12 and 15 (and 15 in one folder, and in 15 folders) at both sizes, chat closed, open, closed again; no overlap of plates, signs, place plates, chips, screens and faces; nothing
     outside the floor; no text under 10.5px; no page overflow; no office scroll at the 15-agent scale; the desk face size (SC-002, a ratchet: 30.5px,
     the 40px target is a KNOWN GAP); every plate, sign and chip readable (4.5:1) at the room's dimmest (70%) and full ambient (FR-050); and flat
     mode requests no Real office file (SC-004). */
  /* spec 102 T276: the arcade is measured only in the Real office view (T226's arcade layout job); the flag itself is T275's */
  if (wantWorld && process.env.OFFICE_VIEW !== 'real') throw new Error('OFFICE_WORLD=' + wantWorld + ' needs OFFICE_VIEW=real: the flat office would be measured, not the arcade');
  if (process.env.OFFICE_VIEW === 'real') {
    await load('sim=15&simfreeze=1', 1440, 900);
    const flatFiles = await ctx.js(`performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/realoffice|\\/shared\\/(lights|realoffice-layout)\\.js/.test(n))`);
    total++;
    if (flatFiles.length || (await ctx.js(`!!window.DurbarRealOffice||!!document.querySelector('.ro')`))) { failed++; console.log('FAIL real: flat mode loaded Real office files: ' + flatFiles.join(', ')); }
    const realCheck = (amb, want, asked, floors, mut) => {
      const P = [], ro = document.querySelector('#stage .ro'), L = window.__durbarSimUi.realLayout();
      if (!ro || !L) return { problems: ['no Real office drawn'], info: {} };
      /* T276: a run that asked for the arcade must have drawn it, or it would pass on the Photo office */
      if (want && (ro.dataset.world !== want || document.documentElement.dataset.world !== want)) return { problems: ['the ' + want + ' world was asked for but not drawn (office world: ' + (ro.dataset.world || 'none') + ', page: ' + (document.documentElement.dataset.world || 'none') + ')'], info: {} };
      /* the world the page drew, read back from the page, against the raw OFFICE_WORLD the person typed (not the script's own derived value): the one query that loads the world is themeQuery */
      if ((asked || 'photo') !== ro.dataset.world) return { problems: ['OFFICE_WORLD asked for ' + (asked || 'photo') + ' but the page drew ' + (ro.dataset.world || 'none')], info: {} };
      if (amb != null) ro.style.setProperty('--ro-amb', String(1 - amb));
      const o = ro.getBoundingClientRect(), fl = document.getElementById('floor').getBoundingClientRect();
      const R = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, r: b.right, b: b.bottom }; };
      const boxes = [];
      const add = (kind, e, r, rid) => { if (e && !e.getClientRects().length) return; boxes.push({ kind, id: e ? (e.dataset.id || e.dataset.place || e.dataset.folder || e.dataset.for || e.textContent.slice(0, 16)) : (rid || ''), r: r || R(e) }); };
      document.querySelectorAll('#stage .ro-plate').forEach((e) => add('plate', e));
      document.querySelectorAll('#stage .ro-sign:not(.ro-stag)').forEach((e) => add('sign', e));
      /* spec 097 FR-038 (delta 2026-11-15, T350, issues 1763 and 1759) and FR-104 (T113, review of PR 1746): the storey tags of the All floors view and the thinking dots over a head are boxes too; a folder sign (every view) and a storey tag must keep clear of the dots, and the dots are measured against nothing else here (they stand over a person by design) */
      document.querySelectorAll('#stage .ro-stag').forEach((e) => add('stag', e));
      /* spec 097 FR-038 (delta 2026-11-19, issue 1759, T369): the dots keep 6 px (DOTS_CLEAR + the sign's 1 px) clear below a sign or a storey tag, not only no overlap: at 3 px they read as touching. Mutant (a test-only edit of the page, OFFICE_MUTANT=dots-close): every dots box moves up 3 px, which still does not overlap but leaves 3 px. */
      if (mut === 'dots-close') document.querySelectorAll('#stage .ro-dots').forEach((e) => { e.style.transform = 'translateY(-3px)'; });
      document.querySelectorAll('#stage .ro-dots').forEach((e) => add('dots', e));
      if (floors) {
        /* spec 097 (issue 1810, T357; review of PR 1811): the cave draws its All floors view as storeys, as Photo does (measured: macOS Apple M4 and Linux under xvfb with DejaVu Sans both draw 3 storeys, 3 tags; no machine has been shown drawing it flat), so the check asserts storeys in every world: a cave that fell back to the flat hall would be a regression, not an accepted outcome. Mutants (a test-only edit of the page, OFFICE_MUTANT): cave-tag drops one tag; cave-flat takes the storeys and tags away (a cave that fell back to flat). */
        if (asked === 'cave' && mut === 'cave-flat' && L.storeys) { L.storeys = null; document.querySelectorAll('#stage .ro-stag, #stage .ro-slab').forEach((e) => e.remove()); }
        if (asked === 'cave' && mut === 'cave-tag' && L.storeys) { const t = document.querySelector('#stage .ro-stag'); if (t) t.remove(); }
        const tags = [...document.querySelectorAll('#stage .ro-stag')];
        if (!L.storeys || L.storeys.length < 2 || tags.length !== L.storeys.length) P.push('the All floors view did not draw its storeys (' + (L.storeys ? L.storeys.length : 0) + ' in the layout, ' + tags.length + ' tags on screen)');
        tags.forEach((e) => { const b = e.querySelector('b'); if (!b || b.scrollWidth > b.clientWidth + 0.5) P.push('storey tag "' + e.textContent.trim() + '" cuts its name'); }); /* the ellipsis is on the <b>, not on the tag's box */
      }
      document.querySelectorAll('#stage .ro-lplate').forEach((e) => add('placeplate', e));
      document.querySelectorAll('#stage .ro-chip').forEach((e) => add('chip', e));
      document.querySelectorAll('#stage .ro-drafttag.on').forEach((e) => add('drafttag', e)); /* spec 097 FR-316 */
      /* spec 102 (issue #1632): in the arcade a Draft tag stays off its cabinet's whole screen box (the glass and the bezel round it), and an empty seat's tag, on the post-it beside the cabinet, off the cabinet too: both boxes are measured against the Draft tag only. Mutant (a source edit): in src/renderer/realoffice.js the `dr:` tag's box, drop the `lay.cabinet && ...` clamp (use `d.away.x - d.away.s / 2` alone), build, run: it must fail "drafttag <id> overlaps cabinet <id>" (and screenbox) on every post-it that stands right of its cabinet */
      let cabs = 0;
      if (want === 'retro') { /* the arcade's cabinets only: the cave has none (`want` is `cave` there, and the cabinet lookup threw on null: spec 097 delta 2026-11-15) */
        document.querySelectorAll('#stage .ro-screen:not(.ro-lmon)').forEach((e) => add('screenbox', e));
        for (const z of L.zones) for (const d of z.desks) { /* every cabinet, not only an empty seat's: a Draft tag of a desk with its person must stay off the cabinet's base too (owner decision 2026-11-18, issue #1632; the person's stand box is measured with it). Mutant (a source edit): in src/renderer/realoffice.js the `dr:` tag, make `side` always null, build, run: it must fail "drafttag <id> overlaps cabinet <id>" on every desk that has a person */
          add('cabinet', document.querySelector('#stage .ro-desk.ro-cab[data-for="' + d.id + '"]'));
          if (!d.away && d.stand) { cabs++; add('figure', null, { x: o.left + d.stand.x, y: o.top + d.stand.y, r: o.left + d.stand.x + d.stand.w, b: o.top + d.stand.y + d.stand.h }, d.id); }
        }
        if (!cabs) P.push('no cabinet with a person was in the checked layout');
      }
      document.querySelectorAll('#stage .ro-away').forEach((e) => add('away', e));
      document.querySelectorAll('#stage .ro-screen .ro-bezel').forEach((e) => add('screen', e));
      for (const z of L.zones) for (const d of z.desks) if (d.person) add('face', null, { x: o.left + d.person.vis.x, y: o.top + d.person.vis.y, r: o.left + d.person.vis.x + d.person.vis.w, b: o.top + d.person.vis.y + Math.min(d.person.vis.h, L.faceH * 1.2) });
      /* spec 097 FR-316 (issue #1511): a lounge seat's person (the picture's box from its top to the plate's top, where the plate stands in front of the lap, less 12% of its width at each side where the picture is empty) is a box for the Draft tag only: the tag must not cover the figure. Mutant (a source edit): in src/renderer/realoffice.js the `dr:` tag's box, drop `d.lounge ? { x: d.screen.x, y: d.screen.y } :`, build, run: it must fail "drafttag Draft overlaps figure <id>" at 12 and 15 agents; second mutant (every seat but the first): `d.lounge ? ` becomes `d.lounge && lay.lounge.desks[0].id === k ? `, it must fail the same label at 15 agents only */
      if (L.lounge) for (const d of L.lounge.desks) if (!document.querySelector('#stage .ro-drafttag.on[data-for="' + d.id + '"]')) P.push('lounge seat ' + d.id + ' has no Draft tag'); /* every seat is drafted by the seeding: the check below would otherwise pass for a seat with no tag */
      if (L.lounge) for (const d of L.lounge.desks) if (d.person) { const p = d.person, m = 0.12 * p.w; add('figure', null, { x: o.left + p.x + m, y: o.top + p.y, r: o.left + p.x + p.w - m, b: o.top + Math.min(p.y + p.h, d.plate.y) }, d.id); }
      /* spec 102 (issue #1632, PR 1756 review): an arcade Draft tag on a note stays within the note's width (it starts at the cabinet's edge, 4 px in; the tag is about 60 px with its border, the note 66): a wider font would push it past the note */
      if (want) for (const t of boxes) if (t.kind === 'drafttag') { const n = boxes.find((x) => x.kind === 'away' && t.r.x >= x.r.x - 0.5 && t.r.x < x.r.r && Math.abs(t.r.b - x.r.y) < 6); if (n && t.r.r > n.r.r + 0.5) P.push(`drafttag ${t.id} is wider than its note (${(t.r.r - t.r.x).toFixed(0)} px, note right edge ${n.r.r.toFixed(0)} < ${t.r.r.toFixed(0)})`); }
      const hit = (a, b) => a.x + 0.5 < b.r && b.x + 0.5 < a.r && a.y + 0.5 < b.b && b.y + 0.5 < a.b;
      for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i], b = boxes[j];
        if (a.kind === 'face' && b.kind === 'face') continue;
        if ((a.kind === 'dots' || b.kind === 'dots') && ![a.kind, b.kind].some((k) => k === 'stag' || k === 'sign')) continue; /* FR-038: a sign never covers the dots, in any view (the dots meet only a sign or a storey tag here; the All floors view's tags: review round 2, issue #1759) */
        if (['figure', 'cabinet', 'screenbox'].some((k) => a.kind === k || b.kind === k) && a.kind !== 'drafttag' && b.kind !== 'drafttag') continue; /* a figure, a cabinet and a screen box are only measured against the Draft tag (the plate stands in front of the lap by design) */
        if ((a.kind === 'dots' || b.kind === 'dots') && [a.kind, b.kind].some((k) => k === 'stag' || k === 'sign')) { /* the dots' clearance below a sign or tag that stands over them: at least 6 px (FR-038) */
          const d = a.kind === 'dots' ? a : b, t = d === a ? b : a;
          if (d.r.x < t.r.r && t.r.x < d.r.r && d.r.y >= t.r.y && d.r.y - t.r.b < 5.5) P.push(`dots ${d.id} are ${(d.r.y - t.r.b).toFixed(1)} px under ${t.kind} ${t.id}, less than the 6 px clear (FR-038)`);
        }
        if (hit(a.r, b.r)) P.push(`${a.kind} ${a.id} overlaps ${b.kind} ${b.id}`);
      }
      for (const b of boxes) if (b.r.x < fl.left - 0.5 || b.r.r > fl.right + 0.5 || b.r.y < o.top - 0.5 || b.r.b > o.bottom + 0.5) P.push(`${b.kind} ${b.id} outside the office`);
      let minFont = 99;
      const walk = (n) => { for (const c of n.childNodes) { if (c.nodeType === 3 && c.textContent.trim()) { const e = c.parentElement; if (e.getClientRects().length) minFont = Math.min(minFont, parseFloat(getComputedStyle(e).fontSize)); } else if (c.nodeType === 1) walk(c); } };
      walk(ro);
      if (minFont < 10.5) P.push(`text at ${minFont}px`);
      document.querySelectorAll('#stage .ro-plate').forEach((e) => { if (e.scrollHeight > e.clientHeight + 1) P.push(`plate ${e.dataset.id} cuts its lines (${e.scrollHeight}>${e.clientHeight})`); });
      /* FR-050: text against its own background, which the lights never touch (chrome is above them) */
      const rgb = (c) => (c.match(/[\d.]+/g) || []).map(Number);
      const lum = ([r, g, b]) => { const f = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
      const bgOf = (e) => { for (let n = e; n; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length >= 3 && (c.length < 4 || c[3] > 0.95)) return c; } return [255, 255, 255]; };
      let minRatio = 99;
      document.querySelectorAll('#stage .ro-plate b, #stage .ro-plate .ro-l2, #stage .ro-sign b, #stage .ro-lplate span, #stage .ro-chip, #stage .ro-newtag.on').forEach((e) => { /* spec 097 FR-238: the New reply tag too */
        if (!e.getClientRects().length) return;
        const a = lum(rgb(getComputedStyle(e).color)), b = lum(bgOf(e)), k = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
        minRatio = Math.min(minRatio, k);
        if (k < 4.5) P.push(`contrast ${k.toFixed(2)} on ${e.className || e.tagName} "${e.textContent.slice(0, 20)}"`);
      });
      /* spec 097 FR-032, FR-044: monitor text: on its own glass, inside it, readable against it; an awake desk's screen is never empty */
      let screens = 0;
      document.querySelectorAll('#stage .ro-stext').forEach((e) => {
        const b = e.getBoundingClientRect(), g = document.elementsFromPoint(b.left + b.width / 2, b.top + b.height / 2).find((x) => x.classList.contains('ro-glass'));
        if (e.classList.contains('off')) { if (e.textContent) P.push('an asleep screen shows text'); return; }
        screens++;
        if (!e.textContent.trim()) P.push(`an empty screen: ${e.className}`);
        if (!g) { P.push('screen text without its glass'); return; }
        const gb = g.getBoundingClientRect();
        if (b.left < gb.left - 1 || b.right > gb.right + 1 || b.top < gb.top - 1 || b.bottom > gb.bottom + 1) P.push('screen text outside its glass');
        const bg = lum(rgb(getComputedStyle(g).backgroundColor));
        e.querySelectorAll('.ro-sl').forEach((r) => { const a = lum(rgb(getComputedStyle(r).color)), k = (Math.max(a, bg) + 0.05) / (Math.min(a, bg) + 0.05); minRatio = Math.min(minRatio, k); if (k < 4.5) P.push(`contrast ${k.toFixed(2)} on screen text "${r.textContent.slice(0, 20)}"`); });
      });
      if (!screens) P.push('no screen text');
      const se = document.scrollingElement;
      if (se.scrollWidth > innerWidth + 1 || se.scrollHeight > innerHeight + 1) P.push('the page overflows');
      if (amb != null) ro.style.removeProperty('--ro-amb');
      return { problems: P, info: { storeys: L.storeys ? L.storeys.length : 0, plates: document.querySelectorAll('#stage .ro-plate').length, face: L.faceH, u: L.u, scroll: L.scroll, minFont, minRatio, drafts: document.querySelectorAll('#stage .ro-drafttag.on').length, seats: L.lounge ? L.lounge.desks.length : 0 } };
    };
    /* simrooms=1: one folder of 15, split over rows (its sign repeats); simrooms=solo: 15 folders, past the exhaustive search */
    /* spec 097 T113 (FR-104, review of PR 1746): the All floors view in the Real office too (`simfloors=1`, the lift's All): 15 agents over three floors, drawn as storeys; the same checks plus no storey tag over a sign, plate, chip, dots or another tag, none cut. */
    for (const [sim, rooms, floors] of [[3, ''], [12, ''], [15, ''], [15, '1'], [15, 'solo'], [15, '', true]]) for (const [w, h] of SIZES) {
      if (!mine()) continue;
      const tag = `real sim${sim}${rooms ? '-rooms' + rooms : ''}${floors ? '-allfloors' : ''}-${w}x${h}`;
      await ctx.js(`localStorage.removeItem('durbar.floor');` + (floors ? `localStorage.setItem('durbar.floorView','all')` : `localStorage.removeItem('durbar.floorView')`)); // the view is read at start (FR-037)
      await load(`sim=${sim}&simfreeze=1&officeview=real${rooms ? '&simrooms=' + rooms : ''}${floors ? '&simfloors=1' : ''}`, w, h);
      if (!(await H.until(`!!document.querySelector('#stage .ro .ro-plate')&&[...document.querySelectorAll('#stage .ro img')].every(i=>i.complete)`, 15000))) { total++; failed++; console.log(`FAIL ${tag}: the Real office was not drawn`); continue; }
      /* OFFICE_FONT: the other fonts of other machines (a CI runner's wider sans broke the chips and plates once): every Real office text in that family, drawn again */
      if (process.env.OFFICE_FONT) {
        const css = '.ro,.ro *{font-family:"' + process.env.OFFICE_FONT.replace(/[^A-Za-z0-9 -]/g, '') + '",sans-serif!important}';
        await ctx.js(`(()=>{const st=document.createElement('style');st.textContent=${jsLiteral(css)};document.head.appendChild(st);window.__durbarSimUi.render();return true})()`);
      }
      if (process.env.OFFICE_ROOM_ORDER === 'reversed') { /* spec 097 FR-353: a saved room order (the folders reversed) is kept in the rows: the same checks, the same floors for the faces */
        await ctx.js(`(()=>{const U=window.__durbarSimUi,ps=[...document.querySelectorAll('#stage .ro-sign')].filter((s)=>s.querySelector('.ro-sc')).map((s)=>U.order.path('room:'+s.dataset.folder)).reverse();U.order.get().rooms=ps;U.render();return ps.length})()`);
      }
      /* spec 097 FR-316 (issue #1149): unsent drafts on four desks (the narrowest plate also has a New reply tag, so both tags sit above it) and on a lounge seat when there is one: the Draft tag's box is checked against plates, tags, faces and screens at every size */
      const order = await ctx.js(`[...document.querySelectorAll('#stage .ro-plate')].filter(p=>p.getClientRects().length).sort((a,b)=>a.getBoundingClientRect().width-b.getBoundingClientRect().width).map(p=>p.dataset.id)`);
      const picks = wantWorld ? order : order.slice(0, 4), /* the arcade drafts every desk (issue #1632: a tag's place depends on the cabinet's side and its note) */ lounge = await ctx.js(`(()=>{const l=window.__durbarSimUi.realLayout().lounge;return l?l.desks.map((d)=>d.id):[]})()`); /* every lounge seat (spec 097 FR-316, issue #1511), not only the first */
      const marks = { narrow: order[0] || null, rest: picks.length - 1, lounge };
      console.log(`  ${tag}: drafts on ${picks.length} desks${lounge.length ? ' and ' + lounge.length + ' lounge seat' + (lounge.length > 1 ? 's ' : ' ') + lounge.join(', ') : ' (no lounge row)'}, New reply on ${marks.narrow}`);
      for (const id of new Set([...picks, ...lounge])) {
        const sel = `#stage .ro-plate[data-id="${id}"]`;
        await ctx.js(`(document.querySelector(${jsLiteral(sel)})||{click(){}}).click()`);
        if (!(await H.until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`, 8000))) continue;
        await ctx.js(`(()=>{const m=document.getElementById('msgInput');m.value='half a prompt';m.dispatchEvent(new Event('input',{bubbles:true}));return 1})()`);
        await ctx.js(`document.getElementById('backBtn').click()`);
        await H.until(`!document.body.classList.contains('panel-open')&&!!document.querySelector('#stage .ro .ro-plate')`, 8000);
      }
      /* a New reply tag on the narrowest plate too (FR-238). unread.mark only sets the mark: nothing draws it, and an unread agent keeps its desk (spec 001 FR-173), so a lounge seat marked here moves to a desk at the NEXT render, which was the chat step's close (CI, Linux, 4 of 4 runs, and 4 of 6 on the Mac). Draw it now (paint) and wait for the tag and for the plates to stop moving, so the baseline below is taken with every seed applied. */
      if (marks.narrow) {
        await ctx.js(`window.__durbarSimUi.unread.mark(${jsLiteral(marks.narrow)})`);
        await ctx.js(`window.__durbarSimUi.paint()`);
        if (!(await H.until(`!!document.querySelector('#stage .ro-newtag.on[data-for]')&&window.__durbarSimUi.settleNow()`, 8000))) { total++; failed++; console.log(`FAIL ${tag}: no New reply tag showed on ${marks.narrow}`); }
      }
      const plateSig = `(async()=>{await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));return [...document.querySelectorAll('#stage .ro-plate')].map(e=>{const r=e.getBoundingClientRect();return e.dataset.id+'@'+Math.round(r.x)+','+Math.round(r.y)}).join(';')})()`;
      for (let prevSig = null, end = Date.now() + 15000; ;) { /* the plates' own positions: stable() reads Open office's rooms and desks, none of which a Real office has */
        const sig = await ctx.js(plateSig);
        if (sig === prevSig) break;
        if (Date.now() > end) throw new Error(`timed out after 15000 ms waiting for the plates to settle (${tag} with drafts)`);
        prevSig = sig;
        await sleep(50);
      }
      if (!(await H.until(`document.querySelectorAll('#stage .ro-drafttag.on').length>=${jsLiteral(Math.min(picks.length, 2))}`, 8000))) { total++; failed++; console.log(`FAIL ${tag}: no Draft tag showed for the drafted desks (${JSON.stringify(marks)})`); }
      /* the seeding opened and closed chats, which takes wall-clock time: a visit that was waiting for its debounce or dwell starts or ends on its own and re-flows the office (CI, Linux, 4 of 4 runs). Seeds are all applied here; wait until nothing is about to start or end, then take the baseline. */
      if (!(await H.until(`window.__durbarSimUi.visitsSettled()&&window.__durbarSimUi.settleNow()`, 15000))) { total++; failed++; console.log(`FAIL ${tag}: the office did not settle after the drafts were seeded`); continue; }
      await stable(tag + ' with drafts');
      for (const [step, amb] of [['closed', 0.7], ['closed', 1]]) {
        const res = await ctx.js(`(${realCheck.toString()})(${amb},${jsLiteral(wantWorld)},${jsLiteral(process.env.OFFICE_WORLD || '')},${jsLiteral(!!floors)},${jsLiteral(process.env.OFFICE_MUTANT || '')})`);
        if (amb === 1 && res.info.seats) console.log(`  ${tag}: ${res.info.seats} lounge seat${res.info.seats > 1 ? 's' : ''}, each with its Draft tag measured against its own figure`);
        if (!res.info.drafts) res.problems.push('no Draft tag was in the checked layout');
        total++;
        if (sim === 15 && res.info.scroll) res.problems.push('the office scrolls at the 15-agent scale');
        const ratchet = 30.5; /* the cave too (spec 097 FR-308, delta 2026-11-15): its helper strip is not drawn where it would take the face under 30.5 px (world.json `minFace`) */
        if (sim === 15 && !rooms && res.info.face < ratchet) res.problems.push(`desk face ${res.info.face.toFixed(1)}px (ratchet ${ratchet.toFixed(1)}px, lowered 2026-11-01 for a room that stays still; SC-002 target 40px is a KNOWN GAP)`);
        if (res.problems.length) { failed++; console.log(`FAIL ${tag} ${step} ambient ${amb}: ${res.problems.slice(0, 12).join('; ')}`); }
        rows.push({ label: `${tag} ${step} ambient ${amb}`, d: 'real', h: '-', rooms: '-', plates: res.info.plates, desks: res.info.plates, stageH: Math.round(res.info.u || 0), floorH: 0, minFont: res.info.minFont, problems: res.problems.length });
        console.log(`  ${tag}:${res.info.outcome ? ' outcome: ' + res.info.outcome + ',' : ''} face ${res.info.face ? res.info.face.toFixed(1) : '?'}px, u ${res.info.u ? res.info.u.toFixed(0) : '?'}, contrast >= ${res.info.minRatio ? res.info.minRatio.toFixed(2) : '?'}`);
      }
      /* OFFICE_SHOTS only (spec 102 T281): the draft seeding leaves the last plate hovered and focused, and its tooltip covers cabinets in the picture; take the pointer and the focus away first (the checks above are done) */
      if (shotsDir) {
        await H.pointerOff('#stage', '.ro-plate, .ro-screen, .ro-desk'); /* the real pointer rests mid-window under xvfb, on a plate (its tooltip covered cabinets in the 1280x800 picture, PR 1756 review): move it off first */
        await H.calm({ blur: true });
        if (process.env.OFFICE_MUTANT === 'tooltip') await ctx.js(`(()=>{const p=document.querySelector('#stage .ro-plate');p.dispatchEvent(new PointerEvent('pointerover',{bubbles:true,pointerType:'mouse'}))})()`), await ctx.sleep(1200); /* the hover card opens after its delay */ /* test only: a plate hovered again after the pointer left (a mutant of the assert below: it must fail "a tooltip is showing in the picture"; the assert watches the app tooltip and the hover card #roZoom) */
        if (!(await H.until(`!document.querySelector('#appTip:not([hidden]), #roZoom')`, 3000))) { total++; failed++; console.log(`FAIL ${tag}: a tooltip is showing in the picture`); }
        await ctx.sleep(300); await ctx.shot(path.join(shotsDir, `${prefix}-${tag.replace(/ /g, '-')}.png`));
      }
      /* (a plate other than the one with the New reply tag: opening that chat reads the reply, and a read finished agent moves to the lounge) chat open: the chat takes the window (spec 001: body.panel-open hides the office); the page must not overflow, and closing it draws the same office */
      const before = await ctx.js(`[...document.querySelectorAll('#stage .ro-plate')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)}).join(';')`);
      await ctx.js(`document.querySelector('#stage .ro-plate'+${jsLiteral(marks.narrow ? ':not([data-id="' + marks.narrow + '"])' : '')}).click()`);
      const open = await H.until(`document.body.classList.contains('panel-open')`, 8000);
      const of = await ctx.js(`(()=>{const se=document.scrollingElement;return se.scrollWidth>innerWidth+1||se.scrollHeight>innerHeight+1})()`);
      await ctx.js(`document.getElementById('backBtn').click()`);
      const back = await H.until(`!document.body.classList.contains('panel-open')&&!!document.querySelector('#stage .ro .ro-plate')`, 8000);
      await stable(tag + ' after the chat');
      const after = await ctx.js(`[...document.querySelectorAll('#stage .ro-plate')].map(e=>{const r=e.getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)}).join(';')`);
      total++;
      const P2 = [];
      if (!open) P2.push('the chat did not open from a plate'); if (of) P2.push('the page overflows with the chat open'); if (!back) P2.push('the office did not come back');
      if (before !== after) P2.push('the office moved after the chat was closed');
      if (P2.length) { failed++; console.log(`FAIL ${tag} chat: ${P2.join('; ')}`); }
      rows.push({ label: `${tag} chat open/closed`, d: 'real', h: '-', rooms: '-', plates: '-', desks: '-', stageH: 0, floorH: 0, minFont: '-', problems: P2.length });
    }
    console.log('\nlayout summary (Real office):');
    rows.forEach((r) => console.log(`  ${r.problems ? 'FAIL' : 'ok  '} ${r.label.padEnd(60)} plates=${r.plates} minFont=${r.minFont}`));
    console.log(`\noffice check (Real office): ${total - failed}/${total} checks passed, ${failed} failed`);
    if (failed) { process.exitCode = 1; fs.writeFileSync(process.env.OFFICE_FAIL_MARKER || path.join(os.tmpdir(), 'durbar-office-check.fail'), String(failed)); }
    return;
  }
  for (const sim of SIMS) {
    for (const [w, h] of SIZES) {
      if (!mine()) continue;
      const base = `sim=${sim}&simfreeze=1`;
      await load(base, w, h);
      /* spec 033 FR-007: with only the Ground floor the top bar is as before (no Floors button) */
      total++;
      if (!(await ctx.js(`document.getElementById('floorsBtn').hidden`))) { failed++; console.log(`FAIL sim${sim}-${w}x${h}: Floors button shown with one floor`); }
      const themeTag = (process.env.OFFICE_THEME ? process.env.OFFICE_THEME + ' ' : '') + (wantChars ? wantChars + ' ' : '');
      const tag = `${themeTag}sim${sim}-${w}x${h}`;
      await run(tag, base, w, h, `${tag}-office`);
    }
  }
  /* spec 024 FR-026: the same base cases with three custom places (24-character names in the real run of shots-024-custom.js; the simulator seeds
     Database, Ticket desk and a 24-character name) so the lobby has 8 tiles. */
  for (const sim of SIMS) {
    for (const [w, h] of SIZES) {
      if (!mine()) continue;
      const base = `sim=${sim}&simfreeze=1&simplaces=3`;
      await run(`places3 sim${sim}-${w}x${h}`, base, w, h, `places3 sim${sim}-${w}x${h}-office`);
    }
  }
  /* spec 059 FR-016 (SC-005): every main agent carries a 60-character user name, both sizes; the run fails when no card shows one. sim 3 is the full layout (FR-019: the URL-like name must stay in its 164px card) */
  for (const [w, h] of SIZES) {
    for (const sim of [3, 12, 15]) {
      if (!mine()) continue;
      await run(`long names sim${sim}-${w}x${h}`, `sim=${sim}&simfreeze=1&simnames=long${sim === 3 ? '&density=full' : ''}`, w, h, sim === 15 ? `names-sim15-${w}x${h}` : '');
      const shown = await ctx.js(`[...document.querySelectorAll('#stage .desk .name')].some((n)=>n.textContent.length>=50)`);
      total++;
      if (!shown) { failed++; console.log(`FAIL long names sim${sim}-${w}x${h}: no long name on any card`); }
      /* spec 059 FR-019 (issue #536): one name is a single URL-like token; no card name may leave its card (checked on the card, on its own box, and by scrollWidth) */
      const stray = await ctx.js(`[...document.querySelectorAll('#stage .desk .name')].filter((n)=>{const c=n.closest('.desk').getBoundingClientRect(),b=n.getBoundingClientRect();return b.right>c.right+0.5||b.left<c.left-0.5||(n.matches('.who .name')&&(n.scrollWidth>n.clientWidth+1||b.height>2*parseFloat(getComputedStyle(n).lineHeight)+1));}).map((n)=>n.textContent.slice(0,30))`);
      const url = await ctx.js(`[...document.querySelectorAll('#stage .desk .name')].some((n)=>n.textContent.includes('https://example.invalid/'))`);
      total++;
      if (!url) { failed++; console.log(`FAIL long names sim${sim}-${w}x${h}: no URL-like name on any card`); }
      else if (stray.length) { failed++; console.log(`FAIL long names sim${sim}-${w}x${h}: name leaves its card: ${JSON.stringify(stray)}`); }
    }
  }
  /* spec 001/002 deltas 2026-10-18 (issue #126): main agents with session titles (one long enough to be ellipsized), both sizes;
     the run fails when no title reached a card, so it cannot pass on a page without titles */
  for (const [w, h] of SIZES) {
    for (const sim of [12, 15]) {
      if (!mine()) continue;
      await run(`titles sim${sim}-${w}x${h}`, `sim=${sim}&simfreeze=1&simtitles=1`, w, h, sim === 15 ? `titles-sim15-${w}x${h}` : '');
      const shown = await ctx.js(`[...document.querySelectorAll('#stage .desk .name')].some((n)=>n.textContent==='Fix login bug')`);
      total++;
      if (!shown) { failed++; console.log(`FAIL titles sim${sim}-${w}x${h}: no session title on any card`); }
    }
  }
  /* spec 001 delta 2026-10-26 (issue #451): a session resumed from Previous sessions whose runtime title is long, with a bracketed URL-like token
     (simnames=long). Its card keeps the title inside the card on at most 2 lines, desks of one row have one height, and the card's own line
     does not repeat the title. Forced `full` (3 agents, the layout of the report) and the 15-agent layout, both sizes. Waits with `waitFor`. */
  for (const [w, h] of SIZES) {
    for (const [sim, dens] of [[3, '&density=full'], [15, '']]) {
      if (!mineIn('resumed')) continue;
      const tag = `resumed title sim${sim}-${w}x${h}`;
      await load(`sim=${sim}&simfreeze=1&simnames=long${dens}`, w, h);
      const ok = async (expr, ms = 8000) => ctx.waitFor(expr, ms);
      await ctx.js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.info&&x.info.cwd==='~/work/mcp-swiss');const d=a&&document.querySelector('#stage .desk[data-id='+JSON.stringify(a.id)+']');if(d)d.click();})()`); /* the simulator keeps earlier sessions in mcp-swiss */
      await ok(`!!document.getElementById('prevBtn')&&!document.getElementById('prevBtn').hidden`);
      if (!(await ctx.js(`!!document.querySelector('#prev .prev-row')`))) await ctx.js(`document.getElementById('prevBtn').click()`);
      await ok(`document.querySelector('#prevLists [data-pv="resume"]')`);
      await ctx.js(`document.querySelector('#prevLists [data-pv="resume"]').click()`);
      await ok(`window.__durbarSimUi.agents().some(a=>/^Resumed/.test(a.task||'')&&a.name.startsWith('Why is the lookup slow?'))`);
      await ctx.js(`document.getElementById('backBtn').click()`);
      await ok(`!document.body.classList.contains('panel-open')`);
      const q = `(()=>{const a=window.__durbarSimUi.agents().find(x=>/^Resumed/.test(x.task||''));const d=a&&document.querySelector('#stage .desk[data-id='+JSON.stringify(a.id)+']');if(!d)return null;
        const c=d.getBoundingClientRect(),n=d.querySelector('.name'),b=n.getBoundingClientRect(),lh=parseFloat(getComputedStyle(n).lineHeight);
        const same=[...document.querySelectorAll('#stage .desk[data-id]')].filter(x=>!x.matches('.helper')&&Math.abs(x.getBoundingClientRect().top-c.top)<2&&x.closest('.room')===d.closest('.room'));
        const raw=same.map(x=>{const nn=x.querySelector('.name'),l=nn?Math.round(nn.getBoundingClientRect().height/parseFloat(getComputedStyle(nn).lineHeight)):0;return x.getBoundingClientRect().height.toFixed(2)+'px/'+l+'l';});
        return {name:n.textContent,lines:Math.round(b.height/lh),out:b.right>c.right+0.5||b.left<c.left-0.5,scroll:n.matches('.who .name')&&n.scrollWidth>n.clientWidth+1,heights:[...new Set(same.map(x=>Math.round(x.getBoundingClientRect().height)))],raw,task:a.task,tip:!!(n.title||d.title||d.getAttribute('aria-label')),text:d.innerText};})()`;
      /* wait for the resumed desk to carry its (long) title, then read once (FR-048b: a condition wait, not a polling loop of a measurement) */
      await ok(`(()=>{const a=window.__durbarSimUi.agents().find(x=>/^Resumed/.test(x.task||''));const d=a&&document.querySelector('#stage .desk[data-id='+JSON.stringify(a.id)+']');const n=d&&d.querySelector('.name');return !!n&&n.textContent.startsWith('Why is the lookup slow?');})()`);
      const r = await ctx.js(q);
      total++;
      if (!r) { failed++; console.log(`FAIL ${tag}: the resumed desk is not in the office`); continue; }
      const bad = [];
      if (r.out || r.scroll) bad.push('the title leaves its card');
      if (r.lines > 2) bad.push(`the title takes ${r.lines} lines`);
      if (r.heights.length > 1) bad.push(`desks of its row differ in height: ${r.heights} (unrounded height/title lines: ${r.raw.join(', ')})`);
      if (!r.tip) bad.push('no full title in a tooltip or the accessible name');
      if (/lookup slow/i.test(r.task) || (r.text.match(/Why is the lookup slow/g) || []).length > 1) bad.push(`the line repeats the title: ${r.task}`);
      if (bad.length) { failed++; console.log(`FAIL ${tag}: ${bad.join('; ')}`); }
    }
  }
  /* spec 001 FR-179 (review on PR 797): in the demo the room headers have no ⋯ menu, so no part may give way (nothing would hold it); the cost may (it is in the
     name's tooltip). pageCheck still runs: the name minimum and the pencil rules (the demo has no pencil either) hold where the layout allows it. */
  const DEMO_NARROW_STEPS = [164, 148, 132, 116, 100];
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    await load('sim=15&simfreeze=1&simfloors=1&simsched=1', w, h);
    await ctx.js(`(()=>{const t=document.getElementById('demoToggle');t.checked=true;t.dispatchEvent(new Event('change'));})()`);
    await must(`document.querySelectorAll('#stage .room-head').length>0`, 'the demo office to show room headers');
    await stable('demo office');
    const res0 = await measure(false);
    const tag = `demo ${w}x${h}`;
    /* the case would be vacuous with roomy headers (nothing has to give way): narrow every header, refit, and require that some header really had to give way */
    /* issue 1285: how narrow is "narrow" depends on the theme (a user theme's pixel font holds 164px with no part giving way), so narrow in steps until one gives way */
    let squeezed = 0;
    for (const maxW of DEMO_NARROW_STEPS) {
      await ctx.js(`(()=>{let st=document.getElementById('demoNarrow');if(!st){st=document.createElement('style');st.id='demoNarrow';document.head.append(st);}st.textContent='#stage .room-head{max-width:'+${jsLiteral(maxW)}+'px}';window.DurbarFit();})()`);
      await must(`getComputedStyle(document.querySelector('#stage .room-head')).maxWidth===${jsLiteral(maxW + 'px')}`, 'the narrowed headers to apply');
      await stable('narrowed headers');
      /* headers that had to give way: the cost is the only part allowed to (it is in the name's tooltip); none gave way means the narrowing proved nothing */
      squeezed = await ctx.js(`[...document.querySelectorAll('#stage .room-head')].filter(hd=>!hd.querySelector('.room-more')&&hd.classList.contains('no-aiu')).length`);
      if (squeezed) break;
    }
    total++;
    if (!squeezed) { failed++; console.log(`FAIL ${tag}: narrowing the headers made none give way (not even the cost), so the case proves nothing`); }
    const res = res0; total++;
    res.problems = res.problems.filter((p) => !/lobby/i.test(p)); /* the demo office has no lobby */
    const lost = await ctx.js(`[...document.querySelectorAll('#stage .room-head')].filter(h=>!h.querySelector('.room-more')&&/\\bno-(ren|sched|mcp|floor)\\b/.test(h.className)).map(h=>h.querySelector('.room-name').textContent+': '+h.className)`);
    const heads = await ctx.js(`document.querySelectorAll('#stage .room-head').length`);
    if (res.problems.length || lost.length || !heads) { failed++; console.log(`FAIL ${tag}: ${(heads ? res.problems.concat(lost.map((x) => 'a part gave way without a ⋯ menu: ' + x)) : ['no room header in the demo']).slice(0, 6).join('; ')}`); }
    rows.push({ label: tag, ...res.info, problems: res.problems.length });
    await ctx.js(`(async()=>{const n=document.getElementById('demoNarrow');if(n)n.remove();const t=document.getElementById('demoToggle');t.checked=false;t.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,300));})()`);
  }
  /* spec 033: floors on/off (3, 2 and 1 floors on), both sizes */
  for (const [w, h] of SIZES) {
    if (!mineIn('floors')) continue;
    const cases = [
      ['3 floors on', 'sim=15&simfreeze=1&simfloors=1', true],
      ['2 floors on', 'sim=15&simfreeze=1&simfloors=1&floorsoff=Personal', true],
      ['1 floor on', 'sim=15&simfreeze=1&simfloors=1&floorsoff=Personal,Client%20A', false],
      ['3 floors on', 'sim=15&simfreeze=1&simfloors=1', true],
      ['2 floors on', 'sim=15&simfreeze=1&simfloors=1&floorsoff=Client%20A', true],
      ['40-char floor name', 'sim=15&simfreeze=1&simfloors=1', true, 'long'],
      /* spec 024 FR-026 with spec 033: floors on and three custom places together (8 lobby tiles); same assertions as every other case (pageCheck + floorsCheck) */
      ['3 floors on, 3 custom places', 'sim=15&simfreeze=1&simfloors=1&simplaces=3', true],
      ['2 floors on, 3 custom places', 'sim=15&simfreeze=1&simfloors=1&simplaces=3&floorsoff=Personal', true],
      ['1 floor on, 3 custom places', 'sim=15&simfreeze=1&simfloors=1&simplaces=3&floorsoff=Personal,Client%20A', false],
      /* spec 001 FR-179 (issue #788): schedule and MCP chips next to a floor tag, one agent per folder (one-desk rooms): the name keeps its minimum, the pencil is never over it, what gave way is in the ⋯ menu */
      ['3 floors on, schedules', 'sim=15&simfreeze=1&simfloors=1&simsched=1', true],
      ['2 floors on, schedules, one desk per room', 'sim=15&simfreeze=1&simfloors=1&simsched=1&simrooms=solo&floorsoff=Personal', true],
      ['3 floors on, schedules, long names', 'sim=15&simfreeze=1&simfloors=1&simsched=1&simnames=long', true],
    ];
    for (const [label, q, tags, extra] of cases) {
      const tag = `floors ${w}x${h} ${label}`;
      if (extra === 'long') {
        /* rename Client A to the longest allowed name through the panel and its dialog, then check the office again */
        await ctx.js(`localStorage.removeItem('durbar.floor')`); // start on the first floor
        await load(q, w, h);
        await ctx.js(`document.getElementById('floorsBtn').click()`);
        await must(`!document.getElementById('floorsPop').hidden`, 'the Floors panel to open');
        await ctx.js(`document.querySelector('#floorsPop [data-fl="rename"][data-floor="f-clienta0"]').click()`);
        await must(`!!document.getElementById('mdIn')`, 'the rename dialog to open');
        await ctx.js(`(()=>{document.getElementById('mdIn').value='Client A with a very long floor name 40!';[...document.querySelectorAll('#modeDlg .btn')].find(b=>b.textContent==='Rename').click();})()`);
        await must(`!document.getElementById('modeDlg')`, 'the rename dialog to close');
        if (await ctx.js(`!document.getElementById('floorsPop').hidden`)) await ctx.js(`document.getElementById('floorsBtn').click()`);
        await must(`document.getElementById('floorsPop').hidden`, 'the Floors panel to close');
        await stable('after renaming the floor');
        /* spec 092: the office shows one floor at a time: go to the floor that was renamed (Client A, the second one) with PageUp, so its long name is on screen */
        await ctx.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'PageUp',bubbles:true,cancelable:true}))`);
        try { await ctx.waitFor(`[...document.querySelectorAll('#stage .floor-tag')].some(t=>t.textContent.length===40)`, 5000); } catch (e) { /* reported below */ }
        await stable('on the renamed floor');
        const r1 = await measure(false); total++;
        if (r1.problems.length) { failed++; console.log(`FAIL ${tag}: ${r1.problems.slice(0, 6).join('; ')}`); }
        const named = await ctx.js(`[...document.querySelectorAll('#stage .floor-tag')].some(t=>t.textContent.length===40)`);
        if (!named) { failed++; console.log(`FAIL ${tag}: the 40-character name is not on a tag`); }
        rows.push({ label: tag, ...r1.info, problems: r1.problems.length });
        if (shotsDir) await ctx.shot(path.join(shotsDir, `${prefix}-floors-${w}x${h}-long-name.png`));
      } else await run(tag, q, w, h, shotsDir ? `floors-${w}x${h}-${label.replace(/[^a-z0-9]+/gi, '-')}` : '');
      const fp = await ctx.js(`(${floorsCheck.toString()})(${tags})`);
      total++;
      if (fp.length) { failed++; console.log(`FAIL ${tag}: ${fp.slice(0, 6).join('; ')}`); }
      /* what gave way in a header is in that folder's ⋯ menu (spec 001 FR-179) */
      const gave = await ctx.js(`(()=>{const out=[];document.querySelectorAll('#stage .room-head').forEach(h=>{const need=[['no-sched','Schedules'],['no-mcp','MCP extras'],['no-floor','Move to floor'],['no-aiu','Cost']].filter(([c])=>h.classList.contains(c)).map(x=>x[1]);const m=h.querySelector('[data-foldermenu]');if(need.length&&m)out.push({id:m.dataset.foldermenu,need});});return out;})()`);
      for (const g of gave.slice(0, 2)) {
        await ctx.js(`document.querySelector('#stage [data-foldermenu="'+CSS.escape(${jsLiteral(g.id)})+'"]').click()`);
        await must(`!!document.querySelector('#modeMenu [role=menuitem] b')`, `the folder menu of ${g.id} to open`);
        const have = await ctx.js(`[...document.querySelectorAll('#modeMenu [role=menuitem] b')].map(b=>b.textContent)`);
        total++;
        const missing = g.need.filter((x) => !have.some((t) => t.startsWith(x)));
        if (missing.length) { failed++; console.log(`FAIL ${tag}: the folder menu of ${g.id} lacks ${missing.join(', ')} (it gave way in the header)`); }
        await ctx.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));(document.getElementById('modeMenu')||{remove(){}}).remove()`);
      }
      if (gave.length) console.log(`check:office: ${tag}: chips gave way in ${gave.length} header(s)`);
      if (/floorsoff=Personal(&|$)/.test(q)) {
        const ap = await ctx.js(`(${offAttentionCheck.toString()})()`);
        total++;
        if (ap.length) { failed++; console.log(`FAIL ${tag} off-floor attention: ${ap.join('; ')}`); }
      }
    }
  }
  /* spec 092 FR-001, FR-002, SC-001 (phase 1, floor screens): with two or more floors on the office shows one floor at a time, so every floor screen is checked
     like any other office: 15 agents spread over three floors, and all 15 on one floor (the other floors empty), each floor reached with PageUp, both sizes.
     The density is chosen per floor screen, so the 15-agent rule has to hold on each of them. The single-floor cases above are unchanged (SC-006). */
  for (const [w, h] of SIZES) {
    if (!mineScreens()) continue;
    const REF_CASES = ['3 floors, 15 agents spread', '3 floors, all 15 agents on the Ground floor', '3 floors, one desk per room']; /* cases whose floors are each compared with the same agents as the whole office */
    const screens = [
      ['3 floors, 15 agents spread', 'sim=15&simfreeze=1&simfloors=1'],
      ['3 floors, all 15 agents on the Ground floor', 'sim=15&simfreeze=1&simfloors=ground'],
      ['2 floors on', 'sim=15&simfreeze=1&simfloors=1&floorsoff=Client%20A'],
      ['3 floors, 3 custom places', 'sim=15&simfreeze=1&simfloors=1&simplaces=3'],
      ['3 floors, schedules, long names', 'sim=15&simfreeze=1&simfloors=1&simsched=1&simnames=long'],
      ['3 floors, one desk per room', 'sim=15&simfreeze=1&simfloors=1&simrooms=solo'],
    ];
    for (const [label, q] of screens) {
      await ctx.js(`localStorage.removeItem('durbar.floor')`); // start on the first floor that is on
      await load(q, w, h);
      const perFloor = []; /* what each floor screen chose, to compare with the same agents as the whole office (below) */
      const names = await ctx.js(`(()=>{const p=document.getElementById('floorsPop'),was=p.hidden;if(was)document.getElementById('floorsBtn').click();const n=[...p.querySelectorAll('[data-fl="on"]')].filter(b=>b.getAttribute('aria-checked')==='true').map(b=>b.getAttribute('aria-label').split(': ')[0]);if(was)document.getElementById('floorsBtn').click();return n;})()`);
      const on = Number((await ctx.js(`document.getElementById('floorsBtn').textContent.trim()`)).split('/')[0]);
      total++;
      if (!(on >= 2)) { failed++; console.log(`FAIL floor screens ${w}x${h} ${label}: precondition: two or more floors on, got ${on}`); continue; }
      for (let i = 0; i < on; i++) {
        const tag = `floor screen ${i + 1}/${on} ${w}x${h} ${label}`;
        if (i > 0) {
          const was = await ctx.js(`localStorage.getItem('durbar.floor')`);
          await ctx.js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'PageUp',bubbles:true,cancelable:true}))`);
          try { await ctx.waitFor(`localStorage.getItem('durbar.floor')!==${jsLiteral(was)}`, 5000); } catch (e) { failed++; total++; console.log(`FAIL ${tag}: PageUp did not change the floor`); break; }
          await stable(`${tag} after PageUp`);
        }
        const res = await measure(false);
        total++;
        const fp = await ctx.js(`(${floorsCheck.toString()})(true)`);
        const bad = res.problems.concat(fp);
        if (bad.length) { failed++; console.log(`FAIL ${tag}: ${bad.slice(0, 6).join('; ')}${bad.length > 6 ? ` (+${bad.length - 6} more)` : ''}`); }
        const shown = await ctx.js(`({desks:[...document.querySelectorAll('#stage .desk[data-id]')].filter(d=>!d.closest('.helpers')).length,empty:!!document.querySelector('#stage .floor-empty'),fit:document.getElementById('stage').dataset.fit})`);
        rows.push({ label: tag, ...res.info, problems: bad.length });
        /* the layout input of this floor screen without the floor tag: the tag is a header part the layout search holds (spec 001 FR-179), and how much width it
           costs depends on the font (Windows fonts are wider), so the comparison below hides it and lays the screen out again; the tag's own cost is not what is compared */
        let tagless = null;
        if (REF_CASES.includes(label) && res.info.desks > 0) {
          await ctx.js(`(()=>{const st=document.createElement('style');st.id='noFloorTag';st.textContent='.floor-tag{display:none!important}#lift{display:none!important}';document.head.append(st);window.__durbarSimUi.render();})()`);
          let prev = '', now = '';
          /* a bounded poll for the same value twice (not a fixed pause) */
          for (let k = 0; k < 40; k++) { await sleep(150); now = await ctx.js(`(()=>{const s=document.getElementById('stage');return s.dataset.d+'/'+s.dataset.h+'/'+s.querySelectorAll('.desk').length+'/'+(document.querySelector('#stage .floor-tag')?document.querySelector('#stage .floor-tag').getClientRects().length:0)})()`); if (now === prev && now.endsWith('/0')) break; prev = now; }
          const [td, th] = now.split('/'); tagless = { d: td, h: th };
          await ctx.js(`document.getElementById('noFloorTag').remove();window.__durbarSimUi.render();`);
        }
        perFloor.push({ name: await ctx.js(`(document.querySelector('#stage .room-head .floor-tag')||{}).textContent||''`), d: res.info.d, h: res.info.h, desks: res.info.desks, tagless });
        if (shotsDir) await ctx.shot(path.join(shotsDir, `${prefix}-screen-${w}x${h}-${label.replace(/[^a-z0-9]+/gi, '-')}-${i + 1}.png`));
        total++;
        if (!shown.desks && !shown.empty) { failed++; console.log(`FAIL ${tag}: neither desks nor the empty-floor line`); }
      }
      /* FR-002: the density is chosen per floor screen, from that floor's agents alone. The same agents as the whole office (every other floor off: the
         ordinary single-floor office) must get the same density and helper level; a density taken from all floors would show up here as a poorer one. */
      if (!REF_CASES.includes(label)) continue;
      for (const f of perFloor.filter((x) => x.desks > 0 && x.name)) {
        const others = names.filter((n) => n !== f.name);
        await ctx.js(`localStorage.removeItem('durbar.floor')`);
        await load(q.replace(/&floorsoff=[^&]*/, '') + '&floorsoff=' + encodeURIComponent(others.join(',')), w, h);
        const nameList = await ctx.js(`[...new Set([...document.querySelectorAll('#stage .room-head .floor-tag')].map(t=>t.textContent.trim()))]`);
        const ref = await ctx.js(`({d:document.getElementById('stage').dataset.d,h:document.getElementById('stage').dataset.h,desks:document.querySelectorAll('#stage .desk').length})`);
        total++;
        const same = f.tagless && ref.d === f.tagless.d && ref.h === f.tagless.h;
        console.log(`check:office: FR-008 floor screen ${f.name} ${w}x${h} ${label}: ${f.d}/h${f.h} with the lift panel, ${ref.d}/h${ref.h} for the same agents alone (no lift, no tag)`);
        if (nameList.length || ref.desks !== f.desks || !same) { failed++; console.log(`FAIL floor screen ${f.name} ${w}x${h} ${label}: density ${f.d}/h${f.h} (${f.tagless && f.tagless.d}/h${f.tagless && f.tagless.h} without the floor tag) with ${f.desks} desks, but the same agents as the whole office get ${ref.d}/h${ref.h} with ${ref.desks} (tags ${nameList.length})`); }
      }
    }
  }
  /* spec 092 FR-033, SC-008 (T046): the All floors view (the lift's All button) shows every floor that is on in one screen with one density, as before
     phase 1, and the 15-agent rule must hold there for all floors together with the lift panel's width taken out of the office area: 15 agents over
     three floors and all 15 on one of three floors, both sizes, the same checks as every office (pageCheck, floor tags on every header). The density
     without the panel (the pre-092 measure) is laid out again with the panel hidden and printed beside it, so the panel's cost is a number. */
  for (const [w, h] of SIZES) {
    if (!mineIn('allfloors')) continue;
    for (const [label, q] of [['3 floors, 15 agents spread', 'sim=15&simfreeze=1&simfloors=1'], ['3 floors, all 15 agents on the Ground floor', 'sim=15&simfreeze=1&simfloors=ground']]) {
      const tag = `all floors ${w}x${h} ${label}`;
      await ctx.js(`localStorage.removeItem('durbar.floor');localStorage.setItem('durbar.floorView','all')`); // the view is read at start (FR-037)
      await load(q, w, h);
      const pre = await ctx.js(`(()=>{const l=document.getElementById('lift'),a=l&&l.querySelector('[data-lift="*all"]');return {lift:l&&!l.hidden?l.offsetWidth:0,all:a?a.getAttribute('aria-current'):null,
        desks:[...document.querySelectorAll('#stage .desk[data-id]')].filter(d=>!d.closest('.helpers')).length,tags:[...new Set([...document.querySelectorAll('#stage .room-head .floor-tag')].map(t=>t.textContent.trim()))].length};})()`);
      const res = await measure(false);
      total++;
      const fp = await ctx.js(`(${floorsCheck.toString()})(true)`);
      const bad = res.problems.concat(fp);
      if (!pre.lift) bad.push('the lift panel is not shown');
      if (pre.all !== 'true') bad.push('All is not the view shown (aria-current)');
      if (pre.desks !== 15) bad.push(`${pre.desks} desks drawn, not the whole building's 15`);
      if (q.includes('simfloors=1') && pre.tags < 3) bad.push(`floor tags of ${pre.tags} floor(s), not all three`);
      await ctx.js(`(()=>{const st=document.createElement('style');st.id='noLift';st.textContent='#lift{display:none!important}';document.head.append(st);window.__durbarSimUi.render();})()`);
      let prev = '', now = '';
      /* a bounded poll for the same value twice (not a fixed pause) */
      for (let k = 0; k < 40; k++) { await sleep(150); now = await ctx.js(`(()=>{const s=document.getElementById('stage');return s.dataset.d+'/'+s.dataset.h+'/'+s.dataset.fit+'/'+document.getElementById('lift').offsetWidth})()`); if (now === prev && now.endsWith('/0')) break; prev = now; }
      const [nd, nh, nfit] = now.split('/');
      await ctx.js(`document.getElementById('noLift').remove();window.__durbarSimUi.render();`);
      rows.push({ label: tag, ...res.info, problems: bad.length });
      console.log(`check:office: FR-033 ${tag}: ${res.info.d}/h${res.info.h} fit=${res.info.fit} with the lift panel (${pre.lift}px), ${nd}/h${nh} fit=${nfit} without it`);
      if (bad.length) { failed++; console.log(`FAIL ${tag}: ${bad.slice(0, 6).join('; ')}${bad.length > 6 ? ` (+${bad.length - 6} more)` : ''}`); }
      if (shotsDir) await ctx.shot(path.join(shotsDir, `${prefix}-allfloors-${w}x${h}-${label.replace(/[^a-z0-9]+/gi, '-')}.png`));
      await ctx.js(`localStorage.removeItem('durbar.floorView')`); // the cases after this one start in the default view
    }
  }
  /* spec 033 FR-013 (issue #133, T042): the all-off message names only a control that is on screen, both sizes */
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    const offCases = [
      ['one floor, off', 'sim=15&simfreeze=1&floorsoff=Ground%20floor', false, /Your only floor is off\. Switch it on in Settings > Floors\./],
      ['three floors, all off', 'sim=15&simfreeze=1&simfloors=1&floorsoff=Ground%20floor,Client%20A,Personal', true, /All floors are off\. Open "Floors" above or Settings > Floors/],
    ];
    for (const [label, q, btnShown, re] of offCases) {
      await load(q, w, h);
      const o = await ctx.js(`({text:(document.querySelector('#stage .empty')||{}).textContent||'',hidden:document.getElementById('floorsBtn').hidden})`);
      total++;
      const why = [];
      if (!re.test(o.text) || o.hidden === btnShown) why.push(`text "${o.text}", Floors button ${o.hidden ? 'hidden' : 'visible'}`);
      if (!btnShown && /above/.test(o.text)) why.push('the message names a button that is not on screen');
      if (why.length) { failed++; console.log(`FAIL all-off ${w}x${h} ${label}: ${why.join('; ')}`); }
    }
  }
  /* spec 001 FR-023/FR-024 (T030): many folders with one agent each (simrooms=solo), both sizes */
  for (const [w, h] of SIZES) {
    for (const sim of SIMS) {
      if (!mine()) continue;
      await run(`solo sim${sim}-${w}x${h}`, `sim=${sim}&simfreeze=1&simrooms=solo`, w, h, shotsDir ? `solo-sim${sim}-${w}x${h}` : '');
      const tip = await ctx.js(`[...document.querySelectorAll('#stage .room-name')].every((n)=>{const t=n.closest('.room-head').dataset.tip||'';return t.split('\\n')[0]===n.textContent;})`);
      total++;
      if (!tip) { failed++; console.log(`FAIL solo sim${sim}-${w}x${h}: a room head has no tooltip with its full name`); }
    }
  }
  /* spec 012 T018 (FR-068): Claude-like, Codex-like and basic agents beside Copilot. No floors here, so no floor-tag checks; the toolbar stays on one row */
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    const tag = `kinds ${w}x${h} mixed kinds`;
    await run(tag, 'sim=15&simfreeze=1&simkinds=mixed', w, h, shotsDir ? `kinds-${w}x${h}-mixed` : '');
    /* spec 001 FR-023 (change 2026-10-23, the merge-queue flake on 7a756cb8): the office is laid out before a room's siren arrives (it comes
       with the moods, after the first layout), then the siren is drawn without a new layout key. Every header must still hold its parts. */
    {
      const frames = 'await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))';
      const late = await ctx.js(`(async()=>{const u=window.__durbarSimUi;const sirens=()=>document.querySelectorAll('#stage .room-head .siren').length;const before=sirens();
        u.quietHeads(['siren']);u.render();${frames};const quiet=sirens();u.quietHeads([]);u.paint();${frames};return {before,quiet,after:sirens()};})()`);
      const r = await ctx.js(`(${pageCheck.toString()})(false, ${expectPlaces})`);
      const P = r.problems.filter((p) => /^header (part|of)/.test(p));
      if (!late.before || late.quiet || late.after !== late.before) P.unshift(`the late-siren hook did not work ${JSON.stringify(late)}`);
      total++;
      if (P.length) { failed++; console.log(`FAIL ${tag} late siren: ${P.slice(0, 4).join('; ')}`); }
    }
    /* spec 052 (2026-10-21): the card and full densities with dollar estimates (where a cut cost was found at 1280x800) */
    /* forced densities do not fit 15 agents (the app picks the density itself), so only the card-contents rule applies here */
    for (const dens of ['card', 'full']) {
      await load(`sim=15&simfreeze=1&simkinds=mixed&density=${dens}`, w, h);
      const r = await ctx.js(`(${pageCheck.toString()})(false, ${expectPlaces})`);
      const own = r.problems.filter((p) => p.startsWith('desk ') && !p.includes('shows fewer than three characters'));
      total++;
      if (own.length) { failed++; console.log(`FAIL ${tag} density=${dens}: ${own.slice(0, 6).join('; ')}`); }
    }
    const row = await ctx.js(`(()=>{const t=[...document.querySelectorAll('#liveBar > button, #liveBar > select')].filter(e=>e.getClientRects().length).map(e=>Math.round(e.getBoundingClientRect().top));return {min:Math.min(...t),max:Math.max(...t),n:t.length}})()`);
    total++;
    if (row.max - row.min > 3) { failed++; console.log(`FAIL ${tag}: the toolbar wraps ${JSON.stringify(row)}`); }
    /* spec 052 FR-105: the whole top bar is one row (about 48px) with the agent app named in the Defaults chip */
    const tb = await ctx.js(`({h:document.querySelector('.topbar').getBoundingClientRect().height,chip:document.getElementById('defaultsBtn').textContent})`);
    total++;
    if (tb.h > 52.5 || !/^(Read-only|Ask first|Allow all) · Copilot( · |$)/.test(tb.chip)) { failed++; console.log(`FAIL ${tag}: the top bar is not one row with the Defaults chip ${JSON.stringify(tb)}`); }
    /* spec 012 FR-120: Claude chosen in the toolbar, its first model has efforts; the whole top bar stays inside the window */
    await ctx.js(`(async()=>{const s=document.getElementById('kindSel');s.value='claude';s.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,400));return true})()`);
    const fit = await ctx.js(`(()=>{const els=[...document.querySelectorAll('header button, header select, header .tgl, header .seg')].filter(e=>e.getClientRects().length);const r=els.map(e=>e.getBoundingClientRect());return {right:Math.max(...r.map(x=>x.right)),win:innerWidth,models:!document.getElementById('modelSel').hidden}})()`);
    total++;
    if (fit.right > fit.win + 0.5 || !fit.models) { failed++; console.log(`FAIL ${tag} claude chosen: top bar leaves the window or has no model list ${JSON.stringify(fit)}`); }
    const row2 = await ctx.js(`(()=>{const t=[...document.querySelectorAll('#liveBar > button, #liveBar > select')].filter(e=>e.getClientRects().length).map(e=>Math.round(e.getBoundingClientRect().top));return {min:Math.min(...t),max:Math.max(...t)}})()`);
    total++;
    if (row2.max - row2.min > 3) { failed++; console.log(`FAIL ${tag} claude chosen: the toolbar wraps ${JSON.stringify(row2)}`); }
  }
  /* spec 005 SC-001 / T025: the chat panel of every main agent at both sizes, Copilot-only and mixed kinds: no page overflow,
     the header's chips and buttons inside the window and not overlapping each other */
  const chatCheck = () => {
    const P = [], R = (e) => e.getBoundingClientRect(), T = 0.5;
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 1) P.push(`page overflows horizontally (${de.scrollWidth} > ${innerWidth})`);
    const groups = [...document.querySelectorAll('#panelHead .actions, #panelHead .ph-meta')];
    for (const g of groups) {
      const kids = [...g.children].filter((c) => c.getClientRects().length && R(c).width > 0);
      for (const c of kids) { const r = R(c); if (r.left < -1 || r.right > innerWidth + 1) P.push(`${c.id || c.className.split(' ')[0]} leaves the window (${Math.round(r.left)}-${Math.round(r.right)})`); }
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = R(kids[i]), b = R(kids[j]); const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (ox > T && oy > T) P.push(`${kids[i].id || kids[i].className.split(' ')[0]} overlaps ${kids[j].id || kids[j].className.split(' ')[0]}`);
      }
    }
    const strip = document.getElementById('stripList'); /* spec 005 FR-190: the agent rail's list */
    if (strip && (R(strip).right > innerWidth + 1 || R(strip).bottom > innerHeight + 1)) P.push('the agent rail leaves the window');
    /* spec 005 FR-037..FR-040: the chat settings are one row under the message box, inside the window, nothing overlapping; the
       Send / Stop slot sits inside the box */
    const bar = document.getElementById('cToolbar'), row = document.getElementById('ctItems'), box = document.querySelector('#panel .inbox');
    if (bar && row && box && bar.getClientRects().length) {
      if (R(bar).top < R(box).bottom - 0.5) P.push('the chat settings are not under the message box');
      if (row.scrollWidth > row.clientWidth + 1) P.push('the chat settings row overflows');
      const ks = [...bar.querySelectorAll('#ctItems > .ct > *, #ctMoreBtn')].filter((c) => c.getClientRects().length && R(c).width > 0);
      for (const c of ks) { const r = R(c); if (r.left < -1 || r.right > innerWidth + 1) P.push(`${c.id || c.className} leaves the window`); }
      for (let i = 0; i < ks.length; i++) for (let j = i + 1; j < ks.length; j++) {
        const a = R(ks[i]), b = R(ks[j]); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > T && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > T) P.push(`${ks[i].id} overlaps ${ks[j].id}`);
      }
      const slot = document.getElementById('runSlot');
      if (!slot || !box.contains(slot)) P.push('the Send / Stop slot is not in the message box');
    }
    /* spec 052 FR-139: a main agent's header has + New next to Previous, named "New session in <folder>", on the same row as
       the other actions and as the chips (the header does not wrap) */
    const nb = document.getElementById('newSessHdrBtn');
    if (!nb) P.push('no + New button in the chat header');
    else {
      if (!/^New session in .+/.test(nb.getAttribute('aria-label') || '') || nb.title !== nb.getAttribute('aria-label')) P.push(`+ New has the wrong name (${nb.getAttribute('aria-label')} / ${nb.title})`);
      const tops = [...document.querySelectorAll('#panelHead .actions > button')].filter((c) => c.getClientRects().length).map((c) => Math.round(R(c).top));
      if (Math.max(...tops) - Math.min(...tops) > 2) P.push('the header actions wrap ' + JSON.stringify(tops));
      const id = document.querySelector('#panelHead .ph-id'), nr = R(nb);
      if (id && Math.abs(R(id).top - nr.top) > 12) P.push('the header wraps: name and actions on different rows');
      const smH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--btn-sm-h')) || 28; /* 28 px, 24 px in Flat's modern look (the default since T695) */
      if (nr.height < smH - 1 || nr.height > smH + 1.5) P.push('+ New is not the ' + smH + 'px control height (' + nr.height + ')');
    }
    return P;
  };
  /* spec 083 T024 AC2 / spec 005 FR-175: with the Notes drawer open (Ctrl+Shift+M) the header, the message box and the chat settings still
     fit and do not overlap, the drawer is exactly the chat log's box, and its text is at least 10.5px */
  const drawerCheck = () => {
    const P = [], R = (e) => e.getBoundingClientRect();
    const d = document.getElementById('notesDrawer'), c = document.getElementById('chat'), cm = document.querySelector('#panel .composer'), hd = document.getElementById('panelHead');
    if (!d || d.hidden || !d.getClientRects().length) return ['the Notes drawer did not open'];
    const dr = R(d), cr = R(c), mr = R(cm), hr = R(hd), pr = R(document.getElementById('panel'));
    if (Math.abs(dr.top - cr.top) > 1.5 || Math.abs(dr.bottom - cr.bottom) > 1.5 || Math.abs(dr.left - cr.left) > 1.5 || Math.abs(dr.right - cr.right) > 1.5) P.push('the drawer is not the chat log\'s box');
    if (dr.bottom > mr.top + 0.5) P.push('the drawer covers the message box');
    if (dr.top < hr.bottom - 0.5) P.push('the drawer covers the header');
    if (dr.left < pr.left - 1 || dr.right > pr.right + 1) P.push('the drawer leaves the panel');
    const small = [...d.querySelectorAll('*')].filter((e) => e.getClientRects().length && [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 10.5).map((e) => e.className || e.tagName);
    if (small.length) P.push('text under 10.5px: ' + small.slice(0, 3).join());
    const inp = document.getElementById('msgInput');
    if (!inp || R(inp).height <= 0) P.push('the message box is not visible with the drawer open');
    return P;
  };
  /* spec 080 T015 AC4 / FR-090 (and spec 005 FR-058): the chat panel on its Browser tab at both sizes: the tab bar and the browser bar are inside the
     window, nothing overlaps, every text is 10.5px or more, the page area is not squeezed to nothing, and the native view sits on it */
  const browserTabCheck = () => {
    const P = [], R = (e) => e.getBoundingClientRect(), T = 0.5;
    const de = document.documentElement;
    if (de.scrollWidth > innerWidth + 1 || de.scrollHeight > innerHeight + 1) P.push(`page overflows (${de.scrollWidth}x${de.scrollHeight} in ${innerWidth}x${innerHeight})`);
    const tabs = document.getElementById('panelTabs'), pane = document.getElementById('browserPane'), view = document.getElementById('bView');
    if (!tabs || !pane || pane.hidden || !view) return ['the Browser tab is not showing'];
    /* spec 080 SC-011: the page-tab strip too. Tabs scrolled out of the strip are inside it (the strip scrolls sideways itself), so only the strip,
       + and the tabs in view are held to the window; the active tab must be in view and every tab at least 72px */
    const list = document.getElementById('bTabs'), lr = list ? R(list) : null;
    const inStrip = (e) => !!list && list.contains(e) && e !== list;
    const els = [...document.querySelectorAll('#panelTabs, #panelTabs *, #browserPane .bstrip, #browserPane .bstrip *, #browserPane .bbar, #browserPane .bbar *, #browserPane .bstat, #browserPane .bstat *')].filter((e) => e.getClientRects().length && R(e).width > 0 && !e.classList.contains('sr-only'));
    for (const e of els) { const r = R(e); if (inStrip(e) && lr && (r.right <= lr.left + 1 || r.left >= lr.right - 1)) continue; if (r.left < -1 || r.right > innerWidth + 1) P.push(`${e.id || e.className} leaves the window`); }
    if (list) {
      const on = list.querySelector('.btab.on');
      if (on && lr) { const a = R(on); if (a.left < lr.left - 1 || a.right > lr.right + 1) P.push('the active page tab is not in view'); }
      for (const t of list.querySelectorAll('.btab')) if (R(t).width < 71.5) P.push(`a page tab is ${Math.round(R(t).width)}px wide (under 72px)`);
      if (list.closest('.bstrip') && R(list.closest('.bstrip')).right > innerWidth + 1) P.push('the tab strip widens the panel');
    }
    for (const g of [...document.querySelectorAll('#panelTabs, #browserPane .bstrip, #browserPane .bbar, #browserPane .bstat, #browserPane .bacts')]) {
      const kids = [...g.children].filter((c) => c.getClientRects().length && R(c).width > 0 && !c.classList.contains('sr-only'));
      for (let i = 0; i < kids.length; i++) for (let j = i + 1; j < kids.length; j++) {
        const a = R(kids[i]), b = R(kids[j]);
        if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > T && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > T) P.push(`${kids[i].id || kids[i].className} overlaps ${kids[j].id || kids[j].className}`);
      }
    }
    const small = els.filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim()) && parseFloat(getComputedStyle(e).fontSize) < 10.5).map((e) => e.id || e.className);
    if (small.length) P.push('text under 10.5px: ' + small.join(', '));
    const v = R(view);
    if (v.width < 300 || v.height < 150) P.push(`the page area is too small (${Math.round(v.width)}x${Math.round(v.height)})`);
    if (v.right > innerWidth + 1 || v.bottom > innerHeight + 1) P.push('the page area leaves the window');
    return P;
  };
  /* spec 001 FR-191: poll the window's native web views (not the window's own page) until `done(v)` holds or `ms` passes; each poll first
     clears any toast (an overlay that rightly takes the browser view off). Returns the last read: count, bounds, the window's content size,
     whether the one view lies on the window (at least 300x150, inside it with 2 px slack) and how long it waited. */
  const nativeViews = async (done, ms = 15000) => {
    const t0 = Date.now();
    for (;;) {
      await ctx.js(`document.querySelectorAll('#toasts .toast').forEach(x=>x.remove());true`);
      const kids = ctx.win.contentView.children.filter((c) => c.webContents && c.webContents !== ctx.win.webContents);
      const cb = ctx.win.getContentBounds();
      const bounds = kids.map((k) => k.getBounds());
      const b = bounds[0];
      const v = { count: kids.length, bounds, win: { width: cb.width, height: cb.height }, onWindow: kids.length === 1 && b.width >= 300 && b.height >= 150 && b.x >= 0 && b.y >= 0 && b.x + b.width <= cb.width + 2 && b.y + b.height <= cb.height + 2, ms: Date.now() - t0 };
      if (done(v) || v.ms >= ms) return v;
      await sleep(50); /* poll step of this bounded wait, not a wait for a state */
    }
  };
  /* FR-139: + New opens the new-session dialog; a helper's chat, the demo and an office without a ready app do not offer it */
  const newBtnFlow = async (w, h) => {
    await ctx.js(`(async()=>{const d=document.querySelector('#stage .desk[data-id]');if(d)d.click();await new Promise(r=>setTimeout(r,300));const b=document.getElementById('newSessHdrBtn');if(b)b.click();await new Promise(r=>setTimeout(r,300));return true})()`);
    const dlg = await ctx.js(`(()=>{const t=document.querySelector('#sessDlg h3');const r={dlg:t?t.textContent:null,more:!!document.getElementById('newSessBtn')};const d=document.getElementById('sessDlg');if(d)d.remove();return r})()`);
    total++;
    if (!dlg.dlg || !/^New session in /.test(dlg.dlg) || !dlg.more) { failed++; console.log(`FAIL new session ${w}x${h}: + New did not open the dialog or More lost its item ${JSON.stringify(dlg)}`); }
    const helper = await ctx.js(`(async()=>{const b0=document.getElementById('backBtn');if(b0)b0.click();await new Promise(r=>setTimeout(r,200));const h=document.querySelector('#stage .helper[data-id]');if(!h)return null;h.click();await new Promise(r=>setTimeout(r,300));return {open:!!document.querySelector('#panelHead'),btn:!!document.getElementById('newSessHdrBtn')}})()`);
    total++;
    if (helper && helper.open && helper.btn) { failed++; console.log(`FAIL new session ${w}x${h}: a helper's chat offers + New`); }
    const demo = await ctx.js(`(async()=>{const b0=document.getElementById('backBtn');if(b0)b0.click();await new Promise(r=>setTimeout(r,200));const t=document.getElementById('demoToggle');if(!t)return null;t.checked=true;t.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,300));const d=document.querySelector('#stage .desk[data-id]');if(d)d.click();await new Promise(r=>setTimeout(r,300));const r={btn:!!document.getElementById('newSessHdrBtn')};t.checked=false;t.dispatchEvent(new Event('change'));await new Promise(r=>setTimeout(r,300));const b1=document.getElementById('backBtn');if(b1)b1.click();return r})()`);
    if (demo) { total++; if (demo.btn) { failed++; console.log(`FAIL new session ${w}x${h}: the demo offers + New`); } }
  };
  for (const [w, h] of SIZES) {
    for (const q of ['sim=15&simfreeze=1', 'sim=15&simfreeze=1&simkinds=mixed', 'sim=12&simfreeze=1&simtitles=1', 'sim=15&simfreeze=1&simnotes=some']) { /* the last one: every folder has notes, so the header count is shown (spec 083 T030) */
      if (!(q === 'sim=15&simfreeze=1' ? mineIn('browser') : mine())) continue; /* OFFICE_ONLY=browser: the chat checks with the Browser tab (FR-191) */
      await load(q, w, h);
      const ids = await ctx.js(`[...document.querySelectorAll('#stage .desk')].map((d)=>d.dataset.id)`);
      let bad = 0;
      for (const id of ids) {
        await ctx.js(`(async()=>{const d=document.querySelector(${jsLiteral(`#stage .desk[data-id="${id}"]`)});if(d)d.click();await new Promise(r=>setTimeout(r,250));return true})()`);
        const cnt = q.includes('simnotes=some') ? await ctx.js(`(async()=>{for(let i=0;i<60;i++){const c=document.getElementById('ntCount');if(c&&!c.hidden)return true;await new Promise(r=>setTimeout(r,50));}return false})()`) : true; /* wait for the count, so the header check below sees it */
        const p = await ctx.js(`(${chatCheck.toString()})()`);
        total++;
        if (p.length) { failed++; bad++; if (bad <= 3) console.log(`FAIL chat ${w}x${h} ${q} agent ${id}: ${p.slice(0, 4).join('; ')}`); }
        if (q.includes('simnotes=some')) { /* spec 083: the header count is shown (it is in the header check above) and the same with the Notes drawer open */
          if (!cnt) { failed++; bad++; if (bad <= 3) console.log(`FAIL chat ${w}x${h} ${q} agent ${id}: the Notes count is not shown`); }
          /* the page's mod key: ⌘ on a Mac, Ctrl elsewhere; then wait until the drawer is shown (no fixed pause) */
          const modKey = process.platform === 'darwin' ? 'metaKey' : 'ctrlKey';
          await ctx.js(`document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyM',key:'M',shiftKey:true,bubbles:true,...${jsLiteral({ [modKey]: true })}}));true`);
          for (let t = 0; t < 40 && !(await ctx.js(`(()=>{const d=document.getElementById('notesDrawer');return !!d&&!d.hidden&&d.getClientRects().length>0&&!!d.querySelector('.nt-row,.nt-empty,.nt-banner')})()`)); t++) await new Promise((r) => setTimeout(r, 50));
          const pn = [...(await ctx.js(`(${chatCheck.toString()})()`)), ...(await ctx.js(`(${drawerCheck.toString()})()`))];
          total++;
          if (pn.length) { failed++; bad++; if (bad <= 3) console.log(`FAIL chat with the Notes drawer ${w}x${h} ${q} agent ${id}: ${pn.slice(0, 4).join('; ')}`); }
          await ctx.js(`(async()=>{const x=document.getElementById('ntClose');if(x)x.click();await new Promise(r=>setTimeout(r,60));return true})()`);
        }
        await ctx.js(`(async()=>{const b=document.getElementById('backBtn');if(b)b.click();await new Promise(r=>setTimeout(r,120));return true})()`);
      }
      if (q === 'sim=15&simfreeze=1') {
        /* spec 080 T015 AC4: the chat open on the Browser tab, three agents (first, middle, last); the view sits on the page area and leaves with the panel */
        let badB = 0;
        for (const id of [ids[0], ids[Math.floor(ids.length / 2)], ids[ids.length - 1]]) {
          /* spec 001 FR-191: no fixed pauses. Wait for the panel, then click the tab and poll the window's native views (attaching takes several
             round trips to main) until exactly one sits on the window; a toast that appears meanwhile is an overlay that rightly takes the view
             off, so each poll clears it again. A view that never attaches fails after the timeout with what was last seen. */
          await must(`!document.body.classList.contains('panel-open')`, 'the office (no chat open) before opening agent ' + id);
          await ctx.js(`(()=>{const d=document.querySelector(${jsLiteral(`#stage .desk[data-id="${id}"]`)});if(d)d.click();return true})()`);
          await must(`document.body.classList.contains('panel-open')&&!!document.getElementById('tabBrowser')`, `the chat of agent ${id} to open`);
          await ctx.js(`(()=>{document.querySelectorAll('#toasts .toast').forEach(x=>x.remove());const t=document.getElementById('tabBrowser');if(t)t.click();return true})()`);
          const seen = await nativeViews((v) => v.count === 1 && v.onWindow);
          if (id === ids[0]) {
            /* spec 080 SC-011: this session's Browser tab with 10 page tabs (+ nine times; each waits for the strip to show the new tab) */
            for (let k = 2; k <= 10; k++) {
              await ctx.js(`(()=>{const b=document.getElementById('bNewTab');if(b&&!b.disabled)b.click();return true})()`);
              await must(`document.querySelectorAll('#bTabs .btab').length>=${jsLiteral(k)}`, `page tab ${k} in the strip`);
            }
            await must(`document.getElementById('bNewTab').disabled===true`, '+ disabled at 10 tabs');
          }
          const pb = await ctx.js(`(${browserTabCheck.toString()})()`);
          if (id === ids[0]) {
            /* back to one tab (the empty ones have no view, FR-004), so the next size starts as this one did */
            for (let k = 10; k > 1; k--) {
              await ctx.js(`(()=>{const x=[...document.querySelectorAll('#bTabs .btab-x')].pop();if(x)x.click();return true})()`);
              await must(`document.querySelectorAll('#bTabs .btab').length<=${jsLiteral(k - 1)}`, `page tab ${k} closed`);
            }
          }
          if (seen.count !== 1) pb.push(`${seen.count} native views are attached (expected 1) after ${seen.ms} ms, last seen bounds ${JSON.stringify(seen.bounds)} in ${JSON.stringify(seen.win)}`);
          else if (!seen.onWindow) pb.push(`the native view is off the window after ${seen.ms} ms: ${JSON.stringify(seen.bounds[0])} in ${JSON.stringify(seen.win)}`);
          await ctx.js(`(()=>{const b=document.getElementById('backBtn');if(b)b.click();return true})()`);
          const gone = await nativeViews((v) => v.count === 0);
          if (gone.count) pb.push(`${gone.count} native view(s) stay on the window ${gone.ms} ms after the panel closed, last seen bounds ${JSON.stringify(gone.bounds)}`);
          total++;
          if (pb.length) { failed++; badB++; console.log(`FAIL browser tab ${w}x${h} agent ${id}: ${pb.slice(0, 4).join('; ')}`); }
        }
        rows.push({ label: `browser tab ${w}x${h}`, d: 'chat', h: '-', rooms: '-', desks: ids.length, stageH: 0, floorH: 0, minFont: '-', problems: badB });
      }
      if (q === 'sim=15&simfreeze=1') {
        await newBtnFlow(w, h);
        await load(q, w, h);
      }
      rows.push({ label: `chat ${w}x${h} ${q}`, d: 'chat', h: '-', rooms: '-', desks: ids.length, stageH: 0, floorH: 0, minFont: '-', problems: bad });
    }
  }
  /* spec 009 FR-016 / T026: the VS Code chat view opens scrolled to the latest message (and has Continue in VS Code) */
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    await load('sim=15&simfreeze=1', w, h);
    await ctx.js(`(()=>{const d=[...document.querySelectorAll('#stage .desk[data-id]')].find(x=>x.innerText.trim().startsWith('Ada'));if(d)d.click();return true})()`);
    await must(`document.body.classList.contains('panel-open')&&!!document.getElementById('prevBtn')`, 'the chat of Ada to open');
    await ctx.js(`(()=>{if(!document.querySelector('#prev [data-pv="view"]')){const t=document.getElementById('prevBtn');if(t)t.click();}return true})()`);
    await must(`!!document.querySelector('#prev [data-pv="view"]')`, 'the previous-sessions list to show a View button');
    await ctx.js(`(()=>{const v=document.querySelector('#prev [data-pv="view"]');if(v)v.click();return true})()`);
    await must(`!!(document.getElementById('chat')&&document.getElementById('chat').querySelector('.vsbody')&&document.getElementById('chat').querySelector('.vsbody').lastElementChild)`, 'the VS Code chat view to open');
    await stable('VS Code chat view');
    const vs = await ctx.js(`(()=>{const c=document.getElementById('chat'),b=c&&c.querySelector('.vsbody');if(!b||!b.lastElementChild)return null;const l=b.lastElementChild.getBoundingClientRect(),cr=c.getBoundingClientRect();return {st:c.scrollTop,ch:c.clientHeight,sh:c.scrollHeight,lastIn:l.bottom<=cr.bottom+1&&l.top>=cr.top,cont:!!document.getElementById('vsCont')}})()`);
    total++;
    if (!vs) { failed++; console.log(`FAIL vschat ${w}x${h}: the VS Code chat view did not open`); }
    else if (vs.sh <= vs.ch * 2 || Math.abs(vs.st + vs.ch - vs.sh) > 2 || !vs.lastIn || !vs.cont) { failed++; console.log(`FAIL vschat ${w}x${h}: not opened at the latest message or no Continue button ${JSON.stringify(vs)}`); }
    rows.push({ label: `vschat ${w}x${h}`, d: 'vschat', h: '-', rooms: '-', desks: '-', stageH: 0, floorH: 0, minFont: '-', problems: !vs || vs.sh <= vs.ch * 2 || Math.abs(vs.st + vs.ch - vs.sh) > 2 || !vs.lastIn || !vs.cont ? 1 : 0 });
  }

  /* spec 005 FR-017 / T026: the card menu of a working main agent offers Stop and End session, a helper does not, and the menu fits the window */
  const openCardMenu = (id) => ctx.js(`(async()=>{const m=document.getElementById('modeMenu');if(m)m.remove();const d=document.querySelector(${jsLiteral(`#stage [data-id="${id}"]`)});if(!d)return null;const r=d.getBoundingClientRect();d.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.right-4,clientY:r.bottom-4}));await new Promise(r=>setTimeout(r,200));const mm=document.getElementById('modeMenu');if(!mm)return {open:false};const b=mm.getBoundingClientRect();return {open:true,stop:!!mm.querySelector('[data-op="stop"]'),end:!!mm.querySelector('[data-op="end"]'),fits:b.left>=0&&b.top>=0&&b.right<=innerWidth&&b.bottom<=innerHeight,minFont:Math.min(...[...mm.querySelectorAll('b,small,p')].map(e=>parseFloat(getComputedStyle(e).fontSize)))}})()`);
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    await load('sim=15&simfreeze=1', w, h);
    const ids = await ctx.js(`(()=>({w:[...document.querySelectorAll('#stage .desk.is-working:not(.is-away), #stage .desk.is-thinking:not(.is-away)')].map(d=>d.dataset.id),hp:[...document.querySelectorAll('#stage .helper')].map(d=>d.dataset.id)}))()`);
    let bad = 0; const say = (m) => { bad++; failed++; console.log(`FAIL card menu ${w}x${h}: ${m}`); };
    total++; if (!ids.w.length) say('no working main agent to open the menu on');
    for (const id of ids.w.slice(0, 3)) {
      const r = await openCardMenu(id); total++;
      if (!r || !r.open) say(`menu did not open on ${id}`);
      else if (!r.stop || !r.end) say(`missing Stop/End on working agent ${id} ${JSON.stringify(r)}`);
      else if (!r.fits) say(`menu leaves the window on ${id}`);
      else if (r.minFont < 10.5) say(`menu text below 10.5px on ${id}`);
    }
    for (const id of ids.hp.slice(0, 2)) {
      const r = await openCardMenu(id); total++;
      if (r && r.open && (r.stop || r.end)) say(`helper ${id} has Stop/End`);
    }
    await ctx.js(`(()=>{const m=document.getElementById('modeMenu');if(m)m.remove();return true})()`);
    rows.push({ label: `card menu ${w}x${h}`, d: 'menu', h: '-', rooms: '-', desks: ids.w.length, stageH: 0, floorH: 0, minFont: '-', problems: bad });
  }

  /* spec 006 FR-023 (T031): the Previous sessions search box at both sizes: shown with 2+ entries, filters by title ignoring case and accents,
     "N of M" while a query is active, "No sessions match", Escape clears; the panel stays inside the window */
  for (const [w, h] of SIZES) {
    if (!mine()) continue;
    const tag = `previous-sessions search ${w}x${h}`;
    await load('sim=15&simfreeze=1', w, h);
    const ids = await ctx.js(`[...document.querySelectorAll('#stage .desk')].map((d)=>d.dataset.id)`);
    let found = false;
    for (const id of ids) {
      await ctx.js(`(async()=>{const d=document.querySelector(${jsLiteral(`#stage .desk[data-id="${id}"]`)});if(d)d.click();await new Promise(r=>setTimeout(r,350));return true})()`);
      // spec 052 FR-002: the list stays closed over a conversation; open it like a user would
      await ctx.js(`(async()=>{const t=document.querySelector('.prev-toggle[aria-expanded="false"]');if(t){t.click();await new Promise(r=>setTimeout(r,250));}return true})()`);
      found = await ctx.js(`!!document.getElementById('prevQ')&&!document.getElementById('prevQ').closest('[hidden]')`);
      if (found) break;
      await ctx.js(`(async()=>{const b=document.getElementById('backBtn');if(b)b.click();await new Promise(r=>setTimeout(r,120));return true})()`);
    }
    const P = [];
    if (!found) P.push('no agent shows the search box (the simulator folder has Copilot sessions and VS Code chats)');
    else {
      const type = (q) => ctx.js(`(async()=>{const i=document.getElementById('prevQ');i.focus();i.value=${jsLiteral(q)};i.dispatchEvent(new Event('input',{bubbles:true}));await new Promise(r=>setTimeout(r,80));
        return {rows:[...document.querySelectorAll('#prevLists .prev-row b')].map(b=>b.textContent),heads:[...document.querySelectorAll('#prevLists .prev-h')].map(x=>x.textContent.replace(/\\s+/g,' ')),empty:[...document.querySelectorAll('#prevLists .prev-nomatch')].length}})()`);
      const all = await type('');
      if (all.rows.length < 3 || /\d of \d/.test(all.heads.join(' '))) P.push(`empty query: ${JSON.stringify(all)}`);
      const a1 = await type('EXPLICACION');
      if (a1.rows.length !== 1 || !/Explicaci/.test(a1.rows[0]) || !/0 of 4/.test(a1.heads[0]) || !/1 of 2/.test(a1.heads[1]) || a1.empty !== 1) P.push(`accent/case query: ${JSON.stringify(a1)}`);
      const none = await type('zzzz');
      if (none.rows.length || none.empty !== 2 || !/0 of 4/.test(none.heads[0]) || !/0 of 2/.test(none.heads[1])) P.push(`no-match query: ${JSON.stringify(none)}`);
      await type('explicacion');
      if (shotsDir) await ctx.shot(path.join(shotsDir, `${prefix}-prevsearch-${w}x${h}.png`));
      await ctx.js(`document.getElementById('prevQ').focus()`);
      await H.key('Escape', [], { pause: 0 });
      await must(`(document.getElementById('prevQ')||{value:'x'}).value===''`, 'Escape to clear the search box');
      await stable('after Escape');
      const cleared = await ctx.js(`({v:document.getElementById('prevQ')&&document.getElementById('prevQ').value,rows:document.querySelectorAll('#prevLists .prev-row').length})`);
      if (cleared.v !== '' || cleared.rows < 3) P.push(`Escape did not clear the query: ${JSON.stringify(cleared)}`);
      const box = !(await ctx.js(`!!document.getElementById('prev')&&!!document.getElementById('prevQ')`)) ? null : await ctx.js(`(()=>{const r=document.getElementById('prev').getBoundingClientRect(),q=document.getElementById('prevQ').getBoundingClientRect(),de=document.documentElement;return {right:r.right,qr:q.right,ql:q.left,qh:q.height,w:innerWidth,sw:de.scrollWidth,fs:parseFloat(getComputedStyle(document.getElementById('prevQ')).fontSize)}})()`);
      if (!box) P.push('the search box is gone after Escape (the panel closed)');
      else if (box.right > box.w + 1 || box.qr > box.w + 1 || box.ql < -1 || box.sw > box.w + 1 || box.fs < 10.5) P.push(`layout: ${JSON.stringify(box)}`);
    }
    total++;
    if (P.length) { failed++; console.log(`FAIL ${tag}: ${P.join('; ')}`); }
    rows.push({ label: tag, d: 'prev', h: '-', rooms: '-', desks: ids.length, stageH: 0, floorH: 0, minFont: '-', problems: P.length });
  }

  console.log('\nlayout summary (density/helpers shown, stage height vs floor):');
  rows.forEach((r) => console.log(`  ${r.problems ? 'FAIL' : 'ok  '} ${r.label.padEnd(60)} ${String(r.d).padEnd(5)} h=${r.h} rooms=${r.rooms} desks=${r.desks} stage ${r.stageH}/${r.floorH}px minFont=${r.minFont}`));
  console.log(`\noffice check: ${total - failed}/${total} checks passed, ${failed} failed`);
  if (failed) process.exitCode = 1;
  if (failed) fs.writeFileSync(process.env.OFFICE_FAIL_MARKER || path.join(os.tmpdir(), 'durbar-office-check.fail'), String(failed));
}

module.exports = driver;
module.exports.settledPageCheck = settledPageCheck; /* reused by shots-001-live-activity.js (spec 001 T197) */
module.exports.pageCheck = pageCheck; /* reused by check-theme-geometry.js */
module.exports.jsLiteral = jsLiteral; /* reused by the screenshot drivers */

if (require.main === module) {
  const { spawnSync } = require('child_process');
  { const noBuild = buildProblem(); if (noBuild) { console.error(noBuild); process.exit(2); } }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-check-'));
  // one marker per run, so parallel runs (scripts/check-parallel.js) never read each other's result
  const marker = path.join(userData, 'office-check.fail');
  const electron = require('electron'); /* path to the binary */
  const env = { ...process.env, DURBAR_DRIVER: __filename, DURBAR_USER_DATA: userData, OFFICE_FAIL_MARKER: marker, DURBAR_SIM: '15', DURBAR_SIM_FREEZE: '1' };
  const useXvfb = process.platform === 'linux' && !process.env.DISPLAY;
  // OFFICE_REDUCED_MOTION=1: Chromium reports prefers-reduced-motion, so walks are instant and nothing animates (spec 008 FR-030).
  // The plain check keeps motion on, so walking and animated states are still checked there once.
  const args = ['.', '--no-sandbox', ...(process.env.OFFICE_REDUCED_MOTION === '1' ? ['--force-prefers-reduced-motion'] : [])];
  const [file, argv] = require('./ui-suite.js').launchCommand(useXvfb, electron, args, ''); // spec 008 FR-269: the sized Xvfb screen of the suite, no screen change elsewhere
  const r = spawnSync(file, argv, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.error) { console.error(r.error.message); process.exit(2); }
  process.exit(fs.existsSync(marker) ? 1 : r.status === 0 ? 0 : r.status || 1);
}
