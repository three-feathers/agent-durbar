/**
 * What an adapter can do, as plain data (spec 012 FR-009, FR-026). Types only: no SDK, no I/O.
 * Each optional member of `AgentAdapter` is present exactly when its flag here says so (FR-027).
 */

import type { AgentAdapter } from './types';

export type PermissionMode = 'read-only' | 'ask' | 'allow';

export interface AdapterCapabilities {
  /** `interrupt()` stops the running turn and keeps the session. */
  readonly interrupt: boolean;
  /** An earlier session can be resumed by the vendor's session id. */
  readonly resume: boolean;
  /** A resumed session loads only the MCP servers it is given at that start, never one the app saved with the session. Absent: not known (spec 120, review of PR 2424). */
  readonly resumeLoadsOnlyGivenMcp?: boolean;
  readonly images: boolean;
  /** `listModelOptions()` exists. */
  readonly models: boolean;
  readonly effort: boolean;
  /** The permission modes the adapter can enforce. */
  readonly permissionModes: readonly PermissionMode[];
  /** How a mode change reaches a running session (`setPermMode()` exists unless `none`). */
  readonly permModeSwitch: 'live' | 'next-message' | 'none';
  /** Which usage figures the adapter reports. `costUsd` is the vendor's estimate, never a bill. */
  readonly usage: Readonly<{ tokens: boolean; costUsd: boolean; nanoAiu: boolean }>;
  readonly context: boolean;
  /** `setCap()` and `resolveLimit()` exist. */
  readonly caps: boolean;
  /** The unit of the cap and its limit events: AI credits (the default) or the vendor's dollar estimate (spec 012 FR-150). */
  readonly capUnit?: 'aiu' | 'usd';
  readonly helpers: boolean;
  /** `listPreviousSessions()` and `history()` exist. */
  readonly history: boolean;
  /** Spec 059 FR-180: `listPreviousSessions()` may be asked at startup, to title the restored "Not started" desks: it starts no process of its own per call (no prompt, no credits); missing = false (not asked then). */
  readonly listAtStart?: boolean;
  readonly mcpStatus: boolean;
  /** `setMcpEnabled()` exists. */
  readonly mcpToggle: boolean;
  /** Spec 058 FR-010: when this agent app starts a session's MCP servers: with the session, or with the next message (Claude launches its CLI then). Missing = not said. */
  readonly mcpStart?: 'session' | 'next-message';
  /** Spec 058 FR-010: when `setMcpEnabled()` takes effect in a running session. Missing = not said. */
  readonly mcpToggleApplies?: 'live' | 'next-message';
  /** Spec 058 FR-012: `restartMcpServer()` exists: one server of a running session can be restarted on its own; missing = false. */
  readonly mcpRestart?: boolean;
  /** Spec 069 FR-031: `listMcpTools()` exists: the tools of one server of a running session can be listed; missing = false. */
  readonly mcpTools?: boolean;
  /** Spec 100 FR-001: `mcpContext()` exists and how its figures come: the agent app's own, or estimated from the tool definitions; missing = no figures. */
  readonly mcpContext?: 'reported' | 'estimated';
  /** Spec 069 FR-062/FR-064: the adapter passes `StartOptions.disabledMcpTools` to its agent app's own filter; missing = single tools cannot be turned off. */
  readonly mcpToolFilter?: boolean;
  /** Spec 058 FR-064: `startMcpSignIn()` (and `cancelMcpSignIn()`) exist: the agent app's own sign-in for an MCP server can be started; missing = false. */
  readonly mcpSignIn?: boolean;
  /** Spec 058 FR-068: plain text for signing in from a terminal when the in-app sign-in cannot run; `{name}` stands for the server name. Missing = a generic line. */
  readonly mcpSignInSteps?: string;
  /** Spec 058 FR-180: one plain sentence under a row that offers Sign in, saying how far this app's sign-in was checked. Missing = none. */
  readonly mcpSignInNote?: string;
  /**
   * Spec 058 FR-176/FR-181 (Q21 A): after a sign-in finished outside Agent Durbar (a terminal, or a browser step after Cancel), **Restart** on
   * the row makes the running session pick it up, so a row that needs a sign-in keeps its Restart. Only with `mcpRestart`; missing = false.
   */
  readonly mcpSignInRestart?: boolean;
  /**
   * Spec 058 FR-164: `startMcpSignIn(id, name, { again: true })` makes the agent app forget the server's stored sign-in and run a new
   * one through its own flow (Copilot `forceReauth`), so the agent app writes the sign-in again itself. Only with `mcpSignIn`; missing = false.
   */
  readonly mcpSignInAgain?: boolean;
  /** `sessionStats()` exists: the agent app's own totals for the session (files, lines, cost; spec 085 FR-010); missing = false. */
  readonly sessionStats?: boolean;

  /**
   * Spec 058 FR-207: main may call `restartMcpServer(id, name, { auto: true })` by itself, before a message after a quiet hour, so the
   * agent app renews a remote server's sign-in with its own stored refresh token. Only with `mcpRestart`; missing = false (Codex, the
   * Claude SDK transport: no automatic reconnect).
   */
  readonly mcpSignInReconnect?: boolean;
  /**
   * Spec 058 FR-218 (2026-11-05): after a failed call (or a report that turns `needs-auth` after `connected`), main reconnects that remote
   * MCP server once, at once and also in the middle of a turn, with the same reconnect, and sends the agent one short automatic note when it
   * worked. No timer. Only with `mcpSignInReconnect`; missing = false (Claude Code refreshes on a 401 by itself,
   * Codex refreshes when a thread starts).
   */
  readonly mcpBackgroundRenew?: boolean;
  /** `handoffSummary()` exists (spec 030 FR-034); missing = false. */
  readonly handoff?: boolean;
  /** `generateText()` exists: one prompt, no tools, no session kept (spec 040 FR-015); missing = false. */
  readonly oneShot?: boolean;
  /** Spec 096 FR-001: `generateImage()` exists: one prompt makes one picture in an empty temp folder; missing = false. Codex stays off until probes P2 and P8 (T030). */
  readonly imageGen?: boolean;
  /** `setRemote()` exists: the session can be followed and steered from the vendor's web or mobile app (spec 054 FR-001); missing = false. */
  readonly remote?: boolean;
  /**
   * `renameSession()` exists (spec 059 FR-007); missing = none. `'any'`: the call renames the session now, open or stored.
   * `'next-turn'`: the call remembers the name and the adapter applies it the next time it starts that session's CLI.
   */
  readonly renameSession?: 'any' | 'next-turn';
  /** Spec 066: plan first: the app's own plan mode (nothing runs while planning), answered with `resolvePlan`; missing = false. */
  readonly planMode?: boolean;
  /** Spec 011 FR-081: `accountQuota()` exists: a free, read-only call reports the account's limits; missing = false (they read "not reported"). */
  readonly accountQuota?: boolean;
  /** `deleteSession()` exists: one earlier session can be removed through the vendor's own API, never by deleting files (spec 006 FR-028); missing = false. */
  readonly deleteSession?: boolean;
  /** Spec 054 FR-060: the service a session is controlled from when `remote` is on: its name, the only host its links may use, and its phone app. */
  readonly remoteService?: Readonly<{ name: string; host: string; mobile: string }>;
  /** Spec 087: the adapter reports its app's OS sandbox (`SandboxState` in `sandbox` events) and `sandboxHost()` exists; `continueWithoutSandbox()` only with it (Codex has none: it fails closed); missing = false. */
  readonly osSandbox?: boolean;
  /** Spec 030 FR-040: how `setModel` behaves: `verified` = checked on a real account (else the UI says it is not), `contextTier` = a long-context tier can be chosen. Missing = not verified, tier offered (the Copilot default before this field). */
  readonly modelSwitch?: Readonly<{ verified: boolean; contextTier: boolean }>;
  /**
   * Spec 099 FR-001: `setAutopilot()` exists: the app can keep going on its own goal loop under Allow all. Missing = no Autopilot, never offered.
   * `capUnit` is the unit of the optional spend cap (`null`: none possible); `attachments`: the Autopilot send takes attachments (D10);
   * `planApproval`: the plan card may offer Autopilot (FR-060); `verified`: true only after a real run is recorded in the spec.
   */
  /**
   * Spec 003 FR-121: `setAssisted()` exists: in Ask first the app's own reviewer may recommend approving a request, which Durbar's broker
   * then approves once (FR-124). Missing = never offered. `verified`: true only after the real check (T056) is recorded; until then a real
   * session does not show the switch (C8), the simulator does.
   */
  readonly assistedApproval?: Readonly<{ verified: boolean }>;
  readonly autopilot?: Readonly<{ capUnit: 'aiu' | 'usd' | 'tokens' | null; attachments: boolean; planApproval: boolean; verified: boolean; /** The app's smallest spend cap, in `capUnit`: a lower one is raised to it, and the window says so (the app's own fact, not main's or the window's). */ capMin?: number }>;
}

/** Where an adapter stands on this machine (spec 012 FR-030). `unknown` also covers a detect that failed. */
export type AdapterState = 'ready' | 'not-installed' | 'too-old' | 'not-signed-in' | 'unknown';

export interface DetectResult {
  state: AdapterState;
  version?: string;
  hint?: string;
  /** Spec 060 FR-003: where the app was found, safe to show: `~/…` under the home folder, otherwise only the file name. */
  where?: string;
}

/** Static description of an adapter plus a factory; creating the adapter is lazy (FR-031). */
export interface AdapterDescriptor {
  readonly id: string;
  readonly displayName: string;
  readonly installHint?: string;
  readonly capabilities: AdapterCapabilities;
  create(): AgentAdapter;
}
