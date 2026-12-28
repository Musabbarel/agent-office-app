// The visiting children in the page: what the office knows, turned into small agents, bubbles and hearts.
import type { Office } from '../src/office/schema.ts';
import type { Provider } from '../src/shared/schema.ts';
import { STATES } from '../src/shared/states.ts';
import type { ChoreoPose } from './choreography.ts';
import { type ChildPose, Children, type KidsInput, type Parent } from './children.ts';
import type { OfficeScene } from './scene/index.ts';
import type { SceneAgentInput } from './scene/types.ts';
import { bubbleSpot, type Rect } from './surprises.ts';
import type { Visible } from './visible.ts';

/** The demo shows one child early and a second one a little later. */
const DEMO_SECONDS = [40, 100];

export class ChildrenView {
  private children: Children;
  /** When to look again; null without a child. */
  nextMove: number | null = null;
  private says: { key: string; who: string; text: string; heart?: { x: number; z: number } }[] = [];
  private poses: ChildPose[] = [];
  private elements = new Map<string, { element: HTMLElement; width: number; height: number }>();
  private readonly layer: HTMLElement;

  constructor(layer: HTMLElement, asked: string | null) {
    this.layer = layer;
    this.children = new Children(performance.now() / 1000, {
      forced: asked === 'child' ? [0] : asked === 'children' || asked === 'tag' ? [0, 1] : import.meta.env.DEMO ? DEMO_SECONDS : [],
      tag: asked === 'tag',
    });
  }

  due(t: number): boolean {
    return this.children.due(t);
  }

  reset(): void {
    this.children.reset();
    this.nextMove = null;
    this.says = [];
    this.poses = [];
  }

  /** The children of this floor, as the scene draws them. */
  step(
    t: number, office: Office, poses: readonly ChoreoPose[], lookOf: (id: string) => { visible: Visible; flame: number } | undefined,
    rest: Pick<KidsInput, 'critters' | 'giant' | 'reduced' | 'linger'>, floor: number,
  ): SceneAgentInput[] {
    const parents: Parent[] = poses.flatMap((pose) => {
      const look = lookOf(pose.id);
      if (!look || look.visible.state === 'home') return [];
      const { agent, state } = look.visible;
      return [{
        id: pose.id, provider: agent.provider as Provider, floor: pose.floor, x: pose.x, z: pose.z, rotation: pose.rotation, moving: pose.moving,
        onFire: look.flame > 0, waiting: STATES[state].group === 'waiting',
      }];
    });
    const kids = this.children.step(t, { office, parents, ...rest });
    this.nextMove = kids.nextMove;
    this.poses = kids.children.filter((c) => c.floor === floor);
    this.says = [
      ...kids.says.filter((s) => s.floor === floor).map((s) => ({ key: s.who, who: s.who, text: s.text })),
      ...kids.hearts.filter((h) => h.floor === floor).map((h, i) => ({ key: `heart${i}`, who: '', text: '♥', heart: h })),
    ];
    return this.poses.map(({ id, provider, x, y, z, rotation, clip, rate, phase }) =>
      ({ id, provider, x, y, z, rotation, clip, rate, phase, status: 'working', child: true }));
  }

  /** Puts the bubbles where they cover neither a label nor each other; with no room, they are left out. */
  position(scene: OfficeScene, stage: HTMLElement, labels: readonly Rect[]): void {
    if (!this.says.length && !this.elements.size) return;
    const taken = [...labels];
    const size = { width: stage.clientWidth, height: stage.clientHeight };
    const shown = new Set<string>();
    for (const say of this.says) {
      const at = say.heart ? scene.projectToScreen(say.heart.x, 0.3, say.heart.z) : scene.screenPosition(say.who);
      if (!at) continue;
      let bubble = this.elements.get(say.key);
      if (!bubble) {
        const element = document.createElement('div');
        element.className = say.heart ? 'kid-bubble heart' : 'kid-bubble';
        element.setAttribute('aria-hidden', 'true');
        this.layer.append(element);
        this.elements.set(say.key, (bubble = { element, width: 0, height: 0 }));
      }
      const { element } = bubble;
      if (element.textContent !== say.text) {
        element.textContent = say.text;
        bubble.width = element.offsetWidth;
        bubble.height = element.offsetHeight;
      }
      shown.add(say.key);
      const spot = bubbleSpot(at, bubble.width, bubble.height, taken, size);
      element.style.visibility = spot ? '' : 'hidden';
      if (!spot) continue;
      element.style.transform = `translate(${Math.round(spot.x)}px, ${Math.round(spot.y)}px)`;
      taken.push([spot.x, spot.y, spot.x + bubble.width, spot.y + bubble.height]);
    }
    for (const [key, { element }] of this.elements) {
      if (shown.has(key)) continue;
      element.remove();
      this.elements.delete(key);
    }
  }
}
