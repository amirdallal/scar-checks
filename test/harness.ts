// Runs a check against a fixture and says what is wrong with its answer.
// The contract a check must meet is written in checks/README.md.
import { spawnSync } from 'node:child_process';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = fileURLToPath(new URL('..', import.meta.url));
const MARKER = 'PLANTED: next line';
const PLACE = /[\w./-]+\.(?:sql|[cm]?[jt]sx?):\d+/g;

export type Case = {
  name: string;
  bad: boolean;
  // The folder or repo to hand to the check, what a bad answer must name and must not name.
  prepare: () => { target: string; expected: string[]; forbidden: string[]; cleanup: () => void };
};

// Under a git hook, GIT_* variables would point a check at the real repository.
const env = Object.fromEntries(
  Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
);

function node(args: string[]) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', env });
}

function run(command: string, args: string[], cwd?: string): string {
  const result = spawnSync(command, args, { encoding: 'utf8', env, cwd });
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')}:\n${result.stderr}`);
  return result.stdout.trim();
}

const lines = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean);

function files(dir: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
}

// "file:line" for every marker comment under dir.
export function planted(dir: string): string[] {
  return files(dir).flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((text, index) =>
        text.includes(MARKER) ? [`${relative(dir, file).replaceAll('\\', '/')}:${index + 2}`] : [],
      ),
  );
}

// The git fixtures have no line to point at: a check names each file that loses work, and no other.
const lost: Record<string, (repo: string) => string[]> = {
  'loaded-revert': (repo) => lines(run('git', ['diff', '--cached', '--name-only', 'HEAD'], repo)),
  'stale-merge': () => ['src/prices.ts', 'src/limits.ts'],
};

// `-s ours` also loses the file main added; a hand resolution that kept it does not.
function lostFiles(id: string, variant: string, repo: string): string[] {
  const all = lost[id]!(repo);
  return variant === 'bad-resolve' ? all.filter((file) => file !== 'src/limits.ts') : all;
}

export function cases(id: string): Case[] {
  const dir = join(root, 'fixtures', id);
  if (id in lost) {
    const make = join(dir, 'make.mjs');
    return lines(run(process.execPath, [make, '--list'])).map((name) => ({
      name,
      bad: name.startsWith('bad'),
      prepare: () => {
        const target = run(process.execPath, [make, name]);
        const bad = name.startsWith('bad');
        const expected = bad ? lostFiles(id, name, target) : [];
        const tracked = lines(run('git', ['ls-files'], target));
        return {
          target,
          expected,
          forbidden: tracked.filter((file) => !expected.includes(file)),
          cleanup: () => rmSync(dirname(target), { recursive: true, force: true }),
        };
      },
    }));
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && /^(bad|good)(-|$)/.test(entry.name))
    .map((entry) => ({
      name: entry.name,
      bad: entry.name.startsWith('bad'),
      prepare: () => {
        const target = join(dir, entry.name);
        return { target, expected: planted(target), forbidden: [], cleanup: () => {} };
      },
    }));
}

// An empty list means the check answered correctly.
export function judge(check: string, fixture: Case): string[] {
  const { target, expected, forbidden, cleanup } = fixture.prepare();
  try {
    const result = node([check, target]);
    // Findings are read from stdout only: a crash also exits 1, with its trace on stderr.
    const out = result.stdout.replaceAll('\\', '/');
    const wanted = fixture.bad ? 1 : 0;
    const problems: string[] = [];
    if (result.status !== wanted) {
      problems.push(`exit ${result.status}, expected ${wanted}:\n${out}${result.stderr}`);
    }
    if (!fixture.bad) return problems;
    if (expected.length === 0) problems.push('the fixture names nothing a check could report');
    for (const place of expected) {
      if (!out.includes(place)) problems.push(`output does not mention ${place}`);
    }
    for (const file of forbidden) {
      if (out.includes(file)) problems.push(`output blames ${file}, which lost nothing`);
    }
    for (const place of new Set(out.match(PLACE) ?? [])) {
      if (!expected.includes(place)) problems.push(`output reports ${place}, which is not planted`);
    }
    return problems;
  } finally {
    cleanup();
  }
}
