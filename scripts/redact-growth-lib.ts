/** The timing helpers of the redact suites (spec 041 T068, #684; moved here by spec 012 T137). */
import * as assert from 'assert';
import { Worker } from 'worker_threads';

// CPU time of f in ms (user + system of this process), not wall time: it does not grow when other processes take the CPU, so the
// timing checks below hold on a loaded machine or runner (spec 041 `## Changes` 2026-10-22, T068). It still counts every step the
// masking takes, so super-linear (ReDoS-style) growth fails as before. CPU time does not see a blocking wait (Atomics.wait, a sync
// sleep, execSync, sync I/O), so wall time gets a loose backstop of 10x the check's CPU limit `capMs`: load cannot reach it, a long
// wait does. A wait shorter than that still passes (the accepted limit; spec 041 `## Changes` 2026-10-22, review of PR #527).
// `probe` is for the self-test of the backstop (issue #1853): a fake CPU reading and a fake clock, so the test needs no real work or wait.
// `cpuCap` (issue #1853, review of #1855): when given, the CPU time is compared with its limit FIRST, so a real n^2 fails at its CPU cap with that text and not 10x later as "a blocking wait"; the wall backstop second, so a wait with little CPU still fails there.
export type CpuProbe = { usage?: (prev?: NodeJS.CpuUsage) => NodeJS.CpuUsage; hr?: () => bigint };
export const judgeCpu = (cpu: number, wall: number, backstopCapMs: number, cpuCap?: { limit: number; label: string }): void => {
  if (cpuCap) assert.ok(cpu < cpuCap.limit, `${cpuCap.label}: ${cpu.toFixed(0)} ms CPU, limit ${cpuCap.limit} ms`);
  assert.ok(wall < 10 * backstopCapMs, `wall-time backstop: ${wall.toFixed(1)} ms wall for ${cpu.toFixed(1)} ms CPU, limit ${10 * backstopCapMs} ms (a blocking wait in the timed code?)`);
};
export const cpuMs = (f: () => void, capMs: number, probe: CpuProbe & { cpuCap?: { limit: number; label: string } } = {}): number => {
  const usage = probe.usage ?? process.cpuUsage, hr = probe.hr ?? process.hrtime.bigint;
  const w = hr();
  const c = usage();
  f();
  const d = usage(c);
  const cpu = (d.user + d.system) / 1000;
  const wall = Number(hr() - w) / 1e6;
  judgeCpu(cpu, wall, capMs, probe.cpuCap);
  return cpu;
};

// Adversarial cases (sections 9 and 14e R12): no fixed millisecond limit, because a loaded machine pushes a linear rule past any one (#684, like
// #657 and #668). Each case runs on the full input and, in the same run, on a baseline of the same shape (1/16 of it: the shapes repeat, so a
// prefix has the same shape); the best CPU time of up to 3 tries each is compared. For 16x the input, linear growth is a ratio of about 16
// (13-20 seen on this code, also under load), n log n about 30, n^1.5 about 64, quadratic about 256 (65-88 measured, because of the floor
// and the fixed costs). The limit is 40: growth up to about n log n passes, n^1.5 and quadratic fail, with at least 60% between the limit and
// the nearest failing mutant (a 4x factor with a limit of 12 left only 5-12% and linear code under load reached 8.6 of it). The floor
// (`floorMs`) is far above timer steps and CI load but still under what a quadratic rule costs on these inputs. Two backstops for
// catastrophic slowness only: 10 s of CPU and 10 s of wall time (the original wall limit of section 9; a blocking wait in the timed code
// shows there, CPU time does not see it). A try that passes stops the loop, so the common case costs one pair of runs. `run` times one input
// in a worker and gives its CPU and wall time in ms.
const FACTOR = 16;
const MAX_RATIO = 40;
export const MAX_GROWTH_RATIO = MAX_RATIO; // printed next to the worst ratio of every part (issue #2097)
// CPU timers tick in about 15.6 ms on Windows (as in test-browserurl), so a fast 1/16 baseline can read 0: never divide by less than one tick there
export const minBaseMsFor = (platform: NodeJS.Platform): number => platform === 'win32' ? 16 : 2;
const MIN_BASE_MS = minBaseMsFor(process.platform);
export const worstGrowth = { ratio: 0, label: '' }; // the highest full/baseline ratio seen, printed at the end
/** The readings of a one-run growth baseline whose lowest is kept (`assertLinearGrowth`'s `baseMinOf`, issue #1848). */
export const BASE_MIN_OF = 4;
/** The runs of `timing(reps)` (the CPU ms of `reps` runs in one timing), doubled from `start` until one timing reads at least `minMs` or the runs reach `maxReps` (issue #1836's
 * repetition floor; shared by `assertWithinYardstick` and, since issue #1848, the growth baselines of `assertLinearGrowth`). `leap` (the growth baselines, where each timing is
 * a new worker): the next runs are the power of two the last reading says reaches the floor, at least double, so most baselines take one more timing, not three or four. */
export const repsToFloor = (timing: (reps: number) => number, minMs: number, maxReps: number, start = 1, leap = false): { reps: number; ms: number } => {
  let reps = start;
  let ms = timing(reps);
  while (ms < minMs && reps < maxReps) {
    const want = leap && ms > 0 ? 2 ** Math.ceil(Math.log2((reps * minMs) / ms)) : 0;
    reps = Math.min(Math.max(reps * 2, want), maxReps);
    ms = timing(reps);
  }
  return { reps, ms };
};
// `reps` (default 1, so the other callers are unchanged): the baseline is timed as `run(small, reps)`, and `run` must then repeat the work `reps`
// times inside one timing and give the mean per run, so a baseline of a few ms is read well above the Windows timer tick (a tick-sized baseline
// caps the ratio near 15 and hides a quadratic rule that stays under the floor).
// `baseline`: when a prefix is not the same shape (a run with a different tail), the caller builds the 1/16 input itself.
// `retryReps` (default `reps`, so the other callers are unchanged): the baseline repeats of the second and third tries. A caller whose first try times one run (cheap) passes
// 16, so a try that failed on a one-step baseline (Windows: 15.0 ms for 62,500 characters, PR 1510) measures the baseline again well above the step; that mean replaces the first reading.
// `baseFloorMs` (issue #1848; off by default, so the other callers are unchanged): the baseline's runs grow, up to `FACTOR` (the characters of the full input), until one
// timing reads at least that floor, as `assertWithinYardstick` does for its yardstick (`repsToFloor`). A one-run baseline of a few ms reads a few timer steps
// (1 ms on Linux); the adversarial `url` ratio read 39.1 (limit 40) once on a loaded machine with linear code and the same work, a cause not proven (not reproduced).
// `baseMinOf` (issue #1848, review of PR 1856: on a slower host the 1/16 baseline read 26-42 ms, so the floor never engaged and one reading varied 1.6x): `run` times
// the baseline that many times in one worker and gives the lowest reading, before and inside the floor loop and on the retries (`BASE_MIN_OF`). A lower baseline reads a higher
// ratio, so the check is never looser; the full input is timed as before. `run` gets it as its third argument.
// `fullMinOf` (issue #2097; off by default): the full input is read that many times in one worker and the lowest kept, as `baseMinOf` does for the baseline. A fresh worker's first run of a large input reads about 1.4 times a warm one (heap growth), so linear code read ratios of 20-24 of 40; the lowest of 2 reads about 16-18.
// `minBaseMs` (default `MIN_BASE_MS`, the real platform's): the base floor a baseline is never read under; a fake-timer self-test passes it, so it reads no real platform.
// Returns the figures of the deciding try: `baseReps` is the runs in the last baseline timing.
export const assertLinearGrowth = (label: string, run: (input: string, reps?: number, minOf?: number) => { cpu: number; wall: number }, input: string, floorMs = 100, reps = 1, baseline?: string, retryReps = reps, opts: { baseFloorMs?: number; baseMinOf?: number; minBaseMs?: number; fullMinOf?: number } = {}): { full: number; base: number; ratio: number; baseReps: number } => {
  const small = baseline ?? input.slice(0, Math.ceil(input.length / FACTOR));
  const minBase = opts.minBaseMs ?? MIN_BASE_MS; // the self-test pins it (review of PR 1856, as of PR 1844): no fake case reads the real platform
  let full = Infinity;
  let base = Infinity;
  let wall = 0;
  let baseReps = reps;
  for (let i = 0; i < 3; i++) {
    const r = i === 0 ? reps : retryReps;
    if (i === 1 && r !== reps) base = Infinity; // a mean of more runs replaces a reading that may be one timer step
    const f = run(input, undefined, opts.fullMinOf);
    wall = Math.max(wall, f.wall);
    full = Math.min(full, f.cpu);
    const floor = opts.baseFloorMs;
    // the first runs are a guess from the full input's reading (a linear baseline costs about 1/16 of it), so a linear case takes one baseline timing; the floor loop corrects a wrong guess
    const guess = floor === undefined ? r : Math.min(Math.max(r, FACTOR), Math.max(r, 2 ** Math.ceil(Math.log2(Math.max(1, (floor * FACTOR) / Math.max(f.cpu, 1e-3))))));
    const minOf = opts.baseMinOf;
    const b = floor === undefined ? { reps: r, ms: run(small, r, minOf).cpu * r } : repsToFloor((n) => run(small, n, minOf).cpu * n, floor, Math.max(r, FACTOR), guess, true);
    baseReps = b.reps;
    base = Math.min(base, b.ms / b.reps);
    if (full < Math.max(floorMs, Math.max(base, minBase) * MAX_RATIO)) break;
  }
  if (full / Math.max(base, minBase) > worstGrowth.ratio && full >= floorMs) Object.assign(worstGrowth, { ratio: full / Math.max(base, minBase), label });
  assert.ok(full < 10_000, `${label}: ${full.toFixed(1)} ms CPU, backstop 10000 ms (catastrophic)`);
  assert.ok(wall < 10_000, `${label}: wall-time backstop: ${wall.toFixed(1)} ms wall for ${full.toFixed(1)} ms CPU, limit 10000 ms (a blocking wait?)`);
  assert.ok(full < Math.max(floorMs, Math.max(base, minBase) * MAX_RATIO), `${label}: ${full.toFixed(1)} ms CPU for ${input.length} chars, ${base.toFixed(1)} ms for ${small.length} chars (ratio ${(full / Math.max(base, minBase)).toFixed(1)}, limit ${MAX_RATIO} for ${FACTOR}x input: linear is about ${FACTOR}, n log n about 30, quadratic over 65; floor ${floorMs} ms)`);
  return { full, base, ratio: full / Math.max(base, minBase), baseReps };
};
// One worker run of `code` (a worker script that writes CPU and wall ms into shared memory like the ones below): a worker that does not answer
// in `waitMs` is stopped and the case retried once. The test stays synchronous (Atomics).
export const workerRun = (label: string, code: string, data: Record<string, unknown>, waitMs: number): { cpu: number; wall: number } => {
  let why = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const sab = new SharedArrayBuffer(24);
    const flag = new Int32Array(sab, 0, 1);
    const worker = new Worker(code, { eval: true, workerData: { ...data, sab } });
    const waited = Atomics.wait(flag, 0, 0, waitMs);
    void worker.terminate();
    if (waited === 'timed-out') { why = `no answer in ${waitMs / 1000} s`; continue; }
    assert.strictEqual(Atomics.load(flag, 0), 1, `${label}: threw in the worker`);
    const [cpu, wall] = new Float64Array(sab, 8, 2);
    return { cpu, wall };
  }
  throw new assert.AssertionError({ message: `${label}: worker hung twice (${why})` });
};

/**
 * `cpuMs` for this thread alone where Node has it (the adversarial workers read it too): process CPU also counts the collector's helper threads, which do not belong to the code being timed (spec 012 T138).
 */
const threadCpuMs = (f: () => void, capMs: number): number => {
  const tc = (process as unknown as { threadCpuUsage?: (prev?: NodeJS.CpuUsage) => NodeJS.CpuUsage }).threadCpuUsage;
  if (typeof tc !== 'function') return cpuMs(f, capMs);
  const w = process.hrtime.bigint();
  const c = tc.call(process);
  f();
  const d = tc.call(process, c);
  const wall = Number(process.hrtime.bigint() - w) / 1e6;
  assert.ok(wall < 10 * capMs, `wall-time backstop: ${wall.toFixed(1)} ms wall, limit ${10 * capMs} ms (a blocking wait in the timed code?)`);
  return (d.user + d.system) / 1000;
};

/**
 * The growth of a function on one shape: `make(400k)` against 16 repeats of `make(25k)` in the same run, so both timings cover the same number of characters and neither sits near a timer tick.
 * A plain 50k-against-400k ratio with a limit of 24 failed linear code on Windows (spec 012 T137, review of #1015): 50k read 31 ms where its neighbours read 78 to 156, 2 ticks of 15.6 ms, and the
 * ratio was 24.7. CPU time, so load does not move it; a wall backstop of 10x stays only for a blocking wait (`cpuMs`). A quadratic shape fails fast on the first baseline.
 */
export const assertLinearShape = (label: string, work: (x: string) => void, make: (n: number) => string, big = 400_000): void => {
  const small = make(Math.ceil(big / FACTOR));
  const once = threadCpuMs(() => work(small), 3000);
  assert.ok(once < 3000, `${label}: ${once.toFixed(0)} ms CPU at ${small.length} characters (quadratic?)`);
  const run = (x: string, reps = 1): { cpu: number; wall: number } => ({ cpu: threadCpuMs(() => { for (let i = 0; i < reps; i++) work(x); }, 8000) / reps, wall: 0 });
  assertLinearGrowth(label, run, make(big), 100, FACTOR, small);
};

/**
 * For what is not about growth (a cut that must come first, a budget, a pass that must not run again): how much the same machine takes, right now, for a known job. Spec 012 T138:
 * a fixed number of milliseconds fails on a slow runner whatever the code does. Best of up to 3 tries of the pair, CPU time, and a try that passes stops the loop.
 * Both sides run `reps` times inside one timing, `reps` doubled until one timing of the yardstick reads at least `YARD_MIN_MS` (issue #1836): a yardstick of one Windows CPU tick
 * (about 15.6 ms) reads the work in whole ticks, so one tick more moved a 2-pass case from under 3x to 3.9x (62 ms against the 16 ms floor). The returned figures are per timing.
 */
export const yardMinMs = (platform: NodeJS.Platform): number => platform === 'win32' ? 8 * 16 : 20;
export const YARD_MIN_MS = yardMinMs(process.platform);
export const YARD_MAX_REPS = 1 << 12;
/** The CPU ms of `reps` runs of `f` in one timing. Injected only by the helper's own self-test (issue #1843), with the floors `minMs` and `minBaseMs`: a fake timer checks the decision logic without real timing or the real platform. */
export type YardTimer = (f: () => void, reps: number) => number;
const realYardTimer: YardTimer = (f, reps) => threadCpuMs(() => { for (let r = 0; r < reps; r++) f(); }, 20_000 * reps);
export const assertWithinYardstick = (label: string, work: () => void, yardstick: () => void, factor: number, opts: { timed?: YardTimer; minMs?: number; minBaseMs?: number } = {}): { cost: number; yard: number; reps: number } => {
  const timed = opts.timed ?? realYardTimer;
  const minMs = opts.minMs ?? YARD_MIN_MS;
  const base = (y: number): number => Math.max(y, opts.minBaseMs ?? MIN_BASE_MS); // the self-test pins it too (review of PR 1844): no fake case reads the real platform
  const first = repsToFloor((n) => timed(yardstick, n), minMs, YARD_MAX_REPS);
  const reps = first.reps;
  let yard = first.ms;
  let cost = Infinity;
  for (let i = 0; i < 3; i++) {
    cost = Math.min(cost, timed(work, reps));
    if (i > 0) yard = Math.min(yard, timed(yardstick, reps));
    if (cost < base(yard) * factor) break;
  }
  assert.ok(yard >= minMs / 2, `${label}: the yardstick read ${yard.toFixed(1)} ms CPU for ${reps} runs, under ${minMs / 2} ms (a few timer ticks): the bound would read the work in whole ticks`);
  assert.ok(cost < base(yard) * factor, `${label}: ${cost.toFixed(1)} ms CPU, ${(cost / base(yard)).toFixed(1)}x the yardstick of ${yard.toFixed(1)} ms in the same run, ${reps} per timing (limit ${factor}x)`);
  return { cost, yard, reps };
};
