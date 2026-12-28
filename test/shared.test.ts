import { describe, expect, it } from 'vitest';
import { agentStatusSchema, teamOf } from '../src/shared/schema.ts';
import {
  DONE_SHOW_MS, effectiveState, FINISHED_HOME_AFTER_MS, FORGET_AFTER_MS, HOME_AFTER_MS, homeAt, IDLE_AFTER_MS, idleSince, isForgotten, LONG_STEP_IDLE_AFTER_MS, workedAt,
} from '../src/shared/stale.ts';
import type { WritableState } from '../src/shared/states.ts';
import { agent } from './helpers.ts';

describe('schema', () => {
  it('accepts a valid status', () => {
    expect(agentStatusSchema.safeParse(agent('a-1')).success).toBe(true);
  });
  it.each([
    ['bad id', { id: 'has space' }],
    ['path traversal id', { id: '../evil' }],
    ['dots-only id', { id: '..' }],
    ['bad state', { state: 'sleeping' }],
    ['bad parent id', { parent_id: 'a/b' }],
    ['a claim to be at home', { state: 'home' }],
  ])('rejects %s', (_name, override) => {
    expect(agentStatusSchema.safeParse({ ...agent('a-1'), ...override }).success).toBe(false);
  });
});

describe('team', () => {
  it('is an explicit team_id, else the one team of the project', () => {
    expect(teamOf(agent('a', { team_id: 'login', parent_id: 'p' }))).toBe('login');
    expect(teamOf(agent('a', { role: 'subagent', parent_id: 'p' }))).toBe('main');
    expect(teamOf(agent('a'))).toBe('main');
    for (const old of ['claude-0123456789ab', 'codex-0123456789ab-sub-01234567']) {
      expect(teamOf(agent('a', { team_id: old }))).toBe('main');
    }
  });
  it('is optional and limited', () => {
    const { team_id: _omitted, ...old } = agent('a');
    expect(agentStatusSchema.parse(old).team_id).toBeNull();
    expect(agentStatusSchema.safeParse(agent('a', { team_id: 'x'.repeat(81) })).success).toBe(false);
  });
});

const now = Date.parse('2026-01-01T12:00:00Z');
const at = (age: number) => new Date(now - age).toISOString();

describe('effectiveState', () => {
  it.each([
    ['coding', IDLE_AFTER_MS, 'coding'],
    ['coding', IDLE_AFTER_MS + 1, 'idle'],
    ['running', LONG_STEP_IDLE_AFTER_MS, 'running'],
    ['running', LONG_STEP_IDLE_AFTER_MS + 1, 'idle'],
    ['assigning', IDLE_AFTER_MS + 1, 'assigning'],
    ['waiting_for_user', IDLE_AFTER_MS + 1, 'waiting_for_user'],
    ['error', HOME_AFTER_MS, 'error'],
    ['coding', HOME_AFTER_MS, 'idle'],
    ['coding', HOME_AFTER_MS + 1, 'home'],
    ['idle', FINISHED_HOME_AFTER_MS, 'idle'],
    ['idle', FINISHED_HOME_AFTER_MS + 1, 'home'],
    ['error', HOME_AFTER_MS + 1, 'home'],
    ['waiting_for_user', 100 * HOME_AFTER_MS, 'waiting_for_user'],
  ] as const)('%s after %i ms is %s', (state, age, expected) => {
    expect(effectiveState({ state, updated_at: at(age) }, now)).toBe(expected);
  });

  it('counts 25 minutes from the moment an agent turns idle', () => {
    const silent = { state: 'coding' as const, updated_at: at(0) };
    expect(idleSince(silent)).toBe(now + IDLE_AFTER_MS);
    expect(homeAt(silent) - idleSince(silent)).toBe(25 * 60_000);
    expect(homeAt({ state: 'idle', updated_at: at(0) })).toBe(now + 25 * 60_000);
    expect(homeAt({ state: 'done', updated_at: at(0), finished_at: at(1000) })).toBe(now - 1000 + 25 * 60_000);
    expect(homeAt({ state: 'waiting_for_user', updated_at: at(0) })).toBe(Infinity);
  });

  it('sends an agent home although it keeps writing idle or done, and brings it back for work', () => {
    let memory = { state: 'coding' as WritableState, worked_at: at(3 * HOME_AFTER_MS) };
    const write = (state: WritableState, age: number) => {
      const status = { state, updated_at: at(age) };
      memory = { state, worked_at: workedAt(status, memory) };
      return effectiveState({ ...status, worked_at: memory.worked_at }, now);
    };
    // The write that ends the work counts; the repeats after it do not.
    expect(write('done', HOME_AFTER_MS + 1)).toBe('home');
    expect(write('done', 1000)).toBe('home');
    expect(write('idle', 0)).toBe('home');
    expect(write('thinking', 0)).toBe('thinking');
    expect(write('done', 0)).toBe('done');
  });
});

describe('finished agents', () => {
  it.each([
    [0, 'done'],
    [DONE_SHOW_MS, 'done'],
    [DONE_SHOW_MS + 1, 'idle'],
    [FINISHED_HOME_AFTER_MS, 'idle'],
    [FINISHED_HOME_AFTER_MS + 1, 'home'],
  ] as const)('%i ms after finishing: %s', (age, expected) => {
    // A finished turn, a closed session in the middle of anything, and a hand-written `done`.
    for (const state of ['done', 'coding', 'waiting_for_user'] as const) {
      expect(effectiveState({ state, updated_at: at(age), finished_at: at(age) }, now), state).toBe(expected);
    }
    expect(effectiveState({ state: 'done', updated_at: at(age) }, now)).toBe(expected);
  });

  it('shows a subagent handing over, and a failure, before idle', () => {
    for (const state of ['reporting', 'error'] as const) {
      expect(effectiveState({ state, updated_at: at(DONE_SHOW_MS), finished_at: at(DONE_SHOW_MS) }, now)).toBe(state);
      expect(effectiveState({ state, updated_at: at(DONE_SHOW_MS + 1), finished_at: at(DONE_SHOW_MS + 1) }, now)).toBe('idle');
    }
  });

  it('does not restart the 25 minutes on a later idle write', () => {
    const agent = { state: 'idle' as const, updated_at: at(0), finished_at: at(FINISHED_HOME_AFTER_MS + 1) };
    expect(effectiveState(agent, now)).toBe('home');
  });

  it('forgets after 12 hours at home, but never an open session that waits', () => {
    const done = (age: number) => ({ state: 'done' as const, updated_at: at(age), finished_at: at(age) });
    expect(isForgotten(done(FORGET_AFTER_MS), now)).toBe(false);
    expect(isForgotten(done(FORGET_AFTER_MS + 1), now)).toBe(true);
    expect(isForgotten({ state: 'coding', updated_at: at(FORGET_AFTER_MS + 1) }, now)).toBe(true);
    expect(isForgotten({ state: 'waiting_for_user', updated_at: at(10 * FORGET_AFTER_MS) }, now)).toBe(false);
  });
});
