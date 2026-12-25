/**
 * Spec 120 T560 slice 4, review of PR 2419 round 2 (agreed by Ruben and Paco, FR-030): a held header value that is a known scheme and a credential (`Bearer`, `Basic`,
 * `Token`, any case; blanks or a colon; the credential) is held twice by the collectors `mcpSecretValues` and `copilotListValues` (`src/main/mcpmask.ts`): the whole
 * value and the credential alone (`credentialPart`). So the token is hidden when echoed alone, glued to the scheme or after a colon, and the scheme word stays readable.
 * Each MUTANT is a text replacement on the COMPILED `main/mcpmask.js` (a temporary file beside it) and must fail at its own named assert.
 * `npm run test:held-credential`. No credits, no Electron, no network. Token-like data is built at run time.
 */
import assert from 'assert';
import fs from 'fs';
import path from 'path';
import { randomBytes } from 'crypto';
import * as realMask from '../src/main/mcpmask';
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
  ['credColon', (m) => assert.ok(m.mcpSecretValues({ s: { headers: { Authorization: 'basic: ' + T } } } as never).includes(T), 'credColon')],
];

const FILE = path.join(__dirname, '..', 'src', 'main', 'mcpmask.js');
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  { name: 'credDropped', from: 'out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c);', to: 'out.add(v);', dies: 'credHeld' },
  { name: 'credCopilotDropped', from: 'if (c)\n                out.add(c);', to: 'if (false)\n                out.add(c);', dies: 'credCopilotHeld' },
  { name: 'credNotHeld', from: "return c && c.length >= 8 && !PLAIN_LETTERS.test(c) && !heldvalues_1.NEVER_SECRET.test(c) && !REFERENCE.test(c) ? c : undefined;", to: 'return undefined;', dies: 'credHeld' },
  { name: 'schemeHidden', from: 'out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c);', to: "out.add(v);\n                const c = credentialPart(v);\n                if (c)\n                    out.add(c), out.add(v.slice(0, v.length - c.length).replace(/[\\s:]+$/, ''));", dies: 'schemeReadable' },
  { name: 'refHeld', from: ' && !REFERENCE.test(c) ? c : undefined;', to: ' ? c : undefined;', dies: 'credRefSkipped' },
  { name: 'shapeDropped', from: 'c.length >= 8 && !PLAIN_LETTERS.test(c) && ', to: 'c.length >= 4 && ', dies: 'credShape' },
  { name: 'schemeOnlyHeld', from: "v.length >= 4 && !schemeOnly(v)) {", to: 'v.length >= 4) {', dies: 'schemeOnlyNotHeld' },
  { name: 'schemeOnlyHeldCopilot', from: '&& schemeOnly(v))\n                continue;', to: '&& false)\n                continue;', dies: 'schemeOnlyNotHeld' },
  { name: 'caseSensitive', from: ')(\\S[\\s\\S]*?)\\s*$/i;', to: ')(\\S[\\s\\S]*?)\\s*$/;', dies: 'credCaseless' },
  { name: 'noColon', from: '(?:\\s*:\\s*|\\s+)', to: '(?:\\s+)', dies: 'credColon' },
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
  assert.strictEqual(text.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in mcpmask.js exactly once`);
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
assert.strictEqual(checks.length, 9);
assert.strictEqual(killed, 10);
console.log(`test-held-credential: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
