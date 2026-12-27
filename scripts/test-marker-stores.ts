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
 *  6. main's wiring, read from the source of `src/main` with comments blanked and line ends normalised (also run on a copy with Windows
 *     line ends): the usage label is the folder name (`a.name`, never `a.title`), the totals get `folderNameOf(a)`, the title sync and the
 *     rename op write nothing, the entry's own name or the person's name, End session adds `dayNumbers(fin)`, the MCP figures get a mark
 *     from the person's own app list (`mcpipc.ts` `persist`); and every writer call into each of the five stores is counted (one usage,
 *     one totals, three session-name, one away-summary and one MCP-figures writer), so a second writer fails; each check has its own
 *     words and each wiring mutant must fail at its own check;
 *  7. one mutant per sink on a copy of its compiled file (or of the module it calls), each writing the marker or a piece of it into that
 *     sink, killed at that sink's own assert.
 * The crash marker (FR-450's other store) is `test:marker-logs`'. `npm run test:marker-stores`. No credits.
 */
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { tmpDir } from './test-tmp';
import { withoutComments } from './marker-scan';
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
  // the toolCall of this list has no tool name: one more "other" call
  const out: Record<string, unknown>[] = EVENT_TYPES.map((type) => ({ type, sessionId: 's1', phase: 'start', ...TEXT, args: ARGS }));
  for (const phase of ['start', 'update', 'complete', 'failed']) {
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c1', tool: 'bash', phase, ...TEXT, args: ARGS });
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c2', tool: 'github-get_issue', mcpServer: 'github', mcpTool: 'get_issue', phase, ...TEXT, args: ARGS });
    out.push({ type: 'toolCall', sessionId: 's1', callId: 'c3', phase, ...TEXT, args: ARGS }); // no tool name: counted as "other"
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
      'builtin:other': { source: 'builtin', server: '', name: 'other', ...c(2, 1) },
    },
    servers: { github: c(1, 1) },
    agents: { 'proj · proj': { ...c(4, 3), tools: { 'builtin:bash': c(1, 1), 'mcp:github/get_issue': c(1, 1), 'builtin:other': c(2, 1) } } },
  }, 'usage file: names and counts only (spec 020 FR-005)');
}

const SAYS_USAGE_NAMES = 'usage file: a name outside the activity log shape is counted under other';
/** Spec 120 T550 (owner decision 2026-12-06, option 2): the usage file keeps only names in the activity log's shape (`[A-Za-z0-9_.-]`, at most 64); any other tool, server or MCP tool name is counted under `other`.
 *  A name that is only name characters (a bare marker) is, by the decided rule, kept: so the marker is planted inside a longer text, after a path, with a space, over 64, or with a hidden character. */
function usageNames(api: Usage, dir: string): void {
  const file = path.join(dir, 'durbar-tool-usage.json');
  const s = new api.UsageStore(file, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined });
  const label = agentLabel('proj', '/home/u/proj');
  const planted = [`run ${MARKER}`, `/home/u/${MARKER}`, MARKER + 'x'.repeat(40), `${MARKER.slice(0, 9)}\u200b${MARKER.slice(9)}`, `${MARKER.slice(0, 9)}\u202e${MARKER.slice(9)}`, `${MARKER.slice(0, 9)}\u0007${MARKER.slice(9)}`];
  for (const p of planted) {
    s.record(label, { type: 'toolCall', phase: 'start', tool: p });
    s.record(label, { type: 'toolCall', phase: 'start', tool: 'x', mcpServer: p, mcpTool: 'list' });
    s.record(label, { type: 'toolCall', phase: 'start', tool: 'x', mcpServer: 'srv', mcpTool: p });
  }
  s.record(label, { type: 'toolCall', phase: 'start', tool: 'p'.repeat(64) });
  s.record(label, { type: 'toolCall', phase: 'start', tool: 'q'.repeat(65) });
  s.record(label, { type: 'toolCall', phase: 'start', tool: 'bash' + String.fromCharCode(0xe9) }); // a name with one letter beyond ASCII
  s.record(label, { type: 'toolCall', phase: 'start', tool: '' });
  s.record(label, { type: 'toolCall', phase: 'start', tool: '\u0001\u0002' });
  s.flush();
  const text = read(file);
  // the whole folder, with an exact listing: no leftover temp file, and no file in it holds the marker or a piece of it
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['durbar-tool-usage.json'], `${SAYS_USAGE_NAMES}: the folder holds the usage file and nothing else`);
  for (const f of fs.readdirSync(dir)) assert.ok(!leak(read(path.join(dir, f))), `${SAYS_USAGE_NAMES}: ${f} holds the marker`);
  assert.ok(!leak(text), `${SAYS_USAGE_NAMES} (${leak(text)} in ${text.slice(0, 300)})`);
  const doc = JSON.parse(text) as { tools: Record<string, { calls: number }>; servers: Record<string, { calls: number }> };
  const n = planted.length;
  assert.deepStrictEqual(Object.keys(doc.tools).sort(), ['builtin:other', 'builtin:' + 'p'.repeat(64), 'mcp:other/list', 'mcp:srv/other'].sort(), `${SAYS_USAGE_NAMES}: tool keys`);
  assert.strictEqual(doc.tools['builtin:other'].calls, n + 4, `${SAYS_USAGE_NAMES}: tool names counted under the one word (the 65-character one, bash plus e-acute, an empty one and a control-only one too)`);
  assert.strictEqual(doc.tools['builtin:' + 'p'.repeat(64)].calls, 1, `${SAYS_USAGE_NAMES}: a 64-character plain name is kept`);
  assert.strictEqual(doc.tools['mcp:srv/other'].calls, n, `${SAYS_USAGE_NAMES}: MCP tool names counted under the one word`);
  assert.deepStrictEqual(Object.keys(doc.servers).sort(), ['other', 'srv'], `${SAYS_USAGE_NAMES}: server keys`);
  assert.strictEqual(doc.servers.other.calls, n, `${SAYS_USAGE_NAMES}: server names counted under the one word`);
  // live then load: a second store reading the file holds the same document and does not rewrite it (the live fallback is the same word as the load's)
  const again = new api.UsageStore(file, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined });
  again.load();
  assert.deepStrictEqual(again.view(), s.view(), `${SAYS_USAGE_NAMES}: live and load agree (a second load changes nothing)`);
  assert.strictEqual(read(file), text, `${SAYS_USAGE_NAMES}: the file is not rewritten by a load`);
  // an older file (a long name, a marker-bearing name, a server name) is re-bucketed when read back
  const old = path.join(dir, 'old-tool-usage.json');
  fs.writeFileSync(old, JSON.stringify({ version: 1, since: NOW.toISOString(), tools: { 'builtin:a': { source: 'builtin', server: '', name: MARKER + 'y'.repeat(60), calls: 2, failed: 0 }, 'mcp:b': { source: 'mcp', server: `srv ${MARKER}`, name: 't', calls: 1, failed: 0 } }, servers: { [`srv ${MARKER}`]: { calls: 1, failed: 0 } }, agents: { [label]: { calls: 3, failed: 0, tools: { 'builtin:a': { calls: 2, failed: 0 }, 'mcp:b': { calls: 1, failed: 0 } } } } }));
  const s2 = new api.UsageStore(old, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined });
  s2.load();
  const text2 = JSON.stringify(s2.view());
  assert.ok(!leak(text2), `${SAYS_USAGE_NAMES}: usageLoadKeeps: an older file's names are re-bucketed on load (${leak(text2)})`);
  assert.deepStrictEqual(Object.keys(s2.view().tools).sort(), ['builtin:other', 'mcp:other/t'], `${SAYS_USAGE_NAMES}: usageLoadKeeps: re-bucketed keys`);
  assert.ok(!leak(read(old)), `${SAYS_USAGE_NAMES}: usageLoadKeeps: and the file written back`);
  const v2 = s2.view();
  assert.strictEqual(v2.tools['builtin:other'].calls, 2, `${SAYS_USAGE_NAMES}: usageLoadKeeps: counts kept`);
  assert.deepStrictEqual(v2.agents[label], { calls: 3, failed: 0, tools: { 'builtin:other': { calls: 2, failed: 0 }, 'mcp:other/t': { calls: 1, failed: 0 } } }, `${SAYS_USAGE_NAMES}: usageLoadKeeps: the per-agent map follows its tools to the new keys`);
  assert.deepStrictEqual(fs.readdirSync(dir).sort(), ['durbar-tool-usage.json', 'old-tool-usage.json'], `${SAYS_USAGE_NAMES}: usageLoadKeeps: the folder holds the two files and no temp file`);
  for (const f of fs.readdirSync(dir)) assert.ok(!leak(read(path.join(dir, f))), `${SAYS_USAGE_NAMES}: usageLoadKeeps: ${f} holds the marker`);
  const written = read(old);
  const s3 = new api.UsageStore(old, { now: () => NOW, setTimer: () => 0, clearTimer: () => undefined });
  s3.load();
  assert.deepStrictEqual(s3.view(), v2, `${SAYS_USAGE_NAMES}: a second load of the re-bucketed file changes nothing`);
  assert.strictEqual(read(old), written, `${SAYS_USAGE_NAMES}: and does not rewrite it`);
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
  // main's mark (mcpipc.ts `persist`, pinned in `wiring`): a name from the person's own app list, or nothing; the reported `list` field is never used
  s.set('copilot', servers as never, NOW.getTime(), (x) => (x.name === 'github' ? 'github' : undefined));
  const text = read(file);
  assert.ok(!leak(text), `${SAYS_COSTS} (${leak(text)} in ${text})`);
  assert.deepStrictEqual(JSON.parse(text), { copilot: { github: { tokens: 41_000, source: 'reported', list: 'github', at: NOW.getTime() }, docs: { deferredTokens: 400, source: 'estimated', capped: true, at: NOW.getTime() } } }, 'MCP figures file: names, numbers and times only (spec 100 FR-004)');
}

/**
 * Main's wiring of these stores, read from the source of `src/main` (comments blanked, line ends normalised): the inputs main hands them are
 * the ones the sinks above were fed, and every writer call into each store is counted, so a second writer (or a pinned line that is only a
 * comment) fails. Each check has its own words; each wiring mutant names the check that must kill it.
 */
const SAYS_WIRED = 'wiring: main hands these stores no agent text';
const W = {
  label: 'the usage label is the folder name and base name (agentLabel(a.name, ...))',
  usageLine: 'usage counts a toolCall under usageLabel(a)',
  usageOne: 'one writer of the tool usage in src/main',
  totalsLine: 'the totals get folderKeyOf(a) and folderNameOf(a)',
  totalsOne: 'one writer of the credit totals in src/main',
  syncVia: 'the title sync goes through titleSyncOf',
  syncOwn: "the title sync writes nothing or the entry's own name",
  syncTitle: "the title sync uses the runtime title only as titleSyncOf's input",
  syncTwo: 'the title sync writes a drop and an update only',
  namesThree: 'three session-name writers in src/main (the sync drop and update, the rename op)',
  renameOwn: "the rename op saves the person's name",
  dayLine: 'End session hands the rollup dayNumbers(fin) or minutes',
  dayOne: 'one writer of the away summary in src/main',
  costsLine: 'the MCP figures get the reported servers and a mark from the person\'s own list',
  costsMark: "the MCP figures mark is a name from the person's own list, or nothing",
  costsOne: 'one writer of the MCP figures in src/main',
} as const;
type WiredFiles = Map<string, string>;
/** `src/main`'s .ts files by their path under `src` (`main/main.ts`). */
function mainFiles(): WiredFiles {
  const root = path.join(__dirname, '..', '..', 'src');
  const out: WiredFiles = new Map();
  const walk = (rel: string): void => {
    for (const d of fs.readdirSync(path.join(root, rel), { withFileTypes: true })) {
      const r = `${rel}/${d.name}`;
      if (d.isDirectory()) walk(r);
      else if (d.name.endsWith('.ts')) out.set(r, read(path.join(root, r)));
    }
  };
  walk('main');
  return out;
}
function wiring(files: WiredFiles): void {
  const code = new Map([...files].map(([k, v]) => [k, withoutComments(v.replace(/\r\n/g, '\n'))]));
  const say = (what: string): string => `${SAYS_WIRED}: ${what}`;
  const count = (re: RegExp, only?: string, except?: string): number => {
    let n = 0;
    for (const [k, v] of code) if ((!only || k === only) && k !== except) n += (v.match(new RegExp(re.source, 'g')) ?? []).length;
    return n;
  };
  const m = code.get('main/main.ts') ?? '', g = code.get('main/ipc/agents.ts') ?? '', ipc = code.get('main/mcpipc.ts') ?? '';
  const once = (src: string, re: RegExp, what: string): void => assert.strictEqual((src.match(new RegExp(re.source, 'g')) ?? []).length, 1, say(what));
  once(m, /const usageLabel = \(a: AgentInfo\): string => agentLabel\(a\.name, a\.workspaceFile \? path\.basename\(a\.workspaceFile\)\.replace\([^\n]*\) : a\.cwd\);/, W.label);
  once(m, /usageStore\?\.record\(usageLabel\(a\), e\);/, W.usageLine);
  assert.strictEqual(count(/\b(?:usageStore|getUsageStore)\s*(?:\?\.)?\s*(?:\(\s*\)\s*)?(?:\?\.|\.)\s*record\s*\(/), 1, say(W.usageOne)); // also through the getter (`usageStore()`, `getUsageStore()`; review of #2345 round 2)
  once(m, /usageTotalsStore\?\.record\(folderKeyOf\(a\), folderNameOf\(a\), e\);/, W.totalsLine);
  assert.strictEqual(count(/\b(?:usageTotalsStore|getUsageTotalsStore)\s*(?:\?\.)?\s*(?:\(\s*\)\s*)?(?:\?\.|\.)\s*record\s*\(/), 1, say(W.totalsOne));
  const sync = /function syncSessionName\(a: AgentInfo, title: string\): void \{\n([\s\S]*?)\n\}\n/.exec(m)?.[1] ?? '';
  assert.ok(/const r = titleSyncOf\(entry, title\);/.test(sync), say(W.syncVia));
  assert.ok(/setSessionName\(wsKey\(a\), src, rid, undefined\)/.test(sync) && /setSessionName\(wsKey\(a\), src, rid, r\.entry\.name, \{/.test(sync), say(W.syncOwn));
  assert.strictEqual((sync.match(/setSessionName\(/g) ?? []).length, 2, say(W.syncTwo));
  assert.strictEqual((sync.match(/\btitle\b/g) ?? []).length, 1, say(W.syncTitle));
  once(m, /save: \(id, src, rid, name, flags\) => \{\n\s*const a = agents\.get\(id\);\n\s*return !!a && !!folderStore && folderStore\.setSessionName\(wsKey\(a\), src, rid, name, flags\);/, W.renameOwn);
  assert.strictEqual(count(/\bsetSessionName\s*\(/, undefined, 'main/folders.ts'), 3, say(W.namesThree));
  once(g, /const day = fin \? dayNumbers\(fin\) : elapsed !== undefined \? \{ minutes: Math\.floor\(elapsed \/ 60000\), uncounted: 1 \} : undefined;\n\s*if \(day\) deps\.getSummaryDays\?\.\(\)\?\.add\(day\);/, W.dayLine);
  assert.strictEqual(count(/(?:\bsummaryDays\s*(?:\?\.|\.)|\bgetSummaryDays\s*(?:\?\.)?\s*\(\s*\)\s*(?:\?\.|\.))\s*add\s*\(/), 1, say(W.dayOne));
  once(ipc, /deps\.costs\?\.\(\)\?\.set\(app, servers, at, \(s\) => \{/, W.costsLine);
  const mark = /deps\.costs\?\.\(\)\?\.set\(app, servers, at, \(s\) => \{\n([\s\S]*?)\n\s*\}\);/.exec(ipc)?.[1] ?? '';
  assert.ok(/if \(!list\) return null;/.test(mark) && /const raw = list\.find\(\(n\) => serverKey\(n\) === s\.key\);\n\s*if \(raw === undefined\) return undefined;/.test(mark) && (mark.match(/\breturn\b/g) ?? []).length === 3 && /return cleanName\(raw, \(\) => shownValuesFor\(id\)\) === plain \? plain : undefined;/.test(mark), say(W.costsMark));
  assert.strictEqual(count(/\b(?:mcpCostStore|costs\s*(?:\?\.)?\s*\(\s*\))\s*(?:\?\.|\.)\s*set\s*\(/), 1, say(W.costsOne));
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
  usageNames(require('../src/main/usagestore') as Usage, sub('usage-names'));
  totalsSink(require('../src/main/usagetotalsstore') as Totals, sub('totals'));
  daysSink(days, summ, sub('days'));
  namesSink(folders, names, sub('names'));
  costsSink(require('../src/main/mcpcosts') as Costs, sub('costs'));
  const files = mainFiles();
  wiring(files);
  wiring(new Map([...files].map(([k, v]) => [k, v.replace(/\r?\n/g, '\r\n')]))); // a Windows checkout
  // each wiring mutant: one file's text changed (review of #2345: the five regressions it found are the second half); it must fail at its own check
  const wired: Array<{ what: string; file: string; from: string; to: string; says: string }> = [
    { what: 'the usage label from the session title', file: 'main/main.ts', from: 'agentLabel(a.name, a.workspaceFile', to: 'agentLabel(a.title ?? a.name, a.workspaceFile', says: W.label },
    { what: 'usage counted under the title', file: 'main/main.ts', from: 'usageStore?.record(usageLabel(a), e);', to: "usageStore?.record(usageLabel(a) + (a.title ?? ''), e);", says: W.usageLine },
    { what: 'the totals named by the title', file: 'main/main.ts', from: 'folderKeyOf(a), folderNameOf(a), e)', to: 'folderKeyOf(a), a.title ?? folderNameOf(a), e)', says: W.totalsLine },
    { what: 'the title sync saves the runtime title', file: 'main/main.ts', from: 'rid, r.entry.name, {', to: 'rid, title, {', says: W.syncOwn },
    { what: 'the title sync saves a third time (no title word)', file: 'main/main.ts', from: 'const r = titleSyncOf(entry, title);', to: 'const r = titleSyncOf(entry, title);\n  if (!entry) folderStore.setSessionName(wsKey(a), src, rid, a.alias);', says: W.syncTwo },
    { what: 'the title sync keeps the title elsewhere', file: 'main/main.ts', from: 'const r = titleSyncOf(entry, title);', to: 'const r = titleSyncOf(entry, title);\n  a.alias = a.alias ?? title;', says: W.syncTitle },
    { what: 'the rename op saves the title', file: 'main/main.ts', from: 'folderStore.setSessionName(wsKey(a), src, rid, name, flags);', to: 'folderStore.setSessionName(wsKey(a), src, rid, a.title ?? name, flags);', says: W.renameOwn },
    { what: 'End session adds the summary whole', file: 'main/ipc/agents.ts', from: 'const day = fin ? dayNumbers(fin) :', to: 'const day = fin ? (fin as never) :', says: W.dayLine },
    { what: 'the MCP figures marked with the reported name', file: 'main/mcpipc.ts', from: 'if (raw === undefined) return undefined;', to: 'if (raw === undefined) return s.name;', says: W.costsMark },
    { what: 'the MCP figures get other servers', file: 'main/mcpipc.ts', from: 'deps.costs?.()?.set(app, servers, at, (s) => {', to: 'deps.costs?.()?.set(app, [...servers, ...live(id)], at, (s) => {', says: W.costsLine },
    // review of #2345: the five regressions the single-line pins let through
    { what: 'a second usage record keyed by the title', file: 'main/main.ts', from: 'if (a) usageStore?.record(usageLabel(a), e);', to: 'if (a) usageStore?.record(usageLabel(a), e);\n  if (a && a.title) usageStore?.record(a.title, e);', says: W.usageOne },
    { what: 'a second totals record named by the title', file: 'main/main.ts', from: 'if (a) usageTotalsStore?.record(folderKeyOf(a), folderNameOf(a), e);', to: 'if (a) usageTotalsStore?.record(folderKeyOf(a), folderNameOf(a), e);\n  if (a && a.title) usageTotalsStore?.record(folderKeyOf(a), a.title, e);', says: W.totalsOne },
    { what: 'setSessionName(a.title) outside syncSessionName', file: 'main/main.ts', from: '  a.alias = e.name;', to: '  a.alias = e.name;\n  if (a.title) folderStore?.setSessionName(wsKey(a), srcOf(a), rid, a.title);', says: W.namesThree },
    { what: 'a direct summaryDays.add from main', file: 'main/main.ts', from: '  summaryDays.load();', to: '  summaryDays.load();\n  summaryDays.add({ minutes: 1, note: String(process.title) } as never);', says: W.dayOne },
    { what: 'the pinned usage line commented out, a title-keyed one in its place', file: 'main/main.ts', from: 'if (a) usageStore?.record(usageLabel(a), e);', to: '// if (a) usageStore?.record(usageLabel(a), e);\n  if (a) usageStore?.record(usageLabel({ ...a, name: a.title ?? a.name }), e);', says: W.usageLine },
    // review of #2345 round 2: a second writer through the getter in ipc/usage.ts
    { what: 'a second usage writer through the getter (ipc/usage.ts)', file: 'main/ipc/usage.ts', from: '  const usageTotalsStore = deps.getUsageTotalsStore;', to: "  const usageTotalsStore = deps.getUsageTotalsStore;\n  for (const a of agents.values()) usageStore()?.record(String(a.title), { type: 'toolCall' });", says: W.usageOne },
    { what: 'a second totals writer through the getter (ipc/usage.ts)', file: 'main/ipc/usage.ts', from: '  const usageTotalsStore = deps.getUsageTotalsStore;', to: "  const usageTotalsStore = deps.getUsageTotalsStore;\n  for (const a of agents.values()) deps.getUsageTotalsStore()?.record(a.cwd, String(a.title), { type: 'usage' });", says: W.totalsOne },
    { what: 'a second MCP figures writer', file: 'main/mcpipc.ts', from: '    persist: (id, servers, at) => {', to: '    persist: (id, servers, at) => {\n      deps.costs?.()?.set(String(deps.appOf?.(id)), live(id) as never, at);', says: W.costsOne },
  ];
  for (const w of wired) {
    const real = files.get(w.file) ?? '';
    const n = real.replace(/\r\n/g, '\n').split(w.from).length - 1;
    assert.strictEqual(n, 1, `wiring mutant does not apply once: ${w.what}`);
    let msg = '';
    try { wiring(new Map([...files, [w.file, real.replace(/\r\n/g, '\n').replace(w.from, w.to)]])); } catch (e) { msg = (e as Error).message; }
    assert.ok(msg.includes(`${SAYS_WIRED}: ${w.says}`), `wiring mutant NOT killed at its own check: ${w.what} (want: ${w.says}; got: ${msg || 'no failure'})`);
  }
  const mutants: Mutant[] = [
    { name: 'usageNameLong: the limit back to 120 characters', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/!\(0, toolname_1\.isActivityName\)\(v\)/, '!/^[A-Za-z0-9_.-]{1,120}$/.test(v)']], run: (x) => usageNames(x as Usage, sub('m-usage-names')), says: SAYS_USAGE_NAMES },
    { name: 'usageNameWide: the shape widened to letters beyond ASCII', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/!\(0, toolname_1\.isActivityName\)\(v\)/, '!/^[\\p{L}\\p{N}_.-]{1,64}$/u.test(v)']], run: (x) => usageNames(x as Usage, sub('m-usage-names')), says: SAYS_USAGE_NAMES },
    { name: 'usageNameShapeOff: the shape check removed (only a length cut)', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/!\(0, toolname_1\.isActivityName\)\(v\)/, 'v.length > 120']], run: (x) => usageNames(x as Usage, sub('m-usage-names')), says: SAYS_USAGE_NAMES },
    { name: 'usageLoadKeeps: a file read back is not re-bucketed', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/!\(0, toolname_1\.isActivityName\)\(v\)/, '(!report && !(0, toolname_1.isActivityName)(v))']], run: (x) => usageNames(x as Usage, sub('m-usage-names')), says: SAYS_USAGE_NAMES },
    { name: 'usage: a call is counted under its title too', file: 'main/usagestore.js', edits: [[/recordEvent\)\(this\.doc, label, ev\)/, 'recordEvent)(this.doc, ev && ev.title ? label + " " + ev.title : label, ev)']], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
    { name: 'usage: a call with no tool name is named by its title', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/const n = toolName\(ev\.tool\) \|\| exports\.HIDDEN_TOOL;/, "const n = toolName(ev.tool) || toolName(ev.title) || 'other';"]], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
    { name: 'usage: 10 characters of the command join the tool name', file: 'shared/toolusage.js', via: { file: 'main/usagestore.js', req: '../shared/toolusage' }, edits: [[/const n = toolName\(ev\.tool\) \|\| exports\.HIDDEN_TOOL;/, "const n = (toolName(ev.tool) || 'other') + String((ev.args && ev.args.command) || '').slice(0, 10);"]], run: (x) => usageSink(x as Usage, sub('m-usage')), says: SAYS_USAGE },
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
