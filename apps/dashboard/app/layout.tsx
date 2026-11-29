import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { anyBreakerNotClosed } from '@/src/prometheus';
import { dashboard } from '@/src/server';
import { NavLink } from './nav-link';
import './globals.css';

export const metadata: Metadata = { title: 'Integration Hub' };

/** Every request reads the hub afresh, so the nav counts are current. */
export const dynamic = 'force-dynamic';

/** The shell: the sidebar with the three screens, ordered by urgency (#21). */
export default async function RootLayout({ children }: { children: ReactNode }) {
  const { hub, config } = dashboard();
  const [groups, stalled, breakerNotClosed] = await Promise.all([
    hub.deadLetterSummary(),
    hub.countCases({ stalled: true }),
    anyBreakerNotClosed(config.prometheusUrl),
  ]);
  const deadLettered = groups.reduce((sum, g) => sum + g.count, 0);
  return (
    <html lang="en">
      <body>
        <div className="shell">
          <nav className="nav">
            <div className="brand">Integration Hub</div>
            <NavLink href="/dead-letters" label="Dead-letter" count={deadLettered > 0 ? String(deadLettered) : null} tone="red" title="dead-lettered cases" />
            <NavLink href="/cases" label="Cases" count={stalled > 0 ? String(stalled) : null} tone="yellow" title="stalled cases" />
            <NavLink
              href="/status"
              label="Integration status"
              count={breakerNotClosed === null ? '?' : breakerNotClosed ? '!' : null}
              tone="yellow"
              title={breakerNotClosed === null ? 'breaker states unknown: Prometheus did not answer' : 'a circuit breaker is not closed'}
            />
          </nav>
          <main>{children}</main>
        </div>
      </body>
    </html>
  );
}
