// The settings popover: shows what is in effect, stores only what the owner chose.
import { demoFetch } from './connection.ts';
import { systemReduces } from './motion.ts';
import { askPermission, unlockChime } from './notify.ts';
import type { SceneStats } from './scene/types.ts';
import type { Settings } from './settings.ts';
import { byId } from './ui.ts';

interface ServerSettings {
  openWithT3: boolean;
  checkUpdates: boolean;
}

const SERVER_KEYS = ['openWithT3', 'checkUpdates'] as const;
type ServerKey = (typeof SERVER_KEYS)[number];

async function requestServerSettings(
  method: 'GET' | 'PUT',
  patch?: Partial<ServerSettings>,
): Promise<ServerSettings> {
  const response = await (import.meta.env.DEMO ? demoFetch! : fetch)('/api/settings', method === 'PUT'
    ? { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) }
    : { method });
  if (!response.ok) throw new Error(String(response.status));
  const data = (await response.json()) as { openWithT3?: unknown; checkUpdates?: unknown };
  if (typeof data.openWithT3 !== 'boolean' || typeof data.checkUpdates !== 'boolean') {
    throw new Error('invalid settings');
  }
  return { openWithT3: data.openWithT3, checkUpdates: data.checkUpdates };
}

/** What an unset control shows; the others follow the quality level. */
const DEFAULTS: Partial<Record<keyof Settings, string | boolean>> = { quality: 'auto', critters: true, surprises: true, animations: 'system', notify: false, sound: false };
const NOTIFY_HELP = 'A desktop notification when an agent waits for you or fails.';

export function setupSettings(
  read: () => Settings, stats: () => SceneStats | null, change: (next: Settings) => void,
): { readonly open: boolean } {
  const panel = byId('settings');
  const opener = byId('settings-open');
  const serverInputs = new Map<ServerKey, HTMLInputElement>();
  for (const key of SERVER_KEYS) {
    const input = panel.querySelector<HTMLInputElement>(`input[name="${key}"]`);
    if (input) serverInputs.set(key, input);
  }
  const serverSet = new Set(serverInputs.values());
  const inputs = [...panel.querySelectorAll('input')].filter((input) => !serverSet.has(input));

  /** An unset switch shows what the quality level makes of it. */
  const refresh = (): void => {
    const chosen = read();
    const effects = stats()?.effects;
    for (const input of inputs) {
      const name = input.name as keyof Settings;
      const value = chosen[name] ?? (name in DEFAULTS ? DEFAULTS[name] : effects?.[name as keyof typeof effects]);
      input.checked = input.type === 'radio' ? input.value === value : value === true;
    }
    byId('help-animations').textContent = systemReduces() && chosen.animations !== 'always'
      ? 'Your system asks for reduced motion, so agents jump to their places instead of walking. Choose Always on to see them walk.'
      : 'Follow the system holds agents still when your system asks for reduced motion.';
  };

  let serverState: ServerSettings = { openWithT3: true, checkUpdates: true };
  let serverRequest = 0;

  const setServerDisabled = (disabled: boolean): void => {
    for (const input of serverInputs.values()) input.disabled = disabled;
  };
  const applyServerState = (state: ServerSettings): void => {
    for (const [key, input] of serverInputs) input.checked = state[key];
  };

  // Unlike the graphics switches, these belong to the server config.
  const syncServer = async (): Promise<void> => {
    if (!serverInputs.size) return;
    const id = ++serverRequest;
    setServerDisabled(true);
    try {
      const value = await requestServerSettings('GET');
      if (id !== serverRequest) return;
      serverState = value;
      applyServerState(value);
      setServerDisabled(false);
    } catch {
      if (id !== serverRequest) return;
      applyServerState(serverState);
    }
  };

  const updateServer = async (patch: Partial<ServerSettings>): Promise<void> => {
    if (!serverInputs.size) return;
    const id = ++serverRequest;
    setServerDisabled(true);
    try {
      const saved = await requestServerSettings('PUT', patch);
      if (id !== serverRequest) return;
      serverState = saved;
      applyServerState(saved);
    } catch {
      if (id !== serverRequest) return;
      applyServerState(serverState);
    } finally {
      if (id === serverRequest) setServerDisabled(false);
    }
  };

  for (const input of inputs) {
    input.onchange = () => {
      const value = input.type === 'radio' ? input.value : input.checked;
      if (input.name === 'sound' && input.checked) unlockChime();
      if (input.name === 'notify') {
        const help = byId('help-notify');
        help.textContent = NOTIFY_HELP;
        // The browser is only asked now, at the click that wants it.
        if (input.checked) {
          void askPermission().then((refused) => {
            if (refused) help.textContent = refused;
            change({ ...read(), notify: !refused });
            refresh();
          });
          return;
        }
      }
      change({ ...read(), [input.name]: value });
      refresh();
    };
  }
  for (const [key, input] of serverInputs) {
    input.checked = serverState[key];
    input.disabled = true;
    input.onchange = () => void updateServer({ [key]: input.checked });
  }
  byId('settings-reset').onclick = () => {
    change({});
    refresh();
    const anyEnabled = [...serverInputs.values()].some((input) => !input.disabled);
    if (anyEnabled && (!serverState.openWithT3 || !serverState.checkUpdates)) {
      void updateServer({ openWithT3: true, checkUpdates: true });
    }
  };
  let open = false;
  panel.addEventListener('toggle', (e) => {
    open = (e as ToggleEvent).newState === 'open';
    opener.setAttribute('aria-expanded', String(open));
    if (open) {
      refresh();
      void syncServer();
      inputs.find((i) => i.checked)?.focus();
    }
  });
  opener.setAttribute('aria-expanded', 'false');
  return {
    get open() {
      return panel.matches(':popover-open');
    },
  };
}
