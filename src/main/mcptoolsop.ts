/**
 * Spec 069 FR-032: `agents:mcpTools(id, name)`, the tools of one MCP server of a running session for the expanded row. Pure (no Electron):
 * a known agent, a valid server name, an adapter with `listMcpTools`, a running session; at most 500 tools, names cut at 128 characters,
 * each description reduced to its first line and cut at 200 characters; 10 s at most. Spec 120 T560 slice 4 (FR-441, FR-449): names, descriptions and the
 * error as the MCP server sent them, no mask, made the form the window shows (`shownText`), with the session's held values `••••••`.
 */
import type { OrgVerdict } from '../shared/orgpolicy';
import type { AdapterRouter } from '../adapters/router';
import type { AgentInfo, McpToolsResult } from '../shared/api';
import { HIDDEN_CHARS, cut } from '../shared/redact';
import { MCP_ERROR_MAX_CHARS } from './mcpmask';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL, NEVER_SECRET, echoForms, heldForms, hideForms, hideHeld, looksCut, shownForms, type HeldForms } from './heldvalues';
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
export const MCP_ERROR_READ = 4096;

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

/** The window's own marker (`mdplain.js`, through `rendererScript`: one definition, as slices 1 and 2). */
export interface MdPlainApi {
  markHidden(t: unknown): string;
  stripTerminal(t: unknown): string;
  /** the terminal sequences, one definition */
  TERMINAL: RegExp;
  hasShared?(): boolean;
}
const HIDDEN_ONE = new RegExp(`(?:${HIDDEN_CHARS.source})`, 'uy');
const HIDDEN_ANY = new RegExp(`(?:${HIDDEN_CHARS.source})|[\\u0000-\\u001f\\u007f-\\u009f]`, 'u');
const CONTROL_ONE = /[\u0000-\u001f\u007f-\u009f]/y;
const INTRO_ONE = /\x1b[[\]PX^_]/y;
/** Ruben's review of PR 2415: a blank other than the ordinary space (NBSP, U+2003, U+3000, ...) or a combining mark between two characters of a value is junk too */
const ODD_CHARS = '\\u00a0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000';
const ODD_ONE = new RegExp(`[${ODD_CHARS}]|\\p{M}`, 'uy');
/** any character a junk token starts with: a text with none needs no split search */
const JUNK_ANY = new RegExp(`(?:${HIDDEN_CHARS.source})|[\\u0000-\\u001f\\u007f-\\u009f${ODD_CHARS}]|\\p{M}`, 'u');
/** the places a match's first junk or blank can be at (an encoded blank is one too, through `ENC_ANY`, for a value's blank only) */
const ANCHOR = new RegExp(`(?:${HIDDEN_CHARS.source})|[\\s\\u0000-\\u001f\\u007f-\\u009f${ODD_CHARS}]|\\p{M}`, 'gu');
/** Review of PR 2419 (Paco 1): a blank as a URL or JSON echo spells it (`+`, `%20`, `%09`, `%C2%A0`, `\t`, `\u0009`, one or two backslashes); in a split word it is a blank */
const ENC_BLANK = '\\+|%(?:20|09|0[aAdD]|[cC]2%[aA]0|[eE]2%80%8[0-9aA]|[eE]3%80%80)|\\\\{1,2}(?:[tnr]|u(?:00(?:20|09|0[aAdD]|[aA]0)|200[0-9aA]|3000))';
const ENC_ONE = new RegExp(ENC_BLANK, 'y');
/** every whole encoded blank of a text (Paco's review of PR 2419, round 3: `+`, `%` or a backslash alone is no anchor, or encoded prose used up the budget) */
const ENC_ANY = new RegExp(ENC_BLANK, 'g');
/** Durbar's own mark (`⟦ESC⟧`, `⟦U+202E⟧`) cut before its end: dropped whole; any other `⟦` is the server's text (Ruben's review of PR 2415) */
const TRUNCATED_END = /⟦(?:E(?:SC?)?|L(?:F)?|C(?:R)?|T(?:AB?)?|U(?:\+[0-9A-F]{0,6})?)?(?= \[truncated\]$)/;
/** The work the split searches of ONE call (a whole tool list, or one error) may do together (steps, shared by every name and description); once it is spent, every
 *  later text with any junk character counts as holding a value and is hidden whole (fail closed); a plain text needs no search and is still shown. */
export const SPLIT_STEPS_MAX = 1_000_000;
/** What one call builds once from its held values and shares among its texts (Ruben's review of PR 2415: forms rebuilt per text cost seconds). */
interface CallForms {
  values: readonly string[];
  md: MdPlainApi;
  /** the first hide's forms (`heldForms`) */
  asSent: HeldForms;
  /** the last hide's forms (`shownForms` through the view), for a name (`true`) and for other text */
  shown: Map<boolean, HeldForms>;
  /** the split search's words and where a match can start */
  split: SplitWords;
}
/** One call's budget, shared by its texts (and the forms it built once). */
export interface SplitBudget { left: number; forms?: CallForms }
export const newSplitBudget = (): SplitBudget => ({ left: SPLIT_STEPS_MAX });
/** Test only (spec 120 T560 slice 4): the steps spent, the characters read, the junk places read and the form sets built, counted (never timed), since the last reset. */
export const splitWork = { steps: 0, read: 0, junk: 0, forms: 0, views: 0 };

/**
 * The words `splitHeld` looks for, and where a match can start: each echo form of each value (`echoForms`, as `hideHeld`; Ruben's review: a URL-encoded or JSON echo),
 * each run of blanks made one space, its own control and hidden characters deleted, 4+ characters, not a never-secret word. A match with junk in it has only plain
 * characters before its first junk or blank, so it starts `k` characters before a junk or blank place with the text there ending in the value's first `k` characters
 * (`k` at most the value's first blank): `starts` is keyed by those last one (k = 1) or two characters, `blankStarts` holds the `k` at a value's first blank only
 * (an ordinary space is never junk, it can only be a blank of the value).
 */
export interface SplitWords { words: string[]; starts: Map<string, Array<[number, number]>>; blankStarts: Map<string, Array<[number, number]>> }
export function splitWords(values: readonly string[]): SplitWords {
  const clean = (f: string): string => f.replace(new RegExp(ENC_BLANK, 'g'), ' ').replace(/\s+/g, ' ').replace(new RegExp(HIDDEN_ANY.source, 'gu'), '').replace(/ {2,}/g, ' ').trim();
  const words = [...new Set(values.filter((v) => typeof v === 'string').flatMap(echoForms).map(clean))].filter((w) => w.length >= 4 && !NEVER_SECRET.test(w));
  const starts = new Map<string, Array<[number, number]>>();
  const blankStarts = new Map<string, Array<[number, number]>>();
  const add = (m: Map<string, Array<[number, number]>>, key: string, e: [number, number]): void => { const l = m.get(key); if (l) l.push(e); else m.set(key, [e]); };
  words.forEach((w, wi) => {
    const fb = w.indexOf(' ');
    const last = Math.min(fb < 0 ? w.length : fb, w.length - 1);
    for (let k = 1; k <= last; k++) add(starts, w.slice(Math.max(0, k - 2), k), [wi, k]);
    if (fb > 0) add(blankStarts, w.slice(Math.max(0, fb - 2), fb), [wi, fb]);
  });
  return { words, starts, blankStarts };
}

/**
 * The lengths of the "junk" tokens that start at `i`: what the window drops or shows as a mark between two characters of a value, so a reader still reads the value:
 * one control character (TAB, CR, LF, ESC, a C1), one hidden character (zero-width, bidi, BOM: the shared `HIDDEN_CHARS`), an ESC with a sequence introducer (`\x1b[`
 * before digits: the CSI would eat the digits), a whole terminal sequence (`TERMINAL`), a blank other than the ordinary space or a combining mark (`ODD_ONE`).
 */
function junkAt(t: string, i: number, term: RegExp): number[] {
  const out: number[] = [];
  CONTROL_ONE.lastIndex = i; if (CONTROL_ONE.test(t)) out.push(1);
  HIDDEN_ONE.lastIndex = i; const h = HIDDEN_ONE.exec(t); if (h) out.push(h[0].length);
  INTRO_ONE.lastIndex = i; if (INTRO_ONE.test(t)) out.push(2);
  term.lastIndex = i; const m = term.exec(t); if (m && m[0].length) out.push(m[0].length);
  ODD_ONE.lastIndex = i; const o = ODD_ONE.exec(t); if (o) out.push(o[0].length);
  return out;
}

/**
 * Spec 120 T560 slice 4 (Paco's and Ruben's reviews of PR 2415, FR-449): whether `t` holds a held value with junk between its characters (any mix of `junkAt` tokens,
 * each choice tried: a lone ESC alone, `\x1b[` with its introducer, a whole sequence), so it reads as the value once the window drops or marks the junk; a blank of the
 * value matches any non-empty run of blanks and junk. `sw`: `splitWords`. A search starts only at a junk or blank place whose text before it is the start of a value
 * (plain text costs nothing); the junk tokens of each place are read once (a table). Every step comes out of the call's shared `budget`, and when it runs out the answer
 * is yes (fail closed). `cutEnd`: the text is a cut read, so a match of 4+ characters still open at its end counts too (a value's start before the cut), and an unfinished
 * `\x9d` or `\x9b` sequence at the end is junk up to the end.
 */
export function splitHeld(t: string, sw: SplitWords, terminal: RegExp, budget: SplitBudget, cutEnd = false): boolean {
  ENC_ANY.lastIndex = 0;
  if (!JUNK_ANY.test(t) && !ENC_ANY.test(t)) return false; // no junk and no encoded blank at all: the exact hides already ran
  if (budget.left <= 0) return true; // the call's budget is spent: hidden whole
  const term = new RegExp(terminal.source, 'y');
  const spend = (k: number): boolean => { splitWork.steps += k; budget.left -= k; return budget.left < 0; };
  const { words } = sw;
  for (const w of words) if (t.includes(w)) return true; // the value without its own hidden characters, whole
  if (spend(words.length)) return true;
  // an unfinished sequence at a cut end (Ruben's review of PR 2415): `\x9d` after the last terminator, `\x9b` with only parameters after it
  let lastStop = -1; let params = t.length;
  if (cutEnd) {
    lastStop = Math.max(t.lastIndexOf('\x07'), t.lastIndexOf('\x1b', t.length - 2), t.lastIndexOf('\x9c')); // an ESC that is the read's last character finishes nothing (Ruben's review of PR 2419)
    while (params > 0 && t.charCodeAt(params - 1) >= 0x20 && t.charCodeAt(params - 1) <= 0x3f) params--;
  }
  const table: Array<number[] | undefined> = new Array(t.length + 1);
  const tokensAt = (p: number): number[] => {
    let ks = table[p];
    if (ks) return ks;
    splitWork.junk++;
    ks = p < t.length ? junkAt(t, p, term) : [];
    if (cutEnd && ((t[p] === '\x9d' && p > lastStop) || (t[p] === '\x9b' && p + 1 >= params))) ks.push(t.length - p);
    table[p] = ks;
    return ks;
  };
  /** the positions a value's blank reaches from `from`: one or more junk tokens, ordinary spaces and encoded blanks (`ENC_BLANK`), in any mix */
  const blankRun = (from: Set<number>): Set<number> | undefined => {
    const out = new Set<number>();
    const stack = [...from];
    while (stack.length) {
      const p = stack.pop() as number;
      const ks = [...tokensAt(p)];
      if (t[p] === ' ') ks.push(1);
      ENC_ONE.lastIndex = p; const e = ENC_ONE.exec(t); if (e) ks.push(e[0].length);
      for (const k of ks) if (!out.has(p + k)) { out.add(p + k); stack.push(p + k); }
      if (spend(1)) return undefined;
    }
    return out;
  };
  /**
   * The positions `from` reaches by zero or more junk tokens where the value has no blank. Ordinary spaces may be in the run only when a junk token other than a line
   * end is in it too (review of PR 2419: Paco 2, `' \u200b'`, `'\t '`; round 4: an indented line, `'\n  '` or `' \n'`, is not a split, or indented descriptions used up
   * the budget). States: 0 the start; 1 spaces; 2 a junk token other than a line end (answer); 3 line ends only (answer); 4 spaces and line ends (not an answer).
   */
  const SPACE_NEXT = [1, 1, 2, 4, 4];
  const LINE_NEXT = [3, 4, 2, 3, 4];
  const closure = (from: Set<number>): Set<number> | undefined => {
    const seen = [new Set<number>(from), new Set<number>(), new Set<number>(), new Set<number>(), new Set<number>()];
    const stack: Array<[number, number]> = [...from].map((p) => [p, 0]);
    const go = (r: number, st: number): void => { if (!seen[st].has(r)) { seen[st].add(r); stack.push([r, st]); } };
    while (stack.length) {
      const [p, st] = stack.pop() as [number, number];
      const lineEnd = t[p] === '\n' || t[p] === '\r';
      for (const k of tokensAt(p)) go(p + k, lineEnd ? LINE_NEXT[st] : 2);
      if (t[p] === ' ') go(p + 1, SPACE_NEXT[st]);
      if (spend(1)) return undefined;
    }
    return new Set<number>([...from, ...seen[2], ...seen[3]]);
  };
  /** from `q`, the value's first `k` characters matched before it */
  const from = (w: string, q: number, k: number): boolean => {
    let states: Set<number> | undefined = new Set<number>([q]);
    for (let j = k; j < w.length && states.size; j++) {
      if (w[j] === ' ') { // a blank of the value: one or more blanks, junk tokens or encoded blanks
        if (cutEnd && j >= 4 && states.has(t.length)) return true; // the value runs past the cut read right before its blank (Ruben's review of PR 2419, round 3)
        states = blankRun(states);
        if (!states) return true;
        continue;
      }
      states = closure(states);
      if (!states) return true;
      if (cutEnd && j >= 4 && states.has(t.length)) return true; // the value runs past the cut read
      const next = new Set<number>();
      for (const p of states) if (t[p] === w[j]) next.add(p + 1);
      if (spend(states.size)) return true;
      states = next;
    }
    return states.size > 0;
  };
  let ends: [Int32Array, Int32Array] | undefined;
  /** the first place at or after `p` that is not a line end, and that is not an ordinary space or a line end (both tables made once per text, in linear work) */
  const runEnds = (p: number): [number, number] => {
    if (!ends) {
      const line = new Int32Array(t.length + 1);
      const blank = new Int32Array(t.length + 1);
      line[t.length] = blank[t.length] = t.length;
      for (let i = t.length - 1; i >= 0; i--) {
        const lb = t[i] === '\n' || t[i] === '\r';
        line[i] = lb ? line[i + 1] : i;
        blank[i] = lb || t[i] === ' ' ? blank[i + 1] : i;
      }
      ends = [line, blank];
    }
    return [ends[0][p], ends[1][p]];
  };
  /** the searches that start at `at`, with the value's first characters just before it (`map`: by the last one or two of them) */
  const tryAt = (at: number, map: Map<string, Array<[number, number]>>): boolean => {
    if (at === 0) return false;
    // round 4 (indented multi-line descriptions used up the budget): at a line end whose run of spaces and line ends goes on with a plain character, the closure reaches
    // only the places after the line ends (`e`), so only a value that goes on there with `t[e]` or a blank is tried; each skip is one step
    let nu: string | undefined;
    if (t[at] === '\n' || t[at] === '\r') {
      const [e, f] = runEnds(at);
      if (f < t.length && !JUNK_ANY.test(String.fromCodePoint(t.codePointAt(f) as number))) nu = t[e];
    }
    for (const key of [t[at - 1], at > 1 ? t.slice(at - 2, at) : undefined]) {
      const list = key === undefined ? undefined : map.get(key);
      if (!list) continue;
      for (const [wi, k] of list) {
        const w = words[wi];
        if (spend(1)) return true; // a skip costs a step too (Ruben's review of PR 2419, round 5: uncounted skips let a hostile list run for minutes)
        if (nu !== undefined && w[k] !== ' ' && w[k] !== nu) continue;
        if (at - k < 0 || !t.startsWith(w.slice(0, k), at - k)) continue;
        if (spend(k) || from(w, at, k)) return true;
      }
    }
    return false;
  };
  ANCHOR.lastIndex = 0;
  for (let m = ANCHOR.exec(t); m; m = ANCHOR.exec(t)) {
    const q = m.index;
    const space = t[q] === ' ';
    // an ordinary space alone is only a blank of the value; before a junk place it may start a run with junk (Paco 2): a search starts at the first space too
    let q0 = q;
    // back over spaces and line ends before a junk token other than a line end (round 4: a line end alone does not reach back, an indent or a trailing space is no split)
    if (!space && t[q] !== '\n' && t[q] !== '\r') while (q0 > 0 && (t[q0 - 1] === ' ' || t[q0 - 1] === '\n' || t[q0 - 1] === '\r')) q0--;
    const map = space ? sw.blankStarts : sw.starts;
    if (tryAt(q, map) || (q0 < q && tryAt(q0, sw.starts))) return true;
  }
  // an encoded blank is a place for a value's blank only (`blankStarts`), as an ordinary space
  ENC_ANY.lastIndex = 0;
  for (let m = ENC_ANY.exec(t); m; m = ENC_ANY.exec(t)) {
    if (tryAt(m.index, sw.blankStarts)) return true;
  }
  return false;
}

/** The forms of the call (built once, kept with its budget; built again only for other values or another marker). */
function callForms(md: MdPlainApi, values: readonly string[], budget: SplitBudget): CallForms {
  const f = budget.forms;
  if (f && f.values === values && f.md === md) return f;
  splitWork.forms++;
  const made: CallForms = { values, md, asSent: heldForms(values), shown: new Map(), split: splitWords(values) };
  budget.forms = made;
  return made;
}

/** Every encoded blank `ENC_BLANK` knows, in lower case (one or two backslashes), for `encTail`. */
const ENC_SPELLINGS: readonly string[] = (() => {
  const hex = ['20', '09', '0a', '0d', 'c2%a0', ...Array.from({ length: 11 }, (_x, i) => 'e2%80%8' + i.toString(16)), 'e3%80%80'].map((h) => '%' + h);
  const esc = ['t', 'n', 'r', ...['0020', '0009', '000a', '000d', '00a0', ...Array.from({ length: 11 }, (_x, i) => '200' + i.toString(16)), '3000'].map((h) => 'u' + h)];
  return [...hex, ...esc.flatMap((s) => ['\\' + s, '\\\\' + s])];
})();
/** The length of an unfinished encoded blank at the end of `t` (`%2`, `\\`, `\\u00`), or 0 (Ruben's review of PR 2419, round 4: a cut inside one). */
export function encTail(t: string): number {
  for (let n = Math.min(11, t.length); n >= 1; n--) {
    const s = t.slice(-n).toLowerCase();
    if (ENC_SPELLINGS.some((sp) => sp.length > n && sp.startsWith(s))) return n;
  }
  return 0;
}

/**
 * Spec 120 T560 slice 4 (FR-441, FR-449; reviews of PR 2415): a server's text as the window shows it, at most `max` characters. The order of slices 1 and 2: hide the
 * held values in the text as sent; make the shown form (terminal sequences out with the one `TERMINAL` of `mdplain.js`, as the window's `clearShown` does, then each hidden
 * character as its mark); hide again by each value as sent and as shown (`shownForms`). A tool NAME keeps its terminal sequences as marks (`keepTerminal`): it is also the
 * tool's identity for the off switch, so `del\x1b[0mete` must not become the other tool `delete` (the window's `toolName` then finds no escape left to drop). Then a check
 * (`splitHeld`): if the text as sent still holds a held value with control, hidden or escape characters between its characters, in any way the window could drop or mark
 * them, the whole text is `••••••` (slices 1 and 2 accept a value in pieces with marks as not the value; here the old mask hid such a token-shaped value, so this list
 * keeps it hidden). Hide before the cut (a value across it leaves no head); a mark the cut splits is dropped whole. The forms are built once per call (`callForms`).
 * Throws when the marker has no shared list of hidden characters (the caller fails closed).
 */
export function shownText(md: MdPlainApi, text: string, values: readonly string[], max: number, read: number, budget: SplitBudget, keepTerminal = false): string {
  if (typeof md.hasShared === 'function' && !md.hasShared()) throw new Error('no shared hidden-character list');
  const view = (t: string): string => md.markHidden(keepTerminal ? t : md.stripTerminal(t));
  let raw = text.slice(0, read); // at most `read` characters (a longer text is a cut read)
  if (raw.length < text.length && /[\ud800-\udbff]$/.test(raw)) raw = raw.slice(0, -1); // never half a surrogate pair (Ruben's review of PR 2415)
  splitWork.read += raw.length;
  const cutTail = text.length > raw.length;
  const cutRaw = cutTail || looksCut(raw);
  const forms = callForms(md, values, budget);
  let last = forms.shown.get(keepTerminal);
  if (!last) { last = heldForms(shownForms(values, view)); forms.shown.set(keepTerminal, last); }
  const asSent = hideForms(raw, forms.asSent);
  // the split check first: a text hidden whole needs no shown form (review of PR 2419, Ruben 4: hostile lists spent seconds on marks they then hid)
  if (splitHeld(asSent, forms.split, md.TERMINAL, budget, cutTail)) return HELD_MARK;
  // a cut inside an encoded blank (`%2`, `\\`, `\\u00` at the end of a cut read): the text before it ends where the value's blank was, so it is checked as a cut read
  // that ends there, by the split check and by the exact forms (Ruben's review of PR 2419, round 4)
  const tail = cutRaw ? encTail(asSent) : 0;
  if (tail) {
    const head = asSent.slice(0, -tail);
    if (splitHeld(head, forms.split, md.TERMINAL, budget, true) || hideForms(head, forms.asSent, { cut: true }) !== head) return HELD_MARK;
  }
  splitWork.views++;
  const out = hideForms(view(asSent), last, { cut: cutRaw });
  return cut(out, max).replace(TRUNCATED_END, '');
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
