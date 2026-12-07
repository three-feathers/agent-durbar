/**
 * Spec 114 T018 (FR-026, FR-027, Q2 b): the rules changed note for a chat that already got the rules. NOTHING is sent here: this module only tells the window that a chat's rules are
 * not what it was given (`rules:stale`, once per change), and builds the *Updated rules* part that the SAME chain (`FirstMessage`, preview, `take`, commit) puts in front of the next typed
 * message when the person asks for it. The record is `firstSent` (`folderFirstSent`, `rulessource.ts`); a record is judged only when it was made under this install's digest key
 * (`keyId`, T014 hand-over): a missing or different key id is "unknown" and gets no note, only the same key id with other digests is "changed".
 */
import { updatedPart } from '../shared/rulesframe';
import type { Author } from '../shared/rulesframe';
import type { ChainPart, FirstSource } from './firstmessage';
import { partDigestOf, partDropped } from './firstmessage';
import type { folderFirstSent, RulesSourceDeps } from './rulessource';
import { authorOf, rulesEntry } from './rulessource';

/** What `rules:stale` carries: never a text or a digest. `from` and `to` are floor names (the person's own), for `moved`; `none` clears a note that is no longer true. */
export interface RulesStale { agentId: string; kind: 'changed' | 'moved' | 'none'; from?: string; to?: string }

type Fresh = Array<{ kind: 'general' | 'floor'; digest: string }>;
type Record_ = Pick<ReturnType<typeof folderFirstSent>, 'entry' | 'replace' | 'keyId'>;
export interface StaleDeps {
  /** the general and the floor source of `rulesSources` (their `build` is the one part builder) */
  rules: readonly FirstSource[];
  /** the same `state` and `floorOf` the rules sources have */
  src: Pick<RulesSourceDeps, 'state' | 'floorOf'>;
  record: Record_;
  /** the ids of the chats whose session is live in main */
  live(): string[];
  /** the floors now (id and name), to name the old floor of a moved folder */
  floors(): Array<{ id: string; name: string }>;
  push(v: RulesStale): void;
}

const MAX_NAME = 80;
const oneLine = (s: string): string => s.replace(/[\u0000-\u001f\u007f\u0085\u2028\u2029]/g, ' ').slice(0, MAX_NAME);
const MAX_PLANS = 200;

export function rulesStale(d: StaleDeps): { check(): void; snapshot(): void; ask(): void; source: FirstSource } {
  const names = new Map<string, string>(); // floor id -> name, remembered so a floor that was just deleted can still be named
  const notified = new Map<string, string>(); // agent id -> the signature of the change that was pushed
  const snapshot = (): void => {
    try { for (const f of d.floors()) { if (names.size >= MAX_PLANS && !names.has(f.id)) names.delete(names.keys().next().value as string); names.set(f.id, f.name); } } catch { /* a name is only a word */ }
  };
  const freshOf = (agentId: string): Fresh | undefined => {
    const out: Fresh = [];
    for (const s of d.rules) {
      if (s.kind !== 'general' && s.kind !== 'floor') continue;
      const part = s.build(agentId);
      if (part && !partDropped(part)) out.push({ kind: s.kind, digest: partDigestOf(part) }); // a part the chain drops (masking) was never sent: not counted
    }
    return out.sort((a, b) => (a.kind < b.kind ? -1 : 1));
  };
  interface State { kind: 'changed' | 'moved'; from?: string; to?: string; sig: string; fresh: Fresh; floor?: string }
  /** The note a chat deserves now, or undefined: no record, a skipped one, one made under another or no key (unknown), or rules that still match what it got. */
  const stateOf = (agentId: string): State | undefined => {
    const e = d.record.entry(agentId)?.entry;
    const key = d.record.keyId();
    if (!e || e.skipped || !key || e.keyId !== key) return undefined; // unknown records never get a note (keyIdIgnored)
    // the rules the chat has now: what an Updated rules send set (`current`, `[]` = it was told no rules apply), else the first message's parts; a record with neither got no rules part
    const had = e.current ?? e.parts.filter((p) => p.kind === 'general' || p.kind === 'floor');
    if (e.current === undefined && !had.length) return undefined;
    const fresh = freshOf(agentId);
    if (!fresh) return undefined;
    const same = fresh.length === had.length && fresh.every((f) => had.some((h) => h.kind === f.kind && h.digest === f.digest));
    if (same) return undefined;
    const now = d.src.floorOf(agentId);
    const moved = e.floor !== undefined && now !== undefined && now.id !== e.floor;
    const sig = JSON.stringify([fresh, now?.id ?? '']);
    if (!moved) return { kind: 'changed', sig, fresh, ...(now ? { floor: now.id } : {}) };
    return { kind: 'moved', from: oneLine(names.get(e.floor as string) ?? ''), to: oneLine(now?.name ?? ''), sig, fresh, floor: now?.id };
  };
  /** Compares every live chat with a fresh build; pushes once per change; a chat whose rules match again gets `none` once (the window drops its note). Never throws. */
  const check = (): void => {
    snapshot();
    let ids: string[] = [];
    try { ids = d.live(); } catch { return; }
    const seen = new Set(ids);
    for (const id of [...notified.keys()]) if (!seen.has(id)) notified.delete(id);
    for (const id of ids) {
      try {
        const s = stateOf(id);
        if (!s) {
          if (notified.delete(id)) d.push({ agentId: id, kind: 'none' });
          continue;
        }
        if (notified.get(id) === s.sig) continue; // the same change: said once (noteEveryRepaint)
        notified.set(id, s.sig);
        d.push({ agentId: id, kind: s.kind, ...(s.kind === 'moved' ? { from: s.from ?? '', to: s.to ?? '' } : {}) });
      } catch { /* one chat's failure never stops the others */ }
    }
  };

  // The Updated rules source: the same contract as the rules sources (`FirstSource`); it builds a part only for a chat `stateOf` says is stale, and its commit makes the record current.
  const plans = new Map<string, { agentId: string; fresh: Fresh; digest: string }>();
  const claimed = new Set<string>();
  const texts = (agentId: string): { body: string; author: Author } | undefined => {
    const g = rulesEntry(d.src, 'general', agentId);
    const f = rulesEntry(d.src, 'floor', agentId);
    const ga = g ? authorOf(g.e) : undefined;
    const fa = f ? authorOf(f.e) : undefined;
    const sendable = (kind: 'general' | 'floor'): boolean => { const p = d.rules.find((x) => x.kind === kind)?.build(agentId); return !!p && !partDropped(p); }; // a part the chain drops is left out of the update too
    const blocks: string[] = [];
    if (g && ga && g.e.text.trim() !== '' && sendable('general')) blocks.push('General rules:\n' + g.e.text);
    if (f && fa && f.e.text.trim() !== '' && sendable('floor')) blocks.push(`Floor rules for "${oneLine(f.name ?? '')}":\n` + f.e.text);
    const author: Author = (g && ga === 'imported') || (f && fa === 'imported') ? 'imported' : 'you';
    return { body: blocks.length ? blocks.join('\n\n') : 'No rules apply to this chat now.', author };
  };
  const source: FirstSource = {
    kind: 'updated',
    build(agentId): ChainPart | undefined {
      if (!stateOf(agentId)) return undefined;
      const t = texts(agentId);
      return t ? updatedPart(t.body, t.author) : undefined;
    },
    key(agentId, part): string | undefined {
      const s = stateOf(agentId);
      const t = d.record.entry(agentId);
      if (!s || !t) return undefined;
      const digest = partDigestOf(part);
      const key = JSON.stringify([t.ws, t.sid, 'updated', digest]);
      if (plans.size >= MAX_PLANS) plans.delete(plans.keys().next().value as string);
      plans.set(key, { agentId, fresh: s.fresh, digest });
      return key;
    },
    has: (key) => claimed.has(key),
    claim(key) { if (claimed.has(key) || !plans.has(key)) return false; claimed.add(key); return true; },
    commit(key) {
      claimed.delete(key);
      const p = plans.get(key);
      plans.delete(key);
      if (p) { try { d.record.replace(p.agentId, p.fresh, p.digest); } catch { /* the send went; the record is tried again by the next check */ } }
      check(); // the record is current: the note's `none`
    },
    release(key) { claimed.delete(key); },
  };
  /** The window (re)started or asked again: forget what was said and say it again for every chat that still needs the note (a reload, a restored chat). */
  const ask = (): void => { notified.clear(); check(); };
  return { check, snapshot, ask, source };
}
