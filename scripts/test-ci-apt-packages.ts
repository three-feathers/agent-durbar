/**
 * Guard (spec 008 FR-501, T667, issue #1781): every OS package installed with apt under .github/, scripts/ or package.json is listed, with its reason, in the table under
 * "## CI apt packages" in docs/development.md, and every listed package is still installed somewhere. A new `apt-get install` (or any
 * `dpkg -i`) in .github/ fails here until the table is edited, so it is a reviewed change (the workflows are CODEOWNERS-protected).
 * Read by lines, CRLF-safe, no YAML dependency, no network. Mutants run on copies and each must fail at its own labelled assert.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..', '..');
const read = (p: string): string => fs.readFileSync(p, 'utf8').replace(/\r\n/g, '\n');

/** All files under a directory that can hold a shell step: workflows, composite actions, scripts. */
function githubFiles(dir: string): string[] {
  const out: string[] = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...githubFiles(p));
    else if (/\.(ya?ml|sh|bash|js|ts|mjs|cjs|py|ps1)$/.test(e.name)) out.push(p);
  }
  return out;
}

export interface AptUse { packages: string[]; raw: string }
/** The apt installs and dpkg installs in one file's text (comment lines skipped; a trailing `\` joins the next line). A quoted or `$`/backtick token is kept as written, so it is never a listed package and is reported. */
export function aptUses(text: string): AptUse[] {
  const joined = text.replace(/\r\n/g, '\n').replace(/\\\n\s*/g, ' ');
  const uses: AptUse[] = [];
  for (const line of joined.split('\n')) {
    if (/^\s*(#|\/\/|\*)/.test(line)) continue;
    // each command segment: split on && || ; |
    for (const seg of line.split(/&&|\|\||;|\|/)) {
      const m = /\b(?:apt-get|apt|aptitude)\b(.*)\binstall\b(.*)$/.exec(seg);
      if (m) {
        const pk = m[2].trim().split(/\s+/).filter((t) => t && !t.startsWith('-')).map((t) => t.replace(/[=].*$/, ''));
        uses.push({ packages: pk.length ? pk : ['<none parsed>'], raw: seg.trim() });
      } else if (/\bdpkg\b.*(?:\s-i\b|--install)/.test(seg)) uses.push({ packages: ['<dpkg -i>'], raw: seg.trim() });
    }
  }
  return uses;
}

/** The package names in the docs table under "## CI apt packages". */
export function listedPackages(doc: string): string[] {
  const m = /^## CI apt packages\s*$([\s\S]*?)(?=^## |(?![\s\S]))/m.exec(doc.replace(/\r\n/g, '\n'));
  if (!m) return [];
  return m[1].split('\n').map((l) => /^\|\s*`([a-z0-9][a-z0-9+.-]*)`\s*\|/.exec(l)).filter((x): x is RegExpExecArray => !!x).map((x) => x[1]);
}

/** Packages installed but not listed, and listed but not installed anywhere. */
export function aptProblems(files: Record<string, string>, listed: string[]): string[] {
  const used = new Set<string>();
  const bad: string[] = [];
  for (const [f, text] of Object.entries(files)) {
    for (const u of aptUses(text)) for (const p of u.packages) {
      used.add(p);
      if (!listed.includes(p)) bad.push(`${f}: "${p}" is installed by "${u.raw}" but is not in the docs/development.md table "CI apt packages"`);
    }
  }
  for (const p of listed) if (!used.has(p)) bad.push(`"${p}" is listed in the "CI apt packages" table but no workflow installs it`);
  return bad;
}

// What is scanned: .github/ (workflows, composite actions, helper scripts), scripts/ (the workflows call about 100 of them) and package.json
// (npm scripts). The one exclusion is this file: it names apt-get in its own test strings.
const SELF = 'scripts/test-ci-apt-packages.ts';
const files: Record<string, string> = {};
/** A mutant copy another suite writes next to its file for a moment while `npm test` runs in parallel (`ui-suite.mutant-<pid>.js`): not a CI file, and it may vanish between the listing and the read. */
export const transientCopy = (rel: string): boolean => /\.mutant-\d+\.[a-z]+$/.test(rel);
/** Reads each listed file into `files` (keyed by its repo path), skipping this file, a transient mutant copy and a file gone before the read (`ENOENT`); any other read error is thrown. */
export function readScanned(paths: string[], readFile: (p: string) => string, files: Record<string, string>): void {
  for (const p of paths) {
    const rel = path.relative(ROOT, p).replace(/\\/g, '/');
    if (rel === SELF || transientCopy(rel)) continue;
    try { files[rel] = readFile(p); } catch (e) { if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e; }
  }
}
for (const dir of ['.github', 'scripts']) readScanned(githubFiles(path.join(ROOT, dir)), read, files);
assert.ok(transientCopy('scripts/ui-suite.mutant-4770.js'), 'transientCopy: another suite\'s pid-named mutant copy is skipped');
assert.ok(!transientCopy('scripts/ui-suite.js') && !transientCopy('scripts/mutant-helper.js') && !transientCopy('scripts/ui-suite.mutant-x.js'), 'transientCopy: a real file is kept (no pid, or not a mutant copy)');
{
  const err = (code: string) => Object.assign(new Error(code), { code });
  const at = (n: string) => path.join(ROOT, 'scripts', n);
  const got: Record<string, string> = {};
  assert.doesNotThrow(() => readScanned([at('a.js'), at('gone.js'), at('b.js')], (p) => { if (p.endsWith('gone.js')) throw err('ENOENT'); return 'x'; }, got), 'readScanned: a file gone before the read (ENOENT) does not fail the guard');
  assert.deepStrictEqual(Object.keys(got).sort(), ['scripts/a.js', 'scripts/b.js'], 'readScanned: a file gone before the read (ENOENT) is skipped, the rest are read');
  assert.throws(() => readScanned([at('locked.js')], () => { throw err('EACCES'); }, {}), /EACCES/, 'readScanned: any other read error (EACCES) fails the guard');
}
files['package.json'] = read(path.join(ROOT, 'package.json'));
const doc = read(path.join(ROOT, 'docs', 'development.md'));
const listed = listedPackages(doc);

// loud on a no-op: the guard must see the real installs and the real table
const total = Object.values(files).reduce((n, t) => n + aptUses(t).length, 0);
assert.ok(total >= 8, `the guard sees the apt install steps (found ${total}, expected at least 8)`);
for (const p of ['xvfb', 'bubblewrap', 'socat', 'libfuse2t64', 'libfuse2']) assert.ok(listed.includes(p), `the docs table lists ${p} (listed: ${listed.join(', ')})`);
assert.deepStrictEqual(aptProblems(files, listed), [], 'every apt package installed under .github/, scripts/ or package.json is in the docs table, and every listed package is installed');

// parser cases
assert.deepStrictEqual(aptUses('run: sudo apt-get update && sudo apt-get install -y --no-install-recommends bubblewrap socat')[0].packages, ['bubblewrap', 'socat'], 'two packages after flags');
assert.deepStrictEqual(aptUses('sudo apt-get install -y xvfb libfuse2t64 || sudo apt-get install -y xvfb libfuse2').flatMap((u) => u.packages), ['xvfb', 'libfuse2t64', 'xvfb', 'libfuse2'], 'both sides of ||');
assert.deepStrictEqual(aptUses('sudo apt-get install -y \\\n  xvfb \\\n  curl').flatMap((u) => u.packages), ['xvfb', 'curl'], 'a backslash continuation joins');
assert.deepStrictEqual(aptUses('sudo apt-get install -y xvfb "evilpkg" $X').flatMap((u) => u.packages), ['xvfb', '"evilpkg"', '$X'], 'quoted and variable tokens are kept, not dropped');
assert.deepStrictEqual(aptUses('# sudo apt-get install -y evil').length, 0, 'a comment is not an install');
assert.deepStrictEqual(aptUses('sudo apt-get install -y xvfb=2:21.1.12-1').flatMap((u) => u.packages), ['xvfb'], 'a pinned version still names the package');

// mutants on ci.yml (real file), each caught at its own assert
const ci = files['.github/workflows/ci.yml'];
assert.ok(ci && aptUses(ci).length > 0, 'ci.yml has an apt install');
const swap = (from: string, to: string): string => { assert.strictEqual(ci.split(from).length - 1 >= 1, true, `mutant anchor: ${from}`); return ci.replace(from, () => to); };
const withFile = (text: string): Record<string, string> => ({ ...files, '.github/workflows/ci.yml': text });
const caught = (name: string, f: Record<string, string>, l: string[], needle: string): void => {
  const p = aptProblems(f, l);
  assert.ok(p.some((x) => x.includes(needle)), `mutant is caught: ${name} (got: ${p.join(' | ') || 'nothing'})`);
};
caught('a new package in an existing step', withFile(swap('apt-get install -y xvfb', 'apt-get install -y xvfb netcat-openbsd')), listed, 'is installed by');
caught('a new package on a new line', withFile(ci + '\n      - run: sudo apt-get install -y evilpkg\n'), listed, '"evilpkg" is installed');
caught('dpkg -i of a downloaded file', withFile(ci + '\n      - run: sudo dpkg -i x.deb\n'), listed, '<dpkg -i>');
caught('a quoted package token', withFile(swap('apt-get install -y xvfb', 'apt-get install -y xvfb "evilpkg"')), listed, '""evilpkg"" is installed');
caught('a $-variable package token', withFile(swap('apt-get install -y xvfb', 'apt-get install -y xvfb $EXTRA_PKG')), listed, '"$EXTRA_PKG" is installed');
caught('a single-quoted package token', withFile(swap('apt-get install -y xvfb', "apt-get install -y xvfb 'evilpkg'")), listed, "\"'evilpkg'\" is installed");
caught('an apt install added to a scripts/ file', { ...files, 'scripts/ci-stats.js': files['scripts/ci-stats.js'] + "\nsudo apt-get install -y evilpkg\n" }, listed, 'scripts/ci-stats.js: "evilpkg" is installed');
caught('an apt install added to an npm script', { ...files, 'package.json': files['package.json'].replace('"scripts": {', '"scripts": {\n    "x": "sudo apt install evilpkg ",') }, listed, 'package.json: "evilpkg" is installed');
assert.ok(files['scripts/ci-stats.js'] && files['scripts/run-tests.js'], 'scripts/ is scanned (the mutants above would pass as no-ops otherwise)');
caught('a stale table entry', files, [...listed, 'oldpkg'], '"oldpkg" is listed');
caught('a table without xvfb', files, listed.filter((p) => p !== 'xvfb'), '"xvfb" is installed');
caught('an empty table (heading gone)', files, listedPackages(doc.replace('## CI apt packages', '## Something else')), 'is installed by');
// the same on CRLF copies (Windows checkouts)
const crlf = (s: string): string => s.replace(/\n/g, '\r\n');
const crlfFiles: Record<string, string> = {};
for (const [k, v] of Object.entries(files)) crlfFiles[k] = crlf(v);
assert.deepStrictEqual(aptProblems(crlfFiles, listedPackages(crlf(doc))), [], 'CRLF copies of the workflows and the doc pass');
caught('CRLF: a quoted package token', { ...crlfFiles, '.github/workflows/ci.yml': crlf(swap('apt-get install -y xvfb', 'apt-get install -y xvfb "evilpkg"')) }, listedPackages(crlf(doc)), '""evilpkg"" is installed');
caught('CRLF: a new package', { ...crlfFiles, '.github/workflows/ci.yml': crlf(swap('apt-get install -y xvfb', 'apt-get install -y xvfb netcat-openbsd')) }, listedPackages(crlf(doc)), 'is installed by');
console.log(`test:ciaptpackages ok: ${total} apt install step(s), ${listed.length} listed package(s)`);
