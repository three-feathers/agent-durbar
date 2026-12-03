/**
 * The shared first-message chain (spec 116 T009; spec 111 FR-036 and T013 reuse it, spec 114's rules will too). Pure: no Electron, no fs.
 * A part is a framed block of text that goes in front of the person's first typed message of a session. Each part gets its own nonce
 * (`crypto.randomBytes(8)`, 16 hex characters, drawn in main, never derived from the text), is masked with `maskOutgoing` as one
 * piece (so what is previewed is what is sent) and the parts are joined by a blank line, in the order given.
 */
import { createHash, randomBytes } from 'crypto';
import { maskOutgoing } from '../shared/redact';
import { PART_ORDER } from '../shared/rulesframe';
import type { PartKind } from '../shared/rulesframe';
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
/** `blocks` are the parts one by one, each masked as one piece (`text` is them joined): T011 checks each against its unmasked lines. */
export interface Chain { text: string; nonces: string[]; blocks: string[] }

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
  return { text: blocks.join('\n\n'), nonces, blocks };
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

// ---------------------------------------------------------------------------------------------------------------------------------------------------
// Spec 114 T011 (FR-020, FR-022, FR-024): the sources, the one pending preview per agent and `take`. Pure: every dependency is injected, nothing is written.

/** A kind a source can build: a part of `PART_ORDER`, or the *Updated rules* frame (FR-026, built later in a chat, never first). */
export type SourceKind = PartKind | 'updated';
/**
 * One source of one part: the rules sources read `RulesStore` and the folder's floor (`src/main/rulessource.ts`), the memory source is `memorySource`
 * (`src/main/memorynote.ts`). `build` and `key` fail closed: undefined means no part. `has` is true once this part was sent (or is claimed by a send now).
 */
export interface FirstSource {
  kind: SourceKind;
  build(agentId: string): ChainPart | undefined;
  /**
   * the record key of THIS part (the one `build` just returned) for this session; never holds a nonce or text. It is given the part so a source that looks
   * something up to build (the memory folder) takes the key from that same lookup, never from a second one.
   */
  key(agentId: string, part: ChainPart): string | undefined;
  has(key: string): boolean;
  claim(key: string): boolean;
  commit(key: string): void;
  release(key: string): void;
}
export interface FirstPreview { id: string; text: string; parts: string[]; dropped?: Array<{ kind: string; reason: string }> }
/** Nothing will be sent; `dropped` says why when a part was refused (never its text). */
export interface FirstNone { none: true; dropped?: Array<{ kind: string; reason: string }> }
export interface FirstTaken { text: string; parts: string[]; commit(): void; release(): void }
export interface FirstMessageDeps { nonce?: () => string; now?: () => number; id?: () => string }

export const MAX_PENDING = 64;
export const PREVIEW_MS = 10 * 60 * 1000;
/** Why a part was dropped; fixed words, never the text or the name that caused it. */
export const DROP_OPEN = 'masking would change its opening line';
export const DROP_CLOSE = 'masking would change its closing line';
export const DROP_BODY = 'masking would change its text';
export const DROP_FAILED = 'it could not be built';

/** undefined when masking left the part exactly as built (opening line, body and closing line); else the reason. The check of `memorynote.ts` (spec 116), for every part. */
function changedByMask(block: string, open: string, body: string, close: string): string | undefined {
  if (!block.startsWith(open + '\n')) return DROP_OPEN;
  if (!block.endsWith('\n' + close)) return DROP_CLOSE;
  return block === [open, body, close].join('\n') ? undefined : DROP_BODY;
}
const slotOf = (agentId: string, updated: boolean): string => (updated ? agentId + '\u0000updated' : agentId);
const noNonce = (): string => { throw new Error('no nonce is drawn at send'); };

interface Built { kept: Array<{ s: FirstSource; key: string; kind: string }>; text: string; nonces: string[]; dropped: Array<{ kind: string; reason: string }> }
interface Pending { id: string; updated: boolean; nonces: string[]; text: string; keys: string[]; kinds: string[]; expires: number }

export class FirstMessage {
  private readonly pending = new Map<string, Pending>();
  private readonly nonce: () => string;
  private readonly now: () => number;
  private readonly newId: () => string;
  constructor(private readonly sources: readonly FirstSource[], deps: FirstMessageDeps = {}) {
    this.nonce = deps.nonce ?? drawNonce;
    this.now = deps.now ?? Date.now;
    this.newId = deps.id ?? (() => randomBytes(16).toString('hex').slice(0, 16)); // 16 hex, apart from the nonces
  }

  /** the chain for this agent with these nonces (a preview's), or with fresh ones when `nonces` is undefined; undefined for nothing to send */
  private assemble(agentId: string, updated: boolean, nonces: readonly string[] | undefined): Built | undefined {
    const dropped: Built['dropped'] = [];
    const items: Array<{ s: FirstSource; key: string; part: ChainPart; id: string }> = [];
    for (const s of this.sources.filter((x) => (x.kind === 'updated') === updated)) {
      try {
        const part = s.build(agentId);
        const key = part === undefined ? undefined : s.key(agentId, part);
        if (part === undefined || key === undefined || s.has(key)) continue; // off, nothing to say, or already sent: this source says nothing, the others go on
        items.push({ s, key, part, id: s.kind });
      } catch { dropped.push({ kind: s.kind, reason: DROP_FAILED }); }
    }
    const ordered = inPartOrder(items);
    const chain = firstMessageChain(ordered.map((i) => i.part), nonces ? { nonces, nonce: noNonce } : { nonce: this.nonce });
    if (!chain) return dropped.length ? { kept: [], text: '', nonces: [], dropped } : undefined;
    const kept: Built['kept'] = [];
    const blocks: string[] = [];
    ordered.forEach((i, n) => {
      const nonce = chain.nonces[n];
      const why = changedByMask(chain.blocks[n], i.part.open(nonce), i.part.body, i.part.close(nonce));
      if (why !== undefined) { dropped.push({ kind: i.id, reason: why }); return; }
      kept.push({ s: i.s, key: i.key, kind: i.id });
      blocks.push(chain.blocks[n]);
    });
    return { kept, text: blocks.join('\n\n'), nonces: chain.nonces, dropped };
  }

  /** for the composer: the exact text of what the next message carries, or `none` with the reasons a part was refused, or undefined */
  preview(agentId: string, opts?: { updated?: boolean }): FirstPreview | FirstNone | undefined {
    const updated = opts?.updated === true;
    const slot = slotOf(agentId, updated);
    this.pending.delete(slot); // only its own kind: a preview for the Updated rules frame leaves the first-message preview as it was
    try {
      const b = this.assemble(agentId, updated, undefined);
      if (!b) return undefined;
      const dropped = b.dropped.length ? { dropped: b.dropped } : {};
      if (!b.kept.length) return b.dropped.length ? { none: true, ...dropped } : undefined;
      const now = this.now();
      for (const [k, v] of this.pending) if (v.expires <= now) this.pending.delete(k);
      if (this.pending.size >= MAX_PENDING) this.pending.delete(this.pending.keys().next().value as string);
      const id = this.newId();
      const kinds = b.kept.map((k) => k.kind);
      this.pending.set(slot, { id, updated, nonces: b.nonces, text: b.text, keys: b.kept.map((k) => k.key), kinds, expires: now + PREVIEW_MS });
      return { id, text: b.text, parts: kinds, ...dropped };
    } catch { return undefined; }
  }

  /** for the send, on a typed first message: the exact previewed text with every part claimed for this send, or undefined */
  take(agentId: string, noteId: unknown): FirstTaken | undefined {
    try {
      const slot = [slotOf(agentId, false), slotOf(agentId, true)].find((k) => typeof noteId === 'string' && noteId !== '' && this.pending.get(k)?.id === noteId);
      const p = slot === undefined ? undefined : this.pending.get(slot);
      if (!p || slot === undefined) return undefined;
      if (this.now() >= p.expires) { this.pending.delete(slot); return undefined; }
      const b = this.assemble(agentId, p.updated, p.nonces);
      if (!b || b.text !== p.text || b.kept.length !== p.keys.length || b.kept.some((k, i) => k.key !== p.keys[i])) { this.pending.delete(slot); return undefined; }
      const held: typeof b.kept = [];
      for (const k of b.kept) {
        if (!k.s.claim(k.key)) { for (const h of held) h.s.release(h.key); return undefined; } // only what this send claimed is given back
        held.push(k);
      }
      // `held` is emptied by whichever of commit and release comes first: a part is recorded or given back once, never both, never twice
      return {
        text: b.text,
        parts: p.kinds,
        commit: () => { const done = held.splice(0); done.forEach((k) => k.s.commit(k.key)); if (done.length) this.pending.delete(slot); },
        release: () => { held.splice(0).forEach((k) => k.s.release(k.key)); },
      };
    } catch { return undefined; }
  }
}
