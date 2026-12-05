/**
 * Spec 120 T551, T554 (FR-445, FR-450): the adapters' debug lines (they go to the `DURBAR_LOG` sink) carry no agent app text. A marker
 * with a random body, made at run time, rides on the agent app's stderr and error text; the debug lines are captured. `npm run
 * test:marker-adapters`. Fake transports only (a fake Claude CLI child, the fake Codex app server): no agent app, no network, no credits.
 *
 *  1. Claude's exit handler: the child writes the marker to stderr and exits 1; the debug line names the exit code and the stderr length;
 *  2. Codex's exit handler: the same on a Codex app-server child;
 *  3. an MCP elicitation Durbar declines or trims (the field names are the MCP server's text): the debug lines hold counts only;
 *  4. a scan of `src/adapters`: no debug line built from an error's message or stack, a stderr tail or a prompt (with its own mutants);
 *  5. one mutant per sink on a copy of its compiled file: each writes the marker back into its debug line and must fail at that sink's
 *     own assert text (a kill by a compile error, a missing file or another assert is not a kill).
 */
import * as assert from 'assert';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { claudeArgs } from '../src/adapters/claude';
import { createCliTransport } from '../src/adapters/claudeTransport';
import type { AgentEvent } from '../src/adapters/types';
import { FakeClaudeChild, fakeSpawn, SANDBOX_HOST_OK } from './fakes/claude-cli';
import { FakeCodexServer } from './fakes/codex-app-server';
import { tmpDir } from './test-tmp';

type ClaudeMod = typeof import('../src/adapters/claude');
type CodexMod = typeof import('../src/adapters/codex');
type ElicitMod = typeof import('../src/adapters/elicitation');

const MARKER = 'mk' + randomBytes(12).toString('hex');
const settle = (ms = 5): Promise<void> => new Promise((r) => setTimeout(r, ms));
async function until<T>(what: string, f: () => T | undefined, ms = 2000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = f();
    if (v !== undefined && (v as unknown) !== false) return v;
    if (Date.now() > end) throw new assert.AssertionError({ message: `timed out waiting for ${what}` });
    await settle(2);
  }
}

/** The fake CLI child of test-claude-adapter.ts: answers `initialize`, and runs `turn` on each user message. */
function scripted(turn: (c: FakeClaudeChild) => void) {
  return (c: FakeClaudeChild): void => {
    c.onWrite = (o) => {
      if (o.type === 'control_request' && (o.request as { subtype: string }).subtype === 'initialize') setTimeout(() => c.send({ type: 'control_response', response: { subtype: 'success', request_id: o.request_id, response: {} } }), 0);
      else if (o.type === 'user') setTimeout(() => turn(c), 0);
    };
  };
}

const SAYS_CLAUDE = 'claude exit handler: no planted marker in a debug line';
async function claudeSink(mod: ClaudeMod, ws: string): Promise<void> {
  const sp = fakeSpawn();
  sp.next = scripted((c) => { c.err(`fatal: the agent app says ${MARKER}\nat /home/u/${MARKER}\n`); c.exit(1, null); });
  const ad = new mod.ClaudeAdapter({ autopilot: { wired: false }, sandboxFacts: SANDBOX_HOST_OK, claudePath: async () => '/usr/local/bin/claude',
    makeTransport: (x) => createCliTransport({ file: x.file, args: claudeArgs(x.launch), cwd: x.cwd, env: x.env, handlers: x.handlers, spawn: sp.spawn, closeGraceMs: 10, killGraceMs: 10 }),
    sessionExists: () => false, claudeMd: () => undefined, env: () => ({ PATH: '/usr/bin' }) });
  const debug: string[] = [];
  ad.debug = (m) => debug.push(m);
  const events: AgentEvent[] = [];
  ad.onEvent((e) => events.push(e));
  try {
    const sid = await ad.start({ workspace: ws, quiet: true });
    await ad.send(sid, { text: 'go' });
    await until('the error status', () => events.find((e) => e.sessionId === sid && e.type === 'status' && e.status === 'error'));
    await settle();
    const hit = debug.find((l) => l.includes(MARKER));
    assert.ok(!hit, `${SAYS_CLAUDE} (got ${JSON.stringify(hit?.slice(0, 160))})`);
    assert.ok(debug.some((l) => /^claude exited \(code 1\b/.test(l) && /stderr \d+ chars/.test(l)), `claude exit handler: the debug line names the code and the stderr length (got ${JSON.stringify(debug)})`);
    assert.ok(!JSON.stringify(events).includes(MARKER), 'claude exit handler: stderr is never an event');
    await ad.stop(sid);
  } finally { await ad.dispose(); }
}

const SAYS_CODEX = 'codex exit handler: no planted marker in a debug line';
async function codexSink(mod: CodexMod, ws: string): Promise<void> {
  const server = new FakeCodexServer();
  const ad = new mod.CodexAdapter({ spawn: server.spawn, locate: async () => ({ path: path.join(ws, 'fake-codex-bin'), version: '0.163.0' }), platform: 'linux', env: {}, appVersion: '9.9.9', closeGraceMs: 20, killGraceMs: 20 });
  const debug: string[] = [];
  ad.debug = (m) => debug.push(m);
  const events: AgentEvent[] = [];
  ad.onEvent((e) => events.push(e));
  try {
    const sid = await ad.start({ workspace: ws, quiet: true });
    const child = server.childOfThread(sid)!;
    child.stderrText(`fatal: the agent app says ${MARKER}\n`);
    child.stderrText(`at /home/u/${MARKER}\n`);
    child.exit(139, null);
    await until('the error status', () => events.find((e) => e.sessionId === sid && e.type === 'status' && e.status === 'error'));
    await settle();
    const hit = debug.find((l) => l.includes(MARKER));
    assert.ok(!hit, `${SAYS_CODEX} (got ${JSON.stringify(hit?.slice(0, 160))})`);
    assert.ok(debug.some((l) => /^codex exited \(code 139\b/.test(l) && /stderr \d+ lines/.test(l)), `codex exit handler: the debug line names the code and the stderr line count (got ${JSON.stringify(debug)})`);
    assert.ok(!JSON.stringify(events).includes(MARKER), 'codex exit handler: stderr is never an event');
  } finally { await ad.dispose(); }
}

const SAYS_ELICIT = 'elicitation debug: no planted marker in a debug line';
async function elicitSink(mod: ElicitMod): Promise<void> {
  const debug: string[] = [];
  const pending = new Map();
  // a required field Durbar cannot show: declined; its name is the MCP server's text
  await mod.runElicitation(() => undefined, pending, 'e1', { message: MARKER, schema: { type: 'object', properties: { [MARKER]: { type: 'array' } }, required: [MARKER] } }, (m) => debug.push(m));
  // an optional field Durbar leaves out: the request is shown without it
  const shown = mod.runElicitation(() => undefined, pending, 'e2', { message: MARKER, schema: { type: 'object', properties: { name: { type: 'string' }, [MARKER]: { type: 'array' } } } }, (m) => debug.push(m));
  mod.cancelElicitations(pending);
  await shown;
  const hit = debug.find((l) => l.includes(MARKER));
  assert.ok(!hit, `${SAYS_ELICIT} (got ${JSON.stringify(hit)})`);
  assert.deepStrictEqual(debug, ['elicitation declined: a required field or an address Durbar cannot show', 'elicitation: 1 optional field not shown'], 'elicitation debug: counts only');
}

/** FR-445 by the source: a debug line is never built from an error's message or stack, a stderr tail or the prompt text. */
const DEBUG_TEXT = /\b(?:debug|onDropped)\b[^\n]*(\.message\b|\.stack\b|stderrTail(?!\.length)|tail\.join|prompt=|\.reason\}|dropped\.join)/;
const SAYS_SCAN = 'adapter debug scan: a debug line carries text';
function scan(files: Array<[string, string]>): void {
  for (const [name, text] of files) {
    text.split('\n').forEach((line, i) => {
      if (/^\s*(\*|\/\/|\/\*)/.test(line)) return;
      assert.ok(!DEBUG_TEXT.test(line), `${SAYS_SCAN}: ${name}:${i + 1}`);
    });
  }
}
function adapterSources(): Array<[string, string]> {
  const dir = path.join(__dirname, '..', '..', 'src', 'adapters');
  return fs.readdirSync(dir).filter((f) => f.endsWith('.ts')).map((f) => [f, fs.readFileSync(path.join(dir, f), 'utf8')] as [string, string]);
}

interface Mutant { name: string; file: string; edits: Array<[RegExp, string]>; run: (mod: unknown) => Promise<void>; says: string }
async function killed(m: Mutant): Promise<void> {
  const src = path.join(__dirname, '..', 'src', m.file);
  let text = fs.readFileSync(src, 'utf8');
  for (const [from, to] of m.edits) {
    const next = text.replace(from, to);
    if (next === text) throw new Error(`mutation did not apply: ${m.name} (${String(from)})`);
    text = next;
  }
  const mfile = src.replace(/\.js$/, '.mutant.js');
  fs.writeFileSync(mfile, text);
  try {
    delete require.cache[mfile];
    let msg = '';
    try { await m.run(require(mfile)); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its sink's own assert: ${m.name} (got: ${msg || 'no failure'})`);
  } finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
}

async function main(): Promise<void> {
  const ws = tmpDir('durbar-markeradapters-');
  try {
    await claudeSink(require('../src/adapters/claude') as ClaudeMod, ws);
    await codexSink(require('../src/adapters/codex') as CodexMod, ws);
    await elicitSink(require('../src/adapters/elicitation') as ElicitMod);
    scan(adapterSources());
    let n = 4;
    const mutants: Mutant[] = [
      { name: 'claude logs its stderr tail again', file: 'adapters/claude.js', edits: [[/this\.debug\?\.\(`claude exited \(code \$\{String\(info\.code\)\}[^`]*`\)/, 'this.debug?.(`claude stderr (exit ${String(info.code)}): ${info.stderrTail}`)']], run: (x) => claudeSink(x as ClaudeMod, ws), says: SAYS_CLAUDE },
      { name: 'codex logs its stderr tail again', file: 'adapters/codex.js', edits: [[/this\.debug\?\.\(`codex exited \(code [^`]*`\)/, "this.debug?.(`codex stderr (last lines): ${tail.slice(-5).join(' | ')}`)"]], run: (x) => codexSink(x as CodexMod, ws), says: SAYS_CODEX },
      { name: 'an elicitation logs the field names again', file: 'adapters/elicitation.js', edits: [[/debug\?\.\(`elicitation: \$\{parsed\.dropped\.length\}[^`]*`\)/, 'debug?.(`elicitation: optional fields not shown: ${parsed.dropped.join(",")}`)']], run: (x) => elicitSink(x as ElicitMod), says: SAYS_ELICIT },
    ];
    for (const m of mutants) { await killed(m); n++; }
    // the scan's own mutants: a planted line of each shape it must refuse
    const planted = ['this.debug?.(`x: ${e.message}`);', 'debug(`child error: ${err.stack}`);', 'this.debug?.(`claude stderr: ${info.stderrTail}`);', "this.debug?.(`tail ${tail.join(' | ')}`);", 'this.debug?.(`send prompt=${JSON.stringify(t)}`);'];
    for (const line of planted) {
      let msg = '';
      try { scan([['planted.ts', line]]); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(SAYS_SCAN), `scan mutant NOT killed: ${line}`);
      n++;
    }
    console.log(`marker-adapters: ${n} checks passed (${mutants.length} sink mutants and ${planted.length} scan mutants killed at their own assert)`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
