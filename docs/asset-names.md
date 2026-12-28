# Asset names

The contract between the 3D models and the app. Until a model exists, the app draws a grey box of the same name and size.

- **Name** of a model = its path in `assets/models/manifest.json`: `<group>/<piece>_<variation>`, lowercase, words joined by `_`, variations `a`, `b`, `c`. Examples: `furniture/industrial_loft/desk_a`, `decor/plants/monstera_b`, `architecture/walls/brick_window_a`.
- One `.glb` may hold several models. Each model is then a top-level node whose name is the last part of its name (`desk_a`). Furniture: one file per style, `assets/models/furniture/<style>/<style>.glb`.
- **Units:** 1 unit = 1 metre, Y up, origin at the floor centre. The front of a model faces +Z. For a desk, the front is the side where the agent sits. Wall items: origin at the centre of the back, back against the wall at Z = 0. Desk, shelf and sill items: origin at the centre of the underside.

## Furniture styles

`industrial_loft`, `scandinavian`, `mid_century`, `modern_white`, `dark_executive`, `rustic_wood`, `colourful_studio`, `japanese_minimal`, `retro_seventies`, `soft_rounded`

## Furniture pieces (each style, variations `a` and `b`, optionally `c`)

`desk`, `desk_lead`, `office_chair`, `meeting_table`, `meeting_chair`, `sofa`, `armchair`, `coffee_table`, `bookshelf`, `cabinet`, `floor_lamp`, `desk_lamp`, `side_table`

## Architecture

- `architecture/walls/<material>_<part>_a`: material `brick`, `plaster`, `concrete`, `wood_panel`, `painted`; part `straight` (1 step of 0.5 m), `corner`, `end`, `window`, `door`
- `architecture/windows/<type>_a`: `loft_grid`, `tall_plain`, `arched`
- `architecture/glass/<frame>_<part>_a`: frame `dark`, `wood`; part `panel` (0.5 m), `corner`, `door`
- `architecture/floors/<material>_a`: `wood_planks`, `herringbone`, `polished_concrete`, `carpet`, `tiles`
- `architecture/stairs/<shape>_a`: `straight`, `l_shape`, `spiral`
- `architecture/surroundings/<type>_a`: `city`, `garden`, `waterside`

## Decor groups

`decor/plants`, `decor/rugs`, `decor/wall_art`, `decor/clocks`, `decor/boards`, `decor/books`, `decor/boxes_bags`, `decor/desk_items`, `decor/bins`, `decor/machines`, `decor/lights`, `decor/shelves`, `decor/soft`, `decor/leisure`

Piece names inside a group are free; `manifest.json` is the source of truth.

## Tea kitchen (`tea_kitchen/<piece>_a`)

`counter`, `teapot_stove`, `tray`, `tea_glass`, `sugar_bowl`, `sink`, `fridge`, `stool`, `tiled_wall`

## Icons (`fx/<icon>_a`)

`question`, `exclamation`, `thought`, `spinner`, `check`, `paper`

## `manifest.json`

```json
{
  "version": 1,
  "models": [
    {
      "name": "furniture/industrial_loft/desk_a",
      "file": "furniture/industrial_loft/industrial_loft.glb",
      "node": "desk_a",
      "type": "desk",
      "style": "industrial_loft",
      "variation": "a",
      "size": [1.8, 0.75, 0.9],
      "triangles": 4200,
      "placement": ["floor"],
      "anchors": ["seat_anchor", "keyboard_anchor", "surface_1", "surface_2"]
    }
  ]
}
```

`size` is width (X), height (Y), depth (Z) in metres. `style` is `null` when a model belongs to no style. `placement` uses `floor`, `wall`, `desk`, `shelf`, `window_sill`, `ceiling`. Anchors are named empty nodes under the model.
