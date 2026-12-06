/**
 * Spec 120 T551, T554 (FR-445, FR-450): the adapters' debug lines (they go to the `DURBAR_LOG` sink) carry no agent app text. A marker
 * with a random body, made at run time, rides on the agent app's stderr, error text, the prompt and MCP names; the debug lines are
 * captured and must hold neither the marker nor any 8-character piece of it. `npm run test:marker-adapters`. Fakes only (a fake Claude
 * CLI child, the fake Codex app server, the fake Copilot SDK client): no agent app, no network, no credits.
 *
 *  1. Claude's exit handler: the child writes the marker to stderr and exits 1; the debug line is exactly the code, signal, stderr length;
 *  2. Codex's exit handler: the same on a Codex app-server child (the stderr line count);
 *  3. Copilot's send and MCP lines: a prompt, an attached file's name and an MCP server's name carrying the marker; lengths and counts;
 *  4. the Claude mapper's dropped lines (a message or block whose `type` is text and whose reading throws an error carrying the marker):
 *     a fixed word for the type and the error's class;
 *  5. an MCP elicitation Durbar declines or trims (the field names are the MCP server's text): a fixed reason code and counts;
 *  6. a scan of `src/adapters`, one debug (or mapper `onDropped`) call at a time across lines: no message, stack, `String(e)`, `${e}`,
 *     stderr tail, `.text`, `JSON.stringify` or prompt, and no alias of the sink; its mutants are the lines `main` had before stage 1;
 *  7. one mutant per sink on a copy of its compiled file: each writes the marker (or a piece) back into its debug line and must fail at
 *     that sink's own assert text (a kill by a compile error, a missing file or another assert is not a kill).
 *
 * Not reached here: Copilot's `runtime:` line (its path exists only in a packaged build), read in the source.
 */
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { claudeArgs } from '../src/adapters/claude';
import { createCliTransport } from '../src/adapters/claudeTransport';
import type { AgentEvent } from '../src/adapters/types';
import { FakeClaudeChild, fakeSpawn, SANDBOX_HOST_OK } from './fakes/claude-cli';
import { FakeCodexServer } from './fakes/codex-app-server';
import { FakeClient, LOOKALIKE_DIR } from './fakes/copilot-sdk';
import { loadCardCheck } from '../src/adapters/copilotAssisted';
import { CALL_TEXT, callEnd } from './marker-scan';
import { tmpDir } from './test-tmp';

type ClaudeMod = typeof import('../src/adapters/claude');
type CodexMod = typeof import('../src/adapters/codex');
type ElicitMod = typeof import('../src/adapters/elicitation');
type CopilotMod = typeof import('../src/adapters/copilot');
type MapMod = typeof import('../src/adapters/claudeMap');

/** Lower-case letters only, so an 8-letter piece cannot turn up by chance in a number or an id of a debug line. */
const MARKER = 'mk' + Array.from({ length: 24 }, () => String.fromCharCode(97 + randomInt(26))).join(''); // unbiased (CodeQL js/biased-cryptographic-random)
const PIECES = Array.from({ length: MARKER.length - 9 }, (_, i) => MARKER.slice(i + 2, i + 10));
/** The first debug line holding the marker or an 8-character piece of its body (a cut copy is a leak too). */
const leakIn = (lines: string[]): string | undefined => lines.find((l) => l.includes(MARKER) || PIECES.some((p) => l.includes(p)));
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

/** Spec 120 FR-449: a session's MCP servers with the env and header values the person entered (the marker). */
const HELD = (): never => ({ held: { type: 'stdio', command: 'node', args: [], env: { HELD_KEY: MARKER } }, web: { type: 'http', url: 'https://web.example.test/mcp', headers: { Authorization: `Bearer ${MARKER}` } } }) as never;

const SAYS_CLAUDE = 'claude exit handler: no planted marker in a debug line';
async function claudeSink(mod: ClaudeMod, ws: string): Promise<void> {
  const sp = fakeSpawn();
  sp.next = scripted((c) => { c.err(`${MARKER}: fatal, the agent app says ${MARKER}\nat /home/u/${MARKER}\n`); c.exit(1, null); });
  const ad = new mod.ClaudeAdapter({ autopilot: { wired: false }, sandboxFacts: SANDBOX_HOST_OK, claudePath: async () => '/usr/local/bin/claude',
    makeTransport: (x) => createCliTransport({ file: x.file, args: claudeArgs(x.launch), cwd: x.cwd, env: x.env, handlers: x.handlers, spawn: sp.spawn, closeGraceMs: 10, killGraceMs: 10 }),
    sessionExists: () => false, claudeMd: () => undefined, env: () => ({ PATH: '/usr/bin' }) });
  const debug: string[] = [];
  ad.debug = (m) => debug.push(m);
  const events: AgentEvent[] = [];
  ad.onEvent((e) => events.push(e));
  try {
    const sid = await ad.start({ workspace: ws, quiet: true, mcpServers: HELD() }); // spec 120 FR-449 (review of #2340, Q2): env and header values the person entered
    await ad.send(sid, { text: 'go' });
    await until('the error status', () => events.find((e) => e.sessionId === sid && e.type === 'status' && e.status === 'error'));
    await settle();
    const hit = leakIn(debug);
    assert.ok(!hit, `${SAYS_CLAUDE} (got ${JSON.stringify(hit?.slice(0, 160))})`);
    assert.ok(debug.some((l) => /^claude exited \(code 1, signal null, stderr \d+ chars\)$/.test(l)), `claude exit handler: the debug line is the code, signal and stderr length only (got ${JSON.stringify(debug)})`);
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
    const sid = await ad.start({ workspace: ws, quiet: true, mcpServers: HELD() }); // spec 120 FR-449 (review of #2340, Q2): env and header values the person entered
    const child = server.childOfThread(sid)!;
    child.stderrText(`${MARKER}: fatal, the agent app says ${MARKER}\n`);
    child.stderrText(`at /home/u/${MARKER}\n`);
    child.exit(139, null);
    await until('the error status', () => events.find((e) => e.sessionId === sid && e.type === 'status' && e.status === 'error'));
    await settle();
    const hit = leakIn(debug);
    assert.ok(!hit, `${SAYS_CODEX} (got ${JSON.stringify(hit?.slice(0, 160))})`);
    assert.ok(debug.includes('codex exited (code 139, signal null, stderr 2 lines)'), `codex exit handler: the debug line is the code, signal and stderr line count only (got ${JSON.stringify(debug)})`);
    assert.ok(!JSON.stringify(events).includes(MARKER), 'codex exit handler: stderr is never an event');
  } finally { await ad.dispose(); }
}

const SAYS_ELICIT = 'elicitation debug: no planted marker in a debug line';
async function elicitSink(mod: ElicitMod): Promise<void> {
  const debug: string[] = [];
  const pending = new Map();
  // a required field Durbar cannot show: declined; its name is the MCP server's text
  await mod.runElicitation(() => undefined, pending, 'e1', { message: MARKER, schema: { type: 'object', properties: { [MARKER]: { type: 'array' } }, required: [MARKER] } }, (m) => debug.push(m));
  // an address that is not https: declined
  await mod.runElicitation(() => undefined, pending, 'e3', { message: MARKER, mode: 'url', url: `http://example.invalid/${MARKER}` }, (m) => debug.push(m));
  // an optional field Durbar leaves out: the request is shown without it
  const shown = mod.runElicitation(() => undefined, pending, 'e2', { message: MARKER, schema: { type: 'object', properties: { name: { type: 'string' }, [MARKER]: { type: 'array' } } } }, (m) => debug.push(m));
  mod.cancelElicitations(pending);
  await shown;
  const hit = leakIn(debug);
  assert.ok(!hit, `${SAYS_ELICIT} (got ${JSON.stringify(hit)})`);
  assert.deepStrictEqual(debug, ['elicitation declined: unsupported-field', 'elicitation declined: bad-url', 'elicitation: 1 optional field not shown'], 'elicitation debug: a fixed reason code and counts only');
}

const SAYS_MAP = 'claude mapper: no planted marker in a dropped line';
async function claudeMapSink(mod: MapMod): Promise<void> {
  const dropped: string[] = [];
  const mapper = new mod.ClaudeMapper(() => undefined, { quiet: true, onDropped: (why) => dropped.push(why) });
  // a message whose type is the agent app's text and whose every other field throws an error carrying the marker
  mapper.map(new Proxy({}, { get: (_t, k) => { if (k === 'type') return MARKER; throw new Error(`cannot read ${String(k)} ${MARKER}`); } }) as never);
  // an assistant block of an unknown text type whose text throws
  const block = { type: MARKER, get text(): string { throw new TypeError(`bad block ${MARKER}`); } };
  mapper.map({ type: 'assistant', message: { id: 'm1', role: 'assistant', content: [block] } } as never);
  const hit = leakIn(dropped);
  assert.ok(!hit, `${SAYS_MAP} (got ${JSON.stringify(hit?.slice(0, 160))})`);
  assert.deepStrictEqual(dropped, ['message other: Error', 'assistant block other: TypeError'], 'claude mapper: a fixed word for the type and the error class only');
}

const SAYS_COPILOT = 'copilot debug: no planted marker in a debug line';
async function copilotSink(mod: CopilotMod, ws: string): Promise<void> {
  const client = new FakeClient();
  class Fake extends mod.CopilotAdapter {
    constructor() { super(); this.cardCheck = loadCardCheck(LOOKALIKE_DIR); this.assistedUnverifiedOk = true; }
    protected async getClient(): Promise<never> { return client as never; }
  }
  const ad = new Fake();
  const debug: string[] = [];
  ad.debug = (m) => debug.push(m);
  const file = path.join(ws, `notes-${MARKER}.txt`);
  fs.writeFileSync(file, 'x');
  try {
    const sid = await ad.start({ workspace: ws, quiet: true, mcpServers: { [MARKER]: { type: 'stdio', command: 'node', args: [], env: { HELD_KEY: MARKER } } as never, web: { type: 'http', url: 'https://web.example.test/mcp', headers: { Authorization: `Bearer ${MARKER}` } } as never }, disabledMcpServers: [`${MARKER}-off`] }); // spec 120 FR-449: env and header values the person entered
    await ad.send(sid, { text: `please read ${MARKER}`, attachments: [{ path: file, kind: 'file' }] });
    await settle(20);
    const hit = leakIn(debug);
    assert.ok(!hit, `${SAYS_COPILOT} (got ${JSON.stringify(hit?.slice(0, 160))})`);
    assert.ok(debug.includes('mcp: 2 servers, 1 off'), `copilot debug: the MCP line is counts only (got ${JSON.stringify(debug)})`);
    assert.ok(debug.some((l) => new RegExp(`^send ${sid.slice(0, 8)}: ${'please read '.length + MARKER.length} chars, attachments file$`).test(l)), `copilot debug: the send line is the prompt's length and the attachment's kind only (got ${JSON.stringify(debug)})`);
    await ad.stop(sid);
  } finally { await ad.dispose(); }
}

/**
 * FR-445 by the source: a debug (or mapper `onDropped`) call is never built from an error's message or stack, `String(e)` or `${e}`, a
 * stderr tail, a text field, `JSON.stringify` or the prompt, and the sink is never aliased (a `d?.(...)` the scan could not see). Each
 * call is read whole, from its name to its closing parenthesis, across lines (strings, template literals and comments skipped while
 * counting). Limit: a value built into a variable on an earlier line and then logged is not seen (a reviewer still reads the code).
 */
const CALL_START = /(?:\b(?:debug|onDropped)|\[['"]debug['"]\])\s*(?:\?\.)?\s*\(/g;
const ALIAS = /\b(?:const|let|var)\s+\w+\s*=\s*(?:this\.)?(?:debug|opts\.onDropped)\b(?!\s*(?:\?\.)?\s*\()/;
const SAYS_SCAN = 'adapter debug scan: a debug line carries text';
function scan(files: Array<[string, string]>): number {
  let calls = 0;
  for (const [name, text] of files) {
    const lineOf = (i: number): number => text.slice(0, i).split('\n').length;
    text.split('\n').forEach((l, i) => { if (!/^\s*(\*|\/\/|\/\*)/.test(l)) assert.ok(!ALIAS.test(l), `${SAYS_SCAN}: ${name}:${i + 1} aliases the debug sink`); });
    for (const m of text.matchAll(CALL_START)) {
      const before = text.slice(text.lastIndexOf('\n', m.index) + 1, m.index);
      if (/^\s*(\*|\/\/|\/\*)/.test(before)) continue; // a comment line
      const open = m.index + m[0].length - 1;
      const end = callEnd(text, open);
      assert.ok(end > 0, `${SAYS_SCAN}: ${name}:${lineOf(m.index)} a call the scan cannot read to its end`);
      const call = text.slice(open, end + 1);
      assert.ok(!CALL_TEXT.test(call), `${SAYS_SCAN}: ${name}:${lineOf(m.index)}: ${call.slice(0, 120)}`);
      calls++;
    }
  }
  return calls;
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

/** Lines `main` had before stage 1 (copied as they were) and other shapes the scan must refuse. */
const PLANTED: Array<[string, string]> = [
  ['codex.ts before', "    if (tail.length) this.debug?.(`codex stderr (last lines): ${redact(tail.slice(-5).join(' | '), { ...process.env, ...this.env })}`);"],
  ['copilot.ts before', [
    '    this.debug?.(',
    '      `send ${sid.slice(0, 8)} prompt=${JSON.stringify(message.text)} attachments=${JSON.stringify(',
    "        attachments.map((a) => (a.type === 'blob' ? { type: a.type, mimeType: a.mimeType, displayName: a.displayName, base64Chars: a.data.length } : a)),",
    '      )}`,',
    '    );',
  ].join('\n')],
  ['claude.ts before', '    if (info.stderrTail) this.debug?.(`claude stderr (exit ${String(info.code)}): ${info.stderrTail}`);'],
  ['claudeMap.ts before', "      this.opts.onDropped?.(`message ${String(m.type)}: ${e instanceof Error ? e.message : 'error'}`);"],
  ['elicitation.ts before', '    debug?.(`elicitation declined: ${parsed.reason}`);'],
  ['copilot.ts error before', '        this.debug?.(`refreshAuth: old client stop failed: ${e instanceof Error ? e.message : String(e)}`);'],
  ['String(e)', 'this.debug?.(`x: ${String(err)}`);'],
  ['bare e', 'debug(`y: ${e}`);'],
  ['text field', 'this.debug?.(`p ${message.text}`);'],
  ['JSON.stringify', 'debug(`z ${JSON.stringify(params)}`);'],
  ['bracket message', "debug(`m ${err['message']}`);"],
  ['tail item', 'this.debug?.(`t ${tail[0]}`);'],
  ['alias', 'const d = this.debug;\nd?.(`x`);'],
  ['spaced ${ e }', 'debug(`y: ${ e }`);'],
  ['String(ex)', 'this.debug?.(`x: ${String(ex)}`);'],
  ['${ex}', 'debug(`y: ${ex}`);'],
  ['string plus e', "debug('x ' + e);"],
  ['toString()', 'this.debug?.(`x ${err.toString()}`);'],
  ['cause', 'this.debug?.(`x ${errorFacts(e)} ${e.cause}`);'],
  ['util.inspect', 'debug(`x ${util.inspect(e)}`);'],
  ["this['debug']", "this['debug']?.(`x ${e.message}`);"],
];

async function main(): Promise<void> {
  const ws = tmpDir('durbar-markeradapters-');
  try {
    await claudeSink(require('../src/adapters/claude') as ClaudeMod, ws);
    await codexSink(require('../src/adapters/codex') as CodexMod, ws);
    await copilotSink(require('../src/adapters/copilot') as CopilotMod, ws);
    await elicitSink(require('../src/adapters/elicitation') as ElicitMod);
    await claudeMapSink(require('../src/adapters/claudeMap') as MapMod);
    const calls = scan(adapterSources());
    assert.ok(calls >= 30, `adapter debug scan: it read ${calls} debug calls in src/adapters (at least 30 expected)`);
    let n = 7;
    const mutants: Mutant[] = [
      { name: 'claude logs its stderr tail again', file: 'adapters/claude.js', edits: [[/this\.debug\?\.\(`claude exited \(code [^`]*`\)/, 'this.debug?.(`claude stderr (exit ${String(info.code)}): ${info.stderrTail}`)']], run: (x) => claudeSink(x as ClaudeMod, ws), says: SAYS_CLAUDE },
      { name: 'HM2: the claude exit line adds the first 40 stderr characters', file: 'adapters/claude.js', edits: [[/stderr \$\{info\.stderrTail\.length\}/, 'stderr ${info.stderrTail.slice(0, 40)} ${info.stderrTail.length}']], run: (x) => claudeSink(x as ClaudeMod, ws), says: SAYS_CLAUDE },
      { name: 'codex logs its stderr tail again (the line main had)', file: 'adapters/codex.js', edits: [[/this\.debug\?\.\(`codex exited \(code [^`]*`\)/, "this.debug?.(`codex stderr (last lines): ${(0, redact_1.redact)(tail.slice(-5).join(' | '), { ...process.env, ...this.env })}`)"]], run: (x) => codexSink(x as CodexMod, ws), says: SAYS_CODEX },
      { name: 'HM3: the codex exit line adds 30 characters of the first stderr line', file: 'adapters/codex.js', edits: [[/stderr \$\{tail\.length\}/, 'stderr ${String(tail[0]).slice(0, 30)} ${tail.length}']], run: (x) => codexSink(x as CodexMod, ws), says: SAYS_CODEX },
      { name: 'FR-449: the claude exit line writes the held MCP values', file: 'adapters/claude.js', edits: [[/stderr \$\{info\.stderrTail\.length\} char/, 'stderr ${JSON.stringify(s.options.mcpServers)} ${info.stderrTail.length} char']], run: (x) => claudeSink(x as ClaudeMod, ws), says: SAYS_CLAUDE },
      { name: 'FR-449: the codex exit line writes the held MCP values', file: 'adapters/codex.js', edits: [[/stderr \$\{tail\.length\} line/, 'stderr ${JSON.stringify(live.options.mcpServers)} ${tail.length} line']], run: (x) => codexSink(x as CodexMod, ws), says: SAYS_CODEX },
      { name: 'HM5: the copilot send line logs the prompt', file: 'adapters/copilot.js', edits: [[/\$\{message\.text\.length\} chars/, '${message.text} chars']], run: (x) => copilotSink(x as CopilotMod, ws), says: SAYS_COPILOT },
      { name: 'HM6: the copilot MCP line names the servers', file: 'adapters/copilot.js', edits: [[/\$\{mcpN\} server/, "${Object.keys(options.mcpServers ?? {}).join(',')} server"]], run: (x) => copilotSink(x as CopilotMod, ws), says: SAYS_COPILOT },
      { name: 'FR-449: the copilot MCP line writes the held env and header values', file: 'adapters/copilot.js', edits: [[/\$\{mcpN\} server/, "${Object.values(options.mcpServers ?? {}).map((x) => JSON.stringify(x.env ?? x.headers)).join(',')} ${mcpN} server"]], run: (x) => copilotSink(x as CopilotMod, ws), says: SAYS_COPILOT },
      { name: 'HM14: wireType keeps any type', file: 'adapters/claudeMap.js', edits: [[/const wireType = \(t\) => [^;]+;/, 'const wireType = (t) => String(t);']], run: (x) => claudeMapSink(x as MapMod), says: SAYS_MAP },
      { name: 'the mapper line as main had it (String(m.type))', file: 'adapters/claudeMap.js', edits: [[/message \$\{wireType\(m\.type\)\}/, 'message ${String(m.type)}']], run: (x) => claudeMapSink(x as MapMod), says: SAYS_MAP },
      { name: 'an elicitation logs the field names again', file: 'adapters/elicitation.js', edits: [[/debug\?\.\(`elicitation: \$\{parsed\.dropped\.length\}[^`]*`\)/, 'debug?.(`elicitation: optional fields not shown: ${parsed.dropped.join(",")}`)']], run: (x) => elicitSink(x as ElicitMod), says: SAYS_ELICIT },
      { name: 'an elicitation logs the decline reason again', file: 'adapters/elicitation.js', edits: [[/debug\?\.\(`elicitation declined: \$\{[^`]*`\)/, 'debug?.(`elicitation declined: ${parsed.reason}`)']], run: (x) => elicitSink(x as ElicitMod), says: SAYS_ELICIT },
    ];
    for (const m of mutants) { await killed(m); n++; }
    for (const [what, text] of PLANTED) {
      let msg = '';
      try { scan([['planted.ts', text]]); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(SAYS_SCAN), `scan mutant NOT killed: ${what} (got: ${msg || 'no failure'})`);
      n++;
    }
    console.log(`marker-adapters: ${n} checks passed (${mutants.length} sink mutants and ${PLANTED.length} scan mutants killed at their own assert)`);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
