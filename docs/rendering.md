# Rendering: draw the office once, the agents every frame

The camera angle never changes, so the office is a picture with depth. This is the base of the real scene (decision of 2026-12-28).

1. **Static layer**, drawn only when needed into an offscreen target with colour **and depth**: architecture, furniture, decor, surroundings, with full lighting, shadows and ambient occlusion. It covers the view plus a margin.
2. **Every frame:** copy the static colour and depth to the screen, then draw the live layer with normal depth testing, so an agent behind a desk is really behind it: agents, mascots, cat, monitor screens and lamps that change, contact shadows, glow rings.
3. **After that, every frame:** see-through things that can be in front of an agent (glass partitions), particles, light bloom.

The static layer is redrawn when: the office changes (new desk, room, floor), the light changes (every few minutes), a pan leaves the margin, or a zoom has settled (during the zoom the old picture is scaled), the window is resized, or a model finishes loading.

Rules:

- Repeated models are instanced, and static geometry is merged by material.
- Agents get a soft contact shadow; real agent shadows on the static layer only at High.
- Nothing is drawn when nothing moves and when the tab is hidden. 30 FPS is enough when nobody walks.
- Agents at home are not drawn at all.
- The cost of a frame depends on the number of agents, not on the size of the office.
- Target: 60 FPS with 30 agents on an Intel Iris Xe at Medium.
