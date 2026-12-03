/*
 * Real office mode, phase P2 (spec 097 T033): the people's motion and what stops it, in the simulator. No credits. In ui-suite.js; `node scripts/ui-suite.js --only check-097-motion`.
 * It fails (exit 1) when:
 *   - motion: a working person's two pictures do not alternate (computed opacity over time, and two pixel captures that differ); periods outside 1.15-1.5 s, or more than 2 changes a
 *     second a desk; anything but `transform` and `opacity` in an animation of the people or screens, or no stepped timing; a blur on the zoom (FR-070, FR-180, FR-181, FR-182);
 *   - under reduced motion (emulated, page loaded with it) or Settings > Motion off (the real switch; Serious mode no longer stops motion, check-serious-motion): a person moves, a second frame or a caret is there, or captures differ; the text still changes (FR-071, FR-033);
 *   - hidden: animations run or text repaints while hidden; a missed line does not show once on return (FR-074); a trouble sign's siren still breathing counts
 *     (mutant: drop `.ro.paused .ro-mood *` in realoffice.css -> "FR-074: nothing runs while hidden" with 'sirenblink', spec 097 T295);
 *   - a pose change without its cross-fade, a desk-to-lobby move without its fade at both ends, a person drawn over the desk after coming back (FR-072, FR-073);
 *   - 40 agents: a desk scrolled out of view keeps moving, or paints (FR-181, spec 097 T030 pacing).
 * MOTION_MUTANT=flip  issue #2167: the desk's picture is inverted once it has held for three reads: must fail "captures are equal", and the line `capture state at the miss: {placeBefore, placeNow, held, changed, worst, page, winFocused}` must be in the log.
 * MOTION_WORLD=retro: the same driver in the Retro arcade (spec 102 FR-309, FR-310; issue #1428): the page address forces the world, the loops are looked for in the whole room (the arcade's flash, caret and cue
 * loops are not in `.ro-art`), and the parts that are the Photo office's own (the typing rig, a runner on two pictures, the cross-fade of a pose, the desk-to-lobby fades, the count-change ease) are not run: the arcade swaps
 * a frame (FR-261), and its Terminal visitor swaps runA and runB in a stepped loop, a hard swap with no cross-fade (T350). What the arcade owes instead: no loop at the first draw and every loop after it (FR-309), each stepped with FR-260's own period (not the 1/12 s grid), a bob only on a working person, nothing but
 * `transform` and `opacity`, and the pause, the still and the scrolled-away rules as in every world.
 * Screenshots: <SHOTS_OUT>/097-real-moving-<w>x<h>.png
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-097-motion-'));
const SIZES = [[1440, 900], [1280, 800]];
const RETRO = process.env.MOTION_WORLD === 'retro';
if (process.env.MOTION_WORLD && !RETRO) throw new Error('MOTION_WORLD must be retro');
const WORLD_Q = RETRO ? { worldflags: 'retro', world: 'retro' } : {};

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const T0 = Date.now(), mark = (m) => console.log(`[097-motion] ${Math.round((Date.now() - T0) / 1000)} s: ${m}`);
  const wc = () => ctx.win.webContents;
  const must = async (expr, what, ms = 15000) => assert.ok(await H.until(expr, ms), 'timed out waiting for ' + what);
  const REAL = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  const PICS = `[...document.querySelectorAll('#stage .ro img')].every(i=>i.complete)`;
  /* a frozen simulator (nothing changes but what the driver emits); romotion=1: the people move, as outside a driver */
  /* the machine's own setting must not decide this driver: Windows CI runners have "reduce motion" on, and then everyone rightly stands still */
  const dbg0 = () => { const d = ctx.win.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d; };
  const motionOn = () => { const d = ctx.win.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] }); };
  await motionOn();
  /* FR-228: nothing of the room's loops runs during the first draw; afterwards they all do */
  {
    await H.load({ w: 1440, h: 900, query: { officeview: 'real', romotion: '1', ...WORLD_Q }, ready: REAL, settle: false });
    const LOOPS = `document.querySelector(${jsLiteral(RETRO ? '#stage .ro' : '#stage .ro .ro-art')}).getAnimations({subtree:true}).filter(a=>a.animationName).length`;
    assert.strictEqual(await js(`document.querySelector('#stage .ro')._ready===true`), false, 'FR-228: still at the first draw');
    assert.strictEqual(await js(LOOPS), 0, 'FR-228: no loop of the art during the first draw');
    await must(`(${LOOPS})>0`, 'FR-228: the loops start', 6000);
    /* FR-229: every endless loop on one grid of 1/12 s */
    const GRID = `(()=>{const S=1000/12,off=(v)=>{const m=((v%S)+S)%S;return Math.min(m,S-m);},bad=[];let n=0;for(const a of document.querySelector('#stage .ro').getAnimations({subtree:true})){if(!a.animationName)continue;const t=a.effect.getTiming();if(t.iterations!==Infinity)continue;n++;if(!t.easing.startsWith('steps')||off(t.duration)>0.01||off(a.startTime)>0.01)bad.push(a.animationName+' '+t.easing+' '+t.duration+' '+a.startTime);}return {n,bad};})()`;
    if (RETRO) {
      /* spec 102 FR-309: the arcade's loops keep FR-260's periods (not 097 FR-229's grid): each is stepped and has one of the periods the spec names */
      const PERIODS = { 'ro-arc-flash': [2200], 'ro-arc-dots': [2000], 'ro-arc-bob': [1000], 'ro-blink': [1200], 'ro-arc-run-a': [1000], 'ro-arc-run-b': [1000] };
      const SEEN = `[...document.querySelector('#stage .ro').getAnimations({subtree:true})].filter(a=>a.animationName&&a.effect.getTiming().iterations===Infinity).map(a=>({n:a.animationName,d:a.effect.getTiming().duration,e:getComputedStyle(a.effect.target,a.effect.pseudoElement).animationTimingFunction}))`;
      await must(`(${SEEN}).length>=8`, 'FR-309: loops to look at', 6000);
      const seen = await js(SEEN);
      console.log('[097-motion] arcade loops', seen.length);
      const bad = seen.filter((a) => !(PERIODS[a.n] || []).includes(a.d) || !/steps|step-/.test(a.e));
      assert.deepStrictEqual(bad, [], 'FR-309, FR-260: every loop stepped, with the period the spec names');
    } else {
    await must(`(${GRID}).n>=8`, 'FR-229: loops to look at', 6000);
    const grid = await js(GRID);
    console.log('[097-motion] grid', grid.n, 'loops');
    assert.deepStrictEqual(grid.bad, [], 'FR-229: every loop stepped, its duration and start on the grid');
    }
  }
  const loadReal = async (w, h, query = {}) => {
    await H.load({ w, h, query: { officeview: 'real', romotion: '1', ...WORLD_Q, ...query }, ready: REAL, settle: false });
    await must(`document.querySelector('#stage .ro')._ready===true`, 'the room ready to move (FR-228)', 6000);
    await must(PICS, 'the pictures');
    await must(`document.querySelectorAll('#stage .ro-stext:not(.off) .ro-sl').length>0`, 'text on the screens');
    await H.calm();
  };
  const emit = (e) => js(`void window.__durbarSimEmit(Object.assign({timestamp:Date.now()},${jsLiteral(e)}));0`);
  /* a screen's text box lies exactly over its glass: find it by the desk's glass rectangle from the layout */
  const INSTALL = `window.__scr=(id)=>{const L=window.__durbarSimUi.realLayout(),d=L.zones.flatMap(z=>z.desks).find(x=>x.id===id),ro=document.querySelector('#stage .ro').getBoundingClientRect();if(!d)return null;
      return [...document.querySelectorAll('#stage .ro-stext')].find(e=>{const b=e.getBoundingClientRect();return Math.abs(b.left-ro.left-d.glass.x)<1&&Math.abs(b.top-ro.top-d.glass.y)<1;})||null;};0`;
  const pickWorking = `window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).filter(d=>d.state==='working').map(d=>d.id)`;

  /* simulator visits run on the wall clock and take the frozen run's working agents to the lobby: an idle agent told to work stays at its desk */
  const onRig = (i) => `!!document.querySelector('#stage .ro-person.m-rig[data-for="'+CSS.escape(${jsLiteral(i)})+'"]')&&document.querySelectorAll('#stage .ro-rig[data-for="'+CSS.escape(${jsLiteral(i)})+'"] img').length===3`;
  /* what the page says about a desk that is not on the rig, for the log */
  const rigState = (i) => js(`(()=>{const q=(c)=>document.querySelector('#stage '+c+'[data-for="'+CSS.escape(${jsLiteral(i)})+'"]'),p=q('.ro-person'),r=q('.ro-rig'),d=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(x=>x.id===${jsLiteral(i)});return {reduced:matchMedia('(prefers-reduced-motion: reduce)').matches,hidden:document.hidden,focus:document.hasFocus(),ro:document.querySelector('#stage .ro').className,person:p&&p.className,pose:p&&p.dataset.pose,anims:p&&p.getAnimations().map(a=>a.animationName||a.playState),rig:r&&r.querySelectorAll('img').length,state:d&&d.state,layoutPose:d&&d.person&&d.person.pose,pid:d&&d.person&&d.person.pid,hasRig:!!(d&&d.person&&window.DurbarRealOfficeSets.office.rig&&window.DurbarRealOfficeSets.office.rig[d.person.pid])};})()`);
  const ALLOWED = ['opacity', 'transform', 'translate', 'scale']; /* FR-180, changed 2026-11-01: all composited, none needs layout */
  const TYPE = RETRO ? 'type' : 'typeA'; /* the working pose's name: the arcade's frames are `type`, the Photo office's `typeA` */
  const seat = async (nth = 0) => {
    const id = await js(`window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).filter(d=>d.state==='idle'&&d.person).map(d=>d.id)[${jsLiteral(nth)}]`);
    assert.ok(id, 'an idle agent at a desk');
    await emit({ type: 'status', sessionId: id, status: 'working', intent: 'Driver work' });
    await must(`!!document.querySelector('#stage .ro-person[data-pose="'+${jsLiteral(TYPE)}+'"][data-for="'+CSS.escape(${jsLiteral(id)})+'"]')`, 'a person typing at the desk');
    return id;
  };
  mark('motion');
  /* ---- FR-070, FR-180, FR-181: the people move, in steps ---- */
  const CROP = (id) => `(()=>{const b=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(id)})+'"]').getBoundingClientRect();return {x:Math.round(b.left),y:Math.round(b.top),width:Math.round(b.width*0.75),height:Math.round(b.height)};})()`; /* the person only: the right quarter holds the monitor, whose text may change */
  const bitmap = async (r) => (await ctx.win.webContents.capturePage(r)).toBitmap();
  /* the share of pixels that really changed (more than 8 of 255 in a channel): a capture of one state can differ by rounding */
  const changed = (a, b) => { if (a.length !== b.length) return 1; let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) > 8 || Math.abs(a[i + 1] - b[i + 1]) > 8 || Math.abs(a[i + 2] - b[i + 2]) > 8) n++; return n / (a.length / 4); };
  const same = (a, b) => changed(a, b) < 0.001;
  const animInfo = `document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('.ro-art,.ro-stext')).map(a=>{const t=a.effect.getTiming(),k=a.effect.getKeyframes(),props=[...new Set(k.flatMap(f=>Object.keys(f).filter(p=>!['offset','computedOffset','easing','composite'].includes(p))))];
    return {name:a.animationName||'',target:a.effect.target.className,dur:t.duration,props,ease:a.animationName?getComputedStyle(a.effect.target).animationTimingFunction:t.easing,state:a.playState,changes:k.length,kf:k.map(f=>f.easing)};})`;
  if (!RETRO) { // the Photo office's rig, runners and cross-fades (the arcade swaps a frame: FR-261)
  for (const [w, h] of SIZES) {
    await loadReal(w, h);
    await js(INSTALL);
    /* simulator visits run on the wall clock and can take a person from the desk on a slow machine: another idle one then */
    let typist = await seat();
    if (!(await H.until(onRig(typist), 15000))) {
      console.log('[097-motion] not on the rig', typist, JSON.stringify(await rigState(typist)));
      await emit({ type: 'status', sessionId: typist, status: 'working', intent: 'Driver work again' }); /* does one more draw cure it? */
      const cured = await H.until(onRig(typist), 5000);
      console.log('[097-motion] after one more draw', cured, JSON.stringify(await rigState(typist)));
      if (!cured) assert.fail('the typist on the rig: ' + JSON.stringify(await rigState(typist)));
    }
    await must(onRig(typist), 'the typist on the rig: head and two hands (spec Changes 2026-11-01)');
    const anims = await js(animInfo);
    const names = {}; for (const a of anims) names[a.name] = (names[a.name] || 0) + 1;
    console.log('[097-motion] animations', w, h, JSON.stringify(names));
    assert.ok(names['ro-type'] >= 2 && names['ro-rig-hand'] >= 2 && names['ro-rig-head'] >= 1, 'two-frame animations: ' + JSON.stringify(names));
    for (const a of anims) {
      assert.ok(a.props.every((p) => ALLOWED.includes(p)), `FR-180: only ${ALLOWED}: ${a.name}: ${a.props}`);
      if (/ro-(person|visitor)/.test(a.target) && /^ro-(fa|fb|fa-run|fb-run|br|type|wave|run|knock)$/.test(a.name)) assert.ok(!/steps|step-/.test(a.ease), `people ease (spec Changes 2026-11-01): ${a.name}: ${a.ease}`);
      if (/ro-(person|visitor)/.test(a.target) && /^ro-f[ab]/.test(a.name)) assert.ok(a.dur >= 720 && a.dur <= 3200, 'a frame period: ' + a.dur);
      if (a.name === 'ro-br' || a.name === 'ro-type') assert.ok(a.dur >= 5000 && a.dur <= 8000, 'a sway: ' + a.dur);
    }
    // the two pictures alternate: computed opacity, always one showing, over two periods; and the pixels differ
    await must(`!!document.querySelector('#stage .ro-visitor.m-a')&&!!document.querySelector('#stage .ro-visitor2.m-b')`, 'a runner on two pictures');
    const id = await js(`document.querySelector('#stage .ro-visitor.m-a').dataset.for`);
    const alt = await js(`new Promise(res=>{const A=document.querySelector('#stage .ro-visitor[data-for="'+CSS.escape(${jsLiteral(id)})+'"]'),B=document.querySelector('#stage .ro-visitor2[data-for="'+CSS.escape(${jsLiteral(id)})+'"]');
      const seen=new Set(),bad=[];const t0=performance.now();const iv=setInterval(()=>{if(!A.isConnected||!B.isConnected||!A.classList.contains('m-a')){clearInterval(iv);res({gone:true});return;}
        const a=+getComputedStyle(A).opacity,b=+getComputedStyle(B).opacity;seen.add(a+'/'+b);if(Math.max(a,b)<0.6)bad.push(a+'/'+b);if(a>0.05&&a<0.95||b>0.05&&b<0.95)window.__between=(window.__between||0)+1;if(performance.now()-t0>3200){clearInterval(iv);res({seen:[...seen],bad,srcA:A.src.split('/').pop(),srcB:B.src.split('/').pop(),startA:(A.getAnimations()[0]||{}).startTime,startB:(B.getAnimations()[0]||{}).startTime});}},40);})`);
    assert.ok(!alt.gone, 'the typist stayed at the desk');
    console.log('[097-motion] frames', JSON.stringify(alt));
    assert.deepStrictEqual(alt.bad, [], 'the figure never goes see-through');
    assert.ok(alt.seen.includes('1/0') && alt.seen.includes('0/1'), 'both frames seen');
    assert.ok(await js(`window.__between||0`) > 0, 'and in between: it cross-fades, nothing pops');
    assert.notStrictEqual(alt.srcA, alt.srcB, 'two pictures');
    assert.strictEqual(alt.startA, alt.startB, 'FR-181: one clock per desk');
    assert.ok(alt.startA < 1500, 'its own place in the cycle, not the time it was drawn: ' + alt.startA);
    const rigClock = await js(`[...document.querySelectorAll('#stage .ro-rig[data-for="'+CSS.escape(${jsLiteral(typist)})+'"] img.h')].map(i=>i.getAnimations()[0].startTime)[0]`);
    assert.strictEqual(typeof rigClock, 'number', 'the rig has a clock');
    await must(`!!window.__scr(${jsLiteral(typist)}).querySelector('.ro-caret')`, 'a caret on the working screen');
    assert.strictEqual(await js(`window.__scr(${jsLiteral(typist)}).querySelector('.ro-caret').getAnimations()[0].startTime`), await js(`document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(typist)})+'"]').getAnimations()[0].startTime`), 'the caret on the same clock as its desk');
    const r = await js(CROP(typist)), first = await bitmap(r);
    let most = 0;
    for (let t = 0; t < 12 && most < 0.005; t++) { await ctx.sleep(180); most = Math.max(most, changed(first, await bitmap(r))); }
    console.log(`[097-motion] frames differ by ${(most * 100).toFixed(1)} % of the person's pixels`);
    assert.ok(most >= 0.005, 'frame captures differ while working');
    await H.shot(path.join(OUT, `097-real-moving-${w}x${h}.png`), { prep: 'calm' });
  }

  mark('fades');
  /* ---- FR-072, FR-073: a pose change cross-fades; a person leaves the desk and arrives at a fixture; back behind the desk ---- */
  await loadReal(1440, 900);
  await js(INSTALL);
  const mover = await seat(0);
  await js(`(()=>{window.__g=[];new MutationObserver(ms=>{for(const m of ms){for(const n of m.addedNodes)if(n.classList&&n.classList.contains('ro-ghost'))window.__g.push(n.src);if(m.type==='attributes'&&m.target.classList.contains('ro-ghost')){window.__g.push(m.target.src);(window.__gz=window.__gz||{})[m.target.src]=getComputedStyle(m.target).zIndex;}}}).observe(document.querySelector('#stage .ro-art'),{childList:true,subtree:true,attributes:true,attributeFilter:['class']});})();0`);
  const SRC = (id) => `document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(id)})+'"]').src`;
  const oldPose = await js(SRC(mover));
  await emit({ type: 'status', sessionId: mover, status: 'idle' });
  await must(`window.__g.includes(${jsLiteral(oldPose)})`, 'FR-072: a ghost of the old pose', 5000);
  await must(`!document.querySelector('#stage .ro-ghost')`, 'the ghost gone after its fade');
  const lobbyId = await seat(0);
  const seated = await js(SRC(lobbyId));
  await js(`window.__g=[];0`);
  await js(`0`);
  await emit({ type: 'toolCall', sessionId: lobbyId, callId: 'drv-walk', tool: 'bash', phase: 'start', args: { command: 'npm run a-long-one' } });
  await must(`!!document.querySelector('#stage .ro-visitor[data-for="'+CSS.escape(${jsLiteral(lobbyId)})+'"]')`, 'the agent at its place in the lobby');
  assert.ok(await H.until(`window.__g.includes(${jsLiteral(seated)})`, 2000), 'FR-073: a fade where the person sat');
  assert.strictEqual(await js(`document.querySelectorAll('#stage .ro-walker').length`), 0, 'nobody walks across the room (spec Changes 2026-11-01)');
  await must(`!document.querySelector('#stage .ro-ghost')`, 'the fade over', 6000);
  const standing = await js(`document.querySelector('#stage .ro-visitor[data-for="'+CSS.escape(${jsLiteral(lobbyId)})+'"]').src`);
  await emit({ type: 'toolCall', sessionId: lobbyId, callId: 'drv-walk', tool: 'bash', phase: 'complete', output: 'ok' });
  await must(`!!document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(lobbyId)})+'"]')`, 'the person back at the desk');
  await must(`window.__g.includes(${jsLiteral(standing)})`, 'FR-073: a fade where the visitor stood');
  assert.strictEqual(await js(`(window.__gz||{})[${jsLiteral(standing)}]`), '3', 'a visitor fades in front of its fixture');
  const order = await js(`(()=>{const q=(s)=>document.querySelector('#stage '+s+'[data-for="'+CSS.escape(${jsLiteral(lobbyId)})+'"]');return {p:+getComputedStyle(q('.ro-person')).zIndex,d:+getComputedStyle(q('.ro-desk')).zIndex,s:+getComputedStyle(q('.ro-screen')).zIndex};})()`);
  assert.ok(order.p < order.d && order.d < order.s, 'back behind the desk: ' + JSON.stringify(order));

  }
  /* ---- spec 102 FR-309, FR-310 (issue #1428): the arcade's people and loops: what moves, in steps, on the grid, and only a working person ---- */
  const arcadeLoops = async (w, h) => {
    await loadReal(w, h);
    await js(INSTALL);
    /* under xvfb the pointer rests mid-window, on a desk: its hover card (FR-034) opens and the desks under the card stand still (`ro-off`,
       on purpose). At 1280x800 the card covered the typist, so the bob was rightly still (PR #1436 review); park the pointer off the room first */
    H.wc().sendInputEvent({ type: 'mouseMove', x: 1, y: 1 });
    await must(`!document.getElementById('roZoom')`, 'no hover card open before the typist sits (the pointer parked off the room)');
    const typist = await seat();
    await must(`!!document.querySelector('#stage .ro-person.bob[data-for="'+CSS.escape(${jsLiteral(typist)})+'"]')`, 'the typist bobs');
    const still = await js(`(()=>{const p=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(typist)})+'"]'),z=document.getElementById('roZoom'),f=document.getElementById('floor').getBoundingClientRect(),b=p.getBoundingClientRect();return {off:p.classList.contains('ro-off'),zoom:z?z.getBoundingClientRect().toJSON():null,inFloor:b.top>=f.top&&b.bottom<=f.bottom&&b.left>=f.left&&b.right<=f.right};})()`);
    assert.ok(!still.off && !still.zoom && still.inFloor, `the typist ${typist} is on screen and free to move (no hover card over it, not scrolled away) before its bob is measured: ${JSON.stringify(still)}`);
    const anims = await js(animInfo);
    const names = {}; for (const a of anims) names[a.name] = (names[a.name] || 0) + 1;
    console.log('[097-motion] arcade animations', w, h, JSON.stringify(names));
    assert.ok(names['ro-arc-bob'] >= 1, 'a bob: ' + JSON.stringify(names));
    for (const a of anims) {
      assert.ok(a.props.every((p) => ALLOWED.includes(p)), `FR-180: only ${ALLOWED}: ${a.name}: ${a.props}`);
      assert.ok(!a.name || /steps|step-/.test(a.ease), `the arcade's loops are stepped: ${a.name}: ${a.ease}`);
    }
    /* spec 102 T350: a visitor at the Terminal runs on two pictures, swapped by a stepped opacity loop: a hard swap, never the Photo office's cross-fade (ro-fb-run) */
    await must(`!!document.querySelector('#stage .ro .ro-visitor.m-a.m-run')&&!!document.querySelector('#stage .ro .ro-visitor2.m-b.m-run')`, 'T350: a runner on two pictures in the arcade');
    const STEPRUN = `window.__stepRun=()=>{const A=document.querySelector('#stage .ro .ro-visitor.m-a.m-run'),B=document.querySelector('#stage .ro .ro-visitor2.m-b[data-for="'+CSS.escape(A.dataset.for)+'"]');
      const an=(e)=>e&&e.getAnimations().filter(x=>x.animationName);
      return {A,B,aa:an(A),bb:an(B)};};0`;
    await js(STEPRUN);
    const runInfo = await js(`(()=>{const r=window.__stepRun();const o=(x)=>x.map(a=>({n:a.animationName,e:getComputedStyle(a.effect.target).animationTimingFunction,d:a.effect.getTiming().duration}));
      return {a:o(r.aa),b:o(r.bb),srcA:r.A.src.split('/').pop(),srcB:r.B?r.B.src.split('/').pop():''};})()`);
    console.log('[097-motion] arcade run layers', JSON.stringify(runInfo));
    assert.deepStrictEqual(runInfo.a.map((x) => x.n), ['ro-arc-run-a'], 'T350: the first picture has the stepped run loop only (no ro-fa-run, no bob): ' + JSON.stringify(runInfo.a));
    assert.deepStrictEqual(runInfo.b.map((x) => x.n), ['ro-arc-run-b'], 'T350: the second picture is shown by its stepped loop, and it is not shown only by a cross-fade: ' + JSON.stringify(runInfo.b));
    for (const x of runInfo.a.concat(runInfo.b)) assert.ok(/^steps\(/.test(x.e) && !/linear|ease/.test(x.e), `T350: no ro-fb-run fade, the run loop is a steps function: ${x.n}: ${x.e}`);
    assert.notStrictEqual(runInfo.srcA, runInfo.srcB, 'T350: the two frames are two different pictures');
    /* the two frames ALTERNATE, forced without a sleep: the loops are paused at two phases (a hard swap guarantees the frames differ there), the shown picture is read from computed opacity */
    const phases = await js(`(()=>{const r=window.__stepRun();const all=r.aa.concat(r.bb);const at=(t)=>{for(const a of all){a.pause();a.currentTime=t;}return [+getComputedStyle(r.A).opacity,+getComputedStyle(r.B).opacity];};
      const out={p1:at(100),p2:at(600),p3:at(1100),p4:at(1600),p5:at(499),p6:at(500)};for(const a of all)a.play();return out;})()`);
    console.log('[097-motion] arcade run phases (A/B opacity)', JSON.stringify(phases));
    assert.deepStrictEqual(phases.p1, [1, 0], 'T350: the frames alternate: first half shows frame A only: ' + JSON.stringify(phases));
    assert.deepStrictEqual(phases.p2, [0, 1], 'T350: the frames alternate: second half shows frame B only: ' + JSON.stringify(phases));
    assert.deepStrictEqual([phases.p3, phases.p4], [[1, 0], [0, 1]], 'T350: and it repeats: ' + JSON.stringify(phases));
    assert.deepStrictEqual([phases.p5, phases.p6], [[1, 0], [0, 1]], 'T350: a hard swap, nothing between 0 and 1 at the step: ' + JSON.stringify(phases));
    /* the swap never flips the figure: both layers carry the same facing mirror (computed scale and transform), however the set is drawn (spec 097 FR-191: `mir` on the visitor and on its second frame) */
    const MIRROR = `(()=>{const r=window.__stepRun();const g=(e)=>{const c=getComputedStyle(e);return {scale:c.scale,transform:c.transform,mir:e.classList.contains('mir')};};return [g(r.A),g(r.B)];})()`;
    const sc = await js(MIRROR);
    assert.deepStrictEqual(sc[0], sc[1], 'T350: both run frames have the same mirror (scale, transform, mir): a swap never flips the figure: ' + JSON.stringify(sc));
    /* a MIRRORED runner (the Retro people are drawn facing right and the lobby mirrors them, spec 097 FR-191): both layers have `mir` and scale -1 1 */
    assert.ok(sc.every((x) => x.mir && x.scale === '-1 1'), 'T350: a mirrored runner: both run frames have mir and scale -1 1: ' + JSON.stringify(sc));
    assert.strictEqual(await js(`document.querySelectorAll('#stage .ro .ro-person2').length`), 0, 'FR-261: no second picture for a person in the arcade');
    /* pictures of the two frames of one runner (the loops paused at two phases): the whole room, and a crop round the visitor, one file each */
    for (const [tag, t] of [['A', 100], ['B', 600], ['A2', 1100], ['B2', 1600]]) {
      const box = await js(`new Promise(res=>{const r=window.__stepRun();for(const a of r.aa.concat(r.bb)){a.pause();a.currentTime=${jsLiteral(t)};}requestAnimationFrame(()=>requestAnimationFrame(()=>{const b=r.A.getBoundingClientRect();res({x:Math.max(0,Math.round(b.left-60)),y:Math.max(0,Math.round(b.top-50)),width:Math.round(b.width+120),height:Math.round(b.height+100)});}));})`);
      if (!/2$/.test(tag)) await H.shot(path.join(OUT, `102-296-steprun-${tag}-${w}x${h}.png`));
      fs.writeFileSync(path.join(OUT, `102-296-steprun-crop-${tag}-${w}x${h}.png`), (await ctx.win.webContents.capturePage(box)).toPNG());
    }
    await js(`(()=>{const r=window.__stepRun();for(const a of r.aa.concat(r.bb))a.play();})();0`);
    /* a bob only on a working person (aisleStatus), every one of them */
    const bobs = await js(`[...document.querySelectorAll('#stage .ro-person.bob')].map(e=>{const d=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(x=>x.id===e.dataset.for);return d&&d.state;})`);
    assert.ok(bobs.length > 0 && bobs.every((st) => st === 'working'), 'a bob only on a working person: ' + JSON.stringify(bobs));
    /* the loops outside the art: the marquee's flash, the cue's dots, the caret: all there once the room is ready, each by its own state */
    await must(`document.querySelectorAll('#stage .ro-marquee.mq-flash').length+document.querySelectorAll('#stage .ro-marquee.mq-flash-red').length>0`, 'a flashing marquee in the scene');
    const all = await js(`document.querySelector('#stage .ro').getAnimations({subtree:true}).filter(a=>a.animationName).map(a=>a.animationName)`);
    for (const n of ['ro-arc-flash', 'ro-arc-bob']) assert.ok(all.includes(n), `FR-309: the loop ${n} runs after the calm: ${JSON.stringify(all)}`);
    assert.strictEqual(await js(`document.querySelector('#stage .ro').dataset.go`), '1', 'FR-309: the room says its loops started');
    const r = await js(CROP(typist)), first = await bitmap(r);
    let most = 0;
    for (let t = 0; t < 14 && most < 0.005; t++) { await ctx.sleep(180); most = Math.max(most, changed(first, await bitmap(r))); }
    console.log(`[097-motion] arcade: the bob changes ${(most * 100).toFixed(1)} % of the person's pixels`);
    assert.ok(most >= 0.005, 'captures differ while working (the bob)');
    await H.shot(path.join(OUT, `097-arcade-moving-${w}x${h}.png`), { prep: 'calm' });
    /* an UNMIRRORED runner: the Office people drawn in the arcade face left, as the lobby wants, so `v.fig.mir` is false: neither layer has `mir`, the scale is none on both (the second layer follows the layout, it is not always or never mirrored) */
    await loadReal(w, h, { characters: 'office' });
    await must(`document.querySelector('#stage .ro').dataset.set==='office'`, 'T350: the arcade draws the Office people');
    await must(`!!document.querySelector('#stage .ro .ro-visitor.m-a.m-run')&&!!document.querySelector('#stage .ro .ro-visitor2.m-b.m-run')`, 'T350: an Office-people runner on two pictures in the arcade');
    await js(STEPRUN);
    const sc2 = await js(MIRROR);
    assert.ok(sc2.every((x) => !x.mir && x.scale === 'none'), 'T350: an unmirrored runner: neither run frame has mir, scale none: ' + JSON.stringify(sc2));
  };
  if (RETRO) for (const [w, h] of SIZES) await arcadeLoops(w, h);
  mark('hidden');
  /* ---- FR-074: hidden: nothing runs, nothing paints; one catch-up on return. A real hide where the OS gives one, else the document's own signal ---- */
  await loadReal(1440, 900);
  await js(INSTALL);
  const hid = await seat();
  ctx.win.hide();
  let realHide = await H.until(`document.hidden`, 3000);
  if (!realHide) await js(`(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));})();0`);
  console.log('[097-motion] hidden:', realHide ? 'a real hide' : 'the signal only (the window manager did not hide it)');
  await must(`document.querySelector('#stage .ro').classList.contains('paused')`, 'the scene paused when hidden');
  const running = await js(`document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('.ro')&&a.playState==='running').map(a=>(a.animationName||'waapi')+':'+a.effect.target.className)`);
  assert.deepStrictEqual(running, [], 'FR-074: nothing runs while hidden');
  const hiddenText = await js(`window.__scr(${jsLiteral(hid)}).textContent`);
  await emit({ type: 'toolCall', sessionId: hid, callId: 'drv-hid', tool: 'read_file', phase: 'start', args: { path: 'src/while/hidden.ts' } });
  await js(`new Promise(r=>setTimeout(r,2300))`); // a bound on a negative: longer than one repaint period, and it must not paint
  assert.strictEqual(await js(`window.__scr(${jsLiteral(hid)}).textContent`), hiddenText, 'no repaint while hidden');
  ctx.win.show(); ctx.win.focus();
  if (!realHide) await js(`(()=>{delete document.hidden;document.dispatchEvent(new Event('visibilitychange'));})();0`);
  await must(`window.__scr(${jsLiteral(hid)}).textContent.includes('hidden.ts')`, 'the catch-up on return');
  await must(`!document.querySelector('#stage .ro').classList.contains('paused')`, 'running again');

  mark('still');
  /* ---- FR-071, FR-047: reduced motion (emulated, page loaded with it) and Motion off (the real switch): one still frame, text still updates ---- */
  const stillChecks = async (tag) => {
    await must(`document.getElementById('stage').dataset.d==='real'&&document.querySelector('#stage .ro').classList.contains('still')`, tag + ': the scene still');
    await must(`document.querySelectorAll('#stage .ro-person2,#stage .ro-rig').length===0`, tag + ': no second frame and no rig');
    const n = await js(animInfo);
    assert.deepStrictEqual(n.map((a) => a.name), [], tag + ': nothing moves');
    await js(INSTALL);
    assert.strictEqual(await js(`[...document.querySelectorAll('#stage .ro-caret')].filter(e=>e.getClientRects().length).length`), 0, tag + ': no caret');
    const id = await seat();
    /* the picture of the new pose decodes first; simulator visits end on the wall clock, and a neighbour coming back moves this desk: the read starts
       again from a new place or ambient. On one place it must hold, unchanged, for over a whole frame period. */
    const place = async () => { await must(`!!document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(id)})+'"]')`, tag + ': the person at the desk'); return js('JSON.stringify([' + CROP(id) + `,document.querySelector('#stage .ro').dataset.ambient])`); };
    let held = 0, worst = 0, at = '', a = null;
    for (let t = 0; t < 60 && held < 7; t++) {
      await ctx.sleep(250);
      const p = await place(), r = JSON.parse(p)[0], b = await bitmap(r);
      if (p !== at || !a) { at = p; a = b; held = 0; continue; }
      const c = changed(a, b);
      if (held === 0 && c >= 0.001) { a = b; continue; } /* still decoding */
      worst = Math.max(worst, c); held++;
      if (process.env.MOTION_MUTANT === 'flip' && held === 3) await js(`(()=>{const e=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(id)})+'"]');e.style.setProperty('filter','invert(1)');return 1})()`); /* the desk's picture changes at one place (issue #2167: must fail "captures are equal" and print the state) */
      /* issue #2167: a failure says what the page held at that moment (the place string and ambient the read was keyed on, the person's classes and running animations, the host's view of the focus), so the next Windows failure shows what changed */
      if (!(c < 0.001)) console.log(`[097-motion] ${tag}: capture state at the miss: ` + JSON.stringify({ placeBefore: at, placeNow: p, held, changed: +(c * 100).toFixed(2), worst: +(worst * 100).toFixed(2), page: await js(`(()=>{const e=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(${jsLiteral(id)})+'"]');return e?{cls:String(e.className).slice(0,60),anims:e.getAnimations({subtree:true}).length,hidden:document.hidden,ambient:document.querySelector('#stage .ro').dataset.ambient}:null})()`).catch(() => null), winFocused: ctx.win.isFocused() }));
      assert.ok(c < 0.001, `${tag}: captures are equal: ${(c * 100).toFixed(2)} % of pixels changed at one place`);
    }
    assert.strictEqual(held, 7, tag + ': the desk held still long enough to compare');
    console.log(`[097-motion] ${tag}: captures alike over ${held * 250} ms, at most ${(worst * 100).toFixed(2)} % changed`);
    const who = (await js(pickWorking))[0];
    await emit({ type: 'toolCall', sessionId: who, callId: 'drv-still-' + tag, tool: 'read_file', phase: 'start', args: { path: 'src/still/' + tag + '.ts' } });
    await must(`window.__scr(${jsLiteral(who)}).textContent.includes(${jsLiteral(tag + '.ts')})`, tag + ': the text still changes');
    assert.strictEqual(await js(`document.getAnimations().filter(a=>a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('.ro-stext')).length`), 0, tag + ': no slide');
  };
  const dbg = ctx.win.webContents.debugger;
  if (!dbg.isAttached()) dbg.attach('1.3');
  await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await loadReal(1440, 900);
  await stillChecks('reduced');
  await motionOn();
  await loadReal(1440, 900);
  await must(RETRO ? `document.querySelector('#stage .ro').getAnimations({subtree:true}).filter(a=>a.animationName).length>0` : `document.querySelectorAll('#stage .ro-rig,#stage .ro-person2,#stage .ro-visitor2').length>0`, 'the rig, second frames or the arcade\'s loops without reduced motion');
  await js(`document.getElementById('settingsBtn').click()`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click()`);
  await must(`document.getElementById('motionSw').getAttribute('aria-checked')==='false'`, 'Motion off');
  await js(`window.DurbarScreens.close();0`);
  await must(REAL + `&&!document.body.classList.contains('panel-open')`, 'back in the office');
  await stillChecks('motion off');
  await js(`document.getElementById('settingsBtn').click()`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click()`);
  await must(`document.getElementById('motionSw').getAttribute('aria-checked')==='true'`, 'Motion on again');
  await js(`window.DurbarScreens.close();0`);
  await must(REAL + `&&!document.body.classList.contains('panel-open')`, 'back in the office');

  mark('forty');
  /* ---- owner 2026-11-01: a session count change eases: sizes go there on translate and scale, from where they were; frames are recorded, not asserted ---- */
  if (!RETRO) { // the Photo desks ease on scale; the arcade's cabinets keep the grid
    await motionOn();
    await loadReal(1280, 800, { sim: '8' });
    await js(INSTALL);
    const pick = await js(`(()=>{const d=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(x=>x.person&&document.querySelector('#stage .ro-desk[data-for="'+CSS.escape(x.id)+'"]'));const e=document.querySelector('#stage .ro-desk[data-for="'+CSS.escape(d.id)+'"]'),b=e.getBoundingClientRect();return {id:d.id,w:b.width,x:b.left,y:b.top,total:window.__durbarSimUi.agents().filter(a=>!a.parent).length};})()`);
    const out = await js(`new Promise((done)=>{const id=${jsLiteral(pick.id)},e=()=>document.querySelector('#stage .ro-desk[data-for="'+CSS.escape(id)+'"]');const L=window.__durbarSimUi.agents();const go=L.filter(a=>!a.parent&&a.id!==id).slice(0,5).map(a=>a.id);for(const g of go)window.__durbarSimUi.removeAgent(g);const t0=performance.now();let last=t0,first=null,sized=[];const look=(t)=>{const n=performance.now(),x=e();if(x){const b=x.getBoundingClientRect(),st=parseFloat(x.style.width);const anim=x.getAnimations().find(a=>!a.animationName&&a.effect.getKeyframes().some(k=>k.scale&&k.scale!=='1 1'));if(st&&Math.abs(st-${jsLiteral(pick.w)})>=1&&first===null)first={visual:b.width,layout:st,anim:!!anim,x:b.left,y:b.top};}sized.push(n-last);last=n;if(n-t0<1200)requestAnimationFrame(look);else{const s=sized.slice(1).sort((p,q)=>p-q);done({first,frames:s.length,median:s[s.length>>1],p95:s[Math.floor(s.length*.95)],max:s[s.length-1],over33:s.filter(v=>v>33.4).length,final:x&&x.getBoundingClientRect().width,layout:x&&parseFloat(x.style.width)});}};requestAnimationFrame(look);})`);
    console.log('[097-motion] count change', JSON.stringify({ was: pick.w, ...out }));
    /* FR-180 on purpose, not by luck: another change, and every move that starts is read at once */
    const moves = await js(`new Promise((done)=>{const L=window.__durbarSimUi.agents();const g=L.filter(a=>!a.parent&&a.id!==${jsLiteral(pick.id)}).slice(0,1).map(a=>a.id)[0];if(g)window.__durbarSimUi.removeAgent(g);const out=new Set();const t0=performance.now();const look=()=>{for(const a of document.getAnimations()){if(a.animationName||!a.effect||!a.effect.target||!a.effect.target.closest||!a.effect.target.closest('#stage .ro'))continue;for(const k of a.effect.getKeyframes())for(const p of Object.keys(k))if(!['offset','computedOffset','easing','composite'].includes(p))out.add(p);}if(performance.now()-t0<400)requestAnimationFrame(look);else done([...out]);};requestAnimationFrame(look);})`);
    console.log('[097-motion] move properties', JSON.stringify(moves));
    assert.ok(await H.until(`window.DurbarRealOffice.whereSize()<=window.__durbarSimUi.agents().filter(a=>!a.parent).length`, 3000), 'what is remembered about people goes with the sessions: ' + await js(`window.DurbarRealOffice.whereSize()`));
    assert.ok(moves.every((p) => ALLOWED.includes(p)), 'FR-180: moves use only ' + ALLOWED + ': ' + moves);
    assert.ok(moves.includes('scale') || moves.includes('translate'), 'and moves were there to read: ' + moves);
    /* FR-071: reduced motion turned on later, with no reload: a change no longer moves anything */
    await dbg0().sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
    await must(`matchMedia('(prefers-reduced-motion: reduce)').matches`, 'reduced motion on');
    await js(`new Promise(r=>setTimeout(r,700))`); // a bound: the moves above have ended
    const stillMoves = await js(`(()=>{const L=window.__durbarSimUi.agents();const g=L.filter(a=>!a.parent&&a.id!==${jsLiteral(pick.id)}).slice(0,1).map(a=>a.id)[0];if(g)window.__durbarSimUi.removeAgent(g);window.__durbarSimUi.setLive(true);return new Promise((done)=>{let seen=0;const t0=performance.now();const look=()=>{for(const a of document.getAnimations())if(!a.animationName&&a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('#stage .ro')&&a.effect.getKeyframes().some(k=>k.scale||k.translate))seen++;if(performance.now()-t0<500)requestAnimationFrame(look);else done({seen,left:L.filter(a=>!a.parent).length});};requestAnimationFrame(look);});})()`);
    console.log('[097-motion] moves under reduced motion', JSON.stringify(stillMoves));
    assert.strictEqual(stillMoves.seen, 0, 'no move under reduced motion turned on later: ' + JSON.stringify(stillMoves));
    await motionOn();
    assert.ok(out.first, 'the desk changed size when the count did: ' + JSON.stringify(out));
    assert.ok(out.first.anim, 'it eases on scale: ' + JSON.stringify(out));
    assert.ok(Math.abs(out.first.visual - pick.w) < Math.abs(out.first.layout - pick.w) * 0.25, 'it starts near the size it was: ' + JSON.stringify({ was: pick.w, ...out.first }));
    assert.ok(Math.abs(out.final - out.layout) < 0.6, 'it ends at the size the layout says: ' + JSON.stringify(out));
  }

  /* ---- FR-181: 40 agents: a desk scrolled away stands still and does not paint; scrolled back it catches up ---- */
  await loadReal(1280, 560, { sim: '40' }); // a short window: past the 15-agent scale, whole rows are out of view
  await js(INSTALL);
  await must(`document.getElementById('floor').classList.contains('scrolls')`, 'a scrolling floor with 40 agents');
  await must(`document.querySelectorAll('#stage .ro-stext.ro-off').length>0`, 'desks out of view marked');
  const OUTRUN = `(()=>{const fl=document.getElementById('floor').getBoundingClientRect();return [...document.querySelectorAll('#stage .ro-person,#stage .ro-rig img')].filter(e=>e.getBoundingClientRect().top>fl.bottom+20&&e.getAnimations().some(a=>a.playState==='running'));})()`;
  assert.ok(await H.until(`${OUTRUN}.length===0`, 8000), 'nothing out of view runs');
  /* a rig goes still with its person, in the same frame: not only when the next draw sets the class */
  await js(`document.getElementById('floor').scrollTop=0;0`);
  if (!RETRO) { // the typing rig is the Photo office's
  const rigAway = await seat();
  await must(onRig(rigAway), 'a desk on the rig to scroll away');
  const late = await js(`new Promise((done)=>{const f=document.getElementById('floor');f.scrollTop=0;const t0=performance.now();let bad=0,seen=0,seenAt=0;const look=()=>{for(const r of document.querySelectorAll('#stage .ro-rig')){const p=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(r.dataset.for)+'"]');if(!p)continue;if(p.classList.contains('ro-off'))seen++;if(p.classList.contains('ro-off')!==r.classList.contains('ro-off'))bad++;}if(seen&&!seenAt)seenAt=performance.now();if(performance.now()-t0<20000&&!(seenAt&&performance.now()-seenAt>500))requestAnimationFrame(look);else done({bad,seen,ms:Math.round(performance.now()-t0)});};f.scrollTop=f.scrollHeight;requestAnimationFrame(look);})`);
  console.log('[097-motion] rig with its person', JSON.stringify(late));
  const lod = await js(`document.querySelector('#stage .ro').className`);
  if (/lod[12]/.test(lod)) console.log('[097-motion] no rig check: the frame rate dropped them here', lod);
  else assert.ok(late.seen > 0, 'rigs went out of view: ' + JSON.stringify(late) + ' ' + JSON.stringify(await rigState(rigAway)));
  assert.strictEqual(late.bad, 0, 'a rig out of step with its person');
  }
  await js(`document.getElementById('floor').scrollTop=0;0`);
  const off = await js(`(()=>{const fl=document.getElementById('floor').getBoundingClientRect();const out=[...document.querySelectorAll('#stage .ro-person')].filter(e=>e.getBoundingClientRect().top>fl.bottom+20);
return {out:out.length};})()`);
  console.log('[097-motion] 40 agents', JSON.stringify({ out: off.out }));
  assert.ok(off.out > 0, 'people out of view');
  /* a working desk scrolled away (a line would re-sort an idle one, FR-022, and bring it into view): scroll to the end, so the first rows are out. Simulator visits can still
     lay a row out again and bring a desk back: then the paint is fair, and the read starts over on another */
  /* visits start 600 ms after a call and shrink the desks: draw once more and wait until the layout's height holds for a second */
  const first = (await js(pickWorking))[0];
  await emit({ type: 'status', sessionId: first, status: 'working', intent: 'Driver work' });
  let hgt = -1;
  for (let t = 0; t < 40; t++) { const n = await js(`window.__durbarSimUi.realLayout().height`); if (n === hgt && t > 4) break; hgt = n; await ctx.sleep(250); }
  await js(`(()=>{const f=document.getElementById('floor');f.scrollTop=f.scrollHeight;})();0`);
  await must(`document.getElementById('floor').scrollTop>0&&window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).some(x=>x.state==='working'&&window.__scr(x.id)&&window.__scr(x.id).classList.contains('ro-off'))`, 'a working desk scrolled out of view');
  let proved = false;
  for (let t = 0; t < 4 && !proved; t++) {
    const away = await js(`(()=>{const L=window.__durbarSimUi.realLayout();const d=L.zones.flatMap(z=>z.desks).filter(x=>x.state==='working'&&window.__scr(x.id)&&window.__scr(x.id).classList.contains('ro-off')&&!window.__scr(x.id).textContent.includes('of-view')).sort((p,q)=>p.glass.y-q.glass.y);return d.length?d[0].id:'';})()`);
    if (!away) break;
    const t0 = await js(`window.__scr(${jsLiteral(away)}).textContent`);
    await emit({ type: 'toolCall', sessionId: away, callId: 'drv-off' + t, tool: 'read_file', phase: 'start', args: { path: 'src/out/of-view.ts' } });
    await js(`new Promise(r=>setTimeout(r,2300))`); // a bound on a negative
    const after = await js(`(()=>{const e=window.__scr(${jsLiteral(away)});return {text:e.textContent,off:e.classList.contains('ro-off'),top:Math.round(e.getBoundingClientRect().top)};})()`);
    if (!after.off) continue;
    assert.strictEqual(after.text, t0, 'no repaint out of view');
    await js(`(()=>{const b=window.__scr(${jsLiteral(away)}).getBoundingClientRect(),f=document.getElementById('floor');f.scrollTop+=b.top-f.getBoundingClientRect().top-100;})();0`);
    await must(`window.__scr(${jsLiteral(away)}).textContent.includes('of-view')`, 'the catch-up when scrolled back');
    proved = true;
  }
  assert.ok(proved, 'a desk stayed out of view long enough to prove it');

  console.log('[097-motion] OK');
};
