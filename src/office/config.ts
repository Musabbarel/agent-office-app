// Every office value the spec marks *(default)*, plus the sizes the generator works with. Metres throughout.

/** Desks a new team room starts with. */
export const DESKS_PER_ROOM = 4;
/** Most desks a team room grows to before its team gets a second room. */
export const ROOM_DESKS = 20;
/** How far a full team room's wall moves outward in one growth step. */
export const GROWTH_STEP = 2;
export const MAX_FLOORS = 2;

export const WALL_HEIGHT = 3.6;
export const AGENT_HEIGHT = 1.1;
/** Height of the point on a seated agent that must stay visible. */
export const SIGHT_HEIGHT = 0.7;
export const AGENT_RADIUS = 0.2;
export const CELL = 0.25;
export const DOOR_WIDTH = 1.5;
export const CORRIDOR = 1.5;
/** Middle strip of a corridor that never gets furniture. */
export const CORRIDOR_LANE = 0.75;
/** Free depth kept on both sides of a door. */
export const DOOR_CLEARANCE = 0.8;
/** Windows repeat every WINDOW.every metres along the back walls. */
export const WINDOW = { every: 3, from: 1, width: 1.5, sill: 0.76 };
/** Height of a wall shelf's board above the middle of the shelf model. */
export const SHELF_BOARD = 0.02;
/** About one loose floor piece per this many square metres of a zone. */
export const DECOR_AREA = 2.8;

/** One fixed isometric view: the camera looks toward -X, -Y, -Z, so the south (+Z) and east (+X) walls are cut away. */
export const CAMERA = {
  azimuth: 45,
  elevation: 35.264,
  toward: [-1, -1, -1] as [number, number, number],
  cutWalls: ['s', 'e'] as ('n' | 's' | 'e' | 'w')[],
};

/** Size limit per layout: a team room's largest depth and the rooms each wing can hold. */
export const LIMITS: Record<string, { maxDepth: number; roomsPerWing: number[] }> = {
  brick_loft_island: { maxDepth: 14, roomsPerWing: [2] },
  garden_u_shape: { maxDepth: 19, roomsPerWing: [2] },
  waterfront_two_storey: { maxDepth: 14, roomsPerWing: [2] },
  courtyard_plan: { maxDepth: 14, roomsPerWing: [2] },
  long_narrow_studio: { maxDepth: 18, roomsPerWing: [2] },
  corner_l_office: { maxDepth: 19, roomsPerWing: [2, 1] },
  open_hall_scattered: { maxDepth: 18, roomsPerWing: [2] },
  twin_wing: { maxDepth: 17.5, roomsPerWing: [1, 1] },
  round_core: { maxDepth: 22, roomsPerWing: [2] },
  split_level_two_storey: { maxDepth: 16, roomsPerWing: [2] },
};

export const STYLES = [
  'industrial_loft', 'scandinavian', 'mid_century', 'modern_white', 'dark_executive',
  'rustic_wood', 'colourful_studio', 'japanese_minimal', 'retro_seventies', 'soft_rounded',
] as const;

export const PALETTES = [
  { id: 'brick_amber', primary: '#8c4a32', secondary: '#2b2b2e', accent: '#e8a13a', wall: '#a4503a', floor: '#8f8a83' },
  { id: 'sage_linen', primary: '#7d9471', secondary: '#d8cbb3', accent: '#c96f4a', wall: '#e6e0d0', floor: '#b38a5e' },
  { id: 'harbour_blue', primary: '#2f5d7c', secondary: '#c9d6dd', accent: '#f2b134', wall: '#dfe6ea', floor: '#9a7b5b' },
  { id: 'terracotta', primary: '#b5623d', secondary: '#f0e2cc', accent: '#2f7d6d', wall: '#e9cfb5', floor: '#a56b45' },
  { id: 'graphite_lime', primary: '#3a3f47', secondary: '#8b939e', accent: '#b7d34a', wall: '#6d737c', floor: '#4f535a' },
  { id: 'plum_gold', primary: '#5b3a5e', secondary: '#d9c2a0', accent: '#d4a02a', wall: '#c9b3bd', floor: '#6e4b3a' },
  { id: 'forest_oak', primary: '#2f4f3a', secondary: '#c49a6c', accent: '#e3d5a8', wall: '#4f6b53', floor: '#8a6239' },
  { id: 'ink_coral', primary: '#22304a', secondary: '#e7e3da', accent: '#ef6f61', wall: '#c8ccd6', floor: '#7c7168' },
  { id: 'mustard_teal', primary: '#1f6f78', secondary: '#f3e9d2', accent: '#dba11c', wall: '#d9c9a3', floor: '#94683f' },
  { id: 'snow_cobalt', primary: '#f1f1ee', secondary: '#9fa8b2', accent: '#2d5bd1', wall: '#f5f4f0', floor: '#c2b8a8' },
];

export const TIMES_OF_DAY = ['morning', 'noon', 'evening', 'night'] as const;
export const STAIR_SHAPES = ['straight', 'l_shape', 'spiral'] as const;

/** Materials and window types that suit each furniture style. */
export const STYLE_THEME: Record<(typeof STYLES)[number], { walls: string[]; floors: string[]; windows: string[] }> = {
  industrial_loft: { walls: ['brick', 'concrete'], floors: ['polished_concrete', 'wood_planks'], windows: ['loft_grid'] },
  scandinavian: { walls: ['plaster', 'painted'], floors: ['wood_planks', 'herringbone'], windows: ['tall_plain'] },
  mid_century: { walls: ['wood_panel', 'painted'], floors: ['herringbone', 'carpet'], windows: ['tall_plain', 'arched'] },
  modern_white: { walls: ['painted', 'plaster'], floors: ['polished_concrete', 'tiles'], windows: ['tall_plain'] },
  dark_executive: { walls: ['wood_panel', 'concrete'], floors: ['carpet', 'herringbone'], windows: ['tall_plain', 'loft_grid'] },
  rustic_wood: { walls: ['wood_panel', 'brick'], floors: ['wood_planks'], windows: ['arched', 'loft_grid'] },
  colourful_studio: { walls: ['painted', 'brick'], floors: ['tiles', 'wood_planks'], windows: ['arched', 'tall_plain'] },
  japanese_minimal: { walls: ['plaster', 'wood_panel'], floors: ['wood_planks', 'carpet'], windows: ['tall_plain'] },
  retro_seventies: { walls: ['wood_panel', 'painted'], floors: ['carpet', 'tiles'], windows: ['arched'] },
  soft_rounded: { walls: ['plaster', 'painted'], floors: ['carpet', 'herringbone'], windows: ['arched', 'tall_plain'] },
};
