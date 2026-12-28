// The body of `hook.ts`: reads one hook event on stdin and updates a status file.
import { randomBytes } from 'node:crypto';
import { closeSync, lstatSync, mkdirSync, openSync, readdirSync, readSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
import { findProject, gitHead, privateDir, readRegular, realPath } from '../server/config.ts';
import { DOCUMENT_FILE, isDocumentPath } from '../shared/documents.ts';
import { CRASHED_REMOVE_AFTER_MS, FORGET_AFTER_MS, HOME_AFTER_MS, TEMP_REMOVE_AFTER_MS } from '../shared/stale.ts';
import { cursorEvent } from './cursor.ts';
import { ALLOW_FLAG, buildStatus, mapHook, OWN_FILE, TOOLS, type Change, type Tool } from './map.ts';

const MAX_STDIN = 8 * 1024 * 1024;
const TRANSCRIPT_TAIL = 256 * 1024;
const exit = (): never => process.exit(0);

process.on('uncaughtException', exit);
process.on('unhandledRejection', exit);
setTimeout(exit, 900);

const isLink = (path: string): boolean => {
  try {
    return lstatSync(path).isSymbolicLink();
  } catch {
    return false;
  }
};

const readJson = (file: string): unknown => {
  try {
    return JSON.parse(readRegular(file, 1024 * 1024));
  } catch {
    return undefined;
  }
};

/** The model of the latest assistant record in the transcript's tail. Nothing else leaves this function. */
function transcriptModel(event: Record<string, unknown>, subagent: boolean): string | undefined {
  let path = event.transcript_path;
  if (subagent) {
    // Claude Code keeps subagents in <session>/subagents/agent-<id>.jsonl, next to <session>.jsonl.
    // The lead's transcript is never used for them: their model may differ.
    const id = event.agent_id;
    path =
      event.agent_transcript_path ??
      (typeof path === 'string' && path.endsWith('.jsonl') && typeof id === 'string' && /^[\w-]+$/.test(id)
        ? join(path.slice(0, -'.jsonl'.length), 'subagents', `agent-${id}.jsonl`)
        : undefined);
  }
  if (typeof path !== 'string' || !path) return;
  try {
    const stats = statSync(path);
    // Opening a pipe would block past the timer.
    if (!stats.isFile()) return;
    const buffer = Buffer.alloc(Math.min(stats.size, TRANSCRIPT_TAIL));
    const file = openSync(path, 'r');
    let length;
    try {
      length = readSync(file, buffer, 0, buffer.length, stats.size - buffer.length);
    } finally {
      closeSync(file);
    }
    const lines = buffer.toString('utf8', 0, length).split('\n');
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i]!.includes('"model"')) continue;
      try {
        const record = JSON.parse(lines[i]!);
        const model = record.message?.model;
        if (record.type !== 'assistant' || (!subagent && record.isSidechain)) continue;
        // Rejects placeholders such as "<synthetic>".
        if (typeof model === 'string' && /^[\w.:/@[\]-]{1,80}$/.test(model)) return model;
      } catch {
        // Cut off at the start of the tail, still being written, or garbage.
      }
    }
  } catch {
    // Missing or unreadable.
  }
}

function rename(from: string, to: string): void {
  for (let attempt = 0; ; attempt++) {
    try {
      return renameSync(from, to);
    } catch (error) {
      // Windows refuses while another process has the target open.
      if (attempt === 5) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 10);
    }
  }
}

function writeStatus(folder: string, id: string, status: object): void {
  const temp = join(folder, `.${id}.json.${randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(temp, `${JSON.stringify(status)}\n`, { flag: 'wx', mode: 0o600 });
    rename(temp, join(folder, `${id}.json`));
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Marks a closed session's file as ended; the agent stays in the office for a while and then at home. */
function end(folder: string, id: string): void {
  const stored = readJson(join(folder, `${id}.json`)) as Record<string, unknown> | null | undefined;
  if (!stored || typeof stored !== 'object') return;
  const updated = String(stored.updated_at);
  // Work that had already stopped (interrupted, or silent long enough to be home) must not bring it back.
  const stopped = stored.state === 'idle' ||
    (stored.state !== 'waiting_for_user' && Date.now() - Date.parse(updated) > HOME_AFTER_MS);
  // A closed session waits for nothing any more: its work ends now.
  const { waiting, ...rest } = stored;
  const finished_at = waiting
    ? new Date().toISOString()
    : (stored.finished_at ?? (stopped && Date.parse(updated) ? updated : new Date().toISOString()));
  writeStatus(folder, id, { ...rest, finished_at, closed: true });
}

/** Removes this hook's long-forgotten and leftover temp files, and files of crashed sessions. */
function prune(folder: string): void {
  for (const name of readdirSync(folder)) {
    const target = name.replace(/^\.(.+)\.[0-9a-f]+\.tmp$/, '$1');
    if (!OWN_FILE.test(target)) continue;
    try {
      const file = join(folder, name);
      const age = Date.now() - statSync(file).mtimeMs;
      if (age <= (target === name ? FORGET_AFTER_MS : TEMP_REMOVE_AFTER_MS)) continue;
      if (target === name && age <= CRASHED_REMOVE_AFTER_MS) {
        const status = readJson(file) as { state?: unknown; finished_at?: unknown } | null | undefined;
        const stoppedSub = name.includes('-sub-') && ['reporting', 'done', 'error'].includes(status?.state as string);
        // An open session that is merely quiet or waiting keeps its file.
        if (!status?.finished_at && !stoppedSub) continue;
      }
      rmSync(file, { force: true });
    } catch {
      // Removed by a parallel hook.
    }
  }
}

/** The non-delegated lead of this project that wrote last. */
function activeLead(folder: string, self: string): string | null {
  let best: { id: string; at: number } | null = null;
  for (const name of readdirSync(folder)) {
    if (name.startsWith('.') || !name.endsWith('.json') || name === `${self}.json`) continue;
    const lead = readJson(join(folder, name)) as Record<string, unknown> | null | undefined;
    const id = name.slice(0, -'.json'.length);
    if (lead?.role !== 'lead' || lead.delegated || lead.closed || lead.id !== id) continue;
    const at = Date.parse(String(lead.updated_at));
    if (at > (best?.at ?? 0)) best = { id, at };
  }
  return best?.id ?? null;
}

/** A delegated T3 Code session is a subagent. Its lead is chosen at its first write and then kept. */
function delegated(change: Extract<Change, { kind: 'set' }>, previous: unknown, folder: string): Change {
  if (change.parentId || !process.env.T3CODE_THREAD_ID?.startsWith('thread:delegated-task:')) return change;
  const stored = previous as { parent_id?: unknown } | null | undefined;
  const parentId = stored
    ? (typeof stored.parent_id === 'string' ? stored.parent_id : null)
    : activeLead(folder, change.id);
  const state = parentId && change.state === 'assigning' ? 'thinking' : change.state;
  return { ...change, parentId, state, delegated: true };
}

/** The project-relative paths of the documents a tool wrote; anything outside the project is dropped. */
function inProject(paths: string[], cwd: unknown, root: string): string[] {
  return paths.flatMap((path) => {
    if (!DOCUMENT_FILE.test(path) || (!isAbsolute(path) && typeof cwd !== 'string')) return [];
    const rest = relative(root, realPath(resolve(String(cwd ?? root), path))).split(sep).join('/');
    return isDocumentPath(rest) ? [rest] : [];
  });
}

/** Those of the named documents that changed since the agent's last event, which was the start of the command. */
function changedSince(paths: string[], since: unknown, root: string): string[] {
  const start = Date.parse(String(since));
  return paths.filter((path) => {
    try {
      return statSync(join(root, path)).mtimeMs >= start;
    } catch {
      return false;
    }
  });
}

function apply(tool: Tool, change: Change, event: Record<string, unknown>): void {
  const workspaces = Array.isArray(event.workspacePaths) ? event.workspacePaths : [];
  const folders = [event.cwd, ...(tool === 'antigravity' ? workspaces : [])];
  let project;
  let cwd = '';
  for (const folder of folders) {
    if (typeof folder === 'string' && folder) project = findProject((cwd = folder));
    if (project) break;
  }
  if (!project) return;

  const office = join(project.path, '.agent-office');
  const agents = join(office, 'agents');
  // A link could lead the writes out of the project.
  if (isLink(office) || isLink(agents)) return;

  if (change.kind === 'set') {
    if (change.documents) change = { ...change, documents: inProject(change.documents, event.cwd, project.path) };
    const created = privateDir(office);
    mkdirSync(agents, { recursive: true, mode: 0o700 });
    // Keeps status files out of the project's own repository.
    if (created !== undefined) writeFileSync(join(office, '.gitignore'), '*\n', { flag: 'wx', mode: 0o600 });
    const file = join(agents, `${change.id}.json`);
    const previous = readJson(file) as { model?: unknown; updated_at?: unknown } | null | undefined;
    if (change.mentioned) {
      const made = changedSince(inProject(change.mentioned, event.cwd, project.path), previous?.updated_at, project.path);
      if (made.length) change = { ...change, documents: [...(change.documents ?? []), ...made] };
    }
    // Claude Code may send no model. Read it when none is stored, and at turn end to catch a switch.
    const turnEnd = change.state === 'done' || change.state === 'reporting' || change.state === 'error';
    if (tool === 'claude-code' && !change.model && (turnEnd || !previous?.model)) {
      change = { ...change, model: transcriptModel(event, change.parentId !== null) };
    }
    change = { ...change, ...gitHead(realPath(cwd)), thread: process.env.T3CODE_THREAD_ID };
    const status = buildStatus(tool, delegated(change, previous, agents) as typeof change, previous, project.name);
    writeStatus(agents, change.id, status);
    if (change.prune) prune(agents);
  } else {
    for (const name of readdirSync(agents)) {
      if (name === `${change.id}.json` || (name.startsWith(`${change.id}-sub-`) && OWN_FILE.test(name))) {
        end(agents, name.slice(0, -'.json'.length));
      }
    }
    if (change.prune) prune(agents);
  }
}

function main(): void {
  const tool = process.argv[2] as Tool;
  // These expect a JSON object from every hook (`{}` decides nothing); the others treat silence as "no opinion".
  // Antigravity's docs call `{}` a pass-through, but its ACP build denies the tool call without an explicit decision.
  if (process.argv.includes(ALLOW_FLAG)) writeSync(1, '{"decision":"allow"}\n');
  else if (tool === 'gemini-cli' || tool === 'antigravity' || tool === 'cursor') writeSync(1, '{}\n');
  if (!TOOLS.includes(tool)) exit();

  const chunks: Buffer[] = [];
  let size = 0;
  process.stdin.on('error', exit);
  process.stdin.on('data', (chunk: Buffer) => {
    // Oversized input is still drained, so the agent never sees a broken pipe.
    size += chunk.length;
    if (size <= MAX_STDIN) chunks.push(chunk);
  });
  process.stdin.on('end', () => {
    try {
      if (size <= MAX_STDIN) {
        const input = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        const event = tool === 'cursor' ? cursorEvent(input) : input;
        const change = mapHook(tool, event);
        if (change) apply(tool, change, event);
      }
    } catch {
      // Bad input, broken config or an unwritable project: stay silent.
    }
    exit();
  });
}

main();
