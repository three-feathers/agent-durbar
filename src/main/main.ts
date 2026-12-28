import { destroyAllViews } from './browser/views';
import { captureWithoutRoom } from './docshot';
import { registerSimScheme } from './browser/simpages';
import { FolderSetupStore } from './foldersetupstore';
import { acceptedFor, hasFolderRules, scanFolderSetupCached } from './foldersetup';
import type { FolderSetupStart } from '../shared/foldersetup';
import type { McpServerSpec } from '../shared/mcp';
import { copilotDir, copilotServerNames } from './mcpfiles'; // spec 061 FR-015: the explainer switches Copilot's own servers off
import { parseEffort } from '../shared/effort';
import { app, BrowserWindow, clipboard, dialog, Menu, powerMonitor, protocol, screen, shell } from 'electron';
import { register as registerActivityIpc } from './ipc/activity';
import { register as registerAdaptersIpc } from './ipc/adapters';
import { register as registerAgentsIpc } from './ipc/agents';
import { register as registerAppIpc } from './ipc/app';
import { register as registerBrowserIpc } from './ipc/browser';
import { noteWindowZoom } from './titledblclick';
import { register as registerCharactersIpc } from './ipc/characters';
import { register as registerAttachmentsIpc } from './ipc/attachments';
import { register as registerCheckpointsIpc } from './ipc/checkpoints';
import { register as registerWorldsIpc } from './ipc/worlds';
import { register as registerFloorsIpc } from './ipc/floors';
import { register as registerFoldersIpc } from './ipc/folders';
import { register as registerNewFolderIpc } from './ipc/newfolder';
import { register as registerFolderSetupIpc } from './ipc/foldersetupipc';
import { startHeldBy } from './updategate';
import { register as registerHarnessIpc } from './ipc/harness';
import { SETUP_NAMES } from '../shared/harnesssetup';
import type { SetupKind } from '../shared/harnesssetup';
import { register as registerModelIpc } from './ipc/model';
import { onAutoTierFailed } from './ipc/model';
import { register as registerPreviousIpc } from './ipc/previous';
import { vsUserDirsOf } from './ipc/previous';
import { restoredTitlesOp } from './restoredtitles';
import { register as registerConvSearchIpc } from './ipc/convsearch';
import { buildScope } from './convscope';
import { createReadGate, rendererScript } from './convsearch';
import type { SessionSearchApi } from './convsearch';
import { createShown } from './convshown';
import type { ShownLibs } from './convshown';
import { register as registerProfilesIpc } from './ipc/profiles';
import { createProfileFreshness } from './profilefiles';
import { register as registerSlashIpc } from './ipc/slash';
import { nativeConfirm } from './nativeconfirm';
import { register as registerNotesIpc } from './ipc/notes';
import { register as registerTeamsIpc } from './ipc/teams';
import { register as registerMemoryIpc } from './ipc/memory';
import { defaultProfileEnv } from './profilefiles';
import { memorySource, StartRoots } from './memorynote';
import { FirstMessage } from './firstmessage';
import { folderFirstSent, rulesSources, sessionTarget } from './rulessource';
import { digestKeyId, gateFirstParts, setDigestKeySource } from './firstmessage';
import { rulesStale } from './rulesstale';
import { loadDigestKey } from './digestkey';
import type { FirstSentLookup, FirstSource } from './firstmessage';
import type { RulesSourceDeps } from './rulessource';
import { NoteSentStore, fingerprint } from './notesent';
import { MemoryOps, OfficeMap, nodeMemoryCtx, collectOfficeFolders, cappedWorkspaceReader } from './memoryops';
import { memoryGitRemote, memoryGitFlags } from './memorygit';
import { pickFolder } from './pickfolder';
import { TeamsIpcOps } from './teamsipc';
import { TeamOps, pathExists, resolveTargetFrom } from './teamops';
import type { LazyMemberSpec } from './teamops';
import { TeamTemplateStore } from './teamstore';
import { RulesStore, dropOrphansAfterLoad } from './rulesstore';
import { register as registerRulesIpc } from './ipc/rules';
import { NotesOps, notesConfirmText } from './notesops';
import { NotesStore } from './notesstore';
import { NotesFile } from './notesfile';
import { register as registerQuestionsIpc } from './ipc/questions';
import { register as registerRemoteIpc } from './ipc/remote';
import { register as registerHeldMigIpc } from './ipc/heldmig';
import { HeldBeforeUpdate, discardAside, loadHeld, persistHeld } from './doormigrate';
import { register as registerSchedulesIpc } from './ipc/schedules';
import { register as registerSettingsIpc } from './ipc/settings';
import { register as registerThemesIpc } from './ipc/themes';
import { register as registerUsageIpc } from './ipc/usage';
import { register as registerToolCopyIpc } from './ipc/toolcopy';
import { createToolArgCopies } from './toolargcopy';
import { randomUUID } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { PRODUCTION_DESCRIPTORS } from '../adapters/descriptors';
import { offeredDescriptors } from '../adapters/experimental';
import { sweepMcpConfigs } from '../adapters/claude';
import { createRegistry, detectAll } from '../adapters/registry';
import { configureDevClaudeBin, detectorFor, nodeDetectEnv, setLoginPath } from '../adapters/detect';
import { missingChecker } from './mcpcmdcheck';
import { mergeLoginPath, nodeLoginPathDeps, readLoginShellPath } from './loginpath';
import { renameOp, titleSyncOf } from './sessionnames';
import { followReplacedSession, type SessionMoveDeps } from './sessionmove';
import { adapterForAdd, createRouter, previousSessionsOf } from '../adapters/router';
import { hideHeldInEvent, sessionMaskValues, setHeldSource } from './heldvalues';
import { assistedOnEvent, endSessionOp, mcpNudgeOp, restorable, scheduledSendOp, sendWithFirstMessage, startGuardOp, stopTurnOp, validMode } from './agentops';
import type { OpsDeps, StartGuardDeps } from './agentops';
import { adapterOf } from './folders';
import type { AgentAdapter, AgentEvent } from '../adapters/types';
import type { AdapterInfo } from '../shared/adapters';
import { startOptionsOf } from './startopts';
import { resolveWorkspaceCwd, codeWorkspaceFoldersFromText } from '../adapters/workspace';
import { copilotHomeDir } from '../adapters/slashcommands';
import { findAdded } from './addkey';
import { MAX_ATTACH_BYTES, MAX_ATTACH_FILES, fmtSize, kindOfFile, sweepStaleStageDirs, sweepStaleTempDirs } from '../shared/attachments';
import { ACCOUNT_TEMP_PREFIXES } from '../shared/account';
import type { AddResult, AgentInfo, PermMode, PickedFile, SessionOptions } from '../shared/api';
import { GROUND } from '../shared/floors';
import { createElicitTracker } from '../shared/elicit';
import { CheckpointStore } from './checkpoints';
import { DEFAULT_ADAPTER, FolderStore, modeForSession, restoreMode, sessionsToRestore } from './folders';
import { SummaryDays } from './summarydays';
import { AppStateStore, buildSinceAway, placeWindow, quitMessage } from './daily';
import type { SinceAway } from './daily';
import { CrashMarker, installCrashMarker, interruptedFrom } from './crashmarker';
import type { Interrupted } from './crashmarker';
import { navigationAllowed, permissionAllowed } from './hardening';
import type { ChatFileRef } from '../adapters/vscodeChat';
import { McpStore } from './mcpstore';
import { AgentStateTracker } from './mcp/agentstate';
import { hideMcpEvent, hideMcpHistory } from './mcpshown';
import { createToolArgsMasker, maskEventArgs } from './toolargsmask';
import { savedMcpOff } from './mcpsavedoff';
import { heldReaderFor, registerMcpIpc, safeStorageCodec } from './mcpipc';
import { MCP_SIGNIN_REFRESH_DEFAULT } from './mcpsigninrefresh';
import { McpCostStore } from './mcpcosts';
import { appServerUrls } from './mcpsignin';
import { tokenEntryOfCodex } from './mcptoken';
import { globalFiles } from './mcpglobal';
import { GlobalLists, sessionGlobalFor } from './mcpglobalio';
import { register as registerMcpGlobalIpc } from './ipc/mcpglobal';
import { register as registerSandboxIpc } from './ipc/sandbox';
import { requireOsSandbox } from './sandboxpolicy';
import { cleanSandboxState } from '../shared/sandbox';
import { toWindowEvent } from './sandboxops';
import { UsageStore } from './usagestore';
import { AgentTrustStore } from './agenttrust';
import { Scheduler, loadSchedules, publicDoc, saveSchedules, scheduleBusy } from './schedules';
import type { SchedulerDeps } from './schedules';
import { loopActivity, loopPrompt, loopPush, loopStillWanted, loopWaitOf, routeLoopEvent } from './loopwiring';
import { UsageTotalsStore } from './usagetotalsstore';
import { ActivityStore } from './activitystore';
import { activityAction } from './activityaction';
import { isPermissionDecision, permissionActivity } from '../shared/activity';
import type { ActivityDecision } from '../shared/activity';
import { folderKeyOf, folderNameOf } from '../shared/usagedoc';
import { agentLabel } from '../shared/toolusage';
import { autopilotTestGate, devEnv, devWarning, simIgnoredWarning } from './devhooks';
import { AUTOPILOT_WIRED } from '../adapters/autopilotHost';
import { bothGuards, createAutopilotOps, windowAdapters } from './autopilotops';
import { folderFingerprint } from './gitstatus';
import { isSimBlocked, sealChildProcess, simDetectorFor, simGuardDescriptors, simulatorCount, simulatorOn } from './simguard';
import childProcess = require('child_process');
import { initSimGuard, simRefusedChannels } from './ipcguard';
import { OrgPolicyCache } from './orgpolicy';
import { register as registerOrgPolicyIpc } from './ipc/orgpolicy';
import { register as registerSelfUpdateIpc } from './ipc/selfupdate';
import { SelfUpdater, realSelfUpdateTimer, wireSelfUpdateResume } from './selfupdate';
import { loadUpdateSource } from './updatesource';
import { updatePolicy } from './updatepolicy';
import { updateFeedGet } from './netget';
import { markSignedOut, withSignIn } from './authcheck';
import type { SignInAnswer } from './authcheck';
import { SettingsStore } from './settings';
import { appMenuTemplate, disposeOnQuit, hideOnClose, windowChrome } from './appmenu';
import { parseCapIn, parseThemeId, startCap } from '../shared/credits';
import { broadFolderKind } from '../shared/broadfolder';
import { REPO_URL, aboutPanelOptions } from '../shared/about';
import { modelControlFor } from '../shared/modelswitch';
import { redact } from '../shared/redact';
import { createDurbarLog } from './debuglog';
import { eventGate } from '../adapters/eventguard';
import { profileDir } from './profiledir';
import { simClockSetup } from './simclock';
import { debugSwitchesToRemove } from './debugguard';
import { aumidToSet } from './aumid';
import { ShownError } from '../shared/shownerror';
import { failText } from './ipcerror';
import { installUncaughtHandlers } from './uncaught';

// Spec 120 T570 (FR-444): an uncaught exception or unhandled rejection in main is logged as facts (place, class name, code), not with
// Electron's print of its message and stack; the uncaught exception still gets Electron's error box (fixed words), and the app runs on.
installUncaughtHandlers({ on: (ev, fn) => process.on(ev, fn), showErrorBox: (title, content) => dialog.showErrorBox(title, content) });

// Spec 008 FR-038: no DevTools endpoint in a packaged build. No fuse covers these switches; removing them before ready is shown to work on the packed Linux app (npm run check:fuses-launch).
for (const sw of debugSwitchesToRemove(app.isPackaged)) app.commandLine.removeSwitch(sw);

// Spec 008 FR-043: packaged Windows only, before ready and any window, so toasts and the taskbar button use the Start menu shortcut's AUMID (build.appId).
const aumid = aumidToSet(process.platform, app.isPackaged);
if (aumid) app.setAppUserModelId(aumid);

// Developer/test hooks (spec 010): ignored in packaged builds unless DURBAR_DEV=1. Read hooks only from `dev`.
const dev = devEnv(process.env, app.isPackaged);
const devNote = devWarning(process.env, app.isPackaged);
if (devNote) console.error(redact(devNote));
const simIgnored = simIgnoredWarning(process.env, app.isPackaged); // spec 010 FR-507: DURBAR_SIM set on a packaged build is a real run
if (simIgnored) console.error(redact(simIgnored));
configureDevClaudeBin(dev); // spec 012 FR-163: DURBAR_CLAUDE_BIN, dev/test only (`dev` is empty in a packaged build)
// Spec 008 FR-103: a test run's window is never treated as hidden when another window covers it (the Windows CI desktop and a shared
// X display run several drivers at once). Chromium then stops animation frames and throttles timers, so the page stopped drawing mid-check.
if (dev.DURBAR_DRIVER || dev.DURBAR_SHOT) app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');

// Cheapest routing on the logged-in account's only model ("auto"); see docs/milestone-1.md.
// Profile folder chosen in code (spec 008 FR-034): packaged `<appData>/agent-durbar`, dev `<appData>/agent-durbar-dev`.
// Dev/test: DURBAR_USER_DATA=/tmp/x wins and keeps the saved folder list (and Electron's other state) out of the real profile.
// Must stay before anything reads the userData folder and before `whenReady`.
app.setPath('userData', profileDir({ packaged: app.isPackaged, platform: process.platform, appData: app.getPath('appData'), env: process.env }));
const DEFAULT_MODEL = 'auto';
const asEffort = parseEffort; // spec 007 FR-008: the models' own effort names, `none` included
let folderSetupStore: FolderSetupStore | undefined; // spec 061
let folderStore: FolderStore | undefined;
/** spec 114 T003: general and floor rules (`durbar-rules.json`), opened beside the folder store; never under the simulator (its page answers from `simRulesApi`) */
let rulesStore: RulesStore | undefined;
/** Global settings (default credit cap, spec 011), created when the app is ready. */
let settingsStore: SettingsStore | undefined;
/** Spec 118 T010: Durbar's own update check, created with the settings store. */
let selfUpdater: SelfUpdater | undefined;
/** Global MCP servers (spec 019), created when the app is ready (needs userData and safeStorage). */
let mcpStore: McpStore | undefined;
let mcpCostStore: McpCostStore | undefined;
/** All-time tool usage (spec 020), created when the app is ready. */
let usageStore: UsageStore | undefined;
/** Credit totals per folder kept across restarts (spec 011 FR-025, issue #21). */
let usageTotalsStore: UsageTotalsStore | undefined;
/** Notes per folder (spec 083, issue 699), created when the app is ready. */
let notesOps: NotesOps | undefined;
let agentTrust: AgentTrustStore | undefined;
/** Local activity log (spec 052 FR-071): permission answers, automatic approvals, mode and limit changes. Created when the app is ready. */
let activityStore: ActivityStore | undefined;
/** Spec 052 round 8: the window's place and size and the last quit time (not settings). Created when the app is ready. */
let appState: AppStateStore | undefined;
let summaryDays: SummaryDays | undefined; // spec 085 FR-009
/** Spec 052 FR-089: what happened while the app was closed, built once at start; null after the card is dismissed. */
let sinceAway: SinceAway | null = null;
/** Spec 006 FR-038..FR-046 (#606): the running marker (never under the simulator) and the sessions the last run left mid-turn. */
let crashMarker: CrashMarker | undefined;
let interrupted: { items: Interrupted[]; missing: number } | null = null;
/** The folder (or .code-workspace file) an agent belongs to; the key of the saved folder list. */
const wsKey = (a: AgentInfo): string => a.workspaceFile ?? a.cwd;

/** Only Copilot is registered; every agent is routed to its adapter through the router (spec 012 FR-046..FR-050). Adapters are typed as the neutral interface: optional members say what each can do (spec 030 FR-017, spec 012 FR-027). */
/** Spec 010 FR-022: the simulator runs in the window only; main then never reaches a real agent app (FR-023 in ipcguard.ts, FR-024 here). */
const SIMULATOR = simulatorOn(dev);
initSimGuard(SIMULATOR); // spec 010 FR-031: ipcguard uses this decision; it runs before any register* below
registerSimScheme(protocol, SIMULATOR); // spec 080 T018: the test pages' scheme exists only under DURBAR_SIM, and must be registered before the app is ready
// spec 010 FR-030: under the simulator no child process starts at all (detection probes, git, VS Code, installs): each starter refuses and is counted
const childSeal = SIMULATOR ? sealChildProcess(childProcess as unknown as Record<string, unknown>) : undefined;
// spec 001 FR-084: simulator screenshots pin the clock (the page's), the time zone and the locale, so unchanged screens give the same pixels
const simClock = simClockSetup(dev, SIMULATOR);
Object.assign(process.env, simClock.env); // TZ=UTC, inherited by the renderer; empty without the simulator and a clock
for (const [name, value] of simClock.switches) app.commandLine.appendSwitch(name, value);
// spec 010 FR-024: under the simulator every descriptor creates an inert stand-in, never the real adapter
const registry = createRegistry(simGuardDescriptors([...PRODUCTION_DESCRIPTORS, ...offeredDescriptors(dev)], SIMULATOR)); // Copilot, then Claude Code (spec 012 FR-135); detection decides what is ready
const router = createRouter(registry);
/** Spec 010 FR-035: the shape check of every event, one instance for the run (its drop-line count is per run); spec 099 FR-082 adds Autopilot's check to it below. */
const eventShape = eventGate((line) => console.warn(redact(line)));
router.setEventGuard(eventShape); // spec 010 FR-035: every event checked before any listener; a bad one is dropped
/** Spec 076 section O (issue #602): each agent app's own organization policy, read by its adapter, cached 60 s. */
const orgPolicies = new OrgPolicyCache({ ids: () => registry.list().map((d) => d.id), adapter: (id) => (registry.has(id) ? router.instance(id) : undefined) });
/** Spec 076 FR-203: the start guard's deps; advice is shown once the session has started (a toast in the window). */
const orgGuard: StartGuardDeps = { refusal: (id, ask) => orgPolicies.refusal(id, ask), advice: (id, ask) => orgPolicies.advice(id, ask), onNote: (text, id) => toRenderer('agents:orgNote', { id, text }), held: () => allHeldValues() };
const agents = new OfficeMap<string, AgentInfo>(() => getMemoryOps()?.recheck()); // spec 116 T008: the one hook for "an office folder was added or removed"
/** Spec 069: the agent apps' own user-level MCP lists (read live; written only after the window's per-file confirmation). */
const globalLists = new GlobalLists(() => globalFiles({ CLAUDE_CONFIG_DIR: process.env.CLAUDE_CONFIG_DIR, CODEX_HOME: process.env.CODEX_HOME, ...dev }, os.homedir()));
const appIdOf = (id: string): string | undefined => router.adapterIdOf(id) ?? agents.get(id)?.adapterId;
const mcp = registerMcpIpc({
  store: () => mcpStore as McpStore,
  agents,
  ensureLive: (a) => ensureLive(a), // spec 058 FR-229
  savedOff: savedMcpOff(() => folderStore, wsKey, (id) => resumeIdFor(id)), // spec 058 (2026-11-14 delta): server names only
  router,
  dev,
  appOf: appIdOf,
  globalFor: (id, app) => (mcpStore ? sessionGlobalFor(app ?? appIdOf(id), globalLists, mcpStore.ambientDisabled()) : {}),
  log: (a, action) => logActivity(a, 'mcp-restart', action),
  openUrl: (url) => shell.openExternal(url), // spec 058 FR-065: the held sign-in page, only after the user's click
  globalNames: () => Object.fromEntries(globalLists.state(() => []).apps.map((x) => [x.app, x.servers.map((v) => v.name)])),
  codexEntries: () => globalLists.allEntryValues('codex'),
  codexEntry: (name) => tokenEntryOfCodex(globalLists.entryValues('codex', name)), // spec 058 FR-489: the token fields of Codex's entry, values stay in main
  codexServers: () => appServerUrls(globalLists.state(() => []).apps, 'codex'), // spec 058 FR-185: the values-free view, addresses only (the "different site" line)
  orgMcp: (id, s) => orgPolicies.mcp(appIdOf(id), s), // spec 076 FR-202/FR-203
  orgMcpNow: (id, s) => orgPolicies.mcpNow(appIdOf(id), s),
  orgTool: (id, server, tool) => orgPolicies.tool(appIdOf(id), server, tool),
  pushContext: (id, view) => toRenderer('mcp-context', { id, view }), // spec 100 FR-003
  costs: () => mcpCostStore,
  globalList: (app) => { const a = globalLists.state(() => []).apps.find((x) => x.app === app); return a && !a.error ? a.servers.map((v) => v.name) : undefined; }, // spec 100 FR-012
  // spec 058 FR-205..FR-215: the automatic MCP sign-in refresh; monotonic clock, the Settings switch (never under the simulator), main's busy state
  signInRefresh: {
    now: () => performance.now(),
    on: () => !SIMULATOR && (settingsStore?.mcpSignInRefresh ?? MCP_SIGNIN_REFRESH_DEFAULT),
    platform: process.platform,
    busy: (id) => chatBusy(id),
    push: (p) => toRenderer('agents:mcpSignInRefresh', p),
    limited: (id) => agentState.onBreak(id),
    nudge: (id, name) => nudgeAgent(id, name),
    diagnostics: () => settingsStore?.diagnostics === true, // spec 058 FR-227
  },
});
// spec 058 FR-198: each searched folder read once (async readdir, 10 s cache), names looked up in sets; network paths never read
const mcpMissing = missingChecker(nodeDetectEnv, (dir) => fs.promises.readdir(dir, { withFileTypes: true }).then((l) => l.filter((d) => d.isFile() || d.isSymbolicLink()).map((d) => d.name)));
registerMcpGlobalIpc({
  lists: () => globalLists,
  offList: () => mcpStore?.ambientDisabled() ?? [],
  setOff: (k, off) => mcpStore?.setAmbientDisabled(k, off),
  // spec 058 FR-198: after the login shell's PATH was read (once, at most 3 s)
  check: async (s) => {
    await loginPathReady();
    return mcpMissing(s);
  },
});
/** Files the user picked through the native dialog; only these can be attached. */
const pickedFiles = new Set<string>();
/** Private folder for pasted / dropped files (removed on quit). */
let stageDir: string | undefined;
const getStageDir = (): string => (stageDir ??= fs.mkdtempSync(path.join(os.tmpdir(), 'agent-durbar-att-')));
const sizeOf = (p: string): number | undefined => {
  try {
    return fs.statSync(p).size;
  } catch {
    return undefined;
  }
};
let win: BrowserWindow | undefined;
/** Set in before-quit: from then on a close really closes (macOS hides the window otherwise, spec 052 FR-085). */
let quitting = false;

const toRenderer = (channel: string, payload: unknown): void => {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
};

/** An MCP status event carries server error text: masked here, once, before the window sees it (spec 019 FR-021). */
/** Spec 019 FR-022: the masked copy of an `mcp` event, built once per event; every path out of main (window, debug sink) uses it. */
/** Spec 005 FR-342 (main half): masks a call's arguments once per arguments object and stops at once for a call that went over the budget. */
const toolArgsMasker = createToolArgsMasker();
/** Spec 120 FR-449: the held values the hide paths use (never unlocks the vault: `createHeldReader`, wired in `heldReaderFor`). */
const held = heldReaderFor({ agents, store: () => mcpStore, mcp });
const allHeldValues = (): string[] => held.all();
setHeldSource(allHeldValues);
/** Spec 120 T560 slice 5: the arguments (FR-342, the next slice's mask; `maskValuesFor`: no event is lost when the store cannot be read), then MCP errors, card output and edits as sent with the held values hidden (`hideMcpEvent`); FR-449: status and subagent error text. */
const outward = (e: AgentEvent): AgentEvent => hideHeldInEvent(hideMcpEvent(maskEventArgs(e, e.type === 'toolCall' && e.args !== undefined ? mcp.maskValuesFor(e.sessionId) : [], toolArgsMasker), (id) => held.ofMcp(id)), (id) => held.of(id), (id) => held.ofError(id)); // spec 120 T560 slice 5: MCP errors, card output, edits as sent with the held values hidden; FR-449: status and subagent error text
/**
 * Spec 099: main's Autopilot. `AUTOPILOT_WIRED` is false, so in the default build it refuses to turn on and no surface offers it (spec *Changes*, Phase 3 gate).
 * The other half is the test-only switch, which a packaged build cannot open.
 */
const autopilotOn = (): boolean => AUTOPILOT_WIRED || autopilotTestGate(process.env, app.isPackaged);
const autopilotOps = createAutopilotOps({
  agents,
  router,
  get ops() { return opsDeps; },
  enabled: autopilotOn,
  remoteOn: (id) => remoteOps.engaged(id),
  org: (a) => orgPolicies.autopilotRefusal(appIdOf(a.id)),
  confirm: (o) => nativeConfirm(win, o), // D12: the page cannot answer it; Cancel is the default and Escape's answer
  ensureLive: (a) => ensureLive(a),
  appName: (a) => registry.get(a.adapterId)?.displayName ?? a.adapterId ?? 'The agent app',
  folderLabel: (a) => a.workspaceFile ?? a.cwd,
  fingerprint: async (a) => { // FR-023: read-only, the spec 063 runner
    const prints = await Promise.all(rootsOf(a).map((r) => folderFingerprint(r)));
    return prints.every((p) => p === null) ? null : prints.join('|');
  },
  log: (a, decision, action) => logActivity(a, decision, action),
  say: (a, line) => toRenderer('agents:orgNote', { id: a.id, text: line }),
  changed: (a) => toRenderer('agents:autopilot', { id: a.id, autopilot: a.autopilot ?? null }),
  rememberLimit: (limit) => settingsStore?.setAutopilotLimit(limit),
  warn: (line) => console.warn(redact(line)), // T095: the masked log line (check-console-mask)
});
router.setEventGuard(bothGuards(eventShape, autopilotOps.accepts)); // spec 099 FR-082, T095 with spec 010 FR-035: both checks, the shape first, before any listener, so nothing uses or forwards a bad one
router.onEvent((e) => autopilotOps.onEvent(e));
/** Spec 005 FR-411: the raw text of the argument each chip shows, for Copy (main writes the clipboard; the window gets only `argsMasked`). */
const toolArgCopies = createToolArgCopies({ write: (t) => clipboard.writeText(t) });
router.onEvent((e) => { if (!mcp.hidesEvent(e)) toRenderer('agent:event', toolArgCopies.see(e, toWindowEvent(e, outward))); }); // spec 005 FR-411: `argsMasked` on the window's copy only (the debug log's is unchanged); spec 087 (review rounds 7-8): the sandbox event cleaned too; spec 058 FR-215: an elicitation main declined is not shown
router.onEvent((e) => assistedOnEvent({ agents, log: (a, decision, action) => logActivity(a, decision, action) }, e)); // spec 003 FR-127, FR-129: main's reviewer state follows a fallback or the end of the session (tested in agentops)
// Spec 087 FR-011: the OS sandbox state is kept on the agent's info (cleaned: own known fields, reason masked and cut), so a reloaded
// window gets it from agents:list; never saved
router.onEvent((e) => {
  if (e.type !== 'sandbox' || e.agentId) return;
  const a = agents.get(e.sessionId);
  if (!a) return;
  const st = e.sandbox === null ? undefined : cleanSandboxState(e.sandbox);
  if (st) a.sandbox = st;
  else delete a.sandbox;
});
let digestKeyValue: Buffer | undefined;
setDigestKeySource(() => (digestKeyValue ??= loadDigestKey(path.join(app.getPath('userData'), 'durbar-digest.key')))); // spec 114 FR-025: the per-install key of the firstSent digests, read at the first use, never logged or sent
/** spec 114 T014 (FR-025): the `firstSent` record on the folder entry, kept by the session's own id (`resumeIdFor`); the rules sources and the history gate's lookup (`firstSentLookup`) read the same record. */
/** spec 114 T019 (R6): the chats resumed from the agent app's history (a restored session, a Previous sessions resume): their first message has gone, so the "rules not sent" line is hidden. One set, one helper (`continued` is emptied at wake, so it cannot say this). */
const resumedChats = new Set<string>();
const noteResumed = (id: string): void => { resumedChats.add(id); };
const firstSentRecord = folderFirstSent({ store: () => folderStore, target: sessionTarget({ agent: (id) => agents.get(id), wsKey, resumeIdFor: (id) => resumeIdFor(id) }), hadHistory: (id) => resumedChats.has(id), keyId: () => digestKeyId(), floorIdOf: (ws) => folderStore?.floorOfFolder(ws) }); // spec 114 T018: the key id and the floor id are written on each record
const noteSentStore = (): NoteSentStore => (noteSent ??= new NoteSentStore(path.join(app.getPath('userData'), 'memory-note-sent.json')));
const firstSentLookup: FirstSentLookup = { ...firstSentRecord.lookup, note: (id, folder) => { const a = appIdOf(id); return !!a && noteSentStore().has(fingerprint(a, resumeIdFor(id), folder)); } }; // FR-051: the memory note comes off only when this session was sent it for this folder
const maskHistory = <H extends { items: { type: string; failed?: boolean; output?: string }[] }>(id: string, h: H): H => hideMcpHistory(gateFirstParts(id, h, firstSentLookup), () => held.ofHistory(id)); // spec 114 T010 (FR-051): the rules parts of the first message come off only when `firstSent` (T014) says this session sent them // FR-067: resume replies skip outward()
/** Open MCP elicitations (spec 012 FR-151): main checks each answer against the fields it was asked with. */
const elicitTracker = createElicitTracker();
router.onEvent((e) => elicitTracker.onEvent(e));
/** The office's state word and sub-label per agent, kept from the same events (spec 041 T014); read tools use it. "Paused" comes from the window (agents:setPaused). */
const agentState = new AgentStateTracker();
router.onEvent((e) => {
  const a = agents.get(e.sessionId);
  if (!a) return; // removed or unknown: the tracker drops it too
  agentState.ensure(a.id, a.lazy);
  agentState.onEvent(e);
});
/** Each main agent's last status (spec 044: a scheduled run is skipped while the folder's agent is busy). */
const lastStatus = new Map<string, string>();
router.onEvent((e) => {
  if (e.type === 'status' && !e.agentId) lastStatus.set(e.sessionId, e.status);
  // spec 044 FR-015: usage between a scheduled send and the end of that turn counts toward the schedule's own limit; spec 072: a loop
  // pass's final text, its end and its holds (after agentState and lastStatus above have taken the event)
  routeLoopEvent(e, scheduler);
});
/** Key an agent's all-time counts are kept under: "<agent name> · <folder name>" (base name only, spec 020). */
const usageLabel = (a: AgentInfo): string => agentLabel(a.name, a.workspaceFile ? path.basename(a.workspaceFile).replace(/\.code-workspace$/i, '') : a.cwd);
// All-time tool usage is counted here, not in the window, so it also counts while the Tools view is closed (spec 020 FR-006).
// A main agent's session title (issue #126): kept on its info so a reloaded window gets it from agents:list. Display only.
router.onEvent((e) => {
  if (e.type !== 'title') return;
  const a = agents.get(e.sessionId);
  if (!a) return;
  a.title = e.title;
  syncSessionName(a, e.title); // spec 059 FR-011
});
router.onEvent((e) => {
  if (e.type !== 'toolCall') return;
  const a = agents.get(e.sessionId);
  if (a) usageStore?.record(usageLabel(a), e);
});
// Credit totals per folder are kept here too (spec 011 FR-026): one record per `usage` event of a known agent (helpers report through
// their agent), so they also count while no window is open. Only numbers, the folder's display name and a hash of its path are saved.
router.onEvent((e) => {
  if (e.type !== 'usage') return;
  const a = agents.get(e.sessionId);
  if (a) usageTotalsStore?.record(folderKeyOf(a), folderNameOf(a), e);
});
/** One activity row for agent `a` (spec 052 FR-071): names, the folder's base name, the adapter's display name and a short summary. */
const logActivity = (a: AgentInfo, decision: ActivityDecision, action: string): void => {
  // spec 120 FR-443: a permission row's action is built from fields (`permissionActivity`), so it needs no text check; the other rows' words are shown as sent, with hidden characters marked and held values hidden (`activityAction`, T560 slice 1)
  activityStore?.record({ agent: a.alias || a.label || a.name, folder: folderNameOf(a), path: a.workspaceFile || a.cwd, app: registry.get(a.adapterId)?.displayName ?? a.adapterId, mode: a.permMode, action: isPermissionDecision(decision) ? action : activityAction(action), decision });
};
// The answer to a permission request, or an automatic approval (Allow all, a session permission), arrives as a `permission` event;
// it is logged here, in main, so the window cannot add or change rows. Pending requests, plain reads and stopped sessions are not logged.
router.onEvent((e) => {
  if (e.type !== 'permission') return;
  const a = agents.get(e.sessionId);
  const row = permissionActivity(e.permission);
  if (a && row) logActivity(a, row.decision, row.action); // spec 120 FR-443: the kind, a tool name and the length; the chat card still shows the request
});
// The runtime confirms the cap now in force (also after a change made by another client): keep AgentInfo and the folder's saved cap in step.
router.onEvent((e) => {
  if (e.type !== 'limit' || e.phase !== 'changed') return;
  const a = agents.get(e.sessionId);
  if (!a) return;
  const unit = router.forAgent(a.id)?.capabilities?.capUnit;
  a.maxAiCredits = parseCapIn(unit, e.maxAiCredits);
  if (unit !== 'usd') folderStore?.setMaxAiCredits(wsKey(a), a.maxAiCredits); // a dollar cap is per session only (FR-150)
});

/** Keep AgentInfo in step with the model the runtime reports. Only a switch the user asked for is saved with the folder; a runtime fallback (rate limit, refusal) is shown but never becomes the folder's choice (spec 030 FR-015). */
router.onEvent((e) => {
  if (e.type !== 'model' || e.agentId) return;
  const a = agents.get(e.sessionId);
  if (!a) return;
  // Under Auto the runtime routes each request itself; the agent stays on "auto" unless the user chose a model.
  if (a.model === 'auto' && e.cause !== 'user') return;
  a.model = e.model;
  if (e.cause === 'user' || e.effort !== undefined) a.effort = e.effort;
  a.tier = e.tier === 'long' ? 'long' : undefined;
  if (e.cause === 'user' && e.autoTier) a.autoTier = e.autoTier; // spec 007 FR-016: a tier the user chose (a runtime change is shown, never saved)
  if (e.cause === 'user') folderStore?.setModelChoice(wsKey(a), { model: e.model, effort: e.effort, contextTier: a.tier, autoTier: e.autoTier });
});

/** Spec 007 FR-019: a tier switch the runtime could not apply: the tier still in effect is shown and saved again, so a resume does not ask for the failed one. */
router.onEvent((e) => onAutoTierFailed(e, agents, folderStore, wsKey));

// Dev/test: DURBAR_LOG=/path/events.jsonl records each normalized event's kinds, ids, phases, numbers and text lengths, and the adapters' debug lines (spec 120 FR-445: never agent text).
if (dev.DURBAR_LOG) {
  const logFile = dev.DURBAR_LOG;
  const log = createDurbarLog(logFile, process.env, fs.appendFileSync);
  router.onEvent((e) => log.event(outward(e))); // FR-022: the sink's redact() does not know a folder extra's secret values
  router.setDebug((m) => log.debug(m));
}

const infoFor = (workspace: string, permMode: PermMode, id: string, model: string, effort: string | undefined, extra: Partial<AgentInfo> = {}, ad: AgentAdapter = router.instance(registry.defaultId)): AgentInfo => {
  const ws = resolveWorkspaceCwd(workspace);
  return {
    id,
    name: path.basename(ws.workspaceFile ?? ws.cwd).replace(/\.code-workspace$/, ''),
    cwd: ws.cwd,
    workspaceFile: ws.workspaceFile,
    folders: ws.folders,
    permMode,
    model,
    effort,
    // spec 030 FR-040: the adapter says whether its switch was checked on a real account and whether it has a context tier
    modelControl: modelControlFor(ad, { unverified: !ad.capabilities.modelSwitch?.verified, contextTier: ad.capabilities.modelSwitch?.contextTier }),
    profiles: typeof ad.listAgentProfiles === 'function' && typeof ad.selectAgentProfile === 'function' ? true : undefined, // spec 043
    ...(typeof ad.listSlashCommands === 'function' ? { slash: true as const } : {}), // spec 073: the composer's "/" list
    adapterId: ad.id,
    // spec 061 FR-012: the mode chip says "+ folder rules" when this folder's accepted hooks or allow rules apply to this app
    ...(folderSetupStart(ws.workspaceFile ?? ws.cwd, ws.folders, ad.id).rules ? { folderRules: true } : {}),
    ...(ad.capabilities?.renameSession ? { renameCap: ad.capabilities.renameSession } : {}), // spec 059: what a rename does in the agent app
    ...extra,
  };
};

/**
 * Spec 061 FR-004: what this folder's ACCEPTED setup gives a session of app `appId` (pending and declined items never apply).
 * `rules` is set only when hooks or allow/ask rules apply (it also drives the "+ folder rules" chip, FR-012).
 */
function folderSetupStart(key: string, dirs: readonly string[], appId: string, taken: ReadonlySet<string> = new Set()): { folderSetup?: FolderSetupStart; mcpServers: Record<string, McpServerSpec>; rules?: true } {
  if (!folderSetupStore || (appId !== 'claude' && appId !== 'codex' && appId !== 'copilot')) return { mcpServers: {} };
  const accepted = new Set(folderSetupStore.get(key).accepted);
  if (!accepted.size) return { mcpServers: {} };
  const ap = acceptedFor(scanFolderSetupCached(dirs.length ? dirs : [key]), accepted, appId, taken); // review nit #424: no rescan per call
  const any = ap.hooks.length || ap.rules.allow.length || ap.rules.deny.length || ap.rules.ask.length;
  return { mcpServers: ap.mcpServers, ...(any ? { folderSetup: { hooks: ap.hooks, rules: ap.rules } } : {}), ...(hasFolderRules(ap) ? { rules: true as const } : {}) };
}

/** spec 116 F1: the folders of a session that is not in `agents` yet (the start runs before `agents.set`), as `officeFolders` lists a live one. */
const startingFolders = (a: AgentInfo): string[] => collectOfficeFolders([{ key: wsKey(a), folders: rootsOf(a), workspaceFile: a.workspaceFile }], [], cappedWorkspaceReader(fs, memoryGitFlags(fs.constants), codeWorkspaceFoldersFromText, (p) => fs.realpathSync.native(p)));

/** Spec 116 T009: the memory folder(s) each session was STARTED with (its `readOnlyFolders`); the note names the live folder only while it is still this one. */
const noteStartRoots = new StartRoots();
const startOptionsFor = (a: AgentInfo, resumeSessionId?: string) => {
  const base = { ...startOptionsOf(a, wsKey(a), DEFAULT_MODEL, asEffort(a.effort), getMemoryOps()?.readRoots(startingFolders(a)) ?? []), ...mcp.optionsFor(a.id, { agent: a, sessionId: resumeSessionId, app: router.adapterIdOf(a.id) ?? a.adapterId ?? registry.defaultId }) }; // spec 058 FR-247: a resumed session starts with its saved switches
  noteStartRoots.ask(a, base.readOnlyFolders); // spec 116 T009: the folders this start asks the adapter to read (the note names only this one)
  const appId = router.adapterIdOf(a.id) ?? a.adapterId ?? registry.defaultId;
  const fs61 = folderSetupStart(wsKey(a), a.folders ?? [a.cwd], appId, new Set(Object.keys(base.mcpServers)));
  mcp.noteFolderSetup(a, appId, fs61.mcpServers); // spec 120 T560 slice 5 (review round 1): the folder's accepted `.mcp.json` servers are sent too, so their values are held for the run
  // spec 087 FR-019 (the organization policy, read in main) and FR-007c (the stored choice); the adapter decides what they mean
  const sbx = { ...(requireOsSandbox() ? { requireOsSandbox: true } : {}), ...(settingsStore?.sandboxAlwaysContinue(appId) ? { sandboxAlwaysContinue: true } : {}) };
  return { ...base, mcpServers: { ...base.mcpServers, ...fs61.mcpServers }, ...(fs61.folderSetup ? { folderSetup: fs61.folderSetup } : {}), ...sbx };
};

async function addWorkspace(
  workspace: string,
  permMode: PermMode,
  opts: { resumeSessionId?: string; silent?: boolean; model?: string; effort?: string; persist?: boolean; maxAiCredits?: number | null; floor?: string; adapterId?: string; readyIds?: ReadonlySet<string> } = {},
): Promise<AgentInfo> {
  const model = opts.model || DEFAULT_MODEL;
  const effort = asEffort(opts.effort);
  const wsr = resolveWorkspaceCwd(workspace);
  const picked = adapterForAdd(opts.adapterId, (() => { const f = folderStore?.get(wsr.workspaceFile ?? wsr.cwd); return f ? adapterOf(f) : undefined; })(), (i) => registry.has(i), registry.defaultId, opts.readyIds && ((i) => opts.readyIds!.has(i)));
  if ('error' in picked) throw new ShownError(picked.error); // nothing started, nothing written
  const adapterId = picked.id;
  const blocked = updateBlocks(adapterId, false); // a new session is never live yet
  if (blocked) throw new ShownError(blocked); // spec 081 FR-013: nothing starts while its app updates
  const ad = router.instance(adapterId);
  const draft = infoFor(workspace, permMode, '', model, effort, {}, ad);
  // Cap: explicit choice (null = none) > the folder's saved cap > the global default (spec 011); a dollar cap only when chosen (FR-150).
  const usdCap = ad.capabilities?.capUnit === 'usd';
  draft.maxAiCredits = startCap(ad.capabilities?.capUnit, opts.maxAiCredits, folderStore?.get(wsKey(draft))?.maxAiCredits, settingsStore?.defaultMaxAiCredits);
  // spec 076 FR-203: the guard checks the mode and model of exactly these options and only then starts the adapter; a refusal throws
  // before the start (nothing started, nothing written), and advice is shown as a toast once the session has started (`agents:orgNote`)
  const { result: id } = await startGuardOp(orgGuard, ad, { ...startOptionsFor(draft, opts.resumeSessionId), resumeSessionId: opts.resumeSessionId });
  noteStartRoots.begin(id, draft); // spec 116 T009: what `startOptionsFor` asked for this start
  router.bind(id, adapterId);
  mcp.noteStarted(id, draft); // issue #2423: what the first start sent is what this agent was launched with
  const saved = folderStore?.get(wsKey(draft));
  const info: AgentInfo = { ...draft, id, hidden: saved?.hidden, label: saved?.label, defaultAgent: saved?.defaultAgent };
  agents.set(id, info);
  applyStoredAlias(info); // spec 059 FR-014
  if (opts.persist) folderStore?.upsert({ workspace: wsKey(info), permMode, model, effort, maxAiCredits: usdCap ? saved?.maxAiCredits : info.maxAiCredits, floor: opts.floor, adapterId });
  // An existing folder keeps its floor; a new one gets the chosen floor (spec 033 FR-006).
  info.floor = folderStore?.floorOfFolder(wsKey(info)) ?? GROUND;
  if (!opts.silent) toRenderer('agent:added', info);
  return info;
}

/** Make sure the agent has a live runtime session: resume it by id when it has history, else start one under that id. */
const starting = new Map<string, Promise<void>>();
/** Spec 006 FR-021: agents restored as their folder's last session, how that went, until their chat asks for it (agents:wake). */
const continued = new Map<string, { resumed: boolean; title?: string }>();

/** `quiet: false` (spec 058 FR-022, Restart session): the adapter says "Ready" so the window leaves "Ended"; every other caller starts quietly. */
async function ensureLive(a: AgentInfo, opts: { quiet?: boolean } = {}): Promise<void> {
  const ad = router.forAgent(a.id);
  if (!ad) throw new Error('unknown agent');
  if (ad.isLive(a.id)) return;
  const blocked = updateBlocks(router.adapterIdOf(a.id) ?? a.adapterId, ad.isLive(a.id)); // spec 081 FR-013: a resume is a start too; a session that is still open is not touched
  if (blocked) throw new ShownError(blocked);
  let p = starting.get(a.id);
  if (!p) {
    p = (async () => {
      let resume = false;
      const earlier = a.resumeLast ? a.id : undefined; // an earlier run's chat, also when its history could not be listed (spec 120, review of PR 2424)
      if (a.resumeLast) {
        // only a session that is still one of this folder's previous sessions of this harness is resumed (constitution: resumed sessions belong to the folder)
        const others = new Set([...agents.keys()].filter((k) => k !== a.id));
        const prev = (await previousSessionsOf(ad, a.cwd, others).catch(() => [])).find((s) => s.id === a.id);
        resume = !!prev;
        continued.set(a.id, { resumed: resume, title: prev?.title });
        if (resume) noteResumed(a.id);
      }
      await startGuardOp(orgGuard, ad, { ...startOptionsFor(a, earlier), ...(resume ? { resumeSessionId: a.id } : { sessionId: a.id }), quiet: opts.quiet ?? true }); // spec 076 FR-203
      noteStartRoots.begin(a.id, a);
      a.lazy = false;
      a.resumeLast = undefined;
      rulesStaleCheck.check(); // spec 114 T018: a restored chat is live now: its note, if its rules changed while it was away
    })();
    starting.set(a.id, p);
    void p.finally(() => starting.delete(a.id)).catch(() => undefined);
  }
  await p;
}

async function addMany(paths: string[], permMode: PermMode, opts: SessionOptions & { persist?: boolean } = {}): Promise<AddResult> {
  const added: AgentInfo[] = [];
  const errors: string[] = [];
  const readyIds = opts.adapterId !== undefined ? await readyAdapterIds() : undefined; // a kind the user picked must be ready (FR-058)
  const existing: NonNullable<AddResult['existing']> = [];
  for (const p of paths) {
    try {
      // Spec 033 FR-090: a folder that is already in the office is not started a second time; the window says where it is.
      const key = ((w) => w.workspaceFile ?? w.cwd)(resolveWorkspaceCwd(p));
      const have = findAdded(key, agents.values(), wsKey);
      if (have) { existing.push({ id: have.id, name: have.name, floor: folderStore?.floorOfFolder(wsKey(have)) ?? have.floor ?? GROUND }); continue; }
      added.push(await addWorkspace(p, permMode, { model: opts.model, effort: opts.effort, persist: opts.persist, maxAiCredits: opts.maxAiCredits, floor: opts.floor, adapterId: opts.adapterId, readyIds }));
    } catch (err) {
      errors.push(`${path.basename(p)}: ${failText(err, 'add folder')}`);
    }
  }
  // Spec 006 FR-016 (issue #170): a calm line for a folder that is the home folder, a parent of it, or a root.
  const warnings: NonNullable<AddResult['warnings']> = [];
  const home = os.homedir();
  for (const a of added) {
    for (const f of a.folders?.length ? a.folders : [a.cwd]) {
      const kind = broadFolderKind(f, home);
      if (kind) {
        warnings.push({ name: path.basename(f) || f, kind });
        break;
      }
    }
  }
  return { ok: errors.length === 0, agents: added, error: errors.join('; ') || undefined, ...(warnings.length ? { warnings } : {}), ...(existing.length ? { existing } : {}) };
}

/**
 * A not-started agent, the one path of a restored session and of a team member (spec 111 T011, FR-034): `infoFor(..., { lazy: true })`.
 * It builds the agent's data and NOTHING else: no adapter start (`ensureLive` does that at the first message), no message, no credit.
 */
function lazyInfo(workspace: string, mode: PermMode, id: string, model: string, effort: string | undefined, kind: string, extra: Partial<AgentInfo>): AgentInfo {
  return infoFor(workspace, mode, id, model, effort, { lazy: true, floor: folderStore?.floorOfFolder(workspace), ...extra }, router.instance(kind));
}

/** spec 111 T011: one team member as a not-started agent in the room `spec.key`, with the room's label, default agent and Auto tier as a restored one has. Nothing is put in the office here. */
function addLazyMember(spec: LazyMemberSpec): AgentInfo {
  const saved = folderStore?.get(spec.key);
  const info = lazyInfo(spec.key, spec.mode, randomUUID(), spec.model || DEFAULT_MODEL, spec.effort, spec.app, { hidden: saved?.hidden, maxAiCredits: spec.cap, alias: spec.name });
  if (saved?.label) info.label = saved.label;
  if (saved?.defaultAgent) info.defaultAgent = saved.defaultAgent;
  if (saved?.autoTier) info.autoTier = saved.autoTier;
  return info;
}

/** Folders remembered from earlier runs come back as "not started" agents: nothing runs until the first message. */
function restoreFolders(): void {
  if (!folderStore) return;
  const saved = folderStore.load();
  dropOrphansAfterLoad(folderStore.lastLoad, rulesStore); // spec 114 T003: only when the floors were really read (a failed read knows the ground floor only)
  const restored: string[] = [];
  for (const { folder: f, adapterId } of restorable(saved, (i) => registry.has(i), (m) => console.warn(redact(m)))) {
    try {
      if (!fs.existsSync(f.workspace)) continue; // e.g. an unplugged drive: stays saved, just not shown
      // FR-021: the folder's last session comes back under its own id (resumed when first needed); a harness this build lacks starts fresh.
      // Spec 052 FR-088: so does every other session that was open in the folder (at most 6), each resumed lazily the same way.
      const sessions = sessionsToRestore(f).filter((s) => registry.has(s.adapterId ?? DEFAULT_ADAPTER) && !agents.has(s.id));
      for (const ls of sessions.length ? sessions : [undefined]) {
        const kind = ls ? (ls.adapterId ?? DEFAULT_ADAPTER) : adapterId;
        // Spec 003: exactly as saved, Allow all included, flagged so the UI shows "restored" (FR-025/026). 2026-10-21: a session's own
        // last mode wins over the folder's (several sessions of one folder may be in different modes), and the chat says which it was.
        const sm = modeForSession(f, [ls?.id], f.permMode);
        const rm = restoreMode(sm.mode);
        const info = lazyInfo(f.workspace, rm.mode, ls?.id ?? randomUUID(), f.model || DEFAULT_MODEL, f.effort, kind, { tier: f.contextTier, hidden: f.hidden, permRestored: rm.restored || undefined, permFrom: ls ? (sm.fromSession ? 'session' : 'folder') : undefined, maxAiCredits: router.instance(kind).capabilities?.capUnit === 'usd' ? undefined : f.maxAiCredits ?? settingsStore?.defaultMaxAiCredits });
        if (ls) info.resumeLast = true;
        if (f.label) info.label = f.label;
        if (f.defaultAgent) info.defaultAgent = f.defaultAgent;
        if (f.autoTier) info.autoTier = f.autoTier; // spec 007 FR-016
        router.bind(info.id, kind);
        agents.set(info.id, info);
        applyStoredAlias(info); // spec 059 FR-014
        if (ls) restored.push(info.id);
      }
    } catch {
      /* folder gone or not a folder any more */
    }
  }
  titlesAfterLoad.push(...restored); // spec 059 FR-180: titled once the window has loaded (createWindow)
}
/** Spec 059 FR-180: restored desks whose title is read from the agent app's own listing after the first window load; nothing is saved. */
const titlesAfterLoad: string[] = [];
/** The VS Code chat files each agent's list last showed (ipc/previous.ts fills it; the handlers that remove an agent or a folder drop their entry). */
const vsChatRefs = new Map<string, Map<string, ChatFileRef>>();

// ---- spec 065: undo an agent's file changes per turn (copies kept just before each file-edit write, while the app runs) ----
let checkpointStore: CheckpointStore | undefined;
const checkpoints = (): CheckpointStore => (checkpointStore ??= new CheckpointStore(path.join(app.getPath('userData'), 'checkpoints')));
const rootsOf = (a: AgentInfo): string[] => (a.folders?.length ? a.folders : [a.cwd]);
router.setWriteGuard(async (sid, paths) => {
  const a = agents.get(sid);
  if (!a) return;
  for (const p of paths) checkpoints().capture(sid, rootsOf(a), p);
});
router.onEvent((e) => {
  if (e.type !== 'status' || e.agentId || (e.status !== 'idle' && e.status !== 'stopped' && e.status !== 'error')) return;
  const s = checkpointStore?.endTurn(e.sessionId);
  if (s) toRenderer('agents:checkpoint', { id: e.sessionId, ...s });
});

async function sendOp(id: string, text: string, attachments: PickedFile[], ad: AgentAdapter, plan = false, first?: { noteId: unknown }): Promise<{ ok: boolean; error?: string; slash?: string; slashNote?: string; sentFirst?: { parts: string[]; text: string }; rulesChanged?: true; refused?: 'rulesChanged' | 'tooLong' | 'inFlight' }> {
  const safe = (Array.isArray(attachments) ? attachments : []).filter((a) => pickedFiles.has(a.path));
  // Caps are enforced here too, not only in the UI.
  if (safe.length > MAX_ATTACH_FILES) return { ok: false, error: `Up to ${MAX_ATTACH_FILES} attachments per message (got ${safe.length}).` };
  for (const a of safe) {
    const size = sizeOf(a.path);
    if (size === undefined) return { ok: false, error: `"${a.name}" is no longer available.` };
    if (size > MAX_ATTACH_BYTES) return { ok: false, error: `"${a.name}" is ${fmtSize(size)}, over the ${fmtSize(MAX_ATTACH_BYTES)} per-file limit.` };
  }
  try {
    await ensureLive(agents.get(id) as AgentInfo); // an ended or not-yet-started agent starts (resumes) its session here
    checkpoints().beginTurn(id, rootsOf(agents.get(id) as AgentInfo)); // spec 065 FR-002: a send starts a turn (scheduled prompts too)
    // spec 073 FR-005: a leading `/name` of a folder or user entry is sent as that entry's text (the apps do not load them in Durbar's
    // sessions); built-ins and anything else go as typed. Scheduled prompts come through here too.
    // spec 116 T009, spec 114 T012: the first-message chain, only on the person's first typed message of this session id (`first`, set by `agents:send` for the window's own typed
    // send) and only the parts the person was shown (`take`); added after the expansion, written as sent only after the send succeeded
    const msg = {
      text: String(text),
      attachments: safe.map((a) => ({ path: a.path, kind: kindOfFile(a.path) })), // FR-009: checked again here, the renderer's kind is not trusted
      ...(plan ? { plan: true } : {}),
    };
    // spec 114 T012: asked only after the slash is expanded (the limit counts the expanded text) and only when the line carries the chain; a throw above leaves no claim held
    const { slash, slashNote, sentFirst, refused } = await sendWithFirstMessage(ad, id, msg, first ? (n) => getFirstMessage()?.take(id, first.noteId, n) : undefined);
    if (refused) return { ok: false, error: refused.error, refused: refused.refused, ...(refused.refused === 'rulesChanged' ? { rulesChanged: true as const } : {}) }; // nothing reached the adapter; the attachments stay picked
    for (const a of safe) pickedFiles.delete(a.path); // spec 004 FR-015: a sent file must be picked again to be sent again
    noteLastSession(agents.get(id));
    firstSentRecord.messageSent(id); // spec 114 T019: the first message has gone, the "rules not sent" line hides
    const mem = sentFirst ? { sentFirst } : {};
    return slash ? { ok: true, slash, ...(slashNote ? { slashNote } : {}), ...mem } : { ok: true, ...mem };
  } catch (err) {
    return { ok: false, error: failText(err, '"agents:send"') };
  }
}

// ---- scheduled prompts (spec 044): per folder, while the app runs; the run goes through the user's own send path ----
let scheduler: Scheduler | undefined;
/* spec 017 FR-031: the scheduled prompts that were held behind a door before the update; asked about once, never sent or dropped by themselves. Keyed by the session's resume id. */
let heldBefore: HeldBeforeUpdate | undefined;
const folderAgent = (folder: string): AgentInfo | undefined => [...agents.values()].find((x) => wsKey(x) === folder);
/** The session a schedule runs in: its target (FR-014), only while that session is in this folder, else the folder's agent. */
const scheduleAgent = (s: { folder: string; target?: { session: string } }): AgentInfo | undefined => {
  if (!s.target) return folderAgent(s.folder);
  const a = agents.get(s.target.session);
  return a && wsKey(a) === s.folder ? a : undefined;
};
/** Spec 081 FR-013: the sessions of one app's adapter that are open (live) now. */
const liveSessionsOf = (kind: string): AgentInfo[] => [...agents.values()].filter((a) => router.adapterIdOf(a.id) === kind && router.forAgent(a.id)?.isLive(a.id) === true);
const busyStatus = (id: string): boolean => ['working', 'needs-permission'].includes(lastStatus.get(id) ?? '');
/** Spec 058 FR-209: a turn runs or waits for the person, by the adapter's own status (not the window's Thinking after a send). */
const chatBusy = (id: string): boolean => busyStatus(id) || agentState.get(id)?.state === 'waiting';
/** Spec 006 FR-039: the main sessions that are busy, as the running marker lists them (ids and agent app only). */
router.onEvent((e) => {
  if (!crashMarker || e.type !== 'status' || e.agentId) return;
  crashMarker.setBusy([...agents.keys()].filter((id) => busyStatus(id)).map((id) => ({ id, adapterId: router.adapterIdOf(id) ?? DEFAULT_ADAPTER })));
});
const scheduleDeps = (file: string): SchedulerDeps => ({
  now: () => Date.now(),
  /* spec 068 FR-008: an agent on a coffee break is busy too (the rule and its test: schedules.ts scheduleBusy) */
  isBusy: (folder, session) => scheduleBusy(folder, session, { sessions: () => [...agents.values()].map((x) => ({ id: x.id, folder: wsKey(x) })), busy: busyStatus, breaks: agentState }),
  hasSession: (session) => agents.has(session),
  /* spec 081 FR-013: a prompt that would start or resume a session of an app that is updating is held, and goes when the update has finished; a prompt to a session that is still open goes through */
  heldBy: (s) => {
    const a = scheduleAgent(s);
    const kind = a ? router.adapterIdOf(a.id) : undefined;
    return a && kind ? startHeldBy({ locked: harnessIpc.blocksStart(kind), live: router.forAgent(a.id)?.isLive(a.id) === true, name: SETUP_NAMES[kind as SetupKind] ?? kind }, 'schedule') : undefined;
  },
  capUnitOf: (s) => {
    const a = scheduleAgent(s);
    const caps = a ? router.forAgent(a.id)?.capabilities : undefined;
    if (!caps) return undefined;
    const unit = caps.capUnit === 'usd' ? 'usd' : 'aiu';
    return (unit === 'usd' ? caps.usage.costUsd : caps.usage.nanoAiu) ? unit : undefined; // FR-015: a limit needs the spend in that unit
  },
  send: async (_folder, prompt, s) => {
    const a = scheduleAgent(s);
    // spec 058 FR-209: the scheduler's send awaits the same per-chat MCP sign-in gate as the window's send
    // spec 072 FR-006, FR-009: a loop pass is the user's own send path in the session's mode, plus Durbar's footer (loops only)
    return scheduledSendOp({ agent: a, adapter: a ? router.forAgent(a.id) : undefined, agentState, gate: (id) => mcp.signInRefresh.beforeSend(id), ensureLive: (x) => ensureLive(x), toWindow: toRenderer, noteLastSession, now: () => Date.now(), stillWanted: loopStillWanted(scheduler, s) }, loopPrompt(prompt, s), s);
  },
  /* spec 072 FR-015/FR-017: holds from main's own state of the session (agentState flags, the last status) */
  waitOf: (session) => loopWaitOf(session, { status: (id) => lastStatus.get(id), waits: (id) => agentState.waitsOf(id) }),
  /* spec 072 FR-023/FR-024: one activity row per loop start, pass, skip, hold and end, and the window's chat note; never the prompt or reply */
  loopNote: (s, n) => {
    const a = s.target ? agents.get(s.target.session) : undefined;
    const row = loopActivity(n, s);
    if (a && row) logActivity(a, row.decision, row.action);
    const push = loopPush(n, s);
    if (push) toRenderer('loop:pass', push);
  },
  setTimer: (ms, fn) => setTimeout(fn, ms),
  clearTimer: (t) => clearTimeout(t as NodeJS.Timeout),
  save: (doc) => saveSchedules(file, doc),
  changed: (doc) => toRenderer('schedules:changed', publicDoc(doc)), // spec 044 FR-043: no run logs in the push
});

// The handler bodies that refuse a setting a live session cannot take live in agentops.ts (spec 012 FR-054); `store` is read when a handler runs.
const opsDeps: OpsDeps = { agents, router, get store() { return folderStore; }, wsKey, sessionKey: (a) => resumeIdFor(a.id), log: (a, decision, action) => logActivity(a, decision, action), orgRefusal: (a, mode) => orgPolicies.refusalNow(appIdOf(a.id), { mode }), orgAssistedRefusal: (a) => orgPolicies.refusalNow(appIdOf(a.id), { assisted: true }), remoteOn: (id) => remoteOps.engaged(id), endAutopilot: (a) => autopilotOps.endForMode(a), autopilotStopSeen: (id) => autopilotOps.stopSeen(id) };

/* DURBAR_THEME (spec 040 FR-008): a theme for this run only, never saved; a pick in Settings replaces it and is saved as usual. */
let runTheme: string | undefined;


/** Which adapters exist and whether each can run (spec 012 FR-033, FR-034). Cached; `refresh` probes again. Runs no session and spends no credits. */
let adaptersInfo: Promise<AdapterInfo[]> | undefined;
/** The adapter's own sign-in question, when it has one (spec 012 FR-156): `verifySignIn` (a free server call where the app has one), else `authStatus`. */
const signInCheck = (id: string): (() => Promise<SignInAnswer>) | undefined => {
  if (SIMULATOR) return undefined; // spec 010 FR-030: no sign-in question under the simulator
  try {
    if (!registry.has(id)) return undefined;
    const ad = router.instance(id);
    if (typeof ad.verifySignIn === 'function') return () => (ad.verifySignIn as () => Promise<SignInAnswer>)();
    return typeof ad.authStatus === 'function' ? () => (ad.authStatus as () => Promise<SignInAnswer>)() : undefined;
  } catch {
    return undefined;
  }
};
/* spec 060 FR-003: the login shell's PATH, read once (at most 3 s) before the first detection; not under the simulator */
let loginPathRead: Promise<void> | undefined;
const loginPathReady = (): Promise<void> => {
  if (!loginPathRead) loginPathRead = SIMULATOR ? Promise.resolve() : readLoginShellPath(nodeLoginPathDeps()).then((dirs) => {
    setLoginPath(dirs);
    // what is found must also run: agent apps, their probes and MCP servers start with this PATH (an nvm `claude` needs its `node`)
    if (dirs.length) process.env.PATH = mergeLoginPath(process.env.PATH, dirs);
  }, () => undefined);
  return loginPathRead;
};
const adaptersList = (refresh: boolean): Promise<AdapterInfo[]> => {
  // spec 012 FR-156: after the probes, each agent app that can tell is asked whether its sign-in works; cached until Check again
  if (!adaptersInfo || refresh) adaptersInfo = loginPathReady().then(() => detectAll(registry, simDetectorFor(SIMULATOR, detectorFor))).then((infos) => withSignIn(infos, signInCheck)).then((infos) => windowAdapters(infos, autopilotOn())); // spec 099: no surface offers it while it is off
  return adaptersInfo;
};
/** Spec 012 FR-157: a session refused because of the sign-in marks its agent app `not-signed-in` in the cached list and tells the window. */
router.onEvent((e) => {
  if (e.type !== 'status' || e.status !== 'error' || e.errorKind !== 'auth' || e.agentId) return;
  const id = agents.get(e.sessionId)?.adapterId;
  if (!id || !adaptersInfo) return;
  const before = adaptersInfo;
  adaptersInfo = before.then((infos) => markSignedOut(infos, id)).catch(() => before);
  void adaptersInfo.then((infos) => toRenderer('adapters:changed', infos)).catch(() => undefined);
});
/** Ids whose cached state is `ready`; a failed probe counts as none (spec 012 FR-058). */
const readyAdapterIds = async (): Promise<ReadonlySet<string>> => {
  try {
    return new Set((await adaptersList(false)).filter((i) => i.state === 'ready').map((i) => i.id));
  } catch {
    return new Set();
  }
};

/** Spec 006 FR-020: the session a folder continues after a restart is the one that last got a message. */
/** Spec 058 FR-218: the one automatic note to a chat after its MCP server was reconnected. */
function nudgeAgent(id: string, name: string): Promise<void> {
  const a = agents.get(id);
  return mcpNudgeOp({ agent: a, adapter: a ? router.forAgent(a.id) : undefined, agentState, toWindow: toRenderer, noteLastSession, now: () => Date.now() }, name);
}
const sessionMove: SessionMoveDeps = { adapter: (id) => router.forAgent(id), resumeIdFor: (id) => resumeIdFor(id), chat: (id) => { const a = agents.get(id); return a ? { ws: wsKey(a), src: srcOf(a) } : undefined; }, store: () => folderStore, notes: () => notesOps,
  moveMemoryNote: (id, from, to) => { const app = appIdOf(id); const folder = noteStartRoots.of(id)[0]; if (app && folder) noteSentStore().move(fingerprint(app, from, folder), fingerprint(app, to, folder)); } };
function noteLastSession(a: AgentInfo | undefined): void {
  if (!a) return;
  void followReplacedSession(sessionMove, a.id); // spec 012 FR-524: called after every send that went
  const rid = resumeIdFor(a.id); // Codex: its thread id
  folderStore?.setLastSession(wsKey(a), rid, router.adapterIdOf(a.id));
  folderStore?.addOpenSession(wsKey(a), rid, router.adapterIdOf(a.id)); // spec 052 FR-088: every open session comes back, not only the last
  folderStore?.setSessionMode(wsKey(a), rid, a.permMode); // spec 003 (2026-10-21): it comes back in its own mode
  mcp.noteSession(a.id); // spec 058 (2026-11-14 delta): and with its own MCP switches
}
/** The id a session is resumed under after a restart (Codex: its thread id; others: the agent id). */
const resumeIdFor = (id: string): string => router.forAgent(id)?.resumeIdOf?.(id) ?? id;
/** Spec 052 FR-088: a session that leaves its folder (removed, or replaced by a resumed one) is not restored any more. Call before the session is unbound. */
function forgetOpenSession(key: string, id: string): void {
  const rid = resumeIdFor(id);
  folderStore?.removeOpenSession(key, id);
  if (rid !== id) folderStore?.removeOpenSession(key, rid);
}

// ---- Spec 059: the user's names for sessions ----
/** The adapter id a session name is kept under (`copilot` when none). */
const srcOf = (a: AgentInfo): string => a.adapterId ?? DEFAULT_ADAPTER;
const sameSession = (x: AgentInfo, a: AgentInfo, rid: string): boolean => wsKey(x) === wsKey(a) && srcOf(x) === srcOf(a) && resumeIdFor(x.id) === rid;
function setAlias(a: AgentInfo, rid: string, alias: string | undefined): void {
  for (const x of agents.values()) {
    if (!sameSession(x, a, rid)) continue;
    x.alias = alias;
    toRenderer('agents:renamed', { id: x.id, alias });
  }
}
/** FR-014: an agent that comes back (restart, resume) gets its saved name; a name still waiting for the agent app's next launch is handed to the adapter again. */
function applyStoredAlias(a: AgentInfo): void {
  const rid = resumeIdFor(a.id);
  const e = folderStore?.sessionNameOf(wsKey(a), srcOf(a), rid);
  if (!e) return;
  a.alias = e.name;
  if (e.pending) void router.forAgent(a.id)?.renameSession?.(rid, e.name).catch(() => undefined);
}
/** FR-011: a runtime title arrived; a Durbar-only name stays, a name the agent app now has differently is dropped, a waiting one is confirmed. */
function syncSessionName(a: AgentInfo, title: string): void {
  if (!folderStore) return;
  const src = srcOf(a);
  const rid = resumeIdFor(a.id);
  const entry = folderStore.sessionNameOf(wsKey(a), src, rid);
  const r = titleSyncOf(entry, title);
  if (r.action === 'drop') {
    folderStore.setSessionName(wsKey(a), src, rid, undefined);
    setAlias(a, rid, undefined);
  } else if (r.action === 'update') folderStore.setSessionName(wsKey(a), src, rid, r.entry.name, { inApp: r.entry.inApp === true, pending: r.entry.pending === true });
}
/** Built by ipc/previous.ts, which passes the ids open in the office (it owns the previous-sessions deps). */
const renameSessionOpFor = (openIds: () => ReadonlySet<string>) => renameOp({
  agent: (id) => agents.get(id),
  adapter: (id) => router.forAgent(id),
  resumeIdFor,
  otherOpenIds: (id) => {
    const a = agents.get(id);
    return a ? [...agents.values()].filter((x) => x.id !== id && wsKey(x) === wsKey(a) && srcOf(x) === srcOf(a)).map((x) => resumeIdFor(x.id)) : [];
  },
  previousIds: async (id) => {
    const a = agents.get(id);
    const ad = a ? router.forAgent(id) : undefined;
    return a && ad ? (await previousSessionsOf(ad, a.cwd, openIds())).map((s) => s.id) : [];
  },
  save: (id, src, rid, name, flags) => {
    const a = agents.get(id);
    return !!a && !!folderStore && folderStore.setSessionName(wsKey(a), src, rid, name, flags);
  },
  applyAlias: (id, rid, alias) => {
    const a = agents.get(id);
    if (a) setAlias(a, rid, alias);
  },
});

// ---- IPC (spec 045 FR-060): every handler lives in src/main/ipc/<area>.ts, registered here through ipcHandle / ipcOn (ipcguard.ts). ----
// Stores created in whenReady, and state that changes, are passed as getters so a handler reads them when it runs.
const remoteOps = registerRemoteIpc({ agents, router, toRenderer, getWin: () => win, logActivity, autopilotOn: (id) => autopilotOps.engaged(id) });
registerHeldMigIpc({ held: () => heldBefore, router });
registerToolCopyIpc({ copies: toolArgCopies }); // spec 005 FR-411
registerAppIpc({
  getSinceAway: () => (sinceAway ? { ...sinceAway, briefing: summaryDays?.recent() } : null), // spec 085 FR-009: yesterday's and today's ended sessions, numbers only
  clearSinceAway: () => { sinceAway = null; },
  getWin: () => win,
  // FR-040: asked again on every call, so a session that was resumed meanwhile (its chat opened) leaves the card
  getInterrupted: () => {
    if (!interrupted) return null;
    const items = interrupted.items.filter((i) => agents.get(i.id)?.resumeLast);
    return items.length ? { items, missing: interrupted.missing } : null;
  },
  clearInterrupted: () => { interrupted = null; },
});
/** Spec 080 T014: the session browsers; ended, removed and folder-removed sessions destroy theirs (FR-023). */
const browser = registerBrowserIpc({ agents, getWin: () => win, toRenderer, simulator: SIMULATOR, simAsksConsent: dev.DURBAR_SIM_BROWSER_CONSENT === 'ask', getSettingsStore: () => settingsStore });
const browserGone = (id: string): void => void browser.destroy(id).catch(() => undefined);
/** Spec 043 FR-041: which profile file changes each session has seen (shared by ipc/agents.ts and ipc/profiles.ts). */
const profileFreshness = createProfileFreshness();
registerAgentsIpc({ browserGone, autopilot: autopilotOps, agents, router, agentState, opsDeps, remoteOps, mcpGate: (id) => mcp.signInRefresh.beforeSend(id), mcpStopWait: (id) => mcp.signInRefresh.stopWait(id), mcpBusy: (id) => chatBusy(id), mcpForget: (id) => mcp.signInRefresh.forget(id), mcpStopped: (id) => mcp.signInRefresh.noteStop(id), mcpSecrets: (id) => mcp.shownValuesFor(id), logMcp: (a, action) => logActivity(a, 'mcp-restart', action), getScheduler: () => scheduler, getCheckpointStore: () => checkpointStore, profileFreshness, vsChatRefs, continued, wsKey, asEffort, addMany, addWorkspace, sendOp, ensureLive, readyAdapterIds, forgetOpenSession, maskHistory, forgetSandboxNote: (id) => sandboxOps.forget(id), forgetToolCopies: (id) => toolArgCopies.forget(id), getSummaryDays: () => summaryDays }); // spec 087: sandboxOps is set below, before any IPC call
registerAttachmentsIpc({ dev, pickedFiles, getStageDir, sizeOf });
registerPreviousIpc({ browserGone, sessionsChanged: () => convSearch.dropKept(), folderListed: (key) => convSearch.dropKept(key), renameSessionOpFor, dev, agents, router, registry, agentState, getFolderStore: () => folderStore, getScheduler: () => scheduler, wsKey, resumeIdFor, forgetOpenSession, logActivity, addWorkspace, vsChatRefs, noteResumed, maskHistory, forgetToolCopies: (id) => toolArgCopies.forget(id) }); // spec 005 FR-411: Resume with replace forgets the replaced session's values
// spec 095 (T022): the conversation search. Scope from main's own agents and folder store; MCP values without a keychain prompt (as
// NotesOps); one cross-scan gate for what starts a Codex process; the matcher is the window's own file, loaded when first needed
const convGate = createReadGate<unknown>();
const convListings = new Map<string, Promise<unknown>>(); // FR-022: the folder listings running now, shared by scans
let convMatcher: { shown: ReturnType<typeof createShown>; search: SessionSearchApi } | undefined;
const convSearch = registerConvSearchIpc({
  hasSessions: () => agents.size > 0,
  scope: (stop, keptLists, onListing, onSessions) => buildScope({
    agents, router, store: folderStore, wsKey, resumeIdFor, appName: (id) => registry.get(id)?.displayName ?? id, vsUserDirs: () => vsUserDirsOf(dev),
    rememberChat: (agentId, ref) => { const m = vsChatRefs.get(agentId) ?? new Map<string, ChatFileRef>(); m.set(ref.summary.key, ref); vsChatRefs.set(agentId, m); }, // FR-012: View opens it
    values: { knownSecretValues: (key) => mcpStore?.knownSecretValues(key) ?? [], noPrompt: () => !mcpStore || mcpStore.noPrompt(), secretValuesFor: (id) => mcp.secretValuesFor(id), copilotValuesFor: (id) => mcp.copilotValuesFor(id) },
    firstSent: firstSentLookup, gate: convGate, keptLists, listings: convListings, onListing, onSessions, // FR-026: the box session's Codex titles, memory only
  }, stop),
  matcher: () => (convMatcher ??= { shown: createShown(rendererScript<ShownLibs>('mdplain.js')), search: rendererScript<SessionSearchApi>('sessionsearch.js') }),
});
registerCheckpointsIpc({ agents, getCheckpointStore: () => checkpointStore, busyStatus });
const worldsIpc = registerWorldsIpc({ simulator: SIMULATOR }); // spec 102 T022: installed worlds, read from disk after a re-check; no network
registerSchedulesIpc({ getScheduler: () => scheduler, getFolderStore: () => folderStore });
registerUsageIpc({ agents, getUsageStore: () => usageStore, getUsageTotalsStore: () => usageTotalsStore, usageLabel });
const newFolderIpc = registerNewFolderIpc({ addMany, getSettingsStore: () => settingsStore, asEffort, toRenderer }); // spec 093: create a folder from + Folder (clone, new repository, empty folder)
const charactersIpc = registerCharactersIpc({ dev, registry, router, getSettingsStore: () => settingsStore, openFolderKeys: () => [...agents.values()].map((a) => folderKeyOf(a)) }); // spec 096: the AI character maker and My characters
registerSettingsIpc({ getSettingsStore: () => settingsStore, getRunTheme: () => runTheme, clearRunTheme: () => { runTheme = undefined; }, characterIds: () => charactersIpc.ids() });
registerThemesIpc({ dev });
const harnessIpc = registerHarnessIpc({
  dev, registry, router, remoteOps, toRenderer, getWin: () => win, adaptersList,
  getSettingsStore: () => settingsStore,
  // spec 081 FR-013: the open sessions of an app's adapter. A session counts as open while its adapter holds it live.
  sessions: {
    count: (kind) => {
      const live = liveSessionsOf(kind);
      return {
        open: live.length,
        busy: live.filter((a) => lastStatus.get(a.id) === 'working').length,
        pendingPermissions: live.filter((a) => lastStatus.get(a.id) === 'needs-permission').length,
        heldPrompts: scheduler?.heldFor((s) => { const a = scheduleAgent(s); return !!a && router.adapterIdOf(a.id) === kind; }) ?? 0,
      };
    },
    // each running turn is interrupted first (stopTurnOp), then the session ends and stays resumable (endSessionOp does not interrupt by itself)
    endAll: async (kind) => {
      for (const a of liveSessionsOf(kind)) {
        scheduler?.stopLoopFor(a.id, 'session'); // spec 072 FR-007: ending the session ends its loop
        await stopTurnOp(opsDeps, a.id);
        await endSessionOp({ release: (k) => remoteOps.release(k), router }, a.id);
      }
    },
  },
  lockReleased: () => scheduler?.releaseHeld(),
});
/** Spec 081 FR-013: while an update of an app's adapter holds the lock, none of its sessions starts or resumes. */
const updateBlocks = (adapterId: string | undefined, live: boolean): string | undefined => (adapterId ? startHeldBy({ locked: harnessIpc.blocksStart(adapterId), live, name: SETUP_NAMES[adapterId as SetupKind] ?? adapterId }, 'start') : undefined);
registerActivityIpc({ getActivityStore: () => activityStore, getWin: () => win });
registerQuestionsIpc({ agents, router, elicitTracker });
/**
 * Spec 040 FR-015 (reused by spec 061 FR-015 and spec 043 FR-028): an agent app's one-shot text call: one prompt, no tools, no
 * session kept, an empty temp folder; Copilot's own MCP servers switched off by name. Undefined when the app has none.
 */
function oneShotFor(id: string): { name: string; generate: (prompt: string) => ReturnType<NonNullable<AgentAdapter['generateText']>> } | undefined {
  if (!registry.has(id)) return undefined;
  const ad = router.instance(id);
  if (typeof ad.generateText !== 'function') return undefined;
  const opts = id === 'copilot' ? { disabledMcpServers: copilotServerNames(copilotDir(dev)) } : {};
  return { name: registry.get(id)?.displayName ?? id, generate: (prompt: string) => ad.generateText!(prompt, opts) };
}
registerProfilesIpc({ agents, router, getAgentTrust: () => agentTrust, wsKey, ensureLive, oneShot: (id) => oneShotFor(id), profileFreshness });
registerSlashIpc({ agents, router, ensureLive }); // spec 073
registerNotesIpc({ getOps: () => notesOps }); // spec 083
// spec 111 T007: the team templates; the store is opened when first asked (never under the simulator: its channels are refused before this runs)
let teamsOps: TeamsIpcOps | undefined;
let teamStore: TeamTemplateStore | undefined;
const getTeamStore = (): TeamTemplateStore => (teamStore ??= new TeamTemplateStore(path.join(app.getPath('userData'), 'team-templates.json')));
// spec 111 T010: the create preview. The room key stays in main (never a path for the window); the team record counts a room's members (T011)
let teamOps: TeamOps | undefined;
const modelIpc = registerModelIpc({ agents, router, registry, getFolderStore: () => folderStore, wsKey, orgModel: (adapterId, model) => orgPolicies.model(adapterId, model) });
registerTeamsIpc({
  getOps: () => (SIMULATOR ? undefined : (teamsOps ??= new TeamsIpcOps({ store: getTeamStore }))),
  getTeamOps: () => (SIMULATOR ? undefined : (teamOps ??= new TeamOps({
    store: getTeamStore,
    adapters: () => adaptersList(false),
    models: (id) => modelIpc.modelsOf(id),
    defaultCapAiu: () => settingsStore?.defaultMaxAiCredits,
    // the key is the add flows' key (`resolveWorkspaceCwd`, `findAdded`); the saved limit is the folder store's, as the normal add path reads it
    // T011: the not-started members, the one write (record and names), then the office; a team member is never started here
    create: {
      room: (key) => { const f = folderStore?.get(key); return { count: f?.team?.members.length ?? 0, savedCap: f?.maxAiCredits, team: f?.team, known: f !== undefined, sessionNames: f?.sessionNames?.map((x) => ({ ...x })) }; },
      exists: pathExists,
      build: addLazyMember,
      commit: (key, team, infos) => !!folderStore && folderStore.setTeamRecord(key, team, infos.map((i) => ({ src: i.adapterId ?? DEFAULT_ADAPTER, id: i.id, name: i.alias ?? '' }))),
      place: (info) => { router.bind(info.id, info.adapterId ?? DEFAULT_ADAPTER); agents.set(info.id, info); },
      announce: (info) => toRenderer('agent:added', info),
      rollback: (key, previous, previousNames, removeRoom) => !!folderStore && folderStore.restoreTeamRecord(key, previous, previousNames, removeRoom),
      unplace: (id) => { agents.delete(id); agentState.remove(id); router.unbind(id); },
    },
    resolveTarget: (t) => resolveTargetFrom(t, {
      agents: () => agents.values(), wsKey, resolveCwd: resolveWorkspaceCwd, savedCap: (key) => folderStore?.get(key)?.maxAiCredits, teamCount: (key) => folderStore?.get(key)?.team?.members.length ?? 0,
      pick: async () => {
        if (dev.DURBAR_PICK) { const first = dev.DURBAR_PICK.split(path.delimiter)[0]; return first || null; } // the dev hook of ipc/themes.ts: path.delimiter keeps C:\ paths whole
        const r = await dialog.showOpenDialog({ title: 'Choose the folder for the team', properties: ['openDirectory'] });
        return r.canceled || r.filePaths.length !== 1 ? null : r.filePaths[0];
      },
    }),
  }))),
});
// spec 116 T003: the office memory folder. The window never sends a path: main's own dialog, then `checkMemoryFolder` (`fs.realpathSync.native`), then a token.
let memoryOps: MemoryOps | undefined;
const getMemoryOps = (): MemoryOps | undefined => (SIMULATOR || !settingsStore ? undefined : (memoryOps ??= new MemoryOps({
    store: () => settingsStore,
    pick: () => pickFolder(dev, 'Choose your office memory folder'),
    flavor: { path, platform: process.platform === 'win32' || process.platform === 'darwin' ? process.platform : 'linux' },
    ctx: () => nodeMemoryCtx(fs, {
      home: os.homedir(), userData: app.getPath('userData'),
      env: { appData: process.env.APPDATA, localAppData: process.env.LOCALAPPDATA, xdgConfigHome: process.env.XDG_CONFIG_HOME, xdgDataHome: process.env.XDG_DATA_HOME, systemRoot: process.env.SystemRoot, programData: process.env.ProgramData, programFiles: process.env.ProgramFiles, programFilesX86: (({ 'ProgramFiles(x86)': v }) => v)(process.env) },
      // the agent apps' own homes, read as the rest of Durbar reads them (`copilotHomeDir`, `defaultProfileEnv`, `CODEX_HOME`)
      agentHomes: [copilotHomeDir(process.env, os.homedir()), defaultProfileEnv(process.env, os.homedir()).claudeConfigDir, process.env.CODEX_HOME || path.join(os.homedir(), '.codex')],
    }),
    // every workspace member, not only the first folder; an unreadable workspace file refuses the link
    officeFolders: () => collectOfficeFolders([...agents.values()].map((a) => ({ key: wsKey(a), folders: rootsOf(a), workspaceFile: a.workspaceFile })), folderStore?.list().map((f) => f.workspace) ?? [], cappedWorkspaceReader(fs, memoryGitFlags(fs.constants), codeWorkspaceFoldersFromText, (p) => fs.realpathSync.native(p))),
    remote: (real) => memoryGitRemote(fs, memoryGitFlags(fs.constants), path.join, real),
    changed: () => toRenderer('memory:changed', memoryOps?.status()),
  })));
// spec 116 T009 (FR-022), spec 114 T011: what goes in front of a session's first typed message is one chain of sources (`src/main/firstmessage.ts`): the
// rules parts and the memory note; the memory note's sent-state is in userData (`memory-note-sent.json`). The chain does not depend on the memory being on.
// spec 114 T015: the rules sources are in the chain (the switch that kept them out until the composer line existed is gone): the composer line shows them before they go (FR-024)
let firstMessage: FirstMessage | undefined;
let noteSent: NoteSentStore | undefined;
// spec 114 T018 (FR-026): the same rules sources feed the chain and the stale check; the check only pushes `rules:stale`, it never sends
let rulesChain: { sources: FirstSource[]; stale: ReturnType<typeof rulesStale> } | undefined;
const getRulesChain = (): { sources: FirstSource[]; stale: ReturnType<typeof rulesStale> } | undefined => {
  if (SIMULATOR || !rulesStore) return undefined;
  if (!rulesChain) {
    const src: RulesSourceDeps = {
      state: () => (rulesStore as RulesStore).state(),
      sent: firstSentRecord.sent, keyOf: firstSentRecord.keyOf, sameKey: firstSentRecord.sameKey,
      floorOf: (id) => { const a = agents.get(id); const f = a ? folderStore?.floorOfFolder(wsKey(a)) : undefined; const n = f ? folderStore?.floors().floors.find((x) => x.id === f)?.name : undefined; return f && n !== undefined ? { id: f, name: n } : undefined; },
    };
    const sources = rulesSources(src);
    const stale = rulesStale({ rules: sources, src, record: firstSentRecord, live: () => [...agents.keys()], /* every main chat, a restored one that has not started too: the record is keyed by its saved session id (Codex: the thread id, `resumeIdFor` falls back to it) */ floors: () => folderStore?.floors().floors ?? [], push: (v) => toRenderer('rules:stale', v) });
    rulesChain = { sources: [...sources, stale.source], stale };
  }
  return rulesChain;
};
const rulesStaleCheck = { ask: () => { try { getRulesChain()?.stale.ask(); } catch { /* the note is only a note */ } }, check: () => { try { getRulesChain()?.stale.check(); } catch { /* the note is only a note */ } }, snapshot: () => { try { getRulesChain()?.stale.snapshot(); } catch { /* as above */ } } };
const getFirstMessage = (): FirstMessage | undefined => (SIMULATOR ? undefined : (firstMessage ??= new FirstMessage([
  ...(getRulesChain()?.sources ?? []),
  memorySource({
    roots: (id) => getMemoryOps()?.readRoots(startingFolders(agents.get(id) as AgentInfo)) ?? [],
    startRoots: (id) => noteStartRoots.of(id),
    names: (dir) => fs.readdirSync(dir), // ONE readdir of the top level: names only, no file is opened (FR-050)
    keyOf: (id, folder) => { const app = appIdOf(id); return app ? fingerprint(app, resumeIdFor(id), folder) : undefined; }, // the memory folder is part of the key
    sent: noteSentStore(),
  }),
], { skipped: (id) => firstSentRecord.skipped(id) })));
registerMemoryIpc({ getOps: getMemoryOps, firstMessagePreview: (id, opts) => (agents.has(id) ? getFirstMessage()?.preview(id, opts) : undefined), rulesSkip: (id) => (agents.has(id) ? firstSentRecord.skip(id) : { ok: false }), rulesStaleAsk: () => rulesStaleCheck.ask() });
registerOrgPolicyIpc({ view: () => orgPolicies.view() });
registerSelfUpdateIpc({ getSelfUpdater: () => selfUpdater }); // spec 118 FR-024: version-only channels
registerAdaptersIpc({ adaptersList });
const sandboxOps = registerSandboxIpc({ agents, router, getSettingsStore: () => settingsStore, readyAdapterIds }); // spec 087
router.onEvent((e) => sandboxOps.onEvent(e)); // spec 087 FR-007a: Continue only answers a note main forwarded
registerFoldersIpc({ browserGone, agents, router, agentState, getFolderStore: () => folderStore, getScheduler: () => scheduler, vsChatRefs, wsKey, forgetSandboxNote: (id) => sandboxOps.forget(id), forgetToolCopies: (id) => toolArgCopies.forget(id), getNotesOps: () => notesOps });
registerFloorsIpc({ agents, getFolderStore: () => folderStore, wsKey, getRulesStore: () => rulesStore, rulesStale: rulesStaleCheck });
registerRulesIpc({ getStore: () => rulesStore }); // spec 114 T004
/* Spec 061: a folder's own agent setup (scan, decide, explain), window-only (FR-013); the pure handler bodies are unit-tested. */
registerFolderSetupIpc({
  store: () => folderSetupStore,
  dirsOf: (key) => {
    const a = [...agents.values()].find((x) => wsKey(x) === key);
    return a ? (a.folders?.length ? a.folders : [a.cwd]) : undefined;
  },
  explainer: () => {
    // FR-015: the first installed app that answers one prompt with no tools; Copilot first (its `auto` is the cheapest)
    for (const id of ['copilot', 'claude', 'codex']) {
      const g = oneShotFor(id);
      if (g) return g;
    }
    return undefined;
  },
  afterDecide: (key) => {
    const out: Record<string, boolean> = {};
    for (const a of agents.values()) {
      if (wsKey(a) !== key) continue;
      const on = !!folderSetupStart(key, a.folders ?? [a.cwd], router.adapterIdOf(a.id) ?? a.adapterId ?? registry.defaultId).rules;
      a.folderRules = on || undefined;
      out[a.id] = on;
    }
    return out;
  },
});

/** Spec 052 FR-087: where the window opens: the saved place and size on a display it still fits, else 1440x900. Dev screenshot runs keep the default. */
function initialPlacement(): ReturnType<typeof placeWindow> {
  const saved = dev.DURBAR_SHOT || dev.DURBAR_DRIVER ? undefined : appState?.window;
  return placeWindow(saved, saved ? screen.getDisplayMatching(saved).workArea : undefined);
}

/** FR-087: remember the window's normal (not maximized) place and size and whether it was maximized. */
function saveWindowState(w: BrowserWindow): void {
  if (dev.DURBAR_SHOT || dev.DURBAR_DRIVER || w.isDestroyed() || w.isMinimized() || w.isFullScreen()) return;
  appState?.setWindow({ ...w.getNormalBounds(), maximized: w.isMaximized() });
}

/** Spec 052 FR-090: main agents in the middle of a turn (working, thinking, or waiting for an answer inside the turn). */
function workingCount(): number {
  let n = 0;
  for (const id of agents.keys()) {
    const st = agentState.get(id)?.state;
    if (busyStatus(id) || st === 'working' || st === 'thinking') n++;
  }
  return n;
}
/** FR-090: true once the user chose Quit (or nothing was working), so later close and quit events do not ask again. */
let quitConfirmed = false;
let quitAsking = false;
/** Asks once whether to quit while agents work; resolves true for Quit. Cancel is the default and the Escape answer. */
async function confirmQuit(): Promise<boolean> {
  const n = workingCount();
  if (n === 0 || dev.DURBAR_SHOT || dev.DURBAR_DRIVER) return true;
  if (quitAsking) return false;
  quitAsking = true;
  try {
    const q = quitMessage(n);
    const opts = { type: 'warning' as const, buttons: ['Quit', 'Cancel'], defaultId: 1, cancelId: 1, noLink: true, title: 'Agent Durbar', message: q.message, detail: q.detail };
    const r = win && !win.isDestroyed() ? await dialog.showMessageBox(win, opts) : await dialog.showMessageBox(opts);
    return r.response === 0;
  } finally {
    quitAsking = false;
  }
}

function createWindow(): void {
  quitConfirmed = false; // macOS: a window opened again after the last one closed asks again when its agents work
  const place = initialPlacement();
  win = new BrowserWindow({
    ...place.bounds,
    useContentSize: !place.restored, // the default is the office's content size; a restored window gets back its outer bounds
    minWidth: 640,
    minHeight: 480,
    title: 'Agent Durbar',
    backgroundColor: '#f6f1e7',
    ...windowChrome(process.platform), // spec 052 FR-085: macOS hides the title bar; the top bar is the drag area (styles.css)
    // spec 008 FR-093: test runs ask for exact sizes (1440x900, 1280x800); macOS otherwise clamps a window to its screen (CI: 677 px tall)
    ...(dev.DURBAR_DRIVER || dev.DURBAR_SHOT ? { enableLargerThanScreen: true } : {}),
    // spec 008 FR-025: Windows and macOS take the icon from the .exe/.icns; Linux needs it on the window
    ...(process.platform === 'linux' ? { icon: path.join(__dirname, '..', 'icon.png') } : {}),
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      ...(dev.DURBAR_DRIVER || dev.DURBAR_SHOT ? { backgroundThrottling: false } : {}), // FR-103: test runs only; the app keeps saving power when hidden
    },
  });
  // Links never navigate this window or open new windows; chat links go through app:openExternal (http/https only).
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  // spec 045 FR-004: only the app's own page, never another local file (it would get the preload bridge) or a web page
  const INDEX_HTML = path.join(__dirname, '..', 'renderer', 'index.html');
  const guardNav = (e: { preventDefault(): void }, url: string): void => {
    if (!navigationAllowed(url, INDEX_HTML)) e.preventDefault();
  };
  win.webContents.on('will-navigate', guardNav);
  win.webContents.on('did-start-loading', () => browser.detachAll()); // spec 080: a page that loads again has forgotten its Browser tab; no view stays on top of it
  win.webContents.on('will-redirect', guardNav);
  // spec 045 FR-005: Electron grants web permissions by default; this page needs only clipboard writes (Copy buttons) and notifications (spec 052 FR-059)
  win.webContents.session.setPermissionRequestHandler((_wc, permission, done) => done(permissionAllowed(permission)));
  win.webContents.session.setPermissionCheckHandler((_wc, permission) => permissionAllowed(permission));
  // DURBAR_SIM=N: simulated live agents (fake events, no sessions, no AI credits). See src/renderer/sim.ts.
  // spec 010 FR-022: the same rule as main's guard (simulatorOn), so the window never simulates while main answers for real
  const query: Record<string, string> = {};
  if (SIMULATOR) {
    query.sim = String(simulatorCount(dev));
    if (autopilotOn()) query.simautopilot = '1'; // spec 099: the simulator offers Autopilot only when main says it is on
    if (dev.DURBAR_SIM_FREEZE === '1') query.simfreeze = '1';
    if (dev.DURBAR_SIM_ROOMS) query.simrooms = dev.DURBAR_SIM_ROOMS;
    if (dev.DURBAR_SIM_FLOORS === '1' || dev.DURBAR_SIM_FLOORS === 'ground') query.simfloors = dev.DURBAR_SIM_FLOORS; // spec 092 T010: 'ground' = the same three floors with every folder on the Ground floor
    if (/^[1-5]$/.test(dev.DURBAR_SIM_CRASH ?? '')) query.simcrash = dev.DURBAR_SIM_CRASH as string; // spec 006 FR-046: a faked crash marker with N interrupted sessions
    if (dev.DURBAR_THEME && /^[a-z0-9_-]{1,64}$/.test(dev.DURBAR_THEME)) query.theme = dev.DURBAR_THEME; // spec 036 FR-005: the simulator's settings carry it
    if (dev.DURBAR_SIM_TITLES === '1') query.simtitles = '1'; // spec 001/002 deltas 2026-10-18: main agents with session titles
    if (/^[0-3]$/.test(dev.DURBAR_SIM_PLACES ?? '')) query.simplaces = dev.DURBAR_SIM_PLACES as string; // spec 024 FR-026: custom places seeded in the simulator
    if (dev.DURBAR_SIM_FLOORS_OFF) query.floorsoff = dev.DURBAR_SIM_FLOORS_OFF.slice(0, 200);
    if (simClock.query) query.simclock = simClock.query; // spec 001 FR-084: a pinned page clock for screenshots
  }
  if (dev.DURBAR_DOOR === '1') query.door = '1'; // spec 052 FR-191: Your door (the Needs you panel) is behind a flag until the owner's look
  if (dev.DURBAR_BRAIN === '1' || dev.DURBAR_BRAIN === '0') query.brain = dev.DURBAR_BRAIN; // spec 106 T426: a run override of Settings > Brain view (development runs only), never saved
  win.on('focus', () => win?.flashFrame(false)); // spec 052 FR-059: the taskbar flash stops when you come back
  {
    // spec 052 FR-085 / FR-087 / FR-090: on macOS closing the window hides it (the agents keep running; ⌘Q quits);
    // elsewhere it asks first while agents work (closing ends their sessions); either way the window's place is remembered
    const w = win;
    w.on('close', () => convSearch.cancelAll()); // spec 095 FR-023: closing (or hiding) the window stops a conversation search
    w.on('close', (ev) => {
      if (hideOnClose(process.platform, quitting)) {
        ev.preventDefault();
        saveWindowState(w);
        if (w.isFullScreen()) {
          w.once('leave-full-screen', () => w.hide()); // hiding a full-screen window would leave an empty Space
          w.setFullScreen(false);
        } else w.hide();
        return;
      }
      if (!quitConfirmed && workingCount() > 0 && !dev.DURBAR_SHOT && !dev.DURBAR_DRIVER) {
        ev.preventDefault();
        void confirmQuit().then((ok) => {
          if (!ok) return;
          quitConfirmed = true;
          w.close();
        });
        return;
      }
      saveWindowState(w);
    });
    // the top bar drops the room it keeps for the traffic lights while the window is full screen (macOS only, see styles.css)
    w.on('enter-full-screen', () => toRenderer('window:fullScreen', true));
    w.on('leave-full-screen', () => toRenderer('window:fullScreen', false));
    // spec 052 FR-085 (#591): remember a zoom the system did itself, so the page's double-click message does not undo it
    w.on('maximize', () => noteWindowZoom(Date.now()));
    w.on('unmaximize', () => noteWindowZoom(Date.now()));
  }
  win.webContents.on('did-finish-load', () => agentState.clearPaused()); // a fresh page starts with nobody paused (Paused is window-only, spec 041 T014)
  // spec 059 FR-180: the restored desks' titles from the agent app's own listing, after the office is shown (once: the list is emptied), one folder per task
  win.webContents.once('did-finish-load', () => { const ids = titlesAfterLoad.splice(0); if (ids.length) void restoredTitlesOp({ agents, resumeIdFor, router, held: (id) => !!updateBlocks(id, false), push: (a) => toRenderer('agents:title', { id: a.id, title: a.title }) }, ids).catch(() => undefined); });
  // spec 081 FR-003, plan D6: the start check for agent-app updates runs once, after the office is shown and detection has finished (never on the simulator)
  // review on #721: a reload (or a crash) of the window drops any open-sessions dialog, so a lock waiting for its answer is released
  win.webContents.on('did-start-navigation', (d) => { if (d.isMainFrame && !d.isSameDocument) harnessIpc.releaseAsking(); });
  win.webContents.on('render-process-gone', () => harnessIpc.releaseAsking());
  // spec 118 FR-462 (T014): Durbar's own daily check starts in the same chain, after the office is shown and detection has finished (a failed detection does not stop it)
  win.webContents.once('did-finish-load', () => { void adaptersList(false).then(() => harnessIpc.checker.scheduleStart()).catch(() => undefined).then(() => selfUpdater?.start()); });
  void win.loadFile(INDEX_HTML, { query });
  // Dev: DURBAR_SHOT=/tmp/out.png [DURBAR_SHOT_SIZE=1280x800] [DURBAR_SHOT_CLICK=sim-1] saves a screenshot and quits.
  const shot = dev.DURBAR_SHOT;
  if (shot) {
    const m = /^(\d+)x(\d+)$/.exec(dev.DURBAR_SHOT_SIZE ?? '');
    if (m) win.setContentSize(Number(m[1]), Number(m[2]));
    const w = win;
    w.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        const click = dev.DURBAR_SHOT_CLICK;
        if (click) {
          await w.webContents.executeJavaScript(`document.querySelector('[data-id=${JSON.stringify(click)}]')?.click()`);
          await new Promise((r) => setTimeout(r, 600));
        }
        const img = await w.webContents.capturePage();
        fs.writeFileSync(shot, img.toPNG());
        app.quit();
      }, 1800);
    });
  }
}

app.whenReady().then(() => {
  powerMonitor.on('resume', () => mcp.signInRefresh.resumed()); // spec 058 FR-205: a wake from sleep puts every chat past the quiet-hour gap
  powerMonitor.on('resume', () => toRenderer('system:resumed', null)); // spec 030 FR-072: an empty model list is asked once more after a wake
  app.setAboutPanelOptions(aboutPanelOptions(app.getVersion())); // owner and contributors: src/shared/about.ts (spec 008 FR-018)
  // spec 052 FR-083, FR-164: a Mac menu from roles (Settings… ⌘,; File > Add Folder… ⌘O); no menu on Windows and Linux (no Reload or DevTools for users)
  const menu = appMenuTemplate(process.platform, {
    openSettings: () => {
      const w = win && !win.isDestroyed() ? win : undefined;
      if (!w) return;
      w.show();
      toRenderer('menu:settings', null);
    },
    openRepo: () => void shell.openExternal(REPO_URL),
    // spec 052 FR-164: File > Add Folder… / Add VS Code Workspace… press the page's own buttons (one code path, agents:addFolder / addWorkspaceFile)
    add: (kind) => {
      const w = win && !win.isDestroyed() ? win : undefined;
      if (!w) return;
      w.show();
      toRenderer('menu:add', kind);
    },
  });
  Menu.setApplicationMenu(menu ? Menu.buildFromTemplate(menu) : null);
  folderStore = new FolderStore(path.join(app.getPath('userData'), 'durbar-folders.json'));
  if (!SIMULATOR) {
    // a floor that is not in the folder store is an orphan: `dropOrphans` runs once `folderStore.load()` has read the floors (restoreFolders)
    rulesStore = new RulesStore(path.join(app.getPath('userData'), 'durbar-rules.json'), { isFloor: (id) => folderStore?.floors().floors.some((f) => f.id === id) === true });
    rulesStore.setOnChange(() => { toRenderer('rules:changed', rulesStore?.state()); rulesStaleCheck.check(); }); // spec 114 T018: a changed rule is compared with what each live chat got
  }
  folderStore.onListChange = () => getMemoryOps()?.recheck(); // spec 116 T008: a saved room added or removed re-checks the memory folder too
  settingsStore = new SettingsStore(path.join(app.getPath('userData'), 'durbar-settings.json'));
  settingsStore.load();
  // spec 118 FR-004: packaged builds only, never the simulator; the request only through makeFeedGet on the update session (FR-007, T507: updateFeedGet), the policy read each time (FR-005).
  // T014 (FR-462): started after the window's first load (below, after spec 081's start check); the window hears of each finished check; the release page only from main's feed.
  selfUpdater = new SelfUpdater({ packaged: app.isPackaged, simulator: SIMULATOR, source: loadUpdateSource(), running: app.getVersion(), policy: updatePolicy, store: () => settingsStore, get: updateFeedGet(), now: Date.now, timer: realSelfUpdateTimer, confirm: (o) => nativeConfirm(win, o), changed: (v) => toRenderer('selfupdate:changed', v), openExternal: (url) => shell.openExternal(url) });
  wireSelfUpdateResume(powerMonitor, () => selfUpdater); // spec 118 FR-462 (review of PR 2073): a wake from sleep looks again, so a clock jump past 24 h does not wait
  /* Dev/test theme seed (spec 036 FR-005): DURBAR_THEME=<id> makes the office open on that theme for the per-theme checks; invalid ids fall back in the renderer. */
  if (dev.DURBAR_THEME) runTheme = parseThemeId(dev.DURBAR_THEME);
  mcpStore = new McpStore(path.join(app.getPath('userData'), 'durbar-mcp.json'), safeStorageCodec);
  mcpCostStore = new McpCostStore(path.join(app.getPath('userData'), 'durbar-mcp-costs.json')); // spec 100: its own file, so a figure can never overwrite a server store that failed to load
  mcpCostStore.load();
  folderSetupStore = new FolderSetupStore(path.join(app.getPath('userData'), 'folder-setup.json')); // spec 061: digests and paths only
  mcpStore.load();
  usageStore = new UsageStore(path.join(app.getPath('userData'), 'durbar-tool-usage.json'));
  usageStore.load();
  usageTotalsStore = new UsageTotalsStore(path.join(app.getPath('userData'), 'durbar-usage-totals.json'));
  // spec 083: notes are masked with the folder's and the session's known secret values before they are stored (FR-005); the window is told which folder changed
  const notesFile = new NotesFile();
  const notesStore = new NotesStore(path.join(app.getPath('userData'), 'notes'), { onChanged: (fingerprint) => toRenderer('notes:changed', { fingerprint }) });
  notesOps = new NotesOps({
    agents, store: () => notesStore, resumeIdFor, adapterIdOf: (id) => router.adapterIdOf(id),
    folderValues: (key) => mcpStore?.knownSecretValues(key) ?? [], // FR-005: never decrypts, so no keychain prompt from a notes save
    sessionValues: (id) => sessionMaskValues({ noPrompt: () => mcpStore?.noPrompt() === true, secretValuesFor: (x) => mcp.maskValuesFor(x), copilotValuesFor: (x) => mcp.copilotValuesFor(x) }, id), // forSession could unlock the vault: only when it cannot; else the Copilot-list values alone (spec 069 FR-070)
    // FR-050..FR-055 (T041, T042): the .durbar/notes/notes.md mirror, only for a folder whose switch (`notesProject` in folders.json) is on
    file: () => notesFile, fileOn: (key) => !!folderStore?.get(key)?.notesProject, fileGit: (key) => folderStore?.get(key)?.notesProject === 'git', setFileOn: (key, on, git) => folderStore?.setNotesFile(key, on, git) === true,
    ignoreOwn: (key) => folderStore?.get(key)?.notesIgnoreOwn, setIgnoreOwn: (key, id) => folderStore?.setNotesIgnoreOwn(key, id) === true,
    valuesPending: () => !!mcpStore && !mcpStore.noPrompt(), // review of PR 931: a value still locked in the vault would leave the mask incomplete
    confirmNative: (kind, name, count) => nativeConfirm(win, notesConfirmText(kind, name, count)),
    // FR-048 (T034b): main shows the save dialog; the window never sends a path
    saveDialog: async (opts) => {
      const r = win && !win.isDestroyed() ? await dialog.showSaveDialog(win, opts) : await dialog.showSaveDialog(opts);
      return r.canceled || !r.filePath ? undefined : r.filePath;
    },
  });
  appState = new AppStateStore(path.join(app.getPath('userData'), 'durbar-app-state.json'));
  appState.load();
  summaryDays = new SummaryDays(path.join(app.getPath('userData'), 'durbar-summary-days.json'));
  summaryDays.load();
  const startedAt = Date.now();
  const quitAt = appState.quitAt;
  appState.setQuitAt(undefined); // spec 052 FR-089: a crash leaves no quit time, so it never shows a wrong "away" time
  activityStore = new ActivityStore(path.join(app.getPath('userData'), 'activity.json'));
  activityStore.load();
  sweepStaleStageDirs(os.tmpdir()); // spec 004 FR-010: staging folders a crash left behind
  sweepStaleTempDirs(os.tmpdir(), ACCOUNT_TEMP_PREFIXES, Date.now(), 3600_000); // spec 051 FR-022: account-probe and one-shot folders a quit left behind
  agentTrust = new AgentTrustStore(path.join(app.getPath('userData'), 'durbar-agent-trust.json'));
  agentTrust.load();
  usageTotalsStore.load();
  restoreFolders();
  // spec 006 FR-038..FR-040: markers left by earlier runs mean they did not end normally; the card offers the sessions that were mid-turn.
  // None under the simulator; removed on every normal exit (will-quit and the process exit hook, inside installCrashMarker).
  const cmi = installCrashMarker({ simulator: SIMULATOR, dir: app.getPath('userData'), onWillQuit: (fn) => app.on('will-quit', fn), onExit: (fn) => process.once('exit', fn) });
  if (cmi) {
    crashMarker = cmi.marker;
    const restored = [...agents.values()].map((a) => ({ id: a.id, adapterId: router.adapterIdOf(a.id) ?? DEFAULT_ADAPTER, resumeLast: !!a.resumeLast, folderName: a.label || a.name }));
    const found = interruptedFrom(cmi.began.marker, restored);
    interrupted = found.items.length ? found : null;
  }
  {
    // spec 017 FR-031: read through the old caps and the `.bad` rule; its `closed` flags are ignored; the file goes when its queue is empty
    const dfile = path.join(app.getPath('userData'), 'durbar-doors.json');
    const loaded = loadHeld(dfile);
    if (loaded.damaged) console.warn('[held] the old file of held prompts could not be read; it was kept aside as durbar-doors.json.bad');
    heldBefore = new HeldBeforeUpdate(loaded, {
      sessionOf: (key) => [...agents.keys()].find((id) => resumeIdFor(id) === key),
      scheduleExists: (id) => !!id && !!scheduler?.doc.schedules.some((x) => x.id === id),
      release: (run) => (scheduler ? scheduler.releaseDoorRun(run.scheduleId, run.prompt) : Promise.resolve('failed' as const)),
      persist: (doc) => persistHeld(dfile, doc),
      discardBad: () => discardAside(dfile),
      changed: () => toRenderer('heldmig:changed', heldBefore?.list()),
      stopped: (agentId, why) => toRenderer('heldmig:stopped', { id: agentId, why }),
    });
    setInterval(() => heldBefore?.retry(), 5000).unref(); // a coffee break that ends, or a sibling that frees the folder, moves a chosen Send on (retry does nothing without one)
  }
  {
    const file = path.join(app.getPath('userData'), 'durbar-schedules.json');
    scheduler = new Scheduler(loadSchedules(file, Date.now()), scheduleDeps(file));
    // spec 010 FR-025: the profile's saved schedules would send real prompts; under the simulator they are read, never run
    if (SIMULATOR) console.warn('[simguard] DURBAR_SIM: the scheduler is not started');
    else scheduler.start(); // missed once-runs are marked, intervals continue from now (spec 044 FR-002)
    // spec 052 FR-089: the Since you were away card, from the saved quit time and the runs the scheduler just marked missed
    sinceAway = buildSinceAway(quitAt, startedAt, scheduler.doc.schedules, (f) => folderStore?.get(f)?.label ?? folderNameOf(/\.code-workspace$/i.test(f) ? { workspaceFile: f, cwd: f } : { cwd: f })) ?? null;
  }
  createWindow();
  // Dev/headless convenience: DURBAR_OPEN="/path/a:/path/b" starts agents (read-only) on launch.
  const open = (dev.DURBAR_OPEN ?? '').split(path.delimiter).filter((p) => p && fs.existsSync(p));
  if (open.length && SIMULATOR) console.warn('[simguard] DURBAR_SIM: DURBAR_OPEN is ignored (it would start real sessions)'); // spec 010 FR-025
  else if (open.length) void addMany(open, validMode(dev.DURBAR_PERM));
  // Dev/test: DURBAR_DRIVER=/path/driver.js runs a UI-driving script against the real window + adapter.
  // The module exports async (ctx) => void with ctx = { win, addMany, shot(file, { quality }?), js(code), sleep(ms), waitFor(expr, ms) }.
  if (dev.DURBAR_DRIVER) {
    const ctx = {
      get win() {
        return win as BrowserWindow;
      },
      addMany,
      /** Spec 010 FR-026: the adapters main has created; under the simulator only stand-ins (`simBlocked`), if any. */
      createdAdapters: () => router.created().map((a) => ({ id: a.id, simBlocked: isSimBlocked(a) })),
      /** Spec 010 FR-030: child processes main tried to start under the simulator (each refused); undefined without it. */
      childProcessAttempts: () => childSeal?.tried(),
      /** Spec 010 FR-032: the IPC channels main refused under the simulator since startup (none on a plain start). */
      simRefused: () => simRefusedChannels(),
      /** Spec 080: the session browsers main holds (state only: address, memory note, ...), and what End session does to one (the simulator's End never reaches main). */
      browserStates: () => browser.liveIds().map((id) => browser.stateOf(id)),
      browserGone: (id: string) => browser.destroy(id),
      /** Spec 080 T026: a session browser's page tabs, as the window gets them. */
      browserTabs: (id: string) => browser.tabsOf(id),
      js: <T>(code: string): Promise<T> => (win as BrowserWindow).webContents.executeJavaScript(code, true) as Promise<T>,
      sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
      /** One capture path for every picture (spec 101: the macOS room is closed under `shots:docs`): a `.jpg` file is written as a JPEG, `quality` 1..100 (default 60), anything else as a PNG. */
      shot: (file: string, o?: { quality?: number }) => captureWithoutRoom((code) => (win as BrowserWindow).webContents.executeJavaScript(code, true), async () => { const img = await (win as BrowserWindow).webContents.capturePage(); fs.writeFileSync(file, /\.jpe?g$/i.test(file) ? img.toJPEG(Math.min(100, Math.max(1, Math.round(o?.quality || 60)))) : img.toPNG()); }, dev.DURBAR_DOC_SHOTS === '1'),
      waitFor: async (expr: string, ms = 120000) => {
        const end = Date.now() + ms;
        while (Date.now() < end) {
          if (await (win as BrowserWindow).webContents.executeJavaScript(`!!(${expr})`)) return true;
          await new Promise((r) => setTimeout(r, 50)); // spec 008 FR-096: a wait ends as soon as the page is ready
        }
        return false;
      },
    };
    win?.webContents.once('did-finish-load', () => {
      const driver = require(dev.DURBAR_DRIVER as string) as (c: typeof ctx) => Promise<void>;
      // spec 008 FR-090: a failing driver exits 1, so CI on every OS sees it without reading the log
      let failed = false;
      void driver(ctx).catch((err) => { failed = true; console.error('DRIVER FAILED', redact(err instanceof Error ? err.stack ?? err.message : err)); }).finally(() => void router.disposeAll().finally(() => app.exit(failed ? 1 : 0))); // FR-066: read, not shown
    });
  }
  // macOS: a click on the Dock icon brings back the hidden window (FR-085), or opens a new one
  app.on('activate', () => {
    if (win && !win.isDestroyed()) win.show();
    else createWindow();
  });
});

// One before-quit handler, in order (a second handler would run even after the first one called preventDefault):
// 1. spec 052 FR-090: agents still working? Ask Quit / Cancel once (the window's close handler shares the answer).
// 2. spec 052 FR-087 / FR-089: remember the window and the quit time.
// 3. spec 054 FR-011: remote control is turned off on GitHub before the app quits (best effort, at most 3 s);
// 4. spec 052 FR-085: on macOS the window only hides and window-all-closed does not fire on ⌘Q, so the agents are ended here (at most 3 s).
let remoteReleased = false;
let quitNoted = false;
let disposedOnQuit = false;
/** Spec 093 FR-043: a running clone is ended and its folder removed (at most 5 s) before the app quits; asked once. */
let newFolderEnded = false;
app.on('before-quit', (ev) => {
  convSearch.cancelAll(); // spec 095 FR-023: a conversation search stops on quit (also when the quit is then cancelled)
  if (!quitConfirmed) {
    if (workingCount() > 0 && !dev.DURBAR_SHOT && !dev.DURBAR_DRIVER) {
      ev.preventDefault();
      void confirmQuit().then((ok) => {
        if (!ok) return;
        quitConfirmed = true;
        app.quit();
      });
      return;
    }
    quitConfirmed = true;
  }
  scheduler?.flush(); // spec 044 FR-037: a fold-only change of the run log is written now
  quitting = true; // only once the quit is confirmed: after a Cancel, closing the window on macOS still only hides it
  scheduler?.endAllLoops('app-closed'); // spec 072 FR-008: before disposeAll, whose `stopped` events would say "the session has ended"
  if (!quitNoted) {
    quitNoted = true;
    if (win && !win.isDestroyed()) saveWindowState(win);
    appState?.setQuitAt(Date.now());
  }
  if (!newFolderEnded && newFolderIpc.busy()) {
    newFolderEnded = true;
    ev.preventDefault();
    void newFolderIpc.quit().catch(() => undefined).finally(() => app.quit());
    return;
  }
  const release = !remoteReleased && remoteOps.ids().length > 0;
  const dispose = !disposedOnQuit && disposeOnQuit(process.platform);
  if (!release && !dispose) return;
  ev.preventDefault();
  remoteReleased = true;
  disposedOnQuit = true;
  const capped = (p: Promise<unknown>): Promise<unknown> => Promise.race([p, new Promise((r) => setTimeout(r, 3000))]);
  void (release ? capped(Promise.all(remoteOps.ids().map((id) => remoteOps.release(id)))) : Promise.resolve())
    .then(() => (dispose ? capped(router.disposeAll()) : undefined))
    .catch(() => undefined)
    .finally(() => app.quit());
});
app.on('will-quit', () => {
  charactersIpc.shutdown(); // spec 096 *Edge cases*: a generation in progress is cancelled; nothing is saved
  worldsIpc.shutdown(); // spec 102: no read starts after quit
  scheduler?.flush(); // spec 044 FR-037: a fold counted during the 3 s dispose window of before-quit
  void destroyAllViews(); // spec 080 FR-023: the session browsers (none exist until the browser pane lands)
  usageStore?.flush();
  usageTotalsStore?.flush();
  activityStore?.flush();
  if (stageDir) fs.rmSync(stageDir, { recursive: true, force: true });
  sweepMcpConfigs(); // spec 012 FR-165: a Claude CLI still running keeps no mcp-config.json (env and header values) behind
});

app.on('window-all-closed', () => {
  scheduler?.endAllLoops('app-closed'); // spec 072 FR-008: the sessions are disposed next (and off a Mac the app quits)
  void router.disposeAll().finally(() => {
    if (process.platform !== 'darwin') app.quit();
  });
});
