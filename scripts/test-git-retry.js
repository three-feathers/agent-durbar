#!/usr/bin/env node
// Spec 021 FR-488 (issue #2212): gitRun retries a child killed by the timeout ONCE. Stand-in git children are node scripts (run on Windows too) that follow a script of
// behaviours ('hang' | 'ok' | 'fail') and count their calls in a file. Then three text mutants of the helper (CRLF-safe, loud when not applied, require cache cleared) must die at the pin text.
'use strict';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-gr-'));
const HELPER = path.join(__dirname, 'git-index-helper.js');
let k = 0;

/** A stand-in whose Nth call does behaviours[N] (the last one repeats); the call count and the stdin it saw are kept in files. */
function standIn(behaviours) {
  const base = path.join(tmp, `stand-${k++}`);
  const script = `${base}.js`;
  fs.writeFileSync(script, `const fs = require('fs');
const calls = ${JSON.stringify(behaviours)}; const base = ${JSON.stringify(base)};
fs.appendFileSync(base + '.count', 'x');
const n = fs.readFileSync(base + '.count', 'utf8').length - 1;
const b = calls[Math.min(n, calls.length - 1)];
const input = fs.readFileSync(0, 'utf8'); fs.appendFileSync(base + '.input', input + '|');
if (b === 'hang') { setTimeout(() => {}, 20000); }
else if (b === 'fail') { process.stderr.write('boom\\n'); process.exit(3); }
else { process.stdout.write('blob-sha\\n'); }
`);
  return { cmd: [process.execPath, script], count: () => (fs.existsSync(`${base}.count`) ? fs.readFileSync(`${base}.count`, 'utf8').length : 0), inputs: () => fs.readFileSync(`${base}.input`, 'utf8') };
}

/** Run `fn`, returning { err, out, log }: the stderr lines the helper wrote while it ran. */
function capture(fn) {
  const real = process.stderr.write.bind(process.stderr);
  let log = '';
  process.stderr.write = (c) => { log += String(c); return true; };
  let err = null; let out = null;
  try { out = fn(); } catch (e) { err = e; } finally { process.stderr.write = real; }
  return { err, out, log };
}

/** The hang timeout: a stand-in counts its call only after node has started, so the helper's timer must outlast a cold start (a busy Windows runner took over 1.5 s). Measure the start-up (slowest of 3) and scale; a quiet machine keeps 1500 ms. */
function hangTimeoutMs() {
  let slowest = 0;
  for (let i = 0; i < 3; i++) {
    const t0 = Date.now();
    const [exe, script] = standIn(['ok']).cmd;
    require('child_process').execFileSync(exe, [script], { input: '', stdio: ['pipe', 'pipe', 'ignore'] });
    slowest = Math.max(slowest, Date.now() - t0);
  }
  return Math.min(20000, Math.max(1500, 8 * slowest));
}

const T = hangTimeoutMs();

function cases(helper) {
  const { gitRun } = helper;
  const args = ['hash-object', '-w', '--stdin'];
  // 1: first call times out, second succeeds -> success, one log line naming the subcommand, two calls, the same input twice
  let s = standIn(['hang', 'ok']);
  let r = capture(() => gitRun(tmp, args, { input: 'payload', gitCmd: s.cmd, timeoutMs: T }));
  assert.ok(!r.err && String(r.out).trim() === 'blob-sha', 'FR-488 retry: a timeout then success returns the second answer');
  assert.strictEqual(s.count(), 2, 'FR-488 retry: the call count is 2 when the first call times out and the second succeeds');
  assert.strictEqual(r.log, `git-index-helper: git hash-object timed out after ${T} ms (killed); retrying once (FR-488)\n`, 'FR-488 retry: one stderr line names the subcommand');
  assert.strictEqual(s.inputs(), 'payload|payload|', 'FR-488 retry: the retry resends the same stdin');
  // 2: both time out -> the FR-095 error, unchanged text, exactly 2 calls (capped)
  s = standIn(['hang']);
  r = capture(() => gitRun(tmp, args, { input: 'x', gitCmd: s.cmd, timeoutMs: T }));
  assert.ok(r.err && r.err.code === 'ETIMEDOUT' && r.err.message === `git hash-object timed out after ${T} ms (killed)`, 'FR-488 cap: two timeouts fail with the FR-095 text');
  assert.strictEqual(s.count(), 2, 'FR-488 cap: the call count is 2 when both time out (one retry only)');
  assert.strictEqual(r.log.split('\n').filter(Boolean).length, 1, 'FR-488 cap: one log line, not one per attempt');
  // 3: a non-timeout failure -> no retry, the original error
  s = standIn(['fail', 'ok']);
  r = capture(() => gitRun(tmp, args, { input: 'x', gitCmd: s.cmd, timeoutMs: T }));
  assert.ok(r.err && r.err.status === 3 && /boom/.test(String(r.err.stderr)), 'FR-488 other: an exit code is thrown as it is');
  assert.strictEqual(s.count(), 1, 'FR-488 other: the call count is 1 for a non-timeout failure (no retry)');
  assert.strictEqual(r.log, '', 'FR-488 other: nothing is logged');
}

cases(require(HELPER));
console.log('git-retry: real helper ok');

// text mutants: each must die at its pin text
const src = fs.readFileSync(HELPER, 'utf8');
const mutants = [
  { name: 'no cap (retry loop)', pin: /FR-488 cap: the call count is 2/,
    from: /(process\.stderr\.write\(`git-index-helper[^\r\n]*\r?\n)\s*return gitRunOnce\(dir, args, opts\);/,
    to: (m, l) => `${l}    for (let i = 0; i < 5; i++) { try { return gitRunOnce(dir, args, opts); } catch (e2) { if (!(e2 && e2.code === 'ETIMEDOUT')) throw e2; } }\n    throw e;` },
  { name: 'retry on any error', pin: /FR-488 other: an exit code/,
    from: /if \(!\(e && e\.code === 'ETIMEDOUT'\)\) throw e;\r?\n    process\.stderr/, to: () => 'process.stderr' },
  { name: 'no retry', pin: /FR-488 retry: a timeout then success/,
    from: /(process\.stderr\.write\(`git-index-helper[^\r\n]*\r?\n)\s*return gitRunOnce\(dir, args, opts\);/, to: (m, l) => `${l}    throw e;` },
];
let bad = 0;
for (const m of mutants) {
  const out = src.replace(m.from, m.to);
  if (out === src) throw new Error(`mutation did not apply: ${m.name}`);
  const f = path.join(tmp, `mutant-${m.name.replace(/\W+/g, '-')}.js`);
  fs.writeFileSync(f, out);
  delete require.cache[require.resolve(f)];
  let died = null;
  try { cases(require(f)); } catch (e) { died = e; }
  if (!died || !(died instanceof assert.AssertionError) || !m.pin.test(died.message)) { console.error(`mutant survived or died elsewhere: ${m.name}: ${died && died.message}`); bad++; } else console.log(`mutant killed: ${m.name}`);
}
fs.rmSync(tmp, { recursive: true, force: true });
if (bad) process.exit(1);
console.log('git-retry: ok');
