// Click sounds of the mascots and the cat, synthesised. No samples.
import type { CritterKind } from './critters.ts';

/** The mute setting of the speech bubble. */
const MUTE_KEY = 'agent-office.muted';

let context: AudioContext | undefined;

function muted(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Two quick rising notes. */
function blip(audio: BaseAudioContext): void {
  const at = audio.currentTime;
  const tone = audio.createOscillator();
  const volume = audio.createGain();
  tone.type = 'square';
  tone.frequency.setValueAtTime(587, at);
  tone.frequency.setValueAtTime(880, at + 0.07);
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(0.05, at + 0.008);
  volume.gain.setValueAtTime(0.05, at + 0.11);
  volume.gain.exponentialRampToValueAtTime(0.001, at + 0.2);
  tone.connect(volume).connect(audio.destination);
  tone.start(at);
  tone.stop(at + 0.2);
}

/** A low tone that flutters 25 times a second. */
function purr(audio: BaseAudioContext): void {
  const at = audio.currentTime;
  const seconds = 1.6;
  const tone = audio.createOscillator();
  const flutter = audio.createOscillator();
  const depth = audio.createGain();
  const soften = audio.createBiquadFilter();
  const pulse = audio.createGain();
  const volume = audio.createGain();
  tone.type = 'sawtooth';
  tone.frequency.value = 55;
  soften.type = 'lowpass';
  soften.frequency.value = 260;
  flutter.frequency.value = 25;
  depth.gain.value = 0.5;
  pulse.gain.value = 0.5;
  flutter.connect(depth).connect(pulse.gain);
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(0.09, at + 0.25);
  volume.gain.setValueAtTime(0.09, at + seconds - 0.5);
  volume.gain.linearRampToValueAtTime(0, at + seconds);
  tone.connect(soften).connect(pulse).connect(volume).connect(audio.destination);
  for (const o of [tone, flutter]) {
    o.start(at);
    o.stop(at + seconds);
  }
}

/** Call from the click handler: browsers allow sound only after a user gesture. */
export function playCritter(kind: CritterKind): void {
  if (muted()) return;
  try {
    const audio = (context ??= new AudioContext());
    const play = kind === 'cat' ? purr : blip;
    if (audio.state === 'suspended') void audio.resume().then(() => play(audio));
    else play(audio);
  } catch {
    // No audio here.
  }
}
