// Quiet office sound, synthesised (docs/extras.md 8). No samples. Off by default, apart from the
// voice mute.

const KEY = 'agent-office.ambience';

export function loadAmbience(): boolean {
  try {
    return localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

export function saveAmbience(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // Private window: not remembered.
  }
}

export interface AmbienceState {
  /** Agents in state coding or writing. */
  typing: number;
  /** 0..1. */
  rain: number;
}

export interface SoundEvent {
  kind: 'key' | 'glass';
  at: number;
  /** Peak. */
  gain: number;
  hz: number;
  /** -1 left .. 1 right. */
  pan: number;
}

/** A glass is set down about this often. */
const GLASS_EVERY = 75;

/**
 * The sounds that start in [from, from + span): keys come in short bursts, more often with more
 * typists (but far less than in step with them), a glass now and then.
 */
export function eventsFor(typing: number, from: number, span: number, random: () => number = Math.random): SoundEvent[] {
  const events: SoundEvent[] = [];
  const typists = Math.min(12, Math.max(0, typing));
  if (random() < 0.3 * Math.sqrt(typists) * span) {
    let at = from + random() * span;
    const pan = random() * 1.4 - 0.7;
    const gain = 0.014 + 0.014 * random();
    const hz = 1700 + 1500 * random();
    for (let n = 3 + Math.floor(random() * 8); n > 0; n--) {
      events.push({ kind: 'key', at, gain: gain * (0.6 + 0.4 * random()), hz: hz * (0.9 + 0.2 * random()), pan });
      at += 0.07 + 0.14 * random();
    }
  }
  if (random() < span / GLASS_EVERY) {
    events.push({ kind: 'glass', at: from + random() * span, gain: 0.012, hz: 2100 + 500 * random(), pan: random() * 1.6 - 0.8 });
  }
  return events;
}

/** Noise whose end meets its start, so looping it does not click. `smooth` 0 is white. */
export function loopNoise(length: number, smooth: number, random: () => number = Math.random): Float32Array<ArrayBuffer> {
  const data = new Float32Array(length);
  let last = 0;
  let peak = 0;
  for (let i = 0; i < length; i++) {
    last = last * smooth + (random() * 2 - 1) * (1 - smooth);
    data[i] = last;
  }
  const step = data[length - 1]! - data[0]!;
  for (let i = 0; i < length; i++) {
    data[i]! -= (step * i) / (length - 1);
    peak = Math.max(peak, Math.abs(data[i]!));
  }
  for (let i = 0; i < length; i++) data[i]! /= peak || 1;
  return data;
}

const FADE = 0.8;

/** The sound graph in any audio context, so it can also be rendered offline. */
export function buildAmbience(context: BaseAudioContext): {
  master: GainNode;
  setRain: (amount: number) => void;
  play: (event: SoundEvent) => void;
} {
  const master = context.createGain();
  master.gain.value = 0;
  master.connect(context.destination);

  const buffer = (seconds: number, smooth: number): AudioBuffer => {
    const out = context.createBuffer(1, Math.round(seconds * context.sampleRate), context.sampleRate);
    out.copyToChannel(loopNoise(out.length, smooth), 0);
    return out;
  };
  const loop = (seconds: number, smooth: number, type: BiquadFilterType, hz: number, to: AudioNode): void => {
    const source = context.createBufferSource();
    const filter = context.createBiquadFilter();
    source.buffer = buffer(seconds, smooth);
    source.loop = true;
    filter.type = type;
    filter.frequency.value = hz;
    source.connect(filter).connect(to);
    source.start();
  };
  const level = (value: number): GainNode => {
    const gain = context.createGain();
    gain.gain.value = value;
    gain.connect(master);
    return gain;
  };
  // Two loops of unrelated lengths never repeat together.
  const room = level(0.009);
  loop(7.3, 0.98, 'lowpass', 220, room);
  loop(11.9, 0.98, 'lowpass', 140, room);
  const rain = level(0);
  loop(5.9, 0, 'highpass', 900, rain);
  loop(8.7, 0.7, 'lowpass', 2600, rain);

  const click = buffer(0.03, 0);

  const tone = (source: AudioScheduledSourceNode, via: AudioNode, at: number, gain: number, seconds: number, pan: number): void => {
    const volume = context.createGain();
    const place = context.createStereoPanner();
    volume.gain.setValueAtTime(0, at);
    volume.gain.linearRampToValueAtTime(gain, at + 0.002);
    volume.gain.exponentialRampToValueAtTime(gain / 1000, at + seconds);
    place.pan.value = pan;
    via.connect(volume).connect(place).connect(master);
    source.start(at);
    source.stop(at + seconds);
  };

  return {
    master,
    setRain(amount) {
      rain.gain.setTargetAtTime(0.012 * Math.min(1, Math.max(0, amount)), context.currentTime, 1.5);
    },
    play({ kind, at, gain, hz, pan }) {
      if (kind === 'key') {
        const source = context.createBufferSource();
        const filter = context.createBiquadFilter();
        source.buffer = click;
        filter.type = 'bandpass';
        filter.frequency.value = hz;
        filter.Q.value = 1.2;
        source.connect(filter);
        // The band keeps only part of the noise: make up for it.
        tone(source, filter, at, gain * 2, 0.025, pan);
        return;
      }
      // Two partials of thin glass, touched twice.
      for (const [delay, strength] of [[0, 1], [0.09, 0.45]] as const) {
        for (const [ratio, part, seconds] of [[1, 1, 0.45], [1.59, 0.5, 0.25]] as const) {
          const source = context.createOscillator();
          source.frequency.value = hz * ratio;
          tone(source, source, at + delay, gain * strength * part, seconds, pan);
        }
      }
    },
  };
}

export function createAmbience(): {
  set: (state: AmbienceState) => void;
  /** Call from a click or key handler: browsers allow sound only after a user gesture. */
  start: () => void;
  stop: () => void;
  dispose: () => void;
} {
  let context: AudioContext | undefined;
  let sound: ReturnType<typeof buildAmbience> | undefined;
  let state: AmbienceState = { typing: 0, rain: 0 };
  let on = false;
  let timer: ReturnType<typeof setInterval> | undefined;
  let sleep: ReturnType<typeof setTimeout> | undefined;
  /** Until when events are planned. */
  let planned = 0;

  const tick = (): void => {
    if (!context || !sound || context.state !== 'running') return;
    planned = Math.max(planned, context.currentTime + 0.05);
    while (planned < context.currentTime + 0.6) {
      for (const event of eventsFor(state.typing, planned, 0.5)) sound.play(event);
      planned += 0.5;
    }
  };

  const fade = (to: number, seconds: number): void => {
    if (!context || !sound) return;
    const { gain } = sound.master;
    gain.cancelScheduledValues(context.currentTime);
    gain.setValueAtTime(gain.value, context.currentTime);
    gain.linearRampToValueAtTime(to, context.currentTime + seconds);
  };

  /** Audible when switched on and the tab shows; otherwise the context sleeps after a fade. */
  const follow = (): void => {
    if (!context) return;
    clearTimeout(sleep);
    clearInterval(timer);
    if (on && !document.hidden) {
      void context.resume().then(() => fade(1, FADE));
      timer = setInterval(tick, 250);
    } else {
      fade(0, 0.3);
      sleep = setTimeout(() => void context?.suspend(), 400);
    }
  };

  return {
    set(next) {
      if (next.rain !== state.rain) sound?.setRain(next.rain);
      state = { ...next };
    },
    start() {
      try {
        if (!context) {
          context = new AudioContext();
          sound = buildAmbience(context);
          sound.setRain(state.rain);
          document.addEventListener('visibilitychange', follow);
        }
        on = true;
        follow();
      } catch {
        // No audio here.
      }
    },
    stop() {
      on = false;
      follow();
    },
    dispose() {
      on = false;
      clearTimeout(sleep);
      clearInterval(timer);
      document.removeEventListener('visibilitychange', follow);
      void context?.close();
      context = sound = undefined;
    },
  };
}
