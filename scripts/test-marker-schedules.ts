/**
 * Spec 120 FR-450 (T550), FR-453 (T557): the planted-marker test of `schedules.json`, the loop pace reason (E5). A value invented
 * at run time (random letters, no committed shape) is the agent's reason in its `LOOP: next` and `LOOP: stop` lines; a real
 * `Scheduler` with a fake clock saves through `saveSchedules` to a temp folder and the file is read back after each pass. The window
 * still gets this run's reason from memory (the `loop:pass` push). An old file that holds a reason loses it on the next load and save.
 * `npm run test:marker-schedules`. No credits.
 */
import * as assert from 'assert';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { Scheduler, loadSchedules, loopSupport, saveSchedules } from '../src/main/schedules';
import type { LoopNote, Schedule } from '../src/main/schedules';
import { loopPush } from '../src/main/loopwiring';
import type { LoopPassPush } from '../src/main/loopwiring';

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** D2: a fresh marker per call, random letters only. */
const marker = (): string => 'mrk' + Array.from(crypto.randomBytes(20), (b) => LETTERS[b % 26]).join('');
/** Review of #2332 (R2): the whole marker, or an 8-letter piece of its body from either end (a cut copy). */
const has = (text: string, m: string): boolean => text.includes(m) || text.includes(m.slice(3, 11)) || text.includes(m.slice(-8));
const MIN = 60_000;
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-marker-schedules-'));

async function main(): Promise<void> {
  loopSupport.enabled = true;
  const file = path.join(dir, 'schedules.json');
  let now = 1_000_000_000_000;
  const timers: { at: number; fn: () => void }[] = [];
  const pushes: LoopPassPush[] = [];
  const sch = new Scheduler({ pausedAll: false, schedules: [] }, {
    now: () => now,
    isBusy: () => false,
    hasSession: () => true,
    capUnitOf: () => 'aiu',
    mono: () => now,
    send: async (_f, _p, s) => { if (s.loop) sch.passLive(s.id, s.loop.passes, s.loop.startedAt); return 's1'; },
    setTimer: (ms, fn) => { const t = { at: now + ms, fn }; timers.push(t); return t; },
    clearTimer: (t) => { const i = timers.indexOf(t as never); if (i >= 0) timers.splice(i, 1); },
    save: (doc) => saveSchedules(file, doc),
    loopNote: (s: Schedule, n: LoopNote) => { const p = loopPush(n, s); if (p) pushes.push(p); },
  });
  const advance = async (ms: number): Promise<void> => {
    now += ms;
    for (;;) {
      const due = timers.filter((t) => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!due) return;
      timers.splice(timers.indexOf(due), 1);
      due.fn();
      await new Promise((r) => setImmediate(r));
    }
  };
  sch.start();
  const r = sch.save({ folder: '/w', prompt: 'check CI', target: { session: 's1', agent: 'copilot' }, cap: { amount: 50, unit: 'aiu' }, loop: { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 12, endAt: now + 8 * 60 * MIN } }, () => true);
  assert.ok(r.ok, JSON.stringify(r));
  await advance(0);
  const read = (): string => fs.readFileSync(file, 'utf8');
  const loopOf = (): Record<string, unknown> => (JSON.parse(read()).schedules[0] as { loop: Record<string, unknown> }).loop;

  // an agent-paced pass: minutes and source kept, never the reason
  const m1 = marker();
  sch.turnEnded('s1', { finalText: `done\nLOOP: next 25 min - waiting for ${m1}` });
  await advance(0);
  assert.ok(!has(read(), m1), `schedules.json lastAsk (agent pace): never the agent's reason: ${JSON.stringify(loopOf())}`);
  assert.deepStrictEqual(loopOf().lastAsk, { minutes: 25, source: 'agent' }, 'FR-453: the pace minutes and its source');
  assert.ok(pushes.some((p) => p.phase === 'next' && p.reason === `waiting for ${m1}`), 'FR-453: the window gets this run\'s reason from memory');

  // a clamped ask: the asked minutes are numbers, the reason is not kept
  const m2 = marker();
  await advance(25 * MIN);
  sch.turnEnded('s1', { finalText: `done\nLOOP: next 2 min - ${m2}` });
  await advance(0);
  assert.ok(!has(read(), m2), `schedules.json lastAsk (clamped): never the agent's reason: ${JSON.stringify(loopOf())}`);
  assert.deepStrictEqual(loopOf().lastAsk, { minutes: 5, source: 'clamped', asked: 2 }, 'FR-453: clamped minutes, the asked number');

  // no pace line: Durbar's own fixed words
  await advance(5 * MIN);
  sch.turnEnded('s1', { finalText: 'done, no line' });
  await advance(0);
  assert.deepStrictEqual(loopOf().lastAsk, { minutes: 30, source: 'default', reason: 'the agent did not say' }, 'Durbar\'s fixed words are kept');

  // the agent stops the loop: Durbar's fixed end words only
  const m3 = marker();
  await advance(30 * MIN);
  sch.turnEnded('s1', { finalText: `all done\nLOOP: stop - ${m3}` });
  await advance(0);
  assert.ok(!has(read(), m3), `schedules.json ended (agent stop): never the agent's reason: ${JSON.stringify(loopOf())}`);
  assert.deepStrictEqual([(loopOf().ended as { reason: string }).reason, (loopOf().ended as { text: string }).text], ['agent', 'Stopped by the agent'], 'FR-453: the fixed end words');
  assert.ok(pushes.some((p) => p.phase === 'end' && p.reason === m3 && p.ended === 'Stopped by the agent'), 'FR-453: the window gets the stop reason from memory');
  // review of #2332 (Ruben, 4): a removed loop's reason leaves memory with it (remove and removeFolder); it never outlives its loop
  {
    const memory = (): Map<string, string> => (sch as unknown as { paceReason: Map<string, string> }).paceReason;
    for (const how of ['remove', 'removeFolder'] as const) {
      const mk = marker();
      const r2 = sch.save({ folder: `/w-${how}`, prompt: 'check CI', target: { session: 's1', agent: 'copilot' }, cap: { amount: 50, unit: 'aiu' }, loop: { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 12, endAt: now + 8 * 60 * MIN } }, () => true);
      assert.ok(r2.ok, JSON.stringify(r2));
      const id = (r2 as { schedule: Schedule }).schedule.id;
      await advance(0);
      sch.turnEnded('s1', { finalText: `done\nLOOP: next 25 min - ${mk}` });
      await advance(0);
      assert.ok(memory().get(id)?.includes(mk), `${how}: the running loop's reason is in memory (for the push)`);
      if (how === 'remove') assert.ok(sch.remove(id));
      else sch.removeFolder(`/w-${how}`);
      assert.ok(![...memory().values()].some((v) => has(v, mk)), `scheduler memory (${how}): a removed loop's pace reason is dropped`);
    }
  }
  sch.stop();

  // an older file: a stored reason and a stored end text go on the next load and save
  {
    const m4 = marker(), m5 = marker();
    const old = path.join(dir, 'old.json');
    const base = { folder: '/w', prompt: 'p', target: { session: 's1', agent: 'copilot' } };
    fs.writeFileSync(old, JSON.stringify({ pausedAll: false, schedules: [
      { ...base, id: 'aaaaaaaa-1', loop: { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 3, endAt: now + 60 * MIN, startedAt: now - MIN, passes: 1, lastAsk: { minutes: 25, reason: `waiting for ${m4}`, source: 'agent' } }, next: now + 25 * MIN },
      { ...base, id: 'aaaaaaaa-2', loop: { minDelay: 5, maxDelay: 60, defaultDelay: 30, maxPasses: 3, endAt: now + 60 * MIN, ended: { at: now, reason: 'agent', text: `Stopped by the agent: ${m5}` } } },
    ] }));
    const doc = loadSchedules(old, now);
    assert.ok(saveSchedules(old, doc));
    const text = fs.readFileSync(old, 'utf8');
    assert.ok(!has(text, m4) && !has(text, m5), `schedules.json old file: a stored reason is dropped on load: ${text}`);
    assert.strictEqual(doc.schedules.find((s) => s.id === 'aaaaaaaa-2')?.loop?.ended?.text, 'Stopped by the agent', 'the fixed end words of its reason');
  }
}

main()
  .then(() => console.log('marker-schedules: ok'))
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => {
    loopSupport.enabled = false;
    fs.rmSync(dir, { recursive: true, force: true });
  });
