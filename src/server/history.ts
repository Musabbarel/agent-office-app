// What the server remembers per project, inside its `.agent-office`: history and trophy totals.
import { randomBytes } from 'node:crypto';
import { closeSync, constants, lstatSync, openSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { privateDir, readRegular as read } from './config.ts';
import { GOLDEN_TROPHY, MILESTONES, TROPHIES, type HistoryRecord, type Milestone, type Totals, type Trophy } from '../shared/extras.ts';
import { GOLDEN_NAMES } from '../shared/names.ts';
import type { AgentStatus } from '../shared/schema.ts';
import { HOME_AFTER_MS } from '../shared/stale.ts';
import { STATES, WAIT_STATES, type AgentState } from '../shared/states.ts';

export const HISTORY_MAX_AGE_MS = 3 * 24 * 60 * 60_000;
export const HISTORY_MAX_BYTES = 256 * 1024;
/** An unchanged state is noted again after this long, so that silence can be told from steady work. */
const BEAT_MS = 10 * 60_000;
/** Older milestones are ignored, which lets their "already counted" notes be dropped. */
const MILESTONE_MAX_AGE_MS = 7 * 24 * 60 * 60_000;
const MAX_STATE_BYTES = 1024 * 1024;

interface Saved {
  totals: Totals;
  /** Trophy id to the time it was earned. */
  earned: Record<string, string>;
  goldenSeen?: string[];
  /** Latest counted milestone per agent. */
  seen: Record<string, Partial<Record<Milestone, string>>>;
}

const working = (state: AgentState): boolean => STATES[state].group === 'working';
const finished = (state: AgentState): boolean => state === 'done' || state === 'reporting';
// `seen` has no prototype: its keys are agent ids, and `constructor` is a valid one.
const empty = (): Saved => ({ totals: { tests: 0, pushes: 0, jobs: 0 }, earned: {}, seen: Object.create(null) as Saved['seen'] });

/** The entries of a plain object whose values pass; anything else in a saved file is dropped. */
const entries = <T>(value: unknown, valid: (v: unknown) => v is T): [string, T][] =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value).filter((e): e is [string, T] => valid(e[1]))
    : [];
const isTime = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v));
const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null && !Array.isArray(v);

const exists = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch {
    return false;
  }
};

/** Atomic; the rename replaces a link instead of following it. */
function replace(file: string, text: string): void {
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    writeFileSync(temp, text, { flag: 'wx', mode: 0o600 });
    renameSync(temp, file);
  } finally {
    rmSync(temp, { force: true });
  }
}

function parseRecord(line: string): HistoryRecord | null {
  try {
    const r = JSON.parse(line) as HistoryRecord;
    const valid = typeof r.id === 'string' && typeof r.name === 'string' && typeof r.activity === 'string' &&
      Object.hasOwn(STATES, r.state) && Number.isFinite(Date.parse(r.t)) &&
      (r.event === undefined || MILESTONES.includes(r.event));
    return valid ? r : null;
  } catch {
    return null;
  }
}

export class ProjectLog {
  private office: string;
  private historyFile: string;
  private savedFile: string;
  private records: HistoryRecord[] = [];
  private sizes: number[] = [];
  private bytes = 0;
  private saved = empty();
  private warned = false;
  /** A damaged or partial history file is rewritten on the next append. */
  private dirty = false;

  constructor(projectPath: string) {
    this.office = join(projectPath, '.agent-office');
    this.historyFile = join(this.office, 'history.jsonl');
    this.savedFile = join(this.office, 'trophies.json');
    if (!this.safe()) return;
    try {
      const text = read(this.historyFile, 4 * HISTORY_MAX_BYTES);
      for (const line of text.split('\n')) {
        if (!line) continue;
        const record = parseRecord(line);
        if (record) this.keep(record);
        else this.dirty = true;
      }
      if (text && !text.endsWith('\n')) this.dirty = true;
    } catch {
      // No history yet, or a file that is not ours to read.
    }
    try {
      const value = JSON.parse(read(this.savedFile, MAX_STATE_BYTES)) as Partial<Saved>;
      const fallback = empty();
      for (const key of ['tests', 'pushes', 'jobs'] as const) {
        const n = value.totals?.[key];
        if (Number.isInteger(n) && n! > 0) fallback.totals[key] = n!;
      }
      fallback.earned = Object.fromEntries(entries(value.earned, isTime));
      for (const [id, times] of entries(value.seen, isObject)) fallback.seen[id] = Object.fromEntries(entries(times, isTime));
      if (Array.isArray(value.goldenSeen)) fallback.goldenSeen = GOLDEN_NAMES.filter((name) => value.goldenSeen!.includes(name));
      this.saved = fallback;
    } catch {
      // Keep a damaged file for the owner rather than overwriting it with zeros.
      try {
        if (lstatSync(this.savedFile).isFile()) renameSync(this.savedFile, `${this.savedFile}.bak`);
      } catch {
        // There is none.
      }
    }
  }

  /** A link could lead the writes out of the project. */
  private safe(): boolean {
    try {
      return lstatSync(this.office).isDirectory();
    } catch {
      return false;
    }
  }

  private keep(record: HistoryRecord): string {
    const line = `${JSON.stringify(record)}\n`;
    const size = Buffer.byteLength(line);
    this.records.push(record);
    this.sizes.push(size);
    this.bytes += size;
    return line;
  }

  private write(action: () => void): void {
    if (!this.safe()) return;
    try {
      privateDir(this.office);
      try {
        writeFileSync(join(this.office, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 });
      } catch {
        // It exists.
      }
      action();
    } catch (error) {
      if (!this.warned) console.warn(`Cannot write history in ${this.office}: ${(error as Error).message}`);
      this.warned = true;
    }
  }

  private append(record: HistoryRecord, now: number): void {
    const line = this.keep(record);
    const oldest = now - HISTORY_MAX_AGE_MS;
    const stale = Date.parse(this.records[0]!.t) < oldest;
    if (stale || this.bytes > HISTORY_MAX_BYTES) {
      // Trims below the limit, so that not every append rewrites the file.
      let drop = 0;
      while (
        drop < this.records.length &&
        (Date.parse(this.records[drop]!.t) < oldest || this.bytes > HISTORY_MAX_BYTES * 0.75)
      ) {
        this.bytes -= this.sizes[drop++]!;
      }
      this.records.splice(0, drop);
      this.sizes.splice(0, drop);
      this.dirty = true;
    }
    this.write(() => {
      if (this.dirty || !exists(this.historyFile)) {
        replace(this.historyFile, this.records.map((r) => `${JSON.stringify(r)}\n`).join(''));
        this.dirty = false;
      } else {
        if (!lstatSync(this.historyFile).isFile()) return;
        const fd = openSync(this.historyFile, constants.O_WRONLY | constants.O_APPEND | (constants.O_NOFOLLOW ?? 0));
        try {
          writeFileSync(fd, line);
        } finally {
          closeSync(fd);
        }
      }
    });
  }

  private save(now: number): void {
    const { totals, earned, seen } = this.saved;
    for (const trophy of TROPHIES) {
      if (totals[trophy.kind] >= trophy.count) earned[trophy.id] ??= new Date(now).toISOString();
    }
    for (const [id, times] of Object.entries(seen)) {
      if (Object.values(times).every((t) => now - Date.parse(t) > MILESTONE_MAX_AGE_MS)) delete seen[id];
    }
    this.write(() => replace(this.savedFile, `${JSON.stringify(this.saved)}\n`));
  }

  /** Records what is new in a status and returns when its current uninterrupted work began. */
  observe(status: AgentStatus, now: number = Date.now()): string | null {
    const { id, name } = status;
    // Waiting is not finished: a job counts only when the wait is over.
    const state: AgentState = status.state === 'done' && status.waiting ? WAIT_STATES[status.waiting] : status.state;
    const at = Math.min(Date.parse(status.updated_at), now);
    const last = this.records.findLast((r) => r.id === id);
    const record = (t: number, event?: Milestone): void =>
      this.append(
        { t: new Date(t).toISOString(), id, name, state, activity: status.activity.slice(0, 80), ...(event && { event }) },
        now,
      );
    let changed = false;
    if (now - at <= HISTORY_MAX_AGE_MS && (!last || (at > Date.parse(last.t) && (state !== last.state || at - Date.parse(last.t) >= BEAT_MS)))) {
      record(at);
      if (last && finished(state) && !finished(last.state)) {
        this.saved.totals.jobs++;
        changed = true;
      }
    }
    for (const event of MILESTONES) {
      const time = Date.parse(status.milestones?.[event] ?? '');
      if (!(now - time <= MILESTONE_MAX_AGE_MS)) continue;
      const counted = this.saved.seen[id]?.[event];
      if (counted && time <= Date.parse(counted)) continue;
      (this.saved.seen[id] ??= {})[event] = new Date(time).toISOString();
      this.saved.totals[event === 'pushed' ? 'pushes' : 'tests']++;
      record(Math.min(time, now), event);
      changed = true;
    }
    if (changed) this.save(now);
    return this.busySince(id, state);
  }

  private busySince(id: string, state: AgentState): string | null {
    if (!working(state)) return null;
    let since: string | null = null;
    for (let i = this.records.length - 1; i >= 0; i--) {
      const r = this.records[i]!;
      // Milestone lines carry the time of the event, not of a state change.
      if (r.id !== id || r.event) continue;
      if (!working(r.state) || (since && Date.parse(since) - Date.parse(r.t) > HOME_AFTER_MS)) break;
      since = r.t;
    }
    return since;
  }

  /** When this agent was first noted; the nearest thing to when it started. */
  firstSeen(id: string): string | undefined {
    return this.records.find((r) => r.id === id)?.t;
  }

  since(time: number): HistoryRecord[] {
    return this.records.filter((r) => Date.parse(r.t) > time);
  }

  /** The first page to show each golden name gets its sparkle. There is only one trophy. */
  seeGoldenName(name: string, now = Date.now()): boolean {
    if (!GOLDEN_NAMES.includes(name)) return false;
    const seen = this.saved.goldenSeen ??= [];
    if (seen.includes(name)) return false;
    seen.push(name);
    this.saved.earned[GOLDEN_TROPHY.id] ??= new Date(now).toISOString();
    this.save(now);
    return true;
  }

  trophies(): Trophy[] {
    return [...TROPHIES, GOLDEN_TROPHY].filter((t) => this.saved.earned[t.id])
      .map((t) => ({ id: t.id, title: t.title, at: this.saved.earned[t.id]! }))
      .sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
  }
}
