# Guide

Everything the [README](../README.md) leaves out.

## Installer

The installer verifies the download and runs `agent-office init`, which sets up the hooks for the tools it finds, adds `~/.t3/projects` as a root if it exists, starts the office as a systemd user service and opens it. After installing with `pacman -U` yourself, run that one command.

| | |
|---|---|
| Needs | Node.js 22.1 or newer |
| Without sudo (`~/.local/share/agent-office`) | `… \| sh -s -- --user` |
| Preview the first run | `agent-office init --dry-run` |
| Undo the first run | `agent-office deinit` |
| Update | `agent-office update` (`--check` only checks) |
| Uninstall | `… \| sh -s -- --uninstall`, or `sudo pacman -R agent-office` |

Packaged builds ask GitHub once a day for the newest version number (sending nothing about you) and show a small notice in the left drawer when a newer release is out. Turn this off in Settings or set `"checkUpdates": false` in `~/.agent-office/config.json`. Run `agent-office update` to install the latest release (from a source checkout, use `git pull`).

Restart running AI tools afterwards. Codex skips new hooks until you run `/hooks` and trust them. Windows and macOS have no installer yet. Release steps: [packaging/README.md](../packaging/README.md).

## From source

Requires Node.js 22.18 or newer.

```sh
git clone https://github.com/Musabbarel/agent-office-app.git
cd agent-office-app
npm install
npm run demo   # fake agents cycling through every state; Ctrl+C stops it
npm start      # your real office at http://localhost:4747
```

To use the shorter `agent-office` command shown below, run `npm link` once. Without it, use `node src/cli/main.ts` instead.

## Add projects

```sh
agent-office add-root ~/code                 # every folder in ~/code is a project
agent-office add ~/work/shop --name "Shop"   # one folder, with an optional display name
agent-office list
```

Pick a project in the left drawer to enter its office. In the settings panel, "Notify me" and "Sound" (both off at first) tell you when an agent waits for you or fails, and "Animations: Always on" lets agents walk even when your system asks for reduced motion (without it they jump to their places). Settings are stored in `~/.agent-office/config.json`. Changes apply without a restart, except the port.

## Connect your agents

### Hooks (recommended)

```sh
agent-office setup                # every supported tool found on this machine
agent-office setup claude-code    # or only the ones you name
agent-office uninstall            # removes exactly what setup added
```

| Tool | Name | After setup | Tested in a real session |
|---|---|---|---|
| Claude Code | `claude-code` | Restart it | Yes |
| Codex | `codex` | Restart it, run `/hooks` and trust the hooks | Yes, inside T3 Code |
| Antigravity | `antigravity` | Restart it and check `/hooks` | Yes, inside T3 Code (see below); shows less than the others |
| Gemini CLI | `gemini-cli` | Restart it and check `/hooks` | Not yet |
| OpenCode | `opencode` | Restart it and its background server (`opencode service restart`) | Yes, 2.6.7 on Linux, with `opencode run`; not the desktop app, the background server or T3 Code |
| Cursor | `cursor` | Restart it and check Settings > Hooks | No, built from Cursor's hook documentation |

OpenCode gets one plugin file, `~/.config/opencode/plugins/agent-office.js` (also on Windows and macOS; `XDG_CONFIG_HOME` is followed). It needs OpenCode 2. It only reports and never answers a permission request. OpenCode does not say when a session is closed, so its agent goes home by the usual idle rule.

Cursor has no event for a permission request, so the office cannot show that it waits for you. Its hooks that run before an action must answer allow or deny, so none are installed: tools show only after they have run, and subagents are not shown as such.

T3 Code runs Antigravity with its own config folders. `setup` also writes to each existing `~/.t3/userdata/providers/antigravity/*/config/` folder; run it again after adding a provider there.

Antigravity gets no `PreToolUse` hook, because such a hook must answer whether the tool may run, and that is your decision. So the office shows its tools only after they have run, and does not show that it waits for your approval. Run `agent-office setup` once if you set it up with an older version.

Only you can open the office: on Linux the server refuses connections of other users of the computer (root excepted).

Hooks only write inside projects you added, never block the agent, and never store prompts, shell commands or file contents. Run `setup` again if you move this folder.

### Instructions (any other agent)

Paste the snippet from [docs/agent-instructions.md](agent-instructions.md) into the agent's system prompt.

Both ways write one file per agent to `<project>/.agent-office/agents/<agent-id>.json`. The format is defined in [src/shared/schema.ts](../src/shared/schema.ts) and the states in [src/shared/states.ts](../src/shared/states.ts).

An agent that finishes (a finished turn, a closed session or a stopped subagent) celebrates for about 20 seconds and is shown idle. An idle agent stays at its desk for 5 minutes, walks to the lobby (lounge or tea kitchen), sits there for 20 minutes and goes home: 25 minutes after it started idling. A session that opens or is opened again has just arrived, however long ago it last worked: it gets the full 5 minutes at its desk, and closing it again without work is not celebrated. An agent that only goes silent is shown idle after 2 minutes and follows the same rule from then, unless it is waiting for you (an open session that waits never goes home; an error stays visible until it goes home). At home it stays in the agent list, is forgotten after 12 hours, and returns as soon as it works again. Re-writing `idle` or `done` is not work. "At home" is worked out by the app; a status file cannot claim it. Deleting a file by hand removes the agent at once. The hooks never delete a session's file when it ends; they clean up files after 12 hours, and those of crashed sessions after 24.

Everyone in a project is one team and shares a room, unless a status file names a different `team_id`. Sessions that T3 Code starts as delegated tasks appear as subagents of the lead working in the same project.

## The two drawers

Each opens and closes from its pull tab (click, drag or keyboard; <kbd>Esc</kbd> closes).

- **Left, lower edge:** the projects, and below them the current project's logbook. The tab shows an orange dot when somebody waits for you in another project.
- **Right, middle edge:** agents, tasks and trophies. The dot means somebody waits in this project.

The logbook is read from `logbook.md`, `LOGBOOK.md` or `docs/logbook.md`, never written. An entry is a `## 2026-12-28 00:48` heading with `- Agent:` (or `Ajan:`), `- Started by:` (`Çalıştıran:`) and `- Work:` (`Yapılan iş:`) below it; other lines are kept as text.

## The extras

- **Day report:** select a lead and press *Day report*, or double-click it. It tells what happened since you last asked (at most 24 hours), letter by letter with soft blips. Click or <kbd>Space</kbd> moves on, <kbd>Esc</kbd> closes, and mute is remembered. The text comes from templates; no model is called.
- **Overheating:** an agent working without a break turns red from 10 minutes, with a flame from 30 and a bigger one from 60. Thresholds: [src/shared/heat.ts](../src/shared/heat.ts).
- **Task board:** topics and progress from `yapılacaklar.md`, `TODO.md`, `todo.md` or `docs/TODO.md`. The file is only read, and only topic titles and counts are sent to the browser.
- **Trophies:** for passed test runs, pushes and finished jobs. Test runs and pushes are counted by the Claude Code hooks, and by the Codex, OpenCode and Cursor hooks when the event states exit code 0; Gemini CLI and Antigravity do not report success, so nothing is counted there. A command behind a pipe, `||` or `&` proves nothing and is skipped.

The server keeps a few days of state changes in `<project>/.agent-office/history.jsonl` (at most 256 KB) and the trophy totals in `trophies.json`. Commands are never stored.

## Local servers and documents

- **Server racks.** Every listening localhost port of your own processes that was started inside a registered project
  lights a rack in that project's lobby (Linux only). Command lines and environments are never shown. Browsers,
  editors, language servers and AI tools are left out by program name, as are inspector ports and, unless the program
  is a known dev server, ports from the system's ephemeral range.
- **Documents.** `.md` and `.pdf` files that agents write inside a project are listed with their author. Hidden
  folders, `node_modules`, build output, git-ignored files, links and the logbook are left out.

## Names and titles

Each agent gets a personal name (kept in `.agent-office/names.json`; a T3 Code thread keeps its name and desk across
sessions) and shows the thread's title, read from T3 Code's local database when there is one.

## Open it together with T3 Code

When the office server is already running, it also notices when T3 Code starts (desktop app or terminal) and opens the office automatically unless a tab is already connected. Turn this on or off in the settings panel, or with `"openWithT3"` in `~/.agent-office/config.json`.

```sh
agent-office shell install     # typing `t3` now opens the office too
agent-office shell uninstall
```

This adds a small `t3` function to fish, bash and zsh. The real `t3` is not modified, and subcommands such as `t3 status` do not open the office.

## Logos and models

- **Logos:** put `anthropic`, `openai` or `google` as `.svg` or `.png` in `assets/logos/`. A colored letter badge is shown until then.
- **Character:** put `character.glb` in `assets/models/`. The built-in character is used until then.

Reload the page afterwards.

## Controls

Drag to pan, scroll to zoom; the camera angle is fixed. Click an agent to focus on it, <kbd>Esc</kbd> to close.

## Development

```sh
npm run dev         # live-reloading frontend; needs `npm start` running as well
npm test
npm run typecheck
```

| Folder | Contents |
|---|---|
| `src/shared` | Status schema, states, stale rules, WebSocket message |
| `src/server` | File watcher, HTTP and WebSocket server |
| `src/cli` | `agent-office` commands, demo, shell integration |
| `src/hooks` | Hook script and installer for each tool |
| `web` | Three.js office |
