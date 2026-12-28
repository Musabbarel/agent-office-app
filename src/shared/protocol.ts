import type { Office } from '../office/schema.ts';
import type { TaskBoard, Trophy } from './extras.ts';
import type { AgentStatus } from './schema.ts';

export const DEFAULT_PORT = 4747;

export interface ProjectInfo {
  /** Stable id derived from the absolute path. */
  id: string;
  name: string;
  path: string;
  /** Branch of its main git checkout; sent while some agent has a branch. */
  branch?: string;
}

/** A localhost server running from inside a project (docs/extras.md 13). */
export interface LocalServer {
  /** Stable while the process keeps listening on the port. */
  id: string;
  port: number;
  /** A known tool such as `Vite`, the package name, or the program name. */
  name: string;
  started_at: string;
  /** Only when certain. */
  agent_id?: string;
  /** Which rack it switches on (`Item.rack` in the office); kept while it runs. */
  rack: number;
}

/** A document written while the office was watching (docs/extras.md 14). Read it at /api/document. */
export interface OfficeDocument {
  id: string;
  /** Relative to the project, with `/`. */
  path: string;
  /** File name. */
  title: string;
  kind: 'md' | 'pdf';
  size: number;
  /** A later value means the file changed. */
  changed_at: string;
  /** Null when there was no agent to give it to. */
  agent_id: string | null;
}

/** A status plus what the server remembers about it. */
export type SnapshotAgent = Omit<AgentStatus, 'documents' | 'thread_id' | 'closed'> & {
  /** Title of the agent's T3 Code thread. */
  title?: string;
  /** Assigned by the server when the personal name was first chosen. */
  golden?: true;
  worked_at: string;
  /** Start of the current uninterrupted work; null when not working. */
  busy_since: string | null;
};

/**
 * Sent on connect and after every change.
 * The full state is small, so there are no deltas to keep in sync.
 */
export interface Snapshot {
  type: 'snapshot';
  projects: ProjectInfo[];
  /** Agents keyed by project id. Projects without agents may be absent. */
  agents: Record<string, SnapshotAgent[]>;
  /** Keyed by project id; projects without any are absent. */
  trophies: Record<string, Trophy[]>;
  tasks: Record<string, TaskBoard>;
  /** Changes when a project's logbook does; the entries are fetched from /api/logbook/<id>. */
  logbooks: Record<string, string>;
  /** Keyed by project id, sorted by rack; projects without any are absent. */
  servers?: Record<string, LocalServer[]>;
  /** Keyed by project id, newest first, at most 50; projects without any are absent. */
  documents?: Record<string, OfficeDocument[]>;
  /** File names present under assets/logos and assets/models, served at /assets/... */
  assets: { logos: string[]; models: string[] };
  /** Running server version from package.json. */
  version?: string;
  /** Newer release version when update checks are enabled and one was found. */
  update?: string;
}

/**
 * A project's office, sent to a browser that has the project open: once on opening, then only when
 * it changed. Kept out of the snapshot because it is much larger and changes rarely.
 */
export interface OfficeMessage {
  type: 'office';
  /** Project id. */
  project: string;
  /** Hash of the office; equal versions mean equal offices, also across server restarts. */
  version: string;
  office: Office;
}

export type ServerMessage = Snapshot | OfficeMessage;

/** Which project is on screen. Send again after a reconnect. */
export interface OpenMessage {
  type: 'open';
  /** Project id. */
  project: string;
}

/** Replace the open project's office by a new random one. Answered by an ordinary `office` message. */
export interface NewOfficeMessage {
  type: 'new-office';
  /** Project id. */
  project: string;
}

export type BrowserMessage = OpenMessage | NewOfficeMessage;
