/*
 * Spec 114 T015 (FR-024; US1): the composer line for the first-message chain and the send, in the simulator (rules and memory in RAM, example path, no AI
 * credits, nothing written). Extends spec 116's `shots-116-note.js` (the same host `#memNote`). At 1440x900 and 1280x800, Open office and Real office in one
 * run; the Retro arcade with DRIVER_WORLD=retro:
 *  - with the rules (simrules=on) and the memory (simmemory=on) the line reads "Sent with your next message: rules, memory note", a closed disclosure holding
 *    the chain: the general rules part, then the memory note part;
 *  - with only the rules it reads "...: rules"; with neither there is no line;
 *  - the first typed message goes: the sent line above the bubble opens the SAME text the preview held, byte for byte (what the simulator's fake received),
 *    and the line is gone; the second message carries nothing;
 *  - the rules are changed after the preview (the bridge's rulesPut): the send is refused, the chat is Ready (not Error), the text is back in the message box,
 *    the line is refreshed with the new text and says "The rules changed. Check what is sent and press Send again."; pressing Send again sends, and what was
 *    sent is the new preview;
 *  - text >= 10.5px, no sideways overflow in the composer.
 * Shots: 114-send-[<world>-]<state>-<w>x<h>.png in OUT. Prints "[114] send PASS". Linux with xvfb-run (never display :99):
 *
 *   npm run build
 *   OUT=$PWD/test-results/114-send DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 \
 *     DURBAR_DRIVER=$PWD/scripts/shots-114-send.js xvfb-run -a npx electron . --no-sandbox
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
  const opts = (world) => (world === 'real' ? { ready: readyReal, settle: false } : world === 'retro' ? { ready: readyRetro, settle: false } : {});
  const openAgent = (world) => world !== 'flat' ? js(`(()=>{const d=[...document.querySelectorAll('#stage .ro .ro-plate[data-id]')].find(x=>!/needs your|asks you|waiting/i.test(x.innerText));if(d)d.click();return d?d.dataset.id:''})()`) : js(`(()=>{const d=[...document.querySelectorAll('#stage .desk[data-id]')].find(x=>!/needs your|asks you|waiting/i.test(x.innerText));if(d)d.click();return d?d.dataset.id:''})()`);
  const type = (t) => js(`(()=>{const i=document.getElementById('msgInput');i.value=${jsLiteral(t)};i.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('sendBtn').click();})()`);
  const SENTENCE = 'The rules changed. Check what is sent and press Send again.';
  for (const [world, base] of worlds) for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const name = (state) => path.join(OUT, `114-send-${world === 'flat' ? '' : world + '-'}${state}-${w}x${h}.png`);
    const shot = (state) => H.shot(name(state), { prep: 'calm', blur: false, delay: 300 });
    const noteInView = () => js(`(()=>{const n=document.querySelector('#chat .mem-stale');if(n)n.scrollIntoView({block:'end'});return !!n})()`); // the chat sticks to its last line: the note is brought into the picture
    const shotNote = async (state) => { await H.settle(); await noteInView(); return H.shot(name(state), { prep: 'mouse', blur: false, delay: 400 }); }; // after Settings has faded out, with the note scrolled into the picture
    const shotNow = (state) => H.shot(name(state), { prep: 'mouse', blur: false, delay: 0 }); // the chat sticks to the bottom while the simulator's reply streams
    const open = async (query) => { await H.load({ w, h, query: { ...base, ...query }, ...opts(world) }); await openAgent(world); assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`), 'the chat is open'); };
    const summary = `document.querySelector('#memNote summary').textContent`;
    const saveRules = async (text, chatOpen = true) => {
      await H.click('#settingsBtn');
      assert.ok(await until(`!!document.querySelector('#rulesBox #rlEdit')`), 'Settings shows the General rules section');
      await js(`document.getElementById('rlEdit').click();true`);
      assert.ok(await until(`!!document.getElementById('rlText')`), 'the editor is open');
      await js(`(()=>{const t=document.getElementById('rlText');t.value=${jsLiteral(text)};t.dispatchEvent(new Event('input',{bubbles:true}));return true})()`);
      await js(`[...document.querySelectorAll('#modeDlg button')].find(b=>b.textContent==='Save').click();true`);
      assert.ok(await until(`!document.querySelector('#modeDlg')&&document.getElementById('rlView').textContent.length>0`), 'the rules were saved');
      await H.key('Escape');
      assert.ok(await until(chatOpen ? `!document.querySelector('#rulesBox')&&!!document.getElementById('msgInput')` : `!document.querySelector('#rulesBox')`), 'Settings is closed');
    };

    // neither: no line
    await open({});
    assert.ok(await js(`document.getElementById('memNote').hidden===true&&document.getElementById('memNote').children.length===0`), `${w}: no rules, no memory: no line`);
    // the rules only
    await open({ simrules: 'on' });
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), `${w}: the line is in the composer with the rules only`);
    assert.strictEqual(await js(summary), 'Sent with your next message: rules');
    // both
    await open({ simrules: 'on', simmemory: 'on' });
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), `${w}: the line is in the composer`);
    assert.strictEqual(await js(summary), 'Sent with your next message: rules, memory note');
    const text = await js(`document.querySelector('#memNote pre').textContent`);
    assert.ok(/^\[General rules [0-9a-f]{16} from Agent Durbar\./.test(text) && text.includes('Answer in short plain sentences.') && /\[End of general rules [0-9a-f]{16}\]\n\n\[Memory note [0-9a-f]{16} from Agent Durbar\./.test(text) && /\[End of memory note [0-9a-f]{16}\]$/.test(text), 'the preview holds the rules part, then the memory note part');
    assert.ok(await js(`!document.querySelector('#memNote details').open`), 'closed by default');
    await shot('preview');
    await js(`document.querySelector('#memNote summary').click();true`);
    assert.ok(await until(`document.querySelector('#memNote details').open`), 'the summary opens it');
    await shot('preview-open');
    assert.strictEqual(await js(`[...document.querySelectorAll('#memNote summary,#memNote pre,#memNote .mem-note-lead')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<10.5).length`), 0, 'text is at least 10.5px');
    assert.ok(await js(`(()=>{const c=document.querySelector('.composer');return c.scrollWidth<=c.clientWidth+1})()`), `${w}: no sideways overflow in the composer`);

    // the first typed message: the sent line opens the text that was previewed
    await type('Please read the notes and tell me what you find');
    assert.ok(await until(`!!document.querySelector('#chat .mem-note-sent')`), `${w}: the sent line appears`);
    assert.strictEqual(await js(`document.querySelector('#chat .mem-note-sent button span:last-child').textContent`), 'Sent first: rules, memory note', 'the line above the bubble says what went');
    assert.ok(await js(`!document.querySelector('.dlg')`), 'collapsed: no dialog until the line is pressed');
    await shotNow('sent');
    // T017: the line opens the exact text in a read-only dialog (textContent), Esc closes it, the focus goes back to the line's button
    await js(`document.querySelector('#chat .mem-note-sent button').focus();document.querySelector('#chat .mem-note-sent button').click();true`);
    assert.ok(await until(`!!document.querySelector('.dlg .mem-note-text')`), `${w}: the dialog opens`);
    assert.strictEqual(await js(`document.querySelector('.dlg .mem-note-text').textContent`), text, 'what the simulator received is the text the preview held, byte for byte');
    assert.ok(await js(`document.querySelector('.dlg #mdT').textContent==='Sent first: rules, memory note'&&/general rules/.test(document.querySelector('.dlg #mdB').textContent)`), 'the dialog names the rules');
    assert.strictEqual(await js(`[...document.querySelectorAll('.dlg .mem-note-text,.dlg #mdB,.dlg #mdT')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<10.5).length`), 0, 'dialog text is at least 10.5px');
    await H.shot(name('sent-dialog'), { prep: 'mouse', blur: false, delay: 400 }); // the dialog fades in: wait for it
    await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    assert.ok(await until(`!document.querySelector('.dlg')`), 'Esc closes the dialog');
    assert.ok(await js(`document.activeElement===document.querySelector('#chat .mem-note-sent button')`), 'the focus is back on the line');
    assert.ok(await until(`document.getElementById('memNote').hidden===true&&document.getElementById('memNote').children.length===0`), 'the line is gone once the chain was sent');
    await shotNow('sent');
    await type('And one more thing');
    assert.ok(await until(`[...document.querySelectorAll('#chat .msg.user .bubble')].some(b=>b.textContent==='And one more thing')`), 'the second message is in the chat');
    assert.strictEqual(await js(`document.querySelectorAll('#chat .mem-note-sent').length`), 1, 'the second message carries nothing');

    // the rules change after the preview: the send is refused, the line says so and shows the new text
    await open({ simrules: 'on', simmemory: 'on' });
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), `${w}: the line is back on a new chat`);
    const old = await js(`document.querySelector('#memNote pre').textContent`);
    // the person saves other rules in Settings (the real editor, rules in RAM) while the chat's preview is on screen
    await saveRules('Answer in plain words, one idea per line.');
    await type('Show me the registry');
    assert.ok(await until(`!!document.querySelector('#memNote .mem-note-said')`), `${w}: the line says why nothing was sent`);
    assert.strictEqual(await js(`document.querySelector('#memNote .mem-note-said').textContent`), SENTENCE);
    const fresh = await js(`document.querySelector('#memNote pre').textContent`);
    assert.ok(fresh !== old && fresh.includes('Answer in plain words, one idea per line.') && !fresh.includes('Answer in short plain sentences.'), 'the line was refreshed with the new text');
    assert.ok(await js(`document.getElementById('msgInput').value==='Show me the registry'`), 'the typed text is back in the message box');
    assert.ok(await js(`!document.querySelector('#chat .mem-note-sent')`), 'no sent line: nothing went');
    assert.ok(await js(`!/error/i.test(document.querySelector('#chat').dataset.state||'')&&!document.querySelector('#chat .note.err, #chat .msg.error')`), 'the chat is not in Error');
    await shot('refused');
    await js(`document.getElementById('sendBtn').click();true`);
    assert.ok(await until(`!!document.querySelector('#chat .mem-note-sent')`), 'pressing Send again sends');
    await js(`document.querySelector('#chat .mem-note-sent button').click();true`);
    assert.ok(await until(`!!document.querySelector('.dlg .mem-note-text')`), 'the line opens the dialog');
    assert.strictEqual(await js(`document.querySelector('.dlg .mem-note-text').textContent`), fresh, 'and what went is the refreshed preview');
    assert.ok(await until(`document.getElementById('memNote').hidden===true`), 'the line is gone');

    // T018 (FR-026, Q2 b): a chat that already got the rules shows one quiet note when the rules change; the button puts the Updated rules in the composer line; nothing goes by itself
    await open({ simrules: 'on' });
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), `${w}: the first-message line is there`);
    await type('Read the notes please');
    assert.ok(await until(`!!document.querySelector('#chat .mem-note-sent')`), `${w}: the first message went with the rules`);
    assert.ok(await until(`document.getElementById('memNote').hidden===true`), 'the line is gone once the rules went');
    assert.strictEqual(await js(`document.querySelectorAll('#chat .mem-stale').length`), 0, 'no note while the rules are as the chat got them');
    const bubbles = await js(`document.querySelectorAll('#chat .msg.user .bubble').length`);
    await saveRules('Answer in plain words, one idea per line.');
    assert.ok(await until(`document.querySelectorAll('#chat .mem-stale').length===1`), `${w}: the rules changed note appears in the chat`);
    assert.strictEqual(await js(`document.querySelector('#chat .mem-stale .mem-stale-text').textContent`), 'The rules changed since this chat got them.');
    assert.strictEqual(await js(`document.querySelector('#chat .mem-stale .mem-stale-add').textContent`), 'Add the updated rules to my next message');
    assert.ok(await js(`document.getElementById('memNote').hidden===true`), 'the note sent nothing and the line shows nothing yet');
    assert.strictEqual(await js(`document.querySelectorAll('#chat .msg.user .bubble').length`), bubbles, 'no message went by itself');
    assert.strictEqual(await js(`[...document.querySelectorAll('#chat .mem-stale,#chat .mem-stale button')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<10.5).length`), 0, 'text is at least 10.5px');
    assert.ok(await js(`(()=>{const c=document.querySelector('#chat .mem-stale');return c.scrollWidth<=c.clientWidth+1})()`), 'the note does not overflow sideways');
    assert.ok(await noteInView(), 'the note is there to be shown');
    await shotNote('stale-note');
    await saveRules('Answer in plain words, two ideas per line.');
    assert.strictEqual(await js(`document.querySelectorAll('#chat .mem-stale').length`), 1, 'a second change replaces the note, never a second one');
    await js(`document.querySelector('#chat .mem-stale .mem-stale-add').click();true`);
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), `${w}: the composer line shows the updated rules`);
    assert.ok(await until(`document.activeElement===document.querySelector('#memNote summary')`), 'focus moved to the composer line, not lost to the page');
    assert.strictEqual(await js(`document.querySelector('#chat .mem-stale .mem-stale-text').textContent`), 'The updated rules go with your next message.');
    assert.strictEqual(await js(`[...document.querySelectorAll('#chat .mem-stale button')].map(b=>b.textContent).join('|')`), 'Do not add', 'armed: only Do not add');
    assert.strictEqual(await js(`document.querySelector('#chat .mem-stale').getAttribute('aria-label')`), 'Rules changed');
    assert.ok(await noteInView(), 'the armed note is there to be shown');
    await shotNote('stale-armed');
    // Do not add: the line goes, the note asks again, focus is on Add
    await js(`document.querySelector('#chat .mem-stale .mem-stale-undo').focus();document.querySelector('#chat .mem-stale .mem-stale-undo').click();true`);
    assert.ok(await until(`document.getElementById('memNote').hidden===true`), 'Do not add: the composer line is gone');
    assert.strictEqual(await js(`[...document.querySelectorAll('#chat .mem-stale button')].map(b=>b.textContent).join('|')`), 'Add the updated rules to my next message|Dismiss', 'the note has its buttons back');
    assert.ok(await js(`document.activeElement===document.querySelector('#chat .mem-stale .mem-stale-add')`), 'focus is on Add');
    await js(`document.querySelector('#chat .mem-stale .mem-stale-add').click();true`);
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')`), 'Add again: the line is back');
    assert.strictEqual(await js(summary), 'Sent with your next message: updated rules');
    const upd = await js(`document.querySelector('#memNote pre').textContent`);
    assert.ok(/^\[Updated rules [0-9a-f]{16} from Agent Durbar\./.test(upd) && upd.includes('two ideas per line') && /\[End of updated rules [0-9a-f]{16}\]$/.test(upd), 'the line holds the Updated rules frame with the new text');
    assert.strictEqual(await js(`document.querySelectorAll('#chat .msg.user .bubble').length`), bubbles, 'still nothing sent: the person sees the text before Send');
    await shotNote('stale-updated-preview');
    await type('Now tell me the plan');
    assert.ok(await until(`document.querySelectorAll('#chat .mem-note-sent').length===2`), `${w}: the updated rules went with the message`);
    assert.strictEqual(await js(`[...document.querySelectorAll('#chat .mem-note-sent button span:last-child')].pop().textContent`), 'Updated rules sent', 'the line says Updated rules sent');
    assert.ok(await until(`document.querySelectorAll('#chat .mem-stale').length===0&&document.getElementById('memNote').hidden===true`), 'sending clears the note and the line');
    await saveRules('Answer in plain words, three ideas per line.');
    assert.ok(await until(`document.querySelectorAll('#chat .mem-stale').length===1`), 'a new change after that shows the note again');
    await js(`document.querySelector('#chat .mem-stale .mem-stale-x').click();true`);
    assert.strictEqual(await js(`document.querySelectorAll('#chat .mem-stale').length`), 0, 'dismissing clears the note');
    await shotNote('stale-dismissed');

    // T019 (FR-023): the Send rules switch for this chat: off records, the line says so, the first bubble's Sent first line lists no rules
    await open({ simrules: 'on', simmemory: 'on' });
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) #memRulesSw')`), `${w}: the Send rules switch is on the line`);
    const sw = await js(`(()=>{const b=document.getElementById('memRulesSw'),l=document.getElementById('memRulesLabel'),s=document.getElementById('memRulesState');return {role:b.getAttribute('role'),checked:b.getAttribute('aria-checked'),tag:b.tagName,label:l.textContent,state:s.textContent,tab:b.tabIndex,small:[l,s].filter(e=>parseFloat(getComputedStyle(e).fontSize)<10.5).length,w:b.getBoundingClientRect().width,over:(()=>{const c=document.querySelector('.composer');return c.scrollWidth>c.clientWidth+1})()}})()`);
    assert.deepStrictEqual({ role: sw.role, checked: sw.checked, tag: sw.tag, label: sw.label, small: sw.small, over: sw.over }, { role: 'switch', checked: 'true', tag: 'BUTTON', label: 'Send rules', small: 0, over: false }, 'a real switch, on, labelled, text at least 10.5px, no overflow');
    assert.ok(/^On: /.test(sw.state) && sw.tab >= 0 && sw.w > 0, 'the state is in words and the switch is keyboard reachable');
    await shot('switch-on');
    await js(`document.getElementById('memRulesSw').focus();true`);
    await H.key('Enter'); // the keyboard works the switch (a button)
    assert.ok(await until(`!!document.querySelector('#memNote .mem-rules-off')`), `${w}: the line says the rules are not sent`);
    assert.strictEqual(await js(`document.querySelector('#memNote .mem-rules-off').textContent`), 'Rules not sent in this chat. It stays off here; a new chat sends them.');
    assert.strictEqual(await js(summary), 'Sent with your next message: memory note', 'the memory note still goes');
    assert.ok(await js(`!document.getElementById('memRulesSw')&&!/General rules/.test(document.querySelector('#memNote pre').textContent)`), 'no switch and no rules in the preview any more');
    assert.ok(await js(`document.activeElement===document.querySelector('#memNote summary')||document.activeElement===document.getElementById('msgInput')`), 'after Enter on the switch the focus is the summary or the message box, never lost to the page');
    assert.strictEqual(await js(`[...document.querySelectorAll('#memNote .mem-rules-off,#memNote summary')].filter(e=>parseFloat(getComputedStyle(e).fontSize)<10.5).length`), 0, 'text is at least 10.5px');
    await shot('switch-off');
    await type('Tell me about the notes');
    assert.ok(await until(`!!document.querySelector('#chat .mem-note-sent')`), `${w}: the sent line appears`);
    assert.strictEqual(await js(`document.querySelector('#chat .mem-note-sent button span:last-child').textContent`), 'Sent first: memory note', 'the first bubble lists no rules');
    await js(`document.querySelector('#chat .mem-note-sent button').click();true`);
    assert.ok(await until(`!!document.querySelector('.dlg .mem-note-text')`), 'the line opens the dialog');
    assert.ok(!/General rules|Answer in short plain sentences/.test(await js(`document.querySelector('.dlg .mem-note-text').textContent`)), 'what went holds no rules');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));true`);
    assert.ok(await until(`!document.querySelector('.dlg')`), 'Esc closes the dialog');
    assert.ok(await until(`document.getElementById('memNote').hidden===true&&!document.querySelector('#memNote .mem-rules-off')`), `${w}: after the first message has gone the skipped line is hidden (D1, FR-024)`);
    await shot('skipped-after-send');

    // full-size rules (80 lines, under 4,000 characters), disclosure open: the text scrolls inside itself and the message box stays in the window
    await H.load({ w, h, query: { ...base, simrules: 'on', simmemory: 'on' }, ...opts(world) });
    const longRules = Array.from({ length: 80 }, (_, i) => `Rule ${i + 1}: answer briefly and name each file.`).join('\n');
    await saveRules(longRules, false);
    await openAgent(world);
    assert.ok(await until(`!!document.querySelector('#memNote:not([hidden]) details summary')&&document.querySelector('#memNote pre').textContent.includes('Rule 80:')`), `${w}: the long rules are in the preview`);
    const docBefore = await js(`document.documentElement.scrollHeight`);
    await js(`document.querySelector('#memNote summary').click();true`);
    assert.ok(await until(`document.querySelector('#memNote details').open`), 'the long preview opens');
    await H.settle();
    const geo = await js(`(()=>{const i=document.getElementById('msgInput').getBoundingClientRect(),p=document.querySelector('#memNote pre');return {bottom:i.bottom,top:i.top,h:innerHeight,doc:document.documentElement.scrollHeight,preH:p.getBoundingClientRect().height,scroll:p.scrollHeight>p.clientHeight,tab:p.tabIndex}})()`);
    assert.ok(geo.bottom <= geo.h && geo.top >= 0 && geo.doc <= Math.max(docBefore, geo.h) + 1, `${world} ${w}: with long rules open the message box stays in the window (${JSON.stringify({ ...geo, docBefore })})`);
    assert.ok(geo.scroll && geo.tab === 0, 'the long text scrolls inside itself and the keyboard reaches it');
    await shot('long-open');
    // T041 (FR-051): Copilot names a chat after its first message, so the vendor title starts with the rules frame; Durbar's views never show it
    await H.load({ w, h, query: { ...base, simtitles: 'frame' }, ...opts(world) });
    assert.ok(await until(`document.body.innerText.includes('Release notes for v0.3')`), `${world} ${w}: the title the frame was taken off shows`);
    const FRAME = /\[(General|Floor) rules|Memory note [0-9a-f]|from Agent Durbar/;
    assert.ok(!FRAME.test(await js(`document.body.innerText`)), `${world} ${w}: no frame in the office rows`);
    // every agent is opened in turn: the one whose frame was taken off (it shows the words after it) and the frame-only one (it shows its folder name)
    const sel = world !== 'flat' ? '#stage .ro .ro-plate[data-id]' : '#stage .desk[data-id]';
    const ids = await js(`[...document.querySelectorAll(${jsLiteral(sel)})].filter(x=>!/needs your|asks you|waiting/i.test(x.innerText)).map(x=>x.dataset.id)`);
    assert.ok(ids.length >= 5, `${world} ${w}: agents to open (${ids.length})`);
    const heads = [];
    let releaseId = '';
    for (const id of ids) {
      await js(`(()=>{const d=document.querySelector(${jsLiteral(sel + '[data-id="' + id + '"]')});if(d)d.click();return !!d})()`);
      assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`), `${world} ${w}: the chat of ${id} opens`);
      const seen = await js(`({head:(document.getElementById('panelTitle')?.innerText||'').trim(),ph:document.getElementById('msgInput')?.placeholder||'',all:document.body.innerText,markup:(()=>{const c=document.body.cloneNode(true);c.querySelectorAll('style,script').forEach(x=>x.remove());return /\\[General rules|from Agent Durbar/.test(c.innerHTML)})()})`);
      assert.ok(!FRAME.test(seen.head + '|' + seen.ph + '|' + seen.all), `${world} ${w}: no frame in the header, placeholder or text of ${id} (${seen.head.slice(0, 80)})`);
      assert.ok(seen.head.length > 0 && seen.ph.length > 0, `${world} ${w}: ${id} still shows a name (the folder's, when the title was only a frame)`);
      assert.ok(!seen.markup, `${world} ${w}: no frame in the page markup of ${id}`);
      heads.push(seen.head + '|' + seen.ph);
      if ((seen.head + '|' + seen.ph).includes('Release notes for v0.3')) releaseId = id; // the arcade shows the title in the message box's placeholder, the other worlds in the header too
      await H.key('Escape');
      await until(`!document.body.classList.contains('panel-open')`);
    }
    assert.ok(heads.some((x) => x.includes('Release notes for v0.3')), `${world} ${w}: the agent whose title began with the frame shows the words after it (${heads.join(' ; ').slice(0, 300)})`);
    assert.ok(!heads.every((x) => x.includes('Release notes')), 'other agents are unchanged');
    // the picture: the chat of the agent whose title began with the frame is open, the pointer is off the desks
    assert.ok(releaseId, 'the agent whose title began with the frame was found');
    await js(`(()=>{const d=document.querySelector(${jsLiteral(sel + '[data-id="' + releaseId + '"]')});if(d)d.click();return !!d})()`);
    assert.ok(await until(`document.body.classList.contains('panel-open')&&/Release notes for v0.3/.test((document.getElementById('panelTitle')?.innerText||'')+'|'+(document.getElementById('msgInput')?.placeholder||''))`), `${world} ${w}: the chat of the stripped title opens`);
    await shot('frame-title');
  }
  console.log('[114] send PASS ' + worlds.map((x) => x[0]).join(','));
};
