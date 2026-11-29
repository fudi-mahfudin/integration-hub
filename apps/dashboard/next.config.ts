import type { NextConfig } from 'next';

const config: NextConfig = {
  // The workspace root, so Next.js traces files from the monorepo, not this app alone.
  outputFileTracingRoot: new URL('../..', import.meta.url).pathname,
};

export default config;
