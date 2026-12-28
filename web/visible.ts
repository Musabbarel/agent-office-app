import type { SnapshotAgent } from '../src/shared/protocol.ts';
import type { AgentState } from '../src/shared/states.ts';

/** An agent as it is shown: its file plus the state derived from time. */
export interface Visible {
  agent: SnapshotAgent;
  state: AgentState;
}
