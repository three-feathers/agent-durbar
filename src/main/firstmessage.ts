/**
 * The shared first-message chain (spec 116 T009; spec 111 FR-036 and T013 reuse it, spec 114's rules will too). Pure: no Electron, no fs.
 * A part is a framed block of text that goes in front of the person's first typed message of a session. Each part gets its own nonce
 * (`crypto.randomBytes(8)`, 16 hex characters, drawn in main, never derived from the text), is masked with `maskOutgoing` as one
 * piece (so what is previewed is what is sent) and the parts are joined by a blank line, in the order given.
 */
import { createHmac, randomBytes } from 'crypto';
import { maskOutgoing } from '../shared/redact';
import { PART_ORDER } from '../shared/rulesframe';
import type { PartKind } from '../shared/rulesframe';
import { noteOpen, noteBody, noteClose, ENTRY_NAMES } from '../shared/memorynote';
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
export function partDigest(partText: string, nonce: string, key: Buffer = digestKey()): string {
  return createHmac('sha256', key).update(partText.split(nonce).join(NONCE_MARK)).digest('hex').slice(0, 16);
}
let keySource: (() => Buffer) | undefined;
let processKey: Buffer | undefined;
/**
 * Spec 114 FR-025 (review round 2): the digest is keyed (HMAC-SHA256) with the per-install key (`src/main/digestkey.ts`), given by main through this source, so the record and
 * the history gate use the same key. Without a source (or when it throws) a key drawn for this process is used: it matches nothing from an earlier run (fail closed).
 */
export function setDigestKeySource(f: (() => Buffer) | undefined): void { keySource = f; }
function digestKey(): Buffer {
  try { const k = keySource?.(); if (k && k.length >= 16) return k; } catch { /* fall through */ }
  return (processKey ??= randomBytes(32));
}

/**
 * Spec 114 T018 (T014 hand-over): a short id of the digest key, kept on each `firstSent` record: the first 8 hex characters of HMAC-SHA256(key, "durbar-key-id"). It is not the key and does not
 * give it back (a one-way keyed hash of a fixed word, 32 bits); a record with no key id, or another one, was made under a key this install cannot check: "unknown", never "changed".
 */
export function digestKeyId(key: Buffer = digestKey()): string {
  return createHmac('sha256', Buffer.from(key)).update('durbar-key-id').digest('hex').slice(0, 8);
}

/** The n-th stand-in nonce of `partDigestOf`: 16 lower-case hex characters, a string (not a number above 2^53, where neighbours collapse), distinct for every n up to 2^60. */
export const standInNonce = (n: number): string => 'f' + n.toString(16).padStart(15, '0');

/**
 * `partDigest` of a part as built, before any nonce is drawn (FR-025: the digest is what the record keeps and what the history gate compares). The text is
 * the opening line, body and closing line joined by `\n` (the shape `changedByMask` proves masking left alone), built with a stand-in nonce that appears nowhere else in the part.
 */
export function partDigestOf(part: ChainPart): string {
  let n = 0;
  let nonce = '';
  do { nonce = standInNonce(n++); } while ([part.body, part.open('~'), part.close('~')].some((t) => t.includes(nonce)));
  return partDigest([part.open(nonce), part.body, part.close(nonce)].join('\n'), nonce);
}

/** What main knows of the parts it sent first in a session (`firstSent`, spec 114 FR-025, T014). */
export interface FirstSentLookup {
  /**
   * `agentId` is Durbar's id for the chat. `firstSent` is kept by the session's own id (`resumeIdFor`, `src/main/main.ts`), so main maps one to the other INSIDE
   * the lookup (T014); a record keyed by the agent id would not survive a restart or a resume.
   */
  /** this session sent a part of this kind whose masked text has this digest */
  has(agentId: string, kind: Exclude<FrameKind, 'memory'>, digest: string): boolean;
  /** this session was sent the memory note for this folder (`NoteSentStore.has(fingerprint(app, resumeId, folder))`, FR-051); absent means no record */
  note?(agentId: string, folder: string): boolean;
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
 * schedule prompt or a remote send can carry a fake frame). A memory note part is taken off only when `look.note` says the session was sent the note for the folder the note names
 * (`memoryNoteFolder`: the part must be exactly Durbar's note); no `note`, a throw or no folder line is no record. The marks never leave main.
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
/** The folder a memory note names: the first `Memory folder: <path>` line after the opening line (`noteBody`, `src/shared/memorynote.ts`). */
export function noteFolderOf(part: string): string | undefined {
  const m = /^\[[^\n]*\]\nMemory folder: ([^\n]+)\n/.exec(part);
  return m ? m[1] : undefined;
}
/** The entry file the note names: only a name Durbar writes (`ENTRY_NAMES`, the list `entryNameOf` picks from); the text is read back, so anything else is not the note. */
const plainEntry = (e: string): boolean => ENTRY_NAMES.includes(e);
/**
 * R1b: the memory folder of a part that IS Durbar's note, byte for byte: `noteOpen(nonce)`, `noteBody(folder, entry)`, `noteClose(nonce)` (the shared builders) joined by one newline,
 * the entry absent or one of `ENTRY_NAMES`. Anything else (extra text after the body, another sentence, any other entry text) is not the note: undefined.
 */
export function memoryNoteFolder(part: string, nonce: string): string | undefined {
  const folder = noteFolderOf(part);
  if (folder === undefined) return undefined;
  const lines = part.split('\n');
  let entry: string | undefined;
  if (lines.length === 5) {
    if (!lines[3].startsWith('Start with: ')) return undefined;
    entry = lines[3].slice('Start with: '.length);
    if (!plainEntry(entry)) return undefined;
  } else if (lines.length !== 4) return undefined;
  return part === [noteOpen(nonce), noteBody(folder, entry), noteClose(nonce)].join('\n') ? folder : undefined;
}
function partMatches(agentId: string, removed: string, m: FirstMark, look: FirstSentLookup): boolean {
  try {
    if (m.kind === 'memory') {
      const folder = memoryNoteFolder(removed.slice(m.start, m.end), m.nonce);
      return folder !== undefined && look.note?.(agentId, folder) === true;
    }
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
  /**
   * optional: true when `now` is the same part's key as `previewed` once the session's own id became known (a chat previewed before its session started has the chat id in
   * the key; after `ensureLive` the adapter's resume id, Codex's thread id, is). Anything else that differs is a changed key (T015).
   */
  same?(agentId: string, previewed: string, now: string): boolean;
  has(key: string): boolean;
  claim(key: string): boolean;
  commit(key: string): void;
  release(key: string): void;
}
export interface FirstPreview { id: string; text: string; parts: string[]; dropped?: Array<{ kind: string; reason: string }>; /** spec 114 T019: the person chose no rules for this chat (the record says so) */ rulesSkipped?: true }
/** Nothing will be sent; `dropped` says why when a part was refused (never its text). */
export interface FirstNone { none: true; dropped?: Array<{ kind: string; reason: string }>; rulesSkipped?: true }
export interface FirstTaken { text: string; parts: string[]; commit(): void; release(): void }
/** Spec 114 T012 (FR-024): `take` refuses; nothing is claimed and nothing goes to the adapter. `rulesChanged`: a rules part is no longer what was previewed (or the preview id was replaced, evicted or expired while it held rules); `inFlight`: the same preview is being sent by another send right now; `tooLong`: chain plus message is over `MAX_FIRST_CHARS`. */
export interface FirstRefused { refused: 'rulesChanged' | 'tooLong' | 'inFlight'; error: string }
/** What `take` answers: the part-by-part result, a refusal, or undefined (nothing to send). */
export type FirstTake = FirstTaken | FirstRefused | undefined;
/** The longest chain plus expanded message, in UTF-16 code units (`.length`, as `MAX_SLASH_EXPANDED` is: 256 * 1024). Durbar's own ceiling, not an app's (FR-024). */
export const MAX_FIRST_CHARS = 262_144;
export const RULES_CHANGED_ERROR = 'The rules changed. Check what is sent and press Send again.';
export const IN_FLIGHT_ERROR = 'Your previous message is still being sent with the rules. Send this one when it has gone.';
export const TOO_LONG_ERROR = 'Not sent: the rules and your message together are over 262,144 characters. Shorten the message or the rules, or turn off Send rules for this chat, and send again.';
/** `skipped`: spec 114 T019, the person turned off Send rules for this chat (read from the folder record); the preview says so */
export interface FirstMessageDeps { nonce?: () => string; now?: () => number; id?: () => string; skipped?: (agentId: string) => boolean }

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
/**
 * Spec 114 T018 (review): true when the chain would drop this part (masking would rewrite its opening line, body or closing line; a stand-in nonce is used). A part the chain drops is never sent
 * and never recorded, so the stale compare leaves it out too: both sides count the same parts.
 */
export function partDropped(part: ChainPart): boolean {
  const n = standInNonce(0);
  const c = firstMessageChain([part], { nonce: () => n });
  return !c || changedByMask(c.blocks[0], part.open(n), part.body, part.close(n)) !== undefined;
}
const slotOf = (agentId: string, updated: boolean): string => (updated ? agentId + '\u0000updated' : agentId);
const noNonce = (): string => { throw new Error('no nonce is drawn at send'); };

interface Built { kept: Array<{ s: FirstSource; key: string; part: ChainPart; kind: string; block: string }>; text: string; nonces: string[]; ids: string[]; dropped: Array<{ kind: string; reason: string }> }
/** `byKind`: the nonce each previewed part was built with (the key is the part's kind, so a part that vanished does not shift the others' codes); `blocks` and `keys` are the kept parts one by one (T012: compared part by part) */
interface Pending { id: string; updated: boolean; byKind: Map<string, string>; text: string; keys: string[]; kinds: string[]; blocks: string[]; expires: number }
/** a rules part (general, floor, updated) must go exactly as previewed or the send is refused; the memory note and the role brief that changed are left out of a send (FR-024) */
/** a part's key is the one previewed, or the same with only the session id resolved since (`FirstSource.same`, spec 114 T015) */
const keyKept = (s: FirstSource, agentId: string, previewed: string, now: string): boolean => previewed === now || s.same?.(agentId, previewed, now) === true;
/** spec 012 FR-524: the session's id can change while the send runs, so a part is recorded under the key it has now */
function followKey(agentId: string, k: Built['kept'][number]): void {
  let now: string | undefined;
  try { now = k.s.key(agentId, k.part); } catch { now = undefined; }
  if (now === undefined || now === k.key) return;
  k.s.release(k.key);
  k.key = now;
}
const isRules = (kind: string): boolean => kind === 'general' || kind === 'floor' || kind === 'updated';

export class FirstMessage {
  private readonly pending = new Map<string, Pending>();
  /** ids of previews dropped (replaced, evicted, expired, refused) while they held a rules part: a send against one is refused, not sent without the rules (FR-024). Bounded, each with an expiry. */
  private readonly gone = new Map<string, number>();
  /** ids of previews whose parts a send holds right now (until its commit or release) */
  private readonly flying = new Set<string>();
  private readonly nonce: () => string;
  private readonly now: () => number;
  private readonly newId: () => string;
  private readonly skipped: (agentId: string) => boolean;
  constructor(private readonly sources: readonly FirstSource[], deps: FirstMessageDeps = {}) {
    this.nonce = deps.nonce ?? drawNonce;
    this.now = deps.now ?? Date.now;
    this.skipped = deps.skipped ?? (() => false);
    this.newId = deps.id ?? (() => randomBytes(16).toString('hex').slice(0, 16)); // 16 hex, apart from the nonces
  }

  /** the chain for this agent with these nonces (a preview's), or with fresh ones when `nonces` is undefined; undefined for nothing to send */
  private assemble(agentId: string, updated: boolean, byKind: ReadonlyMap<string, string> | undefined): Built | undefined {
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
    // a rebuild for a send looks only at the kinds that were previewed: a part that was not there at preview time is not sent now (it is offered by the next preview)
    const ordered = inPartOrder(byKind ? items.filter((i) => byKind.has(i.id)) : items);
    const chain = firstMessageChain(ordered.map((i) => i.part), byKind ? { nonces: ordered.map((i) => byKind.get(i.id) as string), nonce: noNonce } : { nonce: this.nonce });
    if (!chain) return dropped.length ? { kept: [], text: '', nonces: [], ids: [], dropped } : undefined;
    const kept: Built['kept'] = [];
    const blocks: string[] = [];
    ordered.forEach((i, n) => {
      const nonce = chain.nonces[n];
      const why = changedByMask(chain.blocks[n], i.part.open(nonce), i.part.body, i.part.close(nonce));
      if (why !== undefined) { dropped.push({ kind: i.id, reason: why }); return; }
      kept.push({ s: i.s, key: i.key, part: i.part, kind: i.id, block: chain.blocks[n] });
      blocks.push(chain.blocks[n]);
    });
    return { kept, text: blocks.join('\n\n'), nonces: chain.nonces, ids: ordered.map((i) => i.id), dropped };
  }

  /** drop a pending preview; one that held a rules part leaves its id in `gone` so a late send with it is refused */
  private drop(slot: string): void {
    const p = this.pending.get(slot);
    if (!p) return;
    this.pending.delete(slot);
    if (p.kinds.some(isRules) && !this.flying.has(p.id)) this.tomb(p.id); // an id whose send is in flight is not tombstoned: the send is about to record it (or give it back, which tombstones it)
  }
  private tomb(id: string): void {
    const now = this.now();
    for (const [k, until] of this.gone) if (until <= now) this.gone.delete(k);
    if (this.gone.size >= MAX_PENDING) this.gone.delete(this.gone.keys().next().value as string);
    this.gone.set(id, now + PREVIEW_MS);
  }

  /** for the composer: the exact text of what the next message carries, or `none` with the reasons a part was refused, or undefined */
  preview(agentId: string, opts?: { updated?: boolean }): FirstPreview | FirstNone | undefined {
    const updated = opts?.updated === true;
    const slot = slotOf(agentId, updated);
    this.drop(slot); // only its own kind: a preview for the Updated rules frame leaves the first-message preview as it was
    try {
      let skip: { rulesSkipped?: true } = {};
      try { if (!updated && this.skipped(agentId) === true) skip = { rulesSkipped: true }; } catch { /* no word about a skip: the line is only a line */ }
      const b = this.assemble(agentId, updated, undefined);
      if (!b) return skip.rulesSkipped ? { none: true, ...skip } : undefined;
      const dropped = b.dropped.length ? { dropped: b.dropped } : {};
      if (!b.kept.length) return b.dropped.length || skip.rulesSkipped ? { none: true, ...dropped, ...skip } : undefined;
      const now = this.now();
      for (const [k, v] of this.pending) if (v.expires <= now) this.drop(k);
      if (this.pending.size >= MAX_PENDING) this.drop(this.pending.keys().next().value as string);
      const id = this.newId();
      const kinds = b.kept.map((k) => k.kind);
      // a kind has exactly one source (`ids` and `byKind` are keyed by kind)
      this.pending.set(slot, { id, updated, byKind: new Map(b.ids.map((k, n) => [k, b.nonces[n]] as [string, string])), text: b.text, keys: b.kept.map((k) => k.key), kinds, blocks: b.kept.map((k) => k.block), expires: now + PREVIEW_MS });
      return { id, text: b.text, parts: kinds, ...dropped, ...skip };
    } catch { return undefined; }
  }

  /**
   * for the send, on a typed first message: the previewed parts that are still exactly what was shown, claimed for this send; a refusal; or undefined.
   * Spec 114 T012 (FR-024): the rebuild (with the previewed nonces, none drawn) is compared PART BY PART. A memory part that changed, or went, is left out and
   * the rest goes (`parts` names exactly what goes); a rules part that changed, went, or whose preview expired refuses with `rulesChanged` before anything is
   * claimed; a claim that fails while a rules part goes refuses with `rulesChanged` too (nothing is sent without rules the person was told would go). `bodyLength` is the length of the text it will be put in front of (the expanded message): chain, a blank line and that text over
   * `MAX_FIRST_CHARS` refuses with `tooLong`, the preview kept so the person can shorten the message.
   */
  take(agentId: string, noteId: unknown, bodyLength = 0): FirstTake {
    const held: Array<Built['kept'][number]> = [];
    let rules = false; // a rules part was previewed under the id found: from there on every failure refuses
    const changed = { refused: 'rulesChanged' as const, error: RULES_CHANGED_ERROR };
    try {
      const slot = [slotOf(agentId, false), slotOf(agentId, true)].find((k) => typeof noteId === 'string' && noteId !== '' && this.pending.get(k)?.id === noteId);
      const p = slot === undefined ? undefined : this.pending.get(slot);
      if (!p || slot === undefined) {
        const until = typeof noteId === 'string' ? this.gone.get(noteId) : undefined;
        return until !== undefined && this.now() < until ? changed : undefined; // an old id that held rules is refused, never sent without them
      }
      rules = p.kinds.some(isRules);
      if (rules && this.flying.has(p.id)) return { refused: 'inFlight', error: IN_FLIGHT_ERROR };
      if (this.now() >= p.expires) { this.drop(slot); return rules ? changed : undefined; }
      let b: Built | undefined;
      try { b = this.assemble(agentId, p.updated, p.byKind); } catch { b = undefined; }
      const goes: Array<Built['kept'][number]> = [];
      let rulesChanged = false;
      p.kinds.forEach((kind, i) => {
        const k = b?.kept.find((x) => x.kind === kind);
        if (k && k.block === p.blocks[i] && keyKept(k.s, agentId, p.keys[i], k.key)) goes.push(k);
        else if (isRules(kind)) rulesChanged = true;
      });
      if (rulesChanged) { this.drop(slot); return changed; }
      if (!goes.length) { this.pending.delete(slot); return undefined; }
      const hasRules = goes.some((k) => isRules(k.kind));
      const text = goes.map((k) => k.block).join('\n\n');
      if (text.length + 2 + (Number.isFinite(bodyLength) ? bodyLength : 0) > MAX_FIRST_CHARS) {
        // over the limit: rules are never left out silently, so the send is refused; a chain of the memory note and the role brief alone is left out and the message goes without it (nothing claimed)
        if (hasRules) return { refused: 'tooLong', error: TOO_LONG_ERROR };
        return undefined;
      }
      for (const k of goes) {
        let got = false;
        try { got = k.s.claim(k.key) === true; } catch { got = false; } // a claim that throws is a claim that failed
        if (!got) { // only what this send claimed is given back
          for (const h of held.splice(0)) h.s.release(h.key);
          if (hasRules) { this.drop(slot); return changed; } // fail closed for rules: the person sees a new preview; the memory note alone goes without
          return undefined;
        }
        held.push(k);
      }
      this.flying.add(p.id);
      const id = p.id;
      // `held` is emptied by whichever of commit and release comes first: a part is recorded or given back once, never both, never twice
      return {
        text,
        parts: goes.map((k) => k.kind),
        commit: () => { this.flying.delete(id); this.gone.delete(id); const done = held.splice(0); done.forEach((k) => followKey(agentId, k)); done.forEach((k) => k.s.commit(k.key)); if (done.length && this.pending.get(slot)?.id === id) this.pending.delete(slot); },
        release: () => { this.flying.delete(id); held.splice(0).forEach((k) => k.s.release(k.key)); if (rules && this.pending.get(slot)?.id !== id) this.tomb(id); }, // a preview replaced while the send ran is a dropped id now
      };
    } catch {
      for (const h of held.splice(0)) { try { h.s.release(h.key); } catch { /* nothing more to do */ } }
      return rules ? changed : undefined; // fail closed when a rules part was previewed
    }
  }
}
