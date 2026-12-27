/**
 * Spec 069 FR-032: `agents:mcpTools(id, name)`, the tools of one MCP server of a running session for the expanded row. Pure (no Electron):
 * a known agent, a valid server name, an adapter with `listMcpTools`, a running session; at most 500 tools, names cut at 128 characters,
 * each description reduced to its first line and cut at 200 characters; 10 s at most. Spec 120 T560 slice 4 (FR-441, FR-449): names, descriptions and the
 * error as the MCP server sent them, no mask, made the form the window shows (`shownText`), with the session's held values `••••••`.
 */
import type { OrgVerdict } from '../shared/orgpolicy';
import type { AdapterRouter } from '../adapters/router';
import type { AgentInfo, McpToolsResult } from '../shared/api';
import { cut } from '../shared/redact';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL, hideHeld } from './heldvalues';
import { MCP_ERROR_MAX_CHARS, MCP_ERROR_READ, TRUNCATED_END, newSplitBudget, shownText, type MdPlainApi } from './mcpshown';
export { SPLIT_STEPS_MAX, encTail, newSplitBudget, splitWork } from './mcpshown';
import { rendererScript } from './convsearch';
import { failText } from './ipcerror';
import { ShownError } from '../shared/shownerror';

export const MCP_TOOLS_MAX = 500;
export const MCP_TOOL_NAME_MAX = 128;
export const MCP_TOOL_DESC_MAX = 200;
export const MCP_TOOLS_TIMEOUT_MS = 10_000;
/**
 * Spec 120 T560 slice 4 (Paco's reviews of PR 2415): how much of each text is read, from a description's first non-blank character, a name's or an error's start.
 * Only the first line (200), the name (128) and the error (300) are shown; a read this long holds them and a held value that runs past them (with junk), and a text
 * longer than its read is a cut text (a value's start at its end is hidden). The cost of a list is then bounded: 500 tools read at most 500 x (4,096 + 1,024) characters.
 */
export const MCP_DESC_READ = 4096;
export const MCP_NAME_READ = 1024;

export interface McpToolsDeps {
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'forAgent'>;
  secrets(agentId: string): readonly string[];
  timeoutMs?: number;
  /** Spec 076 FR-202 (issue #602): why the agent app's own organization policy blocks this tool, or undefined. */
  orgTool?(agentId: string, server: string, tool: string): Promise<OrgVerdict | undefined>;
  /** Where `rendererScript` finds `../renderer/mdplain.js` (tests: the source tree); the built tree by default. */
  baseDir?: string;
}

export async function mcpToolsOp(d: McpToolsDeps, id: unknown, name: unknown): Promise<McpToolsResult> {
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  if (!a || typeof name !== 'string' || !name || name.length > 64) return { ok: false, error: 'Unknown agent or server.' };
  const ad = d.router.forAgent(a.id);
  if (!ad) return { ok: false, error: 'Unknown agent or server.' };
  if (typeof ad.listMcpTools !== 'function') return { ok: false, error: `${ad.displayName} cannot list a server's tools.` };
  if (!ad.isLive(a.id)) return { ok: false, notRunning: true, error: 'Start the session to see its tools.' };
  let secrets: readonly string[];
  try { secrets = d.secrets(a.id); } catch { return { ok: false, error: HELD_UNCHECKED_NEUTRAL }; } // the held values cannot be read: no text is shown (T560 slice 5, review round 1)
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const list = await Promise.race([
      ad.listMcpTools(a.id, name),
      new Promise<never>((_r, reject) => {
        timer = setTimeout(() => reject(new ShownError('The server did not answer in time.')), d.timeoutMs ?? MCP_TOOLS_TIMEOUT_MS);
      }),
    ]);
    const all = Array.isArray(list) ? list : [];
    const org = await Promise.all(all.slice(0, MCP_TOOLS_MAX).map((t) => d.orgTool?.(a.id, name, String(t.name)))); // on the tool's own name, before the hide and the cut
    const md = rendererScript<MdPlainApi>('mdplain.js', d.baseDir);
    const budget = newSplitBudget(); // one budget for the whole list (Paco's review of PR 2415: per text, 500 tools could hold main for minutes)
    const tools = all.slice(0, MCP_TOOLS_MAX).map((t, i) => {
      // the description from its first non-blank character, `MCP_DESC_READ` characters, is shown (held values hidden, read back) BEFORE its first line is taken: the first
      // line is a cut, and a value across a line break would leave its head on it (Paco's review of PR 2415); a longer text is a cut read
      const whole = typeof t.description === 'string' ? shownText(md, t.description.slice(Math.max(0, t.description.search(/\S/))), secrets, Infinity, MCP_DESC_READ, budget) : undefined;
      const first = whole === undefined ? undefined : whole.split(/\r?\n/).find((l) => l.trim());
      const desc = first === undefined ? undefined : cut(first.trim(), MCP_TOOL_DESC_MAX).replace(TRUNCATED_END, '');
      const v = org[i];
      return { name: shownText(md, String(t.name), secrets, MCP_TOOL_NAME_MAX, MCP_NAME_READ, budget, true), ...(desc ? { description: desc } : {}), ...(v?.refuse ? { orgBlocked: v.why } : v ? { orgDoubt: v.why } : {}) };
    });
    return { ok: true, tools, total: all.length };
  } catch (err) {
    let error: string;
    try {
      const md = rendererScript<MdPlainApi>('mdplain.js', d.baseDir);
      const budget = newSplitBudget();
      // the held values are hidden, and the split check made, on the error's own message BEFORE `failText`'s masks: its `maskHomePaths` rewrites a held
      // `/home/<user>/<token>` so it no longer matches (Ruben's review of PR 2415); `failText` logs the class and code only, the same for the copy
      const msg = err instanceof ShownError ? err.message : undefined; // FR-066: shown masked (held values hidden here, then failText's own masks and shownText)
      const own = msg !== undefined && shownText(md, msg, secrets, Infinity, MCP_ERROR_READ, budget) === HELD_MARK;
      const source = msg !== undefined ? new ShownError(hideHeld(msg, secrets)) : err;
      error = own ? HELD_MARK : shownText(md, failText(source, 'mcp tools'), secrets, MCP_ERROR_MAX_CHARS, MCP_ERROR_READ, budget); // failText's own masks stay until its slice
    } catch {
      error = HELD_UNCHECKED_NEUTRAL; // the marker or the held values could not be read: no text
    }
    return { ok: false, error: error.trim() ? error : 'Could not list the tools.' }; // an empty or blank text says what failed

  } finally {
    if (timer) clearTimeout(timer);
  }
}
