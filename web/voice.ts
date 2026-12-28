// The lead's voice: one short synthesised blip per letter. No samples.

const BASE_HZ = 330;
const SECONDS = 0.055;
/** Peak of one blip; blips barely overlap, so the sum stays far from clipping. */
export const BLIP_GAIN = 0.09;

/** Each agent has its own pitch, within just over an octave. */
export function pitchOf(agentId: string): number {
  let h = 0;
  for (const c of agentId) h = (Math.imul(h, 31) + c.charCodeAt(0)) >>> 0;
  return BASE_HZ * 2 ** ((h % 14) / 12);
}

/** Letters and digits speak; spaces and punctuation are silent. */
export const speaks = (char: string): boolean => /[\p{L}\p{N}]/u.test(char);

export function blip(context: BaseAudioContext, hz: number, at: number = context.currentTime): void {
  const tone = context.createOscillator();
  const volume = context.createGain();
  tone.type = 'triangle';
  tone.frequency.value = hz * (1 + (Math.random() - 0.5) * 0.06);
  volume.gain.setValueAtTime(0, at);
  volume.gain.linearRampToValueAtTime(BLIP_GAIN, at + 0.006);
  volume.gain.exponentialRampToValueAtTime(0.001, at + SECONDS);
  tone.connect(volume).connect(context.destination);
  tone.start(at);
  tone.stop(at + SECONDS);
}

let context: AudioContext | undefined;

/** Browsers allow sound only after a user gesture: call this from the click or key handler. */
export function unlockVoice(): void {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
  } catch {
    // No audio here; the bubble still works.
  }
}

export function speak(agentId: string): void {
  if (context?.state === 'running') blip(context, pitchOf(agentId));
}
