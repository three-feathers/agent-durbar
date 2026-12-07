/**
 * Activity log rows (spec 052 FR-071): a local audit trail of permission answers, automatic approvals, mode changes and limit
 * changes. Pure: no Electron, no Node-only imports, so the main store and the tests share it.
 *
 * A row holds names and short summaries only: never a prompt, a reply, file contents or tool output. The folder's full path is kept as written (spec 052 FR-071, owner decision 2026-11-23: a path is not a secret), masked like the action. Every text
 * field is cut to a fixed length; the action goes through `redact()` first (the main process masks it with the permission-card mask before that, `src/main/activitymask.ts`).
 *
 * Spec 120 FR-443 (D1, structure, not text checks): a permission row's action is built from fields that cannot hold agent text: the kind
 * of request as a fixed word, an MCP or custom tool's name (name characters only) and the request's length (`permissionActivity`); a loop
 * pass or end row is Durbar's fixed words and numbers. `sanitizeActivityRow` rebuilds both from what it is given, so an older row (D4)
 * or a wrong caller never stores a command, URL, path, argument or pace reason.
 */
import { cut, redact } from './redact';
import { LOOP_END_WORDS, isLoopDefaultWhy } from './looppace';

export const ACTIVITY_MAX_ROWS = 5000;
export const ACTIVITY_ACTION_MAX = 160;
/** The most of a folder path a row keeps (cut at the end, after the mask). */
export const ACTIVITY_PATH_MAX = 400;
const NAME_MAX = 80;
/** The most of an action `sanitizeActivityRow` reads before it masks (pre-review of PR 1317: without a bound a stored row of 20 million characters cost seconds). `cut` ends it before the start of a token, never inside one. */
export const ACTIVITY_ACTION_READ_MAX = 20_000;

export const ACTIVITY_DECISIONS = ['allowed-once', 'allowed-session', 'denied', 'auto-allow-all', 'auto-session-grant', 'auto-app-review', 'mode-change', 'limit-change', 'remote-on', 'remote-off', 'session-deleted', 'mcp-restart', 'loop-start', 'loop-pass', 'loop-skip', 'loop-hold', 'loop-end', 'autopilot-on', 'autopilot-end', 'autopilot-off'] as const; // spec 072 FR-024: self-paced loops
export type ActivityDecision = (typeof ACTIVITY_DECISIONS)[number];

export interface ActivityRow {
  /** ISO time. */
  t: string;
  /** The agent's display name (its room). */
  agent: string;
  /** The folder's base name (the short label; the only folder text of a row stored before 2026-11-23). */
  folder: string;
  /** The folder's (or workspace file's) full path as written, one line, masked by `redact()`; '' in an older row. */
  path: string;
  /** The adapter's display name ("GitHub Copilot", ...). */
  app: string;
  /** Permission mode at the time (read-only | ask | allow), or the new mode for a mode change. */
  mode: string;
  /** Short summary, redacted, at most 160 characters. */
  action: string;
  decision: ActivityDecision;
}

/** Spec 120 FR-443: the permission decisions (`decisionOf`): their action is the kind of request, a tool name and a length, never the request's text. */
export const PERMISSION_DECISIONS: readonly ActivityDecision[] = ['allowed-once', 'allowed-session', 'denied', 'auto-allow-all', 'auto-session-grant', 'auto-app-review'];
export const isPermissionDecision = (d: unknown): boolean => (PERMISSION_DECISIONS as readonly unknown[]).includes(d);

/** The fixed word of each request kind (`PermissionInfo.kind`); any other kind is `Request`. */
const KIND_WORDS: Record<string, string> = { shell: 'Command', url: 'Web address', write: 'File write', read: 'File read', mcp: 'MCP tool', 'custom-tool': 'Custom tool' };
/** D4: the first word of an older row's summary (`summarize` in `src/adapters/permissions.ts`) and its kind. */
const OLD_FIRST_WORDS: Record<string, string> = { run: 'shell', fetch: 'url', write: 'write', read: 'read', mcp: 'mcp', 'custom-tool': 'custom-tool' };
/** A tool name as MCP names them: letters, digits, `_`, `.`, `-`; nothing else is taken as a name. */
const NAME = '[A-Za-z0-9_.-]{1,64}';
/** Spec 120 FR-443 / T550: whether a whole string is a name in the activity log's shape (the usage file keeps only such names). */
const WHOLE_NAME = new RegExp(`^${NAME}$`);
export const isActivityName = (v: unknown): v is string => typeof v === 'string' && WHOLE_NAME.test(v);
const MCP_SUMMARY = new RegExp(`^mcp (?:(${NAME}) › )?(${NAME})$`);
const CUSTOM_SUMMARY = new RegExp(`^custom-tool (${NAME})$`);
const PERM_ACTION = new RegExp(`^(Command|Web address|File write|File read|MCP tool|Custom tool|Request)(?: (${NAME}(?: › ${NAME})?))?(?: · (\\d{1,9}) characters?)?$`);

/** The tool name of an MCP or custom-tool request's summary (`mcp <server> › <tool>`, `custom-tool <tool>`), only when the whole summary is that shape. */
function toolNameOf(kind: string, summary: string): string | undefined {
  if (kind === 'mcp') {
    const m = MCP_SUMMARY.exec(summary);
    return m ? (m[1] ? `${m[1]} › ${m[2]}` : m[2]) : undefined;
  }
  if (kind === 'custom-tool') return CUSTOM_SUMMARY.exec(summary)?.[1];
  return undefined;
}

/** Characters (code points) of a string. */
function charCount(s: string): number {
  let n = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (c < 0xdc00 || c > 0xdfff || i === 0 || s.charCodeAt(i - 1) < 0xd800 || s.charCodeAt(i - 1) > 0xdbff) n++;
  }
  return n;
}

/** FR-443: a permission row's action: the kind's word, a tool name (MCP and custom tools only) and the length; `length` is left out for an older row (D4), whose length was not kept. */
function permAction(kind: string, name: string | undefined, length?: number): string {
  const word = KIND_WORDS[kind] ?? 'Request';
  const tool = kind === 'mcp' || kind === 'custom-tool' ? name : undefined;
  return `${word}${tool ? ` ${tool}` : ''}${length !== undefined ? ` · ${length} character${length === 1 ? '' : 's'}` : ''}`;
}

/** FR-443, D4: the action of a permission row from what is stored or given: a row already in the new form is rebuilt from its parts; any other text (an older row) keeps only its kind and tool name. */
function permissionRowAction(v: unknown): string {
  const s = typeof v === 'string' ? v : '';
  const now = PERM_ACTION.exec(s);
  if (now) {
    const kind = Object.keys(KIND_WORDS).find((k) => KIND_WORDS[k] === now[1]) ?? 'other';
    return permAction(kind, now[2], now[3] !== undefined ? Number(now[3]) : undefined);
  }
  const t = oneLine(cut(s, ACTIVITY_ACTION_READ_MAX), ACTIVITY_ACTION_READ_MAX);
  const kind = OLD_FIRST_WORDS[t.split(' ')[0]] ?? 'other';
  return permAction(kind, toolNameOf(kind, t));
}

const LOOP_PASS = /^(Loop pass \d{1,4} of \d{1,4}(?: failed)?)(?: · next in (\d{1,5}) min(?:: (.*))?)?$/;
const LOOP_ASKED = /^asked \d{1,7} min \((?:maximum|minimum)\)$/;
const END_WORDS: readonly string[] = Object.values(LOOP_END_WORDS);

/** FR-443, FR-453, D4: a loop pass or end row is Durbar's words and numbers only; an older row's pace reason is dropped. */
function loopRowAction(decision: 'loop-pass' | 'loop-end', v: unknown): string {
  const s = oneLine(typeof v === 'string' ? cut(v, ACTIVITY_ACTION_READ_MAX) : '', ACTIVITY_ACTION_READ_MAX);
  if (decision === 'loop-pass') {
    const m = LOOP_PASS.exec(s);
    if (!m) return 'Loop pass';
    if (m[2] === undefined) return m[1];
    const why = m[3] !== undefined && (isLoopDefaultWhy(m[3]) || LOOP_ASKED.test(m[3])) ? `: ${m[3]}` : '';
    return `${m[1]} · next in ${m[2]} min${why}`;
  }
  const end = s.startsWith('Loop: ') ? s.slice(6) : '';
  if (end === LOOP_END_WORDS.agent || end.startsWith(`${LOOP_END_WORDS.agent}:`)) return `Loop: ${LOOP_END_WORDS.agent}`;
  return END_WORDS.includes(end) ? `Loop: ${end}` : 'Loop ended';
}

/** The only keys a row may have, in CSV column order. */
export const ACTIVITY_FIELDS = ['t', 'agent', 'folder', 'path', 'app', 'mode', 'action', 'decision'] as const;

/** One line, no control characters, cut to `n`. */
function oneLine(v: unknown, n: number): string {
  const s = typeof v === 'string' ? v : v == null ? '' : String(v);
  // eslint-disable-next-line no-control-regex
  return s.replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
}

/** One line of a folder text: bounded read, the shared mask (`redact()`: a token-shaped segment becomes `[redacted]`, the rest stays as written), then cut to `n`: a cut at `n` first could leave the start of a token. */
function maskedLine(v: unknown, n: number, env?: Record<string, string | undefined>): string {
  return oneLine(redact(oneLine(typeof v === 'string' ? cut(v, ACTIVITY_ACTION_READ_MAX) : '', Infinity), env), n);
}

/** The folder's base name: the part after the last slash or backslash. */
export function baseName(p: unknown): string {
  const s = typeof p === 'string' ? p.replace(/[\\/]+$/, '') : '';
  return s.split(/[\\/]/).pop() || s;
}

/**
 * A clean row from anything: unknown keys are dropped, every field is a short string, the folder is a base name and the path is masked and cut, the action is
 * redacted and cut. Returns undefined when the decision is unknown or the time is not a date.
 */
export function sanitizeActivityRow(raw: unknown, env?: Record<string, string | undefined>): ActivityRow | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  if (!(ACTIVITY_DECISIONS as readonly string[]).includes(r.decision as string)) return undefined;
  const t = typeof r.t === 'string' && !Number.isNaN(Date.parse(r.t)) ? new Date(r.t).toISOString() : undefined;
  if (!t) return undefined;
  return {
    t,
    agent: oneLine(r.agent, NAME_MAX),
    folder: maskedLine(baseName(typeof r.folder === 'string' ? redact(r.folder, env) : r.folder), NAME_MAX, env), // the whole path is masked, then its base name taken (FR-199: a server-root path `\\\\user:password@host` has the credential in its last part), and the base name is masked again (a token-named folder; it was not before 2026-11-23)
    path: maskedLine(typeof r.path === 'string' ? r.path : '', ACTIVITY_PATH_MAX, env), // as written; mask, then cut (like the action)
    app: oneLine(r.app, NAME_MAX),
    mode: oneLine(r.mode, 16),
    action: isPermissionDecision(r.decision)
      ? permissionRowAction(r.action) // spec 120 FR-443: built from fields, no text to mask
      : r.decision === 'loop-pass' || r.decision === 'loop-end'
        ? loopRowAction(r.decision, r.action) // spec 120 FR-443, FR-453: fixed words and numbers
        : oneLine(redact(oneLine(cut(typeof r.action === 'string' ? r.action : r.action == null ? '' : String(r.action), ACTIVITY_ACTION_READ_MAX), Infinity), env), ACTIVITY_ACTION_MAX), // mask, then cut: a cut at 2,000 first could leave the start of a token (spec 012 FR-175); the read is bounded by `cut`, which ends before a token
    decision: r.decision as ActivityDecision,
  };
}

/** Append and keep the newest `max` rows. */
export function appendCapped(rows: ActivityRow[], row: ActivityRow, max: number = ACTIVITY_MAX_ROWS): ActivityRow[] {
  rows.push(row);
  if (rows.length > max) rows.splice(0, rows.length - max);
  return rows;
}

/**
 * One CSV cell: a value that starts with `= + - @ | %` (or tab / carriage return) gets a leading `'` so a spreadsheet does not run it
 * as a formula; then the value is quoted when it holds a comma, quote or line break, with quotes doubled.
 */
export function csvCell(v: unknown): string {
  let s = typeof v === 'string' ? v : v == null ? '' : String(v);
  if (/^[=+\-@|%\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function activityCsv(rows: readonly ActivityRow[]): string {
  const lines = [ACTIVITY_FIELDS.join(',')];
  for (const r of rows) lines.push(ACTIVITY_FIELDS.map((k) => csvCell(r[k])).join(','));
  return lines.join('\r\n') + '\r\n';
}

export function activityJson(rows: readonly ActivityRow[]): string {
  return JSON.stringify(rows.map((r) => Object.fromEntries(ACTIVITY_FIELDS.map((k) => [k, r[k]]))), null, 2) + '\n';
}

/**
 * Spec 120 FR-443 (Q42 option 1): the activity row of a final permission answer: its decision and an action of the kind of request,
 * the tool name (an MCP or custom tool's, when the summary is exactly that name) and the request's length in characters; never the
 * command, URL, path or arguments. Undefined when the answer is not logged. The live chat still shows the request itself while the app runs.
 */
export function permissionActivity(p: { kind?: unknown; summary?: unknown; state?: unknown; via?: unknown; remembered?: unknown }): { decision: ActivityDecision; action: string } | undefined {
  const decision = decisionOf(p);
  if (!decision) return undefined;
  const kind = typeof p.kind === 'string' && Object.prototype.hasOwnProperty.call(KIND_WORDS, p.kind) ? p.kind : 'other';
  const summary = typeof p.summary === 'string' ? p.summary : '';
  return { decision, action: permAction(kind, toolNameOf(kind, summary), charCount(summary)) };
}

/** Which decision a final permission answer is, or undefined when it is not logged (still pending, the session stopped, a plain read). */
export function decisionOf(p: { state?: unknown; via?: unknown; remembered?: unknown }): ActivityDecision | undefined {
  if (!p || p.state === 'pending') return undefined;
  if (p.via === 'policy') return p.state === 'approved' ? 'auto-allow-all' : undefined;
  if (p.via === 'session') return p.state === 'approved' ? 'auto-session-grant' : undefined;
  if (p.via === 'app-review') return p.state === 'approved' ? 'auto-app-review' : undefined; // spec 003 FR-124: approved once on the app reviewer's recommendation
  if (p.via === 'user') return p.state === 'denied' ? 'denied' : p.remembered === true ? 'allowed-session' : 'allowed-once';
  return undefined;
}
