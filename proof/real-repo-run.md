# The checks on two real public projects

Run on 2026-12-23 with plain Node from this repository, on full clones of two public open-source projects. One was
picked for its SQL migration history, the other for postgres.js and its merge commits. No dependency of theirs was
installed and no script of theirs was run. The clones were deleted afterwards. The projects are not named here, and
nothing about their own code is written here.

## The two false alarms, both fixed

| Check | Shape | Fix | Sample |
|---|---|---|---|
| `tenant-pk` | a shared table whose `tenant_id` may be null, so it cannot be part of the primary key | only a `not null` `tenant_id` is reported | `fixtures/tenant-pk/good-nullable` |
| `mock-drift` | a class imported without `type` but only written as a variable and return type | such a name is not required | `fixtures/mock-drift/good-type-only` |

Each sample exits 1 on the old code and 0 on the fixed code.

## What each check reported after the fixes

| Check | Result |
|---|---|
| `tenant-pk` | no findings |
| `jsonb-stringify` | no findings. One project uses node-postgres, which this check does not report |
| `mock-drift` | 8 mocks, across both projects, missing a name the code imports. Whether any test reaches those lines was not checked (see below) |
| `stale-merge` | over the last 20 merge commits of each project: 3 merges that do not merge cleanly, and 1 dropped line that is most likely a deliberate later edit (the documented limit: it cannot tell intent) |
| `loaded-revert` | nothing staged in a fresh clone; replayed as a pre-commit hook over 100 commits of each project, no findings |

## How the history runs were made

For each merge commit, `HEAD` was set to its second parent and `--base` to its first. That is the state a pull
request check sees before merging. For the replay, the index was set to each commit's tree with `HEAD` on its first
parent. That is the state a pre-commit hook sees.

## What this does not show

- On two public projects, `mock-drift` reported 8 mocks missing a name the code imports. We did not check whether
  any test reaches those lines; a finding can be latent rather than red.
- Neither project gave `tenant-pk` a real mistake to find, so this run shows only that it stays quiet.
