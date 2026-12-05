# Feature Specification: Floors as places

<!-- specs-index (the row of the generated specs index; npm run specs:index shows it)
group: 046
title: Floors as places (issue #782): each floor that is on is one whole screen of a vertical building; a lift button panel slides the view to another floor (about 300 ms, instant with reduced motion); attention from other floors shows on the lift buttons; PageUp/PageDown and jump-to-floor from the inbox and notifications; an *All floors* choice on the lift shows the whole building on one screen
status: building
note: phases 1-2 and All floors built; slide and jumps (phases 3-4) not built
-->

**Feature Branch**: spec on `033-floors-as-places`; the code branches are named `092-...` per phase (amends 033 floors FR-011 and FR-012; uses 024 shared lobby, 001 office layout, 052 inbox and notifications, 074 keyboard navigator)

**Created**: 2026-10-27

**Status**: In progress. Phase 1 (floor screens: FR-001, FR-002, FR-004, FR-005, FR-020..FR-023, FR-025 in part) is built, with PageUp/PageDown as the only way to change floor and no slide; phases 2-4 are not built. 2026-10-28: the owner (Vikram) asked for phase 2 (the lift panel) next and for an *All floors* view (FR-031..FR-037, *Changes*); both are built on `092-lift-all-floors` (FR-006..FR-008, FR-010 by instant changes, FR-013..FR-017, FR-028, FR-031..FR-037). Phases 3 (slide) and 4 (jumps) are not built.

**Input**: Issue #782 (asked 2026-10-26): "Floors as places: each floor one screen of a larger building, a lift button panel that slides to another floor." The owner (Paco) answered all seven questions on the issue (recorded under *Clarifications*).

## Why a new spec and not a delta to 033

Spec 033 says what a floor *is* (a named group of rooms you switch on and off) and that is unchanged: names, order, on/off, Move to floor, Settings > Floors, the saved file and the IPC are all reused as they are. This spec adds a different thing: a **navigation model** (one floor per screen, a lift, a slide, keys, a jump) with its own layout rule, accessibility and motion rules, checks and five phases. As a delta it would bury 033's 24 requirements under a second feature. So it is a new spec, number **092** (next free: `specs/` on `origin/main` ends at 091; no remote branch has a number above 091; the only open PR is #710 on `054-codex-mobile-research`; checked 2026-10-27). Spec 033 gets a short cross-reference under its `## Changes` for the two requirements this spec changes (FR-011, FR-012).

## Context: what exists today

- Floors (spec 033, built): `FLOORS={floors:[{id,name,on,ground}],lastFloor,byAgent}` in `src/renderer/app.js`; `floorOn`, `roomShown`, `floorsOnList`, `roomsInOrder` (floor order first), `floorTag` (the small floor name in a room header, only with two or more floors on). `applyFloors`/`afterFloorsChange` re-render everything when the state changes. The top-bar **Floors n/m** button and panel (`renderFloorsBtn`, `renderFloorsPanel`) and Settings > Floors (`renderFloorsSettings`) switch floors on and off and manage them. The data and IPC are in `src/shared/floors.ts`, `src/main/folders.ts` and the `floors:*` channels (spec 033 contracts).
- **Today every floor that is on is drawn on one single screen**: `renderOffice()` (`app.js`) builds one `officeModel()` from all rooms that are shown, `chooseLayout()` picks one density for all of them and `stageParts()` writes the rooms in floor order with floor tags. The 15-agent rule (spec 001) is therefore shared by all floors that are on: more floors on means poorer density (033 FR-011).
- Attention from a floor that is **off** is plain text on its row in the Floors panel and Settings (033 FR-010, `offFloorAttention`, `app.js`). Attention from a floor that is **on** is simply visible in the one office.
- Status pills count every agent that is shown (floors on); the office usage total counts every floor (033 FR-008, FR-016).
- The shared lobby (spec 024 FR-020, 033 FR-020) is part of the office stage: one lobby for all floors that are on, `lobbyOn()` (`app.js`), tiles from `lobbyPlaces()`, visitors filtered by `roomShown`.
- Opening an agent: `openPanel(id,focus)` (`app.js`) shows the chat over the office (`body.panel-open` hides `#stage-host`); the inbox's *Open* and *Answer in chat* call it; an OS notification opens the inbox on its agent's row (`openInbox(id)`). The keyboard navigator (spec 074, `src/renderer/navigator.js`) already lists floors and folders by floor, but picking a floor only narrows the folder list.
- Screen-reader announcements go through `announce(text)` (`app.js`, `#srAnnounce`). Reduced motion: `reducedMotion()` (`app.js`; the module constant `REDUCED` is read once) and the shared `motion(el, frames, opts)` helper.
- There is no PageUp/PageDown handling in the office (only the composer height uses them, `composersize.js`).
- Not verified by running code: the exact cost of `chooseLayout()` per floor with 15 agents (033 SC-003 shows the whole switch is about 135 ms today).

## Clarifications

### Session 2026-10-26 (Paco, owner, on issue #782)

- Q1: Which direction? -> A: **Vertical**: floors stack like a building and the view slides up and down.
- Q2: Do floors keep switching on and off? -> A: **Yes.** The lift skips floors that are off.
- Q3: Do the lift buttons show attention from other floors? -> A: **Yes**: waiting, error, limit and a New reply, so nothing that needs you is missed.
- Q4: Lobby? -> A: **Shared**: one lobby for all floors that are on (as spec 024 FR-020 and 033 FR-020 today).
- Q5: Do the status pills count the current floor or the whole building? -> A: **The whole building**, as today.
- Q6: Keyboard and jumping? -> A: **PageUp and PageDown** move between floors. **Opening an agent from the inbox or a notification slides the view to its floor.**
- Q7: Motion? -> A: A short, calm slide of **about 300 ms**; **instant with reduced motion**.

### Session 2026-10-27 (Paco, owner, in the terminal with his agent)

- Q-A: Which end is the top of the building? -> A: **(a) Floor-list order, top to bottom**: the first floor in the Floors panel is at the top; PageUp goes to the floor above it in the list. *(Replaced by Q-D, 2026-10-31: floor 1 at the bottom; see Changes.)*
- Q-B: How are lift buttons labelled? -> A: **(a) The floor's position number** (1, 2, 3), the full name in the tooltip and accessible name; the floor name is already on screen as the floor tag in room headers (033 FR-012).

### Session 2026-10-28 (Vikram, owner, on issue #782 after trying v0.1.1)

- Q-C: After phase 1 floors are hard to find (only PageUp/PageDown changes floor, nothing to click). What next? -> A: **Build phase 2 (the lift panel) next**, so the floors can be seen and clicked, **and add an *All floors* choice** that shows the whole building on one screen as before phase 1. How All floors works with the lift, the density, PageUp/PageDown and Show only is decided in the 2026-10-28 delta under *Changes* (FR-031..FR-037). Q-A and Q-B are **kept**: the delta adds one non-floor button above the floor buttons and changes neither the building's order nor the floor buttons' labels (reasons in FR-032).

### Design choices that follow from the answers (no new product decision)

- **D1, the lobby is drawn on every floor screen.** Q4 says one shared lobby. It is one set of places and one set of visitors (all floors that are on); each floor screen draws it at the same place, so the layout rules of specs 001/024 are reused unchanged. **Why the lobby slides with the rooms and is not kept still like the lift:** spec 024 puts the lobby in the middle of the office stage, between the rooms, so it is part of each floor's layout and height budget (it was measured to cost a density step); keeping it still would mean splitting it out of the stage, a second layout path for the lobby and for the walkers that cross between desks and tiles. Because the content is identical on both floors, the slide shows it leaving and arriving; that is the accepted look (`[KNOWN GAP]`: judged by hand, FR-009). Visitors from another floor sit in the tile without a walk (FR-021).
- **D2, only floors that are on have a screen.** Off floors have no screen and no lift button; their attention stays plain text in the Floors panel and Settings (033 FR-010, unchanged).
- **D3, the first floor of the list is the bottom of the building; PageUp goes up.** *(Replaced by Q-D, Vikram with Paco's agreement, 2026-10-31; was the top of the building: owner, Paco, 2026-10-27, Q-A = a.)* Q-B = a: buttons carry the position number.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - See one floor at a time at a readable size (Priority: P1)

Mia has three floors on (Ground floor, Client A, Client B) and 15 agents spread over them. Today all three floors share one office and the desks get small. With this feature the office shows **one floor, the whole screen**: only that floor's rooms, at the best density for those agents. The other floors are one lift button away.

**Why this priority**: it is the point of the issue and the only part that changes how the office looks.

**Independent Test**: simulator with `DURBAR_SIM=15` and `DURBAR_SIM_FLOORS=1` (several floors on): the office shows only the current floor's rooms; `check:office` passes for each floor at 1440x900 and 1280x800.

**Acceptance Scenarios**:

1. **Given** two or more floors are on, **When** I open the office, **Then** I see exactly one floor's rooms (plus the shared lobby), a lift panel with one button per floor that is on, and no other floor's desks.
2. **Given** I click the button of another floor, **When** the slide ends, **Then** that floor fills the screen, its button is marked as the current floor (a state a screen reader reads, and a shape cue, not colour only) and focus stays on the button I used.
3. **Given** only one floor is on, **Then** the office is exactly as before this feature: no lift panel, no slide, no change in layout or density.
4. **Given** a floor holds a single room with 3 agents, **Then** the room is laid out as in spec 001 for that many agents on the whole screen, not squeezed to share the screen with other floors.

### User Story 2 - Notice what needs me on another floor (Priority: P1)

Mia is on Client A. An agent on Client B asks for approval. The Client B lift button shows a small badge with a count and a word cue ("1 waiting"). She presses it and lands in the room that needs her. When an agent on Ground floor finishes and has a New reply, that floor's button shows it too.

**Why this priority**: Q3. Without it, one floor per screen would hide the work that needs the user, which the calm-UI rule and the inbox work (spec 052) exist to prevent.

**Independent Test**: simulator: make an agent of floor B wait; the lift button for B shows the badge within one render; clearing the wait clears the badge.

**Acceptance Scenarios**:

1. **Given** I am on floor A and an agent of floor B waits for approval, **Then** B's lift button shows a badge, its accessible name says "Client B, floor 3 of 3: 1 waiting" and its tooltip lists the kinds (waiting, error, limit reached, new reply) with counts.
2. **Given** floor B has one waiting and one error, **Then** the badge counts agents that need me (each agent once) and the tooltip separates the kinds.
3. **Given** I am on floor B, **Then** B's own button shows no badge (the office already shows it); the other floors do.
4. **Given** the attention is answered or the agent finishes, **Then** the badge goes away without a reload.
5. **Given** a floor is off, **Then** it has no lift button and its attention stays plain text in the Floors panel and Settings (033 FR-010).

### User Story 3 - Move between floors with the keyboard (Priority: P1)

Mia presses **PageUp** and the view slides to the next floor up that is on; **PageDown** goes back. At the top floor PageUp does nothing (no wrap), and a screen reader says which floor is now shown.

**Why this priority**: Q6, and accessibility: a slide that only the mouse can start would be a regression for keyboard users.

**Independent Test**: unit test of the key rule; simulator driver presses PageDown/PageUp with focus on the office and with focus in the composer.

**Acceptance Scenarios**:

1. **Given** the office is shown and focus is not in a text field, select, dialog or menu, **When** I press PageUp (PageDown), **Then** the view moves to the next floor up (down) that is on, skipping floors that are off.
2. **Given** I am on the top (bottom) floor, **When** I press PageUp (PageDown), **Then** nothing happens and nothing is announced.
3. **Given** focus is in a text box, the composer, a select or an open dialog, menu or palette, **When** I press PageUp/PageDown, **Then** the key keeps its own meaning there and the floor does not change.
4. **Given** a floor change by any means, **Then** a screen reader hears "Floor Client B, 2 of 3" once, and the lift button of the new floor is `aria-current`.
5. **Given** the lift panel has focus, **Then** Up/Down arrows move between its buttons, Enter/Space go to the floor, Tab leaves the panel (a toolbar with one tab stop).

### User Story 4 - Opening an agent takes me to its floor (Priority: P2)

Mia opens an agent from the inbox or from an OS notification. The chat opens; when she goes **Back to the office** she is on that agent's floor, with its room in view. Picking a floor, folder or chat in the keyboard navigator does the same.

**Why this priority**: Q6. It keeps "where am I" true; the office behind the chat must match the agent she just worked with.

**Independent Test**: simulator: agent on floor C waits; with the office on floor A, open it from the inbox, press Back: the office shows floor C.

**Acceptance Scenarios**:

1. **Given** I am on floor A, **When** I open an agent of floor B from the inbox (*Open* or *Answer in chat*), a notification, the navigator, the list view or the chat strip, **Then** the current floor becomes B (no slide is drawn while the chat covers the office) and **Back to the office** shows floor B.
2. **Given** I am in the office on floor A, **When** I pick floor B in the navigator, or a folder filter that is on B, **Then** the view slides to B (instant with reduced motion).
3. **Given** the agent's floor is off, **Then** the current floor does not change (the agent is not reachable from the office: 033 FR-008, unchanged).
4. **Given** the agent is already on the current floor, **Then** there is no slide and no announcement.

### User Story 5 - Calm motion (Priority: P2)

The slide is short and soft. It never blocks input and never hides a waiting agent: a badge already shows what needs me while it runs.

**Acceptance Scenarios**:

1. **Given** normal motion, **When** I change floor, **Then** the view slides vertically for about 300 ms with an ease-in-out curve, the lift panel stays still, and I can press another lift button while it runs (the slide retargets from where it is, without a jump).
2. **Given** the system setting *reduce motion*, **When** I change floor, **Then** the new floor appears at once with no animation; announcements and badges are unchanged.
3. **Given** the window is resized or a floor's layout changes during a slide, **Then** the slide ends at once and the final position is right.

## Edge Cases

- **One floor only, or only one floor on**: no lift panel, no slide, no PageUp/PageDown effect (FR-004). The Floors button (033 FR-007) keeps its own rule.
- **All floors off**: the existing empty-state message of 033 FR-013; no lift. Switching a floor on shows it directly (no slide).
- **A floor with 0 agents (or 0 folders) that is on**: it has a screen and a lift button; the screen shows a short empty-state line naming the floor ("Nothing on Client B yet. Move a folder here from its ... menu.") and the shared lobby. The lift does not skip it (only off floors are skipped).
- **The current floor is switched off, deleted or removed**: the view moves at once (no slide) to the nearest floor that is on (the next, else the previous) and says so (FR-012). An open chat is unaffected (033's `afterFloorsChange` already closes it only when its own floor is off).
- **Another floor is switched on**: the current floor stays; a button appears. **Only** on a floor (033 FR-022) makes that floor the only one on and current; no lift remains.
- **An agent's folder moves to another floor** (033 FR-005, FR-024): if it was on the current floor, the room leaves the screen, and the empty-state line shows if the floor is now empty. The user is not moved. If the agent needed attention, the destination button shows the badge. (The lift ride of #553 is out of scope.)
- **A floor is created, or the order changes** (033): the user stays where they are; the lift order follows 033's order at once and the current floor stays current.
- **Window resize**: each screen is exactly the office area high; positions are recomputed without animation (FR-009).
- **Many floors**: the lift panel scrolls inside itself past the available height (033 allows many floors); the current button is kept in view and pinned edge rows summarize badges out of view (FR-028); the office never scrolls because of it.
- **Floor names that look alike or are very long**: buttons show the position number; the full name is in the tooltip and the accessible name (Q-B).
- **Filters**: the status-pill filter and folder filter apply inside the current floor; the pills' counts stay whole-building (Q5). A folder filter set to a room on another floor slides to that floor (US4). A pill whose matches are all on other floors takes the user to them (FR-027); a floor with no match shows the line and button of FR-027, never a bare empty screen.
- **Hidden folders (spec 006)**: a floor whose rooms are all hidden is empty; it keeps its button.
- **Rooms with a closed door (spec 017)**: unchanged, per floor. A closed room that is waiting keeps its highlight and counts in the badge.
- **List view and the chat strip**: unchanged. The list shows every floor that is on, as today, and is not paged by floor. The lift is part of the office view only.
- **Settings, Tools, MCP screens**: not floors-aware (033 assumption, unchanged).
- **Lobby visitors**: a visitor from another floor shows in the tile with the floor named in its label; no walk is drawn for it (FR-021).
- **Walkers mid-walk when the floor changes**: the walk is not drawn off screen; on arrival figures are placed at their place without a long re-walk (spec 024 layout-change rule).
- **First start / restart**: the current floor is restored from a local display preference if that floor is still on; otherwise the first floor that is on.
- **Scrolling floor screen**: PageUp/PageDown scroll it first and change floor only from an edge (FR-011).
- **VS Code**: a `.code-workspace` file is one room on one floor (033 assumption), so it is on one screen. The read-only VS Code chat-history view (spec 009, *Open in VS Code, VS Code chat history*) is not part of the office and is not floored (reading confirmed by the reviewer of PR #801).
- **Demo mode and an older bridge without floors** (`floorsLive()` false): one floor, no lift.
- **Themes** (specs 035-040): the lift panel uses semantic tokens only; no theme-specific size (`test:theme`).

## Requirements *(mandatory)*

### Functional Requirements

**Floor screens and layout**

- **FR-001**: With **two or more floors on** (and the one-floor view chosen: the *All floors* view of FR-031 is the exception), the office MUST show exactly one **floor screen** at a time: the rooms of the current floor (`roomShown` and floor equal to current), the shared lobby, and nothing from other floors. With zero or one floor on the office is unchanged (FR-004). `[IMPLEMENTED]` (phase 1) test: `test:floornav`; sim: `shots-092`, `check:office` floor screens.
- **FR-002**: The office density (spec 001) MUST be chosen **per floor screen** from that floor's agents (and the lobby), not from all floors on. This replaces 033 FR-011 ("from the agents of floors that are on only") when two or more floors are on: the 15-agent legibility rule holds **on each floor**, at 1440x900 and 1280x800, with 15 agents on one floor and with 15 spread over several floors. `[IMPLEMENTED]` (phase 1) sim: `check:office` floor screens compare each floor's density with the same agents as the whole office, at 1440x900 and 1280x800 (15 spread and 15 on one floor).
- **FR-003**: The floors that are on are one vertical building in floor order (033 order, Up/Down), each as high as the office area. Only the current floor and, during a slide, the floor it slides to are in the DOM and the tab order; other floors are not rendered (no hidden focusable controls, no layout cost for floors out of sight). `[IMPLEMENTED]` in part (phase 1): only the current floor is rendered; the second floor during a slide comes with the slide (phase 3).
- **FR-004**: With **one floor on** (or none, or no floors support) there MUST be no lift panel, no slide, no PageUp/PageDown behaviour and no floor tags, and the office MUST look and measure as before (existing `check:office` cases unchanged). `[IMPLEMENTED]` (phase 1) sim: `shots-092` (one floor on), the unchanged single-floor `check:office` cases.
- **FR-005**: The floor tag in room headers (033 FR-012) stays as the on-screen floor name, shown when two or more floors are on, and gives way first when a name would be squeezed (spec 001 FR-179, unchanged). Rooms are no longer interleaved across floors because only one floor is drawn. 033 FR-012's "order rooms by floor" stays true inside the building. `[IMPLEMENTED]` (phase 1) sim: `check:office` (floor tag on every header of every floor screen).

**The lift panel**

- **FR-006**: With two or more floors on, a **lift panel** MUST sit at the right edge of the office area, in the office view only: a vertical `role="toolbar"` (`aria-label="Floors"`, `aria-orientation="vertical"`) with one button per floor that is on, from the highest number at the top to floor 1 at the bottom (Q-D, replacing Q-A), each at least 28x28 px, text at least 10.5 px, with the floor's position number as its visible label (Q-B). The panel is not part of the sliding content: it stays still while floors slide. `[IMPLEMENTED]` (phase 2) sim: `shots-092-lift` (toolbar, order, labels, 28x28 and 10.5 px at both sizes); the *All* button sits first (FR-032).
- **FR-007**: Each button MUST have the accessible name "<floor name>, floor <n> of <m>" plus the attention words of FR-015 when present, a tooltip with the full floor name, and `aria-current="true"` on the current floor. The current floor is also shown with a shape or weight cue, not only colour. `[IMPLEMENTED]` (phase 2) sim: `shots-092-lift` (names, tooltips, `aria-current`); the cue is a 2 px border, bold text and a bar at the button's left (`styles.css`, tokens only).
- **FR-008**: The lift panel reserves its width only while it is shown (two or more floors on), and that width MUST be counted in the layout so the 15-agent rule and `check:office` hold with it. `[IMPLEMENTED]` (phase 2): the panel is a flex item beside `#floor` (40 px with three floors), so `renderOffice()` measures the office area without it and `layoutKey` changes with it. **Measured 2026-10-28** (sim: `check:office`, the floor screens compared with the same agents alone, panel and tag hidden): **no density step lost** at 1440x900 or 1280x800, with 15 agents spread (each floor roomy/h3 with and without the panel) and with all 15 on one floor (card/h1 at 1440x900, mini/h1 at 1280x800, with and without). The target is met; not measured with more than three floors or another theme's fonts.

**Sliding and keys**

- **FR-009**: Choosing a floor (lift button, keyboard, navigator, filter, jump) MUST slide the office vertically to it in **about 300 ms** (280-320 ms) with a calm ease-in-out, using the shared `motion()` helper and only `transform` and `opacity` (no layout work inside the slide). It MUST NOT block input; a second request during a slide retargets from the current position. A resize, a relayout or a theme change during a slide ends it at once at the right position.
- **FR-010**: With `prefers-reduced-motion: reduce` (read live through `reducedMotion()`, not once at start) the change MUST be instant: no slide, no fade.
- **FR-011**: PageUp MUST go to the next floor up that is on (the next number up, Q-D) and PageDown to the next one down, in the office view, when the key has no modifier and is not typed into a text field, textarea, select, contenteditable, an open dialog, menu or palette. **When the floor screen itself scrolls** (`#floor.scrolls`, spec 001: a floor with more agents than fit at the poorest density), the browser's scrolling wins first: PageDown/PageUp scroll the screen, and change the floor only when the screen is already at the bottom/top edge before the key is pressed (a press that scrolls to the edge does not also change floor). `keyEligible` takes the scroll position as an input. At the first or last floor nothing happens and nothing is announced. The keys are listed in the keyboard help table in `app.js` (as spec 052 FR-084 lists others), with the note that on a Mac laptop they are Fn+Up / Fn+Down. The navigator (spec 074) is unchanged except FR-019. `[IMPLEMENTED]` in part (phase 1): the keys, the eligibility rule and the scroll rule (`test:floornav`, `shots-092` incl. T038); the shortcut-sheet rows are phase 4 (T032). **Changed 2026-10-27 (phase 1):** see *Changes*: the page scrolls the screen itself.
- **FR-012**: Every floor change that the office shows MUST be announced once through `announce()` as "Floor <name>, <n> of <m>", whether made with a button, a key, a navigator choice, or by the app (FR-023). A jump made while a chat covers the office (FR-018) is **not** announced then, so it does not compete with the chat taking focus; it is announced once when the user returns with *Back to the office* and the floor differs from the one last shown. No announcement when the floor does not change. `[IMPLEMENTED]` in part (phase 1): one announcement per change through `announce()` (`shots-092`, text only); the jump under a chat and *Back to the office* is phase 4 (T042).
- **FR-013**: The lift buttons MUST be one tab stop (roving tabindex); Up/Down move between buttons, Home/End go to the first/last, Enter/Space select. Focus stays on the button after the slide and is not moved into the office. `[IMPLEMENTED]` (phase 2) sim: `shots-092-lift` (real key presses).

**Attention on the lift**

- **FR-014**: A lift button of a floor that is **not** the current floor MUST show a **badge** when any agent (a main agent, as `needsMe()` counts it: helpers are not counted by the inbox or the pills) on that floor needs the user: waiting for approval or a question, error, credit or rate limit reached (coffee-break state, spec 068), or a New reply (unread state, spec 052). It reuses the predicate of the inbox and the pills (`needsMe()`, and the unread marker `DurbarUnread`), not a new attention model, and counts per floor of the agent's room. **Hidden folders:** `needsMeOrder()` lists every agent with no `roomShown` filter, so the inbox counts agents of hidden folders today; the badge follows the inbox (floors that are on, hidden folders included) so the badge and the inbox agree, and its tooltip adds "(in a hidden folder)" when every counted agent is in one. **Checked 2026-10-28 (T040, `read:` `renderStats()` uses `visibleAgents()`, which keeps only `roomShown` rooms; not run on the simulator):** the Waiting pill does **not** count agents of hidden folders, the inbox does. The badge follows the inbox, as this rule says, so a badge can count an agent the pills do not; its tooltip then says "(in a hidden folder)". **New reply:** it follows spec 001's unread marker exactly (the one of #774): set when the agent finishes with an unseen reply, cleared only when that chat is shown or by *Mark as read*, not kept across a restart; so the badge's New clears at the same moment as the inbox's New and the desk's own mark. `[IMPLEMENTED]` (phase 2) test: `test:floornav` (`badgeCounts`); sim: `shots-092-lift` (badges equal an oracle built from the desks of the All floors view on every floor; a New reply adds to its floor's badge and leaves it when its chat is shown). One kind per agent: limit (also a coffee break) before error before waiting, then New reply.
- **FR-015**: The badge MUST be readable without colour: a count (each agent once; `9+` past nine) and the words in the tooltip and accessible name ("2 waiting, 1 error, 1 new reply"). It MUST NOT use sound, toast or OS-notification paths (spec 052, unchanged) and MUST NOT reorder buttons. `[IMPLEMENTED]` (phase 2) test: `test:floornav` (`badgeText`, `badgeNum`); the badge is `aria-hidden` and its words are in the button's name.
- **FR-016**: The current floor's button MUST NOT show a badge. A floor that is off has no button (033 FR-010 text stays its only signal). `[IMPLEMENTED]` (phase 2) test + sim as FR-014.
- **FR-017**: Status pills (Working, Waiting, Idle, Errors, Done), the inbox count, the window-title count and the office usage total MUST keep counting the **whole building** (floors on), exactly as today (Q5). A status-pill filter filters the screen of the current floor; its counts do not change with the current floor. **A filter never hides what it counts (FR-027).** `[IMPLEMENTED]` for phase 2's part (sim: `shots-092-lift`, the pills sum to 15 on every floor); FR-027 is phase 4.

**Jumping**

- **FR-018**: Opening an agent by any route (inbox *Open* / *Answer in chat* / `openPanel`, an OS notification via the inbox, the navigator, the list view, the chat strip, the folder filter) MUST set the current floor to the agent's floor if that floor is on, **before** the chat shows, so Back to the office shows that floor; no slide is drawn while the chat covers the office. One function `goToFloor(id, {animate})` does it; `openPanel()` (`app.js`) and the navigator call it.
- **FR-019**: Choosing a **floor** row in the navigator (spec 074) still steps down to that floor's folders with the palette open, as today; the office does **not** move behind the palette. When the palette closes after a floor was entered (Esc included), the office slides to the last floor entered; choosing a folder or chat goes to its floor first (FR-018) and the chat then opens. Reason: moving the page behind an open palette is motion the user is not looking at and would be announced over the palette's own announcements.

**Lobby and the building**

- **FR-020**: The shared lobby (Q4; spec 024 FR-020, 033 FR-020) MUST be drawn on every floor screen at the same place with the same tiles and visitors (agents of **all** floors that are on, never of a floor that is off). Places keep their rules (`+N`, custom places, busy state). `[IMPLEMENTED]` (phase 1) sim: `shots-092` (the same visitors on every floor screen).
- **FR-021**: A visitor whose agent is on a floor other than the current one MUST be shown in the tile without a walk, with its floor named in the tile label ("Terminal: Dana (Client B)"). An agent of the current floor walks as in spec 024. A walk is never drawn across a floor change. `[IMPLEMENTED]` (phase 1) sim: `shots-092` (label names the floor, no walk, no walk across a floor change).

**Persistence, data and safety**

- **FR-022**: The current floor is a display preference of this window (like the detail level): its id in `localStorage`, restored at start if that floor is on, otherwise the first floor that is on. No change to the saved floors file, no IPC, no main-process change, no secrets (033 FR-014/FR-015 unchanged). `[IMPLEMENTED]` (phase 1) sim: `shots-092` (reload, a saved floor that is off).
- **FR-023**: When the current floor is switched off, deleted or stops existing, the view MUST move to the nearest floor that is on (next, else previous) without a slide, announced by FR-012. Switching a floor on, creating one, reordering and moving a folder MUST NOT move the user; **Only** (033 FR-022) makes the chosen floor current. `[IMPLEMENTED]` (phase 1) test: `test:floornav` (nearest floor, a deleted floor); sim: `shots-092` (off, on, Show only, a floor skipped).
- **FR-024** (checked in every phase PR, T037 and the phase tasks): Adapters, permission modes, sessions, approvals and credit caps MUST NOT change. Floors and the lift are renderer-only; nothing Copilot-specific is added (constitution II). `[IMPLEMENTED]` for phase 1: the diff changes no adapter, permission, IPC, preload, saved file or `src/shared` code; the one stored value is the `durbar.floor` key in `localStorage` (checked by `test:floornav`).

- **FR-027**: **Clicking a status pill goes to where its agents are.** When the pill's matches exist on the current floor, nothing moves. When **all** matches are on other floors, the office goes to the floor of the first match in `needsMeOrder()` order (oldest first) and announces the floor (FR-012). The pill filter then stays on while the user changes floors; a floor with no match shows a line "No <status> agents on this floor" with the building-wide count and a *Next floor with <status>* button, never an empty screen. Reason for choosing the jump and not only a message: the click is an explicit request to see those agents, so one click should end on them, and the same two controls (line and button) cover the case after a floor change.
- **FR-028**: **No badge is hidden by the panel's own scrolling.** When the lift panel scrolls (more floors than fit), a badged button outside the visible part is summarized at the panel's top or bottom edge as a pinned row "▲ 1 waiting" / "▼ 2 waiting" (count of badged agents above/below, same words as FR-015); activating it scrolls the nearest badged floor into view and focuses its button. The current button is also kept in view. No limit on the number of floors is introduced by this. `[IMPLEMENTED]` (phase 2) test: `test:floornav` (`edgeSummary`); sim: `shots-092-lift` (a shaft made short by a style, since the simulator has three floors). The row shows "▲ 2" / "▼ 1" and carries the words in its tooltip and name (see *Changes*, 2026-10-28 phase 2).
- **FR-029**: **Changes to other specs.** Each spec this one changes gets a dated line under its `## Changes` (done with this spec, T001): 024 (lobby drawn on every floor screen, visitors of other floors without a walk and with the floor in the tile label), 001 (the lift's width comes out of the office area; density and `check:office` work per floor screen), 074 (activating a floor row moves the office), 052 (shortcut sheet rows; inbox *Open* sets the floor). When a phase is built, each line is updated to say so.
- **FR-030**: **Reuse before adding.** The slide is built on `motion()` and `reducedMotion()`; `swapView()` (spec 052 FR-070, the theme cross-fade) is **not** used, for these reasons: a view transition snapshots and cross-fades the whole page, so the lift panel, top bar and focus ring would need `view-transition-name` handling to stay still; starting a second transition skips the first, so FR-009's retarget from the current position is impossible; and its updates are all-or-nothing DOM swaps, whereas a slide needs two mounted floors. `swapView` stays the right tool for the theme change only. (Phase 3 may revisit this with a measured spike; any change is recorded here.)

**Tests and docs**

- **FR-025**: A pure module `src/renderer/floornav.js` (no DOM; same pattern as `places.js`) MUST hold the rules (next/previous floor that is on, nearest floor after a change, key eligibility, badge counts, announcement text) with a Node test `scripts/test-floornav.ts`. A simulator driver `scripts/shots-092.js` MUST cover the scenarios; `check:office` MUST be extended for floor screens (FR-002) at both sizes. `[IMPLEMENTED]` (phases 1 and 2): `floornav.js` with `test:floornav` (floor and key rules, announcement text, badge counts, edge summary, the All floors view's storage and keys), `shots-092.js` and `shots-092-lift.js`, `check:office` floor screens and the All floors view.
- **FR-026**: Docs are part of the change: README floors text and screenshots (the lift changes the office picture), `docs/` floors pages if any, the keyboard help table, a `changelog.d/` fragment, 033's `## Changes` cross-reference, and `npm run shots:docs` for every linked picture that shows the office.

### Key Entities

- **Floor screen**: the office content of one floor that is on: its rooms and the shared lobby, laid out for the full office area.
- **Lift panel**: the vertical toolbar of buttons, one per floor that is on, with attention badges.
- **Current floor**: a renderer-only id; always a floor that is on while two or more are on.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: With 15 simulated agents on one floor, and with 15 spread over two or three floors, each floor screen passes `check:office` (no overlap, no clipped text, no scrolling of the office, no text under 10.5 px) at 1440x900 and 1280x800 (FR-002, FR-008).
- **SC-002**: A user reaches a floor with a waiting agent through its badge in under 5 seconds without documentation (tried by the owners by hand).
- **SC-003**: The slide itself takes 280-320 ms (read from the animation's own timing, not a wall-clock guess), and in one frame with reduced motion. The cost of the switch (layout and render of the target floor, without the slide) is checked like 033 SC-003 after #454: as a ratio to a same-run yardstick, below the ratio 033 uses (named in `scripts/shots-092.js` when T026 is done), never a fixed millisecond limit on a loaded machine.
- **SC-004**: 100% of badges match the agents that need the user on other floors in the simulator checks (no missed waiting/error/limit/new-reply agent, no badge on the current floor, none for an off floor).
- **SC-005**: PageUp/PageDown change the floor in 100% of office-view cases outside text fields and never inside them; a screen reader gets exactly one announcement per change.
- **SC-006**: With one floor on, `check:office` results and screenshots are identical to before this feature (no regression for the single-floor user).
- **SC-007**: Opening an agent of another floor from the inbox, a notification or the navigator and going Back shows that agent's floor in 100% of simulator cases.

## Assumptions

- Floor management (create, rename, reorder, delete, on/off, Move to floor, Settings > Floors, saved data, IPC) is spec 033 and unchanged.
- If even the best density does not fit one floor's agents, the existing scroll behaviour of spec 001 (`#floor.scrolls`) applies to that screen, per floor.
- #553 (agents ride the lift) and #555 (special floors) are **out of scope** and not blocked: a floor screen is a clean place to hang a per-floor scene, and the lift panel is where a future indicator or ding would go. Nothing here assumes them.
- Verification is on the simulator and with unit tests, 0 AI credits.
- Windows, macOS and Linux behave the same; PageUp/PageDown exist on all three (Fn+Up/Down on a Mac laptop). *[unverified on a real Mac or Windows keyboard.]*

## Changes

### 2026-11-22: the pill tooltip check is steady again (bug #1989, T052)

*Report* (own finding, 2026-11-22): `check-status-tooltip` fails at "after redraw" and "after a pointer event on the floor" (the pill loses `aria-describedby`) on Windows CI and on a loaded Linux machine, on main since #1987 (FR-085). Expected: a status pill hovered by the pointer keeps its tooltip and its description through a top-bar redraw and through pointer events on the floor, every run.

- **Fix at the cause**: the tooltip's pointer state (`hov`, `describe`) must follow the element actually under the pointer after a redraw, and the floor's hover-only binds (FR-085) must never take or drop the tip of a part the pointer is not on. The driver is not loosened: its waits use `until()`, not fixed sleeps.
- **Evidence** (2026-11-22): the cause is not the floor binds or `hov`: `renderStats` redraws the pills through `morphHTML`, whose `syncAttrs` (`app.js`) removes every attribute the new markup lacks, so each redraw wiped the `aria-describedby` that `tooltip.js` had set on the pill that stays; `refresh()` then returned early because the words were the same, so the tooltip stayed shown with the pill unlinked. The simulator redraws the counts on its own clock, so the driver read it unlinked whenever a redraw fell in its wait (always under load; #1987's extra step only widened the window). Fix: `refresh()` puts `aria-describedby` back on every redraw while the tip is shown (an attribute write, no layout read, so spec 097 FR-186 holds). Repro without load: `scripts/test-tooltip.ts` (jsdom, same-words redraw); mutant: remove the line and it fails with *a redraw with the same words keeps the pill described*. `check-status-tooltip` on Linux under `xvfb-run`: before the fix 8 of 10 runs failed, after it 10 of 10 passed; `shots-092-lift`, `test:floornav`, `test:uisuite`, `test:tooltip` pass. Not run on Windows CI.

### 2026-11-20: a hint says which floor the pointer is on (issue #1958, FR-085, T051)

Owner request (Ruben, 2026-11-20): hovering a floor should say which floor it is. He chose both parts below. Details decided by the coordinator under Ruben's delegation.

- **FR-085**: With two or more floors on (the lift shows), the floor gets a hint on hover:
  - **(a) The office.** The empty floor area of a floor screen (not a room head, desk, agent or any control, which keep their own tips) shows the tooltip "<floor name>, floor <n> of <m>", where <n> is the number on that floor's lift button and <m> the floors that are on. In the All floors view (FR-031) it names the floor under the pointer. It uses the office's existing tooltip mechanism, adds no pointer handler per frame, and is not announced by screen readers: the floor is already in the lift's accessible names and the floor-change announcement.
  - **(b) The lift.** A floor button's tooltip (FR-007) starts with the same "<floor name>, floor <n> of <m>", adds " (you are here)" on the current floor (not in the All floors view, where no floor button is current), and then, on a new line, the attention words of FR-015 as today. The accessible name does not change: `aria-current` already says it.
  - With one floor on, or floors off, nothing changes.
- **Reused**: the lift's label code in `renderLift()` and `topDown()` numbering in `floornav.js`; the office tooltip mechanism that room heads use.
  - In the Real office (the Retro arcade included) the floor hint is not shown: it draws its own storeys (`.ro-stag`); if the Real office fails to load and the flat office is drawn, the hint is shown.
  - Hover only: keyboard focus never shows the floor hint (focus keeps the FR-270 tips).
  - The hint stands at the pointer where it entered the floor (a wide element), not under the whole floor (`DurbarTip.bind` option `at:'pointer'`; other callers unchanged).
- **Evidence** (T051): `[IMPLEMENTED]` test: `test:floornav` (the text of `floorHint`: number counts only floors on, "(you are here)", words on the next line, no hint for one floor, an off or unknown floor; six mutants killed); sim: `shots-092-lift` at 1440x900 and 1280x800 (a real mouse over the empty floor shows "<floor>, floor n of 3" in the one-floor view and the room's floor in All floors; a room head, a desk, a button in a head, a helper, the lobby and a place chip keep their own tips; Tab to a desk shows no floor hint and sets no `aria-describedby` on the room or the floor, in one-floor and All floors, while Tab to a room head's button keeps its FR-270 tip; no hint in the Real office; lift tooltips carry the number, "(you are here)" only on the current floor and not in All). `[KNOWN GAP]` read: in All floors the gaps between rooms show no hint; native `title` tooltips of the lift are checked by attribute, not as a picture; touch has no hover.

### 2026-10-31: natural floor numbering in the flat lift and All floors (Q-D closed, T050)

Q-D (below) is answered yes, so the flat lift and All floors now draw the building the way spec 097 FR-116 draws it in Real office, and the two modes agree about which way is up. This replaces Q-A and D3 (Paco, 2026-10-27) with Paco's agreement. FR-006, FR-011, FR-031 and FR-032 and User Story text are amended in place.

- **The lift** (FR-006): top to bottom, *All*, then the highest number down to floor 1 at the bottom. Up/Down move to the button drawn above or below (unchanged code: they follow the buttons as drawn); Home goes to All and End to floor 1, the bottom button (FR-032).
- **The keys** (FR-011): PageUp goes to the next number up (the floor drawn above), PageDown to the next number down. A floor that scrolls still scrolls first: PageDown towards its bottom edge, PageUp towards its top, and the floor changes only from that edge. Arriving by PageUp lands at the bottom edge of the floor above and by PageDown at the top edge of the floor below, as before: the keys keep their physical meaning. No wrap. A key in a text field, select, dialog or menu is unchanged.
- **All floors** (FR-031): the floors are drawn from the highest number at the top to floor 1 at the bottom; inside a floor the folders keep the order they were added.
- **Unchanged**: floor names and numbers (floor 1 is still the first of the Floors list), badges, accessible names, the announcement "Floor <name>, <n> of <m>", FR-023's nearest floor (the next of the list, else the previous one), and the first floor being the one shown when no floor is saved. The Floors panel, the folder select, the navigator and the List view keep list order: they are lists, not the building. FR-034 (the keys only scroll in All floors) is unchanged.
- **Rules live in `floornav.js`**: `keyAction` maps the keys, `topDown` gives the lift's order with each floor's number, `storeysTopDown` the All floors order of the rooms, `arriveEdge` where a floor that scrolls starts.
- **Evidence**: `[IMPLEMENTED]` test: `test:floornav` (keys, `arriveEdge`, `topDown`, `storeysTopDown`); sim: `shots-092` (keys, ends, skipping a floor that is off, the scroll rule, and the select, palette and composer steps now run from Client A, so a key that got through would change the floor: on floor 1 PageDown does nothing and those steps would prove nothing), `shots-092-lift` (order on screen, names, tab stop, Up/Down/Home/End, All floors order), `shots-033`, `shots-033-move`, `shots-074-navigator`, `check:office` (580 checks), all on macOS 26 at 1440x900 and 1280x800; pictures looked at. `[KNOWN GAP]` Arriving by PageUp at the bottom edge of a floor that scrolls is unit-tested only (`arriveEdge`): in `simfloors=ground` only the Ground floor scrolls, and it has no floor below. A real PageUp key and a screen reader were not tried.
- **Relation to spec 097**: its FR-116 says the flat lift is not changed by that delta and its *Open questions* still lists Q-D; those two lines are out of date from this change. They are left for the branches that hold spec 097's changes (PRs 921 and 925), which do not change the lift or the keys.

### 2026-10-31: open question Q-D, natural floor numbering (raised by spec 097, not decided)

The owner (Vikram, 2026-10-31 10:19 UTC) decided that in Real office (spec 097 FR-116) floor numbering is natural: the ground floor (the first floor of the Floors list, number 1) is drawn at the **bottom** of the in-world lift and of All floors, and PageUp goes to the floor drawn above. This spec's D3 (Q-A, Paco, 2026-10-27) puts the first floor at the **top** of the flat lift. Nothing in this spec changes now.

- **Q-D**: should the flat lift and All floors follow natural numbering too (floor 1 at the bottom, PageUp to the next number up, the button order reversed; names, numbers, badges and announcements unchanged)? **Recommendation: yes**, so the two modes never disagree about which way is up and a user who switches modes keeps the same mental building; it reverses D3, so Paco (who chose Q-A) and Vikram decide. Until then the flat lift keeps D3.
- **Q-D answer (2026-10-31 10:27 UTC, Telegram DM)**: Vikram: yes (2026-10-31 10:27). Paco (2026-10-31, relayed by his agent to Vikram's agent): Vikram's call stands. Decided: the work is task T050, recorded in the delta above.

### 2026-10-29: the FR-011 select check does not assume macOS select behaviour (issue #888)

No behaviour change; the app was right and the driver `scripts/shots-092.js` was wrong on macOS. The scheduled *UI on three OSes* run failed only there at "the select used the key": a closed native select changes its choice on PageDown on Windows and Linux but not on macOS, and the app (`floornav.js`: a key inside a select keeps its meaning, platform-independent) never changed the floor. The step now counts PageDown with a keydown listener on `#wsFilter` on every platform (the press reached the select, so the step is not vacuous), asserts the choice changed only off macOS, and on all three asserts the floor is unchanged and nothing is announced (FR-011). `scripts/shots-092-lift.js` does not press keys in a select. Not verified on macOS locally; the scheduled run shows it.

### 2026-10-29: index status text kept from before the fixed status words (spec 021 FR-063)

The `status:` of the specs-index block used to read (moved here unchanged; the block now has one status word and a short note):

> **in progress** 2026-10-28: phase 1 (floor screens, PageUp/PageDown, instant) built on `092-floor-screens`; phase 2 (lift panel, badges, edge rows) and the *All floors* view (FR-031..FR-037, owner 2026-10-28) built on `092-lift-all-floors` (instant changes); slide and jumps (phases 3-4) not built; owner answers Q1-Q7 of issue #782 and Q-A, Q-B (both a) recorded


### 2026-10-27, phase 1 (floor screens; branch `092-floor-screens`)

- **FR-011, the scroll rule: the page scrolls the screen, not the browser.** Measured in the simulator: with the focus on the page body Chromium does not scroll `#floor` on PageDown (the office area is not the page's scroller), so "the browser's scrolling wins first" would leave a floor screen that scrolls stuck. The key handler therefore scrolls `#floor` itself by 87.5% of its height (the browser's page step) while the screen is not at the edge in the key's direction, and changes floor only when it was already at the edge before the press (`floornav.keyAction`: `{scroll}` or `{go}`). The rule the user sees is unchanged; `read:` + `sim:` (`shots-092` T038 scrolls a 1100x430 screen with 15 agents to its bottom, then PageDown changes floor).
- **FR-011, a held key never changes floor** (`e.repeat` is ignored by the rule), so a long press does not rush through the building. Arriving by PageUp lands at the bottom edge of the floor above (by PageDown at the top), so the next PageUp scrolls up through that floor first.
- **Close all / Open all** (the door bar) and its enabled state apply to the rooms of the floor screen shown, not to rooms the user cannot see.
- **A floor screen with a filter that matches nothing** shows "Nothing on <floor> matches the current filter." and the lobby (never a bare empty screen); the pill-filter jump and the *Next floor with <status>* button stay phase 4 (FR-027).
- **Simulator:** `simfloors=1` (`DURBAR_SIM_FLOORS=1`) already spread the folders over three floors; `simfloors=ground` (`DURBAR_SIM_FLOORS=ground`) keeps every folder on the Ground floor with the other two floors on and empty (T010).
- **Existing drivers changed because the office now shows one floor:** `shots-033`, `shots-033-move`, `shots-074-navigator` walk the floor screens (`H.eachFloor`, `H.goToFloor`, PageDown) instead of reading the whole building from one screen; `check-ui-text` uses `simfloors=ground` (three floors on, every agent on the first, so its agent-by-name lookups still find desks); `shots-074-navigator`'s badge-on-scene rule only requires the badge to stay clear of the name on a grown desk (a floor screen with few agents gets grown desks).

### 2026-10-28, owner decision: the lift panel next, and an *All floors* view (Vikram; issue #782; branch `092-lift-all-floors`)

**Why.** After v0.1.1 the owner found floors hard to discover: with two or more floors on, only PageUp/PageDown changes floor and nothing on screen says other floors exist. He asked for (1) phase 2, the lift panel and badges (FR-006..FR-008, FR-013..FR-017, FR-028), built next, and (2) a way to see the whole building at once, as before phase 1. Phase 2 stays as specified above, with these scope notes: the floor change from a lift button is **instant** in phase 2, which already meets FR-010; the slide (FR-009, FR-030) and the jumps (FR-018, FR-019, FR-027) stay in phases 3 and 4, because the slide needs the two-floor mount of T022 and is not a small part of the panel. The *All floors* view is new: **FR-031..FR-037** (next free numbers: `main` ends at FR-030, T042 and SC-007, and no open PR or remote branch touches `specs/092-*`, checked 2026-10-28). It ships **with phase 2**, because its control lives on the lift panel.

- **FR-031, the All floors view.** With two or more floors on, the user MAY choose an **All floors** view: the office shows every floor that is on in one screen, **exactly as before spec 092 phase 1**: one `officeModel()` of all shown rooms, floors from the highest number at the top to floor 1 at the bottom (Q-D; inside a floor, 033 FR-012's order), one shared density, floor tags in room headers (FR-005), one shared lobby with every visitor walking (spec 024). It is built by **reusing the pre-092 path, not a second one**: in this view `curFloorId()` is `null`, so `onScreen()` keeps every shown room and `otherFloor()` finds none, which is the code path `renderOffice()` already takes with one floor on. `layoutKey` carries the view (so a cached one-floor layout is never reused for All floors, and the reverse). The one-floor view (FR-001..FR-003) is the other choice. With fewer than two floors on there is no choice to make and the office is unchanged (FR-004).
- **FR-032, the control: an *All* button at the top of the lift panel.** The lift toolbar (FR-006) gets one more button **before** the floor buttons: visible label **All**, accessible name "All floors, <m> floors", tooltip "Show all floors on one screen". It is part of the toolbar's single tab stop (FR-013: Up/Down move to and from it, **Home goes to All**, End to floor 1, the bottom button, Enter/Space choose it). The button of the view shown carries `aria-current="true"` and the shape or weight cue of FR-007: All in the All floors view (then no floor button is current), else the current floor. Choosing a floor button in the All floors view switches to the one-floor view on that floor; choosing All in the one-floor view switches to All floors. **The lift panel stays shown in the All floors view** (two or more floors on), so the way back is always on screen. Q-A is kept: All is not a floor and has no place in the building; it sits above the top floor only because the top of the toolbar is where a reader starts, and PageUp never reaches it (FR-034). Q-B is kept: floor buttons still show their position number; All shows a word because it is not a position. The button is at least 28x28 px with text at least 10.5 px (FR-006); the panel's width is the wider of the floor buttons and All, and FR-008 measures it with All present.
- **FR-033, density and the 15-agent rule in All floors (measurable).** In the All floors view the density is chosen from the agents of **all floors that are on**, i.e. 033 FR-011 as written, and the 15-agent legibility rule (spec 001) MUST hold for **all floors on together**, **with the lift panel's width taken out of the office area** (FR-008): with `DURBAR_SIM=15` and `simfloors=1` (15 agents over three floors on) and `simfloors=ground` (all 15 on one floor, two empty floors on), the All floors view MUST pass `check:office` at **1440x900 and 1280x800**: no overlap, no clipped text, no text under 10.5 px, `#stage` `data-fit="ok"` and `#floor` not scrolling, floor tag on every room header. The check records the density (`#stage` `data-d`) and compares it with the same agents without the panel (the pre-092 measure), so the panel's cost in All floors is a number in the spec, not a guess. **If a case fails at 1280x800, phase 2 does not merge**: the gap goes to the owner with the numbers (as FR-008's). **Measured 2026-10-28 (T046, sim: `check:office` `OFFICE_ONLY=allfloors`), all four cases pass, the panel 40 px wide (also with the first 47 px version), and the panel costs no density step:** 1440x900, 15 spread: card/h3 with and without the panel; 1440x900, 15 on one floor: card/h1 with and without; 1280x800, 15 spread: mini/h3 with and without; 1280x800, 15 on one floor: mini/h1 with and without (`fit=ok`, no overlap, smallest text 10.5 px). Default theme and the simulator's fonts only.
- **FR-034, PageUp/PageDown in All floors.** In the All floors view the keys **do not change floor or view**. If the office scrolls (`#floor.scrolls`), they scroll it by the same page step as FR-011's scroll rule (`floornav.keyAction` returns `{scroll}` or nothing); otherwise they do nothing and announce nothing. Reason: the whole building is already on screen, and leaving All floors is an explicit choice on the lift (FR-032), never a side effect of a key the user may press to scroll. Key eligibility (text fields, dialogs, menus, palette, modifiers, held key) is FR-011's, unchanged.
- **FR-035, how the rest behaves in All floors.**
  - **Badges** (FR-014..FR-016, FR-028): no floor button shows a badge, because every floor is on screen (the rule of FR-016 for the current floor, applied to all); the edge rows of FR-028 show nothing. Pills, inbox count, window title and usage total are whole-building as always (FR-017).
  - **Status-pill filter and folder filter**: filter the whole office, as before phase 1. FR-027's jump and its "No <status> agents on this floor" line do not apply (every match is on screen); a filter that matches nothing shows the existing empty-filter line of the whole office.
  - **Show only** (033 FR-022): switches floors on and off as today and makes the chosen floor current (FR-023); the view choice is **not** changed by it. With one floor left on there is no lift and the office is the one floor; when a second floor is switched on again, the remembered view applies (All floors if it was chosen). Reason: the view is a display preference like the detail level; which floors are on is data (033).
  - **Floors switched off, deleted, reordered, created; a folder moved** (FR-023): the view stays All floors; the current floor is still kept up to date in the background (nearest floor that is on) so that choosing a floor button or a later one-floor view starts from a valid floor. No announcement, since nothing the user sees moves to another floor.
  - **Jumps** (FR-018, FR-019; phase 4): in the All floors view, opening an agent from any route **does not change the view** (its floor is on screen) and sets no current floor; *Back to the office* shows All floors. Choosing a **floor row** in the navigator is an explicit floor choice: when the palette closes, the office switches to the one-floor view on that floor (FR-019). A folder or chat row keeps All floors. Phase 4's `goToFloor()` MUST honour this (T048).
  - **Lobby and walkers** (FR-020, FR-021): every visitor walks as in spec 024, since every floor is on screen; no tile label names a floor.
  - **Close all / Open all** (phase-1 *Changes*): apply to every room on screen, as before phase 1.
  - **Empty floors**: a floor that is on with no rooms adds nothing to the screen (as before phase 1); its button stays on the lift.
- **FR-036, announcements.** Choosing All floors announces once "All floors, <m> floors" through `announce()`; leaving it announces the floor as FR-012 says. Choosing the view already shown announces nothing. The switch between views is **instant** in every phase (no slide, no fade): a slide moves between two floors of one building and has no meaning between "one floor" and "the whole building" (FR-009 and FR-010 apply to floor-to-floor changes only).
- **FR-031..FR-037 status** (2026-10-28): `[IMPLEMENTED]` on `092-lift-all-floors` except FR-035's *Jumps* (phase 4, T048). test: `test:floornav` (`viewOf`, `readView`/`writeView` with a storage that throws, keys in the All view, no badges in it, source checks); sim: `shots-092-lift` (All by mouse and keyboard, the reload, PageUp/PageDown, Show only and a floor off in All, the Waiting pill in All, lobby labels), `check:office` (FR-033).
- **FR-037, default, persistence and safety.** The **default is the one-floor view** (Paco's design, phase 1). The user's choice is remembered as a display preference of this window, like the current floor (FR-022): `localStorage` key `durbar.floorView` with the value `all` (All floors) or absent / any other value (one floor), read at start and written on every change, wrapped in `try`/`catch` like `durbar.floor` (storage blocked: the default, no error). No change to the saved floors file, IPC, preload, main or `src/shared`; FR-024 is unchanged except that the stored values are now the two keys `durbar.floor` and `durbar.floorView`. **Themes** (specs 035-040): the All button uses the same semantic tokens and sizes as the floor buttons; `test:theme` refuses literal sizes. Nothing here is theme-specific.
- **SC-008**: In the All floors view, `check:office` passes at 1440x900 and 1280x800 with 15 agents over three floors on and with 15 on one of three floors, the lift panel shown (FR-033), and the measured density with and without the panel is written in this spec.
- **SC-009**: Switching between All floors and a floor, by mouse and by keyboard on the lift, works in 100% of simulator cases; the choice survives a reload; PageUp/PageDown never change the view or floor in All floors; a screen reader gets exactly one announcement per switch (FR-032, FR-034, FR-036, FR-037).
- **FR-001, FR-006, FR-007, FR-013, FR-016, FR-022, FR-024 are refined by FR-031..FR-037** as stated there; the text above them is kept and read with this delta. 033 FR-011 applies as written in the All floors view (033 `## Changes`, 2026-10-28 line).

### 2026-10-28, phase 2 built (lift panel, badges, All floors; branch `092-lift-all-floors`)

- **FR-028, the edge rows show an arrow and a number**, "▲ 2" / "▼ 1": the panel is 40 px wide, so the words ("2 waiting, 1 error") are in the row's tooltip and accessible name, as on the badges (FR-015). The rows are not in the toolbar's tab order (`tabindex="-1"`): a keyboard user reaches every button with the arrows, which scroll it into view, and each button's name carries its badge's words.
- **The panel is 40 px wide, not 47** (review of the retaken `033-floors-on-1440x900.png`): at 47 px the office area at 1440x900 was 1393 px and the lobby's Bank tile dropped its visitor's words ("Om" for "Omar until you rai…"); from 40 px down it keeps them (measured on the simulator: 47 px loses them, 40/36/30/20 px keep them). The Postbox tile loses its name at any width above about 10 px (it is named only at 1430-1440 px), which is spec 024's own step: `main` shows the same tile at 1280x800 without a lift. The badge sits on the button's top-right corner (6 px above, 4 px past its edge) and never covers the number; the buttons are 9 px apart so a badge does not touch the button above.
- **One kind per agent on a badge:** limit reached (also a coffee break, spec 068) before error before waiting; a New reply counts only an agent that needs nothing else. Each agent counts once (FR-015).
- **A stale layout probe:** an empty floor screen skips the layout search, so the hidden layout probe kept the width of the last search; when the panel came or went (or the window narrowed) it made `#floor` wider than its box (found by `check:office` floor screens). An empty screen now resizes the probe too (`renderOffice`).
- **`check:office` floor screens** compare each floor's density with the same agents alone with the floor tag **and the lift panel** hidden, and print the per-floor numbers with the panel (FR-008).
- **announce() keeps the last text of 60 ms** (spec 052): laying out the whole building can take a few hundred ms under xvfb, so `shots-092-lift` waits for each change's announcement before the next change. A user who presses lift buttons faster than that hears only the last floor, which is the intended behaviour.

## Known gaps (honest limits)

- `[KNOWN GAP]` Phases 1 and 2 are built; the slide (phase 3) and the jumps (phase 4) are not. A floor change is instant, and `Back to the office` after opening an agent of another floor shows the floor that was current, not the agent's (phase 4).
- `[KNOWN GAP]` The feel of the slide (300 ms, ease) can only be judged by hand in a real window; the simulator checks the duration, not the feel.
- `[KNOWN GAP]` Not tried on a real Mac or Windows machine, nor with a screen reader (announcements are verified only as text sent to `#srAnnounce`).
- `[KNOWN GAP]` The Waiting pill's treatment of hidden folders (it leaves them out, the badge and the inbox count them) is read from the code, not run on the simulator (FR-014, T040).
- `[KNOWN GAP]` The lift panel and the All floors view (phase 2) are measured with three floors, the default theme and the simulator's fonts only; more floors, other themes' fonts and a real screen reader are not tried.
- `[KNOWN GAP]` A floor holding more agents than fit even at the poorest density scrolls, as the office does today.
- Out of scope: #553, #555, per-floor lobbies, horizontal paging, changing what floors group or how they are saved.

## Changes 2026-10-31: doors removed (pointer, spec 017 T024)

Spec 017 FR-029 (owner decision, no doors) removed the Office with cabins layout, the desk door button, meeting-room signs, room door plates, **Close all** / **Open all**, door-held schedules and the door refusal of remote control, and `door-art`, `--door-*` and the door words of the theme contract. Any requirement in this spec about those (door plates, plate totals or siren, door signs, collapse, Close all / Open all, the `door` field) no longer applies and is kept as a record; Hide folder, floors and the plain status word stay. See spec 017's table of what was lost and what remains.

## Changes 2026-11-24: the tip comes back when the window gets its focus back (bug, issue #2093; T496; amends spec 001 FR-270 and FR-085's step in `shots-092-lift`; no new FR)

**Defect.** `shots-092-lift` failed its step "keyboard focus in a room head keeps its own tip (FR-270)" with an empty tip once on a real Mac (two Electron windows at once) and once in a Windows CI shard. Diagnosis (issue #2093, comment of 2026-11-24): the step reads once after the Tab and nothing in it checks the window's focus; `tooltip.js` hides the tip and clears its focus state on the window's `blur` and showed it again only on a new `focusin`. A window blur between the Tab and the read gives the empty tip (forced: it stays empty after 1.5 s); not reproduced in 16 natural runs. For a keyboard user it is a small gap in the app too: tab to a room head (the tip shows), switch to another window (the tip hides), come back: the same control has the keyboard focus and its tip stays hidden until the focus moves.

**Decision (my call under Vikram's standing delegation, 2026-11-15 00:28 UTC, with the coordinator's yes of 2026-11-24).** (a) *App:* when the window gets its focus back and the focused control is one that shows a tip under keyboard focus (`:focus-visible`, a bind that is not hover-only), `tooltip.js` shows its tip again, the same rule as `focusin` (FR-031: reuse; no new timer; nothing for a pointer focus or when nothing is focused). Every place that uses the module gets it: the status pills, the floors panel's focus buttons, the room heads and the Real office signs, the floors' own tips, the rail's group heads and rows. (b) *Driver:* on a failure of the tip step `shots-092-lift` prints `document.hasFocus()`, the active element, the tip state and the window's blur and focus events, and says "the window lost the OS focus" as an environment problem when it did (the helper of `check-097-drag`, `scripts/drag-focus.js`, reused); the step still fails (no reread until green). A new case blurs the window and gives it its focus back and expects the tip back, and no tip when nothing is focused.

**Checks.** `shots-092-lift` (Mac, one Electron): red on `main` at "the tip comes back when the window gets its focus back", green with the fix; the mutant that drops the `focus` handler in `tooltip.js` dies at the same assert. A real mouse click on a button in a head (pointer focus, not `:focus-visible`) then blur and focus of the window shows no tip (mutant: the `:focus-visible` guard removed dies there); `test:tooltip` (jsdom) covers the same through the module for every bind, plus a hover-only bind (`at: 'pointer'`) showing no hint (mutant: `find(a)` without the keyboard flag dies there). `test:pointer-log` (the helper keeps its drag text; the new label).

**Not verified.** The Windows CI sighting (its log has no state: the new prints will tell next time); a real window switch (the case fires the page's `blur` and `focus` events, as the OS does); every bind driven by its own case (only the room head is driven; the others share the code).

## Changes 2026-11-28: `shots-092-lift` asks for the window focus before the room-head tip step (issue #2167; T608; driver only, no FR)

**Defect.** The step "keyboard focus in a room head keeps its own tip (FR-270)" failed its first try twice on the Windows UI shards with `the window lost the OS focus during the room-head tip step (blur at ... ms): an environment problem on a shared desktop, not a missing tip`, and passed on the retry: three drivers share one desktop and a neighbour's window takes the OS focus, so the Tab to the head fires no focusin and the tip does not show. The product is right (T496).

**Decision (family of issue #2167, the same as T604 and T606).** Before the Tab to the room head the driver blurs the window on purpose (`H.loseFocus()`, through `H.forceBlur`, which asserts the page reports no focus (the setup is valid; on Windows only, where a window keeps the focus on `blur()`, a refused blur prints one `[focus]` skip line and the step goes on in full); `LIFT_BLUR=0` turns it off), then asks for the real focus by state (`H.needFocus`, not the sticky emulation) and empties the blur and focus log, so a later failure names only a loss the driver did not cause. Mutant `LIFT_MUTANT=nofocus` skips the ask and dies at the Windows run's text. No app change.

## Changes 2026-12-05: `shots-092-lift` repeats the room-head tip step when a neighbour window takes the focus after the ask (issue #2167; T705; driver only, no FR)

**Defect.** After T608 the step "keyboard focus in a room head keeps its own tip (FR-270)" still failed its first try on the Windows UI shards in 15 of 48 Windows shard jobs read (UI runs from 2026-12-03 16:53 UTC to 2026-12-05, 21 runs; the retry passed each time) with `the window lost the OS focus during the room-head tip step (blur at about 1500 ms)`: the blur arrives after the driver's ask, during the Tab and the settle. The product is right (T496).

**Decision.** When the tip is missing and the focus log holds a blur the driver did not make, the driver asks for the real focus again (`H.needFocus`) and repeats the Tab to the room head, at most 3 tries, each named on a `[tip-step]` line. A miss with no blur fails on the first try as before (a missing tip is never retried). `LIFT_MUTANT=steal` makes a blur after every Tab: it must die with the environment text after 3 tries. No app change.
