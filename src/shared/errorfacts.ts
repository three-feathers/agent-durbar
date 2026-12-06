/**
 * Spec 120 FR-444, FR-445: what a log line may say about a caught value: its class name and a code, never its message, stack, cause or
 * fields (an agent app's or the system's text, paths included). Generalizes spec 030 FR-069's "the type only" (`modelListReply`, the
 * Claude initialize probe). No Electron, no Node API: main and the adapters use it.
 */

/** A class name: one identifier (`TypeError`, `CodexRpcError`); anything else is text and is not kept. */
const CLASS_RE = /^[A-Z][A-Za-z0-9_]{0,39}$/;
/** A code: an errno or Node code (`ENOENT`, `ERR_INVALID_ARG_TYPE`) or a whole number (an exit or HTTP status, a JSON-RPC code). */
const CODE_RE = /^[A-Z][A-Z0-9_]{1,39}$/;

/** `TypeError`, `Error (ENOENT)`, `CodexRpcError (-32600)`, `a thrown string`. Never throws. */
export function errorFacts(err: unknown): string {
  try {
    if (err === null || (typeof err !== 'object' && typeof err !== 'function')) return `a thrown ${err === null ? 'null' : typeof err}`;
    const o = err as { name?: unknown; code?: unknown };
    const name = typeof o.name === 'string' && CLASS_RE.test(o.name) ? o.name : err instanceof Error ? 'Error' : 'a thrown object';
    const c = o.code;
    const code = typeof c === 'string' && CODE_RE.test(c) ? c : typeof c === 'number' && Number.isSafeInteger(c) ? String(c) : '';
    return code ? `${name} (${code})` : name;
  } catch {
    return 'a thrown value that cannot be read';
  }
}
