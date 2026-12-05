/** IPC for sessions and agents: list, add, send, stop, end, new session, mode, cap, limit, pause, remove, wake, permissions, git status, open in VS Code (spec 045 FR-060; moved out of main.ts as it was). */
import { dialog, shell } from 'electron';
import { fromAppFrame as fromApp, ipcHandle, ipcOn } from '../ipcguard';
import type { AdapterRouter } from '../../adapters/router';
import { historyOf } from '../../adapters/router';
import type { AddResult, AgentInfo, PickedFile, ResumeResult, SessionOptions } from '../../shared/api';
import { parseAmount, parseCapIn } from '../../shared/credits';
import { revokeCallFor, revokeGrantFor } from '../../adapters/permissions';
import { endSessionOp, sessionOptsOf, setCapOp, setModeAssistedOp, stopTurnOp, validMode } from '../agentops';
import type { OpsDeps } from '../agentops';
import { folderGitStatus } from '../gitstatus';
import type { GitStatus } from '../gitstatus';
import { SessionStarts, SummaryFinals, dayNumbers, readReported } from '../sessionsummary';
import type { SummaryDays } from '../summarydays';
import type { SessionSummary } from '../sessionsummary';
import { applySetPaused } from '../mcp/agentstate';
import { mcpRestartSessionOp } from '../mcpsession';
import type { AgentStateTracker } from '../mcp/agentstate';
import type { AutopilotOps } from '../autopilotops';
import type { CheckpointStore } from '../checkpoints';
import type { createRemoteOps } from '../remoteops';
import type { Scheduler } from '../schedules';
import { listTargets, openInFirstEditor, openWith, ownedAgent, realDeps } from '../openwith';
import type { AddWorkspace, EnsureLive, SendOp } from './types';
import { failText } from '../ipcerror';

export interface AgentsIpcDeps {
  /** Spec 080 FR-023: the session's browser view and partition are destroyed when it ends or is removed. */
  browserGone?(id: string): void;
  agents: Map<string, AgentInfo>;
  router: AdapterRouter;
  agentState: AgentStateTracker;
  /** The handler bodies that refuse a setting a live session cannot take (agentops.ts). */
  opsDeps: OpsDeps;
  remoteOps: ReturnType<typeof createRemoteOps>;
  getScheduler(): Scheduler | undefined;
  getCheckpointStore(): CheckpointStore | undefined;
  /** Spec 085 FR-009: the numbers-only day rollup of ended sessions (main.ts creates it at start; absent in a test). */
  getSummaryDays?(): SummaryDays | undefined;
  /** Spec 043 FR-041: the profile list freshness shared with ipc/profiles.ts; a session that ends or is removed is forgotten. */
  profileFreshness?: { forget(id: string): void };
  /** Per agent: the VS Code chat files last listed; dropped when the agent goes (previous.ts fills it). */
  vsChatRefs: Map<string, unknown>;
  /** Spec 006 FR-021: agents restored as their folder's last session, how that went, until their chat asks for it. */
  continued: Map<string, { resumed: boolean; title?: string }>;
  wsKey(a: AgentInfo): string;
  asEffort(v: unknown): string | undefined;
  addMany(paths: string[], permMode: AgentInfo['permMode'], opts?: SessionOptions & { persist?: boolean }): Promise<AddResult>;
  addWorkspace: AddWorkspace;
  sendOp: SendOp;
  ensureLive: EnsureLive;
  readyAdapterIds(): Promise<ReadonlySet<string>>;
  forgetOpenSession(key: string, id: string): void;
  /** Spec 058 FR-067: replayed history with failed tool output masked (session secret values from main). */
  maskHistory<H extends { items: { type: string; failed?: boolean; output?: string }[] }>(id: string, h: H): H;
  /** Spec 058: the secret values handed to an agent's session (its folder's MCP extras), masked out of errors. */
  mcpSecrets(id: string): string[];
  /** Spec 087 FR-007a: an ended or removed session's open sandbox note is forgotten (main's one-shot Continue). */
  forgetSandboxNote?(id: string): void;
  /** Spec 005 FR-411: drop main's kept tool-call values of a removed session. */
  forgetToolCopies?(id: string): void;
  /** Spec 099: main's Autopilot; its gate is inside (`enabled`). */
  autopilot: Pick<AutopilotOps, 'setAutopilot' | 'forget' | 'stopSeen'>;
  /** Spec 052 activity log row for Restart session (spec 058 FR-022). */
  logMcp(a: AgentInfo, action: string): void;
  /** Spec 058 FR-208, FR-209: the per-chat MCP sign-in gate every send path awaits first (`stopped` = Stop during the wait). */
  mcpGate?(id: string): Promise<'go' | 'stopped'>;
  /** Spec 058 FR-208: Stop ends a running gate wait; true when there was one. */
  mcpStopWait?(id: string): boolean;
  /** Spec 058 FR-209: main's own busy state of the chat (a turn runs or waits for the person), not the window's Thinking. */
  mcpBusy?(id: string): boolean;
  /** Spec 058 T179: the session ended (End session, Restart session, removed): its next message is a first message again. */
  mcpForget?(id: string): void;
  /** Spec 058 FR-218: the person pressed Stop: a renewal's automatic note is not sent for a failure from before it. */
  mcpStopped?(id: string): void;
}

export function register(deps: AgentsIpcDeps): void {
  const { agents, router, agentState, opsDeps, remoteOps, mcpSecrets, logMcp, wsKey, asEffort, addMany, addWorkspace, sendOp, ensureLive, readyAdapterIds, forgetOpenSession, vsChatRefs, continued, maskHistory } = deps;
  const scheduler = deps.getScheduler;
  const sessionStarts = new SessionStarts(); // spec 085: when and from which commit each session began in this run (memory only)
  const finals = new SummaryFinals(); // spec 085 FR-009: the numbers of a session whose card was just built for its End; added to the day rollup only when the End comes, never for one asked before an earlier End
  const checkpointStore = deps.getCheckpointStore;
  ipcHandle('agents:list', () => [...agents.values()]);
  const sessionOpts = (o: unknown): SessionOptions & { persist: boolean } => sessionOptsOf(o, asEffort); // shared with folders:create (spec 093 FR-060)

  ipcHandle('agents:addFolder', async (_e, mode: unknown, opts: unknown) => {
    const r = await dialog.showOpenDialog({ title: 'Add folder', properties: ['openDirectory', 'multiSelections'] });
    return r.canceled ? { ok: true, agents: [] } : addMany(r.filePaths, validMode(mode), sessionOpts(opts));
  });

  ipcHandle('agents:addWorkspaceFile', async (_e, mode: unknown, opts: unknown) => {
    const r = await dialog.showOpenDialog({
      title: 'Add .code-workspace file',
      properties: ['openFile'],
      filters: [{ name: 'VS Code workspace', extensions: ['code-workspace'] }],
    });
    return r.canceled ? { ok: true, agents: [] } : addMany(r.filePaths, validMode(mode), sessionOpts(opts));
  });
  ipcHandle('agents:send', async (e, id: string, text: string, attachments: PickedFile[], opts?: unknown) => {
    const ad = agents.has(id) ? router.forAgent(id) : undefined;
    if (!ad) return { ok: false, error: 'unknown agent' };
    // spec 066 FR-001/FR-007: plan first only from Durbar's own window and only for an agent app that has a plan mode
    const plan = !!opts && typeof opts === 'object' && (opts as { plan?: unknown }).plan === true;
    if (plan && (!fromApp(e) || !ad.capabilities.planMode)) return { ok: false, error: 'This agent app cannot plan first.' };
    const ag = agents.get(id);
    if (ag && ag.cwd) await sessionStarts.noteStart(id, ag.cwd); // spec 085 FR-001: before the turn can change a file; first send only
    agentState.ensure(id, agents.get(id)?.lazy);
    agentState.noteSend(id); // the window shows Thinking from the moment the user sends (app.js sendLive)
    // spec 058 FR-208/FR-209: the chat's MCP sign-in reconnects first, at most 5 s; Stop meanwhile = nothing is sent
    // (review of PR #1080, item 4: a gate that throws never holds the message: it goes)
    if (deps.mcpGate && (await Promise.resolve().then(() => deps.mcpGate?.(id)).catch(() => 'go' as const)) === 'stopped') {
      agentState.noteNotSent(id);
      return { ok: false, notSent: true, error: 'Not sent: you stopped it while MCP sign-ins were reconnecting.' };
    }
    // spec 116 T009: the memory note rides only on a message the person typed in Durbar's own window (`typed`), with the id of the preview they saw
    const typed = fromApp(e) && !!opts && typeof opts === 'object' && (opts as { typed?: unknown }).typed === true;
    const r = await sendOp(id, text, attachments, ad, plan, typed ? { noteId: (opts as { noteId?: unknown }).noteId } : undefined);
    if (!r.ok) { if (r.refused === 'inFlight') { /* the first message is still being sent: its state stands */ } else if (r.refused) agentState.noteNotSent(id); else agentState.noteSendFailed(id); } // Error when the send fails (app.js sendLive); a refusal (spec 114 T012) sent nothing: ready again, no Error
    return r;
  });
  // Stop only interrupts the running turn (the agent returns to Ready); End session frees the runtime session.
  // spec 058 FR-208: Stop ends a sign-in wait. It interrupts the turn when no wait was ended, or when a turn runs anyway (review of PR
  // #1080, item 2). A wait ended on an idle chat is not interrupted: an interrupt with no turn would leave the app expecting an abort
  // (Claude Code's abortExpected) and swallow the next real error (third review of PR #1080).
  ipcHandle('agents:stop', (_e, id: string) => {
    if (typeof id === 'string') deps.mcpStopped?.(id); // spec 058 FR-218
    if (typeof id === 'string') scheduler()?.stopPassFor(id); // spec 072 FR-007: Stop during a loop pass ends the loop; between passes it stops only that turn
    const ended = typeof id === 'string' && deps.mcpStopWait?.(id) === true;
    if (ended && !(deps.mcpBusy?.(id) ?? false)) return undefined;
    return stopTurnOp(opsDeps, id);
  });

  /** End session (spec 005): remote control off first (spec 054 FR-011: off on GitHub too), then the adapter frees the session. Also Restart session's first step (spec 058 FR-022). */
  const endSession = async (id: string): Promise<void> => {
    scheduler()?.stopLoopFor(id, 'session'); // spec 072 FR-007: End session (and Restart session's first step) ends the session's loop
    try {
      await endSessionOp({ release: (k) => remoteOps.release(k), router }, id);
    } finally {
      deps.mcpForget?.(id); // spec 058 T179: after the session's own `stopped`, so the next message is a first message
    }
  };
  ipcHandle('agents:end', async (_e, id: string) => {
    if (!agents.has(id)) return;
    deps.autopilot.stopSeen(id); // spec 099 FR-052: before anything is awaited: a hung setup or a hung stop holds nothing back
    await endSession(id);
    deps.autopilot.forget(id); // spec 099 FR-052
    const fin = finals.take(id, Date.now()); // also starts a new epoch: a read still on its way is dropped
    const elapsed = sessionStarts.elapsedMs(id);
    // a card built a minute ago for an End that never came is not counted; an End with no fresh card (the window gave up waiting) still ended a session: counted as not measured
    const day = fin ? dayNumbers(fin) : elapsed !== undefined ? { minutes: Math.floor(elapsed / 60000), uncounted: 1 } : undefined;
    if (day) deps.getSummaryDays?.()?.add(day); // spec 085 FR-009: the user ended it
    sessionStarts.forget(id); // spec 085: the next session in this folder starts its own count
    deps.profileFreshness?.forget(id); // spec 043 FR-041
    deps.forgetSandboxNote?.(id); // spec 087
    deps.browserGone?.(id); // spec 080 FR-023
  });
  /** Spec 058 FR-022: Restart session with these servers: End session, then the same id through the resume path; no prompt is sent. */
  const restartingSessions = new Set<string>();
  // spec 087 FR-022: an optional `reason` ('sandbox' = *Restart without the sandbox*), validated in the op; words only, no second channel
  ipcHandle('agents:mcpRestartSession', (_e, id: unknown, confirmed: unknown, reason: unknown) =>
    mcpRestartSessionOp({
      agents,
      router,
      busy: (k) => agentState.isBusy(k),
      endSession,
      resume: (a) => ensureLive(a, { quiet: false }),
      secrets: mcpSecrets,
      log: logMcp,
    }, restartingSessions, id, confirmed, reason));

  ipcHandle('agents:newSession', async (_e, id: unknown, opts: unknown) => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    if (!a) return { ok: false, error: 'unknown agent' };
    const o = (opts && typeof opts === 'object' ? opts : {}) as Record<string, unknown>;
    try {
      const mode = o.permMode === undefined ? a.permMode : validMode(o.permMode);
      // The dialog's kind (FR-059); none = the current agent's kind. A kind the user picked must be ready (FR-058).
      const picked = typeof o.adapterId === 'string' ? o.adapterId.slice(0, 40) : undefined;
      const readyIds = picked !== undefined ? await readyAdapterIds() : undefined;
      const agent = await addWorkspace(wsKey(a), mode, { model: typeof o.model === 'string' ? o.model.slice(0, 100) : picked !== undefined && picked !== router.adapterIdOf(a.id) ? undefined : a.model, effort: asEffort(o.effort) ?? undefined, maxAiCredits: o.maxAiCredits === null ? null : parseAmount(o.maxAiCredits), adapterId: picked ?? router.adapterIdOf(a.id), readyIds });
      return { ok: true, agent };
    } catch (err) {
      return { ok: false, error: failText(err, 'agents') };
    }
  });
  ipcHandle('agents:setCap', async (_e, id: unknown, credits: unknown) => {
    return setCapOp(opsDeps, id, credits);
  });
  ipcHandle('agents:resolveLimit', async (_e, id: unknown, requestId: unknown, choice: unknown) => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    const ad = a ? router.forAgent(a.id) : undefined;
    if (!a || !ad || typeof requestId !== 'string' || !ad.isLive(a.id)) return { ok: false, error: 'unknown agent' };
    const c = (choice && typeof choice === 'object' ? choice : {}) as Record<string, unknown>;
    const add = parseAmount(c.credits);
    const setTo = parseCapIn(ad.capabilities?.capUnit, c.credits);
    const action = c.kind === 'add' && add ? { kind: 'add' as const, credits: add } : c.kind === 'set' && setTo ? { kind: 'set' as const, credits: setTo } : c.kind === 'unset' ? { kind: 'unset' as const } : c.kind === 'cancel' ? { kind: 'cancel' as const } : undefined;
    if (!action) return { ok: false, error: 'Invalid choice.' };
    try {
      await ad.resolveLimit?.(a.id, requestId, action);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: failText(err, 'agents') };
    }
  });
  // spec 099 FR-004: from Durbar's own window only; never MCP, remote control or a schedule. Validated, confirmed and refused in `autopilotops.ts`
  ipcHandle('agents:setAutopilot', (e, id: unknown, settings: unknown) => (fromApp(e) ? deps.autopilot.setAutopilot(id, settings) : { ok: false, error: 'invalid request' }));
  ipcHandle('agents:setMode', (e, id: unknown, mode: unknown, opts: unknown) => {
    if (!fromApp(e)) return { ok: false, error: 'invalid request' };
    // spec 054 FR-011: Allow all and remote control never together (anyone steering on GitHub could run commands unasked)
    if (mode === 'allow' && typeof id === 'string' && remoteOps.has(id)) return { ok: false, error: 'Stop remote control first: Allow all and remote control from GitHub are never on together.' };
    return setModeAssistedOp(opsDeps, id, mode, opts); // spec 003 FR-122: `opts.assisted` (the app's reviewer) in the same call; from the app window only (above)
  });
  // One-way from the window: the pause button (spec 041 T014). Unknown ids and non-boolean values are ignored.
  ipcOn('agents:setPaused', (_e, id: unknown, paused: unknown) => {
    applySetPaused(agentState, (k) => agents.get(k), id, paused);
  });

  // One main session out of the office (spec 006 FR-017). The last main session of a folder stays (Folders > Remove is for that).
  ipcHandle('agents:remove', async (_e, id: unknown) => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    if (!a) return { ok: false, error: 'unknown session' };
    const key = wsKey(a);
    if ([...agents.values()].filter((x) => wsKey(x) === key).length < 2) return { ok: false, error: 'This is the only session in the folder. Remove the folder from Folders instead.' };
    deps.autopilot.stopSeen(a.id); // spec 099 FR-052
    forgetOpenSession(key, a.id); // FR-020 and spec 052 FR-088: a removed session does not come back after a restart
    try {
      await endSession(a.id); // spec 054 FR-011: remote control off first; the history stays on disk and is listed under Previous sessions
    } catch {
      /* already gone */
    }
    deps.autopilot.forget(a.id); // spec 099 FR-052
    router.unbind(a.id);
    checkpointStore()?.forget(a.id); // spec 065 FR-006
    sessionStarts.forget(a.id); // spec 085
    finals.drop(a.id);
    deps.profileFreshness?.forget(a.id); // spec 043 FR-041
    deps.forgetSandboxNote?.(a.id); // spec 087
    deps.forgetToolCopies?.(a.id); // spec 005 FR-411
    deps.browserGone?.(a.id); // spec 080 FR-023
    agents.delete(a.id);
    agentState.remove(a.id);
    vsChatRefs.delete(a.id);
    scheduler()?.sessionsChanged(); // spec 044 FR-014: a schedule for this session pauses and says so
    return { ok: true };
  });
  /** Spec 006 FR-021: the chat of a restored agent was opened; start it now (a resume sends no prompt) and hand back what came back. */
  ipcHandle('agents:wake', async (_e, id: unknown) => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    const ad = a ? router.forAgent(a.id) : undefined;
    if (!a || !ad) return { ok: false, error: 'unknown agent' };
    try {
      await ensureLive(a);
    } catch (err) {
      return { ok: false, error: failText(err, 'agents') };
    }
    const c = continued.get(a.id);
    continued.delete(a.id);
    if (!c) return { ok: true };
    if (!c.resumed) return { ok: true, resumed: false };
    let history: NonNullable<ResumeResult['history']>;
    try {
      history = maskHistory(a.id, await historyOf(ad, a.id));
    } catch {
      history = { items: [], total: 0, truncated: false };
    }
    return { ok: true, resumed: true, history, title: c.title };
  });

  ipcHandle('agents:resolvePermission', (_e, id: string, requestId: string, approve: boolean, remember?: boolean, broad?: boolean) => {
    if (agents.has(id)) router.forAgent(id)?.resolvePermission?.(id, String(requestId), approve === true, approve === true && remember === true, approve === true && remember === true && broad === true);
  });

  ipcHandle('agents:revokeGrant', (_e, id: unknown, key: unknown, callId?: unknown): number => {
    // spec 003 FR-101: with a call id, every rule that allowed that call goes (main holds the list; the page cannot name keys); the answer is how many of them are still live, or -1 (unknown call: nothing removed)
    if (callId !== undefined) return revokeCallFor((x) => agents.has(x), (x, c) => router.forAgent(x)?.revokeCall?.(x, c) ?? -1, id, callId);
    revokeGrantFor((x) => agents.has(x), (x, k) => router.forAgent(x)?.revokeGrant?.(x, k), id, key);
    return -1; // spec 003 FR-102: known id, clean key; the broker removes only a rule it holds
  });

  // spec 063: the git branch and changed files of an agent's own folder (read-only; the window never passes a path)
  ipcHandle('agents:gitStatus', async (e, id: unknown): Promise<GitStatus> => {
    const a = fromApp(e) && typeof id === 'string' ? agents.get(id) : undefined;
    return a && a.cwd ? folderGitStatus(a.cwd) : { repo: false };
  });
  // spec 085 FR-002: what the session did (files, lines, commits, time), read from git; the window passes only the id
  // FR-010: with the agent app's own totals when it reports them (bounded counts, its adapter id as the source), asked only when `final: true` (the End follows)
  ipcHandle('agents:sessionSummary', async (e, id: unknown, final?: unknown): Promise<SessionSummary> => {
    const a = fromApp(e) && typeof id === 'string' ? agents.get(id) : undefined;
    if (!a || !a.cwd) return { ok: false, error: 'unknown agent' };
    const epoch = finals.begin(a.id);
    const [sum, reported] = await Promise.all([sessionStarts.summarize(a.id, a.cwd), final === true ? readReported(router.forAgent(a.id), a.id) : undefined]); // the app's own totals only at the End: the lounge never shows them
    if (final === true && sum.ok) finals.offer(a.id, epoch, sum, Date.now());
    return sum.ok && reported ? { ...sum, reported } : sum;
  });
  // spec 009 FR-019..FR-024 (issue #685): the "Open with" menu. The window sends an agent id (and a fixed target id); the folder is main's.
  const ownedOf = (id: unknown) => ownedAgent(agents, id);
  const owDeps = () => realDeps((p) => shell.openPath(p), (p) => shell.showItemInFolder(p));
  /* FR-027: one guarded path; the workspace file if there is one, else the folder, of an agent main started */
  ipcHandle('agents:openInVSCode', (e, id: unknown) => (fromApp(e) ? openInFirstEditor(ownedOf(id), owDeps()) : { ok: false, error: 'invalid request' }));
  ipcHandle('agents:openWithTargets', (e, id: unknown) => (fromApp(e) ? listTargets(ownedOf(id), owDeps()) : []));
  ipcHandle('agents:openWith', (e, id: unknown, target: unknown) =>
    fromApp(e) ? openWith(ownedOf(id), target, owDeps()) : { ok: false, error: 'invalid request' },
  );
}
