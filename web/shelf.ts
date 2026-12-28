// The contents of the task board and the trophy shelf.
import type { TaskBoard, Trophy } from '../src/shared/extras.ts';
import { icon } from './labels.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

/** Rebuilds `panel` only when its data changed, not on every tick. */
const shown = new WeakMap<HTMLElement, string>();
function changed(panel: HTMLElement, data: unknown): boolean {
  const key = JSON.stringify(data) ?? '';
  if (shown.get(panel) === key) return false;
  shown.set(panel, key);
  return true;
}

export function renderTasks(panel: HTMLElement, board: TaskBoard | undefined): void {
  if (!changed(panel, board ?? null)) return;
  // Without a task file there is no section at all.
  panel.parentElement!.hidden = !board;
  if (!board) return panel.replaceChildren();
  const list = el('ul', 'topics');
  for (const topic of board.topics) {
    const finished = topic.done === topic.total;
    const item = el('li', finished ? 'finished' : '');
    const title = el('span', 'title');
    if (topic.pinned) title.append(icon('pin'));
    else if (finished) title.append(icon('check'));
    title.append(topic.title);
    const bar = el('progress');
    bar.max = topic.total;
    bar.value = topic.done;
    bar.setAttribute('aria-label', topic.title);
    item.append(title, el('span', 'tally', `${topic.done}/${topic.total}`), bar);
    list.append(item);
  }
  panel.replaceChildren(
    el('p', 'file', `${board.done} of ${board.total} done · ${board.file}`), list,
  );
}

export function renderTrophies(panel: HTMLElement, trophies: Trophy[] = []): void {
  if (!changed(panel, trophies)) return;
  if (!trophies.length) {
    panel.replaceChildren(el('p', 'empty', 'No trophies yet. The first green test run earns one.'));
    return;
  }
  const list = el('ul', 'won');
  for (const trophy of [...trophies].sort((a, b) => Date.parse(b.at) - Date.parse(a.at))) {
    const item = el('li');
    const text = el('div', '', trophy.title);
    const when = el('time', '', new Date(trophy.at).toLocaleDateString('en', { day: 'numeric', month: 'long', year: 'numeric' }));
    when.dateTime = trophy.at;
    text.append(when);
    item.append(icon('trophy'), text);
    list.append(item);
  }
  panel.replaceChildren(list);
}
