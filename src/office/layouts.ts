// The ten floor plans and their desk arrangements. Coordinates in metres on a 0.5 m grid:
// x runs east, z runs south. North (z=0) and west (x=0) are the tall back walls.
import type { Door, Side, ZoneKind } from './schema.ts';

/** [kind, x, z, width, depth, door side, door centre (absolute x or z)] */
export type ZoneDef = [ZoneKind, number, number, number, number, Side?, number?];

export interface LayoutDef {
  id: string;
  name: string;
  storeys: 1 | 2;
  arrangement: keyof typeof ARRANGEMENTS;
  surroundings: 'city' | 'garden' | 'waterside';
  /** Fixed rooms and open areas. Together with the wings they make the floor. */
  zones: ZoneDef[];
  /** [x, z, width, depth]; reserved against a wall from the start. */
  stairs: [number, number, number, number];
  entrance: Door;
  /**
   * Team room wings: `s` rooms sit side by side eastwards below a corridor and grow south,
   * `e` rooms stack southwards behind a corridor and grow east. `rooms` are built at the start.
   */
  wings: { axis: 's' | 'e'; x: number; z: number; rooms: number }[];
}

export const LAYOUTS: LayoutDef[] = [
  {
    id: 'brick_loft_island', name: 'Brick loft with island', storeys: 1, arrangement: 'island', surroundings: 'city',
    zones: [
      ['meeting', 0, 0, 6, 6, 's', 4.5], ['lead', 6, 0, 6, 5.5, 's', 9], ['hall', 12, 0, 2, 8.5], ['hall', 6, 5.5, 6, 0.5],
      ['hall', 0, 6, 12, 2.5], ['lounge', 0, 8.5, 14, 5],
    ],
    stairs: [12.5, 0, 1.5, 4], entrance: { side: 'w', at: 7.25 }, wings: [{ axis: 'e', x: 14, z: 0, rooms: 1 }],
  },
  {
    id: 'garden_u_shape', name: 'Garden office with U shape', storeys: 1, arrangement: 'u_shape', surroundings: 'garden',
    zones: [
      ['lead', 0, 0, 5.5, 5.5, 's', 2.75], ['meeting', 5.5, 0, 6, 6, 's', 8.5], ['court', 11.5, 0, 5, 6],
      ['hall', 0, 5.5, 5.5, 3], ['hall', 5.5, 6, 11, 2.5], ['lounge', 0, 8.5, 6, 7],
    ],
    stairs: [12.5, 0, 4, 1.5], entrance: { side: 'w', at: 7 }, wings: [{ axis: 's', x: 6, z: 8.5, rooms: 1 }],
  },
  {
    id: 'waterfront_two_storey', name: 'Waterfront two-storey', storeys: 2, arrangement: 'window_line', surroundings: 'waterside',
    zones: [
      ['lead', 0, 0, 5, 5.5, 'e', 3], ['meeting', 0, 5.5, 5, 6, 'e', 8.5], ['hall', 5, 0, 3, 11.5],
      ['lounge', 0, 11.5, 8, 6.5],
    ],
    stairs: [6.5, 0, 1.5, 4], entrance: { side: 'n', at: 5.75 }, wings: [{ axis: 'e', x: 8, z: 0, rooms: 1 }],
  },
  {
    id: 'courtyard_plan', name: 'Courtyard plan', storeys: 1, arrangement: 'quads', surroundings: 'garden',
    zones: [
      ['meeting', 0, 0, 6, 6, 's', 3], ['hall', 6, 0, 2, 6], ['lounge', 8, 0, 7, 5.5], ['court', 8, 5.5, 7, 7.5],
      ['hall', 0, 6, 8, 2], ['hall', 0, 8, 2.5, 5], ['lead', 2.5, 8, 5.5, 5, 'n', 5],
    ],
    stairs: [0, 8, 1.5, 4], entrance: { side: 'w', at: 7 }, wings: [{ axis: 's', x: 0, z: 13, rooms: 1 }],
  },
  {
    id: 'long_narrow_studio', name: 'Long narrow studio', storeys: 1, arrangement: 'rows', surroundings: 'city',
    zones: [
      ['hall', 0, 0, 2, 5], ['lead', 2, 0, 5, 5, 's', 4.5], ['meeting', 7, 0, 6, 5.5, 's', 10], ['lounge', 13, 0, 6, 7],
      ['hall', 0, 5, 7, 2], ['hall', 7, 5.5, 6, 1.5],
    ],
    stairs: [0, 0, 1.5, 4], entrance: { side: 'w', at: 5.75 }, wings: [{ axis: 'e', x: 19, z: 0, rooms: 1 }],
  },
  {
    id: 'corner_l_office', name: 'Corner office with L shape', storeys: 1, arrangement: 'l_shape', surroundings: 'city',
    zones: [
      ['lead', 0, 0, 6, 6, 's', 4], ['meeting', 6, 0, 6, 6, 's', 9], ['hall', 12, 0, 2, 6], ['hall', 0, 6, 14, 2],
      ['lounge', 0, 8, 7, 6], ['library', 7, 8, 7, 6],
    ],
    stairs: [12.5, 0, 1.5, 4], entrance: { side: 'w', at: 7 },
    wings: [{ axis: 'e', x: 14, z: 0, rooms: 1 }, { axis: 's', x: 0, z: 14, rooms: 0 }],
  },
  {
    id: 'open_hall_scattered', name: 'Open hall with scattered desks', storeys: 1, arrangement: 'scattered', surroundings: 'garden',
    zones: [
      ['meeting', 0, 0, 5.5, 6, 'e', 3], ['lead', 0, 6, 5.5, 5, 'e', 8.5], ['lounge', 0, 11, 9, 6], ['hall', 5.5, 0, 3.5, 11],
    ],
    stairs: [7.5, 0, 1.5, 4], entrance: { side: 'n', at: 6.5 }, wings: [{ axis: 'e', x: 9, z: 0, rooms: 1 }],
  },
  {
    id: 'twin_wing', name: 'Twin-wing plan', storeys: 1, arrangement: 'facing_pairs', surroundings: 'city',
    zones: [
      ['hall', 0, 0, 2, 5.5], ['lead', 2, 0, 6, 5.5, 's', 5], ['lounge', 8, 0, 7, 6], ['meeting', 15, 0, 6, 6, 's', 18],
      ['hall', 21, 0, 2, 6], ['hall', 0, 5.5, 8, 2.5], ['hall', 8, 6, 15, 2], ['court', 10, 8, 3, 7],
    ],
    stairs: [0, 0, 1.5, 4], entrance: { side: 'w', at: 6.75 },
    wings: [{ axis: 's', x: 0, z: 8, rooms: 1 }, { axis: 's', x: 13, z: 8, rooms: 1 }],
  },
  {
    id: 'round_core', name: 'Round-core plan', storeys: 1, arrangement: 'round', surroundings: 'waterside',
    zones: [
      ['lead', 0, 0, 5.5, 5.5, 'e', 3], ['lounge', 5.5, 0, 6, 9.5], ['meeting', 11.5, 0, 6, 6, 'w', 3],
      ['hall', 0, 5.5, 5.5, 4], ['hall', 11.5, 6, 6, 3.5],
    ],
    stairs: [0, 5.5, 1.5, 4], entrance: { side: 'n', at: 6.5 }, wings: [{ axis: 's', x: 0, z: 9.5, rooms: 1 }],
  },
  {
    id: 'split_level_two_storey', name: 'Split-level two-storey', storeys: 2, arrangement: 'chevron', surroundings: 'city',
    zones: [
      ['meeting', 0, 0, 5.5, 7, 's', 2.75], ['lead', 5.5, 0, 5.5, 5.5, 's', 8.25], ['hall', 11, 0, 2, 5.5],
      ['hall', 5.5, 5.5, 7.5, 1.5], ['hall', 0, 7, 13, 2], ['lounge', 0, 9, 7, 6], ['court', 7, 9, 6, 6],
    ],
    stairs: [11.5, 0, 1.5, 4], entrance: { side: 'w', at: 8 }, wings: [{ axis: 'e', x: 13, z: 0, rooms: 1 }],
  },
];

export const layoutById = (id: string): LayoutDef => {
  const found = LAYOUTS.find((l) => l.id === id);
  if (!found) throw new Error(`Unknown layout "${id}"`);
  return found;
};

/**
 * A desk in a team room's local frame: u along the corridor, v away from it (the direction the room
 * grows), rot 0 = the agent sits on the +v side facing the door, 90 = on the +u side.
 */
export interface Candidate {
  u: number;
  v: number;
  rot: number;
}

export interface Arrangement {
  /** Room width along the corridor. */
  width: number;
  /** Starting depth. */
  depth: number;
  /** Door centre along u. */
  door: number;
  /** Desk places in the order they fill up; ones that collide are skipped by the planner. */
  desks(width: number, maxDepth: number, random: () => number): Candidate[];
}

const range = (from: number, step: number, to: number): number[] => {
  const values: number[] = [];
  for (let v = from; v <= to; v += step) values.push(v);
  return values;
};

export const ARRANGEMENTS = {
  /** Two spines of back-to-back desks that get longer and spread a little. */
  island: {
    width: 10, depth: 6, door: 5,
    desks: (w, max) => range(2.1, 1.95, max).flatMap((v, r) => [w * 0.28, w * 0.72].flatMap((u) => [
      { u: u - 0.5 - r * 0.04, v, rot: 270 }, { u: u + 0.5 + r * 0.04, v, rot: 90 },
    ])),
  },
  /** Base at the far end, arms growing towards the door; further desks extend the arms outward. */
  u_shape: {
    width: 8.5, depth: 7, door: 4.25,
    desks: (w, max) => {
      const base = 5.2;
      const arm = (v: number): Candidate[] => [{ u: 0.55, v, rot: 90 }, { u: w - 0.55, v, rot: 270 }];
      return [
        { u: w / 2 - 0.95, v: base, rot: 180 }, { u: w / 2 + 0.95, v: base, rot: 180 },
        ...range(0, 1.9, base - 1.9).flatMap((step) => arm(base - 1.2 - step)),
        ...range(base + 1.2, 1.9, max).flatMap(arm),
      ];
    },
  },
  /** Desks along both side walls looking out, and a double row between them. */
  window_line: {
    width: 10, depth: 6, door: 5,
    desks: (w, max) => range(2.1, 1.95, max).flatMap((v) => [
      { u: 0.55, v, rot: 90 }, { u: w - 0.55, v, rot: 270 }, { u: w / 2 - 0.47, v, rot: 270 }, { u: w / 2 + 0.47, v, rot: 90 },
    ]),
  },
  /** Blocks of four in two back-to-back pairs, two blocks abreast. */
  quads: {
    width: 10, depth: 6, door: 5,
    desks: (w, max) => range(2.6, 4.2, max).flatMap((v) => [w / 2 - 2.4, w / 2 + 2.4].flatMap((u) => [
      { u: u - 0.95, v, rot: 180 }, { u: u + 0.95, v, rot: 180 },
      { u: u - 0.95, v: v + 0.92, rot: 0 }, { u: u + 0.95, v: v + 0.92, rot: 0 },
    ])),
  },
  /** Classroom rows of three facing the door, with side aisles. */
  rows: {
    width: 8, depth: 6, door: 4,
    desks: (w, max) => range(1.6, 2.3, max).flatMap((v) => [-1.95, 0, 1.95].map((u) => ({ u: w / 2 + u, v, rot: 0 }))),
  },
  /** Two mirrored L-shaped blocks: an arm along each side wall with a foot turning inwards. */
  l_shape: {
    width: 12, depth: 7, door: 6,
    desks: (w, max) => range(0, 6.6, max).flatMap((block) => [
      ...[2, 3.9].map((v) => ({ u: 0.55, v: block + v, rot: 90 })),
      { u: 2.3, v: block + 5.4, rot: 180 }, { u: 4.3, v: block + 5.4, rot: 180 },
      ...[2, 3.9].map((v) => ({ u: w - 0.55, v: block + v, rot: 270 })),
      { u: w - 2.3, v: block + 5.4, rot: 180 }, { u: w - 4.3, v: block + 5.4, rot: 180 },
    ]),
  },
  /** Loose desks at loose angles; the next one takes the emptiest spot nearby. */
  scattered: {
    width: 11.5, depth: 6, door: 5.75,
    desks: (w, max, random) => {
      const chosen: Candidate[] = [];
      for (const band of range(2.2, 5.6, max)) {
        const spots = [band, band + 2.8].flatMap((v) => [1.6, w * 0.38, w * 0.62, w - 1.6].map((u) => ({
          u: u + (random() - 0.5) * 0.4,
          v: v + (random() - 0.5) * 0.4,
          rot: Math.floor(random() * 4) * 90 + Math.round((random() - 0.5) * 30),
        })));
        const apart = (s: Candidate): number => Math.min(99, ...chosen.map((c) => Math.hypot(c.u - s.u, c.v - s.v)));
        while (spots.length) {
          let best = 0;
          spots.forEach((s, i) => { if (apart(s) > apart(spots[best]!)) best = i; });
          chosen.push(spots.splice(best, 1)[0]!);
        }
      }
      return chosen;
    },
  },
  /** Three columns of desk pairs looking at each other. */
  facing_pairs: {
    width: 10, depth: 6, door: 5,
    desks: (w, max) => range(2.6, 4.1, max).flatMap((v) => [w / 2 - 2.9, w / 2, w / 2 + 2.9].flatMap((u) => [
      { u, v, rot: 180 }, { u, v: v + 0.92, rot: 0 },
    ])),
  },
  /** Rings of six desks, agents on the outside, stepping left and right as they go. */
  round: {
    width: 12, depth: 8, door: 6,
    desks: (w, max) => range(4.1, 5.9, max).flatMap((v, ring) => [210, 150, 270, 90, 330, 30].map((angle) => ({
      u: (ring % 2 ? w - 4.1 : 4.1) + 2.25 * Math.sin((angle * Math.PI) / 180),
      v: v + 2.25 * Math.cos((angle * Math.PI) / 180),
      rot: angle,
    }))),
  },
  /** Slanted columns forming two files of arrowheads that point at the door. */
  chevron: {
    width: 11, depth: 6, door: 5.5,
    desks: (w, max) => range(2, 2.5, max).flatMap((v) => [
      { u: 1.75, v, rot: 325 }, { u: 4.2, v, rot: 35 }, { u: w - 4.2, v, rot: 325 }, { u: w - 1.75, v, rot: 35 },
    ]),
  },
} satisfies Record<string, Arrangement>;
