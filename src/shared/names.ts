// Personal names for agents, so that several agents of one model can be told apart. Pure.
import type { AgentStatus } from './schema.ts';

const POOLS: Record<string, readonly string[]> = {
  opus: ['Paul', 'Atlas', 'Bora', 'Clara', 'Emre', 'Hugo', 'Leyla', 'Victor', 'Selim', 'Nora', 'Kemal', 'Iris'],
  sonnet: ['Ateş', 'Deniz', 'Rüzgar', 'Ada', 'Mert', 'Luna', 'Can', 'Elif', 'Oscar', 'Defne', 'Leo', 'Maya'],
  haiku: ['Pırıl', 'Mino', 'Ece', 'Kiko', 'Tuna', 'Bibi', 'Nil', 'Pip', 'Su', 'Momo', 'Arda', 'Zuzu'],
  anthropic: ['Sam', 'Aylin', 'Felix', 'Derya', 'Theo', 'Seda', 'Jonas', 'Melis'],
  openai: ['Yaman', 'Vera', 'Kaan', 'Astrid', 'Toprak', 'Olga', 'Baran', 'Stella', 'Umut', 'Freya', 'Koray', 'Nova'],
  google: ['Gökçe', 'Milo', 'Yıldız', 'Enzo', 'Mavi', 'Juno', 'Poyraz', 'Lina', 'Doruk', 'Zoe', 'Ozan', 'Alba'],
  opencode: ['Ekin', 'Robin', 'Sarp', 'Pia', 'Cem', 'Ines', 'Yağmur', 'Otto', 'Asya', 'Remy'],
  cursor: ['Irmak', 'Noel', 'Kuzey', 'Vida', 'Alp', 'Sasha', 'Duru', 'Kai', 'Lal', 'Matteo'],
};

const poolOf = ({ provider, model }: Pick<AgentStatus, 'provider' | 'model'>): readonly string[] =>
  POOLS[/opus|sonnet|haiku/i.exec(model)?.[0].toLowerCase() ?? ''] ?? POOLS[provider]!;

/** The first free name of the agent's pool; a full pool goes on with "Ateş 2". */
export function pickName(agent: Pick<AgentStatus, 'provider' | 'model'>, taken: ReadonlySet<string>): string {
  const pool = poolOf(agent);
  for (let round = 1; ; round++) {
    const free = pool.map((n) => (round === 1 ? n : `${n} ${round}`)).find((n) => !taken.has(n));
    if (free) return free;
  }
}

const COMMON_GOLDEN = ['Musab', 'Zamir', 'Elon Musk', 'Mark Zuckerberg', 'Jensen Huang', 'Arthur Morgan'] as const;
const EXCLUSIVE_GOLDEN = { opus: 'Dario Amodei', astra: 'Sam Altman' } as const;
export const GOLDEN_NAMES: readonly string[] = [...COMMON_GOLDEN, ...Object.values(EXCLUSIVE_GOLDEN)];

/** One roll per new personal name. A claimed exclusive leaves the whole chance to common names. */
export function pickGoldenName(
  { model }: Pick<AgentStatus, 'model'>, taken: ReadonlySet<string>, random: () => number,
): string | undefined {
  const roll = random();
  if (roll >= 0.01) return undefined;
  const exclusive = /^(?:claude[- ])?opus[- ]5[.-]6$/i.test(model) ? EXCLUSIVE_GOLDEN.opus
    : /^(?:gpt[- ])?6[.-]3[- ]astra$/i.test(model) ? EXCLUSIVE_GOLDEN.astra : undefined;
  const available = exclusive && !taken.has(exclusive) ? exclusive : undefined;
  if (available && roll < 0.005) return available;
  const common = COMMON_GOLDEN.filter((name) => !taken.has(name));
  return common.length ? common[Math.floor(random() * common.length)] : undefined;
}
