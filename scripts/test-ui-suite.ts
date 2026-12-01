/** Unit test (spec 008 FR-091): the ui-suite driver list is not stale, and the runner never uses a shell. No Electron is started. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import { execFileSync, spawnSync } from 'child_process';

const ROOT = path.join(__dirname, '..', '..');
const SUITE = path.join(ROOT, 'scripts', 'ui-suite.js');
const names = execFileSync(process.execPath, [SUITE, '--list'], { encoding: 'utf8' }).split(/\r?\n/).filter(Boolean);
assert.ok(names.length >= 15, `ui-suite lists ${names.length} drivers`);
for (const n of names) {
  const file = n.split(' ')[0];
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts', file + '.js')), `listed driver exists: ${file}`);
}
const src = fs.readFileSync(SUITE, 'utf8');
assert.ok(/shell: false/.test(src) && !/shell: true/.test(src) && !/execSync\(|exec\(/.test(src), 'the runner spawns without a shell');
assert.ok(/require\('electron'\)/.test(src), 'it starts the Electron binary directly');
{ // spec 102 T204 (#1403): UI_SUITE_DPR takes 1.25 and 1.5 besides 1..4; nothing else reaches the command line
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { dprOk } = require(SUITE) as { dprOk: (v: string) => boolean };
  for (const v of ['1', '2', '4', '1.25', '1.5']) assert.ok(dprOk(v), `UI_SUITE_DPR=${v} is passed on`);
  for (const v of ['', '0', '5', '1.3', '1.50', '1.5;x', '--x', '1.25 ']) assert.ok(!dprOk(v), `UI_SUITE_DPR=${JSON.stringify(v)} is ignored`);
}
// spec 008 FR-112: a syntax error fails at once (node --check, no shell) before any Electron starts
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { syntaxErrors } = require(SUITE) as { syntaxErrors: (f: string[]) => { file: string; error: string }[] };
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-syntax-'));
  const good = path.join(tmp, 'good.js'), bad = path.join(tmp, 'bad.js');
  fs.writeFileSync(good, 'module.exports = async (ctx) => { await ctx.sleep(1); };\n');
  fs.writeFileSync(bad, 'module.exports = async (ctx) => { await ctx.sleep(1) ;\n');
  assert.deepStrictEqual(syntaxErrors([good]), [], 'a driver that parses passes');
  const errs = syntaxErrors([good, bad]);
  assert.ok(errs.length === 1 && errs[0].file.endsWith('bad.js') && /SyntaxError/.test(errs[0].error), 'a driver with a syntax error is reported with node\'s message');
  fs.rmSync(tmp, { recursive: true, force: true });
  assert.deepStrictEqual(syntaxErrors(names.map((n) => path.join(ROOT, 'scripts', n.split(' ')[0] + '.js')).concat(path.join(ROOT, 'scripts', 'driver-helpers.js'))), [], 'every listed driver and the helpers parse');
  assert.ok(src.indexOf('syntaxErrors([...new Set(') > 0 && src.indexOf('syntaxErrors([...new Set(') < src.indexOf('await Promise.all(Array.from({ length: jobs }, worker))'), 'the syntax pass runs before the first driver starts');
  // the real runner: a broken driver named with --only stops before Electron, at once, with the file and exit 1
}
// spec 008 FR-211 (issue #1557): a missing build fails in seconds with its path, before any Electron starts
(async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { buildProblem } = require(path.join(ROOT, 'scripts', 'ensure-electron.js')) as { buildProblem: (root: string) => string };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const suite = require(SUITE) as { main: (o: object) => Promise<void>; runOne: (d: object, out: string, o: object) => Promise<{ ok: boolean; why: string }> };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const par = require(path.join(ROOT, 'scripts', 'check-parallel.js')) as { main: (o: object) => Promise<number> };
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-nobuild-'));
  const file = path.join(tmp, 'dist', 'main', 'main.js');
  const rel = path.join('dist', 'main', 'main.js'); // as the platform prints it, relative to the repo folder
  const want = `the build is missing: ${rel} does not exist; run \`npm run build\` first`;
  const msg = buildProblem(tmp);
  assert.ok(msg.startsWith(want) && !msg.includes(tmp), `the problem is the plain line with the relative path and no absolute one: ${msg}`);
  fs.mkdirSync(path.join(tmp, 'dist', 'main'), { recursive: true });
  fs.writeFileSync(file, '');
  assert.ok(buildProblem(tmp).startsWith(`the build is missing: ${path.join('dist', 'renderer', 'index.html')} does not exist`), 'a missing renderer page is named too');
  fs.mkdirSync(path.join(tmp, 'dist', 'renderer'), { recursive: true });
  fs.writeFileSync(path.join(tmp, 'dist', 'renderer', 'index.html'), '');
  assert.strictEqual(buildProblem(tmp), '', 'with both files there is no problem');
  fs.rmSync(path.join(tmp, 'dist'), { recursive: true, force: true });
  const missing = () => buildProblem(tmp);
  const quiet = () => undefined;
  const calls: string[] = [];
  const realLog = console.log;
  console.log = quiet;
  const outDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-nobuild-out-'));
  const prevOut = process.env.UI_SUITE_OUT;
  process.env.UI_SUITE_OUT = outDir;
  try {
    await assert.rejects(suite.main({ build: missing, argv: ['--only', names[1].split(' ')[0]], ensure: () => { calls.push('ensure'); return true; }, run: async () => { calls.push('run'); return { ok: true, secs: 0, why: '', log: '' }; } }), (e: Error) => e.message.includes(want) && !e.message.includes(tmp) && /npm run build` first/.test(e.message) && /no driver was started/.test(e.message), 'ui-suite: a missing build stops the runner with its path and "no driver was started"');
    assert.strictEqual(calls.join(','), '', 'ui-suite: a missing build stops the runner before Electron is fetched (ensure) or a driver started (run)');
    const r = await suite.runOne({ name: names[1].split(' ')[0], sim: false }, outDir, { build: missing, launch: [process.execPath, ['-e', 'process.exit(0)']] }); // the launch is a harmless stand-in: with the check gone it would pass, and no Electron starts
    assert.ok(!r.ok && r.why.includes(want), 'ui-suite: runOne returns the missing build as a failed run without spawning');
    const lines: string[] = [];
    const failed = await par.main({ build: missing, ensure: () => { calls.push('ensure'); return true; }, runJob: async () => { calls.push('job'); return 'ok'; }, available: () => Infinity, jobs: [{ label: 'a' }, { label: 'b' }], workers: 2, log: (l: string) => lines.push(l) });
    assert.ok(failed === 2 && calls.length === 0 && lines.some((l) => l.includes(want)), 'check-parallel: a missing build starts no part and says which file');
  } finally {
    console.log = realLog;
    if (prevOut === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = prevOut;
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  // every other launcher that starts the dev Electron on the repo folder calls the same buildProblem(): a copy of scripts/ in a folder with no build
  // (spec 008 FR-211). The plain-Node launchers are run as they are started by hand: exit 2 and the message, nothing started.
  const copy = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-nobuild-copy-'));
  try {
    fs.cpSync(path.join(ROOT, 'scripts'), path.join(copy, 'scripts'), { recursive: true });
    fs.copyFileSync(path.join(ROOT, 'package.json'), path.join(copy, 'package.json'));
    // a stand-in for the electron package: the path it exports is node itself, so a launcher whose guard is gone runs `node .` (no dist: exits 1 at once) and never starts a real Electron
    fs.mkdirSync(path.join(copy, 'node_modules', 'electron'), { recursive: true });
    fs.writeFileSync(path.join(copy, 'node_modules', 'electron', 'index.js'), 'module.exports = process.execPath;\n');
    fs.writeFileSync(path.join(copy, 'node_modules', 'electron', 'package.json'), '{"name":"electron","version":"0.0.0","main":"index.js"}\n');
    const wantCopy = want; // the same relative text; the folder's own path must not appear
    for (const f of ['check-mac-titlebar', 'check-office-overlap', 'check-theme-geometry', 'check-perf', 'world-matrix']) {
      const r = spawnSync(process.execPath, [path.join(copy, 'scripts', f + '.js')], { encoding: 'utf8', shell: false, windowsHide: true, timeout: 20000 });
      assert.ok(r.status === 2 && String(r.stderr).includes(wantCopy) && !String(r.stderr).includes(copy) && /npm run build` first/.test(String(r.stderr)), `${f}: a missing build exits 2 with the path and \`npm run build\` first (got ${r.status}: ${String(r.stderr).slice(0, 200)})`);
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const rec = require(path.join(copy, 'scripts', 'perf-record.js')) as { recordAll: (o: object) => Promise<number> };
    const errs: string[] = [];
    const realErr = console.error;
    console.error = (m: string) => { errs.push(String(m)); };
    let code: number;
    try { code = await rec.recordAll({ quick: true, runs: 1 }); } finally { console.error = realErr; }
    assert.ok(code === 2 && errs.some((m) => m.includes(wantCopy)), 'perf-record: a missing build returns 2 with the path before any Electron starts');
  } finally {
    fs.rmSync(copy, { recursive: true, force: true });
  }
  // release-video asks the same helper (deps.buildProblem is the test's way in), before it checks Electron or starts a recording
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const rv = require(path.join(ROOT, 'scripts', 'release-video.js')) as { main: (a: string[], d: object) => Promise<unknown> };
  const rvOut = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-nobuild-rv-'));
  try {
    const rvCalls: string[] = [];
    await assert.rejects(rv.main(['--version', 'v0.0.1', '--out', rvOut, '--scenes', 'office'], { hasFfmpeg: () => true, chooseScenes: () => ['office'], releaseSources: () => [], buildProblem: () => msg, ensure: () => { rvCalls.push('ensure'); return true; }, runOne: async () => { rvCalls.push('run'); return { ok: true }; } }), (e: Error) => e.message === msg, 'release-video: a missing build stops it with the shared message');
    assert.strictEqual(rvCalls.length, 0, 'release-video: nothing started');
  } finally {
    fs.rmSync(rvOut, { recursive: true, force: true });
  }
  for (const f of ['check-mac-titlebar', 'check-office-overlap', 'check-theme-geometry', 'check-perf', 'world-matrix', 'perf-record', 'release-video']) {
    assert.ok(/buildProblem/.test(fs.readFileSync(path.join(ROOT, 'scripts', f + '.js'), 'utf8')), `${f} calls the shared buildProblem`);
  }
  // installed-app-check.js and pack-esm-check.js run inside the PACKAGED app (a different build, resources/app.asar): they must not look for dist/
  for (const f of ['installed-app-check', 'pack-esm-check']) assert.ok(!/buildProblem/.test(fs.readFileSync(path.join(ROOT, 'scripts', f + '.js'), 'utf8')), `${f} starts or runs in the packaged app and gets no dist guard`);
  assert.ok(src.indexOf('const noBuild = build()') > src.indexOf('syntaxErrors([...new Set(') && src.indexOf('const noBuild = build()') < src.indexOf('if (!ensure())'), 'the build check sits after the syntax pass and before the Electron install');
  process.stdout.write('ui-suite missing build: ok\n');
})().catch((e) => { console.error(e); process.exitCode = 1; });
// spec 008 FR-212 (issue #1572): a name in --only that matches no driver fails the run, even when another name matches
(async () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const suite = require(SUITE) as { main: (o: object) => Promise<void>; DRIVERS: { name: string; label?: string }[]; NOT_IN_SUITE: Record<string, string> };
  const labelled = suite.DRIVERS.find((d) => d.label && d.label !== d.name && d.label.includes(' '));
  assert.ok(labelled, 'the suite has an entry with its own label (for the label case)');
  const good = suite.DRIVERS[0].name;
  const [notIn] = Object.keys(suite.NOT_IN_SUITE);
  const ran: string[] = [];
  const opts = (only: string[]) => ({ build: () => '', argv: ['--only', only.join(',')], ensure: () => true, run: async (d: { name: string; label?: string }) => { ran.push(d.label || d.name); return { ok: true, secs: 0, why: '', log: '' }; } });
  const outDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-only-'));
  const prevOut = process.env.UI_SUITE_OUT;
  process.env.UI_SUITE_OUT = outDir;
  const realLog = console.log;
  console.log = () => undefined;
  try {
    await assert.rejects(suite.main(opts([good, 'no-such-driver-zz'])), (e: Error) => /no-such-driver-zz matches no driver/.test(e.message) && /no driver was started/.test(e.message), 'ui-suite --only: an unknown name beside a valid one fails and is named');
    assert.strictEqual(ran.join(','), '', 'ui-suite --only: nothing ran, and it failed before any driver');
    await assert.rejects(suite.main(opts([good, notIn])), (e: Error) => e.message.includes(`${notIn} is not a ui-suite driver: ${suite.NOT_IN_SUITE[notIn]}`), 'ui-suite --only: a name that is deliberately not in the suite gets its written reason');
    await assert.rejects(suite.main(opts([good.slice(0, -1) + 'x', 'qqqq-nothing-like-it'])), (e: Error) => e.message.includes(`${good.slice(0, -1)}x matches no driver; did you mean ${good}`) && /qqqq-nothing-like-it matches no driver\n/.test(e.message + '\n'), 'ui-suite --only: a near name gets "did you mean", a far one none');
    assert.strictEqual(ran.length, 0, 'ui-suite --only: no driver ran in the failing cases');
    await suite.main(opts([labelled.label as string]));
    await suite.main(opts([good, labelled.name]));
    assert.ok(ran.includes(labelled.label as string) && ran.includes(good), 'ui-suite --only: a label and a driver name still select their entries');
  } finally {
    console.log = realLog;
    if (prevOut === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = prevOut;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  assert.ok(src.indexOf('unknownOnly(a.only)') > 0 && src.indexOf('unknownOnly(a.only)') < src.indexOf('const todo = shard('), 'the name check comes before the shard split');
  process.stdout.write('ui-suite --only unknown names: ok\n');
})().catch((e) => { console.error(e); process.exitCode = 1; });
// spec 008 FR-213 (issue #1591): under xvfb-run the screen is as big as the window at the requested density (Xvfb's default 1280x1024 left a DPR 2 window mostly off screen)
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { xvfbScreenArgs, launchCommand } = require(SUITE) as { xvfbScreenArgs: (dpr: string, env?: Record<string, string>) => string[]; launchCommand: (x: boolean, e: string, a: string[], dpr: string, env?: Record<string, string>) => [string, string[]] };
  const screen = (dpr: string, env: Record<string, string> = {}): string => xvfbScreenArgs(dpr, env)[1];
  assert.strictEqual(screen('1'), '-screen 0 1920x1100x24', 'DPR 1: 1920x1100, colour depth 24 (more than the old 1280x1024)');
  assert.strictEqual(screen('2'), '-screen 0 3840x2200x24', 'xvfb screen: DPR 2 holds a 1440x900 window at 2880x1800 device pixels');
  assert.strictEqual(screen('1.5'), '-screen 0 2880x1650x24', 'DPR 1.5 is scaled the same way');
  assert.strictEqual(screen(''), screen('1'), 'an unset density counts as 1');
  assert.strictEqual(screen('7;rm'), screen('1'), 'a bad density counts as 1');
  assert.strictEqual(screen('2', { UI_SUITE_XVFB_SCREEN: '3000x2000x24' }), '-screen 0 3000x2000x24', 'UI_SUITE_XVFB_SCREEN replaces the computed screen');
  assert.strictEqual(screen('2', { UI_SUITE_XVFB_SCREEN: '3000x2000; rm -rf' }), '-screen 0 3840x2200x24', 'a malformed override is ignored');
  for (const dpr of ['1', '2', '4']) {
    const m = /^-screen 0 (\d+)x(\d+)x24$/.exec(screen(dpr));
    assert.ok(m && Number(m[1]) >= 1440 * Number(dpr) && Number(m[2]) >= 900 * Number(dpr), `the screen is at least a 1440x900 window at DPR ${dpr}`);
  }
  const [file, list] = launchCommand(true, '/e/electron', ['/repo', '--no-sandbox', '--force-device-scale-factor=2'], '2', {});
  assert.ok(file === 'xvfb-run' && list[0] === '-a' && list[1] === '-s' && list[2] === '-screen 0 3840x2200x24' && list[3] === '/e/electron' && list.slice(4).join() === '/repo,--no-sandbox,--force-device-scale-factor=2', 'xvfb launch: -a kept, -s and its screen as separate entries before the binary and its arguments');
  assert.ok(src.includes('launchCommand(useXvfb, electron, argv, dpr)') && !src.includes("['xvfb-run', ['-a', electron"), 'runOne starts a driver through launchCommand, not an inline xvfb-run call without a screen');
  assert.deepStrictEqual(launchCommand(false, '/e/electron', ['/repo'], '2', {}), ['/e/electron', ['/repo']], 'without xvfb the binary is started as before');
}
// spec 008 FR-269 (issue #1628): the launchers whose window is wider than Xvfb's default 1280x1024 start Electron through launchCommand (the sized screen);
// the three that read no pixels and no pointer keep the plain call, on purpose (the reasons are in the spec's table), so a change there has to decide again
{
  const read = (n: string): string => fs.readFileSync(path.join(ROOT, 'scripts', n), 'utf8');
  for (const n of ['check-office-overlap.js', 'check-theme-geometry.js', 'check-mac-titlebar.js', 'world-matrix.js', 'installed-app-ci.js']) {
    const s = read(n);
    assert.ok(s.includes("require('./ui-suite.js').launchCommand("), `xvfb launcher: ${n} starts Electron through launchCommand (the sized Xvfb screen)`);
    assert.ok(!/'xvfb-run',\s*\['-a'/.test(s), `xvfb launcher: ${n} has no plain xvfb-run -a call (it would get Xvfb's 1280x1024 default for a 1440x900 window)`);
  }
  const { syntaxErrors: syn } = require(SUITE) as { syntaxErrors: (f: string[]) => { file: string; error: string }[] }; // eslint-disable-line @typescript-eslint/no-require-imports
  assert.deepStrictEqual(syn(['check-office-overlap.js', 'check-theme-geometry.js', 'check-mac-titlebar.js', 'world-matrix.js', 'installed-app-ci.js'].map((n) => path.join(ROOT, 'scripts', n))), [], 'xvfb launcher: the five changed launchers still parse');
  for (const n of ['check-perf.js', 'perf-record.js', 'pack-esm-ci.js']) {
    assert.ok(/'xvfb-run',\s*\['-a'/.test(read(n)) && !read(n).includes('launchCommand('), `xvfb launcher: ${n} keeps its plain xvfb-run -a on purpose (no pixels, no pointer; spec 008 FR-269)`);
  }
}
// issue #748 (spec 021 FR-057): no asserting driver sits unrun. Every scripts/check-*.js and shots-*.js that asserts is in the suite, in
// shots-docs' DOC_SHOTS (retaken by `npm run shots:docs`), or in NOT_IN_SUITE with a written reason
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DRIVERS, NOT_IN_SUITE } = require(SUITE) as { DRIVERS: { name: string }[]; NOT_IN_SUITE: Record<string, string> };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { DOC_SHOTS } = require(path.join(ROOT, 'scripts', 'shots-docs.js')) as { DOC_SHOTS: { name: string }[] };
  const inSuite = new Set(DRIVERS.map((d) => d.name)), inDocs = new Set(DOC_SHOTS.map((d) => d.name));
  /** The names of the asserting drivers in `dir` that nothing runs and nothing explains. */
  const orphans = (dir: string, listed: Record<string, string>): string[] => fs.readdirSync(dir).filter((f) => /^(check|shots)-.+\.js$/.test(f))
    .map((f) => f.slice(0, -3))
    .filter((n) => /\bassert\b/.test(fs.readFileSync(path.join(dir, n + '.js'), 'utf8')) && !inSuite.has(n) && !inDocs.has(n) && !(n in listed));
  assert.deepStrictEqual(orphans(path.join(ROOT, 'scripts'), NOT_IN_SUITE), [], 'an asserting driver is in DRIVERS, in shots-docs DOC_SHOTS or in NOT_IN_SUITE with a reason (issue #748)');
  for (const [n, why] of Object.entries(NOT_IN_SUITE)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'scripts', n + '.js')), `NOT_IN_SUITE names a driver that exists: ${n}`);
    assert.ok(typeof why === 'string' && why.length >= 40, `NOT_IN_SUITE ${n} says why`);
    assert.ok(!inSuite.has(n) && !inDocs.has(n), `${n} is run, so it leaves NOT_IN_SUITE`);
  }
  // the guard itself: a new asserting driver that is not listed is found, a listed one is not (what the mutation check relies on)
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-orphans-'));
  fs.writeFileSync(path.join(tmp, 'check-new.js'), "const assert = require('assert');\nmodule.exports = async () => { assert.ok(true); };\n");
  fs.writeFileSync(path.join(tmp, 'check-nothing.js'), 'module.exports = async () => {};\n');
  assert.deepStrictEqual(orphans(tmp, {}), ['check-new'], 'an asserting driver nobody lists is reported; a script without asserts is not');
  assert.deepStrictEqual(orphans(tmp, { 'check-new': 'a reason that is long enough to count here' }), [], 'and a listed one is not');
  fs.rmSync(tmp, { recursive: true, force: true });
}
// spec 001 FR-082/FR-083: every screenshot the README and the website link is retaken by `npm run shots:docs`, or has a reason
{
  const DOCS = path.join(ROOT, 'scripts', 'shots-docs.js');
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const docs = require(DOCS) as { coverage: () => { linked: string[]; uncovered: string[]; unlinked: string[]; explainedButMade: string[]; missingDrivers: string[] }; NO_DRIVER: Record<string, string> };
  const c = docs.coverage();
  assert.ok(c.linked.length >= 30, `the README, gallery and landing page link ${c.linked.length} screenshots`);
  assert.deepStrictEqual(c.uncovered, [], 'every linked screenshot has a driver in scripts/shots-docs.js DOC_SHOTS, or a reason in NO_DRIVER');
  assert.deepStrictEqual(c.unlinked, [], 'DOC_SHOTS retakes only linked screenshots');
  assert.deepStrictEqual(c.explainedButMade, [], 'a file is either retaken or explained, not both');
  assert.deepStrictEqual(c.missingDrivers, [], 'every driver in DOC_SHOTS exists');
  for (const [f, why] of Object.entries(docs.NO_DRIVER)) assert.ok(typeof why === 'string' && why.length >= 10, `NO_DRIVER ${f} says why`);
  for (const f of c.linked) assert.ok(fs.existsSync(path.join(ROOT, 'docs', 'screenshots', f)), `linked screenshot exists: ${f}`);
  const dsrc = fs.readFileSync(DOCS, 'utf8');
  assert.ok(!/shell: true|execSync\(|exec\(/.test(dsrc) && /suite\.runOne/.test(dsrc), 'shots-docs starts drivers through ui-suite runOne, never a shell');
  assert.ok(/DURBAR_SIM_CLOCK: clock/.test(dsrc), 'shots-docs pins the page clock (FR-084)');
}
// spec 008 FR-136 (issue #922): a driver's window that closes fails the run, once per window; allow() is for a deliberate close; a normal end closes nothing
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { guardWindow } = require(path.join(ROOT, 'scripts', 'driver-helpers.js')) as { guardWindow: (w: unknown, fail: (m: string) => void, app?: unknown) => { allow: () => void } };
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { EventEmitter } = require('events') as typeof import('events');
  type Setup = (w: InstanceType<typeof EventEmitter>, a: InstanceType<typeof EventEmitter>, g: { allow: () => void }) => void;
  const run = (setup: Setup): string[] => {
    const w = new EventEmitter(), a = new EventEmitter(), fails: string[] = [];
    setup(w, a, guardWindow(w, (m) => fails.push(m), a));
    return fails;
  };
  assert.strictEqual(run(() => undefined).length, 0, 'a driver that ends normally (no close) is not a failure');
  assert.strictEqual(run((w) => w.emit('closed')).length, 0, 'the window closing alone (the normal end: app.exit) is not a failure; the quit-less exit never emits window-all-closed');
  const closed = run((w, a) => { w.emit('closed'); a.emit('window-all-closed'); });
  assert.ok(closed.length === 1 && /DRIVER FAILED/.test(closed[0]) && /window closed/.test(closed[0]), 'a closed window that ends the app fails with a clear DRIVER FAILED message');
  assert.strictEqual(run((w, a, g) => { g.allow(); w.emit('closed'); a.emit('window-all-closed'); }).length, 0, 'allow() before a deliberate close: no failure');
  assert.strictEqual(run((w, a) => { a.emit('window-all-closed'); w.emit('closed'); }).length, 0, 'window-all-closed from another window is not this one closing');
  { const w = new EventEmitter(), a = new EventEmitter(), fails: string[] = []; guardWindow(w, (m) => fails.push(m), a); guardWindow(w, (m) => fails.push(m), a); w.emit('closed'); a.emit('window-all-closed'); assert.strictEqual(fails.length, 1, 'helpers() twice on one window reports once'); }
  assert.doesNotThrow(() => guardWindow(undefined, () => undefined), 'no window, no guard');
  const dh = fs.readFileSync(path.join(ROOT, 'scripts', 'driver-helpers.js'), 'utf8');
  assert.ok(/function waits\(ctx\) \{\s*guardWindow\(ctx\.win\)/.test(dh), 'waits(ctx) arms the guard, so every driver (helpers() calls waits) is covered');
  // every ui-suite driver takes its waits from the shared helpers, so none escapes the guard
  for (const n of new Set(names.map((x) => x.split(' ')[0]))) assert.ok(/driver-helpers/.test(fs.readFileSync(path.join(ROOT, 'scripts', n + '.js'), 'utf8')), `driver ${n} uses the shared helpers (and so the window guard)`);
}
const main = fs.readFileSync(path.join(ROOT, 'src', 'main', 'main.ts'), 'utf8');
assert.ok(/app\.exit\(failed \? 1 : 0\)/.test(main), 'a failing driver exits 1 (FR-090)');
assert.ok(/dev\.DURBAR_DRIVER \|\| dev\.DURBAR_SHOT \? \{ enableLargerThanScreen: true \}/.test(main), 'test windows may be larger than the screen (FR-093, macOS runners)');
// ---- CI layout (spec 008 FR-104..FR-110, owner decision 2026-10-22): few runner tickets per PR, every check still somewhere ----
const WF = path.join(ROOT, '.github', 'workflows');
const ci = fs.readFileSync(path.join(WF, 'ci.yml'), 'utf8');
/** The `jobs:` blocks of a workflow, by job id (2-space keys under `jobs:`). */
const jobsOf = (y: string): Record<string, string> => {
  const body = y.slice(y.search(/^jobs:/m));
  const out: Record<string, string> = {};
  const re = /^ {2}([\w-]+):\r?\n([\s\S]*?)(?=^ {2}[\w-]+:\r?\n|(?![\s\S]))/gm;
  for (let m = re.exec(body); m; m = re.exec(body)) out[m[1]] = m[2];
  return out;
};
const ciJobs = jobsOf(ci);
// FR-104: no separate "What changed" job, and no job waits for another one in a pull request; the one exception (spec 117 FR-018) is the short
// "Build and test (<os>)" summary, which waits for the npm test parts (the parts themselves start at once)
const PARTS = ['test-ubuntu', 'test-windows', 'test-macos'];
assert.ok(!ciJobs.changes && Object.entries(ciJobs).every(([id, body]) => !/needs:/.test(body) || (id === 'build-test' && body.includes('needs: [test-ubuntu, test-windows, test-macos]'))), 'ci.yml: no changes job, and no needs except the Build and test summary on its parts');
for (const j of [...PARTS, 'office-check']) assert.ok(ciJobs[j] && ciJobs[j].includes('bash .github/scripts/ci-changes.sh') && ciJobs[j].includes('fetch-depth: 2'), `ci.yml ${j} works out what changed inline`);
const changesSh = fs.readFileSync(path.join(ROOT, '.github', 'scripts', 'ci-changes.sh'), 'utf8');
const changes = fs.readFileSync(path.join(ROOT, '.github', 'scripts', 'ci-changes.js'), 'utf8');
assert.ok(changesSh.includes("git show 'HEAD^1:.github/scripts/ci-changes.js'") && changesSh.includes('node "$tmp/.github/scripts/ci-changes.js" --root .'), 'ci-changes.sh runs the base copy of the one decision, ci-changes.js (FR-191; test:cichanges runs it)');
assert.ok(changes.includes("['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD']") && changes.includes("env.EVENT_NAME !== 'pull_request'"), 'ci-changes.js: diff of the test merge commit on PRs, everything on other events (test:cichanges runs it)');
// FR-191: on a pull request the office job's steps (office layout and, since FR-194, package smoke) follow `ui`; Build and test keeps `code`
assert.ok(!ciJobs['office-check'].includes("outputs.code == 'true'") && ciJobs['office-check'].includes("steps.changes.outputs.ui == 'true'"), 'ci.yml office-check runs its steps only when ui=true');
for (const j of PARTS) assert.ok(ciJobs[j].includes("steps.changes.outputs.code == 'true'") && !ciJobs[j].includes('outputs.ui'), `ci.yml ${j} (Build and test parts) still runs on every code change`);
// the required check names of the main ruleset still report on every pull request
for (const name of ['name: Build and test (${{ matrix.os }})', 'name: Office layout check (xvfb)']) assert.ok(ci.includes(name), `ci.yml keeps the required check ${name}`);
// FR-194: packaging is a step of the office job (the old required check "Package smoke (unpacked Linux app)" is gone), runs even when
// the layout steps failed, and the job fails when either part failed and says which
assert.ok(!ciJobs['package-smoke'] && ci.split('name: Package smoke (unpacked Linux app)').length === 2, 'ci.yml: no separate Package smoke job, one step of that name');
const officeJob = ciJobs['office-check'];
const B = `steps\\.build\\.outcome == 'success'`;
const packageRe = new RegExp(`- name: Package smoke \\(unpacked Linux app\\)\\r?\\n\\s+if: \\$\\{\\{ !cancelled\\(\\) && steps\\.changes\\.outputs\\.ui == 'true' && ${B} \\}\\}\\r?\\n\\s+id: package\\r?\\n\\s+run: npm run pack:dir:prebuilt`);
const layoutRe = new RegExp(`if: \\$\\{\\{ !cancelled\\(\\) && steps\\.changes\\.outputs\\.ui == 'true' && ${B} \\}\\}\\r?\\n\\s+id: layout`);
const geometryRe = new RegExp(`id: geometry\\r?\\n\\s+if: [^\\r\\n]*&& ${B}\\r?\\n`);
assert.ok(packageRe.test(officeJob), 'FR-194: the office job packs the app after the layout steps with the wrapped ${{ !cancelled() && ... }} (not always(): a cancel stops the run), only on a successful build');
assert.ok(layoutRe.test(officeJob), 'FR-194: the layout runs after a failed geometry step (wrapped !cancelled()), only on a successful build');
assert.ok(geometryRe.test(officeJob), 'FR-194: geometry runs only on a successful build');
// the dots in steps.build.outcome are literal: the same job with any other character there must fail each guard
const dotMutant = officeJob.split('steps.build.outcome').join('steps_build_outcome');
assert.ok(dotMutant !== officeJob && [packageRe, layoutRe, geometryRe].every((re) => !re.test(dotMutant)), 'FR-194: a literal . in steps.build.outcome (an escaped dot, not any character)');
assert.ok(/id: build\r?\n\s+if: steps\.changes\.outputs\.ui == 'true'\r?\n\s+run: npm run build/.test(officeJob) && /id: install\r?\n\s+if: steps\.changes\.outputs\.ui == 'true'\r?\n\s+uses: \.\/\.github\/actions\/npm-ci/.test(officeJob), 'FR-194: install and build have ids so the summary can name them');
assert.strictEqual((officeJob.match(/if: .*always\(\)/g) || []).length, 1, 'FR-194: always() only on the summary step');
assert.ok(officeJob.indexOf('npm run pack:dir:prebuilt') > officeJob.indexOf('node scripts/check-parallel.js') && officeJob.split('npm run build').length === 2, 'FR-194: one build, then layout, then packaging');
assert.ok(/for part in INSTALL BUILD GEOMETRY LAYOUT PACKAGE/.test(officeJob) && ['install', 'build', 'geometry', 'layout', 'package'].every((x) => officeJob.includes(`steps.${x}.outcome`)) && officeJob.includes('GITHUB_STEP_SUMMARY') && /if: always\(\)\r?\n\s+shell: bash/.test(officeJob), 'FR-194: the last step fails the job and names the failed part (install, build, geometry, layout, package) from the step outcomes');
// an `if:` that starts with `!` must be wrapped in ${{ }}: unquoted, YAML reads `!cancelled()` as a tag and the whole workflow does not load
for (const f of fs.readdirSync(WF).filter((x) => /\.ya?ml$/.test(x))) {
  const txt = fs.readFileSync(path.join(WF, f), 'utf8');
  assert.ok(!/^\s*(- )?if:\s*!/m.test(txt), `${f}: an if: starting with ! is not wrapped in \${{ }} (invalid YAML)`);
  // a real parser when one is installed (js-yaml is only a transitive dependency, so it is optional here; the guard above is the floor)
  let yaml: { load: (s: string) => unknown } | undefined;
  try { yaml = require('js-yaml'); } catch { yaml = undefined; }
  if (yaml) assert.doesNotThrow(() => (yaml as { load: (s: string) => unknown }).load(txt), `${f} is not valid YAML`);
}
const bt = ciJobs['build-test'];
assert.ok(bt.includes('os: [ubuntu-latest, windows-latest, macos-latest]'), 'Build and test reports for ubuntu, windows and macos');
// FR-106: on pull requests and merge queue entries no macOS part runs and the Linux summary reports for macOS; the real macOS parts run on every other event
// (spec 117 FR-018; scripts/test-ci-shards.ts runs the summary's script for every result)
assert.ok(ciJobs['test-macos'].includes("if: ${{ !github.event.pull_request.draft && github.event_name != 'pull_request' && github.event_name != 'merge_group' }}") && ciJobs['test-macos'].includes('runs-on: macos-latest'), 'macOS parts: real macOS, never on PR or queue');
assert.ok(bt.includes('macOS build and test does not run on pull requests or merge queue entries (spec 008 FR-106') && bt.includes('runs-on: ubuntu-latest'), 'the Linux summary says where macOS runs');
assert.ok(/^ {2}schedule:/m.test(ci) && /^ {2}push:\r?\n {4}branches: \[main\]/m.test(ci), 'ci.yml runs nightly and on pushes to main (where macOS really runs)');
// FR-105: one office job runs theme geometry and the whole office layout in parallel parts
const office = ciJobs['office-check'];
assert.ok(office.includes('node scripts/check-theme-geometry.js') && office.includes('node scripts/check-parallel.js') && /CHECK_SHARDS: '\d+'/.test(office) && office.includes(`CHECK_MOTION: '1'`), 'ci.yml: one office job, geometry and all parts, motion on');
// FR-108: ui-platforms is one job per OS with every check; macOS nightly and by hand
const wf = fs.readFileSync(path.join(WF, 'ui-platforms.yml'), 'utf8');
for (const os of ['ubuntu-latest', 'macos-latest', 'windows-latest']) assert.ok(wf.includes(os), `the workflow runs on ${os}`);
for (const step of ['check-theme-geometry.js', 'check-office-overlap.js', 'check-mac-titlebar.js', 'ui-suite.js']) assert.ok(wf.includes(step), `the workflow runs ${step}`);
assert.ok(!/part:/.test(wf) && !/OFFICE_SHARD/.test(wf), 'one job per OS: the office layout runs whole, no parts');
// spec 117 FR-012 / O2 (T403): Windows UI shards on a pull request only with os_sensitive; the per-event matrix is evaluated in test:uievents
assert.ok(wf.includes(`os: \${{ fromJSON((github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') && '["ubuntu-latest","macos-latest","windows-latest"]' || (github.event_name == 'pull_request' && needs.changes.outputs.os_sensitive == 'false') && '["ubuntu-latest"]' || '["ubuntu-latest","windows-latest"]') }}`), 'macOS UI checks only nightly and by hand; Windows on a PR only when OS-sensitive');
assert.ok(/^ {2}schedule:/m.test(wf), 'ui-platforms.yml runs nightly');
// FR-191: a cheap decision job; the shards need it and run only on ui=true; "UI suite complete" passes when ui=false, fails when the decision failed
{
  const uj = jobsOf(wf);
  assert.ok(uj.changes && uj.changes.includes('bash .github/scripts/ci-changes.sh') && uj.changes.includes('fetch-depth: 2') && uj.changes.includes('ui: ${{ steps.changes.outputs.ui }}') && uj.changes.includes('os_sensitive: ${{ steps.changes.outputs.os_sensitive }}'), 'ui-platforms.yml: a changes job outputs ui and os_sensitive');
  assert.ok(uj.ui.includes('needs: changes') && uj.ui.includes("if: ${{ !github.event.pull_request.draft && needs.changes.outputs.ui == 'true' }}"), 'the UI shards run only when ui=true');
  const c = uj.complete;
  assert.ok(c.includes('needs: [changes, ui]') && c.includes('CHANGES: ${{ needs.changes.result }}') && c.includes('UI_NEEDED: ${{ needs.changes.outputs.ui }}'), 'UI suite complete reads the decision');
  assert.ok(c.indexOf('test "$CHANGES" = "success"') > 0 && c.indexOf('test "$CHANGES" = "success"') < c.indexOf('if [ "$UI_NEEDED" = "false" ]') && c.includes('test "$RESULT" = "success"'), 'a failed decision fails; ui=false passes; otherwise every shard must pass');
  for (const p of ["'.github/scripts/ci-changes.*'", "'.github/actions/npm-ci/**'", "'tsconfig.json'", "'build/**'"]) assert.ok(wf.split(p).length === 3, `ui-platforms.yml prefilters ${p} on pull requests and pushes`);
}
assert.ok(wf.includes("OFFICE_HERE: ${{ (matrix.os != 'ubuntu-latest' || (github.event_name != 'pull_request' && github.event_name != 'push'))"), 'Linux skips the office layout here only for the events where ci.yml runs it');
// FR-098: every workflow with a required check also runs on merge queue entries
const sk = fs.readFileSync(path.join(WF, 'spec-kit.yml'), 'utf8');
for (const [f, y] of [['ci.yml', ci], ['spec-kit.yml', sk]]) assert.ok(/^ {2}merge_group:/m.test(y), `${f} runs on merge_group`);
// FR-109: the Spec Kit gate re-runs on description edits (Spec-Exempt line), not on label changes
assert.ok(/types: \[opened, synchronize, reopened, edited, ready_for_review\]/.test(sk) && !/types: \[[^\]]*labeled/.test(sk), 'spec-kit.yml: edited yes, labeled/unlabeled no');
// FR-107: pull request workflows skip drafts, run again when marked ready, and cancel superseded runs, never runs on main
for (const f of ['ci.yml', 'ui-platforms.yml', 'spec-kit.yml', 'install-check.yml', 'installed-app.yml', 'packaged-check.yml', 'pages.yml', 'macos-pr.yml', 'mac-titlebar-pr.yml']) {
  const y = fs.readFileSync(path.join(WF, f), 'utf8');
  assert.ok(/^ {2}pull_request:\r?\n {4}types: \[[^\]]*ready_for_review\]/m.test(y), `${f}: runs again when a draft is marked ready`);
  const jobs = jobsOf(y);
  for (const [id, body] of Object.entries(jobs)) if (!/^ {4}needs:/m.test(body)) assert.ok(/^ {4}if: (.*!github\.event\.pull_request\.draft|github\.event_name == 'workflow_dispatch' && )/m.test(body), `${f} ${id}: skipped on a draft (or never on a PR)`);
  // spec 117 FR-014 / O3 (T010): ui-platforms.yml's main pushes share one cancelling group; its events are evaluated in test:uievents
  if (f === 'ui-platforms.yml') assert.ok(y.includes("group: ${{ github.workflow }}-${{ github.event_name == 'push' && 'ui-main' || github.event.pull_request.number || github.run_id }}") && y.includes("cancel-in-progress: ${{ github.event_name == 'pull_request' || github.event_name == 'push' }}"), `${f}: one group per PR and one for main pushes, cancelling PR and main-push runs only`);
  else assert.ok(/group: \$\{\{ github\.workflow \}\}-\$\{\{ github\.event\.pull_request\.number \|\| github\.(run_id|ref) \}\}/.test(y) && /cancel-in-progress: \$\{\{ github\.event_name == 'pull_request' \}\}/.test(y), `${f}: one concurrency group per PR, cancelling only PR runs`);
}
// FR-135: the real macOS build and test runs on a pull request only for platform-sensitive paths (GitHub's `paths:` filter), never
// as a required check (the ruleset keeps the FR-106 stub), and uses no secrets and no pull_request_target
const mp = fs.readFileSync(path.join(WF, 'macos-pr.yml'), 'utf8');
const mpPaths = (mp.match(/^ {4}paths:\r?\n((?: {6}- '[^']+'\r?\n)+)/m)?.[1] ?? '').split(/\r?\n/).map((l) => l.replace(/^ {6}- '|'$/g, '')).filter(Boolean);
for (const p of ['src/main/**', 'src/adapters/**', 'src/shared/**', 'src/preload/**', 'scripts/fakes/**', 'scripts/run-tests.js', 'scripts/test-*', 'scripts/*.sh', 'package.json', 'package-lock.json']) assert.ok(mpPaths.includes(p), `macos-pr.yml filters on ${p}`);
assert.ok(!mpPaths.some((p) => p.startsWith('src/renderer') || p.startsWith('docs') || p.startsWith('specs')), 'macos-pr.yml: UI, docs and specs do not start macOS');
assert.ok(/runs-on: macos-latest/.test(mp) && mp.includes('npm test') && !/pull_request_target|secrets\./.test(mp) && !/^ {2}push:|schedule:/m.test(mp), 'macos-pr.yml: real macOS npm test on pull requests only, no secrets');
assert.ok(!/name: Build and test/.test(mp), 'macos-pr.yml does not reuse a required check name');
{ // FR-191: the macOS job's first step decides; every later step runs only on macos=true (docs and a version-only bump skip them)
  const mj = jobsOf(mp)['macos-test'];
  const steps = mj.slice(mj.indexOf('steps:')).split(/\n {6}- /).slice(1);
  assert.ok(mj.includes('fetch-depth: 2') && steps[1].includes('id: changes') && steps[1].includes('bash .github/scripts/ci-changes.sh'), 'macos-pr.yml: checkout, then the decision');
  assert.ok(steps.length >= 6 && steps.slice(2).every((st) => st.startsWith("if: steps.changes.outputs.macos == 'true'")), 'macos-pr.yml: every step after the decision needs macos=true');
}
// FR-200: the Mac title bar check on a pull request that changes the renderer's CSS: its own workflow (`paths:` is workflow-level),
// that check only, no secrets, not required; the filter is matched here the way GitHub does (glob over the changed paths)
{
  const mt = fs.readFileSync(path.join(WF, 'mac-titlebar-pr.yml'), 'utf8');
  const paths = (mt.match(/^ {4}paths:\r?\n((?: {6}- '[^']+'\r?\n)+)/m)?.[1] ?? '').split(/\r?\n/).map((l) => l.replace(/^ {6}- '|'$/g, '')).filter(Boolean);
  const globRe = (g: string) => new RegExp('^' + g.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*\*\//g, '\u0001').replace(/\*\*/g, '\u0002').replace(/\*/g, '[^/]*').replace(/\u0001/g, '(?:.*/)?').replace(/\u0002/g, '.*') + '$');
  const matches = (ps: string[], files: string[]) => files.some((f) => ps.some((g) => globRe(g).test(f)));
  const sel = (ps: string[]) => ({
    css: matches(ps, ['src/renderer/styles.css']), nested: matches(ps, ['src/renderer/realoffice/sets/x.css']), own: matches(ps, ['scripts/check-mac-titlebar.js']),
    docs: matches(ps, ['docs/collaboration.md', 'specs/008-packaging-and-release/spec.md', 'README.md']), js: matches(ps, ['src/renderer/app.js']), main: matches(ps, ['src/main/main.ts']),
  });
  assert.deepStrictEqual(sel(paths), { css: true, nested: true, own: true, docs: false, js: false, main: false }, 'mac-titlebar-pr.yml: a CSS or check change matches; docs, specs, renderer JS and main do not');
  // mutants: a filter that also takes docs, and one that lost the CSS glob, are told apart
  assert.strictEqual(sel([...paths, 'docs/**']).docs, true, 'mutant: docs/** added is seen');
  assert.strictEqual(sel(paths.filter((p) => !p.endsWith('.css'))).css, false, 'mutant: without the CSS glob a CSS change no longer matches');
  assert.ok(paths.every((p) => !/^(src\/main|src\/adapters|src\/shared|src\/preload|package)/.test(p)), 'mac-titlebar-pr.yml: no main-process path');
  assert.ok(/runs-on: macos-latest/.test(mt) && mt.includes('node scripts/check-mac-titlebar.js') && !/npm test|ui-suite|check-office/.test(mt.replace(/#.*$/gm, '')), 'mac-titlebar-pr.yml: the Mac title bar check only');
  assert.ok(!/pull_request_target|secrets\./.test(mt.replace(/#.*$/gm, '')) && !/^ {2}(push|schedule|merge_group|workflow_dispatch):/m.test(mt), 'mac-titlebar-pr.yml: pull requests only, no secrets');
  assert.ok(/permissions:\r?\n {2}contents: read\r?\n/.test(mt) && !/name: Build and test/.test(mt), 'mac-titlebar-pr.yml: contents: read, no required check name');
  for (const a of mt.match(/uses: [^\s]+@[0-9a-f]{40}/g) ?? []) assert.ok(mp.includes(a) || a.includes('./'), `mac-titlebar-pr.yml: ${a} is an action pin macos-pr.yml already uses`);
  assert.ok(!/uses: [^.\s][^\s]*@(?![0-9a-f]{40})/.test(mt), 'mac-titlebar-pr.yml: every action is pinned to a commit');
}
// FR-106: macOS runs on pull requests nowhere (installed app, packaged check and install check too) and nightly failures are reported
for (const f of ['installed-app.yml', 'packaged-check.yml']) {
  const y = fs.readFileSync(path.join(WF, f), 'utf8');
  assert.ok(/^ {2}schedule:/m.test(y) && y.includes(`(github.event_name == 'schedule' || github.event_name == 'workflow_dispatch') &&`) && !/os: \[/.test(y), `${f}: macOS only nightly and by hand`);
}
const ic = fs.readFileSync(path.join(WF, 'install-check.yml'), 'utf8');
assert.ok(/^ {2}schedule:/m.test(ic) && ic.includes(`map(select(startswith("macos") | not))`), 'install-check.yml: no macOS on pull requests, weekly on every OS');
const watch = fs.readFileSync(path.join(WF, 'nightly-watch.yml'), 'utf8');
assert.ok(!/pull_request/.test(watch) && !/actions\/checkout/.test(watch) && watch.includes(`github.event.workflow_run.event == 'schedule'`), 'nightly-watch.yml: only scheduled runs, never PR code');
const watched = ((/workflows: \[(.*)\]/.exec(watch) || [])[1] || '').split(',').map((x) => x.trim());
const wfNames = new Set(fs.readdirSync(WF).filter((f) => f.endsWith('.yml')).map((f) => (/^name: (.*)$/m.exec(fs.readFileSync(path.join(WF, f), 'utf8')) || [])[1]));
for (const w of ['CI', 'UI on three OSes', 'Installed app', 'Packaged check', 'Install check', 'E2E real accounts', 'Electron cache warmer']) assert.ok(watched.includes(w) && wfNames.has(w), `nightly-watch.yml watches "${w}" (a real workflow name)`);
// FR-111 (owner decision 2026-10-22; Retro replaced by the dark fixture, spec 102 T226): theme layout checks run Clean Office and the dark fixture on pull requests, every theme elsewhere
assert.ok(office.includes(`CHECK_ALL_THEMES: \${{ (github.event_name == 'pull_request' || github.event_name == 'merge_group') && '0' || '1' }}`) && wf.includes(`CHECK_ALL_THEMES: \${{ github.event_name == 'pull_request' && '0' || '1' }}`), 'every theme on main, nightly and by hand');
const geo = fs.readFileSync(path.join(ROOT, 'scripts', 'check-theme-geometry.js'), 'utf8');
assert.ok(/process\.env\.CHECK_ALL_THEMES === '1' \? ALL_THEMES : 'dark'/.test(geo) && /const ALL_THEMES = 'dark,user,pink-studio'/.test(geo), 'check-theme-geometry: the dark fixture by default, all with CHECK_ALL_THEMES=1 (spec 102 T226)');
// spec 035 FR-414: like with like: a theme with words against Clean Office given the same words (nothing else), the page drawn again in the forced font before measuring
assert.ok(/extends: 'clean-office', ui: 'clean', scene: 'office', tokens: \{\}, words: p\.words \}/.test(geo) && /const refOf = \(theme\) => \(packs\[`ref:\$\{theme\}`\] \? `ref:\$\{theme\}` : 'clean-office'\);/.test(geo)
  && /ref\[`\$\{refOf\(theme\)\} \$\{sim\}-\$\{w\}`\]/.test(geo) && /u\.paint\(\); u\.settleNow\(\);/.test(geo), 'check-theme-geometry: a worded theme is compared with Clean Office given its words, drawn again in the forced font (spec 035 FR-414)');
// review of #2091: the pins cover the calls themselves, not only the helper (PR runs check only the dark fixture, so a lost relayout went red only on main).
// Line ends are \r?\n as in the pins above: a Windows checkout has CRLF; each pin is also run on an LF and a CRLF copy of the same source.
const GEO_PINS: Array<[RegExp, string]> = [
  [/for \(const \[k, p\] of Object\.entries\(packs\)\) \{\r?\n    if \(p\.words && Object\.keys\(p\.words\)\.length\) packs\[`ref:\$\{k\}`\] = /, 'every theme with words gets its words reference (spec 035 FR-414 (a))'],
  [/if \(!u \|\| typeof u\.paint !== 'function' \|\| typeof u\.settleNow !== 'function'\) throw new Error\(/, 'the relayout throws when the simulator paint hook is missing (spec 035 FR-414 (b))'],
  [/the simulator never became steady[^\r\n]*\r?\n    await needHooks\(/, 'every page is checked for the paint hook before it is measured, with a clear message (spec 035 FR-414 (b))'],
  [/throw new Error\(`world \$\{world\}: not shown`\);\r?\n      await needHooks\(/, 'every world page is checked for the paint hook before it is measured (spec 035 FR-414 (b))'],
  [/typeof window\.__durbarSimUi\.paint==='function'/, 'the driver hook check reads the paint hook (spec 035 FR-414 (b))'],
  [/document\.head\.appendChild\(st\);\r?\n  \}\r?\n  redraw\(\);[^\r\n]*\r?\n  const out = \{\};/, 'measure lays the page out again in the neutral font before it measures (spec 035 FR-414 (b))'],
  [/await ctx\.js\(`\(\$\{measure\.toString\(\)\}\)\(null, true\)`\);\r?\n    const more = /, 'the +N more chip is looked for in the neutral font (spec 035 FR-414 (b))'],
  /* issue 1979: the refit and the stale-fit step that proves it (a late display font once left the cost hidden on the theme page only) */
  [/u\.paint\(\); u\.settleNow\(\);\r?\n    if \(window\.DurbarFit\) window\.DurbarFit\(\);/, 'the relayout in the neutral font refits every room header (issue 1979)'],
  [/t = await snap\(theme, sim, w, h, true\)/, 'the theme page is fitted in a hostile font before it is measured (issue 1979)'],
  [/if \(stale\) await staleFit\([^\r\n]*\);\r?\n    let base = /, 'the stale fit comes right before the first measure (issue 1979)'],
];
for (const [ends, src] of [['as checked out', geo], ['LF', geo.replace(/\r\n/g, '\n')], ['CRLF', geo.replace(/\r?\n/g, '\r\n')]] as const) {
  for (const [re, what] of GEO_PINS) assert.ok(re.test(src), `check-theme-geometry: ${what} [${ends} line ends]`);
}
// issue 1979, mutants: a driver that no longer refits (or no longer goes stale first) must be refused by the pins, with their assert text; a mutation that changes nothing stops the test
for (const [name, from, to, pin] of [
  ['no refit in measure', /\r?\n    if \(window\.DurbarFit\) window\.DurbarFit\(\);/, '', 'refits every room header'],
  ['no stale fit', /snap\(theme, sim, w, h, true\)/, 'snap(theme, sim, w, h)', 'hostile font'],
] as const) {
  const mutated = geo.replace(from, to);
  assert.notStrictEqual(mutated, geo, `mutation did not apply: ${name}`);
  const refused = GEO_PINS.filter(([re]) => !re.test(mutated)).map(([, what]) => what);
  assert.ok(refused.some((w) => w.includes(pin)), `check-theme-geometry mutant "${name}" was not refused: ${pin}`);
}
// review of FR-414: every "spec 035 FR-n (delta d)" pointer in the check names an FR that delta d of spec 035 really holds
{
  const s035 = fs.readFileSync(path.join(ROOT, 'specs', '035-theme-foundation', 'spec.md'), 'utf8');
  const cites = [...geo.matchAll(/spec 035 (FR-\d+),? \(?delta (\d{4}-\d{2}-\d{2})/g)];
  assert.ok(cites.length >= 3, 'check-theme-geometry: the FR-414 comments cite spec 035 with the FR and its delta');
  for (const [, fr, day] of cites) {
    const at = s035.indexOf(`## Changes ${day}`);
    const next = at < 0 ? -1 : s035.indexOf('\n## ', at + 1);
    assert.ok(at >= 0 && s035.slice(at, next < 0 ? undefined : next).includes(`**${fr}**`), `check-theme-geometry: spec 035 delta ${day} defines ${fr}`);
  }
}
assert.ok(/const THEMES = \[\['clean', \{ theme: 'clean' \}\], \['dark', CHECK_DARK_QUERY\]\];/.test(fs.readFileSync(path.join(ROOT, 'scripts', 'shots-052-addleft.js'), 'utf8')), 'shots-052-addleft: Clean Office and the dark fixture theme (spec 102 T226)');
// review of PR #1276 (A): the dark jobs say so (CHECK_EXPECT_DARK=1), so the driver demands the dark fixture whatever its file is called; both job definitions are pinned here
const par = fs.readFileSync(path.join(ROOT, 'scripts', 'check-parallel.js'), 'utf8');
assert.ok(par.includes(`const DARK_THEME = 'scripts/fixtures/themes/check-dark.json';`), 'check-parallel: DARK_THEME is the dark fixture');
assert.ok(par.includes(`env: { OFFICE_USER_THEME: DARK_THEME, CHECK_EXPECT_DARK: '1' } }`) && par.includes(`env: { OFFICE_USER_THEME: DARK_THEME, CHECK_EXPECT_DARK: '1', OFFICE_CHARACTERS: 'cheeky' } }`), 'check-parallel: both dark jobs set CHECK_EXPECT_DARK=1');
assert.ok(ci.includes('else export OFFICE_USER_THEME=scripts/fixtures/themes/check-dark.json CHECK_EXPECT_DARK=1; fi'), 'ci.yml theme-shard: the dark entry loads the dark fixture and sets CHECK_EXPECT_DARK=1');
const ovl = fs.readFileSync(path.join(ROOT, 'scripts', 'check-office-overlap.js'), 'utf8');
assert.ok(ovl.includes(`process.env.CHECK_EXPECT_DARK === '1'`) && /if \(expectDark \|\| /.test(ovl) && ovl.includes('CHECK_EXPECT_DARK=1 needs OFFICE_USER_THEME'), 'check-office-overlap: CHECK_EXPECT_DARK=1 requires the dark fixture check, and a user theme');
// FR-110: every job of every workflow has a time limit
for (const f of fs.readdirSync(WF).filter((x) => x.endsWith('.yml'))) for (const [id, body] of Object.entries(jobsOf(fs.readFileSync(path.join(WF, f), 'utf8')))) assert.ok(/^ {4}timeout-minutes: /m.test(body), `${f} ${id} has timeout-minutes`);
// ---- scripts/driver-helpers.js (spec 008 FR-097): the shared plumbing behaves as the drivers' own copies did ----
// eslint-disable-next-line @typescript-eslint/no-require-imports
const dh = require(path.join(ROOT, 'scripts', 'driver-helpers.js'));
// review of PR #1276 (B): the dark fixture's page must be an opaque dark fill; transparent and unparsable values are not dark
for (const [bg, ok] of [['rgb(20, 18, 43)', true], ['rgba(20, 18, 43, 1)', true], ['rgba(20, 18, 43, 0.95)', true], ['rgba(0, 0, 0, 0)', false], ['rgba(20, 18, 43, 0.5)', false], ['', false], ['transparent', false], ['color(srgb 0.1 0.1 0.1)', false], ['rgb(244, 241, 232)', false]]) assert.strictEqual(dh.darkProblem({ id: 'check-dark', bg }) === '', ok, `darkProblem ${JSON.stringify(bg)} is ${ok ? 'dark' : 'a problem'}`);
assert.ok(dh.darkProblem({ id: 'check-user', bg: 'rgb(20, 18, 43)' }).includes('not the fixture'), 'darkProblem: another theme id is a problem');
(async () => {
  const events: any[] = [], sizes: any[] = [], loads: any[] = [], codes: string[] = [], waited: string[] = [], shots: string[] = [], sleeps: number[] = [];
  const ctx = {
    win: { webContents: { sendInputEvent: (e: any) => events.push(e), focus: () => events.push('focus') }, setContentSize: (w: number, h: number) => sizes.push([w, h]), loadFile: async (p: string, o: any) => { loads.push([p, o]); } },
    js: async (c: string) => { codes.push(c); return c.includes('NOPE') ? Promise.reject(new Error('boom')) : true; },
    waitFor: async (e: string) => { waited.push(e); return true; }, sleep: async (ms: number) => { sleeps.push(ms); }, shot: async (f: string) => { shots.push(f); },
  };
  const H = dh.helpers(ctx);
  // Return sends the char event that activates a button; other keys do not; 'always' and 'never' override it
  await H.key('Return'); assert.deepStrictEqual(events.map((e) => e.type), ['keyDown', 'char', 'keyUp'], 'Return: down, char, up'); assert.strictEqual(events[1].keyCode, '\r');
  events.length = 0; await H.key('Tab', ['shift']); assert.deepStrictEqual(events.map((e) => e.type), ['keyDown', 'keyUp'], 'Tab has no char event'); assert.deepStrictEqual(events[0].modifiers, ['shift']);
  events.length = 0; await H.key('K', ['control'], { char: 'always' }); assert.deepStrictEqual(events.map((e) => e.type), ['keyDown', 'char', 'keyUp']);
  events.length = 0; await H.key('Return', [], { char: 'never' }); assert.deepStrictEqual(events.map((e) => e.type), ['keyDown', 'keyUp']);
  // load: sim=15 and simfreeze=1 unless a driver says otherwise (undefined removes one); waits for the desks; settles; focuses on request
  await H.load({ w: 1280, h: 800, query: { simkinds: 'mixed' }, focus: true });
  assert.deepStrictEqual(sizes[0], [1280, 800]); assert.deepStrictEqual(loads[0][1].query, { sim: '15', simfreeze: '1', simkinds: 'mixed' });
  assert.ok(waited[0].includes('>=15'), 'default ready: 15 desks'); assert.ok(events.includes('focus'));
  await H.load({ query: { simfreeze: undefined, sim: '12' }, ready: 'fit', settle: false });
  assert.deepStrictEqual(loads[1][1].query, { sim: '12' }); assert.ok(waited[1].includes('dataset.fit')); assert.strictEqual(sizes.length, 1, 'no size given: the window keeps its size');
  events.length = 0; await H.key('Enter'); assert.deepStrictEqual(events.map((e) => e.type), ['keyDown', 'char', 'keyUp'], 'Enter: down, char, up'); events.length = 0;
  // load settles by default (the page stopped changing: two equal readings 200 ms apart) and not when asked not to
  codes.length = 0; sleeps.length = 0; await H.load({ w: 800, h: 600 });
  assert.ok(codes.some((c) => c.includes("querySelectorAll('*').length")), 'load waits for the page to settle'); assert.ok(sleeps.includes(200), 'the settling wait sleeps between readings');
  codes.length = 0; sleeps.length = 0; await H.load({ w: 800, h: 600, settle: false });
  assert.ok(!codes.some((c) => c.includes("querySelectorAll('*').length")) && !sleeps.includes(200), 'settle: false skips the settling wait');
  // shot prepares the page by its prep: toasts are removed, calm hides them, mouse moves the pointer
  codes.length = 0; await H.shot('/tmp/t.png', { prep: 'toasts', delay: 0 }); assert.ok(codes.some((c) => c.includes('#toasts .toast') && c.includes('remove()')), "prep 'toasts' removes the toasts");
  codes.length = 0; events.length = 0; await H.shot('/tmp/t.png', { prep: 'none', delay: 0 }); assert.deepStrictEqual(codes.map((c) => c.includes('.walker.walking')), [true], "prep 'none' does nothing to the page but wait for walking figures (spec 001 FR-085)");
  codes.length = 0; await H.shot('/tmp/t.png', { prep: 'none', delay: 0, walking: true }); assert.strictEqual(codes.length, 0, 'walking: true skips the walk wait');
  codes.length = 0; await H.calm(); assert.ok(codes[0].includes('shotCalm') && codes.slice(1).some((c) => c.includes('.walker.walking')), 'calm hides the toasts, then waits until no figure walks');
  events.length = 0; await H.shot('/tmp/t.png', { prep: 'mouse', delay: 0 }); assert.strictEqual(events[0].type, 'mouseMove', "prep 'mouse' moves the pointer");
  codes.length = 0; sleeps.length = 0; await H.shot('/tmp/t.png', { settle: true, delay: 0 }); assert.ok(codes.some((c) => c.includes("querySelectorAll('*').length")), 'shot settles when asked');
  // spec 052 (#1658): needFocus asks for the focus through the helper's focus step and fails with the label when the page never has it; focus that arrives late passes
  {
    let reads = 0; const evs: string[] = [];
    const fctx = { ...ctx, win: { ...ctx.win, show: () => evs.push('show'), focus: () => evs.push('win.focus'), webContents: { focus: () => evs.push('wc.focus') } }, js: async (c: string) => { if (c.includes('document.hasFocus()')) { reads++; return reads > 3; } return true; } };
    await dh.helpers(fctx).needFocus('t 1440x900', { ms: 3000 });
    assert.ok(reads >= 4 && evs.includes('show') && evs.includes('win.focus') && evs.includes('wc.focus'), `needFocus: focus that comes after 3 reads passes, through the focus step (${reads} reads, ${evs.join(',')})`);
    const never = { ...fctx, js: async (c: string) => !c.includes('document.hasFocus()') };
    await assert.rejects(() => dh.helpers(never).needFocus('t 1440x900', { ms: 300 }), /t 1440x900: the window does not have focus \(document\.hasFocus\(\) is false\): bring the app to the front; the machine may have no key window/, 'needFocus: a page without focus fails with the label');
    // spec 008 (issue #1239): `host: true` also asks the HOST window's focus: a page that reports focus in a window that is not the key window fails with the label (macOS: another app in front); a host focus that comes after 3 reads passes through the focus step; without `host` nothing changes
    {
      const evs2: string[] = []; let hostReads = 0;
      const base = { ...ctx, js: async (c: string) => !c.includes('!!(false)') };
      const notKey = { ...base, win: { ...ctx.win, show: () => evs2.push('show'), focus: () => evs2.push('win.focus'), isFocused: () => false, webContents: { focus: () => evs2.push('wc.focus'), isFocused: () => false } } };
      await assert.rejects(() => dh.helpers(notKey).needFocus('t host', { ms: 300, host: true }), /t host: the window is not the key window \(win\.isFocused\(\) is false while document\.hasFocus\(\) is true\)/, 'needFocus host: a page with focus in a window that is not the key window fails with the label');
      assert.ok(evs2.includes('show') && evs2.includes('win.focus') && evs2.includes('wc.focus'), 'needFocus host: the key window is asked for first (show, focus, webContents.focus)');
      await dh.helpers(notKey).needFocus('t nohost', { ms: 300 }); // without host: the old behaviour, a page that has the focus passes
      const late = { ...base, win: { ...ctx.win, show: () => {}, focus: () => {}, isFocused: () => ++hostReads > 3, webContents: { focus: () => {}, isFocused: () => hostReads > 3 } } };
      await dh.helpers(late).needFocus('t late', { ms: 3000, host: true });
      assert.ok(hostReads >= 4, `needFocus host: a host focus that comes after 3 reads passes (${hostReads} reads)`);
    }
    const mut = { ...fctx, js: async (c: string) => !c.includes('!!(false)') };
    await assert.rejects(() => dh.helpers(mut).needFocus('t', { ms: 300, expr: 'false' }), /does not have focus/, 'needFocus: a false reading (the mutant) fails with the label');
  }
  // values spliced into page code are escaped, whatever they hold
  const evil = `x');alert(1);//</script>\u2028`;
  codes.length = 0; await H.click(evil); await H.clickText(evil, evil); await H.exists(evil); await H.text(evil); await H.idOf(evil);
  for (const c of codes) { assert.ok(!c.includes(evil), 'the raw value is never in the page code'); assert.ok(!/[\u2028\u2029]|<\/script>/.test(c), 'no raw line separator or closing tag'); }
  // a page error names the code and is thrown again
  await assert.rejects(() => H.js('NOPE'), /boom/);
  // shot: prepares, waits, then takes the picture
  codes.length = 0; shots.length = 0; await H.shot('/tmp/x.png', { prep: 'calm', blur: true, settle: false, delay: 7 }); assert.deepStrictEqual(shots, ['/tmp/x.png']); assert.ok(codes[0].includes("shotCalm") && codes[0].includes('blur()')); assert.ok(sleeps.includes(7));
  // focus emulation is never turned on by H.key, only by focusPage({ emulate }), and releaseFocus turns it off again (a blur check after it tests something)
  const cmds: any[] = []; let attached = false;
  const dbgCtx = { ...ctx, win: { ...ctx.win, show: () => undefined, focus: () => undefined, blur: () => undefined, webContents: { ...ctx.win.webContents, debugger: { isAttached: () => attached, attach: () => { attached = true; }, detach: () => { attached = false; }, sendCommand: async (m: string, p: any) => { cmds.push([m, p && p.enabled]); } } } }, js: async (c: string) => { codes.push(c); return !c.includes('hasFocus'); } };
  const D = dh.helpers(dbgCtx);
  await D.key('Tab'); assert.deepStrictEqual(cmds, [], 'H.key never turns focus emulation on');
  assert.strictEqual(await D.focusPage({ ms: 50 }), false, 'without emulate, a page that never gets the focus is reported');
  assert.deepStrictEqual(cmds, [], 'and nothing is emulated');
  dbgCtx.js = async (c: string) => (c.includes('!document.hasFocus') ? cmds.length > 0 && cmds[cmds.length - 1][1] === false : !c.includes('hasFocus') || (cmds.length > 0 && cmds[cmds.length - 1][1] === true));
  assert.strictEqual(await D.focusPage({ ms: 50, emulate: true }), true, 'emulate: true falls back to the emulation'); assert.deepStrictEqual(cmds[0], ['Emulation.setFocusEmulationEnabled', true]);
  await D.releaseFocus(); cmds.length = 0; let real = 0; dbgCtx.js = async (c: string) => (c.includes('hasFocus') ? (cmds.length > 0 || real++ > 0) : true);
  assert.strictEqual(await D.focusPage({ ms: 50, emulate: 'first' }), true, "emulate: 'first' emulates before any real attempt"); assert.deepStrictEqual(cmds[0], ['Emulation.setFocusEmulationEnabled', true]); assert.strictEqual(real, 0, 'with no real-focus look first');
  await D.releaseFocus(); assert.deepStrictEqual(cmds[cmds.length - 1], ['Emulation.setFocusEmulationEnabled', false], 'releaseFocus turns it off'); assert.strictEqual(attached, false, 'and detaches the debugger');
  // spec 008 FR-215: pointerOff re-sends the move until the hover clears, and fails (labelled) when it never does; stay only lists
  const po = (clearsAfter: number) => {
    const moves: any[] = []; const pctx: any = { ...ctx, win: { ...ctx.win, webContents: { ...ctx.win.webContents, sendInputEvent: (e: any) => moves.push(e) } }, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 5))) };
    const hovered = () => moves.length < clearsAfter;
    // the page: the install call (addEventListener) answers true, the list (.map) the hovered controls, a sample "no :hover and the page saw a move at 0,0"
    pctx.js = async (c: string) => (c.includes('addEventListener') ? true : c.includes('.map(') ? (hovered() ? ['button.x "Go"'] : []) : (!hovered() && moves.length > 0));
    return { moves, P: dh.helpers(pctx) };
  };
  { const { moves, P } = po(4); assert.deepStrictEqual(await P.pointerOff('#panel', 'button', { ms: 2000, retry: 20 }).catch((e: Error) => assert.fail('pointerOff: a hover that clears after 3 moves passes: ' + e.message)), [], 'pointerOff: a hover that clears after 3 moves passes'); assert.ok(moves.length >= 4 && moves.every((e) => e.type === 'mouseMove' && e.x === 0 && e.y === 0), 'pointerOff: the move is re-sent to 0,0 until the hover clears'); }
  { const { moves, P } = po(1e9); await assert.rejects(() => P.pointerOff('#panel', 'button', { ms: 150, retry: 20 }), /pointerOff: the pointer did not leave #panel after 150 ms and \d+ move\(s\): \["button\.x \\"Go\\""\]/, 'pointerOff: a hover that never clears fails with its label'); assert.ok(moves.length > 1, 'the failing wait kept re-sending the move'); }
  // spec 008 FR-216: the real cursor hovers the control again after the first empty sample; a second sample finds it and the move is re-sent
  // the page code of the helper (the listener and the sample) runs for real in a vm with a stub page: a :hover that is empty at the first querySelector call and set at the next one (the real cursor), until a move arrives
  const rehover = (o: { unseen?: boolean } = {}) => {
    const moves: any[] = []; const listeners: any[] = []; let hot = false, calls = 0, dropped = false;
    const sandbox: any = { window: {}, addEventListener: (_t: string, f: any) => listeners.push(f), requestAnimationFrame: (f: () => void) => setTimeout(f, 1), setTimeout, clearTimeout, document: { querySelector: () => { const r = hot ? {} : null; if (++calls === 1) hot = true; return r; } } };
    const sendInputEvent = (e: any) => { moves.push(e); hot = false; if (!o.unseen && !dropped) for (const f of listeners) f({ clientX: e.x, clientY: e.y }); };
    const pctx: any = { ...ctx, win: { ...ctx.win, webContents: { ...ctx.win.webContents, sendInputEvent } }, sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, Math.min(ms, 5))) };
    pctx.js = async (c: string) => (c.includes('.map(') ? (hot ? ['button.x "Go"'] : []) : require('vm').runInNewContext(c, sandbox));
    return { moves, listeners, drop: () => { dropped = true; calls = 99; hot = false; }, P: dh.helpers(pctx) };
  };
  { const { moves, P } = rehover(); assert.deepStrictEqual(await P.pointerOff('#panel', 'button', { ms: 3000, retry: 1e9 }).catch((e: Error) => assert.fail('pointerOff: a re-hover after the first empty sample is re-sent and passes: ' + e.message)), [], 'pointerOff: a re-hover after the first empty sample is waited out (re-sent at once, retry is huge)'); assert.ok(moves.length >= 2, 'pointerOff: a re-hover after the first empty sample re-sends the move (two samples)'); }
  { const { moves, P } = rehover({ unseen: true }); await assert.rejects(() => P.pointerOff('#panel', 'button', { ms: 250, retry: 20 }), /pointerOff: the page never saw the move to 0,0/, 'pointerOff: no :hover but no move seen at 0,0 fails with its label'); assert.ok(moves.length > 3, 'pointerOff: a move the page never saw at 0,0 is re-sent, not counted as clear'); }
  // two calls on one page: one listener, and the second call does not trust what the first recorded
  { const r = rehover(); await r.P.pointerOff('#panel', 'button', { ms: 3000, retry: 1e9 }); assert.strictEqual(r.listeners.length, 1, 'pointerOff: one listener per page'); r.drop(); await assert.rejects(() => r.P.pointerOff('#panel', 'button', { ms: 250, retry: 20 }), /pointerOff: the page never saw the move to 0,0/, 'pointerOff: a second call does not trust the first call\'s record'); assert.strictEqual(r.listeners.length, 1, 'pointerOff: still one listener after two calls'); }
  { const { moves, P } = po(1e9); assert.deepStrictEqual(await P.pointerOff('#panel', 'button', { stay: true }), ['button.x "Go"'], 'pointerOff stay: lists what is hovered'); assert.strictEqual(moves.length, 0, 'pointerOff stay: never moves the pointer'); }
  console.log('driver-helpers: key, load, escaping and shot behave');
})().catch((e) => { console.error(e); process.exit(1); });

// ---- no driver keeps its own copy of what the shared module does, and no string is spliced raw into page code ----
// Not page drivers: they never touch a window (or drive a real session / the packaged app).
const SKIP = new Set(['driver-helpers.js', 'ui-suite.js', 'check-names.js', 'check-fuses.js', 'check-fuses-launch.js', 'check-parallel.js', 'check-world-distinct.js', 'e2e-driver.js', 'installed-app-check.js', 'installed-app-ci.js']);
/** The template literals of one line (top level only): their text and their `${...}` expressions (a nested template is part of its expression). */
function templates(line: string): { text: string; exprs: string[] }[] {
  const out: { text: string; exprs: string[] }[] = [];
  for (let i = 0; i < line.length; i++) {
    if (line[i] !== '`') continue;
    const t = { text: '', exprs: [] as string[] };
    for (i++; i < line.length && line[i] !== '`'; i++) {
      if (line[i] === '\\') { t.text += line[i] + (line[i + 1] || ''); i++; continue; }
      if (line[i] === '$' && line[i + 1] === '{') {
        let depth = 0, k = i + 1, inTpl = 0;
        for (; k < line.length; k++) {
          if (line[k] === '`') inTpl ^= 1;
          else if (!inTpl && line[k] === '{') depth++;
          else if (!inTpl && line[k] === '}' && --depth === 0) break;
        }
        t.exprs.push(line.slice(i + 2, k)); i = k; continue;
      }
      t.text += line[i];
    }
    out.push(t);
  }
  return out;
}
/* Allowed raw splices into page code: jsLiteral (or its alias q), and these typed numbers, booleans and ready-made code strings. */
// box(n) (check-question-options) and the scrollHeight choice (check-question-visible) are ready-made page expressions, not values.
const RAW_OK = /^(w|h|n|i|width|n - 1|before|sim|expanded|expectPlaces|SECONDS|SPEED|open|!open|iconClick|left|box\(\d\)|where === 'top' \? 0 : 'c\.scrollHeight'|tags|[\w.]+\.toString\(\))$/;
const PAGE = /\b(document|window)\.|localStorage|getComputedStyle|querySelector/;
const drivers = fs.readdirSync(path.join(ROOT, 'scripts')).filter((x) => /^(shots|check)-.*\.js$/.test(x) && !SKIP.has(x));
assert.ok(drivers.length >= 45, `${drivers.length} page drivers are checked`);
export function checkDriverSource(f: string, t: string): string[] {
  const bad: string[] = [];
  if (/\.load(File|URL)\(/.test(t)) bad.push(`${f}: loads the page through helpers(ctx).load, not its own loadFile/loadURL`);
  if (/#toasts[^'"`\n]*\{\s*display\s*:\s*none/.test(t)) bad.push(`${f}: hides the toasts through helpers(ctx).calm`);
  if (/(function\s+jsLiteral\s*\(|(const|let|var)\s+jsLiteral\s*=)/.test(t)) bad.push(`${f}: jsLiteral comes from driver-helpers`);
  if (/\{[^}]*\bjsLiteral\b[^}]*\}\s*=\s*require\(\s*['"`]\.\/check-office-overlap(\.js)?['"`]\s*\)/.test(t)) bad.push(`${f}: takes jsLiteral from driver-helpers`);
  t.split('\n').forEach((line, n) => {
    for (const t of templates(line)) {
      if (!PAGE.test(t.text + t.exprs.join(' '))) continue; // a message, a path, a name: not page code
      for (const e of t.exprs) if (!/^(jsLiteral|q)\(/.test(e) && !RAW_OK.test(e)) bad.push(`${f}:${n + 1}: raw \${${e}} in page code: use jsLiteral(...)`);
    }
  });
  return bad;
}
const allBad = drivers.flatMap((f) => checkDriverSource(f, fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8')));
assert.deepStrictEqual(allBad, [], '\n' + allBad.join('\n'));
// CodeQL js/bad-code-sanitization (alert 108): check-office-ops builds page code over several lines, which the per-line scan above does not see; a value spliced there goes through jsLiteral, never a bare JSON.stringify
export const bareStringify = (t: string): boolean => /\$\{\s*JSON\.stringify\(/.test(t);
assert.ok(!bareStringify(fs.readFileSync(path.join(ROOT, 'scripts', 'check-office-ops.js'), 'utf8')), 'check-office-ops.js splices values into page code with jsLiteral, not ${JSON.stringify(...)}');
assert.ok(bareStringify('js(`new Set(${JSON.stringify(X)})`)') && !bareStringify('js(`new Set(${jsLiteral(X)})`)'), 'the check-office-ops splice guard catches the old form');
// ---- spec 008 FR-268: H.key only queues the key (sendInputEvent), so a call nobody awaits can land after the next step ----
/**
 * Calls of `H.key` and of any name that is it (`const k = H.key`, `const { key } = H`, `const { key: k } = H`), a wrapper around it (an arrow or function whose body calls it, one line or many, declaration or expression) or a
 * copy of one of those, that are left as a statement: not awaited, returned, passed on, assigned or followed by `.then`/`.catch`. Parsed with the TypeScript compiler (already a devDependency, as in test-autopilot), so strings,
 * comments, line breaks, `case`, ternary and comma forms need no special handling.
 */
export function checkKeyAwait(f: string, t: string): string[] {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const ts = require('typescript') as typeof import('typescript');
  const sf = ts.createSourceFile(f, t, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  // a parse error could hide a bare call in the broken region: fail loudly (parseDiagnostics is not in the public typings)
  const parseErrors = (sf as unknown as { parseDiagnostics: import('typescript').Diagnostic[] }).parseDiagnostics;
  if (parseErrors.length > 0) return [`${f}: does not parse, so the key check cannot read it: ${ts.flattenDiagnosticMessageText(parseErrors[0].messageText, ' ')} (line ${sf.getLineAndCharacterOfPosition(parseErrors[0].start ?? 0).line + 1})`];
  const names = new Set<string>();
  const strip = (e: import('typescript').Expression): import('typescript').Expression => (ts.isParenthesizedExpression(e) || ts.isAsExpression(e) ? strip(e.expression) : e);
  const isH = (e: import('typescript').Expression): boolean => { const x = strip(e); return (ts.isIdentifier(x) && /^(H|HP)$/.test(x.text)) || (ts.isCallExpression(x) && ts.isIdentifier(x.expression) && x.expression.text === 'helpers'); };
  const isKeyFn = (e: import('typescript').Expression): boolean => {
    const x = strip(e);
    if (ts.isPropertyAccessExpression(x)) return x.name.text === 'key' && isH(x.expression);
    if (ts.isIdentifier(x)) return names.has(x.text);
    if (ts.isCallExpression(x) && ts.isPropertyAccessExpression(x.expression) && x.expression.name.text === 'bind') return isKeyFn(x.expression.expression);
    return false;
  };
  const callsKey = (n: import('typescript').Node): boolean => { let hit = false; const walk = (c: import('typescript').Node): void => { if (hit) return; if (ts.isCallExpression(c) && isKeyFn(c.expression)) { hit = true; return; } ts.forEachChild(c, walk); }; walk(n); return hit; };
  for (let changed = true; changed;) {
    changed = false;
    const add = (n: string): void => { if (!names.has(n)) { names.add(n); changed = true; } };
    const visit = (n: import('typescript').Node): void => {
      if (ts.isFunctionDeclaration(n) && n.name && n.body && callsKey(n.body)) add(n.name.text);
      if (ts.isVariableDeclaration(n) && n.initializer) {
        if (ts.isIdentifier(n.name)) {
          const i = strip(n.initializer);
          if (isKeyFn(i) || ((ts.isArrowFunction(i) || ts.isFunctionExpression(i)) && callsKey(i.body))) add(n.name.text);
        } else if (ts.isObjectBindingPattern(n.name) && isH(n.initializer)) {
          for (const el of n.name.elements) if (ts.isIdentifier(el.name) && (el.propertyName ? ts.isIdentifier(el.propertyName) && el.propertyName.text === 'key' : el.name.text === 'key')) add(el.name.text);
        }
      }
      ts.forEachChild(n, visit);
    };
    visit(sf);
  }
  const bad: string[] = [];
  const discarded = (c: import('typescript').Node): boolean => {
    for (let n: import('typescript').Node = c; ; n = n.parent) {
      const p = n.parent;
      if (ts.isExpressionStatement(p) || ts.isVoidExpression(p)) return true;
      if (ts.isParenthesizedExpression(p)) continue;
      if (ts.isConditionalExpression(p) && p.condition !== n) continue; // `a ? key(1) : key(2)` as a statement
      if (ts.isBinaryExpression(p) && (p.operatorToken.kind === ts.SyntaxKind.CommaToken ? true : [ts.SyntaxKind.AmpersandAmpersandToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(p.operatorToken.kind) && p.right === n)) continue;
      return false; // awaited, returned, an argument, `=>` body, assigned, `.then(...)`
    }
  };
  const visit = (n: import('typescript').Node): void => {
    if (ts.isCallExpression(n) && isKeyFn(n.expression) && discarded(n)) {
      const nm = ts.isIdentifier(strip(n.expression)) ? (strip(n.expression) as import('typescript').Identifier).text : 'H.key';
      bad.push(`${f}:${sf.getLineAndCharacterOfPosition(n.getStart(sf)).line + 1}: ${nm}(...) is not awaited: its key can land after the next step (await it, then wait for its effect)`);
    }
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return bad;
}
const keyFiles = fs.readdirSync(path.join(ROOT, 'scripts')).filter((x) => /\.js$/.test(x) && x !== 'driver-helpers.js');
const keyBad = keyFiles.flatMap((f) => checkKeyAwait(f, fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8')));
assert.deepStrictEqual(keyBad, [], '\n' + keyBad.join('\n'));
const keyDef = "const key = (k) => H.key(k, [], { char: 'always' });\n";
assert.deepStrictEqual(checkKeyAwait('x.js', keyDef + "await key('A'); await H.key('B'); return key('C'); H.key('D').then(() => 1);\nawait x(() => H.key('E'));\nawait Promise.all([key('F')]);\n// H.key('G');\n"), [], 'the key check passes awaited, returned, passed-on and .then forms');
// each form the check closes: a sample that must be flagged (the lines of one file) and the assert text it dies at
for (const [what, src] of [
  ['a bare H.key call', "H.key('Escape');"],
  ['a bare H.key call after a statement', "await js('x'); H.key('Escape', [], { pause: 0 });"],
  ['a bare wrapper call', keyDef + "await js('x'); key('Down');"],
  ['a bare wrapper call after an if', keyDef + "if (a) key('Down');"],
  ['a key destructured from H', "const H = helpers(ctx);\nconst { js, key } = H;\nkey('Down');"],
  ['a key renamed in a destructure', "const { key: press } = H;\npress('Down');"],
  ['a key destructured from helpers(ctx)', "const { key } = helpers(ctx);\nkey('Down');"],
  ['a function-declaration wrapper', "function key(k) { return H.key(k); }\nkey('Down');"],
  ['a multi-line wrapper', "const nkey = async (c, o = {}) => {\n  const x = 1;\n  await H.key(c, [], o);\n};\nnkey('Return');"],
  ['an alias of H.key', "const k = H.key;\nk('A');"],
  ['an alias of a wrapper', keyDef + "const k2 = key;\nk2('A');"],
  ['a bound H.key', "const k = H.key.bind(H);\nk('A');"],
  ['a bare call after a // inside a string', "const u = 'http://x'; H.key('A');"],
  ['a bare call in a case clause', "switch (n) { case 1: H.key('A'); break; }"],
  ['a bare call in a ternary', "ok ? H.key('A') : H.key('B');"],
  ['a bare call after a comma', "x = 1, H.key('A');"],
  ['a bare call after &&', "ok && H.key('A');"],
  ['a bare call in parentheses', "(H.key('A'));"],
  ['a void call', "void H.key('A');"],
  ['a bare call on its own line after a line that ends in a call', "await js('x')\nH.key('A')"],
  ['a bare call inside a multi-line argument list', "await js('x',\n  1);\nH.key(\n  'A',\n  [],\n);"],
] as [string, string][]) assert.ok(checkKeyAwait('x.js', src + '\n').length > 0, `the key check catches ${what}`);
assert.deepStrictEqual(checkKeyAwait('x.js', "const { js, key } = H;\nawait key('A'); const p = key('B'); await p;\nconst k = H.key;\nawait k('C');\nfunction kk(k) { return H.key(k); }\nawait kk('D');\nconst s = 'H.key(x); // key(y)';\nconst { key: other } = notH;\nother('E');\nconst key2 = 5; key2();\nok ? await H.key('F') : await H.key('G');\n"), [], 'the key check passes awaited forms, strings, a key from another object and the lookalike names');
// a file that does not parse is an error, never a pass
for (const [what, src] of [['an unclosed paren', "await H.key('A'\n"], ['an unterminated template', "const a = `x;\nawait H.key('A');\n"]] as [string, string][]) {
  const r = checkKeyAwait('x.js', src);
  assert.ok(r.length === 1 && /x\.js: does not parse/.test(r[0]), `the key check fails loudly on ${what}`);
}
// a mutant per closed form: the await dropped in a copy of a real driver dies at that form's own assert
const plant = (file: string, from: RegExp, to: string, label: string): void => {
  const real = fs.readFileSync(path.join(ROOT, 'scripts', file), 'utf8');
  const planted = real.replace(from, to);
  assert.notStrictEqual(planted, real, `the key-check mutant for ${label} found its call to change`);
  assert.deepStrictEqual(checkKeyAwait(file, real), [], `${file} is clean before the mutant for ${label}`);
  assert.ok(checkKeyAwait(file, planted).length > 0, `the key check catches ${label} planted in a real driver`);
};
plant('check-052-primary-btn.js', /await H\.key\('Escape'\)/, "H.key('Escape')", 'a bare H.key call');
plant('check-097-order.js', /await key\(/, 'key(', 'a bare call of a key destructured from H');
{
  // mutant: a driver broken by a cut-off line must fail the check, not pass
  const real = fs.readFileSync(path.join(ROOT, 'scripts', 'check-052-primary-btn.js'), 'utf8');
  const broken = real.replace(/await H\.key\('Escape'\)/, "await H.key('Escape'");
  assert.notStrictEqual(broken, real, 'the parse-error mutant found its call to change');
  assert.ok(/does not parse/.test(checkKeyAwait('check-052-primary-btn.js', broken).join('\n')), 'the key check fails loudly on a real driver that does not parse');
}
plant('check-080-browser-expand.js', /await typeAddress\(url\)/, 'typeAddress(url)', 'a bare call of a multi-line wrapper');
// the guard itself catches what it is for (a mutation of a clean driver must fail)
const clean = "const { helpers, jsLiteral } = require('./driver-helpers');\nmodule.exports = async (ctx) => { await ctx.js(`document.title=${jsLiteral(1)}`); };\n";
assert.deepStrictEqual(checkDriverSource('x.js', clean), []);
for (const [what, add] of [
  ['a local loadFile', "await ctx.win.loadFile(INDEX, {});"],
  ['a loadURL', "await ctx.win.loadURL('file://x');"],
  ['a toast-hiding style with spaces', "s.textContent='#toasts { display : none !important }';"],
  ['a double-quoted jsLiteral import from the overlap check', "const { jsLiteral } = require(\"./check-office-overlap.js\");"],
  ['a jsLiteral import from the overlap check without .js', "const { jsLiteral } = require('./check-office-overlap');"],
  ['a toast-hiding style', "s.textContent='#toasts{display:none!important}';"],
  ['a local jsLiteral', "const jsLiteral = (v) => JSON.stringify(v);"],
  ['a function jsLiteral', "function jsLiteral(v) { return v; }"],
  ['a raw string in page code', "await ctx.js(`document.querySelector('[data-id=\"${id}\"]')`);"],
  ['jsLiteral from the overlap check', "const { jsLiteral } = require('./check-office-overlap.js');"],
]) assert.ok(checkDriverSource('x.js', clean + add + '\n').length > 0, `the guard catches ${what}`);
console.log(`ui-suite: ${names.length} drivers listed and present; no shell; driver failures exit 1; workflow covers 3 OSes`);
// ---- spec 008 FR-114: Electron is installed once, before any parallel job starts (PR #546: parts racing on the binary exited 126) ----
// a promise that never settles would let node exit 0 without the rest of the checks (docs/agent-notes.md, PR #473): fail then
let fr114Done = false;
process.on('exit', () => { if (!fr114Done) { console.error('FR-114 checks did not finish'); process.exitCode = 1; } });
(async () => {
  /* eslint-disable @typescript-eslint/no-require-imports */
  type Step = string;
  const { ensureElectron } = require(path.join(ROOT, 'scripts', 'ensure-electron.js')) as { ensureElectron: (o?: { spawn?: (...a: unknown[]) => { status: number | null } }) => boolean };
  // the helper itself: one child `node -e "require('electron')"`, no shell; true only on exit 0
  const calls: unknown[][] = [];
  assert.strictEqual(ensureElectron({ spawn: (...a: unknown[]) => { calls.push(a); return { status: 0 }; } }), true, 'ensureElectron: exit 0 is installed');
  assert.ok(calls.length === 1 && calls[0][0] === process.execPath && JSON.stringify(calls[0][1]) === JSON.stringify(['-e', "require('electron')"]) && (calls[0][2] as { shell?: boolean }).shell === false, 'ensureElectron: one child node, require(electron), no shell');
  assert.strictEqual(ensureElectron({ spawn: () => ({ status: 1 }) }), false, 'ensureElectron: a failed fetch is reported');
  for (const f of ['run-tests.js', 'check-parallel.js', 'ui-suite.js']) {
    const s = fs.readFileSync(path.join(ROOT, 'scripts', f), 'utf8');
    assert.ok(s.includes("require('./ensure-electron')") && !s.includes(`['-e', "require('electron')"]`), `${f} uses the shared install step, not its own copy`);
  }
  // check-parallel.js: the install runs once, before the first part; a failed install starts no part
  const par = require(path.join(ROOT, 'scripts', 'check-parallel.js')) as { main: (o: object) => Promise<number>; jobs: { label: string }[] };
  const fakeJobs = [{ label: 'a' }, { label: 'b' }, { label: 'c' }];
  let order: Step[] = [];
  const quiet = () => undefined;
  let failed = await par.main({ build: () => '', ensure: () => { order.push('ensure'); return true; }, runJob: async (j: { label: string }) => { order.push('run ' + j.label); return 'ok'; }, available: () => Infinity, jobs: fakeJobs, workers: 3, log: quiet });
  assert.strictEqual(failed, 0);
  assert.deepStrictEqual(order.filter((x) => x === 'ensure'), ['ensure'], 'check-parallel: Electron installed exactly once');
  assert.ok(order[0] === 'ensure' && order.length === 4, `check-parallel: the install comes before every part (${order.join(', ')})`);
  order = [];
  failed = await par.main({ build: () => '', ensure: () => { order.push('ensure'); return false; }, runJob: async (j: { label: string }) => { order.push('run ' + j.label); return 'ok'; }, available: () => Infinity, jobs: fakeJobs, workers: 3, log: quiet });
  assert.ok(failed === 3 && order.join() === 'ensure', 'check-parallel: no Electron, no part started, every part counts as failed');
  assert.ok(par.jobs.length >= 2, 'check-parallel still splits the office check into parts');
  // ui-suite.js: the same, after the syntax pass and before the first driver
  const suite = require(SUITE) as { main: (o: object) => Promise<void> };
  const outDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-ensure-'));
  const prevOut = process.env.UI_SUITE_OUT;
  process.env.UI_SUITE_OUT = outDir;
  const realLog = console.log;
  console.log = quiet;
  try {
    order = [];
    await suite.main({ build: () => '', argv: ['--only', `${names[1].split(' ')[0]},${names[2].split(' ')[0]}`], ensure: () => { order.push('ensure'); return true; }, run: async (d: { name: string }) => { order.push('run ' + d.name); return { ok: true, secs: 0, why: '', log: '' }; } });
    assert.ok(order[0] === 'ensure' && order.length === 3 && order.filter((x) => x === 'ensure').length === 1, `ui-suite: Electron installed once, before the drivers (${order.join(', ')})`);
    order = [];
    await assert.rejects(suite.main({ build: () => '', argv: ['--only', names[1].split(' ')[0]], ensure: () => { order.push('ensure'); return false; }, run: async () => { order.push('run'); return { ok: true, secs: 0, why: '', log: '' }; } }), /no driver was started/);
    assert.strictEqual(order.join(), 'ensure', 'ui-suite: no Electron, no driver started');
  } finally {
    console.log = realLog;
    if (prevOut === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = prevOut;
    fs.rmSync(outDir, { recursive: true, force: true });
  }
  fr114Done = true;
async function shardMain(): Promise<void> {
  const { shard, DRIVERS } = require(SUITE) as { shard: (l: unknown[], s?: string) => unknown[]; DRIVERS: Array<{ name: string }> };
  // review on #1257: main() must use shard(), from --shard and from UI_SUITE_SHARD; a bare --shard and an empty shard fail
  {
    const { main } = require(SUITE) as { main: (o: unknown) => Promise<void> };
    const want = (shard(DRIVERS, '2/3') as Array<{ name: string }>).map((d) => d.name);
    assert.ok(want.length > 0 && want.length < DRIVERS.length, 'shard 2/3 is a proper subset');
    const prev = { shard: process.env.UI_SUITE_SHARD, out: process.env.UI_SUITE_OUT, retry: process.env.UI_SUITE_RETRY, code: process.exitCode };
    const log = console.log;
    const outDir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-shard-'));
    const go = async (argv: string[], env?: string): Promise<{ ran: string[]; err?: Error; code: unknown }> => {
      const ran: string[] = [];
      if (env === undefined) delete process.env.UI_SUITE_SHARD; else process.env.UI_SUITE_SHARD = env;
      process.env.UI_SUITE_OUT = outDir; process.env.UI_SUITE_RETRY = '0'; process.exitCode = 0;
      console.log = () => undefined;
      let err: Error | undefined;
      let ensured = false;
      try { await main({ ensure: () => { ensured = true; return true; }, argv, shared: false /* FR-210 reorders focus entries on a shared desktop; this test is about the shard */, run: async (d: { name: string }) => { ran.push(d.name); return { ok: true, secs: 0, why: '', log: '' }; } }); } catch (e) { err = e as Error; } finally { console.log = log; }
      if (err) assert.ok(!ensured && ran.length === 0, 'a refused shard starts nothing, not even the Electron install');
      return { ran, err, code: process.exitCode };
    };
    try {
      assert.deepStrictEqual((await go(['--shard', '2/3'])).ran, want, 'main --shard 2/3 runs exactly shard(DRIVERS, "2/3")');
      assert.deepStrictEqual((await go([], '2/3')).ran, want, 'main with UI_SUITE_SHARD=2/3 runs exactly shard(DRIVERS, "2/3")');
      assert.deepStrictEqual((await go(['--shard', '1/3'], '2/3')).ran, (shard(DRIVERS, '1/3') as Array<{ name: string }>).map((d) => d.name), 'the argument wins over the env');
      assert.strictEqual((await go([], '')).ran.length, DRIVERS.length, 'an empty UI_SUITE_SHARD runs every driver');
      assert.strictEqual((await go([])).ran.length, DRIVERS.length, 'no shard runs every driver');
      for (const argv of [['--shard'], ['--shard', ''], ['--only', DRIVERS[0].name, '--shard']]) {
        const r = await go(argv, '');
        assert.ok(r.err && /--shard wants a value/.test(r.err.message), `bare --shard is refused (${argv.join(' ')})`);
      }
      const bare = await go(['--shard'], '2/3');
      assert.ok(bare.err, 'bare --shard is refused even when the env is set');
      const empty = await go(['--only', DRIVERS[0].name, '--shard', '3/3']);
      assert.ok(empty.err && /selects no driver/.test(empty.err.message), 'an empty shard fails (--only narrowing)');
      const many = await go([], `1/${DRIVERS.length + 1}`);
      assert.ok(many.err && /selects no driver/.test(many.err.message), 'an empty shard fails (more shards than drivers)');
      assert.deepStrictEqual((await go(['--list'], '9/9')).ran, [], '--list still works');
    } finally {
      console.log = log;
      for (const [k, v] of [['UI_SUITE_SHARD', prev.shard], ['UI_SUITE_OUT', prev.out], ['UI_SUITE_RETRY', prev.retry]] as const) { if (v === undefined) delete process.env[k]; else process.env[k] = v; }
      process.exitCode = prev.code;
      fs.rmSync(outDir, { recursive: true, force: true });
    }
  }
}
// spec 008 FR-095, FR-138: one retry, alone; a repeated failure stays a failure, a pass on retry is FLAKY in the log and the job summary
async function retries(): Promise<void> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { main, DRIVERS } = require(SUITE) as { main: (o: unknown) => Promise<void>; DRIVERS: Array<{ name: string; label?: string }> };
  const name = DRIVERS[0].label || DRIVERS[0].name;
  const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-retry-'));
  const summary = path.join(tmp, 'summary.md');
  const env = { ...process.env }, log = console.log, was = process.exitCode;
  const go = async (results: boolean[], retry: string): Promise<{ code: unknown; out: string; runs: number; sum: string; before: string[] }> => {
    fs.writeFileSync(summary, '');
    process.env.UI_SUITE_RETRY = retry; process.env.UI_SUITE_JOBS = '1'; process.env.UI_SUITE_OUT = tmp; process.env.GITHUB_STEP_SUMMARY = summary;
    process.exitCode = 0;
    const lines: string[] = []; console.log = (...a: unknown[]) => { lines.push(a.join(' ')); };
    let runs = 0;
    const before: string[] = []; // spec 008 delta 2026-11-23 (T493): the line printed last when each run starts
    try {
      await main({ ensure: () => true, argv: ['--only', DRIVERS[0].name], run: async () => { before.push(lines[lines.length - 1] || ''); const ok = results[runs++]; return { ok, secs: 0, why: ok ? '' : 'broken', log: '' }; } });
    } finally { console.log = log; }
    const code = process.exitCode; process.exitCode = was;
    return { code, out: lines.join('\n'), runs, sum: fs.readFileSync(summary, 'utf8'), before };
  };
  try {
    const twice = await go([false, false], '1');
    assert.strictEqual(twice.code, 1, 'FR-138: failing twice fails the job');
    assert.strictEqual(twice.runs, 2, 'one retry, not more');
    assert.ok(!/FLAKY/.test(twice.out + twice.sum), 'failing twice is not FLAKY');
    assert.ok(new RegExp('failed: ' + name).test(twice.out), 'and it is named: ' + twice.out.slice(-200));
    // a job cut at its limit shows the running driver: its start line is out before it runs, with no result line yet (issue 2070)
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    assert.ok(new RegExp(`^  start ${esc} \\(\\d+ s into the suite\\)$`).test(twice.before[0]), 'the start line is printed before the driver runs: ' + twice.before[0]);
    assert.ok(new RegExp(`^  start retry ${esc} \\(\\d+ s into the suite\\)$`).test(twice.before[1]), 'and before its retry: ' + twice.before[1]);
    assert.ok(twice.out.indexOf(`  start ${name} (`) < twice.out.indexOf(`FAIL ${name}`), 'start comes before the result line');
    const once = await go([false, true], '1');
    assert.strictEqual(once.code, 0, 'a pass on retry passes the job');
    assert.ok(/FLAKY \(passed only on retry\)/.test(once.out), 'FLAKY on the final line');
    assert.ok(/Flaky drivers/.test(once.sum) && once.sum.includes(name), 'FLAKY in the job summary: ' + once.sum);
    const off = await go([false, true], '0');
    assert.strictEqual(off.code, 1, 'no retry where it is off'); assert.strictEqual(off.runs, 1);
    const clean = await go([true], '1');
    assert.strictEqual(clean.code, 0); assert.strictEqual(clean.runs, 1, 'a pass is not run again');
    assert.ok(!/FLAKY/.test(clean.out + clean.sum));
  } finally {
    for (const k of ['UI_SUITE_RETRY', 'UI_SUITE_JOBS', 'UI_SUITE_OUT', 'GITHUB_STEP_SUMMARY']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ui-platforms.yml'), 'utf8');
  assert.ok(/UI_SUITE_RETRY: \$\{\{ matrix\.os != 'ubuntu-latest' && '1' \|\| '0' \}\}/.test(yml), 'FR-138: macOS and Windows retry once, Linux does not');
}
await retries();
await shardMain();
console.log('ui-suite: check-parallel and ui-suite install Electron once before their parallel jobs (FR-114)');
})().catch((e) => { console.error(e); process.exitCode = 1; });

// ---- spec 008 FR-182 (issue 839): --shard i/n takes every n-th driver; n shards are disjoint and together hold every driver ----
{
  const { shard, DRIVERS, SHARD1_HEAD_START_SECS } = require(SUITE) as { shard: (l: unknown[], s?: string, t?: Record<string, number>, p?: string) => unknown[]; DRIVERS: unknown[]; SHARD1_HEAD_START_SECS: { darwin: number; other: number } };
  const times = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'ui-suite-timings.json'), 'utf8')) as Record<string, number>;
  // spec 008 delta 2026-11-23 (T493): an entry is a driver's label (a variant such as "check-unread retro") or its name
  const names = (DRIVERS as Array<{ name: string; label?: string }>).flatMap((d) => [d.name, d.label || d.name]);
  assert.ok(Object.keys(times).filter((k) => !k.startsWith('_')).every((k) => names.includes(k)), 'the timing file names only drivers that exist (refresh it when one is renamed)');
  const wt = (d: { name: string; label?: string }): number => times[d.label || ''] ?? times[d.name] ?? 0;
  for (const n of [1, 2, 3, 4, 5]) {
    const parts = Array.from({ length: n }, (_, i) => shard(DRIVERS, `${i + 1}/${n}`) as Array<{ name: string }>);
    const all = parts.flat();
    assert.strictEqual(all.length, DRIVERS.length, `${n} shards hold every driver once`);
    assert.strictEqual(new Set(all).size, DRIVERS.length, `${n} shards are disjoint`);
    assert.deepStrictEqual([...all].sort((a, b) => (DRIVERS as unknown[]).indexOf(a) - (DRIVERS as unknown[]).indexOf(b)), DRIVERS, `${n} shards: the union is the full list`);
    parts.forEach((p) => assert.deepStrictEqual(p, (DRIVERS as Array<{ name: string }>).filter((d) => p.includes(d)), 'a shard keeps the suite order'));
    assert.deepStrictEqual(parts, Array.from({ length: n }, (_, i) => shard(DRIVERS, `${i + 1}/${n}`)), `${n} shards: the split is deterministic`);
    if (n > 1) {
      const secs = parts.map((p) => p.reduce((a, d) => a + wt(d), 0));
      const total = secs.reduce((a, b) => a + b, 0), top = Math.max(...Object.values(times).filter((v) => typeof v === 'number'));
      assert.ok(Math.max(...secs) <= total / n + top, `${n} shards: the slowest shard is within one driver of the mean (${secs.join(', ')})`);
    }
  }
  // the unknown driver counts as the median, and a list that is not the suite's still splits into disjoint parts
  {
    const odd = [{ name: 'zz-new-a' }, { name: 'zz-new-b' }, { name: 'zz-new-c' }];
    const got = [1, 2].map((i) => shard(odd, `${i}/2`) as unknown[]);
    assert.strictEqual(got.flat().length, 3, 'drivers without a timing are all placed once');
    assert.deepStrictEqual(shard(DRIVERS, '1/2', {}), shard(DRIVERS, '1/2', {}), 'no timing file: still deterministic');
  }
  // spec 008 delta 2026-11-23 (T493): shard 1's head start is per OS (macOS runs the office layout and the Mac title bar there: 586 s measured)
  {
    assert.deepStrictEqual(SHARD1_HEAD_START_SECS, { darwin: 600, other: 240 }, 'head start: 600 s on macOS, 240 s elsewhere');
    const a = { name: 'zz-a' }, b = { name: 'zz-b' }, t = { 'zz-a': 300, 'zz-b': 300 };
    assert.deepStrictEqual(shard([a, b], '1/2', t, 'linux'), [b], 'linux: shard 1 (240 s ahead) still takes one 300 s driver');
    assert.deepStrictEqual(shard([a, b], '1/2', t, 'win32'), [b], 'win32: the same 240 s');
    assert.deepStrictEqual(shard([a, b], '1/2', t, 'darwin'), [], 'darwin: shard 1 (600 s ahead) takes neither');
    assert.deepStrictEqual(shard([a, b], '2/2', t, 'darwin'), [a, b], 'darwin: both go to shard 2');
    // a driver's weight is its label's entry first, then its name's
    const v = { name: 'zz-x', label: 'zz-x retro' }, x = { name: 'zz-x' }, y = { name: 'zz-y' };
    const tl = { 'zz-x': 10, 'zz-x retro': 1000, 'zz-y': 500 };
    assert.deepStrictEqual(shard([v, x, y], '2/2', tl, 'linux'), [v], 'the variant weighs its own 1000 s (by its name it would weigh 10)');
    assert.deepStrictEqual(shard([v, x, y], '1/2', tl, 'linux'), [x, y], 'and the rest share shard 1');
    assert.deepStrictEqual(shard([v, x, y], '2/2', { 'zz-x': 10, 'zz-y': 500 }, 'linux'), [y], 'without a label entry the variant weighs its name\'s');
  }
  assert.deepStrictEqual(shard(DRIVERS, undefined), DRIVERS, 'no shard: the whole list');
  for (const bad of ['0/3', '4/3', '3', 'a/b', '1/0']) assert.throws(() => shard(DRIVERS, bad), /--shard wants i\/n/, `"${bad}" is refused`);
  // review on #1257: the workflow's matrix, denominators and excludes agree (plain text; no YAML parser is a dependency)
  {
    const wf = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ui-platforms.yml'), 'utf8');
    const lines = wf.split(/\r?\n/).filter((l) => !/^\s*#/.test(l));
    const text = lines.join('\n');
    const m = text.match(/^\s+shard:\s*\[([^\]]*)\]\s*$/m);
    assert.ok(m, 'the matrix has a shard list');
    const list = m[1].split(',').map((x) => Number(x.trim()));
    const n = list.length;
    // spec 008 delta 2026-11-23 (issue 2070): macOS runs 4 shards too (3 were cut at 45 minutes six nights in a row with a third of the drivers never started)
    assert.strictEqual(n, 4, 'every OS runs 4 shards');
    assert.deepStrictEqual(list, Array.from({ length: n }, (_, i) => i + 1), 'the matrix shard list is exactly 1..n');
    assert.ok(text.includes(`UI_SUITE_SHARD: \${{ format('{0}/${n}', matrix.shard) }}`), `UI_SUITE_SHARD is i/${n}, the length of the shard list, on every OS`);
    assert.ok(text.includes(`name: UI shard (\${{ matrix.os }} \${{ matrix.shard }}/${n})`), 'the job name shows i/n with the same denominator');
    assert.ok(/name: ui-shots-\$\{\{ matrix\.os \}\}-\$\{\{ matrix\.shard \}\}/.test(text), 'artifacts are named per shard');
    assert.ok(!/^\s+exclude:/m.test(text) && !/-\s*\{\s*os:\s*[\w-]+,\s*shard:\s*\d+\s*\}/.test(text), 'no OS skips a shard (macOS no longer runs 3)');
    // the limits (delta 2026-11-23, review of PR 2071): the macOS limit is the one estimate of scripts/ui-shard-budget.js (measured terms:
    // head start, driver weights x 0.94 x 1.10 slow night, 1 s per driver, 170 s setup/geometry/upload, npm ci's 720 s of retries, 5 % margin)
    const lim = text.match(/^ {4}timeout-minutes: \$\{\{ matrix\.os == 'macos-latest' && (\d+) \|\| (\d+) \}\}$/m);
    assert.ok(lim, 'the shard job limit is "matrix.os == \'macos-latest\' && <macOS> || <others>"');
    assert.deepStrictEqual([Number(lim[1]), Number(lim[2])], [75, 45], 'macOS shards have 75 minutes, Linux and Windows 45');
    {
      const B = require(path.join(ROOT, 'scripts', 'ui-shard-budget.js')) as {
        macosBudget: (o: { n: number; times: Record<string, number>; limitMin: number; retrySecs: number; drivers?: unknown[] }) => { shards: number[]; worst: number; need: number; allowed: number; ok: boolean };
        macosLimitMin: (o: { n: number; times: Record<string, number>; retrySecs: number; drivers?: unknown[] }) => number;
        macosShardSecs: (o: { n: number; times: Record<string, number>; drivers?: unknown[] }) => number[];
        npmCiRetrySecs: (w: number[]) => number; actionRetryWaits: (t: string) => number[]; untimedWeight: (t: Record<string, number>) => number;
        parseRetryWaits: (t: string) => { waits: number[]; steps: number };
        macosLimitCheck: (o: { n: number; times: Record<string, number>; limitMin: number; retrySecs: number; drivers?: unknown[] }) => { ask: number; need: number; allowed: number; headroom: number; problems: string[]; warning: string };
        CAP_MIN: number; LIMIT_SLACK_MIN: number; WARN_HEADROOM_SECS: number;
      };
      const retrySecs = B.npmCiRetrySecs(B.actionRetryWaits(fs.readFileSync(path.join(ROOT, '.github', 'actions', 'npm-ci', 'action.yml'), 'utf8')));
      assert.strictEqual(retrySecs, 720, 'npm ci retries: waits 30+120+300 s and a 90 s failed try before each');
      const limitMin = Number(lim[1]);
      // growth guard (coordinator decision 2026-11-23, review round 2 of PR 2071): the workflow's macOS limit is at least what the estimate asks
      // for and at most 5 minutes above it; above 80 minutes the answer is another macOS shard; under 120 s of room a warning line, not a failure
      assert.deepStrictEqual([B.CAP_MIN, B.LIMIT_SLACK_MIN, B.WARN_HEADROOM_SECS], [80, 5, 120], 'cap 80 min, slack 5 min, warning under 120 s');
      const chk = B.macosLimitCheck({ n, times, limitMin, retrySecs });
      assert.deepStrictEqual(chk.problems, [], chk.problems.join('; ') + ' (scripts/ui-shard-budget.js, spec 008 delta 2026-11-23)');
      if (chk.warning) console.log('ui-suite shards: ' + chk.warning);
      const real = B.macosBudget({ n, times, limitMin, retrySecs });
      assert.ok(real.ok, `the slowest macOS UI shard: ${real.worst} s + ${retrySecs} s npm ci = ${real.need} s, above ${real.allowed} s`);
      // red cases on the real timings: the limit below the ask, more than 5 minutes above it, and an ask above the cap
      assert.ok(B.macosLimitCheck({ n, times, limitMin: chk.ask - 5, retrySecs }).problems.some((x) => /is below the \d+ minutes the estimate asks for/.test(x)), 'a limit below the ask fails');
      assert.ok(B.macosLimitCheck({ n, times, limitMin: chk.ask + 10, retrySecs }).problems.some((x) => /more than 5 minutes above/.test(x)), 'a limit more than 5 minutes above the ask fails');
      assert.deepStrictEqual(B.macosLimitCheck({ n, times, limitMin: chk.ask + 5, retrySecs }).problems, [], 'the ask + 5 is still fine');
      const x140 = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, typeof v === 'number' ? v * 1.4 : v]));
      const capped = B.macosLimitCheck({ n, times: x140, limitMin: 90, retrySecs });
      assert.ok(capped.ask > 80 && capped.problems.some((x) => /above the 80-minute cap: add a macOS shard/.test(x)), `an ask above 80 minutes fails with "add a macOS shard" (asked ${capped.ask})`);
      const tight = B.macosLimitCheck({ n, times, limitMin: chk.ask, retrySecs });
      assert.ok(tight.headroom < 120 ? /^warning: only -?\d+ s of room/.test(tight.warning) : tight.warning === '', `the warning follows the room (${tight.headroom} s at ${chk.ask} minutes)`);
      assert.strictEqual(B.macosLimitCheck({ n, times, limitMin: 200, retrySecs }).warning, '', 'no warning with room to spare');
      // fixture: the warning by hand (need 2732 s; 48 minutes allow 2736 s: 4 s of room)
      assert.match(B.macosLimitCheck({ n: 2, times: { 'zz-a': 1000, 'zz-b': 100, 'zz-c': 40, 'zz-d': 60 }, limitMin: 48, retrySecs: 720, drivers: [{ name: 'zz-a' }, { name: 'zz-b' }, { name: 'zz-c' }, { name: 'zz-u' }] }).warning, /^warning: only 4 s of room under the 48-minute macOS limit/);
      // the parser of the npm ci waits is linear (review round 2: the old regex was exponential on a block with no default line): it counts
      // the lines it looked at, fails closed with its reason, and 240 lines cost at most ten times what 24 cost
      const noDefault = (k: number): string => '\n  retry-waits:\n' + '      x\n'.repeat(k);
      const stepsOf = (t: string): number => { try { B.parseRetryWaits(t); } catch (e) { assert.match((e as Error).message, /retry-waits has no default line/); return (e as { steps: number }).steps; } assert.fail('a block with no default line must throw'); };
      const s24 = stepsOf(noDefault(24)), s240 = stepsOf(noDefault(240));
      assert.ok(s24 <= 30 && s240 <= 10 * s24, `the parser looks at each line once (24 lines: ${s24} steps, 240 lines: ${s240})`);
      assert.throws(() => B.parseRetryWaits('inputs:\n  args:\n'), /no retry-waits input/, 'no retry-waits input fails closed');
      assert.throws(() => B.parseRetryWaits('\n  retry-waits:\n    default: "30 120"\n'), /no default line/, 'a double-quoted default is not guessed');
      assert.throws(() => B.parseRetryWaits('\n  retry-waits:\n    description: x\n  other:\n    default: \'5\'\n'), /no default line/, 'another input\'s default is never taken for retry-waits');
      assert.deepStrictEqual(B.parseRetryWaits('x:\r\n  retry-waits:\r\n    description: >-\r\n      text\r\n    default: \'30 120 300\'\r\n').waits, [30, 120, 300], 'CRLF parses');
      // the reviewer's mutants of PR 2071 must trip the guard: every time x 1.25, and one more driver of 1,500 s
      const x125 = Object.fromEntries(Object.entries(times).map(([k, v]) => [k, typeof v === 'number' ? v * 1.25 : v]));
      assert.ok(!B.macosBudget({ n, times: x125, limitMin, retrySecs }).ok, 'guard: every driver 25 % slower trips it');
      // one more driver of 3,000 s: the split spreads it over the four shards (about 800 s each, above the room); at the 75-minute limit a
      // 1,500 s driver spreads to about 400 s a shard and may fit (review round 2 of PR 2071 set that room on purpose)
      const heavy = { name: 'zz-heavy-3000' };
      assert.ok(!B.macosBudget({ n, times: { ...times, 'zz-heavy-3000': 3000 }, limitMin, retrySecs, drivers: [...(DRIVERS as unknown[]), heavy] }).ok, 'guard: one more driver of 3,000 s trips it');
      // each term of the sum, by hand (a fixture): shard 1 = [b, c, u]: ((100 + 40 + u 1000) x 0.94 + 600) x 1.1 + 3 x 1 + 170 = 2012;
      // shard 2 = [a]: 1000 x 0.94 x 1.1 + 1 + 170 = 1205. u is untimed: max(mean 300, 75th percentile 1000) = 1000 (the split itself uses the median, 100).
      // Dropping any term (the 0.94, the 1.10, the per-driver second, the 170 s, the head start, the untimed weight) changes these numbers.
      const fx = [{ name: 'zz-a' }, { name: 'zz-b' }, { name: 'zz-c' }, { name: 'zz-u' }], ft = { 'zz-a': 1000, 'zz-b': 100, 'zz-c': 40, 'zz-d': 60 };
      assert.strictEqual(B.untimedWeight(ft), 1000, 'an untimed driver weighs max(mean, 75th percentile) of the timed ones');
      assert.deepStrictEqual(B.macosShardSecs({ n: 2, times: ft, drivers: fx }), [2012, 1205], 'the estimate sums every measured term');
      const fb = B.macosBudget({ n: 2, times: ft, limitMin: 48, retrySecs: 720, drivers: fx });
      assert.deepStrictEqual([fb.need, fb.allowed, fb.ok], [2732, 2736, true], 'need = slowest shard + npm ci retries; allowed = limit x 0.95');
      assert.strictEqual(B.macosBudget({ n: 2, times: ft, limitMin: 47, retrySecs: 720, drivers: fx }).ok, false, 'one minute less does not fit');
      assert.strictEqual(B.macosLimitMin({ n: 2, times: ft, retrySecs: 720, drivers: fx }), 50, 'the limit asked for: 2732 / 0.95 = 48 min, rounded up to 50');
    }
    // FR-183: one aggregate job, named UI suite complete, needs the shards, fails unless all passed, and runs even when a shard failed
    {
      const at = text.indexOf('  complete:');
      assert.ok(at > 0, 'the aggregate job exists');
      const job = text.slice(at);
      assert.ok(job.includes('name: UI suite complete') && /^\s+needs: \[changes, ui\]\s*$/m.test(job), 'UI suite complete needs the decision and the shard job (FR-191)');
      assert.ok(/if: \$\{\{ always\(\) && !github\.event\.pull_request\.draft \}\}/.test(job), 'it runs after a failed shard, and skips drafts');
      assert.ok(/RESULT: \$\{\{ needs\.ui\.result \}\}/.test(job) && job.includes('test "$RESULT" = "success"'), 'it passes only when every shard succeeded');
      assert.ok(/permissions: \{\}/.test(job) && !/\$\{\{ github\.event\.(pull_request|issue|head_commit)\.(title|body)/.test(wf), 'no permissions, no PR text in the workflow');
    }
    // review on #1257: a step's whole text, from its "- name:" line to the next step
    const step = (title: string): string => {
      const at = text.indexOf(`- name: ${title}`);
      assert.ok(at >= 0, `step "${title}" exists`);
      const rest = text.slice(at + 1);
      const next = rest.search(/\n\s+- (name|run|uses):/);
      return next < 0 ? rest : rest.slice(0, next);
    };
    assert.ok(!/^\s+if:/m.test(step('Theme geometry')), 'theme geometry has no if: at all (every shard, every OS)');
    for (const title of ['Office layout (15 agents, 1440x900 and 1280x800)', 'Mac title bar']) {
      const cond = step(title).match(/^\s+if: (.*)$/m);
      assert.ok(cond, `"${title}" has an if:`);
      assert.ok(cond[1].startsWith('matrix.shard == 1 &&'), `"${title}" runs in shard 1 only: its if: starts with "matrix.shard == 1 &&"`);
    }
  }
  console.log('ui-suite shards: ok');
}
// spec 008 FR-199 (issue #1417): a driver stopped at its time limit leaves no process behind, whether or not it sets killTree.
// The child is node, which starts a long-lived grandchild (like xvfb-run starting Xvfb and Electron). POSIX only: on Windows taskkill /T does
// it and is not run here. Only PIDs this test creates are checked or killed.
(async () => {
  if (process.platform === 'win32') { console.log('ui-suite kill tree: skipped on Windows (taskkill /T is not exercised here)'); return; }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { runOne } = require(SUITE) as { runOne: (d: object, out: string, o: { launch: [string, string[]] }) => Promise<{ ok: boolean; why: string; log: string }> };
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const parent = "const {spawn}=require('child_process');const g=spawn(process.execPath,['-e','setTimeout(()=>{},300000)'],{stdio:'ignore'});console.log('GRANDCHILD '+g.pid);console.log('DRIVER-OUTPUT-KEPT');setTimeout(()=>{},300000)";
  const out = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-kill-'));
  const pids: number[] = [];
  try {
    for (const d of [{ name: 'x' }, { name: 'x', killTree: true }]) {
      const r = await runOne({ ...d, timeoutMs: 1500, sim: false }, out, { launch: [process.execPath, ['-e', parent]] });
      const gp = Number((/GRANDCHILD (\d+)/.exec(r.log) || [])[1]);
      assert.ok(gp > 0, 'the test child started a grandchild');
      pids.push(gp);
      assert.ok(!r.ok && /time limit/.test(r.why), 'the run fails with the time limit as the reason');
      assert.ok(r.log.includes('DRIVER-OUTPUT-KEPT'), 'the output of a stopped driver is still in the log');
      await new Promise((res) => setTimeout(res, 500));
      assert.ok(!alive(gp), `no grandchild is left after the time limit (${JSON.stringify(d)})`);
    }
  } finally {
    for (const p of pids) if (alive(p)) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } }
    fs.rmSync(out, { recursive: true, force: true });
  }
  console.log('ui-suite kill tree: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; });
// spec 008 FR-199: SIGINT and SIGTERM to a process running `runOne` end the tree and remove the run's user-data folder. The runner is a node
// child of this test with its own TMPDIR, so the folder it makes (durbar-ui-user-*) is found and nothing else is touched. POSIX only.
(async () => {
  if (process.platform === 'win32') { console.log('ui-suite signals: skipped on Windows'); return; }
  const os = require('os') as typeof import('os');
  const { spawn } = require('child_process') as typeof import('child_process');
  const alive = (pid: number): boolean => { try { process.kill(pid, 0); return true; } catch { return false; } };
  const sleep = (ms: number): Promise<void> => new Promise((res) => setTimeout(res, ms));
  for (const [sig, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-suite-sig-'));
    const pidFile = path.join(tmp, 'grandchild.pid');
    // static code only: the values travel in argv, never inside a code string (CodeQL: improper code sanitization)
    const launchJs = "const fs=require('fs'),{spawn}=require('child_process');const pf=process.argv[1];const g=spawn(process.execPath,['-e','setTimeout(()=>{},300000)'],{stdio:'ignore'});fs.writeFileSync(pf,String(g.pid));fs.writeFileSync(pf+'.launch',String(process.pid));setTimeout(()=>{},300000)";
    const runner = "require(process.argv[1]).runOne({name:'x',sim:false,timeoutMs:120000},process.argv[2],{launch:[process.execPath,['-e',process.argv[4],process.argv[3]]]})";
    const runnerProc = spawn(process.execPath, ['-e', runner, SUITE, tmp, pidFile, launchJs], { env: { ...process.env, TMPDIR: tmp, TMP: tmp, TEMP: tmp }, stdio: 'ignore' });
    const exited = new Promise<{ code: number | null; signal: string | null }>((res) => runnerProc.on('close', (c, s) => res({ code: c, signal: s })));
    let gp = 0;
    const killPid = (p: number): void => { if (p > 0 && alive(p)) { try { process.kill(p, 'SIGKILL'); } catch { /* gone */ } } };
    try {
      for (let i = 0; i < 100 && !gp; i++) { await sleep(100); try { gp = Number(fs.readFileSync(pidFile, 'utf8')); } catch { /* not yet */ } }
      assert.ok(gp > 0 && alive(gp), 'the runner started a grandchild');
      assert.ok(fs.readdirSync(tmp).some((f) => f.startsWith('durbar-ui-user-')), 'the run made its user-data folder');
      runnerProc.kill(sig);
      const r = await exited;
      assert.ok(r.signal === sig || r.code === code, `${sig}: the runner ends as without the handler (got ${r.signal || r.code})`);
      await sleep(500);
      assert.ok(!alive(gp), `${sig}: no grandchild is left`);
      assert.deepStrictEqual(fs.readdirSync(tmp).filter((f) => f.startsWith('durbar-ui-user-')), [], `${sig}: the user-data folder is removed`);
    } finally {
      killPid(gp);
      try { killPid(Number(fs.readFileSync(pidFile + '.launch', 'utf8'))); } catch { /* never written */ }
      if (runnerProc.exitCode === null && runnerProc.signalCode === null) { try { runnerProc.kill('SIGKILL'); } catch { /* gone */ } }
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  }
  // spec 008 FR-210 (issue #1498): an entry with `focus: true` (it waits on the real OS window focus) never runs next to another window
  // when drivers share a desktop; the others still run `jobs` at a time; with a display of its own per driver (xvfb) nothing changes
  {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const suite = require(SUITE) as { main: (o: unknown) => Promise<void>; DRIVERS: { name: string; label?: string; focus?: boolean }[]; sharedDesktop: (p: string, e: Record<string, string>) => boolean };
    const label = (d: { name: string; label?: string }): string => d.label || d.name;
    const flagged = suite.DRIVERS.filter((d) => d.focus).map(label).sort();
    assert.deepStrictEqual(flagged, ['check-001-room-heads', 'check-080-browser-expand', 'check-080-browser-expand photo', 'check-097-drag-cancel', 'check-097-hover-card', 'check-097-hover-card retro', 'check-097-kids', 'check-097-kids cave', 'check-097-kids retro', 'check-brain-draw', 'check-browser-tabs', 'check-browser-tabs 1280', 'shots-097-screens', 'shots-097-screens retro'], 'the focus entries are the ones with a failure on record (#1498, #1408, #1282, #1239, #1723: check-097-kids failed its "+K" focus-ring assert with hasFocus false at four windows at once on a Mac and passed alone; check-browser-tabs failed on a Mac with the OS focus elsewhere; check-080-browser-expand (Flat, Photo) failed 2 of 2 at four windows at once on a Mac and passed alone; check-brain-draw failed its Full-mode assert on windows-latest shard 2/4, both tries; check-097-hover-card retro failed once on windows-latest with a window that had the focus back, issue 2167); check-097-drag-cancel is focus-sensitive by design: its held drags end on a real OS blur from a neighbour window (issue 1550)');
    assert.deepStrictEqual([['darwin', {}], ['win32', {}], ['linux', {}], ['linux', { DISPLAY: ':0' }], ['linux', { DISPLAY: ':0', UI_SUITE_DESKTOP: '1' }], ['linux', { UI_SUITE_DESKTOP: '1' }], ['linux', { DISPLAY: ':0', UI_SUITE_DESKTOP: '1', UI_SUITE_XVFB: '1' }], ['darwin', { DISPLAY: ':0' }], ['win32', { UI_SUITE_XVFB: '1' }]].map(([p, e]) => suite.sharedDesktop(p as string, e as Record<string, string>)), [true, true, false, false, true, false, false, true, true], 'FR-465 (issues 1930, 2118): Linux runs under xvfb by default, also with a display set; only UI_SUITE_DESKTOP=1 with a display uses the desktop (UI_SUITE_XVFB=1 still wins); macOS and Windows always share the desktop');
    assert.deepStrictEqual([['1'], ['1.25'], ['1.5'], ['2'], ['x'], ['']].map(([d]) => suite.sharedDesktop('linux', { DISPLAY: ':0', UI_SUITE_DESKTOP: '1', UI_SUITE_DPR: d })), [true, false, false, false, true, true], 'FR-273 (issue 1914): a forced ratio above 1 never runs on the desktop (a small display clamps the window); 1, none and a bad value keep the opt-in desktop');
    {
      const note = (suite as unknown as { desktopNote: (p: string, s: boolean, z: { w: number; h: number } | null) => string }).desktopNote;
      assert.strictEqual(note('linux', false, { w: 800, h: 600 }), '', 'FR-465: no line under xvfb');
      assert.strictEqual(note('darwin', true, { w: 800, h: 600 }), '', 'FR-465: no line on macOS or Windows');
      assert.strictEqual(note('linux', true, { w: 1920, h: 1080 }).includes('smaller'), false, 'FR-465: a 1920x1080 desktop is not called small');
      const small = note('linux', true, { w: 1920, h: 867 });
      assert.ok(small.includes('1920x867') && small.includes('smaller than the biggest driver window 1920x1080') && small.includes('park the pointer need a pointer') && small.includes('not a product bug') && !small.includes('\n'), `FR-465: one plain line for a small desktop: ${small}`);
      assert.ok(note('linux', true, null).includes('size is unknown') && note('linux', true, null).includes('not a product bug'), 'FR-465: a desktop whose size cannot be told says so');
    }
    {
      /* mutant (FR-465): the old default back (a display set means the desktop) must die at the default's own assert; the source is read with \r?\n (a CRLF checkout) */
      const src = fs.readFileSync(SUITE, 'utf8');
      const m = /function sharedDesktop\([\s\S]*?\r?\n\}\r?\n/.exec(src);
      assert.ok(m, 'FR-465: sharedDesktop is found in scripts/ui-suite.js');
      const build = (text: string): ((p: string, e: Record<string, string>) => boolean) => new Function('dprOk', text + '\nreturn sharedDesktop;')((suite as unknown as { dprOk: unknown }).dprOk) as (p: string, e: Record<string, string>) => boolean;
      const defaultAssert = (f: (p: string, e: Record<string, string>) => boolean): void => assert.strictEqual(f('linux', { DISPLAY: ':0' }), false, 'FR-465: Linux with a display set and no UI_SUITE_DESKTOP runs under xvfb');
      defaultAssert(build(m[0]));
      const old = m[0].replace("env.UI_SUITE_DESKTOP === '1' && ", '');
      assert.notStrictEqual(old, m[0], 'FR-465: the old-default mutant found its line to change');
      assert.throws(() => defaultAssert(build(old)), /FR-465: Linux with a display set and no UI_SUITE_DESKTOP runs under xvfb/, 'FR-465: the old default dies at the default\'s own assert');
    }
    {
      /* FR-465 (review of #2137): xvfb chosen on Linux and no xvfb-run: one plain stop before any driver; the lookup is injected */
      const ui = suite as unknown as { xvfbProblem: (p: string, s: boolean, l: () => boolean) => string; XVFB_MISSING: string; main: (o: unknown) => Promise<void> };
      const MSG = 'xvfb-run was not found: install xvfb, or set UI_SUITE_DESKTOP=1';
      let looked = 0;
      const fails = (): boolean => { looked++; return false; }, finds = (): boolean => { looked++; return true; };
      const problems = (): string[] => [ui.xvfbProblem('linux', false, fails), ui.xvfbProblem('linux', false, finds), ui.xvfbProblem('linux', true, fails), ui.xvfbProblem('darwin', false, fails), ui.xvfbProblem('win32', false, fails)];
      const expected = [MSG, '', '', '', ''];
      assert.deepStrictEqual(problems(), expected, 'FR-465: xvfb-run missing stops with the plain line on Linux under xvfb; found, a desktop run, macOS and Windows say nothing');
      assert.strictEqual(looked, 2, 'FR-465: the lookup runs only on Linux under xvfb (no check on macOS, Windows or a desktop run)');
      const ran: string[] = [];
      const go = (found: () => boolean, shared: boolean): Promise<void> => ui.main({ build: () => '', ensure: () => true, run: async (d: { name: string }) => { ran.push(d.name); return { ok: true, secs: 0, why: '', log: '' }; }, argv: ['--only', 'check-office-fill'], shared, xvfbFound: found });
      if (process.platform === 'linux') {
        await assert.rejects(() => go(fails, false), new RegExp('^Error: ' + MSG + '$'), 'FR-465: main stops with exactly the plain line');
        assert.deepStrictEqual(ran, [], 'FR-465: no driver started');
      }
      const quiet = console.log, outWas = process.env.UI_SUITE_OUT, outTmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-suite-xvfb-')); /* main makes its screenshot folder: a folder of ours, removed below */
      console.log = (): void => undefined; process.env.UI_SUITE_OUT = outTmp;
      try { await go(finds, process.platform !== 'linux'); await go(fails, true); } finally { console.log = quiet; if (outWas === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = outWas; fs.rmSync(outTmp, { recursive: true, force: true }); }
      assert.deepStrictEqual(ran, ['check-office-fill', 'check-office-fill'], 'FR-465: with xvfb-run found, or a desktop run, the driver starts');
      /* mutants (source copies, \r?\n): the check dropped, and the message changed, each die at their own assert */
      const src2 = fs.readFileSync(SUITE, 'utf8');
      const mm = /const XVFB_MISSING[\s\S]*?\r?\nfunction xvfbProblem\([\s\S]*?\r?\n\}\r?\n/.exec(src2);
      assert.ok(mm, 'FR-465: xvfbProblem is found in scripts/ui-suite.js');
      const make = (t: string): ((p: string, s: boolean, l: () => boolean) => string) => new Function(t + '\nreturn xvfbProblem;')() as (p: string, s: boolean, l: () => boolean) => string;
      const check = (f: (p: string, s: boolean, l: () => boolean) => string): void => assert.strictEqual(f('linux', false, fails), MSG, 'FR-465: xvfb-run missing stops with the plain line');
      check(make(mm[0]));
      const dropped = mm[0].replace("return lookup() ? '' : XVFB_MISSING;", "return '';");
      const reworded = mm[0].replace("xvfb-run was not found: install xvfb, or", "xvfb-run is missing: install xvfb or");
      assert.ok(dropped !== mm[0] && reworded !== mm[0], 'FR-465: the xvfb mutants found their lines to change');
      for (const m of [dropped, reworded]) assert.throws(() => check(make(m)), /FR-465: xvfb-run missing stops with the plain line/, 'FR-465: the xvfb mutant dies at its own assert');
    }
    assert.strictEqual(suite.sharedDesktop('darwin', { UI_SUITE_DPR: '2' }), true, 'FR-273: macOS has no virtual display, the forced ratio runs there');
    const only = ['shots-097-screens', 'check-097-hover-card', 'shots-017', 'shots-018', 'shots-033', 'check-office-fill'].join(',');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ui-suite-focus-'));
    const was = { jobs: process.env.UI_SUITE_JOBS, out: process.env.UI_SUITE_OUT, log: console.log };
    const play = async (shared: boolean): Promise<{ ran: string[]; peak: number; focusNextToOther: string[]; peakOthers: number }> => {
      const live = new Set<string>(); const ran: string[] = []; const clash: string[] = [];
      let peak = 0, peakOthers = 0;
      const fake = async (d: { name: string; label?: string; focus?: boolean }): Promise<{ ok: boolean; secs: number; why: string; log: string }> => {
        const me = label(d);
        live.add(me); ran.push(me); peak = Math.max(peak, live.size);
        if ([...live].some((x) => x !== me && suite.DRIVERS.some((y) => label(y) === x && y.focus)) || (d.focus && live.size > 1)) clash.push(me);
        peakOthers = Math.max(peakOthers, [...live].filter((x) => !suite.DRIVERS.some((y) => label(y) === x && y.focus)).length);
        await sleep(40);
        live.delete(me);
        return { ok: true, secs: 0, why: '', log: '' };
      };
      process.env.UI_SUITE_JOBS = '3'; process.env.UI_SUITE_OUT = tmp;
      console.log = (): void => undefined;
      try { await suite.main({ build: () => '', ensure: () => true, run: fake, argv: ['--only', only], shared }); } finally { console.log = was.log; }
      return { ran, peak, focusNextToOther: clash, peakOthers };
    };
    try {
      const a = await play(true);
      assert.deepStrictEqual([...a.ran].sort(), ['check-097-hover-card', 'check-097-hover-card retro', 'check-office-fill', 'shots-017','shots-018', 'shots-033', 'shots-097-screens', 'shots-097-screens retro'], 'on a shared desktop every selected entry runs once');
      assert.deepStrictEqual(a.focusNextToOther, [], 'a focus entry ran next to another window');
      assert.ok(a.peakOthers >= 2, `the other entries still run in parallel (peak ${a.peakOthers})`);
      assert.deepStrictEqual(a.ran.slice(-4).sort(), ['check-097-hover-card', 'check-097-hover-card retro', 'shots-097-screens', 'shots-097-screens retro'], 'the focus entries run last, alone');
      const b = await play(false);
      assert.ok(b.peak >= 3 && b.focusNextToOther.length > 0, 'with a display per driver (xvfb) the focus entries are scheduled as before');
    } finally {
      if (was.jobs === undefined) delete process.env.UI_SUITE_JOBS; else process.env.UI_SUITE_JOBS = was.jobs;
      if (was.out === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = was.out;
      fs.rmSync(tmp, { recursive: true, force: true });
    }
    assert.ok(/focus: true/.test(fs.readFileSync(SUITE, 'utf8')), 'ui-suite.js carries the flag');
  }
  // spec 008 delta 2026-11-26 (issue #1623, T603): a passing driver's `[evidence]` lines are printed (capped, made printable) and every driver's log is written to <out>/logs/
  {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const suite = require(SUITE) as { main: (o: object) => Promise<void>; EVIDENCE_MAX: number; EVIDENCE_WIDTH: number; LOG_LINE_MAX: number; LOG_FILE_MAX: number; driverLogText: (l: string) => string };
    const evOut = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ui-suite-evidence-'));
    const prevOut = process.env.UI_SUITE_OUT;
    process.env.UI_SUITE_OUT = evOut;
    const target = names[1].split(' ')[0];
    const hostile = '[evidence] hostile \u001b[31m::error::boom ##[add-mask]x \u2028end';
    const evidence = Array.from({ length: 10 }, (_, i) => `[evidence] line ${i + 1}` + 'x'.repeat(i === 0 ? 400 : 0));
    const logText = ['plain line that is not evidence', hostile, ...evidence, '[waits] timed out after 5 ms: a'].join('\n');
    const runWith = (ok: boolean, log: string) => async () => ({ ok, secs: 1, why: ok ? '' : 'DRIVER FAILED boom', log });
    const lines: string[] = [];
    const realLog = console.log;
    const printed = async (ok: boolean, log: string): Promise<string[]> => {
      lines.length = 0;
      console.log = (...a: unknown[]) => { lines.push(a.join(' ')); };
      const exit0 = process.exitCode;
      try { await suite.main({ build: () => '', argv: ['--only', target], ensure: () => true, run: runWith(ok, log) }); } catch { /* a failing driver ends the run with an error: the lines are read */ } finally { console.log = realLog; process.exitCode = exit0; } /* a failing driver sets the exit code: this test's own result is not it */
      return lines.slice();
    };
    try {
      const ok = await printed(true, logText);
      const ev = ok.filter((l) => l.startsWith('      [evidence]'));
      assert.strictEqual(ev.length, suite.EVIDENCE_MAX, `evidence: a passing driver prints at most ${suite.EVIDENCE_MAX} evidence lines (printed ${ev.length})`);
      assert.ok(!ok.some((l) => l.includes('plain line that is not evidence')), 'evidence: a line that is not marked is not printed');
      assert.ok(!ev.some((l) => l.includes('line 9') || l.includes('line 10')) && ev.some((l) => l.includes('line 7')), 'evidence: the ninth evidence line is dropped, the earlier ones kept in order');
      const h = ev.find((l) => l.includes('hostile')) || '';
      assert.ok(h && !h.includes('\u001b') && !h.includes('\u2028') && !/::error::/.test(h) && !h.includes('##[') && h.includes('\\u001b'), `evidence: a hostile line prints escaped, with no ESC, no ::error:: and no ##[ (${JSON.stringify(h)})`);
      const long = ev.find((l) => l.includes('line 1x')) || '';
      assert.ok(long.length > 0 && long.length - 6 <= suite.EVIDENCE_WIDTH, `evidence: a long line is cut to ${suite.EVIDENCE_WIDTH} characters (${long.length - 6})`);
      assert.ok(ok.some((l) => l.includes('[waits] timed out after 5 ms')), 'evidence: the [waits] lines still print for a passing driver');
      const file = path.join(evOut, 'logs', target + '.log');
      assert.ok(fs.existsSync(file), `logs: the passing driver's log is written to logs/${target}.log`);
      const body = fs.readFileSync(file, 'utf8');
      assert.ok(body.includes('plain line that is not evidence') && body.includes('line 10') && !body.includes('\u001b') && !/::error::/.test(body), 'logs: the file holds every line of the driver, printable');
      assert.ok(Math.max(...body.split('\n').map((l) => l.length)) <= suite.LOG_LINE_MAX, `logs: no line is longer than ${suite.LOG_LINE_MAX} characters`);
      const big = suite.driverLogText(('y'.repeat(1500) + '\n').repeat(400) + 'LAST LINE');
      assert.ok(big.length <= suite.LOG_FILE_MAX + 200 && big.endsWith('LAST LINE') && big.startsWith('[ui-suite] log cut'), `logs: a log over ${suite.LOG_FILE_MAX} characters keeps its end and says it was cut (${big.length})`);
      const failed = await printed(false, logText);
      assert.ok(!failed.some((l) => l.startsWith('      [evidence]')), 'evidence: a failing driver prints no evidence lines (its last 25 lines, as before)');
      assert.ok(failed.some((l) => l.startsWith('      | ') && l.includes('[waits] timed out')) && failed.some((l) => l.includes('FAIL') && l.includes('DRIVER FAILED boom')), 'a failing driver still prints its FAIL line and its last lines');
      assert.ok(fs.existsSync(file) && fs.readFileSync(file, 'utf8') === body, 'logs: the failing driver\'s log is written too (the same file name, its own text)');
      // mutants of the runner: the filter prefix, the cap, the printer and the file each removed must fail the cases above
      const srcText = fs.readFileSync(SUITE, 'utf8').replace(/\r\n/g, '\n');
      const muts: Array<[string, string, string, RegExp]> = [
        ['the evidence prefix removed', "l.startsWith(prefix)", "false", /at most 8 evidence lines \(printed 0\)/],
        ['the evidence cap removed', ".slice(0, max).map((l) => printable(l)", ".map((l) => printable(l)", /at most 8 evidence lines \(printed 11\)/],
        ['the evidence printer removed', "for (const l of evidenceLines(r.log)) console.log('      ' + l);", "", /at most 8 evidence lines \(printed 0\)/],
        ['printable removed from the evidence', ".map((l) => printable(l).slice(0, width))", ".map((l) => l.slice(0, width))", /a hostile line prints escaped/],
        ['the log file not written', "writeDriverLog(outDir, d.label || d.name, r.log);", "", /the passing driver's log is written/],
      ];
      for (const [name, from, to, expect] of muts) {
        assert.ok(srcText.includes(from), `mutant "${name}": its text is in ui-suite.js`);
        const mutated = srcText.split(from).join(to);
        assert.notStrictEqual(mutated, srcText, `mutation did not apply: ${name}`);
        const mp = path.join(path.dirname(SUITE), `ui-suite.mutant-${process.pid}.js`);
        fs.writeFileSync(mp, mutated);
        let died: Error | undefined;
        try {
          delete require.cache[require.resolve(mp)];
          const m = require(mp) as typeof suite;
          lines.length = 0;
          console.log = (...a: unknown[]) => { lines.push(a.join(' ')); };
          try { await m.main({ build: () => '', argv: ['--only', target], ensure: () => true, run: runWith(true, logText) }); } finally { console.log = realLog; }
          const e2 = lines.filter((l) => l.startsWith('      [evidence]'));
          assert.strictEqual(e2.length, suite.EVIDENCE_MAX, `evidence: a passing driver prints at most ${suite.EVIDENCE_MAX} evidence lines (printed ${e2.length})`);
          const hh = e2.find((l) => l.includes('hostile')) || '';
          assert.ok(hh && !hh.includes('\u001b') && !/::error::/.test(hh), `evidence: a hostile line prints escaped (${JSON.stringify(hh)})`);
          fs.rmSync(path.join(evOut, 'logs'), { recursive: true, force: true });
          await m.main({ build: () => '', argv: ['--only', target], ensure: () => true, run: runWith(true, logText) }).catch(() => undefined);
          assert.ok(fs.existsSync(path.join(evOut, 'logs', target + '.log')), "logs: the passing driver's log is written");
        } catch (e) { died = e as Error; } finally { fs.rmSync(mp, { force: true }); console.log = realLog; }
        assert.ok(died, `mutant "${name}" survived`);
        assert.ok(expect.test(String(died.message)), `mutant "${name}" died at the wrong assert: ${String(died.message).split(/\r?\n/)[0]}`);
      }
    } finally {
      console.log = realLog;
      if (prevOut === undefined) delete process.env.UI_SUITE_OUT; else process.env.UI_SUITE_OUT = prevOut;
      fs.rmSync(evOut, { recursive: true, force: true });
    }
  }
// ---- spec 102 T650 (issues 2218, 2220): the failure text's read of the running animations returns only values that clone out of the page ----
{
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { runningDetail } = require(path.join(ROOT, 'scripts', 'driver-helpers.js')) as { runningDetail: (room: string) => string };
  const vm = require('vm') as typeof import('vm');
  const plain = (v: unknown): boolean => v === null || ['string', 'number', 'boolean'].includes(typeof v);
  /* a page of one running animation whose target is an SVG element: className is an SVGAnimatedString (an object that does not clone), the class lives in the attribute */
  const read = (code: string) => {
    const svgTarget = { className: { baseVal: 'ro-ck', animVal: 'ro-ck', fn() { /* not cloneable */ } }, getAttribute: (n: string) => (n === 'class' ? 'ro-ck' : null) };
    const room = { dataset: { go: '1' }, _ready: true };
    const anim = { animationName: 'ro-arc-flash', currentTime: 1234.5, effect: { target: svgTarget, pseudoElement: '::after' } };
    return vm.runInNewContext(code, { document: { querySelector: () => room }, matchMedia: () => ({ matches: true }), ROOMLIST: [anim] }) as Array<Record<string, unknown>>;
  };
  const check = (code: string, tag: string) => { const r = read(code); assert.strictEqual(r.length, 1, tag + ': one animation read'); for (const [k, v] of Object.entries(r[0])) assert.ok(plain(v), tag + ': running detail: every field is a string, number, boolean or null; "' + k + '" is not (an SVG target\'s className is not cloneable)'); return r[0]; };
  const good = check(runningDetail('ROOMLIST'), 'as built');
  assert.deepStrictEqual(JSON.parse(JSON.stringify(good)), { n: 'ro-arc-flash', t: 'ro-ck', pe: '::after', ms: 1235, fc: true, go: '1', ready: true }, 'running detail: the fields read');
  const mutant = (from: string, to: string, name: string) => { const src = runningDetail('ROOMLIST'); const m = src.replace(from, to); if (m === src) throw new Error('mutation did not apply: ' + name); return m; };
  assert.throws(() => check(mutant("String(t.getAttribute&&t.getAttribute('class')||'')", 't.className', 'className'), 'mutant className'), /running detail: every field is a string, number, boolean or null; "t" is not/, 'the className mutant dies at the intended assert');
}
  console.log('ui-suite signals: ok');
})().catch((e) => { console.error(e); process.exitCode = 1; });
