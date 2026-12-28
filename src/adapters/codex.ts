/**
 * Codex adapter on `codex app-server` (spec 012 FR-089..FR-097, T043a). One app-server child per session (D2), spoken to
 * through `codexRpc.ts`, mapped by `codexMap.ts`, decided by `PermissionBroker`. Everything here is written from the docs and
 * exercised only against a scripted fake (`scripts/fakes/codex-app-server.ts`): nothing was ever run against a real Codex.
 * No Codex type leaves this folder. Not registered anywhere the app loads (FR-100 is T043c).
 *
 * Not in this file yet (T043b): resume of a known thread (FR-093) and its folder and profile checks.
 */
import { readCodexOrgPolicy } from './codexOrgPolicy';
import type { OrgPolicy } from '../shared/orgpolicy';
import { randomUUID } from 'crypto';
import { isAuthError, markAuthError, signInFromError } from './autherrors';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { AdapterCapabilities, AgentAdapter, AgentEvent, AgentMessage, AutopilotEnd, AutopilotSettings, PermissionMode, PlanAnswer, SignInCheck, SlashCommand, SlashExpansion, StartOptions, Unsubscribe, WriteGuard } from './types';
import type { McpContextReport, McpToolInfo } from './types';
import { normMcpTools } from './mcptools';
import { codexMcpContext, MCP_CONTEXT_TIMEOUT_MS } from './mcpcontext';
import { codexSlashPlaces, SlashCache, vscodeUserPromptDirs } from './slashcommands';
import type { SlashPlace } from './slashcommands';
import { cleanPlanText, reviseText } from './plan';
import type { AdapterDescriptor } from './capabilities';
import type { QuotaRead } from '../shared/quota';
import { codexQuota, quotaFailureOf } from './quotamap';
import type { EventBody } from './map';
import { CodexMapper } from './codexMap';
import { CodexRpcError, createCodexRpc, realSpawn } from './codexRpc';
import type { CodexRpc, RequestOutcome, SpawnFn } from './codexRpc';
import { codexHistory, codexModelOptions, codexPreviousSessions } from './codexHistory';
import { cleanAnswers, parseQuestionsWithOriginals, SkipNotes } from './questions';
import { answerElicitation, cancelElicitations, declineElicitation, runElicitation, type ElicitWaiter } from './elicitation';
import { AUTOPILOT_ANSWER, codexGoalEnd, goalText } from './autopilot';
import { AUTOPILOT_NOT_ALLOW, AUTOPILOT_NO_PLAN, AUTOPILOT_ONE_RUN, AUTOPILOT_TEXT_ONLY, AUTOPILOT_WAIT_TURN, AUTOPILOT_WIRED, AutopilotState, CLEAR_WAIT_MS, LINE_CLOSED, LINE_SELF_STARTED, LINE_UNCONFIRMED, emitAutoAnswered, goalRefusal, lineNotCleared, within } from './autopilotHost';
import type { AutopilotTuning } from './autopilotHost';
import type { ElicitAnswer } from '../shared/elicit';
import { codexConfigServers, codexMcpConfig, codexMcpServers, codexMcpState } from './codexMcp';
import type { McpServerStatus } from './types';
import { cleanSessionTitle } from './history';
import type { HistoryLimits, HistoryResult, PreviousSession } from './history';
import type { ModelOption, ModelSwitchRequest, ModelSwitchResult } from '../shared/modelswitch';
import type { SandboxHostView } from '../shared/api';
import { CODEX_INITIALIZE_CAPABILITIES, codexSandboxHost, codexSandboxState, codexFileChanges, codexInstallRoot, codexModeSettings, codexPermission, codexProfileArgs, codexReadEnforceable, codexReply, codexSpawnPath, codexWorkspaceRoots } from './codexModes';
import type { CodexFileChange, DurbarAnswer } from './codexModes';
import { CODEX_BINARY, detectBinary, nodeExec } from './detect';
import type { DetectEnv } from './detect';
import { PermissionBroker, mcpToolBlockList, startModeOf } from './permissions';
import type { BrokerEvent } from './permissions';
import { resolveWorkspaceCwd } from './workspace';
import { redact } from '../shared/redact';
import { sessionIdOk } from '../shared/sessionid';
import { HANDOFF_PROMPT, cleanSummary } from './handoff';
import type { HandoffResult } from './handoff';
import { hasOwn, isObj } from '../shared/guards';
import { codexAccount } from './accounts';
import type { AccountIdentity } from '../shared/account';
import { ShownError } from '../shared/shownerror';

const CODEX_ID = 'codex';
const CODEX_NAME = 'OpenAI Codex';

/** From the plan and the modules (spec 012 FR-089); none of it verified on a real account. Deeply frozen. */
export const CODEX_CAPABILITIES: AdapterCapabilities = Object.freeze({
  interrupt: true,
  resume: true, // FR-093 (T043b): thread/read, then thread/resume on a fresh child
  images: true,
  models: true, // FR-142: model/list, model and effort per turn
  planMode: true, // spec 066 FR-005: turn/start collaborationMode plan (experimental) and the `plan` item
  modelSwitch: Object.freeze({ verified: true, contextTier: false }), // spec 030 FR-038/FR-039 (real 2026-10-20): from the next message; no separate tier
  effort: true,
  permissionModes: Object.freeze(['read-only', 'ask', 'allow'] as const),
  permModeSwitch: 'next-message', // FR-144: Durbar's approvals at once, Codex's sandbox from the next message (fresh child, resume)
  usage: Object.freeze({ tokens: true, costUsd: false, nanoAiu: false }),
  context: true,
  caps: false,
  helpers: true, // FR-149: subAgentActivity by agent thread (real, Codex 0.163)
  history: true, // FR-141: thread/list and thread/read
  // no `listAtStart` (spec 059 FR-180): each thread/list starts a short-lived app-server, so restored Codex desks are not titled at startup
  mcpStatus: true, // FR-147: mcpServerStatus/list and startup notifications
  mcpToggle: true, // FR-147: from the next message (fresh child, same thread)
  mcpStart: 'session', // spec 058 FR-010
  mcpToggleApplies: 'next-message', // FR-147
  mcpToolFilter: true, // spec 069 FR-062: config.mcp_servers.<name>.disabled_tools (real: codex-cli 0.163.0 hides the tool, T060)
  mcpTools: true, // spec 069 FR-031: mcpServerStatus/list with serverName, the tools map (read: generated app-server schema, codex-cli 0.163.0; not run on a real account)
  mcpContext: 'estimated', // spec 100 FR-001: Codex reports no figures; estimated from the same list's schemas (real: codex-cli 0.163.0, T031 2026-11-02: Codex loads definitions on demand, so the figure is an upper bound, shown "at most" and never a warning; not seen: Windows, macOS)
  mcpRestart: false, // spec 058 FR-012 (Q8): no per-server restart; Restart session with these servers instead
  handoff: true, // spec 030 FR-034: an ephemeral fork, the thread is not changed
  renameSession: 'any', // spec 059 FR-007: thread/name/set on the live child or a short-lived app-server (real 2026-10-20: codex resume lists the name once the thread has had a turn)
  accountQuota: true, // spec 011 FR-081: account/rateLimits/read (read: no thread, no turn, no spend; spec 012 FR-156)
  deleteSession: true, // spec 006 FR-028: thread/delete (hard delete; read: upstream app-server protocol, Codex 0.163; never run on a real thread)
  oneShot: true, // spec 040 FR-015: an ephemeral read-only thread in an empty temp folder
  osSandbox: true, // spec 087 FR-005: durbar_ro already is the floor; the state is reported, never continued without (fail closed)
  autopilot: Object.freeze({ capUnit: 'tokens', attachments: false, planApproval: false, verified: false }), // spec 099 FR-001: fakes only until T092; nothing in main or the window reads it before T030, T033
});

/** Where the `codex` binary is and which version it reports. */
export interface CodexLocation {
  path: string;
  version?: string;
}

export interface CodexAdapterOptions {
  /** Spec 100: the limit over all pages of one `mcpContext` read (tests). */
  mcpContextTimeoutMs?: number;
  spawn?: SpawnFn;
  locate?: () => Promise<CodexLocation | undefined>;
  platform?: string;
  /** Environment of the child. Default: `codexChildEnv(process.env)` (D5). Never logged. */
  env?: NodeJS.ProcessEnv;
  /** Shown to Codex in `clientInfo`. */
  appVersion?: string;
  /** Resolves symlinks in session folders before they become Codex roots. Default `fs.realpathSync.native`; tests inject a fake. */
  realpath?: (p: string) => string;
  closeGraceMs?: number;
  killGraceMs?: number;
  /** Spec 099: test seams (no timers, no real clock). */
  autopilot?: AutopilotTuning;
}

/** The real `locate`: the same PATH search and `--version` probe `adapters:list` uses. */
async function detectLocate(): Promise<CodexLocation | undefined> {
  const env: DetectEnv = {
    platform: process.platform,
    env: process.env,
    homedir: os.homedir(),
    isFile: (p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    },
  };
  const r = await detectBinary(CODEX_BINARY, env, nodeExec);
  return r.path ? { path: r.path, version: r.version } : undefined;
}

/**
 * The environment a Codex child gets (spec 012 D5): the process environment without other tools' credentials. Dropped: names starting
 * `GH_`, `GITHUB_`, `COPILOT_`, `ANTHROPIC_`, `CLAUDE_`, `DURBAR_`, and any name that looks like a secret (the pattern `redact()` uses).
 * Kept on purpose: `OPENAI_API_KEY` and `CODEX_*` (Codex's own sign-in), proxy and CA variables, and everything that does not look like a secret
 * (`PATH`, `HOME`, `USERPROFILE`, `APPDATA`, `TMP*`). Pure. Values are never logged.
 */
const DENIED_PREFIX = /^(GH_|GITHUB_|COPILOT_|ANTHROPIC_|CLAUDE_|DURBAR_)/i;
const SECRET_LOOKING = /(TOKEN|KEY|SECRET|PASSWORD|PASS|AUTH|CREDENTIAL)/i;
const KEPT = /^(OPENAI_API_KEY|CODEX_.*|(HTTPS?|ALL|NO|FTP)_PROXY|SSL_CERT_FILE|SSL_CERT_DIR|NODE_EXTRA_CA_CERTS|REQUESTS_CA_BUNDLE|CURL_CA_BUNDLE)$/i;
export function codexChildEnv(env: Readonly<Record<string, string | undefined>>): NodeJS.ProcessEnv {
  const out: NodeJS.ProcessEnv = {};
  for (const [name, value] of Object.entries(env)) {
    if (value === undefined) continue;
    if (!KEPT.test(name) && (DENIED_PREFIX.test(name) || SECRET_LOOKING.test(name))) continue;
    out[name] = value;
  }
  return out;
}

/** `child` is `parent` or below it (paths already normalised and resolved; Windows-form paths compare case-insensitively). */
function isInside(parent: string, child: string): boolean {
  const win = /^[A-Za-z]:[\\/]|^\\\\/.test(parent);
  const api = win ? path.win32 : path.posix;
  const rel = api.relative(win ? parent.toLowerCase() : parent, win ? child.toLowerCase() : child);
  return rel === '' || (rel !== '..' && !rel.startsWith('..' + api.sep) && !api.isAbsolute(rel));
}

/**
 * FR-093: a resumed thread must belong to the session folder (spec 003: resumed sessions belong to the agent's folder), and in
 * Read-only and Ask first Codex must not report a wider sandbox than the read-limited profile. Throws to refuse; the caller
 * closes the child. A field Codex does not send is not taken as permission: the fresh child with `default_permissions`
 * (FR-138) is what holds then.
 */
export function codexResumeCheck(res: unknown, o: { cwd: string; limited: boolean; realpath: (p: string) => string; required?: boolean }): void {
  const r = isObj(res) ? res : {};
  const norm = (p: string): string => {
    let x = p;
    try {
      x = o.realpath(p);
    } catch {
      /* compare as given */
    }
    const win = /^[A-Za-z]:[\\/]/.test(x);
    const n = (win ? path.win32 : path.posix).normalize(x).replace(/[\\/]+$/, '');
    return win ? n.toLowerCase() : n;
  };
  const cwd = typeof r.cwd === 'string' ? r.cwd : isObj(r.thread) && typeof r.thread.cwd === 'string' ? r.thread.cwd : undefined;
  if (cwd === undefined && o.required) throw new ShownError('Codex did not say which folder that session belongs to, so it is not resumed.');
  if (cwd !== undefined && norm(cwd) !== norm(o.cwd)) throw new ShownError('That Codex session belongs to another folder, so it is not resumed here.');
  if (!o.limited) return;
  const sb = r.sandbox;
  const kind = typeof sb === 'string' ? sb : isObj(sb) && typeof sb.type === 'string' ? sb.type : undefined;
  if (kind !== undefined && /danger|full|workspace.?write/i.test(kind)) throw new ShownError(`Codex resumed the session with a wider sandbox (${kind.slice(0, 40)}) than this mode allows, so it is not resumed.`);
}

/** FR-148/FR-151: does an MCP elicitation ask for form fields or a URL flow (the question card), as opposed to a plain yes/no (the approval)? */
export function codexElicitationHasFields(params: unknown): boolean {
  const schema = isObj(params) && isObj(params.requestedSchema) ? params.requestedSchema : undefined;
  if (!schema) return isObj(params) && params.mode === 'url'; // a URL flow cannot be answered here
  const props = isObj(schema.properties) ? schema.properties : {};
  return Object.keys(props).length > 0;
}

/**
 * FR-140 (real, Ubuntu 24.04+): Codex's Linux sandbox (bubblewrap) cannot start where unprivileged user namespaces are blocked
 * (`kernel.apparmor_restrict_unprivileged_userns=1`). Read-only and Ask first then fail at start (closed, as they must); say why.
 * FR-087 (owner 2026-10-20, option c): the text never suggests Allow all; the window adds a "Change mode…" button instead.
 */
export function linuxSandboxHint(reason: string): string {
  return /bwrap|bubblewrap|user namespace|RTM_NEWADDR/i.test(reason)
    ? ' Codex could not start its Linux sandbox: this system blocks unprivileged user namespaces (Ubuntu AppArmor). Read-only and Ask first need that sandbox, so nothing ran. To allow it for bubblewrap, see the README (Codex).'
    : '';
}

/**
 * FR-140 delta (real, GitHub's macOS runners 2026-10-20; owner report 2026-10-23): Codex's macOS sandbox (`sandbox-exec`) failed,
 * so Read-only and Ask first fail at start (closed, as they must). Two causes are told apart (FR-162):
 * - `execvp() of … failed: Operation not permitted`: Codex could not run its own binary again inside the sandbox, because it was
 *   started through a link that the sandbox cannot read (openai/codex#41493). Durbar now spawns the resolved path, so this should
 *   not happen any more; if it does, it is worth a report.
 * - `sandbox_apply: Operation not permitted`: a sandbox inside a sandbox, so Durbar itself runs restricted.
 */
export function macSandboxHint(reason: string): string {
  const lead = ' Codex could not start its macOS sandbox. Read-only and Ask first need that sandbox, so nothing ran.';
  if (/execvp\(\)[^\n]*Operation not permitted/i.test(reason)) {
    return `${lead} Codex could not run its own program again inside the sandbox; this happens when Codex is reached through a link (for example Homebrew's), and Durbar now starts the real file instead. If you still see this, please report it with your Codex version and how you installed Codex.`;
  }
  if (/sandbox_apply[^\n]*Operation not permitted/i.test(reason)) {
    return `${lead} macOS refused a sandbox inside another one: Agent Durbar itself runs restricted (a managed Mac or a CI machine). Start Durbar normally and try again.`;
  }
  return /sandbox-exec/i.test(reason) ? `${lead} macOS refused sandbox-exec.` : '';
}

/** FR-142: only a Codex model id is sent; `auto`/`default` and Copilot or Claude ids saved for the folder are left to Codex. */
export function codexModelFlag(model: string | undefined): boolean {
  return !!model && /^(gpt|o\d|codex)[A-Za-z0-9._:/-]{0,76}$/i.test(model);
}

const isShim = (file: string): boolean => /\.(cmd|bat)$/i.test(file);
/** A short, single-line reason: control characters stripped, 300 characters at most (server text is never trusted to be small or clean). */
const reasonOf = (e: unknown): string => (e instanceof Error ? e.message : String(e)).replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ').slice(0, 300);

interface Live {
  sid: string;
  /** Spec 066: a plan-first turn is running (its `plan` item text so far); plans waiting for the user; the last turn's collaboration mode. */
  planTurn?: { text: string };
  plans?: Map<string, (answer: PlanAnswer) => void>;
  lastCollab?: 'plan' | 'default';
  /** Spec 030 FR-034: forked threads making a hand-off summary; their events never reach the chat. */
  forks?: Map<string, { text: string; done: (text: string) => void }>;
  /** The start options, for a relaunch with a new mode (FR-144). */
  options: StartOptions;
  /** A mode chosen while the session runs; it applies with the next message, on a fresh child (FR-144). */
  wantMode?: PermissionMode;
  threadId: string;
  /** FR-142: model and reasoning effort sent with each turn (a Codex model id only; others are left to Codex's default). */
  model?: string;
  effort?: string;
  cwd: string;
  mode: PermissionMode;
  roots: string[];
  rpc: CodexRpc;
  mapper: CodexMapper;
  broker: PermissionBroker;
  /** Resolves when the child has exited. */
  exited: Promise<void>;
  /** FR-147: the session's MCP servers and their state, by name; `relaunch` = a server was switched, applied with the next message. */
  mcp: Map<string, McpServerStatus>;
  relaunch?: boolean;
  /** The MCP list was read for this child (FR-147). */
  mcpRead?: boolean;
  /** FR-164: the user's server names from `config/read` (read once per child), and the names the last status read asked about. */
  cfgNames?: string[];
  /** Spec 019 T726: the names this child's thread config had an entry for, and the servers it was told are off (plus the switches since): only those read `disabled`. */
  mcpSent: string[];
  mcpOff: Set<string>;
  /** The ones it was started with as off, and the folder the thread was started in (`config/read` asks for the same one). */
  mcpStartedOff: string[];
  threadCwd: string;
  mcpReadNames?: Set<string>;
  /** FR-060: a list re-read is in flight (one at a time). */
  mcpRefreshing?: boolean;
  /** FR-060: servers whose tool call met an OAuth challenge; kept as needs-auth until the runtime's next status for them. */
  mcpAuthSeen?: Set<string>;
  /** FR-146: questions waiting for the user, by request id. */
  questions: Map<string, (answers: Record<string, string> | null) => void>;
  /** FR-151: MCP elicitations (forms, URL flows) waiting for the user, by request id. */
  elicitations: Map<string, ElicitWaiter>;
  /** Shell tool calls started and not yet ended (FR-139). */
  runningCommands: Set<string>;
  /** Drops mapper events (while starting with `quiet`, and once the session is stopping or dead). */
  muted: boolean;
  turnId?: string;
  /** Ids of turns already completed (bounded): a late `turn/start` response must not make one current again. */
  doneTurns: string[];
  /** A `turn/start` is on its way and its id is not known yet. */
  turnStarting: boolean;
  /** `interrupt` was asked before the turn id was known: send it as soon as it is. */
  pendingInterrupt: boolean;
  stopping: boolean;
  interrupting: boolean;
  /** The next mapper `Aborted` is the one `interrupt` already reported itself. */
  expectAborted: boolean;
  anon: number;
  /** Spec 052 FR-172: the changes of `fileChange` items not yet completed, by item id (bounded): an approval names only the id. */
  fileChanges?: Map<string, CodexFileChange[]>;
  /** Spec 099: the Autopilot state of this session; a helper's thread never has one (FR-008). */
  auto?: AutopilotState;
  /** Spec 099 FR-020: this run's first turn has started (it is no continuation). */
  goalTurnSeen?: boolean;
  /** Spec 099 FR-058: ids of turns Durbar started itself since the run began (a typed message): counted toward neither bound. */
  ownTurns?: Set<string>;
  /** Spec 099 FR-058: how many `turn/start` replies are outstanding, and the turns that started or ended meanwhile: their count waits for the reply. */
  ownStarting?: number;
  heldStarted?: string[];
  heldCompleted?: string[];
  /** Spec 099 FR-022: tokens the goal reported, for the end's spend. */
  goalTokens?: number;
  /** Spec 099: an MCP server switched during a run: a run does not relaunch, so it applies when the run ended. */
  relaunchAfterRun?: boolean;
  /** Spec 099: Durbar sent `thread/goal/clear` and has no answer yet. */
  goalClearing?: boolean;
}

/** How many times one message may reopen a session while the wanted mode moves. */
const MAX_REOPENS = 8;

interface Child {
  rpc: CodexRpc;
  exited: Promise<void>;
}

export class CodexAdapter implements AgentAdapter {
  readonly id = CODEX_ID;
  readonly displayName = CODEX_NAME;
  readonly capabilities: AdapterCapabilities = CODEX_CAPABILITIES;
  /** Optional debug sink (DURBAR_LOG). Receives short lines: rpc diagnostics and, on an unexpected exit, the code, signal and stderr line count (FR-097; spec 120 FR-445: never the stderr text). Never env values or prompts. */
  debug?: (message: string) => void;
  /** Spec 065 FR-001: assigned by the main process (router.setWriteGuard). */
  writeGuard?: WriteGuard;
  private listeners = new Set<(event: AgentEvent) => void>();
  private sessions = new Map<string, Live>();
  /** Spec 100: the read under way per session, and its limit. */
  private readonly mcpContextReads = new Map<string, Promise<McpContextReport>>();
  private mcpContextLimitMs = MCP_CONTEXT_TIMEOUT_MS;
  /** Ids this run has used, live or not: a stopped one cannot be silently restarted as a new thread (resume is T043b). */
  private known = new Set<string>();
  /** FR-523: threads known to be empty (started here, nothing said). Codex writes a thread at its first turn, so a fresh child cannot resume these. */
  private readonly unsaved = new Set<string>();
  /** FR-524: Durbar session id -> the empty threads replaced since main last asked. */
  private readonly replaced = new Map<string, string[]>();
  /** FR-143: Durbar session id -> Codex thread id, so a known session restarts by resuming its thread. */
  private threadOf = new Map<string, string>();
  /** Bumped by `dispose`: a start that began earlier closes its child and rejects. */
  private generation = 0;
  private inflight = new Set<Promise<unknown>>();
  /** Named sessions being started: reserved before the first await, so a second start or a stop sees them. */
  private starting = new Map<string, { cancelled: boolean; done: Promise<void> }>();
  /** Spec 044 FR-180: sessions `send` is closing and opening again for a new mode, and the mode wanted now. */
  private readonly reopening = new Map<string, { mode: PermissionMode; ended: boolean }>();
  private readonly spawnFn: SpawnFn;
  private readonly locate: () => Promise<CodexLocation | undefined>;
  private readonly platform: string;
  private readonly env: NodeJS.ProcessEnv | undefined;
  private readonly appVersion: string;
  private readonly realpath: (p: string) => string;
  private readonly closeGraceMs?: number;
  private readonly killGraceMs?: number;
  private readonly autopilotTuning?: AutopilotTuning;
  /** Spec 099: during a reopen (`reopening`) the Autopilot state waiting for the new child, and a Stop that came meanwhile. */
  private readonly parked = new Map<string, { auto: AutopilotState; stopped: boolean }>();
  /** How many times one `send` opened the session again: the wanted mode can move during each, and this bounds that. */
  private readonly reopenStarts = new Map<string, number>();
  /** Spec 099 FR-053: `setAutopilot` was called on this adapter, so a goal may exist whatever `AUTOPILOT_WIRED` says. */
  private autopilotUsed = false;

  constructor(o: CodexAdapterOptions = {}) {
    if (o.mcpContextTimeoutMs !== undefined) this.mcpContextLimitMs = o.mcpContextTimeoutMs;
    this.spawnFn = o.spawn ?? realSpawn;
    this.locate = o.locate ?? detectLocate;
    this.platform = o.platform ?? process.platform;
    this.env = o.env ?? codexChildEnv(process.env);
    this.appVersion = o.appVersion ?? 'dev';
    this.realpath = o.realpath ?? fs.realpathSync.native;
    this.closeGraceMs = o.closeGraceMs;
    this.killGraceMs = o.killGraceMs;
    this.autopilotTuning = o.autopilot;
  }

  isLive(sessionId: string): boolean {
    return this.sessions.has(sessionId);
  }

  /** Spawn one `codex app-server` child (argv array, no shell). `onExit` and the handlers are given by the caller. */
  /** FR-138: Codex's own install folder, readable inside the Read-only profile (it runs its binary again in the sandbox). */
  private installRoots(file: string): string[] {
    const r = codexInstallRoot(file, this.realpath);
    return r ? [r] : [];
  }

  /** FR-162: spawn the resolved `codex`, so its own re-run inside the macOS sandbox finds a readable file (openai/codex#41493). */
  private spawnPath(file: string): string {
    return codexSpawnPath(file, this.realpath, this.platform);
  }

  private spawnChild(file: string, cwd: string, readOnly: readonly string[], handlers: { onNotification: (m: string, p: unknown) => void; onRequest: (m: string, p: unknown) => Promise<RequestOutcome>; onExit: (code: number | null, signal: NodeJS.Signals | null) => void }): Child {
    let done!: () => void;
    const exited = new Promise<void>((r) => (done = r));
    const rpc = createCodexRpc({
      spawn: this.spawnFn,
      file: this.spawnPath(file),
      // spec 116 FR-020/T005 R2: the memory folder is one more read entry in `durbar_ro`, never a workspace root
      args: ['app-server', ...codexProfileArgs([...this.installRoots(file), ...readOnly])],
      cwd,
      env: this.env,
      onNotification: handlers.onNotification,
      onRequest: handlers.onRequest,
      onExit: (code, signal) => {
        try {
          handlers.onExit(code, signal);
        } finally {
          done();
        }
      },
      debug: (m) => this.debug?.(`codex rpc: ${m}`),
      closeGraceMs: this.closeGraceMs,
      killGraceMs: this.killGraceMs,
    });
    return { rpc, exited };
  }

  /** Close a child and wait for its exit (bounded by the kill grace), so a failed start leaves nothing running. */
  /**
   * FR-141/FR-142: a short-lived app-server for reads that need no session (previous sessions, a thread's history, the model
   * list): no thread, no turn, no prompt. Started in the temp folder with the same environment rules (D5); always closed.
   */
  private async probe<T>(fn: (rpc: CodexRpc) => Promise<T>, onNotification: (method: string, params: unknown) => void = () => undefined): Promise<T> {
    const loc = await this.locate();
    if (!loc?.path || isShim(loc.path) || isShim(this.spawnPath(loc.path))) throw new ShownError('Codex was not found on this computer.');
    const child = this.spawnChild(loc.path, os.tmpdir(), [], { onNotification, onRequest: async () => ({ error: { code: -32601, message: 'not handled in a probe' } }), onExit: () => undefined });
    try {
      await child.rpc.request('initialize', { clientInfo: { name: 'agent_durbar', title: 'Agent Durbar', version: this.appVersion }, capabilities: CODEX_INITIALIZE_CAPABILITIES });
      await child.rpc.notify('initialized');
      return await fn(child.rpc);
    } finally {
      await this.closeChild(child);
    }
  }

  /** Spec 040 FR-015: one prompt on an ephemeral, read-only thread in an empty temp folder, in a child of its own; nothing is kept. */
  async generateText(prompt: string): Promise<{ text: string }> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'durbar-gen-'));
    let text = '';
    let finish: (t: string) => void = () => undefined;
    const done = new Promise<string>((r) => (finish = r));
    const onNote = (method: string, params: unknown): void => {
      const item = isObj(params) && isObj(params.item) ? params.item : undefined;
      if (method === 'item/completed' && item && item.type === 'agentMessage' && typeof item.text === 'string') text = item.text;
      else if (method === 'turn/completed') finish(text);
    };
    try {
      return await this.probe(async (rpc) => {
        const res = await rpc.request('thread/start', { cwd: dir, ephemeral: true, approvalPolicy: 'never', sandbox: 'read-only' });
        const threadId = isObj(res) && isObj(res.thread) && typeof res.thread.id === 'string' ? res.thread.id : undefined;
        if (!threadId) throw new ShownError('Codex did not start a thread.');
        await rpc.request('turn/start', { threadId, input: [{ type: 'text', text: prompt }], approvalPolicy: 'never' });
        let timer: NodeJS.Timeout | undefined;
        const t = await Promise.race([done, new Promise<string>((r) => (timer = setTimeout(() => r(text), 180_000)))]);
        clearTimeout(timer);
        if (!t) throw new ShownError('Codex gave no answer.');
        return { text: t };
      }, onNote);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }

  /**
   * Spec 059 FR-007: store the user's name for a thread (`thread/name/set { threadId, name }`, it updates the stored thread, so the thread
   * need not be loaded). `sessionId` is the thread id (a live session is found by it). On the live child when open, else on a
   * short-lived app-server (`probe`): no thread is started, no turn, no prompt. Codex refuses an empty name and an archived thread: thrown.
   */
  async renameSession(sessionId: string, name: string): Promise<void> {
    if (!sessionIdOk('codex', sessionId)) throw new ShownError('That is not a session id.');
    const text = name.trim();
    if (!text) throw new ShownError('Codex needs a name.');
    const live = [...this.sessions.values()].find((l) => l.threadId === sessionId);
    const set = (rpc: CodexRpc): Promise<unknown> => rpc.request('thread/name/set', { threadId: sessionId, name: text });
    if (live) await set(live.rpc);
    else await this.probe(set);
  }

  /** FR-141: the folder's earlier Codex threads (newest first), without the ones open now. */
  async listPreviousSessions(cwd: string, excludeIds: ReadonlySet<string> = new Set()): Promise<PreviousSession[]> {
    const res = await this.probe((rpc) => rpc.request('thread/list', { cwd, limit: 100 }));
    return codexPreviousSessions(isObj(res) ? res.data : undefined, cwd, new Set([...excludeIds, ...this.sessions.keys()]), process.platform, this.realpath);
  }

  /**
   * Spec 006 FR-028: `thread/delete` on a short-lived app-server, as `listPreviousSessions` does: the thread is removed through Codex's
   * own API (helper threads, goals and logs with it), never by touching files. Refuses a malformed id and a thread that is open in this
   * adapter, by Durbar id or by thread id. An error from Codex is passed on.
   */
  async deleteSession(sessionId: string): Promise<void> {
    if (!sessionIdOk('codex', sessionId)) throw new ShownError('That is not a session id.');
    for (const [sid, live] of this.sessions) if (sid === sessionId || live.threadId === sessionId) throw new ShownError('That session is open. End it first.');
    await this.probe((rpc) => rpc.request('thread/delete', { threadId: sessionId }));
  }

  /** FR-141: a session's prompts, answers, commands and file changes, for the chat replay after a resume. */
  async history(sessionId: string, limits?: Partial<HistoryLimits>): Promise<HistoryResult> {
    const live = this.sessions.get(sessionId);
    const threadId = live?.threadId ?? sessionId;
    const read = (rpc: CodexRpc): Promise<unknown> => rpc.request('thread/read', { threadId, includeTurns: true });
    const res = live ? await read(live.rpc) : await this.probe(read);
    return codexHistory(isObj(res) ? res.thread : undefined, limits); // spec 095 FR-024: `limits` only from the search
  }

  /**
   * Spec 012 FR-156: is the Codex sign-in really valid? Detection already ran `codex login status` (local) and only a `ready`
   * Codex is asked. A short-lived app-server sends `account/rateLimits/read` (a read-only call to OpenAI that needs a valid
   * ChatGPT login; no prompt, nothing billed). A Codex without that method falls back to `getAuthStatus` with
   * `includeToken: false` and `refreshToken: false` (local: a missing login only). The token is never asked for or kept.
   */
  async verifySignIn(): Promise<SignInCheck> {
    try {
      return await this.probe(async (rpc) => {
        try {
          await rpc.request('account/rateLimits/read', {});
          return { status: 'signed-in', detail: 'Signed in (checked with OpenAI).' } as SignInCheck;
        } catch (e) {
          if (isAuthError(e)) {
            // spec 012 FR-156 delta (real e2e 2026-10-20): rate limits belong to a ChatGPT sign-in, so an API-key sign-in is
            // refused here although it works (`codex login status`: "Logged in using an API key", model/list and turns work)
            const a = await rpc.request('getAuthStatus', { includeToken: false, refreshToken: false }).catch(() => undefined);
            if (isObj(a) && a.authMethod === 'apikey') return { status: 'signed-in', detail: 'Signed in with an OpenAI API key.' } as SignInCheck;
            return { status: 'signed-out', detail: 'OpenAI did not accept the Codex sign-in.' } as SignInCheck;
          }
          if (!(e instanceof CodexRpcError && e.kind === 'rpc' && (e.code === -32601 || /method not found|unknown variant|unknown method/i.test(e.message)))) return { status: 'unknown' } as SignInCheck;
        }
        const r = await rpc.request('getAuthStatus', { includeToken: false, refreshToken: false });
        const method = isObj(r) ? r.authMethod : undefined;
        if (method === null || (isObj(r) && r.requiresOpenaiAuth === true && !method)) return { status: 'signed-out', detail: 'No Codex sign-in on this computer.' } as SignInCheck;
        return { status: 'unknown' } as SignInCheck;
      });
    } catch (e) {
      return { status: signInFromError(e) };
    }
  }

  /** Spec 076 FR-198 (issue #602): the app's own machine policy, read-only. */
  readOrgPolicy(): OrgPolicy {
    return readCodexOrgPolicy();
  }

  /**
   * Spec 051 FR-011: the account Codex reports, from `account/read` with `refreshToken: false` on a short-lived app-server (local
   * auth state; no prompt, nothing billed). An older Codex without the method is `unknown`. Personal data: never passed to `debug`.
   */
  async accountInfo(): Promise<AccountIdentity> {
    try {
      return codexAccount(await this.probe((rpc) => rpc.request('account/read', { refreshToken: false })));
    } catch {
      return { status: 'unknown' };
    }
  }

  /**
   * Spec 011 FR-081: the plan's windows from `account/rateLimits/read` on a short-lived app-server (no thread, no turn, nothing billed).
   * An API-key sign-in is refused by that call although it works (FR-156 delta): "not reported". `includeToken: false`: no token is ever asked for.
   */
  async accountQuota(): Promise<QuotaRead> {
    try {
      return await this.probe(async (rpc) => {
        try {
          return codexQuota(await rpc.request('account/rateLimits/read', {}));
        } catch (e) {
          if (e instanceof CodexRpcError && e.kind === 'rpc' && (e.code === -32601 || /method not found|unknown variant|unknown method/i.test(e.message))) return { kind: 'not-reported', reason: 'unsupported' } as QuotaRead;
          if (isAuthError(e)) {
            const a = await rpc.request('getAuthStatus', { includeToken: false, refreshToken: false }).catch(() => undefined);
            if (isObj(a) && a.authMethod === 'apikey') return { kind: 'not-reported', reason: 'api-key' } as QuotaRead;
          }
          return { kind: 'failed', failure: quotaFailureOf(e) } as QuotaRead;
        }
      });
    } catch (e) {
      return { kind: 'failed', failure: quotaFailureOf(e) };
    }
  }

  private modelCache?: { at: number; list: Promise<ModelOption[]> };
  /** FR-142: the models this Codex account offers (`model/list`, no prompt). Cached 10 minutes; a failure is an empty list. */
  listModelOptions(): Promise<ModelOption[]> {
    const now = Date.now();
    if (this.modelCache && now - this.modelCache.at < 10 * 60_000) return this.modelCache.list;
    const list = this.probe((rpc) => rpc.request('model/list', {}))
      .then((res) => codexModelOptions(isObj(res) ? res.data : undefined))
      .catch(() => {
        this.modelCache = undefined;
        return [] as ModelOption[];
      });
    this.modelCache = { at: now, list };
    return list;
  }

  private async closeChild(c: Child): Promise<void> {
    c.rpc.close();
    const wait = (this.closeGraceMs ?? 2000) + (this.killGraceMs ?? 1000) + 500;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([c.exited, new Promise<void>((r) => (timer = setTimeout(r, wait)))]);
    if (timer) clearTimeout(timer);
  }

  async start(options: StartOptions): Promise<string> {
    const p = this.startReserved(options);
    this.inflight.add(p);
    try {
      return await p;
    } finally {
      this.inflight.delete(p);
    }
  }

  private async startReserved(options: StartOptions): Promise<string> {
    const named = options.sessionId;
    if (!named) return this.startInner(options, { cancelled: false });
    if (this.sessions.has(named) || this.starting.has(named)) throw new ShownError(`Session ${named} is already running.`);
    // a reopen compares the mode it wants with the one it got: a value that is no mode would never match (`startModeOf` opens it as Read-only), so it asks for Read-only; and a mode that keeps moving ends it
    const reopen = this.reopening.get(named);
    if (reopen) {
      if (!(this.capabilities.permissionModes as readonly unknown[]).includes(reopen.mode)) reopen.mode = 'read-only';
      const n = (this.reopenStarts.get(named) ?? 0) + 1;
      this.reopenStarts.set(named, n);
      if (n > MAX_REOPENS) throw new ShownError('The permission mode kept changing while Codex reopened this session, so nothing was sent. Send the message again.');
    }
    // FR-143: a session that ran before (End session, a crash, a mode relaunch) comes back by resuming its own thread
    const prior = this.known.has(named) ? this.threadOf.get(named) : undefined;
    if (this.known.has(named) && !prior && options.resumeSessionId === undefined) throw new ShownError(`Session ${named} cannot be restarted.`);
    if (prior && options.resumeSessionId === undefined) options = { ...options, resumeSessionId: prior };
    let release!: () => void;
    const token = { cancelled: false, done: new Promise<void>((r) => (release = r)) };
    this.starting.set(named, token);
    try {
      return await this.startInner(options, token);
    } finally {
      this.starting.delete(named);
      release();
    }
  }

  private async startInner(options: StartOptions, token: { cancelled: boolean }, restarted = false): Promise<string> {
    const generation = this.generation;
    const cancelled = (): void => {
      if (generation !== this.generation) throw new ShownError('Codex was shut down while the session was starting.');
      if (token.cancelled) throw new ShownError(`Session ${options.sessionId} was stopped while starting.`);
    };
    const mode = startModeOf(options);
    if (!this.capabilities.permissionModes.includes(mode)) throw new ShownError(`Codex cannot run in ${mode} mode.`);
    // FR-093: a known thread is resumed on a fresh child (below), never silently replaced by a new one.
    let resumeId = options.resumeSessionId;
    let emptied: string | undefined; // FR-524: the empty thread this start replaces
    if (resumeId !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(resumeId)) throw new ShownError('That is not a Codex session id.');
    const { cwd, folders } = resolveWorkspaceCwd(options.workspace);
    const roots = codexWorkspaceRoots([cwd, ...folders], this.realpath);
    const limited = mode !== 'allow';
    // Read-only and Ask first send the resolved cwd, consistent with the roots; Allow all uses it as given.
    let realCwd: string | undefined;
    try {
      realCwd = this.realpath(cwd);
    } catch {
      realCwd = undefined;
    }

    const loc = await this.locate();
    cancelled();
    if (!loc?.path) throw new ShownError('Codex was not found on this computer. Install the Codex CLI, then restart Durbar.');
    // A .cmd/.bat shim cannot carry the profile argument and cannot be spawned without a shell: refused in every mode (D4).
    // FR-162: the resolved path is checked too, since that is the file spawned.
    if (isShim(loc.path) || isShim(this.spawnPath(loc.path))) throw new ShownError('Codex is launched through a .cmd launcher, which Durbar cannot run safely. Use the native codex.exe instead of the .cmd shim.');
    if (limited && !roots.length) throw new ShownError(`Durbar has no folder it can limit Codex's reads to. Add the project folder itself, not a drive or filesystem root, or a folder Durbar can resolve.`);

    if (limited && !realCwd) throw new ShownError(`Durbar cannot resolve the session folder (${path.basename(cwd)}), so it cannot confirm Codex reads only inside it. Check that the folder exists and Durbar can read it.`);

    if (limited) {
      // The folder Codex works in must be one of the folders it may read (or inside one), after symlinks are resolved.
      const [cwdRoot] = codexWorkspaceRoots([cwd], this.realpath);
      if (!cwdRoot || !roots.some((r) => isInside(r, cwdRoot))) {
        throw new ShownError(`The session folder (${path.basename(cwd)}) is not among the folders Durbar can limit Codex's reads to. Add the project folder itself, not a drive or filesystem root.`);
      }
    }

    // The ids and flags the handlers need exist before the child can talk.
    const live: Live = {
      sid: options.sessionId ?? '',
      options,
      threadId: '',
      ...(codexModelFlag(options.model) ? { model: options.model } : {}),
      ...(options.reasoningEffort && /^[a-z][a-z0-9_-]{0,15}$/.test(options.reasoningEffort) ? { effort: options.reasoningEffort } : {}),
      cwd,
      mode,
      roots,
      rpc: undefined as unknown as CodexRpc,
      mapper: undefined as unknown as CodexMapper,
      broker: undefined as unknown as PermissionBroker,
      exited: undefined as unknown as Promise<void>,
      muted: true, // until the session is up: the start itself reports "Ready" (or nothing, when quiet)
      stopping: false,
      doneTurns: [],
      runningCommands: new Set<string>(),
      questions: new Map(),
      elicitations: new Map(),
      mcp: new Map(),
      mcpSent: [],
      mcpOff: new Set(),
      mcpStartedOff: [],
      threadCwd: cwd,
      turnStarting: false,
      pendingInterrupt: false,
      interrupting: false,
      expectAborted: false,
      anon: 0,
    };
    live.mapper = new CodexMapper((body) => this.fromMapper(live, body));
    live.broker = this.makeBroker(live);

    const open = (): Child =>
      this.spawnChild(loc.path, cwd, live.mode === 'allow' ? [] : (live.options.readOnlyFolders ?? []), { // Allow all (danger-full-access) ignores the profile: nothing to add
        onNotification: (method, params) => this.onNotification(live, method, params),
        onRequest: (method, params) => this.onServerRequest(live, method, params),
        onExit: (code, signal) => this.onExit(live, code, signal),
      });
    const handshake = async (c: Child, withCapabilities: boolean): Promise<void> => {
      await c.rpc.request('initialize', {
        clientInfo: { name: 'agent_durbar', title: 'Agent Durbar', version: this.appVersion },
        ...(withCapabilities ? { capabilities: CODEX_INITIALIZE_CAPABILITIES } : {}),
      });
      await c.rpc.notify('initialized');
    };

    let goalFound = false;
    let again = false;
    let child = open();
    let experimentalApi = false;
    try {
      try {
        await handshake(child, true);
        experimentalApi = true;
      } catch (e) {
        // Codex answered `initialize` with an error: it may not accept the experimental API. Read-only and Ask first need it.
        // Allow all does not, so it gets one more try on a fresh child (a connection is initialised once).
        if (!isRpcError(e)) throw new ShownError(`Codex could not be started: ${reasonOf(e)}`);
        if (limited) {
          const no = codexReadEnforceable({ version: loc.version, experimentalApi: false, platform: this.platform });
          throw new ShownError(`${no.ok ? 'This Codex did not accept the experimental API.' : `${no.reason} ${no.advice}`}`);
        }
        await this.closeChild(child);
        child = open();
        try {
          await handshake(child, false);
        } catch (e2) {
          throw new ShownError(`Codex could not be started: ${reasonOf(e2)}`);
        }
      }
      cancelled();
      if (limited) {
        const ok = codexReadEnforceable({ version: loc.version, experimentalApi, platform: this.platform, elevatedSandbox: undefined });
        if (!ok.ok) throw new ShownError(`${ok.reason} ${ok.advice}`);
      }
      live.rpc = child.rpc;
      live.exited = child.exited;
      const settings = codexModeSettings(mode);
      let started: unknown;
      const threadCwd = (limited ? realCwd : cwd) as string;
      live.threadCwd = threadCwd;
      const passed = codexMcpConfig(options.mcpServers)?.mcp_servers ?? {};
      const bare = [...(options.disabledMcpServers ?? []), ...Object.keys(options.disabledMcpTools ?? {})].some((n) => !hasOwn(passed, n));
      const configured = bare ? await this.configuredMcp(live, threadCwd) : undefined;
      cancelled();
      const mcpConfig = codexMcpConfig(options.mcpServers, options.disabledMcpServers, options.disabledMcpTools, configured); // FR-147, spec 069 FR-062
      live.mcpSent = Object.keys(mcpConfig?.mcp_servers ?? {});
      live.mcpStartedOff = live.mcpSent.filter((n) => mcpConfig?.mcp_servers[n].enabled === false);
      live.mcpOff = new Set(live.mcpStartedOff);
      const threadParams = { cwd: threadCwd, ...settings, ...(limited ? { runtimeWorkspaceRoots: roots } : {}), ...(mcpConfig ? { config: mcpConfig } : {}) };
      if (resumeId !== undefined) {
        // FR-093 (real, Codex 0.163): `thread/resume` with a cwd REWRITES the thread's folder, so the folder check reads the
        // stored thread first and refuses before anything is changed.
        let stored: unknown;
        try {
          stored = await child.rpc.request('thread/read', { threadId: resumeId, includeTurns: false });
          this.unsaved.delete(resumeId); // FR-523: found
        } catch (e) {
          if (!this.unsaved.has(resumeId) || !isNotFound(e)) throw new ShownError(`That Codex session could not be found: ${reasonOf(e)}`);
          emptied = resumeId;
          resumeId = undefined; // FR-523: nothing was ever said on it, so a new thread loses nothing
        }
        if (resumeId !== undefined) codexResumeCheck(isObj(stored) && isObj(stored.thread) ? { cwd: stored.thread.cwd } : {}, { cwd: (limited ? realCwd : cwd) as string, limited: false, realpath: this.realpath, required: true });
      }
      try {
        // FR-093: resume on this fresh child, so the thread is never already loaded with an older profile
        started = resumeId !== undefined
          ? await child.rpc.request('thread/resume', { threadId: resumeId, excludeTurns: true, ...threadParams })
          : await child.rpc.request('thread/start', threadParams);
      } catch (e) {
        // Never retried with a weaker setting (FR-087).
        { const r = reasonOf(e); throw new ShownError(`Codex refused the session settings.${linuxSandboxHint(r)}${macSandboxHint(r)} Codex said: ${r}`); } // spec 120 FR-449: Durbar's own hints come BEFORE the cut reason, so the cut text ends the message (`hideHeld` finds a value cut at its end)
      }
      if (resumeId !== undefined) codexResumeCheck(started, { cwd: (limited ? realCwd : cwd) as string, limited, realpath: this.realpath });
      const thread = isObj(started) && isObj(started.thread) ? started.thread : undefined;
      const threadId = thread && typeof thread.id === 'string' && thread.id ? thread.id : undefined;
      if (!threadId) throw new ShownError('Codex did not return a thread id.');
      live.threadId = threadId;
      if (resumeId === undefined) this.unsaved.add(live.threadId);
      cancelled();
      // Spec 019 T726: a full-access thread/start makes Codex trust a folder it had no setting for and load the project's config after the read above. A switch
      // that can be sent only now: start over with a new thread (this one has no message, so Codex has not saved it and could not resume it).
      if (bare && !restarted && mode === 'allow' && resumeId === undefined) {
        const now = await this.readConfigured(live, threadCwd);
        cancelled();
        again = !!now && Object.keys(codexMcpConfig(options.mcpServers, options.disabledMcpServers, options.disabledMcpTools, now)?.mcp_servers ?? {}).some((n) => !live.mcpSent.includes(n));
      }
      // spec 099 FR-053 (the mode-switch relaunch comes through here too): the goal lives on the thread, so it goes before anything can be sent; a failure fails the start
      if (resumeId !== undefined && this.goalsWired()) {
        try {
          goalFound = await this.clearThreadGoal(live);
        } catch (e) {
          throw new ShownError(lineNotCleared(reasonOf(e)));
        }
      }
    } catch (e) {
      await this.closeChild(child);
      throw e instanceof Error ? e : new Error(String(e));
    }

    if (again) {
      live.stopping = true; // its exit is ours
      live.broker.stop();
      await this.closeChild(child);
      cancelled();
      return this.startInner(options, token, true);
    }

    // From here the session exists. The thread id is the Durbar session id unless the caller named one (FR-092).
    live.sid = options.sessionId ?? live.threadId;
    live.mapper.adopt(live.threadId, cwd); // thread/started may or may not have arrived yet
    live.muted = false;
    this.sessions.set(live.sid, live);
    this.known.add(live.sid);
    if (emptied !== undefined) this.replaced.set(live.sid, [...(this.replaced.get(live.sid) ?? []), emptied]); // FR-524
    this.threadOf.set(live.sid, live.threadId);
    if (live.rpc.exited) {
      // The child died between the response and now: report it like any crash.
      this.sessions.delete(live.sid);
      throw new ShownError('Codex stopped unexpectedly while starting.');
    }
    if (!options.quiet) this.emit(live.sid, { type: 'status', status: 'idle', intent: `Ready in ${cwd}` });
    if (goalFound) this.emit(live.sid, { type: 'status', status: 'idle', intent: LINE_CLOSED }); // FR-005
    this.emit(live.sid, { type: 'sandbox', sandbox: codexSandboxState(mode, this.platform) }); // spec 087 FR-011: from the checks above (a refused start never gets here)
    if (!options.quiet) void this.refreshMcpOnce(live); // FR-147: the session's MCP servers; a quiet start emits nothing (C3), so its first message reads them
    return live.sid;
  }

  /**
   * Spec 073 FR-004/FR-009: the folder's and the user's skills and the user's custom prompts (`prompts:<name>`), read by Durbar: the
   * app-server lists no commands or prompts and expands neither (that is the TUI's work, read: 0.163.0 schema). No built-ins.
   */
  private readonly slash = new SlashCache();
  private slashPlaces(live: { roots: string[] }): SlashPlace[] {
    const env = this.env ?? process.env;
    return codexSlashPlaces(live.roots, env.CODEX_HOME || path.join(os.homedir(), '.codex'), undefined, vscodeUserPromptDirs(env));
  }

  async listSlashCommands(sessionId: string): Promise<SlashCommand[]> {
    const live = this.sessions.get(sessionId);
    return live ? this.slash.list(this.slashPlaces(live), { refresh: true }) : []; // the window opening its list: read afresh
  }

  async expandSlashCommand(sessionId: string, text: string): Promise<SlashExpansion | undefined> {
    const live = this.sessions.get(sessionId);
    return live ? this.slash.expand(text, () => this.slashPlaces(live)) : undefined; // no IO unless the text is a `/name` line
  }

  async send(sessionId: string, message: AgentMessage): Promise<void> {
    const hold: { parked?: { auto: AutopilotState; stopped: boolean } } = {};
    try {
      await this.sendInner(sessionId, message, hold);
    } finally {
      // spec 099: on every path, a throw during a reopen included; only this call's own entry
      if (hold.parked && this.parked.get(sessionId) === hold.parked) this.parked.delete(sessionId);
      if (!this.reopening.has(sessionId)) this.reopenStarts.delete(sessionId);
    }
  }

  private async sendInner(sessionId: string, message: AgentMessage, hold: { parked?: { auto: AutopilotState; stopped: boolean } }): Promise<void> {
    let live = this.mustGet(sessionId);
    // spec 099: refusals first, so a refused message leaves everything as it was
    const on = live.auto?.on ? live.auto : undefined;
    if (on && message.plan) throw new ShownError(AUTOPILOT_NO_PLAN);
    const startsRun = !!on && !on.running;
    if (startsRun && (live.turnId !== undefined || live.turnStarting)) throw new ShownError(AUTOPILOT_WAIT_TURN);
    if (startsRun && message.attachments?.length) throw new ShownError(AUTOPILOT_TEXT_ONLY); // D10
    const goal = startsRun ? goalText(message.text, 'codex') : undefined;
    if (goal && !goal.ok) throw new ShownError(goalRefusal(goal));
    if (on) {
      hold.parked = { auto: on, stopped: false };
      this.parked.set(sessionId, hold.parked);
    }
    // FR-144/FR-147: a mode or MCP switch chosen while it ran applies now, on a fresh child that resumes the same thread
    if (((live.wantMode && live.wantMode !== live.mode) || live.relaunch) && live.turnId === undefined && !live.turnStarting) {
      // spec 044 FR-180: the wanted mode can change while this reopens (Stop, a mode chosen, a scheduled run's end): read again after each await, and open again if it moved
      const reopen = { mode: live.wantMode ?? live.mode, ended: false };
      this.reopening.set(sessionId, reopen);
      try {
        let options = live.options;
        do {
          await this.stop(sessionId, true);
          if (reopen.ended) throw new ShownError('This session was ended.');
          await this.start({ ...options, permissionMode: reopen.mode, sessionId, resumeSessionId: undefined, quiet: true });
          live = this.mustGet(sessionId);
          options = live.options;
          if (reopen.ended) throw new ShownError('This session was ended.');
        } while (live.mode !== reopen.mode);
      } finally {
        this.reopening.delete(sessionId);
      }
    }
    if (on?.on) this.adoptAutopilot(live, on); // the settings outlive the child; the clear ran on the resume
    // spec 099 FR-050: Stop came during the reopen: the session is back, and nothing is sent
    if (hold.parked?.stopped) {
      this.emit(sessionId, { type: 'status', status: 'idle', intent: 'Aborted' });
      return;
    }
    // FR-050, FR-051: a Stop or a stricter mode during the reopen ended Autopilot, so this is no goal: a message in the mode now in force
    if (startsRun && goal?.ok && on?.on) return this.sendGoal(live, on, goal.text);
    live.expectAborted = false;
    if (!live.mcpRead) void this.refreshMcpOnce(live); // FR-147: after a quiet start, with the first message
    const images = (message.attachments ?? []).filter((a) => a.kind === 'image');
    const files = (message.attachments ?? []).filter((a) => a.kind !== 'image');
    // Files the user attached are theirs to share (spec 003 FR-023).
    if (message.attachments?.length) live.broker.allowReadPaths(message.attachments.map((a) => a.path));
    this.emit(sessionId, { type: 'status', status: 'working', intent: 'Thinking' });
    const { sandbox, ...modeFields } = codexModeSettings(live.mode);
    const input: Array<Record<string, string>> = [
      { type: 'text', text: message.text },
      ...files.map((f) => ({ type: 'text', text: `Attached file: ${f.path}` })),
      ...images.map((i) => ({ type: 'localImage', path: i.path })),
    ];
    // spec 066 FR-005: plan first through Codex's own collaboration mode (experimental); after a plan turn, back to `default` explicitly
    let collaborationMode: Record<string, unknown> | undefined;
    if (message.plan || live.lastCollab === 'plan') {
      const model = live.model ?? (await this.defaultModelId());
      if (!model) {
        this.emit(sessionId, { type: 'status', status: 'error', intent: 'Codex could not plan first: no model to plan with.' });
        return;
      }
      collaborationMode = { mode: message.plan ? 'plan' : 'default', settings: { model, developer_instructions: null, ...(live.effort ? { reasoning_effort: live.effort } : {}) } };
      live.lastCollab = message.plan ? 'plan' : 'default';
      live.planTurn = message.plan ? { text: '' } : undefined;
    }
    const params = {
      threadId: live.threadId,
      input,
      ...modeFields,
      ...(collaborationMode ? { collaborationMode } : {}),
      // `sandboxPolicy` is an object on turn/start, not the `sandbox` string of thread/start. [KNOWN GAP] T062: shape unverified.
      ...(sandbox ? { sandboxPolicy: { type: 'dangerFullAccess' } } : { runtimeWorkspaceRoots: live.roots }),
      ...(live.model ? { model: live.model } : {}),
      ...(live.effort ? { effort: live.effort } : {}),
    };
    live.turnStarting = true;
    live.pendingInterrupt = false;
    const own = !!live.auto?.run; // FR-058: a message Durbar sends, during a run or after it, is never a continuation
    if (own) live.ownStarting = (live.ownStarting ?? 0) + 1;
    try {
      const res = await live.rpc.request('turn/start', params);
      this.unsaved.delete(params.threadId); // FR-523: accepted
      const id = isObj(res) && isObj(res.turn) && typeof res.turn.id === 'string' ? res.turn.id : undefined;
      if (own) this.ownTurnReply(live, id);
      if (id && live.turnId === undefined && !live.doneTurns.includes(id)) live.turnId = id;
      live.turnStarting = false;
      if (live.pendingInterrupt && live.turnId) await this.fireInterrupt(live, live.turnId);
    } catch (e) {
      if (own) this.ownTurnReply(live, undefined); // FR-058: a failed reply counts the held turn, which errs toward stopping
      if (!isRpcError(e)) this.unsaved.delete(params.threadId); // FR-523: no answer, so it may hold the message
      live.turnStarting = false;
      live.pendingInterrupt = false;
      if (isRpcError(e) || (e as { kind?: string }).kind === 'timeout') this.emit(sessionId, { type: 'status', status: 'error', intent: `Codex refused the message: ${reasonOf(e)}`.slice(0, 300) });
      throw e;
    }
  }

  /* ---------------- spec 099: Autopilot ---------------- */

  /** FR-002, FR-012, FR-022: on for the next messages, or off (a running run stops, FR-050). The thread settings follow `setPermMode` from the next message (FR-144). */
  async setAutopilot(sessionId: string, settings: AutopilotSettings | null, reason: AutopilotEnd = 'stopped'): Promise<void> {
    const waiting = this.reopening.has(sessionId) ? this.parked.get(sessionId) : undefined;
    if (settings === null && waiting) {
      waiting.auto.settings = undefined; // no child to tell yet, and no run: the reopen sends no goal
      return;
    }
    const live = this.mustGet(sessionId);
    if (settings === null) return this.autopilotOff(live, reason);
    if (live.broker.getMode() !== 'allow') throw new ShownError(AUTOPILOT_NOT_ALLOW);
    if (live.auto?.running) throw new ShownError(AUTOPILOT_ONE_RUN);
    if (settings.cap !== undefined && !(typeof settings.cap === 'number' && Number.isInteger(settings.cap) && settings.cap > 0)) throw new ShownError('Invalid token cap.');
    this.adoptAutopilot(live, live.auto ?? this.newAutopilot(live)).turnOn(settings);
    this.autopilotUsed = true;
  }

  /** FR-006, FR-053 act on this session: main can turn Autopilot on, or `setAutopilot` ran here. */
  private goalsWired(): boolean {
    return (this.autopilotTuning?.wired ?? AUTOPILOT_WIRED) || this.autopilotUsed;
  }

  /** The state's ports read the session through this, so they follow it onto a fresh child. */
  private autopilotHolders = new WeakMap<AutopilotState, { live: Live }>();
  private adoptAutopilot(live: Live, auto: AutopilotState): AutopilotState {
    live.auto = auto;
    const h = this.autopilotHolders.get(auto);
    if (h) h.live = live;
    return auto;
  }

  private async autopilotOff(live: Live, reason: AutopilotEnd): Promise<void> {
    const auto = live.auto;
    if (auto?.running) {
      auto.run?.end(reason);
      await auto.run?.whenStopped();
    } else if (auto) auto.settings = undefined;
  }

  private newAutopilot(first: Live): AutopilotState {
    const holder = { live: first };
    const auto = new AutopilotState({
      backstopPer: 1, // FR-021: Codex feeds `turn/completed`, and the limit's own `limit + 1` turns are the bound
      // FR-050 (`real:` 2026-10-31, T093): the clear first, so no new turn starts, then the interrupt. FR-022: a goal that ended by itself lets its running turn finish.
      halt: async (reason) => {
        const live = holder.live;
        const natural = reason === 'done' || reason === 'cap' || reason === 'blocked';
        let failed: { e: unknown } | undefined;
        try {
          await this.clearThreadGoal(live);
        } catch (e) {
          failed = { e };
        }
        if (!natural) {
          if (live.turnId) await this.fireInterrupt(live, live.turnId);
          else live.pendingInterrupt = true; // the turn's id arrives with its `turn/started`
        }
        if (failed) throw failed.e;
      },
      interruptAgain: () => {
        const live = holder.live;
        if (live.turnId) void this.fireInterrupt(live, live.turnId);
        else live.pendingInterrupt = true;
      },
      failClosed: () => this.endForGood(holder.live),
      settled: () => { // FR-022: the budget goes with the goal. FR-147: a server switched during the run applies from here
        if (holder.live.relaunchAfterRun) holder.live.relaunch = true;
        holder.live.relaunchAfterRun = false;
      },
      emit: (b) => this.emit(holder.live.sid, b),
      spend: () => (holder.live.goalTokens !== undefined ? { unit: 'tokens', value: holder.live.goalTokens } : undefined),
    }, this.autopilotTuning);
    this.autopilotHolders.set(auto, holder);
    return auto;
  }

  /** FR-054: the session ends and its child is killed. A hung app-server gets no goodbye. */
  private async endForGood(live: Live): Promise<void> {
    if (this.sessions.get(live.sid) === live) this.sessions.delete(live.sid);
    live.stopping = true;
    live.muted = true;
    live.broker.stop();
    for (const [id, answer] of [...live.questions]) { this.skips.note(id, 'stop'); answer(null); }
    cancelElicitations(live.elicitations);
    live.rpc.close();
    const wait = (this.closeGraceMs ?? 2000) + (this.killGraceMs ?? 1000) + 500;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([live.exited, new Promise<void>((r) => (timer = setTimeout(r, wait)))]);
    if (timer) clearTimeout(timer);
  }

  /** FR-041, FR-053: `thread/goal/clear`. True when a goal was there. A Codex without goals answers method-not-found: nothing to clear. `cleared` must be a yes or a no (`read:` 0.164.0 generated schema; what it says with no goal set: T092). */
  private async clearThreadGoal(live: Live): Promise<boolean> {
    live.goalClearing = true;
    try {
      const r: unknown = await within(live.rpc.request('thread/goal/clear', { threadId: live.threadId, origin: 'user' }), this.autopilotTuning?.waitMs ?? CLEAR_WAIT_MS, 'Codex');
      const cleared = isObj(r) ? r.cleared : undefined;
      if (typeof cleared !== 'boolean') throw new ShownError('Codex did not say whether the goal was cleared.');
      return cleared;
    } catch (e) {
      if (e instanceof CodexRpcError && e.code === -32601) return false;
      throw e;
    } finally {
      live.goalClearing = false;
    }
  }

  /** FR-012: `thread/goal/set` in place of `turn/start`, on the session's own thread (never a fork or an ephemeral one); it starts every turn by itself. */
  private async sendGoal(live: Live, auto: AutopilotState, objective: string): Promise<void> {
    if (live.mode !== 'allow') throw new ShownError(AUTOPILOT_NOT_ALLOW); // goal turns take the thread's settings: the thread must have been opened in Allow all
    live.expectAborted = false;
    live.goalTurnSeen = false;
    live.ownTurns = new Set();
    live.ownStarting = 0;
    live.heldStarted = [];
    live.heldCompleted = [];
    live.goalTokens = undefined;
    this.emit(live.sid, { type: 'status', status: 'working', intent: 'Thinking' });
    const run = auto.begin();
    try {
      await live.rpc.request('thread/goal/set', { threadId: live.threadId, objective, tokenBudget: auto.settings?.cap ?? null, origin: 'user' });
      this.unsaved.delete(live.threadId); // FR-523: the goal is on the thread
    } catch (e) {
      if (!isRpcError(e)) this.unsaved.delete(live.threadId); // FR-523: no answer, so it may be on the thread
      auto.finish('error');
      await run.whenStopped();
      if (isRpcError(e) || (e as { kind?: string }).kind === 'timeout') this.emit(live.sid, { type: 'status', status: 'error', intent: `Codex refused the message: ${reasonOf(e)}`.slice(0, 300) });
      throw e;
    }
  }

  /** FR-058: the reply to a message's `turn/start`. Its turn counts toward nothing; a turn held meanwhile that is not it (or every one, on a failed reply) is counted now. */
  private ownTurnReply(live: Live, id: string | undefined): void {
    live.ownStarting = Math.max(0, (live.ownStarting ?? 1) - 1);
    if (id) live.ownTurns?.add(id);
    if (live.ownStarting > 0) return;
    const started = live.heldStarted ?? [];
    const completed = live.heldCompleted ?? [];
    live.heldStarted = [];
    live.heldCompleted = [];
    for (const t of started) if (!live.ownTurns?.has(t)) this.countStarted(live);
    for (const t of completed) if (!live.ownTurns?.has(t)) live.auto?.run?.backstopTurn();
  }

  /** FR-020: one per `turn/started` after the first in a run; after an end the core repeats `halt` (FR-054). */
  private countStarted(live: Live): void {
    if (!live.goalTurnSeen) {
      live.goalTurnSeen = true;
      return;
    }
    live.auto?.run?.continuation();
  }

  /** FR-006, FR-020, FR-021, FR-040. Only the session's own thread counts (FR-008). Runs before the turn's bookkeeping and the mapper. Shapes: `read:` 0.164.0 generated schema; the notifications carry no `origin`, so "not from Durbar" means no run of Durbar's. */
  private autopilotNote(live: Live, method: string, params: unknown): void {
    if (!isObj(params) || params.threadId !== live.threadId) return;
    const auto = live.auto;
    if (method === 'thread/goal/updated') {
      const goal = isObj(params.goal) ? params.goal : undefined;
      if (goal && typeof goal.tokensUsed === 'number' && Number.isFinite(goal.tokensUsed) && goal.tokensUsed >= 0) live.goalTokens = goal.tokensUsed;
      const end = codexGoalEnd(goal?.status);
      if (end && auto?.running) auto.finish(end);
      else if (goal?.status === 'active' && !auto?.running && !live.goalClearing) this.selfStartedGoal(live); // FR-006
      return;
    }
    if (method === 'thread/goal/cleared') {
      if (auto?.running && !live.goalClearing) auto.finish('stopped'); // cleared from elsewhere: the loop is over
      return;
    }
    if (!auto?.run) return;
    const turn = isObj(params.turn) ? params.turn : undefined;
    const id = turn && typeof turn.id === 'string' ? turn.id : undefined;
    if (method === 'turn/started' && id) {
      if (live.ownTurns?.has(id)) return;
      if ((live.ownStarting ?? 0) > 0) { (live.heldStarted ??= []).push(id); return; }
      // after a done ending the goal is gone: a turn nobody counts is stopped as a run of its own that ends at once
      if (auto.on && auto.run.ended) { auto.begin().end('error'); return; }
      this.countStarted(live);
    } else if (method === 'turn/completed' && id && !auto.run.ended) {
      if (live.ownTurns?.has(id)) return;
      if ((live.ownStarting ?? 0) > 0) { (live.heldCompleted ??= []).push(id); return; }
      if (turn?.status === 'failed') auto.finish('error'); // FR-040
      else auto.run.backstopTurn(); // FR-021
    }
  }

  /** FR-006: a goal nobody asked Durbar for: cleared, the turn interrupted, said in the chat. An unconfirmed clear ends the session (FR-054). */
  private selfStartedGoal(live: Live): void {
    if (!this.goalsWired()) return;
    this.emit(live.sid, { type: 'status', status: 'idle', intent: LINE_SELF_STARTED });
    void this.clearThreadGoal(live).then(
      () => { if (live.turnId) void this.fireInterrupt(live, live.turnId); },
      async () => {
        await this.endForGood(live);
        this.emit(live.sid, { type: 'status', status: 'stopped', intent: LINE_UNCONFIRMED });
      },
    );
  }

  /** Spec 066: the model Codex would use by default (for a plan turn when the session has no model of its own). */
  private async defaultModelId(): Promise<string | undefined> {
    const list = (await this.listModelOptions().catch(() => [])) as Array<{ id: string; isDefault?: boolean }>;
    return (list.find((m) => m.isDefault) ?? list[0])?.id;
  }

  /** Spec 066 FR-002: the user's answer to a proposed plan. */
  async resolvePlan(sessionId: string, requestId: string, answer: PlanAnswer): Promise<void> {
    const w = this.sessions.get(sessionId)?.plans?.get(requestId);
    if (w) w(answer);
  }

  /** Spec 066 FR-005: a plan turn ended: show its plan; approve runs the next turn in `default` mode, revise plans again. */
  private proposePlan(live: Live, text: string): void {
    const requestId = `codex-plan-${randomUUID()}`;
    live.plans ??= new Map();
    live.plans.set(requestId, (answer) => {
      live.plans?.delete(requestId);
      this.emit(live.sid, { type: 'plan', phase: 'resolved', requestId, action: answer.kind });
      if (this.sessions.get(live.sid) !== live) return;
      if (answer.kind === 'approve') void this.send(live.sid, { text: 'Go ahead with the plan above.' }).catch(() => undefined);
      else if (answer.kind === 'revise') void this.send(live.sid, { text: reviseText(answer), plan: true }).catch(() => undefined);
    });
    this.emit(live.sid, { type: 'plan', phase: 'proposed', requestId, text });
  }

  /** Interrupt the running turn; the session stays live and grants stay (C10). With no turn running nothing is sent. */
  /** Spec 030 FR-034: a hand-off summary from an ephemeral fork (read-only, no approvals); the session's thread is not changed. */
  /**
   * Spec 030 FR-039: change the model (and effort) from the next turn. Codex takes both per `turn/start`, so the thread is kept;
   * the start options change too, so a relaunch for a new mode (FR-144) keeps the choice.
   */
  async setModel(sessionId: string, request: ModelSwitchRequest): Promise<ModelSwitchResult> {
    const live = this.mustGet(sessionId);
    const raw = typeof request.model === 'string' ? request.model.trim() : '';
    const toDefault = raw === 'auto' || raw === 'default';
    if (!toDefault && !codexModelFlag(raw)) return { status: 'rejected', model: raw, message: `Codex does not take "${raw.slice(0, 40)}" as a model.` };
    if (typeof request.effort === 'string' && !/^[a-z][a-z0-9_-]{0,15}$/.test(request.effort)) return { status: 'rejected', model: raw, message: 'That reasoning effort is not valid.' };
    const previousModel = live.model;
    const previousEffort = live.effort;
    live.model = toDefault ? undefined : raw;
    live.effort = request.effort === undefined ? previousEffort : request.effort === null ? undefined : request.effort;
    live.options = { ...live.options, model: live.model, reasoningEffort: live.effort as typeof live.options.reasoningEffort }; // shape checked above; Codex validates the value
    this.emit(sessionId, { type: 'model', cause: 'user', model: live.model ?? 'auto', ...(previousModel ? { previousModel } : {}), ...(live.effort ? { effort: live.effort } : {}), ...(previousEffort ? { previousEffort } : {}) });
    return { status: 'applied', model: live.model ?? 'auto', message: 'Applies from the next message.' };
  }

  async handoffSummary(sessionId: string): Promise<HandoffResult> {
    const live = this.sessions.get(sessionId);
    if (!live?.rpc || !live.threadId) throw new ShownError('Open the session first (send a message), then ask for a summary.');
    const res = await live.rpc.request('thread/fork', { threadId: live.threadId, ephemeral: true, excludeTurns: true, approvalPolicy: 'never', sandbox: 'read-only', ...(live.model ? { model: live.model } : {}) });
    const forkId = isObj(res) && isObj(res.thread) && typeof res.thread.id === 'string' ? res.thread.id : undefined;
    if (!forkId) throw new ShownError('Codex did not fork the conversation.');
    const forks = (live.forks ??= new Map());
    let timer: NodeJS.Timeout | undefined;
    const text = new Promise<string>((resolve) => {
      forks.set(forkId, { text: '', done: resolve });
      timer = setTimeout(() => resolve(forks.get(forkId)?.text ?? ''), 180_000);
    });
    try {
      await live.rpc.request('turn/start', { threadId: forkId, input: [{ type: 'text', text: HANDOFF_PROMPT }], approvalPolicy: 'never' });
      return { summary: cleanSummary(await text) };
    } finally {
      clearTimeout(timer);
      forks.delete(forkId);
      void live.rpc.request('thread/unsubscribe', { threadId: forkId }).catch(() => undefined);
    }
  }

  async interrupt(sessionId: string): Promise<void> {
    // spec 099 FR-050: Stop while `send` reopens the session for a goal: no goal is sent, and it does not wait for the new child
    const waiting = this.reopening.has(sessionId) ? this.parked.get(sessionId) : undefined;
    if (waiting) {
      waiting.auto.settings = undefined;
      waiting.stopped = true;
      return;
    }
    const live = this.sessions.get(sessionId);
    if (!live) return;
    live.interrupting = true;
    try {
      live.broker.denyPending();
      for (const [id, answer] of [...live.questions]) { this.skips.note(id, 'interrupt'); answer(null); } // FR-146: an open question is skipped
      for (const p of [...(live.plans?.values() ?? [])]) p({ kind: 'reject' }); // spec 066: Stop rejects an open plan
      live.planTurn = undefined;
      cancelElicitations(live.elicitations); // FR-151
      // spec 099 FR-050: Stop on Autopilot is the run's own stop order, and the session goes back to Allow all
      if (live.auto?.running) return await this.autopilotOff(live, 'stopped');
      if (live.auto?.on) await this.autopilotOff(live, 'stopped'); // no run, but a typed turn may be going: it stops below
      const turnId = live.turnId;
      if (!turnId) {
        // A turn is starting but its id is not known yet: remember the request and send it the moment the id arrives.
        if (live.turnStarting) live.pendingInterrupt = true;
        return;
      }
      await this.fireInterrupt(live, turnId);
    } finally {
      // Let the answers of the denied requests (which read this flag) go out first.
      await new Promise<void>((r) => setImmediate(r));
      live.interrupting = false;
    }
  }

  /** `turn/interrupt` for a known turn, then "Aborted" once (the mapper's own one for this turn is dropped). */
  private async fireInterrupt(live: Live, turnId: string): Promise<void> {
    live.pendingInterrupt = false;
    live.expectAborted = true;
    try {
      await live.rpc.request('turn/interrupt', { threadId: live.threadId, turnId });
    } catch {
      /* the turn ended on its own, or the child is gone */
    }
    // FR-139 (real, Codex 0.163): a command that already started keeps running after turn/interrupt; End session stops it
    const intent = live.runningCommands.size ? 'Aborted (a command that already started may still finish; End session stops it)' : 'Aborted';
    if (this.sessions.get(live.sid) === live) this.emit(live.sid, { type: 'status', status: 'idle', intent });
  }

  /** End the session: pending permissions are denied, the turn interrupted, the thread unsubscribed, the child closed. */
  /** FR-524: the empty threads this session had before its present one, once. */
  takeReplacedResumeIds(sessionId: string): string[] {
    const ids = this.replaced.get(sessionId) ?? [];
    this.replaced.delete(sessionId);
    return ids;
  }

  /** FR-143: the Codex thread behind a Durbar session, the id to remember for a resume after a restart (spec 006 FR-020). */
  resumeIdOf(sessionId: string): string | undefined {
    return this.sessions.get(sessionId)?.threadId ?? this.threadOf.get(sessionId);
  }

  /**
   * FR-144: change the permission mode of a running session. Durbar's own approvals follow at once; Codex's sandbox and approval
   * policy cannot change on a loaded thread, so the next message reopens the thread on a fresh child with the new settings.
   * A stricter mode during a running turn interrupts that turn, so nothing more runs under the looser mode.
   */
  /** Spec 087 FR-012: the Settings > Agent apps line (from the platform; Codex's own check runs at each start). */
  async sandboxHost(): Promise<SandboxHostView> {
    return codexSandboxHost(this.platform);
  }

  setPermMode(sessionId: string, mode: PermissionMode, opts: { clearGrants?: boolean; approvePending?: boolean } = {}): { pending: number } {
    const reopen = this.reopening.get(sessionId);
    if (reopen) reopen.mode = mode; // `send` reads it again before it opens the session
    const live = this.sessions.get(sessionId);
    if (!live) {
      const waiting = this.parked.get(sessionId);
      if (reopen && waiting && mode !== 'allow') waiting.auto.settings = undefined; // spec 099 FR-051, FR-002
      return { pending: 0 };
    }
    // spec 099 FR-051: main ends Autopilot first (T030); here too, so no path leaves it on outside Allow all (FR-002)
    if (mode !== 'allow' && (live.auto?.on || live.auto?.running)) void this.autopilotOff(live, 'stopped');
    const rank = (m: PermissionMode): number => ({ 'read-only': 0, ask: 1, allow: 2 })[m] ?? 0;
    live.broker.setMode(mode);
    live.wantMode = mode === live.mode ? undefined : mode;
    if (opts.clearGrants) live.broker.clearGrants();
    let pending = live.broker.pendingCount();
    if (pending) {
      if (opts.approvePending && mode !== 'read-only') pending -= live.broker.approvePending();
      else if (mode === 'read-only') pending -= live.broker.denyPendingByUser();
    }
    if (rank(mode) < rank(live.mode) && (live.turnId !== undefined || live.turnStarting)) void this.interrupt(sessionId);
    return { pending };
  }

  async stop(sessionId: string, silent = false): Promise<void> {
    const reopen = silent ? undefined : this.reopening.get(sessionId);
    if (reopen) reopen.ended = true; // End session during a reopen: it does not open again
    const starting = this.starting.get(sessionId);
    if (starting) {
      // Stop during start: the start closes its child and never registers; wait for that.
      starting.cancelled = true;
      await starting.done;
      return;
    }
    const live = this.sessions.get(sessionId);
    if (!live) return;
    this.sessions.delete(sessionId);
    if (!silent || !live.auto?.on) live.auto?.endQuietly(); // spec 099 FR-052; a mode relaunch keeps the settings for its next message
    live.stopping = true;
    live.muted = true;
    live.broker.stop();
    for (const [id, answer] of [...live.questions]) { this.skips.note(id, 'stop'); answer(null); } // FR-146
    cancelElicitations(live.elicitations); // FR-151
    for (const p of [...(live.plans?.values() ?? [])]) p({ kind: 'reject' }); // spec 066: End rejects an open plan
    // Let the denied requests' answers (wire `cancel`) go out before the interrupt and the close.
    await new Promise<void>((r) => setImmediate(r));
    if (!live.rpc.exited) {
      if (live.turnId) await live.rpc.request('turn/interrupt', { threadId: live.threadId, turnId: live.turnId }).catch(() => undefined);
      await live.rpc.request('thread/unsubscribe', { threadId: live.threadId }).catch(() => undefined);
    }
    live.rpc.close();
    const wait = (this.closeGraceMs ?? 2000) + (this.killGraceMs ?? 1000) + 500;
    let timer: NodeJS.Timeout | undefined;
    await Promise.race([live.exited, new Promise<void>((r) => (timer = setTimeout(r, wait)))]);
    if (timer) clearTimeout(timer);
    if (!silent) this.emit(sessionId, { type: 'status', status: 'stopped' });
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

  /** Stop every session and wait for every child. [KNOWN GAP] (T042): only the direct child is signalled. */
  async dispose(): Promise<void> {
    this.generation++; // starts in flight close their child and reject
    await Promise.allSettled([...this.inflight]);
    for (const id of [...this.sessions.keys()]) await this.stop(id);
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

  private fromMapper(live: Live, body: EventBody): void {
    if (live.muted) return;
    // FR-139: shell commands that are running now (Codex's turn/interrupt does not end one that already started)
    if (body.type === 'toolCall' && body.tool === 'shell' && typeof body.callId === 'string') {
      if (body.phase === 'start') live.runningCommands.add(body.callId);
      else if (body.phase !== 'update') live.runningCommands.delete(body.callId);
    }
    if (live.expectAborted && body.type === 'status' && body.status === 'idle' && body.intent === 'Aborted' && (body as { agentId?: string }).agentId === undefined) {
      live.expectAborted = false; // `interrupt` reports it itself, once
      return;
    }
    this.emit(live.sid, body);
    if (body.type === 'toolCall' && body.mcpAuth && body.mcpServer) {
      // FR-060: a sign-in challenge marks the server now (even when the list says connected), then one re-read at a time
      const prev = live.mcp.get(body.mcpServer);
      live.mcp.set(body.mcpServer, { ...(prev ?? { name: body.mcpServer }), status: 'needs-auth', errorClass: 'auth' });
      (live.mcpAuthSeen ??= new Set()).add(body.mcpServer);
      this.emitMcp(live);
      this.refreshMcpOnce(live);
    }
  }

  private onNotification(live: Live, method: string, params: unknown): void {
    // Spec 030 FR-034: a hand-off fork's events are collected here and never mapped to the chat
    const fork = isObj(params) && typeof params.threadId === 'string' ? live.forks?.get(params.threadId) : undefined;
    if (fork) {
      const item = isObj(params) && isObj(params.item) ? params.item : undefined;
      if (method === 'item/completed' && item && item.type === 'agentMessage' && typeof item.text === 'string') fork.text = item.text;
      else if (method === 'turn/completed') fork.done(fork.text);
      return;
    }
    // Spec 059 FR-011: the thread's name changed (our own rename, or the Codex CLI's /rename): the session's title
    if (method === 'thread/name/updated' && isObj(params) && params.threadId === live.threadId) {
      const title = cleanSessionTitle(params.threadName);
      if (title && this.sessions.get(live.sid) === live) this.emit(live.sid, { type: 'title', title });
      return;
    }
    // FR-147: a server's startup state, for this thread (or all threads)
    if (method === 'mcpServer/startupStatus/updated' && isObj(params) && typeof params.name === 'string' && (params.threadId == null || params.threadId === live.threadId)) {
      if (params.name.length > 64) return; // FR-164: a cut name could never be read back
      const name = params.name;
      const disabled = live.mcpOff.has(name);
      const err = typeof params.error === 'string' && params.error ? { error: params.error.slice(0, 300) } : {};
      const state = params.failureReason === 'reauthenticationRequired' ? 'needs-auth' : codexMcpState(params.status); // FR-060
      const auth = !disabled && state === 'needs-auth';
      const prev = live.mcp.get(name);
      const { errorClass: _drop, ...rest } = prev ?? { name };
      live.mcpAuthSeen?.delete(name); // the runtime's own status replaces a challenge mark
      live.mcp.set(name, { ...rest, name, status: disabled ? 'disabled' : state, ...(auth ? { errorClass: 'auth' as const } : {}), ...err });
      if (this.sessions.get(live.sid) === live) this.emitMcp(live);
      // FR-164: a server the last read did not ask about (config.toml unreadable, or added since) gets its own list item now
      if (live.mcpReadNames && !live.mcpReadNames.has(name) && !disabled && this.sessions.get(live.sid) === live) this.refreshMcpOnce(live);
      return;
    }
    this.autopilotNote(live, method, params);
    // Keep the running turn's id for interrupt and stop.
    if (isObj(params) && (params.threadId === undefined || params.threadId === live.threadId)) {
      const turn = isObj(params.turn) ? params.turn : undefined;
      if (method === 'turn/started' && turn && typeof turn.id === 'string') {
        this.unsaved.delete(live.threadId); // FR-523: started
        if (!live.doneTurns.includes(turn.id)) {
          live.turnId = turn.id;
          live.turnStarting = false;
          if (live.pendingInterrupt) void this.fireInterrupt(live, turn.id);
        }
      }
      else if (method === 'item/completed' && live.planTurn && isObj(params.item) && params.item.type === 'plan' && typeof params.item.text === 'string') {
        live.planTurn.text = cleanPlanText(params.item.text); // spec 066: the completed plan item is authoritative (not the deltas)
      }
      else if (method === 'turn/completed') {
        const plan = live.planTurn;
        live.planTurn = undefined;
        if (plan?.text) queueMicrotask(() => this.proposePlan(live, plan.text)); // after the turn's own idle status
        const done = turn && typeof turn.id === 'string' ? turn.id : live.turnId;
        if (done) live.doneTurns = [...live.doneTurns, done].slice(-32);
        live.turnId = undefined;
        live.turnStarting = false;
        live.pendingInterrupt = false;
      }
    }
    this.noteFileChange(live, method, params);
    live.mapper.map({ method, params });
  }

  /**
   * Spec 052 FR-172: keep the changes of each `fileChange` item while it runs (`item/started`, `item/fileChange/patchUpdated`), so an
   * approval that names only the item id can show the files and the diff; forget them on `item/completed`. At most 32 items.
   */
  private noteFileChange(live: Live, method: string, params: unknown): void {
    if (!isObj(params)) return;
    const item = isObj(params.item) ? params.item : undefined;
    const isFc = item?.type === 'fileChange' && typeof item.id === 'string' && item.id;
    if (method === 'item/completed' && isFc) {
      live.fileChanges?.delete(item.id as string);
      return;
    }
    let id: string | undefined;
    let changes: unknown;
    if (method === 'item/started' && isFc) {
      id = item.id as string;
      changes = item.changes;
    } else if (method === 'item/fileChange/patchUpdated' && typeof params.itemId === 'string' && params.itemId) {
      id = params.itemId;
      changes = params.changes;
    }
    if (!id) return;
    const list = codexFileChanges(changes);
    if (!list.length) return;
    const map = (live.fileChanges ??= new Map());
    map.delete(id);
    map.set(id, list);
    while (map.size > 32) map.delete(map.keys().next().value as string);
  }

  private makeBroker(live: Live): PermissionBroker {
    const broker = new PermissionBroker({
      roots: live.roots,
      mode: live.mode,
      blockedTools: () => mcpToolBlockList(live.options.disabledMcpTools), // spec 069 FR-063
      beforeWrite: (paths) => this.writeGuard?.(live.sid, paths) ?? Promise.resolve(), // spec 065 FR-001
      emit: (e: BrokerEvent) => {
        const sid = live.sid;
        switch (e.type) {
          case 'pending':
            return this.emit(sid, { type: 'status', status: 'needs-permission', intent: `Waiting for permission: ${e.permission.summary}`, permission: e.permission });
          case 'denied-policy':
            return this.emit(sid, { type: 'status', status: 'needs-permission', intent: `Denied (read-only mode): ${e.permission.summary}`, permission: e.permission });
          case 'resolved':
            this.emit(sid, { type: 'permission', permission: e.permission });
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
    broker.allowReadPaths(live.options.readOnlyFolders ?? [], 'in-memory'); // spec 116 FR-020: the profile (below) lets the sandbox read it; the broker tags the read
    return broker;
  }

  /** A server request (approval or question). Read-only is double-locked: the broker denies and `codexReply` declines. Never `acceptForSession`. */
  private async onServerRequest(live: Live, method: string, params: unknown): Promise<RequestOutcome> {
    if (method === 'item/tool/requestUserInput' || method === 'tool/requestUserInput') return this.askUser(live, params);
    // FR-148 (real, Codex 0.163): an MCP elicitation answers with {action, content}, not {decision}. A plain confirmation (no
    // fields, e.g. "allow this tool call?") goes through the approval below. FR-151: one with form fields, or a URL flow, goes to
    // the question card (an unsupported required field or a non-https URL is declined there, with the reason shown).
    const elicit = method === 'mcpServer/elicitation/request';
    if (elicit && codexElicitationHasFields(params)) {
      if (live.stopping) return { result: { action: 'cancel' } };
      const p = isObj(params) ? params : {};
      if (live.auto?.running) return { result: { ...declineElicitation((b) => this.emit(live.sid, b), `codex-e-${++live.anon}`, { message: p.message, schema: p.requestedSchema, mode: p.mode, url: p.url, source: p.serverName }) } }; // spec 099 FR-030
      const a = await runElicitation((b) => this.emit(live.sid, b), live.elicitations, `codex-e-${++live.anon}`, { message: p.message, schema: p.requestedSchema, mode: p.mode, url: p.url, source: p.serverName }, (m) => this.debug?.(`codex: ${m}`));
      return { result: { ...a } };
    }
    const itemId = isObj(params) && typeof params.itemId === 'string' && params.itemId ? params.itemId : undefined;
    const perm = codexPermission(method, params, itemId ? live.fileChanges?.get(itemId) : undefined);
    const toolCallId = itemId ?? `${method}#${++live.anon}`;
    const decision = await live.broker.request({
      kind: perm.kind,
      toolCallId,
      fullCommandText: perm.fullCommandText,
      fileName: perm.fileName,
      ...(perm.paths ? { paths: perm.paths } : {}),
      url: perm.url,
      toolName: perm.toolName,
      serverName: perm.serverName,
      // FR-172: the file change's diff with secrets masked (env values and key shapes), and its own card line
      ...(perm.kind === 'write' ? { cardSummary: perm.summary } : {}),
      ...(perm.sandboxNote ? { sandboxNote: perm.sandboxNote } : {}), // spec 087 FR-021: its own line on the card
      ...(perm.diff ? { diff: redact(perm.diff, { ...process.env, ...this.env }) } : {}),
    });
    const answer: DurbarAnswer = decision.kind === 'approve-once' ? 'approve' : live.stopping || live.interrupting ? 'stop' : 'deny';
    const reply = codexReply(answer, live.broker.getMode());
    if (reply.interruptTurn && !live.stopping && !live.interrupting && live.turnId && !live.rpc.exited) {
      void live.rpc.request('turn/interrupt', { threadId: live.threadId, turnId: live.turnId }).catch(() => undefined);
    }
    if (elicit) return { result: reply.decision === 'accept' ? { action: 'accept', content: {} } : { action: answer === 'stop' ? 'cancel' : 'decline' } };
    return { result: { decision: reply.decision } };
  }

  /** Why each skipped question was skipped (spec 052 FR-178). */
  private readonly skips = new SkipNotes();

  /**
   * FR-146: Codex asks the user (`item/tool/requestUserInput`). The questions go to the question card (spec 012 FR-128); the
   * answer goes back keyed by Codex's question id. Skip, Stop and End session answer with nothing. A secret question
   * (`isSecret`) is never shown or answered here: what is typed into the card lands in the chat.
   */
  private async askUser(live: Live, params: unknown): Promise<RequestOutcome> {
    const raw = isObj(params) && Array.isArray(params.questions) ? params.questions.filter((q) => isObj(q) && q.isSecret !== true) : [];
    const { asked, originals } = parseQuestionsWithOriginals({ questions: raw });
    const idOf = new Map<string, string>();
    asked.forEach((q, i) => {
      const src = raw.find((r) => isObj(r) && String(r.question) === originals[i]) as Record<string, unknown> | undefined;
      if (src && typeof src.id === 'string') idOf.set(q.question, src.id);
    });
    if (!asked.length || live.stopping) return { result: { answers: {} } };
    // spec 099 FR-030: on a run every question gets the fixed sentence at once (a secret one stays unanswered, above)
    if (live.auto?.running) {
      emitAutoAnswered((b) => this.emit(live.sid, b), `codex-q-${++live.anon}`, asked);
      const fixed: Record<string, { answers: string[] }> = {};
      for (const id of idOf.values()) fixed[id] = { answers: [AUTOPILOT_ANSWER] };
      return { result: { answers: fixed } };
    }
    const requestId = `codex-q-${++live.anon}`;
    const answers = await new Promise<Record<string, string> | null>((resolve) => {
      live.questions.set(requestId, resolve);
      this.emit(live.sid, { type: 'question', phase: 'asked', requestId, questions: asked });
      this.emit(live.sid, { type: 'status', status: 'needs-permission', intent: 'Waiting for your answer' });
    });
    live.questions.delete(requestId);
    const clean = answers ? cleanAnswers(asked, answers) : undefined;
    if (!clean) {
      const reason = this.skips.take(requestId);
      this.debug?.(`codex: question ${requestId} cancelled: ${reason}`); // spec 052 FR-178: a code, never the question or an answer
      this.emit(live.sid, { type: 'question', phase: 'cancelled', requestId, reason });
      return { result: { answers: {} } };
    }
    this.emit(live.sid, { type: 'question', phase: 'answered', requestId, answers: clean });
    this.emit(live.sid, { type: 'status', status: 'working', intent: 'Answered' });
    const out: Record<string, { answers: string[] }> = {};
    for (const [q, a] of Object.entries(clean)) {
      const id = idOf.get(q);
      if (id) out[id] = { answers: a.split(/,\s*/).filter(Boolean) };
    }
    return { result: { answers: out } };
  }

  /** Spec 019 T726: per folder, the last good `config/read` of this run. */
  private readonly lastConfigured = new Map<string, string[]>();
  /**
   * Spec 019 T726: the servers of Codex's own merged config for the folder a thread is about to start in, on its fresh child: the only proof that Codex
   * takes a switch for a name. When it cannot be read (an error, an answer of another shape, or none within the limit): the last good read of that
   * folder, else the user's list as main read it, and the chat's own switches.
   */
  private async configuredMcp(live: Live, cwd: string): Promise<string[]> {
    const names = await this.readConfigured(live, cwd);
    live.cfgNames = names ?? this.lastConfigured.get(cwd) ?? live.options.mcpFallback?.configured ?? []; // the status reads of this child go on with these: they do not wait for the same answer again
    return names ?? [...live.cfgNames, ...(live.options.mcpFallback?.chat ?? [])];
  }

  /** One `config/read` within the limit; undefined when it gives no usable answer. */
  private async readConfigured(live: Live, cwd: string): Promise<string[] | undefined> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<undefined>((r) => { timer = setTimeout(() => r(undefined), this.mcpContextLimitMs); });
    const read = live.rpc.request('config/read', { cwd, includeLayers: false }).then(codexConfigServers, () => undefined);
    const names = await Promise.race([read, expired]);
    clearTimeout(timer);
    if (names) this.lastConfigured.set(cwd, names);
    return names;
  }

  /**
   * Spec 012 FR-164: the names a status read asks about, one `mcpServerStatus/list` each. Codex 0.163.0 starts a short-lived copy of
   * every local server for a list without `serverName` (`real:` 2026-11-03, issue #1077), so the names come from: the servers Durbar
   * sent with the thread (the same filter as `codexMcpConfig`, so never a name Codex was not sent), the user's own servers from
   * `config/read` (starts nothing; `real:` it lists the `config.toml` servers, a disabled one too), the names Codex announced
   * (`mcpServer/startupStatus/updated`) and the built-in `codex_apps` (Codex lists nothing for a name it does not have). Names over
   * 64 characters are left out: a row's name is cut there, so it could never match.
   */
  private async mcpNames(live: Live, deadline?: Promise<'expired'>): Promise<string[] | 'expired'> {
    if (!live.cfgNames) {
      let names: string[] = [];
      try {
        const req = live.rpc.request('config/read', { cwd: live.threadCwd, includeLayers: false });
        const res = deadline ? await Promise.race([req, deadline]) : await req;
        if (res === 'expired') return 'expired';
        names = codexConfigServers(res) ?? [];
      } catch {
        /* an older Codex without config/read: the servers Durbar sent and the announced ones */
      }
      live.cfgNames = names;
    }
    return [...new Set([...live.mcpSent, ...live.cfgNames, ...live.mcp.keys(), 'codex_apps'])].filter((n) => n.length > 0 && n.length <= 64);
  }

  /**
   * Spec 012 FR-164, spec 069 FR-031: one server's `mcpServerStatus/list` item on the thread's own connection (it starts nothing; one
   * request, 0.163.0 honours `serverName`), or undefined when Codex does not list it. A request failure throws.
   */
  private async readMcpServer(live: { rpc?: { request(method: string, params: unknown): Promise<unknown> }; threadId?: string }, name: string, deadline?: Promise<'expired'>): Promise<unknown | 'expired'> {
    const req = live.rpc?.request('mcpServerStatus/list', { threadId: live.threadId, serverName: name, detail: 'toolsAndAuthOnly', limit: 100 });
    const res = deadline ? await Promise.race([req, deadline]) : await req;
    if (res === 'expired') return 'expired';
    const data: unknown[] = isObj(res) && Array.isArray(res.data) ? res.data : [];
    return data.find((x) => isObj(x) && x.name === name);
  }

  /**
   * FR-147, FR-164: the session's MCP servers, one `mcpServerStatus/list` with `serverName` each, under one time limit; a failure or the
   * limit leaves the list as it was. A name Codex does not list is dropped, unless Durbar sent it.
   */
  private async refreshMcp(live: Live): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<'expired'>((r) => { timer = setTimeout(() => r('expired'), this.mcpContextLimitMs); });
    try {
      const names = await this.mcpNames(live, expired);
      if (names === 'expired') return;
      live.mcpRead = true; // after the names are known: a first message reads again until then
      const read = new Set(names);
      live.mcpReadNames = read;
      const items: unknown[] = [];
      const gone: string[] = [];
      for (const name of names) {
        if (live.mcpOff.has(name)) continue; // switched off in Durbar: nothing to ask, it reads `disabled`
        const item = await this.readMcpServer(live, name, expired);
        if (item === 'expired') return;
        if (item !== undefined) items.push(item);
        else gone.push(name);
      }
      if (this.sessions.get(live.sid) !== live) return;
      const off = [...live.mcpOff]; // read after the reads: a switch made meanwhile counts
      const sent = new Set(Object.keys(codexMcpConfig(live.options.mcpServers, [], {})?.mcp_servers ?? {}));
      const next = new Map(live.mcp);
      for (const n of gone) if (!sent.has(n) && !off.includes(n)) next.delete(n); // announced and gone, or never there
      for (const n of off) if (read.has(n) && n !== 'codex_apps') next.set(n, { ...(next.get(n) ?? { name: n }), status: 'disabled' });
      for (const s of codexMcpServers(items, off)) next.set(s.name, s);
      if (!next.size && !live.mcp.size) return; // nothing to show, nothing to say
      live.mcp = next;
      for (const n of live.mcpAuthSeen ?? []) { // a re-read that still says connected does not clear a challenge seen in this session
        const s = live.mcp.get(n);
        if (s?.status === 'connected') live.mcp.set(n, { ...s, status: 'needs-auth', errorClass: 'auth' });
      }
      this.emitMcp(live);
    } catch {
      /* an older Codex without the method: no list */
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  /** One status read at a time per child (FR-060): a read asked for while one runs is not started. */
  private refreshMcpOnce(live: Live): void {
    if (live.mcpRefreshing) return;
    live.mcpRefreshing = true;
    void this.refreshMcp(live).finally(() => { live.mcpRefreshing = false; });
  }

  private emitMcp(live: Live): void {
    this.emit(live.sid, { type: 'mcp', servers: [...live.mcp.values()].map((s) => ({ ...s })) });
  }

  /** Spec 019 T726: what this child was told is off (main's list can name servers Codex takes no switch for). */
  mcpStartedOff(sessionId: string): string[] | undefined {
    const live = this.sessions.get(sessionId);
    return live && [...live.mcpStartedOff];
  }

  /** FR-147: switch one MCP server of the session; it applies with the next message (fresh child, same thread), like a mode. */
  async setMcpEnabled(sessionId: string, name: string, enabled: boolean): Promise<void> {
    const live = this.mustGet(sessionId);
    const off = new Set(live.options.disabledMcpServers ?? []);
    if (enabled) off.delete(name);
    else off.add(name);
    const fb = live.options.mcpFallback;
    const chat = [...(fb?.chat ?? []).filter((n) => n !== name), ...(enabled ? [] : [name])];
    live.options = { ...live.options, disabledMcpServers: [...off], mcpFallback: { configured: fb?.configured ?? [], chat } };
    if (enabled) live.mcpOff.delete(name);
    else live.mcpOff.add(name);
    if (live.auto?.running) live.relaunchAfterRun = true; // spec 099
    else live.relaunch = true;
    live.mcpAuthSeen?.delete(name);
    const cur = live.mcp.get(name) ?? { name, status: 'pending' };
    live.mcp.set(name, { ...cur, status: enabled ? 'pending' : 'disabled' });
    this.emitMcp(live);
  }

  /** Spec 069 FR-031: one server's tools from `mcpServerStatus/list` (the thread's own connection); `toolsError` is the failure. */
  async listMcpTools(sessionId: string, name: string): Promise<McpToolInfo[]> {
    const live = this.sessions.get(sessionId);
    if (!live || !live.rpc || !live.threadId) throw new ShownError('This session is not running. Send a message to start it.');
    const srv = await this.readMcpServer(live, name);
    if (isObj(srv)) {
      if (typeof srv.toolsError === 'string' && srv.toolsError) throw new ShownError(srv.toolsError);
      return normMcpTools(srv.tools);
    }
    throw new ShownError(`${name} is not running in this session.`);
  }

  /**
   * Spec 100 FR-001, FR-004: every server's tools on this thread's connection, estimated here; the schemas stay in this call and are dropped
   * with it. One read per session at a time, with one limit over all its reads: a second ask joins the read, none starts beside it.
   */
  mcpContext(sessionId: string): Promise<McpContextReport> {
    const live = this.sessions.get(sessionId);
    if (!live || !live.rpc || !live.threadId) return Promise.resolve({ servers: [], failed: true });
    const running = this.mcpContextReads.get(sessionId);
    if (running) return running;
    const read = this.readMcpContext(live).finally(() => this.mcpContextReads.delete(sessionId));
    this.mcpContextReads.set(sessionId, read);
    return read;
  }

  private async readMcpContext(live: Live | { rpc?: { request(method: string, params: unknown): Promise<unknown> }; threadId?: string }, given?: readonly string[]): Promise<McpContextReport> {
    const limit = this.mcpContextLimitMs;
    const all: unknown[] = [];
    let timer: ReturnType<typeof setTimeout> | undefined;
    const expired = new Promise<'expired'>((r) => { timer = setTimeout(() => r('expired'), limit); });
    try {
      // FR-164: one read per server, with `serverName` (a list without it starts a copy of every local server)
      const known = given ?? await this.mcpNames(live as Live, expired);
      if (known === 'expired') return { servers: [], failed: true };
      const off = 'mcpOff' in live ? [...live.mcpOff] : [];
      for (const name of known.filter((n) => !off.includes(n))) {
        const srv = await this.readMcpServer(live, name, expired);
        if (srv === 'expired') return { servers: [], failed: true };
        if (srv !== undefined) all.push(srv);
      }
    } catch {
      return { servers: [], failed: true };
    } finally {
      if (timer) clearTimeout(timer);
    }
    return codexMcpContext(all);
  }

  answerQuestion(sessionId: string, requestId: string, answers: Record<string, string> | null): void {
    const w = this.sessions.get(sessionId)?.questions.get(requestId);
    if (w && answers === null) this.skips.note(requestId, 'user');
    w?.(answers);
  }

  /** FR-151: the user's answer to an MCP elicitation (main checked it against the fields). */
  answerElicitation(sessionId: string, requestId: string, answer: ElicitAnswer): void {
    answerElicitation(this.sessions.get(sessionId)?.elicitations, requestId, answer);
  }

  /** The child exited. Not caused by `stop`: the session is over and says so (FR-097). */
  private onExit(live: Live, code: number | null, signal: NodeJS.Signals | null): void {
    if (live.stopping || !live.rpc) return; // `stop`, or a child that was closed during start (a failed handshake, the Allow all retry)
    // spec 099 FR-040, FR-054: a run ends with error; its clear finds the child gone, and the session ends and says so
    if (live.auto?.running) return void live.auto.finish('error');
    live.muted = true;
    const registered = this.sessions.get(live.sid) === live;
    if (registered) this.sessions.delete(live.sid);
    live.broker.stop();
    const tail = live.rpc?.stderrTail() ?? [];
    this.debug?.(`codex exited (code ${String(code)}, signal ${String(signal)}, stderr ${tail.length} line${tail.length === 1 ? '' : 's'})`); // spec 120 FR-445: never the stderr text
    if (registered) {
      this.emit(live.sid, { type: 'status', status: 'error', intent: `Codex stopped unexpectedly (exit ${code ?? signal ?? 'unknown'})` });
    }
  }
}

/** FR-523: Codex's answer for a thread it has neither loaded nor stored (`read:` 0.163.0). */
function isNotFound(e: unknown): boolean {
  return isRpcError(e) && /thread not loaded|no rollout found/i.test((e as Error).message);
}

function isRpcError(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as { kind?: string }).kind === 'rpc';
}

export const CODEX_DESCRIPTOR: AdapterDescriptor = {
  id: CODEX_ID,
  displayName: CODEX_NAME,
  installHint: CODEX_BINARY.installHint,
  capabilities: CODEX_CAPABILITIES,
  create: () => new CodexAdapter(),
};
