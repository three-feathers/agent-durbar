<p align="center">
  <img src="build/icon.svg" alt="Agent Durbar icon: a command prompt wearing a crown, with three bots below" width="96" height="96">
</p>

<h1 align="center">Agent Durbar</h1>

<p align="center"><em>A calm command center for your AI agents</em></p>

<p align="center"><a href="#build-cost-so-far"><img src="docs/build-cost-badge.svg" alt="Build cost, about US$11,376 at API list prices (estimate, not billing)"></a></p>

When you run many agent sessions across several windows, you end up watching your digital agents instead of working. Agent Durbar puts them in one office and shows you only the ones that need you. It is for anyone who works with agents, not only developers: a room is any folder an agent works in.

**[Download the latest for macOS, Windows or Linux](https://github.com/three-feathers/agent-durbar/releases/latest)** (unsigned, see [Install](#install)) · [Website](https://three-feathers.github.io/agent-durbar/)

![The Real office: 15 agents at their desks, the ones that need you marked](docs/screenshots/readme-real-office-1440x900.jpg)

**Works with:** GitHub Copilot, Claude Code and OpenAI Codex ([agent apps](docs/harnesses.md)). **Not yet:** signed builds (your OS warns the first time), auto-update, and Windows tried by hand only once; the spending limit is soft ([known limits](docs/limits.md)).

> **Status:** first stable release, latest [`v0.1.42`](https://github.com/three-feathers/agent-durbar/releases/tag/v0.1.42), unsigned. What changed: [CHANGELOG](CHANGELOG.md).

## What it does

- **An office, not a log:** every agent is a person at a desk in its folder's room; you see who is working, waiting for you or in trouble.
- **Needs you:** one inbox of every agent waiting for an answer or a permission, oldest first.
- **Search conversations:** a box in the top bar (Ctrl+Shift+F) finds what you said in any open or earlier session and opens the chat at that message.
- **Full-screen chat** with tool calls, diffs, questions and files, and the other agents always in view.
- **Three agent apps side by side:** Copilot, Claude Code and Codex, with the same permission modes and spending controls.
- **Sessions that last:** resume after a restart, scheduled prompts, undo file changes, notes.
- **MCP servers** shared across your agent apps, with health, sign-in and what each costs in context.
- **Three looks:** the Real office (shown here), the flat Clean Office (the default) and Retro Pixel.
- **Worlds** for the Real office in Settings > World: the Photo office and the Retro arcade, a hall of arcade cabinets with pixel people ([spec 102](specs/102-worlds-on-demand/spec.md)). `[KNOWN GAP]` the arcade is checked in the simulator on Linux only, not yet on a real graphics card or on Windows.
- **My characters**, your own people at the desks, on any theme ([spec 096](specs/096-ai-character-maker/spec.md)). `[KNOWN GAP]` In the Real office, My characters still shows the world's default people with no line saying why (spec 097 T353 waits). Nothing can make one yet: Codex image generation stays off until it has been tested with a real Codex, so *Make a character with AI…* says so; everything else is checked on the simulator's fake generator only. When it is on, Codex keeps its own copy of each picture under `~/.codex/generated_images/`; Durbar neither reads nor deletes it, and keeps nothing from your description.

![The Needs you inbox over the Real office: permission requests and an error](docs/screenshots/readme-real-inbox-1440x900.jpg)

![Full-screen chat with the other agents in the rail on its left](docs/screenshots/m6-fullchat-sim15-1280x800.png)

Every feature, with its limits: [docs/features.md](docs/features.md).

## Install

Download the build for your system from the [Releases page](https://github.com/three-feathers/agent-durbar/releases) (macOS `.dmg`, Windows `.exe`, Linux `.AppImage`) and check it against `SHA256SUMS.txt`. There is no auto-update. You also need at least one agent app (Copilot, Claude Code or Codex); **Settings > Agent apps** can install it for you.

**The builds are not code-signed** (certificates cost money), so your OS warns you the first time. Only open files from this repository's Releases page.
- **macOS:** on macOS 15 and later, double-click the app, click **Done** (the dialog has no Open button), then open System Settings > Privacy & Security, scroll to **Security**, click **Open Anyway** next to Agent Durbar and confirm with your password or Touch ID. On macOS 14 and earlier, right-click the app and choose **Open**.
- **Windows:** on "Windows protected your PC", click **More info**, then **Run anyway**.
- **Linux:** run `chmod +x Agent-Durbar-*.AppImage && ./Agent-Durbar-*.AppImage` (it needs FUSE 2, see the details).

Every file, the Windows and Mac notes, verifying a download and the requirements: [docs/install.md](docs/install.md).

## Safety model

**Everything runs locally as you; Durbar has no accounts, servers or telemetry and never sees your tokens; agents start Read-only.** Every agent has one of three permission modes, named the same for every agent app:

- **Read-only** (the default): reads inside the session's folders only; everything else is denied.
- **Ask first**: writes, shell commands, URLs and tools wait for *Allow once*, *Allow for this session* or *Deny*. For Copilot, an option in the mode menu, *Let Copilot's reviewer approve safe requests* (off by default, not saved), lets Copilot's own reviewer approve a request once where Durbar would ask. The switch says what Copilot's reviewer is: *A model, not a security boundary: use only with trusted content.* It is built and tested on the simulator only and stays hidden on real Copilot sessions until a real check is recorded ([docs/safety.md](docs/safety.md)).
- **Allow all**: no prompts. Use it only in folders you trust; it asks once to confirm.

**Office memory** ([spec 116](specs/116-durbar-brain/spec.md)): you can link one folder of your own notes (for example `~/notes/brain`), read-only for every agent in all three agent apps: Durbar sets it read-only in each app's settings, but whether each app's runtime honours that on a real session is not checked yet ([docs/limits.md](docs/limits.md)). It is off by default. Durbar refuses a folder that overlaps an office folder or a secret location. Durbar never reads your notes: it lists the folder's top-level names to find a `README.md` or `INDEX.md`, and, to warn you about a git remote, it reads the folder's `.git/config` (capped; only the host of a remote URL is shown). In Allow all, the agent app's own rules are what stop a write there ([docs/limits.md](docs/limits.md)).

**Search conversations** runs on your computer only: Durbar reads the sessions' text through the agent apps' own files and sessions, shows titles and excerpts as the agent app sent them (hidden characters as visible marks, the MCP values Durbar holds as `••••••`), stores nothing (no index; the lists of earlier sessions and VS Code chats are kept in memory for up to 5 minutes, until you clear the box) and sends nothing. Tool output, hidden earlier sessions and the content of earlier Copilot and Codex sessions (their titles only) are not searched; when saved MCP values are locked in the vault, the results say excerpts may show them.

An approval card marks lookalike letters in a host, program or tool name (a Cyrillic letter in a Latin word, a fullwidth form) and names an address's host as the network reads it; it warns and never blocks, with small closed lists rather than the full confusables table ([docs/safety.md](docs/safety.md)).

**Durbar's own update check** (spec 118): an installed build asks GitHub once a day on its own (and when you press *Check now*, at most once a minute) for the release list of the repository it was built from, and tells you once when a newer release exists. It is on by default and switched off in **Settings > About**; switched off, nothing is sent unless you press *Check now*. A check is one request to `api.github.com` for the release list and, when there is an update, one for that release's `releases.json`; it sends no token or cookie, no version number of your copy of Durbar and no account or machine identifier; GitHub sees your IP address, the time and which repository you follow. Nothing downloads or installs by itself ([docs/safety.md](docs/safety.md) lists what each side sees).

Usage bills against **your** plans; a per-session spending limit is a soft limit. Details and spending caps: [docs/safety.md](docs/safety.md). Report a problem: [SECURITY.md](SECURITY.md).

## Quick start

1. Install an agent app and sign in to it, then start Agent Durbar.
2. **+ Folder** (Ctrl+O) adds a folder as a room; pick the agent app and keep **Read-only** until you trust the folder.
3. Click an agent to chat. Press **I** for everyone waiting for you, **Ctrl+K** for the command palette, **?** for all shortcuts.

No agent app yet? From a clone: `npm ci && DURBAR_SIM=15 npm start` starts the app with 15 agents, no sessions and no AI credits.

## Contributing

Try it and tell us what confuses you or breaks, as an [issue](https://github.com/three-feathers/agent-durbar/issues). To build it:

```bash
npm ci
npm run typecheck && npm run build && npm test
npm start
```

How we work (spec-driven, with [GitHub Spec Kit](https://github.com/github/spec-kit)): [CONTRIBUTING.md](CONTRIBUTING.md), [docs/development.md](docs/development.md).

## More documentation

[Features](docs/features.md) · [Agent apps](docs/harnesses.md) · [Install](docs/install.md) · [Safety and costs](docs/safety.md) · [Themes](docs/themes.md) · [Known limits](docs/limits.md) · [Development](docs/development.md) · [Credits](docs/credits.md) · [CHANGELOG](CHANGELOG.md)

<!-- build-cost:begin (written by `npm run usage:readme`; method in docs/build-cost.md) -->
## Build cost so far

**About US$11,376** at API list prices to build this app with AI agents, as of 2026-12-09 (release [`v0.1.42`](https://github.com/three-feathers/agent-durbar/releases/tag/v0.1.42)): an **API list-price estimate, not billing** of work on 3 machines: one since 2026-10-25, one from 2026-11-07 and one from 2026-11-09, 32% spread over earlier days rather than measured. The rest is not counted yet; the split, the spread of the earlier days and the method: [docs/build-cost.md](docs/build-cost.md).

![Daily build cost by model: measured days solid, estimated (spread) days faded and dashed](docs/build-cost-days.svg)
<!-- build-cost:end -->

## License and credits

[MIT](LICENSE), Copyright (c) 2026 Three Feathers contributors. Agent Durbar is by **Three Feathers**; key contributors: [vikramgorla](https://github.com/vikramgorla), [fjcabello](https://github.com/fjcabello) and [rubenlupi](https://github.com/rubenlupi) (GitHub handles are used as the names). The art and who made it: [docs/credits.md](docs/credits.md).

Agent Durbar is an independent community project, **not affiliated with, endorsed by or sponsored by GitHub, Microsoft, Anthropic or OpenAI**. "GitHub Copilot", "Visual Studio Code", "Claude" and "Codex" are trademarks of their owners; Durbar only drives the tools you installed yourself, on your own machine.
