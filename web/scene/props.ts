// Small live things over the office picture: the lights of busy server racks and the documents on
// the desks. They are depth-tested against the picture, so furniture in front hides them. Nothing
// here moves; a frame is needed only when `set` says something changed.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry,
  type BufferGeometry, type Material,
} from 'three';

export interface RackProp {
  id: string;
  x: number;
  y: number;
  z: number;
  rotation: number;
  width: number;
  height: number;
  depth: number;
}

export interface BookProp {
  id: string;
  x: number;
  /** Underside. */
  y: number;
  z: number;
  rotation: number;
  kind: 'md' | 'pdf';
  unread: boolean;
}

export const BOOK_HEIGHT = 0.055;
/** Height of a file, which is thinner than a book. */
export const FILE_HEIGHT = 0.03;

/** Three shades of one colour, for the faces of a box: the models are lit, these are not. */
function shaded(color: number): MeshBasicMaterial[] {
  const [top, front, side] = [1, 0.74, 0.56].map((by) => {
    const material = new MeshBasicMaterial({ color, toneMapped: false });
    material.color.multiplyScalar(by);
    return material;
  }) as [MeshBasicMaterial, MeshBasicMaterial, MeshBasicMaterial];
  // +x, -x, +y, -y, +z, -z
  return [side, side, top, side, front, front];
}

/** A soft round spot of light. */
function glow(color: string, opacity: number): MeshBasicMaterial {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  const fade = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  fade.addColorStop(0, color);
  fade.addColorStop(0.45, `${color}88`);
  fade.addColorStop(1, `${color}00`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 64, 64);
  return new MeshBasicMaterial({
    map: new CanvasTexture(canvas), transparent: true, opacity, blending: AdditiveBlending, depthWrite: false, toneMapped: false,
  });
}

export class PropLayer {
  readonly group = new Group();
  private signature = '';
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly plane = new PlaneGeometry(1, 1);
  private readonly green = shaded(0x5dffa0);
  private readonly blue = shaded(0x6cc4ff);
  private readonly cover = shaded(0x4f86e8);
  private readonly paper = shaded(0xf4f1e8);
  private readonly folder = shaded(0xd9534f);
  private readonly rackGlow = glow('#3fdc9a', 0.34);
  private readonly bookGlow = glow('#8fc2ff', 0.95);

  /** Replaces everything that is shown; true when that differs from before. */
  set(racks: readonly RackProp[], books: readonly BookProp[]): boolean {
    const signature = JSON.stringify([racks, books]);
    if (signature === this.signature) return false;
    this.signature = signature;
    this.group.clear();
    for (const rack of racks) this.group.add(this.rack(rack));
    for (const book of books) this.group.add(this.book(book));
    return true;
  }

  private piece(
    into: Group, material: Material | Material[], geometry: BufferGeometry,
    w: number, h: number, d: number, x: number, y: number, z: number,
  ): Mesh {
    const mesh = new Mesh(geometry, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    into.add(mesh);
    return mesh;
  }

  /** A column of status lights on the front, and a glow on the front and on the floor. */
  private rack({ x, y, z, rotation, width, height, depth }: RackProp): Group {
    const out = new Group();
    out.position.set(x, y, z);
    out.rotation.y = rotation;
    const front = depth / 2;
    for (let i = 0; i < 9; i++) {
      const up = height * (0.16 + i * 0.085);
      this.piece(out, this.green, this.box, 0.045, 0.028, 0.012, -width * 0.26, up, front + 0.004);
      this.piece(out, i % 3 ? this.green : this.blue, this.box, 0.045, 0.028, 0.012, -width * 0.12, up, front + 0.004);
      if (i % 2 === 0) this.piece(out, this.blue, this.box, width * 0.3, 0.014, 0.012, width * 0.16, up, front + 0.004);
    }
    this.piece(out, this.rackGlow, this.plane, width * 1.7, height * 1.15, 1, 0, height * 0.5, front + 0.03);
    this.piece(out, this.rackGlow, this.plane, width * 1.8, 1.1, 1, 0, 0.012, front + 0.3).rotation.x = -Math.PI / 2;
    return out;
  }

  private book({ x, y, z, rotation, kind, unread }: BookProp): Group {
    const out = new Group();
    out.position.set(x, y, z);
    out.rotation.y = rotation;
    if (kind === 'md') {
      const h = BOOK_HEIGHT;
      this.piece(out, this.cover, this.box, 0.23, h * 0.22, 0.175, 0, h * 0.11, 0);
      this.piece(out, this.paper, this.box, 0.215, h * 0.56, 0.162, 0.004, h * 0.5, 0.002);
      this.piece(out, this.cover, this.box, 0.23, h * 0.22, 0.175, 0, h * 0.89, 0);
      this.piece(out, this.cover, this.box, 0.02, h, 0.175, -0.108, h * 0.5, 0);
    } else {
      const h = FILE_HEIGHT;
      this.piece(out, this.paper, this.box, 0.19, h, 0.245, 0, h * 0.5, 0);
      this.piece(out, this.folder, this.box, 0.19, 0.004, 0.06, 0, h + 0.002, -0.075);
    }
    if (unread) this.piece(out, this.bookGlow, this.plane, 0.56, 0.5, 1, 0, 0.004, 0).rotation.x = -Math.PI / 2;
    return out;
  }

  dispose(): void {
    this.box.dispose();
    this.plane.dispose();
    for (const material of [this.rackGlow, this.bookGlow]) {
      material.map?.dispose();
      material.dispose();
    }
    for (const material of [this.green, this.blue, this.cover, this.paper, this.folder].flat()) material.dispose();
  }
}
