/**
 * Spec 114 T011 (FR-020, FR-022): the general rules and the floor rules as two sources of the shared chain (`FirstMessage`, `src/main/firstmessage.ts`).
 * Pure: `RulesStore.state()` and the folder's floor are injected. A floor that is off still counts (033 FR-009); an imported text goes only once the person
 * turned it on (`send`); an empty text is no part. The floor name is masked like the rest (the chain's check drops a part whose name masking would rewrite).
 * The record of what was sent is T014's (`firstSent`); until then it is kept in memory for this run only, so a session is not sent the same part twice.
 */
import { floorPart, generalPart } from '../shared/rulesframe';
import type { Author } from '../shared/rulesframe';
import type { RulesEntryView, RulesState } from '../shared/rules';
import type { ChainPart, FirstSource } from './firstmessage';

export interface RulesSourceDeps {
  /** `RulesStore.state()` (not `get()`: that one takes the one-time notices) */
  state(): RulesState;
  /** the floor of the agent's folder now (`FolderStore.floorOfFolder` and the floor's name), or undefined */
  floorOf(agentId: string): { id: string; name: string } | undefined;
  /** the record key of a part for a session; default `rules:<kind>:<agentId>` (T014: the session's own id) */
  keyOf?(agentId: string, kind: 'general' | 'floor'): string | undefined;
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

const authorOf = (e: RulesEntryView): Author | undefined => (e.from === 'file' ? (e.send ? 'imported' : undefined) : 'you');

export function rulesSources(d: RulesSourceDeps): FirstSource[] {
  const sent = d.sent ?? new MemoryRecord();
  const keyOf = d.keyOf ?? ((id: string, kind: 'general' | 'floor') => `rules:${kind}:${id}`);
  const entry = (kind: 'general' | 'floor', agentId: string): { e: RulesEntryView; name?: string } | undefined => {
    const st = d.state();
    if (kind === 'general') return { e: st.general };
    const f = d.floorOf(agentId);
    const e = f ? st.floors.find((x) => x.floor === f.id) : undefined;
    return f && e ? { e, name: f.name } : undefined;
  };
  const source = (kind: 'general' | 'floor'): FirstSource => ({
    kind,
    build(agentId): ChainPart | undefined {
      const x = entry(kind, agentId);
      const author = x ? authorOf(x.e) : undefined;
      if (!x || !author) return undefined;
      return kind === 'general' ? generalPart(x.e.text, author) : floorPart(x.name ?? '', x.e.text, author);
    },
    key: (agentId) => keyOf(agentId, kind), // the rules key depends on the session and the kind only, not on anything looked up to build the text
    has: (key) => sent.has(key),
    claim: (key) => sent.claim(key),
    commit: (key) => sent.commit(key),
    release: (key) => sent.release(key),
  });
  return [source('general'), source('floor')];
}
