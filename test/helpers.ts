import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentStatus } from '../src/shared/schema.ts';

export const tempDir = (): string => realpathSync.native(mkdtempSync(join(tmpdir(), 'agent-office-test-')));

export const agent = (id: string, override: Partial<AgentStatus> = {}): AgentStatus => ({
  id,
  name: 'Lead',
  provider: 'anthropic',
  tool: 'claude-code',
  model: 'claude-opus-5-6',
  role: 'lead',
  parent_id: null,
  team_id: null,
  state: 'coding',
  activity: 'Testing',
  project: 'p',
  updated_at: new Date().toISOString(),
  ...override,
});

export function put(dir: string, name: string, content: string): void {
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, name), content);
}
