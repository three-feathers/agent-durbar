/** Spec 019 change 2026-12-27 (issue #2425, T727): a secret value the store could not read is never deleted from disk for that reason.
 *  Fake codecs only (no keychain, no AI credits). Each "Done when" item of the issue has mutants of src/main/mcpstore.ts, each pinned to the message of the assert that must kill it. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as ts from 'typescript';
import { trustHash } from '../src/shared/mcp';
import { McpStore } from '../src/main/mcpstore';
import type { SecretCodec } from '../src/main/mcpstore';
import { tmpDir } from './test-tmp';

type Store = typeof McpStore;
const tmp = (): string => path.join(tmpDir('durbar-vaultkeep-'), 'durbar-mcp.json');
const K1 = '/work/folder-a';
const K2 = '/work/folder-b';
const val = (n: string): string => 'dummy-' + 'value-' + n;

interface Fake extends SecretCodec { dec: number; encs: number }
/** Not real crypto. `deny` picks which calls throw; `bad` names blobs that never decrypt (a damaged vault). */
function codec(deny: { decrypt?: boolean; encrypt?: boolean } = {}, bad: (blob: string) => boolean = () => false): Fake {
  const c: Fake = {
    dec: 0,
    encs: 0,
    available: () => true,
    encrypt: (s) => {
      c.encs++;
      if (deny.encrypt) throw new Error('denied');
      return 'ENC1:' + Buffer.from(s.split('').reverse().join('')).toString('base64');
    },
    decrypt: (b) => {
      c.dec++;
      if (deny.decrypt || bad(b)) throw new Error('denied');
      return Buffer.from(b.slice(5), 'base64').toString().split('').reverse().join('');
    },
  };
  return c;
}
const REFUSED = { decrypt: true, encrypt: true };

const open = (S: Store, f: string, c: SecretCodec): McpStore => {
  const s = new S(f, c);
  s.load();
  return s;
};
const input = (name: string, value?: string) => ({ name, transport: 'stdio', command: 'node', args: [name + '.js'], env: [{ key: 'K', ...(value === undefined ? {} : { value }) }] });
const add = (s: McpStore, key: string, name: string): void => {
  assert.ok(s.upsert(key, input(name, val(name))).ok && s.setEnabled(key, name, true, true).ok);
};
/** A file written by a working store: servers a, b in folder A, c in folder B. */
function seeded(S: Store): string {
  const f = tmp();
  const s = open(S, f, codec());
  add(s, K1, 'a');
  add(s, K1, 'b');
  add(s, K2, 'c');
  return f;
}
/** What a new run with a working codec passes to a session: name -> value. */
function readAll(S: Store, f: string): Record<string, string> {
  const s = open(S, f, codec());
  const out: Record<string, string> = {};
  for (const k of [K1, K2]) for (const [n, spec] of Object.entries(s.forSession(k).mcpServers)) out[n] = (spec as { env: Record<string, string> }).env.K;
  return out;
}
const all = (...names: string[]): Record<string, string> => Object.fromEntries(names.map((n) => [n, val(n)]));
interface Doc { vault?: string; olderVaults?: string[]; folders: Record<string, { name: string; env: { key: string; ref?: string; enc?: string; unread?: true }[] }[]> }
const doc = (f: string): Doc => JSON.parse(fs.readFileSync(f, 'utf8')) as Doc;
const entry = (f: string, key: string, name: string) => doc(f).folders[key].find((r) => r.name === name)!.env[0];
/** Every plain value held by any vault or blob of the file. */
const stored = (f: string): string => {
  const d = doc(f);
  const c = codec();
  const blobs = [d.vault, ...(d.olderVaults ?? []), ...Object.values(d.folders).flat().flatMap((r) => r.env.map((e) => e.enc))];
  return blobs.filter((b): b is string => !!b).map((b) => c.decrypt(b)).join('\n');
};

// Done when (1): saving a new secret keeps the unread ones; the next working start reads all of them.
function newSecretKeepsUnread(S: Store): void {
  // the vault cannot be decrypted, encryption works (refused once, then allowed)
  {
    const f = seeded(S);
    const before = doc(f).vault!;
    const c = codec({ decrypt: true });
    const s = open(S, f, c);
    add(s, K1, 'd');
    assert.strictEqual(c.dec, 1, 'a refusal costs one decrypt, as before');
    assert.deepStrictEqual(doc(f).olderVaults, [before], 'the unread vault stays in the file, as it was');
    assert.ok(!fs.readFileSync(f, 'utf8').includes(val('a')), 'no plain value on disk');
    const a = entry(f, K1, 'a');
    assert.ok(a.ref && a.unread === true, 'an unread value keeps its ref and the unread mark');
    assert.strictEqual(entry(f, K1, 'd').unread, undefined);
    assert.ok(s.hasUnread(K1));
    // a toggle and a second new secret in the same run lose nothing
    assert.ok(s.setEnabled(K2, 'c', false).ok && s.setEnabled(K2, 'c', true, true).ok);
    add(s, K2, 'e');
    assert.strictEqual(c.dec, 1);
    assert.deepStrictEqual(doc(f).olderVaults, [before]);
    // next start: everything, then one vault again
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c', 'd', 'e'));
    assert.strictEqual(doc(f).olderVaults, undefined, 'merged');
    assert.ok(!entry(f, K1, 'a').unread, 'the mark is cleared once read');
    const c2 = codec();
    open(S, f, c2).forSession(K1);
    assert.deepStrictEqual([c2.dec, c2.encs], [1, 0], 'after the merge one decrypt per run again');
  }
  // the keychain refuses everything: the old vault stays; the new value is not saved (as before)
  {
    const f = seeded(S);
    const before = doc(f).vault!;
    const c = codec(REFUSED);
    add(open(S, f, c), K1, 'd');
    assert.strictEqual(doc(f).vault, before, 'a refused encrypt keeps the stored vault');
    assert.deepStrictEqual([entry(f, K1, 'd').ref, entry(f, K1, 'd').unread], [undefined, true]);
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
  // the vault opens but cannot be written: the stored values stay
  {
    const f = seeded(S);
    const s = open(S, f, codec({ encrypt: true }));
    add(s, K1, 'd');
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
}

/** A file of the older format: one `enc` blob per value. */
function legacyFile(): { f: string; raw: string } {
  const f = tmp();
  const c = codec();
  const rec = (name: string) => ({ name, transport: 'stdio', command: 'node', args: [name + '.js'], enabled: true, trust: trustHash({ transport: 'stdio', command: 'node', args: [name + '.js'] }), env: [{ key: 'K', enc: c.encrypt(val(name)) }] });
  const raw = JSON.stringify({ version: 2, folders: { [K1]: [rec('a'), rec('b')], [K2]: [rec('c')] } });
  fs.writeFileSync(f, raw);
  return { f, raw };
}
const blobsOf = (f: string): (string | undefined)[] => Object.values(doc(f).folders).flat().map((r) => r.env[0].enc);

// Done when (2): older format: unlocking alone does not change the stored blobs.
function legacyKept(S: Store): void {
  {
    const { f, raw } = legacyFile();
    const s = open(S, f, codec(REFUSED));
    assert.deepStrictEqual(s.forSession(K1).mcpServers, {});
    assert.strictEqual(fs.readFileSync(f, 'utf8'), raw, 'an unlock that reads nothing writes nothing');
    add(s, K1, 'd'); // a save after it
    const written = Object.values((JSON.parse(raw) as Doc).folders).flat().map((r) => r.env[0].enc);
    assert.deepStrictEqual(blobsOf(f).filter(Boolean), written);
    assert.strictEqual(entry(f, K1, 'a').unread, true);
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
    assert.ok(blobsOf(f).every((b) => b === undefined), 'migrated once the values are read');
  }
  // one value cannot be read: its blob stays, the others move into the vault
  {
    const { f } = legacyFile();
    const one = entry(f, K1, 'b').enc!;
    open(S, f, codec({}, (x) => x === one)).forSession(K1);
    assert.deepStrictEqual(blobsOf(f), [undefined, one, undefined], 'only the unreadable blob stays');
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
  // the values are read but no vault can be written: the blobs stay
  {
    const { f } = legacyFile();
    const before = blobsOf(f);
    const s = open(S, f, codec({ encrypt: true }));
    assert.strictEqual(Object.keys(s.forSession(K1).mcpServers).length, 2);
    assert.deepStrictEqual(blobsOf(f), before, 'a blob whose value was not written stays');
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
}

// Done when (3): removing a server, or entering its value again, does drop the old value.
function oldValueDropped(S: Store): void {
  // nothing else unread: the old vault goes at once
  {
    const f = tmp();
    add(open(S, f, codec()), K1, 'a');
    const s = open(S, f, codec({ decrypt: true }));
    assert.ok(s.upsert(K1, input('a', 'again'), 'a').ok);
    assert.strictEqual(doc(f).olderVaults, undefined, 'nothing unread: no older vault is kept');
    assert.strictEqual(stored(f), JSON.stringify({ [entry(f, K1, 'a').ref!]: 'again' }));
  }
  // others still unread: kept until opened, then the removed and replaced values are gone
  {
    const f = seeded(S);
    const s = open(S, f, codec({ decrypt: true }));
    assert.ok(s.upsert(K1, input('a', 'again'), 'a').ok);
    assert.ok(s.remove(K1, 'b'));
    assert.strictEqual(doc(f).olderVaults?.length, 1, 'c is still unread');
    assert.deepStrictEqual(readAll(S, f), { a: 'again', c: val('c') });
    for (const n of ['a', 'b']) assert.ok(!stored(f).includes(val(n)), `${n}: old value dropped`);
  }
  // the last unread value goes: so does the old vault
  {
    const f = seeded(S);
    const s = open(S, f, codec({ decrypt: true }));
    assert.ok(s.upsert(K1, input('a', 'again'), 'a').ok && s.remove(K1, 'b') && s.remove(K2, 'c'));
    assert.strictEqual(doc(f).olderVaults, undefined);
    for (const n of ['a', 'b', 'c']) assert.ok(!stored(f).includes(val(n)));
  }
  // older format
  {
    const { f } = legacyFile();
    const old = blobsOf(f);
    const s = open(S, f, codec(REFUSED));
    assert.ok(s.upsert(K1, input('a', 'again'), 'a').ok && s.remove(K1, 'b'));
    const text = fs.readFileSync(f, 'utf8');
    assert.ok(!text.includes(old[0]!) && !text.includes(old[1]!) && text.includes(old[2]!));
  }
}

// Removed or replaced while the keychain refused: the vault still holds it, so the next good start writes it again, once.
function staleDropped(S: Store): void {
  const f = seeded(S);
  const s = open(S, f, codec(REFUSED));
  assert.ok(s.remove(K1, 'b'));
  assert.ok(s.upsert(K2, input('c', 'again'), 'c').ok); // cannot be written: not saved, the old value is not referred to
  const c = codec();
  open(S, f, c).forSession(K1);
  assert.deepStrictEqual([c.dec, c.encs], [1, 1], 'one decrypt, one encrypt');
  for (const n of ['b', 'c']) assert.ok(!stored(f).includes(val(n)), `${n}: gone from the vault`);
  const c2 = codec();
  open(S, f, c2).forSession(K1);
  assert.deepStrictEqual([c2.dec, c2.encs], [1, 0], 'not rewritten again');
  assert.deepStrictEqual(readAll(S, f), all('a'));
  // the removed values sit in an older vault that no start has to open: it goes at the first good start
  {
    const g = tmp();
    const w = open(S, g, codec());
    add(w, K1, 'a');
    add(w, K1, 'b');
    add(open(S, g, codec({ decrypt: true })), K1, 'c'); // vault: c; older: a, b
    const r = open(S, g, codec(REFUSED));
    assert.ok(r.remove(K1, 'a') && r.remove(K1, 'b'));
    const good = codec();
    open(S, g, good).forSession(K1);
    assert.strictEqual(doc(g).olderVaults, undefined, 'an older vault nothing needs is dropped');
    assert.deepStrictEqual([good.dec, good.encs], [1, 1], 'without opening it, with one write');
    for (const n of ['a', 'b']) assert.ok(!stored(g).includes(val(n)), `${n}: gone from disk`);
  }
}

// No secret store at all (`available()` false): an unlock and a later save keep what is stored, in both formats.
function noStoreKeeps(S: Store): void {
  const none = (): SecretCodec => ({ ...codec(), available: () => false });
  {
    const f = seeded(S);
    const before = doc(f).vault!;
    const s = open(S, f, none());
    assert.deepStrictEqual(s.forSession(K1).mcpServers, {});
    add(s, K1, 'd');
    assert.strictEqual(doc(f).vault, before, 'no secret store: the vault stays');
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
  {
    const { f } = legacyFile();
    const before = blobsOf(f);
    const s = open(S, f, none());
    assert.deepStrictEqual(s.forSession(K1).mcpServers, {});
    add(s, K1, 'd');
    assert.deepStrictEqual(blobsOf(f).filter(Boolean), before, 'no secret store: the per-value blobs stay');
    assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c'));
  }
}

// A ref of an old app-level list (carried, never used; spec 020 FR-032) is not a removed value: reading writes nothing.
function oldListNoRewrite(S: Store): void {
  const f = seeded(S);
  const c = codec();
  const d = doc(f);
  const vault = c.encrypt(JSON.stringify({ ...(JSON.parse(c.decrypt(d.vault!)) as object), 'old-ref': val('old') }));
  fs.writeFileSync(f, JSON.stringify({ ...d, vault, legacy: [{ name: 'old', env: [{ key: 'K', ref: 'old-ref' }] }] }));
  const raw = fs.readFileSync(f, 'utf8');
  const run = codec();
  open(S, f, run).forSession(K1);
  assert.deepStrictEqual([run.dec, run.encs], [1, 0], 'an old list alone writes nothing');
  assert.strictEqual(fs.readFileSync(f, 'utf8'), raw, 'the file, and so the old value, is as it was');
}

// Several failures, a damaged vault, and the bound.
function manyVaults(S: Store): void {
  const f = seeded(S); // vault 1: a, b, c
  const first = doc(f).vault!;
  add(open(S, f, codec({ decrypt: true })), K1, 'd'); // vault 2: d
  const second = doc(f).vault!;
  add(open(S, f, codec({ decrypt: true })), K1, 'e'); // vault 3: e
  assert.deepStrictEqual(doc(f).olderVaults, [second, first], 'newest first');
  const refused = codec(REFUSED);
  open(S, f, refused).forSession(K1);
  assert.strictEqual(refused.dec, 1, 'a refusal is one decrypt however many vaults there are');
  // the middle one is damaged: the rest is read and merged, the damaged one stays
  const c = codec({}, (x) => x === second);
  const s = open(S, f, c);
  assert.deepStrictEqual(Object.keys(s.forSession(K1).mcpServers).sort(), ['a', 'b', 'e'], 'the vaults after a damaged one are read');
  assert.deepStrictEqual(doc(f).olderVaults, [second]);
  const c2 = codec({}, (x) => x === second);
  open(S, f, c2).forSession(K1);
  assert.strictEqual(c2.encs, 0, 'nothing new read: not rewritten on every run');
  assert.deepStrictEqual(readAll(S, f), all('a', 'b', 'c', 'd', 'e'));
  // bound, and junk in the file
  const g = tmp();
  add(open(S, g, codec()), K1, 'a');
  for (let i = 0; i < 25; i++) add(open(S, g, codec({ decrypt: true })), K1, 'n' + i);
  assert.strictEqual(doc(g).olderVaults?.length, 16, 'at most 16 older vaults');
  fs.writeFileSync(g, JSON.stringify({ ...doc(g), olderVaults: [1, null, {}, 'x'.repeat(200_000)] }));
  const t = Date.now();
  open(S, g, codec()).forSession(K1);
  assert.ok(Date.now() - t < 2000);
}

const scenarios = { newSecretKeepsUnread, legacyKept, oldValueDropped, staleDropped, noStoreKeeps, oldListNoRewrite, manyVaults };
for (const run of Object.values(scenarios)) run(McpStore);

// Mutants: each must make its scenario fail, at the assert with that message.
const source = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'mcpstore.ts'), 'utf8').replace(/\r\n/g, '\n');
function mutant(from: string, to: string): Store {
  assert.strictEqual(source.split(from).length, 2, `mutant target must be there once: ${from}`);
  const js = ts.transpileModule(source.replace(from, () => to), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true } }).outputText;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Module = require('module') as { new (id: string): { paths: string[]; exports: { McpStore: Store }; filename: string; _compile(code: string, file: string): void }; _nodeModulePaths(dir: string): string[] };
  const file = path.join(__dirname, '..', 'src', 'main', 'mcpstore.js'); // the built neighbours resolve from here
  const m = new Module(file);
  m.filename = file;
  m.paths = Module._nodeModulePaths(path.dirname(file));
  m._compile(js, file);
  return m.exports.McpStore;
}
const mutants: [keyof typeof scenarios, string, string, string][] = [
  ['newSecretKeepsUnread', 'keep = unread ? old.filter((b) => !this.opened.has(b)) : [];', 'keep = [];', 'the unread vault stays in the file'],
  ['newSecretKeepsUnread', 'keep = entries.some((s) => s.ref !== undefined) ? old : [];', 'keep = [];', 'a refused encrypt keeps the stored vault'],
  ['legacyKept', 'migrated ||= s.value !== undefined;', 'migrated = true; s.legacyEnc = undefined;', 'an unlock that reads nothing writes nothing'],
  ['legacyKept', 'migrated ||= s.value !== undefined;', 'migrated ||= s.value !== undefined; if (s.value !== undefined) s.legacyEnc = undefined;', 'a blob whose value was not written stays'],
  ['oldValueDropped', 'keep = unread ? old.filter((b) => !this.opened.has(b)) : [];', 'keep = old;', 'nothing unread: no older vault is kept'],
  ['staleDropped', ' || Object.keys(o).some((ref) => !used.has(ref) && !oldLists.includes(ref))', '', 'one decrypt, one encrypt'],
  ['staleDropped', 'outdated ||= this.olderVaults.length > 0 && refs.every((r) => values.has(r));', '', 'an older vault nothing needs is dropped'],
  ['oldListNoRewrite', ' && !oldLists.includes(ref)', '', 'an old list alone writes nothing'],
  ['noStoreKeeps', 'for (const s of waiting) s.unread = true;', 'for (const s of waiting) { s.legacyEnc = undefined; s.unread = true; }', 'no secret store: the per-value blobs stay'],
  ['manyVaults', 'if (worked) continue;', 'if (worked) break;', 'the vaults after a damaged one are read'],
  ['manyVaults', 'this.olderVaults = keep.slice(0, MAX_OLDER_VAULTS);', 'this.olderVaults = keep.slice(0, 99);', 'at most 16 older vaults'],
];
for (const [name, from, to, message] of mutants) {
  const Mutated = mutant(from, to);
  assert.throws(() => scenarios[name](Mutated), { name: 'AssertionError', message: new RegExp('^' + message) }, `mutant ${name}: ${from} -> ${to} must die at "${message}"`);
}

console.log('mcp vaultkeep tests passed');
