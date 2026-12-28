// `demo`: a fake office in a temporary directory. The real config is never read or written.
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { saveConfig } from '../server/config.ts';
import { startServer, type OfficeServer } from '../server/server.ts';
import { DEFAULT_PORT } from '../shared/protocol.ts';
import type { AgentStatus, Provider } from '../shared/schema.ts';
import { DONE_SHOW_MS, FINISHED_HOME_AFTER_MS, HOME_AFTER_MS, LOBBY_AFTER_MS } from '../shared/stale.ts';
import { WRITABLE_STATES, type WritableState } from '../shared/states.ts';

const KINDS: Record<'anthropic' | 'openai' | 'google', { tool: AgentStatus['tool']; model: string }> = {
  anthropic: { tool: 'claude-code', model: 'claude-opus-5-6' },
  openai: { tool: 'codex', model: 'gpt-6.3-sol' },
  google: { tool: 'gemini-cli', model: 'gemini-neon' },
};

/** `team` only where the demo wants a separate room. */
type Demo = [project: string, id: string, name: string, provider: Provider, parent: string | null, team: string | null];
const AGENTS: Demo[] = [
  ['web-shop', 'shop-lead', 'Lead', 'anthropic', null, null],
  ['web-shop', 'shop-ui', 'UI', 'google', 'shop-lead', null],
  ['web-shop', 'shop-api', 'API', 'openai', 'shop-lead', null],
  ['web-shop', 'search-lead', 'Lead', 'openai', null, 'search'],
  ['web-shop', 'shop-test', 'Tester', 'anthropic', 'search-lead', 'search'],
  ['mobile-app', 'mobile-lead', 'Lead', 'openai', null, null],
  ['mobile-app', 'mobile-screens', 'Screens', 'anthropic', 'mobile-lead', null],
  ['mobile-app', 'mobile-sync', 'Sync', 'google', 'mobile-lead', null],
  ['data-pipeline', 'data-lead', 'Lead', 'google', null, null],
  ['data-pipeline', 'data-etl', 'ETL', 'openai', 'data-lead', null],
  ['data-pipeline', 'data-docs', 'Docs', 'anthropic', 'data-lead', null],
];
const VISITOR: Demo = ['web-shop', 'shop-visitor', 'Visitor', 'google', 'shop-lead', null];
const SLEEPER: Demo = ['mobile-app', 'mobile-qa', 'QA', 'anthropic', 'mobile-lead', null];
/** Never takes a break, so it is overheated: its history below starts over an hour ago. */
const MARATHON: Demo = ['web-shop', 'shop-marathon', 'Marathon', 'openai', 'shop-lead', null];

/** Finishes, idles at its desk, sits in the lobby and goes home; the times are back-dated instead of waited for. */
const FINISHER: Demo = ['mobile-app', 'mobile-release', 'Release', 'google', 'mobile-lead', null];

const ACTIVITIES: Record<WritableState, string[]> = {
  idle: ['Waiting for the next task', 'Having a coffee'],
  assigning: ['Handing out tasks', 'Briefing the team'],
  thinking: ['Planning the next step', 'Weighing two designs'],
  reading: ['Reading src/api/routes.ts', 'Scanning the test output'],
  writing: ['Writing the README', 'Drafting release notes'],
  coding: ['Writing the login page', 'Refactoring the cart logic'],
  running: ['Running npm test', 'Building the app'],
  reporting: ['Reporting results to the lead', 'Summarizing the changes'],
  waiting_for_user: ['Needs approval to run a migration', 'Has a question about the design'],
  done: ['Task finished', 'All tests pass'],
  error: ['Build failed', 'Test suite crashed'],
};

const LONG_AGO_MS = HOME_AFTER_MS + 5 * 60_000;

const TASKS = `# Web shop plan

## A. Checkout 📌
- [x] Cart page
- [x] Address form
- [ ] Payment step
- [ ] Order mail

## B. Search (first version)
- [x] Index products
- [ ] Filters

## C. Accounts
- [ ] Sign up
- [ ] Password reset

## D. Landing page
- [x] Hero
- [x] Footer
`;

const DIARY = `# Logbook

## ${new Date().toISOString().slice(0, 10)} 09:15
- Agent: Sonnet 5.6
- Started by: overseer (Opus 5.6)
- Work: Built the cart page and the address form. Run \`npm test\` before merging:
- 12 tests pass
- payment is still open
`;

const DOCUMENTS: Record<string, string> = { 'shop-ui': 'docs/checkout.md', 'shop-api': 'docs/invoice.pdf' };

const NOTES = `# Checkout

The payment step comes **after** the address form.

| Step | State |
|---|---|
| Cart | done |
| Payment | open |
`;

/** One page with one line of text. */
function tinyPdf(text: string): string {
  const stream = `BT /F1 24 Tf 40 100 Td (${text}) Tj ET`;
  const objects = [
    '<</Type/Catalog/Pages 2 0 R>>',
    '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]/Resources<</Font<</F1 4 0 R>>>>/Contents 5 0 R>>',
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>',
    `<</Length ${stream.length}>>\nstream\n${stream}\nendstream`,
  ];
  let pdf = '%PDF-1.4\n';
  const at = objects.map((body, i) => {
    const start = pdf.length;
    pdf += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return start;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${at.map((n) => `${String(n).padStart(10, '0')} 00000 n \n`).join('')}`;
  return `${pdf}trailer\n<</Size ${objects.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
}

/** Agents that get a personal name from the office. */
const NAMED = new Set(['shop-lead', 'shop-ui', 'shop-api', 'shop-test', 'mobile-lead', 'data-lead']);
const TITLES: Record<string, string> = {
  'shop-lead': 'Rebuild the checkout', 'shop-api': 'Payment API', 'search-lead': 'Search filters',
  'mobile-lead': 'Offline sync', 'data-lead': 'Nightly import',
};

/** A stand-in for T3 Code's database; without SQLite there are just no titles. */
async function writeTitles(file: string): Promise<void> {
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, deleted_at TEXT)');
    const insert = db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?, ?, NULL)');
    for (const [id, title] of Object.entries(TITLES)) insert.run(id, title);
    db.close();
  } catch {
    // Node without node:sqlite.
  }
}

/** A believable past for the first project: a long run, some finished jobs, tests, a push and trophies. */
function seedPast(office: string): void {
  const now = Date.now();
  const line = (minutesAgo: number, id: string, name: string, state: WritableState, event?: string): string =>
    JSON.stringify({ t: new Date(now - minutesAgo * 60_000).toISOString(), id, name, state, activity: '', event });
  const lines = [75, 65, 55, 45, 35, 25, 15, 5].map((m) => line(m, 'shop-marathon', 'Marathon', 'coding'));
  lines.push(
    line(50, 'shop-ui', 'UI', 'coding'), line(40, 'shop-ui', 'UI', 'reporting'),
    line(30, 'shop-api', 'API', 'running'), line(28, 'shop-api', 'API', 'running', 'tests_passed'),
    line(20, 'shop-api', 'API', 'running', 'pushed'), line(18, 'shop-api', 'API', 'done'),
  );
  writeFileSync(join(office, 'history.jsonl'), `${lines.join('\n')}\n`);
  const at = new Date(now - 20 * 60_000).toISOString();
  const earned = { 'tests-1': at, 'jobs-10': at, 'tests-10': at, 'pushes-1': at };
  writeFileSync(join(office, 'trophies.json'), JSON.stringify({ totals: { tests: 10, pushes: 1, jobs: 12 }, earned, seen: {} }));
}

export async function demo(port?: number): Promise<void> {
  const base = mkdtempSync(join(tmpdir(), 'agent-office-demo-'));
  process.env.AGENT_OFFICE_HOME = join(base, 'home');
  const projects = join(base, 'projects');
  const agentsDir = (project: string): string => join(projects, project, '.agent-office', 'agents');
  for (const [project] of AGENTS) mkdirSync(agentsDir(project), { recursive: true });
  saveConfig({ port: port ?? DEFAULT_PORT, roots: [projects], projects: [] });

  const started = new Date().toISOString();
  const write = (
    index: number, [project, id, name, provider, parent, team]: Demo, tick: number,
    fixed?: WritableState, age = 0,
  ): void => {
    let state = fixed ?? WRITABLE_STATES[(index + tick) % WRITABLE_STATES.length]!;
    if (state === 'assigning' && parent) state = 'thinking';
    const updated_at = new Date(Date.now() - age).toISOString();
    const status: AgentStatus = {
      id,
      // A tool name, so that the office gives this one a personal name.
      name: NAMED.has(id) ? 'Claude' : name,
      provider,
      ...(TITLES[id] && { thread_id: id }),
      ...KINDS[provider as keyof typeof KINDS],
      role: parent ? 'subagent' : 'lead',
      parent_id: parent,
      team_id: team,
      state,
      activity: ACTIVITIES[state][(index + Math.floor(tick / WRITABLE_STATES.length)) % 2]!,
      project,
      updated_at,
      ...(state === 'done' && { finished_at: updated_at }),
      ...(DOCUMENTS[id] && { documents: [{ path: DOCUMENTS[id], at: started }] }),
    };
    const file = join(agentsDir(project), `${id}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify(status));
    renameSync(`${file}.tmp`, file);
  };

  let server: OfficeServer;
  const titlesFile = join(base, 'threads.sqlite');
  try {
    await writeTitles(titlesFile);
    seedPast(join(projects, 'web-shop', '.agent-office'));
    writeFileSync(join(projects, 'web-shop', 'TODO.md'), TASKS);
    writeFileSync(join(projects, 'web-shop', 'logbook.md'), DIARY);
    mkdirSync(join(projects, 'web-shop', 'docs'));
    writeFileSync(join(projects, 'web-shop', 'docs', 'checkout.md'), NOTES);
    writeFileSync(join(projects, 'web-shop', 'docs', 'invoice.pdf'), tinyPdf('Sample invoice'));
    AGENTS.forEach((agent, i) => write(i, agent, 0));
    write(0, MARATHON, 0, 'coding');
    write(0, SLEEPER, 0, 'idle', LONG_AGO_MS);
    write(0, FINISHER, 0, 'coding');
    server = await startServer({ port: port ?? DEFAULT_PORT, titlesFile }).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'EADDRINUSE' || port !== undefined) throw error;
      return startServer({ port: 0, titlesFile });
    });
  } catch (error) {
    rmSync(base, { recursive: true, force: true });
    throw error;
  }
  // Two dev servers of the first project, so that two racks are lit (Linux only).
  const children = [['api', 0], ['shop', 1]].map(([name, offset]) => {
    const folder = join(projects, 'web-shop', String(name));
    mkdirSync(folder);
    writeFileSync(join(folder, 'package.json'), JSON.stringify({ name: `demo-${name}` }));
    const code = `require('node:http').createServer((q, r) => r.end('demo')).on('error', () => process.exit()).listen(${server.port + 100 + Number(offset)}, '127.0.0.1')`;
    return spawn(process.execPath, ['-e', code], { cwd: folder, stdio: 'ignore' });
  });
  console.log(`Demo office: http://localhost:${server.port}\nDemo files: ${base}\nPress Ctrl+C to stop.`);

  let second = 0;
  const interval = setInterval(() => {
    second++;
    try {
      // Each agent changes state every 3 seconds, staggered so they do not all move at once.
      AGENTS.forEach((agent, i) => {
        if ((second + i) % 3 === 0) write(i, agent, Math.floor((second + i) / 3));
      });
      if (second % 15 === 0) write(0, MARATHON, 0, 'coding');
      // The sleeper is at home for 20 seconds, then back at work for 20.
      if (second % 40 === 20) write(0, SLEEPER, 0, 'coding');
      else if (second % 40 === 0) write(0, SLEEPER, 0, 'idle', LONG_AGO_MS);
      // The finisher works, celebrates, idles, walks to the lobby and goes home, a minute a round.
      if (second % 60 === 0) write(0, FINISHER, 0, 'coding');
      else if (second % 60 === 10) write(0, FINISHER, 0, 'done');
      else if (second % 60 === 15) write(0, FINISHER, 0, 'done', DONE_SHOW_MS + 1000);
      else if (second % 60 === 25) write(0, FINISHER, 0, 'done', LOBBY_AFTER_MS + 30_000);
      else if (second % 60 === 45) write(0, FINISHER, 0, 'done', FINISHED_HOME_AFTER_MS + 1000);
      // The visitor is present for 10 seconds out of every 20.
      if (second % 20 >= 5 && second % 20 < 15) write(AGENTS.length, VISITOR, Math.floor(second / 3));
      else rmSync(join(agentsDir(VISITOR[0]), `${VISITOR[1]}.json`), { force: true });
    } catch (error) {
      console.warn(`Demo write failed: ${(error as Error).message}`);
    }
  }, 1000);

  const stop = async (): Promise<void> => {
    clearInterval(interval);
    for (const child of children) child.kill();
    await server.close();
    rmSync(base, { recursive: true, force: true });
    process.exit(0);
  };
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.once(signal, () => void stop());
}
