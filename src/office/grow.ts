// Growth: every agent gets a seat; the office only ever gets bigger. Pure.
import { DEFAULT_CATALOG, pieceOf, type Catalog } from './catalog.ts';
import * as C from './config.ts';
import { decorateWalls, unseal, type Context } from './decor.ts';
import { addDesk, addRoom, buildFloor } from './generate.ts';
import type { Item, Office, Seat, Zone } from './schema.ts';

export interface Member {
  id: string;
  role: 'lead' | 'subagent';
  /** Set while the agent is at home: when it left, in ms since the epoch. */
  homeSince?: number;
}

/** Agents on the same job. Pass every agent that still exists, including those gone home, oldest first. */
export interface Team {
  id: string;
  members: Member[];
}

export const desksIn = (floor: Office['floors'][number], zone: Zone): Item[] =>
  floor.items.filter((i) => i.zone === zone.id && ['desk', 'desk_lead'].includes(pieceOf(i.name)));

/**
 * Returns a copy of the office in which every member who is at work has a seat. Order of preference:
 * the seat it already has, a free desk of its team, the desk of an agent that left, the desk of an
 * agent at home (longest away first), a new desk, a bigger room, another room, the second floor. When
 * both floors are full it shares another team's room, and when no desk is left anywhere it gets a
 * place in the lounge or at the tea kitchen. Members at home keep their desk until someone needs it.
 */
export function ensureSeats(saved: Office, teams: Team[], catalog: Catalog = DEFAULT_CATALOG): Office {
  const office = structuredClone(saved);
  const members = new Map(teams.flatMap((t) => t.members.map((m) => [m.id, m] as const)));
  const atWork = (id: string): boolean => members.has(id) && members.get(id)!.homeSince === undefined;
  const context = (level: number): Context => ({ office, floor: office.floors[level]!, catalog });
  const rooms = (): { level: number; zone: Zone }[] =>
    office.floors.flatMap((f, level) => f.zones.filter((z) => z.kind === 'team').map((zone) => ({ level, zone })));
  const owner = (desk: string): string | undefined => Object.keys(office.seats).find((id) => office.seats[id]!.desk === desk);

  /** A desk nobody holds, else one whose holder left, else the one whose holder has been home longest. */
  const takeDesk = (desks: { level: number; zone: Zone; desk: Item }[]): Seat | null => {
    const holders = desks.map((d) => ({ ...d, holder: owner(d.desk.id) }));
    const away = (id: string): number => members.get(id)!.homeSince!;
    const found = holders.find((d) => !d.holder) ?? holders.find((d) => !members.has(d.holder!))
      ?? holders.filter((d) => !atWork(d.holder!)).sort((a, b) => away(a.holder!) - away(b.holder!))[0];
    if (!found) return null;
    if (found.holder) delete office.seats[found.holder];
    return { floor: found.level, zone: found.zone.id, desk: found.desk.id };
  };

  const seatIn = (candidates: { level: number; zone: Zone }[]): Seat | null => {
    const seat = takeDesk(candidates.flatMap(({ level, zone }) =>
      desksIn(office.floors[level]!, zone).map((desk) => ({ level, zone, desk }))));
    if (seat) return seat;
    for (const { level, zone } of candidates) {
      const desk = addDesk(context(level), zone);
      if (desk) return { floor: level, zone: zone.id, desk: desk.id };
    }
    return null;
  };

  const newRoom = (level: number): { level: number; zone: Zone } | null => {
    const floor = office.floors[level]!;
    // The wing with the fewest rooms next, so wings grow evenly.
    const count = (i: number): number => floor.zones.filter((z) => z.kind === 'team' && z.wing === i).length;
    const wing = floor.wings.map((_, i) => i).filter((i) => count(i) < floor.wings[i]!.maxRooms).sort((a, b) => count(a) - count(b) || a - b)[0];
    const zone = wing === undefined ? null : addRoom(context(level), wing);
    return zone ? { level, zone } : null;
  };

  /** When the last holder of a desk in this room left: null while one is at work, 0 if all are gone. */
  const emptySince = (zone: Zone): number | null => {
    const holders = Object.entries(office.seats).filter(([, s]) => s.zone === zone.id).map(([id]) => id);
    if (holders.some(atWork)) return null;
    return Math.max(0, ...holders.map((id) => members.get(id)?.homeSince ?? 0));
  };

  /** A room for a team that needs one: empty, deserted, newly built, or upstairs. */
  const claimRoom = (team: string): { level: number; zone: Zone } | null => {
    const deserted = rooms()
      .filter((r) => r.zone.team !== team && emptySince(r.zone) !== null)
      .sort((a, b) => emptySince(a.zone)! - emptySince(b.zone)!);
    let room = rooms().find((r) => r.zone.team === null) ?? deserted[0] ?? null;
    for (let level = 0; !room && level < C.MAX_FLOORS; level++) {
      if (level === office.floors.length) {
        buildFloor(office, catalog);
        office.stage++;
        room = rooms().find((r) => r.zone.team === null) ?? null;
      }
      room ??= newRoom(level);
    }
    if (!room) return null;
    for (const [id, seat] of Object.entries(office.seats)) if (seat.zone === room.zone.id) delete office.seats[id];
    room.zone.team = team;
    return room;
  };

  const leadDesk = office.floors[0]!.zones.filter((z) => z.kind === 'lead')
    .flatMap((zone) => desksIn(office.floors[0]!, zone).map((desk) => ({ level: 0, zone, desk })));

  let overflow = Math.max(-1, ...Object.values(office.seats).map((s) => s.overflow ?? -1));
  for (const team of teams) {
    for (const member of team.members) {
      // An agent may be called `constructor`.
      const current = Object.hasOwn(office.seats, member.id) ? office.seats[member.id] : undefined;
      // An agent at home needs no new seat; it gets one when it returns.
      if (current?.desk !== undefined || member.homeSince !== undefined) continue;
      // The glass office goes to the first lead who needs a seat while nobody at work holds it.
      let seat = member.role === 'lead' ? takeDesk(leadDesk) : null;
      seat ??= seatIn(rooms().filter((r) => r.zone.team === team.id));
      while (!seat) {
        const room = claimRoom(team.id);
        if (!room) break;
        seat = seatIn([room]);
      }
      seat ??= seatIn(rooms());
      if (!seat) {
        if (current) continue;
        const level = office.floors.length - 1;
        const zone = office.floors[level]!.zones.find((z) => z.kind === 'lounge' || z.kind === 'tea' || z.kind === 'library')!;
        seat = { floor: level, zone: zone.id, overflow: ++overflow };
      }
      office.seats[member.id] = seat;
    }
  }
  office.floors.forEach((floor, level) => {
    decorateWalls(context(level));
    if (office.stage !== saved.stage) unseal(floor, saved.nextId);
  });
  return office;
}
