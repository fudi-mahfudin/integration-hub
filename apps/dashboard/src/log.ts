import 'server-only';

/**
 * Writes one structured log line for the dashboard's server, as the hub's
 * logs are written: JSON with `level`, `time`, `service` and `msg`. Its
 * fields name no person: the dashboard logs only what it failed to read.
 */
export function logWarning(msg: string, fields: Record<string, string>): void {
  console.warn(JSON.stringify({ level: 'warn', time: new Date().toISOString(), service: 'dashboard', msg, ...fields }));
}
