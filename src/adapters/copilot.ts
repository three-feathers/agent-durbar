import { copilotHooksJson } from '../shared/foldersetup';
import { errorFacts } from '../shared/errorfacts';
import { makeSocketSafePrivateDir } from './privatedirs';
import { readCopilotOrgPolicy, resolveCopilotManaged } from './copilotOrgPolicy';
import type { CopilotManagedClient } from './copilotOrgPolicy';
import type { OrgPolicy } from '../shared/orgpolicy';
import { isAuthError, markAuthError, signInFromError } from './autherrors';
import { randomUUID } from 'crypto';
import { CopilotClient, RuntimeConnection, createAttributedPermissionResult } from '@github/copilot-sdk';
import { installRuntimeStderrFilter } from './copilotstderr';
import { MAX_ANSWER, parseQuestions, SkipNotes } from './questions';
import type { SkipReason } from './questions';
import { answerElicitation, cancelElicitations, declineElicitation, runElicitation, type ElicitWaiter } from './elicitation';
import { AUTOPILOT_ANSWER, goalText } from './autopilot';
import type { GoalTextResult } from './autopilot';
import { AUTOPILOT_NOT_ALLOW, AUTOPILOT_NO_PLAN, AUTOPILOT_ONE_RUN, AUTOPILOT_WAIT_TURN, AUTOPILOT_WIRED, AutopilotState, CLEAR_WAIT_MS, LINE_CAP_NOT_RESTORED, LINE_CLOSED, LINE_SELF_STARTED, LINE_UNCONFIRMED, capInForce, emitAutoAnswered, goalRefusal, lineNotCleared, within } from './autopilotHost';
import type { AutopilotTuning } from './autopilotHost';
import { MIN_CAP } from '../shared/credits';
import { cardReviewable, copilotReview, loadCardCheck } from './copilotAssisted';
import type { CardCheckModule, CopilotPermMode } from './copilotAssisted';
import type { ElicitAnswer } from '../shared/elicit';
import type { CopilotSession, MCPServerConfig, ModelInfo, PermissionRequest, PermissionRequestResult, ResumeSessionConfig, SessionConfig, SessionEvent } from '@github/copilot-sdk';
import type {
  AdapterCapabilities,
  AgentAdapter,
  LimitAction,
  AgentEvent,
  AgentMessage,
  AutopilotEnd,
  AutopilotSettings,
  CompactResult,
  ModelSwitchRequest,
  ModelSwitchResult,
  PermissionInfo,
  PermissionMode,
  GenerateTextOptions,
  GenerateTextResult,
  SignInCheck,
  StartOptions,
  Unsubscribe,
  WriteGuard,
} from './types';
import type { AdapterDescriptor } from './capabilities';
import type { QuotaRead } from '../shared/quota';
import { copilotQuota, quotaAccountKey, quotaFailureOf, quotaWithKey } from './quotamap';
import { EventMapper } from './map';
import type { EventBody, RawEvent } from './map';
import { autoTierToSend, compactResultFrom, managedAutoTierFrom, modelConfig, modelOptionFrom, runtimeHasAutoTiers, runtimeMessage, sdkTier, switchResultFrom, withAutoTiers } from './copilotmodel';
import type { ManagedAutoTier } from '../shared/modelswitch';
import type { ModelOption, RawModelInfo, RawSwitchResult } from './copilotmodel';
import { PermissionBroker, grantScope, isInsideRoots, mcpToolBlockList, startModeOf, summarize } from './permissions';
import type { BrokerEvent, PermissionLike } from './permissions';
import { resolveWorkspaceCwd } from './workspace';
import type { AgentProfile, PlanAnswer, SlashCommand, SlashExpansion } from './types';
import type { McpContextReport, McpSignInResult, McpToolInfo } from './types';
import { normMcpTools } from './mcptools';
import { copilotMcpContext } from './mcpcontext';
import { copilotHomeDir, copilotSlashPlaces, SlashCache, vscodeUserPromptDirs } from './slashcommands';
import type { SlashPlace } from './slashcommands';
import { cleanPlanText } from './plan';
import { copilotQuotaReset } from './usagelimit';
import { cleanSessionTitle, eventsToHistory, previousSessionsFor } from './history';
import { vendorTitle } from '../shared/vendortitle';
import type { HistoryLimits, HistoryResult, PreviousSession } from './history';
import { unpackedRuntimePath } from './runtime';
import * as os from 'os';
import * as fs from 'fs';
import * as path from 'path';
import { cleanSummary } from './handoff';
import { copilotVendorStats } from './vendorstats';
import type { VendorStats } from './vendorstats';
import type { HandoffResult } from './handoff';
import { sessionIdOk } from '../shared/sessionid';
import { allowedRemoteUrl, cleanRemoteError, isRemoteVisibility } from '../shared/remote';
import type { RemoteState } from '../shared/remote';
import { copilotAccount, copilotPlanLabel } from './accounts';
import type { AccountIdentity, AccountInfoOptions } from '../shared/account';
import { ACCOUNT_TEMP_PREFIXES } from '../shared/account';
import { sweepStaleTempDirs } from '../shared/attachments';
import { COPILOT_NO_REPORT, COPILOT_SANDBOX_NOTE_COMMAND, copilotHostSupport, copilotSandboxConfig, copilotSandboxHost, copilotSandboxState } from './copilotSandbox';
import type { CopilotHostSupport } from './copilotSandbox';
import { CREDENTIAL_FOLDER_REFUSAL, leftOutFields, sandboxRoots, splitFolders } from './sandboxRoots';
import { pathDirs as envPathDirs } from '../shared/pathdirs';
import type { SandboxHostView, SandboxState } from '../shared/api';
import { ShownError } from '../shared/shownerror';

const IMAGE_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
};

export type { ModelOption };

interface Live {
  session: CopilotSession;
  unsubscribe: () => void;
  cwd: string;
  broker: PermissionBroker;
  /** `session_limits_exhausted.requested` waiting for the user (spec 011): answered with `cancel` when the turn is stopped or the session ends. */
  limitRequestId?: string;
  /** Spec 052 FR-233: a Stop cancelled a limit request; until the next idle the runtime's `query` error is that Stop, not a failure (real 2026-11-02). */
  stoppedAtLimit?: boolean;
  /** A title reached the app (event or name.get), or name.get was already asked once (issue #126). */
  titled?: boolean;
  /** Spec 059 FR-011: the name Durbar stored with `name.set`. While it is set, a `session.title_changed` with any other title (an auto title, also after a compaction) is not passed on; the same title is a confirmation. Not cleared on idle. */
  userTitle?: string;
  askedTitle?: boolean;
  /** `ask_user` questions waiting for the user (spec 002 FR-058): request id -> waiter. */
  questions?: Map<string, { choices: string[]; resolve: (answer: string | null) => void }>;
  /** Spec 066: plans waiting for the user (request id -> answer); the runtime is in plan mode (set by a plan-first send). */
  plans?: Map<string, (answer: PlanAnswer) => void>;
  planMode?: boolean;
  /**
   * Spec 099 FR-059 (review on #967): the session's one operation queue. Autopilot on, Autopilot off and the part of a send up to the
   * runtime call run one at a time, each reading the session again at its start; Stop and End do not queue (they are counted instead).
   */
  ops?: Promise<void>;
  /** Spec 099 FR-059: End session has begun, so a queued step does nothing. */
  ending?: boolean;
  /**
   * Spec 099 FR-059: a turn-on sent `mode.set autopilot` and its `session.mode_changed` has not come: that change is Durbar's own, not
   * FR-006, even when Autopilot is off by then (the call timed out, failed, or a Stop came meanwhile).
   */
  ownTurnOn?: boolean;
  /** Spec 099 FR-059: which turn-on set `ownTurnOn`, so only its own timer clears it (one bound after it gave up). */
  ownTurnOnId?: number;
  /** MCP elicitations waiting for the user (spec 012 FR-151): request id -> waiter. */
  elicitations?: Map<string, ElicitWaiter>;
  /** The session's folders (spec 043: a profile file inside one is the repository's). */
  folders?: string[];
  /** Spec 116 T621: the office memory folders (`StartOptions.readOnlyFolders`) as RESOLVED and filtered at session start (`sandboxRoots`). They are the only source: a later sandbox config (mode change, reconnect) never adds a path, and keeps one only while its real path is still itself (`memoryStillThere`). */
  memoryRoots?: string[];
  /** Spec 012 FR-158: what a reconnect after a sign-in needs to resume this session on a new client with the same handlers and broker. */
  resumeConfig?: () => Record<string, unknown>;
  onSessionEvent?: (ev: SessionEvent) => void;
  /** Spec 061 FR-004: the private folder with the accepted folder hooks (removed when the session ends). */
  hookDir?: string;
  /** Changes made while the session ran, put back after a reconnect (FR-158): the credit cap, and MCP servers switched on or off. */
  cap?: number | null;
  mcpToggles?: Map<string, boolean>;
  /**
   * Spec 011 FR-070..FR-073: the runtime does not stop a session at its cap (real 2026-10-20), so Durbar does. The cap in force
   * (credits; null = none), the used nano-AIU (the runtime's last `usage_checkpoint` total plus the calls reported since), whether a
   * turn runs, and a Durbar-raised limit waiting for the user with the message it held back.
   */
  capNow?: number | null;
  /** Spec 099 FR-022, FR-059: the cap restore went unanswered or failed, so `capNow` is not known to be in force: the next goal sends its cap again. */
  capUnsure?: boolean;
  usedCheckpointNano?: number;
  usedSinceNano?: number;
  turnOpen?: boolean;
  localLimit?: { requestId: string; held?: AgentMessage };
  /** Spec 087: the state last emitted (undefined = none yet, null = nothing to show). */
  sandbox?: SandboxState | null;
  /** Spec 087 FR-007: why the sandbox is not in force; the first send is held back (or refused: `refuse`) until the person chooses. */
  sandboxHold?: { reason: string; refuse?: boolean };
  /** Spec 087: a `sandboxConfig` was accepted in this session (it stays after a switch to Allow all until the lowering of FR-022c resolves, or a new session). */
  sandboxFloor?: boolean;
  /** Spec 087 FR-022c: counts `applySandbox` calls, so a lowering that resolves after a later switch does not overwrite that switch's state. */
  sandboxSeq?: number;
  /** Spec 087 FR-022c (review on PR #833): a lowering that passed the time limit and has not answered yet; its late answer re-runs the mode. */
  lowerOutstanding?: boolean;
  /** Spec 087 FR-019: the organization requires the sandbox (from the start options). */
  requireOsSandbox?: boolean;
  /** Spec 087 FR-007a: the held send showed its note; Continue is accepted only while it is open (review on PR 733). */
  sandboxNoteOpen?: boolean;
  /** Spec 087: an `options.update` for the floor that is still running (a send waits for it). */
  sandboxApplying?: Promise<void>;
  /** Spec 099: the Autopilot state of this main session (FR-008: never a helper's). */
  auto?: AutopilotState;
  /** Spec 003 FR-123: the runtime answered `assisted` to Durbar's `permissions.setMode`: the judge's `approve` may be used (FR-124). In memory only (FR-129). */
  assisted?: boolean;
  /** Spec 003 FR-127, FR-128: the runtime permission mode Durbar last asked for; a change to anything else is not Durbar's. */
  assistedAsk?: CopilotPermMode;
  /** Spec 099 FR-022: the session's own cap (`a.maxAiCredits`), apart from the Autopilot cap in force in `capNow`. */
  ownCap?: number | null;
  /** Spec 099 FR-022: the Autopilot cap Durbar sent: its `session_limits_changed` is not the session's own, so main never saves it for the folder. */
  apCapSent?: number;
  /** Spec 099 FR-022: the runtime's limit request answered `cancel` for a run: neither it nor its completion reaches the window. */
  apLimitId?: string;
  /** Spec 099 FR-040: `session.task_complete` came; the end follows at `session.idle`. */
  pendingEnd?: AutopilotEnd;
  /** Spec 099: this run's own work was seen, so a `session.idle` is not a late one from before it. */
  sawWork?: boolean;
  /** Spec 099 FR-054: resolves on `session.mode_changed` to `interactive`. */
  modeAck?: () => void;
  selfStopping?: boolean; /* FR-006: turning a self-started loop off is in flight */
  /** Spec 052 FR-229: runtime calls of a Stop that have not answered yet, settled ones removed: a send made before they land is lost (real 2026-11-02). */
  lateCalls?: Set<Promise<void>>;
  /** Spec 052 FR-229: counts interrupts, so a send that waited through one does not go on. */
  interrupts?: number;
}

/** Spec 087 FR-022c (review on PR #833): why sends are held while a lowering that passed the time limit has not answered; the way back is a new session. */
export const COPILOT_LOWER_WAIT = 'it has not answered the earlier request to turn its sandbox off yet. End the session (or restart it) to start again with the sandbox';
/** Spec 087 FR-007: the note when Copilot's sandbox is not in force (nothing was sent), and the refusal under the policy (FR-019). */
export const copilotSandboxNotice = (reason: string): string => `Copilot could not start its OS sandbox: ${reason.replace(/[.\s]+$/, '')}. Nothing was sent.`;
export const copilotSandboxRefusal = (reason: string): string => `Copilot could not start its OS sandbox: ${reason.replace(/[.\s]+$/, '')}. Read-only and Ask first need it on this computer (your organization's policy), so nothing was sent.`;

/** Spec 052 FR-229: the row after an interrupt given up on; the runtime's own `session.idle` brings "Aborted" back when the abort lands. */
export const COPILOT_STOP_SENT = 'Stop sent: Copilot has not answered yet';
/** Spec 099 FR-059: a plan-first send whose `mode.set plan` waited while Autopilot was turned on. */
export const COPILOT_TURN_ON_STOPPED = 'Stop came before Autopilot was on, so Autopilot is off.';
/** Spec 099 FR-059: Autopilot was turned off again while its turn-on waited for Copilot. */
export const COPILOT_TURN_ON_OFF = 'Autopilot was turned off before it came on.';
/** Spec 099 FR-059: a runtime call of a queued send step (cap update, plan or interactive mode change) gave no answer within its bound. */
export const COPILOT_STEP_NO_ANSWER = 'Copilot did not answer in time, so this message was not sent.';
/** Spec 052 FR-229: the row while a send waits for a late abort, and the send's failure when it never answers. */
export const COPILOT_STOP_WAIT = 'Waiting for Copilot to stop the last turn';
export const COPILOT_STOP_NO_ANSWER = 'Copilot has not answered Stop yet, so your message was not sent. Send it again in a moment, or end the session.';
/** Spec 052 FR-230: a start of an id whose late close never answers. */
export const COPILOT_CLOSE_NO_ANSWER = 'Copilot has not finished closing this session, so it was not opened again. Try again in a moment.';

/** Spec 052 FR-234: a raise that stays at or under what was used; the runtime would take it and end the turn with no error (real 2026-11-02). */
const copilotRaiseTooLow = (used: number): string => `This session has already used ${used.toFixed(2)} AI credits, so the limit has to go above that. Add more, or remove the limit.`;
/** Spec 052 FR-235: the runtime's refusal of a cap under what was used, on `options.update` and `session.resume` (real 2026-11-02, runtime 1.0.101). */
const usedInRefusal = (e: unknown): number | undefined => {
  const n = Number(/already used ([\d.]+) AI credits/.exec(e instanceof Error ? e.message : String(e))?.[1]);
  return Number.isFinite(n) && n > 0 ? n : undefined;
};

/** FR-070: credits a live session has used, as far as the runtime reported them. */
const usedCredits = (live: Live): number => ((live.usedCheckpointNano ?? 0) + (live.usedSinceNano ?? 0)) / 1e9;
/** FR-071: a cap is set and what was used reached it. */
/** Spec 099: what a send does on Autopilot, read from the session's state at that moment. */
/** Spec 099 FR-059: a place in a session's operation queue (`reserve`). */
type Slot = { turn: Promise<void>; free: () => void };
type SendPlan = { startsRun: true; auto: AutopilotState; goal: GoalTextResult } | { startsRun: false; auto: AutopilotState | undefined; goal: undefined };
const overCap = (live: Live): boolean => typeof live.capNow === 'number' && live.capNow > 0 && usedCredits(live) >= live.capNow;
const nanoOf = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : undefined);

/** spec 043 FR-002: the folders Copilot reads agent files from: each session folder's `.github/agents` and the user's `~/.copilot/agents`. */
export function agentDirsFor(folders: readonly string[], home = os.homedir()): string[] {
  return [...new Set(folders)].map((f) => path.join(f, '.github', 'agents')).concat(path.join(home, '.copilot', 'agents'));
}

/** The part of the SDK's `session.rpc.agent` that FR-041 uses; `reload` is @experimental and may be missing in another SDK. */
export type AgentRpc = { reload?: () => Promise<unknown> } | undefined;
/** spec 043 FR-041: true when the runtime read its agent files again; false (never a throw) when it cannot. */
export async function reloadAgentsRpc(rpc: AgentRpc): Promise<boolean> {
  if (!rpc || typeof rpc.reload !== 'function') return false;
  try {
    await rpc.reload();
    return true;
  } catch {
    return false;
  }
}

/** spec 043 FR-001: an SDK agent as a generic profile; undefined for sub-agent-only agents. */
export function profileOf(a: { id?: unknown; name?: unknown; displayName?: unknown; description?: unknown; path?: unknown; source?: unknown; userInvocable?: unknown; tools?: unknown; model?: unknown; mcpServers?: unknown }, folders: readonly string[] = []): AgentProfile | undefined {
  const id = typeof a.id === 'string' && a.id ? a.id : typeof a.name === 'string' ? a.name : '';
  if (!id || a.userInvocable === false) return undefined;
  const name = cleanSessionTitle(a.displayName, 60) ?? cleanSessionTitle(a.name, 60) ?? id;
  const description = cleanSessionTitle(a.description, 200);
  // real (2026-10-19): agents loaded through `agentDirectories` are all reported as `user`, so a file inside a session folder is the
  // repository's (it asks once before use, FR-003) whatever the runtime says
  const inFolder = typeof a.path === 'string' && folders.some((f) => isInsideRoots(a.path as string, [f]));
  const source: AgentProfile['source'] = inFolder || a.source === 'project' || a.source === 'inherited' ? 'repo' : a.source === 'user' ? 'user' : 'other';
  return {
    id: id.slice(0, 100),
    name,
    ...(description ? { description } : {}),
    source,
    ...(typeof a.path === 'string' ? { path: a.path } : {}),
    // real (2026-10-19): the runtime reports "all tools" as `['*']`; that is the same as no list
    ...(Array.isArray(a.tools) && !a.tools.includes('*') ? { tools: a.tools.filter((t): t is string => typeof t === 'string').slice(0, 100) } : {}),
    ...(typeof a.model === 'string' && a.model ? { model: a.model.slice(0, 100) } : {}),
    ...(a.mcpServers && typeof a.mcpServers === 'object' ? { mcpServers: Object.keys(a.mcpServers as object).slice(0, 50) } : {}),
  };
}

/** What Copilot gets when the user skips an `ask_user` question (spec 002 FR-058). */
const SKIPPED_ANSWER = '(The user skipped the question. Decide yourself.)';

/** Spec 099 FR-020 (T090, T093): Copilot's continuation marker, in one place. A helper's message is never one (FR-008). */
export function copilotIsContinuation(ev: { type?: unknown; agentId?: unknown; data?: unknown }): boolean {
  return ev.type === 'user.message' && !ev.agentId && (ev.data as { isAutopilotContinuation?: unknown } | undefined)?.isAutopilotContinuation === true;
}

/**
 * Spec 099 FR-040: what `session.task_complete` means. No `outcome` is done (`real:` T090, T093); `blocked` is blocked (`read:`). `continue` or
 * `success: false` means the runtime rejected the completion and goes on (`read:` SDK 1.0.24), so the run goes on and keeps counting.
 */
export function copilotTaskEnd(d: { outcome?: unknown; success?: unknown } | undefined): AutopilotEnd | null {
  if (d?.outcome === 'blocked') return 'blocked';
  if (d?.outcome === 'continue' || d?.success === false) return null;
  return 'done';
}

const COPILOT_ID = 'copilot';
const COPILOT_NAME = 'GitHub Copilot';
/** From the code (spec 012 FR-009); not newly verified on a real account. Deeply frozen. */
export const COPILOT_CAPABILITIES: AdapterCapabilities = Object.freeze({
  interrupt: true,
  resume: true,
  images: true,
  models: true,
  effort: true,
  permissionModes: Object.freeze(['read-only', 'ask', 'allow'] as const),
  permModeSwitch: 'live',
  usage: Object.freeze({ tokens: true, costUsd: false, nanoAiu: true }),
  context: true,
  caps: true,
  helpers: true,
  history: true,
  listAtStart: true, // spec 059 FR-180: client.listSessions on the one shared runtime client every Copilot session uses (no session, no prompt, no credits)
  mcpStatus: true,
  mcpToggle: true,
  mcpStart: 'next-message', // spec 058 FR-010 (real 2026-10-21, runtime 1.0.22: the servers start with the first message, not at create or resume)
  mcpToggleApplies: 'live', // spec 019 (real: mcp.enable/disable)
  mcpToolFilter: true, // spec 069 FR-062: session excludedTools (read: SDK types; not run on a real account)
  mcpTools: true, // spec 069 FR-031: rpc.mcp.listTools (@experimental; read: SDK 1.0.22-1.0.26 rpc.d.ts; not run on a real account)
  mcpContext: 'reported', // spec 100 FR-001: rpc.metadata.getContextAttribution (@experimental; real: Copilot CLI 1.0.98 / SDK 1.0.22, T031 2026-11-02: `toolDefinition:<server>-<tool>` entries, `null` through the first turn; not seen: `deferTools: auto`, a plan without the call, Windows, macOS)
  mcpRestart: true, // spec 058 FR-012: rpc.mcp.restartServer (@experimental; real 2026-10-21, runtime 1.0.22), else disable then enable (fallback read: only)
  mcpBackgroundRenew: true, // spec 058 FR-218: Entra sign-ins expire about hourly while the list still says connected (owner, 2026-11-05)
  mcpSignInReconnect: true, // spec 058 FR-207: the automatic reconnect calls rpc.mcp.restartServer only and re-reads `list` 1.5 s later (real: T176/T177, runtime 1.0.103)
  mcpSignInAgain: true, // spec 058 FR-164: oauth.login forceReauth ("clears any cached OAuth token for the server and runs a full new authorization", read: SDK 1.0.22-1.0.26 rpc.d.ts; not run on a real account)
  mcpSignIn: true, // spec 058 FR-064: rpc.mcp.oauth.login (@experimental; read: SDK 1.0.22-1.0.26 rpc.d.ts; real: worked once, macOS 2026-10-23, one server; the rest in T105)
  mcpSignInSteps: "Sign in is not available for this server from Agent Durbar. Switch it off for this session if you do not need it.", // FR-068, FR-246: no CLI command (a CLI sign-in did not carry over)
  mcpSignInNote: 'Checked once on a real account; other servers and systems not yet.', // FR-074/FR-180: the row's honest note
  sessionStats: true, // spec 085 FR-012: rpc.usage.getMetrics (@experimental; read: SDK 1.0.24; not run on a real session)
  handoff: true, // spec 030 FR-034: rpc.history.summarizeForHandoff (cost unverified)
  modelSwitch: Object.freeze({ verified: true, contextTier: true }), // spec 030 Phase 3 (real 2026-10-20, Copilot Pro): switch, effort, long tier, confirmation and compact-and-switch (T041, T044, T045)
  planMode: true, // spec 066 FR-003: mode.set plan + onExitPlanModeRequest (@experimental)
  remote: true, // spec 054 FR-002: rpc.remote.enable/disable (@experimental; real 2026-10-20: `started: false` outside a GitHub repository, never seen started)
  renameSession: 'any', // spec 059 FR-007: rpc.name.set (@experimental; real 2026-10-20 on a live session, 0 credits); a stored session through a prompt-free resume: real 2026-10-21 (T050a, 0 credits)
  remoteService: Object.freeze({ name: 'GitHub', host: 'github.com', mobile: 'GitHub Mobile' }), // spec 054 FR-060
  osSandbox: true, // spec 087: the local sandbox through session.rpc.options.update (@experimental; read: SDK 1.0.22-1.0.26; not run on a real session)
  accountQuota: true, // spec 011 FR-081: account.getQuota (read: no session, no prompt, no spend; spec 068, spec 012 FR-156)
  deleteSession: true, // spec 006 FR-028: CopilotClient.deleteSession (read: SDK 1.0.22-1.0.26 client.d.ts; never run on a real session)
  oneShot: true, // spec 040 FR-015: a throw-away SDK session with no tools and no MCP, deleted after (real 2026-10-20: no tool ran, nothing left on disk)
  autopilot: Object.freeze({ capUnit: 'aiu', attachments: true, planApproval: true, verified: false, capMin: MIN_CAP }), // spec 099 FR-001: fakes only until T094; nothing in main or the window reads it before T030, T033
  assistedApproval: Object.freeze({ verified: false }), // spec 003 FR-121: rpc.permissions.setMode assisted (@experimental; read: SDK 1.0.24 / runtime 1.0.101; fakes only until T056, so real sessions do not show the switch, C8)
});

/** Spec 059 FR-007: Copilot's own name rule is stricter than Durbar's: no double quotes, at most 100 UTF-16 units, no control characters (SDK `types.d.ts`, `SessionConfig.name`). */
export function copilotNameError(name: string): string | undefined {
  if (!name || name !== name.trim()) return 'Copilot needs a name without leading or trailing spaces.';
  if (name.length > 100) return 'Copilot names are at most 100 characters.';
  if (name.includes('"')) return 'Copilot does not accept double quotes in a name.';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f-\u009f]/.test(name)) return 'Copilot does not accept control characters in a name.';
  return undefined;
}

/**
 * Spec 059 FR-007: the config of the prompt-free resume that renames a stored session: every permission request is denied (none can
 * arrive, nothing is sent), no MCP server, skill, hook or git operation is started, remote control stays off, no tool is offered.
 */
export function renameResumeConfig(workingDirectory: string): Record<string, unknown> {
  return {
    // the session's own folder (from its stored metadata), so it is not resumed in the runtime's default folder; nothing else about the session changes
    workingDirectory,
    suppressResumeEvent: true, // no `session.resume` event is written
    allowTranscriptRecovery: false, // a damaged transcript is refused, never repaired by a rename
    streaming: false,
    availableTools: [],
    mcpServers: {},
    enableConfigDiscovery: false,
    enableSkills: false,
    skipCustomInstructions: true,
    enableFileHooks: false,
    enableHostGitOperations: false,
    // SDK 1.0.22 honours this; SDK 1.0.26 removed `remoteSession` and ignores it. Do not rely on it as a control (spec 054 delta 2026-10-28):
    // remote control then hinges only on `rpc.remote.enable`, which Durbar calls only in `CopilotAdapter.setRemote(id, true)` (user action).
    remoteSession: 'off',
    onPermissionRequest: async (): Promise<PermissionRequestResult> => ({ kind: 'reject', feedback: 'Agent Durbar allows no tools here.' }) as PermissionRequestResult,
  };
}

/** Spec 054 FR-063 (real, 2026-10-20): not started in a plain folder, a `git init` folder and a private GitHub repository alike, on Copilot Free. */
/** Spec 012 FR-156 delta: the GitHub account is signed in but has no Copilot access (Copilot not enabled for it). */
export const NO_COPILOT_ACCESS = /not authorized to use this Copilot feature/i;
export const NO_COPILOT_ACCESS_DETAIL = 'Signed in to GitHub, but this account has no Copilot access yet: turn on Copilot for it (Copilot Free is enough) at github.com/settings/copilot, then choose Check again.';
const errorText = (e: unknown): string => (e instanceof Error ? e.message : String(e ?? ''));

/** Spec 061: the private folder that holds a session's accepted folder hooks (removed when the session ends). */
export const HOOK_DIR_PREFIX = 'durbar-folder-hooks-';
let hookDirsSwept = false;
/** Spec 087 FR-023: the runtime's environment: Durbar's own, with `TMPDIR` (and `TEMP`/`TMP` on Windows) set to the private folder. */
export function copilotRuntimeEnv(base: NodeJS.ProcessEnv, tmpDir: string, platform: string): Record<string, string> {
  const env: Record<string, string> = {};
  // any spelling of TMPDIR, TEMP or TMP is dropped first: Windows reads its environment without case (review of #1126)
  for (const [k, v] of Object.entries(base)) if (typeof v === 'string' && !/^(tmpdir|temp|tmp)$/i.test(k)) env[k] = v;
  env.TMPDIR = tmpDir;
  if (platform === 'win32') {
    env.TEMP = tmpDir;
    env.TMP = tmpDir;
  }
  return env;
}

/** Review nit #424: once per run, remove copies left by a crash (older than a day, so another running Durbar's are never touched). */
export function sweepOldHookDirs(now = Date.now(), dir = os.tmpdir()): void {
  if (hookDirsSwept) return;
  hookDirsSwept = true;
  try {
    for (const n of fs.readdirSync(dir)) {
      if (!n.startsWith(HOOK_DIR_PREFIX)) continue;
      const p = path.join(dir, n);
      try { const st = fs.lstatSync(p); if (st.isDirectory() && !st.isSymbolicLink() && now - st.mtimeMs > 24 * 3600_000) fs.rmSync(p, { recursive: true, force: true }); } catch { /* gone or not ours */ }
    }
  } catch { /* the temp folder cannot be listed: nothing to sweep */ }
}

export const REMOTE_NOT_STARTED = 'Copilot did not start remote control and gave no reason. It needs a paid Copilot plan: on Copilot Free it never started in our checks, on Copilot Pro it did.';

/** Spec 040 FR-015: how long one `generateText` may take before it is aborted (the same 3 minutes as Claude and Codex). */
export const ONE_SHOT_TIMEOUT_MS = 180_000;

/** Spec 058 FR-163: what `listMcpTools` says for a server that is not connected (nothing is asked of the runtime). */
export const MCP_NOT_CONNECTED = 'This server is not connected. Restart it or sign in first, then its tools can be listed.';
/** Spec 058 FR-163 (review on #625): the same for a server that is still starting. */
export const MCP_STARTING = 'This server is still starting. Its tools can be listed once it is connected.';

/**
 * Spec 040 FR-015: the config of the throw-away session behind `generateText`. Nothing can act and nothing is kept:
 * no tool from any source (`availableTools: []`, and `excludedTools` as a second lock), the MCP servers the runtime would load on its own
 * switched off by name, no skills, custom agents, discovered config, instructions, hooks, git context, memory, session store or
 * infinite-session workspace, an empty temp folder as the working directory, and the cheapest `auto` routing (as a new `auto` session).
 */
/** Spec 069 FR-062: Copilot's filter strings for the tools turned off in Durbar (`mcp:<server>-<tool>`). */
export function copilotExcludedTools(off: Readonly<Record<string, readonly string[]>> | undefined): string[] {
  const out: string[] = [];
  for (const [server, tools] of Object.entries(off ?? {})) for (const t of tools ?? []) if (typeof t === 'string' && t) out.push(`mcp:${server}-${t}`);
  return out.slice(0, 5000);
}

export function oneShotConfig(dir: string, disabledMcpServers: readonly string[] = []): Record<string, unknown> {
  return {
    workingDirectory: dir,
    ...modelConfig({ model: 'auto', autoTier: 'efficiency' }, false),
    streaming: false,
    availableTools: [],
    excludedTools: ['builtin:*', 'mcp:*', 'custom:*'],
    mcpServers: {},
    ...(disabledMcpServers.length ? { disabledMcpServers: [...disabledMcpServers] } : {}),
    enableConfigDiscovery: false,
    enableSkills: false,
    customAgents: [],
    skipCustomInstructions: true,
    enableOnDemandInstructionDiscovery: false,
    enableFileHooks: false,
    enableHostGitOperations: false,
    enableSessionStore: false,
    memory: { enabled: false },
    infiniteSessions: { enabled: false },
    embeddingCacheStorage: 'in-memory',
    // SDK 1.0.22 honours this; SDK 1.0.26 removed `remoteSession` and ignores it. Do not rely on it as a control (spec 054 delta 2026-10-28):
    // remote control then hinges only on `rpc.remote.enable`, which Durbar calls only in `CopilotAdapter.setRemote(id, true)` (user action).
    remoteSession: 'off',
  };
}

/**
 * Copilot adapter on the official `@github/copilot-sdk` (1.0.x, CLI runtime 1.0.98).
 * One CopilotClient (one runtime process) is shared; one SDK session per folder.
 */
export class CopilotAdapter implements AgentAdapter {
  readonly id = COPILOT_ID;
  readonly displayName = COPILOT_NAME;
  /** One constant shared with the descriptor (spec 012 FR-034). */
  readonly capabilities: AdapterCapabilities = COPILOT_CAPABILITIES;
  private listeners = new Set<(event: AgentEvent) => void>();
  private client: CopilotClient | undefined;
  private starting: Promise<CopilotClient> | undefined;
  /** Spec 012 FR-158: a running `refreshAuth` (calls that use a session wait for it). */
  private refreshing: Promise<void> | undefined;
  private sessions = new Map<string, Live>();
  /** Spec 011 FR-071: ids of Durbar-raised limit requests. */
  private capSeq = 0;
  /** Optional debug sink (DURBAR_LOG): fixed words, ids, lengths and codes of what was handed to the SDK, never its text (spec 120 FR-445). */
  debug?: (message: string) => void;
  /** Spec 065 FR-001: assigned by the main process (router.setWriteGuard). */
  writeGuard?: WriteGuard;
  /** Spec 040 FR-015: the `generateText` time limit; protected so a test can shorten it. */
  protected oneShotTimeoutMs = ONE_SHOT_TIMEOUT_MS;
  /** Spec 087: the host facts the floor is built with; protected so a test can set another platform, home folder or PATH. */
  protected sandboxPlatform: string = process.platform;
  protected sandboxHome: () => string = () => {
    try {
      return os.userInfo().homedir; // the OS account record, not HOME/USERPROFILE (spec 076 FR-172)
    } catch {
      return os.homedir();
    }
  };
  protected sandboxPathDirs: () => string[] = () => envPathDirs(process.env, process.platform);
  protected sandboxRealpath: (p: string) => string = (p) => fs.realpathSync.native(p);
  /** Spec 087 FR-007b: sessions continued without the OS sandbox, in memory for this run only. */
  private sandboxContinued = new Set<string>();
  /** Spec 087 FR-006: `getHostSupport()` once per runtime client. */
  private hostCache?: { client: CopilotClient; host: Promise<CopilotHostSupport | undefined> };
  /** One mapper per session (it remembers tool names, reasoning ids and sub-agent ids of that session). */
  private mappers = new Map<string, EventMapper>();
  /** Spec 099: test seams (no timers, no real clock). */
  protected autopilotTuning: AutopilotTuning = {};
  /** Spec 099 FR-053: `setAutopilot` was called on this adapter, so a goal may exist whatever `AUTOPILOT_WIRED` says. */
  private autopilotUsed = false;

  /**
   * Lazily start the shared runtime. Uses the logged-in Copilot user (e.g. `copilot login`). Protected so a test can hand in a fake client (no runtime process, no credits).
   * Spec 058 FR-161: ONE runtime per app run for every session, one-shot and check (each runtime process reads Copilot's keychain items
   * again, so a runtime per session would ask again per session on a Mac). A start that failed is not kept: the next call starts again
   * instead of failing for the rest of the run. A runtime that exits later is restarted by the SDK itself on the next create or resume
   * (`read:` SDK 1.0.22-1.0.26 `client.js` `createSession`/`resumeSessionInternal`: `if (!this.connection) await this.start()`).
   */
  protected async getClient(): Promise<CopilotClient> {
    if (this.client) return this.client;
    const starting = (this.starting ??= this.createClient().then(
      (c) => {
        if (this.starting === starting) this.client = c;
        return c;
      },
      (e: unknown) => {
        if (this.starting === starting) this.starting = undefined;
        throw e;
      },
    ));
    return starting;
  }

  /**
   * Spec 087 FR-023: each runtime's private TMPDIR, bound to its client (review of #1126: a folder held in one field could be removed from
   * under a runtime that a `getClient()` started while the old one was still stopping).
   */
  private runtimeTmps = new Map<CopilotClient, () => void>();

  /**
   * Start one runtime client. Protected so a test can hand in a new fake client each time (spec 012 FR-158).
   * Spec 087 FR-023 (K15, #755): the runtime gets a private temp folder as `TMPDIR` (`TEMP`/`TMP` on Windows), so the temp grant its
   * sandbox always adds is that folder, not the shared temp folder. The folder lives as long as that client: it is removed when exactly
   * that client is stopped (`releaseRuntimeTmp`), when its start fails, or by the quit sweep.
   */
  protected async createClient(): Promise<CopilotClient> {
    const tmp = makeSocketSafePrivateDir('durbar-cprt-'); // FR-024: room for Unix sockets under it (macOS's temp root is long)
    try {
      // Packaged app: run the runtime from app.asar.unpacked. Dev: the SDK's own runtime, still as a child process: the connection is
      // passed explicitly so an env such as COPILOT_SDK_DEFAULT_CONNECTION=inprocess cannot pick the in-process transport, which takes no env
      // (review of #1126). No token is passed or stored here; the runtime uses the Copilot login on this machine.
      const runtimePath = unpackedRuntimePath();
      this.debug?.(`runtime: ${runtimePath ? 'unpacked' : 'sdk default'}`); // spec 120 FR-445: no path
      const env = copilotRuntimeEnv(process.env, tmp.dir, process.platform);
      const c = await this.newClient(runtimePath ? { connection: RuntimeConnection.forStdio({ path: runtimePath }), workingDirectory: os.homedir(), env } : { connection: RuntimeConnection.forStdio(), env });
      this.runtimeTmps.set(c, tmp.cleanup);
      return c;
    } catch (e) {
      tmp.cleanup();
      throw e;
    }
  }

  /**
   * Construct and start the SDK client (a test overrides this to see the options without a runtime). Spec 120 T569: the runtime's stderr,
   * which the SDK copies to Durbar's stderr, is filtered to facts first (`copilotstderr.ts`).
   */
  protected async newClient(opts: ConstructorParameters<typeof CopilotClient>[0]): Promise<CopilotClient> {
    installRuntimeStderrFilter(process.stderr);
    const c = new CopilotClient(opts);
    await c.start();
    return c;
  }

  /** Spec 087 FR-023: removes the private temp folder of exactly this (stopped) client, never another runtime's. */
  private releaseRuntimeTmp(c: CopilotClient | undefined): void {
    if (!c) return;
    const cleanup = this.runtimeTmps.get(c);
    this.runtimeTmps.delete(c);
    cleanup?.();
  }

  /**
   * Spec 012 FR-158: make the shared runtime use a new sign-in. The SDK has no call that reloads the machine's stored login
   * (its `account.login` and `session.gitHubAuth.setCredentials` take a token, which Durbar never handles), so the client is
   * stopped gracefully and dropped; the next `getClient()` starts a fresh one, and every live session is resumed on it with
   * the same handlers, permission broker and grants. A card shows "Reconnecting Copilot…" meanwhile. A turn that was running
   * is cut (its history stays). Nothing started yet: nothing to do, the first client reads the new sign-in.
   */
  async refreshAuth(): Promise<void> {
    this.planCache = undefined; // spec 051 FR-022: a new sign-in may have a new plan
    if (this.refreshing) return this.refreshing;
    if (!this.client && !this.starting) return;
    const run = this.reconnect().finally(() => {
      if (this.refreshing === run) this.refreshing = undefined;
    });
    this.refreshing = run;
    return run;
  }

  private async reconnect(): Promise<void> {
    const old = this.client ?? (await this.starting?.catch(() => undefined));
    const ids = [...this.sessions.keys()];
    const busy = new Map<string, boolean>();
    const wasAuto = new Set<string>();
    for (const sid of ids) {
      const live = this.sessions.get(sid)!;
      busy.set(sid, await this.processing(live));
      // spec 099 FR-052: a sign-in refresh ends a run without a card; the resume below clears first and says so
      if (live.auto?.on) {
        live.auto.endQuietly();
        wasAuto.add(sid);
        live.capNow = live.ownCap ?? null;
      }
      live.unsubscribe();
      live.broker.denyPending(); // the old runtime's requests and questions die with it
      this.cancelQuestions(live, 'reconnect');
      live.limitRequestId = undefined;
      live.stoppedAtLimit = false; // spec 052 FR-233: the idle that would clear it dies with the old runtime
      live.lateCalls?.clear(); // spec 052 FR-230: the old runtime and its calls are gone
      this.emit(sid, { type: 'status', status: 'working', intent: 'Reconnecting Copilot…' });
    }
    this.lateCloses.clear();
    this.client = undefined;
    this.starting = undefined;
    if (old) {
      try {
        const errors = await old.stop();
        if (errors?.length) this.debug?.(`refreshAuth: ${errors.length} cleanup error(s) on the old client`);
      } catch (e) {
        this.debug?.(`refreshAuth: old client stop failed: ${errorFacts(e)}`); // spec 120 FR-445: class and code only
      }
    }
    this.releaseRuntimeTmp(old); // spec 087 FR-023: only the stopped runtime's own folder
    let client: CopilotClient;
    try {
      client = await this.getClient();
    } catch (e) {
      for (const sid of ids) this.dropAfterReconnect(sid, e);
      throw e;
    }
    for (const sid of ids) {
      const live = this.sessions.get(sid);
      if (!live?.resumeConfig || !live.onSessionEvent) continue;
      try {
        const cfg = { ...live.resumeConfig(), ...(live.cap !== undefined ? { sessionLimits: live.cap === null ? undefined : { maxAiCredits: live.cap } } : {}) };
        const { session, usedNano } = await this.resumeAtCap(client, sid, cfg as unknown as ResumeSessionConfig);
        if (usedNano !== undefined) { live.usedCheckpointNano = usedNano; live.usedSinceNano = 0; }
        live.session = session;
        live.unsubscribe = session.on(live.onSessionEvent);
        void session.rpc.eventLog.registerInterest({ eventType: 'session_limits_exhausted.requested' }).catch(() => undefined);
        live.sandboxFloor = undefined; // spec 087 FR-022d: the resumed session has no floor until applySandbox sends one (Allow all sends none)
        live.lowerOutstanding = undefined; // spec 087 FR-022c (review on PR #833): a lowering sent to the old runtime is not waited for; its answer is ignored
        await this.clearOnResume(sid, live, wasAuto.has(sid)); // spec 099 FR-053: before anything is sent; a failure ends the session below
        const wasAssisted = !!live.assisted;
        await this.resetRuntimeMode(live); // spec 003 FR-128, FR-129: the resumed runtime is Durbar's `manual`; the reviewer is not turned on again
        if (wasAssisted) this.emit(sid, { type: 'assisted' });
        await this.applySandbox(sid, live, live.broker.getMode(), client); // spec 087: the floor again on the new runtime, before any send
        for (const [name, on] of live.mcpToggles ?? []) {
          await (on ? session.rpc.mcp.enable({ serverName: name }) : session.rpc.mcp.disable({ serverName: name })).catch(() => undefined);
        }
        this.emit(sid, { type: 'status', status: 'idle', intent: busy.get(sid) ? 'Reconnected with the new sign-in. The running turn was stopped; send it again if needed.' : 'Reconnected with the new sign-in.' });
      } catch (e) {
        this.dropAfterReconnect(sid, e);
      }
    }
  }

  /** A session that could not be resumed after a reconnect is ended (its history stays on disk; sending again resumes it). */
  private dropAfterReconnect(sid: string, e: unknown): void {
    const live = this.sessions.get(sid);
    if (!live) return;
    live.broker.stop();
    this.sessions.delete(sid);
    this.endKeptFloor(sid, live);
    this.mappers.delete(sid);
    this.debug?.(`refreshAuth: ${sid.slice(0, 8)} not resumed: ${errorFacts(e)}`);
    this.emit(sid, { type: 'status', status: 'stopped', intent: 'Could not reconnect after the sign-in. Send a message to resume.' });
  }

  /** Spec 051 FR-007: the runtime's own sign-in status (no prompt, no credits). The login name, host and message are dropped. */
  async authStatus(): Promise<{ signedIn: boolean }> {
    const s = await (await this.getClient()).getAuthStatus();
    return { signedIn: !!s.isAuthenticated };
  }

  /** Spec 076 FR-198 (issue #602): the app's own machine policy, read-only. */
  async readOrgPolicy(): Promise<OrgPolicy> {
    let client: CopilotManagedClient | undefined;
    try {
      client = (await this.getClient()) as unknown as CopilotManagedClient;
    } catch {
      client = undefined; // no runtime: the machine file is the fallback
    }
    return readCopilotOrgPolicy(client);
  }

  /**
   * Spec 051 FR-011, FR-018, FR-022: the account the runtime reports (`getAuthStatus()`: login, host, how it signed in) and its plan.
   * No prompt; no credits (FR-022 evidence). `statusMessage` is not read. Personal data: never passed to `debug` (FR-015).
   */
  async accountInfo(opts: AccountInfoOptions = {}): Promise<AccountIdentity> {
    try {
      const client = await this.getClient();
      const id = copilotAccount(await client.getAuthStatus());
      if (id.status !== 'signed-in') return id;
      const plan = await this.planOf(client, opts).catch(() => undefined);
      return plan ? { ...id, plan } : id;
    } catch {
      return { status: 'unknown' };
    }
  }

  /**
   * Spec 011 FR-081: the account's quota snapshots from `account.getQuota` on the shared runtime client (no session, no prompt, nothing
   * billed; @experimental, and it can lag). A runtime without the call is "not reported". Only figures leave; login and token never do.
   */
  async accountQuota(): Promise<QuotaRead> {
    let key: string | undefined;
    try {
      const client = await this.getClient();
      // FR-095: getQuota names no account; the local auth status does. Only a one-way fingerprint of it goes on
      const st = (await client.getAuthStatus().catch(() => undefined)) as { host?: unknown; login?: unknown } | undefined;
      key = quotaAccountKey(st?.login, st?.host);
      const rpc = (client as unknown as { rpc?: { account?: { getQuota?: (p: object) => Promise<unknown> } } }).rpc;
      if (typeof rpc?.account?.getQuota !== 'function') return { kind: 'not-reported', reason: 'unsupported' };
      return quotaWithKey(copilotQuota(await rpc.account.getQuota({})), key);
    } catch (e) {
      if (isMethodNotFound(e)) return { kind: 'not-reported', reason: 'unsupported' };
      return quotaWithKey({ kind: 'failed', failure: quotaFailureOf(e) }, key);
    }
  }

  /** The whole plan read (a live session, or the throw-away's create, status and cleanup) may take this long; then no plan (FR-022). */
  protected planTimeoutMs = 3000;
  /** Each cleanup call of the throw-away session (disconnect, delete) may take this long. */
  protected planCleanupMs = 2000;
  /** A throw-away read still running after this long is not waited for again (a hung `createSession` never blocks Check again). */
  protected planStaleMs = 30_000;
  /** The plan, once per run (FR-022): asked again only on `recheck` (Check again, a finished sign-in) or after `refreshAuth`. */
  private planCache?: Promise<string | undefined>;
  /** The throw-away read in flight, also after its cap, so a second one never starts beside it. */
  private planInflight?: { p: Promise<string | undefined>; at: number };

  private capped<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
    let timer: NodeJS.Timeout | undefined;
    const limit = new Promise<undefined>((res) => { timer = setTimeout(() => res(undefined), ms); });
    return Promise.race([p.catch(() => undefined), limit]).finally(() => clearTimeout(timer));
  }

  /**
   * FR-022: the plan from a live session first (`gitHubAuth.getStatus` on a running session costs nothing more); otherwise one
   * throw-away session per run (kept until a recheck or a sign-in). The whole read is capped at `planTimeoutMs`.
   */
  private async planOf(client: CopilotClient, opts: AccountInfoOptions): Promise<string | undefined> {
    for (const live of this.sessions.values()) {
      const auth = (live.session.rpc as unknown as { gitHubAuth?: { getStatus?: () => Promise<unknown> } }).gitHubAuth;
      if (typeof auth?.getStatus !== 'function') continue;
      const st = await this.capped(auth.getStatus(), this.planTimeoutMs);
      const plan = copilotPlanLabel(st && typeof st === 'object' ? (st as { copilotPlan?: unknown }).copilotPlan : undefined);
      if (plan) return plan;
      break; // one live session answers for all of them
    }
    if (opts.recheck) this.planCache = undefined;
    if (!this.planCache) {
      const fresh = this.planInflight && Date.now() - this.planInflight.at < this.planStaleMs ? this.planInflight.p : this.startPlanRead(client, opts.disabledMcpServers ?? []);
      this.planCache = this.capped(fresh, this.planTimeoutMs);
    }
    return this.planCache;
  }

  /**
   * Spec 051 FR-018, FR-022: the Copilot plan, which only a session's `gitHubAuth.getStatus()` reports (`copilotPlan`; the client-level
   * `getAuthStatus()` has none). A throw-away session like the one-shot's (`oneShotConfig`: no tools, no custom agents, a temp folder,
   * and every MCP server the runtime would start by itself switched off by name, `disabledMcpServers`), with no message sent. It is
   * disconnected and deleted (each call capped), and its folder removed, in a `finally`, also when it resolves after the cap. Only
   * `copilotPlan` is read (the login and message in the same answer are dropped).
   */
  private startPlanRead(client: CopilotClient, disabledMcpServers: readonly string[]): Promise<string | undefined> {
    const run = (async (): Promise<string | undefined> => {
      sweepStaleTempDirs(os.tmpdir(), ACCOUNT_TEMP_PREFIXES, Date.now(), 3600_000); // leftovers of a quit mid-call (FR-022)
      const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-acct-'));
      let session: CopilotSession | undefined;
      try {
        const config = { ...oneShotConfig(dir, disabledMcpServers), onPermissionRequest: async (): Promise<PermissionRequestResult> => ({ kind: 'reject', feedback: 'Agent Durbar allows no tools here.' }) as PermissionRequestResult };
        session = await client.createSession(config as unknown as SessionConfig);
        const auth = (session.rpc as unknown as { gitHubAuth?: { getStatus?: () => Promise<unknown> } }).gitHubAuth;
        if (typeof auth?.getStatus !== 'function') return undefined;
        const st = await this.capped(auth.getStatus(), this.planTimeoutMs);
        return copilotPlanLabel(st && typeof st === 'object' ? (st as { copilotPlan?: unknown }).copilotPlan : undefined);
      } finally {
        if (session) {
          const id = session.sessionId;
          await this.capped(session.disconnect(), this.planCleanupMs);
          await this.capped(client.deleteSession(id), this.planCleanupMs);
        }
        fs.rmSync(dir, { recursive: true, force: true });
        sweepStaleTempDirs(os.tmpdir(), ACCOUNT_TEMP_PREFIXES, Date.now(), 3600_000);
      }
    })();
    const entry = { p: run, at: Date.now() };
    this.planInflight = entry;
    void run.catch(() => undefined).finally(() => { if (this.planInflight === entry) this.planInflight = undefined; });
    return run;
  }

  /**
   * Spec 012 FR-156: is the sign-in really valid? `getAuthStatus()` only looks on this computer (it also finds `gh` or keyring
   * credentials), so a "yes" is then confirmed with a server call that needs a valid token and spends nothing:
   * `account.getQuota` (@experimental; not cached by the SDK), or, when the runtime lacks it, `models.list` straight through the
   * RPC (the SDK's `listModels()` caches its first answer for the client's life, so it could not notice an expired sign-in).
   * An error that reads like a sign-in failure means signed out; anything else (network, timeout) is unknown.
   */
  async verifySignIn(): Promise<SignInCheck> {
    const client = await this.getClient();
    let local: { isAuthenticated?: boolean } | undefined;
    try {
      local = await client.getAuthStatus();
    } catch (e) {
      return { status: signInFromError(e) };
    }
    if (!local?.isAuthenticated) return { status: 'signed-out', detail: 'No Copilot sign-in on this computer.' };
    const rpc = (client as unknown as { rpc?: { account?: { getQuota?: (p: object) => Promise<unknown> }; models?: { list?: (p: object) => Promise<unknown> } } }).rpc;
    const calls: Array<() => Promise<unknown>> = [];
    if (typeof rpc?.account?.getQuota === 'function') calls.push(() => rpc.account!.getQuota!({}));
    if (typeof rpc?.models?.list === 'function') calls.push(() => rpc.models!.list!({}));
    else calls.push(() => client.listModels());
    // spec 012 FR-156 delta (real, CI account 2026-10-20): a GitHub sign-in without Copilot enabled passes the quota call, but
    // every model call answers 403 "not authorized to use this Copilot feature"; the model list (free) tells the two apart
    const listing = (): Promise<unknown> => (typeof rpc?.models?.list === 'function' ? rpc.models.list({}) : client.listModels());
    for (const call of calls) {
      try {
        await call();
        try {
          if (calls.length > 1) await listing();
        } catch (e) {
          if (NO_COPILOT_ACCESS.test(errorText(e))) return { status: 'unknown', detail: NO_COPILOT_ACCESS_DETAIL };
        }
        return { status: 'signed-in', detail: 'Signed in (checked with GitHub).' };
      } catch (e) {
        if (NO_COPILOT_ACCESS.test(errorText(e))) return { status: 'unknown', detail: NO_COPILOT_ACCESS_DETAIL };
        if (isAuthError(e)) return { status: 'signed-out', detail: 'GitHub did not accept the Copilot sign-in.' };
        // any other error (the runtime lacks the call, a network problem): try the next call, then say unknown
      }
    }
    return { status: 'unknown' };
  }

  /** Models visible to the logged-in user (no inference, no credits). */
  async listModels(fresh = false): Promise<ModelInfo[]> {
    const client = await this.getClient();
    if (fresh) {
      // spec 030 FR-071: the SDK's listModels() keeps its first successful answer, an empty one too, for the client's life; the runtime's own
      // call (the one verifySignIn uses) asks again. It is the same JSON-RPC method `models.list` the SDK's listModels() sends (read: client.js); the SDK
      // only fills default `capabilities` afterwards, which modelOptionFrom reads defensively. Not confirmed on a real account (KNOWN GAP). A runtime without it falls back to the cached list.
      const rpc = (client as unknown as { rpc?: { models?: { list?: (p: object) => Promise<{ models?: unknown }> } } }).rpc;
      if (typeof rpc?.models?.list === 'function') {
        const r = await rpc.models.list({});
        if (Array.isArray(r?.models)) return r.models as ModelInfo[];
      }
    }
    return client.listModels();
  }

  /** Cheapest model by billing multiplier, falling back to input token price. Undefined if none reports billing. */
  /**
   * What the logged-in account offers, in the shape the UI needs (no inference, no credits). Spec 007 FR-012/FR-017: the `auto` option gains the
   * routing tiers when the runtime is new enough (`getStatus().version`), and the organization's tier from `managedSettings.resolve` (read again
   * on every listing, so a changed policy shows; both calls cost nothing and are capped, and a failure only leaves the extra fields out).
   */
  async listModelOptions(opts?: { fresh?: boolean }): Promise<ModelOption[]> {
    const options = (await this.listModels(opts?.fresh === true)).map((m) => modelOptionFrom(m as unknown as RawModelInfo));
    if (!options.some((o) => o.id === 'auto')) return options;
    const client = await this.getClient();
    this.managedTier = undefined;
    // both reads at once (review on PR 642): the worst case is one time limit, not two
    const [status, managed] = await Promise.all([typeof client.getStatus === 'function' ? this.capped(client.getStatus(), this.policyTimeoutMs) : undefined, this.autoTierPolicy()]);
    return withAutoTiers(options, runtimeHasAutoTiers(status?.version), managed);
  }

  /** Spec 007 FR-017: how long a managed-settings or status read may take before it counts as "none". */
  protected policyTimeoutMs = 5000;
  private managedTier: Promise<ManagedAutoTier | undefined> | undefined;
  /** The organization's Auto tier (cached until the next listing). Read through the runtime only; Durbar never opens the policy files. */
  private autoTierPolicy(): Promise<ManagedAutoTier | undefined> {
    this.managedTier ??= (async () => {
      // spec 076 FR-198 (review on PR 644): the one shared Copilot policy reader, also used for the organization policy greying
      const r = await resolveCopilotManaged((await this.getClient()) as unknown as CopilotManagedClient, this.policyTimeoutMs);
      return r === undefined ? undefined : managedAutoTierFrom(r);
    })().catch(() => undefined);
    return this.managedTier;
  }

  isLive(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  async cheapestModel(): Promise<ModelInfo | undefined> {
    const models = (await this.listModels()).filter((m) => m.policy?.state !== 'disabled');
    const price = (m: ModelInfo): number =>
      m.billing?.multiplier ?? m.billing?.tokenPrices?.inputPrice ?? Number.POSITIVE_INFINITY;
    return [...models].sort((a, b) => price(a) - price(b))[0];
  }

  /**
   * Earlier Copilot CLI/SDK sessions whose working directory is `cwd`, newest first (no inference, no credits).
   * Sessions open in this app and empty ones (the runtime does not list sessions without events) are left out.
   */
  async listPreviousSessions(cwd: string, excludeIds: ReadonlySet<string> = new Set()): Promise<PreviousSession[]> {
    const client = await this.getClient();
    const metas = await client.listSessions();
    return previousSessionsFor(metas, cwd, new Set([...excludeIds, ...this.sessions.keys()]), process.platform, fs.realpathSync);
  }

  /**
   * Spec 006 FR-028: permanently removes one earlier session through the SDK (`session.delete`), never by touching files. Refuses a
   * malformed id and a session that is open in this adapter; an error from the runtime (for example "not found") is passed on.
   */
  async deleteSession(sessionId: string): Promise<void> {
    if (!sessionIdOk(this.id, sessionId)) throw new ShownError('That is not a session id.');
    if (this.sessions.has(sessionId)) throw new ShownError('That session is open. End it first.');
    await (await this.getClient()).deleteSession(sessionId);
  }

  /** Persisted messages and tool calls of a live (e.g. just resumed) session, capped, for replay in the chat panel. */
  async history(sessionId: string, limits?: Partial<HistoryLimits>): Promise<HistoryResult> {
    return eventsToHistory(await this.mustGet(sessionId).session.getEvents(), limits); // spec 095 FR-024: `limits` only from the search
  }

  async start(options: StartOptions): Promise<string> {
    const id = options.resumeSessionId ?? options.sessionId;
    return id ? this.withSessionLock(id, () => this.startLocked(options)) : this.startLocked(options);
  }

  private async startLocked(options: StartOptions): Promise<string> {
    await this.waitLateClose(options.resumeSessionId ?? options.sessionId);
    const { cwd, folders } = resolveWorkspaceCwd(options.workspace);
    const client = await this.getClient();
    let sid = options.resumeSessionId ?? options.sessionId ?? '';
    const blocked = mcpToolBlockList(options.disabledMcpTools); // spec 069 FR-063
    const broker = new PermissionBroker({
      roots: [cwd, ...folders],
      mode: startModeOf(options),
      blockedTools: () => blocked,
      beforeWrite: (paths) => this.writeGuard?.(sid, paths) ?? Promise.resolve(), // spec 065 FR-001
      emit: (e: BrokerEvent) => {
        switch (e.type) {
          case 'pending':
            return this.emit(sid, { type: 'status', status: 'needs-permission', intent: `Waiting for permission: ${e.permission.summary}`, permission: e.permission });
          case 'denied-policy':
            return this.emit(sid, { type: 'status', status: 'needs-permission', intent: `Denied (read-only mode): ${e.permission.summary}`, permission: e.permission });
          case 'resolved':
            this.emit(sid, { type: 'permission', permission: e.permission });
            // Back to work unless the session is being stopped (then 'stopped' follows).
            if (e.permission.via !== 'stopped') {
              const word = e.permission.state === 'approved' ? (e.permission.via === 'session' ? 'Allowed for this session' : 'Allowed') : 'Denied';
              this.emit(sid, { type: 'status', status: 'working', intent: `${word}: ${e.permission.summary}` });
            }
            return;
          case 'auto': // Allow all approved it: a permission event for the activity log; the window shows no card (spec 052 FR-071)
            return this.emit(sid, { type: 'permission', permission: e.permission });
          case 'grants':
            return this.emit(sid, { type: 'grants', grants: e.grants });
        }
      },
    });
    // spec 116 FR-020/T005 R1: the office memory folder is a read path of the broker, never `additionalDirectories` (the SDK does not say it is read-only)
    broker.allowReadPaths(options.readOnlyFolders ?? [], 'in-memory');

    // spec 087 FR-021a (K15): a shell command asked for while the sandbox is on gets the card's own line (an approved one was seen
    // running outside it on Linux); a copy of the request carries it, the runtime's object is not changed
    const onPermissionRequest = async (req: PermissionRequest, invocation?: { promptRequest?: unknown }): Promise<PermissionRequestResult> => {
      const live = this.sessions.get(sid);
      const note = String((req as { kind?: unknown }).kind) === 'shell' && live?.sandbox?.state === 'on';
      // spec 003 FR-124: the judge's verdict, normalized here; a copy of the request carries it (a field of the runtime's own by these names is dropped)
      const r = copilotReview(!!live?.assisted && broker.getMode() === 'ask', req, invocation?.promptRequest);
      const like: PermissionLike = { ...(req as unknown as PermissionLike), appReview: undefined, appReviewNote: r.note, ...(note ? { sandboxNote: COPILOT_SANDBOX_NOTE_COMMAND } : {}) };
      if (r.approve && this.reviewable(like)) like.appReview = 'approve'; // C5: a blind card, a finding, or a check that could not run, keeps the card
      const d = await broker.request(like);
      // FR-125: a judge-based approval says who decided, so `permission.completed` reports it; a card the user answered goes back as before
      if (d.kind === 'approve-once' && d.by === 'app-review') return createAttributedPermissionResult({ kind: 'approve-once' } as PermissionRequestResult, { outcome: 'auto_approved', source: 'assisted_approval', surface: 'sdk' }) as unknown as PermissionRequestResult;
      return (d.kind === 'approve-once' ? { kind: 'approve-once' } : d) as PermissionRequestResult;
    };

    // spec 066 FR-003: the runtime's plan (plan mode) waits for the user's answer; approve continues interactively (never autopilot)
    const onExitPlanModeRequest = async (req: { summary?: unknown; planContent?: unknown }): Promise<{ approved: boolean; selectedAction?: string; feedback?: string }> => {
      const live = this.sessions.get(sid);
      if (!live) return { approved: false };
      const text = cleanPlanText(typeof req.planContent === 'string' && req.planContent.trim() ? req.planContent : req.summary);
      const requestId = `copilot-plan-${randomUUID()}`;
      live.plans ??= new Map();
      const answer = await new Promise<PlanAnswer>((resolve) => {
        live.plans!.set(requestId, resolve);
        this.emit(sid, { type: 'plan', phase: 'proposed', requestId, text });
      });
      live.plans.delete(requestId);
      this.emit(sid, { type: 'plan', phase: 'resolved', requestId, action: answer.kind });
      if (answer.kind === 'approve') {
        live.planMode = false; // the runtime leaves plan mode with the selected action
        return { approved: true, selectedAction: 'interactive' };
      }
      if (answer.kind === 'revise') return { approved: false, feedback: answer.feedback };
      live.planMode = false;
      void live.session.rpc.mode.set({ mode: 'interactive' }).catch(() => undefined); // rejected: leave plan mode, nothing runs
      return { approved: false };
    };

    // spec 002 FR-058: Copilot's `ask_user` (legacy form) as a question card; allowed in every mode (a question is not an action)
    const onUserInputRequest = async (req: { question?: unknown; choices?: unknown; allowFreeform?: unknown }): Promise<{ answer: string; wasFreeform: boolean }> => {
      const live = this.sessions.get(sid);
      const asked = parseQuestions({ questions: [{ question: req.question, options: (Array.isArray(req.choices) ? req.choices : []).map((c) => ({ label: c })), multiSelect: false }] });
      // spec 099 FR-030: on a run every question gets the fixed sentence at once (`real:` T093: `ask_user` reaches this handler)
      if (live?.auto?.running) {
        if (asked.length) emitAutoAnswered((b) => this.emit(sid, b), randomUUID(), asked);
        return { answer: AUTOPILOT_ANSWER, wasFreeform: true };
      }
      if (!live || !asked.length) return { answer: SKIPPED_ANSWER, wasFreeform: true };
      const requestId = randomUUID();
      live.questions ??= new Map();
      const answer = await new Promise<string | null>((resolve) => {
        live.questions!.set(requestId, { choices: asked[0].options.map((o) => o.label), resolve });
        this.emit(sid, { type: 'question', phase: 'asked', requestId, questions: asked });
        this.emit(sid, { type: 'status', status: 'needs-permission', intent: 'Waiting for your answer' });
      });
      live.questions.delete(requestId);
      if (answer === null) {
        const reason = this.skips.take(requestId);
        this.debug?.(`question ${requestId.slice(0, 8)} cancelled: ${reason}`); // spec 052 FR-178: a code, never the question or an answer
        this.emit(sid, { type: 'question', phase: 'cancelled', requestId, reason });
        return { answer: SKIPPED_ANSWER, wasFreeform: true };
      }
      this.emit(sid, { type: 'question', phase: 'answered', requestId, answers: { [asked[0].question]: answer } });
      this.emit(sid, { type: 'status', status: 'working', intent: 'Answered' });
      return { answer, wasFreeform: !asked[0].options.some((o) => o.label === answer) };
    };

    // spec 012 FR-151: an MCP server's elicitation (a form, or a URL flow) in the question card; like a question, every mode
    const onElicitationRequest = async (ctx: { message?: unknown; requestedSchema?: unknown; mode?: unknown; url?: unknown; elicitationSource?: unknown }): Promise<ElicitAnswer> => {
      const live = this.sessions.get(sid);
      if (!live) return { action: 'cancel' };
      if (live.auto?.running) return declineElicitation((b) => this.emit(sid, b), randomUUID(), { message: ctx.message, schema: ctx.requestedSchema, mode: ctx.mode, url: ctx.url, source: ctx.elicitationSource }); // spec 099 FR-030
      live.elicitations ??= new Map();
      return runElicitation((b) => this.emit(sid, b), live.elicitations, randomUUID(), { message: ctx.message, schema: ctx.requestedSchema, mode: ctx.mode, url: ctx.url, source: ctx.elicitationSource }, (m) => this.debug?.(m));
    };

    // spec 061 FR-004 (research R3): the folder's ACCEPTED hooks only, in a private folder Durbar writes, through the SDK's explicit
    // `hookDirectories`; the repository's own hook files stay off (`enableFileHooks: false`, FR-017). Removed when the session ends.
    const hooksJson = copilotHooksJson(options.folderSetup);
    let hookDir: string | undefined;
    if (hooksJson) {
      sweepOldHookDirs();
      hookDir = fs.mkdtempSync(path.join(os.tmpdir(), HOOK_DIR_PREFIX));
      fs.chmodSync(hookDir, 0o700);
      fs.writeFileSync(path.join(hookDir, 'durbar-folder.json'), hooksJson, { mode: 0o600 });
    }
    const config = {
      workingDirectory: cwd,
      // spec 006 FR-019: a workspace's other folders (the SDK asks for them again on resume, which this config does)
      ...(folders.some((f) => f !== cwd) ? { additionalDirectories: folders.filter((f) => f !== cwd) } : {}),
      streaming: true,
      // Model, effort, tier and the `auto` routing (spec 030 FR-013): filled in below once it is known whether this is a create or a resume.
      // MCP (spec 019). The runtime also loads ~/.copilot/mcp-config.json and the built-in GitHub server on its own;
      // `disabledMcpServers` switches those off by name. Values (env, headers) are secrets: never logged, only names.
      ...(options.mcpServers && Object.keys(options.mcpServers).length ? { mcpServers: options.mcpServers as unknown as Record<string, MCPServerConfig> } : {}),
      ...(options.disabledMcpServers?.length ? { disabledMcpServers: options.disabledMcpServers } : {}),
      // spec 069 FR-062: single MCP tools turned off in Durbar; `excludedTools` "always takes precedence" (read: SDK 1.0.22-1.0.26 types.d.ts), MCP
      // tools by the runtime's wire name `<server>-<tool>` (read: toolSet.d.ts addMcp("github-list_issues")); not run on a real account
      ...(copilotExcludedTools(options.disabledMcpTools).length ? { excludedTools: copilotExcludedTools(options.disabledMcpTools) } : {}),
      // AI-credit cap (spec 011): the SDK calls it "AI Credits"; the app treats 1 AIU = 1 credit. `sessionLimits` is @experimental in SDK 1.0.22-1.0.26.
      ...(options.maxAiCredits && options.maxAiCredits > 0 && Number.isFinite(options.maxAiCredits) ? { sessionLimits: { maxAiCredits: options.maxAiCredits } } : {}),
      onPermissionRequest,
      onUserInputRequest,
      onExitPlanModeRequest,
      onElicitationRequest,
      // spec 043 FR-002: custom agents from explicit folders only (no config discovery, so no repository skills)
      agentDirectories: agentDirsFor([cwd, ...folders]),
      // spec 061 FR-017 (real 2026-10-20): without this the runtime runs a repository's own hooks (`.github/hooks/*.json`,
      // `.github/copilot/settings.json`) unasked, even in Read-only. Accepted ones come through `hookDirectories` instead.
      enableFileHooks: false,
      ...(hookDir ? { hookDirectories: [hookDir] } : {}),
      // spec 058 FR-070 (owner Q12 B): the runtime keeps an MCP server's OAuth sign-in in the OS keychain (types.d.ts: "shared
      // across sessions"); the SDK default "in-memory" drops it when the session ends. The runtime's own store: Durbar never
      // reads, lists or clears it. On create AND resume (the same config), so the FR-158 reconnect re-resume keeps it; not in
      // `oneShotConfig` or `renameResumeConfig` (no MCP there).
      mcpOAuthTokenStorage: 'persistent' as const,
    };
    const mcpN = Object.keys(options.mcpServers ?? {}).length;
    this.debug?.(`mcp: ${mcpN} server${mcpN === 1 ? '' : 's'}, ${(options.disabledMcpServers ?? []).length} off`); // spec 120 FR-445: counts
    let session: CopilotSession;
    // The saved model, effort and tier go on create AND resume, so a model the user switched to survives an ended session or a restart.
    // `modelConfig` adds the `auto` routing preference only to a NEW session (on resume it would override the session's own).
    // Spec 007 FR-017: under the organization's Auto tier no tier (or only the user's own, when the policy allows it) is sent.
    const managed = options.model === 'auto' ? await this.autoTierPolicy() : undefined;
    const resumed = (): Record<string, unknown> => ({ ...config, ...modelConfig(options, true, managed) });
    const created = (): Record<string, unknown> => ({ ...config, ...modelConfig(options, false, managed) });
    let resumedExisting = false; // its title is asked once (issue #126): the runtime may not send it again
    let usedNano: number | undefined; // spec 052 FR-235: opened over its cap, what the refusal said was used
    try {
      if (options.resumeSessionId) {
        ({ session, usedNano } = await this.resumeAtCap(client, options.resumeSessionId, resumed() as unknown as ResumeSessionConfig));
        resumedExisting = true;
      } else if (options.sessionId) {
        // An agent that was ended (or restored from the saved folder list) keeps its id: resume it when it has
        // history on disk, otherwise start a fresh session under that same id.
        const known = await client.getSessionMetadata(options.sessionId).catch(() => undefined);
        resumedExisting = !!known;
        if (known) ({ session, usedNano } = await this.resumeAtCap(client, options.sessionId, resumed() as unknown as ResumeSessionConfig));
        else session = await client.createSession({ ...created(), sessionId: options.sessionId } as unknown as SessionConfig);
      } else session = await client.createSession(created() as unknown as SessionConfig);
    } catch (e) {
      // review nit #424: the private copy of the accepted folder hooks does not outlive a session that never started
      if (hookDir) fs.rmSync(hookDir, { recursive: true, force: true });
      throw e;
    }
    sid = session.sessionId;
    const onSessionEvent = (ev: SessionEvent): void => {
      // Remember an open limit request so Stop / End can answer it (the runtime waits for a consumer once interest is registered).
      const live = this.sessions.get(sid);
      if (live && ev.type === 'session_limits_exhausted.requested') live.limitRequestId = ev.data.requestId;
      else if (live && ev.type === 'session_limits_exhausted.completed' && live.limitRequestId === ev.data.requestId) live.limitRequestId = undefined;
      if (live && ev.type === 'session.title_changed' && !ev.agentId) {
        // spec 059 FR-011: only this event is skipped; every other event (usage, cap, idle) goes on below
        if (live.userTitle !== undefined && (ev.data as { title?: unknown } | undefined)?.title !== live.userTitle) return;
        live.titled = true;
      }
      // spec 087 FR-008: the one named surface of a lost sandbox (`read:` SDK rpc.d.ts); also used for a missing capability, so the
      // chip may say less than is true, never more
      if (live && ev.type === 'session.warning' && !ev.agentId && (ev.data as { warningType?: unknown } | undefined)?.warningType === 'sandbox' && live.sandbox) {
        const msg = (ev.data as { message?: unknown }).message;
        this.setSandbox(sid, live, copilotSandboxState({ mode: live.broker.getMode(), platform: this.sandboxPlatform, host: { supported: true, capabilities: [] }, warning: typeof msg === 'string' ? msg : '' }));
      }
      if (live?.stoppedAtLimit) {
        if (ev.type === 'session.idle') live.stoppedAtLimit = false;
        else if (ev.type === 'session.error' && !ev.agentId && (ev.data as { errorType?: unknown }).errorType === 'query') return; // spec 052 FR-233
      }
      if (live && (ev.type === 'session.permissions_changed' || ev.type === 'session.managed_settings_enforced')) this.assistedEvent(sid, live, ev); // spec 003 FR-127
      const hidden = live ? this.autopilotEvent(sid, live, ev) : false;
      if (!hidden) this.map(sid, ev);
      if (live) this.trackCap(sid, live, ev);
      if (live && ev.type === 'session.idle') {
        this.askTitle(sid);
      }
    };
    const unsubscribe = session.on(onSessionEvent);
    // FR-158: a reconnect resumes with the same handlers but no model fields, so the session keeps the model the runtime stored
    // (it may have been switched since this start).
    const startCap = options.maxAiCredits && options.maxAiCredits > 0 && Number.isFinite(options.maxAiCredits) ? options.maxAiCredits : null;
    this.sessions.set(sid, { session, unsubscribe, cwd, folders: [cwd, ...folders], ...(options.readOnlyFolders?.length ? { memoryRoots: sandboxRoots(options.readOnlyFolders, this.sandboxRealpath) } : {}), broker, resumeConfig: () => ({ ...config }), onSessionEvent, capNow: startCap, ownCap: startCap, ...(usedNano !== undefined ? { usedCheckpointNano: usedNano } : {}), ...(hookDir ? { hookDir } : {}), ...(options.requireOsSandbox ? { requireOsSandbox: true } : {}) });
    // spec 043 FR-002: a resumed session keeps its selected agent (stored by the runtime): show it
    if (resumedExisting)
      void Promise.resolve()
        .then(() => session.rpc.agent.getCurrent())
        .then((r: { agent?: unknown } | undefined) => {
          const p = r?.agent ? profileOf(r.agent as Parameters<typeof profileOf>[0], [cwd, ...folders]) : undefined;
          if (p && this.sessions.has(sid)) this.emit(sid, { type: 'agentProfile', profile: p });
        })
        .catch(() => undefined);
    if (resumedExisting) this.askTitle(sid);
    // Without a registered consumer the runtime does not ask the user when the cap is reached (SDK docs of `registerInterest`).
    void session.rpc.eventLog.registerInterest({ eventType: 'session_limits_exhausted.requested' }).catch((err: unknown) => this.debug?.(`limit interest not registered: ${errorFacts(err)}`));
    if (!options.quiet) this.emit(sid, { type: 'status', status: 'idle', intent: `Ready in ${cwd}` });
    // spec 087 FR-004: the floor before the first send of a created or resumed session (a refused update holds the first send back)
    const live87 = this.sessions.get(sid);
    // spec 099 FR-053: a resumed session may come back in `autopilot`: out of it before anything is sent, or the start fails and nothing is sent
    if (live87 && resumedExisting) {
      try {
        await this.clearOnResume(sid, live87);
      } catch (e) {
        live87.unsubscribe();
        this.sessions.delete(sid);
        this.mappers.delete(sid);
        await session.disconnect().catch(() => undefined);
        if (hookDir) fs.rmSync(hookDir, { recursive: true, force: true });
        throw new ShownError(lineNotCleared(errorText(e)));
      }
    }
    if (live87) await this.resetRuntimeMode(live87); // spec 003 FR-128: before anything is sent, created or resumed
    if (live87) await this.applySandbox(sid, live87, startModeOf(options), client);
    return sid;
  }

  async send(sessionId: string, message: AgentMessage): Promise<void> {
    // spec 099 FR-059: the place in the session's queue and the Stop count are taken when the send is made, before any wait, so steps
    // run in the order they were asked for and a Stop after this drops the message
    const made = this.sessions.get(sessionId);
    const madeStops = made?.interrupts;
    const slot = made ? this.reserve(made) : undefined;
    let sent: { done: Promise<void> } | undefined;
    try {
      sent = await this.sendQueued(sessionId, message, made, madeStops, slot);
    } finally {
      slot?.free();
    }
    await sent?.done;
  }

  private async sendQueued(sessionId: string, message: AgentMessage, made: Live | undefined, madeStops: number | undefined, slot: Slot | undefined): Promise<{ done: Promise<void> } | undefined> {
    await this.refreshing?.catch(() => undefined); // FR-158: send on the reconnected session
    const live = this.mustGet(sessionId);
    const stops = live === made ? madeStops : live.interrupts; // a reconnect made a new session object: its own count
    await live.sandboxApplying?.catch(() => undefined);
    // spec 099: refusals first, so a refused message leaves everything as it was; read again at the step's start and after its waits
    const refusals = (): SendPlan => {
      const auto = live.auto?.on ? live.auto : undefined;
      if (auto && message.plan) throw new ShownError(AUTOPILOT_NO_PLAN);
      if (!auto || auto.running) return { startsRun: false, auto, goal: undefined };
      if (live.turnOpen) throw new ShownError(AUTOPILOT_WAIT_TURN);
      const goal = goalText(message.text, 'copilot');
      if (!goal.ok) throw new ShownError(goalRefusal(goal));
      return { startsRun: true, auto, goal };
    };
    refusals();
    // spec 099 FR-059: one step of the session's queue up to the runtime call, so no turn-on, Autopilot off or other send runs in between
    const step = (): Promise<{ done: Promise<void> } | undefined> => this.sendStep(sessionId, live, message, stops, refusals);
    return slot && live === made ? slot.turn.then(step) : this.serial(live, step);
  }

  /**
   * Spec 099 FR-059: the queued part of `send`. A Stop or End since `send` was called (or during a wait here) drops the message, as FR-229
   * drops one held by a Stop. Returns the runtime call in flight, which the caller waits for outside the queue.
   */
  private async sendStep(sid: string, live: Live, message: AgentMessage, stops: number | undefined, refusals: () => SendPlan): Promise<{ done: Promise<void> } | undefined> {
    const gone = (): boolean => this.sessions.get(sid) !== live || !!live.ending || live.interrupts !== stops;
    refusals();
    if (!(await this.waitLateCalls(sid, live))) return undefined;
    const first = refusals();
    // spec 087 FR-007: the sandbox is not in force: nothing is sent until the person chooses (or, under the policy, ever)
    const hold = live.sandboxHold;
    if (hold && !(this.sandboxContinued.has(sid) && !live.requireOsSandbox)) {
      if (live.requireOsSandbox || hold.refuse) throw new ShownError(hold.refuse ? hold.reason : copilotSandboxRefusal(hold.reason));
      live.sandboxNoteOpen = true;
      this.emit(sid, { type: 'sandbox', sandbox: live.sandbox ?? null, notice: { text: copilotSandboxNotice(hold.reason), actions: ['continue'] } });
      this.emit(sid, { type: 'status', status: 'idle', intent: 'Not sent: the OS sandbox could not start' });
      return undefined;
    }
    // spec 011 FR-071: at or over the cap the message is held and the user is asked (the runtime asks too, unless its limit came after a resume with none: spec 052 FR-231)
    if (overCap(live)) {
      this.raiseLocalLimit(sid, live, message);
      return undefined;
    }
    // spec 099: past every hold, so a held message starts no run (it comes back here when it is let go)
    let ready: SendPlan = first;
    if (first.startsRun) {
      // FR-022, FR-059: the Autopilot cap for this run, then Stop and Autopilot read again (they may have changed while it waited; a Stop
      // counts at once, before it has turned Autopilot off). Anything but a run starting now puts the session's own cap back. From a run's
      // last read to `begin()` there is no wait; every other wait is followed by the read below the mode change.
      // Every runtime call here is bounded (`bounded`): one that does not answer drops the message with COPILOT_STEP_NO_ANSWER after the
      // session's own cap is put back (bounded too), and the queue goes on.
      let again: SendPlan | undefined;
      try {
        await this.applyAutopilotCap(live, first.auto.settings?.cap);
        again = refusals(); // a Stop turned Autopilot off at once, so after one this is plain and dropped below
      } finally {
        if (!again?.startsRun) await this.restoreAutopilotCap(sid, live);
      }
      if (!again) return undefined; // a Stop or End: dropped (FR-229); Autopilot off alone: `again` is plain
      ready = again;
    }
    const { auto, startsRun, goal } = ready;
    live.turnOpen = true;
    try {
      // spec 066 FR-003: plan first: the runtime's own plan mode (it reads and proposes; nothing changes until the user approves)
      if (message.plan) {
        live.planMode = true; // from the ask: if it does not answer, the mode is not known and the next plain send resets it
        await this.bounded(live.session.rpc.mode.set({ mode: 'plan' }));
      } else if (live.planMode) {
        // review on #441: a plan-first turn that ended without a plan (the model just answered) left the runtime in plan mode, so a
        // normal message would never act: back to interactive first. A run never gets here: turning Autopilot on left plan mode.
        await this.bounded(live.session.rpc.mode.set({ mode: 'interactive' }));
        live.planMode = false;
      }
    } catch (e) {
      live.turnOpen = false; // FR-059: no answer (or a failure): the message is not sent and no turn is left open
      throw e;
    }
    if (gone()) { // FR-059: a Stop or End during any wait of this step (late calls, cap restore, mode change) drops the message
      live.turnOpen = false;
      return undefined;
    }
    // Files the user attached are theirs to share: the runtime may read them even outside the folders (spec 003 FR-023).
    if (message.attachments?.length) live.broker.allowReadPaths(message.attachments.map((a) => a.path));
    this.emit(sid, { type: 'status', status: 'working', intent: 'Thinking' });
    // Text files go as `file` attachments (the runtime reads them from disk). Images go as
    // base64 `blob` attachments with a mime type, the SDK's documented way to send an image.
    const attachments = (message.attachments ?? []).map((a) => {
      const name = path.basename(a.path);
      const mime = IMAGE_MIME[path.extname(a.path).toLowerCase()];
      if (a.kind === 'image' && mime) {
        return { type: 'blob' as const, data: fs.readFileSync(a.path).toString('base64'), mimeType: mime, displayName: name };
      }
      return { type: 'file' as const, path: a.path, displayName: name };
    });
    this.debug?.(`send ${sid.slice(0, 8)}: ${message.text.length} chars, attachments ${attachments.map((a) => (a.type === 'blob' ? `${a.mimeType} ${a.data.length}` : a.type)).join(', ') || 'none'}`); // spec 120 FR-445: lengths, no text or file name
    const atts = attachments.length ? attachments : undefined;
    if (!startsRun || !goal?.ok) {
      // spec 099 FR-058: during a run a plain message, never a new goal
      return { done: (async () => { await live.session.send({ prompt: message.text, attachments: atts }); })() };
    }
    // FR-010 (`real:` T090): before the send, whose first events may already belong to the run
    live.pendingEnd = undefined;
    live.sawWork = false;
    const run = auto.begin();
    const done = (async () => {
      try {
        await live.session.send({ prompt: goal.text, attachments: atts, agentMode: 'autopilot' } as Parameters<CopilotSession['send']>[0]);
      } catch (e) {
        auto.finish('error');
        await run.whenStopped();
        throw e;
      }
    })();
    return { done };
  }

  /** Spec 099 FR-059: a runtime call of a queued step, bounded like the turn-on: no answer in time fails with COPILOT_STEP_NO_ANSWER. */
  private bounded<T>(call: Promise<T> | T): Promise<T> {
    return within(Promise.resolve(call), this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS, 'Copilot').catch((e: unknown) => {
      throw e instanceof Error && /did not answer in time/.test(e.message) ? new ShownError(COPILOT_STEP_NO_ANSWER) : e;
    });
  }

  /** Spec 099 FR-059: a place in this session's queue: `turn` resolves when every step before it is done; `free` lets the next one go. */
  private reserve(live: Live): Slot {
    let free: () => void = () => undefined;
    const mine = new Promise<void>((res) => { free = res; });
    const turn = live.ops ?? Promise.resolve();
    live.ops = turn.then(() => mine);
    return { turn, free };
  }

  /** Spec 099 FR-059: runs `step` after every step queued before it on this session; a failed step does not stop the next. */
  private serial<T>(live: Live, step: () => Promise<T>): Promise<T> {
    const slot = this.reserve(live);
    return slot.turn.then(step).finally(slot.free);
  }

  /* ---------------- spec 099: Autopilot ---------------- */

  /** FR-002, FR-010, FR-022: on for the next messages, or off (a running run stops, FR-050). The broker keeps answering `onPermissionRequest`; never `setApproveAll`. */
  async setAutopilot(sessionId: string, settings: AutopilotSettings | null, reason: AutopilotEnd = 'stopped'): Promise<void> {
    // FR-059: the place in the queue and the Stop count are taken when this is asked for, as `send` takes them
    const made = this.sessions.get(sessionId);
    // FR-050: off during a run is the run's stop order, as Stop's is: it acts before anything is awaited and is not held by the queue (a run is no queued
    // step, and a sign-in refresh may hold the wait below for long). It still TAKES a slot, freed once the stop has finished (`whenStopped`: mode, abort,
    // cap restore), so a turn-on and a goal made right after it wait for the old run to be gone: its late abort cannot end the next run and its cap restore
    // cannot overwrite the next run's cap (review of #982, finding 2)
    if (settings === null && made?.auto?.running) {
      const held = this.reserve(made);
      return this.autopilotOff(sessionId, made, reason).finally(held.free);
    }
    const madeStops = made?.interrupts;
    // FR-059: off reads off at once, for a send step in flight (it goes plain); the mode change waits its turn in the queue
    const offNow = (l: Live | undefined): boolean => {
      const wasOn = !!l?.auto?.on;
      if (l?.auto && !l.auto.running) l.auto.settings = undefined;
      return wasOn;
    };
    const madeOn = settings === null ? offNow(made) : false;
    const slot = made ? this.reserve(made) : undefined;
    try {
      await this.refreshing?.catch(() => undefined);
      const live = this.mustGet(sessionId);
      const mine = !!slot && live === made;
      if (settings === null) {
        const wasOn = mine ? madeOn : offNow(live);
        const off = (): Promise<void> => this.autopilotOff(sessionId, live, reason, wasOn);
        return await (mine ? slot.turn.then(off) : this.serial(live, off));
      }
      this.checkTurnOn(live, settings);
      const stops = mine ? madeStops : live.interrupts;
      const on = (): Promise<void> => this.turnOnStep(sessionId, live, settings, stops);
      return await (mine ? slot.turn.then(on) : this.serial(live, on));
    } finally {
      slot?.free();
    }
  }

  /** FR-002, FR-022, D9: the refusals of a turn-on, read when it is asked for and again when its step starts. Returns the cap to use. */
  private checkTurnOn(live: Live, settings: AutopilotSettings): number | undefined {
    if (live.broker.getMode() !== 'allow') throw new ShownError(AUTOPILOT_NOT_ALLOW);
    if (live.auto?.running) throw new ShownError(AUTOPILOT_ONE_RUN);
    let cap = settings.cap;
    if (cap !== undefined) {
      if (!(typeof cap === 'number' && Number.isFinite(cap) && cap > 0)) throw new ShownError('Invalid credit cap.');
      cap = Math.max(cap, MIN_CAP); // D9: the runtime's own smallest cap
      this.refuseSpentCap(live, cap);
    }
    return cap;
  }

  /**
   * FR-010, FR-059: the turn-on as one step of the queue, so no send starts a run before its `mode.set autopilot` answered. That call is
   * bounded like the other Autopilot waits; a failure or no answer leaves Autopilot off, and a Stop or End before or during it does too.
   */
  private async turnOnStep(sid: string, live: Live, settings: AutopilotSettings, stops: number | undefined): Promise<void> {
    if (this.sessions.get(sid) !== live || live.ending) throw new ShownError('The session is not running.');
    if (live.interrupts !== stops) throw new ShownError(COPILOT_TURN_ON_STOPPED);
    const cap = this.checkTurnOn(live, settings);
    const auto = (live.auto ??= this.newAutopilot(sid, live));
    auto.turnOn({ ...settings, cap });
    this.autopilotUsed = true;
    live.ownTurnOn = true;
    const id = (live.ownTurnOnId = (live.ownTurnOnId ?? 0) + 1);
    const ms = this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS;
    // a late answer within one more bound is still ours; after that a mode change to `autopilot` is FR-006 again
    const forget = (): void => { setTimeout(() => { if (live.ownTurnOnId === id) live.ownTurnOn = false; }, ms).unref?.(); };
    try {
      await within(Promise.resolve(live.session.rpc.mode.set({ mode: 'autopilot' })), ms, 'Copilot');
    } catch (e) {
      auto.settings = undefined; // a failed or unanswered turn-on leaves Autopilot off
      live.planMode = true; // the mode is not known: the next plain send goes back to interactive first (a late answer is ours: `ownTurnOn`)
      forget();
      throw e;
    }
    // read again after that wait: End ended the session; a Stop, Autopilot off or a stricter mode (FR-051) turned Autopilot off meanwhile.
    // The caller is told the real outcome, and the runtime's own mode change for this call stays Durbar's (`forget` keeps it for a bound).
    const ended = this.sessions.get(sid) !== live || !!live.ending;
    const notAllow = live.broker.getMode() !== 'allow';
    if (ended || live.interrupts !== stops || notAllow || !auto.on) {
      auto.settings = undefined;
      forget();
      throw new ShownError(ended ? 'The session is not running.' : live.interrupts !== stops ? COPILOT_TURN_ON_STOPPED : notAllow ? AUTOPILOT_NOT_ALLOW : COPILOT_TURN_ON_OFF);
    }
    live.planMode = false; // `autopilot` left plan mode, so a run's send has no mode.set after its last check
    live.ownTurnOn = false; // answered and on: its mode change, before or after this, is no news
  }

  private async autopilotOff(sid: string, live: Live, reason: AutopilotEnd, wasOn = !!live.auto?.on): Promise<void> {
    const auto = live.auto;
    if (!auto || (!wasOn && !auto.on && !auto.running) || this.sessions.get(sid) !== live) return;
    if (auto.running) {
      auto.run?.end(reason);
      await auto.run?.whenStopped();
      return;
    }
    auto.settings = undefined;
    const ack = this.modeAck(live);
    try {
      // FR-059: bounded like every runtime call of a step, so a `mode.set` that never answers holds neither the queue nor a Stop
      await this.bounded(live.session.rpc.mode.set({ mode: 'interactive' }));
      await within(ack, this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS, 'Copilot');
    } catch {
      live.planMode = true; // the mode is not known: if the session lives on, the next plain send goes back to interactive first
      await auto.close(); // FR-054: not confirmed off, so the session ends (its End aborts what is going)
    }
  }

  private newAutopilot(sid: string, live: Live): AutopilotState {
    return new AutopilotState({
      // FR-050 (`real:` T093): `mode.set interactive` first, then `abort()`. After done it stays in `autopilot` (D8, FR-041).
      halt: async (reason) => {
        if (reason === 'done') return;
        const ack = this.modeAck(live);
        let failed: { e: unknown } | undefined;
        try {
          await live.session.rpc.mode.set({ mode: 'interactive' });
        } catch (e) {
          failed = { e };
        }
        await live.session.abort().catch(() => undefined);
        if (failed) throw failed.e;
        await ack;
      },
      interruptAgain: () => { void live.session.abort().catch(() => undefined); },
      failClosed: async () => {
        await this.stop(sid).catch(() => undefined);
        this.sessions.delete(sid); // a `disconnect` that threw still ends it here
      },
      settled: () => this.restoreAutopilotCap(sid, live),
      emit: (b) => this.emit(sid, b),
      spend: () => ({ unit: 'aiu', value: usedCredits(live) }),
    }, this.autopilotTuning);
  }

  /** FR-054: the next `session.mode_changed` to `interactive`. */
  private modeAck(live: Live): Promise<void> {
    return new Promise((resolve) => { live.modeAck = resolve; });
  }

  /** FR-022: a value at or below what was spent could do nothing. */
  private refuseSpentCap(live: Live, cap: number): void {
    const used = usedCredits(live);
    if (cap <= used) throw new ShownError(`A cap of ${cap} AI credits is not above what this session has spent (${Math.round(used * 100) / 100}).`);
  }

  /** FR-022: the lower of the session's cap and the Autopilot cap, for this run. Never touches `live.cap` or `ownCap`. */
  private async applyAutopilotCap(live: Live, cap: number | undefined): Promise<void> {
    if (cap === undefined) return;
    this.refuseSpentCap(live, cap);
    const want = capInForce(live.ownCap, cap);
    if (want === null || (want === live.capNow && !live.capUnsure)) return;
    live.apCapSent = want;
    try {
      await this.bounded(live.session.rpc.options.update({ sessionLimits: { maxAiCredits: want } }));
      live.capUnsure = false;
    } finally {
      live.capNow = want; // no answer (it may still land) or a failure: counted as sent, so the restore puts the session's own cap back
    }
  }

  /** FR-022: after every end the session's own cap again; a failure leaves the tighter one and says so. The cap card shows only if that cap itself is reached. */
  private async restoreAutopilotCap(sid: string, live: Live): Promise<void> {
    if (this.sessions.get(sid) !== live) return;
    const own = live.ownCap ?? null;
    if (live.apCapSent !== undefined && own !== live.capNow) {
      try {
        await this.bounded(live.session.rpc.options.update({ sessionLimits: own === null ? null : { maxAiCredits: own } })); // FR-059: bounded, so the queue goes on
        live.capNow = own;
        live.capUnsure = false;
      } catch {
        live.capUnsure = true; // FR-059: which cap is in force is not known: the next goal sends its own again
        this.emit(sid, { type: 'status', status: 'idle', intent: LINE_CAP_NOT_RESTORED });
      }
    }
    if (overCap(live) && !live.localLimit) this.raiseLocalLimit(sid, live);
  }

  /** FR-053: on a resume the mode is read, then set; the wait for the app's answer holds only when it really was in `autopilot`. */
  private async clearOnResume(sid: string, live: Live, wasOn = false): Promise<void> {
    if (!this.goalsWired()) return;
    const ms = this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS;
    const m = (await within(Promise.resolve(live.session.rpc.mode.get()), ms, 'Copilot')) as unknown;
    const found = (typeof m === 'string' ? m : (m as { mode?: unknown } | undefined)?.mode) === 'autopilot';
    const ack = found ? this.modeAck(live) : undefined;
    await within(Promise.resolve(live.session.rpc.mode.set({ mode: 'interactive' })), ms, 'Copilot');
    if (ack) await within(ack, ms, 'Copilot');
    if (found || wasOn) this.emit(sid, { type: 'status', status: 'idle', intent: LINE_CLOSED });
  }

  /** FR-006, FR-053 act on this session: main can turn Autopilot on, or `setAutopilot` ran here. */
  private goalsWired(): boolean {
    return (this.autopilotTuning.wired ?? AUTOPILOT_WIRED) || this.autopilotUsed;
  }

  /** FR-059: a turn-on given up on (failed, timed out or stopped) answered late: back to `interactive` as a step of the queue, with no FR-006 line and no abort. */
  private undoLateTurnOn(sid: string, live: Live): void {
    live.planMode = true;
    void this.serial(live, async () => {
      if (this.sessions.get(sid) !== live || live.ending || live.auto?.on || !live.planMode) return;
      await within(Promise.resolve(live.session.rpc.mode.set({ mode: 'interactive' })), this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS, 'Copilot');
      live.planMode = false;
    }).catch(() => undefined); // not confirmed: `planMode` stays, so the next plain send tries again
  }

  /** FR-006: the app went into its own loop without Durbar: out of it, and said in the chat. */
  private selfStarted(sid: string, live: Live): void {
    if (!this.goalsWired() || live.selfStopping) return;
    live.selfStopping = true;
    this.emit(sid, { type: 'status', status: 'idle', intent: LINE_SELF_STARTED });
    const ms = this.autopilotTuning.waitMs ?? CLEAR_WAIT_MS;
    void (async () => {
      try {
        await within(Promise.resolve(live.session.rpc.mode.set({ mode: 'interactive' })), ms, 'Copilot');
        await within(Promise.resolve(live.session.abort()), ms, 'Copilot');
      } catch { /* as Claude Code and Codex: not confirmed off, so the session ends */
        await this.stop(sid).catch(() => undefined);
        this.emit(sid, { type: 'status', status: 'stopped', intent: LINE_UNCONFIRMED });
      } finally {
        live.selfStopping = false;
      }
    })();
  }

  /** What a session event means for Autopilot (FR-006, FR-020, FR-021, FR-022, FR-040). True: the event does not reach the window. */
  private autopilotEvent(sid: string, live: Live, ev: SessionEvent): boolean {
    const e = ev as unknown as { type: string; agentId?: string | null; data?: Record<string, unknown> };
    const d = e.data ?? {};
    const auto = live.auto;
    if (e.type === 'session.session_limits_changed') {
      // FR-022: main saves a confirmed cap for the folder, so the Autopilot cap's own confirmation never goes there
      const cap = (d.sessionLimits as { maxAiCredits?: unknown } | undefined)?.maxAiCredits;
      return live.apCapSent !== undefined && cap === live.apCapSent && cap !== live.ownCap;
    }
    if (e.type === 'session_limits_exhausted.completed') return d.requestId !== undefined && d.requestId === live.apLimitId;
    if (e.agentId) return false; // FR-008: a helper's events count toward nothing
    if (e.type === 'session.mode_changed') {
      const own = live.ownTurnOn;
      live.ownTurnOn = false; // the runtime answers in order: the next mode change after a turn-on is that turn-on's, or none is coming
      if (d.newMode === 'interactive') { live.modeAck?.(); live.modeAck = undefined; }
      if (d.newMode === 'autopilot' && !auto?.on && own) this.undoLateTurnOn(sid, live); // FR-059: Durbar's own turn-on, answered after it was given up
      else if (d.newMode === 'autopilot' && !auto?.on) this.selfStarted(sid, live);
      else if (d.newMode !== 'autopilot' && auto?.running) auto.finish('stopped');
      return false;
    }
    if (copilotIsContinuation(e)) {
      live.sawWork = true;
      // after a done ending the runtime stays in `autopilot` (D8) and `halt` has nothing to do: a turn nobody counts is stopped as a run of its own that ends at once
      if (auto?.on && auto.run?.ended) auto.begin().end('error');
      else if (auto?.run) auto.run.continuation(); // counts it, or repeats `halt` after an end
      else this.selfStarted(sid, live);
      return false;
    }
    if (!auto?.running) return false;
    switch (e.type) {
      case 'user.message':
        live.sawWork = true;
        return false;
      case 'assistant.turn_start':
        live.sawWork = true;
        auto.run?.backstopTurn();
        return false;
      case 'session.task_complete': {
        const end = copilotTaskEnd(d);
        if (end) live.pendingEnd = end;
        return false;
      }
      case 'session.autopilot_objective_changed':
        if (d.status === 'paused' || d.status === 'cap_reached') auto.finish('blocked'); // `read:` SDK 1.0.24
        return false;
      case 'abort':
        if (d.reason === 'autopilot_credit_limit') auto.finish('cap'); // `read:` SDK 1.0.24
        return false;
      case 'session_limits_exhausted.requested':
        live.apLimitId = typeof d.requestId === 'string' ? d.requestId : undefined;
        void this.cancelLimit(live);
        auto.finish('cap');
        return true;
      case 'session.error':
        auto.finish('error');
        return false;
      case 'session.idle':
        if (!live.sawWork) return false; // an idle from before this run: its turn has not begun
        auto.finish(live.pendingEnd ?? (d.aborted ? 'stopped' : 'error'));
        return false;
      default:
        return false;
    }
  }

  /**
   * Stop = interrupt the current turn only. The session stays open and the agent returns to Ready, so the next
   * message just works. Pending permission requests are denied cleanly; "Approve for this session" grants stay.
   */
  /** spec 002 FR-058: the user's answer to an `ask_user` question; null = skipped. */
  answerQuestion(sessionId: string, requestId: string, answers: Record<string, string> | null): void {
    const q = this.sessions.get(sessionId)?.questions?.get(requestId);
    if (!q) return;
    const v = answers ? Object.values(answers).find((x) => typeof x === 'string' && x.trim()) : undefined;
    if (answers === null) this.skips.note(requestId, 'user');
    q.resolve(v ? v.replace(/\s+/g, ' ').trim().slice(0, MAX_ANSWER) : null);
  }

  /** spec 012 FR-151: the user's answer to an MCP elicitation (main checked it against the fields). */
  answerElicitation(sessionId: string, requestId: string, answer: ElicitAnswer): void {
    answerElicitation(this.sessions.get(sessionId)?.elicitations, requestId, answer);
  }

  /** Spec 066 FR-002: the user's answer to a proposed plan. */
  async resolvePlan(sessionId: string, requestId: string, answer: PlanAnswer): Promise<void> {
    const w = this.sessions.get(sessionId)?.plans?.get(requestId);
    if (w) w(answer);
  }

  /** Why each skipped question was skipped (spec 052 FR-178). */
  private readonly skips = new SkipNotes();

  private cancelQuestions(live: Live, why: SkipReason): void {
    for (const [id, q] of [...(live.questions ?? [])]) { this.skips.note(id, why); q.resolve(null); }
    for (const p of [...(live.plans?.values() ?? [])]) p({ kind: 'reject' }); // spec 066: Stop / End reject an open plan
    cancelElicitations(live.elicitations);
  }

  /**
   * Spec 073 FR-004/FR-009: the folder's and the user's skills, read by Durbar (the session has no config discovery, so the runtime does
   * not load them; real 2026-10-22). No built-ins: `session.send` hands a typed built-in to the model as text (real 2026-10-22).
   */
  private readonly slash = new SlashCache();
  private slashPlaces(live: { cwd: string; folders?: string[] }): SlashPlace[] {
    return copilotSlashPlaces([live.cwd, ...(live.folders ?? [])], copilotHomeDir(), undefined, vscodeUserPromptDirs());
  }

  async listSlashCommands(sessionId: string): Promise<SlashCommand[]> {
    const live = this.sessions.get(sessionId);
    return live ? this.slash.list(this.slashPlaces(live), { refresh: true }) : []; // the window opening its list: read afresh
  }

  async expandSlashCommand(sessionId: string, text: string): Promise<SlashExpansion | undefined> {
    const live = this.sessions.get(sessionId);
    return live ? this.slash.expand(text, () => this.slashPlaces(live)) : undefined; // no IO unless the text is a `/name` line
  }

  /** spec 043 FR-002: the session's selectable custom agents (`rpc.agent.list`, @experimental). */
  async listAgentProfiles(sessionId: string): Promise<AgentProfile[]> {
    const live = this.sessions.get(sessionId);
    if (!live) return [];
    const r = (await live.session.rpc.agent.list()) as { agents?: unknown[] } | undefined;
    return (r?.agents ?? []).map((a) => profileOf(a as Parameters<typeof profileOf>[0], live.folders ?? [live.cwd])).filter((p): p is AgentProfile => !!p);
  }

  /** spec 043 FR-041: read the agent files again (`rpc.agent.reload`, @experimental), so a new or deleted file shows in the list. */
  async reloadAgentProfiles(sessionId: string): Promise<boolean> {
    const live = this.sessions.get(sessionId);
    return live ? reloadAgentsRpc(live.session.rpc.agent as unknown as AgentRpc) : false;
  }

  /**
   * spec 043 FR-002: select a custom agent for the next turns, or the default agent (null). The runtime confirms with an event. The
   * runtime reads the agent file itself, so main's confirmed bytes (FR-044) are not passed on (a `[KNOWN GAP]` in the spec).
   */
  async selectAgentProfile(sessionId: string, id: string | null): Promise<AgentProfile | null> {
    const live = this.sessions.get(sessionId);
    if (!live) throw new ShownError('The session is not running.');
    if (id === null) {
      await live.session.rpc.agent.deselect();
      this.emit(sessionId, { type: 'agentProfile', profile: null });
      return null;
    }
    const p = (await this.listAgentProfiles(sessionId)).find((x) => x.id === id);
    if (!p) throw new ShownError('That agent is not available in this session.');
    await live.session.rpc.agent.select({ name: id });
    this.emit(sessionId, { type: 'agentProfile', profile: p });
    return p;
  }

  async interrupt(sessionId: string): Promise<void> {
    const live = this.sessions.get(sessionId);
    if (!live) return;
    const stopDone = this.stopSequence(live);
    try {
      live.interrupts = (live.interrupts ?? 0) + 1;
      // spec 099 FR-059: off at once, as Autopilot off is, so a send step reading it after a wait finds it off; the mode change follows below
      const apWasOn = !!live.auto?.on && !live.auto.running;
      if (apWasOn) live.auto!.settings = undefined;
      live.broker.denyPending();
      this.cancelQuestions(live, 'interrupt');
      if (live.limitRequestId) live.stoppedAtLimit = true;
      // spec 099 FR-050: Stop on Autopilot is the run's own stop order, and it starts before the limit card's answer is awaited
      const running = !!live.auto?.running;
      // FR-059: with no run, `apWasOn` keeps the mode change going although the settings were cleared above
      // FR-059 (review of #982, finding 2): it acts at once but holds a place in the queue until the stop is done, as `setAutopilot` off does, so a turn-on
      // and goal after this Stop wait for the old run's late abort and cap restore
      const held = running || apWasOn || live.auto?.on ? this.reserve(live) : undefined;
      const off = held ? (running ? this.autopilotOff(sessionId, live, 'stopped') : this.autopilotOff(sessionId, live, 'stopped', true)).finally(held.free) : undefined;
      await this.cancelLimit(live);
      if (running) {
        await off;
        if (this.sessions.get(sessionId) === live) this.emit(sessionId, { type: 'status', status: 'idle', intent: 'Aborted' });
        return;
      }
      if (off) {
        await off; // no run, but a typed turn may be going: it stops below
        if (this.sessions.get(sessionId) !== live) return;
      }
      const answered = await this.within(live, live.session.abort(), this.stopStepMs).catch(() => true); // a failure: nothing running; no answer: a hung runtime, given up on after stopStepMs, the interrupt goes on
      this.emit(sessionId, { type: 'status', status: 'idle', intent: 'Aborted' }); // the window settles its cards on this word
      if (!answered) this.emit(sessionId, { type: 'status', status: 'idle', intent: COPILOT_STOP_SENT }); // spec 052 FR-229: not aborted yet, real 2026-11-02
    } finally {
      stopDone();
    }
  }

  /** End the session: frees the runtime session. Its history stays on disk and sending again resumes it. */
  async stop(sessionId: string): Promise<void> {
    await this.refreshing?.catch(() => undefined);
    const live = this.sessions.get(sessionId);
    if (!live) return;
    live.ending = true; // spec 099 FR-059: a queued step does nothing from here
    const stopDone = this.stopSequence(live);
    try {
      live.auto?.endQuietly(); // spec 099 FR-052
      await this.cancelLimit(live);
      live.broker.stop(); // pending permissions are denied cleanly (renderer clears Approve/Deny) and grants are dropped
      this.cancelQuestions(live, 'stop');
      await this.within(live, live.session.abort(), this.stopStepMs).catch(() => undefined); // nothing running, or hung: given up on after stopStepMs
      live.unsubscribe();
      try {
        await this.within(live, live.session.disconnect(), this.stopStepMs); // a hung disconnect is given up on; a failing one still throws (after the hook folder is removed)
      } finally {
        // spec 061: the accepted folder hooks' private copy, removed even when disconnect() throws (re-review #424)
        if (live.hookDir) fs.rmSync(live.hookDir, { recursive: true, force: true });
      }
      this.keepLateClose(sessionId, live);
      this.sessions.delete(sessionId);
      this.mappers.delete(sessionId);
      this.endKeptFloor(sessionId, live);
      this.emit(sessionId, { type: 'status', status: 'stopped' });
    } finally {
      if (this.sessions.get(sessionId) === live) live.ending = false; // an End that threw left the session: it takes messages again
      stopDone();
    }
  }

  /** Spec 087 (review on PR 823): a floor kept in Allow all ends with its session; the next one starts with the mode's own state (none in Allow all). */
  private endKeptFloor(sid: string, live: Live): void {
    if (live.sandbox?.untilNewSession) this.setSandbox(sid, live, null);
  }

  /* ---------------- spec 003 FR-120..FR-133: Copilot's assisted approvals inside Ask first ---------------- */

  /** FR-124 (C5): the window's card helper (liveact.js), loaded once from the build's renderer folder; missing = every request keeps its card. */
  protected cardCheck: CardCheckModule | undefined = loadCardCheck();
  /** C8: tests on the fake SDK may turn the reviewer on before `assistedApproval.verified` is true; the app never sets this. */
  protected assistedUnverifiedOk = false;

  /** FR-124 (C5): the card this request would get (as the broker builds it), checked with the window's own rule. */
  private reviewable(like: PermissionLike): boolean {
    const sc = grantScope(like);
    const paths = (like.paths?.length ? like.paths : [like.fileName ?? like.path]).filter((x): x is string => typeof x === 'string' && !!x);
    return cardReviewable(this.cardCheck, { summary: summarize(like), kind: String(like.kind), scopeKey: sc.key, scopeLabel: sc.label, ...(sc.broad ? { broadScopeKey: sc.broad.key, broadScopeLabel: sc.broad.label } : {}), paths });
  }

  /** The runtime's `permissions` RPC group, or undefined (an older runtime has none: FR-123). */
  private permsRpc(live: Live): { setMode?: (p: { mode: CopilotPermMode }) => Promise<unknown>; getMode?: () => Promise<unknown> } | undefined {
    const p = (live.session.rpc as unknown as { permissions?: unknown }).permissions;
    return p && typeof p === 'object' ? (p as { setMode?: (p: { mode: CopilotPermMode }) => Promise<unknown>; getMode?: () => Promise<unknown> }) : undefined;
  }

  /** FR-123, FR-126: the switch off now (Durbar stops using verdicts at once), then the runtime back to `manual`, bounded; a failure is a debug code only. */
  private assistedManual(live: Live): Promise<void> {
    live.assisted = false;
    live.assistedAsk = 'manual';
    const p = this.permsRpc(live);
    if (typeof p?.setMode !== 'function') return Promise.resolve();
    return this.bounded(Promise.resolve().then(() => p.setMode!({ mode: 'manual' }))).then(
      () => undefined,
      () => this.debug?.('assisted: manual-not-confirmed'),
    );
  }

  /**
   * FR-121, FR-123: the reviewer on (runtime `assisted`) or off (`manual`) for a live session in Ask first. On counts only when the runtime's
   * answer says `assisted`; any other answer is the organization's block (FR-127); a missing, failed or late call leaves it off and is not
   * retried. `assistedApprovalModel` and judge instructions are never sent (C2, C3); never `setApproveAll` or the runtime's `allow-all`.
   */
  async setAssisted(sessionId: string, on: boolean): Promise<{ on: boolean; reason?: 'policy' | 'unsupported' | 'not-ask' }> {
    const live = this.sessions.get(sessionId);
    if (!live) return { on: false, reason: 'not-ask' };
    if (!on) {
      await this.assistedManual(live);
      return { on: false };
    }
    if (this.capabilities.assistedApproval?.verified !== true && !this.assistedUnverifiedOk) return { on: false, reason: 'unsupported' }; // C8, defence in depth (main refuses first)
    if (live.broker.getMode() !== 'ask' || live.auto?.on || live.auto?.running) return { on: false, reason: 'not-ask' };
    if (live.assisted) return { on: true };
    const p = this.permsRpc(live);
    if (typeof p?.setMode !== 'function') return { on: false, reason: 'unsupported' };
    live.assistedAsk = 'assisted';
    let mode: unknown;
    try {
      const r = await this.bounded(Promise.resolve().then(() => p.setMode!({ mode: 'assisted' })));
      mode = r && typeof r === 'object' ? (r as { mode?: unknown }).mode : undefined;
    } catch {
      this.debug?.('assisted: set-failed');
      void this.assistedManual(live); // a late answer may still have switched it: back to manual (not a retry of the turn-on)
      return { on: false, reason: 'unsupported' };
    }
    // a switch away from Ask first, an End, or a fallback while it was asked: what Durbar did meanwhile wins
    if (this.sessions.get(sessionId) !== live || live.broker.getMode() !== 'ask' || live.assistedAsk !== 'assisted') {
      void this.assistedManual(live);
      return { on: false, reason: 'not-ask' };
    }
    if (mode === 'assisted') {
      live.assisted = true;
      return { on: true };
    }
    void this.assistedManual(live);
    return { on: false, reason: 'policy' };
  }

  /** FR-128: after create and resume, the runtime's permission mode is Durbar's (`manual`; the switch is always off then, FR-129). Bounded; a code only in the debug log. */
  private async resetRuntimeMode(live: Live): Promise<void> {
    live.assisted = false;
    live.assistedAsk = 'manual';
    const p = this.permsRpc(live);
    if (typeof p?.setMode !== 'function') return; // an older runtime with no permission modes: nothing to reset
    let mode: unknown;
    try {
      if (typeof p.getMode === 'function') {
        const r = await this.bounded(Promise.resolve().then(() => p.getMode!()));
        mode = typeof r === 'string' ? r : r && typeof r === 'object' ? (r as { mode?: unknown }).mode : undefined;
      }
    } catch {
      this.debug?.('assisted: get-mode-failed'); // not known: set it anyway (below)
    }
    if (mode === 'manual') return;
    this.debug?.('assisted: runtime-mode-reset');
    await this.assistedManual(live);
  }

  /**
   * FR-127: a live fallback (`permissions_changed` Durbar did not ask for, or `managed_settings_enforced` for assisted approval) turns the
   * switch off and says the fixed sentence once; the runtime's own text is never read. A change to a mode Durbar never asked for is set back.
   */
  private assistedEvent(sid: string, live: Live, ev: SessionEvent): void {
    if (ev.agentId) return;
    const d = (ev as { data?: unknown }).data as Record<string, unknown> | undefined;
    const wanted = !!live.assisted || live.assistedAsk === 'assisted';
    if (ev.type === 'session.permissions_changed') {
      const mode = d?.mode;
      if (mode === live.assistedAsk) return;
      if (wanted && mode === 'manual') return this.assistedFellBack(sid, live);
      // a mode Durbar never asked for (`allow-all`, or `assisted` while the switch is off): back to `manual`, and the switch is off
      this.debug?.('assisted: runtime-mode-unasked');
      const was = !!live.assisted;
      void this.assistedManual(live);
      if (was) this.emit(sid, { type: 'assisted' });
    } else if (ev.type === 'session.managed_settings_enforced' && d?.escalation === 'assisted_approval' && wanted) this.assistedFellBack(sid, live);
  }

  private assistedFellBack(sid: string, live: Live): void {
    live.assisted = false;
    live.assistedAsk = 'manual';
    this.emit(sid, { type: 'assisted', reason: 'policy' });
  }

  /**
   * Change the permission mode of a live session without restarting it: the broker reads the mode on every request.
   * Optionally clears the session grants, approves what is pending now (Allow all) or denies it (Read-only).
   */
  setPermMode(sessionId: string, mode: PermissionMode, opts: { clearGrants?: boolean; approvePending?: boolean } = {}): { pending: number } {
    const live = this.sessions.get(sessionId);
    if (!live) return { pending: 0 };
    // spec 099 FR-051: main ends Autopilot first (T030); here too, so no path leaves it on outside Allow all (FR-002)
    if (mode !== 'allow' && (live.auto?.on || live.auto?.running)) void this.autopilotOff(sessionId, live, 'stopped');
    // spec 003 FR-126: every switch away from Ask first turns the app's reviewer off first (the runtime back to `manual`); never restored
    if (mode !== 'ask' && (live.broker.getMode() === 'ask' || live.assisted)) void this.assistedManual(live);
    live.broker.setMode(mode);
    // spec 087 FR-013: the new floor through options.update at the switch (to Allow all a floor in force is lowered, FR-022c)
    this.chainSandbox(sessionId, live, mode);
    if (opts.clearGrants) live.broker.clearGrants();
    let pending = live.broker.pendingCount();
    if (pending) {
      if (opts.approvePending && mode !== 'read-only') pending -= live.broker.approvePending();
      else if (mode === 'read-only') pending -= live.broker.denyPendingByUser();
    }
    return { pending };
  }

  /** Change the credit cap of a running session; `null` removes it. The SDK confirms with a `session.session_limits_changed` event. */
  /**
   * The session's name from the runtime (`rpc.name.get`, @experimental; no prompt, no credits), asked at most once per session:
   * after a resume, or when a turn ended without a `session.title_changed`. Failures are ignored and never retried (issue #126).
   */
  /* ---------------- spec 087: the OS sandbox floor ---------------- */

  /** Spec 087: how long a sandbox call may take before it counts as refused (a hung runtime never blocks a start). */
  protected sandboxTimeoutMs = 15_000;
  private timed<T>(p: Promise<T>, what: string): Promise<T> {
    return within(p, this.sandboxTimeoutMs, what); // FR-031 (review on #967): the one timeout race, autopilotHost's `within`
  }

  private hostSupport(client: CopilotClient): Promise<CopilotHostSupport | undefined> {
    if (this.hostCache?.client === client) return this.hostCache.host;
    const host = this.timed(Promise.resolve().then(() => (client as unknown as { rpc?: { sandbox?: { getHostSupport?: () => Promise<unknown> } } }).rpc?.sandbox?.getHostSupport?.()), 'Copilot')
      .then((r) => copilotHostSupport(r), () => {
        if (this.hostCache?.host === host) this.hostCache = undefined; // a failure is not kept: the next session asks again
        return undefined; // a missing method (older runtime), an error or no answer: unavailable (FR-006)
      });
    this.hostCache = { client, host };
    return host;
  }

  private setSandbox(sid: string, live: Live, st0: SandboxState | null): void {
    // FR-022c (review on PR #833): a floor this session set is (assumed) in force and a switch to Allow all will ask to lower it: said in the
    // normalized state, so the Allow all dialog can name it whatever the state word is
    const st = st0 && live.sandboxFloor && !st0.untilNewSession && !st0.managed ? { ...st0, heldFloor: true } : st0;
    if (JSON.stringify(st) === JSON.stringify(live.sandbox)) return;
    live.sandbox = st;
    this.emit(sid, { type: 'sandbox', sandbox: st });
  }

  /**
   * FR-022c: one sandbox change at a time per session, in order (a narrowing after a lowering is sent after the lowering settled); sends wait
   * for it. Without `mode` the session's mode when the change runs (the re-run after a late or overtaken lowering).
   */
  private chainSandbox(sid: string, live: Live, mode?: PermissionMode): void {
    const prev = live.sandboxApplying;
    const run = (): Promise<void> | undefined => (this.sessions.get(sid) === live ? this.applySandbox(sid, live, mode ?? live.broker.getMode()) : undefined);
    const applying: Promise<void> = prev ? prev.catch(() => undefined).then(run) : Promise.resolve(run());
    live.sandboxApplying = applying;
    void applying.finally(() => {
      if (live.sandboxApplying === applying) live.sandboxApplying = undefined;
    });
  }

  /** FR-022c (review on PR #833): the late answer of a lowering that passed the time limit. A floor that went off is reported or put back. */
  private lateLowering(sid: string, live: Live, handle: Live['session'], lowered: boolean): void {
    // an answer from an older session handle (a sign-in refresh resumed the session on a new runtime) or for an ended session is ignored
    if (this.sessions.get(sid) !== live || live.session !== handle || !live.lowerOutstanding) return;
    live.lowerOutstanding = undefined;
    if (lowered) live.sandboxFloor = undefined;
    else if (live.broker.getMode() === 'allow') return; // refused late: the floor stays, and the state already says so
    this.chainSandbox(sid, live); // Allow all: no floor (null); Read-only / Ask first: the floor is sent again, after the lowering
  }

  /**
   * Spec 116 T621: the memory folders stored at session start, kept only while each one's real path is still itself. Fail closed: a folder
   * that became a link (or whose real path changed or cannot be read) is dropped when Durbar sends the settings, so a swap after start
   * never reaches them. The compare is exact on every platform (the real-path call returns one canonical spelling, so a change of case
   * is a change; on Linux a sibling that differs only by case is another folder). A swap between this check and the sandbox applying
   * the settings is not covered (`[KNOWN GAP]`). Never adds a path.
   */
  private memoryStillThere(live: Live): string[] {
    return (live.memoryRoots ?? []).filter((p) => {
      try {
        return this.sandboxRealpath(p) === p;
      } catch {
        return false;
      }
    });
  }

  /** FR-004/FR-006/FR-007/FR-013: the floor for `mode` on this session; never throws (a failure holds the next send back). */
  private async applySandbox(sid: string, live: Live, mode: PermissionMode, client: CopilotClient | undefined = this.client): Promise<void> {
    const platform = this.sandboxPlatform;
    const seq = (live.sandboxSeq = (live.sandboxSeq ?? 0) + 1);
    if (mode === 'allow') {
      live.sandboxHold = undefined;
      live.sandboxNoteOpen = false;
      if (live.sandbox?.managed) return; // a managed floor is never lowered (a policy conflict): the state stays as it is
      const kept = copilotSandboxState({ mode, platform, keptFloor: live.sandboxFloor });
      this.setSandbox(sid, live, kept); // a fresh Allow all session: null, nothing sent; a floor in force: kept until the lowering resolves
      if (!kept || this.sessions.get(sid) !== live || live.lowerOutstanding) return; // an outstanding lowering: its late answer re-runs the mode
      // FR-022c (T066 verdict A, real: 2026-10-28, Linux, CLI 1.0.98 / SDK 1.0.22): clear the floor in place with exactly the proven payload
      const handle = live.session;
      const raw = Promise.resolve().then(() => handle.rpc.options.update({ sandboxConfig: { enabled: false }, sandboxConfigSource: 'session_disabled' }));
      let settled = false;
      raw.then(() => { settled = true; }, () => { settled = true; }); // registered before the race in timed(), so it runs first
      try {
        await this.timed(raw, 'Copilot');
      } catch {
        // refused or no answer: the floor is assumed in force; untilNewSession stays and Restart without the sandbox is offered (FR-022).
        // The person was told it is turned off, so the window says it was not (a toast). An answer after the limit is not ignored.
        if (!settled && this.sessions.get(sid) === live) {
          live.lowerOutstanding = true;
          raw.then(() => this.lateLowering(sid, live, handle, true), () => this.lateLowering(sid, live, handle, false));
        }
        if (this.sessions.get(sid) === live) this.emit(sid, { type: 'sandbox', sandbox: live.sandbox ?? null, notLowered: true });
        return;
      }
      if (this.sessions.get(sid) !== live || live.session !== handle) return; // the session ended (its kept floor with it) or was resumed on a new runtime
      live.sandboxFloor = undefined;
      // a later change ran while this lowering was out (sandboxSeq): the floor is off now, so that change's mode is applied again
      if (live.sandboxSeq !== seq) return this.chainSandbox(sid, live);
      return this.setSandbox(sid, live, null);
    }
    if (this.sandboxContinued.has(sid) && !live.requireOsSandbox) {
      live.sandboxHold = undefined;
      live.sandboxNoteOpen = false;
      return this.setSandbox(sid, live, copilotSandboxState({ mode, platform, host: { supported: true, capabilities: [] }, continued: true }));
    }
    if (live.lowerOutstanding) {
      // review on PR #833: a lowering that passed the limit may still land after a floor sent now, so nothing is claimed and nothing is sent
      // (FR-007 hold) until it answers; then the mode runs again (lateLowering)
      // the wait has no bound (accepted, FR-022c): End session or Restart session starts a new session that gets the floor again
      live.sandboxHold = { reason: COPILOT_LOWER_WAIT };
      const waiting = copilotSandboxState({ mode, platform, host: { supported: true, capabilities: [] } }); // state unknown
      return this.setSandbox(sid, live, waiting && { ...waiting, reason: 'Waiting for Copilot to answer the earlier request to turn its sandbox off.' });
    }
    // the session's own runtime client (never a new start here: a dispose during a start must not bring up another runtime)
    const c = client ?? (this.sessions.get(sid) === live ? await this.getClient().catch(() => undefined) : undefined);
    const host = c ? await this.hostSupport(c) : undefined;
    if (!host || !host.supported) {
      const st = copilotSandboxState({ mode, platform, host });
      live.sandboxHold = { reason: st?.reason ?? COPILOT_NO_REPORT };
      return this.setSandbox(sid, live, st);
    }
    const roots = sandboxRoots(live.folders ?? [live.cwd], this.sandboxRealpath);
    if (!roots.length) {
      live.sandboxHold = { reason: "Durbar could not limit Copilot's sandbox to this session's folders. Read-only and Ask first need at least one usable folder, so nothing was sent.", refuse: true };
      return this.setSandbox(sid, live, { state: 'off', covers: ['shell', 'mcp'], writes: mode === 'ask' ? 'folders' : 'none', verified: false, reason: 'No usable session folder for the sandbox.' });
    }
    const sandboxConfig = copilotSandboxConfig({ mode, roots, pathDirs: this.sandboxPathDirs(), host, home: this.sandboxHome(), platform, realpath: this.sandboxRealpath, extraRead: this.memoryStillThere(live) });
    // review round 3 on PR 733: the credential filter dropped the session's OWN folder: refuse (FR-015) instead of a floor that fails there
    const own = sandboxRoots([live.cwd], this.sandboxRealpath)[0];
    const granted = sandboxConfig ? (mode === 'ask' ? sandboxConfig.userPolicy.filesystem.readwritePaths : sandboxConfig.userPolicy.filesystem.readonlyPaths) : [];
    if (own === undefined) {
      live.sandboxHold = { reason: "Durbar could not limit Copilot's sandbox to this session's own folder. Read-only and Ask first need a usable folder, so nothing was sent.", refuse: true };
      return this.setSandbox(sid, live, { state: 'off', covers: ['shell', 'mcp'], writes: mode === 'ask' ? 'folders' : 'none', verified: false, reason: "This session's own folder is not usable for the sandbox." });
    }
    if (!sandboxConfig || !granted.includes(own)) {
      const holds = !host.capabilities.includes('denied_paths');
      live.sandboxHold = { reason: CREDENTIAL_FOLDER_REFUSAL('Copilot', holds), refuse: true };
      return this.setSandbox(sid, live, { state: 'off', covers: ['shell', 'mcp'], writes: mode === 'ask' ? 'folders' : 'none', verified: false, reason: holds ? 'This folder is a credential folder, sits inside one or holds one, so the OS sandbox keeps its commands out of it.' : 'This folder is a credential folder or sits inside one, so the OS sandbox keeps its commands out of it.' });
    }
    // review round 4 on PR 733: the other session folders the floor leaves out are named, never dropped silently
    const leftOut = splitFolders(live.folders ?? [live.cwd], live.cwd, granted, this.sandboxRealpath).leftOut;
    try {
      await this.timed(live.session.rpc.options.update({ sandboxConfig, sandboxConfigSource: 'session_flag' }), 'Copilot');
      live.sandboxFloor = true;
      live.sandboxHold = undefined;
      live.sandboxNoteOpen = false;
      const st = copilotSandboxState({ mode, platform, host, applied: true });
      const lo = leftOutFields(leftOut);
      this.setSandbox(sid, live, st && lo ? { ...st, ...lo } : st);
    } catch (e) {
      const st = copilotSandboxState({ mode, platform, host, refused: e instanceof Error ? e.message : String(e) });
      live.sandboxHold = { reason: st?.reason ?? 'Copilot refused the sandbox settings.' };
      this.setSandbox(sid, live, st);
    }
  }

  /** FR-007a/FR-007c/FR-007d: *Continue without the OS sandbox* for this session; Copilot never offers *Always continue*. */
  async continueWithoutSandbox(sessionId: string, opts: { always?: boolean } = {}): Promise<void> {
    const live = this.mustGet(sessionId);
    if (live.requireOsSandbox) throw new ShownError('Your organization requires the OS sandbox in Read-only and Ask first, so Durbar cannot continue without it.');
    if (opts.always) throw new ShownError('Always continue is not offered for Copilot: its sandbox can be fixed on this computer.');
    if (live.sandboxHold?.refuse) throw new ShownError(live.sandboxHold.reason);
    if (!live.sandboxHold || !live.sandboxNoteOpen) throw new ShownError('There is no OS sandbox note to answer for this session.'); // never switch off a working floor
    live.sandboxNoteOpen = false; // one-shot
    this.sandboxContinued.add(sessionId);
    live.sandboxHold = undefined;
    this.setSandbox(sessionId, live, copilotSandboxState({ mode: live.broker.getMode(), platform: this.sandboxPlatform, host: { supported: true, capabilities: [] }, continued: true }));
  }

  /** FR-012: Settings > Agent apps. */
  async sandboxHost(): Promise<SandboxHostView> {
    try {
      return copilotSandboxHost(await this.hostSupport(await this.getClient()), this.sandboxPlatform);
    } catch {
      return copilotSandboxHost(undefined, this.sandboxPlatform);
    }
  }

  private askTitle(sid: string): void {
    const live = this.sessions.get(sid);
    if (!live || live.titled || live.askedTitle) return;
    live.askedTitle = true;
    void live.session.rpc.name
      .get()
      .then((r: { name?: string | null } | undefined) => {
        const title = cleanSessionTitle(vendorTitle(r?.name)); // spec 114 T041
        if (!title || live.titled || this.sessions.get(sid) !== live) return;
        live.titled = true;
        this.emit(sid, { type: 'title', title });
      })
      .catch(() => undefined);
  }

  /**
   * Switch the model of a live session (spec 030 FR-003..FR-009, SDK `rpc.model.switchTo`, @experimental).
   * Built from the SDK 1.0.22-1.0.26 types and docs; run on a real paid account 2026-10-20 (T041..T046) and 2026-10-31 (spec 030 FR-060..FR-067).
   * Sent: model, effort, tier, `deferIfModelChangeQueued`, `source: 'model_picker'`, `runCompactionPreflight`.
   * Not sent: `requireAvailable` (spec 030 FR-067, real 2026-10-31: on a paid plan it answers `cancelled` for every model but `auto`; main checks the request against the account's list first).
   * NEVER sent: `repoScope`, `modelChangeScope`, `pickerPersistence` (they write Copilot's own settings) and `compactionDecision`
   * (its values are unknown). To "compact and switch" the context is compacted first with `history.compact` (trigger `model_switch`),
   * then the switch is asked again; if it still needs confirmation it is `rejected`, never looped.
   */
  async setModel(sessionId: string, request: ModelSwitchRequest): Promise<ModelSwitchResult> {
    const live = this.mustGet(sessionId);
    const model = request.model;
    if (request.confirm?.compaction === 'decline') return { status: 'rejected', model, message: 'The model was not changed.' };
    const mapper = this.mapperFor(sessionId);
    const tier = sdkTier(request.contextTier);
    // Spec 007 FR-014/FR-017: `auto` gets the chosen tier, else the app's cheapest routing (as a new `auto` session), and none under the
    // organization's tier; the runtime rejects an autoTier for any other model.
    const autoTier = autoTierToSend(model, request.autoTier, model === 'auto' ? await this.autoTierPolicy() : undefined, true);
    const params = {
      modelId: model,
      ...(request.effort !== undefined ? { reasoningEffort: request.effort } : {}),
      ...(tier ? { contextTier: tier } : {}),
      ...(autoTier !== undefined ? { autoTier } : {}),
      deferIfModelChangeQueued: true,
      runCompactionPreflight: true,
      source: 'model_picker' as const,
    };
    try {
      if (request.confirm?.compaction === 'accept') {
        // Compacting needs an idle session: never while a turn runs (the runtime would queue or reject it, behaviour unverified).
        if (await this.processing(live)) return { status: 'rejected', model, message: 'Compaction needs the agent to be idle. Stop the turn or wait, then switch again.' };
        const done = compactResultFrom(await live.session.rpc.history.compact({ trigger: 'model_switch' }));
        if (!done.success) return { status: 'rejected', model, message: done.message ?? 'The conversation could not be compacted, so the model was not changed.' };
      }
      mapper.expectUserModel(model);
      const out = switchResultFrom((await live.session.rpc.model.switchTo(params)) as RawSwitchResult, model);
      if (out.status === 'needs-confirmation' && request.confirm?.compaction === 'accept') {
        mapper.expectUserModel(undefined);
        return { status: 'rejected', model, message: 'The conversation is still larger than the new model\'s window after compacting. Pick a model with a larger window or start a new session.' };
      }
      if (out.status === 'needs-confirmation' || out.status === 'rejected') mapper.expectUserModel(undefined);
      return out;
    } catch (err) {
      mapper.expectUserModel(undefined);
      return { status: 'rejected', model, message: runtimeMessage(err, 'The runtime refused the switch.') };
    }
  }

  /** Remove a switch the runtime queued during a turn (`rpc.queue.removeAt`). What Stop does to a queued switch is unverified (T042). */
  async cancelQueuedModel(sessionId: string, queueId: string): Promise<void> {
    const live = this.mustGet(sessionId);
    const r = await live.session.rpc.queue.removeAt({ id: queueId });
    this.mapperFor(sessionId).expectUserModel(undefined);
    if (!r?.removed) throw new ShownError('Nothing was queued any more: the switch has already been applied or was cancelled.');
  }

  /** Manual compaction (`rpc.history.compact`, one model call = credits). Refused while the session works. `focus` is never logged. */
  async compact(sessionId: string, focus?: string): Promise<CompactResult> {
    const live = this.mustGet(sessionId);
    try {
      if (await this.processing(live)) return { success: false, message: 'The agent is working. Compact when it is idle.' };
      return compactResultFrom(await live.session.rpc.history.compact({ trigger: 'manual', ...(focus ? { customInstructions: focus } : {}) }));
    } catch (err) {
      return { success: false, message: runtimeMessage(err, 'The runtime refused to compact.') };
    }
  }

  /** Spec 085 FR-010/FR-012: the runtime's own totals (`rpc.usage.getMetrics`, experimental), as counts only; an older runtime without the call, or a bad answer, reports nothing. */
  async sessionStats(sessionId: string): Promise<VendorStats | undefined> {
    const live = this.mustGet(sessionId);
    const usage = (live.session.rpc as unknown as { usage?: { getMetrics?: () => Promise<unknown> } }).usage;
    if (typeof usage?.getMetrics !== 'function') return undefined;
    return copilotVendorStats(await usage.getMetrics());
  }

  /** Spec 030 FR-034: the runtime's own hand-off summary (`rpc.history.summarizeForHandoff`, experimental); the conversation is not changed. */
  async handoffSummary(sessionId: string): Promise<HandoffResult> {
    const live = this.mustGet(sessionId);
    const r = (await live.session.rpc.history.summarizeForHandoff()) as { summary?: unknown } | undefined;
    return { summary: cleanSummary(r?.summary) };
  }

  /**
   * Spec 040 FR-015: one prompt (first for the AI theme maker, retired in spec 040 FR-031) on a throw-away session of the shared runtime (no second process): see `oneShotConfig`.
   * Every permission request is denied; after `ONE_SHOT_TIMEOUT_MS` the turn is aborted. The session is disconnected and deleted from disk in
   * a `finally`, also on an error or a timeout, and its temp folder removed. Returns the last top-level assistant message and the AI credits
   * the runtime reported for the session (`assistant.usage`), if any. The prompt and the reply are never logged.
   */
  async generateText(prompt: string, opts: GenerateTextOptions = {}): Promise<GenerateTextResult> {
    const client = await this.getClient();
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-gen-'));
    let session: CopilotSession | undefined;
    let unsubscribe: () => void = () => undefined;
    let timer: NodeJS.Timeout | undefined;
    let timedOut = false;
    try {
      let text = '';
      let nano = 0;
      let finish: (err?: Error) => void = () => undefined;
      const done = new Promise<void>((resolve, reject) => (finish = (err) => (err ? reject(err) : resolve())));
      done.catch(() => undefined); // an error before `send` returns is still raised below, never unhandled
      const config = {
        ...oneShotConfig(dir, opts.disabledMcpServers ?? []),
        onPermissionRequest: async (): Promise<PermissionRequestResult> => ({ kind: 'reject', feedback: 'Agent Durbar allows no tools here.' }) as PermissionRequestResult,
      };
      session = await client.createSession(config as unknown as SessionConfig);
      unsubscribe = session.on((ev: SessionEvent) => {
        const e = ev as unknown as { type: string; agentId?: string | null; data?: Record<string, unknown> };
        const d = e.data ?? {};
        if (e.type === 'assistant.message' && !e.agentId && !d.parentToolCallId && typeof d.content === 'string' && d.content.trim()) text = d.content;
        else if (e.type === 'assistant.usage') {
          const n = Number((d.copilotUsage as { totalNanoAiu?: unknown } | undefined)?.totalNanoAiu);
          if (Number.isFinite(n) && n > 0) nano += n;
        } else if (e.type === 'session.idle' && !e.agentId) finish();
        else if (e.type === 'session.error' && !e.agentId) finish(new ShownError(`Copilot could not answer${typeof d.errorType === 'string' ? ` (${d.errorType.slice(0, 60)})` : ''}.`));
      });
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          timedOut = true;
          reject(new ShownError('Copilot gave no answer in time.'));
        }, this.oneShotTimeoutMs);
      });
      await Promise.race([session.send({ prompt }).then(() => done), timeout]);
      if (!text) throw new ShownError('Copilot gave no answer.');
      return { text, ...(nano > 0 ? { nanoAiu: nano } : {}) };
    } finally {
      clearTimeout(timer);
      unsubscribe();
      if (session) {
        const id = session.sessionId;
        if (timedOut) await session.abort().catch(() => undefined);
        await session.disconnect().catch(() => undefined);
        await client.deleteSession(id).catch(() => undefined); // nothing kept (a session with no turn may not be on disk yet)
      }
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * Spec 059 FR-007 (Q2 B): store the user's name in Copilot (`rpc.name.set`, @experimental), the field the CLI's `/rename` writes. A live
   * session is renamed directly. A session that is not live is resumed WITHOUT a prompt (`resumeSession` only, no `send`: no model
   * call, 0 credits expected), renamed, and released again (`disconnect`, in a `finally`); it stays on disk. Any error is thrown so
   * the caller keeps a Durbar-only name. The name is never logged.
   */
  async renameSession(sessionId: string, name: string): Promise<void> {
    if (!sessionIdOk(this.id, sessionId)) throw new ShownError('That is not a session id.');
    const bad = copilotNameError(name);
    if (bad) throw new ShownError(bad);
    await this.refreshing?.catch(() => undefined);
    // one lock per session id: a start or resume of the same session waits for a rename in flight, and the other way round
    return this.withSessionLock(sessionId, async () => {
      const live = this.sessions.get(sessionId);
      if (live) {
        await live.session.rpc.name.set({ name });
        live.titled = true; // the name is the user's: a later auto title must not replace it on screen
        live.userTitle = name; // and no other title reaches Durbar's sync rule while this session is open (spec 059 FR-011)
        return;
      }
      await this.waitLateClose(sessionId); // spec 052 FR-230
      const client = await this.getClient();
      const meta = await client.getSessionMetadata(sessionId).catch(() => undefined);
      const dir = meta?.context?.workingDirectory;
      if (!dir) throw new ShownError('Copilot has no folder stored for that session.');
      const session = await client.resumeSession(sessionId, renameResumeConfig(dir) as unknown as ResumeSessionConfig);
      try {
        await session.rpc.name.set({ name });
      } finally {
        await session.disconnect().catch(() => undefined);
      }
    });
  }

  /** Spec 059: runs `fn` after any earlier call for the same session id has finished (rename-resume and start/resume never overlap). */
  private sessionLocks = new Map<string, Promise<unknown>>();
  private withSessionLock<T>(id: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.sessionLocks.get(id) ?? Promise.resolve();
    const run = prev.catch(() => undefined).then(fn);
    const tail = run.catch(() => undefined);
    this.sessionLocks.set(id, tail);
    void tail.then(() => {
      if (this.sessionLocks.get(id) === tail) this.sessionLocks.delete(id);
    });
    return run;
  }

  /**
   * Spec 054 FR-002: remote control from github.com and GitHub Mobile (`rpc.remote.enable({ mode: 'on' })` / `disable()`, @experimental).
   * Feature-detected: an SDK without `rpc.remote` answers `ok: false`. Never called by Durbar on its own: the only caller with `on: true` is
   * `remoteops.ts` (IPC `agents:setRemote`, after the user's confirmation). The main session never sets `remoteSession` or the client's
   * `enableRemoteSessions` (spec 054 Q1); SDK 1.0.26 dropped both, so this call is the one real control (delta 2026-10-28). Only an allowed github.com URL leaves the adapter; nothing is logged.
   */
  async setRemote(sessionId: string, on: boolean): Promise<RemoteState> {
    const live = this.sessions.get(sessionId);
    if (!live) return { ok: false, error: 'This session is not running.' };
    const rpc = (live.session as unknown as { rpc?: Record<string, unknown> }).rpc;
    const remote = rpc?.remote as { enable?: (p: { mode: 'on' }) => Promise<unknown>; disable?: () => Promise<unknown> } | undefined;
    const fn = on ? remote?.enable : remote?.disable;
    if (!remote || typeof fn !== 'function') return { ok: false, error: 'This Copilot version cannot be controlled from GitHub.' };
    try {
      if (!on) {
        await remote.disable!();
        return { ok: true, on: false };
      }
      const r = ((await remote.enable!({ mode: 'on' })) ?? {}) as { url?: unknown; remoteSteerable?: unknown; started?: unknown };
      // spec 054 T020 (real, 2026-10-20): in a plain folder and in a `git init` folder with no remote the runtime answers
      // `{ started: false, remoteSteerable: false }` with no error and no URL; that is not "on"
      if (r.started === false) {
        await remote.disable!().catch(() => undefined);
        return { ok: false, error: REMOTE_NOT_STARTED };
      }
      const out: RemoteState = { ok: true, on: true, steerable: r.remoteSteerable === true };
      if (allowedRemoteUrl(r.url)) out.url = r.url;
      const vis = rpc?.visibility as { get?: () => Promise<unknown> } | undefined;
      if (vis && typeof vis.get === 'function') {
        try {
          const v = ((await vis.get()) ?? {}) as { synced?: unknown; status?: unknown; shareUrl?: unknown };
          if (isRemoteVisibility(v.status)) out.visibility = v.status;
          if (!out.url && allowedRemoteUrl(v.shareUrl)) out.url = v.shareUrl;
        } catch {
          // the visibility stays unknown; remote control itself is on
        }
      }
      return out;
    } catch (err) {
      return { ok: false, error: cleanRemoteError(err) };
    }
  }

  /** True while a turn or a background continuation runs. When the runtime cannot say, assume it does (the safe side: nothing is compacted mid-turn). */
  private async processing(live: Live): Promise<boolean> {
    try {
      return (await live.session.rpc.metadata.isProcessing()).processing !== false;
    } catch {
      return true;
    }
  }

  async setCap(sessionId: string, credits: number | null): Promise<void> {
    const live = this.mustGet(sessionId);
    if (credits !== null && !(credits > 0 && Number.isFinite(credits))) throw new ShownError('Invalid credit cap.');
    // spec 099 FR-022: during a run this changes the session's own cap; only a lower value applies now, and nothing lifts the Autopilot cap
    const held = live.auto?.running ? live.auto.settings?.cap : undefined;
    if (held !== undefined) {
      const want = capInForce(credits, held);
      if (want !== live.capNow) {
        live.apCapSent = want ?? undefined;
        await live.session.rpc.options.update({ sessionLimits: want === null ? null : { maxAiCredits: want } });
        live.capNow = want;
      }
      live.cap = credits;
      live.ownCap = credits;
      return;
    }
    await live.session.rpc.options.update({ sessionLimits: credits === null ? null : { maxAiCredits: credits } });
    live.cap = credits;
    live.ownCap = credits;
    live.capNow = credits;
  }

  /** FR-070: keep the used credits and the cap in force up to date from the session's own events; FR-072: stop a turn that crosses the cap. */
  private trackCap(sid: string, live: Live, ev: SessionEvent): void {
    const d = (ev as { data?: Record<string, unknown> }).data ?? {};
    if (ev.type === 'session.usage_checkpoint') {
      const n = nanoOf(d.totalNanoAiu);
      if (n !== undefined) { live.usedCheckpointNano = n; live.usedSinceNano = 0; }
    } else if (ev.type === 'assistant.usage') {
      const n = nanoOf((d.copilotUsage as { totalNanoAiu?: unknown } | undefined)?.totalNanoAiu);
      if (n !== undefined) live.usedSinceNano = (live.usedSinceNano ?? 0) + n;
    } else if (ev.type === 'session.session_limits_changed') {
      const cap = nanoOf((d.sessionLimits as { maxAiCredits?: unknown } | undefined)?.maxAiCredits);
      live.capNow = cap && cap > 0 ? cap : null;
    } else if (ev.type === 'session.idle') live.turnOpen = false;
    // after a call's report or the runtime's own total (on a resumed session the first checkpoint brings what was spent before)
    if ((ev.type === 'assistant.usage' || ev.type === 'session.usage_checkpoint') && live.turnOpen && !live.localLimit && overCap(live)) {
      if (live.auto?.running) live.auto.finish('cap'); // spec 099 FR-022: the run ends with cap; the card only if the restored cap is reached
      else void this.stopAtCap(sid, live);
    }
  }

  /** FR-071/FR-072: ask the user through the usual limit event; `held` is the message that was not sent. */
  private raiseLocalLimit(sid: string, live: Live, held?: AgentMessage): void {
    const requestId = `durbar-cap-${++this.capSeq}`;
    live.localLimit = { requestId, ...(held ? { held } : {}) };
    this.emit(sid, { type: 'limit', phase: 'exhausted', requestId, maxAiCredits: live.capNow ?? null, usedAiCredits: Math.round(usedCredits(live) * 100) / 100 });
  }

  /**
   * FR-072: a turn crossed the cap. Stop it first and let its "Aborted" idle reach the window (which settles any open limit as
   * cancelled), then ask. The call already in flight has spent what it spent: the cap is soft by one call.
   */
  private async stopAtCap(sid: string, live: Live): Promise<void> {
    live.localLimit = { requestId: 'durbar-cap-stopping' };
    try {
      await this.track(live, live.session.abort());
    } catch {
      /* already ended */
    }
    for (let i = 0; i < 50 && live.turnOpen && this.sessions.get(sid) === live; i++) await new Promise((r) => setTimeout(r, 100));
    live.turnOpen = false;
    // the session ended, or Stop answered meanwhile (it clears the placeholder): nothing to ask
    if (this.sessions.get(sid) !== live || live.localLimit?.requestId !== 'durbar-cap-stopping') return;
    this.raiseLocalLimit(sid, live);
  }

  /** Answer a limit: Durbar's own (FR-071/FR-072) here, the runtime's (`add` / `set` / `unset` / `cancel`) through the SDK. */
  async resolveLimit(sessionId: string, requestId: string, action: LimitAction): Promise<void> {
    const live = this.mustGet(sessionId);
    if (live.localLimit && live.localLimit.requestId === requestId) {
      const { held } = live.localLimit;
      live.localLimit = undefined;
      if (action.kind === 'cancel') {
        this.emit(sessionId, { type: 'limit', phase: 'resolved', requestId, action: 'cancel' });
        this.emit(sessionId, { type: 'status', status: 'idle', intent: 'Stopped at the spending limit' });
        return;
      }
      const cap = action.kind === 'add' ? (live.capNow ?? 0) + action.credits : action.kind === 'set' ? action.credits : null;
      if (cap !== null && cap <= usedCredits(live)) { // spec 052 FR-234: the runtime refuses this cap; ask again, the message still held
        live.capNow = cap;
        this.emit(sessionId, { type: 'limit', phase: 'resolved', requestId, action: action.kind });
        this.raiseLocalLimit(sessionId, live, held);
        return;
      }
      try {
        await this.setCap(sessionId, cap);
      } catch (e) {
        live.localLimit = { requestId, ...(held ? { held } : {}) }; // the card and its message stay: the window unlocks the card
        throw e;
      }
      this.emit(sessionId, { type: 'limit', phase: 'resolved', requestId, action: action.kind });
      if (held) await this.send(sessionId, held);
      else this.emit(sessionId, { type: 'status', status: 'idle', intent: 'Ready' });
      return;
    }
    // spec 052 FR-234: a request the raise would not lift: the card stays open and the runtime's turn keeps waiting
    const raisedTo = action.kind === 'add' && typeof live.capNow === 'number' ? live.capNow + action.credits : action.kind === 'set' ? action.credits : null;
    if (raisedTo !== null && raisedTo <= usedCredits(live)) throw new ShownError(copilotRaiseTooLow(usedCredits(live)));
    const response =
      action.kind === 'add' ? { action: 'add' as const, additionalAiCredits: action.credits }
      : action.kind === 'set' ? { action: 'set' as const, maxAiCredits: action.credits }
      : { action: action.kind };
    await live.session.rpc.ui.handlePendingSessionLimitsExhausted({ requestId, response });
    if (live.limitRequestId === requestId) live.limitRequestId = undefined;
  }

  private async cancelLimit(live: Live): Promise<void> {
    live.localLimit = undefined; // FR-073: a held message is dropped
    const id = live.limitRequestId;
    if (!id) return;
    live.limitRequestId = undefined;
    try {
      await this.within(live, live.session.rpc.ui.handlePendingSessionLimitsExhausted({ requestId: id, response: { action: 'cancel' } }), this.stopStepMs); // a hung runtime call must not keep Stop from going on (spec 052 FR-209)
    } catch {
      /* already answered elsewhere */
    }
  }

  /**
   * Spec 052 FR-229: the whole Stop counts as a late call from its first line, so a send cannot slip in between two of its calls (the abort
   * is only tracked once the cancel is done). Returns what ends it.
   */
  private stopSequence(live: Live): () => void {
    const calls = (live.lateCalls ??= new Set());
    let finished: () => void = () => undefined;
    const running = new Promise<void>((res) => { finished = res; });
    calls.add(running);
    return () => { calls.delete(running); finished(); };
  }

  /** Spec 052 FR-229: remembers a Stop's runtime call until it settles, whoever waits for it. */
  private track<T>(live: Live, p: Promise<T>): Promise<T> {
    const calls = (live.lateCalls ??= new Set());
    const settled: Promise<void> = p.then(() => undefined, () => undefined).finally(() => { calls.delete(settled); });
    calls.add(settled);
    return p;
  }

  /** Waits for `p` at most `ms`: true when it answered, false when given up on (it may still land; `lateCalls` keeps it until then; its later failure is not reported); a failure within `ms` is thrown. */
  private async within(live: Live, p: Promise<unknown>, ms: number): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const gaveUp = new Promise<boolean>((resolve) => { timer = setTimeout(() => resolve(false), ms); });
    try {
      return await Promise.race([this.track(live, p).then(() => true), gaveUp]);
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /**
   * Spec 052 FR-229: a message sent while an abort given up on has not landed is cleared by it, with no error (real 2026-11-02), so it
   * waits. False: the session ended or was stopped again meanwhile, and the message is dropped as Stop drops a held one.
   */
  private async waitLateCalls(sid: string, live: Live): Promise<boolean> {
    if (!live.lateCalls?.size) return true;
    const stops = live.interrupts;
    const stale = (): boolean => this.sessions.get(sid) !== live || live.interrupts !== stops;
    this.emit(sid, { type: 'status', status: 'working', intent: COPILOT_STOP_WAIT });
    try {
      const end = Date.now() + this.lateWaitMs;
      // again and again under one deadline: a call may start while the last ones are waited for
      while (live.lateCalls?.size && !stale()) {
        const left = end - Date.now();
        const landed = left > 0 && (await this.capped(Promise.all([...live.lateCalls]).then(() => true), left));
        if (!landed && !stale()) throw new ShownError(COPILOT_STOP_NO_ANSWER);
      }
      if (!stale()) await this.turnEnded(live);
      return !stale();
    } catch (e) {
      if (!stale()) this.emit(sid, { type: 'status', status: 'idle', intent: 'Not sent: Copilot has not answered Stop' }); // never left on "working"
      throw e;
    }
  }

  /**
   * Spec 052 FR-232: the abort answers before its turn's idle (real 2026-11-02: 1 ms), and that idle's `Aborted` settles any card the window
   * shows, so what comes next waits for it. `isProcessing` can say no just before the idle arrives (same millisecond), hence the grace.
   */
  private async turnEnded(live: Live): Promise<void> {
    const end = Date.now() + this.turnEndWaitMs;
    while (Date.now() < end) {
      if (!(await this.capped(this.processing(live), this.turnEndWaitMs))) break; // an experimental call: `processing` says yes when it cannot tell, so this ends at the deadline
      await new Promise((res) => setTimeout(res, 50));
    }
    await new Promise((res) => setTimeout(res, 100));
  }

  /**
   * Spec 052 FR-235: the runtime refuses to resume a session with a cap under what it used, so it could never be opened again (real 2026-11-02).
   * It resumes with no runtime limit, and Durbar's own cap stands in with the amount from the refusal: nothing is sent unasked (FR-071).
   */
  private async resumeAtCap(client: CopilotClient, id: string, config: ResumeSessionConfig): Promise<{ session: CopilotSession; usedNano?: number }> {
    try {
      return { session: await client.resumeSession(id, config) };
    } catch (e) {
      const used = usedInRefusal(e);
      if (used === undefined) throw e;
      return { session: await client.resumeSession(id, { ...config, sessionLimits: undefined }), usedNano: used * 1e9 };
    }
  }

  /** Spec 052 FR-230: an ended session's calls that have not landed, by id: a late `session.detach` kills a resumed session of that id (real 2026-11-02). */
  private lateCloses = new Map<string, Promise<unknown>>();

  private keepLateClose(sid: string, live: Live): void {
    if (!live.lateCalls?.size) return;
    const closing: Promise<unknown> = Promise.all([...live.lateCalls]).finally(() => { if (this.lateCloses.get(sid) === closing) this.lateCloses.delete(sid); });
    this.lateCloses.set(sid, closing);
  }

  /** Spec 052 FR-230: called under the session lock, before anything resumes this id. */
  private async waitLateClose(id: string | undefined): Promise<void> {
    const closing = id ? this.lateCloses.get(id) : undefined;
    if (closing && !(await this.capped(closing.then(() => true), this.lateWaitMs))) throw new ShownError(COPILOT_CLOSE_NO_ANSWER);
  }

  /** How long Stop, End session and Interrupt wait for each runtime call (cancel the pending limit, abort, disconnect) before going on (test hook: set it low). */
  private stopStepMs = 5000;
  /** How long a send or a start waits for calls given up on (spec 052 FR-229, FR-230; test hook: set it low). */
  private lateWaitMs = 30_000;
  /** How long a send waits for the stopped turn's end after its calls landed (spec 052 FR-232). */
  private turnEndWaitMs = 2000;

  /** Switch one MCP server on or off in a running session (the runtime does not write this to ~/.copilot). */
  async setMcpEnabled(sessionId: string, name: string, enabled: boolean): Promise<void> {
    const live = this.mustGet(sessionId);
    if (enabled) await live.session.rpc.mcp.enable({ serverName: name });
    else await live.session.rpc.mcp.disable({ serverName: name });
    (live.mcpToggles ??= new Map()).set(name, enabled);
  }

  /**
   * Spec 058 FR-012: restart one MCP server of this session. `rpc.mcp.restartServer` ("stops then starts", session-scoped, read: SDK
   * 1.0.22, @experimental) when the runtime has it; otherwise that one server off, then on (Q3). Never `stopServer` (it acts on the
   * session's host, Q2) and never `reload` (every server). The new state follows as `session.mcp_server_status_changed`.
   */
  async restartMcpServer(sessionId: string, name: string, opts: { auto?: boolean } = {}): Promise<void> {
    const live = this.sessions.get(sessionId);
    if (!live) throw new ShownError('This session is not running. Send a message to start it.');
    const mcp = live.session.rpc.mcp as unknown as { restartServer?: (p: { serverName: string }) => Promise<void>; enable(p: { serverName: string }): Promise<void>; disable(p: { serverName: string }): Promise<void> };
    if (opts.auto === true) return this.autoReconnect(sessionId, live, name);
    if (typeof mcp.restartServer === 'function') {
      try {
        await mcp.restartServer({ serverName: name });
        return;
      } catch (err) {
        // SDK 1.0.22-1.0.26 always has the generated method (`dist/generated/rpc.js`): an older runtime answers that it does not know it
        // (JSON-RPC -32601, as the SDK's own `connect` check reads it). Only then fall back; any other error is the restart's own.
        // real 2026-10-21: a failed restart reads "Request session.mcp.restartServer failed with message: <the server's reason>"
        if (!isMethodNotFound(err)) throw new ShownError(sdkErrorText(err));
      }
    }
    await mcp.disable({ serverName: name });
    await mcp.enable({ serverName: name });
  }

  /** Spec 058 FR-207: how long the automatic reconnect waits before it reads the list again (`real:` T177: `connected` 1.5 s after). */
  private autoReadDelayMs = 1500;

  /**
   * Spec 058 FR-207, FR-214 (review item 2): main's automatic reconnect. `rpc.mcp.restartServer` **only**: a runtime without it (or that
   * answers MethodNotFound) rejects, so an automatic reconnect never switches a server off and on. `real:` T177 (runtime 1.0.103): the call
   * rejects "requires authentication" even when the runtime refreshed the sign-in, so its answer is not the outcome: the list is read once
   * 1.5 s later and that report (the usual `mcp` event) decides. Never `oauth.login` (G6), never a disable/enable.
   */
  private async autoReconnect(sessionId: string, live: { session: { rpc: { mcp: unknown } } }, name: string): Promise<void> {
    const mcp = live.session.rpc.mcp as { restartServer?: (p: { serverName: string }) => Promise<void>; list?: () => Promise<{ servers?: unknown }> };
    if (typeof mcp.restartServer !== 'function') throw new ShownError('This Copilot version cannot reconnect one MCP server by itself.');
    let failure: unknown;
    try {
      await mcp.restartServer({ serverName: name });
    } catch (err) {
      if (isMethodNotFound(err)) throw new ShownError('This Copilot version cannot reconnect one MCP server by itself.');
      failure = err;
    }
    await new Promise<void>((r) => setTimeout(r, this.autoReadDelayMs));
    if (this.sessions.get(sessionId) !== live || typeof mcp.list !== 'function') {
      if (failure !== undefined) throw new ShownError(sdkErrorText(failure));
      return;
    }
    try {
      const r = await mcp.list();
      if (this.sessions.get(sessionId) === live && Array.isArray(r?.servers)) this.mapperFor(sessionId).reread(r.servers);
    } catch {
      /* the earlier report stays; main reads what the session last said */
    }
    if (failure !== undefined) throw new ShownError(sdkErrorText(failure));
  }

  /**
   * Spec 058 FR-064 (T098): the runtime's own OAuth sign-in for one remote MCP server of this session. `rpc.mcp.oauth.login`
   * (`@experimental`, read: SDK 1.0.22-1.0.26 `McpOauthLoginRequest`) with only the server name and two display texts: the runtime keeps its
   * default loopback flow (discovery, PKCE, its own callback listener, token exchange, storage and reconnect), so no token and no
   * callback ever pass through Durbar. Never `handlePendingRequest`, `complete`, `prepareLogin`, `cancelLogin` or `onMcpAuthRequest`,
   * and never `clientId`, `clientSecret`, `redirectUri` or `grantType`. `forceReauth` only for the user's **Sign in again** (FR-164, owner
   * 2026-10-23): the runtime forgets the stored sign-in and writes a new one itself (no keychain access by Durbar). No `authorizationUrl` in the answer = cached
   * tokens were still valid and the server is already connected. The result arrives later as `session.mcp_server_status_changed`.
   * A missing method, or a runtime that does not know it, rejects with a plain message (main then shows the terminal steps).
   */
  async startMcpSignIn(sessionId: string, name: string, opts: { again?: boolean } = {}): Promise<McpSignInResult> {
    const live = this.sessions.get(sessionId);
    if (!live) throw new ShownError('This session is not running. Send a message to start it, then sign in.');
    const oauth = (live.session.rpc.mcp as unknown as { oauth?: { login?: (p: { serverName: string; clientName: string; callbackSuccessMessage: string; forceReauth?: boolean }) => Promise<{ authorizationUrl?: unknown }> } }).oauth;
    if (!oauth || typeof oauth.login !== 'function') throw new ShownError('This Copilot version cannot start a sign-in from Agent Durbar.');
    let r: { authorizationUrl?: unknown } | undefined;
    try {
      r = await oauth.login({ serverName: name, clientName: 'Agent Durbar', callbackSuccessMessage: 'You can close this tab and go back to Agent Durbar.', ...(opts.again === true ? { forceReauth: true } : {}) });
    } catch (err) {
      if (isMethodNotFound(err)) throw new ShownError('This Copilot version cannot start a sign-in from Agent Durbar.');
      throw new ShownError(sdkErrorText(err));
    }
    const url = r?.authorizationUrl;
    if (url === undefined || url === null || url === '') return { kind: 'connected' };
    if (typeof url !== 'string') throw new ShownError('Copilot sent a sign-in page that Agent Durbar cannot read.');
    return { kind: 'browser', url };
  }

  /**
   * Spec 058 FR-064: read the session's server list again (`rpc.mcp.list`, @experimental: "Cache misses may start and wait for MCP
   * servers", read: SDK 1.0.22) and hand it to the mapper's `reread`, which keeps a needs-auth mark that the tool failures set while the list still says `connected` (a re-read is not a new status from the runtime; issue #364), so the usual `mcp` event follows.
   * Real 2026-10-23: after a browser sign-in the runtime sent no status event for a long while. A missing method or a failure changes nothing. `[KNOWN GAP]` (T105) whether `list` can still start other servers on a real runtime.
   */
  async refreshMcpStatus(sessionId: string, name?: string, opts?: { startNothing?: boolean }): Promise<void> {
    const live = this.sessions.get(sessionId);
    if (!live) return;
    const mcp = live.session.rpc.mcp as unknown as { list?: () => Promise<{ servers?: unknown }>; isServerRunning?: (p: { serverName: string }) => Promise<{ running?: unknown }> };
    if (typeof mcp.list !== 'function') return;
    // `isServerRunning` is the one-server check ("has an active client and transport", it starts nothing): `list` ("cache misses may start
    // and wait for MCP servers") is only called once this server has a client, which is the case a finished sign-in leads to
    if (name !== undefined && typeof mcp.isServerRunning === 'function') {
      const q = await mcp.isServerRunning({ serverName: name });
      if (q?.running !== true) return;
    }
    // FR-190 (owner, 2026-10-27; review on #800): the dialog's open-time read must not start a server (`list` "may start" them, and each start can
    // read the macOS keychain, #623): it reads only when `isServerRunning` says yes for every server of the last report that is not off
    // (no report yet, or no such check: nothing is read). Refresh (no `opts`) always reads.
    if (name === undefined && opts?.startNothing === true) {
      const names = this.mappers.get(sessionId)?.mcpNamesOn() ?? [];
      if (!names.length || typeof mcp.isServerRunning !== 'function') return;
      for (const n of names) {
        const q = await mcp.isServerRunning({ serverName: n });
        if (q?.running !== true) return;
      }
    }
    const r = await mcp.list();
    if (this.sessions.get(sessionId) === live && Array.isArray(r?.servers)) this.mapperFor(sessionId).reread(r.servers);
  }

  /** Spec 069 FR-031: a live `tools/list` through the runtime; it throws when the server is not connected. */
  async listMcpTools(sessionId: string, name: string): Promise<McpToolInfo[]> {
    const live = this.sessions.get(sessionId);
    if (!live) throw new ShownError('This session is not running. Send a message to start it.');
    const mcp = live.session.rpc.mcp as unknown as { listTools?: (p: { serverName: string }) => Promise<{ tools?: unknown }> };
    if (typeof mcp.listTools !== 'function') throw new ShownError('This Copilot version cannot list a server\'s tools.');
    // Spec 058 FR-163 (issue #623, real macOS 2026-10-23): a tools/list for a server that is not connected makes the runtime try to
    // connect it again, and each attempt can read its sign-in from the keychain (one more macOS prompt). Only a connected server, or one
    // the runtime has not reported yet, is asked; a failed, needs-sign-in or pending one waits for the user's Restart or Sign in.
    const st = this.mappers.get(sessionId)?.mcpStatusOf(name);
    if (st !== undefined && st !== 'connected') throw new ShownError(st === 'pending' ? MCP_STARTING : MCP_NOT_CONNECTED);
    try {
      const r = await mcp.listTools({ serverName: name });
      return normMcpTools(r?.tools);
    } catch (err) {
      throw new ShownError(sdkErrorText(err));
    }
  }

  /** Spec 100 FR-001: the runtime's own attribution; a missing method, a failure or `null` (not initialised yet) is a report with no figures, never an estimate (decided Q4). */
  async mcpContext(sessionId: string): Promise<McpContextReport> {
    const metadata = this.sessions.get(sessionId)?.session.rpc.metadata as unknown as { getContextAttribution?: () => Promise<unknown> } | undefined;
    if (typeof metadata?.getContextAttribution !== 'function') return { servers: [] };
    try {
      return copilotMcpContext(await metadata.getContextAttribution(), this.mappers.get(sessionId)?.mcpNamesOn() ?? []);
    } catch {
      return { servers: [], failed: true };
    }
  }

  resolvePermission(sessionId: string, requestId: string, approve: boolean, remember = false, broad = false): void {
    this.sessions.get(sessionId)?.broker.resolve(requestId, approve, remember, broad);
  }

  revokeGrant(sessionId: string, key: string): void {
    this.sessions.get(sessionId)?.broker.revoke(key);
  }

  revokeCall(sessionId: string, callId: string): number {
    return this.sessions.get(sessionId)?.broker.revokeCall(callId) ?? -1;
  }

  /** Stop all sessions and the shared runtime. */
  async dispose(): Promise<void> {
    await this.refreshing?.catch(() => undefined);
    for (const id of [...this.sessions.keys()]) await this.stop(id);
    // review on #625: a quit during the first start must still stop the runtime that start brings up (else it outlives the app)
    const pending = this.client ? undefined : this.starting;
    this.starting = undefined;
    const client = this.client ?? (await pending?.catch(() => undefined));
    this.client = undefined;
    try {
      await client?.stop();
    } finally {
      this.releaseRuntimeTmp(client); // spec 087 FR-023: only this runtime's own folder
    }
  }

  onEvent(listener: (event: AgentEvent) => void): Unsubscribe {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private mustGet(sessionId: string): Live {
    const live = this.sessions.get(sessionId);
    if (!live) throw new ShownError(`Unknown or stopped session: ${sessionId}`);
    return live;
  }

  protected emit(sessionId: string, body: EventBody): void {
    const event = { ...markAuthError(body), sessionId, timestamp: Date.now() } as AgentEvent; // FR-157: a sign-in failure is marked
    for (const l of this.listeners) l(event);
  }

  /**
   * Spec 068 FR-002: the premium-request quota is used up but the error said nothing about when it resets: ask `account.getQuota` once
   * (a read that spends nothing, spec 012 FR-156) and send the same break again with the reset date. Best effort: any failure keeps the
   * break without a time ("resets later").
   */
  private async quotaReset(sid: string, body: EventBody & { type: 'usageLimit' }): Promise<void> {
    try {
      const client = await this.getClient();
      const rpc = (client as unknown as { rpc?: { account?: { getQuota?: (p: object) => Promise<unknown> } } }).rpc;
      if (typeof rpc?.account?.getQuota !== 'function') return;
      const r = copilotQuotaReset(await rpc.account.getQuota({}));
      if (r && this.sessions.has(sid)) this.emit(sid, { ...body, resetsAt: r.resetsAt, ...(r.estimated ? { estimated: true } : {}), update: true }); // update: ignored when the break already ended (Retry now, a message)
    } catch (e) {
      this.debug?.(`quota reset not read: ${errorFacts(e)}`);
    }
  }

  /** SDK SessionEvent -> normalized event(s): see map.ts (pure, unit-tested with recorded fixtures). */
  private mapperFor(sid: string): EventMapper {
    let m = this.mappers.get(sid);
    if (!m) {
      m = new EventMapper((body) => {
        this.emit(sid, body);
        if (body.type === 'usageLimit' && body.scope === 'quota' && !body.resetsAt) void this.quotaReset(sid, body);
      });
      this.mappers.set(sid, m);
    }
    return m;
  }

  private map(sid: string, ev: SessionEvent): void {
    this.mapperFor(sid).map(ev as unknown as RawEvent);
  }
}

export const COPILOT_DESCRIPTOR: AdapterDescriptor = {
  id: COPILOT_ID,
  displayName: COPILOT_NAME,
  capabilities: COPILOT_CAPABILITIES,
  create: () => new CopilotAdapter(),
};

/** Spec 058 FR-012: an SDK request error without its "Request <method> failed with message: " prefix (the runtime's own reason). */
export function sdkErrorText(err: unknown): string {
  const m = err instanceof Error ? err.message : String(err);
  return m.replace(/^Request \S+ failed with message: /, '') || m;
}

/** Spec 058 FR-012: the runtime does not know an RPC method (JSON-RPC MethodNotFound, -32601, or its "Unhandled method" text). */
export function isMethodNotFound(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  if (e && e.code === -32601) return true;
  const m = e && typeof e.message === 'string' ? e.message : '';
  return /^Unhandled method\b|\bmethod not found\b/i.test(m);
}
