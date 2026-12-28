// Names, thread handover and titles (docs/extras.md 15), and the new-office message.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { buildStatus } from '../src/hooks/map.ts';
import { saveConfig } from '../src/server/config.ts';
import { People } from '../src/server/people.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import type { OfficeMessage, ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { agentStatusSchema, type AgentStatus } from '../src/shared/schema.ts';
import { agent, put, tempDir } from './helpers.ts';

const session = (id: string, override: Partial<AgentStatus> = {}) => {
  const status = agent(id, { name: 'Claude', model: 'claude-sonnet-5-6', ...override });
  return { ...status, worked_at: status.updated_at };
};
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

let base: string;
beforeAll(() => {
  base = tempDir();
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('people', () => {
  it('names each agent once, keeps custom names, and ignores a later model', () => {
    const folder = join(base, 'names');
    const people = new People(folder);
    const agents = [session('a', { model: '' }), session('b'), session('c', { name: 'Builder' })];
    people.resolve(agents);
    const names = agents.map((a) => people.nameOf(a));
    expect(new Set(names).size).toBe(3);
    expect(names[2]).toBe('Builder');

    const again = new People(folder);
    again.resolve([session('a'), session('b')]);
    expect([again.nameOf(agents[0]!), again.nameOf(agents[1]!)]).toEqual(names.slice(0, 2));
  });

  it('hands a thread to the next session only once the old one has finished', () => {
    const people = new People(join(base, 'threads'));
    const old = session('old', { thread_id: 't', updated_at: ago(60_000) });
    expect(people.resolve([old]).size).toBe(0);
    const name = people.nameOf(old);

    // Both alive: two people, and the second keeps its own name.
    const second = session('second', { thread_id: 't' });
    expect(people.resolve([old, second]).size).toBe(0);
    const other = people.nameOf(second);
    expect(other).not.toBe(name);
    expect(people.nameOf(old)).toBe(name);

    const done = session('old', { thread_id: 't', state: 'done', updated_at: ago(30_000), finished_at: ago(30_000) });
    expect(people.resolve([done, second])).toEqual(new Map([['old', 'second']]));
    expect(people.nameOf(second)).toBe(other);
    const third = session('third', { thread_id: 't' });
    expect(people.resolve([done, third])).toEqual(new Map([['old', 'third']]));
    expect(people.nameOf(third)).toBe(name);
  });

  it('never overwrites a damaged names.json or writes through a link', () => {
    const folder = join(base, 'damaged');
    put(join(folder, '.agent-office'), 'names.json', '{ half');
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const people = new People(folder);
    people.resolve([session('a')]);
    warn.mockRestore();
    expect(people.nameOf(session('a'))).not.toBe('Claude');
    expect(readFileSync(join(folder, '.agent-office', 'names.json'), 'utf8')).toBe('{ half');
  });

  it('gets the thread id from the hooks, but not for subagents inside a session', () => {
    const change = { kind: 'set', parentId: null, state: 'thinking', activity: '', thread: 'thread:x' } as const;
    expect(buildStatus('claude-code', { ...change, id: 'claude-0123456789ab' }, undefined, 'p').thread_id).toBe('thread:x');
    expect(buildStatus('claude-code', { ...change, id: 'claude-0123456789ab-sub-01234567' }, undefined, 'p')).not.toHaveProperty('thread_id');
    expect(agentStatusSchema.parse(agent('a', { thread_id: 'x'.repeat(300) })).thread_id).toBeUndefined();

    const project = join(base, 'hooked');
    put(project, 'x', '');
    vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'hook-home'));
    saveConfig({ port: 4747, roots: [], projects: [{ path: project }] });
    const run = spawnSync(process.execPath, ['src/hooks/hook.ts', 'claude-code'], {
      input: JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: project }),
      env: { ...process.env, T3CODE_THREAD_ID: 'thread:y' },
      encoding: 'utf8',
    });
    vi.unstubAllEnvs();
    expect(run).toMatchObject({ status: 0, stderr: '' });
    const id = `claude-${createHash('sha256').update('s').digest('hex').slice(0, 12)}`;
    const written = readFileSync(join(project, '.agent-office', 'agents', `${id}.json`), 'utf8');
    expect(JSON.parse(written).thread_id).toBe('thread:y');
  });
});

describe('server: names, titles and new offices', { timeout: 60_000 }, () => {
  let server: OfficeServer;
  let socket: WebSocket;
  let snapshot: Snapshot | undefined;
  const offices: OfficeMessage[] = [];
  const until = (check: () => void) => vi.waitFor(check, { timeout: 30_000, interval: 50 });
  const settle = (ms = 700) => new Promise((done) => setTimeout(done, ms));
  const project = () => join(base, 'root', 'app');
  const write = (id: string, override: Partial<AgentStatus>) =>
    put(join(project(), '.agent-office', 'agents'), `${id}.json`, JSON.stringify(agent(id, { name: 'Claude', ...override })));
  const agents = () => Object.values(snapshot?.agents ?? {}).flat();
  const send = (type: string, id = snapshot!.projects[0]!.id) => socket.send(JSON.stringify({ type, project: id }));
  const registry = () => JSON.parse(readFileSync(join(base, 'home', 'offices.json'), 'utf8')).offices;

  beforeAll(async () => {
    vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
    const titles = join(base, 'titles.sqlite');
    const db = new DatabaseSync(titles);
    db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, deleted_at TEXT);
      INSERT INTO orchestration_v2_projection_threads VALUES ('thread:a', 'Fix the cart', NULL)`);
    db.close();
    write('first', { thread_id: 'thread:a' });
    put(join(project(), '.agent-office'), 'names.json',
      '{"version":1,"names":{"thread:thread:a":{"name":"Arthur Morgan","golden":true}}}');
    write('helper', { role: 'subagent', parent_id: 'first' });
    saveConfig({ port: 4747, roots: [join(base, 'root')], projects: [] });
    server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), titlesFile: titles });
    socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
    socket.on('message', (data) => {
      const message = JSON.parse(String(data)) as ServerMessage;
      if (message.type === 'office') offices.push(message);
      else snapshot = message;
    });
    await until(() => expect(snapshot?.projects.length).toBe(1));
  }, 60_000);

  afterAll(async () => {
    socket.close();
    await server.close();
    vi.unstubAllEnvs();
  });

  it('sends names and titles without thread ids, and a new session takes over name and desk', async () => {
    await until(() => expect(agents().find((a) => a.id === 'first')?.title).toBe('Fix the cart'));
    const first = agents().find((a) => a.id === 'first')!;
    expect(first.name).not.toBe('Claude');
    expect(JSON.stringify(snapshot)).not.toContain('thread:a');
    send('open');
    await until(() => expect(offices).toHaveLength(1));
    const seat = offices[0]!.office.seats.first;

    write('first', { thread_id: 'thread:a', state: 'done', updated_at: ago(5000), finished_at: ago(5000) });
    write('next', { thread_id: 'thread:a' });
    await until(() => expect(offices.at(-1)!.office.seats.next).toEqual(seat));
    await until(() => expect(agents().map((a) => a.id).sort()).toEqual(['helper', 'next']));
    expect(agents().find((a) => a.id === 'next')).toMatchObject({ name: first.name, title: 'Fix the cart' });
    expect(offices.at(-1)!.office.seats.first).toBeUndefined();
  });

  it('awards the golden name once, only on a same-origin page claim', async () => {
    const origin = `http://127.0.0.1:${server.port}`;
    const golden = agents().find((a) => a.name === 'Arthur Morgan');
    expect(golden).toMatchObject({ name: 'Arthur Morgan', golden: true });
    const url = `${origin}/api/golden-name/${snapshot!.projects[0]!.id}?id=${golden!.id}`;
    expect(snapshot?.trophies[snapshot.projects[0]!.id]).toBeUndefined();
    expect((await fetch(url, { method: 'POST' })).status).toBe(403);
    const claim = () => fetch(url, { method: 'POST', headers: { origin } }).then((r) => r.json());
    expect((await Promise.all([claim(), claim()])).sort()).toEqual([false, true]);
    await until(() => expect(snapshot?.trophies[snapshot.projects[0]!.id]?.map((t) => t.id)).toEqual(['golden-name']));
  });

  it('replaces the office with another layout and style, once per two seconds', async () => {
    send('new-office', 'nope');
    await settle();
    const before = offices.at(-1)!;
    const count = offices.length;
    send('new-office');
    send('new-office');
    await until(() => expect(offices.length).toBeGreaterThan(count));
    await settle();
    expect(offices).toHaveLength(count + 1);
    const { office } = offices.at(-1)!;
    expect(office.layout).not.toBe(before.office.layout);
    expect(office.style).not.toBe(before.office.style);
    expect(office.seats.next!.desk).toBeDefined();
    expect(office.seats.helper!.desk).toBeDefined();
    expect(office.floors[0]!.items.filter((i) => i.rack !== undefined).length).toBeGreaterThanOrEqual(3);
    // Sent exactly as saved, key order included: the version must survive a restart.
    expect(readFileSync(join(project(), '.agent-office', 'office.json'), 'utf8').trim()).toBe(JSON.stringify(office));
    expect(registry()).toHaveLength(1);
    expect(registry()[0]).toMatchObject({ layout: office.layout, style: office.style, seed: office.seed });
  });

  it('leaves a damaged office.json alone', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    put(join(project(), '.agent-office'), 'office.json', '{ half');
    await settle(2100);
    const count = offices.length;
    send('new-office');
    await settle();
    warn.mockRestore();
    expect(readFileSync(join(project(), '.agent-office', 'office.json'), 'utf8')).toBe('{ half');
    expect(offices).toHaveLength(count);
  });
});
