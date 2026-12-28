// The office on screen: feeds the 3D scene from the server's office and keeps the HTML labels on the agents.
import { heat } from '../src/shared/heat.ts';
import type { LocalServer, OfficeDocument, OfficeMessage } from '../src/shared/protocol.ts';
import { teamOf } from '../src/shared/schema.ts';
import { idleSince } from '../src/shared/stale.ts';
import { STATES } from '../src/shared/states.ts';
import { type ChoreoAgent, type ChoreoPose, Choreography } from './choreography.ts';
import { playCritter } from './critter-sounds.ts';
import { type Critter, Critters } from './critters.ts';
import { deskStacks } from './documents.ts';
import { fillLabel, fillRackLabel, type Label, otherBranch, placeLabels, titleOf } from './labels.ts';
import { deskSpot, sceneOf, shelfOn } from './office-scene.ts';
import { pieceOf } from '../src/office/catalog.ts';
import { GOLDEN_TROPHY, type Trophy, TROPHIES, type TaskBoard } from '../src/shared/extras.ts';
import { onMotionChange, reducedMotion } from './motion.ts';
import { type Burning, LABEL_LIFT } from './scene/flames.ts';
import { type BookProp, type LogbookProp, OfficeScene, type RackProp, type ScreenProp, SEAT_HEIGHT } from './scene/index.ts';
import type { SceneAgentInput } from './scene/types.ts';
import type { Settings } from './settings.ts';
import { ChildrenView } from './children-view.ts';
import { ClickCount, type Rect } from './surprises.ts';
import type { Visible } from './visible.ts';
import { BOOK_HEIGHT, FILE_HEIGHT } from './scene/props.ts';
import { surprisePreview, visitKey, Visitor as ChatGpt3 } from './chatgpt3.ts';
import { VisitorCard } from './visitor-card.ts';
import { LOGBOOK_SIZE } from './scene/things.ts';

/** Zoomed further out than this (pixels per metre), only the selected and waiting agents keep their text. */
const COMPACT_ZOOM = 24;
const FADE_MS = 200;
/** `?surprise=giant` starts one after these seconds, to look at it. */
const TRY_SECONDS = 5;

const rank = (id: string): number => TROPHIES.find((t) => t.id === id)?.count ?? 0;

interface Actor {
  label: Label;
  content: string;
  priority: number;
  heat: number;
  /** How far the label sits above the head, for the flame below it. */
  lift: number;
}

/** What an agent looks like, wherever the choreography has it. */
interface Look {
  visible: Visible;
  status: SceneAgentInput['status'];
  red: number;
  flame: ReturnType<typeof heat>['flame'];
  content: string;
  priority: number;
  phase: number;
}

const FLAME_SIZE = { 1: 'small', 2: 'big' } as const;

/** What stands in the office besides the agents. */
export interface OfficeExtras {
  servers: readonly LocalServer[];
  documents: readonly OfficeDocument[];
  /** Everybody of the project, at home too: an author at home has no books on the desk. */
  everyone: readonly Visible[];
  unread: (document: OfficeDocument) => boolean;
  tasks?: TaskBoard;
  trophies?: readonly Trophy[];
  /** Changes when the logbook does; absent without one. */
  logbook?: string;
  /** Branch of the project's main checkout, when known. */
  branch?: string;
}

/** What a click in the office can ask for. */
export interface OfficeEvents {
  pick: (agent: string | null) => void;
  open: (agent: string) => void;
  server: (id: string) => void;
  document: (id: string) => void;
  thing: (thing: 'logbook' | 'tasks' | 'trophies') => void;
}

export class Office {
  private scene: OfficeScene | null = null;
  private stage: HTMLElement;
  private canvas: HTMLElement;
  private labels: HTMLElement;
  private actors = new Map<string, Actor>();
  private choreography = new Choreography({ seed: 1, reducedMotion: reducedMotion() });
  private looks = new Map<string, Look>();
  /** Time of the last poses, in seconds; what moved then needs another frame. */
  private posed = 0;
  /** Floor each agent in the office was last seen on. */
  private floorOf = new Map<string, number>();
  private walking = new Set<string>();
  /** The cat and the mascots of the project on show. */
  private critters: Critters | null = null;
  private crittersOf = '';
  private withCritters = true;
  private critterDue: number | null = null;
  private onShow: readonly Critter[] = [];
  private surprises = true;
  private clicks = new ClickCount();
  private children: ChildrenView;
  private labelRects: Rect[] = [];
  /** When to make a mascot giant because the address asks for it. */
  private tryGiant: number | null = null;
  private poses: ChoreoPose[] = [];
  private readonly preview = surprisePreview(location.search);
  private chatGpt3: ChatGpt3 | null = null;
  private visitorCard: VisitorCard | null = null;
  private visitorKey = '';
  private visitorVersion = '';
  private visitorDue: number | null = null;
  private visitorVisible = false;
  private readonly shinyNames = new Set<string>();
  private extras: OfficeExtras = { servers: [], documents: [], everyone: [], unread: () => false };
  private racks = new Map<string, { label: Label; content: string; rack: RackProp }>();
  private logos: string[] = [];
  /** The trophy shelf of this floor, for trophies and clicks. */
  private shelf: { id: string; x: number; y: number; z: number; rotation: number; width: number; height: number } | null = null;
  private message: OfficeMessage | null = null;
  private floor = 0;
  /** `version|floor` of what the scene was last given, and of what it has finished showing. */
  private wanted = '';
  private shown = '';
  /** `project|floor` of the camera's last fit. */
  private framed = '';
  /** Some office has been on screen; before that, a stored picture may show as early as it likes. */
  private drawn = false;
  /** Seed of the office in the picture: a new office's agents must not stand in the old one. */
  private shownSeed: number | undefined;
  private selected: string | null = null;
  private pendingFocus: string | null = null;
  private touched = false;
  private placed = '';
  private onFloors: (count: number, floor: number) => void;

  constructor(
    stage: HTMLElement, canvas: HTMLElement, labels: HTMLElement,
    events: OfficeEvents,
    onFloors: (count: number, floor: number) => void, settings: Settings,
  ) {
    this.stage = stage;
    this.canvas = canvas;
    this.labels = labels;
    this.onFloors = onFloors;
    const asked = new URLSearchParams(location.search).get('surprise');
    const now = performance.now() / 1000;
    if (asked === 'giant') this.tryGiant = now + TRY_SECONDS;
    this.children = new ChildrenView(labels, asked);
    try {
      const { quality, critters = true, surprises = true, ...effects } = settings;
      this.withCritters = critters;
      this.surprises = surprises;
      this.scene = new OfficeScene(canvas, { quality: quality ?? 'auto', effects });
    } catch (error) {
      console.error(error);
      stage.classList.add('no-webgl');
      return;
    }
    void this.scene.ready().then(() => this.place());
    this.visitorCard = new VisitorCard(stage, labels, (action) => {
      this.chatGpt3?.act(action, performance.now() / 1000, Date.now(), reducedMotion());
      this.stepVisitor();
    });
    this.listen(events);
    addEventListener('storage', (event) => {
      if (this.preview || !this.message || (event.key !== null && event.key !== visitKey(this.message.project))) return;
      this.chatGpt3 = null;
      this.houseVisitor();
      this.stepVisitor();
    });
    new ResizeObserver(() => {
      this.scene!.resize();
      if (!this.touched) this.scene!.fitView();
    }).observe(stage);
    onMotionChange(() => {
      this.choreography.setReducedMotion(reducedMotion());
      this.critters?.setReducedMotion(reducedMotion());
      this.draw();
    });
    const follow = (): void => {
      // Walks and breaks happen between two messages: a new frame while something moves, none otherwise.
      const next = this.choreography.nextMove(this.posed);
      const now = performance.now() / 1000;
      if ((next !== null && next <= now) || (this.children.nextMove !== null && this.children.nextMove <= now) || (this.children.due(now) && this.inPicture())) this.draw();
      else if (this.critterDue !== null && this.critterDue <= performance.now() / 1000) this.stepCritters();
      if (this.tryGiant !== null && now >= this.tryGiant) this.startTrial(now);
      if (this.visitorDue !== null && this.visitorDue <= now) this.stepVisitor();
      this.positionLabels();
      if (this.scene) this.children.position(this.scene, this.stage, this.labelRects);
      if (this.visitorVisible) this.visitorCard?.position(this.scene?.visitorPosition() ?? null, this.stage);
      requestAnimationFrame(follow);
    };
    requestAnimationFrame(follow);
  }

  /** Reconciles the scene with the visible agents of one project. Cheap when nothing changed. */
  show(project: string, office: OfficeMessage | undefined, logos: string[], extras: OfficeExtras): void {
    const next = office?.project === project ? office : null;
    if (next?.project !== this.message?.project || next?.office.seed !== this.message?.office.seed) this.children.reset();
    if (next?.project !== this.message?.project) {
      this.floor = 0;
      this.scene?.clearSparkles();
      this.touched = false;
      this.wanted = this.shown = this.framed = '';
    }
    // Another seed is another office: back to the first floor, framed anew.
    else if (next && this.message && next.office.seed !== this.message.office.seed) {
      this.floor = 0;
      this.touched = false;
      this.pendingFocus = null;
    }
    this.message = next;
    this.logos = logos;
    this.extras = extras;
    this.update();
  }

  select(id: string | null): void {
    const changed = id !== this.selected;
    this.selected = id;
    for (const [agentId, actor] of this.actors) this.mark(agentId, actor);
    this.placed = '';
    // Picking somebody on the other floor goes there.
    const floor = id && changed ? this.floorWith(id) : undefined;
    if (floor !== undefined && floor !== this.floor) this.setFloor(floor);
  }

  private floorWith(id: string): number | undefined {
    return this.floorOf.get(id) ?? this.message?.office.seats[id]?.floor;
  }

  setFloor(floor: number): void {
    if (floor !== this.floor) this.critters?.endGiant();
    this.floor = floor;
    this.scene?.clearSparkles();
    this.touched = false;
    this.update();
  }

  /** Where a speech bubble points: the top of the agent's label, in stage pixels. */
  screenPosition(id: string): { x: number; y: number } | null {
    const element = this.actors.get(id)?.label.element;
    if (!element || element.hidden) return null;
    const box = element.getBoundingClientRect();
    const stage = this.stage.getBoundingClientRect();
    return { x: box.left + box.width / 2 - stage.left, y: box.top - stage.top };
  }

  focus(id: string): void {
    const floor = this.floorWith(id);
    if (floor !== undefined && floor !== this.floor) this.setFloor(floor);
    this.pendingFocus = id;
    this.applyFocus();
  }

  reset(): void {
    this.touched = false;
    this.pendingFocus = null;
    this.scene?.reset();
  }

  setInsets(insets: { top: number; right: number; bottom: number; left: number }): void {
    this.scene?.setInsets(insets);
  }

  /** Applies the owner's settings at once. */
  apply({ quality, critters = true, surprises = true, ...effects }: Settings): void {
    if (critters !== this.withCritters) {
      this.withCritters = critters;
      this.houseCritters();
      this.stepCritters();
    }
    if (surprises !== this.surprises) {
      this.surprises = surprises;
      if (!surprises) {
        this.scene?.clearSparkles();
        this.critters?.endGiant();
      }
      this.houseVisitor();
      this.draw();
    }
    this.scene?.setQuality(quality ?? 'auto');
    this.scene?.setEffects(effects);
  }

  /** How much it rains on the office, 0..1. */
  rain(): number {
    return this.scene?.rain ?? 0;
  }

  /** What the scene is doing with the settings right now, `null` without 3D. */
  stats(): ReturnType<OfficeScene['getStats']> | null {
    return this.scene?.getStats() ?? null;
  }

  private update(): void {
    const { scene, message } = this;
    const floors = message?.office.floors.length ?? 0;
    this.floor = Math.min(this.floor, Math.max(0, floors - 1));
    this.onFloors(scene ? floors : 0, this.floor);
    if (scene && message) {
      const key = `${message.version}|${this.floor}`;
      if (key !== this.wanted) this.load(scene, message, key);
    }
    // Until its picture is drawn, another project or floor must not stand in for this one.
    const view = `${message?.project}|${this.floor}`;
    const stale = !message || (this.framed !== '' && (this.framed !== view || this.shown === ''));
    this.canvas.style.visibility = stale && this.drawn ? 'hidden' : '';
    this.place();
  }

  private load(scene: OfficeScene, { project, office }: OfficeMessage, key: string): void {
    const view = `${project}|${this.floor}`;
    const fit = view !== this.framed || !this.touched;
    // Another project or floor: its agents must not stand in the old picture.
    if (view !== this.framed) this.shown = '';
    this.framed = view;
    this.wanted = key;
    const floor = this.floor;
    void scene.assets.loadManifest()
      .then(() => scene.setOffice(sceneOf(office, floor, (name) => scene.assets.getManifestEntry(name) ?? undefined), fit))
      .then(() => {
        if (this.wanted !== key) return;
        this.shown = key;
        this.shownSeed = office.seed;
        this.drawn = true;
        if (import.meta.env.DEMO) document.getElementById('demo-loading')?.remove();
        this.canvas.style.visibility = '';
        this.place();
        this.applyFocus();
      })
      .catch((error) => console.error(error));
  }

  private applyFocus(): void {
    if (this.pendingFocus && this.shown === this.wanted && this.scene?.focus(this.pendingFocus)) {
      this.pendingFocus = null;
      this.touched = true;
    }
  }

  /** Tells the choreography who is there and what they do, then draws. */
  private place(): void {
    const { scene, message } = this;
    if (!scene) return;
    this.choreography.setOffice(message?.office ?? null, message?.project);
    this.houseCritters();
    this.houseVisitor();
    const now = performance.now() / 1000;
    const wall = Date.now();
    const agents: ChoreoAgent[] = [];
    const before = this.looks;
    this.looks = new Map();
    // Everybody, at home too: who has just gone home still walks to the door.
    for (const visible of message ? this.extras.everyone : []) {
      const { agent, state } = visible;
      const group = STATES[state].group;
      // An agent shown as idle or waiting has stopped working, whatever its file still says.
      const { red, flame } = heat(group === 'working' ? agent.busy_since : null);
      agents.push({ id: agent.id, state, role: agent.role, team: teamOf(agent), idleSince: now - (wall - idleSince(agent)) / 1000 });
      this.looks.set(agent.id, {
        visible,
        status: state === 'error' ? 'error' : group === 'home' || group === 'hold' ? 'idle' : group,
        red,
        flame,
        content: JSON.stringify([agent.provider, agent.model, agent.name, agent.golden, agent.role, agent.activity, titleOf(agent), state, flame, this.logos, otherBranch(agent, this.extras.branch)]),
        priority: group === 'waiting' ? 1 : agent.role === 'lead' ? 2 : 3,
        phase: [...agent.id].reduce((sum, c) => sum + c.charCodeAt(0), 0) % 60 / 10,
      });
    }
    this.choreography.update(agents, now);
    // Whose file is gone still walks out, looking as it did.
    for (const [id, look] of before) if (!this.looks.has(id) && this.choreography.has(id)) this.looks.set(id, look);
    this.draw();
    this.furnish(scene);
  }

  /** Puts the agents of this floor where they are right now and keeps one label for each. */
  private draw(): void {
    const { scene, message } = this;
    if (!scene) return;
    this.posed = performance.now() / 1000;
    const poses = (this.poses = this.choreography.poses(this.posed));
    const inPicture = message && this.shown && message.office.seed === this.shownSeed;
    const inputs: SceneAgentInput[] = [];
    this.floorOf.clear();
    this.walking.clear();
    for (const pose of poses) {
      this.floorOf.set(pose.id, pose.floor);
      const look = this.looks.get(pose.id);
      if (!inPicture || !look || pose.floor !== this.floor) continue;
      const seat = pose.anchor && scene.getAnchorWorldMatrix(pose.anchor.item, pose.anchor.name)?.elements;
      // The model's seat is up to 30 cm off the plan's (sofas): sitting down or getting up eases into the difference.
      const share = pose.into?.share ?? (pose.moving ? 0 : 1);
      const dx = seat ? (seat[12]! - (pose.into?.x ?? pose.x)) * share : 0;
      const dz = seat ? (seat[14]! - (pose.into?.z ?? pose.z)) * share : 0;
      if (pose.moving) this.walking.add(pose.id);
      const { agent, state } = look.visible;
      inputs.push({
        id: pose.id,
        provider: agent.provider,
        x: pose.x + dx,
        y: seat ? Math.max(0, seat[13]! - SEAT_HEIGHT) : pose.y,
        z: pose.z + dz,
        rotation: pose.rotation,
        clip: pose.clip,
        status: look.status,
        heat: look.red,
        rate: pose.rate,
        phase: pose.moving ? pose.phase : look.phase,
      });
      const actor = this.actors.get(pose.id) ?? this.createActor(pose.id);
      if (look.red !== actor.heat) actor.label.element.style.setProperty('--heat', (actor.heat = look.red).toFixed(2));
      if (look.content !== actor.content) {
        actor.content = look.content;
        fillLabel(actor.label.element, agent, state, look.flame, this.logos, otherBranch(agent, this.extras.branch));
        actor.label.width = 0;
        this.placed = '';
      }
      actor.priority = look.priority;
      actor.lift = look.flame ? LABEL_LIFT[FLAME_SIZE[look.flame]] : 0;
      this.mark(pose.id, actor);
    }
    const present = new Set(inputs.map((i) => i.id));
    for (const [id, actor] of this.actors) {
      if (present.has(id)) continue;
      this.actors.delete(id);
      const { element } = actor.label;
      element.classList.add('gone');
      setTimeout(() => element.remove(), FADE_MS);
      this.placed = '';
    }
    scene.setAgents([...inputs, ...this.visit(inPicture ? message : null)]);
    for (const { id } of inputs) {
      const agent = this.looks.get(id)!.visible.agent;
      if (this.surprises && agent.golden && message) this.showGolden(message.project, id, agent.name);
    }
    const flames: Burning[] = [];
    for (const { id, x, z } of inputs) {
      const flame = this.looks.get(id)!.flame;
      const head = flame ? scene.headHeight(id) : null;
      if (head !== null) flames.push({ id, x, y: head - 0.09, z, size: FLAME_SIZE[flame as 1 | 2] });
    }
    scene.setFlames(flames);
    this.stepCritters();
    this.stepVisitor();
  }

  private showGolden(project: string, id: string, name: string): void {
    const key = `${project}|${name}`;
    if (this.shinyNames.has(key)) return;
    this.shinyNames.add(key);
    if (this.preview || import.meta.env.DEMO) {
      this.scene?.sparkle(id);
      return;
    }
    void fetch(`/api/golden-name/${encodeURIComponent(project)}?id=${encodeURIComponent(id)}`, { method: 'POST' })
      .then((response) => response.ok ? response.json() : false)
      .then((first) => {
        if (first === true && this.surprises && this.message?.project === project) this.scene?.sparkle(id);
      })
      .catch(() => this.shinyNames.delete(key));
  }

  private houseVisitor(): void {
    const { message } = this;
    if (!message || !this.surprises) {
      this.chatGpt3 = null;
      return;
    }
    const key = `${message.project}|${message.office.seed}`;
    if (this.chatGpt3 && key === this.visitorKey) {
      if (this.visitorVersion !== message.version) this.chatGpt3.setOffice(message.office);
    } else {
      let storage: Storage | undefined;
      try { storage = localStorage; } catch { /* Session only. */ }
      this.chatGpt3 = new ChatGpt3(message.project, message.office, storage, this.preview);
      this.visitorKey = key;
      this.visitorCard?.close();
    }
    this.visitorVersion = message.version;
  }

  private stepVisitor(): void {
    const { message, scene, chatGpt3: visitor } = this;
    const inPicture = message && this.shown === this.wanted && this.shownSeed === message.office.seed;
    const now = performance.now() / 1000;
    const state = visitor?.step(now, Date.now(), reducedMotion(), this.poses.filter((p) => p.floor === 0));
    this.visitorDue = inPicture && state?.next != null ? Math.max(now + 1 / 30, state.next) : null;
    const pose = inPicture ? visitor?.view(state?.pose ?? null, this.floor) ?? null : null;
    scene?.setVisitor(pose);
    this.visitorVisible = !!pose;
    this.visitorCard?.set(pose, state?.locked ?? true);
  }

  private inPicture(): boolean {
    return !!(this.message && this.shown && this.message.office.seed === this.shownSeed);
  }

  /** The visiting children; none with surprises off. */
  private visit(message: OfficeMessage | null | ''): SceneAgentInput[] {
    if (!this.surprises) this.children.reset();
    if (!this.surprises || !message) return [];
    const t = performance.now() / 1000;
    return this.children.step(t, message.office, this.poses, (id) => this.looks.get(id), {
      critters: this.onShow, giant: this.critters?.giantId ?? null, reduced: reducedMotion(),
      linger: (id, seconds) => this.critters?.linger(id, seconds),
    }, this.floor);
  }

  private startTrial(t: number): void {
    const mascot = this.onShow.find((c) => c.kind === 'mascot' && c.floor === this.floor);
    if (!mascot || !this.inPicture()) return;
    this.tryGiant = null;
    if (this.surprises && this.critters?.giant(mascot.id, t)) this.stepCritters();
  }

  /** The cats and mascots of a project's office; they stay when it grows, a project switch counts anew. */
  private houseCritters(): void {
    const { message } = this;
    if (!message || !this.withCritters) {
      this.critters = null;
      this.critterDue = null;
      return;
    }
    const key = `${message.project}|${message.office.seed}`;
    if (this.critters && key === this.crittersOf) return this.critters.setOffice(message.office);
    this.crittersOf = key;
    this.critters = new Critters(message.office, { reducedMotion: reducedMotion() });
  }

  private stepCritters(): void {
    if (!this.critters) {
      this.onShow = [];
      return void this.scene?.setCritters([]);
    }
    const agents = this.poses.map((p) => ({ ...p, idle: !p.moving && this.looks.get(p.id)?.visible.state === 'idle' }));
    const present = [...this.looks.values()].filter((l) => l.visible.state !== 'home').length;
    const { critters, nextMove } = this.critters.step(performance.now() / 1000, agents, present);
    this.critterDue = nextMove;
    this.onShow = critters;
    const inPicture = this.message && this.shown && this.message.office.seed === this.shownSeed;
    this.scene!.setCritters(inPicture ? critters.filter((c) => c.floor === this.floor) : []);
  }

  /** Rack lights, rack labels and the documents on the desks of this floor. */
  private furnish(scene: OfficeScene): void {
    const { message, extras } = this;
    const current = message && this.shown && message.office.seed === this.shownSeed ? message.office : null;
    const floor = current?.floors[this.floor];
    const racks: RackProp[] = [];
    const books: BookProp[] = [];
    const lit = new Set<string>();
    for (const item of floor?.items ?? []) {
      const server = item.rack === undefined ? undefined : extras.servers.find((s) => s.rack === item.rack);
      if (!server) continue;
      const [width, height, depth] = item.size;
      const rack = { id: server.id, x: item.x, y: item.y, z: item.z, rotation: item.rot * Math.PI / 180, width, height, depth };
      racks.push(rack);
      lit.add(server.id);
      let entry = this.racks.get(server.id);
      if (!entry) {
        const element = document.createElement('button');
        element.type = 'button';
        element.className = 'label rack';
        element.dataset.rack = server.id;
        element.hidden = true;
        this.labels.append(element);
        this.racks.set(server.id, (entry = { content: '', rack, label: { element, x: 0, y: 0, priority: 4, width: 0, height: 0 } }));
      }
      entry.rack = rack;
      const content = `${server.name}:${server.port}`;
      if (content !== entry.content) {
        entry.content = content;
        fillRackLabel(entry.label.element, server.name, server.port);
        entry.label.width = 0;
        this.placed = '';
      }
    }
    for (const [id, { label }] of this.racks) {
      if (lit.has(id)) continue;
      this.racks.delete(id);
      label.element.remove();
      this.placed = '';
    }
    if (floor) {
      for (const [desk, stack] of deskStacks(extras.documents, extras.everyone, current!.seats)) {
        const spot = deskSpot(floor, desk);
        if (!spot) continue;
        let y = spot.y;
        // Oldest at the bottom, each a little askew.
        [...stack].reverse().forEach((d, i) => {
          books.push({ id: d.id, x: spot.x, y, z: spot.z, rotation: spot.rotation + (i - 1) * 0.16, kind: d.kind, unread: extras.unread(d) });
          y += d.kind === 'md' ? BOOK_HEIGHT : FILE_HEIGHT;
        });
      }
    }
    scene.setProps(racks, books);
    this.tell(scene, current);
  }

  /** The task screen, the logbook on the lead's desk and the trophies on their shelf. */
  private tell(scene: OfficeScene, office: OfficeMessage['office'] | null): void {
    const { extras, message } = this;
    const floor = office?.floors[this.floor];
    const project = message?.project ?? '';
    let screen: ScreenProp | null = null;
    let logbook: LogbookProp | null = null;
    this.shelf = null;
    if (floor) {
      const wall = floor.items.find((i) => pieceOf(i.name) === 'task_screen');
      if (wall && extras.tasks) {
        // Just inside the bezel of the model, a hair before its baked face.
        const [width, height, depth] = scene.assets.getManifestEntry(wall.name)?.size ?? wall.size;
        const north = wall.wall !== 'w';
        screen = {
          x: north ? wall.x : depth + 0.004,
          y: wall.y + wall.size[1] / 2,
          z: north ? depth + 0.004 : wall.z,
          rotation: north ? 0 : Math.PI / 2,
          width: width - 0.12, height: height - 0.12, board: extras.tasks,
        };
      }
      const lead = floor.items.find((i) => i.name.includes('/desk_lead'));
      if (lead && extras.logbook) {
        const documents = deskSpot(floor, lead.id)!;
        const spot = deskSpot(floor, lead.id, { ...LOGBOOK_SIZE, avoid: documents })!;
        logbook = { ...spot, version: extras.logbook, project };
      }
      const shelf = shelfOn(floor);
      if (shelf) {
        const [, height, depth] = shelf.size;
        const north = shelf.wall !== 'w';
        this.shelf = {
          id: shelf.id,
          x: north ? shelf.x : depth, y: shelf.y + height / 2, z: north ? depth : shelf.z,
          rotation: north ? 0 : Math.PI / 2, width: shelf.size[0], height,
        };
      }
    }
    scene.setThings(screen, logbook);
    // Best first: the highest count of its kind.
    const won = [...(extras.trophies ?? [])].sort((a, b) => rank(b.id) - rank(a.id));
    const models = { tests: 'cup', pushes: 'rocket', jobs: 'star' } as const;
    scene.setTrophies(project, won.map((t) => ({ id: t.id, model: t.id === GOLDEN_TROPHY.id ? 'star' : models[TROPHIES.find((x) => x.id === t.id)?.kind ?? 'tests'] })), this.shelf?.id ?? null);
  }

  private mark(id: string, actor: Actor): void {
    const on = id === this.selected;
    actor.label.element.classList.toggle('selected', on);
    actor.label.priority = on ? 0 : actor.priority;
  }

  private createActor(id: string): Actor {
    const element = document.createElement('div');
    element.className = 'label';
    element.dataset.agent = id;
    element.setAttribute('aria-hidden', 'true');
    element.hidden = true;
    this.labels.append(element);
    const actor = { content: '', priority: 3, heat: -1, lift: 0, label: { element, x: 0, y: 0, priority: 3, width: 0, height: 0 } };
    this.actors.set(id, actor);
    return actor;
  }

  private positionLabels(): void {
    const visible: Label[] = [];
    const bodies: [number, number, number, number][] = [];
    const zoom = this.scene!.layered.viewport.now.zoom;
    let key = '';
    for (const [id, { label, lift }] of this.actors) {
      const at = this.scene!.screenPosition(id, lift);
      label.element.hidden = !at;
      if (!at) continue;
      label.x = at.x;
      label.y = at.y - 4;
      // The idle animations move a head by a pixel or two, which must not reshuffle the labels; a walk must.
      const step = this.walking.has(id) ? 1 : 4;
      key += `${id}:${Math.round(at.x / step)},${Math.round(at.y / step)};`;
      visible.push(label);
      // Below the head: nobody else's label should lie there.
      bodies.push([at.x - 0.22 * zoom, at.y, at.x + 0.22 * zoom, at.y + (0.7 + lift * 0.8) * zoom]);
    }
    for (const [id, { label, rack }] of this.racks) {
      const at = this.scene!.projectToScreen(rack.x, rack.y + rack.height + 0.05, rack.z);
      label.element.hidden = false;
      label.x = at.x;
      label.y = at.y - 4;
      key += `${id}:${Math.round(at.x / 4)},${Math.round(at.y / 4)};`;
      visible.push(label);
    }
    const zoomedOut = zoom < COMPACT_ZOOM;
    key += zoomedOut;
    if (key === this.placed) return;
    this.placed = key;
    this.labelRects = placeLabels(visible, zoomedOut, bodies);
  }

  /** Clicks and double clicks on agents and labels; the scene itself handles dragging and zooming. */
  private listen(events: OfficeEvents): void {
    const { stage } = this;
    const scene = this.scene!;
    let start: { x: number; y: number; lastX: number; lastY: number; id: number; label: HTMLElement | null } | null = null;
    let dragged = false;
    let last = { id: '', at: 0, x: 0, y: 0 };
    const at = (e: MouseEvent): [number, number] => {
      const box = stage.getBoundingClientRect();
      return [e.clientX - box.left, e.clientY - box.top];
    };
    stage.addEventListener('pointerdown', (e) => {
      const target = e.target as Element;
      const label = target.closest<HTMLElement>('.label');
      if (e.button !== 0 || (!label && !this.canvas.contains(target))) return;
      // A second finger makes it a pinch, never a click.
      if (!e.isPrimary) {
        dragged = true;
        this.touched = true;
        return;
      }
      start = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, id: e.pointerId, label };
      dragged = false;
    });
    stage.addEventListener('pointermove', (e) => {
      if (!start && this.canvas.contains(e.target as Node)) {
        const [x, y] = at(e);
        stage.classList.toggle('pointing', !!(scene.pickBook(x, y) ?? scene.pickRack(x, y) ?? scene.pickCritter(x, y) ?? scene.pickThing(x, y, this.shelf)));
      }
      if (!start || e.pointerId !== start.id) return;
      if (!dragged && Math.hypot(e.clientX - start.x, e.clientY - start.y) < 5) return;
      if (!dragged) {
        dragged = true;
        this.touched = true;
        this.pendingFocus = null;
        stage.classList.add('dragging');
        if (start.label) stage.setPointerCapture(e.pointerId);
      }
      // A drag that began on the canvas is already moving the camera.
      if (start.label) scene.pan(e.clientX - start.lastX, e.clientY - start.lastY);
      start.lastX = e.clientX;
      start.lastY = e.clientY;
    });
    const end = (e: PointerEvent) => {
      if (!start || e.pointerId !== start.id) return;
      const { label } = start;
      start = null;
      stage.classList.remove('dragging');
      if (dragged || e.type === 'pointercancel') return;
      // The keyboard reaches rack labels as buttons; see the click listener below.
      if (label === this.visitorCard?.label) return;
      if (label?.dataset.rack) return void events.server(label.dataset.rack);
      // A double click counts on the first hit: the camera has moved by the second one.
      if (last.id && e.timeStamp - last.at < 400 && Math.hypot(e.clientX - last.x, e.clientY - last.y) < 8) {
        const { id } = last;
        last = { id: '', at: 0, x: 0, y: 0 };
        events.pick(id);
        events.open(id);
        return;
      }
      // Documents are small, so they are asked first; then agents, then racks.
      const book = label ? null : scene.pickBook(...at(e));
      if (book) return void events.document(book);
      // So is the logbook; the wall things give way to whoever stands before them.
      const thing = label ? null : scene.pickThing(...at(e), this.shelf);
      if (thing === 'logbook') return events.thing(thing);
      const id = label?.dataset.agent ?? scene.pick(...at(e));
      // A critter only gets a click that no agent wants.
      if (!id && !label && this.visitorVisible) {
        const visitor = scene.visitorPosition(-0.31);
        const [x, y] = at(e);
        if (visitor && Math.hypot(x - visitor.x, y - visitor.y) < Math.max(12, scene.layered.viewport.now.zoom * 0.38)) {
          this.visitorCard?.open();
          return;
        }
      }
      const critter = id ? null : scene.pickCritter(...at(e));
      const kind = critter ? this.critters?.poke(critter, performance.now() / 1000) : null;
      if (kind) {
        playCritter(kind);
        const t = performance.now() / 1000;
        if (kind === 'mascot' && this.clicks.add(critter!, t) && this.surprises) this.critters!.giant(critter!, t);
        return this.stepCritters();
      }
      const rack = id ? null : scene.pickRack(...at(e));
      if (rack) return void events.server(rack);
      if (!id && thing) return events.thing(thing);
      last = { id: id ?? '', at: e.timeStamp, x: e.clientX, y: e.clientY };
      events.pick(id);
    };
    stage.addEventListener('click', (e) => {
      // `detail` is 0 for Enter and Space; pointer clicks are handled above.
      const rack = (e.target as Element).closest<HTMLElement>('.label.rack')?.dataset.rack;
      if (rack && !e.detail) events.server(rack);
    });
    stage.addEventListener('pointerup', end);
    stage.addEventListener('pointercancel', end);
    stage.addEventListener('wheel', (e) => {
      const target = e.target as Element;
      const onLabel = target.closest('.label') !== null;
      if (!onLabel && !this.canvas.contains(target)) return;
      this.touched = true;
      this.pendingFocus = null;
      if (!onLabel) return;
      e.preventDefault();
      scene.zoom(Math.exp(-e.deltaY * 0.0014), ...at(e));
    }, { passive: false });
  }
}
