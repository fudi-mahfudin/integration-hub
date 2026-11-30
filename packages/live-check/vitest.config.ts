import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    // Builds the hub once: the live check runs the built hub service and worker, as production does.
    globalSetup: ['test/support/global-setup.ts'],
    // Each run boots a hub and a worker and waits for their cases at the live-sandbox rate limits.
    testTimeout: 120_000,
    hookTimeout: 180_000,
    // Runs share Postgres and Redis; one at a time keeps the shared rate limit to one run's calls.
    fileParallelism: false,
  },
});
