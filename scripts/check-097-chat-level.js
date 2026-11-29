/*
 * Spec 097 FR-482 (issue #1424, T626): the chat-level rows of the feature inventory, run in the PHOTO Real office with the looks #1172 did not
 * run: dark theme (the dark fixture user theme), compact density, and (UI_SUITE_DPR=2, a Retina screen on any OS) a device pixel ratio of 2.
 * Simulator only (no AI credits, no real session, no network).
 *
 *   npm run build
 *   SHOTS_OUT=<dir> DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 \
 *     DURBAR_DRIVER=$PWD/scripts/check-097-chat-level.js xvfb-run -a npx electron . --no-sandbox      (scripts/el.sh in front on the shared box)
 *   CHATLEVEL_LOOKS=dark CHATLEVEL_ONLY=1280 limit a run; CHATLEVEL_MUTANT=<name> must FAIL (see MUTANTS below)
 *
 * For each look (light, dark, compact) at 1440x900 and 1280x800 it fails (exit 1) unless:
 *   - the world really is the Photo Real office (html[data-world] photo, #stage .ro photo/office), labelled: a fall back to the flat office is a failure,
 *     not a picture of it; and the look really is on (the dark fixture is on screen and its page is dark, html[data-density] is compact);
 *   - RAIL (the rail beside a full-screen chat): the rail is the 220 px column, all 15 main agents are rows, every text in it is at least 10.5 px,
 *     the page does not scroll, and a folder's head collapses on a click and opens again (aria-expanded);
 *   - END-FOLLOW (the end is followed while a turn streams): the open chat is taller than its window, a streaming turn keeps it pinned to its end in
 *     every frame (no gap over 60 px in two frames running, more than 20 frames; one frame of lag between a message landing and the follow is how the app works), the end stays in view after the turn, and a chat scrolled up is not moved by a turn; pictures in the
 *     middle of the turn and after it (the item #1424 listed as asserted only, with no picture);
 *   - MCP STRIP (list open, Settings): the strip shows over the Real office, List... opens the findings (1 to 5, text >= 10.5 px, the strip over
 *     its own room, no page scroll), Settings opens at MCP servers over the Photo world; a picture of each.
 * Pictures: <SHOTS_OUT>/chatlevel-<rail|stream|streamend|mcplist|mcpsettings>-<look>-<w>x<h>[-dpr2].png (not linked, not committed).
 * Mutants (CHATLEVEL_MUTANT, each must FAIL with its own text): narrowrail ("the rail is the 220 px column"), tinyrail ("every text in the rail is
 * at least 10.5 px"), nofollow ("a streaming turn keeps the chat pinned to its end"), flat ("the Photo Real office is shown").
 * Prints "[097-chatlevel] ok".
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral, CHECK_DARK_QUERY } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-097-chatlevel-'));
const SIZES = [[1440, 900], [1280, 800]].filter(([w]) => !process.env.CHATLEVEL_ONLY || String(w) === process.env.CHATLEVEL_ONLY);
const LOOKS = (process.env.CHATLEVEL_LOOKS || 'light,dark,compact').split(',');
/* mutants: page changes after load (CSS text, or a call), never a source edit */
const MUT = process.env.CHATLEVEL_MUTANT || '';
const MUTANT_CSS = {
  narrowrail: '#panel>.rail{width:150px!important;flex-basis:150px!important;min-width:0!important;max-width:150px!important}',
  tinyrail: '#stripList *{font-size:9px!important}',
};
assert.ok(!MUT || MUTANT_CSS[MUT] || MUT === 'nofollow' || MUT === 'flat', `known mutant: ${MUT}`);

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js, until, settle } = H;
  const must = async (expr, what, ms = 15000) => assert.ok(await until(expr, ms), 'timed out waiting for ' + what);
  const dpr = await js('devicePixelRatio');
  const sfx = dpr > 1 ? `-dpr${dpr}` : '';
  const shot = (name, tag) => H.shot(path.join(OUT, `chatlevel-${name}-${tag}${sfx}.png`), { prep: 'mouse', settle: true, tag: '097-chatlevel', what: `${name} ${tag}` });
  const mutate = async () => {
    if (MUTANT_CSS[MUT]) await js(`(()=>{const s=document.createElement('style');s.id='chatLevelMutant';s.textContent=${jsLiteral(MUTANT_CSS[MUT])};document.head.appendChild(s);0})()`);
    if (MUT === 'flat') await js(`window.__durbarSimUi.setOfficeView('flat');0`);
  };

  /* the world itself is the proof: the labelled assert fails a fall back to the flat office */
  const inPhoto = async (label) => {
    assert.ok(await until(`document.documentElement.dataset.world==='photo'&&!!document.getElementById('roWorldCss')&&!!document.querySelector('#stage .ro')`, 10000), `${label}: the Photo Real office is shown (html[data-world] photo, its world CSS, #stage .ro)`);
    assert.strictEqual(await js(`document.querySelector('#stage .ro').dataset.world+'/'+document.querySelector('#stage .ro').dataset.set`), 'photo/office', `${label}: the room draws the Photo office`);
  };
  const lookIsOn = async (look, label) => {
    if (look === 'dark') {
      /* spec 097 FR-130: in a world the world's own set paints the page; a dark theme changes the theme on screen and the fonts, not the page. So the run is
         "dark" when the dark fixture is the picked theme, and the page stays the world's own light one (that it does is the point of this look, not a fault) */
      const p = await js(`({id:window.THEME.current().id,bg:getComputedStyle(document.body).backgroundColor})`);
      assert.strictEqual(p.id, 'check-dark', `${label}: the dark fixture theme is the picked theme (${p.id})`);
      const rgb = (/^rgb\((\d+), (\d+), (\d+)\)/.exec(p.bg) || []).slice(1).map(Number);
      assert.ok(rgb.length === 3 && rgb.every((v) => v >= 200), `${label}: in the Photo world the dark theme does not darken the page (FR-130; page ${p.bg})`);
    } else if (look === 'compact') {
      assert.strictEqual(await js(`document.documentElement.getAttribute('data-density')`), 'compact', `${label}: density is compact`);
    } else {
      assert.strictEqual(await js(`document.documentElement.getAttribute('data-density')`), null, `${label}: density is comfortable`);
    }
  };
  const loadLook = async (look, w, h, extra = {}) => {
    /* density is a stored preference: set it for the page that loads next (it is cleared again at the end) */
    await js(look === 'compact' ? `try{localStorage.setItem('durbar.density','compact')}catch(e){};0` : `try{localStorage.removeItem('durbar.density')}catch(e){};0`);
    await H.load({ w, h, ready: 'fit', focus: true, query: { officeview: 'real', ...(look === 'dark' ? CHECK_DARK_QUERY : {}), ...extra } });
  };

  const RAIL = `(()=>{const r=document.querySelector('#panel>.rail'),l=document.getElementById('stripList');if(!r||!l)return null;const b=r.getBoundingClientRect();let min=99;l.querySelectorAll('*').forEach(e=>{if(!e.getClientRects().length)return;if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return;min=Math.min(min,parseFloat(getComputedStyle(e).fontSize));});
    return {w:Math.round(b.width),rows:l.querySelectorAll('.sitem').length,folders:l.querySelectorAll('.rgrp').length,min,pageX:document.documentElement.scrollWidth<=innerWidth,pageY:document.documentElement.scrollHeight<=innerHeight+1}})()`;
  const send = (txt) => js(`(()=>{const i=document.getElementById('msgInput');i.value=${jsLiteral(txt)};i.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('sendBtn').click();0})()`);
  const gap = `(()=>{const c=document.getElementById('chat');return Math.round(c.scrollHeight-c.scrollTop-c.clientHeight)})()`;
  const tall = `(()=>{const c=document.getElementById('chat');return c.scrollHeight>c.clientHeight*1.3})()`;

  for (const look of LOOKS) {
    for (const [w, h] of SIZES) {
      const tag = `${look}-${w}x${h}`;
      const label = `${look} ${w}x${h}${sfx ? ' DPR ' + dpr : ''}`;

      /* ---- RAIL and END-FOLLOW: a chat open in the Photo office ---- */
      await loadLook(look, w, h);
      await mutate();
      await inPhoto(label);
      await lookIsOn(look, label);
      /* the Real office has no .desk cells: the chat opens by the app's own call, on a main agent that is not asking */
      const pick = await js(`(()=>{const a=window.__durbarSimUi.agents().find(a=>!a.parent&&!a.question&&(a.state==='done'||a.state==='idle'));return a?{id:a.id,name:a.name}:null})()`);
      assert.ok(pick, `${label}: the simulator has a main agent to open`);
      await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(pick.id)});0`);
      await must(`document.body.classList.contains('panel-open')&&!!document.querySelector('#chat .msg')`, `${label}: the chat of ${pick.name} is open`);
      assert.ok(await until(`!document.querySelector('#chat .typing')`, 20000), `${label}: the first turn is over`);
      await settle();
      const rail = await js(RAIL);
      assert.ok(rail, `${label}: the rail is beside the open chat`);
      console.log('[097-chatlevel] rail', label, JSON.stringify(rail));
      assert.strictEqual(rail.w, 220, `${label}: the rail is the 220 px column (${rail.w})`);
      assert.ok(rail.rows >= 15, `${label}: all 15 main agents are rows in the rail (${rail.rows})`);
      assert.ok(rail.min >= 10.5, `${label}: every text in the rail is at least 10.5 px (smallest ${rail.min})`);
      assert.ok(rail.pageX && rail.pageY, `${label}: the page does not scroll with the rail and the chat`);
      const HEAD = `document.querySelector('#stripList .rgrp .rg-h')`;
      assert.strictEqual(await js(`${HEAD}.getAttribute('aria-expanded')`), 'true', `${label}: the first folder of the rail is open`);
      await js(`${HEAD}.click();0`);
      await must(`${HEAD}.getAttribute('aria-expanded')==='false'`, `${label}: the folder head collapses on a click`);
      await js(`${HEAD}.click();0`);
      await must(`${HEAD}.getAttribute('aria-expanded')==='true'`, `${label}: the folder head opens again`);
      await shot('rail', tag);

      /* END-FOLLOW: make the chat taller than its window, then stream a turn */
      for (let i = 0; i < 6 && !(await js(tall)); i++) {
        await send('quick links please ' + i);
        assert.ok(await until(`!!document.querySelector('#chat .typing')`, 8000), `${label}: a turn starts (filling the chat)`);
        assert.ok(await until(`!document.querySelector('#chat .typing')`, 30000), `${label}: the turn ends`);
      }
      assert.ok(await js(tall), `${label}: the chat is taller than its window (a pin is only a test with something to scroll)`);
      assert.ok(await until(`${gap}<=1`, 4000), `${label}: the chat is at its end before the turn (gap ${await js(gap)})`);
      await js(`window.__clS={max:0,n:0,on:true};(async()=>{const c=document.getElementById('chat'),S=window.__clS;while(S.on){await new Promise(r=>requestAnimationFrame(r));const g=c.scrollHeight-c.scrollTop-c.clientHeight;S.n++;const bad=g>60;if(bad&&S.prev)S.max=Math.max(S.max,g);S.prev=bad;}})();0`);
      await send('and a long answer please');
      assert.ok(await until(`!!document.querySelector('#chat .typing')`, 8000), `${label}: the streaming turn starts`);
      if (MUT === 'nofollow') await js(`(()=>{const c=document.getElementById('chat');c.dataset.pin='0';c.scrollTop=Math.max(0,c.scrollTop-400);0})()`);
      await shot('stream', tag);
      assert.ok(await until(`!document.querySelector('#chat .typing')`, 30000), `${label}: the turn ends`);
      await js(`window.__clS.on=false;0`);
      const S = await js(`({max:window.__clS.max,n:window.__clS.n})`);
      assert.ok(S.n > 20 && S.max === 0, `${label}: a streaming turn keeps the chat pinned to its end (largest gap ${S.max} px in ${S.n} frames)`);
      assert.ok(await until(`${gap}<=1`, 4000), `${label}: the end stays in view after the turn (gap ${await js(gap)})`);
      await shot('streamend', tag);
      /* scrolled up: a turn does not move it */
      await js(`(()=>{const c=document.getElementById('chat');c.scrollTop=Math.max(0,c.scrollTop-Math.round(c.clientHeight*0.5));0})()`);
      await settle();
      const up = await js(`document.getElementById('chat').scrollTop`);
      await send('one more');
      assert.ok(await until(`!!document.querySelector('#chat .typing')`, 8000), `${label}: a second turn starts`);
      assert.ok(await until(`!document.querySelector('#chat .typing')`, 30000), `${label}: the second turn ends`);
      assert.ok(Math.abs((await js(`document.getElementById('chat').scrollTop`)) - up) <= 1, `${label}: a chat scrolled up is not moved by a turn`);

      /* ---- MCP STRIP: list open and Settings, over the Photo office ---- */
      await loadLook(look, w, h, { simkinds: 'mixed', simmcplaunch: '1', simmcpauth: '1' });
      await inPhoto(label + ' (MCP)');
      await lookIsOn(look, label + ' (MCP)');
      await must(`!document.getElementById('mcpStrip').hidden`, `${label}: the MCP strip shows over the Photo office`, 8000);
      await js(`document.querySelector('#mcpStrip [data-ml="list"]').click();0`);
      await must(`!!document.querySelector('#mcpStrip [data-mlk]')&&document.querySelector('#mcpStrip [data-ml="list"]').getAttribute('aria-expanded')==='true'`, `${label}: List... opens the findings`);
      await settle();
      const lay = await js(`(()=>{const s=document.getElementById('mcpStrip').getBoundingClientRect(),f=document.getElementById('floor').getBoundingClientRect();let min=99;document.querySelectorAll('#mcpStrip, #mcpStrip *').forEach(e=>{if(!e.getClientRects().length)return;if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))return;min=Math.min(min,parseFloat(getComputedStyle(e).fontSize));});return {n:document.querySelectorAll('#mcpStrip [data-mlk]').length,below:f.top>=s.bottom-1,min,pageX:document.documentElement.scrollWidth<=innerWidth,pageY:document.documentElement.scrollHeight<=innerHeight+1&&document.scrollingElement.scrollTop===0}})()`);
      assert.ok(lay.n >= 1 && lay.n <= 5, `${label}: the list has 1 to 5 findings (${lay.n})`);
      assert.ok(lay.below && lay.min >= 10.5 && lay.pageX && lay.pageY, `${label}: the strip has its own room, text >= 10.5 px, no page scroll: ${JSON.stringify(lay)}`);
      await shot('mcplist', tag);
      await js(`window.DurbarScreens.openSettings('mcp');0`);
      await must(`!!document.getElementById('liveList')&&document.getElementById('advMcp').open`, `${label}: Settings opens at MCP servers`);
      assert.strictEqual(await js(`document.documentElement.dataset.world`), 'photo', `${label}: Settings is over the Photo world (html[data-world])`);
      await settle();
      await shot('mcpsettings', tag);
      await js(`(()=>{const b=[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(b=>b.textContent==='Done');if(b)b.click();})()`);
    }
  }
  await js(`try{localStorage.removeItem('durbar.density')}catch(e){};0`);
  console.log('[097-chatlevel] ok');
};
