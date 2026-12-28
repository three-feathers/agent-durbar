/**
 * Spec 120 FR-449 (2026-12-07 "held values in start errors"): planted-value tests for the choke points that hide the exact held values
 * (env and header values of MCP servers) in error text: `startGuardOp` (every start of every adapter), `failText` (every caught
 * error's text for the window) and `hideHeldInEvent` (`status.intent`, a failed subagent's `error`). Values are built at run time.
 * Each site has a mutant (a copy of its compiled file with the site removed) that must fail at the site's own assert.
 * `npm run test:held-errors`. No Electron, no network, no credits.
 */
import './mcpshown-base';
import * as assert from 'assert';
import { randomInt } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { ShownError } from '../src/shared/shownerror';
import { createRemoteOps } from '../src/main/remoteops';
import { sandboxReason } from '../src/shared/sandbox';
import { copilotSandboxNotice, copilotSandboxRefusal } from '../src/adapters/copilot';
import { claudeSandboxNotice, claudeSandboxRefusal } from '../src/adapters/claude';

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
  { // the sandbox reason: cut at 200 on a word boundary, ends with an ellipsis, under 200 characters (shared/sandbox.ts `sandboxReason`)
    const phrase = 'correct horse battery staple qzx9';
    const reason = sandboxReason('z '.repeat(85) + phrase + ' and more words after it')!;
    assert.ok(reason.endsWith('…') && reason.length < 200 && reason.includes('staple') && !reason.includes('qzx9'), `probe: the reason is cut inside the value: ${reason.slice(-30)}`);
    const out = held.hideHeld(reason, [phrase]);
    assert.ok(!out.includes('correct') && out.endsWith(`${MARK}…`), `${who}: ellipsisNotCut: the start of a value before a final ellipsis is shown: ${out.slice(-30)}`);
    assert.strictEqual(held.hideHeld('only words and … more', [phrase]), 'only words and … more', `${who}: an ellipsis inside a text is not a cut`);
    const hiddenTails = [0xFE0F, 0xFE0E, 0xFE00, 0x034F, 0x180B, 0xE0100, 0x115F, 0x3164, 0x17B4, 0xFFF0, 0x2800].flatMap((cp) => { const c = String.fromCodePoint(cp); return [c, c + '\t' + c, c + '⟦U+0001⟧']; });
    for (const tail of ['\u0001', '\u200B', '\u0085', '\u001b', '\u202E', '\u0001\u200B\t', '\u{E0001}', ...hiddenTails, '…', ' …', '\u3164…\u200B']) {
      const cps = [...tail].map((c) => 'U+' + c.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')).join(' ');
      assert.strictEqual(held.hideHeld(`ok ${phrase.slice(0, 12)}…${tail}`, [phrase]), `ok ${MARK}…${tail}`, `${who}: invisibleAfterCut: a hidden character or another … after the … hides the cut (${cps})`);
    }
    assert.strictEqual(held.hideHeld(`ok ${phrase.slice(0, 12)}…\uE000`, [phrase]), `ok ${phrase.slice(0, 12)}…\uE000`, `${who}: a private-use character after the … is visible text: not a cut`);
  }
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
  checkRemoteEvent(held, who);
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
  { file: 'adapters/copilotSandbox.ts', total: 3, named: ['out.slice(0, 200)'] }, // paths list; the reason is cut by `sandboxReason` (shared/sandbox.ts)
  { file: 'adapters/copilot.ts', total: 10, named: [] }, // ids, names and tools lists; no error text
  { file: 'adapters/claude.ts', total: 10, named: [] }, // model names, lists; the status intent goes through lineNotCleared
  { file: 'adapters/codexMcp.ts', total: 5, named: ['toolsError.slice(0, 300)'] }, // :55 the tools error 300; :17 :34 :50 :52 lists and names
  { file: 'shared/sandbox.ts', total: 3, named: ['SANDBOX_REASON_MAX - 1'] }, // sandboxReason :29 (cut at 200 on a word boundary, ends with `…`) and :44 a 600 cut
];
/** Head cuts below `CUT_MIN_TEXT` that are NOT error or status text (ids, names, model flags, lists): per file, the N and how many. Anything else below 200 fails. */
const SHORT_CUTS: Record<string, Record<number, number>> = {
  'adapters/codex.ts': { 40: 2 }, // :190 a sandbox kind in a refusal sentence, :1175 a model name in a rejection (the person's own input)
  'adapters/claudeMap.ts': { 100: 1, 20: 1 }, // :97 server list length, :536 model usage entries
  'adapters/map.ts': { 100: 2, 64: 4 }, // :382 :399 schedule text, :396 :400 :409 :412 ids and time zone
  'adapters/copilotSandbox.ts': { 50: 1, 60: 1 }, // :37 capability list and names
  'adapters/copilot.ts': { 100: 3, 50: 1, 8: 3, 60: 1 }, // ids, tool lists, debug ids; :2237 the error TYPE code in "Copilot could not answer (type)"
  'adapters/codexMcp.ts': { 100: 1, 64: 1 }, // :50 a server list, :52 a server name
  'adapters/claude.ts': { 50: 2, 60: 1, 40: 1, 20: 1, 8: 1 }, // model lists and names, a rejected model flag, a debug id
};
/** Every `.slice(0, X)`, `.substring(0, X)` and `.substr(0, X)` of a source: X as written (whatever the length expression), balanced to its closing parenthesis. */
function cutExprs(src: string): string[] {
  const out: string[] = [];
  for (const m of src.matchAll(/\.(?:slice|substring|substr)\(\s*0\s*,/g)) {
    let i = (m.index ?? 0) + m[0].length;
    const start = i;
    for (let d = 0; i < src.length; i++) {
      if (src[i] === '(') d++;
      else if (src[i] === ')') { if (d === 0) break; d--; }
    }
    out.push(src.slice(start, i).trim());
  }
  return out;
}
/** Non-numeric cut lengths and why each is allowed: named constants (checked below to be 200 or more), or text that is not an error or status text. */
const NAMED_EXPRS: Record<string, string[]> = {
  'adapters/codexMap.ts': ['CODEX_OUTPUT_CAP', 'CODEX_TEXT_CAP', 'CODEX_INTENT_CAP'],
  'adapters/claudeMap.ts': ['TOOL_OUTPUT_CAP'],
  'adapters/copilot.ts': ['MAX_ANSWER'], // a typed answer to a question (the person's own text)
  'adapters/claude.ts': ['budget'], // a rules file's text read for the folder, not error text
  'shared/sandbox.ts': ['end', 'SANDBOX_REASON_MAX - 1'], // `sandboxReason`: the word-boundary cut; the result ends with `…`, which `hideHeld` reads as a cut
};
/** Source text with CRLF made LF, so the pins read a Windows checkout the same way. */
const readSrc = (f: string): string => fs.readFileSync(path.join(__dirname, '..', '..', 'src', f), 'utf8').replace(/\r\n/g, '\n');
function checkCutSites(held: Mods['held'], srcOf: (file: string) => string = readSrc): void {
  for (const c of CUT_SITES) {
    const src = srcOf(c.file).replace(/\r\n/g, '\n');
    const exprs = cutExprs(src);
    assert.strictEqual(exprs.length, c.total, `cut sites: ${c.file} has ${exprs.length} head cuts, the list names ${c.total}: name the new one in spec 120 and in CUT_SITES`);
    for (const x of c.named) assert.ok(src.includes(x), `cut sites: ${c.file} no longer has ${x}`);
    const shortCuts: Record<number, number> = {};
    const names: string[] = [];
    for (const e of exprs) {
      if (/^\d[\d_]*$/.test(e)) { const k = Number(e.replace(/_/g, '')); if (k < held.CUT_MIN_TEXT) shortCuts[k] = (shortCuts[k] ?? 0) + 1; } else names.push(e);
    }
    assert.deepStrictEqual(shortCuts, SHORT_CUTS[c.file] ?? {}, `cut sites: ${c.file} has a head cut below CUT_MIN_TEXT ${held.CUT_MIN_TEXT} that is not on the non-error list`);
    assert.deepStrictEqual(names.sort(), [...(NAMED_EXPRS[c.file] ?? [])].sort(), `cut sites: ${c.file} has a cut length that is not a number or a listed constant (below CUT_MIN_TEXT is not allowed)`);
  }
  for (const [file, cst] of [['adapters/codexMap.ts', 'CODEX_INTENT_CAP'], ['adapters/codexMap.ts', 'CODEX_OUTPUT_CAP'], ['adapters/codexMap.ts', 'CODEX_TEXT_CAP'], ['adapters/claudeMap.ts', 'TOOL_OUTPUT_CAP'], ['shared/sandbox.ts', 'SANDBOX_REASON_MAX']] as const) {
    const m = new RegExp(`${cst} = (\\d+)`).exec(srcOf(file).replace(/\r\n/g, '\n'));
    assert.ok(m && Number(m[1]) >= held.CUT_MIN_TEXT, `cut sites: ${cst} is below CUT_MIN_TEXT`);
  }
}

/** Durbar's own words must never come after a cut reason: the cut text ends the message (`hideHeld`'s end rule). One entry per builder of such a message. */
const CUT_LAST: Array<{ file: string; marker: string; said: RegExp }> = [
  { file: 'adapters/codex.ts', marker: 'Codex refused the session settings', said: /Codex said: \$\{r\}`/ },
  { file: 'adapters/copilot.ts', marker: 'Copilot could not start its OS sandbox', said: /Copilot said: \$\{reason\}`/ },
  { file: 'adapters/claude.ts', marker: 'Claude Code could not start its OS sandbox', said: /Claude Code said: \$\{reason\}`/ },
  { file: 'adapters/claude.ts', marker: 'could not turn remote control back on', said: /Claude said: \$\{cleanRemoteError\(e\)\}`/ },
];
function checkCutLast(srcOf: (file: string) => string = readSrc): void {
  for (const c of CUT_LAST) {
    const lines = srcOf(c.file).replace(/\r\n/g, '\n').split('\n').filter((l) => l.includes(c.marker));
    assert.ok(lines.length >= 1, `cut sites: ${c.file} no longer has ${c.marker}`);
    for (const line of lines) assert.ok(c.said.test(line), `cut sites: noticeReasonFirst: Durbar's words come after the cut reason in ${c.file} (${c.marker}): ${line.slice(0, 150)}`);
  }
}

/** The remote-control paths: the `remote` event's reason (`hideHeldInEvent`) and the window's reply from `remoteops` (a held home path is matched before `cleanRemoteError` rewrites it). */
function checkRemoteEvent(held: Mods['held'], who: string): void {
  const v = 'rem' + '-' + rnd(12);
  const ev = held.hideHeldInEvent({ type: 'remote', sessionId: 's', on: false, reason: `Claude said: ${v}` } as never, () => [v]) as unknown as { reason: string };
  assert.ok(!ev.reason.includes(v) && ev.reason.includes(MARK), `${who}: remoteEventSkip: the remote event reason shows a held value`);
  const bad = held.hideHeldInEvent({ type: 'remote', sessionId: 's', on: false, reason: `x ${v}` } as never, () => { throw new Error('x'); }) as unknown as { reason: string };
  assert.strictEqual(bad.reason, NEUTRAL, `${who}: remoteEventSkip: a throwing getter shows the raw remote reason`);
}
async function checkRemoteOps(held: Mods['held'], create: typeof createRemoteOps, who: string): Promise<void> {
  const v = 'rem' + '-' + rnd(12);
  const home = `/home/${rnd(5)}/.keys/svc-${rnd(12)}`;
  const opsFor = (error: string) => create({
    known: () => true, open: async () => undefined,
    adapterOf: () => ({ capabilities: { remote: true }, isLive: () => true, setRemote: async () => ({ ok: false, error }) }) as never,
  });
  held.setHeldSource(() => [v, home]);
  try {
    const r1 = await opsFor(`remote failed: ${v}`).setRemote('a', true);
    assert.ok(!String(r1.error).includes(v) && String(r1.error).includes(MARK), `${who}: remoteOpsSkip: the remote reply shows a held value: ${r1.error}`);
    // issue #2443: a longer held value split around a shorter one hides the whole reply
    held.setHeldSource(() => [v, `${v},${home}`]);
    const r5 = await opsFor(`remote failed: ${v}\u200b,${home}`).setRemote('a', true);
    assert.strictEqual(r5.error, MARK, `${who}: remoteSplit: the remote reply shows a part of a split value`);
    held.setHeldSource(() => [v, home]);
    const r2 = await opsFor(`remote failed: ${home}`).setRemote('a', true);
    assert.ok(!String(r2.error).includes(home.slice(-12)), `${who}: remoteOpsSkip: a held home path is shown (cleaned before it was hidden): ${r2.error}`);
    const objOps = create({ known: () => true, open: async () => undefined, adapterOf: () => ({ capabilities: { remote: true }, isLive: () => true, setRemote: async () => ({ ok: false, error: new Error(`boom ${v}`) }) }) as never });
    const r4 = await objOps.setRemote('a', true);
    assert.strictEqual(r4.error, NEUTRAL, `${who}: remoteNonStringRaw: a non-string remote error is not the fixed sentence: ${r4.error}`);
    held.setHeldSource(() => { throw new Error('unreadable'); });
    const r3 = await opsFor(`remote failed: ${v}`).setRemote('a', true);
    assert.ok(!String(r3.error).includes(v), `${who}: remoteOpsSkip: a throwing getter shows the raw remote reply`);
  } finally {
    held.setHeldSource(undefined);
  }
}

/** The real `sandboxReason` cut (200, a word boundary, ends with `…`) through the four builders, the notice text and the refusal through `failText`: no part of the held phrase is left. */
function checkSandboxBuilders(m: Mods, who: string): void {
  const phrase = 'correct horse battery staple qzx9';
  const reason = sandboxReason('z '.repeat(85) + phrase + ' and more words after it')!;
  const pairs: Array<[string, string, string]> = [['copilot', copilotSandboxNotice(reason), copilotSandboxRefusal(reason)], ['claude', claudeSandboxNotice(reason), claudeSandboxRefusal(reason)]];
  m.held.setHeldSource(() => [phrase]);
  try {
    for (const [name, notice, refusal] of pairs) {
      assert.ok(m.held.hideHeld(notice, [phrase]).indexOf('correct') === -1, `${who}: noticeReasonFirst: the ${name} notice shows the start of a held value`);
      assert.ok(m.err.failText(new ShownError(refusal), 'agents').indexOf('correct') === -1, `${who}: noticeReasonFirst: the ${name} refusal shows the start of a held value through failText`);
    }
  } finally {
    m.held.setHeldSource(undefined);
  }
}

/** The replies of modules under `ipc/`: a model switch's own reason, and a failed character picture. */
async function checkSplitReplies(model: typeof import('../src/main/ipc/model'), chars: typeof import('../src/main/ipc/characters'), held: Mods['held'], who: string): Promise<void> {
  const short = 'tok' + rnd(10) + 'Z', rest = 'suf-' + rnd(10);
  const text = `the app said ${short}\u200b,${rest}`;
  held.setHeldSource(() => [short, `${short},${rest}`]);
  try {
    const ad = { isLive: () => true, setModel: async () => ({ status: 'refused', model: 'm1', message: text }) };
    const r = await model.setModelOp({ agents: new Map([['a', { id: 'a', adapterId: 'x' }]]), router: { forAgent: () => ad }, defaultId: 'x', models: async () => [{ id: 'm1', name: 'M' }], save: () => undefined } as never, 'a', { model: 'm1' });
    assert.strictEqual(r.result?.message, MARK, `${who}: modelReplySplit: the model reply shows a part of a split value`);
    assert.strictEqual(chars.safeGenerateError(new Error(text), []), MARK, `${who}: pictureErrorSplit: the picture error shows a part of a split value`);
  } finally { held.setHeldSource(undefined); }
}

(async () => {
  await check(await real(), 'real');
  checkCutSites((await real()).held);
  checkCutLast();
  checkSandboxBuilders(await real(), 'real');
  await checkRemoteOps((await real()).held, createRemoteOps, 'real');
  const fails = (name: string, f: () => void, says: RegExp): void => assert.throws(f, (e: Error) => says.test(e.message) || (assert.fail(`mutant ${name} failed at the wrong assert: ${e.message}`), true), `mutant ${name} survived`);
  const withSrc = (file: string, edit: (s: string) => string, crlf = false) => (f: string): string => { const s = crlf ? readSrc(f).replace(/\n/g, '\r\n') : readSrc(f); return f === file ? edit(s) : s; };
  // a Windows checkout (CRLF) reads the same: the real source passes, and the mutant still dies
  checkCutSites((await real()).held, (f) => readSrc(f).replace(/\n/g, '\r\n'));
  checkCutLast((f) => readSrc(f).replace(/\n/g, '\r\n'));
  const held = (await real()).held;
  const tail = (file: string, from: string, to: string) => (src: string): string => { assert.ok(src.includes(from), `mutant anchor ${from.slice(0, 40)}`); return src.replace(from, to); };
  fails('hintAfterReason', () => checkCutLast(withSrc('adapters/codex.ts', tail('', 'Codex said: ${r}`', 'Codex said: ${r}${linuxSandboxHint(r)}`'))), /noticeReasonFirst/);
  fails('noticeReasonFirst copilot', () => checkCutLast(withSrc('adapters/copilot.ts', tail('', 'Copilot said: ${reason}`', 'Copilot said: ${reason}. Nothing was sent.`'))), /noticeReasonFirst/);
  fails('noticeReasonFirst claude', () => checkCutLast(withSrc('adapters/claude.ts', tail('', 'Claude Code said: ${reason}`', 'Claude Code said: ${reason}. Nothing was sent.`'))), /noticeReasonFirst/);
  fails('remoteReasonFirst', () => checkCutLast(withSrc('adapters/claude.ts', tail('', 'Claude said: ${cleanRemoteError(e)}`', 'Claude said: (${cleanRemoteError(e)})`'))), /noticeReasonFirst/);
  const reasonOf150 = (s: string): string => { const t = s.replace(/\.slice\(0, 300\);(\r?\n)\1interface Live/, '.slice(0, 150);$1$1interface Live'); assert.notStrictEqual(t, s, 'mutant reasonOf150 found no anchor'); return t; };
  for (const crlf of [false, true]) fails(`reasonOf150${crlf ? ' (CRLF)' : ''}`, () => checkCutSites(held, withSrc('adapters/codex.ts', reasonOf150, crlf)), /below CUT_MIN_TEXT/);
  fails('newShortCut', () => checkCutSites(held, withSrc('adapters/claudeSdk.ts', (s) => s.replace('e.message.slice(0, 500)', 'e.message.slice(0, 150)'))), /cut sites/);
  fails('exprCut', () => checkCutSites(held, withSrc('adapters/claudeMap.ts', (s) => `${s}\nconst x = (y: string) => y.slice(0, TOOL_OUTPUT_CAP - 100);\n`)), /cut length|head cuts/);
  fails('substrCut', () => checkCutSites(held, withSrc('adapters/claudeMap.ts', (s) => `${s}\nconst x = (y: string) => y.substr(0, 150);\n`)), /head cuts/);
  fails('addedShortCut', () => checkCutSites(held, withSrc('adapters/map.ts', (s) => `${s}\nconst x = (y: string) => y.slice(0, 150);\n`)), /head cuts/);
  // main wires the choke points (main.ts cannot run here: no Electron)
  const main = fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'main.ts'), 'utf8');
  for (const s of ['const outward = createOutward(held);', 'setHeldSource(allHeldValues)', 'held: () => allHeldValues()']) assert.ok(main.includes(s), `main.ts keeps ${s}`);
  assert.ok(fs.readFileSync(path.join(__dirname, '..', '..', 'src', 'main', 'toolargs.ts'), 'utf8').includes('hideHeldInEvent(hideMcpEvent('), 'createOutward (toolargs.ts) keeps hideHeldInEvent(hideMcpEvent(');
  // issue #2443: the model reply and the picture error hide a split value whole, each with a mutant (a copy that hides with no split check)
  await checkSplitReplies(await load('ipc/model.js'), await load('ipc/characters.js'), (await real()).held, 'real');
  for (const [name, rel, from, to] of [
    ['modelReplySplit', 'ipc/model.js', '(0, heldvalues_1.hideHeldNow)(result.message, mcpshown_1.hideHeldText)', '(0, heldvalues_1.hideHeldNow)(result.message)'],
    ['pictureErrorSplit', 'ipc/characters.js', '(0, mcpshown_1.hideHeldText)(s, (0, heldvalues_1.heldNow)())', '(0, heldvalues_1.hideHeld)(s, (0, heldvalues_1.heldNow)())'],
  ]) {
    const src = fs.readFileSync(compiled(rel), 'utf8');
    assert.strictEqual(src.split(from).length, 2, `mutant ${name} applies once`);
    const copy = compiled(rel.replace(/\.js$/, `.${name}.js`));
    fs.writeFileSync(copy, src.replace(from, to));
    try {
      const mod = require(copy);
      await assert.rejects(checkSplitReplies(rel.includes('model') ? mod : await load('ipc/model.js'), rel.includes('model') ? await load('ipc/characters.js') : mod, (await real()).held, 'mutant'), (e: Error) => e.message.startsWith(`mutant: ${name}:`), `mutant ${name} survived`);
    } finally { fs.rmSync(copy, { force: true }); }
  }
  await mutant('startNoHide', 'agentops.js', 'throw (0, ipcerror_1.hideStartError)(err, opts, d.held)', 'throw err', /start error shows/);
  await mutant('optsValuesSkipped', 'ipcerror.js', '...(0, heldvalues_1.heldOfServers)(opts.mcpServers), ', '', /start error shows the (env|header) value/, true);
  await mutant('statusNotHidden', 'heldvalues.js', "x.type === 'status' ? 'intent'", "x.type === 'status' ? undefined", /status intent is not hidden/);
  await mutant('heldGetterOpen', 'ipcerror.js', 'return new shownerror_1.ShownError(heldvalues_1.HELD_UNCHECKED);', 'return err;', /throwing getter shows raw start text/, true);
  await mutant('surrogateThrows', 'heldvalues.js', 'catch {\n    return [];', 'catch (e) {\n    throw e;', /surrogateThrows/);
  await mutant('surrogateCopies', 'heldvalues.js', ', ...(0, redact_1.loneSurrogateCopies)(d)]', ']', /surrogateCopies/);
  await mutant('lowerPercent', 'heldvalues.js', 'return [u, ...(0, redact_1.lowerPercent)(u)]', 'return [u]', /lowerPercent/);
  await mutant('thresholdFive', 'heldvalues.js', "typeof v === 'string' && v.length >= 4 && !exports.NEVER_SECRET.test(v)).flatMap", "typeof v === 'string' && v.length >= 5 && !exports.NEVER_SECRET.test(v)).flatMap", /thresholdFive/);
  await mutant('overlapRemainder', 'heldvalues.js', 'to = Math.max(to, b);', 'to = to;', /overlapRemainder/);
  await mutant('overlapEndsEarlier', 'heldvalues.js', 'to = Math.max(to, b);', 'to = b;', /overlapRemainder/);
  await mutant('noticeTextShown', 'heldvalues.js', 'if (x.notice && typeof x.notice.text', 'if (false && typeof x.notice.text', /noticeTextShown/);
  await mutant('lockedSkipsUserList', 'heldvalues.js', 'd.appValuesFor?.(id) ?? []', '[]', /lockedSkipsUserList/);
  await mutant('hideUnlocks', 'heldvalues.js', 'd.noPrompt() ? d.secretValuesFor(id)', 'true ? d.secretValuesFor(id)', /hideUnlocks/);
  await mutant('cacheNeverExpires', 'heldvalues.js', 't - hit.at < 2000', 'true', /cacheNeverExpires/);
  await mutant('allHeldEmpty', 'heldvalues.js', 'all: () => [...d.agentIds()].flatMap(read)', 'all: () => []', /allHeldEmpty/);
  await mutant('outwardGetterEmpty', 'heldvalues.js', 'return { of,', 'return { of: () => [],', /outwardGetterEmpty/);
  await mutant('failTextNoHide', 'ipcerror.js', '(0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)', 'err.message', /failText shows a held value/);
  await mutant('hideAfterRedact', 'ipcerror.js', '(0, redact_1.maskHomePaths)((0, redact_1.redact)((0, mcpshown_1.hideHeldText)(err.message, [...more(), ...(0, heldvalues_1.heldNow)()], baseDir, cap)))', '(0, heldvalues_1.hideHeld)((0, redact_1.maskHomePaths)((0, redact_1.redact)(err.message)), (0, heldvalues_1.heldNow)())', /hideAfterRedact/);
  await mutant('cutPrefixShown', 'heldvalues.js', 'const q = cutPrefix(n, cutN, f, tableOf(f));', 'const q = 0;', /cutPrefixShown/);
  const INVISIBLE_JS = 'const INVISIBLE = new RegExp(`^(?:\\\\s|${redact_1.HIDDEN_CHARS.source})$`, \'u\');';
  await mutant('invisibleNotSkipped', 'heldvalues.js', INVISIBLE_JS, 'const INVISIBLE = /^[\\s]$/u;', /invisibleAfterCut/);
  await mutant('invisibleNarrowClass', 'heldvalues.js', INVISIBLE_JS, 'const INVISIBLE = /^[\\s\\p{Cc}\\p{Cf}]$/u;', /invisibleAfterCut.*U\+FE0F\)/);
  await mutant('ellipsisNotCut', 'heldvalues.js', '|| cutEndOf(text).ellipsis;', '|| false;', /ellipsisNotCut/);
  await mutant('remoteEventSkip', 'heldvalues.js', "x.type === 'remote' ? 'reason'", "x.type === 'remote' ? undefined", /remoteEventSkip/);
  { // remoteOpsSkip: a copy of remoteops.js that does not hide the reply
    const f = path.join(__dirname, '..', 'src', 'main', 'remoteops.js');
    const src = fs.readFileSync(f, 'utf8');
    assert.strictEqual(src.split('(0, heldvalues_1.hideHeldNow)(r.error, mcpshown_1.hideHeldText)').length, 2, 'mutant remoteOpsSkip applies once');
    const copy = path.join(path.dirname(f), 'remoteops.remoteOpsSkip.js');
    fs.writeFileSync(copy, src.replace('(0, heldvalues_1.hideHeldNow)(r.error, mcpshown_1.hideHeldText)', 'r.error'));
    try {
      await assert.rejects(checkRemoteOps((await real()).held, require(copy).createRemoteOps, 'remoteOpsSkip'), (e: Error) => /remoteOpsSkip/.test(e.message), 'mutant remoteOpsSkip survived');
    } finally {
      fs.rmSync(copy, { force: true });
    }
  }
  { // remoteSplit: the reply is hidden with no split check
    const f = path.join(__dirname, '..', 'src', 'main', 'remoteops.js');
    const src = fs.readFileSync(f, 'utf8');
    assert.strictEqual(src.split('(0, heldvalues_1.hideHeldNow)(r.error, mcpshown_1.hideHeldText)').length, 2, 'mutant remoteSplit applies once');
    const copy = path.join(path.dirname(f), 'remoteops.remoteSplit.js');
    fs.writeFileSync(copy, src.replace('(0, heldvalues_1.hideHeldNow)(r.error, mcpshown_1.hideHeldText)', '(0, heldvalues_1.hideHeldNow)(r.error)'));
    try {
      await assert.rejects(checkRemoteOps((await real()).held, require(copy).createRemoteOps, 'remoteSplit'), (e: Error) => /remoteSplit/.test(e.message), 'mutant remoteSplit survived');
    } finally {
      fs.rmSync(copy, { force: true });
    }
  }
  { // remoteNonStringRaw: the old expression, a non-string error goes to cleanRemoteError
    const f = path.join(__dirname, '..', 'src', 'main', 'remoteops.js');
    const src = fs.readFileSync(f, 'utf8');
    const from = ': r?.error === undefined ? undefined : heldvalues_1.HELD_UNCHECKED_NEUTRAL';
    assert.strictEqual(src.split(from).length, 2, 'mutant remoteNonStringRaw applies once');
    const copy = path.join(path.dirname(f), 'remoteops.remoteNonStringRaw.js');
    fs.writeFileSync(copy, src.replace(from, ': r?.error'));
    try {
      await assert.rejects(checkRemoteOps((await real()).held, require(copy).createRemoteOps, 'remoteNonStringRaw'), (e: Error) => /remoteNonStringRaw/.test(e.message), 'mutant remoteNonStringRaw survived');
    } finally {
      fs.rmSync(copy, { force: true });
    }
  }
  await mutant('suffixBack', 'heldvalues.js', 'if (!spans.length)\n        return text;', 'if (text.startsWith(forms[0].slice(-4))) spans.push([0, 4]);\n    if (!spans.length)\n        return text;', /suffixBack/);
  await mutant('prefixOnShort', 'heldvalues.js', 'return text.length >= exports.CUT_MIN_TEXT ||', 'return true ||', /prefixOnShort/);
  await mutant('nowCatchRaw', 'heldvalues.js', 'try {\n        return hideText(text, heldNow());\n    }\n    catch {\n        return exports.HELD_UNCHECKED_NEUTRAL;', 'try {\n        return hideText(text, heldNow());\n    }\n    catch {\n        return text;', /nowCatchRaw/);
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
  { // a lone surrogate in a held value (built at run time) must not blank the text
    const lone = 'example' + rnd(4) + String.fromCharCode(0xd800);
    const other = 'oth' + '-' + rnd(10);
    const shown = `ok ${lone} and ${other} end`;
    assert.doesNotThrow(() => h(shown, [lone, other]), `${who}: surrogateThrows: a held value with a lone surrogate must not throw`);
    assert.strictEqual(h(shown, [lone, other]), `ok ${MARK} and ${MARK} end`, `${who}: surrogateThrows: a held value with a lone surrogate is hidden as sent and another is too`);
    // a child's env or a UTF-8 pipe turns the lone surrogate into U+FFFD: the echo is still hidden (copies, URL and Windows forms)
    const fffd = lone.slice(0, -1) + '\uFFFD';
    const echoes: Array<[string, string]> = [
      ['the U+FFFD copy', fffd], ['its URL form', encodeURIComponent(fffd)], ['the Buffer round trip', Buffer.from(lone).toString()],
      ['one U+FFFD per WTF-8 byte', lone.slice(0, -1) + '\uFFFD\uFFFD\uFFFD'], ['the WTF-8 percent form', encodeURIComponent(lone.slice(0, -1)) + '%ED%A0%80'],
    ];
    const low = 'p@ss' + 'wo/rd&' + rnd(6);
    assert.strictEqual(h(`ok ${encodeURIComponent(low).toLowerCase()} end`, [low]), `ok ${MARK} end`, `${who}: lowerPercent: a lowercase-escaped value is hidden`);
    echoes.push(['the lowercase WTF-8 percent form', encodeURIComponent(lone.slice(0, -1)) + '%ed%a0%80']);
    for (const [what, e] of echoes) assert.strictEqual(h(`ok ${e} end`, [lone]), `ok ${MARK} end`, `${who}: surrogateCopies: ${what} is hidden`);
    assert.strictEqual(h('plain text here', [lone, other]), 'plain text here', `${who}: surrogateThrows: ordinary text is shown`);
  }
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
    appValuesFor: () => [user],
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
  t += 1999;
  reader.of('a1');
  assert.strictEqual(unlocks, n, `${who}: the 2 s cache re-reads on every event`);
  t += 1; // a list changed on disk gives no signal: after 2 s it is read again
  reader.of('a1');
  assert.strictEqual(unlocks, n + 1, `${who}: cacheNeverExpires: the values are not read again after 2 s`);
}
