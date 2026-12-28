// The server racks of the lobby (docs/extras.md 13). Pure. Each carries its number in `Item.rack`.
import { DEFAULT_CATALOG, type Catalog, type CatalogItem } from './catalog.ts';
import { place, type Context } from './decor.ts';
import { offset, round, wallsOf } from './geometry.ts';
import type { Item, Office, Side, Zone, ZoneKind } from './schema.ts';

export const RACK = 'decor/machines/server_rack_a';
export const FIRST_ROW = 3;
/** Between two racks; `place` wants a hair of room. */
const GAP = 0.05;

/** The lobby first, then the lead's office, then whatever else is left. */
const PLACES: ZoneKind[][] = [['hall', 'lounge'], ['lead'], ['court', 'tea', 'library', 'meeting']];
/** North and west walls first: a rack there shows the camera its front. */
const FACING: [Side, number][] = [['n', 0], ['w', 90], ['e', 270], ['s', 180]];

export const racksIn = (office: Office): Item[] =>
  office.floors.flatMap((f) => f.items.filter((i) => i.rack !== undefined)).sort((a, b) => a.rack! - b.rack!);

/** Places `count` racks side by side from (x, z), or none of them. */
function row(ctx: Context, zone: Zone, model: CatalogItem, x: number, z: number, rot: number, count: number, first: number): boolean {
  // A copy, so that a half-built row leaves no trace, not even in the walk grids kept per floor.
  const floor = { ...ctx.floor, items: [...ctx.floor.items] };
  const before = ctx.office.nextId;
  for (let i = 0; i < count; i++) {
    const at = offset({ x, z, rot }, i * (model.size[0] + GAP), 0);
    const item = place({ ...ctx, floor }, zone, model, round(at[0]), round(at[1]), rot);
    if (!item) {
      ctx.office.nextId = before;
      return false;
    }
    item.rack = first + i;
  }
  ctx.floor.items = floor.items;
  return true;
}

/** The first free spot along a wall of a suitable zone, on any floor. */
function newRow(office: Office, catalog: Catalog, model: CatalogItem, count: number, first: number): boolean {
  const [width, , depth] = model.size;
  const length = count * width + (count - 1) * GAP;
  // Without a wall only if no wall anywhere has room; in the middle of a zone only if no edge has either.
  for (const pass of ['wall', 'edge', 'open'] as const) {
    for (const kinds of PLACES) {
      for (const floor of office.floors) {
        const ctx: Context = { office, floor, catalog };
        const walls = wallsOf(floor);
        for (const [side, rot] of pass === 'open' ? FACING.slice(0, 1) : FACING) {
          for (const zone of floor.zones.filter((z) => kinds.includes(z.kind))) {
            const r = zone.rect;
            const along = side === 'n' || side === 's';
            const line = side === 'n' ? r.z : side === 's' ? r.z + r.d : side === 'w' ? r.x : r.x + r.w;
            const inward = side === 'n' || side === 'w' ? depth / 2 + 0.1 : -depth / 2 - 0.1;
            const [from, to] = along ? [r.x, r.x + r.w] : [r.z, r.z + r.d];
            for (let start = from + 0.1; start + length <= to - 0.1 + 0.001; start += 0.25) {
              // A neighbour's partition counts: its wall carries the neighbour's side.
              const covered = walls.some((w) => (w.side === 'n' || w.side === 's') === along && (along ? w.z1 : w.x1) === line
                && (along ? w.x1 : w.z1) <= start && (along ? w.x2 : w.z2) >= start + length);
              if (pass === 'wall' && !covered) continue;
              // The row grows towards the model's right: +x for rot 0, -z for rot 90, -x for 180, +z for 270.
              const lead = rot === 0 || rot === 270 ? start + width / 2 : start + length - width / 2;
              for (let out = 0; out === 0 || (pass === 'open' && out + depth < r.d); out += 0.5) {
                const [x, z] = along ? [lead, line + inward + out] : [line + inward, lead];
                if (row(ctx, zone, model, x, z, rot, count, first)) return true;
              }
            }
          }
        }
      }
    }
  }
  return false;
}

/** Grows an existing row sideways by one rack. */
function extend(office: Office, catalog: Catalog, model: CatalogItem, first: number): boolean {
  for (const floor of office.floors) {
    for (const rack of floor.items.filter((i) => i.rack !== undefined).sort((a, b) => b.rack! - a.rack!)) {
      const zone = floor.zones.find((z) => z.id === rack.zone)!;
      for (const step of [1, -1]) {
        const [x, z] = offset(rack, step * (model.size[0] + GAP), 0);
        if (row({ office, floor, catalog }, zone, model, x, z, rack.rot, 1, first)) return true;
      }
    }
  }
  return false;
}

/** Adds racks to `office` itself until it has `count`, at least the first row of three. */
export function addRacks(office: Office, count: number, catalog: Catalog): void {
  const model = [...catalog, ...DEFAULT_CATALOG].find((m) => m.name === RACK)!;
  const taken = new Set(racksIn(office).map((r) => r.rack));
  if (!taken.size && newRow(office, catalog, model, FIRST_ROW, 0)) for (let i = 0; i < FIRST_ROW; i++) taken.add(i);
  for (let n = 0; n < Math.max(count, FIRST_ROW); n++) {
    if (taken.has(n)) continue;
    if (!extend(office, catalog, model, n) && !newRow(office, catalog, model, 1, n)) return;
  }
}

/** A copy of the office with at least `count` racks (three at the least); the same office if none were added. */
export function ensureRacks(saved: Office, count: number, catalog: Catalog = DEFAULT_CATALOG): Office {
  if (racksIn(saved).length >= Math.max(count, FIRST_ROW)) return saved;
  const office = structuredClone(saved);
  addRacks(office, count, catalog);
  return office.nextId === saved.nextId ? saved : office;
}
