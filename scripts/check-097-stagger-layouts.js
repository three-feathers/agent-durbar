/*
 * Spec 097 (issue #2242, T663): the lobby's name chips are placed without a forced layout for each chip. Simulator only (DURBAR_SIM=40 DURBAR_SIM_FREEZE=1), no AI credits.
 *
 *   npm run check:ui -- --only check-097-stagger-layouts      (builds first)
 *
 * At 40 agents, 1440x900 and 1280x800, in Real office, every main agent starts a web_fetch at the same moment (a crowd of about 37 visitor chips at the Web place);
 * the page's layouts are counted by the DevTools Performance domain (`LayoutCount`, a count: no timing is asserted, spec 021 FR-048b) over the next 3 s.
 * It fails (exit 1) when the crowd costs more than LAYOUT_MAX layouts at either size: before the fix `stagger` wrote a chip, then read its box, once per chip (and after
 * each shorter form of a name): 223 and 242 layouts measured on macOS; after it 67 and 77 (macOS) and 73 to 81 (Linux, Noto and DejaVu, 3 runs each). The perchip mutant gives 151 (macOS) and 139, 140 (Linux). the best of up to 3 pages counts (a loaded machine drew a clean crowd at 108 and a mutant at 195 once). LAYOUT_MAX is 105, about midway on a log scale
 * between the largest clean count (81) and the smallest mutant count (139), 24 and 34 away, so another machine's extra layouts (a font arriving, a resize) do not fail it and a read after every write does.
 * Then, at 1440x900, a mixed lobby (issue #2242, review of #2243): half the agents wait (their chips are `.ro-chip.wait`, font-weight 600, the others 400) and every name is long, growing (up to 90 letters, a fresh page each) until a
 * waiting chip is shortened (a bound; the check fails loudly if none ever is), so it holds in any font; every chip's measured width (`c._w`, what the placement used) must be within 1 px of its drawn width, so a shorter form measured in another chip's font fails.
 * Mutants (a patched copy of dist, each loud when its line is not found once; one line each, so no CRLF case):
 *   STAGGER_MUTANT=perchip   the old per-chip read after the write                                -> "the crowd's layouts"
 *   STAGGER_MUTANT=firstfont every chip is measured in the first chip's font (the review's case)   -> "a chip's measured width is its drawn width"
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { helpers, waits, jsLiteral } = require('./driver-helpers');
const LAYOUT_MAX = 105;
const MUTANT = process.env.STAGGER_MUTANT || '';
module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const { settle } = waits(ctx);
  let INDEX;
  const PATCH = {
    perchip: ['const size0 = new Map(chips.map((c) => { const r = c.getBoundingClientRect(); return [c, { w: r.width, h: r.height || 17 }]; }));',
      /* the size read moves into the per-chip loop, after that chip's own writes of the loop's end: a layout for each chip again */
      'const size0 = { get(c) { const r = c.getBoundingClientRect(); c.style.top = c.style.top; c.style.left = c.style.left; return { w: r.width, h: r.height || 17 }; } };'],
    firstfont: ['measureOf.set(c, m);', 'measureOf.set(c, measureOf.size ? measureOf.get(chips[0]) : m);'],
  };
  if (MUTANT) {
    assert.ok(PATCH[MUTANT], `STAGGER_MUTANT is perchip or firstfont, not ${MUTANT}`);
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-stagger-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true });
    const f = path.join(copy, 'renderer', 'realoffice.js'); const src = fs.readFileSync(f, 'utf8'); const [from, to] = PATCH[MUTANT];
    assert.strictEqual(src.split(from).length - 1, 1, `the ${MUTANT} mutant finds its line in realoffice.js once`);
    fs.writeFileSync(f, src.replace(from, () => to));
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  const dbg = ctx.win.webContents.debugger; if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Performance.enable');
  const layouts = async () => { const { metrics } = await dbg.sendCommand('Performance.getMetrics'); const m = metrics.find((x) => x.name === 'LayoutCount'); assert.ok(m && Number.isFinite(m.value), 'the Performance domain gives LayoutCount'); return m.value; };
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    /* the crowd's layouts all come in the first second (clean 73 to 81 on Linux, 67 and 77 on macOS; the perchip mutant 131 to 140 there); a loaded machine (other jobs) sometimes draws the crowd twice (a clean 108 and a mutant 195 were seen),
       so the best of up to TRIES fresh pages counts: a read after every write is over the limit on every page, a loaded machine's one extra draw is not */
    const TRIES = 3, seen = []; let chips = 0;
    for (let t = 0; t < TRIES; t++) {
      await H.load({ w, h, query: { sim: '40', officeview: 'real', simfreeze: '1' }, ready: `!!document.querySelector('#stage .ro .ro-plate')`, readyMs: 30000, settle: false, ...(INDEX ? { index: INDEX } : {}) });
      await settle(2500);
      const before = await layouts();
      const n = await js(`(()=>{const U=window.__durbarSimUi,e=window.__durbarSimEmit,A=U.agents().filter(x=>!x.parent);A.forEach((x,i)=>{e({type:'status',sessionId:x.id,timestamp:Date.now(),status:'working'});e({type:'toolCall',sessionId:x.id,timestamp:Date.now(),callId:'c'+i,tool:'web_fetch',phase:'start',args:{url:'https://example.test/'}});});return A.length;})()`);
      assert.ok(n >= 30, `${w}x${h}: 40 agents are in the office (${n})`);
      await new Promise((r) => setTimeout(r, 3000));
      chips = await js(`document.querySelectorAll('#stage .ro-chip').length`);
      assert.ok(chips >= 20, `${w}x${h}: the crowd draws name chips (${chips}), so the count measures their placement`);
      seen.push((await layouts()) - before);
      if (seen[t] <= LAYOUT_MAX) break;
    }
    const used = Math.min(...seen);
    console.log(`[097-stagger-layouts] ${w}x${h}: ${seen.join(', ')} layouts for ${chips} chips (best counts, max ${LAYOUT_MAX})`);
    assert.ok(used <= LAYOUT_MAX, `${w}x${h}: the crowd's layouts: ${seen.join(', ')} for ${chips} chips is over ${LAYOUT_MAX} on every page (the lobby's name chips are measured once, not after each write; issue #2242)`);
  }
  {
    /* the crowd is derived from the measured widths, not tuned on one machine's fonts (macOS shortened a waiting chip at the first length, Linux's DejaVu did not): names grow (PADS) until a waiting chip
       is shortened, bounded, and the scene failing to build is a loud failure; every attempt is a fresh page */
    const [w, h] = [1440, 900];
    const PADS = [0, 8, 16, 28, 44, 64, 90]; let r = null, pad = -1;
    for (const p of PADS) {
      await H.load({ w, h, query: { sim: '40', officeview: 'real', simfreeze: '1' }, ready: `!!document.querySelector('#stage .ro .ro-plate')`, readyMs: 30000, settle: false, ...(INDEX ? { index: INDEX } : {}) });
      await settle(2500);
      await js(`(()=>{const U=window.__durbarSimUi,e=window.__durbarSimEmit,A=U.agents().filter(x=>!x.parent),PAD='abcdefghijklmnopqrstuvwxyz'.repeat(4).slice(0,${jsLiteral(p)});A.forEach((x,i)=>{x.name=(i%2?'Bartholomew':'Maximilian')+' Longname'+i+PAD;if(i%2){e({type:'status',sessionId:x.id,timestamp:Date.now(),status:'needs-permission',intent:'Waiting',permission:{requestId:'p'+i,kind:'shell',summary:'Run a command '+i,state:'pending'}});}else{e({type:'status',sessionId:x.id,timestamp:Date.now(),status:'working'});e({type:'toolCall',sessionId:x.id,timestamp:Date.now(),callId:'c'+i,tool:'web_fetch',phase:'start',args:{url:'https://example.test/'}});}});U.render&&U.render();return 1})()`);
      await new Promise((res) => setTimeout(res, 3500));
      r = await js(`(()=>{const C=[...document.querySelectorAll('#stage .ro-chip')],txt=c=>(c.querySelector('.ro-cn')||c).textContent,cut=c=>txt(c)!==(c.dataset.name||'');
        return {n:C.length,wait:C.filter(c=>c.classList.contains('wait')).length,shortWait:C.filter(c=>c.classList.contains('wait')&&cut(c)).length,dev:C.map(c=>({n:c.dataset.name||'',d:Math.abs((c._w||0)-c.getBoundingClientRect().width)})).sort((a,b)=>b.d-a.d).slice(0,3)};})()`);
      pad = p;
      console.log(`[097-stagger-layouts] mixed ${w}x${h} (names padded by ${p}): ${JSON.stringify(r)}`);
      if (r.shortWait >= 1) break;
    }
    assert.ok(r.wait >= 5 && r.n - r.wait >= 5, `mixed lobby: waiting and other chips are both there (${r.wait} of ${r.n} wait)`);
    assert.ok(r.shortWait >= 1, `mixed lobby: a waiting chip is shortened, so the shorter form's measure is what is tested; the scene could not be built with names padded up to ${pad} (${JSON.stringify(r)})`);
    assert.ok(r.dev[0].d <= 1, `a chip's measured width is its drawn width: "${r.dev[0].n}" is ${r.dev[0].d.toFixed(2)} px off, over 1 px (a shorter form measured in another chip's font; issue #2242)`);
  }
  console.log('[097-stagger-layouts] all checks passed');
};
