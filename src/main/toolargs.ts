/**
 * Spec 120 T560 slice 6 (FR-441, FR-449): a tool call's arguments as they leave main: as the agent app sent them, only the exact held values `••••••` (`heldAsSent` of
 * `mcpshown.ts`, no second hider). Not secret masks, and kept: file content next to its path is sent empty, a string over `ARGS_STRING_MAX` is sent empty (never cut),
 * only plain objects and arrays are walked, and depth, nodes, strings and characters are bounded. Pure: no Electron, so it is unit tested.
 */
import type { AgentEvent } from '../adapters/types';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL } from './heldvalues';
import { heldAsSent, newSplitBudget, type SplitBudget } from './mcpshown';

/** the longest argument string the window gets (as `TOOL_COPY_MAX_CHARS` and `MCP_EDIT_READ`); a longer one is sent empty */
export const ARGS_STRING_MAX = 100_000;
/** the characters of all the strings of one call's arguments (an over-long string, sent empty, is not counted) */
export const ARGS_CHARS_MAX = 200_000;
export const ARGS_NODES_MAX = 4096;
export const ARGS_STRINGS_MAX = 256;
/** a value deeper is not read: it is replaced by the neutral sentence */
const ARGS_DEPTH = 8;

/** File content next to the file's path (a write's or an edit's text): no window surface shows it (the edit card reads `edit`), so it is sent empty without being read. */
const CONTENT_KEYS = new Set(['content', 'file_text', 'old_string', 'new_string', 'old_str', 'new_str', 'new_source']);
const hasPath = (o: Record<string, unknown>): boolean => (typeof o.path === 'string' && o.path !== '') || (typeof o.file_path === 'string' && o.file_path !== '');
const skippedContent = (o: Record<string, unknown>, k: string): boolean => CONTENT_KEYS.has(k) && typeof o[k] === 'string' && hasPath(o);
const overLimit = (s: string): boolean => s.length > ARGS_STRING_MAX;
/** A plain JSON-like object (what an adapter parses); not a Map, a Date or a class instance. */
const plainObject = (v: object): boolean => { const p = Object.getPrototypeOf(v); return p === Object.prototype || p === null; };
const ownKeys = (o: object): string[] => { const ks: string[] = []; for (const k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ks.push(k); return ks; };

interface Work { nodes: number; strings: number; chars: number }
class OverBudget extends Error {}
const spend = (w: Work, key: keyof Work, k: number, max: number): void => { if (w[key] + k > max) throw new OverBudget(); w[key] += k; };

/** The first pass: what the arguments hold, counted against the limits before any string is read. Throws past a limit. */
function scanArgs(v: unknown, depth: number, w: Work): void {
  if (typeof v === 'string') { spend(w, 'strings', 1, ARGS_STRINGS_MAX); if (!overLimit(v)) spend(w, 'chars', v.length, ARGS_CHARS_MAX); return; }
  if (v === null || typeof v !== 'object' || depth >= ARGS_DEPTH) return;
  if (Array.isArray(v)) {
    spend(w, 'nodes', v.length, ARGS_NODES_MAX); // before the walk: a huge list stops here
    for (const x of v) scanArgs(x, depth + 1, w);
    return;
  }
  if (!plainObject(v)) return;
  const o = v as Record<string, unknown>;
  for (const k of ownKeys(v)) {
    spend(w, 'nodes', 1, ARGS_NODES_MAX);
    if (skippedContent(o, k)) spend(w, 'strings', 1, ARGS_STRINGS_MAX);
    else scanArgs(o[k], depth + 1, w);
  }
}

/** A list as the window shows it (`String(list)`: commas, nested lists flattened). */
const joined = (list: readonly unknown[]): string => list.map((x) => (x === null || x === undefined ? '' : Array.isArray(x) ? joined(x) : typeof x === 'object' ? '[object Object]' : String(x))).join(',');
/** Every text and number of a list, nested lists too, replaced by `mark`. */
const markList = (list: readonly unknown[], mark: string): unknown[] => list.map((x) => (typeof x === 'string' || typeof x === 'number' ? mark : Array.isArray(x) ? markList(x, mark) : x));
/**
 * A held value can sit across the words of a list (`a,b` as `a` and `b`): the joined text is checked too, as the chip shows it (commas) and, for a list of words only, as
 * the Brain dock joins it (blanks). When it holds more than the words showed, all the list's words are hidden (with the neutral sentence when the check failed).
 */
function checkJoined(out: unknown[], hide: (s: string) => string): unknown[] {
  if (out.length === 1 && !Array.isArray(out[0])) return out; // the joined text is the one word, already read
  const texts = [joined(out), ...(out.every((x) => typeof x === 'string') ? [out.join(' ')] : [])];
  for (const t of texts) {
    const h = hide(t);
    if (h !== t) return markList(out, h === HELD_UNCHECKED_NEUTRAL ? h : HELD_MARK);
  }
  return out;
}

/** `inList`: this value is an element of a list, whose joined text already holds it. */
function walk(v: unknown, depth: number, hide: (s: string) => string, inList = false): unknown {
  if (typeof v === 'string') return overLimit(v) ? '' : hide(v);
  if (v === null || typeof v !== 'object') return v;
  if (depth >= ARGS_DEPTH) return HELD_UNCHECKED_NEUTRAL;
  if (Array.isArray(v)) {
    const list = v.map((x) => walk(x, depth + 1, hide, true));
    return inList ? list : checkJoined(list, hide);
  }
  if (!plainObject(v)) return HELD_UNCHECKED_NEUTRAL;
  const out: Record<string, unknown> = {};
  const o = v as Record<string, unknown>;
  for (const k of ownKeys(v)) {
    // defineProperty: an own `__proto__` key (JSON.parse makes one) stays a key, not the copy's prototype
    Object.defineProperty(out, k, { value: skippedContent(o, k) ? '' : walk(o[k], depth + 1, hide), enumerable: true, writable: true, configurable: true });
  }
  return out;
}

/** The held values of the session, or a reader of them (called once, never when the arguments are over a budget). */
export type HeldValues = readonly string[] | (() => readonly string[]);

/**
 * The arguments as the window may hold them. Same shape, keys and numbers not read. With no held value of 4+ characters no string is read. One split budget per call.
 * Never throws: past a budget or on a failure the arguments are `HELD_UNCHECKED_NEUTRAL`; unreadable held values replace every string by it.
 */
export function toolArgsAsSent(args: unknown, values: HeldValues = [], baseDir?: string): unknown {
  try {
    scanArgs(args, 0, { nodes: 0, strings: 0, chars: 0 });
    let hide: (s: string) => string = (s) => s;
    try {
      const vs = typeof values === 'function' ? values() : values;
      if (vs.some((v) => typeof v === 'string' && v.length >= 4)) {
        const budget: SplitBudget = newSplitBudget();
        hide = (s) => heldAsSent(s, vs, budget, baseDir);
      }
    } catch {
      hide = () => HELD_UNCHECKED_NEUTRAL;
    }
    return walk(args, 0, hide);
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}

/** The copy of a `toolCall` that has `args`, with them as sent (`toolArgsAsSent`); any other event is the same object. */
export function argsAsSentEvent<E extends AgentEvent>(e: E, values: HeldValues = [], baseDir?: string): E {
  if (e.type !== 'toolCall' || e.args === undefined) return e;
  return { ...e, args: toolArgsAsSent(e.args, values, baseDir) };
}
