/*
 * Theme geometry check (spec 008 FR-031, spec 035 FR-010): a theme may change colours, borders, textures and display fonts,
 * never sizes. So the full office layout check runs in Clean Office only, and this check proves every other theme lays out
 * the same: for each theme, at 1440x900 and 1280x800 with 15 and 12 simulated agents and a sparse office with expanded helper cards (spec 001
 * FR-094; three agents in one room, two helpers each) (and again with a `+N more` chip
 * expanded):
 *   1. geometry: with display text neutralised for the measurement (one font family, weight, style, case, letter and word spacing,
 *      variant, features and stretch; a theme
 *      may pick its own display font), the box of every element of the office, the lobby and the top bar (SVG art excluded) and
 *      the font size of every text element must equal Clean Office's, within 0.5px. This catches any size, padding, border,
 *      gap or font-size change. The page is drawn again in that font before measuring (spec 035 FR-414: the lobby sizes a place from its name in
 *      the font it draws), and a theme with `words` (spec 036) is compared with Clean Office given the same words, so only its CSS can differ;
 *   2. real fonts: the office check's own rules (overlap, clipping, room headers, text at least 10.5px) on the same layouts in
 *      the theme's own fonts, where a wider display font could push header parts. Motion is reduced; a few seconds per theme.
 *
 *   npm run check:geometry                     the dark fixture theme (check-dark.json: dark page, its own display font) against Clean Office
 *   CHECK_ALL_THEMES=1 npm run check:geometry  the dark fixture, scripts/fixtures/themes/check-user.json and pink-studio.json (nightly CI; Clean Office is the baseline)
 *   GEOMETRY_THEMES=dark,user npm run check:geometry
 *
 * Spec 008 FR-111 (owner decision 2026-10-22; Retro replaced by the dark fixture, spec 102 T226): pull requests check the dark fixture only. The other styles change only colours, borders,
 * art and the display font through themes.css, and test:theme fails the build if themes.css sets any size (spec 035 FR-010) or a
 * manifest carries anything but known tokens and a known UI style; nightly CI runs every theme here.
 *
 * The full layout matrix in every theme stays available on demand: npm run check:themes.
 */
const fs = require('fs');
const { buildProblem } = require('./ensure-electron'); // spec 008 FR-211: one shared build check
const { pageCheck } = require('./check-office-overlap.js');
const { helpers, jsLiteral, CHECK_DARK, darkFixtureProblem } = require('./driver-helpers');
const os = require('os');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const INDEX = path.join(ROOT, 'dist', 'renderer', 'index.html');
const SIZES = [[1440, 900], [1280, 800]];
/* spec 001 FR-094 (issue #697): 15 and 12 agents, plus a sparse office that draws expanded helper cards (three parents in one room with two helpers each: `hx`) */
const SIMS = [15, 12, 'hx'];
const SIM_QUERY = { hx: { sim: '3', simrooms: '1', simhelpers: '2' } };
/* user packs by name: `dark` (check-dark.json: a dark page and its own display font, spec 102 T226), `user` (check-user.json) and the sample AI-style pack with fonts, corners, shadows and clothes (spec 070) */
const FIXTURES = { dark: 'check-dark.json', user: 'check-user.json', 'pink-studio': 'pink-studio.json' };
const ALL_THEMES = 'dark,user,pink-studio';
/* spec 070: the Pink Studio pack (fonts, radii, shadows, clothes) runs with every theme (nightly, or GEOMETRY_THEMES=pink-studio) */
const THEMES = (process.env.GEOMETRY_THEMES || (process.env.CHECK_ALL_THEMES === '1' ? ALL_THEMES : 'dark')).split(',').map((s) => s.trim()).filter(Boolean);

/* runs in the page: the box of EVERY element of the office, the lobby and the top bar (SVG art inside excluded: scene kits draw
   their own), keyed by order and class, plus the font size of each text element; the DOM must be the same in every theme.
   `stay`: true leaves the forced font on after measuring (the `+N more` chip is then opened in it), 'off' only takes it away */
function measure(sel, stay) {
  /* spec 035 FR-414 (delta 2026-11-24): since spec 001's lobby share by need, the page sizes a lobby place from its name measured in the font it draws.
     So the page is laid out again in the forced font before measuring, and again in its own fonts after (a theme's display font is its own; its sizes are not).
     Every page here is a simulator page: without its paint hook the relayout would silently not happen, so the check stops instead */
  const redraw = () => {
    const u = window.__durbarSimUi;
    if (!u || typeof u.paint !== 'function' || typeof u.settleNow !== 'function') throw new Error('check-theme-geometry: the simulator hooks paint and settleNow are missing (window.__durbarSimUi), so the page cannot be laid out again in the neutral font (spec 035 FR-414)');
    u.paint(); u.settleNow();
    if (window.DurbarFit) window.DurbarFit();
  };
  let st = document.getElementById('geo-neutral');
  if (stay === 'off') { if (st) { st.remove(); redraw(); } return null; }
  if (window.__durbarSimUi) window.__durbarSimUi.settleNow(); /* spec 008 FR-113: a frame still queued is drawn before measuring */
  if (!st) {
    st = document.createElement('style');
    st.id = 'geo-neutral';
    st.textContent = '#stage *, .lobby *, header *, #list *, [data-geo="scr"] *{font-family:sans-serif!important;font-weight:400!important;font-style:normal!important;letter-spacing:normal!important;text-transform:none!important;word-spacing:normal!important;font-variant:normal!important;font-feature-settings:normal!important;font-stretch:normal!important}';
    document.head.appendChild(st);
  }
  redraw(); /* the lobby share, the usage lines and room headers fitted in the forced font, as the app does in its own */
  const out = {};
  const els = [...document.querySelectorAll(sel || '#stage, #stage *, .lobby, .lobby *, header, header *')].filter((e) => !e.closest('svg') && e.getClientRects().length
    /* spec 059: the rename pencil (button.ren) is anchored to the END OF THE NAME'S TEXT (placeRen), like a label: a theme's own font moves it, so its position is text-dependent and not a layout box. Its size and overlaps are checked by check:office. */
    && !e.closest('.ren'));
  els.forEach((e, i) => {
    const b = e.getBoundingClientRect();
    const key = `${i} ${e.tagName.toLowerCase()}.${String(e.className || '').trim().split(/\s+/).slice(0, 2).join('.')}`.slice(0, 60);
    out[key] = [b.left, b.top, b.width, b.height].map((v) => Math.round(v * 10) / 10);
    if (!e.children.length && e.textContent.trim()) out[key].push(parseFloat(getComputedStyle(e).fontSize));
  });
  if (stay !== true) { st.remove(); redraw(); }
  return out;
}

async function driver(ctx) {
  const H = helpers(ctx); // spec 008 FR-097: shared plumbing
  /* spec 035 FR-414 (b): measure lays each page out again through the simulator's paint hook. A page without it stops the run here,
     with this message (an error thrown inside the page reaches the driver only as "Script failed to execute") */
  const needHooks = async (label) => {
    const has = await ctx.js(`!!(window.__durbarSimUi&&typeof window.__durbarSimUi.paint==='function'&&typeof window.__durbarSimUi.settleNow==='function')`);
    if (!has) throw new Error(`${label}: the simulator hooks paint and settleNow are missing (__durbarSimUi), so the page cannot be laid out again in the neutral font (spec 035 FR-414)`);
  };
  const packs = Object.fromEntries(Object.entries(FIXTURES).map(([k, f]) => [k, JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'fixtures', 'themes', f), 'utf8'))]));
  /* spec 035 FR-414 (delta 2026-11-24): a theme's words (spec 036: room and place names) are its own, and since spec 001's lobby share by need a place's
     width follows its name. So a theme with words is compared with Clean Office given the SAME words: a user pack that extends Clean Office and sets
     nothing else (no token, no art, the clean UI style). A theme without words is compared with Clean Office itself, as before. */
  for (const [k, p] of Object.entries(packs)) {
    if (p.words && Object.keys(p.words).length) packs[`ref:${k}`] = { id: `geometry-ref-${p.id}`, name: 'Geometry reference', author: 'Agent Durbar tests', version: '1.0', extends: 'clean-office', ui: 'clean', scene: 'office', tokens: {}, words: p.words };
  }
  const refOf = (theme) => (packs[`ref:${theme}`] ? `ref:${theme}` : 'clean-office');
  const query = (theme, sim) => {
    /* T695: Flat's modern look (24 px controls, on by default) is Clean Office's own and no theme gets it (FR-066); the promise here is that a theme keeps Clean Office's geometry, so both sides load the look without it (flatlook=0, the geometry every theme has) */
    const q = { sim: String(sim), simfreeze: '1', flatlook: '0', ...(SIM_QUERY[sim] || {}) };
    if (packs[theme]) { q.theme = packs[theme].id; q.usertheme = JSON.stringify(packs[theme]); } else q.theme = theme;
    return q;
  };
  /* issue 1979: a header's parts that give way (the cost, the path) are chosen when it is fitted, in whatever font the page had then. A theme's display font loads late
     on a runner, so a page could be fitted in it and measured in the forced font, and "room-aiu: missing in the theme" followed once. So a theme page is first fitted in a hostile
     wide font on purpose and the font is taken away WITHOUT a refit: measure() must refit in the forced font itself, or the leftover no-aiu / no-path classes make every theme "differ" */
  const staleFit = async (label) => {
    const hidden = await ctx.js(`(()=>{const st=document.createElement('style');st.textContent='#stage *{font-family:monospace!important;letter-spacing:.35em!important}';document.head.appendChild(st);
      window.__durbarSimUi.paint();window.__durbarSimUi.settleNow();if(window.DurbarFit)window.DurbarFit();
      const n=document.querySelectorAll('#stage .room-head.no-aiu,#stage .room-head.no-path').length;st.remove();return n})()`);
    if (!hidden && !/simhx/.test(label)) throw new Error(`${label}: the hostile font hid no header part, so the stale-fit step proves nothing (issue 1979)`);
  };
  const snap = async (theme, sim, w, h, stale) => {
    await H.load({ w, h, query: query(theme, sim), ready: 'fit', settle: false });
    const want = packs[theme] ? packs[theme].id : theme;
    await ctx.waitFor(`window.THEME&&window.THEME.current().id===${jsLiteral(want)}`, 5000);
    const on = await ctx.js(`window.THEME.current().id`);
    if (on !== want) throw new Error(`theme ${want} was not applied (on screen: ${on})`);
    /* spec 102 T226 (Paco, PR #1276): "dark" is the dark fixture, not just whatever file the name points at */
    if (theme === 'dark') { const bad = await darkFixtureProblem(ctx); if (bad) throw new Error(`${theme} sim${sim}-${w}x${h}: ${bad}`); }
    await ctx.js(`document.fonts.ready.then(()=>true)`);
    /* spec 008 FR-113: a steady simulator before every capture, the reference included. PR #535's CI once measured a Clean Office
       page whose agents were added but whose replayed events were never drawn (no animation frame for over 3 s): every theme then
       "differed" from it the same way. settleNow() is true once the agents are listed, the frozen simulator has replayed every
       script and the saved totals are read, and it draws a queued frame at once. Each capture is a fresh page, so nothing is left
       expanded from an earlier one. A wait that times out fails the run instead of measuring a page that is not ready. */
    if (!(await ctx.waitFor(`window.__durbarSimUi&&window.__durbarSimUi.settleNow()`, 8000))) throw new Error(`${theme} sim${sim}-${w}x${h}: the simulator never became steady (agents listed, scripts replayed, totals read)`);
    await needHooks(`${theme} sim${sim}-${w}x${h}`);
    // agents go to the lobby after about 600 ms (instant with reduced motion): wait until somebody is there
    // (spec 068: not the coffee corner, where an agent on a break stands at once; spec 008 FR-113: on a steady simulator)
    if (!(await ctx.waitFor(`window.__durbarSimUi&&window.__durbarSimUi.settleNow()&&!!document.querySelector('.place.busy:not([data-place="coffee"]):not([data-place="boss"]):not([data-place="bank"])')`, 8000))) throw new Error(`${theme} sim${sim}-${w}x${h}: nobody reached a place in the lobby`);
    // the pointer of the virtual display rests mid-window: a hover style (a theme may nudge a card by 1px) is not layout
    ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 0, y: 0 });
    await ctx.sleep(300);
    // a settled layout: measure until two snapshots 300 ms apart agree (a slow runner, macOS in CI, once caught the reference
    // mid-change: every theme then "differed" from it the same way)
    if (stale) await staleFit(`${theme} sim${sim}-${w}x${h}`);
    let base = await ctx.js(`(${measure.toString()})()`);
    for (let i = 0; i < 10; i++) {
      await ctx.sleep(300);
      const again = await ctx.js(`(${measure.toString()})()`);
      if (JSON.stringify(again) === JSON.stringify(base)) break;
      base = again;
    }
    // the theme's real fonts: the office check's own overlap, clipping, header and font-size rules on this layout
    const real = [await ctx.js(`(${pageCheck.toString()})(false, 5)`)];
    /* the `+N more` chip is looked for and opened in the forced font (spec 035 FR-414, delta 2026-11-24): which helpers a strip shows follows the font it is drawn in */
    await ctx.js(`(${measure.toString()})(null, true)`);
    const more = await ctx.js(`(()=>{const m=document.querySelector('#stage .more[aria-expanded="false"]');if(!m)return false;m.click();return true})()`);
    let expanded = null;
    if (more) { await ctx.sleep(300); expanded = await ctx.js(`(${measure.toString()})()`); real.push(await ctx.js(`(${pageCheck.toString()})(true, 5)`)); }
    else await ctx.js(`(${measure.toString()})(null, 'off')`);
    return { base, expanded, real: real.flatMap((r) => r.problems) };
  };
  const diff = (a, b, wordy) => {
    const out = [];
    for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!(k in a)) { out.push(`${k}: only in the theme`); continue; }
      if (!(k in b)) { out.push(`${k}: missing in the theme`); continue; }
      // place names are a theme's own words (spec 036): their width, and so the seats beside them, may change; the real-font
      // step checks that both stay inside the place's tile. Their top and height must still match.
      const idx = /span\.(pn|prow)$/.test(k) || (wordy && wordy.test(k)) ? [1, 3, 4] : [0, 1, 2, 3, 4];
      if (idx.some((i) => a[k][i] !== undefined && Math.abs(a[k][i] - b[k][i]) > 0.5)) out.push(`${k}: ${a[k].join(',')} -> ${b[k].join(',')}`);
    }
    return out;
  };
  let failed = 0, total = 0;
  const ref = {};
  for (const base of new Set(THEMES.map(refOf))) for (const sim of SIMS) for (const [w, h] of SIZES) ref[`${base} ${sim}-${w}`] = await snap(base, sim, w, h);
  for (const theme of THEMES) {
    for (const sim of SIMS) for (const [w, h] of SIZES) {
      const r = ref[`${refOf(theme)} ${sim}-${w}`], t = await snap(theme, sim, w, h, true);
      total++;
      if (t.real.length) { failed++; console.log(`FAIL ${theme} sim${sim}-${w}x${h} real fonts: ${t.real.slice(0, 6).join('; ')}`); }
      else console.log(`  ok   ${theme} sim${sim}-${w}x${h} real fonts: office checks pass`);
      for (const part of ['base', 'expanded']) {
        if (!r[part] && !t[part]) continue;
        total++;
        const d = r[part] && t[part] ? diff(r[part], t[part]) : [`${part}: only in ${r[part] ? 'the reference' : 'the theme'}`];
        const label = `${theme} sim${sim}-${w}x${h}${part === 'expanded' ? ' +expanded' : ''}`;
        if (d.length) { failed++; console.log(`FAIL ${label}: ${d.length} differences: ${d.slice(0, 8).join('; ')}${d.length > 8 ? ' ...' : ''}`); }
        else console.log(`  ok   ${label} (${Object.keys(r[part]).length} boxes and fonts)`);
      }
    }
  }
  /* spec 102 T220 / FR-263: the arcade's chrome while its world shows (`data-ui="retro"`, its dark tokens) lays the top bar, the List view and Settings out in
     the same boxes as Clean Office's (035 FR-010; 097 FR-130's amendment for this world): with display text neutralised, every box and font size within 0.5 px.
     Both pages are the Real office with the flag open, so the same rows are offered; they differ only in the world, the Photo office's chrome being plain (`ui: "clean"`). */
  if (!process.env.GEOMETRY_NO_WORLD) {
    const surfaces = async (world, w, h) => {
      await H.load({ w, h, query: { sim: '15', simfreeze: '1', officeview: 'real', worldflags: 'retro', world }, ready: 'fit', settle: false });
      if (!(await ctx.waitFor(`window.__durbarSimUi&&window.__durbarSimUi.settleNow()&&document.documentElement.dataset.world===${jsLiteral(world)}`, 8000))) throw new Error(`world ${world}: not shown`);
      await needHooks(`world ${world}`);
      await ctx.js(`document.fonts.ready.then(()=>true)`);
      ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 0, y: 0 });
      const read = async (sel) => { let a = await ctx.js(`(${measure.toString()})(${jsLiteral(sel)})`); for (let i = 0; i < 10; i++) { await ctx.sleep(300); const b = await ctx.js(`(${measure.toString()})(${jsLiteral(sel)})`); if (JSON.stringify(a) === JSON.stringify(b)) break; a = b; } return a; };
      const out = {};
      await ctx.js(`document.getElementById('vList').click();0`);
      await ctx.waitFor(`document.getElementById('vList').getAttribute('aria-pressed')==='true'`, 5000);
      out.list = await read('header, header *, #list, #list *');
      await ctx.js(`window.DurbarScreens.openSettings();0`);
      await ctx.waitFor(`!!document.getElementById('motionSw')`, 5000);
      await ctx.js(`document.getElementById('scrClose').closest('.scr-head').parentElement.dataset.geo='scr';0`); /* Settings' own box, whatever its class */
      out.settings = await read('[data-geo="scr"], [data-geo="scr"] *');
      if (Object.keys(out.settings).length < 20) throw new Error(`world ${world}: Settings has only ${Object.keys(out.settings).length} boxes`);
      if (Object.keys(out.list).length < 20) throw new Error(`world ${world}: the List view has only ${Object.keys(out.list).length} boxes`);
      return out;
    };
    for (const [w, h] of SIZES) {
      const r = await surfaces('photo', w, h), t = await surfaces('retro', w, h);
      for (const part of ['list', 'settings']) {
        total++;
        /* the one text that is the world's own words: Settings' "World's default (Office people)" and "(Retro pixel)" (a bold with no class); its width follows its words, its top and height must still match */
        const d = diff(r[part], t[part], /^\d+ b\.$/);
        if (d.length) { failed++; console.log(`FAIL world retro ${part} ${w}x${h}: ${d.length} differences: ${d.slice(0, 8).join('; ')}${d.length > 8 ? ' ...' : ''}`); }
        else console.log(`  ok   world retro ${part} ${w}x${h} (${Object.keys(r[part]).length} boxes and fonts, beside the plain chrome)`);
      }
    }
  }
  console.log(`\ntheme geometry: ${total - failed}/${total} checks passed, ${failed} failed`);
  if (failed || !total) fs.writeFileSync(process.env.OFFICE_FAIL_MARKER, String(failed || 'none'));
}

// any error (a theme not applied, a page that never fits) fails the run: the app itself exits 0 after a driver error
module.exports = (ctx) => driver(ctx).catch((e) => { console.log('FAIL ' + (e && e.message)); fs.writeFileSync(process.env.OFFICE_FAIL_MARKER, 'error'); });

if (require.main === module) {
  const { spawnSync } = require('child_process');
  { const noBuild = buildProblem(); if (noBuild) { console.error(noBuild); process.exit(2); } }
  const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-geometry-'));
  const marker = path.join(userData, 'geometry.fail');
  const electron = require('electron'); /* path to the binary */
  const env = { ...process.env, DURBAR_DRIVER: __filename, DURBAR_USER_DATA: userData, OFFICE_FAIL_MARKER: marker, DURBAR_SIM: '15', DURBAR_SIM_FREEZE: '1' };
  const args = ['.', '--no-sandbox', '--force-prefers-reduced-motion'];
  const useXvfb = process.platform === 'linux' && !process.env.DISPLAY;
  const [file, argv] = require('./ui-suite.js').launchCommand(useXvfb, electron, args, ''); // spec 008 FR-269: the sized Xvfb screen of the suite, no screen change elsewhere
  const r = spawnSync(file, argv, { cwd: ROOT, env, stdio: 'inherit' });
  if (r.error) { console.error(r.error.message); process.exit(2); }
  process.exit(fs.existsSync(marker) ? 1 : r.status === 0 ? 0 : r.status || 1);
}
