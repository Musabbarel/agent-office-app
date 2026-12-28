// `node hook.ts <tool>`, run by the coding tools' hooks.
// It must never affect the agent: exit code 0, no stderr, finished within about a second.
import { enableCompileCache } from 'node:module';

// Caching the stripped TypeScript roughly halves startup. It only covers modules loaded afterwards.
enableCompileCache();
await import('./run.ts').catch(() => process.exit(0));
