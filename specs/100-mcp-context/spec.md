# Feature Specification: Warn when MCP tool definitions take too much of a session's context window

<!-- specs-index (the row of the generated specs index; npm run specs:index shows it)
group: 046
title: MCP context cost (owner 2026-10-31): each MCP server's tool-definition tokens (the agent app's own figure where it reports one, else estimated) in the MCP chip and dialogs, a calm warning at 15 % / 30 % of the session's window naming the heaviest servers, a compaction hint, never changes anything by itself
status: building
note: phases 1-3 built; real check T031 done 2026-11-02 (three fixes); the per-folder off T032 to do
-->

**Feature Branch**: `100-mcp-context` (spec); code branches `100-pN-slug`, one per phase

**Created**: 2026-10-31

**Status**: Building. Phases 1-3 are built and checked with unit tests, fakes and the simulator (`test:mcpcost`, `test:mcpcontextop`, the adapter tests, `sim:` `shots-100-mcp-context`); `real:` T031 done 2026-11-02 on Linux (three fixes and the Codex ruling, spec *Changes* 2026-11-02); `[KNOWN GAP]` not seen: Copilot `deferTools: auto`, a mixed loaded and deferred Claude list, Windows, macOS. Q1-Q6 decided by the owner 2026-10-31 (*Clarifications*).

**Input**: Owner (Vikram, Telegram 2026-10-31 11:16 UTC): "I had an issue this week, I selected 200k context on Claude opus and it
compacted like 200 times in a session. And then realized that majority was taken by MCP servers in the context - can you raise warning
when MCP server list is taking too much context".

**Owner answers** (Vikram, Telegram 2026-10-31 11:25 UTC): "Agree on all, mine was copilot". His 200k Opus session was in
**Copilot**, so Copilot's `getContextAttribution` path is the primary case (FR-001, FR-044).

**Builds on**: [019](../019-mcp-tools-and-context/spec.md) (MCP servers, context chip), [030](../030-switch-model-context/spec.md)
(window, compaction events), [015](../015-thinking-and-subagent-activity/spec.md) and [005](../005-chat-fullscreen-and-agent-strip/spec.md)
FR-051..FR-056 (the context ring and its token summary), [058](../058-mcp-session-controls/spec.md) (the per-agent MCP dialog and
masking), [069](../069-mcp-global-controls/spec.md) (a server's tools, `listMcpTools`, per-folder single tools off).

## Why a new spec and not a delta

The MCP dialog belongs to 058/069 and the context ring to 005/030. This feature adds what none owns: a **per-server token cost**, a
**threshold warning**, and a **compaction-rate hint** that joins the two. Each touched spec gets a one-line dated pointer here.

## Research summary ([research.md](research.md))

| | Copilot (SDK 1.0.22) | Claude Code (2.1.309) | Codex (0.163.0) |
| --- | --- | --- | --- |
| Per-server MCP tokens | **Reported**: `metadata.getContextAttribution()` entries `kind: mcpServer` (experimental) | **Reported**: `get_context_usage` → `mcpTools[{serverName, tokens, isLoaded}]` | **Not reported**: estimated from `mcpServerStatus/list` tool schemas |
| Deferred tools (tool search) | `deferTools: auto`; counts exclude deferred | on by default; `isLoaded` per tool | unknown for MCP (`[KNOWN GAP]`) |
| Window | `limit` | `maxTokens` / `rawMaxTokens`, `modelUsage.contextWindow` | `modelContextWindow` |
| Compactions | events + `compactions.count` | `compact_boundary` | `contextCompaction` item |

All `read:` from types, schemas and CLI strings; nothing run on a real account.

## User Scenarios & Testing

### User Story 1 - See what each MCP server costs (Priority: P1)

In a running session the MCP chip reads "MCP 4/5 · ≈38k". The per-agent MCP dialog shows, on each server row, "≈12k tokens" (or
"12k tokens" when the agent app reported it), and a total line: "Tool definitions of these servers: ≈38k tokens, 19 % of the
200k window". Deferred servers say "loaded on demand: ≈0.4k".

**Why this priority**: the owner could not see where the window went; the number alone answers it.

**Independent Test**: in the simulator, a Copilot, a Claude and a Codex agent with fixture servers show the figures and labels.

**Acceptance Scenarios**:

1. **Given** a Copilot session whose attribution reports `mcpServer` entries, **When** the dialog opens, **Then** each row shows the
   reported tokens without "≈", and the footnote says "Reported by Copilot".
2. **Given** a Codex session, **When** the dialog opens, **Then** each row shows "≈N tokens (estimated)" and the footnote says how.
3. **Given** a server that failed or is off, **Then** its row shows no figure ("not loaded") and it is not in the total.

### User Story 2 - A calm warning when MCP takes too much (Priority: P1)

When the enabled servers' tool definitions exceed 15 % of the session model's window, one line appears in the chat: "MCP tool
definitions take 31 % of this 200k window (github ≈41k, jira ≈12k). This can make the conversation compact often." with
**Switch off for this session…**, **Open MCP servers** and **Dismiss**. The MCP chip turns amber (15 %) or red (30 %), with the
reason in its name and tooltip, never colour alone.

**Why this priority**: the owner asked for a warning; it must come before the window fills.

**Independent Test**: simulator fixtures at 10 %, 20 % and 35 % show no line, an amber line and a red line.

**Acceptance Scenarios**:

1. **Given** MCP at 20 % of the window, **When** the first figure arrives, **Then** one warning line shows; **When** Dismiss is
   pressed, **Then** it does not come back in this session unless the share crosses the strong level (30 %).
2. **Given** MCP at 20 % with a 1M window (200k tokens), **Then** the same rule applies (share, not absolute).
3. **Given** the warning, **When** nothing is pressed, **Then** nothing changes: no server is switched off.
4. **Given** Read-only mode, **Then** the warning and its actions are the same (they change Durbar's MCP choices, not the folder).

### User Story 3 - "It keeps compacting, and MCP is why" (Priority: P2)

When a session completes more than 3 compactions within 30 minutes and MCP tool definitions are at least the warning level, the
compaction line gains: "MCP tool definitions take 31 % of the window, so each compaction frees less. Switching off github would free
≈41k." with the same actions.

**Independent Test**: simulator script emits 4 compactions in 10 simulated minutes at 31 % MCP share: the hint shows once.

### User Story 4 - Change the levels (Priority: P3)

Settings → MCP servers: "Warn when MCP tool definitions take more than [15] % of a session's window, strongly above [30] %",
and "Off". Kept in Durbar's settings.

### Edge Cases

- **Huge server** (hundreds of tools, schemas of many kB): the estimate is computed in main on the tool list already fetched (spec 069
  FR-032 caps at 500 tools); a server over the cap shows "≥" and the figure of the part counted.
- **A server fails to list its tools**: its row says "size not known" and the total says "of the servers that answered"; no warning
  is raised from a partial total that is below the level, and one that is above is raised as "at least".
- **Window unknown** (before the first message on Claude and Codex): the figure shows in tokens, no percentage and no warning until the
  window is known; the share is then computed once.
- **1M window**: the same percentages; the line also shows the absolute tokens so a large but small-share cost is still visible.
- **Tool search on** (Claude Code, Copilot `deferTools: auto`): deferred tools are not in the window and not in the share; the dialog
  says "loaded on demand" with the figure the agent app reports for them (spec *Changes* 2026-10-31). A warning on Claude Code with tool search on is therefore rare, which is correct.
- **Model or tier change** (spec 030): the share is recomputed against the new window when it is reported.
- **Sub-agents**: only the main agent's window counts (as the context ring).
- **Servers switched on or off live**: the figure is asked again after the agent app reports the new list (spec 058 FR-190 refresh).
- **Simulator** (`DURBAR_SIM`): fixture figures per app, no agent app call.
- **Agent app too old** (no attribution call, no `get_context_usage`): Copilot and Claude fall back to the estimate when tool schemas
  are available, else "size not reported by <app>" (`[KNOWN GAP]`).

## Requirements

### Measuring

- **FR-001** `AgentAdapter.mcpContext?(sessionId): Promise<McpContextReport>` with capability `mcpContext?: 'reported' |
  'estimated'`. `McpContextReport = {servers: {name, tokens?, deferredTokens?, tools?, source: 'reported' | 'estimated' | 'unknown',
  error?}[], window?: number, total?: number, partial?: boolean}`. Names and numbers only.
  - Copilot (primary case, the owner's): `session.rpc.metadata.getContextAttribution()`; entries `kind === 'mcpServer'` summed per server (children by
    `parentId`), `limit` as the window; unknown kinds ignored. On error or `null`: `source: 'unknown'` (no listTools-based estimate,
    it has no schemas; decided Q4).
  - Claude Code: control request `get_context_usage` with `detail: 'summary'` (no extra network requests; decided Q2); `mcpTools` grouped by
    `serverName` (normalised names matched to `mcp_status` names as `claudeMap.ts` does), `isLoaded === false` counted as deferred;
    the window from `rawMaxTokens`, else `maxTokens`, else `modelUsage.contextWindow`. Labelled "reported by Claude Code".
  - Codex: `mcpServerStatus/list {threadId, serverName, detail: 'toolsAndAuthOnly'}`, one request per known server that is not switched off (the spec 069 call; spec 012 FR-164: a list without `serverName` starts a copy of every local server) and the estimate of FR-002;
    `source: 'estimated'`.
- **FR-002** Estimate (pure, `src/shared/mcpcost.ts`): per tool `ceil((name + description + JSON.stringify(inputSchema)).length / 4) +
  8`; per server the sum. No tokenizer dependency. Unit-tested on fixtures, including a 500-tool server and non-ASCII descriptions.
- **FR-003** When asked: once after the session's servers are first reported loaded, after any MCP switch or restart in that session,
  after a model or tier change, and when the per-agent MCP dialog opens (at most once a minute per session, as spec 058 FR-190). Never
  on a timer, never while a turn streams on Claude Code if the control channel is busy (queued to the turn's end). Time limit 10 s.
- **FR-004** Main holds the last report per agent in memory. Only server names, token numbers and the time persist (decided Q3), in their own file `durbar-mcp-costs.json`, never in the server store; tool names,
  descriptions and schemas are never stored or logged. Server names pass the existing masking (`maskMcpError`) where shown in text.

### Showing

- **FR-010** MCP chip: "MCP on/total · ≈38k" (no "≈" when reported); the accessible name and tooltip say "MCP tool definitions:
  about 38 thousand tokens, 19 % of the window, estimated". At 1280x800 the token part may drop before the count (no overlap).
- **FR-011** Per-agent MCP dialog: each server row shows its tokens and label (`reported` / `estimated` / `loaded on demand` /
  `size not known`); a footnote names the source and, for estimates, "about 4 characters per token; the real figure can differ by a
  third". Sorted as today; the heaviest is marked in words ("largest").
- **FR-012** Settings → MCP servers: the last known figure per server and agent app ("≈12k in Codex, 0.4k on demand in Claude Code,
  measured 10:21"), or nothing when never measured. Durbar does not start servers to measure them (decided Q5).
- **FR-013** The context ring's token summary (spec 005 FR-052) adds an "MCP tools" bar when a report exists, labelled as estimated
  when it is.

### Warning

- **FR-020** Levels: warn above 15 %, strong above 30 % of the window (defaults, decided Q1); configurable 5-90 % in Settings, or off. The
  share uses only the tokens in the window: deferred tools are left out (spec *Changes* 2026-10-31, `read:` Claude Code 2.1.316; `[KNOWN GAP]` `real:` T031).
- **FR-021** Chip colour: amber at warn, red at strong; level also in the name and tooltip.
- **FR-022** One chat line per session at the first crossing (session start included: shown with the first figure), calm style
  (`note info`, the existing compaction-line look), naming at most the three heaviest servers with their figures, and actions:
  **Switch off for this session…** (opens the per-agent MCP dialog with the heaviest server focused; uses the existing
  `agents:setMcp`), **Open MCP servers** (Settings), **Dismiss**. Dismissed = not shown again this session unless the level rises from
  warn to strong. Not a notification, not a modal, not on the office card beyond the chip colour.
- **FR-023** Never changes anything by itself: no server, tool or model is switched.
- **FR-024** Partial or unknown: no line from estimates of a server that failed to list; "at least" when the counted part is already
  above the level; no line while the window is unknown.

### Compaction hint

- **FR-030** Per session, in memory: the times of completed compactions (`CompactionEvent` `complete`, any trigger except
  `truncation`). When more than 3 fall within 30 minutes (defaults) and the MCP share is at least the warn level, the compaction line
  (spec 052 FR-163) gets one extra sentence with the heaviest server and what switching it off would free, and the same actions.
  Once per session per level, dismissible.

### Safety, privacy, parity, limits

- **FR-040** Only server names and numbers reach the window; no env, header, URL, command, or secret value; no tool schema is stored.
- **FR-041** Read-only mode: same behaviour; the actions change Durbar's MCP choices only (as today's switch).
- **FR-042** `[IMPLEMENTED]` `real:` T031 2026-11-02 (Copilot CLI 1.0.98 / SDK 1.0.22, Claude Code 2.1.316, codex-cli 0.163.0, Linux, 9 tiny prompts, cheapest models, two local servers). The Copilot attribution and Claude `summary` reads make no model call (Claude's needs no message at all); Claude `full` is not used
  (decided Q2). Shapes and what the real check changed: spec *Changes* 2026-11-02.
- **FR-043** Adapter-neutral: vendor calls stay in adapters; `src/shared` and the renderer see `McpContextReport` only.
- **FR-044** `[IMPLEMENTED]` Codex figures are counted by Durbar and are an upper bound (`real:` T031: Codex loads MCP tool definitions on demand): shown "at most", never a warning, a hint or a colour (*Changes* 2026-11-02, owner). Copilot's call is
  experimental and may be missing on some plans, a primary-case risk: then "not reported by Copilot" shows, never an estimate. Claude `summary` figures are Claude Code's own estimates.
- **FR-045** UI: text at least 10.5px; the chip and dialog fit 1440x900 and 1280x800 with 15 agents; Windows, macOS, Linux alike.

## Success Criteria

- **SC-001** In the owner's case (MCP over 30 % of a 200k window) the warning shows with the first context figure of the session,
  before any compaction.
- **SC-002** Every figure says whether it is reported or estimated.
- **SC-003** No server is ever switched off without the person pressing a button.

## Clarifications

All decided by the owner on 2026-10-31 (Telegram 11:25 UTC: "Agree on all, mine was copilot"), each with the recommended option:

- **Q1 Levels**: warn at 15 %, strong at 30 % of the window, configurable or off (FR-020).
- **Q2 Claude Code `detail`**: `summary`; `full` only behind a "Measure exactly" button in a later spec (FR-001, FR-042).
- **Q3 Persist the last figures**: yes, server names, numbers and time only (FR-004, FR-012). The owner said "in the MCP store file"; built as a file of its own beside it (spec *Changes* 2026-10-31).
- **Q4 Copilot fallback**: "not reported by Copilot"; no estimate from `listTools` (FR-001, FR-024).
- **Q5 Measure before a session**: no; Durbar never starts servers itself to measure (FR-012).
- **Q6 "Turn off for this folder"**: for global servers, a small follow-up spec delta to
  [069](../069-mcp-global-controls/spec.md) (per-folder off list fed into `forSession`), task T032; this spec offers per session and Settings.
- **Owner's case**: the 200k Opus session was in Copilot, so the Copilot attribution path comes first (T012 before the other apps).

## Changes

- 2026-11-01 (sweep of the build): **FR-020, FR-024**: after a model change, a report measured under the old model gives no window, so the share shows nothing until the new window is known; a new report's own window counts again. **FR-012**: a read that times out keeps only the servers still loaded, as a failed read does, so a switched-off server does not stay in the warning.
- 2026-10-31 (found by review of the build): the bad-read overwrite named under **Q3, FR-004** is fixed in the store's own spec: [019](../019-mcp-tools-and-context/spec.md), change of 2026-10-31. Nothing in spec 100 changes.
- 2026-10-31 (build, awaiting the owner's review): **FR-003**: Copilot's `getContextAttribution` returns `null` until the session has initialised, and SC-001 wants the figure with the first context figure. A first ask that brought no figure is asked again **once**, on the next `context` event; never on a timer. A coordinator's choice, not yet the owner's.
- 2026-10-31 (build, awaiting the owner's review): **FR-020, deferred tools**: `read:` Claude Code 2.1.316's program: `get_context_usage` gives an unloaded tool its **full** definition size in `tokens` (`isLoaded: false`) and its own `mcpToolTokens` leaves those out. So "deferred tools count at their reported cost" would warn about tokens that are not in the window. The share counts only `tokens`, as FR-020's first sentence says; `deferredTokens` shows as "loaded on demand" and is never in the share. `[KNOWN GAP]` `real:` to do (T031).
- 2026-10-31 (build): **FR-001, Copilot parents**: the SDK types do not say whether an `mcpServer` entry's `tokens` already hold its children's (the runtime is not readable with a plain search). So as not to double count, a server's figure is the larger of its own and its children's sum, not their sum. `[KNOWN GAP]` `real:` to do (T031).
- 2026-10-31 (build): **FR-012** has no task of its own; it is built under T020.
- 2026-10-31 (review of the build, awaiting the owner's review): **Q3, FR-004**: the figures live in `durbar-mcp-costs.json`, not in the MCP store file. The store loads as empty when it cannot be read, and figures are written with no user action, so they would have overwritten a truncated or oversize store (folder servers and the secrets vault). Names, numbers and the time only, as decided.
- 2026-10-31 (reviews of the build): `058-mcp-settings-*` retaken by the drivers and looked at, at 1440x900 and 1280x800: the new Settings section is not in those frames, so the linked pictures stay. A failed read keeps the last figures only for servers still loaded. A name holding a session secret gets no list mark.
- 2026-10-31 (second review of the build): **FR-001, FR-012**: a failed read (a time-out, an error, an app not ready) keeps the last figures; only a real answer replaces them. **FR-012**: a figure goes only when it was on its app's own user list and that list, read completely, no longer has it, or when the last folder holding that extra removes it; runtime, built-in and project servers have no such list, so theirs stay, dated, until the 200 cap. **FR-004**: names are masked on a copy without invisible characters and shown as written when nothing was masked; a row finds its figure by a salted key of this run, never by the shown name.
- 2026-10-31 (review of the build): **FR-003**: a restart goes through `pending`; any change of the running servers asks. A server stuck `pending` no longer holds the ask back: the first figure comes with the others, that server reads "size not known" and the figure "at least" (FR-024). **FR-001**: Copilot's `categories.mcpTools` is a floor under the servers' sum (a max, never added).
- 2026-10-31: owner answers recorded (Q1-Q6, Copilot is the primary case); FRs and tasks updated.
- 2026-10-31: spec, research, plan and tasks drafted (owner report of 2026-10-31).
- 2026-11-02 (`real:` T031, owner's OK 2026-11-02; Copilot CLI 1.0.98 / SDK 1.0.22, Claude Code 2.1.316, codex-cli 0.163.0; Linux; 9 prompts; two local stdio servers of 3 and 30 tools). Answers: (1) **Copilot has no `mcpServer` entry.** `getContextAttribution()` is `{contextAttribution}` (`null` before the first message and through the whole first turn); a server's tools are `toolDefinition` entries `toolDefinition:<server>-<tool>`. The build showed no server at all on a real runtime (the owner's primary case). Fix: group those entries by the longest known server name; `mcpServer` entries still count, the larger figure wins. (2) **The `null` outlasts the first turn's context event**, which used up the one retry (FR-003), so no figure would come until the dialog opened. Fix: one more ask at the end of the first turn that has no figure (not on a timer). Real check: the figure is there at that turn's `idle`. (3) **Claude `isLoaded` is false on every tool**, also with tool search off or `auto`, when the tools are in the window (`categories` id `mcp_tools`, kind used); deferred (`mcp_tools_deferred`) is the only true case. Counting by `isLoaded` would show 0 tokens and never warn. Fix: the category decides, the flag only when there is no category. This confirms the 2026-10-31 FR-020 reading for deferred tools (their tokens are outside `totalTokens`; the CLI's default here deferred all of them). (4) **Disturbance:** asking during a Copilot turn (9 reads, 150 ms apart) changed nothing: same events, same usage. Claude is not asked during a turn by design. (5) **Copilot parents (owner item 4):** there is no parent figure to double count; the sum of the tool entries is within 2 % of `categories.mcpTools` (4509 against 4434), so the floor never under-warns here. (6) **Codex defers:** 33 added tools raised the prompt by 953 tokens, the estimate says 5490; the built-in `codex_apps` server (156 tools, estimate about 54k) is not in an 18k prompt. Not changed here: how a Codex figure is labelled is an owner decision (the footnote's "can differ by a third" is wrong by a factor of five); `[KNOWN GAP]`. Not seen: Copilot `deferTools: auto`, a mixed loaded and deferred Claude list, Windows and macOS.
- 2026-11-02 (owner ruling, Vikram 06:23 UTC, after the real check above; replaces the wording and the warning of FR-011, FR-020, FR-021, FR-030 for Codex only): a Codex figure is an **upper bound**. Every place that marked it "≈" or "(estimated)" says "at most" instead (chip "at most 38k", row "at most 12k tokens", total, lines, the context bar "(at most)", the last-figures list), the footnote says why, and the chip's words say "an upper bound, not reported by the agent app". It never raises a level, a warning line or a compaction hint (`warnShare`: no share for a report with an estimate); the figure itself is still shown. Copilot and Claude Code are unchanged. Test `test:mcpcost` (a Codex figure at 99 % warns nowhere, the same numbers reported still warn); the `[KNOWN GAP]` of FR-044 and of the 2026-11-02 item 6 is closed. Pictures `100-codex-<w>` at both sizes looked at.
- 2026-11-02 (review of bca719b5, Paco's side): **FR-031** dismissing the MCP line or the compaction hint returns focus to the composer (`focusIn`, as the "conversation is N% full" note does) instead of dropping it to the page; driver asserts both, two mutants killed. Stale "no real run" texts (limits, Status, T031, three adapter comments, `docs/agent-apps.md`) rewritten to what is still unseen.
- **2026-11-03:** the dialog's row figure counts only the ticked tools, with a per-tool "about" share: [spec 069 FR-068](../069-mcp-global-controls/spec.md).

- **2026-12-26 (spec 120 T560 slice 5): names.** A reported name is as the agent app wrote it, control and bidi characters out (`stripUnsafe`), the held values hidden (`hideHeld`, then `shownText` of the stripped name: a value split by hidden characters hides the whole name); a name that was hidden, marked or cut shows that text with the 8-character fingerprint of it. The invisible-removed copy (`forMasking`) is no longer read by main.
