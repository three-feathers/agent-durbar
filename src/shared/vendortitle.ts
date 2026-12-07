/**
 * Spec 114 T041 (FR-051): a title Durbar takes from the agent app (a Copilot chat is named after its first message, a Claude or Codex list row after the
 * first prompt) never starts with the rules frame. Pure and adapter-neutral; each adapter calls it once where the vendor's title enters Durbar, before
 * the title is cleaned. A display label, not a security gate: no `firstSent` check, and the matching is the exact opening line of FR-051 (a lookalike stays).
 * What the agents receive, the vendor's own history and a name the person typed (spec 059) are never touched.
 */
import { FRAME_HEAD } from './rulesframe';
import type { FrameKind } from './rulesframe';
import { closeOf } from './memorynote';

const KINDS: readonly FrameKind[] = ['general', 'floor', 'memory', 'updated'];
const OPEN_TAIL = ' from Agent Durbar.';
const HEX = /^[0-9a-f]*/;

/** The longest title the cut check looks at: an opening line is about 50 characters, the vendor's cut is shorter still, and a longer text is never only the start of one (so a 256 KB first prompt costs nothing here). */
const CUT_CAP = 200;
/** `s` without the marks a vendor leaves where it cut: a run of dots, "…" and whitespace at the end. A backward walk, linear whatever the text holds. */
function trimMarks(s: string): string {
  let e = s.length;
  while (e > 0) {
    const c = s[e - 1];
    if (c === '\u2026' || c === '.' || c.trim() === '') e--; else break;
  }
  return s.slice(0, e);
}

/** The title is only the start of an opening line (cut by the vendor anywhere after the "[", with or without a trailing ellipsis, dots or space): nothing meaningful is in it. */
function isCutOpening(raw: string): FrameKind | undefined {
  // only a short title that starts with "[" can be the start of a frame; the vendor's own cut mark ("…", "...", two dots) or a space left by the cut is not part of the frame words
  if (raw.length > CUT_CAP || (raw !== '' && raw[0] !== '[')) return undefined;
  const t = trimMarks(raw);
  if (t === '' && raw !== '') return undefined; // a title that is only marks is not a frame
  for (const k of KINDS) {
    const head = `[${FRAME_HEAD[k]} `;
    if (head.startsWith(t) || `[${FRAME_HEAD[k]}`.startsWith(t)) return k;
    if (!t.startsWith(head)) continue;
    const rest = t.slice(head.length);
    const hex = HEX.exec(rest)?.[0] ?? '';
    const after = rest.slice(hex.length);
    if (after === '') return k; // cut inside the code
    if (hex.length >= 16 && OPEN_TAIL.startsWith(after)) return k;
  }
  return undefined;
}

/** The kind and code of a whole opening line at the start of `t`, with where the line's text ends (its closing bracket is searched by the code). */
function openingAt(t: string): { kind: FrameKind; nonce: string } | undefined {
  for (const k of KINDS) {
    const head = `[${FRAME_HEAD[k]} `;
    if (!t.startsWith(head)) continue;
    const hex = HEX.exec(t.slice(head.length))?.[0] ?? '';
    if (hex.length < 16 || !t.startsWith(OPEN_TAIL, head.length + hex.length)) continue;
    return { kind: k, nonce: hex };
  }
  return undefined;
}

/**
 * The title without the first-message frames at its start. A whole frame (its closing line with the same code and part name follows, after a line break
 * or after the vendor joined lines) is removed with the person's words after it kept; a frame the vendor cut short, or only the start of an opening
 * line, leaves nothing (''). Anything else, a "General rules" in the middle, a lookalike bracket, is returned as it came.
 * An empty result means "no vendor title": the caller shows the folder name.
 */
export function vendorTitle(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  let t = raw.replace(/^\s+/, '');
  let stripped = false;
  for (let guard = 0; guard < 8; guard++) {
    const o = openingAt(t);
    if (!o) break;
    const close = closeOf(o.kind, o.nonce);
    const i = t.indexOf(close);
    if (i < 0) return ''; // the frame never closes in the title: the vendor cut it, nothing of the person's is there
    t = t.slice(i + close.length).replace(/^\s+/, '');
    stripped = true;
  }
  if (isCutOpening(t) !== undefined || openingAt(t) !== undefined) return ''; // a cut opening, or a frame past the loop's limit: never shown
  return stripped ? t : raw;
}
