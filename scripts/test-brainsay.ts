/** Brain view accessibility (spec 106 T007, FR-091, FR-093, FR-095): `npm run test:brainsay`. The pure rules of what the brain says to a screen reader and when
 *  (meaning of a state, the 5 s pace, the wait for the chat's own region, Your door's count with its 10 s pace and typing guard), the setting's storage, and the sources that wire them.
 *  No timing asserts (the clock is a number passed in), no credits. */
import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';
import * as os from 'os';

const ROOT = path.join(__dirname, '..', '..');
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const load = require as (f: string) => any;
const lf = (t: string): string => t.replace(/\r\n/g, '\n'); /* a Windows checkout may hold CRLF */
const src = (...p: string[]): string => lf(fs.readFileSync(path.join(ROOT, ...p), 'utf8'));
const D = load(path.join(ROOT, 'src', 'renderer', 'brainview', 'dock.js'));
const BS = require('../src/shared/brainstate');
const R = require('../src/shared/redact');
const mask = R;

// ---- meaningKey: the tool kind, a wait, a loop, the end; not the step, not the state words
{
  let s = BS.initBrain('Ada', mask);
  const ev = (n: number, tool: string, args: Record<string, unknown>, phase: string) => ({ type: 'toolCall', sessionId: 'a', callId: 'c' + n, tool, args, phase, timestamp: n });
  const rest = D.meaningKey(s);
  s = BS.brainState(s, ev(1, 'view', { path: 'a.ts' }, 'start'), 1, mask);
  const read1 = D.meaningKey(s);
  assert.notStrictEqual(read1, rest, 'a first tool changes the meaning');
  s = BS.brainState(s, ev(2, 'view', { path: 'b.ts' }, 'start'), 2, mask);
  assert.strictEqual(D.meaningKey(s), read1, 'a second step of the same kind does not');
  s = BS.brainState(s, ev(2, 'view', { path: 'b.ts' }, 'complete'), 3, mask);
  assert.strictEqual(D.meaningKey(s), read1, 'nor does a step ending');
  s = BS.brainState(s, ev(3, 'bash', { command: 'ls' }, 'start'), 4, mask);
  const shell = D.meaningKey(s);
  assert.notStrictEqual(shell, read1, 'a new tool kind does');
  // a loop: Edit and Shell take turns
  let l = BS.initBrain('Ada', mask), n = 10;
  const keys = new Set<string>();
  for (let i = 0; i < 8; i++) { l = BS.brainState(l, ev(n++, i % 2 ? 'bash' : 'edit', { path: 'x.ts', command: 'npm test' }, 'start'), n, mask); l = BS.brainState(l, ev(n - 1, i % 2 ? 'bash' : 'edit', { path: 'x.ts', command: 'npm test' }, i % 2 ? 'failed' : 'complete'), n, mask); keys.add(D.meaningKey(l)); }
  assert.ok(l.loop, 'the fixture loops');
  assert.ok([...keys].some((k) => /loop:/.test(k)), 'a loop is part of the meaning');
  const loopKeys = [...keys].filter((k) => /loop:/.test(k));
  assert.strictEqual(new Set(loopKeys.map((k) => k.replace(/^[^|]*\|[^|]*\|/, ''))).size, 1, 'more laps of the same loop are not news');
}

// ---- the pace: 5 s per agent, and after the chat's own region
{
  assert.strictEqual(D.SAY_GAP, 5000, 'FR-091: at most once every 5 s');
  assert.strictEqual(D.sayWait(null, 1000, 0), 0, 'never said: now');
  assert.strictEqual(D.sayWait(1000, 3000, 0), 3000, '2 s after the last: 3 s more');
  assert.strictEqual(D.sayWait(1000, 6000, 0), 0, '5 s after: now');
  assert.strictEqual(D.sayWait(1000, 9000, 2500), 2500, 'the chat\'s region still speaking longer than the pace: wait for it');
  assert.strictEqual(D.sayWait(null, 9000, 3000), 3000, 'the chat\'s region speaking: wait, whatever the pace');
}

// ---- Your door's count (FR-095): words, 10 s pace, typing guard, the region
{
  assert.strictEqual(D.DOOR_GAP, 10000, 'FR-095: at most once every 10 s');
  assert.strictEqual(D.TYPING_MS, 2000, 'FR-095: input in the last 2 s counts as typing');
  const st = { said: 2, at: null as number | null };
  assert.deepStrictEqual(D.doorPlan(st, 2, 1e6, false, 0), { text: '', wait: 0 }, 'no change: nothing');
  assert.deepStrictEqual(D.doorPlan(st, 3, 1e6, false, 0), { text: 'Your door: 3 items', wait: 0 }, 'the words');
  assert.strictEqual(D.doorPlan(st, 1, 1e6, false, 0).text, 'Your door: 1 item', 'one item');
  assert.strictEqual(D.doorPlan(st, 0, 1e6, false, 0).text, 'Your door: no items', 'none');
  assert.deepStrictEqual(D.doorPlan({ said: 3, at: 1000 }, 4, 4000, false, 0), { text: '', wait: 7000 }, 'inside 10 s: wait the rest');
  assert.deepStrictEqual(D.doorPlan(st, 3, 1e6, true, 0), { text: '', wait: 2000 }, 'typing: look again in 2 s');
  assert.deepStrictEqual(D.doorPlan(st, 3, 1e6, false, 2500), { text: '', wait: 2500 }, 'the region speaking: wait for it');
  assert.strictEqual(D.doorPlan({ said: 3, at: 1000 }, 3, 2000, true, 9999).text, '', 'the count back where it was said: nothing, whatever else');
}

// ---- the setting: off by default, only true is written, junk refused (FR-095)
{
  const { SettingsStore } = require('../src/main/settings');
  const { parseSettings } = require('../src/shared/credits');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-brainsay-'));
  try {
    const f = path.join(dir, 'durbar-settings.json');
    fs.writeFileSync(f, JSON.stringify({ version: 1, motion: false }));
    const b = new SettingsStore(f); b.load();
    assert.strictEqual(b.brainDoorSay, false, 'a file without the key: off');
    assert.deepStrictEqual(b.setBrainDoorSay(true), { ok: true, value: true });
    assert.strictEqual(JSON.parse(fs.readFileSync(f, 'utf8')).brainDoorSay, true, 'on is written as true');
    assert.strictEqual(b.motion, false, 'the switch leaves Motion alone');
    for (const junk of ['yes', 0, 1, null, undefined, {}, [], 'true']) assert.deepStrictEqual(b.setBrainDoorSay(junk), { ok: false, value: true }, 'only a boolean changes it: ' + String(junk));
    const b2 = new SettingsStore(f); b2.load();
    assert.strictEqual(b2.brainDoorSay, true, 'kept after a restart');
    assert.deepStrictEqual(b2.setBrainDoorSay(false), { ok: true, value: false });
    assert.ok(!('brainDoorSay' in JSON.parse(fs.readFileSync(f, 'utf8'))), 'off is not written');
    assert.deepStrictEqual(parseSettings('{"brainDoorSay":true}'), { brainDoorSay: true });
    for (const bad of ['{"brainDoorSay":false}', '{"brainDoorSay":"true"}', '{"brainDoorSay":1}']) assert.deepStrictEqual(parseSettings(bad), {}, 'only true is kept: ' + bad);
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

// ---- the wiring, from the sources (CRLF-safe)
{
  const app = src('src', 'renderer', 'app.js'), dock = src('src', 'renderer', 'brainview', 'dock.js'), css = src('src', 'renderer', 'brainview', 'brain.css');
  assert.ok(/announceT=0;announceP=0;ANN_AT=Date\.now\(\);el\.textContent=annCut\(said,300\)/.test(app), 'announce() records when the one region was given text (the brain waits for it)');
  assert.ok(/say:t=>announce\(t\),busy:brainBusy/.test(app), 'the dock says through announce() and waits through brainBusy()');
  assert.ok(/function brainBusy\(\)\{return announceT\?BRAIN_QUIET_MS:/.test(app), 'a text about to be set counts as speaking too');
  assert.ok(!/ANN_ASSERTIVE|aria-live="assertive"/.test(dock), 'FR-091: nothing assertive in the dock');
  assert.ok(/sayKey\.delete\(k\)/.test(dock), 'opening a chat says nothing');
  assert.ok(/brainDoorSay\(list\.length\)/.test(app), 'the Your door paint feeds the count to the announcement');
  // FR-093: every ring of the dock is one variable that each skin sets; no bare white ring left to a light skin
  assert.ok(!/outline:[^;}]*#fff/.test(css.replace(/--bv-ring:#fff/g, '')), 'no ring in a fixed white');
  const rings = css.match(/outline:3px solid [^;}]*/g) || [];
  assert.ok(rings.length >= 2 && rings.every((r) => /var\(--bv-ring\)/.test(r)), 'the dock\'s rings use --bv-ring: ' + rings.join(' | '));
  assert.ok(/html\[data-world="retro"\]\[data-ui="retro"\] \.bv\{--bv-ring:var\(--ink\)/.test(css) && /html\[data-world="cave"\] \.bv\{--bv-ring:var\(--ink\)/.test(css), 'the arcade and the cave set their own ring colour');
}
console.log('brainsay: ok');
