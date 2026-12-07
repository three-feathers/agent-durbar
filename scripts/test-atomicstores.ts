/**
 * Spec 060 FR-496, FR-497, FR-499 and FR-514 (#1620, slices B, C, D and E: `profilefiles.ts` has its own block below): `daily.ts` (AppStateStore), `mcpcosts.ts`, `summarydays.ts`, `usagetotalsstore.ts`, `usagestore.ts`
 * (B) and `settings.ts`, `folders.ts`, `doormigrate.ts` (C), the character record rename in `charstore.ts` and the MCP key file in `mcp/auth.ts` (D) write their file through `atomicWriteSync` (src/main/atomicwrite.ts) instead of a hand-rolled temp-and-rename. Real file system in a temp folder; the
 * Windows retry runs with a forced `win32` platform and a rename that fails once. Mutants (compiled copy, `mutation did not apply` on a no-op,
 * CRLF-safe, the require cache cleared before each load) each die at their own pin text. No credits. `npm run test:atomicstores`.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-060-atomicstores-'));
const srcDir = path.join(__dirname, '..', 'src', 'main'); // dist-scripts/src/main: the compiled modules
const realFs = require('fs') as { renameSync: typeof fs.renameSync };
const posix = process.platform !== 'win32';
let seq = 0;
let n = 0;
const fresh = (base: string): { dir: string; file: string } => { const dir = path.join(root, `case${++seq}`); fs.mkdirSync(dir); return { dir: path.dirname(path.join(dir, base)), file: path.join(dir, base) }; };
const tmps = (dir: string): string[] => (fs.existsSync(dir) ? fs.readdirSync(dir) : []).filter((f) => f.endsWith('.tmp'));

/** `make` builds the store (a character store also saves its character, so `make` runs BEFORE the scenario puts files beside the target); `noFolder`: the store reads its file first, so a folder at the target never reaches the write; `leftover`: the temp names this store removes (`gone`) and leaves (`stay`). */
interface Case { name: string; mod: string; base: string; fr?: string; throws?: boolean; noFolder?: boolean; failTest?: boolean; leftover?: (file: string) => { gone: string[]; stay: string[] }; make(mod: unknown, file: string): (expectFail?: boolean) => void }
const CHAR_ID = 'my-000000000001';
const artDir = path.join(__dirname, '..', '..', 'src', 'renderer', 'crew', 'art');
const AUTH_HEX = '0123456789abcdef';
const toolStart = { type: 'toolCall', phase: 'start', tool: 'bash', callId: 'c' };
const CASES: Case[] = [
  { name: 'daily', mod: 'daily', base: 'state.json', make: (m, f) => { const s = new (m as typeof import('../src/main/daily')).AppStateStore(f); return () => s.setQuitAt(1_700_000_000_000); } },
  { name: 'mcpcosts', mod: 'mcpcosts', base: 'mcp-costs.json', make: (m, f) => { const s = new (m as typeof import('../src/main/mcpcosts')).McpCostStore(f); return () => s.set('copilot', [{ name: 'github', tokens: 5, source: 'reported' }], 1); } },
  { name: 'summarydays', mod: 'summarydays', base: 'days.json', make: (m, f) => { const s = new (m as typeof import('../src/main/summarydays')).SummaryDays(f, () => new Date(2026, 10, 30, 10)); return () => s.add({ files: 1 }); } },
  { name: 'usagetotalsstore', mod: 'usagetotalsstore', base: 'totals.json', make: (m, f) => { const s = new (m as typeof import('../src/main/usagetotalsstore')).UsageTotalsStore(f, { platform: 'linux' }); return () => { s.record('/w/a', 'a', { type: 'usage', inputTokens: 1000, outputTokens: 100, nanoAiu: 5e8 }); s.flush(); }; } },
  { name: 'usagestore', mod: 'usagestore', base: 'usage.json', make: (m, f) => { const s = new (m as typeof import('../src/main/usagestore')).UsageStore(f); return () => { s.record('Ada · app', toolStart); s.flush(); }; } },
  { name: 'settings', mod: 'settings', base: 'settings.json', fr: 'FR-497', make: (m, f) => { const s = new (m as typeof import('../src/main/settings')).SettingsStore(f); return () => { s.setMemoryKeepInGit(true); }; } },
  { name: 'folders', mod: 'folders', base: 'folders.json', fr: 'FR-497', make: (m, f) => { const s = new (m as typeof import('../src/main/folders')).FolderStore(f); return () => s.upsert({ workspace: path.resolve(os.tmpdir(), 'durbar-ws-a'), permMode: 'ask' }); } },
  { name: 'doormigrate', mod: 'doormigrate', base: 'held.json', fr: 'FR-497', throws: true, make: (m, f) => { const s = m as typeof import('../src/main/doormigrate'); return () => s.saveHeld(f, { held: { k1: [{ id: 'r1', at: 1, prompt: 'p' }] }, noticed: false }); } }, // saveHeld throws (main.ts catches it): the folder case below pins that
  { name: 'charstore', mod: 'charstore', base: `${CHAR_ID}/character.json`, fr: 'FR-499', noFolder: true, failTest: true, make: (m, f) => {
    const s = new (m as typeof import('../src/main/charstore')).CharacterStore(path.dirname(path.dirname(f)), () => undefined, () => CHAR_ID);
    if (!fs.existsSync(path.dirname(f))) {
      const a = fs.readdirSync(artDir).filter((x) => x.endsWith('.webp')).slice(0, 3).map((x) => new Uint8Array(fs.readFileSync(path.join(artDir, x))));
      assert.ok(s.save({ frames: { working: a[0], waiting: a[1], resting: a[2] }, face: { working: [176, 150], waiting: [176, 150], resting: [120, 140] }, style: 'realistic-office-v1' }, 'Greta').ok, 'FR-499 charstore: the test character is saved');
    }
    return (expectFail = false) => { assert.strictEqual(s.rename(CHAR_ID, `Renamed ${++seq}`).ok, !expectFail, expectFail ? 'FR-499 charstore: a failed write reports failure' : 'FR-499 charstore: a rename succeeds'); };
  } },
  { name: 'mcpauth', mod: 'mcp/auth', base: 'connection.json', fr: 'FR-499', throws: true, failTest: true,
    leftover: (f) => ({ gone: [`${f}.${AUTH_HEX}.tmp`], stay: [`${f}.${process.ppid}.0123456789ab.tmp`, `${f}.notes.tmp`] }), // its own 16-hex shape, swept by name (a crashed write)
    make: (m, f) => { const a = m as typeof import('../src/main/mcp/auth'); return () => { a.createKeyFile({ fs: a.nodeMcpFs(), mcpDir: path.dirname(f), keyFile: f, uid: posix ? process.getuid!() : null, platform: process.platform }); }; } },
];

const withWin32 = <T>(fn: () => T): T => {
  const d = Object.getOwnPropertyDescriptor(process, 'platform')!;
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  try { return fn(); } finally { Object.defineProperty(process, 'platform', d); }
};

/** every scenario for one store; the assert texts start with `FR-496 <name>:` */
function scenarios(c: Case, mod: unknown): void {
  const t = `${c.fr ?? 'FR-496'} ${c.name}`;
  { // a plain write: whole JSON, private, no temp left
    const { dir, file } = fresh(c.base);
    c.make(mod, file)();
    assert.ok(fs.existsSync(file), `${t}: a plain write creates the file`); n++;
    JSON.parse(fs.readFileSync(file, 'utf8'));
    if (posix) assert.strictEqual(fs.statSync(file).mode & 0o077, 0, `${t}: the file is private (0600)`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: no temp file is left after a write`); n++;
  }
  if (!c.noFolder) { // a folder where the file should be: the write fails, nothing leaks, nothing throws, the folder is untouched
    const { dir, file } = fresh(c.base);
    fs.mkdirSync(file);
    fs.writeFileSync(path.join(file, 'keep.txt'), 'content');
    if (c.throws) assert.throws(c.make(mod, file), /./, `${t}: a failed write throws to the caller`); else c.make(mod, file)();
    n++;
    assert.strictEqual(fs.readFileSync(path.join(file, 'keep.txt'), 'utf8'), 'content', `${t}: a folder at the target is left alone`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: a failed write leaves no temp file`); n++;
  }
  { // Windows: a busy rename (a scanner holds the file) is retried once, after a pause
    const { dir, file } = fresh(c.base);
    const go = c.make(mod, file);
    const real = realFs.renameSync; let calls = 0;
    realFs.renameSync = ((a: fs.PathLike, b: fs.PathLike) => { if (++calls === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(a, b); }) as typeof fs.renameSync;
    try { withWin32(go); } finally { realFs.renameSync = real; }
    assert.ok(fs.existsSync(file), `${t}: a busy rename is retried once on Windows and the file is written`); n++;
    assert.strictEqual(calls, 2, `${t}: exactly one retry (${calls} renames)`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: no temp file after the retry`); n++;
  }
  if (c.failTest && posix) { // under a umask that takes owner bits away, the file is still exactly 0600 (the helper sets the mode on the descriptor; a plain wx create would leave 0400)
    const { file } = fresh(c.base);
    const go = c.make(mod, file);
    const old = process.umask(0o277);
    try { go(); } finally { process.umask(old); }
    assert.strictEqual(fs.statSync(file).mode & 0o777, 0o600, `${t}: the file is exactly 0600 under a umask`); n++;
  }
  if (c.failTest) { // a rename that fails for good (EXDEV: no retry): the failure is reported, the old file is whole, no temp is left
    const { dir, file } = fresh(c.base);
    const go = c.make(mod, file);
    go();
    const before = fs.readFileSync(file, 'utf8');
    const real = realFs.renameSync;
    realFs.renameSync = (() => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); }) as typeof fs.renameSync;
    try {
      if (c.throws) assert.throws(() => go(true), /Could not write/, `${t}: a failed write throws to the caller`); else go(true);
    } finally { realFs.renameSync = real; }
    n++;
    assert.strictEqual(fs.readFileSync(file, 'utf8'), before, `${t}: a failed write leaves the old file whole`); n++;
    assert.deepStrictEqual(tmps(dir), [], `${t}: a failed write leaves no temp file (EXDEV)`); n++;
  }
  { // a dead process's leftover (the helper's name shape) is swept; a live one's and a look-alike stay
    const { dir, file } = fresh(c.base);
    const go = c.make(mod, file);
    const { gone, stay } = c.leftover?.(file) ?? { gone: [`${file}.2147483646.0123456789ab.tmp`], stay: [`${file}.${process.ppid}.0123456789ab.tmp`, `${file}.notes.tmp`] };
    for (const f of [...gone, ...stay]) fs.writeFileSync(f, 'x');
    go();
    assert.ok(gone.every((f) => !fs.existsSync(f)), `${t}: a dead process's leftover temp is swept`); n++;
    assert.ok(stay.every((f) => fs.existsSync(f)), `${t}: a running process's temp and a look-alike name stay`); n++;
  }
}

/** FR-514 (slice E): `saveProfileFile` of `profilefiles.ts` writes the user's agent profile file through `atomicWriteSync` (the file keeps its mode, the temp name stays hidden, `atomicOps.rename` is the one rename step). Real folder in a temp dir. */
function profileScenarios(mod: unknown): void {
  const pf = mod as typeof import('../src/main/profilefiles');
  const t = 'FR-514 profilefiles';
  const ws = path.join(root, `ws${++seq}`), agents = path.join(ws, '.github', 'agents');
  fs.mkdirSync(agents, { recursive: true });
  const env = { home: path.join(root, 'nohome'), claudeConfigDir: path.join(root, 'nocfg') };
  const dirs = pf.profileDirs([ws], env);
  const mk = (name: string, text: string, mode: number): { file: string; id: string } => {
    const file = path.join(agents, name);
    fs.writeFileSync(file, text);
    if (posix) fs.chmodSync(file, mode);
    return { file, id: pf.fileIdOf(file) };
  };
  const save = (id: string, text: string): { ok: boolean } => {
    const r = pf.readProfileFile(dirs, id);
    if (!r.ok) throw new Error('read');
    return pf.saveProfileFile(dirs, id, text, r.sha256, false);
  };
  { // a plain save: the new bytes, the old mode kept (0640 stays 0640), no temp file left
    const a = mk('plain.agent.md', 'old\n', 0o640);
    assert.ok(save(a.id, 'new text\n').ok, `${t}: a plain save works`); n++;
    assert.strictEqual(fs.readFileSync(a.file, 'utf8'), 'new text\n', `${t}: a plain save writes the new text`); n++;
    if (posix) assert.strictEqual(fs.statSync(a.file).mode & 0o777, 0o640, `${t}: the file keeps its mode`); n++;
    assert.deepStrictEqual(tmps(agents), [], `${t}: no temp file is left after a save`); n++;
  }
  { // a rename that fails for good (EXDEV): the save fails, the old file is whole, no temp is left
    const a = mk('exdev.agent.md', 'whole\n', 0o644);
    const real = realFs.renameSync;
    realFs.renameSync = (() => { throw Object.assign(new Error('cross-device'), { code: 'EXDEV' }); }) as typeof fs.renameSync;
    let ok = true;
    try { ok = save(a.id, 'lost\n').ok; } finally { realFs.renameSync = real; }
    assert.ok(!ok, `${t}: a failed rename is a failed save`); n++;
    assert.strictEqual(fs.readFileSync(a.file, 'utf8'), 'whole\n', `${t}: a failed write leaves the old file whole`); n++;
    assert.deepStrictEqual(tmps(agents), [], `${t}: a failed write leaves no temp file`); n++;
  }
  { // Windows: a busy rename is retried once, after a pause
    const a = mk('busy.agent.md', 'before\n', 0o644);
    const real = realFs.renameSync; let calls = 0;
    realFs.renameSync = ((x: fs.PathLike, y: fs.PathLike) => { if (++calls === 1) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); return real(x, y); }) as typeof fs.renameSync;
    let ok = false;
    try { ok = withWin32(() => save(a.id, 'after\n').ok); } finally { realFs.renameSync = real; }
    assert.ok(ok && fs.readFileSync(a.file, 'utf8') === 'after\n', `${t}: a busy rename is retried once on Windows and the file is written`); n++;
    assert.strictEqual(calls, 2, `${t}: exactly one retry (${calls} renames)`); n++;
    assert.deepStrictEqual(tmps(agents), [], `${t}: no temp file after the retry`); n++;
  }
  { // the temp name stays hidden while the write is in flight, and the helper's visible sweep does not touch the folder
    const a = mk('hidden.agent.md', 'x\n', 0o644);
    const seen: string[] = [];
    const real = realFs.renameSync;
    realFs.renameSync = ((x: fs.PathLike, y: fs.PathLike) => { seen.push(path.basename(String(x))); return real(x, y); }) as typeof fs.renameSync;
    try { save(a.id, 'y\n'); } finally { realFs.renameSync = real; }
    assert.ok(seen.length === 1 && /^\.hidden\.agent\.md\.[0-9a-f]{12}\.tmp$/.test(seen[0]), `${t}: the temp name is hidden (${seen.join(',')})`); n++;
    const dead = path.join(agents, `hidden.agent.md.2147483646.0123456789ab.tmp`);
    fs.writeFileSync(dead, 'z');
    save(a.id, 'w\n');
    assert.ok(fs.existsSync(dead), `${t}: a visible look-alike in the agent folder is not swept`); n++;
    fs.rmSync(dead);
  }
  { // the save goes through `atomicOps.rename` (the seam), once, from the hidden temp to the file
    const a = mk('seam.agent.md', 'x\n', 0o644);
    const real = pf.atomicOps.rename; const seen: string[] = [];
    pf.atomicOps.rename = (x: string, y: string) => { seen.push(`${path.basename(x)}>${path.basename(y)}`); real(x, y); };
    try { save(a.id, 'y\n'); } finally { pf.atomicOps.rename = real; }
    assert.ok(seen.length === 1 && /^\.seam\.agent\.md\.[0-9a-f]{12}\.tmp>seam\.agent\.md$/.test(seen[0]), `${t}: the save goes through atomicOps.rename (${seen.join(',')})`); n++;
  }
}

try {
  for (const c of CASES) scenarios(c, require(path.join(srcDir, c.mod)));
  { // FR-499: the key file's random temp name (here fixed by an injected random) already taken: a link there is unlinked, never followed; a folder there fails the write
    const auth = require(path.join(srcDir, 'mcp', 'auth')) as typeof import('../src/main/mcp/auth');
    const mk = (file: string) => () => auth.createKeyFile({ fs: auth.nodeMcpFs(), mcpDir: path.dirname(file), keyFile: file, uid: posix ? process.getuid!() : null, platform: process.platform, random: (len) => Buffer.alloc(len, 0xab) });
    const tmpName = (file: string): string => `${file}.${Buffer.alloc(8, 0xab).toString('hex')}.tmp`;
    const link = fresh('connection.json');
    const victim = path.join(link.dir, 'victim.txt');
    fs.writeFileSync(victim, 'keep');
    let linked = true;
    try { fs.symlinkSync(victim, tmpName(link.file)); } catch { linked = false; console.log('atomicstores: no link rights here, the link case is skipped'); }
    if (linked) {
      mk(link.file)();
      assert.strictEqual(fs.readFileSync(victim, 'utf8'), 'keep', 'FR-499 mcpauth: a link at the temp name is not followed'); n++;
      assert.ok(fs.lstatSync(link.file).isFile() && tmps(link.dir).length === 0, 'FR-499 mcpauth: the link was unlinked and the key file written'); n++;
    }
    const dirCase = fresh('connection.json');
    fs.mkdirSync(tmpName(dirCase.file));
    fs.writeFileSync(path.join(tmpName(dirCase.file), 'keep.txt'), 'content');
    assert.throws(mk(dirCase.file), /Could not write the connection key file/, 'FR-499 mcpauth: a folder at the temp name fails the write'); n++;
    assert.strictEqual(fs.readFileSync(path.join(tmpName(dirCase.file), 'keep.txt'), 'utf8'), 'content', 'FR-499 mcpauth: that folder is left alone'); n++;
    assert.ok(!fs.existsSync(dirCase.file), 'FR-499 mcpauth: and no key file is written'); n++;
  }
  profileScenarios(require(path.join(srcDir, 'profilefiles')));
  console.log(`atomicstores: ${n} asserts ok`);

  // mutants: each restores or breaks one thing; each must die at its own pin text
  const w = String.raw`\(0, atomicwrite_1\.atomicWriteSync\)\(this\.file, `;
  const hand = (expr: string, f = 'this.file'): string => `{ const tmp = ${f} + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, ${expr}, { mode: 0o600 }); fs.renameSync(tmp, ${f}); }`;
  const wf = String.raw`\(0, atomicwrite_1\.atomicWriteSync\)\(file, `;
  const wc = String.raw`\(0, atomicwrite_1\.atomicWriteSync\)\(path\.join\(dir, JSON_FILE\), `;
  const handC = (expr: string): string => `{ const f = path.join(dir, JSON_FILE), tmp = f + '.' + process.pid + '.tmp'; fs.writeFileSync(tmp, ${expr}, { mode: 0o600 }); fs.renameSync(tmp, f); }`;
  const FOLDERS_DOC = String.raw`(JSON\.stringify\(\{ version: 1, floors[^;]*?, null, 2\))`;
  const SETTINGS_DOC = String.raw`(JSON\.stringify\(\{ version: 1, \.\.\.this\.s \}, null, 2\))`;
  const MUT: { store: string; name: string; from: RegExp; to: string; says: string; posixOnly?: boolean }[] = [
    { store: 'daily', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\);`), to: hand('$1'), says: 'FR-496 daily: a failed write leaves no temp file' },
    { store: 'daily', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 daily: a dead process's leftover temp is swept" },
    { store: 'daily', name: 'mode 0644', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, \\.\\.\\.this\\.s \\}, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-496 daily: the file is private (0600)', posixOnly: true },
    { store: 'mcpcosts', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.all\\(\\), null, 1\\))\\);`), to: hand('$1'), says: 'FR-496 mcpcosts: a failed write leaves no temp file' },
    { store: 'mcpcosts', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.all\\(\\), null, 1\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 mcpcosts: a dead process's leftover temp is swept" },
    { store: 'summarydays', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, days: this\\.days \\}\\))\\);`), to: hand('$1'), says: 'FR-496 summarydays: a failed write leaves no temp file' },
    { store: 'summarydays', name: 'mode 0644', from: new RegExp(`${w}(JSON\\.stringify\\(\\{ version: 1, days: this\\.days \\}\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-496 summarydays: the file is private (0600)', posixOnly: true },
    { store: 'usagetotalsstore', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\);`), to: hand('$1'), says: 'FR-496 usagetotalsstore: a failed write leaves no temp file' },
    { store: 'usagetotalsstore', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-496 usagetotalsstore: a dead process's leftover temp is swept" },
    { store: 'usagestore', name: 'hand-rolled write back', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\);`), to: hand('$1'), says: 'FR-496 usagestore: a failed write leaves no temp file' },
    { store: 'usagestore', name: 'back on a fixed temp name (no sweep)', from: new RegExp(`${w}(JSON\\.stringify\\(this\\.doc\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".tmp" })', says: "FR-496 usagestore: a dead process's leftover temp is swept" },
    { store: 'settings', name: 'hand-rolled write back', from: new RegExp(`${w}${SETTINGS_DOC}\\);`), to: hand('$1'), says: 'FR-497 settings: a failed write leaves no temp file' },
    { store: 'settings', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}${SETTINGS_DOC}\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-497 settings: a dead process's leftover temp is swept" },
    { store: 'settings', name: 'mode 0644', from: new RegExp(`${w}${SETTINGS_DOC}\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-497 settings: the file is private (0600)', posixOnly: true },
    { store: 'folders', name: 'hand-rolled write back', from: new RegExp(`${w}${FOLDERS_DOC}\\);`), to: hand('$1'), says: 'FR-497 folders: a failed write leaves no temp file' },
    { store: 'folders', name: 'fixed temp name (no sweep)', from: new RegExp(`${w}${FOLDERS_DOC}\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { tmp: this.file + ".fixed.tmp" })', says: "FR-497 folders: a dead process's leftover temp is swept" },
    { store: 'folders', name: 'mode 0644', from: new RegExp(`${w}${FOLDERS_DOC}\\)`), to: 'atomicwrite_1.atomicWriteSync(this.file, $1, undefined, { mode: 0o644 })', says: 'FR-497 folders: the file is private (0600)', posixOnly: true },
    { store: 'doormigrate', name: 'hand-rolled write back', from: new RegExp(`${wf}(heldText\\(doc\\))\\);`), to: hand('$1', 'file'), says: 'FR-497 doormigrate: a failed write leaves no temp file' },
    { store: 'doormigrate', name: 'fixed temp name (no sweep)', from: new RegExp(`${wf}(heldText\\(doc\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(file, $1, undefined, { tmp: file + ".fixed.tmp" })', says: "FR-497 doormigrate: a dead process's leftover temp is swept" },
    { store: 'doormigrate', name: 'a failed write is swallowed', from: new RegExp(`${wf}(heldText\\(doc\\))\\);`), to: 'try { atomicwrite_1.atomicWriteSync(file, $1); } catch { /* swallowed */ }', says: 'FR-497 doormigrate: a failed write throws to the caller' },
    { store: 'doormigrate', name: 'mode 0644', from: new RegExp(`${wf}(heldText\\(doc\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(file, $1, undefined, { mode: 0o644 })', says: 'FR-497 doormigrate: the file is private (0600)', posixOnly: true },
    // FR-499: the character record and the MCP key file
    { store: 'charstore', name: 'hand-rolled write back (no Windows retry)', from: new RegExp(`${wc}(JSON\\.stringify\\(\\{ v: 1, id: e\\.id[^;]*?, null, 2\\))\\);`), to: handC('$1'), says: 'FR-499 charstore: a rename succeeds' },
    { store: 'charstore', name: 'fixed temp name (no sweep)', from: new RegExp(`${wc}(JSON\\.stringify\\(\\{ v: 1, id: e\\.id[^;]*?, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(path.join(dir, JSON_FILE), $1, undefined, { tmp: path.join(dir, JSON_FILE) + ".fixed.tmp" })', says: "FR-499 charstore: a dead process's leftover temp is swept" },
    { store: 'charstore', name: 'mode 0644', from: new RegExp(`${wc}(JSON\\.stringify\\(\\{ v: 1, id: e\\.id[^;]*?, null, 2\\))\\)`), to: 'atomicwrite_1.atomicWriteSync(path.join(dir, JSON_FILE), $1, undefined, { mode: 0o644 })', says: 'FR-499 charstore: the file is private (0600)', posixOnly: true },
    { store: 'charstore', name: 'a failed write is swallowed', from: new RegExp(`${wc}(JSON\\.stringify\\(\\{ v: 1, id: e\\.id[^;]*?, null, 2\\))\\);`), to: 'try { atomicwrite_1.atomicWriteSync(path.join(dir, JSON_FILE), $1); } catch { /* swallowed */ }', says: 'FR-499 charstore: a failed write reports failure' },
    { store: 'mcpauth', name: 'hand-rolled write back', from: /\(0, atomicwrite_1\.atomicWriteSync\)\(d\.keyFile, serialize\(m\), authIo\(d\), \{ mode: 0o600, tmp \}\);/, to: 'd.fs.writeNew(tmp, serialize(m), 0o600); d.fs.rename(tmp, d.keyFile);', says: 'FR-499 mcpauth: a failed write leaves no temp file' },
    { store: 'charstore', name: 'old wx write back (mode left to the umask)', from: new RegExp(`${wc}(JSON\\.stringify\\(\\{ v: 1, id: e\\.id[^;]*?, null, 2\\))\\);`), to: 'atomicwrite_1.atomicWriteSync(path.join(dir, JSON_FILE), $1, { ...atomicwrite_1.nodeAtomicIo(), writeNew: (t, d, m) => fs.writeFileSync(t, d, { flag: "wx", mode: m }) });', says: 'FR-499 charstore: the file is exactly 0600 under a umask', posixOnly: true },
    { store: 'mcpauth', name: 'old wx write back (mode left to the umask)', from: /\(0, atomicwrite_1\.atomicWriteSync\)\(d\.keyFile, serialize\(m\), authIo\(d\), \{ mode: 0o600, tmp \}\);/, to: 'atomicwrite_1.atomicWriteSync(d.keyFile, serialize(m), { ...authIo(d), writeNew: (t, x, md) => require("fs").writeFileSync(t, x, { flag: "wx", mode: md }) }, { mode: 0o600, tmp });', says: 'FR-499 mcpauth: the file is exactly 0600 under a umask', posixOnly: true },
    { store: 'mcpauth', name: 'mode 0644', from: /\{ mode: 0o600, tmp \}\)/, to: '{ mode: 0o644, tmp })', says: 'FR-499 mcpauth: the file is private (0600)', posixOnly: true },
    { store: 'mcpauth', name: 'a failed write is swallowed', from: /(\(0, atomicwrite_1\.atomicWriteSync\)\(d\.keyFile, serialize\(m\), authIo\(d\), \{ mode: 0o600, tmp \}\));/, to: 'try { $1; } catch { /* swallowed */ }', says: 'FR-499 mcpauth: a failed write throws to the caller' },
  ];
  for (const m of MUT) {
    if (m.posixOnly && process.platform === 'win32') continue; // file modes: POSIX only (as in test-mcp-global)
    const c = CASES.find((x) => x.name === m.store)!;
    const srcJs = fs.readFileSync(path.join(srcDir, `${c.mod}.js`), 'utf8');
    const mfile = path.join(srcDir, `${c.mod}.mutant.js`);
    const mutated = srcJs.replace(m.from, m.to);
    if (mutated === srcJs) throw new Error(`mutation did not apply: ${m.store}: ${m.name}`);
    fs.writeFileSync(mfile, mutated);
    delete require.cache[mfile];
    let msg = '';
    try { scenarios(c, require(mfile)); } catch (e) { msg = (e as Error).message; }
    finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its pin text: ${m.store}: ${m.name} (got: ${msg || 'no failure'}; wanted: ${m.says})`);
  }
  console.log(`atomicstores: ${MUT.length} mutants killed at their pin text`);
  { // FR-514 profilefiles: each mutant dies at its own pin text
    const PW = /\(0, atomicwrite_1\.atomicWriteSync\)\(file, data, \{ \.\.\.\(0, atomicwrite_1\.nodeAtomicIo\)\(\), renameSync: \(from, to\) => exports\.atomicOps\.rename\(from, to\) \}, \{ mode, tmp: ([^;]*?) \}\);/;
    const PM: { name: string; to: string; says: string; posixOnly?: boolean }[] = [
      { name: 'hand-rolled write back (no Windows retry)', to: '{ const t = $1; fs.writeFileSync(t, data, { flag: "wx", mode }); try { exports.atomicOps.rename(t, file); } catch (e) { try { fs.unlinkSync(t); } catch {} throw e; } }', says: 'FR-514 profilefiles: a busy rename is retried once on Windows' },
      { name: 'rename called directly, not through atomicOps.rename', to: '(0, atomicwrite_1.atomicWriteSync)(file, data, { ...(0, atomicwrite_1.nodeAtomicIo)(), renameSync: (from, to) => fs.renameSync(from, to) }, { mode, tmp: $1 });', says: 'FR-514 profilefiles: the save goes through atomicOps.rename' },
      { name: 'mode 0600', to: '(0, atomicwrite_1.atomicWriteSync)(file, data, { ...(0, atomicwrite_1.nodeAtomicIo)(), renameSync: (from, to) => exports.atomicOps.rename(from, to) }, { mode: 0o600, tmp: $1 });', says: 'FR-514 profilefiles: the file keeps its mode', posixOnly: true },
      { name: 'the helper default temp name (visible, swept)', to: '(0, atomicwrite_1.atomicWriteSync)(file, data, { ...(0, atomicwrite_1.nodeAtomicIo)(), renameSync: (from, to) => exports.atomicOps.rename(from, to) }, { mode });', says: 'FR-514 profilefiles: the temp name is hidden' },
    ];
    for (const m of PM) {
      if (m.posixOnly && process.platform === 'win32') continue;
      const srcJs = fs.readFileSync(path.join(srcDir, 'profilefiles.js'), 'utf8');
      const mfile = path.join(srcDir, 'profilefiles.mutant.js');
      const mutated = srcJs.replace(PW, m.to);
      if (mutated === srcJs) throw new Error(`mutation did not apply: profilefiles: ${m.name}`);
      fs.writeFileSync(mfile, mutated);
      delete require.cache[mfile];
      let msg = '';
      try { profileScenarios(require(mfile)); } catch (e) { msg = (e as Error).message; }
      finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
      assert.ok(msg.includes(m.says), `mutant NOT killed by its pin text: profilefiles: ${m.name} (got: ${msg || 'no failure'}; wanted: ${m.says})`);
    }
    console.log(`atomicstores: ${PM.length} profilefiles mutants killed at their pin text`);
  }
} finally {
  fs.rmSync(root, { recursive: true, force: true }); // also on a red run
}
