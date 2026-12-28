import type { SnapshotAgent } from '../src/shared/protocol.ts';
import type { Provider } from '../src/shared/schema.ts';
import { STATES, type AgentState } from '../src/shared/states.ts';
import { modelName } from './format.ts';

const LETTER: Record<Provider, string> = { anthropic: 'A', openai: 'O', google: 'G', opencode: 'C', cursor: 'U' };

/** The user's own logo file if present, otherwise a lettered badge. */
export function logo(provider: Provider, files: readonly string[]): HTMLElement {
  const badge = () => {
    const span = document.createElement('span');
    span.className = `logo ${provider}`;
    span.textContent = LETTER[provider] ?? '?';
    return span;
  };
  const file = [`${provider}.svg`, `${provider}.png`].find((f) => files.includes(f));
  if (!file) return badge();
  const img = document.createElement('img');
  img.className = `logo ${provider}`;
  img.alt = provider;
  img.src = `${import.meta.env.BASE_URL}assets/logos/${file}`;
  img.onerror = () => img.replaceWith(badge());
  return img;
}

/** One stroke weight for all icons; the static ones in index.html use the same class. */
const PATHS = {
  close: 'm6 6 12 12M18 6 6 18',
  next: 'm7 10 5 5 5-5',
  sound: 'M5 9h3l5-4v14l-5-4H5zM16 9a4 4 0 0 1 0 6M18.500 6.500a8 8 0 0 1 0 11',
  muted: 'M5 9h3l5-4v14l-5-4H5zM16.500 9.500l5 5M21.500 9.500l-5 5',
  pin: 'M9 4h6l-1 6 3 3H7l3-3zM12 13v7',
  check: 'm5 12 5 5 9-10',
  trophy: 'M8 4h8v5a4 4 0 0 1-8 0zM8 6H5v1a3 3 0 0 0 3 3M16 6h3v1a3 3 0 0 1-3 3M12 13v4M8 20h8M10 17h4v3h-4z',
  server: 'M5 4h14v7H5zM5 13h14v7H5zM8 7.500h.01M8 16.500h.01',
  branch: 'M7 8v8M7 4a2 2 0 1 0 0 4 2 2 0 0 0 0-4M7 16a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 6a2 2 0 1 0 0 4 2 2 0 0 0 0-4M17 10c0 4-6 3-10 6',
  book: 'M6 4h12v16H6zM9 4v16M12 8h3',
  file: 'M6 3h8l4 4v14H6zM14 3v4h4',
  flame: 'M12 3c1 4 6 6 6 11a6 6 0 0 1-12 0c0-2 1-4 2-5 0 2 1 3 2 3 0-3 0-6 2-9z',
} as const;

export function icon(name: keyof typeof PATHS, className = 'i'): SVGSVGElement {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', className);
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', PATHS[name]);
  svg.append(path);
  return svg;
}

/** The task title, which not every agent has. Read loosely: an older server does not send it. */
export function titleOf(agent: SnapshotAgent): string {
  const { title } = agent as { title?: unknown };
  return typeof title === 'string' ? title.trim() : '';
}

/** Name in bold with the model behind it, quieter. */
export function nameAndModel(agent: SnapshotAgent): [HTMLElement, HTMLElement] {
  const name = document.createElement('b');
  name.classList.toggle('golden-name', agent.golden === true);
  name.textContent = `${agent.name}${agent.role === 'lead' ? ' · Lead' : ''}`;
  const model = document.createElement('span');
  model.className = 'model';
  model.textContent = modelName(agent.model) && `· ${modelName(agent.model)}`;
  return [name, model];
}

/** The branch to name outside the details card: only where it differs from the project's main checkout. */
export function otherBranch({ branch, worktree }: Pick<SnapshotAgent, 'branch' | 'worktree'>, main: string | undefined): string {
  return branch && (worktree || (main && branch !== main)) ? branch : '';
}

/** Long names lose their middle: both ends tell branches apart. */
export function shortBranch(name: string, max = 18): string {
  const letters = [...name];
  if (letters.length <= max) return name;
  return `${letters.slice(0, Math.ceil((max - 1) / 2)).join('')}…${letters.slice(-Math.floor((max - 1) / 2)).join('')}`;
}

export function branchMark(name: string): HTMLElement {
  const mark = document.createElement('span');
  mark.className = 'branch';
  mark.title = name;
  mark.append(icon('branch'), shortBranch(name));
  return mark;
}

/** The second line: the task's title, unless the agent needs the owner or has none. */
export function taskLine(agent: SnapshotAgent, state: AgentState): string {
  const activity = agent.activity || STATES[state].label;
  const { group } = STATES[state];
  return group === 'waiting' || group === 'hold' ? activity : titleOf(agent) || activity;
}

/**
 * Fills the label over an agent: logo, name and model, task below. Call it only when the content
 * changes. The scene owns `.selected`, `.compact`, `.gone` and the `--heat` property (0 to 1).
 */
export function fillLabel(
  element: HTMLElement, agent: SnapshotAgent, state: AgentState, flame: number, logos: readonly string[], branch = '',
): void {
  const text = document.createElement('span');
  text.className = 'text';
  const title = document.createElement('span');
  title.className = 'title';
  title.append(...nameAndModel(agent));
  if (flame) title.append(icon('flame', 'flame'));
  const doing = document.createElement('span');
  doing.className = 'doing';
  doing.textContent = taskLine(agent, state);
  const line = document.createElement('span');
  line.className = 'line';
  if (branch) line.append(branchMark(branch));
  line.append(doing);
  text.append(title, line);
  element.replaceChildren(logo(agent.provider, logos), text);
  element.classList.toggle('lead', agent.role === 'lead');
  element.classList.toggle('waiting', STATES[state].group === 'waiting');
}

/** The label over a running server rack: dark, unlike the agents'. Its element is a button. */
export function fillRackLabel(element: HTMLElement, name: string, port: number): void {
  const text = document.createElement('span');
  text.className = 'text';
  const title = document.createElement('b');
  title.textContent = name;
  const at = document.createElement('span');
  at.className = 'doing';
  at.textContent = `:${port}`;
  text.append(title, at);
  element.replaceChildren(icon('server'), text);
  element.setAttribute('aria-label', `Server ${name}, port ${port}`);
}

export interface Label {
  element: HTMLElement;
  /** Anchor in stage pixels: bottom centre of the label. */
  x: number;
  y: number;
  /** Lower goes first when space is contested. */
  priority: number;
  width: number;
  height: number;
}

/** Size of a label shrunk to its logo (see `.label.compact`). */
const COMPACT = 28;
/** Room for the pointer under a label. */
const GAP = 7;

/**
 * Greedy de-overlap: nudge a label upwards, and shrink it to its badge if that is not enough.
 * `blocked` are areas labels should keep off (left, top, right, bottom), such as the agents.
 * Returns where the labels lie.
 */
export function placeLabels(labels: Label[], zoomedOut: boolean, blocked: [number, number, number, number][] = []): [number, number, number, number][] {
  const placed = [...blocked];
  const free = (l: number, t: number, r: number, b: number) =>
    placed.every(([pl, pt, pr, pb]) => r <= pl || l >= pr || b <= pt || t >= pb);
  for (const label of labels.sort((a, b) => a.priority - b.priority || b.y - a.y)) {
    const { element, x, y } = label;
    if (!label.width) {
      element.classList.remove('compact');
      label.width = element.offsetWidth;
      label.height = element.offsetHeight;
    }
    // Far out, only selected and waiting agents keep their text.
    let compact = zoomedOut && label.priority > 1;
    let width = 0;
    let height = 0;
    let bottom: number | null = null;
    for (;;) {
      width = compact ? COMPACT : label.width;
      height = compact ? COMPACT : label.height;
      for (let step = 0; step < 3 && bottom === null; step++) {
        const candidate = y - step * (height + GAP);
        if (free(x - width / 2, candidate - height, x + width / 2, candidate)) bottom = candidate;
      }
      if (compact || bottom !== null) break;
      compact = true;
    }
    bottom ??= y;
    element.classList.toggle('compact', compact);
    placed.push([x - width / 2, bottom - height - GAP, x + width / 2, bottom]);
    element.style.transform = `translate(${Math.round(x - width / 2)}px, ${Math.round(bottom - height)}px)`;
  }
  return placed.slice(blocked.length);
}
