# Implementation Plan: Real office mode (spec 097)

**Branch**: `097-real-office` (spec) | **Date**: 2026-10-31 | **Spec**: [spec.md](spec.md)

## Summary

A second renderer for the office. It reads the same model as flat, lays it out with a pure engine ported from the B2 mockup (`b2.js`), draws realistic raster people, desks, monitors and lobby fixtures from a shipped, lazy-loaded WebP pack, and adds a CSS light layer driven by status. Phase P1 is the static scene with real art and the lights; P2 adds live screens and motion; P3 adds My characters (spec 096) and issue #692's manual lighting. Flat stays the default and is not touched.

## Technical Context

- **Language**: plain JS in the renderer (`src/renderer/*.js`, no bundler, like `places.js`, `crew.js`), TypeScript for pure shared logic that tests import (`src/shared/realoffice-layout.ts`, `src/shared/lights.ts`), compiled to the renderer as the other shared modules are (`exports-shim.js` pattern).
- **Dependencies**: none new.
- **Storage**: renderer `localStorage` only (`durbar.officeview`, `durbar.realpeople`, P3 `durbar.lighting`).
- **Testing**: `scripts/test-realoffice-layout.ts`, `scripts/test-lights.ts`, `scripts/test-realoffice-assets.ts` (node); `scripts/check-office-overlap.js` Real office variant and `scripts/shots-docs.js` drivers (Electron, simulator, xvfb on CI).
- **Performance**: layout under 5 ms for 40 agents; repaint only on model change or resize (one per animation frame); screens at most every 2 s; animations CSS only.
- **Constraints**: 10.5 px floor, 15 agents at 1440x900 and 1280x800, CSP unchanged in P1-P2, no blur, reduced motion and Serious mode.

## Architecture

```
officeModel(), agents, VISITS, status labels   (app.js, unchanged)
            │
            ├─ flat: renderOffice()             (unchanged)
            └─ real: DurbarRealOffice.render(model, viewport)
                   ├─ realLayout()        pure: rows, zones, desks, lobby, screens   (src/shared/realoffice-layout.ts)
                   ├─ lightFor()          pure: status + flags → lamp/glow/call/motion (src/shared/lights.ts)
                   ├─ pickPerson()        session → p01..p15 (crew pick pattern)
                   ├─ draw                DOM: absolutely placed <img>, <button> plates, screens (src/renderer/realoffice.js)
                   ├─ screens             lines from the live readout source, masked (DurbarSafeText), textContent
                   └─ lights layer        CSS classes + custom properties (src/renderer/realoffice.css)
```

- **Mode switch** (`app.js`): `renderAll` checks `officeView()` (reads `durbar.officeview`); `real` calls `DurbarRealOffice.render` in place of `renderOffice`; the List view is unaffected. The first switch to `real` injects `realoffice.js` and `realoffice.css` (`<script>`/`<link>` from `'self'`) and awaits `people.json`. `walkers` (`syncWalkers`) are not used in Real office.
- **Settings** (`screens.js` `signsRow()`): a third button `data-officelayout="real"`; the handler reuses `setSignsOn`'s confirmation when leaving cabins (FR-004), then sets `durbar.officeview`.
- **As built in P1 (2026-10-31)**: the search is over splits of the folders into groups, not orders (spec *Changes*); `people.json` ships as `realoffice/art/people.js` (no `connect-src` in the CSP); the compiled shared modules are page scripts, so their private names carry a prefix (`ro*`, `lightOwn`); the lobby widths come from the pure `lobbyWidths` (owner 2026-10-31 09:03); the WebP chunk walker moved to `scripts/webpinfo.ts`, shared by both asset tests.
- **Layout engine** (`realLayout`): a port of `b2.js` `render`, `rowGeom`, `zone`, `station` and `lobby` geometry into a pure function returning rectangles. Changes from the mockup: the `u` floor and cap (FR-012), fixtures scaled whole (FR-023), the order search capped past 7 folders (FR-011), plate height per row maximum over possible states (FR-015), lobby crowding and plate-only slots (FR-025), zoom placement as its own pure function `zoomRect(target, avoid[], viewport)` (FR-034).
- **Drawing**: one container, absolutely placed children keyed by agent id; a re-render updates positions and classes in place (no `innerHTML` rebuild of screens, so the zoom and focus survive). Plates are `<button>`s with accessible names (FR-090).
- **Screens**: lines come from the same per-agent readout buffer `liveact.js` keeps for the desk readout, after `DurbarSafeText` masking (FR-030); `realoffice.js` keeps the last 24 lines per agent, strips ANSI, cuts to 200 characters and sets `textContent` per line. No Markdown, no links.
- **As built in P2 (2026-10-31)**: the lines live in `liveact.js` (`screen(id)`, `block`), beside the readout, not in `realoffice.js`; text in the chrome layer over the glass; repaints are per screen and dirty-driven, with no idle timer; two frames are stacked pictures with inverse stepped opacity on one clock per desk; a desk scrolled away or wholly under the zoom pauses (`.ro-off`). Rules from the budgets delta: FR-180, FR-181, FR-182.
- **Lights**: `lightFor` gives `{lamp: 'warm'|'bright'|'on'|'low'|'off', glow: 'on'|'breathe'|'red'|'low'|'off', call: 'amber'|'red'|'orange'|'green-once'|null, motion: 'pulse'|'breathe'|null}`; the renderer maps it to classes on the desk's light layer (`.lamp`, `.glow`, `.call`) drawn between the art and the chrome (z-order: floor and fixtures < people and desks < lights < screens text, plates, signs, chips). The room ambient is one overlay on the art container with opacity from the active share (FR-043). Fixture lights are classes on the fixture from visits.
- **Provenance limit**: re-encoding strips the generator's C2PA manifest, so `ASSETS.md` is the only provenance (FR-069, known limit).
- **Characters (Q6, answered in part 2026-10-31)**: D3 is reversed; `crew.js` `realOfficeSet(choice)` is the seam that picks the character set and scene for Real office (FR-084); today every choice draws the Office people, and a crew adds FR-083's Settings note. How the scene adapts to the crews' own art waits for a proposal.
- **Art pack**: `src/renderer/realoffice/art/` (WebP + `people.json` + `ASSETS.md`), copied by `scripts/copy-assets.js` (add the folder to its list). The build PR converts the mockup files: fixtures from PNG to WebP, re-cropped to a common floor line; persons re-encoded at 0.80 with metadata stripped (reuse `stripChunks`/chunk walker from `scripts/test-crew-assets.ts`, or 096's `webpcheck.ts` if merged first).
- **P3 My characters**: 096's `STYLE_PRESETS` gets `real-office-front-v1`; 096's encoder computes the seat metadata; `pickPerson` consults 096's pins and the Characters setting `mine`.
- **P3 Lighting**: room menu and desk menu items (reuse the existing room menu and desk context menu builders), `durbar.lighting` read and pruned in a pure helper `cleanLighting()` in `src/shared/lights.ts`.

## Code paths reused (spec 021 FR-031; do not add parallel versions)

- Model, sort and visits: `officeModel`, `prio`, `VISITS`, `places.js` (`pin`, `at`).
- Masking: `DurbarSafeText`, `redact.ts` functions, `LIVE_MASK`, main's `maskMcpEvent`.
- Settings row and confirmation: `signsRow()`, `setSignsOn`.
- Person pick: the crew's least-used pick (`pickCharacter`, `assignCrew`, `pruneCrew`) pattern, in a new store key.
- Asset checks: `scripts/test-crew-assets.ts` chunk walker.
- Overlap check: `scripts/check-office-overlap.js` (a mode flag, not a copy); screenshot drivers: `scripts/shots-docs.js`.
- Forced colours: the existing `forced-colors` rules in `styles.css`.

## Risks and how the plan answers them

| Risk | Answer |
|---|---|
| 10 MB of art slows start or memory in flat mode | Lazy load only in Real office (FR-061); SC-004 driver asserts no request in flat |
| Faces too small at 15 agents | `u` floor, score favouring larger `u`, SC-002 checked by the overlap variant; lobby faces kept honest as a target/gap |
| Secrets on screens | Reuse the desk readout masking; hostile simulator fixture; `textContent` only (SC-005) |
| Many animated pictures cost CPU | CSS `steps(1)` swaps and opacity only, paused when hidden, off under reduced motion/Serious; at most one animation per desk (FR-048) |
| Lights hurt readability | Chrome above the light layer, contrast measured at 70 % and 100 % ambient (FR-044, FR-050), off in forced colours |
| Layout search too slow with many folders | Order search capped past 7 folders; unit test timing on 40 agents |
| Art looks uneven (fixture crops, person scale) | Re-crop to a common floor line; per-picture metadata; owner review of P1 screenshots (SC-008) |
| Drift between flat and Real office behaviour | Same model, same click and keyboard handlers (FR-005, FR-006) |

## Phases (one PR each; the spec PR is phase 0)

- **P1 Static scene and lights** (US1, US2): art pack + asset test, `realLayout` + tests, `lightFor` + tests, `realoffice.js/css` drawing with still poses, setting button, overlap variant, screenshots, owner review.
- **P2 Screens and motion** (US3, US4): masked screens, zoom placement, 2-frame poses, visitor motion, cross-fades, pause when hidden.
- **P3 My characters and manual lighting** (US5): `real-office-front-v1` preset (needs 096 P2-P4 merged), pins; #692 levels, menus, storage.

## Testing

- **Unit** (`test:realoffice-layout`): 1, 2, 4, 5, 15, 40 agents; 1-8 folders; away agents; waving rows; chat open widths; both sizes; no overlap, inside bounds, `u` limits, status order, no jump when a status changes (same rects), timing under 5 ms for 40. `zoomRect` never covers the avoid list and stays in the viewport.
- **Unit** (`test:lights`): every status and flag row of FR-041; done tick once; active share to ambient; reduced motion strips motion; `cleanLighting` on malformed, wrong version, oversized and stale data; manual levels never remove call/error cues.
- **Unit** (`test:realoffice-assets`): every file WebP with alpha, no metadata, within caps, total ≤ 10 MB, `people.json` complete and in range, `ASSETS.md` row per source sheet with the required fields, and for every person entry the fictional-people prompt clause and a `likeness-check` approver-and-date field (FR-067, FR-068; T023).
- **Screen text** (in `test:realoffice-layout` or `test-safetext`): hostile strings (token, MCP secret value, `~/` path, `<img onerror>`, Markdown link, ANSI, 1 MB) give masked, inert, capped lines.
- **Driver** (`check:office`, Real office variant): SIM 12 and 15 at 1440x900 and 1280x800, chat closed and open; overlap, clipping, 10.5 px, overflow, desk face size, plate contrast at two ambients; flat mode loads no Real office file.
- **Screenshots** (`shots:docs`): 15 and 3 agents at both sizes, lights per status, hover zoom; each with a `DOC_SHOTS` driver.

## Constitution Check

Passes; see spec *Constitution check*. No new runtime dependency; no IPC; no adapter change; CSP unchanged until P3 (`blob:` comes from 096 FR-043, not from this spec).

## Complexity Tracking

| Item | Why | Simpler option rejected |
|---|---|---|
| A second office renderer | The realistic look needs geometry the flat card layout cannot give (people behind desks, screens, lobby band) | Theming the flat office: tried as scene kits; the owner said it still "looks like a dashboard" |
| 10 MB art pack | 15 people × 11 poses at 2x the shown size | Fewer people repeat too often at 15 agents; smaller pictures blur at n ≤ 4 |

## Worlds, the lift and the chat in the world (delta 2026-10-31, branch `097-real-office-worlds`)

- **World seam**: P1's `realOfficeSet(choice)` (`crew.js`, FR-084) grows into `realOfficeWorld(characters, worldPref)` → `{ world, people, note }`; `REAL_OFFICE_WORLDS` lists the shippable worlds and `test:surfaces` (spec 098) compares it with the registry (FR-112, FR-114).
- **Packs**: `src/renderer/realoffice/worlds/<id>/` with `world.json` (spec 098 FR-031: blocks, anchors, `realHeight`, tokens, light-slot shapes), `world.css` (tokens plus world-moment rules only; 098 FR-040), pictures. Loaded by the existing lazy loader per world (FR-115); `scripts/copy-assets.js` copies the folder.
- **Lift**: `renderLift` (`app.js`, 092) keeps the DOM and semantics; in Real office the world layer adds the shaft class, the cabin and reverses the drawn order for FR-116 (a pure helper `liftOrder(floors, natural)` in `floornav`, unit-tested, also giving PageUp/PageDown's direction). The ride uses 092's `motion()` slide (phase 3) with a world cover clipped to the desk area (FR-102).
- **Chat**: `openPanel` keeps the panel; the world layer adds the column and the portrait when Real office is on and the window is at least 1200 px wide (FR-106); cards get a tail class only.
- **Bubble and slip**: the inbox/answer-bar component renders into a bubble or slip frame (098 blocks); placement through `zoomRect` (FR-034) with plates, chips and the lift in the avoid list (FR-108..FR-110).
- **Grounding**: `realLayout`'s lobby step places standing frames by `floorLine` and scales them by fixture px-per-metre (FR-117); the contact shadow is a CSS ellipse in the same rect.
- **Checks**: spec 098's `test:surfaces`, `test:world-packs`, token lint and world matrix hold the worlds; 097's `check:office` Real office variant runs per world for the fit, grounding and contrast checks.

## The chat in the world inside the denser chat (delta 2026-11-01; FR-224..FR-227)

Order: row 9 of [spec 005's plan table](../005-chat-fullscreen-and-agent-strip/plan.md). #1001 built the portrait's size, `lampWords` in the header painter and tokens in place of literals, and has landed; the 61 px header and `--chat-prose` come with spec 005's chat PRs. No new file. Constitution V: the header keeps its target with the world on. FR-113 and FR-130 stand.

## The chat and Settings look like the room (delta 2026-11-02; FR-231..FR-235)

Order: rows A15..A18 of [spec 005's plan table](../005-chat-fullscreen-and-agent-strip/plan.md). Tokens and the surface colour: [spec 070](../070-theme-tokens/spec.md) FR-068..FR-074. No new runtime dependency. Constitution V: no text on art, sizes unchanged but prose, contrast by test; art is one static background per surface, with no blur, blend or filter (FR-180, FR-182).

## Attention lights (delta 2026-11-04; FR-236..FR-238, FR-243, FR-244, T185..T193)

Owner decisions (Vikram, Telegram DMs, 2026-11-04):
- 04:38 UTC: round 3's D1, without D4's Boss-door glow.
- 04:52 UTC: "Ok, just add light without any dusk". FR-239..FR-242 are withdrawn; FR-043, FR-047 and FR-182 are unchanged.

Spec *Changes* has the requirements and the honest limits. This is PR 1 (spec only). PR 2 builds it in the order below.

- **Geometry, pure** (`src/shared/realoffice-layout.ts`, T185). `lightBar(desk, lay)` returns `{bar, clamp, bezel, pool, poolHole, onEdge}` for each `DeskBox`, from the `screen` and `glass` rects already there. The rules are tested where they are made:
  - the bar inside the monitor's span;
  - the pool narrowed, then lowered, clear of every `face` box;
  - `onEdge` when a `ZoneBox.sign` or other chrome rect the layout places overlaps the bar's normal place.

  No DOM: unit-tested on every OS (FR-019 stays under 5 ms).
- **State, pure** (`src/shared/lights.ts`, T186).
  - `Light` gains `bar: 'off'|'amber'|'red'|'orange'|'green'`, and `LIGHT_TABLE` gains the *Bar* column.
  - `lightFor(state, { still, unread })`: unread turns an off bar green and nothing else.
  - `lampWords` is unchanged: the words for green are the tag's.
- **Drawing** (`src/renderer/realoffice.js`, `realoffice.css`, T187).
  - Bar, clamp, bezel and pool sit in `.ro-lights` (under the chrome), one set per desk, created once and switched by class (`bar-amber` ...). A status change adds no node and no layout read (FR-244).
  - The New reply tag is a `<span aria-hidden="true">` in `.ro-chrome`, placed from the plate's rect, shown by class from `isUnread(a)`. The plate's `aria-label` takes `unreadWords(a)`.
  - Forced colours, reduced motion and Serious mode use the existing `.ro.still` and media rules.
- **Reused, not added** (spec 021 FR-031):
  - `isUnread` and `unreadWords` (`app.js`, DurbarUnread), not a second unread store;
  - the existing light layer, its `--ro-*` colours and the FR-049 fixed-colour rule;
  - `lightState`'s precedence;
  - the layout's `face` boxes (the same ones `portraitCrop` uses);
  - FR-050's contrast pass in `check-office-overlap.js`;
  - `check-office-ops.js` for the op rows;
  - `shots-097-realoffice.js` for pictures.
- **Cost** (T190, T192): count checks only.
  - `check-office-ops` counts 0 nodes and no extra layout reads for a status change that lights a bar.
  - `test:theme-tokens` finds no `backdrop-filter`, `filter` or `mix-blend-mode` in the bar rules and no animation of anything but `opacity`.
  - No frame-time measurement: the bar is gradients and opacity only.
- **Constitution.**
  - V: no state by colour alone (tag, plate words); no motion in the bar; text never on art.
  - III: no new storage or IPC; the tag shows no content.
  - VI: CSS and pure TS only.
  - VIII: the mock's limits are in the spec.

## The lounge row (delta 2026-11-06; FR-246..FR-249, T199..T203, issue #1220)

One PR, spec first. Who moves is `shutPlan(r)` (spec 001 FR-051, `shutters.js` `roomPlan`): app.js's `realModel` already receives `m.rolled`; it marks those agents `lounge: true` and gives them the lounge words. Nothing else in the app decides it.

- **Engine, pure** (`src/shared/realoffice-layout.ts`, T199): `realLayout` takes the lounge agents out of their folders, works out the row's height (`loungeRow`), searches the desk rows in the floor minus that height (the lobby keeps its range from the whole height) and places the seats under the last desk row. `Layout.lounge = {box, desks}`: each seat is a `DeskBox` with `lounge: true`, a `table` rect (the small desk) and the usual `person`, `face`, `screen`, `glass`, `plate`, `lamp`, so the renderer and `slipAvoid` reuse the desk code. `ASLEEP_W` and the slim desk go.
- **Arcade, pure** (`src/shared/realoffice-arrangements.ts`, T200): the same split; the seats take cells after the cabinets (`packSeats(sizes, cols, keep, extra)` fills the rows' free cells, the last row first, then new rows) and `planFor` counts them, so the plan is never worse than with those agents at cabinets.
- **Renderer** (`src/renderer/realoffice.js`, T201): the desk loop body becomes `deskOne(d)`, run for the zones' desks and then the lounge's; a seat draws the world's `desk.webp` small (`ld:` key) instead of the desk or cabinet, no screen text, a still person, the same plate, monitor, lamp and "z z"; seat plates are moved after the desks' plates for Tab. `sweep` fades a leaving desk picture; a new one fades in. The ease is `box()`'s.
- **CSS**: `.ro-lseat` table, `.ro-lmon` monitor (photo and cave: the desk monitor scaled; arcade: a pixel frame in `worlds/retro/world.css`), `.ro-plate.lounge`.
- **Checks**: `test:realoffice-layout` and `test-realoffice-aisles` (FR-246..FR-248, mutants), `scripts/check-097-lounge.js` (FR-246..FR-249), `shots-097-moments` asleep moment and `world-matrix.js` lounge scene updated.

## 2026-11-08 delta: rearrange in Real office (FR-345..FR-349, T260..T264)

- **Pure** (`src/shared/realoffice-layout.ts`, `realoffice-arrangements.ts`, T260): `RealFolder.keep?`; `splitLounge` carries it; `realLayout` and `aislesLayout` use `f.keep ? f.agents : sortDesks(f.agents)`.
- **App** (`src/renderer/app.js`, T261): `reoStepModel(kind, key, delta, roomId, refocus)` is the one model-based move (desk group from `deskOrder(realModel(officeModel()), roomId)`, the layout's own order via `shownDesks`; rooms and places from `officeModel()` and `lobbyPlaces()`; base `deskBase(shown, reoFullKeys)`; write through `reoApply`, the flat `reoCommit`'s body); `reoStep` and the folder menu's `moveRoomStep` call it; the Alt+arrows handler also finds `.ro-plate[data-id]`, `.ro-sb` and `.ro-lplate[data-place]`; `realModel` sets `keep` from `ORDER.desks[path]`. No new store, channel or tab stop.
- **Checks**: `test:realoffice-layout`, `test-realoffice-aisles`, `scripts/check-097-order.js` (in `ui-suite`), `shots-033-order` unchanged, `check-office-ops`, `OFFICE_VIEW=real` `check-office-overlap`.

## Context as a line round the monitor frame (delta 2026-11-07; FR-322..FR-326, T250..T255)

`realModel` adds `ctx: {pct, level}` (from `DurbarScreens.ctxChip`, the chat header's source) and the context words to each desk's accessible name. `realoffice.js` makes one `svg.ro-ctx > rect` per desk in `.ro-screen` (pathLength 100) and writes `stroke-dasharray` and `data-lv` only when they changed; `DurbarRealOffice.ctx(id, {pct, level} | null)` (called by `realCtxPush` on a context event and after a finished compaction) does the same on a context event without a render. World CSS sets the inset and width (Photo and cave on the bezel, arcade on the cabinet's screen frame); colours are `var(--tint-ink)` (soft white) for `ok` and `warn` and `var(--red)` for `high` (FR-323, owner 2026-11-07 21:01 UTC); forced colours use `Highlight`.

## A world keeps its own colours; the arcade's drop overlay (delta 2026-11-08, issue #1153; FR-350, FR-351, Q34 withdrawn)

The owner decided on 2026-11-08 that worlds are the new themes: nothing is built for themes in Real office (Q34 withdrawn). What stays is a guard that a world's colours, shadows, UI style and dark flag come from the world whatever theme is picked (`test:theme-tokens` section 7, `scripts/check-097-world-look.js`), and one bug fix: `html[data-world="retro"] .drop-ov{background:var(--surface)}` in `worlds/retro/world.css`, because the overlay's light ink sat on a light default fill (1.2:1). No `theme.js` change.

## A desk's helpers as head figures (delta 2026-11-08; FR-306..FR-311, T269..T274, issue #1139)

Spec first; the owner chose head figures with a status dot (2026-11-08 08:29 UTC, "1265 1"). One PR on a fresh branch, reusing the flat office's pieces (`orderedHelpers` for order, the tile's accessible name and tooltip, the `[data-id]` and `[data-more]` handlers, `dotHTML` and the `.dot` classes) and the room's own people art.

- **Engine, pure** (`src/shared/realoffice-layout.ts`, T270): a `helpers` count on `RealAgent`; `roRowGeom` adds the strip's fixed height to a row that holds such a desk; the row count (2, else 1; else none) is two more steps after the `u` search; each `DeskBox` gains `strip: Rect & { rows, cols, shown }`; `slipAvoid` includes the strips; `headCrop` (the head's square of a seated picture) and `helperPerson` (a stable person for a helper, never its parent's) are pure.
- **Renderer** (`src/renderer/realoffice.js`, T271): in `deskOne`, after the plate and its pencil, an `h:` keyed strip in the chrome layer; each helper is one button kept by id (a status change writes the dot class, the label and the edge only, no node); `+K` is the one `data-more` button; the plate keeps `+N` only on the fallback. `app.js`: `orderedHelpers`, `realSubs` (id, name, state, accessible name, tooltip, the head's picture and crop through the `roFace` data).
- **CSS** (`src/renderer/realoffice.css`, no styles.css, themes.css or screens.css): `.ro-hstrip`, `.ro-hd` (the figure), `.ro-hmore`.
- **Checks**: `test:realoffice-layout`, `scripts/check-097-helpers.js` (mutants), `OFFICE_VIEW=real check-office-overlap.js` and `check-office-ops.js`, the linked pictures by `shots-097-realoffice` and `shots-097-screens` (JPEG) and `check-097-helpers` (the helper pictures).

## 2026-11-08 delta 2: drag, kept room order, arcade, lobby (FR-352..FR-355, T286..T291)

- **Reused** (FR-031): `DurbarReorder.attach` (reorder.js: threshold, Esc, cancel rules, lift and slot classes, `busy()`), `reoApply` and the one saved order, `reoStepModel`'s base (`deskOrder`, `deskBase`), the folder menu's disabled-item pattern, the `#srAnnounce` live region and `RO.announce`'s words. New: a second `attach` over `#stage` with Real office kinds (plate, sign), `reoDropModel`, `hooks.still` (no ease), `roRuns` and `RealModel.keepRooms` in the layout, `data-place` on a chip, `data-pfact` items in `openPlaceMenu`.
- **Layout** (T290): with `keepRooms` `roPack` searches `roRuns(folders)` (contiguous splits) instead of every partition; the part-split of a big folder uses the same flag.
- **Checks**: `test:realoffice-layout`, `scripts/check-097-drag.js` (in `ui-suite`), `shots-033-order`, `check-office-ops`, `OFFICE_VIEW=real` `check-office-overlap`.

## A helper strip is one row (delta 2026-11-09; FR-338, T275..T277, bug #1384)

The fix is in the engine, where the cause is: `realLayout`'s strip levels become one row, else none (the two-row step, `HELP_ROWS_MAX` and `HELP_KEEP`, is removed from `src/shared/realoffice-layout.ts`). Nothing changes in the renderer or the CSS: the strip already draws `cols` columns and `shown` heads, and with `rows` 1 the grid has one line. The arcade (`realoffice-arrangements.ts`) already takes one row. Checks: `test:realoffice-layout` re-pinned, the new driver `scripts/check-097-helper-row.js` (default and lounge scenes, 6 and 7 helpers, three worlds, both sizes; mutant), and `check-097-helpers` (its `rows === 1 || rows === 2` becomes `rows === 1`).

## 2026-11-09 delta: the five crews wired (FR-335, FR-336 amended; T240..T244, T247..T249, issue #1154)

- **Data** (`src/renderer/crew.js`): five `REAL_SETS` rows, no flag. Nothing else in `crew.js`, `app.js` or Settings changes: `peopleFor` and `levelFor` already drive the note.
- **Arcade** (`src/shared/realoffice-arrangements.ts`, `realoffice-layout.ts`, `realoffice.js`, `worlds/retro/world.css`): `RealMeta.pixelPeople`; `aisleK` scales a non-pixel set to 72 grid px tall and at most `AISLE_PW_MAX` (48) wide (the smaller of the two), `AISLE_FALLBACK` lists the next frame to try, the lobby's whole-scale snap applies only to pixel people, smooth rendering for another set's people.
- **Checks**: `test:realoffice-layout` (rows, matrix, per-crew pack), `test-realoffice-aisles` (crews in the arcade, mutants), `test:realoffice-assets` (no allow-list), `check-097-crews` (three worlds).

## A folder sign keeps its + and menu (delta 2026-11-09; FR-356, T292..T294, bug #1392)

Existing capability reused (FR-031): the arcade's short sign (FR-256, `ZoneBox.signShort` and the `.ro-sign.short` rule). The cause is in the engine, so the fix is there: `realLayout` sets `signShort` on a desk row's zone when its room is narrower than `signMin(counts)`, the narrowest whole sign, and the `.short` rule moves from the arcade's `world.css` to `realoffice.css` so every world draws it; the name's tooltip adds the cost on a short sign (FR-256's "cost on its hover"). No new IPC, store or setting. Checks: `test:realoffice-layout` (short exactly when it does not fit; mutant), `scripts/check-097-helper-row.js` (every sign whole in three worlds, both sizes, both scenes; source mutant), the after picture through that driver.


## Helpers as clay-toy kids on the desk (delta 2026-11-12; FR-368..FR-376, T330..T336, issue #1642)

`/speckit.plan` for the delta, written 2026-11-13 before the code of #1642 (the delta's `[KNOWN GAP]` "plan and analyze not run", closed here). The art is #1641 (T328, T329, T337: 42 pictures `worlds/photo/kid<N>-<state>.webp` and `world.json` `kids`); the code PR is stacked on it.

- **Existing capability reused** (spec 021 FR-031): `orderedHelpers`, `realSubs`, `helperWords` and `roHelperMask` (order, accessible name, tooltip, masking); the `[data-id]` click (a helper's id opens its Sub-agent activity view, the parent's id its chat panel); `helperStrip`'s keep-by-id buttons (FR-184); `helperPerson` (a stable pick by id); `dotClass` and the `.dot` shapes; the `img()` loader and its `BAD` set with the `.ro-hg` silhouette; `slipAvoid` (FR-310); the drivers `check-097-helpers`, `check-097-helper-row`, `check-helper-retention`, `check-office-overlap`; `shots:docs`. No new IPC, store, setting or module: the kid zone is a few pure functions in `realoffice-layout.ts` and one renderer function beside `helperStrip`.
- **Engine, pure** (`src/shared/realoffice-layout.ts`, T330, T331):
  - `RealMeta.kids` (the world's `kids` block; absent in the cave and the arcade, so they keep FR-307's adult heads, FR-375). `KID_U` = 0.40 (FR-369), `KID_GAP` = 4, `KID_FEET` = 4 (the feet line is the plate's top minus 4 px: the desk top's front edge, clear of the pencil's 2 px), `KID_EDGE` = 6, `KID_CAP` = 6.
  - `kidScale(kid, u)` = `KID_U * u / kid.bodyH`, one per kid for every pose (FR-369). `kidPlaceW(kids, u)`: the **widest pose of the widest kid** at its scale, plus `KID_GAP`. *Design choice (analyze A2):* one place width for the whole world, so any kid fits any place, a status change or a new helper never moves another kid, and "places per span = floor((span + 4) / place)" holds as written.
  - `kidZone(...)` in `roStation`, only at the big level (`BIG_MAX`), only on a desk (not a lounge seat), only with helpers and `meta.kids`: the centre obstacle is `person.vis`, else the away post-it's square, else a 0.6 u box where the person would sit; the left span runs from `desk.x + 6` to the obstacle - 4, the right span from the obstacle + 4 to `call.x - 6` (FR-368). Places are ordered nearest the person first, the left span before the right one, so `orderedHelpers`' first (waiting, error) stand nearest the person. Count (FR-368's worked example): with `P` places and `n` helpers, all `n` when `n <= min(P, 6)`, else `min(6, P - 1)` kids and a `+K` block in the next place (K = n - kids). **Analyze A4:** when that leaves no kid (one place, two or more helpers) the desk keeps FR-306's head row instead (a `+K` alone on a desk top would hide every helper).
  - `DeskBox.kids = { feet, place, places: Rect[], shown, more: Rect | null }`; a desk that draws kids has no `strip` (the row keeps the strip's height: FR-373, `u` and the row never change), and `slipAvoid` gets every kid place and the `+K` block (FR-310, FR-373).
  - `kidBox(kid, pose, place, feet, u)`: the drawn box of a pose, its scale `kidScale`, centred in its place, its sole on the feet line. `kidPose(state, parentAsleep)`: the state's picture (`idle` -> `done`; every state -> `asleep` when the parent desk is asleep; FR-371).
  - `kidHeadCrop(kid)` (FR-370, T331): the head row's square of the kid's standing (`ref`) picture: its side makes the **longer side of the face box** fill `HEAD_FACE` of the figure, so every kid face is 24 px across in the 30 px head (analyze A3: the clay heads are wider than tall, kid3 113 x 71, so `headCrop`'s `FACE_U` height rule would cut them). `helperHead(helperId, parentPerson, meta)`: the one pure answer for a head's picture (the kid's face in a world with kids, else FR-307's adult of the set), so the renderer and the drivers ask the same function.
- **Renderer** (`src/renderer/realoffice.js`, `realoffice.css`, T332, T333): `kidZone()` beside `helperStrip()`, called from `deskOne` after the plate and its pencil (FR-309's order: plate, pencil, kids, `+K`). One group `kz:<id>` (`role=group`, "Helpers of <parent>", `pointer-events:none`) over the desk top; each kid one `button.ro-kid[data-id]` kept by id (a status change writes classes, the picture's `src` and the labels: no node), an `img` (aria-hidden, the world's `kid<N>-<pose>.webp`, no half-size file), a `.dot` with `dotClass` (shape and colour, as the head row), and the marks as CSS on classes (thinking: three dots above the head; error: a red `!`; waiting or limit and error: an amber or red glow at the feet), still pictures, no animation, so Motion off and reduced motion have nothing to stop. The `+K` block is a `button.ro-kmore[data-kmore=<parent>]` (its own attribute, read by `app.js`'s click handler: with the plate's `data-id` a redraw gave the focus back to the plate, found by `check-097-kids`) ("K more helpers of <parent>", 11 px text): its click opens the parent's chat panel, where the helpers are listed (FR-370). A picture that fails shows `.ro-hg`, never a letter; forced colours keep an outline. `helperStrip` asks `helperHead` (kid faces in the Photo office). The plate keeps `+N` only where neither kids nor a strip are drawn (`plateFill`, `helpWordsOf`). The `Draft` and `New reply` tags stay above the kids (z-order): **analyze A5**, below.
- **App** (`src/renderer/app.js`): nothing new: `realSubs` already gives id, name, state, label, title and selected; the parent's `asleep` is on the desk model.
- **Simulator** (T335): `__durbarSimUi.helperState(id, state)` (simulator builds only, beside the other driver hooks in `app.js`) sets a helper's state (and the limit flag for `limit`) and draws again, so a driver can show waiting and limit, which the simulator's helpers never send; `sim=1..4` and `simhelpers=1..6` give the counts.
- **Checks** (T334): `test:realoffice-layout` (1 to 4 agents, 0 to 12 helpers, both sizes, every state: places inside the spans and the window, no kid over the person, plate, pencil line, post-it, bubble, dots, bang, screen or another kid; the count against an independent count; `+K` and K; one scale per kid; 5 to 15 agents byte-identical to a layout without kids; mutants as FR-376); `scripts/check-097-kids.js` (new, `ui-suite`: Photo office, 1, 2, 3, 4 and 15 agents, both sizes); `check-097-helpers` and `check-097-helper-row` learn kid faces; `check-office-overlap` (`OFFICE_VIEW=real`); `test:realoffice-assets` (the art's gates, #1641).
- **DPR 2** (FR-376's gap): `read:` arithmetic: a kid is 0.40 u, at most 0.42 u for the tallest pose, so at most 123 CSS px (u 292, 1 agent), 246 device px at DPR 2, against shipped pictures 142 to 264 px tall; the tallest poses (213 to 264 px) are near 1:1, the lying `asleep` pose (142 to 176 px) is upscaled up to 1.3x at u 292 on a DPR 2 screen. Not measured on a DPR 2 screen: `[KNOWN GAP]` until a driver runs with `--force-device-scale-factor=2`.

### `/speckit.analyze` pass (2026-11-13, FR-368..FR-376 against T327..T338 and this plan)

| Id | Kind | Finding | Resolution |
|---|---|---|---|
| A1 | Gate | T327: the owner saw every kid, the desks and a 3-agent mock at 1440x900 ("Ok for all", 2026-11-12 21:29 UTC); 1 and 4 agents and 1280x800 were not shown. On 2026-11-13 05:35 UTC he asked to ship the visual changes and "implement all this features". | Read as the go for the code PR; the PR's simulator pictures at 1, 2, 4 and 15 agents, both sizes, go to him before it merges; T327 stays open until he answers on them. |
| A2 | Underspecified | FR-369 makes a place "the widest pose's box", per kid, but counts "places per span" with one place width. | One place width per world: the widest pose of the widest kid at its own scale (above). |
| A3 | Inconsistency | FR-370 says heads are "cropped by `headCrop`", whose crop is `FACE_U` of a seated body: a kid's head is a third of its height and wider than tall. | `kidHeadCrop` (the face box's longer side fills 0.8 of the head): every kid face 24 px across; FR-307's floor holds. |
| A4 | Gap | FR-368 does not say what a desk with one place and two or more helpers draws (0 kids and `+K`). | It keeps the head row (FR-306): a kid zone draws only with at least one kid. |
| A5 | Coverage | The `Draft` and `New reply` tags (FR-316, FR-238) stand on the plate's ends, over the outermost places; FR-373's list does not name them. Reserving their width would cost the 4-agent desks their only place a side. | The tags draw above the kids (they are short-lived, `pointer-events:none`); the places fill nearest the person first, so the end places are used last. Recorded in the spec. |
| A6 | Consistency | FR-376's kids driver lists 15 agents; at 15 no desk has kid room. | At 15 the driver checks the head row's kid faces (FR-370). |
| A7 | Coverage | FR-374's T338 (props in every world) needs the art audit; it is art, not this code. | Out of #1642; stays open under #1641. |
| A8 | Coverage | The row keeps the strip's height on a desk that draws kids (FR-373: `u` and rows never change), so the band under its plate is empty. | Accepted (FR-373's rule); recorded. |
| A10 | Coverage | FR-371's `asleep` pose (the parent desk asleep) cannot show on a desk today: an asleep agent sits in the lounge row (FR-246), which has no kids. | `kidPose` maps it (pure, tested); the renderer passes the desk's `asleep`; no simulator or driver can show it until a desk can be asleep. Recorded as a `[KNOWN GAP]` (`read:`). |
| A11 | Inconsistency (found building, 2026-11-13) | FR-372 says a status change writes classes, the picture and labels only, and FR-368 orders kids by `orderedHelpers` (waiting and error first): a helper that turns waiting or error moves to a place nearer the person. | The order wins (FR-368, as the head row does; FR-369 and FR-372 say so since 2026-11-13): the kid's node is kept and moved (Tab order follows the places). No node is made or dropped while the shown set stays the same; one is made or dropped exactly when a helper enters or leaves the shown kids (a new or removed helper, or a waiting or error helper moving ahead of the `+K` cut, pushing the last kid behind it) or when `+K` appears or goes. `check-097-kids` changes states of one rank, so its count of made or dropped nodes is 0. |
| A9 | Terminology | "the call light" in FR-368 is no longer drawn (FR-236); its point `call` still exists. | The right span ends at `call.x - 6` as written. |

No CRITICAL finding; the constitution's principles hold (no new dependency, no credits, pure layout, no Copilot types in the renderer).

## Plan 2026-11-29: the floor display and the building preview (issue #1892; FR-483..FR-485; T634..T639)

Thin slices on `main`'s lift: (1) pure words in `floornav.js` (`dispText`, `previewRows`), tested with mutants; (2) the display where no ride plays (`goToFloor` -> `showFloorDisp`, `.floor-disp` in the look of `.rr-disp`); (3) the preview on All (`showLiftPreview`, `.lift-preview`, All's name); (4) driver steps in `shots-092-lift` (Flat) and `shots-097-moments` (Photo, cave, arcade); (5) registry, docs, fragment. Text and CSS only: no art, no image run, no new dependency, no IPC. The drawn building waits for the owner's written yes.
