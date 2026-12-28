// Update notice in the left drawer, plus one-shot reload when a reconnected server reports a new version.
import { byId, setAttr, setHidden, setText } from './ui.ts';

export const UPDATE_COMMAND = 'agent-office update';

const DISMISSED_KEY = 'agent-office.dismissed-update';
const RELOADED_KEY = 'agent-office.reloaded-version';
const COPIED_MS = 1500;

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export const releaseUrl = (version: string): string =>
  `https://github.com/Musabbarel/agent-office-app/releases/tag/v${encodeURIComponent(version)}`;

export const isUpdateVisible = (version: string | undefined, dismissed: string | null): boolean =>
  typeof version === 'string' && version.length > 0 && version !== dismissed;

/** Reloads once when the server version changes across a reconnect; guards against reload loops. */
export function createVersionReload(
  storage: StorageLike | null,
  reload: () => void,
): (version: string | undefined) => boolean {
  let seen: string | null = null;
  let triggered = false;
  return (version) => {
    if (!version || triggered) return false;
    if (seen === null) {
      seen = version;
      return false;
    }
    if (version === seen) return false;
    try {
      if (storage?.getItem(RELOADED_KEY) === version) {
        seen = version;
        return false;
      }
      storage?.setItem(RELOADED_KEY, version);
    } catch {
      // Private window: rely on the in-memory guard.
    }
    triggered = true;
    reload();
    return true;
  };
}

function readStorage(storage: StorageLike | null, key: string): string | null {
  try {
    return storage?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function writeStorage(storage: StorageLike | null, key: string, value: string): void {
  try {
    storage?.setItem(key, value);
  } catch {
    // Private window: not remembered across reloads.
  }
}

async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to the selection fallback.
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  area.remove();
  return ok;
}

export function setupUpdateNotice(): { show(version: string | undefined): void } {
  const box = byId('update-notice');
  const text = byId('update-text');
  const link = byId<HTMLAnchorElement>('update-link');
  const copy = byId<HTMLButtonElement>('update-copy');
  const dismiss = byId<HTMLButtonElement>('update-dismiss');
  const storage = typeof localStorage === 'undefined' ? null : localStorage;

  let current: string | undefined;
  let dismissed = readStorage(storage, DISMISSED_KEY);
  let resetTimer: number | undefined;

  const draw = (): void => {
    const visible = isUpdateVisible(current, dismissed);
    setHidden(box, !visible);
    if (!visible || !current) return;
    setText(text, `Version ${current} is out`);
    setAttr(link, 'href', releaseUrl(current));
  };

  dismiss.onclick = () => {
    if (!current) return;
    dismissed = current;
    writeStorage(storage, DISMISSED_KEY, current);
    draw();
  };

  copy.onclick = () => {
    void copyText(UPDATE_COMMAND).then((ok) => {
      if (!ok) return;
      clearTimeout(resetTimer);
      setText(copy, 'Copied');
      setAttr(copy, 'aria-label', 'Copied update command');
      resetTimer = window.setTimeout(() => {
        setText(copy, 'Copy');
        setAttr(copy, 'aria-label', 'Copy update command');
      }, COPIED_MS);
    });
  };

  return {
    show(version) {
      if (version === current) return;
      current = version;
      draw();
    },
  };
}
