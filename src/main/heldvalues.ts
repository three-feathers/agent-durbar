/**
 * Spec 120 FR-449 (2026-12-07 "held values in start errors"): the exact held values (env and header values of MCP servers) never reach the
 * window, the log or saved state; in error text they become `••••••` and the rest stays as sent. Pure: no Electron.
 */
import type { McpServerSpec } from '../shared/mcp';

export const HELD_MARK = '••••••';
/** Shown instead of an error text when the held values could not be read: fail closed, never the raw text. */
export const HELD_UNCHECKED = 'The agent app refused to start. Details were hidden because they could not be checked.';

/** The one exact-replace loop: values of 4+ characters, longest first, each replaced by `••••••`. */
export function hideHeld(text: string, values: readonly string[]): string {
  const vs = [...new Set(values.filter((v) => typeof v === 'string' && v.length >= 4))].sort((a, b) => b.length - a.length);
  let s = text;
  for (const v of vs) if (s.includes(v)) s = s.split(v).join(HELD_MARK);
  return s;
}

/** The env and header values a start sends (`opts.mcpServers`). */
export function heldOfServers(servers: Readonly<Record<string, Pick<McpServerSpec, 'env' | 'headers'>>> | undefined): string[] {
  const out: string[] = [];
  for (const s of Object.values(servers ?? {})) for (const v of [...Object.values(s?.env ?? {}), ...Object.values(s?.headers ?? {})]) if (typeof v === 'string') out.push(v);
  return out;
}

/** Every held value of every session, set once by main; used by `failText` for any caught error's text. */
let source: (() => readonly string[]) | undefined;
export function setHeldSource(fn: (() => readonly string[]) | undefined): void { source = fn; }
/** Throws when the source cannot be read (callers fail closed). */
export function heldNow(): readonly string[] { return source ? source() : []; }

/**
 * The window's copy of a `status` event (`intent`) or a failed `subagent` (`error`) with the session's held values hidden; fail closed:
 * values that cannot be read replace the text with `HELD_UNCHECKED`. Other events are returned as they are.
 */
export function hideHeldInEvent<E extends { type: string; sessionId: string }>(e: E, valuesFor: (sessionId: string) => readonly string[]): E {
  const x = e as unknown as { type: string; intent?: unknown; error?: unknown };
  const field = x.type === 'status' ? 'intent' : x.type === 'subagent' ? 'error' : undefined;
  if (!field || typeof x[field] !== 'string') return e;
  try {
    const t = hideHeld(x[field] as string, valuesFor(e.sessionId));
    return t === x[field] ? e : ({ ...e, [field]: t } as E);
  } catch {
    return { ...e, [field]: HELD_UNCHECKED } as E;
  }
}
