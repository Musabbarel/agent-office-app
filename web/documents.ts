// Which documents lie on which desk, and which of them have been read. Pure, apart from the store.
import type { OfficeDocument } from '../src/shared/protocol.ts';
import type { Visible } from './visible.ts';

/** Books on one desk; the rest is in the agent's details card. */
export const PER_DESK = 3;
const MARKS_KEY = 'agent-office.read';
/** Read marks kept in the browser; the oldest are forgotten first. */
export const MAX_MARKS = 500;

const newestFirst = (a: OfficeDocument, b: OfficeDocument): number => b.changed_at.localeCompare(a.changed_at);

/** The lead who is in the office, otherwise the one at home. */
const leadOf = (agents: readonly Visible[]): string | undefined => {
  const leads = agents.filter((v) => v.agent.role === 'lead');
  return (leads.find((v) => v.state !== 'home') ?? leads[0])?.agent.id;
};

/** A document without an author, or whose author is gone, belongs to the lead. */
export function ownerOf(document: OfficeDocument, agents: readonly Visible[]): string | undefined {
  const own = agents.find((v) => v.agent.id === document.agent_id);
  return own ? own.agent.id : leadOf(agents);
}

export function documentsOf(agent: string, documents: readonly OfficeDocument[], agents: readonly Visible[]): OfficeDocument[] {
  return documents.filter((d) => ownerOf(d, agents) === agent).sort(newestFirst);
}

/** Desk id to the documents lying on it, newest first. An agent at home or without a desk has none. */
export function deskStacks(
  documents: readonly OfficeDocument[], agents: readonly Visible[], seats: Record<string, { desk?: string } | undefined>,
): Map<string, OfficeDocument[]> {
  const stacks = new Map<string, OfficeDocument[]>();
  for (const document of [...documents].sort(newestFirst)) {
    const owner = ownerOf(document, agents);
    const desk = owner && agents.some((v) => v.agent.id === owner && v.state !== 'home') ? seats[owner]?.desk : undefined;
    if (!desk) continue;
    const stack = stacks.get(desk) ?? [];
    if (stack.length < PER_DESK) stacks.set(desk, [...stack, document]);
  }
  return stacks;
}

/** `project/document` to the `changed_at` that was read. */
export type Marks = Map<string, string>;

export function parseMarks(text: string | null): Marks {
  try {
    const list: unknown = JSON.parse(text ?? '[]');
    if (!Array.isArray(list)) return new Map();
    return new Map(list.filter((e): e is [string, string] =>
      Array.isArray(e) && typeof e[0] === 'string' && typeof e[1] === 'string').slice(-MAX_MARKS));
  } catch {
    return new Map();
  }
}

const keyOf = (project: string, document: OfficeDocument): string => `${project}/${document.id}`;

export function isUnread(marks: Marks, project: string, document: OfficeDocument): boolean {
  const read = marks.get(keyOf(project, document));
  return read === undefined || read < document.changed_at;
}

export function markRead(marks: Marks, project: string, document: OfficeDocument): void {
  const key = keyOf(project, document);
  // Set anew, so that the map stays in order of reading.
  marks.delete(key);
  marks.set(key, document.changed_at);
  for (const old of marks.keys()) {
    if (marks.size <= MAX_MARKS) break;
    marks.delete(old);
  }
}

export function loadMarks(): Marks {
  try {
    return parseMarks(localStorage.getItem(MARKS_KEY));
  } catch {
    return new Map();
  }
}

export function saveMarks(marks: Marks): void {
  try {
    localStorage.setItem(MARKS_KEY, JSON.stringify([...marks]));
  } catch {
    // Private window: read documents shine again after a reload.
  }
}
