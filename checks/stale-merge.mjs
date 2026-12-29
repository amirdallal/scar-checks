#!/usr/bin/env node
// stale-merge: a branch that is zero commits behind main, because it merged
// main, whose merge still threw main's work away (`-s ours`, or a conflict
// resolved by keeping the branch's side). "Up to date" stays green, and so can
// the tests. The check simulates merging HEAD into the base and reports each
// file where the result gives up something the base has.
//
// Usage: node checks/stale-merge.mjs <repo> [--base <ref>]
// Exit 0 clean; 1 one stdout line per file that would lose work, or that does
// not merge cleanly; 2 could not run (git older than 2.38, no base, no fork
// point, shallow history).
//
// How: only files that differ between the simulated result and the base, and
// that the base changed since the branch forked, can lose anything. For those,
// lines are counted at the fork, on the base and in the result:
//   DROPS       a line the base added that the result does not have
//   RESURRECTS  a line the base removed that the result brings back
//   DELETES     a file the base has that the result does not
//   UNDOES      a rename the base made, with the file back at its old path
// The fork is the parent of the branch's oldest own commit on its first-parent
// line, because after a merge of main the merge base is main itself.
//
// Decisions
// - Default base: origin/main if it exists, else main. In CI the remote ref is
//   the current one; a clone with no remote only has main. Nothing is fetched:
//   fetch in the CI step before this one, or the verdict is as old as the ref.
// - A conflict resolved by keeping the branch's line over main's IS reported.
//   The check cannot tell intent: a deliberate choice looks exactly like the
//   mistake. To accept one, set ALLOW_STALE_MERGE=1; findings are still printed
//   and the exit is 0. Say why in the pull request.
// - HEAD an automatic merge straight onto the base (the test merge a CI service
//   checks out): the merged-in branch head is examined too, or it would pass
//   unseen. Checking out the branch head itself in CI is still better.
// - A merge that would conflict exits 1, even on a branch that is only behind.
// - Lines are compared trimmed; those under 8 characters are ignored, and what
//   the branch itself added or removed is taken into account.
// - Generated files (*.generated.*) and package lock files are skipped.
//
// What this cannot see
// - Intent. After a correct merge of the base, these are still reported: a later
//   edit of a line the base added, a conflict resolved by combining both lines
//   into a new one, re-adding a line the base removed.
// - A change moved to another file, or a rename with a heavy rewrite, reads as
//   dropped or deleted.
// - A branch rebased or squashed onto the base that lost work on the way.
// - A merge made the other way round (the base merged into, branch second) with
//   more commits on top, or a test merge stacked on another, as in a merge
//   queue: the lost work can sit before the fork and pass.
// - Reordered lines, short lines, and file modes.
// - Line content of binary files (their deletion is still reported).
// - Generated and lock files, and submodule pointers.
// - A base ref that is itself stale.
// - Old content the branch already held at its fork, for example from merging a
//   third branch: removing it looks like the branch's own edit.
// - Work lost before the fork, such as on a branch partly merged already.

import { spawnSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';

const SKIP = /(\.generated\.[cm]?[jt]sx?|(^|\/)(package-lock\.json|pnpm-lock\.yaml|yarn\.lock))$/;
const MIN_LINE = 8;

process.on('uncaughtException', (e) => (console.error(`stale-merge: could not run: ${e.message}`), process.exit(2)));

const USAGE = 'usage: node checks/stale-merge.mjs <repo> [--base <ref>]';
const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(USAGE);
  process.exit(0);
}
const flag = args.indexOf('--base');
const wantedBase = flag === -1 ? undefined : args.splice(flag, 2)[1];
const unknown = args.find((arg) => arg.startsWith('-'));
if (unknown) throw new Error(`unknown option ${unknown}; ${USAGE}`);
const target = args[0];
if (!target || args.length > 1 || (flag !== -1 && !wantedBase)) throw new Error(USAGE);
if (!existsSync(target) || !statSync(target).isDirectory()) throw new Error(`${target} is not a folder`);

// Inherited from a hook, these would point git at another repository than <repo>.
const env = { ...process.env };
for (const key of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_COMMON_DIR']) delete env[key];

function git(params, ok = [0]) {
  const result = spawnSync('git', ['-C', target, ...params], { env, maxBuffer: 1 << 28 });
  if (result.error) throw result.error;
  if (!ok.includes(result.status)) {
    throw new Error(`git ${params[0]} failed: ${String(result.stderr).trim()}`);
  }
  return { status: result.status, raw: result.stdout };
}
const text = (params) => String(git(params).raw).trim();
const commit = (ref) => {
  const found = git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`], [0, 1, 128]);
  return found.status === 0 ? String(found.raw).trim() : undefined;
};
const isAncestor = (a, b) => git(['merge-base', '--is-ancestor', a, b], [0, 1]).status === 0;

const [, major, minor] = /git version (\d+)\.(\d+)/.exec(text(['--version'])) ?? [];
if (!major || Number(major) < 2 || (Number(major) === 2 && Number(minor) < 38)) {
  throw new Error('git 2.38 or newer is required (merge-tree --write-tree)');
}
text(['rev-parse', '--git-dir']);

const baseName = wantedBase ?? (commit('refs/remotes/origin/main') ? 'origin/main' : 'main');
const base = commit(baseName);
if (!base) throw new Error(`base ref '${baseName}' does not resolve; fetch it or pass --base`);
const head = commit('HEAD');
if (!head) throw new Error('HEAD does not resolve to a commit');

// Raw diff records as {status, from, to, src, dst}; a missing side has no oid.
function diff(a, b, renames = false) {
  const out = String(git(['diff-tree', '-r', '-z', renames ? '-M' : '--no-renames', a, b]).raw);
  const fields = out.split('\0');
  const records = [];
  for (let i = 0; i < fields.length - 1; ) {
    const [srcMode, dstMode, src, dst, status] = fields[i++].slice(1).split(' ');
    const from = fields[i++];
    const to = /^[RC]/.test(status) ? fields[i++] : from;
    const oid = (mode, id) => (mode === '000000' || mode === '160000' ? undefined : id);
    records.push({ status, from, to, src: oid(srcMode, src), dst: oid(dstMode, dst), dstMode });
  }
  return records;
}

// A missing file has no lines. null marks a binary one.
function linesOf(oid) {
  if (!oid) return new Map();
  const blob = git(['cat-file', 'blob', oid]).raw;
  if (blob.includes(0)) return null;
  const counts = new Map();
  for (const line of blob.toString('utf8').split('\n')) {
    const key = line.trim();
    if (key.length >= MIN_LINE) counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

function compare(fork, baseLines, result, own) {
  const n = (map, key) => map.get(key) ?? 0;
  const quote = (line) => JSON.stringify(line.slice(0, 68));
  const found = [];
  const dropped = [...baseLines.keys()].find(
    (l) => n(result, l) < n(baseLines, l) - Math.max(0, n(fork, l) - n(own, l)),
  );
  if (dropped !== undefined) found.push(`DROPS a line the base added: ${quote(dropped)}`);
  const back = [...fork.keys()].find(
    (l) => n(baseLines, l) < n(fork, l) &&
      n(result, l) > n(baseLines, l) + Math.max(0, n(own, l) - n(fork, l)),
  );
  if (back !== undefined) found.push(`RESURRECTS a line the base removed: ${quote(back)}`);
  return found;
}

// Map of path -> what merging `tip` into the base would lose there.
function losses(tip) {
  const lost = new Map();
  if (tip === base || isAncestor(tip, base)) return lost;

  const own = text(['rev-list', '--first-parent', `${base}..${tip}`]).split('\n').at(-1);
  const fork = commit(`${own}^1`);
  if (!fork) throw new Error('no fork point from the base; is this a shallow clone? fetch full history');

  const merge = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', base, tip], [0, 1]);
  const [result, ...conflicts] = String(merge.raw).split('\0').filter(Boolean);
  if (merge.status === 1) {
    for (const path of conflicts) lost.set(path, [`does not merge cleanly into ${baseName}`]);
    return lost;
  }

  // Keyed by the path on the base: a file the base renamed keeps its fork content.
  const sinceFork = new Map(diff(fork, base, true).map((r) => [r.to, r]));
  const changes = diff(base, result, true).filter((r) => sinceFork.has(r.from) && !SKIP.test(r.from));
  if (changes.length === 0) return lost;
  const tipFiles = new Map(
    String(git(['ls-tree', '-r', '-z', tip]).raw).split('\0').filter(Boolean)
      .map((entry) => [entry.slice(entry.indexOf('\t') + 1), entry.split(/\s/)[2]]),
  );

  for (const change of changes) {
    if (change.status === 'D') {
      lost.set(change.from, [`DELETES a file ${baseName} has`]);
      continue;
    }
    // A submodule pointer has no lines to compare.
    if (change.dstMode === '160000') continue;
    const before = sinceFork.get(change.from);
    const found = [];
    if (before.status.startsWith('R') && change.to === before.from) {
      found.push(`UNDOES a rename: ${baseName} moved it from ${before.from}`);
    }
    const sides = [before.src, change.src, change.dst, tipFiles.get(change.to)].map(linesOf);
    if (!sides.includes(null)) found.push(...compare(...sides));
    if (found.length) lost.set(change.from, found);
  }
  return lost;
}

const parents = text(['rev-list', '--parents', '-n', '1', head]).split(' ').slice(1);
const tips = [head];
// The shape of a CI test merge: the base first, then a branch not yet in it, and
// exactly the tree git makes by itself. A merge someone resolved by hand is not.
if (parents.length === 2 && isAncestor(parents[0], base) && !isAncestor(parents[1], base)) {
  const auto = git(['merge-tree', '--write-tree', '--no-messages', ...parents], [0, 1]);
  if (auto.status === 0 && String(auto.raw).trim() === text(['rev-parse', `${head}^{tree}`])) {
    tips.push(parents[1]);
  }
}

const lost = new Map();
for (const tip of tips) {
  for (const [path, found] of losses(tip)) {
    lost.set(path, [...new Set([...(lost.get(path) ?? []), ...found])]);
  }
}
if (lost.size === 0) {
  // The commit is named because a base nobody fetched passes too.
  console.error(`stale-merge: compared with ${baseName} at ${base.slice(0, 7)}, 0 finding(s)`);
  process.exit(0);
}

console.log(`Merging this branch into ${baseName} would give up work that ${baseName} has:`);
for (const [path, found] of lost) console.log(`${path}: ${found.join('; ')}`);
console.log('This is evidence, not a verdict: removing that work on purpose looks the same.');
if (process.env.ALLOW_STALE_MERGE && process.env.ALLOW_STALE_MERGE !== '0') {
  console.log('Accepted because ALLOW_STALE_MERGE is set.');
  process.exit(0);
}
console.log('If you meant it, run again with ALLOW_STALE_MERGE=1 and say why.');
process.exit(1);
