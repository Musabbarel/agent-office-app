// Personal names for agents, so that several agents of one model can be told apart. Pure.
import type { AgentStatus } from './schema.ts';

const POOLS: Record<string, readonly string[]> = {
  opus: ['Paul', 'Musab', 'Atlas', 'Bora', 'Clara', 'Emre', 'Hugo', 'Leyla', 'Victor', 'Selim', 'Nora', 'Kemal', 'Iris'],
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
