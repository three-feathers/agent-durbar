# Implementation Plan: Sound library (spec 115)

**Branch**: `115-sound-library` | **Date**: 2026-11-21 | **Spec**: [spec.md](spec.md) | **Issue**: #1960

> **2026-12-01: reconciled with main at 540291f98.** About 1,200 commits landed since the first draft; every path and line below is re-read at that commit.
> - Still all new: no `AudioContext`, sound or pack code exists in `src/`; no `test:sound*`, `check-115-*` or `shots-115-*` name is taken in `package.json` or `scripts/ui-suite.js`.
> - Moved: `app.js` grew by about 120 lines in the attention block (`needsMe` `:4865`, `syncAttention` `:4898`, `noteCompleted` `:3151`, `ATT_ARMED` set `:10928`); `main.ts` `webPreferences` is `:1126`; `screens.js` Notifications is `:410`; `sim.ts` setter `:2983`.
> - Reuse found (FR-031): `ATT.createArrivals` (`attention.js:77`, spec 052 Your door) already does arming, once-per-key, paused-agent memory and the error retry throttle: the gate composes it instead of re-writing known keys (T004). `noteFailed` (`app.js:3161`) is the proven "enters error once" hook. Shared TS modules load in the page through `window.exports` (`index.html:199-210`), so the simulator no longer needs a copied `soundsettings:begin` block (T003).
> - Not there yet: spec 109 (setup export) and spec 112 (Settings search) are specified, not built (P4 still waits; "found by Settings search" is dropped from T009). CHANGELOG entries are now fragments in `changelog.d/` (T010, T014). `ATT_ARMED` arms 3 s after start.
> Q, FR and T numbers are unchanged.

## Summary

An optional, calm sound for four agent moments, made live in the main window with Web Audio from recipes kept as data. No audio files, no new dependency, no change to the page CSP. Off by default.

Q1..Q9 were decided on 2026-11-21, all option (a): Q1, Q2, Q4 and Q5 by the owner (Ruben), the rest by the coordinator under Ruben's delegation. **Q2 (a) merges *Finished* and *New reply***, so this plan has four events: `needs-you`, `finished`, `error` and `limit`. The spec says the same since the analyze pass of 2026-11-21. All references are to `115-sound-library` at `5aca5f142`, where `src/` was unchanged from `origin/main` `8eaf0ee68`; the line numbers below are those of `540291f98` (2026-12-01). They are a snapshot; each task re-reads them.

## Technical context

- **Language**: plain JS (UMD) in the renderer for the catalog, the gate and the player; TypeScript in `src/shared` and `src/main` for the settings value. No new runtime dependency.
- **Storage**: one optional key `sounds` in `AppSettings` (`durbar-settings.json`, written by `SettingsStore`). Only values that differ from the defaults are written, as with `notifyNeedsMe`.
- **Testing**: `scripts/test-*.ts` suites listed in `scripts/test-suites.txt`, with an injected clock and a fake `AudioContext` that records calls. There is one simulator driver with a recording player stub, plus screenshots at 1440x900 and 1280x800. **No test or CI job ever produces audio** (see *Keeping sound out of tests and CI*).
- **Platforms**: Windows, macOS and Linux run the same Web Audio code in Electron 44's Chromium. No OS sound API, no native module, no shell.
- **Constraints**:
  - constitution II: nothing touches adapters;
  - III: settings validated in main, own keys only;
  - IV: zero credits;
  - V: off by default, capped, never meaning by sound alone, 10.5 px;
  - VI: the same code everywhere;
  - VIII: `[KNOWN GAP]` for OS mute and Do Not Disturb, for how a sound sounds, and for autoplay on macOS and Windows until checked.

## Constitution check

| Principle | How this plan meets it |
|---|---|
| I Spec Kit | Spec (51932921a), clarify (5aca5f142), analyze (2026-11-21); this plan and `tasks.md` come before any `src/` change; each phase PR ticks its tasks and converges (T020). |
| II Adapters are plug-ins | Events come from the window's existing attention model; no adapter, capability or vendor type is touched. |
| III Safe by default | Off by default. The `sounds` value is checked in main (known event names, ids by pattern, numbers in range, own keys only, spec 109 FR-059 style). No text from an agent reaches the sound layer (only ids, kinds and booleans). Nothing is logged. |
| IV No AI credits | Simulator and Node only; the listening check (T018) costs no credits. |
| V Calm UI | Off by default; one sound at a time; 1.5 s batch, 5 s cooldown, 6 per minute; quiet hours; the shown chat is silent; floors that are off are silent; one Settings section, screenshots at both sizes. |
| VI Parity | Pure modules tested on all three CI runners; the player has one code path; T019 is the device check. |
| VII Quality gates | A `test:` or `sim:` line per task, mutants on the gating rules, docs and changelog per phase. |
| VIII Honest limits | The `[KNOWN GAP]`s above, written in `docs/limits.md` (T010). |

No violation; *Complexity tracking* is empty.

## Existing capability check (spec 021 FR-031)

| Need | Reused (path:line) | Change |
|---|---|---|
| Who needs you | `needsMe` (`src/renderer/app.js:4865`; now also true for an Autopilot run that ended, spec 099 FR-056, kind `w`, so it gives `needs-you`), `needsMeOrder` (`:4872`), `NEED_SINCE` (`:4866`) | none |
| Stable item keys and kinds | `attentionItems(list, withText)` (`app.js:4887`): `id\|kind\|card`, kinds `p q w e l c`; and `doorItems(list)` (`app.js:5043`): `{key, id, kind, card}` with one key per pending request id | none; the gate reads `doorItems(needsMeOrder())` (it has `kind` and `card`, which `createArrivals` needs) |
| One place that sees every change | `syncAttention(list)` (`app.js:4898`), called by `renderInboxBtn` (`app.js:4919`) and on window focus (`app.js:4916`); `doorSync` (`app.js:5054`) is the same shape for the Door panel | one call into the gate beside `NOTIFIER.observe` (`:4905`) (T008) |
| Startup arming | `ATT_ARMED` (`app.js:4884`, set at `:10928`, 3 s after start) | the gate takes the same flag |
| Batch and throttle pattern | `createNotifier` (`src/renderer/attention.js:45`): batch, `dueAt`/`take`, injected monotonic clock `MONO` (`:10`); `createArrivals` (`attention.js:77`): arming, once per key, paused agents, error retry throttle (`THROTTLE_MS`), returns `{fresh, startup, flips}` | `createSoundGate` follows `createNotifier` for the batch and composes its own `ATT.createArrivals()` for `fresh` (injected, so Node tests load `attention.js` too) |
| Due timer | `ATT.scheduleDue` (`attention.js:165`) and `attTimer` (`app.js:4906`) | the same for the gate |
| Finished, not seen | `noteCompleted` (`app.js:3151-3158`, called at `:8155` only for a turn that did not fail: FR-245 keeps an errored turn out), `UNREAD.complete` (`src/renderer/unread.js:20`) answering `'marked'` | one call into the gate on `'marked'` (`:3156`) (T008) |
| Chat on screen | `chatShownNow(id)` (`app.js:3142`), `DurbarUnread.isShown` (`unread.js:11`) | none |
| Hidden folder or floor off | `roomShown` (`app.js:234`), `roomOf` (`:210`) | none |
| Simulator replay | the guard at `app.js:3153` (`SIM&&!window.__durbarSimReplayed`) | none |
| Entering error once | `noteFailed` (`app.js:3161`), called at `:7209` only on the change into `error` (spec 005 FR-244) | none; the gate's `error` key (`id\|e\|`) is new on the same change, and `createArrivals` keeps an error retry loop to one event |
| Kind grouping for limit | `liftKind` (`app.js:6217`): spending limit and coffee break are both `limit` | the gate uses the same grouping |
| OS notification | `showAttention` (`app.js:4908`), `new Notification(n.title,{body:n.body})` (`app.js:4912`) | `silent` by FR-035's shared pure rule (T015, in P1) |
| Settings value | `AppSettings` (`src/shared/credits.ts:79`), `parseSettings` (`:157`), the `notifyNeedsMe` field (`:106`); an object-valued precedent: `mcpWarnLevels` (`credits.ts:130`, parsed in `parseSettings` by `parseWarnLevels`) and `updates` (`credits.ts:134`) | new optional `sounds` |
| Store | `SettingsStore` `notifyNeedsMe` getter and setter (`src/main/settings.ts:314-326`, `Saved<T>` at `:44`); object-valued pattern `mcpWarnLevels` / `setMcpWarnLevels` (`settings.ts:162-172`, answers `{ ok, levels }`) | `sounds` getter (a copy, never the stored object, issue 2066) and `setSounds` |
| IPC | `setting()` helper (`src/main/ipc/settings.ts:26`), `settings:setNotifyNeedsMe` (`:42`), `settings:setMcpWarnLevels` (the object-valued handler), `settings:get` (`:23`, add `sounds`); preload (`src/preload/preload.ts:73`); bridge type (`src/shared/api.ts:1143`), `AppSettings` mirror (`api.ts:252`) | `settings:setSounds` |
| Simulator | setter `sim.ts:2983`, demo default `sim.ts:2841`, `getSettings` (`sim.ts:2975`); **no copied block needed**: the simulator's `setMcpWarnLevels` (`sim.ts:2824-2829`) calls the shared rule through `window.exports.parseWarnLevels`, and `index.html:210` loads `../shared/mcpcost.js` for it | `sim.ts` calls `window.exports.parseSoundSettings` the same way; `index.html` gets `<script src="../shared/soundsettings.js">` (read at call time, like `mcpcost.js`); the copied-block pattern (`docs/agent-notes.md:67`) is the fallback only |
| Settings screen | `paintSettings` (`src/renderer/screens.js:366`), *Notifications* section (`:410-412`, shown when `X.bridge.setNotifyNeedsMe&&X.isNotify`) and handler (`:1208-1213`), `sw()` (`:95`), select row (`:406-408`, chat links), `saveFailed` (`:997`); `X.isNotify`/`X.setNotify` are in the exports object at `app.js:10869`; section list `settingsnav.js` reads the `<h3>`s (Settings search, spec 112, is **not built**) | new *Sounds* section after *Notifications* |
| Confirmation | `askDialog` (`src/renderer/dialog.js:65`, unchanged) | pack switch confirmation (Q6, T012) |
| Renderer module wiring | `scripts/copy-assets.js:9` list, `<script>` tags (`src/renderer/index.html:163` `attention.js`, `:172` `unread.js`, `app.js` at `:205`); shared modules: `../shared/*.js` tags `:199-210` | `soundgate.js`, `sounds.js` added before `app.js`; `soundsettings.js` among the shared tags |
| Simulator clock | `src/renderer/simclock.js` (`pinClock`, `?simclock=<ms>`, `DURBAR_SIM_CLOCK`) | quiet-hours driver (T013) |
| Mutant pattern for drivers | `scripts/check-005-announce-error.js:8-25` (`ANNOUNCE_ERR_MUTANT`, each mutant fails at its own label; it also patches `noteFailed`) | `SOUND_MUTANT` in the T008 driver |
| Settings save driver | `scripts/check-settings-save.js` (registered at `scripts/ui-suite.js:57`; `failing('setNotifyNeedsMe', ...)` at `:50`) | covers `settings:setSounds` (T009) |
| Synthesis prior art | `docs/site/talk/level-up-architect/assets/talk.js:59-99` (checked present) (spec 050: `tone`, `noise`, master gain, `resume()`) | pattern only; the site file is not imported |
| Setup export (spec 109, **not built**) | 109 FR-013 allow-list (`specs/109-setup-export-import/spec.md:146`; status `specified`, nothing built at 540291f98) | `sounds` added (P4) |

## Module layout

| File | Kind | Content |
|---|---|---|
| `src/shared/soundsettings.ts` | pure TS, erasable (loadable by plain Node, `docs/agent-notes.md:10`); **no imports** and CommonJS-safe, so it also loads in the page as `../shared/soundsettings.js` through `window.exports` (the `mcpcost.js` pattern); its exported names must not clash with another shared module's (`exports-shim.js:4`, `test:braindraw`) | `SOUND_EVENTS` (`needs-you`, `finished`, `error`, `limit`); `SOUND_DEFAULTS` (`on: false`, `pack: 'quiet'`, `volume: 40`, `events: {}`, `quiet: { on: false, from: '22:00', to: '08:00' }`); `parseSoundSettings(v)`, which returns a fresh object with known keys only (FR-063 clamps and drops); `soundSettingsToStore(v)`, which returns only the non-default fields, or `undefined` |
| `src/renderer/soundgate.js` | pure UMD, no DOM, no timers | `createSoundGate({ now, arrivals })`; `audible(event, { on, soundId, quiet, roomShown, paused })` (pure, FR-035: stateless terms, the one function the gate and `ATT.notificationOptions` both call); `ATT.notificationOptions` adds the notification-only term `unavailable` (from the player's `onState`) and the gate never reads it (`arrivals` = `ATT.createArrivals()`) with `observe(items, flags)`, `finished(id, flags)`, `dueIn()`, `take()`, `played()`; `kindToEvent(kind)`; `inQuiet(date, from, to)` (P2) |
| `src/renderer/sounds.js` | UMD: pure catalog and validator, plus a thin player | `PACKS`, `SOUNDS` (recipes as data), `validateRecipe(r)`, `recipeLength(r)`, `resolve(settings, event)` (gives a sound id or `null`), `pluckBuffer(n, rate, seed)` (pure Karplus-Strong samples, P2); `createPlayer({ Ctx, now, onState })` with `play(id, volume)`, `preview(id, volume)`, `state()` (`idle`, `playing` or `unavailable`) and `close()`; the player is the only code that touches `AudioContext` |

`app.js` gets only wiring: the gate instance, the calls from `syncAttention` and `noteCompleted`, the due timer, the settings read in the `getSettings().then` at `app.js:10949`, and a driver-only recording stub. `screens.js` gets the section.

## Synthesis design (FR-022..FR-026)

**A recipe is data**: `{ id, name, layers: [...], gap?, repeat? }`. Each layer is one of:

- `{ type: 'osc', wave: 'sine'|'triangle'|'square', f, f2?, glide?, start, dur, attack, decay, peak, detune? }`;
- `{ type: 'noise', band: { f, q }, start, dur, attack, decay, peak }`;
- `{ type: 'pluck', f, start, dur, peak }` (a buffer from `pluckBuffer`).

Envelopes are linear attack then exponential decay to silence, using `setValueAtTime`, `linearRampToValueAtTime` and `exponentialRampToValueAtTime` to 0.0001. Every layer goes to one master `GainNode` (the volume), then a `DynamicsCompressorNode` used as a soft limiter (threshold -12 dB, ratio 12), then the destination. Noise is one short white-noise `AudioBuffer`, generated once per context and reused.

**`validateRecipe` rules** (pure; tested on every built-in recipe):

- every number is finite and positive where it must be;
- `attack` is at least 0.005 s;
- the **worst-case simultaneous sum of peaks** is at most 1.0: for each instant in the recipe, add the peak of every layer whose span (its `start` plus repeats and gaps, to `start + dur`, tails included) covers it, and take the largest sum. *Furin*'s overlapping strikes and *piyo piyo*'s repeats are counted. The limiter below stays only as a safety net;
- the total length (`recipeLength`, which counts repeats and gaps) is at most 1.5 s, or 2.5 s for ids marked `long` (*rin*, *furin*);
- frequencies are 40 Hz to 8 kHz;
- at most 8 layers;
- the id matches `[a-z0-9-]{1,32}`;
- own keys only.

**Quiet pack (P1)**: soft sine and triangle tones only.

| Event | Sound |
|---|---|
| Needs you | two notes up, about 660 then 880 Hz, 120 ms each |
| Finished | one round note, about 523 Hz triangle with a 0.6 s decay |
| Error | two notes down, about 440 then 330 Hz |
| Limit | three short low notes, about 392 Hz, 80 ms apart |

**Japanese street pack (P2).** Approximations written for this spec; the plan gives starting values and T011 tunes them by ear.

| Sound | Recipe outline |
|---|---|
| *Piyo piyo* (crosswalk bird) | two sine chirps, each `f` 3,000 -> `f2` 2,200 Hz over 90 ms, a 60 ms gap, the pair repeated once |
| *Kakko* (crosswalk cuckoo) | triangle at about 1,000 Hz for 150 ms, then about 800 Hz (a major third lower) for 200 ms |
| *Furin* (wind chime) | sine partials at about 2,000 Hz x 1, 2.76, 5.4 with peaks 0.25/0.12/0.06 (0.43 per strike, so the two overlapping strikes sum to 0.86 at most, under the 1.0 rule), detune +-8 cents random per strike, two strikes 300 ms apart (`long`) |
| *Rin* (temple bowl) | sine at about 600 Hz plus partials x 2.7 and x 5.1; two partials 1.5 Hz apart so they beat slowly; decay 2.3 s (`long`) |
| *Shishi-odoshi* (bamboo knock) | noise band-pass 1,000 Hz Q 4 for 60 ms, plus a sine at 150 Hz for 80 ms with a fast decay |
| *Hyoshigi* (wooden clappers) | two noise clicks, band-pass 2,500 Hz Q 6, 25 ms each, 150 ms apart |
| *Koto* pluck | `pluck` layer, about 392 Hz (a note of the *hirajoshi* scale), 1 s, with a 2% low-pass damping in the loop |
| *Uguisu* (bush warbler) | sine held at 1,800 Hz for 400 ms rising to 2,100, a 100 ms gap, then a quick phrase 2,600 -> 2,000 -> 2,400 Hz, 3 x 80 ms; the whole sound is under 1.5 s |

Japanese pack mapping:

| Event | Sound |
|---|---|
| Needs you | *piyo piyo* |
| Finished | *koto* |
| Error | *hyoshigi* |
| Limit | *shishi-odoshi* |

*Kakko*, *rin*, *furin* and *uguisu* can be picked for any event.

**`pluckBuffer(n, rate, seed)`** fills a `Float32Array` with the Karplus-Strong algorithm. It is seeded noise, so the result is the same for the same inputs and can be tested. The player wraps the samples in an `AudioBuffer`. No `AudioWorklet` and no `ScriptProcessorNode`.

**Review rule (FR-025), in every PR that adds or changes a recipe.** The PR body lists each recipe and says it was written from the descriptions above. A reviewer confirms that no recipe is, or follows, a known melody: no station departure melody, train or shop door chime, game sound or brand jingle, and no sequence of more than three pitched notes taken from one. A recipe with more than three pitched notes needs a one-line note in `sounds.js` saying where its shape comes from (an animal call, a physical object). The source test in T006 refuses any audio file, `<audio>` element or `media-src`.

## Audio context lifecycle (FR-052, FR-053, FR-055)

1. **Lazy**: no `AudioContext` exists until the first `play` (an event or a *Play* button). Sounds off means no context, ever.
2. **One per window**, reused; `close()` only on page unload.
3. **Before each play**: if `state === 'suspended'`, call `resume()` and wait for it, with a 500 ms timeout. A rejected or timed-out `resume` marks the sound as not played. That counts towards *unavailable* (step 6), and the gate's cooldown still starts, so a dead device is not retried in a burst.
4. **Suspended when idle**: 1 s after the last sound ends, the player calls `suspend()`. It also suspends at once on `visibilitychange` to hidden when nothing is playing. A hidden window does not keep the audio thread running, but **an event while hidden still plays**: step 3 resumes the context. Playing while the window is in the background is the main use (Q4 (a)), so "suspend when hidden" never means "silent when hidden".
5. **One at a time**: while `state() === 'playing'`, `play(id, volume)` of an event returns `false` and does nothing. The gate (FR-031) already avoids this; the player double-checks. **A preview replaces it**: `preview(id, volume)` (the *Play* buttons and the volume sample) stops the playing sound (ramp to 0.0001 over 20 ms, no click) and starts its own; it ignores the cooldown, quiet hours and `on`.
6. **Failed plays and no device**: the player reports `unavailable` through `onState` after **any** failed play (a rejected or timed-out single `resume`, or a failed construction) and until the next successful play; `ATT.notificationOptions` reads it (the gate does not), so the OS notification is not silenced while Durbar cannot play. The Settings line "No sound device found. Sounds are off for now." is shown only for the stricter state below. A successful play clears `unavailable`. **No device (strict)**: if `new Ctx()` throws, or two `resume` calls in a row fail, `onState` tells the Settings section to show "No sound device found. Sounds are off for now." The strict state does **not** stop attempts: the next event after the cooldown (at most one try per 5 s window) tries again with one new context, and a success clears the state and the line; a *Play* press tries at once. Each failure is counted only in memory; nothing is logged.
7. **Autoplay**: the main window's `webPreferences` set no `autoplayPolicy` (`src/main/main.ts:1126-1132`), so Electron's default allows audio without a user gesture (`read:` Electron docs). T019 checks this on devices. If a platform still needs a gesture, the first event sound may be lost until the person clicks once; that becomes a `[KNOWN GAP]` line, not a workaround. The session browser's `autoplayPolicy: 'user-gesture-required'` (`src/main/hardening.ts:83`, unchanged) is for views and stays as it is.

## Gate rules (FR-010..FR-016, FR-030..FR-034)

`observe(items, f)` takes `doorItems(needsMeOrder())` (`{key, id, kind, card}`) and `f = { armed, on, focused, shownId(id), roomShown(id), quiet, unread(id) }` (`unread` = `UNREAD.has`). `finished(id, f)` is called on `'marked'`; `UNREAD.complete` already answers `'seen'` (no call) for a shown chat **with or without window focus**, because `DurbarUnread.isShown` has no focus test (`unread.js:11`); this narrows Q4 (a) for `finished` only (spec Changes 2026-12-01).

- **Kind to event**: `p`, `q` and `w` give `needs-you` (every item of the attention list, an ended Autopilot run included, one rule); `e` gives `error`; `l` and `c` give `limit`. An unknown kind gives nothing.
- **Known keys** come from `ATT.createArrivals().observe(items, { armed, isPaused })` (`fresh`): before `armed` keys are only remembered (FR-013), a key seen again never plays (FR-011), a paused agent's card is not new when it comes back, and an error loop opens once per `THROTTLE_MS`. The gate then filters `fresh` with the drops below.
- **Dropped at once** (remembered, never played): `!on`; `!roomShown(id)` (FR-014); a paused agent (`a.paused`, FR-035; one `audible` term with `roomShown`); for `needs-you`, `error` and `limit` only, `focused && shownId(id)` (FR-015); an item with a `parent` (Q3: `needsMe` already excludes them, and the gate re-checks).
- **Batch**: the first new event opens a 1.5 s batch. A key that leaves the list leaves the batch. A `finished` entry is dropped at `take()` when `unread(id)` is false by then (read meanwhile). At `take()`, the batch's highest event plays, in the order `error`, `needs-you`, `limit`, `finished`, and the rest are discarded, not queued (FR-031, FR-032).
- **Cooldown**: 5 s after a play attempt, failed or not (so a strict-state retry happens at most once per 5 s); at most 6 **successful** plays in any 60 s (a sliding window of the times of plays that sounded; a failed attempt does not count toward the cap, so a device plugged in after failures is not blocked by them). An event that arrives in the cooldown is discarded.
- **Quiet hours** (P2): `inQuiet(new Date(), from, to)`. `from === to` means never quiet. A window that crosses midnight is handled. Times are `HH:MM`, 24 h, local.
- **Preview** (FR-034) never goes through the gate. The **volume sample** (FR-030) is a preview of `resolve`'s first non-`none` sound in event order (`needs-you`, `finished`, `error`, `limit`), else the fixed built-in tone `quiet-needs-you` of the Quiet pack's recipe; it plays with sounds off.

## Keeping sound out of tests and CI

- Unit tests load `sounds.js` and `soundgate.js` in Node. The catalog, the validator, `resolve`, `pluckBuffer` and the gate are pure. The player is tested only with a **fake `Ctx`** that records node creation, parameter ramps, `resume` and `suspend`; it never makes sound.
- Drivers (`DURBAR_SIM`, Electron under `xvfb-run` on Linux CI; registered in `scripts/ui-suite.js` `DRIVERS`) set `window.__durbarSoundRec` before `app.js` runs. The player factory then returns a **recording stub** that pushes `{ event, soundId, at }` and creates no `AudioContext`. The stub is installed only when `SIM` is true (the `__durbarSimUi` pattern, `app.js:10964`), and a source test checks that the real page has no other way to install it.
- Screenshot drivers leave sounds off (the default) or use the stub.
- **What no test proves**: how anything sounds, and that audio reaches a speaker. That is T018 (owner, by ear) and T019 (devices).

## Data flow

1. Agent state changes -> `renderInboxBtn` -> `syncAttention(list)` -> `NOTIFIER.observe(...)` (unchanged) and `GATE.observe(doorItems(list), flags())`. Then the gate's due timer is set if needed.
2. A turn ends unseen -> `noteCompleted` -> `UNREAD.complete === 'marked'` -> `GATE.finished(a.id, flags())`.
3. Timer -> `GATE.take()` -> `{ event }` or `null` -> `SOUNDS.resolve(settings, event)` -> sound id or `null` -> `PLAYER.play(id, volume)`.
4. Settings -> `settings:setSounds` -> main validates (`parseSoundSettings`) and stores (`soundSettingsToStore`) -> the answer `{ ok, sounds }` -> the window updates its copy (no restart).

## Dependencies

- P1 needs nothing new.
- P2 needs P1.
- T015 (the silent rule) is part of P1, no flag: it needs the shared pure function of T004 and the catalog of T006. P3 is only T016 (pointers) and needs P1.
- P4 needs spec 109's build. If 109 lands first, T017 is part of P1's T002 PR instead (109 FR-013's "a test fails when `AppSettings` gains a key" forces it).

## Phases (one small PR per phase; Refs #1960 until the last)

| Phase | Tasks | Content | Risk / who | Waits for |
|---|---|---|---|---|
| P1 | T002..T010, T015 | `sounds` settings key (off), IPC, simulator; gate (events, arming, hiding, focus, batch, cooldown); Quiet pack recipes and validator; player with fake-context tests; app wiring and driver; Settings section with *Play* buttons; docs | Medium: senior for T002, T003, T007; junior for the rest; reviewer per author | spec, plan and tasks committed |
| P2 | T011..T014 | Japanese street pack recipes and `pluckBuffer`; per-event mapping editor and pack switch confirmation; quiet hours; docs | Low: junior; T011 has the FR-025 review | P1 |
| P3 | T016 | pointers in specs 052, 068 and 070 | Low: junior | P1 |
| P4 | T017 | `sounds` in 109's allow-list, export and import validated by `parseSoundSettings` | Low-medium: junior; reviewer-senior because it is an import path | spec 109 built |
| Owner | T018 | listening check | Ruben, by ear, no credits | P2 |
| Devices | T019, T021 | autoplay, background play, no-device and `silent` checks on Windows and macOS (T021 waits for an owner OK) | any owner with the device, no credits | P1 |
| Converge | T020 | spec text to four events, tags, index | coordinator | each phase |


## Test plan (zero AI credits, no audio)

- `test:soundsettings` (T002, T003): defaults; `parseSoundSettings` on `null`, arrays, `__proto__`, `constructor`, unknown events, ids with spaces, upper case or more than 32 characters, volume `-1`, `101`, `NaN` and `"40"`, times `24:00`, `9:5` and `aa:bb`; `soundSettingsToStore` writes nothing for defaults; `settings:setSounds` round trip through the `setting()` helper; the simulator block equals the shared code. **Mutants**: a default written; an inherited key accepted; volume not clamped; an unknown event kept.
- `test:soundgate` (T004, T005, T013): a failed attempt starts the cooldown but not the cap (six failed attempts, then a success, then five more successes in the same 60 s all play; mutants `failed-counts-cap`, `failed-skips-cooldown`); arming; once per key; a new card key plays again; hidden room; focused and shown (silent for `needs-you`, `error`, `limit`); not focused and shown (those play; `finished` stays silent because `'seen'` has no focus test); two requests of one agent (two keys, one sound); `finished` read before `take()` (dropped); a paused agent (dropped, remembered); `audible` as a table (see *Silent rule table*); helper; off; batch priority; a key that leaves the batch; cooldown; 6 per 60 s with 15 agents; discarded, not queued; quiet hours (inside, outside, across midnight, `from === to`). Each rule has a named mutant: `arm`, `once`, `hidden`, `shown`, `helper`, `off`, `priority`, `stale`, `cooldown`, `cap`, `queue`, `midnight`, `finished-read`, `audible-drift` (the gate keeps its own copy of the rule), `paused-plays`, `hidden-plays`. Each mutant fails at its own label.
- `test:sounds` (T006, T007, T011): every built-in recipe passes `validateRecipe` and fits its length; `resolve` with `none`, an unknown id and an unknown pack (FR-063); `pluckBuffer` (length, no NaN, peak at most 1, decays, the same output for the same seed); player with a fake `Ctx`: no context before the first play; one context for many plays; `resume` before play; `suspend` after idle and on hidden; `unavailable` after any failed play, cleared by the next successful play; in the strict state (constructor throws or `resume` rejects twice) the next event after the cooldown tries again and clears it on success, at most once per 5 s; no throw; `play` while playing returns false; `preview` while playing stops it and plays (one sound at the end); the volume sample falls back to the built-in tone when every event is `none`; `validateRecipe` refuses a recipe whose simultaneous peaks sum above 1.0 (a doubled *furin* strike, a *piyo piyo* with repeats at 0.6). Source test: no `.mp3`, `.wav`, `.ogg`, `.m4a` or `.flac` under `src/`; no `<audio` and no `media-src` in `src/renderer/index.html`; no `AudioContext` outside `sounds.js`. **Mutants**: a recipe over the length; an attack under 5 ms; a context made eagerly; `unavailable` never set; `peak-sum-per-layer` (only a single layer's peak checked); `preview-ignored-while-playing`.
- `sim: check-115-sounds` (T008): `DURBAR_SIM=15`, recording stub; sounds turned on; an agent already waiting when the page loads (nothing recorded for it); then a permission, a question, an error, a spending limit, a finish with the chat shown and focused, a finish with the chat closed, an agent on a floor that is off, and five finishes within 1 s. The driver checks the recorded list exactly, in the default office, in the **Retro arcade** world and in a **Real office** (the same list in each, FR-055), and that the `#srAnnounce` texts and the inbox count are the same as in a run with sounds off (FR-012, FR-040, FR-041). Run with sounds off: an empty list and no audio context. `SOUND_MUTANT` (`arm`, `hidden`, `shown`, `off`), each failing at its own label.
- `sim: shots-115-sounds` (T009, T012, T013): the *Sounds* section at 1440x900 and 1280x800, in the Retro arcade world and a Real office as well (world-independent), in a light and a dark theme, with the "No sound device found" line forced; keyboard only (Tab, Space on the switch, Enter on *Play*); the section is listed in the Settings nav (`settingsnav.js`; Settings search, spec 112, is not built).
- `test:attention` (T015, `package.json:46`): `ATT.notificationOptions(body, ev, ctx)` calls the shared `audible`; it applies to `needs-you`, `error` and `limit` only (main has no notification for `finished`). **Silent rule table** (a pure table test; each row is `audible` and the channels that sound): sounds off (OS sound only); event's sound None (OS only); quiet hours (OS only); folder hidden or floor off, `!roomShown` (OS only: the gate plays nothing); paused agent (OS only); player `unavailable` (context not created, two failed resumes, or one failed or timed-out resume: OS only); all terms hold and the gate plays (Durbar sound only); all terms hold and the batch merges it into a higher event (Durbar sound heard within 1.5 s, notification silent); all terms hold and the 5 s cooldown drops it (a Durbar sound played within 5 s, silent); **6-per-60-s cap** (limit (c): silent, no Durbar sound for this event, up to six heard in the minute; the row pins it); **paused then unpaused** (limit (d-i): the notifier re-notifies the same card, the gate's key is known and `paused` is false, so the notification is silent; the gate may never have played it; the row pins it); **new oldest card or a card-less wait gaining its card** (limit (d-ii): a new notifier key the gate saw and may have cooldown-dropped; silent; the row pins it). Quiet hours silence Durbar's sounds only: the quiet row's notification is not silent, so the OS keeps its own behaviour. **Check: Durbar never silences both channels except in rows (c), (d-i) and (d-ii)** (a test over the table asserting this, so a new row that is silent in both fails it). **Mutants**: `stuck-unavailable` (the next successful play does not clear it), `gate-reads-unavailable` (the gate skips its attempt while `unavailable`); always silent; never silent; `silent-reads-gate` (the notification reads the gate's batch or cooldown); `silent-in-quiet`; `silent-hidden` (`roomShown` term dropped); `silent-paused` (`paused` term dropped), `silent-when-unavailable` (the `unavailable` term dropped). The unfocused shown-chat `finished` case is a gate-only test in `test:soundgate`.

## Real checks (separate; no AI credits; a person must listen)

- **T018** (owner, `real:`): Ruben turns on each pack and presses *Play* on each of the 12 sounds at 40% volume. He records yes, retune or drop per sound in the spec's *Changes*, with the date and the OS. A sound marked retune goes back to T011; a drop leaves the catalog. No credits; about 5 minutes.
- **T019** (`real:`, devices): on Windows and macOS, and on Linux on a machine with a speaker:
  - the first event sound plays without a click in the window;
  - sounds play while the window is minimized;
  - a machine with no output device, or with the output disabled, shows the line and does not throw;
  - the OS notification is silent when FR-035's terms hold, and keeps its own sound otherwise (T015, T021).

  Until then these are `[KNOWN GAP]`.

## Complexity tracking

None.

## Risks

- **The sounds may not sound right**: synthesis is an approximation. T018 is the only judge. A rejected sound is retuned (Q5 (a)), not replaced by a file.
- **Autoplay and background play** on macOS and Windows are `read:` only until T019.
- **Suspend and resume latency**: resuming may add a short delay or cut the attack on some systems. The 500 ms timeout keeps it bounded. Not measured.
- **OS mute and Do Not Disturb cannot be read**: `[KNOWN GAP]` (FR-054).
- **Protected melodies**: the FR-025 review is a human rule; a test only stops files.
- **Double sound**: the silent rule (T015) is part of P1, no flag: no build shows the *Sounds* section without it. Whether Electron's HTML5 `Notification` honours `silent` on Windows and macOS is `read:` only: `[KNOWN GAP]` until T021.
- **Spec 109 order**: if 109 lands first, its key-classification test forces T017 into P1.
