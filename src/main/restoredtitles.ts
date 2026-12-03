/**
 * Spec 059 FR-180: a restored "Not started" desk's title, read at startup from the agent app's own listing of earlier sessions. Nothing is
 * saved (constitution III: saved state holds paths and choices only). A module of its own: it reads the listing and never reaches a delete.
 */
import type { AdapterRouter } from '../adapters/router';
import { previousSessionsOf } from '../adapters/router';
import type { PreviousSession } from '../adapters/history';
import type { AgentAdapter } from '../adapters/types';
import type { AgentInfo } from '../shared/api';

/** The title a listed session brings to its desk: the list's own (its name, else its summary), never the list's placeholder. One rule for a resume from the list and a restored desk (spec 059 FR-180, FR-031). */
export const listedTitle = (p: Pick<PreviousSession, 'title'> | undefined): string | undefined => (p?.title && p.title !== 'Untitled session' ? p.title : undefined);

export interface RestoredTitleDeps {
  agents: ReadonlyMap<string, AgentInfo>;
  /** The id a session is resumed under (Codex: its thread id). */
  resumeIdFor(id: string): string;
  router: Pick<AdapterRouter, 'forAgent' | 'adapterIdOf'>;
  /** Spec 081: the agent app is being updated, so nothing of it is started (its listing included). */
  held?(adapterId: string | undefined): boolean;
  /** The agent got a title: tell the window. */
  push(a: AgentInfo): void;
}

/**
 * Spec 059 FR-180: the restored "Not started" desks of `ids` get their session's title from the agent app's own listing (`previousSessionsOf`,
 * as `ensureLive` and the Previous sessions list read it), never from Durbar's saved state (constitution III). One listing per folder and app,
 * only for an app whose listing starts nothing (`listAtStart`); a failed listing changes nothing. A desk that started, was removed or already
 * has a title meanwhile is left alone. Resolves with how many desks got a title.
 */
export async function restoredTitlesOp(d: RestoredTitleDeps, ids: Iterable<string>): Promise<number> {
  const groups = new Map<string, { ad: AgentAdapter; cwd: string; list: AgentInfo[] }>();
  for (const id of ids) {
    const a = d.agents.get(id);
    const ad = a ? d.router.forAgent(id) : undefined;
    if (!a || !ad || !a.lazy || !a.resumeLast || a.title || ad.capabilities.listAtStart !== true || !ad.capabilities.history) continue;
    const app = d.router.adapterIdOf(id);
    if (d.held?.(app)) continue;
    const key = `${app ?? ''}\n${a.cwd}`;
    const g = groups.get(key) ?? { ad, cwd: a.cwd, list: [] };
    g.list.push(a);
    groups.set(key, g);
  }
  let n = 0;
  await Promise.all([...groups.values()].map(async (g) => {
    const mine = new Set(g.list.flatMap((a) => [a.id, d.resumeIdFor(a.id)]));
    const others = new Set([...d.agents.keys()].flatMap((id) => [id, d.resumeIdFor(id)]).filter((x) => !mine.has(x))); // the other open sessions, by Durbar id and resume id, as the list leaves them out (FR-032)
    let listed: PreviousSession[];
    try {
      listed = await previousSessionsOf(g.ad, g.cwd, others);
    } catch {
      return; // the desks keep "<folder> #n"
    }
    if (!Array.isArray(listed)) return;
    for (const a of g.list) {
      if (d.agents.get(a.id) !== a || !a.lazy || a.title) continue;
      const t = listedTitle(listed.find((s) => s.id === a.id));
      if (!t) continue;
      a.title = t;
      n++;
      d.push(a);
    }
  }));
  return n;
}
