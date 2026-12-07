/**
 * Spec 114 T011 (FR-020, FR-022): the general rules and the floor rules as two sources of the shared chain (`FirstMessage`, `src/main/firstmessage.ts`).
 * Pure: `RulesStore.state()` and the folder's floor are injected. A floor that is off still counts (033 FR-009); an imported text goes only once the person
 * turned it on (`send`); an empty text is no part. The floor name is masked like the rest (the chain's check drops a part whose name masking would rewrite).
 * The record of what was sent is `firstSent` on the folder entry (`folderFirstSent` below, spec 114 T014); `MemoryRecord` is the default of tests that give none.
 */
import { floorPart, generalPart } from '../shared/rulesframe';
import type { Author } from '../shared/rulesframe';
import type { RulesEntryView, RulesState } from '../shared/rules';
import type { ChainPart, FirstSentLookup, FirstSource } from './firstmessage';
import { partDigestOf } from './firstmessage';
import { SESSION_ID } from './folders';
import type { FirstSentEntry, FirstSentKind } from './folders';

export interface RulesSourceDeps {
  /** `RulesStore.state()` (not `get()`: that one takes the one-time notices) */
  state(): RulesState;
  /** the floor of the agent's folder now (`FolderStore.floorOfFolder` and the floor's name), or undefined */
  floorOf(agentId: string): { id: string; name: string } | undefined;
  /** the record key of a part for a session; default `rules:<kind>:<agentId>`. `digest` is the 16-hex digest of the part (`partDigestOf`), for a record that keeps it (`folderFirstSent`). */
  keyOf?(agentId: string, kind: 'general' | 'floor', digest: string): string | undefined;
  /** true when `now` is `previewed` with only the session id resolved (see `FirstSource.same`) */
  sameKey?(agentId: string, previewed: string, now: string): boolean;
  sent?: { has(key: string): boolean; claim(key: string): boolean; commit(key: string): void; release(key: string): void };
}

const MAX_DONE = 1000;
/** the stand-in for T014's record: claims and commits in memory only */
export class MemoryRecord {
  private readonly claimed = new Set<string>();
  private readonly done = new Set<string>();
  has(key: string): boolean { return this.claimed.has(key) || this.done.has(key); }
  claim(key: string): boolean { if (this.has(key)) return false; this.claimed.add(key); return true; }
  release(key: string): void { this.claimed.delete(key); }
  commit(key: string): void {
    this.claimed.delete(key);
    this.done.add(key);
    if (this.done.size > MAX_DONE) this.done.delete(this.done.values().next().value as string);
  }
}

export const authorOf = (e: RulesEntryView): Author | undefined => (e.from === 'file' ? (e.send ? 'imported' : undefined) : 'you');

/** The text entry of a kind for an agent now (the general one, or the one of the floor its folder is on), with the floor's name; the one place `rulesSources` and the Updated rules source (`rulesstale.ts`) read. */
export function rulesEntry(d: Pick<RulesSourceDeps, 'state' | 'floorOf'>, kind: 'general' | 'floor', agentId: string): { e: RulesEntryView; name?: string } | undefined {
  const st = d.state();
  if (kind === 'general') return { e: st.general };
  const f = d.floorOf(agentId);
  const e = f ? st.floors.find((x) => x.floor === f.id) : undefined;
  return f && e ? { e, name: f.name } : undefined;
}

export function rulesSources(d: RulesSourceDeps): FirstSource[] {
  const sent = d.sent ?? new MemoryRecord();
  const keyOf = d.keyOf ?? ((id: string, kind: 'general' | 'floor') => `rules:${kind}:${id}`);
  const entry = (kind: 'general' | 'floor', agentId: string): { e: RulesEntryView; name?: string } | undefined => rulesEntry(d, kind, agentId);
  const source = (kind: 'general' | 'floor'): FirstSource => ({
    kind,
    build(agentId): ChainPart | undefined {
      const x = entry(kind, agentId);
      const author = x ? authorOf(x.e) : undefined;
      if (!x || !author) return undefined;
      return kind === 'general' ? generalPart(x.e.text, author) : floorPart(x.name ?? '', x.e.text, author);
    },
    key: (agentId, part) => keyOf(agentId, kind, partDigestOf(part)), // the key depends on the session, the kind and the digest of the built part
    ...(d.sameKey ? { same: d.sameKey } : {}),
    has: (key) => sent.has(key),
    claim: (key) => sent.claim(key),
    commit: (key) => sent.commit(key),
    release: (key) => sent.release(key),
  });
  return [source('general'), source('floor')];
}

export interface FolderFirstSentDeps {
  /** the folder store (a getter: main creates it after start-up); undefined while it is not there */
  store(): { get(ws: string): unknown; firstSentOf(ws: string, id: string): FirstSentEntry | undefined; recordFirstSent(ws: string, id: string, kind: FirstSentKind, digest: string, stamp?: { keyId?: string; floor?: string }): boolean; replaceFirstSent(ws: string, id: string, fresh: Array<{ kind: 'general' | 'floor'; digest: string }>, updated: string, stamp: { keyId: string; floor?: string }): boolean; skipFirstSent(ws: string, id: string): boolean; forgetSkippedFirstSent(ws: string, id: string): boolean } | undefined;
  /** the folder key and the session's own id (`resumeIdFor`, the id the memory record and `sessionModes` use) of a chat, or undefined */
  target(agentId: string): { ws: string; sid: string } | undefined;
  /** spec 114 T019 (D1): the chat already has its history in the agent app (a restored, resumed session), read from what persists; absent = false */
  hadHistory?(agentId: string): boolean;
  /** spec 114 T018: the short id of the digest key (`digestKeyId`), written on every record; absent = no key id (the record stays "unknown") */
  keyId?(): string | undefined;
  /** spec 114 T018: the id of the floor a folder is on now, written on the record so a moved folder can be told */
  floorIdOf?(ws: string): string | undefined;
}
/** The folder key and the session's own id of a chat (`resumeIdFor`: Codex's thread id, not Durbar's chat id), the `target` of `folderFirstSent`; one helper for main and the test. */
export function sessionTarget<A>(d: { agent(id: string): A | undefined; wsKey(a: A): string; resumeIdFor(id: string): string }): (agentId: string) => { ws: string; sid: string } | undefined {
  return (id) => { const a = d.agent(id); return a ? { ws: d.wsKey(a), sid: d.resumeIdFor(id) } : undefined; };
}
/**
 * Spec 114 T014 (FR-025): the rules record on the folder entry. `sent` is the one the rules sources take (`has`, `claim`, `commit`, `release`) and `keyOf` its key (folder,
 * session id, kind, digest: never a text or a nonce); `lookup` is the one the history gate reads (`gateFirstParts`, FR-051). `has` is true once the session has any record
 * (a part went, or the person skipped), and for a folder with no saved entry (it cannot keep a record: nothing goes): a changed text is FR-026's note, never a second first message. Written only by `commit`, which the chain calls after `ad.send` resolved.
 */
export function folderFirstSent(d: FolderFirstSentDeps): { entry(agentId: string): { ws: string; sid: string; entry: FirstSentEntry } | undefined; replace(agentId: string, fresh: Array<{ kind: 'general' | 'floor'; digest: string }>, updated: string): boolean; keyId(): string | undefined; sent: NonNullable<RulesSourceDeps['sent']>; keyOf: NonNullable<RulesSourceDeps['keyOf']>; sameKey: NonNullable<RulesSourceDeps['sameKey']>; lookup: FirstSentLookup; skip(agentId: string): { ok: boolean }; skipped(agentId: string): boolean; messageSent(agentId: string): void } {
  const claimed = new Set<string>();
  const slot = (ws: string, sid: string, kind: string): string => JSON.stringify([ws, sid, kind]);
  const parse = (key: string): { ws: string; sid: string; kind: FirstSentKind; digest: string } | undefined => {
    try {
      const a: unknown = JSON.parse(key);
      if (!Array.isArray(a) || a.length !== 4 || !a.every((x) => typeof x === 'string') || (a[2] !== 'general' && a[2] !== 'floor')) return undefined;
      return { ws: a[0] as string, sid: a[1] as string, kind: a[2], digest: a[3] as string };
    } catch { return undefined; }
  };
  /** A folder with no saved entry (or no store) cannot keep a record: it counts as recorded, so no rules part goes (fail closed; review round 2, Q3). */
  const recorded = (ws: string, sid: string): boolean => {
    const st = d.store();
    if (!st || !st.get(ws) || !SESSION_ID.test(sid)) return true; // an id the store would refuse cannot be recorded: nothing goes (fail closed)
    const e = st.firstSentOf(ws, sid);
    return !!e && (e.skipped === true || e.parts.length > 0);
  };
  /**
   * Spec 114 T019 (FR-023): a chat skipped before its session started is recorded under the chat id; once the adapter has its own resume id (Codex's thread) the target is that id. Carry the skip
   * over, only when the chat id itself is skipped and the new id has no record at all (never over a record that holds a sent part); `skipFirstSent` is idempotent.
   */
  const carry = (agentId: string, t: { ws: string; sid: string }): void => {
    if (t.sid === agentId) return;
    const st = d.store();
    if (!st || !st.get(t.ws) || !SESSION_ID.test(t.sid)) return;
    if (st.firstSentOf(t.ws, agentId)?.skipped !== true || st.firstSentOf(t.ws, t.sid)) return;
    // D2: the chat id's skip is consumed by the chat's first thread (written on disk), so a later new session in the same chat, also after a restart, finds none and gets the rules
    if (st.skipFirstSent(t.ws, t.sid)) st.forgetSkippedFirstSent(t.ws, agentId);
  };
  const stampKeyId = (): string | undefined => { try { return d.keyId?.(); } catch { return undefined; } };
  const stamp = (ws: string): { keyId?: string; floor?: string } => { const keyId = stampKeyId(); let floor: string | undefined; try { floor = d.floorIdOf?.(ws); } catch { floor = undefined; } return { ...(keyId ? { keyId } : {}), ...(floor ? { floor } : {}) }; };
  const gone = new Set<string>(); // sessions whose message went in this run; after a restart `hadHistory` (the session was resumed from the agent app's history) says the same: the "rules not sent" line is hidden (FR-024: nothing left to send)
  const goneKey = (t: { ws: string; sid: string }): string => JSON.stringify([t.ws, t.sid]);
  const sent: NonNullable<RulesSourceDeps['sent']> = {
    has(key) {
      const p = parse(key);
      if (!p) return true; // an unreadable key is never sent
      const s = slot(p.ws, p.sid, p.kind);
      return claimed.has(s) || recorded(p.ws, p.sid);
    },
    claim(key) {
      const p = parse(key);
      if (!p || sent.has(key)) return false;
      claimed.add(slot(p.ws, p.sid, p.kind));
      return true;
    },
    commit(key) {
      const p = parse(key);
      if (!p) return;
      const s = slot(p.ws, p.sid, p.kind);
      claimed.delete(s);
      d.store()?.recordFirstSent(p.ws, p.sid, p.kind, p.digest, stamp(p.ws));
    },
    release(key) {
      const p = parse(key);
      if (p) claimed.delete(slot(p.ws, p.sid, p.kind));
    },
  };
  return {
    /** spec 114 T018: the record of a live chat's session (a copy), or undefined */
    entry(agentId) { const t = d.target(agentId); const e = t ? d.store()?.firstSentOf(t.ws, t.sid) : undefined; return t && e ? { ws: t.ws, sid: t.sid, entry: e } : undefined; },
    /** spec 114 T018: the Updated rules frame went; the record becomes current (see `FolderStore.replaceFirstSent`) */
    replace(agentId, fresh, updated) { const t = d.target(agentId); const k = stampKeyId(); return !!t && !!k && d.store()?.replaceFirstSent(t.ws, t.sid, fresh, updated, { keyId: k, ...stamp(t.ws) }) === true; },
    keyId: stampKeyId,
    sent,
    /**
     * Spec 114 T019 (FR-023): the person turned off Send rules for this chat. Only records (`skipFirstSent`, the folder store: on disk, so a restart keeps it); it sends nothing and
     * does not touch the memory note's own record. `ok: false` and nothing written for an unknown chat, a folder with no saved entry, a session that already got a rules part (the
     * rules are in its history), or one whose rules are being sent right now. `ok: true` again for a session already skipped.
     */
    skip(agentId) {
      const t = d.target(agentId);
      const st = d.store();
      if (!t || !st || !st.get(t.ws) || !SESSION_ID.test(t.sid)) return { ok: false };
      for (const kind of ['general', 'floor']) if (claimed.has(slot(t.ws, t.sid, kind))) return { ok: false };
      const e = st.firstSentOf(t.ws, t.sid);
      if (e && !e.skipped && e.parts.length > 0) return { ok: false };
      return { ok: st.skipFirstSent(t.ws, t.sid) === true };
    },
    skipped: (agentId) => { const t = d.target(agentId); if (!t) return false; carry(agentId, t); const e = d.store()?.firstSentOf(t.ws, t.sid); return e?.skipped === true && e.parts.length === 0 && !gone.has(goneKey(t)) && !(d.hadHistory?.(agentId) ?? false); },
    /** Spec 114 T019 (D1): a message went in this chat; the skipped line has nothing left to say. */
    messageSent(agentId) { const t = d.target(agentId); if (t) gone.add(goneKey(t)); },
    // spec 114 T015: a chat previewed before its session started has the chat id as `sid`; after `ensureLive` it is the adapter's resume id (Codex's thread id). That alone is not a changed key.
    sameKey: (agentId, previewed, now) => { const a = parse(previewed); const b = parse(now); return !!a && !!b && a.ws === b.ws && a.kind === b.kind && a.digest === b.digest && (a.sid === b.sid || a.sid === agentId); },
    keyOf: (agentId, kind, digest) => { const t = d.target(agentId); if (t) carry(agentId, t); return t ? JSON.stringify([t.ws, t.sid, kind, digest]) : undefined; },
    lookup: { has: (agentId, kind, digest) => { const t = d.target(agentId); return !!t && (d.store()?.firstSentOf(t.ws, t.sid)?.parts.some((x) => x.kind === kind && x.digest === digest) ?? false); } },
  };
}
