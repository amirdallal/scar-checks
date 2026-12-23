# tenant-pk

## What broke

No incident is recorded for this one. It began as a design rule on a shared-schema, multi-tenant Postgres platform:
every tenant-owned table carries the tenant column in its key. Row-level security was the safety net, and the rule
existed so that a child row could be pinned to a parent of the same tenant by the schema itself, not only by the
application remembering to filter.

## What the check catches

A table with a `not null` `tenant_id` column whose primary key leaves `tenant_id` out, with no unique constraint or
index that includes it.

## What it does not

It does not check row-level security, policies or who can read what. A table with `tenant_id` and no primary key at
all passes.
