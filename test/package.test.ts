// Builds the self-contained package and runs a first run with it, in a throwaway home without systemd.
import { execFile, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:net';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { unitFile } from '../src/cli/service.ts';
import { put, tempDir } from './helpers.ts';

const run = promisify(execFile);
const repo = fileURLToPath(new URL('../', import.meta.url));
const { version } = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'));

it('quotes unit file arguments for systemd', () => {
  const unit = unitFile(['/n o/node', '/a%b/$x/main.js', 'start'], { AGENT_OFFICE_HOME: '/h "q"' });
  expect(unit).toContain('ExecStart="/n o/node" "/a%%b/$$x/main.js" start\n');
  expect(unit).toContain('Environment="AGENT_OFFICE_HOME=/h \\"q\\""\n');
});

describe.skipIf(process.platform !== 'linux')('package', () => {
  const base = tempDir();
  const out = join(base, 'release');
  const home = join(base, 'home');
  const app = join(out, `agent-office-${version}`);
  const main = join(app, 'dist', 'cli', 'main.js');
  const env = {
    PATH: `${join(base, 'stub')}${delimiter}${process.env.PATH}`,
    HOME: home,
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    AGENT_OFFICE_HOME: join(home, '.agent-office'),
  };
  const cli = async (...args: string[]): Promise<string> => (await run(main, args, { env, cwd: base })).stdout;
  let port = 0;

  beforeAll(async () => {
    // Without systemd, so that the real user session is never touched.
    put(join(base, 'stub'), 'systemctl', '#!/bin/sh\nexit 1\n');
    chmodSync(join(base, 'stub', 'systemctl'), 0o755);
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

  it('runs without node_modules: init, a hook event, deinit', async () => {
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
