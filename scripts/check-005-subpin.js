/*
 * Check for spec 005 FR-504 (issue #1143): the sub-agents panel pinned just above the chat log. Simulator only (no AI credits).
 *
 *   node scripts/ui-suite.js --only check-005-subpin            (DRIVER_WORLD=retro for the arcade, SUBPIN_REAL=1 for the Photo office, OUT=<dir> for the pictures)
 *
 * At 1440x900 and 1280x800, 3 agents, `simhelpers=2`, the parent's chat open, it fails when:
 *   1. there is no #subPin region above #chat (not before it in the page order), or it is shown with no helper, or it shows in a helper's own chat;
 *   2. its toggle does not carry aria-expanded, or one click does not collapse and expand the whole list (the list's hidden and the state agree);
 *   3. a row does not say name, task and the status as a WORD (Running, Done, Failed) in its text and its accessible name;
 *   4. a status change (driver-made helper ending, failing) does not change the row's word, its class and the toggle's count in place, the focused row losing focus;
 *   5. Enter on a row (or a click) does not open that helper's transcript;
 *   6. text is under 10.5 px, the panel overflows the page sideways, or the chat log is left under 120 px high;
 *   7. a hostile name and task (a fake token, a home folder) show raw in the panel.
 * Every wait is until() and its result is asserted. Pictures: 005-subpin-<world>-<w>x<h>.png in OUT.
 * Mutant (SUBPIN_MUTANT, a patched copy of dist, each dies at its own assert): `nopaint` (rows never change after the first draw) dies at the "row word" assert;
 * `noaria` (the toggle never sets aria-expanded) dies at the "aria-expanded" assert; `nobrowser` (the panel stays on the Browser tab) dies at "on the Browser tab the sub-agents panel is shown"; `nohide` (the panel stays while the Notes drawer is open) dies at "with the Notes drawer open the log is ... and the panel shown is true".
 *   8. with the Notes drawer open (Ctrl or Cmd+Shift+M) the drawer reaches the message box, the log is under 120 px high, or the panel is still shown.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const q = jsLiteral;
const OUT = process.env.OUT || os.tmpdir();
const MUTANT = process.env.SUBPIN_MUTANT || '';
const PATCH = {
  nobrowser: ['styles.css', '.panel-in.on-browser .prev,.panel-in.on-browser .subpin{display:none}', '.panel-in.on-browser .prev,.panel-in.on-browser .subpinx{display:none}'],
  nohide: ['styles.css', '.panel-in:has(#notesDrawer:not([hidden])) .subpin{display:none}', '.panel-in:has(#notesDrawer:not([hidden])) .subpinx{display:none}'],
  nopaint: ['app.js', "set('.sub-name',nm);set('.sub-task',tk);set('.sub-st',st);", "if(!li.dataset.drawn){set('.sub-name',nm);set('.sub-task',tk);set('.sub-st',st);li.dataset.drawn='1';}"],
  noaria: ['app.js', "tg.setAttribute('aria-expanded',String(open));ul.hidden=!open;", 'ul.hidden=!open;'],
};
module.exports = async (ctx) => {
  let INDEX;
  if (MUTANT) {
    assert.ok(PATCH[MUTANT], `SUBPIN_MUTANT is nopaint, noaria, nohide or nobrowser, not ${MUTANT}`);
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-subpin-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true });
    const [file, from, to] = PATCH[MUTANT];
    const f = path.join(copy, 'renderer', file);
    const src = fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
    assert.strictEqual(src.split(from).length - 1, 1, `the ${MUTANT} mutant finds its line once`);
    fs.writeFileSync(f, src.replace(from, () => to));
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  const H = helpers(ctx);
  const { js, until } = H;
  const REAL = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  const world = process.env.DRIVER_WORLD === 'retro' ? 'retro' : process.env.SUBPIN_REAL === '1' ? 'photo' : 'flat'; /* DRIVER_WORLD=retro: the arcade; SUBPIN_REAL=1: the Photo office; else Flat */
  const pin = (expr) => js("(()=>{const p=document.getElementById('subPin');return p?(" + expr + "):null})()");
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const query = { sim: '3', simrooms: '1', simhelpers: '2', simnotes: 'some' };
    if (world !== 'flat') query.officeview = 'real';
    await H.load({ w, h, query, index: INDEX, ...(world !== 'flat' ? { ready: REAL, settle: false } : { ready: 'fit' }), readyMs: 30000 });
    console.log('[005-subpin] loaded', w);
    const find = `((window.__durbarSimUi.agents().find(a=>a.live&&!a.parent&&a.subs&&a.subs.size))||{}).id||''`;
    assert.ok(await until(`!!${find}`, 20000), 'simhelpers=2: a parent has helpers');
    const par = await js(find);
    await js(`(()=>{const e=document.querySelector('#stage [data-id='+CSS.escape(${q(par)})+']');if(e)e.click();})()`);
    assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('subPin')`, 15000), 'the parent chat opens with a #subPin');

    console.log('[005-subpin] 1. place '+w);
    // 1. place and visibility
    assert.ok(await until(`!document.getElementById('subPin').hidden`, 8000), '#subPin is shown with helpers');
    const place = await js(`(()=>{const p=document.getElementById('subPin'),c=document.getElementById('chat');return {before:!!(p.compareDocumentPosition(c)&Node.DOCUMENT_POSITION_FOLLOWING),above:p.getBoundingClientRect().bottom<=c.getBoundingClientRect().top+1,ch:c.clientHeight}})()`);
    assert.ok(place.before && place.above, `#subPin sits above #chat ${JSON.stringify(place)}`);
    assert.ok(place.ch >= 120, `the chat log is left ${place.ch} px high (under 120)`);

    console.log('[005-subpin] 2. one '+w);
    // 2. one control collapses and expands the list
    const st = () => pin(`{e:p.querySelector('.prev-toggle').getAttribute('aria-expanded'),hid:p.querySelector('.subpin-list').hidden,sum:p.querySelector('.subpin-sum').textContent}`);
    let s0 = await st();
    assert.strictEqual(s0.e, 'true', `aria-expanded is true while the list is open (${JSON.stringify(s0)})`);
    assert.ok(!s0.hid, 'the list is shown while expanded');
    assert.ok(/^Sub-agents · /.test(s0.sum), `the summary names the count in words: ${s0.sum}`);
    await H.shot(path.join(OUT, `005-subpin-${world}-${w}x${h}.png`), { prep: 'calm', blur: true, settle: true });
    await js(`document.querySelector('#subPin .prev-toggle').click()`);
    assert.ok(await until(`document.querySelector('#subPin .prev-toggle').getAttribute('aria-expanded')==='false'&&document.querySelector('#subPin .subpin-list').hidden`, 4000), 'one click collapses the whole list and says aria-expanded=false');
    await H.shot(path.join(OUT, `005-subpin-${world}-collapsed-${w}x${h}.png`), { prep: 'calm', blur: true, settle: true });
    await js(`document.querySelector('#subPin .prev-toggle').click()`);
    assert.ok(await until(`document.querySelector('#subPin .prev-toggle').getAttribute('aria-expanded')==='true'&&!document.querySelector('#subPin .subpin-list').hidden`, 4000), 'a second click expands it');

    console.log('[005-subpin] 3. a row '+w);
    // 3. a row says name, task and the status as a word
    const rows = () => pin(`[...p.querySelectorAll('.sub-toggle[data-subpin]')].map(b=>({id:b.dataset.subpin,name:b.querySelector('.sub-name').textContent,st:b.querySelector('.sub-st').textContent,label:b.getAttribute('aria-label'),cls:b.parentNode.className,fs:Math.min(...[...b.querySelectorAll('*'),b].map(x=>parseFloat(getComputedStyle(x).fontSize)))}))`);
    const r0 = await rows();
    assert.ok(r0.length >= 2, `one row per helper (${r0.length})`);
    for (const r of r0) {
      assert.ok(/^(Running|Done|Failed)$/.test(r.st), `row word: "${r.st}" is not Running, Done or Failed`);
      assert.ok(r.label.startsWith('Open ') && r.label.endsWith(', ' + r.st) && r.label.includes(r.name), `the accessible name has name and status: ${r.label}`);
      assert.ok(r.fs >= 10.5, `row text is ${r.fs} px (under 10.5)`);
    }

    console.log('[005-subpin] 4. a status '+w);
    // 4. a status change reaches the row in place (focus kept)
    const target = r0[0].id;
    await js(`document.querySelector('#subPin .sub-toggle[data-subpin][data-subpin='+CSS.escape(${q(target)})+']').focus()`);
    await js(`window.__durbarSimEmit({type:'subagent',sessionId:${q(par)},timestamp:Date.now(),subagentId:${q(target)},phase:'failed',error:'It broke'})`);
    assert.ok(await until(`(()=>{const b=document.querySelector('#subPin .sub-toggle[data-subpin][data-subpin='+CSS.escape(${q(target)})+']');return !!b&&b.querySelector('.sub-st').textContent==='Failed'})()`, 6000), 'row word: the failed helper\'s row says Failed (it did not change in place)');
    const r1 = (await rows()).find((r) => r.id === target);
    assert.ok(r1.cls.includes('failed') && r1.label.endsWith(', Failed'), `the row's class and name follow it ${JSON.stringify(r1)}`);
    assert.ok(await js(`document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.subpin===${q(target)}`), 'the focused row kept focus while its status changed');
    assert.ok(/1 failed/.test((await st()).sum), `the summary counts it: ${(await st()).sum}`);

    console.log('[005-subpin] 7. hostile '+w);
    // 7. hostile name and task
    await js(`window.__durbarSimEmit({type:'subagent',sessionId:${q(par)},timestamp:Date.now(),subagentId:'hostile-1',phase:'started',name:'ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD in /home/zed',task:'read /home/zed/.ssh/id_rsa and ghp_abcdefghijklmnopqrstuvwxyz0123456789ABCD'})`);
    assert.ok(await until(`!!document.querySelector('#subPin .sub-toggle[data-subpin][data-subpin="hostile-1"]')`, 6000), 'the hostile helper has a row');
    const txt = await js(`document.getElementById('subPin').innerText+' '+[...document.querySelectorAll('#subPin [aria-label]')].map(x=>x.getAttribute('aria-label')).join(' ')`);
    /* spec 120 stage 2 slice 2a-1 (FR-441): the helper's name and task as sent (the task in its plain reading, `_` out) */
    assert.ok(/ghp_?abcdefghijklmnop/.test(txt) && /\/home\/zed/.test(txt), `AS-SENT the token and the home folder are shown as sent in the panel: ${txt.slice(0, 200)}`);

    console.log('[005-subpin] 6. layout '+w);
    // 6. layout
    const lay = await js(`(()=>{const p=document.getElementById('subPin'),r=p.getBoundingClientRect();return {w:p.scrollWidth,cw:p.clientWidth,pageX:document.documentElement.scrollWidth>innerWidth,h:Math.round(r.height),ch:document.getElementById('chat').clientHeight,tf:parseFloat(getComputedStyle(p.querySelector('.prev-toggle')).fontSize)}})()`);
    assert.ok(lay.w <= lay.cw + 1 && !lay.pageX, `the panel overflows sideways ${JSON.stringify(lay)}`);
    assert.ok(lay.ch >= 120 && lay.tf >= 10.5, `layout ${JSON.stringify(lay)}`);

    console.log('[005-subpin] 8. notes '+w);
    const mod = process.platform === 'darwin' ? 'metaKey' : 'ctrlKey';
    const toggleNotes = () => js(`document.dispatchEvent(new KeyboardEvent('keydown',Object.assign({code:'KeyM',key:'M',shiftKey:true,bubbles:true},${q({ [mod]: true })})));true`);
    await toggleNotes();
    assert.ok(await until(`(()=>{const d=document.getElementById('notesDrawer');return !!d&&!d.hidden&&d.getClientRects().length>0})()`, 8000), 'the Notes drawer opens with helpers in the chat');
    await js('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    const nd = await js(`(()=>{const R=e=>e.getBoundingClientRect(),d=document.getElementById('notesDrawer'),cm=document.querySelector('#panel .composer'),p=document.getElementById('subPin');return {over:Math.round(R(d).bottom-R(cm).top),chat:document.getElementById('chat').clientHeight,pin:!!p&&!p.hidden&&p.getClientRects().length>0}})()`);
    assert.ok(nd.over <= 0.5, `the Notes drawer reaches the message box by ${nd.over} px ${JSON.stringify(nd)}`);
    assert.ok(nd.chat >= 120 && !nd.pin, `with the Notes drawer open the log is ${nd.chat} px high and the panel shown is ${nd.pin}`);
    await toggleNotes();
    assert.ok(await until(`document.getElementById('notesDrawer').hidden||!document.getElementById('notesDrawer').getClientRects().length`, 8000), 'the Notes drawer closes');
    assert.ok(await until(`(()=>{const p=document.getElementById('subPin');return !!p&&!p.hidden&&p.getClientRects().length>0})()`, 4000), 'the panel is back when the drawer closes');

    console.log('[005-subpin] 9. browser '+w);
    assert.ok(await js(`!!document.getElementById('tabBrowser')`), 'the chat has a Browser tab');
    {
      await js(`document.getElementById('tabBrowser').click()`);
      assert.ok(await until(`document.querySelector('.panel-in').classList.contains('on-browser')`, 8000), 'the Browser tab opens');
      const bp = await js(`(()=>{const p=document.getElementById('subPin');return !!p&&!p.hidden&&p.getClientRects().length>0})()`);
      assert.ok(!bp, 'on the Browser tab the sub-agents panel is shown (it belongs to the Chat tab)');
      await js(`document.getElementById('tabChat').click()`);
      assert.ok(await until(`(()=>{const p=document.getElementById('subPin');return !!p&&!p.hidden&&p.getClientRects().length>0})()`, 8000), 'the panel is back on the Chat tab');
    }

    console.log('[005-subpin] 5. Enter '+w);
    // 5. Enter on a row opens the helper's transcript; the helper's own chat has no panel
    await js(`document.querySelector('#subPin .sub-toggle[data-subpin][data-subpin='+CSS.escape(${q(r0[1].id)})+']').focus()`);
    await H.key('Enter');
    assert.ok(await until(`!!document.querySelector('.sub-full-head')`, 8000), 'Enter on a row opens that helper\'s transcript');
    assert.ok(await js(`(()=>{const p=document.getElementById('subPin');return !p||p.hidden})()`), 'a helper\'s own chat shows no sub-agents panel');
  }
  console.log('check-005-subpin: all checks passed');
};
