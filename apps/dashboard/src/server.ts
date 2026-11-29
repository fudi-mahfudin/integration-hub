import 'server-only';
import { loadDashboardConfig, type DashboardConfig } from './config';
import { createHubClient, type HubClient } from './hub/hub-client';
import { createPrometheusClient, type PrometheusClient } from './prometheus';

/** What the dashboard's server code is built from. */
export interface Dashboard {
  config: DashboardConfig;
  hub: HubClient;
  prometheus: PrometheusClient;
}

let built: Dashboard | undefined;

/**
 * The composition root: the configuration, read from the environment once,
 * and the hub and Prometheus clients built from it. Server components and
 * server actions reach the hub and Prometheus only through it.
 */
export function dashboard(): Dashboard {
  if (!built) {
    const config = loadDashboardConfig(process.env);
    built = {
      config,
      hub: createHubClient({ baseUrl: config.hubUrl, adminApiKey: config.hubAdminApiKey }),
      prometheus: createPrometheusClient(config.prometheusUrl),
    };
  }
  return built;
}
