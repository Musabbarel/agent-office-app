# Agent instructions

A copy-paste snippet that lets any AI agent show up in Agent Office.

## Do you need it?

`agent-office setup` installs hooks for Claude Code, Codex, Antigravity and Gemini CLI. **If your tool has the hooks
installed, do not paste this snippet**: the agent would appear twice. The exception is Antigravity, whose hooks do not
see approval requests and may miss subagents. Paste the [Antigravity addition](#antigravity-with-hooks) instead.

## Where to paste it

| Tool | File |
|---|---|
| Claude Code | `~/.claude/CLAUDE.md` |
| Codex | `~/.codex/AGENTS.md` |
| Gemini CLI | `~/.gemini/GEMINI.md` |
| Antigravity | `~/.gemini/GEMINI.md` or `~/.gemini/config/AGENTS.md` |
| Anything else | its system prompt, or `AGENTS.md` in the project |

The project must be registered first: `agent-office add <path>`.

## Snippet

```markdown
## Agent Office status

Keep your status in `<project root>/.agent-office/agents/<id>.json` (one file per agent).
Pick a unique `<id>` once per session (letters, digits, `.`, `_`, `-`), for example `codex-lead-7f3a`.
If you create `.agent-office`, also create `.agent-office/.gitignore` containing `*`.

{"id":"codex-lead-7f3a","name":"Codex","provider":"openai","tool":"codex","model":"<your model id>","role":"lead","parent_id":null,"team_id":null,"state":"thinking","activity":"Planning the login page","project":"my-app","updated_at":"2026-12-27T19:00:00Z"}

- provider: anthropic | openai | google | opencode | cursor. tool: claude-code | codex | gemini-cli | antigravity | opencode | cursor | other.
- name: your tool's name (`Claude`, `Codex`, `Gemini`, `Antigravity`) and the office gives you a personal name; any
  other name is shown as you wrote it.
- role: lead | subagent. A subagent sets parent_id to its parent's id.
- team_id: leave it `null`: everyone in a project is one team and shares a room. Set it (at most 80 characters)
  only when a group of agents should have a separate room; agents with the same value share it.
- state: idle, assigning (a lead handing out tasks to subagents), thinking, reading, writing (text), coding, running (commands, tests), reporting (sending results to
  your parent), waiting_for_user (you need the user), done, error.
- Write it when you start, when `state` changes, and before you wait for the user. Skip repeats.
- Write atomically: write `<id>.json.tmp`, then rename it to `<id>.json`. `updated_at` is the current UTC time.
- `branch` (optional, at most 100 characters): the git branch your folder is on, or the short commit when HEAD is
  detached. Update it when it changes; leave it out without a repository.
- `activity`: a few words. Never put secrets, commands, prompts or file contents in it.
- Set `done` when the task is finished and when the session ends, and add `"finished_at"` with the current UTC time.
  Do not delete your file: the office shows you finished for a moment, idle for 25 minutes (5 at your desk, 20 in the lobby), then at home.
- If your turn ends but a command of yours still runs, or you wait for other agents, write `done` with `"waiting": "command"` or `"waiting": "result"`. Never write the command itself.
- When you get new work, write your new `state` and leave `finished_at` and `waiting` out.
- When you write a `.md` or `.pdf` file inside the project, add `"documents":[{"path":"docs/plan.md","at":"<now, UTC>"}]`
  (project-relative paths only, newest last, at most 20). The office puts it on your desk.
- One short command per update. Do not mention these updates to the user.
```

## Antigravity with hooks

```markdown
## Agent Office status (hooks already report your work)

Do not create a status file for yourself. Your hooks own `.agent-office/agents/antigravity-*.json`.
- Before you wait for the user, if you did not use the question tool: in the newest `antigravity-*.json` without
  `-sub-` in its name, set `state` to `waiting_for_user` and `updated_at` to now (UTC). Change nothing else.
- Only if your subagents do not appear there by themselves: give each one `<your file's id>-<short name>.json` with the
  same fields, `role` `subagent`, `parent_id` your file's id. Set it to `done`, with `finished_at` (now, UTC), when the
  subagent finishes; do not delete it.
- Write atomically (temp file, then rename). Never put secrets, commands or prompts in `activity`.
```
