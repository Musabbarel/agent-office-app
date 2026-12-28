# Agent Office models: build and use

## Build

```
python3.13 -m pip install -r requirements.txt     # Blender as a Python module, CPU only
npm install
python textures.py          # assets/textures
python build_all.py         # assets/models/**/*.glb + manifest.json
CHROMIUM=/path/to/chrome node check.mjs           # manifest, limits, anchors, loops, three.js load
python test_office.py ../../previews/test_office_step1.png 2000 64
```

`preview.py <module> out.png [name filter]` renders a contact sheet while modelling.
`build/` holds uncompressed copies for Blender and can be deleted.

## Use in three.js

- `GLTFLoader` needs `setMeshoptDecoder(MeshoptDecoder)`.
- The `.glb` files share the images in `assets/textures` through relative links. Keep both folders side by side, and
  serve them from the same place. A single `.glb` dropped into a viewer shows plain colours or an error.
- three.js makes repeated node names unique (`seat_anchor`, `seat_anchor_1`). The name from the brief is always in
  `node.userData.name`; compare with that when you look for anchors and `screen`.
- Colours: set `material.color` of the slots `primary`, `secondary`, `accent`. Their textures are neutral.
- Agents: load `agents/agent_rig.glb`, then `rig.getObjectByName('body').attach(bodyScene)` while the rig is in its rest
  pose. Clone rigs with `SkeletonUtils.clone`. `rim` is a material slot of the body.
- Seated clips are made for a seat 0.46 m high. Put the agent at `seat_anchor` and lower it by 0.46 m.
- `walk` stays in place; move the agent at 0.53 m/s so that the feet do not slide.
- Walls: chain `brick_straight_a`, `_b`, `_c`, `_a` ... `loft_grid_a` goes on the `window_anchor` of `brick_window_a`.
  The corner replaces the first 0.5 m of both walls. Door leaves are separate nodes named `door`, hinged at their origin.
- `pothos_a` hangs over the edge of a shelf: place it within 0.13 m of the front edge.

## Added after step 1

Animation clips (all in `agents/agent_rig.glb`; `seconds` and `loop` are in `manifest.json`):

| Posture | Clips |
|---|---|
| Standing, origin on the floor | `walk`, `think`, `assign_talk`, `report_walk`, `report_talk`, `wait_user`, `wave_bye`, `drink_tea`, `done_jump`, `error_slump` |
| Seated, agent origin = `seat_anchor` - 0.46 m | `sit_idle`, `read`, `write`, `code`, `run_wait`, `meeting_listen` |
| Transition, agent origin = `seat_anchor` - 0.46 m | `sit_down` starts standing 0.45 m in front of the seat and ends seated; `stand_up` is the reverse |

- `read`, `write`, `code` and `run_wait` fit a desk 0.75 m high with the agent at the desk's `seat_anchor`.
- `assign_talk` points past the agent's right side (its -X) at a screen on the wall behind it.
- `report_walk` moves at the same 0.53 m/s as `walk`. `report_walk` and `report_talk` hold a sheet, `drink_tea` a glass:
  attach `fx/paper_a` or `tea_kitchen/tea_glass_a` to `hand_r`.
- Cross-fade between clips with about 0.2 s.
- Every model has at most three materials. Small parts share `paint`, `metalwork` and `woodwork`, which take their
  colours from the vertices.

## Light agents

A complete agent has at most 3,000 triangles (`body_*` up to 2,000, `agent_rig` up to 1,000) and four draw calls:
`body` and `rim` on the body, `limb` and `eye` on the rig. The colours of hands, shoes, legs, pupils and glints are vertex
colours on `limb` and `eye`, so keep `material.vertexColors` on. `body_anthropic` and `body_openai` carry the dense
surface in a 512 px normal map (`textures/body_<name>_normal.webp`), baked by `agents.py` from the same height field
that the light mesh is made from. Skeleton, clips, anchors, names, sizes and the `rim` slot are unchanged.

## More architecture

- Walls: `brick`, `plaster`, `concrete`, `wood_panel` and `painted` have the same parts and sizes. Brick chains three
  straight pieces (`a`, `b`, `c`), the others chain two (`a`, `b`, `a` ...).
- `loft_grid_a`, `tall_plain_a` and `arched_a` all fit the `window_anchor` of every `*_window_a` wall.
- `dark_*` and `wood_*` glass parts are interchangeable. Panels are 0.5 m wide, doors 1 m.
- Stairs rise 3.7 m, from floor to floor. `path_1`, `path_2` ... are the walking line from the bottom to the top.
- Surroundings (`city_a`, `garden_a`, `waterside_a`): origin = centre of the office at floor level. The middle is free for
  an office of about 24 x 21 m.
- `fx/spinner_a`: turn the node `ring` around its Z axis. fx icons have no fixed place; hang them on `label_anchor`.
- `decor/leisure/office_cat_a`: `cat_walk` stays in place, move it at 0.36 m/s. `cat_sit` and `cat_sleep` loop,
  `cat_stretch` plays once and ends standing. The coat is the slot `primary`.
- Test offices: `python test_offices.py garden|waterside|city out.png 1600 24` (Scandinavian, colourful studio, dark
  executive on two floors). The railing, posts and slab edge of the upper floor are drawn by that script only.
- `agents/body_opencode` and `agents/body_cursor` work like the other bodies: attach to `body` of the rig, slots `body` and
  `rim`, normal maps `textures/body_opencode_normal.webp` and `textures/body_cursor_normal.webp`.
