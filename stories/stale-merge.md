# stale-merge

## What broke

A branch had merged the main branch and resolved the conflicts in its own favour. It was zero commits behind, so it
looked up to date. The type check, the build and the tests were green. Merging it removed other people's finished
work from the main branch, which then had to be restored.

## What the check catches

A branch whose merge into the base would drop a line the base added, bring back a line it removed, delete a file it
has or undo a rename it made.

## What it does not

It cannot tell intent: removing that work on purpose looks the same.
