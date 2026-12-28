import type { InstancedBufferGeometry, Mesh } from 'three';
import { describe, expect, it } from 'vitest';
import { FlameLayer, type Burning } from '../web/scene/flames.ts';

const small: Burning = { id: 'a', x: 1, y: 1.15, z: 1, size: 'small' };
const big: Burning = { id: 'b', x: 3, y: 1.15, z: 1, size: 'big' };
const counts = (layer: FlameLayer): number[] =>
  (layer.group.children as Mesh<InstancedBufferGeometry>[]).map((m) => (m.visible ? m.geometry.instanceCount : 0));
/** Lean x, z of the first flame. */
const lean = (layer: FlameLayer): number[] =>
  Array.from((layer.group.children[1] as Mesh).geometry.getAttribute('aInfo').array.slice(2, 4));

describe('flames', () => {
  it('draws smoke for big flames only, and only when wanted', () => {
    const layer = new FlameLayer();
    expect(layer.set([small, big])).toBe(true);
    expect(layer.set([small, big])).toBe(false);
    expect(counts(layer)).toEqual([4, 2]);
    layer.setSmoke(false);
    expect(counts(layer)).toEqual([0, 2]);
    layer.set([]);
    expect(counts(layer)).toEqual([0, 0]);
  });

  it('leans back while walking and straightens again', () => {
    const layer = new FlameLayer();
    layer.set([small]);
    expect(layer.hasMoving()).toBe(false);
    for (let i = 1; i <= 20; i++) {
      layer.set([{ ...small, x: 1 + i * 0.03 }]);
      layer.update(0.05);
    }
    expect(lean(layer)[0]).toBeLessThan(-0.9);
    expect(layer.hasMoving()).toBe(true);
    for (let i = 0; i < 40; i++) layer.update(0.05);
    expect(lean(layer)).toEqual([0, 0]);
    expect(layer.hasMoving()).toBe(false);
  });

  it('holds still with reduced motion', () => {
    const layer = new FlameLayer();
    layer.setStill(true);
    layer.set([small]);
    layer.set([{ ...small, x: 1.03 }]);
    layer.update(0.05);
    expect(layer.hasMoving()).toBe(false);
    expect(lean(layer)).toEqual([0, 0]);
  });
});
