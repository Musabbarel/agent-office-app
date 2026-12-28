// "New office": has the server replace the present office with another random one, asked about in place.
import { byId, setHidden, setText } from './ui.ts';

const GIVE_UP_MS = 15_000;

export interface Current {
  project: string;
  /** Seed of the office on screen; undefined while the project has none. */
  seed: number | undefined;
  online: boolean;
}

export function setupNewOffice(current: () => Current, send: (project: string) => void): { update(): void; cancel(): boolean } {
  const button = byId<HTMLButtonElement>('new-office');
  const box = byId('new-office-box');
  const text = byId('new-office-text');
  const choices = byId('new-office-choices');
  /** Project the owner is being asked about, or told of a failure. */
  let asking = '';
  let failed = '';
  let pending: { project: string; seed: number; timer: ReturnType<typeof setTimeout> } | null = null;

  const update = (): void => {
    const { project, seed, online } = current();
    // A different seed is the new office; growth keeps the seed.
    if (pending?.project === project && seed !== undefined && seed !== pending.seed) {
      clearTimeout(pending.timer);
      pending = null;
    }
    if (asking && (asking !== project || seed === undefined || !online)) asking = '';
    const busy = pending?.project === project;
    button.disabled = !online || seed === undefined || !!pending;
    button.setAttribute('aria-busy', String(busy));
    setHidden(box, !asking && !busy && failed !== project);
    setHidden(choices, !asking);
    setText(text, asking ? 'Replace this office?' : busy ? 'Building a new office…' : failed === project ? 'No new office arrived. Try again.' : '');
  };

  button.onclick = () => {
    asking = current().project;
    failed = '';
    update();
    // The safe answer has the focus.
    byId('new-office-no').focus();
  };
  const cancel = (): boolean => {
    if (!asking) return false;
    asking = '';
    update();
    button.focus();
    return true;
  };
  byId('new-office-no').onclick = cancel;
  byId('new-office-yes').onclick = () => {
    const { project, seed, online } = current();
    asking = '';
    if (online && seed !== undefined) {
      const timer = setTimeout(() => {
        failed = project;
        pending = null;
        update();
      }, GIVE_UP_MS);
      pending = { project, seed, timer };
      send(project);
    }
    update();
  };
  return { update, cancel };
}
