import { DoubleSide, BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, OctahedronGeometry, PlaneGeometry, ShaderMaterial, SphereGeometry } from 'three';
import type { VisitorPose } from '../chatgpt3.ts';

export function visitorGear() {
  const apron = new Group();
  const cloth = new MeshStandardMaterial({ color: '#327ca6', roughness: 0.96 });
  const bib = new Mesh(new BoxGeometry(0.38, 0.26, 0.055), cloth);
  bib.position.set(0, -0.19, 0.225);
  const skirt = new Mesh(new BoxGeometry(0.57, 0.23, 0.068), cloth);
  skirt.position.set(0, -0.36, 0.218);
  const pocket = new Mesh(new BoxGeometry(0.16, 0.095, 0.014),
    new MeshStandardMaterial({ color: '#86b8ca', roughness: 1 }));
  pocket.position.set(0.12, -0.33, 0.252);
  const ties = new Mesh(new BoxGeometry(0.58, 0.055, 0.44), cloth);
  ties.position.set(0, -0.285, 0.034);
  apron.add(bib, skirt, pocket, ties);
  const broom = new Group();
  const handle = new Mesh(new CylinderGeometry(0.016, 0.016, 0.95, 6), new MeshStandardMaterial({ color: '#805537' }));
  handle.position.y = 0.43;
  const bristles = new Mesh(new BoxGeometry(0.31, 0.15, 0.11), new MeshStandardMaterial({ color: '#ce9c51', roughness: 1 }));
  broom.add(handle, bristles);
  return { apron, broom };
}

export class SurpriseLayer {
  readonly group = new Group();
  private readonly cup = new Group();
  private readonly shadow = new Mesh(new PlaneGeometry(1, 0.9).rotateX(-Math.PI / 2), new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      void main() {
        float alpha = 0.43 * pow(max(0.0, 1.0 - length(vUv - 0.5) * 2.0), 1.3);
        gl_FragColor = vec4(0.10, 0.08, 0.10, alpha);
      }
    `,
  }));
  private readonly coins = Array.from({ length: 4 }, () => new Mesh(new CylinderGeometry(0.047, 0.047, 0.014, 10),
    new MeshStandardMaterial({ color: '#ebbc4d', metalness: 0.48, roughness: 0.29 })));
  private readonly dust = Array.from({ length: 3 }, () => new Mesh(new SphereGeometry(0.065, 6, 4),
    new MeshStandardMaterial({ color: '#dbcfb3', transparent: true, opacity: 0.35, depthWrite: false })));
  private readonly sparkle = new Group();
  private readonly stars = Array.from({ length: 7 }, () => new Mesh(new OctahedronGeometry(0.075),
    new MeshBasicMaterial({ color: '#ffdd81', transparent: true, depthWrite: false, toneMapped: false })));
  private sparkleTime = 1;
  private readonly waiting: [number, number, number][] = [];
  private last = '';

  constructor() {
    const paper = new MeshStandardMaterial({ color: '#f5e6ce', roughness: 0.9, side: DoubleSide });
    const shell = new Mesh(new CylinderGeometry(0.096, 0.066, 0.17, 12, 1, true), paper);
    shell.position.y = 0.085;
    const base = new Mesh(new CylinderGeometry(0.067, 0.065, 0.014, 12), paper);
    const sleeve = new Mesh(new CylinderGeometry(0.09, 0.078, 0.075, 12, 1, true),
      new MeshStandardMaterial({ color: '#ad6b52', roughness: 1 }));
    sleeve.position.y = 0.08;
    this.cup.add(shell, base, sleeve);
    this.sparkle.add(...this.stars);
    this.sparkle.visible = false;
    this.group.add(this.shadow, this.cup, this.sparkle, ...this.coins, ...this.dust);
    this.setVisitor(null);
  }

  setVisitor(pose: VisitorPose | null): boolean {
    const key = JSON.stringify(pose);
    if (key === this.last) return false;
    this.last = key;
    const y = pose?.y ?? 0;
    this.cup.visible = !!pose?.cup;
    const [x, z] = pose?.point ?? [0, 0];
    const angle = pose?.rotation ?? 0;
    this.shadow.visible = !!pose;
    this.shadow.position.set(x, y + 0.012, z);
    this.cup.position.set(x + Math.sin(angle) * 0.52, y, z + Math.cos(angle) * 0.52);
    this.coins.forEach((coin, i) => {
      const t = (pose?.coins ?? -1) * 1.65 - i * 0.19;
      coin.visible = t >= 0 && t <= 1;
      if (coin.visible) {
        coin.rotation.set(t * 9 + i, 0, t * 6);
        coin.position.copy(this.cup.position);
        coin.position.x += (1 - t) * (0.36 - i * 0.23);
        coin.position.z += (1 - t) * 0.85;
        coin.position.y += 0.14 + (1 - t) * 0.55 + Math.sin(Math.PI * t) * 0.48;
      }
    });
    this.dust.forEach((puff, i) => {
      const t = (pose?.dust ?? -1) - i * 0.18;
      puff.visible = t >= 0;
      if (puff.visible) {
        puff.position.set(x - 0.24 + t * 0.18, y + 0.06 + t * 0.19, z + 0.25 + i * 0.12);
        puff.scale.setScalar(0.7 + t * 1.6);
        puff.material.opacity = (1 - t) * 0.38;
      }
    });
    return true;
  }

  shine(x: number, y: number, z: number): void {
    if (this.sparkle.visible) {
      this.waiting.push([x, y, z]);
      return;
    }
    this.sparkle.position.set(x, y, z);
    this.sparkle.visible = true;
    this.sparkleTime = 0;
  }

  get moving(): boolean { return this.sparkle.visible; }

  clearSparkles(): boolean {
    this.waiting.length = 0;
    const wasVisible = this.sparkle.visible;
    this.sparkle.visible = false;
    return wasVisible;
  }

  update(dt: number, reduced: boolean): void {
    if (reduced) {
      this.clearSparkles();
      return;
    }
    if (!this.sparkle.visible) return;
    this.sparkleTime += dt;
    const t = this.sparkleTime / 0.95;
    this.sparkle.visible = t < 1;
    if (!this.sparkle.visible) {
      const next = this.waiting.shift();
      if (next) this.shine(...next);
      return;
    }
    this.stars.forEach((star, i) => {
      const angle = i * Math.PI * 2 / this.stars.length;
      star.position.set(Math.cos(angle) * (0.14 + t * 0.58), 0.02 + t * 0.85, Math.sin(angle) * (0.14 + t * 0.58));
      star.rotation.set(t * 2, angle, t * 5);
      star.scale.setScalar(Math.sin(Math.PI * t) * (i % 2 ? 0.8 : 1.2));
      star.material.opacity = 1 - t * 0.75;
    });
  }
}

export function disposeSurpriseMeshes(group: Group): void {
  group.traverse((object) => {
    if (object instanceof Mesh) {
      object.geometry.dispose();
      object.material.dispose();
    }
  });
}
