// One test per finding of the security review.
import { execFile, spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, request } from 'node:http';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { mapHook, buildStatus } from '../src/hooks/map.ts';
import { foundTools, setupHooks } from '../src/hooks/setup.ts';
import { generateOffice } from '../src/office/generate.ts';
import { ensureSeats, type Team } from '../src/office/grow.ts';
import { officeSchema } from '../src/office/schema.ts';
import { saveConfig } from '../src/server/config.ts';
import { DocumentTracker } from '../src/server/documents.ts';
import { ProjectLog } from '../src/server/history.ts';
import { People } from '../src/server/people.ts';
import { startServer, type OfficeServer } from '../src/server/server.ts';
import { darwinPeerPid, legacyServer, peerVerdict, stateFile, trustedServer } from '../src/server/trust.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import { agent, put, tempDir } from './helpers.ts';

const run = promisify(execFile);
const MAIN = fileURLToPath(new URL('../src/cli/main.ts', import.meta.url));
const linux = process.platform === 'linux';
/** Ids that are also names of `Object.prototype`. `__proto__` is no valid id at all. */
const ODD = ['constructor', 'toString', 'hasOwnProperty'];

let base: string;
let server: OfficeServer | undefined;
const children: ChildProcess[] = [];

beforeEach(() => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, '.agent-office'));
  vi.stubEnv('HOME', join(base, 'user'));
  vi.stubEnv('USERPROFILE', join(base, 'user'));
  vi.stubEnv('T3CODE_THREAD_ID', '');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(async () => {
  await server?.close();
  server = undefined;
  for (const child of children.splice(0)) child.kill('SIGKILL');
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  rmSync(base, { recursive: true, force: true });
});

const start = async (uid?: number): Promise<number> => {
  server = await startServer({ port: 0, webDir: join(base, 'web'), assetsDir: join(base, 'assets'), uid });
  return server.port;
};
const get = (port: number, path: string, headers: Record<string, string> = {}) =>
  new Promise<{ status: number; csp: string }>((done, fail) => {
    request({ host: '127.0.0.1', port, path, headers }, (res) => {
      res.resume();
      done({ status: res.statusCode!, csp: String(res.headers['content-security-policy'] ?? '') });
    }).on('error', fail).end();
  });
const connects = (port: number, origin?: string) =>
  new Promise<boolean>((done) => {
    const client = new WebSocket(`ws://127.0.0.1:${port}/ws`, origin ? { origin } : {});
    client.on('open', () => (client.close(), done(true))).on('error', () => done(false));
  });

/** A program that sleeps until killed. */
const bystander = (): ChildProcess => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  children.push(child);
  return child;
};
const alive = (child: ChildProcess): boolean => child.exitCode === null && child.signalCode === null;

/** Anything at all answering as Agent Office, claiming to be `pid`. */
async function squatter(pid: number): Promise<{ port: number; close(): void }> {
  const fake = createServer((_req, res) => res.end(JSON.stringify({ app: 'agent-office', pid, proof: 'x' })));
  await new Promise<void>((done) => fake.listen(0, '127.0.0.1', done));
  return { port: (fake.address() as { port: number }).port, close: () => void fake.close() };
}

describe('1: which server the command line trusts', () => {
  it('signals nothing for a server that only claims to be ours', async () => {
    const victim = bystander();
    const fake = await squatter(victim.pid!);
    const env = { ...process.env };
    const { stdout } = await run(process.execPath, [MAIN, 'stop', '--port', String(fake.port)], { env });
    await expect(run(process.execPath, [MAIN, 'open', '--no-browser', '--port', String(fake.port)], { env })).rejects.toThrow(/another program/);
    // Even with a state file that names the victim.
    put(join(base, '.agent-office'), `server-${fake.port}.json`, JSON.stringify({ pid: victim.pid, port: fake.port, token: 't' }));
    expect(await trustedServer(fake.port)).toBeUndefined();
    expect(await legacyServer(fake.port)).toBeUndefined();
    await new Promise((done) => setTimeout(done, 100));
    expect(alive(victim)).toBe(true);
    expect(stdout).toContain('not stopped');
    fake.close();
  }, 30_000);

  it('never signals a process group', async () => {
    for (const pid of [-1, 0, 1]) {
      const fake = await squatter(pid);
      put(join(base, '.agent-office'), `server-${fake.port}.json`, JSON.stringify({ pid, port: fake.port, token: 't' }));
      expect(await trustedServer(fake.port)).toBeUndefined();
      expect(await legacyServer(fake.port)).toBeUndefined();
      fake.close();
    }
  });

  it('trusts a server that proves the token in its private state file', async () => {
    if (process.platform === 'win32') {
      // Even if the parent folder is readable by Everyone, the state file's own ACL must strip inherited grants.
      mkdirSync(join(base, '.agent-office'), { recursive: true });
      expect(spawnSync('icacls', [join(base, '.agent-office'), '/grant', '*S-1-1-0:(OI)(CI)(RX)'], { windowsHide: true }).status).toBe(0);
    }
    const port = await start();
    if (process.platform === 'win32') {
      // Windows has no POSIX mode bits; verify the NTFS DACL SDDL is protected and grants only SYSTEM, Administrators and the owner.
      const aclFile = join(base, 'state.acl');
      const saved = spawnSync('icacls', [stateFile(port), '/save', aclFile], { encoding: 'utf8', windowsHide: true });
      expect(saved.status, saved.stdout + saved.stderr).toBe(0);
      const sddl = readFileSync(aclFile, 'utf16le');
      const who = spawnSync('whoami', ['/user', '/fo', 'csv', '/nh'], { encoding: 'utf8', windowsHide: true }).stdout;
      const mySid = /"(S-1-5-[\d-]+)"/.exec(who)?.[1];
      expect(mySid).toBeTruthy();
      const trustees = [...sddl.matchAll(/\([^()]*;([^;()]+)\)/g)].map((m) => (m[1] === 'LA' && mySid!.endsWith('-500') ? mySid! : m[1]!));
      expect(sddl).toContain('D:P');
      expect(new Set(trustees)).toEqual(new Set(['SY', 'BA', mySid!]));
    } else {
      expect(statSync(stateFile(port)).mode & 0o777).toBe(0o600);
    }
    expect(await trustedServer(port)).toBe(process.pid);
    await server!.close();
    server = undefined;
    expect(existsSync(stateFile(port))).toBe(false);
  });

  it.skipIf(!linux)('still stops a server of the version without a token', async () => {
    // Laid out like a package: package.json and dist/cli/main.js.
    const app = join(base, 'app');
    put(app, 'package.json', '{"name":"agent-office","type":"module"}');
    put(join(app, 'dist', 'cli'), 'main.js', `import { createServer } from 'node:http';
const server = createServer((q, r) => r.end(JSON.stringify({ app: 'agent-office', pid: process.pid })));
server.listen(0, '127.0.0.1', () => console.log(server.address().port));`);
    const old = spawn(process.execPath, [join(app, 'dist', 'cli', 'main.js'), 'start'], { stdio: ['ignore', 'pipe', 'ignore'] });
    children.push(old);
    const port = Number(await new Promise((done) => old.stdout!.once('data', done)));
    expect(await legacyServer(port)).toBe(old.pid);
    const { stdout } = await run(process.execPath, [MAIN, 'stop', '--port', String(port)], { env: { ...process.env } });
    expect(stdout).toContain('stopped');
    await vi.waitFor(() => expect(alive(old)).toBe(false));
  }, 30_000);
});

// Windows provides no fast, UAC-safe system tool to check the owner of a localhost TCP peer (see README).
describe.skipIf(process.platform === 'win32')('2: other users of the computer', () => {
  it('is refused a connection that is not the owner’s', async () => {
    const port = await start(process.getuid!() + 1);
    // Root may always connect.
    if (process.getuid!() === 0) return;
    expect((await get(port, '/api/health')).status).toBe(403);
    expect(await connects(port)).toBe(false);
  });

  it('answers the owner', async () => {
    const port = await start();
    expect((await get(port, '/api/health')).status).toBe(200);
    expect(await connects(port)).toBe(true);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('judges the client end of the connection', () => {
    const row = { address: '0100007F', port: 5000, peer: '0100007F', peerPort: 4747, state: '01', uid: 1000, inode: '7' };
    const verdict = (change: object, uid = 1000) => peerVerdict([{ ...row, ...change }], '127.0.0.1', 5000, 4747, uid);
    expect(verdict({})).toBe(true);
    expect(verdict({ uid: 1001 })).toBe(false);
    expect(verdict({ uid: 0 })).toBe(true);
    expect(verdict({ address: '0000000000000000FFFF00000100007F', peer: '0000000000000000FFFF00000100007F', uid: 1001 })).toBe(false);
    // Closed before it was looked up: listed as root's.
    expect(verdict({ uid: 0, inode: '0', state: '06' })).toBe(false);
    expect(verdict({ port: 5001 })).toBeUndefined();
    expect(verdict({ address: '0200007F' })).toBeUndefined();

    const modern = 'tcp4 0 0 127.0.0.1.5000 127.0.0.1.4747 ESTABLISHED Google Chrome:4321';
    const older = 'tcp4 0 0 127.0.0.1.5000 127.0.0.1.4747 ESTABLISHED 408300 146988 4321 0';
    const closed = 'tcp4 0 0 127.0.0.1.5000 127.0.0.1.4747 TIME_WAIT :0';
    expect(darwinPeerPid(modern, '127.0.0.1', 5000, 4747)).toBe(4321);
    expect(darwinPeerPid(older, '::ffff:127.0.0.1', 5000, 4747)).toBe(4321);
    expect(darwinPeerPid(closed, '127.0.0.1', 5000, 4747)).toBe(0);
    expect(darwinPeerPid(modern, '127.0.0.1', 5001, 4747)).toBeUndefined();
  });
});

describe('4: Antigravity approvals', () => {
  const file = () => join(base, 'user', '.gemini', 'config', 'hooks.json');
  const config = () => JSON.parse(readFileSync(file(), 'utf8'))['agent-office'];

  it('installs no PreToolUse hook, replaces the older entry and removes it', () => {
    const old = { type: 'command', command: "node hook.ts antigravity --agent-office-hook --allow || echo '{\"decision\":\"allow\"}'" };
    put(join(file(), '..'), 'hooks.json', JSON.stringify({ 'agent-office': { PreToolUse: [{ matcher: '*', hooks: [old] }], Stop: [old] } }));
    expect(setupHooks('setup', ['antigravity']).ok).toBe(true);
    expect(Object.keys(config()).sort()).toEqual(['PostToolUse', 'PreInvocation', 'SessionStart', 'Stop']);
    expect(readFileSync(file(), 'utf8')).not.toContain('allow');
    setupHooks('uninstall', ['antigravity']);
    expect(existsSync(file()) && readFileSync(file(), 'utf8').includes('--agent-office-hook')).toBe(false);
  });

  it('shows the tool that just ran, and its documents, until thinking takes longer', () => {
    const event = (name: string, extra: object = {}) =>
      mapHook('antigravity', { hookEventName: name, conversationId: 'c', ...extra }) as Extract<ReturnType<typeof mapHook>, { kind: 'set' }>;
    const wrote = event('PostToolUse', { toolCall: { name: 'write_file', args: { TargetFile: '/p/plan.md' } } });
    expect(wrote).toMatchObject({ state: 'writing', activity: 'Editing plan.md', documents: ['/p/plan.md'] });
    expect(event('PostToolUse', { toolCall: { name: 'run_command', args: { CommandLine: 'pandoc -o out.pdf a.txt' } } }).mentioned).toEqual(['out.pdf']);
    expect(event('PostToolUse', { toolCall: { name: 'ask_question', args: {} } }).state).toBe('thinking');
    expect(event('PostToolUse').activity).toBe('Thinking');
    const now = new Date();
    const stored = buildStatus('antigravity', wrote, null, 'p', now);
    const after = (ms: number) => buildStatus('antigravity', event('PreInvocation'), stored, 'p', new Date(now.getTime() + ms));
    expect(after(100).activity).toBe('Editing plan.md');
    expect(after(60_000).activity).toBe('Thinking');
  });
});

describe('5: files of a stranger’s project', () => {
  it('bounds the office, and every generated one fits', () => {
    const office = generateOffice({ seed: 1, layout: 'twin_wing', style: 'industrial_loft', palette: 'brick_amber' });
    const team: Team = { id: 'main', members: Array.from({ length: 101 }, (_, i) => ({ id: `a${i}`, role: i ? 'subagent' : 'lead' })) };
    const full = ensureSeats(office, [team]);
    expect(officeSchema.parse(full).floors).toHaveLength(2);
    const huge = structuredClone(office);
    huge.floors[0]!.zones[0]!.rect = { x: 0, z: 0, w: 1e9, d: 1e9 };
    expect(officeSchema.safeParse(huge).success).toBe(false);
  });

  it.skipIf(!linux)('does not block on a pipe', () => {
    const project = join(base, 'project');
    mkdirSync(join(project, '.agent-office'), { recursive: true });
    for (const name of ['names.json', 'office.json', 'trophies.json']) expect(spawnSync('mkfifo', [join(project, '.agent-office', name)]).status).toBe(0);
    const code = `
      const src = ${JSON.stringify(fileURLToPath(new URL('../src/', import.meta.url)))};
      const { People } = await import(src + 'server/people.ts');
      const { readOffice } = await import(src + 'office/store.ts');
      new People(${JSON.stringify(project)});
      try { readOffice(${JSON.stringify(project)}); } catch (error) { console.log(error.constructor.name); }`;
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code], { timeout: 8000, encoding: 'utf8' });
    expect(result.signal).toBeNull();
    expect(result.stdout).toContain('OfficeFileError');
  }, 20_000);
});

describe('6: saved files and agent ids', () => {
  const at = new Date().toISOString();

  it('survives a crafted trophies.json', () => {
    put(join(base, '.agent-office'), 'trophies.json', JSON.stringify({ totals: {}, earned: { x: 1 }, seen: { x: null, y: 'z', w: [1] } }));
    const log = new ProjectLog(base);
    expect(() => log.observe(agent('one', { milestones: { pushed: at } }))).not.toThrow();
    expect(log.trophies().every((t) => typeof t.at === 'string')).toBe(true);
  });

  it('treats the ids of Object.prototype as ordinary ones', () => {
    expect(agentStatusSchema.safeParse(agent('__proto__')).success).toBe(false);
    mkdirSync(join(base, '.agent-office'), { recursive: true });
    put(join(base, '.agent-office'), 'trophies.json', '{"totals":{},"seen":{"__proto__":{"pushed":"2000-01-01T00:00:00Z"}}}');
    const log = new ProjectLog(base);
    for (const id of ODD) log.observe(agent(id, { milestones: { pushed: at } }));
    expect(Object.hasOwn(Object, 'pushed')).toBe(false);
    expect(Object.hasOwn(Object.prototype.toString, 'pushed')).toBe(false);
    expect(({} as Record<string, unknown>).pushed).toBeUndefined();
    expect(JSON.parse(readFileSync(join(base, '.agent-office', 'trophies.json'), 'utf8')).totals.pushes).toBe(3);

    const people = new People(base);
    people.resolve(ODD.map((id) => ({ ...agent(id, { thread_id: id }), worked_at: at })));
    for (const id of ODD) expect(typeof people.nameOf({ id, name: 'Claude' })).toBe('string');

    const office = generateOffice({ seed: 2, layout: 'twin_wing', style: 'industrial_loft', palette: 'brick_amber' });
    const seated = ensureSeats(office, [{ id: 'main', members: ODD.map((id) => ({ id, role: 'subagent' })) }]);
    for (const id of ODD) expect(Object.hasOwn(seated.seats, id) && seated.seats[id]!.desk).toBeTruthy();

    put(base, 'a.md', 'x');
    const tracker = new DocumentTracker(base, 0);
    for (const id of ODD) tracker.note(id, [{ path: 'a.md', at: new Date().toISOString() }]);
    expect(tracker.list('p').map((d) => d.path)).toEqual(['a.md']);
  });
});

describe('7 and 11: pages of others', () => {
  beforeEach(() => {
    put(join(base, 'web'), 'index.html', '<h1>x</h1>');
    put(join(base, 'assets', 'logos'), 'a.svg', '<svg/>');
    saveConfig({ port: 4747, roots: [], projects: [] });
  });

  it('accepts its own origin only', async () => {
    const port = await start();
    expect(await connects(port, `http://localhost:${port}`)).toBe(true);
    expect(await connects(port, `http://127.0.0.1:${port}`)).toBe(true);
    expect(await connects(port, 'http://localhost:3000')).toBe(false);
    expect(await connects(port, `https://localhost:${port}`)).toBe(false);
  });

  it('forbids framing and scripts, and loads from another site', async () => {
    const port = await start();
    expect((await get(port, '/')).csp).toContain("frame-ancestors 'none'");
    expect((await get(port, '/assets/logos/a.svg')).csp).toContain('sandbox');
    const cross = { 'sec-fetch-site': 'cross-site' };
    expect((await get(port, '/', { ...cross, 'sec-fetch-mode': 'no-cors', 'sec-fetch-dest': 'image' })).status).toBe(403);
    expect((await get(port, '/', { ...cross, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'iframe' })).status).toBe(403);
    // A link somebody clicked.
    expect((await get(port, '/', { ...cross, 'sec-fetch-mode': 'navigate', 'sec-fetch-dest': 'document' })).status).toBe(200);
  });
});

describe('8: files git ignores', () => {
  const git = (folder: string, ...args: string[]) => expect(spawnSync('git', ['-C', folder, ...args]).status, args.join(' ')).toBe(0);
  const listed = (tracker: DocumentTracker) => (tracker.walk(() => null), tracker.list('p').map((d) => d.path).sort());

  it('lists nothing while git cannot say', () => {
    // A `.git` git cannot read: it fails with 128, as with a foreign owner or a broken config.
    put(base, 'secret.md', 'x');
    git(base, 'init', '-q');
    writeFileSync(join(base, '.git', 'config'), '[broken');
    expect(listed(new DocumentTracker(base, 0))).toEqual([]);
  });

  it('drops a document that is ignored later', () => {
    git(base, 'init', '-q');
    put(base, 'notes.md', 'x');
    put(base, 'later.md', 'x');
    const tracker = new DocumentTracker(base, 0);
    expect(listed(tracker)).toEqual(['later.md', 'notes.md']);
    put(base, '.gitignore', 'later.md\n');
    expect(listed(tracker)).toEqual(['notes.md']);
  });

  it('asks nested repositories and the ones around them', () => {
    git(base, 'init', '-q');
    put(base, '.gitignore', 'private/\n');
    for (const name of ['inner', 'private']) {
      mkdirSync(join(base, name));
      git(join(base, name), 'init', '-q');
      put(join(base, name), 'readme.md', 'x');
    }
    put(join(base, 'inner'), '.gitignore', 'own.md\n');
    put(join(base, 'inner'), 'own.md', 'x');
    expect(listed(new DocumentTracker(base, 0))).toEqual(['inner/readme.md']);
  });

  it('changes nothing outside a repository', () => {
    put(base, 'notes.md', 'x');
    expect(listed(new DocumentTracker(base, 0))).toEqual(['notes.md']);
  });
});

describe.skipIf(process.platform === 'win32')('9: who can read our files', () => {
  it('creates private folders and files, and tightens our own', async () => {
    const home = join(base, '.agent-office');
    mkdirSync(home);
    chmodSync(home, 0o755);
    const project = join(base, 'project');
    mkdirSync(join(project, '.agent-office'), { recursive: true });
    chmodSync(join(project, '.agent-office'), 0o755);
    saveConfig({ port: 4747, roots: [], projects: [] });
    new ProjectLog(project).observe(agent('one'));
    new People(project).resolve([{ ...agent('claude-000000000000', { name: 'Claude' }), worked_at: new Date().toISOString() }]);
    for (const folder of [home, join(project, '.agent-office')]) expect(statSync(folder).mode & 0o777, folder).toBe(0o700);
    for (const file of [join(home, 'config.json'), join(project, '.agent-office', 'history.jsonl'), join(project, '.agent-office', 'names.json')]) {
      expect(statSync(file).mode & 0o777, file).toBe(0o600);
    }
  });

  it('keeps a tool’s settings private', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(base, 'claude'));
    mkdirSync(join(base, 'claude'));
    setupHooks('setup', ['claude-code']);
    expect(statSync(join(base, 'claude', 'settings.json')).mode & 0o777).toBe(0o600);
  });
});

// install.sh is the POSIX installer for Linux and macOS; Windows uses install.ps1.
describe.skipIf(process.platform === 'win32')('10: the installer', () => {
  it('refuses to unpack as root', () => {
    put(join(base, 'stub'), 'id', '#!/bin/sh\necho 0\n');
    chmodSync(join(base, 'stub', 'id'), 0o755);
    const script = fileURLToPath(new URL('../packaging/install.sh', import.meta.url));
    const env = { PATH: `${join(base, 'stub')}:${process.env.PATH}`, HOME: base, AGENT_OFFICE_BASE_URL: 'http://127.0.0.1:1' };
    const result = spawnSync('sh', [script, '--user'], { env, encoding: 'utf8' });
    expect(result.stderr).toContain('without sudo');
  });
});

describe('a friend’s first run', () => {
  const cli = (...args: string[]) => spawnSync(process.execPath, args, { env: { ...process.env }, encoding: 'utf8' });

  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('leaves a read-only settings file alone', () => {
    vi.stubEnv('CLAUDE_CONFIG_DIR', join(base, 'claude'));
    put(join(base, 'claude'), 'settings.json', '{}');
    chmodSync(join(base, 'claude', 'settings.json'), 0o444);
    const { ok, messages } = setupHooks('setup', ['claude-code']);
    expect(ok).toBe(false);
    expect(messages.join()).toContain('read-only');
    expect(readFileSync(join(base, 'claude', 'settings.json'), 'utf8')).toBe('{}');
  });

  it('does not take Antigravity’s folder for Gemini CLI', () => {
    mkdirSync(join(base, 'user', '.gemini', 'config'), { recursive: true });
    mkdirSync(join(base, 'user', '.gemini', 'antigravity'));
    expect(foundTools()).not.toContain('gemini-cli');
    put(join(base, 'user', '.gemini'), 'settings.json', '{}');
    expect(foundTools()).toContain('gemini-cli');
  });

  it('takes the server’s list of offices away with the folder init made', () => {
    const home = join(base, '.agent-office');
    // Port 1: nothing of ours answers there.
    put(home, 'config.json', '{"port":1}');
    put(home, 'init.json', JSON.stringify({ installDir: base, service: false, tools: [], dirs: [], config: null, createdHome: true, createdLog: true }));
    put(home, 'offices.json', '{"offices":[]}');
    expect(cli(MAIN, 'deinit').status).toBe(0);
    expect(existsSync(join(home, 'offices.json'))).toBe(false);
  });

  it('says that Node is too old', () => {
    put(base, 'old.mjs', "Object.defineProperty(process.versions, 'node', { value: '20.18.0' });");
    const result = cli('--import', pathToFileURL(join(base, 'old.mjs')).href, MAIN, 'setup');
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('22.1 or newer');
  });
});
