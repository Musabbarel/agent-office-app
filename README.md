<div align="center">

<img src="assets/icon.svg" width="72" height="72" alt="">

# Agent Office

**Your AI coding agents, working in a tiny 3D office on your own computer.**

[![Release](https://img.shields.io/github/v/release/Musabbarel/agent-office-app?label=release)](https://github.com/Musabbarel/agent-office-app/releases/latest)
[![Licence](https://img.shields.io/badge/licence-AGPL--3.0-blue)](LICENSE)
![Platform](https://img.shields.io/badge/platform-Linux%20%7C%20Windows%20%7C%20macOS-informational)

English · [Türkçe](README.tr.md)

<img src="docs/images/office-live.webp" alt="Agents at their desks at night: each one shows its name, its model and its task. One of them is on fire because it has been working for too long." width="960">

<a href="https://musabbarel.github.io/agent-office-app/">Try it in your browser</a>

</div>

Claude, Codex, Antigravity, OpenCode and Cursor work in terminals and chat windows. Once you run a few at the same time, it gets hard to see who is doing what. Agent Office gives each of them a body, a desk and a name tag, so one look is enough.

## Install

Linux and macOS, one command:

```sh
curl -fsSL https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.sh | sh
```

The office opens at `http://localhost:4747`. Then:

1. **Restart your AI tools**, so that they start reporting to the office.
2. **Codex only:** type `/hooks` and trust the new hooks.

You need Node.js 22.1 or newer; on Arch and CachyOS it is installed for you. To update later, run `agent-office update`. To remove everything again, run the same command with `| sh -s -- --uninstall` at the end.

On Windows 10 and 11, run this in PowerShell instead (to remove it, see the [guide](docs/guide.md)):

```powershell
irm https://github.com/Musabbarel/agent-office-app/releases/latest/download/install.ps1 | iex
```

With Node.js already there, `npx agent-office-app` installs it on any of the three, and `npx agent-office-app demo` only shows it.

## What you see

| In the office | What it means |
|---|---|
| Orange name tag | The agent is **waiting for you** |
| Typing at the desk | It is writing code |
| A meeting in the meeting room | The lead agent is handing out tasks |
| Turning red, then on fire 🔥 | It has worked for 10, 30, 60 minutes without a break |
| On the sofa in the lobby | It has finished, or it waits for a command or for another agent; the name tag says which |
| A branch name on the tag | It works on another git branch or in a worktree |
| Lights on the server rack | You have a local server running, with its port |
| A document on the desk | The agent wrote a Markdown or PDF file; click to read it |

<img src="docs/images/desks.jpg" alt="Close-up of the desks: agents with glowing rings, a cat, and an overheated agent with a flame" width="100%">

## Every project gets its own office

Ten floor plans, ten furniture styles, and streets, gardens or water outside. The office grows as more agents arrive and opens a second floor when it is full. Day and night follow your clock, and sometimes it rains or snows.

<img src="docs/images/styles.jpg" alt="Six different offices: in a garden, at the water and in a city, by day, in fog, in rain and at night" width="100%">

## Surprises

The office has a life of its own. None of it touches your agents, and one switch in the settings turns it all off.

- **ChatGPT 3** sits outside and asks for tokens. Donate some (not real ones), or hire it as a cleaner.
- **Children** visit their parents at work. They ask about bugs, pet the cats and play tag.
- **Click a mascot ten times** and see what happens.
- **Golden names:** one new agent in a hundred gets one.

<img src="docs/images/surprises.jpg" alt="Four pictures: ChatGPT 3 sitting outside with a paper cup, ChatGPT 3 sweeping the floor in an apron, a child talking to an agent, and a giant mascot next to the server racks" width="100%">

## The rest of the office

- **Panels** with all agents, your task list, the logbook and a trophy shelf.
- **Day report:** double-click the lead agent and it tells you what happened since you last asked.
- **Cats** that stay close to the agents, and mascots that do not behave.
- **Your choice of quality:** lower the graphics, or turn off glow, shadows and animals in the settings.
- **Tells you when you are needed:** optional desktop notification and chime when an agent waits for you or fails.

<img src="docs/images/panel.jpg" alt="The office with the agents and tasks panel open" width="100%">

## Works with

| Tool | Status |
|---|---|
| Claude Code | Works |
| Codex | Works |
| Antigravity | Works, shows a little less |
| Gemini CLI | Supported, not tested much yet |
| OpenCode (2.x) | Works, tested with 2.6.7 on Linux |
| Cursor | Supported from its documentation, not tested in a real session; shows less and cannot show that it waits for you |
| [T3 Code](https://github.com/pingdotgg/t3code) | Works, with the titles of your threads |
| Anything else | [Works if it can write a small JSON file](docs/agent-instructions.md) |

## Private by design

Agent Office runs on your computer. It has no account, no telemetry, and never stores your prompts, commands or code (only short notes such as "Editing cart.tsx"). Packaged builds ask GitHub once a day for the latest version number, sending nothing about you; you can turn this off in Settings (`checkUpdates` in `config.json`).

## Learn more

- [Guide](docs/guide.md): adding projects, all commands, how things work, running from source
- [Friend's guide](packaging/FRIEND.md): install and first steps on one page, in English and Turkish
- Found a bug or have an idea? [Open an issue](https://github.com/Musabbarel/agent-office-app/issues). A screenshot helps.

If you like it, a ⭐ helps others find it.

## Licence

Copyright (C) 2026 Musabbarel. [GNU AGPL, version 3 or later](LICENSE): use, change and share it freely, but whoever distributes a changed version, or offers one over a network, must publish its source under the same licence. There is no warranty.

The Claude, OpenAI, Gemini, OpenCode and Cursor logos are trademarks of their owners and not covered by this licence ([sources](assets/logos/README.md)). Agent Office is not affiliated with or endorsed by them. Bundled libraries keep their own licences, listed in `THIRD-PARTY-NOTICES.md` of each release.
