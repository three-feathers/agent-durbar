/**
 * Spec 120 FR-450 (T550, stage 1 slice E): the planted-marker tests of the saved-state sinks the earlier slices did not reach. A value
 * made at run time (random lower-case letters, no committed shape, D2) is fed in as each kind of agent output; each store writes its real
 * file to a temp folder and the file is read back. A leak is the whole marker or any 8-letter piece of its body (a cut copy).
 *  1. all-time tool usage (`durbar-tool-usage.json`, `UsageStore`): every normalized event type, the marker in every text field (reply,
 *     thinking, tool arguments and output, a command, a URL, a title, a question, a permission summary, an error, stderr, a pace line);
 *     a tool call's own tool, MCP server and MCP tool names are fixed words, since spec 020 FR-005 keeps names (as FR-443 does for the
 *     activity log), so the tool-name kind is not planted here; the file must be exactly names and counts;
 *  2. credit totals (`durbar-usage-totals.json`, `UsageTotalsStore`): usage events with the marker in every text field; numbers, the
 *     folder's display name and a fingerprint only;
 *  3. the away summary (`durbar-summary-days.json`, `SummaryDays` with `dayNumbers`, as `agents:end` does): a session summary whose error,
 *     reported source and git fields carry the marker; numbers only;
 *  4. session names in `durbar-folders.json` (`FolderStore` with `titleSyncOf`, as main's `syncSessionName`): an agent-chosen session
 *     title for each kind of saved entry (none, Durbar only, pending, in the app); the person's name or nothing, never the title;
 *  5. the MCP figures (`durbar-mcp-costs.json`, `McpCostStore`): reported servers with the marker in every field but the name (a
 *     configured name, kept as FR-446 keeps names); names, numbers and times only;
 *  6. main's wiring, read from the source (CRLF-safe): the usage label is the folder name (`a.name`, never `a.title`), the totals get
 *     `folderNameOf(a)`, the title sync writes only the entry's own name, and End session adds `dayNumbers(fin)`; each pin has a mutant;
 *  7. one mutant per sink on a copy of its compiled file (or of the module it calls), each writing the marker or a piece of it into that
 *     sink, killed at that sink's own assert.
 * The crash marker (FR-450's other store) is `test:marker-logs`'. `npm run test:marker-stores`. No credits.
 */
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { tmpDir } from './test-tmp';
import { EVENT_TYPES } from '../src/adapters/eventguard';
import { agentLabel } from '../src/shared/toolusage';
import type { SessionSummary } from '../src/main/sessionsummary';

type Usage = typeof import('../src/main/usagestore');
type Totals = typeof import('../src/main/usagetotalsstore');
type Days = typeof import('../src/main/summarydays');
type Summ = typeof import('../src/main/sessionsummary');
type Folders = typeof import('../src/main/folders');
type Names = typeof import('../src/main/sessionnames');
type Costs = typeof import('../src/main/mcpcosts');

const MARKER = 'mk' + Array.from({ length: 24 }, () => String.fromCharCode(97 + randomInt(26))).join('');
const PIECES = Array.from({ length: MARKER.length - 9 }, (_, i) => MARKER.slice(i + 2, i + 10));
/** The marker, or an 8-letter piece of its body, in `text`. */
const leak = (text: string): string | undefined => (text.includes(MARKER) ? MARKER : PIECES.find((p) => text.includes(p)));
const NOW = new Date('2026-12-06T10:00:00Z');
const read = (f: string): string => fs.readFileSync(f, 'utf8');

/** Text fields an adapter's event can carry; the marker in each. */
const TEXT = { text: MARKER, title: MARKER, summary: MARKER, output: MARKER, error: MARKER, reason: MARKER, question: MARKER, prompt: MARKER, command: MARKER, url: `https://example.test/${MARKER}`, stderr: MARKER, task: MARKER, detail: MARKER, message: MARKER, intent: MARKER, finalText: `done\nLOOP: next 5 min - ${MARKER}` };
const ARGS = { command: `${MARKER} --flag`, path: `/home/u/${MARKER}.txt`, url: `https://example.test/?q=${MARKER}` };
/** Every event type of the adapters, the marker in every text field; tool calls keep fixed names. */
function plantedEvents(): Record<string, unknown>[] {
  // the toolCall of this list has no tool name: one more "?" call
  const out: Record<string, unknown>[] = EVENT_TYPES.map((type) => ({ type, sessionId: 's1', phase: 'start', ...TEXT, args: ARGS }));
  for (const phase of ['start', 'update', 'complete', 'failed']) {
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase, ...TEXT, args: ARGS });
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c2', tool: 'github-get_issue', mcpServer: 'github', mcpTool: 'get_issue', phase, ...TEXT, args: ARGS });
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c3', phase, ...TEXT, args: ARGS }); // no tool name: counted as "?"
  }
  return out;
}

const SAYS_USAGE = 'usage file: no planted marker in the all-time tool usage';
function usageSink(api: Usage, dir: string): void {
  const file = path.join(dir, 'durbar-tool-usage.json');
  const s = new api.UsageStore(file, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined });
  // main's key: `agentLabel(a.name, cwd)`, the folder's base name (AgentInfo.name), never the session title (pinned in `wiring`)
  const label = agentLabel('proj', '/home/u/proj');
  for (const e of plantedEvents()) s.record(label, e);
  s.flush();
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_USAGE} (${leak(text)} in ${text.slice(0, 300)})`);
  const doc = JSON.parse(text) as Record<string, unknown>;
  const c = (calls: number, failed: number) => ({ calls, failed });
  assert.deepStrictEqual({ ...doc, since: undefined }, {
    version: 1, since: undefined,
    tools: {
      'builtin:bash': { source: 'builtin', server: '', name: 'bash', ...c(1, 1) },
      'mcp:github/get_issue': { source: 'mcp', server: 'github', name: 'get_issue', ...c(1, 1) },
      'builtin:?': { source: 'builtin', server: '', name: '?', ...c(2, 1) },
    },
    servers: { github: c(1, 1) },
    agents: { 'proj · proj': { ...c(4, 3), tools: { 'builtin:bash': c(1, 1), 'mcp:github/get_issue': c(1, 1), 'builtin:?': c(2, 1) } } },
  }, 'usage file: names and counts only (spec 020 FR-005)');
}

const SAYS_TOTALS = 'usage totals file: no planted marker in the credit totals';
function totalsSink(api: Totals, dir: string): void {
  const file = path.join(dir, 'durbar-usage-totals.json');
  const s = new api.UsageTotalsStore(file, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined, platform: 'linux' });
  for (const e of plantedEvents()) s.record('/home/u/proj', 'proj', { ...e, model: MARKER, inputTokens: 10, outputTokens: 5, nanoAiu: 1000 });
  s.flush();
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_TOTALS} (${leak(text)} in ${text.slice(0, 300)})`);
  const folders = (JSON.parse(text) as { folders: Record<string, unknown> }).folders;
  assert.deepStrictEqual(Object.values(folders), [{ name: 'proj', calls: 1, inTokens: 10, outTokens: 5, nano: 1000, unreported: 0 }], 'usage totals file: numbers and the folder name only (spec 011 FR-025)');
  assert.deepStrictEqual(Object.keys(folders), [api.folderFingerprint('/home/u/proj', 'linux')], 'usage totals file: a fingerprint, never the path');
}

const SAYS_DAYS = 'away summary file: no planted marker in the day rollup';
const SAYS_DAYNUM = 'away summary: dayNumbers hands on numbers only';
function daysSink(days: Days, summ: Summ, dir: string): void {
  const file = path.join(dir, 'durbar-summary-days.json');
  const d = new days.SummaryDays(file, () => NOW);
  const sums: SessionSummary[] = [
    { ok: false, error: MARKER },
    { ok: true, ms: 600_000, git: { repo: true, files: 2, added: 10, removed: 3, binary: 0, newFiles: 1, commits: 1, dirtyAtStart: false }, reported: { source: MARKER } as never },
    { ok: true, ms: 120_000, git: { repo: false, unreadable: true }, reported: { source: 'copilot', note: MARKER } as never },
  ];
  for (const sum of sums) {
    const n = summ.dayNumbers(sum);
    assert.ok(!leak(JSON.stringify(n ?? null)), `${SAYS_DAYNUM} (${JSON.stringify(n)})`);
    if (n) d.add({ ...n, title: MARKER, prompt: MARKER } as never); // fields a wrong caller could add
  }
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_DAYS} (${leak(text)} in ${text})`);
  const saved = JSON.parse(text) as { days: Record<string, unknown>[] };
  assert.deepStrictEqual(Object.keys(saved.days[0]).sort(), ['added', 'commits', 'day', 'files', 'minutes', 'removed', 'sessions', 'uncounted'], 'away summary file: the day and its counts only (spec 085 FR-009)');
  assert.ok(Object.entries(saved.days[0]).every(([k, v]) => (k === 'day' ? /^\d{4}-\d{2}-\d{2}$/.test(String(v)) : typeof v === 'number')), `away summary file: every count is a number (${text})`);
}

const SAYS_NAMES = 'folders file: no agent-chosen session title among the saved session names';
const NAME_KINDS = ['none', 'durbar', 'pending', 'inApp', 'inApp-same'] as const;
function namesSink(folders: Folders, names: Names, dir: string): void {
  const file = path.join(dir, 'durbar-folders.json');
  const st = new folders.FolderStore(file);
  st.load();
  const ws = '/home/u/proj';
  st.upsert({ workspace: ws, permMode: 'read-only' } as never);
  const src = 'copilot';
  const ids = NAME_KINDS.map((_, i) => `0b6e1d2c-3f4a-4b5c-8d9e-0a1b2c3d4e5${i}`);
  NAME_KINDS.forEach((k, i) => {
    if (k === 'durbar') assert.ok(st.setSessionName(ws, src, ids[i], 'my name'));
    if (k === 'pending') assert.ok(st.setSessionName(ws, src, ids[i], 'waiting name', { pending: true }));
    if (k === 'inApp') assert.ok(st.setSessionName(ws, src, ids[i], 'app name', { inApp: true }));
    if (k === 'inApp-same') assert.ok(st.setSessionName(ws, src, ids[i], 'same name', { inApp: true }));
  });
  // main's `syncSessionName` (main.ts, pinned in `wiring`): the runtime title goes through `titleSyncOf`; only the entry's own name is written
  NAME_KINDS.forEach((k, i) => {
    const title = k === 'inApp-same' ? 'same name' : `Fix the build ${MARKER}`;
    const r = names.titleSyncOf(st.sessionNameOf(ws, src, ids[i]), title);
    if (r.action === 'drop') st.setSessionName(ws, src, ids[i], undefined);
    else if (r.action === 'update') st.setSessionName(ws, src, ids[i], r.entry.name, { inApp: r.entry.inApp === true, pending: r.entry.pending === true });
  });
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_NAMES} (${leak(text)} in ${text.slice(0, 400)})`);
  assert.deepStrictEqual(st.sessionNames(ws).map((e) => e.name), ['my name', 'waiting name', 'same name'], 'folders file: the person\'s names stay, the app-renamed one is dropped (spec 059 FR-011)');
}

const SAYS_COSTS = 'MCP figures file: no planted marker in the MCP figures';
function costsSink(api: Costs, dir: string): void {
  const file = path.join(dir, 'durbar-mcp-costs.json');
  const s = new api.McpCostStore(file);
  s.load();
  const servers = [
    { name: 'github', tokens: 41_000, tools: 12, source: 'reported', error: MARKER, key: MARKER, note: MARKER, description: MARKER, list: MARKER },
    { name: 'docs', deferredTokens: 400, source: 'estimated', capped: true, error: `list failed: ${MARKER}` },
  ];
  s.set('copilot', servers as never, NOW.getTime(), () => undefined);
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_COSTS} (${leak(text)} in ${text})`);
  assert.deepStrictEqual(JSON.parse(text), { copilot: { github: { tokens: 41_000, source: 'reported', at: NOW.getTime() }, docs: { deferredTokens: 400, source: 'estimated', capped: true, at: NOW.getTime() } } }, 'MCP figures file: names, numbers and times only (spec 100 FR-004)');
}

/** Main's wiring of these stores, read from the source: the inputs main hands them are the ones the sinks above were fed. */
const SAYS_WIRED = 'wiring: main hands these stores no agent text';
function wiring(mainSrc: string, agentsSrc: string): void {
  const m = mainSrc.replace(/\r\n/g, '\n'), g = agentsSrc.replace(/\r\n/g, '\n');
  const once = (src: string, re: RegExp, what: string): void => assert.strictEqual((src.match(new RegExp(re.source, 'g')) ?? []).length, 1, `${SAYS_WIRED}: ${what}`);
  once(m, /const usageLabel = \(a: AgentInfo\): string => agentLabel\(a\.name, a\.workspaceFile \? path\.basename\(a\.workspaceFile\)\.replace\([^\n]*\) : a\.cwd\);/, 'the usage label is the folder name and base name (agentLabel(a.name, ...))');
  once(m, /usageStore\?\.record\(usageLabel\(a\), e\);/, 'usage counts a toolCall under usageLabel(a)');
  once(m, /usageTotalsStore\?\.record\(folderKeyOf\(a\), folderNameOf\(a\), e\);/, 'the totals get folderKeyOf(a) and folderNameOf(a)');
  const sync = /function syncSessionName\(a: AgentInfo, title: string\): void \{\n([\s\S]*?)\n\}\n/.exec(m)?.[1] ?? '';
  assert.ok(/const r = titleSyncOf\(entry, title\);/.test(sync), `${SAYS_WIRED}: the title sync goes through titleSyncOf`);
  assert.strictEqual((sync.match(/\btitle\b/g) ?? []).length, 1, `${SAYS_WIRED}: the title sync uses the runtime title only as titleSyncOf's input`);
  assert.strictEqual((sync.match(/setSessionName\(/g) ?? []).length, 2, `${SAYS_WIRED}: the title sync writes a drop and an update only`);
  assert.ok(/setSessionName\(wsKey\(a\), src, rid, undefined\)/.test(sync) && /setSessionName\(wsKey\(a\), src, rid, r\.entry\.name, \{/.test(sync), `${SAYS_WIRED}: the title sync writes nothing or the entry's own name`);
  once(g, /const day = fin \? dayNumbers\(fin\) : elapsed !== undefined \? \{ minutes: Math\.floor\(elapsed \/ 60000\), uncounted: 1 \} : undefined;/, 'End session hands the rollup dayNumbers(fin) or minutes');
  once(g, /deps\.getSummaryDays\?\.\(\)\?\.add\(day\);/, 'End session adds that day');
  assert.strictEqual((g.match(/getSummaryDays\?\.\(\)\?\.add\(/g) ?? []).length, 1, `${SAYS_WIRED}: one add to the rollup`);
}

/** A mutant: a copy of a compiled module with its sink changed; `via` also copies the store that requires it. `run` must fail with `says`. */
interface Mutant { name: string; file: string; edits: Array<[RegExp, string]>; via?: { file: string; req: string }; run: (mod: unknown) => void; says: string }
function killed(m: Mutant): void {
  const base = path.join(__dirname, '..', 'src');
  const src = path.join(base, m.file);
  let text = read(src);
  for (const [from, to] of m.edits) {
    const next = text.replace(from, to);
    if (next === text) throw new Error(`mutation did not apply: ${m.name} (${String(from)})`);
    text = next;
  }
  const mfile = src.replace(/\.js$/, '.mutant.js');
  const vfile = m.via ? path.join(base, m.via.file).replace(/\.js$/, '.via.js') : undefined;
  fs.writeFileSync(mfile, text);
  try {
    if (m.via && vfile) {
      const vt = read(path.join(base, m.via.file));
      const patched = vt.replace(`require("${m.via.req}")`, `require("${m.via.req}.mutant")`);
      if (patched === vt) throw new Error(`via did not apply: ${m.name}`);
      fs.writeFileSync(vfile, patched);
    }
    const load = vfile ?? mfile;
    delete require.cache[mfile];
    if (vfile) delete require.cache[vfile];
    let msg = '';
    try { m.run(require(load)); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(m.says), `mutant NOT killed by its sink's own assert: ${m.name} (got: ${msg || 'no failure'})`);
  } finally {
    fs.rmSync(mfile, { force: true });
    delete require.cache[mfile];
    if (vfile) { fs.rmSync(vfile, { force: true }); delete require.cache[vfile]; }
  }
}

function main(): void {
  const root = tmpDir('durbar-markerstores-');
  let n = 0;
  const sub = (name: string): string => { const d = path.join(root, `${name}-${n++}`); fs.mkdirSync(d); return d; };
  const days = require('../src/main/summarydays') as Days, summ = require('../src/main/sessionsummary') as Summ;
  const folders = require('../src/main/folders') as Folders, names = require('../src/main/sessionnames') as Names;
  usageSink(require('../src/main/usagestore') as Usage, sub('usage'));
  totalsSink(require('../src/main/usagetotalsstore') as Totals, sub('totals'));
  daysSink(days, summ, sub('days'));
  namesSink(folders, names, sub('names'));
  costsSink(require('../src/main/mcpcosts') as Costs, sub('costs'));
  const srcDir = path.join(__dirname, '..', '..', 'src');
  const mainSrc = read(path.join(srcDir, 'main', 'main.ts')), agentsSrc = read(path.join(srcDir, 'main', 'ipc', 'agents.ts'));
  wiring(mainSrc, agentsSrc);
  wiring(mainSrc.replace(/\r?\n/g, '\r\n'), agentsSrc.replace(/\r?\n/g, '\r\n')); // a Windows checkout
  const wired: Array<[string, string, string]> = [
    ['the usage label from the session title', mainSrc.replace('agentLabel(a.name, a.workspaceFile', 'agentLabel(a.title ?? a.name, a.workspaceFile'), agentsSrc],
    ['usage counted under the title', mainSrc.replace('usageStore?.record(usageLabel(a), e);', 'usageStore?.record(usageLabel(a) + (a.title ?? \'\'), e);'), agentsSrc],
    ['the totals named by the title', mainSrc.replace('folderKeyOf(a), folderNameOf(a), e)', 'folderKeyOf(a), a.title ?? folderNameOf(a), e)'), agentsSrc],
    ['the title sync saves the runtime title', mainSrc.replace('rid, r.entry.name, {', 'rid, title, {'), agentsSrc],
    ['the title sync saves a third time', mainSrc.replace('const r = titleSyncOf(entry, title);', 'const r = titleSyncOf(entry, title);\n  if (!entry) folderStore.setSessionName(wsKey(a), src, rid, title);'), agentsSrc],
    ['End session adds the summary whole', mainSrc, agentsSrc.replace('const day = fin ? dayNumbers(fin) :', 'const day = fin ? (fin as never) :')],
  ];
  for (const [what, ms, as] of wired) {
    assert.ok(ms !== mainSrc || as !== agentsSrc, `wiring mutant does not apply: ${what}`);
    let msg = '';
    try { wiring(ms, as); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(SAYS_WIRED), `wiring mutant NOT killed: ${what} (got: ${msg || 'no failure'})`);
  }
  const mutants: Mutant[] = [
    { name: 'usage: a call is counted under its title too', file: 'main/usagestore.js', edits: [[/recordEvent\)\(this\.doc, label, ev\)/, 'recordEvent)(this.doc, ev && ev.title ? label + " " + ev.title : label, ev)']], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
    { name: 'usage: a call with no tool name is named by its title', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/const n = toolName\(ev\.tool\) \|\| '\?';/, "const n = toolName(ev.tool) || toolName(ev.title) || '?';"]], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
    { name: 'usage: 10 characters of the command join the tool name', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/const n = toolName\(ev\.tool\) \|\| '\?';/, "const n = (toolName(ev.tool) || '?') + String((ev.args && ev.args.command) || '').slice(0, 10);"]], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
    { name: 'totals: the folder named with the model', file: 'main/usagetotalsstore.js', edits: [[/recordUsage\)\(this\.doc, this\.keyFor\(folderKey\), name, ev\)/, 'recordUsage)(this.doc, this.keyFor(folderKey), name + " " + String(ev.model || ""), ev)']], run: (x) => totalsSink(x as Totals, sub('m-totals')), says: SAYS_TOTALS },
    { name: 'totals: a folder keeps the last title (9 letters)', file: 'shared/usagedoc.js', via: { file: 'main/usagetotalsstore.js', req: '../shared/usagedoc' }, edits: [[/f\.calls = Math\.min\(f\.calls \+ 1, MAX_CALLS\);/, 'f.calls = Math.min(f.calls + 1, MAX_CALLS); if (typeof ev.title === "string") f.last = ev.title.slice(0, 11);']], run: (x) => totalsSink(x as Totals, sub('m-totals')), says: SAYS_TOTALS },
    { name: 'away summary: a day keeps what it is given', file: 'main/summarydays.js', edits: [[/e\[k\] = Math\.min\(e\[k\] \+ n\(s\[k\]\), MAX_N\);\n(\s*)this\.save\(\);/, 'e[k] = Math.min(e[k] + n(s[k]), MAX_N);\n$1Object.assign(e, s);\n$1this.save();']], run: (x) => daysSink(x as Days, summ, sub('m-days')), says: SAYS_DAYS },
    { name: 'away summary: dayNumbers hands on the error', file: 'main/sessionsummary.js', edits: [[/if \(!sum\.ok\)\n?\s*return undefined;/, 'if (!sum.ok) return { uncounted: 1, why: sum.error };']], run: (x) => daysSink(days, x as Summ, sub('m-days')), says: SAYS_DAYNUM },
    { name: 'session names: an app rename is followed (the title saved)', file: 'main/sessionnames.js', edits: [[/if \(!next\)\n?\s*return \{ action: 'drop' \};/, "if (!next) return { action: 'update', entry: { ...entry, name: title, inApp: true } };"]], run: (x) => namesSink(folders, x as Names, sub('m-names')), says: SAYS_NAMES },
    { name: 'session names: a waiting name takes the title', file: 'shared/sessionname.js', via: { file: 'main/sessionnames.js', req: '../shared/sessionname' }, edits: [[/if \(title !== entry\.name\)\n?\s*return entry;/, 'if (title !== entry.name) return { src: entry.src, id: entry.id, name: title, inApp: true };']], run: (x) => namesSink(folders, x as Names, sub('m-names')), says: SAYS_NAMES },
    { name: 'MCP figures: an entry keeps the error word', file: 'main/mcpcosts.js', edits: [[/\.\.\.\(o\.capped === true \? \{ capped: true \} : \{\}\),/, '...(o.capped === true ? { capped: true } : {}), ...(typeof o.error === "string" ? { error: o.error } : {}),']], run: (x) => costsSink(x as Costs, sub('m-costs')), says: SAYS_COSTS },
  ];
  for (const m of mutants) killed(m);
  console.log(`marker-stores: 5 sinks and the wiring checked (${mutants.length} sink mutants and ${wired.length} wiring mutants killed at their own assert)`);
}

try {
  main();
} catch (e) {
  console.error(e);
  process.exitCode = 1;
}
