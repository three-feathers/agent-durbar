/**
 * Spec 095 T016 (US4, SC-003): the scan over a GENERATED corpus of more than 40 MB of fake Claude Code session files, read with the real
 * streamed reader (`claudeStream.ts`) and the real shown-text maker, on a fake clock (showing costs 1 ms per 1 000 characters, every clock read
 * 0.2 ms). Checks: the longest slice between yields stays under 50 ms of that clock; a cancel lands within one slice; the live heap (after
 * a forced GC) stays under 64 MB above the start, also while the 45 MB file is read, so the file is never held whole; nothing is kept after
 * the scan (and the process's peak resident memory grows less than 64 MB, which a synchronous whole-file read would break). Part of `npm run test:convsearch`. No credits, no network; the temp folder is removed at the end.
 */
import './safetext-shared'; // the compiled hidden-character module for safetext.js (spec 084 FR-033)
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as v8 from 'v8';
import * as vm from 'vm';
import { SEARCH_HISTORY_LIMITS } from '../src/adapters/history';
import { claudeProjectSlug } from '../src/adapters/claudeHistory';
import { readClaudeHistoryStream } from '../src/adapters/claudeStream';
import { createShown } from '../src/main/convshown';
import type { Shown, ShownLibs } from '../src/main/convshown';
import { rendererScript, startScan } from '../src/main/convsearch';
import type { PlanSession, ScanBatch, ScanDeps, SessionSearchApi } from '../src/main/convsearch';

process.exitCode = 1;
v8.setFlagsFromString('--expose-gc');
const gc = vm.runInNewContext('gc') as () => void;
const ROOT = ((): string => {
  for (let d = __dirname; ; d = path.dirname(d)) {
    if (fs.existsSync(path.join(d, 'package.json')) && fs.existsSync(path.join(d, 'src', 'renderer'))) return d;
    if (path.dirname(d) === d) throw new Error('repo root not found');
  }
})();
const S = rendererScript<SessionSearchApi>('sessionsearch.js', path.join(ROOT, 'src', 'main'));
const SHOWN = createShown(rendererScript<ShownLibs>('mdplain.js', path.join(ROOT, 'src', 'main')));
/** 600 held values: a 20,000-character message is over its work budget with them (`shownWork`). */
const HELD = Array.from({ length: 600 }, (_, i) => `held-value-${String(i).padStart(4, '0')}-abc`);
const GHP = 'gh' + 'p_' + 'Qw3Er4Ty5Ui6Op7As8Df9Gh0Jk1Lz2Xc3Vb4Nm';

const CFG = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-095-corpus-'));
const WS = path.join(CFG, 'work folder');
const dir = path.join(CFG, 'projects', claudeProjectSlug(WS));
fs.mkdirSync(dir, { recursive: true });
const J = JSON.stringify;
const id = (i: number): string => `95000000-0000-4000-8000-${String(i).padStart(12, '0')}`;
const line = (type: 'user' | 'assistant', content: unknown): string => J({ type, cwd: WS, timestamp: '2026-10-19T10:00:00.000Z', message: { role: type, content } });

/** The corpus: one 45 MB file of mostly tool output (a few prompts and replies), and 24 files of about 0.5 MB of text messages. */
function write(): { bytes: number; sessions: PlanSession[]; needles: Set<string> } {
  let bytes = 0;
  const sessions: PlanSession[] = [];
  const needles = new Set<string>();
  const big = fs.openSync(path.join(dir, `${id(0)}.jsonl`), 'w');
  const chunk = 'tool output line with words '.repeat(2300); // about 64 KB
  bytes += fs.writeSync(big, line('user', 'please look at the needle in the big log') + '\n');
  for (let k = 0; bytes < 45 * 1024 * 1024; k++) {
    bytes += fs.writeSync(big, line('assistant', [{ type: 'tool_use', id: `t${k}`, name: 'Bash', input: { command: 'cat log' } }]) + '\n');
    bytes += fs.writeSync(big, line('user', [{ type: 'tool_result', tool_use_id: `t${k}`, content: 'needle ' + chunk }]) + '\n');
    if (k % 100 === 0) bytes += fs.writeSync(big, line('assistant', [{ type: 'text', text: `reply ${k} about the needle and ${GHP} nearby` }]) + '\n');
  }
  fs.closeSync(big);
  sessions.push({ adapter: 'claude', app: 'Claude Code', folderKey: WS, folderName: 'work folder', sessionId: id(0), group: 'earlier', title: 'Big log', time: 100, content: 'read' });
  needles.add(id(0));
  for (let i = 1; i <= 24; i++) {
    const out: string[] = [];
    for (let k = 0; k < 250; k++) {
      const pad = 'some ordinary words of a long conversation about code '.repeat(36);
      const hit = i % 3 === 0 && k === 200 ? ` the needle is here, see /home/someone/x and x**${GHP}** ` : '';
      out.push(line(k % 2 ? 'assistant' : 'user', k % 2 ? [{ type: 'text', text: pad + hit }] : pad + hit));
    }
    const text = out.join('\n') + '\n';
    bytes += Buffer.byteLength(text);
    fs.writeFileSync(path.join(dir, `${id(i)}.jsonl`), text);
    sessions.push({ adapter: 'claude', app: 'Claude Code', folderKey: WS, folderName: 'work folder', sessionId: id(i), group: 'earlier', title: `Session ${i}`, time: 100 - i, content: 'read' });
    if (i % 3 === 0) needles.add(id(i));
  }
  // review finding 4 (spec 120 T560 slice 2): a session held with many values (see `HELD`), 20 000-character messages with a token every 46 characters (shown as sent) and one plain match
  const tok = (k: number): string => 'gh' + 'p_' + (String(k).padStart(6, '0') + 'a1B2c3D4e5F6g7H8i9J0k1L2m3N4o5P6').slice(0, 36);
  const dense: string[] = [];
  for (let k = 0; k < 6; k++) {
    let t = '**x** ';
    for (let i = 0; t.length < 19_900; i++) t += '**' + tok(i + k * 1000) + '** needle '; // every token next to a mark: the costly case
    dense.push(line('assistant', [{ type: 'text', text: t.slice(0, 19_990) }]));
  }
  dense.push(line('user', 'and the needle once in plain words'));
  const dtext = dense.join('\n') + '\n';
  bytes += Buffer.byteLength(dtext);
  fs.writeFileSync(path.join(dir, `${id(99)}.jsonl`), dtext);
  sessions.push({ adapter: 'claude', app: 'Claude Code', folderKey: WS, folderName: 'work folder', sessionId: id(99), group: 'earlier', title: 'Dense', time: 1, content: 'read' });
  needles.add(id(99));
  return { bytes, sessions, needles };
}

interface Run { slices: number[]; real: number[]; batches: ScanBatch[]; peak: number; clock: { t: number }; deps: ScanDeps; reads: number }
function harness(base: number, onYield?: (n: number) => void): Run {
  const clock = { t: 0 };
  const r: Run = { slices: [], real: [], batches: [], peak: 0, clock, deps: undefined as unknown as ScanDeps, reads: 0 };
  let last = 0;
  let lastReal = process.hrtime.bigint();
  let yields = 0;
  const sample = (): void => { gc(); r.peak = Math.max(r.peak, process.memoryUsage().heapUsed - base); };
  const shown: Shown = {
    text: (raw, v, b, c, m) => { clock.t += raw.length / 1000; return SHOWN.text(raw, v, b, c, m); },
    last: (t, v, then, cut) => SHOWN.last(t, v, then, cut),
    lastFor: (v, then, m) => SHOWN.lastFor(v, then, m),
  };
  r.deps = {
    now: () => (clock.t += 0.2),
    yieldNow: async () => {
      r.slices.push(clock.t - last);
      r.real.push(Number(process.hrtime.bigint() - lastReal) / 1e6);
      if (++yields % 25 === 0) sample();
      onYield?.(yields);
      await new Promise<void>((res) => setImmediate(res));
      last = clock.t;
      lastReal = process.hrtime.bigint();
    },
    sleep: async (ms) => { clock.t += ms; last = clock.t; },
    read: async (s, stop) => {
      r.reads++;
      // live heap sampled WHILE the file streams in: the 45 MB file must never be held whole
      const timer = setInterval(sample, 40);
      try {
        const res = await readClaudeHistoryStream(s.sessionId, WS, SEARCH_HISTORY_LIMITS, path.join(CFG), { stop });
        return res.ok ? { ok: true, items: res.history.items } : res;
      } finally {
        clearInterval(timer);
        sample();
        last = clock.t;
        lastReal = process.hrtime.bigint();
      }
    },
    values: (s) => (s.sessionId === id(99) ? HELD : []),
    shown,
    search: S,
    emit: (b) => r.batches.push(JSON.parse(JSON.stringify(b)) as ScanBatch),
  };
  return r;
}

async function main(): Promise<void> {
  const { bytes, sessions, needles } = write();
  assert.ok(bytes > 40 * 1024 * 1024, `a corpus over 40 MB (${(bytes / 1048576).toFixed(1)} MB)`);
  gc();
  const base = process.memoryUsage().heapUsed;
  const rss0 = process.resourceUsage().maxRSS; // KB, the process's peak so far (a synchronous whole-file read would raise it; the heap sampler cannot run during one)

  // the whole scan
  const r = harness(base);
  const end = await startScan({ sessions, platform: process.platform }, 'needle', r.deps).done;
  const rssGrowth = (process.resourceUsage().maxRSS - rss0) * 1024;
  assert.ok(rssGrowth < 64 * 1024 * 1024, `peak resident memory grew ${(rssGrowth / 1048576).toFixed(1)} MB during the scan, under 64 MB`);
  const hits = r.batches.flatMap((b) => b.hits);
  assert.deepStrictEqual(new Set(hits.map((h) => h.sessionId)), needles, 'every session with the word, and only those');
  assert.ok(!end.cancelled && !end.failed && end.progress.done === sessions.length);
  const longest = Math.max(...r.slices);
  assert.ok(r.slices.length > 20, `it yields (${r.slices.length} slices)`);
  assert.ok(longest < 50, `longest slice ${longest.toFixed(1)} ms of the fake clock, under 50`);
  // review finding 4: the dense messages stop at the per-message work budget (many held values) (counted, nothing shown), so no slice blocks the loop for
  // long on a real clock either. An absolute ceiling, generous for a slow CI machine (here: about 40 ms; unbounded, one message took 75-260 ms).
  assert.ok(end.notes.bounded >= 6, `the dense messages are counted (${end.notes.bounded})`);
  const longestReal = Math.max(...r.real);
  assert.ok(longestReal < 250, `longest real slice ${longestReal.toFixed(1)} ms, under 250`);
  assert.ok(r.peak < 64 * 1024 * 1024, `live heap at most ${(r.peak / 1048576).toFixed(1)} MB above the start, under 64 MB`);
  assert.ok(hits.some((h) => h.excerpts.some((e) => e.text.includes('Qw3Er4Ty'))), 'a token that is not held is shown as sent');
  const big = hits.find((h) => h.sessionId === id(0))!;
  assert.ok(big.excerpts.every((e) => !e.text.includes('tool output line')), 'the big file\'s tool output is never searched');

  // nothing kept: after the scan the heap is back near the start (the hits hold excerpts only)
  r.batches.length = 0;
  gc();
  const after = process.memoryUsage().heapUsed - base;
  assert.ok(after < 16 * 1024 * 1024, `nothing kept after the scan (${(after / 1048576).toFixed(1)} MB above the start)`);

  // cancelled within one slice: cancel at the 3rd yield, then no new read and the scan ends within 50 ms of the fake clock
  let handle: { cancel(): void } | undefined;
  let at = -1;
  let readsAt = -1;
  const c = harness(base, (n) => { if (n === 3) { at = c.clock.t; readsAt = c.reads; handle!.cancel(); } });
  const scan = startScan({ sessions, platform: process.platform }, 'needle', c.deps);
  handle = scan;
  const ce = await scan.done;
  assert.ok(ce.cancelled && at >= 0, 'cancelled');
  assert.strictEqual(c.reads, readsAt, 'no read starts after the cancel');
  assert.ok(c.clock.t - at < 50, `ended ${(c.clock.t - at).toFixed(1)} ms of the fake clock after the cancel`);

  console.log(`convsearch corpus: ${(bytes / 1048576).toFixed(1)} MB, ${r.slices.length} slices, longest ${longest.toFixed(1)} ms (fake clock), ${Math.max(...r.real).toFixed(1)} ms (real), peak live heap ${(r.peak / 1048576).toFixed(1)} MB above start, peak RSS +${(rssGrowth / 1048576).toFixed(1)} MB`);
  console.log('convsearch corpus tests passed');
  process.exitCode = 0;
}
main()
  .catch((e) => { console.error(e); process.exitCode = 1; })
  .finally(() => fs.rmSync(CFG, { recursive: true, force: true }));
