#!/usr/bin/env node
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, openSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { setupHooks } from '../hooks/setup.ts';
import { absolutePath, configDir, isDirectory, listProjects, loadConfig, privateDir, realPath, saveConfig } from '../server/config.ts';
import { REPO_DIR, startServer, WEB_DIR } from '../server/server.ts';
import { askHealth, legacyServer, trustedServer } from '../server/trust.ts';
import { demo } from './demo.ts';
import { deinit, init } from './init.ts';
import { serviceInUse, systemctl } from './service.ts';
import { launchesT3App, shell } from './shell.ts';

const HELP = `Usage: agent-office <command>

  init [--no-browser] [--dry-run] First run: hooks, projects, background service, open the office
  deinit [--dry-run]             Undo what init did
  start [--port n]               Run the server in the foreground
  open [--port n] [--no-browser] Start the server in the background if needed and open the office
  stop [--port n]                Stop the server
  add <path> [--name n]          Add a project folder
  remove <path>                  Remove a project folder
  add-root <path>                Add a folder whose subfolders are all projects
  remove-root <path>             Remove such a folder
  list                           Show the configuration and projects
  demo [--port n]                Run a simulated office
  shell install|uninstall        Make typing \`t3\` also open the office
  setup [tool ...]               Add status hooks to claude-code, codex, antigravity, gemini-cli
  uninstall [tool ...]           Remove those hooks
  help                           Show this help
  --version                      Print the version`;

interface Flags {
  port?: string;
  name?: string;
  'no-browser'?: boolean;
  'dry-run'?: boolean;
  purge?: boolean;
}

const fail = (message: string): never => {
  throw new Error(message);
};

function parsePort(value: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const port = Number(value);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fail(`Invalid port: ${value}`);
}
const portFrom = (flags: Flags): number => parsePort(flags.port) ?? loadConfig().port;

const webBuilt = (): boolean => existsSync(join(WEB_DIR, 'index.html'));

/** Builds into a private folder and renames it, so concurrent calls cannot see half a build. */
function buildWeb(): void {
  if (webBuilt()) return;
  const vite = join(REPO_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!existsSync(vite)) fail(`The web app is not built. Run "npm install && npm run build" in ${REPO_DIR}`);
  console.log('Building the web app...');
  const temp = `${WEB_DIR}.tmp-${process.pid}`;
  try {
    const result = spawnSync(process.execPath, [vite, 'build', '--outDir', temp, '--emptyOutDir'], {
      cwd: REPO_DIR,
      stdio: 'inherit',
    });
    if (result.status === 0 && !webBuilt()) {
      rmSync(WEB_DIR, { recursive: true, force: true });
      renameSync(temp, WEB_DIR);
    }
  } catch (error) {
    if (!webBuilt()) throw error;
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
  if (!webBuilt()) fail(`Building the web app failed. Run "npm run build" in ${REPO_DIR}`);
}

/** The pid of our own server on this port, of this version or of the one before. */
const running = async (port: number): Promise<number | undefined> => (await trustedServer(port)) ?? (await legacyServer(port));

const portBusy = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const probe = createServer()
      .once('error', (error: NodeJS.ErrnoException) => done(error.code === 'EADDRINUSE'))
      .listen(port, '127.0.0.1', () => probe.close(() => done(false)));
  });

const sleep = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const portTaken = (port: number): string =>
  `Port ${port} is used by another program. Choose another one with --port or in ${join(configDir(), 'config.json')}`;

function openBrowser(url: string): void {
  const [command, ...args] =
    process.platform === 'darwin'
      ? ['open', url]
      : process.platform === 'win32'
        ? ['rundll32', 'url.dll,FileProtocolHandler', url]
        : ['xdg-open', url];
  spawn(command!, args, { detached: true, stdio: 'ignore' })
    .on('error', () => console.log(`Could not open a browser. Visit ${url}`))
    .unref();
}

async function start(_args: string[], flags: Flags): Promise<void> {
  const port = portFrom(flags);
  if (!webBuilt()) fail(`The web app is not built. Run "npm run build" in ${REPO_DIR}`);
  const server = await startServer({ port }).catch(async (error: NodeJS.ErrnoException) => {
    if (error.code !== 'EADDRINUSE') throw error;
    return fail((await running(port)) ? `Agent Office is already running on port ${port}.` : portTaken(port));
  });
  console.log(`Agent Office: http://localhost:${server.port}`);
  const stop = (): void => void server.close().then(() => process.exit(0));
  process.once('SIGINT', stop).once('SIGTERM', stop);
}

async function open(_args: string[], flags: Flags): Promise<void> {
  const port = portFrom(flags);
  const url = `http://localhost:${port}`;
  if (!(await trustedServer(port))) {
    // A server from before the upgrade cannot prove itself, so it makes way for this one.
    if (await legacyServer(port)) await stop([], { port: String(port) });
    // Ask again: a simultaneous `open` may have taken the port just now.
    if ((await portBusy(port)) && !(await trustedServer(port))) fail(portTaken(port));
    buildWeb();
    privateDir(configDir());
    const logFile = join(configDir(), 'server.log');
    // The service runs on the configured port, so another --port is served by a process of its own.
    const byService = serviceInUse() && port === loadConfig().port && systemctl('start');
    let exited = 0;
    if (!byService) {
      const log = openSync(logFile, 'a', 0o600);
      spawn(process.execPath, [fileURLToPath(import.meta.url), 'start', '--port', String(port)], {
        cwd: configDir(),
        detached: true,
        stdio: ['ignore', log, log],
        windowsHide: true,
      })
        .on('exit', () => (exited = Date.now()))
        .unref();
    }
    const deadline = Date.now() + 15_000;
    while (!(await trustedServer(port))) {
      // Our child may exit because another `open` won the race, so allow that server a moment.
      if (Date.now() > deadline || (exited && Date.now() - exited > 2000)) fail(`The server did not start. See ${byService ? 'journalctl --user -u agent-office' : logFile}`);
      await sleep(100);
    }
  }
  console.log(`Agent Office: ${url}`);
  if (!flags['no-browser']) openBrowser(url);
}

async function stop(_args: string[], flags: Flags): Promise<void> {
  const port = portFrom(flags);
  const pid = await running(port);
  const foreign = !pid && !!(await askHealth(port));
  // Also stops a service that is still starting or waiting to restart.
  if (serviceInUse() && port === loadConfig().port) systemctl('stop');
  if (foreign) return console.log(`The server on port ${port} cannot be shown to be yours, so it was not stopped.`);
  if (!pid) return console.log(`Agent Office is not running on port ${port}.`);
  // Unless the service has already ended it.
  if ((await running(port)) === pid) process.kill(pid);
  for (let i = 0; i < 50 && (await askHealth(port)); i++) await sleep(100);
  console.log('Agent Office stopped.');
}

function add([path]: string[], flags: Flags): void {
  const folder = path ? realPath(path) : fail('Usage: agent-office add <path> [--name n]');
  if (!isDirectory(folder)) fail(`Not a folder: ${folder}`);
  const config = loadConfig();
  const name = flags.name ?? config.projects.find((p) => realPath(p.path) === folder)?.name;
  config.projects = config.projects.filter((p) => realPath(p.path) !== folder);
  config.projects.push(name ? { path: folder, name } : { path: folder });
  saveConfig(config);
  console.log(`Added ${folder}`);
}

function remove([path]: string[]): void {
  const folder = path ? realPath(path) : fail('Usage: agent-office remove <path>');
  const config = loadConfig();
  const kept = config.projects.filter((p) => realPath(p.path) !== folder);
  if (kept.length !== config.projects.length) {
    saveConfig({ ...config, projects: kept });
    console.log(`Removed ${folder}`);
  }
  if (listProjects({ ...config, projects: kept }).some((p) => p.path === folder)) {
    console.log(`${folder} is still shown because it is inside a root (see "agent-office list").`);
  } else if (kept.length === config.projects.length) fail(`Not a registered project: ${folder}`);
}

function addRoot([path]: string[]): void {
  const folder = path ? absolutePath(path) : fail('Usage: agent-office add-root <path>');
  if (!isDirectory(folder)) fail(`Not a folder: ${folder}`);
  const config = loadConfig();
  if (config.roots.some((root) => realPath(root) === realPath(folder))) return console.log(`Already a root: ${folder}`);
  config.roots.push(folder);
  saveConfig(config);
  console.log(`Added root ${folder}`);
}

function removeRoot([path]: string[]): void {
  const folder = path ? realPath(path) : fail('Usage: agent-office remove-root <path>');
  const config = loadConfig();
  const roots = config.roots.filter((root) => realPath(root) !== folder);
  if (roots.length === config.roots.length) fail(`Not a root: ${folder}`);
  saveConfig({ ...config, roots });
  console.log(`Removed root ${folder}`);
}

function list(): void {
  const config = loadConfig();
  console.log(`Port: ${config.port}`);
  console.log(`Roots:${config.roots.map((root) => `\n  ${root}`).join('') || ' none'}`);
  const projects = listProjects(config);
  console.log(`Projects:${projects.map((p) => `\n  ${p.name}  ${p.path}`).join('') || ' none'}`);
}

function shellCommand([action]: string[]): void {
  if (action !== 'install' && action !== 'uninstall') fail('Usage: agent-office shell install|uninstall');
  const { messages, ok } = shell(action as 'install' | 'uninstall');
  console.log(messages.join('\n'));
  if (!ok) process.exitCode = 1;
}

function hooksCommand(action: 'setup' | 'uninstall', tools: string[]): void {
  const { messages, ok } = setupHooks(action, tools);
  console.log(messages.join('\n'));
  if (!ok) process.exitCode = 1;
}

/** `init` and `deinit` stop whatever runs, without reporting that nothing did. */
async function stopIfRunning(flags: Flags): Promise<void> {
  if (await running(portFrom(flags))) await stop([], flags);
}

// New commands go here and in HELP.
const COMMANDS: Record<string, (args: string[], flags: Flags) => unknown> = {
  start,
  open,
  stop,
  add,
  remove,
  'add-root': addRoot,
  'remove-root': removeRoot,
  list,
  demo: async (_args, flags) => {
    buildWeb();
    await demo(parsePort(flags.port));
  },
  shell: shellCommand,
  setup: (args) => hooksCommand('setup', args),
  uninstall: (args) => hooksCommand('uninstall', args),
  init: (_args, flags) => init({ dryRun: !!flags['dry-run'], open: () => open([], flags), stop: () => stopIfRunning(flags) }),
  deinit: (_args, flags) => deinit({ dryRun: !!flags['dry-run'], purge: !!flags.purge, stop: () => stopIfRunning(flags) }),
  help: () => console.log(HELP),
};

async function run(argv: string[]): Promise<void> {
  // Called by the `t3` wrapper with t3's own arguments, which must not be parsed as ours.
  if (argv[0] === 't3-hook') {
    if (launchesT3App(argv.slice(1))) await open([], {});
    return;
  }
  const { values, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      port: { type: 'string' },
      name: { type: 'string' },
      'no-browser': { type: 'boolean' },
      'dry-run': { type: 'boolean' },
      // Used when the package is removed: also removes hooks and the t3 wrapper set up by hand.
      purge: { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.version) return console.log(JSON.parse(readFileSync(join(REPO_DIR, 'package.json'), 'utf8')).version);
  const [name = 'help', ...args] = positionals;
  const command = COMMANDS[values.help ? 'help' : name];
  if (!command) fail(`Unknown command: ${name}\n\n${HELP}`);
  // Older Node starts this file but not the hooks, which would then fail without a word. Removing still works.
  const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
  if (['init', 'setup', 'start', 'open', 'demo'].includes(name) && (major < 22 || (major === 22 && minor < 1))) {
    fail(`Agent Office needs Node.js 22.1 or newer, but ${process.execPath} is ${process.versions.node}. With nvm or similar, switch to a newer one (or to the system's) and run this again.`);
  }
  await command!(args, values);
}

run(process.argv.slice(2)).catch((error: Error) => {
  console.error(error.message);
  process.exitCode = 1;
});
