# loaded-revert

## What broke

A shared checkout was found with everything staged, and what was staged was an exact copy of an older commit. One
`git commit`, from any of the sessions using that checkout, would have undone recent shipped work. It was caught by
hand. What wrote that state was never identified, and it happened again.

## What the check catches

A staged tree that is identical to the tree of an older commit in the history of `HEAD`.

## What it does not

It does not catch a partial revert: an old state plus one edited or new file passes.
