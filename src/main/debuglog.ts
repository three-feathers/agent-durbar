/**
 * The `DURBAR_LOG` developer log (spec 010 dev hooks; spec 120 FR-445): main writes every normalized event and every adapter debug line
 * here, one JSON line each, through the one sink (`createDebugSink`). An event is written as its facts (`eventFacts`): kinds, ids,
 * phases, numbers and the length of each text field, never the text itself (a reply, a tool's name, arguments or output, a command, a
 * URL, a title, an error). The adapters' debug lines are fixed words, ids and codes (`test:marker-adapters`). No Electron here, so a
 * unit test can feed it events (`test:marker-logs`).
 */
import { createDebugSink } from '../shared/redact';

type Env = Readonly<Record<string, string | undefined>>;

/** Fields whose value is an id: kept when it is one token (an agent app's session or call id, Durbar's agent id). */
const ID_KEYS = new Set(['sessionId', 'agentId', 'requestId', 'callId', 'subagentId', 'scheduleId', 'runId', 'reasoningId', 'id']);
const ID_RE = /^[\w.:@-]{1,128}$/;
/** Fields whose value is one of a fixed set of words in `adapters/types.ts` (a kind, phase or state the adapter chose, not agent text). */
const WORD_KEYS = new Set(['type', 'phase', 'status', 'kind', 'errorKind', 'errorClass', 'cause', 'state', 'via', 'tier', 'action', 'trigger', 'transport', 'origin', 'elicitAction', 'creditsStatus', 'costBasis', 'autoTier']);
const WORD_RE = /^[A-Za-z][\w.-]{0,39}$/;

/**
 * One event as the log keeps it: numbers, booleans and null as they are; an id or a word field kept when it has that shape; every other
 * string as `{ chars }`, an array as `{ items }`, an object as `{ keys }` (nested objects can carry text in their keys too, such as
 * tool arguments or a question's answers). Only the event's own top-level field names are written, and those are the typed ones.
 */
export function eventFacts(e: unknown): Record<string, unknown> {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { notAnEvent: true };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = (ID_KEYS.has(k) && ID_RE.test(v)) || (WORD_KEYS.has(k) && WORD_RE.test(v)) ? v : { chars: v.length };
    else if (Array.isArray(v)) out[k] = { items: v.length };
    else if (typeof v === 'object') out[k] = { keys: Object.keys(v as object).length };
  }
  return out;
}

export interface DurbarLog {
  event(e: unknown): void;
  debug(line: string): void;
}

/** The log for one run; `append` and `now` are injected for the tests. */
export function createDurbarLog(file: string, env: Env, append: (file: string, data: string) => void, now: () => number = Date.now): DurbarLog {
  const write = createDebugSink(file, env, append); // redacts once, at the sink (spec 012 FR-006)
  return {
    event: (e) => write({ t: now(), event: eventFacts(e) }),
    debug: (line) => write({ t: now(), debug: line }),
  };
}
