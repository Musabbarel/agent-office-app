// The listening TCP ports of the current user's own processes, read from /proc (docs/extras.md 13).
// Command lines and environments are only looked at here; nothing of them leaves this module.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, readlinkSync } from 'node:fs';
import { basename, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRegular } from './config.ts';

export interface Listening {
  id: string;
  port: number;
  name: string;
  /** Real path of the folder the process works in. */
  cwd: string;
  started_at: string;
  /** The hook id of the session whose environment the process inherited. */
  session?: string;
}

const CLI_DIR = fileURLToPath(new URL('../cli/', import.meta.url));
/** Linux has used 100 ticks per second on every architecture Node runs on. */
const TICKS = 100;

/** Programs that listen for their own purposes: browsers, editors, language servers, AI tools. */
const TOOL_PROGRAM = /^(chrome|chromium|chrome_crashpad|google-chrome.*|firefox|librewolf|zen|brave.*|msedge|vivaldi.*|opera|electron|code|code-insiders|codium|cursor|windsurf|zed|zed-editor|idea|webstorm|pycharm|goland|clion|rider|claude|codex|gemini|antigravity|t3|agent-office|adb|gopls|rust-analyzer|clangd)$/i;
const TOOL_ARGUMENT = /language[-_]?server|languageserver|tsserver|pylance|[/\\](claude-code|@openai[/\\]codex|@google[/\\]gemini-cli|\.vscode[^/\\]*|\.cursor[^/\\]*)[/\\]|--type=(renderer|utility|gpu-process)/i;
/** Node's inspector and Vite's separate hot-reload socket are never the server itself. */
const SIDE_PORT = (port: number): boolean => (port >= 9229 && port <= 9239) || port === 24678;

const KNOWN: [RegExp, string][] = [
  [/^vite$/, 'Vite'], [/^next(-server\b.*)?$/, 'Next.js'], [/^(nuxt|nuxi)$/, 'Nuxt'], [/^astro$/, 'Astro'],
  [/^webpack(-dev-server)?$/, 'Webpack'], [/^parcel$/, 'Parcel'], [/^(start-)?storybook$/, 'Storybook'], [/^remix(-serve)?$/, 'Remix'],
  [/^ng$/, 'Angular'], [/^react-scripts$/, 'React'], [/^svelte-kit$/, 'SvelteKit'], [/^wrangler$/, 'Wrangler'],
  [/^http\.server$/, 'Python http.server'], [/^flask$/, 'Flask'], [/^uvicorn$/, 'Uvicorn'], [/^gunicorn$/, 'Gunicorn'],
  [/^manage\.py$/, 'Django'], [/^rails$/, 'Rails'], [/^jekyll$/, 'Jekyll'], [/^hugo$/, 'Hugo'], [/^(http-server|serve)$/, 'Static server'],
];

export function knownTool(argv: string[]): string | undefined {
  for (const arg of argv.slice(0, 4)) {
    // `next` renames its process to "next-server (v15.0.0)".
    const word = arg.startsWith('next-server') ? arg : basename(arg).replace(/\.(c|m)?js$/, '');
    const found = KNOWN.find(([pattern]) => pattern.test(word));
    if (found) return found[1];
  }
}

const read = (file: string): string => {
  try {
    return readFileSync(file, 'utf8');
  } catch {
    return '';
  }
};

const link = (file: string): string => {
  try {
    return readlinkSync(file);
  } catch {
    return '';
  }
};

const clean = (text: string): string => text.replace(/[\p{Cc}\p{Cf}]+/gu, '').trim().slice(0, 40);

/** The name in the nearest package.json, looking no higher than a few folders up. */
function packageName(cwd: string): string {
  for (let folder = cwd, up = 0; up < 4; up++) {
    let text = '';
    try {
      text = readRegular(join(folder, 'package.json'), 256 * 1024);
    } catch {
      // Missing, too large or not a regular file.
    }
    if (text) {
      try {
        const { name } = JSON.parse(text);
        return typeof name === 'string' ? clean(name) : '';
      } catch {
        return '';
      }
    }
    folder = resolve(folder, '..');
  }
  return '';
}

export interface TcpRow {
  /** As the kernel prints them: hex, in little-endian words. */
  address: string;
  port: number;
  peer: string;
  peerPort: number;
  state: string;
  uid: number;
  inode: string;
}

/** The TCP sockets of this network namespace; null where the tables cannot be read. */
export function tcpRows(files = ['/proc/net/tcp', '/proc/net/tcp6']): TcpRow[] | null {
  const rows: TcpRow[] = [];
  let readable = false;
  for (const file of files) {
    const [, ...lines] = read(file).split('\n');
    readable ||= lines.length > 0;
    for (const line of lines) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10) continue;
      const [address = '', port = ''] = fields[1]!.split(':');
      const [peer = '', peerPort = ''] = fields[2]!.split(':');
      rows.push({ address, port: parseInt(port, 16), peer, peerPort: parseInt(peerPort, 16), state: fields[3]!, uid: Number(fields[7]), inode: fields[9]! });
    }
  }
  return readable ? rows : null;
}

/** Sockets listening on a loopback or wildcard address that belong to this user, by inode. */
export function listeningSockets(uid: number): Map<string, number> {
  const found = new Map<string, number>();
  for (const row of tcpRows() ?? []) {
    if (row.state !== '0A' || row.uid !== uid) continue;
    // Little-endian words: 127.x ends in 7F; `::`, `::1` and IPv4-mapped loopback.
    const local = /^(0{8}|[0-9A-F]{6}7F|0{32}|0{24}01000000|0{16}FFFF0000[0-9A-F]{6}7F)$/.test(row.address);
    if (local) found.set(row.inode, row.port);
  }
  return found;
}

/** Which process holds each socket; kept so that /proc/<pid>/fd is only read for new sockets. */
const owners = new Map<string, number>();

/** When a process started, in clock ticks since boot. */
const startTicks = (pid: number): number => {
  const stat = read(`/proc/${pid}/stat`);
  return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[19]);
};

function findOwners(sockets: Map<string, number>): void {
  for (const [inode, pid] of owners) if (!sockets.has(inode) || !link(`/proc/${pid}/cwd`)) owners.delete(inode);
  const missing = new Set([...sockets.keys()].filter((inode) => !owners.has(inode)));
  if (!missing.size) return;
  const best = new Map<string, [pid: number, started: number]>();
  for (const name of readdirSync('/proc')) {
    if (!/^\d+$/.test(name)) continue;
    let fds: string[];
    try {
      // Fails for other users' processes.
      fds = readdirSync(`/proc/${name}/fd`);
    } catch {
      continue;
    }
    for (const fd of fds) {
      const inode = /^socket:\[(\d+)\]$/.exec(link(`/proc/${name}/fd/${fd}`))?.[1];
      if (!inode || !missing.has(inode)) continue;
      // Workers share their parent's socket: the oldest process is the server.
      const started = startTicks(Number(name));
      if (started < (best.get(inode)?.[1] ?? Infinity)) best.set(inode, [Number(name), started]);
    }
  }
  for (const [inode, [pid]] of best) owners.set(inode, pid);
}

function sessionOf(pid: number): string | undefined {
  for (const entry of read(`/proc/${pid}/environ`).split('\0')) {
    const match = /^(CLAUDE_CODE_SESSION_ID|CODEX_THREAD_ID)=(.+)$/.exec(entry);
    if (match) {
      const prefix = match[1] === 'CODEX_THREAD_ID' ? 'codex' : 'claude';
      return `${prefix}-${createHash('sha256').update(match[2]!).digest('hex').slice(0, 12)}`;
    }
  }
}

/** Empty everywhere but on Linux. */
export function localServers(): Listening[] {
  if (process.platform !== 'linux') return [];
  const sockets = listeningSockets(process.getuid!());
  findOwners(sockets);
  const [low = 32768, high = 60999] = read('/proc/sys/net/ipv4/ip_local_port_range').split(/\s+/).map(Number);
  const boot = Number(/^btime (\d+)/m.exec(read('/proc/stat'))?.[1]) * 1000;
  const found = new Map<string, Listening>();
  for (const [inode, port] of sockets) {
    const pid = owners.get(inode);
    if (!pid || pid === process.pid || SIDE_PORT(port)) continue;
    const cwd = link(`/proc/${pid}/cwd`);
    const argv = read(`/proc/${pid}/cmdline`).split('\0').filter(Boolean);
    if (!cwd || !argv.length) continue;
    const program = basename(argv[0]!.split(' ')[0]!);
    const comm = read(`/proc/${pid}/comm`).trim();
    if (TOOL_PROGRAM.test(program) || TOOL_PROGRAM.test(comm) || argv.some((a) => TOOL_ARGUMENT.test(a))) continue;
    // Another Agent Office, started from this source tree or package.
    if (argv.slice(1, 4).some((a) => /\.[tj]s$/.test(a) && resolve(cwd, a).startsWith(CLI_DIR.endsWith(sep) ? CLI_DIR : CLI_DIR + sep))) continue;
    const tool = knownTool(argv);
    // Helpers ask the system for any free port; a server meant to be visited rarely sits up there.
    if (!tool && port >= low && port <= high) continue;
    const ticks = startTicks(pid);
    found.set(`${pid}:${port}`, {
      id: createHash('sha256').update(`${pid}:${ticks}:${port}`).digest('hex').slice(0, 12),
      port,
      name: tool ?? (packageName(cwd) || clean(program)),
      cwd,
      started_at: new Date(boot + (ticks / TICKS) * 1000).toISOString(),
      session: sessionOf(pid),
    });
  }
  return [...found.values()].sort((a, b) => a.started_at.localeCompare(b.started_at) || a.port - b.port);
}
