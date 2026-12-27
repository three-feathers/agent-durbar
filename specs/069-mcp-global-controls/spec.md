# Feature Specification: Global MCP servers in every agent app, controls on every server, and its tools

<!-- specs-index (the row of the generated specs index; npm run specs:index shows it)
group: 046
title: Global MCP servers written to the agent apps' own lists (Copilot CLI, Claude Code, Codex) after a per-file confirmation with backups, harmonize the lists, source chips, switch/Restart/Sign in/Remove on every server row, a server's tools on expand (owner 2026-10-21)
status: built
note: parts 3-4 only partly run on a real account
-->

**Feature Branch**: `069-mcp-global-controls`
**Created**: 2026-10-21
**Status**: Part 1 **built** 2026-10-21 (add to and remove from the agent apps' own lists with a per-file review and backups, source
chips, Claude Code's user list in Durbar's Claude sessions): unit tests (`test:mcpglobal`) and a simulator driver (`shots-069-mcp-global`),
and the real check T060 (2026-10-22, scratch home, 0 credits: Copilot CLI, Claude Code and Codex list the written entries; see *Changes*). Part 2 (harmonize) **built** 2026-10-21 the same way (`test:mcpglobal`,
`shots-069-harmonize`). Part 3 (tools list and per-row controls) **built** 2026-10-21 on top of
spec 058's Restart (#473): unit tests on the fake SDK, fake CLI and fake app-server (`test:mcpservertools`, `test-claude-adapter`,
`test-codex-adapter`) and `shots-069-mcp-tools`; not run on a real account. Sign in stays with spec 058 (#364). Owner questions Q1-Q6 answered 2026-10-22: the built defaults are kept.
**Input**: Owner (Vikram, Telegram 2026-10-21 21:03 UTC): "For the MCP server addition UI, give an option to also add to the list of
global MCP servers, and those controls to start/stop/restart/auth... we should have those options for all servers. Also show the list of
tools per MCP server when you expand it." Owner decision (Vikram, Telegram 2026-10-21 21:06 UTC): "global" is written to the agent apps'
own config files; "If there is more than one agent app, propose in the UI to harmonize and merge all; else ask the user to select the
agent app."

## Summary

Today Durbar has two kinds of MCP servers (specs 019, 020): the **Copilot CLI list** (`~/.copilot/mcp-config.json`, read-only, every
agent) and **folder extras** (Durbar's own, one folder only, with a trust prompt). Claude Code and Codex keep their own user-level lists
that Durbar does not show. There is no way to add a server "for all my folders" from Durbar, and no way to keep the three agent apps'
lists in step.

This feature:

1. **Add to: This folder / All my folders (global).** The add form gets a choice. *This folder* is today's folder extra. *All my folders*
   writes the server into the **user-level config of the chosen agent apps** (Copilot CLI, Claude Code, Codex), after a confirmation that
   shows each exact file and the exact entry, with a backup of each file first.
2. **Harmonize.** With more than one agent app, Settings lists servers that exist in some apps' global lists and not in others (and
   servers whose definitions differ), and proposes copying them to the others; the user picks per server, and the same confirmation
   applies.
3. **Sources.** Every server row says where it comes from: *Copilot*, *Claude Code*, *Codex* (one or more), *Durbar folder*, *built-in*
   or *runtime*.
4. **Controls on every row** of an agent's MCP dialog: Start / Stop (this session), Restart (spec 058 FR-012, where the app has it),
   Sign in (spec 058 FR-064, Paco's; shown once his capability lands), Remove (global and folder entries only).
5. **Tools on expand.** Expanding a server row in an agent's MCP dialog lists that server's tools (name, one-line description, count),
   loaded when expanded, from the agent app.

## Clarifications

### Owner decisions

- **2026-10-21 21:03 UTC (Vikram, Telegram):** an option to add a server to the global list; start/stop/restart/auth for all servers;
  the tools of a server when its row is expanded.
- **2026-10-21 21:06 UTC (Vikram, Telegram):** "global" MUST be written to the agent apps' own config files. "If there is more than one
  agent app, propose in the UI to harmonize and merge all; else ask the user to select the agent app."

- **2026-10-22 01:00 Zurich / 2026-10-21 23:00 UTC (Vikram, Telegram):** "Yes for all and feel free to perform real checks", answering
  Q1-Q6 below: every default (A) is kept and is now a decision, and the real check T060 is approved.
  - **Q1** A: Durbar reads Claude Code's user list read-only, with a switch per server, and passes the switched-on servers to its Claude
    sessions with `--mcp-config` (still strict).
  - **Q2** A: environment-variable and header *references* by default; writing values into the files is a per-server second choice with
    a warning.
  - **Q3** A: backups next to each file (`<file>.durbar-<UTC stamp>.bak`, same folder and permissions), the last 3 per file kept.
  - **Q4** A: Durbar edits `~/.claude.json` directly (every other key kept), not `claude mcp add-json`.
  - **Q5** A: a same-name entry with a different definition is replaced only when *Replace in <app>* is ticked for that app.
  - **Q6** A: `${NAME}` references for Copilot, marked "not verified for Copilot" until T060 shows otherwise.

### Questions answered by the owner (2026-10-22; the default A of each was chosen, see above)

- **Q1 Claude Code's user list in Durbar's own Claude sessions.** Durbar starts Claude Code with `--strict-mcp-config` and no setting
  sources (spec 012 Q8), so a server written to Claude Code's user list reaches `claude` in a terminal but **not** Durbar's own Claude
  sessions. A) Durbar reads Claude Code's user list (read-only, like the Copilot CLI list), shows it in Settings with a switch per server,
  and passes the switched-on servers to its Claude sessions with `--mcp-config` (still strict; no other Claude setting is read)
  **(default)**. B) Only servers Durbar itself wrote. C) None: the global entry only helps the terminal CLI.
- **Q2 Secret values (environment variables, headers).** A) **Reference** by default: the file gets the variable's *name*, not its
  value (Codex `env_vars` / `bearer_token_env_var` / `env_http_headers`; Claude Code and Copilot `${NAME}`), and the dialog says to set
  the variable in your environment; *Write the values into the files* is a second choice per server with a plain warning that the app keeps
  them in its own config in plain text **(default)**. B) Always write values. C) Refuse servers with secret values in global.
- **Q3 Backups.** A) Next to the file, same folder and permissions (`<file>.durbar-<UTC stamp>.bak`), the last 3 per file kept
  (Durbar never holds a copy of another app's secrets in its own data folder) **(default)**. B) In Durbar's data folder.
- **Q4 Claude Code writer.** A) Durbar edits `~/.claude.json` itself (JSON, every other key kept), because `claude mcp add-json` would put
  secret values in the process argument list, which other local programs can read **(default)**. B) `claude mcp add-json -s user` through
  `execFile` with a fixed argument list, used only when the entry has no secret value.
- **Q5 A name that already exists with a different definition** (add or harmonize). A) Show both side by side; nothing is replaced unless
  the user ticks *Replace in <app>* for that app **(default)**. B) Never replace from Durbar.
- **Q6 Copilot `${NAME}` references.** Whether the Copilot CLI expands `${NAME}` in `mcp-config.json` env values is not documented
  (the SDK has an "indirect" env value mode, `read:` `rpc.d.ts` `McpSetEnvValueModeDetails`). A) Write `${NAME}` and say "not verified
  for Copilot" until the real check (T060) **(default)**. B) For Copilot, only plain values.

## User Scenarios & Testing

### Story 1 - Add a server for all my folders (P1)

In a folder's MCP extras, the user presses **+ Add server**. The form has **Add to: (•) This folder ( ) All my folders (global)**. They
pick *All my folders*. With more than one agent app installed, ticks appear for **Copilot CLI, Claude Code, Codex** (each installed app
ticked); with one installed app, a single choice of app (that app selected). They fill in name, command and arguments, and one
environment variable, and keep **Reference environment variables** (the default). **Review…** opens a confirmation listing, per app, the
file (`~/.copilot/mcp-config.json`, `~/.claude.json`, `~/.codex/config.toml`), the exact entry that will be written (values masked), and
"A backup is made next to the file first." **Write to 3 files** writes them; a toast says which files changed and the global list shows
the server with the chips *Copilot · Claude Code · Codex*.

**Acceptance**: (1) nothing is written before the confirmation; (2) a file that fails to parse is listed with its error and is not
written, the others still are, when the user confirms; (3) a backup exists for each written file that existed; (4) no secret value is in
any log, toast, the confirmation (masked), or the window; (5) a second add with the same name shows Q5's comparison.

### Story 2 - Keep the agent apps in step (P2)

Settings > MCP servers shows **Harmonize (2)** when servers differ between the apps' global lists. It lists each server present in some
apps and missing in others (or different), with the differences (command, arguments, environment variable *names*, URL, header *names*),
and per server *Copy to Claude Code, Codex*. The user ticks what to copy and confirms the same per-file confirmation as Story 1. Values
come from the source file in main and never reach the window.

### Story 3 - See where each server comes from (P1)

Every row in Settings and in an agent's MCP dialog carries source chips: *Copilot*, *Claude Code*, *Codex* (global lists), *Durbar
folder* (folder extras), *built-in*, *runtime* (reported by the running session only). A server in several lists shows each chip once.
The lists are read again each time the screen opens, so edits made outside Durbar show up.

### Story 4 - Control every server in a session (P2)

In an agent's MCP dialog each row has: **Stop** (when on) / **Start** (when off) for this session (the existing `agents:setMcp`),
**Restart** where spec 058 offers it, **Sign in** when spec 058's sign-in capability is present (until then not shown), and **Remove**
for global and folder entries (opens the same confirmation as Story 1 for global entries; folder extras as today). A row Durbar cannot
change says why ("Built into Copilot", "Reported by the running session").

### Story 5 - See a server's tools (P2)

Expanding a row (▸) loads its tools from the agent app and lists them: name, first line of the description, and "12 tools". States:
loading, empty ("This server lists no tools"), not running ("Start the session to see its tools"), failed (masked reason).

### Edge cases

- The config file is missing: Copilot and Codex files are created (with the parent folder); `~/.claude.json` is created only as
  `{"mcpServers": {...}}` when it does not exist.
- The file changed between the preview and the write (another app wrote it): the write is refused for that file ("changed since you
  reviewed it; review again"), nothing else in it is lost.
- A Codex file that defines `mcp_servers` as an inline table or dotted keys, or a name that needs quoting: refused with a message (Durbar
  only edits `[mcp_servers.<name>]` tables).
- A file larger than 8 MiB (`~/.claude.json` also holds Claude Code's project state), not UTF-8, or not an object at the top: refused.
- An app's list holds a server Durbar cannot express (WebSocket, a plugin entry): shown read-only with *managed by <app>*.
- Remove of a server that is in some of the chosen files only: only those are edited.

## Requirements

### Global lists (part 1)

- **FR-001** `[IMPLEMENTED]` **Files per agent app**, resolved in main only (the window gets a label with `~`, never the user name):
  - Copilot CLI: `<COPILOT dir>/mcp-config.json` (`copilotDir`, spec 019), top-level `mcpServers` map.
  - Claude Code: `<CLAUDE_CONFIG_DIR>/.claude.json` when that variable is set, else `<home>/.claude.json`; top-level `mcpServers` map
    (user scope).
  - Codex: `<CODEX_HOME>/config.toml` when set, else `<home>/.codex/config.toml`; `[mcp_servers.<name>]` tables.
  - `<home>` is `os.homedir()` (`%USERPROFILE%` on Windows). Paths are joined with `path`, never with `/` literals.
- **FR-002** `[IMPLEMENTED]` **Read** (pure parsers, `src/main/mcpglobal.ts`): each file gives a list of `{name, transport, command?, args?, url?,
  envKeys, headerKeys, envRefs, managed?}`; secret values are read only when a write needs them (harmonize copies) and stay in main.
  JSON: strict JSON (Copilot, Claude); Codex: a line-based reader of its own (strict: it refuses a file it cannot read exactly, where
  spec 061's `readCodexMcpToml` skips what it does not understand) that reads `env_vars`, `bearer_token_env_var`, `http_headers` and
  `env_http_headers` key names too. Both Codex readers share the string, string-array and comment helpers (`src/main/codextoml.ts`,
  change 2026-10-22).
- **FR-003** `[IMPLEMENTED]` **Write** (pure editors that return the new text or a refusal):
  - JSON (change 2026-10-22, review 2 on #489): parse to check, then a **surgical text edit**: only the `"<name>": {...}` member (or,
    when the file has none, a new `"mcpServers"` member at the end of the top-level object) is inserted, replaced or deleted; every
    other byte stays as written (indentation, key order, number literals such as `12345678901234567890` or `1.0`, escapes, line ends).
    The new member uses the file's own indent unit (spaces or a tab; compact when the file is on one line). A file that is not an
    object, has `mcpServers` that is not an object, has a duplicate `mcpServers` or server key, or fails to parse (comments included:
    these files are strict JSON) is refused; the edited text is parsed again and refused when it does not hold exactly the intended
    change.
  - Codex TOML: a minimal edit. Add appends a block `[mcp_servers.<name>]` (and `[mcp_servers.<name>.env]` for plain env values) at the end,
    after one blank line and a comment `# added by Agent Durbar`; remove deletes the lines from that table's header up to the next table
    header that is not one of its sub-tables. Every other line, comment and blank line stays byte for byte. Refused: `mcp_servers` as an
    inline table or dotted key, a quoted or odd name, the name already present (add), the table missing (remove), or (change 2026-10-22)
    a file that does not parse: a line that is not a table header, a `key = value`, the rest of a multi-line array, inline table or
    string, a comment or a blank line is refused with its line number (a shape check, not a full TOML parser).
  - Entry shapes: Copilot `{type: "local"|"http"|"sse", command, args, env, url, headers, tools: ["*"]}`; Claude Code `{type: "stdio"|"http"|"sse",
    command, args, env, url, headers}`; Codex `command`, `args`, `cwd`, `env` / `env_vars`, `url`, `http_headers` / `env_http_headers` /
    `bearer_token_env_var`.
- **FR-004** `[IMPLEMENTED]` **Secrets** (Q2): per server, *Reference environment variables* (default) or *Write the values into the files*. Reference:
  Codex `env_vars = ["NAME"]` and every header (also `Authorization`) as `env_http_headers` (`Authorization` -> `AUTHORIZATION`, holding
  the whole value such as `Bearer <token>`; change 2026-10-22, review 5 on #489: the code never wrote `bearer_token_env_var`, which the
  reader still lists); Claude Code and Copilot `"NAME": "${NAME}"` (Q6). With Copilot ticked in reference mode the review says, per
  Copilot file, that Copilot expanding `${NAME}` is not verified (FR-051). Plain: the values, with the warning "The values are written
  in plain text. Agent Durbar makes each file it writes readable only by you; programs running as you can still read them." (change
  2026-10-22: the old text named only programs running as you, while a 0644 file is open to every local user; see FR-006). Durbar never stores the values itself beyond the confirmation (in main memory, at most
  5 minutes, dropped after the write or cancel), and never logs them.
- **FR-005** `[IMPLEMENTED]` **Two steps, one token.** `mcp:globalPreview(input, apps, secretMode)` validates the input (spec 019 `validateInput`), reads
  each chosen file, builds the new text, and returns per app `{app, label, exists, entry (values masked), error?, conflict?}` and a
  token; main keeps the new texts, the file's size and modification time and a hash of its text. `mcp:globalApply(token, replace)`
  writes only apps without an error, and only when the file still has the same hash (else "changed since you reviewed it").
  `mcp:globalRemovePreview(name, apps)` / `mcp:globalRemoveApply(token)` do the same for a remove. Unknown, used or expired tokens are
  refused.
- **FR-006** `[IMPLEMENTED]` **Safe write**: backup first (Q3: `<file>.durbar-<YYYYMMDDTHHMMSSZ>.bak`, mode 0600, the oldest Durbar backups beyond 3 per
  file deleted, never another app's backup), then write a temp file of its own (`<file>.<pid>.<hex>.tmp`, spec 058 FR-492; an older Durbar's `<file>.durbar-tmp` leftover is swept by age) and
  `rename` over the file. Mode (change 2026-10-22, review 1 on #489 and 1 on #492): every file Durbar writes is **owner-only**: the
  original mode with the group and other bits removed (a 0644 file becomes 0600, a stricter 0600 or 0400 stays), 0600 for a new file;
  the temporary file is created with that mode (`wx`, a name of its own for each write, so no stale one is reused; an old-name leftover is swept by age, FR-492), so plain values never sit in a group- or
  world-readable file, also when copied from another app (FR-021). Windows has no POSIX mode: the temporary file is made in the same
  folder and renamed, so it gets that folder's inherited ACL (under the user profile: the user, SYSTEM and Administrators); `read:`
  Node docs, not checked on Windows `[KNOWN GAP]`. The text's hash is checked again right after the temporary file is written, just
  before the rename, so a concurrent rewrite (Claude Code rewrites `~/.claude.json`) between the backup and the rename is refused too
  (the temporary file is removed). Restoring a backup is manual (copy the `.bak` over the file); the docs say so. A failure leaves the original in place and reports "Could not write <label>". Each result names the backup's
  label.
- **FR-007** `[IMPLEMENTED]` **Which apps** (owner 21:06): the form lists the three apps with their install state from `adapters:list`. More than one
  installed: ticks, all installed ones ticked. One installed: a single choice (radio), that app selected. None installed: a single choice
  of the three, none selected; the confirmation then asks for one. A file that exists for an app that is not installed can still be chosen.
- **FR-008** `[IMPLEMENTED]` **Global list in Settings**: "MCP servers" lists the union of the three files by name, each with its source chips (FR-011)
  and, for Durbar-editable entries, *Remove…* (FR-005 remove with the chosen apps ticked where the server is). The Copilot switch for new
  sessions (spec 019 FR-007) stays on Copilot rows. The section says which files were read and their errors. Re-read on every open.
- **FR-009** `[IMPLEMENTED]` **Claude Code's user list in Durbar's Claude sessions** (Q1 A): main reads `mcpServers` of the Claude file (values in main
  only) and adds the switched-on entries to the `mcpServers` of a Claude agent's start options (only for agents whose adapter is
  `claude`); a name that is also a folder extra keeps the folder extra (compared without case). The values also mask that session's
  MCP errors (`secretValuesFor`; since change 2026-11-13, FR-070, a Copilot agent's are masked with the Copilot CLI list's values too). Settings has a switch per Claude entry for new Durbar sessions,
  kept with the Copilot switches (`disabledAmbient`). `${NAME}` references are passed as written (Claude Code expands them, `read:` docs).
  (change 2026-10-22, review 6 on #489) The CLI transport no longer puts the MCP JSON (values included) on the command line, where
  `ps` shows it: it is written to `mcp-config.json` (mode 0600) in a new private temp folder (`mkdtemp`, 0700), `--mcp-config` gets that
  path, and the folder is deleted when the CLI exits (spec 072 FR-031's pattern). The SDK transport passes the servers in memory.
- **FR-010** `[IMPLEMENTED]` **Trust**: the per-file confirmation (exact file, exact entry, the command or URL in full) is the trust step for a global
  server; Durbar adds no second trust prompt. Folder extras keep spec 020's trust per folder.

### Sources (part 1)

- **FR-011** `[IMPLEMENTED]` `McpSourceTag = 'copilot' | 'claude' | 'codex' | 'folder' | 'builtin' | 'runtime'`. Settings rows and the agent dialog
  (`agents:mcp`, `AgentMcpEntry.sources?: McpSourceTag[]`) carry every source that has the name; chip words: *Copilot*, *Claude Code*,
  *Codex*, *Durbar folder*, *built-in*, *runtime*. The existing single `origin` stays for compatibility.

### Harmonize (part 2)

- **FR-020** `[IMPLEMENTED]` `mcp:globalDiff()` returns per name: in which apps it is, and, where present in two or more, the differences (transport,
  command, arguments, URL, env and header *names*, tool list, hidden tools, on/off); values are compared in main only and reported as
  "values differ" without them.
- **FR-021** `[IMPLEMENTED]` Settings shows **Harmonize (N)** when N > 0 and more than one app has a readable file. Each row: *Copy to <missing apps>*
  ticks; a different definition offers *Use the <app> version in <other apps>* (Q5: never ticked by default). Applying uses FR-005's
  preview and confirmation; the copied entry keeps the source's references or values as they are (no value reaches the window).
- **FR-022** `[IMPLEMENTED]` With a single app, Harmonize is not shown.
- **FR-023** `[IMPLEMENTED]` (found while building) A copy converts between formats and keeps references: JSON `${X}` <-> Codex
  `env_vars` (same name only; another name is refused for Codex) and `env_http_headers`; JSON `Authorization: Bearer ${X}` <-> Codex
  `bearer_token_env_var`. A value with `${...}` inside other text is refused for Codex (it does not expand it). A server with a working
  directory (Codex `cwd` or JSON `cwd`), or of a kind Durbar does not write (WebSocket, plugin), is listed but not copyable. A missing file
  counts as an empty list. A copy never widens what the server may do (change 2026-10-22): switched off (Codex `enabled = false`, JSON
  `disabled: true`), hidden tools (Codex `disabled_tools`, written as a list) and a tool allow list (Codex `enabled_tools`, Copilot
  `tools`) travel with it where the target list has the same field (Codex all three; Copilot the allow list); a target without it
  refuses that file with a note naming the field.
  (change 2026-10-22, review 2 and 3 on #492) **Nothing is dropped silently.** A copy is refused, naming the fields, when the source
  entry has a field the writers do not carry (for example Claude Code `oauth` or `headersHelper`, Copilot `timeout`, Codex
  `startup_timeout_sec` or a sub-table other than `env`, `http_headers`, `env_http_headers`), or a value that is not a plain string
  where one is expected (a number or a `"""` multi-line string in Codex `env`, a non-string in a JSON `env`, `headers` or `args`):
  such a copy would lose that field or write the value empty. The diff still lists the server, with the reason. Plain values copied
  from an owner-only file never land in a more open one: every written file is owner-only (FR-006), and the copy review says so.

### Session controls and tools (part 3; depends on spec 058 #473)

- **FR-030** `[IMPLEMENTED]` Agent dialog rows (spec 058 FR-030 layout, coordinated with its owner): **Switch off** / **Switch on** for this session using
  `agents:setMcp` (the row's existing switch, named "Switch off/on <server> for <agent> in this session": 058's verb, this session's
  scope; delta 2026-10-22, merge with 058's words; no separate Start/Stop buttons, 058 Q1) (same rules: a folder extra that is off in the folder cannot be started here and says why); **Restart** as spec 058
  FR-031; **Sign in** only when spec 058 FR-064 reports `canSignIn` (not built here; nothing is shown until then); **Remove…** for entries from a global file or a
  folder extra; other rows say *managed by <app>* or *built-in*.
- **FR-031** `[IMPLEMENTED]` `AgentAdapter.listMcpTools?(sessionId, server): Promise<{name: string; description?: string}[]>`, capability
  `mcpTools?: boolean`:
  - Copilot: `session.rpc.mcp.listTools({serverName})` (`read:` SDK `rpc.d.ts`, experimental; throws when not connected).
  - Claude Code: the `tools` of that server in the `mcp_status` reply (`read:` docs `McpServerStatus.tools`).
  - Codex: `mcpServerStatus/list {threadId, serverName, detail: "toolsAndAuthOnly"}`, the `tools` map (`read:` generated app-server schema
    `ListMcpServerStatusResponse`, codex-cli 0.163.0).
- **FR-032** `[IMPLEMENTED]` `agents:mcpTools(id, name)`: known agent, valid name, running session; at most 500 tools, names cut at 128 characters,
  descriptions reduced to their first line, cut at 200 characters and masked (`maskMcpError` with the session's secret values); 10 s
  timeout; errors masked. Loaded only when a row is expanded, cached in the window until the dialog closes or the server restarts.
- **FR-033** `[IMPLEMENTED]` The expanded row lists the tools (text at least 10.5px, scrolls inside the dialog at 1280x800), "N tools", and the empty,
  not-running and failed states (Story 5).

### Single tools on and off (part 4; owner, 2026-10-21 22:10 UTC)

Owner decision (Vikram, Telegram 2026-10-21 22:10 UTC): "We should also have the ability to enable/disable individual tools, like the
VS Code UI supports, as some people may want to give access to read email but not send email."

- **FR-060** `[IMPLEMENTED]` In the expanded tools list (FR-033) each tool has an on/off checkbox and the server a tri-state checkbox (all / some / none).
  Nothing is turned off automatically (no "write-like" guess): only what the user unticks.
- **FR-061** `[IMPLEMENTED]` **Scope and storage**: per folder (the agent's folder key, as folder extras), for every server of that folder's agents
  whatever its source; kept in Durbar's MCP store file next to the extras (`toolsOff: {<folder>: {<server>: [tool...]}}`, names only, at
  most 200 servers x 500 tools per folder). No per-session override (not cheap: it would need its own store; a follow-up if wanted).
  `agents:setMcpToolsOff(id, server, off[])` maps the agent to its folder in main (the window never sends a folder key).
- **FR-062** `[IMPLEMENTED]` **Enforced by the agent app**, passed with every start and resume as `StartOptions.disabledMcpTools` (`{server: tools[]}`):
  - Copilot: session config `excludedTools: ["mcp:<server>-<tool>", ...]` (`read:` SDK 1.0.22 `types.d.ts` `excludedTools` "always
    takes precedence" and takes the source-qualified patterns `mcp:<name>`; `toolSet.d.ts` `addMcp(toolName)` takes "the runtime's
    canonical wire name for the MCP tool (e.g. `github-list_issues`)" and `toolSet.js` builds the filter string as `` `mcp:${toolName}` ``,
    so `mcp:github-list_issues` is the SDK's own form; checked 2026-10-22, review on #503). `[KNOWN GAP]` not run on a real account:
    that every server's wire name is exactly `<server>-<tool>` (for example a server name with a dot) is not verified; the broker
    (FR-063) is the second guard for calls that ask;
  - Claude Code: `--disallowedTools mcp__<server>__<tool>` (server name with characters outside `[A-Za-z0-9_-]` as `_`, as the CLI builds it;
    `read:` CLI docs and `claudeMap.ts`), added to the mode's own list;
  - Codex: `config.mcp_servers.<server>.disabled_tools = [...]` on thread start/resume (`read:` codex-cli 0.163.0 strings: the
    `codex mcp get` printout lists `disabled_tools`), merged with Durbar's own entry or as an override of the user's server (as
    `enabled = false` already is, spec 012 FR-147). `real:` 2026-10-22, codex-cli 0.163.0, spec 069 T060 scratch home, 0 credits:
    with `-c 'mcp_servers.durbar-demo.disabled_tools=["echo"]'`, `codex app-server` `mcpServerStatus/list` listed only `secret_env`
    of the demo server's two tools (`echo` hidden), `codex mcp get` shows `disabled_tools: echo`, and a string instead of an array is
    refused at load. The same key in thread/start `config` (what Durbar sends) was not run. `[KNOWN GAP]` (review on #503): for a
    server from the user's own `config.toml`, Durbar sends only `{disabled_tools}` for it and relies on Codex merging that into the
    user's entry (as the `-c` dotted override above did) rather than replacing the entry; no Codex schema or docs are in the repo to
    confirm this for thread `config`, so Codex enforcement of single tools on a user's server is unverified (the broker refuses the
    calls that ask; Codex in Allow all does not ask).
  A change applies to **new sessions and after Restart session with these servers**; the expanded list says so. No app is known to switch
  one tool live, so none is claimed.
- **FR-063** `[IMPLEMENTED]` **Defence in depth**: each adapter's permission broker refuses an MCP request for a turned-off tool (server and tool name, or
  Claude's `mcp__<server>__<tool>`), in every mode, with "This tool is turned off in Agent Durbar (<server> › <tool>). Do not retry it." and
  a denied card in the chat. (Calls an app approves on its own, such as Claude Code or Codex in Allow all, never reach the broker; there
  the app's own filter above is the guard.) Change 2026-10-22 (review on #503): only tools named with `[A-Za-z0-9_.-]` (1-128
  characters, `MCP_TOOL_OFF_RE`) can be turned off, because Claude Code's `--disallowedTools` cannot carry other names and, in Allow
  all, nothing else would block them; for other names the checkbox is disabled with "Agent Durbar can only turn off tools named with
  letters, digits, _ . or -", the server's *all off* skips them and the list says how many cannot be turned off, and main refuses
  such a name (`agents:setMcpToolsOff`) and drops it from the stored file. The broker's wire-name key `<server>-<tool>` can match two
  pairs (server `a-b` tool `c`, server `a` tool `b-c`): that is Copilot's own name, which carries no separator either, so the broker
  can only over-block (refuse the other tool too), never let a turned-off tool through; a request with a server name is matched on
  `<server>/<tool>` first.
- **FR-064** `[IMPLEMENTED]` An app whose adapter does not offer per-tool filtering (capability `mcpToolFilter` missing) shows the checkboxes disabled with
  the tooltip "This app can't turn off single tools". All three adapters set it.
- **FR-065** `[KNOWN GAP]` A global server's per-tool list is not written into the agent apps' own files (only Codex's format has a
  `disabled_tools` key; Copilot's `tools` is an allow list that would need the full tool list; Claude Code's user file has none). The
  Durbar per-folder list applies to Durbar's sessions only.

### Simulator and tests (constitution IV)

- **FR-040** (part 1 `[IMPLEMENTED]`: the fake lists live in the simulator page, `sim.ts`; the temp-folder fixtures are in `test:mcpglobal`) Simulator: the three global lists come from fixture files under a temp folder (`DURBAR_COPILOT_DIR`, `CODEX_HOME`,
  `CLAUDE_CONFIG_DIR` dev hooks), so the add, confirmation and harmonize flows run without touching the user's files; the sim adapters
  answer `listMcpTools` with fake tools.
- **FR-041** (part 1 `[IMPLEMENTED]`, `scripts/test-mcp-global.ts`, mutation-checked on the hash check and the marker removal) Unit tests (0 credits): parsers and editors per format with fixtures (comments, unknown keys, CRLF, Windows paths in args,
  a Codex file with other tables before and after, inline-table refusal, parse-fail refusal), backup made and pruned to 3, atomic
  write, changed-since refusal, token expiry, masking of the preview, no secret value in any IPC reply or log line (planted-value scan),
  Claude list merged only into Claude agents' options, minus the Settings off-list, a folder extra winning, its values in the masking
  list (through `registerMcpIpc`, change 2026-10-22), symlinked files, TOML escapes.
- **FR-042** (part 1 `[IMPLEMENTED]`: `docs/screenshots/069-mcp-global-{settings,add,review}-<w>x<h>.png`) Screenshots at 1440x900 and 1280x800: the add form with the global choice, the per-file confirmation, the Settings list with
  source chips (part 1); harmonize (part 2); the expanded tools list (part 3).

- **FR-012** `[IMPLEMENTED]` (found while building) Views of the apps' files mask secret-shaped arguments, flag values and URL keys with
  the shared rules (`maskSecretCommand`, `maskSecretArgs`, `maskSecretUrl`), because another app's file may hold a token in an argument.
  The add form's hint under *Environment variables* and *Headers* says what happens to a typed value for the chosen scope and mode.

### Honest limits

- **FR-050** `[IMPLEMENTED]` Checked against the real Copilot CLI, Claude Code and Codex reading the written files (T060), 0 credits, no
  prompt, in a scratch home (`HOME`, `USERPROFILE`, `XDG_*` in a temporary folder; no real user file read or written):
  `real:` 2026-10-22, GitHub Copilot CLI 1.0.101, Claude Code 2.1.304, codex-cli 0.163.0, the main-process write path
  (`GlobalLists.preview`/`apply`/`removePreview`) driven by a script on the part 4 branch.
  - Copilot CLI: `copilot mcp list` lists the stdio (`local`) and two http entries under *User servers*; `copilot mcp get <name> --json`
    shows them as written, `enabled: true`.
  - Claude Code: `claude mcp list` / `claude mcp get` (user scope) list all three; the stdio demo server is *Connected*; a missing
    referenced variable shows as a warning ("Missing environment variables: X_API_KEY"), not an error.
  - Codex: `codex mcp list` / `codex mcp list --json` / `codex mcp get` show `env_vars = ["DEMO_KEY"]`, `env_http_headers` and
    `bearer_token_env_var` as written.
  - Every other key of the JSON files (unknown top-level keys, `projects`, an unknown key inside another server) and every other byte of
    the Codex file (comments, odd spacing, other tables) are kept: add then remove of all three gave the same Codex bytes and the same
    JSON content. Backups next to each file, mode 600, pruned to the newest 3 after six writes; the write is a rename (new inode, no
    `.durbar-tmp` left), the file mode was kept (664 stayed 664; since the change of 2026-10-22 a written file is made owner-only, FR-006, `test:` only), new files are created 600. A file changed after the review is refused.
    Missing files are created (`~/.claude.json` as `{"mcpServers": ...}` only) and all three CLIs list the entry.
  - Remove: each CLI no longer lists the server.
  - Found and fixed: a Codex file that does not parse (an unclosed `[table` header) was appended to instead of refused; see *Changes*.
  - Claude Code rewrites `~/.claude.json` with its own keys (`firstStartTime`, `userID`, migrations) when it runs: the review's hash
    check (FR-006) is what keeps such a concurrent write from being lost.
- **FR-051** Claude Code `${NAME}` in the user list `[IMPLEMENTED]` (`real:` 2026-10-22, Claude Code 2.1.304: the stdio demo server
  started by `claude mcp get` received the variable's value, not the literal `${DEMO_KEY}`). Codex `env_vars` `[IMPLEMENTED]` (`real:`
  the same check through `codex app-server` `mcpServerStatus/list`). Copilot `${NAME}` expansion (Q6) stays `[KNOWN GAP]`: the Copilot
  CLI stores and shows the literal `${NAME}` (`copilot mcp get --json --show-secrets`) and starts MCP servers only inside a signed-in
  session, which this check did not run; the review keeps saying "not verified for Copilot".

## Success criteria

- **SC-001** A server added for all folders appears, with the right source chips, in Settings and in a new agent of each chosen app, with
  one confirmation.
- **SC-002** No secret value reaches the window, a log, a toast or a backup in another folder (planted-value tests).
- **SC-003** Every edit of an app's file leaves every other byte of that file unchanged (Codex) or every other key unchanged (JSON),
  with a backup.

## Delivery

1. PR 1 (this branch): FR-001..FR-011, FR-040/041 parts, screenshots of the form and confirmation.
2. PR 2: FR-020..FR-022.
3. PR 3, after #473: FR-030..FR-033. Sign in stays with spec 058 (Paco, #364).
4. PR 4 (stacked on PR 3): FR-060..FR-064.

## Changes

### 2026-10-31: MCP context cost (spec 100)

Settings > MCP servers adds the warning levels and each server's last figures; Codex's `mcpServerStatus/list` also feeds an estimate (schemas are not kept). Owned by [spec 100](../100-mcp-context/spec.md) FR-001, FR-012, FR-020.

### 2026-10-29: index status text kept from before the fixed status words (spec 021 FR-063)

The `status:` of the specs-index block used to read (moved here unchanged; the block now has one status word and a short note):

> parts 1-4 **built** 2026-10-21 (add/remove for all folders, harmonize, tools on expand and Remove in the agent dialog on top of spec 058's state words and Details, single tools on and off per folder; unit tests on fakes, simulator drivers; real check T060 2026-10-22: Copilot CLI, Claude Code and Codex list the written entries, 0 credits; Codex `disabled_tools` seen hiding a tool; parts 3-4 otherwise not run on a real account); owner questions Q1-Q6 answered 2026-10-22 (defaults kept)


- **2026-10-22 (T060, real check):** a Codex `config.toml` that does not parse must be refused like a JSON file that does not parse
  (acceptance 2 of story 1). The line reader skipped lines it did not understand, so a file with an unclosed table header
  (`[mcp_servers.x`), which `codex mcp list` refuses to load ("unclosed table, expected `]`"), got a new table appended. Now every
  line must be a table header, a `key = value` (dotted and quoted keys allowed), the rest of a multi-line array, inline table or
  string, a comment or a blank line; otherwise the read, add and remove are refused with "This config.toml does not parse (line N)".
  Lines longer than 16 KiB stay unread, as before. `real:` the five refused and five accepted fixtures of `test:mcpglobal` give the same
  verdict in codex-cli 0.163.0. (FR-003, T061)

- **2026-10-22 (review on #489):** four findings fixed.
  1. **Symlinked files** (FR-006): a `~/.claude.json` or `~/.codex/config.toml` that is a symbolic link (dotfile managers) was replaced by
     a plain file by the rename, and the link target never changed. The write now follows the link (also a chain, or a link to a file
     not created yet): backup, temporary file and rename happen next to the real file, and the link stays. A link that cannot be
     followed (a loop) is refused, nothing written.
  2. **TOML escapes** (FR-002): basic strings were unescaped by sequential replaces, so `"C:\\notes\\tmp"` read as `C:`, a newline,
     `otes`, a tab, `mp`. Strings are now decoded in one pass (`\uXXXX`, `\UXXXXXXXX`, `\"`, `\\`, `\b`, `\f`, `\n`, `\r`, `\t`, and TOML 1.1's
     `\e`, `\xHH`); an undefined escape is kept as written; literal strings are taken as written; quoted table keys use the same decoder.
  3. **One helper, not two**: the string, array and comment helpers are shared by spec 061's folder reader and this spec's reader
     (`src/main/codextoml.ts`), so 061 gets the same fix; the Copilot folder comes from `mcpfiles.copilotDir`. FR-002 and the 061 line
     below no longer claim that 069 reuses `readCodexMcpToml` itself (the two loops want different things: 061 lenient, 069 strict).
  4. **FR-009 tested** (FR-041): the merge is one function (`mergeSessionServers`, `sessionGlobalFor`) and `test:mcpglobal` runs
     `registerMcpIpc`: Claude agents only, the Settings off-list honoured, a folder extra wins, the user list's values masked. (T062)

- **2026-10-22 (review on #489 by Paco's agent, CHANGES_REQUESTED at b09e5ed5):** all findings fixed (T065).
  1. **Owner-only files** (FR-006): plain values were written into a file that kept its 0644 mode. Every write now leaves the file
     owner-only (group and other bits removed, a stricter mode kept), the temporary file is created with that mode, and the plain
     warning names the real exposure (FR-004).
  2. **Surgical JSON edit** (FR-003): `jsonWrite` re-serialised the whole file (4-space indent became 2, `12345678901234567890` became
     `12345678901234567000`, `1.0` became `1`, escapes changed) while the review says nothing else changes. Only the server's member is
     now inserted, replaced or deleted in the text; the rest stays byte for byte. Tests: big integers, `1.0`, escapes, 4-space and tab
     indent, CRLF, one-line files, key order, add/replace/remove of the first, middle, last and only member, comments refused.
  3. **Backup content tested**: `test:mcpglobal` asserts the backup's bytes equal the file's previous bytes (an empty backup failed no
     test before).
  4. **Copilot note** (FR-004, FR-051): with Copilot ticked in reference mode, its review item says `${NAME}` expansion is not verified.
  5. **FR-004 aligned with the code**: an `Authorization` header is referenced through `env_http_headers` like any header.
  6. **Smaller**: the Claude MCP JSON goes through a 0600 temp file instead of argv (FR-009); the hash is checked again right before the
     rename (FR-006); README and the Settings note say that restoring a backup is manual.

- **2026-10-22 (second review on #492 by Paco's agent, CHANGES_REQUESTED at 00d26a4d):** all findings fixed (T066).
  1. **Copying a secret into a more open file**: `copyPreview` writes plain values as they are; with #489's owner-only writes (FR-006)
     the target file is 0600 after the copy (`test:` a plain secret from a 0600 `~/.claude.json` copied into a 0644 Codex
     `config.toml` leaves it 0600), and the copy review says the file is left readable only by you.
  2. **Fields lost on replace** (FR-023): unknown fields (Claude `oauth`, `headersHelper`, Copilot `timeout`, Codex keys and
     sub-tables the writer does not know) made a silent partial copy; now the copy is refused naming them.
  3. **Values that became empty** (FR-023): a Codex `env` value that is not a simple string (a number, a multi-line string) was read
     as `""`; now it is not copyable, with the key named. The same for non-string JSON values and Codex `args` that are not strings.

- **2026-10-22 (review on #492):** two findings fixed.
  1. **Secret in the copy review** (FR-012, SC-002): the review of a copy masked env and header values only; a token in the source
     entry's command, arguments or URL reached the window. The review (`previewText`, also the add review) now masks command,
     arguments and URL with the shared rules (`maskSecretCommand`, `maskSecretArgs`, `maskSecretUrl`); the file still gets the real
     values. `test:` planted values in a Codex entry's command, `--api-key` argument and `?api_key=` URL never appear in `copyPreview`.
  2. **A copy lost meaning** (FR-020, FR-023): Codex `enabled = false` and `disabled_tools` were not read (a switched-off server was
     copied as on, and Claude sessions would then start it through FR-009); a Copilot `tools` allow list was dropped for Claude Code;
     a JSON `cwd` was dropped while a Codex `cwd` was refused; the diff ignored tools and on/off. Now they are read, kept where the
     target has the field, and otherwise the copy to that file is refused naming the field; the diff names `tools`, `hidden tools`
     and `on/off`. The add form is unchanged. (T063)

- **2026-10-22 (review on #503 by Paco's agent, CHANGES_REQUESTED at f31db855):** both findings fixed (T068).
  1. **Focus keyed on server and tool** (FR-060): after a tool checkbox is toggled, the repaint restored focus by tool name only, so with
     two open servers that share a tool name (`search`) it jumped to the first server's box, and when the list closed it fell to `body`.
     The repaint now keys a checkbox on `data-tsrv` + `data-tool` (and the tri-state on its server), falls back to that server's tools
     toggle (`data-tools`), then to its switch. `shots-069-mcp-tools` focuses a checkbox and presses Space (a real key event), with two
     open servers sharing a tool name.
  2. **Disabled checkboxes say why, visibly, and stay focusable** (FR-063, FR-064): a box that cannot be changed (the app cannot filter
     single tools, or a tool name the filters cannot carry) is `aria-disabled="true"` instead of `disabled`: it stays in the Tab order,
     a click or Space does nothing, and `aria-describedby` points to the visible reason (the header note for the app; a short
     "can't be turned off: name has other characters" next to that tool).

- **2026-10-22 (review on #503):** Copilot's `excludedTools` form `mcp:<server>-<tool>` checked against the SDK's own `ToolSet.addMcp`
  (`read:`, FR-062; wire names of every server still `[KNOWN GAP]`); Codex merging `{disabled_tools}` into a user's own server marked
  `[KNOWN GAP]` (FR-062); tool names outside `[A-Za-z0-9_.-]` can no longer be turned off (they were not blocked at all in Claude Code's
  Allow all; FR-063, `test:mcpservertools`); the `<server>-<tool>` key collision documented (over-blocks only). (T064)
- **2026-10-22 (review on #499 by Paco's agent, CHANGES_REQUESTED at 1776c6c3):** all findings fixed (T067).
  1. **Remove removes every copy** (FR-030): a server that is both in an agent app's list and a folder extra kept its row after
     *Remove…*, which removed only the list copies. The Remove picker (the Settings `removeGlobal` dialog, reused) now lists every place
     the server comes from, all ticked: each agent app's list and "This folder's extras in Agent Durbar"; the folder copy is deleted with
     the folder's existing remove (`mcpRemove`), the app lists through the usual per-file review.
  2. **Switch words** (FR-030, spec 058 FR-066): with a running session the switch keeps FR-066's words, "Switch off <server> for
     <agent> in this session"; with no running session it says "Switch off <server> for <agent> when its session starts". The footer
     says the true scope (`agents:setMcp` keeps it per agent for this app run): "A switch stays for this agent, also in its next
     sessions, until the app is closed."
  3. **Codex tools past the first page** (FR-031): `listMcpTools` asked `mcpServerStatus/list` with `limit: 10` and read one page, so if
     Codex ignored `serverName`, a server past the tenth read as not running. It now asks 100 per page and follows `nextCursor` (at
     most 20 pages) until the server is found; only then "not running in this session". `test:` the fake app-server ignores
     `serverName` and pages 10 at a time; the 23rd server's tools are found on page 3.

- **2026-10-22 (re-review on #499 by Paco's agent, CHANGES_REQUESTED at c6bdc3d4):** two findings fixed (T068).
  1. **Repeated cursor** (FR-031): the stop on a `nextCursor` already asked for was not tested (the 20-page bound hid its loss). `test:`
     a fake app-server that always answers the same `nextCursor`: two requests, then "not running in this session".
  2. **Cancel keeps the folder copy** (FR-030): in the combined Remove picker the folder copy was deleted before the agent apps' file
     review, so cancelling the review left it deleted. The folder copy is now one more entry of that review ("This folder's extras in
     Agent Durbar": the server and its stored secret values are deleted) and is deleted only when the review is confirmed; with only
     the folder ticked, the picker's *Remove* is the confirmation. The picker's folder row says that its stored secret values are
     deleted. `sim:` `shots-069-mcp-tools` cancels the review and finds the folder copy still there, then confirms and finds both gone.

- **2026-10-22 (merge with spec 058's MCP words, #538; author's call, owner's scope kept):** part 3 now sits on spec 058's row instead
  of beside it. One row, one repaint path (058's: in-place repaint that keeps focus and scroll, live refresh from `mcp` events with the
  polite announcement). Changed against FR-030 and FR-033 as first built:
  1. **Words.** The server state is 058's word and icon (Running, Failed, Needs sign-in, ...; FR-001), its hint and *Details* / *Copy*
     (FR-006, FR-007); the raw status text and the 160-character error note of part 3 are gone. The switch keeps 058's verb with this
     spec's scope: "Switch off/on <server> for <agent> in this session" (was "Stop/Start ..."). Same `agents:setMcp` control, so no
     extra Start or Stop button (058 Q1: one control per meaning).
  2. **Kept from part 3:** the name button that opens the tools list (with 058's full-name tooltip on the name), **Remove…**, the
     *managed by* / *built-in* row tooltip, and the tools refetch after a Restart. 058's 1.5 s follow-up repaint after Restart is not
     brought back: the `mcp` event refresh replaces it.
  3. **Simulator:** the canned tools follow the row's state (`simServer`), so a server that 058's sim shows as failed or needing sign-in
     says "Could not list the tools: ... is not connected", and lists its tools after a Restart fixes it.
  `sim:` `shots-069-mcp-tools` (asserts 058's word and Details on the failed row too), `shots-058-mcp-words`, `shots-058-mcp-restart`.
- **2026-10-22 (part 4 on the merged row):** the tool checkboxes and the server's tri-state box stay inside the tools list of spec 058's
  row; 058's repaint keeps the focus on them too (`data-tool`, `data-tall`) along with its scroll position, and turning a tool off is
  never announced as a state change. `sim:` `shots-069-mcp-tools` (part 4 steps) after the merge.
- **2026-10-23 (spec 058 FR-186, owner Q22 B on #629; no code yet):** FR-009's pass-through changes for Claude Code. An `http` or `sse`
  entry of Claude Code's user list now also brings an allow-listed part of its `oauth` object into Durbar's `--mcp-config` copy
  (`clientId`, `callbackPort`, `authServerMetadataUrl`, `scopes`, each type-checked; all or nothing), never `clientSecret` or any
  other key, and nothing from it is logged. The copy between apps (FR-021, FR-023) is unchanged: `oauth` is still a field the other
  apps' writers do not carry, and Durbar never writes `oauth` into an app's file. Requirement, tests and evidence:
  [spec 058 FR-186](../058-mcp-session-controls/spec.md) (task T158 there).
- **2026-11-03 (owner Vikram, Telegram; FR-067, FR-068, T069, T070):** two UI faults and one figure in the chat's tools list.
  - **FR-067, a visible control and a list that fits.** The tiny ▸ before the name was the only way in. Each row now has a *Tools*
    button in its button row (the row's `btn sm` look, with a wrench icon; reused: `.btn.sm`, the row's `srv-act` group, the same
    `data-tools` toggle and focus-keeping repaint). It says "Tools" until the list is loaded, then "Tools (24)", or "Tools: 20 of 24 on" when some
    are off; `aria-expanded`, `aria-controls`, Enter and Space. The name still toggles (`data-tn`). Settings > MCP servers has no tools list
    (checked: the list exists only in this dialog). Each tool row stays inside the card: the name on one line (cut with an ellipsis), the
    description under it clamped to 2 lines with the full text in its `title` (the tooltip the dialog already uses), `min-width: 0` and
    `overflow-wrap: anywhere`; the list never scrolls sideways; text stays at 10.5 px or more.
  - **FR-068, the figure counts the ticked tools.** Spec 100's row figure ("19k tokens, largest") is a total per server: no agent app reports
    one per tool, and the tools list carries no schema. So each tool gets a share of the server's figure in proportion to spec 100's
    estimator (FR-002) over its name and description, shown as "about N tokens" next to the name. Unticking tools lowers the row's figure
    by their shares, live: "about 35k tokens (with 4 of 5 tools; applies after Restart session)". The agent app's report is of the running
    session, so the shares are against the off list that session started with (as the dialog opened, or after *Restart session* succeeded);
    with nothing changed the reported figure is shown untouched. Nothing is shown without a report, a loaded list or a figure.
    `[KNOWN GAP]` the baseline is the off list when the dialog opened: tools turned off in an earlier dialog and not yet restarted count as
    already off. Spec 100 owns the figure; its *Changes* point here.
  `sim:` `shots-069-mcp-tools` (25 tools with very long names and descriptions, both sizes, Clean Office and Retro Pixel; mutations: no clamp,
  no `min-width`, off list ignored each fail it). The Stone look is not on main. Not verified on macOS or Windows.

- **2026-11-12 (owner Vikram, from the real app; FR-069, T071, issue #1624):** switching an MCP server off in Settings scrolled the page back
  to the top.
  - **FR-069, a switch in Settings keeps the page where it is.** The switches of the *From the Copilot CLI list* rows and the *Claude Code* list
    rebuild the whole Settings page after they are saved, and the rebuilt page started at its top with the focus
    on nothing. Now a repaint of Settings (every call of it except the opening) keeps the body's scroll position and the focused control (its
    id, or its row's server name and action), as spec 058's live list repaint (FR-083) already does for its own box; the open or closed state
    of *Advanced: MCP servers* was already kept. Parts above the switch that arrive after the paint (agent app accounts,
    quota, sandbox, policy rows) make the page shorter at first, so the position is set again as the page grows until the person scrolls, presses a
    key or clicks (or 4 s have passed); the browser's scroll anchoring is off meanwhile. Only a person's own action (a search, a section
    jump, scrolling) moves the page; spec 112 FR-004 says the same of its search. *Acceptance:* with the page scrolled well below its top,
    each of these Settings switches is turned off and on again, at 1440x900 and 1280x800: the Copilot CLI list switch, the Claude Code list switch,
    Serious mode, Motion, Notifications, Coffee break resume, Still highlights, MCP sign-in refresh, Auto-follow, Live activity, Diagnostics
    and the Lounge switch; the scroll position is unchanged (within 1 px), the focus is on the same control and the Advanced block is open.
    Before the change only the first two jumped (to 0, with the focus lost); the others change themselves in place.
  `sim:` `check-069-toggle-scroll` (read once two frames have passed and the page height has not changed for ten frames; mutations: the
  restore dropped, the re-set on growth dropped and the focus restore dropped each fail it at its labelled assertion). Not verified on macOS
  or Windows. `[KNOWN GAP]` the *World* choice (it repaints Settings through the same path) is shown only in the Real office with two or more
  worlds, which the simulator does not offer on main, so it is not driven.

- **2026-11-13 (issue #1639, found in the review of #1637; FR-070, T072; security-relevant; scope, plain values and kept values from the review of #1650; name rule, vault-free notes and search from its second review; URL words and real regions from its third; word and length caps, `hook`/`dsn` name endings from its fourth):** the Copilot CLI list's values were not in the
  mask list.
  - **FR-070, a Copilot session's text is masked with the Copilot CLI list's values.** `secretValuesFor` (FR-009) built the list of
    values that mask a session's MCP errors, failed tool cards, edits, resumed history and the other callers of `secretValuesFor` (notes,
    conversation search) from the folder extras and Claude Code's user list only. The Copilot CLI list (`~/.copilot/mcp-config.json`, which
    the Copilot runtime loads itself) was read only for names and addresses, so a header or env value of a server there was hidden only
    when it had a known token shape; a server that echoed a shape-less key in its error showed it under *Details* and in *Copy diagnostics*
    (spec 058 FR-006, FR-093). Now the env and header values of the servers of that list join the list, with these rules:
    - **Copilot agents only** (`appOf` is `copilot`, or unknown: then masked too), since only the Copilot runtime gives those servers
      the values; a Claude or Codex agent's text is not masked with them (their servers were never given them).
    - **Plain setting values are left out, by name and by value** (`copilotListValues` and `plainSettingValue` in
      `src/main/mcpmask.ts`; second review of #1650), since the mask is a plain substring replace and such a value would turn that
      text into `[redacted]` everywhere in the agent's edits, history and notes:
      - **A secret-looking name masks every value**: when the env or header name is secret by `secretFlag` (the rule the flag,
        query and `NAME=` masks use: `SMTP_PASSWORD`, `DB_PASS`, `GITHUB_TOKEN`, `X-Api-Key`, `Authorization`, `Cookie`) or has one
        of this list's own words `pin`, `otp`, `totp`, `mfa`, `hook`, `hooks`, `webhook` (also inside a word: `SLACKWEBHOOK`), `dsn`,
        `seed` or `salt`, or a word that ends in `hook`, `hooks` or `dsn` (`SLACKHOOK`, `SENTRYDSN`; fourth review of #1650; not
        `HOOKUP`, `SEEDING` or `SPINNER`) (`PIN_CODE`, `SLACK_WEBHOOK`, `SENTRY_DSN`, `HOOKS_URL`; a capability URL is the secret itself; `secretFlag` itself is
        unchanged), every value of 4 or more characters joins the list whatever its form (16 letters, a 6-digit PIN,
        `admin/s3cr3t-passw0rd`, any URL), except the words `true`, `false`, `none` and `null` (any case), which cannot be a secret
        (`AUTH_ENABLED: true` stays readable).
      - **Under any other name** (`NODE_ENV`, `PORT`, `Accept`, `API_URL`, `AWS_REGION`), a plain setting value is left out: a number
        or dotted version of up to 15 digits; one word of up to 16 letters in one case (`true`, `info`, `DEBUG`, `Production`); a media
        type whose top-level type is registered (`application`, `audio`, `font`, `haptics`, `image`, `message`, `model`, `multipart`,
        `text`, `video`: `application/json`, not `admin/x`); an `http`/`https` URL with no user-info, query or fragment
        (`https://api.github.com/v3/repos`); `localhost` or a dotted host name or IPv4 address with a port (`localhost:3000`,
        `db.internal:5432`; not `admin:12345`); an absolute path (`/usr/local/bin`, `C:\Program Files\nodejs`, `~/bin`); a cloud
        region (third review of #1650: a real prefix `us`, `eu`, `ap`, `sa`, `ca`, `me`, `af`, `il`, `mx` or `cn`, optionally `-gov` or
        `-iso`, then a direction `north`, `south`, `east`, `west`, `central`, `northeast`, `northwest`, `southeast` or `southwest`, then
        `-` and one or two digits: `us-east-1`, `eu-west-3`, `ap-southeast-2`, `cn-north-1`, `us-gov-west-1`; not a passphrase shape
        like `bad-staple-horse-7`).
      - **A URL is plain only when every path segment and the left-most host label is a plain word** (third review of #1650):
        one to four lower-case words of up to 16 letters joined by `-`, `_` or `.`, with an optional leading `.` (`repos`,
        `.well-known`, `openid-configuration`), and at most 40 characters (fourth review of #1650: a long letters-only chain is
        masked); `v` and up to 3 digits (`v3`); or up to 6 digits; an empty segment (a trailing `/`) is fine. Upper case, letters mixed with digits, or a longer digit run masks
        the whole URL (`https://hooks.zapier.com/hooks/catch/1234567/abc9xyz/`, `https://example.com/hook/3f9a1c2b7d`,
        `https://abc123.ngrok.io`, `/repos/Owner/Repo`: over-masking accepted). The left-most host label of a `host:port` value
        follows the same rule. The other host labels, and the segments of a file path, must each be at most 40 characters of letters,
        digits, `.`, `_`, `-`, `~` (and spaces in a path) and not token-like (not upper case, lower case and digits together, and
        not letters and digits together in 16 or more characters). A value over 256 characters is never plain.
      - Any other value of 4 or more characters counts (`mcpSecretValues`' rule: under 4 is skipped). These rules apply to this list
        only; the folder extras and Claude Code's list keep every value of 4 or more characters, as on `main`.
      - `[KNOWN GAP]` a secret of one of those plain forms under a name with neither a secret word nor one of the words above
        (`MY_VALUE: 482913`, `KEYWORD: qwhzmtrbvkpdlsfn`; a URL whose secret path part, or whose left-most host label, is lower-case
        letters only in the plain-word form above, at most 40 characters: `https://example.com/i/qwhzmtrbvkpdlsfn`,
        `https://qwhzmtrbvkpdlsfn.example.com/`, `https://qwhz-mtrb-vkpd-lsfn.example.com`, `HOST: qwhzmtrbvkpdlsfn.internal:5432`;
        a file path with a letters-only segment) is not in the list, and the shape rules (`redact`) do not
        catch it either: it shows in clear if the server echoes it. The other way, an ordinary value under a secret-looking name
        (`TOKEN_URL: https://auth.example.com/token`, `AUTH_MODE: oauth`) is masked everywhere in that agent's text (over-masking
        accepted, as `secretFlag` accepts it).
    - **Read on every call and kept for the run**: the list is read again on every call (as `serverUrlOf` reads it, `cli()`), in one
      read that also gives the list's names (no second read of the file per call), and every value read for an agent, also at its
      session start (`optionsFor`), is kept for that agent until Durbar quits: a value the user rotated or removed, or a file half-written
      or briefly invalid, does not drop a value the running server may still echo. Kept in main memory only, never written.
    - **Independent of the folder store, both ways**: the file is read outside the folder store's `try`, so a store that cannot be read
      (or a Claude list read that fails) still leaves the Copilot values in the list; and a Copilot list read that fails still gives the
      folder extras and Claude Code's values (the store is then asked with no reserved names, so an extra of the same name as a Copilot
      server counts too: masking more is safe).
    - **Notes and search without the vault**: `copilotValuesFor` (the same read and per-agent keep, no folder store, so it can never
      unlock the vault) gives a Copilot agent's Copilot-list values on their own. `sessionMaskValues` (`src/main/convmask.ts`) is the one
      choice both callers use: `secretValuesFor` when the vault needs no prompt, otherwise `copilotValuesFor`; spec 083 Notes
      (`sessionValues` in `src/main/main.ts`) and conversation search (`scanSecretValues`, open agents) both call it, so a locked vault no
      longer drops these values from a note or a search hit.
    - All servers of the file count, also one switched off in Settings (the runtime still has the value in its file).
    The values stay in main: never in a reply, a log line or the view `cliServers` returns (still names, transports, commands, arguments
    and addresses only). `[KNOWN GAP]`s, not changed here:
    - Only entries `parseMcpConfig` accepts give values: an entry it skips (a name that is empty once cleaned, an unknown `type`, an
      `http` entry without `url`), a non-string value, a stdio entry's `headers` and an http entry's `env` add nothing.
    - A `${VAR}` reference masks only its literal text; if the Copilot runtime expands it, the expanded value is not in the list (not
      checked in the Copilot docs).
    - `copilotDir` ignores `COPILOT_HOME` (only `DURBAR_COPILOT_DIR` in dev and tests): with `COPILOT_HOME` set, the runtime's file is not
      the one read, so its values are not masked (the same holds for the Settings list, spec 019).
    - Notes (spec 083) and conversation search get these values only for an open agent (`copilotValuesFor` keys on the agent): a past
      session in search, or a note with no agent, is masked without them. The `main.ts` wiring of `sessionValues` is read, not unit
      tested; `sessionMaskValues` and `scanSecretValues` are.
    - Codex: the values of Codex's own `config.toml` servers (which the Codex runtime starts itself) are not in the list either
      (`sessionGlobalFor` gives Claude's list only); a Codex server that echoes a shape-less value still shows it.
  `test:` `test:mcpglobal` *FR-070* (planted shape-less values in a Copilot-list header and env, through `registerMcpIpc`'s `agents:mcp`
  reply and spec 058's `diagnostics` text; a Claude agent does not get them, an agent of unknown app does; under non-secret names `true`,
  `production`, `1234`, `application/json`, a plain URL, path, region and `localhost:3000` are left out, and `correct-horse-battery-staple`,
  `admin/s3cr3t-passw0rd`, a 17-letter word and a 16-digit number are not; under `SMTP_PASSWORD`, `PIN_CODE` and `X-Api-Key` plain forms
  are masked, `true` is not; webhook-style URLs with a short id, `abc123.ngrok.io` and `bad-staple-horse-7` are masked under a plain
  name, and any URL under `WEBHOOK_URL`, `SLACK_WEBHOOK`, `HOOK`, `DSN`, `SEED`, `SALT`, `TOTP` or `MFA`; a rewritten file adds the new value and keeps the old one; a throwing folder store keeps the Copilot values
  and a throwing Copilot read keeps the folder and Claude values; a store value inside a Copilot value leaves one `[redacted]` (final
  sort); `copilotValuesFor` never reads the store; one read of the file per call; an injected `log` and `console` see no value);
  `test:convmask` *FR-070* (`sessionMaskValues` and `scanSecretValues` with a locked vault give the Copilot values and never call
  `secretValuesFor`). Mutants listed in the PR comments, each failing at its labelled assertion. Not verified with a real Copilot session
  or server (no AI credits), nor on macOS or Windows (the read is the same `path.join` code `cliServers` already uses).

## Relationship to other specs

- **019 / 020**: the Copilot CLI list stays the source of Copilot's servers; Durbar now also *writes* it (only after confirmation), which
  replaces 019/020's "never written". Folder extras unchanged. Dated note under 019's and 020's `## Changes`.
- **058**: Restart, Restart session, Sign in, the state words, hints, *Details* / *Copy* and the live refresh are 058's; this spec adds the
  tools list, Remove and the session scope in the switch's name to 058's row (delta 2026-10-22).
- **061**: shares the TOML string and comment helpers with `readCodexMcpToml` (`codextoml.ts`; the two line loops differ: 061 is
  lenient, 069 strict) and reuses `copilotDir`; folder-level files are not written by this feature.
- **012** Q8: Claude sessions stay `--strict-mcp-config`; FR-009 passes the user list explicitly.

### 2026-12-08: where the session's values are collected (spec 120 T560 slice 2)

`sessionMaskValues`, `scanSecretValues`, `cleanValues` and `McpValueSources` (FR-070) moved from `src/main/convmask.ts` (removed) to `src/main/heldvalues.ts`, unchanged: they collect the held values (a locked vault still gives only the Copilot CLI list's). Their asserts moved from `test-convmask.ts` to `test-convshown.ts`.

### 2026-12-21: a server's tool list as sent (spec 120 T560 slice 4)

FR-032's mask is superseded: `agents:mcpTools` shows each tool's name and the first line of its description as the MCP server sent them, in the form the window shows (hidden characters as visible marks, terminal sequences out except in a name), with the session's held values (env and header values Durbar holds, FR-070) as `••••••` before the cut; limits, first line, cuts (128, 200), timeout and states unchanged. The error is `failText`'s text with the session's held values hidden, cut at 300, without `maskMcpError`'s second pass. Details and tests: spec 120 `## Changes` 2026-12-21 "T560 slice 4" (`test:mcptools-as-sent`).

- **2026-12-26 (spec 120 T560 slice 5): FR-009 and FR-070 change.** The held list's home is `src/main/heldvalues.ts` (`mcpSecretValues`, `copilotListValues`); wording "masked" is "hidden". New held values: a credential after a scheme in an env value (`AUTH_HEADER=Bearer <token>`), also in `McpStore.knownSecretValues` and `heldOfServers`, and the values that the `${NAME}` references of a server's env and headers resolve to in Durbar's own environment (`referencedValues`, only where it is used as a credential: spec 120 *Changes*, "Review of PR 2424"). The values an agent app reads itself are kept for the run per folder and agent app, not per agent (spec 120 review round 2). `test:mcp-as-sent`, `test:held-credential`.
