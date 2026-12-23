// Invented sample: something is staged and about to be committed.
// bad variants must be reported; good variants must not.
import { cli, newRepo } from '../git-lib.mjs';

function history() {
  const repo = newRepo('loaded-revert');
  repo.write('src/prices.ts', ['export const shipping = 500;']);
  repo.write('src/customers.ts', ['export const maxAddresses = 5;']);
  repo.commit('add shipping price');
  repo.write('src/prices.ts', ['export const shipping = 500;', 'export const giftWrap = 300;']);
  repo.commit('add gift wrap price');
  repo.write('src/orders.ts', ['export const maxItems = 50;']);
  repo.commit('add order limit');
  return repo;
}

function stageOld(revision) {
  const repo = history();
  repo.git('read-tree', '--reset', '-u', revision);
  return repo.dir;
}

cli(import.meta.url, {
  // PLANTED: the whole index is the tree from two commits ago; committing undoes both.
  bad() {
    return stageOld('HEAD~2');
  },
  // PLANTED: the same, one commit back, with no revert in progress.
  'bad-one-back'() {
    return stageOld('HEAD~1');
  },
  // A normal change. Near miss: one file goes back to its old text, the rest stays.
  good() {
    const repo = history();
    repo.write('src/prices.ts', ['export const shipping = 500;']);
    repo.git('add', 'src/prices.ts');
    return repo.dir;
  },
  // Near miss: a deliberate revert in progress also stages an older tree.
  'good-revert'() {
    const repo = history();
    repo.git('revert', '--no-commit', 'HEAD');
    return repo.dir;
  },
  // Near miss: the revert is already committed, so HEAD's own tree is an old one.
  'good-after-revert'() {
    const repo = history();
    repo.git('revert', '--no-edit', 'HEAD');
    return repo.dir;
  },
  // Near miss: nothing staged.
  'good-clean'() {
    return history().dir;
  },
});
