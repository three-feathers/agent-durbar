# Tasks: 120 Remove masking as app functionality (accepted 2026-12-01)

**Input**: [spec.md](spec.md), [plan.md](plan.md). **The three owners agreed to option C in writing (2026-12-01, spec `## Changes`); no stage from 1 on starts before T546 and T548 merge.** One PR per stage, in order; tests first; 0 AI credits. Numbers T545..T575, FR-441..FR-460 and Q42..Q45 were reserved for this spec by the coordinator on 2026-11-24 and checked with `npm run specs:numbers` against `origin/main` and the open PR heads.

## Stage 0: decision (owners)

- [x] T545 The three owners' written decision (A, B or C) recorded under `## Changes` with the date and where each said it; on A or B this spec is marked `superseded`. [section 7] Done 2026-12-01: option C, spec `## Changes`.
- [x] T546 Owners' rule line: no new masking work, no daily masking batch, spec 119 paused (a one-line `AGENTS.md` change by the owners, naming the rule it replaces, FR-063). [section 5 stage 0]
- [ ] T547 Each stage PR (1 to 5) keeps the two advisory fixes untouched (#1383: `claudeMdPrompt`, `claudeMdNodeIo`, `notPath`; #1416: `agents:selectProfile`, `readAgentFile`, `hashAgentFile`, `shownSha`, `AgentTrustStore`, `claudeAgentOfBytes`, `listClaudeAgents`, `claudeAgentDirs`, `linkedInProject`, `linkedBelow` and the confirmation paths) and runs `test-agentconfirm.ts`, `test-adapter-contract.ts`, `test-claude-adapter.ts` and `test-agentprofiles.ts` green; a stage that edits `test-claude-adapter.ts` changes only its masking asserts. [FR-452]
- [x] T548 Constitution amendment PR with `/speckit.constitution` (principle III's heading and third bullet; version MAJOR 2.0.0, approved by the three owners 2026-12-05; Sync Impact Report), text of spec section 4. [section 4]
- [x] T549 Paco's and Ruben's written agreement on the decision and on Vikram's answers to Q42 to Q45 (all option 1, 2026-11-24), recorded in the spec. [section 6] 2026-12-01: Paco on all (2026-11-25, 2026-12-01); Ruben on the decision, Q43 and Q45 (2026-11-27, 2026-11-28); Ruben's Q42 and Q44 option 1 on 2026-12-05 (#2121 comment 7436643959, #2274 comment 7436638233); links in spec `## Changes`.

## Stage 1: no agent text in logs, saved state or outbound sinks (depends on stage 0)

- [ ] T550 Planted-marker unit tests first, one per main-side sink with its own mutant (a mutant that writes the marker into that sink fails at that sink's own assert): `activity.json` for every row kind, `schedules.json`, stderr (`failText`, the save error), the `DURBAR_LOG` sink, the crash marker, usage and away-summary stores, the Durbar MCP read tools; marker kinds of FR-450 including tool name, session title and the loop pace line. [FR-450] Slice A (2026-12-05): `activity.json` (`test:marker-activity`: permission and loop producers and the mode and limit ops driven; the remote, Autopilot, session-deleted and MCP-restart kinds through the store only, their producers `read:`, no agent input) and `schedules.json` (`test:marker-schedules`) done, with mutants. Slice B (2026-12-05, #2333): stderr (`failText`, the held-prompts save error, Autopilot's drop line, a scan of every console and stderr call), the `DURBAR_LOG` sink and the crash marker (`test:marker-logs`), each with its mutants. Slice D (2026-12-06): the Durbar MCP read tools, and held MCP values to the window, the log and the simulator (`test:marker-mcp`), each with its mutants. Usage and away-summary sinks are still open.
- [ ] T551 Fake-transport test of the Claude and Codex exit handlers (stderr carrying the marker, debug lines captured); window driver under `DURBAR_SIM` for the screen, Copy and export; a `DURBAR_SIM_MAIN` pass where it reaches, listed as extra. [FR-441, FR-447, FR-450] Exit-handler part done 2026-12-05 (`test:marker-adapters`: Claude and Codex exit handlers, the elicitation debug lines, a source scan of `src/adapters`, each with its mutant); the window driver and the `DURBAR_SIM_MAIN` pass are still open.
- [x] T552 Activity rows per kind as FR-443 lists (permission rows: kind of request, tool name and length, never command or URL text, Q42 option 1; loop rows without the agent's reason; the other kinds as today); the live chat shows what was asked; old rows rewritten on read; `test-activity.ts` updated. [FR-443]
- [x] T553 `failText` and the other main log lines: place, class name, code only; the test driver's own failure stack is the named exception. [FR-444] Done 2026-12-05: `logFailed` and `errorFacts` (`src/shared/errorfacts.ts`, spec 030 FR-069's type-only rule generalized, reused by `modelListReply`); the held-prompts save error goes through it (`persistHeld`); Autopilot's drop line gives field names and kinds of problem (`problemWords`); the other main lines were read and are fixed words, field names, an adapter id, a base name or counts. Tested with planted markers and mutants (`test:marker-logs`). Not covered: the stderr Durbar does not write itself (T569, T570).
- [x] T554 `DURBAR_LOG` records kinds, ids, phases, lengths and codes; adapters' debug lines lose stderr text. [FR-445] Done 2026-12-05: `eventFacts` (`src/main/debuglog.ts`); Claude's and Codex's exit lines give the code, signal and stderr length; error messages, the Copilot prompt and file names, MCP server and field names and the runtime path left the debug lines (`errorFacts`, counts); a word field is kept only when it is one of its known values. Tested with planted markers and mutants for Claude, Codex, Copilot (send and MCP lines) and elicitation, and a per-call source scan (`test:marker-adapters`); Copilot's `runtime:` line is reached only in a packaged build and was read, not tested.
- [x] T555 Durbar MCP read tools return name, transport, on/off and health of MCP servers; spec 041 delta. [FR-446] Done 2026-12-06: `cliView` and `extraView` in `readtools.ts`, the read tools' masking and the `extraSecretValues` getter gone; spec 041 `## Changes` 2026-12-06; `test:marker-mcp` with four mutants. No server listens yet (spec 041 T017).
- [x] T556 Values Durbar holds by field (MCP extras' environment and header values) reach no window, log or agent: "set" or "not set"; tests. [FR-449] Done 2026-12-06: already structural (no `src/` change); pinned by `test:marker-mcp` (main's MCP IPC replies, console lines, the simulator's copy, the read tools) and the Copilot `mcp:` line in `test:marker-adapters`, each with mutants. The agent app that starts a server gets its values (spec 019); an MCP error text that repeats a value is stage 3's question (spec `## Changes`).
- [ ] T569 The next stage 1 slice (Ruben's side's answer (his coordinator under his delegation, `rubenlupi` comment on #2333, 2026-12-05 16:10 UTC), option 2): the Copilot SDK's copy of the Copilot runtime's stderr (`[CLI subprocess] ...` lines, `@github/copilot-sdk` `client.js`, stdio connection) carries no agent text to Durbar's stderr (an SDK option, a stderr filter on that prefix, or an upstream request), with a planted-marker test and mutant. [FR-444, FR-450]
- [ ] T570 The same slice: main handles an uncaught exception and an unhandled rejection through `logFailed` (place, class name, code), so Electron's default print of the message and stack does not run; planted-marker test and mutant. [FR-444, FR-450]
- [x] T557 Loop pace reason: `schedules.json` keeps minutes, source and fixed end words, never the agent's reason; the window shows this run's reason from memory. [FR-453] Done 2026-12-05 for the file and the push (this run's reason, from memory); no window shows it yet (spec 072 T012 open).

## Stage 2: window masks (depends on stage 1)

- [ ] T558 Remove `src/renderer/safetext.js` and the window's mask calls; keep the invisible-character marks. [FR-441]
- [ ] T559 Remove the FR-197 sink table (`scripts/test-live-mask.ts`) and the window mask drivers and tests (section 5 stage 2 list); update the mixed tests' asserts. [FR-441]

## Stage 3: main-side shown-text masks (depends on stage 2)

- [ ] T560 Remove `convmask.ts`, `mcpmask.ts`, `activitymask.ts` and the mask calls in main, MCP, notes, brain view, sandbox and adapters; notes store what is saved. [FR-441, FR-447]
- [ ] T561 Remove `maskOutgoing` from team briefs; spec 084 send check moot. [FR-448]
- [ ] T562 Remove the main-side mask tests (section 5 stage 3 list) and update mixed tests. [FR-441]

## Stage 4: the shared library (depends on stage 3)

- [ ] T563 Move the kept helpers (`cut`, `unhide`, `HIDDEN_CHARS`, `shQuote`, `shellWords`, `parseFlag`, `hasShellJoin`, `secretFlag`, `envVarName`) to one shared text module; update imports; their tests stay. [plan, technical context]
- [ ] T564 Delete `src/shared/redact.ts` and its tests, growth and held libraries, the frozen reference fixture and the outgoing-mask tests. [section 5 stage 4]

## Stage 5: docs and spec status (depends on stage 4)

- [ ] T565 docs/safety.md and README: the one plain line of FR-451 (Q44 option 1); docs/safety.md's list of what is kept and never written; docs/features.md, README and docs/agent-notes.md masking lines. [FR-451]
- [ ] T566 Dated deltas in specs 012, 041, 052, 084, 105, 005, 045, 058, 083 and 119 (status `superseded` for 119 and spec 012's masking FRs). [section 5 stage 5]
- [ ] T567 Changelog fragment telling users (release notes, no in-app notice: Q44 option 1). [FR-451]
- [ ] T568 `/speckit.converge`: this spec's status and evidence tags match what was built. [all]
