// Whom the server answers, and which server the command line may trust (Linux and macOS; on Windows the
// system offers no cheap, UAC-safe way to ask who owns a localhost socket, so every local account can read).
import { spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import type { Socket } from 'node:net';
import { basename, join, resolve } from 'node:path';
import { configDir, privateDir } from './config.ts';
import { listeningSockets, tcpRows, type TcpRow } from './local.ts';

/** Written by the running server, readable by its owner only. */
export const stateFile = (port: number): string => join(configDir(), `server-${port}.json`);

/** What the server answers to `?nonce=`: it knows the token without ever sending it. */
export const proofOf = (token: string, nonce: string, port: number, pid: number): string =>
  createHmac('sha256', token).update(`${nonce}:${port}:${pid}`).digest('hex');

let cachedSid: string | undefined;
const tightenedDirs = new Set<string>();

function windowsSid(): string {
  if (cachedSid) return cachedSid;
  const out = spawnSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', timeout: 5000, windowsHide: true });
  const sid = out.status === 0 ? /"(S-1-5-[\d-]+)"/.exec(out.stdout)?.[1] : undefined;
  if (!sid) throw new Error('Could not determine the current Windows user SID');
  return (cachedSid = sid);
}

/** Strips inherited grants so only SYSTEM, Administrators and the current user can read `path`. */
export function restrictWindowsAcl(path: string, directory = false): void {
  const sid = windowsSid();
  const rights = directory ? '(OI)(CI)(F)' : '(F)';
  const res = spawnSync(
    'icacls',
    [path, '/inheritance:r', '/grant:r', `*S-1-5-18:${rights}`, `*S-1-5-32-544:${rights}`, `*${sid}:${rights}`],
    { stdio: 'ignore', timeout: 5000, windowsHide: true },
  );
  if (res.status !== 0) throw new Error(`Could not restrict permissions on ${path}`);
}

export function writeState(port: number): string {
  const token = randomBytes(32).toString('hex');
  const dir = configDir();
  const created = privateDir(dir);
  // As privateDir: an existing folder is tightened only if it is ours by name. The file gets its own ACL anyway.
  if (process.platform === 'win32' && (created !== undefined || basename(dir) === '.agent-office') && !tightenedDirs.has(dir)) {
    restrictWindowsAcl(dir, true);
    tightenedDirs.add(dir);
  }
  const temp = `${stateFile(port)}.${process.pid}.tmp`;
  rmSync(temp, { force: true });
  writeFileSync(temp, `${JSON.stringify({ pid: process.pid, port, token })}\n`, { flag: 'wx', mode: 0o600 });
  if (process.platform === 'win32') restrictWindowsAcl(temp);
  renameSync(temp, stateFile(port));
  return token;
}

const readState = (port: number): { pid?: unknown; token?: unknown } => {
  try {
    return JSON.parse(readFileSync(stateFile(port), 'utf8')) ?? {};
  } catch {
    return {};
  }
};

export function removeState(port: number, token: string): void {
  if (readState(port).token === token) rmSync(stateFile(port), { force: true });
}

/** Whatever says it is Agent Office on this port. Not to be trusted by itself. */
export async function askHealth(port: number, nonce?: string): Promise<{ pid: unknown; proof?: unknown } | undefined> {
  try {
    const query = nonce ? `?nonce=${nonce}` : '';
    const response = await fetch(`http://127.0.0.1:${port}/api/health${query}`, { signal: AbortSignal.timeout(1000) });
    const body = (await response.json()) as { app?: string; pid: unknown; proof?: unknown };
    return body.app === 'agent-office' ? body : undefined;
  } catch {
    return undefined;
  }
}

function psUid(pid: number): number | undefined {
  const out = spawnSync('/bin/ps', ['-o', 'uid=', '-p', String(pid)], { encoding: 'utf8', timeout: 2000 });
  if (out.status !== 0) return undefined;
  const uid = Number.parseInt(out.stdout.trim(), 10);
  return Number.isInteger(uid) ? uid : undefined;
}

/** A process id that is safe to signal: one process, never a group, and ours. */
function ownPid(pid: unknown): pid is number {
  // `kill` with 0 or -1 would reach every process of the user.
  if (!Number.isInteger(pid) || (pid as number) <= 1) return false;
  if (process.platform === 'linux') {
    try {
      return statSync(`/proc/${pid}`).uid === process.getuid!();
    } catch {
      return false;
    }
  }
  if (process.platform === 'darwin') return psUid(pid as number) === process.getuid!();
  try {
    process.kill(pid as number, 0);
    return true;
  } catch {
    return false;
  }
}

/** The pid of the server on this port, if it proves that it holds the token of our state file. */
export async function trustedServer(port: number): Promise<number | undefined> {
  const { pid, token } = readState(port);
  if (typeof token !== 'string' || !ownPid(pid)) return undefined;
  const nonce = randomBytes(16).toString('hex');
  const answer = await askHealth(port, nonce);
  return answer?.proof === proofOf(token, nonce, port, pid) ? pid : undefined;
}

/** Whether the process runs Agent Office's command line with `start` or `demo`. */
function runsAgentOffice(pid: number): boolean {
  try {
    const argv = readFileSync(`/proc/${pid}/cmdline`, 'utf8').split('\0');
    const cwd = readlinkSync(`/proc/${pid}/cwd`);
    return argv.slice(1, 4).some((arg, i) => {
      if (!arg || arg.startsWith('-') || !['start', 'demo'].includes(argv[i + 2] ?? '')) return false;
      // `/usr/bin/agent-office` and `~/.local/bin/agent-office` are links to main.js.
      const script = realpathSync(resolve(cwd, arg));
      return /\/cli\/main\.[tj]s$/.test(script) &&
        JSON.parse(readFileSync(resolve(script, '../../../package.json'), 'utf8')).name === 'agent-office';
    });
  } catch {
    return false;
  }
}

/**
 * A server of the version before the token, so that an upgrade can stop it (Linux only): the process
 * is ours, runs Agent Office and is the one listening on the port.
 */
export async function legacyServer(port: number): Promise<number | undefined> {
  if (process.platform !== 'linux') return undefined;
  const answer = await askHealth(port);
  const pid = answer?.pid;
  if (!ownPid(pid) || !runsAgentOffice(pid)) return undefined;
  const sockets = listeningSockets(process.getuid!());
  try {
    const holds = readdirSync(`/proc/${pid}/fd`).some((fd) => {
      try {
        const inode = /^socket:\[(\d+)\]$/.exec(readlinkSync(`/proc/${pid}/fd/${fd}`))?.[1];
        return !!inode && sockets.get(inode) === port;
      } catch {
        return false;
      }
    });
    return holds ? pid : undefined;
  } catch {
    return undefined;
  }
}

/** An IPv4 address as /proc/net/tcp prints it. */
const hexOf = (address: string): string =>
  address.split('.').reverse().map((part) => Number(part).toString(16).padStart(2, '0')).join('').toUpperCase();

/** Whether the client end of a connection to our port is `uid`'s or root's; undefined if not listed. */
export function peerVerdict(rows: TcpRow[], address: string, port: number, serverPort: number, uid: number): boolean | undefined {
  const [client, server] = [hexOf(address), hexOf('127.0.0.1')];
  const is = (hex: string, wanted: string): boolean => hex === wanted || hex === `0000000000000000FFFF0000${wanted}`;
  const row = rows.find((r) => r.port === port && r.peerPort === serverPort && is(r.address, client) && is(r.peer, server));
  if (!row) return undefined;
  // A socket its program has closed is listed as root's, with no inode: that proves nothing.
  return row.inode !== '0' && row.state !== '06' && (row.uid === uid || row.uid === 0);
}

/** Client PID from macOS `netstat -anv -p tcp` output: 0 for a closed/unowned row, undefined if absent. */
export function darwinPeerPid(netstat: string, address: string, port: number, serverPort: number): number | undefined {
  const clean = address.replace(/^::ffff:/i, '');
  const local = `${clean}.${port}`;
  const peer = `${clean.includes(':') ? '::1' : '127.0.0.1'}.${serverPort}`;
  for (const line of netstat.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 7 || !fields[0]!.startsWith('tcp') || fields[3] !== local || fields[4] !== peer) continue;
    const state = fields[5]!;
    if (state === 'TIME_WAIT' || state === 'CLOSED') return 0;
    // macOS 13+ prints `name:pid` after state (where `name` may contain spaces); older macOS prints numeric rhiwat, shiwat, pid.
    const rest = fields.slice(6).join(' ');
    const tagged = /:(\d+)(?:\s|$)/.exec(rest);
    if (tagged) return Number(tagged[1]);
    if (fields.length >= 9 && /^\d+$/.test(fields[8]!)) return Number(fields[8]);
  }
  return undefined;
}

let unchecked = false;

/** Asked once per connection. Never locks the owner out: what cannot be looked up is allowed. */
export function peerAllowed(socket: Socket, serverPort: number, uid = process.getuid?.()): boolean {
  const { remoteAddress, remotePort } = socket;
  if (process.platform === 'linux' && uid !== undefined && remoteAddress && remotePort) {
    // Reading a table takes a few milliseconds, and a client of 127.0.0.1 is nearly always in the first.
    for (const table of ['/proc/net/tcp', '/proc/net/tcp6', '/proc/net/tcp', '/proc/net/tcp6']) {
      const rows = tcpRows([table]);
      const verdict = rows && peerVerdict(rows, remoteAddress, remotePort, serverPort, uid);
      if (typeof verdict === 'boolean') return verdict;
    }
  }
  if (process.platform === 'darwin' && uid !== undefined && remoteAddress && remotePort) {
    const out = spawnSync('/usr/sbin/netstat', ['-anv', '-p', 'tcp'], { encoding: 'utf8', timeout: 2000 });
    if (out.status === 0) {
      const pid = darwinPeerPid(out.stdout, remoteAddress, remotePort, serverPort);
      if (pid === 0) return false;
      if (pid !== undefined) {
        const owner = psUid(pid);
        if (owner !== undefined) return owner === uid || owner === 0;
      }
    }
  }
  if (!unchecked) console.warn('Cannot tell which user a connection comes from: other users of this computer are not kept out.');
  unchecked = true;
  return true;
}
