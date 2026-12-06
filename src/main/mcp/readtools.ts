/**
 * Durbar MCP read tools, spec 041 T016 [FR-010..FR-013, FR-043, FR-054, SC-001, SC-004]. A factory over injected getters: no Electron
 * and no I/O of its own. Imports: `adapterOf` (a pure function) and the `SavedFolder` type from `../folders` (which pulls in `fs` and
 * `path` only), `../../shared/*` (`cut` for the per-string cap, `redact` for a folder's base name until spec 120 stage 3) and
 * `./tools`, `./agentstate` (types). Every answer is built field by field from main's in-memory state, so a value that is not named
 * here cannot reach a client. No prompts, chat text or any env or header text; an MCP server is its name, transport, on/off and health
 * only (spec 120 FR-446: never its command, arguments or URL). No AI credits, no runtime call.
 */
import type { AgentInfo, McpAmbientView, McpState, PermMode } from '../../shared/api';
import type { AppSettings } from '../../shared/credits';
import { GROUND } from '../../shared/floors';
import type { FloorsDoc } from '../../shared/floors';
import type { McpServerView } from '../../shared/mcp';
import { cut, redact } from '../../shared/redact';
import { officeTotals } from '../../shared/usagedoc';
import type { UsageNumbers, UsageTotalsDoc } from '../../shared/usagedoc';
import type { SavedFolder } from '../folders';
import { adapterOf } from '../folders';
import type { AgentStateView } from './agentstate';
import { READ_TOOLS } from './tools';
import type { ToolHandlers, ToolResult } from './tools';

/** What the tools read. Every member is a plain getter so tests (and the simulator) can inject their own state. */
export interface ReadToolsDeps {
  /** Saved folders (`FolderStore.load()` result, kept in memory). */
  folders(): readonly SavedFolder[];
  /** Live agents in main (the `agents` map), one per folder. */
  agents(): readonly AgentInfo[];
  /** The office state tracker (T014). `ensure` runs before `get`, so an agent that never produced an event still has a state. */
  tracker: { ensure(id: string, lazy?: boolean): void; get(id: string): AgentStateView | undefined };
  /** `FolderStore.floors()`. */
  floors(): FloorsDoc;
  /** `UsageTotalsStore`: `view()` already holds the baseline plus every usage event of this run. */
  usage: { view(): UsageTotalsDoc; keyFor(folderKey: string): string };
  /** `SettingsStore.load()`-like snapshot. */
  settings(): AppSettings;
  /** The Copilot CLI list (`cliServers` plus the secrets flag). */
  mcpCli(): Pick<McpState, 'cli' | 'file' | 'secretsPersist'>;
  /** The extras of one saved folder (`McpStore.list`). */
  mcpExtras(folderKey: string): readonly McpServerView[];
  /** The window runs `DURBAR_SIM`: its agents exist only in the window, so the server cannot see them. */
  windowSim(): boolean;
}

/** Shown when `windowSim()` is true. */
export const SIM_NOTE = 'The Durbar window is running DURBAR_SIM: its simulated agents live only in the window and are not visible to this server. The answers below cover the real state in the main process only.';

const MODE_NAMES: Record<PermMode, string> = { 'read-only': 'Read-only', ask: 'Ask first', allow: 'Allow all' };
const modeName = (m: unknown): string => MODE_NAMES[m as PermMode] ?? 'Read-only';

/** T054 (FR-040): no string in a result is longer than this (plus the 12-character ` [truncated]`). */
export const RESULT_STRING_MAX = 4096;

/** The one place the per-string cap is applied: every handler's result passes through here, so no tool can skip it. */
function capResult(r: ToolResult): ToolResult {
  return { ...r, content: r.content.map((c) => {
    let parsed: unknown;
    try { parsed = JSON.parse(c.text); } catch { return { ...c, text: cut(c.text, RESULT_STRING_MAX) }; }
    return { ...c, text: JSON.stringify(parsed, (_k, v) => (typeof v === 'string' ? cut(v, RESULT_STRING_MAX) : v), 2) };
  }) };
}

const json = (v: unknown): ToolResult => ({ content: [{ type: 'text', text: JSON.stringify(v, null, 2) }] });
const baseName = (p: string): string => { const m = redact(p); return m.split(/[\\/]/).filter(Boolean).pop() ?? m; }; // masked first (FR-199: a server-root path holds its credential in the last part)
const nanoToAiu = (n: number): number => Math.round(n / 1e4) / 1e5; // 5 decimals of AIU
const numbers = (n: UsageNumbers) => ({ calls: n.calls, inTokens: n.inTokens, outTokens: n.outTokens, aiu: nanoToAiu(n.nano), nano: n.nano, unreportedCalls: n.unreported });
const folderKeyOf = (a: AgentInfo): string => a.workspaceFile ?? a.cwd;

/** T065: most server entries one call lists (CLI plus every folder's extras), so the reply stays small whatever the files hold. */
export const MCP_MAX_ENTRIES = 250;
export const MCP_LIST_NOTE = `list cut: only the first ${MCP_MAX_ENTRIES} servers are listed`;

/**
 * Spec 120 FR-446 (review of #2340, Q1): a server's name is kept because it is the person's own configuration and bounded: at most
 * 48 characters (code points), the length a folder extra's name may have (`NAME_RE`). A Copilot CLI name from the person's file is
 * cut there (no character change). Two names with the same first 48 characters then read the same: accepted, the list is read-only.
 */
const NAME_MAX = 48;
const serverName = (n: string): string => [...String(n)].slice(0, NAME_MAX).join(''); // by code point: a character outside the BMP is never split (review of #2340, R9)

/**
 * Spec 120 FR-446: an MCP server is its name, transport, on/off and health, nothing else. Never its command, arguments, URL, working
 * directory, tools or any env or header key or value: those are what a server's owner or an agent can write, and a read tool sends
 * its answer to an agent app. Built field by field, so a field that is not named here cannot reach a client.
 */
function cliView(s: McpAmbientView) {
  return { name: serverName(s.name), origin: s.origin, transport: s.transport, enabled: s.enabled };
}

/** FR-446: health is `trusted` (the person confirmed this definition) and `needsSecrets` (a value is missing, so it does not start). */
function extraView(s: McpServerView) {
  return { name: serverName(s.name), transport: s.transport, enabled: s.enabled, trusted: s.trusted, needsSecrets: s.needsSecrets };
}

export function createReadToolHandlers(deps: ReadToolsDeps): ToolHandlers {
  const withNote = <T extends object>(o: T): T & { note?: string } => (deps.windowSim() ? { ...o, note: SIM_NOTE } : o);
  const floorOnMap = (): Map<string, boolean> => new Map(deps.floors().floors.map((f) => [f.id, f.on]));
  const floorOn = (m: Map<string, boolean>, id: string | undefined): boolean => m.get(id ?? GROUND) ?? true;

  const handlers: ToolHandlers = {
    durbar_list_folders: () => {
      const on = floorOnMap();
      const counts = new Map<string, number>();
      for (const a of deps.agents()) counts.set(folderKeyOf(a), (counts.get(folderKeyOf(a)) ?? 0) + 1);
      const folders = deps.folders().map((f) => ({
        key: f.workspace,
        name: f.label ?? baseName(f.workspace),
        floor: f.floor ?? GROUND,
        floorOn: floorOn(on, f.floor),
        hidden: f.hidden === true,
        adapter: adapterOf(f),
        mode: modeName(f.permMode),
        cap: f.maxAiCredits ?? null,
        agents: counts.get(f.workspace) ?? 0,
      }));
      return json(withNote({ folders }));
    },

    durbar_list_agents: () => {
      const on = floorOnMap();
      const agents = deps.agents().map((a) => {
        deps.tracker.ensure(a.id, a.lazy === true);
        const st = deps.tracker.get(a.id);
        return {
          id: a.id,
          name: a.label ?? a.name,
          folder: folderKeyOf(a),
          floor: a.floor ?? GROUND,
          floorOn: floorOn(on, a.floor),
          hidden: a.hidden === true,
          adapter: a.adapterId,
          mode: modeName(a.permMode),
          model: a.model ?? null,
          cap: a.maxAiCredits ?? null,
          state: st?.word ?? 'Idle',
          subLabel: st?.subLabel ?? null,
          lazy: a.lazy === true,
        };
      });
      return json(withNote({ agents }));
    },

    durbar_list_floors: () => {
      const d = deps.floors();
      return json({ floors: d.floors.map((f) => ({ id: f.id, name: f.name, on: f.on, ground: f.id === GROUND })), lastFloor: d.lastFloor });
    },

    durbar_usage_totals: () => {
      const doc = deps.usage.view();
      const known = new Map<string, string>();
      for (const f of deps.folders()) known.set(deps.usage.keyFor(f.workspace), f.workspace);
      const folders = Object.entries(doc.folders).map(([fp, f]) => {
        const path = known.get(fp); // only a saved folder's path is ever returned
        return { name: f.name, ...(path === undefined ? {} : { path }), ...numbers(f) };
      });
      return json({ since: doc.since, office: numbers(officeTotals(doc)), folders });
    },

    durbar_settings: () => {
      const s = deps.settings();
      return json({
        defaultCap: s.defaultMaxAiCredits ?? null,
        seriousMode: s.seriousMode === true,
        motion: s.motion !== false,
        stillHighlights: s.stillHighlights === true,
        placeMap: { ...(s.placeMap ?? {}) },
        customPlaces: (s.customPlaces ?? []).map((p) => ({ id: p.id, name: p.name, icon: p.icon })),
      });
    },

    durbar_mcp_state: () => {
      const c = deps.mcpCli();
      let listCut = false;
      const cliServers: Array<ReturnType<typeof cliView>> = [];
      for (const x of c.cli) { if (cliServers.length >= MCP_MAX_ENTRIES) { listCut = true; break; } cliServers.push(cliView(x)); }
      let listed = cliServers.length;
      const extras: Array<{ folder: string; servers: Array<ReturnType<typeof extraView>> }> = [];
      for (const f of deps.folders()) {
        const servers: Array<ReturnType<typeof extraView>> = [];
        for (const x of deps.mcpExtras(f.workspace)) { if (listed >= MCP_MAX_ENTRIES) { listCut = true; break; } servers.push(extraView(x)); listed++; }
        if (servers.length > 0) extras.push({ folder: f.workspace, servers });
        if (listCut) break;
      }
      return json({ copilotCli: { servers: cliServers, file: { label: c.file.label, found: c.file.found, skipped: c.file.skipped }, secretsPersist: c.secretsPersist }, extras, ...(listCut ? { note: MCP_LIST_NOTE } : {}) });
    },

    // Stub until T031 (the change queue): nothing can have been requested yet, so there is no status to give.
    durbar_request_status: () => json({ available: false, message: 'Change requests are not available yet in this build, so there is no request status to report.' }),
  };

  // The handler set must cover exactly the read tools the registry lists.
  for (const t of READ_TOOLS) if (!handlers[t.name]) throw new Error(`read tool without a handler: ${t.name}`);
  const capped: ToolHandlers = {};
  for (const [name, h] of Object.entries(handlers)) capped[name] = async (a) => capResult(await h(a));
  return capped;
}
