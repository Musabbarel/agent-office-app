import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { isUserInstall, update } from '../src/cli/update.ts';
import { loadConfig, saveConfig } from '../src/server/config.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import { compareVersions, fetchLatestVersion, isNewerVersion, parseVersion, readPackage } from '../src/server/updates.ts';
import type { ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { createVersionReload, isUpdateVisible, releaseUrl, type StorageLike } from '../web/update.ts';
import { put, tempDir } from './helpers.ts';

let base: string;
let office: OfficeServer | undefined;
let fakeServer: Server | undefined;
const sockets: WebSocket[] = [];

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

async function startFakeReleaseServer(
  handler: (req: IncomingMessage, res: ServerResponse) => void,
): Promise<{ url: string; close: () => Promise<void> }> {
  const srv = createServer(handler);
  fakeServer = srv;
  await new Promise<void>((done) => srv.listen(0, '127.0.0.1', done));
  const { port } = srv.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((done) => {
      srv.closeAllConnections();
      srv.close(() => done());
    }),
  };
}

const sendHttp = (
  port: number,
  method: string,
  path: string,
  headers: Record<string, string> = {},
  body?: string,
) =>
  new Promise<{ status: number; body: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port, method, path, headers }, (res) => {
      let text = '';
      res.on('data', (chunk) => (text += chunk));
      res.on('end', () => done({ status: res.statusCode!, body: text }));
    });
    req.on('error', fail);
    if (body !== undefined) req.write(body);
    req.end();
  });

function connectSnapshot(port: number): { snapshots: Snapshot[]; ready: Promise<Snapshot> } {
  const snapshots: Snapshot[] = [];
  let resolveFirst: (s: Snapshot) => void;
  const ready = new Promise<Snapshot>((done) => (resolveFirst = done));
  const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  sockets.push(ws);
  ws.on('message', (data) => {
    const msg = JSON.parse(String(data)) as ServerMessage;
    if (msg.type === 'snapshot') {
      snapshots.push(msg);
      if (snapshots.length === 1) resolveFirst(msg);
    }
  });
  return { snapshots, ready };
}

function memoryStorage(initial: Record<string, string> = {}): StorageLike & { data: Record<string, string> } {
  const data: Record<string, string> = { ...initial };
  return {
    data,
    getItem: (key) => (key in data ? data[key]! : null),
    setItem: (key, value) => {
      data[key] = value;
    },
  };
}

beforeEach(() => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, '.agent-office'));
  vi.stubEnv('HOME', join(base, 'home'));
  put(join(base, 'web'), 'index.html', '<h1>stub</h1>');
  saveConfig({ port: 4747, roots: [], projects: [] });
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await office?.close();
  office = undefined;
  if (fakeServer) {
    const srv = fakeServer;
    fakeServer = undefined;
    srv.closeAllConnections();
    await new Promise<void>((done) => srv.close(() => done()));
  }
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

describe('version parsing and comparison', () => {
  it('compares versions numerically rather than lexicographically', () => {
    expect(compareVersions('0.10.0', '0.9.2')).toBeGreaterThan(0);
    expect(compareVersions('0.9.10', '0.9.2')).toBeGreaterThan(0);
    expect(compareVersions('1.0.0', '0.99.99')).toBeGreaterThan(0);
    expect(compareVersions('0.9.2', '0.9.2')).toBe(0);
    expect(compareVersions('0.9.1', '0.9.2')).toBeLessThan(0);
    expect(isNewerVersion('0.10.0', '0.9.2')).toBe(true);
    expect(isNewerVersion('0.9.2', '0.9.2')).toBe(false);
    expect(isNewerVersion('0.9.1', '0.9.2')).toBe(false);
  });

  it('rejects non-matching version strings', () => {
    for (const bad of ['', 'v0.10.0', '0.10', '0.10.0-rc.1', '1.2.3.4', '0.10.0\nextra', 'abc']) {
      expect(parseVersion(bad), bad).toBeNull();
      expect(isNewerVersion(bad, '0.9.2'), bad).toBe(false);
    }
  });

  it('distinguishes a packaged install from a source checkout', () => {
    const src = join(base, 'src-app');
    const pkg = join(base, 'pkg-app');
    put(src, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'src/cli/main.ts' } }));
    put(pkg, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));
    expect(readPackage(src)).toEqual({ version: '0.9.2', packaged: false });
    expect(readPackage(pkg)).toEqual({ version: '0.9.2', packaged: true });
  });
});

describe('fetchLatestVersion', () => {
  it('reads a valid version with a plain GET and generic user agent', async () => {
    let seenMethod = '';
    let seenHeaders: IncomingMessage['headers'] = {};
    const fake = await startFakeReleaseServer((req, res) => {
      if (req.url === '/latest.txt') {
        seenMethod = req.method ?? '';
        seenHeaders = req.headers;
        res.writeHead(200, { 'content-type': 'text/plain' }).end('0.10.0\n');
        return;
      }
      res.writeHead(404).end();
    });

    expect(await fetchLatestVersion({ baseUrl: fake.url })).toBe('0.10.0');
    expect(seenMethod).toBe('GET');
    expect(seenHeaders['user-agent']).toBe('agent-office');
    expect(seenHeaders.cookie).toBeUndefined();
    expect(seenHeaders.authorization).toBeUndefined();
  });

  it('follows redirects to latest.txt', async () => {
    const fake = await startFakeReleaseServer((req, res) => {
      if (req.url === '/latest.txt') {
        res.writeHead(302, { location: '/v0.10.1/latest.txt' }).end();
        return;
      }
      if (req.url === '/v0.10.1/latest.txt') {
        res.writeHead(200).end('0.10.1\n');
        return;
      }
      res.writeHead(404).end();
    });
    expect(await fetchLatestVersion({ baseUrl: fake.url })).toBe('0.10.1');
  });

  it('fails silently on bad HTTP status, invalid formats, oversized bodies and timeouts', async () => {
    let mode = '404';
    const fake = await startFakeReleaseServer((_req, res) => {
      if (mode === '404') return void res.writeHead(404).end('not found');
      if (mode === '500') return void res.writeHead(500).end('0.10.0\n');
      if (mode === 'html') return void res.writeHead(200).end('<html>nope</html>');
      if (mode === 'prefix') return void res.writeHead(200).end('v0.10.0\n');
      if (mode === 'multiline') return void res.writeHead(200).end('0.10.0\n0.11.0\n');
      if (mode === 'large') return void res.writeHead(200).end('0.10.0' + ' '.repeat(100));
      if (mode === 'chunked-large') {
        res.writeHead(200, { 'transfer-encoding': 'chunked' });
        res.write('0.10.0');
        res.write(' '.repeat(80));
        res.end();
        return;
      }
      if (mode === 'slow') {
        setTimeout(() => {
          if (!res.writableEnded) res.writeHead(200).end('0.10.0\n');
        }, 400);
      }
    });

    for (const next of ['404', '500', 'html', 'prefix', 'multiline', 'large', 'chunked-large']) {
      mode = next;
      expect(await fetchLatestVersion({ baseUrl: fake.url }), next).toBeNull();
    }
    mode = 'slow';
    expect(await fetchLatestVersion({ baseUrl: fake.url, timeoutMs: 60 })).toBeNull();
  });
});

describe('server update checker and /api/settings', () => {
  it('makes no request when running from source or when checkUpdates is off', async () => {
    let hits = 0;
    const fake = await startFakeReleaseServer((_req, res) => {
      hits++;
      res.writeHead(200).end('0.10.0\n');
    });

    // Source checkout: never checks even with checkUpdates true.
    office = await startServer({
      port: 0,
      webDir: join(base, 'web'),
      assetsDir: join(base, 'assets'),
      updateCheck: { version: '0.9.2', packaged: false, baseUrl: fake.url, initialDelayMs: 20, intervalMs: 50 },
    });
    await sleep(120);
    expect(hits).toBe(0);
    await office.close();
    office = undefined;

    // Packaged, but checkUpdates is off: makes no request at all.
    saveConfig({ port: 4747, roots: [], projects: [], checkUpdates: false });
    office = await startServer({
      port: 0,
      webDir: join(base, 'web'),
      assetsDir: join(base, 'assets'),
      updateCheck: { version: '0.9.2', packaged: true, baseUrl: fake.url, initialDelayMs: 20, intervalMs: 50 },
    });
    await sleep(120);
    expect(hits).toBe(0);
  });

  it('publishes update in snapshot, and turning checkUpdates off via /api/settings clears it and stops requests', async () => {
    let hits = 0;
    const fake = await startFakeReleaseServer((_req, res) => {
      hits++;
      res.writeHead(200).end('0.10.0\n');
    });

    office = await startServer({
      port: 0,
      webDir: join(base, 'web'),
      assetsDir: join(base, 'assets'),
      updateCheck: { version: '0.9.2', packaged: true, baseUrl: fake.url, initialDelayMs: 30, intervalMs: 60_000 },
    });
    const own = `http://localhost:${office.port}`;
    const { snapshots, ready } = connectSnapshot(office.port);
    const first = await ready;
    expect(first.version).toBe('0.9.2');

    await vi.waitFor(() => {
      expect(snapshots.at(-1)?.update).toBe('0.10.0');
    }, { timeout: 3000, interval: 20 });
    expect(hits).toBe(1);

    // Endpoint reads and updates checkUpdates without disturbing openWithT3.
    const getRes = await sendHttp(office.port, 'GET', '/api/settings', { 'sec-fetch-site': 'same-origin' });
    expect(getRes.status).toBe(200);
    expect(JSON.parse(getRes.body)).toEqual({ openWithT3: true, checkUpdates: true });

    const badRes = await sendHttp(
      office.port,
      'PUT',
      '/api/settings',
      { origin: own, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      JSON.stringify({ checkUpdates: 'no' }),
    );
    expect(badRes.status).toBe(400);

    const emptyRes = await sendHttp(
      office.port,
      'PUT',
      '/api/settings',
      { origin: own, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      JSON.stringify({}),
    );
    expect(emptyRes.status).toBe(400);

    const offRes = await sendHttp(
      office.port,
      'PUT',
      '/api/settings',
      { origin: own, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      JSON.stringify({ checkUpdates: false }),
    );
    expect(offRes.status).toBe(200);
    expect(JSON.parse(offRes.body)).toEqual({ openWithT3: true, checkUpdates: false });
    expect(loadConfig().checkUpdates).toBe(false);

    // Turning it off immediately removes the update notice from the snapshot.
    await vi.waitFor(() => {
      expect(snapshots.at(-1)?.update).toBeUndefined();
    }, { timeout: 3000, interval: 20 });
  });
});

describe('CLI update command', () => {
  it('tells source checkouts to use git pull without hitting the network', async () => {
    let hits = 0;
    const fake = await startFakeReleaseServer((_req, res) => {
      hits++;
      res.writeHead(200).end('0.10.0\n');
    });
    const srcDir = join(base, 'checkout');
    put(srcDir, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'src/cli/main.ts' } }));

    const lines: string[] = [];
    await update({ installDir: srcDir, baseUrl: fake.url, log: (line) => lines.push(line) });
    expect(lines.join('\n')).toContain('git pull');
    expect(hits).toBe(0);
  });

  it('exits cleanly when already up to date and only prints on --check', async () => {
    const requested: string[] = [];
    let version = '0.9.2';
    const fake = await startFakeReleaseServer((req, res) => {
      requested.push(req.url ?? '');
      if (req.url === '/latest.txt') return void res.writeHead(200).end(`${version}\n`);
      res.writeHead(404).end();
    });

    const installDir = join(base, 'pkg');
    put(installDir, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));

    const sameLines: string[] = [];
    await update({ installDir, baseUrl: fake.url, log: (line) => sameLines.push(line) });
    expect(sameLines.join('\n')).toContain('0.9.2');
    expect(sameLines.join('\n')).toContain('Already up to date');
    expect(requested).toEqual(['/latest.txt']);

    version = '0.10.0';
    requested.length = 0;
    const checkLines: string[] = [];
    await update({ check: true, installDir, baseUrl: fake.url, log: (line) => checkLines.push(line) });
    expect(checkLines.join('\n')).toContain('0.9.2');
    expect(checkLines.join('\n')).toContain('0.10.0');
    expect(requested).toEqual(['/latest.txt']);
  });

  it.skipIf(process.platform === 'win32')('downloads and runs install.sh with --user only for per-user installs, using a temporary HOME', async () => {
    const fakeHome = join(base, 'fake-home');
    const userInstall = join(fakeHome, '.local', 'share', 'agent-office');
    const systemInstall = join(base, 'usr', 'lib', 'agent-office');
    const marker = join(base, 'installer-run.txt');
    mkdirSync(userInstall, { recursive: true });
    mkdirSync(systemInstall, { recursive: true });
    put(userInstall, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));
    put(systemInstall, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));

    const fake = await startFakeReleaseServer((req, res) => {
      if (req.url === '/latest.txt') return void res.writeHead(200).end('0.10.0\n');
      if (req.url === '/install.sh') {
        const script = [
          '#!/bin/sh',
          'set -eu',
          `printf 'ARGS=%s\\nHOME=%s\\nBASE=%s\\nSCRIPT=%s\\n' "$*" "$HOME" "$AGENT_OFFICE_BASE_URL" "$0" > "${marker}"`,
        ].join('\n');
        return void res.writeHead(200).end(script);
      }
      res.writeHead(404).end();
    });

    const env = { ...process.env, HOME: fakeHome, XDG_DATA_HOME: '', AGENT_OFFICE_BASE_URL: fake.url };
    expect(isUserInstall(userInstall, env, fakeHome)).toBe(true);
    expect(isUserInstall(systemInstall, env, fakeHome)).toBe(false);

    // User install passes --user and removes the temporary folder afterwards.
    await update({ keys: [], installDir: userInstall, env, home: fakeHome, log: () => {} });
    const userOut = readFileSync(marker, 'utf8');
    expect(userOut).toContain('ARGS=--user\n');
    expect(userOut).toContain(`HOME=${fakeHome}\n`);
    expect(userOut).toContain(`BASE=${fake.url}\n`);
    const scriptPath = /^SCRIPT=(.+)$/m.exec(userOut)?.[1];
    expect(scriptPath).toBeTruthy();
    expect(existsSync(scriptPath!)).toBe(false);

    // System install does not pass --user.
    await update({ keys: [], installDir: systemInstall, env, home: fakeHome, log: () => {} });
    const sysOut = readFileSync(marker, 'utf8');
    expect(sysOut).toContain('ARGS=\n');
  });

  it('fetches install.ps1 and invokes powershell on win32', async () => {
    const installDir = join(base, 'win-app');
    put(installDir, 'package.json', JSON.stringify({ version: '0.9.2', bin: { 'agent-office': 'dist/cli/main.js' } }));

    const fake = await startFakeReleaseServer((req, res) => {
      if (req.url === '/latest.txt') return void res.writeHead(200).end('0.10.0\n');
      if (req.url === '/install.ps1') return void res.writeHead(200).end('Write-Host "ok"\n');
      res.writeHead(404).end();
    });

    let ran: { command: string; args: string[]; content: string } | undefined;
    await update({
      keys: [],
      installDir,
      baseUrl: fake.url,
      platform: 'win32',
      log: () => {},
      runInstaller: (command, args) => {
        const script = args.at(-1)!;
        ran = { command, args, content: readFileSync(script, 'utf8') };
        return { status: 0 };
      },
    });

    expect(ran?.command).toBe('powershell');
    expect(ran?.args.slice(0, 4)).toEqual(['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File']);
    expect(ran?.args[4]).toMatch(/install\.ps1$/);
    expect(ran?.content).toBe('Write-Host "ok"\n');
    expect(existsSync(ran!.args[4]!)).toBe(false);
  });
});

describe('web update notice and version reload logic', () => {
  it('reloads once when a reconnected server reports a new version and never loops', () => {
    const storage = memoryStorage();
    const reload = vi.fn();
    const check = createVersionReload(storage, reload);

    // First snapshot sets the baseline version.
    expect(check('0.9.2')).toBe(false);
    expect(check('0.9.2')).toBe(false);
    expect(reload).not.toHaveBeenCalled();

    // Server updates and reconnects with 0.10.0: reload once.
    expect(check('0.10.0')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(1);
    // Repeated messages before unload do not reload again.
    expect(check('0.10.0')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // Even if a stale cached page sees 0.9.2 -> 0.10.0 again, sessionStorage stops any loop.
    const secondLoad = createVersionReload(storage, reload);
    expect(secondLoad('0.9.2')).toBe(false);
    expect(secondLoad('0.10.0')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);

    // A later upgrade to 0.11.0 reloads once again.
    expect(secondLoad('0.11.0')).toBe(true);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('handles unavailable storage without throwing or looping', () => {
    const broken: StorageLike = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    const reload = vi.fn();
    const check = createVersionReload(broken, reload);
    expect(check('0.9.2')).toBe(false);
    expect(check('0.10.0')).toBe(true);
    expect(check('0.10.0')).toBe(false);
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('hides dismissed versions until a newer version arrives and links to the release tag', () => {
    expect(isUpdateVisible(undefined, null)).toBe(false);
    expect(isUpdateVisible('0.10.0', null)).toBe(true);
    expect(isUpdateVisible('0.10.0', '0.10.0')).toBe(false);
    expect(isUpdateVisible('0.11.0', '0.10.0')).toBe(true);
    expect(releaseUrl('0.10.0')).toBe('https://github.com/Musabbarel/agent-office-app/releases/tag/v0.10.0');
  });
});
