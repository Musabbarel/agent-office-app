// The logbook timeline in the lower part of the left drawer. File text is untrusted: nodes and textContent only.
import { demoFetch } from './connection.ts';
import type { LogEntry, LogPage } from '../src/shared/logbook.ts';
import { providerOfName } from '../src/shared/logbook.ts';
import { logo } from './labels.ts';
import { byId, el, setHidden, setText, sync } from './ui.ts';

const PAGE = 20;

let project = '';
let version = '';
let logos: string[] = [];
let asked = '';
let failed = false;
let page: LogPage = { entries: [], total: 0, agents: [], more: false };
let again: () => void = () => {};
const cards = new Map<string, HTMLLIElement>();
const days = new Map<string, HTMLLIElement>();
const unfolded = new Set<string>();

/** `code` spans as elements, everything else as text. */
function inline(into: HTMLElement, text: string): HTMLElement {
  text.split(/`([^`\n]+)`/).forEach((part, i) => {
    if (part) into.append(i % 2 ? el('code', '', part) : part);
  });
  return into;
}

const ITEM = /^\s*(?:([-*+])|\d{1,9}[.)])\s+(.*)$/;

/** Paragraphs, lists and fenced blocks. */
function blocks(into: HTMLElement, text: string): void {
  let list: HTMLElement | null = null;
  let paragraph: string[] = [];
  let fence: string[] | null = null;
  const flush = (): void => {
    if (paragraph.length) into.append(inline(el('p'), paragraph.join('\n')));
    paragraph = [];
  };
  const code = (): void => {
    if (!fence) return;
    const p = el('p');
    p.append(el('code', '', fence.join('\n')));
    into.append(p);
    fence = null;
  };
  for (const line of text.split('\n')) {
    if (/^\s*```/.test(line)) {
      flush();
      list = null;
      if (fence) code();
      else fence = [];
      continue;
    }
    if (fence) {
      fence.push(line);
      continue;
    }
    const item = ITEM.exec(line);
    if (item) {
      flush();
      const tag = item[1] ? 'UL' : 'OL';
      if (list?.tagName !== tag) into.append((list = el(item[1] ? 'ul' : 'ol')));
      list.append(inline(el('li'), item[2]!));
      continue;
    }
    list = null;
    if (line.trim()) paragraph.push(line);
    else flush();
  }
  flush();
  code();
}

function fill(card: HTMLElement, entry: LogEntry): void {
  const open = unfolded.has(entry.id);
  const provider = providerOfName(entry.agent);
  const head = el('button', 'card-head');
  head.type = 'button';
  head.setAttribute('aria-expanded', String(open));
  const badge = provider ? logo(provider, logos) : el('span', 'logo unknown', entry.agent.charAt(0).toUpperCase() || '?');
  head.append(badge, el('b', '', entry.agent || 'Unknown'), el('time', '', entry.time));
  card.replaceChildren(head);
  if (entry.by) card.append(inline(el('p', 'by'), entry.by));
  const work = el('div', open ? 'full' : 'preview');
  if (open) blocks(work, entry.work);
  else inline(work, entry.work.replace(/^\s*(?:[-*+]|```.*$)\s*/gm, '').replace(/\s+/g, ' ').slice(0, 400));
  card.append(work);
}

function card(entry: LogEntry): HTMLLIElement {
  const mark = JSON.stringify([entry, unfolded.has(entry.id), logos]);
  let li = cards.get(entry.id);
  if (!li) {
    li = el('li', 'entry');
    const article = el('article', 'card');
    article.onclick = (e) => {
      // Dragging across the text selects it; only the header folds an open card, so reading is safe.
      if (getSelection()?.toString()) return;
      const id = li!.dataset.id!;
      const head = (e.target as Element).closest('.card-head');
      if (unfolded.has(id) && !head) return;
      if (!unfolded.delete(id)) unfolded.add(id);
      draw();
      if (head) article.querySelector<HTMLButtonElement>('.card-head')!.focus({ preventScroll: true });
    };
    li.append(article);
    cards.set(entry.id, li);
  }
  if (li.dataset.mark !== mark) {
    li.dataset.mark = mark;
    li.dataset.id = entry.id;
    fill(li.firstElementChild as HTMLElement, entry);
  }
  return li;
}

function dayName(date: string): string {
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const day = new Date(y, m - 1, d);
  const today = new Date();
  const ago = Math.round((new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime() - day.getTime()) / 86_400_000);
  if (ago === 0) return 'Today';
  if (ago === 1) return 'Yesterday';
  return day.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

function draw(): void {
  const nodes: HTMLLIElement[] = [];
  let date = '';
  for (const entry of page.entries) {
    if (entry.date !== date) {
      date = entry.date;
      let heading = days.get(date);
      if (!heading) days.set(date, (heading = el('li', 'day')));
      setText(heading, dayName(date));
      nodes.push(heading);
    }
    nodes.push(card(entry));
  }
  sync(byId('log'), nodes);
  const filtered = byId<HTMLInputElement>('log-search').value.trim() || byId<HTMLSelectElement>('log-agent').value;
  const empty = byId('log-empty');
  setHidden(empty, page.entries.length > 0);
  setText(empty, failed
    ? 'The logbook cannot be read. Is the office server up to date?'
    : filtered ? 'No entry matches.' : 'No logbook yet. Entries written to logbook.md appear here.');
  setHidden(byId('log-more'), !page.more);
}

function agentOptions(): void {
  const select = byId<HTMLSelectElement>('log-agent');
  const chosen = select.value;
  const names = chosen && !page.agents.includes(chosen) ? [...page.agents, chosen] : page.agents;
  const mark = JSON.stringify(names);
  if (select.dataset.mark === mark) return;
  select.dataset.mark = mark;
  select.replaceChildren(new Option('All agents', ''), ...names.map((name) => new Option(name, name)));
  select.value = chosen;
}

/** Loads the newest entries, or with `older` the next portion. */
async function load(older = false): Promise<void> {
  const q = byId<HTMLInputElement>('log-search').value.trim();
  const agent = byId<HTMLSelectElement>('log-agent').value;
  const wanted = asked;
  const query = new URLSearchParams({ q, agent });
  const before = older ? page.entries.at(-1)?.id : undefined;
  if (before) query.set('before', before);
  // A changed file keeps as much in view as was loaded.
  query.set('limit', String(older ? PAGE : Math.min(200, Math.max(PAGE, page.entries.length))));
  try {
    const response = await (import.meta.env.DEMO ? demoFetch! : fetch)(`/api/logbook/${encodeURIComponent(project)}?${query}`);
    if (!response.ok) throw new Error(String(response.status));
    const next = (await response.json()) as LogPage;
    if (wanted !== asked) return;
    page = before ? { ...next, entries: [...page.entries, ...next.entries] } : next;
    failed = false;
  } catch {
    if (wanted !== asked) return;
    failed = true;
    asked = '';
  }
  agentOptions();
  draw();
}

/** Forgets what is loaded and starts from the newest entry. */
function reset(): void {
  asked = '';
  page = { entries: [], total: 0, agents: page.agents, more: false };
  byId('log-scroll').scrollTop = 0;
}

export function setupLogbook(render: () => void): void {
  again = () => {
    reset();
    render();
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  byId('log-search').oninput = () => {
    clearTimeout(timer);
    timer = setTimeout(again, 250);
  };
  byId('log-agent').onchange = () => again();
  byId('log-more').onclick = () => void load(true);
}

/** Fetches only while in view, and only when the project, the file or the filter changed. */
export function renderLogbook(current: string, fileVersion: string | undefined, visible: boolean, files: string[]): void {
  if (current !== project) {
    project = current;
    byId<HTMLInputElement>('log-search').value = '';
    byId<HTMLSelectElement>('log-agent').value = '';
    page.agents = [];
    cards.clear();
    unfolded.clear();
    reset();
    draw();
  }
  logos = files;
  version = fileVersion ?? '';
  if (!visible || !project) return;
  const key = JSON.stringify([project, version, byId<HTMLInputElement>('log-search').value.trim(), byId<HTMLSelectElement>('log-agent').value]);
  if (key !== asked) {
    asked = key;
    void load();
  } else draw();
}
