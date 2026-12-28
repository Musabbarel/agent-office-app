// Live hands for the wall clocks (docs/extras.md 5). The dial lies flat on the wall: its centre is the
// model's origin, local +Z points into the room. The baked hands are cut out of the model once, on
// loading, so the baked face stays and these hands are the only ones.
import {
  BoxGeometry,
  Color,
  Group,
  InstancedMesh,
  Matrix4,
  MeshBasicMaterial,
  Vector3,
} from 'three';
import type { ModelPart } from './assets.ts';
import type { PlacedModel } from './types.ts';

interface Dial {
  /** Triangles wholly above this height and inside this radius are baked hands. */
  above: number;
  within: number;
  /** Length, width and height above the wall. */
  hour: readonly [number, number, number];
  minute: readonly [number, number, number];
  hub: number;
  color: string;
}

/** Numbers from wall_clock() in tools/blender/decor.py and sunburst_clock() in decor_more.py. */
export const DIALS: Record<string, Dial> = {
  wall_clock_a: { above: 0.029, within: 0.135, hour: [0.072, 0.011, 0.031], minute: [0.11, 0.007, 0.034], hub: 0.039, color: '#17151a' },
  wall_clock_b: { above: 0.0326, within: 0.093, hour: [0.052, 0.009, 0.035], minute: [0.08, 0.006, 0.038], hub: 0.042, color: '#3a2418' },
};

const dialOf = (name: string): Dial | undefined => DIALS[name.slice(name.lastIndexOf('/') + 1)];

/** Removes the baked hands from a clock model's parts. Other models are left alone. */
export function stripHands(name: string, parts: readonly ModelPart[]): void {
  const dial = dialOf(name);
  if (!dial) return;
  const p = new Vector3();
  for (const { geometry, localMatrix } of parts) {
    const index = geometry.getIndex();
    const position = geometry.getAttribute('position');
    if (!index) continue;
    const hand = (i: number): boolean => {
      p.fromBufferAttribute(position, i).applyMatrix4(localMatrix);
      return p.z > dial.above && Math.hypot(p.x, p.y) < dial.within;
    };
    const keep: number[] = [];
    for (let i = 0; i < index.count; i += 3) {
      const corners = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
      if (!corners.every(hand)) keep.push(...corners);
    }
    geometry.setIndex(keep);
  }
}

/** Clockwise angles from twelve, radians. */
export function handAngles(date: Date): { hour: number; minute: number } {
  const minute = date.getMinutes();
  return { hour: (((date.getHours() % 12) + minute / 60) * Math.PI) / 6, minute: (minute * Math.PI) / 30 };
}

export class ClockHands {
  readonly group = new Group();
  private mesh: InstancedMesh | null = null;
  private clocks: Array<{ world: Matrix4; dial: Dial }> = [];
  private shown = '';

  constructor() {
    this.group.name = 'live_clock_hands';
  }

  /** The items of the office on show; the clocks among them get hands. */
  set(items: readonly PlacedModel[]): void {
    this.clocks = items.flatMap((item) => {
      const dial = dialOf(item.name);
      if (!dial) return [];
      const scale = item.scale ?? 1;
      const world = new Matrix4().makeRotationY(item.rotation ?? 0).scale(new Vector3(scale, scale, scale));
      world.setPosition(item.x, item.y ?? 0, item.z);
      return [{ world, dial }];
    });
    this.dispose();
    this.shown = '';
    if (!this.clocks.length) return;
    // Hour, minute and hub of every clock in one draw.
    this.mesh = new InstancedMesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial(), this.clocks.length * 3);
    this.mesh.frustumCulled = false;
    this.clocks.forEach(({ dial }, i) => {
      for (let k = 0; k < 3; k++) this.mesh!.setColorAt(i * 3 + k, new Color(dial.color));
    });
    this.group.add(this.mesh);
    this.update(new Date());
  }

  /** Moves the hands. True when they changed, at most once a minute. */
  update(date: Date): boolean {
    const time = `${date.getHours()}:${date.getMinutes()}`;
    if (!this.mesh || time === this.shown) return false;
    this.shown = time;
    const angles = handAngles(date);
    const matrix = new Matrix4();
    const local = new Matrix4();
    this.clocks.forEach(({ world, dial }, i) => {
      const hand = (k: number, angle: number, [length, width, z]: Dial['hour']): void => {
        const tail = length * 0.18;
        local.makeRotationZ(-angle);
        local.multiply(matrix.makeTranslation(0, (length - tail) / 2, z));
        local.scale(new Vector3(width, length + tail, 0.002));
        this.mesh!.setMatrixAt(i * 3 + k, matrix.multiplyMatrices(world, local));
      };
      hand(0, angles.hour, dial.hour);
      hand(1, angles.minute, dial.minute);
      local.makeTranslation(0, 0, dial.hub).scale(new Vector3(0.016, 0.016, 0.006));
      this.mesh!.setMatrixAt(i * 3 + 2, matrix.multiplyMatrices(world, local));
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    return true;
  }

  dispose(): void {
    this.mesh?.geometry.dispose();
    (this.mesh?.material as MeshBasicMaterial | undefined)?.dispose();
    this.mesh?.dispose();
    this.mesh = null;
    this.group.clear();
  }
}
