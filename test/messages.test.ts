// What a check says when it is pointed at the wrong place, or finds nothing.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cases, root } from './harness';

function run(id: string, ...args: string[]) {
  return spawnSync(process.execPath, [join(root, 'checks', `${id}.mjs`), ...args], { encoding: 'utf8' });
}

describe('options', () => {
  const usages = [
    ['tenant-pk', '<folder>'],
    ['jsonb-stringify', '<folder> [--driver auto|postgres]'],
    ['mock-drift', '<folder>'],
    ['loaded-revert', '<repo>'],
    ['stale-merge', '<repo> [--base <ref>]'],
  ].map(([id, rest]) => [id!, `usage: node checks/${id}.mjs ${rest}`] as const);

  it.each(usages)('%s prints its usage line for --help and -h', (id, usage) => {
    for (const args of [['--help'], ['-h'], [root, '--help']]) {
      const result = run(id, ...args);
      expect(result.stderr).toBe('');
      expect(result.stdout).toBe(`${usage}\n`);
      expect(result.status).toBe(0);
    }
  });

  it.each(usages)('%s names an option it does not know, before or after the target', (id, usage) => {
    for (const args of [['--nope'], [root, '--nope']]) {
      const result = run(id, ...args);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`unknown option --nope; ${usage}`);
      expect(result.status).toBe(2);
    }
  });

  it('known options still work', () => {
    const { target, cleanup } = cases('stale-merge').find((c) => c.name === 'good')!.prepare();
    try {
      expect(run('stale-merge', target, '--base', 'main').status).toBe(0);
    } finally {
      cleanup();
    }
    const folder = join(root, 'fixtures/jsonb-stringify/good');
    expect(run('jsonb-stringify', folder, '--driver', 'auto').status).toBe(0);
    expect(run('jsonb-stringify', '--driver=auto', folder).status).toBe(0);
  });
});

describe('a target that is not a folder', () => {
  const ids = ['tenant-pk', 'jsonb-stringify', 'mock-drift', 'stale-merge'];
  const targets = [join(root, 'no-such-folder'), join(root, 'package.json')];

  it.each(ids)('%s exits 2 and names the target', (id) => {
    for (const target of targets) {
      const result = run(id, target);
      expect(result.status).toBe(2);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`${target} is not a folder`);
    }
  });
});

describe('stale-merge with nothing to report', () => {
  it('says which base commit it compared with, on stderr', () => {
    const { target, cleanup } = cases('stale-merge').find((c) => c.name === 'good')!.prepare();
    try {
      const main = spawnSync('git', ['-C', target, 'rev-parse', 'main'], { encoding: 'utf8' }).stdout;
      const result = run('stale-merge', target);
      expect(result.status).toBe(0);
      expect(result.stdout).toBe('');
      expect(result.stderr).toContain(`stale-merge: compared with main at ${main.slice(0, 7)}, 0 finding(s)`);
    } finally {
      cleanup();
    }
  });
});
