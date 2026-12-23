// Every check must go red on its planted mistake and stay green on the fixed twin.
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { cases, judge, planted, root } from './harness';

const ids = ['tenant-pk', 'jsonb-stringify', 'mock-drift', 'loaded-revert', 'stale-merge'];

describe.each(ids)('%s', (id) => {
  const check = join(root, 'checks', `${id}.mjs`);
  if (!existsSync(check)) {
    it.todo(`checks/${id}.mjs is not written yet`);
    return;
  }
  it.each(cases(id))('$name', (fixture) => {
    expect(judge(check, fixture)).toEqual([]);
  });
});

describe('the fixtures', () => {
  it.each(ids)('%s has at least one bad and one good case', (id) => {
    const kinds = new Set(cases(id).map((fixture) => fixture.bad));
    expect(kinds).toEqual(new Set([true, false]));
  });

  it.each(['tenant-pk', 'jsonb-stringify', 'mock-drift'])(
    '%s plants exactly one mistake per bad folder and none in good',
    (id) => {
      for (const fixture of cases(id)) {
        const { target } = fixture.prepare();
        expect(planted(target), fixture.name).toHaveLength(fixture.bad ? 1 : 0);
      }
    },
  );
});

describe('the harness bites', () => {
  const dir = mkdtempSync(join(tmpdir(), 'scar-harness-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const throwaway = (name: string, source: string) => {
    const path = join(dir, name);
    writeFileSync(path, source);
    return path;
  };
  const all = ids.flatMap((id) => cases(id));

  it('reports a check that always passes as failing on every bad case', () => {
    const check = throwaway('always-pass.mjs', 'process.exit(0);\n');
    for (const fixture of all.filter((c) => c.bad)) {
      expect(judge(check, fixture), fixture.name).not.toEqual([]);
    }
  });

  it('reports a check that always fails as failing on every good case', () => {
    const check = throwaway('always-fail.mjs', 'process.exit(1);\n');
    for (const fixture of all.filter((c) => !c.bad)) {
      expect(judge(check, fixture), fixture.name).not.toEqual([]);
    }
  });

  it('reports a check that blames everything', () => {
    // Prints every file in the target, and line 1 to 30 of each.
    const check = throwaway(
      'blame-all.mjs',
      `import { readdirSync } from 'node:fs';
for (const file of readdirSync(process.argv[2], { recursive: true })) {
  const path = String(file).replaceAll('\\\\', '/');
  if (path.startsWith('.git')) continue;
  console.log(path);
  for (let line = 1; line <= 30; line += 1) console.log(path + ':' + line);
}
process.exit(1);
`,
    );
    for (const fixture of all.filter((c) => c.bad)) {
      // bad-one-back and friends have an untouched file, so naming all files is wrong too.
      expect(judge(check, fixture), fixture.name).not.toEqual([]);
    }
  });

  it('reports a check that fails without saying where', () => {
    const check = throwaway('vague.mjs', 'console.log("problem found"); process.exit(1);\n');
    for (const fixture of all.filter((c) => c.bad)) {
      expect(judge(check, fixture), fixture.name).not.toEqual([]);
    }
  });
});
