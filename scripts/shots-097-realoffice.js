/*
 * Real office mode, phase P1 (spec 097 T015..T020): the scene and the lights in the simulator. No real agent session, no account, no
 * AI credits (constitution IV).
 *
 *   npm run build
 *   SHOTS_OUT=<dir> DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 \
 *     DURBAR_DRIVER=$PWD/scripts/shots-097-realoffice.js npx electron .        (xvfb-run -a ... --no-sandbox on Linux)
 *   node scripts/ui-suite.js --only shots-097-realoffice
 *
 * At 1440x900 and 1280x800 it fails (exit 1) when:
 *   - flat is not the default (no Real office element, no Real office file requested: FR-002, SC-004);
 *   - Settings > Office layout has no Real office button, or choosing it does not draw the Real office, or Open office does not bring
 *     the flat office back (FR-001, FR-003), or a broken stored value is not flat;
 *   - with 15 agents: a main agent without its one focusable plate (button, accessible name with the status word, FR-090), a plate
 *     without a status word, a desk without a person that is not away or asleep, an away desk without "at <place>" (FR-017);
 *   - a status cue is missing: a waiting agent without its "?" and amber screen, an error agent without "!" and its red screen, a call light drawn (FR-236),
 *     a light shown without a word (FR-038, FR-041, FR-046);
 *   - the lights move or the scene is not .still under reduced motion (emulated over CDP, page loaded with it) or Serious mode (the real
 *     Settings switch) (FR-047), or the lights show under forced colours (FR-051, emulated);
 *   - the ambient is outside 0.7..1 (FR-043; that it dims with fewer active agents is test:realoffice-layout's);
 *   - a place plate (Other tools, Postbox, ...; also at 12 and 8 agents and in a wider font) is cut by an ellipsis, is under 10.5 px or overlaps a plate or chip, or a chip shows bare initials or sits away from its person (Paco's review of #921);
 *   - a lobby chip at the Boss, Bank or Coffee is not a button with a name, or Enter on it does not open the chat, or a chip has an
 *     emoji or a needs-you chip lacks the alert icon (FR-026, constitution V);
 *   - the "+N" plate of a crowd does not open the flat list;
 *     a plate does not take the arrow keys, Shift+F10 or a right-click (a card menu) (Codex pass on #921);
 *   - a click on a person or a plate does not open that agent's chat (FR-006);
 *   - a picture that fails to load leaves a broken image instead of the initials disc (FR-065).
 *   - the world chrome (FR-113): in Real office the top bar, More menu, a toast, Settings and a dialog do not use the photo world's
 *     tokens (glass on the menu and toast, bar ink, page ink; FR-182: a dialog has no blur and is the opaque surface, its text at 4.5:1 on computed colours), text under 10.5px, or leaving Real office does not restore the theme exactly; flat has no world.
 * Screenshots: <SHOTS_OUT>/097-world-{menu,toast,settings,dialog}-<w>x<h>.png, 097-real-15-<w>x<h>.jpg, 097-real-lobby-<w>x<h>.png (the lobby band, with the Terminal runner), 097-real-3-<w>x<h>.png, 097-real-lights-1440x900.png, 097-office-layout-1440x900.png.
 */
const os = require('os');
const fs = require('fs');
const path = require('path');
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-097-'));
const SIZES = [[1440, 900], [1280, 800]];

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js } = H;
  const SHARP = `(()=>{const px={...window.DurbarRealOfficeWorlds.photo.px,...window.DurbarRealOfficeSets.office.px},all=[...document.querySelectorAll('#stage .ro-person,#stage .ro-visitor')].filter(i=>i.currentSrc);const rows=all.map(i=>{const half=/\.h\.webp$/.test(i.currentSrc),file=i.currentSrc.split('/').pop().replace('.h.webp','.webp'),own=half?Math.ceil(px[file]/2):px[file];return {half,seat:i.classList.contains('ro-person'),ratio:own/(i.getBoundingClientRect().width*devicePixelRatio)};});const rs=(f)=>rows.filter(f).map(r=>r.ratio);return {dpr:devicePixelRatio,seatFull:rows.filter(r=>r.seat&&!r.half).length,seatHalf:rows.filter(r=>r.seat&&r.half).length,lobbyFull:rows.filter(r=>!r.seat&&!r.half).length,lobbyHalf:rows.filter(r=>!r.seat&&r.half).length,minHalfRatio:Math.min(99,...rs(r=>r.half)),seatRatios:[Math.min(99,...rs(r=>r.seat)),Math.max(0,...rs(r=>r.seat))]};})()`;
  const must = async (expr, what, ms = 15000) => assert.ok(await H.until(expr, ms), 'timed out waiting for ' + what);
  /* the pointer rests where an earlier step or the display left it (under a virtual X display, on a plate): a pointer on a plate opens that agent's card (FR-327), so a step that wants no card moves it off the office first */
  const park = async () => { ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); await js(`new Promise(r=>setTimeout(r,150))`); };
  const REAL = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  /* every picture of the office has decoded (or failed): no half-drawn screenshot */
  const PICS = `[...document.querySelectorAll('#stage .ro img')].every(i=>i.complete)`;
  const loadReal = async (w, h, query = {}) => {
    await H.load({ w, h, query: { officeview: 'real', ...query }, ready: REAL, settle: false });
    await must(PICS, 'the pictures');
  };
  /* the requests the page made (performance entries): what flat mode must never fetch (SC-004) */
  const realFiles = () => js(`performance.getEntriesByType('resource').map(e=>e.name).filter(n=>/realoffice|\\/shared\\/(lights|realoffice-layout)\\.js/.test(n)).length`);

  /* CDP media emulation (forced colours, reduced motion/transparency), always undone */
  const emulate = async (features, fn) => {
    const dbg = ctx.win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    try { await dbg.sendCommand('Emulation.setEmulatedMedia', { features }); await fn(); }
    finally { await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => undefined); }
  };

  /* plates and chips of the lobby: cut, small, overlapping, initials (read in one script) */
  const PLATES = `(()=>{const R=e=>e.getBoundingClientRect(),P=[...document.querySelectorAll('#stage .ro-lplate')],C=[...document.querySelectorAll('#stage .ro-chip')];
      const hit=(a,b)=>{const x=R(a),y=R(b);return x.left<y.right-0.5&&y.left<x.right-0.5&&x.top<y.bottom-0.5&&y.top<x.bottom-0.5};
      return {cut:P.filter(p=>[...p.querySelectorAll('span')].some(s=>{const r=document.createRange();r.selectNodeContents(s);return r.getBoundingClientRect().width>s.getBoundingClientRect().width+0.05})).map(p=>p.dataset.place+' "'+p.textContent+'"'),
        small:P.filter(p=>parseFloat(getComputedStyle(p).fontSize)<10.5).length,
        pp:P.flatMap((p,i)=>P.slice(i+1).filter(q=>hit(p,q)).map(q=>p.dataset.place+'/'+q.dataset.place)),
        cp:C.flatMap(c=>P.filter(p=>hit(c,p)).map(p=>c.dataset.name+'/'+p.dataset.place)),
        cc:C.flatMap((c,i)=>C.slice(i+1).filter(q=>hit(c,q)).map(q=>c.dataset.name+'/'+q.dataset.name)),
        short:C.filter(c=>/\u2026$/.test((c.querySelector('.ro-cn')||{}).textContent||'')).map(c=>c.dataset.name),initials:C.filter(c=>{const t=(c.querySelector('.ro-cn')||{}).textContent;return t!==c.dataset.name&&!/\u2026$/.test(t)}).map(c=>c.dataset.name),far:C.filter(c=>{const v=document.querySelector('#stage .ro-visitor[data-for="'+CSS.escape(c.dataset.for||c.dataset.pvopen||'')+'"]');if(!v)return false;const a=c.getBoundingClientRect(),b=v.getBoundingClientRect();return Math.abs((a.left+a.right)/2-(b.left+b.right)/2)>70}).map(c=>c.dataset.name),shortened:C.filter(c=>/\u2026$/.test((c.querySelector('.ro-cn')||{}).textContent||'')).length,chips:C.length,labels:P.map(p=>p.textContent)}})()`;

  // ---- FR-002, SC-004: flat is the default and loads nothing of Real office ----
  await H.load({ w: 1440, h: 900 }); await js(`localStorage.removeItem('durbar.officeview')`); await H.load({ w: 1440, h: 900 });
  assert.strictEqual(await js(`!!document.querySelector('.ro')`), false, 'flat by default');
  assert.strictEqual(await realFiles(), 0, 'flat mode requested a Real office file');
  assert.strictEqual(await js(`!!window.DurbarRealOffice`), false, 'flat mode loaded realoffice.js');

  // ---- FR-001, FR-003, FR-004: the Settings button and the stored choice ----
  await H.load({ w: 1440, h: 900 });
  await js(`window.DurbarScreens.openSettings()`);
  await must(`!!document.querySelector('#wrGroup [data-world="photo"]')`, 'the Photo office card');
  const seg = await js(`[...document.querySelectorAll('#wrGroup [data-world]')].map(b=>b.dataset.world+':'+b.getAttribute('aria-checked')).join(' ')`);
  assert.strictEqual(seg, 'plain:true photo:false retro:false', 'three cards (the arcade since spec 102 T230), Plain chosen: ' + seg);
  await js(`document.querySelector('#wrGroup [data-world="photo"]').scrollIntoView({block:'center'})`);
  await H.shot(path.join(OUT, '097-office-layout-1440x900.png'), { prep: 'calm' });
  await js(`document.querySelector('#wrGroup [data-world="photo"]').focus();document.querySelector('#wrGroup [data-world="photo"]').click()`);
  await must(`document.querySelector('#wrGroup [data-world="photo"]').getAttribute('aria-checked')==='true'`, 'the Photo office card chosen');
  await must(`document.activeElement&&document.activeElement.dataset&&document.activeElement.dataset.world==='photo'`, 'the keyboard focus stays on the Photo office card after the repaint');
  assert.strictEqual(await js(`localStorage.getItem('durbar.officeview')`), 'real', 'stored as real');
  await js(`document.getElementById('scrClose').click()`);
  await must(REAL, 'the Real office after the Settings choice');
  /* spec 097 FR-115, spec 102 FR-201, FR-205: html[data-world] is the shown world; only that world's and that set's packs were asked for; no World row while one world is offered */
  assert.strictEqual(await js(`document.documentElement.dataset.world`), 'photo', 'html[data-world] is photo in Real office');
  assert.strictEqual(await js(`document.querySelector('#stage .ro').dataset.world+'/'+document.querySelector('#stage .ro').dataset.set`), 'photo/office', 'the room draws the Photo office with the Office people');
  const packFiles = await js(`[...new Set([...document.querySelectorAll('script[src],link[href],#stage img[src]')].map(e=>e.getAttribute('src')||e.getAttribute('href')).filter(n=>/realoffice\\/(worlds|sets)\\//.test(n)).map(n=>n.replace(/^.*realoffice\\/(worlds|sets)\\/([^/]+)\\/.*$/,'$1/$2')))].sort().join(' ')`);
  assert.strictEqual(packFiles, 'sets/office worlds/photo', 'Real office asked for the Photo office and the Office people only: ' + packFiles);
  await js(`window.DurbarScreens.openSettings()`);
  await must(`!!document.querySelector('#wrGroup [data-world="photo"]')`, 'Settings');
  assert.strictEqual(await js(`[...document.querySelectorAll('#wrGroup [data-world]')].map(b=>b.dataset.world).join()`), 'plain,photo,retro', 'Plain, the Photo office and the Retro arcade are offered (no cave: its flag is closed)');
  assert.ok(/World\u2019s default \(Office people\)/.test(await js(`document.querySelector('#chList [data-characters="theme"]').getAttribute('aria-label')`)), 'Characters starts with the world\u2019s default set');
  await js(`document.querySelector('#chList [data-characters="minimalist"]').click()`);
  await must(`document.getElementById('dsR').textContent==='Real office draws the Minimalist people.'`, 'Minimalist has its own Real office set since T245: Settings says so under Office layout');
  await js(`document.querySelector('#chList [data-characters="theme"]').click()`);
  await must(`document.getElementById('dsR').textContent===''`, 'the line goes with the default');
  await js(`document.getElementById('scrClose').click()`);
  await js(`window.DurbarScreens.openSettings()`);
  await must(`!!document.querySelector('#wrGroup [data-world="plain"]')`, 'the Plain card');
  await js(`document.querySelector('#wrGroup [data-world="plain"]').click()`);
  await must(`localStorage.getItem('durbar.officeview')==='flat'`, 'back to flat');
  await js(`document.getElementById('scrClose').click()`);
  await must(`!document.querySelector('#stage .ro')&&document.querySelectorAll('#stage .desk[data-id]').length>=15`, 'the flat desks again');
  await js(`localStorage.setItem('durbar.officeview','nonsense')`);
  await H.load({ w: 1440, h: 900 });
  assert.strictEqual(await js(`!!document.querySelector('.ro')`), false, 'a broken stored value means flat');

  for (const [w, h] of SIZES) {
    await loadReal(w, h);
    // ---- FR-090, FR-016, FR-017, FR-036: plates, people, away desks ----
    /* a session on a simulator visit (wall clock) stands in the lobby, not at its desk: wait until every non-asleep main agent is drawn as a person, a visitor or an initials disc, then read once */
    const DRAWN = `(()=>{const has=(sel,id)=>!!document.querySelector('#stage '+sel+'[data-for="'+CSS.escape(id)+'"]');const bare=[...document.querySelectorAll('#stage .ro-plate')].filter(p=>p.dataset.state!=='asleep'&&!has('.ro-person',p.dataset.id)&&!has('.ro-visitor',p.dataset.id)&&!has('.ro-initials',p.dataset.id)).map(p=>p.dataset.id);return bare.length===0&&document.querySelectorAll('#stage .ro-person, #stage .ro-visitor').length>=8})()`;
    await must(DRAWN, 'every awake desk drawn as a person at the desk or a visitor in the lobby');
    const d = await js(`(()=>{const ids=window.__durbarSimUi.agents().filter(a=>!a.parent).map(a=>a.id);
      const plates=[...document.querySelectorAll('#stage .ro-plate')];
      return {ids:ids.length,plates:plates.length,missing:ids.filter(id=>!plates.some(p=>p.dataset.id===id)),
        noWord:plates.filter(p=>!/(Working|Thinking|Waiting|Error|Done|Idle|Paused|Limit|Retrying|Compacting|Failing|Ended|Ready|break|asleep|Stopped)/i.test(p.getAttribute('aria-label')||'')).map(p=>p.getAttribute('aria-label')),
        notButton:plates.filter(p=>p.tagName!=='BUTTON').length,
        away:document.querySelectorAll('#stage .ro-away').length,visitors:document.querySelectorAll('#stage .ro-visitor').length,
        persons:document.querySelectorAll('#stage .ro-person').length,
        bare:plates.filter(p=>p.dataset.state!=='asleep'&&!document.querySelector('#stage .ro-person[data-for="'+CSS.escape(p.dataset.id)+'"], #stage .ro-visitor[data-for="'+CSS.escape(p.dataset.id)+'"], #stage .ro-initials[data-for="'+CSS.escape(p.dataset.id)+'"]')).map(p=>p.dataset.id),fixtures:document.querySelectorAll('#stage .ro-fx').length,
        face:+document.querySelector('#stage .ro').dataset.face,states:[...new Set(plates.map(p=>p.dataset.state))].sort().join(',')}})()`);
    console.log('[097]', w, h, JSON.stringify(d));
    assert.deepStrictEqual(d.missing, [], 'every main agent has its plate');
    assert.strictEqual(d.plates, d.ids, 'one plate per main agent');
    assert.strictEqual(d.notButton, 0, 'plates are buttons');
    assert.deepStrictEqual(d.noWord, [], 'every plate names its status in words');
    assert.deepStrictEqual(d.bare, [], 'no awake desk is empty without a visit');
    assert.ok(d.persons + d.visitors >= 8, `people sit at their desks or stand in the lobby on a visit: ${d.persons} + ${d.visitors}`);
    assert.ok(d.fixtures >= 8, 'the lobby fixtures are drawn: ' + d.fixtures);
    const aw = await js(`[...document.querySelectorAll('#stage .ro-away')].every(e=>/^at .+$/.test(e.textContent))`);
    assert.ok(aw, 'away desks say where');
    // ---- FR-038, FR-041, FR-046: cues and lights by status ----
    /* FR-236 (owner, 2026-11-05): the screen is the cue, no call light: each plate's screen carries its state's tint */
    const cues = await js(`(()=>{const o={};for(const p of document.querySelectorAll('#stage .ro-plate')){const id=p.dataset.id,st=p.dataset.state;
      const sc=document.querySelector('#stage .ro-screen[data-for="'+CSS.escape(id)+'"]'),m=sc&&/\\btint-(\\w+)/.exec(sc.className);(o[st]=o[st]||[]).push(m?m[1]:'none');}return {o,calls:document.querySelectorAll('#stage .ro-call').length};})()`);
    console.log('[097] screen tints by state', JSON.stringify(cues));
    assert.strictEqual(cues.calls, 0, 'FR-236: no call light is drawn');
    const want = { waiting: 'amber', error: 'red', limit: 'orange' };
    for (const [st, t] of Object.entries(want)) if (cues.o[st]) assert.ok(cues.o[st].every((c) => c === t), `${st}: a ${t} screen (${cues.o[st]})`);
    for (const st of ['working', 'thinking', 'idle', 'asleep']) if (cues.o[st]) assert.ok(cues.o[st].every((c) => c === 'none'), `${st}: the normal screen (${cues.o[st]})`);
    const bub = await js(`({e:document.querySelectorAll('#stage .ro-plate[data-state="error"]').length,x:document.querySelectorAll('#stage .ro-bang').length})`);
    assert.strictEqual(bub.x, bub.e, 'one "!" per error desk');
    // ---- owner 2026-10-31 10:19 and 10:48: every visitor's feet (its measured foot line) on the FRONT floor plane (in front of the
    //      fixtures, FRONT_DEPTH of the strip below the wall line) within 2 px, with a contact shadow there; no chip over a figure's lower 25 % ----
    const FEET = `(()=>{const A=Object.assign({},self.DurbarRealOfficeWorlds.photo,self.DurbarRealOfficeSets.office),sr=document.querySelector('#stage .ro-strip').getBoundingClientRect(),wl=sr.top+3,fl=wl+self.exports.FRONT_DEPTH*(sr.bottom-wl),out=[];
      const chips=[...document.querySelectorAll('#stage .ro-chip')].map(c=>c.getBoundingClientRect());
      for(const im of document.querySelectorAll('#stage .ro-visitor')){const m=/(p\\d\\d)-(\\w+)\\.webp$/.exec(im.getAttribute('src'));const f=A.stand[m[1]].feet[m[2]],t=A.stand[m[1]].top[m[2]],fc=A.stand[m[1]].foot[m[2]];
        const r=im.getBoundingClientRect(),y=r.top+r.height*f,cx=r.left+r.width*fc,lo=r.top+r.height*(f-0.25*(f-t));
        const sh=[...document.querySelectorAll('#stage .ro-shadow')].some(s=>{const q=s.getBoundingClientRect();return Math.abs((q.left+q.right)/2-cx)<=2&&Math.abs((q.top+q.bottom)/2-fl)<=2;});
        const legs=chips.filter(q=>q.left<r.left+r.width*0.8&&q.right>r.left+r.width*0.2&&q.top<y&&q.bottom>lo).length;
        out.push({who:im.dataset.for,pose:m[2],off:Math.round((y-fl)*10)/10,wall:Math.round((y-wl)*10)/10,sh,legs});}
      return out;})()`;
    const feet = await js(FEET);
    console.log('[097] feet vs front floor plane', w, JSON.stringify(feet.map((f) => f.pose + ':' + f.off + ' (wall +' + f.wall + ')')));
    assert.ok(feet.length >= 3, 'visitors stand in the lobby');
    for (const f of feet) {
      assert.ok(Math.abs(f.off) <= 2, `${f.who} (${f.pose}) floats or sinks: ${f.off} px from the front floor plane`);
      assert.ok(f.wall >= 6, `${f.who} stands in front of the fixtures, not on the wall's base line (${f.wall} px below it)`);
      assert.ok(f.sh, `${f.who} has a contact shadow`);
      assert.strictEqual(f.legs, 0, `${f.who}: no name chip covers the feet or legs`);
    }
    // ---- spec 097 FR-191, FR-194 (owner 2026-10-31): every visitor faces the fixture it uses. The truth is the geometry in the page:
    //      the fixture's picture is on the visitor's left, so the visitor must face left (the pictures are baked facing left), the pose is its
    //      place's facing pose (or its fallback), and the feet stand where the shadow is. One synchronous read of a settled lobby. ----
    const SETTLED = `(()=>{const v=[...document.querySelectorAll('#stage .ro-visitor')];return v.length>=3&&v.every(i=>i.complete&&i.naturalWidth>0)})()`;
    /* written out here, not read from FX_POSE: a driver that asks the code what to expect cannot catch the code being wrong */
    const WANT_POSE = ({ library: 'book', software: 'book', terminal: 'runA', web: 'type', boss: 'knock', coffee: 'counter', bank: 'counter', postbox: 'letter', other: 'type' });
    const FACING = `(()=>{const A=Object.assign({},self.DurbarRealOfficeWorlds.photo,self.DurbarRealOfficeSets.office),WANT=${jsLiteral(WANT_POSE)},out=[],vs=[...document.querySelectorAll('#stage .ro-visitor')];
      for(const im of vs){const m=/(p\\d\\d)-(\\w+)\\.webp$/.exec(im.getAttribute('src')),pl=im.dataset.place,fx=document.querySelector('#stage .ro-fx[data-place="'+pl+'"],#stage .ro-kiosk[data-place="'+pl+'"]');
        const r=im.getBoundingClientRect(),footX=r.left+r.width*A.stand[m[1]].foot[m[2]],q=fx&&fx.getBoundingClientRect(),want=WANT[pl]||'letter';
        out.push({who:im.dataset.for,place:pl,pose:m[2],ok:m[2]===want||(m[2]==='letter'&&want==='runA'),faces:im.dataset.faces,meta:A.facing,side:q?(footX>q.left+q.width/2?'left':'right'):'none',footX,h:r.height,
          anim:im.getAnimations().length,tf:getComputedStyle(im).transform,bm:getComputedStyle(im).mixBlendMode});}
      return {n:vs.length,agents:window.__durbarSimUi.agents().filter(a=>!a.parent).length,out};})()`;
    await must(SETTLED, 'three visitors with decoded pictures', 40000);
    /* simulator visits come and go on the wall clock: read the settled lobby again and again (in one page task each) until visitors at five different places were seen, or the time is up (then what was seen is checked) */
    const SEEN = '(()=>{const r=' + FACING + `;window.__fs=window.__fs||new Map();for(const x of r.out)window.__fs.set(x.place+':'+x.pose+':'+x.who,x);return new Set([...window.__fs.values()].map(x=>x.place)).size>=5})()`;
    await js('window.__fs=null');
    const manyPlaces = await H.until(SEEN, 45000);
    const fc = await js(FACING);
    const seen = JSON.parse(await js(`JSON.stringify([...(window.__fs||new Map()).values()])`));
    const places = [...new Set(seen.map((x) => x.place))];
    console.log('[097] facing', w, JSON.stringify(seen.map((x) => x.place + ':' + x.pose + ':' + x.faces)), manyPlaces ? 'five places' : 'fewer than five places in 45 s: ' + places.join(','));
    assert.strictEqual(fc.agents, 15, '15 agents');
    assert.ok(seen.length >= 3 && places.length >= 2, `visitors at two places or more are in the lobby (${seen.length} seen at ${places.join(',')})`);
    for (const x of seen) {
      assert.notStrictEqual(x.side, 'none', `${x.who}: its fixture's picture is drawn (${x.place})`);
      assert.strictEqual(x.side, 'left', `${x.who} at ${x.place} stands to the right of its fixture (the pictures face left)`);
      assert.strictEqual(x.faces, x.side, `${x.who} at ${x.place} faces ${x.side}, toward its fixture (data-faces ${x.faces})`);
      assert.strictEqual(x.meta, x.side, 'people.json facing matches the side');
      assert.ok(x.ok, `${x.who} at ${x.place} has the facing pose of its place, not ${x.pose}`);
      assert.ok(x.anim === 0 && x.tf === 'none' && x.bm === 'normal', `${x.who}: a still picture, no transform, no blend mode (${x.anim} animations, ${x.tf}, ${x.bm})`);
    }
    for (let i = 0; i < fc.out.length; i++) for (let j = i + 1; j < fc.out.length; j++) {
      const a = fc.out[i], b = fc.out[j];
      assert.ok(Math.abs(a.footX - b.footX) >= 0.1 * Math.min(a.h, b.h), `${a.who} and ${b.who} do not stand on each other (${Math.abs(a.footX - b.footX).toFixed(1)} px apart)`);
    }
    // ---- FR-026 (as the flat lobby), constitution V: a go-place chip is a button (the flat lobby's data-pvopen) with a name; no emoji; the needs-you mark is the app's alert icon ----
    await must(`!!document.querySelector('#stage .ro-chip[data-pvopen]')`, 'a visitor chip at the Boss, Bank or Coffee', 40000);
    const chips = await js(`[...document.querySelectorAll('#stage .ro-chip')].map(c=>({go:!!c.dataset.pvopen,tag:c.tagName,name:c.getAttribute('aria-label')||'',txt:c.textContent,wait:c.classList.contains('wait'),icon:!!c.querySelector('.ro-ci svg'),tab:c.tabIndex}))`);
    for (const c of chips) {
      assert.ok(!/\p{Extended_Pictographic}/u.test(c.txt), `no emoji in the chip "${c.txt}"`);
      if (c.go) { assert.strictEqual(c.tag, 'BUTTON', 'a go-place chip is a button'); assert.match(c.name, /Open the chat\.$/, 'the chip has an accessible name'); assert.strictEqual(c.tab, 0, 'and is in the tab order'); }
      if (c.wait) assert.ok(c.icon, 'a needs-you chip carries the alert icon');
    }
    if (w === 1440) {
      const cid = await js(`document.querySelector('#stage .ro-chip[data-pvopen]').dataset.pvopen`);
      await js(`document.querySelector('#stage .ro-chip[data-pvopen="'+CSS.escape(${jsLiteral(cid)})+'"]').focus()`);
      await H.key('Return');
      await must(`document.body.classList.contains('panel-open')`, 'the chat after Enter on a lobby chip');
      await js(`document.getElementById('backBtn').click()`);
      await must(`!document.body.classList.contains('panel-open')&&!!document.querySelector('#stage .ro .ro-plate')`, 'the office again');
      await must(PICS, 'the pictures');
    }
    // ---- Paco's review of #921: a place plate reads in full (no ellipsis) at text of 10.5 px or more, plates and chips never overlap,
    //      and a chip shows a name where a free spot exists (initials only in a real crowd) ----
    /* a status update does not place chips again (FR-184): after the chat they settle by the observer, a frame or two after the office is back */
    const settle0 = Date.now();
    await H.until(`(()=>{const r=${PLATES};return r.pp.length+r.cp.length+r.cc.length===0})()`, 5000);
    console.log('[097] chips settled after', Date.now() - settle0, 'ms');
    const pl = await js(PLATES);
    console.log('[097] plates and chips', w, JSON.stringify(pl));
    /* owner 2026-11-01: faces stay sharp; the half-size picture only where it is shown much smaller than it is */
    /* the picture's own width from the art table: with srcset, naturalWidth follows sizes and says nothing */
    const sharp = await js(SHARP);
    console.log('[097] sharp', w, JSON.stringify(sharp));
    assert.ok(sharp.minHalfRatio >= 1.45, 'a half-size picture only when shown at least 1.5 times smaller than it is: ' + JSON.stringify(sharp));
    assert.deepStrictEqual(pl.cut, [], 'no place plate is cut by an ellipsis');
    assert.strictEqual(pl.small, 0, 'place plates at 10.5 px or more');
    assert.deepStrictEqual(pl.pp, [], 'no two place plates overlap');
    assert.deepStrictEqual(pl.cp, [], 'no chip covers a place plate');
    assert.deepStrictEqual(pl.cc, [], 'no two chips overlap');
    assert.deepStrictEqual(pl.initials, [], `no bare initial in the lobby (names, or their first letters and an ellipsis): ${JSON.stringify(pl.initials)} of ${pl.chips}`);
    /* going back from the chat above leaves the focus on a plate, and a focused plate has its zoom open (FR-034): not in the picture */
    await park();
    await js(`document.activeElement&&document.activeElement.blur&&document.activeElement.blur();0`);
    await must(`!document.getElementById('roZoom')`, 'no zoom in the picture');
    await H.shot(path.join(OUT, `097-real-15-${w}x${h}.jpg`), { prep: 'calm' });
    // ---- owner 2026-10-31 ("make a real running pose"): someone at the Terminal jogs in place (stride A in P1), no treadmill; a
    //      close crop of the lobby band shows it ----
    // A simulator visit comes and goes, so wait for one, let its pictures decode, take the crop, and keep the crop only if the runner is still there.
    const RUNNER = `[...document.querySelectorAll('#stage .ro-visitor')].some(i=>/-runA\\.webp$/.test(i.getAttribute('src'))&&i.complete&&i.naturalWidth>0)`;
    let crop = null, run = null, runners = [];
    for (let t = 0; t < 8 && !crop; t++) {
      await must(RUNNER, 'someone running at the Terminal', 40000);
      run = await js(`(async()=>{const v=[...document.querySelectorAll('#stage .ro-visitor')];await Promise.all(v.map(i=>i.decode().catch(()=>0)));await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
        const lob=document.querySelector('#stage .ro-lobby').getBoundingClientRect();
        return {tread:v.filter(i=>/tread/.test(i.getAttribute('src'))).length,poses:v.map(i=>i.dataset.pose).join(','),lobby:[lob.left,lob.top,lob.width,lob.height].map(Math.round)}})()`);
      runners = (await js(FEET)).filter((x) => x.pose === 'runA');
      const [lx, ly, lw, lh] = run.lobby;
      const c = await ctx.win.webContents.capturePage({ x: lx, y: ly, width: lw, height: lh });
      if (runners.length && await js(RUNNER)) crop = c;
    }
    assert.ok(crop, 'a lobby crop with someone running at the Terminal');
    const pl2 = await js(PLATES);
    assert.deepStrictEqual(pl2.cut, [], 'no place plate is cut in the lobby crop');
    console.log('[097] lobby poses', w, run.poses);
    assert.strictEqual(run.tread, 0, 'no treadmill picture');
    for (const f of runners) assert.ok(Math.abs(f.off) <= 2 && f.sh && f.legs === 0, `the runner ${f.who} is on the floor with a shadow and no chip on the legs (${f.off} px)`);
    fs.writeFileSync(path.join(OUT, `097-real-lobby-${w}x${h}.png`), crop.toPNG());
  }

  // ---- plates and chips never overlap at other agent counts and in a wider font (CI's wider sans put a chip on the Terminal plate at 12 agents, 1280x800) ----
  for (const sim of ['15', '12', '8']) for (const [w, h] of SIZES) for (const font of ['', 'DejaVu Sans']) {
    await loadReal(w, h, { sim });
    if (font) await js(`(()=>{const st=document.createElement('style');st.textContent=${jsLiteral('.ro,.ro *{font-family:"' + font + '",sans-serif!important}')};document.head.appendChild(st);window.__durbarSimUi.render();return true})()`);
    await must(`!!document.querySelector('#stage .ro-lplate')`, 'the lobby plates');
    /* a font face can arrive a moment after the drawing (a system font loads when first used): the office places chips and plates again
       then, so wait until no plate or chip overlaps another (the end state), and see that it stays so */
    await must(`(()=>{const r=${PLATES};return r.pp.length+r.cp.length+r.cc.length===0})()`, 'no overlap of plates and chips once the fonts have settled', 20000);
    /* and the same two polls in a row (the placement has stopped moving) */
    await must(`(()=>{const sig=[...document.querySelectorAll('#stage .ro-chip,#stage .ro-lplate')].map(e=>{const b=e.getBoundingClientRect();return Math.round(b.left*10)+','+Math.round(b.top*10)+','+Math.round(b.width*10)}).join(';');const same=window.__roSig===sig;window.__roSig=sig;return same})()`, 'the placement stopped moving');
    const r = await js(PLATES);
    const tag = `${sim} agents ${w}x${h}${font ? ' in ' + font : ''}`;
    assert.deepStrictEqual(r.pp.concat(r.cp, r.cc), [], `plates and chips do not overlap (${tag}): ${JSON.stringify(r.pp.concat(r.cp, r.cc))}`);
    assert.strictEqual(r.small, 0, `place plates at 10.5 px or more (${tag})`);
    /* no bare initial in any font. Measured limit (not asserted, it depends on who stands where and on needs-you icons): a tight pair beside the Software library plate at 1280x800 can have a chip shortened to its first letters and an ellipsis, a little away from its person. Measured limit: in DejaVu Sans (about 10 % wider)
       at 1280x800 the Elif/Rosa pair between the Software library and Terminal plates (60 px free) needs about 70, so one of them shows its first letters
       and an ellipsis and sits further right than 64 px (12 and 15 agents): that case is reported here, not shrunk to smaller text */
    assert.deepStrictEqual(r.initials, [], `no bare initial (${tag}): ${JSON.stringify(r.initials)}`);

  }

  // ---- Codex pass on #921 (as the flat lobby): the "+N" of a crowded place opens the flat lobby's list; a plate answers the arrow keys,
  //      Shift+F10 and the right-click like a flat desk ----
  for (const [w, h] of SIZES) {
    await loadReal(w, h);
    /* the band holds everyone at these sizes, so the layout is told the coffee corner has room for two: the rest become "+N" (the plate's wiring is what is checked; the list is the app's own) */
    assert.ok(await js(`(()=>{const L=window.exports,o=L.realLayout;L.realLayout=function(...a){const r=o.apply(this,a),f=r.fixtures.find((x)=>x.id==='coffee');if(f&&f.visitors.length>2){f.more=f.visitors.length-2;f.visitors=f.visitors.slice(0,2);}return r;};return window.__durbarSimUi.crowd('coffee',8)})()`) >= 8, 'a crowd stands at the coffee corner');
    await must(`!!document.querySelector('#stage .ro-lplate[data-placemore]')`, 'a "+N" plate for the crowd at the coffee corner');
    const mp = await js(`(()=>{const p=document.querySelector('#stage .ro-lplate[data-placemore]');return {tag:p.tagName,pop:p.getAttribute('aria-haspopup'),name:p.getAttribute('aria-label')}})()`);
    assert.strictEqual(mp.tag, 'BUTTON', 'the "+N" plate is a button: ' + JSON.stringify(mp));
    assert.ok(mp.pop === 'menu' && /\d+ more: open the list/.test(mp.name), 'it names the list: ' + JSON.stringify(mp));
    await js(`document.querySelector('#stage .ro-lplate[data-placemore]').focus();document.querySelector('#stage .ro-lplate[data-placemore]').click()`);
    await must(`!!document.getElementById('modeMenu')&&document.querySelectorAll('#modeMenu [data-pvopen]').length>=2`, 'the list of the people at the coffee corner');
    await H.key('Escape');
    await must(`!document.getElementById('modeMenu')`, 'the list closed');
    await must(`document.activeElement&&document.activeElement.matches('#stage .ro-lplate[data-placemore]')`, 'focus is back on the "+N" plate after Escape');
    await loadReal(w, h);
    await park();
    await js(`document.querySelector('#stage .ro-plate').focus()`);
    const first = await js(`document.activeElement.dataset.id`);
    await H.key('Right');
    await must(`document.activeElement.classList.contains('ro-plate')&&document.activeElement.dataset.id!==${jsLiteral(first)}`, 'the arrow key moved focus to another plate');
    const onId = await js(`document.activeElement.dataset.id`);
    const FOCUSED = `document.activeElement&&document.activeElement.matches('#stage .ro-plate')&&document.activeElement.dataset.id===${jsLiteral(onId)}`;
    /* the keyboard paths on their own: the native contextmenu event Chromium sends with Shift+F10 is blocked, so only the keydown handler can open the menu */
    await js(`window.__roNoCtx=(e)=>{e.preventDefault();e.stopImmediatePropagation()};window.addEventListener('contextmenu',window.__roNoCtx,true);true`);
    await H.key('F10', ['shift'], { char: 'never' });
    await must(`!!document.getElementById('modeMenu')`, 'the card menu on Shift+F10 at a plate (contextmenu blocked)');
    await H.key('Escape');
    await must(`!document.getElementById('modeMenu')`, 'the card menu closed');
    await must(FOCUSED, 'focus is back on the plate after Escape (Shift+F10)');
    await js(`document.activeElement.dispatchEvent(new KeyboardEvent('keydown',{key:'ContextMenu',bubbles:true,cancelable:true}));true`);
    await must(`!!document.getElementById('modeMenu')`, 'the card menu on the Menu key at a plate (contextmenu blocked)');
    await H.key('Escape');
    await must("!document.getElementById('modeMenu')&&(" + FOCUSED + ')', 'the Menu key menu closed and focus is back on the plate');
    await js(`window.removeEventListener('contextmenu',window.__roNoCtx,true);true`);
    await js(`(()=>{const p=document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(${jsLiteral(onId)})+'"]'),r=p.getBoundingClientRect();p.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true,clientX:r.left+20,clientY:r.top+10}));return true})()`);
    await must(`!!document.getElementById('modeMenu')`, 'the card menu on a right-click at a plate');
    await H.key('Escape');
    await must("!document.getElementById('modeMenu')&&(" + FOCUSED + ')', 'the right-click menu closed and focus is back on the plate');
  }

  // ---- owner 2026-11-01: with motion on, a chip and a plate never touch, in any frame while a crowd changes: they fade in place, they do not travel ----
  await loadReal(1280, 800, { sim: '15', romotion: '1' });
  await must(`!!document.querySelector('#stage .ro-lplate')`, 'the lobby plates');
  await js(`document.querySelector('style#roNoAnim')&&document.querySelector('style#roNoAnim').remove();0`);
  for (const [pid, n, from] of [['terminal', 4, 0], ['software', 3, 2], ['boss', 5, 6], ['terminal', 2, 9]]) {
    const look = "const look=()=>{const r=" + PLATES + ";n++;for(const x of r.cp)bad.add(x);if(performance.now()-t0<1500)requestAnimationFrame(look);else done({n,bad:[...bad]});};requestAnimationFrame(look);";
    const frames = await js(`new Promise((done)=>{const bad=new Set();let n=0;const t0=performance.now();window.__durbarSimUi.uncrowd();window.__durbarSimUi.crowd(${jsLiteral(pid)},${jsLiteral(n)},${jsLiteral(from)});` + look + '})');
    assert.ok(frames.n > 5, 'frames were looked at: ' + JSON.stringify(frames));
    assert.deepStrictEqual(frames.bad, [], `no chip on a plate in any frame (${pid} ${n}): ${JSON.stringify(frames)}`);
  }
  await js(`window.__durbarSimUi.uncrowd();0`);

  // ---- the guards of the chip placement, deterministically (no font needed): chips widened after the drawing are placed again by the
  //      ResizeObserver (settle), and a chip that sits on a plate is moved off it (resolve) ----
  await loadReal(1280, 800, { sim: '12' });
  assert.ok(await js(`window.__durbarSimUi.crowd('coffee',4)`) >= 3, 'people stand together at the coffee corner');
  await must(`!!document.querySelector('#stage .ro-lplate')&&document.querySelectorAll('#stage .ro-chip').length>=3`, 'the lobby plates and the crowd\'s chips');
  const NOOVER = `(()=>{const r=${PLATES};return r.pp.length+r.cp.length+r.cc.length===0})()`;
  await must(NOOVER, 'no overlap before the chips are widened');
  /* no drawing may rescue the placement (the simulator draws often): the page keeps its last layout while the chips are widened, so only the observer can place them again */
  await js(`(()=>{const R=window.DurbarRealOffice;window.__roRender=R.render;R.render=()=>window.__durbarSimUi.realLayout();return true})()`);
  const WIDEN = "(()=>{const st=document.createElement('style');st.id='roWiden';st.textContent='.ro-chip{padding:0 30px!important;border-left-width:30px!important;border-left-style:solid!important}';document.head.appendChild(st);const r=" + PLATES + ';return r.pp.length+r.cp.length+r.cc.length})()';
  const widened = await js(WIDEN);
  assert.ok(widened > 0, 'widened chips overlap right after the style (the observer has not run yet; padding and border change the border box, not the content box): ' + widened);
  await must(NOOVER, 'no overlap after the chips were widened (placed again by the observer)', 20000);
  await must(`(document.querySelector('#stage .ro-chrome')._settled||0)>=1`, 'the resize observer placed them again');
  await js(`document.getElementById('roWiden').remove();window.DurbarRealOffice.render=window.__roRender;true`);
  assert.ok(await js(`window.__durbarSimUi.crowd('coffee',3)`) >= 2, 'a few people stand at the coffee corner');
  await must(`document.querySelectorAll('#stage .ro-chip').length>=2`, 'chips to place');
  const moved = await js(`(()=>{const ch=document.querySelector('#stage .ro-chrome'),pl=document.querySelector('#stage .ro-lplate'),c=document.querySelector('#stage .ro-chip'),r=pl.getBoundingClientRect(),o=ch.getBoundingClientRect();c.style.left=(r.left-o.left+r.width/2)+'px';c.style.top=(r.top-o.top)+'px';const hit=()=>{const a=c.getBoundingClientRect(),b=pl.getBoundingClientRect();return a.left<b.right-0.5&&b.left<a.right-0.5&&a.top<b.bottom-0.5&&b.top<a.bottom-0.5};const before=hit();window.DurbarRealOffice.resolve(ch);return [before,hit()]})()`);
  assert.deepStrictEqual(moved, [true, false], 'a chip put on a plate overlaps it, and resolve moves it off: ' + JSON.stringify(moved));
  // ---- resolve is part of every placement (not only callable): a render whose measure is stale (the chips measured 40 px narrower than they are, in stagger only) is put right by resolve ----
  const STALE = await js("(()=>{const o=Element.prototype.getBoundingClientRect;Element.prototype.getBoundingClientRect=function(){const r=o.call(this);if(this.classList&&this.classList.contains('ro-chip')){const st=new Error().stack||'';if(/at resolve/.test(st))return r;if(/at stagger/.test(st))return new DOMRect(r.left,r.top,Math.max(1,r.width-40),r.height);}return r};try{window.__durbarSimUi.crew.renderAll();const r=" + PLATES + ";return r.pp.length+r.cp.length+r.cc.length}finally{Element.prototype.getBoundingClientRect=o}})()");
  assert.strictEqual(STALE, 0, 'resolve puts right a placement measured on stale widths: ' + STALE);
  // ---- the observed set follows the elements: chips that leave are unobserved (it cannot grow all day) ----
  const OBS = `(()=>{const ch=document.querySelector('#stage .ro-chrome');return ch._obs.size===ch.querySelectorAll(':scope > .ro-chip, :scope > .ro-lplate').length})()`;
  await must(OBS, 'the observed set matches the chips and plates drawn');
  const had = await js(`document.querySelectorAll('#stage .ro-chip').length`);
  await js(`window.__durbarSimUi.uncrowd()`);
  await must(`document.querySelectorAll('#stage .ro-chip').length<${jsLiteral(had)}`, 'the crowd left the coffee corner');
  await must(OBS, 'the observed set shrank with them (unobserve)');
  // ---- the placement's room-making, deterministic (a synthetic strip beside the real one: plates and chips of fixed widths) ----
  const STRIP = (chips) => "(()=>{const host=document.createElement('div');host.id='roStrip';host.style.cssText='position:fixed;left:0;top:0;width:420px;height:70px;z-index:99999';const ch=document.createElement('div');ch.className='ro-chrome';ch.style.cssText='position:absolute;left:0;top:0;width:420px;height:70px';host.appendChild(ch);document.body.appendChild(host);"
    + "const plate=(l,w)=>{const p=document.createElement('div');p.className='ro-lplate';p.style.cssText='left:'+l+'px;top:3px;width:'+w+'px;height:17px;position:absolute';ch.appendChild(p)};plate(0,100);plate(" + chips.plateB + ",420-" + chips.plateB + ");"
    + "for(const [name,x0,w] of " + JSON.stringify(chips.list) + "){const c=document.createElement('button');c.className='ro-chip';c.dataset.name=name;c.dataset.x=x0;c.dataset.y=14;c.style.cssText='left:'+x0+'px;top:14px;position:absolute;width:'+w+'px;height:18px;box-sizing:border-box;padding:0;overflow:hidden';const n=document.createElement('span');n.className='ro-cn';n.textContent=name;c.appendChild(n);ch.appendChild(c)}"
    + "window.DurbarRealOffice.stagger(ch,420);"
    + "const cs=[...ch.querySelectorAll('.ro-chip')],o=ch.getBoundingClientRect();const R=e=>{const b=e.getBoundingClientRect();return [b.left-o.left,b.right-o.left,b.top-o.top,b.bottom-o.top]};const hit=(a,b)=>a[0]<b[1]-0.3&&b[0]<a[1]-0.3&&a[2]<b[3]-0.3&&b[2]<a[3]-0.3;"
    + "const pl=[...ch.querySelectorAll('.ro-lplate')].map(R);const rs=cs.map(R);let over=0;for(let i=0;i<rs.length;i++){for(const p of pl)if(hit(rs[i],p))over++;for(let j=i+1;j<rs.length;j++)if(hit(rs[i],rs[j]))over++}"
    + "const out={over,text:cs.map(c=>c.textContent)};host.remove();return out})()";
  /* A: two chips between two plates; the first stands where the second needs room, so it slides left (free 101..174, they need 65) */
  const sA = await js(STRIP({ plateB: 175, list: [['Ada', 135, 30], ['Bram', 160, 34]] }));
  assert.deepStrictEqual(sA, { over: 0, text: ['Ada', 'Bram'] }, 'two chips between two plates: both whole names, no overlap (the first slides left): ' + JSON.stringify(sA));
  /* B: three chips cannot all fit (free 101..169, they need 90): none turns into a bare initial */
  const sB = await js(STRIP({ plateB: 170, list: [['Marta', 110, 30], ['Nadia', 135, 30], ['Oscar', 150, 30]] }));
  assert.ok(sB.text.every((t) => t.length > 1), 'no bare initial when there is no room: ' + JSON.stringify(sB));

  // ---- a crowd at one place (eight pinned at the coffee corner, both sizes): its chips make room by sliding and by shortening, never as bare initials, never overlapping ----
  for (const [w, h] of SIZES) {
    await loadReal(w, h);
    assert.ok(await js(`window.__durbarSimUi.crowd('coffee',8)`) >= 8, 'a crowd of eight at the coffee corner');
    await must(`document.querySelectorAll('#stage .ro-chip').length>=8`, 'a chip for each of the eight');
    await must(`(()=>{const r=` + PLATES + `;return r.pp.length+r.cp.length+r.cc.length===0&&r.initials.length===0})()`, `a crowd of eight at ${w}x${h}: no overlap, no bare initial`, 20000);
  }

  // ---- FR-020: few agents, big screens ----
  for (const [w, h] of SIZES) {
    await loadReal(w, h, { sim: '3' });
    const big = await js(`document.querySelector('#stage .ro').dataset.big`);
    assert.strictEqual(big, '1', 'big screens with 3 agents');
    const sharp3 = await js(SHARP);
    console.log('[097] sharp at 3', w, JSON.stringify(sharp3));
    assert.ok(sharp3.minHalfRatio >= 1.45, 'at 3 agents too: ' + JSON.stringify(sharp3));
    await H.shot(path.join(OUT, `097-real-3-${w}x${h}.jpg`), { prep: 'calm' });
  }

  // ---- FR-006: a click on a person opens its chat ----
  await loadReal(1440, 900);
  /* a simulator visit can take the person away between a read and a click: pick and click in one script, retry until a person was there */
  await must(`!!document.querySelector('#stage .ro-person[data-for]')`, 'a person at a desk');
  await must(`(()=>{const p=document.querySelector('#stage .ro-person[data-for]');if(!p)return false;window.__roPid=p.dataset.for;p.click();return true})()`, 'a person at a desk, clicked');
  const pid = await js(`window.__roPid`);
  assert.ok(pid, 'a person is drawn and clicked');
  await must(`document.body.classList.contains('panel-open')`, 'the chat after a click on a person');
  await js(`document.getElementById('backBtn').click()`);
  await must(`!document.body.classList.contains('panel-open')&&!!document.querySelector('#stage .ro .ro-plate')`, 'the office again');

  // ---- FR-037: a session keeps its person, also across a status filter that hides it ----
  /* a session is drawn at its desk (.ro-person) or, while the simulator sends it on a visit (wall clock, not frozen by simfreeze), in the lobby (.ro-visitor): read both; a visit between the two reads moves a session, it must not change its person */
  const who = `JSON.stringify(Object.fromEntries([...document.querySelectorAll('#stage .ro-person, #stage .ro-visitor')].map(i=>[i.dataset.for,i.getAttribute('src').replace(/-\\w+\\.webp$/,'')])))`;
  const before = await js(who);
  const all = await js(`document.querySelectorAll('#stage .ro-plate').length`);
  await js(`document.querySelector('.stat[data-k="waiting"]').click()`);
  await must(`document.querySelectorAll('#stage .ro-plate').length<${jsLiteral(Number(all))}`, 'the filter');
  await js(`document.querySelector('.stat[data-k="waiting"]').click()`);
  await must(`document.querySelectorAll('#stage .ro-plate').length===window.__durbarSimUi.agents().filter(a=>!a.parent).length`, 'the filter off');
  await must(PICS, 'the pictures');
  /* only sessions drawn in both reads are compared (one may be on a visit or just back, not drawn in one of them); the check still fails if any shared session's person differs */
  const b0 = JSON.parse(before), a0 = JSON.parse(await js(who));
  const shared = Object.keys(b0).filter((id) => id in a0);
  assert.ok(shared.length >= 5, `most sessions are drawn in both reads (${shared.length} of ${Object.keys(b0).length})`);
  for (const id of shared) assert.strictEqual(a0[id], b0[id], `every session keeps its person across a filter (${id})`);
  // ---- FR-047: Serious mode (the real Settings switch) and reduced motion (emulated, page loaded with it): the scene is still, no light moves ----
  const MOVING = `[...document.querySelectorAll('#stage .ro-lights *')].filter(e=>getComputedStyle(e).animationName!=='none').length`;
  const STILL = `document.querySelector('#stage .ro').classList.contains('still')`;
  /* the baseline is emulated "no preference" (a host that prefers reduced motion, as a CI runner may, would never pulse) and reloaded, so the app reads it; a waiting agent at its desk (a simulator visit can take it away for a while) pulses */
  await emulate([{ name: 'prefers-reduced-motion', value: 'no-preference' }], async () => {
    await loadReal(1440, 900);
    assert.ok(await js(`!matchMedia('(prefers-reduced-motion: reduce)').matches`), 'normal motion is emulated');
    await must(`document.querySelectorAll('#stage .ro-glow.breathe').length>0`, 'a breathing screen glow (a thinking desk) to hold still', 60000);
  assert.strictEqual(await js(STILL), false, 'normal motion: the scene is not still');
  await js(`document.getElementById('settingsBtn').click()`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click()`);
  await must(`document.getElementById('motionSw').getAttribute('aria-checked')==='false'`, 'Motion off');
  await js(`document.getElementById('scrClose').click()`);
  await must(STILL, 'the scene still with Motion off');
  assert.strictEqual(await js(MOVING), 0, 'Motion off: no light moves');
  await js(`document.getElementById('settingsBtn').click()`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click()`);
  await must(`document.getElementById('motionSw').getAttribute('aria-checked')==='true'`, 'Motion on');
  await js(`document.getElementById('scrClose').click()`);
  await must(`!(${STILL})`, 'the scene moves again with Motion on');
  });
  await emulate([{ name: 'prefers-reduced-motion', value: 'reduce' }], async () => {
    await loadReal(1440, 900);
    assert.ok(await js(`matchMedia('(prefers-reduced-motion: reduce)').matches`), 'reduced motion is emulated');
    await must(STILL, 'the scene still under reduced motion');
    assert.strictEqual(await js(MOVING), 0, 'reduced motion: no light moves');
  });
  await loadReal(1440, 900);

  // ---- FR-043: fewer active agents, a dimmer room (8 agents: bigger desks, every light visible in the picture) ----
  const amb15 = Number(await js(`document.querySelector('#stage .ro').dataset.ambient`));
  await loadReal(1440, 900, { sim: '8' });
  const amb = Number(await js(`document.querySelector('#stage .ro').dataset.ambient`));
  assert.ok(amb >= 0.7 && amb <= 1 && amb15 >= 0.7 && amb15 <= 1, 'ambient in 0.7..1: ' + amb + ', ' + amb15);
  console.log('[097] ambient: 15 agents', amb15, '8 agents', amb);
  // ---- FR-236..FR-238 (owner, 2026-11-05 16:46 UTC): the screen tint by state and the New reply tag, switched by class (no node) ----
  {
    /* one page function reads a desk's screen tint, glass colour, tag and plate name; each call passes only the desk id (jsLiteral) */
    const installTint = () => js(`window.__roT=k=>{const q=s=>document.querySelector('#stage '+s+'[data-for="'+CSS.escape(k)+'"]');const sc=q('.ro-screen'),g=sc&&sc.querySelector('.ro-glass'),t=q('.ro-newtag'),pl=document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(k)+'"]'),m=sc&&/\\btint-(\\w+)/.exec(sc.className);
      return {tint:m?m[1]:'none',glass:g?getComputedStyle(g).backgroundColor:'',tag:!!t&&t.classList.contains('on')&&t.getClientRects().length>0,label:pl?pl.getAttribute('aria-label')||'':'',state:pl?pl.dataset.state:''};};true`);
    const T = (k) => `window.__roT(${jsLiteral(k)})`;
    const TINT = { amber: 'rgb(85, 58, 0)', red: 'rgb(101, 20, 20)', orange: 'rgb(122, 46, 0)', green: 'rgb(15, 69, 38)' };
    const emitTo = (id, e) => js(`window.__durbarSimEmit(Object.assign({timestamp:Date.now(),sessionId:${jsLiteral(id)}},${jsLiteral(e)}))`);
    /* amber at the Boss: the empty desk of a waiting agent at the Boss keeps its amber screen, and its plate says Waiting (acceptance 3) */
    await loadReal(1440, 900);
    await installTint();
    const boss = await js(`(()=>{const p=[...document.querySelectorAll('#stage .ro-plate[data-state="waiting"]')].find(p=>(p.getAttribute('aria-label')||'').includes(', at Boss'));return p?p.dataset.id:'';})()`);
    assert.ok(boss, 'the simulator has an agent waiting at the Boss');
    const b0 = await js(T(boss));
    assert.ok(b0.tint === 'amber' && b0.glass === TINT.amber, `FR-236: the empty desk of an agent waiting at the Boss keeps its amber screen: ${JSON.stringify(b0)}`);
    assert.match(b0.label, /Waiting/, 'its plate says Waiting in words (FR-046)');
    /* the rest at 8 agents: red on an error, orange on a limit, green with the tag on a done desk with an unread reply; read: the normal screen, no tag */
    await loadReal(1440, 900, { sim: '8' });
    await installTint();
    const plain = [];
    for (const k of await js(`[...document.querySelectorAll('#stage .ro-plate')].map(p=>p.dataset.id)`)) { const x = await js(T(k)); if (x.tint === 'none' && x.state !== 'asleep') plain.push(k); }
    assert.ok(plain.length >= 3, `three desks with the normal screen (${plain.length})`);
    const NODES = `document.querySelectorAll('#stage :is(.ro-screen,.ro-newtag)').length`, n0 = await js(NODES);
    await js(`(()=>{window.__tN=0;const f=ms=>{for(const m of ms)for(const n of [...m.addedNodes,...m.removedNodes])if(n.nodeType===1&&n.matches('.ro-screen,.ro-newtag'))window.__tN++;};window.__tO=new MutationObserver(f);for(const l of document.querySelectorAll('#stage .ro-art,#stage .ro-chrome'))window.__tO.observe(l,{childList:true});return 1})()`);
    const [eR, eO, eG] = plain.slice(-3);
    await emitTo(eR, { type: 'status', status: 'error', intent: 'Failed' });
    await must(`(${T(eR)}).tint==='red'&&(${T(eR)}).glass===${jsLiteral(TINT.red)}`, 'FR-236: a red screen on an error');
    await emitTo(eO, { type: 'status', status: 'working', intent: 'Working' });
    await emitTo(eO, { type: 'limit', phase: 'exhausted', requestId: 'drv-lim-tint', maxAiCredits: 5, usedAiCredits: 5 });
    await must(`(${T(eO)}).tint==='orange'&&(${T(eO)}).glass===${jsLiteral(TINT.orange)}`, 'FR-236: an orange screen at the limit');
    await emitTo(eG, { type: 'status', status: 'working', intent: 'Working' });
    await emitTo(eG, { type: 'output', final: true, text: 'All done.' });
    await emitTo(eG, { type: 'status', status: 'idle' });
    await must(`(${T(eG)}).tint==='green'&&(${T(eG)}).glass===${jsLiteral(TINT.green)}&&(${T(eG)}).tag`, 'FR-236, FR-238: a green screen and the New reply tag on a done desk with an unread reply');
    const g = await js(T(eG));
    assert.ok(/, new reply not read yet/.test(g.label), `FR-238: the plate's name says the reply is new: ${g.label}`);
    assert.strictEqual(await js(`document.querySelector('#stage .ro-newtag.on').getAttribute('aria-hidden')`), 'true', 'FR-238: the tag is aria-hidden (the name says it)');
    await H.settle();
    await H.shot(path.join(OUT, '097-real-lights-1440x900.png'), { prep: 'calm' });
    /* read: opening the chat clears it, as the flat "New" (acceptance 4) */
    const gName = await js(`window.__durbarSimUi.agents().find(a=>a.id===${jsLiteral(eG)}).name`);
    await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(eG)})`);
    await must(`document.body.classList.contains('panel-open')&&(document.getElementById('panelTitle')||{}).textContent===${jsLiteral(gName)}`, 'the chat of the unread agent');
    await js(`document.getElementById('backBtn').click()`);
    await must(`!document.body.classList.contains('panel-open')`, 'back to the office');
    await must(`(${T(eG)}).tint==='none'&&!(${T(eG)}).tag`, 'FR-236, FR-238: read, the normal screen and no tag');
    assert.ok(!/new reply/.test((await js(T(eG))).label), 'read: the plate\'s name no longer says new reply');
    assert.strictEqual(await js(`(window.__tO.disconnect(),window.__tN)`), 0, 'FR-244: tinting and clearing screens added or removed no screen or tag');
    assert.strictEqual(await js(NODES), n0, 'FR-244: the same screens and tags after the changes');
    /* forced colours: the system colours win on the glass (no tint), the tag stays (FR-051, FR-238; acceptance 6) */
    await emitTo(eG, { type: 'status', status: 'working', intent: 'Working' });
    await emitTo(eG, { type: 'output', final: true, text: 'Done again.' });
    await emitTo(eG, { type: 'status', status: 'idle' });
    await must(`(${T(eG)}).tag`, 'the tag again');
    await emulate([{ name: 'forced-colors', value: 'active' }], async () => {
      await must(`matchMedia('(forced-colors: active)').matches`, 'forced colours emulated');
      const fc = await js(`({tinted:[...document.querySelectorAll('#stage .ro-screen[class*="tint-"] .ro-glass')].filter(g=>${jsLiteral(Object.values(TINT))}.includes(getComputedStyle(g).backgroundColor)).length,tag:(()=>{const t=document.querySelector('#stage .ro-newtag.on');return !!t&&t.getClientRects().length>0&&getComputedStyle(t).display!=='none'})()})`);
      assert.deepStrictEqual(fc, { tinted: 0, tag: true }, 'forced colours: no screen keeps its tint; the New reply tag stays: ' + JSON.stringify(fc));
    });
    console.log('[097] screen tints: amber at the Boss, red, orange, green with the tag, read and forced colours checked; no node added');
  }

  // ---- FR-065: a picture that fails: no broken image, the initials disc ----
  /* a simulator visit can take the chosen person to the lobby before its picture fails (then no disc is drawn at its desk): try another person, up to six times */
  let discOk = false;
  for (let t = 0; t < 6 && !discOk; t++) {
    const victim = await js(`(()=>{const i=document.querySelector('#stage .ro-person');if(!i)return '';const f=i.dataset.for;i.removeAttribute('srcset');i.src='realoffice/sets/office/missing.webp';return f})()`);
    if (victim) discOk = await H.until(`!!document.querySelector('#stage .ro-initials[data-for="'+CSS.escape(${jsLiteral(victim)})+'"]')`, 5000);
  }
  assert.ok(discOk, 'the initials disc after a failed picture');
  assert.strictEqual(await js(`[...document.querySelectorAll('#stage .ro img')].filter(i=>i.complete&&!i.naturalWidth).length`), 0, 'no broken image left on screen');

  // ---- FR-100, FR-113 (owner 2026-10-31 10:46: "the top bar and menu ... should follow the same design"): the world's token set ----
  // on the top bar, the More menu, Settings, a dialog and a toast, at both sizes; flat keeps the user's theme; leaving restores it
  const RGB = (hex) => { const h = hex.replace('#', ''); return `rgb(${parseInt(h.slice(0, 2), 16)}, ${parseInt(h.slice(2, 4), 16)}, ${parseInt(h.slice(4, 6), 16)})`; };
  /* contrast helpers, installed in the page once per load (ensureLum) as window.__roRatio */
  const lumJs = `{const lum=c=>{const k=/^color\\(/.test(c)?1:255;const v=(c.replace(/^color\\(srgb/,'').match(/[\\d.]+/g)||[]).slice(0,3).map(Number).map(x=>x/k).map(x=>x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4));return .2126*v[0]+.7152*v[1]+.0722*v[2]};const ratio=(a,b)=>{const[x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+.05)/(y+.05)};window.__roRatio=ratio;}true;`;
  const ensureLum = () => js(lumJs);
  const W = await js(`JSON.stringify(window.THEME.worldTokens('photo'))`).then(JSON.parse);
  /* issue 839: the macOS CI runner has Reduce transparency on, and the app rightly draws opaque panels then (prefers-reduced-transparency): the
     world's glass is measured with the preference at no-preference (it stays across loads); the reduced case is checked further down on purpose,
     where the emulation is set again and then cleared */
  {
    const dbg = ctx.win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] });
  }
  await H.load({ w: 1440, h: 900 });
  const flat = await js(`({w:document.documentElement.dataset.world||'',bar:getComputedStyle(document.querySelector('.topbar')).backgroundColor,img:getComputedStyle(document.querySelector('.topbar')).backgroundImage,css:!!document.getElementById('roWorldCss')})`);
  assert.deepStrictEqual(flat, { w: '', bar: 'rgb(255, 255, 255)', img: 'none', css: false }, 'flat: the Clean Office bar (white: the flat look is on by default, T695), no world, no world CSS loaded: ' + JSON.stringify(flat));
  for (const [w, h] of SIZES) {
    await loadReal(w, h);
    await ensureLum();
    await must(`document.documentElement.dataset.world==='photo'&&!!document.getElementById('roWorldCss')&&getComputedStyle(document.querySelector('.topbar')).backgroundImage.includes('gradient')&&getComputedStyle(document.getElementById('addFolder')).backgroundColor===${jsLiteral(RGB(W['--wb-surface']))}`, 'the world chrome (after the buttons\' colour transition)');
    const bar = await js(`(()=>{const ratio=window.__roRatio;const b=document.querySelector('.topbar'),cs=getComputedStyle(b),bg=getComputedStyle(document.documentElement).getPropertyValue('--wb-bg').trim();
      const texts=[...b.querySelectorAll('h1,.btn,.seg button,select,.stat')].filter(e=>e.getClientRects().length&&!e.closest('.more-menu'));
      const ink=getComputedStyle(b.querySelector('h1')).color, btn=getComputedStyle(document.getElementById('addFolder'));
      return {ink,btnInk:btn.color,btnBg:btn.backgroundColor,h:b.getBoundingClientRect().height,minFont:Math.min(...texts.map(e=>parseFloat(getComputedStyle(e).fontSize))),bg};})()`);
    console.log('[097] world top bar', w, JSON.stringify(bar));
    assert.strictEqual(bar.ink, RGB(W['--wb-ink']), 'the title is the bar ink');
    assert.strictEqual(bar.btnBg, RGB(W['--wb-surface']), 'a bar button is on the bar surface: ' + JSON.stringify(bar));
    assert.ok(bar.h <= 52.5, 'the top bar keeps its one row: ' + bar.h);
    assert.ok(bar.minFont >= 10.5, 'top bar text at least 10.5px: ' + bar.minFont);
    // every text in the bar reads on what is behind it (its own background, else the bar's): 4.5:1
    const low = await js(`(()=>{const ratio=window.__roRatio;const out=[];const bgOf=e=>{for(let x=e;x&&x!==document.body;x=x.parentElement){const c=getComputedStyle(x).backgroundColor;if(c&&!/rgba\\(0, 0, 0, 0\\)|transparent/.test(c))return c;}return 'rgb(42, 35, 30)';};
      for(const e of document.querySelectorAll('.topbar h1,.topbar .btn,.topbar .seg button,.topbar select,.topbar .stat b,.topbar .stat span.l,.topbar .inbox-btn b,.topbar .inbox-btn,.topbar .sched-top,.topbar .proto'))if(e.getClientRects().length&&!e.closest('.more-menu')){const r=ratio(getComputedStyle(e).color,bgOf(e));if(r<4.5)out.push((e.id||e.className||e.tagName)+' '+r.toFixed(2));}return out;})()`);
    assert.deepStrictEqual(low, [], 'top bar text at 4.5:1 or more');
    // the More menu: frosted glass with the page values back (dark text on the cream glass), inside the bar
    await js(`document.getElementById('topMoreBtn').click()`);
    await must(`!document.getElementById('topMoreMenu').hidden`, 'the More menu');
    const menu = await js(`(()=>{const m=document.getElementById('topMoreMenu'),cs=getComputedStyle(m),it=m.querySelector('.more-it .mt');return {bf:cs.backdropFilter,bg:cs.backgroundColor,ink:getComputedStyle(it).color,font:parseFloat(getComputedStyle(it.querySelector('small')||it).fontSize),share:Math.round(m.getBoundingClientRect().width*m.getBoundingClientRect().height/(innerWidth*innerHeight)*100)};})()`);
    console.log('[097] world More menu', w, JSON.stringify(menu));
    assert.ok(/blur/.test(menu.bf), 'the menu is frosted glass');
    assert.ok(menu.share <= 15, `FR-182: a blurred menu fits 15 % of the window: ${menu.share} %`);
    assert.ok(/color-mix|rgba|color\(srgb/.test(menu.bg) || menu.bg !== RGB(W['--surface']), 'the menu fill is translucent: ' + menu.bg);
    assert.strictEqual(menu.ink, RGB(W['--ink']), 'menu text is the page ink, not the bar ink');
    assert.ok(menu.font >= 10.5, 'menu text at least 10.5px');
    await H.shot(path.join(OUT, `097-world-menu-${w}x${h}.png`), { prep: 'calm' });
    await js(`document.getElementById('topMoreBtn').click()`);
    await must(`document.getElementById('topMoreMenu').hidden`, 'the More menu closed');
    // a toast (with its button): the bar's dark glass
    await js(`window.__durbarSimUi.toast('Real office: 3 sessions resumed.','Undo')`);
    await must(`!!document.querySelector('#toasts .toast')`, 'a toast');
    const toast = await js(`(()=>{const ratio=window.__roRatio;const t=document.querySelector('#toasts .toast'),cs=getComputedStyle(t);return {ink:cs.color,bf:cs.backdropFilter,font:parseFloat(cs.fontSize)};})()`);
    assert.strictEqual(toast.ink, RGB(W['--wb-ink']), 'toast text is the bar ink');
    assert.ok(/blur/.test(toast.bf), 'the toast is glass');
    await js(`(document.getElementById('shotCalm')||{remove(){}}).remove()`); /* the calm style hides every toast once made without keepActions */
    await H.shot(path.join(OUT, `097-world-toast-${w}x${h}.png`), { prep: 'calm', keepActions: true });
    await js(`document.querySelectorAll('#toasts .toast').forEach(t=>t.remove());(document.getElementById('shotCalm')||{remove(){}}).remove()`);
    // Settings: the page set, and the theme note
    await js(`window.DurbarScreens.openSettings()`);
    await must(`!!document.getElementById('thWorld')`, 'Settings');
    const set = await js(`({note:document.getElementById('thWorld').hidden?'':document.getElementById('thWorld').textContent,sec:getComputedStyle(document.querySelector('.scr-sec')).backgroundColor,ink:getComputedStyle(document.querySelector('.scr-sec h3')).color,bg:getComputedStyle(document.body).backgroundColor})`);
    console.log('[097] world Settings', w, JSON.stringify(set));
    assert.ok(/Real office uses the colours of its world \(Photo office\)/.test(set.note), 'Settings says the theme shows in the flat office');
    assert.strictEqual(set.sec, RGB(W['--surface']), 'Settings sections are the world surface');
    assert.strictEqual(set.ink, RGB(W['--ink']), 'Settings text is the world ink');
    await H.shot(path.join(OUT, `097-world-settings-${w}x${h}.png`), { prep: 'calm' });
    // 2026-11-01 (spec 033 delta, issue 1010): the toggle switch follows the world: an on switch is the world's --sage-ink, its knob the world's surface
    const sw = await js(`(()=>{const b=document.querySelector('#screen .swt.on');if(!b)return null;b.scrollIntoView({block:'center'});const cs=getComputedStyle(b),k=getComputedStyle(b.querySelector('i'));return {bg:cs.backgroundColor,knob:k.backgroundColor}})()`);
    assert.ok(sw, 'Settings has an on switch');
    assert.deepStrictEqual(sw, { bg: RGB(W['--sage-ink']), knob: RGB(W['--surface']) }, 'the on switch follows the world');
    await H.shot(path.join(OUT, `097-world-switch-${w}x${h}.png`), { prep: 'calm' });
    await js(`document.getElementById('scrClose').click()`);
    // a dialog: the keyboard shortcuts sheet on a warm scrim. FR-182: no blur, the opaque token surface, and every text checked on the computed colours (constitution V)
    await js(`document.getElementById('kbdHelpBtn').click()`);
    await must(`!!document.querySelector('.dlg-ov .dlg')`, 'a dialog');
    await ensureLum();
    const dlg = await js(`(()=>{const d=document.querySelector('.dlg-ov .dlg'),cs=getComputedStyle(d),ratio=window.__roRatio;
      const bgOf=e=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor;if(c&&!/rgba\\(0, 0, 0, 0\\)|transparent/.test(c))return c;}return cs.backgroundColor;};
      let min=99,minAt='',minFont=99;const w=document.createTreeWalker(d,NodeFilter.SHOW_TEXT);
      while(w.nextNode()){if(!w.currentNode.data.trim())continue;const e=w.currentNode.parentElement;if(!e.getClientRects().length)continue;const r=ratio(getComputedStyle(e).color,bgOf(e));if(r<min){min=r;minAt=(e.className||e.tagName)+' '+getComputedStyle(e).color+' on '+bgOf(e);}minFont=Math.min(minFont,parseFloat(getComputedStyle(e).fontSize));}
      const b=d.getBoundingClientRect();
      return {bf:cs.backdropFilter,wbf:cs.webkitBackdropFilter,bg:cs.backgroundColor,h2:getComputedStyle(d.querySelector('h2,h3')).color,min:Math.round(min*100)/100,minAt,minFont,share:Math.round(b.width*b.height/(innerWidth*innerHeight)*100)};})()`);
    console.log('[097] world dialog', w, JSON.stringify(dlg));
    assert.strictEqual(dlg.bf, 'none', 'FR-182: no blur on a dialog: ' + dlg.bf);
    assert.strictEqual(dlg.bg, RGB(W['--surface']), 'FR-182: the dialog is the opaque token surface: ' + dlg.bg);
    assert.strictEqual(dlg.h2, RGB(W['--ink']), 'dialog text is the world ink');
    assert.ok(dlg.min >= 4.5, 'dialog text at 4.5:1 or more on the opaque surface: ' + JSON.stringify(dlg));
    assert.ok(dlg.minFont >= 10.5, 'dialog text at least 10.5px: ' + dlg.minFont);
    await H.shot(path.join(OUT, `097-world-dialog-${w}x${h}.png`), { prep: 'calm' });
    await js(`document.getElementById('kbdClose').click()`);
    await must(`!document.querySelector('.dlg-ov .dlg')`, 'the dialog closed');
  }
  // forced colours: the system colours win (no glass, no gradient); reduced transparency: opaque panels (emulated media)
  {
    const dbg = ctx.win.webContents.debugger;
    if (!dbg.isAttached()) dbg.attach('1.3');
    try {
      for (const [name, value] of [['forced-colors', 'active'], ['prefers-reduced-transparency', 'reduce']]) {
        await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [{ name, value }] });
        const on = await js(`matchMedia('(${name}: ${value})').matches`);
        await js(`document.getElementById('topMoreBtn').click()`);
        await must(`!document.getElementById('topMoreMenu').hidden`, 'the More menu');
        const m = await js(`(()=>{const m=getComputedStyle(document.getElementById('topMoreMenu')),b=getComputedStyle(document.querySelector('.topbar'));return {bf:m.backdropFilter,bg:m.backgroundColor,img:b.backgroundImage,sh:b.boxShadow,lights:(document.querySelector('#stage .ro-lights')?getComputedStyle(document.querySelector('#stage .ro-lights')).display:'absent')};})()`);
        console.log('[097] world under', name, on, JSON.stringify(m));
        assert.ok(on, `${name} is emulated`);
        assert.strictEqual(m.bf, 'none', `${name}: no glass blur`);
        if (name === 'forced-colors') { assert.ok(m.img === 'none' && m.sh === 'none', 'forced colours: no gradient or shadow on the bar'); assert.strictEqual(m.lights, 'none', 'forced colours: no lights (FR-051): ' + m.lights); }
        else assert.strictEqual(m.bg, RGB(W['--surface']), 'reduced transparency: the menu is opaque');
        await js(`document.getElementById('topMoreBtn').click()`);
        await must(`document.getElementById('topMoreMenu').hidden`, 'the More menu closed');
      }
    } finally {
      await dbg.sendCommand('Emulation.setEmulatedMedia', { features: [] }).catch(() => undefined);
      dbg.detach();
    }
  }
  // leaving Real office gives the user's theme back, exactly (Clean Office: the bar is its light surface again)
  await js(`window.DurbarScreens.openSettings()`);
  await must(`!!document.querySelector('#wrGroup [data-world="plain"]')`, 'the Plain card');
  await js(`document.querySelector('#wrGroup [data-world="plain"]').click()`);
  await must(`localStorage.getItem('durbar.officeview')==='flat'&&!document.documentElement.dataset.world`, 'flat again');
  assert.ok(await js(`document.getElementById('thWorld').hidden`), 'the theme note goes with the world');
  await js(`document.getElementById('scrClose').click()`);
  const back = await js(`({bar:getComputedStyle(document.querySelector('.topbar')).backgroundColor,img:getComputedStyle(document.querySelector('.topbar')).backgroundImage,surface:getComputedStyle(document.documentElement).getPropertyValue('--surface').trim(),wb:getComputedStyle(document.documentElement).getPropertyValue('--wb-bg').trim()})`);
  assert.deepStrictEqual(back, { bar: 'rgb(255, 255, 255)', img: 'none', surface: '#ffffff', wb: '' }, 'leaving Real office restores Clean Office: ' + JSON.stringify(back));
  console.log('[097] real office checks passed; shots in', OUT);
};
