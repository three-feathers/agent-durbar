/**
 * Spec 120 T560 slice 1 (FR-441, FR-449): the activity log's action text for a row that is not a permission answer. It is what the sender wrote (a loop note,
 * a mode or limit change, an MCP restart: mostly Durbar's own words), made one line, hidden and control characters made
 * visible by the window's own `markHidden` (`mdplain.js`, loaded through `rendererScript`: one marker, no copy; `⟦U+202E⟧`), and the exact held values (FR-449) replaced by
 * `••••••`. The order: hide the text as sent, mark, make it one line the way `sanitizeActivityRow` does (`oneLine`, one copy: breaks and tabs to spaces, blank runs to one), and hide
 * LAST. Invariant: nothing runs after the last hide that could join text into a held value (the row cleaner is then a no-op). Fails closed: when the held values or the
 * marker cannot be read, the neutral sentence is stored, never the text. It runs no text: the action is data for a fixed script of the built tree.
 */
import { HELD_UNCHECKED_NEUTRAL, heldNow, hideHeld } from './heldvalues';
import { rendererScript } from './convsearch';
import { oneLine } from '../shared/activity';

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
    return hideHeld(oneLine(md.markHidden(hidden), Infinity), values); // one line the way the row cleaner makes it (breaks and tabs to spaces, blank runs to one), then the last change is a hide
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}
