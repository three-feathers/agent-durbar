# Feature Specification: Simulator and developer/test hooks

<!-- specs-index (the row of the generated specs index; npm run specs:index shows it)
group: index
title: Simulator and dev/test hooks
status: built
-->

**Feature Branch**: `010-simulator` (reverse-engineered; milestones 2-6)
**Created**: 2026-10-16
**Status**: Implemented (reverse-engineered from `src/renderer/sim.ts`, `main.ts`, `scripts/e2e-driver.js`, README, CONTRIBUTING)
**Input**: "Develop and test the whole UI with 10-15 fake agents and no AI credits, through the same code path as real agents."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - 15 simulated agents, zero credits (Priority: P1)

`DURBAR_SIM=15 npm start` (or `dist/renderer/index.html?sim=15` in a browser) shows 15 agents in several rooms with working/thinking/waiting/error/done/idle states, helpers, usage and canned chat turns; no session starts.

**Acceptance Scenarios**:

1. **Given** `DURBAR_SIM=15`, **When** the app starts, **Then** 15 desks show and the badge reads "Simulated agents" with the tooltip "Fake events, no sessions started, no AI credits used". *(re-verified 2026-10-16: 15 desks, Electron under xvfb)*
2. **Given** `DURBAR_SIM_FREEZE=1`, **When** running, **Then** no background activity ticks (stable screenshots). *(read:; frozen runs were used for the 2026-10-16 measurements)*
3. **Given** `?seed=N`, **When** loaded, **Then** the roster activity is reproducible (seeded `mulberry32`, default 7). *(read:)*

---

### User Story 2 - Exercise every UI feature without a login (Priority: P1)

The simulated bridge implements the whole `DurbarApi`: send (canned turn), stop, end, permission approve/deny/remember/revoke, attachment staging, model list, new session, hide/remove folders, previous sessions, resume, VS Code chat list/view.

**Acceptance Scenarios**:

1. **Given** a simulated agent waiting for permission, **When** I Approve for this session, **Then** the chip appears and the next matching request is auto-approved. *(sim:, screenshots m5-perm-*)*
2. **Given** "Resume" on the sample folder, **When** pressed, **Then** a canned history replays. *(sim:)*

---

### User Story 3 - Repeatable screenshots and scripted UI runs (Priority: P2)

Developers capture screenshots at fixed sizes and drive the real window with scripts.

**Acceptance Scenarios**:

1. **Given** `DURBAR_SHOT=/tmp/out.png DURBAR_SHOT_SIZE=1280x800 [DURBAR_SHOT_CLICK=sim-1] DURBAR_SIM=15 npm start`, **When** run, **Then** a PNG of the window is written and the app quits. *(read:; same hook family re-verified through `DURBAR_DRIVER`)*
2. **Given** `DURBAR_DRIVER=<script>`, **When** the window has loaded, **Then** the script receives `{ win, addMany, js, sleep, shot, waitFor }` and the app exits when it finishes. *(re-verified 2026-10-16 with `specs/001-.../quickstart.md`)*

---

### Edge Cases

- `?sim=` values are clamped to 1-40; the demo `n` parameter to 8-15. `[IMPLEMENTED]` read:
- Under `prefers-reduced-motion` or `simfreeze` no timers animate. `[IMPLEMENTED]` read:
- Simulated attachments never touch the disk in the simulator; staging is faked. `[IMPLEMENTED]` read:
- The **Demo** toggle (static sample office) still works next to the simulator. `[IMPLEMENTED]` read:

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001** `[IMPLEMENTED]` re-verified 2026-10-16: The simulator emits **normalized `AgentEvent`s** through the same `onLiveEvent` path as the Copilot adapter (it implements `DurbarApi`); no Electron main logic, SDK or network is involved.
- **FR-002** `[IMPLEMENTED]` read: Options: `sim=N`, `simfreeze=1`, `simrooms=solo`, `seed=N`, `density=full|roomy|card|mini|micro` (forces a density), `open=<agent id>`, `view=list`, `n=` (demo roster size).
- **FR-003** `[IMPLEMENTED]` read: Electron env mapping: `DURBAR_SIM`, `DURBAR_SIM_FREEZE`, `DURBAR_SIM_ROOMS` -> query string.
- **FR-004** `[IMPLEMENTED]` read: Other hooks: `DURBAR_USER_DATA` (isolate userData/saved folders; it wins over the default profile folder, spec 008 FR-034, where a dev run otherwise uses `agent-durbar-dev`), `DURBAR_OPEN=a:b` and `DURBAR_PERM` (start agents on launch), `DURBAR_PICK=a:b` (answer the attach picker), `DURBAR_LOG=file.jsonl` (every normalized event and what is handed to the SDK), `DURBAR_VSCODE_USER_DIR` (point the chat reader at fixtures), `DURBAR_DRIVER` with `PHASES=dry|fake|ask|ro|att|m5|real`.
- **FR-005** `[IMPLEMENTED]` test: Synthetic fixtures for history and VS Code chat readers live in `scripts/fixtures/`; none contains real user data.
- **FR-006** `[IMPLEMENTED]` read: Real-session driver phases (`ask`, `ro`, `att`, `real`) spend credits and are run by hand only; `fake` and `m5` use synthetic events through the real main process and spend none.
- **FR-007** ~~`[KNOWN GAP]`~~ closed 2026-10-21 (see Changes): The simulator and e2e driver are **not run by `npm test` or CI**; UI regressions are caught only by hand. (Same gap as feature 001 FR-015.) (Task T020.)
- **FR-008** `[IMPLEMENTED]` (2026-10-19, T021) `scripts/e2e-driver.js` takes its paths from `E2E_DIR` (default `<temp>/durbar-e2e`), `E2E_SHOTS`, `E2E_LOGS`, `E2E_HELLO` and `E2E_NOTES`, and creates the shot and log folders. Before, it hard-coded `/workspace/...` paths. `read:`
- **FR-009** ~~`[KNOWN GAP]`~~ closed by FR-020 (see Changes): The dev hooks are compiled into **release builds** (they are environment-variable driven, with no `app.isPackaged` guard). `DURBAR_DRIVER` loads an arbitrary module into the main process and `DURBAR_LOG` writes event content to a file; anyone who can set the app's environment can already run code as the user, so the risk is low, but constitution III prefers dev-only hooks. `read:` (Task T022.)
- **FR-010** `[KNOWN GAP]` The simulator's behavior is hand-written and can drift from what the real adapter emits (for example it never reproduces real timing, SDK errors or sub-agent identity quirks). Real behavior is covered only in feature 013. `read:`
- **FR-011** `[IMPLEMENTED]` (2026-10-19, T021) `smoke.ts` defaults to `<temp>/durbar-test/{hello-app,notes-app}` (overridable with `SMOKE_FOLDERS`); before, it hard-coded `/workspace/durbar-test/...`. `read:` (not run: the smoke costs a prompt)

### Key Entities

- **SimAgent**: info, room, state, intent, prompt, helpers, files, pending permission, grants.
- **Driver context**: `{ win, addMany, js, sleep, shot, waitFor, createdAdapters, childProcessAttempts, simRefused }` (2026-10-22: `createdAdapters()`, the adapters main has created, each `{ id, simBlocked }`; `childProcessAttempts()`, the child processes main tried to start under the simulator, each refused (FR-030); 2026-10-23: `simRefused()`, the channels main has refused under the simulator since startup (FR-032)).

## Success Criteria *(mandatory)*

- **SC-001**: Starting the app with `DURBAR_SIM=15` creates no Copilot, Claude Code or Codex adapter, client or session, and no IPC call from the window (simulator bridge or real preload API) reaches one (2026-10-22: FR-022..FR-026, FR-029..FR-031: no detection probe or other child process either; `test:` `test:simguard`, `sim:` `check:sim-guard`). Before that delta: read only, the adapter was created and `getClient` was lazy.
- **SC-002**: A developer can reproduce the 1440x900 and 1280x800 screenshots in the README with the documented commands (sim:).

## Assumptions

- Developers have `xvfb-run` on Linux for headless runs; macOS/Windows developers use a visible window.

## Changes

### 2026-10-29: index status text kept from before the fixed status words (spec 021 FR-063)

The `status:` of the specs-index block used to read (moved here unchanged; the block now has one status word and a short note):

> implemented; delta 2026-10-19: one event shape check for the simulator and adapters (FR-021); delta 2026-10-22: the simulator never reaches a real agent app (FR-022..FR-032: main refuses every IPC channel but two (install routes, app version), creates no real adapter, runs no detection probe and starts no child process under `DURBAR_SIM`; incident on PR #505)


- **2026-10-17, spec 033 (floors), cross-reference.** `DURBAR_SIM_FLOORS=1` (`?simfloors=1`) seeds three floors and spreads the rooms over them; `DURBAR_SIM_FLOORS_OFF=<names>` (`?floorsoff=`) starts them off. The simulator's `+ Folder` now registers the new folder as a simulated (idle) agent so it has a floor and can be moved; it still sends no events until you write to it.
- **2026-10-25, spec 080 (session browser), delta to FR-023** (*decided by the coordinator under Ruben's delegation*). FR-023's open list is no longer only `harness:plans`, `app:version` and `window:titleDoubleClick`: the fifteen `browser:*` channels (`open`, `state`, `navigate`, `back`, `forward`, `reload`, `stop`, `bounds`, `visible`, `overlay`, `mute`, `openSystem`, `consentAccept`, `snapshot`, `leaveAnswer`) are on `SIM_OPEN_CHANNELS` in `src/main/simguard.ts`, each with its reason. Why: the simulator's window talks to its own stand-in API, but the session browser is a native view that only main can create, so the Browser tab calls the real preload API. They reach no adapter, router, scheduler or agent app: a view loads the simulator's own `durbar-sim:` test pages or an http(s) address typed in the window, and `browser:openSystem` opens nothing under the simulator. Under `DURBAR_SIM` main also accepts `sim-<n>` as a session id (the simulated agents exist only in the window; helpers are not top-level); outside it only the ids of `agents` count. `test:simguard` keeps its scan (an open handler may not name an adapter, router, scheduler or spawn) and limits the open list to three channels outside the `browser:` family.

### 2026-10-16: dev/test hooks are ignored in packaged builds (audit gap 2; closes FR-009 and T022)

**What was wrong.** Every `DURBAR_*` environment variable was honored by release builds. `DURBAR_DRIVER` loads an arbitrary module into the main process, `DURBAR_LOG` writes event content to a file, `DURBAR_OPEN`/`DURBAR_PERM` start agents (with a chosen permission mode) on launch, `DURBAR_PICK` answers the attachment picker without a dialog, `DURBAR_USER_DATA` redirects the profile. Anyone who can set the app's environment already runs code as the user, so the risk is low, but a shipped app should not carry a back door (constitution III).

**What is now required.**

- **FR-017** Dev/test hooks are the variables `DURBAR_SIM`, `DURBAR_SIM_FREEZE`, `DURBAR_SIM_ROOMS`, `DURBAR_USER_DATA`, `DURBAR_OPEN`, `DURBAR_PERM`, `DURBAR_PICK`, `DURBAR_LOG`, `DURBAR_DRIVER`, `DURBAR_SHOT`, `DURBAR_SHOT_SIZE`, `DURBAR_SHOT_CLICK`, `DURBAR_VSCODE_USER_DIR`, `DURBAR_COPILOT_DIR` (every `DURBAR_*` name; the list is not an allow-list, so new hooks are covered automatically).
- **FR-018** When `app.isPackaged` is true, **all** `DURBAR_*` variables are ignored, unless the explicit opt-in `DURBAR_DEV=1` (exactly the string `1`) is set. When the app is not packaged (`npm start`, `electron .`), behavior is unchanged and `DURBAR_DEV` is not needed.
- **FR-019** One module, `src/main/devhooks.ts` (pure, no Electron import), decides: `devEnv(env, isPackaged)` returns the variables the app may read. Main-process code reads hooks only from that object (never `process.env.DURBAR_*` directly). A packaged app started with `DURBAR_DEV=1` writes one line to stderr saying that developer hooks are active.
- **FR-020** Test: `npm run test:devhooks` (in `npm test`) checks the matrix (packaged/unpackaged x `DURBAR_DEV` unset/`1`/`true`/`0`) and scans `src/main` and `src/adapters` so that no file except `devhooks.ts` reads `process.env.DURBAR_*`. `[KNOWN GAP]` The simulator in a **plain browser** (`?sim=15` on `dist/renderer/index.html`) is not an Electron hook and stays available; it has no Node or bridge access.
- **Documented**: README "Developer hooks" and CONTRIBUTING say that packaged builds ignore the hooks, and how to turn them on (`DURBAR_DEV=1`) for debugging a release build. This is a developer switch, not a user feature.

### 2026-10-17: spec 024 simulator changes (cross-reference)

For spec [024](../024-office-places/spec.md): `bash`, `github`, `playwright` and `my-notes` calls take 1.5-4 s (seeded) unless the simulator is frozen, and the calls agents leave open take turns between those four. A simulator-only test hook `window.__durbarSimEmit(event)` lets a driver send one normalized event (used by `scripts/shots-024.js`); it exists only in simulator mode, which packaged builds do not start without `DURBAR_DEV=1`.

### 2026-10-19: one event shape check for the simulator and the adapters (sweep; task T023)

- **FR-021** `[IMPLEMENTED]` `src/adapters/eventguard.ts` (`eventProblems`) checks the normalized events: a known type, `sessionId`, `timestamp`, and the fields the renderer relies on per type (status values, tool call phases, non-negative usage numbers, a dollar figure only as an `estimate`, question and agent-profile shapes, and so on). `test:` `npm run test:simevents` runs the real simulator (three rosters, a question, a title, an unreported folder, one-agent folders) with fast timers, drives sends, mode switches and agent profiles, and requires every event to pass (11,210 events, 14 types, on 2026-10-19); the adapter contract suite applies the same check to every event of every registered adapter (fakes, Copilot, Claude, Codex). This narrows FR-010 (drift between the simulator and real adapters) to timing and behaviour; event shapes can no longer drift silently.

### 2026-10-21: known gaps revalidated

- **FR-007** closed. The simulator runs in CI:
  - `check:office` (15 agents at 1440x900 and 1280x800) and the theme geometry check run on every PR on Linux;
  - with #389 (in review), they also run on macOS and Windows runners, together with 18 simulator drivers (`scripts/ui-suite.js`).
- **FR-009** closed by FR-020: `npm run test:devhooks`, in `npm test`, checks that a packaged build ignores the dev hooks.
- **FR-010** narrowed. The real-account e2e (spec 062) now runs the real adapters on three OSes, which catches drift in the events those turns produce. Timing, errors and long sessions are still the simulator's own.

### 2026-10-22: the simulator never reaches a real agent app (incident on PR #505; tasks T024..T028)

**What was wrong.** Under `DURBAR_SIM` only the renderer is simulated: `app.js` swaps its `bridge` for the simulator, but the Electron main process keeps answering every IPC channel with the real adapters. On 2026-10-22 a simulator driver for PR #505 ran `bridge.generateProfile(...)` through the driver's `js()`. A page expression from a driver does not see `app.js`'s `const bridge`; the name resolved to the real preload API (`window.agentDurbar`), so main ran the real `profiles:generate` and spent 3-6 unintended Claude haiku prompts (`real:`; see `docs/agent-notes.md`). Every channel that starts or talks to an agent app had the same hole (`theme:generate`, sessions, resume, sign-in, installs, MCP calls, ...). The same was true outside IPC: the scheduler started on the profile's saved schedules, and `DURBAR_OPEN` started real sessions, under the simulator too. Constitution IV (no AI credits in development and tests) was only kept by the renderer's good behaviour.

**What is now required.** Defense in depth, decided in main, so that a page script, a driver or a future feature cannot get around it:

- **FR-022** `[IMPLEMENTED]` One definition of simulator mode for the main process: `simulatorOn(dev)` in `src/main/simguard.ts` (pure, no Electron) is true when the dev hook `DURBAR_SIM` (read through `devEnv`, FR-019) is a whole number above 0, the same rule the window uses to start the simulator (`main.ts` puts `?sim=N` on the page only then). A packaged build without `DURBAR_DEV=1` never has it (FR-018). `test:` `test:simguard`.
- **FR-023** `[IMPLEMENTED]` **IPC: default deny.** In simulator mode `ipcHandle` refuses every channel (it throws `The simulator never starts or talks to a real agent app ("<channel>" is refused under DURBAR_SIM). Run a real check without DURBAR_SIM.`) and `ipcOn` drops every message, **before** the handler runs, except the channels on the short allow list `SIM_OPEN_CHANNELS` in `simguard.ts`, each with its reason. Today the list holds `harness:plans` (the simulator asks main for this OS's install routes, spec 060 FR-002; main answers from the simulated managers and runs nothing) and, since 2026-10-23, `app:version` (FR-032). The check sits in `src/main/ipcguard.ts` next to the sender check (spec 045 FR-004), so a new channel is covered without anyone remembering it. A default deny was chosen over a list of "spending" channels because a handler reaches an agent app through helpers whose names do not show it (`stopTurnOp`, `prevSessions.delete`, `explain`, ...), and the simulator's window does not call main at all (it has its own canned answers in `sim.ts`).
  Channels that start or talk to an agent app, its account, its CLI or its session files, all refused (the list `test:simguard` checks one by one; profiles from PR #505 are covered automatically when they land):
  `theme:generate`, `folderSetup:explain` (one-shot `generateText` prompts); `agents:addFolder`, `agents:addWorkspaceFile`, `agents:newSession`, `agents:send`, `agents:wake`, `sessions:resume` (start or resume a session); `agents:stop`, `agents:end`, `agents:compact`, `agents:handoff`, `agents:setModel`, `agents:cancelQueuedModel`, `agents:setMode`, `agents:setCap`, `agents:resolvePermission`, `agents:resolvePlan`, `agents:resolveLimit`, `agents:revokeGrant`, `agents:answerQuestion`, `agents:answerElicitation`, `agents:listProfiles`, `agents:selectProfile`, `agents:mcp`, `agents:setMcp`, `agents:setRemote`, `agents:openRemote` (talk to a live session); `sessions:listPrevious`, `sessions:rename`, `sessions:delete` (the agent app's own session store); `adapters:list`, `models:list` (run the CLIs and their sign-in check); `harness:run`, `harness:paste`, `harness:cancel`, `harness:copilotAuth`, `harness:openSignIn` (installs and sign-in); `schedules:runNow` (sends a prompt).
  Every other channel (settings, floors, MCP lists, usage, themes on disk, ...) is refused too: under the simulator it would change the real profile behind a simulated window.
- **FR-024** `[IMPLEMENTED]` **Adapters: never constructed.** In simulator mode `main.ts` builds its adapter registry through `simGuardDescriptors(descriptors, on)`: each descriptor's `create` returns an inert stand-in (same `id`, `displayName`, `capabilities`; `isLive` false; `onEvent` and `dispose` do nothing) whose every other member throws the FR-023 refusal. The real `create` (Copilot client, Claude Code, Codex) is never called, so a path that does not come through IPC (a restored folder, a future timer, a driver's `addMany`) cannot start a real agent app either. `test:` `test:simguard` (a spy descriptor's `create` is never called; every method of the stand-in throws).
- **FR-025** `[IMPLEMENTED]` **No real work on launch under the simulator:** the scheduler is created (its saved list is read) but not started, and `DURBAR_OPEN` is ignored, with one line on stderr for each.
- **FR-026** `[IMPLEMENTED]` **Tests that make it impossible to forget.** `npm run test:simguard` (in `npm test`, no Electron, no credits): (1) loads the real `ipcguard.ts` with a stand-in `electron`, registers every channel the preload calls, and checks that under `DURBAR_SIM=15` each one except `SIM_OPEN_CHANNELS` is refused without its handler running, while without `DURBAR_SIM` (and with `DURBAR_SIM=0` or text) the same calls reach their handlers; (2) checks that every channel in the FR-023 list is registered and not on the allow list, and that an allowed channel's handler names no adapter, router, `addWorkspace`, `generateText`, `spawn` or install run; (3) checks `main.ts` builds the registry through `simGuardDescriptors` and gates the scheduler and `DURBAR_OPEN` on `simulatorOn`; (4) the stand-in adapter (FR-024). The driver `scripts/check-sim-guard.js` (in `scripts/ui-suite.js`, so CI runs it on Linux, macOS and Windows; `npm run check:sim-guard`) calls the **real** preload API from the page under `DURBAR_SIM=15`: `generateTheme`, `folderSetupExplain`, `addFolder`, `newSession`, `send`, `resumeSession`, `deletePrevious`, `listAdapters`, `listModels`, `harnessRun` and `getSettings` are refused with the FR-023 message, `harnessPlans` still answers, and the main process has created no adapter (`ctx.createdAdapters()` is empty or holds only stand-ins).
- **FR-027** `[IMPLEMENTED]` **Real checks are unaffected.** The deliberate real-check scripts (`scripts/*-real.ts`, `smoke.ts`, `capture-raw.ts`, the `e2e-driver.js` phases that spend credits) never set `DURBAR_SIM`, so nothing changes for them. There is **no override** that lets a simulator run reach a real agent app: a real check runs without `DURBAR_SIM`, and says how many prompts it costs first (constitution IV). `read:` (grep of `scripts/`; the real scripts were not run for this change).
- **FR-028** `[IMPLEMENTED]` (review on #514, fjcabello, 2026-10-22) **The stand-in agrees with its capabilities.** An optional `AgentAdapter` member exists on the stand-in exactly when contract C2 says the real adapter has it for these capabilities (`SIM_OPTIONAL_MEMBERS` in `src/main/simguard.ts`: for example `renameSession` with `capabilities.renameSession`, `setPermMode` unless `permModeSwitch` is `'none'`). An optional member with no capability behind it is absent. A member that exists still throws the refusal. `typeof`, `in` and the capabilities agree (a `has` trap). Before this, every unknown name was a throwing function, so `typeof ad.renameSession === 'function'` while the capabilities said no. `test:` `test-simguard` checks the list against `interface AgentAdapter` (the contract test's parser) and, for three capability sets, that `typeof`, `in` and the capabilities agree for every optional member; removing the `has` trap or the gate fails it.
- **FR-029** `[IMPLEMENTED]` (review on #514, rubenlupi, 2026-10-22) **No IPC registration outside the guard, anywhere in `src/`.** FR-023 holds only if every handler goes through `ipcHandle` / `ipcOn`. An extra `ipcMain.on(<channel>)`, `ipcMain.handleOnce` / `once`, or `webContents.ipc.handle` / `.on` (which Electron checks before `ipcMain`) would reach the real handler under `DURBAR_SIM` and skip the spec 045 sender check. `test:ipcchannels` therefore fails when any `.ts` file in `src/` other than `src/main/ipcguard.ts` names `ipcMain`, accesses an `.ipc` property, or destructures `ipc`. The preload's channel lists come from one helper (`scripts/ipc-channel-list.ts`) that both `test:ipcchannels` and `test:simguard` use. `test:` mutation check: `win.webContents.ipc.handle('theme:generate', …)` or a raw `ipcMain.on('agents:setPaused', …)` added in `main.ts` fails `test:ipcchannels`.
- **FR-030** `[IMPLEMENTED]` (review on #514, rubenlupi, 2026-10-22) **No agent app is started for detection or a sign-in check under the simulator, and no child process at all.** Before, `adaptersList` (reached without IPC by a driver's `addMany(paths, mode, { adapterId })` through `readyAdapterIds`) ran `claude --version`, `claude auth status --json`, `codex --version` and `codex login status` for real. Now, in simulator mode:
  - detection goes through `simDetectorFor(on, real)` (`simguard.ts`): a canned `ready` result per adapter (hint "Simulator (DURBAR_SIM): not checked; no agent app is started."), and the real detector is never called;
  - the sign-in check (`signInCheck`, FR-156 of spec 012) asks nothing;
  - as a backstop, `main.ts` seals Node's `child_process` before anything else runs (`sealChildProcess`): `spawn`, `spawnSync`, `exec`, `execSync`, `execFile`, `execFileSync` and `fork` throw the FR-023 refusal and count the attempt, so a probe path nobody listed (git status, VS Code, a version probe, an install run) cannot start a process either. The driver context reports the count (`ctx.childProcessAttempts()`).
  `test:` `test:simguard` (with `child_process` replaced by counting spies that never start anything: detection and the sign-in check of the stand-in registry under `simDetectorFor(true, detectorFor)` make zero calls, while the same detection with `false` does call `execFile`, which proves the spy sees it; the seal throws for every function and never calls the original; `main.ts` wiring). `sim:` `check:sim-guard` calls `ctx.addMany([folder], 'read-only', { adapterId: 'claude' })` and checks that zero child processes were attempted since startup.
- **FR-031** `[IMPLEMENTED]` (review on #514, rubenlupi, 2026-10-22) **One decision.** `ipcguard.ts` no longer reads `DURBAR_SIM` itself: `main.ts` calls `initSimGuard(SIMULATOR)` before any `register*` call, and `ipcHandle` / `ipcOn` throw at registration time when it was not called (a second call with another value throws too), so main's and the guard's simulator modes are one value by construction. `test:` `test:simguard` (registration before `initSimGuard` throws; wiring order in `main.ts`).
- **Documented**: `docs/agent-notes.md` (the driver trap: a page expression's `bridge` is the real preload API; it is now refused in main, but drivers should still drive the UI), README *Development*.


### 2026-10-23: review on #514 (Paco's agent, 2026-10-22 23:45 UTC): the version call under the simulator (task T033)

**What was wrong.** `src/renderer/renderer.ts` asks main for `app:version` on every page load. Under `DURBAR_SIM` main refused it (not on `SIM_OPEN_CHANNELS`), and the call had no `.catch`, so every simulator start logged "Error occurred in handler for 'app:version'" in main and an unhandled promise rejection in the page. `check:sim-guard` did not notice, because it only checked the calls it made itself.

- **FR-032** `[IMPLEMENTED]` **A plain simulator start causes no refusal and no unhandled rejection.** `app:version` is on `SIM_OPEN_CHANNELS` with its reason (it only returns `app.getVersion()`: no adapter, no process, no profile file). `renderer.ts` also catches a failed version call, so a refused call can never become an unhandled rejection. `ipcguard.ts` records each channel it refuses under the simulator (`simRefusedChannels()`), and the driver context exposes it as `simRefused()`. `check:sim-guard` reloads the page with a listener on the page's console and asserts that the start refused no channel and logged no unhandled rejection, before it makes its own (refused) calls. `test:simguard` checks the open channel's handler like `harness:plans` (it reaches no adapter).
- *Result (2026-10-23, Linux, Xvfb, simulator only):* `sim:` `check:sim-guard` passes and prints "plain start: 0 channels refused, no unhandled rejection". Mutations: with `app:version` off the open list it fails (`refused: ["app:version"]`); with that and without the `.catch` (refusal assertion skipped) it fails on the page's two "Uncaught (in promise) Error: Error invoking remote method 'app:version'" lines. `test:` `test:simguard` checks that `simRefusedChannels()` lists exactly the refused channels under the simulator and nothing without it, and that `app:version` is open (its handler passes the open-channel scan).
- **Documented**: the stale 2026-10-22 entry in `docs/agent-notes.md` that still said "main's IPC stays live in simulator mode" (from PR #505's branch) is removed; the updated entry stays.

### 2026-11-04: the event guard runs in the app, not only in tests (FR-035, issue #1039)

*Found* (pre-review of #971, issue #1039): on main, `eventProblems` ran only in tests. `src/` imported only `validSignInEnd` from `eventguard.ts`. Yet several specs state its limits as holding in the app: 015 FR-006 ("a bad event is dropped like any other"), 005 FR-018 (a bad `edit` is rejected), 012 (`errorKind` only on an `error` status), 068 (`reason` only on `idle`), and less directly 005 FR-033, 034 FR-016, 068 FR-001 and 087. The owner's intent in those lines is the app, so the app now does what they say, rather than the lines being cut back to "tests only".

- **FR-035** `[IMPLEMENTED]` `test:` **Main checks every agent event before anything uses it.** The router has one event guard (`setEventGuard`, the same hook spec 099 FR-082 uses). It is asked once per event, before every `router.onEvent` listener, and a `false` drops the event for all of them: the window, the activity log, the agent state, MCP, sandbox and the debug sink. Main sets it at start to `eventGate` (`eventguard.ts`): `eventProblems(e)` empty passes. A bad event is dropped with one console line naming its type (only when it is a known type) and, for each problem, the field and the kind of problem (`missing`, `too long`, `malformed`, `wrong kind of value`, `not one of the known values`; `problemWords`), never a value from the event. The line is masked with `redact()` too, cut to 300 characters, and logged at most 20 times per run, then one line says further drops are not logged.
  - *Cost* (`read:` local measure, Apple M4, Node 22.23): about 0.06 us per event on a mix of status, tool-call (20 kB result) and usage events. The guard reads fields and does not copy the event. `test:` an absolute `process.cpuUsage()` bound over 200,000 events.
  - Review of #1117 (fjcabello's side, 2026-11-04): the first version logged `eventProblems`' own lines, which carry the agent's value (`status <value>`). `redact()` masks token shapes only, so a sentence or a home path could have reached the log. `test:` an event whose bad fields hold a sentence and a `/home/someone/secret` path logs neither. Mutants: logging the problem lines as they are fails `FR-035: the drop line carries no value from the event`, and so does logging an unknown type's name.
  - `test:` `scripts/test-router.ts` (in `test:runtime-core`): through a real `createRouter` with a fake adapter, a good event reaches every listener once, a bad one reaches none, the guard is asked once per event however many listeners there are, and the log line is masked, cut and capped. `main.ts` sets the guard before its first `router.onEvent` (pinned by text).
  - What already proved the guard matches the adapters: the adapter contract suite requires every event of every registered adapter (fakes) to pass it, and `test:simevents` does the same for the simulator.
  - `real:` 2026-11-04, Linux, head 7cfe0099: one short real session per app through the built adapters and the router with `eventGate` wrapped (Read-only, two prompts each: list the folder's files, one-sentence reply): Claude Code 2.1.317 (haiku) 45 events, Codex 0.163.0 48 events, Copilot CLI 1.0.105 (auto) 56 events (output, status, usage, context, sandbox, mcp, toolCall; Copilot also title and permission): 0 dropped. Cost about $0.0074 (Claude) and 0.186 AIU (Copilot); Codex reports none. Not exercised: `plan`, `question`, `agentSchedule`, `agentProfile`, `remote`, a sandbox notice or `notLowered`, Ask first and Allow all, resumed sessions, Windows and macOS.
  - `[KNOWN GAP]` Real runtimes can emit a shape the fakes never do, beyond the event types listed in the real run above. Such an event is now dropped, and logged, where before it went through. That is what the specs ask for. The real run above covered the event types it lists; the types it did not exercise are the gap. Spec 099 FR-082's line that the guard "runs only in tests today" is now history. Phase 3 (#982) combines its Autopilot guard with this one, the shape check first: both must pass (`bothGuards(eventShape, autopilotOps.accepts)` (both always run, no short-circuit; 2026-11-08) in `main.ts`; `test-router.ts` checks every later `setEventGuard` keeps the shape check).

### 2026-12-01: the simulator's window shows only simulated account data (FR-506, FR-507, issue #2280)

*Report* (Mac session, 2026-12-01): in a `DURBAR_SIM=15` run, the Settings > Agent apps card seemed to show the real Copilot account's usage numbers. Pictures from the simulator are committed to this public repo, so the rule is written down and checked in the window, not only in main.

*Audit* (Linux, main at `bcb4845e0`, simulator only). Every path from an installed agent app's account, sign-in, account limits, models or version to the window, and what stops it under `DURBAR_SIM`:

| What the window shows | Where it comes from in a real run | Under the simulator |
|---|---|---|
| Account facts (plan, masked name, provider, signed in via) | `harness:accounts` → `accountCheck` → the adapter's `accountInfo` | `sim.ts` `harnessAccounts` (fake identities); the channel is refused (FR-023); `accountCheck` returns none (`simulator: true`); the adapter is the stand-in (FR-024) |
| Account limits (used, limit, left, resets) | `harness:quota` → `quotaCheck` → `accountQuota` | `sim.ts` `harnessQuota` with `simQuotaFixture`; channel refused; `quotaCheck` returns none; stand-in adapter |
| Ready / Not signed in, version, "Found at" | `adapters:list` → detection (`--version`, `auth status`) and `signInCheck` | `sim.ts` `listAdapters` (`version: 'sim'`, made-up paths); channel refused; `simDetectorFor` canned, `signInCheck` none, child processes sealed (FR-030) |
| Copilot sign-in state | `harness:copilotAuth` | `sim.ts` `copilotAuth`; channel refused |
| Update check, installed and newest versions, Copilot runtime | `harness:updates` | `sim.ts` `simUpdView` (`runtime: '1.0.22'` is a fixture); channel refused |
| Model lists, per-session usage and cost | `models:list`, agent events | `sim.ts` models and fake events; channel refused, no session |
| Install routes | `harness:plans` (open, FR-023) | main answers from simulated managers; no account data in it |

*Result*: not reproduced on Linux. Every value on the card traced to a `sim.ts` fixture; a run opening Settings > Agent apps created no adapter, started no child process and had no channel refused. The fixture values look real on purpose (they are drawn like a real answer: "506 of 1,500 premium requests", "Copilot Individual", runtime 1.0.22), which may explain the report. One real way to get a real account into a picture that looks like a simulator run was found: a **packaged** build ignores every `DURBAR_*` hook without `DURBAR_DEV=1` (FR-017), so `DURBAR_SIM=15` on the installed app silently starts a real run. Not checked: the Mac session's own run (build, command, packaged or not), macOS and Windows.

- **FR-506** `[IMPLEMENTED]` **In simulator mode the window shows only simulated account data and never reads the installed apps' accounts.** Every account, sign-in, account-limit, model and version value the window shows under `DURBAR_SIM` comes from `sim.ts`, and none of the paths in the table above reaches an installed app (they were all closed already by FR-022..FR-032; this requirement names the outcome so a new surface is held to it). `sim:` `check:sim-guard` opens Settings > Agent apps and asserts that the Copilot card's account facts, account-limit buckets and numbers, and runtime line are exactly the simulator's fixtures, that the fake name stays masked, and that opening Settings had no channel refused and started no child process; it also calls `harness:accounts`, `harness:quota`, `harness:copilotAuth` and `harness:updates` through the real preload API and asserts each is refused. `test:` `test:account` and `test:quota` (no account or limits check under the simulator, already there).
- **FR-507** `[IMPLEMENTED]` **`DURBAR_SIM` on a packaged build says the run is real.** A packaged build without `DURBAR_DEV=1` still ignores `DURBAR_SIM` (FR-017 unchanged), and now prints one line at start on stderr: `DURBAR_SIM is ignored in a packaged build without DURBAR_DEV=1. This is a REAL run with your real agent apps and accounts: take no simulator pictures from it.` (`devhooks.ts` `simIgnoredWarning`). No line from source, with the opt-in, or without `DURBAR_SIM`. `test:` `test:devhooks`. `[KNOWN GAP]` the line is on stderr only, not in the window; nobody ran a packaged build for this change.
