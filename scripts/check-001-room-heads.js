/*
 * Spec 001 FR-270, FR-271 (issue #1905, owner report 2026-11-19): with many folders the narrower room heads cut the name to a few letters, several
 * start alike, hovering the head gave nothing, and the keyboard gave nothing. Simulator only (no AI credits, no agent app). Needs the window's focus
 * (the keyboard step).
 *
 *   npm run check:ui -- --only check-001-room-heads
 *   ROOMHEADS_LEAVE=0 turns off the mouse leave forced after the first name hover at each size (issue 2048); ROOMHEADS_MUTANT=noleave does not record it -> "hovering the name of <folder> shows its tooltip (no window blur, resize, scroll or leave came)"
 *   ROOMHEADS_BLUR=0 turns off the window blur forced before the keyboard step; ROOMHEADS_MUTANT=noaskfocus does not ask for the focus there -> "keyboard focus on a head's control shows its tooltip" (unlike HEADS_MUTANT=nofocus, which patches the page so focus never reaches the tooltip, this one only changes what the driver does)
 *   HEADS_MUTANT=title|onepiece|nofocus|raw|sign   the old behaviour put back in the page (each must fail, at its own label):
 *     title     no `data-tip`, the old native title on the name only          -> "no native title on the name (one tooltip, not two)"
 *     onepiece  the name is one piece again (cut at the end)                  -> "a cut name keeps its tail whole"
 *     nofocus   the keyboard focus never reaches the tooltip                  -> "keyboard focus on a head's control shows its tooltip"
 *     nohover   the page never sees a pointerover (the tooltip waits for one)    -> "hovering the name of <folder> shows its tooltip", with the two [heads-wait] lines
 *     raw       the tooltip's path is the raw one, not `~`                    -> "the path is masked, home as ~"
 *     sign      the Real office sign loses its `data-tip` (native title again) -> "the sign of <folder> says its folder, masked"
 *     escape    a tooltip the pointer is on takes the Escape again (a patched copy of the built app) -> "Escape hides a tooltip the pointer is on, and the key goes on"
 *
 * 16 folders with one agent each (`simrooms=solo&simnames=alike`: names that start alike, two named iot-portal, one under /Users/paco, which must
 * read ~), at 1440x900 and 1280x800, Open office and Real office. It fails when:
 *   - a head cut at the end of its name: the tail (DurbarCutText.nameTail) is not wholly visible and at least 6 characters; two cut heads whose
 *     names differ read the same (their visible start plus tail); a head overflows its box; text under 10.5 px; the office scrolls or does not fit;
 *   - hovering a head's name, its path, its empty part or its floor chip does not show #appTip with the folder's name and its path (masked, home as
 *     ~, no /Users/ or /home/); hovering a button of the head shows the head's tip (it has its own); a native title is left on the name or the path;
 *   - keyboard focus on the head's control does not show it, or Escape does not hide it;
 *   - the Real office sign (every folder) lacks the same, or its cut name hides its tail.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');

const MUTANT = process.env.HEADS_MUTANT || '';
/* issue 2167 and 2048: on a Windows shard three drivers share one desktop and a neighbour's window takes the OS focus between the load and the keyboard step (the Retro entry runs with the others; the Open office entry runs alone). The window is blurred on purpose before the keyboard step (ROOMHEADS_BLUR=0 turns that off) and the step asks for the focus by state; ROOMHEADS_MUTANT=noaskfocus does not ask (must fail at the keyboard label). */
const BLUR = process.env.ROOMHEADS_BLUR !== '0';
const FOCUS_MUTANT = process.env.ROOMHEADS_MUTANT === 'noaskfocus';
/* issue 2048 (2026-12-29): ROOMHEADS_LEAVE=0 turns off the one mouse leave sent after the first name hover at each size (the Windows condition: the OS ends the synthetic hover); ROOMHEADS_MUTANT=noleave does not record a leave, so that hover must fail at its label with "(no window blur, resize, scroll or leave came)" */
const LEAVE = process.env.ROOMHEADS_LEAVE !== '0';
const NOLEAVE_MUTANT = process.env.ROOMHEADS_MUTANT === 'noleave';
const SIZES = [[1440, 900], [1280, 800]];
const Q = { sim: '16', simrooms: 'solo', simnames: 'alike', simfreeze: '1' };

/* in the page: what each head of the flat office shows (name, whether it is cut, the text a reader sees, its tail) */
const READ_HEADS = () => {
  const cv = document.createElement('canvas').getContext('2d');
  const out = [];
  for (const hd of document.querySelectorAll('#stage .room-head')) {
    const n = hd.querySelector('.room-name'); if (!n || !n.getClientRects().length) continue;
    const h = n.querySelector(':scope>.rn-h'), t = n.querySelector(':scope>.rn-t');
    const full = n.textContent, box = h || n, cs = getComputedStyle(box);
    const cut = box.scrollWidth > box.clientWidth + 0.5;
    let visible = full;
    if (cut) {
      cv.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      const room = box.clientWidth - cv.measureText('…').width, src = h ? h.textContent : full; let w = 0, k = 0;
      for (const ch of Array.from(src)) { w += cv.measureText(ch).width; if (w > room) break; k += ch.length; }
      visible = src.slice(0, k) + '…' + (t ? t.textContent : '');
    }
    const nb = n.getBoundingClientRect(), tb = t ? t.getBoundingClientRect() : null, hb = hd.getBoundingClientRect();
    out.push({
      id: hd.closest('.room').dataset.room, full, cut, visible, tail: t ? t.textContent : '', want: window.DurbarCutText.nameTail(full),
      tailWhole: !t || (tb.right <= nb.right + 0.5 && tb.left >= nb.left - 0.5), tailCut: !!t && t.scrollWidth > t.clientWidth + 0.5, overflow: [...hd.children].some((e) => e.getClientRects().length && e.getBoundingClientRect().right > hb.right + 1),
      font: parseFloat(cs.fontSize), title: n.getAttribute('title') || '', pathTitle: (hd.querySelector('.room-path') || { getAttribute: () => '' }).getAttribute('title') || '', tip: hd.dataset.tip || '',
    });
  }
  return { heads: out, fit: document.getElementById('stage').dataset.fit, floorScroll: document.getElementById('floor').scrollHeight - document.getElementById('floor').clientHeight };
};

module.exports = async (ctx) => {
  let INDEX; let copy;
  if (MUTANT === 'escape') { /* the old tooltip.js: Escape always used up (spec 001 FR-270, 2026-11-19) */
    copy = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-heads-escape-'));
    fs.cpSync(path.join(__dirname, '..', 'dist'), copy, { recursive: true }); // the page reads ../shared too
    const f = path.join(copy, 'renderer', 'tooltip.js');
    const src = fs.readFileSync(f, 'utf8'); const from = 'if(!byPointer)e.stopPropagation();';
    assert.strictEqual(src.split(from).length - 1, 1, 'the escape mutant finds its line in tooltip.js once');
    fs.writeFileSync(f, src.replace(from, () => 'e.stopPropagation();'));
    INDEX = path.join(copy, 'renderer', 'index.html');
  }
  try {
  const H = helpers(ctx);
  const { js, until } = H;
  const ok = async (expr, what, ms) => assert.ok(await until(expr, ms || 6000), what);
  const wc = () => H.wc();
  const shown = `(()=>{const t=document.getElementById('appTip');return !!t&&!t.hidden&&t.getClientRects().length>0})()`;
  const hidden = `(()=>{const t=document.getElementById('appTip');return !t||t.hidden||!t.getClientRects().length})()`;
  const tipText = () => js(`document.getElementById('appTip').textContent`);
  const away = async () => { wc().sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); await ok(hidden, 'the pointer left every head', 3000); };
  /* the pointer onto (x, y), until the page has seen it over `sel` (the first moves can be lost while the OS activates the window) */
  const hoverAt = async (sel, pt, what) => {
    for (let i = 0; i < 4; i++) {
      await away();
      wc().sendInputEvent({ type: 'mouseMove', x: pt.x - 1, y: pt.y }); wc().sendInputEvent({ type: 'mouseMove', x: pt.x, y: pt.y });
      if (await until(`(()=>{const e=document.elementFromPoint(${jsLiteral(pt.x)},${jsLiteral(pt.y)});return !!e&&!!e.closest(${jsLiteral(sel)})&&document.querySelector(${jsLiteral(sel)}).matches(':hover')})()`, 1500)) return;
    }
    assert.fail(`the pointer never reached ${what}`);
  };
  /* issue 2048: a first-try failure on a Windows shard, seen only as `hovering the name of X shows its tooltip`; the log does not say why. Every hover step is watched (trusted blur, resize, scroll, pointer events the page saw) and on a timeout the page's state is printed, in short lines (the suite keeps 240 characters of a line); the assert is the same. */
  /* issue 2048 (2026-12-29): the cause, read from those lines on Windows run 52429274858 and reproduced on Linux: the driver's pointer is synthetic and the runner's real cursor is not over the window, so the OS ends the hover itself (a mouse leave: `pointerout` with no relatedTarget, `:hover` cleared), or a neighbour's window takes the OS focus (a blur); the tooltip rightly hides on both (spec 001 FR-187) and nothing brings it back. `leave` is recorded with the others (ROOMHEADS_MUTANT=noleave does not record it) */
  const LEAVE_WATCH = NOLEAVE_MUTANT ? '' : `document.addEventListener('pointerout',(e)=>{if(e.isTrusted&&!e.relatedTarget)window.__hv.ev.push('leave');},true);`;
  const watch = () => js(`(()=>{window.__hv={ev:[],over:0,move:0};if(!window.__hvOn){window.__hvOn=1;['blur','resize','scroll'].forEach((t)=>window.addEventListener(t,(e)=>{if(e.isTrusted&&(t!=='blur'||e.target===window))window.__hv.ev.push(t);},true));${LEAVE_WATCH}document.addEventListener('pointerover',(e)=>{if(e.isTrusted)window.__hv.over++;},true);document.addEventListener('pointermove',(e)=>{if(e.isTrusted)window.__hv.move++;},true);}})()`);
  const DIAG = (pt, sel) => `(()=>{const t=document.getElementById('appTip'),e=document.elementFromPoint(${jsLiteral(pt.x)},${jsLiteral(pt.y)}),r=document.querySelector(${jsLiteral(sel)}),h=window.__hv||{};return {tip:t?{hidden:t.hidden,rects:t.getClientRects().length,text:t.textContent.slice(0,30)}:null,hasFocus:document.hasFocus(),under:e?String(e.className).slice(0,30):null,inHead:!!(e&&e.closest(${jsLiteral(sel)})),hover:!!(r&&r.matches(':hover')),os:(h.ev||[]).join(','),over:h.over,move:h.move}})()`;
  /* the hover step: hover, the tooltip shows at once (no delay in DurbarTip). It hovers again, at most 3 times, only when the OS took the pointer or the window since the hover began (the `osRetry` rule of check-status-tooltip); with no such event it fails at once */
  const leaveDone = new Set();
  const hoverShown = async (sel, pt, what, label, o = {}) => {
    for (let i = 0; ; i++) {
      await watch();
      await hoverAt(sel, pt, what);
      if (o.leave && LEAVE && !leaveDone.has(o.leave)) { leaveDone.add(o.leave); wc().sendInputEvent({ type: 'mouseLeave', x: pt.x, y: pt.y }); assert.ok(await until(`!document.querySelector(${jsLiteral(sel)}).matches(':hover')`, 2000), `${label}: the forced mouse leave reached the page (the setup of ROOMHEADS_LEAVE)`); } /* ROOMHEADS_LEAVE: the Windows condition, forced once per size; the page has seen it before the tooltip is read */
      await until(`${shown}||!!(window.__hv&&window.__hv.ev.length)`, 2000); /* the tooltip, or an OS event (no need to spend the 2000 ms then) */
      if (await js(shown)) return;
      const d = await js(DIAG(pt, sel));
      if (d.os && i < 2) { /* after a blur the page keeps the head :hover but the tooltip has let go: the pointer only enters it again in a window with the focus, so the focus is asked for first (H.focusPage, no assert: the hover step does not need it) */
        console.log(`[heads-wait] ${label}: the OS took the pointer or the window (${d.os}), hovering again`);
        if (!d.hasFocus) await H.focusPage({ ms: 2000 });
        wc().sendInputEvent({ type: 'mouseMove', x: 1, y: 1 }); await until(`!document.querySelector(${jsLiteral(sel)}).matches(':hover')`, 2000); /* off the head for real (the tooltip is already hidden, so away() would not wait for the move), then hoverAt enters it again */
        continue;
      }
      console.log(`[heads-wait] ${label}: the tooltip did not show${d.os ? "" : " in 2000 ms"}; at ${JSON.stringify(pt)}; window focus ${d.hasFocus}; OS events since the hover began: ${d.os || 'none'}`);
      console.log(`[heads-wait] the tooltip ${JSON.stringify(d.tip)}; under the pointer ${JSON.stringify(d.under)}, in the head ${d.inHead}, :hover ${d.hover}; the page saw ${d.over} pointerover and ${d.move} pointermove`);
      assert.fail(`${label} ${d.os ? `(the OS took the pointer or the window on 3 tries: ${d.os})` : '(no window blur, resize, scroll or leave came)'}`);
    }
  };
  /* the tip is for this folder: first line its name, second its path with ~ and no home prefix */
  const checkTip = (txt, name, what) => {
    const lines = txt.split('\n');
    assert.strictEqual(lines[0], name, `${what}: the tooltip's first line is the whole name (${JSON.stringify(txt)})`);
    assert.ok(/^(~|\/)/.test(lines[1] || ''), `${what}: the tooltip has the path on its second line (${JSON.stringify(txt)})`);
    assert.ok(!/(^|\s)(\/Users\/|\/home\/|[A-Za-z]:\\Users)/.test(txt), `${what}: the path is masked, home as ~ (${JSON.stringify(txt)})`);
  };

  let sawCutWhole = false;
  for (const [w, h] of SIZES) {
    const tag = `${w}x${h}`;
    await H.load({ w, h, index: INDEX, query: Q, ready: `document.querySelectorAll('#stage .room-head .room-name').length>=16`, readyMs: 30000, focus: true });
    await H.needFocus(tag);
    if (MUTANT === 'title') await js(`(()=>{for(const hd of document.querySelectorAll('#stage .room-head')){const n=hd.querySelector('.room-name');n.title=n.textContent+'\\n'+hd.dataset.tip.split('\\n')[1];hd.removeAttribute('data-tip');}})()`);
    if (MUTANT === 'onepiece') await js(`(()=>{for(const n of document.querySelectorAll('#stage .room-name'))n.textContent=n.textContent;})()`);
    if (MUTANT === 'nofocus') await js(`window.addEventListener('focusin',e=>e.stopImmediatePropagation(),true)`);
    if (MUTANT === 'nohover') await js(`for(const t of ['pointerover','mouseover','pointermove','mousemove','pointerenter'])window.addEventListener(t,e=>e.stopImmediatePropagation(),true)`);
    if (MUTANT === 'raw') await js(`(()=>{for(const hd of document.querySelectorAll('#stage .room-head'))hd.dataset.tip=hd.dataset.tip.replace(/\\n~/,'\\n/Users/paco');})()`);

    /* ---- the cut names ---- */
    const R = await js(`(${READ_HEADS.toString()})()`);
    assert.strictEqual(R.heads.length, 16, `${tag}: 16 heads are drawn`);
    assert.ok(R.fit === 'ok' && R.floorScroll <= 1, `${tag}: the 16 folders fit the floor with no office scroll (fit ${R.fit}, scroll ${R.floorScroll})`);
    const cut = R.heads.filter((x) => x.cut);
    assert.ok(cut.length >= 5, `${tag}: the simulator's names are cut in at least 5 heads (${cut.length}); the check needs cut names`);
    for (const x of R.heads) {
      assert.ok(x.font >= 10.5, `${tag}: ${x.full}: text at least 10.5px (${x.font})`);
      assert.ok(!x.overflow, `${tag}: ${x.full}: no part of the head overflows it`);
      assert.strictEqual(x.title, '', `${tag}: ${x.full}: no native title on the name (one tooltip, not two)`);
      assert.strictEqual(x.pathTitle, '', `${tag}: ${x.full}: no native title on the path`);
    }
    for (const x of cut) {
      assert.ok(x.want.length >= 6 || x.full.length <= 12, `${tag}: the tail rule gives at least 6 characters for ${x.full} (${x.want})`);
      assert.ok(!x.tailCut, `${tag}: the tail of ${x.full} is not itself cut with an ellipsis (it shows "${x.visible}")`);
      assert.ok(x.tail === x.want && x.tailWhole, `${tag}: a cut name keeps its tail whole: ${x.full} shows "${x.visible}" (tail "${x.tail}", wanted "${x.want}", whole ${x.tailWhole})`);
    }
    const seen = new Map();
    for (const x of cut) { // names that differ must read differently, cut or not
      const same = [...seen.entries()].filter(([v, f]) => v === x.visible && f !== x.full);
      assert.strictEqual(same.length, 0, `${tag}: no two cut heads read the same: "${x.visible}" is ${x.full} and ${same.map((s) => s[1]).join(', ')}`);
      seen.set(x.visible, x.full);
    }
    console.log(`  ${tag}: cut heads read ${cut.map((x) => x.visible).join(' | ')}`);

    /* ---- hover: the name, the path or the empty part, a button ---- */
    const points = await js(`(()=>{const out=[];for(const hd of document.querySelectorAll('#stage .room-head')){const n=hd.querySelector('.room-name'),b=hd.getBoundingClientRect(),nb=n.getBoundingClientRect(),id=hd.closest('.room').dataset.room;
      const last=[...hd.children].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().right);const rest=Math.max(...last);
      out.push({id,name:n.textContent,room:'.room[data-room='+JSON.stringify(id)+'] .room-head',nameAt:{x:Math.round(nb.left+nb.width/2),y:Math.round(nb.top+nb.height/2)},gap:{x:Math.round((rest+b.right)/2),y:Math.round(b.top+b.height/2)},gapWide:b.right-rest,
        more:(()=>{const m=hd.querySelector('.room-more');if(!m)return null;const r=m.getBoundingClientRect();return {x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)};})()});}return out})()`);
    for (const p of points) {
      await hoverShown(p.room, p.nameAt, `the name of ${p.name}`, `${tag}: hovering the name of ${p.name} shows its tooltip`, { leave: tag });
      checkTip(await tipText(), p.name, `${tag}: ${p.name} (name)`);
    }
    const pic = points.find((p) => p.name === 'iot-platform-form-2');
    await hoverShown(pic.room, pic.nameAt, `the name of ${pic.name} (the picture)`, `${tag}: the tooltip of the cut head ${pic.name} shows (the picture)`);
    await H.shot(`${process.env.OUT || require('os').tmpdir()}/1905-heads-tip-${tag}.png`, { prep: 'none', delay: 300 });
    const wide = points.find((p) => p.gapWide >= 4);
    assert.ok(wide, `${tag}: a head has an empty part to hover`);
    await hoverShown(wide.room, wide.gap, `the empty part of ${wide.name}`, `${tag}: hovering the empty part of a head shows its tooltip`);
    checkTip(await tipText(), wide.name, `${tag}: ${wide.name} (empty part)`);
    await js(`window.__esc=0;if(!window.__escOn){window.__escOn=1;document.addEventListener('keydown',e=>{if(e.key==='Escape')window.__esc++;});}`);
    await H.key('Escape', [], { pause: 60 });
    await ok(hidden, `${tag}: Escape hides a tooltip the pointer is on, and the key goes on (so it still closes a menu or a chat)`);
    assert.strictEqual(await js(`window.__esc`), 1, `${tag}: Escape hides a tooltip the pointer is on, and the key goes on (so it still closes a menu or a chat)`);
    await away();
    const hov = points.find((p) => p.more);
    await hoverAt(hov.room, hov.more, `the ⋯ button of ${hov.name}`);
    await ok(hidden, `${tag}: on a button of the head (which has its own tooltip) the head's tooltip steps back`, 2000);
    const ped = await js(`(()=>{const hd=document.querySelector(${jsLiteral(hov.room)});const b=hd.querySelector('.room-more');return {title:b.getAttribute('title'),label:b.getAttribute('aria-label')}})()`);
    assert.ok(ped.title && ped.label, `${tag}: the ⋯ button keeps its own title and name`);
    await away();

    /* ---- the keyboard: focus on a control of the head ---- */
    if (BLUR) await H.forceBlur('check-001-room-heads', tag, 'keyboard step'); /* H.forceBlur: fails named on Linux and macOS, prints a skip line on Windows only and the step goes on */
    if (!FOCUS_MUTANT) await H.needFocus(tag + ': before the keyboard step'); /* the real focus back by state, right before the keys */
    await H.key('Shift', [], { pause: 40 }); // keyboard modality, so :focus-visible applies
    const first = points.find((p) => p.name === 'iot-platform-form-2') || points[0];
    await js(`document.activeElement&&document.activeElement.blur&&document.activeElement.blur();document.querySelector(${jsLiteral(first.room + ' .room-more')}).focus()`);
    await ok(shown, `${tag}: keyboard focus on a head's control shows its tooltip`, 2000);
    checkTip(await tipText(), first.name, `${tag}: ${first.name} (focus)`);
    await H.key('Escape', [], { pause: 60 });
    await ok(hidden, `${tag}: Escape hides the head's tooltip`);
    assert.strictEqual(await js(`window.__esc`), 1, `${tag}: a tooltip shown by keyboard focus uses the Escape up (WCAG 1.4.13): it did not reach the page`);
    await js(`document.activeElement.blur()`);
    await ok(hidden, `${tag}: focus away: no tooltip`);
    await H.shot(`${process.env.OUT || require('os').tmpdir()}/1905-heads-${tag}.png`, { prep: 'mouse', delay: 300 });

    /* ---- Real office: the sign says its folder and keeps its name's end ---- */
    await H.load({ w, h, index: INDEX, query: { ...Q, officeview: 'real' }, ready: `document.querySelectorAll('#stage .ro-sign .ro-sc').length>=16`, readyMs: 30000, focus: true });
    await H.needFocus(tag + ' real');
    if (MUTANT === 'sign') await js(`(()=>{for(const s of document.querySelectorAll('#stage .ro-sign')){const b=s.querySelector('b');if(b)b.title=s.dataset.tip;s.removeAttribute('data-tip');}})()`);
    const S = await js(`(()=>[...document.querySelectorAll('#stage .ro-sign')].filter(s=>s.querySelector('.ro-sc')).map(s=>{const b=s.querySelector(':scope>b'),h=b.querySelector(':scope>.rn-h'),t=b.querySelector(':scope>.rn-t'),bb=b.getBoundingClientRect(),tb=t&&t.getBoundingClientRect(),r=s.getBoundingClientRect();
      return {name:b.textContent,bw:Math.round(bb.width),tip:s.dataset.tip||'',title:b.getAttribute('title')||'',tail:t?t.textContent:'',want:window.DurbarCutText.nameTail(b.textContent),whole:!t||(tb.right<=bb.right+0.5),tcut:!!t&&t.scrollWidth>t.clientWidth+0.5,cut:(h||b).scrollWidth>(h||b).clientWidth+0.5,
        at:{x:Math.round(bb.left+Math.min(bb.width,20)/2),y:Math.round(bb.top+bb.height/2)},id:s.dataset.folder,font:parseFloat(getComputedStyle(b).fontSize)};}))()`);
    assert.strictEqual(S.length, 16, `${tag} Real office: 16 folder signs are drawn`);
    for (const s of S) {
      assert.ok(s.tip.split('\n')[0] === s.name && !/\/Users\/|\/home\//.test(s.tip) && /\n(~|\/)/.test(s.tip), `${tag} Real office: the sign of ${s.name} says its folder, masked (${JSON.stringify(s.tip)})`);
      assert.strictEqual(s.title, '', `${tag} Real office: no native title on the sign's name`);
      assert.ok(s.tail === s.want, `${tag} Real office: ${s.name} is split at its tail rule (tail "${s.tail}", wanted "${s.want}")`);
      assert.ok(s.whole || s.tcut, `${tag} Real office: ${s.name}'s tail is whole, or cut with its own ellipsis when the sign is at its narrowest (FR-356), never clipped bare (sign name box ${s.bw}px)`);
      assert.ok(s.font >= 10.5, `${tag} Real office: sign text at least 10.5px (${s.font})`);
    }
    console.log(`  ${tag} Real office: ${S.filter((s) => s.cut).map((s) => s.name + (s.whole ? ' (tail whole)' : ' (tail cut, ' + s.bw + 'px)')).join(' | ')}`);
    sawCutWhole = sawCutWhole || S.some((s) => s.cut && s.whole); /* the arcade's signs have more room: none is cut at 1440x900 and one at 1280x800 (measured), so this is asked of the two sizes together, after the loop */
    const sg = S.find((s) => s.cut) || S[0];
    await hoverShown(`#stage .ro-sign[data-folder=${JSON.stringify(sg.id)}]`, sg.at, `the sign of ${sg.name}`, `${tag} Real office: the Real office sign says its folder on hover (${sg.name})`);
    checkTip(await tipText(), sg.name, `${tag} Real office: ${sg.name}`);
    await H.shot(`${process.env.OUT || require('os').tmpdir()}/1905-sign-tip-${process.env.DRIVER_WORLD || 'photo'}-${tag}.jpg`, { prep: 'none', delay: 300, quality: 60 });
    await away();
  }
  assert.ok(sawCutWhole, 'Real office: at least one cut sign keeps its tail whole (at one of the two sizes)');
  console.log('check-001-room-heads: all checks passed');
  } finally {
    if (copy) fs.rmSync(copy, { recursive: true, force: true });
  }
};
