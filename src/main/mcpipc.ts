/** IPC for the Copilot CLI MCP list (global, read live), the per-folder MCP extras and the per-agent MCP switches (specs 019, 020). The renderer never receives a secret value or a file path. */
import type { OrgMcpServer, OrgVerdict } from '../shared/orgpolicy';
import { safeStorage } from 'electron';
import { fromAppFrame as fromApp, ipcHandle } from './ipcguard';
import * as path from 'path';
import type { SavedMcpOff } from './mcpsavedoff';
import type { AgentInfo, AgentMcpReply, GlobalApp, McpContextView, McpFolderState, McpState } from '../shared/api';
import type { McpServerStatus } from '../adapters/types';
import { setMcpOp } from './agentops';
import type { AdapterRouter } from '../adapters/router';
import type { McpServerSpec } from '../shared/mcp';
import type { DevEnv } from './devhooks';
import { BUILTIN_SERVERS, cliServers, cliServersWithValues, copilotDir, readCandidates } from './mcpfiles';
import type { McpCliValues } from './mcpfiles';
import { envIsSet, tokenEntryOfExtra, tokenEntryOfSpec } from './mcptoken';
import type { TokenEntry } from './mcptoken';
import { applyFolderImport, MAX_IMPORT_FOLDERS, previewFolderImport } from './mcpimport';
import { codexReferencedValues, codexServer, copilotListValues, createHeldReader, listedValues, mcpSecretValues, tooMuchText } from './heldvalues';
import { claudeOffKey, mergeSessionServers, offOf, sessionDisabled, startableNames } from './mcpglobal';
import { agentMcpReply, mcpRefreshOp, mcpRestartOp } from './mcpsession';
import { McpCallTracker } from './mcpcall';
import { classifyMcpCall, isCheckUnauthorized } from '../shared/mcpcall';
import { McpSignInRefresher, signInKey } from './mcpsigninrefresh';
import type { SignInRefreshPush, SignInTimers } from './mcpsigninrefresh';
import type { McpRestartResult } from '../shared/api';
import { mcpToolsOp } from './mcptoolsop';
import { cleanName, McpContextTracker, serverKey } from './mcpcontextop';
import type { McpCostStore } from './mcpcosts';
import { McpSignInStore, SignInPoller, mcpCancelSignInOp, mcpOpenSignInOp, mcpSignInOp, serverUrlFor } from './mcpsignin';
import { McpStore } from './mcpstore';
import { mcpHealthUpdate } from '../shared/mcphealth';
import type { McpHealthMark } from '../shared/mcphealth';
import type { SecretCodec } from './mcpstore';
import { ownGet } from '../shared/guards';

/**
 * OS-protected secret storage. On Linux Electron may fall back to a hard-coded key ("basic_text"): that is not protection,
 * so it counts as unavailable and secrets stay in memory only.
 *
 * macOS (spec 019 FR-023): `isEncryptionAvailable()` reads the Keychain item `agent-durbar Safe Storage` to answer (`read:` Chromium
 * `os_crypt_mac`), which can show a Keychain prompt just for opening Settings. Every Mac has a login Keychain, so it is not asked:
 * a refused or failing Keychain shows up as a failed encrypt/decrypt, which `McpStore` handles (values stay in memory or show as missing).
 */
export const safeStorageCodec: SecretCodec = {
  available: () => {
    try {
      if (process.platform === 'darwin') return true;
      if (!safeStorage.isEncryptionAvailable()) return false;
      const ss = safeStorage as unknown as { getSelectedStorageBackend?: () => string };
      if (process.platform === 'linux' && typeof ss.getSelectedStorageBackend === 'function') {
        const b = ss.getSelectedStorageBackend();
        return b !== 'basic_text' && b !== 'unknown';
      }
      return true;
    } catch {
      return false;
    }
  },
  encrypt: (plain) => safeStorage.encryptString(plain).toString('base64'),
  decrypt: (blob) => safeStorage.decryptString(Buffer.from(blob, 'base64')),
};

/** The folder/workspace an agent belongs to: the key of the saved folder list and of the MCP extras. */
const keyOf = (a: AgentInfo): string => a.workspaceFile ?? a.cwd;
const nameOfKey = (key: string): string => path.basename(key).replace(/\.code-workspace$/i, '') || key;

/** Who a session start is for, when its agent is not in the office yet (a new session, or one resumed from Previous sessions: then `sessionId`). */
export interface McpStart { agent: AgentInfo; sessionId?: string; /** The agent app of this start (the draft has no id the router knows yet). */ app?: string; /** The folder's accepted `.mcp.json` servers this start passes too, given the names already taken (spec 019 T726). */ folderServers?(taken: ReadonlySet<string>): Record<string, McpServerSpec> }

/** Spec 120 T560 slice 5 (review round 2): the values of one folder and agent app that never need the vault. */
interface Kept {
  /** The agents of this folder and app at the last look, and the starts whose agent is not in the office yet. */
  ids: Set<string>;
  starts: number;
  /** When its last agent was first missed. */
  gone?: number;
  /** The Copilot CLI list's values (spec 069 FR-070), apart: notes and search ask for these alone while the vault is locked. */
  copilot: Set<string>;
  values: Set<string>;
  /** A list of it was too long to be read for the parts of its values (`tooMuchText`): its chats' texts fail closed. */
  tooLong?: boolean;
}
const KEEP_MS = 60_000;

export function registerMcpIpc(deps: {
  store: () => McpStore;
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'onEvent' | 'forAgent'>;
  dev: DevEnv;
  /** Spec 069 FR-009: servers of the agent app's own user list that Durbar passes itself (Claude Code), values included (main only). `app`: the agent app, for a start whose agent is not in the office yet. */
  globalFor?(agentId: string, app?: string): Record<string, McpServerSpec>;
  /** Spec 069 FR-011: the names of each agent app's user list, read now. */
  globalNames?(): Partial<Record<GlobalApp, string[]>>;
  /** Spec 058 FR-185: the addresses of Codex's own `config.toml` servers (the values-free view), for the "different site" line of a Codex agent. */
  codexServers?(): Record<string, { url?: string }>;
  /** Spec 058 FR-489 (issue #1638): the token fields of one Codex `config.toml` entry (`bearer_token_env_var`, `env_http_headers`, `http_headers`), main only. */
  codexEntry?(name: string): TokenEntry | undefined;
  /** Review round 1 (spec 120 T560 slice 5): every entry of Codex's `config.toml` as written, values included (main only), for the values of the variables they name. */
  codexEntries?(): Array<Record<string, unknown>>;
  /**
   * Spec 058 (2026-11-14 delta): where one chat's switched-off server NAMES are kept across closing the chat and an app restart
   * (main: the folder store, keyed by the folder and the session's resume id). Names only.
   */
  savedOff?: SavedMcpOff;
  /** The agent app of an agent (`copilot`, `claude`, `codex`, ...). */
  appOf?(agentId: string): string | undefined;
  /** Spec 058 FR-232: whether a variable is set (not empty) in Durbar's own environment (presence only); default `process.env`. Tests inject it. */
  envSet?(name: string): boolean;
  /** Spec 052 activity log row for an MCP restart (spec 058 FR-021). */
  log?(a: AgentInfo, action: string): void;
  /** Spec 058 FR-229 (issue #1229): starts (resumes) a chat's session the way a send does, without a message: the Sign in of an idle chat. */
  ensureLive?(a: AgentInfo): Promise<void>;
  /** Spec 058 FR-065: opens a sign-in page in the system browser (main's `shell.openExternal`); only called after the user's click. */
  openUrl?(url: string): Promise<void>;
  /** The clock of the sign-in store's 10-minute limit, and the timers of its 3-second poll (tests). */
  now?(): number;
  timers?: import('./mcpsignin').PollTimers;
  /** Spec 076 FR-202/FR-203 (issue #602): why the agent app's own organization policy blocks a server or a tool of this agent, or undefined. */
  orgMcp?(agentId: string, s: OrgMcpServer): Promise<OrgVerdict | undefined>;
  /** The same from the last read, for the often repainted list (never waits). */
  orgMcpNow?(agentId: string, s: OrgMcpServer): OrgVerdict | undefined;
  orgTool?(agentId: string, server: string, tool: string): Promise<OrgVerdict | undefined>;
  /** Where `agents:mcpTools` finds `../renderer/mdplain.js` (spec 120 T560 slice 4; tests: the source tree); the built tree by default. */
  rendererBase?: string;
  /** Spec 100 FR-003: new MCP figures for the window. */
  pushContext?(id: string, view: McpContextView): void;
  /** Spec 100 FR-004, FR-012: the last figures, in their own file: never in the store that holds the user's servers and secrets. */
  costs?(): McpCostStore | undefined;
  /** Spec 100 FR-012: the names of one agent app's own user list, or undefined when that list could not be read. */
  globalList?(app: GlobalApp): string[] | undefined;
  /** Spec 058 FR-205..FR-215: the automatic sign-in refresh (missing: it never runs). */
  signInRefresh?: {
    /** Monotonic clock (`performance.now()`), never the wall clock. */
    now(): number;
    /** The Settings switch (FR-213). */
    on(): boolean;
    platform: string;
    /** Main's own busy state of the chat (a turn runs or waits for the person; spec 041), not the window's Thinking. */
    busy(agentId: string): boolean;
    push(p: SignInRefreshPush): void;
    waitMs?: number;
    timers?: SignInTimers;
    allowReadOnly?: boolean;
    /** Spec 058 FR-218, FR-219: the renewal timings (tests inject them). */
    failCooldownMs?: number;
    /** Spec 058 FR-218: Durbar's own spending limit or the agent app's usage limit holds this chat (main's agentState `onBreak`). */
    limited?(agentId: string): boolean;
    /** Spec 058 FR-218: send the agent the one automatic note (main shows it in the chat and sends it through the adapter). */
    nudge?(agentId: string, name: string): Promise<void>;
    /** Spec 058 FR-227: Settings > Diagnostics (off by default). */
    diagnostics?(): boolean;
    /** Spec 058 FR-223, FR-225: the check's times (tests inject them). */
    checkFreshMs?: number;
    checkTimeoutMs?: number;
  };
}): { optionsFor(agentId: string, start?: McpStart): { mcpServers: Record<string, McpServerSpec>; disabledMcpServers: string[]; disabledMcpTools?: Record<string, string[]>; mcpKnownServers?: string[] }; secretValuesFor(agentId: string): string[]; shownValuesFor(agentId: string): string[]; maskValuesFor(agentId: string): string[]; appValuesFor(agentId: string): string[]; copilotValuesFor(agentId: string): string[]; lockedFor(agentId: string, strict?: boolean): boolean; restorable(agentId: string): boolean; noteFolderSetup(agent: AgentInfo, app: string | undefined, servers: Record<string, McpServerSpec> | undefined): void; epochOf(id: string): number; signInRefresh: McpSignInRefresher; hidesEvent(e: { type: string; requestId?: unknown }): boolean; noteSession(agentId: string): void; noteStarted(id: string, draft: AgentInfo): void } {
  const { agents, router, dev } = deps;
  const store = deps.store;
  /** Per agent id: servers the user switched off for that agent (names; saved per session through `savedOff`, spec 058 2026-11-14 delta). */
  const off = new Map<string, Set<string>>();
  const hydrated = new Set<string>();
  /** Spec 058 (2026-11-14 delta): this chat's saved switches are read once per run, the first time anything asks; every read below goes through here. */
  const offSet = (id: string): Set<string> | undefined => {
    if (!hydrated.has(id)) {
      const a = agents.get(id);
      if (!a) return off.get(id);
      hydrated.add(id);
      let names: string[] = [];
      try { names = deps.savedOff?.read(a) ?? []; } catch { names = []; }
      if (names.length) off.set(id, new Set([...(off.get(id) ?? []), ...names]));
    }
    return off.get(id);
  };
  const saveOff = (id: string): void => {
    const a = agents.get(id);
    if (a) try { deps.savedOff?.write(a, [...(off.get(id) ?? [])]); } catch { /* the switch still holds for this run */ }
  };
  /** Latest MCP state the runtime reported per session. */
  const live = new Map<string, McpServerStatus[]>();
  /**
   * Spec 120 T560 slice 5 (review rounds 1 and 2), spec 069 FR-070: per folder and agent app (an app's servers never got another app's values), in main memory only, every value
   * that never needs the vault: what the starts of this run sent, and what the agent app reads itself (the Copilot CLI list, Claude Code's user list, Codex's entries), read at
   * each start and on every call. A server that runs on can echo a value that was rotated or removed since, or that a half-written file no longer shows. Not per agent: a new
   * session has no id while it starts. An entry goes a minute after its last agent was missed, never while a start is in flight (a start that failed keeps it for the run).
   */
  const kept = new Map<string, Kept>();
  const keptKey = (folderKey: string, app: string | undefined): string => `${folderKey}\u0000${app ?? ''}`;
  const keptFor = (folderKey: string, app: string | undefined): Kept => {
    const now = (deps.now ?? Date.now)();
    const here = new Map<string, Set<string>>();
    for (const x of agents.values()) { const k = keptKey(keyOf(x), deps.appOf?.(x.id)); here.set(k, (here.get(k) ?? new Set<string>()).add(x.id)); }
    for (const [k, s] of kept) {
      const ids = here.get(k) ?? new Set<string>();
      for (const id of ids) if (!s.ids.has(id) && s.starts > 0) s.starts--; // the agent of a start arrived
      s.ids = ids;
      if (ids.size || s.starts) s.gone = undefined;
      else if (now - (s.gone ??= now) > KEEP_MS) kept.delete(k);
    }
    const key = keptKey(folderKey, app);
    const s = kept.get(key) ?? { ids: here.get(key) ?? new Set<string>(), starts: 0, copilot: new Set<string>(), values: new Set<string>() };
    kept.set(key, s);
    return s;
  };
  const addAll = (to: Set<string>, values: readonly string[]): void => { for (const v of values) to.add(v); };
  /** The names of the last read of the Copilot CLI list, for `lockedFor` (asked right after the values, so it needs no read of its own). */
  let lastCliNames: string[] = [];
  type CliRead = ReturnType<typeof cliServersWithValues>;
  const readCli = (): CliRead => { const c = cliWithValues(); lastCliNames = c.servers.map((x) => x.name); return c; };
  const tryCli = (): CliRead | undefined => { try { return readCli(); } catch { return undefined; } }; // the values kept from earlier reads still count
  /** FR-070: the Copilot CLI list's values join only a Copilot agent's (an unknown app: too); the others' servers never got them. */
  const keepCopilot = (s: Kept, app: string | undefined, c: CliRead | undefined): void => { if (app === undefined || app === 'copilot') { s.tooLong ||= tooMuchText(c?.values ?? []); addAll(s.copilot, copilotListValues(c?.values ?? [])); } };
  /** Reads the lists the agent app reads itself, keeps their values and gives all that is kept. Never the vault, never the folder store. */
  const keepApp = (id: string, a: AgentInfo, app: string | undefined, c: CliRead | undefined): Kept => {
    const s = keptFor(keyOf(a), app);
    keepCopilot(s, app, c);
    // Spec 069 FR-009: all of the user list, also one a folder extra shadows (hiding more is safe); a list that cannot be read now loses nothing that was kept
    try { const user = deps.globalFor?.(id, app); s.tooLong ||= tooMuchText(Object.values(user ?? {})); addAll(s.values, mcpSecretValues(user)); } catch { /* kept */ }
    if (app === undefined || app === 'codex') try { const own = deps.codexEntries?.() ?? []; s.tooLong ||= tooMuchText(own.map(codexServer)); if (!s.tooLong) addAll(s.values, own.flatMap((x) => codexReferencedValues(x))); } catch { /* kept */ }
    return s;
  };
  const longestFirst = (...sets: Iterable<string>[]): string[] => [...new Set(sets.flatMap((x) => [...x]))].sort((x, y) => y.length - x.length);
  /** Every value of this agent that never needs the vault. */
  const appValuesFor = (agentId: string): string[] => {
    const a = agents.get(agentId);
    if (!a) return [];
    const s = keepApp(agentId, a, deps.appOf?.(agentId), tryCli());
    return longestFirst(s.copilot, s.values);
  };
  /** The folder's accepted `.mcp.json` servers (`folderSetupStart`), which a start sends too: a file of the project, so by the rule of what is used as a credential (`listedValues`). */
  const noteFolderSetup = (agent: AgentInfo, app: string | undefined, servers: Record<string, McpServerSpec> | undefined): void => {
    const s = keptFor(keyOf(agent), app);
    s.tooLong ||= tooMuchText(Object.values(servers ?? {}));
    addAll(s.values, listedValues(Object.values(servers ?? {})));
  };
  /** Reads the vault when an extra this start passes waits in it (once per run). Only a start or the person's switch asks, never a hide path. */
  const openVault = (a: AgentInfo, off: readonly string[], reserved: readonly string[]): void => {
    try { if (store().hasLockedFor(keyOf(a), { off, reserved })) store().forSession(keyOf(a), off, reserved); } catch { /* the hide paths then fail closed (`lockedFor`) */ }
  };
  /** Session ids this run resumed an earlier run's chat under (Previous sessions, or a restored chat). */
  const resumed = new Set<string>();
  /** Review of PR 2424, round 5: a resumed chat whose adapter does not say it loads only what Durbar gives it (`resumeLoadsOnlyGivenMcp`) could run a server with a value nobody could read. */
  const mayRestore = (agentId: string, folderKey: string): boolean => resumed.has(agentId) && router.forAgent(agentId)?.capabilities?.resumeLoadsOnlyGivenMcp !== true && store().hasUnread(folderKey);
  const restorable = (agentId: string): boolean => { const a = agents.get(agentId); return !!a && mayRestore(agentId, keyOf(a)); };
  const lockedFor = (agentId: string, strict = false): boolean => {
    const a = agents.get(agentId);
    return !!a && (kept.get(keptKey(keyOf(a), deps.appOf?.(agentId)))?.tooLong === true || (strict ? store().hasLockedFor(keyOf(a)) : store().hasLockedFor(keyOf(a), { off: offSet(agentId) ?? [], reserved: lastCliNames }) || mayRestore(agentId, keyOf(a))));
  };
  /** A start counter per agent id: a restart reads the agent app's lists again, so the reader's cache is not served across one. */
  const epoch = new Map<string, number>();
  const bump = (id: string): void => { epoch.set(id, (epoch.get(id) ?? 0) + 1); };
  /**
   * The secret values one session's texts are hidden with: the values that never need the vault (`appValuesFor`) and its folder's extras, which can unlock it. The folder's store
   * is NOT guarded: when it cannot be read this throws, and every caller fails closed (T560 slice 5, review round 1: no shape mask is left to cover for a short list). FR-070
   * (issue #1639): the Copilot CLI list is read once per call; when that read fails the extras are asked with no reserved names.
   */
  const secretValuesFor = (agentId: string): string[] => {
    const a = agents.get(agentId);
    if (!a) return [];
    const c = tryCli();
    const s = keepApp(agentId, a, deps.appOf?.(agentId), c);
    return longestFirst(mcpSecretValues(store().forSession(keyOf(a), offSet(agentId) ?? [], (c?.servers ?? []).map((x) => x.name)).mcpServers), s.copilot, s.values);
  };
  /** For every text the window gets from a handler (row errors, tool list, context names, the ops' errors): `secretValuesFor`, but it throws while the chat's live texts are closed (`lockedFor`: too much text to check, or a vault that stays untried). */
  const shownValuesFor = (agentId: string): string[] => {
    const v = secretValuesFor(agentId);
    if (lockedFor(agentId)) throw new Error('a value of this folder could not be read');
    return v;
  };
  /** Review round 2 (R6): for the two masks that must not lose an event or a note (the arguments' step, notes): when the store cannot be read, the values that never need it. */
  const maskValuesFor = (agentId: string): string[] => { try { return secretValuesFor(agentId); } catch { return appValuesFor(agentId); } };
  /** FR-070 (second review of #1650): a Copilot agent's Copilot CLI list values on their own, never the folder store: for notes and search while the vault would prompt. */
  const copilotValuesFor = (agentId: string): string[] => {
    const a = agents.get(agentId);
    if (!a) return [];
    const app = deps.appOf?.(agentId);
    const s = keptFor(keyOf(a), app);
    keepCopilot(s, app, tryCli());
    return longestFirst(s.copilot);
  };
  /** Spec 058 FR-092: per session, when each server's state started and whether a failure came after Running (dropped when it stops). */
  const health = new Map<string, Map<string, McpHealthMark>>();
  /** Spec 058 FR-065: the sign-in pages the agent apps handed back, in memory only (never logged, never written), for at most 10 minutes. */
  const signIns = new McpSignInStore(deps.now ?? Date.now, deps.openUrl ?? (async () => { throw new Error('no browser'); }));
  /** FR-064 (real 2026-10-23): while a sign-in page is open, read the agent app's server list again every 5 s (at most 10 minutes) and when the window regains focus. */
  const poller = new SignInPoller(signIns, (id, name) => {
    const ad = router.forAgent(id);
    return ad && ad.isLive(id) ? ad.refreshMcpStatus?.(id, name) : undefined;
  }, deps.timers ?? { set: (fn, ms) => setInterval(fn, ms), clear: (h) => clearInterval(h as ReturnType<typeof setInterval>) });
  signIns.hooks = { opened: (a, n) => poller.start(a, n), dropped: (a, n) => poller.stop(a, n) };
  /**
   * FR-176: after Cancel or the time limit, a browser step the user still finishes is picked up by the agent app, but no page is held, so
   * nothing polls. For 5 minutes after an attempt, the dialog opening or the window regaining focus reads the list once for that session
   * (one read in flight per agent; a failing read changes nothing).
   */
  const rechecking = new Set<string>();
  const recheck = (id: string): void => {
    const names = signIns.recent(id);
    const ad = router.forAgent(id);
    if (!names.length || rechecking.has(id) || !ad?.isLive(id) || typeof ad.refreshMcpStatus !== 'function') return;
    rechecking.add(id);
    void Promise.resolve()
      .then(() => ad.refreshMcpStatus?.(id, names[0]))
      .catch(() => undefined)
      .finally(() => rechecking.delete(id));
  };
  /** Spec 058 FR-187: the class of each server's last failed tool call (a word only; the text is classified and dropped here). */
  const calls = new McpCallTracker();
  /** Spec 058 FR-207: how many `mcp` reports each session sent (a reconnect's result is read from a report that came after it). */
  const reports = new Map<string, number>();
  /** Spec 058 FR-215: elicitation requests main declined during an automatic reconnect (never shown to the window). */
  const hidden = new Set<string>();
  /**
   * Spec 058 FR-205..FR-215: the automatic sign-in refresh. Built from this module's own maps (the chat's last report, its off list, the
   * open sign-ins, the restarts, the call classes and the organization verdicts) and the existing per-server restart; no vendor here.
   */
  const policyOf = (agentId: string, name: string): boolean => {
    if (calls.get(agentId, name) === 'policy') return true;
    try {
      return deps.orgMcpNow?.(agentId, serverDefOf(agentId, name))?.refuse === true;
    } catch {
      return false;
    }
  };
  /** Spec 058 FR-218: a built-in server of the agent app is never renewed. */
  const isBuiltin = (agentId: string, name: string): boolean => {
    try {
      return cli().servers.some((v) => v.name === name && v.origin === 'builtin');
    } catch {
      return false;
    }
  };
  /** Spec 058 FR-218: a folder extra with a header of Durbar's own (a static bearer) is not an OAuth sign-in; names only, never a value. */
  const hasStaticHeader = (agentId: string, name: string): boolean => {
    const a = agents.get(agentId);
    try {
      const v = a ? store().list(keyOf(a)).find((x) => x.name === name) : undefined;
      return !!v && Array.isArray(v.headers) && v.headers.length > 0;
    } catch {
      return false;
    }
  };
  const rd = deps.signInRefresh;
  const refresher = new McpSignInRefresher({
    now: rd ? () => rd.now() : () => 0,
    on: rd ? () => rd.on() : () => false,
    platform: rd?.platform ?? process.platform,
    allowReadOnly: rd?.allowReadOnly,
    waitMs: rd?.waitMs,
    timers: rd?.timers,
    wall: deps.now ?? Date.now, // spec 058 FR-221: only for "Renewed 12:40" on the row
    failCooldownMs: rd?.failCooldownMs,
    nudge: rd?.nudge,
    diagnostics: rd?.diagnostics, // spec 058 FR-227
    checkFreshMs: rd?.checkFreshMs,
    checkTimeoutMs: rd?.checkTimeoutMs,
    // spec 058 FR-223, FR-225 (issue #1205): one real round-trip (`listMcpTools`: its FR-163 guard refuses a server that is not connected); only a fixed outcome
    // leaves here, never the text
    check: async (agentId, name) => {
      const ad = router.forAgent(agentId);
      if (!ad || typeof ad.listMcpTools !== 'function' || ad.capabilities.mcpTools !== true) return 'error';
      try {
        await ad.listMcpTools(agentId, name);
        return 'ok';
      } catch (err) {
        return isCheckUnauthorized(err instanceof Error ? err.message : String(err)) ? 'unauthorized' : 'error'; // FR-066: read, not shown; the narrow signal, not the wide word (FR-225)
      }
    },
    view: (agentId) => {
      const a = agents.get(agentId);
      const ad = a ? router.forAgent(a.id) : undefined;
      if (!a || !ad || !rd) return undefined;
      const offNow = offFor(a.id);
      return {
        adapterId: ad.id,
        takesPart: typeof ad.restartMcpServer === 'function' && ad.capabilities.mcpSignInReconnect === true,
        renewable: ad.capabilities.mcpBackgroundRenew === true, // spec 058 FR-218
        canCheck: typeof ad.listMcpTools === 'function' && ad.capabilities.mcpTools === true, // spec 058 FR-223
        limited: rd.limited?.(a.id) === true,
        live: ad.isLive(a.id),
        busy: rd.busy(a.id),
        readOnly: a.permMode === 'read-only',
        // FR-207 (`real:` 2026-11-03, Copilot, Linux): under an OS sandbox that covers the app's MCP servers the reconnect renewed nothing,
        // so there only the sign-in line shows; a sandbox in any state but off counts (fail closed)
        ...(a.sandbox && a.sandbox.state !== 'off' && Array.isArray(a.sandbox.covers) && a.sandbox.covers.includes('mcp') ? { renews: false } : {}),
        servers: () => (live.get(a.id) ?? []).map((x) => {
          const url = serverUrlOf(a.id, x.name);
          // the transport the app reported; else (`real:` 2026-11-03, Copilot's `list` names no transport) http when Durbar knows the
          // server by an http(s) address (a folder extra, a list Durbar passes, the Copilot CLI list); unknown = not remote (FR-206)
          const transport = x.transport ?? (typeof url === 'string' && /^https?:\/\//i.test(url) ? 'http' : undefined);
          return {
          name: x.name,
          status: x.status,
          ...(transport ? { transport } : {}),
          key: signInKey(ad.id, x.name, url ?? `folder:${keyOf(a)}`), // spec 058 FR-210: a server known by no address is told apart by its folder, so same-name servers of two folders are not one
          ...(offNow.has(x.name) ? { off: true } : {}),
          ...(signIns.has(a.id, x.name) || signIns.starting(a.id, x.name) ? { signInOpen: true } : {}), // a sign-in under way (a reservation) counts as open: Sign in again must not meet a renewal
          ...(restarting.has(`${a.id}\0${x.name}`) ? { restarting: true } : {}),
          ...(policyOf(a.id, x.name) ? { policy: true } : {}),
          ...(isBuiltin(a.id, x.name) ? { builtin: true } : {}),
          ...(hasStaticHeader(a.id, x.name) ? { staticAuth: true } : {}),
          };
        }),
      };
    },
    reconnect: async (agentId, name) => {
      const before = reports.get(agentId) ?? 0;
      const r = await mcpRestartOp(restartDeps, restarting, agentId, name, { auto: true });
      return { ...r, fresh: (reports.get(agentId) ?? 0) !== before };
    },
    after: (agentId, name, error) => {
      const st = (live.get(agentId) ?? []).find((x) => x.name === name);
      return { status: st?.status, errorClass: st?.errorClass, policy: classifyMcpCall(error) === 'policy' || policyOf(agentId, name) };
    },
    push: (p) => rd?.push(p),
    log: (agentId, line) => {
      const a = agents.get(agentId);
      if (a) deps.log?.(a, line);
    },
  });
  /** Spec 100: what each session's MCP tool definitions take in its window (FR-003, FR-004). */
  const contexts = new McpContextTracker({
    agents,
    router,
    secrets: shownValuesFor,
    live: (id) => live.get(id) ?? [],
    off: (id) => offSet(id) ?? new Set<string>(),
    push: (id, view) => deps.pushContext?.(id, view),
    persist: (id, servers, at) => {
      const app = deps.appOf?.(id);
      if (!app) return;
      const list = deps.globalList?.(app as GlobalApp);
      deps.costs?.()?.set(app, servers, at, (s) => {
        if (!list) return null;
        const raw = list.find((n) => serverKey(n) === s.key);
        if (raw === undefined) return undefined;
        // the mark is compared with lists cleaned without session values: a name holding one is not marked, so that value is never written (its figure stays until the cap)
        const plain = cleanName(raw, []);
        return cleanName(raw, () => shownValuesFor(id)) === plain ? plain : undefined;
      });
    },
    now: deps.now,
  });
  router.onEvent((e) => {
    calls.onEvent(e);
    // spec 058 FR-218: the calls to each MCP server that run now (a renewal waits for another one), then a failed call of class `auth` (the
    // same class the row's word comes from) is renewed at once
    if (e.type === 'toolCall' && e.mcpServer && typeof e.callId === 'string') {
      if (e.phase === 'start') refresher.noteCall(e.sessionId, e.mcpServer, e.callId, 'start');
      else if (e.phase === 'complete') {
        refresher.noteCall(e.sessionId, e.mcpServer, e.callId, 'ok'); // a success also re-arms the note
        const ca = agents.get(e.sessionId), cad = router.forAgent(e.sessionId);
        if (ca && cad) refresher.clearKey(signInKeyOf(ca.id, cad.id, e.mcpServer)); // spec 058 FR-229: a call that worked: this server's sign-in is good (this key only, not a same-name server of another folder)
      }
      else if (e.phase === 'failed') refresher.noteCall(e.sessionId, e.mcpServer, e.callId, 'end');
    }
    if (e.type === 'toolCall' && e.phase === 'failed' && e.mcpServer && calls.get(e.sessionId, e.mcpServer) === 'auth') refresher.noteFailure(e.sessionId, e.mcpServer);
    if (e.type === 'mcp') {
      live.set(e.sessionId, e.servers);
      noteCodexServers(e.sessionId, e.servers);
      reports.set(e.sessionId, (reports.get(e.sessionId) ?? 0) + 1); // spec 058 FR-207: a report after a reconnect is a fresh one
      calls.onServers(e.sessionId, e.servers); // FR-188: a server that came back to connected drops its call class
      health.set(e.sessionId, mcpHealthUpdate(health.get(e.sessionId), e.servers, Date.now()));
      signIns.onServers(e.sessionId, e.servers); // connected: the sign-in is finished
      refresher.noteServers(e.sessionId, e.servers); // spec 058 FR-218: a server that was connected and now needs a sign-in is a failure (second trigger)
    } else if (e.type === 'status' && e.status === 'stopped') {
      live.delete(e.sessionId);
      reports.delete(e.sessionId);
      health.delete(e.sessionId);
      signIns.dropAgent(e.sessionId); // End session, Restart session (it ends the session first), a failed reconnect
      refresher.dropChat(e.sessionId); // spec 058 FR-222
    }
    // spec 058 FR-205: the chat's last response ended (the turn-end signal the scheduler also reads)
    if (e.type === 'status' && !e.agentId && (e.status === 'idle' || e.status === 'error' || e.status === 'stopped')) refresher.turnEnded(e.sessionId);
    // spec 058 FR-215: an elicitation from a server under Durbar's automatic reconnect, while no turn runs, is declined (no card unasked)
    if (e.type === 'question' && e.phase === 'asked' && e.elicitation && !e.agentId) {
      const src = e.elicitation.source;
      const rd = deps.signInRefresh;
      if (typeof src === 'string' && rd && refresher.underAuto(e.sessionId, src) && !rd.busy(e.sessionId)) {
        try {
          router.forAgent(e.sessionId)?.answerElicitation?.(e.sessionId, e.requestId, { action: 'decline' });
        } catch {
          /* the request ends with the reconnect anyway */
        }
        refresher.noteDeclined(e.sessionId, src);
        if (hidden.size >= 200) hidden.delete(hidden.values().next().value as string); // bounded
        hidden.add(e.requestId);
      }
    }
    contexts.onEvent(e); // after `live` is current
  });

  /** The Copilot CLI list is read again on every call, so edits of the file show up the next time a screen opens. */
  const cli = () => cliServers(copilotDir(dev), new Set(store().ambientDisabled()));
  /**
   * Spec 069 FR-070: the same read with the values (main only: for `secretValuesFor`'s masking, never for a reply or a log line). No
   * Settings off-list (no store read): the names do not depend on it, and every server's values count.
   */
  const cliWithValues = () => cliServersWithValues(copilotDir(dev), new Set());
  const cliNames = (): string[] => cli().servers.map((x) => x.name);
  /** A folder key is only accepted when an agent of that folder exists (the renderer cannot invent keys). */
  const knownKey = (key: unknown): key is string => typeof key === 'string' && !!key && [...agents.values()].some((a) => keyOf(a) === key);

  const state = (): McpState => {
    const r = cli();
    return { cli: r.servers, file: r.file, secretsPersist: store().secretsPersist };
  };
  const folderState = (key: string): McpFolderState => {
    const s = store();
    const names = cliNames();
    return {
      ok: true,
      key,
      name: nameOfKey(key),
      servers: s.list(key),
      secretsPersist: s.secretsPersist,
      skipped: s.forSession(key, [], names).skipped,
      cliNames: names,
    };
  };
  const bad = { ok: false, error: 'Unknown folder.' } as const;
  /** The folders behind a key (a workspace has several), taken from the agents in the office, never from the renderer. */
  const dirsOf = (key: string): string[] => {
    const out: string[] = [];
    for (const a of agents.values()) if (keyOf(a) === key) for (const d of a.folders?.length ? a.folders : [a.cwd]) if (d && !out.includes(d)) out.push(d);
    return out.slice(0, MAX_IMPORT_FOLDERS);
  };

  ipcHandle('mcp:state', () => state());
  /** Names of every saved folder's extras, nothing else (spec 024 FR-016). No arguments; names that equal a CLI/built-in server are left out. */
  ipcHandle('mcp:extraNames', () => ({ ok: true, names: store().extraNames(cliNames()) }));
  ipcHandle('mcp:setCli', (_e, name: unknown, enabled: unknown) => {
    if (typeof name !== 'string' || !name || name.length > 64) return { ok: false };
    store().setAmbientDisabled(name, enabled !== true);
    refresher.clearPending(undefined, name); // spec 058 FR-221: a waiting failure mark is no longer wanted
    refresher.clearBlock(undefined, name); // spec 058 FR-210: a switch change
    return { ok: true };
  });
  ipcHandle('mcp:folderState', (_e, key: unknown): McpFolderState | { ok: false; error: string } => (knownKey(key) ? folderState(key) : bad));
  ipcHandle('mcp:upsert', (_e, key: unknown, input: unknown, originalName: unknown) => {
    if (!knownKey(key)) return bad;
    try {
      return store().upsert(key, input, typeof originalName === 'string' ? originalName : undefined, cliNames());
    } catch {
      return { ok: false, error: 'Could not save the server list.' };
    }
  });
  ipcHandle('mcp:remove', (_e, key: unknown, name: unknown) => {
    const ok = knownKey(key) && typeof name === 'string' && store().remove(key, name);
    if (ok && !store().extraNames([]).includes(name as string)) deps.costs?.()?.forget(cleanName(name as string, [])); // spec 100 FR-012
    return { ok };
  });
  ipcHandle('mcp:setEnabled', (_e, key: unknown, name: unknown, enabled: unknown, trustAck: unknown) =>
    knownKey(key) && typeof name === 'string' ? store().setEnabled(key, name, enabled === true, trustAck === true) : { ok: false, error: 'Unknown server.' });
  /** Per-folder import from `.vscode/mcp.json` (spec 020 FR-020): preview, then apply the ticked ids. Read-only for the file; imported servers arrive off and untrusted. */
  ipcHandle('mcp:importPreview', (_e, key: unknown) => {
    if (!knownKey(key)) return { ...bad, label: '.vscode/mcp.json', files: [], items: [], digest: '', skipped: 0 };
    return previewFolderImport(dirsOf(key), store().list(key), cliNames());
  });
  ipcHandle('mcp:importApply', (_e, key: unknown, ids: unknown, digest: unknown) => {
    if (!knownKey(key)) return { ...bad, imported: [], failed: [] };
    if (!Array.isArray(ids) || typeof digest !== 'string') return { ok: false, error: 'Nothing selected.', imported: [], failed: [] };
    try {
      return applyFolderImport(store(), key, dirsOf(key), ids as string[], digest, cliNames());
    } catch {
      return { ok: false, error: 'Could not save the server list.', imported: [], failed: [] };
    }
  });

  /** Spec 058 FR-078: what Agent Durbar passed as disabled at the last session start, and what the user switched since: a runtime `disabled` for these is ours, not the agent app's. */
  const launched = new Map<string, Set<string>>();
  const touched = new Map<string, Set<string>>();
  /**
   * Spec 019 T726: which servers Codex has itself. `codexOwn`: per folder, the names its Codex chats reported in this run (a project's and a plugin's
   * servers are in no list Durbar reads), without those that got there through Durbar or `config.toml`. `codexStarts`: per chat, what its last start knew:
   * `not` = the names it passed and the ones `config.toml` listed since; `asked` = the servers this chat asked to switch on.
   */
  interface CodexStart { folder: string; not: Set<string>; asked: Set<string> }
  const codexOwn = new Map<string, Set<string>>();
  const codexStarts = new Map<string, CodexStart>();
  let codexListed: string[] = [];
  /** The names `config.toml` lists; while it cannot be read, the ones last read in this run. */
  const codexConfig = (): string[] => {
    try { codexListed = deps.globalList?.('codex') ?? codexListed; } catch { /* the last ones */ }
    return codexListed;
  };
  const noteCodexServers = (id: string, servers: ReadonlyArray<{ name: string; status: string }>): void => {
    const st = codexStarts.get(id);
    if (!st) return; // another app's chat
    for (const n of codexConfig()) st.not.add(n);
    const own = codexOwn.get(st.folder) ?? new Set<string>();
    for (const x of servers) {
      // the adapter says these two itself when a server is switched here: no proof that Codex has it
      if (x.status === 'disabled' || (x.status === 'pending' && st.asked.has(x.name))) continue;
      if (!st.not.has(x.name) && own.size < 200) own.add(x.name);
    }
    codexOwn.set(st.folder, own);
  };
  /** Issue #2423: what a draft's start sent as off, until its id is known (keyed by the draft itself, so two starts at once never mix). */
  const pending = new WeakMap<AgentInfo, { off: Set<string>; codex?: CodexStart }>();
  /** What a start sent, filed under its agent's id. */
  const fileStart = (id: string, s: { off: Set<string>; codex?: CodexStart }): void => {
    launched.set(id, s.off);
    touched.delete(id);
    if (s.codex) codexStarts.set(id, s.codex);
    else codexStarts.delete(id);
    bump(id);
  };
  ipcHandle('agents:mcp', (_e, id: unknown, focus?: unknown): AgentMcpReply => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    if (!a) return { ok: false, servers: [], live: false };
    if (focus === true) {
      poller.kick(a.id); // only the window regaining focus or the dialog opening asks for this (a repaint after an `mcp` event must not, or each read would trigger the next)
      recheck(a.id);
    }
    const s = store();
    const dis = new Set(s.ambientDisabled());
    // Spec 069 FR-009/FR-011: each agent app's own list. Copilot loads the Copilot CLI list itself; Durbar passes Claude Code's list to
    // Claude sessions; Codex reports its own list as the session runs (runtime rows).
    const gn = deps.globalNames?.() ?? {};
    const all = cli().servers;
    const reply = agentMcpReply({
      a,
      ad: router.forAgent(a.id),
      live: live.get(a.id) ?? [],
      off: offSet(a.id) ?? new Set<string>(),
      secrets: () => shownValuesFor(a.id), // a getter: when it throws the reply's errors are the neutral sentence
      cli: all,
      extras: s.list(keyOf(a)),
      ambientDisabled: dis,
      launchedOff: launched.get(a.id),
      switchedHere: touched.get(a.id),
      app: deps.appOf?.(a.id),
      claudeList: (gn.claude ?? []).map((n) => ({ name: n, enabled: !dis.has(claudeOffKey(n)) })),
      toolsOff: s.toolsOffFor(keyOf(a)),
      health: health.get(a.id),
      lastCall: (n) => calls.get(a.id, n),
      lastCallForbidden: (n) => calls.forbidden(a.id, n), // spec 058 FR-490
      signIn: (n) => signIns.view(a.id, n),
      renewedAt: (n) => refresher.renewedAt(a.id, n), // spec 058 FR-221
      signInBlocked: (n) => signInBlockedOf(a.id, n), // spec 058 FR-229
      checkUnknown: (n) => refresher.checkUnknown(a.id, n), // spec 058 FR-225
      serverUrl: (n) => serverUrlOf(a.id, n),
      orgBlocked: deps.orgMcpNow ? (n) => deps.orgMcpNow?.(a.id, serverDefOf(a.id, n)) : undefined,
      global: gn,
      builtin: new Set(all.filter((x) => x.origin === 'builtin').map((x) => x.name)),
      tokenEntry: (n) => tokenEntryOf(a.id, n), // spec 058 FR-232
      envSet: deps.envSet ?? envIsSet(),
    });
    return { ...reply, servers: reply.servers.map((x) => ({ ...x, costKey: serverKey(x.name) })) }; // spec 100: a row finds its figure whatever masking did to the shown name
  });
  /** Spec 058 FR-190: read the agent app's whole server list again (the dialog opening, Refresh); one read at a time per agent. */
  const refreshing = new Map<string, Promise<void>>();
  const lastRead = new Map<string, number>();
  ipcHandle('agents:mcpRefresh', (e, id: unknown, manual?: unknown) => (fromApp(e) ? mcpRefreshOp({ agents, router, lastRead, now: deps.now }, refreshing, id, manual) : { ok: false, supported: false, error: 'invalid request' }));
  /** Spec 058 FR-021, FR-209: restart one server of this agent's running session; one at a time per server, a second caller shares it. */
  const restarting = new Map<string, Promise<McpRestartResult>>();
  const offFor = (k: string): Set<string> => new Set([...(offSet(k) ?? []), ...store().ambientDisabled(), ...offOf('claude', store().ambientDisabled())]);
  const restartDeps = { agents, router, live: (k: string) => live.get(k) ?? [], off: offFor, secrets: shownValuesFor, log: deps.log };
  ipcHandle('agents:mcpRestart', async (_e, id: unknown, name: unknown) => {
    if (typeof id === 'string' && typeof name === 'string') refresher.clearPending(id, name); // spec 058 FR-221: the person's own action wins over a waiting mark
    const r = await mcpRestartOp(restartDeps, restarting, id, name);
    // FR-210: the person's own Restart lets automatic reconnects try this server again
    const ad = typeof id === 'string' ? router.forAgent(id) : undefined;
    if (r.ok && ad && typeof name === 'string') refresher.clearBlock(ad.id, name);
    return r;
  });
  /** Spec 058 FR-229: Durbar's renewal record of this server (the same key the renewal wrote it under). */
  const signInKeyOf = (agentId: string, adapterId: string, name: string): string => {
    const a = agents.get(agentId);
    return signInKey(adapterId, name, serverUrlOf(agentId, name) ?? (a ? `folder:${keyOf(a)}` : undefined));
  };
  const signInBlockedOf = (agentId: string, name: string): boolean => {
    const a = agents.get(agentId), ad = router.forAgent(agentId);
    return !!a && !!ad && refresher.isBlocked(ad.id, name, serverUrlOf(agentId, name) ?? `folder:${keyOf(a)}`);
  };
  /** Spec 058 FR-075/FR-185: the server's own address, for the "different site" line, from the lists this agent's app uses (`serverUrlFor`). */
  const serverUrlOf = (agentId: string, name: string): string | undefined => {
    const a = agents.get(agentId);
    if (!a) return undefined;
    try {
      return serverUrlFor(deps.appOf?.(agentId), name, { extras: () => store().list(keyOf(a)), copilot: () => cli().servers, claude: () => deps.globalFor?.(agentId) ?? {}, codex: () => deps.codexServers?.() ?? {} });
    } catch {
      return undefined;
    }
  };
  /**
   * Spec 058 FR-232 (issue #1621): the entry of a server in the lists this agent's app uses, in `serverUrlFor`'s order (this folder's
   * extra, then the Copilot CLI list for Copilot, Durbar's Claude Code list for Claude Code; Codex: its own `config.toml`, FR-489). Read only for a failed
   * row with a 403; the values stay in main.
   */
  const tokenEntryOf = (agentId: string, name: string): TokenEntry | undefined => {
    const a = agents.get(agentId);
    if (!a) return undefined;
    try {
      const extra = store().list(keyOf(a)).find((v) => v.name === name);
      if (extra) return tokenEntryOfExtra(extra);
      const app = deps.appOf?.(agentId);
      if (app === 'copilot') return tokenEntryOfSpec(readCandidates(path.join(copilotDir(dev), 'mcp-config.json'))?.candidates.find((c) => c.originalName === name));
      if (app === 'claude') {
        const g = deps.globalFor?.(agentId) ?? {};
        return Object.prototype.hasOwnProperty.call(g, name) ? tokenEntryOfSpec(g[name]) : undefined;
      }
      if (app === 'codex') return deps.codexEntry?.(name);
      return undefined;
    } catch {
      return undefined;
    }
  };
  /**
   * Spec 076 FR-200 (issue #602): what Durbar knows of a server of this agent, for the organization's command and URL rules: this
   * folder's extra, the user list Durbar passes, then (Copilot sessions only: it loads that list itself) the Copilot CLI list.
   */
  const serverDefOf = (agentId: string, name: string): OrgMcpServer => {
    const a = agents.get(agentId);
    const app = deps.appOf?.(agentId);
    try {
      const all = cli().servers;
      const builtin = all.some((v) => v.name === name && v.origin === 'builtin');
      const def: { command?: string; args?: readonly string[]; url?: string } | undefined =
        (a ? store().list(keyOf(a)).find((v) => v.name === name) : undefined) ?? ownGet(deps.globalFor?.(agentId), name) ?? (app === 'claude' || app === 'codex' ? undefined : all.find((v) => v.name === name));
      return { name, ...(def?.command ? { command: def.command, args: def.args ?? [] } : {}), ...(def?.url ? { url: def.url } : {}), ...(builtin ? { builtin: true } : {}) };
    } catch {
      return { name };
    }
  };
  /** Spec 058 FR-065: Sign in, Open sign-in page, Cancel. Window only; main holds the address, the window gets the host. */
  ipcHandle('agents:mcpSignIn', async (e, id: unknown, name: unknown, again?: unknown) => {
    if (!fromApp(e)) return { ok: false, error: 'invalid request' };
    if (typeof id === 'string' && typeof name === 'string') refresher.clearPending(id, name); // spec 058 FR-221
    const r = await mcpSignInOp({ agents, router, live: (k) => live.get(k) ?? [], secrets: shownValuesFor, serverUrl: serverUrlOf, blocked: (aid, n) => signInBlockedOf(aid, n), off: (aid, n) => offSet(aid)?.has(n) === true, orgRefused: (aid, n) => { try { return deps.orgMcpNow?.(aid, serverDefOf(aid, n))?.refuse === true; } catch { return false; } }, ensureLive: deps.ensureLive, settle: (aid, n) => Promise.all([refresher.quiesce(aid, n), restarting.get(`${aid}\0${n}`)?.then(() => undefined, () => undefined)]).then(() => undefined) }, signIns, id, name, again);
    // FR-210: the person signs in: automatic reconnects may try this server again
    const ad = typeof id === 'string' ? router.forAgent(id) : undefined;
    if (r.ok && ad && typeof name === 'string') refresher.clearBlock(ad.id, name);
    return r;
  });
  ipcHandle('agents:mcpOpenSignIn', (e, id: unknown, name: unknown, host: unknown) => (fromApp(e) ? mcpOpenSignInOp(signIns, agents, id, name, host) : { ok: false, error: 'invalid request' }));
  ipcHandle('agents:mcpCancelSignIn', (e, id: unknown, name: unknown) => (fromApp(e) ? mcpCancelSignInOp({ agents, router }, signIns, id, name) : { ok: false, error: 'invalid request' }));
  /** Spec 069 FR-061: the tools turned off for one server in this agent's folder (applies to new sessions and after Restart session). */
  ipcHandle('agents:setMcpToolsOff', (_e, id: unknown, name: unknown, off: unknown) => {
    const a = typeof id === 'string' ? agents.get(id) : undefined;
    if (!a) return { ok: false, error: 'Unknown agent.' };
    return store().setToolsOff(keyOf(a), name as string, off);
  });
  /** Spec 069 FR-032: the tools of one server of this agent's running session, as sent with held values hidden, cut (spec 120 T560 slice 4). */
  ipcHandle('agents:mcpTools', (_e, id: unknown, name: unknown) => mcpToolsOp({ agents, router, secrets: shownValuesFor, orgTool: deps.orgTool, baseDir: deps.rendererBase }, id, name));
  /** Spec 100 FR-003: the last figures; `open` asks first, at most once a minute. Names and numbers only (FR-040). */
  ipcHandle('agents:mcpContext', (_e, id: unknown, open: unknown) => contexts.get(id, open));
  /** Spec 100 FR-012: the last figures per agent app, for Settings. */
  ipcHandle('mcp:costs', () => {
    const c = deps.costs?.();
    if (!c) return { ok: false, costs: {} };
    // FR-012: a figure of a server its app's own list no longer has goes; a list that could not be read proves nothing
    const lists: Record<string, string[]> = {};
    for (const app of ['copilot', 'claude', 'codex'] as const) {
      const l = deps.globalList?.(app);
      if (l) lists[app] = l.map((n) => cleanName(n, []));
    }
    c.prune(lists);
    return { ok: true, costs: c.all() };
  });
  ipcHandle('agents:setMcp', async (_e, id: unknown, name: unknown, enabled: unknown) => {
    if (typeof id === 'string' && typeof name === 'string') refresher.clearPending(id, name); // spec 058 FR-221
    if (typeof id === 'string') offSet(id); // the saved switches first, so this one adds to them
    if (enabled === true && typeof id === 'string' && typeof name === 'string') codexStarts.get(id)?.asked.add(name); // before the adapter answers with `pending`
    const r = await setMcpOp({ agents, router, wsKey: keyOf, orgMcpRefusal: async (a, n) => { const v = await deps.orgMcp?.(a.id, serverDefOf(a.id, n)); return v?.refuse ? `${v.why}: it cannot be switched on.` : undefined; } }, off, id, name, enabled);
    if (r.ok && typeof id === 'string') {
      saveOff(id);
      bump(id); // the reader's entry says whether an extra this chat passes is locked
      const a = agents.get(id);
      if (enabled === true && a && router.forAgent(id)?.isLive(id)) openVault(a, [...(offSet(id) ?? [])], lastCliNames); // review round 2: the window asked for the rows then, which read the vault
    }
    if (r.ok && typeof id === 'string' && typeof name === 'string') { const t = touched.get(id) ?? new Set<string>(); t.add(name); touched.set(id, t); }
    const ad = typeof id === 'string' ? router.forAgent(id) : undefined;
    if (r.ok && ad && typeof name === 'string') refresher.clearBlock(ad.id, name); // spec 058 FR-210: a switch change
    return r;
  });

  return {
    /** Spec 058 (2026-11-14 delta): a message went out; keep the chat's switches under its session id as it is now (a Codex thread id exists only after the first message). */
    noteSession(agentId: string) {
      if (offSet(agentId)?.size) saveOff(agentId);
    },
    secretValuesFor,
    shownValuesFor,
    maskValuesFor,
    appValuesFor,
    lockedFor,
    restorable,
    noteFolderSetup,
    epochOf: (id: string): number => epoch.get(id) ?? 0,
    copilotValuesFor,
    signInRefresh: refresher,
    /** Spec 058 FR-215: an elicitation main declined during an automatic reconnect is not passed to the window. */
    hidesEvent(e) {
      if (e.type !== 'question' || typeof e.requestId !== 'string' || !hidden.has(e.requestId)) return false;
      if ((e as { phase?: unknown }).phase !== 'asked') hidden.delete(e.requestId); // its answer or cancel ends it (review of #1080, item 7)
      return true;
    },
    /**
     * Issue #2423: one path for a restart and for the first start of a draft (a new session or a resume from Previous sessions, whose agent is not in the office yet and whose
     * id is not known until the app has started). Nothing is stored under an id here for a draft: `noteStarted` files the start under the id the app gave.
     */
    optionsFor(agentId: string, start?: McpStart) {
      if (start?.sessionId) resumed.add(start.sessionId); // only a resume names a session
      const known = agents.get(agentId);
      const a = known ?? start?.agent;
      if (!a) return { mcpServers: {}, disabledMcpServers: [...(offSet(agentId) ?? [])] };
      let offNow: Set<string>;
      if (known) offNow = offSet(agentId) ?? new Set<string>();
      else {
        // the saved switches are read under the session id it resumes; no chat of this run holds any yet
        let saved: string[] = [];
        if (start?.sessionId) try { saved = deps.savedOff?.readFor(a, start.sessionId) ?? []; } catch { saved = []; }
        offNow = new Set(saved);
      }
      const app = known ? deps.appOf?.(agentId) : start?.app ?? a.adapterId;
      // Only this agent's own folder's extras are passed (spec 020 FR-012).
      const c = readCli();
      const keep = keepApp(agentId, a, app, c); // FR-070: the values this session starts with are kept for the run
      if (!known) keep.starts++; // its agent arrives once the app has started (`keptFor` counts it in then)
      const r = store().forSession(keyOf(a), offNow, c.servers.map((x) => x.name));
      // Spec 069 FR-009: the agent app's own user list that Durbar passes itself (Claude Code); a folder extra of the same name wins.
      const toolsOff = store().toolsOffFor(keyOf(a)); // spec 069 FR-061/FR-062
      const passed = mergeSessionServers(deps.globalFor?.(agentId, app) ?? {}, r.mcpServers, offNow);
      keep.tooLong ||= tooMuchText(Object.values(passed));
      for (const v of mcpSecretValues(passed)) keep.values.add(v); // review round 1: what this start really sends, kept for the run
      const all = { ...passed, ...start?.folderServers?.(new Set(Object.keys(passed))) };
      const names = startableNames(all);
      const config = app === 'codex' ? codexConfig() : [];
      const has = app === 'codex' ? [...new Set([...config, ...(codexOwn.get(keyOf(a)) ?? [])])] : undefined; // what Codex has itself
      const codex = has && { folder: keyOf(a), not: new Set([...names, ...config]), asked: new Set<string>() };
      const extras = new Set(store().list(keyOf(a)).map((x) => x.name));
      const disabledMcpServers = sessionDisabled(app, r.disabledMcpServers, offNow, extras, new Set([...names, ...(has ?? [])]));
      if (known) fileStart(agentId, { off: new Set(disabledMcpServers), codex });
      else pending.set(a, { off: new Set(disabledMcpServers), codex });
      return {
        mcpServers: all,
        disabledMcpServers,
        ...(Object.keys(toolsOff).length ? { disabledMcpTools: toolsOff } : {}),
        ...(has ? { mcpKnownServers: has } : {}),
      };
    },
    /** Issue #2423: the draft's start went through and the app gave it `id`: what that start sent is now this agent's "launched with". */
    noteStarted(id: string, draft: AgentInfo) {
      const sent = pending.get(draft);
      pending.delete(draft);
      if (sent) fileStart(id, sent);
    },
  };
}

/** Spec 120 T560 slice 5: the reader every hide path of main uses (`createHeldReader`), wired to the store and the values above; one function for main and its test. */
export function heldReaderFor(d: { agents: ReadonlyMap<string, AgentInfo>; store(): McpStore | undefined; mcp: Pick<ReturnType<typeof registerMcpIpc>, 'secretValuesFor' | 'appValuesFor' | 'lockedFor' | 'restorable' | 'epochOf'>; now?(): number }): ReturnType<typeof createHeldReader> {
  return createHeldReader({
    agentIds: () => d.agents.keys(),
    folderKeyOf: (id) => { const a = d.agents.get(id); return a ? keyOf(a) : undefined; },
    knownSecretValues: (k) => d.store()?.knownSecretValues(k) ?? [],
    noPrompt: () => d.store()?.noPrompt() === true,
    secretValuesFor: d.mcp.secretValuesFor,
    appValuesFor: d.mcp.appValuesFor,
    revision: () => d.store()?.revision ?? 0,
    epochOf: d.mcp.epochOf,
    lockedFor: d.mcp.lockedFor,
    restorable: d.mcp.restorable,
    now: d.now,
  });
}

export { BUILTIN_SERVERS };
