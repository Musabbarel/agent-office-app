import { appendFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { milestonesIn } from '../src/hooks/milestones.ts';
import { buildStatus, mapHook, type Tool } from '../src/hooks/map.ts';
import { HISTORY_MAX_AGE_MS, HISTORY_MAX_BYTES, ProjectLog } from '../src/server/history.ts';
import { taskBoard, taskReader } from '../src/server/tasks.ts';
import type { HistoryRecord } from '../src/shared/extras.ts';
import { heat } from '../src/shared/heat.ts';
import { dayReport, REPORT_MAX_CHARS, REPORT_MAX_LINES } from '../src/shared/report.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import type { AgentState, WritableState } from '../src/shared/states.ts';
import { agent, put, tempDir } from './helpers.ts';

const MINUTE = 60_000;
const NOW = Date.parse('2026-12-28T12:00:00Z');
const iso = (minutesAgo: number): string => new Date(NOW - minutesAgo * MINUTE).toISOString();

let base: string;
let office: string;
beforeEach(() => {
  base = tempDir();
  office = join(base, '.agent-office');
  mkdirSync(office);
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const status = (state: WritableState, minutesAgo: number, extra: Parameters<typeof agent>[1] = {}) =>
  agent('a', { state, updated_at: iso(minutesAgo), ...extra });
const observe = (log: ProjectLog, state: WritableState, minutesAgo: number, extra = {}) =>
  log.observe(status(state, minutesAgo, extra), NOW - minutesAgo * MINUTE);
const stored = (): string[] => readFileSync(join(office, 'history.jsonl'), 'utf8').trim().split('\n');
const totals = () => JSON.parse(readFileSync(join(office, 'trophies.json'), 'utf8')).totals;

describe('history', () => {
  it('records state changes once, also across a restart, with its .gitignore', () => {
    const log = new ProjectLog(base);
    observe(log, 'coding', 5);
    observe(log, 'coding', 4);
    observe(log, 'done', 3);
    observe(log, 'done', 3);
    expect(stored()).toHaveLength(2);
    expect(readFileSync(join(office, '.gitignore'), 'utf8')).toBe('*\n');
    observe(new ProjectLog(base), 'done', 3);
    expect(stored()).toHaveLength(2);
    expect(totals().jobs).toBe(1);
  });

  it('skips damaged lines and repairs a cut off one', () => {
    observe(new ProjectLog(base), 'coding', 9);
    appendFileSync(join(office, 'history.jsonl'), 'garbage\n{"t":"nope"}\n{"t":"2026');
    const log = new ProjectLog(base);
    observe(log, 'done', 1);
    expect(stored().map((line) => JSON.parse(line).state)).toEqual(['coding', 'done']);
  });

  it('drops old records and stays under the size limit', { timeout: 30_000 }, () => {
    const log = new ProjectLog(base);
    const days = HISTORY_MAX_AGE_MS / MINUTE;
    observe(log, 'coding', days + 60);
    observe(log, 'done', 1);
    expect(stored()).toHaveLength(1);
    for (let i = 0; i < 3000; i++) {
      log.observe(agent('a', { state: i % 2 ? 'done' : 'coding', updated_at: new Date(NOW + i).toISOString(), activity: 'x'.repeat(80) }), NOW + i);
    }
    expect(readFileSync(join(office, 'history.jsonl')).length).toBeLessThanOrEqual(HISTORY_MAX_BYTES);
    // Totals outlive the trimming.
    expect(totals().jobs).toBeGreaterThan(1400);
    expect(new ProjectLog(base).trophies().map((t) => t.id)).toEqual(['jobs-10', 'jobs-100', 'jobs-500']);
  });

  it('knows since when an agent works, across tools and a restart', () => {
    const log = new ProjectLog(base);
    observe(log, 'idle', 40);
    expect(observe(log, 'thinking', 30)).toBe(iso(30));
    expect(observe(log, 'coding', 20)).toBe(iso(30));
    expect(observe(log, 'thinking', 10)).toBe(iso(30));
    expect(observe(new ProjectLog(base), 'coding', 1)).toBe(iso(30));
    expect(observe(log, 'waiting_for_user', 0)).toBeNull();
    // A long silence ends the run.
    observe(log, 'coding', 0);
    expect(log.observe(status('running', -60), NOW + 60 * MINUTE)).toBe(iso(-60));
  });

  it.skipIf(process.platform === 'win32')('never follows a link out of the project', () => {
    const outside = join(base, 'outside');
    writeFileSync(outside, 'keep');
    symlinkSync(outside, join(office, 'history.jsonl'));
    observe(new ProjectLog(base), 'coding', 1);
    expect(readFileSync(outside, 'utf8')).toBe('keep');

    const linked = join(base, 'linked');
    mkdirSync(join(base, 'elsewhere'));
    mkdirSync(linked);
    symlinkSync(join(base, 'elsewhere'), join(linked, '.agent-office'));
    observe(new ProjectLog(linked), 'coding', 1);
    expect(existsSync(join(base, 'elsewhere', 'history.jsonl'))).toBe(false);
  });
});

describe('milestones', () => {
  it.each([
    'npm test', 'npm run test:unit', 'pnpm test', 'yarn test --ci', 'bun test', 'npx vitest run', 'jest', 'python -m pytest -q',
    'cargo test', 'go test ./...', 'cd web && npm test 2>&1', 'CI=1 npm t', 'npm ci\nnpm test',
  ])('counts %s', (command) => expect(milestonesIn(command)).toEqual(['tests_passed']));

  it('counts a push, also after tests', () => {
    expect(milestonesIn('git push -u origin main')).toEqual(['pushed']);
    expect(milestonesIn('npm test && git commit -m "a && git push; x" && git push')).toEqual(['tests_passed', 'pushed']);
  });

  it.each([
    'npm test | tail -5', 'npm test || true', 'npm test; echo done', 'npm test &', 'echo "git push"', 'git push --dry-run',
    'pytest --collect-only', 'npm install', 'git log --grep push', 'grep -r "npm test" .', 'echo $(npm test)',
  ])('ignores %s', (command) => expect(milestonesIn(command)).toEqual([]));

  const after = (tool: Tool, response: unknown, name = 'PostToolUse') => {
    const change = mapHook(tool, {
      hook_event_name: name, session_id: 's', tool_name: 'Bash', tool_input: { command: 'npm test' }, tool_response: response,
    });
    return change?.kind === 'set' ? change.milestones : undefined;
  };

  it('needs proof of success from the event', () => {
    expect(after('claude-code', { stdout: '' })).toEqual(['tests_passed']);
    expect(after('claude-code', { interrupted: true })).toBeUndefined();
    expect(after('claude-code', { backgroundTaskId: 'b1' })).toBeUndefined();
    expect(after('claude-code', {}, 'PostToolUseFailure')).toBeUndefined();
    expect(after('codex', { exit_code: 0 })).toEqual(['tests_passed']);
    expect(after('codex', 'Exit code: 0\nok')).toEqual(['tests_passed']);
    expect(after('codex', { exit_code: 1 })).toBeUndefined();
    expect(after('codex', 'who knows')).toBeUndefined();
    expect(after('gemini-cli', { exit_code: 0 }, 'AfterTool')).toBeUndefined();
  });

  it('carries the time forward and is counted once', () => {
    const change = { kind: 'set', id: 'a', parentId: null, state: 'thinking', activity: '' } as const;
    const first = buildStatus('claude-code', { ...change, milestones: ['tests_passed'] }, null, 'p', new Date(NOW - 5 * MINUTE));
    const later = buildStatus('claude-code', change, first, 'p', new Date(NOW - MINUTE));
    expect(later.milestones).toEqual({ tests_passed: iso(5) });
    expect(JSON.stringify(later)).not.toContain('npm');

    const log = new ProjectLog(base);
    for (const s of [first, later, later]) log.observe(agentStatusSchema.parse(s), NOW);
    new ProjectLog(base).observe(agentStatusSchema.parse(later), NOW);
    expect(totals().tests).toBe(1);
    expect(log.trophies().map((t) => t.id)).toEqual(['tests-1']);
    expect(log.since(0).filter((r) => r.event)).toHaveLength(1);
  });

  it('ignores a broken milestone field without dropping the status', () => {
    expect(agentStatusSchema.parse({ ...agent('a'), milestones: { pushed: 'yes' } }).milestones).toBeUndefined();
  });
});

describe('heat', () => {
  it('reddens from 10 minutes and burns from 30 and 60', () => {
    const at = (minutes: number) => heat(iso(minutes), NOW);
    expect(heat(null, NOW)).toEqual({ red: 0, flame: 0 });
    expect(at(10)).toEqual({ red: 0, flame: 0 });
    expect(at(11).red).toBeCloseTo(0.24);
    expect(at(20).red).toBeCloseTo(0.6);
    expect(at(35)).toEqual({ red: 1, flame: 1 });
    expect(at(90)).toEqual({ red: 1, flame: 2 });
  });
});

describe('day report', () => {
  const record = (minutesAgo: number, state: AgentState, id = 'a', name = 'UI', event?: HistoryRecord['event']): HistoryRecord =>
    ({ t: iso(minutesAgo), id, name, state, activity: '', ...(event && { event }) });
  const report = (history: HistoryRecord[], agents: { id: string; name: string; state: AgentState }[] = [], seed = 0) =>
    dayReport(history, agents, [], NOW - 24 * 60 * MINUTE, NOW, { seed, reporter: 'Lead' });

  it('has something sweet to say when nothing happened', () => {
    for (let seed = 0; seed < 6; seed++) {
      const lines = report([], [], seed);
      expect(lines.length).toBeGreaterThanOrEqual(2);
      expect(lines[0]).toMatch(/^Lead here\./);
      expect(lines.join(' ')).toMatch(/quiet|Nothing|calm/i);
    }
  });

  it('counts with the right singular and plural, and is deterministic', () => {
    const one = [record(30, 'coding'), record(20, 'running', 'a', 'UI', 'tests_passed'), record(10, 'done')];
    const text = report(one).join(' ');
    expect(text).toContain('1 job');
    expect(text).not.toContain('1 jobs');
    expect(text).toMatch(/1 time|1 green test run/);
    expect(text).toContain('20 minutes');
    expect(report(one)).toEqual(report(one));
    expect(report(one, [], 1)).not.toEqual(report(one));
    const two = [...one, record(9, 'coding'), record(8, 'done'), record(7, 'running', 'a', 'UI', 'pushed'), record(6, 'running', 'a', 'UI', 'pushed')];
    expect(report(two).join(' ')).toMatch(/2 jobs.*2 pushes/);
  });

  it('names who waits and who is stuck, and stays short', () => {
    const agents = ['A very long agent name that goes on and on', 'Beta', 'Gamma', 'Delta', 'Epsilon'].map((name, i) => ({
      id: String(i), name, state: (i < 4 ? 'waiting_for_user' : 'error') as AgentState,
    }));
    const history = [record(30, 'coding'), record(10, 'done'), record(9, 'running', 'a', 'UI', 'tests_passed')];
    const lines = dayReport(history, agents, [{ id: 'tests-1', title: 'First green test run', at: iso(9) }], 0, NOW);
    expect(lines.length).toBeLessThanOrEqual(REPORT_MAX_LINES);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(REPORT_MAX_CHARS);
    expect(lines.join(' ')).toContain('Epsilon is stuck');
    expect(lines.join(' ')).toMatch(/and 2 others are w/);
    expect(lines.join(' ')).toContain('First green test run');
  });
});

describe('task board', () => {
  const TURKISH = `# Yapılacaklar
## A. Ofis üretici (ilk sürüm)
- [x] Zemin
### Duvarlar
- [x] Cam
- [ ] Kapı
## B. Işık 📌
- [x] Güneş
## 3. Şema güncellemesi
- [ ] Çizim
\`\`\`
- [ ] sayılmaz
\`\`\`
## Bitti
- [x] Kurulum
## Boş başlık
`;

  it('shows pinned, then started, then next topics, and fills up with finished ones', () => {
    expect(taskBoard(TURKISH, 'p')).toEqual({
      done: 4,
      total: 6,
      topics: [
        { title: 'Işık', done: 1, total: 1, pinned: true },
        { title: 'Ofis üretici', done: 2, total: 3, pinned: false },
        { title: 'Şema güncellemesi', done: 0, total: 1, pinned: false },
      ],
    });
  });

  it('copes with no ## headings, no headings, all done and no checkboxes', () => {
    expect(taskBoard('# One\n- [ ] a\n# Two\n- [x] b', 'p')!.topics.map((t) => t.title)).toEqual(['One', 'Two']);
    expect(taskBoard('- [ ] a\n* [x] b\n1. [ ] c', 'shop')).toEqual({ done: 1, total: 3, topics: [{ title: 'shop', done: 1, total: 3, pinned: false }] });
    const done = Array.from({ length: 6 }, (_, i) => `## T${i}\n- [x] a`).join('\n');
    expect(taskBoard(done, 'p')!.topics.map((t) => t.title)).toEqual(['T3', 'T4', 'T5']);
    expect(taskBoard('## Plan\njust text', 'p')).toBeNull();
  });

  it('reads a huge Turkish file, again only after a change, and never a link', () => {
    const big = Array.from({ length: 400 }, (_, i) => `## Konu ${i} uzun bir başlık devam ediyor\n${'- [ ] iş ayrıntısı '.padEnd(80, 'ş')}\n` + `- [x] tamam\n${'açıklama\n'.repeat(200)}`).join('');
    put(base, 'yapılacaklar.md', big);
    put(base, 'TODO.md', '- [ ] other');
    const read = taskReader(base);
    const board = read('p')!;
    expect(board).toMatchObject({ file: 'yapılacaklar.md', done: 400, total: 800 });
    expect(board.topics).toHaveLength(5);
    expect(JSON.stringify(board)).not.toContain('ayrıntısı');
    expect(read('p')).toBe(board);
    put(base, 'yapılacaklar.md', 'no boxes');
    expect(read('p')!.file).toBe('TODO.md');
    if (process.platform !== 'win32') {
      rmSync(join(base, 'TODO.md'));
      put(base, 'secret.md', '- [ ] secret');
      symlinkSync(join(base, 'secret.md'), join(base, 'TODO.md'));
      expect(read('p')).toBeUndefined();
    }
  });
});
