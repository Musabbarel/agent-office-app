import type { AgentStatus } from './schema.ts';
import { WAIT_STATES, type AgentState, type WritableState } from './states.ts';

/** Unfinished and silent: shown as idle, then at home. */
export const IDLE_AFTER_MS = 2 * 60_000;
/** A command, or subagents at work, send nothing until they end; tools stop most commands after 10 minutes. */
export const LONG_STEP_IDLE_AFTER_MS = 15 * 60_000;
/** A wait for a command or a result is believed this long: a crashed or forgotten task never reports back. */
export const WAIT_LIMIT_MS = 4 * 60 * 60_000;
/** Idle (docs/extras.md 10): at its desk, then in the lobby, then at home. */
export const LOBBY_AFTER_MS = 5 * 60_000;
export const LOBBY_STAY_MS = 20 * 60_000;
/** Finished: celebrates, then idles, then goes home; all counted from the finish. */
export const DONE_SHOW_MS = 20_000;
export const FINISHED_HOME_AFTER_MS = LOBBY_AFTER_MS + LOBBY_STAY_MS;
/** Silent without finishing: it counts as idle first, then gets the same time as everybody idle. */
export const HOME_AFTER_MS = IDLE_AFTER_MS + FINISHED_HOME_AFTER_MS;
/** An agent at home this long is left out, and the hooks may delete its file. */
export const FORGET_AFTER_MS = 12 * 60 * 60_000;
/** Hooks delete leftover temp files after this long. */
export const TEMP_REMOVE_AFTER_MS = 30 * 60_000;
/** Hooks delete any other file of theirs after this long: its session has crashed. */
export const CRASHED_REMOVE_AFTER_MS = 24 * 60 * 60_000;

// These need the user's attention, so silence must not demote them to idle.
const STICKY: ReadonlySet<AgentState> = new Set(['waiting_for_user', 'error']);

const LONG_STEPS: ReadonlySet<AgentState> = new Set(['running', 'assigning']);
const idleAfter = (state: AgentState): number => (LONG_STEPS.has(state) ? LONG_STEP_IDLE_AFTER_MS : IDLE_AFTER_MS);

const isWork = (state: WritableState): boolean => state !== 'idle' && state !== 'done';

/**
 * Last work time, remembered by the server: a write that is work, or that ends work, counts;
 * repeated idle/done writes do not. With no memory (first sight, restart) it is `updated_at`.
 * Opening the session counts too.
 */
export function workedAt(
  status: Pick<AgentStatus, 'state' | 'updated_at' | 'arrived_at'>,
  previous?: Pick<AgentStatus, 'state'> & { worked_at: string },
): string {
  if (!previous || isWork(status.state) || isWork(previous.state)) return status.updated_at;
  return beforeArrival(previous.worked_at, status) ? status.arrived_at! : previous.worked_at;
}

type Timed = Pick<AgentStatus, 'state' | 'updated_at' | 'finished_at' | 'arrived_at' | 'waiting'> & { worked_at?: string };

/** Until when a wait is believed; undefined for an agent that waits for nothing of its own. */
const waitEnds = (agent: Timed): number | undefined =>
  agent.state === 'done' && agent.waiting ? Date.parse(agent.updated_at) + WAIT_LIMIT_MS : undefined;

/** Whether this moment is not after the session opened, so that it says nothing about the session now. */
export const beforeArrival = (at: string, agent: Pick<AgentStatus, 'arrived_at'>): boolean =>
  !!agent.arrived_at && Date.parse(at) <= Date.parse(agent.arrived_at);

/** When the agent's work ended, or undefined while it has not. */
function finishedAt(agent: Timed): string | undefined {
  // A wait that is given up ends the work then, so the usual idle times follow it.
  const end = waitEnds(agent);
  if (end !== undefined) return new Date(end).toISOString();
  const at = agent.finished_at ?? (agent.state === 'done' ? (agent.worked_at ?? agent.updated_at) : undefined);
  // Closing a session that did nothing since it opened ends no work: nothing to celebrate.
  return at && beforeArrival(at, agent) ? undefined : at;
}

/** When the agent started idling, or will start if it stays silent. */
export function idleSince(agent: Timed): number {
  const finished = finishedAt(agent);
  if (finished) return Date.parse(finished);
  // An `idle` write ends the work itself; a silent agent counts as idle a little later.
  if (agent.state === 'idle') return Date.parse(agent.worked_at ?? agent.updated_at);
  return Date.parse(agent.updated_at) + idleAfter(agent.state);
}

/** When the agent goes home if nothing changes; never while it waits for the user. */
export function homeAt(agent: Timed): number {
  if (finishedAt(agent) || agent.state === 'idle') return idleSince(agent) + FINISHED_HOME_AFTER_MS;
  if (agent.state === 'waiting_for_user') return Infinity;
  return Date.parse(agent.worked_at ?? agent.updated_at) + idleAfter(agent.state) + FINISHED_HOME_AFTER_MS;
}

/** The state to display. */
export function effectiveState(agent: Timed, now: number = Date.now()): AgentState {
  if (now > homeAt(agent)) return 'home';
  const end = waitEnds(agent);
  if (end !== undefined) return now <= end ? WAIT_STATES[agent.waiting!] : 'idle';
  const finished = finishedAt(agent);
  if (finished) {
    if (now - Date.parse(finished) > DONE_SHOW_MS) return 'idle';
    // A stopped subagent may still be handing over, and a failure is nothing to celebrate.
    return agent.state === 'reporting' || agent.state === 'error' ? agent.state : 'done';
  }
  if (now - Date.parse(agent.updated_at) > idleAfter(agent.state) && !STICKY.has(agent.state)) return 'idle';
  return agent.state;
}

/** At home for so long that the office leaves it out. */
export const isForgotten = (agent: Timed, now: number = Date.now()): boolean =>
  effectiveState(agent, now) === 'home' &&
  now - Date.parse(finishedAt(agent) ?? agent.worked_at ?? agent.updated_at) > FORGET_AFTER_MS;
