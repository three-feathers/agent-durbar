/** MCP tests (specs 019, 020): validation, secret handling, trust, per-folder extras, legacy migration, file parsers, CLI list, session resolution. No credits: `npm run test:mcp`. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { trustHash, validateInput } from '../src/shared/mcp';
import { candidateInput, parseMcpConfig, parseVSCodeMcp, stripJsonc } from '../src/shared/mcpimport';
import { applyFolderImport, previewFolderImport, readVSCodeFile } from '../src/main/mcpimport';
import { McpStore } from '../src/main/mcpstore';
import { CLI_FILE_LABEL, cliServers, copilotDir, readCandidates } from '../src/main/mcpfiles';
import type { SecretCodec } from '../src/main/mcpstore';
import { tmpDir } from './test-tmp';

const fx = (n: string): string => fs.readFileSync(path.join(__dirname, '..', '..', 'scripts', 'fixtures', 'mcp', n), 'utf8');
const tmp = (): string => path.join(tmpDir('durbar-mcp-'), 'durbar-mcp.json');
const K1 = '/work/folder-a';
const K2 = '/work/folder-b';
const SECRET = 'sk-test-DUMMY-secret-value';
/** Not real crypto: only proves the plain value is not what is written. */
const codec = (available = true): SecretCodec => ({
  available: () => available,
  encrypt: (s) => 'ENC1:' + Buffer.from(s.split('').reverse().join('')).toString('base64'),
  decrypt: (b) => Buffer.from(b.slice(5), 'base64').toString().split('').reverse().join(''),
});

// 1. Validation
{
  const ok = validateInput({ name: 'echo', transport: 'stdio', command: 'node', args: ['a.js'], env: [{ key: 'API_KEY', value: SECRET }] });
  assert.ok(ok.ok);
  for (const bad of [
    { name: '', transport: 'stdio', command: 'x' },
    { name: 'a b', transport: 'stdio', command: 'x' },
    { name: 'a', transport: 'ftp', command: 'x' },
    { name: 'a', transport: 'stdio', command: '' },
    { name: 'a', transport: 'stdio', command: 'x\ny' },
    { name: 'a', transport: 'stdio', command: 'x', workingDirectory: 'relative/dir' },
    { name: 'a', transport: 'stdio', command: 'x', env: [{ key: '1BAD', value: 'v' }] },
    { name: 'a', transport: 'stdio', command: 'x', env: [{ key: 'A', value: 'v' }, { key: 'a', value: 'w' }] },
    { name: 'a', transport: 'stdio', command: 'x', headers: [{ key: 'H', value: 'v' }] },
    { name: 'a', transport: 'http', url: 'file:///etc/passwd' },
    { name: 'a', transport: 'http', url: 'not a url' },
    { name: 'a', transport: 'http', url: 'https://user:pw@example.test/' },
    { name: 'a', transport: 'sse', url: 'https://example.test/', env: [{ key: 'A', value: 'v' }] },
    null,
  ]) assert.strictEqual(validateInput(bad).ok, false, JSON.stringify(bad));
  assert.ok(validateInput({ name: 'remote', transport: 'http', url: 'https://example.test/mcp', headers: [{ key: 'X-Api-Key', value: 'v' }] }).ok);
  assert.notStrictEqual(trustHash({ transport: 'stdio', command: 'node', args: ['a'] }), trustHash({ transport: 'stdio', command: 'node', args: ['b'] }));
  assert.strictEqual(trustHash({ transport: 'stdio', command: 'node', args: ['a'] }), trustHash({ transport: 'stdio', command: 'node', args: ['a'] }));
}

// 2. Store with a codec: secrets masked in views, encrypted on disk, round trip, trust flow
{
  const f = tmp();
  const s = new McpStore(f, codec());
  s.load();
  const r = s.upsert(K1, { name: 'echo', transport: 'stdio', command: 'node', args: ['echo.js'], env: [{ key: 'API_KEY', value: SECRET }] });
  assert.ok(r.ok && r.view);
  assert.ok(!JSON.stringify(s.list(K1)).includes(SECRET), 'views never carry the secret value');
  assert.deepStrictEqual(r.view?.env, [{ key: 'API_KEY', set: true }]);
  const disk = fs.readFileSync(f, 'utf8');
  assert.ok(!disk.includes(SECRET), 'plain secret is not written');
  assert.ok(disk.includes('ENC1:'), 'encrypted blob is written');
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f).mode & 0o077, 0, 'file is private');
  // not trusted yet: enabling asks first
  const e1 = s.setEnabled(K1, 'echo', true);
  assert.strictEqual(e1.ok, false);
  assert.strictEqual(e1.needsTrust?.command, 'node');
  assert.deepStrictEqual(s.forSession(K1).mcpServers, {}, 'a server that was never enabled is not passed');
  const e2 = s.setEnabled(K1, 'echo', true, true);
  assert.ok(e2.ok && e2.view?.enabled && e2.view.trusted);
  const sess = s.forSession(K1);
  assert.deepStrictEqual(sess.mcpServers.echo, { type: 'stdio', command: 'node', args: ['echo.js'], env: { API_KEY: SECRET }, workingDirectory: undefined, tools: ['*'] });
  // reload: decrypts
  const s2 = new McpStore(f, codec());
  s2.load();
  assert.strictEqual(s2.forSession(K1).mcpServers.echo.env?.API_KEY, SECRET);
  assert.ok(s2.list(K1)[0].trusted && s2.list(K1)[0].enabled);
  // edit keeping the secret (value undefined), same command: stays enabled and trusted
  const ed = s2.upsert(K1, { name: 'echo', transport: 'stdio', command: 'node', args: ['echo.js'], env: [{ key: 'API_KEY' }, { key: 'EXTRA', value: 'x' }] }, 'echo');
  assert.ok(ed.ok && ed.view?.enabled && ed.view.trusted);
  assert.strictEqual(s2.forSession(K1).mcpServers.echo.env?.API_KEY, SECRET, 'blank secret input keeps the stored value');
  // changing the command resets trust and switches it off
  const ch = s2.upsert(K1, { name: 'echo', transport: 'stdio', command: 'node', args: ['other.js'], env: [{ key: 'API_KEY' }] }, 'echo');
  assert.ok(ch.ok && !ch.view?.enabled && !ch.view?.trusted);
  assert.deepStrictEqual(s2.forSession(K1).mcpServers, {});
  // clash and rename
  assert.strictEqual(s2.upsert(K1, { name: 'ECHO', transport: 'stdio', command: 'x' }).ok, false, 'names are unique, case-insensitive');
  assert.ok(s2.upsert(K1, { name: 'echo2', transport: 'stdio', command: 'x' }, 'echo').ok);
  assert.strictEqual(s2.list(K1).length, 1);
  assert.ok(s2.remove(K1, 'echo2') && s2.list(K1).length === 0);
}

// 3. Without a codec (no OS-protected store): secrets are not written, kept in memory for the run, reported after restart
{
  const f = tmp();
  const s = new McpStore(f, codec(false));
  s.load();
  assert.strictEqual(s.secretsPersist, false);
  s.upsert(K1, { name: 'remote', transport: 'http', url: 'https://example.test/mcp', headers: [{ key: 'Authorization', value: 'Bearer ' + SECRET }] });
  s.setEnabled(K1, 'remote', true, true);
  assert.ok(!fs.readFileSync(f, 'utf8').includes(SECRET), 'never on disk without safeStorage');
  assert.strictEqual(s.forSession(K1).mcpServers.remote.headers?.Authorization, 'Bearer ' + SECRET, 'usable in this run');
  const s2 = new McpStore(f, codec(false));
  s2.load();
  assert.strictEqual(s2.list(K1)[0].needsSecrets, true);
  assert.deepStrictEqual(s2.forSession(K1).mcpServers, {});
  assert.match(s2.forSession(K1).skipped[0].reason, /secret values/);
  s2.upsert(K1, { name: 'remote', transport: 'http', url: 'https://example.test/mcp', headers: [{ key: 'Authorization', value: 'new' }] }, 'remote');
  assert.strictEqual(s2.list(K1)[0].needsSecrets, false);
  // no codec object at all behaves the same
  const s3 = new McpStore(tmp());
  s3.load();
  s3.upsert(K1, { name: 'x', transport: 'stdio', command: 'node', env: [{ key: 'K', value: 'v' }] });
  assert.strictEqual(s3.secretsPersist, false);
}

// 4. Session resolution: ambient switch-off list and per-agent overrides
{
  const s = new McpStore(tmp(), codec());
  s.load();
  s.upsert(K1, { name: 'a', transport: 'stdio', command: 'node', args: ['a.js'] });
  s.upsert(K1, { name: 'b', transport: 'stdio', command: 'node', args: ['b.js'] });
  s.setEnabled(K1, 'a', true, true);
  s.setEnabled(K1, 'b', true, true);
  s.setAmbientDisabled('github-mcp-server', true);
  s.setAmbientDisabled('echo-user', true);
  let r = s.forSession(K1);
  assert.deepStrictEqual(Object.keys(r.mcpServers).sort(), ['a', 'b']);
  assert.deepStrictEqual(r.disabledMcpServers.sort(), ['echo-user', 'github-mcp-server']);
  r = s.forSession(K1, ['b', 'playwright']);
  assert.deepStrictEqual(Object.keys(r.mcpServers), ['a']);
  assert.deepStrictEqual(r.disabledMcpServers.sort(), ['b', 'echo-user', 'github-mcp-server', 'playwright']);
  s.setAmbientDisabled('echo-user', false);
  assert.ok(!s.forSession(K1).disabledMcpServers.includes('echo-user'));
  // an enabled inline server is not also listed as disabled
  s.setAmbientDisabled('a', true);
  assert.ok(!s.forSession(K1).disabledMcpServers.includes('a') && 'a' in s.forSession(K1).mcpServers);
  // a corrupt file means an empty list
  const f = tmp();
  fs.writeFileSync(f, '{not json');
  const bad = new McpStore(f, codec());
  bad.load();
  assert.deepStrictEqual(bad.list(K1), []);
}

// 5. Parser of the Copilot CLI file (read-only: it only gets text). The VS Code parser is section 9.
{
  const c = parseMcpConfig(fx('copilot-mcp-config.json'));
  assert.ok(c.ok);
  assert.strictEqual(c.candidates.length, 4);
  assert.strictEqual(c.skipped, 2, 'the entry without command/url and the non-object are skipped');
  const by = Object.fromEntries(c.candidates.map((x) => [x.name, x]));
  assert.strictEqual(by.playwright.transport, 'stdio');
  assert.strictEqual(by.context7.transport, 'http');
  assert.deepStrictEqual(by.context7.headers, { EXAMPLE_API_KEY: 'dummy-not-a-real-key' });
  assert.ok(by['weird-name'], 'name sanitised');
  assert.ok(by['weird-name'].notes.some((n) => /Renamed/.test(n)));
  assert.strictEqual(by['weird-name'].transport, 'stdio', 'no type + command means stdio');
  assert.strictEqual(by['legacy-sse'].transport, 'sse');
  assert.strictEqual(parseMcpConfig(fx('vscode-mcp.json')).candidates.length, 0, 'a VS Code file is not a CLI file');
  assert.strictEqual(parseMcpConfig('{oops').ok, false);
  assert.strictEqual(parseMcpConfig('{"a":{"command":"node"}}').candidates.length, 1, 'bare top-level format');
}

// 6. The Copilot CLI list: read live from ~/.copilot/mcp-config.json, no setup, read-only (spec 020 FR-009)
{
  const dir = tmpDir('durbar-copilot-');
  let r = cliServers(dir, new Set());
  assert.deepStrictEqual(r.servers.map((a) => a.name), ['github-mcp-server'], 'built-in server is listed even without a config file');
  assert.deepStrictEqual(r.file, { label: CLI_FILE_LABEL, found: false, error: undefined, skipped: 0 });
  assert.ok(!JSON.stringify(r).includes(dir), 'the real path is never part of the view');
  fs.writeFileSync(path.join(dir, 'mcp-config.json'), fx('copilot-mcp-config.json'));
  const before = fs.readFileSync(path.join(dir, 'mcp-config.json'), 'utf8');
  r = cliServers(dir, new Set(['context7', 'github-mcp-server']));
  assert.strictEqual(r.file.found, true);
  assert.strictEqual(r.file.skipped, 2);
  assert.deepStrictEqual(r.servers.map((a) => [a.name, a.enabled]), [['playwright', true], ['context7', false], ['weird name!', true], ['legacy-sse', true], ['github-mcp-server', false]]);
  assert.strictEqual(r.servers[2].name, 'weird name!', 'names are the exact config keys (the runtime matches them)');
  assert.ok(!JSON.stringify(r).includes('dummy-secret-1') && !JSON.stringify(r).includes('dummy-not-a-real-key'), 'no secret values in views');
  assert.strictEqual(fs.readFileSync(path.join(dir, 'mcp-config.json'), 'utf8'), before, 'files are never modified');
  // decision 2026-10-16: the CLI list is not trust-gated (same as Copilot CLI); only folder extras are
  assert.ok(r.servers.every((a) => !('trusted' in a) && !('needsTrust' in a) && !('trust' in a)), 'CLI-list servers carry no trust state');
  // edits of the file show up on the next read (the list is read live, not cached)
  fs.writeFileSync(path.join(dir, 'mcp-config.json'), JSON.stringify({ mcpServers: { fresh: { type: 'local', command: 'node', args: ['x.js'] } } }));
  assert.deepStrictEqual(cliServers(dir, new Set()).servers.map((a) => a.name), ['fresh', 'github-mcp-server']);
  // malformed file: reported, built-in still listed
  fs.writeFileSync(path.join(dir, 'mcp-config.json'), '{oops');
  r = cliServers(dir, new Set());
  assert.strictEqual(r.file.found, true);
  assert.ok(r.file.error, 'a parse error is reported');
  assert.deepStrictEqual(r.servers.map((a) => a.name), ['github-mcp-server']);
  assert.strictEqual(readCandidates(path.join(dir, 'nope.json')), undefined);
  assert.strictEqual(copilotDir({ DURBAR_COPILOT_DIR: '/x' } as NodeJS.ProcessEnv, '/home/u'), '/x');
  assert.strictEqual(copilotDir({} as NodeJS.ProcessEnv, '/home/u'), path.join('/home/u', '.copilot'));
}

// 7. Extras are per folder/workspace only (spec 020 FR-012, FR-014, FR-015)
{
  const f = tmp();
  const s = new McpStore(f, codec());
  s.load();
  const mk = (name: string, extra: Record<string, unknown> = {}) => ({ name, transport: 'stdio', command: 'node', args: [name + '.js'], ...extra });
  assert.ok(s.upsert(K1, mk('only-a', { env: [{ key: 'TOKEN', value: SECRET }] })).ok);
  assert.ok(s.upsert(K2, mk('only-b')).ok);
  assert.ok(s.upsert(K2, mk('only-a')).ok, 'the same name may exist in another folder');
  s.setEnabled(K1, 'only-a', true, true);
  s.setEnabled(K2, 'only-b', true, true);
  assert.deepStrictEqual(s.list(K1).map((x) => x.name), ['only-a']);
  assert.deepStrictEqual(s.list(K2).map((x) => x.name), ['only-b', 'only-a']);
  assert.deepStrictEqual(s.list('/work/none'), []);
  assert.deepStrictEqual(Object.keys(s.forSession(K1).mcpServers), ['only-a'], 'folder A agents get only A extras');
  assert.deepStrictEqual(Object.keys(s.forSession(K2).mcpServers), ['only-b'], 'B: only-a is B\'s own, off and untrusted, so not passed');
  assert.deepStrictEqual(s.forSession('/work/none').mcpServers, {}, 'a folder without extras gets none');
  assert.strictEqual(s.forSession(K2).mcpServers['only-a'], undefined, 'a secret of folder A never reaches folder B');
  assert.ok(!JSON.stringify(s.forSession(K2)).includes(SECRET));
  assert.strictEqual(s.forSession(K1).mcpServers['only-a'].env?.TOKEN, SECRET);
  // trust is per folder (the same definition must be confirmed in each)
  assert.strictEqual(s.setEnabled(K2, 'only-a', true).needsTrust?.name, 'only-a');
  // removing from one folder leaves the other
  assert.ok(s.remove(K2, 'only-a'));
  assert.strictEqual(s.list(K1).length, 1);
  assert.strictEqual(s.remove(K2, 'only-a'), false);
  // a name of the Copilot CLI list is refused
  assert.match(s.upsert(K1, mk('Playwright'), undefined, ['playwright']).error ?? '', /Copilot CLI list/);
  assert.ok(s.upsert(K1, mk('mine'), undefined, ['playwright']).ok);
  // a clashing extra is skipped for sessions (the CLI file gained the name later)
  s.setEnabled(K1, 'mine', true, true);
  const sk = s.forSession(K1, [], ['MINE']);
  assert.strictEqual(sk.mcpServers.mine, undefined);
  assert.match(sk.skipped[0].reason, /same name as a Copilot CLI server/);
  // keys: junk is refused
  for (const bad of ['', 'x'.repeat(5000), undefined as unknown as string]) assert.strictEqual(s.upsert(bad, mk('z')).ok, false);
  // persistence round trip keeps the scoping and the secrets
  const s2 = new McpStore(f, codec());
  s2.load();
  assert.deepStrictEqual(s2.list(K1).map((x) => x.name), ['only-a', 'mine']);
  assert.deepStrictEqual(s2.list(K2).map((x) => x.name), ['only-b']);
  assert.strictEqual(s2.forSession(K1, [], []).mcpServers['only-a'].env?.TOKEN, SECRET);
  assert.ok(!fs.readFileSync(f, 'utf8').includes(SECRET));
  assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).version, 3, "v3: one vault for all secret values (FR-023)");
}

// 7b. Spec 120 T560 slice 5: the values held while the vault is locked (`knownSecretValues`) also hold the credential after a scheme word, in an env value or a header
{
  const f = tmp();
  const s = new McpStore(f, codec());
  s.load();
  const BT = 'tk' + 'Zq8Mn3Vb7Xc2Lk9';
  const up = s.upsert(K1, { name: 'authsrv', transport: 'stdio', command: 'node', args: ['a.js'], env: [{ key: 'AUTH_HEADER', value: 'Bearer ' + BT }] });
  assert.ok(up.ok, 'the extra is saved');
  const kv = s.knownSecretValues(K1);
  assert.ok(kv.includes('Bearer ' + BT) && kv.includes(BT), 'the whole value and its credential are held');
}

// 8. Spec 020 change 2026-11-02: the old app-level lists (milestone 8 `servers`, version 2 `legacy`) are gone. A file that still has them is
// ignored (never parsed, decrypted, shown, applied or deleted); today's store keeps loading, decrypting and saving.
{
  const f = tmp();
  const OLD = 'old-secret-DUMMY-value';
  const oldEnc = codec().encrypt(OLD);
  const servers = [{ name: 'old-one', transport: 'stdio', enabled: true, command: 'node', args: ['old.js'], trust: 'x', env: [{ key: 'K', enc: oldEnc }], headers: [] }];
  const legacy = [{ name: 'old-two', transport: 'http', enabled: true, url: 'https://example.test/mcp', env: [], headers: [{ key: 'H', ref: 'gone' }] }];
  const vault = codec().encrypt(JSON.stringify({ r1: SECRET }));
  const trust = trustHash({ transport: 'stdio', command: 'node', args: ['n.js'] });
  fs.writeFileSync(f, JSON.stringify({ version: 3, servers, legacy, disabledAmbient: ['github-mcp-server'], vault,
    folders: { [K1]: [{ name: 'now', transport: 'stdio', command: 'node', args: ['n.js'], enabled: true, trust, env: [{ key: 'T', ref: 'r1' }], headers: [] }] } }));
  const decrypted: string[] = [];
  const spy: SecretCodec = { ...codec(), decrypt: (b) => (decrypted.push(b), codec().decrypt(b)) };
  const logged: string[] = [];
  const saved = { log: console.log, warn: console.warn, error: console.error };
  console.log = console.warn = console.error = (...a: unknown[]): void => void logged.push(a.join(' '));
  try {
    const s = new McpStore(f, spy);
    s.load();
    // nothing of the old lists is offered, listed or applied
    for (const m of ['legacyList', 'moveLegacy', 'removeLegacy']) assert.strictEqual((s as unknown as Record<string, unknown>)[m], undefined, `${m} is gone`);
    assert.deepStrictEqual(s.list(K1).map((x) => x.name), ['now'], 'only today\'s folder servers are listed');
    assert.deepStrictEqual(s.list(K2), []);
    assert.deepStrictEqual(s.extraNames(), ['now']);
    assert.ok(!JSON.stringify([s.list(K1), s.extraNames(), s.knownSecretValues(K1)]).match(/old-one|old-two/), 'old names appear nowhere');
    assert.deepStrictEqual(s.ambientDisabled(), ['github-mcp-server'], 'the CLI-list switches still load');
    assert.strictEqual(decrypted.length, 0, 'load decrypts nothing');
    // today's store decrypts its vault and starts a session; the old blob is never decrypted, the old servers never passed
    const sess = s.forSession(K1);
    assert.deepStrictEqual(Object.keys(sess.mcpServers), ['now']);
    assert.strictEqual(sess.mcpServers.now.env?.T, SECRET, 'today\'s vault still decrypts');
    assert.deepStrictEqual(decrypted, [vault], 'only the vault was decrypted, never an old blob');
    assert.deepStrictEqual(s.forSession(K2).mcpServers, {});
    // today's store saves (new secret, toggle, remove): a new vault, no plaintext, old lists carried through untouched
    assert.ok(s.upsert(K2, { name: 'fresh', transport: 'stdio', command: 'node', args: ['f.js'], env: [{ key: 'N', value: SECRET + '-2' }] }).ok);
    assert.ok(s.setEnabled(K1, 'now', false).ok);
    const raw = fs.readFileSync(f, 'utf8');
    for (const plain of [SECRET, SECRET + '-2', OLD]) assert.ok(!raw.includes(plain), 'no plaintext secret on disk');
    const disk = JSON.parse(raw);
    assert.deepStrictEqual(disk.servers, servers, 'the old `servers` list stays on disk as it was');
    assert.deepStrictEqual(disk.legacy, legacy, 'the old `legacy` list stays on disk as it was');
    assert.ok(disk.version === 3 && disk.vault && disk.vault !== vault, 'a new vault was written');
    const s2 = new McpStore(f, spy);
    s2.load();
    assert.ok(s2.setEnabled(K1, 'now', true, true).ok);
    assert.strictEqual(s2.forSession(K1).mcpServers.now.env?.T, SECRET);
    assert.strictEqual(s2.forSession(K2).mcpServers.fresh, undefined, 'untrusted fresh stays off');
    assert.ok(s2.setEnabled(K2, 'fresh', true, true).ok);
    assert.strictEqual(s2.forSession(K2).mcpServers.fresh.env?.N, SECRET + '-2', 'a value saved after the old file was read round-trips');
    assert.ok(!decrypted.includes(oldEnc), 'the old per-value blob was never decrypted');
    assert.ok(!logged.join('\n').match(/old-one|old-two|old-secret|ENC1:/), 'nothing from the old lists is logged');
    assert.ok(!fs.readFileSync(f, 'utf8').includes(OLD));
    // an old-only file (no folders): empty, nothing decrypted, nothing applied, still writable
    const g = tmp();
    fs.writeFileSync(g, JSON.stringify({ version: 1, servers }));
    decrypted.length = 0;
    const h = new McpStore(g, spy);
    h.load();
    assert.deepStrictEqual(h.extraNames(), []);
    assert.deepStrictEqual(h.forSession(K1).mcpServers, {});
    assert.strictEqual(h.noPrompt(), true, 'an old list never makes a Keychain prompt wait');
    h.setAmbientDisabled('x', true);
    assert.strictEqual(decrypted.length, 0);
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(g, 'utf8')).servers, servers, 'still on disk after a write');
    // old servers' vault values: the vault is rebuilt from today's servers only, so they go at the next secret change; the old list keeps a dangling ref
    {
      const m = tmp();
      const OLDV = 'old-vault-DUMMY-value';
      const oldList = [{ name: 'old-three', transport: 'stdio', command: 'node', env: [{ key: 'Q', ref: 'oldref' }], headers: [] }];
      const v0 = codec().encrypt(JSON.stringify({ r1: SECRET, oldref: OLDV }));
      fs.writeFileSync(m, JSON.stringify({ version: 3, legacy: oldList, vault: v0,
        folders: { [K1]: [{ name: 'now', transport: 'stdio', command: 'node', args: ['n.js'], enabled: true, trust, env: [{ key: 'T', ref: 'r1' }], headers: [] }] } }));
      const u = new McpStore(m, codec());
      u.load();
      assert.ok(u.upsert(K2, { name: 'more', transport: 'stdio', command: 'node', env: [{ key: 'M', value: 'm-DUMMY-value' }] }).ok);
      const after = JSON.parse(fs.readFileSync(m, 'utf8'));
      assert.deepStrictEqual(after.legacy, oldList, 'the old list stays as inert JSON, dangling ref and all');
      const inVault = JSON.parse(codec().decrypt(after.vault)) as Record<string, string>;
      assert.strictEqual(inVault.oldref, undefined, 'the old server\'s vault value is gone after a secret change');
      assert.ok(!Object.values(inVault).includes(OLDV));
      assert.ok(!fs.readFileSync(m, 'utf8').includes(OLDV));
      const w = new McpStore(m, codec());
      w.load();
      assert.strictEqual(w.forSession(K1).mcpServers.now.env?.T, SECRET, 'today\'s secrets survive');
      assert.ok(w.upsert(K2, { name: 'again', transport: 'stdio', command: 'node' }).ok, 'a dangling ref errors nothing');
      assert.deepStrictEqual(JSON.parse(fs.readFileSync(m, 'utf8')).legacy, oldList);
    }
    // a hostile old list (huge, wrong types, prototype keys) changes nothing
    const k = tmp();
    fs.writeFileSync(k, JSON.stringify({ version: 2, servers: 'x', legacy: [{ __proto__: { polluted: 1 }, name: ['a'] }, null, 5], folders: {} }));
    const t = new McpStore(k, spy);
    t.load();
    assert.deepStrictEqual(t.extraNames(), []);
    assert.strictEqual(({} as Record<string, unknown>).polluted, undefined);
  } finally {
    Object.assign(console, saved);
  }
}

// 9. Per-folder import from VS Code's .vscode/mcp.json (spec 020 FR-020..FR-031, issue #7)
{
  // 9a. JSONC tolerance
  const j = stripJsonc('\ufeff// c\n{"a": "http://x//y", /* b */ "l": [1, 2,], "o": {"k": 1,},\n}');
  assert.ok(j.ok);
  assert.deepStrictEqual(JSON.parse((j as { text: string }).text), { a: 'http://x//y', l: [1, 2], o: { k: 1 } }, 'comments, BOM, trailing commas; // inside a string stays');
  assert.deepStrictEqual(JSON.parse((stripJsonc('{"s": "a\\"//b", "t": "/* not a comment */"}') as { text: string }).text), { s: 'a"//b', t: '/* not a comment */' });
  assert.strictEqual(stripJsonc('{ /* open').ok, false, 'an unclosed block comment is an error');

  const WS = path.join(os.tmpdir(), 'ws-root');
  const p = parseVSCodeMcp(fx('vscode-mcp.jsonc'), { workspaceFolder: WS });
  assert.ok(p.ok, p.error);
  assert.deepStrictEqual(p.inputs, ['api-key', 'region'], 'input ids are only named');
  assert.strictEqual(p.skipped, 3, 'unknown type, no command/url, not an object');
  assert.ok(p.candidates.some((c) => c.originalName === 'ws://odd name' && c.name === 'ws-odd-name'));
  const by = Object.fromEntries(p.candidates.map((c) => [c.originalName, c]));
  // types
  assert.strictEqual(by.playwright.transport, 'stdio', 'no type + command = stdio');
  assert.deepStrictEqual(by.playwright.args, ['@playwright/mcp@latest']);
  assert.strictEqual(by.docs.transport, 'http');
  assert.strictEqual(by['old-sse'].transport, 'sse');
  assert.strictEqual(by['unknown-type'], undefined, 'unknown type is skipped');
  assert.strictEqual(by['no-target'], undefined);
  assert.strictEqual(by['not-an-object'], undefined);
  // ${workspaceFolder} is resolved, nothing else
  assert.deepStrictEqual(by.fs.args, ['-y', '@example/server-filesystem', WS]);
  assert.strictEqual(by['abs-cwd'].workingDirectory, WS + '/sub');
  // env: literal copied; ${input}/${env} references and empty values carry no value; invalid keys ignored with a note; numbers as text
  assert.deepStrictEqual(by.fs.env, [{ key: 'DEBUG', value: 'dummy-literal-value' }, { key: 'TOKEN' }, { key: 'FROM_ENV' }, { key: 'PORT', value: '3000' }, { key: 'EMPTY' }]);
  assert.ok(by.fs.notes.some((n) => /Ignored variable "bad-key"/.test(n)));
  assert.ok(by.fs.notes.some((n) => /TOKEN: contains a \$\{\.\.\.\} reference/.test(n)));
  assert.ok(by.fs.notes.some((n) => /Ignored fields: envFile, sandbox/.test(n)) && by.fs.notes.some((n) => /envFile" is not read/.test(n)), 'ignored fields are listed');
  assert.strictEqual(by.fs.blocked, undefined, 'a server with dropped secret references is still importable (key kept, no value)');
  assert.deepStrictEqual(by.docs.headers, [{ key: 'X-Api-Key', value: 'dummy-header-secret' }, { key: 'Authorization' }]);
  // inputs / unresolved variables in command, args, url, cwd block the entry (arguments are shown and stored in clear)
  assert.match(by['needs-input'].blocked ?? '', /VS Code asks you for \(\$\{input:region\}\)/);
  assert.match(by['needs-env'].blocked ?? '', /not resolved here/);
  assert.match(by['creds-in-url'].blocked ?? '', /credentials/i, 'the app\'s own validation blocks the rest');
  assert.match(by['rel-cwd'].blocked ?? '', /absolute/i);
  assert.strictEqual(by['abs-cwd'].blocked, undefined);
  // remote entry: command/env are ignored with a note
  assert.ok(by['remote-with-command'].notes.some((n) => /Ignored fields: command, env/.test(n)));
  assert.deepStrictEqual(by['remote-with-command'].env, [], 'env of a remote server is not imported');
  // names
  assert.ok(by['weird/name'].name === 'weird-name' && by['weird/name'].notes.some((n) => /Renamed/.test(n)));
  // secret values never appear in notes or blocked text
  assert.ok(!JSON.stringify(p.candidates.map((c) => [c.notes, c.blocked])).match(/dummy-(literal-value|header-secret)/));
  // the form input a candidate makes passes the app's validation (so the store accepts it)
  assert.ok(['playwright', 'fs', 'docs', 'old-sse', 'abs-cwd', 'weird/name'].every((n) => by[n].blocked === undefined));
  // bad files
  assert.strictEqual(parseVSCodeMcp('{oops', { workspaceFolder: WS }).ok, false);
  assert.ok(!/oops/.test(parseVSCodeMcp('{oops', { workspaceFolder: WS }).error ?? ''), 'the parse error does not echo file content');
  assert.strictEqual(parseVSCodeMcp('[1]', { workspaceFolder: WS }).ok, false);
  assert.strictEqual(parseVSCodeMcp('{"servers": []}', { workspaceFolder: WS }).ok, false);
  assert.deepStrictEqual(parseVSCodeMcp('{"inputs": []}', { workspaceFolder: WS }).candidates, [], 'no servers map is not an error');
  assert.deepStrictEqual(parseVSCodeMcp('{"servers": {"a": {"command": "node"}, "A": {"command": "deno"}}}', { workspaceFolder: WS }).candidates.map((c) => c.name), ['a', 'A-2'], 'names that differ only by case stay unique');
  assert.strictEqual(candidateInput(by.docs).env?.length, 0);

  // 9b. Preview (main): masked, no values, digest; files on disk; read-only
  const root = tmpDir('durbar-vsimp-');
  const projA = path.join(root, 'proj-a');
  fs.mkdirSync(path.join(projA, '.vscode'), { recursive: true });
  const fileA = path.join(projA, '.vscode', 'mcp.json');
  fs.writeFileSync(fileA, fx('vscode-mcp.jsonc'));
  const beforeA = fs.readFileSync(fileA, 'utf8');
  const cliDir = tmpDir('durbar-copilot-');
  fs.writeFileSync(path.join(cliDir, 'mcp-config.json'), fx('copilot-mcp-config.json'));
  const cliBefore = fs.readFileSync(path.join(cliDir, 'mcp-config.json'), 'utf8');
  const cliNamesNow = cliServers(cliDir, new Set()).servers.map((x) => x.name);
  const pv = previewFolderImport([projA], [], ['github-mcp-server', 'playwright-cli']);
  assert.ok(pv.ok && pv.label === '.vscode/mcp.json');
  assert.ok(!JSON.stringify(pv).includes('dummy-literal-value') && !JSON.stringify(pv).includes('dummy-header-secret'), 'previews never carry a secret value');
  assert.ok(!JSON.stringify(pv).includes(fileA.replace(/\\/g, '\\\\')) , 'the path of the file is not part of the preview (only a label); a resolved ${workspaceFolder} in a command is shown because the trust dialog shows it too');
  const it = Object.fromEntries(pv.items.map((x) => [x.originalName, x]));
  assert.deepStrictEqual(it.fs.env.map((r) => [r.key, r.hasValue]), [['DEBUG', true], ['TOKEN', false], ['FROM_ENV', false], ['PORT', true], ['EMPTY', false]]);
  assert.strictEqual(it['needs-input'].blocked !== undefined, true);
  assert.strictEqual(pv.files[0].state, 'ok');
  assert.deepStrictEqual(pv.files[0].inputs, ['api-key', 'region']);
  assert.strictEqual(fs.readFileSync(fileA, 'utf8'), beforeA, 'the VS Code file is never modified');

  // missing / bad / huge files
  const empty = path.join(root, 'empty');
  fs.mkdirSync(empty);
  let bad = previewFolderImport([empty], [], []);
  assert.ok(!bad.ok && /No \.vscode\/mcp\.json/.test(bad.error ?? ''));
  fs.mkdirSync(path.join(empty, '.vscode'));
  fs.writeFileSync(path.join(empty, '.vscode', 'mcp.json'), '{ "servers": { oops } }');
  bad = previewFolderImport([empty], [], []);
  assert.ok(!bad.ok && /Not valid JSON/.test(bad.error ?? '') && bad.items.length === 0);
  fs.writeFileSync(path.join(empty, '.vscode', 'mcp.json'), 'x'.repeat(1024 * 1024 + 1));
  bad = previewFolderImport([empty], [], []);
  assert.ok(!bad.ok && /larger than 1 MiB/.test(bad.error ?? ''));
  assert.strictEqual(readVSCodeFile(path.join(empty, 'nope')).state, 'missing');
  fs.writeFileSync(path.join(empty, '.vscode', 'mcp.json'), '{"servers":{}}');
  const none = previewFolderImport([empty], [], []);
  assert.ok(none.ok && none.items.length === 0, 'a file without servers is an empty preview');

  // 9c. Apply through the store: this folder only, off, untrusted, trust prompt on first enable
  const f = tmp();
  const st = new McpStore(f, codec());
  st.load();
  const KA = projA; // the folder key
  const KB = path.join(root, 'proj-b');
  const reserved = ['github-mcp-server', 'playwright-cli'];
  const ids = ['playwright', 'fs', 'docs', 'weird/name'].map((n) => pv.items.find((x) => x.originalName === n)?.id as string);
  const noDigest = applyFolderImport(st, KA, [projA], ids, 'stale', reserved);
  assert.ok(!noDigest.ok && /changed since the preview/.test(noDigest.error ?? ''), 'a changed file is refused');
  assert.deepStrictEqual(st.list(KA), []);
  const r = applyFolderImport(st, KA, [projA], ids, pv.digest, reserved);
  assert.ok(r.ok, JSON.stringify(r));
  assert.deepStrictEqual(r.imported.sort(), ['docs', 'fs', 'playwright', 'weird-name']);
  assert.deepStrictEqual(r.failed, []);
  assert.strictEqual(st.list(KB).length, 0, 'other folders get nothing');
  assert.deepStrictEqual(st.forSession(KA).mcpServers, {}, 'imported servers are not passed to sessions (off)');
  const views = st.list(KA);
  assert.ok(views.every((v) => !v.enabled && !v.trusted), 'off and untrusted');
  const fsv = views.find((v) => v.name === 'fs');
  assert.deepStrictEqual(fsv?.env, [{ key: 'DEBUG', set: true }, { key: 'TOKEN', set: false }, { key: 'FROM_ENV', set: false }, { key: 'PORT', set: true }, { key: 'EMPTY', set: false }]);
  assert.ok(fsv?.needsSecrets, 'dropped references leave a key with no value: the server cannot start until it is entered');
  assert.ok(!JSON.stringify(views).includes('dummy-literal-value') && !JSON.stringify(views).includes('dummy-header-secret'), 'views are masked');
  const disk = fs.readFileSync(f, 'utf8');
  assert.ok(!disk.includes('dummy-literal-value') && !disk.includes('dummy-header-secret'), 'secret values are encrypted on disk');
  assert.ok(disk.includes('ENC1:'));
  // trust prompt on first start: enabling returns needsTrust with the exact command (workspace folder resolved)
  const need = st.setEnabled(KA, 'fs', true);
  assert.ok(!need.ok && need.needsTrust?.command === 'npx' && need.needsTrust.args?.[2] === projA);
  // fs still needs secrets: even trusted it is not passed until they are entered
  assert.ok(st.setEnabled(KA, 'fs', true, true).ok);
  assert.ok(st.forSession(KA).skipped.some((x) => x.name === 'fs' && /secret/.test(x.reason)));
  assert.ok(st.setEnabled(KA, 'playwright', true, true).ok);
  assert.deepStrictEqual(Object.keys(st.forSession(KA).mcpServers), ['playwright']);
  // blocked / unknown ids fail without creating anything
  const again = previewFolderImport([projA], st.list(KA), reserved);
  const blockedId = again.items.find((x) => x.originalName === 'needs-input')?.id as string;
  const rb = applyFolderImport(st, KA, [projA], [blockedId, '0:nope'], again.digest, reserved);
  assert.ok(!rb.ok && rb.imported.length === 0 && rb.failed.length === 2);
  // importing again: the same definitions are "already added" and cannot be imported twice
  const done = Object.fromEntries(again.items.map((x) => [x.originalName, x]));
  assert.ok(done.playwright.alreadyAdded && done.fs.alreadyAdded && done.docs.alreadyAdded && done['weird/name'].alreadyAdded);
  assert.ok(!done['old-sse'].alreadyAdded);
  const dup = applyFolderImport(st, KA, [projA], [done.playwright.id], again.digest, reserved);
  assert.ok(!dup.ok && dup.failed[0].error === 'Already added.' && st.list(KA).filter((v) => v.name === 'playwright').length === 1);
  // a name clash with the CLI list or with a different extra gets -vscode
  const f2 = tmp();
  const st2 = new McpStore(f2, codec());
  st2.load();
  assert.ok(st2.upsert(KA, { name: 'docs', transport: 'http', url: 'https://other.example.test/mcp' }).ok);
  const pv2 = previewFolderImport([projA], st2.list(KA), ['playwright']);
  const m = Object.fromEntries(pv2.items.map((x) => [x.originalName, x]));
  assert.strictEqual(m.docs.name, 'docs-vscode');
  assert.strictEqual(m.playwright.name, 'playwright-vscode');
  assert.ok(m.docs.notes.some((n) => /already taken/.test(n)));
  const r2 = applyFolderImport(st2, KA, [projA], [m.docs.id, m.playwright.id], pv2.digest, ['playwright']);
  assert.deepStrictEqual(r2.imported.sort(), ['docs-vscode', 'playwright-vscode']);
  assert.ok(st2.list(KA).every((v) => !v.enabled), 'nothing is switched on by importing');
  // a workspace: the files of several folders, each entry says where it comes from, ids are per folder
  const projB = path.join(root, 'proj-c');
  fs.mkdirSync(path.join(projB, '.vscode'), { recursive: true });
  fs.writeFileSync(path.join(projB, '.vscode', 'mcp.json'), '{ "servers": { "playwright": { "command": "npx", "args": ["@playwright/mcp@latest", "--b"] } } }');
  const ws = previewFolderImport([projA, projB, path.join(root, 'none')], [], []);
  assert.deepStrictEqual(ws.files.map((x) => x.state), ['ok', 'ok', 'missing']);
  const pw = ws.items.filter((x) => x.originalName === 'playwright');
  assert.deepStrictEqual(pw.map((x) => [x.from, x.name]), [['proj-a', 'playwright'], ['proj-c', 'playwright-vscode']]);
  assert.notStrictEqual(pw[0].id, pw[1].id);
  // nothing outside the folder store changed: the CLI file (if the machine has one) was not touched
  assert.strictEqual(fs.readFileSync(path.join(cliDir, 'mcp-config.json'), 'utf8'), cliBefore, 'the Copilot CLI file is not touched');
  assert.deepStrictEqual(cliServers(cliDir, new Set()).servers.map((x) => x.name), cliNamesNow, 'the global list is unchanged by a per-folder import');
  assert.strictEqual(fs.readFileSync(fileA, 'utf8'), beforeA);
}
// 10. Names of every folder's extras for Settings > Places (spec 024 FR-015, issue #116)
{
  const f = tmp();
  const s = new McpStore(f, codec());
  s.load();
  assert.deepStrictEqual(s.extraNames(), [], 'empty store');
  const stdio = (name: string) => ({ name, transport: 'stdio', command: '/secret/bin/tool-cmd', args: ['--token-arg'], workingDirectory: '/secret/cwd' });
  assert.ok(s.upsert(K1, stdio('docs-search')).ok); // off, untrusted
  assert.ok(s.upsert(K1, stdio('on-one')).ok && s.setEnabled(K1, 'on-one', true, true).ok); // on + trusted
  assert.ok(s.upsert(K1, { name: 'with-secret', transport: 'http', url: 'https://example.test/mcp', headers: [{ key: 'X-Api-Key', value: SECRET }] }).ok);
  assert.ok(s.upsert(K2, stdio('docs-search')).ok, 'same name in another folder');
  assert.ok(s.upsert(K2, stdio('notes')).ok && s.upsert(K2, stdio('Notes')).ok === false, 'case variants clash inside one folder');
  assert.ok(s.upsert(K1, stdio('Notes')).ok, 'a case variant in another folder is a different exact name');
  assert.ok(s.upsert(K2, stdio('constructor')).ok);
  assert.deepStrictEqual(s.extraNames(), ['Notes', 'constructor', 'docs-search', 'notes', 'on-one', 'with-secret'], 'every state, each exact name once, sorted');
  const out = JSON.stringify(s.extraNames());
  for (const leak of ['/secret', 'tool-cmd', '--token-arg', 'example.test', SECRET, K1, K2, 'X-Api-Key']) assert.ok(!out.includes(leak), 'names only: ' + leak);
  assert.ok(s.extraNames().every((n) => typeof n === 'string'));
  // secrets missing: a header with no stored value (saved without an OS store) is still listed
  {
    const nf = tmp();
    const ns = new McpStore(nf, codec(true));
    ns.load();
    assert.ok(ns.upsert(K1, { name: 'needs-secret', transport: 'http', url: 'https://example.test/mcp', headers: [{ key: 'X-Api-Key', value: SECRET }] }).ok);
    const ls = new McpStore(nf, codec(false)); // reload where the secret cannot be decrypted
    ls.load();
    assert.strictEqual(ls.list(K1)[0].needsSecrets, true, 'the secret is missing');
    assert.deepStrictEqual(ls.extraNames(), ['needs-secret'], 'listed although its secrets are missing');
  }
  // reserved names (CLI list, built-in) are left out ignoring case; the others stay
  assert.deepStrictEqual(s.extraNames(['NOTES', 'On-One']), ['constructor', 'docs-search', 'with-secret'], 'reserved ignores case and removes every case variant');
  // does not touch the store
  assert.strictEqual(s.list(K1).length, 4);
  // a removed extra disappears, but only when no other folder has it
  assert.ok(s.remove(K1, 'docs-search'));
  assert.ok(s.extraNames().includes('docs-search'), 'folder B still has it');
  assert.ok(s.remove(K2, 'docs-search'));
  assert.ok(!s.extraNames().includes('docs-search'), 'removed everywhere: gone');
  // survives a reload of the same file
  const again = new McpStore(f, codec());
  again.load();
  assert.deepStrictEqual(again.extraNames(), s.extraNames(), 'same names after load()');
  // old app-level lists are not listed; a hand-edited prototype key or bad name is dropped
  const g = tmp();
  const doc = {
    version: 2,
    folders: { [K1]: [
      { name: 'good', transport: 'stdio', command: 'node' },
      { name: '__proto__', transport: 'stdio', command: 'node' },
      { name: 'bad name', transport: 'stdio', command: 'node' },
      { name: 'x'.repeat(49), transport: 'stdio', command: 'node' },
    ] },
    legacy: [{ name: 'old-fetch', transport: 'stdio', command: 'uvx' }],
  };
  fs.writeFileSync(g, JSON.stringify(doc));
  const h = new McpStore(g, codec());
  h.load();
  assert.deepStrictEqual(h.extraNames(), ['good'], 'old-list, __proto__, bad and too long names are not listed');
  assert.strictEqual(({} as Record<string, unknown>).good, undefined, 'no pollution');
  // a broken file gives an empty list
  const b = tmp();
  fs.writeFileSync(b, '{ not json');
  const bs = new McpStore(b, codec());
  bs.load();
  assert.deepStrictEqual(bs.extraNames(['x']), []);
  // the cap: 600 distinct names over 7 folders -> 500, sorted
  const cf = tmp();
  const big: Record<string, unknown[]> = {};
  for (let i = 0; i < 600; i++) (big['/work/f' + (i % 7)] ??= []).push({ name: 'srv' + String(i).padStart(3, '0'), transport: 'stdio', command: 'node' });
  fs.writeFileSync(cf, JSON.stringify({ version: 2, folders: big, legacy: [] }));
  const cs = new McpStore(cf, codec());
  cs.load();
  const capped = cs.extraNames();
  assert.strictEqual(capped.length, 500, 'capped at 500');
  assert.deepStrictEqual(capped, [...capped].sort(), 'sorted');
  assert.strictEqual(capped[0], 'srv000');
  assert.strictEqual(capped[499], 'srv499', 'the first 500 by name');
}
// 11. Keychain at most once (FR-023, owner report 2026-10-21 "a ton of Keychain prompts on Mac"): on macOS every codec call can
// read the Keychain. A counting fake proves: loading N servers with secrets decrypts nothing, a session decrypts at most once,
// secrets of servers that do not start are never decrypted, and toggles and edits that keep a value do not decrypt.
{
  const counting = () => {
    const c = { available: 0, decrypt: 0, encrypt: 0 };
    const base = codec();
    const fake: SecretCodec = {
      available: () => (c.available++, true),
      encrypt: (x) => (c.encrypt++, base.encrypt(x)),
      decrypt: (x) => (c.decrypt++, base.decrypt(x)),
    };
    return { c, fake };
  };
  const stdio = (name: string, n: number) => ({ name, transport: 'stdio', command: 'node', args: [name + '.js'], env: Array.from({ length: n }, (_, i) => ({ key: 'K' + i, value: `${SECRET}-${name}-${i}` })) });
  const f = tmp();
  {
    const w = new McpStore(f, codec());
    w.load();
    for (let i = 0; i < 6; i++) assert.ok(w.upsert(K1, stdio('on' + i, 3)).ok && w.setEnabled(K1, 'on' + i, true, true).ok);
    for (let i = 0; i < 4; i++) assert.ok(w.upsert(K2, stdio('off' + i, 2)).ok); // folder B: off, never started
    assert.ok(w.upsert(K1, stdio('k1off', 2)).ok); // folder A: off
  }
  const disk = fs.readFileSync(f, 'utf8');
  assert.ok(!disk.includes(SECRET), 'no plain value on disk');
  assert.strictEqual((disk.match(/ENC1:/g) ?? []).length, 1, 'one encrypted blob for all 28 values');
  // launch: load, list every folder, Settings flag, names: no decrypt
  const { c, fake } = counting();
  const s = new McpStore(f, fake);
  s.load();
  assert.strictEqual(c.decrypt, 0, 'load decrypts nothing');
  assert.ok(s.list(K1).every((v) => v.env.every((e) => e.set) && !v.needsSecrets), 'stored values show as set without decrypting');
  assert.ok(s.list(K2).every((v) => !v.needsSecrets));
  void s.secretsPersist, s.extraNames();
  assert.strictEqual(c.decrypt, 0, 'views, names and the Settings flag decrypt nothing');
  assert.ok(c.available <= 1, 'the store asks the codec at most once whether it can store secrets');
  // a session in folder B (all off) or with every server switched off for the agent: nothing to start, no decrypt
  assert.deepStrictEqual(s.forSession(K2).mcpServers, {});
  assert.deepStrictEqual(s.forSession(K1, ['on0', 'on1', 'on2', 'on3', 'on4', 'on5']).mcpServers, {});
  assert.strictEqual(c.decrypt, 0, 'secrets of servers that do not start are never decrypted');
  // toggles and an edit that keeps the value write the same vault: no decrypt, no encrypt
  assert.ok(s.setEnabled(K2, 'off0', true, true).ok && s.setEnabled(K2, 'off0', false).ok);
  assert.ok(s.upsert(K1, { ...stdio('k1off', 0), env: [{ key: 'K0' }, { key: 'K1' }] }, 'k1off').ok);
  s.setAmbientDisabled('github-mcp-server', true);
  assert.deepStrictEqual([c.decrypt, c.encrypt], [0, 0], 'toggles and kept values neither decrypt nor encrypt');
  // the first session with servers to start: ONE decrypt for six servers (18 values); more sessions: none
  const sess = s.forSession(K1);
  assert.deepStrictEqual(Object.keys(sess.mcpServers).sort(), ['on0', 'on1', 'on2', 'on3', 'on4', 'on5']);
  assert.strictEqual(sess.mcpServers.on3.env?.K2, `${SECRET}-on3-2`);
  assert.strictEqual(c.decrypt, 1, 'one decrypt for every server');
  s.forSession(K1);
  s.forSession(K2);
  assert.strictEqual(c.decrypt, 1, 'never twice in one run');
  // after a reload the kept value of k1off and the toggles survived
  const r = new McpStore(f, codec());
  r.load();
  assert.ok(r.setEnabled(K1, 'k1off', true, true).ok);
  assert.strictEqual(r.forSession(K1).mcpServers.k1off.env?.K1, `${SECRET}-k1off-1`, 'a kept value survives edits made while locked');
  // a new value: one decrypt (to keep the others) and one encrypt; a removed server's values leave the vault
  const { c: c2, fake: fake2 } = counting();
  const e = new McpStore(f, fake2);
  e.load();
  assert.ok(e.upsert(K2, stdio('off1', 1), 'off1').ok);
  assert.deepStrictEqual([c2.decrypt, c2.encrypt], [1, 1], 'a changed value: one decrypt, one encrypt');
  assert.ok(e.remove(K2, 'off2'));
  assert.strictEqual(c2.decrypt, 1, 'still one decrypt per run');
  const blob = JSON.parse(fs.readFileSync(f, 'utf8')).vault as string;
  const vault = codec().decrypt(blob);
  assert.ok(vault.includes(`${SECRET}-off1-0`) && !vault.includes(`${SECRET}-off1-1`), 'the new value replaced the old ones');
  assert.ok(!vault.includes(`${SECRET}-off2-`), 'a removed server leaves nothing in the vault');
  assert.ok(vault.includes(`${SECRET}-off3-1`) && vault.includes(`${SECRET}-on5-2`), 'the other values are kept');
  // a renamed key drops its old value from the vault
  const n = new McpStore(f, codec());
  n.load();
  assert.ok(n.upsert(K2, { ...stdio('off3', 0), env: [{ key: 'RENAMED' }, { key: 'K1' }] }, 'off3').ok);
  const v2 = codec().decrypt(JSON.parse(fs.readFileSync(f, 'utf8')).vault);
  assert.ok(!v2.includes(`${SECRET}-off3-0`) && v2.includes(`${SECRET}-off3-1`), 'a dropped key leaves the vault');
  assert.strictEqual(n.list(K2).find((x) => x.name === 'off3')?.needsSecrets, true, 'the renamed key has no value');
  // a vault that cannot be decrypted (Keychain refused): values show as missing, servers are skipped, nothing throws
  const bad = new McpStore(f, { available: () => true, encrypt: () => { throw new Error('denied'); }, decrypt: () => { throw new Error('denied'); } });
  bad.load();
  const bs = bad.forSession(K1);
  assert.deepStrictEqual(bs.mcpServers, {});
  assert.ok(bs.skipped.every((x) => /secret values/.test(x.reason)) && bs.skipped.length === 7, "six on-servers and k1off");
  assert.strictEqual(bad.list(K1)[0].needsSecrets, true);
  assert.ok(bad.setEnabled(K1, 'on0', false).ok, 'a toggle still saves');
  assert.ok(JSON.parse(fs.readFileSync(f, 'utf8')).vault, 'a toggle after a failed unlock keeps the vault on disk');
}

// 12. A file of the older format (one `enc` blob per value) is read without decrypting and moved into one vault on the first unlock
{
  const f = tmp();
  const enc = codec().encrypt;
  const doc = { version: 2, folders: { [K1]: [
    { name: 'a', transport: 'stdio', command: 'node', args: ['a.js'], enabled: true, trust: trustHash({ transport: 'stdio', command: 'node', args: ['a.js'] }), env: [{ key: 'X', enc: enc('va') }, { key: 'Y', enc: enc('vb') }] },
    { name: 'b', transport: 'stdio', command: 'node', args: ['b.js'], enabled: false, env: [{ key: 'Z', enc: enc('vc') }] },
  ] }, legacy: [] };
  fs.writeFileSync(f, JSON.stringify(doc));
  let dec = 0;
  const fake: SecretCodec = { available: () => true, encrypt: codec().encrypt, decrypt: (x) => (dec++, codec().decrypt(x)) };
  const s = new McpStore(f, fake);
  s.load();
  assert.strictEqual(dec, 0, 'an old file is not decrypted on load');
  assert.ok(s.list(K1).every((v) => !v.needsSecrets));
  assert.ok(s.setEnabled(K1, 'b', false).ok);
  assert.strictEqual(dec, 0, 'a toggle keeps the old blobs as they are');
  assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).folders[K1][0].env[0].enc, doc.folders[K1][0].env[0].enc);
  assert.deepStrictEqual(s.forSession(K1).mcpServers.a.env, { X: 'va', Y: 'vb' });
  const after = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(after.vault && !JSON.stringify(after.folders).includes('"enc"'), 'migrated: one vault, no per-value blob');
  const r = new McpStore(f, fake);
  r.load();
  dec = 0;
  assert.ok(r.setEnabled(K1, 'b', true, true).ok);
  assert.deepStrictEqual(r.forSession(K1).mcpServers.b.env, { Z: 'vc' }, 'the off server\'s value was migrated too');
  assert.strictEqual(dec, 1, 'after the migration a session decrypts once');
}

// Spec 019 change 2026-10-31: an unreadable store is moved aside before the first write, its bytes intact, the vault never unlocked.
{
  const fsMut = require('fs') as { renameSync: typeof fs.renameSync }; // the module object the store's `fs` reads through
  const asides = (f: string): string[] => fs.readdirSync(path.dirname(f)).filter((n) => n.startsWith(`${path.basename(f)}.unreadable-`)).map((n) => path.join(path.dirname(f), n));
  const good = { version: 3, folders: { [K1]: [{ name: 'kept', transport: 'stdio', command: 'node', args: ['k.js'], enabled: false, env: [{ key: 'K', ref: 'r1' }] }] }, legacy: [], disabledAmbient: [], vault: 'ENC1:the-only-copy' };
  const whole = JSON.stringify(good);
  const truncated = whole.slice(0, Math.floor(whole.length / 2));
  const oversize = whole + ' '.repeat(2 * 1024 * 1024);
  const counting = (): { c: SecretCodec; dec: () => number } => {
    let n = 0;
    const base = codec();
    return { c: { ...base, decrypt: (b) => (n++, base.decrypt(b)) }, dec: () => n };
  };
  const NEW = { name: 'fresh', transport: 'stdio', command: 'node', args: ['f.js'] };
  const actions: [string, (s: McpStore) => unknown][] = [
    ['add a server', (s) => assert.ok(s.upsert(K1, { ...NEW, env: [{ key: 'E', value: SECRET }] }).ok)],
    ['switch a list server off', (s) => s.setAmbientDisabled('a', true)],
    ['turn a tool off', (s) => assert.ok(s.setToolsOff(K1, 'a', ['t1']).ok)],
  ];
  const warned: string[] = [];
  const warn = console.warn;
  console.warn = (...a: unknown[]): void => void warned.push(a.join(' '));
  for (const [label, bytes] of [['truncated', truncated], ['oversize', oversize], ['JSON null', 'null'], ['JSON array', '[1]'], ['JSON number', '5']] as const) {
    for (const [what, act] of actions) {
      const f = tmp();
      fs.writeFileSync(f, bytes, { mode: 0o644 });
      const { c, dec } = counting();
      const s = new McpStore(f, c);
      s.load();
      assert.deepStrictEqual(s.list(K1), [], `${label}: loads as empty`);
      assert.strictEqual(fs.readFileSync(f, 'utf8'), bytes, `${label}: loading alone changes nothing`);
      assert.deepStrictEqual(asides(f), [], `${label}: loading alone moves nothing`);
      act(s);
      s.setAmbientDisabled('second', true);
      const moved = asides(f);
      assert.strictEqual(moved.length, 1, `${label}, ${what}: moved aside once`);
      assert.strictEqual(fs.readFileSync(moved[0], 'utf8'), bytes, `${label}, ${what}: the original bytes survive`);
      if (process.platform !== 'win32') assert.strictEqual(fs.statSync(moved[0]).mode & 0o777, 0o600, `${label}: the moved file is private`);
      assert.strictEqual(dec(), 0, `${label}, ${what}: the vault is not unlocked`);
      assert.ok(!fs.readFileSync(f, 'utf8').includes('the-only-copy'), `${label}: the new file is a clean store`);
      const again = new McpStore(f, codec());
      again.load();
      if (what === 'add a server') assert.deepStrictEqual(again.list(K1).map((v) => v.name), ['fresh'], `${label}: the action is what is saved`);
      if (what === 'switch a list server off') assert.deepStrictEqual(again.ambientDisabled(), ['a', 'second']);
      if (what === 'turn a tool off') assert.deepStrictEqual(again.toolsOffFor(K1), { a: ['t1'] });
      again.setAmbientDisabled('later', true);
      assert.strictEqual(asides(f).length, 1, `${label}: a readable file is not moved again`);
    }
  }
  assert.ok(warned.length && warned.every((l) => !l.includes('the-only-copy') && !l.includes('kept') && !l.includes(os.tmpdir())), 'the log names the file only, no contents and no folder');
  // Two moves in the same instant never overwrite one another.
  {
    const f = tmp();
    const iso = Date.prototype.toISOString;
    Date.prototype.toISOString = function (): string { return '2026-10-31T00:00:00.000Z'; };
    try {
      for (const b of ['{first', '{second', '{third']) {
        fs.writeFileSync(f, b);
        const s = new McpStore(f);
        s.load();
        s.setAmbientDisabled('a', true);
      }
    } finally {
      Date.prototype.toISOString = iso;
    }
    assert.deepStrictEqual(asides(f).map((m) => fs.readFileSync(m, 'utf8')).sort(), ['{first', '{second', '{third']);
    assert.ok(asides(f).every((m) => !path.basename(m).includes(':')), 'no ":" in a file name (Windows)');
  }
  // It cannot be moved (a Windows lock): the action fails, the file stays as it was, and a later action tries again.
  {
    const f = tmp();
    fs.writeFileSync(f, truncated);
    const s = new McpStore(f, codec());
    s.load();
    const real = fsMut.renameSync;
    fsMut.renameSync = ((a: fs.PathLike, b: fs.PathLike) => {
      if (a === f) throw Object.assign(new Error('locked'), { code: 'EBUSY' });
      return real(a, b);
    }) as typeof fs.renameSync;
    try {
      assert.throws(() => s.upsert(K1, NEW), /locked/, 'the save is refused, the IPC handler says so');
    } finally {
      fsMut.renameSync = real;
    }
    assert.strictEqual(fs.readFileSync(f, 'utf8'), truncated, 'a refused save leaves the file as it was');
    assert.deepStrictEqual(asides(f), []);
    s.setAmbientDisabled('a', true);
    assert.strictEqual(fs.readFileSync(asides(f)[0], 'utf8'), truncated, 'the next action moves it');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).folders[K1][0].name, 'fresh', 'and keeps the refused action');
  }
  // A read error that is not "missing" (here a folder in its place) is unreadable too, and nothing inside it is lost.
  {
    const f = tmp();
    fs.mkdirSync(f);
    fs.writeFileSync(path.join(f, 'inside'), 'x');
    const s = new McpStore(f);
    s.load();
    s.setAmbientDisabled('a', true);
    assert.strictEqual(fs.readFileSync(path.join(asides(f)[0], 'inside'), 'utf8'), 'x');
    assert.ok(fs.statSync(f).isFile());
  }
  // The file vanished between the load and the action: the action goes on.
  {
    const f = tmp();
    fs.writeFileSync(f, truncated);
    const s = new McpStore(f);
    s.load();
    fs.unlinkSync(f);
    s.setAmbientDisabled('a', true);
    s.setAmbientDisabled('b', true);
    assert.deepStrictEqual(asides(f), [], 'the file it just wrote is not moved');
    assert.deepStrictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).disabledAmbient, ['a', 'b']);
  }
  // A missing file and a good file stay normal: nothing moved, nothing lost.
  {
    const f = tmp();
    const s = new McpStore(f, codec());
    s.load();
    s.setAmbientDisabled('a', true);
    assert.deepStrictEqual(asides(f), [], 'a missing file is normal');
    const g = tmp();
    fs.writeFileSync(g, whole);
    const { c, dec } = counting();
    const r = new McpStore(g, c);
    r.load();
    r.setAmbientDisabled('a', true);
    assert.deepStrictEqual(asides(g), [], 'a good file is not moved');
    assert.strictEqual(JSON.parse(fs.readFileSync(g, 'utf8')).vault, good.vault, 'and keeps its vault');
    assert.strictEqual(r.list(K1)[0].name, 'kept');
    assert.strictEqual(dec(), 0);
  }
  console.warn = warn;
}
console.log('mcp tests passed');
