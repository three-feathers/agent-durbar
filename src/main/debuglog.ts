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
/**
 * Top-level fields whose value is one of a fixed set of words in `adapters/types.ts` (the unions of the event interfaces): kept only when
 * it is one of that field's known values, so a word is kept by where it comes from, not by its shape. Anything else (a new value, the
 * SDK's free `LimitEvent.action`, an unknown `kind`) is written as its length. A new event kind or value is logged as a length until it
 * is added here.
 */
const words = (...w: string[]): ReadonlySet<string> => new Set(w);
const WORDS: Readonly<Record<string, ReadonlySet<string>>> = {
  type: words('agentProfile', 'agentSchedule', 'assisted', 'autopilot', 'autoTierFailed', 'compaction', 'context', 'grants', 'limit', 'mcp', 'model', 'output', 'permission', 'plan', 'question', 'remote', 'retry', 'sandbox', 'status', 'subagent', 'thinking', 'title', 'toolCall', 'usage', 'usageLimit', 'user'),
  phase: words('start', 'update', 'complete', 'failed', 'started', 'completed', 'exhausted', 'changed', 'resolved', 'retrying', 'gave-up', 'asked', 'answered', 'cancelled', 'created', 'rearmed', 'proposed', 'continued', 'ended'),
  status: words('idle', 'working', 'needs-permission', 'error', 'stopped'),
  errorKind: words('auth'),
  cause: words('user', 'runtime', 'rate-limit', 'fallback', 'resume'),
  tier: words('default', 'long'),
  autoTier: words('efficiency', 'balance', 'intelligence'),
  trigger: words('auto', 'manual', 'model-switch', 'overflow', 'truncation', 'unknown'),
  action: words('approve', 'reject', 'revise'),
  origin: words('user', 'model'),
  elicitAction: words('accept', 'decline', 'cancel'),
  creditsStatus: words('complete', 'partial', 'unavailable'),
  costBasis: words('estimate'),
};

/**
 * One event as the log keeps it: numbers, booleans and null as they are; an id kept when it is one token, a word field when it is one of
 * its known values (`WORDS`); every other
 * string as `{ chars }`, an array as `{ items }`, an object as `{ keys }` (nested objects can carry text in their keys too, such as
 * tool arguments or a question's answers). Only the event's own top-level field names are written, and those are the typed ones.
 */
export function eventFacts(e: unknown): Record<string, unknown> {
  if (!e || typeof e !== 'object' || Array.isArray(e)) return { notAnEvent: true };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(e as Record<string, unknown>)) {
    if (v === undefined) continue;
    if (v === null || typeof v === 'number' || typeof v === 'boolean') out[k] = v;
    else if (typeof v === 'string') out[k] = (ID_KEYS.has(k) && ID_RE.test(v)) || (Object.prototype.hasOwnProperty.call(WORDS, k) && WORDS[k]?.has(v)) ? v : { chars: v.length };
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
