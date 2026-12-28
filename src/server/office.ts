// Which office a project has and who sits in it (docs/extras.md 9). The generator is in src/office.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { catalogFromManifest, DEFAULT_CATALOG, type Catalog } from '../office/catalog.ts';
import { ensureSeats, type Team } from '../office/grow.ts';
import { ensureRacks } from '../office/racks.ts';
import type { Office } from '../office/schema.ts';
import { loadOrCreateOffice, readOffice, replaceOffice, saveOffice } from '../office/store.ts';
import type { SnapshotAgent } from '../shared/protocol.ts';
import { teamOf } from '../shared/schema.ts';
import { effectiveState, homeAt, isForgotten } from '../shared/stale.ts';

export function loadCatalog(assetsDir: string): Catalog {
  try {
    return catalogFromManifest(JSON.parse(readFileSync(join(assetsDir, 'models', 'manifest.json'), 'utf8')));
  } catch {
    return DEFAULT_CATALOG;
  }
}

/** Changes exactly when seating could: agents, teams, roles, or who is at home. */
export function seatingKey(agents: Iterable<SnapshotAgent>, now: number = Date.now()): string {
  return JSON.stringify(
    [...agents]
      .filter((a) => !isForgotten(a, now))
      .map((a) => [a.id, teamOf(a), a.role, effectiveState(a, now) === 'home'])
      .sort(),
  );
}

/** Members oldest first; the team of the lead that started first comes first, so it gets the glass office. */
export function teamsOf(agents: Iterable<SnapshotAgent>, startedAt: (agent: SnapshotAgent) => number, now: number = Date.now()): Team[] {
  const list = [...agents]
    .filter((a) => !isForgotten(a, now))
    .map((agent) => ({ agent, started: startedAt(agent) }))
    .sort((a, b) => a.started - b.started || a.agent.id.localeCompare(b.agent.id));
  const teams = new Map<string, Team>();
  const leads = new Map<string, number>();
  list.forEach(({ agent }, order) => {
    const id = teamOf(agent);
    if (!teams.has(id)) teams.set(id, { id, members: [] });
    if (agent.role === 'lead' && !leads.has(id)) leads.set(id, order);
    const homeSince = effectiveState(agent, now) === 'home' ? homeAt(agent) : undefined;
    teams.get(id)!.members.push({ id: agent.id, role: agent.role, homeSince });
  });
  return [...teams.values()].sort((a, b) => (leads.get(a.id) ?? list.length) - (leads.get(b.id) ?? list.length));
}

/**
 * The project's office with everybody seated, saved if that changed it. A missing office is only
 * generated when `create` is set; otherwise the result is null. Throws OfficeFileError on a file it
 * cannot use, which is left as it is.
 */
export function seatedOffice(
  projectPath: string, teams: Team[], catalog: Catalog, create: boolean, racks = 0, heirs: ReadonlyMap<string, string> = new Map(),
): Office | null {
  if (!create && !readOffice(projectPath)) return null;
  const office = loadOrCreateOffice(projectPath, catalog);
  // A new session of a thread sits where the old one did.
  const seats = { ...office.seats };
  for (const [old, heir] of heirs) {
    if (!Object.hasOwn(seats, old)) continue;
    if (!Object.hasOwn(seats, heir) || seats[heir]!.desk === undefined) seats[heir] = seats[old]!;
    delete seats[old];
  }
  const grown = ensureRacks(ensureSeats({ ...office, seats }, teams, catalog), racks, catalog);
  if (isDeepStrictEqual(grown, office)) return office;
  return saveOffice(projectPath, grown);
}

/** A new random office with everybody at work seated; null when the project has none to replace. */
export const newOffice = (projectPath: string, teams: Team[], catalog: Catalog, racks: number): Office | null =>
  replaceOffice(projectPath, catalog, (office) => ensureRacks(ensureSeats(office, teams, catalog), racks, catalog));
