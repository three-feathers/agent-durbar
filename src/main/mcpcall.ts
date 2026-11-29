/**
 * Spec 058 FR-187..FR-189 (issue #779 A): the outcome of the last tool call of each MCP server, per session, as a class word only.
 * A failed call whose text reads like a refused sign-in (`auth`) or an organization access policy (`policy`) sets it; a later successful
 * call of the same server clears it; a stopped session drops it. The text of the call is classified and forgotten: only the word is kept.
 */
import type { AgentEvent } from '../adapters/types';
import { classifyMcpCall, type McpCallClass } from '../shared/mcpcall';
import { isForbiddenCall } from './mcptoken';

/** What is kept of one server's last failed call: its class and, FR-490, whether it read as a 403 (a word each, never the text). */
interface Kept { cls?: McpCallClass; forbidden?: true }

export class McpCallTracker {
  private readonly bySession = new Map<string, Map<string, Kept>>();
  /** The state each server had in the session's last report, to see a server come back to `connected` (FR-188). */
  private readonly states = new Map<string, Map<string, string>>();

  /**
   * An `mcp` report (FR-188, review on #800): a server that was not `connected` in the last report and is now (a sign-in done again, a
   * restart) drops its class, so "needs sign-in" does not outlive the sign-in. A server that was `connected` all along keeps it: the
   * runtime keeps saying `connected` while an organization policy refuses every call, and every repeated report says so again.
   */
  onServers(sessionId: string, servers: ReadonlyArray<{ name: string; status?: string }>): void {
    const prev = this.states.get(sessionId);
    const next = new Map<string, string>();
    const m = this.bySession.get(sessionId);
    for (const s of servers) {
      if (typeof s.name !== 'string') continue;
      next.set(s.name, s.status ?? '');
      const was = prev?.get(s.name);
      if (m && s.status === 'connected' && was !== undefined && was !== 'connected') m.delete(s.name);
    }
    if (m && !m.size) this.bySession.delete(sessionId);
    this.states.set(sessionId, next);
  }

  /** Feed every adapter event; non-MCP and in-flight calls change nothing. */
  onEvent(e: AgentEvent): void {
    if (e.type === 'status' && e.status === 'stopped') {
      this.bySession.delete(e.sessionId);
      this.states.delete(e.sessionId);
      return;
    }
    if (e.type !== 'toolCall' || !e.mcpServer) return;
    if (e.phase === 'complete') {
      const m = this.bySession.get(e.sessionId);
      if (m?.delete(e.mcpServer) && !m.size) this.bySession.delete(e.sessionId);
    } else if (e.phase === 'failed') {
      const cls = classifyMcpCall(e.output, e.mcpAuth === true);
      // FR-490 (issue #1638): a 403 that is not an organization policy is remembered as that word, so main can tell a refused token from a sign-in
      const forbidden = cls !== 'policy' && e.mcpAuth !== true && isForbiddenCall(e.output);
      const m = this.bySession.get(e.sessionId) ?? new Map<string, Kept>();
      if (cls || forbidden) {
        if (m.size >= 200 && !m.has(e.mcpServer)) return; // never grows without bound
        m.set(e.mcpServer, { ...(cls ? { cls } : {}), ...(forbidden ? { forbidden: true as const } : {}) });
        this.bySession.set(e.sessionId, m);
      } else if (m.delete(e.mcpServer) && !m.size) this.bySession.delete(e.sessionId); // another kind of failure is the newest outcome
    }
  }

  /** The class of this server's last call, or undefined. */
  get(sessionId: string, name: string): McpCallClass | undefined {
    return this.bySession.get(sessionId)?.get(name)?.cls;
  }

  /** FR-490: the last failed call of this server read as a 403 / "forbidden" (and not as a 401). */
  forbidden(sessionId: string, name: string): boolean {
    return this.bySession.get(sessionId)?.get(name)?.forbidden === true;
  }
}
