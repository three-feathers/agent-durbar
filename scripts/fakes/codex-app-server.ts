/**
 * Scripted, in-memory fake of `codex app-server` (spec 012 FR-098, T043a). No process, no network, no Codex: a fake `RpcChild`
 * handed to the adapter through its injected `spawn`, so it behaves the same on Windows, macOS and Linux. It speaks
 * line-delimited JSON-RPC like the server described in research.md, and records every spawn, request and reply so tests can
 * assert what the adapter sent. Fixtures replayed through it are SYNTHETIC (`scripts/fixtures/codex/`); nothing here claims to be recorded.
 */
import { EventEmitter } from 'events';
import * as fs from 'fs';
import * as path from 'path';
import type { RpcChild, SpawnFn, SpawnOptions } from '../../src/adapters/codexRpc';

type Json = Record<string, unknown>;

/**
 * Spec 096 FR-070 (T032): what a turn does with the thread's `cwd` when the image tool is faked. `sheet` writes a fixture sheet as `sheet.png`;
 * the others are the bad cases of FR-020: `none` writes nothing, `two-files` adds a second picture, `other-name` writes only under another
 * name, `symlink` makes `sheet.png` a link to a file outside the folder, `text` is a text file named `sheet.png`, `oversize` is one byte over the
 * 20 MB cap (sparse), and `hang` writes nothing and never ends the turn until `turn/interrupt` or the child is closed.
 * `[KNOWN GAP]` no image `item/*` notification is sent: its real shape is probe P1, not yet run, so nothing here claims to be recorded.
 */
export type FakeImageMode = 'sheet' | 'none' | 'two-files' | 'other-name' | 'symlink' | 'hardlink' | 'text' | 'oversize' | 'hang';
const IMAGE_OVER_CAP = 20 * 1024 * 1024 + 1;
/** The fixture sheet (a plain-JS helper, shared with the encoder driver, which has no compiled scripts to load). */
// eslint-disable-next-line @typescript-eslint/no-require-imports
const pngSheet = (kind: string): Buffer => (require(path.join(__dirname, '..', '..', '..', 'scripts', 'fakes', 'png-sheet.js')) as { sheetPng(k: string, side?: number): Buffer }).sheetPng(kind, 512);
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);

export interface FakeCodexOptions {
  /** `ok` (default); `error`: answer `initialize` with an error; `refuse-experimental`: error only when `capabilities.experimentalApi` is sent; `no-answer`: never answer. */
  initialize?: 'ok' | 'error' | 'refuse-experimental' | 'no-answer';
  /** Answer `thread/start` with an error when it carries `permissions` (what an old Codex or Windows without the elevated sandbox does). */
  refusePermissions?: boolean;
  /** Fixture notifications replayed on every `turn/start` (a `thread/started` for the main thread is dropped: `thread/start` already sent one). */
  turnScript?: Array<{ method: string; params?: unknown }>;
  /** Leave the turn running after the script: it ends on `turn/interrupt` or `finishTurn()`. */
  holdTurn?: boolean;
  /** Deliver the whole turn (including `turn/completed`) before the `turn/start` response, to test the ordering race. */
  completeBeforeResponse?: boolean;
  /** Text of the error `thread/start` answers with when it refuses `permissions` (default a short one). */
  threadStartError?: string;
  /** What `thread/resume` reports as `sandbox` (default `{type: 'readOnly'}`, as real Codex 0.163 does in the read-limited profile). */
  resumeSandbox?: unknown;
  /** Text of the `initialize` error. */
  initializeErrorText?: string;
  /** Withhold the `turn/start` response and the turn's notifications until `releaseTurnStart()` (the id is unknown to the adapter meanwhile). */
  holdTurnStart?: boolean;
  /** Withhold the `initialize` answer until `releaseInitialize()`. */
  holdInitialize?: boolean;
  /**
   * Spec 012 FR-156: how `account/rateLimits/read` answers: `ok` (default, a rate-limit snapshot), `unauthorized` (an auth error),
   * `network` (another error), `missing` (method not found, an older Codex).
   */
  rateLimits?: 'ok' | 'unauthorized' | 'network' | 'missing' | 'limited';
  /** Spec 011 FR-081: the whole `account/rateLimits/read` result, instead of the default snapshot. */
  rateLimitsResult?: unknown;
  /** What `getAuthStatus` reports as `authMethod` (default `chatgpt`; null = not signed in). */
  authMethod?: string | null;
  /**
   * Spec 051 FR-011: what `account/read` answers: an object is sent as the result as it is; `missing` = method not found (an older
   * Codex); `error` = another error. Default: a ChatGPT Plus account with a fake email.
   */
  account?: Record<string, unknown> | 'missing' | 'error';
  /** spec 059: answer `thread/name/set` with this error message. */
  refuseRename?: string;
  /** Spec 096 FR-070: a turn acts as the image tool in the thread's `cwd`, in this way. Unset: no file is touched, as for every other test. */
  imageMode?: FakeImageMode;
  /** Spec 096: the kind of fixture sheet `imageMode: 'sheet'` writes (`png-sheet.js`; default `transparent`), or the bytes themselves. */
  imageSheet?: string | Uint8Array;
  /** Spec 099: this Codex has goals (off: method not found, an older Codex). `goalClear` how `thread/goal/clear` answers; `goalSetError` refuses `thread/goal/set`. */
  goals?: boolean;
  goalClear?: 'ok' | 'error' | 'hang' | 'malformed';
  goalSetError?: string;
  /** Exit (no answer) when a request with this method arrives. */
  exitOn?: { method: string; code?: number | null; signal?: NodeJS.Signals | null };
}

export interface Spawned {
  file: string;
  args: string[];
  options: SpawnOptions;
  child: FakeChild;
}

export interface WireRecord {
  childIndex: number;
  /** Client-to-server request or notification. */
  method: string;
  params?: unknown;
  /** Present for requests (notifications have no id). */
  id?: unknown;
}

export interface ServerReply {
  childIndex: number;
  id: unknown;
  method: string;
  result?: unknown;
  error?: unknown;
}

/**
 * A pid no process can have: odd and above 2e9 (Windows pids are multiples of 4, Linux caps at 4194304). The default kill step runs a real
 * `taskkill /pid N /t /f` on win32, so a fake child must never carry a pid that could belong to something else (review of #769).
 */
export const fakePid = (index: number): number => 2_000_000_001 + 2 * index;

/** One fake child process. */
export class FakeChild extends EventEmitter implements RpcChild {
  pid: number | undefined;
  stdout = new EventEmitter();
  stderr = new EventEmitter();
  exited = false;
  stdinEnded = false;
  initializedSeen = false;
  initializeSeen = false;
  killed: Array<NodeJS.Signals | number | undefined> = [];
  private inBuf = '';
  constructor(readonly index: number, private readonly server: FakeCodexServer) {
    super();
    this.pid = fakePid(index);
  }
  stdin = {
    write: (data: string, cb?: (err?: Error | null) => void): boolean => {
      if (this.exited) {
        cb?.(new Error('write after exit'));
        return false;
      }
      this.inBuf += data;
      for (;;) {
        const nl = this.inBuf.indexOf('\n');
        if (nl < 0) break;
        const line = this.inBuf.slice(0, nl);
        this.inBuf = this.inBuf.slice(nl + 1);
        if (line.trim()) this.server.onLine(this, line);
      }
      cb?.(null);
      return true;
    },
    end: (): void => {
      if (this.stdinEnded) return;
      this.stdinEnded = true;
      // The real server exits when its stdin closes.
      setImmediate(() => this.exit(0, null));
    },
  };
  on(event: 'exit' | 'error', cb: (...a: never[]) => void): this {
    return super.on(event, cb as (...a: unknown[]) => void);
  }
  kill(signal?: NodeJS.Signals | number): boolean {
    this.killed.push(signal);
    if (!this.exited) setImmediate(() => this.exit(null, typeof signal === 'string' ? signal : 'SIGTERM'));
    return true;
  }
  /** Leave now. Idempotent. */
  exit(code: number | null, signal: NodeJS.Signals | null = null): void {
    if (this.exited) return;
    this.exited = true;
    this.emit('exit', code, signal);
  }
  /** A server-to-client line, exactly as given (for malformed and oversize input). */
  raw(text: string): void {
    if (!this.exited) this.stdout.emit('data', text);
  }
  send(msg: unknown): void {
    this.raw(JSON.stringify(msg) + '\n');
  }
  stderrText(text: string): void {
    if (!this.exited) this.stderr.emit('data', text);
  }
}

export class FakeCodexServer {
  opts: FakeCodexOptions;
  spawns: Spawned[] = [];
  /** Every request and notification the adapter sent, in order, across all children. */
  wire: WireRecord[] = [];
  /** Every reply the adapter gave to a server request. */
  replies: ServerReply[] = [];
  /** Threads this server knows: id to cwd. Shared by all children, like Codex's own thread store. */
  threads = new Map<string, string>();
  /** `read:` codex 0.163.0 (issue #2430): a new thread is written only at its first turn; until then only the child that started it has it. */
  private unsaved = new Map<string, FakeChild>();
  /** The thread is written, as after its first turn (for a test that resumes without sending). */
  save(tid: string): void {
    this.unsaved.delete(tid);
  }
  /** The child dies on this method, before it does anything (no RPC answer). */
  exitOn?: string;
  /** The next `thread/start` answers with this thread id. */
  nextThreadId?: string;
  /** `thread/read` answers with this RPC error. */
  readError?: string;
  /** spec 059: thread names set with `thread/name/set`, shared by all children. */
  names = new Map<string, string>();
  private nextThread = 1;
  /** Spec 030 FR-034: forked threads; a turn on one answers with one agent message (the hand-off summary). */
  private forks = new Set<string>();
  private nextTurn = 1;
  private nextServerId = 1000;
  private queue: Array<() => void> = [];
  private pumping = false;
  private waiters: Array<() => void> = [];
  private serverPending = new Map<string, { childIndex: number; method: string; resolve: (v: ServerReply) => void }>();
  /** The open turn per thread (id), if any. */
  private openTurn = new Map<string, string>();
  private held: Array<() => void> = [];
  private heldInit: Array<() => void> = [];
  private threadChild = new Map<string, FakeChild>();

  constructor(opts: FakeCodexOptions = {}) {
    this.opts = opts;
  }

  /** The `spawn` to inject into the adapter. */
  spawn: SpawnFn = (file, args, options) => {
    const child = new FakeChild(this.spawns.length, this);
    this.spawns.push({ file, args: [...args], options, child });
    return child;
  };

  get children(): FakeChild[] {
    return this.spawns.map((s) => s.child);
  }
  get live(): FakeChild[] {
    return this.children.filter((c) => !c.exited);
  }
  requests(method: string): WireRecord[] {
    return this.wire.filter((w) => w.method === method);
  }

  /** Resolves once every scripted output has been delivered. */
  flush(): Promise<void> {
    if (!this.queue.length && !this.pumping) return Promise.resolve();
    return new Promise((r) => this.waiters.push(r));
  }

  private enqueue(child: FakeChild, msg: unknown): void {
    this.queue.push(() => {
      if (!child.exited) child.send(msg);
    });
    this.pump();
  }
  private pump(): void {
    if (this.pumping) return;
    this.pumping = true;
    const step = (): void => {
      const f = this.queue.shift();
      if (!f) {
        this.pumping = false;
        const w = this.waiters.splice(0);
        for (const r of w) r();
        return;
      }
      f();
      setImmediate(step);
    };
    setImmediate(step);
  }

  private reply(child: FakeChild, id: unknown, result: unknown): void {
    child.send({ id, result });
  }
  private fail(child: FakeChild, id: unknown, code: number, message: string): void {
    child.send({ id, error: { code, message } });
  }

  onLine(child: FakeChild, line: string): void {
    let msg: unknown;
    try {
      msg = JSON.parse(line);
    } catch {
      return;
    }
    if (!isObj(msg)) return;
    const hasId = msg.id !== undefined;
    if (typeof msg.method !== 'string') {
      // A reply to a server request.
      const key = `${child.index}:${String(msg.id)}`;
      const p = this.serverPending.get(key);
      if (p) {
        this.serverPending.delete(key);
        const rec: ServerReply = { childIndex: child.index, id: msg.id, method: p.method, result: msg.result, error: msg.error };
        this.replies.push(rec);
        p.resolve(rec);
      }
      return;
    }
    const { method, params } = msg;
    this.wire.push({ childIndex: child.index, method, params, ...(hasId ? { id: msg.id } : {}) });
    if (!hasId) {
      if (method === 'initialized') child.initializedSeen = true;
      return;
    }
    const id = msg.id;
    if (this.opts.exitOn && this.opts.exitOn.method === method) return child.exit(this.opts.exitOn.code ?? 1, this.opts.exitOn.signal ?? null);
    if (method === 'initialize') {
      child.initializeSeen = true;
      const caps = isObj(params) && isObj(params.capabilities) ? params.capabilities : undefined;
      const init = this.opts.initialize ?? 'ok';
      if (init === 'no-answer') return;
      if (init === 'error' || (init === 'refuse-experimental' && caps?.experimentalApi === true)) return this.fail(child, id, -32600, this.opts.initializeErrorText ?? 'experimentalApi is not supported');
      if (this.opts.holdInitialize) return void this.heldInit.push(() => this.reply(child, id, { userAgent: 'fake-codex/0.0.0' }));
      return this.reply(child, id, { userAgent: 'fake-codex/0.0.0' });
    }
    if (!child.initializeSeen || !child.initializedSeen) return this.fail(child, id, -32002, 'Not initialized');
    if (method === this.exitOn) return void child.exit(1, null);
    switch (method) {
      case 'thread/start': {
        if (this.opts.refusePermissions && isObj(params) && params.permissions !== undefined) return this.fail(child, id, -32602, this.opts.threadStartError ?? 'permissions is not supported here');
        const bad = this.badTransport(params);
        if (bad) return this.fail(child, id, -32603, bad);
        // `read:` codex 0.163.0: a thread that may write in a folder without a trust setting makes Codex trust it and load the project's config
        if (isObj(params) && params.sandbox === 'danger-full-access' && this.untrustedMcpNames) {
          this.configMcpNames = [...(this.configMcpNames ?? []), ...this.untrustedMcpNames];
          this.untrustedMcpNames = undefined;
        }
        const tid = this.nextThreadId ?? `thr_${this.nextThread++}`;
        this.nextThreadId = undefined;
        const cwd = isObj(params) && typeof params.cwd === 'string' ? params.cwd : '';
        this.threads.set(tid, cwd);
        this.threadChild.set(tid, child);
        this.unsaved.set(tid, child);
        this.reply(child, id, { thread: { id: tid, cwd } });
        this.enqueue(child, { method: 'thread/started', params: { thread: { id: tid, cwd } } });
        return;
      }
      case 'thread/fork': {
        const src = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        if (!this.threads.has(src)) return this.fail(child, id, -32600, 'no rollout found for thread');
        const tid = `thr_${this.nextThread++}`;
        this.threads.set(tid, this.threads.get(src) as string);
        this.threadChild.set(tid, child);
        this.forks.add(tid);
        return this.reply(child, id, { thread: { id: tid, cwd: this.threads.get(tid) } });
      }
      case 'thread/list': {
        const data = [...this.threads.entries()].map(([tid, cwd], i) => ({ id: tid, cwd, preview: `Prompt ${i + 1}`, createdAt: 1792403000 + i, updatedAt: 1792403100 + i, ephemeral: false, parentThreadId: null, gitInfo: null }));
        return this.reply(child, id, { data, nextCursor: null });
      }
      case 'thread/name/set': {
        // spec 059: like Codex, an empty name and an unknown thread are refused; the stored name is shared by all children
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        const name = isObj(params) && typeof params.name === 'string' ? params.name.trim() : '';
        if (this.opts.refuseRename) return this.fail(child, id, -32600, this.opts.refuseRename);
        if (!name) return this.fail(child, id, -32600, 'thread name must not be empty');
        if (!this.threads.has(tid)) return this.fail(child, id, -32600, 'no rollout found for thread');
        this.names.set(tid, name);
        this.reply(child, id, {});
        const owner = this.threadChild.get(tid);
        if (owner && !owner.exited) this.enqueue(owner, { method: 'thread/name/updated', params: { threadId: tid, threadName: name } });
        return;
      }
      case 'thread/delete': {
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        if (!this.threads.has(tid)) return this.fail(child, id, -32600, 'no rollout found for thread');
        this.threads.delete(tid);
        this.threadChild.delete(tid);
        this.reply(child, id, {});
        this.enqueue(child, { method: 'thread/deleted', params: { threadId: tid } });
        return;
      }
      case 'config/read': {
        if (this.configReadNever) return;
        if (this.configReadFails) return this.fail(child, id, -32601, 'unknown method config/read');
        if (this.configReadAnswer !== undefined) return this.reply(child, id, this.configReadAnswer);
        // `real:` codex-cli 0.163.0: the effective config, `mcp_servers` holding the user's servers (a disabled one too); starts nothing
        const mcp_servers = Object.fromEntries((this.configMcpNames ?? []).map((n) => [n, { command: 'node' }]));
        return this.reply(child, id, { config: { mcp_servers }, origins: {} });
      }
      case 'mcpServerStatus/list': {
        // spec 069 FR-031: one server's tools when `serverName` is given (a map by tool name, as the generated schema says)
        const all: Array<Record<string, unknown>> = (this.mcpList as Array<Record<string, unknown>> | undefined) ?? [
          { name: 'echo', authStatus: 'unsupported', runtimeStatus: 'connected', tools: { echo: { name: 'echo', description: 'Echo the text back\nSecond line', inputSchema: {} }, ping: { name: 'ping', inputSchema: {} } }, resources: [], resourceTemplates: [] },
          { name: 'broken', authStatus: 'unsupported', runtimeStatus: 'failed', tools: {}, toolsError: 'tools/list failed: spawn broken-mcp ENOENT', resources: [], resourceTemplates: [] },
        ];
        if (isObj(params) && this.mcpFailFor !== undefined && params.serverName === this.mcpFailFor) return this.fail(child, id, -32000, 'boom');
        if (isObj(params) && this.mcpNeverFor !== undefined && params.serverName === this.mcpNeverFor) return; // never answers
        const want = isObj(params) && typeof params.serverName === 'string' && !this.mcpIgnoreServerName ? params.serverName : undefined;
        // spec 069 (review on #499): an app-server that pages (`mcpPageSize`, `cursor` = the next index) and may ignore `serverName`
        const list = want ? all.filter((x) => x.name === want) : this.mcpList ?? all.slice(0, 1);
        const from = isObj(params) && typeof params.cursor === 'string' ? Number(params.cursor) || 0 : 0;
        const size = this.mcpPageSize ?? list.length;
        const answer = (): void => this.reply(child, id, { data: list.slice(from, from + size), nextCursor: this.mcpStuckCursor ?? (from + size < list.length ? String(from + size) : null) });
        if (this.holdMcpList || (isObj(params) && this.mcpHoldName !== undefined && params.serverName === this.mcpHoldName)) return void this.heldMcpList.push(answer);
        return answer();
      }
      case 'model/list':
        return this.reply(child, id, { data: [
          { id: 'gpt-6-luna', model: 'gpt-6-luna', displayName: 'GPT-6-Luna', supportedReasoningEfforts: [{ reasoningEffort: 'low' }, { reasoningEffort: 'medium' }], defaultReasoningEffort: 'medium', isDefault: false, hidden: false },
          { id: 'gpt-6.1-sol', model: 'gpt-6.1-sol', displayName: 'GPT-6.1-Sol', supportedReasoningEfforts: [{ reasoningEffort: 'low' }], defaultReasoningEffort: 'low', isDefault: true, hidden: false },
        ] });
      case 'thread/read': {
        if (this.readError) return this.fail(child, id, -32603, this.readError);
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        const cwd = this.threads.get(tid);
        if (this.unsaved.has(tid) && this.unsaved.get(tid) !== child) return this.fail(child, id, -32600, `thread not loaded: ${tid}`);
        if (cwd === undefined) return this.fail(child, id, -32600, 'no rollout found for thread');
        return this.reply(child, id, { thread: { id: tid, cwd } });
      }
      case 'thread/resume': {
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        if (this.unsaved.has(tid) && this.unsaved.get(tid) !== child) return this.fail(child, id, -32600, `no rollout found for thread id ${tid}`);
        if (this.threads.get(tid) === undefined) return this.fail(child, id, -32600, 'no rollout found for thread');
        const badResume = this.badTransport(params);
        if (badResume) return this.fail(child, id, -32603, badResume);
        // like real Codex 0.163: a cwd in the request becomes the thread's folder
        if (isObj(params) && typeof params.cwd === 'string') this.threads.set(tid, params.cwd);
        const cwd = this.threads.get(tid) as string;
        this.threadChild.set(tid, child);
        return this.reply(child, id, { cwd, sandbox: this.opts.resumeSandbox ?? { type: 'readOnly', networkAccess: false }, thread: { id: tid, cwd } });
      }
      case 'turn/start': {
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        if (!this.threads.has(tid)) return this.fail(child, id, -32600, 'thread not found');
        const turnId = `turn_${this.nextTurn++}`;
        if (this.forks.has(tid)) {
          this.reply(child, id, { turn: { id: turnId, status: 'inProgress' } });
          this.enqueue(child, { method: 'turn/started', params: { threadId: tid, turn: { id: turnId, status: 'inProgress' } } });
          this.enqueue(child, { method: 'item/completed', params: { threadId: tid, turnId, item: { type: 'agentMessage', id: 'msg_fork', text: '## Goal\nFake fork summary.' } } });
          this.enqueue(child, { method: 'turn/completed', params: { threadId: tid, turn: { id: turnId, status: 'completed' } } });
          return;
        }
        this.openTurn.set(tid, turnId);
        this.unsaved.delete(tid);
        if (this.opts.imageMode) this.actAsImageTool(this.threads.get(tid) as string);
        if (this.opts.holdTurnStart) {
          this.held.push(() => {
            this.reply(child, id, { turn: { id: turnId, status: 'inProgress' } });
            this.replayTurn(child, tid, turnId);
          });
          return;
        }
        if (this.opts.completeBeforeResponse) {
          this.replayTurn(child, tid, turnId);
          this.queue.push(() => child.send({ id, result: { turn: { id: turnId, status: 'inProgress' } } }));
          this.pump();
        } else {
          this.reply(child, id, { turn: { id: turnId, status: 'inProgress' } });
          this.replayTurn(child, tid, turnId);
        }
        return;
      }
      case 'thread/goal/set': {
        if (!this.opts.goals) return this.fail(child, id, -32601, `method not found: ${method}`);
        if (this.opts.goalSetError) return this.fail(child, id, -32600, this.opts.goalSetError);
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        this.goals.add(tid);
        this.reply(child, id, { goal: this.goalOf(tid, 'active', isObj(params) ? params : {}) });
        this.goalTurn(tid); // like Codex 0.163 (`real:` T093): the goal starts its first turn with no `turn/start`
        return;
      }
      case 'thread/goal/clear': {
        if (!this.opts.goals) return this.fail(child, id, -32601, `method not found: ${method}`);
        const how = this.opts.goalClear ?? 'ok';
        if (how === 'hang') return;
        if (how === 'error') return this.fail(child, id, -32603, 'goal store unavailable');
        if (how === 'malformed') return this.reply(child, id, {});
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        const had = this.goals.delete(tid);
        this.reply(child, id, { cleared: had });
        if (had) this.enqueue(child, { method: 'thread/goal/cleared', params: { threadId: tid } });
        return;
      }
      case 'turn/interrupt': {
        const tid = isObj(params) && typeof params.threadId === 'string' ? params.threadId : '';
        this.reply(child, id, {});
        const open = this.openTurn.get(tid);
        if (open) this.completeTurn(child, tid, open, 'interrupted');
        return;
      }
      case 'account/rateLimits/read': {
        const r = this.opts.rateLimits ?? 'ok';
        if (r === 'missing') return this.fail(child, id, -32601, `method not found: ${method}`);
        if (r === 'unauthorized') return this.fail(child, id, -32603, 'failed to fetch codex rate limits: 401 Unauthorized');
        if (r === 'network') return this.fail(child, id, -32603, 'failed to fetch codex rate limits: error sending request');
        if (r === 'limited') return this.fail(child, id, -32603, 'failed to fetch codex rate limits: 429 Too Many Requests');
        if (this.opts.rateLimitsResult !== undefined) return this.reply(child, id, this.opts.rateLimitsResult);
        return this.reply(child, id, { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300, resetsAt: 1792403999 }, secondary: null } });
      }
      case 'account/read': {
        const a = this.opts.account ?? { account: { type: 'chatgpt', email: 'fake@example.invalid', planType: 'plus' }, requiresOpenaiAuth: true };
        if (a === 'missing') return this.fail(child, id, -32601, `method not found: ${method}`);
        if (a === 'error') return this.fail(child, id, -32603, 'failed to read the account');
        return this.reply(child, id, a);
      }
      case 'getAuthStatus':
        return this.reply(child, id, { authMethod: this.opts.authMethod === undefined ? 'chatgpt' : this.opts.authMethod, authToken: null, requiresOpenaiAuth: true });
      case 'thread/unsubscribe':
        return this.reply(child, id, { status: 'unsubscribed' });
      default:
        return this.fail(child, id, -32601, `method not found: ${method}`);
    }
  }

  /** Spec 099: threads with a goal; shared by all children, as a goal lives on the thread. */
  goals = new Set<string>();
  /** Spec 099: a `ThreadGoal` with every required field (`read:` Codex 0.164.0 generated schema; values made up). */
  goalOf(tid: string, status: string, o: Record<string, unknown> = {}): Record<string, unknown> {
    return { threadId: tid, objective: typeof o.objective === 'string' ? o.objective : 'fake objective', status, tokenBudget: typeof o.tokenBudget === 'number' ? o.tokenBudget : null, tokensUsed: typeof o.tokensUsed === 'number' ? o.tokensUsed : 0, timeUsedSeconds: 1, createdAt: 1792403000, updatedAt: 1792403001 };
  }
  /** Spec 099: `thread/goal/updated`, as the schema has it: `threadId`, `goal` and an optional `turnId`, with no `origin`. */
  goalUpdate(tid: string, status: string, tokensUsed?: number): void {
    this.note(tid, 'thread/goal/updated', { turnId: this.openTurn.get(tid) ?? null, goal: this.goalOf(tid, status, tokensUsed === undefined ? {} : { tokensUsed }) });
  }
  /** Spec 099: the app starts a turn on its own. Returns its id. */
  goalTurn(tid: string): string {
    const child = this.threadChild.get(tid) as FakeChild;
    const turnId = `turn_${this.nextTurn++}`;
    this.openTurn.set(tid, turnId);
    this.unsaved.delete(tid);
    this.enqueue(child, { method: 'turn/started', params: { threadId: tid, turn: { id: turnId, status: 'inProgress' } } });
    return turnId;
  }
  /** Spec 099: any notification, on the child that holds the thread. */
  note(tid: string, method: string, params: Record<string, unknown>): void {
    this.enqueue(this.threadChild.get(tid) as FakeChild, { method, params: { threadId: tid, ...params } });
  }
  /** Spec 099: the open turn of a thread ends by itself. */
  endTurn(tid: string, status = 'completed'): void {
    const open = this.openTurn.get(tid);
    if (open) this.completeTurn(this.threadChild.get(tid) as FakeChild, tid, open, status as 'completed');
  }

  private replayTurn(child: FakeChild, tid: string, turnId: string): void {
    const script = this.opts.turnScript ?? [{ method: 'turn/started', params: { threadId: 'thr_main', turn: { id: turnId, status: 'inProgress' } } }];
    let notes = script;
    // `thread/start` already announced the thread: a fixture's own first `thread/started` would be a repeat.
    if (notes[0]?.method === 'thread/started') notes = notes.slice(1);
    const swap = (v: unknown): unknown => (v === 'thr_main' ? tid : Array.isArray(v) ? v.map(swap) : isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, swap(x)])) : v);
    let completed = false;
    for (const n of notes) {
      const p = swap(n.params);
      this.enqueue(child, { method: n.method, ...(n.params === undefined ? {} : { params: p }) });
      if (n.method === 'turn/completed' && isObj(p) && p.threadId === tid) completed = true;
    }
    if (completed) this.openTurn.delete(tid);
    else if (!this.opts.holdTurn && this.opts.imageMode !== 'hang') this.completeTurn(child, tid, turnId, 'completed');
  }

  /** Files outside a thread's folder that `symlink` and `hardlink` modes made; a test removes them. */
  imageOutside: string[] = [];
  /** Spec 096 FR-070: write what `imageMode` asks into the thread's folder. A file system error (no link rights on Windows, a file system without hard links) ends in `imageError`. */
  imageError: string | undefined;
  /** The code of a refused `linkSync` in `hardlink` mode, apart from any other write error, so a test can tell a refused link (a skip only where `hardLinkSkip` allows) from a broken fake. */
  imageLinkRefused: string | undefined;
  private actAsImageTool(cwd: string): void {
    const sheet = (): Uint8Array => (typeof this.opts.imageSheet === 'object' ? this.opts.imageSheet : pngSheet(this.opts.imageSheet ?? 'transparent'));
    const file = (name: string): string => path.join(cwd, name);
    try {
      switch (this.opts.imageMode) {
        case 'sheet': fs.writeFileSync(file('sheet.png'), sheet()); break;
        case 'two-files': fs.writeFileSync(file('sheet.png'), sheet()); fs.writeFileSync(file('other.png'), sheet()); break;
        case 'other-name': fs.writeFileSync(file('picture.png'), sheet()); break;
        case 'symlink': {
          const outside = `${cwd}-outside.png`;
          fs.writeFileSync(outside, sheet());
          this.imageOutside.push(outside);
          fs.symlinkSync(outside, file('sheet.png'));
          break;
        }
        case 'hardlink': { // a second name of a file outside the folder (review of #956, round 2)
          const outside = `${cwd}-outside.png`;
          fs.writeFileSync(outside, sheet());
          this.imageOutside.push(outside);
          try { fs.linkSync(outside, file('sheet.png')); } catch (e) { this.imageLinkRefused = (e as NodeJS.ErrnoException).code ?? 'link failed'; throw e; }
          break;
        }
        case 'text': fs.writeFileSync(file('sheet.png'), 'I could not make a picture, sorry.\n'); break;
        case 'oversize': fs.writeFileSync(file('sheet.png'), sheet()); fs.truncateSync(file('sheet.png'), IMAGE_OVER_CAP); break;
        default: break; // none, hang
      }
    } catch (err) {
      this.imageError = (err as NodeJS.ErrnoException).code ?? 'write failed';
    }
  }

  private completeTurn(child: FakeChild, tid: string, turnId: string, status: 'completed' | 'interrupted'): void {
    this.openTurn.delete(tid);
    this.enqueue(child, { method: 'turn/completed', params: { threadId: tid, turn: { id: turnId, status } } });
  }

  /** Deliver what `holdTurnStart` withheld. */
  releaseTurnStart(): void {
    for (const f of this.held.splice(0)) f();
  }
  /** Deliver what `holdInitialize` withheld. */
  releaseInitialize(): void {
    for (const f of this.heldInit.splice(0)) f();
  }

  /** End a held turn normally. */
  finishTurn(tid: string): void {
    const open = this.openTurn.get(tid);
    const child = this.threadChild.get(tid);
    if (open && child) this.completeTurn(child, tid, open, 'completed');
  }

  /** Send a server-to-client request (an approval) to a child and wait for the adapter's reply. */
  serverRequest(method: string, params: unknown, child: FakeChild = this.live[this.live.length - 1]): Promise<ServerReply> {
    const id = this.nextServerId++;
    return new Promise((resolve) => {
      this.serverPending.set(`${child.index}:${id}`, { childIndex: child.index, method, resolve });
      child.send({ id, method, params });
    });
  }

  /** Tests: `mcpServerStatus/list` for this `serverName` answers an error / never answers. */
  mcpFailFor: string | undefined;
  mcpNeverFor: string | undefined;
  /** Tests: hold only this server's reply until `releaseMcpList()`; `config/read` never answers. */
  mcpHoldName: string | undefined;
  configReadNever = false;
  /** Tests: `config/read` answers an error, or this instead of the config. */
  configReadFails = false;
  configReadAnswer: Json | undefined;
  /** `real:` codex-cli 0.163.0 (offline probe): a thread whose config has an entry without a transport for a server outside the merged config is refused. */
  private badTransport(params: unknown): string | undefined {
    const cfg = isObj(params) && isObj(params.config) && isObj(params.config.mcp_servers) ? params.config.mcp_servers : {};
    const bad = Object.keys(cfg).find((n) => { const e = cfg[n] as Json; return !e.command && !e.url && !(this.configMcpNames ?? []).includes(n); });
    return bad === undefined ? undefined : `failed to load configuration: invalid transport in mcp_servers.${bad}`;
  }
  /** The server names `config/read` answers with (the user's `config.toml`). */
  configMcpNames: string[] | undefined;
  /** The servers of the project's `.codex/config.toml` while Codex has no trust setting for the folder. */
  untrustedMcpNames: string[] | undefined;
  /** What `mcpServerStatus/list` answers (default: one connected `echo`). */
  mcpList: unknown[] | undefined;
  /** Tests: hold the `mcpServerStatus/list` replies until `releaseMcpList()`. */
  holdMcpList = false;
  /** Spec 069: page `mcpServerStatus/list` this many servers at a time (unset: one page). */
  mcpPageSize: number | undefined;
  /** Spec 069: answer as if `serverName` were not supported (the whole list, paged). */
  mcpIgnoreServerName = false;
  /** Spec 069 (re-review on #499): a broken pager that always answers this `nextCursor`. */
  mcpStuckCursor: string | undefined;
  private heldMcpList: Array<() => void> = [];
  heldMcpListCount(): number { return this.heldMcpList.length; }
  releaseMcpList(): void {
    this.holdMcpList = false;
    this.mcpHoldName = undefined;
    for (const f of this.heldMcpList.splice(0)) f();
  }

  /** A notification to every live child (tests: MCP startup states, spec 012 FR-147). */
  notifyAll(method: string, params: unknown): void {
    for (const c of this.children.filter((x) => !x.exited)) this.enqueue(c, { jsonrpc: '2.0', method, params });
  }

  /** The child that serves a thread (the one that answered its `thread/start` or `thread/resume`). */
  childOfThread(tid: string): FakeChild | undefined {
    return this.threadChild.get(tid);
  }
}
