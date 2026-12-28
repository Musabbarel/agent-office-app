import { describe, expect, it, vi } from 'vitest';
import { claim, createWaitingWatch, messageOf, type Watched } from '../web/notify.ts';
import { parseSettings } from '../web/settings.ts';

const agent = (id: string, state: Watched['state'], updated_at = '1'): Watched =>
  ({ project: 'p', projectName: 'Shop', id, name: id, title: 'Cart', state, updated_at });

describe('who needs the user', () => {
  it('takes note of who waits already, then reports each waiting period once', () => {
    const watch = createWaitingWatch();
    expect(watch([agent('a', 'waiting_for_user'), agent('b', 'coding')])).toEqual([]);
    expect(watch([agent('a', 'waiting_for_user'), agent('b', 'error'), agent('c', 'waiting_for_user')]).map((x) => x.id)).toEqual(['b', 'c']);
    expect(watch([agent('b', 'error', '2'), agent('c', 'waiting_for_user')])).toEqual([]);
    watch([agent('b', 'thinking')]);
    expect(watch([agent('b', 'waiting_for_user', '3')]).map((x) => x.key)).toEqual(['p/b/3']);
  });

  it('shows names, titles and projects, and combines several', () => {
    const watch = createWaitingWatch();
    watch([]);
    const two = watch([agent('a', 'waiting_for_user'), agent('b', 'error')]);
    expect(messageOf(two.slice(0, 1))).toEqual({ title: 'a is waiting for you', body: 'Cart · Shop' });
    expect(messageOf(two.slice(1))).toEqual({ title: 'b has failed', body: 'Cart · Shop' });
    expect(messageOf(two)).toEqual({ title: '2 agents need you', body: 'a · Cart · Shop\nb · Cart · Shop' });
  });

  it('gives each period to one tab only', () => {
    const data = new Map<string, string>();
    const store = { getItem: (k: string) => data.get(k) ?? null, setItem: (k: string, v: string) => void data.set(k, v) };
    expect(claim(['x', 'y'], store)).toEqual(['x', 'y']);
    expect(claim(['y', 'z'], store)).toEqual(['z']);
  });

  it('has both switches off unless chosen', () => {
    expect(parseSettings('{}')).toEqual({});
    expect(parseSettings('{"notify":true,"sound":1,"animations":"always"}')).toEqual({ notify: true, animations: 'always' });
    expect(parseSettings('{"animations":"never"}')).toEqual({});
  });
});

describe('animations', () => {
  it('follows the system unless always on, and tells at once', async () => {
    vi.resetModules();
    const listeners: (() => void)[] = [];
    const query = { matches: true, addEventListener: (_: string, l: () => void) => void listeners.push(l) };
    vi.stubGlobal('matchMedia', () => query);
    const { onMotionChange, reducedMotion, setAnimations } = await import('../web/motion.ts');
    const heard = vi.fn();
    onMotionChange(heard);
    expect(reducedMotion()).toBe(true);
    setAnimations('always');
    expect(reducedMotion()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(1);
    setAnimations('system');
    query.matches = false;
    listeners.forEach((l) => l());
    expect(reducedMotion()).toBe(false);
    expect(heard).toHaveBeenCalledTimes(3);
    vi.unstubAllGlobals();
  });
});
