# Tasks: Office view, densities, list view and filters

**Input**: [spec.md](spec.md), [plan.md](plan.md). Completed tasks are what the code already does (checked against it on 2026-10-16); open tasks are gaps.

## Done (as built)

- [x] T001 Office floor with rooms per folder and desk per agent (`src/renderer/app.js` roomHTML/unitHTML) [FR-001]
- [x] T002 Densities `full/roomy/card/mini/micro` and probe-based `chooseLayout` with cache [FR-002, FR-003]
- [x] T003 Desk scenes per status and status words/badges (never colour alone) [FR-006]
- [x] T004 Waiting/error-first sorting in rooms and helper strips [FR-007]
- [x] T005 Status pills with counts and filter; folder filter dropdown [FR-008]
- [x] T006 Helper strip with 1/3 helpers, `+N more` expand in place, boost with leftover space [FR-009]
- [x] T007 List view [FR-010]
- [x] T008 Keyed DOM morphing so only changed agents update [FR-011]
- [x] T009 CSS-only animation in compact scenes, `prefers-reduced-motion` [FR-012]
- [x] T010 Demo data toggle [FR-013]
- [x] T011 Minimum font size 10.5px in CSS [FR-004]
- [x] T012 Screenshots for 12/15 agents at 1440x900 and 1280x800, closed and chat open (`docs/screenshots/m2..m5-*`)
- [x] T013 Re-measure densities, overflow and min font headless on 2026-10-16 (see plan "Verification status")

## Open

- [x] T020 (overlap/clipping, floor overflow and the 10.5px minimum are checked; runs in CI as `office-check`) Automate the office checks: a `scripts/` check (Electron under xvfb or a DOM harness) asserting, for SIM=12 and 15 at 1440x900 and 1280x800, no page/floor overflow and min font >= 10.5px; run it in CI on Linux. [FR-015, constitution V]
- [x] T021 Resolve the README/measurement drift for SIM=15 @1280x800 closed (`card` documented vs `mini` measured): re-check, then fix README or the layout search. [FR-016]
- [ ] T022 Improve `micro` helper figures and nameplate truncation when narrow. [FR-017]
- [x] T023 Keyboard navigation between desks (arrow keys), with a spec delta first. [FR-019]
- [x] T024 Hand-check the office on macOS and Windows and record it here. [VI] (`real:` 2026-10-21, owner (Vikram) hand-check, closed by the owner's decision: macOS in daily use; Windows looked at with a colleague on 2026-10-21. Findings filed from that Windows session: #467 (Settings > Agent apps offered no install option; Copilot was not detected or installable without Node.js; PowerShell/winget commands in PR #469) and the MCP sign-in sharing (#471, merged; real check in PR #478). Not covered: no scripted checklist was recorded (15 agents, 1440x900/1280x800, overlap, 10.5px, fonts, window chrome were not measured item by item on these machines), and `docs/screenshots/` has no screenshots from a real Mac or Windows PC; see the spec's Changes, 2026-10-21 *owner hand-check*.)
- [x] T025 `scripts/check-office-overlap.js` + `npm run check:office`: Electron/xvfb driver; bounding-box intersection and clipping check between desk cards, helper tiles, more chips, helper strips and plates for SIM=12/15 x 1440x900/1280x800 x 0/1/3/all rooms closed x `?closed=` variants; optional screenshots (`OFFICE_SHOTS=dir`). [FR-021]
- [x] T026 Rename the helper strip class `strip` -> `hstrip` so the chat agent bar's `.strip` no longer applies. [FR-020]
- [x] T027 Layout search: candidate `full` with 2 helpers; helper cap per candidate for `full`. [FR-022]

## Changes 2026-10-18 (issue #126)

- [x] T028 Renderer shows a main agent's title in place of the folder name (cards, chat header, list, strip, lobby, toasts), folder in the tooltip and accessible name; simulator titles; `check:office`; screenshots at 1440x900 and 1280x800

## Changes 2026-10-18 (one-agent folders)

- [x] T029 Room headers adapt to their width (container queries: name ellipsis, plant and MCP button in narrow headers, credit total to the tooltip under 280 px) [FR-023]
- [x] T030 `check:office`: `simrooms=solo` combinations and a header overlap check in every combination; screenshots at 1440x900 and 1280x800 [FR-024]
- [x] T031 Name and status word share the line in `mini`/`micro` (the status shrinks first; the name has a max width); `check:office` name check [FR-025]

## Changes 2026-10-19 (first run)

- [x] T032 Welcome card for an empty office; screenshots [FR-026]
- [x] T033 (2026-10-19) Positioning: many harnesses, anyone with agents (welcome card, About agent kinds, README, package.json, repo description) [FR-027]

## Changes 2026-10-21 (live activity on the desks)

- [x] T034 `src/renderer/liveact.js`: readout rules (latest sentence of thinking or reply, tool verb phrase, Simple words), masking through `dist/shared/redact.js`, per-agent throttle (<= 4/s); `scripts/test-liveact.ts` + `npm run test:liveact` [FR-028, FR-030, FR-031]
- [x] T035 `app.js`: feed the readout from `onLiveEvent` (main agents only), clear it at turn end; show it in the `full` `.task` / card `.intent` line while busy; repaint by `textContent` at most 4/s [FR-028, FR-029, FR-030]
- [x] T036 Layout search: `full` candidates with a side panel first (fixed width, reserved per main desk), only when it fits; layout key follows the setting; `styles.css` with theme tokens [FR-029, FR-030]
- [x] T037 Settings > General: *Live activity on desks* switch (default on, `localStorage`) [FR-032]
- [x] T038 `scripts/shots-001-live-activity.js`: simulator driver and screenshots at 1440x900 and 1280x800, dense (15) and sparse (3); `check:office`, `check:geometry`; README, CHANGELOG, specs index [FR-029]

## Changes 2026-10-22 (grown desks when there are few agents, owner)

Numbered T088..T102 since 2026-10-23 (first written as T057..T071; PR #511 took T057..T062 on main first, and #554 uses T072..T087, T103, T104).

- [x] T088 `src/renderer/probe.js` (`GROW`, `largest`, `better`, `pick`) and their cases in `scripts/test-probe.ts` (`npm run test:probe`) (synthetic fit tests; box model with 1, 2, 4, 6, 10, 15 agents in 1-3 folders at 1280x800, 1440x900, 1920x1080) [FR-041, FR-042, FR-046]
- [x] T089 `chooseLayout`: grow search after the candidates (after `full` or `roomy`, at f >= 1.1; never `card`/`mini`/`micro` or a forced density); `renderOffice` sets `--gf` and `data-grow`; helper boost after [FR-041, FR-042, FR-044]
- [x] T090 Grown card text: `liveact.js` `long` readout (+ `test:liveact` cases); `deskLine` grown text (readout, last reply excerpt masked, task); `fitSide` on grown text lines after render and paint; `styles.css` grown rules (height, widths, two-line title, max 8 lines, fade) [FR-043, FR-045]
- [x] T091 `sim.ts` `simrooms=1..5`, `simhelpers=0`; `scripts/check-office-fill.js` driver + `npm run check:office-fill` + `scripts/ui-suite.js`; `shots-001-live-activity.js` forces `full` for the side-panel part [FR-046]
- [x] T092 `check:office`, `check:geometry`, `npm test`; screenshots `docs/screenshots/001-fill-{4,6,15}-{1440x900,1280x800}.png` (simulator); README office section, `changelog.d/001-office-fill-space.md`, the specs-index block of this spec [FR-045, FR-046]
- [x] T093 (review of #532) `liveact.js` `excerpt(raw, redact)`: mask the raw reply, then `plain`, then cut; `grownLine` uses it and fails closed (`Finished.`) without `redact`; `test:liveact` token cases (ghp_, github_pat_, sk-, Bearer; plain, backticks, bold, underscores, code block, link) [FR-043]
- [x] T094 (review of #532) The `src/shared/redact.ts` underscore fix (key shapes anchored on "no letter or digit before", `test:redact` cases, spec 012 FR-080 delta) moved to PR #543, which owns it; #532 carries none of it and merges after #543 (its `check:office-fill` `_${PAT}_` case depends on it) [FR-043; spec 012 FR-080]
- [x] T095 (review of #532) `liveact.js`: `long` computed lazily in `of()`; `chooseLayout` starts with `GROW=0`; `test:probe` source check [FR-042, FR-043]
- [x] T096 (review of #532) `check:office-fill`: `ghp_` and `github_pat_` tokens in the done reply; FR-042, README and CHANGELOG say *f* may drop several steps at once [FR-042, FR-046]
- [ ] T097 (review of #532) One helper for "mask the raw text, then strip the Markdown": #541's shared `safetext.js` and `DurbarLiveAct.excerpt` become a single helper. Whichever of #532 and #541 lands second points `grownLine` and the non-grown Done desk text (`taskOf`) at that helper and removes the other [FR-043]

## Changes 2026-10-22 (owner decisions on #532: grown desks first; a wide grown desk shows more in columns)

- [x] T098 Spec: owner decisions recorded (FR-029 order, decision (2) replaced), FR-047..FR-050; plan delta [FR-029, FR-047..FR-050]
- [x] T099 `src/renderer/probe.js` `GCOL`, `grownCols`; `scripts/test-probe.ts` cases [FR-047, FR-048]
- [x] T100 `liveact.js` last tool phrase (`tool` in `of()`) + `test:liveact`; `a.busySince` in `setState`, the 30 s tick [FR-047]
- [x] T101 `cardHTML` grown side column (`.gx`: reply excerpt, facts); `renderOffice` sets `data-gc`, `--gm/--gr/--gs`, `fitLines` on reply; `styles.css` grid columns, measure, collapse [FR-047..FR-049]
- [x] T102 `check:office-fill`: 1 and 2 agents at 1440x900, 1280x800, 1920x1080 (multi-column, measure <= 90 characters per line, page rules); mutation check; `npm test`, `check:office`; screenshots `001-fill-{1,4,6}-1440x900.png`, `001-fill-1-1920x1080.png`; changelog fragment, README [FR-050]

## Changes 2026-10-22 (finished agents roll in, owner)

- [x] T072 `src/renderer/shutters.js` (`finished`, `kindOf`, `roomPlan`, `split`, `RECENT_MS`, `OLD_CAP`) + `scripts/test-shutters.ts` (`npm run test:shutters`, in `test:serial`); `copy-assets.js`, `index.html` [FR-051, FR-052, FR-057]
- [x] T073 `app.js`: `officeModel` splits `mains`/`rolled`; layout key; `roomHTML` shutter row (strips, chips, `+N`), `.peek`, labels, `rolling` class; `__durbarSimUi.render` [FR-051..FR-054]
- [x] T074 (replaced by T081/T082: the strip and chip became the lounge) `styles.css`: `.shutters`, `.desk.shut` strip and chip, `.peek` roll, roll-in; theme tokens; >= 10.5 px [FR-054, FR-055]
- [x] T075 (replaced by T082: the switch is now *Finished agents rest in the lounge*) Settings > Display: *Roll up finished agents* switch (`screens.js`, `durbar.shutters`) [FR-056]
- [x] T076 `check:office` (unchanged; its 15 agents now include rolled ones) and `check:office-fill` (keyboard reach, labels, hover card; 2 working + 3 finished, 1 recent + 2 old, at 1440x900 and 1280x800; open desks get the space); mutation checks [FR-053, FR-057]
- [x] T077 Screenshots `docs/screenshots/001-shutters-{1440x900,1280x800}.png` (simulator); README office section, `changelog.d/001-office-shutters.md`, the specs-index block [FR-057]
- [x] T078 (owner on #554, 18:48) Spec: horizontal squeeze (FR-052..FR-055, FR-057 amended, dated note) [FR-052..FR-057]
- [x] T079 Squeeze: `shutters.js` widths and slat cap; `roomHTML` desk grid plus a side group of panels and slats (room width counts them); `styles.css` panel, slat (vertical text), side card, squeeze animation; `test:shutters` [FR-052..FR-055]
- [x] T080 `check:office-fill` (row height kept, widths freed, slat text, side card), mutation checks, `check:office`, `npm test`; screenshots retaken; README, changelog fragment [FR-057]
- [x] T081 (owner on #554, 19:55) Spec: the lounge (couch, nap beds, speech bubble, rotating dreams; FR-052..FR-057 amended, dated note) [FR-052..FR-057]
- [x] T082 Lounge: `shutters.js` (couches, bed cap, width, turn); `app.js` lounge corner with the agents' own characters (`avatar`), bubbles and their turn, setting renamed; `styles.css` couch and bed art from theme tokens; `test:shutters` [FR-052..FR-056]
- [x] T083 `check:office-fill` (corner in the row, bubbles inside and >= 10.5 px, keyboard, deterministic turn), mutation checks, `check:office`, `npm test`; screenshots retaken; README, changelog fragment [FR-057]
- [x] T084 Lounge polish (coordinator review): 64 px seats and bunk beds so the characters fill the height, bubbles on up to 3 lines in the upper part, names on the characters, corner at least 150 px; `test:shutters`, `check:office-fill` (names, character size, bubble lines), screenshots retaken [FR-052, FR-053, FR-057]
- [x] T085 (review of #554, fjcabello) Spec: the state is `data-state` and the first `is-*` class, the resting kind `rest-recent`/`rest-old`; FR-051's helper and away rules checked in the page; stale wording [FR-051, FR-054, FR-057]
- [x] T086 `app.js` desk buttons `data-state` (state class first, `rest-*` kind, `data-rest`); `styles.css`, `shots-033`, `shots-034`, `check:office-fill` selectors; `test:shutters` source checks of `shutInput` (away, busy helper); `check:office-fill` cases (a Done agent with a working helper keeps its desk and helper; an agent away at a place is not in the lounge), mutation checks; stale strip/chip wording (`app.js`, `shutters.js`, `styles.css`, `driver-helpers.js`, `test-shutters.ts`) [FR-051, FR-054, FR-057]
- [x] T087 (review of #554, fjcabello, 23:09) Cause of the blurred desk scene beside the lounge (a composited halo animation, not the layout); `styles.css` halo pulses `fill-opacity`; `check:office-fill` same scene box and sharpness with the lounge on and off, mutation checks (old halo; a rule that moves scenes beside the lounge); `check-theme-art`; spec note, `docs/agent-notes.md` [FR-057]
- [x] T103 (CI on #554 after #511/#552) `chooseLayout`: `headsFit` (the header steps of `fitUsage`, now `fitHead`) is part of "fits"; size-only fit kept as fallback; `check:office` with DejaVu fonts [FR-023]
- [x] T104 (CI on #554 after #552) The lounge resident's `C3` badge on its character (`.stage .desk.shut .chatno`), none in the peek; `shots-074-navigator` [FR-054, spec 074 FR-012]

## Changes 2026-10-21 (layout speed, PR #457 finding)

- [x] T039 `src/renderer/probe.js` (`svgHollow`, `styleSplit`), `probeSet` in `chooseLayout`, `@property` for `--w`/`--min`/`--cols` in `styles.css`; `scripts/test-probe.ts` (`npm run test:probe`) [FR-033]
- [x] T040 Before/after timing and a layout comparison over 54 cases on the simulator; `check:office`, `check:geometry`, `shots-033`; spec 001 and 033 Verification, `specs/README.md`, CHANGELOG, `docs/agent-notes.md` [SC-004]

## Changes 2026-10-22 (who is where, who waits, what is scheduled; owner)

First build (PR #511, morning): T041..T046. The rail parts (T042, T043) were removed by the owner's decision of 2026-10-22 06:53 Zurich and replaced by T047..T052.

- [x] T041 `places.js` `tileChips` + `test:places` cases [FR-036]
- [x] T042 ~~the rail (Needs you, Scheduled, legend), strip mode, `renderRail`~~ built, then removed in T047 (owner)
- [x] T043 ~~`renderOffice`: rail then strip by the fit rule~~ built, then removed in T047 (owner)
- [x] T044 Lobby entries (name, activity, initials, count, "nobody", +N menu) and the 58 px lobby; `check:office` lobby rules [FR-036]
- [x] T045 Room header words and their fitting [FR-037]
- [x] T046 `sim.ts` `simsched=1` (kept); the rail driver and screenshots (removed in T047)
- [x] T047 Remove the rail: `#rail`, `renderRail`/`railHTML`, rail CSS, the rail/strip search and room-name fold in `renderOffice`, `check:office` rail rules, `scripts/shots-001-rail.js` and `docs/screenshots/001-rail-*` [FR-034..FR-039]
- [x] T048 `places.js`: `BOSS`, `BANK`, `POSTBOX`, `lobbyFit`, `lobbyOrder`, `postNext`, `lettersToday`; `test:places` [FR-038, FR-039]
- [x] T049 Boss: `syncDesks` pins, queue entries (badge, wait, order), click to the request, desk note, theme words (`theme.js`, `themegen.ts`) [FR-034]
- [x] T050 Bank: the cap break waits at the Bank with *Limit reached*; spec 068 and 024 cross-references; `shots-068-coffee.js` [FR-035]
- [x] T051 Postbox: next 3, today, flag, click to Settings > Schedules, the flying letter; `simsched` seeds a missed run [FR-038]
- [x] T052 `check:office` special tiles; `scripts/shots-001-lobby.js` driver and screenshots (1440x900, 1280x800; 15 and sparse; Clean Office and Retro Pixel); README, CHANGELOG, `specs/README.md`, `docs/agent-notes.md` [FR-040]

## Changes 2026-10-22 (review on #511, Ruben's agent, 08:35 UTC)

- [x] T053 Short lobby tooltips: visitor entries, "+N", place tiles, desk card title head cut to 200; `check:ui-text` passes with `simnames=long` [FR-036, spec 052 FR-168]
- [x] T054 `shots-001-lobby.js`: record the walk start with a `MutationObserver`, wait for the end state [FR-040]
- [x] T055 `parseCustomPlaces` renames a saved reserved or repeated name instead of dropping it; `sim.ts` reserves Boss, Bank, Postbox; `test:places` migration case through `parseSettings` (ids and mappings kept) [spec 024 FR-018]
- [x] T056 `test:places`: `VISITS.pin` same place, new label (M19); remove `tileSlots`/`tileChips` and their tests [FR-034, FR-039]

## Changes 2026-10-22 (review on #511, Paco's agent, 15:41 UTC)

- [x] T057 `screens.js` `openSettings('schedules')` (scrollInBody, heading focused); the Postbox click and `openSchedSettings` use it; no `scrollIntoView` [FR-038, spec 052 FR-055]
  - Check: `shots-001-lobby.js` clicks the Postbox and asserts Settings is open, `#schH` has the focus and the outer page did not scroll; mutation (the old `scrollIntoView` path) fails it.
- [x] T058 `places.js` `postMissed` counts done one-time schedules with a `missed` or `failed` last run; `test:places` case [FR-038]
  - Check: `test:places`; mutation (back to `!s.done`) fails it.

## Changes 2026-10-23 (review on #511, Paco's agent, 2026-10-22 23:45 UTC)

- [x] T059 `shots-001-lobby.js`: hostile session titles for agents at the Boss (one inside "+N"), the Bank and the coffee corner, and a schedule prompt with markup; no element created in `#stage`, `#walkers` or `#modeMenu`, nothing runs, literal text in entries, labels, the menu and the Postbox [FR-036, FR-038]
  - Check: mutation (drop `esc(a.name)` in the lobby entry) fails it.
- [x] T060 `places.js` `postMissed`: one-time = `every === undefined && !rule` (as #560's `missedOrFailed`); `test:places` `every: null` case; the #560 hand-off in spec and plan [FR-038]
- [x] T061 Desk card title masked with `DurbarRedact.redact` before the 200-character cut, accessible name masked, name only without the module; driver case with a `ghp_` token across the cut; the #567 hand-off in spec and plan [FR-036, spec 041 FR-065]
  - Check: mutation (cut, then mask) fails it.
- [x] T062 `focusRequest(card)` shared by the answer bar's `show` and `openAtRequest` [FR-034]
- [x] T063 The chat badge of a sleeper in the lounge goes to the bed's foot corner so it does not cover the name; `check:office-fill` asserts badge and name rects do not meet (1440x900, 1280x800) [FR-054, issue 576]
  - Check: mutation (remove the `.rest-old .chatno` rule) fails it.

## Changes 2026-10-23 (a header that gains a part after the layout, merge-queue flake on 7a756cb8)

- [x] T064 `app.js` `renderOffice`: a layout picked with `heads: true` is searched again when a header on screen no longer holds its parts (`headHolds`, shared with `headsFit`), once per layout key and header contents (`HEAD_RETRY`); simulator hook `__durbarSimUi.quietHeads` and `paint`; `check:office` case `kinds WxH mixed kinds late siren` [FR-023]
  - Check: mutation (drop the relayout) fails the case at 1280x800 with DejaVu fonts.

## Changes 2026-10-23 (owner: linked screenshots follow the office)

- [x] T105 Spec FR-082/FR-083, plan delta, the rule in `AGENTS.md`, `.github/pull_request_template.md`, `docs/collaboration.md` [FR-082, FR-083]
- [x] T106 `scripts/shots-docs.js` on `ui-suite.js` `runOne` (`freeze: false`, `HERO_OUT`, `SHOTS_DIR`); `shots-006-home` honours `OUT`; `npm run shots:docs` [FR-082]
- [x] T107 `test:uisuite`: every README, gallery and landing image has a driver or a reason [FR-083]
- [x] T109 Pinned clock, time zone and locale for simulator screenshots: `src/main/simclock.ts`, `src/renderer/simclock.js` (first script), `DURBAR_SIM_CLOCK`; `test:simclock`; `--out <dir>`; `H.load` keeps `simclock` across a driver's reloads [FR-084]
- [x] T108 Retake the stale linked screenshots with `npm run shots:docs` (simulator, Linux Xvfb) and check each picture by eye [FR-082]
- [x] T110 `driver-helpers.js` `settleWalk` (in `waits`), used by `calm` and `shot` (`walking: true` opts out); `shots-001-lobby` uses it instead of its own copy; `test:uisuite` cases [FR-085]
- [x] T111 Issue #573 (owner: option b): gallery `040-theme-picker-1440x900.png` (new shot in `shots-040-aitheme`: the picker's own click on Durbar · Indian Court), landing `040-aitheme-preview-1440x900.png`; `NO_DRIVER` empty [FR-083]
- [x] T112 Review on #574 (fjcabello): `simClockSetup(dev, simulator)` pure and tested by behaviour (packaged and no-simulator are no-ops); `shots-docs` validates `SHOTS_DOCS_CLOCK` with `simClockQuery` before Electron; the rule names the `NO_DRIVER` path in AGENTS.md, the PR template, `docs/collaboration.md`, `.github/copilot-instructions.md` [FR-083, FR-084]
  - Check: `test:simclock`; mutations caught: no clock validation, validation after the Electron install, `simClockSetup` without the simulator guard, no `TZ`, main passing `true` for the simulator. Re-review: `test:simclock` also asserts main calls `simClockSetup(` exactly once (mutations: call removed, called twice).

## Changes 2026-10-23 (back from the Boss with reduced motion, Windows flake in check-office-fill)

- [x] T065 `app.js` `dropBack`: a figure on its way back that is dropped without a walk (reduced motion, no desk, not the office) draws the office again; `check-office-fill` case `lounge after the Boss, reduced motion` [FR-051]
  - Check: mutation (the reduced-motion branch back to `dropWalker`) fails the case.

## Changes 2026-10-23 (owner report: spare height left at the bottom, issue #619)

- [x] T066 Tests first: `test:probe` cases for `DurbarProbe.spreadRows`; `check-office-fill` case "spare height" (4 one-agent folders, 2 agents in 2 folders, 1 agent at 1280x600, 1280x800, 1440x900, 1920x1080): bottom gap at most max(24 px, even gap), even gaps within 1 px, rooms of a row equally tall; fails on `main` [FR-088]
- [x] T067 `probe.js` `spreadRows`; `app.js` `spreadOffice` after drawing (fit only); `styles.css` `.stage[data-spread]` room margins and row gap [FR-086, FR-087]
  - Check: mutations (no room growth cap; all the spare at the bottom; no spread call) fail the checks.
- [x] T068 Changelog fragment; `npm run shots:docs` retakes the linked office screenshots [FR-082]


## Changes 2026-10-25 (owner, issue #697: expanded helper cards when the office has room; started from scratch)

Numbers checked against `main` (00d340eb) and every open PR on 2026-10-25: none touches this spec. T069 and T070 stay unused.

- [x] T113 Tests first, pure: `scripts/test-helpercard.ts` (`npm run test:helpercard`, appended to `test:serial` keeping `main`'s list) for `src/renderer/helpercard.js` with the real `src/shared/redact.ts`: level 1 and 2 lines for running, done and failed records; *Task not reported*, *Result not reported*, *No activity reported yet*; a done record without a result never shows its task as the result; Simple uses plain activity words and never a command; *Live activity on desks* off drops **Now:**; fail closed with no or a throwing mask (only Durbar's words); `ghp_`, `github_pat_`, `sk-` tokens placed across every cut position in task, activity, result, error and model never survive, nor a piece; hostile markup stays text after `esc`. the **Now:** line from `s.now` (a tool start `{kind, tool, label}` gives the tool phrase in Expert and `plainChip` words in Simple, never the command; an intent; thinking); `test:probe` cases for `DurbarProbe.stepRuns` (true for fitting `full` / `roomy` with helpers; false for `card`, `mini`, `micro`, a forced density, no fit, no helpers) and for the helper step order (level 2, then 1, then today's path) and `HX_MIN_F`, with synthetic fit tests [FR-089, FR-090, FR-091, FR-097]
  - Review on #714 (fjcabello): `HX_CHARS` cases (a field of `HX_CHARS` + 1 and a 1 MB result: at most `HX_CHARS` in text, `title` and `aria-label`, a token across the cut never survives); a counting mask (once per field change, zero over 100 unchanged repaints); a CPU-time ratio case (1 MB result, 1000 repaints) against a baseline from the same run [FR-090, FR-092]
  - Review on #714 (fjcabello, re-review): `HX_TIP` case: a tooltip built from parts whose total is over 200 characters (a long task, activity and result, with a `ghp_` token placed across the 200th character) is at most `HX_TIP` characters, is cut from the already-masked parts (the token is `[redacted]` whole, no piece of it remains), and ends with the cutter's ellipsis [FR-093]
  - Check: mutations, each must fail a test: the tooltip cut before masking (a token piece survives); no `HX_TIP` cap (the tooltip is longer than 200); the raw length left in the `aria-label`; the memo removed (mask called per repaint); cut before mask; result falls back to the task; *not reported* replaced by an empty line; level 1 tried before level 2; `HX_MIN_F` ignored; `stepRuns` true for `card`; Simple **Now:** built from `toolTask`'s string (shows the command).
- [x] T114 (failed on `main` with 8 problems, passes here) Test first, Claude routing (review on #714: expected to fail on `main`): a `sim:` case in `check-office-fill.js` feeds Claude-shaped normalized events through the page's own handler (`window.__durbarSimEmit`), in the order the Claude mapper sends them: the `toolCall` `start` for `Agent` (and once with `Task`), then `subagent` `started` (with `task`), helper events, then the `toolCall` `complete` with output. A labelled **defensive** input (not something Claude sends: early argument streaming is for edit tools only, `edits.ts` `EDIT_TOOLS`) adds a `toolCall` `update` for that call id after the start and after the `subagent` event. Asserts: after the `update` the helper is still running (record `status` `running`, card not Done, block not collapsed); after `complete` the record has that `result` and the expanded card shows **Result:**; the parent chat has **no** tool chip for that call id and one sub-agent block. Then the fix: route every later phase of a call id with a record to `onTaskTool`, where only `complete` / `failed` end the helper; `subRec` removes an existing chip for that id [FR-095]
  - Check: mutations, each fails the case: routing only by the names `task` / `agent`; the early chip not removed; an `update` treated as the end (helper Done after the `update`).
- [x] T115 Simulator: `simhelpers=<1..6>` in `src/renderer/sim.ts` (every parent gets that many helpers, from `HELPER_NAMES`, so running, done and failed are mixed); with it, one Codex-shaped helper announced with no task and finished with no result. `simhelpers=0` and the default stay as they are, so no existing driver or picture changes [FR-097]
- [x] T116 Driver cases first, in `scripts/check-office-fill.js` (fail on `main`): the two reported sparse layouts (`?sim=2&simrooms=1&simhelpers=3`, `?sim=3&simrooms=1&simhelpers=2`) at 1440x900 and 1280x800, chat closed and open: `data-hx` 1 or 2 on every strip (recorded), labelled lines present, *not reported* on the Codex-shaped helper, the office page rules (overlap, inside the room, no scroll, text at least 10.5 px); a streaming case (helper `toolCall`, `thinking`, `status` intent and a `subagent` completion through `window.__durbarSimEmit`; every box equal within 0.5 px before and after); a theme switch through the real Settings path to Retro Pixel and back, then the page rules again; a helper added after the first layout; a **cached render** (a status event through `__durbarSimEmit`, same layout key) still shows `data-hx`; **connectors** on a `data-hx` strip: no per-card connector is drawn (`::before` of each card has `content: none`), the strip's stub and top line are inside the strip's unit, for strips of 1, 2 and 3 columns; the FR-091.2 case (two parents in one room at a size where neither level fits at *f* 1.4, found on `main` first from 1280x600 down and written into the driver's table and the spec's result): `data-hx` absent and every box equal to `main`'s within 0.5 px; 15 agents: `data-hx` absent, density `card` at 1440x900 and `mini` at 1280x800 with the chat closed (FR-088), and with the chat open the densities `main` gives (measured on `main` first and written into the driver's table and the spec's result). Every wait is `until()` on a condition with a generous timeout and its result asserted (`until` never throws) [FR-091, FR-092, FR-094, FR-096]
- [x] T117 `src/renderer/helpercard.js` (UMD, pure), listed in `scripts/copy-assets.js` and `index.html` after `safetext.js` [FR-089, FR-090]
- [x] T118 `app.js`: `HX` layout parameter (reset first in `chooseLayout`, restored from `layout.hx` in `renderOffice` next to `HCAP` and `GROW`), the helper step gated by `DurbarProbe.stepRuns` before today's grow step, a result with today's grow fields (`hcap: 3`, `fit`, `boost`, `heads`) plus `hx`, `s.now` stored by `onSubEvent`, the boost with `HX`, `THEME.themeIdForCache()` in the layout key; `unitHTML` emits `data-hx` and `helperCardHTML` for levels 1 and 2, `helperTileHTML` unchanged for level 0; the card's `aria-label` and `title` from the masked parts; Simple activity through `plainChip` [FR-089..FR-093]
  - Check: mutations, each fails T116 or T113: theme id dropped from the key; `HX` not reset; `HX` not restored from `layout.hx` (the cached-render case); `hcap` left out of the helper-step result (every helper behind "+N more"); `stepRuns` true for `card` (`test:probe`).
- [x] T119 `styles.css`: `.helpers.hstrip[data-hx]` grid and `.helper.hc.hx` fixed heights per level; on a `data-hx` strip the per-card connectors off, the strip's stub and dot kept, one top line over the strip's width (1..N columns), level 0 connectors unchanged; whole-line clamps, `--muted` for *not reported*; theme tokens only, nothing under 10.5 px, no transition; `test:theme-tokens` and `test:theme` pass (no `#` plus hex digits in comments: write "issue 697") [FR-094]
- [x] T120 `check:done-desk-mask`: a sparse pass with `simreply=secrets` on both regression scenarios at 1440x900 and 1280x800, Expert and Simple, and `noredact=1` (fail closed): no token or piece in any text node or attribute of the expanded cards [FR-090]
  - Check: mutation (expanded card text from the raw record, unmasked) fails it.
- [x] T121 (done 2026-10-25: Retro 15/15, all seven themes 105/105 once locally; `chooseLayout` medians in the spec's *build* section, at most 50 ms) `check:geometry` gains a sparse scenario that draws expanded cards (`?sim=3&simrooms=1&simhelpers=2`, both sizes) next to its 15 and 12 agents; on the PR it runs Retro Pixel (spec 008 FR-111), and the PR says the other themes are checked on `main` / nightly (`CHECK_ALL_THEMES=1` run locally once if the machine allows, said in the PR); `check:office` and `shots-001-live-activity` pass unchanged; `chooseLayout` timed in both regression scenarios with an instrumented copy of the build, alternating with `main` (median at most 150 ms); results written in the spec [FR-091, FR-094, SC-004]
- [x] T122 (done 2026-10-25: the pictures made from `main` and from this branch were compared; only the sparse offices with helpers changed) Screenshots: new `001-helpers-2-{1440x900,1280x800}.png` and `001-helpers-3-{1440x900,1280x800}.png` from `check-office-fill` (driver entry in `DOC_SHOTS` only if linked); `npm run shots:docs -- --only check-office-fill,shots-001-lobby,shots-024,shots-001-live-activity,shots-themes` and keep every linked picture that changed (expected: the sparse offices with helpers, such as `001-fill-1`, `001-fill-4`, `001-fill-6`, `001-lobby-3`); look at each one; the 15-agent pictures must not change beyond desk-scene animation [FR-082, FR-096]
- [x] T123 (done 2026-10-25) Docs: README office text (helpers show what they do when there is room; *not reported* when the app does not send it; Codex sends no result; **Task, Result and Failed text is always on the floor when there is room, only Now follows *Live activity on desks*, there is no hide option and none is planned (owner decision, 2026-10-25): mind screen sharing** (owner decision 3, review on #714)), `changelog.d/001-helper-cards-build.md`, the spec's `specs-index` status, `[IMPLEMENTED]` tags and results, `docs/agent-notes.md` entry for anything learned (for example the Claude result order of T114) [FR-097]
- [x] T124 Owner answers on the three questions recorded in the spec (*Owner decisions*, Vikram, 2026-10-25 00:19-00:20 UTC: 1 b, `HX_MIN_F` 1.4; 2 a, no adapter change; 3 a, no new setting). They match the defaults, so FR-089 / FR-091 and the planned tests stay as written
- [x] T125 (done 2026-10-26, FR-169, issue #763) `test-helpercard` repaint timing: best of 3, same-run baseline, ratio limit 20 with a CPU-timer-tick floor, instead of `base * 6 + 15`. Check: a repaint that cuts the 1 MB again fails it (ratio about 4800).
- [x] T126 (done 2026-10-26) Decision recorded (FR-176): the unread marker is not kept across a restart; the spec, the README and the changelog say so [FR-176]
- [x] T127 (done 2026-10-26: `npm run test:unread`, 67 checks) Pure module `src/renderer/unread.js` (`DurbarUnread`: complete, seen, markRead, forget, has; `isShown`) and `scripts/test-unread.ts` (complete while shown, complete elsewhere, open, no re-alert, mark read, forget, hidden folder keeps the marker) [FR-170, FR-171]
- [x] T128 (done 2026-10-26) `shutters.js` `finished` is false while `unread`; unit tests for the couch/bed rule before and after reading [FR-173]
- [x] T129 (done 2026-10-26) Renderer: mark on the Done event, the badge on card, plain desk, list row and strip item, the accessible name and tooltip, one announcement, the pulse only without reduced motion, styles in `styles.css` [FR-171, FR-172, FR-175]
- [x] T130 (done 2026-10-26; checked in `check-unread`) Hidden folder or floor: no draw, no announcement, no count; the marker shows when the folder or floor is on again [FR-174]
- [x] T131 (done 2026-10-26; registered in `ui-suite.js`) Electron driver `scripts/check-unread.js` with `until()` waits, registered in `scripts/ui-suite.js`: seen vs unseen, chat open at completion, several unread, mark read, a completion in another chat, couch placement, reduced motion, keyboard [FR-170..FR-175]
- [x] T132 (done 2026-10-26: `pageCheck` with all 15 unread inside `check-unread`, both sizes, and `check:office`) `check:office` (xvfb) with all 15 desks unread at 1440x900 and 1280x800; text at least 10.5px [FR-177]
- [x] T133 (done 2026-10-26: 19 planted bugs, all caught; listed in the PR) Mutation checks (at least 10 planted bugs, each caught by a test or the driver); recorded in the PR
- [x] T134 (done 2026-10-26: README, changelog fragment, `001-unread-1440x900.png` in `DOC_SHOTS`; no other linked picture shows an unread desk, `shots-hero` retaken and unchanged apart from simulator noise) Docs: README, changelog fragment, linked screenshots that show the office retaken (`npm run shots:docs -- --only ...`), spec status and `[IMPLEMENTED]` tags
- [x] T135 (done 2026-10-26, FR-178, owner request + review round 1) Green `--desk-new` glow for New, amber-orange `--desk-needs` glow for needs-you (wins), only the person zooms (owner changes 10:45, 10:51), computed-colour asserts in `check-unread` (mutants caught: no green rule, no needs-you rule), review fixes (visibility, already-unread, Browser-tab double announcement, pulse emulation, two lounge drivers), screenshots retaken
- [x] T136 Issue #788 (FR-179): `check-office-overlap.js` first ("name narrower than its minimum", "folder pencil over the name", floors cases with schedules, the menu holds what gave way), then `app.js`: `nameSqueezed` in `headHolds`, `fitHead` give-way steps, `chooseLayout` prefers a layout where nothing gives way, the pencil in the header's flow, name tooltip with the path, MCP extras and Cost in the folder menu; `styles.css` the `no-*` classes
- [x] T137 Issue #788: linked pictures that show a room header retaken (`npm run shots:docs`), `changelog.d/001-room-name-readable.md`
- [x] T138 Issue #790 (FR-180): the notice in the office (`#filterNote`, floor top padding) and in List, `Show all` through the pill's own toggle, one `announce()`, styles and the Retro rule
- [x] T139 Issue #790 (FR-181): `sizingModel` leaves out the rolled agents the pill hides; `sizingLounges` simulator hook
- [x] T140 Issue #790: Electron driver `scripts/check-status-filter.js` (`npm run check:statusfilter`, registered in `scripts/ui-suite.js`): notice text and count, no lounge or band under Idle, Show all brings Noor and Maya back in the lounge and in List, both sizes; mutants (notice missing, wrong count, lounge width still reserved, List notice missing, Show all no-op) each caught, listed in the PR
- [x] T141 Issue #790: docs (README, `changelog.d/001-status-filter-notice.md`); no linked picture shows a filtered office or List, so none retaken
- [x] T142 Review on PR 816 (FR-180, FR-181): the note and the announcement name the hidden agents that need you (`needsMe`), `sizingLounges` reads `lastSizing`, contrast of the note in Clean Office and Retro (computed in `check-status-filter`); mutants: needs part dropped in the note and in the announcement, `sizingModel` returning its input, each caught
- [x] T143 Issue #812 (FR-182): `check-list-columns.js` first (fails on the fixed proportions: Agent app wider than Agent), then `.list-wrap` as one grid with subgrid rows and head, caps and floors, container-query give-way of Role then Folder at narrow widths
- [x] T144 Issue #812 (FR-182): `listRole` (Role without the agent app, sorting by the shown text), a tooltip on every cell (Usage always), the row's accessible name unchanged
- [x] T145 Issue #813 (FR-183, FR-184): the `.room::after` notch removed; the header pencil without a fill, a tile on hover and `:focus-visible`
- [x] T146 Drivers and gates: `npm run check:listcols`, registered in `scripts/ui-suite.js`; mutants (pencil fill, notch, Role repeating the app, the old proportions, no task tooltip, the narrow give-way) each caught, listed in the PR
- [x] T147 Docs: README List line, `changelog.d/001-list-widths-room-polish.md`, `npm run shots:docs` run in full; the linked pictures were compared with the committed ones and are pixel-identical, so none was replaced (see FR-184, Pictures)
- [x] T148 Review on PR 826 (FR-182, FR-184): the sorted column never gives way (`data-sort`, driver cases at 900x700 and 640x480 sorted by Role and Folder); the pencil's keyboard focus is reached with a real Tab from the previous control (Windows); room checks in every built-in theme that is dark
- [x] T149 Issue #850 (FR-185): `placeRen` stops at the details column's left edge and reserves 18px before a same-line role, so the pencil never covers either; `check:office` also tests the pencil against `.gx-h/.gx-t/.gx-l`, `.role` and `.intent` (mutant: the old limit, caught); `npm run shots:docs` run in full; the office-view pictures (001-fill, helpers, lobby, live-activity, shutters, unread; 017, 024, 033, 035, 052, 068, 074 office, 011, 012-single, m5, site-theme) are committed on top of main (lift present); the rest differ only by the run (clock, animation) and were dropped.
- [x] T150 Issue #854 A5 (FR-186): `check-office-overlap.js` replaces its fixed `sleep` pauses with `must` (shared `H.until` plus a failure message), `stable` and `changed` (layout settled / changed); the remaining sleeps are poll steps and are commented; mutant (planted overlap) still fails.
- [x] T151 Issue #875 (FR-187): tests first: `scripts/test-tooltip.ts` (`npm run test:tooltip`: the text for every state, singular and plural, filter on and off, zero; the placement function stays inside the window and never covers the anchor) and `scripts/check-status-tooltip.js` (`npm run check:ui -- --only check-status-tooltip`, registered in `scripts/ui-suite.js`)
- [x] T152 Issue #875 (FR-187): `src/renderer/tooltip.js` (`DurbarTip`: `statusText`, `place`, `bind`, `refresh`, `hide`), its `<script>` tag and `scripts/copy-assets.js` line, the `.app-tip` styles (tokens only, forced colours)
- [x] T153 Issue #875 (FR-187): `renderStats` binds the pills (no native `title`, `title=""` against the group's, an accessible name that names the state) and calls `refresh()`
- [x] T154 Issue #875 (FR-187): driver cases: hover and keyboard focus show it at once, the wording with the filter on and off, Escape, click, scroll, blur, re-render while shown, inside the window and not over the pill at both sizes, no native `title`, every built-in theme and Serious mode, reduced motion; mutants recorded in the PR
- [x] T155 Issue #875 (FR-187): docs (README top-bar line, `changelog.d/001-status-tooltips.md`, `docs/agent-notes.md` entry), `npm run shots:docs -- --list` checked for linked pictures that show the top bar, one picture `001-status-tooltip-{1440x900,1280x800}.png`
- [x] T156 Issue #451 (FR-188): the resumed/continued desk line no longer repeats the title; simulator gives a resumed session a long title under `simnames=long`; `check:office` asserts inside-card, at most 2 lines, equal row heights and no repeated title; `changelog.d/001-resumed-title-clean.md`

- [x] T157 Issue #737 (FR-189): tests first: `scripts/test-places.ts` (`lobbyFit` down to 640 px: tiles 28 px, the row still fills the lobby, hard minimums, 900 and 1000 px unchanged, `tileNamed`) and `scripts/check-office-fill.js` case (6) (the office page rules at 900x480, 800x480, 640x480, 1000x480; removes the skip and the `[KNOWN GAP]` of FR-096)
- [x] T158 Issue #737 (FR-189): `places.js` `lobbyFit` (hard minimums, `tileNamed`, the Bank's name from 96 px), `app.js` (`compact` tiles: no name, no count), `styles.css` (`.place.compact`)
- [x] T159 Issue #737 (FR-189): `check-office-overlap.js` `pageCheck`: a compact tile has no count when its "+N" holds everyone
- [x] T160 Issue #737 (FR-189): docs: spec delta, README Known limits bullet removed, `changelog.d/001-lobby-seat-narrow.md`, pictures checked (`shots:docs -- --list`: none shows the lobby under 1000 px wide)
- [x] T161 Issue #897 (FR-190): `styles.css` `.task` `min-height: calc(3em*1.35)`; `check-office-overlap.js` row-height failure prints unrounded heights and title lines
- [x] T162 Issue #897 (FR-190): docs: spec delta, `changelog.d/001-office-height-diag.md`; screenshots not retaken (0.6 px)
- [x] T163 (FR-191): `check-office-overlap.js`: the Browser tab block polls the native views (`nativeViews`: exactly one on the window, none after Back, toasts cleared each poll, last-seen diagnostics) instead of fixed pauses; `measure` fails a figure off its slot only after two identical reads of the figures and lit slots; hooks `OFFICE_TEST_STUCK_WALKER=off|moved`, `OFFICE_ONLY=browser`
- [x] T164 (FR-191): docs: spec delta, `changelog.d/001-office-browser-waits.md`; no screenshots (driver only)
- [x] T165 Issue #780 (FR-192): `still-highlights` setting: `credits.ts` parse, `settings.ts` store, `ipc/settings.ts` channel, `preload.ts`, `api.ts`, `sim.ts`; `app.js` (`data-still-highlights`, `hlIn`, `unreadFresh`), `styles.css`, `screens.js` Highlights section; `test-stillhighlights.ts`, `check-unread.js`
- [x] T166 Issue #780 (FR-192): docs: spec delta, `docs/features.md`, `changelog.d/001-still-highlights.md`; pictures retaken (`shots-040-picker`, `shots-058-mcp-settings`, 2026-11-02; `cost-cap` shows a chat, not Settings, and stays); Real office, waiting-badge ping, failed-save message and `until()` waits in `check-unread` (review of 09aa0ac0)
- [x] T185 Issue #780 (FR-192, pre-review of #968): the switch also stops the compact `.wave` and `.tap`, the theme kits' wave and an already drawn desk (`stillSig`); the row shows the saved value; a press while saving is ignored; `setStillHighlights` returns `{ok, stillHighlights}`; `durbar_settings` reports it; tests for each guard, the failed save both ways, the boot read, the double press and the drawn wave (`check-unread`, `test-stillhighlights`); docs no longer say "same as reduced motion"

## Delta 2026-11-01: room-by-room layout search, and the renders (FR-193..FR-203)

Numbers taken: T167..T183. Each phase one small PR, after #950 and #959 land (#941, #954, #936 and #994 are on `main`). Test: 0 AI credits; no timing assert in a driver.

**Phase 0: measure, then decide (nothing in `src/` changes)**

- [ ] T167 Spike on an instrumented copy: parts × trials distinct by the FR-195 key; parts FR-197 could skip; start split into renders (script, style, layout, paint) and the rest; the about 27 unnamed reads by call site. 15 and 40 agents, both sizes, 3 runs. Record in a dated delta; set the limits of FR-200; **stop and ask the owner if under half of today's search time at 40 agents is projected.** Test: `sim:` [FR-200, FR-201, FR-202] First slice (2026-11-13, issue #1401): search time, counts and first frame by `scripts/spike-office-search.js`, protocol in the dated delta; parts x trials, the render split and the read sites stay open
- [ ] T168 On the same copy: does a class left by `fitHead` ever change a later trial's size answer, and does a giving chip ever lower a room? Record yes or no with the case. Test: `sim:` [FR-196, FR-197]

**Phase 1: the proof, before the change**

- [ ] T169 `scripts/layout-seeds.js`: seed to office, pure, every range named. Test: `test:layoutseeds` same seed same office; each field reaches its range [FR-199]
- [ ] T170 `scripts/check-layout-same.js` with a hook on `__durbarSimUi` (simulator only), first comparing today's path against itself, then scanning `styles.css` for a rule that sees a part's siblings or the stage. Test: `sim:` passes on `main`; a planted `.room:nth-child` rule is reported; `test:simguard` [FR-199]

**Phase 2: the search**

- [ ] T171 `probe.js`: memo key, clearing, `linesOf`, the stop. `test:probe`: dropping any key field fails; each clearing event clears; source-text checks of `chooseLayout` become behaviour checks where they break [FR-195, FR-197]
- [ ] T172 `app.js`: shells, slots, the FR-194 trial, `trialWhole` kept, behind one switch off by default. Test: `sim:` `check-layout-same` with it on; `check:office`, `check-office-overlap` [FR-193, FR-194]
- [ ] T173 Trial state per T168's answer. Test: `sim:` a fixture with a height-changing class [FR-196]
- [ ] T174 Top-down stop and lazy `any`, only if T168 allows. Test: `test:probe`; `sim:` the case where nothing fits gives today's `lastAny` [FR-197]
- [ ] T175 Whole check and fall-back; `searchFellBack` counter. Test: `sim:` a planted wrong part answer falls back and counts [FR-198]
- [ ] T176 Counts in `check-office-ops` and limits in `office-ops-rules.js`. Test: `test:officeops` the judge fails over a limit; `probesAtStart` falling fails [FR-200]
- [ ] T177 Memory across the two searches at start, only if T167 shows the gain. Test: `sim:` `check-layout-same`, a font-load case [FR-195]
- [ ] T178 Mutants, listed in the PR: key without width; key without `hx`; slot without `--gf`; shell without overflow; no font clearing; a skipped trial; a stale class. Each must fail `check-layout-same` or `test:probe`. Then run 500 seeds per size, chat closed and open, with the FR-033 54 cases; turn the switch on; the PR slice joins `ui-suite.js`. Test: `sim:` SC-005 [FR-199, SC-005]

**Phase 3: renders and reads**

- [ ] T179 HTML per room and desk signature; a render reuses a search's header answers; a render whose parts did not change skips the fits and the spread, each by its T167 gain. Test: `sim:` `check-office-ops`, `staleFits` 0, `check-crew`; a status change still updates what it should [FR-201]
- [ ] T180 Layout reads, by site as T167 names them, until under 40 or the proof it cannot be; then lower `readsPerStatus`. **Changed 2026-11-14 (owner): the count is not a gate; T156 is judged by time (under 30 ms per status update at 15 agents), see spec 097 *Changes 2026-11-14*; the memos are not built.** Test: `sim:` `check-office-ops`; `check:office`, `check-office-overlap` unchanged [FR-202]

**Phase 4: the numbers**

- [ ] T181 Real-machine run on the Mac, simulator only, 0 AI credits, before and after, by whoever has one. Test: `real:` numbers in a dated delta [FR-203, SC-007]
- [x] T182 Spec 097 once #950 lands: 097 T157's text names this delta, and 097 T156 and 097 T157 are ticked or moved by the owner's decision on T181; `/speckit.converge`. Test: `npm run specs:check` [FR-203] `[IMPLEMENTED]` 2026-11-18 (issue #1401, spec delta only): spec 097 T156, T157 and T158 are ticked by the owner's decisions of 2026-11-13 and 2026-11-14 (spec 097 *Changes 2026-11-14*, *later*), judged by time at 15 agents in the simulator, so the "ticked or moved by the owner's decision" half is done; the cheaper search of this delta (FR-193..FR-198) is not built by the same decision, so 097 T157's text names this delta only as history. **Not done, so the gate stays open:** T181 and spec 097 T162 need a real Mac (device pixel ratio 2) and an integrated-GPU laptop: issue #1879. `[KNOWN GAP]` T167's other parts (parts x trials, the render split, the read sites) and T168 stay unmeasured: nothing builds on them after the 2026-11-14 decision; whether they are dropped is the owner's call, not made here
- [ ] T183 Docs: `docs/limits.md`, `docs/development.md` if commands change, a `changelog.d/` fragment in each phase's PR. Test: `npm run test:docsscripts`, `changelog:check` [FR-203]

- [x] T190 (FR-210): `styles.css`: the halo is a still glow (`opacity: .75`, no `@keyframes halo`); `scripts/check-001-halo.js` registered in `ui-suite.js`, mutation-checked (`fill-opacity` and `opacity` animations put back both fail it)
- [x] T191 (FR-210): docs: spec delta, `docs/agent-notes.md` line on the blur measured, `changelog.d/001-halo-cheap.md`; screenshots not retaken (a glow that no longer pulses)
- [x] T192 (FR-230): the card glow and the waiting halo go: no `::after` glow on a needs-you or New desk card (`styles.css`), no `halo-waiting` in a compact scene (`app.js`, `scenekits.js`); the person pulses stay, in one block
- [x] T193 (FR-231): `deskTint(a)` in `app.js` (spec 097 FR-236's precedence) as `data-tint` on the desk card; the scene's screen `.scr` and glyphs `.scr-c` in every kit; `--tint-*` and the tint and ink rules in `styles.css`; the shut card carries no tint (FR-173)
- [x] T194 (FR-230, FR-231): `scripts/check-001-lights.js` (in `ui-suite.js`): every kit at both sizes; tint by state, fill, glyph ink, no glow or halo, no motion. Mutants: the glow back, green over amber (page and code), the ink rules gone
- [x] T195 (FR-230): `check-unread`, `check-crew`, `test:unread` and the feature-inventory self-test assert the tint where they asserted the glow
- [x] T196 (FR-230, FR-231): docs: changelog fragment, `docs/features.md`, `docs/feature-inventory.md`, `docs/agent-notes.md`; the owner OK'd the pictures (2026-11-05 18:02 UTC); the 40 linked Open office pictures retaken on Linux through `shots-docs.js` (ade5aa4c)
- [x] T197 (FR-191, issue #1481): `settledPageCheck` exported from `scripts/check-office-overlap.js` (the T027 re-check loop, `measure()` keeps the `OFFICE_TEST_STUCK_WALKER` hooks), used by `shots-001-live-activity.js` `page()`. Checked: `OFFICE_TEST_STUCK_WALKER=moved` passes through the helper; mutant (one read) fails `=moved`. Race inferred, not observed (KNOWN GAP)

## 2026-11-19: room heads are readable and findable (issue #1905)
- [x] T381 (FR-270, FR-271): the whole head gives name, masked path, cost and floor by hover and focus (`DurbarTip`, `data-tip`; native titles removed); `DurbarCutText.nameTail` and the `.rn-h`/`.rn-t` split in the flat head and the Real sign; `simrooms=solo&simnames=alike` in the simulator; `scripts/check-001-room-heads.js` (in `ui-suite.js`) with its mutants; `test:cuttext` rows. Test: `sim:` `check-001-room-heads`, `check-office-overlap` `[IMPLEMENTED]` 2026-11-19: `check-001-room-heads`; mutants title, onepiece, nofocus, raw, sign each die at their own label; `check-office-overlap` 417/417, Real office 37/37
- [x] T382 (FR-272): `revealRoom` and the mark after an add (flat room `data-new`, Real sign class), `Added <name>.` with Show on the floor shown; `scripts/check-001-add-go.js` (in `ui-suite.js`) with its mutants. Test: `sim:` `check-001-add-go`, `check-floor-add` `[IMPLEMENTED]` 2026-11-19: `check-001-add-go`; mutants nomark, noscroll, noshow die; `check-floor-add` follows the failed-switch toast by its text
- [x] T384 (FR-270..FR-272): docs: `changelog.d/001-room-heads.md`, `docs/features.md` line, feature-inventory row, `docs/agent-notes.md` line, pictures `docs/screenshots/1905-*`. Test: `npm run test:docsscripts`, `changelog:check` `[IMPLEMENTED]` 2026-11-19: changelog fragment, features.md, feature inventory; pictures `docs/screenshots/1905-*` read at both sizes
## 2026-11-22: a cut room name hides its path; the Postbox keeps its name (issues #2011, #2014)

- [x] T441 [US2] Refs #2011, #2014 (spec delta 2026-11-22): `nameCut` (app.js) asks a split name's start and tail too (`textCut`); `places.js` `POST_NAMED` 180 and `POST_LONG` 240 (`lobbyFit().post.long` drives the folder in the Postbox lines). Test: `scripts/check-097-textfit.js` (in `ui-suite.js`), `test:places`; mutants `nameCut` box only, `POST_NAMED` 240, each killed; docs pictures retaken in T651 (#2019)



## 2026-11-22: the desk-order check's draw wait (issue #2043)
- [x] T456 (delta 2026-11-22, issue #2043): `toStatus` / `statusDraws` in `scripts/office-ops-rules.js`; `check-office-ops` waits for a draw only when a status changes the state (four steps); `test:officeops` fake-page cases and two mutants; spec delta, `changelog.d/001-2043-office-ops-render.md`. Test: `npm run test:officeops`, `node scripts/ui-suite.js --only check-office-ops` 5 runs

## 2026-11-23: the lobby row shares its width by need (issues #2018, #2041)
- [x] T474 (delta 2026-11-23, issues #2018 and #2041): `lobbyShare` and `shortName` in `src/renderer/places.js` (pure, `INIT_W` 54, Boss minimum 194), the name measure and per-tile capacities in `lobbyHTML` (`src/renderer/app.js`), the chip width in `styles.css`; `check-097-textfit` (place names whole while the row has room, chips of 3 letters or the whole name), `test:places` cases and two mutants; spec delta, `changelog.d/001-2018-lobby-row-fit.md`.

## 2026-11-24: a place name is not cut by half a pixel (issue #2078)
- [x] T495 (delta 2026-11-24, issue #2078): need +1 px and the `extra` parameter of `lobbyFit` (`src/renderer/places.js`), the two-pass fit in `lobbyHTML` (`src/renderer/app.js`); `bossMin(iw)` (one source of the Boss minimum for `lobbyFit` and the driver); `check-097-textfit` fails a cut place name while the Boss tile can give (fractional widths); `test:places` cases [FR-039]

## 2026-11-28: `check-status-tooltip` and a window that loses the focus (issue #2167)
- [x] T609 Issue 2167 (2026-11-28 *Changes*): `scripts/check-status-tooltip.js`: `hover` leaves a pill the pointer rests on first, the pointer step runs in `osRetry`, the window is blurred (`H.forceBlur`) with the pointer on the pill before the first hover and before the pointer step; `TOOLTIP_BLUR=0` plain run; mutant `TOOLTIP_MUTANT=noreenter` dies at the Windows run's assert text; no app change.
- [x] T613 Issue 2167 and 2048 (2026-11-28 *Changes*): `scripts/check-001-room-heads.js`: before the keyboard step the window is blurred (`H.forceBlur`) and the focus is asked for by state (`H.needFocus`); `ROOMHEADS_BLUR=0` plain run; mutant `ROOMHEADS_MUTANT=noaskfocus` dies at `keyboard focus on a head's control shows its tooltip`; `test:force-blur` scans the driver; no app change.
- [x] T621 Issue 1979 (2026-11-29 *Changes*): `scripts/check-theme-geometry.js`: `staleFit` fits every theme page in a hostile font and drops it without a refit before the first measure; `scripts/test-ui-suite.ts`: three pins and two text mutants (`no refit in measure`, `no stale fit`) [issue #1979]
- [x] T651 Issue 2019: docs pictures of the office retaken with `npm run shots:docs` (one batch with T652 and T653), 32 linked pictures that show the office itself (Plain, Retro and the two README Photo pictures, both sizes where linked), each looked at at full size; `scripts/shots-024.js`: the Demo-mode check read the off-screen measuring tile (`.lobby` on the body, spec 001 FR-039) and failed, it now reads `#stage .lobby` and sets the demo item the way the other drivers do, so `024-lobby-1440x900.png` can be retaken. No app change, no changelog fragment. Not retaken: no linked picture shows the cave world. `[KNOWN GAP]` the Retro lobby still cuts "Coin Bank" to "COIN B..." at 1440x900 and a card with a warning mark still shows "3..." for its token count (both as in the old pictures); the Postbox of the pictures shows the run times of the day the pictures are taken ("Dec 1"), because the simulator's schedules follow the real date.
- [x] T673 Issue 2048 (2026-12-01 *Changes*, no FR, driver only, Refs): `scripts/check-001-room-heads.js` `hoverShown` watches each hover step and prints the page's hover state on a tooltip timeout; every assert as before.
- [x] T732 Issue 2048 (2026-12-29 *Changes*, no FR, driver and suite only): `scripts/check-001-room-heads.js` records a trusted window leave and hovers again (at most 3 times) only after an OS blur, resize, scroll or leave; `ROOMHEADS_LEAVE` forces one leave per size, `ROOMHEADS_MUTANT=noleave` must fail; the Real office sign uses the same step; `scripts/ui-suite.js` gives the Retro entry `focus: true` (spec 008 FR-210), `scripts/test-ui-suite.ts` lists it [issue #2048]
