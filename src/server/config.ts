// Config and project discovery. Hooks import this module, so keep it light: no server imports.
import { createHash } from 'node:crypto';
import { chmodSync, closeSync, constants, existsSync, fstatSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { DEFAULT_PORT, type ProjectInfo } from '../shared/protocol.ts';

// Unknown keys are kept so they survive a rewrite.
export interface Config {
  port: number;
  roots: string[];
  projects: { path: string; name?: string; [key: string]: unknown }[];
  openWithT3: boolean;
  checkUpdates: boolean;
  [key: string]: unknown;
}

export const configDir = (): string => resolve(process.env.AGENT_OFFICE_HOME || join(homedir(), '.agent-office'));

export const absolutePath = (path: string): string => resolve(path.replace(/^~(?=$|[/\\])/, () => homedir()));

/** Real path when it exists, otherwise the absolute path. */
export function realPath(path: string): string {
  const absolute = absolutePath(path);
  try {
    return realpathSync.native(absolute);
  } catch {
    return absolute;
  }
}

export function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

/** Makes a folder only its owner can enter. An existing one is tightened only if it is ours by name. */
export function privateDir(path: string): string | undefined {
  const created = mkdirSync(path, { recursive: true, mode: 0o700 });
  if (!created && basename(path) === '.agent-office') {
    try {
      const stat = lstatSync(path);
      if (stat.isDirectory() && stat.mode & 0o077) chmodSync(path, 0o700);
    } catch {
      // Somebody else's folder: it stays as it is.
    }
  }
  return created;
}

/** Text of a regular file of at most `max` bytes; a link, a pipe or a larger file throws, never blocks. */
export function readRegular(file: string, max: number): string {
  const check = (stat: { isFile(): boolean; size: number }): void => {
    if (!stat.isFile()) throw new Error('not a regular file');
    if (stat.size > max) throw new Error('file is too large');
  };
  check(lstatSync(file));
  const fd = openSync(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    check(fstatSync(fd));
    return readFileSync(fd, 'utf8');
  } finally {
    closeSync(fd);
  }
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** Checked by hand: hooks load this on every tool call, and zod is too slow to start. */
function parseConfig(value: unknown): Config {
  if (!isObject(value)) throw new Error('Expected a JSON object');
  const { port = DEFAULT_PORT, roots = [], projects = [], openWithT3 = true, checkUpdates = true } = value;
  if (!Number.isInteger(port) || (port as number) < 1 || (port as number) > 65535) {
    throw new Error('"port" must be an integer from 1 to 65535');
  }
  if (!Array.isArray(roots) || !roots.every(isText)) throw new Error('"roots" must be a list of folder paths');
  const valid = (p: unknown): boolean => isObject(p) && isText(p.path) && (p.name === undefined || isText(p.name));
  if (!Array.isArray(projects) || !projects.every(valid)) {
    throw new Error('"projects" must be a list of { "path": string, "name"?: string }');
  }
  if (typeof openWithT3 !== 'boolean') throw new Error('"openWithT3" must be true or false');
  if (typeof checkUpdates !== 'boolean') throw new Error('"checkUpdates" must be true or false');
  return { ...value, port: port as number, roots, projects: projects as Config['projects'], openWithT3, checkUpdates };
}

/** A missing file means defaults. An invalid file throws and is left untouched. */
export function loadConfig(): Config {
  const file = join(configDir(), 'config.json');
  let text: string;
  try {
    text = readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return parseConfig({});
    throw error;
  }
  try {
    return parseConfig(JSON.parse(text.replace(/^\uFEFF/, '')));
  } catch (error) {
    throw new Error(`Invalid config file ${file}:\n${(error as Error).message}\nFix or delete it; it was not changed.`);
  }
}

export function saveConfig(
  config: Omit<Config, 'openWithT3' | 'checkUpdates'> & { openWithT3?: boolean; checkUpdates?: boolean },
): void {
  privateDir(configDir());
  const file = join(configDir(), 'config.json');
  const temp = `${file}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 });
  renameSync(temp, file);
}

/** Explicit projects first (their names win), then non-hidden subfolders of each root. */
export function listProjects(config: Config = loadConfig()): ProjectInfo[] {
  const found = new Map<string, ProjectInfo>();
  const add = (folder: string, name?: string): void => {
    const path = realPath(folder);
    if (found.has(path) || !isDirectory(path)) return;
    const id = createHash('sha256').update(path).digest('hex').slice(0, 12);
    found.set(path, { id, name: name ?? (basename(path) || path), path });
  };
  for (const project of config.projects) add(project.path, project.name);
  for (const root of config.roots.map(absolutePath)) {
    try {
      for (const entry of readdirSync(root)) {
        if (!entry.startsWith('.') && entry !== 'node_modules') add(join(root, entry));
      }
    } catch {
      // A missing or unreadable root is skipped.
    }
  }
  return [...found.values()].sort((a, b) => a.name.localeCompare(b.name) || a.path.localeCompare(b.path));
}

/** The nearest `.git` at or above `folder` and the folder that holds its HEAD: `.git` itself, or where a `.git` file points. */
function gitDir(folder: string): { link: string; dir: string } | undefined {
  for (let at = folder; ; at = dirname(at)) {
    const link = join(at, '.git');
    if (existsSync(link)) {
      if (isDirectory(link)) return { link, dir: link };
      try {
        return { link, dir: resolve(at, /^gitdir: (.+?)\s*$/m.exec(readRegular(link, 4096))![1]!) };
      } catch {
        return undefined;
      }
    }
    if (dirname(at) === at) return undefined;
  }
}

/** Git keeps the records of linked worktrees in `.git/worktrees/`; a submodule's live elsewhere. */
const isLinked = (dir: string): boolean => basename(dirname(dir)) === 'worktrees';

/** The main checkout of the git worktree that contains `folder`, once git's own record points back to it. */
function mainCheckout(folder: string): string | undefined {
  const git = gitDir(folder);
  if (!git || git.link === git.dir || !isLinked(git.dir)) return undefined;
  try {
    const back = readRegular(join(git.dir, 'gitdir'), 4096).trim();
    return realPath(resolve(git.dir, back)) === realPath(git.link) ? dirname(resolve(git.dir, '..', '..')) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The branch checked out around `folder` (a detached HEAD: its short commit), and whether that is a linked
 * worktree. Reads HEAD itself, as hooks must not start git. Empty without a repository or with an odd one.
 */
export function gitHead(folder: string): { branch?: string; worktree?: true } {
  const git = gitDir(folder);
  if (!git) return {};
  try {
    const head = readRegular(join(git.dir, 'HEAD'), 4096).trim();
    const ref = /^ref: refs\/heads\/(.+)$/.exec(head)?.[1];
    const name = ref ?? /^([0-9a-f]{7})(?:[0-9a-f]{33}|[0-9a-f]{57})$/.exec(head)?.[1] ?? '';
    const branch = name.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100);
    // Repositories with the reftable format keep this placeholder in HEAD.
    if (!branch || branch === '.invalid') return {};
    return { branch, ...(isLinked(git.dir) && { worktree: true as const }) };
  } catch {
    return {};
  }
}

/** The branch of the project's main checkout, to tell which agents work elsewhere. */
export const mainBranch = (project: string): string | undefined => gitHead(mainCheckout(project) ?? project).branch;

/**
 * The registered project containing `cwd` (longest match), else the one its git worktree belongs to.
 * Throws if the config file is invalid.
 */
export function findProject(cwd: string): ProjectInfo | undefined {
  const projects = listProjects().sort((a, b) => b.path.length - a.path.length);
  const containing = (target: string): ProjectInfo | undefined => projects.find(({ path }) => {
    const rest = relative(path, target);
    return rest !== '..' && !rest.startsWith(`..${sep}`) && !isAbsolute(rest);
  });
  const target = realPath(cwd);
  const found = containing(target);
  if (found) return found;
  const main = mainCheckout(target);
  return main ? containing(realPath(main)) : undefined;
}
