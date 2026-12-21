/**
 * Spec 120 T560 slice 3 (FR-441, FR-443 as the owners applied it to the usage file): the tool usage file keeps a tool, MCP server or MCP tool
 * name as sent when it has the activity log's shape, also when it looks like a token; the usage mask (`looksSecret`, its verdict cache and the
 * `maskNoteText` call in `hideable`, `src/shared/toolusage.ts`) is gone. The shape rule and the one word `other` stay.
 * `npm run test:usage-names-as-sent`. No credits, no Electron, no network.
 *
 * Each assert has a name; each MUTANT below is a text replacement on the COMPILED `shared/toolusage.js` (written beside it as a temporary file;
 * the store's checks read it through a copy of `main/usagestore.js` that requires the mutant) and must fail at its own named assert, the first
 * one that fails; an exception, a missing anchor or a mutant that does not apply fails this test. Token-like data is built at run time.
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as realUsage from '../src/shared/toolusage';
import * as realStoreMod from '../src/main/usagestore';

type Usage = typeof realUsage;
type StoreMod = typeof realStoreMod;
interface Api { usage: Usage; store: StoreMod }

const TK = 'ghp' + '_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4P5q6R7s8T9u0';
const AW = 'AKIA' + 'Z7Q2W9X4C6V8B1N3';
const SK = 'sk-' + 'proj-' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4';
const start = (tool: unknown, extra: Record<string, unknown> = {}): Record<string, unknown> => ({ type: 'toolCall', phase: 'start', tool, callId: 'c', ...extra });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-usage-as-sent-'));
let seq = 0;
const fresh = (): string => path.join(tmp, `u${seq++}`, 'usage.json');
const opts: realStoreMod.UsageStoreOptions = { delayMs: 0, setTimer: () => 0, clearTimer: () => undefined };
// eslint-disable-next-line @typescript-eslint/no-var-requires
const REDACT = require(path.join(__dirname, '..', 'src', 'shared', 'redact')) as { maskNoteText: (t: string) => unknown };

/** the asserts, in order; each returns normally or throws an AssertionError whose message starts with its name */
const checks: [string, (a: Api) => void][] = [
  // a built-in tool named like a token, counted: kept as sent (the mask put it under `other`)
  ['tokenToolKept', (a) => assert.strictEqual(a.usage.toolKey(start(TK)).key, 'builtin:' + TK, 'tokenToolKept')],
  // an MCP server named like a key: kept as sent
  ['tokenServerKept', (a) => assert.strictEqual(a.usage.toolKey({ tool: 'x', mcpServer: SK, mcpTool: 'list' }).key, `mcp:${SK}/list`, 'tokenServerKept')],
  // an MCP tool named like a key id: kept as sent
  ['tokenMcpToolKept', (a) => assert.strictEqual(a.usage.toolKey({ tool: 'srv-x', mcpServer: 'srv', mcpTool: AW }).key, `mcp:srv/${AW}`, 'tokenMcpToolKept')],
  // a stored file with such names: kept on load, counts as stored
  ['tokenLoadKept', (a) => {
    const d = a.usage.sanitizeDoc({ tools: { t: { name: TK, calls: 3 }, m: { source: 'mcp', server: SK, name: AW, calls: 2 } }, servers: { [SK]: { calls: 2 } } }, new Date(), { masked: 0 });
    assert.deepStrictEqual([Object.keys(d.tools).sort(), Object.keys(d.servers)], [['builtin:' + TK, `mcp:${SK}/${AW}`].sort(), [SK]], 'tokenLoadKept');
  }],
  // and such a file is not reported for a rewrite (`report.masked` counts only what the shape replaced)
  ['loadNotReported', (a) => {
    const rep = { masked: 0 };
    a.usage.sanitizeDoc({ tools: { ['builtin:' + TK]: { name: TK, calls: 1 } }, servers: { [SK]: { calls: 1 } } }, new Date(), rep);
    assert.strictEqual(rep.masked, 0, 'loadNotReported');
  }],
  // the store: a recorded token-shaped name reaches the file as sent
  ['storeWritesAsSent', (a) => {
    const f = fresh();
    const s = new a.store.UsageStore(f, opts);
    s.load();
    s.record('Ada · app', start(TK));
    s.flush();
    assert.ok(fs.readFileSync(f, 'utf8').includes(`"builtin:${TK}"`), 'storeWritesAsSent');
  }],
  // the store: a file holding such a name is loaded as it is and not rewritten at start-up
  ['storeLoadKeepsFile', (a) => {
    const f = fresh();
    fs.mkdirSync(path.dirname(f), { recursive: true });
    const text = JSON.stringify({ version: 1, since: '2026-12-01T00:00:00.000Z', tools: { ['builtin:' + TK]: { source: 'builtin', server: '', name: TK, calls: 4, failed: 0 } }, servers: {}, agents: {} }, null, 3) + '\n '; // a layout the store never writes, so any rewrite shows
    fs.writeFileSync(f, text);
    const s = new a.store.UsageStore(f, opts);
    s.load();
    assert.ok(fs.readFileSync(f, 'utf8') === text && s.view().tools['builtin:' + TK]?.calls === 4, 'storeLoadKeepsFile');
  }],
  // the shape rule stays: a token with a space, an escape, a bidi or zero-width character, or over 64 characters is `other`, live and on load
  ['shapeStillOther', (a) => {
    const bad = ['git ' + TK, TK.slice(0, 12) + '\u001b[0m' + TK.slice(12), TK.slice(0, 12) + '‮' + TK.slice(12), TK.slice(0, 12) + '​' + TK.slice(12), 'x'.repeat(65)];
    const live = bad.map((b) => a.usage.toolKey(start(b)).key);
    const load = bad.map((b) => Object.keys(a.usage.sanitizeDoc({ tools: { t: { name: b, calls: 1 } } }).tools).join());
    assert.deepStrictEqual([live, load], [bad.map(() => 'builtin:other'), bad.map(() => 'builtin:other')], 'shapeStillOther');
  }],
  // the keys that are not usable stay `other`
  ['protoStillOther', (a) => {
    const got = ['__proto__', 'constructor', 'prototype'].map((b) => [a.usage.toolKey(start(b)).key, a.usage.toolKey({ tool: 'x', mcpServer: b, mcpTool: 't' }).key]);
    assert.deepStrictEqual(got, [0, 1, 2].map(() => ['builtin:other', 'mcp:other/t']), 'protoStillOther');
  }],
  // no mask is called: a `maskNoteText` that throws changes nothing (the old mask hid every name then)
  ['noMaskCalled', (a) => {
    const orig = REDACT.maskNoteText;
    REDACT.maskNoteText = () => { throw new Error('boom'); };
    try {
      assert.strictEqual(a.usage.toolKey({ tool: 'x', mcpServer: 'srv', mcpTool: 'list_issues' }).key, 'mcp:srv/list_issues', 'noMaskCalled');
    } finally { REDACT.maskNoteText = orig; }
  }],
];

function firstFailure(api: Api): string | undefined {
  for (const [name, fn] of checks) {
    try { fn(api); } catch (e) {
      if (!(e instanceof assert.AssertionError)) throw new Error(`check ${name} threw ${e instanceof Error ? e.name : typeof e}, not an assertion`);
      const said = String(e.message).split(/[\s:]/)[0];
      if (said !== name) throw new Error(`check ${name} failed with another message: ${said}`);
      return name;
    }
  }
  return undefined;
}

// the real modules: every assert passes (run once more without the catch for the message)
const real: Api = { usage: realUsage, store: realStoreMod };
for (const [, fn] of checks) fn(real);

// ---- mutants (compiled copies beside the real files) ----
const root = path.join(__dirname, '..', 'src');
const USAGE = path.join(root, 'shared', 'toolusage.js');
const STORE = path.join(root, 'main', 'usagestore.js');
const MASK = 'require("./redact").maskNoteText';
const KEEP = 'return v; // spec 120 T560 slice 3: the shape is the whole rule, no mask';
const SERVER = 'const serverName = (v, report) => hideable(v, exports.HIDDEN_SERVER, report);';
const MCPTOOL = 'const n = toolName(ev.mcpTool) || toolName(ev.tool) || exports.HIDDEN_TOOL;';
const SHAPE = 'if (!(0, toolname_1.isActivityName)(v) || FORBIDDEN.has(v)) {';
const mutants: { name: string; where?: 'store'; from: string; to: string; dies: string }[] = [
  // the old mask back, for every name
  { name: 'usageMaskBack', from: KEEP, to: `return ${MASK}(v).changed ? placeholder : v;`, dies: 'tokenToolKept' },
  // the mask back for server names only
  { name: 'usageMaskServer', from: SERVER, to: `const serverName = (v, report) => { const r = hideable(v, exports.HIDDEN_SERVER, report); return r && ${MASK}(r).changed ? exports.HIDDEN_SERVER : r; };`, dies: 'tokenServerKept' },
  // the mask back for MCP tool names only
  { name: 'usageMaskMcpTool', from: MCPTOOL, to: `const m = toolName(ev.mcpTool); const n = (m && ${MASK}(m).changed ? exports.HIDDEN_TOOL : m) || toolName(ev.tool) || exports.HIDDEN_TOOL;`, dies: 'tokenMcpToolKept' },
  // the mask back only on load (a report is given only by `sanitizeDoc`'s callers)
  { name: 'usageMaskOnLoad', from: KEEP, to: `return report && ${MASK}(v).changed ? placeholder : v;`, dies: 'tokenLoadKept' },
  // a kept name counted as a replacement (the file would be rewritten at every start)
  { name: 'usageKeptReported', from: KEEP, to: 'if (report) report.masked++; return v;', dies: 'loadNotReported' },
  // the mask back only for live counts of a built-in tool with no report and no server (the store's `record` path: `recordEvent` -> `toolKey`)
  { name: 'usageMaskOnRecord', from: 'function recordEvent(doc, agentLabel, ev) {', to: `function recordEvent(doc, agentLabel, ev) { if (ev && typeof ev.tool === 'string' && ${MASK}(ev.tool).changed && !ev.mcpServer) ev = { ...ev, tool: '' };`, dies: 'storeWritesAsSent' },
  // the store's load rewrites the file although nothing was replaced (a mutant of `usagestore.js`)
  { name: 'storeLoadAlwaysRewrites', where: 'store', from: 'if (report.masked > 0) {', to: 'if (report.masked >= 0) {', dies: 'storeLoadKeepsFile' },
  // the shape rule dropped (a length cut only)
  { name: 'usageShapeOff', from: SHAPE, to: 'if (v.length > 4096 || FORBIDDEN.has(v)) {', dies: 'shapeStillOther' },
  // the prototype keys let through
  { name: 'usageProtoKept', from: SHAPE, to: 'if (!(0, toolname_1.isActivityName)(v)) {', dies: 'protoStillOther' },
  // a mask that is called and fails closed (the old M14), without changing any verdict while it works
  { name: 'usageMaskFailClosed', from: KEEP, to: `try { ${MASK}(v); } catch { return placeholder; } return v;`, dies: 'noMaskCalled' },
];

let killed = 0;
for (const m of mutants) {
  const usageText = fs.readFileSync(USAGE, 'utf8');
  const storeText = fs.readFileSync(STORE, 'utf8');
  const src = m.where === 'store' ? storeText : usageText;
  assert.strictEqual(src.split(m.from).length, 2, `mutant ${m.name}: its anchor must be in ${m.where === 'store' ? 'usagestore.js' : 'toolusage.js'} exactly once`);
  const out = src.split(m.from).join(m.to);
  assert.notStrictEqual(out, src, `mutant ${m.name}: did not apply`);
  // the toolusage copy (the mutant, or the real text for a store mutant) and a store copy that requires it
  const file = USAGE.replace(/\.js$/, `.mutant-${process.pid}.js`);
  const via = (m.where === 'store' ? out : storeText).split('require("../shared/toolusage")').join(`require("../shared/toolusage.mutant-${process.pid}")`);
  assert.strictEqual(via.split(`toolusage.mutant-${process.pid}`).length, 2, `mutant ${m.name}: the store copy must require the copy exactly once`);
  const vfile = STORE.replace(/\.js$/, `.via-${process.pid}.js`);
  fs.writeFileSync(file, m.where === 'store' ? usageText : out);
  fs.writeFileSync(vfile, via);
  try {
    delete require.cache[file];
    delete require.cache[vfile];
    const api: Api = { usage: require(file), store: require(vfile) };
    // the mutant still works on a plain name: it is killed by its fixture, not by a crash
    assert.strictEqual(api.usage.toolKey(start('bash')).key, 'builtin:bash', `mutant ${m.name}: runs`);
    const died = firstFailure(api);
    assert.strictEqual(died, m.dies, `mutant ${m.name} must die at ${m.dies}, died at ${died ?? 'nothing (survived)'}`);
    killed++;
  } finally {
    fs.rmSync(file, { force: true });
    fs.rmSync(vfile, { force: true });
    delete require.cache[file];
    delete require.cache[vfile];
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
assert.strictEqual(killed, 10);
assert.strictEqual(killed, mutants.length);
assert.strictEqual(checks.length, 10);
console.log(`test-usage-names-as-sent: ${checks.length} checks passed, ${killed} mutants killed, each at its own assert`);
