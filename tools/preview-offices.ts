// Flat top-down SVG previews: one file per floor and a contact sheet.
// Usage: node tools/preview-offices.ts <folder> [agents] [seed] [manifest.json]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { catalogFromManifest, DEFAULT_CATALOG, groupOf, pieceOf, type Catalog } from '../src/office/catalog.ts';
import * as C from '../src/office/config.ts';
import { wallsOf, windowsOf } from '../src/office/geometry.ts';
import { generateOffice } from '../src/office/generate.ts';
import { ensureSeats, type Team } from '../src/office/grow.ts';
import { LAYOUTS } from '../src/office/layouts.ts';
import { boundsOf, navOf } from '../src/office/nav.ts';
import type { Item, Office } from '../src/office/schema.ts';

const SCALE = 36;
const PAD = 1;

const ZONE_FILL: Record<string, string> = {
  lead: '#d9b98c', meeting: '#c9b0c4', lounge: '#c7d3b4', hall: '#d6d2ca', court: '#b7cf9a',
  library: '#d5c09c', tea: '#e8c9a8', team: '#bfccd9', corridor: '#cfcac1',
};

const fill = (item: Item, palette: (typeof C.PALETTES)[number]): string => {
  const piece = pieceOf(item.name);
  const group = groupOf(item.name);
  if (group === 'rugs') return palette.accent;
  if (group === 'plants') return '#3e8a46';
  if (piece === 'monitor' || piece === 'keyboard') return '#1b1e24';
  if (piece.startsWith('desk_lamp') || piece === 'floor_lamp' || group === 'lights') return '#ffd35a';
  if (piece === 'desk' || piece === 'desk_lead' || piece.endsWith('table')) return '#9a6a43';
  if (piece.includes('chair') || piece === 'stool') return '#33363d';
  if (piece === 'sofa' || piece === 'armchair' || group === 'soft') return palette.primary;
  if (item.name.startsWith('architecture/stairs/')) return '#777';
  if (group === 'desk_items' || group === 'books') return '#f4f1e8';
  if (group === 'machines' || group === 'leisure') return '#b0453c';
  return '#8d7b68';
};

const escape = (text: string): string => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** One floor as SVG content in metres, with its size. */
export function drawFloor(office: Office, level: number, showTargets = false): { body: string; w: number; d: number } {
  const floor = office.floors[level]!;
  const palette = C.PALETTES.find((p) => p.id === office.palette)!;
  const bounds = boundsOf(floor);
  const out: string[] = [];
  for (const zone of floor.zones) {
    const r = zone.rect;
    out.push(`<rect x="${r.x}" y="${r.z}" width="${r.w}" height="${r.d}" fill="${ZONE_FILL[zone.kind]}"/>`);
  }
  const s = floor.stairs;
  out.push(`<rect x="${s.x}" y="${s.z}" width="${s.w}" height="${s.d}" fill="none" stroke="#555" stroke-width="0.04" stroke-dasharray="0.2 0.15"/>`);
  const order = (i: Item): number => (groupOf(i.name) === 'rugs' ? 0 : i.y === 0 ? 1 : 2);
  for (const item of [...floor.items].sort((a, b) => order(a) - order(b) || a.y - b.y)) {
    const [w, , d] = item.size;
    const round = groupOf(item.name) === 'plants' || ['pouf', 'stool', 'bin', 'mug', 'robot_vacuum'].includes(pieceOf(item.name));
    const style = `fill="${fill(item, palette)}" ${groupOf(item.name) === 'rugs' ? 'fill-opacity="0.45"' : ''} stroke="#222" stroke-width="0.02"`;
    const shape = round
      ? `<ellipse rx="${w / 2}" ry="${d / 2}" ${style}/>`
      : `<rect x="${-w / 2}" y="${-d / 2}" width="${w}" height="${d}" rx="0.04" ${style}/>`;
    // Seats and desks get a mark on their front.
    const front = /chair|sofa|desk$|desk_lead/.test(pieceOf(item.name))
      ? `<line x1="${-w / 3}" y1="${d / 2 - 0.07}" x2="${w / 3}" y2="${d / 2 - 0.07}" stroke="#fff" stroke-width="0.05"/>` : '';
    // SVG turns clockwise on screen, the model turns from +Z towards +X.
    out.push(`<g transform="translate(${item.x} ${item.z}) rotate(${-item.rot})">${shape}${front}</g>`);
  }
  for (const wall of wallsOf(floor)) {
    const look = { full: ['#5a2d20', 0.22], cut: ['#8a6a5c', 0.1], glass: ['#1c2833', 0.08] }[wall.kind];
    out.push(`<line x1="${wall.x1}" y1="${wall.z1}" x2="${wall.x2}" y2="${wall.z2}" stroke="${look[0]}" stroke-width="${look[1]}" stroke-linecap="round"/>`);
  }
  for (const w of windowsOf(floor)) {
    const [x1, z1, x2, z2] = w.side === 'n' ? [w.from, 0, w.to, 0] : [0, w.from, 0, w.to];
    out.push(`<line x1="${x1}" y1="${z1}" x2="${x2}" y2="${z2}" stroke="#8fd3ff" stroke-width="0.14"/>`);
  }
  const e = floor.entrance;
  if (e) {
    const half = C.DOOR_WIDTH / 2;
    const [x1, z1, x2, z2] = e.side === 'n' ? [e.at - half, 0, e.at + half, 0] : [0, e.at - half, 0, e.at + half];
    out.push(`<line x1="${x1}" y1="${z1}" x2="${x2}" y2="${z2}" stroke="#19c37d" stroke-width="0.24"/>`);
  }
  if (showTargets) {
    for (const t of Object.values(navOf(floor).targets)) {
      if (t.approach) out.push(`<circle cx="${t.approach[0]}" cy="${t.approach[1]}" r="0.07" fill="#e0218a"/>`);
    }
  }
  const owned = new Set(Object.values(office.seats).map((seat) => seat.desk));
  for (const item of floor.items) {
    if (!owned.has(item.id)) continue;
    out.push(`<circle cx="${item.x}" cy="${item.z}" r="0.16" fill="#ff5a1f" stroke="#fff" stroke-width="0.04"/>`);
  }
  for (const zone of floor.zones) {
    if (zone.kind === 'corridor') continue;
    out.push(`<text x="${zone.rect.x + 0.15}" y="${zone.rect.z + 0.5}" font-size="0.36" font-family="sans-serif" fill="#000" fill-opacity="0.65">${escape(zone.kind)}${zone.team ? ` · ${escape(zone.team)}` : ''}</text>`);
  }
  return { body: out.join('\n'), w: bounds.w, d: bounds.d };
}

const title = (office: Office, level: number): string =>
  `${office.layout} · ${office.style} · ${office.palette} · floor ${level + 1}/${office.floors.length}`;

const page = (width: number, height: number, content: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="${Math.ceil(width)}" height="${Math.ceil(height)}" viewBox="0 0 ${width} ${height}"><rect width="100%" height="100%" fill="#22242a"/>${content}</svg>\n`;

const caption = (x: number, y: number, size: number, text: string): string =>
  `<text x="${x}" y="${y}" font-size="${size}" font-family="sans-serif" fill="#fff">${escape(text)}</text>`;

export function floorSvg(office: Office, level: number): string {
  const { body, w, d } = drawFloor(office, level);
  const width = Math.max(w + PAD * 2, 18) * SCALE;
  return page(width, (d + PAD * 2) * SCALE,
    `${caption(10, 22, 18, `${title(office, level)} · camera from the south-east (bottom right)`)}<g transform="scale(${SCALE}) translate(${PAD} ${PAD})">${body}</g>`);
}

/** A sheet of floors in a grid, all to one scale. */
export function contactSheet(offices: Office[], columns = 4): string {
  const floors = offices.flatMap((office) => office.floors.map((_, level) => ({ office, level, ...drawFloor(office, level) })));
  const cellW = Math.max(...floors.map((f) => f.w)) + 1;
  const cellD = Math.max(...floors.map((f) => f.d)) + 1.6;
  const scale = 2400 / (cellW * columns);
  const content = floors.map((f, i) => {
    const x = (i % columns) * cellW + 0.5;
    const y = Math.floor(i / columns) * cellD + 1.2;
    return `<g transform="translate(${x} ${y})">${caption(0, -0.45, 0.55, `${f.office.layout} · floor ${f.level + 1}`)}${f.body}</g>`;
  }).join('\n');
  return page(cellW * columns * scale, Math.ceil(floors.length / columns) * cellD * scale, `<g transform="scale(${scale})">${content}</g>`);
}

/** A lead and subagents, all in the project's shared team. */
export const crowd = (count: number): Team[] => [{
  id: 'main',
  members: Array.from({ length: count }, (_, i) => ({ id: `agent-${i}`, role: i === 0 ? ('lead' as const) : ('subagent' as const) })),
}];

export function writePreviews(folder: string, agents: number, seed = 1, catalog: Catalog = DEFAULT_CATALOG): Office[] {
  mkdirSync(folder, { recursive: true });
  const offices = LAYOUTS.map((layout, i) => {
    const office = generateOffice({
      seed: seed + i,
      layout: layout.id,
      style: C.STYLES[i % C.STYLES.length]!,
      palette: C.PALETTES[i % C.PALETTES.length]!.id,
    }, catalog);
    return agents > 0 ? ensureSeats(office, crowd(agents), catalog) : office;
  });
  for (const office of offices) {
    office.floors.forEach((_, level) => writeFileSync(join(folder, `${office.layout}_floor${level + 1}.svg`), floorSvg(office, level)));
  }
  writeFileSync(join(folder, 'contact_sheet.svg'), contactSheet(offices));
  return offices;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [folder, agents = '0', seed = '1', manifest] = process.argv.slice(2);
  if (!folder) {
    console.error('Usage: node tools/preview-offices.ts <folder> [agents] [seed] [manifest.json]');
    process.exit(1);
  }
  const catalog = manifest ? catalogFromManifest(JSON.parse(readFileSync(manifest, 'utf8'))) : DEFAULT_CATALOG;
  const offices = writePreviews(resolve(folder), Number(agents), Number(seed), catalog);
  console.log(`Wrote ${offices.reduce((n, o) => n + o.floors.length, 0)} floors and contact_sheet.svg to ${resolve(folder)}`);
}
