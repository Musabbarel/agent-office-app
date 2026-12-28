// The project's own task file, read only. Only topic titles and counts ever leave this module.
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { TaskBoard, TaskTopic } from '../shared/extras.ts';

export const TASK_FILES = ['yapılacaklar.md', 'TODO.md', 'todo.md', 'docs/TODO.md'];
export const MAX_TOPICS = 5;
/** Finished topics fill the board up to this many. */
const MIN_TOPICS = 3;
const MAX_TITLE_CHARS = 32;
const MAX_BYTES = 32 * 1024 * 1024;

interface Heading {
  text: string;
  done: number;
  total: number;
}

function topic({ text, done, total }: Heading, fallback: string): TaskTopic {
  let title = text
    .replace(/📌/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\([^()]*\)|\[[^[\]]*\]|\{[^{}]*\}/g, ' ')
    .replace(/[`*]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:\p{L}|\d+(?:\.\d+)*)[.)]\s+/u, '') || fallback;
  if (title.length > MAX_TITLE_CHARS) title = `${title.slice(0, MAX_TITLE_CHARS - 1).trimEnd()}…`;
  return { title, done, total, pinned: text.includes('📌') };
}

/** Picks what the screen shows (docs/extras.md 6). `null` when there is no checkbox. */
export function taskBoard(markdown: string, project: string): Omit<TaskBoard, 'file'> | null {
  const levels: [Heading[], Heading[]] = [[], []];
  const open: (Heading | undefined)[] = [undefined, undefined];
  const all: Heading = { text: '', done: 0, total: 0 };
  let fence = '';
  for (const line of markdown.split('\n')) {
    const mark = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) {
      if (mark && mark[1]!.startsWith(fence) && !mark[2]!.trim()) fence = '';
      continue;
    }
    if (mark && !(mark[1]![0] === '`' && mark[2]!.includes('`'))) {
      fence = mark[1]!;
      continue;
    }
    const heading = /^ {0,3}(#{1,2})\s+(.*?)(?:\s+#+)?\s*$/.exec(line);
    if (heading) {
      const level = heading[1]!.length - 1;
      open[level] = { text: heading[2]!, done: 0, total: 0 };
      levels[level]!.push(open[level]!);
      if (level === 0) open[1] = undefined;
      continue;
    }
    const box = /^\s*(?:[-*+]|\d{1,9}[.)])\s+\[([ xX])\]\s+\S/.exec(line);
    if (!box) continue;
    for (const counter of [all, ...open]) {
      if (!counter) continue;
      counter.total++;
      if (box[1] !== ' ') counter.done++;
    }
  }
  if (!all.total) return null;
  const used = [levels[1], levels[0]].map((list) => list.filter((h) => h.total)).find((list) => list.length);
  const topics = (used ?? [{ ...all, text: project }]).map((h) => topic(h, project));
  const finished = (t: TaskTopic): boolean => t.done === t.total;
  const shown = [
    ...topics.filter((t) => t.pinned),
    ...topics.filter((t) => !t.pinned && t.done && !finished(t)),
    ...topics.filter((t) => !t.pinned && !t.done),
  ].slice(0, MAX_TOPICS);
  const spare = Math.max(0, MIN_TOPICS - shown.length);
  if (spare) shown.push(...topics.filter((t) => !t.pinned && finished(t)).slice(-spare));
  return { topics: shown, done: all.done, total: all.total };
}

/** Path, size and mtime of each candidate, without following links out of the project. */
function candidates(project: string): { file: string; path: string; key: string }[] {
  return TASK_FILES.flatMap((file) => {
    try {
      const parts = file.split('/');
      for (let i = 1; i < parts.length; i++) {
        if (!lstatSync(join(project, ...parts.slice(0, i))).isDirectory()) return [];
      }
      const path = join(project, ...parts);
      const stat = lstatSync(path);
      return stat.isFile() && stat.size <= MAX_BYTES ? [{ file, path, key: `${file}:${stat.size}:${stat.mtimeMs}` }] : [];
    } catch {
      return [];
    }
  });
}

/** Parses again only when a candidate changed. */
export function taskReader(project: string): (name: string) => TaskBoard | undefined {
  let key: string | undefined;
  let board: TaskBoard | undefined;
  return (name) => {
    const found = candidates(project);
    const next = [name, ...found.map((c) => c.key)].join('|');
    if (next === key) return board;
    key = next;
    board = undefined;
    for (const { file, path } of found) {
      try {
        const parsed = taskBoard(readFileSync(path, 'utf8').replace(/^\uFEFF/, ''), name);
        if (parsed) return (board = { file, ...parsed });
      } catch {
        // Removed or unreadable.
      }
    }
    return board;
  };
}
