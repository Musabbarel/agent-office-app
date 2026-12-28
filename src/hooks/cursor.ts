// Turns Cursor's hook events into the shape of Claude Code's, which `map.ts` reads.
type Json = Record<string, unknown>;

const parse = (value: unknown): Json => {
  try {
    const result: unknown = typeof value === 'string' ? JSON.parse(value) : value;
    return typeof result === 'object' && result !== null ? (result as Json) : {};
  } catch {
    return {};
  }
};

const NAMES: Record<string, string> = {
  sessionStart: 'SessionStart',
  sessionEnd: 'SessionEnd',
  beforeSubmitPrompt: 'UserPromptSubmit',
  postToolUse: 'PostToolUse',
  postToolUseFailure: 'PostToolUseFailure',
  afterFileEdit: 'PostToolUse',
};
const STOPS: Record<string, string> = { completed: 'Stop', error: 'StopFailure', aborted: 'Interrupt' };

export function cursorEvent(event: Json): Json {
  const name = String(event.hook_event_name);
  const edit = name === 'afterFileEdit';
  const code = parse(event.tool_output).exitCode;
  const roots = Array.isArray(event.workspace_roots) ? event.workspace_roots : [];
  return {
    hook_event_name: name === 'stop' ? STOPS[String(event.status)] : NAMES[name],
    session_id: event.conversation_id ?? event.session_id,
    cwd: event.cwd || roots[0],
    model: event.model,
    tool_name: edit ? 'Edit' : event.tool_name,
    tool_input: edit ? { file_path: event.file_path } : event.tool_input,
    tool_response: { exit_code: code },
  };
}
