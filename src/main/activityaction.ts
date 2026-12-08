/**
 * Spec 120 T560 slice 1 (FR-441, FR-449): the activity log's action text for a row that is not a permission answer. It is what the sender wrote (a loop note,
 * a mode or limit change, an MCP restart: mostly Durbar's own words), made one line, hidden and control characters made
 * visible by the window's own `markHidden` (`mdplain.js`, loaded through `rendererScript`: one marker, no copy; `⟦U+202E⟧`), and the exact held values (FR-449) replaced by
 * `••••••`. The order: hide the text as sent, mark, make it one line the way `sanitizeActivityRow` does (`oneLine`, one copy: breaks and tabs to spaces, blank runs to one), and hide
 * LAST, by each value as sent AND by its shown form (marked, then one line): `a\u0001  b` in the action shows as `a⟦U+0001⟧ b`, the same as a held `a\u0001 b`.
 * Whether the text was cut (`looksCut`) is decided on the text as sent and given to the last hide: marks and the one-line step can shorten a 200+ character text or
 * put a mark after its `…`. Invariant: no text that shows the same as a held value is left. After the last hide only `sanitizeActivityRow` runs: its `oneLine` finds
 * nothing to change, its 160-character cut only drops the end (any text left was there before), and its `redact()` only puts `[redacted]` for a token-shaped word or
 * `[redacted:NAME]` for an env value (it gets the env), so it could make a held value only if that value holds such a marker as literal text. The shown form goes through
 * `hideHeld`'s own filter (4+ characters, not a never-secret word: a value shown as `ab` or `true` hides nothing more). A shown form without marks is the value's
 * whitespace form, already hidden; one with marks matches only text with the same marks, so no ordinary text is hidden more broadly. A joiner at the start or end of a value
 * is marked or kept by the action's text beside it, so the shown form of the value without its edge joiners (4+ characters) is looked for too. Fails closed: when the held values or the
 * marker cannot be read, the neutral sentence is stored, never the text. It runs no text: the action is data for a fixed script of the built tree.
 */
import { HELD_UNCHECKED_NEUTRAL, heldNow, hideHeld, looksCut } from './heldvalues';
import { rendererScript } from './convsearch';
import { oneLine } from '../shared/activity';

/** The joiners `markHidden` marks or keeps by their neighbours (U+200C, U+200D, U+FE0F), at the start or end of a value. */
const EDGE_JOINERS = /^[\u200c\u200d\ufe0f]+|[\u200c\u200d\ufe0f]+$/g;

interface MdPlainApi {
  markHidden(t: unknown): string;
  hasShared?(): boolean;
}

export function activityAction(action: unknown, held: () => readonly string[] = heldNow, baseDir?: string): string {
  try {
    const text = typeof action === 'string' ? action : action == null ? '' : String(action);
    const values = held();
    const hidden = hideHeld(text, values); // as sent: a value may hold a break, a tab or a control character
    const md = rendererScript<MdPlainApi>('mdplain.js', baseDir);
    if (typeof md.hasShared === 'function' && !md.hasShared()) return HELD_UNCHECKED_NEUTRAL; // the list of hidden characters is missing: a mark could not be made
    const shown = (t: string): string => oneLine(md.markHidden(t), Infinity); // one line the way the row cleaner makes it (breaks and tabs to spaces, blank runs to one)
    const core = (v: string): string[] => { const c = v.replace(EDGE_JOINERS, ''); return c !== v && c.length >= 4 ? [shown(c)] : []; }; // an edge joiner is marked or kept by the action's neighbours, not the value's
    const last = values.flatMap((v) => (typeof v === 'string' ? [v, shown(v), ...core(v)] : [])); // each value as sent and as it is shown: text that is spaced or broken differently can show the same as the value
    return hideHeld(shown(hidden), last, { cut: looksCut(text) }); // the last change here is a hide; whether the text was cut is decided as sent (marks and one line can make it look whole)
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}
