// The two drawers: each has a pull tab (click, drag, keyboard); the right one also has sections.
import { byId } from './ui.ts';

export type Side = 'left' | 'right';
export type Section = 'projects' | 'logbook' | 'agents' | 'tasks' | 'trophies';

// Tasks have no tab: they sit under the agents.
const TABS: readonly Section[] = ['agents', 'trophies'];
const TAB_KEY = 'agent-office.tab';
const OPEN_KEY: Record<Side, string> = { left: 'agent-office.left', right: 'agent-office.panel' };
/** A shorter drag does not move a drawer for good. */
const DRAG_PX = 40;
/** Below this width only one drawer is open at a time. */
const ONE_AT_A_TIME = 800;

const remember = (key: string, value: string): void => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private window: not remembered.
  }
};
const recall = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

export interface Drawer {
  readonly open: boolean;
  set(open: boolean, keep?: boolean): void;
  holdsFocus(): boolean;
  /** Shows a section of the right drawer; the left one has both of its own in view. */
  show(section: Section): void;
  alert(waiting: boolean): void;
}

const drawers: Partial<Record<Side, Drawer>> = {};

/** Opens a drawer at a section, for the office scene (such as the book on the lead's desk). */
export function openDrawer(side: Side, section?: Section): void {
  if (section) drawers[side]?.show(section);
  drawers[side]?.set(true);
}

/** `changed` runs when the drawer opens or closes, and when another section comes into view. */
export function createDrawer(side: Side, changed: (open: boolean) => void): Drawer {
  const root = byId(side);
  const body = byId(`${side}-body`);
  const pull = root.querySelector<HTMLButtonElement>('.pull')!;
  const dot = pull.querySelector<HTMLElement>('.dot')!;
  /** Towards the edge the drawer hides behind. */
  const sign = side === 'left' ? -1 : 1;
  const name = side === 'left' ? 'projects and logbook' : 'agents, tasks and trophies';
  let open = false;
  let alerted = false;

  const label = (): void => pull.setAttribute(
    'aria-label',
    `${open ? 'Close' : 'Open'} ${name}${alerted ? `, somebody is waiting for you${side === 'left' ? ' in another project' : ''}` : ''}`,
  );

  const set = (next: boolean, keep = true): void => {
    if (next && innerWidth < ONE_AT_A_TIME) drawers[side === 'left' ? 'right' : 'left']?.set(false, false);
    open = next;
    if (!open && body.contains(document.activeElement)) pull.focus();
    body.inert = !open;
    root.classList.toggle('open', open);
    document.body.classList.toggle(`${side}-open`, open);
    pull.setAttribute('aria-expanded', String(open));
    label();
    if (keep) remember(OPEN_KEY[side], open ? '1' : '0');
    changed(open);
  };

  const tabs = side === 'right' ? TABS.map((s) => byId(`tab-${s}`)) : [];
  const show = (section: Section): void => {
    if (section === 'tasks') section = 'agents';
    if (!tabs.length || !TABS.includes(section)) return;
    TABS.forEach((s, i) => {
      tabs[i]!.setAttribute('aria-selected', String(s === section));
      tabs[i]!.tabIndex = s === section ? 0 : -1;
      byId(`pane-${s}`).hidden = s !== section;
    });
    remember(TAB_KEY, section);
  };
  tabs.forEach((tab, i) => {
    tab.onclick = () => show(TABS[i]!);
    tab.onkeydown = (e) => {
      const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
      if (!step) return;
      e.preventDefault();
      const to = tabs[(i + step + tabs.length) % tabs.length]!;
      to.focus();
      to.click();
    };
  });

  let drag: { from: number; moved: number } | null = null;
  let dragged = false;
  pull.onpointerdown = (e) => {
    if (e.button !== 0) return;
    drag = { from: e.clientX, moved: 0 };
    dragged = false;
    pull.setPointerCapture(e.pointerId);
  };
  pull.onpointermove = (e) => {
    if (!drag) return;
    drag.moved = e.clientX - drag.from;
    if (Math.abs(drag.moved) > 4) dragged = true;
    if (!dragged) return;
    const width = root.offsetWidth;
    root.classList.add('dragging');
    root.style.translate = `${sign * Math.max(0, Math.min(width, (open ? 0 : width) + sign * drag.moved))}px 0`;
  };
  const drop = (): void => {
    if (!drag) return;
    const towardsEdge = sign * drag.moved;
    drag = null;
    root.classList.remove('dragging');
    root.style.translate = '';
    if (dragged && Math.abs(towardsEdge) > DRAG_PX && open !== towardsEdge < 0) set(towardsEdge < 0);
  };
  pull.onpointerup = drop;
  pull.onpointercancel = drop;
  // `detail` is 0 for the keyboard; the click that ends a drag is not a toggle.
  pull.onclick = (e) => {
    if (!e.detail || !dragged) set(!open);
  };

  const drawer: Drawer = {
    get open() {
      return open;
    },
    set,
    show,
    holdsFocus: () => root.contains(document.activeElement),
    alert(waiting) {
      if (waiting === alerted) return;
      alerted = waiting;
      dot.hidden = !waiting;
      label();
    },
  };
  drawers[side] = drawer;
  // A window that becomes narrow keeps only the right drawer.
  if (side === 'left') {
    addEventListener('resize', () => {
      if (open && drawers.right?.open && innerWidth < ONE_AT_A_TIME) set(false, false);
    });
  }
  show(TABS.find((s) => s === recall(TAB_KEY)) ?? 'agents');
  label();
  // Deferred, so that `changed` may use what `createDrawer` returns.
  queueMicrotask(() => set(recall(OPEN_KEY[side]) === '1', false));
  return drawer;
}
