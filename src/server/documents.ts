// The documents of one project (docs/extras.md 14): noted by hooks, or found by looking at file times.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, constants, existsSync, fstatSync, lstatSync, openSync, readdirSync, realpathSync, statSync, type Stats } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { DOCUMENT_FILE, IGNORED_DIRS, isDocumentPath } from '../shared/documents.ts';
import type { OfficeDocument } from '../shared/protocol.ts';

export const MAX_DOCUMENTS = 50;
export const MAX_BYTES = { md: 2 * 1024 * 1024, pdf: 20 * 1024 * 1024 };
// shortcut: files deeper than this or beyond this many entries are only listed when a hook notes them.
const WALK_DEPTH = 5;
const WALK_ENTRIES = 3000;
/** A file changed this soon after its author's hook still belongs to that author. */
const HOOK_GRACE_MS = 10_000;
const REMEMBERED = 200;
// Git runs on the event loop: it gets little time, and after a failure a pause.
const GIT_TIMEOUT_MS = 500;
const GIT_RETRY_MS = 30_000;

interface Record_ {
  agent: string | null;
  changed: number;
  size: number;
  /** When a hook last said who wrote it. */
  hookAt?: number;
}

export const kindOf = (path: string): OfficeDocument['kind'] => (path.toLowerCase().endsWith('.pdf') ? 'pdf' : 'md');

/** The file, if it is a regular file inside `root` with no link anywhere on the way. */
function inside(root: string, path: string): Stats | null {
  try {
    const file = join(root, ...path.split('/'));
    if (!isDocumentPath(path) || realpathSync.native(file) !== file) return null;
    const stat = lstatSync(file);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
}

/** The folder of `path` and those above it, up to the top of the file system. */
function above(path: string): string[] {
  const folder = dirname(path);
  return folder === path ? [path] : [path, ...above(folder)];
}

/**
 * The paths git ignores. None outside a repository or without git; null when git cannot say inside
 * one. Nested repositories and submodules are each asked about their own files.
 */
function gitIgnored(root: string, paths: string[]): Set<string> | null {
  /** Repository folder to what it is asked: its own path to the documents that depend on the answer. */
  const asked = new Map<string, Map<string, string[]>>();
  const isRepo = new Map<string, boolean>();
  for (const path of paths) {
    const file = join(root, ...path.split('/'));
    const repos = above(dirname(file)).filter((folder) => {
      let found = isRepo.get(folder);
      if (found === undefined) isRepo.set(folder, (found = existsSync(join(folder, '.git'))));
      return found;
    }).reverse();
    // A repository around the project is asked from the project's folder, once.
    const outer = repos.findLastIndex((folder) => root === folder || root.startsWith(folder + sep));
    const chain = outer < 0 ? repos : [root, ...repos.slice(outer + 1)];
    chain.forEach((repo, i) => {
      const query = relative(repo, chain[i + 1] ?? file).split(sep).join('/');
      const queries = asked.get(repo) ?? new Map<string, string[]>();
      asked.set(repo, queries.set(query, [...(queries.get(query) ?? []), path]));
    });
  }
  const ignored = new Set<string>();
  for (const [repo, queries] of asked) {
    // A project's own config could otherwise make git start a program.
    const result = spawnSync('git', ['-c', 'core.fsmonitor=false', '-C', repo, 'check-ignore', '-z', '--stdin'], {
      input: `${[...queries.keys()].join('\0')}\0`,
      encoding: 'utf8',
      timeout: GIT_TIMEOUT_MS,
      killSignal: 'SIGKILL',
    });
    if ((result.error as NodeJS.ErrnoException | undefined)?.code === 'ENOENT') return new Set();
    if (result.status !== 0 && result.status !== 1) return null;
    for (const query of result.stdout.split('\0')) for (const path of queries.get(query) ?? []) ignored.add(path);
  }
  return ignored;
}

/** Changes when what git ignores among these paths may have changed. */
function ignoreRules(root: string, paths: Iterable<string>): string {
  const folders = new Set<string>([root]);
  for (const path of paths) {
    const parts = path.split('/').slice(0, -1);
    parts.forEach((_, i) => folders.add(join(root, ...parts.slice(0, i + 1))));
  }
  const files = [...folders].flatMap((folder) => [join(folder, '.gitignore'), join(folder, '.git', 'info', 'exclude')]);
  // The repository around the project, when the project is a part of one.
  for (const folder of above(dirname(root))) files.push(join(folder, '.gitignore'), join(folder, '.git', 'info', 'exclude'));
  return files.flatMap((file) => {
    try {
      const stat = statSync(file);
      return [`${file}:${stat.mtimeMs}:${stat.size}`];
    } catch {
      return [];
    }
  }).join('\n');
}

/** Opens a listed document for reading; null if it is no longer what was listed. */
export function openDocument(root: string, path: string): { fd: number; size: number } | 'large' | null {
  if (!inside(root, path)) return null;
  let fd: number;
  try {
    fd = openSync(join(root, ...path.split('/')), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  } catch {
    return null;
  }
  const stat = fstatSync(fd);
  if (stat.isFile() && stat.size <= MAX_BYTES[kindOf(path)]) return { fd, size: stat.size };
  closeSync(fd);
  return stat.isFile() ? 'large' : null;
}

export class DocumentTracker {
  private records = new Map<string, Record_>();
  /** Paths git ignores, so that it is asked once. */
  private ignored = new Set<string>();
  private rules = '';
  private gitFailedAt = -Infinity;
  private readonly root: string;
  private readonly since: number;

  constructor(root: string, since: number = Date.now()) {
    this.root = root;
    this.since = since;
  }

  /** What a status file says its agent wrote. */
  note(agent: string, entries: readonly { path: string; at: string }[]): void {
    const fresh: [string, number, Stats][] = [];
    for (const { path, at } of entries) {
      const time = Date.parse(at);
      if (this.ignored.has(path) || (this.records.get(path)?.hookAt ?? -Infinity) >= time) continue;
      const stat = inside(this.root, path);
      if (stat) fresh.push([path, time, stat]);
    }
    for (const [path, time, stat] of this.allowed(fresh)) {
      this.records.set(path, { agent, hookAt: time, changed: stat.mtimeMs, size: stat.size });
    }
  }

  /** Looks for documents changed since watching began; `author` is who gets the ones no hook claimed. */
  walk(author: () => string | null): void {
    const fresh: [string, number, Stats][] = [];
    const queue: [string, number][] = [['', 0]];
    let entries = 0;
    for (let head = 0; head < queue.length && entries < WALK_ENTRIES; head++) {
      const [folder, depth] = queue[head]!;
      let list;
      try {
        list = readdirSync(join(this.root, folder), { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of list) {
        if (++entries > WALK_ENTRIES) break;
        if (entry.name.startsWith('.')) continue;
        const path = folder ? `${folder}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          if (depth + 1 < WALK_DEPTH && !IGNORED_DIRS.has(entry.name)) queue.push([path, depth + 1]);
        } else if (entry.isFile() && DOCUMENT_FILE.test(entry.name) && !this.ignored.has(path)) {
          const stat = inside(this.root, path);
          if (stat && stat.mtimeMs >= this.since && this.records.get(path)?.changed !== stat.mtimeMs) {
            fresh.push([path, stat.mtimeMs, stat]);
          }
        }
      }
    }
    if (!fresh.length) return;
    const by = author();
    for (const [path, time, stat] of this.allowed(fresh)) {
      const known = this.records.get(path);
      const claimed = known?.hookAt !== undefined && time <= known.hookAt + HOOK_GRACE_MS;
      this.records.set(path, { agent: claimed ? known!.agent : by, hookAt: known?.hookAt, changed: time, size: stat.size });
    }
  }

  /** Null when git could not say; then nothing new is listed. */
  private ask(paths: string[]): Set<string> | null {
    if (Date.now() - this.gitFailedAt < GIT_RETRY_MS) return null;
    const ignored = gitIgnored(this.root, paths);
    if (!ignored) this.gitFailedAt = Date.now();
    return ignored;
  }

  private allowed<T extends [string, ...unknown[]]>(found: T[]): T[] {
    const unknown = found.map(([path]) => path).filter((path) => !this.records.has(path));
    if (!unknown.length) return found;
    const ignored = this.ask(unknown);
    if (!ignored) return found.filter(([path]) => this.records.has(path));
    for (const path of ignored) this.ignored.add(path);
    return found.filter(([path]) => !this.ignored.has(path));
  }

  /** Asks git again about everything when the ignore rules have changed. */
  private recheck(): void {
    const rules = ignoreRules(this.root, this.records.keys());
    if (rules === this.rules) return;
    this.rules = rules;
    this.ignored.clear();
    if (!this.records.size) return;
    const ignored = this.ask([...this.records.keys()]);
    for (const path of ignored ?? this.records.keys()) this.records.delete(path);
    if (ignored) this.ignored = ignored;
    // Ask again once git answers.
    else this.rules = '';
  }

  /** Newest first. Forgets files that are gone. */
  list(projectId: string): OfficeDocument[] {
    this.recheck();
    for (const [path, record] of this.records) {
      const stat = inside(this.root, path);
      if (!stat) this.records.delete(path);
      else Object.assign(record, { changed: stat.mtimeMs, size: stat.size });
    }
    const newest = [...this.records].sort((a, b) => b[1].changed - a[1].changed || a[0].localeCompare(b[0]));
    for (const [path] of newest.slice(REMEMBERED)) this.records.delete(path);
    return newest.slice(0, MAX_DOCUMENTS).map(([path, record]) => ({
      id: createHash('sha256').update(`${projectId}/${path}`).digest('hex').slice(0, 16),
      path,
      title: basename(path),
      kind: kindOf(path),
      size: record.size,
      changed_at: new Date(record.changed).toISOString(),
      agent_id: record.agent,
    }));
  }
}
