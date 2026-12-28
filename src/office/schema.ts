// The saved office (`.agent-office/office.json`).
import { z } from 'zod';

export const OFFICE_VERSION = 1;

// Bounds for a file that may come from a stranger's project. The generator stays far inside them.
const num = z.number().min(-200).max(200);
const length = z.number().positive().max(200);
const side = z.enum(['n', 's', 'e', 'w']);
const rect = z.object({ x: num, z: num, w: length, d: length });
/** A door or entrance: `at` is the centre along the side (x for n/s, z for e/w). */
const door = z.object({ side, at: num });

const footprint = z.number().min(0).max(40);

const item = z.object({
  id: z.string(),
  name: z.string(),
  /** Centre of the footprint; y is the underside (also for wall items, whose model origin is half way up). */
  x: num,
  y: num,
  z: num,
  /** Degrees around Y. The model's front (+Z) points to (sin, cos). */
  rot: z.number().min(-360).max(360),
  size: z.tuple([footprint, footprint, footprint]),
  zone: z.string(),
  /** Desk of a chair or surface item, shelf of a shelf item. */
  parent: z.string().optional(),
  wall: z.enum(['n', 'w']).optional(),
  /** Server racks only: rack 0, 1, 2, ... */
  rack: z.number().int().min(0).max(1000).optional(),
});

const slot = z.object({ x: num, z: num, rot: z.number().min(-360).max(360), depth: num });

export const ZONE_KINDS = ['lead', 'meeting', 'lounge', 'hall', 'court', 'library', 'tea', 'team', 'corridor'] as const;

const zone = z.object({
  id: z.string(),
  kind: z.enum(ZONE_KINDS),
  rect,
  door: door.optional(),
  /** Team rooms only: owning team, wing, place in the wing and every desk the room can ever hold. */
  team: z.string().nullable().optional(),
  wing: z.number().int().optional(),
  index: z.number().int().optional(),
  plan: z.array(slot).max(256).optional(),
  /** Meeting room only: where the lead stands. */
  presenter: z.tuple([num, num]).optional(),
});

const wing = z.object({
  axis: z.enum(['s', 'e']),
  x: num,
  z: num,
  /** Room width along the corridor. */
  width: length,
  depth: length,
  maxDepth: length,
  maxRooms: z.number().int().positive().max(16),
});

const floor = z.object({
  level: z.number().int().min(0).max(1),
  /** Layout whose floor plan this floor uses. */
  plan: z.string(),
  arrangement: z.string(),
  zones: z.array(zone).max(64),
  wings: z.array(wing).max(8),
  items: z.array(item).max(4000),
  entrance: door.optional(),
  /** Reserved from the start, filled when a second floor opens. */
  stairs: rect,
});

const seat = z.object({
  floor: z.number().int(),
  zone: z.string(),
  desk: z.string().optional(),
  /** No desk left anywhere: the n-th break spot of that floor (shared when there are more agents than spots). */
  overflow: z.number().int().optional(),
});

export const officeSchema = z.object({
  version: z.literal(OFFICE_VERSION),
  seed: z.number().int(),
  layout: z.string(),
  style: z.string(),
  palette: z.string(),
  /** Made with placeholder furniture sizes: rebuilt once when real models of the style exist. */
  provisional: z.literal(true).optional(),
  theme: z.object({
    wallMaterial: z.string(),
    floorMaterial: z.string(),
    windowType: z.string(),
    timeOfDay: z.string(),
    surroundings: z.string(),
    stairsShape: z.string(),
  }),
  camera: z.object({ azimuth: num, elevation: num, toward: z.tuple([num, num, num]), cutWalls: z.array(side) }),
  /** Growth steps so far. */
  stage: z.number().int(),
  nextId: z.number().int(),
  floors: z.array(floor).min(1).max(2),
  seats: z.record(z.string(), seat),
});

export type Office = z.infer<typeof officeSchema>;
export type Floor = Office['floors'][number];
export type Zone = Floor['zones'][number];
export type ZoneKind = Zone['kind'];
export type Item = Floor['items'][number];
export type Slot = z.infer<typeof slot>;
export type Wing = Floor['wings'][number];
export type Rect = z.infer<typeof rect>;
export type Door = z.infer<typeof door>;
export type Side = z.infer<typeof side>;
export type Seat = z.infer<typeof seat>;
