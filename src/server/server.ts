import { watch, type FSWatcher } from 'chokidar';
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, lstatSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo, Socket } from 'node:net';
import { dirname, extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocket, WebSocketServer } from 'ws';
import { ZodError } from 'zod';
import type { LocalServer, BrowserMessage, OfficeDocument, OfficeMessage, ProjectInfo, Snapshot, SnapshotAgent } from '../shared/protocol.ts';
import { agentStatusSchema, type AgentStatus } from '../shared/schema.ts';
import { STATES } from '../shared/states.ts';
import { beforeArrival, effectiveState, isForgotten, workedAt } from '../shared/stale.ts';
import { listProjects, loadConfig, mainBranch, realPath, saveConfig } from './config.ts';
import { DocumentTracker, openDocument } from './documents.ts';
import { localServers, type Listening } from './local.ts';
import { ProjectLog } from './history.ts';
import { holdLeads, type Hold } from './holds.ts';
import { logbookReader } from './logbook.ts';
import { logPage } from '../shared/logbook.ts';
import { loadCatalog, newOffice, seatedOffice, seatingKey, teamsOf } from './office.ts';
import type { Office } from '../office/schema.ts';
import { People } from './people.ts';
import { T3Watcher } from './t3-app.ts';
import { sessionLinks, threadTitles, type SessionLink } from './t3-titles.ts';
import { taskReader } from './tasks.ts';
import { peerAllowed, proofOf, removeState, writeState } from './trust.ts';
import { createUpdateChecker, readPackage } from './updates.ts';
import type { TaskBoard } from '../shared/extras.ts';

export const REPO_DIR = fileURLToPath(new URL('../../', import.meta.url));
export const WEB_DIR = join(REPO_DIR, 'dist', 'web');

const AGENTS_DIR = join('.agent-office', 'agents');
const MAX_STATUS_BYTES = 64 * 1024;
const DEBOUNCE_MS = 50;
const REFRESH_MS = 2000; // How often new project folders, config edits, task files and assets are picked up.
const LOOK_MS = 3000; // How often local servers and documents are looked for.
const OPEN_DELAY_MS = 3000; // Wait briefly so the shell wrapper or a reconnecting tab can claim a T3 start.
const MAX_SETTINGS_BYTES = 1024;
const NEW_OFFICE_EVERY_MS = 2000;
const DAY_MS = 24 * 60 * 60_000;

const LOCAL_HOST = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/i;
/** Our own pages only: another local port serves somebody else's. */
const ownOrigin = (port: number): RegExp => new RegExp(`^http://(localhost|127\\.0\\.0\\.1|\\[::1\\])${port === 80 ? '(:80)?' : `:${port}`}$`, 'i');

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.wasm': 'application/wasm',
};

interface Watched {
  info: ProjectInfo;
  dir: string;
  key: string;
  replaced: boolean;
  watcher: FSWatcher;
  /** Last valid status by file name, as written. */
  agents: Map<string, Status>;
  /** What the office shows: named, and without the sessions a newer one replaced. */
  view: SnapshotAgent[];
  people: People;
  /** Replaced session id to the id that took over. */
  heirs: Map<string, string>;
  /** Agents whose wait for others is being timed. */
  holds: Map<string, Hold>;
  /** Thread title by thread id. */
  titles: Map<string, string>;
  /** What T3 Code knows about the sessions, by agent id. */
  links: Map<string, SessionLink>;
  newOfficeAt: number;
  warned: Set<string>;
  log: ProjectLog;
  readTasks: (name: string) => TaskBoard | undefined;
  tasks?: TaskBoard;
  logbook: ReturnType<typeof logbookReader>;
  logbookVersion?: string;
  /** `seatingKey` of the agents the office was last brought up to date with. */
  seating: string;
  /** The last office read, ready to send. */
  office?: { version: string; message: string };
  officeError?: string;
  /** Racks the office was last asked to have. */
  racks: number;
  tracker: DocumentTracker;
  documents: OfficeDocument[];
  servers: LocalServer[];
}

/** A status file plus what the server remembers about it. */
type Status = AgentStatus & { worked_at: string; busy_since: string | null };

export interface OfficeServer {
  port: number;
  /** Folders currently watched. */
  watched(): string[];
  close(): Promise<void>;
}

export interface ServerOptions {
  port: number;
  webDir?: string;
  assetsDir?: string;
  /** T3 Code's database, for thread titles; only tests and the demo change it. */
  titlesFile?: string;
  /** Whose connections are answered; only tests change it. */
  uid?: number;
  /** Opens a browser when T3 Code starts; only `start` passes the real one. */
  openBrowser?: (url: string) => void;
  /** How long to wait for a browser to connect before opening; only tests shorten it. */
  openDelayMs?: number;
  /** Override update-check behavior; only tests change these. */
  updateCheck?: {
    version?: string;
    packaged?: boolean;
    baseUrl?: string;
    initialDelayMs?: number;
    intervalMs?: number;
    timeoutMs?: number;
  };
}

/** Directory identity across platforms; `null` for missing paths, files, and symlinks/junctions. */
function dirKey(path: string): string | null {
  try {
    const stat = lstatSync(path, { bigint: true });
    return stat.isDirectory() ? `${stat.dev}:${stat.ino}:${stat.birthtimeNs}` : null;
  } catch {
    return null;
  }
}

function describeError(error: unknown): string {
  if (error instanceof ZodError) {
    const issue = error.issues[0];
    if (!issue) return 'invalid status';
    const at = issue.path.join('.');
    return (at ? `${at}: ${issue.message}` : issue.message).replace(/[\r\n]+/g, ' ');
  }
  if (error instanceof SyntaxError) return 'invalid JSON';
  return ((error as Error).message ?? String(error)).split(/\r?\n/)[0]!;
}

/** Who gets a document no hook claimed: the only agent at work, otherwise the lead. */
function authorOf(project: Watched): string | null {
  const agents = project.view.filter((a) => !isForgotten(a));
  const working = agents.filter((a) => STATES[effectiveState(a)].group === 'working');
  if (working.length === 1) return working[0]!.id;
  const leads = agents.filter((a) => a.role === 'lead').sort((a, b) => b.worked_at.localeCompare(a.worked_at));
  return leads[0]?.id ?? null;
}

/** Gives every project the servers running inside it (deepest folder wins) and each server a rack. */
function assignServers(projects: Watched[], found: Listening[]): void {
  const roots = projects.map((p) => [p, realPath(p.info.path)] as const).sort((a, b) => b[1].length - a[1].length);
  const mine = new Map<Watched, Listening[]>();
  for (const server of found) {
    const home = roots.find(([, root]) => server.cwd === root || server.cwd.startsWith(root.endsWith(sep) ? root : root + sep));
    if (home) mine.set(home[0], [...(mine.get(home[0]) ?? []), server]);
  }
  for (const project of projects) {
    const list = mine.get(project) ?? [];
    const kept = new Map(project.servers.map((s) => [s.id, s.rack]));
    const taken = new Set(list.flatMap((s) => kept.get(s.id) ?? []));
    const ids = project.view.map((a) => a.id);
    project.servers = list.map(({ id, port, name, started_at, session }) => {
      let rack = kept.get(id);
      if (rack === undefined) {
        for (rack = 0; taken.has(rack); rack++);
        taken.add(rack);
      }
      // A session's subagents share its environment, so with any of them it is not certain who it was.
      const sure = session && ids.includes(session) && !ids.some((a) => a.startsWith(`${session}-sub-`));
      return { id, port, name, started_at, ...(sure && { agent_id: session }), rack };
    }).sort((a, b) => a.rack - b.rack);
  }
}

const racksFor = (project: Watched): number => Math.max(0, ...project.servers.map((s) => s.rack + 1));

/** Fills in what a hook could not know: the T3 Code thread of a session, and whose subagent it is. */
function link(project: Watched): void {
  const agents = [...project.agents.values()];
  for (const agent of agents) agent.thread_id ??= project.links.get(agent.id)?.thread;
  for (const agent of agents) {
    const above = project.links.get(agent.id)?.parent;
    if (!above) continue;
    const parent = agents.filter((a) => a.thread_id === above && !a.id.includes('-sub-'))
      .sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
    agent.role = 'subagent';
    agent.parent_id = parent?.id ?? agent.parent_id;
    if (agent.state === 'assigning') agent.state = 'thinking';
  }
}

/** Names everybody and leaves out what the browser must not see. */
function arrange(project: Watched): void {
  project.heirs = project.people.resolve(project.agents.values());
  project.view = [...project.agents.values()]
    .filter((a) => !project.heirs.has(a.id))
    .map(({ documents, thread_id, closed, ...agent }) => {
      const title = thread_id && !agent.id.includes('-sub-') ? project.titles.get(thread_id) : undefined;
      return { ...agent, name: project.people.nameOf(agent), ...(title && { title }), ...(project.people.isGolden(agent.id) && { golden: true }) };
    });
}

/** Reads every status file of a project; invalid files keep their last valid status. */
function scan(project: Watched): void {
  let names: string[] = [];
  if (dirKey(project.info.path) && dirKey(join(project.info.path, '.agent-office')) && dirKey(project.dir)) {
    try {
      names = readdirSync(project.dir);
    } catch {
      // No agents folder (yet, or any more).
    }
  }
  const next = new Map<string, Status>();
  for (const name of names) {
    if (name.startsWith('.') || !name.endsWith('.json')) continue;
    const file = join(project.dir, name);
    try {
      const stat = lstatSync(file);
      if (!stat.isFile()) continue;
      if (stat.size > MAX_STATUS_BYTES) throw new Error('larger than 64 KB');
      const status = agentStatusSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
      if (`${status.id}.json` !== name) throw new Error('file name does not match the agent id');
      const previous = project.agents.get(name);
      const worked_at = workedAt(status, previous);
      // An `idle` written after `done` by hand must not forget that the work is finished,
      // but what ended before the session opened again is over.
      const ended = previous?.finished_at;
      const finished_at = status.finished_at ??
        (status.state === 'done' ? worked_at : status.state === 'idle' && ended && !beforeArrival(ended, status) ? ended : undefined);
      if (status.documents) project.tracker.note(status.id, status.documents);
      next.set(name, { ...status, finished_at, worked_at, busy_since: null });
      project.warned.delete(name);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      const previous = project.agents.get(name);
      if (previous) next.set(name, previous);
      if (!project.warned.has(name)) {
        project.warned.add(name);
        console.warn(`Ignoring invalid status file ${file}: ${describeError(error)}`);
      }
    }
  }
  for (const name of project.warned) if (!names.includes(name)) project.warned.delete(name);
  project.agents = next;
  link(project);
  holdLeads(next.values(), project.holds);
  arrange(project);
  // After naming, so that the history knows people by their names.
  for (const agent of next.values()) {
    try {
      agent.busy_since = project.log.observe({ ...agent, name: project.people.nameOf(agent) });
    } catch (error) {
      console.warn(`No history for ${project.info.path}: ${describeError(error)}`);
    }
  }
  arrange(project);
  project.documents = project.tracker.list(project.info.id);
}

function listFiles(dir: string): string[] {
  try {
    return readdirSync(dir, { withFileTypes: true })
      .filter((entry) => entry.isFile() && !entry.name.startsWith('.'))
      .map((entry) => entry.name)
      .sort();
  } catch {
    return [];
  }
}

/** Reads a small JSON body; rejects oversized payloads without buffering them. */
function readJsonBody(req: IncomingMessage, max: number): Promise<unknown> {
  return new Promise((done, fail) => {
    const length = Number(req.headers['content-length']);
    if (Number.isFinite(length) && length > max) {
      fail(Object.assign(new Error('too large'), { status: 413 }));
      return;
    }
    const chunks: Buffer[] = [];
    let total = 0;
    let oversized = false;
    req.on('data', (chunk: Buffer) => {
      if (oversized) return;
      total += chunk.length;
      if (total > max) {
        oversized = true;
        fail(Object.assign(new Error('too large'), { status: 413 }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (oversized) return;
      try {
        done(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        fail(Object.assign(new Error('invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', (error) => {
      if (!oversized) fail(error);
    });
  });
}

export async function startServer(options: ServerOptions): Promise<OfficeServer> {
  const webDir = resolve(options.webDir ?? WEB_DIR);
  const assetsDir = resolve(options.assetsDir ?? join(REPO_DIR, 'assets'));
  const projects = new Map<string, Watched>();
  const dirty = new Set<Watched>();
  const clients = new WebSocketServer({ noServer: true, maxPayload: 1024 });
  let timer: NodeJS.Timeout | undefined;
  let lastSent = '';
  let configError = '';
  const catalog = loadCatalog(assetsDir);
  /** Project each browser has open, and every project opened so far. */
  const viewing = new Map<WebSocket, string>();
  const opened = new Set<string>();
  const unseated = new Set<Watched>();
  let links = new Map<string, SessionLink>();
  // Both known once listening.
  let origins = /(?!)/;
  let token = '';
  let bound = 0;
  const peers = new WeakMap<Socket, boolean>();
  let t3 = new T3Watcher(Date.now());
  let openWithT3 = true;
  let pendingOpen: NodeJS.Timeout | undefined;
  const pkg = readPackage(REPO_DIR);
  const serverVersion = options.updateCheck?.version ?? pkg.version;
  const packaged = options.updateCheck?.packaged ?? pkg.packaged;

  const cancelOpen = (): void => {
    if (!pendingOpen) return;
    clearTimeout(pendingOpen);
    pendingOpen = undefined;
  };

  const checkT3 = (): void => {
    if (!options.openBrowser) return;
    if (!t3.poll()) return;
    if (!openWithT3 || clients.clients.size > 0 || pendingOpen) return;
    pendingOpen = setTimeout(() => {
      pendingOpen = undefined;
      if (!openWithT3 || clients.clients.size > 0) return;
      options.openBrowser!(`http://localhost:${bound}`);
    }, options.openDelayMs ?? OPEN_DELAY_MS);
  };

  const snapshot = (): string => {
    const message: Snapshot = {
      type: 'snapshot',
      projects: [...projects.values()].map((p) => {
        const branch = p.view.some((a) => a.branch) ? mainBranch(p.info.path) : undefined;
        return branch ? { ...p.info, branch } : p.info;
      }).sort((a, b) => a.name.localeCompare(b.name)),
      agents: Object.fromEntries(
        [...projects.values()]
          .map((p) => [p.info.id, p.view.filter((a) => !isForgotten(a)).sort((a, b) => a.id.localeCompare(b.id))] as const)
          .filter(([, list]) => list.length),
      ),
      trophies: Object.fromEntries(
        [...projects.values()].map((p) => [p.info.id, p.log.trophies()] as const).filter(([, list]) => list.length),
      ),
      tasks: Object.fromEntries([...projects.values()].flatMap((p) => (p.tasks ? [[p.info.id, p.tasks]] : []))),
      logbooks: Object.fromEntries([...projects.values()].flatMap((p) => (p.logbookVersion ? [[p.info.id, p.logbookVersion]] : []))),
      servers: Object.fromEntries([...projects.values()].flatMap((p) => (p.servers.length ? [[p.info.id, p.servers]] : []))),
      documents: Object.fromEntries([...projects.values()].flatMap((p) => (p.documents.length ? [[p.info.id, p.documents.map((d) => ({ ...d, agent_id: p.heirs.get(d.agent_id ?? '') ?? d.agent_id }))]] : []))),
      assets: { logos: listFiles(join(assetsDir, 'logos')), models: listFiles(join(assetsDir, 'models')) },
      ...(serverVersion && { version: serverVersion }),
      ...(updates.available && { update: updates.available }),
    };
    return JSON.stringify(message);
  };

  const lookForServers = (): void => {
    try {
      assignServers([...projects.values()], localServers());
    } catch (error) {
      // /proc changes under our feet; the next round tries again.
      console.warn(`Cannot look for local servers: ${describeError(error)}`);
    }
  };
  const lookForTitles = async (): Promise<void> => {
    links = await sessionLinks(new Date(Date.now() - DAY_MS), options.titlesFile);
    for (const project of projects.values()) {
      project.links = links;
      link(project);
    }
    const threadsOf = (p: Watched): string[] => [...p.agents.values()].flatMap((a) => a.thread_id ?? []);
    const titles = await threadTitles([...projects.values()].flatMap(threadsOf), options.titlesFile);
    for (const project of projects.values()) {
      project.titles = new Map(threadsOf(project).flatMap((id) => (titles.has(id) ? [[id, titles.get(id)!] as const] : [])));
    }
    schedule();
  };
  const look = (): void => {
    for (const project of projects.values()) {
      // Documents are only looked for where somebody is in the office, so that idle projects cost nothing.
      if (!project.view.some((a) => effectiveState(a) !== 'home')) continue;
      // The watcher now and then misses a file that is removed right after it was written.
      scan(project);
      project.tracker.walk(() => authorOf(project));
      project.documents = project.tracker.list(project.info.id);
    }
    if (clients.clients.size) {
      lookForServers();
      void lookForTitles();
    }
    schedule();
  };

  // shortcut: generating and growing block the event loop (up to ~650 ms on a loaded machine). It only
  // happens when the seating changes, after the statuses went out; use a worker thread if that hurts.
  const publishOffice = (project: Watched, office: Office): void => {
    const { id } = project.info;
    const version = createHash('sha256').update(JSON.stringify(office)).digest('hex').slice(0, 12);
    if (version === project.office?.version) return;
    const message = JSON.stringify({ type: 'office', project: id, version, office } satisfies OfficeMessage);
    project.office = { version, message };
    for (const [client, open] of viewing) if (open === id && client.readyState === WebSocket.OPEN) client.send(message);
  };
  const teamsIn = (project: Watched) =>
    teamsOf(project.view, (a) => Date.parse(project.log.firstSeen(a.id) ?? a.worked_at));
  const updateOffice = (project: Watched): void => {
    const { id, path } = project.info;
    if (projects.get(id) !== project || project.replaced || dirKey(path) !== project.key) return;
    project.seating = seatingKey(project.view);
    try {
      const teams = teamsIn(project);
      project.racks = racksFor(project);
      const office = seatedOffice(path, teams, catalog, opened.has(id) && teams.length > 0, project.racks, project.heirs);
      project.officeError = undefined;
      if (office) publishOffice(project, office);
    } catch (error) {
      const text = describeError(error);
      if (project.officeError !== text) console.warn(`No office update for ${path}: ${(project.officeError = text)}`);
    }
  };
  /** One office per event-loop turn, so that messages get through in between. */
  const seatNext = (): void => {
    const [project] = unseated;
    if (!project) return;
    unseated.delete(project);
    updateOffice(project);
    if (unseated.size) setImmediate(seatNext);
  };

  /** The open project's office, thrown away for a new one. */
  const renewOffice = (client: WebSocket, id: string): void => {
    const project = projects.get(id);
    if (!project || viewing.get(client) !== id || project.replaced || dirKey(project.info.path) !== project.key) return;
    if (Date.now() - project.newOfficeAt < NEW_OFFICE_EVERY_MS) return;
    project.newOfficeAt = Date.now();
    try {
      arrange(project);
      project.seating = seatingKey(project.view);
      project.racks = racksFor(project);
      const office = newOffice(project.info.path, teamsIn(project), catalog, project.racks);
      if (office) publishOffice(project, office);
    } catch (error) {
      console.warn(`No new office for ${project.info.path}: ${describeError(error)}`);
    }
    // Counted from the end: a second click waits in the queue while a slow machine builds.
    project.newOfficeAt = Date.now();
  };

  const openProject = (client: WebSocket, id: string): void => {
    const project = projects.get(id);
    if (!project) return;
    viewing.set(client, id);
    opened.add(id);
    const before = project.office?.version;
    if (!before || project.seating !== seatingKey(project.view) || racksFor(project) > project.racks) updateOffice(project);
    // A changed office has already gone to every viewer.
    if (project.office && project.office.version === before) client.send(project.office.message);
  };

  const flush = (): void => {
    timer = undefined;
    for (const project of dirty) scan(project);
    dirty.clear();
    // Also without a file change: agents go home just by time passing.
    const idle = !unseated.size;
    for (const project of projects.values()) {
      // Also without a file change: a session that went home hands its name and desk to its successor.
      arrange(project);
      if (seatingKey(project.view) !== project.seating || racksFor(project) > project.racks) unseated.add(project);
    }
    if (idle && unseated.size) setImmediate(seatNext);
    const message = snapshot();
    if (message === lastSent) return;
    lastSent = message;
    for (const client of clients.clients) if (client.readyState === WebSocket.OPEN) client.send(message);
  };
  const schedule = (): void => {
    timer ??= setTimeout(flush, DEBOUNCE_MS);
  };
  const updates = createUpdateChecker({
    currentVersion: serverVersion,
    packaged,
    enabled: false,
    baseUrl: options.updateCheck?.baseUrl,
    initialDelayMs: options.updateCheck?.initialDelayMs,
    intervalMs: options.updateCheck?.intervalMs,
    timeoutMs: options.updateCheck?.timeoutMs,
    onChange: schedule,
  });

  const refresh = (): void => {
    let current: ProjectInfo[];
    try {
      const config = loadConfig();
      openWithT3 = config.openWithT3;
      updates.setEnabled(config.checkUpdates);
      current = listProjects(config);
      configError = '';
    } catch (error) {
      if (configError !== (error as Error).message) console.warn((configError = (error as Error).message));
      return;
    }
    checkT3();
    const ids = new Set(current.map((info) => info.id));
    for (const [id, project] of projects) {
      if (ids.has(id)) continue;
      void project.watcher.close();
      dirty.delete(project);
      projects.delete(id);
    }
    for (const info of current) {
      const key = dirKey(info.path);
      const existing = projects.get(info.id);
      if (existing) {
        if (key && !existing.replaced && existing.key === key) {
          existing.info = info;
          existing.tasks = existing.readTasks(info.name);
          existing.logbookVersion = existing.logbook.version();
          continue;
        }
        void existing.watcher.close();
        dirty.delete(existing);
        projects.delete(info.id);
      }
      if (!key) continue;
      const dir = join(info.path, AGENTS_DIR);
      // Watch the project folder but ignore everything except .agent-office/agents/*, so the tree
      // (node_modules included) is never watched. Watching the missing agents folder itself is unreliable.
      const watcher = watch(info.path, {
        depth: 2,
        followSymlinks: false,
        ignorePermissionErrors: true,
        ignored: (path) => {
          const rest = relative(info.path, path);
          return !(rest === '' || rest === '.agent-office' || rest === AGENTS_DIR || dirname(rest) === AGENTS_DIR);
        },
      });
      const readTasks = taskReader(info.path);
      const logbook = logbookReader(info.path);
      const project: Watched = {
        info, dir, key, replaced: false, watcher, agents: new Map(), warned: new Set(),
        log: new ProjectLog(info.path), readTasks, tasks: readTasks(info.name), logbook, logbookVersion: logbook.version(),
        seating: '[]', racks: 0, view: [], people: new People(info.path), heirs: new Map(), holds: new Map(), titles: new Map(), links, newOfficeAt: 0, tracker: new DocumentTracker(realPath(info.path)), documents: [], servers: [],
      };
      const changed = (): void => {
        if (projects.get(info.id) !== project) return;
        dirty.add(project);
        schedule();
      };
      watcher.on('all', changed).on('ready', changed);
      watcher.on('raw', () => {
        if (projects.get(info.id) !== project || project.replaced) return;
        if (dirKey(info.path) !== project.key) {
          project.replaced = true;
          dirty.add(project);
          schedule();
        }
      });
      watcher.on('error', (error) => console.warn(`Watch error in ${dir}: ${(error as Error).message}`));
      projects.set(info.id, project);
      scan(project);
    }
    schedule();
  };

  const serveFile = (req: IncomingMessage, res: ServerResponse, base: string, path: string): void => {
    const file = resolve(base, `.${path}`);
    let size: number;
    try {
      if (!file.startsWith(base + sep) || path.includes('\0')) throw new Error('outside');
      const stat = statSync(file);
      if (!stat.isFile()) throw new Error('not a file');
      size = stat.size;
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found\n');
      return;
    }
    const type = extname(file).toLowerCase();
    res.writeHead(200, {
      // An SVG opened by itself must not run its scripts as our page.
      ...(type === '.svg' && { 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }),
      ...(type === '.html' && { 'content-security-policy': "frame-ancestors 'none'" }),
      'content-type': MIME[type] ?? 'application/octet-stream',
      'content-length': size,
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-cache',
    });
    if (req.method === 'HEAD') res.end();
    else createReadStream(file).on('error', () => res.destroy()).pipe(res);
  };

  /** Only documents of the current list, checked again now. */
  const serveDocument = (req: IncomingMessage, res: ServerResponse, project: Watched): void => {
    const asked = new URL(req.url!, 'http://localhost').searchParams.get('id');
    const document = project.documents.find((d) => d.id === asked);
    const file = document && openDocument(realPath(project.info.path), document.path);
    if (!file) return void res.writeHead(404).end();
    if (file === 'large') return void res.writeHead(413).end();
    const pdf = document!.kind === 'pdf';
    res.writeHead(200, {
      'content-type': pdf ? 'application/pdf' : 'text/plain; charset=utf-8',
      'content-length': file.size,
      'content-disposition': 'inline',
      // The browser's PDF viewer needs its own plug-in and styles; a `sandbox` would switch it off.
      'content-security-policy': pdf
        ? "default-src 'none'; object-src 'self'; style-src 'unsafe-inline'; frame-ancestors 'self'"
        : "default-src 'none'; sandbox; frame-ancestors 'self'",
      'cross-origin-resource-policy': 'same-origin',
      'x-content-type-options': 'nosniff',
      'cache-control': 'no-store',
    });
    if (req.method === 'HEAD' || !file.size) {
      closeSync(file.fd);
      return void res.end();
    }
    // `end` keeps a file that grows meanwhile to the announced length.
    createReadStream('', { fd: file.fd, start: 0, end: file.size - 1 }).on('error', () => res.destroy()).pipe(res);
  };

  /** Another user of this computer, a foreign name for us, or another site's page loading from us. */
  const refused = (req: IncomingMessage): boolean => {
    const { headers } = req;
    // A link that somebody clicks may lead here; anything a foreign page loads by itself may not.
    const embedded = headers['sec-fetch-site'] === 'cross-site' &&
      !(headers['sec-fetch-mode'] === 'navigate' && headers['sec-fetch-dest'] === 'document');
    return !peers.get(req.socket) || embedded || !LOCAL_HOST.test(headers.host ?? '');
  };

  const settingsHeaders = {
    'content-type': MIME['.json'],
    'cache-control': 'no-store',
    'cross-origin-resource-policy': 'same-origin',
    'x-content-type-options': 'nosniff',
  };

  /** Reads or updates server-side settings from our own page only. */
  const serveSettings = (req: IncomingMessage, res: ServerResponse): void => {
    const { origin } = req.headers;
    const site = req.headers['sec-fetch-site'];
    if (site && site !== 'same-origin') return void res.writeHead(403).end('Forbidden\n');
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (origin && !origins.test(origin)) return void res.writeHead(403).end('Forbidden\n');
      try {
        const { openWithT3: t3Value, checkUpdates } = loadConfig();
        openWithT3 = t3Value;
        updates.setEnabled(checkUpdates);
        const body = JSON.stringify({ openWithT3: t3Value, checkUpdates });
        res.writeHead(200, settingsHeaders);
        res.end(req.method === 'HEAD' ? undefined : body);
      } catch {
        res.writeHead(500, settingsHeaders).end(JSON.stringify({ error: 'Invalid config file' }));
      }
      return;
    }
    if (req.method !== 'PUT') return void res.writeHead(405, { allow: 'GET, HEAD, PUT' }).end();
    // State changes require our own Origin and JSON, so another local port or form cannot trigger them.
    if (!origin || !origins.test(origin)) return void res.writeHead(403).end('Forbidden\n');
    if (!/^application\/json\b/i.test(req.headers['content-type'] ?? '')) return void res.writeHead(415).end();
    void readJsonBody(req, MAX_SETTINGS_BYTES).then((body) => {
      if (typeof body !== 'object' || body === null || Array.isArray(body)) {
        return void res.writeHead(400, settingsHeaders).end(JSON.stringify({ error: 'Expected a JSON object' }));
      }
      const input = body as Record<string, unknown>;
      const hasT3 = 'openWithT3' in input;
      const hasUpdates = 'checkUpdates' in input;
      if (!hasT3 && !hasUpdates) {
        return void res.writeHead(400, settingsHeaders).end(JSON.stringify({ error: 'Expected "openWithT3" or "checkUpdates"' }));
      }
      if (hasT3 && typeof input.openWithT3 !== 'boolean') {
        return void res.writeHead(400, settingsHeaders).end(JSON.stringify({ error: '"openWithT3" must be true or false' }));
      }
      if (hasUpdates && typeof input.checkUpdates !== 'boolean') {
        return void res.writeHead(400, settingsHeaders).end(JSON.stringify({ error: '"checkUpdates" must be true or false' }));
      }
      try {
        const config = loadConfig();
        const nextT3 = hasT3 ? (input.openWithT3 as boolean) : config.openWithT3;
        const nextUpdates = hasUpdates ? (input.checkUpdates as boolean) : config.checkUpdates;
        saveConfig({ ...config, openWithT3: nextT3, checkUpdates: nextUpdates });
        openWithT3 = nextT3;
        if (!nextT3) cancelOpen();
        updates.setEnabled(nextUpdates);
        res.writeHead(200, settingsHeaders).end(JSON.stringify({ openWithT3: nextT3, checkUpdates: nextUpdates }));
      } catch {
        res.writeHead(500, settingsHeaders).end(JSON.stringify({ error: 'Could not save config' }));
      }
    }, (error: { status?: number }) => {
      if (res.writableEnded) return;
      const status = error.status === 413 ? 413 : 400;
      res.writeHead(status, status === 413 ? { connection: 'close' } : settingsHeaders).end();
    });
  };

  const server = createServer((req, res) => {
    if (refused(req)) return void res.writeHead(403).end('Forbidden\n');
    let path: string;
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0]!);
    } catch {
      return void res.writeHead(400).end();
    }
    if (path === '/api/settings') return serveSettings(req, res);
    if (path.startsWith('/api/golden-name/')) {
      if (req.method !== 'POST') return void res.writeHead(405, { allow: 'POST' }).end();
      const { origin, 'sec-fetch-site': site } = req.headers;
      if (!origin || !origins.test(origin) || (site && site !== 'same-origin')) return void res.writeHead(403).end();
      const project = projects.get(path.slice('/api/golden-name/'.length));
      const id = new URL(req.url!, 'http://localhost').searchParams.get('id');
      const agent = project?.view.find((a) => a.id === id && a.golden);
      if (!project || !agent) return void res.writeHead(404).end();
      const first = project.log.seeGoldenName(agent.name);
      res.writeHead(200, settingsHeaders).end(JSON.stringify(first));
      if (first) schedule();
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') return void res.writeHead(405).end();
    if (path === '/api/health') {
      res.writeHead(200, { 'content-type': MIME['.json'] });
      // Proves to the command line that this is the server of its state file.
      const nonce = new URL(req.url!, 'http://localhost').searchParams.get('nonce');
      const proof = nonce && /^[0-9a-f]{32}$/.test(nonce) ? proofOf(token, nonce, bound, process.pid) : undefined;
      res.end(JSON.stringify({ app: 'agent-office', pid: process.pid, proof }));
    } else if (path.startsWith('/api/history/')) {
      const project = projects.get(path.slice('/api/history/'.length));
      if (!project) return void res.writeHead(404).end();
      const asked = Date.parse(new URL(req.url!, 'http://localhost').searchParams.get('since') ?? '');
      // A little more than a day, so that work already running at the start of the period is known.
      const oldest = Date.now() - DAY_MS - 60 * 60_000;
      res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(project.log.since(Number.isFinite(asked) ? Math.max(asked, oldest) : oldest)));
    } else if (path.startsWith('/api/document/')) {
      const { origin } = req.headers;
      if (origin && !origins.test(origin)) return void res.writeHead(403).end('Forbidden\n');
      const project = projects.get(path.slice('/api/document/'.length));
      if (!project) return void res.writeHead(404).end();
      serveDocument(req, res, project);
    } else if (path.startsWith('/api/logbook/')) {
      const project = projects.get(path.slice('/api/logbook/'.length));
      if (!project) return void res.writeHead(404).end();
      const query = new URL(req.url!, 'http://localhost').searchParams;
      const limit = Math.trunc(Number(query.get('limit') ?? 20));
      res.writeHead(200, { 'content-type': MIME['.json'], 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
      res.end(JSON.stringify(logPage(project.logbook.entries(), {
        before: query.get('before') ?? undefined,
        limit: limit >= 1 ? Math.min(limit, 200) : 20,
        q: query.get('q') ?? undefined,
        agent: query.get('agent') ?? undefined,
      })));
    } else if (path.startsWith('/assets/')) serveFile(req, res, assetsDir, path.slice('/assets'.length));
    else serveFile(req, res, webDir, path === '/' ? '/index.html' : path);
  });

  // While the client is surely still there, and before it is heard.
  server.on('connection', (socket) => peers.set(socket, peerAllowed(socket, bound, options.uid)));

  server.on('upgrade', (req, socket, head) => {
    const { origin } = req.headers;
    if (req.url?.split('?')[0] !== '/ws' || refused(req) || (origin && !origins.test(origin))) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
      return;
    }
    clients.handleUpgrade(req, socket, head, (client) => {
      cancelOpen();
      client.on('error', () => client.terminate());
      client.on('close', () => viewing.delete(client));
      client.on('message', (data) => {
        let message: Partial<BrowserMessage> | null;
        try {
          message = JSON.parse(String(data));
        } catch {
          return;
        }
        if (typeof message?.project !== 'string') return;
        if (message.type === 'open') openProject(client, message.project);
        else if (message.type === 'new-office') renewOffice(client, message.project);
      });
      lookForServers();
      client.send(snapshot());
      void lookForTitles();
      schedule();
    });
  });

  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(options.port, '127.0.0.1', done);
  });
  bound = (server.address() as AddressInfo).port;
  origins = ownOrigin(bound);
  token = writeState(bound);
  t3 = new T3Watcher(Date.now());
  refresh();
  const interval = setInterval(refresh, REFRESH_MS);
  const looking = setInterval(look, LOOK_MS);

  return {
    port: bound,
    watched: () => [...projects.values()].flatMap((p) => Object.keys(p.watcher.getWatched())),
    async close() {
      removeState(bound, token);
      cancelOpen();
      updates.stop();
      clearInterval(interval);
      clearInterval(looking);
      clearTimeout(timer);
      const watchers = [...projects.values()].map((p) => p.watcher.close());
      projects.clear();
      for (const client of clients.clients) client.terminate();
      server.closeAllConnections();
      await Promise.all([...watchers, new Promise((done) => server.close(done))]);
    },
  };
}
