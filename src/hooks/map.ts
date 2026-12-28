// Pure mapping from one hook event to a change of one status file. No I/O.
import { createHash } from 'node:crypto';
import { DOCUMENT_FILE } from '../shared/documents.ts';
import { MILESTONES, type Milestone } from '../shared/extras.ts';
import type { AgentStatus, Provider } from '../shared/schema.ts';
import { STATES, WAIT_STATES, type Wait, type WritableState } from '../shared/states.ts';
import { milestonesIn } from './milestones.ts';

export const TOOLS = ['claude-code', 'codex', 'antigravity', 'gemini-cli', 'opencode', 'cursor'] as const;
/** On the PreToolUse command that older versions of `setup` installed for Antigravity, which must answer with a decision. */
export const ALLOW_FLAG = '--allow';
export type Tool = (typeof TOOLS)[number];

export type Change =
  /** Mark a closed session's file and the files of its subagents as ended. */
  | { kind: 'end'; id: string; prune?: boolean }
  | {
      kind: 'set';
      id: string;
      parentId: string | null;
      /** The turn ended with something of its own still to come. */
      waiting?: Wait;
      /** Missing name or model means "keep the stored one". */
      name?: string;
      model?: string;
      state: WritableState;
      activity: string;
      milestones?: Milestone[];
      /** Documents this tool call wrote: as the tool named them until `run.ts` makes them project-relative. */
      documents?: string[];
      /** Documents a shell command names; `run.ts` keeps those that changed while it ran. */
      mentioned?: string[];
      /** Where the agent's folder is checked out; set by `run.ts`. */
      branch?: string;
      worktree?: true;
      /** The T3 Code thread the hook runs in; set by `run.ts`. */
      thread?: string;
      /** Between two tools of a turn: what was just shown stays for a moment. */
      keepTool?: boolean;
      /** A session T3 Code started as a delegated task; never picked as a lead for another one. */
      delegated?: boolean;
      /** A session that opens: it has just arrived, whatever it did before. */
      arrived?: boolean;
      /** Also remove this hook's long-finished files. */
      prune?: boolean;
    };

const PREFIX: Record<Tool, string> = { 'claude-code': 'claude', codex: 'codex', antigravity: 'antigravity', 'gemini-cli': 'gemini', opencode: 'opencode', cursor: 'cursor' };
const NAME: Record<Tool, string> = { 'claude-code': 'Claude', codex: 'Codex', antigravity: 'Antigravity', 'gemini-cli': 'Gemini', opencode: 'OpenCode', cursor: 'Cursor' };

/** The ids this hook generates, so cleanup never touches anyone else's files. */
export const OWN_FILE = /^(claude|codex|antigravity|gemini|opencode|cursor)-[0-9a-f]{12}(-sub-[0-9a-f]{8})?\.json$/;

const words = (text: string): Set<string> => new Set(text.split(' '));
const READ = words(
  'Read Grep Glob LS NotebookRead WebFetch WebSearch read_file read_many_files list_directory grep_search search_file_content glob google_web_search web_fetch read_mcp_resource list_mcp_resources search_web read_resource list_resources read glob grep webfetch websearch',
);
const EDIT = words('Edit Write MultiEdit NotebookEdit apply_patch replace write_file edit_file edit write patch StrReplace');
const SHELL = words('Bash PowerShell exec_command run_shell_command run_command shell bash Shell');
const SPAWN = words('Agent Task spawn_agent invoke_subagent subagent task');
const ASK = words('AskUserQuestion ExitPlanMode ask_question ask_user question');
const PATCH = words('apply_patch patch');
const TOOL_STATES = words('reading writing coding running assigning');
const KEEP_TOOL_MS = 10_000;
const PROSE = /\.(md|markdown|mdx|txt|rst|adoc|org|tex)$/i;

type Json = Record<string, unknown>;
const object = (value: unknown): Json => (typeof value === 'object' && value !== null ? (value as Json) : {});
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const short = (value: unknown, max = 80): string =>
  text(value).replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim().slice(0, max);
const hash = (value: string, length: number): string => createHash('sha256').update(value).digest('hex').slice(0, length);
/** Only the file name is ever stored, whichever separator the path uses. */
const fileName = (path: string): string => short(path.split(/[/\\]/).filter(Boolean).pop(), 60);

export function providerFor(tool: Tool, model: string): Provider {
  if (tool === 'claude-code') return 'anthropic';
  if (tool === 'codex') return 'openai';
  if (tool === 'gemini-cli') return 'google';
  // These two run models of many makers, so the look follows the tool.
  if (tool === 'opencode' || tool === 'cursor') return tool;
  if (/claude/i.test(model)) return 'anthropic';
  return /gpt|openai|^o\d/i.test(model) ? 'openai' : 'google';
}

/** Claude Code's task types. Left out: its own housekeeping, and teammates, which stay listed while they idle. */
const WAIT_OF: Record<string, Wait> = {
  shell: 'command', monitor: 'command', 'MCP task': 'command', subagent: 'result', workflow: 'result', 'cloud session': 'result',
};

/** What a turn that just ended still waits for. Reads only the kind: commands and prompts hold secrets. */
function waitsFor(tool: Tool, event: Json): Wait | undefined {
  // Antigravity only says that something is still running.
  if (tool === 'antigravity') return event.fullyIdle === false ? 'command' : undefined;
  if (tool !== 'claude-code') return;
  const tasks = Array.isArray(event.background_tasks) ? event.background_tasks : [];
  const kinds = tasks.map((task) => WAIT_OF[text(object(task).type)]);
  if (kinds.includes('result')) return 'result';
  // Timers and scheduled wake-ups.
  return kinds.includes('command') || (Array.isArray(event.session_crons) && event.session_crons.length) ? 'command' : undefined;
}

/** Never returns prompt text, commands or file contents: those can hold secrets. */
function toolUse(name: string, input: unknown): { state: WritableState; activity: string } {
  const args = object(input);
  if (ASK.has(name)) return { state: 'waiting_for_user', activity: 'Has a question for you' };
  if (SPAWN.has(name)) return { state: 'assigning', activity: 'Handing out tasks' };
  if (SHELL.has(name)) {
    const description = short(args.description);
    // Some tools repeat the command as its description.
    const safe = description && description !== short(args.command);
    return { state: 'running', activity: safe ? description : 'Running a command' };
  }
  let path = text(args.file_path ?? args.filePath ?? args.notebook_path ?? args.path ?? args.Path ?? args.AbsolutePath ?? args.TargetFile);
  if (PATCH.has(name)) {
    const patch = typeof input === 'string' ? input : text(args.command ?? args.input ?? args.patch ?? args.patchText);
    path = /^\*\*\* (?:Add|Update|Delete) File: (.+)$/m.exec(patch)?.[1]?.trim() ?? path;
  }
  const file = fileName(path);
  if (EDIT.has(name)) {
    return { state: PROSE.test(file) ? 'writing' : 'coding', activity: `Editing ${file || 'files'}` };
  }
  if (READ.has(name)) {
    if (/web/i.test(name)) return { state: 'reading', activity: /search/i.test(name) ? 'Searching the web' : 'Reading a web page' };
    if (/grep|glob|search/i.test(name)) return { state: 'reading', activity: 'Searching the code' };
    return { state: 'reading', activity: `Reading ${file || 'files'}` };
  }
  return { state: 'thinking', activity: `Using ${short(name, 60) || 'a tool'}` };
}

/**
 * A command counts only when its event proves success. Claude Code sends PostToolUse only for tools
 * that succeeded (failures are PostToolUseFailure). Codex also sends it for failed commands, so an
 * explicit exit code 0 is required, as for OpenCode and Cursor. Gemini CLI reports no reliable exit status and Antigravity's
 * PostToolUse is not counted either.
 */
function passed(tool: Tool, event: Json): Milestone[] {
  const input = object(event.tool_input);
  if (!SHELL.has(text(event.tool_name)) || input.run_in_background) return [];
  const response = object(event.tool_response);
  if (tool === 'claude-code') {
    if (response.interrupted || response.backgroundTaskId) return [];
  } else if (tool === 'codex' || tool === 'opencode' || tool === 'cursor') {
    const code = response.exit_code ?? object(response.metadata).exit_code;
    const output = text(event.tool_response) || text(response.output);
    if (code !== 0 && !(code === undefined && /^(?:Exit code: 0|Process exited with code 0)$/m.test(output.slice(0, 400)))) return [];
  } else return [];
  const command = input.command ?? input.cmd;
  return milestonesIn(Array.isArray(command) ? text(command[2]) : text(command));
}

/** The .md/.pdf files a file tool writes. Only paths leave this function. */
function written(name: string, input: unknown): string[] {
  const args = object(input);
  let paths: string[];
  if (PATCH.has(name)) {
    const patch = typeof input === 'string' ? input : text(args.command ?? args.input ?? args.patch ?? args.patchText);
    paths = [...patch.matchAll(/^\*\*\* (?:Add File|Update File|Move to): (.+)$/gm)].map((match) => match[1]!.trim());
  } else if (EDIT.has(name)) {
    paths = [text(args.file_path ?? args.filePath ?? args.path ?? args.Path ?? args.AbsolutePath ?? args.TargetFile)];
  } else return [];
  return paths.filter((path) => DOCUMENT_FILE.test(path)).slice(0, 20);
}

/** The .md/.pdf files a shell command names. The command itself is never kept. */
function mentioned(name: string, input: unknown): string[] {
  if (!SHELL.has(name)) return [];
  const { command, cmd, CommandLine } = object(input);
  const line = command ?? cmd ?? CommandLine;
  const found = (Array.isArray(line) ? line.map(text).join(' ') : text(line)).match(/[^\s'"`=(){}[\];|&<>,]+\.(?:md|pdf)(?![\w.])/gi);
  return [...new Set(found)].slice(0, 20);
}

export function mapHook(tool: Tool, input: unknown): Change | null {
  const event = object(input);
  const antigravity = tool === 'antigravity';
  const name = text(antigravity ? event.hookEventName : event.hook_event_name);
  const conversation = text(antigravity ? event.conversationId : event.session_id);
  if (!conversation) return null;
  const session = (antigravity && text(event.rootConversationId)) || conversation;
  const lead = `${PREFIX[tool]}-${hash(session, 12)}`;
  if (name === 'SessionEnd') return { kind: 'end', id: lead, prune: true };

  let subagent = antigravity ? (session !== conversation ? conversation : '') : text(event.agent_id);
  // Claude can run a whole session as a named agent, so a session start is always the lead's.
  if (name === 'SessionStart' && !antigravity) subagent = '';
  const model = short(antigravity ? event.modelName : (event.model ?? object(event.llm_request).model), 80);

  const set = (state: WritableState, activity: string, prune = false): Change => ({
    kind: 'set',
    id: subagent ? `${lead}-sub-${hash(subagent, 8)}` : lead,
    parentId: subagent ? lead : null,
    name: subagent ? short(event.agent_type, 40) || undefined : NAME[tool],
    model: model || undefined,
    state,
    activity,
    prune,
  });
  const used = (): Change => {
    const call = object(event.toolCall);
    const { state, activity } = antigravity
      ? toolUse(text(call.name), call.args)
      : toolUse(text(event.tool_name), event.tool_input);
    // Only a lead hands out tasks in the meeting room.
    return set(subagent && state === 'assigning' ? 'thinking' : state, activity);
  };

  switch (name) {
    case 'SessionStart':
      if (subagent) return set('thinking', 'Starting', true);
      // Compaction restarts the session in the middle of a turn.
      return event.source === 'compact' ? set('thinking', 'Thinking') : ({ ...set('idle', 'Ready', true), arrived: true } as Change);
    case 'UserPromptSubmit':
    case 'PermissionAnswered':
    case 'BeforeAgent':
    case 'BeforeModel':
      return set('thinking', 'Thinking');
    case 'PreInvocation':
      return { ...set('thinking', 'Thinking'), keepTool: true } as Change;
    case 'PreToolUse':
    case 'BeforeTool': {
      const call = object(event.toolCall);
      const documents = antigravity ? written(text(call.name), call.args) : [];
      return { ...used(), ...(documents.length && { documents }) } as Change;
    }
    case 'PostToolUse': {
      if (antigravity) {
        // The only event about a tool that `setup` installs: it shows what was just done.
        const call = object(event.toolCall);
        const tool_ = text(call.name);
        const done = !tool_ || ASK.has(tool_) ? set('thinking', 'Thinking') : used();
        const documents = event.error ? [] : written(tool_, call.args);
        const named = mentioned(tool_, call.args);
        return { ...done, ...(documents.length && { documents }), ...(named.length && { mentioned: named }) } as Change;
      }
      const milestones = passed(tool, event);
      const documents = written(text(event.tool_name), event.tool_input);
      const named = mentioned(text(event.tool_name), event.tool_input);
      return {
        ...set('thinking', 'Thinking'), ...(milestones.length && { milestones }), ...(documents.length && { documents }),
        ...(named.length && { mentioned: named }),
      } as Change;
    }
    case 'PostToolUseFailure':
      return set('thinking', 'Thinking');
    case 'AfterTool': {
      const documents = written(text(event.tool_name), event.tool_input);
      const named = mentioned(text(event.tool_name), event.tool_input);
      return { ...set('thinking', 'Thinking'), ...(documents.length && { documents }), ...(named.length && { mentioned: named }) } as Change;
    }
    case 'PermissionRequest': {
      const toolName = short(event.tool_name, 40);
      return set('waiting_for_user', toolName ? `Needs your approval: ${toolName}` : 'Needs your approval');
    }
    case 'Notification':
      return ['permission_prompt', 'elicitation_dialog', 'ToolPermission'].includes(text(event.notification_type))
        ? set('waiting_for_user', 'Needs your approval')
        : null;
    case 'SubagentStart':
      return subagent ? set('thinking', 'Starting') : null;
    case 'SubagentStop':
      return subagent ? set('reporting', 'Reporting back', true) : null;
    case 'Stop':
    case 'AfterAgent':
      if (event.terminationReason === 'ERROR') return set('error', 'Turn failed');
      if (subagent) return set('reporting', 'Reporting back', true);
      {
        const waiting = waitsFor(tool, event);
        if (!waiting) return set('done', 'Done');
        return { ...set('done', STATES[WAIT_STATES[waiting]].label), waiting } as Change;
      }
    case 'StopFailure':
      return set('error', 'Turn failed');
    case 'Interrupt':
      return set('idle', 'Interrupted');
    default:
      return null;
  }
}

/** Merges a change into the stored status (which may be missing or damaged). */
export function buildStatus(
  tool: Tool,
  change: Extract<Change, { kind: 'set' }>,
  previous: unknown,
  project: string,
  now: Date = new Date(),
): AgentStatus {
  const stored = object(previous);
  const model = change.model ?? short(stored.model, 80);
  const milestones: Partial<Record<Milestone, string>> = {};
  for (const key of MILESTONES) {
    const at = change.milestones?.includes(key) ? now.toISOString() : text(object(stored.milestones)[key]);
    if (at) milestones[key] = at;
  }
  // Hooks write these two only when work ends. Repeats and later idle writes keep the first time.
  const ends = change.state === 'done' || change.state === 'reporting';
  // A wait was not the end of the work: what follows it ends the work anew.
  const before = stored.waiting ? '' : text(stored.finished_at);
  const finished = !change.arrived && (ends || change.state === 'idle') ? before || (ends ? now.toISOString() : '') : '';
  const arrived = change.arrived ? now.toISOString() : text(stored.arrived_at);
  // The newest 20; older ones stay listed by the server while it runs.
  const documents = new Map<string, string>();
  for (const entry of Array.isArray(stored.documents) ? stored.documents : []) {
    const { path, at } = object(entry);
    if (text(path) && text(at)) documents.set(text(path), text(at));
  }
  for (const path of change.documents ?? []) {
    documents.delete(path);
    documents.set(path, now.toISOString());
  }
  // Subagents inside a session are their own persons. The first thread stays: a new Antigravity process
  // may report an older session's event under its own thread.
  const thread = change.id.includes('-sub-') ? '' : text(stored.thread_id) || change.thread;
  return {
    ...(thread && thread.length <= 200 && { thread_id: thread }),
    ...(documents.size && { documents: [...documents].slice(-20).map(([path, at]) => ({ path, at })) }),
    // Never carried over: what no longer applies goes away.
    ...(change.branch && { branch: change.branch }),
    ...(change.worktree && { worktree: true }),
    ...(finished && { finished_at: finished }),
    ...(change.waiting && { waiting: change.waiting }),
    ...(arrived && { arrived_at: arrived }),
    ...(Object.keys(milestones).length && { milestones }),
    ...(change.delegated && { delegated: true }),
    id: change.id,
    name: change.name ?? (short(stored.name, 80) || 'Subagent'),
    provider: providerFor(tool, model),
    tool,
    model,
    role: change.parentId ? 'subagent' : 'lead',
    parent_id: change.parentId,
    // Hooks never choose a room: everyone in a project is one team.
    team_id: null,
    ...(change.keepTool && TOOL_STATES.has(text(stored.state)) && now.getTime() - Date.parse(text(stored.updated_at)) < KEEP_TOOL_MS
      ? { state: stored.state as WritableState, activity: short(stored.activity, 500) }
      : { state: change.state, activity: change.activity }),
    project: project.slice(0, 200),
    updated_at: now.toISOString(),
  };
}
