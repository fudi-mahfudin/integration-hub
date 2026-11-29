/**
 * A Jaeger UI search for every trace of a case: the tag `case.id` that the
 * ingest span and each step attempt carry (README, Traces). Every trace of a
 * case starts at the hub service's ingest, so the search names that service.
 */
export function jaegerCaseSearchUrl(jaegerUiUrl: URL, caseId: string): string {
  const url = new URL('search', jaegerUiUrl);
  url.searchParams.set('service', 'hub');
  url.searchParams.set('tags', JSON.stringify({ 'case.id': caseId }));
  return url.href;
}
