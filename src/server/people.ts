// Who is who (docs/extras.md 15): a personal name per T3 thread, or per agent without one, and which
// finished sessions a newer session of the same thread has replaced.
import { randomBytes } from 'node:crypto';
import { lstatSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { GOLDEN_NAMES, pickGoldenName, pickName } from '../shared/names.ts';
import { privateDir, readRegular } from './config.ts';
import type { AgentStatus } from '../shared/schema.ts';
import { effectiveState, isForgotten } from '../shared/stale.ts';

/** What the hooks call an agent when nobody named it. */
const DEFAULT_NAMES = new Set(['Claude', 'Codex', 'Antigravity', 'Gemini', 'Subagent']);
/** Ids our hooks generate: their names are tool or agent-type names, never chosen ones. */
const HOOKED = /^(claude|codex|antigravity|gemini|opencode|cursor)-[0-9a-f]{12}(-sub-[0-9a-f]{8})?$/;
const REMEMBERED = 500;

type Person = AgentStatus & { worked_at: string };
interface Entry {
  name: string;
  golden?: true;
  /** The session that has a thread's name. */
  holder?: string;
}

const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

export class People {
  private readonly folder: string;
  private readonly file: string;
  private entries = new Map<string, Entry>();
  private readonly names = new Map<string, string>();
  /** A file that cannot be used is left alone; names then last as long as the server. */
  private writable = true;
  private readonly random: () => number;
  private readonly golden = new Set<string>();

  constructor(projectPath: string, random = Math.random) {
    this.random = random;
    this.folder = join(projectPath, '.agent-office');
    this.file = join(this.folder, 'names.json');
    try {
      if (isLink(this.folder) || isLink(this.file)) throw new Error('is a link');
      const data = JSON.parse(readRegular(this.file, 256 * 1024)) as { names: Record<string, Entry> };
      const entries = Object.entries(data.names);
      if (!entries.every(([, e]) => typeof e.name === 'string' && e.name.length <= 80)) throw new Error('bad name');
      this.entries = new Map(entries.map(([key, entry]) => [key, {
        name: entry.name, holder: entry.holder,
        ...(entry.golden === true && GOLDEN_NAMES.includes(entry.name) && { golden: true }),
      }]));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return;
      this.writable = false;
      console.warn(`Ignoring ${this.file}: ${(error as Error).message}. It is not changed.`);
    }
  }

  nameOf(agent: Pick<AgentStatus, 'id' | 'name'>): string {
    return this.names.get(agent.id) ?? agent.name;
  }

  isGolden(id: string): boolean {
    return this.golden.has(id);
  }

  /**
   * Names everybody and returns, for every finished session that a later one of its thread replaced,
   * the session that took over (old id to new id).
   */
  resolve(agents: Iterable<Person>, now: number = Date.now()): Map<string, string> {
    const present = [...agents].filter((a) => !isForgotten(a, now)).sort((a, b) => a.id.localeCompare(b.id));
    const later = (a: Person, b: Person): number => b.updated_at.localeCompare(a.updated_at);
    const threads = new Map<string, Person[]>();
    for (const a of present) {
      if (a.thread_id) threads.set(a.thread_id, [...(threads.get(a.thread_id) ?? []), a]);
    }
    const heirs = new Map<string, string>();
    for (const sessions of threads.values()) {
      sessions.sort(later);
      const gone = sessions.filter((old) => {
        if (!old.finished_at && effectiveState(old, now) !== 'home') return false;
        const end = Date.parse(old.finished_at ?? old.updated_at);
        return sessions.some((other) => other !== old && Date.parse(other.updated_at) > end);
      });
      const heir = sessions.find((a) => !gone.includes(a));
      if (heir) for (const old of gone) heirs.set(old.id, heir.id);
    }

    this.golden.clear();
    const shown = present.filter((a) => !heirs.has(a.id));
    const custom = (a: Person): boolean => !HOOKED.test(a.id) && !DEFAULT_NAMES.has(a.name);
    const taken = new Set(shown.filter(custom).map((a) => a.name));
    /** The key each agent's name is kept under. */
    const keys = new Map<Person, string>();
    for (const agent of shown) {
      if (custom(agent)) {
        this.names.set(agent.id, agent.name);
        continue;
      }
      const own = `agent:${agent.id}`;
      const thread = `thread:${agent.thread_id}`;
      let key = own;
      // A second session alive beside the thread's holder keeps its own name for good.
      if (agent.thread_id && !this.entries.has(own)) {
        const holder = this.entries.get(thread)?.holder;
        const sessions = threads.get(agent.thread_id)!.filter((a) => !heirs.has(a.id) && !custom(a) && !this.entries.has(`agent:${a.id}`));
        if ((sessions.find((a) => a.id === holder) ?? sessions[0]) === agent) key = thread;
      }
      keys.set(agent, key);
    }

    let changed = false;
    // Those who already have a name keep it before anybody gets a new one.
    for (const [agent, key] of [...keys].sort((a, b) => Number(this.entries.has(b[1])) - Number(this.entries.has(a[1])))) {
      const entry = this.entries.get(key);
      let name = entry?.name;
      let golden = entry?.golden;
      if (!name || taken.has(name)) {
        const remembered = new Set([...taken, ...[...this.entries.values()].map((e) => e.name)]);
        const rare = entry ? undefined : pickGoldenName(agent, remembered, this.random);
        golden = rare ? true : undefined;
        // Prefer a name nobody has had; once a pool is used up, one that is free now.
        name = rare ?? pickName(agent, remembered);
        if (/ \d+$/.test(name)) name = pickName(agent, taken);
      }
      if (golden) this.golden.add(agent.id);
      taken.add(name);
      this.names.set(agent.id, name);
      const holder = key.startsWith('thread:') ? agent.id : undefined;
      if (entry?.name !== name || entry.holder !== holder || entry.golden !== golden) {
        this.entries.set(key, { name, ...(holder && { holder }), ...(golden && { golden }) });
        changed = true;
      }
    }
    if (changed) this.save();
    return heirs;
  }

  private save(): void {
    for (const [key] of [...this.entries].filter(([, entry]) => !GOLDEN_NAMES.includes(entry.name)).slice(0, -REMEMBERED)) this.entries.delete(key);
    if (!this.writable || isLink(this.folder) || isLink(this.file)) return;
    const temp = `${this.file}.${randomBytes(6).toString('hex')}.tmp`;
    try {
      privateDir(this.folder);
      writeFileSync(temp, `${JSON.stringify({ version: 1, names: Object.fromEntries(this.entries) })}\n`, { flag: 'wx', mode: 0o600 });
      renameSync(temp, this.file);
    } catch (error) {
      console.warn(`Cannot save ${this.file}: ${(error as Error).message}`);
    } finally {
      rmSync(temp, { force: true });
    }
  }
}
