import { createAmbience, loadAmbience, saveAmbience } from './ambience.ts';
import './style.css';
import type { OfficeMessage, Snapshot } from '../src/shared/protocol.ts';
import { effectiveState } from '../src/shared/stale.ts';
import { GOLDEN_TROPHY } from '../src/shared/extras.ts';
import { surprisePreview } from './chatgpt3.ts';
import { STATES } from '../src/shared/states.ts';
import { createBubble } from './bubble.ts';
import { documentsOf, isUnread, loadMarks, markRead, ownerOf, saveMarks } from './documents.ts';
import { createDrawer, openDrawer } from './drawer.ts';
import { renderLogbook, setupLogbook } from './logbook.ts';
import { connect } from './connection.ts';
import { setAnimations } from './motion.ts';
import { createNotifier, unlockChime } from './notify.ts';
import { setupNewOffice } from './new-office.ts';
import { titleOf } from './labels.ts';
import { Office } from './office.ts';
import { setupReader } from './reader.ts';
import { fetchReport } from './report.ts';
import { renderTasks, renderTrophies } from './shelf.ts';
import { loadSettings, saveSettings, type Settings, SETTINGS_KEY } from './settings.ts';
import { setupSettings } from './settings-panel.ts';
import { createVersionReload, setupUpdateNotice } from './update.ts';
import type { Visible } from './visible.ts';
import { unlockVoice } from './voice.ts';
import {
  byId, type ProjectRow, renderDetails, renderDocuments, renderServer, renderHint, renderList, renderProjects, renderSummary, reorderProjects, setupProjects,
} from './ui.ts';

let snapshot: Snapshot | null = null;
let current = '';
let selected: string | null = null;
let selectedServer: string | null = null;
const marks = loadMarks();
let agents: Visible[] = [];

let message: OfficeMessage | undefined;
let settings: Settings = loadSettings();
const preview = surprisePreview(location.search);
// Before the office: it asks on the way up.
setAnimations(settings.animations);

const ambience = createAmbience();
const office = new Office(
  byId('stage'), byId('scene'), byId('labels'),
  { pick: (id) => select(id, true), open: (id) => void report(id), server: selectServer, document: openDocument,
    thing: (thing) => {
      if (thing === 'logbook') return openDrawer('left', 'logbook');
      openDrawer('right', thing);
      if (thing === 'tasks') byId('pane-tasks').scrollIntoView({ block: 'nearest' });
    },
  },
  showFloors, settings,
);
const reader = setupReader((project, document) => {
  markRead(marks, project, document);
  saveMarks(marks);
  render();
});
const bubble = createBubble(byId('stage'), office);

/** Matches the phone layout in style.css. */
const NARROW = 640;

function fromHash(): string {
  try {
    return decodeURIComponent(location.hash.slice(1));
  } catch {
    return '';
  }
}

const isWaiting = (v: Visible): boolean => STATES[v.state].group === 'waiting';
let everyone = new Map<string, Visible[]>();

function render(): void {
  if (!snapshot) return;
  const now = Date.now();
  everyone = new Map(snapshot.projects.map((p) => [
    p.id,
    (snapshot!.agents[p.id] ?? []).map((agent) => {
      const state = effectiveState(agent, now);
      // On hold the file or the server still says what it did last; the state says it better.
      return { agent: STATES[state].group === 'hold' ? { ...agent, activity: STATES[state].label } : agent, state };
    }),
  ]));
  const projects: ProjectRow[] = snapshot.projects.map(({ id, name, path }) => {
    const present = everyone.get(id)!.filter((v) => v.state !== 'home');
    return { id, name, path, active: present.length, waiting: present.some(isWaiting) };
  });
  const wanted = everyone.has(fromHash()) ? fromHash() : '';
  const fallback = (projects.find((p) => p.waiting) ?? projects.find((p) => p.active) ?? projects[0])?.id ?? '';
  const next = wanted || (everyone.has(current) ? current : fallback);
  if (!wanted && location.hash) {
    history.replaceState(null, '', next ? `#${encodeURIComponent(next)}` : location.pathname + location.search);
  }
  if (next !== current) {
    current = next;
    selected = selectedServer = null;
    office.select(null);
    bubble.close();
  }
  agents = everyone.get(current) ?? [];
  server.open(current);
  if (selected && !agents.some((v) => v.agent.id === selected)) selected = null;
  const { logos } = snapshot.assets;
  office.select(selected);
  const servers = snapshot.servers?.[current] ?? [];
  const documents = snapshot.documents?.[current] ?? [];
  const unread = (d: (typeof documents)[number]): boolean => isUnread(marks, current, d);
  if (selectedServer && !servers.some((s) => s.id === selectedServer)) selectedServer = null;
  const withSurprises = settings.surprises !== false;
  const previewCandidates = withSurprises && preview === 'golden'
    ? agents.filter(({ agent, state }) => state !== 'home' && message?.office.seats[agent.id]?.floor === 0)
    : [];
  const previewAgent = (previewCandidates.find(({ agent }) => agent.golden) ?? previewCandidates[0])?.agent.id;
  const displayed = agents.map((v) => v.agent.id === previewAgent
    ? { ...v, agent: { ...v.agent, name: 'Arthur Morgan', golden: true as const } }
    : !withSurprises && v.agent.golden ? { ...v, agent: { ...v.agent, golden: undefined } } : v);
  const trophies = snapshot.trophies?.[current]?.filter((trophy) => withSurprises || trophy.id !== GOLDEN_TROPHY.id);
  office.show(current, message, logos, {
    servers, documents, everyone: displayed, unread, branch: snapshot.projects.find((p) => p.id === current)?.branch,
    tasks: snapshot.tasks?.[current], trophies, logbook: snapshot.logbooks?.[current],
  });
  reader.update(current, documents);
  renderProjects(projects, current);
  newOffice.update();
  const waiting = [...everyone.values()].flat().filter(isWaiting).length;
  renderSummary(agents, waiting);
  const here = agents.filter(isWaiting).length;
  left.alert(waiting > here);
  right.alert(here > 0);
  renderLogbook(current, snapshot.logbooks?.[current], left.open, logos);
  renderList(displayed, logos, selected, (id) => {
    uncover();
    select(id, true);
  }, snapshot.projects.find((p) => p.id === current)?.branch);
  renderDetails(displayed.find((v) => v.agent.id === selected), displayed, logos);
  renderDocuments(selected ? documentsOf(selected, documents, agents) : [], unread, openDocument);
  renderServer(servers.find((s) => s.id === selectedServer), agents);
  renderTasks(byId('pane-tasks'), snapshot.tasks?.[current]);
  renderTrophies(byId('pane-trophies'), trophies);
  ambience.set({ typing: agents.filter((v) => v.state === 'coding' || v.state === 'writing').length, rain: office.rain() });
  renderHint(snapshot.projects.find((p) => p.id === current), agents.length === 0);
  notify(snapshot.projects.flatMap((p) => everyone.get(p.id)!.map(({ agent, state }) => ({
    project: p.id, projectName: p.name, id: agent.id, name: agent.name, title: titleOf(agent), state, updated_at: agent.updated_at,
  }))));
  updateNotice.show(snapshot.update);
}

function selectServer(id: string | null): void {
  selectedServer = id;
  selected = null;
  render();
}

function openDocument(id: string): void {
  const found = snapshot?.documents?.[current]?.find((d) => d.id === id);
  if (!found) return;
  const author = found.agent_id ? agents.find((v) => v.agent.id === ownerOf(found, agents))?.agent.name : '';
  reader.show(current, found, author ?? '');
}

function select(id: string | null, focus: boolean): void {
  selected = id;
  selectedServer = null;
  render();
  if (id && focus) office.focus(id);
}

function openProject(id: string): void {
  location.hash = encodeURIComponent(id);
  render();
}

/** Selects the next agent that waits for the user, in this office first, then in the others. */
function jumpToWaiting(): void {
  const all = [...everyone].flatMap(([project, list]) => list.filter(isWaiting).map((v) => ({ project, id: v.agent.id })));
  if (!all.length) return;
  uncover();
  const at = all.findIndex((w) => w.project === current && w.id === selected);
  const here = all.find((w) => w.project === current);
  const next = at < 0 && here ? here : all[(at + 1) % all.length]!;
  if (next.project !== current) openProject(next.project);
  select(next.id, true);
}

/** The lead tells what happened in its project. */
async function report(id: string): Promise<void> {
  const lead = agents.find((v) => v.agent.id === id && v.agent.role === 'lead')?.agent;
  if (!lead) return;
  unlockVoice();
  const project = current;
  const lines = await fetchReport(project, lead, agents, snapshot?.trophies?.[project]?.filter((trophy) => trophy.id !== GOLDEN_TROPHY.id) ?? []);
  if (project === current) bubble.say(id, lead.name, lines);
}

function reportInsets(): void {
  // A drawer over most of a narrow window is not something to frame around.
  const covered = (side: typeof left, id: string): number =>
    !side.open || innerWidth < NARROW ? 0 : byId(id).offsetWidth;
  office.setInsets?.({
    top: byId('bar').getBoundingClientRect().bottom, right: covered(right, 'right'), bottom: 0, left: covered(left, 'left'),
  });
}
addEventListener('resize', reportInsets);

// Closed until asked for; each drawer remembers its own state.
function drawerChanged(open: boolean): void {
  if (open) {
    // On a narrow window the details card would lie under the drawer.
    if (innerWidth < NARROW) select(null, false);
    reorderProjects();
  }
  reportInsets();
  render();
}
const left = createDrawer('left', drawerChanged);
const right = createDrawer('right', drawerChanged);
setupLogbook(render);

/** On a narrow window a drawer covers the office, so picking something closes it. */
function uncover(): void {
  if (innerWidth >= NARROW) return;
  left.set(false, false);
  right.set(false, false);
}

/** The floor switch, only for offices with an upper floor. */
function showFloors(count: number, floor: number): void {
  byId('floors').hidden = count < 2;
  byId('floors').querySelectorAll('button').forEach((button, i) => button.setAttribute('aria-pressed', String(i === floor)));
}
byId('floors').querySelectorAll('button').forEach((button, i) => (button.onclick = () => office.setFloor(i)));

const panel = setupSettings(() => settings, () => office.stats(), (next) => {
  settings = next;
  saveSettings(next);
  setAnimations(next.animations);
  office.apply(next);
  render();
});
const notify = createNotifier({
  wanted: () => settings,
  current: () => current,
  open: (project, agent) => {
    uncover();
    openProject(project);
    select(agent, true);
  },
});
// Another tab changed the settings.
addEventListener('storage', (e) => {
  if (e.key !== null && e.key !== SETTINGS_KEY) return;
  settings = loadSettings();
  setAnimations(settings.animations);
  office.apply(settings);
  render();
});
// After a reload the chime, too, needs one gesture before it may play.
addEventListener('pointerdown', () => settings.sound && unlockChime(), true);
addEventListener('keydown', () => settings.sound && unlockChime(), true);

// Office sounds: off until asked for; a browser lets them start only at a click or a key.
const sounds = byId('sounds');
let soundOn = loadAmbience();
sounds.setAttribute('aria-pressed', String(soundOn));
sounds.onclick = () => {
  soundOn = !soundOn;
  saveAmbience(soundOn);
  sounds.setAttribute('aria-pressed', String(soundOn));
  if (soundOn) ambience.start();
  else ambience.stop();
};
const wake = (e: Event): void => {
  removeEventListener('pointerdown', wake, true);
  removeEventListener('keydown', wake, true);
  // The button itself decides for a click on it.
  if (soundOn && !sounds.contains(e.target as Node)) ambience.start();
};
addEventListener('pointerdown', wake, true);
addEventListener('keydown', wake, true);

byId('close').onclick = () => select(null, false);
byId('server-close').onclick = () => select(null, false);
byId('report').onclick = () => void (selected && report(selected));
byId('next-waiting').onclick = jumpToWaiting;
setupProjects((id) => {
  uncover();
  openProject(id);
});
byId('reset').onclick = () => office.reset();
addEventListener('keydown', (e) => {
  // The reader is a dialog and closes itself.
  if (e.ctrlKey || e.metaKey || e.altKey || reader.open) return;
  // The settings panel closes itself first, then a question takes its "no".
  if (e.key !== 'Escape' || panel.open || newOffice.cancel()) return;
  // A filled search field takes the first Escape to empty itself.
  if ((e.target as HTMLInputElement).type === 'search' && (e.target as HTMLInputElement).value) return;
  // The drawer in use first, then the other, then the selection.
  const open = [right, left].filter((d) => d.open);
  const drawer = open.find((d) => d.holdsFocus()) ?? open[0];
  if (drawer) drawer.set(false);
  else select(null, false);
});
addEventListener('hashchange', render);

const updateNotice = setupUpdateNotice();
const checkReload = createVersionReload(
  (() => {
    try {
      return sessionStorage;
    } catch {
      return null;
    }
  })(),
  () => location.reload(),
);

const server = connect((s) => {
  if (checkReload(s.version)) return;
  snapshot = s;
  render();
}, (o) => {
  message = o;
  render();
}, (online) => {
  byId('conn').hidden = online;
  newOffice.update();
});
const newOffice = setupNewOffice(
  () => ({
    project: current,
    seed: message?.project === current ? message.office.seed : undefined,
    online: byId('conn').hidden === true,
  }),
  (project) => server.newOffice(project),
);
// Agents go idle and go home with time alone, and relative times tick.
setInterval(render, 1000);
