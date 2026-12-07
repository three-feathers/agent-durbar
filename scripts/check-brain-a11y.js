/*
 * Spec 106 T007 (FR-090..FR-093, FR-095, FR-096, SC-004): the dock by keyboard and screen reader, in the simulator, at 1440x900 and 1280x800, in Flat, the Photo office,
 * the Retro arcade and the Prehistoric cave (dark in Flat, the Photo office and the arcade; light in the cave). No credits. In ui-suite.js; `node scripts/ui-suite.js --only check-brain-a11y`.
 * It fails (exit 1) when:
 *   - real Tab presses from the dock's title do not reach, in this order, Legend, the one lobe-word stop, Latest steps, Collapse, then Your door's rows (FR-092), or a stop has no name;
 *   - a focused control has no ring (outline under 2 px), a ring under 3:1 against what is around it (resolved colours, FR-093), is outside the window or the rail, or is covered by something else;
 *   - the page's one polite region (#srAnnounce, FR-091) does not say the sentence "<name> is ..." when the tool kind changes, says it when only the step changes, says it twice within 5 s,
 *     says anything on opening a chat, or the sentence overwrites a text the chat's own region said less than 3 s before (the chat's text must be read whole, the brain's comes after);
 *   - Settings > Brain view has no "Say who needs you" switch, it is on by default, or (on) the count "Your door: N items" is not said once when it changes, is said again inside 10 s,
 *     is said while the person types (focus in an editable field, input in the last 2 s) or is said when off (FR-095);
 *   - under forced colours (emulated) the dock keeps a background image or a shadow, the text is not on the system background at 4.5:1, the brain is not Still (FR-096);
 *   - under protanopia, deuteranopia or tritanopia (emulated) a failed step is not the words "failed" in the card and the sentence, or the lit lobe has no word (FR-016, FR-096).
 * `BRAIN_A11Y_MUTANT=<name>` is for the mutant runs (spec delta 2026-12-07): `ring` takes the ring off the Legend button; `ann` makes the page say every step; `nokey` presses no Ctrl+Shift+B (T009's shortcut steps must then fail).
 *   - (T009, FR-094) real Ctrl/⌘+Shift+B presses: the key does not open a collapsed rail and focus Legend (ring and all) from the message box, moves on a second press, acts under the palette,
 *     the ? sheet lacks the row, Settings > Keyboard lacks the third row or a refusal names no owner, or a rebind or Reset does not take (Flat, both sizes).
 * Pictures (looked at by the author): <SHOTS_OUT>/106-a11y-<world>-<w>x<h>.png (the focus ring on Legend, Latest steps and a lobe word), 106-a11y-forced-<world>-<w>x<h>.png
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');

const MUTANT = process.env.BRAIN_A11Y_MUTANT || '';
const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-106-a11y-'));
const SIZES = [[1440, 900], [1280, 800]];
const WORLDS = [
  { id: 'flat', query: {} },
  { id: 'photo', query: { officeview: 'real' } },
  { id: 'retro', query: { officeview: 'real', world: 'retro', worldflags: 'retro' } },
  { id: 'cave', query: { officeview: 'real', world: 'cave', worldflags: 'cave' } },
];

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const dbg = () => { const d = ctx.win.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d; };
  const emulate = (features) => dbg().sendCommand('Emulation.setEmulatedMedia', { features });
  const vision = (type) => dbg().sendCommand('Emulation.setEmulatedVisionDeficiency', { type });
  const emit = (e) => js(`void window.__durbarSimEmit(Object.assign({timestamp:Date.now()},${jsLiteral(e)}));0`);
  const must = async (expr, what, ms = 15000) => assert.ok(await H.until(expr, ms), 'timed out waiting for ' + what);
  const openChat = async (id) => {
    await js(`(()=>{const d=document.querySelector('#stage .desk[data-id="'+CSS.escape(${jsLiteral(id)})+'"],#stage .ro-plate[data-id="'+CSS.escape(${jsLiteral(id)})+'"]');if(d)d.click();})()`);
    await must(`document.body.classList.contains('panel-open')&&!!document.getElementById('chat')&&window.__durbarSimUi.brain.host()&&window.__durbarSimUi.brain.host().shown()===${jsLiteral(id)}&&!!document.querySelector('#brainRail .bv')`, 'the chat and its dock of ' + id);
  };
  /* the page's one polite region: every text it is given, with the time (the page's own clock) */
  const recordRegion = () => js(`(()=>{window.__ann=[];if(window.__annObs)window.__annObs.disconnect();const el=document.getElementById('srAnnounce');window.__annObs=new MutationObserver(()=>{const t=el.textContent;if(t)window.__ann.push({t:Date.now(),text:t});});window.__annObs.observe(el,{childList:true,characterData:true,subtree:true});0})()`);
  const said = () => js(`window.__ann.slice()`);
  const brainSaid = (name) => async () => (await said()).filter((a) => a.text.startsWith(name + ' ') || a.text.startsWith(name + ':'));
  const sleep = (ms) => ctx.sleep(ms);

  /* one Tab stop, as the page reports it */
  const stopInfo = () => js(`(()=>{const e=document.activeElement;if(!e||e===document.body)return null;const rail=document.getElementById('brainRail'),inRail=rail.contains(e),cs=getComputedStyle(e),r=e.getBoundingClientRect(),rr=rail.getBoundingClientRect();
    const col=(c)=>{const n=(String(c).match(/-?[\\d.]+/g)||[]).map(Number);return {c:n.slice(0,3),a:n.length>3?n[3]:1};},over=(f,b)=>f.c.map((v,i)=>v*f.a+b[i]*(1-f.a));
    /* what is around the ring: the parent's background, composited up through its ancestors over the page's white */
    let base=[255,255,255];const chain=[];for(let p=e.parentElement;p;p=p.parentElement)chain.push(p);
    for(let i=chain.length-1;i>=0;i--){const b=col(getComputedStyle(chain[i]).backgroundColor);if(b.a>0)base=over(b,base);}
    const lum=(a)=>{const f=a.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*f[0]+0.7152*f[1]+0.0722*f[2];},ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
    const ring=col(cs.outlineColor), ringRgb=over(ring,base), w=parseFloat(cs.outlineWidth)||0, hit=document.elementFromPoint(Math.round(r.left+r.width/2),Math.round(r.top+r.height/2));
    const name=e.getAttribute('aria-label')||e.textContent.trim().replace(/\\s+/g,' ');
    return {id:e.id||'',bv:e.dataset.bv||'',door:e.dataset.door||'',lab:e.dataset.g||'',cls:String(e.className),inRail,name,ringWidth:cs.outlineStyle==='none'?0:w,ringRatio:Math.round(ratio(ringRgb,base)*100)/100,
      inside:r.left>=rr.left-0.5&&r.right<=rr.right+0.5&&r.top>=rr.top-0.5&&r.bottom<=rr.bottom+0.5&&r.top>=0&&r.bottom<=innerHeight,covered:!(hit&&(hit===e||e.contains(hit)||hit.contains(e)))};})()`);

  /* ---- Settings > Brain view > Say who needs you: off by default, a switch (FR-095) */
  const doorSayState = () => js(`(()=>{const b=document.getElementById('brainDoorSw');return b?b.getAttribute('aria-checked'):null;})()`);
  const settingsDoorSay = async (want) => {
    await js(`document.getElementById('backBtn')&&document.getElementById('backBtn').click()`);
    await must(`!document.body.classList.contains('panel-open')`, 'the office');
    await js(`document.getElementById('settingsBtn').click()`);
    await must(`!!document.getElementById('brainDoorSw')`, 'Settings > Say who needs you');
    const was = await doorSayState();
    if (want !== undefined && (was === 'true') !== want) await js(`document.getElementById('brainDoorSw').click()`);
    if (want !== undefined) await must(`document.getElementById('brainDoorSw').getAttribute('aria-checked')===${jsLiteral(String(want))}&&document.getElementById('brainDoorMsg').textContent.length>0`, 'the switch ' + want);
    const label = await js(`document.getElementById('brainDoorSw').getAttribute('aria-label')`);
    await js(`document.getElementById('scrClose').click()`);
    await must(`!document.getElementById('brainDoorSw')`, 'Settings closed');
    return { was, label };
  };

  for (const world of WORLDS) {
    for (const [w, h] of SIZES) {
      const tag = `${world.id}-${w}x${h}`;
      const real = !!world.query.officeview;
      const SEL = real ? '#stage .ro-plate[data-id]' : '#stage .desk[data-id]';
      await H.load({ w, h, query: { ...world.query, sim: '2', simfreeze: '1' }, ready: `document.querySelectorAll(${jsLiteral(SEL)}).length>=2`, readyMs: 30000 });
      const two = await js(`[...new Set([...document.querySelectorAll(${jsLiteral(SEL)})].map(d=>d.dataset.id))]`);
      const id = two[0];
      const name = await js(`(window.__durbarSimUi.agents().find(a=>a.id===${jsLiteral(id)})||{}).name||''`);
      await openChat(id);
      await js(`window.__errs=[];addEventListener('error',e=>window.__errs.push(String(e.message)));0`);

      // ---- FR-091: the sentence in the one polite region
      await recordRegion();
      await sleep(600);
      assert.deepStrictEqual((await said()).filter((a) => a.text.startsWith(name)), [], `opening a chat says nothing of the brain in ${tag}`);
      const t0 = Date.now();
      await emit({ type: 'toolCall', sessionId: id, callId: 'a-1', tool: 'view', phase: 'start', args: { path: 'src/registry.ts' } });
      await must(`window.__ann.some(a=>a.text.indexOf(${jsLiteral(name + ' ')})===0)`, `the sentence of a new tool kind in ${tag}`, 6000);
      const first = (await brainSaid(name)())[0];
      assert.ok(/^\S.* is reading /.test(first.text) || first.text.startsWith(name + ' is '), `the sentence is "<name> is ..." (${first.text}) in ${tag}`);
      // the same kind again: not news
      await emit({ type: 'toolCall', sessionId: id, callId: 'a-2', tool: 'view', phase: 'start', args: { path: 'src/other.ts' } });
      await sleep(1500);
      assert.strictEqual((await brainSaid(name)()).length, MUTANT === 'ann' ? 2 : 1, `a second step of the same kind is not announced in ${tag}`);
      // a new kind inside 5 s of the last: held until 5 s have passed, said once
      await emit({ type: 'toolCall', sessionId: id, callId: 'a-3', tool: 'edit', phase: 'start', args: { path: 'src/registry.ts' } });
      await sleep(1200);
      assert.strictEqual((await brainSaid(name)()).length, 1, `a new kind 2 s after the last sentence waits in ${tag}`);
      await must(`window.__ann.filter(a=>a.text.indexOf(${jsLiteral(name + ' ')})===0).length>=2`, `the held sentence in ${tag}`, 8000);
      const two1 = await brainSaid(name)();
      assert.ok(two1[1].t - two1[0].t >= 4900, `two sentences are at least 5 s apart (${two1[1].t - two1[0].t} ms) in ${tag}`);
      assert.ok(/edit|chang|writ/i.test(two1[1].text), `the held sentence is the newest one's (${two1[1].text}) in ${tag}`);
      // the chat's own region is speaking: the brain waits and does not overwrite it
      await sleep(4200);
      await js(`window.__durbarSimUi.announce('Chat text that must be read whole')`);
      await emit({ type: 'toolCall', sessionId: id, callId: 'a-4', tool: 'bash', phase: 'start', args: { command: 'npm test' } });
      await must(`window.__ann.filter(a=>a.text.indexOf(${jsLiteral(name + ' ')})===0).length>=3`, `the sentence after the chat's text in ${tag}`, 9000);
      const all = await said(), ci = all.findIndex((a) => a.text === 'Chat text that must be read whole'), bi = all.findIndex((a, i) => i > ci && a.text.startsWith(name + ' '));
      assert.ok(ci >= 0 && bi > ci, `the chat's text was said, then the brain's in ${tag}`);
      assert.ok(all[bi].t - all[ci].t >= 2900, `the brain's sentence came 3 s or more after the chat's text (${all[bi].t - all[ci].t} ms) in ${tag}`);
      assert.deepStrictEqual(await js(`window.__errs`), [], `no page error in ${tag}`);

      // ---- FR-092, FR-093: real Tab presses through the dock, then each stop's ring
      await js(`(()=>{const t=document.querySelector('#brainRail .bv-title');t.setAttribute('tabindex','-1');t.focus();t.removeAttribute('tabindex');return document.activeElement===t;})()`);
      if (MUTANT === 'ring') await js(`(()=>{const s=document.createElement('style');s.textContent='[data-bv=legend]:focus-visible{outline:none !important}';document.head.appendChild(s);0})()`);
      const stops = [];
      for (let i = 0; i < 12; i++) {
        await H.key('Tab', [], { pause: 80 });
        const s = await stopInfo();
        if (!s || !s.inRail) break;
        stops.push(s);
      }
      const order = stops.map((s) => (s.bv ? s.bv : s.lab ? 'lab' : s.id === 'brailHide' ? 'collapse' : s.door ? 'door' : s.id || s.cls));
      const head = order.slice(0, 4).join(',');
      assert.strictEqual(head, 'legend,lab,steps,collapse', `Tab order: Legend, the lobe words (one stop), Latest steps, Collapse in ${tag}: ${order.join(',')}`);
      assert.ok(order.slice(4).every((o) => o === 'door'), `then Your door's rows in ${tag}: ${order.join(',')}`);
      assert.strictEqual(stops.filter((s) => s.lab).length, 1, `the seven words are one tab stop in ${tag}`);
      stops.forEach((s) => {
        assert.ok(s.name && s.name.length > 1, `every stop has a name (${JSON.stringify(s.cls)}) in ${tag}`);
        assert.ok(s.ringWidth >= 2, `a focus ring of 2 px or more on "${s.name}" (${s.ringWidth}) in ${tag}`);
        assert.ok(s.ringRatio >= 3, `the ring of "${s.name}" is ${s.ringRatio}:1, 3:1 needed, in ${tag}`);
        assert.ok(s.inside && !s.covered, `"${s.name}" is in view and not covered when focused (${JSON.stringify({ i: s.inside, c: s.covered })}) in ${tag}`);
      });
      // the picture: the ring on Legend, then on Latest steps (the 12 px floor and the look are judged by eye)
      await js(`document.querySelector('#brainRail [data-bv=legend]').focus()`);
      await H.key('Tab', [], { pause: 80 });
      await H.shot(path.join(OUT, `106-a11y-${world.id}-${w}x${h}.png`), { prep: 'calm', tag: '106-a11y' });

      // ---- FR-096: forced colours
      await emulate([{ name: 'forced-colors', value: 'active' }]);
      await must(`matchMedia('(forced-colors: active)').matches&&window.__durbarSimUi.brain.host().bySystem()`, `forced colours in ${tag}`);
      const fc = await js(`(()=>{const b=document.querySelector('#brainRail .bv'),cs=getComputedStyle(b),col=(c)=>(String(c).match(/-?[\\d.]+/g)||[]).map(Number).slice(0,3);
        const lum=(a)=>{const f=a.map(v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4)});return 0.2126*f[0]+0.7152*f[1]+0.0722*f[2];},x=lum(col(cs.color)),y=lum(col(cs.backgroundColor));
        const card=getComputedStyle(b.querySelector('.bv-card'));
        return {bg:cs.backgroundImage,shadow:cs.boxShadow,ratio:Math.round((Math.max(x,y)+0.05)/(Math.min(x,y)+0.05)*10)/10,motion:window.__durbarSimUi.brain.host().motion(),cardBg:card.backgroundImage,text:b.innerText.length};})()`);
      assert.ok(fc.bg === 'none' && fc.cardBg === 'none' && (fc.shadow === 'none' || fc.shadow === ''), `forced colours: no gradient or shadow (${JSON.stringify(fc)}) in ${tag}`);
      assert.ok(fc.ratio >= 4.5, `forced colours: the text is ${fc.ratio}:1 on the dock's own background in ${tag}`);
      assert.strictEqual(fc.motion, 'still', `forced colours: the brain is Still in ${tag}`);
      assert.ok(fc.text > 40, `forced colours: the dock still has its text in ${tag}`);
      await H.shot(path.join(OUT, `106-a11y-forced-${world.id}-${w}x${h}.png`), { prep: 'calm', tag: '106-a11y' });
      await emulate([]);
      await must(`!matchMedia('(forced-colors: active)').matches`, `forced colours off in ${tag}`);

      // ---- FR-016, FR-096: colour-blind simulation; the words carry the state (a failed step, the lit lobe)
      await emit({ type: 'toolCall', sessionId: id, callId: 'f-1', tool: 'bash', phase: 'start', args: { command: 'npm run build' } });
      await emit({ type: 'toolCall', sessionId: id, callId: 'f-1', tool: 'bash', phase: 'failed', output: 'boom' });
      await must(`/failed/.test(document.querySelector('#brainRail .bv-c1').textContent)`, `a failed step in ${tag}`);
      for (const kind of ['protanopia', 'deuteranopia', 'tritanopia']) {
        await vision(kind);
        const t = await js(`({card:document.querySelector('#brainRail .bv-c1').textContent,sentence:document.querySelector('#brainRail .bv-sentence').textContent,lobe:document.querySelector('#brainRail .bv-lobe').textContent,lit:[...document.querySelectorAll('#brainRail .bv-lab.is-lit')].map(l=>l.textContent),legend:null})`);
        assert.ok(/failed/.test(t.card) && /could not|failed/.test(t.sentence), `${kind}: the failed step says "failed" in the card and "could not" in the sentence (${JSON.stringify(t)}) in ${tag}`);
        assert.ok(t.lobe === 'Shell' && t.lit.length === 1 && t.lit[0] === 'Shell', `${kind}: the lit lobe has its word (${JSON.stringify(t)}) in ${tag}`);
      }
      await vision('none');

      console.log(`[106-a11y] ${tag}: Tab order ${order.join(' > ')}, ring ${Math.min(...stops.map((s) => s.ringRatio))}:1 at the least, sentences paced, forced colours and colour blindness ok`);
    }
  }

  // ---- FR-094 (T009, spec 074's recorder): Ctrl+Shift+B / ⌘⇧B by real key presses, Flat, both sizes
  const MAC = process.platform === 'darwin', MOD = MAC ? 'meta' : 'control';
  const flatChat = async (w, h) => {
    await H.load({ w, h, query: { sim: '2', simfreeze: '1' }, ready: `document.querySelectorAll('#stage .desk[data-id]').length>=2`, readyMs: 30000 });
    await openChat(await js(`document.querySelector('#stage .desk[data-id]').dataset.id`));
  };
  const onLegend = `(()=>{const e=document.activeElement;return !!e&&e.dataset.bv==='legend'&&!!e.closest('#brainRail')&&e.getClientRects().length>0;})()`;
  const railOff = `document.body.classList.contains('brain-rail-off')`;
  const collapse = async () => { await js(`document.getElementById('brailHide').click()`); await must(railOff, 'the rail collapsed'); };
  for (const [w, h] of SIZES) {
    const tag = `shortcut-${w}x${h}`;
    await flatChat(w, h);
    await js(`window.__errs=[];addEventListener('error',e=>window.__errs.push(String(e.message)));0`);
    // collapsed, focus in the message box: the key opens the rail and focuses Legend
    await collapse();
    await js(`document.getElementById('msgInput').focus()`);
    await recordRegion();
    if (MUTANT !== 'nokey') await H.key('B', [MOD, 'shift'], { char: 'never', pause: 150 });
    await must(`!${railOff}&&${onLegend}`, `Ctrl/⌘+Shift+B opens the collapsed rail and focuses Legend from the message box in ${tag}`, 4000);
    const ring = await stopInfo();
    assert.ok(ring && ring.ringWidth >= 2 && ring.ringRatio >= 3 && ring.inside && !ring.covered, `the focused Legend has its ring in ${tag}: ${JSON.stringify(ring)}`);
    await H.shot(path.join(OUT, `106-key-${w}x${h}.png`), { prep: 'calm', tag: '106-key' });
    // a second press with the focus already there: nothing moves (In front is T016)
    await H.key('B', [MOD, 'shift'], { char: 'never', pause: 150 });
    assert.ok(await js(onLegend) && !(await js(railOff)), `a second press leaves the focus on Legend in ${tag}`);
    // the rail open, focus elsewhere: only the focus moves
    await js(`document.getElementById('msgInput').focus()`);
    await H.key('B', [MOD, 'shift'], { char: 'never', pause: 150 });
    assert.ok(await js(onLegend), `with the rail open the key focuses Legend in ${tag}`);
    // not under a modal dialog (the palette is aria-modal): nothing happens, the rail stays collapsed
    await collapse();
    await H.key('K', [MOD], { char: 'never', pause: 200 });
    await must(`!!document.getElementById('palDlg')`, `the palette in ${tag}`);
    await H.key('B', [MOD, 'shift'], { char: 'never', pause: 250 });
    assert.ok(await js(railOff) && await js(`!!document.getElementById('palDlg')`), `under the palette the key does nothing in ${tag}`);
    await H.key('Escape', [], { char: 'never', pause: 150 });
    await must(`!document.getElementById('palDlg')`, `the palette closed in ${tag}`);
    // the ? sheet lists the key and the palette has the action
    await js(`document.getElementById('kbdHelpBtn').click()`);
    await must(`!!document.getElementById('kbdDlg')`, `the ? sheet in ${tag}`);
    const sheet = (await js(`document.getElementById('kbdDlg').textContent`)).replace(/\s+/g, '');
    assert.ok(sheet.includes((MAC ? '⇧⌘B' : 'CtrlShiftB') + 'Brainview:') || sheet.includes((MAC ? '⌘⇧B' : 'CtrlShiftB') + 'Brainview:'), `the ? sheet lists Brain view with its key in ${tag}: ${sheet.slice(0, 200)}`);
    await H.key('Escape', [], { char: 'never', pause: 150 });
    await must(`!document.getElementById('kbdDlg')`, `the sheet closed in ${tag}`);
    assert.deepStrictEqual(await js(`window.__errs`), [], `no page error in ${tag}`);
    console.log(`[106-key] ${tag}: opens the collapsed rail, focuses Legend with its ring, quiet under a dialog, listed in the ? sheet`);
  }
  // Brain view off or no chat: the region says why, nothing moves
  {
    await flatChat(1440, 900);
    await js(`document.getElementById('backBtn').click()`);
    await must(`!document.body.classList.contains('panel-open')`, 'the office');
    await recordRegion();
    await H.key('B', [MOD, 'shift'], { char: 'never', pause: 200 });
    await must(`window.__ann.some(a=>a.text==='Open a chat to see its brain.')`, 'no chat: the region says why', 3000);
  }
  // Settings > Keyboard: the third row, Change… and Reset through the one recorder, refusals with their owner, the new key works and the old one does not
  {
    await flatChat(1440, 900);
    await js(`document.getElementById('backBtn').click()`);
    await must(`!document.body.classList.contains('panel-open')`, 'the office');
    await js(`document.getElementById('settingsBtn').click()`);
    await must(`!!document.getElementById('bvKeyRec')`, 'Settings > Keyboard > Brain view shortcut');
    const defKey = MAC ? '⇧⌘B' : 'Ctrl+Shift+B';
    assert.strictEqual(await H.text('#bvKeyNow'), defKey, 'the default is shown');
    assert.strictEqual(await js(`document.getElementById('bvKeyReset').disabled`), true, 'Reset is off at the default');
    await js(`document.getElementById('bvKeyRec').focus();document.getElementById('bvKeyRec').click()`);
    const refuse = async (k, mods, re, what) => {
      await H.key(k, mods, { char: 'never', pause: 150 });
      assert.ok(await H.until(`new RegExp(${jsLiteral(re.source)}).test(document.getElementById('bvKeyMsg').textContent)`, 3000), `${what} is refused with its owner (${await H.text('#bvKeyMsg')})`);
    };
    await refuse('K', [MOD], /command palette/, 'Ctrl/⌘+K');
    await refuse('F', [MOD, 'shift'], /Search conversations/, 'Ctrl/⌘+Shift+F');
    await refuse('A', [MOD, 'shift'], /Needs you/, 'Ctrl/⌘+Shift+A');
    await H.key('L', [MOD, 'shift'], { char: 'never', pause: 200 });
    assert.ok(/^Saved/.test(await H.text('#bvKeyMsg')) && /L$/.test(await H.text('#bvKeyNow')), 'Ctrl/⌘+Shift+L is saved');
    assert.strictEqual(await js(`document.getElementById('bvKeyReset').disabled`), false, 'Reset is on after a change');
    await js(`document.getElementById('keyH').scrollIntoView({block:'center'})`);
    await H.shot(path.join(OUT, '106-key-settings.png'), { prep: 'calm', tag: '106-key' });
    // Go to cannot take the new Brain key, and the Brain key is refused as Go to's
    await js(`document.getElementById('navKeyRec').focus();document.getElementById('navKeyRec').click()`);
    await H.key('L', [MOD, 'shift'], { char: 'never', pause: 150 });
    assert.ok(/Brain view/.test(await H.text('#navKeyMsg')), `Go to refuses the Brain key (${await H.text('#navKeyMsg')})`);
    await H.key('Escape', [], { char: 'never', pause: 150 });
    await js(`document.getElementById('scrClose').click()`);
    await must(`!document.getElementById('bvKeyRec')`, 'Settings closed');
    await openChat(await js(`document.querySelector('#stage .desk[data-id]').dataset.id`));
    await collapse();
    await H.key('B', [MOD, 'shift'], { char: 'never', pause: 250 });
    assert.ok(await js(railOff), 'the old key does nothing after a rebind');
    await H.key('L', [MOD, 'shift'], { char: 'never', pause: 150 });
    await must(`!${railOff}&&${onLegend}`, 'the new key opens the rail and focuses Legend', 4000);
    await js(`document.getElementById('backBtn').click()`);
    await must(`!document.body.classList.contains('panel-open')`, 'the office');
    await js(`document.getElementById('settingsBtn').click()`);
    await must(`!!document.getElementById('bvKeyReset')&&!document.getElementById('bvKeyReset').disabled`, 'Settings again');
    await js(`document.getElementById('bvKeyReset').click()`);
    assert.strictEqual(await H.text('#bvKeyNow'), defKey, 'Reset brings the default back');
    await js(`document.getElementById('scrClose').click()`);
    console.log('[106-key] Settings > Keyboard: third row, refusals name their owner, rebind and Reset work');
  }

  // ---- FR-095: Your door's count, said only when switched on (Flat, 1440x900: the count's words and pacing do not depend on the world)
  await H.load({ w: 1440, h: 900, query: { sim: '2', simfreeze: '1' }, ready: `document.querySelectorAll('#stage .desk[data-id]').length>=2`, readyMs: 30000 });
  const first = await js(`document.querySelector('#stage .desk[data-id]').dataset.id`);
  const initial = await settingsDoorSay();
  assert.strictEqual(initial.was, 'false', 'Say who needs you is off by default');
  assert.ok(/screen reader/.test(initial.label || '') && /never while you type/.test(initial.label || ''), `the switch says what it does (${initial.label})`);
  await openChat(first);
  await recordRegion();
  const door = (n) => js(`window.__durbarSimUi.brain.doorSay(${n})`);
  const nowCount = await js(`Number(document.getElementById('brailDoorN').textContent)`);
  await door(nowCount + 1);
  await sleep(1000);
  assert.deepStrictEqual((await said()).filter((a) => /^Your door/.test(a.text)), [], 'off: the count is never said');
  await settingsDoorSay(true);
  await openChat(first);
  await recordRegion();
  const c = await js(`Number(document.getElementById('brailDoorN').textContent)`);
  await door(c);
  await door(c + 1);
  await must(`window.__ann.some(a=>/^Your door: /.test(a.text))`, 'the count is said when it changes', 4000);
  const first1 = (await said()).filter((a) => /^Your door/.test(a.text));
  assert.strictEqual(first1.length, 1, 'said once');
  assert.strictEqual(first1[0].text, 'Your door: ' + (c + 1) + (c + 1 === 1 ? ' item' : ' items'), `the words (${first1[0].text})`);
  await door(c + 2);
  await sleep(1500);
  assert.strictEqual((await said()).filter((a) => /^Your door/.test(a.text)).length, 1, 'a second change inside 10 s waits');
  await js(`window.__durbarSimUi.brain.doorSay(${jsLiteral(c + 2)})`);
  await sleep(500);
  assert.strictEqual(await js(`window.__durbarSimUi.brain.doorTimer()`), true, 'the held count is kept for later, once');
  // the typing guard: a change while typing: held until the input is 2 s old
  await js(`window.__durbarSimUi.brain.doorReset(${jsLiteral(c + 2)})`);
  await js(`(()=>{const m=document.getElementById('msgInput');m.focus();m.dispatchEvent(new Event('input',{bubbles:true}));return document.activeElement===m;})()`);
  const typedAt = Date.now();
  await door(c + 3);
  await sleep(1000);
  assert.strictEqual((await said()).filter((a) => /^Your door/.test(a.text) && a.t > typedAt).length, 0, 'typing: the count is not said while the input is under 2 s old');
  await must(`window.__ann.some(a=>a.t>${jsLiteral(typedAt)}&&/^Your door: /.test(a.text))`, 'the count is said once the input is 2 s old', 5000);
  const late = (await said()).find((a) => a.t > typedAt && /^Your door/.test(a.text));
  assert.ok(late.t - typedAt >= 1900, `typing guard: ${late.t - typedAt} ms after the last input`);
  await settingsDoorSay(false);
  console.log('[106-a11y] Your door count: off by default, said once when it changes, paced, never while typing; pictures in ' + OUT);
};
