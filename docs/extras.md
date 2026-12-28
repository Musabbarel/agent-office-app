# Extras: the fun and soul of the office

Owner's decisions of 2026-12-28, on top of `docs/spec.md`. The purpose of the app is a bit of fun and warmth, not a management tool. Everything stays local: no internet at runtime.

## 1. Day report by the lead agent

- Clicking the lead agent (or "Day report" in its details) makes it report what happened: jobs finished, errors, who waits for the user, tests passed, pushes, busiest agent. Period: since the user last heard a report, at most 24 hours.
- It speaks in a speech bubble, letter by letter, with a short soft blip per letter, in the spirit of retro RPG dialogue. The sound is our own, synthesised with Web Audio; no samples from any game. Each agent has its own pitch, derived from its id. The tone is sweet, short and a little playful, in English.
- The text is built from local history with templates. No model is called, so it costs no tokens.
- Click or Space completes the line, then goes to the next one; Escape closes. A mute button is remembered. With reduced motion the text appears at once.

## 2. Overheating

- An agent that works without a break heats up: from 10 minutes its body turns red from the top down, fully by 30 minutes, when a small flame appears above its head; from 60 minutes a big one with smoke. *(default values, in one config place)*
- The clock starts when work begins and stops at `idle`, `done`, `waiting_for_user` or `error`. Then the agent cools down within a few seconds.

## 3. Mascots

- Small pixel creatures, naughty and lively. How many follows the agents present in the office (at home does not count): **1**, and **2** from 11 agents on.
- They run, hop, turn on the spot, do a somersault of their own accord, chase a walking agent or a cat for a moment (the cat just looks), and jump onto furniture: desks, coffee and side tables, sofas, cabinets and counters up to about 1.1 m, where there is free room. Up there they run a few steps, bounce or look over the edge, then jump down in an arc with a small squash. Rests are 2 to 6 seconds.
- They do not stand on a keyboard, a monitor or documents, never stay in front of an agent's face, never land inside an object and never go through walls or glass.
- Clicking one makes it do a somersault with a happy little sound.
- Shape, 16 x 10 pixels, colour `#D97757`, eyes are holes with a dark back. Built in code from small boxes:

```
..############..
..############..
..##.######.##..
..##.######.##..
################
################
..############..
..############..
...#.#....#.#...
...#.#....#.#...
```

- This is the Claude Code mascot, which belongs to Anthropic. Fine for private use; to be checked before the project is ever made public.

## 4. Office cats

- By agents present: 1 to 3 agents **2** cats, 4 to 6 **3**, 7 to 9 **4**, 10 and more **5**, never more. With no agents, 2.
- The cats of one office have different coats. They are calm: they mostly sleep, sit and stretch close to agents, and take short unhurried walks from one to another, with rests of minutes. Two may lie near each other, never in a doorway.
- Clicking one makes it purr.

Both: when the number grows while the office is on screen, the new one comes in through the entrance; it never shrinks while the page shows the office (a reload or project switch counts anew). On two floors they are spread over both, a floor with agents has a cat, and they change floors by the stairs. With reduced motion they hold still. When only they move, the scene is drawn at 30 frames a second (20 on the low setting).

## 5. Real clock and light

- The light outside follows the computer's clock: morning, day, evening, night, blended smoothly. Wall clocks show the real time.
- Weather is made up locally (clear, rain, snow, fog; it changes every few hours, the same for all offices), because the app never goes online.

## 6. Task board on the meeting room screen

- Source: the first of `yapılacaklar.md`, `TODO.md`, `todo.md`, `docs/TODO.md` that has Markdown checkboxes. These files can be huge, so the screen shows **topics, not single items**. The file is only read, never written.
- A topic is a `##` heading with checkboxes below it (`###` and deeper count towards their `##`). It shows its short title and its progress: `Office generator  3/4`. The title drops a leading `A.` or `1.` and anything in brackets, and is cut to fit. A file without `##` headings uses `#` headings, and without any headings it is one topic named after the project.
- At most 5 topics are shown, chosen automatically: first topics marked with 📌 in their heading, then topics in progress (some items done, some open), then the next ones not started, in file order. If fewer than 3 remain, the most recently listed finished topics fill up to 3, with a check mark.
- Below the topics: the total, for example `28 of 45 done`.

## 7. Trophy shelf

- A trophy is added for milestones of the project: first test run passed, 10, 50 and 100 passed runs, first push, 10 and 50 pushes, 10, 100 and 500 finished jobs. A new trophy gets a short celebration. The shelf hangs on a free stretch of back wall, preferably in the hall or lounge. An office saved without one gets it in the picture only (an ornament gives way if the walls are full).

## 8. Sound

- Quiet office ambience (soft keyboard clicks that follow the number of agents typing, a tea glass now and then), synthesised. Off by default, one button.

## Surprises

Purely visual, in the browser only: they change no counts, status files, seats, reports or notifications. The "Surprises" switch in the settings turns them off (on by default), and reduced motion holds them back.

- Ten clicks on the same mascot (at most a second apart) make it four times as big for 30 seconds. It races around its floor, away from the walls, and the cats run after it. It takes no clicks meanwhile. Switching project or floor ends it.
- Every 10 minutes of an open page one roll of the dice: 1 in 3 that a child comes (missed rolls are not made up for). It stays 15 minutes; at most two at once, never of the same parent. The parent is any agent in the office; the child is half the size, in that agent's own body, has no label and goes home when its parent does.
- A child does one thing for 20 to 90 seconds, never the same twice in a row, and comes back to its parent now and then: stands beside it or looks at its screen, visits other agents, chases or pets a cat, runs or hops with the mascot, flees or cheers a giant one, looks at the server rack, the trophies or the task screen, sits on a sofa or a rug. Parents and others sometimes answer in a bubble; what the agent shows and does is unchanged.
- Two children also play tag, or sit together for a small talk. They begin and end these together.
- Bubbles never cover a label or each other; with no room they are left out. With reduced motion children only stand and sit, and are put where they go.
- A new personal name has a 1% chance to be golden while eligible names are available. The first page to show it plays a short sparkle and earns the project the “A golden name” trophy once.
- Click ChatGPT 3 outside the office to donate pretend tokens or hire it as a cleaner. It comes back after 15 minutes in a different corner after a donation. Hiring and donations are remembered per project in this browser.
- To look: add `?surprise=giant`, `child`, `children`, `tag`, `golden`, `beggar` or `cleaner` to the page address; these previews save nothing.

## Not now

Timeline replay, file conflict warnings, giving work from the office, phone access. Publishing the project comes last of all.

## 9. Who sits where (replaces the team rule in the master spec)

- **One project is one team by default.** Every agent without an explicit `team_id` belongs to the shared team `main` and sits in the same room, whoever started it. Hooks never set `team_id`.
- A separate room exists only for agents that give an explicit, different `team_id`, or when the shared room has reached its size limit.
- **Fill before you build.** A new agent takes, in this order: a free desk of its team, the desk of an agent that has left, the desk of an agent that is at home (longest away first), a new desk, a bigger room, another room, the second floor. An agent that comes back from home and finds its desk taken gets the next free one by the same rule.
- **One lead per office.** The lead that started first sits in the glass office. When it leaves or goes home, the next lead that starts working may take it. Other leads sit in the team room.
- Sessions that T3 Code starts as delegated tasks are subagents of the lead that is working in the same project, not leads of their own.

## 10. Finished agents (replaces the leaving rules in the master spec)

- An agent whose work is finished does not vanish. It celebrates for a moment (`done`, about 20 seconds) and then is `idle`: it stays at its desk for **5 minutes**, walks to the lobby (lounge or tea kitchen) and sits there for **20 minutes**, then goes home and is counted and listed under "At home". So it leaves 25 minutes after its work ended. This holds for a finished turn, a closed session and a stopped subagent alike.
- **On hold:** an agent whose turn ended but that still waits is not idle. "Waiting for a command": a command, monitor or timer of its own still runs (Claude Code; Antigravity only says that something runs). "Waiting for a result": it has background subagents, or its subagents or delegated T3 Code threads still work (any tool). It sits in the lobby after a few seconds, does not celebrate or go home, raises no notification and returns to its desk when it works again. When the wait ends without new work, the 5 and 20 minutes above count from then. A wait that never reports back is given up after 4 hours. Only the kind of the wait is stored, never a command or its description.
- An agent that has only gone silent without finishing follows the same rule from the moment it counts as idle. That is after 2 minutes of silence, or 15 while a command runs or subagents work for it, because these send nothing until they end. `waiting_for_user` never goes home while its session is open; when the session is closed, it counts as finished.
- When it gets work again, it comes back at once.
- At-home agents are forgotten after 12 hours. Hooks mark a session as ended in its status file instead of deleting the file; old files are cleaned up later.
- Only a file deleted by hand removes an agent immediately.

## 11. Two pull tabs (replaces the top project switcher)

- **Left drawer:** its pull tab sits at the lower left edge. Top part: the projects. Bottom part: the logbook of the current project (section 12). Both are visible together; the project list takes the height it needs up to about 40 %, then scrolls; the logbook gets the rest and scrolls on its own.
- **Right drawer:** its pull tab sits in the middle of the right edge. Two tabs, Agents and Trophies. The task board has no tab of its own: it is pinned to the bottom of the Agents tab, up to about 40 % of the height, then scrolls.
- Both tabs open and close with a click, a drag or the keyboard; the drawers slide in over the scene. Both can be open at once on a wide window; on a narrow one, opening one closes the other. Each remembers its state.
- The top keeps only the plain name of the current project on the left and the counters. No dropdown, no project chips, no icon buttons.
- The left tab shows an orange dot when somebody waits for the user in another project, the right tab when somebody waits in this one.
- Corners are nearly square: 4 px for panels and labels, 3 px or less for small parts. No pills.

## 12. Logbook

- The project's own work diary, `logbook.md` (or `LOGBOOK.md`, `docs/logbook.md`), read-only, shown exactly in the language it is written in.
- Entry format, with Turkish or English field names; unknown lines are kept as text:

```
## 2026-12-28 00:48
- Ajan: Sonnet 5.6                      (or Agent)
- Çalıştıran: overseer (Opus 5.6)       (or Started by)
- Yapılan iş: what was done             (or Work)
```

- Lower part of the left drawer: a vertical timeline, newest first, grouped by day (Today, Yesterday, date). Each entry is a compact card on the line: provider logo recognised from the agent's name, agent, time, who asked, and the first two lines of the work text; a click unfolds the full text, with `code` and lists formatted. Search, and a filter by agent. Long files load in portions.
- In the office: a real book lies on the lead's desk; clicking it opens the left drawer. A new entry makes the book flip a page.

## 13. Server racks

- No room of its own: every office has a row of three server racks side by side against a wall of the lobby (hall or lounge); where the lobby has no space, in the lead's office. They are dark at first. Each local server of the project (a dev server listening on a localhost port) switches one rack on: lights, fan, a soft glow. When it stops, the rack goes dark again. More than three: racks are added sideways on the same grid, and when the wall is full, a new row starts at the next free wall. A server keeps its rack while it runs.
- A server belongs to the project whose folder its process was started in. Only listening TCP ports of the user's own processes are looked at, every few seconds; nothing is probed or changed. Servers outside every project are not shown.
- Label above a running rack, like an agent's: name (such as Vite or the package name) and `:5173`. A click opens a details card: address with an Open button, port, process, how long it has been running, and the agent that started it if known. Never show the full command line or environment: they can hold secrets.
- Linux first (`/proc`); macOS and Windows later. There the racks stay dark.

## 14. Documents on the desks

- When an agent writes a document (`.md`, `.pdf`), it appears on that agent's desk as a small book or file with a soft halo. At most three per desk, newest on top; the rest are in the list of the agent's details card.
- A click opens a reader over the office: Markdown formatted, PDF in the browser's own viewer. Read-only, Escape closes it. The halo goes out once it has been read and returns when the file changes.
- The author comes from the hooks (file tools). A document made by a command has no certain author: it goes to the only agent working at that time, otherwise to the lead's desk.
- Only documents inside the project folder that were written while the office was watching. Ignored: hidden folders, `node_modules`, build output, whatever git ignores, links that lead out of the project. Markdown is shown without raw HTML, scripts or remote images.

## 15. Names and task titles

Words used by the owner: **tag** = the personal name (Ateş, Musab), stays; **name** = the model name (Sonnet 5.6); **title** = the title of the task, changes with every task. In the code the tag is the `name` field.

- Every agent gets a personal name (Ateş, Paul, ...) from a pool that depends on its model, unique within its office and kept for good. A T3 Code thread keeps its name and its desk when it gets a new task or a cleared context.
- Label: name in bold with the model behind it, below it the title of the task. What it is doing at the moment is in the details card, and in the label when there is no title. Waiting and error texts always win over the title.
- The title is the T3 Code thread title, read-only from its local database; it follows a renamed thread within seconds. Sessions outside T3 Code have no title.
- List, details card, day report and trophies use the same name.
- Git branch: always in the details card; a small branch mark in the label and the list only for another worktree or another branch than the main checkout. Long names lose their middle, the full name is in the tooltip.

## 16. Settings and a new office, in the left drawer

- The heading row of the left drawer has two small buttons: a gear that opens the settings panel (quality, glow, agent shadows, smoke and dust), and "New office".
- "New office" replaces the office of the current project by a new random one with another floor plan and style. It asks once in place, because the old office is gone for good. Agents, names, logbook and history stay.

## 17. Open together with T3 Code

- While the office server runs in the background, it polls T3 Code's `userdata/server-runtime.json` (read-only, under `$T3CODE_HOME` or `~/.t3`) and opens the office automatically when a new T3 Code server starts, whether launched from a menu or a terminal.
- Starts older than the office server, dead processes and already-seen starts are ignored, and the server waits about 3 seconds before opening so an already-connected tab or the terminal wrapper can claim it instead.
- Controlled by `openWithT3` in `~/.agent-office/config.json` (on by default) and the "Open together with T3 Code" switch in the settings panel.

## 18. Animations and notifications

- "Animations" in the settings panel: "Follow the system" (default) holds everything still when the system asks for reduced motion; "Always on" ignores that wish. It applies at once.
- "Notify me" and "Sound", both off by default: when an agent in any project starts to wait for you or fails, a desktop notification (name, title and project only) and a short chime, also from a background tab. The browser is asked for permission only when "Notify me" is turned on.
- Once per agent and waiting period; several at once are combined; nothing for those already waiting when the page loaded, nor while you are looking at that office. A click focuses the tab and opens the project and agent. With several tabs, only one notifies.
- A session that opens (session start, not a compaction) has just arrived (`arrived_at` in its status file): idle time counts from then.
