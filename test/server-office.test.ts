import { existsSync, readFileSync, rmSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { saveConfig } from '../src/server/config.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import type { OfficeMessage, ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { agent, put, tempDir } from './helpers.ts';

let base: string;
let server: OfficeServer;
let socket: WebSocket;
let snapshot: Snapshot | undefined;
let offices: OfficeMessage[] = [];
const warnings: string[] = [];

const officeFile = (project: string) => join(base, 'root', project, '.agent-office', 'office.json');
const saved = (project: string) => JSON.parse(readFileSync(officeFile(project), 'utf8'));
const write = (project: string, id: string, override: Parameters<typeof agent>[1] = {}) =>
  put(join(base, 'root', project, '.agent-office', 'agents'), `${id}.json`, JSON.stringify(agent(id, override)));
const until = (check: () => void) => vi.waitFor(check, { timeout: 30_000, interval: 25 });
/** Long enough for a file change to be seen, sent and seated. */
const settle = () => new Promise((done) => setTimeout(done, 700));
const activities = () => Object.values(snapshot?.agents ?? {}).flat().map((a) => a.activity);
const idOf = (project: string) => snapshot!.projects.find((p) => p.name === project)!.id;

async function start(): Promise<void> {
  warnings.length = 0;
  server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets') });
  snapshot = undefined;
  offices = [];
  socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    if (message.type === 'office') offices.push(message);
    else snapshot = message;
  });
  await until(() => expect(snapshot?.projects.length).toBe(2));
}
async function stop(): Promise<void> {
  socket.close();
  await server.close();
}
const open = (project: string) => socket.send(JSON.stringify({ type: 'open', project: idOf(project) }));

beforeAll(async () => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
  vi.spyOn(console, 'warn').mockImplementation((message) => void warnings.push(String(message)));
  // `zed` started first; its name sorts last, so only the start order can give it the glass office.
  write('one', 'zed', { updated_at: new Date(Date.now() - 60_000).toISOString() });
  write('one', 'amy');
  write('broken', 'solo');
  put(join(base, 'root', 'broken', '.agent-office'), 'office.json', '{ half');
  saveConfig({ port: 4747, roots: [join(base, 'root')], projects: [] });
  await start();
}, 60_000);

afterAll(async () => {
  await stop();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

describe('server offices', { timeout: 60_000 }, () => {
  it('creates an office only when the project is opened', async () => {
    await until(() => expect(activities()).toHaveLength(3));
    await settle();
    expect(existsSync(officeFile('one'))).toBe(false);
    expect(offices).toEqual([]);

    open('one');
    await until(() => expect(offices).toHaveLength(1));
    expect(offices[0]).toMatchObject({ type: 'office', project: idOf('one'), office: saved('one') });
    expect(offices[0]!.office.seats.zed!.zone).toContain('lead');
    expect(offices[0]!.office.seats.amy!.desk).toBeDefined();
  });

  it('does not resend or rewrite for a mere status update', async () => {
    const written = statSync(officeFile('one')).mtimeMs;
    write('one', 'amy', { activity: 'Still busy' });
    await until(() => expect(activities()).toContain('Still busy'));
    await settle();
    expect(offices).toHaveLength(1);
    expect(statSync(officeFile('one')).mtimeMs).toBe(written);
  });

  it('seats a new agent and sends the grown office once', async () => {
    write('one', 'new', { role: 'subagent', parent_id: 'zed' });
    await until(() => expect(offices).toHaveLength(2));
    expect(offices[1]!.version).not.toBe(offices[0]!.version);
    expect(offices[1]!.office.seats.new!.desk).toBeDefined();
    expect(offices[1]!.office.seats.zed).toEqual(offices[0]!.office.seats.zed);
    expect(saved('one')).toEqual(offices[1]!.office);
    await settle();
    expect(offices).toHaveLength(2);
  });

  it('keeps the seats after a restart, and grows a saved office nobody has opened', async () => {
    const before = offices.at(-1)!;
    await stop();
    await start();
    open('one');
    await until(() => expect(offices).toHaveLength(1));
    expect(offices[0]).toEqual(before);

    await stop();
    await start();
    write('one', 'late', { role: 'subagent', parent_id: 'zed' });
    await until(() => expect(saved('one').seats.late).toBeDefined());
    for (const [id, seat] of Object.entries(before.office.seats)) expect(saved('one').seats[id]).toEqual(seat);
    expect(offices).toEqual([]);
  });

  it('leaves a damaged office.json alone and keeps the statuses flowing', async () => {
    open('broken');
    write('broken', 'second', { activity: 'After the damage' });
    await until(() => expect(activities()).toContain('After the damage'));
    await settle();
    open('broken');
    await settle();
    expect(readFileSync(officeFile('broken'), 'utf8')).toBe('{ half');
    expect(offices).toEqual([]);
    expect(warnings.filter((w) => w.includes('No office update'))).toHaveLength(1);
  });
});
