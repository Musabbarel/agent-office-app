# Logo marks (symbol only)

Retrieved 2026-12-27. Symbol marks only, no wordmarks. Used as extruded 3D bodies in a local app.

| File | Mark | Source URL | Change made | Brand guidelines |
|---|---|---|---|---|
| `anthropic.svg` | Claude spark (Clay `#D97757`) | Anthropic press kit, https://www.anthropic.com/press-kit . Zip https://assets.claude.com/ae59ca4ca194dac9c9dc3bc78c5829468cb0e8af.zip , file `Claude logos/3 Claude Spark/SVG/Claude Spark - Clay.svg` | None. Vendor file used as is (viewBox `0 0 94 94`, one path). | https://www.anthropic.com/press-kit (no separate guideline page found) |
| `openai.svg` | OpenAI blossom, black | OpenAI brand page, https://openai.com/brand/ . Zip https://assets.ctfassets.net/kftzwdyauwt9/1HZOG40P2AQ264b9J2jklX/c16adce3ceff2f2c98669a1c5e100dd9/OpenAI-logos.zip , file `OpenAI-logos/SVGs/OAI_OpenAI-Blossom_Black.svg` | Removed `width`/`height` 716. Changed `viewBox` from `0 0 716 716` to `183.6 183.6 348.5 348.5` (tight crop to the path bounds). Added `width`/`height` 348.5. Path data untouched. | https://openai.com/brand/ (usage terms at https://openai.com/brand/#usage-terms) |
| `google.svg` | Gemini sparkle | Simple Icons `googlegemini.svg`, v16.42.0, https://cdn.jsdelivr.net/npm/simple-icons@16.42.0/icons/googlegemini.svg . Fill colour taken from the official Gemini sparkle, https://www.gstatic.com/lamda/images/gemini_sparkle_aurora_33f86dc0c0257da337c63.svg (`stop-color="#3186ff"`), which itself embeds a raster and was not used as a source. | Removed `<title>`. Added `width`/`height` 24 and `fill="#3186FF"` on the root `<svg>`. Path data untouched. Solid fill replaces the official gradient. | https://about.google/brand-resource-center/ |
| `opencode.svg` | OpenCode frame | Simple Icons `opencode.svg`, v16.42.0, https://cdn.jsdelivr.net/npm/simple-icons@16.42.0/icons/opencode.svg | Added `width`/`height` 24, removed `role`. Path data untouched. | https://opencode.ai (no separate guideline page found) |
| `cursor.svg` | Cursor cube | Simple Icons `cursor.svg`, v16.42.0, https://cdn.jsdelivr.net/npm/simple-icons@16.42.0/icons/cursor.svg | Added `width`/`height` 24, removed `role`. Path data untouched. | https://cursor.com/brand |

## Checks

- Each file: one or more plain `<path>` elements, `viewBox` present, transparent background, no `<script>`, `<foreignObject>`, `<image>`, `href`, event attributes or entities.
- Rendered to PNG with rsvg-convert and inspected visually. Claude spark: orange starburst. OpenAI: black blossom. Gemini: blue four-point star.

## Notes

- Claude spark: the official Anthropic file is a single flat path, so it fits the extrusion pipeline directly.
- Gemini: the official mark uses a gradient. The solid `#3186FF` is a simplification, which the project accepts.
- OpenAI: the official black version is used. Colour for a dark background is left to the app.
- Not tested: import into Three.js SVGLoader and Blender. Only the rendering check was done.

## Trademarks

Claude, Anthropic, OpenAI, ChatGPT, Gemini, Google, OpenCode and Cursor are trademarks of their respective owners. These logos are trademarks of their owners. They are used only to show which provider an agent belongs to; the marks carry no endorsement or affiliation.
