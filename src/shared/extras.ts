/** Data behind the extras: history, trophies and the task list. */
import type { AgentState } from './states.ts';

export const MILESTONES = ['tests_passed', 'pushed'] as const;
export type Milestone = (typeof MILESTONES)[number];

/** One line of `.agent-office/history.jsonl`: a state change, or a milestone. */
export interface HistoryRecord {
  t: string;
  id: string;
  name: string;
  state: AgentState;
  activity: string;
  event?: Milestone;
}

export interface Totals {
  tests: number;
  pushes: number;
  jobs: number;
}

export interface Trophy {
  id: string;
  title: string;
  /** When it was earned. */
  at: string;
}

export const GOLDEN_TROPHY = { id: 'golden-name', title: 'A golden name' } as const;

export const TROPHIES: readonly { id: string; kind: keyof Totals; count: number; title: string }[] = [
  { id: 'tests-1', kind: 'tests', count: 1, title: 'First green test run' },
  { id: 'tests-10', kind: 'tests', count: 10, title: '10 green test runs' },
  { id: 'tests-50', kind: 'tests', count: 50, title: '50 green test runs' },
  { id: 'tests-100', kind: 'tests', count: 100, title: '100 green test runs' },
  { id: 'pushes-1', kind: 'pushes', count: 1, title: 'First push' },
  { id: 'pushes-10', kind: 'pushes', count: 10, title: '10 pushes' },
  { id: 'pushes-50', kind: 'pushes', count: 50, title: '50 pushes' },
  { id: 'jobs-10', kind: 'jobs', count: 10, title: '10 jobs finished' },
  { id: 'jobs-100', kind: 'jobs', count: 100, title: '100 jobs finished' },
  { id: 'jobs-500', kind: 'jobs', count: 500, title: '500 jobs finished' },
];

export interface TaskTopic {
  title: string;
  done: number;
  total: number;
  /** Marked with 📌 in its heading. */
  pinned: boolean;
}

/** The meeting room screen: topics only, never single items. */
export interface TaskBoard {
  /** Path inside the project, e.g. `docs/TODO.md`. */
  file: string;
  topics: TaskTopic[];
  /** Over the whole file. */
  done: number;
  total: number;
}
