// What a check says when it is pointed at the wrong place, or finds nothing.
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cases, root } from './harness';

function run(id: string, target: string) {
  return spawnSync(process.execPath, [join(root, 'checks', `${id}.mjs`), target], { encoding: 'utf8' });
}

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
