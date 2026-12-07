/*
 * Spec 114 T005, T008 (FR-002, FR-011, FR-070; plan "Floors row fit"): the Rules… control of a floor row in the simulator (rules in RAM, nothing written, nothing sent,
 * no AI credits). At 1440x900 and 1280x800, in Open office and Photo office (one run) or the Retro arcade (DRIVER_WORLD=retro), in the top-bar Floors panel and in
 * Settings > Floors, with the system DejaVu Sans (the CI font set):
 *  - FIT: every row has the control; it is named "Rules of <floor>: set" or "none"; no control overflows its row and no two controls overlap; a floor named with
 *    12 characters ("Client A dev") is shown uncut (no ellipsis) in the panel and in Settings; each control is at least 24px high and wide;
 *  - the control opens the editor for that floor ("Rules for the floor <name>"), keyboard only, Save keeps it, the label then says "set", the focus returns to the control;
 *  - deleting a floor that has rules says "Its rules are deleted too."; a floor without rules does not say it; the delete takes the rules (rulesGet);
 *  - one floor only (no top-bar Floors button): Settings > Floors has the control for the ground floor (Q7 a).
 * If the FIT checks fail anywhere the fallback of FR-011 (a third line under the name) is built instead and the PR says so. Shots: 114-floors-<world>-<place>-<w>x<h>.png.
 * Prints "[114] floors PASS <world>". Linux with xvfb-run (never display :99):
 *
 *   npm run build
 *   OUT=/tmp DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 DURBAR_SIM_FLOORS=1 \
 *     DURBAR_DRIVER=$PWD/scripts/shots-114-floors.js xvfb-run -a npx electron . --no-sandbox
 *   (add DRIVER_WORLD=retro for the Retro arcade)
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const OUT = process.env.OUT || '/tmp';
const LONG = 'Client A dev'; // 12 characters

module.exports = async (ctx) => {
  fs.mkdirSync(OUT, { recursive: true });
  const H = helpers(ctx);
  const { js, until } = H;
  const retro = process.env.DRIVER_WORLD === 'retro';
  const worlds = retro ? [['retro', { officeview: 'real' }]] : [['flat', {}], ['real', { officeview: 'real' }]];
  const readyReal = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  const readyRetro = `!!document.querySelector('#stage .ro[data-world="retro"]')`;
  const call = (method, ...args) => js(`Promise.resolve(window.__durbarSimUi.bridge()[${jsLiteral(method)}](...${jsLiteral(args)})).then(r=>JSON.parse(JSON.stringify(r===undefined?null:r)))`);
  const panel = async (open) => { await js(`(()=>{const p=document.getElementById('floorsPop');if(p.hidden===${open})document.getElementById('floorsBtn').click();})()`); await until(`document.getElementById('floorsPop').hidden===${!open}`); };
  const load = async (w, h, query, world) => {
    await H.load({ w, h, query, ready: world === 'real' ? readyReal : retro ? readyRetro : `!!document.getElementById('stage')`, settle: false });
  };
  // the fit measurements of one container ('#floorsPop' or '#floorsSet')
  const measure = (box) => js(`(()=>{
    const root=document.querySelector(${jsLiteral(box)}),rr=root.getBoundingClientRect(),out=[];
    for(const f of root.querySelectorAll('.fl-floor')){
      const row=f.querySelector('.fl-row'),r=row.getBoundingClientRect(),name=f.querySelector('.fl-t b');
      const ctl=[...row.querySelectorAll('button,.fl-ib-gap')].map(b=>({k:b.dataset.fl||'gap',r:b.getBoundingClientRect()}));
      let overlap='';for(let i=0;i<ctl.length;i++)for(let j=i+1;j<ctl.length;j++){const a=ctl[i].r,b=ctl[j].r;if(a.width&&b.width&&a.left<b.right-0.5&&b.left<a.right-0.5&&a.top<b.bottom-0.5&&b.top<a.bottom-0.5)overlap=ctl[i].k+'/'+ctl[j].k;}
      const rb=row.querySelector('[data-fl="rules"]'),br=rb?rb.getBoundingClientRect():null;
      out.push({name:name.textContent,cut:name.scrollWidth>name.clientWidth+1,nameW:Math.round(name.getBoundingClientRect().width),rowOver:row.scrollWidth>row.clientWidth+1,
        inRow:ctl.every(c=>!c.r.width||(c.r.left>=r.left-0.5&&c.r.right<=r.right+0.5)),inBox:ctl.every(c=>!c.r.width||c.r.right<=rr.right+0.5),overlap,
        rules:rb?{label:rb.getAttribute('aria-label'),title:rb.title,w:Math.round(br.width),h:Math.round(br.height)}:null,
        font:getComputedStyle(row.querySelector('.fl-t b')).fontFamily});
    }
    return {rows:out,pageOver:document.scrollingElement.scrollWidth>innerWidth+1,boxOver:root.scrollWidth>root.clientWidth+1};
  })()`);
  const fitOk = (m, tag, longName) => {
    assert.ok(m.rows.length >= 3, `${tag}: rows are there`);
    assert.ok(!m.pageOver && !m.boxOver, `${tag}: no sideways overflow of the page or the box ${JSON.stringify({ p: m.pageOver, b: m.boxOver })}`);
    for (const r of m.rows) {
      assert.ok(r.rules && /^Rules of .+: (set|none)$/.test(r.rules.label) && r.rules.title === r.rules.label, `${tag}: ${r.name} has the control, named with its state in words ${JSON.stringify(r.rules)}`);
      assert.ok(r.rules.label.startsWith('Rules of ' + r.name + ':'), `${tag}: the name says which floor`);
      assert.ok(!r.rowOver && r.inRow && r.inBox, `${tag}: ${r.name}: no control overflows the row ${JSON.stringify(r)}`);
      assert.strictEqual(r.overlap, '', `${tag}: ${r.name}: controls overlap ${r.overlap}`);
      assert.ok(r.rules.w >= 24 && r.rules.h >= 24, `${tag}: the control is at least 24px ${JSON.stringify(r.rules)}`);
    }
    if (longName) {
      const l = m.rows.find((r) => r.name === LONG);
      assert.ok(l && !l.cut, `${tag}: "${LONG}" is shown uncut ${JSON.stringify(l)}`);
    }
  };

  for (const [world, base] of worlds) {
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      const tag = `${world} ${w}x${h}`;
      const shot = (place) => H.shot(path.join(OUT, `114-floors-${world}-${place}-${w}x${h}.png`), { prep: 'calm', blur: false, delay: 300 });

      // one floor only: no top-bar Floors button; Settings > Floors has the control (Q7 a)
      await load(w, h, { ...base }, world);
      assert.ok(await js(`document.getElementById('floorsBtn').hidden`), `${tag}: one floor has no Floors button`);
      await H.click('#settingsBtn');
      assert.ok(await until(`!!document.querySelector('#floorsSet [data-fl="rules"]')`), `${tag}: one floor: Settings > Floors has Rules…`);
      assert.strictEqual(await js(`document.querySelectorAll('#floorsSet [data-fl="rules"]').length`), 1, `${tag}: one control for the one floor`);
      assert.strictEqual(await js(`document.querySelector('#floorsSet [data-fl="rules"]').getAttribute('aria-label')`), 'Rules of Ground floor: none', `${tag}: named "none"`);

      // three floors, ground has rules (seed): the panel and Settings
      await load(w, h, { ...base, simfloors: '1', simrules: 'on' }, world);
      await H.click('#settingsBtn');
      assert.ok(await until(`!!document.querySelector('#floorsSet [data-fl="rules"]')`), `${tag}: Settings > Floors has Rules…`);
      // a 12-character floor name, made in Settings with the keyboard-free route (type, press Create)
      await js(`(()=>{const i=document.querySelector('#floorsSet .fl-new input');i.focus();i.value=${jsLiteral(LONG)};document.querySelector('#floorsSet [data-fl="create"]').click();})()`);
      assert.ok(await until(`[...document.querySelectorAll('#floorsSet .fl-t b')].some(b=>b.textContent===${jsLiteral(LONG)})`), `${tag}: the 12-character floor exists`);
      const labels = await js(`[...document.querySelectorAll('#floorsSet [data-fl="rules"]')].map(b=>b.getAttribute('aria-label'))`);
      assert.deepStrictEqual(labels, ['Rules of Ground floor: set', 'Rules of Client A: none', 'Rules of Personal: none', `Rules of ${LONG}: none`], `${tag}: states in words ${JSON.stringify(labels)}`);
      await js(`document.querySelector('#floorsSet').scrollIntoView({block:'start'});true`);
      await H.faceProof(tag, '#floorsSet .fl-t b', 'DejaVu Sans'); /* the face really drawn for the floor name (CSS.getPlatformFontsForNode, one helper: driver-helpers): asserted on Linux, CI's set; printed elsewhere */
      fitOk(await measure('#floorsSet'), `${tag} Settings`, true);
      await shot('settings');

      // the control opens the editor for that floor, by keyboard; Save keeps it; the focus returns to the control
      await js(`document.querySelector('#floorsSet [data-fl="rules"][data-floor="f-clienta0"]').focus();true`);
      await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .dlg.l .rl-ed')`), `${tag}: Rules… opens the editor`);
      assert.strictEqual(await js(`document.getElementById('mdT').textContent`), 'Rules for the floor Client A', `${tag}: the title names the floor`);
      assert.strictEqual(await js(`document.activeElement.id`), 'rlText', `${tag}: focus in the text`);
      H.wc().insertText('Keep changes small.'); await ctx.sleep(60);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Save closes the editor`);
      assert.ok(await until(`document.querySelector('#floorsSet [data-fl="rules"][data-floor="f-clienta0"]').getAttribute('aria-label')==='Rules of Client A: set'`), `${tag}: the label now says set`);
      assert.strictEqual(await js(`document.activeElement.dataset.fl+'/'+document.activeElement.dataset.floor`), 'rules/f-clienta0', `${tag}: the focus returns to the control`);
      assert.strictEqual((await call('rulesGet')).floors.find((f) => f.floor === 'f-clienta0').text, 'Keep changes small.', `${tag}: the text is kept`);
      // a changed draft asks first (the shared "Discard changes?"): Cancel brings the editor back with the draft, Discard keeps the stored text and returns the focus
      const ctl = `document.activeElement.dataset.fl+'/'+document.activeElement.dataset.floor`;
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag}: the editor opens again`);
      assert.ok(await until(`document.activeElement.id==='rlText'`), `${tag}: the focus is in the text`);
      H.wc().insertText(' more');
      assert.ok(await until(`document.getElementById('rlText').value.endsWith(' more')`), `${tag}: the typed text is in the field`);
      await H.key('Escape');
      assert.ok(await until(`document.getElementById('mdT')&&document.getElementById('mdT').textContent==='Discard changes?'`), `${tag}: Esc with a changed draft asks "Discard changes?"`);
      assert.strictEqual(await js(`document.activeElement.textContent`), 'Cancel', `${tag}: the question starts on Cancel`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Cancel').click();true`);
      assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')&&document.getElementById('rlText').value==='Keep changes small. more'`), `${tag}: Cancel brings the editor back with the draft`);
      await H.key('Escape');
      assert.ok(await until(`document.getElementById('mdT')&&document.getElementById('mdT').textContent==='Discard changes?'`), `${tag}: Esc asks again`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Discard').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Discard closes everything`);
      assert.strictEqual((await call('rulesGet')).floors.find((f) => f.floor === 'f-clienta0').text, 'Keep changes small.', `${tag}: Discard kept the stored text`);
      assert.ok(await until(`${ctl}==='rules/f-clienta0'`), `${tag}: Discard returns the focus to the control`);
      // nothing changed: Esc closes at once
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag}: the editor opens a third time`);
      await H.key('Escape'); assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Esc with nothing changed closes at once`);
      assert.ok(await until(`${ctl}==='rules/f-clienta0'`), `${tag}: Esc returns the focus to the control`);

      // delete: the sentence only when the floor has rules; the delete takes the rules
      await js(`document.querySelector('#floorsSet [data-fl="del"][data-floor="f-personal"]').click();true`);
      assert.ok(await until(`!!document.getElementById('modeDlg')`), `${tag}: the delete question opens (no rules)`);
      assert.ok(!/Its rules are deleted too/.test(await js(`document.getElementById('mdB').textContent`)), `${tag}: no sentence for a floor without rules`);
      assert.ok(!/Any rules it has/.test(await js(`document.getElementById('mdB').textContent`)), `${tag}: the hedged sentence is only for rules that did not load`);
      await H.key('Escape'); assert.ok(await until(`!document.getElementById('modeDlg')`), `${tag}: Esc closes the delete question`);
      await js(`document.querySelector('#floorsSet [data-fl="del"][data-floor="f-clienta0"]').click();true`);
      assert.ok(await until(`!!document.getElementById('modeDlg')`), `${tag}: the delete question opens (with rules)`);
      assert.ok(/Its rules are deleted too\./.test(await js(`document.getElementById('mdB').textContent`)), `${tag}: the sentence for a floor with rules`);
      assert.ok(!/Any rules it has/.test(await js(`document.getElementById('mdB').textContent`)), `${tag}: loaded rules: the plain sentence, not the hedged one`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>/Delete floor/.test(b.textContent)).click();true`);
      assert.ok(await until(`!document.getElementById('modeDlg')&&!document.querySelector('#floorsSet [data-floor="f-clienta0"]')`), `${tag}: the floor is deleted`);
      assert.ok(!(await call('rulesGet')).floors.some((f) => f.floor === 'f-clienta0'), `${tag}: the delete took its rules`);

      // the panel: the same rows (a fresh load, the 12-character floor made in Settings first)
      await load(w, h, { ...base, simfloors: '1', simrules: 'on' }, world);
      await H.click('#settingsBtn');
      await until(`!!document.querySelector('#floorsSet .fl-new input')`);
      await js(`(()=>{const i=document.querySelector('#floorsSet .fl-new input');i.value=${jsLiteral(LONG)};document.querySelector('#floorsSet [data-fl="create"]').click();})()`);
      assert.ok(await until(`[...document.querySelectorAll('#floorsSet .fl-t b')].some(b=>b.textContent===${jsLiteral(LONG)})`), `${tag}: the 12-character floor is in the list`);
      await js(`[...document.querySelectorAll('button')].find(b=>/^Close$/.test(b.textContent)).click();true`);
      assert.ok(await until(`!document.querySelector('#screen .scr-body')||document.getElementById('floorsBtn').offsetParent!==null`), `${tag}: Settings closes`);
      await panel(true);
      assert.ok(await until(`document.querySelectorAll('#floorsPop [data-fl="rules"]').length===4`), `${tag}: the panel has a Rules… on each of four rows`);
      fitOk(await measure('#floorsPop'), `${tag} panel`, true);
      await shot('panel');
      // keyboard in the panel: the control opens the editor, Esc cancels, the focus is back on the control
      await js(`document.querySelector('#floorsPop [data-fl="rules"][data-floor="ground"]').focus();true`);
      await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`) && /Ground floor/.test(await js(`document.getElementById('mdT').textContent`)), `${tag}: the panel's control opens the editor of that floor`);
      assert.ok((await js(`document.getElementById('rlText').value`)).includes('This floor holds'), `${tag}: it holds that floor's text`);
      await H.key('Escape'); assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Esc closes the editor`);
      assert.strictEqual(await js(`document.activeElement.dataset.fl+'/'+document.activeElement.dataset.floor`), 'rules/ground', `${tag}: the focus is back on the panel's control`);
      await panel(false);
      // T020 (FR-070): the Floors panel with a chat open: the control is named, nothing overflows, Esc returns the focus to the control
      await load(w, h, { ...base, simfloors: '1', simrules: 'on' }, world);
      await js(`(()=>{const d=document.querySelector('#stage .ro .ro-plate[data-id], #stage .desk[data-id]');if(d)d.click();return !!d})()`);
      assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`), `${tag}: the chat is open`);
      await panel(true);
      assert.ok(await until(`document.querySelectorAll('#floorsPop [data-fl="rules"]').length===3`), `${tag} chat open: the panel has a Rules… on each row`);
      fitOk(await measure('#floorsPop'), `${tag} panel, chat open`, false);
      await shot('panel-chat');
      assert.strictEqual(await js(`(()=>{let n=0;for(const e of document.querySelectorAll('#floorsPop *')){if(![...e.childNodes].some(x=>x.nodeType===3&&x.textContent.trim()))continue;if(parseFloat(getComputedStyle(e).fontSize)<10.5)n++;}return n})()`), 0, `${tag} chat open: panel text is at least 10.5px`);
      const ctl2 = `document.activeElement.dataset.fl+'/'+document.activeElement.dataset.floor`;
      await js(`document.getElementById('floorsBtn').focus();true`);
      let tabs = 0; // a real Tab walk (bounded) from the Floors button to the ground row's Rules…
      while (tabs < 60 && await js(ctl2) !== 'rules/ground') { await H.key('Tab'); tabs++; }
      assert.strictEqual(await js(ctl2), 'rules/ground', `${tag} chat open: Tab reaches Rules… of the ground floor (${tabs} presses)`);
      await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag} chat open: Enter opens the editor`);
      await H.key('Escape'); assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Esc closes the editor`);
      assert.strictEqual(await js(ctl2), 'rules/ground', `${tag} chat open: the focus is back on the control after Esc`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag} chat open: the editor opens again`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Cancel').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Cancel closes the editor`);
      assert.strictEqual(await js(ctl2), 'rules/ground', `${tag} chat open: the focus is back on the control after Cancel`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag} chat open: the editor opens a third time`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Save (text unchanged) closes the editor`);
      assert.strictEqual(await js(ctl2), 'rules/ground', `${tag} chat open: the focus is back on the control after Save`);
      await panel(false);
      console.log(`[114] floors ok ${tag}`);
    }
    console.log(`[114] floors PASS ${world}`);
  }
};
