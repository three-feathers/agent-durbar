/**
 * The saved folder list (which folders/workspaces are in the office, with their permission mode and
 * hidden flag), kept as one small JSON file in the app's userData folder. No tokens, no chat content, no paths
 * other than the folders the user added. Tolerant: a missing or corrupt file means an empty list.
 */
import { parseEffort } from '../shared/effort';
import * as fs from 'fs';
import { atomicWriteSync } from './atomicwrite';
import { isDeepStrictEqual } from 'util';
import * as path from 'path';
import { parseCap } from '../shared/credits';
import { parseAutoTier, parseTier } from '../shared/modelswitch';
import type { AutoTier, ContextTier } from '../shared/modelswitch';
import * as floorOps from '../shared/floors';
import type { FloorOp, FloorsDoc } from '../shared/floors';
import { emptyOrder, parseOrder } from '../shared/roomorder';
import type { OrderDoc } from '../shared/roomorder';
import { cleanDisplayName, nameError, MAX_FOLDER_LABEL } from '../shared/names';
import type { SessionNameEntry } from '../shared/sessionname';
import { markIdOk, markSrcOk, sessionIdOk } from '../shared/sessionid';
import { LIMITS as TEAM_LIMITS, MEMBER_ID_RE, checkMember } from '../shared/teamtemplate';
import type { TeamCap } from '../shared/teamtemplate';
import { ShownError } from '../shared/shownerror';

export type SavedPermMode = 'read-only' | 'ask' | 'allow';

export interface SavedFolder {
  /** Folder path, or the .code-workspace file for a multi-root workspace. */
  workspace: string;
  permMode: SavedPermMode;
  hidden: boolean;
  model?: string;
  effort?: string;
  /** Context tier chosen for this folder's sessions (spec 030); absent = the model's default. Only ever our own choice, never Copilot's settings. */
  contextTier?: ContextTier;
  /** Spec 007 FR-016: the Auto routing tier chosen for this folder's agent; kept while it uses another model. Our own file only. */
  autoTier?: AutoTier;
  /** Per-session credit cap (AIU) for this folder's sessions (spec 011); a plain number. */
  maxAiCredits?: number;
  /** Floor id (spec 033). Absent = the ground floor; never written for it. */
  floor?: string;
  /** Which agent kind restores this folder (spec 012 FR-042). Absent means `copilot`; it is never written for Copilot. */
  adapterId?: string;
  /** Display name of the room (spec 006 FR-018); absent = the folder's own name. */
  label?: string;
  /** Custom agent preselected for this folder's new sessions (spec 043 FR-009): only the agent's id. */
  defaultAgent?: string;
  /** The folder's last used session (spec 006 FR-020): continued after a restart. An id and its harness, never content. */
  lastSession?: { id: string; adapterId?: string };
  /** Spec 052 FR-088: every session open in this folder that got a message (oldest first, at most 6), restored after a restart. Ids and harness only. Absent in files written before; then `lastSession` alone is restored. */
  openSessions?: Array<{ id: string; adapterId?: string }>;
  /** Spec 059 FR-005: the user's names for this folder's sessions (oldest set first, at most 200). Ids and short names, never content. */
  sessionNames?: SessionNameEntry[];
  /** Spec 006 FR-026: rows of Previous sessions pinned to the top / hidden from the list. Ids only (`src` = adapter id or `vscode`), at most 200 each. */
  prevPinned?: PrevMark[];
  prevHidden?: PrevMark[];
  /** Spec 003 (2026-10-21 delta): the permission mode last chosen for each session of this folder (newest 50), so a session comes back in its own mode, not the folder's last one. Ids and modes only. */
  sessionModes?: SessionMode[];
  /** Spec 114 FR-025 (T014): which rules parts each session of this folder was sent first (newest 50 sessions), or that the person skipped them. Session ids, part kinds and 16-hex digests only, never a text or a nonce. Not exported (109 FR-019). */
  firstSent?: FirstSentEntry[];
  /** Spec 058 (2026-11-14 delta): the MCP servers switched off for each session of this folder (newest 50 sessions, at most 50 names each), so a switch outlives closing the chat and an app restart. Session ids and server NAMES only, never a URL, command, header or value. */
  sessionMcpOff?: SessionMcpOff[];
  /** Spec 083 FR-050 (T042): the folder's notes are mirrored to `.durbar/notes/notes.md` in the project; `'git'`: the person chose to keep them in git (no `.gitignore`). Absent = off (the default). */
  notesProject?: true | 'git';
  /** Spec 083 Changes 2026-11-01: identity (`dev:ino[:birth]`) of the `.durbar/notes/.gitignore` Durbar itself made (only that very file is ever deleted by Durbar). */
  notesIgnoreOwn?: string;
  /** Spec 111 FR-040: the team members made from a template (at most 8), with their own settings. Written only when it exists. */
  team?: TeamRecord;
}

/** Spec 111 FR-040: one member of the room's team record. `sessions` are the member's session ids (`briefSent` is T013's). */
export interface TeamRecordMember {
  memberId: string; name: string; role: string; brief?: string; briefFrom?: 'file'; sendBrief: boolean;
  app: string; model?: string; effort?: string; mode: SavedPermMode; cap?: TeamCap; profile?: string;
  sessions: Array<{ id: string; briefSent?: true }>;
}
/** `templates`: the names the members came from (display only) */
export interface TeamRecord { templates: string[]; members: TeamRecordMember[] }

/** Spec 114 FR-025: what one session was sent first. `parts` are the rules part kinds that went with the digest of each masked text; `skipped`: the person chose no rules for this chat (FR-023). */
export type FirstSentKind = 'general' | 'floor' | 'updated';
/**
 * `keyId` (spec 114 T018): the short non-secret id of the digest key that made `parts` (`digestKeyId`, `src/main/firstmessage.ts`); a record with none, or another one, is "unknown" for the
 * stale check. `floor`: the id of the floor the folder was on when the rules went (for the "moved" note). `updated` parts are the Updated rules frames sent later (newest last, at most `MAX_UPDATED_PARTS`).
 */
export interface FirstSentEntry {
  id: string; parts: Array<{ kind: FirstSentKind; digest: string }>; skipped?: true; keyId?: string; floor?: string;
  /** T018 review: the digests of the rules the chat has NOW (general, floor), set by an Updated rules send; `[]` = it was told no rules apply. Absent = `parts` (the first message) are current. `parts` stay the first frames the history gate matches (FR-051). */
  current?: Array<{ kind: 'general' | 'floor'; digest: string }>;
}

export interface SessionMode {
  id: string;
  mode: SavedPermMode;
}

export interface SessionMcpOff {
  id: string;
  off: string[];
}

export interface PrevMark {
  src: string;
  id: string;
}
export type PrevMarkOp = 'pin' | 'unpin' | 'hide' | 'unhide';

export const DEFAULT_ADAPTER = 'copilot';

/** The adapter id of a saved folder; `copilot` when none is saved. */
export function adapterOf(f: Pick<SavedFolder, 'adapterId'>): string {
  return f.adapterId ?? DEFAULT_ADAPTER;
}

// Same shape as the registry's id rule (src/adapters/registry.ts); copied so the store imports no adapter code.
const ADAPTER_ID = /^[a-z][a-z0-9-]{0,31}$/;

/** A well-formed id other than `copilot` is kept as saved (even one this build does not know); anything else is `undefined` (Copilot). */
export function parseAdapterId(v: unknown): string | undefined {
  return typeof v === 'string' && ADAPTER_ID.test(v) && v !== DEFAULT_ADAPTER ? v : undefined;
}

/**
 * The saved mode comes back exactly as saved, Allow all included (spec 003 FR-025, no silent downgrade).
 * `restored` is true for Allow all so the UI can show a small "restored" note (FR-026). It is never saved.
 */
export function restoreMode(saved: SavedPermMode): { mode: SavedPermMode; restored: boolean } {
  return { mode: saved, restored: saved === 'allow' };
}

/** The session ids the folder store keeps records for (`sessionModes`, `firstSent`, ...); `rulessource.ts` counts any other id as already recorded (fail closed). */
export const SESSION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$/;

/** Spec 003 (2026-10-21): how many per-session modes a folder remembers; the oldest are dropped. */
export const MAX_SESSION_MODES = 50;
/** Spec 114 FR-025: how many sessions of a folder keep a `firstSent` record; the oldest are dropped. */
export const MAX_FIRST_SENT = 50;

/** Spec 058 (2026-11-14 delta): how many sessions of a folder remember their MCP switches, and how many server names each. */
export const MAX_SESSION_MCP_OFF = 50;
export const MAX_MCP_OFF_NAMES = 50;

/** A server name worth keeping: a short plain string (the dialog's own limit is 64), no control characters, never `__proto__`. */
const mcpOffNameOk = (n: unknown): n is string => typeof n === 'string' && n.length > 0 && n.length <= 64 && n !== '__proto__' && !/[\u0000-\u001f\u007f]/.test(n);

/** A saved per-session MCP switch list: well-formed `{id, off}` entries only, one per id (the later wins), names checked and deduplicated, the newest 50 sessions kept; empty or malformed is `undefined`. */
export function parseSessionMcpOff(v: unknown): SessionMcpOff[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SessionMcpOff[] = [];
  for (const e of v.slice(-1000)) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    if (typeof o.id !== 'string' || !SESSION_ID.test(o.id) || !Array.isArray(o.off)) continue;
    const off = [...new Set(o.off.slice(0, 500).filter(mcpOffNameOk))].slice(0, MAX_MCP_OFF_NAMES);
    const at = out.findIndex((x) => x.id === o.id);
    if (at >= 0) out.splice(at, 1);
    if (off.length) out.push({ id: o.id, off });
  }
  const kept = out.slice(-MAX_SESSION_MCP_OFF);
  return kept.length ? kept : undefined;
}

const FIRST_KINDS: readonly string[] = ['general', 'floor', 'updated'];
const DIGEST16 = /^[0-9a-f]{16}$/;
const KEY_ID8 = /^[0-9a-f]{8}$/;
const FLOOR_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,19}$/;
/** Spec 114 T018: how many Updated rules frames of one session the record keeps (so a replayed frame is still taken off the bubble); the oldest go first. */
export const MAX_UPDATED_PARTS = 5;
/** One part per kind (the later wins); `updated` keeps up to `MAX_UPDATED_PARTS` distinct digests, oldest dropped. */
function addPart(parts: FirstSentEntry['parts'], kind: FirstSentKind, digest: string): FirstSentEntry['parts'] {
  if (kind === 'updated') {
    const same = parts.filter((y) => y.kind === 'updated' && y.digest !== digest);
    const rest = parts.filter((y) => y.kind !== 'updated');
    return [...rest, ...same.slice(-(MAX_UPDATED_PARTS - 1)), { kind, digest }];
  }
  return [...parts.filter((y) => y.kind !== kind), { kind, digest }];
}
/** A saved `current` list: general and floor digests only, one per kind; `[]` is kept (it says "no rules"); anything else malformed is absent. */
function parseCurrent(v: unknown): FirstSentEntry['current'] {
  if (!Array.isArray(v)) return undefined;
  const out: NonNullable<FirstSentEntry['current']> = [];
  for (const x of v.slice(0, 4)) {
    if (!x || typeof x !== 'object') return undefined;
    const q = x as Record<string, unknown>;
    if ((q.kind !== 'general' && q.kind !== 'floor') || typeof q.digest !== 'string' || !DIGEST16.test(q.digest)) return undefined;
    const kind = q.kind;
    if (out.some((y) => y.kind === kind)) return undefined;
    out.push({ kind, digest: q.digest });
  }
  return out;
}
/** A saved `firstSent` list: well-formed entries only (a session id that passes `SESSION_ID`, known kinds, 16-hex digests, one part per kind, the later wins), one entry per id, the newest 50 kept; an entry with no part and no skip is dropped; empty or malformed is `undefined`. */
export function parseFirstSent(v: unknown): FirstSentEntry[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: FirstSentEntry[] = [];
  for (const e of v.slice(-1000)) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    if (typeof o.id !== 'string' || !SESSION_ID.test(o.id)) continue;
    const parts: FirstSentEntry['parts'] = [];
    if (Array.isArray(o.parts)) {
      for (const x of o.parts.slice(0, 20)) {
        if (!x || typeof x !== 'object') continue;
        const q = x as Record<string, unknown>;
        if (typeof q.kind !== 'string' || !FIRST_KINDS.includes(q.kind) || typeof q.digest !== 'string' || !DIGEST16.test(q.digest)) continue;
        parts.splice(0, parts.length, ...addPart(parts, q.kind as FirstSentKind, q.digest));
      }
    }
    const skipped = o.skipped === true;
    if (!parts.length && !skipped) continue;
    const at = out.findIndex((x) => x.id === o.id);
    if (at >= 0) out.splice(at, 1);
    const cur = parseCurrent(o.current);
    out.push({ id: o.id, parts, ...(skipped ? { skipped: true as const } : {}), ...(cur ? { current: cur } : {}), ...(typeof o.keyId === 'string' && KEY_ID8.test(o.keyId) ? { keyId: o.keyId } : {}), ...(typeof o.floor === 'string' && FLOOR_ID.test(o.floor) ? { floor: o.floor } : {}) });
  }
  const kept = out.slice(-MAX_FIRST_SENT);
  return kept.length ? kept : undefined;
}

/**
 * Spec 109 FR-019 / spec 114 FR-025: which `SavedFolder` keys a setup export may carry. A `Record` over every key, so a new key cannot skip the choice (compile error).
 * Sessions and history (`lastSession`, `openSessions`, `sessionNames`, `prevPinned`, `prevHidden`, `sessionModes`, `sessionMcpOff`, `firstSent`) and machine state (`notesIgnoreOwn`) stay out.
 */
export const FOLDER_KEY_EXPORTED: Record<keyof SavedFolder, boolean> = {
  workspace: true, permMode: true, hidden: true, model: true, effort: true, contextTier: true, autoTier: true, maxAiCredits: true, floor: true, adapterId: true, label: true, defaultAgent: true, notesProject: true,
  lastSession: false, openSessions: false, sessionNames: false, prevPinned: false, prevHidden: false, sessionModes: false, sessionMcpOff: false, firstSent: false, notesIgnoreOwn: false,
  team: false, // spec 111 owns its own export section
};

const parseMode = (v: unknown): SavedPermMode | undefined => (v === 'read-only' || v === 'ask' || v === 'allow' ? v : undefined);

/** A saved per-session mode list: well-formed `{id, mode}` entries only, one per id (the later wins), the newest 50 kept; empty or malformed is `undefined`. */
export function parseSessionModes(v: unknown): SessionMode[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: SessionMode[] = [];
  for (const e of v.slice(-1000)) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    const mode = parseMode(o.mode);
    if (typeof o.id !== 'string' || !SESSION_ID.test(o.id) || !mode) continue;
    const at = out.findIndex((x) => x.id === o.id);
    if (at >= 0) out.splice(at, 1);
    out.push({ id: o.id, mode });
  }
  const kept = out.slice(-MAX_SESSION_MODES);
  return kept.length ? kept : undefined;
}

/** Where a session's mode comes from when it comes back (spec 003, 2026-10-21): its own remembered mode, else the fallback (the folder's saved mode after a restart, the opening session's mode for Previous sessions). */
export function modeForSession(f: Pick<SavedFolder, 'sessionModes'> | undefined, ids: ReadonlyArray<string | undefined>, fallback: SavedPermMode): { mode: SavedPermMode; fromSession: boolean } {
  for (const id of ids) {
    const hit = id ? f?.sessionModes?.find((x) => x.id === id) : undefined;
    if (hit) return { mode: hit.mode, fromSession: true };
  }
  return { mode: fallback, fromSession: false };
}

export const MAX_LABEL = MAX_FOLDER_LABEL;

/** A folder display name (spec 006 FR-018, spec 059 delta 2026-10-24): the SAME rule as a session name (trimmed, 1 to `MAX_LABEL` characters, no control or hidden characters, nothing that looks like a secret); anything else is `undefined` (the folder's own name). Use `labelError` to refuse instead of reset. */
export function parseLabel(v: unknown): string | undefined {
  return cleanDisplayName(v, MAX_LABEL);
}
/** The one-line reason a folder name is refused ('' = fine, including empty). */
export function labelError(v: unknown): string {
  return nameError(v, MAX_LABEL);
}
/**
 * The logic of `folders:rename` (spec 059 FR-029), apart from the IPC so a test can call it with a fake store: an invalid non-empty name is
 * refused with its reason BEFORE the store is touched (the saved label stays); empty resets; anything valid is saved.
 */
export function renameFolderOp(
  store: { setLabel(workspace: string, label: unknown): { label: string | undefined } | false } | undefined,
  workspace: string | undefined,
  label: unknown,
): { ok: false; error?: string } | { ok: true; label: string | undefined } {
  if (!store || workspace === undefined) return { ok: false };
  const bad = labelError(label);
  if (bad) return { ok: false, error: bad };
  const r = store.setLabel(workspace, label);
  return r ? { ok: true, label: r.label } : { ok: false };
}

/** The id rule of `agents:selectProfile` (spec 043 FR-003). */
export const PROFILE_ID = /^[A-Za-z0-9._:@/-]{1,100}$/;

/** A saved default agent id (spec 043 FR-009); anything else is `undefined` (no default). */
export function parseDefaultAgent(v: unknown): string | undefined {
  return typeof v === 'string' && PROFILE_ID.test(v) ? v : undefined;
}


/** A saved last session (spec 006 FR-020); anything malformed is `undefined` (the folder starts fresh, as before). */
export function parseLastSession(v: unknown): SavedFolder['lastSession'] {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.id !== 'string' || !SESSION_ID.test(o.id)) return undefined;
  const adapterId = parseAdapterId(o.adapterId);
  return adapterId ? { id: o.id, adapterId } : { id: o.id };
}

/** Spec 052 FR-088: how many open sessions per folder come back after a restart. */
export const MAX_OPEN_SESSIONS = 6;

/** A saved open-session list: well-formed entries only, duplicates dropped, the newest 6 kept; empty or malformed is `undefined`. */
export function parseOpenSessions(v: unknown): SavedFolder['openSessions'] {
  if (!Array.isArray(v)) return undefined;
  const out: NonNullable<SavedFolder['openSessions']> = [];
  for (const e of v.slice(-100)) {
    const s = parseLastSession(e);
    if (s && !out.some((x) => x.id === s.id)) out.push(s);
  }
  const kept = out.slice(-MAX_OPEN_SESSIONS);
  return kept.length ? kept : undefined;
}

/** The sessions a saved folder brings back (FR-088): its last session first, then the other open ones in the order they were opened. Older files have only `lastSession`. */
export function sessionsToRestore(f: Pick<SavedFolder, 'lastSession' | 'openSessions'>): Array<{ id: string; adapterId?: string }> {
  const out = f.lastSession ? [{ ...f.lastSession }] : [];
  for (const s of f.openSessions ?? []) if (!out.some((x) => x.id === s.id)) out.push({ ...s });
  return out.slice(0, MAX_OPEN_SESSIONS);
}

/** Spec 059 FR-005: how many session names a folder keeps. */
export const MAX_SESSION_NAMES = 200;
/** The session id rule of spec 006 FR-026 / spec 059 FR-005. */
export const SESSION_NAME_ID = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/;

/** One saved session-name entry, or `undefined` when malformed (bad shape, id, adapter id or name). */
export function parseSessionNameEntry(v: unknown): SessionNameEntry | undefined {
  if (!v || typeof v !== 'object') return undefined;
  const o = v as Record<string, unknown>;
  const src = typeof o.src === 'string' && ADAPTER_ID.test(o.src) ? o.src : undefined;
  const id = typeof o.id === 'string' && SESSION_NAME_ID.test(o.id) ? o.id : undefined;
  const name = cleanDisplayName(o.name);
  if (!src || !id || !name) return undefined;
  return { src, id, name, ...(o.inApp === true ? { inApp: true as const } : {}), ...(o.pending === true && o.inApp !== true ? { pending: true as const } : {}) };
}

/** A saved name list: bad entries dropped, the same (src, id) collapses (the last wins and moves to the end), the newest 200 kept. Empty is `undefined`. */
export function parseSessionNames(v: unknown): SavedFolder['sessionNames'] {
  if (!Array.isArray(v)) return undefined;
  const out: SessionNameEntry[] = [];
  for (const e of v.slice(-1000)) {
    const n = parseSessionNameEntry(e);
    if (!n) continue;
    const at = out.findIndex((x) => x.src === n.src && x.id === n.id);
    if (at >= 0) out.splice(at, 1);
    out.push(n);
  }
  const kept = out.slice(-MAX_SESSION_NAMES);
  return kept.length ? kept : undefined;
}

/** Spec 006 FR-026: at most this many pins and this many hides per folder; the oldest are dropped. */
export const MAX_PREV_MARKS = 200;

/** A saved pin/hide list: well-formed `{src, id}` entries only (strict id allow-list), duplicates collapsed, the newest 200 kept; empty or malformed is `undefined`. */
export function parsePrevMarks(v: unknown): PrevMark[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: PrevMark[] = [];
  for (const e of v.slice(-1000)) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    if (!markSrcOk(o.src) || !markIdOk(o.src, o.id)) continue;
    if (!out.some((x) => x.src === o.src && x.id === o.id)) out.push({ src: o.src, id: o.id });
  }
  const kept = out.slice(-MAX_PREV_MARKS);
  return kept.length ? kept : undefined;
}

const MAX_FOLDERS = 200;

/** Spec 111 FR-040: a team record read from the file (or checked before a write): what is malformed is dropped, at most 8 members, 8 template names. No member left = no record. */
export function parseTeamRecord(v: unknown): TeamRecord | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  const members: TeamRecordMember[] = [];
  const seen = new Set<string>();
  if (Array.isArray(o.members)) {
    for (const e of o.members.slice(0, 64)) {
      const m = parseTeamMember(e);
      if (!m || seen.has(m.memberId)) continue;
      seen.add(m.memberId);
      members.push(m);
      if (members.length >= TEAM_LIMITS.members) break;
    }
  }
  if (!members.length) return undefined;
  const templates: string[] = [];
  if (Array.isArray(o.templates)) {
    for (const t of o.templates.slice(0, 64)) {
      const n = cleanDisplayName(t, 60);
      if (n && !templates.includes(n)) templates.push(n);
      if (templates.length >= TEAM_LIMITS.members) break;
    }
  }
  return { templates, members };
}
function parseTeamMember(v: unknown): TeamRecordMember | undefined {
  if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
  const o = v as Record<string, unknown>;
  if (typeof o.memberId !== 'string' || !MEMBER_ID_RE.test(o.memberId)) return undefined;
  if (typeof o.sendBrief !== 'boolean') return undefined; // never read as `true` (fails open)
  const sessions: TeamRecordMember['sessions'] = [];
  if (Array.isArray(o.sessions)) {
    for (const s of o.sessions.slice(0, 50)) {
      const x = s && typeof s === 'object' ? (s as Record<string, unknown>) : undefined;
      if (x && typeof x.id === 'string' && sessionIdOk(typeof o.app === 'string' ? o.app : undefined, x.id) && !sessions.some((y) => y.id === x.id)) sessions.push({ id: x.id, ...(x.briefSent === true ? { briefSent: true as const } : {}) });
    }
  }
  // the same check the template store runs on every read of team-templates.json (FR-031, level `own`): hidden characters, lone surrogates,
  // frame-guard text, lengths in code points, the fields' shapes; the brief is kept as written (spec 120 FR-448). A member that fails is dropped,
  // as the store drops a bad template. The record's `mode` is the member's `permMode`; an unknown mode reads as read-only.
  const cand: Record<string, unknown> = { memberId: o.memberId, name: o.name, role: o.role, app: o.app, sendBrief: o.sendBrief, permMode: o.mode === 'ask' || o.mode === 'allow' ? o.mode : 'read-only' };
  for (const k of ['brief', 'briefFrom', 'profile', 'model', 'effort', 'cap'] as const) if (o[k] !== undefined) cand[k] = o[k];
  const r = checkMember(cand, 'own');
  if (!r.ok) return undefined;
  const m = r.member;
  return {
    memberId: o.memberId, name: m.name, role: m.role, ...(m.brief !== undefined ? { brief: m.brief } : {}), ...(m.briefFrom === 'file' ? { briefFrom: 'file' as const } : {}), sendBrief: m.sendBrief,
    app: m.app, ...(m.model !== undefined ? { model: m.model } : {}), ...(m.effort !== undefined ? { effort: m.effort } : {}),
    mode: m.permMode, ...(m.cap !== undefined ? { cap: m.cap } : {}), ...(m.profile !== undefined ? { profile: m.profile } : {}), sessions,
  };
}

/** Spec 017 FR-034: does a saved folder still carry the old `closed` flag (a door plate)? It is ignored on read and dropped from the file. */
export function hasLegacyClosed(text: string): boolean {
  try {
    const list = (JSON.parse(text) as { folders?: unknown } | null)?.folders;
    return Array.isArray(list) && list.some((e) => !!e && typeof e === 'object' && 'closed' in (e as object));
  } catch {
    return false;
  }
}

/** Parse the file text; unknown shapes and bad entries are dropped, duplicates collapsed. */
export function parseSavedFolders(text: string): SavedFolder[] {
  let doc: unknown;
  try {
    doc = JSON.parse(text);
  } catch {
    return [];
  }
  const list = doc && typeof doc === 'object' && Array.isArray((doc as { folders?: unknown }).folders) ? (doc as { folders: unknown[] }).folders : [];
  const out: SavedFolder[] = [];
  const seen = new Set<string>();
  for (const e of list) {
    if (!e || typeof e !== 'object') continue;
    const o = e as Record<string, unknown>;
    if (typeof o.workspace !== 'string' || !o.workspace || o.workspace.length > 4096 || !path.isAbsolute(o.workspace) || seen.has(o.workspace)) continue;
    seen.add(o.workspace);
    out.push({
      workspace: o.workspace,
      permMode: o.permMode === 'ask' || o.permMode === 'allow' ? o.permMode : 'read-only',
      hidden: o.hidden === true,
      model: typeof o.model === 'string' && o.model.length <= 100 ? o.model : undefined,
      effort: parseEffort(o.effort),
      contextTier: parseTier(o.contextTier),
      ...(parseAutoTier(o.autoTier) ? { autoTier: parseAutoTier(o.autoTier) } : {}), // only when set, so older files read back unchanged
      maxAiCredits: parseCap(o.maxAiCredits),
      floor: typeof o.floor === 'string' && o.floor !== floorOps.GROUND && o.floor.length <= 20 ? o.floor : undefined,
      adapterId: parseAdapterId(o.adapterId),
      ...(parseLabel(o.label) ? { label: parseLabel(o.label) } : {}), // only when set, so older files read back unchanged
      ...(parseDefaultAgent(o.defaultAgent) ? { defaultAgent: parseDefaultAgent(o.defaultAgent) } : {}),
      ...(parseLastSession(o.lastSession) ? { lastSession: parseLastSession(o.lastSession) } : {}),
      ...(parseOpenSessions(o.openSessions) ? { openSessions: parseOpenSessions(o.openSessions) } : {}),
      ...(parseSessionNames(o.sessionNames) ? { sessionNames: parseSessionNames(o.sessionNames) } : {}),
      ...(parsePrevMarks(o.prevPinned) ? { prevPinned: parsePrevMarks(o.prevPinned) } : {}),
      ...(parsePrevMarks(o.prevHidden) ? { prevHidden: parsePrevMarks(o.prevHidden) } : {}),
      ...(parseSessionModes(o.sessionModes) ? { sessionModes: parseSessionModes(o.sessionModes) } : {}),
      ...(parseFirstSent(o.firstSent) ? { firstSent: parseFirstSent(o.firstSent) } : {}),
      ...(parseSessionMcpOff(o.sessionMcpOff) ? { sessionMcpOff: parseSessionMcpOff(o.sessionMcpOff) } : {}),
      ...(typeof o.notesIgnoreOwn === 'string' && /^[0-9]{1,24}:[0-9]{1,24}(?::[0-9]{1,24})?$/.test(o.notesIgnoreOwn) ? { notesIgnoreOwn: o.notesIgnoreOwn } : {}),
      ...(parseTeamRecord(o.team) ? { team: parseTeamRecord(o.team) } : {}), // spec 111: only when set, so older files read back unchanged
      ...(o.notesProject === true || o.notesProject === 'git' ? { notesProject: o.notesProject } : {}), // spec 083 FR-050: only `true` or `'git'` turns it on; anything else is off (the old `notesFile` is dropped: Changes 2026-11-01)
    });
    if (out.length >= MAX_FOLDERS) break;
  }
  return out;
}

/** The floors part of the file (spec 033): a file without it means one ground floor, on, holding every folder. */
export function parseSavedFloors(text: string): FloorsDoc {
  try {
    const doc = JSON.parse(text) as { floors?: unknown; lastFloor?: unknown } | null;
    return doc && typeof doc === 'object' ? floorOps.parseFloors(doc.floors, doc.lastFloor) : floorOps.defaultFloors();
  } catch {
    return floorOps.defaultFloors();
  }
}

/** The saved manual order of rooms, desks and places (spec 033, delta 2026-11-01, issue #677), read tolerantly from the same file as the floors. */
export function parseSavedOrder(text: string): OrderDoc {
  try {
    const doc = JSON.parse(text) as { order?: unknown } | null;
    return parseOrder(doc && typeof doc === 'object' ? doc.order : undefined);
  } catch {
    return emptyOrder();
  }
}

export class FolderStore {
  private folders: SavedFolder[] = [];
  private orderDoc: OrderDoc = emptyOrder();
  private floorsDoc: FloorsDoc = floorOps.defaultFloors();
  /** Spec 116 T008: runs after the saved list gained or lost a folder (main: `memoryOps.recheck()`); never throws into the caller. */
  onListChange: (() => void) | undefined;
  /** How the last `load()` went (spec 114 review): `read` = the file was read and parsed; `missing` = no file (a fresh install); `failed` = a read or parse error, so the floors are the ground floor only and say nothing about the person's floors. */
  lastLoad: 'read' | 'missing' | 'failed' | undefined;
  constructor(private readonly file: string) {}
  private listChanged(): void { try { this.onListChange?.(); } catch { /* the change already happened */ } }

  load(): SavedFolder[] {
    let legacy = false;
    try {
      const text = fs.readFileSync(this.file, 'utf8');
      this.folders = parseSavedFolders(text);
      this.floorsDoc = parseSavedFloors(text);
      legacy = hasLegacyClosed(text);
      this.orderDoc = parseSavedOrder(text);
      // the parsers above are tolerant (a damaged file, a newer version or a changed shape gives no folders and the ground floor): `read` only for a version 1 file whose
      // `floors` list was kept in full (no entry dropped), so the floors are really the person's (spec 114 review); anything else is `failed` for `lastLoad`'s callers
      let whole = false;
      try {
        const j = JSON.parse(text) as { version?: unknown; floors?: unknown } | null;
        if (j && typeof j === 'object' && !Array.isArray(j) && j.version === 1 && Array.isArray(j.floors)) {
          const hasGround = j.floors.some((f) => !!f && typeof f === 'object' && (f as { id?: unknown }).id === floorOps.GROUND);
          whole = this.floorsDoc.floors.length === j.floors.length + (hasGround ? 0 : 1);
        }
      } catch { /* damaged */ }
      this.lastLoad = whole ? 'read' : 'failed';
    } catch (e) {
      this.lastLoad = (e as { code?: unknown } | null)?.code === 'ENOENT' ? 'missing' : 'failed';
      this.folders = [];
      this.orderDoc = emptyOrder();
      this.floorsDoc = floorOps.defaultFloors();
    }
    // A folder pointing at a floor that is gone is on the ground floor (FR-014).
    for (const f of this.folders) if (f.floor && floorOps.floorOf(f.floor, this.floorsDoc) === floorOps.GROUND) f.floor = undefined;
    if (legacy) this.save(); // spec 017 FR-034: the old `closed` flags are dropped from the file now, not at some later save
    this.listChanged();
    return this.list();
  }

  /** A copy of the floors and the default floor for the next added folder. */
  floors(): FloorsDoc {
    return { floors: this.floorsDoc.floors.map((f) => ({ ...f })), lastFloor: this.floorsDoc.lastFloor };
  }

  /** A copy of the saved manual order of rooms, desks and places. */
  order(): OrderDoc {
    return parseOrder(this.orderDoc);
  }

  /** Replaces the saved order with the cleaned document; the cleaned copy is returned (what was kept). Throws when the file could not be written: the order is kept for this run, and the caller says so. */
  setOrder(raw: unknown): OrderDoc {
    this.orderDoc = parseOrder(raw);
    if (!this.save()) throw new ShownError('The order could not be saved.');
    return this.order();
  }

  /** The floor a saved folder is on (ground for unknown folders). */
  floorOfFolder(workspace: string): string {
    return floorOps.floorOf(this.get(workspace)?.floor, this.floorsDoc);
  }

  createFloor(name: unknown): FloorOp {
    return this.applyFloors(floorOps.createFloor(this.floorsDoc, name));
  }

  renameFloor(id: unknown, name: unknown): FloorOp {
    return this.applyFloors(floorOps.renameFloor(this.floorsDoc, id, name));
  }

  reorderFloors(ids: unknown): FloorOp {
    return this.applyFloors(floorOps.reorderFloors(this.floorsDoc, ids));
  }

  /** Deletes the floor and, in the same write, moves its folders back to the ground floor. */
  deleteFloor(id: unknown): FloorOp {
    const r = floorOps.deleteFloor(this.floorsDoc, id);
    if (r.ok) for (const f of this.folders) if (f.floor === id) f.floor = undefined;
    return this.applyFloors(r);
  }

  setFloorOn(id: unknown, on: unknown): FloorOp {
    return this.applyFloors(floorOps.setFloorOn(this.floorsDoc, id, on));
  }

  onlyFloor(id: unknown): FloorOp {
    return this.applyFloors(floorOps.onlyFloor(this.floorsDoc, id));
  }

  /** Moves a saved folder to a floor. Nothing else about the folder changes (FR-005). */
  moveFolder(workspace: string, floorId: unknown): boolean {
    const cur = this.get(workspace);
    if (!cur || typeof floorId !== 'string' || floorOps.floorOf(floorId, this.floorsDoc) !== floorId) return false;
    cur.floor = floorId === floorOps.GROUND ? undefined : floorId;
    this.save();
    return true;
  }

  private applyFloors(r: FloorOp): FloorOp {
    if (r.ok) {
      this.floorsDoc = r.doc;
      this.save();
    }
    return { ...r, doc: this.floors() } as FloorOp;
  }

  list(): SavedFolder[] {
    return this.folders.map((f) => ({ ...f }));
  }

  get(workspace: string): SavedFolder | undefined {
    return this.folders.find((f) => f.workspace === workspace);
  }

  /** Adds the folder, or refreshes its mode/model when it is already saved (the hidden flag is kept), and its adapter when a valid `adapterId` (or `'copilot'`) is given. */
  upsert(entry: Omit<SavedFolder, 'hidden'> & { hidden?: boolean }): void {
    const cur = this.get(entry.workspace);
    if (cur) {
      Object.assign(cur, { permMode: entry.permMode, model: entry.model, effort: entry.effort, contextTier: parseTier(entry.contextTier), maxAiCredits: parseCap(entry.maxAiCredits) });
      if (entry.adapterId === DEFAULT_ADAPTER || parseAdapterId(entry.adapterId) !== undefined) cur.adapterId = parseAdapterId(entry.adapterId);
    } else {
      // A new folder goes to the requested floor (unknown -> ground), which becomes the default for the next one (FR-006).
      const floor = floorOps.floorOf(entry.floor, this.floorsDoc);
      this.folders.push({ ...entry, permMode: entry.permMode, hidden: entry.hidden === true, floor: floor === floorOps.GROUND ? undefined : floor, adapterId: parseAdapterId(entry.adapterId) });
      if (entry.floor !== undefined) this.floorsDoc = { ...this.floorsDoc, lastFloor: floor };
    }
    this.save();
    if (!cur) this.listChanged();
  }

  setHidden(workspace: string, hidden: boolean): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    cur.hidden = hidden;
    this.save();
    return true;
  }

  /** Remember the credit cap for this folder (undefined/invalid = no cap). */
  setMaxAiCredits(workspace: string, cap: unknown): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    cur.maxAiCredits = parseCap(cap);
    this.save();
    return true;
  }

  /** Remember the model choice of an applied switch (spec 030): the model, the effort (`null` clears it, `undefined` keeps it) and the tier (`undefined` = default). Saved in this app's own file only. */
  setModelChoice(workspace: string, choice: { model: string; effort?: string | null; contextTier?: ContextTier; autoTier?: AutoTier | null }): boolean {
    const cur = this.get(workspace);
    if (!cur || !choice.model || choice.model.length > 100) return false;
    cur.model = choice.model;
    if (choice.effort === null) cur.effort = undefined;
    else if (choice.effort !== undefined) cur.effort = parseEffort(choice.effort) ?? cur.effort;
    const t = parseTier(choice.contextTier);
    cur.contextTier = t === 'long' ? 'long' : undefined;
    const at = parseAutoTier(choice.autoTier); // spec 007 FR-016: undefined keeps the saved tier (a switch to another model keeps it), null clears it
    if (at) cur.autoTier = at;
    else if (choice.autoTier === null) delete cur.autoTier;
    this.save();
    return true;
  }

  /** Spec 007 FR-019: the tier the runtime kept after a failed tier switch (`null` = none of its own). Only the tier changes. */
  setAutoTier(workspace: string, tier: AutoTier | null): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    const t = parseAutoTier(tier);
    if (t) cur.autoTier = t;
    else delete cur.autoTier;
    this.save();
    return true;
  }

  /** Remember which agent kind this folder uses (spec 012 FR-044). `copilot` clears the field; a malformed id is refused. */
  setAdapterId(workspace: string, id: unknown): boolean {
    const cur = this.get(workspace);
    if (!cur || (id !== DEFAULT_ADAPTER && parseAdapterId(id) === undefined)) return false;
    cur.adapterId = parseAdapterId(id);
    this.save();
    return true;
  }

  /** Sets the folder's display name (FR-018); an empty or invalid name clears it. Returns the saved label, or false for an unknown folder. */
  setLabel(workspace: string, label: unknown): { label: string | undefined } | false {
    const cur = this.get(workspace);
    if (!cur) return false;
    cur.label = parseLabel(label);
    this.save();
    return { label: cur.label };
  }

  /** Sets (a valid id) or clears (`null`) the folder's default agent (spec 043 FR-009); false for an unknown folder or a bad id. */
  setDefaultAgent(workspace: string, profileId: unknown): { defaultAgent: string | undefined } | false {
    const cur = this.get(workspace);
    if (!cur || (profileId !== null && !parseDefaultAgent(profileId))) return false;
    cur.defaultAgent = profileId === null ? undefined : parseDefaultAgent(profileId);
    this.save();
    return { defaultAgent: cur.defaultAgent };
  }

  /** Records the folder's last used session (FR-020); written only when it changes. `copilot` is not written, as for `adapterId`. */
  setLastSession(workspace: string, id: string, adapterId: string | undefined): boolean {
    const cur = this.get(workspace);
    const next = parseLastSession({ id, adapterId });
    if (!cur || !next) return false;
    if (cur.lastSession?.id === next.id && cur.lastSession?.adapterId === next.adapterId) return true;
    cur.lastSession = next;
    this.save();
    return true;
  }

  /** Forgets the last session when it is that one (FR-020: the session was removed from the folder). */
  clearLastSession(workspace: string, id: string): void {
    const cur = this.get(workspace);
    if (!cur || cur.lastSession?.id !== id) return;
    cur.lastSession = undefined;
    this.save();
  }

  /** Spec 052 FR-088: the session is open in this folder (it got a message, or was resumed). Written only when new; past 6 the oldest one other than the last session is dropped. */
  addOpenSession(workspace: string, id: string, adapterId: string | undefined): boolean {
    const cur = this.get(workspace);
    const next = parseLastSession({ id, adapterId });
    if (!cur || !next) return false;
    const list = cur.openSessions ?? [];
    const at = list.findIndex((x) => x.id === next.id);
    if (at >= 0 && list[at].adapterId === next.adapterId) return true;
    const out = list.filter((x) => x.id !== next.id);
    out.push(next);
    while (out.length > MAX_OPEN_SESSIONS) {
      const drop = out.findIndex((x) => x.id !== cur.lastSession?.id);
      out.splice(drop < 0 ? 0 : drop, 1);
    }
    cur.openSessions = out;
    this.save();
    return true;
  }

  /** FR-088: the session left the folder (Remove from office, replaced by a resumed one); it is not restored any more. Also forgets it as the last session. */
  removeOpenSession(workspace: string, id: string): void {
    const cur = this.get(workspace);
    if (!cur) return;
    const list = cur.openSessions ?? [];
    const out = list.filter((x) => x.id !== id);
    const wasLast = cur.lastSession?.id === id;
    if (out.length === list.length && !wasLast) return;
    cur.openSessions = out.length ? out : undefined;
    if (wasLast) cur.lastSession = undefined;
    this.save();
  }

  /** The user's name entry for a session of this folder (spec 059 FR-005), or undefined. */
  sessionNameOf(workspace: string, src: string, id: string): SessionNameEntry | undefined {
    const e = this.get(workspace)?.sessionNames?.find((x) => x.src === src && x.id === id);
    return e ? { ...e } : undefined;
  }

  /** All name entries of a folder (copies). */
  sessionNames(workspace: string): SessionNameEntry[] {
    return (this.get(workspace)?.sessionNames ?? []).map((e) => ({ ...e }));
  }

  /**
   * Sets (a valid entry) or removes (`undefined` name) the user's name for a session (FR-005). The entry goes to the end of the list,
   * so past 200 the least recently set one is dropped. No write when nothing changes. Returns false for an unknown folder, a bad id or
   * name, or when the file could not be written (the in-memory list is then put back).
   */
  setSessionName(workspace: string, src: string, id: string, name: string | undefined, flags: { inApp?: boolean; pending?: boolean } = {}): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    const next = name === undefined ? undefined : parseSessionNameEntry({ src, id, name, inApp: flags.inApp === true, pending: flags.pending === true });
    if (name !== undefined && !next) return false;
    if (name === undefined && !SESSION_NAME_ID.test(id)) return false;
    const list = cur.sessionNames ?? [];
    const at = list.findIndex((x) => x.src === src && x.id === id);
    if (!next) {
      if (at < 0) return true;
    } else if (at >= 0 && at === list.length - 1 && list[at].name === next.name && !!list[at].inApp === !!next.inApp && !!list[at].pending === !!next.pending) {
      return true;
    }
    const before = cur.sessionNames;
    const out = list.filter((_, i) => i !== at);
    if (next) out.push(next);
    cur.sessionNames = out.length ? out.slice(-MAX_SESSION_NAMES) : undefined;
    if (this.save()) return true;
    cur.sessionNames = before;
    return false;
  }

  /**
   * Spec 111 FR-040 (the T011 delta): saves the room's team record and the members' session names in ONE write. A room that is not in the list is
   * added (read-only, no model, no adapter id: the members carry their own). False (the in-memory state put back, nothing changed) for a record or name
   * that does not parse whole, a folder that cannot be added, or a write that failed.
   */
  setTeamRecord(workspace: string, team: unknown, names: Array<{ src: string; id: string; name: string }> = []): boolean {
    const rec = parseTeamRecord(team);
    // a record that loses a member, or a FIELD of a member, in the parse is refused, never saved smaller (a brief cut to nothing would leave `sendBrief` true)
    if (!rec || !isDeepStrictEqual(rec, JSON.parse(JSON.stringify(team)))) return false;
    const entries: SessionNameEntry[] = [];
    for (const n of names) {
      const e = parseSessionNameEntry({ src: n.src, id: n.id, name: n.name });
      if (!e) return false;
      entries.push(e);
    }
    let cur = this.get(workspace);
    const created = !cur;
    if (!cur) {
      if (typeof workspace !== 'string' || !workspace || workspace.length > 4096 || !path.isAbsolute(workspace) || this.folders.length >= MAX_FOLDERS) return false;
      cur = { workspace, permMode: 'read-only', hidden: false };
      this.folders.push(cur);
    }
    const before = { team: cur.team, sessionNames: cur.sessionNames };
    cur.team = rec;
    if (entries.length) {
      const list = (cur.sessionNames ?? []).filter((x) => !entries.some((e) => e.src === x.src && e.id === x.id));
      cur.sessionNames = [...list, ...entries].slice(-MAX_SESSION_NAMES);
    }
    if (this.save()) { if (created) this.listChanged(); return true; }
    if (created) this.folders = this.folders.filter((f) => f !== cur);
    else { cur.team = before.team; cur.sessionNames = before.sessionNames; }
    return false;
  }

  /**
   * Spec 111 (review of T011): puts back the room as it was before a failed batch, in one write: the team record (`previous`, undefined = none), the
   * WHOLE list of session names (`previousNames`: the batch may have pushed out older names of other sessions, so it is put back, not filtered), and
   * a room that `setTeamRecord` created removed (`removeRoom`). The in-memory state is put back when the write fails (false).
   */
  restoreTeamRecord(workspace: string, previous: unknown, previousNames: unknown, removeRoom: boolean): boolean {
    const cur = this.get(workspace);
    if (!cur) return true;
    const prev = previous === undefined ? undefined : parseTeamRecord(previous);
    if (previous !== undefined && !prev) return false;
    const before = { team: cur.team, sessionNames: cur.sessionNames, folders: this.folders };
    if (prev) cur.team = prev; else delete cur.team;
    cur.sessionNames = parseSessionNames(previousNames);
    if (removeRoom && !prev) this.folders = this.folders.filter((f) => f !== cur);
    if (this.save()) { if (this.folders !== before.folders) this.listChanged(); return true; }
    cur.team = before.team; cur.sessionNames = before.sessionNames; this.folders = before.folders;
    return false;
  }

  /** Removes the name of a session that Durbar deleted (spec 059 FR-005, spec 006 FR-029). */
  dropSessionName(workspace: string, src: string, id: string): void {
    this.setSessionName(workspace, src, id, undefined);
  }

  /**
   * Pin, unpin, hide or unhide one row of Previous sessions (FR-024..FR-026). Pin and hide exclude each other: pinning clears a
   * hide and hiding clears a pin. A bad `src` or id, an unknown folder, or a no-op writes nothing. Returns false only for a refusal.
   */
  markPrevious(workspace: string, src: unknown, id: unknown, mark: unknown): boolean {
    const cur = this.get(workspace);
    if (!cur || !markSrcOk(src) || !markIdOk(src, id)) return false;
    if (mark !== 'pin' && mark !== 'unpin' && mark !== 'hide' && mark !== 'unhide') return false;
    const same = (x: PrevMark): boolean => x.src === src && x.id === id;
    const pinned = cur.prevPinned ?? [];
    const hidden = cur.prevHidden ?? [];
    const wantPin = mark === 'pin';
    const wantHide = mark === 'hide';
    const inPin = pinned.some(same);
    const inHide = hidden.some(same);
    if (wantPin ? inPin && !inHide : wantHide ? inHide && !inPin : mark === 'unpin' ? !inPin : !inHide) return true;
    const nextPin = pinned.filter((x) => !same(x));
    const nextHide = hidden.filter((x) => !same(x));
    if (wantPin) nextPin.push({ src, id });
    if (wantHide) nextHide.push({ src, id });
    cur.prevPinned = nextPin.length ? nextPin.slice(-MAX_PREV_MARKS) : undefined;
    cur.prevHidden = nextHide.length ? nextHide.slice(-MAX_PREV_MARKS) : undefined;
    this.save();
    return true;
  }

  /** Forgets any pin or hide of this session (FR-029: Durbar deleted it). */
  dropPrevious(workspace: string, src: string, id: string): void {
    const cur = this.get(workspace);
    if (!cur) return;
    const keep = (x: PrevMark): boolean => !(x.src === src && x.id === id);
    const pin = (cur.prevPinned ?? []).filter(keep);
    const hide = (cur.prevHidden ?? []).filter(keep);
    if (pin.length === (cur.prevPinned ?? []).length && hide.length === (cur.prevHidden ?? []).length) return;
    cur.prevPinned = pin.length ? pin : undefined;
    cur.prevHidden = hide.length ? hide : undefined;
    this.save();
  }

  /** Spec 083 FR-050 (T042): the project-file switch of the folder's notes; `false` when the folder is not saved or the file could not be written. */
  setNotesFile(workspace: string, on: boolean, git = false): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    const was = cur.notesProject;
    if (on) cur.notesProject = git ? 'git' : true;
    else delete cur.notesProject;
    if (this.save()) return true;
    if (was) cur.notesProject = was; else delete cur.notesProject; // not remembered: the switch keeps its old position
    return false;
  }

  /** Spec 083: record the identity of the `.durbar/notes/.gitignore` Durbar made (or forget it); `false` when the folder is not saved or the list could not be written. */
  setNotesIgnoreOwn(workspace: string, id: string | undefined): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    const was = cur.notesIgnoreOwn;
    if (id) cur.notesIgnoreOwn = id; else delete cur.notesIgnoreOwn;
    if (this.save()) return true;
    if (was) cur.notesIgnoreOwn = was; else delete cur.notesIgnoreOwn;
    return false;
  }

  /** Remember the permission mode chosen for this folder (used when the agent is restored on the next start). */
  setPermMode(workspace: string, permMode: SavedPermMode): boolean {
    const cur = this.get(workspace);
    if (!cur) return false;
    cur.permMode = permMode;
    this.save();
    return true;
  }

  /** Spec 003 (2026-10-21): remember the mode of one session of this folder (written only when it changes; newest 50 kept, a re-chosen mode moves to the end). */
  setSessionMode(workspace: string, id: string, permMode: SavedPermMode): boolean {
    const cur = this.get(workspace);
    if (!cur || !SESSION_ID.test(id) || !parseMode(permMode)) return false;
    const list = cur.sessionModes ?? [];
    if (list.some((x) => x.id === id && x.mode === permMode)) return true; // unchanged: no write (it is called on every message)
    const out = list.filter((x) => x.id !== id);
    out.push({ id, mode: permMode });
    cur.sessionModes = out.slice(-MAX_SESSION_MODES);
    this.save();
    return true;
  }

  /** Spec 114 FR-025: what this session was sent first, or undefined. */
  firstSentOf(workspace: string, id: string): FirstSentEntry | undefined {
    const e = this.get(workspace)?.firstSent?.find((x) => x.id === id);
    return e ? { id: e.id, parts: e.parts.map((p) => ({ ...p })), ...(e.skipped ? { skipped: true as const } : {}), ...(e.current ? { current: e.current.map((p) => ({ ...p })) } : {}), ...(e.keyId ? { keyId: e.keyId } : {}), ...(e.floor ? { floor: e.floor } : {}) } : undefined;
  }

  /**
   * Spec 114 FR-025: record one rules part (kind and digest) as sent in a session (newest 50 sessions kept, a touched session moves to the end). False for an unsaved folder, a bad id, kind or digest.
   * T018: `stamp` is the key id and the floor id of this write. The key id is written only on a record that is new (or holds a skip only) or already has this key id: a record without one
   * (written before T018) stays "unknown", and one under another key id starts again (its digests mean nothing under this key).
   */
  recordFirstSent(workspace: string, id: string, kind: FirstSentKind, digest: string, stamp?: { keyId?: string; floor?: string }): boolean {
    const cur = this.get(workspace);
    if (!cur || !SESSION_ID.test(id) || !FIRST_KINDS.includes(kind) || !DIGEST16.test(digest)) return false;
    const list = cur.firstSent ?? [];
    const found = list.find((x) => x.id === id);
    const keyId = stamp?.keyId !== undefined && KEY_ID8.test(stamp.keyId) ? stamp.keyId : undefined;
    const floor = stamp?.floor !== undefined && FLOOR_ID.test(stamp.floor) ? stamp.floor : undefined;
    const old = found && found.keyId && keyId && found.keyId !== keyId ? { ...found, parts: [] as FirstSentEntry['parts'], keyId: undefined, floor: undefined } : found;
    const known = old?.keyId ?? (old && old.parts.length > 0 ? undefined : keyId); // a record with parts and no key id stays unknown
    if (old?.parts.some((p) => p.kind === kind && p.digest === digest) && list[list.length - 1] === old && old === found && (floor === undefined || old.floor === floor)) return true; // unchanged: no write
    const parts = addPart(old?.parts ?? [], kind, digest);
    const fl = floor ?? old?.floor;
    cur.firstSent = [...list.filter((x) => x.id !== id), { id, parts, ...(old?.skipped ? { skipped: true as const } : {}), ...(known ? { keyId: known } : {}), ...(fl ? { floor: fl } : {}) }].slice(-MAX_FIRST_SENT);
    this.save();
    return true;
  }

  /**
   * Spec 114 T018 (FR-026): after an Updated rules frame went, the record is current: the fresh `parts` (general, floor) under this key id, the floor id of now, and the frame's own digest
   * (`updated`, the older frames kept up to `MAX_UPDATED_PARTS`). Only a record that is known (this key id) and not skipped is replaced; false otherwise.
   */
  replaceFirstSent(workspace: string, id: string, fresh: Array<{ kind: 'general' | 'floor'; digest: string }>, updated: string, stamp: { keyId: string; floor?: string }): boolean {
    const cur = this.get(workspace);
    const old = cur?.firstSent?.find((x) => x.id === id);
    if (!cur || !old || old.skipped || old.keyId !== stamp.keyId || !KEY_ID8.test(stamp.keyId) || !DIGEST16.test(updated) || !fresh.every((p) => (p.kind === 'general' || p.kind === 'floor') && DIGEST16.test(p.digest))) return false;
    let parts = old.parts.map((p) => ({ ...p })); // the first frames stay: the history gate matches them (FR-051)
    parts = addPart(parts, 'updated', updated);
    const fl = stamp.floor !== undefined && FLOOR_ID.test(stamp.floor) ? stamp.floor : undefined;
    cur.firstSent = [...(cur.firstSent ?? []).filter((x) => x.id !== id), { id, parts, current: fresh.map((p) => ({ kind: p.kind, digest: p.digest })), keyId: stamp.keyId, ...(fl ? { floor: fl } : {}) }].slice(-MAX_FIRST_SENT);
    this.save();
    return true;
  }

  /** Spec 114 FR-023, FR-025: the person chose no rules for this session. */
  skipFirstSent(workspace: string, id: string): boolean {
    const cur = this.get(workspace);
    if (!cur || !SESSION_ID.test(id)) return false;
    const list = cur.firstSent ?? [];
    const old = list.find((x) => x.id === id);
    if (old?.skipped && list[list.length - 1] === old) return true;
    cur.firstSent = [...list.filter((x) => x.id !== id), { id, parts: old?.parts ?? [], skipped: true as const }].slice(-MAX_FIRST_SENT);
    this.save();
    return true;
  }

  /** Spec 114 FR-023 (T019): forget a session's record that holds only a skip (no part): the chat id's skip once it has been carried to the thread id. A record with a sent part is never removed. True when one was removed. */
  forgetSkippedFirstSent(workspace: string, id: string): boolean {
    const cur = this.get(workspace);
    const old = cur?.firstSent?.find((x) => x.id === id);
    if (!cur || !old || !old.skipped || old.parts.length > 0) return false;
    cur.firstSent = (cur.firstSent ?? []).filter((x) => x.id !== id);
    this.save();
    return true;
  }

  /**
   * Spec 012 FR-524: the records of session `from`, which was replaced, go to `to` in one write: the first-message record, the user's
   * name. The old id leaves the open sessions, the saved modes and the MCP switches (main writes those under `to` right after). A name or a record with a sent part that `to` already has is newer and stays.
   * Returns the name to hand to the agent app again (it had it, or was waiting for it).
   */
  followSessionId(workspace: string, src: string, from: string, to: string): string | undefined {
    const cur = this.get(workspace);
    if (!cur || from === to || !SESSION_ID.test(to)) return undefined;
    const before = { firstSent: cur.firstSent, sessionNames: cur.sessionNames, openSessions: cur.openSessions, sessionModes: cur.sessionModes, sessionMcpOff: cur.sessionMcpOff };
    const sent = cur.firstSent?.find((x) => x.id === from);
    const newer = cur.firstSent?.find((x) => x.id === to);
    if (sent && !newer?.parts.length) cur.firstSent = [...(cur.firstSent ?? []).filter((x) => x !== sent && x !== newer), { ...sent, id: to, ...(newer?.skipped ? { skipped: true as const } : {}) }];
    const names = cur.sessionNames ?? [];
    const name = names.some((x) => x.src === src && x.id === to) ? undefined : names.find((x) => x.src === src && x.id === from);
    const forApp = !!(name?.inApp || name?.pending); // `pending`: confirmed by the app's title, as any waiting name
    if (name) cur.sessionNames = [...names.filter((x) => x !== name), { src, id: to, name: name.name, ...(forApp ? { pending: true as const } : {}) }];
    const without = <T extends { id: string }>(list: T[] | undefined): T[] | undefined => { const out = list?.filter((x) => x.id !== from); return out?.length ? out : undefined; };
    cur.openSessions = without(cur.openSessions);
    cur.sessionModes = without(cur.sessionModes);
    cur.sessionMcpOff = without(cur.sessionMcpOff);
    if (!this.save()) {
      Object.assign(cur, before);
      return undefined;
    }
    return forApp ? name?.name : undefined;
  }

  /** Spec 058 (2026-11-14 delta): the servers switched off for one session of this folder (names only); empty when none or when nothing is saved. */
  sessionMcpOff(workspace: string, id: string): string[] {
    return [...(this.get(workspace)?.sessionMcpOff?.find((x) => x.id === id)?.off ?? [])];
  }

  /** Spec 058 (2026-11-14 delta): remember the servers switched off for one session (written only when the list changes; an empty list forgets the entry; newest 50 sessions kept). */
  setSessionMcpOff(workspace: string, id: string, names: Iterable<string>): boolean {
    const cur = this.get(workspace);
    if (!cur || !SESSION_ID.test(id)) return false;
    const off = [...new Set([...names].filter(mcpOffNameOk))].slice(0, MAX_MCP_OFF_NAMES);
    const list = cur.sessionMcpOff ?? [];
    const was = list.find((x) => x.id === id)?.off ?? [];
    if (was.length === off.length && was.every((n, i) => n === off[i])) return true; // unchanged: no write (it is called on every message)
    const out = list.filter((x) => x.id !== id);
    if (off.length) out.push({ id, off });
    cur.sessionMcpOff = out.length ? out.slice(-MAX_SESSION_MCP_OFF) : undefined;
    this.save();
    return true;
  }

  remove(workspace: string): boolean {
    const n = this.folders.length;
    this.folders = this.folders.filter((f) => f.workspace !== workspace);
    if (this.folders.length === n) return false;
    // FR-081: a folder added again later has no saved position, so it must not come back to its old place
    const rooms = this.orderDoc.rooms.filter((r) => r !== workspace);
    const desks = Object.fromEntries(Object.entries(this.orderDoc.desks).filter(([k]) => k !== workspace));
    this.orderDoc = { ...this.orderDoc, rooms, desks };
    this.save();
    this.listChanged();
    return true;
  }

  /** Write atomically (temp file + rename). A failure is swallowed: the list just is not remembered. */
  private save(): boolean {
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      atomicWriteSync(this.file, JSON.stringify({ version: 1, floors: this.floorsDoc.floors, lastFloor: this.floorsDoc.lastFloor, folders: this.folders, ...(this.orderDoc.rooms.length || this.orderDoc.places.length || Object.keys(this.orderDoc.desks).length ? { order: this.orderDoc } : {}) }, null, 2));
      return true;
    } catch {
      /* read-only profile, disk full, ...: keep working without persistence */
      return false;
    }
  }
}
