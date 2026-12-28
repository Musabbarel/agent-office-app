import type { Catalog } from '../../src/office/catalog.ts';
import { generateOffice, type Choice } from '../../src/office/generate.ts';
import { ensureSeats, type Team } from '../../src/office/grow.ts';
import { ensureRacks } from '../../src/office/racks.ts';
import { GOLDEN_TROPHY, type HistoryRecord, type TaskBoard } from '../../src/shared/extras.ts';
import { HEAT } from '../../src/shared/heat.ts';
import { type LogEntry, parseLogbook } from '../../src/shared/logbook.ts';
import type { OfficeMessage, ProjectInfo, Snapshot, SnapshotAgent } from '../../src/shared/protocol.ts';
import type { Provider } from '../../src/shared/schema.ts';
import { effectiveState, FINISHED_HOME_AFTER_MS, LOBBY_AFTER_MS } from '../../src/shared/stale.ts';
import type { WritableState } from '../../src/shared/states.ts';

const projects = [
  { id: 'pocket-planetarium', name: 'Pocket Planetarium', path: 'demo/pocket-planetarium', branch: 'main' },
  { id: 'seed-cabinet', name: 'Seed Cabinet', path: 'demo/seed-cabinet' },
  { id: 'paper-ferry', name: 'Paper Ferry', path: 'demo/paper-ferry' },
] satisfies ProjectInfo[];

const [planetarium, seeds, ferry] = projects.map(({ id }) => id) as [string, string, string];

const choices: Record<string, Choice> = {
  [planetarium]: { seed: 21, layout: 'brick_loft_island', style: 'industrial_loft', palette: 'brick_amber' },
  [seeds]: { seed: 34, layout: 'garden_u_shape', style: 'scandinavian', palette: 'sage_linen' },
  [ferry]: { seed: 89, layout: 'waterfront_two_storey', style: 'mid_century', palette: 'harbour_blue' },
};

const models: Record<Provider, Pick<SnapshotAgent, 'tool' | 'model'>> = {
  anthropic: { tool: 'claude-code', model: 'claude-sonnet-5-6' },
  openai: { tool: 'codex', model: 'gpt-6.3-astra' },
  google: { tool: 'antigravity', model: 'gemini-4-carbon' },
  opencode: { tool: 'opencode', model: 'deepseek-v4.1-flash' },
  cursor: { tool: 'cursor', model: 'claude-sonnet-5-6' },
};

interface Cue {
  id: string;
  state: WritableState;
  activity: string;
  idleFor?: number;
  waiting?: 'command' | 'result';
  busyFor?: number;
}

const lobby = LOBBY_AFTER_MS + 10_000;
const home = FINISHED_HOME_AFTER_MS + 10_000;
const hot = HEAT.bigFlameAfterMs + 60_000;

// The eight-second beats leave time for the agents to walk to their next activity.
const beats: Cue[][] = [
  [
    { id: 'prism', state: 'assigning', activity: 'Handing out jobs for the night-sky preview' },
    { id: 'orbit', state: 'coding', activity: 'Speeding up the star catalogue', busyFor: hot },
    { id: 'glint', state: 'writing', activity: 'Writing a guide to the star map' },
    { id: 'beacon', state: 'idle', activity: 'Ready for the preview briefing' },
    { id: 'ember', state: 'coding', activity: 'Drawing ten thousand stars', busyFor: hot },
    { id: 'quill', state: 'writing', activity: 'Writing captions for the planets' },
    { id: 'comet', state: 'reading', activity: 'Reading the meteor shower data' },
    { id: 'halo', state: 'coding', activity: 'Drawing the rings of Saturn' },
    { id: 'sprout', state: 'thinking', activity: 'Planning the planting calendar' },
    { id: 'moss', state: 'reading', activity: 'Checking the sample seed packets' },
    { id: 'fold', state: 'coding', activity: 'Building the route comparison' },
    { id: 'wake', state: 'running', activity: 'Checking the sample ferry timetables' },
  ],
  [
    { id: 'glint', state: 'reading', activity: 'Checking the guide against the preview' },
    { id: 'comet', state: 'coding', activity: 'Adding the August meteor shower' },
  ],
  [{ id: 'beacon', state: 'running', activity: 'Testing the sky map with keyboard controls' }],
  [
    { id: 'prism', state: 'waiting_for_user', activity: 'Should the map show constellation names by default?' },
    { id: 'moss', state: 'coding', activity: 'Sorting seed packets by planting month' },
  ],
  [
    { id: 'orbit', state: 'running', activity: 'Benchmarking the star catalogue' },
    { id: 'halo', state: 'running', activity: 'Rendering a test picture' },
  ],
  [
    { id: 'beacon', state: 'done', activity: 'Keyboard navigation checks passed' },
    { id: 'wake', state: 'done', activity: 'Waiting for a command', waiting: 'command' },
  ],
  [
    { id: 'glint', state: 'reporting', activity: 'Sharing the draft guide with the lead' },
    { id: 'sprout', state: 'writing', activity: 'Documenting how planting dates are calculated' },
  ],
  [
    { id: 'beacon', state: 'idle', activity: 'Taking a coffee break', idleFor: lobby },
    { id: 'orbit', state: 'coding', activity: 'Reducing memory use in the preview' },
    { id: 'ember', state: 'coding', activity: 'Drawing ten thousand stars', busyFor: hot },
    { id: 'quill', state: 'thinking', activity: 'Looking for a shorter caption for Jupiter' },
    { id: 'wake', state: 'idle', activity: 'Signing off after the timetable checks', idleFor: home },
  ],
  [
    { id: 'prism', state: 'thinking', activity: 'Planning a toggle for constellation names' },
    { id: 'halo', state: 'waiting_for_user', activity: 'May I replace the old Saturn picture?' },
    { id: 'comet', state: 'running', activity: 'Testing the meteor shower' },
  ],
  [
    { id: 'orbit', state: 'reporting', activity: 'Sharing the faster preview build' },
    { id: 'moss', state: 'done', activity: 'The planting calendar is ready' },
  ],
  [
    { id: 'beacon', state: 'idle', activity: 'Signed off after the preview checks', idleFor: home },
    { id: 'glint', state: 'done', activity: 'The star map guide is ready to read' },
  ],
  [
    { id: 'orbit', state: 'done', activity: 'The star catalogue benchmark passed' },
    { id: 'halo', state: 'coding', activity: 'Drawing the rings of Saturn' },
    { id: 'quill', state: 'writing', activity: 'Writing captions for the planets' },
    { id: 'wake', state: 'reading', activity: 'Checking the next set of weekend sailings' },
  ],
  [
    { id: 'prism', state: 'coding', activity: 'Adding the constellation label toggle' },
    { id: 'glint', state: 'idle', activity: 'Taking a break in the lobby', idleFor: lobby },
  ],
  [
    { id: 'orbit', state: 'idle', activity: 'Taking a break after the benchmark', idleFor: lobby },
    { id: 'sprout', state: 'done', activity: 'Waiting for a result', waiting: 'result' },
  ],
  [
    { id: 'beacon', state: 'reading', activity: 'Reviewing the constellation toggle' },
    { id: 'moss', state: 'idle', activity: 'Taking a break after the calendar release', idleFor: lobby },
  ],
  [
    { id: 'prism', state: 'assigning', activity: 'Handing out final preview checks' },
    { id: 'fold', state: 'running', activity: 'Checking route comparison on a narrow screen' },
  ],
];

export const BEAT_MS = 8_000;

const guide = `# Reading the sky map

The map opens on the sky above your chosen location. Use the arrow keys to pan and + or − to zoom.

## Preview checks

- [x] Find the North Star with the keyboard.
- [x] Reset the map to its starting view.
- [ ] Choose the default for constellation names.
`;

export const guideId = 'star-map-guide';

const tasks: Record<string, TaskBoard> = {
  [planetarium]: {
    file: 'docs/preview-checklist.md', done: 4, total: 7,
    topics: [
      { title: 'Publish the night-sky preview', done: 2, total: 4, pinned: true },
      { title: 'Write the star map guide', done: 2, total: 3, pinned: false },
    ],
  },
  [seeds]: {
    file: 'docs/calendar-checklist.md', done: 1, total: 3,
    topics: [{ title: 'Build the planting calendar', done: 1, total: 3, pinned: true }],
  },
  [ferry]: {
    file: 'docs/route-checklist.md', done: 2, total: 4,
    topics: [{ title: 'Compare weekend routes', done: 2, total: 4, pinned: true }],
  },
};

const date = (ms: number) => new Date(ms).toISOString();

export function createStory(start: number, catalog: Catalog) {
  const at = date(start);
  const offices = new Map<string, OfficeMessage>();
  const agents: Record<string, SnapshotAgent[]> = {};
  const history: Record<string, HistoryRecord[]> = {};
  const diaries: Record<string, LogEntry[]> = {};
  let beat = 0;

  function add(project: string, id: string, name: string, provider: Provider, title: string, parent_id: string | null = null, model = models[provider].model, golden?: true) {
    (agents[project] ??= []).push({
      id, name, provider, ...models[provider], model, ...(golden && { golden }), title, project, parent_id, team_id: null,
      role: parent_id ? 'subagent' : 'lead', state: 'idle', activity: '', updated_at: at, worked_at: at, busy_since: null,
    });
  }

  add(planetarium, 'prism', 'Prism', 'anthropic', 'Prepare the night-sky preview', null, 'claude-opus-5-6');
  add(planetarium, 'orbit', 'Arthur Morgan', 'openai', 'Speed up the star catalogue', 'prism', models.openai.model, true);
  add(planetarium, 'glint', 'Glint', 'google', 'Write the star map guide', 'prism');
  add(planetarium, 'beacon', 'Beacon', 'anthropic', 'Check keyboard navigation', 'prism');
  add(planetarium, 'ember', 'Ember', 'openai', 'Draw the Milky Way', 'prism', 'gpt-6.3-sol');
  add(planetarium, 'quill', 'Quill', 'anthropic', 'Write the planet captions', 'prism', 'claude-haiku-5-5');
  add(planetarium, 'comet', 'Comet', 'opencode', 'Add the meteor showers', 'prism');
  add(planetarium, 'halo', 'Halo', 'cursor', 'Draw the rings of Saturn', 'prism');
  add(seeds, 'sprout', 'Sprout', 'google', 'Plan the planting calendar');
  add(seeds, 'moss', 'Moss', 'openai', 'Sort the seed packets', 'sprout');
  add(ferry, 'fold', 'Fold', 'openai', 'Compare weekend ferry routes');
  add(ferry, 'wake', 'Wake', 'anthropic', 'Verify weekend timetables', 'fold');

  // Two of the first office work apart from the others, each on a branch of its own.
  for (const agent of agents[planetarium]!) {
    if (agent.id === 'ember') Object.assign(agent, { branch: 'feature/milky-way', worktree: true });
    if (agent.id === 'halo') Object.assign(agent, { branch: 'feature/saturn-rings', worktree: true });
  }

  for (const [project, [lead]] of Object.entries(agents)) {
    history[project] = [{
      t: date(start - 12 * 60_000), id: lead!.id, name: lead!.name,
      state: 'running', activity: 'Passed the first preview checks', event: 'tests_passed',
    }];
    diaries[project] = parseLogbook(`## ${at.slice(0, 16).replace('T', ' ')}
- Agent: ${lead!.model}
- Started by: Preview team
- Work: The first checks passed. Next up: ${lead!.title}.

${tasks[project]!.topics.map(({ title }) => `- ${title}`).join('\n')}
`);
  }

  const trophies = Object.fromEntries(projects.map(({ id }) => [
    id, [{ id: 'tests-1', title: 'First green test run', at: history[id]![0]!.t },
      ...(id === planetarium ? [{ ...GOLDEN_TROPHY, at }] : [])],
  ]));

  function advance(now: number): void {
    for (const cue of beats[beat]!) {
      for (const list of Object.values(agents)) {
        const i = list.findIndex(({ id }) => id === cue.id);
        if (i < 0) continue;
        const agent = list[i]!;
        const updated_at = date(now);
        const worked_at = date(now - (cue.idleFor ?? 0));
        const working = !['idle', 'done', 'waiting_for_user'].includes(cue.state);
        const busy_since = working ? (cue.busyFor ? date(now - cue.busyFor) : agent.busy_since ?? updated_at) : null;
        const next = { ...agent, waiting: cue.waiting, state: cue.state, activity: cue.activity, updated_at, worked_at, busy_since };
        list[i] = next;
        const records = history[agent.project]!;
        records.push({ t: updated_at, id: agent.id, name: agent.name, state: effectiveState(next, now), activity: cue.activity });
        if (records.length > 300) records.shift();
        break;
      }
    }
    beat = (beat + 1) % beats.length;
  }

  advance(start);

  function snapshot(): Snapshot {
    return {
      type: 'snapshot', projects, agents: Object.fromEntries(Object.entries(agents).map(([id, list]) => [id, [...list]])),
      tasks, trophies, logbooks: Object.fromEntries(projects.map(({ id }) => [id, 'demo-1'])),
      assets: { logos: ['anthropic.svg', 'openai.svg', 'google.svg', 'opencode.svg', 'cursor.svg'], models: [] },
      servers: {
        [planetarium]: [
          { id: 'preview', name: 'Sky map preview', port: 5173, started_at: at, agent_id: 'orbit', rack: 1 },
          { id: 'catalogue', name: 'Star catalogue service', port: 8080, started_at: at, agent_id: 'orbit', rack: 2 },
        ],
      },
      documents: {
        [planetarium]: [{
          id: guideId, path: 'docs/star-map-guide.md', title: 'star-map-guide.md', kind: 'md',
          size: new TextEncoder().encode(guide).length, changed_at: at, agent_id: 'glint',
        }],
      },
    };
  }

  function office(project: string, replace = false): OfficeMessage | undefined {
    const initial = choices[project];
    if (!Object.hasOwn(choices, project) || !initial) return;
    const previous = offices.get(project);
    if (previous && !replace) return previous;
    let choice = initial;
    if (replace) {
      let seed = Math.floor(Math.random() * 0x80000000);
      if (seed === (previous?.office.seed ?? initial.seed)) seed++;
      choice = { seed };
    }
    const team: Team = { id: 'main', members: agents[project]!.map(({ id, role }) => ({ id, role })) };
    const room = ensureSeats(generateOffice(choice, catalog), [team], catalog);
    const message: OfficeMessage = {
      type: 'office', project, version: String(choice.seed),
      office: ensureRacks(room, project === planetarium ? 2 : 0, catalog),
    };
    offices.set(project, message);
    return message;
  }

  return { snapshot, office, advance, history, diaries, document: (project: string, id: string | null) =>
    project === planetarium && id === guideId ? guide : undefined };
}
