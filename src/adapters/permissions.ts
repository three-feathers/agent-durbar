/**
 * Permission broker: decides what happens to each permission request of one session.
 * Pure TypeScript (no SDK import), so it can be unit-tested without a Copilot session or credits.
 *
 * Policy: reads are approved; `allow` approves everything; `ask` leaves non-read requests pending
 * until `resolve` is called, optionally remembering the approval for the rest of the session
 * ("Approve for this session") as a revocable grant; otherwise (read-only) writes etc. are denied.
 * Reads outside the session's roots (spec 003 FR-023) are not free: asked in Ask mode, denied in Read-only.
 */
import * as fs from 'fs';
import * as path from 'path';
import type { AllowedBy, PermissionInfo, SessionGrant, StartOptions } from './types';
import { ALLOWED_BY_KEYS_MAX } from './types';
import { maskSecretCommand, redact } from '../shared/redact';

/** The subset of the SDK's PermissionRequest the broker reads (all optional strings besides kind). */
export interface PermissionLike {
  kind: string;
  toolCallId?: string;
  fileName?: string;
  fullCommandText?: string;
  url?: string;
  toolName?: string;
  /** MCP requests: the server that hosts the tool. */
  serverName?: string;
  path?: string;
  /** Spec 052 FR-063: the change an edit would make (unified diff text), shown on the pending card only. */
  diff?: string;
  /** Spec 065: every file a write changes (Codex file changes name several); `fileName`/`path` otherwise. */
  paths?: string[];
  /**
   * Spec 052 FR-172: the adapter's own card line, used instead of the one built here (Codex: the change's kind, "+N more", or
   * "Codex did not say which file"). Only the card text: the grant scope is still built from the fields above.
   */
  cardSummary?: string;
  /** Spec 087 FR-021: the card's own line about the OS sandbox (see `PermissionInfo.sandboxNote`). */
  sandboxNote?: string;
  /**
   * Spec 003 FR-124: the agent app's own reviewer recommends approving this request. Set only by an adapter, only with its switch on, a
   * verdict of exactly `approve`, no managed-human marker and no lookalike finding (or failed check). The broker approves it once, and only
   * where Ask first would otherwise show a card.
   */
  appReview?: 'approve';
  /** Spec 003 FR-130: why the reviewer did not approve it (`PermissionInfo.review`), for the pending card only. */
  appReviewNote?: 'declined' | 'never' | 'undecided';
}

/** `by: 'app-review'` (spec 003 FR-125): approved once on the agent app's reviewer's recommendation, so the adapter can say who decided. */
export type Decision = { kind: 'approve-once'; by?: 'app-review' } | { kind: 'reject'; feedback: string };
const REVIEW_NOTES: ReadonlySet<unknown> = new Set(['declined', 'never', 'undecided']);

/** Short human summary of a permission request (for the needs-permission card). */
export function summarize(req: PermissionLike): string {
  if (typeof req.cardSummary === 'string' && req.cardSummary.trim()) return req.cardSummary.replace(/[\r\n]+/g, ' ').trim().slice(0, 2000);
  switch (req.kind) {
    case 'write':
      return `write ${req.fileName ?? ''}`.trim();
    case 'shell':
      return `run ${req.fullCommandText ?? ''}`.trim();
    case 'read':
      return `read ${req.path ?? ''}`.trim();
    case 'url':
      return `fetch ${req.url ?? ''}`.trim();
    case 'mcp':
      return `mcp ${req.serverName ? req.serverName + ' › ' : ''}${req.toolName ?? ''}`.trim();
    case 'custom-tool':
      return `${req.kind} ${req.toolName ?? ''}`.trim();
    default:
      return String(req.kind);
  }
}

const SHELL_META = /[;&|`$<>\n\r(){}\\]/;

function baseName(p: string): string {
  const parts = redact(p).split(/[\\/]/).filter(Boolean);
  return parts.slice(-2).join('/') || redact(p);
}

/** Commands whose arguments are code or privilege: never offered an "any arguments" grant (spec 003 FR-022). */
const NO_BROAD_GRANT = new Set(['sh', 'bash', 'zsh', 'fish', 'dash', 'ksh', 'csh', 'tcsh', 'pwsh', 'powershell', 'cmd', 'node', 'nodejs', 'deno', 'bun', 'python', 'python2', 'python3', 'ruby', 'perl', 'php', 'lua', 'sudo', 'su', 'doas', 'env', 'xargs', 'eval', 'exec', 'find', 'nohup', 'time', 'watch']);

export interface GrantScope {
  key: string;
  label: string;
  /**
   * Write only, when the request writes in more than one folder (review on #470): the `write:<folder>` key of each. A session grant
   * matches only when every one of them is granted, and approving "for this session" grants each folder (the label names them all).
   */
  folders?: { key: string; label: string }[];
  /** Shell only: the wider "any arguments of <command>" scope. Offered for simple commands of ordinary programs; never the default. */
  broad?: { key: string; label: string };
}

/**
 * The label of an exact-command scope (spec 012 FR-176, issue #1296): the command is masked FIRST (`maskSecretCommand`: a token cut at 28 characters lost the prefix or length the mask
 * needs), then cut at a word, never inside a `[redacted]` marker. A first word longer than the cut is cut as it is, a marker in it shown whole or not at all (`MY_SERVICE_PASSWORD=[redacted]` gives `MY_SERVICE_PASSWORD=…`).
 */
const shortCmd = (cmd: string, n = 28): string => {
  const m = maskSecretCommand(cmd);
  if (m.length <= n) return m;
  let end = n - 1;
  const marks = [...m.matchAll(/\[redacted[^\]]{0,70}\]/g)];
  for (const k of marks) if (k.index! < end && k.index! + k[0].length > end) end = k.index!; // a marker is shown whole or not at all
  if (m[end] !== ' ') { const sp = m.lastIndexOf(' ', end); if (sp > 0) end = sp; }
  return m.slice(0, end).trimEnd() + '…';
};

/**
 * What "Approve for this session" remembers for a request: a key (what the grant matches) and a
 * short label for the chip. Deliberately narrow:
 *  - write: the folder of the file (all writes in that folder)
 *  - shell: **the exact command text** by default. Only when the user explicitly picks the `broad` scope
 *    ("any arguments") is the command name remembered, and `broad` exists only for simple commands (no pipes, `;`, `&&`,
 *    redirects, substitutions, newlines) of programs that are not shells, interpreters or privilege tools.
 *  - read (outside the roots): the folder of the path
 *  - url: the host; mcp / custom tools: the tool name; anything else: the kind.
 * `flavor` is injectable so tests can use Windows paths on any host (spec 003 FR-031).
 */
export function grantScope(req: PermissionLike, flavor: Pick<typeof path, 'dirname'> & { sep?: string } = path): GrantScope {
  // spec 003 T028: on Windows one folder has one key, whatever the case and the separators (`C:/Repo` = `c:\repo`); the label keeps the spelling
  const keyDir = (dir: string): string => (flavor.sep === '\\' ? dir.replace(/\//g, '\\').toLowerCase() : dir);
  switch (req.kind) {
    case 'write': {
      // every file the write changes, not only the first (review on #470: a grant on the first file's folder approved them all)
      const files = [...new Set([req.fileName, ...(req.paths ?? [])].filter((p): p is string => typeof p === 'string' && !!p))];
      const byKey = new Map<string, { key: string; label: string }>();
      for (const f of files) {
        const dir = flavor.dirname(f);
        const key = `write:${keyDir(dir)}`;
        if (!byKey.has(key)) byKey.set(key, { key, label: `write in ${baseName(dir)}/` });
      }
      const folders = [...byKey.values()];
      if (folders.length === 0) return { key: 'write:', label: 'write' };
      if (folders.length === 1) return folders[0];
      const names = folders.map((x) => x.label.replace(/^write in /, ''));
      const label = `write in ${names.slice(0, 3).join(', ')}${names.length > 3 ? ` and ${names.length - 3} more folders` : ''}`;
      return { key: `write-folders:${folders.map((x) => x.key).sort().join('\n')}`, label, folders };
    }
    case 'read': {
      const f = req.path ?? '';
      const dir = f ? flavor.dirname(f) : '';
      return { key: `read:${keyDir(dir)}`, label: dir ? `read in ${baseName(dir)}/` : 'read' };
    }
    case 'shell': {
      const cmd = (req.fullCommandText ?? '').trim();
      if (!cmd) return { key: 'shell-exact:', label: 'run commands' };
      const exact = { key: `shell-exact:${cmd}`, label: `run ${shortCmd(cmd)}` };
      if (SHELL_META.test(cmd)) return exact;
      const first = cmd.split(/\s+/)[0];
      const name = first.toLowerCase().replace(/\.(exe|cmd|bat)$/, '');
      if (!/^[A-Za-z0-9._-]+$/.test(first) || NO_BROAD_GRANT.has(name)) return exact;
      return { ...exact, broad: { key: `shell:${first}`, label: `run ${first} (any arguments)` } };
    }
    case 'url': {
      let host = req.url ?? '';
      try {
        host = new URL(host).host || host;
      } catch {
        /* keep raw */
      }
      return { key: `url:${host}`, label: `fetch ${host}` };
    }
    case 'mcp': {
      // Scoped to the server too: the same tool name on two servers is two different things.
      const tool = req.toolName ?? '';
      return { key: req.serverName ? `mcp:${req.serverName}/${tool}` : `mcp:${tool}`, label: req.serverName ? `${req.serverName} › ${tool || 'tool'}` : tool || 'mcp' };
    }
    case 'custom-tool':
      return { key: `${req.kind}:${req.toolName ?? ''}`, label: `${req.toolName || req.kind}` };
    default:
      return { key: String(req.kind), label: String(req.kind) };
  }
}

/** Options for the path check; `flavor` and `realpath` are injectable for tests (Windows paths, symlinks). */
export interface PathCheckOptions {
  flavor?: Pick<typeof path, 'resolve' | 'relative' | 'isAbsolute' | 'sep' | 'dirname'>;
  realpath?: (p: string) => string;
  /** Compare case-insensitively (Windows). Default: true when `process.platform === 'win32'`. */
  caseInsensitive?: boolean;
}

/**
 * The default resolver of the path check (spec 003 FR-319): native, so the long Windows form. A missing path throws as before (the caller
 * walks up); any other native failure (some Windows volumes: RAM disks, FUSE and network drives) falls back to the JS resolver, which
 * follows links, so a link pointing outside is never left unresolved and read as inside.
 */
export function brokerRealpath(x: string): string {
  try {
    return fs.realpathSync.native(x);
  } catch (e) {
    const code = (e as NodeJS.ErrnoException | undefined)?.code;
    if (code === 'ENOENT' || code === 'ENOTDIR') throw e;
    // the JS resolver reads a path differently from the OS: it is the fallback on Windows only, elsewhere the path counts as outside (spec 003 FR-320)
    if (process.platform !== 'win32') throw e;
    return fs.realpathSync(x);
  }
}

const MAX_WALK = 64;
const MAX_LINKS = 40;

/** Join without collapsing anything: the OS resolves the path itself (spec 003 FR-320). */
function rawJoin(base: string, p: string, pm: PathCheckOptions['flavor'] & object): string {
  // Windows: a path with no drive (`\tmp\a`, `C:a`) belongs to the drive or folder of `base`; the OS reads it as text, so resolving it here loses nothing
  if (pm.sep === '\\' && !/^[\\/]{2}/.test(p) && (/^[\\/]/.test(p) || /^[A-Za-z]:(?![\\/])/.test(p))) return pm.resolve(base, p);
  return pm.isAbsolute(p) ? p : base.replace(/[\\/]+$/, '') + pm.sep + p;
}

const codeOf = (e: unknown): string | undefined => (e as NodeJS.ErrnoException | undefined)?.code;
const isMissing = (e: unknown): boolean => codeOf(e) === 'ENOENT' || codeOf(e) === 'ENOTDIR';

/**
 * Real path of `p`, or `undefined` when it cannot be resolved (the caller counts that as outside, fail closed; spec 003 FR-320).
 * Only a missing tail under a resolved folder stays inside; anything else that cannot be resolved is `undefined`.
 */
function realOrNearest(p: string, o: Required<Pick<PathCheckOptions, 'flavor' | 'realpath'>>): string | undefined {
  const pm = o.flavor;
  let cur = p;
  let rest: string[] = [];
  let links = 0;
  let steps = 0;
  for (;;) {
    try {
      const real = o.realpath(cur);
      if (rest.includes('..')) return undefined; // a remaining path that would climb back is outside (spec 003 FR-320)
      return pm.resolve(real, ...rest);
    } catch (e) {
      if (!isMissing(e)) return undefined;
    }
    const up = pm.dirname(cur);
    let target: string | undefined;
    // a trailing separator makes the OS follow the link: look at the link itself (a bare root stays as it is)
    const sepEnd = pm.sep === '\\' ? /[\\/]+$/ : /\/+$/;
    const bare = cur.replace(sepEnd, '');
    const linkPath = bare === '' || /^[A-Za-z]:$/.test(bare) ? cur : bare;
    try {
      if (fs.lstatSync(linkPath).isSymbolicLink()) {
        if (++links > MAX_LINKS) return undefined;
        const t = fs.readlinkSync(linkPath);
        target = pm.isAbsolute(t) ? t : pm.dirname(linkPath).replace(sepEnd, '') + pm.sep + t;
      }
    } catch (e) {
      if (!isMissing(e)) return undefined;
    }
    if (target !== undefined) {
      cur = target;
      steps = 0;
      continue;
    }
    if (up === cur || ++steps > MAX_WALK) return undefined;
    rest = [cur.slice(up.length).replace(pm.sep === '\\' ? /^[\\/]+/ : /^\/+/, ''), ...rest];
    cur = up;
  }
}

/**
 * Is `p` inside one of `roots`? Relative paths resolve against the first root; symlinks are resolved
 * (a link inside a root that points outside counts as outside). A missing or empty path, or one whose real location cannot be resolved, is outside.
 */
export function isInsideRoots(p: string | undefined, roots: readonly string[], opts: PathCheckOptions = {}): boolean {
  if (!p || !roots.length) return false;
  const flavor = opts.flavor ?? path;
  // Native, not the JS `fs.realpathSync`: it keeps Windows 8.3 short names (`RUNNER~1`), while the roots built elsewhere (`addkey`, `memoryops`, Codex, `main`) are the long form (spec 003 FR-319). The path and every root go through this one function.
  const realpath = opts.realpath ?? brokerRealpath;
  const ci = opts.caseInsensitive ?? process.platform === 'win32';
  const o = { flavor, realpath };
  const norm = (x: string): string => (ci ? x.toLowerCase() : x);
  const real = realOrNearest(rawJoin(flavor.resolve(roots[0]), p, flavor), o);
  if (real === undefined) return false;
  const target = norm(real);
  return roots.some((r) => {
    const resolved = realOrNearest(rawJoin(flavor.resolve('.'), r, flavor), o);
    if (resolved === undefined) return false;
    const root = norm(resolved);
    const rel = flavor.relative(root, target);
    return rel === '' || (rel !== '..' && !rel.startsWith('..' + flavor.sep) && !flavor.isAbsolute(rel));
  });
}

export type BrokerEvent =
  /** A request is waiting for the user (card goes to "Waiting for you"). */
  | { type: 'pending'; permission: PermissionInfo }
  /** Denied by the read-only policy. */
  | { type: 'denied-policy'; permission: PermissionInfo }
  /** A request got its final answer (user, session grant, or the session was stopped). */
  | { type: 'resolved'; permission: PermissionInfo }
  /** Allow all approved a non-read request without asking (spec 052 FR-071): for the local activity log only, never a chat card. */
  | { type: 'auto'; permission: PermissionInfo }
  | { type: 'grants'; grants: SessionGrant[] };

export type BrokerMode = 'read-only' | 'ask' | 'allow';

/** The permission mode to start with: `permissionMode` wins (unknown = read-only, constitution III), else the old booleans. */
export function startModeOf(o: Pick<StartOptions, 'permissionMode' | 'allow' | 'ask'>): BrokerMode {
  const m = o.permissionMode as unknown;
  if (m !== undefined && m !== null) return m === 'allow' || m === 'ask' || m === 'read-only' ? m : 'read-only';
  return o.allow ? 'allow' : o.ask ? 'ask' : 'read-only';
}

export interface BrokerOptions {
  /** Initial mode (`allow`/`ask` flags are kept for older callers); it can be changed at any time with `setMode`. */
  mode?: BrokerMode;
  allow?: boolean;
  ask?: boolean;
  emit: (e: BrokerEvent) => void;
  /**
   * Folders this session may read freely (cwd + workspace folders). When set, `read` requests for paths outside them are
   * asked (Ask) or denied (Read-only); Allow all approves everything. When unset, reads are not path-checked (unit tests, other callers).
   */
  roots?: string[];
  /** Test hooks for the path check. */
  pathCheck?: PathCheckOptions;
  /** Spec 065 FR-001: awaited (at most 2 s, errors ignored) just before an approved `write` goes ahead, with the paths it writes. */
  beforeWrite?: (paths: string[]) => Promise<void>;
  /** Spec 069 FR-063: MCP tools turned off in Durbar (from `mcpToolBlockList`); a request for one is refused in every mode. */
  blockedTools?: () => ReadonlySet<string>;
}

/** Claude Code's wire name for a server: characters outside [A-Za-z0-9_-] become `_` (`mcp__<server>__<tool>`). */
export const claudeServerPart = (server: string): string => server.replace(/[^A-Za-z0-9_-]/g, '_');

/**
 * Spec 069 FR-063: the keys a request for a turned-off tool can match: `<server>/<tool>` (split names), Claude Code's
 * `mcp__<server>__<tool>` and Copilot's wire name `<server>-<tool>` (when a request carries only the tool's full name).
 */
export function mcpToolBlockList(off: Readonly<Record<string, readonly string[]>> | undefined): ReadonlySet<string> {
  const out = new Set<string>();
  for (const [server, tools] of Object.entries(off ?? {}))
    for (const t of tools ?? []) {
      if (typeof t !== 'string' || !t) continue;
      out.add(`${server}/${t}`);
      out.add(`mcp__${claudeServerPart(server)}__${t}`);
      out.add(`${server}-${t}`);
    }
  return out;
}

function blockedMcp(req: PermissionLike, set: ReadonlySet<string> | undefined): { server?: string; tool: string } | undefined {
  if (!set || !set.size || String(req.kind) !== 'mcp') return undefined;
  const tool = typeof req.toolName === 'string' ? req.toolName : '';
  const server = typeof req.serverName === 'string' ? req.serverName : undefined;
  if (server && tool && set.has(`${server}/${tool}`)) return { server, tool };
  if (tool && set.has(tool)) return { server, tool };
  return undefined;
}

/** Spec 003 FR-102: the key of a grant to revoke, from a page: a non-empty string of at most 512 characters, else undefined (ignored). */
export const GRANT_KEY_MAX = 512;
/** Spec 003 FR-101: how many calls the broker remembers per session (oldest dropped first) and most keys it remembers for one call (a call with more is not remembered). */
export const CALLS_MAX = 200;
export const CALL_KEYS_MAX = 500;
/** Spec 003 FR-101: the main-process side of Undo by call id (pure, testable): a known agent id and a clean call id, else -1 (nothing happened). Returns what the broker returns: the rules of that call still live (0 = all gone) or -1 (call unknown). */
export function revokeCallFor(has: (id: string) => boolean, revokeCall: (id: string, callId: string) => number, id: unknown, callId: unknown): number {
  const c = cleanGrantKey(callId);
  if (typeof id !== 'string' || c === undefined || !has(id)) return -1;
  return revokeCall(id, c);
}
/**
 * Spec 003 FR-102: the main-process side of the revoke IPC, pure so it can be tested: a known agent id (a string) and a clean key,
 * else nothing happens. The broker then removes only a rule it holds.
 */
export function revokeGrantFor(has: (id: string) => boolean, revoke: (id: string, key: string) => void, id: unknown, key: unknown): boolean {
  const k = cleanGrantKey(key);
  if (typeof id !== 'string' || k === undefined || !has(id)) return false;
  revoke(id, k);
  return true;
}
export function cleanGrantKey(key: unknown): string | undefined {
  return typeof key === 'string' && key.length > 0 && key.length <= GRANT_KEY_MAX ? key : undefined;
}

export const WRITE_GUARD_MS = 2000;
/** Spec 065: most files of one write the undo guard copies (a Codex change can name more; its card says so, spec 052 FR-172). */
export const WRITE_GUARD_MAX_PATHS = 200;

type Answer = { approve: boolean; remember: boolean; broad: boolean; via: 'user' | 'stopped' };

interface Pending {
  info: PermissionInfo;
  resolve: (d: Answer) => void;
}

export class PermissionBroker {
  private seq = 0;
  private grants = new Map<string, SessionGrant>();
  /** Spec 003 FR-101: per tool call (request id), every grant key that allowed it, so Undo can remove them all by call id. Insertion order = age: oldest evicted first. */
  private callKeys = new Map<string, { k: string; g: number }[]>();
  /** Which grant a key names now: a number that changes each time the rule is created again, so Undo on an old card cannot remove a rule granted later under the same key. */
  private grantGen = new Map<string, number>();
  private genCounter = 0;
  private pending = new Map<string, Pending>();
  private stopped = false;
  private mode: BrokerMode;
  /** Files the user attached in this session: reading them is the user's own request. */
  private extraRoots: string[] = [];
  /** Spec 116 FR-020: the office memory folder, read-only: reads inside it are allowed with the reason `in-memory`; never consulted for a write. */
  private memoryRoots: string[] = [];
  constructor(private readonly opts: BrokerOptions) {
    this.mode = opts.mode ?? (opts.allow ? 'allow' : opts.ask ? 'ask' : 'read-only');
  }

  /** The user attached these files to a message: the runtime may read them even when they are outside the roots. */
  allowReadPaths(paths: readonly string[], reason: 'attachment' | 'in-memory' = 'attachment'): void {
    const list = reason === 'in-memory' ? this.memoryRoots : this.extraRoots;
    for (const p of paths) {
      if (typeof p !== 'string' || !p) continue;
      if (reason === 'in-memory' && !path.isAbsolute(p) && !path.win32.isAbsolute(p)) continue; // a memory root is a real, absolute path
      if (!list.includes(p)) list.push(p);
    }
  }

  /** The memory read roots this broker accepted (absolute, deduped); Claude Code's hook reads the same list. */
  memoryReadRoots(): string[] {
    return [...this.memoryRoots];
  }

  /** Spec 003 FR-099: why a read that needs no question was allowed, from what the broker itself checked (undefined = nothing to claim). */
  private readReason(req: PermissionLike): AllowedBy | undefined {
    if (this.mode === 'allow') return { kind: 'allow-all' };
    const roots = this.opts.roots;
    if (roots && roots.length && isInsideRoots(req.path, roots, this.opts.pathCheck)) return { kind: 'in-folder' };
    if (this.extraRoots.length && isInsideRoots(req.path, this.extraRoots, this.opts.pathCheck)) return { kind: 'attachment' };
    if (this.memoryRoots.length && isInsideRoots(req.path, this.memoryRoots, this.opts.pathCheck)) return { kind: 'in-memory' };
    return undefined;
  }

  private readIsOutside(req: PermissionLike): boolean {
    const roots = this.opts.roots;
    if (!roots || !roots.length) return false;
    return !isInsideRoots(req.path, [...roots, ...this.extraRoots, ...this.memoryRoots], this.opts.pathCheck);
  }

  getMode(): BrokerMode {
    return this.mode;
  }

  /** Applies to the next request; requests already pending stay pending (see `approvePending` / `denyPending`). */
  setMode(mode: BrokerMode): void {
    this.mode = mode;
  }

  pendingCount(): number {
    return this.pending.size;
  }

  /** "Approve now" after switching to Allow all: answer every pending request with approve-once (nothing is remembered). */
  approvePending(): number {
    const all = [...this.pending.values()];
    for (const p of all) p.resolve({ approve: true, remember: false, broad: false, via: 'user' });
    return all.length;
  }

  /** Deny every pending request as the user's decision (e.g. after switching to Read-only). */
  denyPendingByUser(): number {
    const all = [...this.pending.values()];
    for (const p of all) p.resolve({ approve: false, remember: false, broad: false, via: 'user' });
    return all.length;
  }

  /** Forget every "Approve for this session" grant. */
  clearGrants(): void {
    if (!this.grants.size) return;
    this.grants.clear();
    this.opts.emit({ type: 'grants', grants: [] });
  }

  listGrants(): SessionGrant[] {
    return [...this.grants.values()];
  }

  /** Spec 065 FR-001: let the write guard keep a copy before an approved write (bounded; a slow or failing guard never blocks it). */
  private async approveWrite(req: PermissionLike): Promise<Decision> {
    const guard = this.opts.beforeWrite;
    if (guard && String(req.kind) === 'write') {
      const paths = (req.paths?.length ? req.paths : [req.fileName ?? req.path]).filter((p): p is string => typeof p === 'string' && !!p).slice(0, WRITE_GUARD_MAX_PATHS);
      if (paths.length) {
        let timer: ReturnType<typeof setTimeout> | undefined;
        await Promise.race([guard(paths).catch(() => undefined), new Promise<void>((r) => { timer = setTimeout(r, WRITE_GUARD_MS); })]);
        if (timer) clearTimeout(timer);
      }
    }
    return { kind: 'approve-once' };
  }

  async request(req: PermissionLike, now: () => number = Date.now): Promise<Decision> {
    const kind = String(req.kind);
    const summary = summarize(req);
    const requestId = String(req.toolCallId ?? `${kind}-${now()}-${++this.seq}`); // T026: two requests in the same millisecond get different ids
    const off = blockedMcp(req, this.opts.blockedTools?.());
    if (off) {
      const what = off.server ? `${off.server} › ${off.tool}` : off.tool;
      this.opts.emit({ type: 'denied-policy', permission: { requestId, kind, summary, state: 'denied' } });
      return { kind: 'reject', feedback: `This tool is turned off in Agent Durbar (${what}). Do not retry it.` };
    }
    const outsideRead = kind === 'read' && this.mode !== 'allow' && this.readIsOutside(req);
    if (kind === 'read' && !outsideRead) {
      // spec 003 FR-099: a quiet note for the tool card's tag (no card, no log row). Only a reason Durbar really checked: Allow all;
      // else a path inside the session's own roots; else a file the user attached. With no roots nothing was checked: no tag.
      const by = this.readReason(req);
      if (by) this.opts.emit({ type: 'auto', permission: { requestId, kind, summary, state: 'approved', via: 'quiet', allowedBy: by } });
      return { kind: 'approve-once' };
    }
    if (this.mode === 'allow') {
      this.opts.emit({ type: 'auto', permission: { requestId, kind, summary, state: 'approved', via: 'policy', allowedBy: { kind: 'allow-all' } } });
      return this.approveWrite(req);
    }
    const scope = grantScope(req, this.opts.pathCheck?.flavor);
    const base = {
      requestId,
      kind,
      summary,
      scopeKey: scope.key,
      scopeLabel: scope.label,
      ...(scope.broad ? { broadScopeKey: scope.broad.key, broadScopeLabel: scope.broad.label } : {}),
    };
    if (this.stopped) return { kind: 'reject', feedback: 'Session was stopped in Agent Durbar.' };
    if (this.mode !== 'ask') {
      const permission: PermissionInfo = { ...base, state: 'denied' };
      this.opts.emit({ type: 'denied-policy', permission });
      return {
        kind: 'reject',
        feedback: outsideRead
          ? "Agent Durbar is in read-only mode and this path is outside the session's folders: the read was denied. Do not retry it."
          : 'Agent Durbar is in read-only mode: this action was denied. Do not retry it.',
      };
    }
    // every rule that allowed it: a write in several folders needs one rule per folder, and undoing only one would leave the rest approving
    const hits = scope.folders ? scope.folders.map((x) => this.grants.get(x.key)) : [this.grants.get(scope.key) ?? (scope.broad ? this.grants.get(scope.broad.key) : undefined)];
    if (hits.length && hits.every((h) => h !== undefined)) {
      const keys = (hits as SessionGrant[]).map((h) => h.key);
      const tooMany = keys.length > CALL_KEYS_MAX;
      this.rememberCall(requestId, keys);
      const label = scope.folders ? scope.label : (hits[0] as SessionGrant).label;
      this.opts.emit({ type: 'resolved', permission: { ...base, state: 'approved', via: 'session', allowedBy: { kind: 'session-grant', key: keys[0], label, keys: keys.slice(0, ALLOWED_BY_KEYS_MAX), ...(tooMany ? { noUndo: true } : {}), ...(keys.length > ALLOWED_BY_KEYS_MAX ? { more: keys.length - ALLOWED_BY_KEYS_MAX } : {}) } } });
      return this.approveWrite(req);
    }
    // spec 003 FR-124: only now, where Ask first would show a card, may the app's reviewer approve, once: nothing is remembered, the write
    // guard still runs, and a read outside the session's folders always gets its card (C5)
    if (req.appReview === 'approve' && !outsideRead) {
      this.opts.emit({ type: 'auto', permission: { requestId, kind, summary, state: 'approved', via: 'app-review', allowedBy: { kind: 'app', source: 'classifier' } } });
      const d = await this.approveWrite(req);
      return d.kind === 'approve-once' ? { kind: 'approve-once', by: 'app-review' } : d;
    }
    const review = REVIEW_NOTES.has(req.appReviewNote) ? { review: req.appReviewNote } : {};
    const info: PermissionInfo = { ...base, state: 'pending', ...(typeof req.diff === 'string' && req.diff ? { diff: req.diff } : {}), ...(typeof req.sandboxNote === 'string' && req.sandboxNote ? { sandboxNote: req.sandboxNote.slice(0, 300) } : {}), ...review }; // spec 052 FR-063: the diff rides on the pending request only; spec 087 FR-021: so does the sandbox line; spec 003 FR-130: so does the reviewer's closed word
    this.opts.emit({ type: 'pending', permission: info });
    const r = await new Promise<Answer>((resolve) => this.pending.set(requestId, { info, resolve }));
    this.pending.delete(requestId);
    if (r.approve && r.remember && !this.stopped) {
      const gs = r.broad && scope.broad ? [scope.broad] : scope.folders ?? [scope];
      for (const g of gs) {
        if (!this.grants.has(g.key)) this.grantGen.set(g.key, ++this.genCounter);
        this.grants.set(g.key, { key: g.key, kind, label: g.label });
      }
      this.opts.emit({ type: 'grants', grants: this.listGrants() });
    }
    this.opts.emit({ type: 'resolved', permission: { ...base, state: r.approve ? 'approved' : 'denied', via: r.via, remembered: r.approve && r.remember ? true : undefined } });
    return r.approve ? this.approveWrite(req) : { kind: 'reject', feedback: r.via === 'stopped' ? 'Session was stopped in Agent Durbar.' : 'Denied by user in Agent Durbar.' };
  }

  /**
   * Answer a pending request. `remember` = "Approve for this session" (ignored when denying).
   * `broad` = remember the wider "any arguments of this command" scope instead of the exact command (only when the request offered one).
   */
  resolve(requestId: string, approve: boolean, remember = false, broad = false): boolean {
    const p = this.pending.get(requestId);
    if (!p) return false;
    p.resolve({ approve, remember: approve && remember, broad: approve && remember && broad && !!p.info.broadScopeKey, via: 'user' });
    return true;
  }

  private rememberCall(callId: string, keys: string[]): void {
    this.callKeys.delete(callId);
    if (keys.length > CALL_KEYS_MAX) return; // too many to remember: Undo for this call is honest about not knowing it
    this.callKeys.set(callId, keys.map((k) => ({ k, g: this.grantGen.get(k) ?? 0 })));
    while (this.callKeys.size > CALLS_MAX) this.callKeys.delete(this.callKeys.keys().next().value as string);
  }

  /**
   * Spec 003 FR-101: remove every rule that allowed one tool call. Returns how many of that call's rules are still live afterwards
   * (0 = all gone) or -1 when this broker does not know the call (never seen, forgotten, or too large): nothing is removed then.
   */
  revokeCall(callId: string): number {
    const c = cleanGrantKey(callId);
    const ks = c === undefined ? undefined : this.callKeys.get(c);
    if (!ks) return -1;
    let changed = false;
    const same = (x: { k: string; g: number }): boolean => this.grants.has(x.k) && this.grantGen.get(x.k) === x.g; // the very rule that allowed the call, not one granted again later
    for (const x of ks) if (same(x) && this.grants.delete(x.k)) changed = true;
    if (changed) this.opts.emit({ type: 'grants', grants: this.listGrants() });
    return ks.filter((x) => this.grants.has(x.k)).length; // a key live in any generation counts: a newer rule for the same thing is still active (the window says so, never "removed")
  }

  revoke(key: string): boolean {
    const k = cleanGrantKey(key);
    const had = k !== undefined && this.grants.delete(k);
    if (had) this.opts.emit({ type: 'grants', grants: this.listGrants() });
    return had;
  }

  /** Turn interrupted (Stop): deny what is pending so nothing waits forever; the session and its grants stay. */
  denyPending(): void {
    for (const p of [...this.pending.values()]) p.resolve({ approve: false, remember: false, broad: false, via: 'stopped' });
  }

  /** Session ended: deny everything pending cleanly and forget all grants. */
  stop(): void {
    this.stopped = true;
    for (const p of [...this.pending.values()]) p.resolve({ approve: false, remember: false, broad: false, via: 'stopped' });
    if (this.grants.size) {
      this.grants.clear();
      this.callKeys.clear();
      this.grantGen.clear();
      this.opts.emit({ type: 'grants', grants: [] });
    }
  }
}
