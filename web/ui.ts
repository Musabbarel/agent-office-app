import type { LocalServer, OfficeDocument, ProjectInfo, SnapshotAgent } from '../src/shared/protocol.ts';
import { teamOf, MAIN_TEAM } from '../src/shared/schema.ts';
import { STATES, type StateGroup } from '../src/shared/states.ts';
import { modelName, relativeTime } from './format.ts';
import { branchMark, icon, logo, nameAndModel, otherBranch, shortBranch, taskLine, titleOf } from './labels.ts';
import type { Visible } from './visible.ts';

export const byId = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

// The page is redrawn every second, so write only what differs.
export function setText(node: Element, value: string): void {
  if (node.textContent !== value) node.textContent = value;
}
export function setAttr(node: Element, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}
export function setHidden(node: HTMLElement, hidden: boolean): void {
  if (node.hidden !== hidden) node.hidden = hidden;
}

/** Puts `nodes` into `parent` in order, touching only what is out of place (keeps focus and hover). */
export function sync(parent: Element, nodes: Element[]): void {
  nodes.forEach((node, i) => {
    if (parent.children[i] !== node) parent.insertBefore(node, parent.children[i] ?? null);
  });
  while (parent.children.length > nodes.length) parent.lastElementChild!.remove();
}

export interface ProjectRow {
  id: string;
  name: string;
  path: string;
  /** Agents in the office (not at home). */
  active: number;
  /** Somebody there waits for the user. */
  waiting: boolean;
}

/** Above this many projects the list gets a search field. */
const SEARCH_FROM = 9;
const byUrgency = (a: ProjectRow, b: ProjectRow): number =>
  Number(b.waiting) - Number(a.waiting) || Number(b.active > 0) - Number(a.active > 0) || a.name.localeCompare(b.name);
const describe = (p: ProjectRow): string =>
  `${p.name}, ${p.active} active ${p.active === 1 ? 'agent' : 'agents'}${p.waiting ? ', waiting for you' : ''}`;

let rows: ProjectRow[] = [];
let currentId = '';
let choose: (id: string) => void = () => {};
/** Kept between renders, so nothing moves under the pointer. */
let order: string[] = [];
const items = new Map<string, HTMLLIElement>();

/** Sorts waiting and active projects first; call when the list comes into view. */
export function reorderProjects(): void {
  order = [...rows].sort(byUrgency).map((p) => p.id);
  drawProjects();
}

function drawProjects(): void {
  const search = byId<HTMLInputElement>('search');
  setHidden(search, rows.length < SEARCH_FROM);
  const query = search.hidden ? '' : search.value.trim().toLocaleLowerCase();
  const info = new Map(rows.map((p) => [p.id, p]));
  if (!order.length) order = [...rows].sort(byUrgency).map((p) => p.id);
  order = [...order.filter((id) => info.has(id)), ...rows.filter((p) => !order.includes(p.id)).map((p) => p.id)];
  const found = order.map((id) => info.get(id)!).filter((p) => p.name.toLocaleLowerCase().includes(query));
  sync(byId('project-list'), found.map((p) => {
    let li = items.get(p.id);
    if (!li) {
      li = el('li');
      const button = el('button');
      button.type = 'button';
      button.onclick = () => choose(p.id);
      button.append(el('span', 'name'), el('span', 'dot'), el('span', 'count'));
      li.append(button);
      items.set(p.id, li);
    }
    const button = li.firstElementChild as HTMLButtonElement;
    const [name, dot, count] = button.children as unknown as HTMLElement[];
    setText(name!, p.name);
    setHidden(dot!, !p.waiting);
    setText(count!, p.active ? `${p.active} active` : '');
    button.title = p.path;
    setAttr(button, 'aria-label', describe(p));
    setAttr(button, 'aria-current', String(p.id === currentId));
    return li;
  }));
  setHidden(byId('no-match'), !query || found.length > 0);
  for (const id of items.keys()) if (!info.has(id)) items.delete(id);
}

export function setupProjects(onSelect: (id: string) => void): void {
  choose = onSelect;
  const search = byId<HTMLInputElement>('search');
  search.oninput = drawProjects;
  search.onkeydown = (e) => {
    if (e.key !== 'Enter') return;
    e.preventDefault();
    byId('project-list').querySelector('button')?.click();
  };
}

export function renderProjects(projects: ProjectRow[], current: string): void {
  rows = projects;
  currentId = current;
  const title = byId('project-name');
  const here = projects.find((p) => p.id === current);
  setHidden(title, !here);
  setText(title, here?.name ?? '');
  if (here) title.title = here.path;
  drawProjects();
}

/** Counts of the current office, except "waiting", which covers all of them: that one needs the user. */
export function renderSummary(agents: Visible[], waiting: number): void {
  const count: Record<StateGroup, number> = { working: 0, waiting: 0, hold: 0, idle: 0, home: 0 };
  for (const { state } of agents) count[STATES[state].group]++;
  const here = count.waiting;
  count.waiting = waiting;
  for (const node of byId('counts').children) {
    setText(node.querySelector('b')!, String(count[(node as HTMLElement).dataset.group as StateGroup]));
  }
  setHidden(byId('on-hold'), !count.hold);
  const button = byId<HTMLButtonElement>('next-waiting');
  if (button.disabled === waiting > 0) button.disabled = !waiting;
  setAttr(button, 'title', waiting ? `${here} in this office, ${waiting - here} in others. Show the next one.` : 'Nobody waits for you');
}

/** Leads first, each followed by its subagents (at any depth), indented. */
function tree(agents: Visible[]): [Visible, number][] {
  const ids = new Set(agents.map((v) => v.agent.id));
  const sorted = [...agents].sort((a, b) =>
    Number(b.agent.role === 'lead') - Number(a.agent.role === 'lead') || a.agent.name.localeCompare(b.agent.name));
  const out: [Visible, number][] = [];
  const seen = new Set<string>();
  const add = (v: Visible, depth: number) => {
    if (seen.has(v.agent.id)) return;
    seen.add(v.agent.id);
    out.push([v, depth]);
    for (const child of sorted) if (child.agent.parent_id === v.agent.id) add(child, depth + 1);
  };
  for (const v of sorted) if (!v.agent.parent_id || !ids.has(v.agent.parent_id)) add(v, 0);
  for (const v of sorted) add(v, 0); // parent cycles
  return out;
}

interface Row {
  li: HTMLLIElement;
  button: HTMLButtonElement;
  mark: string;
}
const agentRows = new Map<string, Row>();

function agentRow(agent: SnapshotAgent, onSelect: (id: string) => void): Row {
  let row = agentRows.get(agent.id);
  if (row) return row;
  const li = el('li');
  const button = el('button');
  button.type = 'button';
  button.onclick = () => onSelect(agent.id);
  button.append(el('span'), el('span', 'name'), el('span', 'state'), el('span', 'doing'), el('span', 'on'));
  li.append(button);
  agentRows.set(agent.id, (row = { li, button, mark: '' }));
  return row;
}

export function renderList(agents: Visible[], logos: string[], selected: string | null, onSelect: (id: string) => void, main?: string): void {
  const present: HTMLElement[] = [];
  const away: HTMLElement[] = [];
  for (const [{ agent, state }, depth] of tree(agents)) {
    const row = agentRow(agent, onSelect);
    const mark = JSON.stringify([agent.provider, logos]);
    if (mark !== row.mark) {
      row.mark = mark;
      row.button.firstElementChild!.replaceWith(logo(agent.provider, logos));
    }
    const [, name, badge, doing, on] = row.button.children as unknown as HTMLElement[];
    const parts = nameAndModel(agent);
    if (name!.textContent !== parts.map((p) => p.textContent).join(' ') ||
        name!.firstElementChild?.classList.contains('golden-name') !== (agent.golden === true)) name!.replaceChildren(parts[0], ' ', parts[1]);
    const home = STATES[state].group === 'home';
    setText(badge!, home ? '' : STATES[state].label);
    setHidden(badge!, home);
    setAttr(badge!, 'data-group', STATES[state].group);
    const line = home ? titleOf(agent) : taskLine(agent, state);
    // The badge already names the state.
    setText(doing!, line === STATES[state].label ? '' : line);
    setHidden(doing!, !doing!.textContent);
    const branch = otherBranch(agent, main);
    if (on!.title !== branch) {
      on!.title = branch;
      on!.replaceChildren(...(branch ? [branchMark(branch)] : []));
    }
    setHidden(on!, !branch);
    setAttr(row.button, 'aria-current', String(agent.id === selected));
    const sub = depth > 0 && !home;
    if (row.li.classList.contains('sub') !== sub) row.li.classList.toggle('sub', sub);
    (home ? away : present).push(row.li);
  }
  sync(byId('list'), present);
  const group = byId('away');
  sync(group.querySelector('ul')!, away);
  setHidden(group, !away.length);
  setText(group.querySelector('summary span')!, `At home · ${away.length}`);
  setHidden(byId('no-agents'), agents.length > 0);
  const ids = new Set(agents.map((v) => v.agent.id));
  for (const id of agentRows.keys()) if (!ids.has(id)) agentRows.delete(id);
}

const TOOLS: Record<SnapshotAgent['tool'], string> = {
  'claude-code': 'Claude Code', codex: 'Codex', 'gemini-cli': 'Gemini CLI', antigravity: 'Antigravity', opencode: 'OpenCode', cursor: 'Cursor', other: '',
};

function duration(ms: number): string {
  const minutes = Math.floor(ms / 60_000);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}

let detailsMark = '';

export function renderDetails(selected: Visible | undefined, agents: Visible[], logos: string[]): void {
  const card = byId('details');
  setHidden(card, !selected);
  if (!selected) return;
  const { agent, state } = selected;
  const mark = JSON.stringify([agent.provider, logos]);
  if (mark !== detailsMark) {
    detailsMark = mark;
    card.querySelector('.slot')!.replaceChildren(logo(agent.provider, logos));
  }
  const heading = card.querySelector('h2')!;
  setText(heading, agent.name);
  heading.classList.toggle('golden-name', agent.golden === true);
  const badge = card.querySelector('.state')!;
  setText(badge, STATES[state].label);
  setAttr(badge, 'data-group', STATES[state].group);
  const task = card.querySelector<HTMLElement>('.task')!;
  setText(task, titleOf(agent));
  setHidden(task, !task.textContent);
  const activity = card.querySelector<HTMLElement>('.activity')!;
  // Hooks often repeat the state as the activity; once is enough.
  setText(activity, state === 'home' || agent.activity === STATES[state].label ? '' : agent.activity);
  setHidden(activity, !activity.textContent);
  const team = teamOf(agent);
  const busy = STATES[state].group === 'working' && agent.busy_since ? Date.now() - Date.parse(agent.busy_since) : 0;
  const fields: Record<string, string> = {
    branch: agent.branch ? shortBranch(agent.branch, 32) : '',
    model: modelName(agent.model),
    tool: TOOLS[agent.tool],
    role: agent.role === 'lead' ? 'Lead' : 'Subagent',
    // A parent that has left has only its id, which says nothing: leave the row out.
    parent: agents.find((v) => v.agent.id === agent.parent_id)?.agent.name ?? '',
    team: team === MAIN_TEAM ? '' : team,
    busy: busy >= 60_000 ? duration(busy) : '',
    updated: relativeTime(agent.updated_at),
  };
  for (const row of card.querySelectorAll<HTMLElement>('[data-field]')) {
    const value = fields[row.dataset.field!]!;
    setText(row.lastElementChild!, value);
    setHidden(row, !value);
    if (row.dataset.field === 'branch') setAttr(row.lastElementChild!, 'title', agent.branch ?? '');
  }
  setHidden(byId('report'), agent.role !== 'lead');
}

const docRows = new Map<string, HTMLLIElement>();

/** The documents of the agent in the details card. */
export function renderDocuments(
  documents: readonly OfficeDocument[], unread: (d: OfficeDocument) => boolean, open: (id: string) => void,
): void {
  const section = byId('docs');
  setHidden(section, !documents.length);
  sync(section.querySelector('ul')!, documents.map((d) => {
    let li = docRows.get(d.id);
    if (!li) {
      li = el('li');
      const button = el('button');
      button.type = 'button';
      button.append(icon(d.kind === 'md' ? 'book' : 'file'), el('span'), el('i', 'dot'));
      li.append(button);
      docRows.set(d.id, li);
    }
    const button = li.firstElementChild as HTMLButtonElement;
    button.onclick = () => open(d.id);
    button.title = d.path;
    setText(button.querySelector('span')!, d.title);
    setHidden(button.querySelector<HTMLElement>('.dot')!, !unread(d));
    setAttr(button, 'aria-label', `${d.title}${unread(d) ? ', unread' : ''}`);
    return li;
  }));
}

export function renderServer(server: LocalServer | undefined, agents: Visible[]): void {
  const card = byId('server');
  setHidden(card, !server);
  if (!server) return;
  const address = import.meta.env.DEMO ? 'Simulated server' : `http://localhost:${server.port}`;
  setText(card.querySelector('h2')!, server.name);
  setText(byId('server-address'), address);
  if (import.meta.env.DEMO) byId('server-open').hidden = true;
  else setAttr(byId('server-open'), 'href', address);
  const since = new Date(server.started_at);
  const fields: Record<string, string> = {
    port: String(server.port),
    since: Number.isNaN(since.getTime())
      ? '' : `${since.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${duration(Date.now() - since.getTime())}`,
    // The tag of the agent, if it is certain and still known.
    agent: agents.find((v) => v.agent.id === server.agent_id)?.agent.name ?? '',
  };
  for (const row of card.querySelectorAll<HTMLElement>('[data-field]')) {
    const value = fields[row.dataset.field!]!;
    setText(row.lastElementChild!, value);
    setHidden(row, !value);
  }
}

function hintLine(node: HTMLElement, before: string, code: string): void {
  if (node.textContent === before + code) return;
  node.replaceChildren(before, el('code', '', code));
}

export function renderHint(project: ProjectInfo | undefined, empty: boolean): void {
  const hint = byId('hint');
  setHidden(hint, !!project && !empty);
  if (hint.hidden) return;
  const [title, how] = hint.children as unknown as HTMLElement[];
  setText(title!, project ? 'It is quiet in here.' : 'No projects yet.');
  hintLine(how!, project ? 'Connect your agents with ' : 'Add a project folder with ',
    project ? 'agent-office setup' : 'agent-office add <folder>');
  hint.title = project ? `Or write status files to ${project.path}/.agent-office/agents/` : '';
}
