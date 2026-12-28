import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mapHook } from '../src/hooks/map.ts';
import { sessionLinks, threadTitles } from '../src/server/t3-titles.ts';
import { pickName } from '../src/shared/names.ts';

const folder = mkdtempSync(join(tmpdir(), 'agent-office-names-'));
afterEach(() => vi.unstubAllEnvs());
afterAll(() => rmSync(folder, { recursive: true, force: true }));

describe('names', () => {
  it('gives agents of one model different names, also when the pool is used up', () => {
    const taken = new Set<string>();
    for (let i = 0; i < 40; i++) taken.add(pickName({ provider: 'anthropic', model: 'claude-sonnet-5-6' }, taken));
    expect(taken.size).toBe(40);
    expect([...taken][0]).toBe('Ateş');
    expect([...taken][12]).toBe('Ateş 2');
  });

  it('uses the provider when the model is unknown', () => {
    for (const provider of ['anthropic', 'openai', 'google'] as const) {
      expect(pickName({ provider, model: '' }, new Set())).toMatch(/\p{L}+/u);
    }
  });
});

describe('T3 Code titles', () => {
  it('reads titles by thread id and leaves out deleted threads', async () => {
    const file = join(folder, 'state.sqlite');
    const db = new DatabaseSync(file);
    db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, deleted_at TEXT);
      INSERT INTO orchestration_v2_projection_threads VALUES ('a', ' New office ', NULL), ('b', 'Gone', 'x')`);
    db.close();
    expect([...await threadTitles(['a', 'b', "c' OR 1=1 --"], file)]).toEqual([['a', 'New office']]);
  });

  it('knows which thread a session belongs to and who started it', async () => {
    const file = join(folder, 'links.sqlite');
    const db = new DatabaseSync(file);
    db.exec('CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, payload_json TEXT)');
    db.exec('CREATE TABLE orchestration_v2_projection_provider_threads (thread_id TEXT, driver TEXT, updated_at TEXT, payload_json TEXT)');
    const add = (thread: string, driver: string, session: string, at: string, lineage: object) => {
      db.prepare('INSERT INTO orchestration_v2_projection_threads VALUES (?, ?)').run(thread, JSON.stringify({ lineage }));
      db.prepare('INSERT INTO orchestration_v2_projection_provider_threads VALUES (?, ?, ?, ?)')
        .run(thread, driver, at, JSON.stringify({ nativeThreadRef: { nativeId: session } }));
    };
    add('child', 'codex', 's1', '2026-01-02', { parentThreadId: 'main', relationshipToParent: 'subagent' });
    add('main', 'claudeAgent', 's2', '2026-01-02', { parentThreadId: null });
    add('fork', 'codex', 's3', '2026-01-02', { parentThreadId: 'main', relationshipToParent: 'fork' });
    add('old', 'codex', 's4', '2025-01-02', {});
    db.close();
    const id = (prefix: string, session: string) => (mapHook(prefix === 'claude' ? 'claude-code' : 'codex', { hook_event_name: 'UserPromptSubmit', session_id: session }) as { id: string }).id;
    expect(Object.fromEntries(await sessionLinks(new Date('2026-01-01'), file))).toEqual({
      [id('codex', 's1')]: { thread: 'child', parent: 'main' },
      [id('claude', 's2')]: { thread: 'main' },
      [id('codex', 's3')]: { thread: 'fork' },
    });
    expect((await sessionLinks(new Date(), join(folder, 'missing.sqlite'))).size).toBe(0);
  });

  it('has no titles without a usable database', async () => {
    const broken = join(folder, 'broken.sqlite');
    writeFileSync(broken, 'not a database');
    expect((await threadTitles(['a'], broken)).size).toBe(0);
    expect((await threadTitles(['a'], join(folder, 'missing.sqlite'))).size).toBe(0);
  });

  it('honours T3CODE_HOME when reading titles and session links', async () => {
    const t3 = join(folder, 'custom-t3');
    mkdirSync(join(t3, 'userdata'), { recursive: true });
    const db = new DatabaseSync(join(t3, 'userdata', 'statev2.sqlite'));
    db.exec(`CREATE TABLE orchestration_v2_projection_threads (thread_id TEXT, title TEXT, deleted_at TEXT, payload_json TEXT);
      CREATE TABLE orchestration_v2_projection_provider_threads (thread_id TEXT, driver TEXT, updated_at TEXT, payload_json TEXT);
      INSERT INTO orchestration_v2_projection_threads VALUES ('t1', 'From T3CODE_HOME', NULL, '{}');
      INSERT INTO orchestration_v2_projection_provider_threads VALUES ('t1', 'claudeAgent', '2026-01-02', '{"nativeThreadRef":{"nativeId":"sess-home"}}');`);
    db.close();
    vi.stubEnv('T3CODE_HOME', t3);
    expect([...await threadTitles(['t1'])]).toEqual([['t1', 'From T3CODE_HOME']]);
    expect([...(await sessionLinks(new Date('2026-01-01'))).values()]).toEqual([{ thread: 't1' }]);
  });
});
