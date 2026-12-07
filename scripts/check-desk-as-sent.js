/*
 * Check for spec 120 stage 2 slice 2a-1 (FR-441; was check-done-desk-mask.js, spec 041 FR-065): the office floor shows agent text as the agent
 * app sent it. Simulator only (no AI credits).
 *
 *   npm run check:ui -- --only check-desk-as-sent
 *
 * `simreply=secrets` plants three token-shaped words (`ghp_`, `github_pat_`, `sk-`; built at run time here and in sim.ts, invented) in every done
 * reply, every sub-agent's task, result and error, a helper's tool starts (`bash --api-key K`, a fetch URL with `?key=K`) and an error intent. The
 * driver adds, through the page's own event handler, a main agent's tool start with an API key, a working intent and a question holding the
 * values. They must be shown where they were sent: the done desks' accessible name and title (their plain reading: Markdown marks and `_` out, as
 * before), the expanded helper cards, the live readout of a tool start and a lobby place's words, the stored task of a working intent, and the Needs
 * you inbox's row of an agent's error line. The answer bar repeats the question card's own words (as sent since slice 2a-2 part 2a).
 * Kept from the old driver: the navigator opens with Ctrl+F (⌘F) and closes with Escape (spec 074 T043).
 * Without the redact module (`noredact=1`) and without safetext.js the desk family still shows the text (it no longer reads a mask).
 * Slice 2a-2 part 2b: a permission line's command is shown as sent (it was pinned as masked until then). Slice 2a-2 part 1:
 * a previous session's title, the chat's "Send failed" note (simsendfail=secret) and a runtime title show the text as sent, hidden characters as marks.
 * At 1440x900 and 1280x800. A miss prints DRIVER FAILED (Electron still exits 0), so the npm script exits non-zero unless "all checks passed" is printed.
 */
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');
const path = require('path');
const OUT = process.env.OUT || require('os').tmpdir();
const GHP = 'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'; // as sim.ts SECRETS_TEXT
const GHP_PLAIN = GHP.replace(/_/g, ''); // the desk's plain reading drops `_` (Markdown emphasis), as before spec 120
const SK = 's' + 'k-' + 'proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const KEY = 'Kd93' + 'LmP27xQvB' + 'w5Zt';
module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js, until } = H;
  const emit = (ev) => js(`window.__durbarSimUi.emit(JSON.parse(${jsLiteral(JSON.stringify(ev))}))`);
  const doneDesks = () => js(`[...document.querySelectorAll('#stage .desk.is-done')].map(d=>({t:d.title,a:d.getAttribute('aria-label')||''}))`);
  const back = async () => { await js(`(()=>{const b=document.getElementById('backBtn');if(b)b.click();})()`); await until(`!document.body.classList.contains('panel-open')`); };
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const tag = `${w}`;
    await H.load({ w, h, query: { simreply: 'secrets' }, ready: 'fit' });
    // 1. done desks: the reply's start, as sent (plain). The lounge (spec 001 FR-051) rolls done desks onto the couch, where a desk has no title, so the
    //    lounge is switched off for this check (its own Settings switch, kept in the window's storage) and on again after it
    await js(`(()=>{try{localStorage.setItem('durbar.shutters','off');}catch(e){}return 1})()`);
    await H.load({ w, h, query: { simreply: 'secrets' }, ready: 'fit' });
    const dd = await doneDesks();
    await js(`(()=>{try{localStorage.removeItem('durbar.shutters');}catch(e){}return 1})()`);
    assert.ok(dd.length > 0 && dd.some((d) => d.a.includes('Token check: ' + GHP_PLAIN)), `${tag}: DESK a done desk's accessible name shows the reply as sent: ${JSON.stringify(dd.slice(0, 2))}`);
    assert.ok(dd.some((d) => d.t.includes('Token check: ' + GHP_PLAIN)), `${tag}: DESK a titled done desk's title shows the reply as sent (review of #2351, Ruben's side F4: at least one titled done desk): ${JSON.stringify(dd.map((d) => d.t.slice(0, 60)))}`);
    const main = await js(`(()=>{const a=window.__durbarSimUi.agents().filter(x=>!x.parent&&x.live);return a.map(x=>x.id)})()`);
    assert.ok(main.length >= 4, `${tag}: live main agents (${main.length})`);
    const [m1, m2, m3] = main;
    // 2. a tool start: the live readout's phrase on the desk (and its tooltip), as sent
    await js(`window.__durbarSimUi.agents().find(x=>x.id===${jsLiteral(m1)}).intent=''`);
    await emit({ type: 'status', sessionId: m1, timestamp: Date.now(), status: 'working' });
    await emit({ type: 'toolCall', sessionId: m1, timestamp: Date.now(), callId: 'x1', tool: 'bash', phase: 'start', args: { command: 'curl --api-key ' + KEY + ' https://example.test/a' } });
    assert.ok(await until(`(()=>{const d=document.querySelector(${jsLiteral('#stage .desk[data-id="' + m1 + '"]')});return !!d&&(d.textContent+' '+d.title+' '+(d.getAttribute('aria-label')||'')).includes(${jsLiteral(KEY)})})()`, 8000), `${tag}: READOUT the desk shows the tool start's argument as sent`);
    // 2a. the lobby (spec 001 FR-034..FR-040): a lobby chip says what its agent is doing, as sent; then the navigator opens with Ctrl+F (⌘F) and closes with Escape (spec 074 T043, kept from the old driver)
    const lobbyWords = `[...document.querySelectorAll('.lobby .pv, .lobby .place')].map(e=>e.textContent+' '+e.title+' '+(e.getAttribute('aria-label')||'')).join(' | ')`;
    const lobbyOk = await until(`(${lobbyWords}).includes(${jsLiteral(KEY)})`, 8000);
    assert.ok(lobbyOk, `${tag}: LOBBY a lobby chip or place says the tool start's argument as sent: ${String(await js(lobbyWords)).slice(0, 600)}`);
    await H.key('F', [process.platform === 'darwin' ? 'meta' : 'control'], { char: 'never' });
    assert.ok(await until(`!!document.getElementById('palDlg')`, 5000), `${tag}: the navigator opens with Ctrl+F (⌘F)`);
    await js(`(document.getElementById('palIn')||{focus(){}}).focus()`);
    for (let k = 0; k < 6 && (await js(`!!document.getElementById('palDlg')`)); k++) await H.key('Escape', [], { char: 'never' });
    assert.ok(await until(`!document.getElementById('palDlg')`, 3000), `${tag}: Escape closes the navigator`);
    // 2b. FR-441's visible marks (review of #2351, Ruben's side F1): a working intent with a direction override, a zero-width joiner and a bell shows each as its
    //     mark in the desk's text line, title and accessible name, never the raw character; a picture of it at each size
    {
      const PERSIAN = '\u0645\u06cc\u200c\u062e\u0648\u0627\u0647\u0645';
      const HIDE = PERSIAN + ' pay\u200dpal ' + 'report\u202etxt.exe' + ' a\u200db\u2060c\x07d'; /* the two joiner cases first, so the desk's text line shows them in the picture */
      await emit({ type: 'status', sessionId: m3, timestamp: Date.now(), status: 'working', intent: HIDE });
      const seenMarks = await until(`(()=>{const d=document.querySelector(${jsLiteral('#stage .desk[data-id="' + m3 + '"]')});return !!d&&(d.title+' '+(d.getAttribute('aria-label')||'')).includes('\u27e6U+202E\u27e7')})()`, 8000);
      const dm = await js(`(()=>{const d=document.querySelector(${jsLiteral('#stage .desk[data-id="' + m3 + '"]')});return {t:d.title,a:d.getAttribute('aria-label')||'',x:d.innerText}})()`);
      const rawIn = (t) => /[\u202e\u2060\x07]|[a-z]\u200d[a-z]/.test(t);
      assert.ok(seenMarks && ['\u27e6U+202E\u27e7', '\u27e6U+200D\u27e7', '\u27e6U+2060\u27e7', '\u27e6U+0007\u27e7'].every((m) => dm.t.includes(m) && dm.a.includes(m)), `${tag}: MARKS the desk's title and accessible name show each hidden character as its mark: ${JSON.stringify(dm).slice(0, 300)}`);
      assert.ok(!rawIn(dm.t) && !rawIn(dm.a) && !rawIn(dm.x), `${tag}: MARKS no raw hidden character in the desk's title, accessible name or text`);
      assert.ok(dm.t.includes(PERSIAN) && dm.t.includes('pay\u27e6U+200D\u27e7pal'), `${tag}: JOINERS a Persian word keeps its non-joiner, a joiner in a Latin word is marked: ${dm.t.slice(0, 300)}`);
      await H.shot(path.join(OUT, `120-desk-marks-${w}x${h}.png`), { tag: 'desk-marks' });
    }
    // 3. a working intent: the stored task holds the values (plain)
    await emit({ type: 'status', sessionId: m2, timestamp: Date.now(), status: 'working', intent: 'Using ' + GHP + ' and ' + SK });
    const st2 = await js(`window.__durbarSimUi.agents().find(x=>x.id===${jsLiteral(m2)}).task`);
    assert.ok(st2.includes(GHP_PLAIN) && st2.includes(SK), `${tag}: TASK the working intent is stored as sent (plain): ${JSON.stringify(st2)}`);
    // 4. slice 2a-2 part 2b: a permission line's command as sent (the permission card's words, liveact.js AS_SENT)
    await emit({ type: 'status', sessionId: m3, timestamp: Date.now(), status: 'needs-permission', intent: 'Waiting for permission: run curl --api-key ' + KEY + ' https://example.test/a' });
    const st3 = await js(`window.__durbarSimUi.agents().find(x=>x.id===${jsLiteral(m3)}).task`);
    assert.ok(st3 === 'Waiting for permission: run curl --api-key ' + KEY + ' https://example.test/a', `${tag}: PERM-2a-2 the permission line shows the command as sent: ${JSON.stringify(st3)}`);
    // 5. the Needs you inbox (an agent's error line as sent) and the answer bar
    await emit({ type: 'question', sessionId: m2, timestamp: Date.now(), phase: 'asked', requestId: 'q-sent', questions: [{ question: 'Shall I keep ' + SK + ' in the file?', header: 'Keys', multiSelect: false, options: [{ label: 'Yes' }, { label: 'No' }] }] });
    await js(`document.getElementById('inboxBtn').click()`);
    const inboxOk = await until(`[...document.querySelectorAll('.ib-t')].some(e=>e.textContent.includes(${jsLiteral('Token check: ' + GHP_PLAIN)}))`, 8000);
    const rows = String(await js(`[...document.querySelectorAll('.ib-t')].map(e=>e.textContent.slice(0,60)).join(' | ')`));
    assert.ok(inboxOk, tag + ": INBOX the Needs you inbox shows an agent's error line as sent: " + rows.slice(0, 2000));
    await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
    await emit({ type: 'output', sessionId: m2, timestamp: Date.now(), delta: 'Long note.\n\n'.repeat(80), final: true, text: 'Long note.\n\n'.repeat(80) });
    await js(`(()=>{const d=document.querySelector(${jsLiteral('#stage .desk[data-id="' + m2 + '"]')});if(d)d.click();})()`);
    await until(`document.body.classList.contains('panel-open')&&!!document.querySelector('#chat .note.perm')`);
    // the answer bar repeats the question card's own words (deskText of the card's text, no mask of its own); the card is as sent since slice 2a-2 part 2a
    const barOk = await until(`(()=>{const c=document.getElementById('chat');c.scrollTop=0;c.dispatchEvent(new Event('scroll'));const b=document.getElementById('answerBar'),q=document.querySelector('#chat .note.question .q-md');return !!b&&!b.hidden&&!!q&&b.textContent.includes(q.textContent.trim())&&/Shall I keep/.test(b.textContent)})()`, 20000);
    assert.ok(barOk, `${tag}: BAR the answer bar shows the question as the card shows it`);
    await back();
    // 6. sparse offices with expanded helper cards: the planted task, result and error as sent (plain)
    await H.load({ w, h, query: { sim: '2', simrooms: '1', simhelpers: '3', simreply: 'secrets' }, ready: 'fit' });
    assert.ok(await until(`document.querySelectorAll('#stage .helper.hx').length===6`, 10000), `${tag}: the expanded cards are on the floor`);
    const cards = await js(`[...document.querySelectorAll('#stage .helper.hx')].map(x=>x.innerText+' '+x.title).join(' | ')`);
    assert.ok(cards.includes(GHP_PLAIN), `${tag}: CARDS the expanded helper cards show the planted text as sent (plain): ${cards.slice(0, 300)}`);
  }
  // 7. no redact module, and no safetext.js: the desk family reads no mask, so the done desks still show the reply
  await H.load({ w: 1440, h: 900, query: { simreply: 'secrets', noredact: '1' }, ready: 'fit' });
  const nr = await doneDesks();
  assert.ok(nr.length > 0 && nr.some((d) => (d.t + ' ' + d.a).includes('Token check: ' + GHP_PLAIN)), `NOREDACT: done desks show the reply without the redact module: ${JSON.stringify(nr.slice(0, 2))}`);
  ctx.win.webContents.session.webRequest.onBeforeRequest({ urls: ['*://*/*safetext.js', 'file:///*safetext.js'] }, (d, cb) => cb({ cancel: true }));
  try {
    await H.load({ w: 1440, h: 900, query: { simreply: 'secrets' }, ready: 'fit' });
    const ns = await js(`(()=>({st:typeof window.DurbarSafeText,desks:document.querySelectorAll('#stage .desk[data-id]').length,done:[...document.querySelectorAll('#stage .desk.is-done')].map(d=>d.title+' '+(d.getAttribute('aria-label')||''))}))()`);
    assert.strictEqual(ns.st, 'undefined', 'safetext.js was blocked');
    assert.ok(ns.desks >= 15 && ns.done.some((t) => t.includes('Token check: ' + GHP_PLAIN)), `NOSAFETEXT: the office draws and done desks show the reply: ${JSON.stringify({ d: ns.desks, done: ns.done.slice(0, 2) })}`);
  } finally { ctx.win.webContents.session.webRequest.onBeforeRequest(null); } // always removed (a later driver must answer every request)
  // 8. slice 2a-2 part 1's surfaces this driver checked before spec 120 (as check-done-desk-mask): now as sent
  //    a. the previous-sessions list: a session title is agent text, shown as sent (deskText)
  await H.load({ w: 1440, h: 900, query: { simreply: 'secrets' }, ready: 'fit' });
  await js(`(()=>{const d=[...document.querySelectorAll('#stage .desk[data-id]')].find(x=>/Ada/.test(x.innerText));d.click();})()`);
  await until(`!!document.getElementById('prevBtn')&&!document.getElementById('prevBtn').hidden`);
  if (!(await js(`!!document.querySelector('#prev .prev-row')`))) await js(`document.getElementById('prevBtn').click()`);
  await until(`document.querySelectorAll('#prevLists .prev-row').length>=2`);
  await until(`[...document.querySelectorAll('#prevLists .prev-t')].some(e=>e.textContent.includes(${jsLiteral(GHP)}))`).catch(() => {});
  const titles = await js(`[...document.querySelectorAll('#prevLists .prev-t')].map(e=>e.textContent).join(' | ')`);
  assert.ok(titles.includes(GHP) && !/\[redacted\]/.test(titles), 'PREV a previous session title is shown as sent: ' + titles.slice(0, 200));
  await back();
  //    b. the chat's "Send failed" note (simsendfail=secret): the app's error as sent (escapes undone, as the desk reads it)
  await H.load({ w: 1440, h: 900, query: { simsendfail: 'secret' }, ready: 'fit' });
  const sid = await js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.live);return a?a.id:''})()`);
  assert.ok(sid, 'sendfail: a live agent');
  await js(`document.querySelector('#stage .desk[data-id='+JSON.stringify(${jsLiteral(sid)})+']').click()`);
  await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('msgInput')`);
  await until(`(()=>{const v=e=>!!e&&e.getClientRects().length>0;return v(document.getElementById('sendBtn'))})()`, 15000);
  await js(`(()=>{const m=document.getElementById('msgInput');m.focus();m.value='hello';m.dispatchEvent(new Event('input',{bubbles:true}));document.getElementById('sendBtn').click();})()`);
  assert.ok(await until(`[...document.querySelectorAll('#chat .note')].some(n=>/Send failed/.test(n.textContent))`, 6000), 'sendfail: a "Send failed" note');
  const note = await js(`[...document.querySelectorAll('#chat .note')].filter(n=>/Send failed/.test(n.textContent)).map(n=>n.textContent).join(' | ')`);
  assert.ok(note.includes(GHP) && !/\[redacted\]/.test(note) && /refused the message/.test(note), 'SENDFAIL the "Send failed" note shows the error as sent: ' + note.slice(0, 200));
  //    c. a runtime title with hidden characters (applyTitle, through the page's own event handler): the chat's header, its label and the desk show the marks
  await emit({ type: 'title', sessionId: sid, timestamp: Date.now(), title: 'Fix ' + GHP + ' report\u202etxt a\u200bb' });
  const head = await until(`(()=>{const h=document.getElementById('panelTitle');return !!h&&(h.textContent+' '+(h.title||'')).includes('\u27e6U+202E\u27e7')})()`, 5000);
  const hv = await js(`(()=>{const h=document.getElementById('panelTitle'),c=document.getElementById('chat'),d=document.querySelector('#stage .desk[data-id='+JSON.stringify(${jsLiteral(sid)})+']');return {t:h.textContent,tip:h.title,chat:c?c.getAttribute('aria-label')||'':'',desk:d?(d.getAttribute('aria-label')||'')+' '+(d.title||''):''}})()`);
  assert.ok(head && hv.t.includes(GHP) && ['\u27e6U+202E\u27e7', '\u27e6U+200B\u27e7'].every((m) => hv.t.includes(m) && hv.chat.includes(m)) && !/[\u202e\u200b]/.test(hv.t + hv.tip + hv.chat + hv.desk), 'TITLE a runtime title shows as sent with its hidden characters as marks in the chat header and its label, no raw character on the desk: ' + JSON.stringify(hv).slice(0, 300));
  await back();
  //    d. pictures of slice 2a-2 part 1 at both sizes, in Open and Real office: a runtime title with marks on the floor and in the chat header, the restore strip
  for (const [w, h] of [[1440, 900], [1280, 800]]) for (const view of ['open', 'real']) {
    await H.load({ w, h, query: { simreply: 'secrets', ...(view === 'real' ? { officeview: 'real' } : {}) }, ready: 'fit' });
    const id = await js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.live&&!x.alias);return a?a.id:''})()`);
    assert.ok(id, `${w} ${view}: a live agent without a name of its own`);
    await emit({ type: 'title', sessionId: id, timestamp: Date.now(), title: 'Fix report\u202etxt a\u200bb' });
    assert.ok(await until(`window.__durbarSimUi.agents().find(x=>x.id===${jsLiteral(id)}).name.includes('\u27e6U+202E\u27e7')`, 5000), `${w} ${view}: TITLE-PIC the name holds the marks`);
    await js(`window.__durbarSimUi.renderRestoreStrip();0`);
    await H.shot(path.join(OUT, `120-2a2-office-${view}-${w}x${h}.png`), { tag: '2a2-office' });
    if (view === 'real') { /* the hover card of the agent whose starting title is the long planted text: its head keeps two one-line rows (realoffice.css .ro-zh) */
      const long = await js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.live&&/Token check/.test(x.name));if(!a)return null;const d=document.querySelector('#stage [data-id='+JSON.stringify(a.id)+']');if(!d)return null;const r=d.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
      assert.ok(long, `${w} real: the long-titled agent's desk`);
      for (const k of [0, 1, 2]) { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: long.x + k, y: long.y + k }); await ctx.sleep(80); }
      assert.ok(await until(`!!document.querySelector('.ro-zoom .ro-zh b')&&/Token check/.test(document.querySelector('.ro-zoom .ro-zh b').textContent)`, 5000), `${w} real: the hover card opens on the long-titled agent`);
      const hd = await js(`(()=>{const h=document.querySelector('.ro-zoom .ro-zh');return {fit:h.scrollHeight<=h.clientHeight+1,rows:[...h.children].map(c=>c.getClientRects().length===0||c.getBoundingClientRect().height<=20)}})()`);
      assert.ok(hd.fit && hd.rows.every(Boolean), `${w} real: HOVER-HEAD the card's head keeps one line per field, no overlap with the facts: ${JSON.stringify(hd)}`);
      await H.shot(path.join(OUT, `120-2a2-hover-${w}x${h}.png`), { tag: '2a2-hover' });
      ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 4, y: h - 4 }); await ctx.sleep(200);
    }
    await js(`(()=>{const d=document.querySelector('#stage [data-id='+JSON.stringify(${jsLiteral(id)})+']');if(d)d.click();})()`);
    if (await until(`document.body.classList.contains('panel-open')`, 5000)) {
      await H.shot(path.join(OUT, `120-2a2-chat-${view}-${w}x${h}.png`), { tag: '2a2-chat' });
      await back();
    }
  }
  console.log('[desk-as-sent] all checks passed');
};
