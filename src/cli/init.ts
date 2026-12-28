// `init`: the first run of an installation, for one user, without questions. `deinit` undoes it.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { foundTools, hasHooks, hookFiles, setupHooks } from '../hooks/setup.ts';
import { TOOLS, type Tool } from '../hooks/map.ts';
import { configDir, isDirectory, loadConfig, privateDir, realPath, saveConfig } from '../server/config.ts';
import { REPO_DIR } from '../server/server.ts';
import { readRecord, recordFile, SERVICE, systemctl, UNIT_MARKER, unitFile, type InitRecord } from './service.ts';
import { shell, wrapperHere } from './shell.ts';

const PACKAGED_UNIT = `/usr/lib/systemd/user/${SERVICE}`;

const userUnit = (): string => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'systemd', 'user', SERVICE);
const read = (file: string): string | undefined => (existsSync(file) ? readFileSync(file, 'utf8') : undefined);

/** `dir` and those of its parents that do not exist yet. */
function missing(dir: string): string[] {
  return existsSync(dir) ? [] : [dir, ...missing(dirname(dir))];
}

/** Where the unit comes from: the package's own, or one written for this user. */
function planUnit(): { file: string; content?: string } | undefined {
  // The service does not see the shell's environment, so what moves our files or the tools' is written into it.
  const environment = Object.fromEntries(
    ['AGENT_OFFICE_HOME'].flatMap((name) => (process.env[name] ? [[name, process.env[name]!]] : [])),
  );
  if (REPO_DIR === '/usr/lib/agent-office/' && !Object.keys(environment).length && existsSync(PACKAGED_UNIT)) return { file: PACKAGED_UNIT };
  const file = userUnit();
  const existing = read(file);
  if (existing !== undefined && !existing.startsWith(UNIT_MARKER)) return undefined;
  const main = fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './main.ts' : './main.js', import.meta.url));
  return { file, content: unitFile([process.execPath, main, 'start'], environment) };
}

interface Actions {
  dryRun: boolean;
  stop: () => Promise<void>;
}

export async function init({ dryRun, open, stop }: Actions & { open: () => Promise<void> }): Promise<void> {
  const config = loadConfig(); // An invalid config stops here, before anything is changed.
  const before = readRecord();
  const tools = foundTools();
  const added = tools.filter((tool) => !hasHooks(tool));
  const projects = join(homedir(), '.t3', 'projects');
  const addRoot = isDirectory(projects) && !config.roots.some((root) => realPath(root) === realPath(projects));
  const unit = systemctl('show-environment') ? planUnit() : undefined;

  if (dryRun) {
    console.log('Nothing is changed (--dry-run). `agent-office init` would:');
    for (const tool of tools) console.log(`  set up ${tool} hooks in ${hookFiles(tool).join(', ')}`);
    if (!tools.length) console.log('  set up no hooks: no supported tool found');
    if (addRoot) console.log(`  add ${projects} as a project root`);
    console.log(unit ? `  enable and start the user service (${unit.file})` : '  start the server in the background (no systemd user service)');
    console.log('  open the office');
    return;
  }

  const record: InitRecord = before ?? {
    installDir: REPO_DIR,
    service: false,
    tools: [],
    dirs: [],
    config: read(join(configDir(), 'config.json')) ?? null,
    createdHome: !existsSync(configDir()),
    createdLog: !existsSync(join(configDir(), 'server.log')),
  };
  record.installDir = REPO_DIR;
  const wanted = [...added.flatMap(hookFiles), ...(unit?.content === undefined ? [] : [unit.file])];
  record.dirs = [...new Set([...record.dirs, ...wanted.flatMap((file) => missing(dirname(file)))])];
  record.tools = [...new Set([...record.tools, ...added])];
  if (addRoot) record.root = projects;
  const save = (): void => {
    privateDir(configDir());
    writeFileSync(recordFile(), `${JSON.stringify(record, null, 2)}\n`, { mode: 0o600 });
  };
  // Saved before each step, so that `deinit` also undoes a run that broke off.
  save();

  if (tools.length) {
    const { messages, ok } = setupHooks('setup');
    console.log(messages.join('\n'));
    if (!ok) process.exitCode = 1;
  } else console.log('No supported AI tool found yet. Install one and run `agent-office init` again.');

  if (addRoot) {
    saveConfig({ ...config, roots: [...config.roots, projects] });
    console.log(`Added ${projects} as a project root.`);
  }

  // A server from an older version or started by hand must make way.
  await stop();
  record.service = false;
  if (unit) {
    if (unit.content !== undefined) {
      mkdirSync(dirname(unit.file), { recursive: true });
      writeFileSync(unit.file, unit.content);
      record.unit = unit.file;
      save();
      console.log(`Wrote ${unit.file}`);
    }
    record.service = systemctl('daemon-reload') && systemctl('enable') && systemctl('restart');
    save();
    console.log(record.service ? 'Enabled and started the user service agent-office.' : 'The user service did not start; starting in the background instead.');
  } else console.log('No systemd user service here: the server runs in the background until you log out. `agent-office open` starts it again.');
  save();
  await open();

  console.log(`
What you have to do now:
  Restart the AI tools that are already running, so that they load the hooks.
  Codex: run /hooks and trust the new hooks; they are skipped until then.
Add projects:  agent-office add-root ~/code   or   agent-office add ~/work/shop
Open again:    agent-office open
Undo this:     agent-office deinit`);
}

/** With `purge`, also removes hooks and the t3 wrapper that run this installation but were set up by hand. */
export async function deinit({ dryRun, purge, stop }: Actions & { purge: boolean }): Promise<void> {
  const record = readRecord();
  const own = record?.installDir === REPO_DIR;
  const tools = TOOLS.filter((tool) => record?.tools.includes(tool) || (purge && hasHooks(tool, true)));
  const wrapper = purge && wrapperHere();
  if (!record && !tools.length && !wrapper) return console.log('Nothing to undo: `agent-office init` was not run.');

  if (dryRun) {
    console.log('Nothing is changed (--dry-run). `agent-office deinit` would:');
    if (record?.service) console.log('  stop and disable the user service');
    console.log('  stop the server');
    if (record?.unit) console.log(`  remove ${record.unit}`);
    for (const tool of tools) console.log(`  remove the ${tool} hooks from ${hookFiles(tool).join(', ')}`);
    if (record?.root) console.log(`  remove the project root ${record.root}`);
    if (wrapper) console.log('  remove the t3 function');
    return;
  }

  if (record?.service) systemctl('disable', '--now');
  // A config file that became invalid must not keep the hooks from being removed.
  await stop().catch((error: Error) => console.log(error.message));
  if (record?.unit && read(record.unit)?.startsWith(UNIT_MARKER)) {
    rmSync(record.unit);
    systemctl('daemon-reload');
    console.log(`Removed ${record.unit}`);
  }
  if (tools.length) {
    const { messages, ok } = setupHooks('uninstall', tools as Tool[]);
    console.log(messages.join('\n'));
    if (!ok) process.exitCode = 1;
  }
  if (wrapper) console.log(shell('uninstall').messages.join('\n'));
  if (record) undoFiles(record);
  if (record && !own) console.log(`Note: init was run by another installation, in ${record.installDir}`);
  console.log('Done. Your project folders and their .agent-office folders are untouched.');
}

function undoFiles(record: InitRecord): void {
  const file = join(configDir(), 'config.json');
  if (record.root && existsSync(file)) {
    try {
      const config = loadConfig();
      saveConfig({ ...config, roots: config.roots.filter((root) => root !== record.root) });
      const now = loadConfig();
      const untouched = record.config === null ? { port: now.port, roots: [], projects: [] } : JSON.parse(record.config);
      const same = isDeepStrictEqual(now, { port: now.port, roots: [], projects: [], openWithT3: true, checkUpdates: true, ...untouched });
      if (same && record.config === null) rmSync(file);
      else if (same) writeFileSync(file, record.config!);
      console.log(`Removed the project root ${record.root}`);
    } catch (error) {
      console.log((error as Error).message);
    }
  }
  rmSync(recordFile(), { force: true });
  // Left behind by a server that was killed.
  for (const name of existsSync(configDir()) ? readdirSync(configDir()) : []) {
    if (/^server-\d+\.json$/.test(name)) rmSync(join(configDir(), name), { force: true });
  }
  if (record.createdLog) rmSync(join(configDir(), 'server.log'), { force: true });
  // The server's list of office styles in use; only kept when the folder was there before us.
  if (record.createdHome) rmSync(join(configDir(), 'offices.json'), { force: true });
  // Deepest first, and only what is empty.
  for (const dir of [...record.dirs, ...(record.createdHome ? [configDir()] : [])].sort((a, b) => b.length - a.length)) {
    try {
      rmdirSync(dir);
    } catch {
      // Not empty or already gone.
    }
  }
}
