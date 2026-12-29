#!/usr/bin/env node
// loaded-revert: the staged tree is byte-identical to the tree of an older commit
// in HEAD's own history, so committing it silently rolls the branch back. It
// happens when the index and working tree are left as a snapshot of an old state
// and somebody runs `git commit`.
//
// Usage: node checks/loaded-revert.mjs <repo>, typically from a pre-commit hook.
// Keep the hook's copy beside the hook, untracked: a tracked copy is missing from
// a tree older than itself, which is the tree this check is there to catch.
// Exit 0 clean; 1 loaded revert, one stdout line per file the commit would
// change; 2 could not run (not a work tree, unmerged index, git failed).
//
// Decisions
// - Skipped while git itself is driving: merge, revert, cherry-pick, bisect and
//   rebase all stage old trees on purpose.
// - A staged tree equal to HEAD's is an empty commit, not a revert.
// - Window: the newest 1000 commits, LOADED_REVERT_WINDOW=<n> to change it.
// - ALLOW_LOADED_REVERT=1 skips the check, with a note. Kept because a rollback
//   by hand, or an A -> B -> A toggle, makes the same tree as the accident: only
//   the person knows which it is. Without a way to say so, people reach for
//   `git commit --no-verify`, which switches every hook off.
// - GIT_* variables are honoured: in a hook, GIT_INDEX_FILE names the index that
//   is really being committed. Pass the repository the hook runs in.
// - Paths are relative to the repository root.
//
// What this cannot see
// - A partial loaded revert. Only a whole tree that matches is reported: an old
//   state plus one new or edited file passes, and so does
//   `git checkout <old> -- .` when files were added since (they stay).
// - A state older than the window, or cut off by a shallow clone (noted).
// - An old state that is not a commit in HEAD's history (another branch).
// - The working tree before anything is staged.
// - A revert made while a merge, rebase or the like is in progress. A bisect
//   never ended with `git bisect reset` keeps the check off.
// - A clone where the hook was never installed, or a hook that is itself tracked
//   (core.hooksPath) and missing from the older tree: git then runs nothing.

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

const MARKERS = ['MERGE_HEAD', 'REVERT_HEAD', 'CHERRY_PICK_HEAD', 'BISECT_LOG',
  'rebase-merge', 'rebase-apply'];

process.on('uncaughtException', (e) => (console.error(`loaded-revert: could not run: ${e.message}`), process.exit(2)));

const USAGE = 'usage: node checks/loaded-revert.mjs <repo>';
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const unknown = args.find((arg) => arg.startsWith('-'));
if (unknown) throw new Error(`unknown option ${unknown}; ${USAGE}`);
const target = args[0];
if (!target) throw new Error(USAGE);

const escape = process.env.ALLOW_LOADED_REVERT;
if (escape && escape !== '0') {
  console.error('loaded-revert: skipped because ALLOW_LOADED_REVERT is set.');
  process.exit(0);
}

// Returns stdout. A status outside `ok` means the check cannot give a verdict.
function git(args, ok = [0]) {
  const result = spawnSync('git', ['-C', target, ...args], { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.error) throw result.error;
  if (!ok.includes(result.status)) {
    throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
  }
  return { status: result.status, out: result.stdout.replace(/\n$/, '') };
}

if (git(['rev-parse', '--is-inside-work-tree']).out !== 'true') {
  throw new Error(`${target} is not a git work tree`);
}

for (const marker of MARKERS) {
  if (existsSync(resolve(target, git(['rev-parse', '--git-path', marker]).out))) {
    console.error(`loaded-revert: skipped, ${marker} present (git is driving).`);
    process.exit(0);
  }
}

const head = git(['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'], [0, 1, 128]);
if (head.status !== 0) {
  // No commits on this branch yet is fine; a HEAD that does not resolve is not.
  const ref = git(['symbolic-ref', '--quiet', 'HEAD']).out;
  if (git(['show-ref', '--verify', '--quiet', ref], [0, 1]).status === 1) process.exit(0);
  throw new Error('HEAD does not resolve to a commit');
}

// Fails on unmerged paths, which leaves no tree to judge: exit 2, never a pass.
const staged = git(['write-tree']).out;
if (staged === git(['rev-parse', '--verify', 'HEAD^{tree}']).out) process.exit(0);

const window = process.env.LOADED_REVERT_WINDOW ?? '1000';
if (!/^[1-9]\d*$/.test(window)) {
  throw new Error(`LOADED_REVERT_WINDOW must be a positive integer, got '${window}'`);
}
if (git(['rev-parse', '--is-shallow-repository']).out === 'true') {
  console.error('loaded-revert: warning: shallow repository, older states cannot be seen.');
}

// `--format=%T` prints "commit <sha>" then the tree, for each commit.
const log = git(['rev-list', `--max-count=${window}`, '--format=%T', 'HEAD']).out.split('\n');
const at = log.findIndex((line, i) => i % 2 === 1 && line === staged);
if (at === -1) process.exit(0);

const match = log[at - 1].slice('commit '.length);
const behind = git(['rev-list', '--count', `${match}..HEAD`]).out;
const about = git(['log', '-1', '--format=%h "%s"', match]).out;
console.log(`The staged tree is identical to the older commit ${about}, ${behind} commit(s) behind HEAD.`);
const changed = git(['diff-index', '--cached', '--no-renames', '--name-only', '-z', 'HEAD']).out;
for (const file of changed.split('\0').filter(Boolean)) {
  console.log(`${file}: committing would put back its content from that older commit`);
}
console.log('If you did not mean to, look at `git diff --cached HEAD` before doing anything else.');
console.log('If you did, run the commit again with ALLOW_LOADED_REVERT=1.');
process.exit(1);
