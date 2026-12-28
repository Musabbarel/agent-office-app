import { spawn, spawnSync } from 'node:child_process';
import { cpSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildStatus, mapHook, TOOLS, type Tool } from '../src/hooks/map.ts';
import { hookCommand, setupHooks } from '../src/hooks/setup.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import { put, tempDir } from './helpers.ts';

const HOOK = fileURLToPath(new URL('../src/hooks/hook.ts', import.meta.url));

let base: string;
beforeEach(() => {
  base = tempDir();
  for (const [name, path] of Object.entries({
    HOME: 'user',
    USERPROFILE: 'user',
    CLAUDE_CONFIG_DIR: 'claude',
    CODEX_HOME: 'codex',
    XDG_CONFIG_HOME: 'xdg',
    AGENT_OFFICE_HOME: 'office',
  })) {
    vi.stubEnv(name, join(base, path));
  }
  // The tests may themselves run inside a delegated T3 Code session.
  vi.stubEnv('T3CODE_THREAD_ID', '');
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(base, { recursive: true, force: true });
});

const event = (tool: Tool, name: string, extra: object = {}): Record<string, unknown> =>
  tool === 'antigravity'
    ? { hookEventName: name, conversationId: 'c1', rootConversationId: 'c1', ...extra }
    : { hook_event_name: name, session_id: 's1', ...extra };

const mapped = (tool: Tool, name: string, extra: object = {}) => {
  const change = mapHook(tool, event(tool, name, extra));
  return change?.kind === 'set' ? change : undefined;
};
const used = (tool: Tool, toolName: string, args: object = {}) =>
  tool === 'antigravity'
    ? mapped(tool, 'PreToolUse', { toolCall: { name: toolName, args } })
    : mapped(tool, tool === 'gemini-cli' ? 'BeforeTool' : 'PreToolUse', { tool_name: toolName, tool_input: args });

describe('hook mapping', () => {
  it.each([
    ['claude-code', 'UserPromptSubmit', 'Read', 'Edit', 'Bash', 'Agent', 'Stop'],
    ['codex', 'UserPromptSubmit', 'read_file', 'apply_patch', 'Bash', 'spawn_agent', 'Stop'],
    ['antigravity', 'PreInvocation', 'read_file', 'edit_file', 'run_command', 'invoke_subagent', 'Stop'],
    ['gemini-cli', 'BeforeAgent', 'read_file', 'replace', 'run_shell_command', undefined, 'AfterAgent'],
  ] as const)('maps %s', (tool, prompt, read, edit, shell, spawnTool, stop) => {
    expect(mapped(tool, 'SessionStart')?.state).toBe('idle');
    expect(mapped(tool, prompt)?.state).toBe('thinking');
    expect(used(tool, read, { file_path: '/a/b.ts' })?.state).toBe('reading');
    expect(used(tool, edit, { file_path: '/a/b.ts' })?.state).toBe('coding');
    expect(used(tool, edit, { file_path: 'C:\\a\\notes.md' })).toMatchObject({ state: 'writing', activity: 'Editing notes.md' });
    expect(used(tool, shell)?.state).toBe('running');
    if (spawnTool) expect(used(tool, spawnTool)?.state).toBe('assigning');
    expect(mapped(tool, tool === 'gemini-cli' ? 'AfterTool' : 'PostToolUse')?.state).toBe('thinking');
    expect(mapped(tool, stop)?.state).toBe('done');
    expect(mapHook(tool, {})).toBeNull();
    expect(mapHook(tool, event(tool, 'Nonsense'))).toBeNull();
  });

  it('asks for the user only when the user is needed', () => {
    expect(mapped('claude-code', 'PermissionRequest', { tool_name: 'Bash' })?.state).toBe('waiting_for_user');
    expect(mapped('codex', 'PermissionRequest')?.state).toBe('waiting_for_user');
    expect(mapped('gemini-cli', 'Notification', { notification_type: 'ToolPermission' })?.state).toBe('waiting_for_user');
    expect(mapped('claude-code', 'Notification', { notification_type: 'idle_prompt' })).toBeUndefined();
    expect(used('antigravity', 'ask_question')?.state).toBe('waiting_for_user');
  });

  it('gives subagents their own id under the lead, and ends sessions', () => {
    const lead = mapped('claude-code', 'Stop')!;
    const sub = mapped('claude-code', 'PreToolUse', { agent_id: 'a1', agent_type: 'Explore', tool_name: 'Grep' })!;
    expect(sub).toMatchObject({ parentId: lead.id, name: 'Explore', state: 'reading' });
    expect(sub.id).not.toBe(lead.id);
    expect(mapped('claude-code', 'PreToolUse', { agent_id: 'a1', tool_name: 'Agent' })?.state).toBe('thinking');
    for (const change of [lead, sub]) expect(buildStatus('claude-code', change, null, 'p').team_id).toBeNull();
    expect(mapped('codex', 'SubagentStart', { agent_id: 'a1' })?.parentId).toBeTruthy();
    expect(mapped('codex', 'SubagentStop', { agent_id: 'a1' })?.state).toBe('reporting');
    expect(mapped('antigravity', 'Stop', { conversationId: 'c2' })).toMatchObject({ state: 'reporting' });
    expect(mapHook('claude-code', event('claude-code', 'SessionEnd'))).toEqual({ kind: 'end', id: lead.id, prune: true });
    expect(mapped('claude-code', 'PostToolUseFailure')?.state).toBe('thinking');
    expect(mapped('claude-code', 'StopFailure')?.state).toBe('error');
    expect(mapped('antigravity', 'Stop', { terminationReason: 'ERROR' })?.state).toBe('error');
  });

  it('never stores prompts, commands or contents', () => {
    const secret = 'sk-SECRET';
    const changes = [
      mapped('claude-code', 'UserPromptSubmit', { prompt: secret }),
      used('claude-code', 'Bash', { command: secret }),
      used('claude-code', 'Bash', { command: secret, description: secret }),
      used('claude-code', 'Write', { file_path: '/x/a.ts', content: secret }),
      used('claude-code', 'Grep', { pattern: secret }),
      used('codex', 'apply_patch', { command: `*** Begin Patch\n*** Update File: src/a.ts\n+${secret}` }),
      mapped('claude-code', 'Notification', { notification_type: 'permission_prompt', message: secret }),
    ];
    expect(JSON.stringify(changes)).not.toContain(secret);
    expect(changes[5]?.activity).toBe('Editing a.ts');
    expect(used('claude-code', 'Bash', { command: 'npm test', description: 'Run the tests' })?.activity).toBe('Run the tests');
  });

  it('builds valid statuses, keeping the stored model and following it for the provider', () => {
    for (const tool of TOOLS) {
      expect(() => agentStatusSchema.parse(buildStatus(tool, mapped(tool, 'Stop')!, undefined, 'p'))).not.toThrow();
    }
    const first = buildStatus('antigravity', mapped('antigravity', 'PreInvocation', { modelName: 'claude-opus-5-6' })!, null, 'p');
    const second = buildStatus('antigravity', mapped('antigravity', 'Stop')!, first, 'p');
    expect(second).toMatchObject({ model: 'claude-opus-5-6', provider: 'anthropic' });
  });
});

function run(tool: string, stdin: string, ...extra: string[]): Promise<{ code: number | null; out: string; err: string }> {
  return new Promise((done) => {
    const child = spawn(process.execPath, [HOOK, tool, ...extra]);
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.stdin.on('error', () => {});
    child.on('close', (code) => done({ code, out, err }));
    child.stdin.end(stdin);
  });
}

describe('hook runner', () => {
  let project: string;
  let agents: string;
  beforeEach(() => {
    project = join(base, 'my app ü');
    agents = join(project, '.agent-office', 'agents');
    mkdirSync(project);
    put(join(base, 'office'), 'config.json', JSON.stringify({ projects: [{ path: project }] }));
  });

  const send = (name: string, extra: object = {}, cwd = project) =>
    run('claude-code', JSON.stringify(event('claude-code', name, { cwd, ...extra })));
  const quiet = { code: 0, out: '', err: '' };

  it('writes and updates status files, and marks them ended', async () => {
    expect(await send('SessionStart', { model: 'claude-opus-5-6' })).toEqual(quiet);
    expect(readFileSync(join(project, '.agent-office', '.gitignore'), 'utf8')).toBe('*\n');
    await send('SubagentStart', { agent_id: 'a1', agent_type: 'Explore' });
    await send('UserPromptSubmit');
    const files = readdirSync(agents).sort();
    expect(files).toHaveLength(2);
    const lead = agentStatusSchema.parse(JSON.parse(readFileSync(join(agents, files[1]!), 'utf8')));
    expect(lead).toMatchObject({ model: 'claude-opus-5-6', state: 'thinking', project: 'my app ü' });

    // Someone else's file and an old finished one of ours.
    writeFileSync(join(agents, 'manual.json'), '{}');
    const old = join(agents, 'codex-000000000000.json');
    writeFileSync(old, '{}');
    utimesSync(old, new Date(0), new Date(0));
    expect(await send('SessionEnd')).toEqual(quiet);
    expect(readdirSync(agents).sort()).toEqual([...files, 'manual.json']);
    for (const name of files) {
      expect(agentStatusSchema.parse(JSON.parse(readFileSync(join(agents, name), 'utf8'))).finished_at).toBeDefined();
    }
    expect(readFileSync(join(agents, 'manual.json'), 'utf8')).toBe('{}');
  });

  const only = () => {
    const [name, ...rest] = readdirSync(agents);
    expect(rest).toEqual([]);
    return JSON.parse(readFileSync(join(agents, name!), 'utf8'));
  };

  it('keeps the first finish time, and a resumed session comes back with new work', async () => {
    await send('UserPromptSubmit');
    expect(only().finished_at).toBeUndefined();
    await send('Stop');
    const { finished_at } = only();
    expect(finished_at).toBeDefined();
    for (const name of ['Stop', 'Interrupt', 'SessionEnd']) {
      await send(name);
      expect(only().finished_at).toBe(finished_at);
    }
    expect(only().closed).toBe(true);
    await send('SessionStart', { source: 'resume' });
    // Opened again: it has just arrived, whatever ended before.
    expect(only()).toMatchObject({ state: 'idle', arrived_at: only().updated_at });
    expect(only().finished_at).toBeUndefined();
    expect(only().closed).toBeUndefined();
    await send('UserPromptSubmit');
    expect(only()).toMatchObject({ state: 'thinking' });
    expect(only().finished_at).toBeUndefined();
  });

  it('dates the end of work that had already stopped back to then', async () => {
    const stale = new Date(Date.now() - 60 * 60_000).toISOString();
    for (const [state, kept] of [['idle', true], ['coding', true], ['waiting_for_user', false]] as const) {
      await send('UserPromptSubmit');
      const file = join(agents, readdirSync(agents)[0]!);
      writeFileSync(file, JSON.stringify({ ...only(), state, updated_at: stale }));
      await send('SessionEnd');
      expect(only().finished_at === stale, state).toBe(kept);
    }
  });

  it('marks a stopped subagent and never deletes it', async () => {
    await send('SubagentStart', { agent_id: 'a1' });
    await send('SubagentStop', { agent_id: 'a1' });
    expect(only()).toMatchObject({ state: 'reporting', role: 'subagent' });
    expect(only().finished_at).toBeDefined();
  });

  it('does not choose a closed lead for a delegated session', async () => {
    await send('UserPromptSubmit');
    await send('SessionEnd');
    vi.stubEnv('T3CODE_THREAD_ID', 'thread:delegated-task:x');
    await run('claude-code', JSON.stringify(event('claude-code', 'UserPromptSubmit', { cwd: project, session_id: 'child' })));
    const roles = readdirSync(agents).map((name) => JSON.parse(readFileSync(join(agents, name), 'utf8')).role);
    expect(roles).toEqual(['lead', 'lead']);
  });

  it('writes a delegated T3 session as a subagent of the active lead, and keeps that choice', async () => {
    const statuses = () => Object.fromEntries(
      readdirSync(agents).map((name) => {
        const status = JSON.parse(readFileSync(join(agents, name), 'utf8'));
        return [status.id as string, status];
      }),
    );
    const as = (session: string, thread: string) => {
      vi.stubEnv('T3CODE_THREAD_ID', thread);
      return run('claude-code', JSON.stringify(event('claude-code', 'UserPromptSubmit', { cwd: project, session_id: session })));
    };
    const delegated = 'thread:delegated-task:command%3Ax';

    // Without a lead it stays a lead, and is never picked by another delegated session.
    await as('early', delegated);
    const early = Object.keys(statuses())[0]!;
    expect(statuses()[early]).toMatchObject({ role: 'lead', team_id: null });
    await as('boss', 'thread:123');
    const boss = Object.keys(statuses()).find((id) => id !== early)!;
    expect(await as('helper', delegated)).toEqual(quiet);
    const helper = Object.values(statuses()).find((s) => s.id !== early && s.id !== boss)!;
    expect(helper).toMatchObject({ role: 'subagent', parent_id: boss });
    await as('newer', 'thread:456');
    await as('helper', delegated);
    await as('early', delegated);
    expect(statuses()[helper.id]).toMatchObject({ role: 'subagent', parent_id: boss });
    expect(statuses()[early].role).toBe('lead');

    // Another process reporting an event of this session must not move it to its own thread.
    await as('helper', 'thread:delegated-task:other');
    expect(statuses()[helper.id].thread_id).toBe(delegated);
  });

  it('notes a passed test run without the command', async () => {
    await send('PostToolUse', { tool_name: 'Bash', tool_input: { command: 'SECRET=1 npm test' }, tool_response: {} });
    await send('UserPromptSubmit');
    const text = readFileSync(join(agents, readdirSync(agents)[0]!), 'utf8');
    expect(agentStatusSchema.parse(JSON.parse(text)).milestones?.tests_passed).toBeDefined();
    expect(text).not.toMatch(/SECRET|npm/);
  });

  it('prunes finished files after 12 hours, other files after a day, temp files early', async () => {
    mkdirSync(agents, { recursive: true });
    const add = (name: string, state: string, hours: number, extra: object = {}) => {
      const file = join(agents, name);
      writeFileSync(file, JSON.stringify({ state, ...extra }));
      const time = new Date(Date.now() - hours * 60 * 60_000);
      utimesSync(file, time, time);
    };
    const ended = { finished_at: new Date().toISOString() };
    add('codex-000000000001.json', 'done', 11, ended); // at home
    add('codex-000000000001-sub-00000001.json', 'reporting', 11, ended);
    add('codex-000000000001-sub-00000002.json', 'reporting', 13, ended); // forgotten
    add('codex-000000000001-sub-00000003.json', 'coding', 13); // still running
    add('.codex-000000000001.json.abc123.tmp', 'done', 1);
    add('codex-000000000002.json', 'done', 13, ended); // forgotten
    add('codex-000000000003.json', 'waiting_for_user', 13); // an open session
    add('codex-000000000003-sub-00000001.json', 'coding', 25);
    await send('SessionStart');
    expect(readdirSync(agents).filter((name) => !name.startsWith('claude-')).sort()).toEqual([
      'codex-000000000001-sub-00000001.json',
      'codex-000000000001-sub-00000003.json',
      'codex-000000000001.json',
      'codex-000000000003.json',
    ]);
  });

  it('reads a missing model from the transcript, and nothing else', async () => {
    const reply = (model: string, extra: object = {}) =>
      JSON.stringify({ type: 'assistant', message: { model, content: 'sk-SECRET' }, ...extra });
    const transcript = join(base, 's1.jsonl');
    const extra = { transcript_path: transcript };
    const models = () =>
      Object.fromEntries(
        readdirSync(agents).map((name) => {
          const text = readFileSync(join(agents, name), 'utf8');
          expect(text).not.toContain('sk-SECRET');
          const status = agentStatusSchema.parse(JSON.parse(text));
          return [status.role, status.model];
        }),
      );

    // No file yet.
    expect(await send('SessionStart', extra)).toEqual(quiet);
    expect(models()).toEqual({ lead: '' });

    // A huge file whose tail starts mid-line, then placeholders, a sidechain and garbage.
    const lines = [
      'x'.repeat(400_000),
      reply('claude-opus-5-6'),
      reply('<synthetic>'),
      reply('claude-haiku-5-5', { isSidechain: true }),
      '{"model": garbage',
    ];
    writeFileSync(transcript, lines.join('\n'));
    mkdirSync(join(base, 's1', 'subagents'), { recursive: true });
    writeFileSync(join(base, 's1', 'subagents', 'agent-a1.jsonl'), reply('claude-haiku-5-5', { isSidechain: true }));
    await send('UserPromptSubmit', extra);
    await send('PreToolUse', { ...extra, agent_id: 'a1', tool_name: 'Read' });
    expect(models()).toEqual({ lead: 'claude-opus-5-6', subagent: 'claude-haiku-5-5' });

    // A switch shows up when the turn stops, not before.
    writeFileSync(transcript, reply('claude-sonnet-5-6'));
    await send('PostToolUse', extra);
    expect(models().lead).toBe('claude-opus-5-6');
    await send('Stop', extra);
    expect(models().lead).toBe('claude-sonnet-5-6');

    writeFileSync(join(base, 'own.jsonl'), reply('claude-fable-5-2'));
    await send('SubagentStop', { ...extra, agent_id: 'a1', agent_transcript_path: join(base, 'own.jsonl') });
    expect(models().subagent).toBe('claude-fable-5-2');
  });

  it('stays silent on bad input, unknown folders and a broken config', async () => {
    expect(await run('claude-code', 'garbage{')).toEqual(quiet);
    expect(await run('claude-code', '')).toEqual(quiet);
    expect(await run('claude-code', 'null')).toEqual(quiet);
    expect(await run('nope', '{}')).toEqual(quiet);
    expect(await run('gemini-cli', 'garbage')).toEqual({ code: 0, out: '{}\n', err: '' });
    expect(await run('antigravity', '')).toEqual({ code: 0, out: '{}\n', err: '' });
    // Without an explicit decision, Antigravity's ACP build denies every tool call.
    expect(await run('antigravity', '', '--allow')).toEqual({ code: 0, out: '{"decision":"allow"}\n', err: '' });
    mkdirSync(join(base, 'other'));
    expect(await send('SessionStart', {}, join(base, 'other'))).toEqual(quiet);
    expect(readdirSync(join(base, 'other'))).toEqual([]);
    put(join(base, 'office'), 'config.json', '{ nope');
    expect(await send('SessionStart')).toEqual(quiet);
    expect(readdirSync(project)).toEqual([]);
  });

  it('exits by itself when stdin never ends', async () => {
    const child = spawn(process.execPath, [HOOK, 'claude-code']);
    const started = Date.now();
    const code = await new Promise((done) => child.on('close', done));
    expect(code).toBe(0);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('survives 20 parallel runs without damage or temp files', async () => {
    const results = await Promise.all(
      Array.from({ length: 20 }, () => send('PreToolUse', { tool_name: 'Read', tool_input: { file_path: 'a.ts' } })),
    );
    expect(results).toEqual(Array(20).fill(quiet));
    const files = readdirSync(agents);
    expect(files).toHaveLength(1);
    expect(agentStatusSchema.parse(JSON.parse(readFileSync(join(agents, files[0]!), 'utf8'))).state).toBe('reading');
  });
});

describe('setup and uninstall', () => {
  // The tools with a JSON config; OpenCode takes a plugin file (opencode-cursor.test.ts).
  const files = (): Record<Exclude<Tool, 'opencode'>, string> => ({
    cursor: join(base, 'user', '.cursor', 'hooks.json'),
    'claude-code': join(base, 'claude', 'settings.json'),
    codex: join(base, 'codex', 'hooks.json'),
    antigravity: join(base, 'user', '.gemini', 'config', 'hooks.json'),
    'gemini-cli': join(base, 'user', '.gemini', 'settings.json'),
  });
  const read = (file: string): string => readFileSync(file, 'utf8');
  // Unusual formatting, to prove the original bytes come back.
  const original = '{"model": "x",\n    "hooks": {"Stop": [{"hooks": [{"type": "command", "command": "mine"}]}]}}';

  it('round-trips every tool, is idempotent and backs up once', () => {
    for (const file of Object.values(files())) put(join(file, '..'), file.split(/[/\\]/).pop()!, original);
    expect(setupHooks('setup', [...TOOLS]).ok).toBe(true);
    const installed = Object.values(files()).map(read);
    for (const text of installed) {
      expect(text).toContain('--agent-office-hook');
      expect(JSON.parse(text).model).toBe('x');
      expect(text).toContain('mine');
    }
    expect(setupHooks('setup', [...TOOLS]).messages.every((m) => m.includes('already'))).toBe(true);
    expect(Object.values(files()).map(read)).toEqual(installed);
    for (const file of Object.values(files())) expect(read(`${file}.agent-office.bak`)).toBe(original);
    expect(setupHooks('uninstall').ok).toBe(true);
    for (const file of Object.values(files())) expect(read(file)).toBe(original);
  });

  it('keeps changes made after setup', () => {
    const file = files()['claude-code'];
    put(join(base, 'claude'), 'settings.json', original);
    setupHooks('setup', ['claude-code']);
    const config = JSON.parse(read(file));
    config.added = true;
    config.hooks.Stop.push({ hooks: [{ type: 'command', command: 'later' }] });
    writeFileSync(file, JSON.stringify(config));
    setupHooks('uninstall', ['claude-code']);
    const expected = JSON.parse(original);
    expected.added = true;
    expected.hooks.Stop.push({ hooks: [{ type: 'command', command: 'later' }] });
    expect(JSON.parse(read(file))).toEqual(expected);
  });

  it('detects tools by their folder and removes files it created', () => {
    mkdirSync(join(base, 'codex'), { recursive: true });
    expect(setupHooks('setup').messages).toHaveLength(1);
    setupHooks('uninstall');
    expect(readdirSync(join(base, 'codex'))).toEqual([]);
  });

  it('also covers the config folders T3 Code gives Antigravity', () => {
    const config = join(base, 'user', '.t3', 'userdata', 'providers', 'antigravity', 'abc', 'config');
    mkdirSync(config, { recursive: true });
    expect(setupHooks('setup').ok).toBe(true);
    expect(read(join(config, 'hooks.json'))).toContain('--agent-office-hook');
    setupHooks('uninstall');
    expect(readdirSync(config)).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('writes through a symlinked config', () => {
    put(join(base, 'dotfiles'), 'settings.json', original);
    mkdirSync(join(base, 'claude'));
    symlinkSync(join(base, 'dotfiles', 'settings.json'), files()['claude-code']);
    setupHooks('setup', ['claude-code']);
    expect(lstatSync(files()['claude-code']).isSymbolicLink()).toBe(true);
    expect(read(join(base, 'dotfiles', 'settings.json'))).toContain('--agent-office-hook');
    setupHooks('uninstall', ['claude-code']);
    expect(read(join(base, 'dotfiles', 'settings.json'))).toBe(original);
  });

  it('refuses files it cannot parse, and unknown tools', () => {
    put(join(base, 'claude'), 'settings.json', '// comment\n{}');
    expect(setupHooks('setup', ['claude-code']).ok).toBe(false);
    expect(read(files()['claude-code'])).toBe('// comment\n{}');
    expect(readdirSync(join(base, 'claude'))).toEqual(['settings.json']);
    expect(setupHooks('setup', ['notatool']).ok).toBe(false);
  });

  it('quotes paths', () => {
    expect(hookCommand('codex', 'linux', '/n o/node', "/it's ü/hook.ts")).toBe(
      `'/n o/node' '/it'\\''s ü/hook.ts' codex --agent-office-hook`,
    );
    expect(hookCommand('codex', 'win32', 'C:\\x\\node.exe', 'C:\\My Dir\\hook.ts')).toBe(
      'node "C:/My Dir/hook.ts" codex --agent-office-hook',
    );
  });

  it('executes written claude-code, codex and antigravity commands with spaces and non-ASCII in the user name', () => {
    const repoRoot = fileURLToPath(new URL('../', import.meta.url));
    const userHome = join(base, 'Müsab Ö User');
    const appDir = join(userHome, 'agent office');
    for (const rel of ['package.json', 'src/hooks', 'src/server/config.ts', 'src/shared']) {
      cpSync(join(repoRoot, rel), join(appDir, rel), { recursive: true });
    }
    const project = join(userHome, 'proje alanı');
    mkdirSync(project, { recursive: true });
    const env = {
      ...process.env,
      HOME: userHome,
      USERPROFILE: userHome,
      CLAUDE_CONFIG_DIR: join(userHome, '.claude'),
      CODEX_HOME: join(userHome, '.codex'),
      AGENT_OFFICE_HOME: join(userHome, '.agent-office'),
      T3CODE_THREAD_ID: '',
    };
    put(env.AGENT_OFFICE_HOME, 'config.json', JSON.stringify({ projects: [{ path: project }] }));

    const setupUrl = pathToFileURL(join(appDir, 'src/hooks/setup.ts')).href;
    const setupRun = spawnSync(
      process.execPath,
      ['--input-type=module', '-e', `const s = await import(${JSON.stringify(setupUrl)}); const r = s.setupHooks('setup', ['claude-code', 'codex', 'antigravity']); if (!r.ok || !['claude-code', 'codex', 'antigravity'].every((t) => s.hasHooks(t, true))) process.exit(1);`],
      { env, encoding: 'utf8', windowsHide: true },
    );
    expect(setupRun.status, setupRun.stderr).toBe(0);

    const claude = JSON.parse(readFileSync(join(env.CLAUDE_CONFIG_DIR, 'settings.json'), 'utf8')).hooks.UserPromptSubmit[0].hooks[0];
    const codex = JSON.parse(readFileSync(join(env.CODEX_HOME, 'hooks.json'), 'utf8')).hooks.UserPromptSubmit[0].hooks[0];
    const agy = JSON.parse(readFileSync(join(userHome, '.gemini', 'config', 'hooks.json'), 'utf8'))['agent-office'].PreInvocation[0];

    expect(claude.args[0]).toContain('Müsab Ö User');
    expect(codex.command).toContain('Müsab Ö User');
    expect(agy.command).toContain('Müsab Ö User');

    const claudeIn = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'c-1', cwd: project });
    expect(spawnSync(claude.command, claude.args, { input: claudeIn, env, windowsHide: true }).status).toBe(0);

    const codexIn = JSON.stringify({ hook_event_name: 'UserPromptSubmit', session_id: 'x-1', cwd: project });
    if (process.platform === 'win32') {
      expect(spawnSync(codex.command, { shell: true, input: codexIn, env, windowsHide: true }).status).toBe(0);
      for (const ps of ['powershell', 'pwsh']) {
        if (spawnSync(ps, ['-NoProfile', '-Command', 'exit 0'], { windowsHide: true }).status === 0) {
          expect(spawnSync(ps, ['-NoProfile', '-Command', codex.command], { input: codexIn, env, windowsHide: true }).status, ps).toBe(0);
        }
      }
    } else {
      expect(spawnSync('sh', ['-c', codex.command], { input: codexIn, env }).status).toBe(0);
    }

    const agyIn = JSON.stringify({ hookEventName: 'PreInvocation', conversationId: 'a-1', rootConversationId: 'a-1', cwd: project });
    const runAgy = () =>
      process.platform === 'win32'
        ? spawnSync(agy.command, { shell: true, input: agyIn, env, encoding: 'utf8', windowsHide: true })
        : spawnSync('sh', ['-c', agy.command], { input: agyIn, env, encoding: 'utf8' });
    const firstAgy = runAgy();
    expect(firstAgy.status, firstAgy.stderr).toBe(0);
    expect(JSON.parse(firstAgy.stdout)).toEqual({});

    const agents = readdirSync(join(project, '.agent-office', 'agents')).sort();
    expect(agents.map((f) => f.split('-')[0])).toEqual(['antigravity', 'claude', 'codex']);

    // Even after the hook script is moved away, Antigravity still receives `{}` and exit code 0.
    rmSync(join(appDir, 'src/hooks/hook.ts'));
    const fallbackAgy = runAgy();
    expect(fallbackAgy.status).toBe(0);
    expect(JSON.parse(fallbackAgy.stdout)).toEqual({});
  }, 30_000);
});
