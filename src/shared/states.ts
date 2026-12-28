/** The single list of agent states. Add a state here and every layer picks it up. `home` is derived by the app. */
export const STATES = {
  idle: { label: 'Idle', group: 'idle', color: '#9aa5b1' },
  assigning: { label: 'Handing out tasks', group: 'working', color: '#c084fc' },
  thinking: { label: 'Thinking', group: 'working', color: '#a78bfa' },
  reading: { label: 'Reading', group: 'working', color: '#60a5fa' },
  writing: { label: 'Writing', group: 'working', color: '#38bdf8' },
  coding: { label: 'Coding', group: 'working', color: '#34d399' },
  running: { label: 'Running', group: 'working', color: '#fbbf24' },
  reporting: { label: 'Reporting', group: 'working', color: '#f472b6' },
  waiting_for_user: { label: 'Waiting for you', group: 'waiting', color: '#fb923c' },
  done: { label: 'Done', group: 'idle', color: '#4ade80' },
  error: { label: 'Error', group: 'waiting', color: '#f87171' },
  home: { label: 'At home', group: 'home', color: '#d6d3d1' },
} as const satisfies Record<string, { label: string; group: StateGroup; color: string }>;

export type StateGroup = 'working' | 'waiting' | 'idle' | 'home';
export type AgentState = keyof typeof STATES;
export const STATE_NAMES = Object.keys(STATES) as [AgentState, ...AgentState[]];
/** The states a status file may claim. */
export type WritableState = Exclude<AgentState, 'home'>;
export const WRITABLE_STATES = STATE_NAMES.filter((s) => s !== 'home') as [WritableState, ...WritableState[]];
