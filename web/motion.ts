// Whether the office may move: the system's wish for reduced motion, unless the owner overrides it here.
const query = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const listeners = new Set<() => void>();
let always = false;

/** What the system asks for, whatever the owner chose. */
export const systemReduces = (): boolean => query?.matches ?? false;

/** The one decision everything that moves follows. */
export const reducedMotion = (): boolean => !always && systemReduces();

function tell(): void {
  // For the style sheet, which cannot read the setting.
  globalThis.document?.documentElement.classList.toggle('animate', always);
  for (const listener of listeners) listener();
}

export function setAnimations(mode: 'system' | 'always' | undefined): void {
  if (always === (mode === 'always')) return;
  always = mode === 'always';
  tell();
}

/** Returns the way to stop listening. */
export function onMotionChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

query?.addEventListener('change', tell);
