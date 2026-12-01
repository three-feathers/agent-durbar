/**
 * The one reader of a team template (spec 111 FR-002..FR-005, FR-010..FR-012, T004): `checkTeamTemplate(value, level)` and `checkMember`
 * validate, size-check and COPY a template into new objects with known keys only; `frameCheck` is FR-012's best-effort, closed guard
 * against text that forges the frame the brief travels in (plan, *Frame guard algorithm*). Pure: no Electron, no DOM, no fs.
 * `level` is `own` (store, editor) or `imported` (a file, never trusted): it changes the text rules and refuses the store-only keys
 * (`memberId`, `briefFrom`), never the shape. Every lookup of a key from outside goes through a `Map` or `Set` (own keys only, so
 * `toString` or `__proto__` are plain unknown keys). Errors name the field and the member number, never the value or the key.
 * Honest limits: `HIDDEN_CHARS` is the engine's property set of the day; the frame guard is a second guard behind the nonce of FR-036.
 * Not run on Windows or macOS (pure code).
 */
import { maskOutgoing } from './redact';
import { TEXT_LIMITS, hiddenError, frameCheck, frameError, tooLong } from './instructiontext';
export { frameCheck } from './instructiontext';
export type { FrameReason, FrameResult } from './instructiontext';
import { checkDisplayName } from './names';
import { parseEffort } from './effort';
import { parseCapIn } from './credits';
import { nameKey } from './skeleton';

export type Level = 'own' | 'imported';
export interface TeamCap { unit: 'aiu' | 'usd'; amount: number }
export interface TeamMember {
  name: string; role: string; brief?: string; profile?: string; app: string; model?: string; effort?: string;
  permMode: 'read-only' | 'ask' | 'allow'; cap?: TeamCap; character?: string; sendBrief: boolean;
  /** store-only (FR-002): never in a file */
  memberId?: string; briefFrom?: 'file';
}
export interface TeamTemplate {
  name: string; description?: string; members: TeamMember[];
  /** store-only metadata, accepted at level `own` only; a file cannot set them */
  id?: string; origin?: 'own' | 'imported'; createdAt?: number; updatedAt?: number;
}
export type MemberResult = { ok: true; member: TeamMember } | { ok: false; errors: string[] };
export type TemplateResult =
  | { ok: true; template: TeamTemplate; ignored: number }
  | { ok: false; errors: string[]; members: MemberResult[]; ignored: number };

export const LIMITS = {
  name: 60, role: 40, templateName: 40, description: 200, members: 8, templates: 50,
  ownBrief: TEXT_LIMITS.own, importedBrief: TEXT_LIMITS.imported,
} as const;

/** what a `teams:*` call says when the store file moved under it (code `changed`): main and the simulator's fake say it the same way */
export const CHANGED_TEXT = 'The team templates file changed while you were editing. It was read again; save once more.';

export const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._:/-]{0,99}$/;
const CHARACTER_RE = /^[a-z][a-z0-9-]{0,23}$/;
/** `PROFILE_ID` of `src/main/folders.ts` (a test checks it is the same source) */
const PROFILE_ID_RE = /^[A-Za-z0-9._:@/-]{1,100}$/;
/** the shape of an adapter id (`ADAPTER_ID`, `folders.ts`, not exported, so no equality test; G2 may move it here); main checks the id against the ready apps at create (FR-031) */
export const APP_RE = /^[a-z][a-z0-9-]{0,31}$/;
/** a store-only member id: 128 random bits as hex; the validator, main's channels and the simulator's fake all test it with this one expression */
export const MEMBER_ID_RE = /^[0-9a-f]{32}$/;
const TEMPLATE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const PERM_MODES: ReadonlySet<string> = new Set(['read-only', 'ask', 'allow']);
const CAP_UNITS: ReadonlySet<string> = new Set(['aiu', 'usd']);
const MEMBER_KEYS: ReadonlySet<string> = new Set(['name', 'role', 'brief', 'profile', 'app', 'model', 'effort', 'permMode', 'cap', 'character', 'sendBrief']);
const MEMBER_KEYS_OWN: ReadonlySet<string> = new Set([...MEMBER_KEYS, 'memberId', 'briefFrom']);
const TEMPLATE_KEYS: ReadonlySet<string> = new Set(['name', 'description', 'members']);
const TEMPLATE_KEYS_OWN: ReadonlySet<string> = new Set([...TEMPLATE_KEYS, 'id', 'origin', 'createdAt', 'updatedAt']);
const UNREADABLE = 'uses something this version cannot read.';

// ---------------------------------------------------------------------------------------------------------------- member

type Fields = Map<string, unknown>;
/** The own enumerable string keys of a plain object as a `Map`, so no inherited key is ever read. */
function fieldsOf(v: unknown): Fields | undefined {
  return typeof v === 'object' && v !== null && !Array.isArray(v) ? new Map(Object.entries(v)) : undefined;
}
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
/** a whole number a clock can hold (createdAt, updatedAt) */
const isTime = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= Number.MAX_SAFE_INTEGER;
/** a lone surrogate (not valid text); no `u` flag on purpose */
const LONE_SURROGATE = /[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** A required or optional display string (name, role): hidden characters first (`joiners`: role only), then `checkDisplayName`, never empty. */
function displayText(raw: unknown, max: number, where: string, level: Level, joiners: boolean, required: boolean, noun: string = 'name'): { text?: string; error?: string } {
  if (raw === undefined && !required) return {};
  if (typeof raw !== 'string') return { error: `${where}: use 1 to ${max} characters of text.` };
  if (raw.length > max * 4) return { error: `${where}: use 1 to ${max} characters.` };
  if (LONE_SURROGATE.test(raw)) return { error: `${where}: not valid text (a lone surrogate). Remove it.` };
  if (level === 'imported' || joiners) {
    const h = hiddenError(raw, where, joiners, false);
    if (h) return { error: h };
  }
  const c = checkDisplayName(raw, max);
  if (!c.ok) return { error: `${where}: ${noun !== 'name' && c.error.startsWith('That looks like a secret') ? `remove the secret from the ${noun}.` : c.error}` };
  if (c.name === '' && required) return { error: `${where}: it cannot be empty.` };
  return c.name === '' ? {} : { text: c.name };
}

function briefLimits(imported: boolean): { chars: number; lines: number } {
  return imported ? LIMITS.importedBrief : LIMITS.ownBrief;
}

/**
 * Validates one member and returns a copy with known keys only. `n` is its number (1-based) in messages. Lengths are judged before any
 * costly step (`frameCheck` is linear but somewhat more than linear on `[a` or `(` + LF runs: 5 MB takes seconds); a caller that does not
 * come through here must bound the text first.
 */
export function checkMember(value: unknown, level: Level, n: number = 1): MemberResult {
  const at = `Member ${n}`;
  try {
    const f = fieldsOf(value);
    if (!f) return { ok: false, errors: [`${at}: not a member.`] };
    const known = level === 'imported' ? MEMBER_KEYS : MEMBER_KEYS_OWN;
    for (const k of f.keys()) if (!known.has(k)) return { ok: false, errors: [`${at}: ${UNREADABLE}`] };
    const errors: string[] = [];
    const imported = level === 'imported';
    // at the imported level every string is looked at for hidden characters, whatever the field
    if (imported) {
      for (const [k, v] of f) if (typeof v === 'string' && k !== 'role' && k !== 'brief' && k !== 'name') { const h = hiddenError(v, `${at}, ${k}`, false, false); if (h) errors.push(h); }
    }
    const name = displayText(f.get('name'), LIMITS.name, `${at}, name`, level, false, true);
    if (name.error) errors.push(name.error);
    let roleBad = false;
    const role = displayText(f.get('role'), LIMITS.role, `${at}, role`, level, true, true, 'role');
    if (role.error) errors.push(role.error);
    else { const fe = frameError(`${at}, role`, frameCheck(role.text!), false); if (fe) { errors.push(fe); roleBad = true; } }

    const app = f.get('app');
    if (typeof app !== 'string' || !APP_RE.test(app)) errors.push(`${at}, app: use the id of an app.`);
    const optional = (key: string, ok: (s: string) => boolean, what: string): string | undefined => {
      const v = f.get(key);
      if (v === undefined) return undefined;
      if (typeof v !== 'string' || !ok(v)) { errors.push(`${at}, ${key}: ${what}`); return undefined; }
      return v;
    };
    const model = optional('model', (s) => MODEL_RE.test(s), 'use a model id.');
    const effort = optional('effort', (s) => parseEffort(s) !== undefined, 'use a plain effort word.');
    const profile = optional('profile', (s) => PROFILE_ID_RE.test(s), 'use a custom agent id.');
    const character = optional('character', (s) => CHARACTER_RE.test(s), 'use a character id.');
    const mode = f.get('permMode');
    if (mode !== undefined && (typeof mode !== 'string' || !PERM_MODES.has(mode))) errors.push(`${at}, permMode: use read-only, ask or allow.`);
    const send = f.get('sendBrief');
    if (send !== undefined && typeof send !== 'boolean') errors.push(`${at}, sendBrief: use true or false.`);

    let cap: TeamCap | undefined;
    const capRaw = f.get('cap');
    if (capRaw !== undefined) {
      const c = fieldsOf(capRaw);
      const unit = c?.get('unit');
      const amount = c?.get('amount');
      if (!c || c.size !== 2 || typeof unit !== 'string' || !CAP_UNITS.has(unit) || !isNum(amount)) errors.push(`${at}, cap: use { unit, amount }.`);
      else {
        const a = parseCapIn(unit as 'aiu' | 'usd', amount);
        if (a === undefined) errors.push(`${at}, cap: the amount is outside the allowed range.`);
        else cap = { unit: unit as 'aiu' | 'usd', amount: a };
      }
    }

    // store-only keys (level own only: a file that holds them was refused above)
    const memberId = f.get('memberId');
    if (memberId !== undefined && (typeof memberId !== 'string' || !MEMBER_ID_RE.test(memberId))) errors.push(`${at}, memberId: ${UNREADABLE}`);
    const from = f.get('briefFrom');
    if (from !== undefined && from !== 'file') errors.push(`${at}, briefFrom: ${UNREADABLE}`);

    // the brief: size, hidden characters, LF, the mask, then the frame guard on what the agent gets
    let brief: string | undefined;
    const rawBrief = f.get('brief');
    if (rawBrief !== undefined) {
      const lim = briefLimits(imported || from === 'file');
      if (typeof rawBrief !== 'string') errors.push(`${at}, brief: use text.`);
      else if (rawBrief.length > lim.chars * 2) errors.push(`${at}, brief: at most ${lim.chars.toLocaleString('en-US')} characters and ${lim.lines} lines.`);
      else {
        const lf = rawBrief.replace(/\r\n?/g, '\n');
        const h = LONE_SURROGATE.test(lf) ? `${at}, brief: not valid text (a lone surrogate). Remove it.` : hiddenError(lf, `${at}, brief`, true, true);
        if (h) errors.push(h);
        else if (tooLong(lf, lim)) errors.push(`${at}, brief: at most ${lim.chars.toLocaleString('en-US')} characters and ${lim.lines} lines.`);
        else {
          const masked = maskOutgoing(lf).text;
          const fe = frameError(`${at}, brief`, frameCheck(lf)) ?? (masked === lf ? undefined : frameError(`${at}, brief`, frameCheck(masked)));
          // the text the agent receives: two fields can be joined into one forged marker
          const joined = fe ?? (role.error || roleBad ? undefined : frameError(`${at}, role and brief`, frameCheck(`Role: ${role.text}. ${masked}`, { colonRule: false }), false));
          if (joined) errors.push(joined);
          else if (tooLong(masked, lim)) errors.push(`${at}, brief: at most ${lim.chars.toLocaleString('en-US')} characters and ${lim.lines} lines.`);
          else if (masked.trim() !== '') brief = masked;
        }
      }
    }
    if (errors.length === 0 && brief === undefined && role.text !== undefined && !roleBad) {
      const only = frameError(`${at}, role`, frameCheck(`Role: ${role.text}.`, { colonRule: false }), false); // no brief: the agent still gets the role line
      if (only) errors.push(only);
    }
    if (errors.length > 0) return { ok: false, errors };

    const member: TeamMember = { name: name.text!, role: role.text!, app: app as string, permMode: (mode ?? 'read-only') as TeamMember['permMode'], sendBrief: send === undefined ? true : (send as boolean) };
    if (brief !== undefined) member.brief = brief;
    if (profile !== undefined) member.profile = profile;
    if (model !== undefined) member.model = model;
    if (effort !== undefined) member.effort = effort;
    if (cap !== undefined) member.cap = cap;
    if (character !== undefined) member.character = character;
    if (memberId !== undefined) member.memberId = memberId as string;
    if (from !== undefined) member.briefFrom = 'file';
    return { ok: true, member };
  } catch {
    return { ok: false, errors: [`${at}: not a member.`] };
  }
}

// ---------------------------------------------------------------------------------------------------------------- template

/** Validates a template and returns a copy; unknown template keys are ignored and counted, a member with an unknown key is refused (FR-011). */
export function checkTeamTemplate(value: unknown, level: Level): TemplateResult {
  const none = (errors: string[], members: MemberResult[] = [], ignored = 0): TemplateResult => ({ ok: false, errors, members, ignored });
  try {
    const f = fieldsOf(value);
    if (!f) return none(['Not a team template.']);
    const imported = level === 'imported';
    const known = imported ? TEMPLATE_KEYS : TEMPLATE_KEYS_OWN;
    let ignored = 0;
    for (const k of f.keys()) if (!known.has(k)) ignored++;
    const errors: string[] = [];
    const name = displayText(f.get('name'), LIMITS.templateName, 'Template name', level, false, true);
    if (name.error) errors.push(name.error);
    const desc = displayText(f.get('description'), LIMITS.description, 'Description', level, false, false, 'description');
    if (desc.error) errors.push(desc.error);
    let id: string | undefined; let origin: 'own' | 'imported' | undefined; let createdAt: number | undefined; let updatedAt: number | undefined;
    if (!imported) {
      const i = f.get('id'); const o = f.get('origin'); const c = f.get('createdAt'); const u = f.get('updatedAt');
      if (i !== undefined) { if (typeof i === 'string' && TEMPLATE_ID_RE.test(i)) id = i; else errors.push('Template id: not valid.'); }
      if (o !== undefined) { if (o === 'own' || o === 'imported') origin = o; else errors.push('Template origin: use own or imported.'); }
      if (c !== undefined) { if (isTime(c)) createdAt = c; else errors.push('Template createdAt: not valid.'); }
      if (u !== undefined) { if (isTime(u)) updatedAt = u; else errors.push('Template updatedAt: not valid.'); }
    }
    const list = f.get('members');
    if (!Array.isArray(list) || list.length < 1) { errors.push('Members: add at least one member.'); return none(errors, [], ignored); }
    if (list.length > LIMITS.members) { errors.push(`Members: at most ${LIMITS.members}.`); return none(errors, [], ignored); }
    const results: MemberResult[] = [];
    const keys = new Map<string, number>();
    for (let i = 0; i < list.length; i++) {
      let r = checkMember(list[i], level, i + 1);
      if (r.ok) {
        const key = nameKey(r.member.name);
        const first = keys.get(key);
        if (first !== undefined) r = { ok: false, errors: [`Member ${i + 1}'s name looks the same as member ${first}'s.`] };
        else keys.set(key, i + 1);
      }
      if (!r.ok) errors.push(...r.errors);
      results.push(r);
    }
    if (errors.length > 0) return none(errors, results, ignored);
    const template: TeamTemplate = { name: name.text!, members: results.map((r) => (r as { ok: true; member: TeamMember }).member) };
    if (desc.text !== undefined) template.description = desc.text;
    if (id !== undefined) template.id = id;
    if (origin !== undefined) template.origin = origin;
    if (createdAt !== undefined) template.createdAt = createdAt;
    if (updatedAt !== undefined) template.updatedAt = updatedAt;
    return { ok: true, template, ignored };
  } catch {
    return none(['Not a team template.']);
  }
}

const TRAILING_JOINERS = /[\u200C\u200D\u094D\u09CD\u0A4D\u0ACD\u0B4D\u0BCD\u0C4D\u0CCD\u0D4D\u0DCA\u1039\u17D2\u1B44\uA8C4\uA9C0]+$/u;
const graphemes = (t: string): string[] => [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(t)].map((x) => x.segment);
/**
 * FR-021: the name of a duplicate, "<name> copy", then " copy 2", " copy 3" until its `nameKey` is not in `takenKeys` (the `nameKey` of every stored name).
 * Cut by grapheme to the name limit (a conjunct or an emoji sequence is never split; a trailing joiner or virama is dropped before the suffix; one grapheme
 * too long to fit is cut by code point). `null` when no free name is found. The one copy of the rule: the store's `duplicate` and the simulator's fake both call it (test:teamstore anchors its mutants here).
 */
export function copyName(name: string, takenKeys: ReadonlySet<string>): string | null {
  const base = graphemes(name);
  const len = (g: string[]): number => g.reduce((t, x) => t + Array.from(x).length, 0);
  for (let i = 1; i <= LIMITS.templates + 3; i++) {
    const suffix = i === 1 ? ' copy' : ` copy ${i}`;
    let head = base.slice();
    while (len(head) + Array.from(suffix).length > LIMITS.templateName && head.length > 0) head.pop();
    if (head.length === 0) { head = Array.from(name); while (head.length + Array.from(suffix).length > LIMITS.templateName && head.length > 0) head.pop(); }
    const out = head.join('').replace(TRAILING_JOINERS, '') + suffix;
    if (!takenKeys.has(nameKey(out))) return out;
  }
  return null;
}
