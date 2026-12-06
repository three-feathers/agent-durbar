/*
 * Spec 070 FR-061 (T696, issue #524): Settings > Modern look. The switch flips Flat's modern look (html[data-flat-look]) at once, the choice survives a reload (kept in this
 * window's localStorage 'durbar.flatLook', renderer-only like the logo), the switch is reachable by keyboard with a visible name, and the developer ways (?flatlook=0/1) still win.
 * Simulator only (DURBAR_SIM=15, frozen), no AI credits.
 *
 *   npm run check:ui -- --only check-070-flat-look-switch        (builds first)
 *   SHOTS_OUT=<dir>   where its pictures go (070-switch-settings-<w>x<h>.png; a temporary folder by default)
 *
 * Page mutants (SWITCH_MUTANT=<name>, a patch of window.DurbarFlatLook after the load, so no file is patched and there is no CRLF case; each must die at its own assert text,
 * and the run fails loudly when the mutant changed nothing):
 *   nostore   choose() applies but never writes the storage     -> "the choice survives a reload"
 *   noapply   choose() stores but never changes the page        -> "the switch turns the modern look off at once"
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-070-switch-'));
const SIZES = [[1440, 900], [1280, 800]];
const MUTANT = process.env.SWITCH_MUTANT || '';
const MUTANTS = {
  nostore: `(()=>{const F=window.DurbarFlatLook,o=F.choose;F.choose=function(v){F.set(!!v);return true;};F.__m=1;return 1})()`,
  noapply: `(()=>{const F=window.DurbarFlatLook;F.choose=function(v){try{localStorage.setItem('durbar.flatLook',v?'1':'0');}catch(e){}return true;};F.__m=1;return 1})()`,
};
const STATE = `(()=>{const b=document.getElementById('lookSw');const r=b&&b.getBoundingClientRect();const lab=b&&b.getAttribute('aria-label');
  const row=b&&b.closest('.swrow');const fs=row?parseFloat(getComputedStyle(row.querySelector('b')).fontSize):0;
  return {flag:document.documentElement.hasAttribute('data-flat-look'),ctl:parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--h-ctl'))||0,
    sw:!!b,checked:b&&b.getAttribute('aria-checked'),on:b&&b.classList.contains('on'),vis:!!r&&r.width>0&&r.height>0,label:lab||'',name:row?row.querySelector('b').textContent:'',fontPx:fs,
    stored:(()=>{try{return localStorage.getItem('durbar.flatLook')}catch(e){return 'blocked'}})(),api:typeof (window.DurbarFlatLook||{}).choose}})()`;

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const read = async () => js(STATE);
  const openSettings = async () => {
    await js(`window.DurbarScreens.openSettings()`);
    await H.until(`document.body.classList.contains('screen-open')&&!!document.getElementById('lookSw')`, 10000);
    await js(`document.getElementById('lookSw').scrollIntoView({block:'center'})`);
    await ctx.sleep(250);
  };
  for (const [w, h] of SIZES) {
    const tag = `${w}x${h}`;
    // a clean start: no stored choice, no flag in the address -> on by default, switch on
    await H.load({ w, h });
    await js(`localStorage.removeItem('durbar.flatLook')`);
    await H.load({ w, h });
    await openSettings();
    let s = await read();
    assert.strictEqual(s.api, 'function', `${tag}: DurbarFlatLook.choose exists`);
    assert.ok(s.sw && s.vis, `${tag}: Settings shows the Modern look switch`);
    assert.strictEqual(s.flag, true, `${tag}: the modern look is on by default`);
    assert.strictEqual(s.checked, 'true', `${tag}: the switch starts on`);
    assert.strictEqual(s.name, 'Modern look', `${tag}: the switch has a visible name`);
    assert.ok(/Modern look/.test(s.label), `${tag}: the switch has an accessible name (${s.label})`);
    assert.ok(s.fontPx >= 10.5, `${tag}: its label is at least 10.5 px (${s.fontPx})`);
    assert.strictEqual(s.ctl, 24, `${tag}: --h-ctl is 24 while on`);
    if (MUTANT) {
      assert.ok(MUTANTS[MUTANT], `known SWITCH_MUTANT: ${MUTANT}`);
      await js(MUTANTS[MUTANT]);
      assert.strictEqual(await js(`window.DurbarFlatLook.__m||0`), 1, `SWITCH_MUTANT=${MUTANT} applied to nothing (a no-op mutant proves nothing)`);
    }
    // keyboard: focus the switch and press Space, no pointer
    await js(`document.getElementById('lookSw').focus()`);
    assert.strictEqual(await js(`document.activeElement&&document.activeElement.id`), 'lookSw', `${tag}: the switch takes keyboard focus`);
    await H.key('Space');
    await ctx.sleep(300);
    s = await read();
    assert.strictEqual(s.flag, false, `${tag}: the switch turns the modern look off at once (flag ${s.flag})`);
    assert.strictEqual(s.checked, 'false', `${tag}: the switch shows off`);
    assert.strictEqual(s.ctl, 32, `${tag}: controls are 32 px again (--h-ctl ${s.ctl})`);
    await H.shot(path.join(OUT, `070-switch-off-${tag}.png`), { prep: 'calm' });
    // a reload keeps the choice
    await H.load({ w, h });
    await openSettings();
    s = await read();
    assert.strictEqual(s.flag, false, `${tag}: the choice survives a reload (flag ${s.flag}, stored ${s.stored})`);
    assert.strictEqual(s.checked, 'false', `${tag}: after the reload the switch shows off`);
    assert.strictEqual(s.stored, '0', `${tag}: the choice is stored (${s.stored})`);
    // back on, with a click this time, and again across a reload
    await js(`document.getElementById('lookSw').click()`);
    await ctx.sleep(300);
    s = await read();
    assert.strictEqual(s.flag, true, `${tag}: the switch turns the modern look back on at once`);
    assert.strictEqual(s.ctl, 24, `${tag}: controls are 24 px again`);
    await H.shot(path.join(OUT, `070-switch-on-${tag}.png`), { prep: 'calm' });
    await H.load({ w, h });
    assert.strictEqual((await read()).flag, true, `${tag}: on survives a reload`);
    // developer ways stay: the address wins over the stored choice
    await js(`localStorage.setItem('durbar.flatLook','1')`);
    await H.load({ w, h, query: { flatlook: '0' } });
    assert.strictEqual((await read()).flag, false, `${tag}: ?flatlook=0 still wins over a stored on`);
    await js(`localStorage.setItem('durbar.flatLook','0')`);
    await H.load({ w, h, query: { flatlook: '1' } });
    assert.strictEqual((await read()).flag, true, `${tag}: ?flatlook=1 still wins over a stored off`);
    await js(`localStorage.removeItem('durbar.flatLook')`);
  }
  console.log('[070-switch] PASS');
};
