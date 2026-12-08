/**
 * Spec 120 T560 slice 2 (FR-441, FR-449), replacing spec 095 FR-030's mask (`convmask.ts`): the conversation search matches and shows a title or a message as the agent app
 * sent it, invisible and control characters as visible marks (`⟦U+202E⟧`, the window's own `markHidden` of `mdplain.js`), and the exact held values replaced by `••••••`
 * (`hideHeld`, `heldvalues.ts`). Never a new mask. The order is slice 1's (`activityaction.ts`): (1) `hideHeld` on the raw text, (2) `markHidden`, (3) any one-line
 * transform (done by the caller on what it cuts), (4) a last `hideHeld` over the shown form: each value as sent and as shown, and without its edge joiners (`shownForms`),
 * with the cut decided once from the text as sent (`looksCut(raw)`). The caller matches and cuts the text of step 4, so no match sits inside a held value and no excerpt
 * can cut one in half; a text derived from it (an excerpt, the jump head) goes through `last`, which is step 4 again for the transform the caller applied. Pure: no fs,
 * no network, no process, no log. Any failure throws and the caller drops the text (fail closed).
 */
import { hideHeld, looksCut, shownForms } from './heldvalues';

/** The part of the window's `DurbarMdPlain` (`src/renderer/mdplain.js`) this needs. */
export interface ShownLibs {
  markHidden(t: unknown): string;
  /** False when the shared list of hidden characters is missing: a mark could not be made. */
  hasShared?(): boolean;
}

/**
 * The cost of showing one text, estimated before it runs, in microseconds of the VPS (not a mask: the hide passes scale with the characters times the held values; measured
 * 2026-12-08 on the VPS: 20,000 characters took 0.05 ms with no value, 2.2 ms with 100 and 13.5 ms with 600, 20,000 zero-width spaces (160,000 marked characters) 6.7 ms with 20 values; the
 * estimate is about three times that, as the old mask's was): 0.1 per character for the linear passes and 0.003 per character for each held value (the old mask's per-value rate).
 */
export function shownWork(length: number, values: number | readonly string[] = 0): number {
  const nVals = typeof values === 'number' ? values : values.length;
  return Math.ceil(length * 0.1 + nVals * length * 0.003);
}
/** The most one text may cost (estimated, about 25 ms): a message's whole budget (`BUDGET.messageWork`). */
export const SHOWN_CALL_WORK = 25_000;

/** Thrown when showing a text would cost more than its budget: the caller shows nothing of that message and counts it (fail closed). */
export class ShownBudgetError extends Error {
  constructor() {
    super('shown budget');
  }
}

export interface Shown {
  /**
   * The text as sent, hidden and marked, held values hidden last. Throws when it cannot be done (`ShownBudgetError` over `budget`). `cut`: the caller cut the text
   * (the scan's step back to a blank at its cap), so its end is a cut whatever `looksCut` says.
   */
  text(raw: string, values: readonly string[], budget?: number, cut?: boolean): string;
  /**
   * Step 4 for a text derived from `text(...)`: held values hidden by each value as sent, as `then` shows it (`then` gets the marked form: the one-line step, `anchorKey`)
   * and without its edge joiners. `cut`: the text ends where a cut text ends (decided on the text as sent by the caller).
   */
  last(text: string, values: readonly string[], then: (marked: string) => string, cut: boolean): string;
}

export function createShown(libs: ShownLibs): Shown {
  if (!libs || typeof libs.markHidden !== 'function') throw new Error('no markHidden');
  const mark = (t: string): string => {
    if (typeof libs.hasShared === 'function' && !libs.hasShared()) throw new Error('shown failed'); // the list of hidden characters is missing
    const m = libs.markHidden(t);
    if (typeof m !== 'string') throw new Error('shown failed');
    return m;
  };
  const text = (raw: string, values: readonly string[], budget = SHOWN_CALL_WORK, cutBy = false): string => {
    const s = String(raw);
    const vals = values.filter((v): v is string => typeof v === 'string');
    let work = shownWork(s.length, vals);
    if (work > budget) throw new ShownBudgetError();
    const cut = cutBy || looksCut(s); // decided on the text as sent: marks make it longer, and a mark after a `…` hides it
    const marked = mark(hideHeld(s, vals, { cut }));
    work += shownWork(marked.length, vals); // the marks can make the text eight times longer, and the last hide reads all of it
    if (work > budget) throw new ShownBudgetError();
    return hideHeld(marked, shownForms(vals, mark), { cut });
  };
  const last = (t: string, values: readonly string[], then: (marked: string) => string, cut: boolean): string => {
    const vals = values.filter((v): v is string => typeof v === 'string');
    return hideHeld(t, shownForms(vals, (x) => then(mark(x))), { cut });
  };
  return { text, last };
}
