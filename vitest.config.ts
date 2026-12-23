import { defineConfig } from 'vitest/config';

// The sample under fixtures/ holds test files of its own; they are input, not our tests.
export default defineConfig({
  test: { include: ['test/**/*.test.ts'], testTimeout: 60_000 },
});
