// Every check ships with a story that says what broke, or says plainly that no incident is recorded.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { root } from './harness';

const ids = readdirSync(join(root, 'checks'))
  .filter((name) => name.endsWith('.mjs'))
  .map((name) => name.slice(0, -'.mjs'.length));

// The text under "## What broke", up to the next heading.
function whatBroke(story: string): string {
  const after = story.replace(/\r\n/g, '\n').split(/^## What broke$/m)[1] ?? '';
  return (after.split(/^## /m)[0] ?? '').trim();
}

describe('stories', () => {
  it('finds the checks', () => {
    expect(ids.length).toBeGreaterThan(0);
  });

  it.each(ids)('%s has a story that says what broke', (id) => {
    const path = join(root, 'stories', `${id}.md`);
    expect(existsSync(path), `stories/${id}.md is missing`).toBe(true);
    expect(whatBroke(readFileSync(path, 'utf8'))).not.toBe('');
  });
});
