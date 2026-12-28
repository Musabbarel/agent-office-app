// The placeable pieces. Names follow docs/asset-names.md. The sizes here are placeholders (grey
// boxes); `catalogFromManifest` lays the real models of assets/models/manifest.json over them.
import { STAIR_SHAPES, STYLES } from './config.ts';

export type Placement = 'floor' | 'wall' | 'desk' | 'shelf' | 'window_sill' | 'ceiling';

export interface CatalogItem {
  name: string;
  /** Width (X), height (Y), depth (Z) in metres. */
  size: [number, number, number];
  placement: Placement[];
  /** A delivered model, not a placeholder. */
  real?: true;
}

export type Catalog = readonly CatalogItem[];

/** Names the 3D models use for a piece the generator calls differently. */
const ALIASES: Record<string, string> = {
  fiddle_leaf: 'fiddle_fig', olive_tree: 'olive', framed_arches: 'frame', framed_shapes: 'frame', neon_idea_code: 'neon_sign',
  wall_lamp: 'wall_light', pin_board: 'pinboard', wall_screen: 'task_screen', wall_clock: 'clock', paper_bin: 'bin',
  cardboard_boxes: 'box_stack', book_stack: 'stack', cushion: 'floor_cushion',
};

const pieces = new Map<string, string>();
/** "decor/plants/monstera_b" -> "monstera" */
export function pieceOf(name: string): string {
  let piece = pieces.get(name);
  if (piece === undefined) {
    const base = name.slice(name.lastIndexOf('/') + 1).replace(/_[a-c]$/, '');
    pieces.set(name, (piece = ALIASES[base] ?? base));
  }
  return piece;
}

const groups = new Map<string, string>();
/** "decor/plants/monstera_b" -> "plants"; furniture pieces give their style. */
export function groupOf(name: string): string {
  let group = groups.get(name);
  if (group === undefined) groups.set(name, (group = name.split('/')[1] ?? ''));
  return group;
}

export const isFurniture = (name: string): boolean => name.startsWith('furniture/');

/** What a piece is for, whichever file or variation delivers it. */
const roleOf = (name: string): string => `${isFurniture(name) ? groupOf(name) : ''}/${pieceOf(name)}`;

const isModel = (m: unknown): m is CatalogItem => {
  const { name, size, placement } = (m ?? {}) as Partial<CatalogItem>;
  return typeof name === 'string' && Array.isArray(size) && size.length === 3 && size.every((v) => v > 0 && v < 20)
    && Array.isArray(placement);
};

/** The delivered models of a parsed manifest.json, plus placeholders for everything it still lacks. */
export function catalogFromManifest(manifest: unknown, defaults: Catalog = DEFAULT_CATALOG): Catalog {
  const list = (manifest as { models?: unknown } | null)?.models;
  const real = (Array.isArray(list) ? list.filter(isModel) : []).map(
    (m): CatalogItem => ({ name: m.name, size: [...m.size], placement: [...m.placement], real: true }),
  );
  const covered = new Set(real.map((m) => roleOf(m.name)));
  return [...real, ...defaults.filter((d) => !covered.has(roleOf(d.name)))];
}

/** Whether every furniture piece of a style has a real model. */
export function styleIsReal(catalog: Catalog, style: string): boolean {
  const real = new Set(catalog.filter((c) => c.real).map((c) => roleOf(c.name)));
  return DEFAULT_CATALOG.filter((d) => d.name.startsWith(`furniture/${style}/`)).every((d) => real.has(roleOf(d.name)));
}

type Entry = [piece: string, w: number, h: number, d: number, placement?: string];

const items = (folder: string, entries: Entry[]): CatalogItem[] =>
  entries.map(([piece, w, h, d, placement = 'floor']) => ({
    name: `${folder}/${/_[a-c]$/.test(piece) ? piece : `${piece}_a`}`,
    size: [w, h, d],
    placement: placement.split(' ') as Placement[],
  }));

const FURNITURE: Entry[] = [
  ['desk_a', 1.8, 0.75, 0.9], ['desk_b', 1.9, 0.75, 0.9],
  ['desk_lead_a', 2.2, 0.76, 1], ['desk_lead_b', 2.3, 0.76, 1],
  ['office_chair_a', 0.65, 1, 0.65], ['office_chair_b', 0.6, 1.05, 0.6],
  ['meeting_table_a', 2.4, 0.75, 1.2], ['meeting_table_b', 3, 0.75, 1.3],
  ['meeting_chair_a', 0.55, 0.9, 0.55], ['meeting_chair_b', 0.55, 0.85, 0.55],
  ['sofa_a', 2.1, 0.85, 0.9], ['sofa_b', 2.3, 0.8, 0.95],
  ['armchair_a', 0.85, 0.85, 0.85], ['armchair_b', 0.8, 0.9, 0.8],
  ['coffee_table_a', 1.1, 0.45, 0.6], ['coffee_table_b', 0.8, 0.4, 0.8],
  ['bookshelf_a', 1.2, 2, 0.4], ['bookshelf_b', 1, 1.8, 0.4],
  ['cabinet_a', 1, 0.9, 0.45], ['cabinet_b', 0.8, 1.05, 0.45],
  ['floor_lamp_a', 0.4, 1.7, 0.4], ['floor_lamp_b', 0.45, 1.6, 0.45],
  ['desk_lamp_a', 0.2, 0.45, 0.2, 'desk'], ['desk_lamp_b', 0.22, 0.4, 0.22, 'desk'],
  ['side_table_a', 0.5, 0.55, 0.5], ['side_table_b', 0.45, 0.6, 0.45],
];

export const DEFAULT_CATALOG: Catalog = [
  ...STYLES.flatMap((style) => items(`furniture/${style}`, FURNITURE)),
  ...items('decor/plants', [
    ['monstera', 0.7, 1.3, 0.7], ['palm', 0.8, 1.8, 0.8], ['fiddle_fig', 0.6, 1.6, 0.6], ['olive', 0.5, 1.4, 0.5],
    ['snake_plant', 0.35, 0.8, 0.35], ['fern', 0.5, 0.6, 0.5], ['rubber_plant', 0.45, 1, 0.45], ['aloe', 0.4, 0.5, 0.4],
    ['succulent', 0.14, 0.14, 0.14, 'desk shelf window_sill'], ['pothos', 0.2, 0.22, 0.2, 'desk shelf window_sill'],
    ['cactus', 0.12, 0.2, 0.12, 'desk shelf window_sill'], ['ivy', 0.8, 0.5, 0.25, 'wall'],
  ]),
  ...items('decor/rugs', [
    ['persian_large', 4, 0.02, 3], ['persian', 3, 0.02, 2], ['kilim', 2.4, 0.02, 1.6], ['round', 2.5, 0.02, 2.5],
    ['runner', 2.4, 0.02, 0.8], ['mat', 1.4, 0.02, 0.9],
  ]),
  ...items('decor/wall_art', [['frame_a', 0.6, 0.8, 0.05, 'wall'], ['frame_b', 1, 0.7, 0.05, 'wall'], ['frame_c', 0.4, 0.4, 0.05, 'wall']]),
  ...items('decor/clocks', [['clock', 0.4, 0.4, 0.08, 'wall']]),
  ...items('decor/boards', [
    ['task_screen', 2, 1.1, 0.08, 'wall'], ['whiteboard', 1.4, 1, 0.06, 'wall'], ['pinboard', 1.1, 0.8, 0.05, 'wall'],
    ['rolling_whiteboard', 1.3, 1.7, 0.6],
  ]),
  ...items('decor/books', [
    ['stack', 0.22, 0.16, 0.18, 'desk shelf window_sill'], ['row', 0.3, 0.25, 0.18, 'shelf window_sill'], ['pile', 0.35, 0.3, 0.3],
  ]),
  ...items('decor/boxes_bags', [['box', 0.5, 0.4, 0.4], ['box_stack', 0.6, 0.8, 0.5], ['backpack', 0.35, 0.45, 0.25], ['suitcase', 0.4, 0.6, 0.25]]),
  ...items('decor/desk_items', [
    ['mug', 0.1, 0.12, 0.1, 'desk shelf window_sill'], ['papers', 0.3, 0.02, 0.22, 'desk'], ['laptop', 0.34, 0.24, 0.24, 'desk'],
    ['headphones', 0.2, 0.08, 0.2, 'desk'], ['monitor', 0.6, 0.5, 0.22, 'desk'], ['keyboard', 0.45, 0.04, 0.2, 'desk'], ['notebook', 0.2, 0.03, 0.26, 'desk'], ['bottle', 0.09, 0.26, 0.09, 'desk'],
    ['vase', 0.14, 0.3, 0.14, 'shelf window_sill'],
  ]),
  ...items('decor/bins', [['bin', 0.3, 0.4, 0.3], ['umbrella_stand', 0.3, 0.9, 0.3]]),
  ...items('decor/machines', [['printer', 0.6, 1, 0.6], ['server_rack', 0.6, 2, 0.8], ['robot_vacuum', 0.35, 0.1, 0.35], ['water_cooler', 0.4, 1.2, 0.4]]),
  ...items('decor/lights', [['wall_light', 0.2, 0.35, 0.15, 'wall'], ['neon_sign', 1.2, 0.4, 0.06, 'wall']]),
  ...items('decor/shelves', [['wall_shelf', 1.1, 0.05, 0.25, 'wall'], ['trophy_shelf', 1.34, 0.69, 0.23, 'wall']]),
  ...items('decor/soft', [['pouf', 0.5, 0.4, 0.5], ['floor_cushion', 0.55, 0.2, 0.55]]),
  ...items('decor/leisure', [['arcade', 0.8, 1.8, 0.8], ['guitar', 0.4, 1.1, 0.25]]),
  ...items('tea_kitchen', [
    ['counter', 2, 0.9, 0.65], ['teapot_stove', 0.45, 0.45, 0.35, 'desk'], ['tray', 0.4, 0.04, 0.3, 'desk'],
    ['tea_glass', 0.07, 0.1, 0.07, 'desk'], ['sugar_bowl', 0.1, 0.1, 0.1, 'desk'], ['sink', 0.6, 0.9, 0.65],
    ['fridge', 0.6, 1.4, 0.65], ['stool', 0.4, 0.5, 0.4], ['tiled_wall', 2.5, 1.1, 0.04, 'wall'],
  ]),
  ...items('architecture/stairs', STAIR_SHAPES.map((shape): Entry => [shape, 1.5, 3.6, 4])),
];
