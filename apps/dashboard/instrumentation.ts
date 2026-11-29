import { dashboard } from './src/server';

/**
 * Runs once as the Next.js server starts: builds the composition root, so an
 * invalid configuration fails at startup, naming the variable, not at the
 * first page load.
 */
export function register(): void {
  dashboard();
}
