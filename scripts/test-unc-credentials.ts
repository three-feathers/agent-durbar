/**
 * Spec 012 FR-199 (T623, issue #2120): the password in the server part of a Windows network path (`\\user:password@host\share`) is hidden;
 * the lead, the user, the server, the share and the folders stay. The password is built at run time (no secret-looking literal here).
 * `npm run test:unc-credentials`.
 */
import * as assert from 'assert';
import { MASK_INPUT_MAX, _maskSourcesForTest, maskNoteText, maskOutgoing, maskSecretUrl, redact } from '../src/shared/redact';

const PW = 'pa' + 'ss' + 'W0rd' + '-x9Q'; // the made-up password; every piece of it is looked for in every output
const PW2 = 'se' + 'cr' + 'et@' + 'n3' + 'ar'; // one holding an `@`
const H = '[redacted]';

type Row = { name: string; text: (pw: string) => string; want: (pw: string) => string };
const BS = '\\';
const rows: Row[] = [
  { name: 'user and password', text: (p) => `${BS}${BS}bob:${p}@files.example.invalid${BS}share${BS}dir`, want: () => `${BS}${BS}bob:${H}@files.example.invalid${BS}share${BS}dir` },
  { name: 'with a port', text: (p) => `${BS}${BS}bob:${p}@files.example.invalid:445${BS}share`, want: () => `${BS}${BS}bob:${H}@files.example.invalid:445${BS}share` },
  { name: 'forward-slash lead', text: (p) => `//bob:${p}@files.example.invalid/share/dir`, want: () => `//bob:${H}@files.example.invalid/share/dir` },
  { name: 'JSON-doubled lead', text: (p) => JSON.stringify(`${BS}${BS}bob:${p}@files.example.invalid${BS}share`), want: () => JSON.stringify(`${BS}${BS}bob:`).slice(0, -1) + `${H}@files.example.invalid${BS}${BS}share"` },
  { name: 'double JSON lead', text: (p) => `"${BS}${BS}${BS}${BS}bob:${p}@files.example.invalid${BS}${BS}share"`, want: () => `"${BS}${BS}${BS}${BS}bob:${H}@files.example.invalid${BS}${BS}share"` },
  { name: 'inside double quotes', text: (p) => `net use "${BS}${BS}bob:${p}@files.example.invalid${BS}share" /persistent`, want: () => `net use "${BS}${BS}bob:${H}@files.example.invalid${BS}share" /persistent` },
  { name: 'inside single quotes', text: (p) => `'${BS}${BS}bob:${p}@files.example.invalid${BS}share'`, want: () => `'${BS}${BS}bob:${H}@files.example.invalid${BS}share'` },
  { name: 'at line start', text: (p) => `${BS}${BS}bob:${p}@files.example.invalid${BS}share\nnext line`, want: () => `${BS}${BS}bob:${H}@files.example.invalid${BS}share\nnext line` },
  { name: 'mid-text', text: (p) => `mounted at ${BS}${BS}bob:${p}@files.example.invalid${BS}share ok`, want: () => `mounted at ${BS}${BS}bob:${H}@files.example.invalid${BS}share ok` },
  { name: 'host only after the password', text: (p) => `${BS}${BS}bob:${p}@files.example.invalid`, want: () => `${BS}${BS}bob:${H}@files.example.invalid` },
  { name: 'password holding an at sign', text: () => `${BS}${BS}bob:${PW2}@files.example.invalid${BS}share`, want: () => `${BS}${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'three-backslash lead', text: (p) => `${BS}${BS}${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}${BS}bob:${H}@files.example.invalid${BS}share` },
];
const negatives: string[] = [
  `${BS}${BS}files.example.invalid${BS}share${BS}dir`, // plain
  `${BS}${BS}bob@files.example.invalid${BS}share`, // user, no password
  `${BS}${BS}files.example.invalid:445${BS}share`, // port only
  `//files.example.invalid/share/dir`,
  `${BS}${BS}files.example.invalid${BS}share${BS}notes@home:2026`, // an `@` and a colon in a folder
  `mail bob@example.invalid or see ${BS}${BS}files.example.invalid${BS}share`,
  `C:${BS}Users${BS}bob${BS}a:b@c`, // a drive path is no network path
];

/** The shipped rule, found by its own source and run alone (the mutants are copies of this with one change). */
const shipped = _maskSourcesForTest().find((s) => s.includes('{2,8}|') && s.includes('[^\\s\\\\/:@"\']{1,200}:)'));
assert.ok(shipped, 'the FR-199 rule is in HELD_PATTERNS (found by its source)');
const alone = (src: string, keepUser = true) => (t: string): string => t.replace(new RegExp(src, 'g'), (_m: string, keep: string) => (keepUser ? keep : '') + H);

/** Every check, each with its own message; `fn` is a mask under test. A mutant must fail one of them by name. */
function suite(fn: (t: string) => string, label: string): void {
  const at = (n: string): string => `${label}: ${n}`;
  for (const r of rows) assert.strictEqual(fn(r.text(PW)), r.want(PW), at(`table "${r.name}" hides only the password`));
  for (const n of negatives) assert.strictEqual(fn(n), n, at(`negative stays as written: ${n}`));
  // differential: no piece of the password (3 or more characters, any window) shows in any output
  for (const r of rows) {
    const pw = r.name.includes('at sign') ? PW2 : PW;
    const out = fn(r.text(pw));
    for (let i = 0; i + 3 <= pw.length; i++) for (let j = i + 3; j <= pw.length; j++) assert.ok(!out.includes(pw.slice(i, j)), at(`differential "${r.name}": no piece of the secret shows (${pw.slice(i, j).length} chars)`));
  }
  assert.ok(fn(rows[0].text(PW)).includes(`${BS}${BS}bob:`), at('the user stays'));
  assert.ok(fn(rows[0].text(PW)).includes(`files.example.invalid${BS}share${BS}dir`), at('server, share and folders stay'));
  assert.strictEqual(fn(`${BS}${BS}bob@files.example.invalid${BS}share`), `${BS}${BS}bob@files.example.invalid${BS}share`, at('a user without a password stays'));
  assert.ok(!fn(`//bob:${PW}@files.example.invalid/share`).includes('pa' + 'ss'), at('the forward-slash lead is read'));
}

suite(redact, 'redact');
suite(alone(shipped as string), 'the rule alone'); // the rule alone gives what redact gives on the table

// the other surfaces that call the same masks
for (const [name, f] of [
  ['maskOutgoing', (t: string) => maskOutgoing(t).text],
  ['maskNoteText', (t: string) => maskNoteText(t).text],
  ['maskSecretUrl', (t: string) => maskSecretUrl(t)],
] as Array<[string, (t: string) => string]>) {
  const out = f(`share ${BS}${BS}bob:${PW}@files.example.invalid${BS}share`);
  for (let i = 0; i + 4 <= PW.length; i++) assert.ok(!out.includes(PW.slice(i, i + 4)), `${name}: no piece of the password shows`);
  assert.ok(out.includes(`files.example.invalid${BS}share`), `${name}: the server and share stay`);
}

// an existing rule is untouched: the scheme form still hides user and password
assert.strictEqual(redact(`smb://bob:${PW}@files.example.invalid/share`), `smb://${H}@files.example.invalid/share`, 'smb:// form still hidden by its own rule');

// linear on a big input (loose limit): a run of backslashes, a run of colons and a long run of `@` without a host
for (const big of [BS.repeat(150000), BS.repeat(9) + "u:" + "x".repeat(50), (`${BS}${BS}u:` + 'a'.repeat(190)).repeat(1000), `${BS}${BS}u:` + '@'.repeat(MASK_INPUT_MAX * 2), `//` + 'u:'.repeat(60000)]) {
  const t0 = Date.now(); redact(big); assert.ok(Date.now() - t0 < 3000, 'a large input is read in linear time');
}

// mutants: each one fails the suite at its own named assert
const mut = (from: string, to: string) => (s: string): ((t: string) => string) => { assert.ok(s.includes(from), `mutation target present: ${from}`); return alone(s.replace(from, to)); };
const MUTANTS: Array<[string, (src: string) => (t: string) => string, RegExp]> = [
  ['rule not applied', () => (t) => t, /table "user and password"/],
  ['user hidden too', (s) => alone(s, false), /table "user and password"|the user stays/],
  ['stops at the first at sign', mut('/"\']{1,200}(?=@', '/@"\']{1,200}(?=@'), /password holding an at sign/],
  ['no forward-slash lead', mut('|\\/\\/)', ')'), /forward-slash lead|table "forward-slash lead"/],
  ['a lead of three backslashes needed', mut('\\\\{2,8}', '\\\\{3,8}'), /table "user and password"/],
  ['colon not needed', mut(':)[^', ':?)[^'), /negative stays as written|a user without a password/],
  ['password cut short', mut('{1,200}(?=@', '{1,3}(?=@'), /table "user and password"/],
  ['port form read as a password', mut('(?=@[^', '(?=[@:][^'), /negative stays as written|with a port|table/],
];
for (const [name, make, expect] of MUTANTS) {
  assert.notStrictEqual(make(shipped as string).toString(), '', name);
  let died = '';
  try { suite(make(shipped as string), name); } catch (e) { died = (e as Error).message; }
  assert.ok(died, `mutant "${name}" must fail the suite`);
  assert.ok(expect.test(died), `mutant "${name}" dies at its own assert, not elsewhere (got: ${died.slice(0, 160)})`);
}

console.log('unc credentials: ok');
