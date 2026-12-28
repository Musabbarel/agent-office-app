// The systemd user service that `init` sets up, and whether this installation uses it.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { configDir } from '../server/config.ts';
import { REPO_DIR } from '../server/server.ts';

export const SERVICE = 'agent-office.service';
export const UNIT_MARKER = '# Managed by Agent Office';

/** Arguments are paths, so they are quoted and `%` and `$` are escaped for systemd. */
const quote = (value: string): string =>
  /^[\w/.@+-]+$/.test(value) ? value : `"${value.replace(/[\\"]/g, '\\$&').replaceAll('%', '%%').replaceAll('$', '$$$$')}"`;

export function unitFile(command: string[], environment: Record<string, string> = {}): string {
  return [
    UNIT_MARKER,
    '[Unit]',
    'Description=Agent Office, a live office for your AI coding agents',
    '',
    '[Service]',
    ...Object.entries(environment).map(([name, value]) => `Environment=${quote(`${name}=${value}`)}`),
    `ExecStart=${command.map(quote).join(' ')}`,
    'Restart=on-failure',
    'RestartSec=2',
    '',
    '[Install]',
    'WantedBy=default.target',
    '',
  ].join('\n');
}

/** What `init` did for this user, so that `deinit` can undo exactly that. */
export interface InitRecord {
  installDir: string;
  service: boolean;
  /** A unit file that `init` wrote. A packaged unit is not listed. */
  unit?: string;
  tools: string[];
  root?: string;
  /** Folders that did not exist before. */
  dirs: string[];
  /** The config file as it was, or `null` when there was none. */
  config: string | null;
  createdHome: boolean;
  createdLog: boolean;
}

export const recordFile = (): string => join(configDir(), 'init.json');

export function readRecord(): InitRecord | undefined {
  try {
    return JSON.parse(readFileSync(recordFile(), 'utf8')) as InitRecord;
  } catch {
    return undefined;
  }
}

/** Only for the installation that ran `init`: a checkout next to it keeps starting its own server. */
export function serviceInUse(): boolean {
  const record = readRecord();
  return !!record?.service && record.installDir === REPO_DIR;
}

export const systemctl = (...args: string[]): boolean =>
  spawnSync('systemctl', ['--user', ...args, ...(['daemon-reload', 'show-environment'].includes(args[0]!) ? [] : [SERVICE])], {
    stdio: 'ignore',
    timeout: 20_000,
  }).status === 0;
