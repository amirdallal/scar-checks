// Shared helpers for the make.mjs scripts: throwaway repos under the OS temp folder.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export function newRepo(label) {
  const root = mkdtempSync(join(tmpdir(), `scar-${label}-`));
  const dir = join(root, 'repo');
  const config = join(root, 'gitconfig');
  mkdirSync(dir);
  writeFileSync(config, '[core]\n\tautocrlf = false\n');

  // Ignore the machine's git config, and any GIT_DIR or similar inherited from a hook.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')),
  );
  Object.assign(env, {
    GIT_CONFIG_GLOBAL: config,
    GIT_CONFIG_NOSYSTEM: '1',
    GIT_AUTHOR_NAME: 'Sample',
    GIT_AUTHOR_EMAIL: 'sample@example.invalid',
    GIT_COMMITTER_NAME: 'Sample',
    GIT_COMMITTER_EMAIL: 'sample@example.invalid',
  });

  const git = (...args) =>
    execFileSync('git', args, { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' }).trim();
  const write = (path, lines) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), `${lines.join('\n')}\n`);
  };
  const commit = (message) => {
    git('add', '--all');
    git('commit', '--quiet', '--message', message);
  };

  git('init', '--quiet', '--initial-branch=main');
  return { dir, git, write, commit };
}

// `node make.mjs --list` prints the variant names; `node make.mjs <variant>` prints the repo path.
export function cli(scriptUrl, variants) {
  if (resolve(process.argv[1] ?? '') !== fileURLToPath(scriptUrl)) return;
  const name = process.argv[2];
  if (name === '--list') {
    console.log(Object.keys(variants).join('\n'));
  } else if (Object.hasOwn(variants, name)) {
    console.log(variants[name]());
  } else {
    console.error(`usage: node make.mjs <--list|${Object.keys(variants).join('|')}>`);
    process.exitCode = 2;
  }
}
