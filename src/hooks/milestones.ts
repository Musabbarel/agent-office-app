// Spots a successful test run or git push. The command is only inspected here, never stored.
import type { Milestone } from '../shared/extras.ts';

const RUNNER = String.raw`(?:(?:npx|bunx|pnpm exec|yarn exec|bundle exec|poetry run|uv run|python3? -m) +)?`;
const TEST = new RegExp(
  `^${RUNNER}(?:` +
    [
      String.raw`(?:npm|pnpm|yarn|bun)(?: +run)? +(?:test|t)(?::[\w:-]+)?`,
      String.raw`vitest|jest|mocha|pytest|phpunit|rspec|ctest`,
      String.raw`(?:cargo|go|dotnet|swift|flutter|deno|mix) +test`,
      String.raw`cargo +nextest +run`,
      String.raw`node(?: +--[\w-]+(?:=\S+)?)* +--test`,
      String.raw`(?:make|just) +test`,
      String.raw`(?:\./)?(?:gradlew|gradle|mvnw|mvn)(?: +-\S+)* +test`,
    ].join('|') +
    String.raw`)(?=\s|$)`,
);
const PUSH = /^git(?: +-C +\S+)? +push(?=\s|$)/;
/** Flags that make a command succeed without doing the thing. */
const PRETEND = /\s(?:--help|-h|--version|--dry-run|--collect-only|--no-run|--list|--listTests)(?=\s|=|$)/;

/**
 * Milestones proven by a command that exited with 0. The exit status is that of the last
 * `;`/newline statement, and in it of the `&&` chain; a pipe, `||` or `&` proves nothing.
 */
export function milestonesIn(command: string): Milestone[] {
  const bare = command
    .replace(/\\\r?\n/g, ' ')
    .replace(/'[^']*'|"(?:\\.|[^"\\])*"/g, '""')
    .replace(/\d?>&\d|&>/g, '>');
  const last = bare.split(/[;\n]/).map((s) => s.trim()).filter(Boolean).pop() ?? '';
  const chain = last.split('&&');
  if (chain.some((part) => /[|&<`(]/.test(part))) return [];
  const found = new Set<Milestone>();
  for (const part of chain) {
    const run = part.trim().replace(/^(?:\w+=\S* +|time +)+/, '');
    if (PRETEND.test(run)) continue;
    if (TEST.test(run)) found.add('tests_passed');
    else if (PUSH.test(run)) found.add('pushed');
  }
  return [...found];
}
