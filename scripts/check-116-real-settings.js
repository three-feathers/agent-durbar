/*
 * Spec 116 T619 (FR-001..FR-004, FR-070): ONE run of the REAL app (no DURBAR_SIM) that drives Settings > Office memory through the real `memory:*` main side.
 * Linux under xvfb only; no agent session, no AI credits, no network call of ours. NOT in the shared UI suite (ui-suite.js NOT_IN_SUITE says why).
 *
 *   npm run check:116-real                 builds nothing (run `npm run build` first); starts the app, prints the evidence, writes the four pictures
 *   npm run check:116-real -- --mutants    also runs the two mutants (a dist copy with the push, or the re-check, dropped): each must fail at its named step
 *   CHECK116_OUT=<dir>                     where the pictures go (default docs/screenshots)
 *
 * Two parts in one file. Run with `node`, it is the LAUNCHER: it makes a temp root (HOME, userData, three folders), seeds the saved state the real main reads at startup,
 * starts `xvfb-run electron` on an explicit free display (never :99) with an allow-listed environment (no token reaches it), and kills the process group by PID.
 * Loaded by the app as DURBAR_DRIVER, it is the DRIVER: it clicks through the page and asks the real main side (`agentDurbar.memoryStatus()`) at each step.
 *
 * What is real: the window, `memory:status`, `memory:pick` (the folder dialog is main's own `pickFolder`; the hook DURBAR_PICK answers it, as the other drivers do), `memory:apply`,
 * `memory:setOn`, `memory:stop`, `folders:remove` and the `memory:changed` push main sends when an office folder goes. What is seeded: the saved office folders and the memory
 * setting are written to the temp userData BEFORE the app starts (adding a folder in a running app starts an agent app, which this run must not do), so the office restores two
 * folders "not started" (spec 006 FR-020) and the memory folder starts linked to one that overlaps it: the first thing the page shows is Refused. NOT covered here: an overlapping
 * folder ADDED while the memory is On (that is the same `OfficeMap` hook, proven by test-memoryops.ts), and a real agent session reading the folder (T030..T032).
 */
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

const STEP_PUSH = 'remove the overlapping folder: On comes by the push';
const MUTANTS = {
  /* the window never hears `memory:changed` (anchor: main's `changed` hook) */
  nopush: { file: 'dist/main/main.js', edits: [["changed: () => toRenderer('memory:changed', memoryOps?.status()),", 'changed: () => undefined,']], step: STEP_PUSH },
  /* an office folder going away re-checks nothing (anchors: the one hook of `OfficeMap`, and the saved list's hook: removing a folder reaches both) */
  norecheck: { file: 'dist/main/main.js', edits: [['new memoryops_1.OfficeMap(() => getMemoryOps()?.recheck())', 'new memoryops_1.OfficeMap(() => undefined)'], ['folderStore.onListChange = () => getMemoryOps()?.recheck();', 'folderStore.onListChange = () => undefined;']], step: STEP_PUSH },
};

/* ================================ DRIVER ================================ */
async function driver(ctx) {
  const assert = require('assert');
  const { waits, jsLiteral } = require('./driver-helpers');
  const { until, settle } = waits(ctx);
  const ROOT = process.env.CHECK116_ROOT, OUT = process.env.CHECK116_OUT;
  const HOME = path.join(ROOT, 'home');
  const js = (c) => ctx.js(c);
  const log = (...a) => console.log('[116-real]', ...a);
  let n = 0;
  const step = async (name, fn) => {
    n++; log(`step ${n}: ${name}`);
    try { return await fn(); } catch (e) { throw new Error(`step "${name}" failed: ${e && e.message}`); }
  };
  const page = () => js(`(()=>{const t=id=>{const e=document.getElementById(id);return e?e.textContent.trim():null};return {status:t('memStatus'),path:t('memPathText'),notice:t('memNotice'),on:(document.getElementById('memSw')||{getAttribute(){return null}}).getAttribute('aria-checked'),swDisabled:!!(document.getElementById('memSw')||{}).disabled,stopDisabled:!!(document.getElementById('memStop')||{}).disabled}})()`);
  const main = async () => { const s = await js(`window.agentDurbar.memoryStatus()`); return s; };
  const show = (s) => JSON.stringify(s).split(HOME).join('<home>');
  const evidence = async (label) => { const p = await page(), m = await main(); log(`${label} | page: ${JSON.stringify(p.status)} path=${JSON.stringify(p.path)} switch=${p.on}${p.notice ? ' notice=' + JSON.stringify(p.notice) : ''} | main: ${show({ state: m.state, on: m.on, path: m.path, reason: m.reason })}`); return { p, m }; };
  /* a button is clicked once it is there and enabled: a click on a button the page is about to repaint (or one that is disabled while main answers) does nothing */
  const click = async (sel) => { assert.ok(await until(`(()=>{const e=document.querySelector(${jsLiteral(sel)});return !!e&&!e.disabled})()`, 8000), 'ready to click ' + sel); await js(`document.querySelector(${jsLiteral(sel)}).click()`); };
  const shots = async (name) => { for (const [w, h] of [[1440, 900], [1280, 800]]) { ctx.win.setContentSize(w, h); await settle(); await js(`document.getElementById('memH').scrollIntoView({block:'start'})`); await ctx.sleep(300); await ctx.shot(path.join(OUT, `116-real-${name}-${w}x${h}.png`)); log(`shot ${name} ${w}x${h}`); } ctx.win.setContentSize(1440, 900); await settle(); };
  const dialog = async () => { assert.ok(await until(`!!document.getElementById('modeDlg')`, 8000), 'the confirmation dialog opened'); return js(`(()=>{const d=document.getElementById('modeDlg');return {title:d.querySelector('#mdT').textContent,text:d.querySelector('.dlg').innerText.replace(/\\s+/g,' ').slice(0,400),cancelFocused:!!document.activeElement&&document.activeElement.dataset.cancel==='1',buttons:[...d.querySelectorAll('.btn')].map(b=>b.textContent)}})()`); };

  await step('the app is the real one, isolated', async () => {
    assert.ok(!process.env.DURBAR_SIM && !process.env.DURBAR_SIM_FREEZE, 'no DURBAR_SIM');
    assert.strictEqual(await js(`!!window.__durbarSimUi`), false, 'the page has no simulator');
    assert.strictEqual(await js(`new URL(location.href).searchParams.has('sim')`), false, 'no sim in the page address');
    assert.strictEqual(path.resolve(os.homedir()), path.resolve(HOME), 'HOME is the temp one');
    assert.ok(path.resolve(HOME).startsWith(path.resolve(ROOT) + path.sep), 'HOME is under the run root');
    assert.ok(process.env.DURBAR_USER_DATA && path.resolve(process.env.DURBAR_USER_DATA).startsWith(path.resolve(ROOT) + path.sep), 'userData is under the run root');
    log('real app, HOME and userData under the run root (a temp folder), no simulator in the page');
    ctx.win.setContentSize(1440, 900);
    assert.ok(await until(`document.querySelectorAll('#stage .desk[data-id], #stage [data-id]').length>=2`, 20000), 'the two seeded folders are in the office');
    await settle();
  });
  const agents = await js(`window.agentDurbar.listAgents()`);
  const idOf = (name) => { const a = (agents.agents || agents).find((x) => path.basename(x.cwd || '') === name); assert.ok(a, 'agent of ' + name); return a.id; };

  await step('open Settings > Office memory: the section shows without the simulator', async () => {
    await click('#settingsBtn');
    assert.ok(await until(`!!document.getElementById('memBox')&&!!document.getElementById('memStatus')`, 10000), 'the Office memory section is there (no DURBAR_SIM)');
    assert.strictEqual(await js(`document.getElementById('memH').textContent`), 'Office memory');
  });
  await step('refused at start: the saved folder overlaps an office folder, the page names it', async () => {
    assert.ok(await until(`/^Refused/.test((document.getElementById('memStatus')||{}).textContent||'')`, 10000), 'Refused shown');
    const { p, m } = await evidence('refused');
    assert.strictEqual(m.state, 'refused'); assert.strictEqual(m.on, false);
    assert.ok(p.status.includes('~/notes'), 'the clashing folder is named: ' + p.status);
    assert.strictEqual(p.on, 'false'); assert.strictEqual(p.swDisabled, true, 'the switch is disabled while refused');
    await shots('refused');
  });
  await step(STEP_PUSH, async () => {
    const r = await js(`window.agentDurbar.removeFolder(${jsLiteral(idOf('notes'))}, {})`);
    assert.strictEqual(r && r.ok, true, 'folders:remove answered ok');
    // nothing repaints the page but the push: no load() is called after a remove
    assert.ok(await until(`/^On/.test((document.getElementById('memStatus')||{}).textContent||'')`, 8000), 'the page shows On after main pushed memory:changed');
    const { p, m } = await evidence('on (pushed)');
    assert.strictEqual(m.state, 'on'); assert.strictEqual(m.on, true); assert.strictEqual(p.on, 'true');
    assert.strictEqual(p.path, '~/notes/brain');
    await shots('on');
  });
  await step('the memory note in a composer: only for a session that was started with the folder', async () => {
    await click('#stage [data-id=' + JSON.stringify(idOf('proj-b')) + ']');
    await ctx.sleep(1200);
    const note = await js(`(()=>{const h=document.getElementById('memNote');return h?{hidden:h.hidden,text:h.innerText.slice(0,160)}:null})()`);
    const pv = await js(`window.agentDurbar.firstMessagePreview(${jsLiteral(idOf('proj-b'))})`);
    log('note preview of a folder that was restored, not started (no agent session may start): composer box=' + JSON.stringify(note && note.hidden) + ' main preview=' + JSON.stringify(pv && typeof pv.text === 'string' ? 'a note' : pv));
    log('SKIPPED, on purpose: the note is made for a session started WITH the folder; starting one means an agent app, so a composer with a note is not driven here (spec 116 T030..T032)');
    await click('#settingsBtn');
    assert.ok(await until(`!!document.getElementById('memStatus')`, 8000), 'back in Settings');
  });
  await step('turn it off and on', async () => {
    await click('#memSw');
    assert.ok(await until(`document.getElementById('memSw').getAttribute('aria-checked')==='false'&&/off/i.test(document.getElementById('memStatus').textContent)`, 8000), 'off');
    let e = await evidence('off'); assert.strictEqual(e.m.on, false); assert.strictEqual(e.m.state, 'off');
    await click('#memSw');
    const d = await dialog(); log('confirmation: ' + JSON.stringify(d.text)); assert.strictEqual(d.cancelFocused, true, 'Cancel is focused');
    await click('#modeDlg .btn.primary');
    assert.ok(await until(`/^On/.test(document.getElementById('memStatus').textContent)`, 8000), 'on again');
    e = await evidence('on again'); assert.strictEqual(e.m.on, true);
  });
  await step('Stop using: off, no folder', async () => {
    await click('#memStop');
    assert.ok(await until(`/^Not set up/.test(document.getElementById('memStatus').textContent)&&!document.getElementById('memPathText')`, 8000), 'stopped (the state, not the notice: a pushed change clears the notice line by design)');
    const e = await evidence('stopped');
    assert.strictEqual(e.m.on, false); assert.ok(!e.m.path, 'main has no folder'); assert.strictEqual(e.p.path, null); assert.ok(/none chosen/.test(await js(`document.getElementById('memPath').textContent`)));
  });
  await step('Choose folder: Cancel changes nothing', async () => {
    await click('#memChoose');
    const d = await dialog(); log('confirmation: ' + JSON.stringify(d.text) + ' buttons=' + JSON.stringify(d.buttons));
    assert.strictEqual(d.cancelFocused, true, 'Cancel is focused'); assert.strictEqual(d.buttons[0], 'Cancel');
    await click('#modeDlg [data-cancel]');
    assert.ok(await until(`/Nothing was changed/.test(document.getElementById('memNotice').textContent)`, 8000), 'nothing changed');
    const e = await evidence('cancelled'); assert.strictEqual(e.m.on, false); assert.ok(!e.m.path);
  });
  await step('Choose folder, confirm: On with the path', async () => {
    await click('#memChoose');
    await dialog();
    await click('#modeDlg .btn.primary');
    assert.ok(await until(`/^On/.test(document.getElementById('memStatus').textContent)`, 8000), 'On');
    const e = await evidence('chosen');
    assert.strictEqual(e.m.state, 'on'); assert.strictEqual(e.p.path, '~/notes/brain');
    assert.ok(await js(`document.activeElement&&document.activeElement.id==='memChoose'`), 'focus is back on Choose folder');
  });
  await step('Stop using again: off, no folder', async () => {
    await click('#memStop');
    assert.ok(await until(`/^Not set up/.test(document.getElementById('memStatus').textContent)&&!document.getElementById('memPathText')`, 8000), 'stopped (the state, not the notice: a pushed change clears the notice line by design)');
    const e = await evidence('stopped (end)'); assert.strictEqual(e.m.on, false); assert.ok(!e.m.path);
  });
  /* What this proves is "no agent SESSION started": the office still holds only the restored folders (one after the removal), each "not started" (`lazy`), and no agent id appeared. It does NOT prove that no
     agent app's own program ran: the app runs the version and detection probes of the agent apps at startup (src/adapters/detect.ts), which may write state into the temp HOME (a real macOS run
     saw .copilot logs, .claude.json and a .codex tmp there), and they can end before this driver loads. The process list below is one sample, taken now, for the log only. */
  await step('no agent session was started', async () => {
    const now = await js(`window.agentDurbar.listAgents()`);
    const list = now.agents || now;
    log(`agents in the office: ${list.length}, started (not lazy): ${list.filter((x) => x.lazy !== true).length}`);
    assert.strictEqual(list.length, 1, 'only the one restored folder left (the other was removed) is in the office');
    assert.ok(list.every((x) => x.lazy === true), 'every agent is still "not started"');
    if (process.platform !== 'linux') return log('process sample skipped: Linux only');
    const out = require('child_process').execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8' }).split('\n');
    const kids = new Set([process.pid]); let grew = true;
    while (grew) { grew = false; for (const l of out) { const m = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l); if (m && kids.has(+m[2]) && !kids.has(+m[1])) { kids.add(+m[1]); grew = true; } } }
    const names = out.map((l) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(l)).filter((m) => m && kids.has(+m[1]) && +m[1] !== process.pid).map((m) => m[3]);
    const agentApp = names.filter((a) => /(^|[\\/ ])(copilot|claude|codex)([\\/ .]|$)/i.test(a.split(' ')[0] + ' ' + a.split(' ')[1]));
    log(`one sample of the app's descendant processes, now: ${names.length}, agent apps among them: ${agentApp.length} (startup probes may have ended before this sample)`);
  });
  log('PASS');
}

/* ================================ LAUNCHER ================================ */
function launcher() {
  const { spawn, execFileSync } = require('child_process');
  const ROOT = path.join(__dirname, '..');
  const suite = require('./ui-suite');
  const args = process.argv.slice(2);
  const OUT = path.resolve(process.env.CHECK116_OUT || path.join(ROOT, 'docs', 'screenshots'));
  if (process.platform !== 'linux') { console.error('check-116-real-settings: Linux under xvfb only (it is not in the UI suite)'); process.exit(1); }
  try { execFileSync('xvfb-run', ['--help'], { stdio: 'ignore' }); } catch { console.error('check-116-real-settings: xvfb-run is not installed'); process.exit(1); }
  if (!fs.existsSync(path.join(ROOT, 'dist', 'main', 'main.js'))) { console.error('check-116-real-settings: run `npm run build` first'); process.exit(1); }

  /* not the system temp folder: on Linux `/tmp` and `/var/tmp` are system folders the memory folder refuses by design (src/shared/memoryfolder.ts), so the temp root is under `out/` (git-ignored) */
  const base = path.join(ROOT, 'out'); fs.mkdirSync(base, { recursive: true });
  function runOnce(mutant) {
    const root = fs.realpathSync(fs.mkdtempSync(path.join(base, 'durbar-116-real-')));
    const home = path.join(root, 'home'), userData = path.join(root, 'userData');
    const brain = path.join(home, 'notes', 'brain'), other = path.join(home, 'proj-b');
    for (const d of [brain, other, userData, path.join(home, '.config'), path.join(home, '.cache'), path.join(home, '.local', 'share')]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(brain, 'README.md'), '# Brain\n\nNeutral example notes.\n');
    fs.writeFileSync(path.join(other, 'main.txt'), 'example\n');
    /* the saved state main reads at startup: two office folders (restored "not started"), one of them the parent of the memory folder, and the memory setting itself */
    fs.writeFileSync(path.join(userData, 'durbar-folders.json'), JSON.stringify({ version: 1, folders: [{ workspace: path.join(home, 'notes'), permMode: 'read-only' }, { workspace: other, permMode: 'read-only' }] }));
    fs.writeFileSync(path.join(userData, 'durbar-settings.json'), JSON.stringify({ version: 1, memoryFolder: brain, memoryOn: true }), { mode: 0o600 });
    let app = ROOT;
    if (mutant) {
      const m = MUTANTS[mutant];
      app = path.join(root, 'app');
      fs.mkdirSync(app);
      fs.cpSync(path.join(ROOT, 'dist'), path.join(app, 'dist'), { recursive: true });
      fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(app, 'package.json'));
      fs.symlinkSync(path.join(ROOT, 'node_modules'), path.join(app, 'node_modules'), 'dir');
      const f = path.join(app, m.file);
      let text = fs.readFileSync(f, 'utf8');
      for (const [from, to] of m.edits) {
        const hits = text.split(from).length - 1;
        if (hits !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutant}: anchor ${JSON.stringify(from.slice(0, 60))} found ${hits} times, needs exactly 1`); fs.rmSync(root, { recursive: true, force: true }); process.exit(99); }
        text = text.replace(from, () => to);
      }
      fs.writeFileSync(f, text);
    }
    const env = {
      PATH: process.env.PATH, LANG: process.env.LANG || 'C.UTF-8', HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config'), XDG_CACHE_HOME: path.join(home, '.cache'), XDG_DATA_HOME: path.join(home, '.local', 'share'),
      DURBAR_USER_DATA: userData, DURBAR_DRIVER: __filename, DURBAR_PICK: brain, CHECK116_ROOT: root, CHECK116_OUT: mutant ? path.join(root, 'shots') : OUT,
    };
    fs.mkdirSync(env.CHECK116_OUT, { recursive: true });
    const display = String(300 + Math.floor(Math.random() * 400)); // never :99, which is the simulator Ruben watches
    const argv = ['-n', display, ...suite.xvfbScreenArgs(1), require('electron'), app, '--no-sandbox'];
    const child = spawn('xvfb-run', argv, { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'], detached: true, shell: false });
    let log = '';
    const keep = (b) => { log += b.toString(); if (log.length > 400000) log = log.slice(-200000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    return new Promise((resolve) => {
      const timer = setTimeout(() => { log += '\n[check-116] time limit'; suite.killTree(child); }, 180000);
      const done = (code) => { clearTimeout(timer); suite.killTree(child); fs.rmSync(root, { recursive: true, force: true }); resolve({ code, log }); };
      child.on('close', done);
    });
  }
  const lines = (log) => log.split(/\r?\n/).filter((l) => l.startsWith('[116-real]') || l.includes('DRIVER FAILED') || l.includes('[check-116]'));
  (async () => {
    let bad = false;
    const r = await runOnce('');
    for (const l of lines(r.log)) console.log(l);
    if (r.code !== 0 || !r.log.includes('[116-real] PASS') || r.log.includes('DRIVER FAILED')) { console.error('check-116-real-settings: FAILED (exit ' + r.code + ')'); bad = true; }
    else {
      const { compressFile } = require('./compress-shots');
      for (const w of ['refused', 'on']) for (const s of ['1440x900', '1280x800']) { const f = path.join(OUT, `116-real-${w}-${s}.png`); const c = compressFile(f, {}); console.log(`[check-116] ${path.basename(f)}: ${fs.statSync(f).size} bytes (${c && c.status})`); }
      console.log('check-116-real-settings: PASS');
    }
    if (args.includes('--mutants')) {
      for (const name of Object.keys(MUTANTS)) {
        const m = await runOnce(name);
        const failedAt = (m.log.match(/DRIVER FAILED[^\n]*step "([^"]+)" failed/) || [])[1];
        const killed = m.code !== 0 && failedAt === MUTANTS[name].step;
        console.log(`[check-116] mutant ${name}: ${killed ? 'KILLED' : 'NOT KILLED'} (failed at ${JSON.stringify(failedAt || 'nothing')}, wanted ${JSON.stringify(MUTANTS[name].step)})`);
        if (!killed) bad = true;
      }
    }
    process.exit(bad ? 1 : 0);
  })();
}

module.exports = driver;
if (require.main === module) launcher();
