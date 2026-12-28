// `agent-office update`: checks the latest release and runs the platform installer.
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { realPath } from '../server/config.ts';
import { REPO_DIR } from '../server/server.ts';
import { RELEASE_KEYS } from '../shared/release-keys.ts';
import { compareVersions, fetchLatestVersion, readPackage, resolveBaseUrl } from '../server/updates.ts';
import { sha256, verifySums } from './release.ts';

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
  /** Trusted release keys; for tests. */
  keys?: readonly string[];
}

/** True when this installation lives in the per-user data directory (`install.sh --user`). */
export function isUserInstall(installDir: string, env: NodeJS.ProcessEnv = process.env, home = homedir()): boolean {
  const dataHome = env.XDG_DATA_HOME || join(home, '.local', 'share');
  return realPath(installDir) === realPath(join(dataHome, 'agent-office'));
}

async function download(url: string, what = 'Installer'): Promise<Buffer> {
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
    throw new Error(`Could not download ${what.toLowerCase()} from ${url}: ${(error as Error).message}`);
  }
  if (!response.ok || !response.body) {
    await response.body?.cancel().catch(() => {});
    throw new Error(`Could not download ${what.toLowerCase()} from ${url} (HTTP ${response.status}).`);
  }
  const length = Number(response.headers.get('content-length'));
  if (Number.isFinite(length) && length > MAX_INSTALLER_BYTES) {
    await response.body.cancel().catch(() => {});
    throw new Error(`${what} from ${url} is larger than expected.`);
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
      throw new Error(`${what} from ${url} is larger than expected.`);
    }
    chunks.push(value);
  }
  const data = Buffer.concat(chunks);
  if (!data.toString('utf8').trim()) throw new Error(`${what} from ${url} is empty.`);
  return data;
}

/** The release's file list, only if a trusted key signed it and it is for this newer version. */
async function signedSums(baseUrl: string, latest: string, installed: string, keys: readonly string[]) {
  try {
    const sums = await download(`${baseUrl}/SHA256SUMS`, 'SHA256SUMS');
    const signature = await download(`${baseUrl}/SHA256SUMS.sig`, 'Signature');
    const release = verifySums(sums, signature.toString('utf8'), keys);
    if (release.version !== latest || compareVersions(release.version, installed) <= 0) {
      throw new Error(`SHA256SUMS is for version ${release.version}, but latest.txt says ${latest} and ${installed} is installed.`);
    }
    return { sums, files: release.files };
  } catch (error) {
    throw new Error(`Update refused, nothing was run or installed. ${(error as Error).message}`);
  }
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
  const keys = options.keys ?? RELEASE_KEYS;
  const signed = keys.length ? await signedSums(baseUrl, latest, installed, keys) : undefined;
  const script = await download(`${baseUrl}/${scriptName}`);
  if (signed && sha256(script) !== signed.files.get(scriptName)) {
    throw new Error(`Update refused, nothing was run or installed. ${scriptName} is not the signed one.`);
  }

  const dir = mkdtempSync(join(tmpdir(), 'agent-office-update-'));
  try {
    if (!windows) chmodSync(dir, 0o700);
    const scriptPath = join(dir, scriptName);
    writeFileSync(scriptPath, script, { mode: 0o600 });
    const sumsPath = join(dir, 'SHA256SUMS');
    if (signed) writeFileSync(sumsPath, signed.sums, { mode: 0o600 });

    const command = windows ? 'powershell' : 'sh';
    const args = windows
      ? ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath, ...(options.noBrowser ? ['-NoBrowser'] : [])]
      : [
          scriptPath,
          ...(isUserInstall(installDir, env, home) ? ['--user'] : []),
          ...(options.noBrowser ? ['--no-browser'] : []),
        ];

    // PowerShell 7 passes its module path on, and Windows PowerShell 5.1 then fails to load its own modules.
    const childEnv = windows ? Object.fromEntries(Object.entries(env).filter(([name]) => name.toLowerCase() !== 'psmodulepath')) : { ...env };
    // The installer checks the package against this list instead of the .sha256 next to the download.
    if (signed) childEnv.AGENT_OFFICE_SUMS = sumsPath;
    else delete childEnv.AGENT_OFFICE_SUMS;
    const result = runInstaller(command, args, childEnv);
    if (result.error) throw new Error(`Could not run ${command}: ${result.error.message}`);
    if (result.status !== 0) {
      throw new Error(`Installer exited with status ${result.status ?? result.signal ?? 1}.`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
