// The one file `setup opencode` puts into OpenCode's global plugin folder (OpenCode 2 plugin API).
// It only forwards events to `hook.ts opencode`, in the shape of Claude Code's hook events.
import { homedir } from 'node:os';
import { join } from 'node:path';

// OpenCode uses the XDG folder on every system, also on Windows and macOS.
export const opencodeDir = (): string => join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode');
export const opencodePluginFile = (): string => join(opencodeDir(), 'plugins', 'agent-office.js');

export function opencodePlugin(marker: string, script: string, node = process.execPath): string {
  return `// Written by Agent Office (${marker}); \`agent-office uninstall opencode\` removes it.
// Runs: ${script}
// It only reports what sessions do. It never answers a permission request and never fails OpenCode.
import { spawn } from 'node:child_process';

const NODE = ${JSON.stringify(node)};
const ARGS = ${JSON.stringify([script, 'opencode', marker])};

const send = (event) =>
  new Promise((done) => {
    try {
      const child = spawn(NODE, ARGS, { stdio: ['pipe', 'ignore', 'ignore'], timeout: 2000, windowsHide: true });
      child.on('error', done);
      child.on('close', done);
      child.stdin.on('error', () => {});
      child.stdin.end(JSON.stringify(event));
    } catch {
      done();
    }
  });

export default {
  id: 'agent-office',
  async setup(ctx) {
    const here = ctx.location?.directory;
    const sessions = new Map();
    let queue = Promise.resolve();
    let waiting = 0;

    const lookup = async (id) => {
      try {
        let timer;
        const late = new Promise((done) => (timer = setTimeout(done, 500)));
        const found = await Promise.race([ctx.session.get({ sessionID: id }), late]);
        clearTimeout(timer);
        return found?.data ?? found;
      } catch {
        return undefined;
      }
    };

    const session = (id) => {
      let known = sessions.get(id);
      if (!known) {
        known = { id };
        known.ready = lookup(id).then((info) => {
          known.parent ??= info?.parentID;
          known.agent ??= info?.agent;
          known.model ??= info?.model?.id;
          known.cwd ??= info?.location?.directory;
        });
        sessions.set(id, known);
      }
      return known;
    };

    // One hook process at a time, so an older state never overwrites a newer one. OpenCode never waits.
    const report = (id, name, extra = {}) => {
      if (waiting > 100) return;
      waiting++;
      const known = session(id);
      queue = queue.then(async () => {
        await known.ready;
        let lead = known;
        for (let depth = 0; lead.parent && depth < 5; depth++) {
          lead = session(lead.parent);
          await lead.ready;
        }
        const sub = lead !== known;
        let event = name;
        if (sub && name === 'SessionStart') event = 'SubagentStart';
        if (sub && name === 'SessionEnd') event = 'SubagentStop';
        await send({
          hook_event_name: event,
          session_id: lead.id,
          ...(sub && { agent_id: id, agent_type: known.agent }),
          cwd: known.cwd ?? here,
          model: known.model,
          ...extra,
        });
      }).catch(() => {}).finally(() => waiting--);
    };

    const guard = (handle) => (input) => {
      try {
        handle(input);
      } catch {
        // Never into OpenCode.
      }
    };
    const tool = (name, call) =>
      report(call.sessionID, name, {
        tool_name: call.tool,
        tool_input: call.input,
        // Only the exit code of a result leaves OpenCode.
        ...(name === 'PostToolUse' && { tool_response: { exit_code: (call.result?.metadata ?? call.result?.output ?? call.result)?.exit } }),
      });

    await ctx.session.hook('prompt', guard((input) => report(input.sessionID, 'UserPromptSubmit')));
    await ctx.tool.hook('execute.before', guard((call) => tool('PreToolUse', call)));
    await ctx.tool.hook('execute.after', guard((call) => tool(call.status === 'error' ? 'PostToolUseFailure' : 'PostToolUse', call)));

    const ENDS = {
      'session.execution.succeeded': 'Stop',
      'session.execution.failed': 'StopFailure',
      'session.execution.interrupted': 'Interrupt',
    };
    const onEvent = ({ type, data, location }) => {
      // Other folders have their own instance of this plugin.
      if (location?.directory && here && location.directory !== here) return;
      const id = data?.sessionID;
      if (!id) return;
      if (type === 'session.created') {
        const fresh = !sessions.has(id);
        const known = session(id);
        known.parent = data.parentID;
        known.agent = data.agent;
        known.model = data.model?.id;
        known.cwd = data.location?.directory;
        // A prompt that came first already shows the session at work.
        if (fresh) report(id, 'SessionStart');
        return;
      }
      // Some events carry no folder: only sessions already seen here are ours.
      if (!location && !sessions.has(id)) return;
      if (type === 'session.step.started') session(id).model = data.model?.id;
      else if (type === 'permission.asked') report(id, 'PermissionRequest', { tool_name: data.action });
      else if (type === 'permission.replied') report(id, 'PermissionAnswered');
      else if (type === 'session.deleted') report(id, 'SessionEnd');
      else if (ENDS[type]) report(id, ENDS[type]);
    };

    const stop = new AbortController();
    (async () => {
      for await (const event of ctx.event.subscribe({ signal: stop.signal })) guard(onEvent)(event);
    })().catch(() => {});

    // On the way out the last events still have to leave, but never for long.
    return async () => {
      await new Promise((done) => setTimeout(done, 50));
      stop.abort();
      let timer;
      await Promise.race([queue, new Promise((done) => (timer = setTimeout(done, 1500)))]);
      clearTimeout(timer);
    };
  },
};
`;
}
