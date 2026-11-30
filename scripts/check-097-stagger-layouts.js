/*
 * Spec 097 (issue #2242, T663): the lobby's name chips are placed without a forced layout for each chip. Simulator only (DURBAR_SIM=40 DURBAR_SIM_FREEZE=1), no AI credits.
 *
 *   npm run check:ui -- --only check-097-stagger-layouts      (builds first)
 *
 * At 40 agents, 1440x900 and 1280x800, in Real office, every main agent starts a web_fetch at the same moment (a crowd of about 37 visitor chips at the Web place);
 * the page's layouts are counted by the DevTools Performance domain (`LayoutCount`, a count: no timing is asserted, spec 021 FR-048b) over the next 3 s.
 * It fails (exit 1) when the crowd costs more than LAYOUT_MAX layouts at either size: before the fix `stagger` wrote a chip, then read its box, once per chip (and after
 * each shorter form of a name): 223 and 242 layouts measured on macOS; after it 67 and 77. LAYOUT_MAX is 130, about midway on a log scale, so another machine's extra
 * layouts (a font arriving, a resize) do not fail it and a read after every write does.
 * Mutant (a patched copy of dist): STAGGER_MUTANT=perchip restores the old per-chip read after the write (dies at "the crowd's layouts").
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { helpers, waits } = require('./driver-helpers');
const LAYOUT_MAX = 130;
const MUTANT = process.env.STAGGER_MUTANT || '';
module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const { settle } = waits(ctx);
  let INDEX;
  if (MUTANT) {
    assert.strictEqual(MUTANT, 'perchip', `STAGGER_MUTANT is perchip, not ${MUTANT}`);
    const copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-stagger-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true });
    const f = path.join(copy, 'renderer', 'realoffice.js'); const src = fs.readFileSync(f, 'utf8');
    const from = 'const size0 = new Map(chips.map((c) => { const r = c.getBoundingClientRect(); return [c, { w: r.width, h: r.height || 17 }]; }));';
    assert.strictEqual(src.split(from).length - 1, 1, 'the perchip mutant finds its line in realoffice.js once');
    /* the size read moves into the per-chip loop, after that chip's own writes of the loop's end: a layout for each chip again */
    const to = 'const size0 = { get(c) { const r = c.getBoundingClientRect(); c.style.top = c.style.top; c.style.left = c.style.left; return { w: r.width, h: r.height || 17 }; } };';
    fs.writeFileSync(f, src.replace(from, () => to));
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  const dbg = ctx.win.webContents.debugger; if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Performance.enable');
  const layouts = async () => { const { metrics } = await dbg.sendCommand('Performance.getMetrics'); const m = metrics.find((x) => x.name === 'LayoutCount'); assert.ok(m && Number.isFinite(m.value), 'the Performance domain gives LayoutCount'); return m.value; };
  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    await H.load({ w, h, query: { sim: '40', officeview: 'real', simfreeze: '1' }, ready: `!!document.querySelector('#stage .ro .ro-plate')`, readyMs: 30000, settle: false, ...(INDEX ? { index: INDEX } : {}) });
    await settle(2500);
    const before = await layouts();
    const n = await js(`(()=>{const U=window.__durbarSimUi,e=window.__durbarSimEmit,A=U.agents().filter(x=>!x.parent);A.forEach((x,i)=>{e({type:'status',sessionId:x.id,timestamp:Date.now(),status:'working'});e({type:'toolCall',sessionId:x.id,timestamp:Date.now(),callId:'c'+i,tool:'web_fetch',phase:'start',args:{url:'https://example.test/'}});});return A.length;})()`);
    assert.ok(n >= 30, `${w}x${h}: 40 agents are in the office (${n})`);
    await new Promise((r) => setTimeout(r, 3000));
    const chips = await js(`document.querySelectorAll('#stage .ro-chip').length`);
    assert.ok(chips >= 20, `${w}x${h}: the crowd draws name chips (${chips}), so the count measures their placement`);
    const used = (await layouts()) - before;
    console.log(`[097-stagger-layouts] ${w}x${h}: ${used} layouts for ${chips} chips (max ${LAYOUT_MAX})`);
    assert.ok(used <= LAYOUT_MAX, `${w}x${h}: the crowd's layouts: ${used} for ${chips} chips is over ${LAYOUT_MAX} (the lobby's name chips are measured once, not after each write; issue #2242)`);
  }
  console.log('[097-stagger-layouts] all checks passed');
};
