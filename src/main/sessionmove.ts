/**
 * Spec 012 FR-524 (issue #2430): an agent app can replace a session id it had saved nothing under (`takeReplacedResumeIds`).
 * What main filed under the old id moves to the new one, in one step after the send. No agent specifics here.
 */
export interface SessionMoveDeps {
  adapter(agentId: string): { takeReplacedResumeIds?(sessionId: string): string[]; renameSession?(sessionId: string, name: string): Promise<void> } | undefined;
  /** the id the session is filed under now (`resumeIdFor` in main) */
  resumeIdFor(agentId: string): string;
  /** the folder key and the adapter id the chat's records are kept under, or undefined */
  chat(agentId: string): { ws: string; src: string } | undefined;
  store(): { followSessionId(ws: string, src: string, from: string, to: string): string | undefined } | undefined;
  /** the memory note's record of this chat (its key holds the memory folder too) */
  moveMemoryNote(agentId: string, from: string, to: string): void;
  notes(): { moveSession(agentId: string, from: string, to: string): Promise<void> } | undefined;
}

/** Call after a successful send, once its first-message records are written. Never throws: the message has gone. */
export async function followReplacedSession(d: SessionMoveDeps, agentId: string): Promise<void> {
  try {
    const ad = d.adapter(agentId);
    const from = (ad?.takeReplacedResumeIds?.(agentId) ?? []).reverse(); // the latest first: a record already moved is newer than the next
    const chat = from.length ? d.chat(agentId) : undefined;
    if (!ad || !chat) return;
    const to = d.resumeIdFor(agentId);
    let name: string | undefined;
    for (const old of from) {
      name = d.store()?.followSessionId(chat.ws, chat.src, old, to) ?? name;
      d.moveMemoryNote(agentId, old, to);
    }
    if (name) void ad.renameSession?.(to, name).catch(() => undefined); // Durbar's own name stays, waiting for the app's title
    for (const old of from) await d.notes()?.moveSession(agentId, old, to);
  } catch {
    /* a record that could not be moved stays under the old id */
  }
}
