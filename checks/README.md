# Checks

Each check is one file, `checks/<id>.mjs`, run with plain Node. No build step, no dependency. A check needs Node 20
or later. The project's own tests need Node 22.12 or later, because of Vitest.

`node checks/<id>.mjs <target>`, where `<target>` is a folder of files, or a git repository for `loaded-revert` and
`stale-merge`. `--help` or `-h` prints the usage line and exits 0; an option the check does not know exits 2.
Write a target that starts with a dash as `./-name`.

| Exit | Meaning |
|---|---|
| 0 | Nothing found |
| 1 | Something found, described on stdout |
| 2 | The check could not run, including a target with nothing to read |

Findings go to stdout; notes and errors go to stderr. Paths use `/` and are relative to the target folder, or to the
repository root for the git checks. A finding says the code or history matches the shape. The two git checks cannot
tell intent, so they can report a change somebody meant to make; both have a way to say so (below). The line a
finding names:

| Check | Line |
|---|---|
| `tenant-pk` | where the primary key is declared |
| `jsonb-stringify` | where `JSON.stringify` is |
| `mock-drift` | where the `vi.mock` call starts, in the test file |
| `loaded-revert`, `stale-merge` | none: each file is named |

`npm test` runs each check against `fixtures/<id>/`: every `bad` case must exit 1 and every `good` case must exit 0.
Where each check comes from: [../stories](../stories). The comment at the top of each file is the full description;
this page is the summary.

## tenant-pk

`node checks/tenant-pk.mjs <folder of .sql files>`

A table with a `not null` `tenant_id` column whose primary key leaves it out. A unique constraint or unique index that
includes `tenant_id` also passes. A `tenant_id` that may be null is not reported: it usually marks a shared table, and
it cannot be part of a primary key.

To keep a table global on purpose, add a comment with a reason on the `create table` line, the line above it or inside
its parentheses (or on or above the `alter table` line that adds the key):

```sql
-- scar-checks: allow tenant-pk <reason>
```

It cannot see:

- a tenant table where `not null` was forgotten on `tenant_id`, or is only enforced by a `check` constraint;
- a column renamed to `tenant_id` after the table was created;
- a tenant table with no primary key, even with only `unique (id)`;
- two tables with the same name in two schemas (they are read as one);
- a tenant column that is not named `tenant_id`;
- `add primary key using index <name>`;
- SQL inside dollar-quoted bodies other than a `do` block.

## jsonb-stringify

`node checks/jsonb-stringify.mjs <folder> [--driver auto|postgres]`

`JSON.stringify(x)` bound into a postgres.js tagged template and cast to `jsonb` or `json`. With `--driver auto`
(the default) a file is checked when it imports `postgres`, or its tag comes from a relative file that does (one hop).
Files that import `pg` are never reported, because a string parameter is correct with node-postgres. Use
`--driver postgres` when the tag arrives through a path alias, a workspace package or a longer re-export chain.
`proof/jsonb-roundtrip.mjs` shows the behaviour on a real Postgres.

To keep a JSON string on purpose, add a comment with a reason on the line of `JSON.stringify` or the line above it:

```ts
// scar-checks: allow jsonb-stringify <reason>
```

It cannot see:

- a stringified value held in a variable first;
- `sql.unsafe(text, [JSON.stringify(x)])`;
- a `jsonb[]` cast, or a string bound with no cast into a `jsonb` column.

## mock-drift

`node checks/mock-drift.mjs <folder with *.test.ts or *.spec.ts>`

A `vi.mock` factory that omits a name the code under test imports from the mocked module. Vitest raises nothing when
the suite loads: the suite passes while testing nothing, or throws only when that line runs. It follows relative
imports from the test file, to any depth. A factory that uses `importOriginal` or `importActual`, or spreads into its
result, is trusted. There is no opt-out comment.

It cannot see:

- mocks and imports through path aliases or package names (noted on stderr);
- `vi.mock` in setup files, `.js` test files, and `vi.doMock`;
- names taken by `require` or `await import()`;
- which names a namespace import or `export *` chain uses;
- whether any test runs a reported path, so a finding can be latent;
- wrong values: a key that is present but wrong passes.

A name the file only writes as a variable or return type is not required, because the compiler drops it. One used only
as some other type (a parameter or a generic) is still reported: write `import { type X }`.

## loaded-revert

`node checks/loaded-revert.mjs <repository>`

The staged tree is identical to the tree of an older commit in the history of `HEAD`, so committing it would put the
branch back. It judges what is **staged**: run it as a pre-commit hook, or in a job after `git add` and before
`git commit`. In a fresh CI checkout nothing is staged and it passes, so the Action does not run it by default.

| Variable | Effect |
|---|---|
| `ALLOW_LOADED_REVERT=1` | skip the check, for a rollback you mean |
| `LOADED_REVERT_WINDOW=<n>` | how many commits to look back (default 1000) |

`ALLOW_LOADED_REVERT=1 git commit` sets it for one commit in a POSIX shell, Git Bash included. In PowerShell, run
`$env:ALLOW_LOADED_REVERT = '1'`, commit, then `Remove-Item Env:ALLOW_LOADED_REVERT`.

For a hook, keep the copy of the script beside it in `.git/hooks`, where a checkout cannot remove it, and call it with
`exec node "$(dirname "$0")/loaded-revert.mjs" .`. A tracked copy is missing from any tree older than itself: git still
refuses the commit, but with a Node error in place of the check's message. If `git config core.hooksPath` prints a
folder, git reads hooks from there and ignores `.git/hooks`.

It skips itself while a merge, revert, cherry-pick, bisect or rebase is in progress. A renamed file is listed under
both its old and its new name.

It cannot see:

- a partial revert: an old state plus one new or edited file passes. That includes `git checkout <old commit> -- .`
  when a file was added after that commit, because the file stays;
- a state older than the window, or cut off by a shallow clone;
- an old state that is not in the history of `HEAD`;
- anything not staged yet, or a clone where the hook was never installed;
- anything, when the hook itself is tracked (`core.hooksPath`) and the older tree does not have it: git runs no hook.

## stale-merge

`node checks/stale-merge.mjs <repository> [--base <ref>]`

A branch whose merge into the base would give up work the base has, even when the branch is zero commits behind. The
base defaults to `origin/main`, else `main`. It needs git 2.38 or later and full history. It does not fetch: fetch
the base in that repository (`git -C <repository> fetch origin`) before running it, or the verdict is as old as your
copy of the base. A clean run names the base commit it used on stderr. A merge that would conflict exits 1.

It cannot tell intent. A deliberate later edit of a line the base added, two conflicting lines combined into one, or
a removed line added again on purpose are all reported. To accept that, set `ALLOW_STALE_MERGE=1`: findings are still
printed and the exit is 0. Say why in the pull request. In the Action, set it on the step, and take it out again after
the merge:

```yaml
      - uses: amirdallal/scar-checks@<commit sha you reviewed>
        env:
          ALLOW_STALE_MERGE: 1
```

It cannot see:

- work moved to another file, or a rename with a heavy rewrite (they read as dropped or deleted);
- a branch rebased or squashed onto the base that lost work on the way;
- some merge shapes: the base merged into with the branch second and more commits on top, or a test merge stacked on
  another, as in a merge queue;
- reordered lines, lines shorter than 8 characters, file modes and the content of binary files;
- generated files, package lock files and submodule pointers;
- old content the branch already held at its fork, or work lost before the fork.
