// `agent-office update`: checks the latest release and runs the platform installer.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { realPath } from '../server/config.ts';
import { REPO_DIR } from '../server/server.ts';
import { compareVersions, fetchLatestVersion, readPackage, resolveBaseUrl } from '../server/updates.ts';

const MAX_INSTALLER_BYTES = 512 * 1024;
const INSTALLER_TIMEOUT_MS = 30_000;
const USER_AGENT = 'agent-office';

export interface InstallerResult {
  status: number | null;
  signal?: NodeJS.Signals | null;
  error?: Error;
}

export interface UpdateOptions {
  check?: boolean;
  noBrowser?: boolean;
  installDir?: string;
  baseUrl?: string;
  platform?: NodeJS.Platform;
  env?: NodeJS.ProcessEnv;
  home?: string;
  log?: (line: string) => void;
  runInstaller?: (command: string, args: string[], env: NodeJS.ProcessEnv) => InstallerResult;
}

/** True when this installation lives in the per-user data directory (`install.sh --user`). */
export function isUserInstall(installDir: string, env: NodeJS.ProcessEnv = process.env, home = homedir()): boolean {
  const dataHome = env.XDG_DATA_HOME || join(home, '.local', 'share');
  return realPath(installDir) === realPath(join(dataHome, 'agent-office'));
}

async function downloadScript(url: string): Promise<string> {
  let response: Response;
  try {
    response = await fetch(url, {
      method: 'GET',
      headers: { 'user-agent': USER_AGENT },
      redirect: 'follow',
      credentials: 'omit',
      signal: AbortSignal.timeout(INSTALLER_TIMEOUT_MS),
    });
  } catch (error) {
    throw new Error(`Could not download installer from ${url}: ${(error as Error).message}`);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Could not download installer from ${url} (HTTP ${response.status}).`);
  }
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_INSTALLER_BYTES) {
    await response.body.cancel().catch(() => {});
    throw new Error(`Installer from ${url} is larger than expected.`);
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_INSTALLER_BYTES) {
      await reader.cancel().catch(() => {});
      throw new Error(`Installer from ${url} is larger than expected.`);
    }
    chunks.push(value);
  }
  const text = Buffer.concat(chunks).toString('utf8');
  if (!text.trim()) throw new Error(`Installer from ${url} is empty.`);
  return text;
}

const defaultRunInstaller = (command: string, args: string[], env: NodeJS.ProcessEnv): InstallerResult =>
  spawnSync(command, args, { stdio: 'inherit', env });

export async function update(options: UpdateOptions = {}): Promise<void> {
  const installDir = options.installDir ?? REPO_DIR;
  const env = options.env ?? process.env;
  const home = options.home ?? homedir();
  const platform = options.platform ?? process.platform;
  const log = options.log ?? console.log;
  const runInstaller = options.runInstaller ?? defaultRunInstaller;

  const { version: installed, packaged } = readPackage(installDir);
  if (!packaged) {
    log(`Installed: ${installed}`);
    log('This is a source checkout. Update with `git pull`.');
    return;
  }

  const baseUrl = resolveBaseUrl(options.baseUrl, env);
  const latest = await fetchLatestVersion({ baseUrl });
  if (!latest) throw new Error(`Could not check the latest version from ${baseUrl}.`);

  log(`Installed: ${installed}`);
  log(`Latest:    ${latest}`);

  const diff = compareVersions(latest, installed);
  if (diff <= 0) {
    log(diff === 0 ? 'Already up to date.' : 'Already up to date (installed version is newer than the latest release).');
    return;
  }
  if (options.check) {
    log(`Update available: ${installed} -> ${latest}. Run \`agent-office update\` to install it.`);
    return;
  }

  const windows = platform === 'win32';
  const scriptName = windows ? 'install.ps1' : 'install.sh';
  const scriptText = await downloadScript(`${baseUrl}/${scriptName}`);

  const dir = mkdtempSync(join(tmpdir(), 'agent-office-update-'));
  try {
    if (!windows) chmodSync(dir, 0o700);
    const scriptPath = join(dir, scriptName);
    writeFileSync(scriptPath, scriptText, { mode: 0o600 });

    const command = windows ? 'powershell' : 'sh';
    const args = windows
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath]
      : [
          scriptPath,
          ...(isUserInstall(installDir, env, home) ? ['--user'] : []),
          ...(options.noBrowser ? ['--no-browser'] : []),
        ];

    const result = runInstaller(command, args, env);
    if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
    if (result.status !== 0) {
      throw new Error(`Installer exited with status ${result.status ?? result.signal ?? 1}.`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
