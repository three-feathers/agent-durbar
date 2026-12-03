/*
 * Spec 069 part 3 (T033): an agent's MCP dialog: expand a server row to see its tools (lazy, loading/empty/failed/not-running states),
 * Remove… on servers of an agent app's list or this folder, source chips, on top of spec 058's row (state word, hint, Details / Copy).
 * Simulator only (canned tools; no AI credits).
 *
 *   npm run build
 *   OUT=docs/screenshots DURBAR_USER_DATA=$(mktemp -d) DURBAR_SIM=15 DURBAR_SIM_FREEZE=1 \
 *     DURBAR_DRIVER=$PWD/scripts/shots-069-mcp-tools.js xvfb-run -a npx electron . --no-sandbox
 *
 * Checks, at 1440x900 and 1280x800:
 * - sim-1 (running): every row's name is a button with aria-expanded; github opens "5 tools" with names and one-line descriptions; the
 *   focus stays on the toggle; a second press closes it; docs-search style empty server says "This server lists no tools" (when present).
 * - sim-6: my-notes failed: its tools say "Could not list the tools: ..." (masked text from the sim).
 * - The switch keeps spec 058's verb with this session's scope: "Switch off <server> for <agent> in this session" / "Switch on ..."; with no
 *   running session "... when its session starts" (review on #499).
 * - Remove on a server that is in an agent app's list and the folder's extras lists both places, ticked (the folder row says its stored
 *   secret values are deleted); cancelling the review keeps both copies; confirming it removes both (re-review on #499).
 * - sim-6's failed my-notes keeps spec 058's state word and Details next to the tools toggle (one row, no second repaint path).
 * - Remove… is on github (in the Copilot and Claude Code lists) and opens the remove choice; built-in github-mcp-server has none.
 * - An idle agent with no running session: "Start the session to see its tools."
 * - FR-067: a Tools button (icon, "Tools (25)" / "Tools: 24 of 25 on", >= 24px, contrast >= 4.5) opens the list by Enter; the name still
 *   toggles; with 25 long-described tools every row stays inside the card and the dialog, descriptions clamp at 2 lines.
 * - Text >= 10.5px, the dialog fits. Shots: 069-mcp-tools-<w>x<h>.png. Prints "[069t] PASS".
 */
const assert = require('assert');
const path = require('path');
const { helpers, jsLiteral } = require('./driver-helpers');
const OUT = process.env.OUT || '/tmp';

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { until, settle, js } = H;
  const shot = (name) => H.shot(path.join(OUT, name), { prep: 'mouse', tag: '069t' });
  const fits = () => js(`(()=>{const d=document.querySelector('#scrDlg .dlg').getBoundingClientRect();return d.top>=0&&d.left>=0&&d.bottom<=innerHeight+1&&d.right<=innerWidth+1&&document.documentElement.scrollWidth<=innerWidth;})()`);
  const minFont = () => js(`(()=>{let min=99,who='';document.querySelectorAll('#scrDlg .dlg, #scrDlg .dlg *').forEach(e=>{if(!e.getClientRects().length)return;const own=[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own)return;const f=parseFloat(getComputedStyle(e).fontSize);if(f<min){min=f;who=e.tagName+'.'+e.className}});return {min,who}})()`);
  const closePanel = async () => { await js(`(()=>{const b=document.getElementById('backBtn');if(b)b.click()})()`); await until(`!document.body.classList.contains('panel-open')`); };
  const closeDlg = async () => { await js(`(()=>{const b=[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(x=>x.textContent==='Done'||x.textContent==='Cancel');if(b)b.click();})()`); await until(`!document.getElementById('scrDlg')`); };
  const openMcp = async (id) => {
    await closePanel();
    await js(`document.querySelector(${jsLiteral(`#stage .desk[data-id="${id}"]`)}).click()`);
    assert.ok(await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('mcpBtn')`), 'the chat opened');
    await settle();
    await js(`document.getElementById('mcpBtn').click()`);
    assert.ok(await until(`document.querySelectorAll('#agMcp li.srv').length>0`), 'the MCP dialog lists servers');
    await settle();
  };
  const toolsText = (n) => js(`(document.querySelector(${jsLiteral(`#agMcp li[data-n="${n}"] .mcp-tools`)})||{}).textContent||''`);
  const press = (n) => js(`(()=>{const b=document.querySelector(${jsLiteral(`#agMcp button[data-tools="${n}"]`)});b.focus();b.click();})()`);

  for (const [w, h] of [[1440, 900], [1280, 800]]) {
    await H.load({ w, h, ready: 'fit', focus: true });
    // FR-068: spec 100's report (the owner's case, fixture figures) so the rows carry a token figure
    await js(`window.__durbarSimMcpCtx.set('sim-1',{window:200000,servers:[{name:'github',tokens:41000,source:'reported'},{name:'playwright',tokens:20000,source:'reported'},{name:'my-notes',tokens:12000,source:'reported'},{name:'github-mcp-server',tokens:9000,source:'reported'}]})`);
    await openMcp('sim-1');
    const toggles = await js(`[...document.querySelectorAll('#agMcp li.srv')].map(li=>{const b=li.querySelector('button[data-tools]');return b?b.getAttribute('aria-expanded'):'none'})`);
    assert.ok(toggles.every((x) => x === 'false'), 'every row has a closed tools toggle: ' + JSON.stringify(toggles));
    const sw = await js(`document.querySelector('#agMcp li[data-n="github"] button.swt').getAttribute('aria-label')`);
    assert.match(sw, /^Switch (off|on) github for .+ in this session$/);
    assert.ok(await js(`!!document.querySelector('#agMcp li[data-n="github"] [data-mrm]')`), 'Remove… on a server of an agent app list');
    assert.ok(!(await js(`!!document.querySelector('#agMcp li[data-n="github-mcp-server"] [data-mrm]')`)), 'no Remove on the built-in server');
    await press('github');
    assert.ok(await until(`/5 tools/.test((document.querySelector('#agMcp li[data-n="github"] .mcp-tools')||{}).textContent||'')`), 'github lists its tools');
    assert.match(await toolsText('github'), /search_issues.*Search issues and pull requests/s);
    assert.strictEqual(await js(`document.activeElement&&document.activeElement.dataset.tools`), 'github', 'the focus stays on the toggle');
    assert.strictEqual(await js(`document.querySelector('#agMcp button[data-tools="github"]').getAttribute('aria-expanded')`), 'true');
    assert.ok(await fits(), `${w}: the dialog fits`);
    const mf = await minFont();
    assert.ok(mf.min >= 10.5, `${w}: text >= 10.5px ${JSON.stringify(mf)}`);
    await shot(`069-mcp-tools-${w}x${h}.png`);
    // ---- part 4: single tools off, tri-state, kept per folder ----
    assert.strictEqual(await js(`document.querySelector('#agMcp li[data-n="github"] [data-tall]').getAttribute('aria-checked')`), 'true', 'all tools on at first');
    assert.match(await toolsText('github'), /applies to new sessions and after Restart session/);
    // FR-068: the server's token figure counts the ticked tools only, each tool shows its share, "about"
    const costOf = () => js(`(()=>{const c=document.querySelector('#agMcp li[data-n="github"] .mcp-cost');return c?c.textContent:''})()`);
    const num = (t) => { const m = /([\d.]+)(k?) tokens/.exec(t); return m ? parseFloat(m[1]) * (m[2] ? 1000 : 1) : NaN; };
    const per = () => js(`[...document.querySelectorAll('#agMcp li[data-n="github"] .mcp-ttok')].map(e=>e.textContent)`);
    const cost0 = await costOf();
    assert.ok(num(cost0) > 0, 'github shows a token figure: ' + cost0);
    assert.doesNotMatch(cost0, /applies after/, 'nothing changed yet');
    assert.strictEqual((await per()).length, 5, 'each tool shows its size');
    assert.ok((await per()).every((x) => /^about [\d.]+k? tokens$/.test(x)), 'sizes are "about": ' + JSON.stringify(await per()));
    await js(`document.querySelector('#agMcp input[data-tool="create_issue"]').click()`);
    assert.ok(await until(`document.querySelector('#agMcp li[data-n="github"] [data-tall]').getAttribute('aria-checked')==='mixed'`), 'some tools on: mixed');
    assert.strictEqual(await js(`document.querySelector('#agMcp input[data-tool="create_issue"]').checked`), false);
    assert.ok(await until(`/with 4 of 5 tools; applies after Restart session/.test((document.querySelector('#agMcp li[data-n="github"] .mcp-cost')||{}).textContent||'')`), 'the figure counts the ticked tools: ' + await costOf());
    const cost1 = await costOf();
    assert.ok(num(cost1) < num(cost0), `unticking a tool lowers the figure: ${cost0} -> ${cost1}`);
    assert.match(cost1, /^about /);
    await js(`document.querySelector('#agMcp [data-tall="github"]').click()`); // mixed -> all on: back to the first figure
    assert.ok(await until(`!/applies after/.test((document.querySelector('#agMcp li[data-n="github"] .mcp-cost')||{}).textContent||'x')`), 'all ticked again: the reported figure');
    assert.strictEqual(await costOf(), cost0, 'the same figure as before');
    await js(`document.querySelector('#agMcp input[data-tool="create_issue"]').click()`);
    assert.ok(await until(`/applies after/.test((document.querySelector('#agMcp li[data-n="github"] .mcp-cost')||{}).textContent||'')`));
    assert.match(await toolsText('github'), /5 tools, 1 off/);
    await shot(`069-mcp-tool-toggles-${w}x${h}.png`);
    await closeDlg();
    await js(`document.getElementById('mcpBtn').click()`);
    assert.ok(await until(`document.querySelectorAll('#agMcp li.srv').length>0`));
    await press('github');
    assert.ok(await until(`!!document.querySelector('#agMcp input[data-tool="create_issue"]')`));
    assert.strictEqual(await js(`document.querySelector('#agMcp input[data-tool="create_issue"]').checked`), false, 'kept when the dialog opens again');
    await js(`document.querySelector('#agMcp [data-tall="github"]').click()`);
    assert.ok(await until(`document.querySelector('#agMcp [data-tall="github"]').getAttribute('aria-checked')==='true'`), 'mixed -> all on');
    await js(`document.querySelector('#agMcp [data-tall="github"]').click()`);
    assert.ok(await until(`document.querySelector('#agMcp [data-tall="github"]').getAttribute('aria-checked')==='false'`), 'all on -> all off');
    assert.strictEqual(await js(`document.querySelectorAll('#agMcp li[data-n="github"] input[data-tool]:checked').length`), 0);
    await js(`document.querySelector('#agMcp [data-tall="github"]').click()`);
    assert.ok(await until(`document.querySelector('#agMcp [data-tall="github"]').getAttribute('aria-checked')==='true'`), 'all on again');
    await press('github');
    assert.ok(await until(`!document.querySelector('#agMcp li[data-n="github"] .mcp-tools')`), 'a second press closes it');
    // remove: opens the per-app choice (then cancelled)
    await js(`document.querySelector('#agMcp li[data-n="github"] [data-mrm]').click()`);
    assert.ok(await until(`/Remove "github" from/.test((document.querySelector('#scrDlg h3')||{}).textContent||'')`), 'Remove… asks which lists');
    await closeDlg();
    await closePanel();

    // ---- spec 069 FR-067 (Vikram 2026-11-03): a visible Tools button; long tool descriptions stay inside the card ----
    {
      await openMcp('sim-1');
      const BIG = 'playwright';
      const q = (sel) => `document.querySelector(${jsLiteral(`#agMcp li[data-n="${BIG}"] ${sel}`)})`;
      assert.ok(await js(`!!${q('button.btn.mcp-tbtn[data-tools]')}`), 'playwright has a Tools button');
      const b0 = await js(`(()=>{const b=${q('button.mcp-tbtn')};const r=b.getBoundingClientRect();const lum=c=>{const m=c.match(/[\\d.]+/g).map(Number);const f=v=>{v/=255;return v<=.03928?v/12.92:Math.pow((v+.055)/1.055,2.4)};return .2126*f(m[0])+.7152*f(m[1])+.0722*f(m[2])};
        let bg='rgba(0,0,0,0)',e=b;while(e&&/rgba\\(.*, ?0\\)$|transparent/.test(bg)){bg=getComputedStyle(e).backgroundColor;e=e.parentElement;}
        const a=lum(getComputedStyle(b).color),c=lum(bg),hi=Math.max(a,c),lo=Math.min(a,c);return {w:r.width,h:r.height,vis:r.width>0&&r.height>0&&getComputedStyle(b).visibility==='visible',contrast:(hi+.05)/(lo+.05),text:b.textContent.trim(),svg:!!b.querySelector('svg'),exp:b.getAttribute('aria-expanded')}})()`);
      assert.ok(b0.vis && b0.w >= 24 && b0.h >= 23.99, `${w}: Tools button is visible and >= 24px ${JSON.stringify(b0)}`);
      assert.ok(b0.contrast >= 4.5, `${w}: Tools button contrast >= 4.5 ${JSON.stringify(b0)}`);
      assert.ok(b0.svg && /^Tools$/.test(b0.text) && b0.exp === 'false', 'icon, label "Tools" before the list is loaded, closed: ' + JSON.stringify(b0));
      // keyboard: Enter opens, Space closes, the focus stays on the button
      await js(`${q('button.mcp-tbtn')}.focus()`);
      await H.key('Enter');
      assert.ok(await until(`!!${q('.mcp-tlist')}`), 'Enter on the Tools button opens the list');
      assert.strictEqual(await js(`${q('button.mcp-tbtn')}.getAttribute('aria-expanded')`), 'true');
      assert.strictEqual(await js(`${q('button.mcp-tbtn')}.textContent.trim()`), 'Tools (25)', 'the label shows the count');
      assert.ok(await until(`document.activeElement===${q('button.mcp-tbtn')}`), 'the focus stays on the Tools button');
      // the name still toggles
      await js(`${q('button.mcp-tg')}.click()`);
      assert.ok(await until(`!${q('.mcp-tlist')}`), 'the name closes it');
      await js(`${q('button.mcp-tg')}.click()`);
      assert.ok(await until(`!!${q('.mcp-tlist')}`), 'and opens it');
      await js(`${q('.mcp-tlist input[data-tool="browser_action_2"]')}.click()`);
      assert.ok(await until(`${q('button.mcp-tbtn')}.textContent.trim()==='Tools: 24 of 25 on'`), 'a tool off: "Tools: 24 of 25 on"');
      await js(`${q('.mcp-tlist input[data-tool="browser_action_2"]')}.click()`);
      assert.ok(await until(`${q('button.mcp-tbtn')}.textContent.trim()==='Tools (25)'`), 'back to the count');
      await settle();
      const geo = await js(`(()=>{const card=${q("")};const c=card.getBoundingClientRect(),d=document.querySelector('#scrDlg .dlg').getBoundingClientRect();
        const rows=[...card.querySelectorAll('.mcp-tlist li')];const bad=[];
        for(const r of rows)for(const e of [r,...r.querySelectorAll('*')]){const x=e.getBoundingClientRect();if(x.width&&x.right>c.right+0.5)bad.push((e.tagName+'.'+e.className+' '+(e.textContent||'').slice(0,20)).trim()+' '+Math.round(x.right-c.right));}
        const dlgBad=[...document.querySelectorAll('#scrDlg .dlg *')].filter(e=>e.getClientRects().length&&e.closest('.mcp-tlist')===null&&e.getBoundingClientRect().right>d.right+0.5).map(e=>e.tagName+'.'+e.className);
        const tl=card.querySelector('.mcp-tlist'),tools=card.querySelector('.mcp-tools').getBoundingClientRect();
        const ds=[...card.querySelectorAll('.mcp-tdesc')];const lh=parseFloat(getComputedStyle(ds[0]).lineHeight)||parseFloat(getComputedStyle(ds[0]).fontSize)*1.25;
        return {rows:rows.length,bad,dlgBad,toolsRight:Math.round(tools.right-c.right),tlScroll:tl.scrollWidth-tl.clientWidth,bodyScroll:[...document.querySelectorAll('#scrDlg .dbody, #scrDlg .dlg')].map(e=>e.scrollWidth-e.clientWidth),docScroll:document.documentElement.scrollWidth-innerWidth,
          clamp:getComputedStyle(ds[0]).webkitLineClamp,maxH:Math.max(...ds.map(e=>e.getBoundingClientRect().height)),lh,truncated:ds.filter(e=>e.scrollHeight>e.clientHeight+1).length,titles:ds.every(e=>e.title&&e.title===e.textContent),codeOne:[...card.querySelectorAll('.mcp-tlist code')].every(e=>e.getBoundingClientRect().height<=lh*1.6)}})()`);
      assert.strictEqual(geo.rows, 25, 'all 25 tool rows');
      assert.deepStrictEqual(geo.bad, [], `${w}: every tool row is inside the card ${JSON.stringify(geo)}`);
      assert.deepStrictEqual(geo.dlgBad, [], `${w}: nothing sticks out of the dialog ${JSON.stringify(geo)}`);
      assert.ok(geo.toolsRight <= 0.5 && geo.tlScroll <= 0 && geo.docScroll <= 0 && geo.bodyScroll.every((x) => x <= 0), `${w}: no horizontal overflow ${JSON.stringify(geo)}`);
      assert.strictEqual(geo.clamp, '2', 'the description is clamped to 2 lines');
      assert.ok(geo.maxH <= geo.lh * 2 + 1.5 && geo.truncated > 0, `${w}: a long description is cut at 2 lines ${JSON.stringify(geo)}`);
      assert.ok(geo.titles && geo.codeOne, `${w}: full text in the title, the name on one line ${JSON.stringify(geo)}`);
      const mf2 = await minFont();
      assert.ok(mf2.min >= 10.5, `${w}: text >= 10.5px with 25 tools ${JSON.stringify(mf2)}`);
      await shot(`069-mcp-tools-many-${w}x${h}.png`);
      await closeDlg();
      await closePanel();
    }

    // ---- a failed server ----
    await openMcp('sim-6');
    assert.match(await js(`document.querySelector('#agMcp li[data-n="my-notes"] .mst-w').textContent`), /Failed/, 'spec 058 state word on the row');
    assert.ok(await js(`!!document.querySelector('#agMcp li[data-n="my-notes"] button[data-det]')`), 'spec 058 Details beside the tools toggle');
    await press('my-notes');
    assert.ok(await until(`/Could not list the tools/.test((document.querySelector('#agMcp li[data-n="my-notes"] .mcp-tools')||{}).textContent||'')`), 'a failed server says why');
    await closeDlg();

    // ---- an agent without a running session ----
    const idle = await js(`(()=>{const d=document.querySelector('#stage .desk.is-idle');return d?d.dataset.id:null})()`);
    if (idle) {
      await openMcp(idle);
      if (/no running session/.test(await js(`document.querySelector('#scrDlg .dbody').textContent`))) {
        // review on #499: no session, so the switch does not say "in this session"
        const isw = await js(`(document.querySelector('#agMcp button.swt:not([disabled])')||{getAttribute:()=>''}).getAttribute('aria-label')`);
        if (isw) assert.match(isw, /when its session starts$/, isw);
        const first = await js(`document.querySelector('#agMcp button[data-tools]').dataset.tools`);
        await press(first);
        assert.ok(await until(`/Start the session to see its tools/.test((document.querySelector('#agMcp .mcp-tools')||{}).textContent||'')`), 'not running: nothing asked');
      }
      await closeDlg();
    }
  }
  // review on #503: focus keyed on server + tool. Two open servers share the tool name `search`; a real Space on the second server's box
  // toggles that box and the focus stays on it (not on the first server's `search`); a box that cannot change is focusable, says why, and
  // Space leaves it as it is.
  await openMcp('sim-1');
  await press('my-notes');
  assert.ok(await until(`!!document.querySelector('#agMcp input[data-tool="search"][data-tsrv="my-notes"]')`), 'my-notes tools');
  await press('github-mcp-server');
  assert.ok(await until(`!!document.querySelector('#agMcp input[data-tool="search"][data-tsrv="github-mcp-server"]')`), 'github-mcp-server tools');
  const sel = '#agMcp input[data-tool="search"][data-tsrv="github-mcp-server"]';
  await js(`document.querySelector(${jsLiteral(sel)}).focus()`);
  await H.key('Space');
  assert.ok(await until(`document.querySelector(${jsLiteral(sel)}).checked===false`), 'Space turned the second server\'s search off');
  assert.ok(await until(`(()=>{const f=document.activeElement;return !!f&&f.dataset.tool==='search'&&f.dataset.tsrv==='github-mcp-server'})()`), 'focus stays on github-mcp-server / search after the repaint, not my-notes / search: ' + (await js(`JSON.stringify(document.activeElement&&document.activeElement.dataset)`)));
  assert.strictEqual(await js(`document.querySelector('#agMcp input[data-tool="search"][data-tsrv="my-notes"]').checked`), true, 'the other server\'s search is untouched');
  await H.key('Space');
  assert.ok(await until(`document.querySelector(${jsLiteral(sel)}).checked===true`), 'and back on');
  const odd = '#agMcp input[data-tool="run query"][data-tsrv="github-mcp-server"]';
  assert.deepStrictEqual(await js(`(()=>{const x=document.querySelector(${jsLiteral(odd)});const why=document.getElementById(x.getAttribute('aria-describedby')||'');return [x.disabled,x.getAttribute('aria-disabled'),x.tabIndex>=0,!!why&&why.getClientRects().length>0&&/can't be turned off/.test(why.textContent)]})()`), [false, 'true', true, true], 'focusable, aria-disabled, with a visible reason');
  await js(`document.querySelector(${jsLiteral(odd)}).focus()`);
  await H.key('Space');
  await settle();
  assert.strictEqual(await js(`document.querySelector(${jsLiteral(odd)}).checked`), true, 'Space does not change it');
  // the list closes while a box has the focus: the focus goes to that server's tools toggle, not to body
  await js(`document.querySelector(${jsLiteral(sel)}).focus()`);
  await js(`document.querySelector('#agMcp button[data-tools="github-mcp-server"]').click()`);
  await js(`document.querySelector(${jsLiteral(sel)})&&document.querySelector(${jsLiteral(sel)}).focus()`);
  assert.ok(await until(`!document.querySelector(${jsLiteral(sel)})&&document.activeElement&&document.activeElement.dataset.tools==='github-mcp-server'`), 'focus on the server\'s tools toggle after the list closed');
  await closeDlg();

  // review on #499: a server that is in an agent app's list AND this folder's extras: Remove offers both places, ticked, and removes both
  const ada = await js(`(()=>{const a=__durbarSimUi.agents().find(x=>!x.parent&&/mcp-swiss$/.test(x.room||''));return a?a.id:null})()`);
  assert.ok(ada, 'an agent in mcp-swiss');
  assert.ok(await js(`(async()=>{const b=__durbarSimUi.bridge();const p=await b.mcpGlobalPreview({name:'playwright',transport:'stdio',command:'npx',args:['@playwright/mcp@latest'],env:[],headers:[]},['codex'],'ref');const r=await b.mcpGlobalApply(p.token,[]);return !!(r&&r.ok)})()`), 'playwright added to the Codex list too');
  await openMcp(ada);
  assert.match(await js(`document.querySelector('#agMcp li[data-n="playwright"] .srv-top').textContent`), /Codex.*Durbar folder|Durbar folder.*Codex/s);
  await js(`document.querySelector('#agMcp li[data-n="playwright"] [data-mrm]').click()`);
  assert.ok(await until(`!!document.querySelector('#scrDlg [name=gFolder]')`), 'the picker lists the folder copy');
  assert.deepStrictEqual(await js(`[...document.querySelectorAll('#scrDlg .gapps input')].map(x=>(x.value==='on'?'folder':x.value)+':'+x.checked)`), ['codex:true', 'folder:true'], 'every place, all ticked');
  assert.match(await js(`document.querySelector('#scrDlg [name=gFolder]').closest('label').textContent`), /stored secret values are deleted/, 'the folder row says its stored values go');
  // re-review on #499: cancelling the file review removes nothing, the folder copy included
  await js(`[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(x=>x.textContent==='Review…').click()`);
  assert.ok(await until(`!!document.querySelector('#scrDlg .gpvl li[data-extra]')`), 'the folder copy is an entry of the review');
  await js(`[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(x=>x.textContent==='Cancel').click()`);
  assert.ok(await until(`(()=>{const li=document.querySelector('#agMcp li[data-n="playwright"]');return !!li&&/Durbar folder/.test(li.querySelector('.srv-top').textContent)&&/Codex/.test(li.querySelector('.srv-top').textContent)})()`, 4000),
    'a cancelled review keeps both copies: ' + (await js(`(document.querySelector('#agMcp li[data-n="playwright"] .srv-top')||{}).textContent||'(no row)'`)));
  await js(`document.querySelector('#agMcp li[data-n="playwright"] [data-mrm]').click()`);
  assert.ok(await until(`!!document.querySelector('#scrDlg [name=gFolder]')`), 'the picker again');
  await js(`[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(x=>x.textContent==='Review…').click()`);
  assert.ok(await until(`!!document.querySelector('#scrDlg .gpvl li[data-extra]')`), 'the Codex file and the folder copy are reviewed');
  await js(`[...document.querySelectorAll('#scrDlg .dbtn .btn')].find(x=>/^Remove from 2 places$/.test(x.textContent)).click()`);
  // both copies gone: the row is gone, or (the running session still has it until it ends) shows neither source
  assert.ok(await until(`(()=>{if(!document.querySelector('#agMcp'))return false;const li=document.querySelector('#agMcp li[data-n="playwright"]');return !li||!/Codex|Durbar folder/.test(li.querySelector('.srv-top').textContent)})()`, 4000),
    'both copies gone: ' + (await js(`(document.querySelector('#agMcp li[data-n="playwright"] .srv-top')||{}).textContent||'(no row)'`)));
  await closeDlg();
  console.log('[069t] PASS');
};
