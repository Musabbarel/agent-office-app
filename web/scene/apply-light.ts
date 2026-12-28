// Puts a `Light` of daylight.ts onto the built scene. Call after OfficeLighting.configure, which
// writes its own preset values; then redraw the static picture.
import { Box3, Color, type Material, type Mesh, type MeshStandardMaterial, type Object3D, PointLight, Vector3 } from 'three';
import type { Light } from '../daylight.ts';
import type { LayeredRenderer } from './layered-renderer.ts';
import type { OfficeLighting } from './lighting.ts';

const POINT_KINDS: Record<string, 'lamps' | 'neon' | 'screens'> = { ff6542: 'neon', '5b9bff': 'screens' };

export function applyLight({ lighting, layered }: { lighting: OfficeLighting; layered: LayeredRenderer }, light: Light): void {
  const set = (target: { color: Color; intensity: number }, from: { color: string; intensity: number }): void => {
    target.color.set(from.color);
    target.intensity = from.intensity;
  };
  set(lighting.sun, light.sun);
  lighting.sun.shadow.intensity = light.shadow;
  const base = lighting['sunBasePos'];
  base.copy(lighting['sunTargetPos']).addScaledVector(lighting.getSunDirection().clone().set(...light.sun.dir), 48);
  lighting.sun.position.copy(base);
  // The live agent shadows and the rim light come from where the sun is. This writes into lighting.ts's
  // own direction vector, so it must run after every configure.
  lighting.getSunDirection().set(...light.sun.dir);
  lighting['liveRim'].position.copy(base);

  set(lighting['staticFill'], light.fill);
  set(lighting['liveKey'], light.liveKey);
  set(lighting['liveRim'], light.liveRim);
  for (const [target, from] of [[lighting['staticHemi'], light.hemi], [lighting['liveHemi'], light.liveHemi]] as const) {
    target.color.set(from.sky);
    target.groundColor.set(from.ground);
    target.intensity = from.intensity;
  }
  for (const point of lighting['lampGroup'].children) {
    if (!(point instanceof PointLight)) continue;
    point.userData['base'] ??= point.intensity;
    point.userData['kind'] ??= POINT_KINDS[point.color.getHexString()] ?? 'lamps';
    point.intensity = (point.userData['base'] as number) * light[point.userData['kind'] as 'lamps' | 'neon' | 'screens'];
  }

  // Glowing lamp shades go out by day; from dusk on they are as the models have them.
  layered.staticScene.traverse((object) => {
    const material = (object as Mesh).material as MeshStandardMaterial | undefined;
    if (!material || (material.name !== 'bulb' && material.name !== 'opal')) return;
    material.userData['base'] ??= material.emissiveIntensity;
    material.emissiveIntensity = (material.userData['base'] as number) * Math.min(1, 0.15 + light.lamps);
  });

  layered.staticScene.environmentIntensity = light.env.static;
  layered.liveScene.environmentIntensity = light.env.live;
  layered.renderer.toneMappingExposure = light.exposure;
  (layered.staticScene.background as Color).set(light.background);
  (layered['copyMat'].uniforms['uBackground']!.value as Color).set(light.background).convertLinearToSRGB();
  layered.setDevelop(light.exposure, light.lift);
}

/** The landscape's daytime colours. Baked with the picture: it costs nothing per frame. */
function daylit(material: MeshStandardMaterial, uniforms: { uDay: { value: number }; uCentre: { value: Vector3 }; uTint: { value: Color } }, city: boolean): void {
  const walls = city && material.name === 'city';
  // By day the city is repainted: the models' lilac tints give way to grey, stone and brick, chosen
  // per block of the 5.4 m grid, and the windows turn to glass. The model's own colour is maroon.
  const paint = walls
    ? `vec2 block = floor((vOut.xz - vOutN.xz * 1.2 - uCentre.xz) / 5.4 + 0.5);
       float pick = fract(sin(dot(block, vec2(12.9898, 78.233))) * 43758.5453);
       vec3 wall = pick < 0.3 ? vec3(0.36, 0.17, 0.11) : pick < 0.55 ? vec3(0.55, 0.47, 0.36) : pick < 0.8 ? vec3(0.54, 0.53, 0.5) : vec3(0.4, 0.4, 0.39);
       float glass = 1.0 - smoothstep(0.35, 0.7, texture2D(map, vMapUv).r);
       vec3 dayColor = mix(wall, vec3(0.12, 0.2, 0.3), glass) * uTint;`
    : city
      ? 'vec3 dayColor = vec3(dot(diffuseColor.rgb, vec3(0.33))) * vec3(2.7, 2.55, 2.35);'
      : 'vec3 dayColor = diffuseColor.rgb;';
  material.customProgramCacheKey = () => `outside-${walls ? 'walls' : city ? 'city' : 'land'}`;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOut;\nvarying vec3 vOutN;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvOut = (modelMatrix * vec4(transformed, 1.0)).xyz;\nvOutN = objectNormal;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uDay;\nuniform vec3 uCentre;\nuniform vec3 uTint;\nvarying vec3 vOut;\nvarying vec3 vOutN;')
      .replace('#include <color_fragment>', `#include <color_fragment>\n{ ${paint}\n diffuseColor.rgb = mix(diffuseColor.rgb, dayColor, uDay); }`)
      // Sky light on the walls the high sun misses.
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * uDay * 0.25;');
  };
}

/**
 * Scales the lit windows of a group and, with `tint`, colours it. Its materials are cloned first:
 * the models share theirs with the furniture, so give it the landscape as a batch of its own.
 */
export function tintOutside(group: Object3D, light: Light, tint: boolean): void {
  let city = false;
  group.traverse((object) => {
    city ||= ((object as Mesh).material as Material | undefined)?.name === 'city';
  });
  // The ground is the widest thing out there, so this is the centre of the city's grid.
  const centre = new Box3().setFromObject(group).getCenter(new Vector3());
  group.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    let material = mesh.material as MeshStandardMaterial;
    if (!material.color || !material.emissive) return;
    if (!material.userData['base']) {
      const clone = material.clone();
      clone.onBeforeCompile = material.onBeforeCompile;
      clone.userData = { base: { color: material.color.clone(), emissive: material.emissiveIntensity } };
      if (tint) {
        const uniforms = { uDay: { value: 0 }, uCentre: { value: centre }, uTint: { value: new Color() } };
        clone.userData['day'] = uniforms;
        daylit(clone, uniforms, city);
      }
      mesh.material = material = clone as Material as MeshStandardMaterial;
    }
    const base = material.userData['base'] as { color: Color; emissive: number };
    if (tint) {
      // Garden and water have no lit windows to show them by night: they get moonlight instead.
      const moon = city ? 1 : 1 + 2 * Math.max(0, light.windows - 1);
      material.color.copy(base.color).multiply(new Color(light.cityTint)).multiplyScalar(light.cityGain * moon);
      const day = material.userData['day'] as Parameters<typeof daylit>[1];
      day.uDay.value = light.day;
      day.uTint.value.set(light.cityTint).multiplyScalar(light.cityGain);
    }
    // A dark window by day is sky-blue glass, not a pale lamp.
    else if (material.emissive.getHex()) material.color.set('#51688a').lerp(base.color, Math.min(1, light.windows));
    material.emissiveIntensity = base.emissive * light.windows;
  });
}
