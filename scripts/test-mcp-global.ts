/**
 * Spec 069 (FR-041): the agent apps' user-level MCP lists. Parsers and editors per format with fixtures, backups, atomic write,
 * changed-since refusal, token expiry, masked previews and no secret value in any reply. `npm run test:mcpglobal`. No Electron,
 * no network, no credits; every file lives in a temp folder.
 */
import * as assert from 'assert';
import { assertCpuUnder } from './hang-backstop';
import { mcpConfigOf } from '../src/adapters/claude';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { spawnSync } from 'child_process';
import { stripTomlComment, tomlStringArray, tomlUnquote } from '../src/main/codextoml';
import { readCodexMcpToml } from '../src/main/foldersetup';
import './mcpshown-base';
import { shownError } from '../src/main/mcpshown';
const maskMcpError = (t: string, v: readonly string[] = []): string | undefined => shownError(t, v);
import { copilotListValues, mcpSecretValues, plainSettingValue, secretSettingName } from '../src/main/heldvalues';
import { secretFlag } from '../src/shared/redact';
import { addToText, claudeOffKey, codexBlock, differences, mergeSessionServers, neededVars, neutralFrom, uncopyable, globalFiles, headerVar, jsonEntry, MASK, offOf, previewText, readGlobal, removeFromText, sourcesFor, textHash, tomlStr } from '../src/main/mcpglobal';
import { backupAndWrite, COPILOT_REF_NOTE, GlobalLists, KEEP_BACKUPS, ownerOnlyMode, pruneBackups, readFileSafe, sessionGlobalFor, TOKEN_MS, writeTarget } from '../src/main/mcpglobalio';
import type { AgentInfo } from '../src/shared/api';
import { McpStore } from '../src/main/mcpstore';
import type { McpServerInput } from '../src/shared/mcp';
import { nodeAtomicIo } from '../src/main/atomicwrite';
import type { AtomicIo } from '../src/main/atomicwrite';
import { tmpDir } from './test-tmp';

const SECRET = 'sk-planted-SECRET-0123456789abcdef';
const SECRET2 = 'hdr-planted-SECRET-zyxwvu987654';
const stdio: McpServerInput = { name: 'notes', transport: 'stdio', command: 'npx', args: ['-y', '@acme/notes-mcp', 'C:\\Users\\me\\notes'], env: [{ key: 'NOTES_TOKEN', value: SECRET }], headers: [] };
const remote: McpServerInput = { name: 'docs', transport: 'http', url: 'https://mcp.example.com/mcp', headers: [{ key: 'X-Api-Key', value: SECRET2 }], env: [] };
let n = 0;
const ok = (name: string, f: () => void): void => {
  f();
  n++;
  console.log('ok', name);
};
const tmp = (): string => tmpDir('durbar-069-');

// ---------------------------------------------------------------- paths (FR-001)
ok('paths per app, env overrides, ~ labels', () => {
  const home = path.join(path.sep, 'home', 'u');
  const f = globalFiles({}, home);
  assert.strictEqual(f.copilot.file, path.join(home, '.copilot', 'mcp-config.json'));
  assert.strictEqual(f.claude.file, path.join(home, '.claude.json'));
  assert.strictEqual(f.codex.file, path.join(home, '.codex', 'config.toml'));
  assert.strictEqual(f.claude.label, path.join('~', '.claude.json'));
  assert.ok(!f.codex.label.includes('home'), 'no user folder in a label');
  const g = globalFiles({ CLAUDE_CONFIG_DIR: '/cfg/claude', CODEX_HOME: '/cfg/codex', DURBAR_COPILOT_DIR: '/t/cop' }, home);
  assert.strictEqual(g.claude.file, path.join('/cfg/claude', '.claude.json'));
  assert.strictEqual(g.codex.file, path.join('/cfg/codex', 'config.toml'));
  assert.strictEqual(g.copilot.file, path.join('/t/cop', 'mcp-config.json'));
  const h = globalFiles({ CLAUDE_CONFIG_DIR: '/a', DURBAR_CLAUDE_CONFIG_DIR: '/dev', DURBAR_CODEX_HOME: '/devx', CODEX_HOME: '/b' }, home);
  assert.strictEqual(h.claude.file, path.join('/dev', '.claude.json'));
  assert.strictEqual(h.codex.file, path.join('/devx', 'config.toml'));
});

// ---------------------------------------------------------------- entries (FR-003, FR-004)
ok('JSON entries: reference mode writes ${NAME}, plain writes the value, masked hides it', () => {
  const ref = jsonEntry('copilot', stdio, 'ref');
  assert.deepStrictEqual(ref, { type: 'local', command: 'npx', args: stdio.args, env: { NOTES_TOKEN: '${NOTES_TOKEN}' }, tools: ['*'] });
  assert.deepStrictEqual(jsonEntry('claude', stdio, 'plain'), { type: 'stdio', command: 'npx', args: stdio.args, env: { NOTES_TOKEN: SECRET } });
  assert.ok(!JSON.stringify(jsonEntry('claude', stdio, 'plain', true)).includes(SECRET));
  assert.deepStrictEqual(jsonEntry('claude', remote, 'ref'), { type: 'http', url: remote.url, headers: { 'X-Api-Key': '${X_API_KEY}' } });
  assert.strictEqual(headerVar('X-Api-Key'), 'X_API_KEY');
  assert.strictEqual(headerVar('9x'), '_9X');
});
ok('Codex block: env_vars / env subtable / env_http_headers / http_headers, escaping', () => {
  assert.deepStrictEqual(codexBlock(stdio, 'ref'), ['[mcp_servers.notes]', 'command = "npx"', 'args = ["-y", "@acme/notes-mcp", "C:\\\\Users\\\\me\\\\notes"]', 'env_vars = ["NOTES_TOKEN"]']);
  const plain = codexBlock(stdio, 'plain').join('\n');
  assert.ok(plain.includes('[mcp_servers.notes.env]') && plain.includes(`NOTES_TOKEN = "${SECRET}"`));
  assert.ok(!codexBlock(stdio, 'plain', true).join('\n').includes(SECRET));
  assert.ok(codexBlock(remote, 'ref').includes('env_http_headers = { "X-Api-Key" = "X_API_KEY" }'));
  assert.ok(codexBlock(remote, 'plain').join('\n').includes(`http_headers = { "X-Api-Key" = "${SECRET2}" }`));
  assert.strictEqual(tomlStr('a"b\\c\n'), '"a\\"b\\\\c\\u000a"');
  for (const app of ['copilot', 'claude', 'codex'] as const) assert.ok(!previewText(app, stdio, 'plain').includes(SECRET) && previewText(app, stdio, 'plain').includes(MASK), `${app} preview masked`);
  const odd: McpServerInput = { ...stdio, args: ['a":b', 'c","d', '{x}'], env: [{ key: 'K', value: 'v' }] };
  for (const app of ['copilot', 'claude'] as const) assert.deepStrictEqual(JSON.parse('{' + previewText(app, odd, 'ref') + '}'), { notes: jsonEntry(app, odd, 'ref', true) }, `${app} preview is the exact entry`);
});
ok('refusals: working directory, Codex dotted names and sse', () => {
  assert.ok(!addToText('claude', undefined, { ...stdio, workingDirectory: '/x' }, 'ref').ok);
  const dotted = addToText('codex', undefined, { ...stdio, name: 'a.b' }, 'ref');
  assert.ok(!dotted.ok && /no dots/.test(dotted.error));
  assert.ok(!addToText('codex', undefined, { ...remote, transport: 'sse' }, 'ref').ok);
  assert.ok(addToText('copilot', undefined, { ...remote, transport: 'sse' }, 'ref').ok);
});

// ---------------------------------------------------------------- JSON files
const claudeFixture = JSON.stringify({ numStartups: 12, projects: { '/home/u/p': { allowedTools: [], mcpServers: { local: { command: 'x' } } } }, mcpServers: { existing: { type: 'stdio', command: 'node', args: ['s.js'], env: { K: 'v-secret' } } }, oauthAccount: { emailAddress: 'kept@example.com' } }, null, 2);
ok('Claude JSON: add keeps every other key; conflict; replace; remove', () => {
  const r = addToText('claude', claudeFixture, stdio, 'ref');
  assert.ok(r.ok);
  const doc = JSON.parse(r.text);
  assert.strictEqual(doc.numStartups, 12);
  assert.deepStrictEqual(doc.projects, JSON.parse(claudeFixture).projects, 'project-scope servers untouched');
  assert.strictEqual(doc.oauthAccount.emailAddress, 'kept@example.com');
  assert.deepStrictEqual(Object.keys(doc.mcpServers), ['existing', 'notes']);
  const again = addToText('claude', r.text, stdio, 'ref');
  assert.ok(!again.ok && again.conflict);
  const rep = addToText('claude', r.text, { ...stdio, command: 'node2' }, 'ref', true);
  assert.ok(rep.ok && JSON.parse(rep.text).mcpServers.notes.command === 'node2');
  const rm = removeFromText('claude', r.text, 'notes');
  assert.ok(rm.ok && !('notes' in JSON.parse(rm.text).mcpServers) && JSON.parse(rm.text).numStartups === 12);
  assert.ok(!removeFromText('claude', r.text, 'nope').ok);
});
ok('JSON refusals: invalid JSON, not an object, mcpServers not an object, Copilot bare map', () => {
  for (const bad of ['{ "a": ', '[1,2]', '{"mcpServers": []}']) {
    const r = addToText('copilot', bad, stdio, 'ref');
    assert.ok(!r.ok, bad);
    assert.ok(!readGlobal('claude', bad).ok, bad);
  }
  assert.ok(!readGlobal('claude', '{ nope').ok);
  const bare = JSON.stringify({ gh: { command: 'gh-mcp' } });
  assert.deepStrictEqual((readGlobal('copilot', bare) as { servers: { name: string }[] }).servers.map((s) => s.name), ['gh'], 'bare map listed');
  assert.ok(!addToText('copilot', bare, stdio, 'ref').ok, 'bare map not written');
});
ok('JSON: new file, CRLF kept, BOM read, views carry key names only', () => {
  const r = addToText('copilot', undefined, stdio, 'plain');
  assert.ok(r.ok && JSON.parse(r.text).mcpServers.notes.env.NOTES_TOKEN === SECRET);
  const crlf = '{\r\n  "mcpServers": {}\r\n}\r\n';
  const c = addToText('copilot', crlf, remote, 'ref');
  assert.ok(c.ok && c.text.includes('\r\n') && !/[^\r]\n/.test(c.text));
  const v = readGlobal('claude', '\uFEFF' + claudeFixture);
  assert.ok(v.ok);
  assert.deepStrictEqual(v.servers, [{ name: 'existing', transport: 'stdio', command: 'node', args: ['s.js'], envKeys: ['K'], headerKeys: [] }]);
  assert.ok(!JSON.stringify(v.servers).includes('v-secret'));
});
ok('JSON surgical edit (review 2 on #489): every other byte kept: big integers, 1.0, escapes, indent, key order', () => {
  const four = '{\n    "zeta": 12345678901234567890,\n    "ratio": 1.0,\n    "esc": "caf\\u00e9 \\/ \\"q\\"",\n    "mcpServers": {\n        "existing": {\n            "command": "node"\n        }\n    },\n    "alpha": [1e3, -0.0]\n}\n';
  const r = addToText('claude', four, stdio, 'ref');
  assert.ok(r.ok);
  for (const kept of ['"zeta": 12345678901234567890', '"ratio": 1.0', '"esc": "caf\\u00e9 \\/ \\"q\\""', '"alpha": [1e3, -0.0]']) assert.ok(r.text.includes(kept), `kept ${kept}`);
  assert.ok(r.text.includes('\n        "notes": {\n            "type": "stdio",'), 'the new member uses the file\'s 4-space indent');
  assert.deepStrictEqual(Object.keys(JSON.parse(r.text)), ['zeta', 'ratio', 'esc', 'mcpServers', 'alpha'], 'key order kept');
  const rm = removeFromText('claude', r.text, 'notes');
  assert.ok(rm.ok && rm.text === four, 'add then remove gives the same bytes');
  const rep = addToText('claude', r.text, { ...stdio, command: 'node2' }, 'ref', true);
  assert.ok(rep.ok && rep.text.startsWith('{\n    "zeta": 12345678901234567890,') && JSON.parse(rep.text).mcpServers.notes.command === 'node2');
  // tabs, CRLF and a file on one line
  const tab = '{\r\n\t"a": 1.50,\r\n\t"mcpServers": {}\r\n}\r\n';
  const t = addToText('copilot', tab, remote, 'ref');
  assert.ok(t.ok && t.text.startsWith('{\r\n\t"a": 1.50,\r\n\t"mcpServers": {\r\n\t\t"docs": {\r\n\t\t\t"type": "http"') && !/[^\r]\n/.test(t.text), JSON.stringify(t));
  assert.ok(removeFromText('copilot', t.text, 'docs').ok && (removeFromText('copilot', t.text, 'docs') as { text: string }).text === '{\r\n\t"a": 1.50,\r\n\t"mcpServers": {}\r\n}\r\n');
  const one = '{"n":10000000000000000001,"mcpServers":{"a":{"command":"x"}}}';
  const o = addToText('claude', one, stdio, 'ref');
  assert.ok(o.ok && o.text.startsWith('{"n":10000000000000000001,"mcpServers":{"a":{"command":"x"},"notes":{"type":"stdio"') && !o.text.includes('\n'), JSON.stringify(o));
  // no mcpServers yet: a new member at the end of the top-level object
  const none = '{\n  "numStartups": 3,\n  "big": 98765432109876543210\n}\n';
  const nn = addToText('claude', none, stdio, 'ref');
  assert.ok(nn.ok && nn.text.startsWith('{\n  "numStartups": 3,\n  "big": 98765432109876543210,\n  "mcpServers": {\n    "notes": {'), JSON.stringify(nn));
  // remove the first, a middle, the last and the only member
  const three = '{\n  "mcpServers": {\n    "a": {"command": "1"},\n    "b": {"command": "2"},\n    "c": {"command": "3"}\n  },\n  "x": 1.0\n}';
  const del = (name: string): string => (removeFromText('claude', three, name) as { text: string }).text;
  assert.strictEqual(del('a'), '{\n  "mcpServers": {\n    "b": {"command": "2"},\n    "c": {"command": "3"}\n  },\n  "x": 1.0\n}');
  assert.strictEqual(del('b'), '{\n  "mcpServers": {\n    "a": {"command": "1"},\n    "c": {"command": "3"}\n  },\n  "x": 1.0\n}');
  assert.strictEqual(del('c'), '{\n  "mcpServers": {\n    "a": {"command": "1"},\n    "b": {"command": "2"}\n  },\n  "x": 1.0\n}');
  assert.strictEqual((removeFromText('claude', '{"mcpServers": {"only": {"command": "x"}}, "k": 1.0}', 'only') as { text: string }).text, '{"mcpServers": {}, "k": 1.0}');
  // refused: comments (strict JSON), a duplicate key; the file is never re-serialised as a fallback
  for (const bad of ['{\n  // note\n  "mcpServers": {}\n}', '{"mcpServers": {}, "mcpServers": {}}', '{"mcpServers": {"notes": {"command": "a"}, "notes": {"command": "b"}}}']) {
    const b = addToText('claude', bad, stdio, 'ref', true);
    assert.ok(!b.ok, bad);
  }
  assert.ok(!removeFromText('claude', '{"mcpServers": {"notes": {"command": "a"}, "notes": {"command": "b"}}}', 'notes').ok, 'duplicate on remove');
});

// ---------------------------------------------------------------- Codex TOML
const codexFixture = [
  '# my codex config',
  'model = "gpt-5"',
  'developer_instructions = """',
  'Use [brackets] freely.',
  '[mcp_servers.fake]',
  '"""',
  '',
  '[mcp_servers.alpha]',
  'command = "alpha-mcp" # trailing comment',
  'args = ["--port", "4000"]',
  '',
  '[mcp_servers.alpha.env]',
  'ALPHA_KEY = "alpha-secret"',
  '',
  '# about the profile',
  '[profiles.fast]',
  'model = "o4-mini"',
  '',
  '[mcp_servers.beta]',
  'url = "https://beta.example.com/mcp"',
  'bearer_token_env_var = "BETA_TOKEN"',
  'env_http_headers = { "X-Org" = "BETA_ORG" }',
  '',
].join('\n');
ok('Codex read: tables, sub-tables, multi-line strings ignored, names only', () => {
  const r = readGlobal('codex', codexFixture);
  assert.ok(r.ok);
  assert.deepStrictEqual(r.servers.map((s) => s.name), ['alpha', 'beta'], 'the [mcp_servers.fake] inside a """ string is not a table');
  assert.deepStrictEqual(r.servers[0], { name: 'alpha', transport: 'stdio', command: 'alpha-mcp', args: ['--port', '4000'], envKeys: ['ALPHA_KEY'], headerKeys: [] });
  assert.deepStrictEqual(r.servers[1], { name: 'beta', transport: 'http', url: 'https://beta.example.com/mcp', envKeys: [], headerKeys: ['X-Org', 'Authorization'], refs: true });
  assert.ok(!JSON.stringify(r.servers).includes('alpha-secret'));
});
ok('Codex add appends a block and keeps every other byte', () => {
  const r = addToText('codex', codexFixture, stdio, 'ref');
  assert.ok(r.ok);
  assert.ok(r.text.startsWith(codexFixture), 'the old text is a prefix, byte for byte');
  assert.ok(r.text.endsWith('# added by Agent Durbar\n[mcp_servers.notes]\ncommand = "npx"\nargs = ["-y", "@acme/notes-mcp", "C:\\\\Users\\\\me\\\\notes"]\nenv_vars = ["NOTES_TOKEN"]\n'));
  const back = readGlobal('codex', r.text);
  assert.ok(back.ok && back.servers.map((s) => s.name).join() === 'alpha,beta,notes');
  const conflict = addToText('codex', r.text, stdio, 'ref');
  assert.ok(!conflict.ok && conflict.conflict);
  assert.ok(!addToText('codex', codexFixture, { ...stdio, name: 'alpha' }, 'ref').ok);
});
ok('Codex remove: own block and sub-tables only; comments of the next table kept; round trip', () => {
  const rmA = removeFromText('codex', codexFixture, 'alpha');
  assert.ok(rmA.ok);
  assert.ok(!rmA.text.includes('alpha'), 'alpha and alpha.env gone');
  assert.ok(rmA.text.includes('# about the profile\n[profiles.fast]'), 'the next table keeps its comment');
  assert.ok(rmA.text.includes('[mcp_servers.fake]') && rmA.text.includes('[mcp_servers.beta]'));
  const added = addToText('codex', codexFixture, stdio, 'plain');
  assert.ok(added.ok);
  const back = removeFromText('codex', added.text, 'notes');
  assert.ok(back.ok);
  assert.strictEqual(back.text, codexFixture, 'add then remove gives the same bytes');
  const rmLast = removeFromText('codex', codexFixture, 'beta');
  assert.ok(rmLast.ok && rmLast.text.endsWith('model = "o4-mini"\n'));
});
ok('Codex: CRLF file, new file, refusals for inline tables and dotted keys', () => {
  const crlf = codexFixture.replace(/\n/g, '\r\n');
  const r = addToText('codex', crlf, remote, 'ref');
  assert.ok(r.ok && r.text.startsWith(crlf) && !/[^\r]\n/.test(r.text));
  const rm = removeFromText('codex', r.text, 'docs');
  assert.ok(rm.ok && rm.text === crlf);
  const fresh = addToText('codex', undefined, remote, 'ref');
  assert.ok(fresh.ok && fresh.text.startsWith('# added by Agent Durbar\n[mcp_servers.docs]\n'));
  for (const odd of ['mcp_servers = { a = { command = "x" } }\n', 'mcp_servers.a.command = "x"\n', '[mcp_servers]\na.command = "x"\n']) {
    assert.ok(!readGlobal('codex', odd).ok, odd);
    assert.ok(!addToText('codex', odd, stdio, 'ref').ok, odd);
    assert.ok(!removeFromText('codex', odd, 'a').ok, odd);
  }
  const quoted = '[mcp_servers."x y"]\ncommand = "q"\n';
  assert.deepStrictEqual((readGlobal('codex', quoted) as { servers: { name: string }[] }).servers.map((s) => s.name), ['x y']);
});
ok('Codex: a file that does not parse is refused, valid shapes still read (change 2026-10-22, T060)', () => {
  // the T060 case: an unclosed table header, which `codex mcp list` refuses to load ("unclosed table, expected `]`")
  for (const bad of ['[mcp_servers.x\ncommand = "a"\n', 'model = "o3"\njust words\n', '[tui]\n= 1\n', '[mcp_servers.a] command = "x"\n', '[a."b]\n']) {
    const r = readGlobal('codex', bad);
    assert.ok(!r.ok && /does not parse \(line \d+\)/.test(r.error), bad);
    assert.ok(!addToText('codex', bad, stdio, 'ref').ok, bad);
    assert.ok(!removeFromText('codex', bad, 'x').ok, bad);
  }
  assert.ok(/line 2/.test((readGlobal('codex', 'model = "o3"\njust words\n') as { error: string }).error));
  const valid = [
    '# c\nmodel = "o3" # x\n\n[profiles.dev]\napproval_policy = "never"\n',
    'notify = [\n  "a", # one\n  "b]",\n]\n[x]\ny = 1\n',
    'a.b = { c = [1, 2], d = "}" }\n[[t]]\nk = 2\n',
    'instructions = """\nfree text [not a table\n"""\n[mcp_servers.a]\ncommand = "x"\n',
    "lit = '''\n= odd\n'''\n\"quoted key\" = 1\n'single' = 2\n",
  ];
  for (const v of valid) {
    assert.ok(readGlobal('codex', v).ok, v);
    assert.ok(addToText('codex', v, stdio, 'ref').ok, v);
  }
});
ok('Codex: a hostile long line is linear', () => {
  const big = '[mcp_servers.a]\nargs = [' + '"x",'.repeat(60000) + ']\n' + ';'.repeat(200000) + ' x y\n';
  assertCpuUnder('Codex: a hostile long line is read in linear time (94 ms measured under load)', 1900, () => { readGlobal('codex', big); addToText('codex', big, stdio, 'ref'); });
});

ok('views mask secret-shaped arguments and URL keys from the files', () => {
  const tok = 'ghp_' + 'A'.repeat(36);
  const j = JSON.stringify({ mcpServers: { a: { command: 'srv', args: ['--api-key', 'abc-planted-123', tok] }, b: { type: 'http', url: 'https://x.example/mcp?api_key=planted-url-key' } } });
  const v = readGlobal('claude', j);
  assert.ok(v.ok);
  const out = JSON.stringify(v.servers);
  for (const x of ['abc-planted-123', tok, 'planted-url-key']) assert.ok(!out.includes(x), `${x} masked: ${out}`);
  const c = readGlobal('codex', `[mcp_servers.a]\ncommand = "srv"\nargs = ["--token", "abc-planted-123"]\n`);
  assert.ok(c.ok && !JSON.stringify(c.servers).includes('abc-planted-123'));
});

// ---------------------------------------------------------------- sources (FR-011)
ok('sources: each list once, folder, built-in, runtime only when nothing else', () => {
  assert.deepStrictEqual(sourcesFor('x', { copilot: ['x'], claude: ['x'], codex: [] }, new Set(['x']), new Set()), ['copilot', 'claude', 'folder']);
  assert.deepStrictEqual(sourcesFor('github-mcp-server', {}, new Set(), new Set(['github-mcp-server'])), ['builtin']);
  assert.deepStrictEqual(sourcesFor('z', {}, new Set(), new Set()), ['runtime']);
  assert.deepStrictEqual(offOf('claude', ['a', claudeOffKey('b')]), ['b']);
  assert.deepStrictEqual(offOf('copilot', ['a', claudeOffKey('b')]), ['a']);
  assert.deepStrictEqual(offOf('codex', ['a']), []);
});
ok('Claude off-keys never reach a session as disabled names', () => {
  const d = tmp();
  const s = new McpStore(path.join(d, 'm.json'));
  s.setAmbientDisabled(claudeOffKey('notes'), true);
  s.setAmbientDisabled('gh', true);
  assert.deepStrictEqual(s.forSession('/f').disabledMcpServers, ['gh']);
  const s2 = new McpStore(path.join(d, 'm.json'));
  s2.load();
  assert.ok(s2.ambientDisabled().includes(claudeOffKey('notes')), 'kept across restarts');
});

// ---------------------------------------------------------------- io (FR-005, FR-006)
ok('readFileSafe: missing, folder, too big, not UTF-8', () => {
  const d = tmp();
  assert.deepStrictEqual(readFileSafe(path.join(d, 'none.json')), { ok: true, text: undefined });
  assert.ok(!readFileSafe(d).ok);
  fs.writeFileSync(path.join(d, 'bin'), Buffer.from([0xff, 0xfe, 0x00, 0xc3]));
  assert.ok(!readFileSafe(path.join(d, 'bin')).ok);
  fs.writeFileSync(path.join(d, 'big'), Buffer.alloc(8 * 1024 * 1024 + 1, 0x20));
  assert.ok(!readFileSafe(path.join(d, 'big')).ok);
});
ok('backupAndWrite: backup bytes, owner-only mode, changed-since refusal, prune to 3, no temp left', () => {
  const d = tmp();
  const f = path.join(d, '.claude.json');
  fs.writeFileSync(f, claudeFixture, { mode: 0o640 });
  if (process.platform !== 'win32') fs.chmodSync(f, 0o640);
  // review 3 on #489: the backup holds exactly the previous bytes (an empty backup failed no test before)
  const first = backupAndWrite(f, claudeFixture + '\n', textHash(claudeFixture), Date.UTC(2026, 9, 21, 20, 0, 0));
  assert.ok(first.ok && first.backup);
  assert.ok(fs.readFileSync(path.join(d, first.backup as string)).equals(Buffer.from(claudeFixture, 'utf8')), 'backup bytes equal the previous file');
  fs.writeFileSync(f, claudeFixture);
  if (process.platform !== 'win32') fs.chmodSync(f, 0o640);
  const stale = backupAndWrite(f, '{}', textHash('other'), Date.UTC(2026, 9, 21, 21, 0, 0));
  assert.ok(!stale.ok && /changed since/.test(stale.error));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), claudeFixture);
  let t = Date.UTC(2026, 9, 21, 21, 0, 0);
  let text = claudeFixture;
  for (let i = 0; i < 5; i++) {
    const next = text + ' ';
    const w = backupAndWrite(f, next, textHash(text), t);
    assert.ok(w.ok && w.backup, `write ${i}`);
    assert.strictEqual(fs.readFileSync(path.join(d, w.backup as string), 'utf8'), text, `backup ${i} holds the text before write ${i}`);
    text = next;
    t += i === 1 ? 0 : 1000; // two writes in the same second get distinct names
  }
  assert.strictEqual(fs.readFileSync(f, 'utf8'), text);
  const baks = fs.readdirSync(d).filter((x) => x.endsWith('.bak'));
  assert.strictEqual(baks.length, KEEP_BACKUPS, baks.join());
  assert.ok(!fs.readdirSync(d).some((x) => x.endsWith('.durbar-tmp')));
  if (process.platform !== 'win32') {
    assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600, 'group bits removed (review 1 on #489)');
    for (const b of baks) assert.strictEqual(fs.statSync(path.join(d, b)).mode & 0o777, 0o600);
  }
  fs.writeFileSync(path.join(d, '.claude.json.backup'), 'claude own backup');
  fs.writeFileSync(path.join(d, 'other.durbar-20200101T000000Z.bak'), 'x');
  pruneBackups(f);
  assert.ok(fs.existsSync(path.join(d, '.claude.json.backup')) && fs.existsSync(path.join(d, 'other.durbar-20200101T000000Z.bak')), 'never another backup');
});
ok('backupAndWrite: a new file and its folder are created, mode 0600, no backup', () => {
  const d = tmp();
  const f = path.join(d, 'nested', '.codex', 'config.toml');
  const w = backupAndWrite(f, 'x = 1\n', textHash(undefined), Date.now());
  assert.ok(w.ok && !w.backup);
  if (process.platform !== 'win32') assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
});

ok('owner-only writes (review 1 on #489): 0644 becomes 0600, a stricter mode is kept, a stale temp file never lends its mode', () => {
  assert.strictEqual(ownerOnlyMode(0o644), 0o600);
  assert.strictEqual(ownerOnlyMode(0o664), 0o600);
  assert.strictEqual(ownerOnlyMode(0o755), 0o700);
  assert.strictEqual(ownerOnlyMode(0o600), 0o600);
  assert.strictEqual(ownerOnlyMode(0o400), 0o400);
  assert.strictEqual(ownerOnlyMode(0o044), 0o600);
  assert.strictEqual(ownerOnlyMode(undefined), 0o600);
  if (process.platform === 'win32') return;
  const d = tmp();
  const f = path.join(d, 'config.toml');
  fs.writeFileSync(f, 'model = "o3"\n');
  fs.chmodSync(f, 0o644);
  fs.writeFileSync(f + '.durbar-tmp', 'stale');
  fs.chmodSync(f + '.durbar-tmp', 0o666);
  const hourAgo = new Date(Date.now() - 3600_000); // an older Durbar's leftover (FR-492): swept by age, never lends its mode
  fs.utimesSync(f + '.durbar-tmp', hourAgo, hourAgo);
  const w = backupAndWrite(f, 'model = "o3"\nsecret = "x"\n', textHash('model = "o3"\n'), Date.now());
  assert.ok(w.ok, JSON.stringify(w));
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o600);
  assert.ok(!fs.existsSync(f + '.durbar-tmp'), 'the old-name leftover is gone');
  fs.chmodSync(f, 0o400);
  assert.ok(backupAndWrite(f, 'a = 1\n', textHash('model = "o3"\nsecret = "x"\n'), Date.now()).ok);
  assert.strictEqual(fs.statSync(f).mode & 0o777, 0o400, 'a stricter mode is kept');
});
ok('hash checked again right before the rename (review 6 on #489): a rewrite during the write is refused, temp removed', () => {
  const d = tmp();
  const f = path.join(d, '.claude.json');
  fs.writeFileSync(f, '{"a":1}\n');
  // the real module object (the `import * as` namespace has getters only; mcpglobalio's namespace reads through to this one)
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const nodeFs = require('fs') as { writeFileSync: typeof fs.writeFileSync; fsyncSync: typeof fs.fsyncSync };
  const real = nodeFs.writeFileSync;
  const realSync = nodeFs.fsyncSync;
  let rewritten = false;
  // spec 060 FR-482: the shared helper writes the temp file through open/write/fsync; the app rewrites its file right after that fsync, before the rename
  nodeFs.fsyncSync = ((fd: number) => {
    realSync(fd);
    if (!rewritten) { rewritten = true; real(f, '{"a":1,"firstStartTime":"now"}\n'); } // the agent app rewrites its file meanwhile
  }) as typeof fs.fsyncSync;
  let w: ReturnType<typeof backupAndWrite>;
  try {
    w = backupAndWrite(f, '{"a":2}\n', textHash('{"a":1}\n'), Date.now());
  } finally {
    nodeFs.fsyncSync = realSync;
  }
  assert.ok(!w.ok && /changed while/.test(w.error), JSON.stringify(w));
  assert.strictEqual(fs.readFileSync(f, 'utf8'), '{"a":1,"firstStartTime":"now"}\n', 'the app\'s own write is kept');
  assert.ok(!fs.existsSync(f + '.durbar-tmp'));
});

// ---------------------------------------------------------------- spec 058 FR-492 (#2211): a temp name of its own per write
type IoMod = { backupAndWrite: typeof backupAndWrite };
const scenario2211 = (mod: IoMod): void => {
  const base = nodeAtomicIo(fs);
  const files = (d: string): string[] => fs.readdirSync(d).filter((x) => !x.endsWith('.bak'));
  // a plain write still works, and leaves nothing else beside the file
  const d0 = tmp(), f0 = path.join(d0, '.claude.json');
  fs.writeFileSync(f0, '{"a":1}\n');
  const w0 = mod.backupAndWrite(f0, '{"a":2}\n', textHash('{"a":1}\n'), 1_000_000);
  assert.ok(w0.ok && fs.readFileSync(f0, 'utf8') === '{"a":2}\n', `FR-492: a plain write works ${JSON.stringify(w0)}`);
  assert.deepStrictEqual(files(d0), ['.claude.json'], 'FR-492: no temp file is left');
  // two writers interleaved: B runs completely between A's temp write and A's rename
  const d = tmp(), f = path.join(d, '.claude.json');
  fs.writeFileSync(f, '{"a":1}\n');
  const log: string[] = [];
  const own = (who: string, hook?: () => void): AtomicIo => ({
    ...base,
    writeNew(t, data, mode) { log.push(`${who} write ${path.basename(t)}`); base.writeNew(t, data, mode); hook?.(); },
    renameSync(a, b) { log.push(`${who} rename ${path.basename(a)}`); base.renameSync(a, b); },
  });
  let bResult: ReturnType<typeof backupAndWrite> | undefined;
  const aResult = mod.backupAndWrite(f, '{"a":"A"}\n', textHash('{"a":1}\n'), 4_000_000, own('A', () => {
    if (!bResult) bResult = mod.backupAndWrite(f, '{"a":"B"}\n', textHash('{"a":1}\n'), 5_000_000, own('B'));
  }));
  const tmpOf = (who: string): string => (log.find((l) => l.startsWith(`${who} write `)) ?? '').slice(`${who} write `.length);
  assert.ok(tmpOf('A') && tmpOf('B') && tmpOf('A') !== tmpOf('B'), `FR-492: two writers use different temp names (${log.join(' | ')})`);
  for (const who of ['A', 'B']) for (const l of log.filter((x) => x.startsWith(`${who} rename `))) assert.strictEqual(l, `${who} rename ${tmpOf(who)}`, `FR-492: each writer renames its own temp (${log.join(' | ')})`);
  assert.ok(bResult?.ok && fs.readFileSync(f, 'utf8') === '{"a":"B"}\n', 'FR-492: the second writer wrote its text whole');
  assert.ok(!aResult.ok && /changed while/.test(aResult.error), `FR-492: the first writer sees the file changed and writes nothing ${JSON.stringify(aResult)}`);
  assert.deepStrictEqual(files(d), ['.claude.json'], 'FR-492: both temp files are gone');
  // an older Durbar's fixed-name leftover: removed when stale, kept while it could belong to a live writer
  const old = f0 + '.durbar-tmp';
  fs.writeFileSync(old, 'half');
  assert.ok(mod.backupAndWrite(f0, '{"a":3}\n', textHash('{"a":2}\n'), 2_000_000).ok);
  assert.ok(fs.existsSync(old), 'FR-492: a fresh old-name temp is kept (a live older writer)');
  const hourAgo = new Date(Date.now() - 3600_000);
  fs.utimesSync(old, hourAgo, hourAgo);
  assert.ok(mod.backupAndWrite(f0, '{"a":4}\n', textHash('{"a":3}\n'), 3_000_000).ok);
  assert.ok(!fs.existsSync(old), 'FR-492: a stale old-name temp is cleaned');
  // the changed-while-writing check: the target as read at the start versus at rename time
  const d2 = tmp(), f2 = path.join(d2, '.claude.json');
  fs.writeFileSync(f2, '{"a":1}\n');
  const w2 = mod.backupAndWrite(f2, '{"a":2}\n', textHash('{"a":1}\n'), 6_000_000, { ...base, writeNew(t, data, mode) { base.writeNew(t, data, mode); fs.writeFileSync(f2, '{"a":1,"x":1}\n'); } });
  assert.ok(!w2.ok && /changed while/.test(w2.error), 'FR-492: a rewrite while writing is refused');
  assert.strictEqual(fs.readFileSync(f2, 'utf8'), '{"a":1,"x":1}\n');
  assert.deepStrictEqual(files(d2), ['.claude.json'], 'FR-492: the temp is removed after a refusal');
  // Windows semantics (forced platform): a busy rename is retried once, and the random temp is the one renamed
  const d3 = tmp(), f3 = path.join(d3, 'config.toml');
  fs.writeFileSync(f3, 'a = 1\n');
  let tries = 0, paused = 0;
  const w3 = mod.backupAndWrite(f3, 'a = 2\n', textHash('a = 1\n'), 7_000_000, {
    ...base, platform: 'win32', flushDir: undefined, pause: () => { paused++; },
    renameSync(a, b) { if (tries++ === 0) throw Object.assign(new Error('busy'), { code: 'EBUSY' }); base.renameSync(a, b); },
  });
  assert.ok(w3.ok && tries === 2 && paused === 1 && fs.readFileSync(f3, 'utf8') === 'a = 2\n', `FR-492: win32 rename retry ${JSON.stringify(w3)} tries=${tries}`);
  assert.deepStrictEqual(files(d3), ['config.toml']);
};
type SweepMod = { sweepOldTemp: (file: string, nowMs?: number, platform?: NodeJS.Platform, io?: { unlinkSync: (p: string) => void; chmodSync?: (p: string, mode: number) => void; lstatSync?: (p: string) => { isFile(): boolean } }) => void };
const sweep2211 = (mod: SweepMod): void => {
  const posix = process.platform !== 'win32';
  const d = tmp(), f = path.join(d, '.claude.json'), old = f + '.durbar-tmp';
  const NOW = 10_000_000_000, at = (ms: number): Date => new Date(NOW - ms);
  const put = (p: string, ageMs: number): void => { fs.writeFileSync(p, 'x'); fs.utimesSync(p, at(ageMs), at(ageMs)); };
  const reset = (): void => { for (const x of fs.readdirSync(d)) fs.rmSync(path.join(d, x), { recursive: true, force: true }); };
  // age: 90 s goes, 30 s stays
  put(old, 90_000); mod.sweepOldTemp(f, NOW);
  assert.ok(!fs.existsSync(old), 'FR-492 sweep: a 90 s old leftover is removed');
  put(old, 30_000); mod.sweepOldTemp(f, NOW);
  assert.ok(fs.existsSync(old), 'FR-492 sweep: a 30 s old leftover is kept');
  reset();
  // a stale folder with a child: kept, child intact
  fs.mkdirSync(old); fs.writeFileSync(path.join(old, 'child.txt'), 'keep'); fs.utimesSync(old, at(90_000), at(90_000));
  mod.sweepOldTemp(f, NOW);
  assert.ok(fs.existsSync(path.join(old, 'child.txt')) && fs.readFileSync(path.join(old, 'child.txt'), 'utf8') === 'keep', 'FR-492 sweep: a stale folder is kept, its child intact');
  reset();
  // look-alike names stay (stale, so only the name keeps them)
  const alikes = [f + '.durbar-tmp2', path.join(d, 'x.durbar-tmp'), path.join(d, 'other.json.durbar-tmp'), f + '.durbar-tmp.bak', f + '.tmp', path.join(d, 'a.tmp')];
  for (const a of alikes) put(a, 90_000);
  mod.sweepOldTemp(f, NOW);
  for (const a of alikes) assert.ok(fs.existsSync(a), `FR-492 sweep: a look-alike name is kept: ${path.basename(a)}`);
  reset();
  const winCase = (): void => {
    reset(); // a kept FIFO of a mutant would block a plain write
  // Windows (forced platform): a read-only stale leftover refuses the unlink with EPERM; it is cleared (chmod) and removed once more
  put(old, 90_000);
  const calls: string[] = []; let cleared = false;
  mod.sweepOldTemp(f, NOW, 'win32', {
    unlinkSync: (p) => { calls.push('unlink'); if (!cleared) throw Object.assign(new Error('EPERM'), { code: 'EPERM' }); fs.unlinkSync(p); },
    chmodSync: () => { calls.push('chmod'); cleared = true; },
    lstatSync: (p) => fs.lstatSync(p),
  });
  assert.ok(!fs.existsSync(old) && calls.join() === 'unlink,chmod,unlink', `FR-492 sweep: a read-only old-name leftover (win32) is cleared and removed (${calls.join()})`);
  reset();
  };
  if (!posix) return winCase();
  // a stale link goes, its target stays
  const target = path.join(d, 'target.txt'); fs.writeFileSync(target, 'keep');
  fs.symlinkSync(target, old); fs.lutimesSync(old, at(90_000), at(90_000));
  mod.sweepOldTemp(f, NOW);
  assert.ok(fs.existsSync(target) && fs.readFileSync(target, 'utf8') === 'keep', 'FR-492 sweep: a link\'s target is never touched');
  assert.ok(!fs.existsSync(old) && fs.readdirSync(d).every((x) => x !== '.claude.json.durbar-tmp'), 'FR-492 sweep: a stale link is removed');
  reset();
  // a stale FIFO is kept
  if (spawnSync('mkfifo', [old]).status === 0) {
    fs.utimesSync(old, at(90_000), at(90_000));
    mod.sweepOldTemp(f, NOW);
    assert.ok(fs.existsSync(old), 'FR-492 sweep: a stale FIFO is kept');
  }
  winCase();
};
ok('FR-492 sweep limits (#2211): age, folder with child, look-alike names, link and its target, FIFO', () => {
  sweep2211(require('../src/main/mcpglobalio') as SweepMod);
});
ok('FR-492 (#2211): a temp name of its own per write; two interleaved writers; stale old-name temp; changed-while-writing; win32 retry', () => {
  scenario2211(require('../src/main/mcpglobalio') as IoMod);
});
ok('FR-492 mutants: the fixed name back, the temp hashed instead of the target, no old-name sweep, a sweep without the age', () => {
  const dir = path.join(__dirname, '..', 'src', 'main');
  const srcJs = fs.readFileSync(path.join(dir, 'mcpglobalio.js'), 'utf8');
  const mfile = path.join(dir, 'mcpglobalio.mutant.js');
  const MUT: { name: string; from: RegExp; to: string; says: string; sweep?: boolean; posixOnly?: boolean }[] = [
    { name: 'fixed temp name back', from: /\(0, atomicwrite_1\.atomicWriteSync\)\(file, text, io, \{/, to: "$&\r\n tmp: `${file}.durbar-tmp`,", says: 'FR-492: two writers use different temp names' },
    { name: 'temp hashed instead of the target', from: /const again = readFileSafe\(file\)/, to: "const again = readFileSafe(fs.readdirSync(path.dirname(file)).map((x) => path.join(path.dirname(file), x)).find((x) => x.endsWith('.tmp')) || file)", says: 'FR-492: a plain write works' },
    { name: 'old-name sweep dropped', from: /\bsweepOldTemp\(file\);/, to: '', says: 'FR-492: a stale old-name temp is cleaned' },
    { name: 'sweep type check dropped (a FIFO goes)', from: /\(st\.isFile\(\) \|\| st\.isSymbolicLink\(\)\) && /, to: '', says: 'FR-492 sweep: a stale FIFO is kept', sweep: true, posixOnly: true },
    { name: 'sweep without the type check, removing recursively', from: /if \(\(st\.isFile\(\) \|\| st\.isSymbolicLink\(\)\) && (nowMs - st\.mtimeMs > exports\.OLD_TMP_STALE_MS\))\r?\n\s*\(0, atomicwrite_1\.unlinkFile\)\(io, platform, old\);/, to: 'if ($1 fs.rmSync(old, { recursive: true, force: true });', says: 'FR-492 sweep: a stale folder is kept, its child intact', sweep: true },
    { name: 'sweep removes any tmp beside', from: /const old = `\$\{file\}\.durbar-tmp`;/, to: "const old = `${file}.durbar-tmp`; for (const x of fs.readdirSync(path.dirname(file))) if (/tmp/.test(x)) { const q = path.join(path.dirname(file), x); try { if (nowMs - fs.lstatSync(q).mtimeMs > 60000 && x !== path.basename(old)) fs.unlinkSync(q); } catch { /* kept */ } }", says: 'FR-492 sweep: a look-alike name is kept', sweep: true },
    { name: 'sweep without the read-only clearing', from: /\(0, atomicwrite_1\.unlinkFile\)\(io, platform, old\);/, to: 'io.unlinkSync(old);', says: 'FR-492 sweep: a read-only old-name leftover (win32) is cleared and removed', sweep: true },
    { name: 'sweep age 60 ms', from: /exports\.OLD_TMP_STALE_MS = 60_000;/, to: 'exports.OLD_TMP_STALE_MS = 60;', says: 'FR-492 sweep: a 30 s old leftover is kept', sweep: true },
    { name: 'sweep removes the link target', from: /\(0, atomicwrite_1\.unlinkFile\)\(io, platform, old\);/, to: 'fs.unlinkSync(st.isSymbolicLink() ? fs.realpathSync(old) : old);', says: "FR-492 sweep: a link's target is never touched", sweep: true, posixOnly: true },
    { name: 'old-name sweep ignores the age', from: /nowMs - st\.mtimeMs > exports\.OLD_TMP_STALE_MS/, to: 'true', says: 'FR-492: a fresh old-name temp is kept' },
  ];
  for (const m of MUT) {
    if (m.posixOnly && process.platform === 'win32') continue; // FIFOs and links: POSIX only
    const mutated = srcJs.replace(m.from, m.to);
    if (mutated === srcJs) throw new Error(`mutation did not apply: ${m.name}`);
    fs.writeFileSync(mfile, mutated);
    delete require.cache[mfile];
    let msg = '';
    try { if (m.sweep) sweep2211(require(mfile) as SweepMod); else scenario2211(require(mfile) as IoMod); } catch (e) { msg = (e as Error).message; }
    finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its pin text: ${m.name} (got: ${msg || 'no failure'})`);
  }
});

function fixtureHome(): { home: string; lists: GlobalLists; clock: { t: number } } {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.copilot'));
  fs.writeFileSync(path.join(home, '.copilot', 'mcp-config.json'), JSON.stringify({ mcpServers: { gh: { type: 'local', command: 'gh-mcp', tools: ['*'] } } }, null, 2));
  fs.writeFileSync(path.join(home, '.claude.json'), claudeFixture);
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), codexFixture);
  const clock = { t: Date.UTC(2026, 9, 21, 22, 0, 0) };
  return { home, clock, lists: new GlobalLists(() => globalFiles({}, home), () => clock.t) };
}
const noSecret = (o: unknown, what: string): void => {
  const s = JSON.stringify(o);
  for (const x of [SECRET, SECRET2, 'v-secret', 'alpha-secret']) assert.ok(!s.includes(x), `${what} holds a secret value`);
};

ok('GlobalLists: state lists every app, names only', () => {
  const { lists } = fixtureHome();
  const st = lists.state((app) => (app === 'copilot' ? ['gh'] : []));
  assert.deepStrictEqual(st.apps.map((a) => [a.app, a.found, a.servers.map((s) => s.name).join()]), [['copilot', true, 'gh'], ['claude', true, 'existing'], ['codex', true, 'alpha,beta']]);
  assert.deepStrictEqual(st.apps[0].off, ['gh']);
  noSecret(st, 'state');
});
ok('GlobalLists: preview -> apply writes three files with backups; reply and preview hold no secret', () => {
  const { home, lists } = fixtureHome();
  const pv = lists.preview(stdio, ['copilot', 'claude', 'codex'], 'plain');
  assert.ok(pv.ok && pv.token && pv.items.length === 3 && pv.items.every((i) => !i.error && i.exists));
  noSecret(pv, 'preview');
  assert.ok(pv.items.every((i) => i.entry.includes(MASK)));
  assert.ok(!fs.readFileSync(path.join(home, '.claude.json'), 'utf8').includes('notes'), 'nothing written by a preview');
  const res = lists.apply(pv.token, []);
  assert.ok(res.ok && res.items.every((i) => i.ok && i.backup), JSON.stringify(res));
  noSecret(res, 'apply result');
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers.notes.env.NOTES_TOKEN, SECRET, 'plain mode: the value is in the file');
  if (process.platform !== 'win32')
    for (const f of [path.join(home, '.copilot', 'mcp-config.json'), path.join(home, '.claude.json'), path.join(home, '.codex', 'config.toml')])
      assert.strictEqual(fs.statSync(f).mode & 0o077, 0, `${f}: plain values never in a group- or world-readable file`);
  assert.ok(!pv.items.some((i) => i.note), 'no Copilot ${NAME} note in plain mode');
  assert.ok(fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8').startsWith(codexFixture));
  assert.strictEqual(fs.readdirSync(path.join(home, '.codex')).filter((x) => x.endsWith('.bak')).length, 1);
  assert.ok(!lists.apply(pv.token).ok, 'a token is single use');
  const after = lists.state(() => []);
  assert.ok(after.apps.every((a) => a.servers.some((v) => v.name === 'notes')), 'the lists are read again after a write (no stale cache)');
  noSecret(after, 'state after write');
  assert.strictEqual(lists.pendingCount(), 0);
});
ok('GlobalLists: the cached list follows an outside edit', () => {
  const { home, lists } = fixtureHome();
  assert.strictEqual(lists.state(() => []).apps[1].servers.length, 1);
  const f = path.join(home, '.claude.json');
  const doc = JSON.parse(fs.readFileSync(f, 'utf8'));
  doc.mcpServers.second = { command: 'x' };
  fs.writeFileSync(f, JSON.stringify(doc));
  assert.deepStrictEqual(lists.state(() => []).apps[1].servers.map((v) => v.name), ['existing', 'second']);
  assert.deepStrictEqual(Object.keys(lists.sessionServers('claude', new Set())), ['existing', 'second']);
});
ok('GlobalLists: reference mode lists the variables; conflicts need a tick; errors per file', () => {
  const { home, lists } = fixtureHome();
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'mcp_servers = { a = { command = "x" } }\n');
  const pv = lists.preview({ ...stdio, name: 'existing' }, ['claude', 'codex'], 'ref');
  assert.deepStrictEqual(pv.vars, ['NOTES_TOKEN']);
  assert.ok(!pv.items.some((i) => i.note), 'the ${NAME} note is Copilot\'s only');
  const cp = lists.preview(stdio, ['copilot', 'claude'], 'ref');
  assert.strictEqual(cp.items.find((i) => i.app === 'copilot')?.note, COPILOT_REF_NOTE, 'FR-051: Copilot in reference mode says not verified');
  assert.ok(!lists.preview({ ...stdio, env: [] }, ['copilot'], 'ref').items[0].note, 'no variable, no note');
  const claude = pv.items.find((i) => i.app === 'claude');
  assert.ok(claude?.conflict && claude.current?.command === 'node');
  assert.ok(pv.items.find((i) => i.app === 'codex')?.error);
  const no = lists.apply(pv.token, []);
  assert.ok(!no.ok && no.items.every((i) => !i.ok));
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers.existing.command, 'node');
  const pv2 = lists.preview({ ...stdio, name: 'existing' }, ['claude'], 'ref');
  const yes = lists.apply(pv2.token, ['claude']);
  assert.ok(yes.ok);
  assert.strictEqual(JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8')).mcpServers.existing.env.NOTES_TOKEN, '${NOTES_TOKEN}');
});
ok('GlobalLists: a file changed after the preview is not written; tokens expire', () => {
  const { home, lists, clock } = fixtureHome();
  const pv = lists.preview(remote, ['copilot', 'claude'], 'ref');
  fs.appendFileSync(path.join(home, '.claude.json'), ' ');
  const r = lists.apply(pv.token);
  assert.ok(r.items.find((i) => i.app === 'copilot')?.ok);
  assert.ok(/changed since/.test(r.items.find((i) => i.app === 'claude')?.error ?? ''));
  const pv2 = lists.preview({ ...remote, name: 'docs2' }, ['copilot'], 'ref');
  clock.t += TOKEN_MS + 1;
  assert.ok(!lists.apply(pv2.token).ok);
  assert.strictEqual(lists.pendingCount(), 0, 'expired reviews are dropped');
});
ok('GlobalLists: remove preview and apply; invalid input refused', () => {
  const { home, lists } = fixtureHome();
  const pv = lists.removePreview('alpha', ['codex', 'claude']);
  assert.ok(pv.items.find((i) => i.app === 'codex')?.entry.includes('alpha-mcp --port 4000'));
  assert.ok(pv.items.find((i) => i.app === 'claude')?.error, 'not in Claude Code');
  noSecret(pv, 'remove preview');
  const r = lists.apply(pv.token);
  assert.ok(r?.items.find((i) => i.app === 'codex')?.ok);
  assert.ok(!fs.readFileSync(path.join(home, '.codex', 'config.toml'), 'utf8').includes('[mcp_servers.alpha]'));
  assert.ok(!lists.preview({ name: 'bad name!', transport: 'stdio', command: 'x' }, ['claude'], 'ref').ok);
  assert.ok(!lists.preview(stdio, [], 'ref').ok);
  assert.ok(!lists.preview(stdio, ['evil'], 'ref').ok);
  assert.ok(!lists.removePreview(42, ['claude']).ok);
});
ok('GlobalLists: Claude list for sessions (values in main), minus off names', () => {
  const { lists } = fixtureHome();
  const s = lists.sessionServers('claude', new Set());
  assert.deepStrictEqual(s, { existing: { type: 'stdio', command: 'node', args: ['s.js'], env: { K: 'v-secret' }, tools: ['*'] } });
  assert.deepStrictEqual(lists.sessionServers('claude', new Set(['existing'])), {});
});

// ---------------------------------------------------------------- harmonize (part 2, FR-020..FR-022)
ok('neutral form: JSON refs and values, Codex env_vars / env table / inline env / bearer / env_http_headers', () => {
  const j = neutralFrom('claude', 'x', { type: 'http', url: 'https://u', headers: { Authorization: 'Bearer ${TOK}', 'X-K': '${XK}', 'X-P': 'plain-v' } });
  assert.ok(j.ok);
  assert.deepStrictEqual(j.input.headers, [{ key: 'Authorization', value: 'Bearer ${TOK}' }, { key: 'X-K', ref: 'XK' }, { key: 'X-P', value: 'plain-v' }]);
  const c = readGlobal('codex', codexFixture) as { ok: true; values: Map<string, Record<string, unknown>> };
  const alpha = neutralFrom('codex', 'alpha', c.values.get('alpha') ?? {});
  assert.ok(alpha.ok);
  assert.deepStrictEqual(alpha.input.env, [{ key: 'ALPHA_KEY', value: 'alpha-secret' }]);
  const beta = neutralFrom('codex', 'beta', c.values.get('beta') ?? {});
  assert.ok(beta.ok);
  assert.deepStrictEqual(beta.input.headers, [{ key: 'X-Org', ref: 'BETA_ORG' }, { key: 'Authorization', value: 'Bearer ${BETA_TOKEN}' }]);
  const inline = readGlobal('codex', '[mcp_servers.i]\ncommand = "c"\nenv = { "A" = "va", B = \'vb\' }\nenv_vars = ["C"]\n') as { ok: true; values: Map<string, Record<string, unknown>> };
  const ii = neutralFrom('codex', 'i', inline.values.get('i') ?? {});
  assert.ok(ii.ok);
  assert.deepStrictEqual(ii.input.env, [{ key: 'A', value: 'va' }, { key: 'B', value: 'vb' }, { key: 'C', ref: 'C' }]);
  assert.ok(!neutralFrom('codex', 'w', { command: 'c', cwd: '/x' }).ok, 'a working directory is not copied');
  assert.ok(!neutralFrom('claude', 'w', { type: 'ws', url: 'ws://x' }).ok);
});
ok('copies keep references as references in every format', () => {
  const c = readGlobal('codex', codexFixture) as { ok: true; values: Map<string, Record<string, unknown>> };
  const beta = neutralFrom('codex', 'beta', c.values.get('beta') ?? {});
  assert.ok(beta.ok);
  const cl = jsonEntry('claude', beta.input, 'plain');
  assert.deepStrictEqual(cl.headers, { 'X-Org': '${BETA_ORG}', Authorization: 'Bearer ${BETA_TOKEN}' });
  assert.deepStrictEqual(neededVars(beta.input, 'plain'), ['BETA_ORG', 'BETA_TOKEN']);
  // and back to Codex: the same keys
  const back = codexBlock({ ...beta.input, name: 'beta2' }, 'plain');
  assert.ok(back.includes('bearer_token_env_var = "BETA_TOKEN"') && back.includes('env_http_headers = { "X-Org" = "BETA_ORG" }'), back.join('\n'));
  assert.ok(previewText('claude', beta.input, 'plain').includes('Bearer ${BETA_TOKEN}'), 'a reference is shown, not masked');
  const alpha = neutralFrom('codex', 'alpha', c.values.get('alpha') ?? {});
  assert.ok(alpha.ok && !previewText('copilot', alpha.input, 'plain').includes('alpha-secret'), 'a plain value is masked in the review');
  const odd = addToText('codex', undefined, { name: 'o', transport: 'stdio', command: 'c', env: [{ key: 'A', ref: 'B' }] }, 'plain');
  assert.ok(!odd.ok && /own name/.test(odd.error));
  const exp = addToText('codex', undefined, { name: 'o', transport: 'stdio', command: 'c', env: [{ key: 'A', value: 'pre-${B}' }] }, 'plain');
  assert.ok(!exp.ok && /expand/.test(exp.error));
});
ok('differences name fields, never values', () => {
  const a = { name: 'n', transport: 'stdio' as const, command: 'c', args: ['1'], env: [{ key: 'K', value: 'one-secret' }] };
  assert.deepStrictEqual(differences(a, a), []);
  assert.deepStrictEqual(differences(a, { ...a, args: ['2'] }), ['arguments']);
  assert.deepStrictEqual(differences(a, { ...a, env: [{ key: 'K', value: 'two-secret' }] }), ['values']);
  assert.deepStrictEqual(differences(a, { ...a, env: [{ key: 'K', ref: 'K' }] }), ['values']);
  assert.deepStrictEqual(differences(a, { ...a, command: 'd', env: [] }), ['command', 'environment variables']);
});
ok('GlobalLists.diff: missing and different servers, no values; copy preview and apply', () => {
  const { home, lists } = fixtureHome();
  const d = lists.diff();
  assert.deepStrictEqual(d.apps, ['copilot', 'claude', 'codex']);
  assert.deepStrictEqual(d.items.map((i) => [i.name, i.in.join(), i.missing.join(), i.differs.join()]), [
    ['gh', 'copilot', 'claude,codex', ''],
    ['existing', 'claude', 'copilot,codex', ''],
    ['alpha', 'codex', 'copilot,claude', ''],
    ['beta', 'codex', 'copilot,claude', ''],
  ]);
  noSecret(d, 'diff');
  const pv = lists.copyPreview('alpha', 'codex', ['copilot', 'claude', 'codex']);
  assert.ok(pv.ok && pv.items.length === 2, 'the source app is not a target');
  noSecret(pv, 'copy preview');
  const res = lists.apply(pv.token);
  assert.ok(res.ok && res.items.every((i) => i.ok));
  const cl = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
  assert.deepStrictEqual(cl.mcpServers.alpha, { type: 'stdio', command: 'alpha-mcp', args: ['--port', '4000'], env: { ALPHA_KEY: 'alpha-secret' } }, 'the value is copied as it was (plain in Codex)');
  const after = lists.diff();
  assert.ok(!after.items.some((i) => i.name === 'alpha'), 'alpha is now in step');
  // a differing definition: a review with a conflict, replaced only with the tick
  const f = path.join(home, '.claude.json');
  cl.mcpServers.alpha.args = ['--port', '5000'];
  fs.writeFileSync(f, JSON.stringify(cl));
  const d2 = lists.diff();
  assert.deepStrictEqual(d2.items.find((i) => i.name === 'alpha')?.differs, ['arguments']);
  const pv2 = lists.copyPreview('alpha', 'codex', ['claude']);
  assert.ok(pv2.items[0].conflict);
  assert.ok(!lists.apply(pv2.token).ok, 'not replaced without the tick');
  assert.ok(!lists.copyPreview('nope', 'codex', ['claude']).ok);
  assert.ok(!lists.copyPreview('alpha', 'evil', ['claude']).ok);
});
ok('GlobalLists.diff: fewer than two readable lists gives nothing', () => {
  const home = tmp();
  fs.writeFileSync(path.join(home, '.claude.json'), claudeFixture);
  const lists = new GlobalLists(() => globalFiles({}, home));
  // a missing file reads as an empty list: Copilot and Codex count as readable
  assert.ok(lists.diff().items.length > 0);
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), 'mcp_servers = { a = { command = "x" } }\n');
  fs.mkdirSync(path.join(home, '.copilot'));
  fs.writeFileSync(path.join(home, '.copilot', 'mcp-config.json'), '{ broken');
  assert.deepStrictEqual(lists.diff(), { ok: true, apps: ['claude'], items: [] });
});

// ---------------------------------------------------------------- review on #489 (spec 069 change 2026-10-22)
ok('TOML strings: one-pass unescape, literal strings unchanged, shared by both Codex readers', () => {
  assert.strictEqual(tomlUnquote('"C:\\\\notes\\\\tmp"'), 'C:\\notes\\tmp', 'a Windows path is not a newline and a tab');
  assert.strictEqual(tomlUnquote('"a\\tb"'), 'a\tb');
  assert.strictEqual(tomlUnquote('"a\\nb\\rc\\bd\\fe"'), 'a\nb\rc\bd\fe');
  assert.strictEqual(tomlUnquote('"caf\\u00e9"'), 'café');
  assert.strictEqual(tomlUnquote('"\\U0001F600"'), '\u{1F600}');
  assert.strictEqual(tomlUnquote('"say \\"hi\\" \\\\o/"'), 'say "hi" \\o/');
  assert.strictEqual(tomlUnquote('"\\\\u00e9"'), '\\u00e9', 'an escaped backslash before u stays a backslash');
  assert.strictEqual(tomlUnquote("'C:\\notes\\tmp'"), 'C:\\notes\\tmp', 'literal strings are taken as written');
  assert.strictEqual(tomlUnquote("'\\u00e9'"), '\\u00e9');
  assert.strictEqual(tomlUnquote('"\\uD800"'), '\\uD800', 'a surrogate is not decoded');
  assert.strictEqual(tomlUnquote('bare'), undefined);
  assert.deepStrictEqual(tomlStringArray('["C:\\\\a\\\\new", \'x\\n\']'), ['C:\\a\\new', 'x\\n']);
  assert.strictEqual(stripTomlComment('k = "a#b" # c'), 'k = "a#b" ');
  const toml = '[mcp_servers.win]\ncommand = "C:\\\\tools\\\\node.exe"\nargs = ["C:\\\\notes\\\\tmp", \'D:\\new\']\n';
  const g = readGlobal('codex', toml);
  assert.ok(g.ok);
  assert.strictEqual(g.values.get('win')?.command, 'C:\\tools\\node.exe');
  assert.deepStrictEqual(g.values.get('win')?.args, ['C:\\notes\\tmp', 'D:\\new']);
  assert.deepStrictEqual(readCodexMcpToml(toml), [{ name: 'win', spec: { type: 'stdio', command: 'C:\\tools\\node.exe', args: ['C:\\notes\\tmp', 'D:\\new'] } }], 'spec 061 reads it the same way');
  const q = readGlobal('codex', '[mcp_servers."a\\u0062c"]\ncommand = "x"\n');
  assert.ok(q.ok && q.servers[0].name === 'abc', 'quoted table keys use the same unescape');
});

ok('symlinked file: written through the link, the link stays, backup next to the real file', () => {
  const d = tmp();
  const real = path.join(d, 'dotfiles', 'claude.json');
  fs.mkdirSync(path.dirname(real));
  fs.writeFileSync(real, '{"a":1}\n');
  const link = path.join(d, '.claude.json');
  try {
    fs.symlinkSync(real, link);
  } catch (e) {
    if (process.platform === 'win32') {
      console.log('skip symlink check (symlinks not permitted here):', (e as NodeJS.ErrnoException).code);
      return;
    }
    throw e;
  }
  assert.strictEqual(writeTarget(link), real);
  const w = backupAndWrite(link, '{"a":2}\n', textHash('{"a":1}\n'), Date.UTC(2026, 9, 22, 1, 0, 0));
  assert.ok(w.ok && w.backup, JSON.stringify(w));
  assert.ok(fs.lstatSync(link).isSymbolicLink(), 'the link is still a link');
  assert.strictEqual(fs.readFileSync(real, 'utf8'), '{"a":2}\n', 'the link target changed');
  assert.ok(fs.existsSync(path.join(path.dirname(real), w.backup as string)), 'backup next to the real file');
  assert.ok(!fs.readdirSync(d).some((x) => x.includes('durbar')), 'nothing written next to the link');
  // a dangling link (the app has not created the file yet): the file is created at the target
  const real2 = path.join(d, 'dotfiles', 'config.toml');
  const link2 = path.join(d, 'config.toml');
  fs.symlinkSync(real2, link2);
  assert.ok(backupAndWrite(link2, 'x = 1\n', textHash(undefined), Date.now()).ok);
  assert.ok(fs.lstatSync(link2).isSymbolicLink());
  assert.strictEqual(fs.readFileSync(real2, 'utf8'), 'x = 1\n');
  // a loop is refused, nothing written
  const l1 = path.join(d, 'l1');
  const l2 = path.join(d, 'l2');
  fs.symlinkSync(l2, l1);
  fs.symlinkSync(l1, l2);
  assert.strictEqual(writeTarget(l1), undefined);
  assert.ok(!backupAndWrite(l1, '{}', textHash(undefined), Date.now()).ok);
});

// A stand-in for the electron module, so registerMcpIpc runs in plain Node; one object for every test here, since `ipcguard` keeps the
// `ipcMain` of the first load (the module stays cached).
const handlers = new Map<string, unknown>();
const fake = { ipcMain: { handle: (ch: string, fn: unknown) => handlers.set(ch, fn), on: () => undefined }, safeStorage: { isEncryptionAvailable: () => false } };
ok('FR-009 wiring: Claude agents only, Settings off-list, folder extra wins, values masked (through registerMcpIpc)', () => {
  const electronPath = require.resolve('electron');
  const saved = require.cache[electronPath];
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { registerMcpIpc } = require('../src/main/mcpipc') as typeof import('../src/main/mcpipc');
    // spec 010 FR-031: main hands its simulator decision to the guard before registering anything; here: not the simulator
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
    const d = tmp();
    const claudeFile = path.join(d, '.claude.json');
    const GSECRET = 'glob-planted-SECRET-55aa66bb';
    fs.writeFileSync(
      claudeFile,
      JSON.stringify({
        projects: {},
        mcpServers: {
          notes: { type: 'stdio', command: 'node', args: ['n.js'], env: { NOTES_TOKEN: GSECRET } },
          shared: { type: 'stdio', command: 'node', args: ['user.js'] },
          gone: { type: 'stdio', command: 'node', args: ['g.js'] },
        },
      }),
    );
    const lists = new GlobalLists(() => ({ copilot: { app: 'copilot', file: path.join(d, 'none.json'), label: 'c' }, claude: { app: 'claude', file: claudeFile, label: 'l' }, codex: { app: 'codex', file: path.join(d, 'none.toml'), label: 'x' } }));
    const store = new McpStore(path.join(d, 'm.json'));
    store.load();
    store.setAmbientDisabled(claudeOffKey('gone'), true);
    const folder = path.join(d, 'proj');
    const up = store.upsert(folder, { name: 'Shared', transport: 'stdio', command: 'node', args: ['folder.js'], env: [], headers: [] });
    assert.ok(up.ok, JSON.stringify(up));
    store.setEnabled(folder, 'Shared', true, true);
    const agent = (id: string, adapterId: string): AgentInfo => ({ id, name: 'proj', cwd: folder, folders: [folder], permMode: 'read-only', adapterId }) as unknown as AgentInfo;
    const agents = new Map<string, AgentInfo>([['c1', agent('c1', 'claude')], ['p1', agent('p1', 'copilot')], ['x1', agent('x1', 'codex')]]);
    const appOf = (id: string): string | undefined => agents.get(id)?.adapterId;
    const mcp = registerMcpIpc({
      store: () => store,
      agents,
      router: { onEvent: () => undefined, forAgent: () => undefined } as never,
      dev: {} as never,
      appOf,
      globalFor: (id) => sessionGlobalFor(appOf(id), lists, store.ambientDisabled()),
    });
    assert.ok(handlers.has('agents:mcp'));
    const c = mcp.optionsFor('c1').mcpServers;
    assert.deepStrictEqual(Object.keys(c).sort(), ['Shared', 'notes'], 'user list (minus the off-list) and the folder extra');
    assert.deepStrictEqual(c.Shared.args, ['folder.js'], 'a folder extra wins over a user-list server of the same name');
    assert.strictEqual(c.notes.env?.NOTES_TOKEN, GSECRET, 'the session gets the value (main only)');
    assert.ok(!('gone' in c), 'the Settings off-list is honoured');
    for (const id of ['p1', 'x1']) assert.deepStrictEqual(Object.keys(mcp.optionsFor(id).mcpServers), ['Shared'], `no Claude user list for ${id}`);
    assert.ok(mcp.secretValuesFor('c1').includes(GSECRET), 'user-list values are masked in MCP events');
    assert.ok(!mcp.secretValuesFor('p1').includes(GSECRET));
    assert.deepStrictEqual(mcpSecretValues({ a: { type: 'stdio', command: 'x', env: { K: 'value-1' } } }, undefined, { b: { type: 'http', url: 'u', headers: { H: 'value-2' } } }).sort(), ['value-1', 'value-2']);
    assert.deepStrictEqual(Object.keys(mergeSessionServers({ x: { type: 'http', url: 'u' }, y: { type: 'http', url: 'v' } }, {}, new Set(['y']))), ['x'], 'the agent\'s own off-switch drops a user-list server');
  } finally {
    if (saved) require.cache[electronPath] = saved;
    else delete require.cache[electronPath];
  }
});

ok('FR-070 (issue #1639): the Copilot CLI list\'s header and env values mask a Copilot agent\'s Details and Copy diagnostics (through registerMcpIpc)', () => {
  const electronPath = require.resolve('electron');
  const saved = require.cache[electronPath];
  require.cache[electronPath] = { id: electronPath, filename: electronPath, loaded: true, exports: fake } as unknown as NodeJS.Module;
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const realFs = require('fs') as typeof import('fs');
  const realRead = realFs.readFileSync;
  const consoleSaved = { log: console.log, warn: console.warn, error: console.error, info: console.info, debug: console.debug };
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { registerMcpIpc } = require('../src/main/mcpipc') as typeof import('../src/main/mcpipc');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    (require('../src/main/ipcguard') as typeof import('../src/main/ipcguard')).initSimGuard(false);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { redact } = require('../src/shared/redact') as typeof import('../src/shared/redact');
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const W = require(path.join(__dirname, '..', '..', 'src', 'renderer', 'mcpwords.js')) as { diagnostics: (o: unknown) => string };
    // Invented values with no token shape and no secret name next to them: only the session's value list can hide them.
    const HDR = 'plainvalue-not-a-token-shape-1234';
    const ENV = 'plainenvvalue-not-a-token-shape-5678';
    const SHORT = 'q7z'; // 3 characters: under mcpSecretValues' 4-character minimum
    const FOUR = 'w8k4'; // exactly 4 characters: kept
    const MCP = 'mcp-planted-SECRET-from-copilot-list';
    const PASS = 'correct-horse-battery-staple'; // lowercase words with hyphens: not a plain setting value, kept
    const PLAIN = ['true', 'production', '1234', 'application/json', 'DEBUG', 'Info'];
    const ROTATED = 'rotatedvalue-not-a-token-shape-9012';
    const SMTP = 'qwhzmtrbvkpdlsfn'; // 16 lower-case letters (~75 bits) under a secret name: masked (second review of #1650)
    const W17 = 'abcdefghijklmnopq'; // one word of 17 letters: over the 16-letter cap, masked
    const W16 = 'abcdefghijklmnop'; // 16 letters: a plain word, left out
    const N16 = '1234567890123456'; // 16 digits: over the 15-digit cap, masked
    const N15 = '123456789012345'; // 15 digits: a plain number, left out
    const SUB = 'not-a-token-shape'; // a Claude-list value inside the Copilot values: the final longest-first sort must mask the longer one first
    const FOLDERV = 'folder-extra-value-not-a-shape-3344';
    for (const v of [HDR, ENV]) assert.strictEqual(redact(`server said ${v}`), `server said ${v}`, `precondition: the shape rules alone leave ${v} (so the test needs the value list)`);
    const d = tmp();
    const cop = path.join(d, 'copilot');
    fs.mkdirSync(cop);
    const cfgFile = path.join(cop, 'mcp-config.json');
    const writeCfg = (hdr: string): void => fs.writeFileSync(
      cfgFile,
      JSON.stringify({
        mcpServers: {
          remote: { type: 'http', url: 'https://mcp.example.com/mcp', headers: { 'X-Thing': hdr, Accept: 'application/json' } },
          local: { type: 'local', command: 'node', args: ['s.js'], env: { THING: ENV, TINY: SHORT, FOURS: FOUR, PHRASE: PASS, DEBUG: 'true', NODE_ENV: 'production', PORT: '1234', LEVEL: 'DEBUG', LOG: 'Info', SMTP_PASSWORD: SMTP, WORD17: W17, WORD16: W16, NUM16: N16, NUM15: N15 } },
          offone: { type: 'http', url: 'https://off.example.com/mcp', headers: { 'X-Off': MCP } },
        },
      }),
    );
    writeCfg(HDR);
    const store = new McpStore(path.join(d, 'm.json'));
    store.load();
    store.setAmbientDisabled('offone', true); // switched off in Settings: its values still mask (the runtime still has them in its file)
    const folder = path.join(d, 'proj');
    const up = store.upsert(folder, { name: 'xtra', transport: 'stdio', command: 'node', args: ['x.js'], env: [{ key: 'XTRA', value: FOLDERV }], headers: [] });
    assert.ok(up.ok, JSON.stringify(up));
    store.setEnabled(folder, 'xtra', true, true);
    const agent = (id: string, adapterId: string): AgentInfo => ({ id, name: 'proj', cwd: folder, folders: [folder], permMode: 'read-only', adapterId }) as unknown as AgentInfo;
    const agents = new Map<string, AgentInfo>([['p1', agent('p1', 'copilot')], ['c1', agent('c1', 'claude')], ['x1', agent('x1', 'codex')], ['u1', agent('u1', undefined as unknown as string)]]);
    let emit: (e: unknown) => void = () => undefined;
    let storeThrows = false;
    let storeCalls = 0;
    let cliThrows = false;
    const logs: string[] = [];
    const out: string[] = [];
    for (const k of Object.keys(consoleSaved) as (keyof typeof consoleSaved)[]) console[k] = (...a: unknown[]) => { out.push(a.map(String).join(' ')); };
    handlers.clear();
    const mcp = registerMcpIpc({
      store: () => { storeCalls++; if (storeThrows) throw new Error('store not ready'); return store; },
      agents,
      router: { onEvent: (fn: (e: unknown) => void) => { emit = fn; }, forAgent: () => undefined } as never,
      dev: { get DURBAR_COPILOT_DIR() { if (cliThrows) throw new Error('copilot read failed'); return cop; } } as never,
      appOf: (id) => agents.get(id)?.adapterId,
      globalFor: () => ({ g: { type: 'stdio', command: 'x', env: { G: SUB } } }),
      log: (_a, action) => { logs.push(action); },
    });
    // One read of the file per call (the names and the values come from the same read).
    let reads = 0;
    realFs.readFileSync = ((f: unknown, ...rest: unknown[]) => { if (String(f) === cfgFile) reads++; return (realRead as (...x: unknown[]) => unknown)(f, ...rest); }) as typeof realFs.readFileSync;
    const vals = mcp.secretValuesFor('p1');
    assert.strictEqual(reads, 1, `FR-070 one read: secretValuesFor reads mcp-config.json once per call (got ${reads})`);
    realFs.readFileSync = realRead;
    assert.ok(vals.includes(HDR), 'FR-070 header: a Copilot-list header value is in the mask list');
    assert.ok(vals.includes(ENV), 'FR-070 env: a Copilot-list env value is in the mask list');
    assert.ok(vals.includes(MCP), 'FR-070 off: a server switched off in Settings still gives its values');
    assert.ok(vals.includes(FOUR), 'FR-070 min length: a 4-character value is kept');
    assert.ok(!vals.includes(SHORT), 'FR-070 min length: a value under 4 characters is skipped (mcpSecretValues rule, also for the Copilot list)');
    assert.ok(vals.includes(PASS), 'FR-070 plain kept: lowercase words joined by hyphens are not a plain setting value');
    for (const v of PLAIN) assert.ok(!vals.includes(v), `FR-070 plain: the plain setting value ${v} is not in the mask list`);
    assert.ok(vals.includes(SMTP), 'FR-070 name: a 16-letter value under SMTP_PASSWORD is in the mask list');
    assert.ok(vals.includes(W17), 'FR-070 cap letters: a 17-letter word is in the mask list');
    assert.ok(!vals.includes(W16), 'FR-070 cap letters: a 16-letter word is a plain setting value');
    assert.ok(vals.includes(N16), 'FR-070 cap digits: a 16-digit number is in the mask list');
    assert.ok(!vals.includes(N15), 'FR-070 cap digits: a 15-digit number is a plain setting value');
    assert.ok(vals.includes(SUB) && vals.includes(FOLDERV), 'precondition: the Claude-list and folder values are in the list');
    assert.ok([...vals].every((v, i, a) => i === 0 || a[i - 1].length >= v.length), 'FR-070 order: longest first');
    assert.strictEqual(maskMcpError(`echo ${HDR} end`, vals), 'echo •••••• end', 'FR-070 sort: a Claude-list value inside a Copilot value leaves one ••••••, no part of the longer value');
    // An agent whose app is unknown is masked with them too (fail closed).
    const u = mcp.secretValuesFor('u1');
    assert.ok(u.includes(HDR) && u.includes(ENV), `FR-070 scope unknown: an agent of unknown app gets the Copilot-list values: ${u.length}`);
    // A Claude or Codex agent's servers were never given these values: their text is not masked with them.
    for (const id of ['c1', 'x1']) {
      const o = mcp.secretValuesFor(id);
      assert.ok(!o.includes(HDR) && !o.includes(ENV) && !o.includes(MCP), `FR-070 scope: ${id} (not Copilot) does not get the Copilot-list values: ${o.length}`);
    }
    // The error path of the issue: a server echoes the values in its error; Details shows the reply's `error`, Copy diagnostics builds its text from it.
    const raw = `401 from upstream: header X-Thing=${HDR} rejected; env THING ${ENV} unknown; DEBUG true production 1234`;
    emit({ type: 'mcp', sessionId: 'p1', servers: [{ name: 'remote', status: 'failed', error: raw }, { name: 'local', status: 'failed', error: raw }] });
    const frame = { url: require('url').pathToFileURL(path.join(__dirname, '..', 'src', 'renderer', 'index.html')).href };
    const reply = (handlers.get('agents:mcp') as (e: unknown, id: unknown) => { servers: { name: string; error?: string }[] })({ senderFrame: frame, sender: { mainFrame: frame } }, 'p1');
    const rows = reply.servers.filter((x) => x.name === 'remote' || x.name === 'local');
    assert.strictEqual(rows.length, 2, `both Copilot-list rows are in the reply: ${JSON.stringify(reply.servers.map((x) => x.name))}`);
    for (const r of rows) {
      assert.ok(typeof r.error === 'string' && r.error.includes('••••••'), `FR-070 Details: ${r.name}'s error is there, masked: ${r.error}`);
      assert.ok(!r.error?.includes(HDR), `FR-070 Details header: ${r.name}'s error does not show the header value`);
      assert.ok(!r.error?.includes(ENV), `FR-070 Details env: ${r.name}'s error does not show the env value`);
      assert.ok(/DEBUG true production 1234/.test(r.error ?? ''), `FR-070 Details plain: plain words stay readable: ${r.error}`);
      // Copy diagnostics copies what the screen shows (spec 120 Q43; the window masks nothing again): the reply's `error`, which main masked
      // (control: the raw error keeps the value, so the value is hidden by main's reply masking, until spec 120 stage 3).
      const control = W.diagnostics({ server: r.name, entry: { ...r, error: raw }, app: 'copilot', appVersion: '1.0.0' });
      assert.ok(control.includes(HDR), 'control: Copy diagnostics alone does not hide a shape-less value (main\'s reply masking does)');
      const text = W.diagnostics({ server: r.name, entry: r, app: 'copilot', appVersion: '1.0.0' });
      assert.ok(text.includes('Error: ' + String(r.error).replace(/\s+/g, ' ').slice(0, 60)) && !text.includes(HDR) && !text.includes(ENV), `FR-070 Copy diagnostics: ${r.name}'s text carries the reply's masked error as shown: ${text}`);
    }
    assert.ok(!JSON.stringify(reply).includes(HDR) && !JSON.stringify(reply).includes(ENV), 'FR-070: no Copilot-list value anywhere in the agents:mcp reply');
    const view = (handlers.get('mcp:state') as (e: unknown) => unknown)({ senderFrame: frame, sender: { mainFrame: frame } });
    assert.ok(JSON.stringify(view).includes('remote'), 'the window\'s Copilot-list view lists the servers');
    assert.ok(!JSON.stringify(view).includes(HDR) && !JSON.stringify(view).includes(ENV), 'FR-070: the window\'s Copilot-list view holds no value');
    // Re-read on every call, and kept for the run: a rotated value joins, the old one stays (the running server may still echo it).
    writeCfg(ROTATED);
    const after = mcp.secretValuesFor('p1');
    assert.ok(after.includes(ROTATED), 'FR-070 re-read: a value written to the file after registration is in the next list');
    assert.ok(after.includes(HDR), 'FR-070 kept: the value before the rotation stays in the list for the run');
    fs.writeFileSync(cfgFile, '{ "mcpServers": { half'); // half-written
    assert.ok(mcp.secretValuesFor('p1').includes(ROTATED), 'FR-070 kept: a half-written file does not drop the values');
    writeCfg(ROTATED);
    // A store that cannot be read (T560 slice 5, review round 1: fail closed, no shape mask is left to cover for a short list): `secretValuesFor` throws; the Copilot values stay readable on their own.
    storeThrows = true;
    assert.throws(() => mcp.secretValuesFor('p1'), /store not ready/, 'a throwing folder store throws: every sink then says the values could not be checked');
    const noStore = mcp.copilotValuesFor('p1');
    storeThrows = false;
    assert.ok(noStore.includes(ROTATED) && noStore.includes(ENV), `FR-070 store: the Copilot values stay readable without the store: ${noStore.length}`);
    // The other way: a throwing Copilot read keeps the folder extras and Claude's list (and the Copilot values kept from earlier reads).
    cliThrows = true;
    let noCli: string[] = [];
    try { noCli = mcp.secretValuesFor('p1'); } finally { cliThrows = false; }
    assert.ok(noCli.includes(FOLDERV), `FR-070 cli: a throwing Copilot read keeps the folder extra's value: ${noCli.length}`);
    assert.ok(noCli.includes(SUB), `FR-070 cli: a throwing Copilot read keeps Claude's list value: ${noCli.length}`);
    assert.ok(noCli.includes(ROTATED), 'FR-070 cli: a throwing Copilot read keeps the values read before');
    // Notes and search with a locked vault: copilotValuesFor gives the Copilot-list values and never asks the folder store.
    storeCalls = 0;
    const cv = mcp.copilotValuesFor('p1');
    assert.ok(cv.includes(ROTATED) && cv.includes(ENV) && cv.includes(SMTP), `FR-070 vault-free: copilotValuesFor gives the Copilot-list values: ${cv.length}`);
    assert.strictEqual(storeCalls, 0, 'FR-070 vault-free: copilotValuesFor never asks the folder store (which could unlock the vault)');
    assert.ok(!cv.includes(FOLDERV) && !cv.includes(SUB), 'FR-070 vault-free: copilotValuesFor gives the Copilot list only');
    assert.ok(cv.every((v, i, a) => i === 0 || a[i - 1].length >= v.length), 'FR-070 vault-free: longest first');
    assert.deepStrictEqual(mcp.copilotValuesFor('c1'), [], 'FR-070 vault-free: a Claude agent gets no Copilot-list value');
    assert.deepStrictEqual(mcp.copilotValuesFor('nobody'), [], 'FR-070 vault-free: an unknown agent id gets nothing');
    // Session start (optionsFor) keeps the values a fresh agent starts with, though no mask call ran before the file changed.
    agents.set('p2', agent('p2', 'copilot'));
    mcp.optionsFor('p2');
    writeCfg(HDR);
    assert.ok(mcp.secretValuesFor('p2').includes(ROTATED), 'FR-070 start: the value p2 started with stays after the file changed');
    // No value in a log line: the injected activity log and the console saw none.
    const seen = [...logs, ...out].join('\n');
    for (const v of [HDR, ENV, MCP, ROTATED, SMTP]) assert.ok(!seen.includes(v), 'FR-070 log: no Copilot-list value in a log line');
  } finally {
    realFs.readFileSync = realRead;
    Object.assign(console, consoleSaved);
    if (saved) require.cache[electronPath] = saved;
    else delete require.cache[electronPath];
  }
});

ok('FR-070 (second review of #1650): the Copilot list\'s name and value rules, both ways', () => {
  // The names: secretFlag already classifies these (the rule is reused, not copied); pin and otp are this list's own additions.
  for (const n of ['SMTP_PASSWORD', 'DB_PASS', 'GITHUB_TOKEN', 'X-Api-Key', 'Authorization', 'Cookie']) assert.ok(secretFlag(n) && secretSettingName(n), `FR-070 names: ${n} is secret-looking`);
  for (const n of ['NODE_ENV', 'LOG_LEVEL', 'PORT', 'Accept', 'Content-Type', 'API_URL', 'AWS_REGION', 'BIN', 'HOST', 'SPINNER', 'PINNED']) assert.ok(!secretSettingName(n), `FR-070 names: ${n} is not secret-looking`);
  assert.ok(!secretFlag('PIN_CODE') && secretSettingName('PIN_CODE'), 'FR-070 names pin: PIN_CODE is secret-looking here (secretFlag does not know pin)');
  assert.ok(secretSettingName('smtpOtp'), 'FR-070 names otp: smtpOtp is secret-looking (camelCase word otp)');
  const list = (env: Record<string, string>, headers: Record<string, string> = {}): string[] => copilotListValues([{ env, headers }]);
  // Secret-looking names: every plain form is masked (Paco's probes), except the never-secret words.
  const secretCases: [string, string][] = [
    ['SMTP_PASSWORD', 'qwhzmtrbvkpdlsfn'], ['SMTP_PASSWORD', 'QWHZMTRBVKPDLSFN'], ['SMTP_PASSWORD', 'Qwhzmtrbvkpdlsfn'], ['PIN_CODE', '482913'],
    ['DB_PASS', 'https://api.github.com'], ['DB_PASS', 'us-east-1'], ['DB_PASS', '/usr/local/bin'], ['DB_PASS', 'localhost:3000'], ['DB_PASS', 'application/json'], ['DB_PASS', 'production'],
  ];
  for (const [k, v] of secretCases) assert.deepStrictEqual(list({ [k]: v }), [v], `FR-070 name rule: ${k}=${v} is masked`);
  assert.deepStrictEqual(list({}, { 'X-Api-Key': 'admin/s3cr3t-passw0rd' }), ['admin/s3cr3t-passw0rd'], 'FR-070 name rule: an X-Api-Key header admin/... is masked');
  for (const v of ['true', 'FALSE', 'None', 'null']) assert.deepStrictEqual(list({ AUTH_ENABLED: v }), [], `FR-070 never secret: AUTH_ENABLED=${v} is left out`);
  // Non-secret names: the plain forms are left out.
  const plainCases: [string, string][] = [
    ['NODE_ENV', 'production'], ['DEBUG', 'true'], ['PORT', '1234'], ['API_URL', 'https://api.github.com'], ['API_URL', 'https://api.example.com:8443/v2/repos/'],
    ['AWS_REGION', 'us-east-1'], ['AWS_REGION', 'ap-southeast-2'], ['AWS_REGION', 'us-gov-west-1'], ['BIN', '/usr/local/bin'], ['BIN', 'C:\\Program Files\\nodejs'], ['BIN', '~/bin'],
    ['HOST', 'localhost:3000'], ['HOST', 'db.internal:5432'], ['HOST', '127.0.0.1'],
  ];
  for (const [k, v] of plainCases) assert.deepStrictEqual(list({ [k]: v }), [], `FR-070 plain: ${k}=${v} is left out`);
  assert.deepStrictEqual(list({}, { Accept: 'application/json' }), [], 'FR-070 plain: Accept: application/json is left out');
  assert.deepStrictEqual(list({}, { Accept: 'text/event-stream' }), [], 'FR-070 plain: Accept: text/event-stream is left out');
  // Non-secret names: forms that are not plain stay masked (no secret under an innocent name loses more than it must).
  const keptCases: [string, string][] = [
    ['CONFIG', 'admin/s3cr3t-passw0rd'], // not a registered media type
    ['HOST', 'admin:12345'], // a one-word host with a port reads as a user and a PIN
    ['API_URL', 'https://user:pw@api.example.com'], ['API_URL', 'https://api.example.com/x?key=abc'], ['API_URL', 'https://api.example.com/#frag'], // user-info, query, fragment
    ['API_URL', 'https://hooks.example.com/T0AB12CD/aB3dE5fG7h'], // a short mixed path segment (upper, lower, digits)
    ['BIN', '/srv/keys/aB3dE5fG7h'], // the same in a path
    ['BIN', '/opt/ab12cd34ef56gh78ij'], // letters and digits in 16+ characters in a path
    ['API_URL', 'https://hooks.example.com/services/ab12cd34ef56gh78ij90'], // letters and digits in 16+ characters
    ['API_URL', 'https://intranet/x'], // a one-label host
    ['BIN', '/Hk3j9aBc2Lm8Qp4Rs6Tu'], ['BIN', '/opt/' + 'a'.repeat(41)], // a token-like or too long path segment
    ['ZONE', 'us-east'], // no number: not a region
  ];
  for (const [k, v] of keptCases) assert.deepStrictEqual(list({ [k]: v }), [v], `FR-070 kept: ${k}=${v} is masked`);
  // Third review of #1650: capability URLs, tunnel hosts and passphrase shapes under plain names; webhook-like names.
  for (const n of ['WEBHOOK_URL', 'SLACK_WEBHOOK', 'SLACKWEBHOOK', 'HOOK', 'SENTRY_DSN', 'DSN', 'SEED', 'SALT', 'TOTP', 'MFA', 'mfaCode']) {
    assert.ok(secretSettingName(n), `FR-070 names hook: ${n} is secret-looking`);
    assert.deepStrictEqual(list({ [n]: 'https://api.github.com' }), ['https://api.github.com'], `FR-070 names hook: any URL under ${n} is masked`);
  }
  for (const n of ['SEEDING', 'SALTY', 'HOOKUP', 'DSNX']) assert.ok(!secretSettingName(n), `FR-070 names hook: ${n} is not secret-looking (whole words only)`);
  for (const n of ['WEBHOOKURL', 'SLACKWEBHOOKURL']) assert.ok(secretSettingName(n), `FR-070 names inside: ${n} is secret-looking (webhook inside a word)`);
  for (const n of ['SENTRYDSN', 'SLACKHOOK', 'HOOKS_URL', 'ZapierHooks', 'x-hooks']) assert.ok(secretSettingName(n), `FR-070 names ending: ${n} is secret-looking (a word ending in hook, hooks or dsn)`);
  for (const n of ['HOOKUP', 'HOOKED', 'SPINNER', 'SEEDING', 'SEEDS', 'SALTED', 'NOTIFY_URL', 'DSNAME']) assert.ok(!secretSettingName(n), `FR-070 names ending: ${n} is not secret-looking`);
  const capCases: [string, string][] = [
    ['ENDPOINT', 'https://hooks.zapier.com/hooks/catch/1234567/abc9xyz/'], // 7 digits and a lower+digit id
    ['ENDPOINT', 'https://example.com/hook/3f9a1c2b7d'], // a 10-character lower+digit id
    ['ENDPOINT', 'https://example.com/catch/1234567'], // a 7-digit run
    ['ENDPOINT', 'https://example.com/i/AbCdEfGhIjKlMnOp'], // a mixed-case letters id
    ['ENDPOINT', 'https://example.com/repos/Owner/repo'], // upper case in a segment (over-masking accepted)
    ['ENDPOINT', 'https://abc123.ngrok.io'], ['ENDPOINT', 'https://abc123.ngrok.io/api'], // the left-most host label is an id
    ['HOST', 'abc123.ngrok.io:443'], // the same in host:port
    ['PHRASE', 'bad-staple-horse-7'], ['CHAT', 'ab-cdefgh-12'], ['ZONE', 'xx-east-1'], ['ZONE', 'us-upward-1'], // not a real region
  ];
  for (const [k, v] of capCases) assert.deepStrictEqual(list({ [k]: v }), [v], `FR-070 url words: ${k}=${v} is masked`);
  const stillPlain: [string, string][] = [
    ['API_URL', 'https://api.github.com/v3'], ['API_URL', 'https://api.github.com/repos/'], ['API_URL', 'https://example.com/.well-known/openid-configuration'],
    ['API_URL', 'https://example.com/api/v2/items/123456'], ['API_URL', 'http://127.0.0.1:8080/mcp'],
    ['AWS_REGION', 'eu-west-3'], ['AWS_REGION', 'cn-north-1'], ['AWS_REGION', 'ca-central-1'], ['AWS_REGION', 'us-iso-east-1'],
  ];
  for (const [k, v] of stillPlain) assert.deepStrictEqual(list({ [k]: v }), [], `FR-070 url words plain: ${k}=${v} is left out`);
  // Fourth review: a word chain is capped at four words and 40 characters (path segment and left-most host label).
  const CHAIN = 'https://example.com/i/qwhzmtrbvkpdlsfn-xkcdtrbvkpdlsfnq-pwhzmtrbvkpdlsfn'; // 48 letters in three groups, 50 characters
  assert.deepStrictEqual(list({ ENDPOINT: CHAIN }), [CHAIN], 'FR-070 chain length: a 50-character letters-only chain segment is masked');
  const FIVE = 'https://example.com/i/abc-def-ghi-jkl-mno'; // five short words, 19 characters
  assert.deepStrictEqual(list({ ENDPOINT: FIVE }), [FIVE], 'FR-070 chain words: a segment of five joined words is masked');
  const HOSTCHAIN = 'https://qwhzmtrbvkpdlsfn-xkcdtrbvkpdlsfnq-pwhzmtrbv.example.com'; // left-most label of 43 characters, three words
  assert.deepStrictEqual(list({ ENDPOINT: HOSTCHAIN }), [HOSTCHAIN], 'FR-070 chain length: a left-most host label over 40 characters is masked');
  assert.deepStrictEqual(list({ API_URL: 'https://example.com/.well-known/openid-configuration' }), [], 'FR-070 chain plain: openid-configuration stays left out');
  assert.deepStrictEqual(list({ API_URL: 'https://example.com/a-b-c-d' }), [], 'FR-070 chain plain: four joined words stay left out');
  for (const v of ['https://qwhzmtrbvkpdlsfn.example.com/', 'https://qwhz-mtrb-vkpd-lsfn.example.com']) assert.deepStrictEqual(list({ ENDPOINT: v }), [], `[KNOWN GAP] a letters-only left-most host label is left out (named in FR-070): ${v}`);
  assert.deepStrictEqual(list({ HOST: 'qwhzmtrbvkpdlsfn.internal:5432' }), [], '[KNOWN GAP] a letters-only host label with a port is left out (named in FR-070)');
  assert.deepStrictEqual(list({ API_URL: 'https://example.com/i/qwhzmtrbvkpdlsfn' }), [], '[KNOWN GAP] a letters-only path word of up to 16 letters under a plain name is left out (named in FR-070)');
  assert.ok(!plainSettingValue('/ab'.repeat(90)), 'FR-070 length: a value over 256 characters is never plain (here a path of short segments)');
  assert.ok(plainSettingValue('/a/b'), 'control: a short path is plain');
});

// ---------------------------------------------------------------- review on #492 (spec 069 change 2026-10-22)
ok('copy preview masks a secret in the source command, arguments and URL (FR-012, SC-002)', () => {
  const home = tmp();
  fs.mkdirSync(path.join(home, '.codex'));
  const ARG = 'ghp_plantedARGsecret0123456789abcdefABCD';
  const URLK = 'planted-url-key-SECRET-778899';
  const CMDK = 'planted-cmd-SECRET-445566';
  fs.writeFileSync(
    path.join(home, '.codex', 'config.toml'),
    `[mcp_servers.leaky]\ncommand = "env API_TOKEN=${CMDK} leaky-mcp"\nargs = ["--api-key", "${ARG}", "--token=${ARG}"]\n\n[mcp_servers.leakyhttp]\nurl = "https://mcp.example.com/mcp?api_key=${URLK}"\n`,
  );
  const lists = new GlobalLists(() => globalFiles({}, home));
  for (const name of ['leaky', 'leakyhttp']) {
    const pv = lists.copyPreview(name, 'codex', ['copilot', 'claude']);
    assert.ok(pv.ok && pv.items.length === 2, JSON.stringify(pv));
    const out = JSON.stringify(pv);
    for (const x of [ARG, URLK, CMDK]) assert.ok(!out.includes(x), `${name}: the copy preview holds a planted value`);
    const res = lists.apply(pv.token);
    assert.ok(res.ok, 'the real values are still written');
  }
  const cl = JSON.parse(fs.readFileSync(path.join(home, '.claude.json'), 'utf8'));
  assert.deepStrictEqual(cl.mcpServers.leaky.args, ['--api-key', ARG, `--token=${ARG}`], 'the file gets the value, the window does not');
  assert.ok(cl.mcpServers.leakyhttp.url.includes(URLK));
  assert.ok(!previewText('codex', { name: 'a', transport: 'http', url: `https://x/mcp?token=${URLK}` }, 'ref').includes(URLK), 'the add review masks too');
});

ok('copy keeps switched off, hidden tools and tool lists, or refuses the file that cannot hold them', () => {
  const toml = [
    '[mcp_servers.offsrv]',
    'command = "off-mcp"',
    'enabled = false',
    '',
    '[mcp_servers.hide]',
    'command = "hide-mcp"',
    'disabled_tools = ["delete_repo", "push"]',
    '',
    '[mcp_servers.only]',
    'url = "https://only.example.com/mcp"',
    'enabled_tools = ["search"]',
    '',
  ].join('\n');
  const g = readGlobal('codex', toml);
  assert.ok(g.ok);
  const off = neutralFrom('codex', 'offsrv', g.values.get('offsrv') ?? {});
  assert.ok(off.ok && off.input.off === true, 'enabled = false is read');
  for (const app of ['copilot', 'claude'] as const) {
    const r = addToText(app, undefined, off.input, 'plain');
    assert.ok(!r.ok && /enabled = false/.test(r.error), `${app}: a switched-off server is not copied as on`);
  }
  const back = addToText('codex', undefined, { ...off.input, name: 'offsrv2' }, 'plain');
  assert.ok(back.ok && back.text.includes('enabled = false'), 'Codex keeps it off');
  const hide = neutralFrom('codex', 'hide', g.values.get('hide') ?? {});
  assert.ok(hide.ok && JSON.stringify(hide.input.disabledTools) === '["delete_repo","push"]');
  for (const app of ['copilot', 'claude'] as const) {
    const r = addToText(app, undefined, hide.input, 'plain');
    assert.ok(!r.ok && /disabled_tools/.test(r.error), `${app}: hidden tools are not dropped silently`);
  }
  const hb = addToText('codex', undefined, { ...hide.input, name: 'hide2' }, 'plain');
  assert.ok(hb.ok && hb.text.includes('disabled_tools = ["delete_repo", "push"]'), 'Codex takes the list (a list, not a string)');
  const re = readGlobal('codex', hb.ok ? hb.text : '');
  assert.ok(re.ok && JSON.stringify(re.values.get('hide2')?.disabled_tools) === '["delete_repo","push"]', 'and reads it back');
  const only = neutralFrom('codex', 'only', g.values.get('only') ?? {});
  assert.ok(only.ok);
  const cop = addToText('copilot', undefined, only.input, 'plain');
  assert.ok(cop.ok && JSON.parse(cop.text).mcpServers.only.tools[0] === 'search', 'Copilot keeps the tool list');
  const cla = addToText('claude', undefined, only.input, 'plain');
  assert.ok(!cla.ok && /tools/.test(cla.error), 'Claude Code cannot hold a tool list: refused');
  const copTools = neutralFrom('copilot', 't', { type: 'local', command: 'x', tools: ['a', 'b'] });
  assert.ok(copTools.ok && !addToText('claude', undefined, copTools.input, 'plain').ok, 'a Copilot tools list is not dropped for Claude');
  const star = neutralFrom('copilot', 't', { type: 'local', command: 'x', tools: ['*'] });
  assert.ok(star.ok && addToText('claude', undefined, star.input, 'plain').ok, 'tools ["*"] is no restriction');
  assert.ok(addToText('claude', undefined, { name: 'f', transport: 'stdio', command: 'x', tools: ['a'] }, 'plain').ok, 'the add form keeps its old behaviour');
  const cwd = neutralFrom('claude', 'w', { type: 'stdio', command: 'x', cwd: '/proj' });
  assert.ok(!cwd.ok && /working directory/.test(cwd.error), 'a JSON cwd is refused like a Codex cwd');
  const offJson = neutralFrom('copilot', 'd', { type: 'local', command: 'x', disabled: true });
  assert.ok(offJson.ok && offJson.input.off, 'JSON disabled: true is read as off');
  assert.ok(!neutralFrom('codex', 'e', { command: 'x', enabled: 'no' }).ok, 'an enabled that is not a boolean is not guessed');
});

ok('differences name tools, hidden tools and on/off; the diff lists them', () => {
  const a = { name: 'n', transport: 'stdio' as const, command: 'c' };
  assert.deepStrictEqual(differences(a, { ...a, tools: ['*'] }), [], '"*" is the same as no list');
  assert.deepStrictEqual(differences(a, { ...a, tools: ['x'] }), ['tools']);
  assert.deepStrictEqual(differences(a, { ...a, disabledTools: ['x'] }), ['hidden tools']);
  assert.deepStrictEqual(differences(a, { ...a, off: true }), ['on/off']);
  const home = tmp();
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), '[mcp_servers.s]\ncommand = "s"\nenabled = false\n');
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { s: { type: 'stdio', command: 's', args: [] } } }));
  const lists = new GlobalLists(() => globalFiles({}, home));
  assert.deepStrictEqual(lists.diff().items.find((i) => i.name === 's')?.differs, ['on/off']);
});

ok('copies drop nothing silently (second review on #492): unknown fields and non-string values are named and refused', () => {
  const claude = neutralFrom('claude', 'c', { type: 'http', url: 'https://x/mcp', oauth: { clientId: 'id' }, headersHelper: 'get-h.sh' });
  assert.ok(!claude.ok && /oauth, headersHelper/.test(claude.error) && /Nothing was written/.test(claude.error), JSON.stringify(claude));
  const cop = neutralFrom('copilot', 'p', { type: 'local', command: 'x', tools: ['*'], timeout: 30000 });
  assert.ok(!cop.ok && /\(timeout\)/.test(cop.error));
  assert.deepStrictEqual(uncopyable('claude', { type: 'stdio', command: 'x', env: { A: 'a', N: 5 }, args: ['a', 2] }), ['args', 'env.N']);
  assert.deepStrictEqual(uncopyable('copilot', { type: 'local', command: 'x', args: [], env: {}, tools: ['*'] }), [], 'a plain entry is copyable');
  const toml = [
    '[mcp_servers.num]', 'command = "n"', '', '[mcp_servers.num.env]', 'PORT = 8080', 'OK = "fine"', '',
    '[mcp_servers.multi]', 'command = "m"', '', '[mcp_servers.multi.env]', 'KEY = """', 'line one', '"""', '',
    '[mcp_servers.slow]', 'command = "s"', 'startup_timeout_sec = 20', '',
    '[mcp_servers.inl]', 'command = "i"', 'env = { A = "a", B = 2 }', '',
    '[mcp_servers.margs]', 'command = "a"', 'args = [', '  "x",', ']', '',
    '[mcp_servers.sub]', 'command = "u"', '', '[mcp_servers.sub.tools]', 'x = "y"', '',
    '[mcp_servers.good]', 'command = "g"', 'args = ["--a", \'lit\']', 'env = { "A" = "a" }', '',
  ].join('\n');
  const g = readGlobal('codex', toml);
  assert.ok(g.ok, JSON.stringify(g));
  const why = (n: string): string => {
    const r = neutralFrom('codex', n, g.values.get(n) ?? {});
    return r.ok ? 'OK' : r.error;
  };
  assert.ok(/env\.PORT/.test(why('num')) && !/env\.OK/.test(why('num')), why('num'));
  assert.ok(/env\.KEY/.test(why('multi')), 'a multi-line string is not copied empty: ' + why('multi'));
  assert.ok(/startup_timeout_sec/.test(why('slow')));
  assert.ok(/env\.B/.test(why('inl')));
  assert.ok(/\(args\)/.test(why('margs')), 'a multi-line args array is not dropped: ' + why('margs'));
  assert.ok(/\[tools\]/.test(why('sub')));
  assert.strictEqual(why('good'), 'OK');
  // the diff names the entry that cannot be copied, and a replace says what it drops
  const home = tmp();
  fs.writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { web: { type: 'http', url: 'https://w/mcp', oauth: { clientId: 'id' } } } }, null, 2));
  fs.mkdirSync(path.join(home, '.copilot'));
  fs.writeFileSync(path.join(home, '.copilot', 'mcp-config.json'), JSON.stringify({ mcpServers: { web: { type: 'http', url: 'https://w/mcp', tools: ['*'] } } }, null, 2));
  fs.mkdirSync(path.join(home, '.codex'));
  fs.writeFileSync(path.join(home, '.codex', 'config.toml'), '[mcp_servers.web]\nurl = "https://w/mcp"\n');
  const lists = new GlobalLists(() => globalFiles({}, home));
  const d = lists.diff().items.find((i) => i.name === 'web');
  assert.ok(d && !d.missing.length && !d.differs.length, 'in all three, the copyable two the same: ' + JSON.stringify(d));
  assert.ok(/Claude Code: .*oauth/.test(d.error ?? '') && JSON.stringify(d.from) === '["copilot","codex"]', JSON.stringify(d));
  const pv = lists.copyPreview('web', 'copilot', ['claude']);
  assert.ok(pv.ok && pv.items[0].conflict && /drops what Agent Durbar does not write: oauth/.test(pv.items[0].note ?? ''), JSON.stringify(pv.items));
});
ok('a plain secret copied from an owner-only file never lands in a more open one (review 1 on #492)', () => {
  if (process.platform === 'win32') return;
  const home = tmp();
  const cj = path.join(home, '.claude.json');
  fs.writeFileSync(cj, JSON.stringify({ mcpServers: { tok: { type: 'stdio', command: 'tok-mcp', env: { TOKEN: SECRET } } } }, null, 2));
  fs.chmodSync(cj, 0o600);
  fs.mkdirSync(path.join(home, '.codex'));
  const ct = path.join(home, '.codex', 'config.toml');
  fs.writeFileSync(ct, 'model = "o3"\n');
  fs.chmodSync(ct, 0o644);
  const lists = new GlobalLists(() => globalFiles({}, home));
  const pv = lists.copyPreview('tok', 'claude', ['codex']);
  assert.ok(pv.ok && !JSON.stringify(pv).includes(SECRET));
  const res = lists.apply(pv.token, []);
  assert.ok(res.ok, JSON.stringify(res));
  assert.ok(fs.readFileSync(ct, 'utf8').includes(SECRET), 'the value is copied as it is');
  assert.strictEqual(fs.statSync(ct).mode & 0o777, 0o600, 'the 0644 target is left 0600');
});

// ---------------------------------------------------------------- spec 058 FR-186 (T158): Claude's oauth, allow-listed
ok('FR-186: a Claude entry\'s oauth is copied through the allow-list, all or nothing, never a secret', () => {
  const home = tmp();
  const OK = { clientId: 'durbar-client', callbackPort: 8080, authServerMetadataUrl: 'https://login.example.com/.well-known/oauth-authorization-server', scopes: 'read write' };
  const big = 's'.repeat(100 * 1024);
  // raw JSON text, so own `__proto__` / `constructor` keys really are in the parsed object
  const entry = (oauth: string): string => `{"type":"http","url":"https://mcp.example.com/mcp","oauth":${oauth}}`;
  const cases: Record<string, string> = {
    valid: entry(JSON.stringify(OK)),
    extras: entry(`{"clientId":"durbar-client","callbackPort":8080,"clientSecret":"sk-PLANTED-SECRET","client_secret":"sk-PLANTED-2","xaa":true,"surprise":1,"__proto__":{"polluted":true},"constructor":{"x":1},"prototype":2}`),
    nestedId: entry(`{"clientId":{"a":"b"},"scopes":"read"}`),
    bigScopes: entry(JSON.stringify({ clientId: 'a', scopes: big })),
    port0: entry(`{"clientId":"a","callbackPort":0}`),
    port70000: entry(`{"clientId":"a","callbackPort":70000}`),
    port15: entry(`{"clientId":"a","callbackPort":1.5}`),
    portStr: entry(`{"clientId":"a","callbackPort":"8080"}`),
    metaHttp: entry(`{"clientId":"a","authServerMetadataUrl":"http://login.example.com/x"}`),
    metaJs: entry(`{"clientId":"a","authServerMetadataUrl":"javascript:alert(1)"}`),
    // review on #635: Claude Code wants a literal `https://` prefix; the URL parser alone accepts all of these
    metaNoSlashes: entry(`{"clientId":"a","authServerMetadataUrl":"https:evil.example/x"}`),
    metaOneSlash: entry(`{"clientId":"a","authServerMetadataUrl":"https:/evil.example/x"}`),
    metaUpper: entry(`{"clientId":"a","authServerMetadataUrl":"HTTPS://login.example.com/x"}`),
    metaMixed: entry(`{"clientId":"a","authServerMetadataUrl":"Https://login.example.com/x"}`),
    metaSpace: entry(`{"clientId":"a","authServerMetadataUrl":" https://login.example.com/x"}`),
    metaTrail: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.example.com/x "}`),
    metaNewline: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.exa\\nmple.com/x"}`),
    metaTab: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.example.com/\\tx"}`),
    metaNul: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.example.com/\\u0000x"}`),
    metaDel: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.example.com/\\u007fx"}`),
    metaUser: entry(`{"clientId":"a","authServerMetadataUrl":"https://user@login.example.com/x"}`),
    metaUserPw: entry(`{"clientId":"a","authServerMetadataUrl":"https://user:pw@login.example.com/x"}`),
    metaEmptyUser: entry(`{"clientId":"a","authServerMetadataUrl":"https://@login.example.com/x"}`),
    metaNoHost: entry(`{"clientId":"a","authServerMetadataUrl":"https://"}`),
    metaBadHost: entry(`{"clientId":"a","authServerMetadataUrl":"https://exa mple.com/"}`),
    metaUnparsable: entry(`{"clientId":"a","authServerMetadataUrl":"https://[::1/x"}`),
    metaOkQuery: entry(`{"clientId":"a","authServerMetadataUrl":"https://login.example.com/.well-known/x?tenant=a@b"}`),
    emptyId: entry(`{"clientId":""}`),
    arrayScopes: entry(`{"scopes":["read","write"]}`),
    notObject: entry(`"clientId=a"`),
    arrayOauth: entry(`[{"clientId":"a"}]`),
    nullOauth: entry(`null`),
    stdio: `{"type":"stdio","command":"node","args":["s.js"],"oauth":${JSON.stringify(OK)}}`,
    sse: `{"type":"sse","url":"https://mcp.example.com/sse","oauth":{"clientId":"a"}}`,
  };
  fs.writeFileSync(path.join(home, '.claude.json'), `{"mcpServers":{${Object.entries(cases).map(([k, v]) => `"${k}":${v}`).join(',')}}}`);
  const lists = new GlobalLists(() => globalFiles({}, home));
  const s = lists.sessionServers('claude', new Set());
  assert.deepStrictEqual(s.valid.oauth, OK, 'a valid object is copied exactly');
  assert.deepStrictEqual(s.extras.oauth, { clientId: 'durbar-client', callbackPort: 8080 }, 'extra keys are dropped on their own; the valid fields still copy');
  assert.ok(!Object.prototype.hasOwnProperty.call(s.extras.oauth, '__proto__') && ({} as Record<string, unknown>).polluted === undefined, 'no prototype key read or written');
  assert.deepStrictEqual(s.metaOkQuery.oauth, { clientId: 'a', authServerMetadataUrl: 'https://login.example.com/.well-known/x?tenant=a@b' }, 'an @ in the query is not userinfo');
  for (const k of ['nestedId', 'bigScopes', 'port0', 'port70000', 'port15', 'portStr', 'metaHttp', 'metaJs', 'metaNoSlashes', 'metaOneSlash', 'metaUpper', 'metaMixed', 'metaSpace', 'metaTrail', 'metaNewline', 'metaTab', 'metaNul', 'metaDel', 'metaUser', 'metaUserPw', 'metaEmptyUser', 'metaNoHost', 'metaBadHost', 'metaUnparsable', 'emptyId', 'arrayScopes', 'notObject', 'arrayOauth', 'nullOauth']) {
    assert.ok(s[k], `${k}: the server still starts`);
    assert.strictEqual(s[k].oauth, undefined, `${k}: a bad value means no oauth at all`);
  }
  assert.strictEqual(s.stdio.oauth, undefined, 'a stdio entry never gets one');
  assert.deepStrictEqual(s.sse.oauth, { clientId: 'a' });
  assert.ok(!JSON.stringify(s).includes('PLANTED'), 'no client secret anywhere in the session options');
  // the --mcp-config JSON a Claude session gets
  const cfg = mcpConfigOf(s)!;
  assert.ok(!cfg.includes('PLANTED') && !cfg.includes('clientSecret') && !cfg.includes('xaa'), 'the --mcp-config never holds a client secret');
  assert.deepStrictEqual(JSON.parse(cfg).mcpServers.valid.oauth, OK);
  // other apps never carry it (Copilot and Codex sessions are not affected)
  const cf = globalFiles({}, home).copilot.file;
  fs.mkdirSync(path.dirname(cf), { recursive: true });
  fs.writeFileSync(cf, `{"mcpServers":{"valid":${cases.valid}}}`);
  const cop = lists.sessionServers('copilot', new Set());
  assert.ok(cop.valid && cop.valid.oauth === undefined, 'only a Claude entry carries it');
});

// spec 012 FR-181 (issue #1541): an escaped token (`ghp\_<body>`) in another app's command or args is hidden in the window's view (`shown`, through `readGlobal`) and in the copy preview
ok('an escaped token in a command or args: hidden in the view and the preview', () => {
  const esc = 'ghp' + '\\_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
  const r = readGlobal('claude', JSON.stringify({ mcpServers: { e: { command: 'srv ' + esc, args: ['--x', esc] } } }));
  assert.ok(r.ok);
  if (!r.ok) return;
  assert.strictEqual(r.servers[0].command, 'srv [redacted]', '#1541 mcpglobal shown: the command hides an escaped token');
  assert.deepStrictEqual(r.servers[0].args, ['--x', '[redacted]'], '#1541 mcpglobal shown: the args hide an escaped token');
  for (const app of ['copilot', 'claude', 'codex'] as const) {
    const p = previewText(app, { name: 'e', transport: 'stdio', command: 'srv ' + esc, args: ['--x', esc], env: [], headers: [] }, 'plain');
    assert.ok(!p.includes('A1b2C3d4') && p.includes('[redacted]'), `#1541 mcpglobal previewText (${app}): an escaped token is hidden: ${p}`);
  }
});

console.log(`test-mcp-global: ${n} checks passed`);
