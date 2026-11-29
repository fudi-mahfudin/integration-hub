import type { z } from 'zod';

/** Every issue of a failed parse as `path message`, joined by `; `: names each bad field and what was expected. */
export function describeIssues(error: z.ZodError): string {
  return error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ');
}
