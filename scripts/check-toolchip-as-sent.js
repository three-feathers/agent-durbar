/*
 * Check for spec 120 stage 2 slice 2a-1 (FR-441; was check-toolchip-mask.js, spec 005 FR-342): a tool call's chip in the chat shows the call's
 * argument as the agent app sent it. Simulator only (no agent app, no AI credits).
 *
 *   npm run check:ui -- --only check-toolchip-as-sent
 *
 * Values are invented and built from pieces at run time (no secret-looking literal in this file): a token-shaped word, a header value, an
 * option value and a password inside a URL, the shapes the window's chip mask hid before spec 120. Through the simulator's test hook
 * (`__durbarSimEmit`, the path of its own events) the first agent gets tool calls whose argument holds one, at a call's start and in a later
 * update that brings the arguments. For each chip: its visible line and its `title` hold the argument's one-line form, the open chip's command
 * holds it with its line breaks, and Copy copies exactly that text at once, with no confirm (the window hid nothing; spec 005 FR-411's confirm
 * stays for main's own flag, `argsMasked`, which check-005-chip-copy drives). An argument longer than main's limit (100,000 characters) arrives
 * empty, as main sends it, and the chip names its length only (spec 005 FR-438; the simulator applies main's rule). In Flat and in Real office,
 * at 1440x900. A miss prints DRIVER FAILED.
 */
const assert = require('assert');
const { helpers, jsLiteral } = require('./driver-helpers');

const j = (...p) => p.join('');
const TOK = j('gh', 'p_', 'Zr4Kq8', 'Wm2Lx7', 'Vt5Np3', 'Hs9Bc6', 'Jd1Fg0', 'Ya', 'Ue3w'); // a bare token-shaped word
const BEARER = j('Qx7', 'Mw2Rt9', 'Lp4Vz8', 'Nc3Hk'); // a header value
const OPTV = j('Pv6', 'Tq1Zm4', 'Wx8Rs'); // an option value
const URLPW = j('Hn5', 'Jw8Kd2', 'Bq7'); // a password inside a URL
const CASES = [
  { id: 'hdr', tool: 'bash', args: { command: j('curl -s -H "Authorization', ': Bearer ', BEARER, '" https://api.example.test/v1/items') }, v: BEARER },
  { id: 'opt', tool: 'bash', args: { command: j('npm run deploy -- --', 'token=', OPTV, ' --env staging') }, v: OPTV },
  { id: 'bare', tool: 'bash', args: { command: j('echo ', TOK, ' | wc -c') }, v: TOK },
  { id: 'url', tool: 'web_fetch', args: { url: j('https://ana:', URLPW, '@db.example.test/admin?x=1') }, v: URLPW },
  { id: 'urlcmd', tool: 'bash', args: { command: j('git clone https://ana:', URLPW, '@git.example.test/acme/app.git') }, v: URLPW },
  { id: 'lines', tool: 'bash', args: { command: j('cd app &&\n  curl -H "Authorization', ': Bearer ', BEARER, '" \\\n  https://api.example.test/') }, v: BEARER },
  { id: 'long', tool: 'bash', args: { command: j('echo ', 'ab '.repeat(34000), TOK) }, v: TOK, long: true }, // past main's limit: the simulator sends it empty with its length
];
const argOf = (c) => String(c.args.command || c.args.url);

module.exports = async (ctx) => {
  const H = helpers(ctx);
  const { js, until } = H;
  const emit = (e) => js(`window.__durbarSimEmit(Object.assign(${jsLiteral(e)},{timestamp:Date.now()}))`);
  let ID = '';
  /* what a chip shows: line, title, aria-labels, open command, the copied text (Copy pressed, the page's own handler), whether it asked */
  const read = (callId) => js(`(async()=>{const c=window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(callId)});if(!c||!c.isConnected)return null;
      const code=(c.querySelector('code')||{}).textContent||'', pre=(c.querySelector('pre.cmd')||{}).textContent||'';
      let copied='',asked=false;const b=c.querySelector('.cp-cmd');
      if(b){const w=navigator.clipboard.writeText;navigator.clipboard.writeText=t=>{copied=String(t);return Promise.resolve();};try{b.click();await new Promise(r=>setTimeout(r,60));
        const d=document.querySelector('#modeDlg [role=alertdialog]');if(d){asked=true;d.querySelector('[data-cancel]').click();await new Promise(r=>setTimeout(r,30));}}finally{navigator.clipboard.writeText=w;}}
      return {code,title:c.title,pre,copied,asked,hasCopy:!!b};})()`);
  const checkChip = async (tag, callId, c) => {
    const v = await read(callId);
    assert.ok(v, `${tag}: the chip of ${callId} is in the chat`);
    if (c.long) { // spec 005 FR-438: arrives empty; the chip names its length and has no open command
      assert.ok(v.code === '' && !v.hasCopy && /Arguments too long to show \([\d,]+ characters\)/.test(v.title), `${tag}: LONG an over-limit argument is named, not shown: ${JSON.stringify(v.title)}`);
      return;
    }
    const raw = argOf(c), flat = raw.replace(/\s+/g, ' ');
    assert.ok(v.code.includes(c.v) && flat.startsWith(v.code.replace(/\s+$/, '')), `${tag}: LINE shows the argument as sent: ${v.code.slice(0, 120)}`);
    assert.ok(v.title.includes(c.v), `${tag}: TITLE shows the value: ${v.title.slice(0, 120)}`);
    assert.strictEqual(v.pre, raw, `${tag}: COMMAND shows the argument as sent, line breaks kept`);
    assert.ok(v.hasCopy && !v.asked, `${tag}: COPY copies at once, no confirm (asked ${v.asked})`);
    assert.strictEqual(v.copied, raw, `${tag}: COPY copies the argument as sent`);
  };
  const open = async (id) => { await js(`window.__durbarSimUi.crew.openPanel(${jsLiteral(id)})`); await until(`document.body.classList.contains('panel-open')&&!!document.getElementById('chat')`, 10000); };
  const agentId = () => js(`(()=>{const a=window.__durbarSimUi.agents().find(x=>!x.parent&&x.live);return a?a.id:''})()`);
  const REAL = `!!document.querySelector('#stage .ro .ro-plate')&&document.getElementById('stage').dataset.d==='real'`;
  for (const [world, query] of [['flat', {}], ['real', { officeview: 'real' }]]) {
    await H.load({ w: 1440, h: 900, query, ready: world === 'real' ? REAL : 'fit', settle: world !== 'real' });
    const id = ID = await agentId();
    assert.ok(id, `${world}: a live agent`);
    await open(id);
    for (const c of CASES) {
      const cs = `${world}-${c.id}-s`;
      await emit({ type: 'toolCall', sessionId: id, callId: cs, tool: c.tool, phase: 'start', args: c.args });
      assert.ok(await until(`!!window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cs)})`, 5000), `${world}: chip ${cs}`);
      await checkChip(`${world} start ${c.id}`, cs, c);
      const cu = `${world}-${c.id}-u`;
      await emit({ type: 'toolCall', sessionId: id, callId: cu, tool: c.tool, phase: 'start', args: c.tool === 'web_fetch' ? { url: 'https://example.com/' } : { command: 'echo start' } });
      assert.ok(await until(`!!window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cu)})`, 5000), `${world}: chip ${cu}`);
      await emit({ type: 'toolCall', sessionId: id, callId: cu, tool: c.tool, phase: 'update', args: c.args });
      await emit({ type: 'toolCall', sessionId: id, callId: cu, tool: c.tool, phase: 'complete', output: 'done' });
      assert.ok(await until(`(()=>{const c=window.__durbarSimUi.chipEl(${jsLiteral(ID)},${jsLiteral(cu)});return !!c&&!c.classList.contains('run')})()`, 5000), `${world}: chip ${cu} done`);
      await checkChip(`${world} update ${c.id}`, cu, c);
    }
    // the task line's label (the card's task) shows the same argument as sent
    const task = String(await js(`window.__durbarSimUi.taskLabel('bash',${jsLiteral(argOf(CASES[0]))})`));
    assert.ok(task.includes(BEARER), `${world}: TASK the task line's label shows the value: ${task.slice(0, 120)}`);
    console.log(`[toolchip-as-sent] ${world}: ${CASES.length * 2} chips as sent (start and update)`);
  }
  console.log('[toolchip-as-sent] all checks passed');
};
