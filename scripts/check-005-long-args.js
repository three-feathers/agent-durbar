/*
 * Spec 005 FR-438 (issue #2060 item 3, part A; T540): a tool chip says how many characters of its masked argument its line leaves out, and an
 * argument over main's limit (100,000 characters: main sends it empty) is named by its length instead of a blank chip. Simulator only (no
 * AI credits, no agent app; the simulator applies main's rule to the events it emits). Needs the window's focus (the keyboard steps).
 *
 *   npm run check:ui -- --only check-005-long-args
 *
 * At 1440x900 and 1280x800, 15 agents (frozen clock), the first live agent's chat open, tool calls sent through `__durbarSimEmit`:
 *   - a signed-token-shaped value (invented, built from pieces) that straddles the line's 400th character: spec 120 stage 2 (FR-441), the line holds the
 *     argument's first 400 characters as sent (AS-SENT); the line says "N more characters" (NOTE) with N the characters of the one-line text past 400
 *     (N-COUNT); Enter on the focused chip opens it in place, aria-expanded true, the focus stays on the chip and the open command box shows the rest
 *     (CLICK-REVEALS), as sent (REST-AS-SENT); Space closes it again;
 *   - harmless commands of 300, 399, 400, 401, 402, 1,000, 12,288, 20,000, 30,000, 99,999, 100,000, 100,001 and 150,000 characters (words, and one long
 *     word): no note up to 400; "N more characters" from 401 to 20,000 (N = length - 400, "1 more character" at 401) and the open box holds
 *     the whole argument; from 20,001 to 100,000 the box holds 20,000 and the note counts the rest; over 100,000 the line shows none of it, says "Arguments too long to show (N characters)", the tooltip says the same,
 *     there is no open command, and the chip's HTML holds no piece of it (LONG); an update that brings an over-limit argument replaces the
 *     start's label by the note (LONG-UPDATE);
 *   - several maximum-size arguments (five of 100,000 characters) paint without freezing the window (RESPONSIVE; the times are printed);
 *   - layout: the note's text is at least 10.5px, inside its chip, clear of the status word, kept whole, and the status word whole too; a chip with a note is as high as one
 *     without; the chat does not scroll sideways.
 *   - review of PR 2119: bad argsLong values (NaN, infinities, fractions, strings, objects, at or under 100,000, past MAX_SAFE_INTEGER) sent to
 *     the chip's own chipArgs and makeChip give no note (LONG-VALID); a text past 20,000 fills the box and counts the rest (CUT-OUT-SHOWN).
 * Screenshots (OUT or the temp folder): 005-long-args-<w>x<h>.png (closed chips) and 005-long-args-open-<w>x<h>.png (the straddling chip open).
 */
const assert = require('assert');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const OUT = process.env.OUT || require('os').tmpdir();

process.exitCode = 1;
const SIZES = [[1440, 900], [1280, 800]];
const j = (...p) => p.join('');
/* invented, a signed-token shape the masks hide only whole: a head of it alone is not hidden, so a cut before the mask would show it */
const TOK = j('eyJhbGci', 'OiJIUzI1NiJ9', '.', 'eyJzdWIiOiIx', 'MjM0NTY3ODkwIn0', '.', 'Qx7Mw2Rt9Lp4', 'Vz8Nc3HkZr4Kq8Wm2');
const words = (n) => { let s = 'echo'; while (s.length < n) s += ' word' + (s.length % 97); return s.slice(0, n); };
const blob = (n) => 'echo ' + 'a'.repeat(n - 5);
const fmt = (n) => n.toLocaleString('en-US');
const moreText = (n) => `${fmt(n)} more character${n === 1 ? '' : 's'}`;
const longText = (n) => `Arguments too long to show (${fmt(n)} characters)`;

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js, until } = H;
  const emit = (e) => js(`window.__durbarSimEmit(Object.assign(${jsLiteral(e)},{timestamp:Date.now()}))`);
  let ID = '';
  /* one chip as the page shows it: the line, the note, the tooltip, the open command, its state, the HTML */
  const read = (callId) => js(`(()=>{const c=window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(callId)});if(!c)return null;
    const q=s=>c.querySelector(s),pre=q('pre.cmd'),note=q('.argmore');
    return {code:(q('code')||{}).textContent||'',note:note?note.textContent:'',noteShown:!!note&&note.getBoundingClientRect().width>0,title:c.title,
      pre:pre?pre.textContent:null,preShown:!!pre&&pre.getBoundingClientRect().height>0,exp:c.getAttribute('aria-expanded'),focused:document.activeElement===c,html:c.outerHTML.toLowerCase()};})()`);
  const start = async (callId, args) => {
    await emit({ type: 'toolCall', sessionId: ID, callId, tool: 'bash', phase: 'start', args });
    assert.ok(await until(`!!window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(callId)})`, 5000), `chip ${callId} is in the chat`);
    return read(callId);
  };

  for (const [w, h] of SIZES) {
    const tag = `${w}x${h}`;
    await H.load({ w, h, ready: 'fit', focus: true });
    await H.needFocus(tag);
    ID = await js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.live);return a?a.id:''})()`);
    assert.ok(ID, `${tag}: a live agent`);
    await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(ID)})`);
    assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('chat')`, 10000), `${tag}: the chat is open`);

    // ---- a token across the line's 400th character
    {
      const raw = j('echo ', 'ab '.repeat(129), TOK, ' done ', 'cd '.repeat(100)); // TOK starts at 392
      assert.strictEqual(raw.indexOf(TOK), 392, 'the token straddles the 400 cut');
      const cid = `${tag}-straddle`;
      const v = await start(cid, { command: raw });
      assert.strictEqual(v.code, raw.slice(0, 400), `AS-SENT ${tag}: the line holds the argument's first 400 characters as sent (spec 120 stage 2: no window mask): ${v.code.slice(380)}`);
      assert.ok(/more characters?$/.test(v.note) && v.noteShown, `NOTE ${tag}: the line says how many more characters there are: ${JSON.stringify(v.note)}`);
      assert.ok(v.title.includes(` \u2026 (${v.note})`), `NOTE ${tag}: the tooltip says the note after the line: ${v.title.slice(-60)}`);
      await js(`window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cid)}).focus()`);
      await H.key('Return');
      await until(`window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cid)}).getAttribute('aria-expanded')==='true'`, 2000);
      const o = await read(cid);
      assert.ok(o.exp === 'true' && o.focused && o.preShown && o.pre.length > o.code.length, `CLICK-REVEALS ${tag}: Enter opens the chip in place, the focus stays on it and the rest is shown: ${JSON.stringify({ exp: o.exp, focused: o.focused, shown: o.preShown })}`);
      assert.strictEqual(o.pre, raw, `REST-AS-SENT ${tag}: the rest the click shows is the argument as sent`);
      assert.strictEqual(v.note, moreText(raw.length - 400), `N-COUNT ${tag}: N is the one-line text past the line's 400`);
      assert.ok(!o.noteShown, `${tag}: the note is hidden while the rest is on screen`);
      await js(`window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cid)}).scrollIntoView({block:'nearest'})`);
      await H.shot(path.join(OUT, `005-long-args-open-${tag}.png`), { prep: 'mouse', tag: 'long-args' });
      await H.key('Space');
      await until(`window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cid)}).getAttribute('aria-expanded')==='false'`, 2000);
      const c = await read(cid);
      assert.ok(c.exp === 'false' && c.focused && !c.preShown && c.noteShown, `${tag}: Space closes it, the focus stays, the note is back`);
    }

    // ---- the lengths around 400, 20,000 and 100,000
    for (const n of [300, 399, 400, 401, 402, 1000, 12288, 20000, 30000, 99999, 100000, 100001, 150000]) {
      for (const [kind, make] of [['words', words], ['blob', blob]]) {
        const raw = make(n);
        const v = await start(`${tag}-${kind}-${n}`, { command: raw });
        const what = `${tag} ${kind} ${n}`;
        if (n <= 400) {
          assert.ok(v.note === '' && v.code === raw && v.pre === raw, `NOTE ${what}: no note, the line shows it all: ${JSON.stringify(v.note)}`);
        } else if (n > 20000 && n <= 100000) {
          assert.strictEqual(v.code, raw.slice(0, 400), `${what}: the line holds the first 400 characters`);
          assert.strictEqual(v.note, `${fmt(19600)} more characters (${fmt(n - 20000)} not shown)`, `N-COUNT ${what}: the note counts the box and what it leaves out`);
          assert.ok(v.pre === raw.slice(0, 20000), `${what}: the open command holds the first 20,000`);
        } else if (n <= 20000) {
          assert.strictEqual(v.code, raw.slice(0, 400), `${what}: the line holds the first 400 characters`);
          assert.strictEqual(v.note, moreText(n - 400), `N-COUNT ${what}: the line says how many more characters there are`);
          assert.strictEqual(v.pre, raw, `${what}: the open command holds the whole argument`);
        } else {
          assert.ok(v.code === '' && v.pre === null && !v.html.includes(raw.slice(0, 40).toLowerCase()) && !v.html.includes('aaaaaaaaaaaaaaaaaaaa') && !v.html.includes('word10 word17'), `LONG ${what}: none of an over-limit argument is shown`);
          assert.strictEqual(v.note, longText(n), `LONG ${what}: the line names its length`);
          assert.ok(v.title.includes(`: ${longText(n)}`), `LONG ${what}: the tooltip names its length: ${v.title}`);
        }
      }
    }
    {
      const cid = `${tag}-upd`;
      const v0 = await start(cid, { command: 'echo start' });
      assert.strictEqual(v0.code, 'echo start');
      await emit({ type: 'toolCall', sessionId: ID, callId: cid, tool: 'bash', phase: 'update', args: { command: words(100001) } });
      assert.ok(await until(`(window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cid)}).querySelector('.argmore')||{}).textContent===${jsLiteral(longText(100001))}`, 3000), `LONG-UPDATE ${tag}: an update with an over-limit argument names its length`);
      const v = await read(cid);
      assert.ok(v.code === '' && v.pre === null, `LONG-UPDATE ${tag}: the start's label is gone`);
    }

    // ---- review of PR 2119, finding 1: the window trusts argsLong only as a finite integer over main's limit (LONG-VALID); the simulator's own
    // event path strips the field, so the values go straight to the chip's own chipArgs and makeChip through the simulator-only hook
    {
      const r = await js(`(()=>{const f=window.__durbarSimUi.chipNoteOf;const bad=[NaN,Infinity,-Infinity,-1,0,1.5,100000.5,'200000',null,undefined,1e21,1e300,300,100000,Number.MAX_SAFE_INTEGER+1,2**53,{valueOf(){return 200000;}},[200000],true];
        return {bad:bad.map((v,i)=>{const o=f({tool:'bash',args:{command:''},argsLong:v});return {i,long:String(o.long),note:String(o.note),title:String(o.title)};}),good:f({tool:'bash',args:{command:''},argsLong:100001})};})()`);
      for (const b of r.bad) assert.ok(b.long === '0' && b.note === '' && !/characters\)/.test(b.title), `LONG-VALID ${tag}: bad argsLong value #${b.i} is ignored (no note): ${JSON.stringify(b)}`);
      assert.strictEqual(r.good.note, longText(100001), `${tag}: a valid argsLong (100,001) still names its length`);
    }
    // round 2 of the review: a text past OUT_SHOWN (20,000): the box is full and M is the part past it (CUT-OUT-SHOWN); spec 120 stage 2: counted on the text as sent
    {
      const raw = words(25000);
      const o = await js(`window.__durbarSimUi.chipNoteOf(${jsLiteral({ tool: 'bash', args: { command: raw } })})`);
      assert.strictEqual(o.note, `${fmt(19600)} more characters (${fmt(raw.length - 20000)} not shown)`, `CUT-OUT-SHOWN ${tag}: the box is full and M is the length past 20,000`);
      assert.strictEqual(o.full, 20000, `${tag}: the box holds 20,000`);
    }

    // ---- several maximum-size arguments: the window paints them without freezing (times in ms, a generous bound)
    {
      const times = [];
      for (let i = 0; i < 5; i++) {
        const raw = words(100000);
        times.push(await js(`new Promise(res=>{const t0=performance.now();window.__durbarSimEmit({type:'toolCall',sessionId:${jsLiteral(ID)},callId:${jsLiteral(`${tag}-max-${i}`)},tool:'bash',phase:'start',args:{command:${jsLiteral(raw)}},timestamp:Date.now()});requestAnimationFrame(()=>requestAnimationFrame(()=>res(Math.round(performance.now()-t0))));})`));
        assert.ok(await until(`!!window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(`${tag}-max-${i}`)})`, 5000), `chip max-${i} is in the chat`);
      }
      console.log(`RESPONSIVE ${tag}: 100,000-character argument, ms from emit to the second frame: ${times.join(', ')}`);
      assert.ok(Math.max(...times) < 3000, `RESPONSIVE ${tag}: ${times.join(', ')} ms`);
    }

    // ---- layout: three fresh chips (short, more, too long) are the newest, so they are shown
    await start(`${tag}-L-short`, { command: 'npm test' });
    await start(`${tag}-L-more`, { command: words(2400) });
    await start(`${tag}-L-long`, { command: words(100001) });
    const lay = await js(`(()=>{const ids=${jsLiteral([`${tag}-L-short`, `${tag}-L-more`, `${tag}-L-long`])}.map(i=>window.__durbarSimUi.chipEl(${jsLiteral(ID)},i));
      const r=e=>e.getBoundingClientRect();const out=ids.map(c=>{const n=c.querySelector('.argmore'),res=c.querySelector('.res'),cr=r(c);
        const nr=n&&r(n),rr=res&&r(res);return {h:Math.round(cr.height),note:!!n,fs:n?parseFloat(getComputedStyle(n).fontSize):0,
        inside:!n||(nr.left>=cr.left-0.5&&nr.right<=cr.right+0.5&&nr.top>=cr.top-0.5&&nr.bottom<=cr.bottom+0.5),
        clear:!n||!rr||nr.right<=rr.left+0.5,whole:!n||n.scrollWidth<=n.clientWidth+1,resWhole:!rr||rr.width<=0||res.scrollWidth<=res.clientWidth+1,shown:!c.hidden&&cr.height>0};});
      const ch=document.getElementById('chat');return {chips:out,sideways:ch.scrollWidth>ch.clientWidth+1};})()`);
    lay.chips.forEach((c, i) => {
      assert.ok(c.shown, `${tag}: layout chip ${i} is shown`);
      if (c.note) assert.ok(c.fs >= 10.5 && c.inside && c.clear && c.whole && c.resWhole, `${tag}: chip ${i}'s note is at least 10.5px, inside its chip, clear of the status word, both whole: ${JSON.stringify(c)}`);
      assert.strictEqual(c.h, lay.chips[0].h, `${tag}: chip ${i} is as high as a chip without a note`);
    });
    assert.ok(lay.chips[1].note && lay.chips[2].note, `${tag}: the two long chips have notes`);
    assert.ok(!lay.sideways, `${tag}: the chat does not scroll sideways`);
    await js(`document.activeElement&&document.activeElement.blur()`);
    await H.shot(path.join(OUT, `005-long-args-${tag}.png`), { prep: 'mouse', tag: 'long-args' });
  }
  console.log('check-005-long-args: all checks passed');
  process.exitCode = 0;
};
