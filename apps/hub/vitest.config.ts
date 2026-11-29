import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';
import { testDatabaseUrl } from './test/support/test-database.js';

// SWC instead of esbuild: NestJS DI needs emitted decorator metadata.
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    include: ['test/**/*.test.ts'],
    globalSetup: ['test/support/global-setup.ts'],
    // The suite's own database, never the one a hub or worker run by hand uses (see `testDatabaseUrl`).
    env: { DATABASE_URL: testDatabaseUrl(process.env.DATABASE_URL) },
    // The production preload (#42): pg, ioredis and the HTTP server are patched as they first load.
    execArgv: ['--import', './src/instrumentation.ts'],
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
});
