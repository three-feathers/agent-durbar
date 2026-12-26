/**
 * Spec 120 T560 slice 4, Ruben's review of PR 2415 (finding 1): `TERMINAL` (`src/renderer/mdplain.js`, the one definition of terminal sequences, read by
 * `stripTerminal`, `liveact.js`, `mcpwords.js` and `mcptoolsop.ts`) is linear: each sequence's body stops at the next opener of its own kind, so a run of
 * openers is not scanned to the end from each one (`'\x9d' x 4096` took about 0.1 s of CPU per text). Checks:
 * - `sameAsBefore`: the old and the new `TERMINAL` give the same `stripTerminal` output over a corpus of real sequences and 20,000 random texts with at most one `\x9d`
 *   (the one input class that changes is a C1 OSC whose body holds another `\x9d`, pinned by `oscStopsAtOsc`);
 * - `oscStopsAtOsc`: a C1 OSC ends before the next `\x9d` (`\x9d a \x9d b BEL` keeps `\x9d a`);
 * - `dcsStopsAtDcs`: a C1 DCS, SOS, PM or APC body ends at the next of them (sticky match from 0 of `\x90 a \x98 b` is 2 characters long).
 * Structural pins, no timing. Each MUTANT is a text replacement on mdplain.js (a temporary copy in the temp folder) and must fail at its own named check.
 * `npm run test:terminal-linear`. No credits, no Electron, no network.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';

interface Md { TERMINAL: RegExp; stripTerminal(t: unknown): string }
const SRC = path.join(__dirname, '..', '..', 'src', 'renderer', 'mdplain.js');
/** the definition before the fix (v0.1.44), for the equivalence check */
const OLD = /\x1b\[[0-?]*[ -\/]*[@-~]?|\x9b[0-?]+[ -\/]*[@-~]|\x1b\][^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)?|\x9d[^\x07\x1b\x9c]*(?:\x07|\x1b\\|\x9c)|(?:\x1b[P^_X]|[\x90\x98\x9e\x9f])[^\x1b\x9c]*(?:\x1b\\|\x9c)?|\x1b[ -\/]*[0-~]?/g;

const CORPUS = [
  'plain text', '\x1b[0m', '\x1b[1;31mred\x1b[0m', '\x1b[38;5;208mx', '\x1b[2K\x1b[1G', '\x1b[?25l\x1b[?25h', '\x1b]0;title\x07rest', '\x1b]8;;https://e.x\x1b\\link\x1b]8;;\x1b\\',
  '\x1b]2;t\x9cafter', '\x9d0;title\x07rest', '\x9d8;;u\x1b\\l', '\x9dno end', '\x9b31mred', '\x9b1;2H', '\x9b12', '\x1bPq#0;2;0;0;0\x1b\\', '\x90data\x9cafter', '\x98sos\x9c',
  '\x9epm\x1b\\x', '\x9fapc', '\x1b_apc\x1b\\', '\x1b^pm\x9c', '\x1bXsos', '\x1b(B', '\x1b)0', '\x1b7\x1b8', '\x1bc', '\x1b', 'a\x1b', '\x1b[', '\x1b[0', '\x1b]', '\x1b]unterminated',
  '\x90a\x98b\x9e c\x9fd\x9c e', '\x1bPa\x90b\x1b\\', '\x90 \x9d x \x07', '\x9b\x9b31m', '\x1b[0m\x9d0;t\x07\x90q\x9c\x9b1m', 'mixed \x1b[1mbold\x1b[22m and \x1b]0;t\x07 done',
];
const ALPHA = ['a', 'b', '0', '1', ';', '[', ']', '\\', 'm', 'P', '_', '\x1b', '\x07', '\x9c', '\x9b', '\x90', '\x98', '\x9e', '\x9f', ' ', '?', '(', 'B'];

// #2421: one new file per load, in a folder named by its real path. `require` caches a module under its real path, and on macOS the temp folder is behind a link
// (`/var` is `/private/var`), so a cache delete by the linked name missed and every "mutant" load returned the original. Each load proves it read the text written.
const LOAD_DIR = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-mdplain-mutant-')));
let loads = 0;
function load(text: string): Md {
  const file = path.join(LOAD_DIR, `m${loads++}.js`);
  const mark = `__durbarLoad${loads}`;
  fs.writeFileSync(file, `${text}\nmodule.exports.${mark} = true;\n`);
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const md = require(file) as Md & Record<string, unknown>;
    assert.strictEqual(md[mark], true, `load: ${path.basename(file)} is the module just written`);
    return md;
  } finally { delete require.cache[file]; fs.rmSync(file, { force: true }); } // `file` is a real path: the key `require` used
}
process.on('exit', () => fs.rmSync(LOAD_DIR, { recursive: true, force: true }));

const checks: [string, (md: Md) => void][] = [
  ['sameAsBefore', (md) => {
    let seed = 7;
    const rnd = (n: number): number => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
    const texts = [...CORPUS];
    for (let i = 0; i < 20000; i++) {
      let t = '';
      const n = 1 + rnd(14);
      for (let k = 0; k < n; k++) t += ALPHA[rnd(ALPHA.length)];
      if (rnd(3) === 0) { const at = rnd(t.length + 1); t = t.slice(0, at) + '\x9d' + t.slice(at); } // at most one \x9d
      texts.push(t);
    }
    const diff = texts.find((t) => md.stripTerminal(t) !== t.replace(OLD, ''));
    assert.strictEqual(diff, undefined, `sameAsBefore: ${JSON.stringify(diff)}`);
  }],
  ['oscStopsAtOsc', (md) => assert.strictEqual(md.stripTerminal('\x9da\x9db\x07c'), '\x9dac', 'oscStopsAtOsc')],
  ['dcsStopsAtDcs', (md) => {
    const re = new RegExp(md.TERMINAL.source, 'y');
    re.lastIndex = 0;
    assert.strictEqual(re.exec('\x90a\x98b')?.[0].length, 2, 'dcsStopsAtDcs');
  }],
];

const NEW_OSC = '\\x9d[^\\x07\\x1b\\x9c\\x9d]*(?:\\x07|\\x1b\\\\|\\x9c)';
const NEW_DCS = '[\\x90\\x98\\x9e\\x9f][^\\x1b\\x9c\\x90\\x98\\x9e\\x9f]*(?:\\x1b\\\\|\\x9c)?';
const mutants: { name: string; from: string; to: string; dies: string }[] = [
  // a C1 DCS without its terminator: `\x90 data \x9c` leaves the `\x9c` (the equivalence check bites)
  { name: 'dcsNoTerminator', from: NEW_DCS, to: '[\\x90\\x98\\x9e\\x9f][^\\x1b\\x9c\\x90\\x98\\x9e\\x9f]*', dies: 'sameAsBefore' },
  // the old C1 OSC body (takes more \x9d: quadratic on a run of them)
  { name: 'oscBodyOld', from: NEW_OSC, to: '\\x9d[^\\x07\\x1b\\x9c]*(?:\\x07|\\x1b\\\\|\\x9c)', dies: 'oscStopsAtOsc' },
  // the old C1 DCS body (takes the other openers: a run of them scanned to the end from each one in a sticky search)
  { name: 'dcsBodyOld', from: NEW_DCS, to: '[\\x90\\x98\\x9e\\x9f][^\\x1b\\x9c]*(?:\\x1b\\\\|\\x9c)?', dies: 'dcsStopsAtDcs' },
];

function firstFailure(md: Md): string | undefined {
  for (const [name, fn] of checks) {
    try { fn(md); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw new Error(`check ${name} threw ${e instanceof Error ? e.name : typeof e}, not an assertion`);
      const said = String(e.message).split(/[\s:]/)[0];
      if (said !== name) throw new Error(`check ${name} failed with another message: ${said}`);
      return name;
    }
  }
  return undefined;
}

const text = fs.readFileSync(SRC, 'utf8');
for (const [, fn] of checks) fn(load(text));
let killed = 0;
for (const m of mutants) {
  assert.strictEqual(text.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in mdplain.js exactly once`);
  const md = load(text.split(m.from).join(m.to));
  assert.strictEqual(md.stripTerminal('plain \x1b[1mtext'), 'plain text', `mutant ${m.name}: runs`);
  const died = firstFailure(md);
  assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
  killed++;
}
assert.strictEqual(checks.length, 3);
assert.strictEqual(killed, 3);
console.log(`test-terminal-linear: ${checks.length} checks passed, ${killed} mutants killed, each at its own check`);
