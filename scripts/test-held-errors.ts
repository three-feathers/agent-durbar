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
const NEUTRAL = 'Details were hidden because they could not be checked.';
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
  // 3b. a held value that redact or maskHomePaths would rewrite is hidden first, whole (hide before any other transform)
  const POSIX = `/home/${rnd(5)}/.keys/svc-key-${rnd(12)}`;
  const WIN = `C:\\Users\\${rnd(5)}\\keys\\svc-key-${rnd(12)}`;
  const SHAPE = 'ghp' + '_' + rnd(36); // a token shape: `redact` rewrites it
  m.held.setHeldSource(() => [POSIX, WIN, SHAPE]);
  const rew = m.err.failText(new ShownError(`a ${POSIX} b ${WIN} c ${SHAPE} d`), 'agents');
  for (const v of [POSIX, WIN, SHAPE]) assert.ok(!rew.includes(v.slice(-12)), `${who}: failText hideAfterRedact: part of a path-shaped or token-shaped value is shown`);
  m.held.setHeldSource(undefined);
  checkEvents(m.held, who);
}

/** The adapters' cuts keep the HEAD of a text (300 or more characters): a 4+ character start of a value at the end of such a text is hidden; a short text and a text's start are left as sent. */
function checkCuts(held: Mods['held'], who: string): void {
  const v = 'Bea' + 'rer ' + rnd(10);
  const long = 'x'.repeat(held.CUT_MIN_TEXT + 91 - 9) + ' ' + v.slice(0, 9);
  const head = held.hideHeld(long, [v]);
  assert.ok(!head.includes(v.slice(0, 5)) && head.endsWith(MARK), `${who}: cutPrefixShown: the start of a value at the end of a cut text is shown: ${head.slice(-14)}`);
  const short = `8080 is in use, expected ${v.slice(0, 6)}`;
  assert.strictEqual(held.hideHeld(short, [v]), short, `${who}: prefixOnShort: a short text ending like a value's start was changed`);
  const startsLike = `${v.slice(-4)} is already in use`;
  assert.strictEqual(held.hideHeld(startsLike, [v]), startsLike, `${who}: suffixBack: a text starting like a value's end was changed`);
  assert.strictEqual(held.hideHeld(long.slice(0, -6) + v.slice(0, 3), [v]), long.slice(0, -6) + v.slice(0, 3), `${who}: a 3-character piece is not replaced`);
  held.setHeldSource(() => { throw new Error('unreadable'); });
  assert.strictEqual(held.hideHeldNow(`x ${v}`), NEUTRAL, `${who}: nowCatchRaw: hideHeldNow shows raw text when the values cannot be read`);
  held.setHeldSource(() => [v]);
  assert.ok(!held.hideHeldNow(`x ${v}`).includes(v), `${who}: hideHeldNow shows a held value`);
  held.setHeldSource(undefined);
}

/** status.intent and a failed subagent's error. */
function checkEvents(held: Mods['held'], who: string): void {
  const m = { held };
  const st = m.held.hideHeldInEvent({ type: 'status', sessionId: 's', status: 'error', intent: `Codex refused the message: ${HDR_VAL} ${SHORT}` } as never, () => [HDR_VAL]) as unknown as { intent: string };
  assert.ok(!st.intent.includes(HDR_VAL) && st.intent.includes(MARK) && st.intent.includes(SHORT), `${who}: status intent is not hidden (or the 4+ rule broke)`);
  const sub = m.held.hideHeldInEvent({ type: 'subagent', sessionId: 's', phase: 'failed', error: `boom ${ENV_VAL}` } as never, () => [ENV_VAL]) as unknown as { error: string };
  assert.ok(!sub.error.includes(ENV_VAL), `${who}: subagent error is not hidden`);
  const bad = m.held.hideHeldInEvent({ type: 'status', sessionId: 's', intent: `x ${HDR_VAL}` } as never, () => { throw new Error('x'); }) as unknown as { intent: string };
  assert.strictEqual(bad.intent, NEUTRAL, `${who}: status with a throwing getter shows raw text`);
  const other = { type: 'output', sessionId: 's', text: `as sent ${HDR_VAL}` };
  assert.strictEqual(m.held.hideHeldInEvent(other as never, () => [HDR_VAL]), other as never, `${who}: other events are as sent`);
  checkCuts(held, who);
  checkForms(held, who);
  checkReader(held, who);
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
    await assert.rejects(rel.startsWith('heldvalues') ? Promise.resolve().then(() => checkEvents(mods.held, name)) : check(mods, name), (e: Error) => says.test(e.message) || (assert.fail(`mutant ${name} failed at the wrong assert: ${e.message}`), true), `mutant ${name} survived`);
  } finally {
    fs.rmSync(copy, { force: true });
    if (opsCopy) fs.rmSync(opsCopy, { force: true });
  }
}
const real = async (): Promise<Mods> => ({ ops: await load('agentops.js'), err: await load('ipcerror.js'), held: await load('heldvalues.js') });

/** Every cut that shapes an error or status text before a choke point, by file: the number of `.slice(0, N)` / `.substring(0, N)` in it, and the cuts that matter with N (spec 120 *Changes* 2026-12-07). A new cut or a cut below `CUT_MIN_TEXT` fails here: name it in the spec list and in the table. */
const CUT_SITES: Array<{ file: string; total: number; named: string[] }> = [
  { file: 'adapters/codex.ts', total: 6, named: ['.slice(0, 300)'] }, // reasonOf :238, status intent :936 :1066, MCP error :1407
  { file: 'adapters/codexMap.ts', total: 3, named: ['CODEX_INTENT_CAP', 'CODEX_OUTPUT_CAP', 'CODEX_TEXT_CAP'] }, // capIntent 300, cap 2000, capText 20000
  { file: 'adapters/claudeMap.ts', total: 6, named: ['error.slice(0, 300)', 'message.slice(0, 300)', 'TOOL_OUTPUT_CAP'] }, // :108 :127 300, :566 300, cap 4000
  { file: 'adapters/claudeSdk.ts', total: 1, named: ['e.message.slice(0, 500)'] },
  { file: 'adapters/map.ts', total: 7, named: ['str(s.error)?.slice(0, 300)'] }, // :494; the others are ids and cron text
  { file: 'adapters/autopilotHost.ts', total: 1, named: ['.slice(0, 300)'] }, // lineNotCleared :32
  { file: 'adapters/copilotmodel.ts', total: 3, named: ['.slice(0, 300)'] }, // :193 :194 :210
  { file: 'adapters/copilotSandbox.ts', total: 3, named: ['out.slice(0, 200)'] }, // paths list; the reason is cut by `sandboxReason` (200, on a word boundary, ends with an ellipsis)
  { file: 'adapters/copilot.ts', total: 10, named: [] }, // ids, names and tools lists; no error text
  { file: 'adapters/claude.ts', total: 10, named: [] }, // model names, lists; the status intent goes through lineNotCleared
];
/** Head cuts below `CUT_MIN_TEXT` that are NOT error or status text (ids, names, model flags, lists): per file, the N and how many. Anything else below 200 fails. */
const SHORT_CUTS: Record<string, Record<number, number>> = {
  'adapters/codex.ts': { 40: 2 }, // :190 a sandbox kind in a refusal sentence, :1175 a model name in a rejection (the person's own input)
  'adapters/claudeMap.ts': { 100: 1, 20: 1 }, // :97 server list length, :536 model usage entries
  'adapters/map.ts': { 100: 2, 64: 4 }, // :382 :399 schedule text, :396 :400 :409 :412 ids and time zone
  'adapters/copilotSandbox.ts': { 50: 1, 60: 1 }, // :37 capability list and names
  'adapters/copilot.ts': { 100: 3, 50: 1, 8: 3, 60: 1 }, // ids, tool lists, debug ids; :2237 the error TYPE code in "Copilot could not answer (type)"
  'adapters/claude.ts': { 50: 2, 60: 1, 40: 1, 20: 1, 8: 1 }, // model lists and names, a rejected model flag, a debug id
};
function checkCutSites(held: Mods['held'], srcOf: (file: string) => string = (f) => fs.readFileSync(path.join(__dirname, '..', '..', 'src', f), 'utf8')): void {
  for (const c of CUT_SITES) {
    const src = srcOf(c.file);
    const n = (src.match(/\.(?:slice|substring)\(0, *[A-Za-z0-9_]*\)/g) ?? []).length;
    assert.strictEqual(n, c.total, `cut sites: ${c.file} has ${n} head cuts, the list names ${c.total}: name the new one in spec 120 and in CUT_SITES`);
    for (const x of c.named) assert.ok(src.includes(x), `cut sites: ${c.file} no longer has ${x}`);
    const shortCuts: Record<number, number> = {};
    for (const m of src.matchAll(/\.(?:slice|substring)\(0, *(\d[\d_]*)\)/g)) {
      const k = Number(m[1].replace(/_/g, ''));
      if (k < held.CUT_MIN_TEXT) shortCuts[k] = (shortCuts[k] ?? 0) + 1;
    }
    assert.deepStrictEqual(shortCuts, SHORT_CUTS[c.file] ?? {}, `cut sites: ${c.file} has a head cut below CUT_MIN_TEXT ${held.CUT_MIN_TEXT} that is not on the non-error list`);
  }
  for (const [file, cst] of [['adapters/codexMap.ts', 'CODEX_INTENT_CAP'], ['adapters/claudeMap.ts', 'TOOL_OUTPUT_CAP']] as const) {
    const m = new RegExp(`${cst} = (\\d+)`).exec(srcOf(file));
    assert.ok(m && Number(m[1]) >= held.CUT_MIN_TEXT, `cut sites: ${cst} is below CUT_MIN_TEXT`);
  }
}

/** Durbar's own words must never come after a cut reason: the cut text ends the message (`hideHeld`'s end rule). */
function checkCutLast(src: string): void {
  const line = src.split('\n').find((l) => l.includes('Codex refused the session settings')) ?? '';
  const after = line.slice(line.indexOf('Codex said:'));
  assert.ok(line.includes('Codex said: ${r}`') && !/\$\{(?:linux|mac)SandboxHint/.test(after), `cut sites: hintAfterReason: a hint comes after the cut reason in the start refusal: ${line.slice(0, 160)}`);
}

(async () => {
  await check(await real(), 'real');
  checkCutSites((await real()).held);
  const codexSrc = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'adapters', 'codex.ts'), 'utf8');
  checkCutLast(codexSrc);
  const fails = (name: string, f: () => void, says: RegExp): void => assert.throws(f, (e: Error) => says.test(e.message) || (assert.fail(`mutant ${name} failed at the wrong assert: ${e.message}`), true), `mutant ${name} survived`);
  const withSrc = (file: string, edit: (s: string) => string) => (f: string): string => { const s = fs.readFileSync(path.join(__dirname, '..', '..', 'src', f), 'utf8'); return f === file ? edit(s) : s; };
  const held = (await real()).held;
  fails('hintAfterReason', () => checkCutLast(codexSrc.replace('Codex refused the session settings.${linuxSandboxHint(r)}${macSandboxHint(r)} Codex said: ${r}`', 'Codex refused the session settings. Codex said: ${r}${linuxSandboxHint(r)}${macSandboxHint(r)}`')), /hintAfterReason/);
  fails('reasonOf150', () => checkCutSites(held, withSrc('adapters/codex.ts', (s) => s.replace(".slice(0, 300);\n\ninterface Live", ".slice(0, 150);\n\ninterface Live"))), /below CUT_MIN_TEXT/);
  fails('newShortCut', () => checkCutSites(held, withSrc('adapters/claudeSdk.ts', (s) => s.replace('e.message.slice(0, 500)', 'e.message.slice(0, 150)'))), /cut sites/);
  fails('addedShortCut', () => checkCutSites(held, withSrc('adapters/map.ts', (s) => `${s}\nconst x = (y: string) => y.slice(0, 150);\n`)), /head cuts/);
  // main wires the choke points (main.ts cannot run here: no Electron)
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  for (const s of ['hideHeldInEvent(maskMcpEvent(', 'setHeldSource(allHeldValues)', 'held: () => allHeldValues()']) assert.ok(main.includes(s), `main.ts keeps ${s}`);
  await mutant('startNoHide', 'agentops.js', 'throw (0, ipcerror_1.hideStartError)(err, opts, d.held)', 'throw err', /start error shows/);
  await mutant('optsValuesSkipped', 'ipcerror.js', '...(0, heldvalues_1.heldOfServers)(opts.mcpServers), ', '', /start error shows the (env|header) value/, true);
  await mutant('statusNotHidden', 'heldvalues.js', "x.type === 'status' ? 'intent'", "x.type === 'status' ? undefined", /status intent is not hidden/);
  await mutant('heldGetterOpen', 'ipcerror.js', 'return new shownerror_1.ShownError(heldvalues_1.HELD_UNCHECKED);', 'return err;', /throwing getter shows raw start text/, true);
  await mutant('thresholdFive', 'heldvalues.js', 'v.length >= 4 && !', 'v.length >= 5 && !', /thresholdFive/);
  await mutant('overlapRemainder', 'heldvalues.js', 'to = Math.max(to, b);', 'to = to;', /overlapRemainder/);
  await mutant('overlapEndsEarlier', 'heldvalues.js', 'to = Math.max(to, b);', 'to = b;', /overlapRemainder/);
  await mutant('noticeTextShown', 'heldvalues.js', 'if (x.notice && typeof x.notice.text', 'if (false && typeof x.notice.text', /noticeTextShown/);
  await mutant('lockedSkipsUserList', 'heldvalues.js', '(locked ? d.globalValuesFor?.(id) ?? [] : [])', '[]', /lockedSkipsUserList/);
  await mutant('hideUnlocks', 'heldvalues.js', 'noPrompt: d.noPrompt,', 'noPrompt: () => true,', /hideUnlocks/);
  await mutant('allHeldEmpty', 'heldvalues.js', 'all: () => [...d.agentIds()].flatMap(read)', 'all: () => []', /allHeldEmpty/);
  await mutant('outwardGetterEmpty', 'heldvalues.js', 'return { of,', 'return { of: () => [],', /outwardGetterEmpty/);
  await mutant('failTextNoHide', 'ipcerror.js', '(0, heldvalues_1.hideHeld)(err.message, (0, heldvalues_1.heldNow)())', 'err.message', /failText shows a held value/);
  await mutant('hideAfterRedact', 'ipcerror.js', '(0, redact_1.maskHomePaths)((0, redact_1.redact)((0, heldvalues_1.hideHeld)(err.message, (0, heldvalues_1.heldNow)())))', '(0, heldvalues_1.hideHeld)((0, redact_1.maskHomePaths)((0, redact_1.redact)(err.message)), (0, heldvalues_1.heldNow)())', /hideAfterRedact/);
  await mutant('cutPrefixShown', 'heldvalues.js', 'if (f.startsWith(text.slice(at)))', 'if (false)', /cutPrefixShown/);
  await mutant('suffixBack', 'heldvalues.js', 'if (!spans.length)\n        return text;', 'if (text.startsWith(forms[0].slice(-4))) spans.push([0, 4]);\n    if (!spans.length)\n        return text;', /suffixBack/);
  await mutant('prefixOnShort', 'heldvalues.js', 'if (text.length >= exports.CUT_MIN_TEXT)', 'if (true)', /prefixOnShort/);
  await mutant('nowCatchRaw', 'heldvalues.js', 'try {\n        return hideHeld(text, heldNow());\n    }\n    catch {\n        return exports.HELD_UNCHECKED_NEUTRAL;', 'try {\n        return hideHeld(text, heldNow());\n    }\n    catch {\n        return text;', /nowCatchRaw/);
  console.log('held-errors: ok');
})().catch((e) => { console.error(e); process.exit(1); });

/** The 4+ rule, overlaps, encoded forms, never-secret words, a cut through the adapters' own cuts. */
function checkForms(held: Mods['held'], who: string): void {
  const h = held.hideHeld;
  const four = 'q' + rnd(3);
  assert.ok(!h(`a ${four} b`, [four]).includes(four), `${who}: thresholdFive: a 4-character value is shown`);
  assert.strictEqual(h(`a ${four.slice(0, 3)} b`, [four]), `a ${four.slice(0, 3)} b`, `${who}: a 3-character piece stays`);
  const core = rnd(6);
  const a = 'abcd' + core;
  const b = core + 'efgh';
  assert.strictEqual(h(`x ${'abcd' + core + 'efgh'} y`, [a, b]), `x ${MARK} y`, `${who}: overlapRemainder: overlapping values leave a rest`);
  assert.strictEqual(h(`x ${a} y`, [core, a]), `x ${MARK} y`, `${who}: overlapRemainder: a value inside another leaves a rest`);
  const long = 'abcd' + core + 'efgh';
  assert.strictEqual(h(`x ${long} y`, [core, long]), `x ${MARK} y`, `${who}: overlapRemainder: a value inside a longer one that ends earlier leaves a rest`);
  const sp = `line one\n ${rnd(10)}\n\t${rnd(10)}`; // codex.ts reasonOf: a run of control characters becomes one space, a space beside it stays
  assert.ok(!h(`e ${sp.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')} e`, [sp]).includes('line one'), `${who}: the reasonOf form is shown`);
  const pem = `-----BEGIN KEY-----\n${rnd(20)}\n${rnd(20)}\n-----END KEY-----`;
  assert.ok(!h(`e ${pem.replace(/\n/g, ' ')} e`, [pem]).includes('BEGIN KEY'), `${who}: the whitespace-normalized form is shown`);
  assert.ok(!h(`e ${JSON.stringify(pem).slice(1, -1)} e`, [pem]).includes('BEGIN KEY'), `${who}: the JSON-escaped form is shown`);
  const odd = 'p@ss w/' + rnd(8) + '&x';
  assert.ok(!h(`u ${encodeURIComponent(odd)} u`, [odd]).includes(encodeURIComponent(odd)), `${who}: the URL-encoded form is shown`);
  assert.strictEqual(h('flag true here', ['true']), 'flag true here', `${who}: a never-secret word is not hidden`);
  // a cut at 300 characters through a status intent and a failed subagent error (codex.ts reasonOf, codexMap capIntent) leaves no part of the value
  const v = 'Bea' + 'rer ' + rnd(24);
  const text = 'x'.repeat(300 - 9) + v;
  const ev = held.hideHeldInEvent({ type: 'status', sessionId: 's', intent: text.slice(0, 300) } as never, () => [v]) as unknown as { intent: string };
  assert.ok(!ev.intent.includes('Bearer'), `${who}: cutPrefixShown: a value cut at 300 shows its start: ${ev.intent.slice(-12)}`);
  const sb = held.hideHeldInEvent({ type: 'sandbox', sessionId: 's', sandbox: { state: 'off', reason: `warn ${v}` } } as never, () => [v]) as unknown as { sandbox: { reason: string } };
  assert.ok(!sb.sandbox.reason.includes(v), `${who}: the sandbox reason is shown`);
  const nt = held.hideHeldInEvent({ type: 'sandbox', sessionId: 's', sandbox: { state: 'off', reason: `warn ${v}` }, notice: { text: `Copilot: warn ${v}`, actions: [] } } as never, () => [v]) as unknown as { notice: { text: string } };
  assert.ok(!nt.notice.text.includes(v) && nt.notice.text.includes(MARK), `${who}: noticeTextShown: the sandbox notice text is shown`);
}

/** The reader main builds: a locked vault is never unlocked; `all` and `of` give the values; `of` is kept. */
function checkReader(held: Mods['held'], who: string): void {
  const v = 'sec' + '-' + rnd(10);
  const known = 'knw' + '-' + rnd(10);
  const user = 'usr' + '-' + rnd(10); // Claude Code's user list: not in the vault
  let unlocks = 0;
  let locked = true;
  let t = 0;
  const reader = held.createHeldReader({
    agentIds: () => ['a1'],
    folderKeyOf: (id) => (id === 'a1' ? 'k' : undefined),
    knownSecretValues: () => [known],
    noPrompt: () => !locked,
    secretValuesFor: () => { unlocks++; return [v]; },
    globalValuesFor: () => [user],
    now: () => t,
  });
  const ev = held.hideHeldInEvent({ type: 'status', sessionId: 'a1', intent: `401 for ${user}` } as never, (id) => reader.of(id)) as unknown as { intent: string };
  assert.ok(!ev.intent.includes(user), `${who}: lockedSkipsUserList: a user-list value is shown in a status while the vault is locked`);
  assert.strictEqual(unlocks, 0, `${who}: hideUnlocks: the user list path unlocked the vault`);
  assert.ok(reader.all().includes(user), `${who}: lockedSkipsUserList: all() (failText, starts) lacks a user-list value while locked`);
  assert.ok(reader.all().includes(known) && !reader.all().includes(v), `${who}: allHeldEmpty: a locked vault gives the known values only`);
  assert.strictEqual(unlocks, 0, `${who}: hideUnlocks: a hide path unlocked the vault`);
  assert.ok(reader.of('a1').includes(known), `${who}: outwardGetterEmpty: the event getter gives no value`);
  locked = false;
  t = 5000;
  assert.ok(reader.of('a1').includes(v) && reader.all().includes(v), `${who}: allHeldEmpty: an unlocked vault gives the session values`);
  const n = unlocks;
  reader.of('a1');
  assert.strictEqual(unlocks, n, `${who}: the 2 s cache re-reads on every event`);
}
