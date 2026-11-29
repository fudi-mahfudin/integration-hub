import 'server-only';
import { loadDashboardConfig, type DashboardConfig } from './config';
import { createHubClient, type HubClient } from './hub/hub-client';

/** What the dashboard's server code is built from. */
export interface Dashboard {
  config: DashboardConfig;
  hub: HubClient;
}

let built: Dashboard | undefined;

/**
 * The composition root: the configuration, read from the environment once,
 * and the hub client built from it. Server components and server actions
 * reach the hub only through it.
 */
export function dashboard(): Dashboard {
  if (!built) {
    const config = loadDashboardConfig(process.env);
    built = { config, hub: createHubClient({ baseUrl: config.hubUrl, adminApiKey: config.hubAdminApiKey }) };
  }
  return built;
}
