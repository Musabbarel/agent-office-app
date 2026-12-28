// Gathers what the lead needs for its day report. "Last heard" is remembered per browser.
import { demoFetch } from './connection.ts';
import type { HistoryRecord, Trophy } from '../src/shared/extras.ts';
import { dayReport } from '../src/shared/report.ts';
import type { Visible } from './visible.ts';

const DAY_MS = 24 * 60 * 60_000;
const key = (project: string): string => `agent-office.heard.${project}`;

export async function fetchReport(
  project: string, lead: { id: string; name: string }, agents: Visible[], trophies: Trophy[],
): Promise<string[]> {
  const now = Date.now();
  let since = now - DAY_MS;
  try {
    since = Math.min(now, Math.max(since, Number(localStorage.getItem(key(project))) || 0));
  } catch {
    // Private window: the last 24 hours.
  }
  let history: HistoryRecord[];
  try {
    // Reaches back a bit further, to know what was already running.
    const from = new Date(since - 30 * 60_000).toISOString();
    const response = await (import.meta.env.DEMO ? demoFetch! : fetch)(`/api/history/${encodeURIComponent(project)}?since=${encodeURIComponent(from)}`);
    if (!response.ok) throw new Error(String(response.status));
    history = await response.json();
  } catch {
    return ['I cannot find my notes. Is the office server up to date?'];
  }
  const current = agents.map(({ agent, state }) => ({ id: agent.id, name: agent.name, state }));
  const lines = dayReport(history, current, trophies, since, now, { seed: Math.floor(now / 1000), reporter: lead.name });
  try {
    localStorage.setItem(key(project), String(now));
  } catch {
    // Not remembered.
  }
  return lines;
}
