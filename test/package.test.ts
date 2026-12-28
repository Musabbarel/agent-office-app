// Builds the self-contained package and runs a first run with it, in a throwaway home without touching the login service.
import { exec, execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { plistFile, taskLauncher, taskXml, unitFile } from '../src/cli/service.ts';
import { put, tempDir } from './helpers.ts';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));

it('quotes unit file arguments for systemd', () => {
  const unit = unitFile(['/n o/node', '/a%b/$x/main.js', 'start'], { AGENT_OFFICE_HOME: '/h "q"' });
  expect(unit).toContain('ExecStart="/n o/node" "/a%%b/$$x/main.js" start\n');
  expect(unit).toContain('Environment="AGENT_OFFICE_HOME=/h \\"q\\""\n');
});

it('escapes launchd plist and Windows Task Scheduler definitions', () => {
  const plist = plistFile(['/Users/Müsab & Co/node', "/it's <main>.js", 'start'], { AGENT_OFFICE_HOME: '/h&"q"' }, '/log/a&b.log');
  expect(plist).toContain('<string>/Users/Müsab &amp; Co/node</string>');
  expect(plist).toContain('<string>/it&apos;s &lt;main&gt;.js</string>');
  expect(plist).toContain('<key>SuccessfulExit</key>\n    <false/>');
  expect(plist).toContain('<string>/log/a&amp;b.log</string>');

  const launcher = taskLauncher(['C:\\Program Files\\nodejs\\node.exe', 'C:\\Users\\Müsab "Q"\\main.js', 'start'], {
    AGENT_OFFICE_HOME: 'C:\\Users\\Müsab\\home',
  });
  expect(launcher).toContain('env("AGENT_OFFICE_HOME") = "C:\\\\Users\\\\Müsab\\\\home";');
  expect(launcher).toContain('shell.Run(cmd, 0, true)');

  const xml = taskXml('PC\\Müsab & Co', 'C:\\Users\\Müsab & Co\\.agent-office\\task.js');
  expect(xml).toContain('<UserId>PC\\Müsab &amp; Co</UserId>');
  expect(xml).toContain('<RunLevel>LeastPrivilege</RunLevel>');
  expect(xml).toContain('<Command>wscript.exe</Command>');
  expect(xml).toContain('&quot;C:\\Users\\Müsab &amp; Co\\.agent-office\\task.js&quot;');
});

describe('package', () => {
  const base = tempDir();
  const out = join(base, 'release');
  const home = join(base, 'home ü');
  const app = join(out, `agent-office-${version}`);
  const main = join(app, 'dist', 'cli', 'main.js');
  const env = {
    ...process.env,
    PATH: `${join(base, 'stub')}${delimiter}${process.env.PATH}`,
    HOME: home,
    USERPROFILE: home,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    AGENT_OFFICE_HOME: join(home, '.agent-office'),
    ...(process.platform === 'win32' ? { AGENT_OFFICE_NO_SERVICE: '1' } : {}),
  };
  const cli = async (...args: string[]): Promise<string> =>
    (process.platform === 'win32'
      ? await run(process.execPath, [main, ...args], { env, cwd: base })
      : await run(main, args, { env, cwd: base })
    ).stdout;
  let port = 0;

  beforeAll(async () => {
    // Without the login service, so that the real user session is never touched.
    if (process.platform !== 'win32') {
      for (const tool of ['systemctl', 'launchctl']) {
        put(join(base, 'stub'), tool, '#!/bin/sh\nexit 1\n');
        chmodSync(join(base, 'stub', tool), 0o755);
      }
    }
    port = await new Promise<number>((done) => {
      const probe = createServer().listen(0, '127.0.0.1', () => {
        const { port } = probe.address() as { port: number };
        probe.close(() => done(port));
      });
    });
    mkdirSync(env.CLAUDE_CONFIG_DIR, { recursive: true });
    mkdirSync(join(home, '.t3', 'projects', 'demo'), { recursive: true });
    put(env.AGENT_OFFICE_HOME, 'config.json', `{"port":${port}}`);
    await run(process.execPath, [join(repo, 'packaging', 'build.ts'), '--out', out], { cwd: repo });
  }, 120_000);
  afterAll(async () => {
    if (existsSync(main)) await cli('stop');
    rmSync(base, { recursive: true, force: true });
  });

  it('lists every uploaded file in SHA256SUMS and builds a clean npm package', async () => {
    const [first, ...lines] = readFileSync(join(out, 'SHA256SUMS'), 'utf8').trimEnd().split('\n');
    expect(first).toBe(`# agent-office ${version}`);
    const uploaded = readdirSync(out, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name !== 'SHA256SUMS').map((entry) => entry.name);
    expect(lines).toEqual(uploaded.sort().map((file) => `${createHash('sha256').update(readFileSync(join(out, file))).digest('hex')}  ${file}`));
    expect(uploaded).toEqual(expect.arrayContaining(['install.sh', 'install.ps1', 'latest.txt']));

    const npm = join(out, 'npm');
    const manifest = JSON.parse(readFileSync(join(npm, 'package.json'), 'utf8'));
    expect(manifest).toMatchObject({ name: 'agent-office-app', version, homepage: 'https://musabbarel.github.io/agent-office-app/' });
    expect(Object.keys(manifest.bin)).toEqual(['agent-office-app', 'agent-office']);
    expect(manifest.dependencies ?? manifest.scripts).toBeUndefined();
    // A shell, because npm is a .cmd file on Windows.
    const { stdout } = await promisify(exec)('npm pack --dry-run --json', { cwd: npm, maxBuffer: 1 << 24 });
    // An array up to npm 11, an object by name after it.
    const packed: string[] = (Object.values(JSON.parse(stdout))[0] as { files: { path: string }[] }).files.map((file: { path: string }) => file.path);
    expect([...new Set(packed.map((path) => path.split('/')[0]))].sort()).toEqual(
      ['LICENSE', 'README.md', 'THIRD-PARTY-NOTICES.md', 'assets', 'dist', 'docs', 'package.json', 'share'],
    );
    expect(packed.filter((path) => /(^|\/)\.|node_modules|\.ts$|\.map$|\.pem$/.test(path))).toEqual([]);
  }, 60_000);

  it('runs without node_modules: init, a hook event, deinit', async () => {
    for (const archive of [`agent-office-${version}-linux.tar.gz`, `agent-office-${version}-windows.zip`]) {
      const digest = createHash('sha256').update(readFileSync(join(out, archive))).digest('hex');
      expect(readFileSync(join(out, `${archive}.sha256`), 'utf8')).toBe(`${digest}  ${archive}\n`);
    }
    expect(existsSync(join(out, 'install.sh'))).toBe(true);
    expect(existsSync(join(out, 'install.ps1'))).toBe(true);
    expect((await cli('--version')).trim()).toBe(version);
    // ws must not look for its native helpers in the folders above an installation.
    expect(readFileSync(main, 'utf8')).not.toMatch(/require\w*\(["'](bufferutil|utf-8-validate)/);
    await cli('init', '--no-browser');
    const settings = join(env.CLAUDE_CONFIG_DIR, 'settings.json');
    const hook = JSON.parse(readFileSync(settings, 'utf8')).hooks.UserPromptSubmit[0].hooks[0];
    expect(hook.args[0]).toBe(join(app, 'dist', 'hooks', 'hook.js'));
    const project = join(home, '.t3', 'projects', 'demo');
    const input = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 's', cwd: project });
    expect(spawnSync(hook.command, hook.args, { input, env }).status).toBe(0);
    expect(readdirSync(join(project, '.agent-office', 'agents'))).toHaveLength(1);
    for (const path of ['/', '/assets/models/agents/agent_rig.glb', '/assets/textures/wood_color.webp']) {
      expect((await fetch(`http://127.0.0.1:${port}${path}`)).status, path).toBe(200);
    }
    await cli('deinit');
    expect(existsSync(settings)).toBe(false);
    expect(JSON.parse(readFileSync(join(env.AGENT_OFFICE_HOME, 'config.json'), 'utf8'))).toEqual({ port });
    await expect(fetch(`http://127.0.0.1:${port}/api/health`)).rejects.toThrow();
  }, 60_000);
});
