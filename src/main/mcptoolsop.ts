/**
 * Spec 069 FR-032: `agents:mcpTools(id, name)`, the tools of one MCP server of a running session for the expanded row. Pure (no Electron):
 * a known agent, a valid server name, an adapter with `listMcpTools`, a running session; at most 500 tools, names cut at 128 characters,
 * each description reduced to its first line and cut at 200 characters; 10 s at most. Spec 120 T560 slice 4 (FR-441, FR-449): names and descriptions
 * as the MCP server sent them, only the session's held values `••••••` (before the cut, so a value across it leaves no head); no other mask.
 */
import type { OrgVerdict } from '../shared/orgpolicy';
import type { AdapterRouter } from '../adapters/router';
import type { AgentInfo, McpToolsResult } from '../shared/api';
import { cut } from '../shared/redact';
import { MCP_ERROR_MAX_CHARS } from './mcpmask';
import { hideHeld } from './heldvalues';
import { failText } from './ipcerror';
import { ShownError } from '../shared/shownerror';

export const MCP_TOOLS_MAX = 500;
export const MCP_TOOL_NAME_MAX = 128;
export const MCP_TOOL_DESC_MAX = 200;
export const MCP_TOOLS_TIMEOUT_MS = 10_000;

export interface McpToolsDeps {
  agents: Map<string, AgentInfo>;
  router: Pick<AdapterRouter, 'forAgent'>;
  secrets(agentId: string): readonly string[];
  timeoutMs?: number;
  /** Spec 076 FR-202 (issue #602): why the agent app's own organization policy blocks this tool, or undefined. */
  orgTool?(agentId: string, server: string, tool: string): Promise<OrgVerdict | undefined>;
}


export async function mcpToolsOp(d: McpToolsDeps, id: unknown, name: unknown): Promise<McpToolsResult> {
  const a = typeof id === 'string' ? d.agents.get(id) : undefined;
  if (!a || typeof name !== 'string' || !name || name.length > 64) return { ok: false, error: 'Unknown agent or server.' };
  const ad = d.router.forAgent(a.id);
  if (!ad) return { ok: false, error: 'Unknown agent or server.' };
  if (typeof ad.listMcpTools !== 'function') return { ok: false, error: `${ad.displayName} cannot list a server's tools.` };
  if (!ad.isLive(a.id)) return { ok: false, notRunning: true, error: 'Start the session to see its tools.' };
  const secrets = d.secrets(a.id);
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
    const tools = all.slice(0, MCP_TOOLS_MAX).map((t, i) => {
      const first = typeof t.description === 'string' ? t.description.split(/\r?\n/).find((l) => l.trim()) : undefined;
      const desc = first === undefined ? undefined : cut(hideHeld(first.trim(), secrets), MCP_TOOL_DESC_MAX);
      const v = org[i];
      return { name: cut(hideHeld(String(t.name), secrets), MCP_TOOL_NAME_MAX), ...(desc ? { description: desc } : {}), ...(v?.refuse ? { orgBlocked: v.why } : v ? { orgDoubt: v.why } : {}) };
    });
    return { ok: true, tools, total: all.length };
  } catch (err) {
    return { ok: false, error: cut(hideHeld(failText(err, 'mcp tools'), secrets), MCP_ERROR_MAX_CHARS) || 'Could not list the tools.' }; // failText's own masks stay until its slice
  } finally {
    if (timer) clearTimeout(timer);
  }
}
