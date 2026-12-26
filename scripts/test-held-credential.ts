/**
 * Spec 120 T560 slice 4, review of PR 2419 round 2 (agreed by Ruben and Paco, FR-030): a held header value that is a known scheme and a credential (`Bearer`, `Basic`,
 * `Token`, any case; blanks or a colon; the credential) is held twice by the collectors `mcpSecretValues` and `copilotListValues` (`src/main/heldvalues.ts`): the whole
 * value and the credential alone (`credentialPart`). So the token is hidden when echoed alone, glued to the scheme or after a colon, and the scheme word stays readable.
 * Each MUTANT is a text replacement on the COMPILED `main/heldvalues.js` (a temporary file beside it) and must fail at its own named assert.
 * `npm run test:held-credential`. No credits, no Electron, no network. Token-like data is built at run time.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import * as realMask from '../src/main/heldvalues';
import { HELD_MARK, hideHeld } from '../src/main/heldvalues';

type Mask = typeof realMask;
const T = 'tk' + randomBytes(10).toString('hex');
const hidden = (values: readonly string[], text: string): string => hideHeld(text, values);

const checks: [string, (m: Mask) => void][] = [
  // the credential of a held `Bearer <token>` header is held next to the whole value
  ['credHeld', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { Authorization: 'Bearer ' + T } } } as never);
    assert.ok(v.includes(T) && v.includes('Bearer ' + T), 'credHeld');
  }],
  // the Copilot CLI list's collector does the same
  ['credCopilotHeld', (m) => assert.ok(m.copilotListValues([{ headers: { Authorization: 'Token ' + T } }]).includes(T), 'credCopilotHeld')],
  // the scheme word itself stays readable
  ['schemeReadable', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { Authorization: 'Bearer ' + T } } } as never);
    assert.strictEqual(hidden(v, 'send a Bearer header'), 'send a Bearer header', 'schemeReadable');
  }],
  // the token is hidden alone, glued to the scheme and after a colon
  ['credEchoHidden', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { Authorization: 'Bearer ' + T } } } as never);
    assert.deepStrictEqual(['got ' + T, 'Bearer' + T, 'Bearer: ' + T].map((t) => hidden(v, t)), ['got ' + HELD_MARK, 'Bearer' + HELD_MARK, 'Bearer: ' + HELD_MARK], 'credEchoHidden');
  }],
  // round 3 (Ruben): a reference (`${NAME}`, `$NAME`) is not a credential: not held, and the name stays readable elsewhere
  ['credRefSkipped', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { A: 'Bearer ${GITHUB_TOKEN}', B: 'Token $API_KEY' } } } as never);
    assert.ok(!v.includes('${GITHUB_TOKEN}') && !v.includes('$API_KEY') && v.includes('Bearer ${GITHUB_TOKEN}') && hidden(v, 'Set ${GITHUB_TOKEN} in .env') === 'Set ${GITHUB_TOKEN} in .env', 'credRefSkipped');
  }],
  // Paco's round-3 verdict: a credential of one plain word or under 8 characters is not held alone (it would hide inside other words); the whole value still is
  ['credShape', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { A: 'Basic auth', B: 'Bearer Password', C: 'Bearer tk12' } } } as never);
    assert.ok(!v.includes('auth') && !v.includes('Password') && !v.includes('tk12') && v.includes('Basic auth') && hidden(v, 'Use OAuth authentication') === 'Use OAuth authentication', 'credShape');
  }],
  // a value that is only a scheme word, or one with a credential under 4 characters, is not held at all (the word Bearer is never held)
  ['schemeOnlyNotHeld', (m) => {
    const a = m.mcpSecretValues({ s: { headers: { A: 'Bearer', B: 'Bearer ', C: 'Bearer ab', D: 'token: x' } } } as never);
    const b = m.copilotListValues([{ headers: { Authorization: 'Bearer ab' } }]);
    assert.deepStrictEqual([a, b], [[], []], 'schemeOnlyNotHeld');
  }],
  // any case
  ['credCaseless', (m) => assert.ok(m.mcpSecretValues({ s: { headers: { Authorization: 'BASIC ' + T } } } as never).includes(T), 'credCaseless')],
  // a colon after the scheme as configured
  ['credColon', (m) => assert.ok(m.mcpSecretValues({ s: { headers: { Authorization: 'basic: ' + T } } } as never).includes(T), 'credColon')],  // Paco's round-4 verdict: a scheme and a credential of 3 characters is not held at all
  ['schemeThreeNotHeld', (m) => assert.deepStrictEqual(m.mcpSecretValues({ s: { headers: { A: 'Bearer abc' } } } as never), [], 'schemeThreeNotHeld')],
  // Paco's round-4 verdict: one plain word in capitals is not held alone
  ['capsWordNotHeld', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { A: 'Bearer PASSWORDS' } } } as never);
    assert.ok(!v.includes('PASSWORDS') && v.includes('Bearer PASSWORDS'), 'capsWordNotHeld');
  }],
  // round 4 (Ruben and Paco): a letters-only credential is one plain word up to 20 characters, and held alone from 21
  ['lettersCap', (m) => {
    const w = (n: number): string => 'abcdefghijklmnopqrstuvwxyz'.slice(0, n);
    const v = m.mcpSecretValues({ s: { headers: { A: 'Bearer ' + w(19), B: 'Bearer ' + w(20), C: 'Bearer ' + w(21) } } } as never);
    assert.deepStrictEqual([w(19), w(20), w(21)].map((c) => v.includes(c)), [false, false, true], 'lettersCap');
  }],
  // Ruben's round-4 delta: a value that only starts with a scheme word (no blank or colon after it) is held as on main, in both collectors
  ['schemeWordStartHeld', (m) => {
    const h = { A: 'token123', B: 'Token1', C: 'tokens', D: 'basic-1' };
    const a = m.mcpSecretValues({ s: { headers: h } } as never);
    const b = m.copilotListValues([{ headers: { 'X-Api-Key': 'token123', Authorization: 'Token1' } }]);
    assert.ok(Object.values(h).every((x) => a.includes(x)) && b.includes('token123') && b.includes('Token1'), 'schemeWordStartHeld');
  }],
  // Ruben's round-4 delta: the credential is held alone from 8 characters
  ['credEightHeld', (m) => {
    const v = m.mcpSecretValues({ s: { headers: { A: 'Bearer Ab345678', B: 'Bearer Ab34567' } } } as never);
    assert.deepStrictEqual([v.includes('Ab345678'), v.includes('Ab34567')], [true, false], 'credEightHeld');
  }],
  // Ruben's round-4 delta: the Copilot list skips a scheme word only for the header that holds it, not for an env value of the same name
  ['copilotEnvKept', (m) => assert.ok(m.copilotListValues([{ env: { API_TOKEN: 'Basic' }, headers: { API_TOKEN: 'Bearer ' + T } }]).includes('Basic'), 'copilotEnvKept')],
];

const FILE = path.join(__dirname, '..', 'src', 'main', 'heldvalues.js');
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  { name: 'credDropped', from: '!schemeOnly(v)) {\n                out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c);', to: '!schemeOnly(v)) {\n                out.add(v);', dies: 'credHeld' },
  { name: 'credCopilotDropped', from: ': undefined;\n            if (c)\n                out.add(c);', to: ': undefined;\n            if (false)\n                out.add(c);', dies: 'credCopilotHeld' },
  { name: 'credNotHeld', from: "return c && c.length >= 8 && !(PLAIN_LETTERS.test(c) && c.length <= PLAIN_LETTERS_MAX) && !exports.NEVER_SECRET.test(c) && !REFERENCE.test(c) ? c : undefined;", to: 'return undefined;', dies: 'credHeld' },
  { name: 'schemeHidden', from: '!schemeOnly(v)) {\n                out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c);', to: "!schemeOnly(v)) {\n                out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c), out.add(v.slice(0, v.length - c.length).replace(/[\\s:]+$/, ''));", dies: 'schemeReadable' },
  { name: 'refHeld', from: ' && !REFERENCE.test(c) ? c : undefined;', to: ' ? c : undefined;', dies: 'credRefSkipped' },
  { name: 'shapeDropped', from: 'c.length >= 8 && !(PLAIN_LETTERS.test(c) && c.length <= PLAIN_LETTERS_MAX) && ', to: 'c.length >= 4 && ', dies: 'credShape' },
  { name: 'schemeOnlyHeld', from: "v.length >= 4 && !schemeOnly(v)) {", to: 'v.length >= 4) {', dies: 'schemeOnlyNotHeld' },
  { name: 'schemeOnlyHeldCopilot', from: '&& schemeOnly(v))\n                continue;', to: '&& false)\n                continue;', dies: 'schemeOnlyNotHeld' },
  { name: 'caseSensitive', from: ')(\\S[\\s\\S]*?)\\s*$/i;', to: ')(\\S[\\s\\S]*?)\\s*$/;', dies: 'credCaseless' },
  { name: 'noColon', from: '(?:\\s*:\\s*|\\s+)(\\S', to: '(?:\\s+)(\\S', dies: 'credColon' },
  { name: 'schemeTwo', from: '\\S{0,3})?\\s*$/i;', to: '\\S{0,2})?\\s*$/i;', dies: 'schemeThreeNotHeld' },
  { name: 'capsDropped', from: 'const PLAIN_LETTERS = /^(?:[A-Za-z][a-z]*|[A-Z]+)$/;', to: 'const PLAIN_LETTERS = /^(?:[A-Za-z][a-z]*)$/;', dies: 'capsWordNotHeld' },
  { name: 'capBelow', from: 'c.length <= PLAIN_LETTERS_MAX', to: 'c.length < PLAIN_LETTERS_MAX', dies: 'lettersCap' },
  { name: 'capDropped', from: '!(PLAIN_LETTERS.test(c) && c.length <= PLAIN_LETTERS_MAX)', to: '!PLAIN_LETTERS.test(c)', dies: 'lettersCap' },
  { name: 'schemeNoSeparator', from: '(?:(?:\\s*:\\s*|\\s+)\\S{0,3})?', to: '(?:\\s*:?\\s*\\S{0,3})?', dies: 'schemeWordStartHeld' },
  { name: 'credTwelve', from: 'c.length >= 8 && !(', to: 'c.length >= 12 && !(', dies: 'credEightHeld' },
  { name: 'copilotSameValueDropped', from: 'm.headers[k] === v && ', to: '', dies: 'copilotEnvKept' },
];

function firstFailure(m: Mask): string | undefined {
  for (const [name, fn] of checks) {
    try { fn(m); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw new Error(`check ${name} threw ${e instanceof Error ? e.name : typeof e}, not an assertion`);
      const said = String(e.message).split(/[\s:]/)[0];
      if (said !== name) throw new Error(`check ${name} failed with another message: ${said}`);
      return name;
    }
  }
  return undefined;
}

for (const [, fn] of checks) fn(realMask);
const text = fs.readFileSync(FILE, 'utf8');
let killed = 0;
for (const m of mutants) {
  assert.strictEqual(text.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in heldvalues.js exactly once`);
  const out = text.split(m.from).join(m.to);
  const file = FILE.replace(/\.js$/, `.mutant-${process.pid}.js`);
  fs.writeFileSync(file, out);
  try {
    delete require.cache[file];
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mm = require(file) as Mask;
    assert.deepStrictEqual(mm.mcpSecretValues({ s: { env: { K: 'plainvalue1' } } } as never), ['plainvalue1'], `mutant ${m.name}: runs`);
    const died = firstFailure(mm);
    assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
    killed++;
  } finally { fs.rmSync(file, { force: true }); delete require.cache[file]; }
}
assert.strictEqual(checks.length, 15);
assert.strictEqual(killed, 17);
console.log(`test-held-credential: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
