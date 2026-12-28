// Turns (seed, layout, style, palette) into an office. Pure and deterministic.
import { DEFAULT_CATALOG, styleIsReal, type Catalog } from './catalog.ts';
import * as C from './config.ts';
import {
  add, carpet, choose, clutterDesk, decorateWalls, deskBoxes, furnishRest, mount, occluders, onTop, pick, place,
  placeAt, plannedDesk, rng, rug, unseal, variants, zoneGrid, type Context, type Random,
} from './decor.ts';
import {
  doorBox, extent, hides, inRect, overlaps, pointInRect, round, wallsOf, trophyWall, TROPHY_SHELF,
} from './geometry.ts';
import { ARRANGEMENTS, LAYOUTS, layoutById, type Candidate } from './layouts.ts';
import { flood, nearest } from './nav.ts';
import { addRacks } from './racks.ts';
import { OFFICE_VERSION, type Floor, type Item, type Office, type Slot, type Wing, type Zone } from './schema.ts';

export interface Choice {
  seed: number;
  /** Left out: decided by the seed. */
  layout?: string;
  style?: string;
  palette?: string;
}

export function generateOffice(choice: Choice, catalog: Catalog = DEFAULT_CATALOG): Office {
  const seed = choice.seed | 0;
  const random = rng(seed, 'office');
  const drawn = [pick(random, LAYOUTS).id, pick(random, C.STYLES), pick(random, C.PALETTES).id] as const;
  const layout = layoutById(choice.layout ?? drawn[0]);
  const style = choice.style ?? drawn[1];
  const palette = choice.palette ?? drawn[2];
  const materials = C.STYLE_THEME[style as keyof typeof C.STYLE_THEME];
  if (!materials) throw new Error(`Unknown style "${style}"`);
  if (!C.PALETTES.some((p) => p.id === palette)) throw new Error(`Unknown palette "${palette}"`);

  const theme = rng(seed, 'theme');
  const office: Office = {
    version: OFFICE_VERSION,
    seed,
    layout: layout.id,
    style,
    palette,
    ...(styleIsReal(catalog, style) ? {} : { provisional: true as const }),
    theme: {
      wallMaterial: pick(theme, materials.walls),
      floorMaterial: pick(theme, materials.floors),
      windowType: pick(theme, materials.windows),
      timeOfDay: pick(theme, C.TIMES_OF_DAY),
      surroundings: layout.surroundings,
      stairsShape: pick(theme, C.STAIR_SHAPES),
    },
    camera: structuredClone(C.CAMERA),
    stage: 0,
    nextId: 1,
    floors: [],
    seats: {},
  };
  buildFloor(office, catalog);
  if (layout.storeys === 2) buildFloor(office, catalog);
  for (const floor of office.floors) unseal(floor, 0);
  return office;
}

/** The plan of the upper floor: another layout's, so the two floors are never copies. */
export const upperPlan = (office: { seed: number; layout: string }): string => {
  const own = LAYOUTS.findIndex((l) => l.id === office.layout);
  const step = 1 + Math.floor(rng(office.seed, 'upper')() * (LAYOUTS.length - 1));
  return LAYOUTS[(own + step) % LAYOUTS.length]!.id;
};

/** Adds the ground floor, or the upper floor once the first exists. */
export function buildFloor(office: Office, catalog: Catalog): Floor {
  const level = office.floors.length;
  const layout = layoutById(level === 0 ? office.layout : upperPlan(office));
  const [sx, sz, sw, sd] = layout.stairs;
  const arrangement = ARRANGEMENTS[layout.arrangement];
  const limits = C.LIMITS[layout.id]!;
  const floor: Floor = {
    level,
    plan: layout.id,
    arrangement: layout.arrangement,
    zones: layout.zones.map(([kind, x, z, w, d, side, at], i): Zone => {
      // Upstairs the lead's office is the tea kitchen and the lounge a library.
      const actual = level === 0 ? kind : kind === 'lead' ? 'tea' : kind === 'lounge' ? 'library' : kind;
      return {
        id: `z${level}_${i}_${actual}`,
        kind: actual,
        rect: { x, z, w, d },
        ...(side && actual !== 'tea' ? { door: { side, at: at! } } : {}),
      };
    }),
    wings: layout.wings.map((wing, i): Wing => ({
      axis: wing.axis,
      x: wing.x,
      z: wing.z,
      width: arrangement.width,
      depth: arrangement.depth,
      maxDepth: limits.maxDepth,
      maxRooms: limits.roomsPerWing[i]!,
    })),
    items: [],
    stairs: { x: sx, z: sz, w: sw, d: sd },
    ...(level === 0 ? { entrance: { ...layout.entrance } } : {}),
  };
  office.floors.push(floor);
  const ctx: Context = { office, floor, catalog };
  if (level > 0) addStairs(office, 0, catalog);
  if (level > 0) addStairs(office, level, catalog);
  // A runner marks the free stairs spot until the stairs arrive.
  else {
    const s = floor.stairs;
    const home = floor.zones.find((z) => pointInRect(z.rect, s.x + s.w / 2, s.z + s.d / 2))!;
    rug(ctx, home, s, rng(office.seed, 'stairs'), s.w < s.d ? 90 : 0);
  }

  const fixed = [...floor.zones];
  // Every wing's corridor is there from the start, so nothing in the fixed rooms is placed across it.
  floor.wings.forEach((_, i) => extendCorridor(floor, i, 1));
  for (const zone of fixed) FURNISH[zone.kind]?.(ctx, zone, rng(office.seed, `zone:${zone.id}`));
  // Before the loose decor, while the walls are still free.
  if (level === 0) addRacks(office, 3, catalog);
  for (const zone of fixed) furnishRest(ctx, zone, zone.rect, rng(office.seed, `rest:${zone.id}`));
  let built = 0;
  layout.wings.forEach((wing, i) => {
    for (let r = 0; r < wing.rooms; r++) if (addRoom(ctx, i)) built++;
  });
  if (!built) addRoom(ctx, 0);
  if (level === 0) hangTrophyShelf(ctx);
  decorateWalls(ctx);
  return floor;
}

/** Before the pictures, while there is a free stretch of wall to take. */
function hangTrophyShelf(ctx: Context): void {
  const spot = trophyWall(ctx.floor);
  const shelf = variants(ctx, 'trophy_shelf')[0];
  if (!spot || spot.hides.length || !shelf) return;
  const [x, z] = spot.side === 'n' ? [spot.at, 0.1] : [0.1, spot.at];
  mount(ctx, ctx.floor.zones.find((r) => pointInRect(r.rect, x, z))!, shelf, spot.side, spot.at, TROPHY_SHELF.y);
}

/** Fills the spot every floor has kept free. */
function addStairs(office: Office, level: number, catalog: Catalog): void {
  const floor = office.floors[level]!;
  if (floor.items.some((i) => i.name.startsWith('architecture/stairs/'))) return;
  const s = floor.stairs;
  const zone = floor.zones.find((z) => pointInRect(z.rect, s.x + s.w / 2, s.z + s.d / 2))!;
  const along = s.w > s.d;
  const name = `architecture/stairs/${office.theme.stairsShape}_a`;
  add({ office, floor, catalog }, zone, { name, size: [Math.min(s.w, s.d), C.WALL_HEIGHT, Math.max(s.w, s.d)], placement: ['floor'] },
    s.x + s.w / 2, s.z + s.d / 2, along ? 90 : 0);
}

// Fixed zones ----------------------------------------------------------------------------------

type Furnish = (ctx: Context, zone: Zone, random: Random) => void;
const model = (ctx: Context, random: Random, piece: string) => pick(random, variants(ctx, piece));

/** Positions along the two back-most sides of a zone, middle first. */
function alongBack(zone: Zone, width: number, depth: number): [number, number, number][] {
  const { x, z, w, d } = zone.rect;
  const spots: [number, number, number][] = [];
  for (const f of [0.5, 0.25, 0.75, 0.12, 0.88]) {
    spots.push([x + width / 2 + 0.1 + f * (w - width - 0.2), z + depth / 2 + 0.1, 0]);
    spots.push([x + depth / 2 + 0.1, z + width / 2 + 0.1 + f * (d - width - 0.2), 90]);
  }
  return spots;
}

/** The back wall a zone leans on, if it does. */
const backWall = (zone: Zone): 'n' | 'w' | null => (zone.rect.z === 0 ? 'n' : zone.rect.x === 0 ? 'w' : null);

const FURNISH: Partial<Record<Zone['kind'], Furnish>> = {
  hall: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    rug(ctx, zone, { x: x + 0.3, z: z + 0.3, w: w - 0.6, d: d - 0.6 }, random, w < d ? 90 : 0);
  },

  lead: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    const desk = model(ctx, random, 'desk_lead');
    const chair = model(ctx, random, 'office_chair');
    // The lead looks out over the desk towards the camera.
    for (const [dx, dz] of [[0, 0], [0.5, 0], [-0.5, 0], [0, 0.5], [0, -0.5]] as const) {
      const slot = { x: x + w / 2 + dx, z: z + d / 2 - 0.2 + dz, rot: 180 };
      const [deskBox, chairBox] = deskBoxes(slot, desk, chair);
      if (occluders(ctx.floor).some(([b, h]) => hides(b, h, chairBox.x, chairBox.z))) continue;
      const item = place(ctx, zone, desk, deskBox.x, deskBox.z, 180);
      if (!item) continue;
      add(ctx, zone, chair, chairBox.x, chairBox.z, 0, { parent: item.id });
      clutterDesk(ctx, item, random);
      break;
    }
    const visitor = model(ctx, random, 'armchair');
    placeAt(ctx, zone, visitor, [[x + 1.1, z + d - 1.4, 135], [x + w - 1.1, z + d - 1.4, 225]]);
    placeAt(ctx, zone, model(ctx, random, 'bookshelf'), alongBack(zone, 1.2, 0.4));
    placeAt(ctx, zone, model(ctx, random, 'cabinet'), alongBack(zone, 1, 0.45));
    rug(ctx, zone, { x: x + 0.5, z: z + 0.5, w: w - 1, d: d - 1 }, random);
  },

  meeting: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    const wall = backWall(zone)!;
    const screen = variants(ctx, 'task_screen')[0]!;
    mount(ctx, zone, screen, wall, round(wall === 'n' ? x + w / 2 : z + d / 2), 1.2);
    // The table runs away from the screen, so everyone sees it from the side.
    const north = wall === 'n';
    const length = north ? d : w;
    const tables = [...variants(ctx, 'meeting_table')].sort((a, b) => a.size[0] - b.size[0]);
    const table = length >= 6 ? tables.at(-1)! : tables[0]!;
    const middle = (north ? z : x) + length / 2 + 0.3;
    const cross = north ? x + w / 2 : z + d / 2;
    const at = (along: number, side: number): [number, number] => (north ? [cross + side, along] : [along, cross + side]);
    // Set first, so nothing is placed that would cut the lead off from the screen.
    zone.presenter = north ? [round(cross - 1.3), round(z + 0.8)] : [round(x + 0.8), round(cross + 1.3)];
    const tableItem = place(ctx, zone, table, ...at(middle, 0), north ? 90 : 0);
    if (!tableItem) return;
    const chair = model(ctx, random, 'meeting_chair');
    const [tableLength, , tableWidth] = table.size;
    const perSide = Math.floor(tableLength / 0.7);
    for (let i = 0; i < perSide; i++) {
      const along = middle - tableLength / 2 + ((i + 0.5) * tableLength) / perSide;
      for (const side of [-1, 1]) {
        const rot = north ? (side < 0 ? 90 : 270) : side < 0 ? 0 : 180;
        place(ctx, zone, chair, ...at(along, side * (tableWidth / 2 + chair.size[2] / 2 + 0.03)), rot);
      }
    }
    place(ctx, zone, chair, ...at(middle + tableLength / 2 + chair.size[2] / 2 + 0.03, 0), north ? 180 : 270);
    ['laptop', 'papers', 'mug', 'notebook'].forEach((piece, i) => {
      const thing = random() < 0.8 ? choose(ctx, random, [piece], 'desk') : null;
      // Alternate sides of the middle line, so neighbours never collide on a short table.
      if (thing) onTop(ctx, tableItem, thing, -tableLength / 2 + 0.35 + i * ((tableLength - 0.7) / 3), i % 2 ? 0.22 : -0.22);
    });
    rug(ctx, zone, { x: x + 0.4, z: z + 0.4, w: w - 0.8, d: d - 0.8 }, random, north ? 90 : 0);
  },

  lounge: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    const columns = Math.max(1, Math.floor(w / 4.6));
    const lines = Math.max(1, Math.floor(d / 3.6));
    for (let c = 0; c < columns; c++) {
      for (let l = 0; l < lines; l++) {
        const cx = x + ((c + 0.5) * w) / columns;
        const top = z + (l * d) / lines + (d / lines - 3) / 2;
        const sofa = model(ctx, random, 'sofa');
        // Every second group is a low table with poufs, so big lounges do not repeat themselves.
        if ((c + l) % 2 === 1) {
          const middle = top + 1.7;
          const low = model(ctx, random, 'coffee_table');
          const item = place(ctx, zone, low, cx, middle, 0);
          if (item) onTop(ctx, item, model(ctx, random, 'stack'), 0, 0);
          for (const [dx, dz] of [[-1.1, 0], [1.1, 0], [0, -1.1], [0, 1.1]] as const) {
            place(ctx, zone, model(ctx, random, 'pouf'), cx + dx, middle + dz, 0);
          }
          rug(ctx, zone, { x: cx - 1.6, z: middle - 1.6, w: 3.2, d: 3.2 }, random);
          continue;
        }
        // Sofas face the camera; the table and armchairs close the group.
        const placed = placeAt(ctx, zone, sofa, [[cx, top + 0.8, 0], [cx - 0.5, top + 0.8, 0], [cx + 0.5, top + 0.8, 0], [cx, top + 1.3, 0]]);
        const tableZ = (placed?.z ?? top + 0.8) + 1.25;
        const table = model(ctx, random, 'coffee_table');
        const item = place(ctx, zone, table, cx, tableZ, 0);
        if (item) {
          onTop(ctx, item, model(ctx, random, 'stack'), -0.2, 0);
          onTop(ctx, item, model(ctx, random, 'mug'), 0.2, 0.05);
        }
        place(ctx, zone, model(ctx, random, 'armchair'), cx - 1.6, tableZ, 90);
        place(ctx, zone, model(ctx, random, 'armchair'), cx + 1.6, tableZ, 270);
        rug(ctx, zone, { x: cx - 2, z: tableZ - 1.6, w: 4, d: 3.1 }, random);
      }
    }
    placeAt(ctx, zone, model(ctx, random, 'bookshelf'), alongBack(zone, 1.2, 0.4));
    placeAt(ctx, zone, model(ctx, random, 'floor_lamp'), alongBack(zone, 0.45, 0.45));
  },

  library: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    for (let i = 0; i < 4; i++) placeAt(ctx, zone, model(ctx, random, 'bookshelf'), alongBack(zone, 1.2, 0.4));
    for (let cx = x + 1.5; cx + 1.5 <= x + w; cx += 3) {
      const cz = z + d / 2;
      place(ctx, zone, model(ctx, random, 'armchair'), cx - 0.6, cz, 90);
      place(ctx, zone, model(ctx, random, 'armchair'), cx + 0.6, cz, 270);
      place(ctx, zone, model(ctx, random, 'side_table'), cx, cz - 0.8, 0);
      rug(ctx, zone, { x: cx - 1.3, z: cz - 1.2, w: 2.6, d: 2.4 }, random);
    }
  },

  court: (ctx, zone, random) => {
    const { x, z, w, d } = zone.rect;
    const cx = x + w / 2;
    const cz = z + d / 2;
    place(ctx, zone, model(ctx, random, 'armchair'), cx - 1, cz, 90);
    place(ctx, zone, model(ctx, random, 'armchair'), cx + 1, cz, 270);
    place(ctx, zone, model(ctx, random, 'coffee_table'), cx, cz, 0);
    rug(ctx, zone, { x: cx - 2, z: cz - 1.5, w: 4, d: 3 }, random);
  },

  tea: (ctx, zone, random) => {
    const { x, z, w } = zone.rect;
    const counter = model(ctx, random, 'counter');
    const spots: [number, number, number][] = [0.5, 0.35, 0.65, 0.2, 0.8].map((f) => [x + f * w, z + counter.size[2] / 2 + 0.15, 0]);
    const item = placeAt(ctx, zone, counter, spots);
    if (item) {
      onTop(ctx, item, model(ctx, random, 'teapot_stove'), -0.65, 0);
      onTop(ctx, item, model(ctx, random, 'tray'), 0.05, 0);
      for (const shift of [-0.08, 0.04, 0.16]) {
        const glass = model(ctx, random, 'tea_glass');
        const [gx, gz] = [item.x + shift, item.z];
        add(ctx, zone, glass, gx, gz, 0, { y: round(item.size[1] + 0.04), parent: item.id });
      }
      onTop(ctx, item, model(ctx, random, 'sugar_bowl'), 0.55, 0);
      // Hung before the fridge is placed, so the fridge keeps clear of it.
      if (zone.rect.z === 0) mount(ctx, zone, variants(ctx, 'tiled_wall')[0]!, 'n', item.x, 0.9);
      const stool = model(ctx, random, 'stool');
      for (const dx of [-0.65, 0, 0.65]) place(ctx, zone, stool, item.x + dx, item.z + 0.95, 180);
      placeAt(ctx, zone, model(ctx, random, 'sink'), [[item.x + 1.35, item.z, 0], [item.x - 1.35, item.z, 0]]);
      placeAt(ctx, zone, model(ctx, random, 'fridge'), [[item.x - 1.4, item.z, 0], [item.x + 2, item.z, 0], [x + 0.45, z + 0.45, 0]]);
    }
    const table = place(ctx, zone, model(ctx, random, 'side_table'), x + w / 2, z + zone.rect.d - 1.6, 0);
    if (table) {
      for (const dx of [-0.6, 0.6]) place(ctx, zone, model(ctx, random, 'stool'), table.x + dx, table.z, dx < 0 ? 90 : 270);
      onTop(ctx, table, model(ctx, random, 'tea_glass'), 0, 0);
    }
  },
};

// Team rooms -----------------------------------------------------------------------------------

/** Maps a point of a room's local frame (u along the corridor, v away from it) onto the floor. */
function toWorld(wing: Wing, index: number, c: Candidate): Slot {
  const across = C.CORRIDOR + c.v;
  const along = index * wing.width + c.u;
  return wing.axis === 's'
    ? { x: round(wing.x + along), z: round(wing.z + across), rot: round((c.rot + 360) % 360), depth: 0 }
    : { x: round(wing.x + across), z: round(wing.z + along), rot: round((450 - c.rot) % 360), depth: 0 };
}

export function roomRect(wing: Wing, index: number, depth: number): Zone['rect'] {
  return wing.axis === 's'
    ? { x: wing.x + index * wing.width, z: wing.z + C.CORRIDOR, w: wing.width, d: depth }
    : { x: wing.x + C.CORRIDOR, z: wing.z + index * wing.width, w: depth, d: wing.width };
}

/** Depth of a room rectangle of a wing (the direction it grows). */
export const roomDepth = (wing: Wing, zone: Zone): number => (wing.axis === 's' ? zone.rect.d : zone.rect.w);

/** Every desk the room can ever hold, in filling order, all reachable and visible. */
function planRoom(ctx: Context, zone: Zone, wing: Wing, random: Random): Slot[] {
  const arrangement = ARRANGEMENTS[ctx.floor.arrangement as keyof typeof ARRANGEMENTS];
  const index = zone.index!;
  const room = { ...zone, rect: roomRect(wing, index, wing.maxDepth) };
  const door = doorBox(room.rect, zone.door!);
  const others = ctx.floor.zones.filter((z) => z.id !== zone.id);
  let need = wing.depth;
  const slots: Slot[] = [];
  const solids: ReturnType<typeof plannedDesk>[] = [];
  const tall = occluders(ctx.floor);
  for (const candidate of arrangement.desks(wing.width, wing.maxDepth, random)) {
    const slot = toWorld(wing, index, candidate);
    const boxes = plannedDesk(ctx, slot);
    const [desk, chair, access] = boxes;
    if (!boxes.every((b) => inRect(room.rect, b, -0.02))) continue;
    if (boxes.some((b) => overlaps(b, door))) continue;
    if (solids.some(([d, c, a]) => overlaps(desk, d) || overlaps(desk, c) || overlaps(desk, a) || overlaps(chair, d)
      || overlaps(chair, c) || overlaps(chair, a) || overlaps(access, d) || overlaps(access, c))) continue;
    if (tall.some(([b, h]) => hides(b, h, chair.x, chair.z))) continue;
    const all = [...solids, boxes];
    // How deep the room must be to hold this desk.
    const far = round(0.1 + Math.max(...boxes.map((b) =>
      wing.axis === 's' ? b.z + extent(b)[1] - room.rect.z : b.x + extent(b)[0] - room.rect.x)));
    // Reachability is judged in the room as it will be when this desk arrives.
    const then = { ...room, rect: roomRect(wing, index, stepped(wing, Math.max(need, far))) };
    const rooms = { ...ctx.floor, zones: [...others, then] };
    const grid = zoneGrid(rooms, then, all.flatMap(([d, c]) => [d, c]), wallsOf(rooms));
    const reached = flood(grid, nearest(grid, grid.free, door.x, door.z, 1.2, then.rect));
    if (all.some(([, c, a]) => nearest(grid, reached, a.x, a.z, 0.45) < 0 && nearest(grid, reached, c.x, c.z, 0.9) < 0)) continue;
    solids.push(boxes);
    need = Math.max(need, far);
    slots.push({ ...slot, depth: far });
  }
  return slots;
}

const stepped = (wing: Wing, need: number): number =>
  Math.min(wing.maxDepth, wing.depth + C.GROWTH_STEP * Math.max(0, Math.ceil((need - wing.depth - 0.001) / C.GROWTH_STEP)));

/** Puts the next planned desk into a room, moving its wall outwards first if needed. */
export function addDesk(ctx: Context, zone: Zone): Item | null {
  const wing = ctx.floor.wings[zone.wing!]!;
  const used = ctx.floor.items.filter((i) => i.zone === zone.id && i.name.includes('/desk_') && !i.name.includes('desk_lamp') && !i.parent);
  const slot = zone.plan!.find((s) => !used.some((d) => Math.abs(d.x - s.x) < 0.3 && Math.abs(d.z - s.z) < 0.3));
  if (!slot) return null;
  const depth = stepped(wing, slot.depth);
  const old = roomDepth(wing, zone);
  if (depth > old) {
    zone.rect = roomRect(wing, zone.index!, depth);
    ctx.office.stage++;
    dressStrip(ctx, zone, wing, old, depth);
  }
  const random = rng(ctx.office.seed, `desk:${zone.id}:${used.length}`);
  const desk = model(ctx, random, 'desk');
  const chair = model(ctx, random, 'office_chair');
  const item = add(ctx, zone, desk, slot.x, slot.z, slot.rot);
  // The chair stands exactly where the plan checked it, whichever desk variation was drawn.
  const seat = plannedDesk(ctx, slot)[1];
  add(ctx, zone, chair, seat.x, seat.z, slot.rot + 180, { parent: item.id });
  clutterDesk(ctx, item, random);
  return item;
}

/** Decor for the newly gained part of a room, around the planned desks. */
function dressStrip(ctx: Context, zone: Zone, wing: Wing, from: number, to: number): void {
  const full = roomRect(wing, zone.index!, to);
  const strip = wing.axis === 's' ? { ...full, z: full.z + from, d: to - from } : { ...full, x: full.x + from, w: to - from };
  const random = rng(ctx.office.seed, `strip:${zone.id}:${to}`);
  carpet(ctx, zone, strip, random);
  furnishRest(ctx, zone, strip, random);
}

/** Creates or lengthens a wing's corridor to run past `rooms` rooms. */
function extendCorridor(floor: Floor, wingIndex: number, rooms: number): Zone {
  const wing = floor.wings[wingIndex]!;
  const id = `z${floor.level}_corridor_${wingIndex}`;
  const length = rooms * wing.width;
  const rect = wing.axis === 's'
    ? { x: wing.x, z: wing.z, w: length, d: C.CORRIDOR }
    : { x: wing.x, z: wing.z, w: C.CORRIDOR, d: length };
  let corridor = floor.zones.find((z) => z.id === id);
  if (corridor) corridor.rect = rect;
  else floor.zones.push((corridor = { id, kind: 'corridor', rect }));
  return corridor;
}

/** Builds the next room of a wing, with its first desks. */
export function addRoom(ctx: Context, wingIndex: number): Zone | null {
  const { floor, office } = ctx;
  const wing = floor.wings[wingIndex]!;
  const index = floor.zones.filter((z) => z.kind === 'team' && z.wing === wingIndex).length;
  if (index >= wing.maxRooms) return null;
  const arrangement = ARRANGEMENTS[floor.arrangement as keyof typeof ARRANGEMENTS];
  const zone: Zone = {
    id: `z${floor.level}_team_${wingIndex}_${index}`,
    kind: 'team',
    rect: roomRect(wing, index, wing.depth),
    team: null,
    wing: wingIndex,
    index,
    door: wing.axis === 's'
      ? { side: 'n', at: wing.x + index * wing.width + arrangement.door }
      : { side: 'w', at: wing.z + index * wing.width + arrangement.door },
  };
  const corridor = extendCorridor(floor, wingIndex, index + 1);
  floor.zones.push(zone);
  office.stage++;
  zone.plan = planRoom(ctx, zone, wing, rng(office.seed, `plan:${zone.id}`)).slice(0, C.ROOM_DESKS);
  const first = zone.plan.slice(0, C.DESKS_PER_ROOM);
  zone.rect = roomRect(wing, index, stepped(wing, Math.max(wing.depth, ...first.map((s) => s.depth))));
  const segment = wing.axis === 's'
    ? { x: wing.x + index * wing.width, z: wing.z, w: wing.width, d: C.CORRIDOR }
    : { x: wing.x, z: wing.z + index * wing.width, w: C.CORRIDOR, d: wing.width };
  for (let i = 0; i < first.length; i++) addDesk(ctx, zone);
  const random = rng(office.seed, `room:${zone.id}`);
  carpet(ctx, zone, zone.rect, random);
  furnishRest(ctx, zone, zone.rect, random);
  furnishRest(ctx, corridor, segment, random);
  return zone;
}

