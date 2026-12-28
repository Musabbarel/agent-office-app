// Detects a new T3 Code server start from its runtime file. Read-only, never writes in T3's folder.
import { homedir } from 'node:os';
import { join } from 'node:path';
import { absolutePath, readRegular } from './config.ts';

const MAX_RUNTIME_BYTES = 16 * 1024;

/** T3 Code's home folder: `$T3CODE_HOME` or `~/.t3`. */
export const t3Home = (): string => absolutePath(process.env.T3CODE_HOME || join(homedir(), '.t3'));

/** A path under T3 Code's `userdata/` folder. */
export const t3Data = (...parts: string[]): string => join(t3Home(), 'userdata', ...parts);

export interface T3Start {
  pid: number;
  startedAt: string;
}

function isAlive(pid: number): boolean {
  // Never signal 0 or -1 (process groups) or 1 (init).
  if (!Number.isInteger(pid) || pid <= 1) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Reads T3 Code's server-runtime.json if it is a small valid file for a live process. */
export function readT3Runtime(file: string = t3Data('server-runtime.json')): T3Start | null {
  let raw: unknown;
  try {
    raw = JSON.parse(readRegular(file, MAX_RUNTIME_BYTES));
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return null;
  const { pid, startedAt } = raw as Record<string, unknown>;
  if (typeof pid !== 'number' || typeof startedAt !== 'string' || !startedAt) return null;
  if (!Number.isFinite(Date.parse(startedAt)) || !isAlive(pid)) return null;
  return { pid, startedAt };
}

/** Tracks T3 Code starts after `since`; each `startedAt` is reported at most once. */
export class T3Watcher {
  private readonly since: number;
  private lastSeen = '';

  constructor(since: number = Date.now()) {
    this.since = since;
  }

  /** Returns the new start once, or `null` when nothing new is running. */
  poll(file: string = t3Data('server-runtime.json')): T3Start | null {
    const current = readT3Runtime(file);
    if (!current) return null;
    if (Date.parse(current.startedAt) <= this.since) return null;
    if (current.startedAt === this.lastSeen) return null;
    this.lastSeen = current.startedAt;
    return current;
  }
}
