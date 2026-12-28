// Generates 50 offices, grows each one agent by agent until both floors are full, and checks every
// step. Usage: node tools/check-offices.ts [count] [--manifest]. Exits non-zero on any problem.
// With --manifest the delivered model sizes of assets/models/manifest.json are used.
import { fork } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { catalogFromManifest, DEFAULT_CATALOG } from '../src/office/catalog.ts';
import { movedIn, problemsIn } from '../src/office/check.ts';
import * as C from '../src/office/config.ts';
import { generateOffice } from '../src/office/generate.ts';
import { ensureSeats, type Team } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { ensureRacks, racksIn } from '../src/office/racks.ts';

const withManifest = process.argv.includes('--manifest');
const catalog = withManifest
  ? catalogFromManifest(JSON.parse(readFileSync(new URL('../assets/models/manifest.json', import.meta.url), 'utf8')))
  : DEFAULT_CATALOG;

interface Result {
  layout: string;
  steps: number;
  desks: number;
  total: number;
  found: [office: string, problem: string][];
}

function run(i: number): Result {
  const layout = LAYOUTS[i % LAYOUTS.length]!.id;
  const name = `#${i} ${layout} seed ${1000 + i}`;
  const result: Result = { layout, steps: 0, desks: 0, total: 0, found: [] };
  const seen = new Set<string>();
  const report = (texts: string[]): void => {
    result.total += texts.length;
    for (const text of texts) {
      if (result.found.length < 12 && !seen.has(text)) result.found.push([name, text]);
      seen.add(text);
    }
  };

  let office = generateOffice({
    seed: 1000 + i,
    layout,
    // Only the loft has real furniture so far, so with the manifest every other office uses it.
    style: withManifest && i % 2 === 0 ? 'industrial_loft' : C.STYLES[(i + Math.floor(i / 10)) % C.STYLES.length]!,
    palette: C.PALETTES[(i * 3) % C.PALETTES.length]!.id,
  }, catalog);
  report(problemsIn(office));
  if (racksIn(office).length < 3) report(['no row of racks']);
  // Racks alone, on a fresh office, well past the first row.
  const racked = ensureRacks(office, 8, catalog);
  report(movedIn(office, racked));
  report(problemsIn(racked));
  if (racksIn(racked).length < 8) report([`only ${racksIn(racked).length} of 8 racks`]);

  // One big team plus its lead fills room after room, which visits every growth step.
  const team: Team = { id: 'main', members: [{ id: 'lead', role: 'lead' }] };
  let overflow = 0;
  while (overflow < 2 && team.members.length < 200) {
    team.members.push({ id: `a${team.members.length}`, role: 'subagent' });
    const next = ensureSeats(office, [team], catalog);
    result.steps++;
    report(movedIn(office, next));
    if (next.stage !== office.stage || next.floors.length !== office.floors.length) report(problemsIn(next));
    office = next;
    report(team.members.filter((m) => !office.seats[m.id]).map((m) => `${m.id} has no seat`));
    overflow = Object.values(office.seats).filter((s) => s.desk === undefined).length;
  }
  report(problemsIn(office));
  // And in the full office.
  const late = ensureRacks(office, 6, catalog);
  report(movedIn(office, late));
  report(problemsIn(late));
  if (racksIn(late).length < 6) report([`only ${racksIn(late).length} of 6 racks in the full office`]);
  if (office.floors.length !== C.MAX_FLOORS) report([`only ${office.floors.length} floor(s) when full`]);
  result.desks = Object.values(office.seats).filter((s) => s.desk !== undefined).length;
  return result;
}

if (process.send) {
  process.on('message', (i: number) => process.send!(run(i)));
} else {
  const count = Number(process.argv.slice(2).find((a) => !a.startsWith('--')) ?? 50);
  const started = Date.now();
  const results: Result[] = [];
  let next = 0;
  // One office per worker at a time; each office is independent.
  await Promise.all(Array.from({ length: Math.min(count, Math.ceil(availableParallelism() / 2)) }, () => new Promise<void>((resolve, reject) => {
    const worker = fork(import.meta.filename, process.argv.slice(2));
    const feed = (): void => {
      if (next < count) worker.send(next++);
      else worker.disconnect();
    };
    worker.on('message', (result: Result) => {
      results.push(result);
      feed();
    });
    worker.on('exit', (code) => (code ? reject(new Error(`worker failed with code ${code}`)) : resolve()));
    feed();
  })));

  for (const [office, text] of results.flatMap((r) => r.found).slice(0, 60)) console.log(`${office}: ${text}`);
  const desks = LAYOUTS.map((l) => [l.id, results.filter((r) => r.layout === l.id).map((r) => r.desks)] as const)
    .filter(([, list]) => list.length)
    .map(([id, list]) => `${id} ${Math.min(...list)}-${Math.max(...list)}`);
  console.log(`desks when full: ${desks.join(', ')}`);
  const sum = (key: 'steps' | 'total'): number => results.reduce((n, r) => n + r[key], 0);
  console.log(`${results.length} offices, ${sum('steps')} growth steps, ${((Date.now() - started) / 1000).toFixed(0)} s, ${sum('total')} problem(s)`);
  process.exit(sum('total') || results.length !== count ? 1 : 0);
}
