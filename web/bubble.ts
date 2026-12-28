// An RPG-style speech bubble in the HTML overlay, independent of the scene behind it.
import { icon } from './labels.ts';
import { speak, speaks, unlockVoice } from './voice.ts';

export interface Anchors {
  /** Stage pixels of the point right above an agent, or `null` when it is not in the scene. */
  screenPosition(agentId: string): { x: number; y: number } | null;
}

const LETTER_MS = 28;
const PAUSE_MS: Record<string, number> = { ',': 140, ';': 140, ':': 140, '.': 260, '!': 260, '?': 260, '…': 260 };
const MUTE_KEY = 'agent-office.muted';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function remembered(): boolean {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function createBubble(stage: HTMLElement, anchors: Anchors) {
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = '') => {
    const node = document.createElement(tag);
    node.className = className;
    node.textContent = text;
    return node;
  };
  const box = make('div', 'bubble');
  box.hidden = true;
  box.setAttribute('role', 'group');
  const name = make('strong', 'bubble-name');
  const text = make('p', 'bubble-text');
  // The typed letters are hidden from screen readers; they get each full line once instead.
  const typed = make('span', '');
  const rest = make('span', 'bubble-rest');
  text.append(typed, rest);
  text.setAttribute('aria-hidden', 'true');
  const bar = make('div', 'bubble-bar');
  const mute = make('button', 'bubble-mute icon');
  const step = make('span', 'bubble-step');
  const next = make('button', 'bubble-next icon');
  const shut = make('button', 'bubble-close icon');
  next.append(icon('next'));
  shut.append(icon('close'));
  for (const button of [mute, next, shut]) button.type = 'button';
  next.setAttribute('aria-label', 'Next line');
  shut.setAttribute('aria-label', 'Close report');
  bar.append(name, step, mute, shut);
  box.append(bar, text, next);
  const live = make('p', 'sr-only');
  live.setAttribute('aria-live', 'polite');
  stage.append(box, live);

  let muted = remembered();
  let speaker = '';
  let lines: string[] = [];
  let index = 0;
  let shown = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let frame = 0;
  let opener: Element | null = null;

  const showMute = (): void => {
    mute.replaceChildren(icon(muted ? 'muted' : 'sound'));
    mute.setAttribute('aria-label', muted ? 'Unmute' : 'Mute');
    mute.setAttribute('aria-pressed', String(muted));
  };
  showMute();

  const follow = (): void => {
    const { clientWidth: w, clientHeight: h } = stage;
    const at = anchors.screenPosition(speaker) ?? { x: w / 2, y: h - 40 };
    const width = box.offsetWidth;
    const height = box.offsetHeight;
    const x = Math.round(Math.max(8, Math.min(w - width - 8, at.x - width / 2)));
    const above = at.y - height - 14;
    const top = (document.getElementById('bar')?.getBoundingClientRect().bottom ?? 0) + 8;
    const y = Math.round(Math.max(top, Math.min(h - height - 8, above)));
    box.style.transform = `translate(${x}px, ${y}px)`;
    box.style.setProperty('--tail', `${Math.max(20, Math.min(width - 20, at.x - x))}px`);
    // No tail when the bubble had to move off its speaker.
    box.classList.toggle('adrift', Math.abs(y - above) > 4);
    frame = requestAnimationFrame(follow);
  };

  // The whole line is laid out from the start, so the bubble never grows while typing.
  const draw = (): void => {
    const line = lines[index]!;
    typed.textContent = line.slice(0, shown);
    rest.textContent = line.slice(shown);
    box.classList.toggle('typing', shown < line.length);
  };

  const type = (): void => {
    const line = lines[index]!;
    const char = String.fromCodePoint(line.codePointAt(shown)!);
    shown += char.length;
    draw();
    if (!muted && speaks(char)) speak(speaker);
    if (shown < line.length) timer = setTimeout(type, PAUSE_MS[char] ?? LETTER_MS);
  };

  const line = (): void => {
    clearTimeout(timer);
    shown = reducedMotion.matches ? lines[index]!.length : 0;
    step.textContent = `${index + 1}/${lines.length}`;
    live.textContent = lines[index]!;
    draw();
    if (shown === 0) type();
  };

  const close = (): void => {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
    if (box.contains(document.activeElement) && opener instanceof HTMLElement) opener.focus({ preventScroll: true });
    box.hidden = true;
    live.textContent = '';
    lines = [];
  };

  /** Completes the line being typed, else moves on; closes after the last one. */
  const advance = (): void => {
    if (!lines.length) return;
    if (shown < lines[index]!.length) {
      clearTimeout(timer);
      shown = lines[index]!.length;
      draw();
    } else if (++index < lines.length) line();
    else close();
  };

  box.addEventListener('click', (e) => {
    unlockVoice();
    const target = e.target as Element;
    if (target.closest('.bubble-close')) close();
    else if (target.closest('.bubble-mute')) {
      muted = !muted;
      showMute();
      try {
        localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
      } catch {
        // Private window: not remembered.
      }
    } else advance();
  });

  addEventListener('keydown', (e) => {
    if (box.hidden || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.key === 'Escape') {
      close();
      // The first Escape closes only the bubble.
      e.stopImmediatePropagation();
    } else if (e.key === ' ' && !(e.target as Element).closest('button, input, textarea, select, summary')) {
      e.preventDefault();
      advance();
    }
  }, { capture: true });

  return {
    say(agentId: string, speakerName: string, report: string[]): void {
      close();
      if (!report.length) return;
      speaker = agentId;
      lines = report;
      index = 0;
      name.textContent = speakerName;
      box.setAttribute('aria-label', `Report by ${speakerName}`);
      box.hidden = false;
      // So that Space and Enter move the report on, not the button that started it.
      opener = document.activeElement;
      next.focus({ preventScroll: true });
      line();
      follow();
    },
    close,
  };
}
