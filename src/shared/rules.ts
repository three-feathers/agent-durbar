/**
 * Spec 114 FR-001..FR-005, FR-006 (T002): the one reader of a floor or general rules text, `checkRulesText`, and the tolerant reader of the
 * store's file, `parseRulesDoc`. Pure: no Electron, no DOM, no fs. The text rules are spec 111's (`instructiontext.ts`, one module, not copied).
 *
 * `level` is `own` (the person typed it) or `imported` (a file, never trusted; smaller limits). EVERY `HIDDEN_CHARS` character is refused at both
 * levels, ZWJ and ZWNJ too (decided 2026-12-01): the preview and the frame are shown with `textContent` and a part that masking would alter is
 * dropped, so a text this module accepts must always give a preview (`checkRulesText` checks that masking its masked text changes nothing).
 * Errors name the field and the line, never the text. Honest limits: `HIDDEN_CHARS` is the engine's property set of the day; the frame guard is a
 * second guard behind the per-part nonce (FR-020). Not run on Windows or macOS (pure code).
 */
import { maskOutgoing } from './redact';
import { hiddenError, frameCheck, frameError, lineCount, tooLong, TEXT_LIMITS } from './instructiontext';
import { isFloorId } from './floors';
import type { Level } from './teamtemplate';

export type RulesLevel = Level;
export type RulesCheck =
  | { ok: true; /** LF only, as written; '' when empty */ text: string; /** what the agent would get */ masked: string; changed: boolean }
  | { ok: false; error: string; line?: number };

const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;
const limitsText = (lim: { chars: number; lines: number }): string => `at most ${lim.chars.toLocaleString('en-US')} characters and ${lim.lines} lines`;

/** the part of the error after "<where>, line N: " is kept apart so a caller can show the line number */
const lineOf = (m: string): number | undefined => { const x = /, line (\d+): /.exec(m); return x ? Number(x[1]) : undefined; };
const fail = (error: string): { ok: false; error: string; line?: number } => { const line = lineOf(error); return line === undefined ? { ok: false, error } : { ok: false, error, line }; };

/**
 * Checks one rules text. `where` names the field in an error ("Rules", "General rules"). A text of white space only is empty ('' means no rules).
 * Order: type, size (before any costly step), lone surrogate, hidden characters, limits, then the frame guard on the text as written and on the
 * masked text, then the preview guarantee. `changed` is true when masking altered the text (the caller holds the save, FR-005).
 */
export function checkRulesText(raw: unknown, level: RulesLevel, where: string = 'Rules'): RulesCheck {
  const lim = level === 'imported' ? TEXT_LIMITS.imported : TEXT_LIMITS.own;
  if (typeof raw !== 'string') return fail(`${where}: use text.`);
  if (raw.length > lim.chars * 2) return fail(`${where}: ${limitsText(lim)}.`);
  const lf = raw.replace(/\r\n?/g, '\n');
  if (lf.trim() === '') return { ok: true, text: '', masked: '', changed: false };
  if (LONE_SURROGATE.test(lf)) return fail(`${where}: not valid text (a lone surrogate). Remove it.`);
  const h = hiddenError(lf, where, false, true); // no ZWJ or ZWNJ exception, at either level
  if (h) return fail(h);
  if (tooLong(lf, lim)) return fail(`${where}: ${limitsText(lim)}.`);
  const masked = maskOutgoing(lf).text;
  const fe = frameError(where, frameCheck(lf)) ?? (masked === lf ? undefined : frameError(where, frameCheck(masked)));
  if (fe) return fail(fe);
  if (tooLong(masked, lim)) return fail(`${where}: ${limitsText(lim)}.`);
  // the preview guarantee: a stored text is the masked one, and masking it again must change nothing (a part that masking alters is dropped)
  if (maskOutgoing(masked).text !== masked) return fail(`${where}: this text cannot be shown safely. Reword it.`);
  return { ok: true, text: lf, masked, changed: masked !== lf };
}

/** The floor name used in a frame (FR-004, FR-020): every hidden character refused, a lone surrogate too. `undefined` when it is fine. Never echoes the name. */
export function floorNameError(name: unknown, where: string = 'Floor name'): string | undefined {
  if (typeof name !== 'string' || name.trim() === '') return `${where}: use text.`;
  if (LONE_SURROGATE.test(name)) return `${where}: not valid text (a lone surrogate). Remove it.`;
  return hiddenError(name, where, false, false);
}

/** `chars` as the person counts them (code points) and `lines` (an empty text has none) */
export const countsOf = (text: string): { chars: number; lines: number } => (text === '' ? { chars: 0, lines: 0 } : { chars: [...text].length, lines: lineCount(text) });

// ---------------------------------------------------------------------------------------------------------------- the store's file

/** An entry as stored (FR-006): `from` and `send` are written only for an imported text. */
export interface RulesEntry { text: string; from?: 'file'; send?: boolean }
export interface RulesDoc { general?: RulesEntry; floors: (RulesEntry & { floor: string })[] }
export type RulesDocResult =
  | { ok: true; doc: RulesDoc; dropped: number }
  /** `newer`: a version this build cannot read; anything else: not a rules file */
  | { ok: false; newer: boolean };

export const RULES_VERSION = 1;
/** the general entry plus `MAX_FLOORS` (40) floors */
export const MAX_RULES_ENTRIES = 41;

const own = (o: object, k: string): unknown => (Object.prototype.hasOwnProperty.call(o, k) ? (o as Record<string, unknown>)[k] : undefined);
const isObj = (v: unknown): v is object => typeof v === 'object' && v !== null && !Array.isArray(v);

/** One entry of a file: known keys only, the text re-checked and re-masked (M2); an entry that fails or that masking changes is `undefined` (dropped, counted by the caller). */
function readEntry(v: unknown): RulesEntry | undefined {
  if (!isObj(v)) return undefined;
  const from = own(v, 'from');
  if (from !== undefined && from !== 'file') return undefined;
  const send = own(v, 'send');
  if (send !== undefined && typeof send !== 'boolean') return undefined;
  const c = checkRulesText(own(v, 'text'), from === 'file' ? 'imported' : 'own');
  if (!c.ok || c.changed) return undefined;
  if (c.text === '') return undefined; // an empty entry means none: nothing is kept
  const e: RulesEntry = { text: c.text };
  if (from === 'file') { e.from = 'file'; e.send = send === true; }
  return e;
}

/** Tolerant reader of `durbar-rules.json` (own keys only: `__proto__` or `constructor` are plain unknown keys). Never throws. */
export function parseRulesDoc(json: unknown): RulesDocResult {
  if (!isObj(json)) return { ok: false, newer: false };
  const v = own(json, 'version');
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 1) return { ok: false, newer: false };
  if (v > RULES_VERSION) return { ok: false, newer: true };
  const doc: RulesDoc = { floors: [] };
  let dropped = 0;
  const g = own(json, 'general');
  if (g !== undefined) { const e = readEntry(g); if (e) doc.general = e; else dropped++; }
  const list = own(json, 'floors');
  if (list !== undefined && !Array.isArray(list)) dropped++;
  else if (Array.isArray(list)) {
    const seen = new Set<string>();
    for (const raw of list) {
      const id = isObj(raw) ? own(raw, 'floor') : undefined;
      const e = isFloorId(id) && !seen.has(id) && doc.floors.length + 1 < MAX_RULES_ENTRIES ? readEntry(raw) : undefined;
      if (!e || !isFloorId(id)) { dropped++; continue; }
      seen.add(id);
      doc.floors.push({ floor: id, ...e });
    }
  }
  return { ok: true, doc, dropped };
}

// ---------------------------------------------------------------------------------------------------------------- what the window sees (FR-007)

/** One text as `rules:get` answers it: `from` is `file` for an imported text, `send` false until the person turns it on (FR-061, P4). */
export interface RulesEntryView { text: string; from: 'own' | 'file'; send: boolean; chars: number; lines: number }
export interface RulesState {
  general: RulesEntryView;
  /** only the floors that have rules, in the file's order */
  floors: (RulesEntryView & { floor: string })[];
  /** a file that could not be read was moved aside at the start; said once */
  setAside?: true;
  /** a file that could not be moved or read is in the way: nothing is written over it */
  blocked?: true;
  /** entries dropped at the start (a bad one, one for a floor that is gone); said once */
  dropped?: number;
}
/** `rules:put`: ok with the new state; `masked` when masking would change the text (nothing is written, FR-005); else an error that names the field and maybe the line, never the text */
export type RulesPutResult = { ok: true; state: RulesState } | { ok: false; masked: string } | { ok: false; error: string; line?: number };

export const entryView = (e: RulesEntry | undefined): RulesEntryView => {
  const text = e?.text ?? '';
  return { text, from: e?.from === 'file' ? 'file' : 'own', send: e?.from === 'file' ? e.send === true : true, ...countsOf(text) };
};
