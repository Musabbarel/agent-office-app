// Local servers, documents and racks (docs/extras.md 13 and 14).
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, rmSync, symlinkSync } from 'node:fs';
import { request } from 'node:http';
import { basename, dirname, join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { buildStatus, mapHook } from '../src/hooks/map.ts';
import { movedIn, problemsIn } from '../src/office/check.ts';
import { generateOffice } from '../src/office/generate.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { ensureRacks, RACK, racksIn } from '../src/office/racks.ts';
import { saveConfig } from '../src/server/config.ts';
import { DocumentTracker } from '../src/server/documents.ts';
import { knownTool } from '../src/server/local.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import type { ServerMessage, Snapshot } from '../src/shared/protocol.ts';
import { agent, put, tempDir } from './helpers.ts';

const write = (root: string, path: string, content: string) => put(dirname(join(root, path)), basename(path), content);

let base: string;
let project: string;
let server: OfficeServer;
let socket: WebSocket;
let snapshot: Snapshot | undefined;
let child: ChildProcess | undefined;

const until = (check: () => void) => vi.waitFor(check, { timeout: 20_000, interval: 50 });
const id = () => snapshot!.projects[0]!.id;
const documents = () => snapshot?.documents?.[id()] ?? [];
const paths = () => documents().map((d) => d.path).sort();

beforeAll(async () => {
  base = tempDir();
  project = join(base, 'root', 'app');
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
  put(join(project, '.agent-office', 'agents'), 'lead.json', JSON.stringify(agent('lead', { state: 'idle' })));
  put(join(project, '.agent-office', 'agents'), 'sub.json', JSON.stringify(agent('sub', { role: 'subagent', parent_id: 'lead' })));
  put(project, 'old.md', 'from before');
  put(base, 'secret.md', 'outside');
  saveConfig({ port: 4747, roots: [join(base, 'root')], projects: [] });
  server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets') });
  socket = new WebSocket(`ws://127.0.0.1:${server.port}/ws`);
  socket.on('message', (data) => {
    const message = JSON.parse(String(data)) as ServerMessage;
    if (message.type === 'snapshot') snapshot = message;
  });
  await until(() => expect(snapshot?.projects.length).toBe(1));
}, 60_000);

afterAll(async () => {
  child?.kill();
  socket.close();
  await server.close();
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

describe('hooks', () => {
  const event = (name: string, input: object) => ({ hook_event_name: name, session_id: 's', tool_name: 'Write', tool_input: input });

  it('note written documents only after the write, and keep them', () => {
    expect(mapHook('claude-code', event('PreToolUse', { file_path: '/p/a.md' }))).not.toHaveProperty('documents');
    expect(mapHook('claude-code', event('PostToolUse', { file_path: '/p/a.ts' }))).not.toHaveProperty('documents');
    const change = mapHook('claude-code', event('PostToolUse', { file_path: '/p/a.md', content: 'SECRET' }));
    expect(change).toMatchObject({ documents: ['/p/a.md'] });
    const patch = '*** Begin Patch\n*** Add File: docs/b.md\n+SECRET\n*** Update File: c.PDF\n*** End Patch';
    expect(mapHook('codex', { ...event('PostToolUse', {}), tool_name: 'apply_patch', tool_input: { command: patch } }))
      .toMatchObject({ documents: ['docs/b.md', 'c.PDF'] });

    const first = buildStatus('claude-code', { ...(change as any), documents: ['a.md'] }, undefined, 'p');
    const later = buildStatus('claude-code', { ...(change as any), documents: undefined }, first, 'p');
    expect(later.documents).toEqual([{ path: 'a.md', at: expect.any(String) }]);
    expect(JSON.stringify(later)).not.toContain('SECRET');
  });

  it('give an agent the documents its command made, not those it only read', () => {
    const send = (name: string, command: string) => spawnSync(process.execPath, ['src/hooks/hook.ts', 'codex'], {
      input: JSON.stringify({ hook_event_name: name, session_id: 'shell', tool_name: 'Bash', tool_input: { command }, cwd: project }), encoding: 'utf8',
    });
    const file = join(project, '.agent-office', 'agents', `codex-${createHash('sha256').update('shell').digest('hex').slice(0, 12)}.json`);
    const command = "python3 -c 'make(\"made.pdf\")' && cat old.md ../../secret.md";
    send('PreToolUse', command);
    write(project, 'made.pdf', 'x');
    expect(send('PostToolUse', command)).toMatchObject({ status: 0, stderr: '' });
    const status = readFileSync(file, 'utf8');
    expect(JSON.parse(status).documents.map((d: { path: string }) => d.path)).toEqual(['made.pdf']);
    expect(status).not.toContain('python3');
    for (const path of [file, join(project, 'made.pdf')]) rmSync(path);
  });

  it('write project-relative paths, and nothing from outside', () => {
    const run = (file: string) => spawnSync(process.execPath, ['src/hooks/hook.ts', 'claude-code'], {
      input: JSON.stringify({ ...event('PostToolUse', { file_path: file }), cwd: project }),
      encoding: 'utf8',
    });
    write(project, 'docs/hooked.md', 'x');
    for (const file of [join(base, 'secret.md'), '../../secret.md', 'docs/hooked.md']) expect(run(file)).toMatchObject({ status: 0, stderr: '' });
    const status = `claude-${createHash('sha256').update('s').digest('hex').slice(0, 12)}`;
    return until(() => {
      expect(documents().find((d) => d.path === 'docs/hooked.md')).toMatchObject({ agent_id: status, title: 'hooked.md', kind: 'md', size: 1 });
      expect(paths()).not.toContain('secret.md');
      rmSync(join(project, '.agent-office', 'agents', `${status}.json`), { force: true });
    });
  });
});

describe('documents', { timeout: 30_000 }, () => {
  it('lists new files for the only agent at work, without the ignored ones', async () => {
    // The agent of the hook test has left; until the server noticed, two are at work.
    await until(() => expect(Object.values(snapshot!.agents).flat().map((a) => a.id).sort()).toEqual(['lead', 'sub']));
    symlinkSync(join(base, 'secret.md'), join(project, 'link.md'));
    symlinkSync(base, join(project, 'out'));
    for (const file of ['node_modules/x.md', '.hidden/x.md', 'dist/x.md', 'logbook.md', 'notes.txt']) write(project, file, 'x');
    put(project, 'report.pdf', '%PDF-1.4');
    await until(() => expect(paths()).toEqual(['docs/hooked.md', 'report.pdf']));
    expect(documents().find((d) => d.path === 'report.pdf')).toMatchObject({ agent_id: 'sub', kind: 'pdf', size: 8 });
  });

  it('leaves out what git ignores', () => {
    const repo = tempDir();
    spawnSync('git', ['init', '-q', repo]);
    put(repo, '.gitignore', 'private/\n');
    const tracker = new DocumentTracker(repo, 0);
    write(repo, 'private/a.md', 'x');
    put(repo, 'b.md', 'x');
    tracker.walk(() => null);
    expect(tracker.list('p').map((d) => d.path)).toEqual(['b.md']);
    rmSync(repo, { recursive: true, force: true });
  });

  it('serves listed documents only, checked again at request time', async () => {
    const get = (path: string, headers: Record<string, string> = {}) =>
      new Promise<{ status: number; type?: string; csp?: string; body: string }>((done, fail) => {
        request({ host: '127.0.0.1', port: server.port, path, headers }, (res) => {
          let body = '';
          res.on('data', (chunk) => (body += chunk));
          res.on('end', () => done({ status: res.statusCode!, type: res.headers['content-type'], csp: res.headers['content-security-policy'] as string, body }));
        }).on('error', fail).end();
      });
    const doc = (path: string) => `/api/document/${id()}?id=${documents().find((d) => d.path === path)!.id}`;
    const md = doc('docs/hooked.md');
    expect(await get(md)).toEqual({ status: 200, type: 'text/plain; charset=utf-8', csp: "default-src 'none'; sandbox; frame-ancestors 'self'", body: 'x' });
    expect(await get(doc('report.pdf'))).toMatchObject({ status: 200, type: 'application/pdf' });
    for (const bad of ['../../secret.md', '..%2F..%2Fsecret.md', 'docs/hooked.md', '']) {
      expect((await get(`/api/document/${id()}?id=${bad}`)).status).toBe(404);
    }
    expect((await get(md, { host: 'evil.example' })).status).toBe(403);
    expect((await get(md, { origin: 'http://evil.example' })).status).toBe(403);

    // Swapped for a link between listing and reading.
    rmSync(join(project, 'docs'), { recursive: true });
    write(base, 'elsewhere/hooked.md', 'outside');
    symlinkSync(join(base, 'elsewhere'), join(project, 'docs'));
    expect((await get(md)).status).toBe(404);
  });
});

describe.runIf(process.platform === 'linux')('local servers', { timeout: 30_000 }, () => {
  it('shows a server while it runs, on a rack, without its command line', async () => {
    put(join(project, 'web'), 'package.json', JSON.stringify({ name: 'my-web' }));
    // Both families, below the ephemeral range.
    const code = `const http = require('http'); const port = 20000 + Math.floor(Math.random() * 9000);
      http.createServer().listen(port, '127.0.0.1', () => http.createServer().listen(port, '::1', () => console.log(port)));`;
    child = spawn(process.execPath, ['-e', code], {
      cwd: join(project, 'web'),
      env: { ...process.env, CLAUDE_CODE_SESSION_ID: 'none', TOKEN: 'SECRET' },
      stdio: ['ignore', 'pipe', 'inherit'],
    });
    const port = await new Promise<number>((done) => child!.stdout!.once('data', (d) => done(Number(String(d)))));
    await until(() => expect(snapshot?.servers?.[id()]).toHaveLength(1));
    expect(snapshot!.servers![id()]![0]).toEqual({ id: expect.any(String), port, name: 'my-web', started_at: expect.any(String), rack: 0 });
    expect(JSON.stringify(snapshot)).not.toContain('SECRET');
    child.kill();
    await until(() => expect(snapshot?.servers?.[id()]).toBeUndefined());
  });

  it('knows common dev tools', () => {
    expect(knownTool(['node', '/p/node_modules/.bin/vite'])).toBe('Vite');
    expect(knownTool(['next-server (v15.0.0)'])).toBe('Next.js');
    expect(knownTool(['python3', '-m', 'http.server'])).toBe('Python http.server');
    expect(knownTool(['node', 'server.js'])).toBeUndefined();
  });
});

describe('racks', { timeout: 120_000 }, () => {
  it('every layout starts with three side by side, and grows past them without moving anything', () => {
    LAYOUTS.forEach(({ id: layout }, i) => {
      const office = generateOffice({ seed: 7 + i, layout });
      const first = racksIn(office);
      expect(first.map((r) => [r.rack, r.name, r.rot, r.zone])).toEqual([0, 1, 2].map((n) => [n, RACK, first[0]!.rot, first[0]!.zone]));
      expect(ensureRacks(office, 3)).toBe(office);
      const more = ensureRacks(office, 9);
      expect(racksIn(more).map((r) => r.rack)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
      expect(movedIn(office, more)).toEqual([]);
      expect(problemsIn(more)).toEqual([]);
    });
  });

  it('gives a saved office without racks its row', () => {
    const office = generateOffice({ seed: 3 });
    for (const floor of office.floors) floor.items = floor.items.filter((i) => i.rack === undefined);
    const fixed = ensureRacks(office, 0);
    expect(racksIn(fixed)).toHaveLength(3);
    expect(movedIn(office, fixed)).toEqual([]);
    expect(problemsIn(fixed)).toEqual([]);
  });
});
