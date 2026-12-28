import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { loadConfig, saveConfig } from '../src/server/config.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import { readT3Runtime, t3Data, t3Home, T3Watcher } from '../src/server/t3-app.ts';
import { put, tempDir } from './helpers.ts';

let base: string;
let server: OfficeServer | undefined;
const sockets: WebSocket[] = [];

const runtimeDir = () => join(base, 't3', 'userdata');
const runtimeFile = () => join(runtimeDir(), 'server-runtime.json');
const writeRuntime = (data: unknown) => put(runtimeDir(), 'server-runtime.json', typeof data === 'string' ? data : JSON.stringify(data));
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const send = (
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

const connectWs = (port: number) =>
  new Promise<WebSocket>((done, fail) => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    sockets.push(ws);
    ws.once('open', () => done(ws));
    ws.once('error', fail);
  });

beforeEach(() => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, '.agent-office'));
  vi.stubEnv('T3CODE_HOME', join(base, 't3'));
  vi.stubEnv('HOME', join(base, 'user'));
  put(join(base, 'web'), 'index.html', '<h1>stub</h1>');
  saveConfig({ port: 4747, roots: [], projects: [] });
});

afterEach(async () => {
  for (const ws of sockets.splice(0)) ws.terminate();
  await server?.close();
  server = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

describe('t3-app', () => {
  it('resolves T3CODE_HOME or falls back to ~/.t3', () => {
    expect(t3Home()).toBe(join(base, 't3'));
    expect(t3Data('server-runtime.json')).toBe(runtimeFile());
    vi.stubEnv('T3CODE_HOME', '');
    expect(t3Home()).toBe(join(homedir(), '.t3'));
  });

  it('ignores old starts and reports each new live start once', () => {
    const t0 = Date.now();
    const watcher = new T3Watcher(t0);
    const oldStart = new Date(t0 - 1000).toISOString();
    const sameTime = new Date(t0).toISOString();
    const first = new Date(t0 + 1000).toISOString();
    const second = new Date(t0 + 2000).toISOString();

    writeRuntime({ version: 1, pid: process.pid, startedAt: oldStart });
    expect(watcher.poll()).toBeNull();

    writeRuntime({ version: 1, pid: process.pid, startedAt: sameTime });
    expect(watcher.poll()).toBeNull();

    writeRuntime({ version: 1, pid: process.pid, startedAt: first });
    expect(watcher.poll()).toEqual({ pid: process.pid, startedAt: first });
    expect(watcher.poll()).toBeNull();

    writeRuntime({ version: 1, pid: process.pid, startedAt: second });
    expect(watcher.poll()).toEqual({ pid: process.pid, startedAt: second });
    expect(watcher.poll()).toBeNull();
  });

  it('ignores dead or unsafe pids', () => {
    const dead = spawnSync(process.execPath, ['-e', ''], { stdio: 'ignore' });
    const later = new Date(Date.now() + 1000).toISOString();
    for (const pid of [dead.pid!, -1, 0, 1]) {
      writeRuntime({ version: 1, pid, startedAt: later });
      expect(readT3Runtime()).toBeNull();
    }
  });

  it('treats missing, half-written, huge, odd, or linked files as nothing', () => {
    const later = new Date(Date.now() + 1000).toISOString();
    expect(readT3Runtime()).toBeNull();

    for (const bad of [
      '{ "pid":',
      'null',
      '[]',
      '{}',
      JSON.stringify({ pid: String(process.pid), startedAt: later }),
      JSON.stringify({ pid: process.pid, startedAt: 'not-a-date' }),
      JSON.stringify({ pid: process.pid, startedAt: '' }),
      JSON.stringify({ pid: process.pid, startedAt: later }) + ' '.repeat(20_000),
    ]) {
      writeRuntime(bad);
      expect(readT3Runtime()).toBeNull();
    }

    if (process.platform !== 'win32') {
      rmSync(runtimeFile(), { force: true });
      put(base, 'target.json', JSON.stringify({ pid: process.pid, startedAt: later }));
      symlinkSync(join(base, 'target.json'), runtimeFile());
      expect(readT3Runtime()).toBeNull();
    }

    rmSync(runtimeFile(), { force: true });
    mkdirSync(runtimeFile());
    expect(readT3Runtime()).toBeNull();
  });
});

describe('open with T3 Code server integration', { timeout: 30_000 }, () => {
  it('ignores an old T3 start that predates the office server', async () => {
    writeRuntime({ version: 1, pid: process.pid, startedAt: new Date(Date.now() - 5000).toISOString() });
    const opener = vi.fn();
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), openBrowser: opener, openDelayMs: 80 });
    await sleep(2300);
    expect(opener).not.toHaveBeenCalled();
  });

  it('opens the browser once for a new T3 start', async () => {
    const opener = vi.fn();
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), openBrowser: opener, openDelayMs: 80 });
    writeRuntime({ version: 1, pid: process.pid, startedAt: new Date(Date.now() + 1000).toISOString() });
    await vi.waitFor(() => expect(opener).toHaveBeenCalledTimes(1), { timeout: 6000, interval: 50 });
    expect(opener).toHaveBeenCalledWith(`http://localhost:${server.port}`);
    // Stays once across another refresh tick.
    await sleep(2300);
    expect(opener).toHaveBeenCalledTimes(1);
  });

  it('does not open when a browser page is already connected', async () => {
    const opener = vi.fn();
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), openBrowser: opener, openDelayMs: 80 });
    await connectWs(server.port);
    writeRuntime({ version: 1, pid: process.pid, startedAt: new Date(Date.now() + 1000).toISOString() });
    await sleep(2400);
    expect(opener).not.toHaveBeenCalled();
  });

  it('cancels opening when a browser connects during the grace delay', async () => {
    const opener = vi.fn();
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), openBrowser: opener, openDelayMs: 1200 });
    writeRuntime({ version: 1, pid: process.pid, startedAt: new Date(Date.now() + 1000).toISOString() });
    // Connect right after the 2 s refresh tick sees the start, while the 1.2 s delay is still running.
    await sleep(2200);
    await connectWs(server.port);
    await sleep(1400);
    expect(opener).not.toHaveBeenCalled();
  });

  it('does not open when openWithT3 is turned off', async () => {
    saveConfig({ port: 4747, roots: [], projects: [], openWithT3: false });
    const opener = vi.fn();
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), openBrowser: opener, openDelayMs: 80 });
    writeRuntime({ version: 1, pid: process.pid, startedAt: new Date(Date.now() + 1000).toISOString() });
    await sleep(2400);
    expect(opener).not.toHaveBeenCalled();
  });

  it('serves /api/settings to its own origin and refuses foreign origins, bad hosts and bad inputs', async () => {
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets') });
    const port = server.port;
    const own = `http://localhost:${port}`;

    const initial = await send(port, 'GET', '/api/settings', { 'sec-fetch-site': 'same-origin' });
    expect(initial.status).toBe(200);
    expect(JSON.parse(initial.body)).toEqual({ openWithT3: true, checkUpdates: true });

    // Own origin updates config on disk and is returned by GET.
    const updated = await send(
      port,
      'PUT',
      '/api/settings',
      { origin: own, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' },
      JSON.stringify({ openWithT3: false }),
    );
    expect(updated.status).toBe(200);
    expect(JSON.parse(updated.body)).toEqual({ openWithT3: false, checkUpdates: true });
    expect(loadConfig().openWithT3).toBe(false);
    expect(JSON.parse((await send(port, 'GET', '/api/settings')).body)).toEqual({ openWithT3: false, checkUpdates: true });

    // Foreign origins, missing Origin, wrong port, HTTPS, cross-site and foreign Host are all refused.
    const refused: Record<string, string>[] = [
      { origin: 'http://evil.example', 'content-type': 'application/json' },
      { origin: 'http://localhost:3000', 'content-type': 'application/json' },
      { origin: `https://localhost:${port}`, 'content-type': 'application/json' },
      { origin: 'null', 'content-type': 'application/json' },
      { 'content-type': 'application/json' },
      { origin: own, 'sec-fetch-site': 'same-site', 'content-type': 'application/json' },
      { origin: own, 'sec-fetch-site': 'cross-site', 'content-type': 'application/json' },
      { origin: own, host: 'evil.example', 'content-type': 'application/json' },
    ];
    for (const headers of refused) {
      const res = await send(port, 'PUT', '/api/settings', headers, JSON.stringify({ openWithT3: true }));
      expect(res.status, JSON.stringify(headers)).toBe(403);
    }
    expect((await send(port, 'GET', '/api/settings', { origin: 'http://evil.example' })).status).toBe(403);
    expect((await send(port, 'GET', '/api/settings', { 'sec-fetch-site': 'same-site' })).status).toBe(403);
    expect((await send(port, 'POST', '/api/settings', { origin: own, 'content-type': 'application/json' }, '{}')).status).toBe(405);
    expect((await send(port, 'PUT', '/api/settings', { origin: own, 'content-type': 'text/plain' }, '{"openWithT3":true}')).status).toBe(415);
    expect((await send(port, 'PUT', '/api/settings', { origin: own, 'content-type': 'application/json' }, '{"openWithT3":"yes"}')).status).toBe(400);
    expect((await send(port, 'PUT', '/api/settings', { origin: own, 'content-type': 'application/json' }, ' '.repeat(2048))).status).toBe(413);
    // None of the refused requests changed config.json.
    expect(JSON.parse(readFileSync(join(base, '.agent-office', 'config.json'), 'utf8')).openWithT3).toBe(false);
  });

  it.skipIf(process.platform !== 'linux')('refuses /api/settings from another local user', async () => {
    if (process.getuid!() === 0) return;
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), uid: process.getuid!() + 1 });
    const own = `http://localhost:${server.port}`;
    expect((await send(server.port, 'GET', '/api/settings')).status).toBe(403);
    expect((await send(server.port, 'PUT', '/api/settings', { origin: own, 'content-type': 'application/json' }, '{"openWithT3":false}')).status).toBe(403);
  });
});
