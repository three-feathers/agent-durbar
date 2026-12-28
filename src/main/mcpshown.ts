/**
 * Spec 120 T560 slice 5 (FR-441, FR-449): an MCP server's or agent app's text as it was sent, in the form the window shows it, with only the exact held values
 * `••••••`. One module for every MCP sink (the tool list of slice 4, a server's status error, a failed or finished tool card, replayed history, a file edit's
 * paths and diffs, the context report's names, the restart, end, resume and sign-in errors): `shownText` and the split check `splitHeld` moved here from
 * `mcptoolsop.ts` unchanged (reviews of PR 2415 and 2419) and are reused, not copied. The order is always: hide, then the form the window shows, hide again, then
 * Durbar's own size cut (a value across a cut leaves no head). The work per text is bounded by counted steps (`SplitBudget`), never by time. Pure: no Electron.
 */
import type { AgentEvent } from '../adapters/types';
import { classifyMcpCall } from '../shared/mcpcall';
import type { EditInfo } from '../shared/edits';
import { HIDDEN_CHARS, cut } from '../shared/redact';
import { HELD_MARK, HELD_UNCHECKED_NEUTRAL, NEVER_SECRET, echoForms, heldForms, hideForms, hideHeld, cutEndOf, looksCut, shownForms, type HeldForms } from './heldvalues';
import { rendererScript } from './convsearch';

/** the 300 characters an error shows (spec 019 FR-021) */
export const MCP_ERROR_MAX_CHARS = 300;
/** Spec 058 FR-067: a failed MCP tool card's output is cut here, after the hide; the card shows 20 000 characters. */
export const MCP_CARD_MAX_CHARS = 50_000;
/** How much of an error is read (a held value that runs past the 300 shown, with junk, and a cut read). */
export const MCP_ERROR_READ = 4096;
/** A card's output is read this far past its cut, so a value across the cut is hidden whole before it. */
export const MCP_CARD_READ = MCP_CARD_MAX_CHARS + 4096;
/** One path or diff of an edit (the adapter cuts each diff at 20,000 characters). */
export const MCP_EDIT_READ = 100_000;
/** The longest error text that is read and shown (`hideHeldText`). */
export const HIDE_TEXT_READ = 100_000;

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
export const TRUNCATED_END = /⟦(?:E(?:SC?)?|L(?:F)?|C(?:R)?|T(?:AB?)?|U(?:\+[0-9A-F]{0,6})?)?(?= \[truncated\]$)/;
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
  /** each value alone, for `splitOverlap` (made when first needed) */
  ones?: OneValue[];
  /** the split words of several values together, by which values (`splitOverlap`) */
  unions?: Map<string, SplitWords>;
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
 * `\x9d` or `\x9b` sequence at the end is junk up to the end. `exact`: the values' exact forms, for a text an adapter cut: a match open at its end that those forms hide
 * themselves (a value's start with no junk in it) is no split.
 */
export function splitHeld(t: string, sw: SplitWords, terminal: RegExp, budget: SplitBudget, cutEnd = false, exact?: HeldForms): boolean {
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
  const openEnds = new Map<number, boolean>();
  /** whether the exact forms hide everything from `s` to the cut end */
  const hiddenEnd = (s: number): boolean => {
    if (!exact) return false;
    let yes = openEnds.get(s);
    if (yes === undefined) { yes = !spend(t.length - s) && hideForms(t.slice(s), exact, { cut: true }) === HELD_MARK; openEnds.set(s, yes); }
    return yes;
  };
  /** from `q`, the value's first `k` characters matched before it */
  const from = (w: string, q: number, k: number): boolean => {
    let states: Set<number> | undefined = new Set<number>([q]);
    for (let j = k; j < w.length && states.size; j++) {
      if (w[j] === ' ') { // a blank of the value: one or more blanks, junk tokens or encoded blanks
        if (cutEnd && j >= 4 && states.has(t.length) && !hiddenEnd(q - k)) return true; // the value runs past the cut read right before its blank (Ruben's review of PR 2419, round 3)
        states = blankRun(states);
        if (!states) return true;
        continue;
      }
      states = closure(states);
      if (!states) return true;
      if (cutEnd && j >= 4 && states.has(t.length) && !hiddenEnd(q - k)) return true; // the value runs past the cut read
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

/** How a text ends: whole; `read`: it goes on after what was read; `cut`: an adapter may have cut it (`looksCut`). */
type TextEnd = false | 'read' | 'cut';
/** `splitHeld` for a text with that end. A `cut` text is searched up to its cut (`cutEndOf`: before a last ellipsis and what shows nothing), as `hideForms` does (issue #2443). */
function splitAt(md: MdPlainApi, t: string, sw: SplitWords, exact: HeldForms, budget: SplitBudget, end: TextEnd): boolean {
  return end === 'cut' ? splitHeld(t.slice(0, cutEndOf(t).end), sw, md.TERMINAL, budget, true, exact) : splitHeld(t, sw, md.TERMINAL, budget, end === 'read');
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
 * keeps it hidden). So is a text with a split value that shares characters with a value hidden exactly (`splitOverlap`). Hide before the cut (a value across it leaves no head); a mark the cut splits is dropped whole. The forms are built once per call (`callForms`).
 * Throws when the marker has no shared list of hidden characters (the caller fails closed).
 */
export function shownText(md: MdPlainApi, text: string, values: readonly string[], max: number, read: number, budget: SplitBudget, keepTerminal = false, whole = false): string {
  if (typeof md.hasShared === 'function' && !md.hasShared()) throw new Error('no shared hidden-character list');
  const view = (t: string): string => md.markHidden(keepTerminal ? t : md.stripTerminal(t));
  let raw = text.slice(0, read); // at most `read` characters (a longer text is a cut read)
  if (raw.length < text.length && /[\ud800-\udbff]$/.test(raw)) raw = raw.slice(0, -1); // never half a surrogate pair (Ruben's review of PR 2415)
  splitWork.read += raw.length;
  const cutTail = text.length > raw.length;
  const cutRaw = cutTail || (!whole && looksCut(raw)); // `whole`: the caller made the text itself (a joined list), so no adapter cut it
  const end: TextEnd = cutTail ? 'read' : cutRaw ? 'cut' : false;
  const forms = callForms(md, values, budget);
  let last = forms.shown.get(keepTerminal);
  if (!last) { last = heldForms(shownForms(values, view)); forms.shown.set(keepTerminal, last); }
  const opts = whole ? { cut: false } : {};
  const asSent = hideForms(raw, forms.asSent, opts);
  // the split check first: a text hidden whole needs no shown form (review of PR 2419, Ruben 4: hostile lists spent seconds on marks they then hid)
  if (splitAt(md, asSent, forms.split, forms.asSent, budget, end)) return HELD_MARK;
  // issue #2443: a hide above may have broken a longer value that is split, so that the check just made no longer sees it
  if (asSent !== raw && splitOverlap(md, raw, forms, budget, opts, end)) return HELD_MARK;
  // a cut inside an encoded blank (`%2`, `\\`, `\\u00` at the end of a cut read): the text before it ends where the value's blank was, so it is checked as a cut read
  // that ends there, by the split check and by the exact forms (Ruben's review of PR 2419, round 4)
  const body = (t: string): string => (end === 'cut' ? t.slice(0, cutEndOf(t).end) : t);
  const tail = cutRaw ? encTail(body(asSent)) : 0;
  if (tail) {
    const head = body(asSent).slice(0, -tail);
    if (splitHeld(head, forms.split, md.TERMINAL, budget, true) || hideForms(head, forms.asSent, { cut: true }) !== head
      || (asSent !== raw && splitOverlap(md, body(raw).slice(0, -tail), forms, budget, { cut: true }, 'read'))) return HELD_MARK;
  }
  splitWork.views++;
  const out = hideForms(view(asSent), last, { cut: cutRaw });
  return cut(out, max).replace(TRUNCATED_END, '');
}


/** One held value alone: its exact forms, its split words, and which other values share characters with it (`shares`, asked once per pair). */
interface OneValue { value: string; exact: HeldForms; split: SplitWords; shares: Map<OneValue, boolean> }
/** Whether two values can share characters of a text: one form in the other, or the end of one is the start of the other (long forms are taken as sharing: it only costs work). */
function shares(a: OneValue, b: OneValue): boolean {
  const known = a.shares.get(b);
  if (known !== undefined) return known;
  // compared without blanks: a blank of one value matches junk or a tab inside the other, which has none there
  const bare = (o: OneValue): string[] => o.split.words.map((w) => w.replace(/ /g, ''));
  const other = bare(b);
  const meets = (x: string, y: string): boolean => { for (let k = Math.min(x.length, y.length); k > 0; k--) if (x.endsWith(y.slice(0, k))) return true; return false; };
  const yes = bare(a).some((x) => other.some((y) => x.length + y.length > 2000 || x.includes(y) || y.includes(x) || meets(x, y) || meets(y, x)));
  a.shares.set(b, yes);
  return yes;
}
/** Whether `hideForms` could hide anything of this value: a cheap test first, so a text is read once per value only when it may hold it. */
function mayHold(text: string, o: OneValue, cut: boolean): boolean {
  // a match holds every non-blank part of its form as it is; a cut one holds at least the form's start
  const part = (f: string): string => (cut ? f.split(' ', 1)[0].slice(0, 4) : f.split(' ').reduce((a, b) => (b.length > a.length ? b : a)));
  return o.exact.blank.some((f) => text.includes(part(f))) || o.exact.exact.some((f) => text.includes(cut ? f.slice(0, 4) : f));
}
/**
 * The exact hide of one value breaks the match of another that shares its characters and is split by junk (`Bearer x` in a split `Bearer x,y`), and the rest of that one would
 * stay readable. So each value that shares characters with one found in the text is searched in the text as sent (`splitHeld`, the call's budget): one that also occurs exactly
 * by itself, after only its own exact matches are hidden; all the others, which have none, in one search together.
 */
function splitOverlap(md: MdPlainApi, text: string, call: CallForms, budget: SplitBudget, opts: { cut?: boolean }, end: TextEnd): boolean {
  ENC_ANY.lastIndex = 0;
  if (!JUNK_ANY.test(text) && !ENC_ANY.test(text)) return false;
  const ones = (call.ones ??= [...new Set(call.values)].filter((v) => typeof v === 'string' && v.length >= 4).map((value) => ({ value, exact: heldForms([value]), split: splitWords([value]), shares: new Map() })));
  const own = ones.map((o) => (mayHold(text, o, false) ? hideForms(text, o.exact, { cut: false }) : text));
  const cut = opts.cut !== false && looksCut(text);
  const found = ones.filter((o, i) => own[i] !== text || (cut && mayHold(text, o, true) && hideForms(text, o.exact, opts) !== text));
  if (!found.length) return false;
  const rest: OneValue[] = [];
  for (let i = 0; i < ones.length; i++) {
    const o = ones[i];
    if (!found.some((g) => g !== o && shares(o, g))) continue;
    if (own[i] === text) rest.push(o);
    else if (splitAt(md, own[i], o.split, call.asSent, budget, end)) return true;
  }
  if (!rest.length) return false;
  const key = rest.map((o) => ones.indexOf(o)).join();
  const unions = (call.unions ??= new Map());
  let union = unions.get(key);
  if (!union) { union = splitWords(rest.map((o) => o.value)); unions.set(key, union); }
  return splitAt(md, text, union, call.asSent, budget, end);
}

/**
 * For a caller that hides the held values itself before `shownText` (a name with its control characters stripped): whether that hide of `text`, the text as sent, breaks a
 * longer value that is split (`splitOverlap`); such a text is hidden whole.
 */
export function heldOverlap(text: string, md: MdPlainApi, values: readonly string[], budget: SplitBudget): boolean {
  const forms = callForms(md, values, budget);
  return hideForms(text, forms.asSent) !== text && splitOverlap(md, text, forms, budget, {}, looksCut(text) ? 'cut' : false);
}

/**
 * Issue #2443: `hideHeld` for an error or other text of a server or agent app that is hidden as sent and may be read again later (a start's error, `failText`, a status error):
 * the split check runs on the text BEFORE the hide, because the hide can break a longer value that is split, and no later reader could find the rest. A text with a split value
 * is `••••••` whole, any other is what `hideHeld` gives. Only a text with a junk character or an encoded blank (also one cut at the end) can hold a split value; the others cost
 * nothing more. While a value is held, a text over `cap` characters, with junk or not, is not read and not shown (`HELD_UNCHECKED_NEUTRAL`): it would hold main for seconds. Throws when the
 * window's marker cannot be loaded (callers fail closed).
 */
export function hideHeldText(text: string, values: readonly string[], baseDir?: string, cap = HIDE_TEXT_READ): string {
  if (!values.some((v) => typeof v === 'string' && v.length >= 4)) return hideHeld(text, values); // nothing to look for: as sent, however long
  if (text.length > cap) return HELD_UNCHECKED_NEUTRAL;
  ENC_ANY.lastIndex = 0;
  const maySplit = JUNK_ANY.test(text) || ENC_ANY.test(text) || encTail(text.slice(0, cutEndOf(text).end)) > 0;
  if (maySplit && shownText(shownMd(baseDir), text, values, Infinity, Infinity, newSplitBudget()) === HELD_MARK) return HELD_MARK;
  return hideHeld(text, values);
}

/**
 * Spec 120 T560 slice 6 (FR-441, FR-449): a tool call's argument string as it was sent, only the held values `••••••`: no mark is added and nothing is stripped (the
 * window makes its own). The exact values are hidden in the text as sent (`asSent`, also inside a terminal sequence: the chip does not strip one). `shownText` must then
 * account for nothing more, in the marked form the chip shows (sequences kept) and, for a text with sequences, in the stripped form too; otherwise (a value split by junk,
 * or one only a shown form holds) the whole string is `••••••` (`shownText` also finds a split value that a hide broke, `splitOverlap`). `whole`: Durbar joined the text itself, so the rule for a text an adapter
 * cut (`looksCut`) is off. Fails closed: `HELD_UNCHECKED_NEUTRAL`.
 */
export function heldAsSent(text: string, values: readonly string[], budget: SplitBudget, baseDir?: string, whole = false): string {
  try {
    const md = shownMd(baseDir);
    const forms = callForms(md, values, budget).asSent;
    const opts = whole ? { cut: false } : {};
    const asSent = hideForms(text, forms, opts);
    const nothingMore = (keep: boolean): boolean => {
      const shown = shownText(md, text, values, Infinity, Infinity, budget, keep, whole);
      if (shown === HELD_MARK && asSent.length > HELD_MARK.length && keep) return false; // hidden whole: no marks to make
      return shown === md.markHidden(keep ? asSent : md.stripTerminal(asSent)).replace(TRUNCATED_END, '');
    };
    if (!nothingMore(true) || (md.stripTerminal(asSent) !== asSent && !nothingMore(false))) return HELD_MARK;
    return asSent;
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}

/**
 * Whether a held value can sit across the separator `sep` (a comma or a space) of a joined text at all: only when a form of a value has it, or when the text has junk (a
 * terminal sequence can swallow the separator, and a space beside junk is part of a split). Otherwise reading the joined text finds only what each word already showed.
 */
export function canCross(text: string, sep: string, values: readonly string[], budget: SplitBudget, baseDir?: string): boolean {
  try {
    const { asSent, split } = callForms(shownMd(baseDir), values, budget);
    return JUNK_ANY.test(text) || [asSent.blank, asSent.exact, split.words].some((l) => l.some((f) => f.includes(sep)));
  } catch {
    return true;
  }
}

/** The window's own marker (`mdplain.js`, through `rendererScript`: the built tree by default; `baseDir` is a test's source tree). Throws when it cannot be loaded (callers fail closed). */
export const shownMd = (baseDir?: string): MdPlainApi => rendererScript<MdPlainApi>('mdplain.js', baseDir);

/**
 * One MCP text in the form the window shows, held values `••••••`, cut to `max` after the hide, one `budget` for the event it belongs to. Fails closed: when the held
 * values or the marker cannot be read, `HELD_UNCHECKED_NEUTRAL`, never the text.
 */
export function shownMcp(text: unknown, values: readonly string[] | (() => readonly string[]), max: number, read: number, budget: SplitBudget = newSplitBudget(), baseDir?: string, keepTerminal = false): string {
  try {
    const vs = typeof values === 'function' ? values() : values;
    return shownText(shownMd(baseDir), typeof text === 'string' ? text : String(text), vs, max, read, budget, keepTerminal);
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}

/** A server's or an op's error text (300 characters): undefined for no text. */
export function shownError(text: unknown, values: readonly string[] | (() => readonly string[]), budget?: SplitBudget, baseDir?: string): string | undefined {
  return text === undefined || text === null ? undefined : shownMcp(text, values, MCP_ERROR_MAX_CHARS, MCP_ERROR_READ, budget, baseDir);
}

/** An op's error (restart, end, resume, sign in): as `shownError`, but the op's own sentence when there is no text or the values could not be read: it says more than the neutral one. */
export function shownOpError(text: unknown, values: readonly string[] | (() => readonly string[]), own: string): string {
  const t = shownError(text, values)?.trim();
  return !t || t === HELD_UNCHECKED_NEUTRAL ? own : t;
}

/** A file edit's paths and diffs, each shown (`shownText`), the held values hidden; the same object when there are no values (the adapter's own `redact()` already ran). */
export function shownEdit(edit: EditInfo, values: readonly string[] | (() => readonly string[]), budget: SplitBudget = newSplitBudget(), baseDir?: string): EditInfo {
  if (!edit || !Array.isArray(edit.files)) return edit;
  let vals: readonly string[] | undefined;
  try { vals = typeof values === 'function' ? values() : values; } catch { vals = undefined; }
  if (vals && !vals.some((v) => typeof v === 'string' && v.length >= 4)) return edit;
  const m = (s: string): string => (vals ? shownMcp(s, vals, Infinity, MCP_EDIT_READ, budget, baseDir) : HELD_UNCHECKED_NEUTRAL);
  return { ...edit, files: edit.files.map((f) => ({ ...f, path: m(String(f.path)), ...(typeof f.diff === 'string' ? { diff: m(f.diff) } : {}), ...(typeof f.movedTo === 'string' ? { movedTo: m(f.movedTo) } : {}) })) };
}

/**
 * Spec 019 FR-022, spec 120 FR-449: the copy of an event that may leave main: an `mcp` event with its server errors shown; a `toolCall` that names an `mcpServer` (update,
 * complete or failed, not the start) with its `output` shown and cut to `MCP_CARD_MAX_CHARS` after the hide (spec 058 FR-067); a failed one with a policy refusal gets
 * `mcpCall: 'policy'` (FR-193, from the hidden text, the word only); a `toolCall`'s `edit` (any phase) with its paths and diffs shown (spec 005 FR-024). Any other event is the
 * same object. The held values come from `valuesFor` once, when needed; unreadable, the neutral sentence takes the text's place.
 */
export function hideMcpEvent<E extends AgentEvent>(e: E, valuesFor: (sessionId: string) => readonly string[], baseDir?: string): E {
  let vals: readonly string[] | undefined;
  const values = (): readonly string[] => (vals ??= valuesFor(e.sessionId));
  if (e.type === 'mcp') {
    if (!e.servers.some((x) => x.error !== undefined)) return e;
    const budget = newSplitBudget();
    return { ...e, servers: e.servers.map((x) => (x.error === undefined ? x : { ...x, error: shownError(x.error, values, budget, baseDir) })) };
  }
  if (e.type !== 'toolCall') return e;
  let out: AgentEvent = e;
  const budget = newSplitBudget();
  if (e.phase !== 'start' && e.mcpServer && e.output !== undefined) out = { ...e, output: shownMcp(e.output, values, MCP_CARD_MAX_CHARS, MCP_CARD_READ, budget, baseDir) };
  if (e.phase === 'failed' && e.mcpServer && out.type === 'toolCall' && classifyMcpCall(out.output) === 'policy') out = { ...out, mcpCall: 'policy' };
  if (e.edit) out = { ...out, edit: shownEdit(e.edit, values, budget, baseDir) };
  return out as E;
}

/** Spec 058 FR-067: replayed history (a resumed session) with every failed tool's output shown like a live MCP card; other items are the same objects. One budget per item. */
export function hideMcpHistory<H extends { items: { type: string; failed?: boolean; output?: string }[] }>(h: H, values: readonly string[] | (() => readonly string[]), baseDir?: string): H {
  return { ...h, items: h.items.map((it) => (it.type === 'tool' && it.failed && it.output !== undefined ? { ...it, output: shownMcp(it.output, values, MCP_CARD_MAX_CHARS, MCP_CARD_READ, newSplitBudget(), baseDir) } : it)) };
}
