import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gitHead, mainBranch } from '../src/server/config.ts';
import { agentStatusSchema } from '../src/shared/schema.ts';
import { otherBranch, shortBranch } from '../web/labels.ts';
import { agent, put, tempDir } from './helpers.ts';

let base: string;
beforeEach(() => {
  base = tempDir();
});
afterEach(() => rmSync(base, { recursive: true, force: true }));

const repo = (name: string, head: string): string => {
  const path = join(base, name);
  put(join(path, '.git'), 'HEAD', head);
  return path;
};

describe('git branch of a folder', () => {
  it('reads the branch, slashes included, from any folder below', () => {
    const app = repo('app', 'ref: refs/heads/feature/star-map\n');
    mkdirSync(join(app, 'src/deep'), { recursive: true });
    expect(gitHead(join(app, 'src/deep'))).toEqual({ branch: 'feature/star-map' });
  });

  it('follows the .git file of a worktree and of a submodule', () => {
    const app = repo('app', 'ref: refs/heads/main\n');
    const record = join(app, '.git/worktrees/tree');
    put(record, 'HEAD', 'ref: refs/heads/side\n');
    put(record, 'gitdir', `${join(base, 'tree/.git')}\n`);
    put(join(base, 'tree'), '.git', `gitdir: ${record}\r\n`);
    expect(gitHead(join(base, 'tree'))).toEqual({ branch: 'side', worktree: true });
    expect(mainBranch(join(base, 'tree'))).toBe('main');

    put(join(app, '.git/modules/lib'), 'HEAD', `${'ab12'.repeat(10)}\n`);
    put(join(app, 'lib'), '.git', 'gitdir: ../.git/modules/lib\n');
    expect(gitHead(join(app, 'lib'))).toEqual({ branch: 'ab12ab1' });
  });

  it('says nothing without a repository or with a broken one', () => {
    mkdirSync(join(base, 'plain'));
    expect(gitHead(join(base, 'plain'))).toEqual({});
    for (const [i, head] of ['', 'garbage', 'ref: refs/tags/v1', 'ref: refs/heads/.invalid', 'x'.repeat(5000)].entries()) {
      expect(gitHead(repo(`bad${i}`, head))).toEqual({});
    }
    put(join(base, 'dangling'), '.git', 'gitdir: nowhere\n');
    put(join(base, 'odd'), '.git', 'hello\n');
    expect(gitHead(join(base, 'dangling'))).toEqual({});
    expect(gitHead(join(base, 'odd'))).toEqual({});
  });

  it('cleans and cuts what a status file claims', () => {
    const branch = (value: unknown) => agentStatusSchema.parse(agent('a', { branch: value as string })).branch;
    expect(branch(`a\u0007‮b${'c'.repeat(200)}`)).toBe(`ab${'c'.repeat(98)}`);
    expect(branch(7)).toBeUndefined();
  });
});

describe('branch on the label', () => {
  it('shows only for another worktree or another branch than the main checkout', () => {
    expect(otherBranch({ branch: 'main' }, 'main')).toBe('');
    expect(otherBranch({ branch: 'side' }, 'main')).toBe('side');
    expect(otherBranch({ branch: 'main', worktree: true }, 'main')).toBe('main');
    expect(otherBranch({ branch: 'side' }, undefined)).toBe('');
    expect(otherBranch({}, 'main')).toBe('');
  });

  it('shortens long names in the middle', () => {
    expect(shortBranch('main')).toBe('main');
    expect(shortBranch('feature/a-very-long-branch-name', 11)).toBe('featu…-name');
  });
});
