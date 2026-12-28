import { mkdirSync, readFileSync, rmSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { findProject, listProjects, loadConfig, saveConfig } from '../src/server/config.ts';
import { put, tempDir } from './helpers.ts';

let base: string;
beforeEach(() => {
  base = tempDir();
  vi.stubEnv('AGENT_OFFICE_HOME', join(base, 'home'));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

describe('config', () => {
  it('uses defaults when the file is missing', () => {
    expect(loadConfig()).toEqual({ port: 4747, roots: [], projects: [], openWithT3: true, checkUpdates: true });
  });

  it('validates openWithT3 and checkUpdates as booleans', () => {
    put(join(base, 'home'), 'config.json', '{"openWithT3": false, "checkUpdates": false}');
    expect(loadConfig()).toMatchObject({ openWithT3: false, checkUpdates: false });
    put(join(base, 'home'), 'config.json', '{"openWithT3": "yes"}');
    expect(() => loadConfig()).toThrow(/"openWithT3"/);
    expect(readFileSync(join(base, 'home', 'config.json'), 'utf8')).toBe('{"openWithT3": "yes"}');
    put(join(base, 'home'), 'config.json', '{"checkUpdates": 1}');
    expect(() => loadConfig()).toThrow(/"checkUpdates"/);
    expect(readFileSync(join(base, 'home', 'config.json'), 'utf8')).toBe('{"checkUpdates": 1}');
  });

  it('reports an invalid file and leaves it untouched', () => {
    put(join(base, 'home'), 'config.json', '{ nope');
    expect(() => loadConfig()).toThrow(/Invalid config file/);
    expect(readFileSync(join(base, 'home', 'config.json'), 'utf8')).toBe('{ nope');
  });

  it('lists root subfolders and single folders, deduplicated, skipping hidden and missing ones', () => {
    for (const dir of ['root/a', 'root/b', 'root/.hidden', 'other']) mkdirSync(join(base, dir), { recursive: true });
    if (process.platform !== 'win32') symlinkSync(join(base, 'root', 'a'), join(base, 'root', 'a-link'));
    saveConfig({
      port: 4747,
      roots: [join(base, 'root'), join(base, 'missing-root')],
      projects: [{ path: join(base, 'root', 'b'), name: 'Bee' }, { path: join(base, 'other') }, { path: join(base, 'gone') }],
    });
    expect(listProjects().map((p) => p.name)).toEqual(['a', 'Bee', 'other']);
  });

  it('finds the longest containing project by path segments', () => {
    for (const dir of ['app/packages/ui/src', 'app-two']) mkdirSync(join(base, dir), { recursive: true });
    saveConfig({ port: 4747, roots: [], projects: [{ path: join(base, 'app') }, { path: join(base, 'app/packages/ui') }] });
    expect(findProject(join(base, 'app'))?.name).toBe('app');
    expect(findProject(join(base, 'app/packages'))?.name).toBe('app');
    expect(findProject(join(base, 'app/packages/ui/src'))?.name).toBe('ui');
    expect(findProject(join(base, 'app-two'))).toBeUndefined();
    expect(findProject(base)).toBeUndefined();
  });

  it('counts a git worktree elsewhere as its main project, only when git confirms it', () => {
    const app = join(base, 'app');
    const tree = join(base, 'trees/app-1');
    mkdirSync(join(tree, 'src'), { recursive: true });
    const record = join(app, '.git/worktrees/app-1');
    put(record, 'gitdir', `${join(tree, '.git')}\n`);
    put(tree, '.git', `gitdir: ${record}\n`);
    put(join(base, 'fake'), '.git', `gitdir: ${record}\n`);
    saveConfig({ port: 4747, roots: [], projects: [{ path: app }] });
    expect(findProject(join(tree, 'src'))?.name).toBe('app');
    expect(findProject(join(base, 'fake'))).toBeUndefined();
  });
});
