// The lead's day report, built from local history with templates. Pure and deterministic.
import type { HistoryRecord, Trophy } from './extras.ts';
import type { AgentStatus } from './schema.ts';
import { HOME_AFTER_MS } from './stale.ts';
import { STATES, type AgentState } from './states.ts';

export const REPORT_MAX_LINES = 7;
export const REPORT_MAX_CHARS = 90;

export interface ReportOptions {
  /** Picks the template variations. */
  seed?: number;
  /** Name of the lead who speaks. */
  reporter?: string;
}

const count = (n: number, one: string, many = `${one}s`): string => `${n} ${n === 1 ? one : many}`;
const cut = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);
const working = (state: AgentState): boolean => STATES[state].group === 'working';

function names(list: string[]): string {
  const unique = [...new Set(list)].map((n) => cut(n, 18));
  if (unique.length > 3) return `${unique.slice(0, 2).join(', ')} and ${unique.length - 2} others`;
  return unique.length > 1 ? `${unique.slice(0, -1).join(', ')} and ${unique.at(-1)}` : (unique[0] ?? '');
}

function duration(ms: number): string {
  const minutes = Math.round(ms / 60_000);
  if (minutes < 60) return count(minutes, 'minute');
  const rest = minutes % 60;
  return count(Math.floor(minutes / 60), 'hour') + (rest ? ` ${count(rest, 'minute')}` : '');
}

/** `agents` carry the state to report now; `history` may reach back before `since`. */
export function dayReport(
  history: readonly HistoryRecord[],
  agents: readonly (Pick<AgentStatus, 'id' | 'name'> & { state: AgentState })[],
  trophies: readonly Trophy[],
  since: number,
  now: number,
  { seed = 0, reporter }: ReportOptions = {},
): string[] {
  let turn = 0;
  const pick = (...choices: string[]): string => choices[Math.abs(Math.trunc(seed) + turn++ * 7) % choices.length]!;
  const records = [...history].sort((a, b) => Date.parse(a.t) - Date.parse(b.t));
  const recent = records.filter((r) => Date.parse(r.t) > since);

  let jobs = 0;
  let tests = 0;
  let pushes = 0;
  const errors: string[] = [];
  const last = new Map<string, HistoryRecord>();
  const busy = new Map<string, { name: string; ms: number }>();
  const add = (from: HistoryRecord, to: number): void => {
    if (!working(from.state)) return;
    const start = Math.max(since, Date.parse(from.t));
    // Silence longer than this is not work.
    const ms = Math.min(to, now, Date.parse(from.t) + HOME_AFTER_MS) - start;
    if (ms > 0) busy.set(from.id, { name: from.name, ms: (busy.get(from.id)?.ms ?? 0) + ms });
  };
  for (const record of records) {
    const previous = last.get(record.id);
    if (previous) add(previous, Date.parse(record.t));
    last.set(record.id, record);
    if (Date.parse(record.t) <= since) continue;
    if (record.event === 'tests_passed') tests++;
    else if (record.event === 'pushed') pushes++;
    else if (previous?.state !== record.state) {
      if (record.state === 'error') errors.push(record.name);
      const finished = (s: AgentState) => s === 'done' || s === 'reporting';
      if (finished(record.state) && previous && !finished(previous.state)) jobs++;
    }
  }
  for (const agent of agents) {
    const record = last.get(agent.id);
    if (record && working(agent.state)) add(record, now);
  }

  const waiting = agents.filter((a) => a.state === 'waiting_for_user').map((a) => a.name);
  const stuck = agents.filter((a) => a.state === 'error').map((a) => a.name);
  const fresh = trophies.filter((t) => Date.parse(t.at) > since);

  const hello = reporter ? `${cut(reporter, 24)} here. ` : '';
  const lines = [hello + pick('Here is the news!', 'Tiny report time.', 'Gather round, quick update.', 'Psst, fresh notes for you.')];
  if (jobs) {
    lines.push(pick(
      `We finished ${count(jobs, 'job')}. Not bad at all!`,
      `${count(jobs, 'job')} done and dusted.`,
      `The team wrapped up ${count(jobs, 'job')}.`,
    ));
  }
  if (tests && pushes) {
    lines.push(pick(
      `Tests passed ${count(tests, 'time')}, and ${count(pushes, 'push', 'pushes')} flew off.`,
      `${count(tests, 'green test run')} and ${count(pushes, 'push', 'pushes')}. Chef's kiss.`,
    ));
  } else if (tests) {
    lines.push(pick(`Tests passed ${count(tests, 'time')}. So green!`, `${count(tests, 'green test run')}. Lovely.`));
  } else if (pushes) {
    lines.push(pick(`${count(pushes, 'push', 'pushes')} flew off. Whoosh!`, `We pushed ${count(pushes, 'time')}. Off it goes!`));
  }
  if (stuck.length) {
    lines.push(cut(`${names(stuck)} ${stuck.length === 1 ? 'is' : 'are'} stuck on an error. A peek would help.`, REPORT_MAX_CHARS));
  } else if (errors.length) {
    lines.push(pick(
      `We tripped over ${count(errors.length, 'error')}, then got back up.`,
      `${count(errors.length, 'error')} popped up along the way. No drama now.`,
    ));
  }
  if (waiting.length) {
    const is = new Set(waiting).size === 1 ? 'is' : 'are';
    lines.push(pick(`${names(waiting)} ${is} waiting for you.`, `${names(waiting)} ${is} waving: your turn!`));
  }
  const top = [...busy.values()].sort((a, b) => b.ms - a.ms || a.name.localeCompare(b.name))[0];
  if (top && top.ms >= 60_000) {
    const name = cut(top.name, 24);
    lines.push(pick(
      `Busiest bee: ${name}, ${duration(top.ms)} of work.`,
      `${name} worked the hardest: ${duration(top.ms)}.`,
    ));
  }
  if (fresh.length) {
    const more = fresh.length > 1 ? ` (+${fresh.length - 1} more)` : '';
    lines.push(`New on the shelf: ${fresh.at(-1)!.title}${more}!`);
  }
  if (lines.length === 1) {
    lines.push(
      recent.length
        ? pick('Small steps only, nothing finished yet.', 'Still cooking. Nothing to show just yet.')
        : pick('All quiet since we last talked.', 'Nothing happened. Even the kettle is bored.', 'A calm stretch. Zero news!'),
    );
  }
  if (lines.length < REPORT_MAX_LINES) lines.push(pick('That is all from me!', 'Back to it. See you!', 'Over and out. ♪'));
  return lines.slice(0, REPORT_MAX_LINES).map((line) => cut(line, REPORT_MAX_CHARS));
}
