/** The project's work diary (docs/extras.md 12): a pure parser and paging. The text is untrusted. */
import type { Provider } from './schema.ts';

export interface LogEntry {
  /** Stable while the file only grows: date, time and position in the file. */
  id: string;
  /** `YYYY-MM-DD`, as written. */
  date: string;
  /** `HH:MM`, or empty. */
  time: string;
  agent: string;
  by: string;
  work: string;
}

export interface LogPage {
  /** Newest first. */
  entries: LogEntry[];
  /** Entries matching the search and the agent filter. */
  total: number;
  /** Every agent named in the file, for the filter. */
  agents: string[];
  more: boolean;
}

export interface LogQuery {
  /** The `id` of the last entry already shown. */
  before?: string;
  limit?: number;
  q?: string;
  agent?: string;
}

const HEADER = /^##\s+(\d{4}-\d{2}-\d{2})(?:[ T]+(\d{1,2}):(\d{2}))?\s*(.*)$/;
const FIELD = /^\s{0,3}[-*]\s+(Ajan|Agent|Çalıştıran|Started by|Yapılan iş|Work)\s*:\s*(.*)$/iu;
const KEYS: Record<string, 'agent' | 'by' | 'work'> = {
  ajan: 'agent', agent: 'agent', 'çalıştıran': 'by', 'started by': 'by', 'yapılan iş': 'work', work: 'work',
};

const order = (id: string): [string, number] => {
  const at = id.lastIndexOf('|');
  return [id.slice(0, at), Number(id.slice(at + 1))];
};
/** Newest first; entries of the same minute in reverse file order. */
const newer = (a: string, b: string): number => {
  const [x, i] = order(a);
  const [y, j] = order(b);
  return x === y ? j - i : x < y ? 1 : -1;
};

export function parseLogbook(text: string): LogEntry[] {
  const entries: LogEntry[] = [];
  let entry: LogEntry | undefined;
  let body: string[] = [];
  let fenced = false;
  const close = (): void => {
    if (!entry) return;
    entry.work = body.join('\n').replace(/^\s*\n|\s+$/g, '');
    entries.push(entry);
  };
  for (const raw of text.replace(/^﻿/, '').split('\n')) {
    const line = raw.trimEnd();
    if (/^\s*```/.test(line)) fenced = !fenced;
    const header = fenced ? null : HEADER.exec(line);
    if (header) {
      close();
      const [, date, hour, minute, rest] = header;
      const time = hour ? `${hour.padStart(2, '0')}:${minute}` : '';
      entry = { id: `${date} ${time}|${entries.length}`, date: date!, time, agent: '', by: '', work: '' };
      body = rest ? [rest] : [];
      continue;
    }
    // Whatever precedes the first entry is the file's title.
    if (!entry) continue;
    const field = fenced ? null : FIELD.exec(line);
    const key = field && KEYS[field[1]!.toLocaleLowerCase('tr')] || (field && KEYS[field[1]!.toLowerCase()]);
    if (key && key !== 'work' && !entry[key]) entry[key] = field![2]!;
    else body.push(key === 'work' ? field![2]! : line);
  }
  close();
  return entries.sort((a, b) => newer(a.id, b.id));
}

/** Case-insensitive, and Turkish dotted and dotless i count as i. */
const fold = (text: string): string => text.replace(/[İı]/g, 'i').toLowerCase();

export function logPage(all: readonly LogEntry[], { before, limit = 20, q = '', agent = '' }: LogQuery = {}): LogPage {
  const wanted = fold(q.trim());
  const matching = all.filter((e) =>
    (!agent || e.agent === agent) && (!wanted || fold(`${e.date} ${e.agent}\n${e.by}\n${e.work}`).includes(wanted)));
  const rest = before ? matching.filter((e) => newer(e.id, before) > 0) : matching;
  return {
    entries: rest.slice(0, limit),
    total: matching.length,
    agents: [...new Set(all.map((e) => e.agent).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
    more: rest.length > limit,
  };
}

/** Whose logo an agent's name calls for. */
export function providerOfName(name: string): Provider | null {
  // The tool first: its models are those of other makers.
  if (/\bopencode\b/i.test(name)) return 'opencode';
  if (/\bcursor\b/i.test(name)) return 'cursor';
  if (/\b(claude|opus|sonnet|haiku|fable)\b/i.test(name)) return 'anthropic';
  if (/\b(gpt[-\w.]*|codex|openai|sol|astra)\b/i.test(name)) return 'openai';
  return /\b(gemini|neon|carbon|antigravity)\b/i.test(name) ? 'google' : null;
}
