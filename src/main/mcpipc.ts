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
import { codexReferencedValues, copilotListValues, mcpSecretValues } from './heldvalues';
import { claudeOffKey, mergeSessionServers, offOf } from './mcpglobal';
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

export function registerMcpIpc(deps: {
  store: () => McpStore;
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'onEvent' | 'forAgent'>;
  dev: DevEnv;
  /** Spec 069 FR-009: servers of the agent app's own user list that Durbar passes itself (Claude Code), values included (main only). */
  globalFor?(agentId: string): Record<string, McpServerSpec>;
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
}): { optionsFor(agentId: string, resume?: { agent: AgentInfo; sessionId: string }): { mcpServers: Record<string, McpServerSpec>; disabledMcpServers: string[]; disabledMcpTools?: Record<string, string[]> }; secretValuesFor(agentId: string): string[]; startedValuesFor(agentId: string): string[]; noteSent(folderKey: string, app: string | undefined, servers: Record<string, McpServerSpec> | undefined): void; epochOf(id: string): number; copilotValuesFor(agentId: string): string[]; globalValuesFor(agentId: string): string[]; signInRefresh: McpSignInRefresher; hidesEvent(e: { type: string; requestId?: unknown }): boolean; noteSession(agentId: string): void } {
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
   * Spec 069 FR-070: per Copilot agent, every Copilot CLI list value read for it this run (at its session start and on every mask call),
   * so a value the user rotated or removed, or a half-written file, does not drop one the running server may still echo. Main memory only.
   */
  const copilotSeen = new Map<string, Set<string>>();
  /** FR-070: the Copilot CLI list's values join only a Copilot agent's list (an unknown app: masked too); the others' servers never got them. */
  const copilotApp = (agentId: string): boolean => { const app = deps.appOf?.(agentId); return app === undefined || app === 'copilot'; };
  const keepCopilotValues = (agentId: string, c: { values: McpCliValues[] } | undefined): string[] => {
    if (!copilotApp(agentId)) return [];
    for (const k of copilotSeen.keys()) if (!agents.has(k)) copilotSeen.delete(k); // a removed agent's values go
    const seen = copilotSeen.get(agentId) ?? new Set<string>();
    for (const v of copilotListValues(c?.values ?? [])) seen.add(v);
    copilotSeen.set(agentId, seen);
    return [...seen];
  };
  /**
   * Spec 120 T560 slice 5 (review round 1, items 3 and 4): per folder, the values each start of this run really sent (the extras, the user list, the folder's `.mcp.json`
   * servers, the references resolved at that start), in main memory only. A server that runs on can echo a value the person rotated or removed since, or one a list that
   * cannot be read now no longer shows. An entry goes when no agent of its folder is left (as `copilotSeen`), after a minute, so a start in flight keeps its own.
   */
  const sent = new Map<string, { at: number; values: Set<string> }>();
  const sentKey = (folderKey: string, app: string | undefined): string => `${folderKey}\u0000${app ?? ''}`; // an agent app's servers never got another app's values (as `copilotApp`)
  const noteSent = (folderKey: string, app: string | undefined, servers: Record<string, McpServerSpec> | undefined): void => {
    const now = (deps.now ?? Date.now)();
    for (const [k, v] of sent) if (now - v.at > 60_000 && ![...agents.values()].some((x) => sentKey(keyOf(x), deps.appOf?.(x.id)) === k)) sent.delete(k);
    const e = sent.get(sentKey(folderKey, app)) ?? { at: now, values: new Set<string>() };
    for (const v of mcpSecretValues(servers)) e.values.add(v);
    sent.set(sentKey(folderKey, app), e);
  };
  const startedValuesFor = (agentId: string): string[] => {
    const a = agents.get(agentId);
    const e = a ? sent.get(sentKey(keyOf(a), deps.appOf?.(agentId))) : undefined;
    return e ? [...e.values] : [];
  };
  /** The values of the variables Codex's own entries name (a Codex agent, or one of an unknown app: hold more). */
  const codexValues = (agentId: string): string[] => {
    const app = deps.appOf?.(agentId);
    if (app !== undefined && app !== 'codex') return [];
    try { return (deps.codexEntries?.() ?? []).flatMap((x) => codexReferencedValues(x)); } catch { return []; }
  };
  /** A start counter per agent id: a restart reads the agent app's lists again, so the reader's cache is not served across one. */
  const epoch = new Map<string, number>();
  const bump = (id: string): void => { epoch.set(id, (epoch.get(id) ?? 0) + 1); };
  /**
   * The secret values one session is masked with: its folder's extras, Claude Code's user list (FR-009) and, for a Copilot agent, the
   * Copilot CLI list (FR-070); used to hide held values in server errors, tool cards, edits, history, notes, search and tool lists.
   */
  const secretValuesFor = (agentId: string): string[] => {
    const a = agents.get(agentId);
    if (!a) return [];
    // FR-070 (issue #1639): the Copilot CLI list, read once per call (as `serverUrlOf` reads it, `cli()`; the names come from the same read)
    // and outside the store's `try`, so a store that cannot be read keeps these values. No Settings off-list: every server's values count.
    let c: ReturnType<typeof cliWithValues> | undefined;
    try {
      c = cliWithValues();
    } catch {
      c = undefined; // the values kept from earlier reads still count
    }
    const copilot = keepCopilotValues(agentId, c);
    // Spec 069 FR-009: the user list's values too (all of them, also one a folder extra shadows: hiding more is safe). FR-070 (second review of #1650): asked also when
    // the Copilot read failed, with no reserved names then. An unreadable user list loses nothing: the values the starts sent are kept (`startedValuesFor`). The folder's
    // store is NOT guarded: when it cannot be read this throws, and every caller fails closed (T560 slice 5, review round 1: no shape mask is left to cover for an empty list).
    let user: Record<string, McpServerSpec> | undefined;
    try { user = deps.globalFor?.(agentId); } catch { user = undefined; }
    const rest = mcpSecretValues(user, store().forSession(keyOf(a), offSet(agentId) ?? [], (c?.servers ?? []).map((x) => x.name)).mcpServers);
    return [...new Set([...rest, ...copilot, ...codexValues(agentId), ...startedValuesFor(agentId)])].sort((x, y) => y.length - x.length);
  };
  /** Spec 120 FR-449: the agent app's own user list's values (Claude Code's, from its settings file, never the vault: `globalFor` does not unlock); used by the hide paths while the vault is locked. */
  const globalValuesFor = (agentId: string): string[] => {
    try {
      return mcpSecretValues(deps.globalFor?.(agentId));
    } catch {
      return [];
    }
  };
  /**
   * FR-070 (second review of #1650): a Copilot agent's Copilot CLI list values on their own (the same read and per-agent keep as
   * `secretValuesFor`), never the folder store, so it can never unlock the vault: for notes and search while the vault would prompt.
   */
  const copilotValuesFor = (agentId: string): string[] => {
    if (!agents.has(agentId)) return [];
    let c: ReturnType<typeof cliWithValues> | undefined;
    try {
      c = cliWithValues();
    } catch {
      c = undefined; // the values kept from earlier reads still count
    }
    return keepCopilotValues(agentId, c).sort((x, y) => y.length - x.length);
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
    secrets: secretValuesFor,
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
        return cleanName(raw, () => secretValuesFor(id)) === plain ? plain : undefined;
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
      secrets: () => secretValuesFor(a.id), // a getter: when it throws the reply's errors are the neutral sentence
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
  const restartDeps = { agents, router, live: (k: string) => live.get(k) ?? [], off: offFor, secrets: secretValuesFor, log: deps.log };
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
    const r = await mcpSignInOp({ agents, router, live: (k) => live.get(k) ?? [], secrets: secretValuesFor, serverUrl: serverUrlOf, blocked: (aid, n) => signInBlockedOf(aid, n), off: (aid, n) => offSet(aid)?.has(n) === true, orgRefused: (aid, n) => { try { return deps.orgMcpNow?.(aid, serverDefOf(aid, n))?.refuse === true; } catch { return false; } }, ensureLive: deps.ensureLive, settle: (aid, n) => Promise.all([refresher.quiesce(aid, n), restarting.get(`${aid}\0${n}`)?.then(() => undefined, () => undefined)]).then(() => undefined) }, signIns, id, name, again);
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
  ipcHandle('agents:mcpTools', (_e, id: unknown, name: unknown) => mcpToolsOp({ agents, router, secrets: secretValuesFor, orgTool: deps.orgTool, baseDir: deps.rendererBase }, id, name));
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
    const r = await setMcpOp({ agents, router, wsKey: keyOf, orgMcpRefusal: async (a, n) => { const v = await deps.orgMcp?.(a.id, serverDefOf(a.id, n)); return v?.refuse ? `${v.why}: it cannot be switched on.` : undefined; } }, off, id, name, enabled);
    if (r.ok && typeof id === 'string') saveOff(id);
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
    startedValuesFor,
    noteSent,
    epochOf: (id: string): number => epoch.get(id) ?? 0,
    copilotValuesFor,
    globalValuesFor,
    signInRefresh: refresher,
    /** Spec 058 FR-215: an elicitation main declined during an automatic reconnect is not passed to the window. */
    hidesEvent(e) {
      if (e.type !== 'question' || typeof e.requestId !== 'string' || !hidden.has(e.requestId)) return false;
      if ((e as { phase?: unknown }).phase !== 'asked') hidden.delete(e.requestId); // its answer or cancel ends it (review of #1080, item 7)
      return true;
    },
    optionsFor(agentId: string, resume?: { agent: AgentInfo; sessionId: string }) {
      const a = agents.get(agentId);
      if (!a) {
        // a session about to be resumed (Previous sessions): its agent is not in the office yet, so its saved switches are read under the session id it resumes
        let saved: string[] = [];
        if (resume) try { saved = deps.savedOff?.readFor(resume.agent, resume.sessionId) ?? []; } catch { saved = []; }
        // review round 1: a start that has no agent yet still reads the folder's extras, so the vault unlocks here (the one prompt `secretValuesFor` raised on the first event
        // before); the result is not passed (a resume starts with none) and not noted as sent
        if (resume) try { store().forSession(keyOf(resume.agent), [...(offSet(agentId) ?? []), ...saved]); } catch { /* the hide paths then fail closed (`lockedFor`) */ }
        bump(agentId);
        return { mcpServers: {}, disabledMcpServers: [...new Set([...(offSet(agentId) ?? []), ...saved])] };
      }
      // Only this agent's own folder's extras are passed (spec 020 FR-012).
      const c = cliWithValues();
      keepCopilotValues(agentId, c); // FR-070: the values this session starts with are kept for the run
      const r = store().forSession(keyOf(a), offSet(agentId) ?? [], c.servers.map((x) => x.name));
      launched.set(agentId, new Set(r.disabledMcpServers));
      touched.delete(agentId);
      // Spec 069 FR-009: the agent app's own user list that Durbar passes itself (Claude Code); a folder extra of the same name wins.
      const toolsOff = store().toolsOffFor(keyOf(a)); // spec 069 FR-061/FR-062
      const passed = mergeSessionServers(deps.globalFor?.(agentId) ?? {}, r.mcpServers, offSet(agentId));
      noteSent(keyOf(a), deps.appOf?.(agentId), passed); // review round 1: what this start really sends, kept for the run
      bump(agentId);
      return { mcpServers: passed, disabledMcpServers: r.disabledMcpServers, ...(Object.keys(toolsOff).length ? { disabledMcpTools: toolsOff } : {}) };
    },
  };
}

export { BUILTIN_SERVERS };
