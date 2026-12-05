/*
 * Spec 070 FR-075 (T694, issue #524, the owner's audit of 2026-12-03): in Flat's modern look (html[data-flat-look]) a native or custom select is as high as
 * the 24 px buttons beside it, and the chevron of a `.select-wrap` is centred in its select. Simulator only (DURBAR_SIM=15, frozen), no AI credits.
 *
 *   npm run check:ui -- --only check-070-flat-look-align        (builds first)
 *   SHOTS_OUT=<dir>   where its pictures go (070-align-<screen>-<w>x<h>.png; a temporary folder by default)
 *
 * Relative terms only (Linux, macOS and Windows draw other fonts and native selects, so no pixel positions): the chevron's centre against the select's centre
 * (within 1.5 px, one px above it, the optical offset the 32 px control has), the chevron wholly inside the select, the flag-on offset equal to the flag-off one,
 * every visible select of the top bar, Settings and the defaults popover as high as --h-ctl (24 px) with the flag on.
 * Fails (exit 1) at 1440x900 and 1280x800 when:
 *   - a `.select-wrap` chevron is not centred in its select, or leaves it, or sits where the flag-off look puts it plus the height difference;
 *   - a visible select in those screens is not --h-ctl high;
 *   - the flag-off look (flatlook=0) changed: its select is not 32 px high or its chevron is not 1 px above the select's centre.
 * Page mutants (ALIGN_MUTANT=<name>, a style added to the loaded page, so no file is patched and there is no CRLF case; each must die at its own assert text, and the
 * run fails loudly when the mutant changed nothing):
 *   chevtop   `.select-wrap::after{top:12px}` back (the 32 px value)     -> "the chevron is centred in its select"
 *   selheight Settings selects at 26 px again                             -> "every select is as high as the control"
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-070-align-'));
const SIZES = [[1440, 900], [1280, 800]];
const MUTANT = process.env.ALIGN_MUTANT || '';
const MUTANT_CSS = {
  chevtop: 'html .select-wrap::after{top:12px!important}',
  selheight: 'html :is(.plrow,.fl-folder,.swrow) select{height:26px!important}',
};
/* every visible select (and its sibling-free box) and every `.select-wrap` chevron, measured as boxes */
const READ = `(()=>{const vis=e=>e.getClientRects().length>0&&getComputedStyle(e).visibility!=='hidden';
  const ctl=parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--h-ctl'))||0;
  const chev=[...document.querySelectorAll('.select-wrap')].filter(vis).map(w=>{const s=w.querySelector('select'),r=s.getBoundingClientRect(),wr=w.getBoundingClientRect(),a=getComputedStyle(w,'::after');
    const top=wr.top+parseFloat(a.top),h=parseFloat(a.height);return {id:s.id,selH:r.height,selCy:(r.top+r.bottom)/2,chevTop:top,chevBottom:top+h,chevCy:top+h/2,afterTop:a.top}});
  const sels=[...document.querySelectorAll('select')].filter(vis).map(s=>({id:s.id||s.className||'select',h:s.getBoundingClientRect().height}));
  return {ctl,chev,sels,flag:document.documentElement.hasAttribute('data-flat-look')}})()`;

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const read = async () => js(READ);
  const mutate = async () => {
    if (!MUTANT) return;
    const css = MUTANT_CSS[MUTANT];
    assert.ok(css, `known ALIGN_MUTANT: ${MUTANT}`);
    await js(`(()=>{const s=document.createElement('style');s.id='alignMutant';s.textContent=${jsLiteral(css)};document.head.appendChild(s);return 1})()`);
    await ctx.sleep(300);
  };
  for (const [w, h] of SIZES) {
    // the flag-off look: the offset the chevron has in the 32 px control
    await H.load({ w, h, query: { flatlook: '0' } });
    const off = await read();
    assert.strictEqual(off.flag, false, 'flatlook=0: no data-flat-look');
    assert.ok(off.chev.length >= 1, `the flag-off top bar has its folder select (${off.chev.length})`);
    const offOff = off.chev.map((c) => +(c.chevCy - c.selCy).toFixed(2));
    for (const [i, c] of off.chev.entries()) {
      assert.strictEqual(c.selH, 32, `off: the select is 32 px high (${c.id}: ${c.selH})`);
      assert.ok(Math.abs(offOff[i] + 1) <= 0.6, `off: the chevron is 1 px above the select's centre, as before (${c.id}: ${offOff[i]})`);
    }
    // the flag-on look
    const checkOn = async (tag) => {
      const on = await read();
      assert.strictEqual(on.flag, true, `${tag}: data-flat-look set`);
      assert.strictEqual(on.ctl, 24, `${tag}: --h-ctl is 24`);
      for (const c of on.chev) {
        const d = c.chevCy - c.selCy;
        console.log(`[070-align] ${tag} ${w}x${h} chevron ${c.id || '(select)'}: select ${c.selH}px, centre offset ${d.toFixed(2)} px`);
        assert.ok(Math.abs(d + 1) <= 0.6, `${tag} ${w}x${h}: the chevron is centred in its select (offset ${d.toFixed(2)} px, wanted -1 within 0.6; select ${c.id} ${c.selH} px, after top ${c.afterTop})`);
        assert.ok(c.chevTop >= c.selCy - c.selH / 2 && c.chevBottom <= c.selCy + c.selH / 2, `${tag} ${w}x${h}: the chevron is inside its select (${c.id})`);
        assert.ok(Math.abs(d - offOff[0]) <= 0.6, `${tag} ${w}x${h}: the chevron sits where the flag-off look puts it, relative to the select's middle (${d.toFixed(2)} vs ${offOff[0]})`);
      }
      const bad = on.sels.filter((s) => Math.abs(s.h - on.ctl) > 0.6);
      assert.deepStrictEqual(bad, [], `${tag} ${w}x${h}: every select is as high as the control (${on.ctl} px)`);
      return on;
    };
    await H.load({ w, h, query: { flatlook: '1' } });
    await mutate();
    if (MUTANT === 'chevtop') assert.ok((await read()).chev.every((c) => c.afterTop === '12px'), 'ALIGN_MUTANT=chevtop applied to nothing (a no-op mutant proves nothing)');
    await checkOn('office');
    await H.shot(path.join(OUT, `070-align-office-${w}x${h}.png`), { prep: 'calm' });
    // Tools: a second `.select-wrap` (the agent scope)
    await js(`document.getElementById('toolsBtn').click()`);
    await H.until(`document.body.classList.contains('screen-open')&&!!document.querySelector('#screen .select-wrap')`, 10000);
    const tools = await checkOn('tools');
    assert.ok(tools.chev.length >= 1, 'the Tools screen shows its select-wrap');
    // Settings: every select in the page
    await H.load({ w, h, query: { flatlook: '1' } });
    await mutate();
    await js(`window.DurbarScreens.openSettings()`);
    await H.until(`document.body.classList.contains('screen-open')&&document.querySelectorAll('#screen select').length>=8`, 10000);
    if (MUTANT === 'selheight') assert.ok((await read()).sels.some((s) => s.h === 26), 'ALIGN_MUTANT=selheight applied to nothing (a no-op mutant proves nothing)');
    const st = await checkOn('settings');
    assert.ok(st.sels.length >= 8, `Settings shows its selects (${st.sels.length})`);
    await H.shot(path.join(OUT, `070-align-settings-${w}x${h}.png`), { prep: 'calm' });
    // the defaults popover (two selects)
    await H.load({ w, h, query: { flatlook: '1' } });
    await mutate();
    await js(`document.getElementById('defaultsBtn').click()`);
    await H.until(`!!document.getElementById('permMode')&&document.getElementById('permMode').getClientRects().length>0`, 10000);
    const dp = await checkOn('defaults');
    assert.ok(dp.sels.length >= 3, `the defaults popover shows its selects (${dp.sels.length})`);
    await H.shot(path.join(OUT, `070-align-defaults-${w}x${h}.png`), { prep: 'calm' });
  }
  console.log('[070-align] PASS');
};
