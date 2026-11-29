/*
 * Spec 008 FR-125 (`npm run test:checkparallel`, part of `npm test`): scripts/check-parallel.js measures memory on macOS from
 * vm_stat (free + inactive + speculative pages) and no worker waits for memory forever while it holds a job (issue #670).
 * macOS itself is not run here (the checks use text samples and fakes): read: vm_stat output format.
 */
const assert = require('assert');
const { parseVmStat, darwinAvailable, makeAvailable, waitForMemory, main, jobs } = require('./check-parallel');

/* spec 102 T276 (review of PR #1310): the office checks keep an arcade run: a job with the Real office view AND the retro world. Without
   OFFICE_WORLD the job would quietly be a second Real office run and the arcade would leave CI. */
{
  const arcade = jobs.filter((j) => j.env.OFFICE_VIEW === 'real' && j.env.OFFICE_WORLD === 'retro');
  assert.ok(arcade.length > 0 && arcade.every((j) => /^arcade \d+\/\d+$/.test(j.label)), `an arcade job (OFFICE_VIEW=real, OFFICE_WORLD=retro) is in the office checks: ${JSON.stringify(jobs.map((j) => j.label))}`);
  assert.ok(jobs.filter((j) => /^arcade /.test(j.label)).every((j) => j.env.OFFICE_WORLD === 'retro' && j.env.OFFICE_VIEW === 'real'), 'every arcade job sets both OFFICE_VIEW=real and OFFICE_WORLD=retro');
}

/* spec 097 Changes 2026-11-14 (#1751): the Prehistoric cave is an offered world, so the office checks keep a cave run: the Real office view AND the cave world */
{
  const cave = jobs.filter((j) => j.env.OFFICE_VIEW === 'real' && j.env.OFFICE_WORLD === 'cave');
  assert.ok(cave.length > 0 && cave.every((j) => /^cave \d+\/\d+$/.test(j.label)), `a cave job (OFFICE_VIEW=real, OFFICE_WORLD=cave) is in the office checks: ${JSON.stringify(jobs.map((j) => j.label))}`);
  assert.ok(jobs.filter((j) => /^cave /.test(j.label)).every((j) => j.env.OFFICE_WORLD === 'cave' && j.env.OFFICE_VIEW === 'real'), 'every cave job sets both OFFICE_VIEW=real and OFFICE_WORLD=cave');
}

const SAMPLE_4K = `Mach Virtual Memory Statistics: (page size of 4096 bytes)
Pages free:                               10000.
Pages active:                            900000.
Pages inactive:                           50000.
Pages speculative:                         2000.
Pages throttled:                              0.
Pages wired down:                        300000.
`;
const SAMPLE_16K = SAMPLE_4K.replace('4096', '16384');

assert.strictEqual(parseVmStat(SAMPLE_4K), (10000 + 50000 + 2000) * 4096, 'inactive and speculative count, active and wired do not');
assert.strictEqual(parseVmStat(SAMPLE_16K), (10000 + 50000 + 2000) * 16384, 'Apple silicon: the page size comes from the header');
assert.strictEqual(parseVmStat('Mach Virtual Memory Statistics: (page size of 4096 bytes)\nPages free: lots.\n'), null, 'malformed counts');
assert.strictEqual(parseVmStat('Pages free: 1.\nPages inactive: 1.\nPages speculative: 1.\n'), null, 'no page size header');
assert.strictEqual(parseVmStat(SAMPLE_4K.replace(/Pages inactive:.*\n/, '')), null, 'a missing field is not read as zero');
assert.strictEqual(parseVmStat(''), null, 'empty');
assert.strictEqual(parseVmStat(undefined), null, 'undefined');

assert.strictEqual(darwinAvailable(() => SAMPLE_4K), 62000 * 4096, 'the reading is the parse');
assert.strictEqual(darwinAvailable(() => { throw new Error('ENOENT'); }), null, 'vm_stat missing: null, the caller falls back to freemem');
let call;
darwinAvailable((cmd, args, opts) => { call = { cmd, args, opts }; return SAMPLE_4K; });
assert.ok(call.cmd === 'vm_stat' && Array.isArray(call.args) && call.args.length === 0 && !call.opts.shell && call.opts.timeout > 0, 'no shell, fixed arguments, a timeout');

// a mutant that makes main() hang must fail fast, not hang the suite
let stage = 'start';
setTimeout(() => { console.error(`check-parallel test: timed out after 10 s at "${stage}" (main() never finished)`); process.exit(1); }, 10000).unref();

// available(): every input injected
const MEM = 'MemAvailable:    2048000 kB\n';
const base = { platform: 'linux', readMeminfo: () => MEM, exec: () => { throw new Error('no vm_stat'); }, freemem: () => 111, now: () => 5000 };
assert.strictEqual(makeAvailable(base)(), 2048000 * 1024, 'Linux: MemAvailable');
assert.strictEqual(makeAvailable({ ...base, platform: 'darwin', readMeminfo: () => { throw new Error('ENOENT'); }, exec: () => SAMPLE_16K })(), 62000 * 16384, 'darwin: vm_stat, not freemem');
assert.strictEqual(makeAvailable({ ...base, platform: 'darwin', readMeminfo: () => { throw new Error('ENOENT'); } })(), 111, 'darwin with vm_stat failing: freemem');
assert.strictEqual(makeAvailable({ ...base, platform: 'win32', readMeminfo: () => { throw new Error('ENOENT'); }, exec: () => { throw new Error('must not run'); } })(), 111, 'Windows: freemem, vm_stat not called');
{
  let clock = 5000, mem = 100, reads = 0;
  const av = makeAvailable({ ...base, platform: 'win32', readMeminfo: () => '', freemem: () => { reads++; return mem; }, now: () => clock });
  assert.strictEqual(av(), 100); mem = 200; clock += 900;
  assert.strictEqual(av(), 100, 'within 1 s: the cached reading'); assert.strictEqual(reads, 1);
  clock += 200;
  assert.strictEqual(av(), 200, 'after 1 s: read again'); assert.strictEqual(reads, 2);
}

(async () => {
  // the bound: a fake clock that moves only when the worker sleeps, memory that never comes
  let t = 0, sleeps = 0;
  const fake = { now: () => t, wait: async (ms) => { sleeps++; t += ms; if (sleeps > 1000) throw new Error('waits forever'); } };
  assert.strictEqual(await waitForMemory(() => 100, 1000, 120000, fake), false, 'gives up after the bound');
  assert.ok(t >= 120000 && t < 130000, `gave up at about 120 s of fake time (${t} ms)`);
  // memory that comes in time
  t = 0; let reads = 0;
  assert.strictEqual(await waitForMemory(() => (++reads > 3 ? 2000 : 100), 1000, 120000, fake), true, 'memory came: true');
  assert.strictEqual(await waitForMemory(() => 2000, 1000, 0, fake), true, 'enough memory: no wait even with a zero bound');

  stage = 'main, 4 workers';
  // main: 4 workers under low memory: past the bound nobody starts a second job while one runs, and every job still runs
  // issue #2164: main() reads dist/ (FR-211) unless `build` is injected; without it this scenario returned the job count (6) when another
  // run had no dist/ for a moment, so the scenario passes `build: () => ''` and never reads the machine
  const lowMemory = async (build) => {
    const ran = [], logs = [];
    let now = 0, peak = 0;
    const jobs = [1, 2, 3, 4, 5, 6].map((n) => ({ label: `job ${n}` }));
    const failed = await main({ build, ensure: () => true, runJob: async (j) => { ran.push(j.label); now++; peak = Math.max(peak, now); await new Promise((r) => setTimeout(r, 20)); now--; return 'ok'; },
      available: () => 100 * 1024 * 1024, jobs, workers: 4, log: (l) => logs.push(l), waitMaxMs: 0 });
    assert.strictEqual(failed, 0, `no job failed under low memory (main returned ${failed}: ${logs.join(' | ')})`);
    assert.deepStrictEqual(ran.slice().sort(), jobs.map((j) => j.label), 'every job ran');
    assert.strictEqual(peak, 1, `never more than one job at a time under low memory (peak ${peak})`);
    assert.ok(logs.some((l) => /warn .*100 MB/.test(l)), `a warning with the measured memory (${logs.join(' | ')})`);
  };
  await lowMemory(() => '');
  // mutant (#2164): the scenario with a missing build, as on a box where dist/ is gone for a moment, is killed by the "no job failed" assert
  await assert.rejects(lowMemory(() => 'the build is missing: dist/main/main.js does not exist'), /no job failed under low memory \(main returned 6/, 'mutant: a scenario that reads the build state is killed by its assert');
  // worker 0 never waits for memory, however large the bound: one worker, low memory, a one-hour bound, the job runs at once
  stage = 'main, worker 0';
  const ran0 = [];
  let asked0 = 0; // worker 0 never looks at memory, so it never waits for it: counted by the memory reads, not by elapsed time (#1853)
  // a hang is ended by this file's own 10 s watchdog (stage 'main, worker 0'); the property is `asked0 === 0`
  const failed0 = await main({ build: () => '', ensure: () => true, runJob: async (j) => { ran0.push(j.label); return 'ok'; }, available: () => { asked0++; return 1; }, jobs: [{ label: 'solo' }], workers: 1, log: () => {}, waitMaxMs: 3600 * 1000 });
  assert.ok(failed0 === 0 && ran0.join() === 'solo' && asked0 === 0, `worker 0 ran at once without reading the memory (${asked0} reads)`);
  console.log('check-parallel: vm_stat parse (4 KB and 16 KB pages, malformed, empty) and the bounded memory wait (spec 008 FR-125)');
})().catch((e) => { console.error(e); process.exit(1); });
