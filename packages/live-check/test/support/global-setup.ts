import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = fileURLToPath(new URL('../../../../', import.meta.url));

/** Builds the hub once before the suite: a live check runs the built hub service and worker. */
export default async function setup(): Promise<void> {
  await promisify(execFile)('pnpm', ['--filter', '@integration-hub/hub', 'build'], { cwd: REPO_ROOT });
}
