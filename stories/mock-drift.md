# mock-drift

## What broke

Test suites on the main branch had stopped working and nobody had noticed. The code had gained an import that the
test's mock factory did not list. Vitest raises nothing when such a suite loads: it throws only when the line that
uses the missing name runs, so only the people running that suite would ever see it.

## What the check catches

A `vi.mock` call with an explicit factory that leaves out a name the code under test imports from the mocked module.

## What it does not

It does not resolve path aliases or package names, and it does not check the values inside a factory.
