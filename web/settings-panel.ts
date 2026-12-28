// The settings popover: shows what is in effect, stores only what the owner chose.
import type { SceneStats } from './scene/types.ts';
import type { Settings } from './settings.ts';
import { byId } from './ui.ts';

export function setupSettings(
  read: () => Settings, stats: () => SceneStats | null, change: (next: Settings) => void,
): { readonly open: boolean } {
  const panel = byId('settings');
  const opener = byId('settings-open');
  const inputs = [...panel.querySelectorAll('input')];

  /** An unset switch shows what the quality level makes of it. */
  const refresh = (): void => {
    const chosen = read();
    const effects = stats()?.effects;
    for (const input of inputs) {
      const name = input.name as keyof Settings;
      const value = chosen[name] ?? (name === 'quality' ? 'auto' : name === 'critters' ? true : effects?.[name]);
      input.checked = input.type === 'radio' ? input.value === value : value === true;
    }
  };

  for (const input of inputs) {
    input.onchange = () => {
      change({ ...read(), [input.name]: input.type === 'radio' ? input.value : input.checked });
      refresh();
    };
  }
  byId('settings-reset').onclick = () => {
    change({});
    refresh();
  };
  let open = false;
  panel.addEventListener('toggle', (e) => {
    open = (e as ToggleEvent).newState === 'open';
    opener.setAttribute('aria-expanded', String(open));
    if (open) {
      refresh();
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
