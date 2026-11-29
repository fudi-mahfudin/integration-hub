'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

/** One screen in the sidebar, marked when it is the one shown, with its badge if any. */
export function NavLink({ href, label, count, tone, title }: { href: string; label: string; count: string | null; tone: 'red' | 'yellow'; title: string }) {
  const pathname = usePathname();
  return (
    <Link href={href} className={pathname.startsWith(href) ? 'on' : ''}>
      <span>{label}</span>
      {count === null ? null : (
        <span className={`cnt ${tone}`} title={title}>
          {count}
        </span>
      )}
    </Link>
  );
}
