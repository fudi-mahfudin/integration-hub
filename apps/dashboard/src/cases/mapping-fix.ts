import type { CaseSummary, HubClient, MappingKind } from '../hub/hub-client';

/** Each mapping kind as an operator reads it: what one mapping maps. */
export const MAPPING_KIND_LABEL: Record<MappingKind, string> = { drugs: 'drug', locations: 'location' };

/**
 * How many other cases of `c`'s source system are dead-lettered for the same
 * missing mapping as `c`: saving the mapping fixes them too, but only `c` is
 * replayed here; they are replayed from the Dead-letter screen (#21).
 * 0 when `c` misses no mapping.
 */
export async function othersMissingTheSameMapping(hub: HubClient, c: CaseSummary): Promise<number> {
  const missing = c.missingMapping;
  if (missing === null) return 0;
  const dead = await hub.allCases({ source: c.source, reason: 'MAPPING_MISSING' });
  return dead.filter((d) => d.caseId !== c.caseId && d.missingMapping?.kind === missing.kind && d.missingMapping.localCode === missing.localCode).length;
}
