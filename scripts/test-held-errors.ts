/**
 * Spec 120 FR-449 (2026-12-07 "held values in start errors"): planted-value tests for the choke points that hide the exact held values
 * (env and header values of MCP servers) in error text: `startGuardOp` (every start of every adapter), `failText` (every caught
 * error's text for the window) and `hideHeldInEvent` (`status.intent`, a failed subagent's `error`). Values are built at run time.
 * Each site has a mutant (a copy of its compiled file with the site removed) that must fail at the site's own assert.
 * `npm run test:held-errors`. No Electron, no network, no credits.
 */
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { ShownError } from '../src/shared/shownerror';

const rnd = (n: number): string => Array.from({ length: n }, () => 'abcdefghjkmnpqrstuvwxyz23456789'[randomInt(31)]).join('');
const ENV_VAL = 'k' + 'ey-' + rnd(12); // sent in this start's env
const HDR_VAL = 'Bea' + 'rer ' + rnd(12); // sent in this start's headers
const LIST_VAL = 'lst' + '-' + rnd(12); // only in a session's lists (secretValuesFor)
const SHORT = rnd(3); // 3 characters: never replaced (4+ rule)
const MARK = '••••••';
const FIXED = 'The agent app refused to start. Details were hidden because they could not be checked.';

type Mods = { ops: typeof import('../src/main/agentops'); err: typeof import('../src/main/ipcerror'); held: typeof import('../src/main/heldvalues') };
const compiled = (rel: string): string => path.join(__dirname, '..', 'src', 'main', rel);
const load = async (rel: string): Promise<any> => require(compiled(rel));

const opts = { mcpServers: { a: { command: 'x', env: { TOKEN_X: ENV_VAL, SHORT_X: SHORT }, headers: { Authorization: HDR_VAL } } } } as never;
const guard = (held?: () => readonly string[]) => ({ refusal: async () => undefined, held });
const codexThrowing = (text: string) => ({ id: 'codex', start: async () => { throw new ShownError(text); } });

async function check(m: Mods, who: string): Promise<void> {
  const text = `Codex refused the session settings: env ${ENV_VAL}, header ${HDR_VAL}, list ${LIST_VAL}, short ${SHORT}, plain words`;
  const warns: string[] = [];
  const w = console.warn;
  console.warn = (...a: unknown[]) => { warns.push(a.join(' ')); };
  try {
    // 1. startGuardOp: this start's values and the lists' values
    await assert.rejects(m.ops.startGuardOp(guard(() => [LIST_VAL]) as never, codexThrowing(text) as never, opts), (e: Error) => {
      assert.ok(!e.message.includes(ENV_VAL), `${who}: start error shows the env value`);
      assert.ok(!e.message.includes(HDR_VAL), `${who}: start error shows the header value`);
      assert.ok(!e.message.includes(LIST_VAL), `${who}: start error shows a list value`);
      assert.ok(e.message.includes(MARK) && e.message.includes('Codex refused the session settings') && e.message.includes('plain words'), `${who}: start error keeps the rest as sent`);
      assert.ok(e.message.includes(SHORT), `${who}: a 3-character value is not replaced`);
      return true;
    });
    // 2. a getter that throws: the fixed sentence, never the raw text
    await assert.rejects(m.ops.startGuardOp(guard(() => { throw new Error('store unreadable'); }) as never, codexThrowing(text) as never, opts), (e: Error) => {
      assert.strictEqual(e.message, FIXED, `${who}: a throwing getter shows raw start text`);
      return true;
    });
    // 3. failText: the window's text for any caught ShownError, with every session's values; the log line holds no message
    m.held.setHeldSource(() => [LIST_VAL, ENV_VAL]);
    const shown = m.err.failText(new ShownError(`Claude Code: ${LIST_VAL} and ${ENV_VAL} and plain`), 'agents');
    assert.ok(!shown.includes(LIST_VAL) && !shown.includes(ENV_VAL), `${who}: failText shows a held value`);
    assert.ok(shown.includes(MARK) && shown.includes('plain'), `${who}: failText keeps the rest as sent`);
    m.held.setHeldSource(() => { throw new Error('unreadable'); });
    const closed = m.err.failText(new ShownError(`x ${LIST_VAL}`), 'agents');
    assert.ok(!closed.includes(LIST_VAL), `${who}: failText with a throwing getter shows raw text`);
    m.held.setHeldSource(undefined);
    assert.ok(!warns.join('\n').includes(LIST_VAL) && !warns.join('\n').includes(ENV_VAL), `${who}: a log line holds a held value`);
  } finally {
    console.warn = w;
  }
  checkEvents(m.held, who);
}

/** status.intent and a failed subagent's error. */
function checkEvents(held: Mods['held'], who: string): void {
  const m = { held };
  const st = m.held.hideHeldInEvent({ type: 'status', sessionId: 's', status: 'error', intent: `Codex refused the message: ${HDR_VAL} ${SHORT}` } as never, () => [HDR_VAL]) as unknown as { intent: string };
  assert.ok(!st.intent.includes(HDR_VAL) && st.intent.includes(MARK) && st.intent.includes(SHORT), `${who}: status intent is not hidden (or the 4+ rule broke)`);
  const sub = m.held.hideHeldInEvent({ type: 'subagent', sessionId: 's', phase: 'failed', error: `boom ${ENV_VAL}` } as never, () => [ENV_VAL]) as unknown as { error: string };
  assert.ok(!sub.error.includes(ENV_VAL), `${who}: subagent error is not hidden`);
  const bad = m.held.hideHeldInEvent({ type: 'status', sessionId: 's', intent: `x ${HDR_VAL}` } as never, () => { throw new Error('x'); }) as unknown as { intent: string };
  assert.strictEqual(bad.intent, FIXED, `${who}: status with a throwing getter shows raw text`);
  const other = { type: 'output', sessionId: 's', text: `as sent ${HDR_VAL}` };
  assert.strictEqual(m.held.hideHeldInEvent(other as never, () => [HDR_VAL]), other as never, `${who}: other events are as sent`);
}

/** A mutant: a copy of a compiled module (next to the original, so its requires work) with one site changed; it must fail at `says`. */
async function mutant(name: string, rel: string, from: string, to: string, says: RegExp, viaOps = false): Promise<void> {
  let opsCopy = '';
  const src = fs.readFileSync(compiled(rel), 'utf8');
  assert.strictEqual(src.split(from).length, 2, `mutant ${name} applies once`);
  const copy = path.join(path.dirname(compiled(rel)), `${path.basename(rel, '.js')}.${name}.js`);
  fs.writeFileSync(copy, src.replace(from, to));
  try {
    const base = await real();
    const mods: Mods = { ...base, [rel.startsWith('agentops') ? 'ops' : rel.startsWith('ipcerror') ? 'err' : 'held']: await load(path.basename(copy)) };
    if (viaOps) { // the start guard must call the mutant ipcerror
      const o = fs.readFileSync(compiled('agentops.js'), 'utf8').replace('require("./ipcerror")', `require("./ipcerror.${name}.js")`);
      assert.ok(o.includes(`ipcerror.${name}.js`), 'agentops requires ipcerror');
      opsCopy = path.join(path.dirname(compiled(rel)), `agentops.${name}.js`);
      fs.writeFileSync(opsCopy, o);
      mods.ops = await load(path.basename(opsCopy));
    }
    await assert.rejects(rel.startsWith('heldvalues') ? Promise.resolve().then(() => checkEvents(mods.held, name)) : check(mods, name), (e: Error) => says.test(e.message) || (assert.fail(`mutant ${name} failed at the wrong assert: ${e.message}`), true));
  } finally {
    fs.rmSync(copy, { force: true });
    if (opsCopy) fs.rmSync(opsCopy, { force: true });
  }
}
const real = async (): Promise<Mods> => ({ ops: await load('agentops.js'), err: await load('ipcerror.js'), held: await load('heldvalues.js') });

(async () => {
  await check(await real(), 'real');
  // main wires the choke points (main.ts cannot run here: no Electron)
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  for (const s of ['hideHeldInEvent(maskMcpEvent(', 'setHeldSource(allHeldValues)', 'held: () => allHeldValues()']) assert.ok(main.includes(s), `main.ts keeps ${s}`);
  await mutant('startNoHide', 'agentops.js', 'throw (0, ipcerror_1.hideStartError)(err, opts, d.held)', 'throw err', /start error shows/);
  await mutant('optsValuesSkipped', 'ipcerror.js', '...(0, heldvalues_1.heldOfServers)(opts.mcpServers), ', '', /start error shows the (env|header) value/, true);
  await mutant('statusNotHidden', 'heldvalues.js', "x.type === 'status' ? 'intent'", "x.type === 'status' ? undefined", /status intent is not hidden/);
  await mutant('heldGetterOpen', 'ipcerror.js', 'return new shownerror_1.ShownError(heldvalues_1.HELD_UNCHECKED);', 'return err;', /throwing getter shows raw start text/, true);
  await mutant('failTextNoHide', 'ipcerror.js', '(0, heldvalues_1.hideHeld)((0, redact_1.maskHomePaths)', '((t) => t)((0, redact_1.maskHomePaths)', /failText shows a held value/);
  console.log('held-errors: ok');
})().catch((e) => { console.error(e); process.exit(1); });
