import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setupHooks } from '../src/hooks/setup.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import { put, tempDir } from './helpers.ts';

const HOOK = fileURLToPath(new URL('../src/hooks/hook.ts', import.meta.url));

let base: string;
let project: string;
beforeEach(() => {
  base = tempDir();
  project = join(base, 'shop');
  mkdirSync(project);
  for (const [name, path] of Object.entries({ HOME: 'user', USERPROFILE: 'user', XDG_CONFIG_HOME: 'xdg', AGENT_OFFICE_HOME: 'office' })) {
    vi.stubEnv(name, join(base, path));
  }
  vi.stubEnv('T3CODE_THREAD_ID', '');
  put(join(base, 'office'), 'config.json', JSON.stringify({ projects: [{ path: project }] }));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const agentsDir = (): string => join(project, '.agent-office', 'agents');
const statuses = () =>
  readdirSync(agentsDir()).sort().map((name) => agentStatusSchema.parse(JSON.parse(readFileSync(join(agentsDir(), name), 'utf8'))));
const hook = (tool: string, input: string) => spawnSync(process.execPath, [HOOK, tool], { input, encoding: 'utf8' });

describe('cursor', () => {
  // The common fields and the events as Cursor's hook documentation gives them.
  const send = (name: string, extra: object = {}) =>
    hook('cursor', JSON.stringify({
      conversation_id: 'c1', generation_id: 'g1', model: 'gpt-6', hook_event_name: name, cursor_version: '3.0.0',
      workspace_roots: [project], user_email: null, transcript_path: null, ...extra,
    }));

  it('follows a session, keeps no content and never decides anything', () => {
    const step = (name: string, extra: object = {}) => {
      expect(send(name, extra)).toMatchObject({ status: 0, stdout: '{}\n', stderr: '' });
      return statuses()[0]!;
    };
    expect(step('sessionStart', { session_id: 'c1' })).toMatchObject({ state: 'idle', tool: 'cursor', provider: 'cursor', name: 'Cursor' });
    expect(step('beforeSubmitPrompt', { prompt: 'SECRET', attachments: [] }).state).toBe('thinking');
    const shell = step('postToolUse', {
      tool_name: 'Shell', tool_input: { command: 'npm test SECRET' }, tool_output: '{"exitCode":0,"stdout":"SECRET"}', cwd: project,
    });
    expect(shell.milestones?.tests_passed).toBeTruthy();
    const edited = step('afterFileEdit', { file_path: join(project, 'notes.md'), edits: [{ old_string: 'SECRET', new_string: 'SECRET' }] });
    expect(edited.documents?.map((d) => d.path)).toEqual(['notes.md']);
    expect(step('stop', { status: 'completed', loop_count: 0 }).state).toBe('done');
    expect(step('stop', { status: 'error' }).state).toBe('error');
    expect(JSON.stringify(statuses())).not.toContain('SECRET');
    expect(step('sessionEnd', { session_id: 'c1', reason: 'completed' }).closed).toBe(true);
  });

  it('is silent on bad input', () => {
    expect(hook('cursor', 'not json')).toMatchObject({ status: 0, stdout: '{}\n', stderr: '' });
    expect(existsSync(agentsDir())).toBe(false);
  });

  it('adds only hooks that gate nothing, keeps others and restores', () => {
    const dir = join(base, 'user', '.cursor');
    const original = '{"version": 1, "hooks": {"stop": [{"command": "mine"}]}}';
    put(dir, 'hooks.json', original);
    expect(setupHooks('setup', ['cursor']).ok).toBe(true);
    const config = JSON.parse(readFileSync(join(dir, 'hooks.json'), 'utf8'));
    expect(config.hooks.stop[0]).toEqual({ command: 'mine' });
    expect(config.hooks.stop[1].command).toContain('--agent-office-hook');
    for (const gate of ['preToolUse', 'beforeShellExecution', 'beforeMCPExecution', 'beforeReadFile', 'subagentStart']) {
      expect(config.hooks[gate]).toBeUndefined();
    }
    setupHooks('uninstall', ['cursor']);
    expect(readFileSync(join(dir, 'hooks.json'), 'utf8')).toBe(original);
  });

  it('removes a file it created', () => {
    setupHooks('setup', ['cursor']);
    expect(JSON.parse(readFileSync(join(base, 'user', '.cursor', 'hooks.json'), 'utf8')).version).toBe(1);
    setupHooks('uninstall', ['cursor']);
    expect(existsSync(join(base, 'user', '.cursor', 'hooks.json'))).toBe(false);
  });
});

describe('opencode', () => {
  const plugins = (): string => join(base, 'xdg', 'opencode', 'plugins');

  it('installs one plugin file, and removes exactly that', () => {
    put(plugins(), 'other.js', 'mine');
    expect(setupHooks('setup', ['opencode']).ok).toBe(true);
    expect(setupHooks('setup', ['opencode']).messages[0]).toContain('already');
    expect(readdirSync(plugins()).sort()).toEqual(['agent-office.js', 'other.js']);
    setupHooks('uninstall', ['opencode']);
    expect(readdirSync(plugins())).toEqual(['other.js']);
  });

  it('leaves a file of that name that is not ours', () => {
    put(plugins(), 'agent-office.js', 'mine');
    expect(setupHooks('setup', ['opencode']).ok).toBe(false);
    setupHooks('uninstall', ['opencode']);
    expect(readFileSync(join(plugins(), 'agent-office.js'), 'utf8')).toBe('mine');
  });

  // Events as recorded from a real OpenCode 2.6.7 session.
  it('reports a session and its subagent through the hook, and answers nothing', async () => {
    setupHooks('setup', ['opencode']);
    const { default: plugin } = await import(pathToFileURL(join(plugins(), 'agent-office.js')).href);
    const hooks: Record<string, (input: object) => unknown> = {};
    let emit!: (event: object) => void;
    const queued: object[] = [];
    const register = (name: string, run: (input: object) => unknown) => void (hooks[name] = run);
    const stop = await plugin.setup({
      location: { directory: project },
      session: {
        hook: register,
        get: async ({ sessionID }: { sessionID: string }) =>
          ({ id: sessionID, model: { id: 'big-pickle' }, ...(sessionID === 'ses_child' && { parentID: 'ses_1', agent: 'general' }) }),
      },
      tool: { hook: register },
      event: {
        async *subscribe() {
          for (;;) {
            if (!queued.length) await new Promise<void>((done) => (emit = (event) => (queued.push(event), done())));
            yield queued.shift()!;
          }
        },
      },
    });
    const lead = () => statuses().find((s) => s.role === 'lead')!;
    const state = () => statuses().map((s) => `${s.role} ${s.state}`).sort();

    hooks.prompt!({ sessionID: 'ses_1', prompt: { text: 'SECRET' } });
    hooks['execute.before']!({ sessionID: 'ses_1', tool: 'shell', input: { command: 'npm test' } });
    emit({ type: 'permission.asked', location: { directory: project }, data: { sessionID: 'ses_1', action: 'shell', resources: ['SECRET'] } });
    await vi.waitFor(() => expect(state()).toEqual(['lead waiting_for_user']), { timeout: 5000 });
    expect(statuses()[0]!.activity).toBe('Needs your approval: shell');

    emit({ type: 'permission.replied', location: { directory: project }, data: { sessionID: 'ses_1', reply: 'once' } });
    hooks['execute.after']!({
      sessionID: 'ses_1', tool: 'shell', input: { command: 'npm test' }, status: 'completed',
      result: { metadata: { exit: 0 }, content: 'SECRET' },
    });
    hooks['execute.before']!({ sessionID: 'ses_child', tool: 'read', input: { path: 'a.ts' } });
    await vi.waitFor(() => expect(state()).toEqual(['lead thinking', 'subagent reading']), { timeout: 5000 });
    expect(lead().milestones?.tests_passed).toBeTruthy();

    emit({ type: 'session.execution.succeeded', data: { sessionID: 'ses_child' } });
    emit({ type: 'session.execution.succeeded', data: { sessionID: 'ses_1' } });
    // Another folder's session is another instance's business.
    emit({ type: 'session.execution.failed', data: { sessionID: 'ses_elsewhere' } });
    await vi.waitFor(() => expect(state()).toEqual(['lead done', 'subagent reporting']), { timeout: 5000 });
    expect(lead().model).toBe('big-pickle');
    expect(JSON.stringify(statuses())).not.toContain('SECRET');
    await stop();
  }, 20_000);
});
