import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { build } from 'vite';
import { expect, test } from 'vitest';
import { catalogFromManifest } from '../src/office/catalog.ts';
import { racksIn } from '../src/office/racks.ts';
import { officeSchema } from '../src/office/schema.ts';
import { heat } from '../src/shared/heat.ts';
import type { ServerMessage } from '../src/shared/protocol.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import { effectiveState, idleSince, LOBBY_AFTER_MS } from '../src/shared/stale.ts';
import { fetchFromStory } from '../web/demo/connection.ts';
import { BEAT_MS, createStory } from '../web/demo/story.ts';

const manifest = JSON.parse(readFileSync(new URL('../assets/models/manifest.json', import.meta.url), 'utf8'));
const catalog = catalogFromManifest(manifest);
const start = Date.parse('2026-12-28T10:00:00Z');

test('the browser story sends valid offices and agent statuses throughout the shift', () => {
  const story = createStory(start, catalog);
  const initial: ServerMessage = story.snapshot();
  const first = initial.projects[0]!.id;
  const room = story.office(first)!;
  expect(room.office).toMatchObject({
    seed: 21, layout: 'brick_loft_island', style: 'industrial_loft', palette: 'brick_amber', theme: { surroundings: 'city' },
  });
  expect(initial.projects).toHaveLength(3);
  for (const project of initial.projects) {
    const message: ServerMessage = story.office(project.id)!;
    expect(message).toMatchObject({ type: 'office', project: project.id });
    expect(officeSchema.safeParse(message.office).success).toBe(true);
    expect(Object.keys(message.office.seats)).toEqual(initial.agents[project.id]!.map(({ id }) => id));
    expect(story.office(project.id)).toBe(message);
  }
  const replacement = story.office(first, true)!;
  expect(replacement.office.seed).not.toBe(room.office.seed);
  expect(replacement.version).not.toBe(room.version);
  expect(officeSchema.safeParse(replacement.office).success).toBe(true);
  expect(story.office('constructor')).toBeUndefined();
  expect(initial.servers![first]!.map(({ rack }) => rack).every((rack) => racksIn(room.office).some((item) => item.rack === rack))).toBe(true);
  expect(initial.agents[first]!.some(({ busy_since }) => heat(busy_since, start).flame > 0)).toBe(true);

  const states = new Set<string>();
  let lobby = false;
  for (let beat = 0; beat < 16; beat++) {
    const now = start + beat * BEAT_MS;
    if (beat) story.advance(now);
    const { agents } = story.snapshot();
    for (const agent of Object.values(agents).flat()) {
      expect(agentStatusSchema.safeParse(agent).success).toBe(true);
      const state = effectiveState(agent, now);
      states.add(state);
      lobby ||= state === 'idle' && now - idleSince(agent) >= LOBBY_AFTER_MS;
    }
  }
  for (const state of ['assigning', 'waiting_for_user', 'done', 'home']) expect(states.has(state)).toBe(true);
  expect(lobby).toBe(true);
  expect(effectiveState(story.snapshot().agents[first]!.find(({ id }) => id === 'beacon')!, start + 15 * BEAT_MS)).toBe('reading');
});

test('the demo serves the logbook, document, report history and settings from memory', async () => {
  const story = createStory(start, catalog);
  const snapshot = story.snapshot();
  const project = snapshot.projects[0]!.id;
  const guide = snapshot.documents![project]![0]!;
  const api = (path: string, init?: RequestInit) => fetchFromStory(story, `/api/${path}`, init);

  expect(await api(`logbook/${project}?q=checks&limit=1`).json()).toMatchObject({ total: 1, more: false });
  expect(await api(`logbook/${project}?q=unknown`).json()).toMatchObject({ total: 0 });
  expect(await api(`document/${project}?id=${guide.id}`).text()).toContain('# Reading the sky map');
  expect(api(`document/${project}?id=unknown`).status).toBe(404);
  expect(await api(`history/${project}?since=${new Date(start).toISOString()}`).json()).toHaveLength(snapshot.agents[project]!.length);
  expect(await api('settings').json()).toEqual({ openWithT3: false, checkUpdates: false });
  expect(await api('settings', { method: 'PUT', body: '{"checkUpdates":true}' }).json()).toMatchObject({ checkUpdates: true });
  expect(await api('settings').json()).toMatchObject({ checkUpdates: true });
  expect(api('settings', { method: 'PUT', body: '{"checkUpdates":false}' }).ok).toBe(true);
});

test('the demo build carries the office assets and uses paths relative to the page', async () => {
  const output = mkdtempSync(join(tmpdir(), 'office-demo-build-'));
  try {
    await build({ mode: 'demo', logLevel: 'silent', build: { outDir: output, emptyOutDir: true } });
    const paths = [
      'index.html', 'assets/models/manifest.json',
      ...readdirSync(join(output, 'static')).map((file) => `static/${file}`),
    ];
    for (const path of paths) {
      const content = readFileSync(join(output, path), 'utf8');
      expect(content.includes('localhost'), path).toBe(false);
      expect(/["'`(=]\s*\/assets\//.test(content), path).toBe(false);
    }
    expect(existsSync(join(output, 'assets/textures/plaster_color.webp'))).toBe(true);
    expect(existsSync(join(output, 'assets/logos/anthropic.svg'))).toBe(true);
    const html = readFileSync(join(output, 'index.html'), 'utf8');
    expect(html).toContain('This is a demo with made-up agents');
    expect(html).toMatch(/src="\.\/static\/[^"]+\.js"/);
  } finally {
    rmSync(output, { recursive: true, force: true });
  }
}, 30_000);
