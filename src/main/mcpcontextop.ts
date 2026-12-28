/**
 * Spec 100 FR-003, FR-004, FR-040: when main asks an agent app for its MCP figures, what it keeps and what reaches the window. Pure (no
 * Electron): one report per agent in memory, only names and numbers out, one ask at a time, 10 s at most, never on a timer. Asked:
 *  - when the session's servers are first reported running, and whenever the set of running servers changes (a switch, a restart, which goes through
 *    `pending`); a server stuck `pending` does not hold this back (it shows as not known and the figure as "at least");
 *  - on the first `context` event when every server is still `pending`: the session runs, so the servers that are up are in its window;
 *  - after a model or tier change;
 *  - when the dialog opens, at most once a minute;
 *  - once more on the next `context` event when the first ask brought no figure (Copilot answers `null` until the session has initialised; spec 100 Changes 2026-10-31);
 *  - at the turn's end when the adapter said its control channel is busy.
 */
import type { AgentEvent, AgentAdapter, McpServerStatus } from '../adapters/types';
import type { AgentInfo, McpContextView } from '../shared/api';
import { hasFigures, safeTokens, stripUnsafe } from '../shared/mcpcost';
import type { McpContextReport, McpContextServer } from '../shared/mcpcost';
import { createHash, createHmac, randomBytes } from 'crypto';
import { cut } from '../shared/redact';
import { HELD_MARK, hideHeld } from './heldvalues';
import { newSplitBudget, shownMd, heldOverlap, shownText } from './mcpshown';
import { MCP_NAME_READ } from './mcptoolsop';

export const MCP_CONTEXT_OPEN_GAP_MS = 60_000;
export const MCP_CONTEXT_LIMIT_MS = 10_000;
const MAX_SERVERS = 500;
const NAME_HEAD = 100;

export interface McpContextDeps {
  agents: Map<string, AgentInfo>;
  router: { forAgent(id: string): Pick<AgentAdapter, 'isLive' | 'mcpContext'> | undefined };
  secrets(id: string): readonly string[];
  /** The server list the agent app last reported, and what the user switched off for this agent. */
  live(id: string): readonly McpServerStatus[];
  off(id: string): ReadonlySet<string>;
  push(id: string, view: McpContextView): void;
  /** FR-004 (decided Q3): server names, numbers and the time; called only for a report with figures. */
  persist?(id: string, servers: readonly McpContextServer[], at: number): void;
  now?(): number;
  timeoutMs?: number;
  /** The one timer: the time limit of a read (tests fire it by hand). */
  setTimer?(fn: () => void, ms: number): unknown;
  clearTimer?(t: unknown): void;
}

interface Slot {
  report?: McpContextReport;
  /** That report as the adapter gave it, names and numbers, in memory only: refiltered when a failed read keeps it. */
  raw?: McpContextReport;
  at?: number;
  /** The last time the agent app was asked (the dialog's once-a-minute limit). */
  askedAt?: number;
  asking?: Promise<void>;
  again?: boolean;
  /** The servers' first report was seen. */
  started?: boolean;
  running?: string;
  /** The `context` event's one re-ask was used. */
  retried?: boolean;
  /** A turn has begun (`working`), so the next `idle` is a turn's end. */
  worked?: boolean;
  /** The one more ask at a turn's end when the figures are still missing (`real:` Copilot CLI 1.0.98: `null` through the whole first turn, T031). */
  idleRetried?: boolean;
  /** The last list had a server still starting. */
  waiting?: boolean;
  /** The adapter's control channel was busy: ask when the turn ends. */
  atTurnEnd?: boolean;
}

const KEY_SALT = randomBytes(16);
/** A stable key of a reported name, this run only: the same on a report row and a server row, whatever was masked. Salted, so it confirms no guess. */
export function serverKey(raw: string): string {
  return createHmac('sha256', KEY_SALT).update(raw).digest('hex').slice(0, 16);
}

/**
 * A reported name as it may be shown and kept, at most 128 characters. Spec 120 T560 slice 5 (FR-441, FR-449): as the agent app reported it, control and bidi characters out
 * (`stripUnsafe`, as before), with only the held values hidden. The order of slices 1 and 2: hide the name as sent (a value with a control character inside), strip, then
 * `shownText` of the stripped name (hidden characters as marks, the held values hidden again as sent and as shown, and the whole name
 * hidden when a value is split by hidden characters). When that changes nothing the name stays as written; a name that was hidden, marked or cut shows that text with a
 * short fingerprint of it (nothing a guess of a secret could confirm, and two long names stay two). Hide before the cut: a value across it leaves no head. A name that cannot
 * be checked is `unnamed` and the fingerprint of the raw text.
 */
export function cleanName(raw: string, secretsOf: readonly string[] | (() => readonly string[])): string {
  const shown = stripUnsafe(raw);
  let secrets: readonly string[];
  let masked: string;
  let unchanged: boolean;
  try {
    secrets = typeof secretsOf === 'function' ? secretsOf() : secretsOf; // a getter that throws: the name is not shown (below)
    const md = shownMd();
    masked = shownText(md, stripUnsafe(hideHeld(raw.slice(0, MCP_NAME_READ), secrets)), secrets, Infinity, MCP_NAME_READ, newSplitBudget());
    // issue #2443: the hide before the strip can break a longer value that is split; asked on the name as reported
    if (heldOverlap(raw.slice(0, MCP_NAME_READ), md, secrets, newSplitBudget())) masked = HELD_MARK;
    unchanged = masked === md.markHidden(shown); // nothing was hidden: the marks alone are the window's (a soft hyphen or a joiner in a name stays as written)
  } catch {
    return `unnamed #${createHash('sha256').update(raw).digest('hex').slice(0, 8)}`;
  }
  if (unchanged && shown && shown.length <= NAME_HEAD) return shown;
  const head = masked.length > NAME_HEAD ? cut(masked, NAME_HEAD) : masked;
  return `${head || 'unnamed'} #${createHash('sha256').update(masked).digest('hex').slice(0, 8)}`;
}

/** What may reach the window: known fields, checked numbers, masked names; a server that failed or is off is not in it, one the app did not figure is "unknown" (US1 scenario 3, FR-040). */
export function cleanReport(r: McpContextReport, live: readonly McpServerStatus[], off: ReadonlySet<string>, secrets: readonly string[] | (() => readonly string[])): McpContextReport {
  const stateOf = new Map(live.map((s) => [s.name, s.status]));
  const notLoaded = (n: string): boolean => off.has(n) || ['failed', 'disabled', 'needs-auth'].includes(stateOf.get(n) ?? '');
  // the held values are read once for the whole report (the first read decides: a getter that throws fails every name closed)
  let got: { v: readonly string[] } | { err: true } | undefined;
  const once = (): readonly string[] => {
    if (!got) { try { got = { v: typeof secrets === 'function' ? secrets() : secrets }; } catch { got = { err: true }; } }
    if ('err' in got) throw new Error('held values unreadable');
    return got.v;
  };
  const name = (n: string): string => cleanName(n, once);
  const rows = Array.isArray(r?.servers) ? r.servers.slice(0, MAX_SERVERS).filter((s) => s && typeof s.name === 'string' && s.name) : [];
  const servers: McpContextServer[] = [];
  for (const s of rows) {
    if (notLoaded(s.name)) continue;
    const tokens = safeTokens(s.tokens);
    const deferredTokens = safeTokens(s.deferredTokens);
    const tools = safeTokens(s.tools);
    servers.push({ name: name(s.name), key: serverKey(s.name), source: s.source === 'reported' || s.source === 'estimated' ? s.source : 'unknown', ...(tokens !== undefined ? { tokens } : {}), ...(deferredTokens ? { deferredTokens } : {}), ...(tools !== undefined ? { tools } : {}), ...(s.capped === true ? { capped: true } : {}), ...(s.error ? { error: 'list failed' } : {}) });
  }
  const named = new Set(rows.map((s) => s.name));
  for (const s of live) if ((s.status === 'connected' || s.status === 'pending') && !named.has(s.name) && !off.has(s.name) && servers.length < MAX_SERVERS) servers.push({ name: name(s.name), key: serverKey(s.name), source: 'unknown' });
  const window = safeTokens(r?.window);
  const total = rows.some((s) => notLoaded(s.name)) ? undefined : safeTokens(r?.total); // a row left out must leave the total
  // finding 7: a running server with no figure means the total is "at least", whatever the app said
  const partial = r?.partial === true || servers.some((s) => safeTokens(s.tokens) === undefined && !s.deferredTokens);
  return { servers, ...(window ? { window } : {}), ...(total !== undefined ? { total } : {}), ...(partial ? { partial: true } : {}) };
}

export class McpContextTracker {
  private readonly slots = new Map<string, Slot>();
  constructor(private readonly d: McpContextDeps) {}

  private slot(id: string): Slot {
    let s = this.slots.get(id);
    if (!s) this.slots.set(id, (s = {}));
    return s;
  }
  private now(): number {
    return this.d.now?.() ?? Date.now();
  }

  /** What the window may hold for this agent. */
  view(id: string): McpContextView {
    const ad = this.d.router.forAgent(id);
    if (!this.d.agents.has(id) || typeof ad?.mcpContext !== 'function') return { ok: false, supported: false };
    const s = this.slots.get(id);
    return { ok: true, supported: true, ...(s?.report ? { report: s.report, at: s.at } : {}) };
  }

  /** `agents:mcpContext(id, open)`: the last report; `open` (the dialog opening) asks first, at most once a minute (FR-003). */
  async get(id: unknown, open?: unknown): Promise<McpContextView> {
    if (typeof id !== 'string' || !this.d.agents.has(id)) return { ok: false, supported: false };
    if (open === true) {
      const s = this.slot(id);
      if (s.askedAt === undefined || this.now() - s.askedAt >= MCP_CONTEXT_OPEN_GAP_MS || this.now() < s.askedAt) await this.ask(id);
    }
    return this.view(id);
  }

  /** One ask at a time; an ask that comes meanwhile runs once after it, so a switch during a read is not lost. */
  private ask(id: string): Promise<void> {
    const s = this.slot(id);
    if (s.asking) {
      s.again = true;
      return s.asking;
    }
    const ad = this.d.router.forAgent(id);
    if (typeof ad?.mcpContext !== 'function' || !ad.isLive(id)) return Promise.resolve();
    s.askedAt = this.now();
    const run = this.read(id, ad).catch(() => undefined).finally(() => {
      s.asking = undefined;
      if (s.again && this.slots.get(id) === s) {
        s.again = false;
        void this.ask(id);
      }
    });
    s.asking = run;
    return run;
  }

  /** The last figures stay, but only for servers still loaded (a switch-off must not stay in the warning). */
  private keepLoaded(id: string, s: ReturnType<McpContextTracker['slot']>): void {
    const kept = cleanReport(s.raw as McpContextReport, this.d.live(id), this.d.off(id), () => this.d.secrets(id));
    if (JSON.stringify(kept) !== JSON.stringify(s.report)) {
      s.report = kept;
      this.d.push(id, this.view(id));
    }
  }

  private async read(id: string, ad: Pick<AgentAdapter, 'mcpContext'>): Promise<void> {
    const s = this.slot(id);
    let timer: unknown;
    let r: McpContextReport | undefined;
    try {
      r = await Promise.race([
        (ad.mcpContext as NonNullable<AgentAdapter['mcpContext']>)(id),
        new Promise<never>((_ok, no) => {
          const fire = () => no(new Error('timeout'));
          const ms = this.d.timeoutMs ?? MCP_CONTEXT_LIMIT_MS;
          timer = this.d.setTimer ? this.d.setTimer(fire, ms) : setTimeout(fire, ms);
        }),
      ]);
    } catch {
      if (this.slots.get(id) === s && hasFigures(s.report)) this.keepLoaded(id, s); // a slow or failing read says nothing about the figures: the last ones stay, and nothing is logged
      return;
    } finally {
      if (timer !== undefined) (this.d.clearTimer ?? ((t) => clearTimeout(t as ReturnType<typeof setTimeout>)))(timer);
    }
    if (this.slots.get(id) !== s) return; // the session stopped meanwhile
    if (r?.busy === true) {
      s.atTurnEnd = true;
      return;
    }
    if (r?.failed === true && hasFigures(s.report)) {
      this.keepLoaded(id, s);
      return;
    }
    const report = cleanReport(r as McpContextReport, this.d.live(id), this.d.off(id), () => this.d.secrets(id));
    const at = this.now();
    s.raw = r as McpContextReport;
    s.report = report;
    s.at = at;
    if (hasFigures(report)) {
      try {
        this.d.persist?.(id, report.servers, at);
      } catch {
        /* the figures still show; they are only not kept */
      }
    }
    this.d.push(id, this.view(id));
  }

  /** Called with each agent event (`mcpipc.ts`). */
  onEvent(e: AgentEvent): void {
    if (e.agentId) return; // only the main agent's window counts
    const id = e.sessionId;
    if (e.type === 'status' && e.status === 'stopped') {
      if (this.slots.delete(id)) this.d.push(id, { ok: true, supported: true });
      return;
    }
    if (e.type === 'mcp') {
      const s0 = this.slot(id);
      s0.waiting = e.servers.some((x) => x.status === 'pending');
      const running = e.servers.filter((x) => x.status === 'connected').map((x) => x.name).sort().join('\0');
      const s = this.slot(id);
      if (!s.started && !running) return; // nothing up yet; a `pending` one starts the ask on the next context event
      if (s.started && s.running === running) return;
      s.started = true;
      s.running = running;
      void this.ask(id);
      return;
    }
    const s = this.slots.get(id);
    if (e.type === 'context' && s?.waiting && !s.started) {
      s.started = true;
      s.running = '';
      void this.ask(id);
      return;
    }
    if (!s?.started) return;
    if (e.type === 'model') void this.ask(id);
    else if (e.type === 'context' && !s.retried && !s.atTurnEnd && !s.asking && !hasFigures(s.report)) {
      s.retried = true;
      void this.ask(id);
    } else if (e.type === 'status' && e.status === 'idle' && s.atTurnEnd) {
      s.atTurnEnd = false;
      void this.ask(id);
    } else if (e.type === 'status' && e.status === 'working') {
      s.worked = true;
    } else if (e.type === 'status' && e.status === 'idle' && s.worked && !s.idleRetried && !s.asking && !hasFigures(s.report)) {
      s.idleRetried = true; // once, at the end of a turn: never on a timer
      void this.ask(id);
    }
  }
}
