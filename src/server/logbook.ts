// The project's own logbook, read only.
import { closeSync, constants, fstatSync, lstatSync, openSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { parseLogbook, type LogEntry } from '../shared/logbook.ts';

export const LOGBOOK_FILES = ['logbook.md', 'LOGBOOK.md', 'docs/logbook.md'];
/** Of a longer file only the end is read: diaries grow at the bottom. */
export const LOGBOOK_MAX_BYTES = 4 * 1024 * 1024;

/** The first candidate that is a regular file, without following links out of the project. */
function find(project: string): { path: string; size: number; version: string } | undefined {
  for (const file of LOGBOOK_FILES) {
    try {
      const parts = file.split('/');
      if (parts.slice(1).some((_, i) => !lstatSync(join(project, ...parts.slice(0, i + 1))).isDirectory())) continue;
      const path = join(project, ...parts);
      const stat = lstatSync(path);
      if (stat.isFile()) return { path, size: stat.size, version: `${file}:${stat.size}:${stat.mtimeMs}` };
    } catch {
      // Not there.
    }
  }
}

function tail(path: string, size: number): string {
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    if (!fstatSync(fd).isFile()) throw new Error('not a file');
    const buffer = Buffer.alloc(Math.min(size, LOGBOOK_MAX_BYTES));
    const length = readSync(fd, buffer, 0, buffer.length, size - buffer.length);
    return buffer.toString('utf8', 0, length);
  } finally {
    closeSync(fd);
  }
}

export function logbookReader(project: string): { version(): string | undefined; entries(): LogEntry[] } {
  let parsed: { version: string; entries: LogEntry[] } | undefined;
  return {
    version: () => find(project)?.version,
    entries() {
      const found = find(project);
      if (!found) return [];
      if (parsed?.version !== found.version) {
        try {
          parsed = { version: found.version, entries: parseLogbook(tail(found.path, found.size)) };
        } catch {
          return [];
        }
      }
      return parsed.entries;
    },
  };
}
