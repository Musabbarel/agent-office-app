// What T3 Code knows about its threads, read from its local database. T3 Code has no public interface for this,
// so everything here is optional: any surprise means "nothing known", never an error.
import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

const DATABASE = join(homedir(), '.t3', 'userdata', 'statev2.sqlite');
const MAX_TITLE = 120;

export async function threadTitles(ids: Iterable<string>, file: string = DATABASE): Promise<Map<string, string>> {
  const titles = new Map<string, string>();
  const wanted = [...new Set(ids)];
  if (!wanted.length || !existsSync(file)) return titles;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    // The short timeout keeps a busy database from holding up the server.
    const db = new DatabaseSync(file, { readOnly: true, timeout: 50 });
    try {
      const find = db.prepare('SELECT title FROM orchestration_v2_projection_threads WHERE thread_id = ? AND deleted_at IS NULL');
      for (const id of wanted) {
        const title = find.get(id)?.title;
        if (typeof title === 'string' && title.trim()) titles.set(id, title.trim().slice(0, MAX_TITLE));
      }
    } finally {
      db.close();
    }
  } catch {
    // Another version of T3 Code, a locked file or no SQLite in this Node.
  }
  return titles;
}

export interface SessionLink {
  thread: string;
  /** The thread that started this one as its subagent. */
  parent?: string;
}

/** Id prefixes of the hooks (src/hooks/map.ts) by T3 Code driver. */
const PREFIX: Record<string, string> = { claudeAgent: 'claude', codex: 'codex', antigravity: 'antigravity' };

/**
 * Agent id to thread, for sessions active since `since`. Needed because T3 Code runs all Codex sessions
 * in one shared process, whose hooks cannot see which thread they belong to.
 */
export async function sessionLinks(since: Date, file: string = DATABASE): Promise<Map<string, SessionLink>> {
  const links = new Map<string, SessionLink>();
  if (!existsSync(file)) return links;
  try {
    const { DatabaseSync } = await import('node:sqlite');
    const db = new DatabaseSync(file, { readOnly: true, timeout: 50 });
    try {
      const rows = db.prepare(`SELECT s.driver, s.thread_id AS thread,
          json_extract(s.payload_json, '$.nativeThreadRef.nativeId') AS session,
          json_extract(t.payload_json, '$.lineage.parentThreadId') AS parent,
          json_extract(t.payload_json, '$.lineage.relationshipToParent') AS relation
        FROM orchestration_v2_projection_provider_threads s
        JOIN orchestration_v2_projection_threads t ON t.thread_id = s.thread_id
        WHERE s.updated_at > ?`).all(since.toISOString());
      for (const { driver, thread, session, parent, relation } of rows) {
        const prefix = PREFIX[String(driver)];
        if (!prefix || typeof session !== 'string' || typeof thread !== 'string') continue;
        const id = `${prefix}-${createHash('sha256').update(session).digest('hex').slice(0, 12)}`;
        links.set(id, { thread, ...(relation === 'subagent' && typeof parent === 'string' && { parent }) });
      }
    } finally {
      db.close();
    }
  } catch {
    // As above.
  }
  return links;
}
