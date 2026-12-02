/**
 * The shared first-message chain (spec 116 T009; spec 111 FR-036 and T013 reuse it, spec 114's rules will too). Pure: no Electron, no fs.
 * A part is a framed block of text that goes in front of the person's first typed message of a session. Each part gets its own nonce
 * (`crypto.randomBytes(8)`, 16 hex characters, drawn in main, never derived from the text), is masked with `maskOutgoing` as one
 * piece (so what is previewed is what is sent) and the parts are joined by a blank line, in the order given.
 */
import { createHash, randomBytes } from 'crypto';
import { maskOutgoing } from '../shared/redact';
import { PART_ORDER } from '../shared/rulesframe';
import type { FirstMark, FirstRemoved } from '../shared/memorynote';
import type { FrameKind } from '../shared/rulesframe';
export { PART_ORDER };

export interface ChainPart {
  id: string;
  open(nonce: string): string;
  body: string;
  close(nonce: string): string;
}
export interface ChainDeps {
  /** one nonce per part; default `randomBytes(8)` in hex. `nonces` (a preview's) are used as they are. */
  nonce?: () => string;
  nonces?: readonly string[];
}
export interface Chain { text: string; nonces: string[] }

export const drawNonce = (): string => randomBytes(8).toString('hex');
const NONCE_RE = /^[0-9a-f]{16,}$/;

/** The block, or undefined for no parts. A bad nonce (not at least 64 bits of hex) throws: nothing is built on a weak code. */
export function firstMessageChain(parts: readonly ChainPart[], deps: ChainDeps = {}): Chain | undefined {
  if (!parts.length) return undefined;
  const nonces: string[] = [];
  const blocks = parts.map((p, i) => {
    const n = deps.nonces?.[i] ?? (deps.nonce ?? drawNonce)();
    if (!NONCE_RE.test(n)) throw new Error('weak nonce');
    nonces.push(n);
    return maskOutgoing([p.open(n), p.body, p.close(n)].join('\n')).text;
  });
  return { text: blocks.join('\n\n'), nonces };
}

/**
 * Spec 114 T010 (FR-020): the parts in `PART_ORDER` (general rules, floor rules, memory note, role brief); an id that is not listed goes last, the order
 * among equals kept. The one definition of the order is `src/shared/rulesframe.ts` (the history readers need it and may not import `src/main`).
 */
export function inPartOrder<T extends { id: string }>(parts: readonly T[]): T[] {
  const rank = (id: string): number => { const i = (PART_ORDER as readonly string[]).indexOf(id); return i < 0 ? PART_ORDER.length : i; };
  return parts.map((p, i) => ({ p, i })).sort((a, b) => rank(a.p.id) - rank(b.p.id) || a.i - b.i).map((x) => x.p);
}

/** The nonce's placeholder in a digested text: never empty, and a character `HIDDEN_CHARS` refuses in a floor name and in rules text (`src/shared/redact.ts`), so nobody can type it into one, and so a body that runs into the code cannot collide with another text (review of PR #2294). */
export const NONCE_MARK = '\u0000nonce\u0000';
/**
 * The 16-hex digest of a part's masked text with its nonce at the places the fixed words put it (opening line twice, closing line once; the splitter
 * refuses a part that holds it anywhere else) replaced by `NONCE_MARK` (FR-025: never the nonce, never the text; the same text under a new nonce has the same digest).
 */
export function partDigest(partText: string, nonce: string): string {
  return createHash('sha256').update(partText.split(nonce).join(NONCE_MARK)).digest('hex').slice(0, 16);
}

/** What main knows of the parts it sent first in a session (`firstSent`, spec 114 FR-025, T014). */
export interface FirstSentLookup {
  /**
   * `agentId` is Durbar's id for the chat. `firstSent` is kept by the session's own id (`resumeIdFor`, `src/main/main.ts`), so main maps one to the other INSIDE
   * the lookup (T014); a record keyed by the agent id would not survive a restart or a resume.
   */
  /** this session sent a part of this kind whose masked text has this digest */
  has(agentId: string, kind: Exclude<FrameKind, 'memory'>, digest: string): boolean;
}
/** No record: nothing was sent by Durbar as far as main knows. The default until T014 wires the store. */
export const noFirstSent: FirstSentLookup = { has: () => false };

/** The longest text a reader keeps of one message (`DEFAULT_HISTORY_LIMITS.maxTextChars`, tested equal); the text put back after the check is cut to it the same way. */
export const MAX_VISIBLE_TEXT = 20_000;
const capText = (s: string, n: number): string => (s.length > n ? s.slice(0, n) + '…' : s);
interface GateItem { type: string; text?: string; note?: true; first?: FirstRemoved }
/**
 * Spec 114 T010 (FR-051, decided 2026-12-01 round 3): the history readers only MARK candidate parts at the start of a user item (`first.marks`); this is the
 * check, run by main's `maskHistory`. A rules part (general, floor, updated) is taken off, and labelled as the person's rules, only when this session's
 * `firstSent` has a part of the same kind and the same digest; the first part that does not match, and every part after it, stays in the text as written (a
 * schedule prompt or a remote send can carry a fake frame). The memory note part is not checked here: the strip of it is today's (the first user item only);
 * its `NoteSentStore.has` check is T014's. The marks never leave main.
 */
export function gateFirstParts<H extends { items: readonly { type: string }[] }>(agentId: string, h: H, look: FirstSentLookup = noFirstSent, maxText: number = MAX_VISIBLE_TEXT): H {
  const items = (h.items as readonly GateItem[]).map((it): GateItem => {
    const f = it.first;
    if (!f || !f.marks) return it;
    let k = 0;
    for (const m of f.marks) {
      if (!partMatches(agentId, f.text, m, look)) break;
      k++;
    }
    const { first: _drop, note: _note, ...rest } = it;
    void _drop; void _note;
    if (k === 0) return { ...rest, text: capText(f.text + (it.text ?? ''), maxText) };
    const cutAt = k === f.marks.length ? f.text.length : f.marks[k].start;
    const kinds = f.marks.slice(0, k).map((m) => m.kind);
    return { ...rest, text: capText(f.text.slice(cutAt) + (it.text ?? ''), maxText), ...(kinds.includes('memory') ? { note: true as const } : {}), first: { kinds, text: f.text.slice(0, cutAt) } };
  });
  return { ...h, items } as H;
}
function partMatches(agentId: string, removed: string, m: FirstMark, look: FirstSentLookup): boolean {
  if (m.kind === 'memory') return true;
  try {
    return look.has(agentId, m.kind, partDigest(removed.slice(m.start, m.end), m.nonce)) === true;
  } catch {
    return false; // a lookup that fails is no record: the text stays visible
  }
}
