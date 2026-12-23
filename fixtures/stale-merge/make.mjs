// Invented sample: a branch that has merged main, so it is zero commits behind.
// bad variants lost lines main added; good variants kept them.
import { cli, newRepo } from '../git-lib.mjs';

const FILE = 'src/prices.ts';
const base = ['export const shipping = 500;', '', '// extras', '', 'export const tax = 8;'];
const withLine = (lines, index, text) => lines.map((line, i) => (i === index ? text : line));

// main edits `mainLine`, the branch edits `branchLine`; the same index means a conflict.
function diverged(mainText, mainLine, branchText, branchLine) {
  const repo = newRepo('stale-merge');
  repo.write(FILE, base);
  repo.write('src/orders.ts', ['export const maxItems = 50;']);
  repo.commit('add prices');
  repo.git('checkout', '--quiet', '-b', 'feature');
  repo.write(FILE, withLine(base, branchLine, branchText));
  repo.commit('branch work');
  repo.git('checkout', '--quiet', 'main');
  repo.write(FILE, withLine(base, mainLine, mainText));
  // main also adds a file that merges cleanly, so a bad merge can still differ from both parents.
  repo.write('src/limits.ts', ['export const maxGifts = 3;']);
  repo.commit('main work');
  repo.git('checkout', '--quiet', 'feature');
  return repo;
}

const separate = () =>
  diverged('export const giftWrap = 300;', 3, 'export const shipping = 700;', 0);
const conflicting = () =>
  diverged('export const giftWrap = 300;', 3, 'export const express = 900;', 3);

function ours() {
  const repo = separate();
  repo.git('merge', '--no-edit', '--strategy=ours', 'main');
  return repo;
}

function resolve(repo, lines) {
  try {
    repo.git('merge', '--no-edit', 'main');
  } catch {
    repo.write(FILE, withLine(base, 3, lines.join('\n')));
    repo.commit('merge main');
    return repo.dir;
  }
  throw new Error('expected a merge conflict');
}

cli(import.meta.url, {
  // PLANTED: `-s ours` records the merge and keeps none of main's work.
  'bad-ours'() {
    return ours().dir;
  },
  // PLANTED: the same, with more branch work on top, so HEAD is not the merge.
  'bad-later'() {
    const repo = ours();
    repo.write('src/banner.ts', ["export const banner = 'sale';"]);
    repo.commit('more branch work');
    return repo.dir;
  },
  // PLANTED: the conflict is resolved by keeping the branch's line and dropping main's.
  'bad-resolve'() {
    return resolve(conflicting(), ['export const express = 900;']);
  },
  // PLANTED: bad-ours as a CI service checks it out, a test merge on top of main.
  'bad-merge-ref'() {
    const repo = ours();
    repo.git('checkout', '--quiet', '--detach', 'main');
    repo.git('merge', '--no-edit', '--no-ff', 'feature');
    return repo.dir;
  },
  // A clean merge of the same branches as bad-ours.
  good() {
    const repo = separate();
    repo.git('merge', '--no-edit', 'main');
    return repo.dir;
  },
  // Near miss: a hand-resolved conflict that keeps both lines.
  'good-resolve'() {
    return resolve(conflicting(), ['export const express = 900;', 'export const giftWrap = 300;']);
  },
});
