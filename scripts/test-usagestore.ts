/** All-time usage store on disk (spec 020 FR-004, FR-007): `npm run test:usagestore`. No Electron, no credits. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { UsageStore } from '../src/main/usagestore';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-usage-'));
const file = path.join(dir, 'sub', 'durbar-tool-usage.json');
const start = (tool: string, extra: Record<string, unknown> = {}) => ({ type: 'toolCall', phase: 'start', tool, callId: 'c', args: { secret: 'ARG-SECRET' }, output: 'OUT-SECRET', ...extra });

// fake timers: nothing is written until the debounce fires
const t: { fn?: () => void } = {};
let cleared = 0;
const opts = { setTimer: (fn: () => void) => { t.fn = fn; return 1; }, clearTimer: () => { cleared++; t.fn = undefined; }, now: () => new Date('2026-10-16T08:00:00Z') };

const a = new UsageStore(file, opts);
a.load(); // missing file: empty
assert.strictEqual(a.view().since, '2026-10-16T08:00:00.000Z');
a.record('Ada · app', { type: 'status' });
assert.ok(!(t as { fn?: unknown }).fn, 'a non-counting event schedules nothing');
a.record('Ada · app', start('bash'));
a.record('Ada · app', start('bash'));
a.record('Mira · app', start('gh-issues', { mcpServer: 'github', mcpTool: 'issues' }));
assert.ok((t as { fn?: unknown }).fn, 'a write is scheduled');
assert.ok(!fs.existsSync(file), 'debounced: nothing on disk yet');
(t as { fn?: () => void }).fn?.();
assert.ok(fs.existsSync(file), 'timer fired: written');
assert.ok(!fs.existsSync(file + '.tmp'), 'atomic write leaves no tmp file');
const text = fs.readFileSync(file, 'utf8');
for (const bad of ['ARG-SECRET', 'OUT-SECRET', 'callId']) assert.ok(!text.includes(bad), 'no arguments/output on disk: ' + bad);
if (process.platform !== 'win32') assert.strictEqual(fs.statSync(file).mode & 0o077, 0, 'file is private (0600)');

// survives a restart
a.record('Ada · app', start('bash'));
a.flush();
assert.ok(cleared >= 1, 'flush cancels the pending timer');
const b = new UsageStore(file, opts);
b.load();
assert.strictEqual(b.view().tools['builtin:bash'].calls, 3);
assert.strictEqual(b.view().servers.github.calls, 1);
assert.strictEqual(b.view().agents['Mira · app'].tools['mcp:github/issues'].calls, 1);
assert.strictEqual(b.view().since, '2026-10-16T08:00:00.000Z', 'since is kept');
b.record('Ada · app', start('bash'));
b.flush();
const c = new UsageStore(file); c.load();
assert.strictEqual(c.view().tools['builtin:bash'].calls, 4, 'counts keep adding up across restarts');

// view is a copy
const v = c.view(); v.tools['builtin:bash'].calls = 999;
assert.strictEqual(c.view().tools['builtin:bash'].calls, 4);

// reset
c.reset();
assert.deepStrictEqual(Object.keys(c.view().tools), []);
const d = new UsageStore(file); d.load();
assert.deepStrictEqual(Object.keys(d.view().tools), [], 'reset is on disk too');

// corrupt, oversized and wrong-shaped files = empty, never a crash
for (const content of ['not json', '[]', 'null', '{"tools":"x","agents":5}', '\u0000\u0000']) {
  fs.writeFileSync(file, content);
  const e = new UsageStore(file); e.load();
  assert.deepStrictEqual(Object.keys(e.view().tools), [], content);
  e.record('x', start('bash')); // still usable
  assert.strictEqual(e.view().tools['builtin:bash'].calls, 1);
}
fs.writeFileSync(file, ' '.repeat(2 * 1024 * 1024 + 1));
const big = new UsageStore(file); big.load();
assert.deepStrictEqual(Object.keys(big.view().agents), []);

// an unwritable location does not throw and keeps counting
const blocked = new UsageStore(path.join(dir, 'a-file', 'x.json'), opts);
fs.writeFileSync(path.join(dir, 'a-file'), 'x');
blocked.record('x', start('bash'));
blocked.flush();
assert.ok(blocked.lastError, 'write error is reported, not thrown');
assert.strictEqual(blocked.view().tools['builtin:bash'].calls, 1);

// spec 020 FR-033 (issue #1291) as changed by spec 120: the file never holds a name outside the activity log's shape; an old file that does is
// re-bucketed on load, on disk at once. A token-shaped name inside the shape is kept as sent (spec 120 T560 slice 3; `test:usage-names-as-sent`)
{
  const TK = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4', AW = 'AKIA' + 'Z7Q2W9X4C6V8B1N3';
  const PARTS = /ghp_|A1b2C3d4|E5f6G7h8|K1l2M3n4|AKIAZ7|Z7Q2W9|X4C6V8/;
  const BAD = 'git ' + TK; // a space: outside the shape
  const f = path.join(dir, 'masked', 'usage.json');
  const live = new UsageStore(f, opts);
  live.load();
  live.record('Ada · app', start(BAD));
  live.record('Ada · app', start(TK.slice(0, 12) + '\u001b[0m' + TK.slice(12)));
  live.record('Ada · app', start('t', { mcpServer: 'srv', mcpTool: AW + '\t' }));
  live.flush();
  assert.ok(!PARTS.test(fs.readFileSync(f, 'utf8')), 'a recorded name outside the shape never reaches the disk');
  assert.strictEqual(live.view().tools['builtin:other'].calls, 2, 'counted under the placeholder');
  // a token-shaped name of name characters reaches the disk as sent (spec 120 T560 slice 3)
  {
    const g = path.join(dir, 'kept', 'usage.json');
    const k = new UsageStore(g, opts);
    k.load();
    k.record('Ada · app', start(TK));
    k.record('Ada · app', start('t', { mcpServer: AW, mcpTool: TK }));
    k.flush();
    const disk = JSON.parse(fs.readFileSync(g, 'utf8'));
    assert.deepStrictEqual(Object.keys(disk.tools).sort(), ['builtin:' + TK, `mcp:${AW}/${TK}`].sort(), 'kept as sent: on disk');
    const t0 = fs.readFileSync(g, 'utf8'), m0 = fs.statSync(g).mtimeMs;
    new UsageStore(g, opts).load();
    assert.strictEqual(fs.readFileSync(g, 'utf8'), t0, 'kept as sent: load does not rewrite the file');
    assert.strictEqual(fs.statSync(g).mtimeMs, m0, 'kept as sent: and does not touch it');
  }
  // a file from before the shape rule
  const oldDoc = { version: 1, since: '2026-10-01T00:00:00.000Z', tools: { ['builtin:' + BAD]: { source: 'builtin', server: '', name: BAD, calls: 7, failed: 0 } }, servers: {}, agents: { 'Ada · app': { calls: 7, failed: 0, tools: { ['builtin:' + BAD]: { calls: 7, failed: 0 } } } } };
  fs.writeFileSync(f, JSON.stringify(oldDoc));
  assert.ok(PARTS.test(fs.readFileSync(f, 'utf8')), 'the old file holds the name (the premise)');
  const mig = new UsageStore(f, opts);
  mig.load();
  assert.ok(!PARTS.test(fs.readFileSync(f, 'utf8')), 'load rewrote the file without the name');
  assert.ok(!fs.existsSync(f + '.tmp'), 'no tmp file left');
  assert.strictEqual(mig.view().tools['builtin:other'].calls, 7, 'the count survives');
  assert.strictEqual(mig.view().agents['Ada · app'].tools['builtin:other'].calls, 7, 'and the agent count');
  assert.ok(!PARTS.test(JSON.stringify(mig.view())), 'and the view');
  // a clean file is not rewritten by load
  const before = fs.statSync(f).mtimeMs, text0 = fs.readFileSync(f, 'utf8');
  new UsageStore(f, opts).load();
  assert.strictEqual(fs.readFileSync(f, 'utf8'), text0, 'a clean file is left as it is');
  assert.strictEqual(fs.statSync(f).mtimeMs, before, 'and not touched');
}

// review of #1294: a leftover .tmp can hold an old name; it is removed on load and after a failed rename
{
  const TK = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4' + ' run'; // a space: outside the shape (spec 120 T560 slice 3)
  const PARTS = /ghp_|A1b2C3d4|E5f6G7h8|K1l2M3n4/;
  const f = path.join(dir, 'tmp-case', 'usage.json');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  const dirty = JSON.stringify({ version: 1, tools: { ['builtin:' + TK]: { source: 'builtin', server: '', name: TK, calls: 1, failed: 0 } } });
  fs.writeFileSync(f, JSON.stringify({ version: 1, since: '2026-10-01T00:00:00.000Z', tools: { 'builtin:bash': { source: 'builtin', server: '', name: 'bash', calls: 2, failed: 0 } } }));
  fs.writeFileSync(f + '.tmp', dirty);
  const ld = new UsageStore(f, opts);
  ld.load();
  assert.ok(!fs.existsSync(f + '.tmp'), 'tmp-load: a stale .tmp is removed on load although the main file is clean');
  assert.strictEqual(ld.view().tools['builtin:bash'].calls, 2, 'tmp-load: the clean file still loads');
  // an oversized main file: the tmp goes too
  fs.writeFileSync(f, ' '.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(f + '.tmp', dirty);
  new UsageStore(f, opts).load();
  assert.ok(!fs.existsSync(f + '.tmp'), 'tmp-load: removed even when the main file is refused');
  // a rename that fails (a directory sits where the file should go; fails on Linux, macOS and Windows alike)
  const g = path.join(dir, 'tmp-case', 'dir-target.json');
  fs.mkdirSync(g);
  const bad = new UsageStore(g, opts);
  bad.record('Ada · app', start(TK));
  bad.flush();
  assert.ok(bad.lastError, 'tmp-rename: the failed rename is reported');
  assert.ok(!fs.existsSync(g + '.tmp'), 'tmp-rename: no .tmp is left after a failed rename');
  assert.ok(!PARTS.test(JSON.stringify(bad.view())), 'tmp-rename: the in-memory document holds no part of the name');
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('usagestore: all checks passed');
