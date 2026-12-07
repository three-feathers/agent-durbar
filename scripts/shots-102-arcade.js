/*
 * Spec 102 RA3 (T209..T211): the Retro arcade hall, drawn, behind its closed flag. Simulator only: no AI credits, no account. In ui-suite.js;
 * `node scripts/ui-suite.js --only shots-102-arcade`.
 *
 * It fails (exit 1) when:
 *   - (since the flip, spec 102 T230) a stored choice does not draw the arcade or it is not offered;
 *   - the flag is open and the night room's files (wall-night, floor-night) are not fetched, or the day room's (wall, floor, welcome) are, seen in a session request log (T218, SC-023);
 *   - the flag is open and a file of another world or set is asked for, a picture fails, or the art is not at one integer scale with the nearest pixel (FR-255; spec 102 FR-392: an HD person is a whole number of device px per file px instead);
 *   - at 3, 4, 8 and 15 agents, 1440x900 and 1280x800: plates, signs, marquees, cues, chips or fixtures overlap, text is under 10.5 px or a marquee under 12 px,
 *     the office scrolls at 15, or Tab does not follow the seats (FR-229, FR-256, SC-022);
 *   - a screen or marquee shows markup from a hostile name or output, a text sits in a mirrored element, anything is skewed, or a text's contrast is under 4.5:1 (FR-257, FR-258);
 *   - someone at a cabinet shows another frame than FR-259's table says.
 *   - a marquee, glow or cue is not FR-260's table for its state; an error's glow leaves its slot; a status update adds a node (FR-261);
 *   - flashes are not on one beat or not 1 change each 1.1 s, a person's bob is off its 4 phases or on someone not working, anything moves but transform and opacity (FR-261);
 *   - a move is not a dissolve of static masks, shows two bodies, or the coin plays more than once (FR-260, FR-262);
 *   - under reduced motion, Motion off, forced colours or a hidden window anything runs, or a flash is not steady and different from lit (FR-260, FR-074).
 * Screenshots: <SHOTS_OUT>/102-arcade-<n>-<w>x<h>.png
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const assert = require('assert');
const { helpers, jsLiteral, runningDetail } = require('./driver-helpers');

const OUT = process.env.SHOTS_OUT || fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-102-arcade-'));
const SIZES = [[1440, 900], [1280, 800]];

const run = async (ctx, reqs) => {
  const H = helpers(ctx);
  /* spec 102 T282: a page script that throws a DOMException reached the driver as "[object Object]" (Electron passes no name or message);
     each script is run inside a catch on the page, so a failure names the page's own error, and the driver throws that */
  const js = async (e) => {
    try { new Function(`return (async()=>await (${e}))`); } catch { /* a statement list (`...;0`), not one expression: run as it is */
      try { return await H.js(e); } catch (x) { console.log('[102-arcade] this page script failed:', String(e).slice(0, 300)); throw x; }
    }
    const r = await H.js(`(async()=>{try{return {ok:1,v:await (${e})};}catch(x){return {ok:0,err:String(x&&x.name||'Error')+': '+String(x&&x.message||x)+(x&&x.stack?' | '+String(x.stack).split('\\n').slice(1,3).join(' '):'')};}})()`);
    if (r && r.ok) return r.v;
    console.log('[102-arcade] this page script failed:', String(e).slice(0, 300));
    throw new Error('a page script failed: ' + (r && r.err));
  };
  const must = async (expr, what, ms = 15000) => assert.ok(await H.until(expr, ms), 'timed out waiting for ' + what);
  const REAL = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  const PICS = `[...document.querySelectorAll('#stage .ro img')].every(i=>i.complete)`;
  const packs = () => js(`[...new Set([...document.querySelectorAll('script[src],link[href],#stage img[src]')].map(e=>e.getAttribute('src')||e.getAttribute('href')).filter(n=>/realoffice\\/(worlds|sets)\\//.test(n)).map(n=>n.replace(/^.*realoffice\\/(worlds|sets)\\/([^/]+)\\/.*$/,'$1/$2')))].sort().join(' ')`);
  const ARCADE = { worldflags: 'retro', world: 'retro' };
  /* spec 102 T218 (SC-023): a session request log, as in check-097-crews.js: what the page really requests (a file:// page cannot report its own requests).
     The arcade's room is the night pair; the day pair (wall.webp, floor.webp) and welcome.webp must never be fetched. */
  const roomFetched = (name) => [...reqs.values()].filter((e) => new RegExp('/realoffice/worlds/retro/' + name + '\\.webp(\\?|#|$)').test(e.url));
  /* spec 102 FR-406 made complete (issue 2055): with the HD switch on, no old file of the set's people is asked for or shown anywhere in the arcade (cabinet, lounge stool,
     lobby visitor, avatars in the rail, the chat header, the inbox and the door; the helper strip draws the world's kids). The request log and every picture on the page */
  const OLD = /\/realoffice\/sets\/retro\/p\d\d-[^/?#]*\.webp/;
  const noOld = async (tag) => {
    const shown = await js(`[...document.querySelectorAll('img,image,source')].flatMap(i=>[i.getAttribute('src'),i.getAttribute('srcset'),i.getAttribute('href')]).filter(Boolean).flatMap(v=>v.split(/,\\s*/)).map(v=>v.trim().split(' ')[0]).map(v=>new URL(v,location.href).href)`);
    const old = [...[...reqs.values()].map((e) => e.url), ...shown.map((u) => decodeURIComponent(u))].filter((u) => OLD.test(u));
    assert.deepStrictEqual([...new Set(old)], [], tag + ': FR-406: with the switch on, no old picture of the set\'s people is fetched or shown');
  };
  const loadArcade = async (w, h, n, query = {}) => {
    reqs.clear();
    await H.load({ w, h, query: { officeview: 'real', ...ARCADE, sim: String(n), ...query }, ready: REAL, settle: false });
    /* spec 008 FR-273 (issue 1914): a window the screen clamped is not the size this case names (a display smaller than the window at the forced ratio: 830x584 CSS px at 2x on a 1660x1216 display, so 15 agents scroll and 3 overlap); fail with the cause, never as a layout failure.
       ARCADE_MUTANT=smallwin (test only): the window is made 830x584 after the load, must fail here */
    if (process.env.ARCADE_MUTANT === 'smallwin') { ctx.win.setContentSize(830, 584); await ctx.sleep(300); }
    const [iw, ih] = await js('[innerWidth,innerHeight]');
    assert.ok(Math.abs(iw - w) <= 2 && Math.abs(ih - h) <= 2, 'issue 1914: the window is ' + iw + 'x' + ih + ' CSS px, not the ' + w + 'x' + h + ' this case names (the display is too small for it at devicePixelRatio ' + await js('devicePixelRatio') + ': run under xvfb, UI_SUITE_XVFB=1, which ui-suite does itself when UI_SUITE_DPR is above 1)');
    await must(PICS, 'the pictures');
  };

  /* spec 102 FR-311 (issue 1558, 2026-11-11): on a plate with helpers and no strip (097 FR-308: "+N and dots" before the status, one line) the +N is whole, the status
     word is whole (the text up to " · "; the task after it may be cut) and inside the plate's content box (not under the rename pencil), and the dots drop out whole,
     the last first, with a waiting or error helper's dot never gone while an other one shows (the dots are in the heads' order). Read from the page's own boxes:
     Ranges of the +N and of the word; a dot is shown when it lies whole inside the mark's box and the line's, and partly in is a fail. */
  const PLATES = (nopencil, ell) => `(()=>{const out=[],seen=[];if(${jsLiteral(!!nopencil)}){for(const p of document.querySelectorAll('#stage .ro-plate.cab-narrow')){p.classList.remove('has-ren');const b=p.nextElementSibling;if(b&&b.classList.contains('ro-ren'))b.remove();}} const lum=(c)=>{const m=c.match(/[\\d.]+/g).map(Number);const f=(v)=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2]);};const R=(n,a,b)=>{const r=document.createRange();r.setStart(n,a);r.setEnd(n,b);return r.getBoundingClientRect();};
    for(const p of document.querySelectorAll('#stage .ro-plate')){const l2=p.querySelector('.ro-l2');if(!l2||!l2.getClientRects().length)continue;const helped=p.classList.contains('has-help'),id=p.dataset.id||'?',cs=getComputedStyle(p),pr=p.getBoundingClientRect();
      const word=l2.textContent.trim().split(' · ')[0],w=document.createTreeWalker(l2,NodeFilter.SHOW_TEXT);let n,at=null;while((n=w.nextNode())){const i=n.data.indexOf(word);if(i>=0){at=[n,i];break;}}
      if(!at){out.push(id+': no text for "'+word+'"');continue;}const a=R(at[0],at[1],at[1]+word.length),b=l2.getBoundingClientRect(),right=Math.min(b.right,pr.right-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingRight));
      const ow=p.querySelector('.ro-l2>.dot'),rec0=!!(ow&&ow.getClientRects().length);const rec={ownDot:rec0,pc:p.className.replace(/ro-plate |has-help|has-ren/g,'').trim(),t:l2.textContent.slice(0,40),id,word,helped,narrow:p.classList.contains('cab-narrow'),ren:p.classList.contains('has-ren'),plateW:Math.round(pr.width),shown:0,helpers:0,urgentShown:-1};seen.push(rec);
      const wdE=p.querySelector('.ro-wd'),boxR=helped&&wdE?Math.min(wdE.getBoundingClientRect().right,right):right;rec.l2c=[l2.scrollWidth,l2.clientWidth];rec.label=p.getAttribute('aria-label')||'';rec.title=p.getAttribute('title')||'';
      const lc=getComputedStyle(l2),cx=document.createElement('canvas').getContext('2d');cx.font=lc.fontStyle+' '+lc.fontWeight+' '+lc.fontSize+' '+lc.fontFamily;const ellW=!helped&&l2.scrollWidth>l2.clientWidth+0.5?cx.measureText('\u2026').width:0;rec.ell=+ellW.toFixed(2);rec.spare=+(boxR-a.right-ellW).toFixed(3);rec.room=+(right-a.right-ellW).toFixed(3); /* no helpers: the word's right end to the content box, less the ellipsis; with helpers (below): the content box less the +N! less what the word needs in its own line (the word, and whatever the plate draws before it, such as an own dot and its gap) */ /* a line that runs on past the word ends in an ellipsis, which takes the room of the word's last letters: the word is whole only when it and the ellipsis fit */
      const cb=helped&&wdE?wdE:l2,ccs=getComputedStyle(cb),wb=cb.getBoundingClientRect(),ellip=ccs.textOverflow==='ellipsis'&&ccs.overflowX==='hidden'&&cb.scrollWidth>cb.clientWidth;rec.cut=cb.scrollWidth>cb.clientWidth;{const bl=parseFloat(cs.borderLeftWidth),br=parseFloat(cs.borderRightWidth),pl=parseFloat(cs.paddingLeft),pr2=parseFloat(cs.paddingRight),cr=pr.right-br-pr2,rb=p.nextElementSibling,pen=rb&&rb.classList.contains('ro-ren')?(rb.firstElementChild||rb).getBoundingClientRect():null;rec.pad=[pl,pr2];rec.cbox=+(pr.width-bl-br-pl-pr2).toFixed(2);rec.bw=+pr.width.toFixed(3);rec.bb=[bl,br];rec.dpr=devicePixelRatio;rec.penClear=pen&&pen.width?+(pen.left-cr).toFixed(3):null;rec.penGap=pen&&pen.width?+(pen.left-(a.right+ellW)).toFixed(3):null;} /* the allowance of the 1558 work, kept: where the caller says the word may be cut (ell), it must end in an ellipsis of its clipping box (the word's own box with helpers, else the line) and stay inside the content box */
      if(a.right+ellW>boxR+0.02&&!(${jsLiteral(!!ell)}&&ellip&&wb.right<=right+0.5))out.push(id+' "'+word+'" ends at '+Math.round(a.right)+' of a content box to '+Math.round(right)+' (helped '+helped+'; line '+Math.round(b.left)+'..'+Math.round(b.right)+', mark '+(p.querySelector('.ro-l1').getBoundingClientRect().width|0)+' px, plate '+Math.round(pr.left)+'..'+Math.round(pr.right)+', word box '+(((p.querySelector('.ro-wd')||l2).getBoundingClientRect().width)|0)+' px)');
      const h=p.querySelector('.ro-help');if(!helped||!h)continue;const l1=p.querySelector('.ro-l1').getBoundingClientRect(),hr=h.getBoundingClientRect(),hc=h.querySelector('.ro-hc'),hn=hc.firstChild,c=R(hn,0,hn.data.trim().length);
      if(c.left<l1.left-0.5||c.right>l1.right+0.5||c.right>hr.right+0.5)out.push(id+' the +N is cut: ends at '+Math.round(c.right)+' of a box to '+Math.round(Math.min(l1.right,hr.right)));
      rec.room=+(right-hc.getBoundingClientRect().right-(a.right-l2.getBoundingClientRect().left)).toFixed(3);const dots=[...h.querySelectorAll('.dot')],sh=dots.map((d)=>{const r=d.getBoundingClientRect(),inn=r.left>=Math.max(l1.left,hr.left)-0.5&&r.right<=Math.min(l1.right,hr.right)+0.5&&r.top>=hr.top-0.5&&r.bottom<=hr.bottom+0.5,hit=r.left<Math.min(l1.right,hr.right)-0.5&&r.right>Math.max(l1.left,hr.left)+0.5&&r.top<hr.bottom-0.5&&r.bottom>hr.top+0.5;return inn?1:hit?2:0;});
      if(sh.includes(2))out.push(id+' a dot of the helpers is cut in part: '+sh.join(''));const urg=dots.map((d)=>/\\b(error|waiting)\\b/.test(d.className));
      if(urg.some((u,i)=>u&&!sh[i])&&dots.some((d,i)=>!urg[i]&&sh[i]===1))out.push(id+' a waiting or error helper is gone while an other one shows: '+dots.map((d,i)=>(urg[i]?'U':'o')+sh[i]).join(' '));
      const hm=h.querySelector('.ro-hm'),hmr=hm&&hm.getClientRects().length?hm.getBoundingClientRect():null,own=p.querySelector('.ro-l2>.dot'),ownr=own&&own.getClientRects().length?own.getBoundingClientRect():null,d0=dots[0]?dots[0].getBoundingClientRect():null;
      const bgc=(()=>{let e=p;while(e){const c=getComputedStyle(e).backgroundColor;if(c&&!/rgba?\\(0, 0, 0, 0\\)|transparent/.test(c))return c;e=e.parentElement;}return 'rgb(0, 0, 0)';})(),hmCol=hm?getComputedStyle(hm).color:null,ctr=hmCol?(()=>{const a1=lum(hmCol),b1=lum(bgc);return +((Math.max(a1,b1)+0.05)/(Math.min(a1,b1)+0.05)).toFixed(2);})():null;rec.hm=hm?{aria:hm.getAttribute('aria-hidden'),contrast:ctr,shown:!!hmr,inside:!!hmr&&hmr.left>=l1.left-0.5&&hmr.right<=Math.min(l1.right,hr.right)+0.5,txt:hc.textContent.trim()}:null;rec.urgN=urg.filter(Boolean).length;rec.order=urg.map((u)=>u?'U':'o').join('');rec.ownDot=!!ownr;
      rec.m={word:+a.width.toFixed(1),plus:+c.width.toFixed(1),mark:hmr?+hmr.width.toFixed(1):0,dot:d0?+d0.width.toFixed(1):0,ownDot:ownr?+ownr.width.toFixed(1):0,content:+(right-(pr.left+parseFloat(cs.borderLeftWidth)+parseFloat(cs.paddingLeft))).toFixed(1),lineW:+b.width.toFixed(1),markBox:+l1.width.toFixed(1)};
      rec.shown=sh.filter((v)=>v===1).length;{const ls=dots.map((d,i)=>sh[i]===1?d.getBoundingClientRect().right:-1e9).reduce((m,v)=>Math.max(m,v),-1e9);rec.gap=ls>-1e8?+(a.left-ls).toFixed(3):null;const sd=dots.map((d,i)=>sh[i]===1?d.getBoundingClientRect():null).filter(Boolean);rec.step=sd.slice(1).map((r,i)=>+(r.left-sd[i].right).toFixed(3));}rec.helpers=dots.length;rec.cls=dots.map((d)=>d.className.replace('dot ','')).join();rec.urgentShown=urg.some((u,i)=>u&&sh[i]===1)?1:urg.some(Boolean)?0:-1;}
    return {out,seen};})()`;
  const MUT = process.env.ARCADE_MUTANT || '';
  /* ARCADE_FONT=wide (test only): the narrow cases run in a font wider than macOS's, so the geometry is not tuned to one font: Verdana where it is installed (macOS, Windows: "Limit reached" 80.5 px bold, 71.6 px regular), else DejaVu Sans (the CI Linux default: 76 px bold). The same driver passes in it with the final CSS; mutant `oldgeometry` (600 weight, 7 px left padding, 20 px right padding) dies in it. */
  const WIDE = process.env.ARCADE_FONT === 'wide', WIDE_CSS = '#stage .ro-plate,#stage .ro-plate *{font-family:Verdana,"DejaVu Sans",sans-serif!important}';
  let wideChecked = false, fontNamed = false;
  const wideFont = async () => { /* ARCADE_FONT=wide proves nothing if neither font is installed (the page would measure the fallback sans-serif): fail loudly */
    if (!WIDE || wideChecked) return;
    wideChecked = true;
    const r = await js(`(()=>{const c=document.createElement('canvas').getContext('2d'),t='Limit reached mmmmm',w=(f)=>{c.font='400 10.5px '+f;return c.measureText(t).width;},has=(n)=>Math.abs(w('"'+n+'", monospace')-w('monospace'))>0.01&&Math.abs(w('"'+n+'", serif')-w('serif'))>0.01;return {verdana:has('Verdana'),dejavu:has('DejaVu Sans')};})()`);
    assert.ok(r.verdana || r.dejavu, 'ARCADE_FONT=wide: neither Verdana nor DejaVu Sans is installed here, so this run would measure the fallback sans-serif and prove nothing: ' + JSON.stringify(r));
    console.log('[102-arcade] wide font installed', JSON.stringify(r));
  };
  const MARK_GAP = 4; /* spec 102 FR-313 (round 4): px between the last helper mark shown and the word on the narrow plate, so a helper's mark never reads as the plate's own state */
  const NARROW_PLATE = 122; /* the narrow plate's border box, CSS px */
  const NARROW_ROOM = 3; /* spec 102 FR-312: the written margin, in px, between the status word's right end and the narrow plate's content box (measured on macOS/Electron in the spec delta); a font 3 px wider than this one still shows the word whole */
  /* ARCADE_MUTANT (test only), each must fail at its own label: cutword = the line as it was (the helpers' mark a fixed width, the line free to shrink below its word); cutplate = a plate narrower than its line
     (the word runs under the pencil); nodots = the mark's line has no room but the +N (no dot shown); plate121 = the narrow plate 121 px wide (T204, PR 1530); border2 = its border 2 px; pad19 = its right padding 19 px; idle15 = a plate not waiting or at its limit with a 1.5 px border (it must draw 1 px); sliver = the dots do not wrap, so one is cut in part; clipstate = the dots in creation order (an error dot last) */
  const MUTS = {
    cutword: `.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-l1{flex:none!important;min-width:0!important}.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-l2{display:block!important;flex:1 1 auto!important;min-width:0!important}.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-help{flex:none!important;flex-wrap:nowrap!important;height:auto!important}`,
    cutplate: `.ro[data-world="retro"] .ro-plate.has-help:not(.lounge){width:90px!important}`,
    nodots: `.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-l1{flex-basis:0!important}`,
    narrowdot: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-ren.has-help:not(.lounge) .ro-l2>.dot{display:inline-block!important}`,
    nomark: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-ren.has-help:not(.lounge) .ro-hm{display:none!important}`,
    nohelpdot: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-ren:not(.has-help,.lounge) .ro-l2>.dot{display:inline-block!important}`,
    nopenmark: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.has-ren) .ro-hm{display:none!important}`,
    oldgeometry: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.lounge){padding-left:7px!important;padding-right:20px!important}.ro[data-world="retro"] .ro-plate.cab-narrow .ro-l2{font-weight:600!important}`,
    dotspace: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-help:not(.lounge) .ro-help .dot+.dot{margin-left:0!important}`,
    faint: `.ro[data-world="retro"] .ro-plate .ro-hm{color:#757575!important}`,
    nogap: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-help:not(.lounge) .ro-help .dot{margin-right:0!important}`,
    noell: `.ro[data-world="retro"] .ro-plate .ro-l2,.ro[data-world="retro"] .ro-plate .ro-wd{text-overflow:clip!important}`,
    spill: `.ro[data-world="retro"] .ro-plate .ro-l2,.ro[data-world="retro"] .ro-plate .ro-wd{overflow:visible!important;text-overflow:clip!important}`,
    oldpad: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-ren:not(.lounge){padding-left:var(--s-1)!important;padding-right:calc(var(--s-4) + var(--s-1))!important}`,
    penclose: `.ro[data-world="retro"] .ro-chrome>.ro-plate:not(.lounge)+.ren.ro-ren{left:calc(anchor(right) - 26px)!important}`,
    nopendotfull: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-help:not(.has-ren) .ro-l2{gap:0!important}.ro[data-world="retro"] .ro-plate.cab-narrow.has-help:not(.has-ren) .ro-l2>.dot{display:inline-block!important;margin-right:10px!important}`,
    nopendot: `.ro[data-world="retro"] .ro-plate.cab-narrow.has-help:not(.has-ren) .ro-l2>.dot{display:inline-block!important;width:1px!important;height:1px!important;margin:0!important}`,
    plate121: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.lounge){width:121px!important;min-width:121px!important;max-width:121px!important}`,
    border2: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.lounge){border-width:2px!important}`,
    pad19: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.lounge){padding-right:19px!important}`,
    idle15: `.ro[data-world="retro"] .ro-plate.cab-narrow:not(.lounge):not(.st-waiting):not(.st-limit){border-width:1.5px!important}`,
    sliver: `.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-help{flex-wrap:nowrap!important}.ro[data-world="retro"] .ro-plate.has-help:not(.lounge) .ro-l1{min-width:0!important}`,
  };
  /* T204 (PR 1530, round 2): each narrow plate's border by its state: 1.5 px (floored to a whole device px) only on a waiting or limit plate (realoffice.css, the `.st-waiting,.st-limit` rule), 1 px on every other (the error plate's left border is 3 px, `.st-error`), so an idle or working plate drawing 1.5 px fails here at every ratio, 1 and 2 included (ARCADE_MUTANT=idle15). Read in the limit scenes (markCheck) and in the Working scene, which has plates in another state. */
  const borderByState = (tag, seen) => {
    const bord = seen.filter((x) => x.narrow && !/\blounge\b/.test(x.pc));
    const dev = (css, d) => Math.max(1, Math.floor(css * d + 1e-9)) / d; /* a device pixel step */
    assert.ok(bord.every((x) => { const wl = /\bst-(waiting|limit)\b/.test(x.pc), left = /\bst-error\b/.test(x.pc) ? 3 : wl ? 1.5 : 1, right = wl ? 1.5 : 1; return Math.abs(x.bb[0] - dev(left, x.dpr)) <= 0.01 && Math.abs(x.bb[1] - dev(right, x.dpr)) <= 0.01; }), 'issue 1574: ' + tag + ': a narrow plate draws a 1.5 px border (floored to a whole device px) only in the waiting and limit states and a 1 px border in every other state (an error plate: 3 px on the left) (measured [state classes, [left, right] border, ratio]): ' + JSON.stringify(bord.map((x) => [x.pc, x.bb, x.dpr])));
  };
  const markCheck = async (tag, scene, { want, states, urgent, nohelp, nopencil, helper } = {}) => { /* urgent (the narrow plates): true = a helper failed (a mark "+N!" is due), false = none did (no mark) */
    if (states) await js(`(()=>{const U=window.__durbarSimUi;U.agents().filter(a=>!a.parent).forEach((a)=>{a.state=${jsLiteral(states)};delete a.label;});U.render();})();0`);
    if (states) await must(`(()=>{const P=[...document.querySelectorAll('#stage .ro-plate[data-id]:not(.lounge)')];return P.length>0&&P.every(p=>p.classList.contains('st-' + ${jsLiteral(states)}));})()`, 'every plate drawn ' + states, 8000);
    if (MUTS[MUT] && !(MUT === 'nohelpdot' && !nohelp)) await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(MUTS[MUT])};document.head.appendChild(s);})();0`);
    if (MUT === 'clipstate' || (MUT === 'narrowclip' && urgent !== undefined)) await js(`(()=>{for(const h of document.querySelectorAll('#stage .ro-help')){const e=[...h.querySelectorAll('.dot.error,.dot.waiting')];for(const d of e)h.appendChild(d);}})();0`);
    if (MUT === 'markalways' && urgent !== undefined) await js(`(()=>{for(const c of document.querySelectorAll('#stage .ro-help .ro-hc')){if(!c.querySelector('.ro-hm')){const m=document.createElement('span');m.className='ro-hm';m.textContent='!';c.appendChild(m);}}})();0`);
    /* ARCADE_MUTANT wordpx: the word wider than its box by 0.05 px, found by a bisection of the letter spacing on the page (a sub-pixel cut an integer scrollWidth would round away); thin: the word leaves only 2 px of room (whole, but under the written 3 px); namescope: the narrow plate's extra name words on every plate (the scope removed) */
    if (MUT === 'wordpx' && urgent !== undefined) await js(`(()=>{for(const p of document.querySelectorAll('#stage .ro-plate.cab-narrow.has-help')){const w=p.querySelector('.ro-wd'),t=w.firstChild,r=document.createRange();r.selectNodeContents(t);const cs=getComputedStyle(p),right=p.getBoundingClientRect().right-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingRight),over=()=>r.getBoundingClientRect().right-Math.min(w.getBoundingClientRect().right,right);let lo=0,hi=3;for(let k=0;k<30;k++){const m=(lo+hi)/2;w.style.letterSpacing=m+'px';if(over()>0.05)hi=m;else lo=m;}w.style.letterSpacing=hi+'px';}})();0`);
    if (MUT === 'thin' && urgent !== undefined) await js(`(()=>{for(const p of document.querySelectorAll('#stage .ro-plate.cab-narrow.has-help')){const w=p.querySelector('.ro-wd'),t=w.firstChild,r=document.createRange();r.selectNodeContents(t);const cs=getComputedStyle(p),right=p.getBoundingClientRect().right-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingRight),room=right-p.querySelector('.ro-hc').getBoundingClientRect().right-r.getBoundingClientRect().width;w.style.letterSpacing=((room-2)/t.data.length)+'px';}})();0`);
    if (MUT === 'namescope' && urgent === undefined) await js(`(()=>{for(const p of document.querySelectorAll('#stage .ro-plate.has-help:not(.cab-narrow)')){if(p.querySelector('.ro-help .dot.error,.ro-help .dot.waiting'))p.setAttribute('aria-label',p.getAttribute('aria-label').replace(/(\\. \\d+ helpers?)\\./,'$1, 1 failed or waiting.'));}})();0`);
    if (WIDE && (urgent !== undefined || nohelp)) await wideFont();
    if (WIDE && (urgent !== undefined || nohelp)) await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(WIDE_CSS)};document.head.appendChild(s);})();0`);
    if (helper) { /* a helper that WAITS, or whose light is LIMIT (its raw state is waiting; the real events never give a helper the limit flag, spec 102 FR-312 (2), so the driver sets it): the plate must count it as it counts a failed one */
      await js(`(()=>{const U=window.__durbarSimUi;U.agents().filter(a=>a.parent&&a.state==='error').forEach(h=>{h.state='waiting';h.limit=${jsLiteral(helper === 'limit')};});U.render();})();0`);
      await must(`!document.querySelector('#stage .ro-help .dot.error')&&document.querySelectorAll('#stage .ro-help .dot.waiting').length>0`, 'the helpers\' dots show a waiting one and no error one (' + helper + ')', 8000);
    }
    if (MUT === 'noaria' && urgent !== undefined) await js(`(()=>{for(const m of document.querySelectorAll('#stage .ro-hm'))m.removeAttribute('aria-hidden');})();0`);
    if (!fontNamed && !WIDE && urgent !== undefined) { /* issue #1626: the CI log names the font the narrow plate's word is drawn in: the stack, the drawn width, and the same word's canvas width in each installed candidate (the nearest is the font; a canvas cannot name the one the page picked, so this is a match, not a lookup) */
      fontNamed = true;
      console.log('[102-arcade] narrow plate font', JSON.stringify(await js(`(()=>{const w=document.querySelector('#stage .ro-plate.cab-narrow .ro-wd');if(!w||!w.firstChild)return null;const cs=getComputedStyle(w),r=document.createRange();r.selectNodeContents(w.firstChild);const drawn=+r.getBoundingClientRect().width.toFixed(2),c=document.createElement('canvas').getContext('2d');c.letterSpacing=cs.letterSpacing==='normal'?'0px':cs.letterSpacing;const t=w.firstChild.textContent.trim(),wd=(f)=>{c.font=cs.fontStyle+' '+cs.fontWeight+' '+cs.fontSize+' '+f;return c.measureText(t).width;},o={};for(const n of ['DejaVu Sans','Liberation Sans','Noto Sans','Ubuntu','Segoe UI','Verdana','Arial','Roboto']){if(Math.abs(wd('"'+n+'", monospace')-wd('monospace'))>0.01&&Math.abs(wd('"'+n+'", serif')-wd('serif'))>0.01)o[n]=+wd('"'+n+'"').toFixed(2);}const near=Object.keys(o).sort((a,b)=>Math.abs(o[a]-drawn)-Math.abs(o[b]-drawn))[0]||null;return {stack:cs.fontFamily,size:cs.fontSize,weight:cs.fontWeight,text:t,drawn,installed:o,nearest:near,nearestOff:near?+Math.abs(o[near]-drawn).toFixed(2):null};})()`)));
    }
    const r = await js(PLATES(nopencil));
    console.log('[102-arcade] plate marks', tag, JSON.stringify(scene), JSON.stringify(r.seen.filter((x) => x.helped)));
    const helped = r.seen.filter((x) => x.helped);
    borderByState(tag, r.seen);
    if (urgent !== undefined) { /* spec 102 FR-312: the narrow cabinet's plate with a pencil (122 px, content box 99 px since round 5) */
      const nm = helped.filter((x) => x.narrow && !!x.ren === !nopencil && x.word === 'Limit reached');
      assert.ok(nm.length >= 1, 'issue 1574: ' + tag + ': a narrow plate with ' + (nopencil ? 'NO pencil' : 'a pencil') + ', helpers and the word "Limit reached" is drawn (the case under test), saw ' + JSON.stringify(helped.map((x) => x.word + ' ' + x.pc + ' ' + x.plateW + ' ' + x.ren)));
      assert.deepStrictEqual(r.out.filter((o) => o.includes('"Limit reached"') && nm.some((x) => o.startsWith(x.id + ' '))), [], 'issue 1574: ' + tag + ': on the narrow plate the status word "Limit reached" is whole, inside the content box and not cut by an ellipsis');
      assert.deepStrictEqual(r.out.filter((o) => o.includes('the +N is cut') && nm.some((x) => o.startsWith(x.id + ' '))), [], 'issue 1574: ' + tag + ': on the narrow plate the "+N" is whole');
      assert.ok(nm.every((x) => x.room >= NARROW_ROOM), 'issue 1574: ' + tag + ': on the narrow plate the word keeps at least ' + NARROW_ROOM + ' px of room to the content box (a wider font must not eat the margin; the spec records the measured room): ' + JSON.stringify(nm.map((x) => x.room)));
      if (!nopencil) { /* the geometry of FR-312 round 5 is layout, not font: the border box is 122 px (+-0.5), with 3 px left and 18 px right padding, so a revert to 4 and 20 px or a 1 px change of the plate fails here whatever the font and the ratio (round 8 of #1599: the 3 px floor of the room alone let it pass). The content box is the border box less the border (as Chromium floors it to device pixels: the measured one; the limit plate's border is 1.5 px, so the box is 98 px at ratio 2 and 98.33 at 1.5, not 99) and the padding, within 0.05 px, so it is exact at every ratio (T204, PR 1530) */
        assert.ok(nm.every((x) => Math.abs(x.bw - NARROW_PLATE) <= 0.5 && Math.abs(x.cbox - (x.bw - x.bb[0] - x.bb[1] - x.pad[0] - x.pad[1])) <= 0.05 && Math.abs(x.pad[0] - 3) <= 0.05 && Math.abs(x.pad[1] - 18) <= 0.05 && x.bb.every((w) => Math.abs(w - Math.max(1, Math.floor(1.5 * x.dpr + 1e-9)) / x.dpr) <= 0.01)), 'issue 1574: ' + tag + ': the narrow plate with a pencil is ' + NARROW_PLATE + ' px wide (+-0.5, border box) with a content box of that less its border (1.5 px on the limit plate, floored to a whole device px) and the padding (within 0.05 px), 3 px of left padding and an 18 px right reserve for the pencil (measured [border box, content box, [left, right] padding, [left, right] border, ratio]): ' + JSON.stringify(nm.map((x) => [x.bw, x.cbox, x.pad, x.bb, x.dpr])));
        assert.ok(nm.every((x) => x.penClear !== null && x.penClear >= -0.01 && x.penGap >= -0.01), 'issue 1574: ' + tag + ': the word (and its ellipsis) ends before the pencil icon\'s left edge: the content box ends at least 0 px before the icon (measured clear, then the word\'s end to the icon): ' + JSON.stringify(nm.map((x) => [x.penClear, x.penGap])));
      }
      assert.ok(nm.every((x) => !x.ownDot), 'issue 1574: ' + tag + ': on the narrow plate with helpers the plate\'s own status dot is not drawn (the word, border and marquee say the state): ' + JSON.stringify(nm.map((x) => x.ownDot)));
      if (urgent) assert.ok(nm.every((x) => x.hm && x.hm.shown && x.hm.inside && x.hm.txt === '+' + x.helpers + '!'), 'issue 1574: ' + tag + ': on the narrow plate a failed helper is marked: the count reads "+N!" and the mark is whole in view: ' + JSON.stringify(nm.map((x) => x.hm)));
      if (urgent) assert.ok(nm.every((x) => x.hm && x.hm.aria === 'true' && x.hm.contrast >= 4.5), 'issue 1574: ' + tag + ': the "!" of the marked count is aria-hidden (the name says it in words) and as readable as the text round it: contrast against the plate at least 4.5:1: ' + JSON.stringify(nm.map((x) => x.hm && [x.hm.aria, x.hm.contrast])));
      else assert.ok(nm.every((x) => !x.hm || !x.hm.shown), 'issue 1574: ' + tag + ': on the narrow plate with no failed or waiting helper the count has no mark: ' + JSON.stringify(nm.map((x) => x.hm)));
      assert.ok(nm.every((x) => x.label.includes(urgent ? '. ' + x.helpers + ' helpers, ' + x.urgN + ' failed or waiting.' : '. ' + x.helpers + ' helpers.') && (urgent || !x.label.includes('failed or waiting'))), 'issue 1574: ' + tag + ': the narrow plate\'s name says how many helpers failed or wait (and only when some did): ' + JSON.stringify(nm.map((x) => x.label)));
      assert.ok(nm.every((x) => /^U*o*$/.test(x.order)), 'issue 1574: ' + tag + ': on the narrow plate a failed or waiting helper\'s dot comes before every OK helper\'s (the dots drop out from the last): ' + JSON.stringify(nm.map((x) => x.order)));
    }
    if (urgent === undefined && !nohelp) { /* spec 102 FR-312: a plate that is not the narrow one keeps FR-311's name: the count of helpers, no words for the failed ones */
      const wide = helped.filter((x) => !x.narrow && /error|waiting/.test(x.cls || ''));
      if (want) assert.ok(wide.length >= 1, 'issue 1574: ' + tag + ': a wide plate with a failed helper is drawn (the case for its name)');
      assert.ok(wide.every((x) => !x.label.includes('failed or waiting') && x.label.includes('. ' + x.helpers + ' helper' + (x.helpers > 1 ? 's' : '') + '.') && !x.title.includes('failed or waiting')), 'issue 1574: ' + tag + ': a plate that is not the narrow one keeps its name "N helpers" with no words for the failed ones: ' + JSON.stringify(wide.map((x) => x.label + ' | ' + x.title)));
    }
    if (nohelp) { /* issue 1600 (with FR-312): the narrow plate with a pencil and NO helpers keeps its word whole too: its own dot is not drawn */
      const np = r.seen.filter((x) => x.narrow && x.ren && !x.helped && x.word === 'Limit reached');
      assert.ok(np.every((x) => !x.ownDot), 'issue 1600: ' + tag + ': on the narrow plate with a pencil and no helpers the plate\'s own status dot is not drawn (asserted directly, so no font can hide it): ' + JSON.stringify(np.map((x) => x.ownDot)));
      assert.ok(np.every((x) => x.room >= NARROW_ROOM), 'issue 1600: ' + tag + ': on the narrow plate with no helpers the word keeps at least ' + NARROW_ROOM + ' px of room (the ellipsis of the line taken in): ' + JSON.stringify(np.map((x) => x.room)));
      assert.ok(np.length >= 1, 'issue 1600: ' + tag + ': a narrow plate with a pencil, no helpers and the word "Limit reached" is drawn (the case under test), saw ' + JSON.stringify(r.seen.map((x) => x.word + ' ' + x.pc + ' ' + x.plateW + ' ' + x.ren + ' ' + x.helped)));
      assert.deepStrictEqual(r.out.filter((o) => o.includes('"Limit reached"')), [], 'issue 1600: ' + tag + ': on the narrow plate with a pencil and no helpers the status word "Limit reached" is whole (its right end inside the content box, exact to 0.02 px)');
    }
    assert.deepStrictEqual(r.out, [], 'issue 1558: ' + tag + ': a plate\'s +N, status word and dots are whole (the strip of helpers gives way): ' + JSON.stringify(r.out));
    if (want) for (const [word, ...rest] of want) {
      const m = helped.filter((x) => x.word === word);
      assert.ok(m.length >= 1, 'issue 1558: ' + tag + ': a plate with helpers and the word "' + word + '" is drawn (the case under test), saw ' + JSON.stringify(helped.map((x) => x.word + ' ' + x.pc + ' ' + x.plateW + ' ' + x.t)));
      assert.ok(m.some((x) => x.shown >= 1), 'issue 1558: ' + tag + ': the helpers\' mark keeps a dot on the plate with "' + word + '" (the dots give way last): ' + JSON.stringify(m));
    }
    return r;
  };
  /* spec 102 FR-312, delta 2026-11-29 (issue 2206): every status word the plate can show, in the room the plate gives it. The table is the words of app.js's `stWord` (LABELS, the three overlays, "Paused", "Coffee break" and "Limit reached"); a word added there and not here fails at STATUS_WORDS. Each is drawn on every desk plate in the state the app gives it (or, for a word that only the lounge shows, in the tightest desk state: a waiting plate has the 1.5 px border): [word, state, set as the label]. */
  const WORDS = [['Working', 'working'], ['Thinking', 'thinking'], ['Waiting', 'waiting'], ['Error', 'error'], ['Limit reached', 'limit'], ['Retrying', 'working', 1], ['Compacting', 'working', 1], ['Failing', 'working', 1], ['Coffee break', 'waiting', 1], ['Paused', 'waiting', 1], ['Idle', 'waiting', 1], ['Done', 'waiting', 1], ['Asleep', 'waiting', 1], ['Starting', 'working', 1], ['Ended', 'waiting', 1], ['Not started', 'waiting', 1]];
  /* the words a label expression can give, FAIL CLOSED: only known shapes are read (a single-quoted, double-quoted or backtick literal without ${}, an empty string, null, undefined, the ternary of those, and the two calls `coffeeWord()`, `breakWord(a)` and `label(a,short)`, whose words are the Coffee break, Limit reached and LABELS words already in the table); any other expression (a variable, a call, a template with ${}) stops the driver at "STATUS_WORDS: fail closed", so a new shape cannot slip in unmeasured. A scan that knows quotes and brackets, so a comma, "?" or ":" inside a string or a call is no split; "?." and "??" are not a ternary. */
  const KNOWN_CALLS = new Set(['coffeeWord()', 'breakWord(a)', 'label(a,short)', 'label(a)']);
  /* a scan of JavaScript text that knows strings, template literals (with their ${} code, nested), comments and regex literals, so none of them is read as code: calls f(char, index, depth) for each code char outside strings and templates; f may return {jump: i} to carry on from i; returns the first other result of f */
  const REGEX_AFTER = /[(,=:[!&|?{};+\-*%<>~^]$|(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|else|do)\s*$/;
  const skipRe = (e, i) => { let k = i + 1, cls = false; for (; k < e.length; k++) { const c = e[k]; if (c === '\\') { k++; continue; } if (c === '\n') return -1; if (cls) { if (c === ']') cls = false; continue; } if (c === '[') cls = true; else if (c === '/') return k + 1; } return -1; };
  const skipSlash = (e, i) => { /* the end of a comment or regex literal that starts at the "/" at i, or -1 (a division) */
    const n = e[i + 1];
    if (n === '*') { const x = e.indexOf('*/', i + 2); return x < 0 ? e.length : x + 2; }
    if (n === '/' && (i === 0 || /\s|[;,{}()]/.test(e[i - 1]))) { const x = e.indexOf('\n', i); return x < 0 ? e.length : x; }
    const before = e.slice(Math.max(0, i - 12), i).replace(/\s+$/, '');
    if (n !== '/' && !/(\+\+|--)$/.test(before) && REGEX_AFTER.test(before)) return skipRe(e, i); /* a "/" after a postfix ++ or -- is a division (`q9++ / 2; // a "quote`) */
    return -1;
  };
  const skipCode = (e, i) => { let d = 0; for (; i < e.length; i++) { const c = e[i]; if (c === '/') { const k = skipSlash(e, i); if (k > 0) { i = k - 1; continue; } } if (c === "'" || c === '"') { for (i++; i < e.length && e[i] !== c; i++) if (e[i] === '\\') i++; continue; } if (c === '`') { i = skipTpl(e, i) - 1; continue; } if (c === '{') d++; else if (c === '}') { if (d === 0) return i; d--; } } return i; };
  function skipTpl(e, i) { for (i++; i < e.length; i++) { const c = e[i]; if (c === '\\') { i++; continue; } if (c === '`') return i + 1; if (c === '$' && e[i + 1] === '{') i = skipCode(e, i + 2); } return i; }
  const scanTop = (e, from, f) => {
    let d = 0;
    for (let i = from; i < e.length; i++) {
      const c = e[i];
      if (c === "'" || c === '"') { for (i++; i < e.length && e[i] !== c; i++) if (e[i] === '\\') i++; continue; }
      if (c === '`') { i = skipTpl(e, i) - 1; continue; }
      const r = f(c, i, d);
      if (r && typeof r === 'object') { i = r.jump - 1; continue; }
      if (r !== undefined) return r;
      if ('([{'.includes(c)) d++; else if (')]}'.includes(c)) d--;
    }
    return undefined;
  };
  const maskSource = (src) => { /* the same text with comments and regex literals blanked (line breaks kept), so every index is the index in the file; a "/*" or " //" inside a string is no comment */
    const out = src.split(''), blank = (a, b) => { for (let i = a; i < b; i++) if (out[i] !== '\n' && out[i] !== '\r') out[i] = ' '; };
    scanTop(src, 0, (c, i) => { if (c !== '/') return undefined; const k = skipSlash(src, i); if (k < 0) return undefined; blank(i, k); return { jump: k }; });
    return out.join('');
  };
  const wordsOfExpr = (e, where) => {
    e = e.trim();
    const qm = scanTop(e, 0, (c, i, d) => (d === 0 && c === '?' && e[i + 1] !== '.' && e[i + 1] !== '?' && e[i - 1] !== '?' ? i : undefined));
    if (qm !== undefined) { /* cond ? A : B: the ":" that pairs with the first "?" */
      let n = 0;
      const co = scanTop(e, qm + 1, (c, i, d) => { if (d !== 0) return undefined; if (c === '?' && e[i + 1] !== '.' && e[i + 1] !== '?' && e[i - 1] !== '?') n++; else if (c === ':') { if (n === 0) return i; n--; } return undefined; });
      if (co === undefined) assert.fail('issue 2206: STATUS_WORDS: fail closed: a ternary with no ":" in ' + where + ': ' + e.slice(0, 80));
      return [...wordsOfExpr(e.slice(qm + 1, co), where), ...wordsOfExpr(e.slice(co + 1), where)];
    }
    if (e === 'null' || e === 'undefined' || KNOWN_CALLS.has(e.replace(/\s+/g, ''))) return [];
    const m = e.match(/^'([^'\\]*)'$|^"([^"\\]*)"$|^`([^`\\$]*)`$/);
    if (m) { const w = m[1] ?? m[2] ?? m[3]; return w ? [w] : []; }
    return assert.fail('issue 2206: STATUS_WORDS: fail closed: a label expression the driver does not know how to read, in ' + where + ': ' + e.slice(0, 80) + ' (a literal, a ternary of literals, null, or coffeeWord/breakWord/label are read; give the new shape a reader and measure its words)');
  };
  const callArgs = (src, at) => { /* the top-level arguments of the call whose "(" is at `at` */
    const out = []; let from = at + 1;
    const end = scanTop(src, at, (c, i, d) => { if (c === ',' && d === 1) { out.push(src.slice(from, i)); from = i + 1; } else if (c === ')' && d === 1) { out.push(src.slice(from, i)); return i; } return undefined; });
    return end === undefined ? [] : out;
  };
  /* the CENSUS of `label` in the code (not strings, not comments): every occurrence that can WRITE a status label is either READ as one or listed here BY NAME as not a status label, with the reason; any other stops the driver at "STATUS_WORDS: fail closed", so a new site (a key in any position, an assignment on any variable, a computed or quoted key, Object.assign, a spread) cannot slip in. */
  const NOT_STATUS_OBJECTS = [ /* an object literal with a `state:` key (or a spread) whose `label:` is not a status word: [reason, test(keys, expression)] */
    ['palette-item: its label is the command name', (ks) => ks.has('run') && ks.has('kw')],
    ['tool-chip: its label is the tool name or command', (ks) => ks.has('tool')],
    ['helper-row-aria: its label is an aria text', (ks, e) => e === 'w.aria'],
    ['plate-aria: its label is the plate\'s aria text', (ks) => ks.has('word') && ks.has('tip')],
  ];
  const NOT_STATUS_ASSIGNS = [ /* `x.label = expr` on a variable that never goes into setState */
    ['c.label=l', 'a tool-call chip\'s label'], ["c.label=''", 'a tool-call chip\'s label'], ['d.label=wl.text', 'a grant dialog\'s label'],
  ];
  const NOT_STATUS_QUOTED = [["document.createElement('label')", 'the HTML element <label>']];
  /* the EXACT census of app.js's `label` tokens (code, not strings or templates): one number per class; a token added, removed or moved to another class fails at LABEL_CENSUS with the classes that moved. read = status-key + status-assign; listed:* are the named exclusions above; key-other = object keys with no state:/paused:/spread (menus, dialogs, chips); the rest are not writes (reads, calls, variables, parameters, destructuring). */
  const LABEL_CENSUS = { 'status-key': 3, 'status-assign': 2, 'listed:palette-item': 3, 'listed:tool-chip': 7, 'listed:helper-row-aria': 1, 'listed:plate-aria': 2, 'listed:chip-or-dialog-assign': 3, 'listed:setState-body-pass-on': 1, 'listed:quoted-createElement': 1, 'key-other': 174, 'destructure': 2, 'member-read': 42, 'call': 6, 'identifier': 50 }; /* 297 tokens; spec 106 T009: the Ctrl+K palette's new Brain view action is a palette-item (its label is the command name: it has run and kw), not a status label (listed:palette-item 2 -> 3);  spec 120 stage 2 slice 2a-1: chipArg's fail-closed returns went (key-other -4) and the adapters' cut labels read chipArg(...).label (member-read +1), none a status label */
  const closed = (what) => assert.fail('issue 2206: STATUS_WORDS: fail closed: ' + what + ' (read it as a status label in the census of statusWordsOfSource, or list it by name as not one, with the reason; its words must be measured)');
  const statusWordsOfSource = () => { /* the words the renderer can put on a plate, read from app.js (patterns that need no line ending, so CRLF is no matter). ARCADE_MUTANT=new* (test only; newtoolkey, newnostate, newdestruct die at LABEL_CENSUS, newgetter at fail closed, newor|newnullish|newpostfix at STATUS_WORDS): the text read gains one more label of that shape while everything stays; the unmutated code passes. newover|newset|newternary|newvarstate|newlazy|newback|newassign|newlivecond: a word the check must name at STATUS_WORDS; newunknown|newagassign|newcomputed: a site or expression that must stop at "STATUS_WORDS: fail closed"; newlabelfirst|newstatevar|newobjassign|newspread: a label before the state, after a variable state, in Object.assign, in a spread object; newcomment|newslash: a string holding "/*" or " //" before a label, which a comment strip that ignores strings would blank. */
    let src = fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'app.js'), 'utf8');
    if (MUT === 'newover') src = src.replace("?'Retrying':", "?'Retrying':q ? 'Rate limited':");
    const ADD = {
      newset: "setState(a,'waiting','Asking',null)", newternary: "setState(a,ok?'done':'error',ok?'Done':'Halted',null)", newvarstate: "setState(a,a.state,'Held',null)",
      newlazy: "LIVE.agents.push({id:1,state:'idle',label:info.lazy?'Parked':null})", newback: "setState(a,'waiting',`Parked`,null)", newassign: "a.label='Parked';",
      newlivecond: "LIVE.agents.push({id:1,state:'idle',label:info.x?'Parked':''})", newunknown: "setState(a,'waiting',someVar,null)",
      newlabelfirst: "LIVE.agents.push({label:'Parked',id:1,state:'idle'})", newstatevar: "LIVE.agents.push({id:1,state:s,label:'Parked'})", newagassign: "ag.label='Parked';",
      newcomputed: "a['label']='Parked';", newobjassign: "Object.assign({},a,{label:'Parked'})", newspread: "const x={...a,label:'Parked'};",
      newor: "a.label ||= 'Parked';", newnullish: "a.label ??= 'Parked';", newgetter: "const o2={get label(){return 'Parked';}};", newdestruct: "const {label:l9}=a;", newnostate: "const o1={id:1,label:'Parked'};",

      newcomment: "const s1='/*';setState(a,'waiting','Parked',null);const t1='*/';", newslash: "const u1=' //';setState(a,'waiting','Parked',null)",
    };
    if (MUT === 'newpostfix') src = "let q9=1;q9++ / 2; // a \"quote\nconst o3={state:1,label:'Parked'};\n" + src; /* the shape that derailed the scan (a \"/\" after a postfix ++ read as a regex start), then a status label, before all the real code */
    if (ADD[MUT]) src += '\n' + ADD[MUT];
    if (MUT === 'newtoolkey') { const t = src.replace("state:'idle',label:info.lazy?'Not started':null", "state:'idle',tool:1,label:info.lazy?'Not started':null"); assert.notStrictEqual(t, src, 'mutation did not apply: newtoolkey'); src = t; } /* the live agent object gains a `tool` key: its label must not silently drop out of the read (the census counts it) */
    src = maskSource(src); /* the code, not what the comments say */
    const lab = src.match(/const LABELS=\{([^}]*)\}/), st = src.match(/const stWord = ([^\r\n]*)/), cof = src.match(/const coffeeWord=\(\)=>['"]([^'"]+)['"]/), lim = src.match(/const LIMIT_WORD=['"]([^'"]+)['"]/), lbl = src.match(/const label = [^\r\n]*/);
    assert.ok(lab && st && cof && lim && lbl, 'issue 2206: STATUS_WORDS: the status word table of app.js (LABELS, stWord, label, coffeeWord, LIMIT_WORD) is where the driver reads it; it moved');
    const lit = [...wordsOfExpr(st[1].split('=>').slice(1).join('=>').replace(/[\s;]+$/, ''), 'stWord')];
    const agentVars = new Set(['a']); /* the receivers of a status label: what setState is given as its first argument */
    for (const m of src.matchAll(/(?<![\w$])setState\(/g)) { if (/function\s+$/.test(src.slice(Math.max(0, m.index - 12), m.index))) continue; const args = callArgs(src, m.index + m[0].length - 1); if (args.length >= 1) agentVars.add(args[0].trim()); if (args.length >= 3) lit.push(...wordsOfExpr(args[2], 'the third argument of setState at ' + m.index)); } /* a label given to setState reaches the plate through a.label */
    /* the braces of the file: object literals and blocks, innermost found by position */
    const stack = [], braces = [];
    scanTop(src, 0, (c, i) => { if (c === '{') stack.push(i); else if (c === '}' && stack.length) braces.push({ lo: stack.pop(), hi: i }); return undefined; });
    braces.sort((x, y) => x.lo - y.lo);
    const innermost = (i) => { let best = null; for (const o of braces) { if (o.lo > i) break; if (o.hi > i) best = o; } return best; };
    const assignArgs = []; /* the object literals that are arguments of Object.assign */
    for (const m of src.matchAll(/Object\.assign\(/g)) { let from = m.index + m[0].length; for (const arg of callArgs(src, m.index + m[0].length - 1)) { const t = arg.trimStart(); if (t[0] === '{') assignArgs.push(from + (arg.length - t.length)); from += arg.length + 1; } }
    const partsOf = (o) => { const parts = []; let st0 = o.lo + 1; scanTop(src, o.lo, (c, i, d) => { if (d === 1 && c === ',') { parts.push([st0, i]); st0 = i + 1; } else if (d === 1 && c === '}') return i; return undefined; }); parts.push([st0, o.hi]); return parts.map(([x, y]) => src.slice(x, y).trim()); };
    const ssAt = src.indexOf('function setState('), ssBody = ssAt < 0 ? -1 : src.indexOf('{', ssAt), ssTo = ssBody < 0 ? -1 : scanTop(src, ssBody, (c, i, d) => (c === '}' && d === 1 ? i : undefined)); /* setState's own body passes its `label` parameter on to a.label: the call sites above are what it is given */
    const census = {}; /* every `label` token of the code, by class: the exact totals are asserted in wordCases (LABEL_CENSUS), so any token added, removed or moved to another class changes a number */
    const tally = (k) => { census[k] = (census[k] || 0) + 1; };
    scanTop(src, 0, (c, i) => {
      if (c !== 'l' || !src.startsWith('label', i) || /[\w$]/.test(src[i - 1] || '') || /[\w$]/.test(src[i + 5] || '')) return undefined;
      let pe = i; while (pe > 0 && /\s/.test(src[pe - 1])) pe--; const before = src.slice(Math.max(0, pe - 200), pe), pv = before.slice(-1), rest = src.slice(i + 5, i + 600).trimStart();
      if (pv === '.') {
        const op = rest.match(/^(?:\|\||\?\?|&&|\+|-|\*)?=(?!=)/); /* `x.label = e` and the compound forms `||=`, `??=`, `&&=`, `+=` */
        if (!op) { tally('member-read'); return undefined; }
        const recv = (before.slice(0, -1).match(/[\w$]+(?:\.[\w$]+)*$/) || [''])[0], e = (rest.slice(op[0].length).match(/^[^;\r\n]*/) || [''])[0].trim();
        if (i > ssBody && i < ssTo) { tally('listed:setState-body-pass-on'); return undefined; }
        if (agentVars.has(recv)) { tally('status-assign'); lit.push(...wordsOfExpr(e, 'an assignment to ' + recv + '.label at ' + i)); } /* a compound operator reads its right side the same */
        else if (NOT_STATUS_ASSIGNS.some(([x]) => x === recv + '.label=' + e)) tally('listed:chip-or-dialog-assign');
        else closed('an assignment to ' + recv + '.label (a variable that never goes into setState) at ' + i + ': ' + e.slice(0, 60));
        return undefined;
      }
      if (/(?:^|[^\w$.])(?:get|set)$/.test(before) && rest[0] === '(') closed('a getter or setter named label at ' + i);
      if ((pv === '{' || pv === ',') && (rest[0] === ':' || rest[0] === ',' || rest[0] === '}')) { /* a key of an object literal, a shorthand one, or a destructuring pattern */
        const o = innermost(i); if (!o) { tally('key-unplaced'); return undefined; }
        let after = o.hi + 1; while (after < src.length && /\s/.test(src[after])) after++;
        if (src[after] === '=' && src[after + 1] !== '=' && src[after + 1] !== '>') { tally('destructure'); return undefined; }
        const parts = partsOf(o), ks = new Set(parts.map((t) => (t.startsWith('...') ? '...' : (t.match(/^([\w$]+)\s*(?::|$)/) || [])[1])));
        if (!(ks.has('state') || ks.has('paused') || ks.has('...') || assignArgs.includes(o.lo))) { tally('key-other'); return undefined; } /* a menu, dialog or chip object without a state key: counted, so a new one changes the total */
        const part = parts.find((t) => /^label\s*(:|$)/.test(t)), e = part.replace(/^label\s*:?\s*/, '').trim() || 'label', named = NOT_STATUS_OBJECTS.find(([, test]) => test(ks, e));
        if (named) { tally('listed:' + named[0].split(':')[0]); return undefined; } /* listed by name above */
        tally('status-key');
        lit.push(...wordsOfExpr(e, 'a label of a status object at ' + i));
        return undefined;
      }
      tally(rest[0] === '(' ? 'call' : 'identifier'); /* a function, a variable, a parameter, an expression */
      return undefined;
    });
    for (const q of src.matchAll(/(['"`])label\1/g)) { const ctx = src.slice(Math.max(0, q.index - 30), q.index + 8); if (!NOT_STATUS_QUOTED.some(([x]) => ctx.includes(x))) closed('a quoted "label" (a computed or quoted key, defineProperty) at ' + q.index + ': ' + ctx.trim()); tally('listed:quoted-createElement'); }
    return { words: [...new Set([...lab[1].matchAll(/:\s*['"]([^'"]+)['"]/g)].map((m) => m[1]).concat(lit, [cof[1], lim[1]], /['"]Paused['"]/.test(lbl[0]) ? ['Paused'] : []))].sort(), census };
  };
  /* ARCADE_MUTANT=longword (test only, a text mutant: no file is patched, so no CRLF case): the word "Coffee break" is drawn as "Coffee break until Friday"; the narrow plate must fail at the label "the status word ... is whole and inside the content box" */
  const wordRooms = async (tag, w, h, n, helpers, { narrow }) => {
    await loadArcade(w, h, n, { simfreeze: '1', simhelpers: String(helpers) });
    if (WIDE) await wideFont();
    if (WIDE) await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(WIDE_CSS)};document.head.appendChild(s);})();0`);
    const rows = [];
    for (const [word0, state, lab] of WORDS) {
      const word = MUT === 'longword' && word0 === 'Coffee break' ? 'Coffee break until Friday' : word0;
      await js(`(()=>{const U=window.__durbarSimUi;U.agents().filter(a=>!a.parent).forEach((a)=>{a.state=${jsLiteral(state)};${jsLiteral(!!(lab || word !== word0))}?a.label=${jsLiteral(word)}:delete a.label;});U.render();})();0`);
      await must(`(()=>{const P=[...document.querySelectorAll('#stage .ro-plate[data-id]:not(.lounge)')];return P.filter(p=>p.classList.contains('st-' + ${jsLiteral(state)})&&p.textContent.includes(${jsLiteral(word)})).length>=${jsLiteral(Math.min(8, n))};})()`, 'at least ' + Math.min(8, n) + ' desk plates drawn ' + state + ' with the word ' + word, 8000);
      const r = await js(PLATES(false));
      const m = r.seen.filter((x) => !/\blounge\b/.test(x.pc) && x.word === word && !!x.narrow === narrow);
      assert.ok(m.length >= 1, 'issue 2206: ' + tag + ': a ' + (narrow ? 'narrow' : 'wide') + ' desk plate with the word "' + word + '" is drawn (the case under test), saw ' + JSON.stringify(r.seen.map((x) => x.word + ' ' + x.plateW)));
      assert.deepStrictEqual(r.out.filter((o) => o.includes('"' + word + '"')), [], 'issue 2206: ' + tag + ': the status word "' + word + '" is whole and inside the content box');
      if (!MUT && narrow && helpers === 3 && word0 === 'Coffee break') await H.shot(path.join(OUT, `102-arcade-narrow-coffee-break-${w}x${h}.png`), { prep: 'calm', settle: true, tag: '102-arcade', what: 'narrow-coffee-break' }); /* a picture of the case, looked at in the PR */
      const rooms = m.map((x, i) => (MUT === 'nanroom' && word0 === 'Working' && i === 0 ? NaN : x.room)); /* ARCADE_MUTANT=nanroom (test only): one plate's room is NaN; must fail at "a finite number" */
      rows.push({ word, plates: [...new Set(m.map((x) => x.plateW))].join('/'), cbox: Math.min(...m.map((x) => x.cbox)), room: Math.min(...rooms), finite: rooms.every(Number.isFinite), helped: m.some((x) => x.helped) });
    }
    console.log('[102-arcade] word rooms', tag, JSON.stringify(rows));
    assert.deepStrictEqual(rows.filter((x) => !x.finite), [], 'issue 2206: ' + tag + ': every plate\'s room is a finite number for every word (a NaN or a missing room must not pass the floor)');
    const tight = rows.filter((x) => !(Number.isFinite(x.room) && x.room >= NARROW_ROOM));
    assert.deepStrictEqual(tight, [], 'issue 2206: ' + tag + ': every status word keeps at least ' + NARROW_ROOM + ' px of room to the content box (measured [word, plate width, content box, room]): ' + JSON.stringify(rows.map((x) => [x.word, x.plates, x.cbox, x.room])));
    return rows;
  };
  const wordCases = async (w, h) => {
    const listed = WORDS.map((x) => x[0]).sort();
    const sw = statusWordsOfSource();
    assert.deepStrictEqual(sw.words, listed, 'issue 2206: STATUS_WORDS: the words app.js can put on a plate are exactly the ones this driver measures (a word added there needs a row in WORDS, so its room is measured)');
    const moved = Object.fromEntries([...new Set([...Object.keys(LABEL_CENSUS), ...Object.keys(sw.census)])].filter((k) => (LABEL_CENSUS[k] || 0) !== (sw.census[k] || 0)).map((k) => [k, (LABEL_CENSUS[k] || 0) + ' -> ' + (sw.census[k] || 0)]));
    assert.deepStrictEqual(moved, {}, 'issue 2206: LABEL_CENSUS: the `label` tokens of app.js changed (expected -> found, by class; total expected ' + Object.values(LABEL_CENSUS).reduce((x, y) => x + y, 0) + '): read each new or moved one as a status label or list it by name as not one, then update the numbers; a status object that lost or gained a key, or a new key/getter/destructuring/compound assignment, shows here');
    await wordRooms(w + 'x' + h + ' narrow 122 px, pencil, a failed helper (+3!)', w, h, 24, 3, { narrow: true });
    if (w < 1280) return; /* a window of 1100 px has the one narrow case above (every plate 122 px, no wide plate) */
    await wordRooms(w + 'x' + h + ' narrow 122 px, pencil, no helpers', w, h, 24, 0, { narrow: true });
    for (const n of [15, 8, 4, 3]) await wordRooms(w + 'x' + h + ' wide plates, ' + n + ' agents', w, h, n, 3, { narrow: false }); /* every scene the layout draws between the narrow cabinet and the fewest agents */
  };
  /* the narrow cases at one window size (the narrow cabinet: 24 agents, no strip, plate 122 px) */
  const narrowCases = async (w, h) => {
    /* the narrow cabinet's plate (122 px, a pencil: 20+ agents have no strip): the longest word, with a failed helper (simhelpers 3) and with none (simhelpers 2) */
  /* spec 102 FR-311 (#1564, round 3), kept in the merge: in a font still wider than the narrow plate allows (here 1.4 px of letter spacing on the word: about 18 px wider) the word is cut, and it must end in an ellipsis inside its box, never run under the pencil or out of the plate, with the +N whole. Mutants noell (a clip: no ellipsis) and spill (overflow visible) die at this label. With the geometry of FR-312 round 5 the plate needs no cut in Verdana or DejaVu: the allowance is used only here. */
  {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: '3' });
    await js(`(()=>{const U=window.__durbarSimUi;U.agents().filter(a=>!a.parent).forEach((a)=>{a.state='limit';delete a.label;});U.render();})();0`);
    await must(`(()=>{const P=[...document.querySelectorAll('#stage .ro-plate[data-id]:not(.lounge)')];return P.length>0&&P.every(p=>p.classList.contains('st-limit'));})()`, 'every plate drawn limit (squeeze)', 8000);
    if (MUT === 'noell' || MUT === 'spill') await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(MUTS[MUT])};document.head.appendChild(s);})();0`);
    /* the word is made 8 px wider than the room it has, whatever the font (a fixed spacing cut it in Verdana and DejaVu but not in Segoe UI on Windows CI, round 9 of #1599) */
    await js(`(()=>{for(const p of document.querySelectorAll('#stage .ro-plate.cab-narrow.has-help')){const w=p.querySelector('.ro-wd'),t=w.firstChild,r=document.createRange();r.selectNodeContents(t);const cs=getComputedStyle(p),right=p.getBoundingClientRect().right-parseFloat(cs.borderRightWidth)-parseFloat(cs.paddingRight),room=right-p.querySelector('.ro-hc').getBoundingClientRect().right-r.getBoundingClientRect().width;w.style.setProperty('letter-spacing',((room+8)/t.data.length)+'px','important');}})();0`);
    if (MUT === 'squeezefit') await js(`(()=>{for(const w of document.querySelectorAll('#stage .ro-plate .ro-wd'))w.style.setProperty('letter-spacing','0px','important');})();0`); /* the word made to fit: the case must notice it is no longer cut */
    const sq = await js(PLATES(false, true));
    const sn = sq.seen.filter((x) => x.narrow && x.helped && x.word === 'Limit reached');
    assert.ok(sn.length >= 1, 'issue 1558: ' + w + 'x' + h + ' narrow squeezed: a narrow plate with helpers and "Limit reached" is drawn (the case for the ellipsis)');
    assert.ok(sn.every((x) => x.cut === true), 'issue 1558: ' + w + 'x' + h + ' narrow squeezed: the word is cut (its clipping box overflows), or this case would not test the ellipsis at all: ' + JSON.stringify(sn.map((x) => x.cut)));
    assert.deepStrictEqual(sq.out.filter((o) => sn.some((x) => o.startsWith(x.id + ' '))), [], 'issue 1558: ' + w + 'x' + h + ' narrow squeezed: where the word does not fit it ends in an ellipsis inside its own box (not a clip, not a spill under the pencil), and the +N stays whole');
  }
  for (const hv of ['waiting', 'limit']) {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: '3' });
    await markCheck(w + 'x' + h + ' narrow limit helper ' + hv, {}, { states: 'limit', urgent: true, helper: hv });
  }
  for (const [hn, urgent] of [['3', true], ['2', false]]) {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: hn });
    await markCheck(w + 'x' + h + ' narrow limit ' + (urgent ? 'failed helper' : 'no failed helper'), {}, { states: 'limit', urgent });
    if (urgent && !MUT) await H.shot(path.join(OUT, `102-arcade-narrow-plate-${w}x${h}.png`), { prep: 'calm', settle: true, tag: '102-arcade', what: 'narrow-plate' });
  }
  /* the narrow plate with helpers and NO pencil (a session that cannot be renamed; the content box is 106 px, not 96): the same word, mark and name */
  {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: '3' });
    await markCheck(w + 'x' + h + ' narrow limit failed helper no pencil', {}, { states: 'limit', urgent: true, nopencil: true });
  }
  /* a Working plate on the narrow cabinet with a failed helper: the plate draws no own dot, so the picture shows what a reader sees of the state (the word, the border, the marquee) beside the helper's red dot */
  {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: '3' });
    await js(`(()=>{const U=window.__durbarSimUi;U.agents().filter(a=>!a.parent).forEach((a)=>{a.state='working';delete a.label;});U.render();})();0`);
    await must(`(()=>{const P=[...document.querySelectorAll('#stage .ro-plate[data-id]:not(.lounge)')];return P.filter(p=>p.classList.contains('st-working')).length>=10;})()`, 'at least 10 plates drawn working', 8000);
    if (MUTS[MUT]) await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(MUTS[MUT])};document.head.appendChild(s);})();0`);
    if (WIDE) await wideFont();
    if (WIDE) await js(`(()=>{const s=document.createElement('style');s.textContent=${jsLiteral(WIDE_CSS)};document.head.appendChild(s);})();0`);
    const wk = await js(PLATES());
    assert.ok(wk.seen.some((x) => x.narrow && x.pc.includes('st-working')), 'issue 1574: ' + w + 'x' + h + ' narrow working: a narrow plate not waiting or at its limit is drawn (the case for the 1 px border)');
    borderByState(w + 'x' + h + ' narrow working', wk.seen);
    const wp = wk.seen.filter((x) => x.narrow && x.helped && x.word === 'Working' && x.shown >= 1);
    assert.ok(wp.length >= 1, 'issue 1574: ' + w + 'x' + h + ' narrow working: a narrow plate with helpers, the word "Working" and at least one helper mark shown is drawn (the case for the gap), saw ' + JSON.stringify(wk.seen.filter((x) => x.narrow && x.helped).slice(0, 3).map((x) => [x.word, x.shown, x.gap])));
    assert.ok(wp.every((x) => x.gap !== null && x.gap >= MARK_GAP - 0.02), 'issue 1574: ' + w + 'x' + h + ' narrow working: the last helper mark shown is at least ' + MARK_GAP + ' px from the word (measured between the mark\'s right edge and the word\'s left edge), so it cannot read as the plate\'s own state: ' + JSON.stringify(wp.map((x) => [x.shown, x.gap])));
    assert.ok(wp.every((x) => x.step.every((d) => Math.abs(d - 2) <= 0.02)), 'issue 1574: ' + w + 'x' + h + ' narrow working: the helper marks are 2 px apart (the gap before the word is the one 4 px): ' + JSON.stringify(wp.map((x) => x.step)));
    assert.ok(wp.every((x) => x.urgentShown === 1), 'issue 1574: ' + w + 'x' + h + ' narrow working: the failed helper\'s mark is among those shown: ' + JSON.stringify(wp.map((x) => x.urgentShown)));
    if (!MUT) await H.shot(path.join(OUT, `102-arcade-narrow-working-${w}x${h}.png`), { prep: 'calm', settle: true, tag: '102-arcade', what: 'narrow-working' });
  }
  /* issue 1600: the same plate with a pencil and no helpers at all */
  {
    await loadArcade(w, h, 24, { simfreeze: '1', simhelpers: '0' });
    await markCheck(w + 'x' + h + ' narrow limit no helpers', {}, { states: 'limit', nohelp: true });
  }
  await wordCases(w, h); /* issue 2206: every status word, narrow and wide plates */
  };

  /* the narrow cases that are not per window size: a small window, a resize, and the gate (the other worlds' plates) */
  const narrowTail = async () => {
  /* a small window (the narrow cabinet at 24 agents is drawn there too) */
  await narrowCases(1100, 800);
  /* a resize: plates drawn wide (15 agents at 1280x800: 146 px, a fallback plate with helpers) become the narrow cabinet's when the window shrinks, and the count gains its mark and the plate its name's words at once (the helpers' markup is keyed by their states and by the plate being the narrow one; a key without the narrow flag would leave the old count) */
  await loadArcade(1280, 800, 15, { simfreeze: '1', simhelpers: '3' });
  await must(`document.querySelectorAll('#stage .ro-plate.has-help').length>=10`, 'the 15 agents\' plates with helpers at 1280x800', 15000);
  assert.strictEqual(await js(`document.querySelectorAll('#stage .ro-plate.cab-narrow').length`), 0, 'issue 1574: resize: no narrow plate at 15 agents and 1280x800 (the starting point)');
  ctx.win.setContentSize(1100, 800);
  await must(`document.querySelectorAll('#stage .ro-plate.cab-narrow.has-help').length>=5`, 'the plates become the narrow cabinet\'s after the window shrinks to 1100x800', 15000);
  await must(`[...document.querySelectorAll('#stage .ro-plate.cab-narrow.has-help')].every(p=>!p.querySelector('.ro-help .dot.error')||(p.querySelector('.ro-hm')&&p.querySelector('.ro-hc').textContent.includes('!')))`, 'issue 1574: resize: every narrow plate with a failed helper has the marked count after the resize (a stale count has no mark)', 8000);
  /* spec 102 FR-312, the gate (second read of #1599): the narrow-plate rules (the "+N!" mark, the name's failed-or-waiting words) are the arcade's alone. The default and the cave Real office draw plates as narrow as 122 px too (a strip-less fallback, 097 FR-308, at 800x600 with 20 agents the narrowest plate is 86 px): such a plate with a failed helper keeps FR-308's name ". N helpers. Open chat panel." and has no mark. Mutant ARCADE_MUTANT=worldgate: the arcade's rules on every plate of that width (the gate removed). */
  for (const world of ['photo', 'cave']) {
    await H.load({ w: 800, h: 600, query: { officeview: 'real', simfreeze: '1', simhelpers: '3', sim: '20', ...(world === 'cave' ? { worldflags: 'cave', world: 'cave' } : {}) }, ready: `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`, settle: false });
    await must(`document.querySelectorAll('#stage .ro .ro-plate.has-help').length>=10`, world + ' 800x600: the strip-less plates with helpers are drawn', 15000);
    if (MUT === 'worldgate') await js(`(()=>{for(const p of document.querySelectorAll('#stage .ro-plate.has-help')){if(p.getBoundingClientRect().width>122.5||!p.querySelector('.ro-help .dot.error,.ro-help .dot.waiting'))continue;p.setAttribute('aria-label',p.getAttribute('aria-label').replace(/(\\. \\d+ helpers?)\\./,'$1, 1 failed or waiting.'));const m=document.createElement('span');m.className='ro-hm';m.textContent='!';p.querySelector('.ro-help').appendChild(m);}})();0`);
    const g = await js(`[...document.querySelectorAll('#stage .ro-plate.has-help')].filter(p=>p.getBoundingClientRect().width<=122.5&&p.querySelector('.ro-help .dot.error,.ro-help .dot.waiting')).map(p=>({id:p.dataset.id,w:Math.round(p.getBoundingClientRect().width),n:p.querySelectorAll('.ro-help .dot').length,label:p.getAttribute('aria-label')||'',title:p.getAttribute('title')||'',mark:!!p.querySelector('.ro-hm')}))`);
    assert.ok(g.length >= 1, 'issue 1574: ' + world + ' 800x600: a plate of 122.5 px or less with helpers and a failed helper is drawn (the case for the gate), saw none');
    assert.ok(g.every((x) => !x.mark && !x.label.includes('failed or waiting') && !x.title.includes('failed or waiting') && /\. \d+ helpers?\. Open chat panel\.$/.test(x.label)), 'issue 1574: ' + world + ' 800x600: a default or cave plate that is as narrow as the arcade\'s keeps FR-308\'s name "N helpers" and has no mark (the narrow-plate rules are the arcade\'s alone): ' + JSON.stringify(g.slice(0, 3)));
    console.log('[102-arcade] ' + world + ' 800x600 narrow plates with a failed helper', g.length, 'narrowest', Math.min(...g.map((x) => x.w)));
  }
  };

  /* spec 102 FR-406 made complete (issue 2055): the places a page load does not reach, with the switch on: the hover card (it draws no person; a request it made would show),
     a chat (the rail and the header portrait) and the inbox; the lounge and a lobby visitor are on the page */
  const hdWalk = async () => {
    await loadArcade(1440, 900, 15, { simfreeze: '1' });
    const reach = await js(`({lounge:document.querySelectorAll('#stage .ro-plate.lounge').length,visitors:document.querySelectorAll('#stage img.ro-visitor').length})`);
    console.log('[102-arcade] FR-406 walk reaches', JSON.stringify(reach));
    assert.ok(reach.lounge > 0 && reach.visitors > 0, 'FR-406: the walk reaches a lounge seat and a lobby visitor: ' + JSON.stringify(reach));
    await noOld('FR-406 walk, 15 agents with the lounge and the lobby');
    const c = await js(`(()=>{const r=document.querySelector('#stage .ro-plate:not(.lounge)').getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)}})()`);
    ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: c.x, y: c.y });
    await must(`!!document.getElementById('roZoom')`, 'the hover card', 4000);
    await noOld('FR-406 walk, the hover card');
    ctx.win.webContents.sendInputEvent({ type: 'mouseMove', x: 2, y: 2 });
    const id = await js(`window.__durbarSimUi.agents().filter(a=>!a.parent)[0].id`);
    await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(id)})`);
    await must(`!!document.querySelector('#roPortrait img')&&document.querySelectorAll('#stripList .sav img').length>0`, 'the chat header portrait and the rail\'s faces');
    await noOld('FR-406 walk, a chat');
    await js(`document.getElementById('backBtn').click()`);
    await js(`document.getElementById('inboxBtn').click()`);
    await must(`!!document.querySelector('#inboxDlg .inbox-dlg')`, 'the inbox');
    await noOld('FR-406 walk, the inbox');
    await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));0`);
    /* Your door (its own flag, `door=1`): it opens at the start with agents waiting, its faces are the 24 px avatars */
    await loadArcade(1440, 900, 15, { simfreeze: '1', door: '1' });
    await must(`document.querySelectorAll('#doorFaces img').length>0`, 'Your door\'s faces', 10000);
    await noOld('FR-406 walk, Your door');
    };
  if (process.env.ARCADE_CASES === 'narrow') { /* test only: the wide-font entry runs the narrow cases alone */
    for (const [w, h] of SIZES) await narrowCases(w, h);
    await narrowTail();
    console.log('[102-arcade] ran narrow cases only (ARCADE_CASES=narrow): ' + SIZES.map(([w, h]) => w + 'x' + h).join(', ') + ' (limit, helper waiting and limit, no pencil, no helpers, Working, squeezed), small window 1100x800, resize, gate (default and cave office at 800x600)');
    return;
  }


  // ---- no flag since the flip (spec 102 T230): a stored choice draws the arcade with its own people, and it is offered (restoring the flag fails here) ----
  await H.load({ w: 1440, h: 900, query: { officeview: 'real' }, ready: REAL, settle: false });
  await js(`localStorage.setItem('durbar.world','retro');0`);
  await H.load({ w: 1440, h: 900, query: { officeview: 'real' }, ready: REAL, settle: false });
  await must(PICS, 'the pictures');
  assert.strictEqual(await js(`(()=>{const r=document.querySelector('#stage .ro');return r.dataset.world+' '+r.dataset.set})()`), 'retro retro', 'no flag: a stored retro draws the arcade and its people');
  assert.strictEqual(await packs(), 'sets/retro worlds/retro', 'no flag: only the arcade\'s files are asked for: ' + await packs());
  await js(`window.DurbarScreens.openSettings();0`);
  await must(`!!document.querySelector('#wrGroup [data-world="photo"]')`, 'Settings');
  assert.strictEqual(await js(`!![...document.querySelectorAll('#wrGroup [data-world]')].find(b=>b.dataset.world==='retro')`), true, 'no flag: the arcade is offered');
  await js(`document.getElementById('scrClose').click();localStorage.removeItem('durbar.world');0`);

  /* what overlaps what, on the page's own boxes */
  const OVER = `(()=>{const R=e=>e.getBoundingClientRect(),hit=(a,b)=>a.left<b.right-0.5&&b.left<a.right-0.5&&a.top<b.bottom-0.5&&b.top<a.bottom-0.5;
    const seen=(s)=>[...document.querySelectorAll('#stage '+s)].filter(e=>e.getClientRects().length);
    const name=(e)=>e.className.split(' ')[0]+':'+(e.dataset.id||e.dataset.folder||e.dataset.for||e.textContent).slice(0,14);
    const groups=[['.ro-plate','.ro-plate'],['.ro-sign','.ro-sign'],['.ro-plate','.ro-sign'],['.ro-marquee','.ro-marquee'],['.ro-marquee','.ro-sign'],['.ro-marquee','.ro-plate'],['.ro-cue:not(.cue-none)','.ro-plate'],['.ro-cue:not(.cue-none)','.ro-marquee'],['.ro-cue:not(.cue-none)','.ro-cue:not(.cue-none)'],['.ro-cue:not(.cue-none)','.ro-sign'],['.ro-bub','.ro-sign'],['.ro-bub','.ro-plate'],['.ro-bub','.ro-marquee'],['.ro-bang','.ro-sign'],['.ro-bang','.ro-plate'],['.ro-dots','.ro-sign'],['.ro-chip','.ro-lplate'],['.ro-chip','.ro-chip'],['.ro-lplate','.ro-lplate'],['.ro-away','.ro-marquee'],['.ro-away','.ro-plate'],['.ro-away','.ro-stext'],['.ro-away','.ro-sign'],['.ro-visitor','.ro-sign'],['.ro-cab','.ro-cab'],['.ro-cab','.ro-fx'],['.ro-person','.ro-sign'],['.ro-stext','.ro-sign'],['.ro-stext','.ro-plate']];
    const out=[];for(const [p,q] of groups){const P=seen(p),Q=seen(q);for(const a of P)for(const b of Q)if(a!==b&&!(p===q&&P.indexOf(a)>P.indexOf(b))&&hit(R(a),R(b)))out.push(name(a)+' on '+name(b));}return out;})()`;
  const LUM = `const lum=(c)=>{const m=c.match(/[\\d.]+/g).map(Number),f=(v)=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(m[0])+0.7152*f(m[1])+0.0722*f(m[2]);};const bgOf=(e)=>{for(let x=e;x;x=x.parentElement){const c=getComputedStyle(x).backgroundColor,m=c.match(/[\\d.]+/g).map(Number);if(m.length<4||m[3]>0.5)return c;}return 'rgb(255,255,255)';};const ratio=(a,b)=>{const l=[lum(a),lum(b)].sort((x,y)=>y-x);return (l[0]+0.05)/(l[1]+0.05);};`;
  const TEXT = '(()=>{' + LUM + `const small=[],low=[];for(const e of document.querySelectorAll('#stage .ro-plate .ro-l2,#stage .ro-marquee,#stage .ro-sign b,#stage .ro-stext .ro-sl,#stage .ro-away')){if(!e.getClientRects().length||!e.textContent.trim())continue;const c=getComputedStyle(e),px=parseFloat(c.fontSize);if(px<(e.classList.contains('ro-marquee')?12:10.5))small.push(e.className+' '+px);const r=ratio(c.color,bgOf(e));if(r<4.5)low.push(e.className+' '+r.toFixed(2)+' '+c.color);}return {small,low};})()`;

  for (const [w, h] of SIZES) for (const n of [3, 4, 8, 15]) {
    const tag = `${n} agents at ${w}x${h}`;
    await loadArcade(w, h, n);
    assert.strictEqual(await js(`(()=>{const r=document.querySelector('#stage .ro');return r.dataset.world+' '+r.dataset.set})()`), 'retro retro', tag + ': the arcade with its set');
    assert.strictEqual(await packs(), 'sets/retro worlds/retro', tag + ': only its own files: ' + await packs());
    for (let i = 0; i < 50 && !(roomFetched('wall-night').some((e) => e.status === 200) && roomFetched('floor-night').some((e) => e.status === 200)); i++) await ctx.sleep(100);
    await ctx.sleep(400); /* a stray day file would be asked for with the first drawing: give it time to show */
    for (const f of ['wall-night', 'floor-night']) assert.ok(roomFetched(f).some((e) => e.status === 200 && !e.error), tag + ': the night room\'s files are fetched: ' + f + '.webp');
    for (const f of ['wall', 'floor', 'welcome']) assert.deepStrictEqual(roomFetched(f).map((e) => e.url), [], tag + ': the day room\'s files are never fetched: ' + f + '.webp');
    await must(PICS, 'the pictures, after the room is ready'); /* spec 102 T282: a picture still loading is not a failed one; a failed one is complete with no size */
    assert.deepStrictEqual(await js(`[...document.querySelectorAll('#stage .ro img')].filter(i=>i.complete&&!i.naturalWidth).map(i=>i.getAttribute('src'))`), [], tag + ': every picture loads');
    await noOld(tag);
    const art = await js(`(()=>{const L=window.__durbarSimUi.realLayout(),g=L.g,ro=document.querySelector('#stage .ro').getBoundingClientRect(),off=[];
      for(const e of document.querySelectorAll('#stage .ro-person,#stage .ro-cab')){const b=e.getBoundingClientRect(),x=b.left-ro.left,y=b.top-ro.top;if((e.getAttribute('src')||'').includes('/hd/')){const n=b.width*devicePixelRatio/e.naturalWidth;if(n<1-0.01||Math.abs(n-Math.round(n))>0.01)off.push('hd person '+e.getAttribute('src')+' '+b.width+' for '+e.naturalWidth);continue;}if(Math.abs(b.width/g-Math.round(b.width/g))>0.01)off.push(e.className+' w '+b.width);if(e.classList.contains('ro-cab')&&Math.abs(x/g-Math.round(x/g))>0.01)off.push('cab x '+x);}
      const px=getComputedStyle(document.querySelector('#stage .ro-person,#stage .ro-visitor')).imageRendering,cab=getComputedStyle(document.querySelector('#stage .ro-cab')).imageRendering;
      return {g,off,px,cab,scroll:!!L.scroll,fh:document.getElementById('floor').scrollHeight-document.getElementById('floor').clientHeight,scan:[...document.querySelectorAll('#stage *')].filter(e=>/skew/.test(e.style.transform||'')||/matrix\\([^)]*\\)/.test(getComputedStyle(e).transform)&&(()=>{const m=getComputedStyle(e).transform.match(/[-\\d.]+/g).map(Number);return Math.abs(m[0]*m[2]+m[1]*m[3])>1e-3;})()).length,mirrorText:[...document.querySelectorAll('#stage .mir')].filter(e=>e.textContent.trim()).length};})()`);
    console.log('[102-arcade]', tag, JSON.stringify({ g: art.g, scroll: art.scroll }));
    const dprNow = await js('devicePixelRatio'); /* FR-255 (T204): an integer at a whole ratio; at 1.25 and 1.5, a whole number of device px (the next one up where it fits, else as it was) */
    assert.ok(art.g >= 2 && (Number.isInteger(art.g) || (!Number.isInteger(dprNow) && Math.abs(art.g * dprNow - Math.round(art.g * dprNow)) < 1e-6)), tag + ': an integer scale (a whole number of device px at 1.25 and 1.5): ' + art.g);
    assert.deepStrictEqual(art.off, [], tag + ': the art on the grid');
    /* spec 102 FR-405: a seated bust is only ever a face in a small circle in the arcade (the largest avatar is 32 CSS px): never drawn as a bust */
    const busts = await js(`[...document.querySelectorAll('img')].filter(i=>/-(typeA|typeB|waveA|waveB|think|rest)(-t\\d+)?\\.webp/.test(i.getAttribute('src')||'')).map(i=>{let c=i.parentElement;while(c&&getComputedStyle(c).overflow!=='hidden')c=c.parentElement;const r=(c||i).getBoundingClientRect();return r.width>0?Math.round(Math.max(r.width,r.height)):0;}).filter(w=>w>32)`);
    assert.deepStrictEqual(busts, [], tag + ': no seated bust is drawn larger than a 32 px avatar');
    /* spec 102 FR-255 (owner 2026-11-04, #1104): the lobby too: every fixture and visitor at a whole scale, on a whole device pixel */
    const lobby = await js(`(()=>{const d=devicePixelRatio,off=[],tol=Number.isInteger(d)?0.01:Math.max(0.01,d/64+0.001);let n=0; /* tol: 0.01 at a whole ratio; at 1.25 and 1.5 the engine keeps a position in 1/64 CSS px, which is up to d/64 device px (T204) */
      for(const i of document.querySelectorAll('#stage img.ro-fx,#stage img.ro-visitor')){if(i.hidden||!i.getClientRects().length||!i.naturalWidth)continue;n++;const b=i.getBoundingClientRect(),s=b.width*d/i.naturalWidth,s2=b.height*d/i.naturalHeight,x=b.left*d;
        if(Math.abs(s-Math.round(s))>0.01||Math.abs(s2-Math.round(s2))>0.01||Math.round(s)<1)off.push((i.dataset.place||i.className)+' x'+s.toFixed(3));if(Math.abs(x-Math.round(x))>tol)off.push((i.dataset.place||i.className)+' left '+x.toFixed(2));}
      return {n,d,off};})()`);
    console.log('[102-arcade]', tag, 'lobby', JSON.stringify({ n: lobby.n, dpr: lobby.d }));
    assert.ok(lobby.n > 0, tag + ': the lobby has pictures');
    assert.deepStrictEqual(lobby.off, [], tag + ': the lobby on whole pixel scales (FR-255, #1104)');
    assert.strictEqual(art.px, 'pixelated', tag + ': nearest pixel, people'); assert.strictEqual(art.cab, 'pixelated', tag + ': nearest pixel, cabinets');
    assert.strictEqual(art.scan, 0, tag + ': nothing skewed'); assert.strictEqual(art.mirrorText, 0, tag + ': no text in a mirrored element');
    if (n <= 15) { assert.strictEqual(art.scroll, false, tag + ': no office scroll'); assert.ok(art.fh <= 1, tag + ': the floor does not scroll: ' + art.fh); }
    await H.until(`${OVER}.length===0`, 5000); /* a font face can arrive after the first drawing */
    assert.deepStrictEqual(await js(OVER), [], tag + ': no overlap');
    /* owner, 2026-11-03: no person is cut by a cabinet or a screen: none of a person's painted pixels lies on one; a sign stays on the floor.
       spec 102 T282: the simulator is still replaying (`settle: false`), so a person's frame can change while this reads it: a picture in flight is not read
       (drawing it threw); the check says BUSY and is read again once every picture has loaded, up to 5 s */
    let whole = ['BUSY'];
    /* spec 102 T304 (issue #1517): a person whose box rounds to 0 px is read again like a picture in flight, and named if it stays so.
       ARCADE_MUTANT (test only): `zero` makes every person 0 px wide for 1.5 s (must pass), `zero-stuck` for good (must fail naming the person) */
    const MUT = process.env.ARCADE_MUTANT;
    if (MUT === 'zero' || MUT === 'zero-stuck') await js('(()=>{const st=document.createElement("style");st.textContent="#stage .ro-person{width:0!important}";document.head.appendChild(st);setTimeout(()=>st.remove(),' + (MUT === 'zero' ? 1500 : 1e9) + ');return 0;})()');
    for (let i = 0; i < 25 && whole[0] === 'BUSY'; i++) { if (i) await ctx.sleep(200); await must(PICS, 'the pictures, before their pixels are read'); whole = await js(`(async()=>{let busy=0;const zero=[],out=[],ro=document.querySelector('#stage .ro').getBoundingClientRect(),B=[...document.querySelectorAll('#stage .ro-cab,#stage .ro-screen')].map(e=>e.getBoundingClientRect());
      for(const p of document.querySelectorAll('#stage .ro-person')){if(p.hidden||!p.getClientRects().length)continue;await p.decode().catch(()=>{});if(!p.complete||!p.naturalWidth){busy=1;continue;}const b=p.getBoundingClientRect();if(Math.round(b.width)<1||Math.round(b.height)<1){busy=1;zero.push('zero box: '+p.dataset.for+' '+b.width.toFixed(2)+'x'+b.height.toFixed(2)+' style '+p.style.cssText);continue;}const c=document.createElement('canvas');c.width=Math.round(b.width);c.height=Math.round(b.height);const x=c.getContext('2d');x.imageSmoothingEnabled=false;x.drawImage(p,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height).data,mir=getComputedStyle(p).scale.startsWith('-');let n=0;
        for(const r of B){const L=Math.max(r.left,b.left),R=Math.min(r.right,b.right),T=Math.max(r.top,b.top),Bt=Math.min(r.bottom,b.bottom);for(let yy=Math.floor(T);yy<Bt;yy++)for(let xx=Math.floor(L);xx<R;xx++){const u=Math.floor(xx-b.left),ux=mir?c.width-1-u:u,v=Math.floor(yy-b.top);if(ux>=0&&ux<c.width&&v>=0&&v<c.height&&d[4*(v*c.width+ux)+3]>32)n++;}}
        if(n)out.push(p.dataset.for+': '+n+' px on a cabinet or screen');}
      for(const s of document.querySelectorAll('#stage .ro-sign')){const b=s.getBoundingClientRect();if(b.left<ro.left-0.5||b.right>ro.right+0.5)out.push('a sign leaves the floor: '+s.textContent.slice(0,14));}
      return busy?['BUSY',...zero]:out;})()`); }
    assert.deepStrictEqual(whole, [], tag + ': every person whole beside the cabinet, signs on the floor');
    /* owner, 2026-11-03: in the lobby nobody stands half behind another (painted pixels), every name chip reads in full, no two chips touch;
       */
    assert.deepStrictEqual(await js(`(async()=>{const out=[],boxes=[];
      for(const v of document.querySelectorAll('#stage .ro-visitor')){if(v.hidden||!v.getClientRects().length||v.tagName!=='IMG')continue;await v.decode().catch(()=>{});const b=v.getBoundingClientRect(),c=document.createElement('canvas');c.width=Math.max(1,Math.round(b.width));c.height=Math.max(1,Math.round(b.height));const x=c.getContext('2d');x.imageSmoothingEnabled=false;x.drawImage(v,0,0,c.width,c.height);const d=x.getImageData(0,0,c.width,c.height).data;let L=1e9,R=-1;for(let yy=0;yy<c.height;yy++)for(let xx=0;xx<c.width;xx++)if(d[4*(yy*c.width+xx)+3]>32){if(xx<L)L=xx;if(xx>R)R=xx;}if(R<0)continue;const mir=getComputedStyle(v).scale.startsWith('-');const l=mir?b.left+(c.width-1-R):b.left+L,r=mir?b.left+(c.width-1-L):b.left+R;boxes.push({l,r,t:b.top,bt:b.bottom,who:v.dataset.for||''});}
      for(let i=0;i<boxes.length;i++)for(let j=i+1;j<boxes.length;j++){const a=boxes[i],b=boxes[j];if(a.l<b.r-1&&b.l<a.r-1&&a.t<b.bt&&b.t<a.bt)out.push('visitors overlap: '+a.who+' and '+b.who);}
      const ch=[...document.querySelectorAll('#stage .ro-chip')].filter(c=>c.getClientRects().length);
      for(const c of ch)if(c.dataset.full)out.push('a cut name chip: '+c.dataset.full);
      for(let i=0;i<ch.length;i++)for(let j=i+1;j<ch.length;j++){const a=ch[i].getBoundingClientRect(),b=ch[j].getBoundingClientRect();if(a.left<b.right-0.5&&b.left<a.right-0.5&&a.top<b.bottom-0.5&&b.top<a.bottom-0.5)out.push('chips overlap: '+ch[i].textContent+' / '+ch[j].textContent);}
      return out;})()`), [], tag + ': the lobby: everyone whole, every name in full');
    /* owner, 2026-11-03: no light block: a waiting or limit plate and an away ticket are dark; up to four people stand in the middle */
    assert.deepStrictEqual(await js('(()=>{' + LUM + `const out=[];for(const e of document.querySelectorAll('#stage .ro-plate.st-waiting,#stage .ro-plate.st-limit,#stage .ro-away')){if(!e.getClientRects().length)continue;const bg=getComputedStyle(e).backgroundColor;if(lum(bg)>=0.05)out.push(e.className+' '+bg);}
      const ds=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks),W=window.__durbarSimUi.realLayout().width;if(ds.length<=4){const sl=ds.map(d=>d.slot).sort((a,b)=>a.x-b.x),l=sl[0].x,r=sl[sl.length-1].x+sl[sl.length-1].w;if(Math.abs((l+r)/2-W/2)>W*0.05)out.push('a small group is not in the middle: '+Math.round(l)+'..'+Math.round(r)+' of '+W);}return out;})()`), [], tag + ': dark plates and tickets; a small group in the middle');
    /* owner, 2026-11-03 ("make arcade look different"): the painted cabinets show different bodies, all different up to 4, at least 3 from 8 on */
    /* the painted cabinets show different bodies: their silhouettes, read from the pixels of the cell each one paints (pre-review of #1079: the
       body number alone would pass with sixteen uprights drawn); all different up to 4, at least 3 from 8 on */
    { const SIL = `(async()=>{const cs=[...document.querySelectorAll('#stage .ro-cab')].filter(e=>e.getClientRects().length&&getComputedStyle(e).backgroundImage.includes('monitor'));if(!cs.length)return null;
        const st=getComputedStyle(cs[0]),url=st.backgroundImage.slice(5,-2),n=Math.round(parseFloat(st.backgroundSize)/100),im=new Image();im.src=url;await im.decode();
        const cw=im.naturalWidth/n,c=document.createElement('canvas');c.width=im.naturalWidth;c.height=im.naturalHeight;const x=c.getContext('2d');x.drawImage(im,0,0);
        return cs.map(e=>{const p=parseFloat(getComputedStyle(e).backgroundPositionX),cell=Math.round(p/100*(n-1)),d=x.getImageData(Math.round(cell*cw),0,Math.round(cw),im.naturalHeight).data;let h=0;for(let i=3;i<d.length;i+=4)h=(h*33+(d[i]>0?1:2))>>>0;return h;});})()`;
      await H.until(`[...document.querySelectorAll('#stage .ro-cab')].some(e=>e.getClientRects().length&&getComputedStyle(e).backgroundImage.includes('monitor'))`, 5000);
      const bs = await js(SIL); assert.ok(bs && bs.length > 0 && new Set(bs).size >= Math.min(bs.length, bs.length >= 8 ? 3 : 4), tag + ': cabinet silhouettes ' + JSON.stringify(bs)); }
    /* owner, 2026-11-03 ("zigzag positioning for max usage"): from 2 people on, no band of bare floor over a quarter of its height */
    assert.ok(await js(`(()=>{const L=window.__durbarSimUi.realLayout();if(L.zones.flatMap(z=>z.desks).length<2)return true;const ys=L.zones.map(z=>[z.sign.y,z.box.y+z.box.h]).sort((a,b)=>a[0]-b[0]);let at=L.lobbyH+(L.lane?L.lane.h:0),w=0;for(const [a,b] of ys){w=Math.max(w,a-at);at=Math.max(at,b);}w=Math.max(w,L.height-at);return w<=(L.height-L.lobbyH)/4;})()`), tag + ': no band of bare floor over a quarter of it');
    /* review of 2026-11-03: no slip, pill or bubble on a screen, and none hidden; a folder name keeps 8 characters (or all of it) */
    const SLIPS = `(()=>{const out=[],R=e=>e.getBoundingClientRect(),hit=(a,b)=>a.left<b.right-0.5&&b.left<a.right-0.5&&a.top<b.bottom-0.5&&b.top<a.bottom-0.5,S=[...document.querySelectorAll('#stage .ro-screen,#stage .ro-person')].filter(e=>!e.hidden&&e.getClientRects().length).map(R);
      for(const e of document.querySelectorAll('#stage .ro-slip')){if(e.hidden){out.push('hidden: '+e.className);continue;}if(S.some(q=>hit(R(e),q)))out.push('on a screen or a person: '+e.textContent.slice(0,24));}
      const c=document.createElement('canvas').getContext('2d');
      for(const b of document.querySelectorAll('#stage .ro-sign>b')){if(b.scrollWidth<=b.clientWidth+0.5)continue;c.font=getComputedStyle(b).font;const t=b.textContent,need=c.measureText(t.slice(0,Math.min(8,t.length))+'\u2026').width;if(b.clientWidth+0.5<need)out.push('a folder name cut to '+Math.round(b.clientWidth)+' px: '+t);}
      return out;})()`;
    await H.until(`${SLIPS}.length===0`, 4000); /* a slip is placed again once its font has loaded */
    assert.deepStrictEqual(await js(SLIPS), [], tag + ': nothing on a screen or a person, every slip shown, folder names readable');
    /* the pills sit in the lane the layout keeps under the lobby */
    const LANE = `(()=>{const L=window.__durbarSimUi.realLayout().lane,ro=document.querySelector('#stage .ro').getBoundingClientRect();return [...document.querySelectorAll('#stage .ro-slip[data-variant="pill"]')].filter(e=>!e.hidden).filter(e=>{const b=e.getBoundingClientRect(),t=b.top-ro.top;return !L||t<L.y-0.5||t+b.height>L.y+L.h+0.5;}).map(e=>e.textContent.slice(0,24));})()`;
    await H.until(`${LANE}.length===0`, 4000);
    assert.deepStrictEqual(await js(LANE), [], tag + ': the pills in their lane');
    /* spec 008 FR-214: the pointer off the page before the colours below are read; ARCADE_MUTANT=hover leaves it on the first top bar button (must fail with 'is hovered at the read') */
    if (process.env.ARCADE_MUTANT === 'hover') { const at = await js(`(()=>{const b=document.querySelector('.topbar .seg button').getBoundingClientRect();return {x:Math.round(b.left+b.width/2),y:Math.round(b.top+b.height/2)}})()`); H.wc().sendInputEvent({ type: 'mouseMove', x: at.x, y: at.y }); await H.until(`!!document.querySelector('.topbar .seg button:hover')`, 2000); }
    const hot = process.env.ARCADE_MUTANT === 'hover' ? await js(`[...document.querySelectorAll('.topbar :hover,#stage :hover')].map(e=>e.tagName.toLowerCase()+'.'+String(e.className).trim())`) : await H.pointerOff('.topbar,#stage');
    assert.deepStrictEqual(hot, [], `${tag}: ${JSON.stringify(hot)} is hovered at the read (the pointer is on the page: its colours are the :hover ones)`);
    /* FR-263: the top bar's text keeps 4.5:1 on its own button fill in the arcade's style (the pressed one is yellow) */
    assert.deepStrictEqual(await js('(()=>{' + LUM + `const out=[];for(const b of document.querySelectorAll('.topbar .seg button')){const c=getComputedStyle(b).color,f=getComputedStyle(b).backgroundColor;if(/rgba\\([^)]*, 0\\)|transparent/.test(f))continue;const r=(Math.max(lum(c),lum(f))+0.05)/(Math.min(lum(c),lum(f))+0.05);if(r<4.5)out.push(b.textContent.trim()+' '+r.toFixed(2));}return out;})()`), [], tag + ': top bar buttons readable');
    assert.deepStrictEqual(await js(TEXT), { small: [], low: [] }, tag + ': text size and contrast');
    const seats = await js(`(()=>{const L=window.__durbarSimUi.realLayout(),T=window.exports.aisleTabOrder(L),P=[...document.querySelectorAll('#stage .ro-plate')].map(p=>p.dataset.id);return {tab:T,dom:P};})()`);
    assert.deepStrictEqual(seats.dom, seats.tab, tag + ': Tab follows the seats');
    await H.shot(path.join(OUT, `102-arcade-${n}-${w}x${h}.png`), { prep: 'calm' });
  }

  // ---- T372, FR-229, spec 097 FR-309 (issue #1907): the keyboard order follows the seats AFTER the seats change, with real Tab presses ----
  /* The check above compares the plates' order once, at load. The layout's sequence changes with the states (a resting agent comes to a desk), and a plate stays where it was first drawn
     unless the order is kept (realoffice.js keyOrder). ARCADE_MUTANT=taborder: Element.after does nothing, so no element is ever moved (must fail at "Tab follows the seats after the states change"). */
  {
    await loadArcade(1440, 900, 15, { simfreeze: '1' });
    if (MUT === 'taborder') await js(`Element.prototype.after=function(){};0`);
    const SEQ = ['working', 'thinking', 'waiting', 'limit', 'error', 'done', 'idle', 'asleep'];
    await js(`(()=>{const U=window.__durbarSimUi,S=${jsLiteral(SEQ)};U.agents().filter(a=>!a.parent).forEach((a,i)=>{a.state=S[i%S.length];delete a.label;});U.render();})();0`);
    await H.until(`document.querySelectorAll('#stage .ro-plate').length===15&&!document.querySelector('#stage .ro-ghost')`, 8000);
    await ctx.sleep(600);
    const ids = await js(`window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).filter(d=>d.person).map(d=>d.id).slice(0,2)`);
    const plateClick = (id) => js(`(()=>{const p=document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(${jsLiteral(id)})+'"]');if(!p)return false;p.click();return true})()`);
    assert.ok(await plateClick(ids[0]), 'the first plate to give a draft');
    await must(`document.body.classList.contains('panel-open')&&document.getElementById('msgInput')`, 'the chat for the draft');
    await js(`(()=>{const m=document.getElementById('msgInput');m.value='a note not sent yet';m.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    assert.ok(await plateClick(ids[1]), 'the second plate, to leave the first chat');
    await ctx.sleep(500);
    await js(`(()=>{const b=document.getElementById('backBtn')||document.querySelector('[data-act=back]');if(b)b.click();})()`);
    await must(`!document.body.classList.contains('panel-open')&&document.querySelectorAll('#stage .ro-plate').length===15`, 'the office back after the draft');
    await ctx.sleep(500);
    const after = await js(`(()=>{const T=window.exports.aisleTabOrder(window.__durbarSimUi.realLayout()),P=[...document.querySelectorAll('#stage .ro-plate')].map(p=>p.dataset.id);return {tab:T,dom:P};})()`);
    assert.deepStrictEqual(after.dom, after.tab, 'T372: Tab follows the seats after the states change (the page order of the plates)');
    /* real Tab presses, from the start of the page: the plates in the order they are visited, the pencil straight after its plate */
    const wc = H.wc(); wc.focus();
    /* the browser starts from where the last click was, so the walk starts on the first seat by focus() and presses Tab from there */
    await js(`(()=>{const p=document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(${jsLiteral(after.tab[0])})+'"]');p.focus();})()`);
    const stop = () => js(`(()=>{const e=document.activeElement;if(!e)return null;return {plate:e.classList.contains('ro-plate')?e.dataset.id:null,ren:e.dataset&&e.dataset.ren||null}})()`);
    const visited = [after.tab[0]], bad = [];
    let prev = { plate: after.tab[0], ren: null };
    /* issue 2220: the cause of the one failure on a loaded machine is not known (58 runs here, idle and under a 6-process busy loop, load up to 9, did not repeat it): each press leaves one line in a trail, printed with the failure only,
       so the next one shows what held the focus (a plate, a pencil, something else, nothing), whether the window had focus, and at what ms into the walk */
    const trail = [], tw0 = Date.now();
    const why = () => 'last presses (n: ms, focus owner, window focus; the CI log cuts a failure line, so this comes first) ' + trail.slice(-6).join('; ') + ' | window focus now ' + wc.isFocused() + ' | ';
    for (let i = 0; i < 160; i++) {
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' }); wc.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' }); await ctx.sleep(40);
      const s = await stop(); trail.push(i + ': ' + (Date.now() - tw0) + ' ms, ' + (s ? (s.plate || (s.ren ? 'pencil of ' + s.ren : 'other')) : 'no element') + ', ' + wc.isFocused()); if (!s) continue;
      if (s.plate) { if (visited.includes(s.plate)) break; visited.push(s.plate); }
      if (s.ren && prev && prev.plate !== s.ren && prev.ren !== s.ren) bad.push(s.ren);
      prev = s;
    }
    assert.deepStrictEqual(visited, after.tab, why() + 'T372: Tab follows the seats after the states change (real Tab presses, the plates in the order they are reached)');
    assert.deepStrictEqual(bad, [], why() + 'T372: each pencil comes straight after its own plate');
    /* the Draft tag: the plate's name carries it, the tag is hidden from the tree (spec 097 FR-316) */
    const dr = await js(`(()=>{const p=document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(${jsLiteral(ids[0])})+'"]'),t=[...document.querySelectorAll('#stage .ro-drafttag.on')];return {label:p?p.getAttribute('aria-label'):'',tags:t.map(e=>e.getAttribute('aria-hidden'))}})()`);
    assert.ok(/unsent draft/.test(dr.label), 'T372: a plate with a draft says "unsent draft" in its name: ' + dr.label);
    assert.deepStrictEqual(dr.tags, ['true'], 'T372: one visible Draft tag, hidden from the tree');
    console.log('[102-arcade] tab order after the states change:', visited.length, 'plates, in the order of the seats');
  }

  // ---- FR-259: the frame by state; FR-257: hostile text stays text ----
  /* Round 9 of #1599: the scene used to load 15 agents with the sim running and read the people at cabinets once. Measured (20 loads, idle: n0 9 at the load, 4 from 2.5 s on, the same 6 + 3 agents away every time): the sim's agents leave their cabinets within seconds (waiting and done ones go to places; the roster's visitors, Ada, Elif, Sven, Omar, Clara, Rosa, are away at their places), so "at least 5" held only while the first draw was fresh, and on a slower machine the read came after the people had left (n 4 for ever). The scene now sets what it needs: the sim frozen, one state of six per agent in turn (working, thinking, error, limit, idle, asleep: the states that keep a person at the cabinet), and waits, with a labelled timeout, until the layout shows exactly POSE_N people (15 agents less the 6 visitors who are away at places), each drawn with its pose by state. A mix that seats nobody (mutant poseempty: every agent done, they go to the lounge) fails at that label. */
  const POSE_N = 9;
  await loadArcade(1440, 900, 15, { simfreeze: '1' });
  await js(`(()=>{const U=window.__durbarSimUi,S=${jsLiteral(MUT === 'poseempty' ? ['done'] : ['working', 'thinking', 'error', 'limit', 'idle', 'asleep'])};window.__poseWant={};U.agents().filter(a=>!a.parent).forEach((a,i)=>{a.state=S[i%S.length];if(!a.limit)window.__poseWant[a.id]=a.state;delete a.label;});U.render();})();0`);
  const POSEQ = `(()=>{const T={working:'type',thinking:'book',error:'knock',waiting:'face-knock',limit:'face-knock',done:'face-coffee',idle:'face-book',asleep:'sit'}/* FR-259's table, written out: not read from the code it checks */,L=window.__durbarSimUi.realLayout(),bad=[];let n=0;for(const d of L.zones.flatMap(z=>z.desks)){if(!d.person)continue;n++;const want=T[d.state],got=d.person.pose;if(got!==want&&got!=={'face-knock':'knock','face-coffee':'counter','face-book':'book'}[want])bad.push(d.id+' '+d.state+' '+got);const e=document.querySelector('#stage .ro-person[data-for="'+CSS.escape(d.id)+'"]');if(!e||e.dataset.pose!==got)bad.push(d.id+' not drawn');}return {n,bad};})()`;
  /* the read must come after the layout shows the states that were set (right after the set it still shows the old ones, and a mix that seats nobody would pass for a moment); an agent that carries the limit flag (the sim's Omar) shows the limit light whatever state is set, so it is left out of the comparison */
  await js('window.__poseQ=()=>' + POSEQ + ';0'); /* the page's own reader of the people at cabinets (page code, so no interpolation into a template) */
  const poseOK = await H.until('(()=>{const w=window.__poseWant||{},same=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).every(d=>w[d.id]===undefined||d.state===w[d.id]),r=window.__poseQ();return same&&r.n===' + Number(POSE_N) + '&&r.bad.length===0;})()', 15000);
  const pose = await js('window.__poseQ()');
  assert.ok(poseOK, 'FR-259: within 15 s exactly ' + POSE_N + ' people stand at cabinets (15 agents, the states set, the sim frozen), each drawn with its pose by state (last read: ' + JSON.stringify(pose) + ')');
  assert.strictEqual(pose.n, POSE_N, 'people at cabinets: ' + pose.n);
  assert.deepStrictEqual(pose.bad, [], 'the frame by state');
  await loadArcade(1440, 900, 15); /* the scenes below start from the sim running, as before */

  const victim = await js(`window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(d=>d.person).id`);
  const HOSTILE = '<img src=x onerror=window.__pwned=1>' + 'very long name '.repeat(6);
  await js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>x.id===${jsLiteral(victim)});a.name=${jsLiteral(HOSTILE)};window.__durbarSimUi.setLive(true);})();0`);
  const MQ = `(()=>{const ro=document.querySelector('#stage .ro').getBoundingClientRect(),d=window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(x=>x.id===${jsLiteral(victim)}),e=[...document.querySelectorAll('#stage .ro-marquee')].find(m=>{const b=m.getBoundingClientRect();return Math.abs(b.left-ro.left-d.marquee.x)<1&&Math.abs(b.top-ro.top-d.marquee.y)<1;});return e&&{text:e.textContent,kids:e.children.length,cut:e.scrollWidth>e.clientWidth,over:getComputedStyle(e).textOverflow};})()`;
  await must(`(${MQ})&&(${MQ}).text.includes('onerror')`, 'the hostile name on the marquee');
  const mq = await js(MQ);
  assert.strictEqual(mq.kids, 0, 'a name is text, no element from it');
  assert.ok(mq.cut && mq.over === 'ellipsis', 'a long name ends in an ellipsis: ' + JSON.stringify(mq));
  assert.strictEqual(await js(`!!window.__pwned`), false, 'nothing ran');
  assert.deepStrictEqual(await js(OVER), [], 'a long name overlaps nothing');

  // ---- with motion on, a mirrored picture stays mirrored, also while something moves it (a static transform would be overridden) ----
  await loadArcade(1280, 800, 15, { romotion: '1', simfreeze: undefined });
  await must(`!!document.querySelector('#stage .ro-person.mir')`, 'a mirrored person');
  const flip = await js(`(()=>{const P=[...document.querySelectorAll('#stage .ro-person.mir')],C=[...document.querySelectorAll('#stage .ro-cab.mir')];return {people:P.map(e=>getComputedStyle(e).scale),cabs:C.map(e=>getComputedStyle(e).scale)};})()`);
  assert.ok(flip.people.length && flip.people.every((v) => v === '-1 1'), 'people mirrored on scale: ' + JSON.stringify(flip.people));
  assert.ok(flip.cabs.length && flip.cabs.every((v) => v === '-1 1'), 'cabinets mirrored on scale: ' + JSON.stringify(flip.cabs));
  const gone = await js(`(()=>{const L=window.__durbarSimUi.agents();const ids=L.filter(a=>!a.parent).slice(-12).map(a=>a.id);/* 15 to 3: another scale, so sizes ease too */for(const g of ids)window.__durbarSimUi.removeAgent(g);return new Promise((done)=>{let n=0,wrong=[];const t0=performance.now();const look=()=>{for(const e of document.querySelectorAll('#stage .ro-person.mir,#stage .ro-cab.mir')){n++;const v=getComputedStyle(e).scale.split(' ')[0];if(!(parseFloat(v)<0))wrong.push(v);}if(performance.now()-t0<800)requestAnimationFrame(look);else done({n,wrong:wrong.slice(0,4)});};requestAnimationFrame(look);});})()`);
  assert.ok(gone.n > 0, 'looked while it eased');
  assert.deepStrictEqual(gone.wrong, [], 'still mirrored while it eases');


  for (const [w, h] of SIZES) {
    await loadArcade(w, h, 15, { simfreeze: '1', simhelpers: '3', simcompact: '1' });
    const a = await markCheck(w + 'x' + h + ' compacting', {}, w < 1440 ? { want: [['Compacting']] } : {});
    if (w < 1440) assert.ok(a.seen.some((x) => x.helped && x.word === 'Compacting' && x.urgentShown === 1), 'issue 1558: 1280x800: the failed (last) helper\'s red mark stays shown on the compacting plate: ' + JSON.stringify(a.seen.filter((x) => x.helped)));
    await loadArcade(w, h, 15, { simfreeze: '1', simhelpers: '3', simretry: '1' });
    await markCheck(w + 'x' + h + ' retrying', {}, w < 1440 ? { want: [['Retrying']] } : {});
    await narrowCases(w, h);
  }
  await narrowTail();


  // ---- T213..T215: the status and its motion (FR-260..FR-262); this machine's own setting must not decide them ----
  const media = (features) => { const d = ctx.win.webContents.debugger; if (!d.isAttached()) d.attach('1.3'); return d.sendCommand('Emulation.setEmulatedMedia', { features }); };
  const MOTION = (v) => [{ name: 'prefers-reduced-motion', value: v }];
  const STATES = ['working', 'thinking', 'waiting', 'limit', 'error', 'done', 'idle', 'asleep'];
  const setStates = (list) => js(`(()=>{const U=window.__durbarSimUi,S=JSON.parse(${jsLiteral(JSON.stringify(list))});U.agents().filter(a=>!a.parent).forEach((a,i)=>{a.state=S[i%S.length];delete a.label;});U.render();})();0`); /* the state's own word, no label left over from the simulator */
  const ROOM = `document.getAnimations().filter(a=>a.playState==='running'&&a.effect&&a.effect.target&&a.effect.target.closest&&a.effect.target.closest('#stage .ro'))`;
  const WHAT_RUNS = runningDetail(ROOM); /* issue 2218: what each running animation is, for a failure's text (strings and numbers only) */
  const running = () => js(`${ROOM}.map(a=>(a.animationName||'waapi')+':'+a.effect.target.className)`);
  const DRAWN = `(()=>{const by=(s,id)=>document.querySelector('#stage '+s+'[data-for="'+CSS.escape(id)+'"]');return window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).filter(d=>d.marquee).map(d=>{const m=by('.ro-marquee',d.id),f=by('.ro-fglow',d.id),c=by('.ro-cue',d.id),r=f.getBoundingClientRect(),ro=document.querySelector('#stage .ro').getBoundingClientRect();return {id:d.id,state:d.state,mq:[...m.classList].find(x=>x.startsWith('mq-')),glow:[...f.classList].find(x=>x.startsWith('g-')),cue:c?c.textContent:'',word:(document.querySelector('#stage .ro-plate[data-id="'+CSS.escape(d.id)+'"] .ro-l2')||{}).textContent||'',out:m.classList.contains('mq-alert')||m.classList.contains('mq-alert-red')?getComputedStyle(m).outlineStyle:'none',inSlot:r.left-ro.left>=d.slot.x-0.5&&r.right-ro.left<=d.slot.x+d.slot.w+0.5&&r.top-ro.top>=d.slot.y-0.5&&r.bottom-ro.top<=d.slot.y+d.slot.h+0.5};});})()`;
  /* FR-260's table, written out: not read from the code it checks */
  const TABLE = { working: ['mq-lit', 'g-faint', ''], thinking: ['mq-lit', 'g-faint', '•••'], waiting: ['mq-flash', 'g-strong', '?'], limit: ['mq-orange', 'g-strong', '?'], error: ['mq-flash-red', 'g-small', '!'], done: ['mq-green', 'g-faint', '✓'], idle: ['mq-dim', 'g-very-faint', ''], asleep: ['mq-off', 'g-none', 'z z'] };
  const STILL = { 'mq-flash': 'mq-alert', 'mq-flash-red': 'mq-alert-red' };
  const moveOf = async (who, n) => { /* a real move: to a place and back, frames sampled */
    await js(`window.__durbarSimUi.emit({type:'toolCall',sessionId:${jsLiteral(who)},callId:'drv-mv${n}',tool:'bash',phase:'start',args:{command:'npm run a-long-one'}});0`);
    return js(`new Promise((done)=>{const t0=performance.now();let dis=0,two=0,poof=0;const props=new Set();const look=()=>{const D=[...document.querySelectorAll('#stage .ro-dis')];dis=Math.max(dis,D.length);for(const e of D)for(const a of e.getAnimations())for(const k of a.effect.getKeyframes())for(const p of Object.keys(k))if(!['offset','computedOffset','easing','composite'].includes(p))props.add(p);const seen=(e)=>parseFloat(getComputedStyle(e).opacity)>0;const ghosts=[...document.querySelectorAll('#stage .ro-ghost')].filter(seen),now=[...document.querySelectorAll('#stage .ro-visitor[data-for="'+CSS.escape(${jsLiteral(who)})+'"]')].filter(seen);if(ghosts.length&&now.length)two++;poof+=document.querySelectorAll('#stage .ro-poof').length;if(performance.now()-t0<900)requestAnimationFrame(look);else done({dis,two,poof,props:[...props],left:document.querySelectorAll('#stage .ro-dis').length});};look();})`);
  };
  const stillChecks = async (tag) => {
    await must(`${ROOM}.filter(a=>!a.animationName).length===0`, tag + ': nothing left of the load');
    await setStates(STATES);
    /* relayed, 2026-11-03: an agent asleep with no label of its own showed "undefined · At Terminal" on its plate */
    await must(`!!document.querySelector('#stage .ro-plate[data-state="asleep"]')`, tag + ': an asleep plate drawn');
    assert.deepStrictEqual(await js(`[...document.querySelectorAll('#stage .ro-plate')].map(p=>p.textContent).filter(t=>/undefined/.test(t))`), [], tag + ': no plate says undefined');
    await must(`${ROOM}.length===0`, tag + ': nothing runs, had ' + JSON.stringify(await running()), 4000);
    for (const d of await js(DRAWN)) {
      const want = TABLE[d.state]; assert.ok(want, tag + ': a state in the table: ' + d.state);
      assert.strictEqual(d.mq, STILL[want[0]] || want[0], tag + ': steady, ' + d.state);
      if (STILL[want[0]]) assert.strictEqual(d.out, 'solid', tag + ': a flash held is different from lit, ' + d.state);
      assert.ok(d.word, tag + ': the words remain, ' + d.state);
    }
    const who = await js(`window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(d=>d.person).id`);
    const m = await moveOf(who, tag);
    assert.strictEqual(m.dis, 0, tag + ': no dissolve');
    assert.deepStrictEqual(await running(), [], tag + ': still nothing runs');
  };

  await media(MOTION('no-preference'));
  /* every state at a cabinet: the lounge (spec 097 FR-246, its own driver check-097-lounge) is switched off for this page, as Settings does, so a done agent keeps its cabinet */
  await js(`localStorage.setItem('durbar.shutters','off');1`);
  await loadArcade(1440, 900, 15, { romotion: '1', simfreeze: '1' });
  await js(`localStorage.removeItem('durbar.shutters');1`);
  await setStates(STATES);
  await must(`[...document.querySelectorAll('#stage .ro-marquee.mq-flash,#stage .ro-marquee.mq-flash-red')].length>=2`, 'flashes');
  await must(`${ROOM}.filter(a=>!a.animationName).length===0`, 'a sort over');
  const drawn = await js(DRAWN);
  const seenStates = new Set(drawn.map((d) => d.state));
  for (const s of ['working', 'thinking', 'waiting', 'error', 'done', 'idle']) assert.ok(seenStates.has(s), 'drawn: ' + s + ' of ' + [...seenStates]);
  for (const d of drawn) {
    const w = TABLE[d.state]; assert.ok(w, 'a state in the table: ' + d.state);
    assert.deepStrictEqual([d.mq, d.glow, d.cue], w, 'FR-260: ' + d.state);
    assert.ok(d.inSlot, 'FR-260, 097 FR-042: the glow inside its slot, ' + d.state);
    assert.ok(d.word, 'the words remain, ' + d.state);
  }
  await must(`(()=>{const ro=document.querySelector('#stage .ro').getBoundingClientRect();return window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).every(k=>{const m=document.querySelector('#stage .ro-desk[data-for="'+CSS.escape(k.id)+'"]').getBoundingClientRect();return Math.abs(m.left-ro.left-k.desk.x)<1&&Math.abs(m.top-ro.top-k.desk.y)<1;});})()`, 'every cabinet at its place');
  await H.shot(path.join(OUT, '102-arcade-status-1440x900.png'), { prep: 'calm' });
  await must(`document.querySelector('#stage .ro')._ready===true`, 'the room ready to move (097 FR-228)', 6000);
  await setStates(['working', 'thinking', 'waiting', 'thinking', 'error', 'working']);
  await must(`${ROOM}.some(a=>a.animationName==='ro-arc-bob')`, 'the first people bob'); /* then more start later, and must keep the same 4 phases */
  await setStates(['working', 'working', 'waiting', 'working', 'error', 'working']);
  await must(`${ROOM}.filter(a=>!a.animationName).length===0`, 'a sort over: its slide is on translate and scale, as FR-180 allows, and it ends');
  await must(`${ROOM}.filter(a=>a.animationName==='ro-arc-flash').length>=2`, 'flashes running');
  const beat = await js(`(()=>{const A=${ROOM},N=a=>a.animationName||'waapi',F=A.filter(a=>N(a)==='ro-arc-flash'),B=A.filter(a=>N(a)==='ro-arc-bob'),t=a=>a.effect.getTiming();
    const props=new Set();for(const a of A)for(const k of a.effect.getKeyframes())for(const p of Object.keys(k))if(!['offset','computedOffset','easing','composite'].includes(p))props.add(N(a)+'.'+p);
    return {phase:[...new Set(F.map(a=>a.startTime+'/'+t(a).delay))],ms:[...new Set(F.map(a=>t(a).duration))],frames:[...new Set(F.map(a=>a.effect.getKeyframes().length))],bobs:B.length,bobOff:B.filter(a=>{const f=(a.effect.getComputedTiming().progress*4)%1,g=(B[0].effect.getComputedTiming().progress*4)%1;return Math.min(Math.abs(f-g),1-Math.abs(f-g))>0.02;}).length,bobMs:[...new Set(B.map(a=>t(a).duration))],bobWho:B.filter(a=>{const d=window.__durbarSimUi.agents().find(x=>x.id===a.effect.target.dataset.for);return !d||d.state!=='working';}).length,props:[...props]};})()`);
  console.log('[102-arcade] motion', JSON.stringify({ phase: beat.phase, bobs: beat.bobs, props: beat.props.length }));
  assert.strictEqual(beat.phase.length, 1, 'FR-261: every flash on one beat: ' + beat.phase);
  assert.deepStrictEqual(beat.ms, [2200], 'FR-260: 1 change each 1.1 s');
  assert.ok(beat.bobs >= 3, 'people bob: ' + beat.bobs); assert.strictEqual(beat.bobOff, 0, 'FR-261: 4 phases by seat'); assert.deepStrictEqual(beat.bobMs, [1000], 'FR-261: 2 changes a second');
  assert.strictEqual(beat.bobWho, 0, 'FR-260: only someone working bobs');
  assert.deepStrictEqual(beat.props.filter((p) => !/\.(transform|opacity)$/.test(p)), [], 'FR-261: only transform and opacity move');

  /* a status update adds no node at the cabinet (a sign's count chip for a status its folder did not have is the sign's, in every world), and the coin plays once */
  const who = await js(`window.__durbarSimUi.realLayout().zones.flatMap(z=>z.desks).find(d=>d.person).id`);
  const one = async (st) => { /* a draw can come a frame later: count when this state is on the marquee */
    await js(`(()=>{const U=window.__durbarSimUi;U.agents().find(a=>a.id===${jsLiteral(who)}).state=${jsLiteral(st)};U.render();})();0`);
    await must(`document.querySelector('#stage .ro-marquee[data-for="'+CSS.escape(${jsLiteral(who)})+'"]').classList.contains(${jsLiteral(TABLE[st][0])})`, 'drawn: ' + st);
    return js(`[...document.querySelectorAll('#stage .ro-art *:not(.ro-dis,.ro-stext,.ro-stext *),#stage .ro-chrome *:not(.ro-stext,.ro-stext *,.ro-sign *)')].map(e=>String(e.className).split(' ')[0]||e.tagName).sort()`);
  };
  const coins = `${ROOM}.filter(a=>a.effect.target.classList.contains('ro-coin')).map(a=>a.effect.getTiming().duration)`;
  const n0 = await one('working');
  for (const st of ['waiting', 'error', 'thinking', 'idle', 'limit', 'done']) { const n = await one(st), extra = n.slice(); for (const x of n0) { const i = extra.indexOf(x); if (i >= 0) extra.splice(i, 1); } assert.deepStrictEqual(extra, [], 'FR-261: a status update adds no node: ' + st); }
  await must(`${coins}.length===1`, 'the done flourish');
  assert.deepStrictEqual(await js(coins), [2000], 'FR-260: one coin, 2 s');
  await one('done');
  assert.strictEqual((await js(coins)).length, 1, 'FR-260: once, a redraw does not play it again');
  await must(`${coins}.length===0`, 'the coin over', 3000);

  /* T215, FR-262: a move is a dissolve */
  const mv = await moveOf(who, 'd');
  console.log('[102-arcade] dissolve', JSON.stringify(mv));
  assert.ok(mv.dis >= 3 && mv.dis % 3 === 0, 'FR-262: three masks each: ' + mv.dis);
  assert.deepStrictEqual(mv.props, ['opacity'], 'FR-262: only opacity');
  assert.strictEqual(mv.two, 0, 'FR-262: one body at a time'); assert.strictEqual(mv.poof, 0, 'FR-262: no poof here'); const t9 = Date.now(); await must(`!document.querySelector('#stage .ro-dis')`, 'FR-262: nothing left', 3000); console.log('[102-arcade] dissolve cleared after', Date.now() - t9, 'ms more');

  /* FR-074: a hidden window runs nothing */
  ctx.win.hide();
  if (!(await H.until(`document.hidden`, 3000))) await js(`(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});document.dispatchEvent(new Event('visibilitychange'));})();0`);
  await must(`document.querySelector('#stage .ro').classList.contains('paused')`, 'the scene paused when hidden');
  assert.deepStrictEqual(await running(), [], 'FR-074: nothing runs while hidden');
  ctx.win.show(); ctx.win.focus();

  /* FR-260: reduced motion turned on while the arcade moves stops its loops at once, before any redraw (styles.css's rule for every element and pseudo-element) */
  await loadArcade(1440, 900, 15, { romotion: '1', simfreeze: '1' });
  await must(`document.querySelector('#stage .ro')._ready===true`, 'the room ready to move (097 FR-228)', 6000);
  await setStates(['working', 'thinking', 'waiting', 'working', 'error', 'working']);
  await must(`${ROOM}.filter(a=>/^ro-arc-/.test(a.animationName)).length>=3`, 'the loops run');
  await media(MOTION('reduce'));
  await must(`${ROOM}.filter(a=>/^ro-arc-/.test(a.animationName)).length===0`, 'reduced motion mid-session: no loop of this world, had ' + JSON.stringify(await running()), 4000);
  await media(MOTION('no-preference'));

  /* FR-260: reduced motion, Motion off, forced colours */
  await media(MOTION('reduce'));
  await loadArcade(1440, 900, 15, { romotion: '1', simfreeze: '1' });
  await stillChecks('reduced motion');
  await media([...MOTION('no-preference'), { name: 'forced-colors', value: 'active' }]);
  await loadArcade(1440, 900, 15, { romotion: '1', simfreeze: '1' });
  const first = await running(), t0 = Date.now(); /* issue 2218: what runs at the very first read after the load, and how long it takes to stop (printed, so the cause is in the log) */
  const stilled = await H.until(`${ROOM}.filter(a=>/^ro-arc/.test(a.animationName||'')).length===0`, 4000);
  console.log('[102-arcade] forced colours: at the first read', JSON.stringify(first.slice(0, 6)), first.length, 'animation(s); settled after', Date.now() - t0, 'ms');
  assert.ok(stilled, 'forced colours: no loop of this world, running 4 s on ' + JSON.stringify(await js(WHAT_RUNS)) + ' (the CI log cuts a failure line: the facts come first; the cause of issue 2218 is not known)');
  assert.deepStrictEqual(await js(`[...new Set(${ROOM}.map(a=>a.animationName||'waapi'))].filter(n=>/^ro-arc/.test(n))`), [], 'forced colours: no loop of this world');
  await media(MOTION('no-preference'));
  await loadArcade(1440, 900, 15, { romotion: '1', simfreeze: '1' });
  await js(`window.DurbarScreens.openSettings();0`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click();document.getElementById('scrClose').click();0`);
  await must(`document.querySelector('#stage .ro').classList.contains('still')`, 'Motion off');
  await stillChecks('Motion off');
  await js(`window.DurbarScreens.openSettings();0`);
  await must(`!!document.getElementById('motionSw')`, 'the Motion switch');
  await js(`document.getElementById('motionSw').click();document.getElementById('scrClose').click();0`);

  /* ---- spec 102 T220 / FR-263: Settings, the List view and the palette while the world shows: `data-ui="retro"` and the dark page, every text 4.5:1 on what is behind it; leaving gives the theme's own back ---- */
  await loadArcade(1440, 900, 15, { simfreeze: '1' });
  const CHROME = `(()=>{const d=document.documentElement;return {ui:d.dataset.ui||'',world:d.dataset.world||'',dark:d.dataset.dark!==undefined,bg:getComputedStyle(document.body).backgroundColor}})()`;
  assert.deepStrictEqual(await js(`(()=>{const c=${CHROME};return [c.ui,c.world,c.dark]})()`), ['retro', 'retro', true], 'the arcade shown: data-ui retro, data-world retro, dark');
  const SWEEP = (sel) => '(()=>{' + LUM + `const low=[];let n=0;const root=document.querySelector(${jsLiteral(sel)});if(!root)return {n:0,low:['no '+${jsLiteral(sel)}]};for(const e of root.querySelectorAll('*')){if(!e.getClientRects().length||e.closest('svg,[disabled],[aria-disabled="true"]')||![...e.childNodes].some(x=>x.nodeType===3&&x.textContent.trim()))continue;const c=getComputedStyle(e);if(c.visibility==='hidden'||+c.opacity===0)continue;n++;const px=parseFloat(c.fontSize),need=px>=24?3:4.5,r=ratio(c.color,bgOf(e));if(r<need)low.push((e.id||e.className||e.tagName)+' '+r.toFixed(2)+' '+c.color+' on '+bgOf(e)+' '+JSON.stringify(e.textContent.trim().slice(0,24)));if(px<10.5)low.push('small '+px+' '+e.textContent.trim().slice(0,20));}return {n,low};})()`;
  const SURF = { settings: '[data-sweep="scr"]', list: '#list', palette: '#palDlg' };
  const SURFACES = [
    ['settings', async () => { await js(`window.DurbarScreens.openSettings();0`); await must(`!!document.getElementById('motionSw')`, 'Settings'); await js(`document.getElementById('scrClose').closest('.scr-head').parentElement.dataset.sweep='scr';0`); }, async () => { await js(`document.getElementById('scrClose').click();0`); await must(`!document.getElementById('motionSw')`, 'Settings closed'); }],
    ['list', async () => { await js(`document.getElementById('vList').click();0`); await must(`document.getElementById('vList').getAttribute('aria-pressed')==='true'`, 'the List view'); }, async () => { await js(`document.getElementById('vOffice').click();0`); await must(REAL, 'the office back'); }],
    ['palette', async () => { await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',code:'KeyK',metaKey:/Mac/.test(navigator.platform),ctrlKey:!/Mac/.test(navigator.platform),bubbles:true}));0`); await must(`!!document.querySelector('#palDlg')&&document.querySelector('#palDlg').getClientRects().length>0`, 'the palette'); }, async () => { await js(`(document.getElementById('palIn')||document).dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',code:'Escape',bubbles:true}));0`); await must(`!document.querySelector('#palDlg')||!document.querySelector('#palDlg').getClientRects().length`, 'the palette closed'); }],
  ];
  for (const [name, open, close] of SURFACES) {
    await open();
    const c = await js(CHROME);
    assert.deepStrictEqual([c.ui, c.world, c.dark], ['retro', 'retro', true], `${name}: data-ui retro, the world's dark page`);
    const sw = await js(SWEEP(SURF[name]));
    assert.ok(sw.n > 5, `${name}: the sweep reads its text (${sw.n})`);
    assert.deepStrictEqual(sw.low, [], `${name}: every text 4.5:1 and at least 10.5 px (${sw.n} read)`);
    await H.shot(path.join(OUT, `102-arcade-${name}-1440x900.png`), { prep: 'calm', settle: true, tag: '102-arcade', what: name });
    await close();
  }
  /* leaving gives the theme's look back: the flat office, no world, the theme's own UI style (Clean Office has none) */
  await js(`window.__durbarSimUi.setOfficeView('flat');0`);
  await must(`document.documentElement.dataset.world===undefined&&document.documentElement.dataset.ui===undefined`, 'the flat office: no world, the theme\'s UI style');
  assert.strictEqual(await js(`document.documentElement.dataset.dark===undefined`), true, 'leaving: the theme\'s light page');

  await hdWalk(); /* spec 102 T472: no switch any more: the walk always runs */
  /* spec 102 T472 (owner 2026-11-23 20:12 UTC: one set everywhere): no world asks for an old Retro pixel picture: the Photo office and the cave draw the HD busts and the 288 standing
     frames, the flat office the HD bust crops and the avatar tiles, in a light theme and a dark one */
  for (const world of ['photo', 'cave']) {
    reqs.clear();
    await H.load({ w: 1440, h: 900, query: { officeview: 'real', simfreeze: '1', characters: 'pixel', sim: '15', ...(world === 'cave' ? { world: 'cave', worldflags: 'cave' } : {}) }, ready: REAL, settle: false });
    await must(PICS, 'the pictures, ' + world);
    assert.ok(await js(`[...document.querySelectorAll('#stage .ro-person')].some(i=>(i.getAttribute('src')||'').includes('/sets/retro/hd/'))`), world + ': the Retro pixel people drawn from the HD busts');
    await noOld('T472, ' + world + ' with the Retro pixel people');
  }
  const DARK = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'themes', 'check-dark.json'), 'utf8')); /* a dark theme: its own light-or-dark avatar background picks the tile (FR-410) */
  for (const theme of [null, DARK]) {
    reqs.clear();
    await H.load({ w: 1440, h: 900, query: { officeview: 'flat', simfreeze: '1', characters: 'pixel', sim: '15' }, ready: `!!document.querySelector('#floor')`, settle: false });
    if (theme) await js(`window.THEME.setTheme(JSON.parse(${jsLiteral(JSON.stringify(theme))}));0`);
    await ctx.sleep(1500);
    assert.ok(await js(`[...document.querySelectorAll('image')].some(i=>(i.getAttribute('href')||'').includes('/sets/retro/hd/'))`), 'the flat office draws the HD heads (' + (theme ? 'dark theme' : 'default theme') + ')');
    await noOld('T472, the flat office (' + (theme ? 'dark theme' : 'default theme') + ')');
  }
  console.log('[102-arcade] PASS');
};

/* The three listeners are on the session, which Electron keeps one per event: a later driver in the same process would inherit or replace them, and onBeforeRequest
   must answer every request. So they are installed here and always removed (as check-desk-as-sent.js does), then a probe request proves they are gone (review of #1435). */
module.exports = async (ctx) => {
  const reqs = new Map();
  const wr = ctx.win.webContents.session.webRequest;
  const remove = () => { wr.onBeforeRequest(null); wr.onCompleted(null); wr.onErrorOccurred(null); };
  wr.onBeforeRequest({ urls: ['file://*/*'] }, (d, cb) => { reqs.set(d.id, { url: decodeURIComponent(d.url), status: 0, error: '' }); cb({}); });
  wr.onCompleted({ urls: ['file://*/*'] }, (d) => { const e = reqs.get(d.id); if (e) e.status = d.statusCode; });
  wr.onErrorOccurred({ urls: ['file://*/*'] }, (d) => { const e = reqs.get(d.id); if (e) e.error = d.error; });
  try { await run(ctx, reqs); } finally { remove(); }
  reqs.clear();
  await helpers(ctx).js(`new Promise((r)=>{const i=new Image();i.onload=i.onerror=()=>r(0);i.src=new URL('realoffice/worlds/retro/floor-night.webp?probe='+Date.now(),location.href).href;})`);
  await ctx.sleep(200);
  assert.strictEqual(reqs.size, 0, 'the request log listeners are removed when the driver ends: ' + [...reqs.values()].map((e) => e.url).join(' '));
};
