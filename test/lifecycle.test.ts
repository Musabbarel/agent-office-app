// Hook events of the three tools, over a simulated hour: hooks' mapping, the server's memory, stale.ts
// and the choreography together.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildStatus, mapHook, type Tool } from '../src/hooks/map.ts';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { generateOffice } from '../src/office/generate.ts';
import { ensureSeats } from '../src/office/grow.ts';
import type { AgentStatus } from '../src/shared/schema.ts';
import { beforeArrival, effectiveState, idleSince, workedAt } from '../src/shared/stale.ts';
import { Choreography } from '../web/choreography.ts';

const catalog = catalogFromManifest(JSON.parse(readFileSync(join(import.meta.dirname, '../assets/models/manifest.json'), 'utf8')));
const START = Date.parse('2026-05-01T10:00:00.000Z');
const HOUR = 3600;

type Stored = AgentStatus & { worked_at: string };
/** [second, event name, extra fields]. */
type Step = [number, string, Record<string, unknown>?];

interface Sample {
  state: string;
  /** Where the body is, or nothing when it is not in the office. */
  pose?: { x: number; z: number; moving: boolean; clip: string };
}

/**
 * Plays the steps of one session and samples it every second. `restart` forgets what the server
 * remembered, at that second.
 */
function play(tool: Tool, steps: Step[], restart = -1): Sample[] {
  let file: AgentStatus | undefined;
  let memory: Stored | undefined;
  let choreography: Choreography | undefined;
  const samples: Sample[] = [];
  for (let second = 0; second <= HOUR; second++) {
    const now = START + second * 1000;
    if (second === restart) memory = undefined;
    for (const [, name, extra] of steps.filter(([at]) => at === second)) {
      const id = tool === 'antigravity' ? { hookEventName: name, conversationId: 'c' } : { hook_event_name: name, session_id: 's' };
      const change = mapHook(tool, { ...id, ...extra });
      if (change?.kind === 'set') file = buildStatus(tool, change, file, 'p', new Date(now));
      // As `end` in run.ts does it.
      else if (change?.kind === 'end' && file) {
        const stopped = file.state === 'idle';
        file = { ...file, finished_at: file.finished_at ?? (stopped ? file.updated_at : new Date(now).toISOString()), closed: true };
      }
      if (file) scan();
    }
    if (restart === second && file) scan();
    if (!memory) {
      samples.push({ state: 'none' });
      continue;
    }
    const state = effectiveState(memory, now);
    if (!choreography) {
      const office = ensureSeats(generateOffice({ seed: 7, layout: 'brick_loft_island', style: 'industrial_loft' }, catalog),
        [{ id: 't', members: [{ id: memory.id, role: 'lead' }] }], catalog);
      choreography = new Choreography({ seed: 1 });
      choreography.setOffice(office, 'p');
      choreography.update([], second);
    }
    choreography.update([{ id: memory.id, state, role: 'lead', idleSince: second - (now - idleSince(memory)) / 1000 }], second);
    const [pose] = choreography.poses(second);
    samples.push({ state, ...(pose && { pose }) });
  }
  return samples;

  /** As `scan` in server.ts does it. */
  function scan(): void {
    const status = file!;
    const worked_at = workedAt(status, memory);
    const ended = memory?.finished_at;
    const finished_at = status.finished_at ??
      (status.state === 'done' ? worked_at : status.state === 'idle' && ended && !beforeArrival(ended, status) ? ended : undefined);
    memory = { ...status, finished_at, worked_at };
  }
}

/** The first second from `from` on at which it sits somewhere other than at its desk. */
function lobbyAt(samples: Sample[], from: number): number {
  const desk = samples.find((s) => s.pose && !s.pose.moving && s.pose.clip === 'code')!.pose!;
  return samples.findIndex((s, i) => i >= from && s.state === 'idle' && !!s.pose && !s.pose.moving && Math.hypot(s.pose.x - desk.x, s.pose.z - desk.z) > 1.5);
}

const work = (from: number): Step[] => [
  [from, 'UserPromptSubmit'],
  [from + 30, 'PreToolUse', { tool_name: 'Edit', tool_input: { file_path: 'a.ts' } }],
  [from + 60, 'Stop'],
];

/** Desk for the whole five minutes after `from`, then lobby, then gone 25 minutes after it. */
function expectFullBreak(samples: Sample[], from: number): void {
  const lobby = lobbyAt(samples, from);
  expect(lobby - from).toBeGreaterThanOrEqual(5 * 60);
  expect(lobby - from).toBeLessThan(6 * 60);
  const home = samples.findIndex((s, i) => i > from && s.state === 'home');
  expect(home - from).toBeGreaterThan(25 * 60 - 1);
  expect(home - from).toBeLessThanOrEqual(25 * 60 + 2);
  // In the office all along: no vanishing and coming back.
  expect(samples.slice(from + 30, home).filter((s) => !s.pose)).toEqual([]);
}

describe('a session that opens again', () => {
  const reopened: Step[] = [...work(0), [70, 'SessionEnd'], [1800, 'SessionStart', { source: 'resume' }]];

  it.each(['claude-code', 'codex'] as const)('has just arrived (%s)', (tool) => {
    const samples = play(tool, reopened);
    expect(samples[1799]!.state).toBe('home');
    expect(samples.slice(1800, 2100).map((s) => s.state)).not.toContain('done');
    expectFullBreak(samples, 1800);
  });

  it.each([1801, 1900, 2200])('is the same after a server restart at %i', (restart) => {
    expect(play('codex', reopened, restart).map((s) => s.state)).toEqual(play('codex', reopened).map((s) => s.state));
  });

  it('gets its full time even when the old work ended a few minutes ago', () => {
    expectFullBreak(play('claude-code', [...work(0), [70, 'SessionEnd'], [600, 'SessionStart', { source: 'resume' }]]), 600);
  });

  it('does not celebrate when it is closed again without work, and keeps its time', () => {
    for (const restart of [-1, 1850]) {
      const samples = play('codex', [...reopened, [1805, 'SessionEnd']], restart);
      expect(samples.slice(1800).map((s) => s.state)).not.toContain('done');
      expectFullBreak(samples, 1800);
    }
  });

  it('keeps its arrival through an interrupt, and celebrates the work after it', () => {
    expectFullBreak(play('codex', [...reopened.slice(0, -1), [1800, 'SessionStart'], [1800, 'Interrupt']]), 1800);
    const samples = play('codex', [...reopened, ...work(1810)]);
    expect(samples[1875]!.state).toBe('done');
    expectFullBreak(samples, 1870);
  });
});

describe('ordinary sessions', () => {
  it('Claude Code in a terminal: idle between turns, compaction in the middle of one', () => {
    const samples = play('claude-code', [[0, 'SessionStart', { source: 'startup' }], ...work(5), [200, 'UserPromptSubmit'],
      [210, 'SessionStart', { source: 'compact' }], [230, 'Stop']]);
    expectFullBreak(samples, 230);
  });

  it('Codex in T3 Code: unloaded after each turn, started again with the next prompt', () => {
    const turn = (at: number): Step[] => [[at, 'SessionStart', { source: 'resume' }], ...work(at + 1), [at + 62, 'SessionEnd']];
    const samples = play('codex', [...turn(0), ...turn(1000)]);
    expectFullBreak(samples, 1061);
    expect(samples.slice(1001, 1060).every((s) => s.pose)).toBe(true);
  });

  it('Antigravity: no session start or end between turns', () => {
    const turn = (at: number): Step[] => [
      [at, 'PreInvocation'],
      [at + 30, 'PostToolUse', { toolCall: { name: 'write_to_file', args: { TargetFile: 'a.ts' } } }],
      [at + 60, 'Stop'],
    ];
    const samples = play('antigravity', [...turn(0), ...turn(900)]);
    const lobby = samples.findIndex((s, i) => i > 960 && s.pose?.clip === 'sit_idle' && s.pose.moving === false && i >= 1260);
    expect(samples[960]!.state).toBe('done');
    expect(lobby).toBeGreaterThanOrEqual(1260);
    expect(samples.slice(900, 2400).every((s) => s.pose)).toBe(true);
  });
});
