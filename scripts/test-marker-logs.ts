/**
 * Spec 120 T550 (slice B), T553, T554 (FR-444, FR-445, FR-450): planted-marker tests for the main-side log sinks that can carry agent
 * text. A marker with a random body, made at run time (no committed shape, no secret format), is fed in as agent output; each sink is
 * read back and must not hold it. `npm run test:marker-logs`. No Electron, no network, no credits.
 *
 *  1. stderr, `failText` (E2): an error (message, stack, cause, own fields), a thrown string or object, a `ShownError`: main's log line
 *     names the place, the class name and a code, never the marker (FR-444);
 *  2. stderr, the save error of held prompts (`persistHeld`, E2): the same rule;
 *  3. the `DURBAR_LOG` sink (E3): one event of every kind with the marker in every text field; the log keeps kinds, ids, phases,
 *     lengths and codes, never the marker (FR-445);
 *  4. the crash marker (`durbar-running.<pid>.json`): a busy entry carrying the marker in extra fields (title, prompt, folder, reply);
 *     the file holds ids only (as today; ids are the agent app's session ids and Durbar's adapter ids, not agent text);
 *  5. one mutant per sink, on a copy of its compiled file: each writes the marker into that sink and must fail at that sink's own
 *     assert text (a kill by a compile error, a missing file or another assert is not a kill).
 *
 * Named exception (FR-444): a test driver's own failure (`DRIVER FAILED`, `DURBAR_DRIVER`) prints its stack; it is inline in main.ts
 * and is not tested here. Slice A (activity.json, schedules.json) has its own test file.
 */
import * as assert from 'assert';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { tmpDir } from './test-tmp';

type IpcErr = typeof import('../src/main/ipcerror');
type Door = typeof import('../src/main/doormigrate');
type DLog = typeof import('../src/main/debuglog');
type Crash = typeof import('../src/main/crashmarker');
type Shown = typeof import('../src/shared/shownerror');

/** The planted value: a random body made now, so no shape is committed and no secret format is named (FR-450, D2). */
const MARKER = 'mk' + randomBytes(12).toString('hex');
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
  const badName = Object.assign(new Error('x'), { name: `Error ${MARKER}` }); // a name that is text, not a class name
  const badCode = Object.assign(new Error('x'), { code: `${MARKER} text` }); // a code that is text, not a code
  const shown = new ShownError(`the agent app refused: ${MARKER}`);
  return [withStack, withCause, withFields, typeErr, badName, badCode, shown, `thrown ${MARKER}`, { message: MARKER, stack: MARKER }, null, undefined, 42];
}

const SAYS_FAILTEXT = 'stderr failText: the main log line holds no planted marker';
function failTextSink(api: IpcErr): void {
  const throws = plantedThrows();
  const lines = captured(() => { for (const t of throws) api.failText(t, '"t:marker"'); });
  assert.strictEqual(lines.length, throws.length, 'stderr failText: one log line per caught value');
  for (const l of lines) assert.ok(!l.includes(MARKER), `${SAYS_FAILTEXT} (got ${JSON.stringify(l.slice(0, 200))})`);
  // what the line does say: the place, the class name, a code
  assert.ok(lines.every((l) => l.includes('"t:marker"')), 'stderr failText: the line names the place');
  assert.ok(lines[3].includes('TypeError'), 'stderr failText: the line names the class');
  assert.ok(lines[2].includes('ECONNRESET'), 'stderr failText: the line names a code');
  assert.ok(lines.every((l) => !l.includes('/home/u') && !l.includes(' at ')), 'stderr failText: no path, no stack frame');
}

const SAYS_HELD = 'stderr held save: the log line holds no planted marker';
function heldSink(api: Door): void {
  const lines = captured(() => {
    for (const t of plantedThrows()) api.persistHeld('/nowhere/durbar-doors.json', { held: Object.create(null), noticed: false }, () => { throw t; });
    api.persistHeld('/nowhere/durbar-doors.json', { held: Object.create(null), noticed: false }, () => { throw Object.assign(new Error(`EACCES: permission denied, open '/home/u/${MARKER}'`), { code: 'EACCES' }); });
  });
  assert.ok(lines.length > 0 && lines.every((l) => l.startsWith('[held] could not save')), 'stderr held save: one fixed line per failed save');
  for (const l of lines) assert.ok(!l.includes(MARKER), `${SAYS_HELD} (got ${JSON.stringify(l.slice(0, 200))})`);
  assert.ok(lines[lines.length - 1].includes('EACCES'), 'stderr held save: the line names the code');
}

/** One event of every kind (adapters/types.ts `AgentEvent`), the marker in every text field the kinds have. */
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
    durationMs: 12, inputTokens: 3, final: true,
  };
}
const SAYS_DLOG = 'DURBAR_LOG sink: no planted marker in the log file';
function durbarLogSink(api: DLog): void {
  const file: string[] = [];
  const log = api.createDurbarLog('/nowhere/events.jsonl', {}, (_f, d) => file.push(d), () => 7);
  KINDS.forEach((k, i) => log.event(plantedEvent(k, i)));
  log.debug('claude: relaunching s-1 for mode ask');
  const text = file.join('');
  assert.strictEqual(file.length, KINDS.length + 1, 'DURBAR_LOG sink: one line per event and debug line');
  assert.ok(!text.includes(MARKER), `${SAYS_DLOG} (first hit near ${JSON.stringify(text.slice(Math.max(0, text.indexOf(MARKER) - 80), text.indexOf(MARKER) + 40))})`);
  // what it keeps: kinds, ids, phases, lengths, codes
  const rows = file.map((l) => JSON.parse(l) as { t: number; event?: Record<string, unknown>; debug?: string });
  KINDS.forEach((k, i) => {
    const e = rows[i].event!;
    assert.strictEqual(e.type, k, `DURBAR_LOG sink: the kind is kept (${k})`);
    assert.strictEqual(e.sessionId, `s-${i}`, 'DURBAR_LOG sink: the session id is kept');
    assert.strictEqual(e.callId, `c-${i}`, 'DURBAR_LOG sink: a call id is kept');
    assert.strictEqual(e.phase, 'start', 'DURBAR_LOG sink: the phase is kept');
    assert.strictEqual(e.durationMs, 12, 'DURBAR_LOG sink: numbers are kept');
    assert.deepStrictEqual(e.text, { chars: `reply ${MARKER}`.length }, 'DURBAR_LOG sink: a text field becomes its length');
  });
  assert.strictEqual(rows[KINDS.length].debug, 'claude: relaunching s-1 for mode ask', 'DURBAR_LOG sink: a debug line of fixed words and ids is kept');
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
  assert.ok(!text.includes(MARKER), `${SAYS_CRASH} (got ${text.slice(0, 200)})`);
  assert.ok(text.includes(okId), 'crash marker: the busy session id is kept');
  m.clear();
}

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
    heldSink(require('../src/main/doormigrate') as Door);
    durbarLogSink(require('../src/main/debuglog') as DLog);
    fs.mkdirSync(path.join(root, 'crash'));
    crashSink(require('../src/main/crashmarker') as Crash, path.join(root, 'crash'));
    let n = 4;
    const mutants: Mutant[] = [
      { name: 'failText logs the stack again', file: 'main/ipcerror.js', edits: [[/\(0, errorfacts_1\.errorFacts\)\(err\)/, 'String(err instanceof Error ? err.stack : JSON.stringify(err))']], run: (x) => failTextSink(x as IpcErr), says: SAYS_FAILTEXT },
      { name: 'the held save logs the message again', file: 'main/doormigrate.js', edits: [[/\(0, ipcerror_1\.logFailed\)\('\[held\] could not save', err\)/, "console.warn('[held] could not save', String(err instanceof Error ? err.message : err))"]], run: (x) => heldSink(x as Door), says: SAYS_HELD },
      { name: 'DURBAR_LOG writes the whole event', file: 'main/debuglog.js', edits: [[/event: eventFacts\(e\)/, 'event: e']], run: (x) => durbarLogSink(x as DLog), says: SAYS_DLOG },
      { name: 'the crash marker keeps what it is given', file: 'main/crashmarker.js', edits: [[/this\.busy = cleanBusy\(list\);/, 'this.busy = list;'], [/busy: cleanBusy\(m\.busy\) \}\)/, 'busy: m.busy })']], run: (x) => { const d = path.join(root, 'crash-mutant'); fs.mkdirSync(d); crashSink(x as Crash, d); }, says: SAYS_CRASH },
    ];
    for (const m of mutants) { killed(m); n++; }
    console.log(`marker-logs: ${n} checks passed (${mutants.length} mutants killed at their sink's own assert)`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main();
