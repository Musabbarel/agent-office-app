// Verifies a saved office against the placement rules. Used by tools/check-offices.ts and the tests. Pure.
import { pieceOf } from './catalog.ts';
import * as C from './config.ts';
import {
  boxOfItem, boxOfRect, canHide, doorBox, extent, hides, inRect, isRug, isSolid, offset, overlaps, pointInRect,
  spansCross, surfaceOf, wallsOf, windowsOf, type Span,
} from './geometry.ts';
import { navOf } from './nav.ts';
import { officeSchema, type Item, type Office } from './schema.ts';

export function problemsIn(office: Office): string[] {
  const problems: string[] = [];
  const parsed = officeSchema.safeParse(office);
  if (!parsed.success) problems.push(`schema: ${parsed.error.message}`);

  office.floors.forEach((floor, level) => {
    const say = (text: string): void => void problems.push(`floor ${level}: ${text}`);
    const label = (i: Item): string => `${i.name}#${i.id}`;
    const zones = new Map(floor.zones.map((z) => [z.id, z]));
    const byId = new Map(floor.items.map((i) => [i.id, i]));

    for (const a of floor.zones) {
      for (const b of floor.zones) {
        if (a.id < b.id && overlaps(boxOfRect(a.rect), boxOfRect(b.rect))) say(`zones ${a.id} and ${b.id} overlap`);
      }
    }

    const solids = floor.items.filter(isSolid);
    for (let i = 0; i < solids.length; i++) {
      for (let j = i + 1; j < solids.length; j++) {
        if (overlaps(boxOfItem(solids[i]!), boxOfItem(solids[j]!), 0.03)) say(`overlap ${label(solids[i]!)} ${label(solids[j]!)}`);
      }
    }
    const rugs = floor.items.filter(isRug);
    rugs.forEach((a, i) => rugs.slice(i + 1).forEach((b) => {
      if (overlaps(boxOfItem(a), boxOfItem(b), 0.03)) say(`rugs overlap ${label(a)} ${label(b)}`);
    }));

    for (const item of floor.items) {
      const zone = zones.get(item.zone);
      if (!zone) say(`${label(item)} has no zone`);
      else if (!item.parent && !inRect(zone.rect, boxOfItem(item), 0.02)) say(`${label(item)} out of bounds of ${zone.id}`);
      if (pieceOf(item.name) === 'desk' && (item.size[0] < 1.8 || item.size[2] < 0.9)) say(`${label(item)} is too small`);
    }

    // Small things rest on a parent.
    const surface = floor.items.filter((i) => i.parent && i.y > 0);
    for (const item of surface) {
      const parent = byId.get(item.parent!);
      if (!parent) { say(`${label(item)} floats: no parent`); continue; }
      const top = surfaceOf(parent);
      // Glasses stand on the tray.
      if (item.y < top - 0.01 || item.y > top + 0.06) say(`${label(item)} floats above ${label(parent)}`);
      if (!inRect({ x: parent.x - extent(boxOfItem(parent))[0], z: parent.z - extent(boxOfItem(parent))[1], w: extent(boxOfItem(parent))[0] * 2, d: extent(boxOfItem(parent))[1] * 2 }, boxOfItem(item), 0.06)) say(`${label(item)} hangs off ${label(parent)}`);
    }
    surface.forEach((a, i) => surface.slice(i + 1).forEach((b) => {
      // The tray carries the tea glasses.
      if (a.parent === b.parent && pieceOf(a.name) !== 'tray' && pieceOf(b.name) !== 'tray' && overlaps(boxOfItem(a), boxOfItem(b), 0.02)) {
        say(`overlap on surface ${label(a)} ${label(b)}`);
      }
    }));

    // Wall items.
    const walls = wallsOf(floor).filter((w) => w.kind === 'full');
    const windows = windowsOf(floor);
    const span = (i: Item): Span => {
      const c = i.wall === 'n' ? i.x : i.z;
      return { side: i.wall!, from: c - i.size[0] / 2, to: c + i.size[0] / 2 };
    };
    const hung = floor.items.filter((i) => i.wall && !i.parent);
    for (const item of hung) {
      const s = span(item);
      if (!walls.some((w) => w.side === s.side && s.from >= (s.side === 'n' ? w.x1 : w.z1) - 0.01 && s.to <= (s.side === 'n' ? w.x2 : w.z2) + 0.01)) {
        say(`${label(item)} is not on a wall`);
      }
      if (item.y + item.size[1] > C.WALL_HEIGHT) say(`${label(item)} is above the wall`);
      const sill = item.y === C.WINDOW.sill && windows.some((w) => w.side === s.side && s.from >= w.from - 0.01 && s.to <= w.to + 0.01);
      if (!sill && pieceOf(item.name) !== 'tiled_wall' && windows.some((w) => spansCross(w, s))) say(`${label(item)} covers a window`);
      const e = floor.entrance;
      if (e && e.side === s.side && spansCross(s, { side: s.side, from: e.at - C.DOOR_WIDTH / 2, to: e.at + C.DOOR_WIDTH / 2 })) say(`${label(item)} blocks the entrance`);
    }
    const heights = (i: Item): [number, number] => [i.y, i.y + i.size[1]];
    hung.forEach((a, i) => hung.slice(i + 1).forEach((b) => {
      if (spansCross(span(a), span(b)) && heights(a)[0] < heights(b)[1] - 0.01 && heights(b)[0] < heights(a)[1] - 0.01) say(`wall items overlap ${label(a)} ${label(b)}`);
    }));
    for (const item of solids) {
      for (const other of hung) {
        const c = other.wall === 'n' ? item.z - extent(boxOfItem(item))[1] : item.x - extent(boxOfItem(item))[0];
        const along = other.wall === 'n' ? [item.x, extent(boxOfItem(item))[0]] : [item.z, extent(boxOfItem(item))[1]];
        if (c < 0.3 && item.size[1] > other.y + 0.01 && pieceOf(item.name) !== 'counter' && pieceOf(item.name) !== 'sink'
          && spansCross(span(other), { side: other.wall!, from: along[0]! - along[1]!, to: along[0]! + along[1]! })) {
          say(`${label(item)} stands in front of ${label(other)}`);
        }
      }
    }

    // Doors, stairs.
    const doors = floor.zones.filter((z) => z.door).map((z) => ({ name: `door of ${z.id}`, box: doorBox(z.rect, z.door!) }));
    if (floor.entrance) {
      const e = floor.entrance;
      doors.push({ name: 'entrance', box: e.side === 'n' ? { x: e.at, z: 0.5, w: C.DOOR_WIDTH, d: 1, rot: 0 } : { x: 0.5, z: e.at, w: 1, d: C.DOOR_WIDTH, rot: 0 } });
    }
    for (const item of solids) {
      for (const door of doors) if (overlaps(boxOfItem(item), door.box, 0.03)) say(`${label(item)} blocks the ${door.name}`);
      if (!item.name.startsWith('architecture/stairs/') && overlaps(boxOfItem(item), boxOfRect(floor.stairs), 0.03)) say(`${label(item)} is on the stairs spot`);
    }
    if (office.floors.length > 1 && !floor.items.some((i) => i.name.startsWith('architecture/stairs/'))) say('no stairs');

    // Named targets: reachable and visible.
    const { targets } = navOf(floor);
    for (const [name, target] of Object.entries(targets)) {
      if (!target.approach) say(`unreachable ${name} (${target.zone})`);
    }
    const desks = floor.items.filter((i) => ['desk', 'desk_lead'].includes(pieceOf(i.name)));
    for (const desk of desks) if (!targets[`desk:${desk.id}`]) say(`${label(desk)} has no seat`);
    for (const zone of floor.zones) if (zone.door && !targets[`door:${zone.id}`]) say(`door of ${zone.id} missing`);
    if (level === 0 && !targets.entrance) say('no entrance target');
    if (office.floors.length > 1 && !targets.stairs) say('no stairs target');
    if (level === 0 && !targets.presenter) say('no presenter spot');
    if (level === 0 && !Object.keys(targets).some((n) => n.startsWith('meeting:'))) say('no meeting seats');
    if (!Object.keys(targets).some((n) => /^(lounge|tea)(_stand)?:/.test(n))) say('no break spots');

    const tall = solids.filter((i) => canHide(i.name, i.size[1]));
    for (const [name, target] of Object.entries(targets)) {
      if (!['desk', 'meeting', 'lounge', 'tea'].includes(target.kind)) continue;
      for (const item of tall) {
        if (hides(boxOfItem(item), item.size[1], target.x, target.z)) say(`${label(item)} hides ${name}`);
      }
    }
    // Planned desks must stay visible too, or a later step would put an agent behind something.
    for (const zone of floor.zones) {
      for (const slot of zone.plan ?? []) {
        const [x, z] = offset(slot, 0, 0.8);
        if (tall.some((item) => item.zone !== zone.id && hides(boxOfItem(item), item.size[1], x, z))) say(`planned desk in ${zone.id} is hidden`);
        const inZone = pointInRect({ ...zone.rect, w: zone.rect.w + 20, d: zone.rect.d + 20 }, x, z);
        if (!inZone) say(`planned desk of ${zone.id} lies outside it`);
      }
    }
  });

  const taken = new Set<string>();
  for (const [agent, seat] of Object.entries(office.seats)) {
    const floor = office.floors[seat.floor];
    if (!floor) problems.push(`seat of ${agent}: no floor ${seat.floor}`);
    if (seat.desk === undefined) continue;
    if (!floor?.items.some((i) => i.id === seat.desk && i.zone === seat.zone)) problems.push(`seat of ${agent}: no desk`);
    if (taken.has(seat.desk)) problems.push(`desk ${seat.desk} has two owners`);
    taken.add(seat.desk);
  }
  return problems;
}

/** Items of `before` that moved, changed or vanished in `after`. Growth must return none. */
export function movedIn(before: Office, after: Office): string[] {
  const moved: string[] = [];
  before.floors.forEach((floor, level) => {
    const now = new Map(after.floors[level]?.items.map((i) => [i.id, JSON.stringify(i)]));
    for (const item of floor.items) {
      if (now.get(item.id) !== JSON.stringify(item)) moved.push(`floor ${level}: ${item.name}#${item.id} moved or vanished`);
    }
  });
  return moved;
}
