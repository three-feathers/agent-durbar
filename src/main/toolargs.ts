/**
 * Spec 120 T560 slice 6 (FR-441, FR-449): a tool call's arguments as they leave main: as the agent app sent them, only the exact held values `••••••` (`heldAsSent` of
 * `mcpshown.ts`, no second hider). Not secret masks, and kept: file content next to its path is sent empty, a string over `ARGS_STRING_MAX` is sent empty (never cut),
 * only plain objects and arrays are walked, and depth, nodes, strings and characters are bounded. Pure: no Electron, so it is unit tested.
 */
import type { AgentEvent } from '../adapters/types';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL, hideHeldInEvent } from './heldvalues';
import { canCross, heldAsSent, hideHeldText, hideMcpEvent, newSplitBudget, type SplitBudget } from './mcpshown';

/** the longest argument string the window gets (as `TOOL_COPY_MAX_CHARS` and `MCP_EDIT_READ`); a longer one is sent empty */
export const ARGS_STRING_MAX = 100_000;
/** the characters of all the strings of one call's arguments (an over-long string, sent empty, is not counted) */
export const ARGS_CHARS_MAX = 200_000;
/** the characters of all the object keys of one call's arguments */
export const ARGS_KEYS_MAX = 65_536;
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

interface Work { nodes: number; strings: number; chars: number; keys: number }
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
    spend(w, 'keys', k.length, ARGS_KEYS_MAX);
    if (skippedContent(o, k)) spend(w, 'strings', 1, ARGS_STRINGS_MAX);
    else scanArgs(o[k], depth + 1, w);
  }
}

/** The copy the window may get before anything is hidden: over-long strings and file content empty, a value too deep or not plain data the neutral sentence. */
function bounded(v: unknown, depth: number): unknown {
  if (typeof v === 'string') return overLimit(v) ? '' : v;
  if (v === null || typeof v !== 'object') return v;
  if (depth >= ARGS_DEPTH) return HELD_UNCHECKED_NEUTRAL;
  if (Array.isArray(v)) return Array.from(v, (x) => bounded(x, depth + 1));
  if (!plainObject(v)) return HELD_UNCHECKED_NEUTRAL;
  const o = v as Record<string, unknown>;
  return copyOf(o, (k) => (skippedContent(o, k) ? '' : bounded(o[k], depth + 1)));
}
/** defineProperty: an own `__proto__` key (JSON.parse makes one) stays a key, not the copy's prototype. `name`: the key in the copy. */
function copyOf(o: Record<string, unknown>, of: (k: string) => unknown, name: (k: string) => string = (k) => k): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const k of ownKeys(o)) Object.defineProperty(out, name(k), { value: of(k), enumerable: true, writable: true, configurable: true });
  return out;
}
/** Argument names the window reads (the chip, the Brain dock, a helper's block): the tools' own words, never hidden, so a chat whose values cannot be read keeps its chips. */
const PLAIN_KEYS = new Set(['path', 'file_path', 'filePath', 'file', 'filename', 'filepath', 'target_file', 'notebook_path', 'pattern', 'command', 'script', 'input', 'query', 'search',
  'description', 'prompt', 'agent_type', 'subagent_type', 'name', 'content']);
/** The keys of one object as the window gets them: a key that holds a held value is hidden like a text; two that become the same (or an existing key) are numbered, so no entry is lost. */
function keyNames(o: Record<string, unknown>, h: Hider): (k: string) => string {
  const taken = new Set(ownKeys(o)), next = new Map<string, number>();
  return (k) => {
    if (k.length < 4 || PLAIN_KEYS.has(k)) return k;
    const hidden = h.hide(k);
    if (hidden === k) return k;
    let name = hidden, n = next.get(hidden) ?? 1;
    while (taken.has(name)) name = `${hidden} (${++n})`;
    next.set(hidden, n);
    taken.add(name);
    return name;
  };
}

/** How one text is hidden (`whole`: Durbar joined it), and whether a held value can sit across a joined text's separator. */
interface Hider { hide(s: string, whole?: boolean): string; crosses(t: string, sep: string): boolean; /** a value can be in a number's text (`inNumber`) */ numbers: boolean }
/** Whether a value can be in a number's text: it has no printable ASCII character that a number's text lacks. Only a cost filter. */
const inNumber = (v: string): boolean => !/[!-*,/:-DF-`a-df-~]/.test(v);
/** A list as one text (`String(list)` with `sep` a comma; nested lists flattened), each string through `of`. */
const joined = (list: readonly unknown[], sep: string, of: (s: string) => string = (s) => s): string =>
  list.map((x) => (typeof x === 'string' ? of(x) : x === null || x === undefined ? '' : Array.isArray(x) ? joined(x, sep, of) : typeof x === 'object' ? '[object Object]' : String(x))).join(sep);
const isNumber = (x: unknown): boolean => typeof x === 'number' || typeof x === 'bigint';
/** Every text and number of a list, nested lists too, replaced by `mark`; an object in it is hidden by its own texts. */
const markList = (list: readonly unknown[], mark: string, h: Hider): unknown[] => list.map((x) => (typeof x === 'string' || isNumber(x) ? mark : Array.isArray(x) ? markList(x, mark, h) : hideIn(x, h)));
const hasNumber = (list: readonly unknown[]): boolean => list.some((x) => isNumber(x) || (Array.isArray(x) && hasNumber(x)));
/**
 * What replaces every word of a list, or undefined. A held value can sit across the words (`a,b` as `a` and `b`), and the window shows the list as one text: with commas (the
 * chip) or blanks (the Brain dock). So the joined text of the words AS SENT is hidden too, and must give what the hidden words joined give; when it does not, a value goes
 * over a separator (also one that overlaps a value inside a word) or is a number, and the whole list is hidden.
 */
function acrossWords(list: readonly unknown[], h: Hider): string | undefined {
  if (list.length === 1 && typeof list[0] === 'string') return undefined; // the joined text is the one word
  for (const sep of [',', ' ']) {
    const t = joined(list, sep);
    if (!h.crosses(t, sep) && !(sep === ',' && hasNumber(list))) continue; // a number is read only here
    const hidden = h.hide(t, true);
    if (hidden === t) continue;
    if (hidden === HELD_UNCHECKED_NEUTRAL) return hidden;
    if (hidden === HELD_MARK || hidden !== joined(list, sep, (s) => h.hide(s, true))) return HELD_MARK;
  }
  return undefined;
}

/** A number as the window shows it (`String`): one that holds a held value is hidden whole. A value has 4+ characters, so a shorter number is none. */
function hideNumber(v: number | bigint, h: Hider): unknown {
  const s = String(v);
  const hidden = s.length < 4 || !h.numbers ? s : h.hide(s);
  return hidden === s ? v : hidden === HELD_UNCHECKED_NEUTRAL ? hidden : HELD_MARK;
}

/** `inList`: this value is an element of a list, whose joined text already holds it. */
function hideIn(v: unknown, h: Hider, inList = false): unknown {
  if (typeof v === 'string') return h.hide(v);
  if (typeof v === 'number' || typeof v === 'bigint') return inList ? v : hideNumber(v, h);
  if (v === null || typeof v !== 'object') return v;
  if (Array.isArray(v)) {
    const mark = inList ? undefined : acrossWords(v, h);
    return mark === undefined ? v.map((x) => hideIn(x, h, true)) : markList(v, mark, h);
  }
  const o = v as Record<string, unknown>;
  return copyOf(o, (k) => hideIn(o[k], h), keyNames(o, h));
}

/** The held values of the session, or a reader of them (called once, never when the arguments are over a budget). */
export type HeldValues = readonly string[] | (() => readonly string[]);

/**
 * The arguments as the window may hold them. Same shape; numbers and keys are read too (`hideNumber`, `keyNames`). With no held value of 4+ characters no string is read. One split budget per call.
 * Never throws: past a budget or on a failure the arguments are `HELD_UNCHECKED_NEUTRAL`; unreadable held values replace every string, every number of 4+ characters and every key that is not a `PLAIN_KEYS` one by it.
 */
export function toolArgsAsSent(args: unknown, values: HeldValues = [], baseDir?: string): unknown {
  try {
    scanArgs(args, 0, { nodes: 0, strings: 0, chars: 0, keys: 0 });
    const plain = bounded(args, 0);
    let h: Hider;
    try {
      const vs = typeof values === 'function' ? values() : values;
      if (!vs.some((v) => typeof v === 'string' && v.length >= 4)) return plain;
      const budget: SplitBudget = newSplitBudget();
      h = { hide: (s, whole) => heldAsSent(s, vs, budget, baseDir, whole), crosses: (t, sep) => canCross(t, sep, vs, budget, baseDir), numbers: vs.some((v) => typeof v === 'string' && inNumber(v)) };
    } catch {
      h = { hide: () => HELD_UNCHECKED_NEUTRAL, crosses: () => true, numbers: true };
    }
    return hideIn(plain, h);
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}

/** The copy of a `toolCall` that has `args`, with them as sent (`toolArgsAsSent`); any other event is the same object. */
export function argsAsSentEvent<E extends AgentEvent>(e: E, values: HeldValues = [], baseDir?: string): E {
  if (e.type !== 'toolCall' || e.args === undefined) return e;
  return { ...e, args: toolArgsAsSent(e.args, values, baseDir) };
}

type Reader = (sessionId: string) => readonly string[];
const sameList = (a: readonly string[] | undefined, b: readonly string[] | undefined): boolean => a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/**
 * `make` (main's `outward`) run once for a tool call that several listeners send on (the window and the `DURBAR_LOG` sink): the hide can be slow for a hostile text. Only the
 * last event is kept, and only until its listeners are done (`later`, a microtask). It is used again only when every held-value reader `make` asked now gives the same values
 * (or throws again) and the event's own fields are the same objects, so a value that became held in between is hidden. A single listener pays no extra read.
 */
export function oncePerEvent<R extends Record<string, Reader>>(readers: R, make: (e: AgentEvent, r: R) => AgentEvent, later: (f: () => void) => void = queueMicrotask): (e: AgentEvent) => AgentEvent {
  let last: { e: AgentEvent; fields: AgentEvent; out: AgentEvent; reads: { of: Reader; id: string; v: readonly string[] | undefined }[] } | undefined;
  const again = (of: Reader, id: string): readonly string[] | undefined => { try { return of(id); } catch { return undefined; } };
  const sameFields = (a: object, b: object): boolean => { const x = Object.entries(a), y = b as Record<string, unknown>; return x.length === Object.keys(b).length && x.every(([k, v]) => y[k] === v); };
  return (e) => {
    if (e.type !== 'toolCall') return make(e, readers);
    if (last && last.e === e && sameFields(last.fields, e) && last.reads.every((x) => sameList(x.v, again(x.of, x.id)))) return last.out;
    const reads: NonNullable<typeof last>['reads'] = [];
    const noted = Object.fromEntries(Object.entries(readers).map(([k, of]) => [k, (id: string) => {
      const read: (typeof reads)[number] = { of, id, v: undefined }; // stays undefined when the reader throws
      reads.push(read);
      return (read.v = [...of(id)]);
    }])) as unknown as R;
    const fields = { ...e };
    const mine = (last = { e, fields, out: make(e, noted), reads });
    later(() => { if (last === mine) last = undefined; });
    return mine.out;
  };
}

/**
 * Main's one masked copy of an event (`outward`), for the window and the debug log: the arguments as sent, then MCP errors, card output and edits (`hideMcpEvent`), then status
 * and subagent error text (`hideHeldInEvent`). The arguments use the same reader as the MCP texts (`ofMcp`): it never unlocks the vault, and it throws while a value of the chat
 * could not be read (`lockedFor`), so they close with them.
 */
export function createOutward(held: { of: Reader; ofMcp: Reader; ofError: Reader }): (e: AgentEvent) => AgentEvent {
  return oncePerEvent({ mcp: (id: string) => held.ofMcp(id), text: (id: string) => held.of(id), error: (id: string) => held.ofError(id) },
    (e, v) => hideHeldInEvent(hideMcpEvent(argsAsSentEvent(e, () => v.mcp(e.sessionId)), v.mcp), v.text, v.error, hideHeldText));
}
