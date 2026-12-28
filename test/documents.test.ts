import { describe, expect, it } from 'vitest';
import type { OfficeDocument } from '../src/shared/protocol.ts';
import { deskStacks, documentsOf, isUnread, markRead, MAX_MARKS, parseMarks, type Marks } from '../web/documents.ts';
import type { Visible } from '../web/visible.ts';

const who = (id: string, role = 'subagent', state = 'coding'): Visible =>
  ({ agent: { id, role } as Visible['agent'], state: state as Visible['state'] });
const doc = (id: string, agent_id: string | null, minute = 0): OfficeDocument => ({
  id, path: `${id}.md`, title: `${id}.md`, kind: 'md', size: 1, agent_id, changed_at: `2026-01-01T10:${String(minute).padStart(2, '0')}:00.000Z`,
});
const seats = { lead: { desk: 'd1' }, a: { desk: 'd2' }, gone: { desk: 'd3' }, floor: {} };
const agents = [who('lead', 'lead'), who('a'), who('gone', 'subagent', 'home'), who('floor')];
const ids = (list?: OfficeDocument[]): string[] | undefined => list?.map((d) => d.id);

describe('documents on the desks', () => {
  it('puts the three newest on the author’s desk', () => {
    const stacks = deskStacks([1, 4, 2, 3].map((m) => doc(`a${m}`, 'a', m)), agents, seats);
    expect(ids(stacks.get('d2'))).toEqual(['a4', 'a3', 'a2']);
    expect(stacks.size).toBe(1);
  });

  it('gives the lead what has no author, and no books to who is at home or has no desk', () => {
    const docs = [doc('nobody', null), doc('left', 'departed', 1), doc('away', 'gone'), doc('standing', 'floor')];
    const stacks = deskStacks(docs, agents, seats);
    expect([...stacks.keys()]).toEqual(['d1']);
    expect(ids(stacks.get('d1'))).toEqual(['left', 'nobody']);
    expect(ids(documentsOf('gone', docs, agents))).toEqual(['away']);
    expect(ids(documentsOf('floor', docs, agents))).toEqual(['standing']);
    expect(deskStacks(docs, [who('a')], seats).size).toBe(0);
  });
});

describe('read state', () => {
  it('lasts until the file changes, per project', () => {
    const marks: Marks = new Map();
    expect(isUnread(marks, 'p', doc('x', null))).toBe(true);
    markRead(marks, 'p', doc('x', null, 1));
    expect(isUnread(marks, 'p', doc('x', null, 1))).toBe(false);
    expect(isUnread(marks, 'p', doc('x', null, 2))).toBe(true);
    expect(isUnread(marks, 'q', doc('x', null, 1))).toBe(true);
    expect(parseMarks(JSON.stringify([...marks]))).toEqual(marks);
  });

  it('is limited and survives nonsense', () => {
    const marks: Marks = new Map();
    for (let i = 0; i <= MAX_MARKS; i++) markRead(marks, 'p', doc(`n${i}`, null));
    expect(marks.size).toBe(MAX_MARKS);
    expect(marks.has('p/n0')).toBe(false);
    for (const bad of [null, '', 'x', '{}', '[1,["a"],[2,3]]']) expect(parseMarks(bad).size).toBe(0);
  });
});
