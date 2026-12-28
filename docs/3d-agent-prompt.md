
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

