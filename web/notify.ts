// Desktop notification and chime when an agent starts to need the user (docs/extras.md 17).
import { STATES, type AgentState } from '../src/shared/states.ts';

export interface Watched {
  project: string;
  projectName: string;
  id: string;
  name: string;
  title: string;
  state: AgentState;
  updated_at: string;
}

export interface Alert extends Watched {
  /** The same in every tab for the same waiting period. */
  key: string;
}

/**
 * Returns who has started to wait or fail since the last call. The first call only takes note, and
 * nobody is returned twice before having stopped waiting.
 */
export function createWaitingWatch(): (agents: readonly Watched[]) => Alert[] {
  let waiting: Set<string> | null = null;
  return (agents) => {
    const before = waiting;
    waiting = new Set();
    const started: Alert[] = [];
    for (const agent of agents) {
      if (STATES[agent.state].group !== 'waiting') continue;
      const id = `${agent.project}/${agent.id}`;
      waiting.add(id);
      if (before && !before.has(id)) started.push({ ...agent, key: `${id}/${agent.updated_at}` });
    }
    return started;
  };
}

export function messageOf(alerts: readonly Alert[]): { title: string; body: string } {
  const line = (a: Alert): string => [a.name, a.title, a.projectName].filter(Boolean).join(' · ');
  const [first] = alerts;
  if (alerts.length === 1) {
    return { title: `${first!.name} ${first!.state === 'error' ? 'has failed' : 'is waiting for you'}`, body: [first!.title, first!.projectName].filter(Boolean).join(' · ') };
  }
  return { title: `${alerts.length} agents need you`, body: alerts.map(line).join('\n') };
}

const CLAIMS_KEY = 'agent-office.notified';
const KEPT = 50;

/** Takes the keys no other tab has taken yet, and returns them. */
export function claim(keys: readonly string[], store: Pick<Storage, 'getItem' | 'setItem'>): string[] {
  let taken: string[] = [];
  try {
    const stored: unknown = JSON.parse(store.getItem(CLAIMS_KEY) ?? '[]');
    if (Array.isArray(stored)) taken = stored.filter((k): k is string => typeof k === 'string');
  } catch {
    // Damaged: start again.
  }
  const fresh = keys.filter((k) => !taken.includes(k));
  if (fresh.length) store.setItem(CLAIMS_KEY, JSON.stringify([...taken, ...fresh].slice(-KEPT)));
  return fresh;
}

/** A tab the user is looking at claims first; the others give it this long. */
const WAIT_MS = 500;

async function claimAcrossTabs(keys: string[]): Promise<string[]> {
  try {
    const take = (): string[] => claim(keys, localStorage);
    return navigator.locks ? await navigator.locks.request(CLAIMS_KEY, take) : take();
  } catch {
    // Private window: this tab cannot know about others.
    return keys;
  }
}

let audio: AudioContext | undefined;

/** Browsers allow sound only after a user gesture: call this from the click or key handler. */
export function unlockChime(): void {
  try {
    audio ??= new AudioContext();
    if (audio.state === 'suspended') void audio.resume();
  } catch {
    // No audio here.
  }
}

/** Two soft rising notes. */
function chime(): void {
  if (audio?.state !== 'running') return;
  for (const [i, hz] of [660, 880].entries()) {
    const at = audio.currentTime + i * 0.14;
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    tone.frequency.value = hz;
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(0.12, at + 0.02);
    volume.gain.exponentialRampToValueAtTime(0.001, at + 0.5);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.5);
  }
}

/** Why the switch cannot be on, or '' once the browser allows notifications. Asks if it still may. */
export async function askPermission(): Promise<string> {
  if (typeof Notification === 'undefined') return 'This browser cannot show notifications here.';
  const answer = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
  if (answer === 'granted') return '';
  return 'The browser does not allow notifications. Allow them for this page in the browser’s site settings, then turn this on again.';
}

export interface NotifierOptions {
  wanted: () => { notify?: boolean; sound?: boolean };
  /** The project on screen. */
  current: () => string;
  open: (project: string, agent: string) => void;
}

export function createNotifier(options: NotifierOptions): (agents: readonly Watched[]) => void {
  const watch = createWaitingWatch();
  return (agents) => {
    const alerts = watch(agents);
    if (!alerts.length) return;
    const looking = document.visibilityState === 'visible' && document.hasFocus();
    const seen = looking ? alerts.filter((a) => a.project === options.current()) : [];
    if (seen.length) void claimAcrossTabs(seen.map((a) => a.key));
    const rest = alerts.filter((a) => !seen.includes(a));
    const { notify, sound } = options.wanted();
    if (!rest.length || (!notify && !sound)) return;
    setTimeout(async () => {
      const mine = await claimAcrossTabs(rest.map((a) => a.key));
      const due = rest.filter((a) => mine.includes(a.key));
      if (!due.length) return;
      if (sound) chime();
      if (notify) show(due, options.open);
    }, WAIT_MS);
  };
}

function show(alerts: Alert[], open: NotifierOptions['open']): void {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  const { title, body } = messageOf(alerts);
  try {
    const notification = new Notification(title, { body, tag: alerts[0]!.key });
    notification.onclick = () => {
      window.focus();
      open(alerts[0]!.project, alerts[0]!.id);
      notification.close();
    };
  } catch {
    // Some mobile browsers only allow this from a service worker.
  }
}
