import { z } from 'zod';
import { describeIssues } from './zod-issues';

/** The dashboard's configuration, read from the environment once at startup. */
export interface DashboardConfig {
  /** The hub service's base URL. */
  hubUrl: URL;
  /** The operator's admin API key (`HUB_ADMIN_API_KEY`): held by the Next.js server only, never sent to the browser. */
  hubAdminApiKey: string;
  /** Prometheus's base URL: the only aggregate of the workers' breaker states (#21). */
  prometheusUrl: URL;
  /** The Jaeger UI's base URL, for the link to a case's traces. */
  jaegerUiUrl: URL;
  /** Grafana's base URL, for the Integration status screen's link to history beyond 24h. */
  grafanaUrl: URL;
}

const baseUrl = (fallback: string) =>
  z
    .url({ message: 'must be an http(s) URL' })
    .default(fallback)
    // A base URL ends in `/`, so relative paths resolve under it.
    .transform((value) => new URL(value.endsWith('/') ? value : `${value}/`));

const envSchema = z.object({
  HUB_URL: baseUrl('http://localhost:3000/'),
  // The hub's public development admin key; production sets its own (README).
  HUB_ADMIN_API_KEY: z.string().min(1, 'must not be empty').default('dev-admin-key'),
  PROMETHEUS_URL: baseUrl('http://localhost:9090/'),
  JAEGER_UI_URL: baseUrl('http://localhost:16686/'),
  GRAFANA_URL: baseUrl('http://localhost:3300/'),
});

/** The configuration `env` gives; throws naming each variable that is invalid. */
export function loadDashboardConfig(env: Record<string, string | undefined>): DashboardConfig {
  const parsed = envSchema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`invalid dashboard configuration: ${describeIssues(parsed.error)}`);
  }
  const { HUB_URL, HUB_ADMIN_API_KEY, PROMETHEUS_URL, JAEGER_UI_URL, GRAFANA_URL } = parsed.data;
  return { hubUrl: HUB_URL, hubAdminApiKey: HUB_ADMIN_API_KEY, prometheusUrl: PROMETHEUS_URL, jaegerUiUrl: JAEGER_UI_URL, grafanaUrl: GRAFANA_URL };
}
