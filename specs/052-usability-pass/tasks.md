# Tasks: Usability pass from persona reviews (spec 052)

- [x] T001 Answer bar above the composer for a pending permission request or question [FR-001]
- [x] T002 Previous sessions open by themselves only for an empty chat [FR-002]
- [x] T003 Chat header: Stop, Open in VS Code, More menu (keyboard, ids kept, destructive last) [FR-003]
- [x] T004 Restore banner with Got it and no timer; toasts pause on hover and focus [FR-004]
- [x] T005 Top bar defaults: "New:" mode options, accessible names and tooltips [FR-005]
- [x] T006 Room-header counts with shapes and a text alternative [FR-006]
- [x] T007 No ring on programmatically focused headings [FR-007]
- [x] T008 List view header row straight [FR-008]
- [x] T009 Contrast: `--muted`, `--focus`, information chips [FR-009]
- [x] T010 Copy buttons visible at rest [FR-010]
- [x] T011 Desk accessible name with the permission mode [FR-011]
- [x] T012 Plain words in the list, room header and Settings [FR-012]
- [x] T013 Plain names for themed places [FR-013]
- [x] T014 N: next agent that needs you [FR-014]
- [x] T015 Driver `scripts/shots-052-ux.js`, screenshots, `check:office`, `check:geometry`, docs; follow-up issues [SC-001..SC-004]

## Round 2 (2026-10-19)

- [x] T016 Restore strip under the top bar: names, Switch to Ask first, Keep; count folders [FR-015]
- [x] T017 Answer bar: full text (wrap, 6 lines), "1 of N" oldest first, no wide grant, Show in chat focuses the card [FR-016]
- [x] T018 Allow all switch: waiting requests not approved by default, listed [FR-017]
- [x] T019 Allow all glyph and tooltip on the desk [FR-018]
- [x] T020 Wording: scoped session approval, "end this session", "Ask first", Read-only MCP note, "1 Error" [FR-019]
- [x] T021 More menu descriptions [FR-020]
- [x] T022 Warning glyph in the pill for stuck and memory nearly full [FR-021]
- [x] T023 Settings: harness per section [FR-022]
- [x] T024 Theme craft: Retro, Corporate, Indian, Japanese, European [FR-023]
- [x] T025 Clean Office: shadows, radius scale, tabular figures, warm neutral [FR-024]
- [x] T026 Driver, checks, screenshots for round 2 [SC-001..SC-003]
- [x] T027 Top bar clusters and ⋯ (#308) [FR-025]
- [x] T028 jsLiteral in every driver; merge script blocks on bot comments [FR-026]
- [ ] T029 Round 3 with new personas on the build with the follow-ups (#305, #306, #307, #309, #310, #311)

## Follow-ups for alpha.8

- [x] T030 Needs you inbox and the I key (#305) [FR-027]
- [x] T031 Cost in one unit (#307) [FR-028]
- [x] T032 Control-size scale and 24px targets (#311) [FR-029]
- [x] T033 Settings: theme grid, lead sentences, Advanced (#309) [FR-030]
- [x] T034 Simple and Expert (#306) [FR-031]
- [x] T035 Theme polish, the rest (#310) [FR-032]

## Round 3 (2026-10-20)

- [x] T036 Inbox focus, descriptions, keys, focus trap [FR-033]
- [x] T037 Live announcements; focus after the answer bar [FR-034]
- [x] T038 Ctrl+Shift+I / Ctrl+Shift+N, aria-keyshortcuts [FR-035]
- [x] T039 Confirmations focus Cancel for destructive choices [FR-036]
- [x] T040 Simple: tool lines collapsed, plain approval words, plain verbs, fewer top-bar controls [FR-037]
- [x] T041 Restore strip wording [FR-038]
- [x] T042 Harness name on cards when several are in use [FR-039]
- [x] T043 Visual pass (Clean Office) [FR-040]
- [x] T044 Japanese court corrections [FR-041]
- [ ] T036 Inbox focus, descriptions, keys, focus trap [FR-033]
- [ ] T037 Live announcements; focus after the answer bar [FR-034]
- [ ] T038 Ctrl+Shift+I / Ctrl+Shift+N, aria-keyshortcuts [FR-035]
- [ ] T039 Confirmations focus Cancel for destructive choices [FR-036]
- [ ] T040 Simple: tool lines collapsed, plain approval words, plain verbs, fewer top-bar controls [FR-037]
- [ ] T041 Restore strip wording [FR-038]
- [ ] T042 Harness name on cards when several are in use [FR-039]
- [ ] T043 Visual pass (Clean Office) [FR-040]
- [ ] T044 Japanese court corrections [FR-041]

## Command palette (2026-10-20)

- [x] T045 Command palette (Ctrl+K) and keyboard shortcut sheet (?), ⋯ menu entry, driver section in `scripts/shots-052-ux.js` (#316) [FR-042, FR-043]

## Cost per folder (2026-10-20)

- [x] T046 Tools > Cost: one row per folder, This run / Since <date>, Copy as CSV, room cost opens it (#315) [FR-044]

## Round 4, interaction polish (2026-10-20)

- [x] T047 Pressed, disabled and busy states; `busy()` for Stop, End session, Open in VS Code, inbox rows and Resume [FR-047]
- [x] T048 Inbox: answered row shows the answer, folds away; "All clear" empty state; focus returns to where it was [FR-048]
- [x] T049 Dialog entrance, install plan cards, copy buttons ("Copied ✓", 70% opacity, Thinking box padding) [FR-049]
- [x] T050 Typed toasts (`ok`, `err`); empty Cost view [FR-050]

## Round 4: first run and demo (2026-10-20)

- [x] T051 Harness cards name their plan, welcome "Which one?" line, hints point to Settings > Harnesses, sign-in after install, plainer sign-in and install dialogs [FR-045]
- [x] T052 Restore strip button readable in every theme; one request per waiting agent; no pending card in Allow all in the simulator [FR-046]

## Round 4: security review of harness setup (2026-10-20)

- [x] T053 Spec 051 FR-004b/FR-004c: native main-side confirmation with the real path, sender check, world-writable refusal, winget source, masked output, throttled progress (see spec 051 *Changes*)

## Round 4: one word per concept (2026-10-20)

- [x] T054 One term per concept in every user-visible text (agent app, profile, Allow / Deny, folder, spending limit / cost / AI credits, End session, Remove from office, Demo, mood phrases), drivers and tests follow [FR-051]

## Round 5: visual and accessibility (2026-10-20)

- [x] T055 High Contrast, two-tone focus ring (retro halo), dialogs fit the window, `--line-ctl` control borders, selected not colour only, readable disabled states, `prefers-contrast: more`, dot edges, card text titles, generated `--muted` at 4.5:1 [FR-052]
- [x] T056 Solid primary buttons in every theme, ghost Tools and Settings, calmer waiting card, Settings measure and headings, restore strip band, theme picker overline, radius tokens, Clean polish after switching back [FR-053]
- [x] T057 Period textures on themed rooms, European and Retro room-name accents [FR-054]
- [x] T058 Settings heading scroll stays inside `.scr-body`; empty sign-in output hidden [FR-055]

## Round 5: plain words for newcomers (2026-10-20)

- [x] T059 Welcome card "Connect your AI account once", agent app cards name the account, install dialog in plain sentences with the exact command under a disclosure [FR-056]
- [x] T060 Simple: spending-limit pause and rate-limit errors in plain words, folder grant label, inbox keys line hidden, More menu skips hidden items; restore strip text and buttons for everyone [FR-057]
- [x] T061 Spending limit dialog: plans have a fixed price, Durbar never charges [FR-058]

## Round 5: signals for heavy use (2026-10-20)

- [x] T062 "Needs you" outside the window: title count, one coalesced and throttled OS notification with a setting, app badge or taskbar flash, `notifications` allowed [FR-059]
- [x] T063 Alt+A / Alt+S / Alt+D / Alt+N in a waiting chat, keys in the bar's buttons and the shortcuts sheet [FR-060]
- [x] T064 Inbox oldest first with "waiting N min" on each row, refreshed every 30 s while open [FR-061]

## Round 6: truth and density (2026-10-20)

- [x] T065 "Failing" pill (waiting colours) for a working agent with 3+ failed tool calls in a row on cards, list and chat header; last activity in card tooltips, a list column and the chat header, repainted by a 30 s tick [FR-062]
- [x] T066 Tool chips: the whole command with Copy, 20000 characters of output with Show all, duration; optional `PermissionInfo.diff` filled by the Claude Code adapter (Edit, MultiEdit, Write) and the simulator (Jonas), "Show the change" on the permission card and inbox row [FR-063]
- [x] T067 List: 34px rows, Agent app / Last activity / Cost columns, sort by header with `aria-sort` (memory only), J/K and Enter, Simple keeps the columns aligned; drivers `shots-052-ux.js`, `shots-034-list.js` [FR-064]
- [x] T068 Red "Allow all" badge in the mode icon's slot on cards and list rows, the chat header's chip in the same red [FR-065]
- [x] T069 "What Durbar does not do" in Settings and the README, each claim checked against the README [FR-066]

## Round 6: motion with meaning (2026-10-20)

- [x] T070 Desk scene cross-fade on a signature change, done tick draws in, done pill pulses once, waiting badge pings 3 times [FR-067]
- [x] T071 Inbox answer fades in place and the rows below slide up (FLIP), Needs you count rolls in a fixed box, All clear pops in [FR-068]
- [x] T072 Ambulance light and siren breathe slowly for about 10 s instead of strobing; Serious mode stops every looping animation [FR-069]
- [x] T073 Theme change cross-fades through a view transition; empty office shows an empty desk; "+ Folder" rings once on first run [FR-070]

## Round 6: activity log and Windows first run (2026-10-20)

- [x] T074 Activity log: `activitystore.ts` (5000 rows, redacted 160-character action, base folder names), recorded in main from permission events (broker `auto` event for Allow all) and `setModeOp`/`setCapOp`; `activity:list/export/clear`; Tools > Activity tab; simulator rows; `test-activity` [FR-071]
- [x] T074a Fix (2026-10-21, issue #474): `activitytable.js` publishes `window.DurbarActivityTable`, `screens.js` `activityView()` reads it; spec delta [FR-071]
- [x] T074b `scripts/test-renderer-globals.ts` (`npm run test:globals`, in `npm test`): one file per window global, every `window.Durbar*` read is assigned; mutation run on the old code [FR-071]
- [x] T074c `scripts/check-activity-table.js` (`npm run check:activity-table`, in `check:ui`): Tools > Activity renders the simulator rows at 1440x900 and 1280x800; mutation run; screenshots; README, CHANGELOG, `specs/README.md`, agent notes [FR-071]
- [x] T075 Windows: search `%LOCALAPPDATA%\Microsoft\WinGet\Links`; "close and reopen Durbar" dialog when an install still is not found; PATH re-read left as a known gap; `test-detect` [FR-072]
- [x] T076 Copilot sign-in line about VS Code; PowerShell 7 hint on the Windows Copilot card (`pwshMissing`); `test-harnesssetup` [FR-073]
- [x] T077 "Switch this agent to Ask first" under a Read-only denial, once per agent until the mode changes [FR-074]
- [x] T078 Copilot plan note in Tools > Cost and the spending-limit dialog (one constant), "Raise limit" for Copilot, README Windows install notes [FR-075]

## Round 7: consistency and readability (2026-10-20)

- [x] T079 House rules: control heights, one Copy size, chip radii, `.btn.primary.danger` for deleting and ending, dialog fields and links, the "…" rule, one word per status (renderer and MCP agent state), spacing, inbox answer order, shared chevron, hover/disabled/focus states; drivers `shots-006-remove.js`, `shots-006-continue.js`, `shots-044-everywhere.js`, `shots-044-templates.js`, `shots-054-remote.js`, `shots-m10.js` [FR-076]
- [x] T080 Reading load: Thinking block, one-line mode menu, install options lead with the manager, AI theme intro bullets, labelled header chips, sentence-case list headers, inbox key hints [FR-077]
- [x] T081 `docs/design-rules.md` with the ten house rules and how to check; linked from `CONTRIBUTING.md` [FR-078]
- [x] T082 "and", not "&" in labels ("Models and context") [FR-079]

## Round 7: plain words for people who don't code (2026-10-20)

- [x] T083 Simple approval cards, answer bar, inbox and notification in plain words ("<Name> wants to change companies.ts", "in tools", "wants to run a command" with a collapsed "Show the command", "See what changes"); waiting status lines without the command [FR-080]
- [x] T084 Simple hides developer details: memory chip and "Tidy up memory", money-only usage line and list cost, tool rows in plain words, "Running a command" place word, Control from GitHub hidden, Tools "Activity summary" without Models and context or Tokens [FR-081]
- [x] T085 Welcome card asks "Do you write code?" with two buttons that set and remember the detail level; welcome driver checks it [FR-082]

## Round 8: daily use (2026-10-20)

- [x] T090 Window place, size and maximized state saved in `durbar-app-state.json` and restored on a visible display (else 1440x900); the view, folder filter and open chat restored from `localStorage` [FR-087]
- [x] T091 Every open session per folder (at most 6) saved and restored lazily; files with only `lastSession` still work; folder store tests [FR-088]
- [x] T092 Quit time saved; "Since you were away" strip with missed schedule runs and **Run missed now** (`schedules:runNow`); tests for the summary and `runNow` [FR-089]
- [x] T093 Quit prompt while agents work (one chained `before-quit`, the window's close shares it); **End all sessions** in ⋯ and the palette [FR-090]
- [x] T094 Palette "Recent" group (5 chats) and Ctrl+` back to the previous chat; shortcut sheet; driver `shots-052-ux.js` [FR-091]

## Round 8: macOS conventions (2026-10-20)
- [x] T086 Mac app menu from roles (Settings… ⌘, sends `menu:settings`; View with zoom and full screen only; Help links the repo); no menu on Windows and Linux; preload `onMenuSettings`, simulator no-op; `appmenu.ts` + `test-macos` [FR-083]
- [x] T087 ⌘ on a Mac: `keys.js` (`modDown`, `chatKeyDown`, labels, aria); shortcut sheet, palette, titles and `aria-keyshortcuts` per platform; footnote removed; ⌥⌘A/S/D/N in a chat, dead keys ignored [FR-084]
- [x] T088 Mac window: close hides (agents keep running), `quitting` in `before-quit`, agents ended on ⌘Q after the remote release, `activate` shows; `hiddenInset` title bar with darwin-only drag CSS and full-screen events; `color-scheme` per theme; Dock bounce [FR-085]
- [x] T089 README "On a Mac" note (not verified on a real Mac), CHANGELOG line [FR-086]

## Round 9: pre-release fixes (2026-10-20)
- [x] T095 Inbox session button shrinks with an ellipsis (Deny always visible); Thinking full width with no inner scroll; Failing in the palette, strip and list dot; folder note only next to plain words; Cost "This session / All time" before the tabs with a "since" subtitle; Agent apps "for …" line; wider Agent app column [FR-092]
- [x] T096 Mode menu lines, "What Durbar does not do" (Settings and README), AI theme cost line per selected app, Simple limit and memory chips; Remove from office confirmation checked [FR-093]
- [x] T097 Drivers grepped for every changed string; `shots-052-ux.js` memory chip check; README Tools line; CHANGELOG [FR-094]

## FR-085 fix: Mac window from an open chat (2026-10-20)
- [x] T120 Mac: the chat's agent strip is the drag area with the traffic-light room when the top bar is hidden, and so is a screen's header (Settings, Tools, folder) opened over a chat; `test-macos` checks both [FR-085 fix, 2026-10-20]

## Round 10: chrome density and type (2026-10-20)
- [x] T098 Chat header on one row (32px avatar, T1 name, chips and `.btn.sm` at 28px, actions pinned right), task and usage on one line, **Previous (N)** in the actions instead of the bar, 48px strip, shorter composer hint, 13px bubbles [FR-095]
- [x] T099 Compact inbox rows (32px avatar, 8px gaps, `.btn.sm`, **Open** on the heading line) [FR-096]
- [x] T100 Settings and Tools: header on the 880px column, tighter sections, fluid agent app grid, "Simulated version." in the badge title, shorter blurbs [FR-097]
- [x] T101 Type scale (`--t1..t5`), spacing scale, folded chrome sizes, body 13px with the office, list and top bar pinned at 14px, dialog padding, tokens for radii and colours; `docs/design-rules.md` [FR-098]
- [x] T102 Settings > Detail level > Spacing (Comfortable / Compact, `html[data-density]`, `localStorage`), chrome-only overrides; copy (folders, demo, Open); drivers; README and CHANGELOG [FR-099]

## Round 10: office and tables (2026-10-20)

- [x] T103 Flat desk and helper cards (surface, 1px `--line-hair`, no shadow; Clean shadow removed); 3px inside edge for Waiting, Error and Failing (`is-failing`); 1.5px selection ring [FR-100]
- [x] T104 Calm statuses as a dot and a word on cards and list rows (transparent pill, same size); Waiting, Error, Failing and Limit reached keep the fill; driver check in `shots-052-ux.js` [FR-101]
- [x] T105 Card tooltip names the role (hidden next to the name in mini and micro); usage line checked (cost only in Simple, tabular and right-aligned in Expert) [FR-102]
- [x] T106 Top-bar counters as one segmented strip (inset frame, dividers in the gap, transparent 1px borders, same widths and height); selected state; theme frames in `themes.css` [FR-103]
- [x] T107 List hairlines, header and right-aligned numbers; Tools groups without frames, `7px 8px` cells, plain-text "Used by", 4px bars; CHANGELOG [FR-104]

## Round 11: one-row top bar and thinner walls (2026-10-20)

- [x] T108 Top bar on one 48px row: + New menu (Add folder…, Add VS Code workspace…, ids kept), Defaults chip with a popover holding the selects (ids kept), folder filter joined with Manage folders, counters as dot and number below 1800px, Needs you icon and number below 1600px; themes recolour only; texts and palette; `docs/design-rules.md`, README, CHANGELOG [FR-105]
- [x] T109 Room, place and helper connector lines 1px in Clean Office and every theme (Retro's ring follows) [FR-106]
- [x] T110 Drivers: `shots-017.js` opens the Defaults popover; `check-office-overlap.js` checks the one-row top bar; the others grepped [FR-107]
- [x] T111 Full simulator run before merge: geometry, office, every driver that touches the top bar, screenshot tour by eye; Manage folders popover anchored to its button; `shots-017` history check follows round 10's Previous button [FR-107]

- [x] T128 Question options wrap and their title holds the label (+ description); `simquestion=long`; `scripts/check-question-options.js` (`npm run check:question-options`) at 1440x900 and 1280x800, Expert and Simple, card and inbox; mutation run; screenshots [FR-140, issue #365]

## New session in the chat header (2026-10-20, issue #363)
- [x] T127 `+ New` button next to Previous in the chat header (title and aria-label "New session in <folder>", same flow and conditions as the More item plus `!demoOn`, main agents only); icon-only if it does not fit; More item kept; `check-office-overlap.js` asserts it and the one-row header at both sizes; mutation; screenshots; README, CHANGELOG [FR-139]

## FR-138: macOS title bar on every screen (2026-10-20, #345)
- [x] T121 Spec delta FR-138 (this entry), tasks and plan note [FR-138]
- [x] T122 Darwin-only CSS: notice strip is the drag row with a chat open and the strip below drops the 78px; overlays, popovers and menus `no-drag`; chat strip grab area and no-drag `.strip-list`; `.scr-head` `max(78px, ...)` [FR-138]
- [x] T123 `test-macos` static checks for the new rules and selectors [FR-138]
- [x] T124 `scripts/check-mac-titlebar.js` and `npm run check:mac-titlebar` (geometry of every state at both sizes, non-zero on failure and on a driver exception) [FR-138]
- [x] T125 Mutation: remove the `.dlg-ov` no-drag rule and see the check fail; screenshots in the scratchpad [FR-138]
- [x] T126 Docs: CHANGELOG, README "On a Mac" limits, `specs/README.md` row, spec status tags; CI step proposed as a follow-up [FR-138]
- [x] T129 Grant chips grouped into "Allowed (N)" with a popover, shorter labels, header chips flow; `simgrants=many`; `test-grant-label`; `scripts/check-grant-chips.js` (`npm run check:grant-chips`); mutation run; screenshots [FR-141, issue #367]
- [x] T130 Raise the question and elicitation text bounds (adapters, shared, renderer); test in `test-claude-adapter` [FR-160]
- [x] T131 Option descriptions visible in the button; custom answer box grows with its text; answer bar tooltip for a long request [FR-160]
- [x] T132 Enter in the custom box sends the card (Answer's handler), Shift+Enter a line, empty Enter sends nothing; typing chooses the box; screen reader hint [FR-161]
- [x] T133 `check-question-options.js` + `simquestion=long`: long texts in full, Enter / empty Enter; run at 1440x900 and 1280x800; screenshots; CHANGELOG, `specs/README.md` [FR-160, FR-161]

## Question in sight, compactions folded (2026-10-21, owner report)
- [x] T134 Spec delta FR-162/FR-163, plan note [FR-162, FR-163]
- [x] T135 Answer bar: short question answered in the bar (options, Other box, Skip press the card's controls), Show question, no rebuild while unchanged, zero-height card counts as out of view, recheck on resize [FR-162]
- [x] T136 `onCompaction`: one line per run of compactions (`compactionFoldText` in `modelswitch.js`, test in `test-modelswitch`), no `isConnected` leftover; `addInfoNote` folds an identical repeat with "(×N)" [FR-163]
- [x] T137 `simquestion=compact` + `scripts/check-question-visible.js` (`npm run check:question-visible`) at 1440x900 and 1280x800; mutation runs; screenshots; README, CHANGELOG, `specs/README.md` [FR-162, FR-163]

## FR-164: + Folder and + Workspace at the left, and a File menu (2026-10-21, owner request)
- [x] T138 Spec delta FR-164 (amends FR-105 and FR-083) [FR-164]
- [x] T139 Top bar: + Folder and + Workspace first after the brand (ids kept, + New menu removed), fit rules, `fitTopbar`, the defaults chip in two spans; Ctrl+O / Ctrl+Shift+O in the page on Windows and Linux; shortcut sheet and palette keys; empty-office and welcome texts [FR-164]
- [x] T140 macOS File menu (Add Folder… ⌘O, Add VS Code Workspace… ⇧⌘O, Close Window) through `menu:add` → `onMenuAdd` → the same buttons; `test-macos` [FR-164]
- [x] T141 `scripts/shots-052-addleft.js` in `check:ui`; `check-mac-titlebar.js` without the + New state; `check:office`, `check:geometry`, `check:mac-titlebar`; screenshots at 1440x900 and 1280x800 [FR-164]
- [x] T142 Docs: README, CHANGELOG, `specs/README.md` row [FR-164]

## FR-172: a Codex write request names the file and shows the change (2026-10-21, real Codex finding)
- [x] T158 Spec delta FR-172, plan note [FR-172]
- [x] T159 Codex adapter: keep `fileChange` items by id (started, patchUpdated; forget on completed; at most 32), fill the write card from the item (files, kind, diff with secrets masked), "Codex did not say which file" when none is known; `PermissionLike.cardSummary` [FR-172]
- [x] T160 Renderer: multi-file diff counts (`diffLines` ends a hunk by its counts), Simple words for a request with no file [FR-172]
- [x] T161 Tests: `test-codex-modes`, `test-codex-adapter` with the fixture `codex/file-change-approval.json` (generated types), `test-truth`; mutation runs (no item store, no masking) [FR-172]
- [x] T162 `simcodexfile` + `scripts/check-codex-file-card.js` (`check:codex-file-card`, in `check:ui`) at 1440x900 and 1280x800, Expert and Simple; screenshots; README, CHANGELOG, `specs/README.md`, agent notes [FR-172]
- [x] T163 Real check on a Codex session (one small edit in Ask first): the card names the file and shows the diff [FR-172; real: 2026-10-21, codex-cli 0.163.0, Linux, 1 prompt]
- [x] T167 Review on #470: the write grant scope covers every path (several folders: every folder must be granted; a session grant grants each); paths kept uncut for decisions (one line only in the card and diff headers); every path of more than 100 changes reaches the guard, real "+N more", the 200-file guard cap flagged on the card; the "No newline" test asserts the marker; tests + mutation runs; re-review: the Expert button keeps every folder or "and N more folders", the simulator grants one chip per folder (`check-codex-file-card`) [FR-172]

## UI help and text pass (2026-10-21, issue #464)
- [x] T143 Spec delta FR-165..FR-171, plan note, `docs/design-rules.md` rules (widths, measure, tooltip length; also fix its stale "+ New" line) [FR-165..FR-171]
  - Accept: the entry is under `## Changes`, every FR says planned until its task is done; design-rules lists the three dialog widths, `--menu-w`, `--measure`, the 120/300 tooltip limits.
- [x] T144 `scripts/check-ui-text.js` + page helper + `scripts/fixtures/themes/dark-audit.json`; `npm run check:ui-text`; added to `ui-suite.js` [FR-171]
  - Accept: run on `main` before any fix, it fails and lists at least: Send to several x-scroll and cut rows, `.prev-h small` 10px, bold dialog values, the long static tooltips, the white surfaces in the dark fixture. Each later task turns its part green.
  - Check: the driver itself; mutation runs listed in FR-171.
  - Done (PR 1): `check-ui-text.js` asserts font-size, word-split, clipped, x-scroll, offscreen, dialog-width, dialog-padding, field-weight, measure and dark-contrast (plus a source check that `screens.css` keeps no `background:#fff` but the switch knob); the PR 2 rules are counted, not asserted (`todo-*`). Not opened by it (the simulator cannot reach them): the install and update plan dialogs, the VS Code import list, the hand-off review and the limit-reached note; `.note.limit .limit-amt` is covered by the source check only. The old head fails it (1,819 violations in 10 rules on main at 86a83ba2 (rules widened, each root once)).
  - Review fixes (PR #479): the folder-setup dialog is a surface (`simfoldersetup=1`) and `.dlg.fs .mtag` is a dark control; the dark run checks every text element (older debt in the allow file); every renderer stylesheet is scanned for light backgrounds, including named colours, rgb()/hsl() and gradients; each root is measured once; the luminance comes from `src/shared/themegen.ts`; `.dlg.imp` no longer loses its dialog padding to the generic `.imp` box rule.
  - Review fixes (PR 1): contrast on all six built-in themes; dead `.ho-dlg`/`.sched-dlg`/`.inbox-dlg`/`.kbd-dlg` width rules removed (a dialog's width comes from its class `m`/`l` only; the shortcut sheet is M below 900px, L from 900px); `dialog({size:'l'})` is `.dlg.l`, not `.imp`; `.toast` and `.dlg .dlist li` wrap long text; check cases `send-several-long` (`simnames=long`), a toast and a dialog list with a long unbroken word; the widths are read with `offsetWidth` after the open animation.
- [x] T145 Wrapping: `overflow-wrap:break-word` on prose (`styles.css` `.dlg .dsub`, `.note`, `.ptask`, `.bubble`, `.md`, `.att-note`, `.inbox-row .ib-t`, `.answer-bar .ab-q`, `.answer-bar .ab-opt`, `.note.question .q-opt`, `.think-body`, `.liveside .ls-t`, `.sched-dlg .sc-hint`; `screens.css` `.scr-note`, `.ttab.act .act-a`); `anywhere` kept on machine text; quoted examples with a hyphen do not break [FR-165]
  - Accept: no prose word split at 1440x900 and 1280x800 in any of the three themes, also with a 2,000-character question (`simquestion=long`) and long names (`simnames=long`).
  - Check: `check-ui-text` word rule; mutation: `anywhere` back on `.dlg .dsub` inside a narrow flex box fails it.
- [x] T146 Help text size and measure: `--measure`; `.scr-note.small` paragraphs 12px with the same measure as `.scr-note`; explicit size for `.prev-h small` (11px) and every chrome `small`; dialog field notes 12px [FR-165, FR-166]
  - Accept: nothing under 10.5px on any surface; the "More" text in Settings ends at the same x as the paragraph above it (±8px).
  - Check: `check-ui-text` size rule, plus a measure assertion on the Settings sections; mutation: remove the `small` size.
- [x] T147 Dialog widths and padding tokens: `--dlg-w-s/m/l`; assign each dialog (S: confirmations, rename, folder status, remote, compact, end all; M: new session, hand-off, spending limit, theme maker, place, Send to several, About agent apps, schedules, agent MCP; L: shortcuts, Needs you, import, hand-off review); inbox padding from `--dlg-pad`; field label/control and group spacing (schedules "Prompt") [FR-167]
  - Accept: every dialog's width is one token (or the window minus 32px); no dialog body over 8 lines of 13px text at its width.
  - Check: `check-ui-text` width and padding rule; mutation: one dialog at 500px fails.
- [x] T148 Send to several: pick rows never wider than the dialog (label ellipsis with `title`, note under the label or shrinking), no horizontal scroll, M width [FR-167, FR-168]
  - Accept: at 1280x800 and 1440x900 every row's note ("waits for you", "busy", "at its spending limit") is fully visible; no x-scrollbar.
  - Check: `check-ui-text` x-scroll rule; mutation: `.dlg .dpick small{flex:none}` back fails.
  - Done (PR 1): the cause was the fieldset's default `min-width: min-content` (`.dlg .dpicks{min-width:0}`) at 420px; `.dlg .dpick small{flex:none}` was already there, so restoring it alone fails nothing. The mutation that fails is `min-width:0` removed with the dialog back at S width. The row label has a `title` (`dialog.js`).
- [x] T149 Field values regular weight in dialogs: `.dlg :is(input,select,textarea)` and their placeholders `font-weight:400` (askDialog textarea, schedules prompt, new session and hand-off selects and inputs, compact focus, spending-limit number) [FR-167]
  - Accept: computed weight ≤ 500 on every field in every dialog.
  - Check: `check-ui-text` weight rule.
- [x] T150 Menus: `--menu-w`; one padding; hints on one line or two balanced lines; shorten "One message, the sessions you pick", "The chats stay; a message resumes one", "Sample agents to look around; nothing runs", the Plan first hint; chat More: all items with a hint or none [FR-165, FR-167]
  - Accept: no hint ends in a one-word line at either size.
  - Check: `check-ui-text` orphan rule.
  - Done (PR 2): `--menu-w` (320px) and 6px padding on `.more-menu`, `.mode-menu`, `.model-menu`; menu hints `text-wrap:balance`; hints shortened ("One message, several sessions", "Chats stay; a message resumes one", "Sample agents; no real sessions", Plan first "It plans first; you approve before it acts."); every chat More item has a one-line hint (all or none; the `title`s stay). Check rules `menu-width`, `orphan`, `menu-hints` in `check-ui-text`; mutations run: `text-wrap:balance` removed fails `orphan` ("commands" alone on a line in the Read-only hint), one hint removed from chat More fails `menu-hints`.
- [x] T151 Tooltips: static titles over 120 characters shortened (the spending-limit chip 274, mode chip 158-192, mode icon 145-150, context chip 130, session-approval button 130, hand-off 122, Remove folder, the "no reasoning summary" note); the theme maker list's `title` replaced by on-screen text; `title` on the cut agent-app name and Send to several rows; data tooltips (cards, totals) capped at 300 characters / 8 lines [FR-168]
  - Accept: tooltip length rule green on every surface; no ellipsis without its full text.
  - Check: `check-ui-text` tooltip and ellipsis rules; `test:` a unit test for the totals tooltip line count where it is built (`usagetotals.js`).
  - Done (PR 2): static titles cut to 120 or less (spending-limit chip, mode chip and icon, context chip, session-approval and broad-approval buttons, hand-off, Remove folder, remove-from-office, grants rows, the "no reasoning summary" note, the default model select); the theme maker's 247-character `title` is on-screen text; `title` on the agent app card name, list view cells, palette rows, Needs you names and folders, Models and context names; the totals tooltip is built within 300 characters and 8 lines (`usagetotals.js` `tooltip()` drops its lowest-priority lines; the office chip's estimate line moved into it as `opts.estimate`; unit test in `scripts/test-usagetotals.ts`, in `test:usagetotals` which is in `test:serial`); a question option's `title` is cut at 300. Check rules `tooltip-length` (static 120; data 300 and 8 lines; the data list is `DATA_TIP` in `ui-text-page.js`) and `ellipsis-title`. The old head fails them (tooltips up to 730 characters).
- [x] T152 Dark themes: the `background:#fff` rules in `screens.css` (79, 126, 136, 138, 173, 181, 212; the switch knob at 41 stays) and the light literals of `.ctxchip` / `.ctxchip.warn` / `.ctxchip.unk` (`screens.css:115-119`) and `.sitem.attn.st-error` (`styles.css:694`) to tokens [FR-169]
  - Accept: in the dark fixture the pressed Tools/Settings segment, the selected Tools tab, the selected theme card, the limit field, the Places selects and icon options, the context and limit chips read at 4.5:1.
  - Check: `check-ui-text` contrast rule (dark fixture only); `check:geometry` stays green.
- [x] T153 Wording that fits: label + hint for the spending-limit fields (new session, hand-off) and compact's focus; split the per-agent spending-limit body; floors popover help on its own line; shortcut sheet description column aligned [FR-170]
  - Accept: no field label wraps at either size; the description columns of the shortcut sheet start at the same x.
  - Check: `check-ui-text` (label height = one line; kbd column x within 2px).
  - Done (PR 2): label + hint (`.dhint`, `askDialog` `input.hint`) for the spending-limit fields (new session, hand-off) and compact's focus; the per-agent spending-limit body is a first paragraph plus a three-item list (it was 7 lines of one paragraph); the Floors popover help sits on its own line; the shortcut sheet has one key-column width (`table-layout:fixed`, 176px) so the description column starts at one x per column. Check rules `label-wrap`, `kbd-align`, `body-lines` (a dialog body is at most 8 lines).
- [x] T154 Long names: Tools > Models and context (Agent column capped, ellipsis + `title`, fixed layout, no horizontal scroll in `.scr-body`); Needs you heading (name on its own line with ellipsis + `title`, status, folder and wait below); `title` on cut cells in the list view, the palette and the Agent apps cards [FR-167, FR-168]
  - Accept: with `simnames=long` at 1280x800 the Tools screen has no horizontal scroll and every column is visible; no inbox heading has a lone "· folder" line.
  - Check: `check-ui-text` runs these surfaces a second time with `simnames=long`.
  - Done (PR 2): Tools > Models and context: fixed layout, Agent and folder cut with an ellipsis and a `title`, no sideways scroll with 60-character names; Needs you: the name is `.ib-n` (own line, ellipsis, `title`), the status, folder and wait are `.ib-sub` under it; `title` on the list view cells, the palette rows and the agent app card name. `check-ui-text` passes `tools-agents-long`, `inbox-long`, `list-view-long`, `palette-long`, `chat-first-long` (`simnames=long`) and asserts `x-scroll` on screens (the agent strip is a designed horizontal scroller and is exempt) and `heading-lines`. Models and context now shows the folder name instead of the room id (`screens.js` `rn()`, `roomName` passed from `app.js`). `simnames=long` now also makes the folder names long (`sim.ts`), not only the agent names (the T148 Send to several pass and the T154 passes use it).
- [x] T155 Chat: the streaming caret sits at the end of the text, not after the Copy button; the Copy button never covers text (sub-agent prompt blocks); a toast never covers the composer [FR-170]
  - Accept: at both sizes, the Copy button's box does not intersect any text box of its message; the caret's x is at the end of the last text line; toasts end above the composer while a chat is open.
  - Check: `check-ui-text` overlap rule on the chat (text leaves only, inline wraps excluded).
  - Done (PR 2): the Copy button of a reply is added when the reply ends (`addCopyButtons` skips a `.caret` bubble), so the streaming caret is the last thing in the bubble; a code block has a 32px strip for its own Copy button (`.md pre`); `placeToasts()` / `mountToast()` keep `--toast-b` above the composer, or above the answer bar when it shows, and recompute on resize and with a `ResizeObserver`. Check rules `copy-overlap`, `caret-after-copy`, `toast-over-composer` (surfaces `chat-toast`, `chat-toast-answer`; real `toast()` through More > Copy resume command) and `chat-reply-long` (`simreply=long`: a long reply ending in a code block, a long sub-agent prompt, and a last paragraph the check fills to the right edge and asserts to within 12px). Mutations that fail: `.cp-msg{bottom:14px}` (`copy-overlap`), a toast that ignores the answer bar (`toast-over-composer`, 1280x800, Ada's question scrolled out of view), caret fix reverted. The `ResizeObserver` is probed too: the check adds a 120px child to the composer under the open toast and asserts the toast moved up; `if(false)` instead of `if(window.ResizeObserver)` fails it.
- [x] T156 Screenshots before and after (both sizes, light and dark) for each surface changed, under `docs/screenshots/052-uitext-*`; `check:office`, `check:geometry`, `check:ui` green [FR-165..FR-171]
  - Done (PR 2): 16 screenshots in `docs/screenshots/052-uitext-*` (2.8 MB, mostly light: the shortcut sheet, the chat More and mode menus, Needs you and Models and context with long names, the toast above the composer; the chat reply in light and dark), both sizes. Four side-by-side comparisons (before on the left, after on the right) are in the PR: `docs/screenshots/052-uitext-before-after-{send-several-dark,kbd-help-light,chat-more-menu-dark,tools-agents-tab-dark}.png` (about 730 KB). The other changed surfaces are not kept as pictures: `check:ui-text` opens all of them (`UITEXT_SHOTS=1 OUT=<folder>` saves one per surface, size and theme). `check:office`, `check:geometry` and `check:ui` results are in the PR.
- [x] T157 Docs: CHANGELOG (Unreleased), `specs/README.md` row, spec status tags, README only if a visible label changed [FR-165..FR-171]

  - Done (PR 2): CHANGELOG (Unreleased) one line for the whole pass, `specs/README.md` row, the spec status and `[IMPLEMENTED]` tags (FR-167 popover rule `[KNOWN GAP]`), `docs/design-rules.md`; no README label changed.

## FR-173: list focus survives a re-render; Windows-flaky drivers (2026-10-22)
- [x] T164 Spec delta FR-173, plan note [FR-173]
- [x] T165 `renderAll()` restores the focus inside the view it was in (`#list` / `#stage`); `shots-052-ux` checks that a status re-render keeps the focus on the list row (fails without the fix); `check-question-options` waits for the question and the card instead of an 8 s sweep, and its failure message shows the observed state; each driver 10 times in a row green under `xvfb-run`, plus a parallel run under load [FR-173, FR-140]
- [x] T166 Review on #516: `check-question-options`, `check-question-visible`, `check-grant-chips` and `shots-012-elicit` open the one agent through the shared `openSimAgent` (page errors in its report) (no desk sweep); `shots-052-ux` checks the office half of FR-173 (focus stays on the desk in `#stage` after a status re-render; fails with the office scope broken) [FR-173]

## Popover widths (2026-10-22, issue #508)

- [x] T168 Inventory the popovers and add the tokens `--pop-w-s` (420px), `--pop-w-m` (660px) and `--pop-pad` (12px 14px) to `styles.css` `:root`; Defaults and Allowed grants use S, Folders and Floors use M, all use `--pop-pad`; the per-popover widths and paddings are deleted [FR-167]
  - Accept: `#defaultsPop`, `#foldersPop`, `#floorsPop` and `.grants-pop` have no `width` or `padding` of their own except through the tokens; no text is cut or scrolls sideways at 1440x900 and 1280x800, light and dark; text 10.5px or more.
  - Check: `check:ui-text` (`x-scroll`, `font-size`, clipped text on the four popover surfaces).
- [x] T169 Check rule `popover-width` in `check-ui-text` / `ui-text-page.js` for every `popover` surface [FR-167, FR-171]
  - Accept: a popover whose width is not S, M or `100vw - 32px`, or whose padding is not `--pop-pad`, fails.
  - Check: mutation (one popover given its own `width`) fails `popover-width`; the code is restored byte for byte and the check passes.
- [x] T170 Screenshots (both sizes, light and dark) in `docs/screenshots/052-popover-*`; docs: FR-167 `[IMPLEMENTED]`, `docs/design-rules.md`, CHANGELOG [FR-167]
  - Accept: FR-167 has no popover `[KNOWN GAP]`; the design rules describe the two tokens.
  - Check: `typecheck`, `build`, `npm test`, `check:ui-text`, `check:office`, `check:geometry`.
- [x] T171 Folders popover: the Pause all schedules checkbox on its own line; rule `popover-squeezed` in `check:ui-text` [FR-167]
  - Accept: the first folder row shows its full name at both sizes; no popover name or path is cut to under 120px.
  - Check: mutation (`float:right` back on `.fp-pause`) fails `popover-squeezed`; code restored byte for byte.
- [x] T172 Review fixes on #508: `popover-squeezed` covers every ellipsis in a popover (mutation `.fl-t{max-width:80px}` fails); long-name passes `folders-pop-long`, `floors-pop-long`; `popover-width` accepts the window minus 32px; popover borders and `.fl-err` to tokens, `literal-light` also reads borders and outlines (16 rules fixed), a Floors error shown in `floors-pop-error` so `dark-text` measures it; dark screenshots for all four popovers [FR-167]
  - Accept: no literal light border or outline in `src/renderer/*.css`; `.fl-err` reads at 4.5:1 in the dark fixture.
  - Check: mutation `#efe9dd` back on `.fl-floor` fails `literal-light`; restored byte for byte.

## FR-174: the composer placeholder stays on one line (2026-10-22, #453)
- [x] T173 Spec delta FR-174
- [x] T174 `fitPlaceholder()` in `app.js`: placeholder cut from a measured width with `DurbarCutText`, full text in the `aria-label`, refit on resize and from `repaintName` [FR-174]
  - Accept: with a 120-character title the placeholder is one line ending in `…` at 1440x900 and 1280x800; a short name is untouched.
- [x] T175 Rule `placeholder-line` in `check-ui-text` / `ui-text-page.js` for the chat surfaces (`simtitles=long`; one `chat-late` pass: late title, rename, emoji, flags, no spaces, window resize) [FR-174, FR-171]
  - Check: mutation (`fitPlaceholder` made a no-op) fails `placeholder-line`; code restored byte for byte.
- [x] T176 Screenshots before and after (both sizes, light) in `docs/screenshots/052-placeholder-*`; CHANGELOG line; spec tags
- [x] T177 Review fixes on #453: late title and rename, `cutText`, no `title`/`data-ph`, mirror copies `overflow-wrap`/`word-break`, prefix and emoji checks, sim hook `__durbarSimRetitle`

- [x] T178 Review on #545: `.ph-id h2` is cut and `.sub` kept whole; `fitCut` (pure, unit-tested incl. the band where the text fits but not with `…`); `cutText` keeps flags whole; resize case (ResizeObserver mutation fails); the four late cases folded into one `chat-late` pass [FR-174]
- [x] T179 Review on #545: a helper's role line stays inside the heading (`.sub` flex-shrink 1, `h2` 4, titles on both); surface `chat-helper-long` and rule `heading-spill` in `check:ui-text` (mutation `.sub{flex:0 0 auto}` fails) [FR-174]

## FR-085 fix: double-click on the top bar zooms the window on a Mac (2026-10-23, issue #591)
- [x] T180 Mac: a double-click on a drag area (not on a control) sends `window:titleDoubleClick`; main zooms, minimizes or does nothing by `AppleActionOnDoubleClick` (`titleDoubleClickAction`, unit-tested); channel open under the simulator; changelog fragment [FR-085 fix, 2026-10-23]

## FR-176: opening a chat never scrolls the window (2026-10-23, issue #638)
- [x] T181 `src/renderer/innerscroll.js` (`reveal`, `focus`, `pin`, pure `delta`/`resetPinned`); `scrollInBody` in `screens.js` uses it; `app.js` has no bare `focus()` and no `scrollIntoView`; `pin(document)` at start [FR-176, FR-055]
  - Check: `test:innerscroll` (pure parts and the static rule; mutation: a bare `focus()` or `scrollIntoView` put back fails it)
- [x] T182 Driver `check-chat-no-scroll` at 1440x900, 1280x800 and 1280x520: open with a waiting question, Show question, Skip, answer in the card, open at the request; the page and the chat frame stay at 0 and the header in view; the safety net puts a forced page scroll back [FR-176]
  - Check: mutation (old `focusRequest` without the safety net; the safety net alone off) fails it; changelog fragment; agent note
- [x] T183 Review on #641 (fjcabello): `#floor.scrolls` is not pinned (the office scrolls when it does not fit; driver step at 1000x560, mutation); the static rule catches any receiver (`$('x').focus()`, `el?.focus()`, `a.b().focus()`) and covers every renderer file; `screens.js`, `profileeditor.js`, `dialog.js` and `harnesses.js` use `focusIn` [FR-176]

## FR-177: the answer bar cuts a long session name with an ellipsis (2026-10-23, issue #540)
- [x] T184 Answer bar: the session name in its own one-line span cut with `…` and titled with the full name; count and verb outside the cut; find and remove the mid-word cut; rule `answer-bar-name` in `check:ui-text` on `chat-title-long` (question and permission), mutation checks; before/after shots at 1440x900 and 1280x800 [FR-177]
- [x] T185 Issue #689: `readAnswerPayload` in `src/adapters/questions.ts` replaces the 300-character key cap in `agents:answerQuestion` (FR-178); unusable answers are refused, not skipped; unit test in `test-copilot-model.ts`; `check:question-visible` custom answer from the bar and the card (no `skipped`, no extra message).
- [x] T186 Issue #689, `cleanAnswers`: one answer for one asked question is that question's answer under any key (FR-178); tests in `test-claude-adapter` and `test-codex-adapter`.
- [x] T187 Issue #689, the window keeps every open question by request id (`a.qs`) and settles the card that was answered or that an event names; Waiting stays while one is left; driver steps for two open questions answered out of order.
- [x] T188 Issue #689, reason codes: `cancelled` carries `reason` (`QuestionSkipReason`), debug line `question <id> cancelled: <reason>`, card tooltip "Skipped: ...", `SkipNotes` in the three adapters; tests per adapter and driver steps (Skip, a reason, an Aborted idle with two open).
- [x] T189 Review on #693 (Ruben): `answerQuestionOp` out of the IPC module with a long-key test; blank answers refused; the simulator answers a skip without a reason; a late `cancelled` corrects an answered card; the reason union defined once; doc comments and `MAX_ANSWER` tidied.
- [x] T190 Review on #693 (round 3): `MAX_ANSWER` shared with the page (`src/shared/answerlimits.ts`), both boxes use it, an over-long answer is refused with a reason (card and main) instead of cut; waits in the driver and `test-copilot-model` are condition waits; tests for the `reconnect` and `exit` reasons.
- [x] T191 Release triage 2026-10-26: the spending-limit line in Settings, README and the website says "soft by one call" (`test:site`); README Safety model honest lines [FR-179]
- [x] T192 Issue #789 (FR-180): `check-chat-title.js` first (fails on the 40% cap: cut with 385px free), then `.ph-id` without `max-width:40%` and with `flex:0 1 auto`; npm script and UI-suite entry; linked chat pictures retaken; `changelog.d/005-chat-title-flex.md`

## FR-181: no Demo / Live badge in the top bar (2026-10-31, owner)
- [x] T193 `check-no-demo-badge.js` first (fails with the badge), then `#protoBadge`, `.proto` and `setBadge` removed; UI-suite entry; the cues that remain are listed in the spec delta [FR-181]

## FR-182..FR-190: opt-in auto-follow and attention queue (2026-11-01, issue #686)
- [x] T194 One task for issue #686. Spec first (this delta, committed before `src/`). Then: `autoFollowWork` in `src/shared/credits.ts`, `src/main/settings.ts`, `src/main/ipc/settings.ts` (`{ok:false}` for a non-boolean), preload, `api.ts`, `sim.ts`; Settings switch; pure `src/renderer/autofollow.js` (queue, held place, guard decision, arrival key); `app.js` wiring (accepted send, arrival, guards, floors, strip, keys, palette, help); `styles.css` marker and strip; `test:autofollow`; `scripts/check-auto-follow.js` (UI suite); mutations of the guards and of off-by-default; changelog fragment [FR-182..FR-190]

## FR-191..FR-205: the Needs you panel (2026-11-01, owner). Not before the Retro world
- [x] T195 Q-NY-1..Q-NY-16 recorded as agent decisions of 2026-11-01, told to the owner and reversible by him [FR-191..FR-204]
- [x] T267 Owner answers of 2026-11-07 recorded: Q-NY-2..Q-NY-16 are owner decisions; Q-NY-3, Q-NY-12, Q-NY-15 and Q-NY-16 changed; FR-193, FR-194, FR-199, FR-203, FR-205 and T196, T197, T199, T201, T202 updated; T224 and T225 unchanged by the answers (spec 052's 2026-11-07 delta)
- [x] T196 Tests first: `createArrivals()` in `attention.js`, `test-attention` with its mutants; an app-start case: what waits at arming opens the panel once, and *Later* closes it (Q-NY-3, owner 2026-11-07, changed) [FR-193, FR-205] (built behind the `door` flag, off by default; `createDoorGate()` added for the open, hold, dismissal and throttle rules; 7 mutants; review of #1273: 9 more mutants, see the spec delta of 2026-11-08)
- [x] T197 Panel in place of the modal (behind the `door` flag, default off; the modal stays while it is off; with a chat open the modal still serves until T201's push): non-modal region, no layout effect, automatic opening with no focus change, dismiss and reopen, app-start opening with the *Later* button (Q-NY-3), no Settings switch (Q-NY-16: removed from the plan, decide after use), keys; `scripts/check-needs-panel.js` steps 1, 2, 3, 8, 9a [FR-191, FR-192, FR-194, FR-195] (review of #1273 fixed: repaint focus never on a button, answer keys wait after a repaint, desk-click handler no longer opens a chat from a panel row, aria-controls only while mounted; driver steps for the stale press, held keys, dismissal, focus hold, step aside; pictures wait for T202)
- [x] T534 (issue #1668) `check-needs-panel`: an answer key is pressed only once the focused row is armed (FR-198), with a step that fails every time a press does not wait; the failing state is printed (spec delta 2026-11-24) [FR-198]
- [x] T198 Request binding and guards in rows, by the mechanism on `main` (#994, #1004): stale press, `RISE_GUARD_MS`, `e.repeat`, the word from the card's real outcome; driver steps 5, 6 and mutants [FR-197, FR-198, FR-200]
- [x] T199 What a row offers, per the agent decisions: limit, long request, question, form, error, usage window, Read-only; simulator hooks; **option buttons in the row by request id (Q-NY-12, owner 2026-11-07, changed)**; driver steps 7, 9b [FR-196, FR-199]
- [ ] T200 Announcements and the burst; keyed row updates; one slide, reduced motion, `check:perf`; driver step 4 [FR-201, FR-204]
- [ ] T201 Chat, other views, sizes, Flat and Real office, tokens; **slips stay visible while the panel is open (Q-NY-15, owner 2026-11-07, changed)**; driver steps 9, 10 [FR-202, FR-203]
- [ ] T224 Your door: faces in a line, "N outside your door, oldest first", the control's name, below notices. Measure first the rows at 1280 with a notice. Test: `check-needs-panel` step 11 [FR-191, FR-196, FR-203]
- [ ] T225 In a chat, on request, the panel pushes the chat; composer never covered; hint and chips at 700 px; `check:perf` with a long chat. Test: step 11; mutant: panel over the chat [FR-202, Q-NY-1]
- [ ] T202 Existing drivers follow the panel; pictures retaken; docs, changelog fragment; older FRs updated in place (the delta's list; the 2026-11-07 owner answers included), spec 003, 074, 092, 097 lines included; `/speckit.converge` [FR-205]

## FR-214..FR-227: design sweep (2026-11-01, owner). PRs, gates and line-count goals: spec 005 `plan.md`
- [x] T220 [PR D1, first] `requestText()` puts a space between blocks. Test first: a pure-helper test and a driver that fail on `main` with the run-together words; mutant: old `textContent` [FR-214]
- [ ] T221 [K2, PR #1011] `.swt.on` from a token: 2.47:1 to 6.08:1 and 6.92:1, in spec 033's delta and its driver. Tick when #1011 lands [FR-223]
- [ ] T222 [PR R1, with spec 005] Mac rules on the rail's top row and chat header, also collapsed and hidden; `test-macos`. `[KNOWN GAP]` real Mac asked of its owner [FR-215]. R1 part done 2026-11-03 (top row and chat header; `test-macos`, `check-rail`); collapsed and narrow with R3 (005 T116)
- [ ] T223 [PR N1] Measure first: 93 px and moving desks with three bars. Card kind and stay-open action in `toastActions()`; restore card, Change…, Dismiss, red lock, asks on every start. Test: new `check-notices`; desks unchanged with cards; a second start asks again; mutant: dismiss clears the lock [FR-218, FR-219, FR-220, FR-227]
- [ ] T252 [PR N1] Flat at 15: shrink to the lock after 8 s unless hovered or focused, by injected clock; Photo top right clear. Test: `check-notices`; mutant: timer ignores hover [FR-221]
- [ ] T214 [PR N2] Away and crash cards; `#restoreStrip`, `#awayStrip`, `#crashStrip` and `.notice-strip` removed; Mac notice rules removed; FR-015, FR-057's buttons, FR-089 changed in place. Test: `check-notices` (also the log at 700 and 600 px, 005 FR-195, 31 less on FR-199's fallback), `shots-006-crash`, `check:office` [FR-218]
- [ ] T215 [After #1002's build, T197..T202, T224, T225] Notices as rows once the cards exist; the Your door control in the rail's rows once the rail exists. Test: `check-needs-panel` gains these steps [FR-216, FR-217]
- [ ] T216 [PR K1] The toggle rule in `docs/design-rules.md` and `docs/review-checklist.md`; immediate checkboxes become `.swt` through `sw()`. Test: `check-ui-text`; existing screen drivers [FR-222]
- [ ] T217 [PR K3] `accent-color`, `.inbox:focus-within`, `.send` from tokens (`.send` green in 070 A14, by whichever lands first), 3:1 and 4.5:1 in every set. Test: `check-ui-text`, ratchet lowered [FR-224]
- [ ] T218 [PR K4] Information notes neutral, amber kept for what waits for you. Test: `check-ui-text` reads `.note.info` and a waiting card; mutant: amber default back [FR-225]
- [x] T219 [PR S] (owner decision 2026-11-07: the section list ships before 102 T266; it is built from the rendered sections so T266's removals need no list edit) Measure first, 7238 px and 22 headings. Section list (`settingsnav.js`, `<nav>` with `aria-current`) built from the rendered headings; the one row layout stays `[KNOWN GAP]` until the page is re-measured after 102. Tests: `test:settingsnav` (unit), new `check-settings-nav` at both sizes, keyboard, jump to each section [FR-226]

## FR-206..FR-208: the Needs you inbox cannot answer a request by accident (2026-11-01)
- [x] T203 `check-inbox-safety.js` first (on `main` it fails: a stale button re-answers a request, a held A answers, key A sends a limit's hidden amount), then `reqOf` and the live-card check in `paintInbox` [FR-206]; UI-suite entry
- [x] T204 Limit row: the amount field in the row, no letter keys, own words, empty amount sends nothing, typing is not a command [FR-207]
- [x] T205 `inboxKey` ignores `e.repeat` on A, S, D, O, Enter, Space and the chat's Alt+A/S/D; no key on a row being answered [FR-208]; five mutants run
- [x] T206 Review of #1004 (independent security review): `check-answer-safety.js` first, then the answer bar's focus rule and no limit buttons in the bar [FR-210], the composer's repeat guard [FR-211], the limit card's in-flight lock, rounding and late-answer rule, the row's kept amount and Open key [FR-209]; native key steps with `isAutoRepeat`; every mutant run one at a time and listed in the PR
- [x] T207 Plan card focus (spec 066 FR-064) [FR-212]; driver step in `check-answer-safety.js`
- [x] T208 Corrected FR-206's wording (the broker ignores a second answer: no wrong approval from the stale row)
- [x] T209 Re-review of #1004 at 97a9e6d7: inbox clicks stay in the inbox (`#inboxDlg` excluded at the document click handler), Enter in the limit amount raises, focus stays in the dialog after an answer [FR-213]; real-mouse and native-key steps
- [x] T210 Plan focus rule (no modal, empty box, focus on the page or in the box) and held Enter/Space on the plan's buttons (spec 066 FR-064, an agent decision) [FR-212]
- [x] T211 Answer bar same-card rule by position (agent-supplied option labels cannot catch focus); late limit reply skips a settled card; `inboxKey` row guard, Space guard and `live.contains(src)` kept and tested; question answers locked in flight [FR-209, FR-210, FR-206, FR-208]
- [x] T212 Third review of #1004: typing on a plan goes to the box; a hung limit answer (Sending…, 30 s unlock, "Still waiting", Copilot `cancelLimit` time limit); Space guard step; bar ignores locked cards; repaint keeps focus in the amount; tests for the question unlock and the amount's repeat check [FR-209, FR-210, FR-212, FR-213]
- [x] T213 Fourth review of #1004: a settled limit card keeps its status (timer and late failure), `stop`/`interrupt` give up on cancel, abort and disconnect after 5 s (`test:copilotcap` with all three hanging), paste on the plan goes to the box [FR-209, FR-212]
- [x] T226 Measure stop and interrupt after the 5 s give-up on a real Copilot runtime (issue #1028): `scripts/copilot-giveup-real.ts`, 7 prompts plus 2 to check the fixes [FR-228]
- [x] T227 The row says Stop was sent; `send` waits for calls given up on (`test:copilotcap`, mutation-checked; `real:` the next message runs) [FR-229]
- [x] T228 `start` and rename of the same id wait for a late close (`test:copilotcap`, mutation-checked; `real:` the resumed session lives) [FR-230]
- [x] T246 Measure the runtime's own limit after a give-up on a real Copilot runtime (issue #1028 question 3): `--repl`, 32.05 AI credits [FR-231]
- [x] T247 A send after a give-up waits for the end of the stopped turn (`test:copilotcap`, mutation-checked; `real:`) [FR-232]
- [x] T248 Stop at a limit shows no error (`test:copilotcap`, mutation-checked; `real:`) [FR-233]
- [x] T249 A raise under what was used keeps the card and the message (`test:copilotcap`, mutation-checked; `real:`) [FR-234]
- [x] T250 A session over its cap opens again (`test:copilotcap`, mutation-checked; `real:`) [FR-235]
- [x] T251 Remove the Simple / Expert switch: Expert is the only behaviour, "No spending limit" kept, the welcome question and the Settings control gone, a stored `durbar.detail` dropped once; 11 drivers lose the second dimension, `shots-052-ux` checks nothing renders the switch; docs and `*-simple-*` pictures removed [FR-236]
- [x] T253 A text popup closes only on a press that starts outside it: one press tracker in `dialog.js` (`onBackdrop`, `isOutsideClick`) for every backdrop and the floors and Folders popovers, the focus trap returns to the last focused control; `scripts/check-edit-popups.js` (12 kinds with a field plus the inbox and keyboard sheet, both sizes, real input) and `test-dialog.ts`, each guard mutation-checked [FR-237]


## 2026-11-02: activity export, atomic no-follow write (issue #973)
- [x] T260 `activity:export` through `writeNotesExport` (new `what` and `maxBytes` options); `test-activity` cases for a link target, hard link, FIFO, folder, replace and mode [FR-071]
- [x] T264 The inbox header's sizes move from `realoffice.css` to `styles.css`; driver `check-inbox-avatar` asserts every inbox avatar is at most 40 px and the first Allow button is hit by `elementFromPoint` [issue #1174]

## 2026-11-05: Serious mode no longer stops motion (issue #1182)
- [x] T265 Motion is its own Settings switch (default on, `motion:false` stored, `settings:setMotion`); Serious mode hides only the mood drawings and trouble signs; `scripts/check-serious-motion.js` (both sizes, mutation-checked) and `test-credits` round trip; `check-097-motion`, `check-office-ops-real` and `shots-097-realoffice` use the Motion switch [FR-069, FR-069a, FR-069b]

## 2026-11-05: Windows UI drivers wait for the focus (issue #1179)
- [x] T266 Windows flakes: `check-auto-follow` waits for arrivals with the real focus asked again at each look; `H.focusPage({emulate:'first'})` emulates from the start (`check-edit-popups`, `check-auto-follow`), `emulate:true` stays fallback-only (`check-list-columns`) [issue #1179, test driver only]

## 2026-11-09: `check-auto-follow` waits for the office layout before a click (issue #1343)
- [x] T268 `check-auto-follow`: `openChat` waits until the office fits its floor and asserts the chat that opened; the dialog, menu and typing hold steps send with `sendQuiet` and emit the arrival with `finish()` once their guard is up; the typing step's no-switch check outlasts the 2 s key hold; the "chat already shown" step leaves the message box by a click on the chat log, not the title (mutation-checked) [issue #1343, test driver only]

## 2026-11-09: the Auto-follow notice (FR-238..FR-241, owner request)
- [x] T270 `askDialog()` options `overlayClass`, `role` + `label`, `auto(close)`; `test-dialog` cases (a dialog that closes by itself, its cleanup on every close, the role and name, nothing changed without them) [FR-239, FR-240]
- [x] T271 `afNotice()` in `app.js`: words, mask, countdown that runs only in a visible focused window, Stay and Escape, `ANN_REQUEST` once; before `afBackToOffice()` in `afOnAccepted()` and before `openPanel()` in `afDeliver()` ; `relayout()` runs `afTick()` after drawing the office (found while building) [FR-238, FR-239, FR-240]
- [x] T272 `styles.css`: the full-screen overlay, the card, the picture and the ring from theme tokens; no motion under reduced motion or Motion off [FR-241]
- [x] T273 `scripts/check-052-follow-notice.js` in the UI suite (both notices, Stay, Escape, timeout, background pause, announcement and priority, reduced motion, four looks at two sizes, pictures); `check-auto-follow` through the notice; mutants fail on labelled asserts [FR-238..FR-241]
- [x] T274 Docs: `docs/features.md`, `docs/feature-inventory.md` (an Auto-follow row in every world), a `changelog.d` fragment; both notices in every world and in Open office's Retro Pixel theme at both sizes in `docs/screenshots/`, linked from the spec, looked at [FR-238]
- [x] T275 Review on #1414: the notice waits while you type and a typed character closes it into the box; a replaced `askDialog` leaves the focus in the new one; a hostile name stays text (driver steps, `test-dialog` cases, mutants) [FR-238, FR-239]
- [x] T276 `check-052-follow-notice`: motion allowed by media emulation, asserted (a Windows runner asks for reduced motion; CI run 42670456931) [FR-241]

## 2026-11-09: `check-needs-panel` presses ⇧⌘A on a Mac (issue #1377)
- [x] T269 `check-needs-panel` step 8 sends the inbox shortcut with Meta on darwin, Control elsewhere (FR-084); the failing step passes on a Mac, Control on darwin fails it again (mutation) [FR-205, issue #1377, test driver only]

## 2026-11-10: `check-052-follow-notice` empties the box on a Mac (test driver only)
- [x] T277 `check-052-follow-notice`: `emptyBox()` selects all through `webContents.selectAll()`, presses Backspace and asserts the box is empty, in both places that used a synthetic Ctrl/Cmd+A; the failing step passes on a Mac, the Cmd+A key fails it again (mutation) [FR-239, test driver only]

## 2026-11-10: a completion seen in its own chat is never offered after the next send (FR-242, issue #1444)
- [x] T278 `autofollow.js` `sent()` and `seen()`; `afOnAccepted()` uses `sent()`, `afOnCompleted()` uses `seen()` when `chatShownNow()`, the notice to the office moves only a still-followed agent; `test-autofollow` FR-242 block, six tracker mutants fail it; `check-052-follow-notice` waits for the move by an observer, then 1 s with no notice (counted) and no chat, and the seen completion is not waiting; fails without the app fix [FR-242, FR-184, FR-185]; a seen completion leaves the tracker not quiet
- [x] T279 `afNotice()` takes `still()`: the notice to the office closes at once, silently, when the agent is no longer followed; `check-052-follow-notice` drives it (fails without the close) and drives FR-242 (b) (a held completion, then a send: fails without the `sent()` call in `afOnAccepted`) [FR-242 (b), (c), review on PR 1445, issue #1450]

## 2026-11-11: the office lays out in the frame its floor changes size (FR-243, issue #1362)
- [x] T281 `app.js`: the `ResizeObserver` on `#floor` calls `relayoutNow()` (the redraw, `syncWalkers`, `afTick`, pencils) in its own callback; `relayout()` (window resize) keeps the frame-later call; `check-auto-follow` asserts the floor never overflows at an observer call after Settings closes with the strip and after a 31 px change, both sizes, with the mutant

## 2026-11-11: the Settings title keeps the traffic-light room in narrow windows (FR-138, issues #1538 and #1539)
- [x] T282 `screens.css`: Mac rules for a screen with a section list over a chat (`max(78px, --sn-pad)`, 78px under 760 px; a notice strip above keeps `--sn-pad`); `check-mac-titlebar` runs Settings at 1208, 1100, 991, 900, 760, 759 and 700 wide and fails a title at x < 78 in the traffic-light box, and expects `max(78, W/2 - 526)`; mutant (rule removed) fails 6 states with "screen title at x=24 is under the traffic lights" [FR-138, FR-097]

## 2026-11-10: Tools > Activity uses the window width (FR-071, FR-097, issue #1466)
- [x] T280 `scr-wide` on `.scr-head`/`.scr-body` for the Activity tab (`screens.js`, `screens.css`, `--scr-col` in `screens.css`, read by the darwin rules in `styles.css`); `.act-s` no-wrap cells in `activitytable.js`; `check-activity-table` asserts the full width, no clipped Decision, no short-column wrap, and the Cost tab keeps 880px. A 900x800 narrow case asserts Action keeps `min-width:24ch` (rendered width >= 24 x the width of `0` in its font) and no page scroll; mutant: without `.act-a{min-width:24ch}` it fails at `900x800 narrow: Action keeps its 24ch minimum`.

## 2026-11-12: the Tools header over a chat keeps a 32 px grab block in narrow Mac windows (FR-138, issue #1548)
- [x] T318 `styles.css`: the screen-header no-drag list takes `[tabindex]:not([tabindex="-1"])` (the title is draggable); `test-macos` pins it and tests the title double-click on jsdom (the `keys.js` change itself is covered by #1659 and was dropped when main was merged in, 2026-11-17; the assertion that a tabindex=-1 element outside the title does not zoom was removed, it is no longer the rule); `check-mac-titlebar` records the grab block of Tools, Cost and Activity inside the narrow-fit loop and runs `chat-tools-models` and `chat-folder` at 760, 759, 700 and 640 wide; every chat-screen state asserts the title is draggable; mutant (the bare `[tabindex]`) fails 39 states with "the screen title is a no-drag hole" (none for `chat-folder`, a regression state) [FR-138]

## 2026-11-12: the themed primary button reads at 4.5:1 at rest, hovered and pressed (FR-053, issue #1614)
- [x] T316 `themes.css` themed primary hover mixes toward `--brand-hover` (the target `theme.js` picks for a user theme: the text where that reads, else away from it) with `--brand-mark` as the fallback (one rule, the retro 88% rule removed); `theme.js` `contrastFix(t, ui)` holds the text to 4.5:1 on the rest and hovered (= pressed) fill in a ui that paints with `--brand-bg` and writes `--brand-hover`, `themegen.ts` `BRAND_HOVER_MIX`, `brandHoverTarget` and the `themeIssues` hover check; new driver `check-052-primary-btn` (rest, hovered, pressed in nine looks at both sizes, three of them dark or mid-tone fills, review of PR #1618); unit tests in `test-themegen`, `test-theme-tokens`, `test-userthemes`; mutants fail with their own labels [FR-053, no new FR, issue #1614]; second review round (fixes 1 to 5 of the spec delta: resolved mark, rest at 4.5:1 in the search, stable driver read, cleanup test, world clears --brand-hover)

## 2026-11-12: the keyboard ring on the segment buttons and the ⋯ menu in the retro UI (FR-052, issue #1615)
- [x] T317 `themes.css`: the retro top bar's yellow focus ring excludes `.seg button` and `.more-menu *`; a segment button gets an inset `--ink` ring (`--brand-mark` when pressed); new driver `check-052-focus-ring` (listed in `ui-suite.js`) reads the ring from a real picture beside the pixels next to it for every control of the bar and every ⋯ item, in four looks at both sizes; `FOCUS_MUTANT=old|menu|seg` each fail with their own elements [FR-052, no new FR, issue #1615]
- [x] T319 `check-052-focus-ring`: `await H.key(...)` and wait until the first Tab has moved focus off the body (3000 ms, labelled failure) before the first `focus()`; mutant `FOCUS_NO_TAB=1` [FR-052, no new FR, issue #1651]
- [x] T322 `H.needFocus` (`driver-helpers.js`, reuses `H.focusPage`) and its call in `check-052-focus-ring` before the first Tab: a window without focus fails at once as "the window does not have focus (document.hasFocus() is false)", not as "is focus-visible"; unit test in `test-ui-suite`; mutant `FOCUS_NO_WINDOW_FOCUS=1` [FR-052, no new FR, issue #1658]

## 2026-11-11: the red confirm button of a destructive dialog in the arcade and under the pixel theme (FR-053, FR-076, issue #1565)
- [x] T314 `themes.css`: `html[data-ui]:not([data-ui="clean"]) .btn.primary.danger:not(:disabled,[aria-disabled=true])` and its hover, after the FR-053 primary rules; new driver `check-052-danger-btn` (listed in `ui-suite.js`) measures the End all sessions confirm button as rendered at rest, focus and hover (>= 4.5:1, background not the panel's, hover differs from rest) and the disabled look of a clone, in the arcade, the Flat office under the pixel theme and Photo, at both sizes; the hover fade is sampled per frame (opaque, never darker than both ends) and waited for with `getAnimations()`; `DANGER_MUTANT=old|unguard|nohover|flash` each fail with their own label [FR-053, FR-076, no new FR, issue #1565; same class: #1570]

## 2026-11-12: the danger hover keeps its contrast on a light fill (FR-053, FR-076, issue #1565)
- [x] T315 `styles.css` and `themes.css`: the `.btn.primary.danger:hover` mix is `--red-ink` 86% with `--ink` (was black: 4.14:1 in a dark theme); `check-052-danger-btn` adds the dark fixture and the Cave world and asserts the hovered contrast >= 4.5:1, `DANGER_MUTANT=blackmix` fails at the dark fixture's hover [FR-053, FR-076, no new FR]

## 2026-11-13: every destructive dialog's red confirm button and the retro-ui user themes (FR-053, FR-076, issue #1647)
- [x] T323 New driver `scripts/check-052-danger-dialogs.js` (listed in `ui-suite.js`): reads the 19 `primary danger` call sites of every `src/renderer/*.js` (`scripts/danger-sites.js`, any spelling, count asserted; `test-danger-sites.js` self-tests six spellings and two failing shapes), opens each through the app's own builders (`DurbarDialog`, `DurbarScreens.dialog`), builds each dialog with its own label and measures its confirm button at rest, focus and hover (>= 4.5:1, not the panel's, hover differs) in the arcade, the Flat office under the pixel theme, Cave, three retro-ui user themes and two `clean` controls, at both sizes; nothing was wrong, no CSS change; `DANGER_MUTANT=old|one|sites|screens` each fail with their own label [FR-053, FR-076, no new FR, issue #1647; partial-theme hover defect: #1700]

## 2026-11-13: the danger hover reads 4.5:1 in a partial user theme (FR-053, FR-076, FR-169, issue #1700)
- [x] T344 `theme.js` `contrastFix` writes `--red-hover` where the `--ink` mix of the danger hover is under 4.5:1 (cleared in `setTheme` and `paintWorld`); `styles.css` and `themes.css` mix toward `var(--red-hover,var(--ink))`; `test-themegen` cases; `check-052-danger-dialogs` partial dark retro-ui user theme and mutant `DANGER_MUTANT=hover` [FR-053, FR-076, FR-169, issue #1700, no new FR]

## 2026-11-14: warn, plain danger hover and plain red confirms in the themed looks (FR-053, FR-076, issue #1570)
- [x] T345 `themes.css`: warn rest and hover, plain `.btn.danger:hover` restored after the themed `.btn` rule; `screens.js` Remove theme and `harnesses.js` End N sessions and update are `primary danger`; `danger-sites.js` ALLOW `harnesses.js`, 21 sites; new driver `scripts/check-052-warn-danger-btn.js` (in `ui-suite.js`) with mutants `WARN_MUTANT=old|warn|dangerhover|sites` [FR-053, FR-076, issue #1570, no new FR]

## 2026-11-13: a screen header fits a narrow window (FR-138, issue #1635)
- [x] T320 `screens.css`: `.scr-head` wraps (`flex-wrap:wrap`, `gap:calc(var(--s-1)*1.5) 12px`) and `#scrClose` keeps `margin-left:auto`, so Close ends the last row inside the window at 640 to 760 px; `check-mac-titlebar` adds 760x800, 700x800 and 640x800 over a chat (Tools tool usage, Cost, Activity, Settings): Close's right edge in the window, header not wider than its box, title not under the traffic lights (not Settings); mutant `MAC_TITLEBAR_MUTANT=nowrap` [FR-138, no new FR, issue #1635]

## 2026-11-16: check-052-focus-ring modality per control (FR-052, issue #1820)
- [x] T348 `check-052-focus-ring`: per control, `H.needFocus` again and one real F13 key counted by a capture-phase keydown listener before `focus()`; each look runs under `H.focusPage({ emulate: 'first' })` (released after the loop; PR #1823's Windows run showed hasFocus=false at the assert); the `:focus-visible` timeout prints hasFocus, activeElement, visibilityState [FR-052, FR-087]

## 2026-11-15: a double-click on a screen title zooms the window on a Mac (FR-085, issue #1659)
- [x] T347 `keys.js` `TITLE_CONTROLS`: `[tabindex]:not([tabindex="-1"])` (the screen title `h2` focus target is no control); `test-macos` selector case; `check-mac-titlebar` double-clicks the screen title with real input in `settings`, `tools`, `chat-settings`, `chat-tools` at both sizes (filter yes, one `window:titleDoubleClick` on a Mac, main's handler swapped for a counter); mutant: the old selector fails at the 8 `*-title-dblclick` labels [FR-085, no new FR, issue #1659]

## 2026-11-15: `check-answer-safety` diagnostic on the limit step (FR-210, issue #1770)
- [x] T346 `scripts/check-answer-safety.js` FR-210 (B): on a wrong label list, the assertion message carries the bar's hidden flag, its labels a frame later, its `outerHTML` and the pending request cards, masked by `dist/shared/redact.js` and bounded (fail closed when it does not load); the asserted read is unchanged; mutant `ANSWER_SAFETY_MUTANT=emptybar` must fail at `only "Show in chat"` with the diagnostic printed and the planted token masked, and `ANSWER_SAFETY_MUTANT=noredact` (redact.js not loaded, HTML withheld) must fail at `the 1770 diagnostic did not print`; review of PR #1775: the card class masked too, the diagnostic in a `try` (fixed text ` [1770 diagnostic failed]`, the original label still fails), mutants `diagthrow` (fails at `only "Show in chat"` with that text) and `diagthrow-nocatch` (the guard removed: killed) [FR-210, issue #1770, no new FR, test driver only]

## 2026-11-18: the two `tabindex` rules of the Mac title bar are written down (issue #1847)
- [x] T360 Spec 052 Changes 2026-11-18: Rule 1 (the darwin no-drag lists in `styles.css`: bare `[tabindex]` for the top bar, notice strip, `.rail-top` and `.ph`; `:not([tabindex="-1"])` for the screen header) and Rule 2 (`keys.js` `TITLE_CONTROLS`: `:not([tabindex="-1"])`) stated with their selectors, why both, and that a `tabindex="-1"` non-control is no-drag but zooms outside the screen header; the pins by name; the 2026-11-15 line about the screen-header arm marked out of date. Spec only: no code, no picture.

## 2026-11-19: `check-status-tooltip` focus message (issue #1664)
- [x] T371 `scripts/check-status-tooltip.js`: `focusWin` calls `H.needFocus(label)` (mutant `STATUSTIP_NO_WINDOW_FOCUS=1` fails with the focus message); the `hasFocus` assert removed. Spec 052 Changes 2026-11-19.

## 2026-11-19: the question card renders the question's Markdown (FR-160, issue #1927)
- [x] T378 `app.js` `showQuestion`: `safeMask` then `DurbarMD.render` into `.q-text.md > .q-md`; the options' group and the "Other answer" label read the plain rendered text; `styles.css` `.q-md` rules; `sim.ts` `simquestion=markdown`; `scripts/check-question-markdown.js` (in `ui-suite.js`) with sixteen mutants in its header; references decoded first as HTML reads them (no HTML parser; addresses kept as written; leftovers fall back, and the fallback masks the whole value around a reference left in it; nothing the mask of the text as written hides is shown), links keep no title, images shown as plain text, a cross-check with the masked raw text, the fallback compares the rendered text and attributes with their mask by value, never the raw question (review of PR 1933). Spec 052 Changes 2026-11-19.

## 2026-11-19: `check-answer-safety` limit step waits like the other steps (issue #1770)
- [x] T377 `scripts/check-answer-safety.js` FR-210 (B): the step calls `barUp()` (card painted, two frames) before the filler and scroll, as every other step does (issue 839); mutant `ANSWER_SAFETY_MUTANT=follow` fails at `only "Show in chat"` with `bar hidden=true`. Spec 052 Changes 2026-11-19. Natural trigger not reproduced (0 of 165 loops): Refs only.

## 2026-11-20: a long question and an MCP form's message are not cut at 2,000 characters; the form renders Markdown (issue #1934)
- [x] T422 (delta 2026-11-20, issue #1934) spec 052: the decision (20,000, cut at a space, no control), the unchanged bounds, the known gaps [FR-160]
- [x] T423 (delta 2026-11-20, issue #1934) `src/adapters/questions.ts`, `src/adapters/history.ts` (`cleanSessionTitle` whole-word option), `src/shared/elicit.ts`, `src/renderer/app.js` (`showElicitation`), `src/renderer/sim.ts` (`simelicit=md`), `scripts/check-elicit-markdown.js` + `scripts/ui-suite.js`, `scripts/test-claude-adapter.ts`, `scripts/test-elicit.ts` [FR-160]

## 2026-11-23: the activity log shows full paths (issue #2060 item 11)
- [x] T487 (delta 2026-11-23, tracking issue #2060 item 11) specs 052, 060, 081: the owner decision; `src/shared/activity.ts` (`path` field, `redact`), `src/main/main.ts` (`logActivity`), `src/renderer/cuttext.js` (`midCut`), `src/renderer/activitytable.js`, `src/adapters/detect.ts` (`displayWhere`), `src/renderer/sim.ts`, tests `test-activity`, `test-updatecheck`, `test-cuttext`, `check-activity-table`, `shots-051-setup` [FR-071, FR-042]

## 2026-11-25: check-answer-safety waits for the limit step's labels (issue #1770)
- [x] T594 (delta 2026-11-25, issue #1770) `scripts/check-answer-safety.js` FR-210 (B): the step waits up to 5 s for the bar's labels to equal `['Show in chat']` before its one assert, and the diagnostic gains the bar's own change log (the page records every hidden-flag and child change with a timestamp); mutants `latepaint` (passes) and `latepaint-blind` (dies at `only "Show in chat" []`). Test driver only. Refs #1770 (cause unproven)

## 2026-11-25: a wide dialog fits a 320 px page (issue #2115)
- [x] T592 (delta 2026-11-25, issue #2115) spec 052: the decision (a dialog always fits; the page behind is a known gap), FR-471; `src/renderer/styles.css` (`.dlg .dbtn` wraps; `.dlg.l .dbtn` removed), `src/renderer/screens.css` (`.dlg fieldset`, `.mcp-rsess .btn`, `#hsDlg .dbtn` removed), `scripts/check-052-zoom-dialogs.js` + `scripts/ui-suite.js`, changelog fragment [FR-471] Second delta 2026-11-25 (PR 2139 CI red): `screens.css` (`overflow-wrap` on the radio labels, `.srv-sign`, `.srv-sgact .btn`), `check-052-zoom-dialogs.js` (wide-font case, font-independent footer row assert).

## 2026-11-25: the other wide dialogs at 320 px (issue #2140 part 1)
- [x] T599 (delta 2026-11-25 third, issue #2140 part 1) spec 052 FR-471: `scripts/check-052-zoom-dialogs.js` opens the folder setup, Import from VS Code, Trust and global-file review dialogs at 640x700 zoom 2 in both fonts with the same five asserts, plus a list guard; `src/renderer/screens.css` `.mtag` (`max-width:100%;min-width:0;overflow-wrap:anywhere`, the folder setup's file tag stuck out in a wide font); changelog fragment. Part 2 (the page behind a dialog) stays open for the owner

## 2026-12-01: the smallest supported layout, 640 x 480 at 100 % zoom (issue #2140 part 2)
- [x] T672 (delta 2026-12-01, issue #2140 part 2, owner decision option 1) spec 052 FR-503: the decision, the Mac and Linux evidence (PR #2260), what a 320 CSS px page does measured on Linux (keyboard reaches every clipped control, List view complete, the Needs you dialog's body scrolls sideways: a bug for its own issue), the known gaps; `scripts/test-macos.ts` pins `minWidth: 640` / `minHeight: 480` in `createWindow` and walks every file under `src/` for a zoom setter (mutants in `appmenu.ts` and in a fourth file killed at their asserts); `docs/limits.md` line; no change in `src/`

## 2026-12-01: the Needs you dialog at 320 px (issue #2263)
- [x] T674 (delta 2026-12-01 second, issue #2263) spec 052 FR-471: `src/renderer/styles.css` one `@media (max-width:480px)` block (answer buttons, session label and wait label wrap in the Needs you rows); `scripts/check-052-zoom-dialogs.js` opens the dialog at 640x700 zoom 2 (both fonts) with a list-guard entry, skips elements inside inner scrollers, and has the `ZOOM_MUTANT=needs-nowrap` mutant; pictures `docs/screenshots/052-2263-*.jpg`
- [x] T698 Issue #2167 (2026-12-03 *Changes (settings-nav focus)*, no FR, driver only): `scripts/check-settings-nav.js` blurs the window and asks for the OS focus by state before the narrow rebuild step; mutant `NAV_MUTANT=nofocus` dies at `narrow: the focus stays on the same entry when the list is rebuilt` (default and retro entries); reproduced on macOS by `H.loseFocus`.
