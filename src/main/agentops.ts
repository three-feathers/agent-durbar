/**
 * The bodies of the IPC handlers that decide what happens when an agent's adapter lacks a member, plus the restore filter
 * (spec 012 FR-054). Moved verbatim from `main.ts` and `mcpipc.ts` so they can be tested: no Electron, no file system.
 */
import type { AdapterRouter } from '../adapters/router';
import type { AgentAdapter, AgentEvent, AgentMessage, StartOptions } from '../adapters/types';
import { LINE_UNCONFIRMED } from '../adapters/autopilotHost';
import { ASSISTED_NOT_ASK, ASSISTED_NOT_RUNNING, ASSISTED_OFF_ROW, ASSISTED_ON_ROW, ASSISTED_POLICY_LINE, ASSISTED_REMOTE, ASSISTED_UNSUPPORTED_LINE, ASSISTED_UNVERIFIED, NO_ASSISTED } from '../adapters/assistedLines';
import { interruptOf, refusesLive, setCapOf, setMcpEnabledOf, setPermModeOf } from '../adapters/router';
import { parseAmount, parseCapIn } from '../shared/credits';
import { answerTooLong, MAX_ANSWER, readAnswerPayload } from '../adapters/questions';
import type { AgentInfo, PermMode, SessionOptions } from '../shared/api';
import { adapterOf, modeForSession } from './folders';
import type { FolderStore, SavedFolder } from './folders';
import { ShownError } from '../shared/shownerror';
import { failText, hideStartError } from './ipcerror';
import type { FirstRefused, FirstTake, FirstTaken } from './firstmessage';

export interface OpsDeps {
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'forAgent'>;
  store?: Pick<FolderStore, 'setPermMode' | 'setMaxAiCredits' | 'setSessionMode'>;
  wsKey(a: AgentInfo): string;
  /** The id the session is resumed under (Codex: its thread id); its mode is remembered under it (spec 003, 2026-10-21). Default: the agent id. */
  sessionKey?(a: AgentInfo): string;
  /** Local activity log (spec 052 FR-071): one row per applied mode or limit change. Recorded here, in main, never by the window. */
  log?(a: AgentInfo, decision: 'mode-change' | 'limit-change', action: string): void;
  /** Spec 076 FR-203 (issue #602): why the agent app's own organization policy refuses this mode, or undefined. */
  orgRefusal?(a: AgentInfo, mode: PermMode): string | undefined;
  /** Spec 076 FR-203: why the agent app's own organization policy refuses switching this MCP server on, or undefined. */
  orgMcpRefusal?(a: AgentInfo, name: string): Promise<string | undefined>;
  /** Spec 099 FR-051: a mode chosen on Autopilot ends it first, before anything else and whatever the mode change then does. */
  endAutopilot?(a: AgentInfo): void;
  /** Spec 099 FR-050: Stop: main's Autopilot state comes down before anything is awaited; the adapter's interrupt is the run's stop order. */
  autopilotStopSeen?(id: string): void;
  /** Spec 003 FR-127: why the agent app's own organization policy refuses its reviewer switch (assisted approvals), or undefined. */
  orgAssistedRefusal?(a: AgentInfo): string | undefined;
  /** Spec 003 FR-126 (C6): remote control is on or being turned on for this session. */
  remoteOn?(id: string): boolean;
}

const MODE_WORDS: Record<PermMode, string> = { 'read-only': 'Read-only', ask: 'Ask first', allow: 'Allow all' };

const NO_INTERRUPT = 'This agent cannot stop a running turn. End the session instead.';
const NO_LIVE_SETTING = 'This agent cannot change that setting while its session is running. Start a new session with it.';
export const validMode = (m: unknown): PermMode => (m === 'ask' || m === 'allow' ? m : 'read-only');
/**
 * The window's options for a folder it adds (floor, agent app, model, effort, cap), read the same way for Add existing
 * (`agents:addFolder`, `agents:addWorkspaceFile`) and a created folder (spec 093 FR-060, `folders:create`). Unknown keys are ignored.
 */
export function sessionOptsOf(o: unknown, asEffort: (v: unknown) => string | undefined): SessionOptions & { persist: boolean } {
  const x = (o && typeof o === 'object' ? o : {}) as Record<string, unknown>;
  const cap = x.maxAiCredits === null ? null : parseAmount(x.maxAiCredits); // checked in the adapter's unit by addWorkspace
  return { model: typeof x.model === 'string' ? x.model.slice(0, 100) : undefined, effort: asEffort(x.effort), maxAiCredits: cap, floor: typeof x.floor === 'string' ? x.floor.slice(0, 20) : undefined, adapterId: typeof x.adapterId === 'string' ? x.adapterId.slice(0, 40) : undefined, persist: true };
}
const trunc = (v: unknown, n: number): string => String(v ?? '').slice(0, n);

/** `agents:setMode`. */
export function setModeOp(d: OpsDeps, id: unknown, mode: unknown, opts: unknown): { ok: boolean; error?: string; mode?: PermMode; pending?: number } {
  const { agents, router } = d;
  const a = typeof id === 'string' ? agents.get(id) : undefined;
  const ad = a ? router.forAgent(a.id) : undefined;
  if (!a || !ad) return { ok: false, error: 'unknown agent' };
  const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
  const m = validMode(mode);
  if (a.autopilot) {
    d.endAutopilot?.(a); // spec 099 FR-051: a person can always get down, also when the switch below is then refused
    if (m === 'allow' && a.permMode === 'allow') return { ok: true, mode: m, pending: 0 }; // Allow all from Autopilot is only a stop: nothing to save or log twice
  }
  const no = d.orgRefusal?.(a, m); // FR-203: refused before anything changes
  if (no) return { ok: false, error: no };
  const r = setPermModeOf(ad, a.id, m, { clearGrants: o.clearGrants === true, approvePending: o.approvePending === true });
  // A live session that cannot switch keeps its old mode: say so and save nothing (constitution III, spec 012 FR-050). Not live: it applies at the next start.
  if (refusesLive(ad, a.id, r.applied)) return { ok: false, error: NO_LIVE_SETTING };
  const was = a.permMode;
  const wasReview = !!a.assisted && m !== 'ask'; // spec 003 FR-126: the adapter turned its reviewer off with the switch; never restored
  if (m !== 'ask') a.assisted = undefined;
  a.permMode = m;
  a.permRestored = undefined; // a fresh choice, no longer "restored"
  a.permFrom = undefined;
  d.store?.setPermMode(d.wsKey(a), m); // the folder's mode: new sessions and sessions with nothing remembered
  d.store?.setSessionMode(d.wsKey(a), d.sessionKey?.(a) ?? a.id, m); // this session's own mode (spec 003, 2026-10-21)
  const extra = [o.clearGrants === true ? 'session permissions cleared' : '', o.approvePending === true && m === 'allow' ? 'waiting requests approved' : ''].filter(Boolean).join(', ');
  d.log?.(a, 'mode-change', `${MODE_WORDS[validMode(was)]}${wasReview ? ' + review' : ''} to ${MODE_WORDS[m]}${extra ? ` (${extra})` : ''}`);
  return { ok: true, mode: m, pending: r.pending };
}

/**
 * `agents:setMode` with `opts.assisted` (spec 003 FR-122): the agent app's reviewer on or off in the same call; any other `opts.assisted`
 * than a boolean is ignored (a plain mode change). On only for a live session already in Ask first, not on Autopilot, never with remote
 * control (C6), not when the organization's policy blocks it (FR-127), and only when the adapter says the app applied it (FR-123).
 * One `mode-change` row each way. Never saved (FR-129).
 */
export async function setModeAssistedOp(d: OpsDeps, id: unknown, mode: unknown, opts: unknown): Promise<{ ok: boolean; error?: string; mode?: PermMode; pending?: number; assisted?: boolean }> {
  const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
  if (typeof o.assisted !== 'boolean') return setModeOp(d, id, mode, opts);
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  const ad = a ? d.router.forAgent(a.id) : undefined;
  if (!a || !ad) return { ok: false, error: 'unknown agent' };
  if (typeof ad.setAssisted !== 'function' || !ad.capabilities?.assistedApproval) return { ok: false, error: NO_ASSISTED };
  if (!o.assisted) {
    const was = !!a.assisted;
    a.assisted = undefined; // off at once in main, whatever the app answers: nothing more is approved on a verdict
    if (ad.isLive(a.id)) await Promise.resolve().then(() => ad.setAssisted!(a.id, false)).catch(() => undefined);
    if (was) d.log?.(a, 'mode-change', ASSISTED_OFF_ROW);
    return { ok: true, mode: a.permMode, pending: 0, assisted: false };
  }
  if (ad.capabilities.assistedApproval.verified !== true) return { ok: false, error: ASSISTED_UNVERIFIED }; // C8: a real session only after the real check (the simulator answers in the window)
  if (validMode(mode) !== 'ask' || a.permMode !== 'ask' || a.autopilot) return { ok: false, error: ASSISTED_NOT_ASK };
  if (d.remoteOn?.(a.id)) return { ok: false, error: ASSISTED_REMOTE };
  const no = d.orgAssistedRefusal?.(a);
  if (no) return { ok: false, error: no };
  if (!ad.isLive(a.id)) return { ok: false, error: ASSISTED_NOT_RUNNING };
  if (a.assisted) return { ok: true, mode: 'ask', pending: 0, assisted: true };
  let r: { on: boolean; reason?: string };
  try {
    r = await ad.setAssisted(a.id, true);
  } catch {
    r = { on: false, reason: 'unsupported' };
  }
  // after the await: a mode switch, Autopilot, remote control or a removal meanwhile wins, and the app's reviewer goes off again
  const changed = d.agents.get(a.id) !== a || a.permMode !== 'ask' || !!a.autopilot || !!d.remoteOn?.(a.id);
  if (r?.on === true && changed) {
    await Promise.resolve().then(() => ad.setAssisted!(a.id, false)).catch(() => undefined);
    return { ok: false, error: d.remoteOn?.(a.id) ? ASSISTED_REMOTE : ASSISTED_NOT_ASK };
  }
  if (r?.on !== true) return { ok: false, error: r?.reason === 'policy' ? ASSISTED_POLICY_LINE : r?.reason === 'not-ask' ? ASSISTED_NOT_ASK : ASSISTED_UNSUPPORTED_LINE, assisted: false };
  a.assisted = { on: true };
  d.log?.(a, 'mode-change', ASSISTED_ON_ROW);
  return { ok: true, mode: 'ask', pending: 0, assisted: true };
}

/**
 * Spec 003 FR-127, FR-129 (2026-11-25): main's state follows the app's reviewer when it goes off without the user asking (policy or
 * fallback) or the session ends; a policy fallback gets its one activity row (the fixed sentence, never the runtime's text). A helper's
 * event changes nothing. Without the `stopped` clear the chip, remote control and a later turn-on would still see it on after End.
 */
export function assistedOnEvent(d: Pick<OpsDeps, 'agents' | 'log'>, e: AgentEvent): void {
  if (e.agentId) return;
  const a = d.agents.get(e.sessionId);
  if (!a) return;
  if (e.type === 'status' && e.status === 'stopped') a.assisted = undefined;
  if (e.type !== 'assisted' || e.assisted) return;
  const was = !!a.assisted;
  a.assisted = undefined;
  if (e.reason === 'policy') d.log?.(a, 'mode-change', ASSISTED_POLICY_LINE);
  else if (was) d.log?.(a, 'mode-change', ASSISTED_OFF_ROW);
}

/**
 * Spec 003 (2026-10-21): the mode a session resumed from Previous sessions starts in. Its own remembered mode wins over the mode of
 * the session the list was opened from; the chat and the activity log say so when the two differ (a mode never changes unseen).
 */
export function resumeModeOp(saved: Pick<SavedFolder, 'sessionModes'> | undefined, sessionId: string, opener: PermMode): { mode: PermMode; permFrom: 'session' | 'opener'; permRestored?: true; modeWas?: PermMode; logLine?: string } {
  const sm = modeForSession(saved, [sessionId], opener);
  const modeWas = sm.mode !== opener ? opener : undefined;
  return {
    mode: sm.mode,
    permFrom: sm.fromSession ? 'session' : 'opener',
    ...(sm.fromSession && sm.mode === 'allow' ? { permRestored: true as const } : {}),
    ...(modeWas ? { modeWas, logLine: `Resumed in ${MODE_WORDS[sm.mode]}, the mode last chosen for this session (opened from a session in ${MODE_WORDS[modeWas]})` } : {}),
  };
}

/** `agents:setCap`. */
export async function setCapOp(d: OpsDeps, id: unknown, credits: unknown): Promise<{ ok: boolean; error?: string; maxAiCredits?: number }> {
  const { agents, router } = d;
  const a = typeof id === 'string' ? agents.get(id) : undefined;
  const ad = a ? router.forAgent(a.id) : undefined;
  if (!a || !ad) return { ok: false, error: 'unknown agent' };
  const usd = ad.capabilities?.capUnit === 'usd';
  const cap = credits === null ? undefined : parseCapIn(ad.capabilities?.capUnit, credits);
  if (credits !== null && cap === undefined) return { ok: false, error: usd ? 'The spending limit must be at least $0.01.' : 'The spending limit must be a number of at least 30 AI credits (the runtime minimum).' };
  try {
    // Not started yet: nothing to change now, the cap goes in the start options. A live session whose adapter cannot take it is refused, not saved (spec 012 FR-050).
    if (ad.isLive(a.id) && refusesLive(ad, a.id, await setCapOf(ad, a.id, cap ?? null))) return { ok: false, error: NO_LIVE_SETTING };
    a.maxAiCredits = cap;
    if (!usd) d.store?.setMaxAiCredits(d.wsKey(a), cap); // a dollar cap is per session only (FR-150)
    d.log?.(a, 'limit-change', cap === undefined ? 'Spending limit removed' : `Spending limit set to ${usd ? `$${cap.toFixed(2)}` : `${cap} AI credits`}`);
    return { ok: true, maxAiCredits: cap };
  } catch (err) {
    return { ok: false, error: failText(err, 'agents') };
  }
}

/** `agents:stop`: interrupts the running turn only. */
export async function stopTurnOp(d: OpsDeps, id: string): Promise<{ ok: false; error: string } | undefined> {
  const ad = d.agents.has(id) ? d.router.forAgent(id) : undefined;
  const onAutopilot = !!d.agents.get(id)?.autopilot;
  d.autopilotStopSeen?.(id); // spec 099 FR-050: before anything is awaited
  if (!onAutopilot) {
    if (ad && refusesLive(ad, id, await interruptOf(ad, id))) return { ok: false, error: NO_INTERRUPT };
    return undefined;
  }
  // a stop that fails on Autopilot fails closed (FR-054): the session's process goes, and main's state is already down
  try {
    if (ad) await interruptOf(ad, id);
  } catch {
    await Promise.resolve().then(() => ad?.stop(id)).catch(() => undefined);
    return { ok: false, error: LINE_UNCONFIRMED };
  }
  return undefined;
}

/**
 * `agents:answerQuestion` (spec 012 FR-128; spec 052 FR-178): the window's answer to an agent's question goes to the adapter as it was given.
 * Strings only, capped (`readAnswerPayload`); `null` is a skip; an answer with nothing usable is refused, never turned into a skip.
 */
export function answerQuestionOp(d: Pick<OpsDeps, 'agents' | 'router'>, id: unknown, requestId: unknown, answers: unknown): { ok: boolean; error?: string } {
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  const ad = a ? d.router.forAgent(a.id) : undefined;
  if (!a || !ad?.answerQuestion || typeof requestId !== 'string' || requestId.length > 200) return { ok: false, error: 'unknown agent or question' };
  if (answerTooLong(answers)) return { ok: false, error: `That answer is too long: ${MAX_ANSWER} characters at most. Shorten it and try again.` };
  const clean = readAnswerPayload(answers);
  if (clean === undefined) return { ok: false, error: 'That answer could not be read. Try again, or Skip.' };
  ad.answerQuestion(a.id, requestId, clean);
  return { ok: true };
}

/** `agents:setMcp`; `off` holds, per agent id, the servers switched off for this run. */
export async function setMcpOp(d: OpsDeps, off: Map<string, Set<string>>, id: unknown, name: unknown, enabled: unknown): Promise<{ ok: boolean; error?: string }> {
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  if (!a || typeof name !== 'string' || !name || name.length > 64) return { ok: false, error: 'unknown agent or server' };
  const ad = d.router.forAgent(a.id);
  // A live session whose adapter cannot switch servers keeps them as they are: refuse and save nothing (spec 012 FR-050).
  if (ad && refusesLive(ad, a.id, !!ad.setMcpEnabled)) return { ok: false, error: 'This agent cannot switch MCP servers while its session is running.' };
  const org = enabled === true ? await d.orgMcpRefusal?.(a, name) : undefined; // spec 076 FR-203: refused before anything changes
  if (org) return { ok: false, error: org };
  const set = off.get(a.id) ?? new Set<string>();
  if (enabled === true) set.delete(name);
  else set.add(name);
  off.set(a.id, set);
  if (!ad || !ad.isLive(a.id)) return { ok: true };
  try {
    await setMcpEnabledOf(ad, a.id, name, enabled === true);
    return { ok: true };
  } catch (err) {
    // e.g. a server that was not part of this session at start: it comes in with the next start
    return { ok: true, error: `Saved for this agent. The running session could not apply it now (${trunc(failText(err, 'mcp toggle', 'it was not accepted'), 120)}); it applies at the next start.` };
  }
}

/** The saved folders whose adapter this build knows. The others stay in the file, are not shown, and are never started as another adapter. One warning per unknown id, no path in it. */
export function restorable(folders: SavedFolder[], has: (id: string) => boolean, warn: (m: string) => void): Array<{ folder: SavedFolder; adapterId: string }> {
  const out: Array<{ folder: SavedFolder; adapterId: string }> = [];
  const warned = new Set<string>();
  for (const f of folders) {
    const adapterId = adapterOf(f);
    if (!has(adapterId)) {
      // Saved by a build that knows more adapters: stays in the file, is not shown, and is never started as another adapter. No path in the log.
      if (!warned.has(adapterId)) warn(`Skipping saved folders of unknown adapter ${/^[a-z][a-z0-9-]{0,39}$/.test(adapterId) ? adapterId : '(not an adapter id)'}`); // spec 120 FR-444: an id, or fixed words
      warned.add(adapterId);
      continue;
    }
    out.push({ folder: f, adapterId });
  }
  return out;
}

/**
 * *End session* (spec 005), also *Restart session*'s first step (spec 058 FR-022): remote control off first (spec 054 FR-003 and
 * FR-011, off on GitHub too), then the adapter frees the session. In this order so remote control never outlives the session.
 */
export async function endSessionOp(d: { release(id: string): Promise<void>; router: Pick<AdapterRouter, 'forAgent'> }, id: string): Promise<void> {
  await d.release(id);
  await d.router.forAgent(id)?.stop(id);
}

/**
 * Spec 073 FR-005: main's one send step (scheduled prompts too). A leading `/name` of a folder or user entry is sent as that entry's
 * text; built-ins and anything else go as typed, and so does the typed text when the expansion fails. `slash` is the entry's place,
 * `slashNote` what a VS Code prompt file could not carry over (2026-10-23 delta).
 */
export async function sendWithSlash(
  ad: Pick<AgentAdapter, 'send' | 'expandSlashCommand'>,
  id: string,
  msg: AgentMessage,
  /**
   * Spec 116 T009 / spec 111 FR-036: a framed block that goes in front of the text AFTER the expansion; none on a `/command` that goes as typed.
   * Spec 114 T012: a function is asked only when the line carries one, with the length of the text it goes in front of (the expansion, if any); it may throw to stop the send.
   */
  prefix?: string | ((bodyLength: number) => string | undefined),
): Promise<{ slash?: string; slashNote?: string; prefixed?: true }> {
  const text = String(msg.text ?? '');
  const slash = ad.expandSlashCommand ? await ad.expandSlashCommand(id, text).catch(() => undefined) : undefined;
  const expanded = slash && !slash.asTyped ? slash : undefined; // asTyped: over the size cap, the line goes as typed (review on #615)
  const body = expanded ? expanded.text : text;
  const wants = !!prefix && (!!expanded || !/^\s*\//.test(text)); // a command that goes as typed (a built-in, a failed or capped expansion) carries nothing
  const pre = wants ? (typeof prefix === 'function' ? prefix(body.length) : prefix) : undefined;
  const carries = !!pre;
  await ad.send(id, { ...msg, text: carries ? `${pre}\n\n${body}` : body });
  const mark = carries ? { prefixed: true as const } : {};
  if (slash?.asTyped) return { ...(slash.note ? { slashNote: slash.note } : {}), ...mark };
  return expanded ? { slash: expanded.where, ...(expanded.note ? { slashNote: expanded.note } : {}), ...mark } : mark;
}

/** What `FirstMessage.take` gives (`src/main/firstmessage.ts`), asked with the length of the expanded text it goes in front of. */
export type TakeFirst = (bodyLength: number) => FirstTake;
class FirstStop extends Error { constructor(readonly refusal: FirstRefused) { super(refusal.refused); } }
/**
 * Spec 116 T009, spec 114 T012: `sendWithSlash` with the first-message chain of `FirstMessage.take` (claimed, not yet recorded). `first` is asked only after the
 * slash is expanded and only when the line carries the chain: a command that goes as typed claims nothing. The chain goes after the expansion; a refusal
 * (`rulesChanged`, `tooLong`) is returned and nothing reaches the adapter; every part's record is written only after `ad.send` resolved (a record that cannot be
 * written does not turn a delivered message into a failure); a send that throws releases the claim and writes nothing. `sentFirst` is the exact text that went in
 * front and the parts in it.
 */
export async function sendWithFirstMessage(
  ad: Pick<AgentAdapter, 'send' | 'expandSlashCommand'>,
  id: string,
  msg: AgentMessage,
  first: TakeFirst | undefined,
): Promise<{ slash?: string; slashNote?: string; sentFirst?: { parts: string[]; text: string }; refused?: FirstRefused }> {
  let taken: FirstTaken | undefined;
  const pick = (n: number): string | undefined => {
    const t = first?.(n);
    if (t && 'refused' in t) throw new FirstStop(t);
    taken = t;
    return t?.text;
  };
  let r: { slash?: string; slashNote?: string; prefixed?: true };
  try { r = await sendWithSlash(ad, id, msg, first ? pick : undefined); } catch (e) {
    (taken as FirstTaken | undefined)?.release();
    if (e instanceof FirstStop) return { refused: e.refusal };
    throw e;
  }
  const got = taken as FirstTaken | undefined; // assigned inside `pick`
  if (got) {
    if (r.prefixed) { try { got.commit(); } catch { /* the message went; a record that cannot be written must not make it look unsent */ } } else got.release(); // defensive: cannot happen while `got` is set only for a line that carries the chain
  }
  const { prefixed, ...rest } = r;
  return prefixed && got ? { ...rest, sentFirst: { parts: got.parts, text: got.text } } : rest;
}

/** What `startGuardOp` asks about the agent app's own organization policy (spec 076 FR-203): `OrgPolicyCache` fits. */
export interface StartGuardDeps {
  /** Why the policy refuses this start (`blocked` / `fatal`), after a fresh enough read. */
  refusal(adapterId: string | undefined, ask: { mode?: string; model?: string }): Promise<string | undefined>;
  /** The advice words when Durbar could not read the policy the vendor's way (`doubt`): the start goes ahead. */
  advice?(adapterId: string | undefined, ask: { mode?: string; model?: string }): Promise<string | undefined>;
  /** Shows the advice once the session has started (main: a toast in the window, `agents:orgNote`). */
  onNote?(note: string, sessionId: string): void;
  /** Spec 120 FR-449: every held value of the user's lists and sessions (main: `allHeldValues`); a throw hides the whole start error. */
  held?(): readonly string[];
}

/** The permission mode a set of start options really asks for: `permissionMode` wins; an unknown value is read-only (as the adapters read it). */
export function startModeOf(o: Pick<StartOptions, 'permissionMode' | 'allow' | 'ask'>): PermMode {
  if (o.permissionMode !== undefined) return o.permissionMode === 'ask' || o.permissionMode === 'allow' ? o.permissionMode : 'read-only';
  return o.allow === true ? 'allow' : o.ask === true ? 'ask' : 'read-only';
}

/**
 * Spec 076 FR-203: every start and resume of a session (`addWorkspace` and the lazy start in main.ts) goes through here, and only here
 * calls the adapter's `start`. The check is made on exactly the options that are started (their mode and model) and the adapter's own id,
 * so it cannot drift from what runs. A refused mode or model throws its words before `start`, so nothing is started or saved; advice does
 * not stop the start, is shown through `onNote`, and comes back as `note`.
 */
export async function startGuardOp(d: StartGuardDeps, ad: Pick<AgentAdapter, 'id' | 'start'>, opts: StartOptions): Promise<{ result: string; note?: string }> {
  const ask = { mode: startModeOf(opts), model: opts.model ?? '' };
  const no = await d.refusal(ad.id, ask);
  if (no) throw new ShownError(no);
  const note = await d.advice?.(ad.id, ask);
  let result: string;
  try {
    result = await ad.start(opts);
  } catch (err) {
    throw hideStartError(err, opts, d.held);
  }
  if (note) d.onNote?.(note, result);
  return note ? { result, note } : { result };
}

/** What a scheduled prompt's send needs from main (spec 044); `gate` is spec 058 FR-209's per-chat MCP sign-in gate. */
export interface ScheduledSendDeps {
  agent: AgentInfo | undefined;
  adapter: AgentAdapter | undefined;
  agentState: { ensure(id: string, lazy?: boolean): void; noteSend(id: string): void; noteSendFailed(id: string): void; noteNotSent?(id: string): void };
  /** Spec 058 FR-208/FR-209: awaited before the session starts or the prompt goes; `stopped` = Stop during the wait. */
  gate?(id: string): Promise<'go' | 'stopped'>;
  ensureLive(a: AgentInfo): Promise<void>;
  toWindow(channel: string, payload: unknown): void;
  noteLastSession(a: AgentInfo): void;
  now(): number;
  /** Spec 072 FR-007: asked once the session is live, right before the prompt goes; false = the run was stopped meanwhile (Stop, Stop loop, End): nothing is sent. */
  stillWanted?(): boolean;
}

/**
 * Spec 058 FR-218: the one automatic note after a server was reconnected. The server name goes into the agent's prompt as a user-role
 * message, so it is quoted and only a plain name (`[A-Za-z0-9_.-]`, at most 64) is used; any other name (spaces, brackets, quotes, line breaks:
 * text that could read as an instruction) is left out and the note says "An MCP server".
 */
const NUDGE_NAME = /^[A-Za-z0-9_.-]{1,64}$/;
export const mcpNudgeText = (name: string): string =>
  typeof name === 'string' && NUDGE_NAME.test(name)
    ? `The MCP server "${name}" was reconnected after a sign-in error. Please retry the step that failed.`
    : 'An MCP server was reconnected after a sign-in error; please retry the step that failed.';

export interface McpNudgeDeps {
  agent: AgentInfo | undefined;
  adapter: AgentAdapter | undefined;
  agentState: { ensure(id: string, lazy?: boolean): void; noteSend(id: string): void; noteSendFailed(id: string): void };
  toWindow(channel: string, payload: unknown): void;
  noteLastSession(a: AgentInfo): void;
  now(): number;
}

/**
 * Spec 058 FR-218 (owner, 2026-11-05 18:03 UTC): the one short automatic message to the agent after a renewal. The adapter's own `send`
 * (the path of the person's messages and scheduled prompts: it queues behind a running turn); the window gets a `user` event marked
 * `auto: true` (shown as an automatic message, not as the person's), and main's refresher says "Sent automatically" before the send and
 * marks it not sent when the send throws.
 */
export async function mcpNudgeOp(d: McpNudgeDeps, name: string): Promise<void> {
  const a = d.agent;
  const ad = d.adapter;
  if (!a || !ad) throw new Error('not sent');
  d.agentState.ensure(a.id, a.lazy);
  d.agentState.noteSend(a.id);
  const text = mcpNudgeText(name);
  try {
    d.toWindow('agent:event', { type: 'user', sessionId: a.id, timestamp: d.now(), text, auto: true });
    await ad.send(a.id, { text });
    d.noteLastSession(a);
  } catch (err) {
    d.agentState.noteSendFailed(a.id);
    throw err;
  }
}

/** Spec 072 FR-007: the error a send throws when its run was stopped while the session was starting; nothing reached the app. */
export const NOT_SENT_STOPPED = 'Not sent: stopped';

/**
 * Spec 044: a scheduled prompt goes through the user's own send path: Thinking at once, the session started or resumed, the prompt shown
 * and sent. Spec 058 FR-209: the chat's MCP sign-in gate is awaited first, as for the window's send; a Stop during that wait sends nothing
 * (the run is logged as a send error). Returns the session id, or false when there is no agent.
 */
export async function scheduledSendOp(d: ScheduledSendDeps, prompt: string, s: { id: string; every?: unknown; at?: unknown; rule?: unknown }): Promise<false | string> {
  const a = d.agent;
  const ad = d.adapter;
  if (!a || !ad) return false;
  d.agentState.ensure(a.id, a.lazy);
  d.agentState.noteSend(a.id); // same as the interactive send: the window shows Thinking from the moment a prompt goes out
  // review of PR #1080 (item 4): a gate that throws never loses the run: the prompt goes
  if (d.gate && (await Promise.resolve().then(() => d.gate?.(a.id)).catch(() => 'go' as const)) === 'stopped') {
    d.agentState.noteNotSent?.(a.id);
    throw new ShownError('Not sent: stopped while MCP sign-ins were reconnecting.');
  }
  try {
    await d.ensureLive(a);
    if (d.stillWanted && !d.stillWanted()) {
      d.agentState.noteNotSent?.(a.id); // not an error: the agent is ready again
      throw new ShownError(NOT_SENT_STOPPED);
    }
    d.toWindow('agent:event', { type: 'user', sessionId: a.id, timestamp: d.now(), text: prompt });
    d.toWindow('schedule:ran', { agentId: a.id, scheduleId: s.id, every: s.every, at: s.at, rule: s.rule });
    await ad.send(a.id, { text: prompt });
    d.noteLastSession(a);
  } catch (err) {
    if (!(err instanceof Error && err.message === NOT_SENT_STOPPED)) d.agentState.noteSendFailed(a.id); // FR-066: read, not shown
    throw err;
  }
  return a.id;
}
