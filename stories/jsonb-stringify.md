# jsonb-stringify

## What broke

Values meant to be stored as `jsonb` objects and arrays were stored as one JSON string. The code called
`JSON.stringify` before handing the value to postgres.js, which encodes it again. Nothing raised an error on write.
Reads that expected an object got a string, and it was found in production, not before merge. It kept coming back in
new places until a check looked for it.

## What the check catches

`JSON.stringify(...)` bound into a postgres.js tagged template and cast to `jsonb` or `json`.

## What it does not

It does not follow a stringified value kept in a variable first, or text passed to `sql.unsafe`.
