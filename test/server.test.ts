import { existsSync, mkdirSync, renameSync, rmSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { saveConfig } from '../src/server/config.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import type { Snapshot } from '../src/shared/protocol.ts';
import { agent, put, tempDir } from './helpers.ts';

let base: string;
let server: OfficeServer;
let socket: WebSocket;
let latest: Snapshot | undefined;
const warnings: unknown[] = [];

const root = () => join(base, 'root');
const agentsDir = (project: string) => join(root(), project, '.agent-office', 'agents');
const states = () =>
  Object.values(latest?.agents ?? {})
    .flat()
    .map((a) => `${a.id}:${a.state}`)
    .sort();
const until = (check: () => void) => vi.waitFor(check, { timeout: 8000, interval: 25 });

const get = (path: string, host?: string) =>
  new Promise<{ status: number; type?: string; body: string }>((done, fail) => {
    const req = request({ host: '127.0.0.1', port: server.port, path, headers: host ? { host } : {} }, (res) => {
      let body = '';
      res.on('data', (chunk) => (body += chunk));
      res.on('end', () => done({ status: res.statusCode!, type: res.headers['content-type'], body }));
    });
    req.on('error', fail).end();
  });

const connect = (origin?: string) =>
  new Promise<boolean>((done) => {
    const client = new WebSocket(`ws://127.0.0.1:${server.port}/ws`, origin ? { origin } : {});
    client.on('open', () => (client.close(), done(true))).on('error', () => done(false));
  });

beforeAll(async () => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
  vi.spyOn(console, 'warn').mockImplementation((message) => void warnings.push(message));
  put(agentsDir('one'), 'first.json', JSON.stringify(agent('first')));
  mkdirSync(join(root(), 'two', 'node_modules', 'x'), { recursive: true });
  put(join(base, 'web'), 'index.html', '<h1>stub</h1>');
  put(join(base, 'assets', 'logos'), 'anthropic.svg', '<svg/>');
  put(base, 'secret.txt', 'secret');
  saveConfig({ port: 4747, roots: [root()], projects: [] });
  server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets') });
  socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  socket.on('message', (data) => (latest = JSON.parse(String(data))));
});

afterAll(async () => {
  socket.close();
  await server.close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

describe('server', { timeout: 30_000 }, () => {
  it('sends a snapshot on connect', async () => {
    await until(() => expect(states()).toEqual(['first:coding']));
    expect(latest!.projects.map((p) => p.name)).toEqual(['one', 'two']);
    expect(latest!.assets).toEqual({ logos: ['anthropic.svg'], models: [] });
  });

  it('pushes updates and deletions', async () => {
    put(agentsDir('one'), 'first.json', JSON.stringify(agent('first', { state: 'done' })));
    await until(() => expect(states()).toEqual(['first:done']));
    rmSync(join(agentsDir('one'), 'first.json'));
    await until(() => expect(states()).toEqual([]));
  });

  it('sees .agent-office created later, removed, and created again', async () => {
    for (const id of ['late', 'again']) {
      put(agentsDir('two'), `${id}.json`, JSON.stringify(agent(id)));
      await until(() => expect(states()).toEqual([`${id}:coding`]));
      rmSync(join(root(), 'two', '.agent-office'), { recursive: true });
      await until(() => expect(states()).toEqual([]));
    }
  });

  it('remembers the last work time across repeated idle writes', async () => {
    const worked = () => Object.values(latest!.agents).flat().find((a) => a.id === 'napper');
    const write = (state: 'idle' | 'coding', updated_at: string) =>
      put(agentsDir('one'), 'napper.json', JSON.stringify(agent('napper', { state, updated_at })));
    const [old, later, back] = [3, 2, 1].map((hours) => new Date(Date.now() - hours * 60 * 60_000).toISOString());
    write('idle', old!);
    await until(() => expect(worked()?.worked_at).toBe(old));
    write('idle', later!);
    await until(() => expect(worked()).toMatchObject({ updated_at: later, worked_at: old }));
    write('coding', back!);
    await until(() => expect(worked()?.worked_at).toBe(back));
    rmSync(join(agentsDir('one'), 'napper.json'));
    await until(() => expect(worked()).toBeUndefined());
  });

  it('keeps the last valid status for an invalid file and warns once', async () => {
    put(agentsDir('one'), 'keep.json', JSON.stringify(agent('keep')));
    await until(() => expect(states()).toEqual(['keep:coding']));
    put(agentsDir('one'), 'keep.json', '{ half');
    put(agentsDir('one'), 'wrong-name.json', JSON.stringify(agent('other')));
    put(agentsDir('one'), 'huge.json', JSON.stringify(agent('huge')) + ' '.repeat(70_000));
    put(agentsDir('one'), 'temp.json.tmp', JSON.stringify(agent('temp')));
    if (process.platform !== 'win32') {
      put(base, 'linked.json', JSON.stringify(agent('linked')));
      symlinkSync(join(base, 'linked.json'), join(agentsDir('one'), 'linked.json'));
    }
    put(agentsDir('one'), 'marker.json', JSON.stringify(agent('marker')));
    await until(() => expect(states()).toEqual(['keep:coding', 'marker:coding']));
    put(agentsDir('one'), 'keep.json', '{ half again');
    await new Promise((done) => setTimeout(done, 300));
    expect(warnings.filter((w) => String(w).includes('keep.json'))).toHaveLength(1);
    expect(states()).toEqual(['keep:coding', 'marker:coding']);
  });

  it('never watches node_modules', () => {
    expect(server.watched().filter((path) => path.includes('node_modules'))).toEqual([]);
  });

  it('picks up new project folders without a restart', async () => {
    put(agentsDir('three'), 'new.json', JSON.stringify(agent('new')));
    await until(() => expect(states()).toContain('new:coding'));
  });

  it('serves the web app, assets and health', async () => {
    expect(await get('/')).toMatchObject({ status: 200, type: 'text/html; charset=utf-8', body: '<h1>stub</h1>' });
    expect(await get('/assets/logos/anthropic.svg')).toMatchObject({ status: 200, type: 'image/svg+xml' });
    expect(JSON.parse((await get('/api/health')).body)).toEqual({ app: 'agent-office', pid: process.pid });
  });

  it('serves history, trophies and the task board', async () => {
    const updated_at = new Date().toISOString();
    put(join(root(), 'one'), 'TODO.md', '## Plan\n- [ ] secret item\n- [x] done item\n');
    put(agentsDir('one'), 'busy.json', JSON.stringify(agent('busy', { updated_at, milestones: { pushed: updated_at } })));
    const id = () => latest!.projects.find((p) => p.name === 'one')!.id;
    await until(() => {
      expect(latest!.tasks[id()]).toEqual({ file: 'TODO.md', done: 1, total: 2, topics: [{ title: 'Plan', done: 1, total: 2, pinned: false }] });
      expect(latest!.trophies[id()]?.map((t) => t.id)).toEqual(['pushes-1']);
      expect(Object.values(latest!.agents).flat().find((a) => a.id === 'busy')?.busy_since).toBe(updated_at);
    });
    const history = await get(`/api/history/${id()}?since=${encodeURIComponent(new Date(Date.now() - 60_000).toISOString())}`);
    expect(history.status).toBe(200);
    expect(JSON.parse(history.body).filter((r: { id: string }) => r.id === 'busy').map((r: { event?: string }) => r.event)).toEqual([undefined, 'pushed']);
    expect((await get(`/api/history/${id()}`, 'evil.example')).status).toBe(403);
    expect((await get('/api/history/nope')).status).toBe(404);
    // A project without agents gets nothing created in it.
    mkdirSync(join(root(), 'quiet'), { recursive: true });
    await until(() => expect(latest!.projects.map((p) => p.name)).toContain('quiet'));
    expect(existsSync(join(root(), 'quiet', '.agent-office'))).toBe(false);
    rmSync(join(agentsDir('one'), 'busy.json'));
  });

  it('keeps the finish time, leaves forgotten agents out and counts a job once', async () => {
    const worked = (id: string) => Object.values(latest!.agents).flat().find((a) => a.id === id);
    const write = (id: string, state: 'coding' | 'done' | 'idle', updated_at: string) =>
      put(agentsDir('one'), `${id}.json`, JSON.stringify(agent(id, { state, updated_at })));
    const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
    const [start, end] = [ago(60_000), ago(30_000)];
    write('quick', 'coding', start);
    await until(() => expect(worked('quick')?.state).toBe('coding'));
    write('quick', 'done', end);
    await until(() => expect(worked('quick')?.finished_at).toBe(end));
    write('quick', 'idle', ago(0));
    await until(() => expect(worked('quick')).toMatchObject({ state: 'idle', finished_at: end }));
    write('gone', 'done', ago(13 * 60 * 60_000));
    write('marker2', 'coding', ago(0));
    await until(() => expect(worked('marker2')).toBeDefined());
    expect(worked('gone')).toBeUndefined();
    for (const id of ['quick', 'gone', 'marker2']) rmSync(join(agentsDir('one'), `${id}.json`));
  });

  it('serves the logbook on demand, with a version in the snapshot', async () => {
    const id = () => latest!.projects.find((p) => p.name === 'one')!.id;
    const fetched = async (query = '') => JSON.parse((await get(`/api/logbook/${id()}${query}`)).body);
    expect(await fetched()).toMatchObject({ entries: [], total: 0 });
    put(join(root(), 'one'), 'logbook.md', '## 2026-01-01 10:00\n- Agent: A\n- Work: first\n## 2026-01-02 10:00\n- Agent: B\n- Work: second\n');
    await until(() => expect(latest!.logbooks[id()]).toMatch(/^logbook\.md:/));
    expect(JSON.stringify(latest)).not.toContain('second');
    const first = await fetched('?limit=1');
    expect(first).toMatchObject({ total: 2, more: true, agents: ['A', 'B'], entries: [{ work: 'second' }] });
    expect((await fetched(`?before=${encodeURIComponent(first.entries[0].id)}`)).entries).toMatchObject([{ work: 'first' }]);
    expect(await fetched('?agent=A&q=FIRST')).toMatchObject({ total: 1 });
    expect((await get(`/api/logbook/${id()}`, 'evil.example')).status).toBe(403);
    expect((await get('/api/logbook/nope')).status).toBe(404);
    if (process.platform !== 'win32') {
      put(base, 'outside.md', '## 2026-01-01 10:00\n- Work: secret\n');
      rmSync(join(root(), 'one', 'logbook.md'));
      symlinkSync(join(base, 'outside.md'), join(root(), 'one', 'logbook.md'));
      symlinkSync(base, join(root(), 'one', 'docs'));
      expect(await fetched()).toMatchObject({ entries: [] });
      rmSync(join(root(), 'one', 'logbook.md'));
      rmSync(join(root(), 'one', 'docs'));
    }
  });

  it('rejects path traversal', async () => {
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/assets/..%2fsecret.txt', '/assets/%2e%2e%2fsecret.txt', '/..%5csecret.txt']) {
      expect((await get(path)).status, path).toBe(404);
    }
  });

  it('rejects a foreign Host and Origin', async () => {
    expect((await get('/api/health', 'evil.example')).status).toBe(403);
    expect((await get('/api/health', 'localhost.evil.example:80')).status).toBe(403);
    expect((await get('/api/health', '[::1]:1234')).status).toBe(200);
    expect(await connect('http://evil.example')).toBe(false);
    expect(await connect('null')).toBe(false);
    expect(await connect('http://localhost:5173')).toBe(false);
    expect(await connect(`http://localhost:${server.port}`)).toBe(true);
    expect(await connect()).toBe(true);
  });

  it('re-watches a project folder deleted or replaced between refresh ticks and drops stale agents', async () => {
    put(agentsDir('reborn'), 'stale.json', JSON.stringify(agent('stale')));
    await until(() => expect(states()).toContain('stale:coding'));

    if (process.platform !== 'win32') {
      // Windows NTFS forbids renaming a directory while ReadDirectoryChangesW holds an open handle on it;
      // on POSIX, move the watched inode outside the root and recreate the folder immediately (< 2 s refresh tick).
      const moved = join(base, 'reborn-old');
      renameSync(join(root(), 'reborn'), moved);
      mkdirSync(join(root(), 'reborn'), { recursive: true });
      await until(() => expect(states()).not.toContain('stale:coding'));

      // Updates on the old inode must not leak back once its watcher is closed.
      put(join(moved, '.agent-office', 'agents'), 'ghost.json', JSON.stringify(agent('ghost')));
      put(agentsDir('reborn'), 'fresh.json', JSON.stringify(agent('fresh')));
      await until(() => expect(states()).toContain('fresh:coding'));
      expect(states()).not.toContain('ghost:coding');
    }

    // Delete, pause briefly so the old native handle dies, recreate empty, then verify live watching after refresh.
    rmSync(join(root(), 'reborn'), { recursive: true });
    await new Promise((done) => setTimeout(done, 100));
    mkdirSync(join(root(), 'reborn'), { recursive: true });
    // `stale` may be gone already, so wait for the agent of the folder that was just deleted.
    await until(() => expect(states()).not.toContain('fresh:coding'));
    expect(states()).not.toContain('stale:coding');
    await new Promise((done) => setTimeout(done, 2200));

    put(agentsDir('reborn'), 'live.json', JSON.stringify(agent('live')));
    await until(() => expect(states()).toContain('live:coding'));
    put(agentsDir('reborn'), 'live.json', JSON.stringify(agent('live', { state: 'done' })));
    await until(() => expect(states()).toContain('live:done'));
  });

  it.skipIf(process.platform === 'win32')('ignores symlinked .agent-office and .agent-office/agents folders', async () => {
    const extOffice = join(base, 'ext-office');
    const extAgents = join(base, 'ext-agents');
    put(join(extOffice, 'agents'), 'out1.json', JSON.stringify(agent('out1')));
    put(extAgents, 'out2.json', JSON.stringify(agent('out2')));

    mkdirSync(join(root(), 'sym-office'), { recursive: true });
    symlinkSync(extOffice, join(root(), 'sym-office', '.agent-office'));
    mkdirSync(join(root(), 'sym-agents', '.agent-office'), { recursive: true });
    symlinkSync(extAgents, join(root(), 'sym-agents', '.agent-office', 'agents'));

    await until(() => expect(latest!.projects.map((p) => p.name)).toEqual(expect.arrayContaining(['sym-office', 'sym-agents'])));
    expect(states()).not.toContain('out1:coding');
    expect(states()).not.toContain('out2:coding');
    expect(server.watched().filter((p) => p.startsWith(extOffice) || p.startsWith(extAgents))).toEqual([]);
  });

  it('logs a readable one-line error without file contents', async () => {
    const before = warnings.length;
    const secretState = 'SECRET_BAD_STATE_TOKEN';
    const secretRaw = 'SECRET_RAW_JSON_TOKEN';
    put(agentsDir('one'), 'bad-zod.json', JSON.stringify({ ...agent('bad-zod'), state: secretState }));
    put(agentsDir('one'), 'bad-json.json', secretRaw);
    put(agentsDir('one'), 'err-check.json', JSON.stringify(agent('err-check')));
    await until(() => expect(states()).toContain('err-check:coding'));

    const recent = warnings.slice(before).map(String);
    const zodWarn = recent.find((w) => w.includes('bad-zod.json'));
    const jsonWarn = recent.find((w) => w.includes('bad-json.json'));
    expect(zodWarn).toBeDefined();
    expect(zodWarn).not.toMatch(/:\s*\[$/);
    expect(zodWarn).toContain('state:');
    expect(zodWarn).not.toContain('\n');
    expect(zodWarn).not.toContain(secretState);
    expect(jsonWarn).toBeDefined();
    expect(jsonWarn).not.toContain('\n');
    expect(jsonWarn).not.toContain(secretRaw);
  });
});
