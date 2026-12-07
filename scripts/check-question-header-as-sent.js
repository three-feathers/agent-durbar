/*
 * Check for spec 012 (2026-11-22 delta, issue #1937, T428) and spec 120 stage 2 slice 2a-2 part 2 (FR-441): the question card's header tag and the
 * automatic-answer question (Autopilot) show the agent's text as sent, each hidden or direction character as its visible mark (⟦U+202E⟧), markup as text.
 * Simulator only (no AI credits). An invented token, built from pieces (never written whole in this file), a direction override, a zero-width space and
 * markup are put in a question's header and in an automatic-answer question's text by events emitted through the simulator's bridge; both texts show the
 * token whole and the marks, no raw hidden character is on the chat and no element is made from the markup. At 1440x900 and 1280x800, in the Flat office
 * and the Real office. (Was check-question-header-mask.js, which checked the masks part 2 removed.) Mutants (a patched copy of dist, each dies at its label):
 *   HDR_MUTANT=header   the tag shows the raw header (`h.textContent=deskText(String(q.header))` -> `h.textContent=String(q.header)`)   => "the header tag"
 *   HDR_MUTANT=auto     the paragraph shows the raw text (`p.textContent=deskText(String(q&&q.question||''))` -> `p.textContent=String(q&&q.question||'')`)   => "the automatic-answer question"
 *   HDR_MUTANT=html     the tag is built as HTML (`h.textContent=deskText(String(q.header))` -> `h.innerHTML=deskText(String(q.header))`)   => "no element"
 * Pictures: `120-question-marks-<world>-<w>x<h>.png` in OUT (default: the temp folder) show the card with its marks.
 * A mutant whose line is not found fails loudly ("finds its line in app.js once"). A miss prints DRIVER FAILED (Electron still exits 0), so the npm
 * script exits non-zero unless "all checks passed" is printed.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');
const MUTANT = process.env.HDR_MUTANT || '';
const OUT = process.env.OUT || os.tmpdir();
const WORLDS = (process.env.HDRM_WORLDS || 'flat,real').split(',');
const PATCH = {
  header: ['h.textContent=deskText(String(q.header))', 'h.textContent=String(q.header)'],
  auto: ["p.textContent=deskText(String(q&&q.question||''))", "p.textContent=String(q&&q.question||'')"],
  html: ['h.textContent=deskText(String(q.header))', 'h.innerHTML=deskText(String(q.header))'],
};
const TOKEN = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4'; // invented, built from pieces
const HID = '\u202e' + 'x' + '\u200b'; // a direction override and a zero-width space: each must show as its mark
const MK = '<img src=x class=evil onerror="window.__pwn=1"><b class=evil>b</b>';
module.exports = async (ctx) => {
  let INDEX;
  if (MUTANT) {
    assert.ok(PATCH[MUTANT], `HDR_MUTANT is header, auto or html, not ${MUTANT}`);
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-hdrm-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true }); // the page reads ../shared too
    const f = path.join(copy, 'renderer', 'app.js'); const src = fs.readFileSync(f, 'utf8'); const [from, to] = PATCH[MUTANT];
    assert.strictEqual(src.split(from).length - 1, 1, `the ${MUTANT} mutant finds its line in app.js once`);
    fs.writeFileSync(f, src.replace(from, () => to));
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  const H = helpers(ctx);
  const { settle, js } = H;
  for (const world of WORLDS) for (const [w, h] of [[1440, 900], [1280, 800]]) {
    const tag = `${world} ${w}x${h}`;
    const query = { sim: '15', simquestion: '1', ...(world === 'flat' ? {} : { officeview: 'real' }) };
    await H.load({ w, h, query, ready: 'fit', ...(INDEX ? { index: INDEX } : {}) });
    let id;
    if (world === 'flat') { const o = await H.openSimAgent(`a=>!a.parent&&a.question`, '#chat .note.question .q-opt'); assert.ok(o.ok, `${tag}: an agent has the question in its chat`); id = o.id; }
    else {
      id = await js(`(()=>{const a=window.__durbarSimUi.agents().find(a=>!a.parent&&a.question);return a&&a.id})()`);
      assert.ok(id, `${tag}: an agent asks a question`);
      await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(id)})`);
      assert.ok(await H.until(`document.body.classList.contains('panel-open')&&!!document.querySelector('#chat .note.question .q-opt')`, 15000), `${tag}: the chat shows the question`);
    }
    await settle();
    // a question whose HEADER holds the token, hidden characters and markup, and an automatic answer whose question text holds them (spec 099 FR-030)
    await js(`(()=>{const e=window.__durbarSimEmit,id=${jsLiteral(id)},t=${jsLiteral(TOKEN)},h=${jsLiteral(HID)},m=${jsLiteral(MK)};
      e({type:'question',sessionId:id,timestamp:Date.now(),phase:'asked',requestId:'hdrm-1',questions:[{question:'Which branch should I use?',header:'hdr '+t+' \\\\_x '+h+m,multiSelect:false,options:[{label:'main'},{label:'dev'}]}]});
      e({type:'question',sessionId:id,timestamp:Date.now(),phase:'asked',requestId:'hdrm-2',autoAnswered:true,questions:[{question:'Auto question '+t+' '+h+m+' tail',multiSelect:false,options:[{label:'a'}]}]});return 1})()`);
    assert.ok(await H.until(`[...document.querySelectorAll('#chat .note.question .q-text .tag')].some(t=>t.textContent.indexOf('hdr')===0)&&!!document.querySelector('#chat .note.ap-question')`, 10000), `${tag}: both events are in the chat`);
    const r = await js(`(()=>{const chat=document.getElementById('chat');const all=[chat.textContent,...[...chat.querySelectorAll('[title],[aria-label],[placeholder]')].map(e=>(e.title||'')+(e.getAttribute('aria-label')||'')+(e.getAttribute('placeholder')||''))].join('\\n');
      const tags=[...chat.querySelectorAll('.note.question .q-text .tag')].filter(t=>t.textContent.indexOf('hdr')===0);
      const auto=[...chat.querySelectorAll('.note.ap-question .q-text')].filter(p=>p.textContent.indexOf('Auto question')===0);
      const tg=tags[0],tc=tg?getComputedStyle(tg):null;
      return {tags:tags.map(t=>t.textContent),auto:auto.map(p=>p.textContent),raw:/[\\u202e\\u200b]/.test(all),evil:!!chat.querySelector('.evil, img')||window.__pwn!==undefined,px:tc?parseFloat(tc.fontSize):0}})()`);
    const want = (s) => s.replace('\u202e', '\u27e6U+202E\u27e7').replace('\u200b', '\u27e6U+200B\u27e7');
    assert.ok(r.tags.length === 1 && r.tags[0] === want('hdr ' + TOKEN + ' _x ' + HID + MK), `${tag}: the header tag shows the header as sent (deskText: a Markdown escape undone), the token whole and the hidden characters as their marks: ${JSON.stringify(r.tags)}`);
    assert.ok(r.auto.length === 1 && r.auto[0] === want('Auto question ' + TOKEN + ' ' + HID + MK + ' tail'), `${tag}: the automatic-answer question shows the text as sent, with the marks: ${JSON.stringify(r.auto)}`);
    assert.ok(!r.raw, `${tag}: no raw direction override or zero-width space in any text, title or label of the chat`);
    assert.ok(!r.evil, `${tag}: no element is made from the agent's markup, nothing ran`);
    assert.ok(r.px >= 10.5, `${tag}: the header tag is legible (${r.px}px)`);
    // a picture of the card WITH its marks (review of #2369): the question card whose header holds the direction override and the zero-width space
    if (!MUTANT) { await js(`(()=>{const t=[...document.querySelectorAll('#chat .note.question .q-text .tag')].find(t=>t.textContent.indexOf('hdr')===0);t.closest('.note').scrollIntoView({block:'center'});return 1})()`); await settle();
      await H.shot(path.join(OUT, `120-question-marks-${world}-${w}x${h}.png`), { prep: 'mouse' }); }
  }
  console.log('[hdr-as-sent] all checks passed');
};
