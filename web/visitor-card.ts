import { icon } from './labels.ts';
import type { VisitorPose } from './chatgpt3.ts';

export class VisitorCard {
  readonly label = document.createElement('button');
  private readonly card = document.createElement('section');
  private readonly heading = document.createElement('h2');
  private readonly title = document.createElement('b');
  private readonly subtitle = document.createElement('span');
  private readonly message = document.createElement('p');
  private readonly note = document.createElement('p');
  private readonly donate = document.createElement('button');
  private readonly hire = document.createElement('button');
  private readonly release = document.createElement('button');

  constructor(stage: HTMLElement, labels: HTMLElement, act: (action: 'donate' | 'hire' | 'release') => void) {
    this.label.type = 'button';
    this.label.className = 'label visitor';
    this.label.hidden = true;
    this.label.setAttribute('aria-haspopup', 'dialog');
    this.label.setAttribute('aria-controls', 'visitor-card');
    const text = document.createElement('span');
    text.className = 'text';
    this.subtitle.className = 'doing';
    text.append(this.title, this.subtitle);
    this.label.append(text);
    labels.append(this.label);

    this.card.id = 'visitor-card';
    this.card.setAttribute('popover', 'auto');
    this.card.setAttribute('role', 'dialog');
    this.card.setAttribute('aria-labelledby', 'visitor-title');
    this.heading.id = 'visitor-title';
    const top = document.createElement('header');
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'icon';
    close.setAttribute('aria-label', 'Close visitor card');
    close.append(icon('close'));
    close.onclick = () => this.close();
    top.append(this.heading, close);
    this.note.textContent = 'No real tokens are used.';
    const actions = document.createElement('div');
    for (const [button, action, name] of [
      [this.donate, 'donate', 'Donate tokens'],
      [this.hire, 'hire', 'Hire'],
      [this.release, 'release', 'Let it go'],
    ] as const) {
      button.type = 'button';
      button.className = action === 'donate' ? 'primary' : 'surface';
      button.textContent = name;
      button.onclick = () => act(action);
      actions.append(button);
    }
    this.card.append(top, this.message, this.note, actions);
    stage.append(this.card);
    this.label.onclick = () => this.open();
  }

  close(): void {
    if (this.card.matches(':popover-open')) this.card.hidePopover();
  }

  open(): void {
    if (this.label.hidden || this.card.matches(':popover-open')) return;
    this.card.showPopover();
    this.positionCard();
  }

  set(pose: VisitorPose | null, locked: boolean): void {
    if (!pose) {
      this.label.hidden = true;
      this.close();
      return;
    }
    const name = pose.cleaner ? 'ChatGPT 3 · Cleaner' : 'ChatGPT 3';
    const line = pose.message ?? (pose.cleaner ? '' : 'Spare some tokens?');
    if (this.title.textContent !== name) this.title.textContent = name;
    if (this.subtitle.textContent !== line) this.subtitle.textContent = line;
    if (this.heading.textContent !== name) this.heading.textContent = name;
    this.subtitle.hidden = !line;
    if (this.message.textContent !== line) this.message.textContent = line;
    this.message.hidden = !line;
    this.note.hidden = pose.cleaner;
    this.donate.hidden = this.hire.hidden = pose.cleaner || locked;
    this.release.hidden = !pose.cleaner || locked;
  }

  position(at: { x: number; y: number } | null, stage: HTMLElement): void {
    const visible = at && at.x > 0 && at.y > 35 && at.x < stage.clientWidth && at.y < stage.clientHeight;
    this.label.hidden = !visible;
    if (!visible) {
      this.close();
      return;
    }
    const x = Math.round(at.x);
    const y = Math.round(at.y - 5);
    const transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
    if (this.label.style.transform !== transform) this.label.style.transform = transform;
  }

  private positionCard(): void {
    const box = this.label.getBoundingClientRect();
    const width = this.card.offsetWidth;
    const height = this.card.offsetHeight;
    const x = Math.round(Math.max(8, Math.min(innerWidth - width - 8, (box.left + box.right - width) / 2)));
    const y = Math.round(box.top > height + 16 ? box.top - height - 8 : Math.min(innerHeight - height - 8, box.bottom + 10));
    this.card.style.left = `${x}px`;
    this.card.style.top = `${y}px`;
  }
}
