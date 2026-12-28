// Saving and loading `<project>/.agent-office/office.json` and the registry of offices on this
// machine. The only module of src/office that needs Node.
import { randomBytes, randomInt } from 'node:crypto';
import { lstatSync, renameSync, rmSync, statSync, writeFileSync, type Stats } from 'node:fs';
import { join } from 'node:path';
import { configDir, privateDir, readRegular, realPath } from '../server/config.ts';
import { DEFAULT_CATALOG, styleIsReal, type Catalog } from './catalog.ts';
import * as C from './config.ts';
import { rng } from './decor.ts';
import { generateOffice } from './generate.ts';
import { LAYOUTS } from './layouts.ts';
import { OFFICE_VERSION, officeSchema, type Office } from './schema.ts';

/** The saved office or registry cannot be used. The file is left exactly as it is. */
export class OfficeFileError extends Error {}

// Short, because waiting blocks the server; creating an office takes about 1 s on a loaded machine.
const LOCK_STALE_MS = 5_000;
const LOCK_WAIT_MS = 8_000;

const statOf = (path: string): Stats | null => {
  try {
    return lstatSync(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};

/** A link could lead reads and writes out of the project. */
function refuseLink(path: string): void {
  if (statOf(path)?.isSymbolicLink()) throw new OfficeFileError(`${path} is a symbolic link; refusing to use it.`);
}

const officePaths = (projectPath: string): { folder: string; file: string } => {
  const folder = join(realPath(projectPath), '.agent-office');
  return { folder, file: join(folder, 'office.json') };
};

function readJson(file: string): unknown {
  let text: string;
  try {
    // A full office of 101 desks is far below this.
    text = readRegular(file, 2 * 1024 * 1024);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new OfficeFileError(`Cannot read ${file}: ${(error as Error).message}`);
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new OfficeFileError(`${file} is damaged (not valid JSON). Fix or delete it; it was not changed.`);
  }
}

function writeAtomic(file: string, data: unknown): void {
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, `${JSON.stringify(data)}\n`, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** The saved office, or null when the project has none yet. */
export function readOffice(projectPath: string): Office | null {
  const { folder, file } = officePaths(projectPath);
  refuseLink(folder);
  refuseLink(file);
  const data = readJson(file);
  if (data === undefined) return null;
  const version = (data as { version?: unknown } | null)?.version;
  if (typeof version === 'number' && version > OFFICE_VERSION) {
    throw new OfficeFileError(`${file} was saved by a newer Agent Office (version ${version}). Update the app; the file was not changed.`);
  }
  const parsed = officeSchema.safeParse(data);
  if (!parsed.success) {
    const where = parsed.error.issues[0]!;
    throw new OfficeFileError(`${file} is damaged (${where.path.join('.')}: ${where.message}). Fix or delete it; it was not changed.`);
  }
  return parsed.data;
}

/** Saves a grown office and returns it exactly as it reads back. Refuses to replace a damaged or newer file. */
export function saveOffice(projectPath: string, office: Office): Office {
  const { folder, file } = officePaths(projectPath);
  readOffice(projectPath);
  // Keeps the office out of the project's own repository.
  if (privateDir(folder) !== undefined) writeFileSync(join(folder, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 });
  const saved = officeSchema.parse(office);
  writeAtomic(file, saved);
  return saved;
}

export interface RegistryEntry {
  project: string;
  layout: string;
  style: string;
  palette: string;
  seed: number;
}

export function readRegistry(): RegistryEntry[] {
  const file = join(configDir(), 'offices.json');
  // Ours alone, so a link there is the owner's choice.
  const data = readJson(realPath(file));
  if (data === undefined) return [];
  const list = (data as { offices?: unknown } | null)?.offices;
  if (!Array.isArray(list)) throw new OfficeFileError(`${file} is damaged. Fix or delete it; it was not changed.`);
  return list as RegistryEntry[];
}

/** An unused layout+style+palette, preferring the least used layouts, then styles, then palettes. */
export function chooseCombination(
  registry: RegistryEntry[], seed: number, not?: { layout: string; style: string },
): { layout: string; style: string; palette: string } {
  const uses = new Map<string, number>();
  for (const e of registry) {
    for (const key of [`l:${e.layout}`, `s:${e.style}`, `p:${e.palette}`, `${e.layout}|${e.style}|${e.palette}`]) {
      uses.set(key, (uses.get(key) ?? 0) + 1);
    }
  }
  const count = (key: string): number => uses.get(key) ?? 0;
  const random = rng(seed, 'combination');
  let best: { layout: string; style: string; palette: string } | null = null;
  let bestScore: number[] = [];
  for (const { id: layout } of LAYOUTS) {
    if (layout === not?.layout) continue;
    for (const style of C.STYLES) {
      if (style === not?.style) continue;
      for (const { id: palette } of C.PALETTES) {
        const score = [count(`${layout}|${style}|${palette}`), count(`l:${layout}`), count(`s:${style}`), count(`p:${palette}`), random()];
        const at = score.findIndex((v, i) => v !== bestScore[i]);
        if (!best || score[at]! < bestScore[at]!) {
          best = { layout, style, palette };
          bestScore = score;
        }
      }
    }
  }
  return best!;
}

/** Runs `work` while no other process on this machine does. */
function locked<T>(work: () => T): T {
  privateDir(configDir());
  const lock = join(configDir(), 'offices.lock');
  const giveUp = Date.now() + LOCK_WAIT_MS;
  for (;;) {
    try {
      writeFileSync(lock, `${process.pid}\n`, { flag: 'wx', mode: 0o600 });
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        // shortcut: a crashed owner is detected by age alone; check the pid if creating ever takes this long.
        if (Date.now() - statSync(lock).mtimeMs > LOCK_STALE_MS) rmSync(lock, { force: true });
      } catch {
        // Released between the two calls.
      }
      if (Date.now() > giveUp) throw new OfficeFileError(`${lock} is held by another process. Delete it if none is running.`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 25);
    }
  }
  try {
    return work();
  } finally {
    rmSync(lock, { force: true });
  }
}

/**
 * The project's office. It is generated once, on the first call, and only loaded after that. The one
 * exception: an office made with placeholder sizes is rebuilt, from the same seed and choices, the
 * first time the catalog has real models of its style.
 */
export function loadOrCreateOffice(projectPath: string, catalog: Catalog = DEFAULT_CATALOG): Office {
  const outdated = (office: Office): boolean => office.provisional === true && styleIsReal(catalog, office.style);
  const existing = readOffice(projectPath);
  if (existing && !outdated(existing)) return existing;
  return locked(() => {
    // Another process may have created it while we waited.
    const raced = readOffice(projectPath);
    if (raced) {
      if (!outdated(raced)) return raced;
      const { seed, layout, style, palette } = raced;
      const rebuilt = generateOffice({ seed, layout, style, palette }, catalog);
      return saveOffice(projectPath, rebuilt);
    }
    const registry = readRegistry();
    const seed = randomInt(2 ** 31);
    const office = saveOffice(projectPath, generateOffice({ seed, ...chooseCombination(registry, seed) }, catalog));
    const { layout, style, palette } = office;
    writeAtomic(join(configDir(), 'offices.json'), { offices: [...registry, { project: realPath(projectPath), layout, style, palette, seed }] });
    return office;
  });
}

/**
 * Replaces the project's office by a new random one with another layout and style, finished by
 * `settle`. Null when it has none yet. Nothing is written unless all of it succeeds.
 */
export function replaceOffice(projectPath: string, catalog: Catalog, settle: (office: Office) => Office): Office | null {
  return locked(() => {
    const present = readOffice(projectPath);
    if (!present) return null;
    const project = realPath(projectPath);
    const others = readRegistry().filter((e) => e.project !== project);
    const seed = randomInt(2 ** 31);
    const office = saveOffice(projectPath, settle(generateOffice({ seed, ...chooseCombination(others, seed, present) }, catalog)));
    const { layout, style, palette } = office;
    writeAtomic(join(configDir(), 'offices.json'), { offices: [...others, { project, layout, style, palette, seed }] });
    return office;
  });
}
