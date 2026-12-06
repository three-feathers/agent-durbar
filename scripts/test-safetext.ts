/** The desk masks that stay until spec 120 stage 3 (main reads them through liveact.js; the window's chat, spoken and permission surfaces through `create().mask` until slice 2a-2): mask first; fails closed. The desk excerpt went in stage 2 slice 2a-1 (the window shows agent text as sent). `npm run test:safetext`. No credits spent. */
import './safetext-shared'; // the compiled hidden-character module for safetext.js (spec 084 FR-033)
import { cases1593 } from './safetext-1593-corpus';
import assert from 'assert';
import { assertLinearShape } from './redact-growth-lib';
import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { redact, maskSecretCommand, maskSecretUrl, withoutShell, withoutLoose, maskLoose, withoutAfterMask } from '../src/shared/redact';

const ROOT = path.join(__dirname, '..', '..');
const R = path.join(ROOT, 'src', 'renderer');
const { cutText } = require(path.join(R, 'cuttext.js')) as { cutText: (t: unknown, max: number) => string };
const S = require(path.join(R, 'safetext.js')) as {
  create(o: { redact?: ((s: string) => string) | null; cut?: ((s: string, n: number) => string) | null }): { mask(t: unknown): string; plain(t: unknown): string; ready: boolean };
  plain(t: unknown, codeWord?: boolean): string;
  plainKeep(t: unknown, codeWord?: boolean): string;
  unesc(t: unknown): string;
  maskLabel(raw: unknown, kind: string, mask: Record<string, unknown>): string;
  maskRaw(raw: unknown, redact: unknown): string;
};
let n = 0;
const ok = (c: unknown, m: string) => { assert.ok(c, m); n++; };
const DurbarCutText_ = (t: string, n: number): string => cutText(t, n);
const eq = (a: unknown, b: unknown, m: string) => { assert.strictEqual(a, b, m); n++; };

// token shapes built at run time (push protection)
const ghp = 'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
const pat = 'github' + '_pat_' + '11ABCDEFG0aBcDeFgHiJkL_mNoPqRsTuVwXyZ0123456789abcdefghij';
const sk = 's' + 'k-' + 'proj-AbCdEfGhIjKlMnOpQrStUvWxYz0123456789';
const T = S.create({ redact: (s) => redact(s, {}), cut: cutText });
const secrets = [ghp, pat, sk];

for (const s of secrets) ok(!T.mask(`x ${s} y`).includes(s), 'mask hides ' + s.slice(0, 6));
eq(T.mask(null), '', 'mask null');

// fails closed: no redact function, never the raw text
const raw = `**Done.** The token is ${ghp} and \`${pat}\` and *${sk}*.`;
const none = S.create({ redact: null, cut: cutText });
eq(none.mask(raw), '', 'no redact: mask gives nothing');
const boom = S.create({ redact: () => { throw new Error('x'); }, cut: cutText });
eq(boom.mask(raw), '', 'a throwing redact: mask gives nothing');

// tokens that Markdown breaks up: an escaped underscore, a backtick or emphasis inside the token (FR-065, review of #567)
{
  const tail = ghp.slice(4);
  eq(S.unesc('a\\_b \\* \\`'), 'a_b * `', 'unesc');
  eq(S.plainKeep('a_b *c* `d`'), 'a_b c d', 'plainKeep keeps the underscore');
  eq(S.plain('a_b *c* `d`'), 'ab c d', 'plain drops it');
  eq(T.mask(`x gh\`p_${tail}\` y`).includes('A1b2C3d4'), false, 'mask also catches the split token');
  eq(T.mask('a_b *c* `d`'), 'a_b *c* `d`', 'mask leaves an ordinary text as it is');
}
// a token split by Markdown LATE (20+ characters in): the first mask must not run on text that an earlier mask already changed
{
  const norm = (x: string): string => x.replace(/[_\-*`~[\]()\\#>\s]/g, '');
  const marks: Array<[string, string, string]> = [['*', '*', '*'], ['`', '`', '`'], ['**', '**', '**'], ['~~', '~~', '~~'], ['link', '[', '](http://u.test)']];
  let cases = 0;
  for (const tok of [ghp, pat, sk]) {
    for (const [name, open, close] of marks) {
      for (let i = 20; i <= 36 && i < tok.length - 8; i += 2) {
        const split = tok.slice(0, i) + open + tok.slice(i, i + 8) + close + tok.slice(i + 8);
        const tail = norm(tok.slice(i));
        for (const ctx of [`Saved ${split} to the vault.`, `**Done.** ${split}`]) {
          for (const [what, out] of [['mask', T.mask(ctx)]] as const) {
            const o = norm(out);
            for (let k = 0; k + 6 <= tail.length; k++) assert.ok(!o.includes(tail.slice(k, k + 6)), `${what} leaks "${tail.slice(k, k + 6)}" (${name}, offset ${i}): ${out}`);
            cases++;
          }
        }
      }
    }
  }
  ok(cases >= 230, `split-token cases: ${cases}`);
}
// the stateless parts (liveact.js and the page share them)
eq(S.plain('a\n```js\nx\n```\nb'), 'a b', 'plain: a code block leaves a space');
eq(S.plain('a\n```js\nx\n```\nb', true), 'a code b', 'plain: the desk variant leaves the word "code"');
eq(S.plain('start ```never closed ghost'), 'start', 'plain: a code fence that never closes is dropped to the end');
eq(S.plain('+ one\n- two\n* three\n> four\n# five'), 'one two three four five', 'plain: list marks (+ - *), quotes and headings go');
eq(S.plain('[a link](http://x) and ![img](y) **bold** _it_ `code` ~~gone~~'), 'a link and img bold it code gone', 'plain: links, emphasis, backticks');
// the tool label: a command, a URL and anything else are masked the way the chat chip masks them
{
  const KEY = 'Kd93' + 'LmP27xQvB' + 'w5Zt';
  const mk = { redact: (x: string) => redact(x, {}), cmd: (x: string) => maskSecretCommand(x, {}), url: (x: string) => maskSecretUrl(x, {}) };
  for (const [kind, raw, what] of [
    ['run', `curl --api-key ${KEY} https://example.test/a`, 'a flag in a command'],
    ['run', `curl -H "X-Api-Key: ${KEY}" https://example.test/a`, 'a header in a command'],
    ['fetch', `https://example.test/a?key=${KEY}`, 'a URL query'],
    ['read', `notes ${ghp} end`, 'anything else'],
  ] as const) {
    const out = S.maskLabel(raw, kind, mk);
    ok(out && !out.includes(KEY) && !out.includes(ghp), `label hides the secret in ${what}: ${out}`);
  }
  ok(!redact(`curl --api-key ${KEY} https://example.test/a`, {}).includes(KEY), 'plain redact() hides --api-key <value> since spec 012 FR-170 (it missed it before; the label still takes the command mask)');
  eq(S.maskLabel('x', 'run', { redact: mk.redact }), '', 'a missing command mask fails closed');
  eq(S.maskLabel('', 'run', mk), '', 'empty label');
}
// the stored-task backstop: with no redact the wrapper reports it (the page then keeps only its own words)
eq(none.ready, false, 'no redact: not ready');
eq(T.ready, true, 'redact: ready');
// page wiring
{
  const html = fs.readFileSync(path.join(R, 'index.html'), 'utf8');
  ok(/<script src="exports-shim\.js"><\/script>\s*<script src="\.\.\/shared\/redact\.js"><\/script>\s*(?:<script src="\.\.\/shared\/answerlimits\.js"><\/script>(?:<!--[^>]*-->)?\s*)?<script src="mdplain\.js"><\/script>(?:<!--[^>]*-->)?\s*<script src="safetext\.js"><\/script>\s*<script src="lookalike\.js"><\/script>\s*<script src="liveact\.js"><\/script>\s*<script src="app\.js">/.test(html), 'script order: exports-shim, redact, mdplain (spec 120 stage 2), safetext, lookalike (spec 003 FR-113), liveact, app');
  const la = fs.readFileSync(path.join(R, 'liveact.js'), 'utf8');
  ok(/MP\.plain\(t\)/.test(la) && !/replace\(\/\[\*_`~\]\//.test(la), 'liveact.js keeps no plain() of its own (mdplain.js)');
  ok(fs.readFileSync(path.join(ROOT, 'scripts', 'copy-assets.js'), 'utf8').includes("'safetext.js'") && fs.readFileSync(path.join(ROOT, 'scripts', 'copy-assets.js'), 'utf8').includes("'mdplain.js'"), 'copied to dist');
  const app = fs.readFileSync(path.join(R, 'app.js'), 'utf8');
  ok(!/plainMd\(/.test(app), 'app.js has no plain-then-cut path of its own left');
  ok(!/SHORT\(plainMd/.test(app), 'no SHORT(plainMd(...))');
  ok(/function setState\(a,state,label,task\)\{\s*if\(typeof task==='string'\)task=taskMask\(task\);/.test(app), 'setState masks the stored task (backstop)');
  ok(/a\.lastOutput\?plainExcerpt\(a\.lastOutput,140\):'Finished\.'/.test(app), 'the done desk uses the excerpt helper (spec 120 stage 2: plain, not masked)');
}
// review of PR #614 (issue #608): removing `**` can GLUE a token to the word before it (`x**ghp_...**` -> `xghp_...`, no shape starts
// after a letter); the pass that found something else must not hide what the other pass found. Both passes are combined.
{
  const z = 'gh' + 'p_' + 'Z9y8X7w6V5u4T3s2R1q0P9o8N7m6L5k4J3i2';
  const bodies = [ghp.slice(4), z.slice(4), pat.slice(11), sk.slice(3)];
  const piece = (t: string) => { for (const b of bodies) for (let i = 0; i + 6 <= b.length; i++) if (t.includes(b.slice(i, i + 6))) return b.slice(i, i + 6); return ''; };
  const glued = [
    `see x**${ghp}** and gh\`${z.slice(2)}\``, `a**${ghp}`, `x**${ghp}**`, `x**${ghp.slice(0, 24)}**${ghp.slice(24)}**`, `1*${sk}*`,
    `word~~${pat}~~ and \`${z}\`x`, `[${ghp}](u)tail`, `x**${ghp}**y and **${z.slice(0, 24)}**${z.slice(24)}`,
  ];
  for (const t of glued) {
    const a = T.mask(t);
    ok(!piece(a), `mask hides a glued token: ${t.slice(0, 20)} -> ${a}`);
  }
  eq(T.mask('Run `npm test` on my_branch **now**'), 'Run `npm test` on my_branch **now**', 'no token: the text stays as written');
}
// spec 084 FR-033 (review of PR 1236): without the shared hidden-character module (a source tree nobody handed it to, or a page whose
// redact.js did not load) every mask fails closed: no throw, '' or the fallback word, and `ready` is false
{
  type Bare = typeof S & { unhide(t: unknown): string; maskRaw(t: unknown, r: unknown): string; useShared(m: unknown): boolean };
  const file = require.resolve(path.join(R, 'safetext.js'));
  const kept = require.cache[file];
  delete require.cache[file];
  const bare = require(file) as Bare;
  if (kept) require.cache[file] = kept;
  const tok = 'gh' + 'p_' + 'Q'.repeat(36);
  const w = bare.create({ redact: (s: string) => redact(s, {}), cut: DurbarCutText_ });
  eq(w.ready, false, 'no shared module: not ready');
  eq(w.mask(`a ${tok} b`), '', 'no shared module: mask gives nothing (no throw)');
  eq(bare.maskRaw(`a ${tok} b`, (s: string) => redact(s, {})), '', 'no shared module: maskRaw gives nothing');
  eq(bare.maskLabel(`cat ${tok}`, 'read', { redact: (s: string) => redact(s, {}) }), '', 'no shared module: a label gives nothing');
  assert.throws(() => bare.unhide('x'), /no unhide/, 'no shared module: unhide throws (its callers fail closed)');
  eq(bare.useShared({ unhide: 42 }), false, 'a module without unhide is refused');
  const configured = S as Bare;
  eq(configured.useShared({ unhide: (x: string) => x }), false, 'a found module cannot be replaced');
  eq(S.create({ redact: (s: string) => redact(s, {}) }).ready, true, 'with the shared module: ready');
}
// spec 012 FR-183 (issue 1593): the desk masks stay linear on many link openings and on many secrets after a mark; over the second pass's work budget they
// fail closed; under it they give exactly what main gave (a frozen copy of safetext.js as on main at 7ce319809)
{
  const red = (x: string): string => redact(x, {});
  const opens = (k: number): string => '[redacted:'.repeat(Math.ceil(k / 10)).slice(0, k) + ']a\\b';
  assertLinearShape('#1593 maskRaw of many [redacted: openings', (x) => void S.maskRaw(x, red), opens, 400_000); // 25,000 and 400,000: both over the window, one path
  const pwRun = (k: number, f: (i: number) => string = (i) => 'password=' + String(i).padStart(14, 'K') + ' '): string => { let t = '*'; for (let i = 0; t.length < k; i++) t += f(i); return t.slice(0, k); };
  assertLinearShape('#1593 maskRaw of many distinct secrets after a mark', (x) => void S.maskRaw(x, red), (k) => pwRun(k), 400_000);
  // over the budget: nothing, never a half-masked text; also when the secrets' names hold a hidden character (the copy without it is over the budget, the text
  // as written is not: the failure is final, the text as written is not read in its place)
  const over = pwRun(200_000);
  eq(S.maskRaw(over, red), '', '#1593 over the budget: maskRaw gives nothing');
  eq(T.mask(over), '', '#1593 over the budget: the wrapper mask gives nothing');
  const hid = pwRun(60_000, (i) => 'pass\u200bword=' + String(i).padStart(14, 'K') + ' ');
  eq(S.maskRaw(hid, red), '', '#1593 over the budget with a hidden character in each name: maskRaw gives nothing');
  // the boundary, with an injected mask: 8,192 runs it changes x an output of 8,192 characters is exactly the budget (runs); one more character is over it (nothing)
  {
    const runs = Array.from({ length: 8192 }, (_, i) => 'q' + String(i).padStart(11, '0'));
    const text = '*' + runs.join(' ');
    const inj = (len: number) => (t: string): string => (/^q\d{11}$/.test(t) ? '[x]' : t.length > 1000 ? 'a'.repeat(len) : t);
    eq((S as unknown as { BOTH_WORK: number }).BOTH_WORK, 8192 * 8192, '#1593 the budget is 8,192 x 8,192');
    eq(S.maskRaw(text, inj(8192)), 'a'.repeat(8192), '#1593 exactly at the budget: the pass runs');
    eq(S.maskRaw(text, inj(8193)), '', '#1593 one output character over the budget: nothing');
    // round 2 of the review of PR 1816: over the budget the pass stops at the first run that crosses it (2^26 / 65,536 = 1,024 runs fit), not after all 8,192
    let calls = 0;
    const counted = (t: string): string => { if (/^q\d{11}$/.test(t)) calls++; return inj(65_536)(t); };
    eq(S.maskRaw(text, counted), '', '#1593 far over the budget: nothing');
    eq(calls, 1025, '#1593 over the budget: the pass stops at the run that crosses it (1,025 run masks, not 8,192)');
  }

  // the differential: byte-identical output to main's copy under the budget
  const ROOT_ = path.join(__dirname, '..', '..');
  const refFile = path.join(ROOT_, 'scripts', 'fixtures', 'safetext-1593-main-ref.js');
  const refText = fs.readFileSync(refFile, 'utf8').replace(/\r\n/g, '\n');
  eq(crypto.createHash('sha256').update(refText, 'utf8').digest('hex'), '4a1856a6ff14310d9354e7c2e3cae0f1aa6eef742f75c73330c9d46e79191a27', '#1593 differential: the frozen copy is unchanged');
  ok(!refText.includes('BOTH_WORK'), '#1593 differential: the frozen copy is not the head');
  const R0 = require(refFile) as typeof S & { useShared(m: unknown): boolean; create: typeof S.create };
  R0.useShared(require('../src/shared/redact'));
  const RT = R0.create({ redact: red, cut: cutText });
  // the random texts (one generator, shared with test-safetext-links.ts: spec 012 FR-189)
  const { cases, z } = cases1593(ghp, pat, sk);
  // adversarial shapes under the budget, and the issue's own
  // about 2,800 distinct runs of 14 characters that the mask leaves alone, and a secret every 500th: the budget counts only the runs the mask changes
  const manyPlain = pwRun(40_000, (i) => (i % 500 === 7 ? 'password=Hx9Kq2Lm7Np4Rs' + i + ' ' : 'plainword' + String(i).padStart(5, '0') + ' '));
  ok(S.maskRaw(manyPlain, red) !== '' && !S.maskRaw(manyPlain, red).includes('Hx9Kq2Lm7Np4Rs'), '#1593 many runs the mask leaves alone: masked, not failed closed');
  const shapes = [opens(1_000), opens(16_000), opens(40_000), pwRun(10_000), pwRun(16_384), pwRun(30_000), '['.repeat(20_000), '[x]('.repeat(5_000), '\\['.repeat(10_000),
    pwRun(20_000, (i) => 'x*gh' + 'p_' + String(i).padStart(36, 'Q') + '*.'), pwRun(40_000, (i) => 'gh' + 'p_' + String(i).padStart(36, 'Q') + ' '), pwRun(16_000, (i) => 'pass\u200bword=' + String(i).padStart(14, 'K') + ' '),
    pwRun(40_000), manyPlain]; // near the budget (about 5.5e7); many runs the mask leaves alone and a few secrets
  let same = 0;
  let cont = 0;
  const { withoutLinkSplit, withoutContinuation } = require('../src/shared/redact') as { withoutLinkSplit<X>(f: () => X): X; withoutContinuation<X>(f: () => X): X };
  const SECRETS = [ghp.slice(4), pat.slice(11), sk.slice(3), z.slice(4), 'Hx9Kq2Lm7Np4Rs'];
  for (const t of [...cases, ...shapes]) {
    const where = JSON.stringify(t.slice(0, 60));
    // spec 012 FR-184 (issue #1543): a text with a backslash, or a backtick or caret between token characters, is also read with the shell readings off and shows
    // nothing that reading hides, so it may hide more than main (and the excerpt masks a line continuation as written first); it never shows a piece main's output does not show
    const shell = /\\|[A-Za-z0-9_\-.~+/=:@%][`^][A-Za-z0-9_\-.~+/=:@%]/.test(t);
    let differs = false;
    const sameOrMore = (h: string, r: string, what: string, off?: () => string): void => {
      if (h === r) return;
      // spec 012 FR-187: a text that differs only by the value pass after a mask (as on main with that pass off) is checked the same way: it shows nothing main hides
      const byAfter = !!off && off() === r;
      assert.ok(shell || byAfter, `#1593 differential: ${what} as on main: ${where}`);
      differs = true;
      const cutAt = /\s+|\[redacted(?::[^\]\r\n]{1,128})?\]/;
      const shown = r.split(cutAt).join('\u0000');
      for (const p of h.split(cutAt)) assert.ok(p === '' || shown.includes(p), `#1593 differential (FR-184): ${what} shows nothing main hides: ${where}: ${JSON.stringify(p)}`);
    };
    // main's reading: the frozen window with the shared masks' shell readings off (with them off the shared masks are byte for byte main's); spec 012 FR-185: also with
    // the GitHub last pass off inside, then that pass once over the result, as the window does it (`maskLoose` only adds masks)
    // spec 012 FR-187 (review of PR 1872): the value pass after a mask runs with FR-185's pass in `maskLoose`; the reference is main plus FR-185's pass, so it is off here (`withoutAfterMask`)
    // spec 012 FR-190: and with the continuation step off (main has none; it is checked against this reading below)
    const ref = (f: () => string): string => withoutAfterMask(() => maskLoose(withoutLoose(() => withoutShell(() => withoutContinuation(f)))));
    // spec 012 FR-189 (issue #1940): the desk masks a token split by link or image markup first (the shared maskLinkSplitTokens); with that step off it reads every
    // text as before, so the checks below run with it off (byte for byte, or FR-184/185/187's differences only). test-safetext-links.ts checks the same texts with it
    // on: a text it changes shows nothing main hides, and any other text reads the same with it on and off.
    // spec 012 FR-190 (issue #1320): the continuation step is off here too, and checked on its own after these: with it on, a surface shows nothing it shows hidden with it off
    const run = <X,>(f: () => X): X => withoutLinkSplit(() => withoutContinuation(f));
    sameOrMore(run(() => S.maskRaw(t, red)), ref(() => R0.maskRaw(t, red)), 'maskRaw', () => run(() => withoutAfterMask(() => S.maskRaw(t, red))));
    sameOrMore(run(() => T.mask(t)), ref(() => RT.mask(t)), 'the wrapper mask', () => run(() => withoutAfterMask(() => T.mask(t))));
    // spec 012 FR-190: the continuation step on (link step off): nothing shown that the reading with it off hides, or the surface fails closed (as `contBoth` does on
    // a text with an open mask label that the two readings read differently); the excerpts uncut (a cut falls elsewhere when more is hidden)
    for (const [what, f, closed] of [['maskRaw', () => S.maskRaw(t, red), '']] as Array<[string, () => string, string]>) {
      const on = withoutLinkSplit(f), off = run(f);
      if (on === off || on === closed) continue;
      const cutAt = /\s+|\[redacted(?::[^\]\r\n]{1,128})?\]/, shown = off.split(cutAt).join('\u0000');
      for (const p of on.split(cutAt)) assert.ok(p === '' || shown.includes(p), `#1320 continuation differential: ${what} shows nothing the reading without the step hides: ${where}: ${JSON.stringify(p)}`);
    }
    if (differs) { cont++; continue; }
    same++;
  }
  ok(same >= 1500 && same + cont >= 2000 + shapes.length, `#1593 differential: ${same} texts byte-identical, ${cont} more changed by FR-184 that show nothing main hides (FR-189's link step off)`);
  // over the budget the head shows nothing where main showed a masked text (the intended change)
  ok(R0.maskRaw(over, red).length > 0 && S.maskRaw(over, red) === '', '#1593 over the budget: main showed a masked text, the head shows nothing');
}
console.log(`safetext: ${n} checks passed`);
