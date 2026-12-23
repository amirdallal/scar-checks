// The git samples are built by scripts, so prove each one is what it claims to be.
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cases } from './harness';

function inRepo(id: string, variant: string, read: (repo: string) => void) {
  const fixture = cases(id).find((c) => c.name === variant);
  if (!fixture) throw new Error(`no ${id} variant ${variant}`);
  const { target, cleanup } = fixture.prepare();
  try {
    read(target);
  } finally {
    cleanup();
  }
}

const git = (repo: string, ...args: string[]) =>
  execFileSync('git', args, { cwd: repo, encoding: 'utf8', stdio: 'pipe' }).trim();

describe('loaded-revert sample', () => {
  const trees = (repo: string) => ({
    staged: git(repo, 'write-tree'),
    head: git(repo, 'rev-parse', 'HEAD^{tree}'),
    ancestors: git(repo, 'log', '--skip=1', '--format=%T').split('\n'),
  });

  it.each(['bad', 'bad-one-back', 'good-revert'])('%s stages an older tree', (variant) => {
    inRepo('loaded-revert', variant, (repo) => {
      const { staged, head, ancestors } = trees(repo);
      expect(staged).not.toBe(head);
      expect(ancestors).toContain(staged);
    });
  });

  it('good stages a tree no commit ever had', () => {
    inRepo('loaded-revert', 'good', (repo) => {
      const { staged, head, ancestors } = trees(repo);
      expect([head, ...ancestors]).not.toContain(staged);
    });
  });

  it('good-after-revert has nothing staged, on a tree an ancestor also has', () => {
    inRepo('loaded-revert', 'good-after-revert', (repo) => {
      const { staged, head, ancestors } = trees(repo);
      expect(staged).toBe(head);
      expect(ancestors).toContain(staged);
    });
  });

  it('only good-revert has a revert in progress', () => {
    for (const fixture of cases('loaded-revert')) {
      inRepo('loaded-revert', fixture.name, (repo) => {
        const found = spawnSync('git', ['rev-parse', '-q', '--verify', 'REVERT_HEAD'], { cwd: repo });
        expect(found.status === 0, fixture.name).toBe(fixture.name === 'good-revert');
      });
    }
  });
});

describe('stale-merge sample', () => {
  it.each(cases('stale-merge').map((c) => c.name))('%s', (variant) => {
    inRepo('stale-merge', variant, (repo) => {
      // Zero commits behind: main is already merged into HEAD.
      expect(git(repo, 'rev-list', '--count', 'HEAD..main')).toBe('0');
      const merged = readFileSync(join(repo, 'src/prices.ts'), 'utf8');
      expect(merged.includes('giftWrap')).toBe(variant.startsWith('good'));
      const keptFile = !['bad-ours', 'bad-later', 'bad-merge-ref'].includes(variant);
      expect(existsSync(join(repo, 'src/limits.ts'))).toBe(keptFile);
    });
  });

  it('bad-resolve matches neither parent', () => {
    inRepo('stale-merge', 'bad-resolve', (repo) => {
      const tree = (ref: string) => git(repo, 'rev-parse', `${ref}^{tree}`);
      expect([tree('HEAD^1'), tree('HEAD^2')]).not.toContain(tree('HEAD'));
    });
  });
});
