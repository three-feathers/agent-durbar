/**
 * Spec 045 FR-066 (issue #1682, review of #1980): the one place that turns a caught error into text for the window. A `ShownError` (words
 * Agent Durbar wrote for the person, `src/shared/shownerror.ts`) keeps its message, masked with `redact` and `maskHomePaths` (a runtime's
 * reason inside it may name a file under the home folder); any other value gives a fixed text
 * (`IPC_FAILED`, or the caller's own fixed fallback), and main logs one line: the place, the error's class name and a code, never its
 * message or stack (spec 120 FR-444, `logFailed`). Used by `answer` in `ipcguard.ts` for a throw, and by every handler that catches and
 * returns `{ ok: false, error }`.
 * No Electron here, so the ops modules and their unit tests can use it. `test:ipcthrow` fails if a caught error's own text is used elsewhere.
 */
import { maskHomePaths, redact } from '../shared/redact';
import { errorFacts } from '../shared/errorfacts';
import { ShownError } from '../shared/shownerror';
import { HELD_UNCHECKED, HELD_UNCHECKED_NEUTRAL, heldNow, heldOfServers } from './heldvalues';
import { hideHeldText, shownOpError } from './mcpshown';
import type { StartOptions } from '../adapters/types';

/** What the window gets for any error that is not a `ShownError`. Fixed: nothing of the thrown value. */
export const IPC_FAILED = 'Agent Durbar could not do that: something unexpected went wrong. The details stay in its own log.';

/** The window's text for a caught error (see the file comment). `where` names the place in main's log line; `fallback` is fixed text. */
export function failText(err: unknown, where: string, fallback: string = IPC_FAILED): string {
  logFailed(`[ipc] ${where} failed`, err);
  if (!(err instanceof ShownError)) return fallback;
  try {
    return maskHomePaths(redact(hideHeldText(err.message, heldNow()))); // spec 120 FR-449: the exact held values of every session, `••••••`; one that is split hides the text (issue #2443)
  } catch {
    return HELD_UNCHECKED_NEUTRAL; // a throw from the held source: the text is not shown (a store that cannot be read makes `secretValuesFor` throw)
  }
}

/**
 * The error of an operation on a server (restart, end, resume, sign in): `failText`'s text, then `shownOpError` with the session's `values`. `failText` hides only the values it
 * knows, which can break a longer one only `values` holds (issue #2443), so the whole message, as it was caught, is hidden first with both lists together. It takes the error,
 * never a text, so no caller can hand it a raw message; `shape` may change `failText`'s text (sign-in hides addresses). `own`: the op's fixed sentence, also when a list cannot be read.
 */
export function shownFailure(err: unknown, where: 'mcp session' | 'mcp sign-in', values: readonly string[] | (() => readonly string[]), own: string, shape: (t: string) => string = (t) => t): string {
  let source = err;
  if (err instanceof ShownError) {
    try {
      const vs = typeof values === 'function' ? values() : values;
      source = new ShownError(hideHeldText(err.message, [...vs, ...heldNow()]));
    } catch {
      source = new ShownError(HELD_UNCHECKED_NEUTRAL); // `shownOpError` gives `own` for it
    }
  }
  return shownOpError(shape(failText(source, where)), values, own); // `failText` logs the class and code only, the same for the copy
}

/**
 * Spec 120 FR-444: main's one log line for a caught error: `line` is fixed words naming the place, then the class name and a code
 * (`errorFacts`), never the error's message, stack or a path. The test driver's own failure (`DRIVER FAILED`) is the named exception.
 */
export function logFailed(line: string, err: unknown): void {
  console.warn(redact(`${line}: ${errorFacts(err)}`));
}

/** Spec 120 FR-449: a start's error with this start's `opts.mcpServers` values and `held()` hidden (`startGuardOp`); a getter that throws gives the fixed sentence. */
export function hideStartError(err: unknown, opts: StartOptions, held?: () => readonly string[]): unknown {
  if (!(err instanceof ShownError)) return err; // any other error reaches the window as a fixed text (`failText`)
  try {
    const t = hideHeldText(err.message, [...heldOfServers(opts.mcpServers), ...(held?.() ?? [])]);
    return new ShownError(t === HELD_UNCHECKED_NEUTRAL ? HELD_UNCHECKED : t); // too long to check: the same sentence as below; FR-449: what this start sent, and the user's lists; the split check is made here, on the message as thrown (issue #2443)
  } catch {
    return new ShownError(HELD_UNCHECKED);
  }
}
