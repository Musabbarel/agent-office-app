import { z } from 'zod';
import { WRITABLE_STATES } from './states.ts';

/** Also used as the file name, so it must never contain path separators or dots-only names. */
export const AGENT_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export const agentStatusSchema = z.object({
  id: z.string().regex(AGENT_ID),
  name: z.string().min(1).max(80),
  provider: z.enum(['anthropic', 'openai', 'google', 'opencode', 'cursor']),
  tool: z.enum(['claude-code', 'codex', 'gemini-cli', 'antigravity', 'opencode', 'cursor', 'other']),
  model: z.string().max(80),
  role: z.enum(['lead', 'subagent']),
  parent_id: z.string().regex(AGENT_ID).nullable().default(null),
  team_id: z.string().max(80).nullable().default(null),
  state: z.enum(WRITABLE_STATES),
  activity: z.string().max(500).default(''),
  project: z.string().max(200).default(''),
  updated_at: z.iso.datetime({ offset: true }),
  /** Git branch of the agent's folder; a short commit when HEAD is detached. */
  branch: z
    .string()
    .transform((name) => name.replace(/[\p{Cc}\p{Cf}]/gu, '').slice(0, 100) || undefined)
    .optional()
    .catch(undefined),
  /** The agent's folder is a linked git worktree, not the main checkout. */
  worktree: z.boolean().optional().catch(undefined),
  /** When the work ended: a finished turn, a stopped subagent or a closed session. New work removes it. */
  finished_at: z.iso.datetime({ offset: true }).optional().catch(undefined),
  /** The turn has ended, but the agent waits for its own command or for other agents. Only the kind is kept. */
  waiting: z.enum(['command', 'result']).optional().catch(undefined),
  /** The T3 Code thread the session belongs to; never sent to the browser. */
  thread_id: z.string().min(1).max(200).optional().catch(undefined),
  /** The session has ended. */
  closed: z.boolean().optional().catch(undefined),
  /** When the session last opened. Idle time counts from here, whatever ended before. */
  arrived_at: z.iso.datetime({ offset: true }).optional().catch(undefined),
  /** Documents this agent wrote: project-relative paths only (docs/extras.md 14). */
  documents: z
    .array(z.object({ path: z.string().max(500), at: z.iso.datetime({ offset: true }) }))
    .max(50)
    .optional()
    .catch(undefined),
  /** When each milestone last happened; written by the hooks, counted once per time. */
  milestones: z
    .object({ tests_passed: z.iso.datetime({ offset: true }).optional(), pushed: z.iso.datetime({ offset: true }).optional() })
    .optional()
    .catch(undefined),
});

export type AgentStatus = z.infer<typeof agentStatusSchema>;
export type Provider = AgentStatus['provider'];

export const MAIN_TEAM = 'main';
/** Older hooks wrote their own agent ids as `team_id`; those count as none. */
const HOOK_ID = /^(claude|codex|antigravity|gemini|opencode|cursor)-[0-9a-f]{12}(-sub-[0-9a-f]{8})?$/;

/** Who shares a room (docs/extras.md 9): an explicit `team_id`, otherwise the one team of the project. */
export const teamOf = (agent: Pick<AgentStatus, 'team_id'>): string =>
  agent.team_id && !HOOK_ID.test(agent.team_id) ? agent.team_id : MAIN_TEAM;
