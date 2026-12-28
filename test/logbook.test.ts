import { writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOGBOOK_MAX_BYTES, logbookReader } from '../src/server/logbook.ts';
import { logPage, parseLogbook, providerOfName } from '../src/shared/logbook.ts';
import { tempDir } from './helpers.ts';

const DIARY = `﻿# Logbook\r
stray title text\r
\r
## 2026-12-28 00:48\r
- Ajan: Sonnet 5.6\r
- Çalıştıran: overseer (Opus 5.6)\r
- Yapılan iş: İlk \`satır\`\r
- bir madde\r
loose text\r
\r
## 2026-12-29 9:05\r
- Agent: Haiku 5.5\r
- Started by: user\r
- Work: newer\r
\`\`\`\r
## 2030-01-01 00:00\r
\`\`\`\r
\r
## 2026-12-27\r
no fields at all\r
`;

describe('logbook', () => {
  it('parses both languages, newest first, keeping unknown lines', () => {
    const [a, b, c, ...rest] = parseLogbook(DIARY);
    expect(rest).toEqual([]);
    expect(a).toMatchObject({ date: '2026-12-29', time: '09:05', agent: 'Haiku 5.5', by: 'user' });
    expect(a!.work).toBe('newer\n```\n## 2030-01-01 00:00\n```');
    expect(b).toMatchObject({ agent: 'Sonnet 5.6', by: 'overseer (Opus 5.6)', work: 'İlk `satır`\n- bir madde\nloose text' });
    expect(c).toMatchObject({ date: '2026-12-27', time: '', agent: '', by: '', work: 'no fields at all' });
    expect(parseLogbook('nothing here')).toEqual([]);
  });

  it('pages, searches and filters', () => {
    const all = parseLogbook(DIARY);
    const first = logPage(all, { limit: 2 });
    expect(first).toMatchObject({ total: 3, more: true, agents: ['Haiku 5.5', 'Sonnet 5.6'] });
    expect(logPage(all, { limit: 2, before: first.entries[1]!.id })).toMatchObject({ more: false, entries: [{ date: '2026-12-27' }] });
    expect(logPage(all, { q: 'ilk' }).total).toBe(1);
    expect(logPage(all, { agent: 'Haiku 5.5' }).total).toBe(1);
  });

  it('reads only the end of a huge file', () => {
    const dir = tempDir();
    const entry = (n: number) => `## 2026-01-01 00:00\n- Work: ${n} ${'x'.repeat(1000)}\n`;
    const count = Math.ceil(LOGBOOK_MAX_BYTES / 1000) + 500;
    writeFileSync(join(dir, 'LOGBOOK.md'), Array.from({ length: count }, (_, n) => entry(n)).join(''));
    const entries = logbookReader(dir).entries();
    expect(entries[0]!.work.startsWith(`${count - 1} `)).toBe(true);
    expect(entries.length).toBeGreaterThan(1000);
    expect(entries.length).toBeLessThan(count);
    rmSync(dir, { recursive: true });
  });

  it('knows whose logo an agent needs', () => {
    expect(['overseer (Opus 5.6)', 'Sol 6.3', 'Gemini Neon', 'console'].map(providerOfName))
      .toEqual(['anthropic', 'openai', 'google', null]);
  });
});
