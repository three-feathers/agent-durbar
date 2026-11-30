# Tasks: Packaging, CI and draft releases

## Done (as built)

- [x] T001 electron-builder config for dmg/zip, nsis/portable, AppImage [FR-001, FR-002]
- [x] T002 `prepare-runtime.js` single-runtime per target [FR-003]
- [x] T003 `after-pack.js` verification [FR-004]
- [x] T004 Packaged runtime path resolution + test [FR-005]
- [x] T005 CI workflow: 3-OS build/test + Linux packaging smoke, SHA-pinned actions [FR-006]
- [x] T006 Tag-driven draft release with checksums [FR-007, SC-001]
- [x] T007 README/CONTRIBUTING install, unsigned steps and release notes [FR-008]
- [x] T008 Electron 44 / electron-builder 26 upgrade (Electron 33 out of support)
- [x] T009 Re-ran `pack:dir` on 2026-10-16 (pass)

## Open

- [ ] T020 Signing and notarization: see feature 014 (**needs approval, purchase**). [FR-009]
- [ ] T021 Install and run the built packages on macOS and Windows; record results in the README. [FR-010] 2026-10-21: `installed-app.yml` installs and starts them on CI runners, passed on all 3 (run 39498528735, see spec `## Changes`); a person's own machine (Gatekeeper, SmartScreen) stays open.
- [x] T022 Add `engines` (Node >= 20.19) to `package.json` and align CONTRIBUTING/CI. [FR-013] (2026-10-19: `engines.node` is `^20.19.0 || >=22.12.0` in `package.json`, as CONTRIBUTING says; CI uses Node 22)
- [ ] T023 Decide on arm64 Windows/Linux and other package formats (clarify demand first). [FR-011]
- [x] T024 Build attestations (`actions/attest-build-provenance`), pinned by SHA. [FR-012] (done: FR-132, `release.yml` `draft-release`, ticked 2026-10-29)
- [x] T025 Pack-smoke on macOS and Windows runners. [FR-015] Done by spec 012 T044 (`packaged-check.yml`, 3 OSes, passing); gap closed 2026-10-21.
- [x] T026 Dependabot for npm and Actions (SHA-pinned). [FR-016] (done: `.github/dependabot.yml` (npm and github-actions), ticked 2026-10-29)
- [x] T027 CI job `office-check`: `npm run check:office` under xvfb on Ubuntu (timeout 10 min, ~70 s measured). [FR-017]
- [x] T028 Owner/credits in one place (`src/shared/about.ts`), About panel + Settings > About, package.json author/contributors, copyright, LICENSE, README, `test:about` [FR-018]
- [x] T029 appId `io.github.three-feathers.agentdurbar` in package.json, spec, test, README note [FR-019]
- [x] T030 Contributor names are the GitHub handles (decided by Vikram 2026-10-16); change `CONTRIBUTORS` + package.json `contributors` to use real names later. [FR-018]
- [ ] T031 Look at the About panel and installer metadata on macOS and Windows builds. [FR-018]
- [x] T032 (2026-10-19) Faster CI: compile tests once and run suites in parallel (FR-020), shard `check:office` with the required check kept as an aggregator (FR-021), package smoke without `needs` (FR-022), skip code jobs for docs-only PRs (FR-023)
- [x] T033 (2026-10-19) Branch cleanup workflow: merged more than a day ago, same repo, not the default, no open PR, tip = merged head; daily and by hand with a dry run (FR-024)
- [x] T034 (2026-10-19) Linux window icon and desktopName/syncDesktopName (#247) [FR-025, FR-026]
- [x] T035 (2026-10-19) Theme geometry check per PR, the full theme matrix in CI on demand (FR-031, replacing FR-027); a local parallel runner with CPU, memory and priority limits and per-run result files (FR-028); `npm test` leaves a core and runs niced (FR-029); reduced motion outside the plain office check (FR-030)
- [x] T036 (2026-10-19, #303) Redact ReDoS test in worker threads instead of child processes (FR-032)
- [x] T037 (2026-10-20, #353, D1-D3 decided) Display name "Agent Durbar" (no `setName`) and a chosen profile folder [FR-033, FR-034, FR-035, FR-036]. Done when:
  1. a pure module (no Electron import, for example `src/main/profiledir.ts`) exports `profileDir({ packaged, platform, appData, env })`;
  2. a new `scripts/test-profiledir.ts`, in its own `test:profiledir` script and in the `test:serial` list (not in `test:runtime`), asserts on `win32`, `darwin` and `linux` sample `appData` paths: packaged = `<appData>/agent-durbar`; not packaged = `<appData>/agent-durbar-dev`; `DURBAR_USER_DATA` wins in dev and in a packaged build with `DURBAR_DEV=1`, and is ignored in a packaged build without it (through `devEnv`); Windows paths use backslashes; the dev folder is never equal to the installed one;
  3. the same test (or `test-about`) asserts `MENU_APP_NAME === pkg.build.productName === aboutPanelOptions('x').applicationName`, that `pkg.name` is still `agent-durbar` and that there is no top-level `productName`;
  4. a source check (like `test-macos` reads `main.ts`) asserts that `app.setPath('userData', profileDir(` comes before the first `getPath('userData')` and before `app.whenReady` in `src/main/main.ts`, that there is NO `app.setName(` in `main.ts` (D2), and `test-macos` asserts the menu labels `About/Hide/Quit Agent Durbar`, and that the old bare `DURBAR_USER_DATA` line is gone;
  5. `xvfb-run -a` simulator run with `DURBAR_SIM=15` and a temp `XDG_CONFIG_HOME` shows the files under `<temp>/agent-durbar-dev`, and with `DURBAR_USER_DATA=<temp2>` under `<temp2>` (no real data touched, no AI credits);
  6. a mutation check: changing the dev folder to `agent-durbar` or adding an `app.setName(` call makes the new test fail;
  7. README, CONTRIBUTING, spec 010 FR-004 cross-reference and a CHANGELOG line (Unreleased) as in FR-036; this spec's FR-033..FR-036 tagged `[IMPLEMENTED]`/`test:`/`sim:` and the `[KNOWN GAP]`s kept;
  8. `npm run typecheck && npm run build && npm test` pass.

  Built 2026-10-21 on Linux (`test:checknames`, `test:macos`, `pack:dir`, `dist:linux` with `Exec=AppRun %U`, `installed-app-ci.js` on the packed AppImage with the simulator). Criterion 5 done: `real:` CI *Installed app* run 39561893292 (Windows: Start menu and desktop `.lnk`, DisplayName, shortcut AUMID; macOS: `CFBundle*`; Linux: `.desktop`; check-names on the Windows exe and the macOS `Info.plist`). Still open: criterion 6 (*Packaged check* on `main`, run id to note after the merge).
- [x] T038 (2026-10-20, #355) Electron fuses and no remote debugging in packaged builds (FR-037..FR-039). Files: `package.json` (`build.electronFuses`, `pack:dir` runs `scripts/check-fuses.js`, new `check:fuses-launch`), `scripts/check-fuses.js`, `scripts/check-fuses-launch.js`, `src/main/main.ts` (the FR-038 guard, packaged only), a unit test for the guard's decision function, README *Install from releases* / known limits, CHANGELOG. Rows: (a) the fuse wire of the Linux unpacked build matches FR-037; (b) changing one value in the config makes `check-fuses.js` fail; (c) launch probe on the packed Linux app: `--inspect=0` opens no inspector, `--remote-debugging-port` gives no `/json/version`, `ELECTRON_RUN_AS_NODE=1` starts the app (not Node), and the window opens; (d) the guard does nothing in dev runs (unit test, and `npm run check:office` still passes); (e) `npm run typecheck && npm run build && npm test` pass.

## 2026-10-20: UI checks on three OSes in Actions

- [x] T090 A failing driver exits 1 (dev hooks only) [FR-090]
- [x] T091 `scripts/ui-suite.js`: cross-platform driver runner (no shell, xvfb only on Linux without a display), list of drivers with their settings, `--only`, `--list`; `npm run check:ui` [FR-091]
- [x] T092 `.github/workflows/ui-platforms.yml` on ubuntu, macOS and Windows: geometry, office, Mac title bar, ui-suite, screenshots as artifacts [FR-092]
- [ ] T093 (first run: Windows and Linux all green; macOS: window clamped to the screen, FR-093, and the driver pressed Ctrl not Cmd; both fixed) First runs on all three OSes; every failure fixed at the cause or recorded; docs (README Development, CONTRIBUTING, CHANGELOG, agent notes) [FR-090..FR-092]

- [x] T039 (2026-10-21, #384) Packaged display names on Windows, Linux and macOS [FR-040..FR-045]. Files:
  - `src/main/main.ts` (FR-043, packaged win32 only);
  - `src/main/appmenu.ts` (FR-044 label);
  - `scripts/check-names.js` (new) and its self-test `scripts/test-checknames.ts`;
  - `package.json`: `pack:dir` and `dist:*` run `check-names.js`, `test:serial` adds `test:checknames`, and `build.appImage.executableArgs: []` (FR-041);
  - `scripts/installed-app-ci.js` (Windows, macOS and Linux asserts);
  - `scripts/test-macos.ts`;
  - README (*Install from releases*, known limits), CHANGELOG, this spec and `specs/README.md`.

  Done when:
  1. `npm run pack:dir` on Linux runs `check-names.js` and it passes. A copy of the config with `productName` changed, a top-level `productName` added, or `desktopName` changed makes it fail (self-test in `npm test`).
  2. `npm run dist:linux` passes `check-names.js`, with the AppImage's `.desktop` `Name=Agent Durbar`, `StartupWMClass=agent-durbar`, `Icon=agent-durbar` and `Exec=AppRun %U`.
  3. A static check in a unit test:
     - `main.ts` calls `app.setAppUserModelId` with a value equal to `build.appId`, only when `process.platform === 'win32'` and the app is packaged (or as D1 decides), and before `app.whenReady`;
     - there is still no `app.setName(` call.
  4. `scripts/test-macos.ts` checks that the `appMenu` item has `label` = `MENU_APP_NAME` = `build.productName`.
  5. `installed-app.yml` (started by the PR's change to `scripts/installed-app-ci.js`) passes on all three OSes, and asserts:
     - Windows: Start menu and desktop `Agent Durbar.lnk`, DisplayName `Agent Durbar <version>`, shortcut AUMID = `appId`;
     - macOS: the `CFBundle*` names;
     - Linux: the `.desktop` names.
  6. *Packaged check* on `main` runs `check-names.js` on macOS and Windows (`--dir`) and passes. This is checked after the merge and noted here with the run id.
  7. The spec records `[KNOWN GAP]` for: taskbar and toasts on a real PC (#9), the Mac menu-bar title by eye, and the Linux launcher name on a desktop.
  8. `npm run typecheck && npm run build && npm test` pass.
- [x] T094 (2026-10-21, #414) Simulator drivers share `scripts/driver-helpers.js` (FR-097): `js`, `shot`, `key`, `clickText`, load-and-wait move there; every driver uses them; no assertion changes. Done: `ui-suite` all green after each batch, `check:office`, `check:geometry`, Mac title bar check, `npm run typecheck && npm run build && npm test`; screenshot-only drivers run once by hand.
- [x] T095 (2026-10-22, owner; item 3, the ruleset, is the maintainer's step after the merge) Merge-queue-ready CI and shorter UI runs [FR-098..FR-102]. Files: `.github/workflows/ci.yml` (`merge_group`, 6 office shards), `.github/workflows/spec-kit.yml` (`merge_group`), `.github/workflows/ui-platforms.yml` (three parts per OS), `scripts/test-ui-suite.ts` (guards: the three parts cover every check, shard counts match, `merge_group` on required workflows), `docs/agent-notes.md`; AGENTS.md and `docs/collaboration.md` wording drafted in the PR for the maintainer, CHANGELOG, this spec and `specs/README.md`. Done when:
  1. the PR's own runs are green, and their measured times are written in the spec next to the numbers before;
  2. the UI run on the PR shows every check that ran before on every OS (theme geometry, office layout, Mac title bar, ui-suite) except the Linux office layout, which the same PR's CI office shards ran;
  3. after the merge, the ruleset has the merge queue rule and every earlier rule and required check (read back with `gh api`);
  4. `npm run typecheck && npm run build && npm test` pass.
- [x] T096 (2026-10-22) Test runs are never backgrounded when another window covers them (FR-103): `backgroundThrottling: false` and `--disable-backgrounding-occluded-windows` under `DURBAR_DRIVER`/`DURBAR_SHOT` in `src/main/main.ts`. Done when `UI_SUITE_JOBS=4 xvfb-run -a node scripts/ui-suite.js` (all drivers on one display) passes, the PR's Windows UI run is green, and `npm run typecheck && npm run build && npm test` pass.
- [x] T097 (2026-10-22, owner decision in the team chat; supersedes T095's 6 shards and 3 UI jobs per OS) Fewer runner tickets per PR, macOS after the merge [FR-104..FR-110]. Files: `.github/workflows/ci.yml` (no changes job, inline `ci-changes.sh`, one office job, macOS report job on PR and queue, nightly), `.github/scripts/ci-changes.sh`, `.github/workflows/ui-platforms.yml` (one job per OS, macOS nightly), `spec-kit.yml` (no label triggers), `install-check.yml`, `installed-app.yml`, `packaged-check.yml`, `pages.yml` (drafts, concurrency, macOS nightly or weekly), `nightly-watch.yml` (issue on a failed nightly run), timeouts in every workflow, `scripts/test-ui-suite.ts` (guards), `.github/scripts/spec-gate.sh` message, PR template, CONTRIBUTING, `docs/collaboration.md`, README, CHANGELOG, `docs/agent-notes.md`, this spec and `specs/README.md`. Done when:
  1. the PR's own runs are green and report all six required check names; their queue and run times are written in the spec next to the before numbers;
  2. no macOS runner is used by the PR's runs;
  3. `npm run typecheck && npm run build && npm test` pass.
- [x] T098 (2026-10-22, owner decision in the team chat 06:17 UTC) Theme layout checks on pull requests: Clean Office and Retro [FR-111]. Files: `scripts/check-theme-geometry.js` (Retro by default, `CHECK_ALL_THEMES=1` for all), `scripts/shots-052-addleft.js` (Clean and Retro by default), `ci.yml` and `ui-platforms.yml` (`CHECK_ALL_THEMES` off on PRs only), `scripts/test-theme.ts` (no sizes in shorthands either, mutation-checked with `font:600 14px` and `border-top:solid 3px`), `scripts/test-ui-suite.ts` (wiring guards), spec 035 delta, AGENTS.md *Fast checks* wording, README, `docs/collaboration.md`, `docs/design-rules.md`, CHANGELOG. Done when the PR's runs are green, `check:geometry` passes locally in both modes, and `npm run typecheck && npm run build && npm test` pass.
- [x] T099 (2026-10-22, coordinator for the owner) `ui-suite.js` checks every selected driver and `driver-helpers.js` with `node --check` before starting Electron and fails at once on a syntax error [FR-112]. Files: `scripts/ui-suite.js` (exports `syntaxErrors`, runs `main` only as a script), `scripts/test-ui-suite.ts`. Done: test passes; a broken driver stops the runner in 0 s with exit 1.

## 2026-10-22: steady geometry captures (flake on PR #535)

- [x] T100 `settleNow()` simulator hook in `src/renderer/app.js` (listed + replayed + usage totals read; draws a queued frame), replay flag in `src/renderer/sim.ts`; `scripts/check-theme-geometry.js` waits for it before every capture and fails on a timed-out wait; 5 local runs and a one-theme mutation; `docs/agent-notes.md`, CHANGELOG [FR-113]

## 2026-10-22: Electron installed once before the office parts start (CI flake on PR #546)

- [x] T101 (2026-10-22, reported by fjcabello on PR #546) Install Electron once before any fan-out [FR-114]. Files: `scripts/ensure-electron.js` (new, the #424 step moved out of `run-tests.js`), `scripts/run-tests.js`, `scripts/check-parallel.js` and `scripts/ui-suite.js` (call it before the first job; export their runners for the test; side effects only when run as a script), `scripts/test-ui-suite.ts`, `docs/agent-notes.md`, `changelog.d/008-shard-electron-once.md`. Done when the test shows one install before the first job in both runners, a local repro of the race (parallel first runs of a copy of `node_modules/electron` with no binary) fails without the step and passes with it, a quick `check-parallel.js` run (`OFFICE_QUICK=1`) and the PR's CI office job pass, and `npm run typecheck && npm run build && npm test` pass.

## 2026-10-22: `npm test -- --bail` (issue #563)

- [x] T102 (2026-10-22, issue #563) Opt-in fail-fast for `npm test` [FR-115]. Files: `scripts/run-tests.js` (`parseArgs`, `loadSuites`, `stopChild`, `runSuites` exported; detached spawn, group kill / `taskkill /T /F`), `scripts/test-run-tests.ts` and `scripts/test-run-tests-real.ts` (new), `package.json` (`test:runtests`, `test:runtestsreal`, in `test:serial`), `README.md`, `docs/agent-notes.md`, `changelog.d/008-test-bail.md`. Done when the unit test passes and fails with the stop removed, and `npm run typecheck && npm run build && npm test` pass.

## 2026-10-23: nightly-watch branch filter

- [x] T103 (2026-10-23, owner question) `branches: [main]` on `workflow_run` in `.github/workflows/nightly-watch.yml` [FR-116]. Files: that workflow, `changelog.d/008-nightly-watch-filter.md`. Done when the YAML parses and, after the merge, `gh run list --workflow nightly-watch.yml` shows no more runs for PR branches.

## 2026-10-23: release notes folded at tag time

- [x] T104 (2026-10-23, owner-approved in the team chat by Paco and Vikram) Fold at tag time [FR-117..FR-120]. Files: `.github/workflows/release.yml` (`verify` job, notes file, always a draft pre-release, never latest), `scripts/release-notes.js` (new), `scripts/changelog.js` (`notes`, `build --stdout`, `--previous`), `scripts/test-changelog.js`, `changelog.d/README.md`, `docs/collaboration.md`, `AGENTS.md`, `README.md`, `changelog.d/008-fold-at-tag.md`. Review on #648 (8 fixes: full main ref, the hostile-writer gap, final releases sort above pre-releases, draft-only `--clobber`, no token in any checkout and only `matrix.*` in `run:`, the fold conflict, the test-build mutant, text). Done when the tests pass and each planted mutation of a guard fails them, a dry run of `release-notes.js` on a local scratch tag (never pushed) gives the notes, and `npm run typecheck && npm run build && npm test` pass. After the merge: the next tag's run is the first real check (`[KNOWN GAP]` until then).

## 2026-10-23: test builds from branches

- [x] T105 (2026-10-23, owner decision by Vikram, issue #658) Test builds from branches [FR-121..FR-124]. Files: `scripts/release-notes.js` (`TEST_TAG_RE`, `tagKind`, `loadRedact`, `testNotes`, `--title-out`), `.github/workflows/release.yml` (title from `verify`), `scripts/test-changelog.js`, `docs/collaboration.md`, `changelog.d/README.md`, `README.md`, `changelog.d/008-test-builds.md`. Done when the classifier, the off-`main` refusal of a regular tag, the accepted test tag, its masked notes, the cap, the version rule and the previous-release filter are tested, each planted mutation fails the tests, a dry run on a scratch clone with a local test tag (never pushed) gives the notes, and `npm run typecheck && npm run build && npm test` pass. After the merge: the first pushed test tag is the first real check (`[KNOWN GAP]` until then).

## 2026-10-24: check-parallel on macOS (issue #670)

- [x] T106 (2026-10-24) macOS memory from `vm_stat` and a bounded wait [FR-125, FR-126]. Files: `scripts/check-parallel.js` (`parseVmStat`, `darwinAvailable`, `makeAvailable` with a 1 s cache, `waitForMemory`, the `active` count), `scripts/test-check-parallel.js` (new), `package.json` (`test:checkparallel`), `changelog.d/008-parallel-mac.md`. Done when the parse, the fallback and the bound are tested, each planted mutation fails, and `npm run typecheck && npm run build && npm test` pass. Ran on Paco's Mac (`check:themes` 14/14, vm_stat 2848 MB vs freemem 186 MB); the 120 s fallback was not exercised there (`test:` only).

## 2026-10-24: macOS nightly UI regression (#683)

- [x] T107: correct the macOS-only native text-editing assertions in `scripts/shots-074-navigator.js`: synthetic ⌘⌫ and ⌘A must reach the editable field without being prevented or closing the chat; verify normal Backspace edits text, while Windows/Linux continue to assert Ctrl+Backspace deletes a word and Ctrl+A selects all. Add the platform limitation to `docs/agent-notes.md` and a changelog fragment. Done: the navigator driver passes locally on macOS at both sizes, the planted app-interception mutation fails it, and `npm run typecheck && npm run build && npm test` pass. A post-merge nightly UI run on `main` remains required to close issue #683.
- [x] T109 (2026-10-25, #738) `check-ui-text` split into `check-ui-text light` and `check-ui-text dark` in `scripts/ui-suite.js` (`UITEXT_PART` in `scripts/check-ui-text.js`, `UITEXT_TIMING=1` for per-surface times) [FR-128]. Done: the union of the two parts' `[ui-text]` lines equals the one run's (420 surfaces, 0 violations), two planted text mutants (an early and a late surface) are still caught, and the two parts together take about half the time. Typecheck, build and test pass.


## 2026-10-25: fold branch names without dots

- [x] T108: fold branch name `NNN-fold-alpha-N` in `scripts/release-notes.js` (`foldSlug`) and its test in `scripts/test-changelog.js`; docs in `changelog.d/README.md` and `docs/collaboration.md`; notes on the historical plans of 082, 086, 088; `docs/agent-notes.md` entry [FR-127]

## 2026-10-26: stable release tag

- [x] T110: `releaseKind`/`publishCommand`/`STABLE_PREAMBLE` and `--github-output` in `scripts/release-notes.js`, stable heading in `scripts/changelog.js`, `release.yml` reads the kind from `verify`, tests in `scripts/test-changelog.js`, docs in `changelog.d/README.md` [FR-129]

## 2026-10-26: release notes name every agent app

- [x] T111: `AGENTS_CLAUSE` in `scripts/release-notes.js` for both intros (agent apps, four-company non-affiliation) and its asserts in `scripts/test-changelog.js` [FR-130]

## 2026-10-27: the nightly macOS UI job gets 80 minutes

- [x] T112: macOS UI job `timeout-minutes` 80 in `ui-platforms.yml` (FR-131, 2026-10-27)

## 2026-10-27: release provenance, verified runtime download, exact pins

- [x] T113: attest-build-provenance in `draft-release` (SHA-pinned, job-level `id-token`/`attestations` write) and README "Verify a download" [FR-132]
- [x] T114: `scripts/verify-tarball.js` used by `prepare-runtime.js`, with `scripts/test-verify-tarball.js` [FR-133]
- [x] T115: exact `electron` and `electron-builder` pins [FR-134]

## 2026-10-29: real macOS on pull requests, path-filtered (#854 B8)

- [x] T116: `.github/workflows/macos-pr.yml` (real macOS build and test, `paths:` filter, not required), `test-ui-suite.ts` guards, README/AGENTS wording [FR-135]
- [x] T117: `guardWindow` in `scripts/driver-helpers.js` (armed by `waits(ctx)`), unit-tested in `test-ui-suite.ts`; `check-browser-tabs` drops its own copy [FR-136] (#922)
- [x] T118: `scripts/test-suites.txt` (one suite per line) read by `run-tests.js` instead of the `test:serial` line; `test:serial` runs it with `--serial`; the audit helper, `test:checknames`, `test-run-tests.ts` and the review checklist follow [FR-137]
- [x] T119: `scripts/test-renderer-syntax.js` (`node --check` over `src/renderer/*.js`, self-proving with a stray quote in a temp copy), `test:rendersyntax` in `scripts/test-suites.txt`, a line in `docs/review-checklist.md` [FR-170]

## 2026-11-03: a clip and a Highlights block in the release notes (owner request; the release flow waits for the owner's look at the trial)

- [x] T120: `scripts/release-video.js` (scene catalogue, the driver, the command through `ui-suite`'s `runOne`, ffmpeg encodes, the privacy check) with `scripts/test-release-video.js` (`test:releasevideo`), `npm run release:video` [FR-171, FR-172, FR-176, FR-177, FR-178]
- [x] T121: the v0.1.7 trial clip, recorded and looked at frame by frame (again with the caption band under the app); not attached to the release [FR-171, FR-172, FR-176]
- [x] T122: the `Highlight:` and `Scene:` fragment fields in `scripts/changelog.js` (check, strip on fold, `highlights()`/`highlightsBlock()`, shown by `changelog:preview`), tests in `test-changelog.js`, the format in `changelog.d/README.md` [FR-173]
- [x] T123 (`read:`, prose steps, no test): the daily release steps in `changelog.d/README.md` (record, look, upload to the draft, image line, publish without it on failure) [FR-174, FR-175]
- [x] T126: the release clip's camera (eased zooms, holds, a caption per step, `-zoom` stills), the home-path refusal and the neutral simulator paths, with tests [FR-171, FR-176, FR-178] (spec delta 2026-11-04)
- [x] T124 (2026-11-04, v0.1.9: the owner saw the GIF play inline on the release page): the first published release with a clip: check the GIF renders inline on the release page (and the MP4 link); else the repository fallback of FR-174 [FR-174] (real check)
- [x] T125: the Highlights block at the top of the draft's notes in `scripts/release-notes.js`, with tests [FR-173]
- [x] T127 (2026-11-05, issue #1162): the simulator's About version from `package.json` through a generated `appversion.js`; `test:simversion`; release steps no longer list `sim.ts` [FR-179]
- [x] T128 Issue #839 (FR-180): `check-inbox-safety` and `check-answer-safety` press the Mac keys; `check-answer-safety` waits for the card before scrolling; `shots-097-realoffice` measures the glass at `prefers-reduced-transparency: no-preference`; `check-characters` reports the app state on a crew-step timeout (cause not found yet)
- [x] T129 Issue #1214: the release clip's step captions use `{step}`, numbered 1..n by position in the clip; test and mutant in `test:releasevideo` [FR-171] (spec delta 2026-11-06)
- [ ] T130 (owner decision 2026-11-07, spec 021 FR-084 point 4, 021 T063) CI by diff: a file-to-driver map; PR CI runs only the UI drivers the diff touches and shards the three-OS UI job; a file not in the map runs the full set; a check fails if a driver is missing from the map; nightly and `main` keep the full three-OS matrix

- [x] T135 (2026-11-07, owner: the v0.1.12 clip showed v0.1.11's scenes): `refs` on every scene and a default taken from the release's fragments and CHANGELOG section instead of `DEFAULT_SCENES`; scenes `lounge`, `railwidth`, `signin`, `notesource`; `test:releasevideo` with ten mutants; v0.1.12 re-filmed and its assets replaced [FR-183] (spec delta 2026-11-07)

## 2026-11-07: the Build cost report (owner request; FR-181)

- [x] T131: `scripts/usage-lib.js`, `scripts/usage-receiver.js`, `scripts/usage-day.js`, `npm run usage:receiver` and `usage:day`; `scripts/test-usage.js` (`test:usage`, in `test-suites.txt`), mutation-checked [FR-181]
- [x] T132: `docs/build-cost.md` (env vars, running the receiver, start-at-login examples as text, privacy), linked from README, `docs/development.md`, `docs/collaboration.md`, `changelog.d/README.md`; fragment `changelog.d/008-build-cost.md` [FR-181]
- [x] T133: `npm run usage:readme` (`scripts/usage-readme.js`): the README *Build cost so far* block between markers, `docs/build-cost-baseline.json`, `docs/build-cost-history.json` (seeded 2026-11-07, v0.1.12), `docs/build-cost-badge.svg`, `docs/build-cost.svg`; the fold-PR release step; tests and goldens in `test:usage` [FR-181] (owner addition 2026-11-07; T133 checked against main, branches and open PRs)

## 2026-11-07: the macOS nightly UI checks in three shards (issue #839; FR-182)

- [x] T134 Issue #839 (FR-182, owner decision 2026-11-07): `ui-suite --shard i/n` / `UI_SUITE_SHARD`, bare `--shard` and an empty shard refused; tested in `test:uisuite` (incl. `main()` and the workflow matrix); `ui-platforms.yml` runs macOS as three shards (geometry in every shard, office layout and title bar in shard 1, artifacts per shard), 45 minutes for every job
- [x] T136 (2026-11-08, issues #1301, #1302, #1208; FR-184): `check-097-chat-contrast` waits for a capture that holds its own marker (was 4 of 10 under load, now 20 of 20); the mood and "ago" ticks compare with what the last draw showed (`renderAll`, `timerDraw` hook) and `check-office-ops` asserts none is due after an update; its calibration trace holds the page's marker; the arcade screen keeps one caret element and hides it (`paintScreen`), and the `statusNodes` row waits for the screen repaint after each update. Mutants: `CONTRAST_MUTANT=nohide`, `OPS_TRACE_MUTANT=name|nomark`, a build without the stored signatures. Mutants also: a build that removes the caret on repaint (`statusNodes@retro15 = 8, limit 0`). `[KNOWN GAP]` #1208's cause is a hypothesis; `check-097-plate-pencil` fails with and without this change (not investigated).


## 2026-11-08: the spec-numbers job (FR-185)

- [x] T137 (FR-185) `.github/workflows/spec-kit.yml` job `spec-numbers`: `spec-numbers-selftest` (the PR's scripts, no token) and `spec-numbers` (the BASE copy of `picture-budget.js --strict` and `spec-numbers.js` on the PR checkout as data, `persist-credentials: false` everywhere, token on one step), no `pull_request_target`; workflow-shape test in `test:specnumbers`. Mutants: a checkout without `persist-credentials: false`, a token in the self-test job, the PR's copy of the script in the token job each fail it. `[KNOWN GAP]` the jobs run for the first time on the next PR (the base has no scripts yet).
- [x] T140 (FR-188) `.github/actions/npm-ci` (Electron and electron-builder download cache + 3-try `npm ci`) used by every Electron-installing job; assert in `test:supplychain`. `[KNOWN GAP]` proves itself on CI only.
- [x] T142 (2026-11-08, owner: spread the single-day lump) `scripts/usage-spread.js` + `npm run usage:spread`, `docs/build-cost-spread.json`, `docs/build-cost/data/usage-linux.json`, `docs/build-cost-days.svg`, README note, `usage:readme --publish`, all machines' committed files, `docs/build-cost.md`, `changelog.d/README.md`; `test:usage` (weights, cents, measured days, determinism, malformed data file) [FR-181]
- [x] T141 (FR-189) `ui-suite.js shard()` balanced by `scripts/ui-suite-timings.json`; `ui-platforms.yml` 4 shards per OS (macOS 3) and the aggregate job `UI suite complete`; `test:uisuite` updated. `[KNOWN GAP]` proves itself on this PR's CI run.

## 2026-11-08: the README for first-time visitors (FR-186, FR-187; issue #1256)

- [x] T138 (FR-186) README cut to a 30-second read (owner: clean, no release numbers, no junk): tagline, problem line, download line, the Real office picture, Works with / Not yet, one-line status, short bullets, Install, short Safety lead, Quick start with the clone line, Contributing, Build cost block moved down, short credits; `docs/credits.md` takes the art and app-id history; `scripts/shots-readme-real.js` registered in `ui-suite.js` and `shots-docs.js`; the two pictures through `npm run shots:docs`; both pictures are JPEGs under 170 KB (no budget exception). `[KNOWN GAP]` the About description, Discussions and topics are owner actions.
- [x] T139 (FR-187) `scripts/release-video.js`: scene `realoffice` (Real office, queue slip, Needs you inbox); fragment `changelog.d/008-readme-refresh.md` with `Scene: realoffice`; `AUTO_MAX` 5 to 4 after the v0.1.13 clip measured 6.23 MB against the 5 MiB cap (#1305); the clip is 4.52 MiB; `test:releasevideo` covers the scene and the new `AUTO_MAX`.

## 2026-11-09: no duplicate typecheck step before build in CI

- [x] T150 (FR-193) Removed `npm run typecheck` before `npm run build` in `ci.yml` and `macos-pr.yml`; `scripts/test-ci-typecheck.js` + suite `test:citypecheck` with three mutants; `release.yml` unchanged (no build before its tests)

## 2026-11-08: faster UI drivers (FR-190)

- [x] T143 (FR-190) Wave 1 of the faster UI drivers: `scripts/driver-helpers.js` (`load` steady wait, ready-timeout line, `fastVisits`), `src/renderer/app.js` (`simvisits=fast`) (simulator-only); drivers check-office-fill, check-crew, check-auto-follow, shots-017, check-sched-top, check-answer-safety. Each changed driver: a mutant that still fails on its own labelled assert, 5 local runs.
- [x] T147 (FR-194) Fold *Package smoke (unpacked Linux app)* into *Office layout check (xvfb)* in `ci.yml` (`pack:dir:prebuilt` step with `always()`, summary step naming the failed part), `pack:dir` split, required-name pins and mutants in `test-ui-suite.ts` / `test-checknames.ts`, `ruleset-main.json`, docs. The PR waits (`status:blocked`) until an owner removes the old required check.
- [x] T151 (FR-195) `scripts/electron-cache.js` (plan, seed, warm), `.github/actions/npm-ci` (shared plan, same-Electron `restore-keys`, 4 tries 30/120/300 s, host-naming error, checksum seed), `.github/workflows/electron-cache.yml` (lookup-only warmer on main, schedule and by hand; contents: read), `nightly-watch.yml`, suite `test:electroncache` with 27 mutants (review of #1363: `retry-waits` input, raised limits in `ci.yml` and `macos-pr.yml`, the job-limit guard, `warm()` and seed tests, a hard fail without js-yaml), `test:supplychain` and `test:uisuite` updated, `docs/development.md`. `[KNOWN GAP]` proves itself on CI after the merge.
- [x] T152 (FR-196) `scripts/test-electron-cache.ts`: the checksums-source assertion compares `fs.realpathSync` of both sides (symlinked or real `node_modules`, junction-safe), plus a decoy-copy case that must fail it. Issue #1391. `[KNOWN GAP]` Windows and Linux via CI.

## 2026-11-08: pull requests skip the CI parts their change cannot affect (FR-191, owner decision)

- [x] T144 (FR-191) `.github/scripts/ci-changes.js` (the one decision: code, themes, ui, macos; derived UI closure; version-only bumps; fail open), `ci-changes.sh` runs it; `ui-platforms.yml` (a `changes` job, shards on ui=true, "UI suite complete" passes on ui=false, prefilter paths), `ci.yml` (office layout and package smoke steps on ui), `macos-pr.yml` (the first step decides, the rest on macos=true); `scripts/test-ci-changes.ts` (`test:cichanges`, in `npm test`), `scripts/test-ui-suite.ts` (wiring); `docs/development.md`, fragment `changelog.d/008-ui-skip-non-ui.md`. Mutation-checked. Review of #1349: base copy of the decision, safe printing, deleted and unreadable names, wider roots, merge-queue wording, more rows.

## 2026-11-10: the release clip shows the new features of v0.1.15 (FR-197)

- [x] T153 (FR-197) `scripts/release-video.js`: scenes `real-crews` (spec 097 FR-335..FR-337) and `real-drag` (spec 097 FR-345..FR-355) with `refs`; `Scene:` fields in `changelog.d/097-crews-real-office.md` and `changelog.d/097-real-drag.md`; `scripts/test-release-video.js`: catalogue, `--list`, the v0.1.15 choice, two mutants
- [x] T154 (FR-198) `scripts/usage-lib.js` `cumulative` adds whole cents per machine/day/model like `dailyRows` (and returns `totalCents`); `scripts/usage-readme.js` compares the chart's cents to `totalCents` exactly; `scripts/test-usage.js` three-machine sub-cent case. Issue #1449.

## 2026-11-10: every UI driver ends with its whole process tree (FR-199)

- [x] T155 (FR-199) `scripts/ui-suite.js` `runOne`: `detached` (POSIX), `guardTree` and `killTree` at the limit for every driver, `launch` option for tests; `scripts/test-ui-suite.ts` two cases (time limit leaves no grandchild; SIGINT/SIGTERM end the tree and remove the user-data folder); `d.killTree` removed from `scripts/release-video.js`; `scripts/test-release-video.js` source check follows; `changelog.d/008-uisuite-kill-tree.md`.

## 2026-11-10: the Mac title bar check on CSS pull requests (FR-200, issue #1469)

- [x] T156 (FR-200) `.github/workflows/mac-titlebar-pr.yml` (own file: `paths:` is workflow-level); `scripts/test-ui-suite.ts` (filter, wiring, path matcher, mutants), `scripts/test-electron-cache.ts` (`TYPICAL_MIN`). Not blocked: #1458's failure is fixed on `main` by PR #1537 and the PR's own `Mac title bar (path-filtered)` job passed at its head, so no `[KNOWN GAP]` marking was needed.

## 2026-11-11: a driver that waits on the OS window focus never runs next to another window (FR-210)

- [x] T170 (FR-210) `scripts/ui-suite.js`: `focus: true` on `shots-097-screens` (both entries) and `check-097-hover-card`; `main` runs the other entries at the job count and then the `focus` entries alone when drivers share a desktop; `scripts/test-ui-suite.ts` overlap test and a mutant; `changelog.d/008-uisuite-focus-serial.md`. Issue #1498.

## 2026-11-11: a missing build fails in seconds with its path (FR-211)

- [x] T171 (FR-211) `scripts/ensure-electron.js` `buildProblem`; `scripts/ui-suite.js` `main` and `runOne` and `scripts/check-parallel.js` `main` stop on it before Electron; the other plain-Node Electron launchers (`check-mac-titlebar`, `check-office-overlap`, `check-theme-geometry`, `check-perf`, `world-matrix`, `perf-record`, `release-video`) call it too; `scripts/test-ui-suite.ts` runs every site against a folder with no build (message, failure, fast) as asserts on a copy of `scripts/` (no per-site mutants); `buildProblem` shows the file relative to the repo folder.

## 2026-11-11: a name given to --only that matches no driver fails the run (FR-212)

- [x] T172 (FR-212) `scripts/ui-suite.js` `unknownOnly` and `editDistance`; `main` throws the unknown names before anything starts; `scripts/test-ui-suite.ts` covers an unknown name, a `NOT_IN_SUITE` name, a near name and a label, with a mutant.

## 2026-11-12: the Xvfb screen is as big as the window at the requested density (FR-213)

- [x] T173 (FR-213) `scripts/ui-suite.js` `xvfbScreenArgs` and `launchCommand` (the xvfb path of `runOne`); `scripts/test-ui-suite.ts` checks the argument and the argv shape with two mutants. Linux/Xvfb run by the coordinator, see the PR.
- [x] T174 (FR-214) `scripts/check-ui-text.js` `run()`: pointer to 0,0, wait for no `:hover` under the roots, `hovered` finding, `UITEXT_MUTANT=hover`; `changelog.d/008-1591-xvfb-screen.md`. Linux/Xvfb run by the coordinator, see the PR.
- [x] T175 (FR-214, round 2) `scripts/driver-helpers.js` `pointerOff`; `scripts/check-097-chat-contrast.js` and `scripts/shots-102-arcade.js` reset the pointer and assert no `:hover` at the colour read, mutants `CONTRAST_MUTANT=hover`, `ARCADE_MUTANT=hover`.
- [x] T176 (FR-215) `scripts/driver-helpers.js` `pointerOff` (re-sent move, labelled failure); `scripts/test-ui-suite.ts` fake-page test with two mutants; `changelog.d/008-1648-pointeroff-wait.md`.
- [x] T177 (FR-268) await every `H.key` call and wrapper call in `scripts/*.js`; `checkKeyAwait` in `scripts/test-ui-suite.ts` parsed with the TypeScript compiler (aliases, destructures, wrappers, `case`, ternary and comma forms), a fixture per closed form and a mutant per real-driver form; `changelog.d/008-1653-await-key.md`.
- [x] T179 (FR-216) `scripts/driver-helpers.js` `pointerOff` (capture listener for the 0,0 move, two clear samples a frame and 100 ms apart, re-send on a re-hover); `scripts/test-ui-suite.ts` vm stub-page test with two mutants; `changelog.d/008-1719-pointeroff-two-samples.md`.
- [x] T180 (FR-193 amended) `release.yml` runs `npm run build` instead of `npm run typecheck` before `npm test`; `scripts/test-ci-typecheck.js` also reads `release.yml`, with a mutant that restores the typecheck step (v0.1.20 release run 43685791437)
- [x] T181 (FR-118, delta 2026-11-15) `CHANGELOG.md` `## v0.1.20 (not released, 2026-11-15)` section so `v0.1.21` can be tagged; fragments left unfolded; follow-up issue #1784 (`previousRelease()` counts a tag with no published release)
- [x] T182 (FR-217) `scripts/release-video.js` sets `UI_SUITE_XVFB=1` for the Linux recording and `reset()` fails a page whose `innerWidth`/`innerHeight` is not 1440x900; `scripts/test-release-video.js` tests with mutants; stills of the lounge scene looked at under xvfb (issue #1789)
- [x] T183 (FR-218) `scripts/release-video.js` `FILL_SCENES` and `chooseScenes` fill to three scenes; `scripts/test-release-video.js` updated; `changelog.d/008-1789-release-video-scenes.md`; README step 4.1 says so (issue #1790)
- [x] T184 (FR-270, delta 2026-11-15) `scripts/release-video.js` `lounge` scene presses the limit slip's Remove limit before filming; `scripts/test-release-video.js` source check with two mutants; `changelog.d/008-1792-lounge-popover.md`
- [x] T185 (FR-271, delta 2026-11-15) the previous-release refusal names the "not released" section fix; `changelog.d/README.md`; `scripts/test-changelog.js` (a not-released section passes, an unfolded real release is refused with the hint)
- [x] T186 (FR-272, delta 2026-11-17) `scripts/build-site.js` exports `bulletSiteProblems`/`landingBullet`/`LANDING_REF_RE`; `scripts/changelog.js` `check()` runs them on each fragment bullet; `scripts/test-changelog.js` with four mutants; `changelog.d/README.md`; `changelog.d/008-1834-fragment-site-check.md` (issue #1834)

- [x] T187 (FR-211, delta 2026-11-17, issue #1850) `scripts/test-ui-suite.ts`: the five `Date.now() - t < 5000` halves are gone (missing-build `main`, `runOne`, `check-parallel`, the five launchers, `--only`); the property is asserted by the calls made (`calls.join(",") === ""`); mutant: `main` calls `ensure` before the build check.
- [x] T189 (delta 2026-11-17, issue #1853, part 1: tests n to z) the fixed wall-clock `<` limits in 17 `scripts/test-[n-z]*.ts` suites are replaced: wall halves deleted where the assert already names the cause, `cpuMs` (CPU time) for linear-time guards, 30 s hang backstops for sleeping waits; mutants per site; `changelog.d/008-1853-n-z-wallclock.md`
- [x] T190 (delta 2026-11-17, issue #1853 part 1) `scripts/hang-backstop.ts` (`withBackstop`, `assertCpuUnder`, self-tested in `test-checkpoints.ts`); no fixed wall-clock limit left in the asserts of `test-a*` to `test-m*`: property asserted (`cleanQuery` cut before split, bomb reason), hang backstop, or CPU time with a generous cap; `logTimerDelays`, `assertCutFirst`, `assertCpuUnder` (on `cpuMs`, wall backstop, async refused); caps sized to measured CPU; mutants as the spec delta lists; `test-teamops.ts` uses `assertCpuUnderAsync` (its local `cpuAsync` dropped)
- [x] T191 (FR-272 amended, delta 2026-11-18, issue #1864) `siteRules` option on `check`/`build`/`notes` in `scripts/changelog.js`; `scripts/release-notes.js` passes `false`; `scripts/test-release-nodeps.js` (`test:releasenodeps`): the verify job's commands under a no-dependency require hook, `check()` off and on; five mutants; `changelog.d/008-1864-release-verify-nodeps.md`

## 2026-11-13: the launchers with a window wider than 1280 get the sized Xvfb screen (FR-269)

- [x] T178 (FR-269) `launchCommand` of `scripts/ui-suite.js` in `check-office-overlap.js`, `check-theme-geometry.js`, `check-mac-titlebar.js`, `world-matrix.js`, `installed-app-ci.js`; `scripts/test-ui-suite.ts` source check with a mutant; `changelog.d/008-1628-xvfb-screen.md`. The decision table and the DPR 2 CI numbers are in the spec.

## 2026-11-19: the last wall-clock limits in test asserts (issue #1853)

- [x] T370 (delta 2026-11-19, issue #1853, part 3) `scripts/test-schedules.ts` (`assertCpuUnder`), `scripts/test-check-parallel.js` (worker 0 reads the memory 0 times), `scripts/test-release-video.js` (wall half dropped; `ETIMEDOUT` is the property): no fixed wall-clock `<` limit left in the asserts of `scripts/test-*`; two mutants die at their own text.
- [x] T374 (delta 2026-11-19, issue #1914) `scripts/ui-suite.js` (`sharedDesktop`: Linux with a forced ratio above 1 runs under xvfb), `scripts/shots-102-arcade.js` (window size read after each load, `ARCADE_MUTANT=smallwin`), `scripts/test-ui-suite.ts`: the arcade driver at `UI_SUITE_DPR=2` and `1.5` is not run on a desktop that clamps the window; the mutant dies at its own text.
- [x] T394 (delta 2026-11-20, issue #1946) `scripts/release-video.js` (`--world`, `WORLDS`, `worldQuery`, `recordEnv`, the `arcade` scene, `contactArgs` and the `-stills.jpg` contact sheet), `scripts/test-release-video.js`: the release clip can film the Retro arcade; the picker, `AUTO_MAX` 4 and the 5 MiB GIF cap are unchanged.
- [x] T397 (delta 2026-11-20, issues #1954, #1946) `scripts/release-video.js` (the lounge scene's comment: one selector for both worlds), `scripts/test-release-video.js`: `--world retro` with the `lounge` scene is accepted and the scene has no world branch.
- [x] T400 (delta 2026-11-20, issue #1239) spec 008: the cause measured; `needFocus` takes `host: true`; the two `check-browser-tabs` entries are `focus: true` [FR-210]
- [x] T401 (delta 2026-11-20, issue #1239) `scripts/driver-helpers.js` (`needFocus` host reading), `scripts/check-browser-tabs.js` (`host: true`), `scripts/ui-suite.js` (`focus: true`), `scripts/test-ui-suite.ts` (the cases) [FR-210]
- [x] T432 (delta 2026-11-22, issue #1723) `scripts/ui-suite.js` (the three `check-097-kids` entries are `focus: true`), `scripts/test-ui-suite.ts` (the pinned list) [FR-210]
- [x] T427 (delta 2026-11-22, issue #1239) `scripts/ui-suite.js` (the Flat and Photo entries of `check-080-browser-expand` are `focus: true`), `scripts/test-ui-suite.ts` (the pinned list) [FR-210]
- [x] T493 (delta 2026-11-23, issue #2070) `scripts/ui-suite.js`: a start line per driver and per retry, shard 1's head start per OS (600 s on darwin), a driver's weight from its label's timing entry first; `scripts/test-ui-suite.ts`: the cases [FR-182, FR-189]
- [x] T494 (delta 2026-11-23, issue #2070) `.github/workflows/ui-platforms.yml`: four macOS shards, a 75-minute macOS limit checked against `scripts/ui-shard-budget.js` (one estimate, reviews of PR #2071: ask <= limit <= ask + 5, cap 80, a linear parser); `scripts/test-ui-suite.ts`, `scripts/test-ui-platforms-events.ts`, `scripts/test-electron-cache.ts` (a per-OS limit): the pins and the growth guard [FR-182]
- [x] T581 (delta 2026-11-25, issues #2118, #1930) `scripts/ui-suite.js`: Linux runs under xvfb unless `UI_SUITE_DESKTOP=1` with a display, `desktopNote` and `desktopSize`, `xvfbProblem` (one stop when `xvfb-run` is missing); `scripts/test-ui-suite.ts`: the chooser cases, the note texts, the old-default mutant; `docs/development.md`, `docs/agent-notes.md` [FR-465]
- [x] T583 (delta 2026-11-25, issue #1853, part 4) `scripts/test-teamcreate.ts`: the two wall-clock `<` limits (`Date.now() - t0 < 1500` for 200,000 `rows` keys, `< 10_000` for a 30,000-member record) assert a count through a Proxy (at most 32 property reads, at most 64 members looked at) with a 30 s hang backstop; mutants `the rows object is counted by reading every key` (section `arguments`) and `the members list is not cut before it is read` (section `folders`).
- [x] T603 (delta 2026-11-26, issue #1623, FR-190 amended) `scripts/ui-suite.js` (`evidenceLines`, `driverLogText`, `writeDriverLog`: a passing driver's `[evidence]` lines printed, capped at 8 of 240 characters through `printable`; every driver's log written to `<out>/logs/<label>.log`), `scripts/check-097-pencil-ease.js` (the `motion:` line as evidence), `scripts/test-ui-suite.ts` (the cases and five mutants).

## 2026-11-30: the apt packages CI installs (issue #1781)

- [x] T667 (delta 2026-11-30, issue #1781, FR-501) `docs/development.md` "CI apt packages" table (package, where, why, why unpinned); `scripts/test-ci-apt-packages.ts` + `test:ciaptpackages` in `package.json`: every apt/dpkg install under `.github/` must be in the table and every row installed; Windows-line-end safe, loud on no-op, mutants.

## 2026-11-29: the memory-wait scenario no longer reads dist/ (issue #2164)

- [x] T620 (delta 2026-11-29, issue #2164, FR-211, FR-125) `scripts/test-check-parallel.js`: the low-memory and worker-0 scenarios inject `build: () => ''` (they returned the job count when `dist/` was missing); a missing-build mutant is killed at "no job failed under low memory"

## 2026-11-29: security fixes first in the release notes (issue #2127)

- [x] T640 (delta 2026-11-29, issue #2127, FR-486) `scripts/changelog.js`: the `Security: yes` fragment field and `securityFirst` ordering in `pending()` (shared by `build` and `notes`); `scripts/test-changelog.js`: a mixed fixture proves the order and the fold equals the notes, old fragments keep their order, a text mutant (Windows-line-end safe, loud when not applied, require cache cleared) dies at "FAIL security-order"; `changelog.d/README.md` documents the field
