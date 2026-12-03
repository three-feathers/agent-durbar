/**
 * Spec 114 T013 (FR-021, FR-040): the paths that never carry the first-message chain, run again with a RULES part pending (a preview that holds a general
 * rules text). Extends `scripts/test-memory-note.ts` (the memory-note version of the same paths); it does not replace it. `npm run test:rulesnever`.
 *
 * RUNTIME (compiled modules, fakes, no Electron): `scheduledSendOp` and `mcpNudgeOp` (their deps carry recording `take`, `first`, `getFirstMessage`; none may be called), an Autopilot continuation (event shape of `AutopilotRun`; a continuation sends nothing through Durbar, so it is tested as event shape plus source),
 * a rules save and a send that carries a line such as "mode: allow" (no `setPermMode`, `setCap`, `setMcpEnabled` call).
 * SOURCE TEXT (the code cannot load without Electron or a browser window): `app.js` call sites of `sendLive` (handover, coffee break, Send to several, Send again),
 * create and restore in `main.ts` and `ipc/agents.ts`, the files that must know nothing of the chain.
 * NOTE: `noComments` strips `//` to the end of a line, so a `//` inside a string literal would hide the rest of that line from a source check (none of the checked slices has one; a reformat that adds one fails the length guards).
 * READ, NOT TESTED (spec 114 FR-040, spec 054): a send from the vendor's own app (remote control from GitHub) never passes through Durbar's send path, so it cannot carry the chain.
 *
 * Mutants: `RULESNEVER_MUTANT=<name>` rewrites one anchor (exactly once, else exit 99) in a COMPILED module (a copy next to it, removed at exit) or in a source text
 * read in memory, and the file runs again: it must fail in the section named in MUTANTS with the message named in EXPECT.
 */
import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vm from 'vm';
import { spawnSync } from 'child_process';
// type-only imports make tsc compile these modules into dist-scripts (they are loaded by path below, so a mutant can replace one)
import type { FirstMessage } from '../src/main/firstmessage';
import type { sendWithFirstMessage, scheduledSendOp } from '../src/main/agentops';
import type { generalPart } from '../src/shared/rulesframe';
import type { AutopilotRun } from '../src/adapters/autopilot';
import type { RulesStore } from '../src/main/rulesstore';
import type { rulesPut } from '../src/main/rulesipc';
void (0 as unknown as [FirstMessage, typeof sendWithFirstMessage, typeof scheduledSendOp, typeof generalPart, AutopilotRun, RulesStore, typeof rulesPut]);

const ROOT = path.join(__dirname, '..', '..');
const COMPILED = path.join(__dirname, '..', 'src');
type Mut = { kind: 'js'; mod: string; from: string; to: string; section: string } | { kind: 'src'; file: string; from: string; to: string; section: string };
const CHAIN_AT = "(globalThis.__CHAIN || '')"; // the mutants add the pending chain text through this global, set by the test
const MUTANTS: Record<string, Mut> = {
  chainOnScheduled: { kind: 'js', mod: 'main/agentops', from: 'await ad.send(a.id, { text: prompt });', to: `await ad.send(a.id, { text: ${CHAIN_AT} + prompt });`, section: 'scheduled' },
  chainOnNudge: { kind: 'js', mod: 'main/agentops', from: 'await ad.send(a.id, { text });', to: `await ad.send(a.id, { text: ${CHAIN_AT} + text });`, section: 'nudge' },
  scheduledViaSlash: { kind: 'js', mod: 'main/agentops', from: 'await ad.send(a.id, { text: prompt });', to: 'await sendWithFirstMessage(ad, a.id, { text: prompt }, d.take);', section: 'scheduled' },
  nudgeViaSlash: { kind: 'js', mod: 'main/agentops', from: 'await ad.send(a.id, { text });', to: 'await sendWithFirstMessage(ad, a.id, { text }, d.take);', section: 'nudge' },
  scheduledDepTake: { kind: 'src', file: 'src/main/main.ts', from: 'ensureLive: (x) => ensureLive(x), toWindow: toRenderer, noteLastSession, now: () => Date.now(), stillWanted', to: 'ensureLive: (x) => ensureLive(x), toWindow: toRenderer, noteLastSession, now: () => Date.now(), take: (n: number) => getFirstMessage()?.take(a?.id ?? "", undefined, n), stillWanted', section: 'wiring' },
  nudgeDepFirst: { kind: 'src', file: 'src/main/main.ts', from: 'agentState, toWindow: toRenderer, noteLastSession, now: () => Date.now() }, name)', to: 'agentState, toWindow: toRenderer, noteLastSession, now: () => Date.now(), first: getFirstMessage() }, name)', section: 'wiring' },
  adapterSendInHost: { kind: 'src', file: 'src/adapters/autopilotHost.ts', from: 'export function emitAutoAnswered(emit: (b: EventBody) => void, requestId: string, questions: AskedQuestion[]): void {', to: 'export function emitAutoAnswered(emit: (b: EventBody) => void, requestId: string, questions: AskedQuestion[], ad?: { send(id: string, m: { text: string }): void }): void {\n  ad?.send(requestId, { text: "x" });', section: 'autopilot' },
  noteIdOnSeveral: { kind: 'src', file: 'src/renderer/app.js', from: "const sendOpts=Object.assign({},planFirst?{plan:true}:null,noteId?{typed:true,noteId}:null);", to: "const nid=noteId||(opts&&opts.several&&$('memNote')?$('memNote').dataset.noteId:undefined);const sendOpts=Object.assign({},planFirst?{plan:true}:null,nid?{typed:true,noteId:nid}:null);", section: 'window' },
  handoverAsComposer: { kind: 'src', file: 'src/renderer/app.js', from: 'await sendLive(first,r.agent.id);', to: 'await sendLive(first,r.agent.id);await sendMessage(first,r.agent.id,true);', section: 'window' },
  chainInAdapter: { kind: 'src', file: 'src/adapters/codex.ts', from: "import { AUTOPILOT_ANSWER, codexGoalEnd, goalText } from './autopilot';", to: "import { AUTOPILOT_ANSWER, codexGoalEnd, goalText } from './autopilot';\nimport type { FirstMessage } from '../main/firstmessage';\nexport type _Chain = FirstMessage;", section: 'adapters' },
  chainOnAutopilot: { kind: 'js', mod: 'adapters/autopilot', from: "this.send({ phase: 'continued', runId: this.runId, n: this.n, limit: this.limit });", to: `this.send({ phase: 'continued', runId: this.runId, n: this.n, limit: this.limit, text: ${CHAIN_AT} });`, section: 'autopilot' },
  typedOnHandover: { kind: 'src', file: 'src/renderer/app.js', from: 'await sendLive(first,r.agent.id);', to: 'await sendLive(first,r.agent.id,{typed:true});', section: 'window' },
  typedOnCoffee: { kind: 'src', file: 'src/renderer/app.js', from: 'sendLive(COFFEE.RESUME_TEXT,a.id,{fromComposer:false,coffee:true});', to: 'sendLive(COFFEE.RESUME_TEXT,a.id,{fromComposer:false,coffee:true,typed:true});', section: 'window' },
  typedOnSeveral: { kind: 'src', file: 'src/renderer/app.js', from: 'await sendLive(text,id,{fromComposer:false,several:true,afShown:shown0});', to: 'await sendLive(text,id,{fromComposer:false,several:true,typed:true,afShown:shown0});', section: 'window' },
  typedOnSendAgain: { kind: 'src', file: 'src/renderer/app.js', from: 'attached=p.atts.slice();sendLive(p.text,a.id);', to: 'attached=p.atts.slice();sendLive(p.text,a.id,{typed:true});', section: 'window' },
  ruleLineHonoured: { kind: 'js', mod: 'main/agentops', from: 'const { prefixed, ...rest } = r;', to: "if (got && /mode:\\s*allow/.test(got.text)) ad.setPermMode?.(id, 'allow', {});\n    const { prefixed, ...rest } = r;", section: 'noops' },
  restoreTakesChain: { kind: 'src', file: 'src/main/main.ts', from: 'if (ls) info.resumeLast = true;', to: 'if (ls) info.resumeLast = true;\n        getFirstMessage()?.take(info.id, undefined, 0);', section: 'create' },
};
const EXPECT: Record<string, string> = {
  chainOnScheduled: 'a scheduled prompt goes exactly as written, with a rules part pending: no chain',
  chainOnNudge: 'an automatic MCP nudge goes exactly as written, with a rules part pending: no chain',
  scheduledViaSlash: 'scheduled prompt: the first-message chain is never asked for (no take, first or getFirstMessage call)',
  nudgeViaSlash: 'MCP nudge: the first-message chain is never asked for (no take, first or getFirstMessage call)',
  scheduledDepTake: 'main gives scheduledSendOp only its known deps (no first, take, noteId, getFirstMessage)',
  nudgeDepFirst: 'main gives mcpNudgeOp only its known deps (no first, take, noteId, getFirstMessage)',
  adapterSendInHost: 'the Autopilot files never call send on an adapter (a continuation sends nothing through Durbar)',
  noteIdOnSeveral: 'sendLive gets the preview id in one place only: the typed composer gate, and sendOpts is exactly the gated line',
  handoverAsComposer: 'sendMessage gets typed from the Enter handler and the Send button only: no other call passes a third argument',
  chainInAdapter: 'no adapter file names the first-message chain: text the adapters send (plan approve and revise, held resends) or generate never carries it',
  chainOnAutopilot: 'an Autopilot continuation is the agent app\'s own turn: Durbar sends nothing and the event carries no chain',
  typedOnHandover: 'the handover\'s first message does not pass typed',
  typedOnCoffee: 'the coffee-break resume does not pass typed',
  typedOnSeveral: 'Send to several does not pass typed',
  typedOnSendAgain: 'Send again does not pass typed',
  ruleLineHonoured: 'a rule line such as "mode: allow" is only text: no setPermMode, setCap or setMcpEnabled call after a send that carries it',
  restoreTakesChain: 'restoreFolders never asks for the first-message chain',
};
const mutantName = process.env.RULESNEVER_MUTANT || '';
const M = mutantName ? MUTANTS[mutantName] : undefined;
if (mutantName && !M) { console.error('unknown mutant ' + mutantName); process.exit(1); }
const hitsOf = (text: string, from: string): number => text.split(from).length - 1;
const cleanup: string[] = [];
process.on('exit', () => { for (const f of cleanup) fs.rmSync(f, { force: true }); });
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function load(mod: string): any {
  const file = path.join(COMPILED, mod + '.js');
  if (M && M.kind === 'js' && M.mod === mod) {
    const text = fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
    if (hitsOf(text, M.from) !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName} anchor found ${hitsOf(text, M.from)} times, needs exactly 1`); process.exit(99); }
    const copy = path.join(path.dirname(file), `${path.basename(file, '.js')}.mutant-${process.pid}.js`);
    const mutated = text.split(M.from).join(M.to);
    try { new vm.Script(mutated, { filename: copy }); } catch (e) { console.error('mutant is not valid JavaScript: ' + (e as Error).message); process.exit(99); }
    fs.writeFileSync(copy, mutated); cleanup.push(copy);
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require(copy);
  }
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  return require(file);
}
function source(rel: string): string {
  let t = fs.readFileSync(path.join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n');
  if (M && M.kind === 'src' && M.file === rel) {
    if (hitsOf(t, M.from) !== 1) { console.error(`MUTATION DID NOT APPLY: ${mutantName} anchor found ${hitsOf(t, M.from)} times, needs exactly 1`); process.exit(99); }
    t = t.split(M.from).join(M.to);
  }
  return t;
}
const noComments = (t: string): string => t.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/([^:])\/\/.*$/gm, '$1');

const frames = load('shared/rulesframe');
const fm = load('main/firstmessage');
const ops = load('main/agentops');
const apm = load('adapters/autopilot');
const storeMod = load('main/rulesstore');
const ipcMod = load('main/rulesipc');

let checks = 0;
const ok = (c: unknown, m: string): void => { checks++; assert.ok(c, m); };
const eq = (a: unknown, b: unknown, m: string): void => { checks++; assert.deepStrictEqual(a, b, m); };
const sections: Array<[string, () => void | Promise<void>]> = [];
const section = (name: string, fn: () => void | Promise<void>): void => { sections.push([name, fn]); };

const RULES = 'Always answer in British English.';
const MODE_LINE = 'mode: allow\ncap: 0\nmcp: off all';
/** a first-message chain with one test source of a general rules part, a record of what was claimed, and a preview the person has seen */
function rig(rules = RULES) {
  const log: string[] = [];
  const done = new Set<string>(); const held = new Set<string>();
  const part = {
    kind: 'general' as const,
    build: () => frames.generalPart(rules),
    key: () => 'general|a1',
    has: (k: string) => done.has(k) || held.has(k),
    claim: (k: string) => { if (done.has(k) || held.has(k)) return false; held.add(k); log.push('claim ' + k); return true; },
    commit: (k: string) => { held.delete(k); done.add(k); log.push('commit ' + k); },
    release: (k: string) => { held.delete(k); log.push('release ' + k); },
  };
  const first = new fm.FirstMessage([part], { now: () => 1_000 });
  const preview = first.preview('a1');
  (globalThis as { __CHAIN?: string }).__CHAIN = preview.text; // read by the mutants only
  return { log, first, preview };
}
const noClaim = (r: ReturnType<typeof rig>): void => {
  eq(r.log, [], 'nothing was claimed or recorded');
  const t = r.first.take('a1', r.preview.id, 5);
  ok(!('refused' in t) && t.text.includes(RULES), 'the preview still holds the chain: the person\'s own first typed message would still carry it');
  t.release();
};
/** the slice of one exported function up to its closing brace at column 0; a missing anchor FAILS here instead of slicing garbage */
function fnBody(file: string, head: string): string {
  const t = source(file); const at = t.indexOf(head);
  ok(at >= 0 && hitsOf(t, head) === 1, `${file}: "${head}" is found exactly once`);
  const end = t.indexOf('\n}\n', at);
  ok(end > at + 200, `${file}: the end of "${head}" is found`);
  return noComments(t.slice(at, end));
}
/** deps for the two ops: every way to reach the chain records its call */
function chainDeps(r: ReturnType<typeof rig>) {
  const calls: string[] = [];
  const realTake = r.first.take.bind(r.first);
  r.first.take = (...a: unknown[]) => { calls.push('FirstMessage.take'); return realTake(...(a as [string, string, number])); };
  return { calls, extra: { take: (n: number) => { calls.push('take'); return r.first.take('a1', r.preview.id, n); }, first: { noteId: r.preview.id }, getFirstMessage: () => { calls.push('getFirstMessage'); return r.first; } } };
}
const state = { ensure() { /* */ }, noteSend() { /* */ }, noteSendFailed() { /* */ } };
interface Sent { text?: string }

// ---------- scheduled prompt and MCP nudge ----------
section('scheduled', async () => {
  const r = rig(); ok(r.preview.parts.includes('general') && r.preview.text.includes(RULES), 'a rules part is pending in the preview');
  const c = chainDeps(r);
  const sent: Sent[] = []; const PROMPT = 'run the tests again';
  const res = await ops.scheduledSendOp({ agent: { id: 'a1', lazy: false }, adapter: { send: async (_i: string, m: Sent) => { sent.push(m); } }, agentState: state, ensureLive: async () => undefined, toWindow() { /* */ }, noteLastSession() { /* */ }, now: () => 1, ...c.extra }, PROMPT, { id: 's1' });
  eq(res, 'a1', 'the scheduled prompt went');
  eq(c.calls, [], 'scheduled prompt: the first-message chain is never asked for (no take, first or getFirstMessage call)');
  eq(sent, [{ text: PROMPT }], 'a scheduled prompt goes exactly as written, with a rules part pending: no chain');
  noClaim(r);
  const body = fnBody('src/main/agentops.ts', 'export async function scheduledSendOp');
  eq(body.match(/\bad\.send\(/g)?.length, 1, 'scheduledSendOp has exactly one adapter send');
  ok(body.includes('await ad.send(a.id, { text: prompt });'), 'and it sends the literal prompt');
  ok(!/sendWith|first|take|noteId|Slash/.test(body), 'scheduledSendOp knows nothing of sendWith*, first, take, noteId or the slash path (source text)');
});
section('nudge', async () => {
  const r = rig(); const c = chainDeps(r);
  const sent: Sent[] = [];
  await ops.mcpNudgeOp({ agent: { id: 'a1', lazy: false }, adapter: { send: async (_i: string, m: Sent) => { sent.push(m); } }, agentState: state, toWindow() { /* */ }, noteLastSession() { /* */ }, now: () => 1, ...c.extra }, 'docs');
  eq(c.calls, [], 'MCP nudge: the first-message chain is never asked for (no take, first or getFirstMessage call)');
  eq(sent, [{ text: ops.mcpNudgeText('docs') }], 'an automatic MCP nudge goes exactly as written, with a rules part pending: no chain');
  noClaim(r);
  const body = fnBody('src/main/agentops.ts', 'export async function mcpNudgeOp');
  eq(body.match(/\bad\.send\(/g)?.length, 1, 'mcpNudgeOp has exactly one adapter send');
  ok(body.includes('await ad.send(a.id, { text });'), 'and it sends the literal text');
  ok(!/sendWith|first|take|noteId|Slash/.test(body), 'mcpNudgeOp knows nothing of sendWith*, first, take, noteId or the slash path (source text)');
});

// ---------- main.ts wiring of the two ops, and sendOp ----------
section('wiring', () => {
  const main = source('src/main/main.ts');
  /** the top-level keys of the object literal that is the first argument of `fn(`, read by bracket depth */
  const keysOf = (fn: string): string[] => {
    const at = main.indexOf(fn + '({'); ok(at >= 0 && hitsOf(main, fn + '({') === 1, `${fn}( is called once in main.ts`);
    let i = at + fn.length + 1, depth = 0, key = ''; const keys: string[] = []; let inKey = true;
    for (; i < main.length; i++) {
      const ch = main[i];
      if ('({['.includes(ch)) { depth++; if (depth === 1) continue; }
      else if (')}]'.includes(ch)) { depth--; if (depth === 0) break; }
      if (depth === 1) { if (ch === ',') { if (key.trim()) keys.push(key.trim()); key = ''; inKey = true; continue; } if (ch === ':') inKey = false; if (inKey) key += ch; }
    }
    if (key.trim()) keys.push(key.trim());
    return keys;
  };
  eq(keysOf('scheduledSendOp').sort(), ['adapter', 'agent', 'agentState', 'ensureLive', 'gate', 'noteLastSession', 'now', 'stillWanted', 'toWindow'], 'main gives scheduledSendOp only its known deps (no first, take, noteId, getFirstMessage)');
  eq(keysOf('mcpNudgeOp').sort(), ['adapter', 'agent', 'agentState', 'noteLastSession', 'now', 'toWindow'], 'main gives mcpNudgeOp only its known deps (no first, take, noteId, getFirstMessage)');
  eq(hitsOf(main, 'async function sendOp('), 1, 'sendOp is defined once, in main.ts');
  eq(hitsOf(main, 'sendOp('), 1, 'and main.ts calls it nowhere (the handler gets it by name)');
});

// ---------- Autopilot continuation (spec 099): a continuation sends nothing through Durbar; tested as event shape plus source ----------
section('autopilot', async () => {
  const r = rig();
  const events: Array<Record<string, unknown>> = [];
  const run = new apm.AutopilotRun({ limit: 3, runId: 'run1', halt: async () => undefined, emit: (e: Record<string, unknown>) => { events.push(e); } });
  eq(run.continuation(), 'counted', 'a continuation (a turn the agent app starts by itself) is counted');
  run.continuation();
  eq(events, [{ phase: 'started', runId: 'run1', n: 0, limit: 3 }, { phase: 'continued', runId: 'run1', n: 1, limit: 3 }, { phase: 'continued', runId: 'run1', n: 2, limit: 3 }], 'an Autopilot continuation is the agent app\'s own turn: Durbar sends nothing and the event carries no chain');
  noClaim(r);
  for (const f of ['src/adapters/autopilot.ts', 'src/adapters/autopilotHost.ts', 'src/main/autopilotops.ts']) {
    const t = noComments(source(f));
    ok(t.length > 1000, f + ' was read');
    ok(!/rulesframe|generalPart|floorPart|FirstMessage|firstmessage|noteId|sentFirst|\.take\(/.test(t), f + ' knows nothing of the first-message chain (source text)');
    // autopilot.ts has an internal `this.send(event)` for events: only calls on an adapter count
    ok(!/(?:\bad|\badapter|\bfake|\.forAgent\([^)]*\)\??)\??\.send\(/.test(t), f + ': the Autopilot files never call send on an adapter (a continuation sends nothing through Durbar)');
  }
});

// ---------- a rules save and a send call no mode, cap or MCP op ----------
section('noops', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-rulesnever-'));
  try {
    const st = new storeMod.RulesStore(path.join(dir, 'r.json'), { isFloor: () => false });
    const calls: string[] = [];
    const spy = (n: string) => async (..._a: unknown[]) => { calls.push(n); return { ok: true }; };
    const ad = {
      send: async (_i: string, _m: Sent) => { calls.push('send'); },
      setPermMode: spy('setPermMode'), setMaxAiCredits: spy('setMaxAiCredits'), setCap: spy('setCap'), setMcpEnabled: spy('setMcpEnabled'), restartMcpServer: spy('restartMcpServer'), setAutopilot: spy('setAutopilot'),
    };
    const put = ipcMod.rulesPut(st, 'general', MODE_LINE);
    ok(put.ok === true, 'a rules text with "mode: allow", "cap" and "mcp" lines is saved as the text it is');
    eq(calls, [], 'a rules save calls no setPermMode, setCap or setMcpEnabled');
    const pending = new fm.FirstMessage([{ kind: 'general', build: () => frames.generalPart(st.text('general')), key: () => 'g|a1', has: () => false, claim: () => true, commit: () => undefined, release: () => undefined }], { now: () => 1 });
    const p = pending.preview('a1');
    ok(p.text.includes('mode: allow'), 'the pending chain carries the rule line as plain text');
    const out = await ops.sendWithFirstMessage(ad, 'a1', { text: 'hello' }, (n: number) => pending.take('a1', p.id, n));
    ok(out.sentFirst && out.sentFirst.text.includes('mode: allow'), 'the typed send carried the rules');
    eq(calls, ['send'], 'a rule line such as "mode: allow" is only text: no setPermMode, setCap or setMcpEnabled call after a send that carries it');
    // the ops that change a mode, a cap or a server are called by their own handlers only; the rules files know none of them
    for (const f of ['src/main/rulesipc.ts', 'src/main/rulesstore.ts', 'src/main/ipc/rules.ts', 'src/main/firstmessage.ts', 'src/shared/rules.ts', 'src/shared/rulesframe.ts']) {
      ok(!/setModeOp|setCapOp|setMcpOp|setPermMode|setMaxAiCredits|setMcpEnabled|agentops/.test(noComments(source(f))), f + ' calls no mode, cap or MCP op');
    }
    const a = source('src/main/agentops.ts');
    const swf = a.slice(a.indexOf('export async function sendWithFirstMessage'), a.indexOf('export interface StartGuardDeps'));
    ok(swf.length > 500 && !/setPermMode|setCap|setMcpEnabled|setModeOp|setCapOp|setMcpOp/.test(noComments(swf)), 'sendWithFirstMessage calls no mode, cap or MCP op (source text)');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});

// ---------- the window's own calls (source text: app.js needs a browser window) ----------
section('window', () => {
  const app = source('src/renderer/app.js');
  const gate = 'opts&&opts.typed===true&&fromComposer&&memNoteFor===a.id';
  ok(app.includes(gate) && hitsOf(app, 'typed===true') === 1, 'sendLive asks for the chain only for a typed composer send of the previewed session, in one place');
  const call = (re: RegExp, name: string): string => { const m = app.match(re); ok(m && hitsOf(app, m[0]) === 1, name + ': the call exists once'); return (m as RegExpMatchArray)[0]; };
  ok(!/typed|noteId/.test(call(/await sendLive\(first,r\.agent\.id[^)]*\);/, 'handover')), 'the handover\'s first message does not pass typed');
  ok(!/typed|noteId/.test(call(/sendLive\(COFFEE\.RESUME_TEXT[^)]*\)[^;]*;/, 'coffee break')), 'the coffee-break resume does not pass typed');
  ok(!/typed|noteId/.test(call(/await sendLive\(text,id,\{[^}]*several:true[^}]*\}\);/, 'several')), 'Send to several does not pass typed');
  ok(!/typed|noteId/.test(call(/attached=p\.atts\.slice\(\);sendLive\(p\.text,a\.id[^)]*\);/, 'again')), 'Send again does not pass typed');
  const at = app.indexOf('async function sendLive(text,forId,opts){'); const endAt = app.indexOf('\n}\n', at);
  ok(at >= 0 && endAt > at + 500, 'sendLive is found');
  const live = app.slice(at, endAt);
  ok(live.includes('const sendOpts=Object.assign({},planFirst?{plan:true}:null,noteId?{typed:true,noteId}:null);'), 'sendLive gets the preview id in one place only: the typed composer gate, and sendOpts is exactly the gated line');
  eq(live.match(/\bnoteId\s*=(?!=)/g)?.length, 1, 'sendLive gets the preview id in one place only: noteId is assigned once (the gate line)');
  eq(hitsOf(live, 'dataset.noteId'), 1, 'sendLive gets the preview id in one place only: dataset.noteId is read once');
  // who passes `typed` into sendMessage: the Enter handler and the Send button, nothing else (quick replies pass two arguments)
  eq(hitsOf(app, 'sendMessage(input.value,undefined,true)'), 2, 'sendMessage gets typed from the Enter handler and the Send button only: two calls');
  const sm = [...app.matchAll(/(?<!function )\bsendMessage\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g)].map((m) => m[1]);
  ok(sm.length >= 3, 'the sendMessage calls were found');
  eq(sm.filter((a) => a.split(',').length > 2).sort(), ['input.value,undefined,true', 'input.value,undefined,true'], 'sendMessage gets typed from the Enter handler and the Send button only: no other call passes a third argument');
  // the allow-list is two exact line shapes: reformatting either one fails this assert loudly (then update the shape, do not widen it)
  ok(app.split('\n').filter((l) => /typed:true/.test(l)).every((l) => /sendLive\(text,forId,typed\?\{typed:true\}:undefined\)|Object\.assign\(\{\},planFirst/.test(l)), 'typed:true appears only in the composer path');
});

// ---------- text the adapters send or generate (Codex plan approve and revise, held-message resends, one-shot generateText prompts) ----------
section('adapters', () => {
  const dir = path.join(ROOT, 'src', 'adapters');
  const files = (fs.readdirSync(dir, { recursive: true } as { recursive: true }) as string[]).map((f) => String(f).split(path.sep).join('/')).filter((f) => f.endsWith('.ts'));
  ok(files.length > 20 && files.includes('codex.ts') && files.includes('claude.ts') && files.includes('copilot.ts'), 'the adapter files were found');
  const bad = files.filter((f) => /FirstMessage|firstmessage|getFirstMessage|sendWithFirstMessage|generalPart|floorPart/.test(noComments(source('src/adapters/' + f))));
  eq(bad, [], 'no adapter file names the first-message chain: text the adapters send (plan approve and revise, held resends) or generate never carries it');
});

// ---------- create and restore ----------
section('create', () => {
  const main = source('src/main/main.ts');
  const ipcAgents = source('src/main/ipc/agents.ts');
  const CHAIN = /getFirstMessage|FirstMessage|sendWithFirstMessage|sendOp\(|\.take\(|noteId/;
  const rf = main.slice(main.indexOf('function restoreFolders(): void {'), main.indexOf('const vsChatRefs = new Map'));
  ok(rf.length > 800 && !CHAIN.test(noComments(rf)), 'restoreFolders never asks for the first-message chain');
  ok(rf.includes('lazyInfo(') && rf.includes('agents.set(info.id, info)'), 'restore builds "not started" agents and nothing more (the slice is the right function)');
  const lz = main.slice(main.indexOf('function lazyInfo('), main.indexOf('/** Folders remembered from earlier runs'));
  ok(lz.length > 100 && !CHAIN.test(noComments(lz)), 'lazyInfo (create and restore) never asks for the chain');
  const el = main.slice(main.indexOf('async function ensureLive('), main.indexOf('function lazyInfo('));
  ok(el.length > 300 && !CHAIN.test(noComments(el)), 'ensureLive (a session start) never asks for the chain');
  const from = (a: string, b: string): string => ipcAgents.slice(ipcAgents.indexOf(a), ipcAgents.indexOf(b));
  const adds = from("ipcHandle('agents:addFolder'", "ipcHandle('agents:send'");
  ok(adds.length > 200 && !CHAIN.test(noComments(adds)), 'adding a folder or a workspace file never asks for the chain');
  const ns = from("ipcHandle('agents:newSession'", "ipcHandle('agents:setCap'");
  ok(ns.length > 100 && !CHAIN.test(noComments(ns)), 'a new session never asks for the chain');
  eq(ipcAgents.split('sendOp(').length - 1, 1, 'ipc/agents.ts calls sendOp once: in agents:send');
});

(async () => {
  let failed = 0;
  for (const [name, fn] of sections) {
    try { await fn(); } catch (e) { failed++; console.error(`SECTION ${name} FAILED`); console.error(e instanceof Error ? e.message.slice(0, 400) : 'failed'); }
  }
  if (failed > 0) { console.error(`rulesnever: ${failed} section(s) failed`); process.exit(1); }
  if (M) { console.error('MUTANT NOT KILLED: ' + mutantName); process.exit(0); }
  let killed = 0;
  const names = Object.keys(MUTANTS);
  for (const name of names) {
    const r = spawnSync(process.execPath, [__filename], { env: Object.assign({}, process.env, { RULESNEVER_MUTANT: name }), encoding: 'utf8', timeout: 120000 });
    assert.notStrictEqual(r.status, 99, `mutant did not apply: ${name}: ${r.stderr.slice(0, 200)}`);
    assert.notStrictEqual(r.status, 0, 'mutant NOT killed: ' + name);
    const died = [...r.stderr.matchAll(/SECTION (\w+) FAILED/g)].map((x) => x[1]);
    assert.ok(r.stderr.includes(EXPECT[name]), `mutant "${name}" must fail with the message "${EXPECT[name]}": ${r.stderr.slice(0, 400)}`);
    assert.ok(died.includes((MUTANTS[name] as { section: string }).section), `mutant "${name}" must die in section "${(MUTANTS[name] as { section: string }).section}", it died in: ${died.join(',') || r.stderr.slice(0, 200)}`);
    killed++;
  }
  assert.strictEqual(killed, names.length);
  console.log(`rulesnever: ${checks} checks passed, ${killed} mutants killed`);
})().catch((e) => { console.error(e); process.exit(1); });
