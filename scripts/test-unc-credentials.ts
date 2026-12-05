/**
 * Spec 012 FR-199 (T624, issue #2120): the password in the server part of a Windows network path (`\\user:password@host\share`) is hidden;
 * the lead, the user, the server, the share and the folders stay. The password is built at run time (no secret-looking literal here).
 * `npm run test:unc-credentials`.
 */
import * as assert from 'assert';
import * as nodePath from 'path';
import { plainLinks } from '../src/adapters/vscodeChat';
import { maskWork } from '../src/main/convmask';
import { sanitizeActivityRow } from '../src/shared/activity';
import { createReadToolHandlers } from '../src/main/mcp/readtools';
import { grantScope } from '../src/adapters/permissions';
import { MASK_INPUT_MAX, _maskSourcesForTest, maskNoteText, maskOutgoing, maskSecretUrl, redact, createDebugSink, hiddenCanHide, _liveHeadsForTest } from '../src/shared/redact';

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
  { name: 'at sign at the end', text: (p) => `${BS}${BS}bob:${p}@`, want: () => `${BS}${BS}bob:${H}@` },
  { name: 'at sign then a blank', text: (p) => `${BS}${BS}bob:${p}@ next`, want: () => `${BS}${BS}bob:${H}@ next` },
  { name: 'at sign then a quote', text: (p) => `${BS}${BS}bob:${p}@"h"`, want: () => `${BS}${BS}bob:${H}@"h"` },
  { name: 'at sign then a backslash', text: (p) => `${BS}${BS}bob:${p}@${BS}share`, want: () => `${BS}${BS}bob:${H}@${BS}share` },
  { name: 'at sign then a slash', text: (p) => `//bob:${p}@/share`, want: () => `//bob:${H}@/share` },
  { name: 'empty user', text: (p) => `${BS}${BS}:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}:${H}@files.example.invalid${BS}share` },
  { name: 'mixed lead backslash-slash', text: (p) => `${BS}/bob:${p}@files.example.invalid/share`, want: () => `${BS}/bob:${H}@files.example.invalid/share` },
  { name: 'mixed lead slash-backslash', text: (p) => `/${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `/${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'long form UNC', text: (p) => `${BS}${BS}?${BS}UNC${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}?${BS}UNC${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'device form', text: (p) => `${BS}${BS}.${BS}UNC${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}.${BS}UNC${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'JSON-doubled long form', text: (p) => `${BS}${BS}${BS}${BS}?${BS}${BS}UNC${BS}${BS}bob:${p}@files.example.invalid${BS}${BS}share`, want: () => `${BS}${BS}${BS}${BS}?${BS}${BS}UNC${BS}${BS}bob:${H}@files.example.invalid${BS}${BS}share` },
  { name: 'JSON-doubled device form', text: (p) => `${BS}${BS}${BS}${BS}.${BS}${BS}UNC${BS}${BS}bob:${p}@files.example.invalid${BS}${BS}share`, want: () => `${BS}${BS}${BS}${BS}.${BS}${BS}UNC${BS}${BS}bob:${H}@files.example.invalid${BS}${BS}share` },
  { name: 'lower-case unc long form', text: (p) => `${BS}${BS}?${BS}unc${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}?${BS}unc${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'mixed-case unc device form', text: (p) => `${BS}${BS}.${BS}uNc${BS}bob:${p}@files.example.invalid${BS}share`, want: () => `${BS}${BS}.${BS}uNc${BS}bob:${H}@files.example.invalid${BS}share` },
  { name: 'JSON-escaped slash lead', text: (p) => `"${BS}/${BS}/bob:${p}@files.example.invalid${BS}/share"`, want: () => `"${BS}/${BS}/bob:${H}@files.example.invalid${BS}/share"` },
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
const shipped = _maskSourcesForTest().find((s) => s.includes('[Uu][Nn][Cc]') && s.includes('[^\\s\\\\/:@"\']{0,200}:)'));
const alone = (src: string, keepUser = true) => (t: string): string => t.replace(new RegExp(src, 'g'), (_m: string, keep: string) => (keepUser ? keep : '') + H);

/** Every check, each with its own message; `fn` is a mask under test. A mutant must fail one of them by name. */
function suite(fn: (t: string) => string, label: string): void {
  const at = (n: string): string => `${label}: ${n}`;
  for (const r of rows) assert.strictEqual(fn(r.text(PW)), r.want(PW), at(`table "${r.name}" hides only the password`));
  for (const n of negatives) assert.strictEqual(fn(n), n, at(`negative stays as written: ${n}`));
  // differential: no piece of the password (3 or more characters, any window) shows in any output
  for (const r of rows) {
    const pw = r.name.startsWith('password holding') ? PW2 : PW;
    const out = fn(r.text(pw));
    for (let i = 0; i + 3 <= pw.length; i++) for (let j = i + 3; j <= pw.length; j++) assert.ok(!out.includes(pw.slice(i, j)), at(`differential "${r.name}": no piece of the secret shows (${pw.slice(i, j).length} chars)`));
  }
  assert.ok(fn(rows[0].text(PW)).includes(`${BS}${BS}bob:`), at('the user stays'));
  assert.ok(fn(rows[0].text(PW)).includes(`files.example.invalid${BS}share${BS}dir`), at('server, share and folders stay'));
  assert.strictEqual(fn(`${BS}${BS}bob@files.example.invalid${BS}share`), `${BS}${BS}bob@files.example.invalid${BS}share`, at('a user without a password stays'));
  assert.ok(!fn(`//bob:${PW}@files.example.invalid/share`).includes('pa' + 'ss'), at('the forward-slash lead is read'));
}

// every behaviour check first, on every sink: deleting the rule fails a table row here, before the source finder below
const SINKS: Array<[string, (t: string) => string]> = [
  ['redact', redact],
  ['maskOutgoing', (t) => maskOutgoing(t).text],
  ['maskNoteText', (t) => maskNoteText(t).text],
  ['maskSecretUrl', (t) => maskSecretUrl(t)],
];
for (const [name, f] of SINKS) suite(f, name);
assert.ok(shipped, 'the FR-199 rule is in HELD_PATTERNS (found by its source)');
suite(alone(shipped as string), 'the rule alone'); // the rule alone gives what redact gives on the table

// the base-name helpers take the base name after the mask (issue #2120, review round 1): a server-root path holds its credential in its last part
const pending: Array<Promise<void>> = [];
{
  const roots = [`${BS}${BS}bob:${PW}@files.example.invalid`, `${BS}${BS}bob:${PW}@files.example.invalid${BS}`, `//bob:${PW}@files.example.invalid/`];
  const noPiece = (out: string, what: string): void => { for (let i = 0; i + 4 <= PW.length; i++) assert.ok(!out.includes(PW.slice(i, i + 4)), `${what}: no piece of the password shows`); };
  for (const root of roots) {
    const row = sanitizeActivityRow({ t: '2026-11-29T10:00:00Z', decision: 'denied', folder: root, path: root }, {});
    assert.ok(row, 'activity row is kept');
    noPiece(row!.folder, 'activity folder (base name)');
    assert.ok(row!.folder.includes('files.example.invalid'), 'activity folder: the server stays');
    noPiece(row!.path, 'activity path');
    const h = createReadToolHandlers({ folders: () => [{ workspace: root }], agents: () => [], floors: () => ({ floors: [] }), windowSim: () => false } as never);
    pending.push((h as unknown as Record<string, () => Promise<{ content: Array<{ text: string }> }>>).durbar_list_folders().then((r) => {
      const name = (JSON.parse(r.content[0].text).folders[0].name as string) ?? '';
      assert.ok(name.includes('files.example.invalid'), 'list_folders: the name is the base name');
      noPiece(name, 'list_folders name');
    }));
  }
  for (const [kind, req] of [['write', { kind: 'write', fileName: `${BS}${BS}bob:${PW}@files.example.invalid${BS}f.txt` }], ['read', { kind: 'read', path: `//bob:${PW}@files.example.invalid/f.txt` }]] as Array<[string, never]>) {
    const g = grantScope(req, { dirname: (f: string) => f.replace(/[\\/][^\\/]*$/, '') } as never);
    noPiece(g.label, `permission label (${kind})`);
    assert.ok(g.label.includes('files.example.invalid'), `permission label (${kind}): the server stays`);
  }
}

// the VS Code chat's link text and the profile editor's folder name and tooltip (review round 2)
{
  const noPiece = (out: string, what: string): void => { for (let i = 0; i + 4 <= PW.length; i++) assert.ok(!out.includes(PW.slice(i, i + 4)), `${what}: no piece of the password shows`); };
  for (const scheme of ['file', 'vscode-remote']) {
    const out = plainLinks(`Read [](${scheme}://bob:${PW}@files.example.invalid/)`);
    noPiece(out, `plainLinks ${scheme}`);
    assert.ok(out.startsWith('Read ') && out.includes('files.example.invalid'), `plainLinks ${scheme}: the server stays`);
  }
  assert.strictEqual(plainLinks('Read [](file:///a/b.ts), lines 1 to 20'), 'Read b.ts, lines 1 to 20', 'plainLinks: a plain file link reads as before');
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const PE = require(nodePath.join(__dirname, '..', '..', 'src', 'renderer', 'profileeditor.js')) as { maskWith: (r: unknown, p: string) => string; baseName: (p: string) => string; placeText: (f: unknown) => string };
  const root = `${BS}${BS}bob:${PW}@files.example.invalid`;
  noPiece(PE.baseName(PE.maskWith({ redact }, root)), 'profile editor base name');
  assert.ok(PE.baseName(PE.maskWith({ redact }, root)).includes('files.example.invalid'), 'profile editor: the server stays');
  noPiece(PE.maskWith({ redact }, root), 'profile editor tooltip');
  assert.strictEqual(PE.maskWith(null, root), '[not checked]', 'profile editor: without the redact module the path is not shown (fails closed)');
  assert.strictEqual(PE.maskWith({}, root), '[not checked]', 'profile editor: a module without redact fails closed too');
  assert.strictEqual(PE.maskWith({ redact }, ''), '', 'profile editor: an empty path stays empty');
  // behaviour in the page: the file run with a stub window that holds the real shared mask (what exports-shim.js gives the page); every place that shows a path
  {
    const peSrc = require('fs').readFileSync(nodePath.join(__dirname, '..', '..', 'src', 'renderer', 'profileeditor.js'), 'utf8') as string;
    const load = (win: Record<string, unknown>): Record<string, (...a: unknown[]) => unknown> => { win.document = {}; const ctx: Record<string, unknown> = { self: win }; require('vm').runInNewContext(peSrc, ctx); return (win.DurbarProfileEditor as Record<string, (...a: unknown[]) => unknown>); };
    const page = load({ DurbarRedact: { redact } });
    const f = { scope: 'folder', folder: root, path: root, id: 'f1' };
    const shows = (what: string, out: string): void => { noPiece(out, what); assert.ok(out.includes('files.example.invalid'), `${what}: the server stays`); };
    shows('page: placeText (the header line)', String(page.placeText(f)));
    const o = page.folderOption(f) as { text: string; title: string };
    shows('page: the folder option text', o.text);
    shows('page: the folder option tooltip', o.title);
    shows('page: the header tooltip (peSub.title)', String(page.headTitle(f)));
    const gone = load({});
    for (const out of [String(gone.placeText(f)), (gone.folderOption(f) as { text: string }).text, (gone.folderOption(f) as { title: string }).title, String(gone.headTitle(f))]) assert.ok(!out.includes('files.example.invalid') && !out.includes(PW), 'page: without the redact module no path is shown');
  }
  // the page's own wiring is read from the source: each place that shows a path goes through maskPath
  const src = require('fs').readFileSync(nodePath.join(__dirname, '..', '..', 'src', 'renderer', 'profileeditor.js'), 'utf8') as string;
  assert.ok(!/title=f\.path|baseName\(f\.(?:path|folder)\)/.test(src), 'profile editor: no place shows a path as written');
}

// the developer log (DURBAR_LOG): a record is JSON-encoded first, so the path reaches the mask with every backslash doubled (issue #2120, review of PR 2323)
{
  const lines: string[] = [];
  const sink = createDebugSink('unused.log', {}, (_f, data) => { lines.push(data); });
  const paths = [`${BS}${BS}bob:${PW}@files.example.invalid${BS}share`, `${BS}${BS}?${BS}UNC${BS}bob:${PW}@files.example.invalid${BS}share`, `${BS}${BS}.${BS}UNC${BS}bob:${PW}@files.example.invalid${BS}share`, `//bob:${PW}@files.example.invalid/share`];
  for (const path of paths) sink({ kind: 'mount', path });
  assert.strictEqual(lines.length, paths.length, 'the debug sink wrote one line per record');
  lines.forEach((l, k) => { for (let i = 0; i + 4 <= PW.length; i++) assert.ok(!l.includes(PW.slice(i, i + 4)), `debug sink row ${k}: no piece of the password shows`); assert.ok(l.includes('files.example.invalid'), `debug sink row ${k}: the server stays`); });
}

// hidden characters (zero-width) inside the user or the password are read through (the copy without them); inside the lead is a KNOWN GAP (FR-199)
{
  const ZW = '\u200b';
  const out1 = redact(`${BS}${BS}bo${ZW}b:${PW}@files.example.invalid${BS}share`), out2 = redact(`${BS}${BS}bob:${PW.slice(0, 4)}${ZW}${PW.slice(4)}@files.example.invalid${BS}share`);
  for (const [w, o] of [['user', out1], ['password', out2]] as Array<[string, string]>) for (let i = 0; i + 4 <= PW.length; i++) assert.ok(!o.includes(PW.slice(i, i + 4)), `a zero-width character inside the ${w}: no piece of the password shows`);
  // a hidden-character head costs linear time (loose limit; the lead is bounded to eight separators)
  for (const big of [(BS + ZW).repeat(100000), (BS + BS + ZW).repeat(66000), ('/' + ZW).repeat(100000)]) { const t0 = Date.now(); redact(big); assert.ok(Date.now() - t0 < 15000, 'separators with hidden characters are read in linear time'); }
}

// the live head of the rule (review of PR 2323): it fires where a credential can be, not on every path, so a path next to a hidden character stays on the fast path
{
  const ZWJ = '\u{1F468}\u200d\u{1F469}\u200d\u{1F467}';
  const fires = [`${BS}${BS}bob:pw@host`, `${BS}/bob:pw@h`, `//:pw@h`, `${BS}${BS}?${BS}UNC${BS}bob:pw@h`, `${BS}${BS}.${BS}UNC${BS}bob:pw@h`, `${BS}${BS}${BS}${BS}?${BS}${BS}UNC${BS}${BS}bob:pw@h`, `${BS}${BS}?${BS}unc${BS}bob:pw@h`, `${BS}${BS}.${BS}uNc${BS}bob:pw@h`, `${BS}${BS}bo\u200db:pw@h`];
  const quiet = [`C:${BS}${BS}Users${BS}${BS}x${BS}${BS}a.ts`, `${BS}${BS}srv${BS}share`, '// TODO', 'https://example.invalid/a', `see ${BS}${BS}srv${BS}share ${BS}${BS}other${BS}dir`];
  const headCheck = (re: RegExp, label: string): void => {
    for (const t of fires) assert.ok(re.test(t), `${label}: the live head fires on ${JSON.stringify(t)}`);
    for (const t of quiet) assert.ok(!re.test(t), `${label}: the live head stays off a path with no credential: ${JSON.stringify(t)}`);
  };
  const head = _liveHeadsForTest().find((a) => a.source.includes('[?.]'));
  assert.ok(head, 'the network path live head is listed');
  headCheck(head as RegExp, 'shipped');
  for (const t of quiet.filter((q) => !q.includes('://'))) assert.strictEqual(hiddenCanHide(`${ZWJ} ${t}`, [], {}), false, `a hidden character next to ${JSON.stringify(t)} stays on the fast path`);
  for (const t of fires) assert.strictEqual(hiddenCanHide(`${ZWJ} ${t}`, [], {}), true, `a hidden character next to ${JSON.stringify(t)} takes the slow path`);
  // the 4,000-character message with one escaped path and one joined emoji: work units stay what they were on main (the old wide head cost more, and the 25k budget is close)
  const msg = (`ok `.repeat(500) + ` C:${BS}${BS}Users${BS}${BS}x${BS}${BS}a.ts ${ZWJ} ` + 'fine '.repeat(400)).slice(0, 4000);
  assert.ok(maskWork(msg, hiddenCanHide(msg, [], {})) < 9000, 'the 4,000-character message with an escaped path and an emoji stays under its work');
  // mutant: the old wide head (every pair of separators) fails the quiet check
  let died = '';
  try { headCheck(/\\{2}|\\\/|\/\\|(?<!:)\/\//i, 'mutant wide head'); } catch (e) { died = (e as Error).message; }
  assert.ok(/stays off a path with no credential/.test(died), 'mutant (the old wide live head) dies at the quiet-path assert');
}

// an existing rule is untouched: the scheme form still hides user and password
assert.strictEqual(redact(`smb://bob:${PW}@files.example.invalid/share`), `smb://${H}@files.example.invalid/share`, 'smb:// form still hidden by its own rule');

// linear on a big input (loose limit): a run of backslashes, a run of colons and a long run of `@` without a host
for (const big of [BS.repeat(150000), BS.repeat(9) + "u:" + "x".repeat(50), (`${BS}${BS}u:` + 'a'.repeat(190)).repeat(1000), `${BS}${BS}u:` + '@'.repeat(MASK_INPUT_MAX * 2), `//` + 'u:'.repeat(60000)]) {
  const t0 = Date.now(); redact(big); assert.ok(Date.now() - t0 < 15000, 'a large input is read in linear time');
}

// mutants: each one fails the suite at its own named assert
const mut = (from: string, to: string) => (s: string): ((t: string) => string) => { assert.ok(s.includes(from), `mutation target present: ${from}`); return alone(s.replace(from, to)); };
const MUTANTS: Array<[string, (src: string) => (t: string) => string, RegExp]> = [
  ['rule not applied', () => (t) => t, /table "user and password"/],
  ['user hidden too', (s) => alone(s, false), /table "user and password"|the user stays/],
  ['stops at the first at sign', mut('/"\']{1,200}(?=@', '/@"\']{1,200}(?=@'), /password holding an at sign/],
  ['old look-ahead (a host character must follow the at sign)', mut('(?=@)', '(?=@[^\\s\\\\/@"\'])'), /table "at sign at the end"/],
  ['user needs a character', mut('{0,200}:)', '{1,200}:)'), /table "empty user"/],
  ['lead of backslashes or two slashes only', mut('|[\\\\/]{2,8})', '|\\\\{2,8})'), /table "mixed lead|table "forward-slash lead"|table "JSON-escaped slash lead"/],
  ['lead of two backslashes or two slashes (no mixed)', mut('|[\\\\/]{2,8})', '|\\\\{2,8}|\\/\\/)'), /table "mixed lead backslash-slash"/],
  ['no long or device form', mut('[\\\\/]{2,8}[?.][\\\\/]{1,8}[Uu][Nn][Cc][\\\\/]{1,8}|', ''), /table "long form UNC"/],
  ['UNC read case-sensitive', mut('[Uu][Nn][Cc]', 'UNC'), /table "lower-case unc long form"/],
  ['no device form (long form only)', mut('[?.]', '\\?'), /table "device form"/],
  ['separators of the long form not doubled', mut('[?.][\\\\/]{1,8}', '[?.][\\\\/]'), /table "JSON-doubled long form"/],
  ['a lead of three needed', mut('|[\\\\/]{2,8})', '|[\\\\/]{3,8})'), /table "user and password"/],
  ['colon not needed', mut(':)[^', ':?)[^'), /negative stays as written|a user without a password/],
  ['password cut short', mut('{1,200}(?=@', '{1,3}(?=@'), /table "user and password"/],
  ['port form read as a password', mut('(?=@)', '(?=[@:])'), /table "with a port"/],
];
for (const [name, make, expect] of MUTANTS) {
  assert.notStrictEqual(make(shipped as string).toString(), '', name);
  let died = '';
  try { suite(make(shipped as string), name); } catch (e) { died = (e as Error).message; }
  assert.ok(died, `mutant "${name}" must fail the suite`);
  assert.ok(expect.test(died), `mutant "${name}" dies at its own assert, not elsewhere (got: ${died.slice(0, 160)})`);
}

void Promise.all(pending).then(() => console.log('unc credentials: ok'));
