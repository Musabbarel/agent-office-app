// `npx agent-office-app`: npx runs from a temporary cache and hooks need a lasting path, so this copies
// itself to where `install.sh --user` and install.ps1 install, then runs `init` from there.
import { spawnSync } from 'node:child_process';
import { chmodSync, cpSync, existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { compareVersions } from '../server/updates.ts';

export const NPM_NAME = 'agent-office-app';

/** What the installed app consists of, as in the release archives. */
const PARTS = ['dist', 'assets', 'docs', 'share', 'README.md', 'LICENSE', 'THIRD-PARTY-NOTICES.md'];

const pacmanOwns = (env: NodeJS.ProcessEnv): boolean => spawnSync('pacman', ['-Qq', 'agent-office'], { env, stdio: 'ignore' }).status === 0;

export interface NpxOptions {
  /** The folder of the running package. */
  from: string;
  noBrowser?: boolean;
  dryRun?: boolean;
  env?: NodeJS.ProcessEnv;
  home?: string;
  platform?: NodeJS.Platform;
  log?: (line: string) => void;
  pacmanHas?: (env: NodeJS.ProcessEnv) => boolean;
  /** Runs a program and returns its exit status. */
  run?: (command: string, args: string[], env?: NodeJS.ProcessEnv) => number | null;
}

export function installFolder(env: NodeJS.ProcessEnv = process.env, home = homedir(), platform = process.platform): string {
  const data = platform === 'win32' ? env.LOCALAPPDATA || join(home, 'AppData', 'Local') : env.XDG_DATA_HOME || join(home, '.local', 'share');
  return join(data, 'agent-office');
}

const manifestOf = (dir: string): Record<string, unknown> | undefined => {
  try {
    return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  } catch {
    return undefined;
  }
};

const wait = (ms: number): void => void Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Windows refuses to rename a folder for a moment after a program in it has ended. */
function move(from: string, to: string): void {
  for (let i = 1; ; i++) {
    try {
      return renameSync(from, to);
    } catch (error) {
      if (i === 10) throw error;
      wait(200);
    }
  }
}

// Same edit of the user's PATH as install.ps1; the folder comes in an environment variable, so nothing needs quoting.
const ADD_TO_PATH = `$d = $env:AGENT_OFFICE_BIN
$r = [Microsoft.Win32.Registry]::CurrentUser.OpenSubKey('Environment', $true)
$parts = @([string]$r.GetValue('Path', '', 'DoNotExpandEnvironmentNames') -split ';' | Where-Object { $_.Trim() })
if (-not ($parts | Where-Object { $_.TrimEnd('\\') -ieq $d })) { $r.SetValue('Path', (($parts + $d) -join ';'), 'ExpandString') }`;

export function npxInstall(options: NpxOptions): void {
  const { from } = options;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const log = options.log ?? console.log;
  const run =
    options.run ?? ((command: string, args: string[], extra?: NodeJS.ProcessEnv) => spawnSync(command, args, { stdio: 'inherit', env: extra ?? env }).status);
  const win = platform === 'win32';
  const pacmanHas = options.pacmanHas ?? pacmanOwns;

  const own = manifestOf(from)!;
  const version = String(own.version);
  const dest = installFolder(env, home, platform);
  log(`Agent Office ${version}: copying itself to ${dest} and running \`agent-office init\`.`);

  if (platform === 'linux' && pacmanHas(env)) {
    log('Agent Office is already installed by pacman. Nothing was changed; run `agent-office init` to set it up.');
    return;
  }
  if (!win && process.getuid?.() === 0) throw new Error('Run this as your own user, without sudo.');
  const installed = existsSync(dest) ? manifestOf(dest) : undefined;
  if (existsSync(dest) && installed?.name !== 'agent-office') throw new Error(`${dest} exists and is not an Agent Office installation.`);
  if (installed && compareVersions(String(installed.version), version) > 0) {
    log(`Agent Office ${String(installed.version)} is installed, which is newer. Nothing was changed.`);
    return;
  }
  const bin = join(home, '.local', 'bin');
  const link = join(bin, 'agent-office');
  if (!win && lstatSync(link, { throwIfNoEntry: false })?.isSymbolicLink() === false) {
    throw new Error(`${link} exists and is not a link; nothing was changed.`);
  }
  if (options.dryRun) return log('Nothing is changed (--dry-run).');

  const next = `${dest}.new`;
  const old = `${dest}.old`;
  rmSync(next, { recursive: true, force: true });
  mkdirSync(next, { recursive: true });
  for (const part of PARTS) if (existsSync(join(from, part))) cpSync(join(from, part), join(next, part), { recursive: true });
  const { description, license, repository, type, engines } = own;
  const manifest = { name: 'agent-office', version, description, license, repository, type, bin: { 'agent-office': 'dist/cli/main.js' }, engines };
  writeFileSync(join(next, 'package.json'), `${JSON.stringify(manifest, null, 2)}\n`);
  if (win) {
    mkdirSync(join(next, 'bin'));
    writeFileSync(join(next, 'bin', 'agent-office.cmd'), '@echo off\r\nnode "%~dp0..\\dist\\cli\\main.js" %*\r\n');
  } else chmodSync(join(next, 'dist', 'cli', 'main.js'), 0o755);

  // Moved aside in one step, so that a file still in use leaves the old installation whole.
  rmSync(old, { recursive: true, force: true });
  if (installed) {
    if (win) {
      run(process.execPath, [join(dest, 'dist', 'cli', 'main.js'), 'stop']);
      process.chdir(tmpdir());
    }
    move(dest, old);
  }
  try {
    move(next, dest);
  } catch (error) {
    if (installed) move(old, dest);
    throw error;
  }
  try {
    rmSync(old, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  } catch {
    log(`Could not remove ${old}; delete it later.`);
  }
  log(`Installed ${dest}`);

  const main = join(dest, 'dist', 'cli', 'main.js');
  if (win) {
    const shims = join(dest, 'bin');
    if (env.AGENT_OFFICE_SKIP_USER_PATH !== '1') {
      const childEnv = Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== 'psmodulepath'));
      if (run('powershell', ['-NoProfile', '-Command', ADD_TO_PATH], { ...childEnv, AGENT_OFFICE_BIN: shims }) !== 0) {
        log(`Could not add ${shims} to your PATH; add it yourself.`);
      } else log('Open a new terminal to type `agent-office`.');
    }
  } else {
    mkdirSync(bin, { recursive: true });
    rmSync(`${link}.new`, { force: true });
    symlinkSync(main, `${link}.new`);
    renameSync(`${link}.new`, link);
    if (!(env.PATH ?? '').split(delimiter).includes(bin)) log(`Add ${bin} to your PATH to type \`agent-office\`.`);
  }

  if (run(process.execPath, [main, 'init', ...(options.noBrowser ? ['--no-browser'] : [])]) !== 0) throw new Error('`agent-office init` failed.');
}
