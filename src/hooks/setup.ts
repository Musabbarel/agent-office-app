// `setup` / `uninstall`: merges our hooks into each tool's user-level JSON config.
import { randomBytes } from 'node:crypto';
import { accessSync, chmodSync, constants, copyFileSync, lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { isDirectory } from '../server/config.ts';
import { TOOLS, type Tool } from './map.ts';
import { opencodeDir, opencodePlugin, opencodePluginFile } from './opencode.ts';

/** Passed to the hook (which ignores it) so our entries can be recognised, even after the repo moved. */
const MARKER = '--agent-office-hook';
const GROUP = 'agent-office';

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null && !Array.isArray(value);

// From source this is the TypeScript next to us; a packaged build has the bundled hook.
const hookScript = (): string => fileURLToPath(new URL(import.meta.url.endsWith('.ts') ? './hook.ts' : '../hooks/hook.js', import.meta.url));

export function hookCommand(tool: Tool, platform = process.platform, node = process.execPath, script = hookScript()): string {
  // Windows tools may use cmd, PowerShell or bash. A bare `node` plus double quotes works in all three.
  if (platform === 'win32') return `node "${script.replaceAll('\\', '/')}" ${tool} ${MARKER}`;
  const quote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`;
  return `${quote(node)} ${quote(script)} ${tool} ${MARKER}`;
}

interface Target {
  /** Any of these existing means the tool is in use. */
  dirs: () => string[];
  files: () => string[];
  /** Event name to matcher; `null` for no matcher. */
  events: Record<string, string | null>;
  handler: (event: string) => Json;
  next: string;
  /** A tool that takes a plugin file of ours instead of entries in its config. */
  plugin?: () => string;
}

const events = (names: string, matcher: string | null = null): Record<string, string | null> =>
  Object.fromEntries(names.split(' ').map((name) => [name, matcher]));
const command = (tool: Tool, extra: Json): Json => ({ type: 'command', command: hookCommand(tool), ...extra });

// A failing command, for example after this repo was moved, must still answer with JSON.
// No PreToolUse hook: it has to answer with a decision, and approvals are the user's.
// Antigravity runs hooks via `sh -c` on Unix and `cmd /c` on Windows.
const antigravityCommand = (): string =>
  hookCommand('antigravity') + (process.platform === 'win32' ? ' 2>nul || echo {}' : " 2>/dev/null || echo '{}'");

const claudeDir = (): string => process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
const codexDir = (): string => process.env.CODEX_HOME || join(homedir(), '.codex');
const cursorDir = (): string => join(homedir(), '.cursor');
const gemini = (...parts: string[]): string => join(homedir(), '.gemini', ...parts);

const entries = (dir: string): string[] => {
  try {
    return readdirSync(dir);
  } catch {
    return [];
  }
};

/** T3 Code runs Antigravity with its own config folder per provider instance. */
function t3AntigravityDirs(): string[] {
  const root = join(homedir(), '.t3', 'userdata', 'providers', 'antigravity');
  try {
    return readdirSync(root).sort().map((id) => join(root, id, 'config')).filter(isDirectory);
  } catch {
    return [];
  }
}

// Every hook is synchronous: a late async one could overwrite a newer state.
const TARGETS: Record<Tool, Target> = {
  'claude-code': {
    dirs: () => [claudeDir()],
    files: () => [join(claudeDir(), 'settings.json')],
    events: {
      ...events('SessionStart UserPromptSubmit PreToolUse PostToolUse PostToolUseFailure PermissionRequest Stop StopFailure SubagentStart SubagentStop SessionEnd'),
      Notification: 'permission_prompt|elicitation_dialog',
    },
    // `args` runs node directly, without a shell, so no quoting is needed.
    handler: () => ({ type: 'command', command: process.execPath, args: [hookScript(), 'claude-code', MARKER], timeout: 5 }),
    next: 'Restart Claude Code, check /hooks, and accept the folder trust dialog if asked.',
  },
  codex: {
    dirs: () => [codexDir()],
    files: () => [join(codexDir(), 'hooks.json')],
    events: events('SessionStart UserPromptSubmit PreToolUse PostToolUse PermissionRequest Stop Interrupt SubagentStart SubagentStop SessionEnd'),
    handler: (event) => command('codex', { timeout: event === 'SessionEnd' || event === 'Interrupt' ? 3 : 5 }),
    next: 'Restart Codex, run /hooks and trust the new hooks (they are skipped until then). `[features] hooks = false` in config.toml disables them.',
  },
  antigravity: {
    dirs: () => [...['antigravity', 'antigravity-cli', 'antigravity-ide'].map((name) => gemini(name)), ...t3AntigravityDirs()],
    files: () => [gemini('config', 'hooks.json'), ...t3AntigravityDirs().map((dir) => join(dir, 'hooks.json'))],
    events: { ...events('SessionStart PreInvocation Stop'), ...events('PostToolUse', '*') },
    handler: () => ({ type: 'command', command: antigravityCommand(), timeout: 5 }),
    next: 'Restart Antigravity and check the hooks with /hooks (CLI) or Customizations > Hooks (IDE).',
  },
  'gemini-cli': {
    // Antigravity lives in the same folder, and our setup of it makes `config`: neither means Gemini CLI.
    dirs: () => (entries(gemini()).some((name) => !/^(config$|antigravity)/.test(name)) ? [gemini()] : []),
    files: () => [gemini('settings.json')],
    events: events('SessionStart BeforeAgent BeforeModel BeforeTool AfterTool Notification AfterAgent SessionEnd', '*'),
    // Gemini counts the timeout in milliseconds.
    handler: () => command('gemini-cli', { name: GROUP, timeout: 5000 }),
    next: 'Restart Gemini CLI and check /hooks. `hooksConfig.enabled: false` disables hooks.',
  },
  opencode: {
    dirs: () => [opencodeDir()],
    files: () => [opencodePluginFile()],
    events: {},
    handler: () => ({}),
    plugin: () => opencodePlugin(MARKER, hookScript()),
    next: 'Restart OpenCode and its background server (`opencode service restart`).',
  },
  cursor: {
    dirs: () => [cursorDir()],
    files: () => [join(cursorDir(), 'hooks.json')],
    // No hook that gates an action: those must answer allow or deny, and approvals are the user's.
    events: events('sessionStart beforeSubmitPrompt postToolUse postToolUseFailure afterFileEdit stop sessionEnd'),
    handler: () => command('cursor', { timeout: 5 }),
    next: 'Restart Cursor and check Settings > Hooks.',
  },
};

const isOurs = (handler: unknown): boolean =>
  isObject(handler) &&
  [handler.command, ...(Array.isArray(handler.args) ? handler.args : [])].some(
    (part) => typeof part === 'string' && part.split(' ').includes(MARKER),
  );

/** Removes our handlers, and only the containers that this left empty. */
function strip(hooks: Json): boolean {
  let removed = false;
  for (const [event, entries] of Object.entries(hooks)) {
    if (!Array.isArray(entries)) continue;
    const kept = entries.flatMap((entry: unknown) => {
      if (isOurs(entry)) return [];
      if (!isObject(entry) || !Array.isArray(entry.hooks)) return [entry];
      const handlers = entry.hooks.filter((handler) => !isOurs(handler));
      if (handlers.length === entry.hooks.length) return [entry];
      return handlers.length ? [{ ...entry, hooks: handlers }] : [];
    });
    if (isDeepStrictEqual(kept, entries)) continue;
    removed = true;
    if (kept.length) hooks[event] = kept;
    else delete hooks[event];
  }
  return removed;
}

/** The new config, or a thrown reason why the file must not be touched. */
function edit(tool: Tool, config: Json, install: boolean): Json {
  const target = TARGETS[tool];
  const key = tool === 'antigravity' ? GROUP : 'hooks';
  const result = structuredClone(config);
  const current = result[key];
  if (current !== undefined && !isObject(current)) throw new Error(`"${key}" is not an object`);
  const hooks: Json = current ?? {};
  const removed = strip(hooks);
  if (install) {
    if (tool === 'antigravity' && !removed && current !== undefined) throw new Error(`a hook named "${GROUP}" already exists`);
    for (const [event, matcher] of Object.entries(target.events)) {
      const entries = hooks[event] ?? [];
      if (!Array.isArray(entries)) throw new Error(`"${key}.${event}" is not a list`);
      const handler = target.handler(event);
      // Antigravity takes bare handlers for events that are not about a tool.
      // Cursor knows no other form.
      const flat = tool === 'cursor' || (tool === 'antigravity' && matcher === null);
      hooks[event] = [...entries, flat ? handler : { ...(matcher === null ? {} : { matcher }), hooks: [handler] }];
    }
    result[key] = hooks;
    // Cursor requires it; a file that has hooks already has it.
    if (tool === 'cursor' && !Object.keys(config).length) result.version = 1;
  } else if (removed && !Object.keys(hooks).length) {
    delete result[key];
  }
  return result;
}

const read = (file: string): string | undefined => {
  try {
    return readFileSync(file, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};

/** Where a write must land so that a symlinked config stays a symlink. */
function writeTarget(file: string): string {
  try {
    return realpathSync(file);
  } catch {
    try {
      if (lstatSync(file).isSymbolicLink()) return writeTarget(resolve(dirname(file), readlinkSync(file)));
    } catch {
      // The file does not exist yet.
    }
    return file;
  }
}

function writeAtomic(file: string, content: string | Buffer): void {
  const target = writeTarget(file);
  mkdirSync(dirname(target), { recursive: true });
  const mode = read(target) === undefined ? undefined : statSync(target).mode;
  const temp = `${target}.${randomBytes(6).toString('hex')}.tmp`;
  try {
    // These files hold keys: never readable by others, not even before the old mode is back.
    writeFileSync(temp, content, { mode: 0o600, flag: 'wx' });
    if (mode !== undefined) chmodSync(temp, mode);
    renameSync(temp, target);
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Writes or removes our plugin file. A file of that name without our marker is someone else's. */
function changePlugin(source: string, file: string, install: boolean): string | undefined {
  const text = read(file);
  if (text !== undefined && !text.includes(MARKER)) {
    if (install) throw new Error('a file of that name exists that is not ours');
    return undefined;
  }
  if (install) {
    if (text === source) return undefined;
    writeAtomic(file, source);
    return `Added the plugin ${file}`;
  }
  if (text === undefined) return undefined;
  rmSync(file);
  return `Removed ${file}`;
}

/** Returns a message, or `undefined` when there was nothing to change. */
function change(tool: Tool, file: string, install: boolean): string | undefined {
  const plugin = TARGETS[tool].plugin;
  if (plugin) return changePlugin(plugin(), file, install);
  const backup = `${file}.agent-office.bak`;
  const text = read(file);
  if (text === undefined && !install) return undefined;

  const parse = (json: string): unknown => JSON.parse(json.replace(/^\uFEFF/, ''));
  let config: unknown;
  try {
    config = text === undefined ? {} : parse(text);
  } catch {
    throw new Error('it is not valid JSON (comments are not supported)');
  }
  if (!isObject(config)) throw new Error('it is not a JSON object');
  const next = edit(tool, config, install);
  if (isDeepStrictEqual(next, config)) return undefined;
  // Replacing the file would get around a write protection that somebody set on purpose.
  if (text !== undefined) {
    try {
      accessSync(file, constants.W_OK);
    } catch {
      throw new Error('it is read-only');
    }
  }

  if (install) {
    if (text !== undefined && !text.includes(MARKER) && read(backup) === undefined) copyFileSync(file, backup);
  } else {
    // If nothing else changed since setup, put the original bytes back.
    const original = read(backup);
    let same = false;
    try {
      same = original !== undefined && isDeepStrictEqual(parse(original), next);
    } catch {
      // A damaged backup is ignored.
    }
    if (same) {
      writeAtomic(file, readFileSync(backup));
      rmSync(backup);
      return `Removed the hooks from ${file}`;
    }
    // No backup and nothing left: setup created this file.
    const empty = Object.keys(next).every((key) => tool === 'cursor' && key === 'version');
    if (original === undefined && empty && !lstatSync(file).isSymbolicLink()) {
      rmSync(file);
      return `Removed ${file}`;
    }
  }
  const indent = /^[ \t]+/m.exec(text ?? '')?.[0] ?? 2;
  writeAtomic(file, `${JSON.stringify(next, null, indent)}\n`);
  return install ? `Added hooks to ${file}` : `Removed the hooks from ${file}`;
}

export const foundTools = (): Tool[] => TOOLS.filter((tool) => TARGETS[tool].dirs().some(isDirectory));
export const hookFiles = (tool: Tool): string[] => TARGETS[tool].files();

const isHere = (tool: Tool, handler: unknown): boolean =>
  isOurs(handler) &&
  isObject(handler) &&
  ((Array.isArray(handler.args) && handler.args.includes(hookScript())) ||
    (typeof handler.command === 'string' && handler.command.startsWith(hookCommand(tool))));

/** Whether a config of this tool has our hooks; with `here`, only hooks that run this installation. */
export function hasHooks(tool: Tool, here = false): boolean {
  return hookFiles(tool).some((file) => {
    try {
      const text = read(file);
      if (!text?.includes(MARKER)) return false;
      if (!here) return true;
      const config = JSON.parse(text.replace(/^\uFEFF/, ''));
      const hooks = isObject(config) ? config[tool === 'antigravity' ? GROUP : 'hooks'] : undefined;
      if (!isObject(hooks)) return false;
      return Object.values(hooks).some(
        (entries) =>
          Array.isArray(entries) &&
          entries.some((entry) => isHere(tool, entry) || (isObject(entry) && Array.isArray(entry.hooks) && entry.hooks.some((h) => isHere(tool, h)))),
      );
    } catch {
      return false;
    }
  });
}

export function setupHooks(action: 'setup' | 'uninstall', names: string[] = []): { messages: string[]; ok: boolean } {
  const unknown = names.filter((name) => !(TOOLS as readonly string[]).includes(name));
  if (unknown.length) return { messages: [`Unknown tool: ${unknown.join(', ')}. Use ${TOOLS.join(', ')}.`], ok: false };
  const install = action === 'setup';
  const tools = names.length ? (names as Tool[]) : install ? foundTools() : TOOLS;
  const messages: string[] = [];
  let ok = true;
  for (const tool of new Set(tools)) {
    let changed = false;
    let failed = false;
    for (const file of hookFiles(tool)) {
      try {
        const message = change(tool, file, install);
        if (!message) continue;
        changed = true;
        messages.push(`${tool}: ${message}`);
      } catch (error) {
        ok = false;
        failed = true;
        messages.push(`${tool}: left ${file} unchanged, because ${(error as Error).message}.`);
      }
    }
    if (changed && install) messages[messages.length - 1] += `\n  ${TARGETS[tool].next}`;
    if (!changed && !failed && (install || names.length)) messages.push(`${tool}: ${install ? 'already set up' : 'nothing to remove'}`);
  }
  if (!messages.length) messages.push(install ? 'No supported tool found. Name one: agent-office setup <tool>' : 'No hooks to remove.');
  return { messages, ok };
}
