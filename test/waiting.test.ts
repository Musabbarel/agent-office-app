import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStatus, mapHook, type Change, type Tool } from '../src/hooks/map.ts';
import { holdLeads, type Hold } from '../src/server/holds.ts';
import { agentStatusSchema, type AgentStatus } from '../src/shared/schema.ts';
import { effectiveState, FINISHED_HOME_AFTER_MS, idleSince, LOBBY_AFTER_MS, WAIT_LIMIT_MS } from '../src/shared/stale.ts';

const START = Date.parse('2026-05-01T10:00:00.000Z');
const MIN = 60_000;

const task = (type: string) => ({ id: 'b1', type, status: 'running', description: 'SECRET description', command: 'curl SECRET' });
const stop = (extra: object) => ({ hook_event_name: 'Stop', session_id: 's1', stop_hook_active: false, ...extra });
const write = (previous: unknown, event: object, at: number, tool: Tool = 'claude-code'): AgentStatus =>
  buildStatus(tool, mapHook(tool, event) as Extract<Change, { kind: 'set' }>, previous, 'p', new Date(at));

describe('a turn that ends with something of its own still to come', () => {
  it('keeps only the kind of the wait', () => {
    const shell = write(undefined, stop({ background_tasks: [task('shell')], session_crons: [] }), START);
    expect(shell).toMatchObject({ state: 'done', waiting: 'command', activity: 'Waiting for a command' });
    expect(JSON.stringify(shell)).not.toContain('SECRET');
    expect(write(undefined, stop({ background_tasks: [task('monitor'), task('subagent')] }), START).waiting).toBe('result');
    expect(write(undefined, stop({ background_tasks: [], session_crons: [{ id: 'c', prompt: 'SECRET' }] }), START).waiting).toBe('command');
    for (const quiet of [{}, { background_tasks: [] }, { background_tasks: [task('dream'), task('teammate')] }]) {
      expect(write(undefined, stop(quiet), START).waiting).toBeUndefined();
    }
    expect(write(undefined, stop({ fullyIdle: false, hookEventName: 'Stop', conversationId: 'c' }), START, 'antigravity').waiting).toBe('command');
    expect(agentStatusSchema.parse(shell).waiting).toBe('command');
  });

  it('waits without going home, and gives up after the limit with no celebration', () => {
    const status = write(undefined, stop({ background_tasks: [task('shell')] }), START);
    expect(effectiveState(status, START + 1000)).toBe('waiting_command');
    expect(effectiveState(status, START + WAIT_LIMIT_MS)).toBe('waiting_command');
    expect(idleSince(status)).toBe(START + WAIT_LIMIT_MS);
    expect(effectiveState(status, START + WAIT_LIMIT_MS + 1000)).toBe('idle');
    expect(effectiveState(status, START + WAIT_LIMIT_MS + FINISHED_HOME_AFTER_MS + 1)).toBe('home');
  });

  it('ends the work anew when it wakes and finishes', () => {
    const first = write(undefined, stop({ background_tasks: [task('shell')] }), START);
    const last = write(first, stop({ background_tasks: [] }), START + 30 * MIN);
    expect(last.waiting).toBeUndefined();
    expect(last.finished_at).toBe(new Date(START + 30 * MIN).toISOString());
    expect(effectiveState(last, START + 30 * MIN + 1000)).toBe('done');
  });

  it('is over when the session closes', () => {
    const project = mkdtempSync(join(tmpdir(), 'wait-'));
    writeFileSync(join(project, 'config.json'), JSON.stringify({ projects: [{ path: project }] }));
    const run = (event: object) =>
      execFileSync(process.execPath, [join(import.meta.dirname, '../src/hooks/hook.ts'), 'claude-code'], {
        input: JSON.stringify({ session_id: 's1', cwd: project, ...event }),
        env: { PATH: process.env.PATH, HOME: project, AGENT_OFFICE_HOME: project },
      });
    run(stop({ background_tasks: [task('shell')] }));
    run({ hook_event_name: 'SessionEnd' });
    const agents = join(project, '.agent-office', 'agents');
    const stored = JSON.parse(readFileSync(join(agents, readdirSync(agents)[0]!), 'utf8'));
    expect(stored).toMatchObject({ closed: true });
    expect(stored.waiting).toBeUndefined();
    rmSync(project, { recursive: true, force: true });
  });
});

describe('a lead whose subagents still work', () => {
  const at = (ms: number) => new Date(START + ms).toISOString();
  const lead = (): AgentStatus => ({ ...write(undefined, stop({}), START), id: 'lead' });
  const child = (state: AgentStatus['state'], ms: number, id = 'child', parent_id = 'lead'): AgentStatus =>
    ({ ...lead(), id, parent_id, role: 'subagent', state, updated_at: at(ms), finished_at: state === 'done' ? at(ms) : undefined });

  it('waits for the result through every level, then idles from the end of the wait', () => {
    const holds = new Map<string, Hold>();
    let top = lead();
    const middle = child('done', 0);
    holdLeads([top, middle, child('coding', MIN, 'deep', 'child')], holds, START + MIN);
    expect([top.waiting, middle.waiting]).toEqual(['result', 'result']);
    expect(effectiveState(top, START + MIN)).toBe('waiting_result');

    top = lead();
    holdLeads([top, child('done', 40 * MIN)], holds, START + 40 * MIN);
    expect(effectiveState(top, START + 40 * MIN)).toBe('idle');
    expect(idleSince(top) + LOBBY_AFTER_MS).toBeGreaterThan(START + 44 * MIN);

    top = lead();
    holdLeads([top, child('done', 40 * MIN)], holds, START + 50 * MIN);
    expect(idleSince(top)).toBeLessThan(START + 41 * MIN);
  });

  it('leaves a lead alone that works, or has nobody to wait for', () => {
    const busy = { ...lead(), state: 'coding' as const, finished_at: undefined };
    const free = { ...lead(), id: 'free' };
    holdLeads([busy, free, child('coding', 0)], new Map(), START);
    expect([busy.waiting, free.waiting]).toEqual([undefined, undefined]);
  });
});
