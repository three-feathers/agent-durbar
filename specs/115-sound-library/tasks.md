# Tasks: 115 Sound library

**Input**: [spec.md](spec.md), [plan.md](plan.md). Write the tests first. A new `test:` suite goes in `package.json` in its sorted place among the `test:*` scripts (code-unit order) and on its own line in the middle of `scripts/test-suites.txt` (`docs/development.md:57`); a new `sim:` driver is a `{ name }` entry in `DRIVERS` in `scripts/ui-suite.js` (and `scripts/ui-suite-timings.json` only names existing drivers). Names checked free at 540291f98 (2026-12-01): `test:soundsettings`, `test:soundgate`, `test:sounds`, `check-115-sounds`, `shots-115-sounds`. Reconciled with main on 2026-12-01 (plan, top note): nothing in P1..P4 was already done on main, so no task is dropped. 0 AI credits (FR-073), 0 audio (FR-070, FR-071): simulator, Node, a fake `AudioContext` and the recording stub only (plan *Keeping sound out of tests and CI*). One PR per phase (P1..P4); each task is one issue (Refs #1960 until the last phase closes it). Numbers checked with `npm run specs:numbers` on 2026-11-21.

Every task names its check:

- `test:` is a `scripts/test-*.ts` suite listed in `scripts/test-suites.txt`;
- `sim:` is a simulator driver;
- `real:` is a person's check.

A mutant must fail at its own label. **Four events** after Q2 (a): `needs-you`, `finished`, `error`, `limit`.

## Spec

- [x] T001 Spec (51932921a), clarify (5aca5f142), plan and tasks (`specs/115-sound-library/`). Check: `npm run specs:check`, `npm run specs:index -- --check`, `npm run specs:numbers`. Who: analyst, coordinator.

## P1: settings key (off), gate, Quiet pack, Settings section with preview

- [ ] T002 [P1] `src/shared/soundsettings.ts` (plan *Module layout*): `SOUND_EVENTS`, `SOUND_DEFAULTS`, `parseSoundSettings`, `soundSettingsToStore`. Add `sounds?` to `AppSettings` (`src/shared/credits.ts:79`) and read it in `parseSettings` (`:157`, as `mcpWarnLevels` is); no imports in the new file, so the page can load it (T003); FR-063 says a bad value never stops the other settings from loading. **Accept**:
  - defaults write nothing;
  - every bad value in plan *Test plan* is clamped or dropped;
  - only own keys are copied, into new objects.

  `test:` `test:soundsettings`, `test:credits`. **Mutants**: `default-written`, `inherited-key`, `volume-unclamped`, `unknown-event-kept`. Who: senior. [FR-051, FR-063, FR-070]
- [ ] T003 [P1] Store and IPC. `SettingsStore.sounds` and `setSounds(v)` follow the `notifyNeedsMe` pattern (`src/main/settings.ts:314-326`; `Saved<T>` at `:44`). `settings:setSounds` goes through the `setting()` helper (`src/main/ipc/settings.ts:26`), and `settings:get` (`:23`) returns the parsed value. Add the preload member (beside `src/preload/preload.ts:73`), the bridge type (`src/shared/api.ts:1143`) and the `AppSettings` mirror (`api.ts:252`). The simulator setter and `getSettings` (`src/renderer/sim.ts:2975-2983`) call `window.exports.parseSoundSettings`, loaded by a new `<script src="../shared/soundsettings.js">` in `index.html` beside `mcpcost.js` `:210`, as `setMcpWarnLevels` does (`sim.ts:2824`); no copied block. `test:soundsettings` also checks that tag exists. **Accept**:
  - the answer is `{ ok, sounds }`, and `ok` is true only when the write reached disk;
  - a non-object is refused;
  - the simulator starts off.

  `test:` `test:soundsettings` (round trip through the helper, the page loads the shared module), `test:ipcchannels`, `test:globals`. **Mutants**: `ok-on-failed-write`, `sim-parse-missing`. Who: senior. [FR-051]
- [ ] T004 [P1] `src/renderer/soundgate.js` (UMD; added to `scripts/copy-assets.js:9` and `src/renderer/index.html` after `attention.js` `:163`, before `app.js` `:205`; `test:globals` checks its window global is new): `createSoundGate({ now, arrivals })`, `kindToEvent`. **Reuse (FR-031)**: `arrivals` is `ATT.createArrivals()` (`attention.js:77`); the gate does not re-write known keys, arming or the error retry throttle, and takes `doorItems(...)` items. It derives events (plan *Gate rules*): `p q w` give needs-you, `e` gives error, `l c` give limit, and `finished(id)` gives finished. **Accept**:
  - nothing before `armed` (from `createArrivals`);
  - dropped for a paused agent (FR-035's `paused` term);
  - `finished` with a shown chat in an unfocused window stays silent: a gate-only test (the "seen" rule, FR-015, is not in `audible`);
  - once per key, and a new card key is new (`r:<request id>` keys);
  - dropped for `!on`, a hidden room, focused-and-shown, and a helper;
  - for `needs-you`, `error` and `limit`: focused and shown is silent, not focused but shown plays (Q4 a); for `finished`, a shown chat is silent with or without focus (`UNREAD.complete` `'seen'`, spec Changes 2026-12-01);
  - focused, another agent's event plays (Q4 a);
  - an agent with two pending requests has two keys and one batch sound;
  - an unknown kind gives nothing, and a source test finds the gate called only from `syncAttention` and `noteCompleted` (`app.js:4898`, `:3151`) (FR-016: no terminal bell, MCP sign-in, toast or lift-badge path).

  `test:` `test:soundgate`. **Mutants**: `arm`, `once`, `hidden`, `shown`, `helper`, `off`, `unknown-kind`. Who: junior. [FR-010..FR-016]
- [ ] T005 [P1] Throttle in the same gate: a 1.5 s batch played by priority (`error` > `needs-you` > `limit` > `finished`); a key that leaves the list leaves the batch; a 5 s cooldown; at most 6 plays in any 60 s; anything dropped is discarded, never queued; `dueIn()` and `take()` use the injected monotonic clock (the `MONO` pattern, `src/renderer/attention.js:10`). A `finished` entry is dropped at `take()` when `UNREAD.has(id)` is false by then (flag `unread(id)`). **Accept**: 15 agents changing state in 60 s give at most 6 plays, at least 5 s apart (SC-002); a finish read before `take()` plays nothing. `test:` `test:soundgate`. **Mutants**: `priority`, `stale`, `cooldown`, `cap`, `queue`, `finished-read`. Who: junior. [FR-031, FR-032, FR-070]
- [ ] T006 [P1] `src/renderer/sounds.js` (UMD, wired as T004), catalog part: the recipe format, `validateRecipe`, `recipeLength`, `resolve(settings, event)`, and the **Quiet** pack's four recipes (plan *Synthesis design*). **Accept**:
  - every recipe is valid and at most 1.5 s, and its worst-case simultaneous peak sum is at most 1.0 (`validateRecipe`; mutant `peak-sum-per-layer`);
  - the catalog in `sounds.js` is the only source of sounds: no theme, world or pack file elsewhere (FR-021, FR-061, FR-062);
  - `none`, an unknown id and an unknown pack resolve as FR-063 says;
  - a source test finds no audio file under `src/`, no `<audio` or `media-src` in `index.html`, and no `AudioContext` outside `sounds.js` (SC-004).

  `test:` `test:sounds`. **Mutants**: `long-recipe`, `click-attack`, `peak-over-1`, `peak-sum-per-layer`, `none-plays`. Who: junior. [FR-020..FR-024, FR-026, FR-061, FR-062, SC-004]
- [ ] T007 [P1] Player in `sounds.js`: `createPlayer({ Ctx, now, onState })`, following plan *Audio context lifecycle* 1-6:
  - lazy;
  - one context;
  - resume before each play, with a 500 ms timeout;
  - suspend 1 s after idle and on hidden;
  - one sound at a time for events; `preview(id, volume)` replaces the playing sound (stop with a 20 ms ramp, then start), ignoring cooldown, quiet hours and `on`;
  - `onState` reports `unavailable` after any failed play (constructor throw, rejected or timed-out resume) until the next successful play; the Settings "No sound device" line only after a constructor throw or two failed resumes in a row, and even then the next event after the cooldown tries again (at most once per 5 s) and a success clears both; `ATT.notificationOptions` reads `unavailable`, the gate does not;
  - never throws.

  Master gain plus compressor. **Accept**: all of it, with a fake `Ctx` that records calls and makes no sound. `test:` `test:sounds`. **Mutants**: `eager-context`, `no-resume`, `no-suspend`, `unavailable-never`, `stuck-unavailable`, `throws`, `preview-ignored-while-playing`. Who: senior. [FR-052, FR-053, FR-055]
- [ ] T008 [P1] Wiring in `src/renderer/app.js`:
  - `GATE.observe(doorItems(list), flags)` in `syncAttention` (`:4898`) beside `NOTIFIER.observe` (`:4905`);
  - `GATE.finished` on `'marked'` in `noteCompleted` (`:3156`);
  - the flags come from `ATT_ARMED` (`:4884`), `roomShown(roomOf(a))` (`:234`, `:210`), `document.hasFocus()` and `chatShownNow` (`:3142`);
  - a due timer like `attTimer` (`:4906`);
  - settings read in the `getSettings().then` at `:10949` (`APP_SETTINGS`, beside `NOTIFY=` for notifications);
  - the recording stub only when `SIM` (plan, the `__durbarSimUi` pattern `:10964`).

  **Accept**: sounds off gives nothing recorded and no context, and every existing check is unchanged (SC-001); an agent already waiting at load records nothing (FR-013); the scenario list of plan *Test plan* is recorded exactly; the `#srAnnounce` texts and the inbox count match a run with sounds off (FR-012, FR-040, FR-041). `sim:` `check-115-sounds` (`DURBAR_SIM=15`), with `SOUND_MUTANT` `arm`, `hidden`, `shown`, `off` (the pattern of `scripts/check-005-announce-error.js:8-25`). Who: junior. [FR-010..FR-015, FR-012, FR-040, FR-041, FR-072, SC-001]
- [ ] T009 [P1] Settings > **Sounds** section in `src/renderer/screens.js`, after *Notifications* (`:410-412`; that section is built only when `X.bridge.setNotifyNeedsMe&&X.isNotify`, so *Sounds* is built when `X.bridge.setSounds` exists, and its state is read through new `X.sounds`/`X.setSounds` entries in the exports object at `app.js:10869`), with the same parts:
  - the FR-050 note, with the FR-054 sentence (OS mute and Do Not Disturb are not read);
  - a *Play sounds* switch (`sw()`, `:95`);
  - a *Pack* select (only Quiet in P1);
  - a *Volume* select with 10 steps (Q8 a; changing it plays the **volume sample** once: the first non-*None* sound of the pack in event order, else the built-in quiet tone; it plays with sounds off, as a preview, FR-034);
  - one row per event with its sound's name and a *Play* button named "Play <sound>" (FR-034: it plays even when off, in quiet hours or in the cooldown);
  - a status line with `saveFailed` (`:997`) and the "No sound device found" text from `onState`.

  Add the handler beside `:1208`. **Accept**:
  - text is at least 10.5 px;
  - it fits both sizes;
  - it works from the keyboard only;
  - it is listed in the Settings nav (`settingsnav.js` reads the `<h3>`s; Settings search, spec 112, is not built: add "found by search" only if it lands first).

  `sim:` `shots-115-sounds` (1440x900 and 1280x800, light and dark theme, the unavailable line forced; the section also in the Retro arcade world and a Real office, which must look and behave the same), `check-settings-save.js` extended to `settings:setSounds`. Who: junior. [FR-030, FR-034, FR-041, FR-050, FR-054]
- [ ] T015 [P1] (part of P1, no flag: no build shows the *Sounds* section without it) The shared pure `audible(event, { on, soundId, quiet, roomShown, paused })` (stateless terms) lives in `soundgate.js` (T004) and is called by the gate and by `ATT.notificationOptions(body, ev, ctx)` in `src/renderer/attention.js`, used in `showAttention` (`app.js:4912`). `{ body, silent: true }` only when sounds are on, the event's sound is not None, it is not quiet hours, the folder and floor are shown (`roomShown`), the agent is not paused, **and the player is not `unavailable`** (a notification-only term, read in `ATT.notificationOptions`, never by the gate); `{ body }` otherwise. Notifications exist only for `needs-you`, `error` and `limit`; `finished` is sound-only (FR-035, Q7 as changed 2026-12-01). No read of the gate's batch or cooldown. Until P2's quiet hours exist, the quiet term is always false. Add a dated delta to spec 052's *Changes* for FR-059. **Accept**: the plan's *Silent rule table* (rows for off, none, quiet, hidden, paused, `unavailable`, played, batch, cooldown, cap, paused-then-unpaused, new-oldest-card); tests: after `unavailable`, the next successful play clears it; in the strict state, the next event after the cooldown tries again and clears it on success; a test asserting that Durbar never silences both channels except in the named rows (c) the cap, (d-i) paused then unpaused and (d-ii) a new oldest card or a card gaining its card, which pin their behaviour. The unfocused shown-chat `finished` case is a gate test (T004), not a notification test. `test:` `test:attention`, `test:soundgate`. **Mutants**: `always-silent`, `never-silent`, `silent-reads-gate`, `silent-in-quiet`, `silent-hidden`, `silent-paused`, `silent-when-unavailable`, `stuck-unavailable`, `gate-reads-unavailable`, `audible-drift`. Who: junior. [FR-035, Q7]
- [ ] T010 [P1] Docs for P1:
  - `docs/features.md` (off by default; an extra, never the only sign);
  - `docs/limits.md` with the `[KNOWN GAP]`s: at the 6-per-60-s cap an OS notification stays silent although Durbar plays nothing for it (up to six sounds were heard in the last minute); a notification can stay silent when the gate has seen the request but may not have played it: a paused agent that is unpaused (d-i), a new oldest card or a card-less wait gaining its card (d-ii); quiet hours silence Durbar's sounds only, the OS notification keeps its own behaviour; OS mute and Do Not Disturb are not read; how a sound sounds is untested; autoplay and background play are unchecked on macOS and Windows (T019);
  - the *What's new* line (Q1 a) is the fragment's optional `  Highlight:` line (spec 107 reads the release notes; there is no separate list);
  - a changelog fragment `changelog.d/115-sound-library.md` (`changelog.d/README.md`; not `CHANGELOG.md`; checked by `npm run changelog:check`);
  - spec tags.

  `test:` `npm run rules:check` and the docs-sync check. Who: junior. [FR-054, FR-071]

## P2: Japanese street pack, mapping editor, quiet hours

- [ ] T011 [P2] The **Japanese street** pack in `sounds.js`:
  - the eight recipes of plan *Synthesis design*: *piyo piyo*, *kakko*, *furin*, *rin*, *shishi-odoshi*, *hyoshigi*, *koto*, *uguisu*;
  - `pluckBuffer(n, rate, seed)` (pure Karplus-Strong, no worklet);
  - the pack mapping.

  **Accept**:
  - every recipe is valid (2.5 s for `long`);
  - `pluckBuffer` has the right length, no NaN, a peak of at most 1, decays, and gives the same output for the same seed;
  - the PR body carries the FR-025 recipe list and the reviewer's sentence.

  `test:` `test:sounds`. **Mutants**: `long-over`, `pluck-nan`, `pluck-unseeded`. Who: junior; reviewer checks FR-025. [FR-023..FR-025]
- [ ] T012 [P2] Per-event mapping editor in the *Sounds* section. Each event row gets a select of every sound plus *None* and a *Play* button; a row that differs from the pack says "changed from the pack". Switching pack after own changes asks through `askDialog` (`src/renderer/dialog.js:65`, unchanged): "Use the <pack> sounds? Your N changes go." (Q6 a). **Accept**:
  - only the changed event is stored, and the choices are the same after a page reload (US2);
  - choosing a sound in a row and pressing its *Play* is two actions, the driver counts them (SC-003);
  - *None* plays nothing (the FR-072 recording);
  - a cancelled switch changes nothing.

  `sim:` `shots-115-sounds` (editor at both sizes), `check-115-sounds` (a *None* event records nothing). `test:` `test:sounds` (`resolve` with own changes). **Mutant**: `switch-keeps-changes`. Who: junior. [FR-020, FR-023, FR-050, SC-003]
- [ ] T013 [P2] Quiet hours (Q9 a): `inQuiet(date, from, to)` in `soundgate.js`, used by the gate (preview exempt), plus a switch and two time selects (every 30 minutes, 48 options, `HH:MM`) in the section. **Accept**:
  - inside the window Durbar's own sounds do not play (previews do; the OS notification is untouched);
  - a window across midnight works;
  - `from === to` is never quiet.

  `test:` `test:soundgate`. **Mutants**: `midnight`, `equal-means-always`, `preview-blocked`. `sim:` `check-115-sounds` with `src/renderer/simclock.js` set inside the window. Times are `HH:MM`, the two selects step 30 minutes, `from === to` is never quiet (FR-033). Who: junior. [FR-033, FR-034]
- [ ] T014 [P2] Docs for P2 (the pack, the names with their Japanese words, quiet hours), changelog fragment (`changelog.d/`), spec tags. Who: junior. [FR-023, FR-033]

## P3: pointers

- [ ] T016 [P3] Dated pointers:
  - spec 070's *Changes*: FR-050's "the app has none" is now out of date; themes still carry no sound;
  - spec 068's *Changes*: the coffee break has the *Limit* sound through spec 115;
  - spec 092: FR-015 is unchanged and the badge never plays.

  Docs-sync. `test:` `npm run specs:check`. Who: junior. [spec Context table]

## P4: export and import (waits for spec 109's build)

- [ ] T017 [P4] Add `sounds` to 109 FR-013's allow-list (not a safety key, 109 FR-067). Export writes `soundSettingsToStore`; import passes `parseSoundSettings`. **Accept**:
  - a hostile file (`__proto__`, a 10,000-character id, volume 1e9, unknown events) is clamped or dropped;
  - import never turns sounds on without the box being ticked in 109's preview.

  `test:` 109's setup suite plus `test:soundsettings`. **Mutant**: `import-unvalidated`. Who: junior; reviewer-senior (import path). If 109 lands before P1, this goes into T002's PR. [FR-060]

## Real checks (no AI credits; a person listens; never in CI; `[KNOWN GAP]` until done)

- [ ] T018 `real:` (owner, needs P2) Ruben presses *Play* on each of the 12 sounds (Quiet 4, Japanese street 8) at 40%. He records yes, retune or drop per sound in the spec's *Changes*, with the date and the OS. A retune goes back to T011. About 5 minutes, 0 credits. [FR-071, SC-005]
- [ ] T019 `real:` (any owner with the device, needs P1, which includes T015) On Windows and macOS, and on Linux on a machine with a speaker:
  - the first event sound plays without a click in the window;
  - sounds play while the window is minimized;
  - with no output device, the line shows and nothing throws;
  - the OS notification is silent when FR-035's terms hold (see T021).

  Record each result in the spec. 0 credits. [FR-053, FR-055]
- [ ] T021 `real:` (needs P1; **waits for an owner OK**) On Windows and macOS, does Electron's HTML5 `Notification` with `silent: true` stay silent, and without it does it make the OS sound? Record each result in the spec. Until then it is a `[KNOWN GAP]`. 0 credits. [Q7]

## Converge

- [ ] T020 `/speckit.converge` after each phase. The spec text already has four events (Q2 (a), aligned 2026-11-21); converge keeps it so. Every FR is tagged `[IMPLEMENTED]`, `[KNOWN GAP]`, `test:`, `sim:` or `read:`. The specs-index status and note are current. *Changes* entries record each decision made while building. Check: `npm run specs:check`, `npm run specs:index -- --check`, `npm run specs:numbers`. Who: coordinator.
