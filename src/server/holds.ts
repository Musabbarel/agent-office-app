// A finished agent whose subagents or delegated threads still work waits for their result. Every tool's
// agents are linked to their parent, so this is decided here and not in the hooks.
import type { AgentStatus } from '../shared/schema.ts';
import { DONE_SHOW_MS, effectiveState } from '../shared/stale.ts';
import { STATES } from '../shared/states.ts';

/** What the server remembers about a wait, so that its end can be timed. */
export interface Hold {
  /** `updated_at` of the finish that waits. */
  stop: string;
  /** When the wait was first seen to be over. */
  over?: number;
}

/** Changes the statuses in place. */
export function holdLeads(agents: Iterable<AgentStatus>, holds: Map<string, Hold>, now: number = Date.now()): void {
  const all = [...agents];
  const seen = new Set<string>();
  const pending = (a: AgentStatus): boolean => {
    const state = effectiveState(a, now);
    return state === 'waiting_for_user' || STATES[state].group === 'working' || STATES[state].group === 'hold';
  };
  // Subagents first, so that a wait passes up through every level.
  const visit = (agent: AgentStatus): void => {
    if (seen.has(agent.id)) return;
    seen.add(agent.id);
    const below = all.filter((a) => a.parent_id === agent.id);
    below.forEach(visit);
    if (agent.state !== 'done' || agent.closed) return void holds.delete(agent.id);
    const busy = below.filter(pending);
    const hold = holds.get(agent.id);
    if (busy.length) {
      holds.set(agent.id, { stop: agent.updated_at });
      agent.waiting = 'result';
      // The limit counts from the last sign of life.
      agent.updated_at = busy.reduce((last, a) => (Date.parse(a.updated_at) > Date.parse(last) ? a.updated_at : last), agent.updated_at);
    } else if (hold?.stop === agent.updated_at && !agent.waiting) {
      // Idle from now on, without a late celebration.
      hold.over ??= now;
      agent.updated_at = new Date(hold.over).toISOString();
      agent.finished_at = new Date(hold.over - DONE_SHOW_MS - 1).toISOString();
    }
  };
  all.forEach(visit);
}
