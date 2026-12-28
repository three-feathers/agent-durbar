/**
 * Adapter interface between Agent Durbar and a coding-agent runtime
 * (Copilot CLI first; Claude / Codex CLIs later).
 * Every adapter translates its native protocol into the normalized events below.
 */

import type { FolderSetupStart } from '../shared/foldersetup';
import type { ElicitAction, ElicitAnswer, ElicitRequest } from '../shared/elicit';
import type { McpServerSpec } from '../shared/mcp';
import type { AutoTier, CompactResult, ContextTier, ModelOption, ModelSwitchRequest, ModelSwitchResult } from '../shared/modelswitch';
import type { AdapterCapabilities, PermissionMode } from './capabilities';
import type { McpContextReport, McpContextServer } from '../shared/mcpcost';
import type { OrgPolicy } from '../shared/orgpolicy';
import type { HandoffResult } from './handoff';
import type { VendorStats } from './vendorstats';
export type { VendorStats };
import type { HistoryLimits, HistoryResult, PreviousSession } from './history';
import type { RemoteState } from '../shared/remote';
import type { EditInfo } from '../shared/edits';
import type { AccountIdentity, AccountInfoOptions } from '../shared/account';
import type { QuotaRead } from '../shared/quota';
import type { SandboxHostView, SandboxState } from '../shared/api';
export type { EditInfo };
export type { McpContextReport, McpContextServer };
export type { ElicitAction, ElicitAnswer, ElicitRequest, McpServerSpec, CompactResult, ContextTier, ModelOption, ModelSwitchRequest, ModelSwitchResult, AdapterCapabilities, PermissionMode };

export type AgentStatus = 'idle' | 'working' | 'needs-permission' | 'error' | 'stopped';

/** Spec 040 FR-015: options of `generateText`. */
export interface GenerateTextOptions {
  disabledMcpServers?: string[];
}

/** Spec 040 FR-015: what `generateText` returns. */
export interface GenerateTextResult {
  text: string;
  costUsd?: number;
  nanoAiu?: number;
}

/** Spec 096 FR-001: options of `generateImage`. */
export interface GenerateImageOptions {
  /** A fixed file name chosen by main (`sheet.png`). */
  outName: string;
  /** Default 300,000. */
  timeoutMs?: number;
  /** Cancel: closes the child and removes the temp folder. */
  signal?: AbortSignal;
}

/** Spec 096 FR-001: the picture's absolute path, directly inside a `durbar-img-*` temp folder; main reads it and removes that folder. On a throw the adapter removes it itself. */
export interface GenerateImageResult {
  file: string;
}

/** Spec 065 FR-001: the paths a file-edit tool is about to write (absolute, or relative to the session's folder). Never rejects. */
export type WriteGuard = (sessionId: string, paths: string[]) => Promise<void>;

export interface StartOptions {
  /**
   * Spec 116 FR-020/FR-021: the office memory folder (real path), READ-ONLY. Empty or absent while the memory is off, refused or not found.
   * Every adapter gives it to its broker as a read path (reason `in-memory`); never an `additionalDirectories` or `--add-dir` (those may grant writes), never a write root.
   */
  readOnlyFolders?: string[];
  /** Folder or .code-workspace file; one session per workspace. */
  workspace: string;
  model?: string;
  /**
   * For model 'auto': the routing preference the user chose and Durbar saved (spec 007 FR-016); it goes on create AND resume.
   * Absent: a new `auto` session gets the adapter's default (Copilot: `efficiency`, or nothing under a managed tier), a resume nothing.
   */
  autoTier?: AutoTier;
  /** Cap for this session in the adapter's `capUnit`: AI credits (treated as AIU, spec 011 FR-015) or dollars (spec 012 FR-150). Soft. */
  maxAiCredits?: number;
  /** Resume an existing session by the vendor's own session id (disk-backed). */
  resumeSessionId?: string;
  /** Use this id: resume it when it exists on disk, otherwise create a new session with exactly this id. */
  sessionId?: string;
  /** Reasoning effort for models that support it (see listModels). */
  /** The model's own effort name (spec 007 FR-008: `none` too; `src/shared/effort.ts`). */
  reasoningEffort?: string;
  /** Context-window tier of the saved choice (spec 030); omitted = the model's default tier. Passed on create and on resume. */
  contextTier?: ContextTier;
  /**
   * Permission policy. Default (both unset): reads are approved, everything that can
   * change state (write, shell, mcp, url, custom tools, ...) is denied.
   * `allow: true` approves everything (explicit opt-in). `ask: true` leaves every
   * non-read request pending (status 'needs-permission') until `resolvePermission` is called.
   * `permissionMode`, when present, wins over both booleans; an unknown value means read-only. The booleans stay for scripts and tests.
   */
  permissionMode?: PermissionMode;
  allow?: boolean;
  ask?: boolean;
  /** Do not emit the "Ready" status when the session is up (used when starting it for a message that is about to be sent). */
  quiet?: boolean;
  /** Spec 061 FR-004: the folder's own hooks and permission rules the person accepted, for this agent app. Never logged. */
  folderSetup?: FolderSetupStart;
  /** MCP servers (global Settings, spec 019) handed to this session, by name. Never logged: env/headers may hold secrets. */
  mcpServers?: Record<string, McpServerSpec>;
  /** Exact MCP server names that must not start in this session (also switches off servers the runtime loads by itself). */
  disabledMcpServers?: string[];
  /**
   * Spec 069 FR-062: single MCP tools the user turned off for this folder, by server name (tool names as the server lists them). Each adapter
   * passes them to its agent app's own filter and refuses them in its permission broker (FR-063).
   */
  disabledMcpTools?: Record<string, string[]>;
  /**
   * Spec 019 T726, for an adapter that asks its app which servers it has, when the app gives no answer: `configured` = the app's own user list as main reads
   * it; `chat` = the servers this chat switched off itself, without Durbar's own folder extras. Set only for an app that needs it.
   */
  mcpFallback?: { configured: string[]; chat: string[] };
  /**
   * Spec 087 FR-019/FR-007d: the organization requires the agent app's OS sandbox in Read-only and Ask first: an unavailable sandbox is
   * refused every time (no *Continue*). Set by main from the policy reader; absent = not required.
   */
  requireOsSandbox?: boolean;
  /** Spec 087 FR-007c: *Always continue on this computer* is stored for this app; it only skips the note (the pre-check and the attempt still run). */
  sandboxAlwaysContinue?: boolean;
}

export interface Attachment {
  path: string;
  kind: 'file' | 'image';
}

export interface AgentMessage {
  text: string;
  attachments?: Attachment[];
  /** Spec 066 FR-001: plan first: the agent proposes a plan in its app's own plan mode and waits for `resolvePlan`. Needs `capabilities.planMode`. */
  plan?: boolean;
}

interface BaseEvent {
  /** Durbar session id (stable per adapter instance). */
  sessionId: string;
  /**
   * Set for events of a sub-agent; undefined means the top-level agent. It is the id of the parent's `task` tool call that
   * spawned the sub-agent (the same id as `SubagentEvent.subagentId`), whichever id the runtime used for the event.
   */
  agentId?: string;
  timestamp: number;
}

export interface StatusEvent extends BaseEvent {
  type: 'status';
  status: AgentStatus;
  /** Short current intent, e.g. "Refactoring auth module". */
  intent?: string;
  /** Set when status is 'needs-permission'. */
  permission?: PermissionInfo;
  /**
   * Spec 012 FR-157: set on an `error` status when the agent app refused the turn because its sign-in is missing, expired or
   * invalid. Main then marks the app `not-signed-in` and the chat offers Sign in. Only this word leaves the adapter, never the account.
   */
  errorKind?: 'auth';
  /**
   * Spec 068 FR-002: set on the `idle` status that closes a turn the agent app ended at a usage limit (right after its `usageLimit`).
   * The window and the MCP read state key the coffee break on this marker, never on the display text of `intent` (2026-10-22).
   */
  reason?: 'usage-limit';
}

export interface PermissionInfo {
  requestId: string;
  /** SDK permission kind: write | shell | read | mcp | url | custom-tool | ... */
  kind: string;
  summary: string;
  /** 'pending' = waiting for resolvePermission; otherwise already decided (by policy, the user or a session grant). */
  state: 'pending' | 'approved' | 'denied';
  /** What "Approve for this session" would remember (ask mode): a stable key and a short chip label. */
  scopeKey?: string;
  scopeLabel?: string;
  /** Shell only: the wider "any arguments of <command>" scope the user may pick instead (never the default). */
  broadScopeKey?: string;
  broadScopeLabel?: string;
  /**
   * Who decided: the user, an earlier "Approve for this session" grant, the session being stopped, or Allow all (`policy`: no card is shown, spec 052 FR-071).
   * `app-review` (spec 003 FR-124): Durbar's broker approved it once because the agent app's own reviewer recommended it in Ask first; no card, one log row.
   */
  via?: 'user' | 'session' | 'stopped' | 'policy' | 'quiet' | 'app-review';
  /**
   * Spec 003 FR-099 (issue #605): why this request ran without asking, only from what Durbar itself decided. Absent when the user
   * answered it. Display only: nothing reads it back to approve anything. `quiet` events carry it for a read and are never shown as
   * a card or logged.
   */
  allowedBy?: AllowedBy;
  /** True when the user approved this one *and* remembered the scope for the session. */
  remembered?: boolean;
  /**
   * Spec 052 FR-063: what an edit would change, as unified-diff text ("--- a/x", "+++ b/x", "@@", "+", "-" lines), at most 20000
   * characters. Optional: only pending requests that carry the edit's text have it (Claude Code Edit, MultiEdit and Write; the
   * simulator). Copilot and Codex leave it out. Display text only: never run or applied.
   */
  diff?: string;
  /**
   * Spec 087 FR-021: what approving may mean for the OS sandbox, a line of its own on the card (never cut, never part of `summary`):
   * Codex's Ask first says an approved command or file change may run outside its sandbox. Display text only.
   */
  sandboxNote?: string;
  /**
   * Spec 003 FR-130: on a pending card in Ask first with the app's reviewer on, why the reviewer did not approve it, as a closed word the
   * window turns into fixed text (`declined`: it did not approve; `never`: the app never auto-approves this kind; `undecided`: it could not
   * decide). Never the reviewer's own text.
   */
  review?: 'declined' | 'never' | 'undecided';
}

/**
 * Spec 003 FR-099: the reason a request ran without a question. `session-grant`: the user's "Approve for this session" rule(s) (`key` is the first,
 * `keys` every rule that allowed it: a write in several folders needs one rule per folder; all can be revoked); `allow-all`: the mode; `in-folder`: a read that Durbar checked to be inside the session's folders; `attachment`: a read of a file the user attached; `in-memory`: a read inside the office memory folder (spec 116 FR-020: read-only, never a write root); `app`: set only by an adapter that really
 * reports the agent app's own decision (`classifier`: Codex auto-review and Copilot assisted approval, FR-109..FR-111; Claude Code reports none, FR-106).
 */
/** Spec 003 FR-102: most rule keys one `allowedBy` lists. The broker, `eventguard` and the window (`whyallowed.js` `KEYS_MAX`, same number, checked by test:permissions) all use it; more rules are counted in `more`, not dropped silently. */
export const ALLOWED_BY_KEYS_MAX = 50;
export type AllowedBy =
  | { kind: 'session-grant'; key: string; label: string; keys?: string[]; more?: number; noUndo?: boolean }
  | { kind: 'allow-all' }
  | { kind: 'in-folder' }
  | { kind: 'attachment' }
  | { kind: 'in-memory' }
  | { kind: 'app'; source: 'config' | 'hook' | 'classifier' };

/**
 * Spec 003 FR-109: the quiet note for a call the agent app's own automatic reviewer approved (Codex auto-review, Copilot assisted approval),
 * built only from an app's report, never from its text. The one place that makes it, so adapters cannot disagree.
 */
export function appApprovedPermission(callId: string): PermissionInfo {
  return { requestId: callId, kind: 'app-review', summary: 'Approved by the agent app', state: 'approved', via: 'quiet', allowedBy: { kind: 'app', source: 'classifier' } };
}

/** A remembered "Approve for this session" permission; can be revoked. */
export interface SessionGrant {
  key: string;
  kind: string;
  label: string;
}

/** A permission request got its final answer (or was auto-approved by a session grant). No status change. */
export interface PermissionEvent extends BaseEvent {
  type: 'permission';
  permission: PermissionInfo;
}

/** The set of active session grants changed (full list). */
export interface GrantsEvent extends BaseEvent {
  type: 'grants';
  grants: SessionGrant[];
}

export interface ThinkingEvent extends BaseEvent {
  type: 'thinking';
  /** Incremental reasoning text (delta). */
  delta: string;
  /** Reasoning block this belongs to; a new id starts a new block. A complete block that never streamed arrives as one delta. */
  reasoningId?: string;
}

export interface OutputEvent extends BaseEvent {
  type: 'output';
  /** Incremental assistant text (delta). */
  delta: string;
  /** True on the closing event of one assistant message; `text` then holds the full message. */
  final?: boolean;
  text?: string;
}

export interface ToolCallEvent extends BaseEvent {
  type: 'toolCall';
  callId: string;
  tool: string;
  phase: 'start' | 'update' | 'complete' | 'failed';
  args?: unknown;
  output?: string;
  /** Set when the tool belongs to an MCP server: the server's configured name and the tool's own name there. */
  mcpServer?: string;
  mcpTool?: string;
  /**
   * Spec 005 FR-018: set on calls of file-changing tools (edit, create, write, patch): the files, their kind and a masked, cut
   * unified diff with line counts. `partial` while the model is still writing the arguments (FR-019). Display only.
   */
  edit?: EditInfo;
  /** Spec 058 FR-063: this failed MCP tool call needs the user to sign in to `mcpServer` (set by the adapter, never carries vendor text). Only on `phase: 'failed'` with `mcpServer`. */
  mcpAuth?: true;
  /** Spec 058 FR-193 (issue #841): set by `maskMcpEvent` (never by an adapter) on a failed MCP call whose masked output reads like an organization access policy refusal. A word only. */
  mcpCall?: 'policy';
  /** Spec 005 FR-411: set by main (never by an adapter) on the window's copy of an event with `args`: whether main changed the argument the chip shows (a held value hidden) or could not offer it. A yes/no only. */
  argsMasked?: boolean;
  /** Spec 005 FR-438: set by main (never by an adapter) on the window's copy of an event with `args` when main sent the argument the chip shows empty because it is longer than `ARGS_STRING_MAX` (`src/main/toolargs.ts`): that argument's length in characters. A number only, never text. */
  argsLong?: number;
}

export interface SubagentEvent extends BaseEvent {
  type: 'subagent';
  subagentId: string;
  name?: string;
  phase: 'started' | 'completed' | 'failed';
  task?: string;
  /** Internal agent type, e.g. "explore". */
  agentName?: string;
  model?: string;
  /** On failure: the error text. */
  error?: string;
  durationMs?: number;
  totalTokens?: number;
  totalToolCalls?: number;
  /**
   * Spec 015 FR-018 (issue #1141): on `started` only, the helper runs in the background: the parent's call returns at once with a
   * launch note while the helper goes on, so only this helper's own `completed` / `failed` (or the session stopping) ends it.
   */
  background?: boolean;
}

/** Per model call usage. Credits are reported by the runtime as nano-AIU when available. */
export interface UsageEvent extends BaseEvent {
  type: 'usage';
  model?: string;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  /** Cost of this call in nano-AI units (1e-9 AIU) as reported by the Copilot API. */
  nanoAiu?: number;
  /** The vendor's own estimate of this call's cost in USD. Never a bill, and never added to AIU or to any credit total. */
  costUsd?: number;
  costBasis?: 'estimate';
  /** Model cost multiplier reported by the runtime (experimental). */
  costMultiplier?: number;
  creditsStatus?: 'complete' | 'partial' | 'unavailable';
}

/** Context window of the main agent, from the runtime's usage info (sent before each model call). Tokens, not characters. */
export interface ContextEvent extends BaseEvent {
  type: 'context';
  /** Tokens in the context window now. */
  tokens: number;
  /** Size of the window (0 = unknown). */
  limit: number;
  system?: number;
  conversation?: number;
  toolDefinitions?: number;
  messages?: number;
  /** Model and tier the window belongs to, when the adapter knows them (spec 030). */
  model?: string;
  tier?: ContextTier;
}

/**
 * The model, effort or context tier of the session changed (spec 030). `cause`: `user` = Agent Durbar asked for it,
 * `runtime` = the runtime changed it on its own, `rate-limit` / `fallback` = the runtime switched because of a rate limit or a
 * refused request, `resume` = restored when a session was resumed. A change the runtime makes is shown, never hidden.
 */
export interface ModelEvent extends BaseEvent {
  type: 'model';
  model: string;
  previousModel?: string;
  effort?: string;
  previousEffort?: string;
  tier?: ContextTier;
  /** Spec 007 FR-016: the Auto routing tier the runtime reports with the change (one of the three names only). */
  autoTier?: AutoTier;
  cause: 'user' | 'runtime' | 'rate-limit' | 'fallback' | 'resume';
}

/**
 * Spec 007 FR-019: the runtime could not switch the Auto routing tier (Copilot `session.auto_tier_switch_failed`: "the previously effective
 * preference remains active"). `effective` = the tier still in use (absent: the provider's default); `requested` absent = a return to the default failed.
 */
export interface AutoTierFailedEvent extends BaseEvent {
  type: 'autoTierFailed';
  requested?: AutoTier;
  effective?: AutoTier;
  reason: 'policy-rejected' | 'request-failed' | 'setup-failed' | 'unsupported' | 'unknown';
}

/**
 * Compaction of the context (spec 030): `auto` = the runtime did it at its threshold, `manual` = the user asked, `model-switch` = before a switch to a smaller window,
 * `overflow` = after the window was exceeded. Spec 015 (issue #601): `truncation` = the older messages were dropped, not summarised; `unknown` = the agent app does
 * not say who started it (Claude's start message, Codex's item).
 */
export interface CompactionEvent extends BaseEvent {
  type: 'compaction';
  phase: 'start' | 'complete' | 'failed';
  trigger: 'auto' | 'manual' | 'model-switch' | 'overflow' | 'truncation' | 'unknown';
  tokensBefore?: number;
  tokensAfter?: number;
  tokensRemoved?: number;
  /** Window the compaction targeted, when known. */
  limit?: number;
  error?: string;
}

/**
 * Result of `startMcpSignIn` (spec 058 FR-064). `ttlMs` (FR-180): how long the agent app's own listener still waits for the browser
 * step, as the adapter knows it; main keeps the address for `min(ttlMs, 10 minutes)`. Missing = 10 minutes.
 */
export type McpSignInResult = { kind: 'browser'; url: string; ttlMs?: number } | { kind: 'connected' };

export interface McpServerStatus {
  name: string;
  /** connected | failed | needs-auth | pending | disabled | stopped | not_configured */
  status: string;
  /** Where the runtime got the server from: user | workspace | plugin | builtin | managed | account. */
  source?: string;
  transport?: string;
  error?: string;
  /** Spec 058 FR-011 / FR-091: normalized kind of failure, set by the adapter only when the vendor says so; missing = not said. */
  errorClass?: 'auth' | 'not-found' | 'timeout' | 'exited' | 'config' | 'refused' | 'disconnected' | 'permission';
  /**
   * Spec 058 FR-180: set only by an adapter about a sign-in it started (`startMcpSignIn`): `next-message` = signed in, applies with the
   * next message; `failed` = the agent app said the browser step failed. Main ends the open sign-in for it as for `connected`.
   */
  signInEnd?: 'next-message' | 'failed';
}

/** Spec 069 FR-031: one tool of an MCP server (main marks hidden characters, hides held values and cuts before the window gets it; no mask, spec 120 T560 slice 4). */
export interface McpToolInfo {
  name: string;
  description?: string;
}

/** The MCP servers of a session and their state (full list; a new event replaces the previous one). */
export interface McpStatusEvent extends BaseEvent {
  type: 'mcp';
  servers: McpServerStatus[];
}

/**
 * Echo of a user message. Emitted by the simulator and by adapters that can replay history;
 * the renderer also adds its own bubble when the user types, so live adapters need not emit it.
 */
export interface UserEvent extends BaseEvent {
  type: 'user';
  text: string;
  attachments?: Attachment[];
  /** Spec 058 FR-218: Agent Durbar's own automatic message (not the person's); shown as such. */
  auto?: true;
}

/**
 * AI-credit cap of the session (spec 011). `exhausted`: the runtime reached the cap and waits for the user's decision
 * (`requestId` answers it); `changed`: the cap now in force (`null` = none); `resolved`: the decision was taken (any client).
 * Never tied to a sub-agent: the cap belongs to the session.
 */
export interface LimitEvent extends BaseEvent {
  type: 'limit';
  phase: 'exhausted' | 'changed' | 'resolved';
  requestId?: string;
  /** Cap in force (AI credits, treated as AIU), or null when there is none. */
  maxAiCredits?: number | null;
  /** Credits used in the current accounting window (exhausted only). */
  usedAiCredits?: number;
  /** The chosen action (resolved only): add | set | unset | cancel. */
  action?: string;
}

/**
 * Spec 068 FR-001: a usage limit of the agent app stopped or blocked the turn (a plan window, a quota or a rate limit), so the
 * agent goes on a coffee break. Never a vendor field: `source` is a short fixed label chosen by the adapter ("5-hour window"),
 * never the provider's message, account or plan name. `resetsAt` (epoch ms) only when the agent app said when it resets;
 * `estimated` when it said the time is a guess; `update` for a later detail of the same break; `paid` when going on after the reset may lead to paid usage (the default asks first).
 * Durbar's own spending limit is the `limit` event, not this one.
 */
export interface UsageLimitEvent extends BaseEvent {
  type: 'usageLimit';
  scope: 'plan' | 'quota' | 'rate';
  resetsAt?: number;
  estimated?: boolean;
  paid?: boolean;
  source: string;
  /** A later detail of the break this turn already reported (a reset time read afterwards); ignored when the agent is no longer on a break. */
  update?: boolean;
}

/** Spec 034 FR-016: why the agent app retries a model call (a fixed label chosen by the adapter, never the provider's text). */
export type RetryReason = 'rate-limit' | 'overloaded' | 'server' | 'network' | 'timeout' | 'auth' | 'other';

/**
 * Spec 034 FR-016 (issue #600): the agent app retries a failed model API call by itself (`retrying`), or ran out of retries and the turn
 * fails (`gave-up`, sent just before the error status). `attempt` is the retry number (1 = the first retry); on `gave-up`, the retries made.
 * `maxAttempts` only when the agent app says how many it makes. No vendor field and no provider message: a fixed reason and numbers.
 */
export interface RetryEvent extends BaseEvent {
  type: 'retry';
  phase: 'retrying' | 'gave-up';
  attempt: number;
  maxAttempts?: number;
  reason: RetryReason;
  /** HTTP status of the failed call, 100-599, when the agent app gave one. */
  httpStatus?: number;
  /** How long the agent app waits before this retry, when it said so. */
  delayMs?: number;
}

/**
 * The session's display title from the runtime (spec 002 delta 2026-10-18, issue #126): a title made from the first prompt,
 * an auto summary or a name given elsewhere. Top-level agent only, already cleaned (one line, ≤ 80 characters). User text:
 * shown, never put in tool-usage labels or usage totals.
 */
export interface TitleEvent extends BaseEvent {
  type: 'title';
  title: string;
}

/** One question the agent asks the user (spec 012 FR-128); text already cleaned and capped. */
export interface AskedQuestion {
  question: string;
  header?: string;
  multiSelect: boolean;
  options: { label: string; description?: string }[];
}

/** Why a question ended unanswered (spec 052 FR-178): a code for the event and the debug log, never text. `user`: the window sent Skip; `unreadable`: an answer that held nothing usable. */
export type QuestionSkipReason = 'user' | 'stop' | 'interrupt' | 'reconnect' | 'exit' | 'unreadable';

/** The agent asks the user to choose (spec 012 FR-128): `asked` with the questions, then `answered` or `cancelled`. */
export interface QuestionEvent extends BaseEvent {
  type: 'question';
  phase: 'asked' | 'answered' | 'cancelled';
  requestId: string;
  questions?: AskedQuestion[];
  /** `answered` only: question text -> chosen label(s), comma-separated. Never set for an elicitation (its values can be secrets). */
  answers?: Record<string, string>;
  /** `asked` only (spec 012 FR-151): an MCP elicitation, a form (`fields`) or a URL flow (`url`); answered with `answerElicitation`. */
  elicitation?: ElicitRequest;
  /** `answered` of an elicitation: what the user did (`accept` = submitted or Done, `decline`); a cancel is `phase: 'cancelled'`. */
  elicitAction?: ElicitAction;
  /** `cancelled` only (spec 052 FR-178): why the question ended unanswered. */
  reason?: QuestionSkipReason;
  /** Spec 099 FR-030, FR-081: the question was answered at once with the fixed Autopilot sentence; only ever `true`. */
  autoAnswered?: true;
}

/** A custom agent the user can select for a session (spec 043 FR-001); generic across adapters. */
export interface AgentProfile {
  id: string;
  name: string;
  description?: string;
  /** `repo`: from the session folder's repository (asks once before use); `user`: the user's own folder. */
  source: 'repo' | 'user' | 'other';
  /** Definition file, when the profile comes from a file. */
  path?: string;
  /** Allowed tools; undefined = all the session's tools. */
  tools?: string[];
  /** The model the profile asks for (the runtime may use another). */
  model?: string;
  /** Names of the MCP servers the profile brings. */
  mcpServers?: string[];
}

/** Spec 043 FR-044: one read of a profile's definition file by main: its path and the bytes read. */
export interface AgentFileRead {
  path: string;
  bytes: Buffer;
}

/**
 * Spec 073 FR-001: one entry of the "/" list in the composer: a skill, command or prompt file of the session's folder or of the user,
 * or a built-in of the agent app. Generic across adapters; `where` is a display path (folder-relative or `~/…`), never absolute.
 */
/**
 * Spec 073 FR-005: what to send for a `/name` line. `where` is the entry's place; `note` is shown in the chat; `asTyped` (review on
 * #615): the expansion would be over the size cap, so `text` is the line as typed and only the note is shown.
 */
export interface SlashExpansion {
  text: string;
  where: string;
  note?: string;
  asTyped?: true;
}

export interface SlashCommand {
  name: string;
  description?: string;
  argumentHint?: string;
  source: 'folder' | 'user' | 'app';
  kind: 'skill' | 'command' | 'prompt' | 'builtin';
  where?: string;
}

/** The selected agent profile of the session changed (spec 043 FR-001); null = the default agent. */
export interface AgentProfileEvent extends BaseEvent {
  type: 'agentProfile';
  profile: AgentProfile | null;
}

/**
 * A prompt scheduled inside the agent app's own session (spec 044 FR-016), e.g. Copilot `/every`, `/after` or its
 * `manage_schedule` tool. Display only: Agent Durbar shows it read-only and never changes it. Text already cleaned and capped.
 */
export interface AgentScheduleEvent extends BaseEvent {
  type: 'agentSchedule';
  phase: 'created' | 'cancelled' | 'rearmed';
  scheduleId: string;
  /** `created`: the prompt (or the app's short label for it), one line, at most 300 characters. */
  prompt?: string;
  /** Relative interval between runs (ms). */
  everyMs?: number;
  /** Five-field cron expression and its IANA time zone. */
  cron?: string;
  tz?: string;
  /** One-off run time (epoch ms). */
  at?: number;
  /** `rearmed`: the next run the agent chose (epoch ms). */
  nextAt?: number;
  recurring?: boolean;
  /** No fixed cadence: the agent arms each next run itself. */
  selfPaced?: boolean;
  /** Who made it: the user (a command) or the agent (its tool). */
  origin?: 'user' | 'model';
}

/**
 * Spec 054 FR-062: remote control changed without the user asking: it ended (a relaunch could not turn it back on), or it is still on
 * with a new link after a relaunch (`on: true` with `url`; main checks the host again before the window sees it).
 */
export interface RemoteEvent extends BaseEvent {
  type: 'remote';
  on: boolean;
  /** One plain line for the window. */
  reason?: string;
  url?: string;
}

/**
 * Spec 003 FR-127: the app's reviewer (assisted approvals) was turned off without the user asking: the organization's policy blocks it, or the
 * runtime fell back to manual approval. The session goes on in plain Ask first. No vendor text: the window and the log say a fixed sentence.
 */
export interface AssistedEvent extends BaseEvent {
  type: 'assisted';
  /** Absent: off. Only `{ on: true }` otherwise (eventguard). */
  assisted?: { on: true };
  reason?: 'policy';
}

/** Spec 066 FR-002: a plan the agent proposes (plan first), and its end. */
export interface PlanEvent extends BaseEvent {
  type: 'plan';
  phase: 'proposed' | 'resolved';
  requestId: string;
  /** The plan as the agent wrote it (Markdown); `proposed` only. */
  text?: string;
  /** `resolved` only. */
  action?: 'approve' | 'reject' | 'revise';
}

/**
 * Spec 087 FR-006..FR-011: the session's OS sandbox changed (`sandbox`: null = nothing to show, Allow all with the app default). With
 * `notice`, the sandbox could not start: nothing was sent, the message stays as not sent, and the chat shows `text` with the actions
 * offered (*Continue without the OS sandbox*, *Always continue on this computer*) beside *Change mode…*; `refused` = policy, no action.
 */
export interface SandboxEvent extends BaseEvent {
  type: 'sandbox';
  sandbox: SandboxState | null;
  notice?: { text: string; actions: Array<'continue' | 'always'>; refused?: boolean };
  /** Spec 087 FR-022c (review on PR #833): the switch to Allow all asked the app to turn its sandbox off and it refused or did not answer in time. */
  notLowered?: boolean;
}

/** Spec 099 FR-040: why an Autopilot run ended; exactly one per run. */
export type AutopilotEnd = 'done' | 'cap' | 'limit' | 'no-progress' | 'blocked' | 'stopped' | 'error';

/** Spec 099 FR-021, FR-022: what a person chose for a run. `limit`: extra turns, 1-1000 (default 5, always on); `hours`: backstop time, 1-168 (default 2); `cap`: optional, in the capability's unit. */
export interface AutopilotSettings {
  limit: number;
  cap?: number;
  hours?: number;
}

/** Spec 099 FR-081: a run started, a continuation began, or the run ended (with exactly one `reason`). `n` counts continuations; never above `limit` as emitted by `AutopilotRun`. */
export interface AutopilotEvent extends BaseEvent {
  type: 'autopilot';
  phase: 'started' | 'continued' | 'ended';
  runId: string;
  n: number;
  limit: number;
  /** `ended` only. */
  reason?: AutopilotEnd;
  spend?: { unit: 'aiu' | 'usd' | 'tokens'; value: number };
}

/** Spec 066 FR-002: the user's answer to a proposed plan. */
export type PlanAnswer = { kind: 'approve' } | { kind: 'reject' } | { kind: 'revise'; feedback: string };

export type AgentEvent =
  | AssistedEvent
  | AutopilotEvent
  | SandboxEvent
  | PlanEvent
  | RemoteEvent
  | AgentScheduleEvent
  | UserEvent
  | QuestionEvent
  | AgentProfileEvent
  | StatusEvent
  | PermissionEvent
  | GrantsEvent
  | ThinkingEvent
  | OutputEvent
  | ToolCallEvent
  | SubagentEvent
  | UsageEvent
  | ContextEvent
  | ModelEvent
  | AutoTierFailedEvent
  | CompactionEvent
  | McpStatusEvent
  | LimitEvent
  | UsageLimitEvent
  | RetryEvent
  | TitleEvent;

/** Spec 012 FR-156: the answer of `verifySignIn`. */
export interface SignInCheck {
  status: 'signed-in' | 'signed-out' | 'unknown';
  detail?: string;
}

export type LimitAction = { kind: 'add'; credits: number } | { kind: 'set'; credits: number } | { kind: 'unset' } | { kind: 'cancel' };

export type Unsubscribe = () => void;

export interface AgentAdapter {
  /** Adapter id, e.g. "copilot". */
  readonly id: string;
  /** Name shown to the user, e.g. "GitHub Copilot". */
  readonly displayName: string;
  /** What this adapter can do; each optional member below is present exactly when its flag says so. */
  readonly capabilities: AdapterCapabilities;
  /** Optional debug sink (DURBAR_LOG); assigned by the main process; the sink redacts env values and key-like strings before writing, but callers should still not pass secrets. */
  debug?: (message: string) => void;
  /** Spec 065 FR-001: called (and awaited, bounded) just before an agent's file-edit tool writes these paths; assigned by the main process. */
  writeGuard?: WriteGuard;
  /** Start (or resume) a session for a workspace. Resolves with the session id. */
  start(options: StartOptions): Promise<string>;
  /** Send a user message (with optional files/images) to a running session. */
  send(sessionId: string, message: AgentMessage): Promise<void>;
  /** Interrupt the running turn; the session stays open and accepts new messages. */
  interrupt?(sessionId: string): Promise<void>;
  /** End a session and free its resources (it can be resumed later by id). */
  stop(sessionId: string): Promise<void>;
  /** Approve/deny a permission request left pending by `ask: true`; `remember` = approve for the rest of the session. Optional. */
  resolvePermission?(sessionId: string, requestId: string, approve: boolean, remember?: boolean, broad?: boolean): void;
  /** Forget one "Approve for this session" grant. Optional. */
  revokeGrant?(sessionId: string, key: string): void;
  /** Spec 003 FR-101: forget every grant that allowed one tool call (its request id). Returns the call's rules still live (0 = all gone) or -1 when the call is unknown. Optional. */
  revokeCall?(sessionId: string, callId: string): number;
  /** Change (or with `null` remove) the credit cap of a running session. Optional: adapters that cannot enforce a cap omit it (spec 011). */
  setCap?(sessionId: string, credits: number | null): Promise<void>;
  /** Answer a "limit reached" request: add credits, set a new cap, remove the cap or cancel the blocked request. Optional. */
  resolveLimit?(sessionId: string, requestId: string, action: LimitAction): Promise<void>;
  /** Spec 066 FR-002: answer a proposed plan (approve, reject, or revise with feedback). Optional (`capabilities.planMode`). */
  resolvePlan?(sessionId: string, requestId: string, answer: PlanAnswer): Promise<void>;
  /** Answer a `question` event (spec 012 FR-128); `null` = the user skipped it. Unknown ids are ignored. */
  answerQuestion?(sessionId: string, requestId: string, answers: Record<string, string> | null): void;
  /** Answer an elicitation `question` event (spec 012 FR-151); main has checked it against the fields. Unknown ids are ignored. */
  answerElicitation?(sessionId: string, requestId: string, answer: ElicitAnswer): void;
  /** Agent profiles the session can use (spec 043 FR-001). */
  listAgentProfiles?(sessionId: string): Promise<AgentProfile[]>;
  /**
   * Spec 043 FR-041: read the session's agent files again, so a profile created, changed or deleted through Durbar is listed (or
   * gone) without a restart. Optional: an adapter that reads the files on every list needs none. Resolves false when it could not.
   */
  reloadAgentProfiles?(sessionId: string): Promise<boolean>;
  /**
   * Spec 043 FR-044: the profile as these exact bytes of its file define it (main read them once; the confirmation shows this profile
   * and its hash). Undefined when the bytes do not define profile `id` of that file. Optional: without it the listed profile is shown.
   */
  agentProfileOfFile?(sessionId: string, id: string, file: AgentFileRead): AgentProfile | undefined;
  /**
   * Select a profile for the next turns, or null for the default agent (spec 043 FR-001). Emits `agentProfile`. `file` (FR-044): the
   * bytes main hashed and the user confirmed; an adapter that passes the agent's text itself uses them, never a later read.
   */
  selectAgentProfile?(sessionId: string, id: string | null, file?: AgentFileRead): Promise<AgentProfile | null>;
  /** Spec 073 FR-001: the "/" entries this session's agent app offers (folder, then user, then app built-ins that run when typed). */
  listSlashCommands?(sessionId: string): Promise<SlashCommand[]>;
  /** Spec 073 FR-005: the text to send for a message that starts with a folder or user entry's `/name`, and where it came from; `note`
   * (a VS Code prompt file) names settings not applied and variables left as written; undefined = send as typed. */
  expandSlashCommand?(sessionId: string, text: string): Promise<SlashExpansion | undefined>;
  /** Switch one MCP server on or off in a running session (spec 019). Optional. */
  setMcpEnabled?(sessionId: string, name: string, enabled: boolean): Promise<void>;
  /** Spec 019 T726: the servers the running session was really started with as off, when that can be fewer than `disabledMcpServers`; undefined = not running. Optional. */
  mcpStartedOff?(sessionId: string): string[] | undefined;
  /**
   * Spec 058 FR-012: restart one MCP server of a running session, only that one, with the configuration it already has. Optional
   * (`capabilities.mcpRestart`). Rejects with a short, user-facing sentence when the session is not running or the server cannot be
   * restarted now; never starts a session and never restarts the others. The new state follows as an `mcp` event.
   * `opts.auto` (spec 058 FR-207, FR-214): main's automatic reconnect before a message: only the app's own reconnect call, never a
   * fallback that switches the server off and on, never a sign-in call; the adapter reads the server list again afterwards when the
   * call's own answer is not the outcome (Copilot). Only adapters with `capabilities.mcpSignInReconnect` are called with it.
   */
  restartMcpServer?(sessionId: string, name: string, opts?: { auto?: boolean }): Promise<void>;
  /**
   * Spec 069 FR-031: the tools one MCP server of a running session offers, as the agent app reports them now. Optional
   * (`capabilities.mcpTools`). Rejects with a short, user-facing sentence when the session or the server is not running.
   */
  listMcpTools?(sessionId: string, name: string): Promise<McpToolInfo[]>;
  /**
   * Spec 100 FR-001: what the tool definitions of this session's MCP servers take in its context window, as the agent app reports them or
   * as estimated (`capabilities.mcpContext`). Optional. Names and numbers only. Never starts a session or a server and makes no model call;
   * what the app cannot say is a report with no figures, not a rejection.
   */
  mcpContext?(sessionId: string): Promise<McpContextReport>;
  /**
   * Spec 058 FR-064: start the agent app's own sign-in for one MCP server of a running session. Optional (`capabilities.mcpSignIn`).
   * `browser`: the user finishes in the browser at `url` (main keeps it, the window only gets the host); `connected`: already signed in.
   * Rejects when the runtime has no such call or refuses it (the UI then shows `capabilities.mcpSignInSteps`).
   */
  startMcpSignIn?(sessionId: string, name: string, opts?: { again?: boolean }): Promise<McpSignInResult>;
  /**
   * Spec 058 FR-064 (real 2026-10-23: the runtime sent no event for a finished sign-in for a long while): read the session's MCP
   * servers from the agent app again and emit the usual `mcp` event. Optional, only with `startMcpSignIn`. Main calls it every 5 s while a
   * sign-in page is open and when the window regains focus; it must be safe to call often and never start a server by itself.
   */
  refreshMcpStatus?(sessionId: string, name?: string, opts?: { startNothing?: boolean }): Promise<void>;
  // `opts.startNothing` (spec 058 FR-190): the dialog's open-time read, which must not be able to start a server; an adapter whose read could
  // (Copilot's whole-list `list`) first checks that every server of its last report is running and otherwise reads nothing.
  /** Spec 058 FR-064: stop a sign-in started by `startMcpSignIn` where the runtime can. Optional, only with `startMcpSignIn`. */
  cancelMcpSignIn?(sessionId: string, name: string): Promise<void>;
  /** Change the model, effort or context tier of a live session; applies from the next message (spec 030). Optional: adapters that cannot omit it and the UI offers a new session instead. */
  setModel?(sessionId: string, request: ModelSwitchRequest): Promise<ModelSwitchResult>;
  /** Remove a switch the runtime queued while a turn was running (`queueId` from a `queued` result). Optional. */
  cancelQueuedModel?(sessionId: string, queueId: string): Promise<void>;
  /** Compact the context now (spends a model call); `focus` steers the summary. Optional. */
  compact?(sessionId: string, focus?: string): Promise<CompactResult>;
  /** Spec 085 FR-010: what the agent app itself reports about the session so far, as counts only (never names or text); undefined = nothing reported. Optional (`capabilities.sessionStats`). */
  sessionStats?(sessionId: string): Promise<VendorStats | undefined>;
  /** A markdown hand-off summary of the conversation, made without changing it (spec 030 FR-034). Optional (`capabilities.handoff`). */
  handoffSummary?(sessionId: string): Promise<HandoffResult>;
  /**
   * One prompt answered with no tools, no MCP and no session kept, in an empty temp folder (spec 040 FR-015). Optional (`capabilities.oneShot`).
   * `opts.disabledMcpServers`: names of servers the harness would load on its own, to keep switched off (Copilot); others ignore it.
   * The reply carries the spend the harness reports: a dollar estimate (`costUsd`) or AI credits (`nanoAiu`, 1e9 = 1 credit).
   */
  generateText?(prompt: string, opts?: GenerateTextOptions): Promise<GenerateTextResult>;
  /** Spec 096 FR-001: one prompt makes one picture, no MCP servers, no session kept, writes only to an empty temp folder. Optional (`capabilities.imageGen`). Throws a short user-facing sentence. */
  generateImage?(prompt: string, opts: GenerateImageOptions): Promise<GenerateImageResult>;
  /** Spec 054 FR-001: turn remote control (follow and steer from the vendor's web or mobile app) on or off for a live session. Optional (`capabilities.remote`). Never on by default. */
  setRemote?(sessionId: string, on: boolean): Promise<RemoteState>;
  /**
   * Spec 099 FR-002, FR-050: turn Autopilot on (settings) or off (`null`; a run in progress is stopped, FR-050) for the session's **next** messages;
   * `reason` is why it ends (default `stopped`). Optional (`capabilities.autopilot`). Never saved, never a default; only main's confirmed path calls it.
   */
  setAutopilot?(sessionId: string, settings: AutopilotSettings | null, reason?: AutopilotEnd): Promise<void>;
  /**
   * Spec 003 FR-121, FR-123: the agent app's reviewer on or off for a live session in Ask first; resolves with what the app really applied
   * (`on` only when the app said so). `reason`: `policy` (the organization blocks it), `unsupported` (the app has no such call, failed or
   * did not answer), `not-ask` (the session is not in Ask first, or not live). Optional (`capabilities.assistedApproval`). Never saved.
   */
  setAssisted?(sessionId: string, on: boolean): Promise<{ on: boolean; reason?: 'policy' | 'unsupported' | 'not-ask' }>;
  /**
   * Spec 059 FR-007: store the user's name for a session in the agent app. Optional (`capabilities.renameSession`). `sessionId` is the
   * vendor's own id (also of a stored session that is not live). `name` already passed Durbar's name rule. Throws when the app refuses
   * (the caller keeps a Durbar-only name). `'next-turn'` adapters only remember the name here and report it as a `title` event once applied.
   */
  renameSession?(sessionId: string, name: string): Promise<void>;
  /** Spec 051 FR-007: whether this harness is signed in, checked without a prompt (no credits). Only the yes/no leaves the adapter. */
  authStatus?(): Promise<{ signedIn: boolean }>;
  /**
   * Spec 076 FR-198 (issue #602): this agent app's OWN organization policy on this machine (its documented machine files), read-only,
   * normalized the way the app reads it; an empty policy when there is none. Copilot asks its runtime first (FR-198).
   */
  readOrgPolicy?(): OrgPolicy | Promise<OrgPolicy>;
  /**
   * Spec 012 FR-156: whether the sign-in really works, asked of the service where the app offers a free call (no prompt, no
   * credits); `unknown` when it cannot tell. `detail` is a short, safe sentence: never a token, email or account name.
   */
  verifySignIn?(): Promise<SignInCheck>;
  /**
   * Spec 051 FR-011: the account the app reports as signed in (a login or email, the plan), asked without a prompt (no credits).
   * Personal data: the adapter never passes it to `debug`, and main sends it only to the window (FR-015). Never a token.
   */
  accountInfo?(opts?: AccountInfoOptions): Promise<AccountIdentity>;
  /**
   * Spec 011 FR-081 (issue #690): what the provider reports about the account's limits, through a read-only call that spends nothing and
   * has no prompt, session or turn. Optional (`capabilities.accountQuota`). A call that could spend does not belong here. Never a token.
   */
  accountQuota?(): Promise<QuotaRead>;
  /**
   * Spec 012 FR-158: pick up a new sign-in made outside the adapter (Settings or the chat's sign-in card) in anything the adapter
   * keeps across sessions (Copilot's shared runtime client). Live sessions survive it. Optional: an adapter that starts a
   * process per session needs nothing. Never takes or returns a token.
   */
  refreshAuth?(): Promise<void>;
  /** True while the session is open in this adapter. */
  isLive(sessionId: string): boolean;
  /** Stop every session and free the runtime. */
  dispose(): Promise<void>;
  /** The models the account offers, in the UI's shape (no inference, no credits). Optional (`capabilities.models`). `fresh` (spec 030 FR-071): ask the app again, past a cache of its own. */
  listModelOptions?(opts?: { fresh?: boolean }): Promise<ModelOption[]>;
  /** Earlier sessions of a folder, newest first; `excludeIds` are left out. Optional (`capabilities.history`). */
  listPreviousSessions?(cwd: string, excludeIds?: ReadonlySet<string>): Promise<PreviousSession[]>;
  /**
   * Persisted messages and tool calls of a live session, for replay. Optional (`capabilities.history`). `limits` (spec 095 FR-024, the
   * conversation search only): text items only and no 300-item cap; the replay never passes it.
   */
  history?(sessionId: string, limits?: Partial<HistoryLimits>): Promise<HistoryResult>;
  /** Change the permission mode of a live session; returns how many requests stay pending. Optional (`capabilities.permModeSwitch` is not `none`). */
  setPermMode?(sessionId: string, mode: PermissionMode, opts?: { clearGrants?: boolean; approvePending?: boolean }): { pending: number };
  /**
   * Spec 006 FR-028: permanently remove one earlier session through the vendor's own API (never by touching files). Refuses a session
   * that is live in this adapter. Optional (`capabilities.deleteSession`).
   */
  deleteSession?(sessionId: string): Promise<void>;
  /** The vendor's own id to resume this session later, when it differs from Durbar's session id (spec 006 FR-020; Codex's thread id). */
  resumeIdOf?(sessionId: string): string | undefined;
  /**
   * Spec 012 FR-524: resume ids this session was filed under and that were replaced because the app had saved nothing for them, each
   * returned once. Main moves its records to `resumeIdOf`'s id.
   */
  takeReplacedResumeIds?(sessionId: string): string[];
  /**
   * Spec 087 FR-007a: the person chose *Continue without the OS sandbox* for this session (`always`: also *Always continue on this
   * computer*, FR-007c). Durbar's own checks stay; nothing is sent. Rejects with a plain sentence when the policy requires the sandbox
   * (FR-007d) or `always` is not offered here. Optional (`capabilities.osSandbox`).
   */
  continueWithoutSandbox?(sessionId: string, opts?: { always?: boolean }): Promise<void>;
  /** Spec 087 FR-012: whether this app's OS sandbox can run on this computer, for Settings > Agent apps. Optional (`capabilities.osSandbox`). */
  sandboxHost?(): Promise<SandboxHostView>;
  /** Subscribe to normalized events from all sessions of this adapter. */
  onEvent(listener: (event: AgentEvent) => void): Unsubscribe;
}
