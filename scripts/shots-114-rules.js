/*
 * Spec 114 T007 (FR-010, FR-012, FR-013, FR-070): Settings > General rules and the rules editor in the simulator (rules in RAM, nothing written, nothing sent,
 * no AI credits). At 1440x900 and 1280x800, in Open office and Photo office (one run) or the Retro arcade (DRIVER_WORLD=retro):
 *  - the section is in the Settings list, just above Floors; it says "instructions to the agent, not permissions" and that the rules go with a chat's first typed message;
 *  - seeded (simrules=on): the text read only, its count in words; Edit… by keyboard opens the editor (size l), focus on the text, the live count follows typing;
 *  - a changed text: Esc asks "Discard changes?" (Cancel keeps editing, Discard closes); nothing changed: Esc closes at once, the focus is back on Edit…;
 *  - markup in the text (<img onerror>, &amp;) shows literally in the view, the masked box and the preview, never as elements;
 *  - too many lines: Save is refused, the error is on the field (aria-invalid, aria-describedby, role=alert), the dialog stays open;
 *  - a text that holds a token (built at run time): Save is held, the masked text is shown with "Use the masked text"; using it then Save keeps only the masked text;
 *  - Remove rules asks to press again; the second press removes them and the view says none;
 *  - Preview what an agent gets shows the two texts in order for a chosen floor;
 *  - seeds blocked and setAside say so in words; text >= 10.5px, no sideways overflow, the dialog fits the window.
 * Mutant (RULES_MUTANT=nofocus, 640x480 block): the page loses its focus before Tab; must die at "Remove rules, reached by Tab, is above the button bar" (#2293).
 * Shots: 114-rules-<world>-<state>-<w>x<h>.png. Prints "[114] rules PASS <world>". Linux with xvfb-run (never display :99):
 *
 *   npm run build
 *   OUT=/tmp DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 DURBAR_SIM_FLOORS=1 \
 *     DURBAR_DRIVER=$PWD/scripts/shots-114-rules.js xvfb-run -a npx electron . --no-sandbox
 *   (add DRIVER_WORLD=retro for the Retro arcade)
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const OUT = process.env.OUT || '/tmp';

module.exports = async (ctx) => {
  fs.mkdirSync(OUT, { recursive: true });
  const H = helpers(ctx);
  const { js, until } = H;
  const retro = process.env.DRIVER_WORLD === 'retro';
  const worlds = retro ? [['retro', { officeview: 'real' }]] : [['flat', {}], ['real', { officeview: 'real' }]];
  const readyReal = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  const readyRetro = `!!document.querySelector('#stage .ro[data-world="retro"]')`;
  const txt = (sel) => js(`(document.querySelector(${jsLiteral(sel)})||{}).textContent||''`);
  const activeId = () => js(`(document.activeElement||{}).id||''`);
  const dlgOpen = () => js(`!!document.querySelector('#modeDlg .rl-ed')`);
  const tok = 'ghp' + '_' + 'abcdefghijklmnopqrstuvwxyz0123456789';
  const setText = (v) => js(`(()=>{const t=document.getElementById('rlText');t.value=${jsLiteral(v)};t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
  const open = async (w, h, query, world) => {
    await H.load({ w, h, query: { simfloors: '1', ...query }, ready: world === 'real' ? readyReal : retro ? readyRetro : `!!document.getElementById('stage')`, settle: false });
    await H.click('#settingsBtn');
    assert.ok(await until(`!!document.querySelector('#rulesBox #rlEdit')&&!!document.querySelector('#rulesBox #rlView')`), `${world} ${w}: the General rules section is in Settings`);
    await js(`document.getElementById('rlH').scrollIntoView({block:'start'});true`);
  };

  for (const [world, base] of worlds) {
    for (const [w, h] of [[1440, 900], [1280, 800]]) {
      const shot = (state) => H.shot(path.join(OUT, `114-rules-${world}-${state}-${w}x${h}.png`), { prep: 'calm', blur: false, delay: 300 });
      const tag = `${world} ${w}x${h}`;
      await open(w, h, { ...base, simrules: 'on' }, world);
      // the list and the order: General rules is a heading of the Settings list, just above Floors
      const heads = await js(`[...document.querySelectorAll('.scr-body>.scr-sec>h3')].map(x=>x.textContent)`);
      assert.ok(heads.indexOf('General rules') >= 0 && heads.indexOf('General rules') === heads.indexOf('Floors') - 1, `${tag}: General rules sits just above Floors: ${JSON.stringify(heads)}`);
      assert.ok(await js(`[...document.querySelectorAll('#scrNav a,#scrNav button')].some(x=>x.textContent==='General rules')`), `${tag}: the Settings list names General rules`);
      const box = await txt('#rulesBox');
      for (const s of ['instructions to the agent, not permissions', 'first typed message', 'instruction files', 'not a guarantee', 'Answer in short plain sentences.', 'Edit…', 'Preview what an agent gets']) assert.ok(box.includes(s), `${tag}: the section says "${s}"`);
      assert.ok(!/folder rules/i.test(box), `${tag}: never "folder rules"`);
      assert.ok(/of 4,000 characters, 2 of 80 lines/.test(await txt('#rlCountView')), `${tag}: the count is in words: ${await txt('#rlCountView')}`);
      assert.strictEqual(await js(`getComputedStyle(document.getElementById('rlView')).whiteSpace`), 'pre-wrap', `${tag}: the text is shown as text`);
      const geo = await js(`(()=>{const b=document.getElementById('rulesBox'),r=b.getBoundingClientRect();let min=99;for(const e of b.querySelectorAll('*')){if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;min=Math.min(min,parseFloat(getComputedStyle(e).fontSize));}
        return {min,over:b.scrollWidth>b.clientWidth+1,page:document.scrollingElement.scrollWidth>innerWidth+1,right:r.right<=innerWidth}})()`);
      assert.ok(geo.min >= 10.5 && !geo.over && !geo.page && geo.right, `${tag}: text >= 10.5px and no sideways overflow ${JSON.stringify(geo)}`);
      await shot('section');

      // keyboard: Edit… opens the editor, focus on the text, the live count follows typing
      await js(`document.getElementById('rlEdit').focus();true`);
      await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .dlg.l .rl-ed')`), `${tag}: Edit… opens the editor (size l)`);
      assert.strictEqual(await activeId(), 'rlText', `${tag}: the focus starts on the text`);
      assert.strictEqual(await txt('#mdT'), 'General rules', `${tag}: the title`);
      assert.ok(/instructions to the agent, not permissions/i.test(await txt('#rlHint')), `${tag}: the editor says it too`);
      assert.ok((await txt('#rlHint')).includes('first typed message'), `${tag}: the editor hint says they go with the first typed message`);
      const c0 = await txt('#rlCount');
      H.wc().insertText('!'); await ctx.sleep(60);
      assert.notStrictEqual(await txt('#rlCount'), c0, `${tag}: the live count follows typing: ${c0} -> ${await txt('#rlCount')}`);
      assert.ok((await js(`document.getElementById('rlText').getAttribute('aria-describedby')`)).includes('rlCount'), `${tag}: the count is linked to the field`);
      const gd = await js(`(()=>{const d=document.querySelector('#modeDlg .dlg').getBoundingClientRect();let min=99;for(const e of document.querySelectorAll('#modeDlg .rl-ed *')){if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;min=Math.min(min,parseFloat(getComputedStyle(e).fontSize));}return {fits:d.top>=0&&d.bottom<=innerHeight&&d.right<=innerWidth,min}})()`);
      assert.ok(gd.fits && gd.min >= 10.5, `${tag}: the dialog fits the window and its text is >= 10.5px ${JSON.stringify(gd)}`);
      await shot('editor');
      // a changed text: Esc asks "Discard changes?" first (like the teams editor); Cancel keeps editing with the typed text
      await H.key('Escape');
      assert.ok(await until(`document.getElementById('mdT')&&document.getElementById('mdT').textContent==='Discard changes?'&&!document.querySelector('#modeDlg .rl-ed')`), `${tag}: a dirty Esc asks before it discards`);
      await shot('discard');
      assert.ok(/will be lost/.test(await txt('#mdB')), `${tag}: the question says the text will be lost`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Cancel').click();true`);
      assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')&&document.getElementById('rlText').value.endsWith('!')`), `${tag}: keep editing brings the editor back with the typed text`);
      // confirmed: Discard closes and keeps the old text
      await H.key('Escape');
      assert.ok(await until(`document.getElementById('mdT')&&document.getElementById('mdT').textContent==='Discard changes?'`), `${tag}: a dirty Esc asks again`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Discard').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Discard closes the editor`);
      assert.ok(!(await txt('#rlView')).includes('!'), `${tag}: Discard kept the old text`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag}: the focus returns to Edit… after Discard`);
      // nothing changed: Esc closes at once, no question
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      await H.key('Escape');
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Esc closes the editor`);
      assert.ok(!(await txt('#rlView')).includes('!'), `${tag}: Esc kept the old text`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag}: the focus returns to Edit…`);

      // too many lines: refused on the field
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      await setText('x\n'.repeat(90));
      assert.ok(/Too long/.test(await txt('#rlCount')), `${tag}: the count says too long in words`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.getElementById('rlErr').hidden`), `${tag}: the error shows on the field`);
      const er = await js(`(()=>{const t=document.getElementById('rlText'),e=document.getElementById('rlErr');return {inv:t.getAttribute('aria-invalid'),d:t.getAttribute('aria-describedby'),role:e.getAttribute('role'),text:e.textContent}})()`);
      assert.ok(er.inv === 'true' && er.d.split(' ').includes('rlErr') && er.role === 'alert' && /80 lines/.test(er.text), `${tag}: error linked with aria-describedby ${JSON.stringify(er)}`);
      assert.ok(!er.text.includes('x\nx'), `${tag}: the error never echoes the text`);
      assert.ok(await dlgOpen(), `${tag}: the dialog stays open`);
      await shot('error');

      // a token: the save is held, the masked text is offered
      await setText('Never print ' + tok + ' anywhere.');
      assert.ok(await js(`document.getElementById('rlErr').hidden`), `${tag}: typing clears the error`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.getElementById('rlMasked').hidden`), `${tag}: the held save shows the masked text`);
      const masked = await txt('#rlMaskText');
      assert.ok(masked && !masked.includes(tok) && /^Never print /.test(masked), `${tag}: the masked text hides the token`);
      assert.strictEqual(await activeId(), 'rlUseMask', `${tag}: the focus goes to Use the masked text`);
      assert.ok((await js(`document.getElementById('rlText').getAttribute('aria-describedby')`)).includes('rlMaskNote'), `${tag}: the masked note is linked to the field`);
      assert.ok((await txt('#rlView')).includes('Answer in short') && !(await txt('#rlView')).includes('Never print'), `${tag}: nothing was saved while held`);
      await shot('masked');
      await js(`document.getElementById('rlUseMask').click();true`);
      assert.ok(await js(`document.getElementById('rlMasked').hidden&&!document.getElementById('rlText').value.includes(${jsLiteral(tok)})`), `${tag}: Use the masked text puts it in the box`);
      assert.strictEqual(await activeId(), 'rlText', `${tag}: the focus goes back to the text`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: Save closes the editor`);
      assert.ok(/^Never print /.test(await txt('#rlView')) && !(await txt('#rlView')).includes(tok), `${tag}: only the masked text is kept`);
      assert.ok(!(await js(`document.body.innerText`)).includes(tok), `${tag}: the token is nowhere in the page`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag}: the focus returns to Edit… after Save`);

      // preview: two texts in order for a chosen floor (the ground floor has rules in this seed)
      await js(`document.getElementById('rlPreview').click();true`);
      assert.ok(await until(`!!document.getElementById('rlPrev')`), `${tag}: the preview opens`);
      const heads2 = await js(`[...document.querySelectorAll('#rlPrev .rl-prevh')].map(x=>x.textContent)`);
      assert.deepStrictEqual(heads2.slice(0, 2), ['General rules', 'Rules of ' + (await js(`document.querySelector('#rlPrevFloor').selectedOptions[0].textContent`))], `${tag}: general first, then the floor's: ${JSON.stringify(heads2)}`);
      await js(`(()=>{const s=document.getElementById('rlPrevFloor');s.value=[...s.options].find(o=>o.textContent==='Personal').value;s.dispatchEvent(new Event('change',{bubbles:true}))})()`);
      assert.ok(await until(`[...document.querySelectorAll('#rlPrev .rl-prevh')].map(x=>x.textContent).join()==='General rules'`), `${tag}: a floor without rules adds nothing`);
      // a Settings repaint (here: the rules are read again) keeps the preview open and on the chosen floor (module state, spec 114 review Q2)
      await js(`window.DurbarRules.refresh().then(()=>true)`);
      assert.ok(await until(`!!document.getElementById('rlPrev')&&document.getElementById('rlPrevFloor').selectedOptions[0].textContent==='Personal'&&document.getElementById('rlPreview').getAttribute('aria-expanded')==='true'`), `${tag}: a repaint keeps the preview open on the chosen floor`);
      await js(`document.getElementById('rlH').scrollIntoView({block:'start'});true`);
      await shot('preview');
      await js(`document.getElementById('rlPreview').click();true`);

      // text is text: markup and entities in the rules show literally in the view, the masked box and the preview, and never run (FR-070)
      const evil = '<img src=x onerror=window.__x=1> &amp; <b>bold</b>';
      await js(`document.getElementById('rlEdit').focus();true`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      await setText(evil + ' ' + tok);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.getElementById('rlMasked').hidden`), `${tag}: the held save shows the masked text`);
      assert.ok((await txt('#rlMaskText')).startsWith(evil), `${tag}: the masked box shows the markup literally`);
      assert.ok(await js(`!document.querySelector('#rlMasked img,#rlMasked b')`), `${tag}: no element is built in the masked box`);
      await js(`document.getElementById('rlUseMask').click();true`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: the markup text is saved`);
      assert.ok((await txt('#rlView')).startsWith(evil), `${tag}: #rlView shows the markup literally: ${await txt('#rlView')}`);
      await js(`document.getElementById('rlPreview').click();true`);
      assert.ok(await until(`!!document.getElementById('rlPrev')`), `${tag}: the preview opens`);
      assert.ok(await js(`[...document.querySelectorAll('.rl-view')].some(e=>e.textContent.startsWith(${jsLiteral(evil)}))`), `${tag}: the preview shows the markup literally`);
      assert.ok(await js(`!document.querySelector('.rl-view img,.rl-view b,#rlView img,#rlView b,#rlPrev img,#rlPrev b,#rulesBox img')`), `${tag}: no element is built from the text`);
      assert.strictEqual(await js(`typeof window.__x`), 'undefined', `${tag}: nothing in the text ran`);
      await js(`document.getElementById('rlPreview').click();true`);

      // Remove rules: press twice
      await js(`document.getElementById('rlEdit').focus();true`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      await js(`document.getElementById('rlRemove').click();true`);
      assert.ok(/again/.test(await txt('#rlRemove')) && await dlgOpen(), `${tag}: the first press only asks to press again`);
      await js(`document.getElementById('rlRemove').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag}: the second press removes and closes`);
      assert.strictEqual((await txt('#rlView')).trim(), 'No general rules.', `${tag}: the view says none`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag}: the focus returns to Edit… after Remove`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      assert.ok(await js(`document.getElementById('rlRemove').disabled`), `${tag}: with no rules there is nothing to remove`);
      await H.key('Escape'); assert.ok(await until(`!document.querySelector('#modeDlg')`));
      await shot('none');

      // seeds: blocked and setAside say so in words
      await open(w, h, { ...base, simrules: 'blocked' }, world);
      assert.ok(await until(`!!document.getElementById('rlBlocked')`), `${tag}: blocked says so`);
      await js(`document.getElementById('rlEdit').focus();true`); await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`));
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.getElementById('rlErr').hidden`) && /could not be saved/.test(await txt('#rlErr')), `${tag}: a refused save says so on the field`);
      await H.key('Escape'); assert.ok(await until(`!document.querySelector('#modeDlg')`));
      await open(w, h, { ...base, simrules: 'setAside' }, world);
      assert.ok(await until(`!!document.getElementById('rlAside')`), `${tag}: setAside says so`);
      assert.ok(await js(`document.getElementById('rlView').textContent.trim()==='No general rules.'`), `${tag}: setAside starts empty`);
      // T020 (FR-013): the same section after a chat was open (Settings is a full-screen view, the chat is not in the picture): the section fits, Tab reaches Edit…, the focus returns to Edit… after Esc, Cancel and Save
      await H.load({ w, h, query: { simfloors: '1', ...base, simrules: 'on' }, ready: world === 'real' ? readyReal : retro ? readyRetro : `!!document.getElementById('stage')`, settle: false });
      await js(`(()=>{const d=document.querySelector('#stage .ro .ro-plate[data-id], #stage .desk[data-id]');if(d)d.click();return !!d})()`);
      assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`), `${tag}: the chat is open`);
      await H.click('#settingsBtn');
      assert.ok(await until(`!!document.querySelector('#rulesBox #rlEdit')`), `${tag}: with the chat open, Settings has General rules`);
      await js(`document.getElementById('rlH').scrollIntoView({block:'start'});document.activeElement.blur();true`);
      let tabs = 0; // a real Tab walk (bounded) from the page start to Edit…
      while (tabs < 120 && await activeId() !== 'rlEdit') { await H.key('Tab'); tabs++; }
      assert.strictEqual(await activeId(), 'rlEdit', `${tag} chat open: Tab reaches Edit… (${tabs} presses)`);
      const co = await js(`(()=>{const b=document.getElementById('rulesBox'),r=b.getBoundingClientRect();let min=99;for(const e of b.querySelectorAll('*')){if(![...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim()))continue;min=Math.min(min,parseFloat(getComputedStyle(e).fontSize));}
        return {min,over:b.scrollWidth>b.clientWidth+1,page:document.scrollingElement.scrollWidth>innerWidth+1,right:r.right<=innerWidth}})()`);
      assert.ok(co.min >= 10.5 && !co.over && !co.page && co.right, `${tag} chat open: text >= 10.5px and no sideways overflow ${JSON.stringify(co)}`);
      await shot('section-after-chat');
      await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .dlg.l .rl-ed')`) && await activeId() === 'rlText', `${tag} chat open: Enter opens the editor on the text`);
      await H.key('Escape');
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Esc closes the editor`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag} chat open: the focus returns to Edit… after Esc`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag} chat open: the editor opens again`);
      await js(`[...document.querySelectorAll('#modeDlg .dbtn button')].find(b=>b.textContent==='Cancel').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Cancel closes the editor`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag} chat open: the focus returns to Edit… after Cancel`);
      await H.key('Enter'); assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag} chat open: the editor opens a third time`);
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')`), `${tag} chat open: Save (text unchanged) closes the editor`);
      assert.strictEqual(await activeId(), 'rlEdit', `${tag} chat open: the focus returns to Edit… after Save`);
      console.log(`[114] rules ok ${tag}`);
    }
    // a small window: the control focused near the end of the editor lies above the sticky Cancel/Save bar (WCAG 2.4.11)
    {
      const tag = `${world} 640x480`;
      await open(640, 480, { ...base, simrules: 'on' }, world);
      await js(`document.getElementById('rlEdit').focus();true`); await H.key('Enter');
      assert.ok(await until(`!!document.querySelector('#modeDlg .rl-ed')`), `${tag}: the editor opens`);
      /* (#2293) a page without the OS focus fires no focusin, so the reveal never runs and a focused control stays under the bar: the page has the focus (emulated when a neighbour window takes it), and a failure prints the focus and the scroll offset */
      await H.focusPage({ emulate: 'first' });
      const above = (id) => js(`(()=>{const e=document.getElementById(${jsLiteral(id)}),b=document.querySelector('#modeDlg .dbtn');if(!e||!b)return null;const r=e.getBoundingClientRect(),q=b.getBoundingClientRect();let sc=e.parentElement;while(sc&&!/auto|scroll/.test(getComputedStyle(sc).overflowY))sc=sc.parentElement;return {bottom:Math.round(r.bottom),bar:Math.round(q.top),on:document.activeElement===e,pageFocus:document.hasFocus(),scrollTop:sc?Math.round(sc.scrollTop):null}})()`);
      await setText('Never print ' + tok + ' anywhere.');
      await js(`document.querySelector('#modeDlg .dbtn .primary').click();true`);
      assert.ok(await until(`!document.getElementById('rlMasked').hidden&&document.activeElement.id==='rlUseMask'`), `${tag}: the held save focuses Use the masked text`);
      const a1 = await above('rlUseMask');
      assert.ok(a1 && a1.on && a1.bottom <= a1.bar, `${tag}: Use the masked text is above the button bar ${JSON.stringify(a1)}`);
      await js(`document.getElementById('rlUseMask').click();true`);
      // Remove rules, reached by Tab from the text: the focus reveal keeps it clear of the bar
      await js(`document.getElementById('rlText').focus();true`);
      if (process.env.RULES_MUTANT === 'nofocus') await H.loseFocus(); /* mutant: the page has no focus when Tab is pressed (the case of #2293) */
      await H.key('Tab');
      const a2 = await above('rlRemove');
      if (!(a2 && a2.on && a2.bottom <= a2.bar)) await H.shot(path.join(OUT, `114-rules-${world}-tab-remove-640x480.png`), { prep: 'calm', blur: false, delay: 100 }).catch(() => {});
      assert.ok(a2 && a2.on && a2.bottom <= a2.bar, `${tag}: Remove rules, reached by Tab, is above the button bar ${JSON.stringify(a2)}`);
      await H.releaseFocus();
      console.log(`[114] rules ok ${tag}`);
    }
    console.log(`[114] rules PASS ${world}`);
  }
};
