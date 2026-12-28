/**
 * Spec 012 FR-524 (issue #2430): an agent app can replace a session id it had saved nothing under (`takeReplacedResumeIds`).
 * What main filed under the old id follows the new one. No agent specifics here; the first-message records are written under
 * the current id by the chain itself (`FirstMessage`, commit).
 */
export interface SessionMoveDeps {
  adapter(agentId: string): { takeReplacedResumeIds?(sessionId: string): string[]; renameSession?(sessionId: string, name: string): Promise<void> } | undefined;
  /** the id the session is filed under now (`resumeIdFor` in main) */
  resumeIdFor(agentId: string): string;
  /** the folder key and the adapter id the chat's records are kept under, or undefined */
  chat(agentId: string): { ws: string; src: string } | undefined;
  store(): { followSessionId(ws: string, src: string, from: string, to: string): string | undefined } | undefined;
  notes(): { moveSession(agentId: string, from: string, to: string): Promise<void> } | undefined;
}

/** Call after a successful send. Never throws: the message has gone. */
export async function followReplacedSession(d: SessionMoveDeps, agentId: string): Promise<void> {
  try {
    const ad = d.adapter(agentId);
    const from = ad?.takeReplacedResumeIds?.(agentId) ?? [];
    const chat = from.length ? d.chat(agentId) : undefined;
    if (!ad || !chat) return;
    const to = d.resumeIdFor(agentId);
    for (const old of from) {
      if (old === to) continue;
      const name = d.store()?.followSessionId(chat.ws, chat.src, old, to);
      if (name) await ad.renameSession?.(to, name).catch(() => undefined);
      await d.notes()?.moveSession(agentId, old, to);
    }
  } catch {
    /* a record that could not be moved stays under the old id */
  }
}
