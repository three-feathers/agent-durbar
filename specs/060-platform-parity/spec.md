# Spec 060: Platform parity: install, find and run agent apps on macOS, Windows and Linux

<!-- specs-index (the row of the generated specs index; npm run specs:index shows it)
group: 046
title: Platform parity: install, find and run the agent apps on macOS, Windows and Linux (official installers without Homebrew or Node, version-manager paths, Windows prerequisites, Linux AppImage needs, folder identity)
status: building
note: T040, T050, T060, T061 open
-->

**Status:** clarified 2026-10-20 (owner answered Q1-Q6, see *Clarifications*); being built in the order of Q6.
**Owner request (2026-10-20):** "brew does not work on windows, also for linux, and on macos what if brew is not installed? Look at all such things which are platform specific, look at the full code and specs and research, and come up with a plan."
**Builds on:** 008 (packaging, CI), 012 (adapters, detection), 045 (Windows `.cmd` shims), 051 (harness setup), 052 (Mac title bar, shortcuts), 040/041 (secrets).

## Facts

- **Homebrew is not part of macOS.** A fresh Mac has no `brew`, no `node` and no `npm`. Windows has no Homebrew. On Linux, Homebrew (Linuxbrew) is rare. Most Linux desktops have neither `brew` nor a recent Node.
- **Every vendor now has an official installer that needs no package manager** (`read:` vendor docs, 2026-10-20):
  - **Claude Code:** `install.sh` on macOS and Linux; `install.ps1` (PowerShell) and `install.cmd` on Windows. Anthropic calls the npm package deprecated (2026-10-20; no longer on 2026-10-21, see *Changes* 2026-10-21). On Windows, Git for Windows is *recommended* (for the Bash tool); without it Claude uses PowerShell for shell commands.
  - **GitHub Copilot CLI:** an install script for macOS and Linux (`gh.io/copilot-install`, installs to `~/.local` for a normal user), winget on Windows, Homebrew, and npm (Node 22+). On Windows it needs **PowerShell 6 or later**.
  - **OpenAI Codex:** `install.sh` on macOS and Linux and `install.ps1` on Windows (from `releases.openai.com/codex`, falling back to GitHub Releases), Homebrew, npm, and release archives per platform. OpenAI calls Windows experimental and suggests WSL.

## Audit: what the code does today

| # | Area | Today | Gap | Severity |
|---|---|---|---|---|
| A1 | Install routes (`src/shared/harnesssetup.ts`) | Windows: winget, then npm. macOS: Homebrew, then npm. Linux: Homebrew, then npm (Codex: npm only). | A Mac without Homebrew and Node, or a Linux desktop without them, gets **no install route**, only "open the vendor's page". The vendors' own installers are never offered. Claude's first route on Mac and Linux is Homebrew, although Anthropic's recommended route is its native installer. | **High** |
| A2 | Simulator setup data (`src/renderer/sim.ts:1366`) | Returns Homebrew plus npm on every OS, and Claude's Homebrew cask even for Copilot. | Screenshots from Windows and Linux CI show Homebrew (seen by the owner). The simulator does not use `installPlans()`. | **High** (misleading) |
| A3 | Finding an installed app (`src/adapters/detect.ts`) | `PATH` plus fixed folders: macOS `/opt/homebrew/bin`, `/usr/local/bin`, `~/.local/bin`, `~/.claude/local`, `~/.npm-global/bin`; Windows `~/.local/bin`, `%APPDATA%\npm`, `%LOCALAPPDATA%\Programs\<name>`, winget Links; Linux `~/.local/bin`, `~/.claude/local`, `/usr/local/bin`, `/usr/bin`, `~/.npm-global/bin`. | An app opened from Finder, the Dock, the Start menu or a desktop launcher does **not** get the user's shell `PATH`. CLIs installed with npm under **nvm, fnm, volta, asdf or mise**, or through Linuxbrew (`/home/linuxbrew/.linuxbrew/bin`, which only the setup screen knows), are not found. They show as "not installed" although the terminal finds them. | **High** |
| A4 | Windows prerequisites | A PowerShell 7 hint for Copilot (`harnesses.js`); Codex's elevated sandbox check (`codexModes.ts`). | No check, before install or sign-in, that **PowerShell 6+** exists (Copilot), or whether **Git for Windows** exists (Claude's Bash tool; without it Claude uses PowerShell, which changes what an agent's commands look like). | Medium |
| A5 | Windows and WSL | Codex runs natively, with the elevated-sandbox requirement. | OpenAI suggests WSL for Codex on Windows; Durbar cannot use a CLI installed inside WSL. This needs to be explained, not hidden. | Medium |
| A6 | Linux packaging (`package.json` build) | AppImage, x64 only. README: `chmod +x` and `--no-sandbox`. | **AppImage needs `libfuse2`**, missing by default on Ubuntu 22.04 and later: the app does not start ("libfuse.so.2"). No `.deb`/`.rpm` and no arm64 build. | **High** for Linux users |
| A7 | Windows packaging | NSIS and portable builds, x64, unsigned. | No arm64 build (Windows on ARM laptops run x64 under emulation). The SmartScreen and Edge warnings are documented in the README. | Low |
| A8 | macOS packaging | dmg and zip, arm64 and x64, unsigned, no notarization. README explains the `xattr` command. | Fine as documented while unsigned; signing needs money (owner). | Low (known) |
| A9 | Secrets on Linux | MCP secrets are refused when Electron falls back to `basic_text` (no keyring). | The user is told in the app, but the README does not say that a Linux desktop without a keyring (GNOME Keyring or KWallet) cannot store MCP secrets. | Low (docs) |
| A10 | Folder identity | Folders are stored by path as given. | macOS and Windows file systems are case-insensitive: `/Users/a/Proj` and `/users/a/proj` can become two folders. Windows short names, drive-letter case and a trailing `\` likewise. | Medium |
| A11 | Shortcuts and title bar | Cmd on Mac, Ctrl elsewhere (FR-084); Mac title bar rules (FR-138). | Done. CI now drives Cmd on macOS (spec 008). | Done |
| A12 | Processes | No shell for spawns; Windows `.cmd` shims go through `cmd.exe` with checked arguments (spec 045); `taskkill /T` on Windows. | Done. | Done |
| A13 | CI coverage | Spec 008 FR-090..FR-093 (PR #389): UI checks on macOS, Windows and Linux runners. | The install and detection paths (A1, A3) have no test that runs on each OS's real file layout. | Medium |

## Requirements (to build after the owner's answers)

- **FR-001 Official installers as a route** (A1). On every OS, Durbar offers the vendor's official installer: Claude `install.sh`/`install.ps1`, Copilot's install script (macOS/Linux) or winget, Codex `install.sh`/`install.ps1`. It is listed first where the vendor recommends it (Claude everywhere), and needs neither Homebrew nor Node.
  - **Safety (constitution III):** no `curl … | bash` string. Durbar downloads the script over HTTPS from the vendor's fixed host to a private temp file, shows the exact host and command, and runs it only after the user clicks **Install**, with the interpreter and file as an argument array (`bash <file>`; `powershell -NoProfile -ExecutionPolicy Bypass -File <file>`). There is no user-controlled string, and the temp file is deleted after. A host or redirect outside the vendor's fixed list is refused.
  - Homebrew and winget stay as routes when found; npm stays last and labelled.
- **FR-002 Simulator truth** (A2). The simulator's setup data comes from `installPlans()` for the window's platform and a realistic set of found managers (Windows: winget; macOS: none, so the official installer; Linux: none). Screenshots show what each OS really offers.
- **FR-003 Find apps where users install them** (A3). Detection also looks in: Linuxbrew (`/home/linuxbrew/.linuxbrew/bin`, `~/.linuxbrew/bin`); `~/.nvm/versions/node/*/bin` (newest first), `~/.fnm` and `~/.local/share/fnm` node versions, `~/.volta/bin`, `~/.asdf/shims`, `~/.local/share/mise/shims`; on Windows `%LOCALAPPDATA%\Volta\bin` and `%APPDATA%\nvm`. Optional (Q2): read the login shell's `PATH` once (`$SHELL -ilc` with a fixed command, no user input, a time limit). The settings screen says where each app was found.
- **FR-004 Windows prerequisites** (A4). (The README says Copilot needs PowerShell **7**; GitHub's docs say **6 or later**: correct the README.) Before installing or signing in to Copilot, check for PowerShell 6+ (`pwsh.exe`) and offer `winget install Microsoft.PowerShell`. For Claude, say whether Git for Windows was found and what changes without it (shell commands run in PowerShell), and offer `winget install Git.Git`.
- **FR-005 WSL** (A5). Codex on Windows: explain the experimental status and that a Codex inside WSL is not used by Durbar; link OpenAI's page. Not built: running agents inside WSL (Q4).
- **FR-006 Linux packaging** (A6). The README gains the keyring note (A9) and the `libfuse2` step (`sudo apt install libfuse2t64` on Ubuntu 24.04, `libfuse2` on 22.04) and the AppImage `--appimage-extract-and-run` fallback. Q3: add a `.deb` and arm64 builds.
- **FR-007 Folder identity** (A10). On macOS and Windows, two paths that differ only in case, or (Windows) in short names or a trailing separator, are the same folder: compared through `fs.realpathSync.native` and a case fold. Migration: existing duplicates are merged on load and their sessions kept.
- **FR-008 Tests per OS** (A13). Unit tests for the routes and detection folders on all three platforms (pure functions, fake file systems); the UI workflow (spec 008) shows the setup screen on each runner with the real `installPlans()`; one real install check per OS on a clean machine or CI runner (Q5).

## Questions for the owner

- **Q1** Running the vendor's install script from Durbar (FR-001, with the safety rules above): yes, or only show the command for the user to paste? *Recommended:* yes, with the exact command shown first.
- **Q2** Read the login shell's `PATH` (FR-003) in addition to the fixed folders? It finds every setup, but it runs the user's shell profile once. *Recommended:* yes, with a 3 s limit, falling back to the fixed folders.
- **Q3** Linux: add `.deb` and arm64 (Linux and Windows) builds? *Recommended:* `.deb` x64 now; arm64 after a real arm64 check.
- **Q4** Windows: support Codex inside WSL later, or explain only? *Recommended:* explain only for now.
- **Q5** Real install checks: on GitHub runners (clean macOS, Windows and Linux; no account needed for install and detection) in a manual workflow? *Recommended:* yes; sign-in stays on real machines.
- **Q6** Order of work. *Recommended:* FR-002 (simulator truth) and FR-006 (libfuse2 docs) first (small); then FR-001 and FR-003 (the real gap); then FR-004, FR-007 and FR-008.

## Changes

### 2026-10-29: index status text kept from before the fixed status words (spec 021 FR-063)

The `status:` of the specs-index block used to read (moved here unchanged; the block now has one status word and a short note):

> **in progress**: owner answered Q1-Q6 (2026-10-20); T010 simulator truth (#392), T020 official installers least-privilege first with a checked download, real install check as standard and admin user on 3 OSes (#393), T030 detection folders (#398), T063 Windows install options (winget found as an App Execution Alias, vendor commands to copy: PowerShell / PowerShell (winget) / npm), T064 Run beside each command Durbar can run (PowerShell installer downloaded and run as a file, winget, npm; not run on a real Windows PC); open: T040 Windows prerequisites, T050 folder identity, T061 `.deb`/arm64


### 2026-10-20: T030 built (FR-003, owner Q2: yes)

- **FR-003** `[IMPLEMENTED]`:
  - **Search order** in `candidates()` (`src/adapters/detect.ts`):
    1. the configured path;
    2. `PATH`;
    3. the **login shell's `PATH`** (macOS and Linux);
    4. the fixed folders as before;
    5. then the version managers: nvm (`$NVM_DIR` or `~/.nvm/versions/node/*/bin`, newest version first), fnm (`$FNM_DIR`, `~/.fnm`, `~/.local/share/fnm` and, on macOS, `~/Library/Application Support/fnm`; the `aliases/default` link first, then `node-versions/*/installation/bin`), Volta, asdf and mise shims, and Linuxbrew on Linux. On Windows: `%LOCALAPPDATA%\Volta\bin`, `NVM_SYMLINK`, and nvm-windows' version folders (`NVM_HOME` or `%APPDATA%\nvm`).

    Entries are deduplicated (case-insensitively on Windows). Version folders are read through `DetectEnv.listDir` (folder names only, at most 200 read and 20 used).
  - **Login shell** (`src/main/loginpath.ts`), read once per app run before the first detection, never under the simulator:
    - the shell is `$SHELL` only when it is an absolute, existing bash, zsh, fish, sh, dash or ksh, otherwise `/bin/sh`;
    - the command is a constant `printf` between markers;
    - argv only, stdin closed, its own process group, killed after 3 s;
    - at most 64 KB read, 8 KB of `PATH`, 64 absolute folders;
    - any failure gives an empty list.

    Main hands the list to detection with `setLoginPath`; adapters never spawn a shell.
    Main also adds those folders after its own `PATH` (`mergeLoginPath`, no duplicates), so what detection finds also runs. An npm-installed agent app in an nvm or fnm folder is a `#!/usr/bin/env node` script; its `--version` probe, its sessions and MCP servers such as `npx` need that folder's `node` on PATH (review finding on #398).
  - **Where it was found:** `DetectResult.where` / `AdapterInfo.where` is the full path of the found binary, as written (`displayWhere`; amended 2026-11-23, owner decision, tracking issue #2060 item 11, spec 081 Changes 2026-11-23: it was `~/…` under the home folder and otherwise only the file name). The Agent apps card shows "Found at …" for an installed app (`shots-051-setup` asserts it; screenshots `051-harnesses-*`).
- `test:` `scripts/test-detect.ts`: the folders per OS, newest-first order, dedupe, an unreadable folder, relative entries, the shell choice and fallbacks, the parser (markers, junk, caps) and the runner with a fake spawn (output, timeout, error, nothing on Windows).
- `[KNOWN GAP]`:
  - not run on a real macOS GUI launch (Finder or Dock), where the login-shell `PATH` matters most;
  - the Windows nvm-windows and Volta folders are unit-tested only;
  - a login profile that waits for input simply times out after 3 s, and detection then uses the fixed folders.

- **2026-10-21, one PATH-directory helper for agent detection and VS Code launch (issue #412, task T062).** Tech debt from the 2026-10-21 audit. Decided by the coordinator under Ruben's delegation.
  - *Found:* `src/adapters/detect.ts` (`candidates`) and `src/main/vscode.ts` (`pathCandidates`) each split `PATH` themselves, and they differ. Detection strips surrounding quotes from Windows entries (`stripQuotes`); the VS Code launcher does not, so a quoted Windows entry such as `"C:\Program Files\Microsoft VS Code\bin"` is skipped there because it is not absolute with its quotes. Neither removes duplicate folders.
  - **FR-094** A pure `pathDirs(env, platform)` in `src/shared/` returns the absolute `PATH` folders in order. On Windows it reads `PATH`, then `Path` (the first that is set), splits on `;`, strips one pair of surrounding double quotes, and drops empty and non-absolute entries; duplicates are dropped case-insensitively (the first one wins). On macOS and Linux it reads `PATH`, splits on `:`, drops empty and non-absolute entries, and drops exact duplicates. `candidates()` and `pathCandidates()` both use it; the login-shell folders (FR-003) and the fixed folders stay where they are, after `PATH`.
  - *Behaviour change, on purpose:* the VS Code launcher now finds a quoted or space-padded Windows `PATH` entry, the same as detection already did, and on macOS and Linux it no longer falls back to `Path` when `PATH` is unset (no POSIX shell sets `Path`); duplicates no longer produce repeated candidates (the first match is the same as before). Everything else keeps its order and result. A Windows entry like `\foo` (root of the current drive) is still accepted, as before (`path.win32.isAbsolute`). `src/shared` keeps adapters free of `src/main` imports (constitution II): both callers import the helper from `src/shared`. Not in scope: `src/main/loginpath.ts` keeps its own two splits (`parseLoginPath` caps and filters the login shell's output; `mergeLoginPath` rebuilds `process.env.PATH` and keeps relative entries on purpose), which are different jobs.
  - Tests: `pathDirs` cases in a unit test (Windows `PATH` and `Path`, quotes, empty entries, relative entries, case-insensitive duplicates; POSIX exact duplicates, empty entries); `test-detect` and `test-vscode` keep every existing row and gain a quoted-entry row for VS Code and a duplicate-entry row for detection.

## Clarifications (owner, 2026-10-20)

- **Q1 → least privilege first.** "Go with the least admin rights path first and then higher towards needing admin rights, as not everyone has admin rights on their machine." So FR-001's order per OS is:
  1. the vendor's official **user-level** installer (into the home folder, no admin: Claude `install.sh`/`install.ps1`, Copilot's script into `~/.local`, Codex `install.sh`/`install.ps1`);
  2. npm, **only when its global prefix is writable by the user** (otherwise it is listed last with "needs administrator rights");
  3. winget and Homebrew, labelled "may ask for administrator rights".

  Every route says before it runs whether it can ask for admin rights. Durbar itself never asks for elevation.
- **Q2 → yes**: read the login shell's `PATH` once (fixed command, time limit, fall back to the fixed folders).
- **Q3 → yes**: `.deb` and arm64 builds (Linux arm64, Windows arm64, next to the macOS arm64 that exists), each recorded as unverified until a real check.
- **Q4 → native Windows, explain WSL.** The owner asked whether Codex needs WSL. It does not: Codex runs natively on Windows (PowerShell), and Durbar already supports that (spec 012 FR-145; the one Windows need is Codex's elevated sandbox for Read-only and Ask first, which Durbar checks). OpenAI only *recommends* WSL as more stable. FR-005 is text only: native is the path, and a Codex inside WSL is not used by Durbar.
- **Q5 → yes**: real install and detection checks on clean GitHub runners (no account).
- **Q6 → as listed**: simulator truth and Linux docs first, then installers and detection, then the rest.

## Changes

### 2026-10-20: T010 built (simulator truth, Linux docs)

- **FR-002** `[IMPLEMENTED]`. Under the simulator, main answers `harness:plans` with the real `installPlans()` for this OS and a per-OS set of found managers (`SIM_FOUND`: Windows winget; macOS and Linux none, a typical new machine), or `DURBAR_SIM_MANAGERS` for a driver that needs the command dialog; `sim.ts` asks main and keeps its made-up list only for a plain browser. So the Windows screenshot offers winget, never Homebrew, and a new Mac or Linux desktop shows the vendor page until FR-001 adds the official installers. test: `test-harnesssetup` (per-OS sets, no Homebrew on Windows or Linux, the assumed set does not look at the machine, the override parser). sim: `shots-051-setup` with `DURBAR_SIM_MANAGERS=winget,brew,npm` asserts the first route per OS and that no other OS's manager is offered.
- **FR-006 (docs)** `[IMPLEMENTED]`: README Linux: FUSE 2 (`libfuse2t64` / `libfuse2`, `--appimage-extract-and-run`) and the keyring note (A9). The Copilot line says PowerShell 6 or later (GitHub's docs), not 7.

### 2026-10-20: T020 design (FR-001, official installers, least privilege first)

- **Routes, in order** (Q1: least admin first; a deprecated route is always last):

  | Agent app | Windows | macOS | Linux |
  |---|---|---|---|
  | Claude Code | official `install.ps1` → winget → npm (last) | official `install.sh` → Homebrew → npm (last) | official `install.sh` → Homebrew → npm (last) |
  | Copilot CLI | npm (user folder, no admin) → winget | official script → npm → Homebrew | official script → npm → Homebrew |
  | Codex | official `install.ps1` → npm | official `install.sh` → npm → Homebrew | official `install.sh` → npm |

  Each route says what it needs: official is "installs into your home folder, no administrator rights"; npm on macOS and Linux is "no administrator rights" only when the found `npm` is inside the home folder (nvm, fnm, volta), otherwise "may need administrator rights (system Node)"; winget and Homebrew are "may ask for administrator rights".
- **The official route** is offered whenever its interpreter exists (`bash` on macOS and Linux; Windows PowerShell 5.1, `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe`, which every Windows 10/11 has). The confirmation names the URL, the interpreter and "no administrator rights".
- **Download** (main process, only after the user confirms): HTTPS GET of the documented URL; at most 3 redirects, each to an allowed host for that vendor (Claude `claude.ai`, `downloads.claude.ai`; Copilot `gh.io`, `raw.githubusercontent.com` with a path under `/github/copilot-cli/`; Codex `chatgpt.com`, `releases.openai.com`), else refused; at most 1 MB; 30 s limit; written to a new private temp folder (`0700`, file `0600`). The script then runs as `bash <file>` or `powershell -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <file>` through the existing runner (argv, no shell, the same 15-minute limit, progress and cancel), and the folder is deleted when it ends. Durbar never adds `sudo`, and refuses the official route when it runs as root (uid 0). What the script downloads is checked by the script itself (SHA-256, research.md).
- `[KNOWN GAP]` until T060: the routes run on real machines only through the CI install workflow (with and without admin, Q5).

### 2026-10-20: T020 built (official installers, least privilege first)

- **FR-001** `[IMPLEMENTED]` as designed above: route `official` (shared `ROUTES`, `SCRIPTS`), interpreter as a found manager (`bash`; Windows PowerShell from `%SystemRoot%` only), `src/main/officialinstall.ts` (allow-list per hop, 3 redirects, 1 MB, 30 s, private folder), `HarnessSetup.withScript` (download after the main-side confirmation, appended as the last argument, folder deleted when the run ends or fails to start), refused as root, the native confirmation names the URL, the hosts and "no administrator rights". npm on macOS/Linux says "may need administrator rights" when the found `npm` is outside the home folder. test: `test-officialinstall` (allow-list incl. look-alike hosts and the Copilot path prefix, redirect refusal before any fetch from a foreign host, redirect limit, HTTP errors, empty and oversized bodies, 0700/0600, bash argv, cleanup, root refusal, Windows PowerShell from the system folder only), `test-harnesssetup` (route order per OS with and without the interpreter, admin notes, scripts also update). sim: screenshots `060-install-official-*`. `[KNOWN GAP]` not run on a real machine yet: T060.

### 2026-10-20: T060 tooling (real install check on clean runners, standard user and admin)

- `scripts/install-check.ts`: on the machine it runs on, installs each agent app through **every** route Durbar offers there, with the app's own `HarnessSetup` (plans → official download → argv run), then checks that detection finds it and `--version` runs; prints a Markdown table and writes JSON. Never meant for a person's own machine.
- Workflow **Install check** (`.github/workflows/install-check.yml`): ubuntu, macOS and Windows runners; first as a new **standard user** without admin rights (Linux `useradd`, macOS `sysadminctl`, Windows `New-LocalUser` with `Start-Process -Credential`), then as the runner's admin user; both tables in the job summary, JSON as an artifact (30 days). Manual, or on a PR that changes the install code. No account, no sign-in, no AI.


### 2026-10-20: T060 first results (real, GitHub runners, run on #393)

`real:` every route Durbar offers, installed for real through `HarnessSetup`. A standard user has no admin rights; the admin user is the runner's own account.

| Route | macOS standard / admin | Linux standard / admin | Windows standard / admin |
|---|---|---|---|
| **official**, Claude | ok / ok (2.1.304) | ok / ok | CI temp folder error (fixed in the check) / ok |
| **official**, Copilot | ok / ok (1.0.101) | ok / ok | not offered (npm first, as designed) |
| **official**, Codex | ok / ok (0.163.0) | ok / ok | CI temp folder error / **fail** → fixed, see below |
| npm (all three) | **fail** (exit 243, global Node.js) / ok | ok (runner's Node.js is writable) / ok | ok / ok (`C:\npm\prefix`) |
| Homebrew (all three) | **fail** (exit 1, Homebrew belongs to the admin) / ok | **fail** (exit 1) / ok | not offered |

Findings, fixed in the same PR:

- **Codex official on Windows failed even as admin.** OpenAI's `install.ps1` runs `tar -xzf C:\...`. On the runner, Git's GNU tar (`Git\usr\bin`) comes first on PATH and reads `C:` as a remote host, so the package was "missing". Durbar now runs an official installer on Windows with `%SystemRoot%\System32` first on PATH, as Windows orders it, so Windows' own `tar.exe` is used (`setupEnv`, unit test). This can happen on a user's machine too, wherever Git's `usr\bin` is on PATH.
- **Homebrew from a standard user** fails outright. The old note, "may ask for administrator rights", was wrong. When the found `brew` belongs to another account, the route now says "Homebrew on this computer belongs to another account, so it will not work from yours" (unit test).
- **npm from a standard user** on macOS failed, as the existing note says ("Node.js is installed for all users here, so this may need administrator rights"). The official route comes first, so nothing changes.
- **Windows standard-user TEMP** (CI only): the user started from the admin account inherited its TEMP. `install-check.ts` now uses the user's own profile folder.
- Harmless: Copilot's `install.sh` offers to edit the shell profile and reads `/dev/tty`. With no terminal it prints `/dev/tty: Device not configured`, answers no, and completes. Durbar finds the binary in `~/.local/bin` anyway.
- In the check's table, *Found at* is what detection finds after that route ran, which can be an earlier route's binary. *Result* uses the route's own exit code.

Rerun after those fixes (run 39485719890, `d600c68`): `real:` **Codex official on Windows now installs as admin** (0.163.0), so the PATH fix works. macOS and Linux: same as before. Windows standard user: npm ok for all three; official failed for two more reasons, both fixed:

- **Claude** `install.ps1`: `Get-FileHash` not found. Windows PowerShell 5.1 started from PowerShell 7 inherits 7's `PSModulePath` and cannot load its own modules. This also happens on a user's machine when Durbar is started from a PowerShell 7 terminal. An official installer now runs without `PSModulePath`, so 5.1 builds its default (`setupEnv`, unit test).
- **Codex** `install.ps1`: access denied on the admin's `AppData\Local` (CI only: the test user inherited `LOCALAPPDATA`). `install-check.ts` now sets the user's own `APPDATA` and `LOCALAPPDATA`.

`real:` 2026-10-20, spec 062's first e2e run (Windows runner): after OpenAI's official `install.ps1` succeeded, **detection said Codex was not installed**. The script installs to `%LOCALAPPDATA%\Programs\OpenAI\Codex\bin\codex.exe`, but detection looked in `%LOCALAPPDATA%\Programs\codex`. Detection now also looks in OpenAI's folder (unit test).

### 2026-10-21: review fixes (Paco's agent on #393)

- **Downloaded body check** `[IMPLEMENTED]` (`looksLikeScript`):
  - `text/html` is refused; a `.sh` must start with `#!`; a `.ps1` must not start with `<` (after a BOM);
  - anything else stops before running, with "it looks like a web page; nothing was run".
  - `test:` fake responses for a challenge page, HTML content type, and a BOM.
- **Total download time limit** `[IMPLEMENTED]`:
  - `makeGet` adds an overall timer to the idle one, so a dripping server cannot keep it open;
  - `test:` the real stream code against a local HTTP server: a normal body with its content type, a reported (not followed) redirect, the streaming size cap and the total limit;
  - the local server found that a fully received oversized body could still resolve after `destroy()`. The promise now fails first.
- **Update uses the owning route** `[IMPLEMENTED]`:
  - `routeOwning(realPath)` (npm, Homebrew, winget, official) puts that route first for Update, so no second copy is left in `~/.local/bin`;
  - install keeps least privilege first.
  - `test:` the classifier, and a Homebrew-installed `claude` (`update` → brew first, `install` → official first).
- **Small fixes** `[IMPLEMENTED]`:
  - a start refused as busy deletes its downloaded folder (two runs prepared before either started);
  - the spawn-failure cleanup is guarded;
  - the confirmation says the vendor's script may add its folder to the shell's PATH;
  - the window's "no route" text names the vendor installer.
- **Install check wording.** The "Install check" workflow is a **report, not a gate**: every step is `continue-on-error`. Its *Found at* column is what detection finds after that route ran, which can be an earlier route's copy; *Result* uses the route's own exit code.
- Codex official on Windows was fixed by `setupEnv` (Git's GNU tar ahead of `System32`; real rerun passed), not by a BOM.
- `[KNOWN GAP]`: the vendor's script itself is not pinned (trust on first use over HTTPS, from the vendor's hosts only); the scripts verify the binaries they download.

### 2026-10-21: Windows install options (winget found, commands to run yourself; owner report)

**Report** (owner, team chat 2026-10-21): a colleague tried Durbar on Windows; it "did not have any installation options", and installing by hand with a PowerShell command worked. Asked: add PowerShell with winget as a supported way to install.

**Likely cause** (`read:`, not seen on a Windows PC): `find('winget')` asks `fs.statSync(...).isFile()`. On Windows, `winget.exe` exists only as an *App Execution Alias* in `%LOCALAPPDATA%\Microsoft\WindowsApps`, and Node's `stat` throws `EACCES` on such a reparse point (it runs fine from a terminal; `lstat` and `access` work: npm/node-which#157, read 2026-10-21). So winget was never found. Copilot on Windows has no vendor script, so a PC without Node.js got **no Copilot route at all**: only "No install route… open the official page", which matches the report. Claude Code and Codex still had their official `install.ps1` route.

- **FR-009 Commands to run yourself** `[IMPLEMENTED]`. The install dialog and the "no route" dialog list the vendor's own commands for this OS, each with a **Copy** button (the shared `.cp-btn` handler of the chat; it says "Copied ✓"). Durbar never runs these lines as written (some pipe a download into a shell, which D1 forbids it to do); the user pastes them into a terminal, or chooses **Run** for the matching route (FR-012). Labels: Windows **PowerShell** / **PowerShell (winget)** / **npm**; macOS and Linux **Terminal** / **Homebrew** / **npm**. Open in the "no route" dialog, closed in the plan dialog ("The vendor's commands" when one has Run, else "Run it yourself"); install only. Word for word from the vendors' pages (research.md, *Commands to run yourself*):

  | | Windows | macOS / Linux |
  |---|---|---|
  | Copilot CLI | `winget install GitHub.Copilot`; `npm install -g @github/copilot` | `curl -fsSL https://gh.io/copilot-install \| bash`; `brew install --cask copilot-cli`; npm |
  | Claude Code | `irm https://claude.ai/install.ps1 \| iex`; `winget install Anthropic.ClaudeCode`; `npm install -g @anthropic-ai/claude-code` | `curl -fsSL https://claude.ai/install.sh \| bash`; `brew install --cask claude-code`; npm |
  | Codex | `powershell -ExecutionPolicy ByPass -c "irm https://chatgpt.com/codex/install.ps1 \| iex"`; `npm install -g @openai/codex` | `curl -fsSL https://chatgpt.com/codex/install.sh \| sh`; `brew install --cask codex` (macOS); npm |

  OpenAI documents **no winget package** for Codex (a third-party listing shows `OpenAI.Codex`; not used). `test:` `test-harnesssetup` (every row, Windows labels name PowerShell, no other OS's command, copies). `sim:` `shots-051-setup` (labels, the Windows commands, a Copy button inside each row at 10.5px or more, Copy says "Copied ✓").
- **FR-010 winget is found** `[IMPLEMENTED]`. Detection treats `winget.exe` or `pwsh.exe` directly in `%LOCALAPPDATA%\Microsoft\WindowsApps` as a file when `stat` fails and `lstat` succeeds (`statIsFile`; any other file there, and anywhere else, a failing `stat` stays "not found"; review on #469), and looks there for `winget` and `pwsh` (a Microsoft Store PowerShell 7) even when PATH lacks the folder. An alias runs **by its own path**: it is not passed to `realpath` (which would lead into `C:\Program Files\WindowsApps`, where users cannot start it). It still runs as before: fixed argv (`install --id GitHub.Copilot -e --source winget --accept-source-agreements --accept-package-agreements`), no shell, after the main-side confirmation. After an install, winget's `%LOCALAPPDATA%\Microsoft\WinGet\Links` was already searched (spec 052 FR-072), and Claude's `install.ps1` folder `~\.local\bin` too. `test:` `test-detect` (the folder, case, only directly inside, lstat asked only there, only for winget and pwsh), `test-harnesssetup` (a Windows PC with only the winget alias: Copilot gets the winget route, it runs by the alias path, `realpath` not called).
- **FR-011 Simulated OS** `[IMPLEMENTED]`. `DURBAR_SIM_PLATFORM=win32|darwin|linux` (a dev hook, simulator only) makes Settings > Agent apps show that OS's routes and commands, so the Windows dialog can be checked and captured on any machine. `check:ui` runs `shots-051-setup` once more with `win32`.
- `[KNOWN GAP]` Not run on a real Windows PC: the alias behaviour of `stat`/`lstat` is from the Node issue above, and no winget install ran (CI's `windows-latest` runs the unit tests and simulator drivers only). Durbar itself is not on winget (no `winget-pkgs` manifest exists; publishing one is an owner decision).
- **Claude npm note** `[IMPLEMENTED]` (2026-10-21, accuracy). `read:` https://code.claude.com/docs/en/setup, 2026-10-21: the page lists npm under *Advanced installation options* ("You can also install Claude Code as a global npm package. The npm package requires Node.js 22 or later.") and marks the native installer "Recommended"; it no longer calls npm deprecated or discourages it (it only warns against `sudo npm install -g`). Durbar's Claude npm route therefore drops "Deprecated by Anthropic: use it only if nothing else works." and says "Needs Node.js 22 or later. Anthropic recommends its native installer."; it stays the last route. `test:` `test-harnesssetup` (no Claude route says deprecated).
- **FR-012 Run the vendor's command from the app** `[IMPLEMENTED]` (2026-10-21, T064; owner on #469: "Is there a way to directly execute PowerShell commands rather than a Copy button? When I did brew install on Mac it happened directly from the app."). Each command in FR-009's list whose route Durbar found on this computer also gets **Run** (left of Copy). Run starts that route exactly like choosing it above and **Install**: the window sends only the route's plan index (`harness:run`, an integer 0-7; anything else is now refused instead of falling back to the first plan: the handler runs only what the pure `runRequest` returns, `test:` `test-harnesssetup` unit-tests it and pins the handler's use of it), main looks the route up in its fixed table, shows its native confirmation with the exact program and arguments, streams the output to the progress dialog and re-runs detection. The command text is never run and never sent:
  - **PowerShell / Terminal** (`irm …/install.ps1 | iex`, `curl … | bash`) → the official route (FR-001): the same vendor script, downloaded from its fixed hosts after the confirmation and run as a file: `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File <installer>` on Windows, `bash <installer>` elsewhere. This is the same mechanism the macOS route already used; `-Command`/`iex` is not used (spec 051 D1: nothing downloaded is piped into a shell, and the host check only works on a file Durbar downloaded). `real:` the Windows `install.ps1` route ran for Claude Code and Codex in the install check of 2026-10-20 (*Changes* above).
  - **PowerShell (winget)** → winget's fixed argv (FR-010); **Homebrew** → brew; **npm** → npm.
  - A command whose route is not found here (for example **Terminal** on a Linux without bash) keeps Copy only.
  - Windows' official route is labelled **Official PowerShell installer** (was "Official installer (PowerShell)", which read "(PowerShell) (recommended)" next to the tag; review on #469). Copilot's winget route says **No Node.js needed** (the owner's case: a PC without Node.js, where `winget install GitHub.Copilot` worked by hand); it is the only Copilot route there and preselected.
  - PowerShell 7 (`pwsh`) is not used for the installers: Windows PowerShell 5.1 from the system folder only (FR-001, `setupEnv`; a 5.1 started from 7 failed on `Get-FileHash`, real 2026-10-20).
  - The setup dialog scrolls inside its body, so Cancel and Install stay visible with three routes and the command list open.
  `test:` `test-harnesssetup` (every command names a route that exists in the Windows table; PowerShell argv fixed, no `-Command`/`iex`; Copilot's winget note; `validPlanIndex` refuses negatives, 8, fractions, strings, objects and command text; an index past the found routes is refused and nothing spawns). `sim:` `shots-051-setup` win32 with `powershell,winget,npm` (Run on all three Windows rows with plan indexes 0-2, Run on "PowerShell (winget)" sends `{claude, install, 1}`; Linux: no Run on Terminal without bash; Run left of Copy and of "Copied ✓", 10.5px or more; footer visible). `[KNOWN GAP]` Run from the dialog was not clicked on a real Windows PC.

### 2026-10-25: spec 081 deltas (owner decision Q3 = C, limited; re-reviews of #663)

- **One exception to "no `curl … | bash` string"** (FR-001 *Safety*). Spec 081 FR-009 lets Durbar start `codex update` for the official standalone Codex only. Codex then runs OpenAI's installer through its own shell (`sh -c "curl … | sh"`, or `powershell -ExecutionPolicy Bypass -c "…irm … | iex"`).
  - The limits are those of spec 081 FR-009: the standalone path rule, `trustedPath`, the `codex-cli` label, `CODEX_MANAGED_BY_*` stripped, a fixed system `PATH`, a temp working folder, no root, and the exact command shown in the confirmation.
  - Every other install and update keeps FR-001's download-check-run-as-a-file path, and a missing or failing `codex update` falls back to it.
- **The installer download moves to Chromium's network stack.** `src/main/officialinstall.ts` downloads with Electron `net.request` on the app session instead of Node's `https.get`, so it follows the system or organization proxy and the OS certificate store (spec 076 FR-155, FR-156).
  - It keeps the per-hop host allow-list, redirects handled one hop at a time through the `redirect` event, the 3-redirect limit, the 1 MB cap, the 30 s limit and the private file.
  - Status: `[IMPLEMENTED]` in spec 081 (T024); `test-officialinstall` has a fake `net.request` with the same matrix.

### 2026-11-29: one atomic-write helper for the stores in src/main (issue 1620)

- **FR-482 One atomic write** `[IMPLEMENTED]` for the seven stores of #1620 (T626-T632); `[KNOWN GAP]` for the files listed below (T633). `src/main/atomicwrite.ts` (`atomicWriteSync`, `nodeAtomicIo`, `renameRetrying`, `pidAlive`: the one liveness check, re-exported by `crashmarker.ts`) is the one place that writes a store file: a temp file beside the target created new (`wx`, never through a planted link, mode 0600 unless the store says otherwise, mode set exactly on POSIX; a refused chmod, as on FAT, exFAT or some SMB mounts, is ignored: the creation mode already applies), flushed, renamed over the target, the temp file removed on any failure (the old file stays whole; the removal is `unlinkFile`: an `unlinkSync`, never `rmSync`, so a folder swapped in is not emptied, ENOENT by its code is fine, and on Windows a read-only temp that refuses the unlink with EPERM or EACCES (the windows-latest runner did not refuse a 0o400 file: `test:atomicwrite` logged `plain unlink ok`, so this is a fallback not needed there; one runner, one mode) is made writable (`chmod 0o666`, only a plain file by `lstat`: never a folder, FIFO or link) and unlinked once more, a second failure is thrown to the caller, which swallows it on a cleanup path; only an `fs` without `unlinkSync`, a test double, falls back to its own `rmSync`; FR-492 of spec 058, #2211), and on Windows one retry after 200 ms when the rename fails with EPERM, EBUSY or EACCES. `schedules.ts`, `mcpstore.ts`, `activitystore.ts`, `mcpglobalio.ts`, `crashmarker.ts`, `foldersetupstore.ts` and `teamstore.ts` call it instead of their own copies. Stores keep their own temp names where dead-process cleanup reads the name (`<file>.<pid>.tmp` in schedules and the team store, `<file>.tmp` in the crash marker, nothing fixed in the MCP global files since FR-492 of spec 058, which sweeps an older Durbar's `<file>.durbar-tmp` by age); the others get `<file>.<pid>.<12 hex>.tmp`, and the helper removes such a leftover of a dead process (never our own pid or a running one, only that exact shape, the whole folder listing is looked at, at most 1000 matching leftovers are removed per call, never a folder, a link goes and its target stays, once per file per process) at the first write. The helper does not log, spawns no shell and builds no path from user text (constitution I and III).
  - Deliberate small additions, all hardening: the temp file is always created exclusively; the folder is flushed after the rename on POSIX, best effort (closes the `KNOWN GAP` in the team store and `saveSchedules`, #1620); the Windows retry now also covers the stores that had none. Nothing else changes: file modes (a chmod failure never fails a write), symlink handling, what each store does on failure, and every injected-fs test double stay as they were.
  - Not moved yet (same temp-and-rename pattern, not named in #1620, T633): `checkpoints.ts`, `notesfile.ts`, `notesexport.ts`, `notesent.ts`, `notesstore.ts`, `worlds/store.ts`, `profilefiles.ts` (`charstore.ts` and `mcp/auth.ts` moved: FR-498; `daily.ts`, `mcpcosts.ts`, `summarydays.ts`, `usagestore.ts`, `usagetotalsstore.ts` moved: FR-496; `settings.ts`, `folders.ts`, `doormigrate.ts` moved: FR-497). (The MCP global files' shared fixed temp name `<file>.durbar-tmp`, issue 2211, was fixed by FR-492 of spec 058: a temp name of its own per write.) Each differs a little (a lock, a set-aside, a cap) and is moved on its own with its own tests; `[KNOWN GAP]` until then.
  - `test:` `test-atomicwrite` (exclusive create against an existing file and a planted link, a failing chmod, the crash marker's temp name, the stale-temp sweep with its near-miss, folder, link and 1000-match cap pins, success, a write failure and a rename failure leave the old file whole, temp removed, mode kept and exact, the Windows retry for EPERM, EBUSY, EACCES and no retry elsewhere or off Windows, folder flush on POSIX only and its failure ignored, an existing temp name is replaced never followed) and one source mutant per store that fails with "<store> no longer writes through atomicWriteSync"; sixteen mutants of the helper itself fail with their pin's own text.

### 2026-11-30: slice B of the helper: five single-file stores (issue 1620, FR-496)

- **FR-496 (five more stores on the helper)** `[IMPLEMENTED]`. `daily.ts` (`AppStateStore`), `mcpcosts.ts`, `summarydays.ts`, `usagetotalsstore.ts` and `usagestore.ts` write through `atomicWriteSync` (FR-482) instead of their own `writeFileSync(tmp, { mode: 0o600 })` plus `renameSync`. What each store does on failure is unchanged: the write is in the same `try`, a failure is swallowed (daily, mcpcosts, summarydays) or reported as `lastError` (the two usage stores), and the old file stays whole. All five take the helper's default temp name `<file>.<pid>.<12 hex>.tmp` (before: `<file>.<pid>.tmp`, and `<file>.tmp` in `mcpcosts`); a dead process's leftover of that shape is swept at the first write; an older version's `<file>.<pid>.tmp` or `<file>.tmp` leftover is not matched and stays (a crash between create and rename only; it holds the same private data the file holds). `usagestore.ts` also takes the random name (it used the fixed `<file>.tmp`, which two running instances shared: on Node 22 two real writers had 1 to 4 failed flushes each per run, none with a random name, and a torn file was possible: the #2211 class); its `load()` still removes a legacy `<file>.tmp` leftover (review of #1294). New with the helper: the temp is created exclusively, the folder is flushed after the rename on POSIX (best effort), and on Windows a rename refused with EPERM, EBUSY or EACCES is tried once more after 200 ms (none of the five had a retry). Mode 0600 and the missing-folder `mkdirSync` are as before. No log line, no new path from user text.
- **Tests** (`scripts/test-atomicstores.ts`, `npm run test:atomicstores`, 50 asserts): per store, a plain write (whole JSON, mode 0600 on POSIX, no temp left), a folder at the target (the write fails, the folder and its content stay, no temp left), a forced `win32` platform with a rename that fails once with EBUSY (written after exactly one retry), a dead process's leftover swept while a running process's and a look-alike name stay. **Mutants** (11, compiled copy, `mutation did not apply` on a no-op, the require cache cleared, each failed at its own text): the hand-rolled write back in each of the five (`a failed write leaves no temp file`), a fixed temp name in four (`a dead process's leftover temp is swept`), mode 0644 in two (`the file is private (0600)`), `usagestore` back on a fixed temp name (`a dead process's leftover temp is swept`); the two mode mutants are skipped on Windows, as in `test:mcpglobal`. Existing suites of the five (`test:daily`, `test:usagestore`, `test:usagedoc`, `test:sessionsummary`, `test:mcp-contextop`) stay as they were.
- **Not run**: Windows and macOS (the retry ran on Linux with a forced `win32` platform and a stubbed `renameSync`; the real file-system behaviour of a scanner holding a file was not seen). Left for later slices (T633): the twelve files in the FR-482 list above.

### 2026-11-30: slice C of the helper: settings, folders, door migration (issue 1620, FR-497)

- **FR-497 (three more stores on the helper)** `[IMPLEMENTED]`. `settings.ts` (`SettingsStore`), `folders.ts` (`FolderStore`) and `doormigrate.ts` (`saveHeld`) write through `atomicWriteSync` (FR-482) instead of `writeFileSync(tmp, { mode: 0o600 })` plus `renameSync`. Behaviour kept: mode 0600, the `mkdirSync` of the folder (settings, folders), a failure swallowed and reported as `false` (settings, folders) or thrown to the caller (`saveHeld`, which `main.ts` catches), and the old file whole after a failure. The three take the helper's default temp name `<file>.<pid>.<12 hex>.tmp` (before: `<file>.<pid>.tmp`); a dead process's leftover of that shape is swept at the first write, an older version's `<file>.<pid>.tmp` leftover is not matched and stays (a crash between create and rename only). The temp-file removal after a failure that `settings.ts` did itself (issue #1047) is now the helper's (`unlinkFile`, FR-482). New with the helper: the temp is created exclusively, the folder is flushed after the rename on POSIX (best effort), and on Windows a rename refused with EPERM, EBUSY or EACCES is tried once more after 200 ms. No log line, no new path from user text.
- **Tests**: `scripts/test-atomicstores.ts` (`npm run test:atomicstores`, now 88 asserts, 21 mutants) gets the three stores: plain write (whole JSON, 0600 on POSIX, no temp left), a folder at the target, the Windows retry with a forced `win32` platform, the dead-process sweep. Mutants per store (compiled copy, `mutation did not apply` on a no-op): hand-rolled write back, fixed temp name, mode 0644 (POSIX only), and for `saveHeld` one that swallows the error (a folder at the target must make it throw), each dying at its own `FR-497 <store>:` text. `test-credits` injects its failed write at `writeSync` (the bytes now go out through it, not `writeFileSync`); `test-unlinksites` keeps its pin mutants on `charstore.ts` (the only file still holding the removal text `settings.ts` had), `settings.ts` stays in its scanned list.
- **Still left (T633)**: `checkpoints.ts` (per-file modes of the user's files), `notesfile.ts` and `notesexport.ts` (the file id from the open handle and a recheck between write and rename, async), `notesstore.ts` (async retry), `notesent.ts` (its own suite pins `O_NOFOLLOW`, the injected random name and a planted hard link), `worlds/store.ts` (folders), `profilefiles.ts`: each differs and is a slice of its own.
- **Not run**: Windows and macOS (the retry ran on Linux with a forced `win32` platform and a stubbed `renameSync`).

### 2026-11-30: slice D of the helper: character record and MCP key file (issue 1620, FR-498)

- **FR-498 (two more stores on the helper)** `[IMPLEMENTED]`. `charstore.ts` (`CharacterStore.rename`, the one record rewrite) and `mcp/auth.ts` (`writeAtomic`, the connection key file `connection.json` that holds the MCP server's HMAC key) write through `atomicWriteSync` (FR-482) instead of `writeFileSync(tmp, { flag: 'wx', mode: 0o600 })` plus `renameSync` and their own cleanup. **The key file is a secret:** mode stays 0600 (set exactly on POSIX now, not left to the umask), the folder is still checked (not a link, owned, chmod 0700) before the write, the key never appears in an error text (`Could not write the connection key file (<code>)`), and the helper logs nothing. Behaviour kept: `rename` returns `SAVE_FAILED` on any failure and leaves the old record whole; `createKeyFile` and `rotateKeyFile` throw the same fixed text, the old key file stays after a failure, and no temp file is left. `mcp/auth.ts` keeps its own temp name `<file>.<16 hex>.tmp` (random per write, nothing shared between two instances; `removeStaleTemps` still sweeps that shape by name); `charstore.rename` takes the helper's default name `<file>.<pid>.<12 hex>.tmp` (before: `<file>.<6 hex>.tmp`), and a dead process's leftover of that shape is swept at the first write (an older version's `character.json.<hex>.tmp` leftover stays, as the folder is the character's own). `McpFs` gets an optional `flushDir`; `nodeMcpFs()` now creates the temp exclusively through the helper (mode set exactly, bytes flushed). New with the helper: the folder is flushed after the rename on POSIX (best effort), and on Windows a rename refused with EPERM, EBUSY or EACCES is tried once more after 200 ms. The injected `McpFs` of `test-mcp-auth` (an in-memory file system) still fits through a small adapter. No log line, no shell, no new path from user text.
- **Tests**: `scripts/test-atomicstores.ts` (`npm run test:atomicstores`, now 113 asserts, 28 mutants) gets the two stores on the real file system: plain write (JSON, 0600 on POSIX, no temp left), the Windows retry with a forced `win32` platform, a rename that fails for good (EXDEV, asserted explicitly: the character store reports failure, `createKeyFile` throws; the old file stays whole and no temp is left), the sweep, and for the key file a folder at the target (throws, folder untouched). Mutants (compiled copy, `mutation did not apply` on a no-op): hand-rolled write back, fixed temp name (charstore), mode 0644 (POSIX only, skipped on win32), and a swallowed failure, each dying at its own `FR-498 <store>:` text. `test-charstore`'s source scan now names the helper call instead of a local temp name; `test-unlinksites` keeps its pin mutants, now on `usagestore.ts` (the text left in `charstore.ts` is gone), and scans `mcp/auth.ts` too.
- **Not moved, with reasons**: `checkpoints.ts` (the undo writes the user's own project files with their recorded modes, next to them, under a hidden name: the helper's visible `<file>.<pid>.<hex>.tmp` shape and its folder sweep in a project folder need a decision), `profilefiles.ts` (a new file there takes the umask's mode, the helper's default is 0600, and `atomicOps` is a test seam its suite swaps), `worlds/store.ts` (folder swaps, not one file), the `notes*` family (as in FR-497). Each stays `[KNOWN GAP]` under T633.
- **Not run**: Windows and macOS (the retry ran on Linux with a forced `win32` platform and a stubbed `renameSync`; the real key file on Windows, with its no-chmod path, was not exercised).
