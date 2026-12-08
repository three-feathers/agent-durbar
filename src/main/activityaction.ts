/**
 * Spec 120 T560 slice 1 (FR-441, FR-449): the activity log's action text for a row that is not a permission answer. It is what the sender wrote (a loop note,
 * a mode or limit change, an MCP restart: mostly Durbar's own words), with line breaks and tabs made spaces (the row is one line), hidden and control characters made
 * visible by the window's own `markHidden` (`mdplain.js`, loaded through `rendererScript`: one marker, no copy; `⟦U+202E⟧`), and the exact held values (FR-449) replaced by
 * `••••••` FIRST, before the marks, so a value is matched as it was sent. Fails closed: when the held values or the marker cannot be read, the neutral sentence is stored, never the text.
 * It runs no text: the action is data for a fixed script of the built tree.
 */
import { HELD_UNCHECKED_NEUTRAL, heldNow, hideHeld } from './heldvalues';
import { rendererScript } from './convsearch';

interface MdPlainApi {
  markHidden(t: unknown): string;
  hasShared?(): boolean;
}

export function activityAction(action: unknown, held: () => readonly string[] = heldNow, baseDir?: string): string {
  try {
    const text = typeof action === 'string' ? action : action == null ? '' : String(action);
    const hidden = hideHeld(text.replace(/[\t\r\n]+/g, ' '), held());
    const md = rendererScript<MdPlainApi>('mdplain.js', baseDir);
    if (typeof md.hasShared === 'function' && !md.hasShared()) return HELD_UNCHECKED_NEUTRAL; // the list of hidden characters is missing: a mark could not be made
    return md.markHidden(hidden);
  } catch {
    return HELD_UNCHECKED_NEUTRAL;
  }
}
