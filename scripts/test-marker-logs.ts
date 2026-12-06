/**
 * Spec 120 T550 (slice B), T553, T554 (FR-444, FR-445, FR-450): planted-marker tests for the main-side log sinks that can carry agent
 * text. A marker with a random body, made at run time (no committed shape, no secret format), is fed in as agent output; each sink is
 * read back and must hold neither the marker nor any 8-character piece of it (a cut copy is a leak too). `npm run test:marker-logs`.
 * No Electron, no network, no credits.
 *
 *  1. stderr, `failText` (E2): an error (message, stack, cause, own fields, a name or code that is text), a thrown string or object, a
 *     `ShownError`: main's log line is exactly the place, a class name and a code (FR-444); `errorFacts`'s kept forms are pinned;
 *  2. stderr, the save error of held prompts (`persistHeld`, E2): the same rule;
 *  3. stderr, Autopilot's drop line for a bad event (`autopilotops` `accepts`): field names and kinds of problem, never a value;
 *  4. the `DURBAR_LOG` sink (E3): one event of every kind with the marker in every text field and in the free word fields; each row is
 *     compared whole: kinds, ids, phases, numbers and text lengths, and a word only when it is one of that field's known values (FR-445);
 *  5. the crash marker (`durbar-running.<pid>.json`): a busy entry carrying the marker in extra fields (title, prompt, folder, reply);
 *     the file holds ids only (as today; ids are the agent app's session ids and Durbar's adapter ids, not agent text);
 *  6. a scan of every console and `process.stderr.write` call in `src/main`, `src/adapters` and `src/shared` (review of #2333 on Ruben's
 *     side): no caught error as its own argument (Node prints its message and stack), no spread of unknown values, no error handed whole
 *     to a function other than `errorFacts`, and none of the shapes of the debug scan; exempt by name only (`CONSOLE_EXEMPT`); its
 *     mutants are real lines of those folders changed back to logging the error;
 *  7. one mutant per sink, on a copy of its compiled file: each writes the marker (or a piece of it) into that sink and must fail at that
 *     sink's own assert text (a kill by a compile error, a missing file or another assert is not a kill);
 *  8. T570, stderr: main's uncaught-exception and unhandled-rejection handlers (`uncaught.ts`), run with a fake `process.on` and a fake
 *     error box on the planted throws: each log line is the place, a class name and a code; the error box (Electron's own title) holds
 *     fixed words and those facts, once per uncaught exception (a crash is not silent); a rejection gets no box (as Electron's default);
 *     a box that throws does not escape the handler; `main.ts` installs the handlers at its top level, before the app is ready (a
 *     source check, CRLF-safe, with its own mutant). Each of the two paths has its own assert and its own mutants.
 *
 * Named exception (FR-444): a test driver's own failure (`DRIVER FAILED`, `DURBAR_DRIVER`) prints its stack; it is inline in main.ts
 * and is not tested here. Slice A (activity.json, schedules.json) has its own test file.
 */
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { BARE_ARG, CALL_TEXT, WRAPPED_ERR, callArgs, callEnd, regexEnd } from './marker-scan';
import { tmpDir } from './test-tmp';

type IpcErr = typeof import('../src/main/ipcerror');
type Door = typeof import('../src/main/doormigrate');
type DLog = typeof import('../src/main/debuglog');
type Crash = typeof import('../src/main/crashmarker');
type Facts = typeof import('../src/shared/errorfacts');
type Auto = typeof import('../src/main/autopilotops');
type Shown = typeof import('../src/shared/shownerror');
type Uncaught = typeof import('../src/main/uncaught');

/**
 * The planted value: a random body made now, so no shape is committed and no secret format is named (FR-450, D2). Lower-case letters
 * only, so an 8-letter piece cannot turn up by chance in a number, an id or a timestamp of the sink.
 */
const MARKER = 'mk' + Array.from({ length: 24 }, () => String.fromCharCode(97 + randomInt(26))).join(''); // unbiased (CodeQL js/biased-cryptographic-random)
const PIECES = Array.from({ length: MARKER.length - 9 }, (_, i) => MARKER.slice(i + 2, i + 10));
/** The marker, or an 8-character piece of its body, in `text` (a cut copy is a leak too). */
const leak = (text: string): string | undefined => (text.includes(MARKER) ? MARKER : PIECES.find((p) => text.includes(p)));
const { ShownError } = require('../src/shared/shownerror') as Shown;

/** Runs `fn` with console.warn and console.error captured; returns the lines. */
function captured(fn: () => void): string[] {
  const lines: string[] = [];
  const w = console.warn, e = console.error;
  console.warn = (...a: unknown[]) => { lines.push(a.map(String).join(' ')); };
  console.error = (...a: unknown[]) => { lines.push(a.map(String).join(' ')); };
  try { fn(); } finally { console.warn = w; console.error = e; }
  return lines;
}

/** Errors as an agent app or an SDK throws them, the marker in every place text can sit. */
function plantedThrows(): unknown[] {
  const withStack = new Error(`agent app said ${MARKER}`);
  const withCause = new Error('wrapped', { cause: new Error(MARKER) });
  const withFields = Object.assign(new Error('rpc failed'), { code: 'ECONNRESET', data: { stderr: MARKER }, path: `/home/u/${MARKER}`, stderr: MARKER });
  const typeErr = new TypeError(`Cannot read ${MARKER}`);
  const textName = Object.assign(new Error('x'), { name: `Error ${MARKER}` }); // a name that is text, not a class name
  const wordName = Object.assign(new Error('x'), { name: MARKER }); // one lower-case word: not a class name either (R7)
  const textCode = Object.assign(new Error('x'), { code: `${MARKER} text` }); // a code that is text
  const wordCode = Object.assign(new Error('x'), { code: MARKER }); // one lower-case word: not a code
  const mixedCode = Object.assign(new Error('x'), { code: 'E' + MARKER }); // mixed case: not a code
  const shown = new ShownError(`the agent app refused: ${MARKER}`);
  return [withStack, withCause, withFields, typeErr, textName, wordName, textCode, wordCode, mixedCode, shown, `thrown ${MARKER}`, { message: MARKER, stack: MARKER }, null, undefined, 42];
}

const SAYS_FAILTEXT = 'stderr failText: the main log line holds no planted marker';
const FAIL_LINE = /^\[ipc\] "t:marker" failed: (?:[A-Z][A-Za-z0-9_]*|a thrown (?:object|string|null|undefined|number))(?: \((?:[A-Z][A-Z0-9_]*|-?\d+)\))?$/;
function failTextSink(api: IpcErr): void {
  const throws = plantedThrows();
  const lines = captured(() => { for (const t of throws) api.failText(t, '"t:marker"'); });
  assert.strictEqual(lines.length, throws.length, 'stderr failText: one log line per caught value');
  for (const l of lines) assert.ok(!leak(l), `${SAYS_FAILTEXT} (got ${JSON.stringify(l.slice(0, 200))})`);
  for (const l of lines) assert.ok(FAIL_LINE.test(l), `stderr failText: the line is the place, a class name and a code only (got ${JSON.stringify(l.slice(0, 200))})`);
  assert.strictEqual(lines[3], '[ipc] "t:marker" failed: TypeError', 'stderr failText: the line names the class');
  assert.strictEqual(lines[2], '[ipc] "t:marker" failed: Error (ECONNRESET)', 'stderr failText: the line names a code');
}

/** R7: the forms `errorFacts` keeps, pinned. */
function errorFactsPins(api: Facts): void {
  const f = api.errorFacts;
  assert.strictEqual(f(Object.assign(new Error('x'), { code: 'ENOENT' })), 'Error (ENOENT)', 'errorFacts: an errno code is kept');
  assert.strictEqual(f(Object.assign(new Error('x'), { name: 'CodexRpcError', code: -32600 })), 'CodexRpcError (-32600)', 'errorFacts: a class name and a whole-number code are kept');
  assert.strictEqual(f('text'), 'a thrown string', 'errorFacts: a thrown string gives its kind');
  assert.strictEqual(f(Object.assign(new Error('x'), { code: 1e300 })), 'Error', 'errorFacts: a code that is not a safe whole number is dropped');
  assert.strictEqual(f(Object.assign(new Error('x'), { code: 'enoent' })), 'Error', 'errorFacts: a lower-case code is dropped');
  assert.strictEqual(f(Object.assign(new Error('x'), { name: 'typeError' })), 'Error', 'errorFacts: a lower-case name is dropped');
}

const SAYS_HELD = 'stderr held save: the log line holds no planted marker';
function heldSink(api: Door): void {
  const lines = captured(() => {
    for (const t of plantedThrows()) api.persistHeld('/nowhere/durbar-doors.json', { held: Object.create(null), noticed: false }, () => { throw t; });
    api.persistHeld('/nowhere/durbar-doors.json', { held: Object.create(null), noticed: false }, () => { throw Object.assign(new Error(`EACCES: permission denied, open '/home/u/${MARKER}'`), { code: 'EACCES' }); });
  });
  assert.ok(lines.length > 0 && lines.every((l) => l.startsWith('[held] could not save: ')), 'stderr held save: one fixed line per failed save');
  for (const l of lines) assert.ok(!leak(l), `${SAYS_HELD} (got ${JSON.stringify(l.slice(0, 200))})`);
  assert.strictEqual(lines[lines.length - 1], '[held] could not save: Error (EACCES)', 'stderr held save: the line names the code');
}

const SAYS_AUTO = 'stderr autopilot drop: the log line holds no planted marker';
function autopilotSink(api: Auto): void {
  const warned: string[] = [];
  const ops = api.createAutopilotOps({ agents: new Map(), warn: (l: string) => warned.push(l) } as never);
  // bad events Autopilot's check reads (a question it answered, an autopilot event), their values the agent app's
  ops.accepts({ type: 'question', sessionId: 's1', timestamp: 1, requestId: 'r1', phase: `asked ${MARKER}`, autoAnswered: true } as never);
  ops.accepts({ type: 'autopilot', sessionId: 's1', timestamp: 1, phase: MARKER, end: MARKER } as never);
  assert.strictEqual(warned.length, 2, 'stderr autopilot drop: one line per dropped event');
  for (const l of warned) assert.ok(!leak(l), `${SAYS_AUTO} (got ${JSON.stringify(l.slice(0, 200))})`);
  assert.ok(warned.every((l) => /^\[autopilot\] dropped a bad event: [\w.[\]]+: [a-z ]+(?:; [\w.[\]]+: [a-z ]+)*$/.test(l)), `stderr autopilot drop: field names and kinds of problem only (got ${JSON.stringify(warned)})`);
}

const SAYS_UNCAUGHT = 'stderr uncaught exception: no planted marker in the log line or the error box';
const SAYS_REJECTION = 'stderr unhandled rejection: no planted marker in the log line';
const FACTS = '(?:[A-Z][A-Za-z0-9_]*|a thrown (?:object|string|null|undefined|number))(?: \\((?:[A-Z][A-Z0-9_]*|-?\\d+)\\))?';
/** T570: the two handlers, fired with the planted throws; `which` runs one path only, so each path fails at its own assert. */
function uncaughtSink(api: Uncaught, which: 'exception' | 'rejection'): void {
  const handlers = new Map<string, (v: unknown) => void>();
  const boxes: Array<[string, string]> = [];
  let boxThrows = false;
  api.installUncaughtHandlers({ on: (ev, fn) => { handlers.set(ev, fn); }, showErrorBox: (t, c) => { boxes.push([t, c]); if (boxThrows) throw new Error(`box failed ${MARKER}`); } });
  assert.deepStrictEqual([...handlers.keys()].sort(), ['uncaughtException', 'unhandledRejection'], 'uncaught: both handlers are installed');
  const throws = plantedThrows();
  if (which === 'exception') {
    const lines = captured(() => { for (const t of throws) handlers.get('uncaughtException')!(t); });
    const all = [...lines, ...boxes.map(([t, c]) => `${t}\n${c}`)];
    for (const l of all) assert.ok(!leak(l), `${SAYS_UNCAUGHT} (got ${JSON.stringify(l.slice(0, 200))})`);
    assert.strictEqual(lines.length, throws.length, 'stderr uncaught exception: one log line per exception');
    const line = new RegExp(`^\\[main\\] uncaught exception: ${FACTS}$`);
    for (const l of lines) assert.ok(line.test(l), `stderr uncaught exception: the line is the place, a class name and a code only (got ${JSON.stringify(l)})`);
    assert.strictEqual(lines[2], '[main] uncaught exception: Error (ECONNRESET)', 'stderr uncaught exception: the line names a code');
    // a crash is not silent: Electron's box, its own title, once per exception; the text is fixed words and the facts
    assert.strictEqual(boxes.length, throws.length, 'uncaught exception: the error box is shown for each exception (not swallowed)');
    for (const [t, c] of boxes) assert.strictEqual(t, 'A JavaScript error occurred in the main process', 'uncaught exception: the box keeps Electron\'s title');
    assert.strictEqual(boxes[3][1], 'Uncaught exception: TypeError.\nAgent Durbar keeps running. If something no longer works, quit it and start it again.', 'uncaught exception: the box text is fixed words and the class');
    boxThrows = true;
    const more = captured(() => handlers.get('uncaughtException')!(new Error(MARKER)));
    assert.ok(!more.some((l) => leak(l)), `${SAYS_UNCAUGHT} (a box that throws: ${JSON.stringify(more)})`);
    assert.deepStrictEqual(more, ['[main] uncaught exception: Error'], 'uncaught exception: a box that throws does not escape the handler');
  } else {
    const lines = captured(() => { for (const t of throws) handlers.get('unhandledRejection')!(t); });
    for (const l of lines) assert.ok(!leak(l), `${SAYS_REJECTION} (got ${JSON.stringify(l.slice(0, 200))})`);
    assert.strictEqual(lines.length, throws.length, 'stderr unhandled rejection: one log line per rejection');
    const line = new RegExp(`^\\[main\\] unhandled promise rejection: ${FACTS}$`);
    for (const l of lines) assert.ok(line.test(l), `stderr unhandled rejection: the line is the place, a class name and a code only (got ${JSON.stringify(l)})`);
    assert.strictEqual(boxes.length, 0, 'unhandled rejection: no error box (Electron shows none for a rejection either)');
  }
}

const SAYS_WIRED = 'uncaught: main.ts installs the handlers at its top level, before the app is ready';
/** T570: main.ts calls `installUncaughtHandlers` at its top level (no indent), with `process.on` and Electron's box, before `whenReady`. */
function uncaughtWired(mainSrc: string): void {
  const src = mainSrc.replace(/\r\n/g, '\n');
  const at = src.search(/^installUncaughtHandlers\(\{ on: \(ev, fn\) => process\.on\(ev, fn\), showErrorBox: \(title, content\) => dialog\.showErrorBox\(title, content\) \}\);$/m);
  assert.ok(at >= 0, SAYS_WIRED);
  const ready = src.search(/\bapp\.whenReady\(\)|app\.on\('ready'/);
  assert.ok(ready < 0 || at < ready, `${SAYS_WIRED} (it comes after whenReady)`);
  assert.strictEqual(src.match(/\binstallUncaughtHandlers\(/g)?.length, 1, `${SAYS_WIRED} (exactly once)`);
}

/** One event of every kind (adapters/types.ts `AgentEvent`), the marker in every text field the kinds have and in the free word fields. */
const KINDS = ['agentProfile', 'agentSchedule', 'assisted', 'autopilot', 'autoTierFailed', 'compaction', 'context', 'grants', 'limit', 'mcp', 'model', 'output', 'permission', 'plan', 'question', 'remote', 'retry', 'sandbox', 'status', 'subagent', 'thinking', 'title', 'toolCall', 'usage', 'usageLimit', 'user'];
function plantedEvent(type: string, i: number): Record<string, unknown> {
  const M = MARKER;
  return {
    type, sessionId: `s-${i}`, timestamp: 1000 + i, phase: 'start', status: 'working', callId: `c-${i}`, requestId: `r-${i}`,
    text: `reply ${M}`, delta: M, intent: M, title: M, name: M, task: M, error: M, description: M, summary: M, reason: M, prompt: M, plan: M,
    command: `ls ${M}`, url: `https://example.invalid/${M}`, path: `/home/u/${M}`, diff: M, output: M, args: { [M]: M, cmd: M }, argsMasked: M,
    question: M, questions: [{ question: M, header: M, options: [{ label: M, description: M }] }], answers: { [M]: M },
    servers: [{ name: M, error: M, status: 'failed' }], permission: { kind: 'shell', summary: M, command: M, url: M },
    messages: [M], note: M, notice: M, label: M, scopeLabel: M, header: M, where: M, source: M, model: M, mcpServer: M, mcpTool: M, tool: M,
    profile: { id: 'p1', name: M, description: M }, edit: { path: M, diff: M }, elicitation: { message: M, url: M }, cron: M,
    action: M, kind: M, trigger: M, cause: M, transport: M, origin: M, // free or unknown words (LimitEvent.action is the SDK's string)
    durationMs: 12, inputTokens: 3, final: true,
  };
}
/** The fields of `plantedEvent` the log keeps as they are; every other field is written as its size. */
const KEPT = new Set(['type', 'sessionId', 'timestamp', 'phase', 'status', 'callId', 'requestId', 'durationMs', 'inputTokens', 'final']);
function expectedRow(e: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e)) out[k] = KEPT.has(k) ? v : typeof v === 'string' ? { chars: v.length } : Array.isArray(v) ? { items: v.length } : { keys: Object.keys(v as object).length };
  return out;
}
const SAYS_DLOG = 'DURBAR_LOG sink: no planted marker in the log file';
function durbarLogSink(api: DLog): void {
  const file: string[] = [];
  const log = api.createDurbarLog('/nowhere/events.jsonl', {}, (_f, d) => file.push(d), () => 7);
  const events = KINDS.map((k, i) => plantedEvent(k, i));
  for (const e of events) log.event(e);
  log.debug('claude: relaunching s-1 for mode ask');
  const text = file.join('');
  assert.strictEqual(file.length, KINDS.length + 1, 'DURBAR_LOG sink: one line per event and debug line');
  const hit = leak(text);
  assert.ok(!hit, `${SAYS_DLOG} (first hit near ${JSON.stringify(hit ? text.slice(Math.max(0, text.indexOf(hit) - 80), text.indexOf(hit) + 40) : '')})`);
  const row = (e: Record<string, unknown>): Record<string, unknown> => { const f: string[] = []; api.createDurbarLog('x', {}, (_x, d) => f.push(d), () => 7).event(e); return (JSON.parse(f[0]) as { event: Record<string, unknown> }).event; };
  // every kind of the shape gate's list is kept (before the whole rows, so a lost kind fails here)
  for (const t of (require('../src/adapters/eventguard') as typeof import('../src/adapters/eventguard')).EVENT_TYPES) assert.strictEqual(row({ type: t }).type, t, `DURBAR_LOG sink: every event kind of the shape gate is kept (${t})`);
  // a marker planted in each known-word field (the list is the log's own, so a field added there is planted here too) is a length
  for (const f of api.WORD_FIELDS) {
    const r = row({ type: 'status', sessionId: 's', timestamp: 1, [f]: MARKER });
    assert.ok(!leak(JSON.stringify(r)), `${SAYS_DLOG} (field ${f})`);
    assert.deepStrictEqual(r[f], { chars: MARKER.length }, `DURBAR_LOG sink: an unknown value of ${f} is written as its length`);
  }
  assert.ok(api.WORD_FIELDS.length >= 16, `DURBAR_LOG sink: the known-word fields are listed (${api.WORD_FIELDS.join(', ')})`);
  const rows = file.map((l) => JSON.parse(l) as { t: number; event?: Record<string, unknown>; debug?: string });
  events.forEach((e, i) => assert.deepStrictEqual(rows[i], { t: 7, event: expectedRow(e) }, `DURBAR_LOG sink: the row of a ${String(e.type)} event is its kinds, ids, phase, numbers and sizes`));
  assert.deepStrictEqual(rows[KINDS.length], { t: 7, debug: 'claude: relaunching s-1 for mode ask' }, 'DURBAR_LOG sink: a debug line of fixed words and ids is kept');
  // a word is kept only when it is one of that field's known values (review Q2); closed codes are kept as codes (FR-445, review N3)
  const knownWords = { type: 'plan', sessionId: 's', timestamp: 1, phase: 'resolved', action: 'approve', trigger: 'manual', cause: 'user', origin: 'model', tier: 'long', autoTier: 'balance', errorKind: 'auth', status: 'idle', elicitAction: 'decline', creditsStatus: 'partial', costBasis: 'estimate' };
  assert.deepStrictEqual(row(knownWords), knownWords, 'DURBAR_LOG sink: the known words of each kind field are kept');
  const codes: Array<Record<string, unknown>> = [
    { type: 'status', reason: 'usage-limit' }, { type: 'autoTierFailed', reason: 'policy-rejected', requested: 'intelligence', effective: 'balance' },
    { type: 'retry', reason: 'overloaded' }, { type: 'question', reason: 'reconnect' }, { type: 'assisted', reason: 'policy' }, { type: 'autopilot', reason: 'no-progress' },
    { type: 'usageLimit', scope: 'quota' }, { type: 'toolCall', mcpCall: 'policy' },
  ];
  for (const c of codes) assert.deepStrictEqual(row(c), c, `DURBAR_LOG sink: a closed code is kept as a code (${JSON.stringify(c)})`);
  assert.deepStrictEqual(row({ type: 'limit', action: 'add' }), { type: 'limit', action: { chars: 3 } }, "DURBAR_LOG sink: LimitEvent.action (the SDK's free string) stays a length");
}

const SAYS_CRASH = 'crash marker: no planted marker in the running file';
function crashSink(api: Crash, dir: string): void {
  const m = new api.CrashMarker(dir, { pid: 4242, alive: () => false, uptime: () => 5, now: () => 1, setTimer: () => 0 as never, clearTimer: () => undefined, setRefresh: () => 0 as never });
  m.begin();
  const okId = '0b6e1d2c-3f4a-4b5c-8d9e-0a1b2c3d4e5f';
  // main passes the busy agents' session ids and adapter ids (main.ts, the status listener), never agent text; the marker rides along
  // in the fields an entry could carry by mistake (a title, the prompt, the folder, the last reply)
  m.setBusy([{ id: okId, adapterId: 'claude', title: MARKER, prompt: MARKER, cwd: `/home/u/${MARKER}`, text: MARKER } as never]);
  m.flush();
  const text = fs.readFileSync(m.file, 'utf8');
  assert.ok(!leak(text), `${SAYS_CRASH} (got ${text.slice(0, 200)})`);
  assert.deepStrictEqual((JSON.parse(text) as { busy: unknown }).busy, [{ id: okId, adapterId: 'claude' }], 'crash marker: the busy entry is its ids only');
  m.clear();
}

/**
 * Calls the console scan lets through, each by its whole text and with its reason; each must match exactly one call (a second call of the
 * same words is not exempt). No comment marker exempts a line.
 */
const CONSOLE_EXEMPT: Array<{ file: string; call: string; why: string }> = [
  { file: 'main/main.ts', call: "('DRIVER FAILED', redact(err instanceof Error ? err.stack ?? err.message : err))", why: "spec 120 FR-444's named exception: a test driver's own failure stack (DURBAR_DRIVER, simulated agents only)" },
];
/**
 * Where a log line is written or built: any console method (`console.x(`, `console['x'](`), `process.stdout.write`, `process.stderr.write`,
 * `process.emitWarning`, and every `warn(` sink main injects (`warn(`, `this.warn(`, `d.warn?.(`), which is where those lines are built.
 */
const CONSOLE_START = /(?:\bconsole\s*(?:\.\s*\w+|\[\s*['"]\w+['"]\s*\])|\bprocess\s*\.\s*(?:std(?:out|err)\s*\.\s*write|emitWarning)|(?:\b\w+\s*\.\s*)?\bwarn)\s*(?:\?\.)?\s*\(/g;
/** An alias of the console or of the process streams, which the scan could not follow. */
const CONSOLE_ALIAS = /[=:]\s*(?:globalThis\s*\.\s*)?console\s*(?:\.\s*\w+)?\s*(?=[;,)}\n])|\}\s*=\s*(?:globalThis\s*\.\s*)?(?:console|process(?:\s*\.\s*std(?:out|err))?)\b|\.bind\(\s*console\s*\)|=\s*process\s*\.\s*std(?:out|err)\s*(?:\.\s*write)?\s*(?=[;,)}\n])/;
/** An error wrapped in an object or array argument (Node prints its stack inside it), or cast and passed whole. */
const WRAPPED_WHOLE = /[{[,]\s*(?:e|ex|err|error)\s*[}\],]|^(?:e|ex|err|error)\s+as\s+\w+$/;
const SAYS_CONSOLE = 'stderr scan: a console or stderr call carries an error or agent text';
function sourceFiles(): Map<string, string> {
  const root = path.join(__dirname, '..', '..', 'src');
  const out = new Map<string, string>();
  const walk = (rel: string): void => {
    for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${d.name}` : d.name;
      if (d.isDirectory()) walk(r);
      else if (d.name.endsWith('.ts')) out.set(r, fs.readFileSync(path.join(root, r), 'utf8'));
    }
  };
  for (const top of ['main', 'adapters', 'shared']) walk(top);
  return out;
}
/** The text with every comment blanked (line breaks kept, so line numbers stay): a comment can neither hide nor exempt a call. */
function withoutComments(src: string): string {
  const out = src.split('');
  let mode: 'code' | 'line' | 'block' | "'" | '"' | '`' = 'code';
  const tpl: number[] = []; // brace depth inside each ${ } of the template literals around the current position
  for (let i = 0; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (mode === 'line') { if (c === '\n') mode = 'code'; else out[i] = ' '; continue; }
    if (mode === 'block') { if (c === '*' && n === '/') { out[i] = out[i + 1] = ' '; i++; mode = 'code'; } else if (c !== '\n') out[i] = ' '; continue; }
    if (mode === "'" || mode === '"') { if (c === '\\') i++; else if (c === mode) mode = 'code'; continue; }
    if (mode === '`') { if (c === '\\') i++; else if (c === '`') mode = 'code'; else if (c === '$' && n === '{') { tpl.push(0); mode = 'code'; i++; } continue; }
    if (c === '\\') { i++; continue; } // an escaped character in code (never the start of a comment)
    if (c === '/' && n !== '/' && n !== '*') { const r = regexEnd(src, i); if (r > 0) { i = r; continue; } } // a regex literal: its `//`, quotes and backticks are not code
    if (c === '/' && n === '/') { out[i] = out[i + 1] = ' '; i++; mode = 'line'; }
    else if (c === '/' && n === '*') { out[i] = out[i + 1] = ' '; i++; mode = 'block'; }
    else if (c === "'" || c === '"' || c === '`') mode = c;
    else if (tpl.length && c === '{') tpl[tpl.length - 1]++;
    else if (tpl.length && c === '}') { if (tpl[tpl.length - 1] === 0) { tpl.pop(); mode = '`'; } else tpl[tpl.length - 1]--; }
  }
  return out.join('');
}
/** Returns how many calls it read; throws at the first one that carries an error or agent text, an alias, or a reused exemption. */
function consoleScan(files: Map<string, string>): number {
  let calls = 0;
  const used = new Map<(typeof CONSOLE_EXEMPT)[number], number>();
  for (const [name, raw] of files) {
    const text = withoutComments(raw);
    const lineOf = (i: number): number => text.slice(0, i).split('\n').length;
    text.split('\n').forEach((l, i) => assert.ok(!CONSOLE_ALIAS.test(l), `${SAYS_CONSOLE}: ${name}:${i + 1} aliases the console or a process stream`));
    for (const m of text.matchAll(CONSOLE_START)) {
      const open = m.index + m[0].length - 1;
      const end = callEnd(text, open);
      assert.ok(end > 0, `${SAYS_CONSOLE}: ${name}:${lineOf(m.index)} a call the scan cannot read to its end`);
      const call = text.slice(open, end + 1);
      calls++;
      const ex = CONSOLE_EXEMPT.find((x) => x.file === name && call === x.call);
      if (ex) { used.set(ex, (used.get(ex) ?? 0) + 1); continue; }
      const args = callArgs(text, open, end);
      const bad = args.find((a) => BARE_ARG.test(a) || WRAPPED_WHOLE.test(a)) ?? (CALL_TEXT.test(call) || WRAPPED_ERR.test(call) || WRAPPED_WHOLE.test(call) ? call : undefined);
      assert.ok(bad === undefined, `${SAYS_CONSOLE}: ${name}:${lineOf(m.index)}: ${call.slice(0, 120)}`);
    }
  }
  for (const x of CONSOLE_EXEMPT) if (files.has(x.file)) assert.strictEqual(used.get(x) ?? 0, 1, `${SAYS_CONSOLE}: the exemption in ${x.file} must match exactly one call (${x.why})`);
  return calls;
}
/** The console scan's mutants: a real line of src/ changed back to logging the error; the scan must fail at its own assert. */
const CONSOLE_MUTANTS: Array<{ name: string; file: string; from: string; to: string }> = [
  { name: "a comment before the call (X1)", file: "main/mcpstore.ts", from: "    console.warn(redact(`MCP store: an unreadable file was moved aside as ${path.basename(dest)}`));", to: "    /* moved */ console.warn('MCP store', err);" },
  { name: "an empty block comment before the call (X1)", file: "main/mcpstore.ts", from: "    console.warn(redact(`MCP store: an unreadable file was moved aside as ${path.basename(dest)}`));", to: "    /**/console.warn('MCP store', err);" },
  { name: "a second DRIVER FAILED line borrows the exemption (S3, X2)", file: "main/main.ts", from: "const eventShape = eventGate((line) => console.warn(redact(line)));", to: "try { void 0; } catch (err) { console.error('DRIVER FAILED', err); }\nconst eventShape = eventGate((line) => console.warn(redact(line)));" },
  { name: "console.dir", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.dir(err); }" },
  { name: "console.table", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.table(err); }" },
  { name: "console['error']", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console['error'](err); }" },
  { name: "process.stdout.write", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { process.stdout.write(String(err)); }" },
  { name: "process.emitWarning", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { process.emitWarning(err as Error); }" },
  { name: "an alias of console.warn", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch { const log = console.warn; log('[worlds] the start repair failed'); }" },
  { name: "a destructured process stream", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch { const { stderr } = process; stderr.write('x'); }" },
  { name: "console bound as a function", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch { [1].forEach(console.log.bind(console)); }" },
  { name: "an error inside an object", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.warn('[worlds] the start repair failed', { err }); }" },
  { name: "an error inside an array", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.warn('[worlds] the start repair failed', [err]); }" },
  { name: "an injected warn sink builds the line from the message", file: "main/sandboxpolicy.ts", from: "warn(`[policy] your organization's policy could not be read (${m.problem}): the OS sandbox is required until it is fixed`);", to: "warn(`[policy] your organization's policy could not be read (${(m as unknown as Error).message})`);" },
  { name: "Autopilot's warn sink adds the event", file: "main/autopilotops.ts", from: "d.warn?.(`[autopilot] dropped a bad event: ${problemLine(problems)}`);", to: "d.warn?.(`[autopilot] dropped a bad event: ${problemLine(problems)} ${e}`);" },
  { name: "the characters store's warn sink adds the error", file: "main/charstore.ts", from: "this.warn('characters: a bad character folder was skipped');", to: "this.warn(`characters: a bad character folder was skipped: ${String(e)}`);" },
  { name: "a regex literal with // before the call (T1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { if (/^https?:\\/\\//.test('x')) console.warn('x', err); }" },
  { name: "a regex literal with a quote before the call (T1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { if (/['\"]/.test('x')) console.warn('x', err); }" },
  { name: "a regex literal with a backtick before the call (T1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { if (/`/.test('x')) console.warn('x', err); }" },
  { name: "a regex literal with a slash in a class before the call (T1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { if (/[/]x/.test('x')) console.warn('x', err); }" },
  { name: "a regex with an escaped ( in an argument (U1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.warn('x'.replace(/\\(/, ''), err); }" },
  { name: "a regex with ) in a class in an argument (U1)", file: "main/ipc/worlds.ts", from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.warn('x'.replace(/[)]/, ''), err); }" },
  { name: 'worlds start repair logs the error', file: 'main/ipc/worlds.ts', from: "catch { console.warn('[worlds] the start repair failed'); }", to: "catch (err) { console.warn('[worlds] the start repair failed', err); }" },
  { name: 'the Copilot quota catch logs the error', file: 'adapters/copilot.ts', from: 'this.debug?.(`quota reset not read: ${errorFacts(e)}`);', to: "console.warn('quota reset not read', e);" },
  { name: 'logFailed prints the error in a template', file: 'main/ipcerror.ts', from: 'console.warn(redact(`${line}: ${errorFacts(err)}`));', to: 'console.warn(redact(`${line}: ${err}`));' },
  { name: 'logFailed prints the masked error', file: 'main/ipcerror.ts', from: 'console.warn(redact(`${line}: ${errorFacts(err)}`));', to: 'console.warn(`${line}:`, redact(err));' },
  { name: 'a line marked FR-066 logs the message', file: 'main/main.ts', from: 'const eventShape = eventGate((line) => console.warn(redact(line)));', to: 'const eventShape = eventGate((line, err?: Error) => console.warn(redact(line), redact(err?.message))); // FR-066: read, not shown' },
  { name: 'a spread of values', file: 'main/sandboxpolicy.ts', from: '(l) => console.warn(redact(l))', to: '(...l: string[]) => console.warn(...l)' },
  { name: 'stderr written directly', file: 'shared/errorfacts.ts', from: "    return 'a thrown value that cannot be read';", to: "    process.stderr.write(String(err));\n    return 'a thrown value that cannot be read';" },
];

/** A mutant: a copy of a compiled module with its sink changed to write the marker; `run` must fail with `says`. */
interface Mutant { name: string; file: string; edits: Array<[RegExp, string]>; run: (mod: unknown) => void; says: string }
function killed(m: Mutant): void {
  const src = path.join(__dirname, '..', 'src', m.file);
  const real = fs.readFileSync(src, 'utf8');
  let text = real;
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
    try { m.run(require(mfile)); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its sink's own assert: ${m.name} (got: ${msg || 'no failure'})`);
  } finally { fs.rmSync(mfile, { force: true }); delete require.cache[mfile]; }
}

function main(): void {
  const root = tmpDir('durbar-markerlogs-');
  try {
    failTextSink(require('../src/main/ipcerror') as IpcErr);
    errorFactsPins(require('../src/shared/errorfacts') as Facts);
    heldSink(require('../src/main/doormigrate') as Door);
    autopilotSink(require('../src/main/autopilotops') as Auto);
    durbarLogSink(require('../src/main/debuglog') as DLog);
    const unc = require('../src/main/uncaught') as Uncaught;
    uncaughtSink(unc, 'exception');
    uncaughtSink(unc, 'rejection');
    const mainSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
    uncaughtWired(mainSrc);
    uncaughtWired(mainSrc.replace(/\n/g, '\r\n')); // a Windows checkout
    for (const [what, text] of [
      ['the call removed', mainSrc.replace(/^installUncaughtHandlers\(.*$/m, '')],
      ['the call moved into whenReady', mainSrc.replace(/^installUncaughtHandlers\(.*$/m, '').replace(/app\.whenReady\(\)/, '(installUncaughtHandlers({ on: (ev, fn) => process.on(ev, fn), showErrorBox: (title, content) => dialog.showErrorBox(title, content) }), app).whenReady()')],
      ['a monitor that keeps Electron\'s print', mainSrc.replace(/process\.on\(ev, fn\)/, "process.on(ev === 'uncaughtException' ? 'uncaughtExceptionMonitor' as never : ev, fn)")],
    ] as const) {
      let msg = '';
      try { uncaughtWired(text); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(SAYS_WIRED), `wiring mutant NOT killed: ${what} (got: ${msg || 'no failure'})`);
    }
    const files = sourceFiles();
    const consoleCalls = consoleScan(files);
    assert.ok(consoleCalls >= 22, `stderr scan: it read ${consoleCalls} console and stderr calls in src (at least 22 expected)`);
    for (const m of CONSOLE_MUTANTS) {
      const real = files.get(m.file);
      assert.ok(real !== undefined && real.includes(m.from), `console scan mutant does not apply: ${m.name}`);
      let msg = '';
      try { consoleScan(new Map([...files, [m.file, real!.replace(m.from, m.to)]])); } catch (e) { msg = (e as Error).message; }
      assert.ok(msg.includes(SAYS_CONSOLE), `console scan mutant NOT killed: ${m.name} (got: ${msg || 'no failure'})`);
    }
    fs.mkdirSync(path.join(root, 'crash'));
    crashSink(require('../src/main/crashmarker') as Crash, path.join(root, 'crash'));
    let n = 10 + CONSOLE_MUTANTS.length;
    // an `errorFacts` mutant is reached through a copy of ipcerror.js that requires the mutant copy (killed() writes errorfacts.mutant.js)
    const viaFacts: Mutant['run'] = () => {
      const isrc = path.join(__dirname, '..', 'src', 'main', 'ipcerror.js');
      const im = isrc.replace(/\.js$/, '.factsmutant.js');
      const itext = fs.readFileSync(isrc, 'utf8');
      const patched = itext.replace(/require\("\.\.\/shared\/errorfacts"\)/, 'require("../shared/errorfacts.mutant")');
      if (patched === itext) throw new Error('mutation did not apply: ipcerror.js requires errorfacts');
      fs.writeFileSync(im, patched);
      try { delete require.cache[im]; failTextSink(require(im) as IpcErr); } finally { fs.rmSync(im, { force: true }); delete require.cache[im]; }
    };
    const mutants: Mutant[] = [
      { name: 'failText logs the stack again', file: 'main/ipcerror.js', edits: [[/\(0, errorfacts_1\.errorFacts\)\(err\)/, 'String(err instanceof Error ? err.stack : JSON.stringify(err))']], run: (x) => failTextSink(x as IpcErr), says: SAYS_FAILTEXT },
      { name: 'HM4: logFailed adds the last 10 characters of the message', file: 'main/ipcerror.js', edits: [[/\$\{\(0, errorfacts_1\.errorFacts\)\(err\)\}/, '${(0, errorfacts_1.errorFacts)(err)}${err instanceof Error ? " " + err.message.slice(-10) : ""}']], run: (x) => failTextSink(x as IpcErr), says: SAYS_FAILTEXT },
      { name: 'HM7: errorFacts keeps any one-token code', file: 'shared/errorfacts.js', edits: [[/const CODE_RE = [^;]+;/, 'const CODE_RE = /^[A-Za-z0-9_]{1,64}$/;']], run: viaFacts, says: SAYS_FAILTEXT },
      { name: 'HM8: errorFacts keeps any one-token class name', file: 'shared/errorfacts.js', edits: [[/const CLASS_RE = [^;]+;/, 'const CLASS_RE = /^\\w{1,64}$/;']], run: viaFacts, says: SAYS_FAILTEXT },
      { name: 'the held save logs the message again', file: 'main/doormigrate.js', edits: [[/\(0, ipcerror_1\.logFailed\)\('\[held\] could not save', err\)/, "console.warn('[held] could not save: ' + String(err instanceof Error ? err.message : err))"]], run: (x) => heldSink(x as Door), says: SAYS_HELD },
      { name: 'the Autopilot drop line logs the raw problems again', file: 'main/autopilotops.js', edits: [[/\.map\(eventguard_1\.problemWords\)/, '']], run: (x) => autopilotSink(x as Auto), says: SAYS_AUTO },
      { name: 'DURBAR_LOG writes the whole event', file: 'main/debuglog.js', edits: [[/event: eventFacts\(e\)/, 'event: e']], run: (x) => durbarLogSink(x as DLog), says: SAYS_DLOG },
      { name: 'HM1: eventFacts adds 10 characters of every other string', file: 'main/debuglog.js', edits: [[/: \{ chars: v\.length \}/, ': { chars: v.length, head: v.slice(0, 10) }']], run: (x) => durbarLogSink(x as DLog), says: SAYS_DLOG },
      { name: 'eventFacts keeps any one-word value of a kind field', file: 'main/debuglog.js', edits: [[/WORDS\[k\]\?\.has\(v\)/, '/^[A-Za-z][\\w.-]{0,39}$/.test(v)']], run: (x) => durbarLogSink(x as DLog), says: SAYS_DLOG },
      { name: 'a closed reason code is written as its length', file: 'main/debuglog.js', edits: [[/\n\s*reason: words\([^\n]*\),/, '']], run: (x) => durbarLogSink(x as DLog), says: 'DURBAR_LOG sink: a closed code is kept as a code' },
      { name: 'WORDS.type no longer reads the shape gate\'s list', file: 'main/debuglog.js', edits: [[/\.\.\.eventguard_1\.EVENT_TYPES, /, '']], run: (x) => durbarLogSink(x as DLog), says: 'DURBAR_LOG sink: every event kind of the shape gate is kept' },
      ...['scope', 'reason', 'type', 'errorKind', 'elicitAction'].map((f): Mutant => ({ name: `HM20: WORDS.${f} accepts any value`, file: 'main/debuglog.js', edits: [[new RegExp(`\\n(\\s*)${f}: words\\([^\\n]*\\),`), `\n$1${f}: { has: () => true },`]], run: (x) => durbarLogSink(x as DLog), says: SAYS_DLOG })),
      { name: 'T570: the uncaught line logs the stack again', file: 'main/uncaught.js', edits: [[/logFailed\)\('\[main\] uncaught exception', err\)/, "logFailed)('[main] uncaught exception', err), console.warn('[main] uncaught exception', String(err instanceof Error ? err.stack : JSON.stringify(err)))"]], run: (x) => uncaughtSink(x as Uncaught, 'exception'), says: SAYS_UNCAUGHT },
      { name: 'T570: the box shows the message (Electron\'s default text)', file: 'main/uncaught.js', edits: [[/`Uncaught exception: \$\{\(0, errorfacts_1\.errorFacts\)\(err\)\}/, '`Uncaught exception: ${err instanceof Error ? err.message : String(err)}']], run: (x) => uncaughtSink(x as Uncaught, 'exception'), says: SAYS_UNCAUGHT },
      { name: 'T570: the uncaught line adds the last 10 characters of the message', file: 'main/uncaught.js', edits: [[/'\[main\] uncaught exception'/, "'[main] uncaught exception' + (err instanceof Error ? ' ' + err.message.slice(-10) : '')"]], run: (x) => uncaughtSink(x as Uncaught, 'exception'), says: SAYS_UNCAUGHT },
      { name: 'T570: the rejection line logs the reason whole', file: 'main/uncaught.js', edits: [[/\(0, ipcerror_1\.logFailed\)\('\[main\] unhandled promise rejection', reason\)/, "console.warn('[main] unhandled promise rejection', String(reason instanceof Error ? reason.stack : reason))"]], run: (x) => uncaughtSink(x as Uncaught, 'rejection'), says: SAYS_REJECTION },
      { name: 'T570: the rejection line adds the last 10 characters of the reason', file: 'main/uncaught.js', edits: [[/'\[main\] unhandled promise rejection'/, "'[main] unhandled promise rejection' + (reason instanceof Error ? ' ' + reason.message.slice(-10) : '')"]], run: (x) => uncaughtSink(x as Uncaught, 'rejection'), says: SAYS_REJECTION },
      { name: 'T570: the uncaught exception is swallowed silently (no box)', file: 'main/uncaught.js', edits: [[/d\.showErrorBox\(/, 'void (']], run: (x) => uncaughtSink(x as Uncaught, 'exception'), says: 'uncaught exception: the error box is shown for each exception (not swallowed)' },
      { name: 'the crash marker keeps what it is given', file: 'main/crashmarker.js', edits: [[/this\.busy = cleanBusy\(list\);/, 'this.busy = list;'], [/busy: cleanBusy\(m\.busy\) \}\)/, 'busy: m.busy })']], run: (x) => { const d = path.join(root, 'crash-mutant'); fs.mkdirSync(d); crashSink(x as Crash, d); }, says: SAYS_CRASH },
    ];
    for (const m of mutants) { killed(m); n++; }
    console.log(`marker-logs: ${n} checks passed (${mutants.length} mutants killed at their sink's own assert)`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main();
