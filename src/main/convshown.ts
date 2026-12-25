/**
 * Spec 120 T560 slice 2 (FR-441, FR-449), replacing spec 095 FR-030's mask (`convmask.ts`): the conversation search matches and shows a title or a message as the agent app
 * sent it, invisible and control characters as visible marks (`⟦U+202E⟧`, the window's own `markHidden` of `mdplain.js`), and the exact held values replaced by `••••••`
 * (`hideHeld`, `heldvalues.ts`). Never a new mask. The order is slice 1's (`activityaction.ts`): (1) `hideHeld` on the raw text, (2) `markHidden`, (3) any one-line
 * transform (done by the caller on what it cuts), (4) a last `hideHeld` over the shown form: each value as sent and as shown, and without its edge joiners (`shownForms`),
 * with the cut decided once from the text as sent (`looksCut(raw)`). The caller matches and cuts the text of step 4, so no match sits inside a held value and no excerpt
 * can cut one in half; a text derived from it (an excerpt, the jump head) goes through `last`, which is step 4 again for the transform the caller applied. Pure: no fs,
 * no network, no process, no log. Any failure throws and the caller drops the text (fail closed).
 */
import { heldForms, hideForms, looksCut, shownForms } from './heldvalues';
import type { HeldForms } from './heldvalues';
import { unhide } from '../shared/redact';

/** The part of the window's `DurbarMdPlain` (`src/renderer/mdplain.js`) this needs. */
export interface ShownLibs {
  markHidden(t: unknown): string;
  /** False when the shared list of hidden characters is missing: a mark could not be made. */
  hasShared?(): boolean;
}

/** The estimated cost of looking for the forms of one value of `vlen` characters in a text of `len` characters (`indexOf` per form, extended by its period; with
 * `cut`, the cut-prefix automaton over the last `vlen` characters, measured at 0.026 us per character): linear in both. */
const scanWork = (len: number, vlen: number, cut: boolean): number => 1 + 0.0014 * len + (cut ? 0.06 * vlen : 0);
/** One hide pass over a text of `len` characters with the forms of each of `sources`. */
const passWork = (sources: readonly string[], len: number, cut: boolean): number => sources.reduce((w, x) => w + scanWork(len, x.length, cut), 0);

/**
 * The cost of showing one text (`text`), estimated before it runs, in microseconds of the VPS (not a mask: the hide passes scale with the characters, the held values
 * and their lengths). The forms of a set of held values are built once and kept (`createShown`'s cache: they come from Durbar's own settings, not from the text), so
 * a text pays only for being read: measured 2026-12-09 on the VPS (review of PR 2392), about 0.5 us per form and value, 0.0007 us per character of the text per
 * value and, at a cut end, 0.026 us per character of the value; the estimate is about twice that, plus 0.1 per character for the marks (`shownWork` counts a cut
 * end, before it is known). `text` makes two passes, the second with up to three forms of each value (as sent,
 * as shown, without edge joiners): the estimate counts four, at the length as sent, and one mark per hidden unit (`MARK_UNIT`). This is `text`'s first gate, before
 * any work; its second gate, before the second pass and the search, prices what the first hide and the marks made (review of PR 2392, round 9: `••••••` makes
 * a 4-character value 6 characters, and both it and a mark are characters the search folds one by one).
 */
export function shownWork(length: number, values: number | readonly string[] = 0, hidden = 0): number {
  const vals = typeof values === 'number' ? Array.from({ length: values }, () => '') : values;
  return Math.ceil(length * 0.1 + MARK_UNIT * hidden + 4 * passWork(vals, length, true));
}

/** The cost of marking one hidden UTF-16 unit (`markHidden`, measured 0.7 us for a zero-width space and up to 3.3 us for a joiner it keeps, as in 👨‍💻; twice that): priced before the marks, for every hidden unit (some are kept, as a ZWJ in an emoji). */
const MARK_UNIT = 6;
/**
 * The cost of searching one character the search folds one by one (`locateRanked`: a run of non-blank characters with one that is not ASCII, measured 0.65 to 1.2
 * us per character; twice that). Counted for the characters of such runs that the hide (`••••••`) and the marks (`⟦U+200B⟧`) add to the text as sent: the search of
 * the text as sent is the one main always had (review of PR 2392, rounds 8 and 9).
 */
const FOLD_UNIT = 2;
/**
 * The cost per character of a search that leaves the ASCII fast path (`foldMap` builds its map for every character once one run is not ASCII: measured 0.34 us per
 * character for 20,000 ASCII characters and one `••••••`; twice that): counted when the text as sent was all ASCII and the shown text is not.
 */
const MAP_UNIT = 0.7;
/** The characters of `s` in runs of non-blank characters that hold one that is not ASCII (what `locateRanked` folds one by one); one linear pass. */
export function foldedChars(s: string): number {
  let n = 0;
  for (const m of s.matchAll(/\S+/g)) if (/[^\x00-\x7f]/.test(m[0])) n += m[0].length;
  return n;
}
/** The hidden units of a text (`HIDDEN_CHARS`, one linear pass), counted before the marks are made. */
export const hiddenUnits = (s: string): number => s.length - unhide(s).length;
/** The most one text may cost (estimated, about 25 ms): a message's whole budget (`BUDGET.messageWork`). */
export const SHOWN_CALL_WORK = 25_000;

/** Thrown when showing a text would cost more than its budget: the caller shows nothing of that message and counts it (fail closed). */
export class ShownBudgetError extends Error {
  constructor() {
    super('shown budget');
  }
}

/** A message's budget, spent by `text` and each `last` (the excerpts and the jump head): over `budget`, `ShownBudgetError` before the work. */
export interface Meter { work: number; budget: number }

const spend = (meter: Meter | undefined, w: number): void => {
  if (!meter) return;
  meter.work += w;
  if (meter.work > meter.budget) throw new ShownBudgetError();
};

export interface Shown {
  /**
   * The text as sent, hidden and marked, held values hidden last. Throws when it cannot be done (`ShownBudgetError` over `budget`). `cut`: the caller cut the text
   * (the scan's step back to a blank at its cap), so its end is a cut whatever `looksCut` says.
   */
  text(raw: string, values: readonly string[], budget?: number, cut?: boolean, meter?: Meter): string;
  /**
   * Step 4 for a text derived from `text(...)`: held values hidden by each value as sent, as `then` shows it (`then` gets the marked form: the one-line step, `anchorKey`)
   * and without its edge joiners. `cut`: the text ends where a cut text ends (decided on the text as sent by the caller).
   */
  last(text: string, values: readonly string[], then: (marked: string) => string, cut: boolean): string;
  /** `last` for many texts with the same values and `then`: the forms are built once (spent on `meter` here), each text is spent on `meter` before it is read. */
  lastFor(values: readonly string[], then: (marked: string) => string, meter?: Meter): (text: string, cut: boolean) => string;
}

/** How many sets of held values `createShown` keeps the forms of (a scan reads one session at a time; titles come first, then the messages). */
const FORMS_KEPT = 16;

export function createShown(libs: ShownLibs): Shown {
  if (!libs || typeof libs.markHidden !== 'function') throw new Error('no markHidden');
  /** The forms of a set of held values, built once: for `text` (as sent; as shown) and for each `then` of `lastFor`. Keyed by the values themselves. */
  type Kept = { sent: HeldForms; shownSources: string[]; shown: HeldForms; last: Map<(m: string) => string, { sources: string[]; forms: HeldForms }> };
  const kept = new Map<string, Kept>();
  const keptFor = (vals: readonly string[]): Kept => {
    const key = JSON.stringify(vals); // one key per list: a join would make ['ab\u0000cd'] and ['ab', 'cd'] the same
    let k = kept.get(key);
    if (k) { kept.delete(key); kept.set(key, k); return k; } // most recently used last
    const shownSources = shownForms(vals, mark);
    k = { sent: heldForms(vals), shownSources, shown: heldForms(shownSources), last: new Map() };
    kept.set(key, k);
    if (kept.size > FORMS_KEPT) kept.delete(kept.keys().next().value as string);
    return k;
  };
  const mark = (t: string): string => {
    if (typeof libs.hasShared === 'function' && !libs.hasShared()) throw new Error('shown failed'); // the list of hidden characters is missing
    const m = libs.markHidden(t);
    if (typeof m !== 'string') throw new Error('shown failed');
    return m;
  };
  const text = (raw: string, values: readonly string[], budget = SHOWN_CALL_WORK, cutBy = false, meter?: Meter): string => {
    const s = String(raw);
    const vals = values.filter((v): v is string => typeof v === 'string');
    // gate 1, before any work: the first hide and the marks (20,000 zero-width spaces are refused here, before they become 160,000 characters)
    const hidden = hiddenUnits(s);
    const pre = shownWork(s.length, vals, hidden); // the second pass counted at the length as sent, three forms of each value
    if (pre > budget || (meter && meter.work + pre > meter.budget)) throw new ShownBudgetError();
    const cut = cutBy || looksCut(s); // decided on the text as sent: marks make it longer, and a mark after a `…` hides it
    const k = keptFor(vals);
    const marked = mark(hideForms(s, k.sent, { cut }));
    // gate 2, before the second hide and the search, on what the first hide and the marks made: `••••••` (6 for 4 or more) and each mark (`⟦U+200B⟧`) add
    // characters the search folds one by one; a kept joiner (an emoji's ZWJ or U+FE0F) adds none
    const folded = foldedChars(marked);
    const asciiAsSent = !/[^\x00-\x7f]/.test(s);
    const work = Math.ceil(s.length * 0.1 + MARK_UNIT * hidden + passWork(vals, s.length, cut) + FOLD_UNIT * Math.max(0, folded - foldedChars(s)) + (asciiAsSent && folded > 0 ? MAP_UNIT * marked.length : 0) + passWork(k.shownSources, marked.length, cut));
    if (work > budget || (meter && meter.work + work > meter.budget)) throw new ShownBudgetError();
    spend(meter, work);
    return hideForms(marked, k.shown, { cut });
  };
  const lastFor = (values: readonly string[], then: (marked: string) => string, meter?: Meter): ((t: string, cut: boolean) => string) => {
    const vals = values.filter((v): v is string => typeof v === 'string');
    const k = keptFor(vals);
    let l = k.last.get(then);
    if (!l) {
      const sources = shownForms(vals, (x) => then(mark(x)));
      l = { sources, forms: heldForms(sources) };
      if (k.last.size >= 4) k.last.clear(); // the scan passes two fixed transforms; a caller with a new one each time does not grow it
      k.last.set(then, l);
    }
    const { sources, forms } = l;
    return (t, cut) => {
      spend(meter, Math.ceil(t.length * 0.1 + passWork(sources, t.length, cut)));
      return hideForms(t, forms, { cut });
    };
  };
  const last = (t: string, values: readonly string[], then: (marked: string) => string, cut: boolean): string => lastFor(values, then)(t, cut);
  return { text, last, lastFor };
}
