/**
 * Spec 120 FR-449 (2026-12-07 "held values in start errors"): the exact held values (env and header values of MCP servers) never reach the
 * window, the log or saved state; in error text they become `••••••` and the rest stays as sent. Pure: no Electron.
 */
import type { McpServerSpec } from '../shared/mcp';
import { envVarName, HIDDEN_CHARS, maskBareTokenShapes, maskTokenShapes, loneSurrogateCopies, lowerPercent, secretFlag } from '../shared/redact';
import { TITLE_DROP_RE } from '../adapters/history';

export const HELD_MARK = '••••••';
/** Shown instead of text that could not be checked at a site that is not a start (`failText`, events). */
export const HELD_UNCHECKED_NEUTRAL = 'Details were hidden because they could not be checked.';
/** Shown instead of an error text when the held values could not be read: fail closed, never the raw text. */
export const HELD_UNCHECKED = 'The agent app refused to start. Details were hidden because they could not be checked.';

/** Spec 069 FR-070: words that cannot be a secret (`AUTH_ENABLED: true`); also never hidden as a held value (so a held `true` is not hidden in error text: stated in spec 120). */
export const NEVER_SECRET = /^(?:true|false|none|null)$/i;

/** The URL-encoded form (also with lowercase hex, `%ed`); a lone surrogate has no UTF-8 form, so `encodeURIComponent` throws and that one form is skipped (the value as sent and the copies of `loneSurrogateCopies` are still hidden). */
const urlForm = (d: string): string[] => { try { const u = encodeURIComponent(d); return [u, ...lowerPercent(u)]; } catch { return []; } };

/** The forms an echo of a text can take: as it is, JSON-escaped once or twice, URL-encoded, and whitespace-normalized, and as Codex's `reasonOf` writes it (each run of control characters becomes one space, no collapsing of a space beside it). Base64 is not found: `[KNOWN GAP]`. */
const formsOf = (d: string): string[] => {
  const once = JSON.stringify(d).slice(1, -1);
  return [d, once, JSON.stringify(once).slice(1, -1), ...urlForm(d), d.replace(/[\s\u0000-\u001f\u007f]+/g, ' ').trim(), d.replace(/[\u0000-\u001f\u007f-\u009f]+/g, ' ')];
};

/** A value with its line ends as sent, as LF and as CRLF (an echo through a file, a pipe or JSON can change them; the JSON and URL forms keep them as `\\r\\n`, `%0D%0A`). */
const lineEnds = (d: string): string[] => [...new Set([d, d.replace(/\r\n/g, '\n'), d.replace(/\r?\n/g, '\r\n')])];

/**
 * The value as a session title shows it: `cleanSessionTitle` (`TITLE_DROP_RE`, one definition) DELETES control, zero-width, bidi and BOM characters before the search
 * sees the title, so `exampleAAA\u0001exampleBBB` is `exampleAAAexampleBBB` there (spec 120 *Changes* 2026-12-20, review of PR 2392 R1). One more form when that changes it.
 */
const titleForm = (d: string): string[] => { const t = d.replace(TITLE_DROP_RE, ''); return t !== d ? [t] : []; };

/** Every echo form of `d` (with each of its line ends, and as a title shows it), and of each copy a value with a lone surrogate takes through an env or a pipe (`loneSurrogateCopies`). */
export const echoForms = (d: string): string[] => [...lineEnds(d), ...loneSurrogateCopies(d)].flatMap((x) => [...formsOf(x), ...titleForm(x)]);

/** The shortest text a cut can have produced: every adapter cut (`.slice(0, N)`, listed in spec 120 *Changes* 2026-12-07) is 200 characters or more (the lowest real N is 200, `copilotSandbox.ts` list; text cuts are 300 or more). */
export const CUT_MIN_TEXT = 200;

/**
 * Whether a text may have been cut: 200+ characters (an adapter's `.slice(0, N)`), or one that ends with `…` before trailing blanks, invisible or control characters
 * and marks, whatever its length (`sandboxReason` steps back to a word boundary and adds it). Decide it on the text as sent: a text that is changed after (marked,
 * made one line) can stop looking cut.
 */
export function looksCut(text: string): boolean {
  return text.length >= CUT_MIN_TEXT || cutEndOf(text).ellipsis;
}

/** what `clipDiff` (`shared/diff.ts`) and the adapters' `cut` (`shared/redact.ts`) write after a text they cut */
const CUT_SUFFIX = /(?:\n… \d{1,9} more lines? not shown| \[truncated\])$/;
const MARK_AT_END = /⟦[^⟦⟧\s]{1,12}⟧$/;
/** A character that shows nothing, so it cannot hide a cut: whitespace or a character Durbar marks as hidden (the shared `HIDDEN_CHARS`: every default-ignorable and format character, the controls, U+2800 and the other blank glyphs). One definition (FR-031). */
const INVISIBLE = new RegExp(`^(?:\\s|${HIDDEN_CHARS.source})$`, 'u');

/**
 * Where the cut part of a text ends: before trailing blanks, hidden characters (`HIDDEN_CHARS`), marks (`⟦U+FEFF⟧`, `⟦ESC⟧`: a mark made after the cut) and any
 * `…` among them; `ellipsis` says whether that `…` was there. Walked from the end, one step per character: linear.
 */
export function cutEndOf(text: string): { end: number; ellipsis: boolean } {
  let end = text.length;
  let ellipsis = false;
  for (;;) {
    if (end > 0 && INVISIBLE.test(text[end - 1])) { end--; continue; }
    if (end > 1 && INVISIBLE.test(text.slice(end - 2, end))) { end -= 2; continue; } // a format character outside the BMP (a surrogate pair)
    if (text[end - 1] === '⟧') {
      const open = text.lastIndexOf('⟦', end - 2);
      if (open !== -1 && end - open <= 14 && MARK_AT_END.test(text.slice(open, end))) { end = open; continue; }
    }
    if (text[end - 1] === 'n' || text[end - 1] === ']') { // a cut an earlier step made and marked (review round 1): `\n… N more lines not shown` (an edit diff), ` [truncated]` (`cut`)
      const t = CUT_SUFFIX.exec(text.slice(Math.max(0, end - 48), end));
      if (t) { end -= t[0].length; ellipsis = true; continue; }
    }
    if (text[end - 1] === '…') { end--; ellipsis = true; continue; } // `……` or `… …`: every ellipsis among the invisible characters is part of the cut
    return { end, ellipsis };
  }
}

/** A blank as `\s` reads it: every run of these is one blank for the match (an echo can change spaces, tabs and line ends). */
const isBlank = (c: number): boolean =>
  c === 32 || (c >= 9 && c <= 13) || c === 0xa0 || c === 0x1680 || (c >= 0x2000 && c <= 0x200a) || c === 0x2028 || c === 0x2029 || c === 0x202f || c === 0x205f || c === 0x3000 || c === 0xfeff;

/** `text` with each run of blanks made one space, and where each of its characters starts in `text` (`at`; none when nothing changed); linear. */
function oneBlank(text: string): { n: string; at?: Int32Array } {
  if (!/[^\S ]|\s\s/.test(text)) return { n: text };
  const at = new Int32Array(text.length);
  let n = '';
  let k = 0;
  let from = 0;
  for (let i = 0; i < text.length; ) {
    if (!isBlank(text.charCodeAt(i))) { at[k++] = i++; continue; }
    n += text.slice(from, i) + ' ';
    at[k++] = i;
    while (i < text.length && isBlank(text.charCodeAt(i))) i++;
    from = i;
  }
  n += text.slice(from);
  return { n, at: at.subarray(0, k) };
}

/** The KMP failure table of `f`: `t[i]` is the longest proper prefix of `f` that ends at `i`. */
function failure(f: string): Int32Array {
  const t = new Int32Array(f.length);
  for (let i = 1, k = 0; i < f.length; i++) {
    while (k > 0 && f.charCodeAt(i) !== f.charCodeAt(k)) k = t[k - 1];
    if (f.charCodeAt(i) === f.charCodeAt(k)) k++;
    t[i] = k;
  }
  return t;
}

/**
 * The union of the places `f` occurs in `n`, linear in `n.length + f.length`: `indexOf` finds a match, then the match is extended by `f`'s period while the text goes
 * on with it (a match at `at + p` needs only the next `p` characters), and the search goes on after the last match. Another match closer than the period would make a
 * shorter period, so none is missed; the matches the search finds are more than `f.length - p` apart (a periodic value in a periodic text is not read once per shift).
 */
function occurrences(n: string, f: string, spans: Array<[number, number]>, tableOf: (f: string) => Int32Array = failure): void {
  let at = n.indexOf(f);
  if (at === -1) return;
  const t = tableOf(f);
  const p = f.length - t[f.length - 1];
  const tail = f.slice(f.length - p);
  while (at !== -1) {
    let last = at;
    while (n.startsWith(tail, last + f.length)) last += p;
    spans.push([at, last + f.length]);
    at = n.indexOf(f, last + 1);
  }
}

/** The longest prefix of `f` that the text ends with at `end` (shorter than `f`), with the KMP automaton over the last `f.length - 1` characters: linear. */
function cutPrefix(n: string, end: number, f: string, t: Int32Array): number {
  let q = 0;
  for (let i = Math.max(0, end - f.length + 1); i < end; i++) {
    const c = n.charCodeAt(i);
    while (q > 0 && c !== f.charCodeAt(q)) q = t[q - 1];
    if (c === f.charCodeAt(q)) q++;
    if (q === f.length) q = t[q - 1];
  }
  return q;
}

/**
 * The one replace loop: values of 4+ characters (not a never-secret word), every form of `echoForms`; the UNION of all matched spans is replaced by `••••••` (one value
 * inside another, or two overlapping, leave no part). Blanks: each run of blanks (`\s`: spaces, tabs, line ends) in the text and in a form is one blank, so an echo with
 * other line ends, doubled spaces or a tab is the value too (the text is read once with its runs made one space, `oneBlank`, and each span mapped back); a form is
 * matched by its non-blank text (4+ characters, its edge blanks are not part of it). A cut text (an adapter's `.slice`) can keep only part of a value: a 4+ character
 * prefix of a form at the END of a text of `CUT_MIN_TEXT` characters or more, or of any text that ends with `…` (before it), is hidden too (every adapter cut keeps the
 * HEAD of the text, so no suffix rule). `opts.cut` gives that decision when the caller made it on the text as sent (`looksCut`); the end of the cut part is found the
 * same way either way. Linear in the text and each form (spec 120 *Changes* 2026-12-09, review of PR 2392): no search restarts at every shift of a periodic value.
 * Limit: such a text that ends with the first 4+ characters of a held value loses them even when they were an ordinary word (a short "Waiting for localhost…" with a
 * held `localhost:8080` becomes "Waiting for ••••••…"). Limit: base64 and other encodings are not found by an exact match.
 */
export function hideHeld(text: string, values: readonly string[], opts: { cut?: boolean } = {}): string {
  return hideForms(text, heldForms(values), opts);
}

/**
 * The forms `hideHeld` looks for, built once for many texts (`hideForms`): `blank`, each run of blanks one space and the edge blanks off, when that leaves 4+ characters;
 * `exact`, a form of 4+ characters that is mostly blanks (`\tab\n`), looked for as it is (blanks as sent), as slice 1 did.
 */
export interface HeldForms { blank: string[]; exact: string[]; /** each form's KMP table, made when first needed and kept with the forms */ tables: Map<string, Int32Array> }
export function heldForms(values: readonly string[]): HeldForms {
  const blank = new Set<string>();
  const exact = new Set<string>();
  for (const f of values.filter((v) => typeof v === 'string' && v.length >= 4 && !NEVER_SECRET.test(v)).flatMap(echoForms)) {
    const b = f.replace(/\s+/g, ' ').trim();
    if (b.length >= 4) blank.add(b);
    else if (f.length >= 4) exact.add(f);
  }
  return { blank: [...blank], exact: [...exact], tables: new Map() };
}

/** Whether there is nothing to look for: no value, or only ones too short or never secret (`true`, `null`). The one gate for "no value is held". */
export const holdsNothing = (held: HeldForms): boolean => !held.blank.length && !held.exact.length;

/** `hideHeld` with the forms of `heldForms`. */
export function hideForms(text: string, held: HeldForms, opts: { cut?: boolean } = {}): string {
  const forms = held.blank;
  if (holdsNothing(held) || !text) return text;
  const tableOf = (f: string): Int32Array => {
    let t = held.tables.get(f);
    if (!t) { t = failure(f); held.tables.set(f, t); }
    return t;
  };
  const { n, at: map } = oneBlank(text);
  const at = (i: number): number => (map ? map[i] : i);
  const len = map ? map.length : n.length;
  const found: Array<[number, number]> = [];
  for (const f of forms) occurrences(n, f, found, tableOf);
  const spans: Array<[number, number]> = found.map(([a, b]) => [at(a), at(b - 1) + 1]); // a form starts and ends with a non-blank, so each end maps to one character
  for (const f of held.exact) occurrences(text, f, spans, tableOf);
  if (opts.cut ?? looksCut(text)) {
    const cutEnd = cutEndOf(text).end; // the character before it is not a blank, so it starts a character of `n`
    let cutN = 0;
    while (cutN < len && at(cutN) < cutEnd) cutN++;
    for (const f of forms) {
      const q = cutPrefix(n, cutN, f, tableOf(f));
      if (q >= 4) spans.push([at(cutN - q), cutEnd]);
    }
    for (const f of held.exact) {
      const q = cutPrefix(text, cutEnd, f, tableOf(f));
      if (q >= 4) spans.push([cutEnd - q, cutEnd]);
    }
  }
  if (!spans.length) return text;
  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let out = '';
  let pos = 0;
  let [from, to] = spans[0];
  for (const [a, b] of spans.slice(1).concat([[text.length + 1, text.length + 1]])) {
    if (a <= to) { to = Math.max(to, b); continue; }
    out += text.slice(pos, from) + HELD_MARK;
    pos = to;
    [from, to] = [a, b];
  }
  return out + text.slice(pos);
}

/** What a start sends (`opts.mcpServers`), by the rule of the typed lists. Throws when it is too long to read for parts (the start's error then gives its fixed sentence). */
export function heldOfServers(servers: Readonly<Record<string, Pick<McpServerSpec, 'env' | 'headers'>>> | undefined): string[] {
  if (tooMuchText(Object.values(servers ?? {}))) throw new Error('too much text to check');
  return mcpSecretValues(servers);
}

/** Every held value of every session, set once by main; used by `failText` for any caught error's text. */
let source: (() => readonly string[]) | undefined;
export function setHeldSource(fn: (() => readonly string[]) | undefined): void { source = fn; }
/** Throws when the source cannot be read (callers fail closed). */
export function heldNow(): readonly string[] { return source ? source() : []; }

/**
 * The window's copy of a `status` event (`intent`) or a failed `subagent` (`error`) with the session's held values hidden; fail closed:
 * values that cannot be read replace the text with `HELD_UNCHECKED_NEUTRAL`. Other events are returned as they are. `hideText`: how an app's text is hidden; main gives
 * `hideHeldText` (`mcpshown.ts`, which this file cannot import), so a split value hides it whole (issue #2443). The activity line keeps the plain hide: there a value in
 * pieces is shown with marks (slices 1 and 2).
 */
export function hideHeldInEvent<E extends { type: string; sessionId: string }>(e: E, valuesFor: (sessionId: string) => readonly string[], errorValuesFor = valuesFor, hideText: (t: string, values: readonly string[]) => string = hideHeld): E {
  const x = e as unknown as { type: string; status?: unknown; intent?: unknown; error?: unknown; reason?: unknown; sandbox?: { reason?: unknown } | null; notice?: { text?: unknown } };
  const activity = x.type === 'status' && x.status !== 'error';
  const values = activity ? valuesFor : errorValuesFor; // an error's text can quote a server; the activity line cannot close with it
  const hide = (t: string): string => {
    try { return (activity ? hideHeld : hideText)(t, values(e.sessionId)); } catch { return HELD_UNCHECKED_NEUTRAL; }
  };
  if (x.type === 'sandbox') { // Copilot's sandbox state and notice carry the runtime's own warning text (the same reason in `sandbox.reason` and `notice.text`)
    let out: Record<string, unknown> = e as unknown as Record<string, unknown>;
    if (x.sandbox && typeof x.sandbox.reason === 'string') out = { ...out, sandbox: { ...x.sandbox, reason: hide(x.sandbox.reason) } };
    if (x.notice && typeof x.notice.text === 'string') out = { ...out, notice: { ...x.notice, text: hide(x.notice.text) } };
    return out as unknown as E;
  }
  const field = x.type === 'status' ? 'intent' : x.type === 'subagent' ? 'error' : x.type === 'remote' ? 'reason' : undefined;
  if (!field || typeof x[field] !== 'string') return e;
  const t = hide(x[field] as string);
  return t === x[field] ? e : ({ ...e, [field]: t } as E);
}

/** What `createHeldReader` needs from main (all lazy: nothing is read until a hide path asks). */
export interface HeldReaderDeps {
  agentIds(): Iterable<string>;
  /** The agent's folder key, or undefined for an unknown agent. */
  folderKeyOf(id: string): string | undefined;
  /** `McpStore.knownSecretValues`: never decrypts. */
  knownSecretValues(folderKey: string): readonly string[];
  /** `!McpStore.noPrompt()` is "locked": then no value is read from the vault and nothing unlocks it (spec 083 FR-005). */
  noPrompt(): boolean;
  /** Can unlock the vault: asked only when `noPrompt()`. */
  secretValuesFor(id: string): readonly string[];
  /** Review round 2: every value that never needs the vault (what the starts of this run sent, and the lists the agent app reads itself; `mcpipc` keeps them for the run). A part of `secretValuesFor`, so asked only while locked. */
  appValuesFor?(id: string): readonly string[];
  /** Review round 1: `McpStore.revision`: an entry of the cache is only served for the same revision. */
  revision?(): number;
  /** Review round 1: a start counter per agent (a restart reads the agent app's lists again): an entry is only served for the same epoch. */
  epochOf?(id: string): number;
  /** An extra this agent's start would pass still has a value locked in the vault: `ofMcp` throws. `strict` (`ofHistory`): any enabled, trusted extra of the folder. Asked after the values (it uses the names of that read). */
  lockedFor?(id: string, strict?: boolean): boolean;
  /** Review of PR 2424, round 5: a resumed chat whose app may bring back a server with a value nobody could read: `ofError` throws. */
  restorable?(id: string): boolean;
  now?(): number;
}

/**
 * Spec 120 FR-449: the held values the hide paths use. A hide path never unlocks the vault (no keychain prompt): while it is locked only the values main already holds count
 * (the folder's `knownSecretValues` and `appValuesFor`). A value that is still locked CAN be in a text (a resumed run, a start of an earlier process echoing it), so `ofMcp`, which
 * the live MCP texts and edits use, throws while an extra this chat's start would pass is locked (`lockedFor`), and `ofHistory` while any extra of the folder is: they then show the
 * neutral sentence. `of` is kept 2 s per agent (reading the Copilot CLI file is synchronous; there is no change signal to hook), but never for an agent that is not known yet
 * (a resume before `agents.set`) and only for the same folder, lock state, store revision and start epoch; a throw is not cached. `all` is never cached (a start must see the current values).
 */
export function createHeldReader(d: HeldReaderDeps): { of(id: string): string[]; ofMcp(id: string): string[]; ofHistory(id: string): string[]; ofError(id: string): string[]; all(): string[] } {
  const cache = new Map<string, { at: number; stamp: string; v: string[]; locked: boolean }>();
  const read = (id: string): string[] => {
    const key = d.folderKeyOf(id);
    return [...cleanValues(d.noPrompt() ? d.secretValuesFor(id) : d.appValuesFor?.(id) ?? []), ...(key ? d.knownSecretValues(key) : [])];
  };
  const lockedNow = (id: string, strict?: boolean): boolean => { try { return d.lockedFor?.(id, strict) === true; } catch { return true; } }; // unknown: fail closed
  const entry = (id: string): { v: string[]; locked: boolean } => {
    const key = d.folderKeyOf(id);
    if (key === undefined) return { v: read(id), locked: true }; // an agent that is not known (an event before `agents.set`): never cached, and the MCP texts fail closed
    const stamp = `${key}\u0000${d.noPrompt()}\u0000${d.revision?.() ?? ''}\u0000${d.epochOf?.(id) ?? ''}`;
    const t = (d.now ?? Date.now)();
    const hit = cache.get(id);
    if (hit && hit.stamp === stamp && t - hit.at < 2000) return hit;
    const made = { at: t, stamp, v: read(id), locked: lockedNow(id) };
    cache.set(id, made);
    if (cache.size > 200) cache.delete(cache.keys().next().value as string);
    return made;
  };
  const of = (id: string): string[] => entry(id).v;
  const open = (v: string[], locked: boolean): string[] => {
    if (locked) throw new Error('a value of this folder is still locked in the vault');
    return v;
  };
  const ofMcp = (id: string): string[] => { const e = entry(id); return open(e.v, e.locked); };
  const ofHistory = (id: string): string[] => open(of(id), d.folderKeyOf(id) === undefined || lockedNow(id, true));
  const ofError = (id: string): string[] => {
    // an unknown agent (an event before `agents.set`): a first start passes servers too, so an error's text of it fails closed (spec 019 T726)
    if (d.folderKeyOf(id) === undefined || d.restorable?.(id) === true) throw new Error('a value of this chat could be one nobody can read');
    return of(id);
  };
  return { of, ofMcp, ofHistory, ofError, all: () => [...d.agentIds()].flatMap(read) };
}

/** One call for a text that goes to the window from a handler that has no session at hand: every session's held values, or the neutral sentence when they cannot be read. `hideText` as in `hideHeldInEvent`. */
export function hideHeldNow(text: string, hideText: (t: string, values: readonly string[]) => string = hideHeld): string {
  try { return hideText(text, heldNow()); } catch { return HELD_UNCHECKED_NEUTRAL; }
}

/** The joiners `markHidden` marks or keeps by their neighbours (U+200C, U+200D, U+FE0F), at the start or end of a value. */
const EDGE_JOINERS = /^[\u200c\u200d\ufe0f]+|[\u200c\u200d\ufe0f]+$/g;

/**
 * Spec 120 T560 slice 2: the forms the LAST hide of a text looks for (the order of slice 1): each value as sent, as it is shown (`shown`: marked, made one line, whatever
 * the text went through) and, when it starts or ends with a joiner (marked or kept by the neighbours, not the value's), the shown form of the value without them (4+ characters).
 */
export function shownForms(values: readonly string[], shown: (t: string) => string): string[] {
  const core = (v: string): string[] => { const c = v.replace(EDGE_JOINERS, ''); return c !== v && c.length >= 4 ? [shown(c)] : []; };
  return values.flatMap((v) => (typeof v === 'string' ? [v, shown(v), ...core(v)] : []));
}

/** The MCP secret values (4 characters or more, longest first, as `mcpSecretValues` keeps them). */
export function cleanValues(values: readonly unknown[] | undefined): string[] {
  const out = new Set<string>();
  for (const v of values ?? []) if (typeof v === 'string' && v.length >= 4) out.add(v);
  return [...out].sort((a, b) => b.length - a.length);
}

/** Where the MCP secret values come from (main: the folder store and the MCP manager). */
export interface McpValueSources {
  /** The folder's known values; never decrypts, so never prompts the keychain. */
  knownSecretValues(folderKey: string): readonly string[];
  /** True when the vault can be read without a prompt. */
  noPrompt(): boolean;
  /** An open agent's session values; can unlock the vault, so it is called only when `noPrompt()`. */
  secretValuesFor(agentId: string): readonly string[];
  /** Spec 069 FR-070: a Copilot agent's Copilot CLI list values only; never reads the vault, so it is used while `noPrompt()` is false. */
  copilotValuesFor?(agentId: string): readonly string[];
}

/**
 * Spec 069 FR-070 (second review of #1650): an open agent's session values for notes and search: all of them (`secretValuesFor`) when the
 * vault needs no prompt, otherwise only the Copilot CLI list's (`copilotValuesFor`), which never need the vault. Throws when a source throws.
 */
export function sessionMaskValues(src: Pick<McpValueSources, 'noPrompt' | 'secretValuesFor' | 'copilotValuesFor'>, agentId: string): string[] {
  return cleanValues(src.noPrompt() ? [...(src.secretValuesFor(agentId) ?? [])] : [...(src.copilotValuesFor?.(agentId) ?? [])]);
}

/**
 * FR-030: the values one session is searched with, taken without any keychain prompt (as spec 083 Notes does): the folder's known values,
 * plus the open agent's session values only when `noPrompt()` (otherwise its Copilot CLI list values, spec 069 FR-070). An earlier session gets its folder's values only. Fails closed: a throwing
 * source throws (the caller then searches nothing of that session).
 */
export function scanSecretValues(src: McpValueSources, s: { folderKey: string; agentId?: string; open: boolean }): string[] {
  const out = [...(src.knownSecretValues(s.folderKey) ?? [])];
  if (s.open && s.agentId) out.push(...sessionMaskValues(src, s.agentId)); // FR-070: the Copilot-list values also while the vault would prompt
  return cleanValues(out);
}

/**
 * The secret values a session was given (env and header values of its servers: folder extras, Claude Code's user list, and since spec 069
 * FR-070 a Copilot agent's Copilot CLI list, after `plainSettingValue`), longest first; under 4 characters are skipped since they would
 * mangle every string.
 */
export function mcpSecretValues(...lists: (Readonly<Record<string, McpServerSpec | Pick<McpServerSpec, 'env' | 'headers'>>> | undefined)[]): string[] {
  const out = new Set<string>();
  const servers = lists.flatMap((l) => Object.values(l ?? {}));
  const parts = !tooMuchText(servers);
  for (const s of servers) {
    for (const [k, v, header] of namedValues(s)) {
      if (v.length < 4 || (header && schemeOnly(v))) continue;
      out.add(v);
      const c = credentialPart(v); // under any name: `AUTH_HEADER=Bearer <token>` holds the token too
      if (c) out.add(c);
      if (parts) for (const h of [...textParts(v), ...(out.has(v) && ordinary(v) ? [] : heldAs(k, v))]) out.add(h); // the written form of a value held whole adds nothing
    }
    if (parts) for (const v of [...placedValues(s), ...referencedValues(s)]) out.add(v);
  }
  return [...out].sort((a, b) => b.length - a.length);
}

/** `${NAME}`, `${env:NAME}`, `${NAME:-default}` and `$NAME`: the variable a server's text names (the name only; a body is read to 200 characters, a value to 8,192). */
const ENV_REF = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]{0,63})(?::-[^}]{0,2000})?\}|\$([A-Za-z_][A-Za-z0-9_]{0,63})/g;
/** The last word of a name that says what or where a thing is, not the secret: `TOKEN_URL`, `AWS_ACCESS_KEY_ID`, `SSH_AUTH_SOCK`, `XDG_SESSION_TYPE`. */
const PUBLIC_END = /^(?:ur[li]s?|endpoints?|address(?:es)?|dir(?:s|ectory|ectories)?|folders?|files?|filenames?|paths?|roots?|home|socks?|sockets?|ids?|names?|domains?|hosts?|hostnames?|ports?|users?|usernames?|accounts?|e?mails?|regions?|types?|class|desktop|manager|modes?|methods?|providers?|issuers?|audiences?|scopes?|realms?|algorithms?|alg|ttl|expiry|expires|timeouts?|enabled|disabled|required|count|limit|size|length|version|format|prefix)$/;
const wordsOf = (name: string): string[] => name.slice(0, 256).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** How a strong name ends (also glued: `apitoken`); `pass`, `pw` and `pin` only as a word of their own (`compass`, `spin`). */
const STRONG_END = /(?:password|passwd|passphrase|pwd|secret|token|apikey|accesskey|secretkey|privatekey|credentials?|authorization)$/;
const STRONG_WORD = /^(?:pass|pw|pin)$/;
/** The desktop's own `PWD`, `OLDPWD` and `DESKTOP_SESSION`, and a public key: no credential, whatever the words. */
const NOT_SECRET = /^(?:(?:OLD)?PWD|DESKTOP_SESSION)$|public[-_. ]?key$/i;
/**
 * Review of PR 2424, round 2: how much a name says about its value. `strong`: it is a credential. `loose`: another word of `secretSettingName` (`session`, `key`, `tokens`), so the value
 * decides. Undefined: an ordinary name, or one that only speaks of a credential (`PUBLIC_END`).
 */
export function nameKind(name: string): 'strong' | 'loose' | undefined {
  if (NOT_SECRET.test(name)) return undefined;
  const words = wordsOf(name);
  const last = words[words.length - 1] ?? '';
  if (STRONG_WORD.test(last) || /^pin code$/.test(words.slice(-2).join(' ')) || STRONG_END.test(words.join(''))) return 'strong';
  return secretSettingName(name) && !PUBLIC_END.test(last) ? 'loose' : undefined;
}
/** A name that ends in session id, also glued (`X-Session-Id`, `sessionid`): its value can be a key or a plain number (`XDG_SESSION_ID=3`). */
const SESSION_ID = /session[-_. ]?id$/i;
/** A word of up to 20 letters of any language, in one case or camel case (`README`, `myAppName`, `OAuth`, `größer`), not letters of both cases at random. */
const LETTERS = /^(?=.{1,20}$)(?:\p{Lu}+|\p{Lu}?\p{Ll}+(?:\p{Lu}\p{Ll}{2,}){0,6}(?:\p{Lu}{0,3}|\p{Lu}\p{Ll})|\p{Lu}{2,4}\p{Ll}{2,}(?:\p{Lu}\p{Ll}{2,}){0,6}|[\p{Lo}\p{Lm}]+)$/u;
/** An accent written as a mark of its own, and an apostrophe inside a word, are part of the word. */
const letterWord = (w: string): boolean => LETTERS.test(/^[A-Za-z]*$/.test(w) ? w : w.normalize('NFC').replace(/\p{M}+|(?<=\p{L})['’](?=\p{L})/gu, ''));
const IDENTIFIER_MAX = 80;
/** Four or more groups of capitals and digits: a license key, though each group alone could be a word. */
const LICENSE_KEY = /^(?=.*\d)[A-Z0-9]{4,6}(?:-[A-Z0-9]{4,6}){3,}$/;
/** Words (also with up to 3 digits: `OAuth2`), numbers and at most one other short part that mixes letters and digits, joined by `-`, `_` or `.` (`cl100k_base`, `X-Api-Key`, `my-gcp-project-123`). */
function identifier(v: string): boolean {
  if (v.length > IDENTIFIER_MAX || LICENSE_KEY.test(v)) return false;
  const mixed = v.split(/[-_.]/).filter((w) => !/^\d{0,8}$/.test(w) && !letterWord(/^\D{3,}\d{1,3}$/.test(w) ? w.replace(/\d+$/, '') : w));
  return mixed.length === 0 || (mixed.length === 1 && /^(?=.*\d)[A-Za-z0-9]{1,8}$/.test(mixed[0]) && !tokenLike(mixed[0]));
}
/** P1: a plain setting, a host name, or identifiers joined as people join them (`acme/auth:1.2`, `jane@example.invalid`, `Ctrl+K`, `[PAD]`): or signs only (`****`): held alone it would hide ordinary text. */
const ordinary = (v: string): boolean => !/[\p{L}\p{N}]/u.test(v) || (!PATH_START.test(v) && plainSettingValue(v)) || plainHost(v) || v.split(/[\/\\:@+=()[\]<>\s]+/).every(identifier);
/** A passphrase: two or more words with blanks between them (one leading scheme word is not one of them). With a slash it is taken for a path or a command. */
const passphrase = (v: string): boolean => !/[\\/]/.test(v) && v.replace(/^\s*(?:Bearer|Basic|Token|Digest|Negotiate|ApiKey)(?:\s*:\s*|\s+)/i, '').split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length >= 2;
/** A made password, though each part of it could be a word: a passphrase, long letters of one case, four groups of four letters, 6 digits, 8 letters and digits that are not letters with digits at the end (`postgres16`), or both cases and digits in one word. */
function madePassword(v: string): boolean {
  if (passphrase(v) || /(?<![A-Za-z])(?:[a-z]{16,}|[A-Z]{16,})(?![A-Za-z])|\d{6}/.test(v) || /^[A-Za-z]{4}(?:[ -][A-Za-z]{4}){3}$/.test(v)) return true;
  const runs = v.split(/[^A-Za-z0-9]+/);
  const groups = v.split('-');
  const even = groups.length > 1 && groups.every((g) => /^[A-Za-z0-9]{3,}$/.test(g) && g.length === groups[0].length); // `k8x2-m9q4`
  return runs.some(tokenLike) || [...runs, ...(even ? [groups.join('')] : [])].some((r) => r.length >= 8 && /\d[A-Za-z]/.test(r));
}
/** What a strong name, a URL's password and a bearer variable take for ordinary. */
const plainPassword = (v: string): boolean => ordinary(v) && !madePassword(v);
/** Looks like a key and like nothing else. */
const keyLike = (v: string): boolean => (tokenLike(v) || (v.length >= 16 && randomLetters(v))) && !ordinary(v) && !/[@\s]|:\/\//.test(v) && !pathLike(v) && !/^(?:[A-Za-z0-9-]+\.)+[A-Za-z]{2,24}(?::\d{1,5})?$/.test(v);
/** The one rule for a value under a name: not ordinary under a strong or a loose name; a key under a name that only speaks of a credential (`DEPLOY_TOKEN_USER`, a session id), where a path (`SSH_AUTH_SOCK`) is one. */
export function credentialHolds(name: string, v: string): boolean {
  const kind = nameKind(name);
  if (kind) return !(kind === 'strong' ? plainPassword(v) : ordinary(v));
  return !NOT_SECRET.test(name) && (SESSION_ID.test(name) || (secretSettingName(name) && !PATH_START.test(v))) && keyLike(v);
}
const SHAPE_MARK = '[redacted]';
/** The parts of a value with a token shape `redact.ts` knows (a whole key block, or each bare token in it). */
function shapeValues(v: string): string[] {
  if (v.includes(SHAPE_MARK)) return v.split(SHAPE_MARK).flatMap(shapeValues);
  if (maskTokenShapes(v, SHAPE_MARK) === SHAPE_MARK) return [v];
  const parts = maskBareTokenShapes(v, SHAPE_MARK).split(SHAPE_MARK);
  const out: string[] = [];
  let at = parts[0].length;
  for (const [i, p] of parts.slice(1).entries()) {
    const next = p === '' && i === parts.length - 2 ? v.length : v.indexOf(p, at);
    if (next < at) return [v]; // the parts are not found again: hold it all
    out.push(v.slice(at, next));
    at = next + p.length;
  }
  return out;
}
const decoded = (x: string): string[] => { try { const d = decodeURIComponent(x); return d === x ? [x] : [x, d]; } catch { return [x]; } };
const URL_PARTS = /^[a-z][a-z0-9+.-]{0,30}:\/\/([^/?#\s]*)([^?#\s]*)(?:\?([^#\s]*))?(?:#(\S*))?/i;
/** A password in a URL: alone (as written and decoded), or, an ordinary one, only as it stands there (`:postgres@`). */
const passwordForms = (p: string): string[] => (p === '' ? [] : plainPassword(p) ? [`:${p}@`] : decoded(p));
/** The credentials in a URL: the password, a user name that looks like a key (or stands before an empty password and is no plain word), the values of credential-like parameters. */
function urlCredentials(v: string): { values: string[]; keyPath: boolean } | undefined {
  const m = URL_PARTS.exec(v);
  if (!m) return undefined;
  const info = m[1].slice(0, Math.max(0, m[1].lastIndexOf('@')));
  const colon = info.indexOf(':');
  const user = colon < 0 ? info : info.slice(0, colon);
  const pass = colon < 0 ? '' : info.slice(colon + 1);
  const params = `${m[3] ?? ''}&${m[4] ?? ''}`.split('&').flatMap((q) => { const i = q.indexOf('='); if (i <= 0) return [];
    const [name, raw] = [decoded(q.slice(0, i)).pop() as string, q.slice(i + 1)];
    const spaced = raw.includes('+') ? decoded(raw.replace(/\+/g, ' ')).pop() as string : ''; // a form writes a blank as `+`
    return [...decoded(raw).flatMap((x) => heldAs(name, x)), ...(spaced && nameKind(name) === 'strong' && passphrase(spaced) ? [raw, spaced] : [])];
  });
  return { values: [...passwordForms(pass), ...(keyLike(user) || (colon >= 0 && !pass && !plainPassword(user)) ? decoded(user) : []), ...params], keyPath: m[2].split('/').some((s) => tokenLike(s) && !ordinary(s)) };
}
const PATH_START = /^(?:\.{0,2}[\\/]|~[\\/]|[A-Za-z]:[\\/])/;
/** A word of letters of both cases that is no camel-case word, in a text of words. */
const randomLetters = (s: string): boolean => s.split(/[-_. ]+/).some((w) => w.length >= 4 && /^[A-Za-z]+$/.test(w) && !letterWord(w));
/** A segment no person wrote: a key, base64 characters, or random letters. */
const randomSegment = (s: string): boolean => (tokenLike(s) && !ordinary(s)) || /[+=]/.test(s) || randomLetters(s);
/** A file or folder path (or a list of them), from any system, with no random segment (R4: a base64 key can start with `/`). */
const pathLike = (v: string): boolean => PATH_START.test(v) && !v.split(/[\\/:]+/).some(randomSegment);

const URL_IN_TEXT = /[a-z][a-z0-9+.-]{0,30}:\/\/[^\s"'<>`]+/gi;
/** `name=value` and `Name: value` in a text (not after `/` or `@`: an image name), the value on the line or indented on the next, quoted or up to a blank, `;`, `,` or `&`; a known scheme word goes with it. */
const PAIR = /(?<![\w.\/@-])-{0,2}([A-Za-z_][\w.-]{0,63})["']?[ \t]*[=:][ \t]*(?:\r?\n[ \t]+)?(?!\/\/)("[^"\n]*"|'[^'\n]*'|(?:(?:Bearer|Basic|Token)\s+)?[^\s;,&"'`]+)/gi;
/** The credential after any scheme word of an authorization header in a text. */
const AUTH_LITERAL = /authorization["']?[ \t]*[=:][ \t]*["']?[A-Za-z][\w-]{0,31}[ \t]+([^\s"',;]+)/gi;
const isReference = (v: string): boolean => REFERENCE.test(v.trim()) || onlyReference('', v, {});
/** Each string of a JSON value under its key (an array's under the array's; `{name, value}` under that name). */
function jsonStrings(root: unknown): Array<[string, string, string?]> {
  const out: Array<[string, string, string?]> = [];
  const todo: Array<[string, unknown]> = [['', root]];
  while (todo.length) {
    const [k, x] = todo.pop() as [string, unknown];
    if (typeof x === 'string') out.push([k, x]);
    else if (Array.isArray(x)) { out.push(...flagValues(x)); for (const y of x) todo.push([k, y]); }
    else if (x && typeof x === 'object') { const o = x as Record<string, unknown>; for (const [n, y] of Object.entries(o)) todo.push([n === 'value' && typeof o.name === 'string' ? o.name : n, y]); }
  }
  return out;
}
/** A flag and its next argument: `--token`, `<value>`. */
const flagValues = (args: readonly unknown[]): Array<[string, string, string]> => args.flatMap((a, i): Array<[string, string, string]> => { const n = args[i + 1]; return typeof a === 'string' && typeof n === 'string' && /^--?(?!no-)[A-Za-z][\w-]{0,63}$/i.test(a) ? [[a.replace(/^-+/, ''), n, a]] : []; });
/** The parts of texts read before, by the text: every source is read again every 2 seconds, and its texts seldom change. Main memory only. */
const partsOf = new Map<string, string[]>();
let partsChars = 0;
const PARTS_KEEP = 1_000_000;
/** Test only: the characters read for parts. */
export const partsWork = { read: 0 };
/** R1: what is held inside any text, whatever its name: token shapes, URL credentials, and what stands under a credential's name in it (JSON, `name=value`, `Name: value`). */
function textParts(v: string, depth = 0): string[] {
  const known = depth === 0 ? partsOf.get(v) : undefined;
  if (known) return known;
  partsWork.read += v.length;
  const named = ([k, x, flag]: [string, string, string?]): string[] => (x.length < 4 || NEVER_SECRET.test(x) || isReference(x) ? [] : [...textParts(x, depth + 1), ...heldAs(k, x, flag)]);
  const alone = (c: string | undefined): void => { if (c && !plainPassword(c)) out.push(c); };
  const out = [...shapeValues(v), ...[...v.matchAll(URL_IN_TEXT)].flatMap((m) => urlCredentials(m[0])?.values ?? [])];
  let json: unknown;
  if (depth < 4 && /^\s*[[{]/.test(v)) try { json = JSON.parse(v); } catch { /* not JSON: read as text */ }
  if (json !== undefined) for (const [k, x, flag] of jsonStrings(json)) { out.push(...named([k, x, flag])); alone(credentialPart(x)); }
  else if (depth < 4) {
    const pairs = new RegExp(PAIR);
    for (let m = pairs.exec(v); m; m = pairs.exec(v)) { // its shapes and URLs are read above; `env=API_KEY=<value>`: up to three names
      if (m[2].endsWith(':') && m[2].length <= 65) { pairs.lastIndex = m.index + m[0].length - m[2].length; continue; } // `header: X-Api-Key: <value>`: the value is the next name
      let pair: [string, string] | undefined = [m[1], m[2].replace(/^(["'])([\s\S]*)\1$/, '$2')];
      for (let i = 0; pair && i < 3; i++) {
        const [k, x]: [string, string] = pair;
        const flag = i === 0 && m[0].startsWith('-') && m[0][m[0].indexOf(k) + k.length] === '=' ? m[0].slice(0, m[0].indexOf(k)) + k : undefined; // `--name=value`
        if (x.length >= 4 && !NEVER_SECRET.test(x) && !isReference(x)) out.push(...heldAs(k, x, flag));
        const next: RegExpExecArray | null = /^-{0,2}([A-Za-z_][\w.-]{0,63})[=:](?!\/\/)/.exec(x);
        pair = next ? [next[1], x.slice(next[0].length)] : undefined;
      }
    }
    for (const m of v.matchAll(AUTH_LITERAL)) alone(credentialPart(`Token ${m[1]}`));
  }
  const held = [...new Set(out)].filter((x) => x.length >= 4 && !NEVER_SECRET.test(x));
  if (depth) return held;
  if (partsChars > PARTS_KEEP) { partsOf.clear(); partsChars = 0; }
  partsOf.set(v, held);
  partsChars += v.length;
  return held;
}
/** A name that ends in a word for a password: one segment after a slash is no path under it. */
const PASS_END = /(?:pass(?:word|wd|phrase)?|pwd|pw|pin)$/i;
/** An ordinary value as it is written under its name: `name=value`, and after a flag also `--name value` and `--name=value` (not when the next argument is a flag itself). */
const writtenForms = (name: string, v: string, flag?: string): string[] => [`${name}=${v}`, ...(flag && !/^--?[A-Za-z]/.test(v) ? [`${flag} ${v}`, `${flag}=${v}`] : [])];
/** What a value under a name (`flag`: the name with its dashes, when it was written as a flag) adds to its parts (`textParts`): nothing for a path or an address (but one with a key in its path); an ordinary value in its written forms (P1), under a strong name; a key alone. */
function heldAs(name: string, v: string, flag?: string): string[] {
  const kind = nameKind(flag ?? name); // with its dashes `--pwd` is not the variable `PWD`
  if (pathLike(v) && !(PASS_END.test(name) && /^[\\/][^\\/]+$/.test(v))) return [];
  const url = /\s/.test(v) ? undefined : urlCredentials(v);
  if (url && !url.keyPath) return [];
  if (plainPassword(v) && !(kind === 'strong' && KNOWN_SCHEME.test(v))) return kind === 'strong' ? writtenForms(name, v, flag) : []; // `Bearer <word>` is a written form itself
  return kind === 'strong' || credentialHolds(flag ?? name, v) ? wholeParts(v) : [];
}
/** A value held alone: all of it, the credential after its scheme word, and each `=value` in it that looks like a key (a cookie). */
function wholeParts(v: string): string[] {
  const c = credentialPart(v) ?? schemePart(v);
  return [v, ...(c && !plainPassword(c) ? [c] : []), ...[...v.matchAll(/=([^\s;,&"'=]{8,512})/g)].map((m) => m[1]).filter(keyLike)];
}
type Server = Pick<McpServerSpec, 'env' | 'headers'> & Partial<Pick<McpServerSpec, 'url' | 'command' | 'args'>>;
/** A server's env and header values with their names; the third says a header. */
const namedValues = (s: Server): Array<[string, string, boolean]> => [...Object.entries(s?.env ?? {}).map(([k, v]): [string, unknown, boolean] => [k, v, false]), ...Object.entries(s?.headers ?? {}).map(([k, v]): [string, unknown, boolean] => [k, v, true])].filter((x): x is [string, string, boolean] => typeof x[1] === 'string');
const argsOf = (s: Server): string[] => (Array.isArray(s?.args) ? s.args.filter((a) => typeof a === 'string') : []);
/** A whole argument `--name=<rest>` or `NAME=<rest>`. */
const JOINED_ARG = /^(-{0,2})([A-Za-z_][\w.-]{0,63})=([\s\S]*)$/;
/** All of `<rest>` is the value, blanks included (a pair in a text stops at the first one). */
function joinedValue(arg: string): string[] {
  const m = JOINED_ARG.exec(arg);
  const v = m?.[3].replace(/^(["'])([\s\S]*)\1$/, '$2') ?? '';
  return !m || v.length < 4 || NEVER_SECRET.test(v) || isReference(v) ? [] : [...textParts(v), ...heldAs(m[2], v, m[1] ? m[1] + m[2] : undefined)];
}
/** What is held of a server's literal `url`, `command` and `args`: their parts, a joined argument's value, and a credential flag's next argument. */
function placedValues(s: Server): string[] {
  const args = argsOf(s);
  return [
    ...[s?.url, s?.command, ...args].flatMap((t) => (typeof t === 'string' ? textParts(t) : [])),
    ...args.flatMap(joinedValue),
    ...flagValues(args).flatMap(([k, v, flag]) => (v.length < 4 || NEVER_SECRET.test(v) || isReference(v) ? [] : [...textParts(v), ...heldAs(k, v, flag)])),
  ];
}
/** The most text of one list (its values, addresses, arguments and the variables it names) that is read for parts; more fails closed (`tooMuchText`). */
export const PARTS_READ_MAX = 65_536;
export function tooMuchText(servers: readonly Server[], env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  let left = PARTS_READ_MAX;
  const names = new Set<string>();
  for (const s of servers) for (const t of [...namedValues(s).map((x) => x[1]), s?.url, s?.command, ...argsOf(s)]) {
    if (typeof t !== 'string') continue;
    if ((left -= t.length) < 0) return true;
    for (const m of t.matchAll(ENV_REF)) names.add(m[1] ?? m[2]);
  }
  for (const n of names) if ((left -= (envValue(env, n) ?? '').length) < 0) return true;
  return false;
}
/** A variable's value from Durbar's own environment (an own property only), if it is a string of 4+ characters that is not a never-secret word. */
const envValue = (env: Readonly<Record<string, string | undefined>>, name: string): string | undefined => {
  const v = Object.prototype.hasOwnProperty.call(env, name) ? env[name] : undefined;
  return typeof v === 'string' && v.length >= 4 && !NEVER_SECRET.test(v) ? v : undefined;
};
const SCHEME_END = '(?:(?:Bearer|Basic|Token)(?:\\s*:\\s*|\\s+))?';
/** One scheme word, known or not (RFC 7235 style), and what separates it from the credential. */
const ANY_SCHEME = '[A-Za-z][\\w-]{0,31}(?:\\s*:\\s*|\\s+)';
/** The reference is all of an env or header value, or all that follows one scheme word. */
const WHOLE_BEFORE = new RegExp(`^\\s*(?:${ANY_SCHEME})?$`);
/** `Authorization: ApiKey `, `"proxy-authorization": "Digest `: any scheme word, only after an authorization header with its colon or `=`. */
const AUTH_BEFORE = new RegExp(`(?:^|[\\s"'\`;,{(])[\\w-]*authorization["']?\\s*[=:]\\s*["']?${ANY_SCHEME}["']?$`, 'i');
/** `--token `, `--api-key=`, `API_KEY=`, `Authorization: Bearer `, `"apiKey": "`: the name right before a reference. */
const NAMED_BEFORE = new RegExp(`(?:^|[\\s"'\`;,{(])(-{0,2}(?:\\$env:)?[A-Za-z_][\\w.-]*)["']?(\\s*[=:]\\s*|\\s+)["']?${SCHEME_END}["']?$`, 'i');
const REF_END = /^(?:$|[\s"'`;,)}\]&|])/;
/** Where a reference stands in a server's text (`before` and `after` it): the value of a flag, setting, header or query parameter (`name`), or in a URL's user-info. */
function placeOf(before: string, after: string): { name?: string; flag?: string; url?: 'password' | 'user' | 'token' } | undefined {
  const n = REF_END.test(after) ? NAMED_BEFORE.exec(before) : null;
  if (REF_END.test(after) && AUTH_BEFORE.test(before)) return { name: 'authorization' };
  if (n && (n[1].startsWith('-') ? !/^--?no-/i.test(n[1]) : /[=:]/.test(n[2]))) { const name = n[1].replace(/^-+/, '').replace(/^\$env:/i, ''); if (nameKind(n[1].startsWith('-') ? n[1] : name) || SESSION_ID.test(name)) return { name, flag: n[1].startsWith('-') ? n[1] : undefined }; }
  const url = before.lastIndexOf('://');
  if (url < 0) return undefined;
  const rest = before.slice(url + 3);
  if (/^[^\s/?#@]*$/.test(rest) && /^[^\s/?#@]*@/.test(after)) return { url: rest.includes(':') ? 'password' : after.startsWith(':@') ? 'token' : 'user' };
  const q = /[?&]([^=&#\s"']{1,64})=[^&#\s"']*$/.exec(rest);
  return q ? { name: decoded(q[1]).pop() as string } : undefined;
}
/**
 * Spec 120 T560 slice 5 (*Changes* 2026-12-25, "Review of PR 2424, round 1"; `redact()` used to hide the values of Durbar's own environment in MCP text): what the `${NAME}`,
 * `${env:NAME}`, `${NAME:-default}` and `$NAME` references in a server's env and header values, `url`, `command` and `args` resolve to in Durbar's own environment (`env`) is held
 * where its place or the variable's name makes it a credential (`credentialHolds`): the whole value (or all after one scheme word) of an env or header, a place in any text
 * (`placeOf`); a part of a value with a credential-like name when it looks like a key; its own parts anywhere. Never a path or an address (`heldAs`), so `GOOGLE_APPLICATION_CREDENTIALS=${HOME}/x`
 * hides no home path. Under 4 characters, a never-secret word and a missing variable hold nothing.
 */
export function referencedValues(s: Pick<McpServerSpec, 'env' | 'headers'> & Partial<Pick<McpServerSpec, 'url' | 'command' | 'args'>>, env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  const out = new Set<string>();
  const seen = new Set<string>(); // a variable named again in the same kind of place adds nothing
  const args = argsOf(s).join(' '); // one text: a flag and its value are two of them
  const texts: Array<[string, unknown]> = [...Object.entries(s?.env ?? {}), ...Object.entries(s?.headers ?? {}), ['', s?.url], ['', s?.command], ['', args]];
  for (const [k, text] of texts) {
    if (typeof text !== 'string') continue;
    for (const m of text.slice(0, 32768).matchAll(ENV_REF)) {
      const name = m[1] ?? m[2];
      const v = envValue(env, name);
      if (!v) continue;
      const before = text.slice(Math.max(0, m.index - 256), m.index);
      const after = text.slice(m.index + m[0].length, m.index + m[0].length + 256);
      const whole = m.index <= 256 && WHOLE_BEFORE.test(before) && after.trim() === '';
      const place = placeOf(before, after);
      const part = nameKind(k) !== undefined && keyLike(v); // `API_KEY=pre-${PART}`
      const alone = part || (place?.url === 'user' && keyLike(v)) || (place?.url === 'token' && !plainPassword(v));
      const kind = [whole ? k : '', alone, place?.name, place?.flag, place?.url, name].join(' ');
      if (seen.has(kind)) continue;
      seen.add(kind);
      for (const n of [name, ...(whole ? [k] : [])]) for (const h of heldAs(n, v)) out.add(h);
      if (place?.name !== undefined) for (const h of heldAs(place.name, v, place.flag)) out.add(h);
      for (const h of [...textParts(v), ...(alone ? wholeParts(v) : [])]) out.add(h);
      if (place?.url === 'password') for (const h of passwordForms(v)) out.add(h);
    }
  }
  return [...out];
}

/**
 * Review round 1: the values of the variables Codex's own entry names (`bearer_token_env_var`, `env_http_headers` values, `env_vars`: Codex reads them from the environment it was
 * started with), and the literal `http_headers` and `env` of the entry (`tokenEntryOfCodex` reads the same fields). A bearer variable is a credential and always held.
 */
export function codexReferencedValues(raw: Record<string, unknown> | undefined, env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const out = new Set<string>();
  const strs = (v: unknown): Array<[string, string]> => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string') : []);
  const named = (key: string, name: unknown): void => {
    const v = typeof name === 'string' ? envValue(env, name) : undefined;
    if (v) for (const h of [...textParts(v), ...heldAs(key, v), ...heldAs(name as string, v)]) out.add(h);
  };
  const bearer = typeof raw.bearer_token_env_var === 'string' ? envValue(env, raw.bearer_token_env_var) : undefined;
  if (bearer) for (const v of plainPassword(bearer) ? [`Bearer ${bearer}`] : [bearer, credentialPart(bearer)]) if (v) out.add(v);
  for (const [header, name] of strs(raw.env_http_headers)) named(header, name);
  if (Array.isArray(raw.env_vars)) for (const n of raw.env_vars) named('', n);
  for (const v of listedValues([codexServer(raw)], env)) out.add(v);
  return [...out];
}

const textMap = (v: unknown): Record<string, string> => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === 'string')) : {});
/** A Codex entry's own literals, in the form of the other lists. */
export const codexServer = (raw: Record<string, unknown>): Server => ({ env: textMap(raw?.env), headers: textMap(raw?.http_headers), url: typeof raw?.url === 'string' ? raw.url : undefined, command: typeof raw?.command === 'string' ? raw.command : undefined, args: Array.isArray(raw?.args) ? raw.args.filter((a): a is string => typeof a === 'string') : [] });

/**
 * Review of PR 2424: what is held of servers written in a file Durbar only reads (the folder's `.mcp.json`, Codex's entries): an env or header value by its name
 * (`credentialHolds`), the parts of any (`textParts`), its literal `url`, `command` and `args` (`placedValues`), and the references (`referencedValues`). `main` held none of these.
 */
export function listedValues(servers: readonly Server[], env: Readonly<Record<string, string | undefined>> = process.env): string[] {
  const out = new Set<string>();
  if (tooMuchText(servers, env)) return []; // the caller asks `tooMuchText` and fails closed
  for (const s of servers) {
    for (const [k, v] of namedValues(s)) {
      if (v.length < 4 || NEVER_SECRET.test(v) || schemeOnly(v) || onlyReference(k, v, env)) continue;
      for (const h of [...textParts(v), ...heldAs(k, v)]) out.add(h);
    }
    for (const v of [...placedValues(s), ...referencedValues(s, env)]) out.add(v);
  }
  return [...out];
}

/**
 * Spec 120 (review of PR 2419, round 2, agreed by Ruben and Paco, FR-030): the credential of a header value that is a known scheme and a credential (`Bearer`, `Basic`,
 * `Token`, any case; then blanks or a colon; then the credential: 8+ characters, not one plain word of letters, not a never-secret word, not a `${NAME}` reference), held next to the whole value: the token is hidden also when
 * echoed alone, glued to the scheme or after a colon, and the scheme word stays readable (it is never held). Undefined for any other value, and for a reference
 * (`Bearer ${GITHUB_TOKEN}`: the name is not a secret).
 */
/** `${NAME}` or `$NAME`: a reference to a value, not a credential (Ruben's review of PR 2419, round 3; `refValue` in `mcpglobal.ts` says the same) */
const REFERENCE = /^\$(?:\{[^}]*\}|[A-Za-z_][A-Za-z0-9_]*)$/;
/** one plain word of letters (`auth`, `Password`, `TEST`): too common to hold alone, it would hide inside other words (Paco's review of PR 2419, round 3) */
const PLAIN_LETTERS = /^(?:[A-Za-z][a-z]*|[A-Z]+)$/;
/** a letters-only credential longer than this is held (Ruben's side, round 4: a real credential can be letters only) */
const PLAIN_LETTERS_MAX = 20;
/** a header value that is only a scheme word, or one with a credential under 4 characters (`Bearer`, `Bearer ` from an empty variable, `Bearer ab`): no credential, never held */
const SCHEME_ONLY = /^(?:Bearer|Basic|Token)(?:(?:\s*:\s*|\s+)\S{0,3})?$/i; // of a trimmed value: a `\s*$` after it read a long run of blanks once per blank
const schemeOnly = (v: string): boolean => SCHEME_ONLY.test(v.trim());
/** Test only (`test:mcp-as-sent` times it on a long run of blanks); exporting `schemeOnly` itself would change its compiled calls, which `test:held-credential` mutates. */
export const schemeOnlyForTest = schemeOnly;
const SCHEME_CREDENTIAL = /^(?:Bearer|Basic|Token)(?:\s*:\s*|\s+)(\S[\s\S]*)$/i;
export function credentialPart(v: string): string | undefined {
  const m = SCHEME_CREDENTIAL.exec(v.trimEnd());
  const c = m?.[1];
  return c && c.length >= 8 && !(PLAIN_LETTERS.test(c) && c.length <= PLAIN_LETTERS_MAX) && !NEVER_SECRET.test(c) && !REFERENCE.test(c) ? c : undefined;
}

/** A scheme `credentialPart` decides about. */
const KNOWN_SCHEME = /^\s*(?:Bearer|Basic|Token)[\s:]/i;
const ANY_SCHEME_CREDENTIAL = new RegExp(`^${ANY_SCHEME}(\\S+)\\s*$`);
/** Review of PR 2424: the same for one scheme word `credentialPart` does not know (`ApiKey <credential>`), only where a value is used whole as a credential; the credential is one word, not a path or an address. */
function schemePart(v: string): string | undefined {
  const c = KNOWN_SCHEME.test(v) || pathLike(v) || URL_PARTS.test(v) ? undefined : ANY_SCHEME_CREDENTIAL.exec(v.trim())?.[1];
  return c && !pathLike(c) && !URL_PARTS.test(c) ? credentialPart(`Token ${c}`) : undefined; // the same limits: 8+ characters, not one plain word, not a reference
}

/** Spec 069 FR-070: words that cannot be a secret, left out under any name (`AUTH_ENABLED: true` stays readable). */
/** FR-070 (second review of #1650): a media type with a registered top-level type only (`admin/s3cr3t-passw0rd` is not one). */
const MEDIA_TYPE = /^(?:application|audio|font|haptics|image|message|model|multipart|text|video)\/[a-z0-9][a-z0-9.+-]{0,60}$/;
/** FR-070 (third review of #1650): a cloud region on its real prefixes and directions (`us-east-1`, `ap-southeast-2`, `us-gov-west-1`), not a passphrase shape. */
const REGION = /^(?:us|eu|ap|sa|ca|me|af|il|mx|cn)(?:-gov|-iso[a-z]?)?-(?:north|south|east|west|central|northeast|northwest|southeast|southwest)-\d{1,2}$/;
/** FR-070 (third review of #1650): a URL path segment or left-most host label that is a plain word: lower-case words, `v3`, up to 6 digits. */
const PLAIN_WORD = /^(?:\.?[a-z]{1,16}(?:[-_.][a-z]{1,16}){0,3}|v\d{1,3}|\d{1,6})$/;
/** FR-070 (fourth review of #1650): `PLAIN_WORD` within the 40-character cap of a segment or label (a long letters-only chain is masked). */
const plainWord = (x: string): boolean => x.length <= 40 && PLAIN_WORD.test(x);
const URL_SEGMENT = /^[A-Za-z0-9._~-]{0,40}$/;
const PATH_SEGMENT = /^[A-Za-z0-9._~ -]{0,40}$/;
/** A host label or path segment that looks like a key: upper case, lower case and digits together, or letters and digits in 16+ characters. */
function tokenLike(seg: string): boolean {
  const digit = /\d/.test(seg);
  return (digit && /[A-Z]/.test(seg) && /[a-z]/.test(seg)) || (digit && seg.length >= 16 && /[A-Za-z]/.test(seg));
}
const plainSegments = (segs: readonly string[], shape: RegExp): boolean => segs.every((x) => shape.test(x) && !tokenLike(x));
/** `localhost`, or a dotted host name or IPv4 address, each label plain. */
const plainHost = (h: string): boolean => (h.toLowerCase() === 'localhost' || /^[A-Za-z0-9-]{1,63}(?:\.[A-Za-z0-9-]{1,63})+$/.test(h)) && plainSegments(h.split('.'), URL_SEGMENT)
  && plainWord(h.split('.')[0]); // the left-most label, where tunnel and function ids sit (`abc123.ngrok.io`)
/** An http(s) URL with no user-info, query or fragment, a plain host (optional port) and every path segment a plain word (or empty). */
function plainUrl(v: string): boolean {
  const m = /^https?:\/\/([^/?#@\s:]+)(?::\d{1,5})?(\/[^?#@\s]*)?$/i.exec(v);
  return !!m && plainHost(m[1]) && (m[2] ?? '').split('/').every((x) => x === '' || plainWord(x));
}
/** `localhost:3000`, `db.internal:5432` (a one-word host like `admin:12345` is not one: it reads as a user and a PIN). */
function plainHostPort(v: string): boolean {
  const m = /^([^:\s]+):\d{1,5}$/.exec(v);
  return !!m && plainHost(m[1]);
}
/** An absolute path (`/usr/local/bin`, `C:\Program Files\nodejs`, `~/bin`) with plain segments. */
function plainPath(v: string): boolean {
  const m = /^(?:\/|~[\\/]|[A-Za-z]:[\\/])(.*)$/.exec(v);
  return !!m && plainSegments(m[1].split(/[\\/]/), PATH_SEGMENT);
}

/**
 * Spec 069 FR-070 (reviews of #1650): a value of the Copilot CLI list that is a plain setting, not a secret, so under a name with no
 * secret word it does not join the mask list (a plain substring replace would turn it into `[redacted]` everywhere): a number or dotted
 * version of up to 15 digits, one word of up to 16 letters in one case (`true`, `info`, `DEBUG`, `Production`), a media type of a
 * registered top-level type (`application/json`), a plain http(s) URL, a `host:port`, an absolute path, a region (`us-east-1`). Value
 * only: `copilotListValues` applies it only when the name is not secret-looking.
 */
export function plainSettingValue(v: string): boolean {
  if (v.length > 256) return false;
  return (/^[+-]?\d+(?:\.\d+)*$/.test(v) && v.replace(/\D/g, '').length <= 15)
    || /^(?:[a-z]{1,16}|[A-Z]{1,16}|[A-Z][a-z]{1,15})$/.test(v)
    || MEDIA_TYPE.test(v)
    || plainUrl(v)
    || plainHostPort(v)
    || plainPath(v)
    || REGION.test(v);
}

/** A value that is only `${NAME}` references, or one scheme word and one: the name is not a secret. `$NAME` is not taken for one (a password can start with `$`), nor, under a credential-like name, a `${name}` that is not set and not shaped like a variable (`${hunter2pass}`). */
const ONE_SCHEME = new RegExp(`^\\s*${ANY_SCHEME}$`);
const BRACED_REF = /\$\{(?:env:)?([A-Za-z_][A-Za-z0-9_]{0,63})\}/g;
function onlyReference(name: string, v: string, env: Readonly<Record<string, string | undefined>>): boolean {
  const rest = v.replace(BRACED_REF, '');
  if (rest === v || !(rest === '' || schemeOnly(rest) || ONE_SCHEME.test(rest))) return false;
  return nameKind(name) === undefined || [...v.matchAll(BRACED_REF)].every((m) => envVarName(m[1]) || Object.prototype.hasOwnProperty.call(env, m[1]));
}

/** FR-070: name words `secretFlag` does not know whose value is a secret (a capability URL is the secret itself); this list only. */
const SETTING_SECRET_WORDS = new Set(['pin', 'otp', 'totp', 'mfa', 'hook', 'webhook', 'dsn', 'seed', 'salt']); // `hooks`: by the ending rule below

/**
 * FR-070: an env or header name whose value is always masked: `secretFlag` (`SMTP_PASSWORD`, `X-Api-Key`, `Authorization`, `Cookie`),
 * or one of `SETTING_SECRET_WORDS` (`PIN_CODE`, `SLACK_WEBHOOK`, `SENTRY_DSN`; `webhook` also inside a word); `secretFlag` is unchanged.
 */
export function secretSettingName(name: string): boolean {
  if (secretFlag(name)) return true;
  const words = String(name ?? '').slice(0, 256).replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[\s\-_.]+/);
  // a word ending in hook, hooks or dsn (`SLACKHOOK`, `SENTRYDSN`; fourth review of #1650), never a word starting so (`HOOKUP`)
  return words.some((w) => SETTING_SECRET_WORDS.has(w) || /(?:hooks?|dsn)$/.test(w)) || words.join('').includes('webhook');
}

/**
 * Spec 069 FR-070: the held values of the Copilot CLI list's env and header maps, longest first: 4+ characters (`mcpSecretValues`' rule), never `true`/`false`/`none`/`null`; under a
 * strong name any value, under an ordinary one a value that is not plain (as on `main`), under another secret-looking one by `credentialHolds` (spec 120, review of PR 2424, round 2);
 * and the parts of any (`textParts`), its literal `url`, `command` and `args`, and the references.
 */
export function copilotListValues(maps: readonly Server[]): string[] {
  const out = new Set<string>();
  const parts = !tooMuchText(maps);
  for (const m of maps) {
    for (const [k, v, header] of namedValues(m)) {
      if (v.length < 4 || NEVER_SECRET.test(v)) continue;
      if (header && schemeOnly(v)) continue; // a scheme word alone holds no credential
      const whole = nameKind(k) === 'strong' || (secretSettingName(k) ? credentialHolds(k, v) || (!NOT_SECRET.test(k) && URL_PARTS.test(v)) : !plainSettingValue(v)); // a whole address (`WEBHOOK_URL`) hides no word
      const c = whole ? credentialPart(v) : undefined; // the credential of a held scheme value (header or env, T560 slice 5)
      if (whole) out.add(v);
      if (c) out.add(c);
      if (parts) for (const h of [...textParts(v), ...(out.has(v) && ordinary(v) ? [] : heldAs(k, v))]) out.add(h); // the written form of a value held whole adds nothing
    }
    if (parts) for (const v of [...placedValues(m), ...referencedValues(m)]) out.add(v);
  }
  return [...out].sort((a, b) => b.length - a.length);
}
