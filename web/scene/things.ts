// The things in the office that tell what the project does: the task screen on the meeting room wall,
// the logbook on the lead's desk and the trophies on their shelf. Screen and book are unlit and go with
// the other props; the trophies are lit models. A frame is needed only when something changed, while a
// page turns and while a new trophy is celebrated.
import {
  AdditiveBlending, BoxGeometry, CanvasTexture, DoubleSide, Group, Mesh, MeshBasicMaterial, PlaneGeometry,
  Sprite, SpriteMaterial, SRGBColorSpace, type Material, type Matrix4, type MeshStandardMaterial,
} from 'three';
import type { TaskBoard } from '../../src/shared/extras.ts';
import type { LoadedModel } from './assets.ts';

/** A flat thing on a back wall, facing into the room. */
export interface ScreenProp {
  /** Centre of its face. */
  x: number;
  y: number;
  z: number;
  rotation: number;
  width: number;
  height: number;
  board: TaskBoard;
}

export interface LogbookProp {
  x: number;
  /** The desk top. */
  y: number;
  z: number;
  rotation: number;
  /** Changes when the project's logbook does. */
  version: string;
  project: string;
}

export type TrophyModel = 'cup' | 'rocket' | 'star';

export interface TrophyProp {
  id: string;
  model: TrophyModel;
  /** Where it stands: an anchor of the shelf. */
  at: Matrix4;
}

export const LOGBOOK_SIZE = { width: 0.4, depth: 0.28 };
const FLIP_S = 1;
/** Cups are tests (gold), rockets pushes (blue), stars jobs (rose). */
const GLOW: Record<TrophyModel, string> = { cup: '#8a6200', rocket: '#0a5ad0', star: '#c0246a' };
const CHEER_S = 1.8;
const W = 1024;

/** Draws the board: at most five topics, big enough to read from across the room. */
function paint(canvas: HTMLCanvasElement, board: TaskBoard): void {
  const g = canvas.getContext('2d')!;
  const { width: w, height: h } = canvas;
  g.fillStyle = '#161b26';
  g.fillRect(0, 0, w, h);
  const font = (px: number, bold = false): void => void (g.font = `${bold ? 600 : 400} ${px}px system-ui, sans-serif`);
  const cut = (text: string, max: number): string => {
    if (g.measureText(text).width <= max) return text;
    let short = text;
    while (short && g.measureText(`${short}…`).width > max) short = short.slice(0, -1);
    return `${short.trimEnd()}…`;
  };
  g.textBaseline = 'middle';
  font(40, true);
  g.fillStyle = '#8fa3c7';
  g.fillText('TASKS', 44, 54);
  g.textAlign = 'right';
  g.fillStyle = '#e8ecf4';
  g.fillText(`${board.done} of ${board.total} done`, w - 44, 54);
  const top = 100;
  const row = (h - top - 16) / 5;
  board.topics.slice(0, 5).forEach((topic, i) => {
    const y = top + row * i + row * 0.42;
    const finished = topic.done === topic.total;
    g.textAlign = 'left';
    font(46);
    g.fillStyle = finished ? '#7f8aa0' : '#e8ecf4';
    g.fillText(cut(`${finished ? '✓ ' : ''}${topic.title}`, w - 260), 44, y);
    g.textAlign = 'right';
    g.fillStyle = '#aab6cf';
    g.fillText(`${topic.done}/${topic.total}`, w - 44, y);
    g.fillStyle = '#2b3447';
    g.fillRect(44, y + 32, w - 88, 12);
    g.fillStyle = finished ? '#4fa878' : '#6c9cf0';
    g.fillRect(44, y + 32, (w - 88) * (topic.total ? topic.done / topic.total : 0), 12);
  });
  g.textAlign = 'left';
}

/** Lines of handwriting on a page. */
function pageTexture(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 96;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fbf5e4';
  g.fillRect(0, 0, 96, 128);
  g.fillStyle = '#5a5470';
  for (let line = 0; line < 11; line++) g.fillRect(12, 14 + line * 10, line % 4 === 3 ? 40 : 72, 3);
  const texture = new CanvasTexture(canvas);
  texture.colorSpace = SRGBColorSpace;
  return texture;
}

function sparkle(): CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#fff2b0';
  g.beginPath();
  // A four-pointed star.
  for (let i = 0; i < 8; i++) {
    const r = i % 2 ? 6 : 30;
    g.lineTo(32 + r * Math.cos((i * Math.PI) / 4), 32 + r * Math.sin((i * Math.PI) / 4));
  }
  g.fill();
  return new CanvasTexture(canvas);
}

export class ThingLayer {
  /** Unlit: drawn with the props. */
  readonly flat = new Group();
  /** Lit models: drawn with the agents. */
  readonly lit = new Group();
  private readonly screen = new Group();
  private readonly book = new Group();
  private readonly box = new BoxGeometry(1, 1, 1);
  private readonly plane = new PlaneGeometry(1, 1);
  private readonly canvas = document.createElement('canvas');
  private readonly screenMap: CanvasTexture;
  private readonly screenFace: MeshBasicMaterial;
  private readonly leather = new MeshBasicMaterial({ color: 0x7a2e24, toneMapped: false });
  private readonly gold = new MeshBasicMaterial({ color: 0xd8ae52, toneMapped: false });
  private readonly page = new MeshBasicMaterial({ map: pageTexture(), toneMapped: false, side: DoubleSide });
  private readonly edge = new MeshBasicMaterial({ color: 0xe6dcc0, toneMapped: false });
  private readonly ribbon = new MeshBasicMaterial({ color: 0xe0453a, toneMapped: false });
  private readonly star = new SpriteMaterial({ map: sparkle(), transparent: true, blending: AdditiveBlending, depthWrite: false, toneMapped: false });
  /** The turning page, hinged at the spine. */
  private readonly leaf = new Group();
  private flip = 0;
  private screenKey = '';
  private bookKey = '';
  private trophyKey = '';
  private painted = '';
  private version: { project: string; value: string } | null = null;
  private readonly metals = new Map<string, Material>();
  private cups = new Map<string, { node: Group; y: number; cheer: number }>();
  private known: { project: string; ids: Set<string> } | null = null;

  screenProp: ScreenProp | null = null;
  bookProp: LogbookProp | null = null;

  constructor() {
    this.canvas.width = W;
    this.canvas.height = Math.round(W * 0.54);
    this.screenMap = new CanvasTexture(this.canvas);
    this.screenMap.colorSpace = SRGBColorSpace;
    this.screenMap.anisotropy = 4;
    this.screenFace = new MeshBasicMaterial({ map: this.screenMap, toneMapped: false });
    this.screen.add(new Mesh(this.plane, this.screenFace));
    this.flat.add(this.screen, this.book);
    this.screen.visible = this.book.visible = false;
    this.buildBook();
  }

  private piece(material: MeshBasicMaterial, w: number, h: number, d: number, x: number, y: number, z: number): Mesh {
    const mesh = new Mesh(this.box, material);
    mesh.scale.set(w, h, d);
    mesh.position.set(x, y, z);
    this.book.add(mesh);
    return mesh;
  }

  /** An open ledger: leather boards, two written pages, a red ribbon. Nothing like the closed documents. */
  private buildBook(): void {
    const { width: w, depth: d } = LOGBOOK_SIZE;
    this.piece(this.leather, w, 0.014, d, 0, 0.007, 0);
    for (const side of [-1, 1]) {
      this.piece(this.edge, w / 2 - 0.022, 0.02, d - 0.03, side * (w / 4 - 0.006), 0.022, 0);
      const page = new Mesh(this.plane, this.page);
      page.scale.set(w / 2 - 0.022, d - 0.03, 1);
      page.rotation.x = -Math.PI / 2;
      page.position.set(side * (w / 4 - 0.006), 0.0335, 0);
      this.book.add(page);
      for (const end of [-1, 1]) this.piece(this.gold, 0.035, 0.016, 0.035, side * (w / 2 - 0.018), 0.008, end * (d / 2 - 0.018));
    }
    this.piece(this.leather, 0.012, 0.03, d, 0, 0.015, 0);
    this.piece(this.ribbon, 0.018, 0.005, 0.09, 0.012, 0.035, d / 2);
    const leaf = new Mesh(this.plane, this.page);
    leaf.scale.set(w / 2 - 0.024, d - 0.034, 1);
    leaf.rotation.x = -Math.PI / 2;
    leaf.position.x = w / 4 - 0.006;
    this.leaf.add(leaf);
    this.leaf.position.y = 0.036;
    this.leaf.visible = false;
    this.book.add(this.leaf);
  }

  /** Each kind glows in its own colour, so they read apart from across the room. */
  private metal(base: Material, kind: TrophyModel): Material {
    const key = `${base.uuid}|${kind}`;
    let own = this.metals.get(key);
    if (!own) {
      own = (base as MeshStandardMaterial).clone();
      (own as MeshStandardMaterial).emissive.set(GLOW[kind]);
      (own as MeshStandardMaterial).emissiveIntensity = 0.55;
      this.metals.set(key, own);
    }
    return own;
  }

  /** True when the picture on screen differs from before. */
  set(screen: ScreenProp | null, book: LogbookProp | null): boolean {
    let changed = false;
    this.screenProp = screen;
    const screenKey = JSON.stringify(screen);
    if (screenKey !== this.screenKey) {
      this.screenKey = screenKey;
      changed = true;
      this.screen.visible = !!screen;
      if (screen) {
        this.screen.position.set(screen.x, screen.y, screen.z);
        this.screen.rotation.y = screen.rotation;
        this.screen.scale.set(screen.width, screen.height, 1);
        const text = JSON.stringify(screen.board);
        if (text !== this.painted) {
          this.painted = text;
          paint(this.canvas, screen.board);
          this.screenMap.needsUpdate = true;
        }
      }
    }
    this.bookProp = book;
    const bookKey = JSON.stringify(book);
    if (bookKey !== this.bookKey) {
      this.bookKey = bookKey;
      changed = true;
      this.book.visible = !!book;
      if (book) {
        this.book.position.set(book.x, book.y, book.z);
        this.book.rotation.y = book.rotation;
        // A new entry of the same project turns a page; a first sight does not.
        if (this.version?.project === book.project && this.version.value !== book.version) this.flip = FLIP_S;
        this.version = { project: book.project, value: book.version };
      }
    }
    return changed;
  }

  /** The trophies on the shelf, best first. Those the project did not have before are celebrated. */
  setTrophies(project: string, list: readonly TrophyProp[], model: (name: TrophyModel) => LoadedModel | undefined): boolean {
    const key = JSON.stringify([project, list.map((t) => [t.id, t.at.elements, !!model(t.model)])]);
    if (key === this.trophyKey) return false;
    this.trophyKey = key;
    const fresh = this.known?.project === project ? this.known.ids : null;
    this.lit.clear();
    this.cups.clear();
    for (const trophy of list) {
      const loaded = model(trophy.model);
      if (!loaded) continue;
      const node = new Group();
      for (const part of loaded.parts) {
        const mesh = new Mesh(part.geometry, this.metal(part.material, trophy.model));
        mesh.applyMatrix4(part.localMatrix);
        node.add(mesh);
      }
      trophy.at.decompose(node.position, node.quaternion, node.scale);
      node.scale.multiplyScalar(1.4);
      this.lit.add(node);
      const cup = { node, y: node.position.y, cheer: 0 };
      if (fresh && !fresh.has(trophy.id)) {
        cup.cheer = CHEER_S;
        for (let i = 0; i < 6; i++) node.add(new Sprite(this.star));
      }
      this.cups.set(trophy.id, cup);
    }
    this.known = { project, ids: new Set(list.map((t) => t.id)) };
    return true;
  }

  hasMoving(): boolean {
    if (this.flip > 0 && this.book.visible) return true;
    for (const cup of this.cups.values()) if (cup.cheer > 0) return true;
    return false;
  }

  /** `still` is the viewer's wish for reduced motion: nothing turns or bounces. */
  update(dt: number, still: boolean): void {
    if (still) this.flip = 0;
    else if (this.flip > 0) this.flip = Math.max(0, this.flip - dt);
    this.leaf.visible = this.flip > 0;
    this.leaf.rotation.z = Math.PI * (1 - this.flip / FLIP_S);
    for (const cup of this.cups.values()) {
      if (cup.cheer <= 0) continue;
      cup.cheer = still ? 0 : Math.max(0, cup.cheer - dt);
      const t = CHEER_S - cup.cheer;
      cup.node.position.y = cup.y + Math.abs(Math.sin(t * 7)) * 0.09 * (cup.cheer / CHEER_S);
      let i = 0;
      for (const child of cup.node.children) {
        if (!(child instanceof Sprite)) continue;
        const angle = (i++ / 6) * Math.PI * 2 + t * 2;
        const out = 0.05 + t * 0.09;
        child.position.set(Math.cos(angle) * out, 0.14 + Math.sin(angle) * out, 0.08);
        child.scale.setScalar(cup.cheer > 0 ? 0.1 * Math.sin((t / CHEER_S) * Math.PI) : 0);
      }
    }
  }

  dispose(): void {
    for (const material of this.metals.values()) material.dispose();
    this.box.dispose();
    this.plane.dispose();
    this.screenMap.dispose();
    this.page.map?.dispose();
    this.star.map?.dispose();
    for (const material of [this.screenFace, this.leather, this.gold, this.page, this.edge, this.ribbon, this.star]) material.dispose();
  }
}
