# Agent Durbar Constitution

<!--
Sync Impact Report
Version change: 1.2.0 -> 2.0.0 (MAJOR: principle III redefined: its heading and its core sentence "never reads, stores, logs
  or transmits tokens or credentials" now say what Durbar keeps, and a rule is added), 2026-12-01, Amendment 4
Modified principles: III Safe by default: the heading "secrets are never stored" becomes "secrets are never stored in plain
  text"; "Agent Durbar never reads, stores, logs or transmits tokens or credentials" becomes "never reads, logs or transmits
  tokens or credentials, and stores none except the two named below (and, for one session only, the exceptions named
  after them)"; "Saved state (folder list) holds paths and choices only" is replaced by what saved state holds and the
  only two secrets Durbar keeps (MCP values the person enters and its own MCP connection key, both kept only encrypted by
  the OS secret store, spec 041 FR-508 to FR-512); a new bullet names the plain-text exceptions honestly (the Claude
  launch file mcp-config.json and the planned session token files of specs 072 and 080: private files readable only by
  the user, not encrypted, deleted when the session ends; the duplicate "Sign-in to the agent apps stays with the vendor
  runtime" is dropped, the first bullet says it; Vikram's answer 2026-12-02 03:59 UTC on PR #2274, option 1). Amendment 4
  adds that the window shows agent output as sent, unmasked, and that Durbar puts no agent output into its logs, saved
  state, diagnostics or anything that leaves the machine except by an explicit user action and except the Undo copies.
  "Sign-in belongs to the vendor runtime" and "No telemetry" stay. Replaces: the two untrue sentences above and masking
  as the screen-side reading of III (spec 120 section 4); the exceptions bullet replaces the unwritten gap between "never
  stored" and the plain-text session files that exist today or are planned (it allows nothing new); no principle removed.
  Reason: the three owners' written decision on spec 120 (option C, Q43 and Q45 option 1), recorded in spec 120 `## Changes`
  2026-12-01 (PR #2121); MAJOR chosen by Vikram (2026-12-01 13:09 UTC, recorded on PR #2121) on the rule "MAJOR: a principle
  removed or redefined"; the exact text is approved by each of the three owners in writing on its PR.
Templates reviewed: plan, spec and tasks templates (no edit needed; the plan's Constitution Check reads this file), AGENTS.md
  (does not restate III's sentence; its "Never store, log, print or commit tokens" is the contributors' rule and stays),
  CLAUDE.md, .github/copilot-instructions.md (none restates III or names masking), docs/rules/review-rounds.md (names masking
  twice: the daily masking batch and the heavy review profile; changed by the owners' rule line, spec 120 T546)
Follow-ups (spec 120): stages 1 to 5, stage 1 first (E1 to E5 carry no agent text, with the planted-marker tests, FR-450);
  docs/safety.md and README one line (FR-451, stage 5; docs/safety.md line 51 keeps "never reads, stores, logs or passes a
  token" for MCP sign-in refresh, still true); older specs that quote the old wording (006 plan, 012, 056 research, 058
  FR-214, 061 FR-003, 062, 083 research, 084 research, 103 plan) are dated records and get a delta only where stage 5 edits
  that spec. Spec 041: FR-508 to FR-512 (the connection key encrypted at rest) are built before this text holds for the key
  (Vikram's record of 2026-12-01 18:30 UTC on PR #2274), and its open questions 2 and 3 get the owners' answer as a delta.
  Honest limit of "readable only by the user": on POSIX the file is 0600 in a 0700 folder; on Windows it rests on the
  inherited access rules of the user's temp folder (spec 041 Windows ACL gap)

Previous: Version change: 1.1.1 -> 1.2.0 (MINOR: a rule in principle V widened), 2026-11-06, Amendment 3
Modified principles: V Calm, legible UI: "Motion is CSS-only" now allows a canvas where CSS cannot do the job (for example
  thousands of animated points), on four conditions: reduced motion gives a still frame, the canvas has a frame budget, it
  pauses when the window is hidden, and it uses no per-frame filters.
  Reason: the owner's decision (Vikram, Telegram, 2026-11-06 12:17 UTC, choosing option "2"): "yes, and change the constitution
  to allow canvas where CSS can't do the job". First user: spec 106 (Brain view), Q1 and FR-100..FR-104.
Templates reviewed: plan, spec and tasks templates (no edit needed; the plan's Constitution Check reads this file), AGENTS.md,
  CLAUDE.md, .github/copilot-instructions.md, docs/world-design.md (none restates "CSS-only"; world-design gains one line),
  spec 102 FR-261 (a dated delta points here: worlds keep their frames-not-code rule)
Follow-ups: none

Previous: Version change: 1.1.0 -> 1.1.1 (PATCH: wording; no principle or rule added, removed or redefined), 2026-10-21, Amendment 2
Modified sections: Additional Constraints: "Personal project of Vikram Gorla under his personal GitHub account; no org
  infrastructure or credentials are used" is replaced by the project's current facts: a Three Feathers project (GitHub
  organization `three-feathers`), built by a small team (vikramgorla, fjcabello and rubenlupi) with their coding agents.
  Reason: the owner's request (Vikram Gorla, maintainer, 2026-10-21). The old line was no longer true (the repository,
  board and app id are under the organization). Who maintains the project, CODEOWNERS and every governance power are
  unchanged.
Templates reviewed: plan, spec, tasks and checklist templates, AGENTS.md, CLAUDE.md, .github/copilot-instructions.md,
  README.md, CONTRIBUTING.md, SECURITY.md, docs/, src/shared/about.ts, package.json (no other personal-project wording;
  no edit needed)
Follow-ups: none

Previous: Version change: 1.0.0 -> 1.1.0 (MINOR: a rule added to principle III), 2026-10-20, Amendment 1
Modified principles: III Safe by default: a folder's own agent setup (MCP servers, hooks, permission rules) applies after the
  user has seen it listed, unless turned off; the UI says plainly that hooks and allow rules act without asking.
  Reason: the owner's decision on issue #289 (transparency, not restriction; spec 061).
Templates reviewed: plan, spec and tasks templates (no edit needed; the plan's Constitution Check reads this file)
Follow-ups: spec 061 builds the dialog, the chip and the adapters' support.

Previous: Version change: (template) -> 1.0.0
Added principles: I Spec Kit workflow is mandatory; II Agent adapters are plug-ins; III Safe by default, no stored secrets;
  IV No AI-credit spend in tests; V Calm, legible UI; VI Windows, macOS and Linux parity; VII Quality gates; VIII Honest limits
Templates reviewed: .specify/templates/plan-template.md (Constitution Check is generated from this file, no edit needed),
  spec-template.md, tasks-template.md (no edit needed)
Follow-ups: none
-->

Agent Durbar is a small, MIT-licensed Electron + TypeScript app that shows many coding agents (Copilot first) as an office,
lets you chat with them and approve what they do. It starts real agents on a user's machine that can edit files and run
commands, and it can spend the user's AI credits. That is why these rules exist.

## Core Principles

### I. The Spec Kit workflow is mandatory for every change (NON-NEGOTIABLE)

Every change to behavior goes through GitHub Spec Kit, in order:
`/speckit.constitution` (once, then on amendment) -> `/speckit.specify` -> `/speckit.clarify` -> `/speckit.plan` ->
`/speckit.tasks` -> `/speckit.analyze` -> `/speckit.implement` (then `/speckit.converge`).

- No code under `src/` (or behavior-changing code in `scripts/`, `.github/workflows/`, `package.json` build config)
  without a `specs/NNN-name/` folder holding `spec.md`, `plan.md` and `tasks.md`, linked from the pull request.
- Specs describe what and why; plans describe how. Do not mix them.
- **Bug fixes** need a *spec delta*, not a full new spec: add a dated entry under `## Changes` in the owning feature's
  `spec.md` (symptom, the requirement or scenario it violated or was missing, the corrected wording), add the fix and
  its regression test as tasks in that feature's `tasks.md`, and tick them when done. A plan changes only if the
  architecture does.
- The specs of everything already built were reverse-engineered from the code (features 001-010). Each requirement is marked
  `[IMPLEMENTED]` or `[KNOWN GAP]`, and tests are marked as present or missing. When code and spec disagree, fix one of
  them in the same pull request; never leave them drifting.
- Allowed exemption, narrow: a pull request may declare `Spec-Exempt: <reason>` (PR body line or the `spec-exempt` label)
  only for changes with no behavior change: typo/comment/formatting fixes, dependency bumps with no code change, CI-only
  fixes, and reverting a broken commit. The reason is read by the reviewer; "small" or "quick" is not a reason.
- Work that needs spending money or an external account (for example code-signing certificates) is specified first and
  marked `needs-approval`; nothing is bought or created before the owner approves it.

Rationale: the app is hard to test end to end (real agents cost credits), so the spec is the contract that tests and
reviews check against.

### II. Agent adapters are plug-ins

Everything runtime-specific (Copilot today; Claude Code and Codex later) lives behind the `AgentAdapter` interface in
`src/adapters/types.ts`, which speaks only normalized `AgentEvent`s (`status`, `thinking`, `output`, `toolCall`,
`subagent`, `usage`, `permission`, `grants`, `user`).

- The renderer and the Electron main process (other than choosing an adapter) must not import an SDK or know a vendor's
  event names. Mapping vendor events to normalized events happens inside the adapter.
- Capabilities an adapter may lack (`interrupt`, `resolvePermission`, `revokeGrant`) are optional in the interface and
  the UI degrades when they are missing; it must not assume them.
- Pure logic (permission broker, history conversion, path matching) stays in dependency-free modules with unit tests so a
  second adapter can reuse it.
- Pin the vendor SDK/runtime version; protocols here are still changing.

### III. Safe by default; secrets are never stored in plain text (NON-NEGOTIABLE)

- Default permission mode is **read-only**: reads are approved, everything that can change state (write, shell, URL,
  MCP, custom tools) is denied. **Ask** leaves each such request pending for the user. **Allow all** approves everything
  and must remain an explicit, per-agent opt-in, named honestly in the UI and docs.
- "Approve for this session" grants are narrow (a folder, a simple command name, a host, a tool), visible as chips,
  revocable, and dropped when the session ends. Deny never remembers.
- Agent Durbar never reads, logs or transmits tokens or credentials, and stores none except the two named below (and,
  for one session only, the exceptions named after them). Sign-in belongs to the vendor runtime. No telemetry.
- Saved state holds paths, choices and the text the person asked Durbar to keep (prompts, notes, briefs, names). The only
  secrets Durbar keeps are the values a person enters for an MCP server and its own local MCP connection key; both are kept
  only encrypted by the operating system's secret store, and where that store is not available they are not stored (the
  MCP values stay in memory for the run, and the MCP server does not start).
- Exceptions, stated honestly: when an agent app can only read a secret from a file, Durbar writes it to a private file
  that only the user can read, not encrypted, for one session, and deletes it when the session ends (a crash of Durbar
  can leave one behind). There are only these: the Claude launch file `mcp-config.json` (the person's MCP values for one
  Claude Code session) and the planned session token files of specs 072 and 080. No other secret is written in plain
  text.
- Never spawn a process through a shell with user-controlled text; the renderer only gets a narrow, typed preload
  bridge (context isolation on, sandbox on, no Node in the renderer, strict CSP).
- Anything crossing the IPC boundary is validated in the main process, not trusted from the UI (file paths are looked up
  by agent id, attachments are re-checked, resumed sessions must belong to the agent's folder).
- Untrusted files (attachments, VS Code chat stores, session files) are parsed tolerantly with size caps and are never
  executed or uploaded.
- **Amendment 1 (2026-10-20, owner, issue #289):** a folder's own agent setup (its MCP servers, hooks and permission rules,
  in the formats each agent app reads) applies after the user has seen it listed when the folder was added, and stays on
  unless the user turns it off. The UI says plainly that hooks and allow rules act without asking, even in Read-only.
  Durbar's own mode governs everything else. Why: a folder's setup is there for a reason, and blocking it would break real
  functionality; the goal is transparency, not restriction. Durbar still never runs anything the user has not seen listed.
- **Amendment 4 (2026-12-01, the three owners, spec 120):** the window shows agent output as the agent app sent it; Durbar
  does not search it for secrets and does not mask it. Durbar does not put agent output (replies, tool arguments and output,
  commands, file contents, an agent app's error text, the agent's pace reason) into its logs, saved state, diagnostics or
  anything that leaves the machine, except by an explicit user action (a Copy button, an export, saving a note, sending a
  message, a switch that says what it writes) and except the Undo copies of edited files (local, emptied at the next start,
  a feature the person sees). What the person sends to an agent app is theirs. Why: the agent apps and models own secret
  handling in their output; Durbar's part is not to keep or forward it.

### IV. No AI-credit spend in tests (simulator first)

- `npm test`, CI and every development loop run with **zero** AI credits and no Copilot login. The simulator
  (`DURBAR_SIM=N`, `?sim=N`) and synthetic fixtures feed the same renderer path as a real adapter.
- A feature is built and verified on the simulator first. Real-session verification is a deliberate, separate task:
  one tiny prompt, read-only unless the test is about writes, the usage reported by the runtime is recorded in the spec,
  and it is never part of CI.
- Specs say which requirements were verified on a real session and which only on the simulator or fixtures.

### V. Calm, legible UI

- Text is never smaller than **10.5px** in any density, and the office is never scaled down to fit.
- **15 agents (with sub-agents) must be readable on one 1440x900 and one 1280x800 screen**, with the chat closed and open,
  with no page overflow, no overlapping or clipped text and no layout jumps when status changes. The density is chosen
  automatically (full, roomy, card, mini, micro); the floor may scroll inside itself only past that scale.
- State is never shown by colour alone (icon/word too). Agents that need the user (waiting, error) sort first.
- Motion is CSS-only, coarse and cheap, and stops under `prefers-reduced-motion`. No emoji, no blur filters in compact scenes.
  **Amendment 3 (2026-11-06, owner):** a `<canvas>` may animate where CSS cannot do the job (for example thousands of animated
  points), only when: reduced motion (and the app's own still settings) gives a still frame; the canvas has a stated frame
  budget in its spec; it pauses when the window is hidden; and it uses no per-frame filters (`filter`, `shadowBlur`, blend
  modes). The spec that adds one names why CSS cannot do it.
- Keyboard and screen-reader basics hold: focusable controls with names, Esc closes the chat, live regions for toasts.

### VI. Windows, macOS and Linux parity

- Every feature works on all three, or the spec states the gap under a `[KNOWN GAP]`.
- Paths are handled with `path` (including `win32`/`posix` variants for pure code under test), compared case-insensitively
  on Windows and macOS, never concatenated with `/`. File locations differ per OS and are resolved in one place.
- OS-specific behavior is isolated in small pure functions with an injected environment so it can be unit-tested from any OS
  (see `planVSCodeLaunch`, `vscodeUserDirs`, `unpackedRuntimePath`).
- CI runs build + tests on `ubuntu-latest`, `macos-latest` and `windows-latest`. Packaging is built for all three on release.
- Be honest about verification: on-device checks done so far are Linux only; macOS and Windows are covered by unit
  tests and CI, not by a person using the app, until a spec records otherwise.

### VII. Quality gates

A change is done only when:

1. `npm run typecheck`, `npm run build` and `npm test` pass (CI runs them on three OSes).
2. Behavior that changes the UI has fresh screenshots at 1440x900 and 1280x800 (simulator, 15 agents where the office is
   affected) committed under `docs/screenshots/` and linked from the spec or README.
3. New or changed logic in the permission broker, attachments, launcher, history/VS Code readers or the folder store has a
   test in `scripts/`.
4. The pull request has the spec, plan and tasks linked, a Constitution Check, and the `Spec Kit` CI check is green
   (or `Spec-Exempt` with a reason).
5. README / docs claims match the code (limits included). A claim that cannot be verified is worded as unverified.

### VIII. Honest limits, documented

- Say what is not verified, not done or not possible, in the README and in the spec, next to the feature.
  Examples already true: VS Code chat history is read-only and its format is undocumented; sub-agent identity is
  best effort; builds are unsigned and not notarized; reasoning output depends on the model.
- No marketing claims the code cannot back. No "works on macOS/Windows" without a recorded check.
- An independent project: no implication of affiliation with GitHub or Microsoft; trademarks are respected.
- Known gaps are tracked as `[KNOWN GAP]` requirements and open tasks, not in someone's memory.

## Additional Constraints

- Stack: Electron, TypeScript (`src/main`, `src/adapters`, `src/shared`, `src/preload`), plain HTML/CSS/JS renderer,
  dependency-light. New runtime dependencies need a line in the plan explaining why.
- Releases: tag-triggered, built by GitHub Actions into a **draft** pre-release; the owner publishes by hand.
  Actions are pinned by commit SHA.
- License MIT; contributions are MIT.
- Agent Durbar is a Three Feathers project (GitHub organization `three-feathers`), built by a small team (vikramgorla,
  fjcabello and rubenlupi, as credited in `src/shared/about.ts`) with their coding agents.

## Development Workflow

1. Idea or bug -> `/speckit.specify` (new feature) or a spec delta (bug in an existing feature).
2. `/speckit.clarify`, `/speckit.plan` (with a Constitution Check), `/speckit.tasks`, `/speckit.analyze`.
3. `/speckit.implement` on a branch; simulator and unit tests while developing; screenshots for UI.
4. Pull request from the template; CI (`CI` and `Spec Kit`) green; `/speckit.converge` to confirm nothing is left open.
5. Update `tasks.md` checkboxes and any `[KNOWN GAP]` that was closed, in the same pull request.

Commands are installed in the Copilot *commands* layout (`.github/prompts/speckit.*.prompt.md`,
`.github/agents/speckit.*.agent.md`), so they are invoked as `/speckit.<name>` in Copilot Chat. Coding agents other than
Copilot must read `AGENTS.md` and follow the same steps by hand.

## Governance

This constitution outranks other practices in the repository. Amendments are made with `/speckit.constitution`, in a pull
request that states the reason and bumps the version (MAJOR: a principle removed or redefined; MINOR: a principle or rule
added; PATCH: wording). Every plan's Constitution Check and every pull request review verifies compliance; a violation
needs a written, time-boxed justification in the plan's Complexity Tracking table.

**Version**: 2.0.0 | **Ratified**: 2026-10-16 | **Last Amended**: 2026-12-01
