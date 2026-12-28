# Agent Office: master prompt for the lead agent

You are the **lead agent** of this project. Read the whole file before you start. It replaces the two older files `AGENT_OFFICE_PROMPT.md` and `ASSETS_3D_PROMPT.md`; where they differ, this file wins.

The file has two parts:

- **Part A** is for you: the app, the office system, how agents behave, and the order of work.
- **Part B** is a second, ready-made prompt. You hand it, word for word, to a separate **3D model agent**. That agent builds and renders the models **in the cloud, never on my computer**.

Attached reference image: `ofis-2-tugla-loft.jpg`. **This is the look I want for the final project.** Put it in the repo as `docs/reference/target-look.jpg`.

Items marked *(default)* are sensible starting values, not my decisions. Keep them in one config file so I can change them.

---

# PART A: LEAD AGENT

## A1. Goal

Build a web app that runs on **localhost** and shows my AI coding agents, live, as 3D characters working in a realistic isometric office. When an agent starts coding, thinking, reporting or goes idle, I see it happen in the office.

- Works with any provider: Anthropic Claude, OpenAI, Google Gemini. It must not depend on T3 Code or any other single agent tool.
- Everything runs locally: no telemetry, no external calls at runtime.

## A2. Non-negotiable rules

1. **3D models are built and rendered in the cloud**, by the agent in Part B. Never run Blender, a path tracer or any other heavy render on my computer. This holds even if the cloud agent fails: stop and tell me.
2. **One fixed camera angle for every office.** Isometric, orthographic. Panning and zooming are allowed; rotating is not.
3. **Each project gets its office once.** It is generated at random the first time the project is opened, saved, and stays the same forever. Reopening or restarting must never rebuild it.
4. **No two offices should look alike.**
5. **Agents are not people.** The body of each agent is its model's logo as a thick 3D object.
6. **The agents are the stars.** They must stand out clearly from the office at every zoom level.

## A3. Look

Match `target-look.jpg`: it should feel like a real, lived-in office, not a toy or a diagram.

- High walls with real thickness, tall windows, glass partitions with dark frames. The two walls nearest the camera are cut away so the inside is always visible.
- Big desks with real clutter: monitors, keyboards, mugs, papers, lamps, cables, small plants.
- Plenty of decor on floors, walls, shelves and window sills: rugs, plants, bookshelves, framed art, clocks, whiteboards, boxes, bags, lamps, an arcade machine, a guitar, server racks. Decor is placed at random, on every floor of the building.
- Warm light through the windows, glowing screens and lamps, soft shadows, a softly blurred world outside.
- The reference shows a brick loft in evening light. Other offices keep the **same quality and mood**, with their own layout, materials, palette and time of day.

## A4. Office generator

Every office is one random combination, driven by a single saved **seed**:

| Part | Variety |
|---|---|
| Layout (floor plan) | about 10, some single-storey, some starting with two storeys |
| Furniture style | about 10, each piece with a few small variations |
| Colour palette | about 10 *(default)* |
| Wall and floor materials, window type, time of day | mixed to suit the style |
| Decor | random picks and positions from a large pool |

**Persistence.** Save the result in `.agent-office/office.json` inside the project: seed, layout, style, palette, every placed item, current growth stage, floors. Load this file if it exists; only generate when it does not.

**No repeats.** Keep a small registry of offices already created on this machine. Before accepting a new office, compare it with the registry. Reroll when the layout + style + palette combination was used before, and prefer layouts and styles that have been used least.

**Random but sensible.** Place decor with rules, not pure noise: wall items on walls, rugs under furniture groups, small items on surfaces, tall plants in corners. Nothing floats, overlaps, blocks a door, blocks a walking path or hides an agent.

### Rooms in every layout

- **Team rooms.** Agents working on the same job sit together in one enclosed room (glass or solid walls around the *team*, not a cubicle around each agent). A different team gets a different room.
- **Lead agent's office.** A separate glass office where the main agent sits.
- **Meeting room.** Large table, chairs, and a screen showing the current task split.
- **Lounge.** Sofas and armchairs where idle agents hang out.
- **An entrance door.** Agents arrive and go home through it. On the second floor they use the stairs to reach it.
- **A staircase.** Every layout includes a spot for stairs, so a second floor can always be added.

### Desk arrangement belongs to the layout

There is **no single fixed grid**. Each layout defines its own desk arrangement and its own rule for adding a desk:

| Arrangement | How desks sit | Where the next desk goes |
|---|---|---|
| U shape | along three sides, open side to the door | at the ends of the arms |
| Island | in a cluster, everyone facing the middle | the island gets longer and spreads slightly |
| Scattered | loose, free positions and angles | in the best empty spot |
| Rows, L shape, round, facing pairs, window line *(default ideas)* | your design | write the rule for each |

Suggested 10 layouts *(default, improve freely)*: brick loft with island, garden office with U shape, waterfront two-storey, courtyard plan, long narrow studio, corner office with L shape, open hall with scattered desks, twin-wing plan, round-core plan, split-level two-storey.

### Growth

1. A team room starts with **4 desks** *(default)*. When a fifth agent joins, a new desk appears using the layout's own rule.
2. When the room is full, **the room grows**: its walls move outward by one step and the office grows with it. Existing desks and decor stay where they are.
3. When the office reaches its size limit *(default: set per layout)*, **a second floor opens and the screen splits in two**, one view per floor.

Rules for the second floor:

- **Same palette and same furniture style** as the first floor, but a **different floor plan**. The two floors must not be copies.
- **Stairs do not have to line up** between floors. An agent walks to the stairs on one floor, disappears, and comes out of the stairs on the other.
- The second floor has **no lead agent office**. In its place there is a **çay ocağı**: a small Turkish tea kitchen with a double teapot, tulip-shaped glasses, a counter and a few stools.
- Idle agents on the second floor hang out at the tea kitchen instead of walking down to the lounge.

Growth is animated briefly and saved to `office.json`. An office never shrinks on its own *(default)*; empty desks simply stay empty.

## A5. Agents

**Body.** The logo itself is the body: a thick, solid 3D version of the model's logo. It has two eyes, thin stick arms and thin stick legs. No human body, head, hair or clothes. Subagents of the same provider share the same logo body.

**Logo files.** I will put the official files in `assets/logos/<provider>.svg` (`anthropic`, `openai`, `google`). Generate the bodies from those files. Until they exist, use a neutral placeholder emblem per provider.

**Label above the head.** Small logo, model name, and current task, for example:
`Opus · Lead agent` / `Handing out tasks`. Labels stay readable at normal zoom, always face the camera, and never cover each other or another agent (stack or shift them, with a thin line to the owner).

**Standing out.** In the reference image the office is perfect, but **the agents look too dull next to it**. Fix this without changing the office:

- a softly glowing ring on the floor under each agent, in its own colour
- a thin rim light around the edges of the body
- slightly larger bodies, and more vivid, cleaner colours than anything else in the scene
- a small light of their own, so they never sink into shadow
- working agents glow a little brighter; idle agents glow less, but stay clearly visible
- the office stays slightly dimmer and calmer than the agents

Check: shrink a screenshot to a quarter of its size. I should still find every agent at first glance.

### Behaviour

| State | What I see |
|---|---|
| `assigning` | the lead agent hands out tasks: **everyone walks to the meeting room** and sits, the lead stands at the screen, then all return to their desks |
| `thinking` | body turns slowly, thought bubble, may pace a little |
| `reading` | at the desk, leaning to the screen, eyes moving |
| `writing` | at the desk, steady typing |
| `coding` | fast typing, code flowing on the monitor |
| `running` | waiting on a command or test, small spinner above the head |
| `reporting` | a subagent walks to the lead agent with a paper and gives a small bounce while explaining |
| `waiting_for_user` | arm raised, question mark, orange glow |
| `done` | short happy jump, then idle |
| `error` | red exclamation mark, body slumps |
| `idle` | **leaves the desk** and sits on a sofa in the lounge, or at the tea kitchen on the second floor |
| `home` | idle for more than 25 minutes: **has gone home** (see below) |

- Busy agents are always seen at their own desk. The lead agent works in its own office.
- **Going home.** An agent that has been idle for more than **25 minutes** goes home (5 at its desk, 20 in the lobby; docs/extras.md 10): it gets up, waves, walks out through the entrance door and is no longer in the office. Its desk stays, with the lamp and screen off. The agent list shows it as "at home". When it gets work again, it comes back in through the door and walks to its desk. The app works this out from the time of the last real work, so agents do not have to report it. An agent in `waiting_for_user` never goes home, because it is waiting for me.
- Agents walk along real paths (navmesh or grid pathfinding). They do not pass through walls, furniture or each other.
- If states change faster than an agent can walk, skip ahead smoothly. The office must never lag behind reality by more than a few seconds.
- Keep all states in one config file, so adding one is easy.

## A6. How live data works

1. **Status files.** Each agent writes its own file in the project it works on: `.agent-office/agents/<agent-id>.json`. One file per agent, written atomically (temp file, then rename).
2. **Local server.** Node.js + TypeScript. It watches a configurable list of project folders and pushes changes over WebSocket. Default address `http://localhost:4747`, bound to localhost only.
3. **Browser app.** Vite + TypeScript + Three.js.

```json
{
  "id": "sonnet-ui-02",
  "name": "UI",
  "provider": "anthropic | openai | google | opencode | cursor",
  "tool": "claude-code | codex | gemini-cli | antigravity | opencode | cursor | other",
  "model": "model id as reported by the tool",
  "role": "lead | subagent",
  "parent_id": "lead-01",
  "team_id": "login-page",
  "state": "coding",
  "activity": "Writing the login page",
  "project": "my-app",
  "updated_at": "2026-12-27T19:00:00Z"
}
```

`team_id` decides who shares a room. If it is missing, agents with the same `parent_id` form a team. Validate with a schema. No update for 2 minutes: show as `idle` *(default)*. Idle for more than 25 minutes: `home`. File deleted: the agent leaves through the door and is removed.

**Getting agents to write it**, both shipped in the repo:

- `docs/agent-instructions.md`: a short copy-paste snippet for any agent's system prompt. Keep it cheap in tokens.
- Optional hooks for Claude Code, Codex and Gemini CLI that map tool events to states, with install and uninstall commands. Check each tool's current documentation for the real event names; do not guess. A hook must never slow down or break an agent when the office is closed.

**Interface around the scene:** a summary line at the top ("3 working, 1 waiting for you, 2 idle, 4 at home"), a list of agents, a project switcher. Clicking an agent moves the camera to it and shows its details.

## A7. Making it run smoothly on localhost

The browser must reach this look **without** heavy rendering on my machine:

- The office is static, so its lighting is worked out **once** when the office is created or grows, then saved and reused. Bake ambient occlusion into the models (the cloud agent does this) and use a light-weight cached lightmap or cached shadow map for the room. Never path trace on my machine.
- After that, only the agents, screens and a few small effects are live.
- Repeated objects (chairs, plants, books, bricks) use instancing. Models are compressed; textures are shared.
- Detail levels: Low, Medium, High. Start on a suitable one automatically.
- Target: 60 FPS with 30 agents on an ordinary laptop at Medium *(default)*. Drop to a very low frame rate when the tab is hidden.

**Techniques I want used, where each one belongs:**

| Technique | Where |
|---|---|
| Blender, displacement, procedural architecture | models, in the cloud |
| Normal maps, PBR materials | baked in the cloud, used live |
| Ambient occlusion | baked in the cloud, light screen-space AO live at High |
| Shadow maps | live: cached for the office, updated for agents |
| Bloom, colour grading | live post-processing, gentle |
| Atmospheric scattering, aerial perspective | live, cheap version: light haze and a faded world outside the windows |
| Particle system | live: dust in sunbeams, steam from tea and coffee, small effects for `done` and `error` |
| Instanced foliage | live: plants inside and outside |
| World dressing | the random decor system |
| Signed distance fields | live: crisp label text, glow rings and outlines |
| Flow maps | live: moving water, steam or leaves, only where a layout has them |

If one of these does not improve the picture or costs too much speed, say so instead of forcing it in.

## A8. Order of work

Every step must run before you start the next.

1. Status schema, server, WebSocket, a plain live list, and `npm run demo`: a simulator with about 10 fake agents across all three providers, going through every state.
2. **Hand Part B to the 3D model agent now**, so it works in parallel. Until its files arrive, use simple grey boxes with the exact same names.
3. Office generator as data only: seeds, layouts, arrangements, growth, second floor, saving. Test it with a flat top-down view before any 3D.
4. The 3D scene with one full office at target quality: the brick loft. **Show me a screenshot and wait for my OK.**
5. Agents: bodies, labels, glow, all states, walking, meeting, lounge.
6. The remaining layouts, styles and palettes, room growth, second floor with split screen.
7. Hooks, agent instructions, quality levels, README.

Use subagents where the work splits cleanly. You stay responsible for checking their results.

### Handing over Part B

1. Start an agent that runs in **its own cloud environment** and can push to this repository, such as a cloud session of Claude Code or Codex.
2. Give it everything between `=== PART B START ===` and `=== PART B END ===`, unchanged, plus the reference image and any logo files.
3. If you cannot start a cloud agent yourself, **do not run it locally**. Save Part B as `docs/3d-agent-prompt.md`, tell me which cloud agent to paste it into, and continue with the grey boxes.
4. When its branch arrives, check it against the file list and names in Part B, load every model in the app, and send back specific fixes. Merge only when it passes.

## A9. How to check your work

- Tests for: schema, stale agents, going home after 20 idle minutes and coming back, same seed gives the same office, reopening never regenerates, no repeated combination, every growth step, second floor rules, hook-to-state mapping.
- A script that generates 50 offices and reports overlaps, blocked doors and unreachable desks. The count must be zero.
- After each visual step, take a real screenshot, open it, and compare it with `target-look.jpg`. Look for empty floors, plastic-looking surfaces, floating objects, hidden agents, unreadable labels and dull light. Fix them before showing me.
- Report honestly: what works, what does not, what you did not test.

---

# PART B: PROMPT FOR THE 3D MODEL AGENT

Lead agent: pass on everything between the two markers, unchanged.

=== PART B START ===

## B1. Your job

Build the 3D models for **Agent Office**, a Three.js web app that shows AI coding agents as characters in a realistic isometric office. The reference image `docs/reference/target-look.jpg` shows the exact look the owner approved. Match its quality.

You deliver models, textures and preview images. You do not build the web app.

## B2. Where you work: cloud only

- **Do all modelling, baking and rendering inside your own cloud environment. Never on the owner's computer.** If you find that you are running on the owner's machine, stop and say so.
- Use Blender without a window, driven by Python. The `bpy` package from PyPI (`python3 -m pip install bpy`) has worked in a Linux cloud container with Cycles on CPU only; version 5.3.1 with Python 3.13 was tested. Check the current version and which Python it needs.
- If package downloads are blocked in your environment, report that at once instead of looking for another machine.
- CPU rendering is slow: use small test renders, adaptive sampling and denoising, and save finished work often.
- Deliver by pushing the branch `assets/3d-models`. Use Git LFS for large files if the repository supports it. Commit after each finished group so nothing is lost.

## B3. Files to deliver

```
assets/models/
  agents/      agent_rig.glb, body_anthropic.glb, body_openai.glb, body_google.glb
  architecture/ walls, windows, doors, glass partitions, floors, stairs
  furniture/<style>/  one file per furniture style
  decor/       decor pieces, grouped by type
  tea_kitchen/ çay ocağı set
  fx/          small floating icons
  manifest.json
assets/textures/   shared texture sets
tools/blender/     all scripts, so every model can be rebuilt
previews/          preview renders
```

`manifest.json` lists every model: name, file, type, style, variation, size in metres, triangle count, where it may stand (floor, wall, desk, shelf, window sill), and its anchor points.

## B4. Agent characters

- **The body is the provider's logo as a thick, solid 3D object.** Import `assets/logos/<provider>.svg`, extrude it generously, round the edges and give it real volume. Keep the outline recognisable. If a logo file is missing, make a neutral placeholder emblem and note it in your report.
- Two expressive eyes on the front, thin stick arms with simple hands, thin stick legs with small shoes. **No human body, head, hair or clothes.**
- Premium, realistic materials: glazed ceramic, anodised metal, cut gem or similar. One clear material per provider. Vivid, clean colours, brighter than anything in the office.
- About 1.1 m tall, origin on the floor between the feet, at most 3,000 triangles for a complete agent, body and rig together (owner, 2026-12-28; was 15,000).
- Body, eyes and limbs are separate parts on one shared skeleton in `agent_rig.glb`, so all bodies use the same animations.
- Anchor points: `label_anchor` above the head, `ring_anchor` on the floor, `hand_l`, `hand_r`.
- Separate material slot `rim`, so the app can control the edge light.

Animation clips, exact names, 30 fps, walking in place, loops seamless:

| Clip | Shows |
|---|---|
| `walk` | cheerful walk on stick legs |
| `sit_down`, `stand_up` | transitions, not looped |
| `sit_idle` | relaxed on a sofa, looking around |
| `think` | body turns slowly |
| `read` | seated, leaning to the screen |
| `write` | seated, steady typing |
| `code` | seated, fast typing |
| `run_wait` | seated, tapping fingers |
| `meeting_listen` | seated, looking at the speaker, small nods |
| `assign_talk` | standing at the screen, pointing and explaining |
| `report_walk` | walking with a sheet of paper |
| `report_talk` | standing, explaining with a small bounce |
| `wait_user` | one arm raised, light bounce |
| `wave_bye` | short wave before going home, not looped |
| `drink_tea` | holding a tulip-shaped tea glass |
| `done_jump` | short happy jump, not looped |
| `error_slump` | body slumps |

## B5. Architecture kit

Modular parts the app can combine into about 10 different floor plans, and that let a room grow one step at a time.

- All parts snap to a 0.5 m step. Wall height 3.6 m, real thickness, with skirting boards.
- Wall materials: brick, plaster, concrete, wood panelling, painted. Straight, corner, end, window and door pieces for each.
- Tall windows in several types, with sills deep enough for plants.
- Glass partitions with dark or wooden frames, glass doors.
- Floors: wood planks, herringbone, polished concrete, carpet, tiles.
- At least three staircases in different shapes.
- Simple surroundings for outside the windows: city blocks, garden, waterside.

## B6. Furniture: about 10 styles

For example *(change freely)*: industrial loft, warm Scandinavian, mid-century, modern white, dark executive, rustic wood, colourful studio, Japanese minimal, retro seventies, soft rounded.

Each style contains: `desk`, `desk_lead` (larger), `office_chair`, `meeting_table`, `meeting_chair`, `sofa`, `armchair`, `coffee_table`, `bookshelf`, `cabinet`, `floor_lamp`, `desk_lamp`, `side_table`. Make **2 or 3 small variations** of each piece.

- **Desks are big**: at least 1.8 × 0.9 m, with room for real clutter.
- Colours come from a few named material slots (`primary`, `secondary`, `accent`), so the app can apply any palette.
- Mark where an agent sits (`seat_anchor`), where hands type (`keyboard_anchor`) and where small items can stand (`surface_*`).
- Monitors have a separate face named `screen` for live content.

## B7. Decor

A large pool, so offices do not repeat. Aim for 80 or more pieces: many plants with real leaves, rugs, framed abstract art, clocks, whiteboards, pin boards, books, boxes, bags, mugs, papers, headphones, cables, bins, umbrella stand, printer, server rack, arcade machine, guitar, robot vacuum, ceiling and pendant lights, wall lights, a neon sign, shelves, cushions, poufs.

**Tea kitchen (çay ocağı):** counter, double teapot on a stove, tray, tulip-shaped glasses with saucers, sugar bowl, sink, small fridge, stools, tiled wall.

**Icons in `fx/`:** question mark, exclamation mark, thought bubble, spinner, check mark, sheet of paper.

Everything is original: no real brand names, no known characters, no copied artworks.

## B8. Quality and speed

- Realistic materials: base colour, normal, roughness, metalness, ambient occlusion. Use displacement in Blender, then bake it into normal maps so the web models stay light.
- Bevel edges. No perfectly sharp corners, no flat plastic look. Add slight wear and colour variation.
- Parts do not need extreme detail, because the camera is always at the same distance. **Variety matters more than tiny detail.**
- Guide values: small decor under 2,000 triangles, furniture under 8,000, large plants under 10,000. Textures 1K, 2K only for large surfaces, shared between models where possible.
- Compress for the web (Meshopt or Draco, KTX2 or WebP), and check that every file still loads.
- 1 unit = 1 metre, Y up in the exported files, origin at the floor centre, no cameras or lights in the exports.

## B9. Order and checks

1. Agent bodies with the rig and three clips, one brick wall set, one full furniture style, 15 decor pieces. Build a small test office from them and render it from the isometric angle. Compare it with the reference image, fix the differences, then push. **Wait for the lead agent's OK before you continue.**
2. The remaining clips and architecture.
3. The remaining furniture styles.
4. The remaining decor and the tea kitchen.
5. Final previews: one sheet per group, plus three complete test offices with different styles, one of them with two floors.

Before every push, open your renders and look at them. Check for floating or overlapping parts, wrong scale, stretched textures, dull agents and missing anchors. Run a script that loads every `.glb` and checks names, sizes, clips and triangle counts against `manifest.json`.

Finish with a short report: what is done, file sizes, anything missing, anything you could not check.

=== PART B END ===
