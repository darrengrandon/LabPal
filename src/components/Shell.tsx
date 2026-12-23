'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, type ReactNode } from 'react';
import { UNAUTHORIZED_EVENT } from './client';
import { BrandMark, IconBox, IconFolder, IconGear, IconList, IconLogout, IconPulse, IconRack } from './icons';
import { ThemeToggle } from './ThemeToggle';

const NAV = [
  { href: '/', label: 'Rack', Icon: IconRack },
  { href: '/monitors', label: 'Monitors', Icon: IconPulse },
  { href: '/files', label: 'Files', Icon: IconFolder },
  { href: '/docker', label: 'Docker', Icon: IconBox },
  { href: '/logs', label: 'Logs', Icon: IconList },
];

function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
}

export function Shell({ children, demo }: { children: ReactNode; demo: boolean }) {
  const path = usePathname() ?? '/';
  const router = useRouter();
  const signOut = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/login');
    router.refresh();
  };
  useEffect(() => {
    const onUnauthorized = () => router.replace('/login');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [router]);
  const title = NAV.find((n) => isActive(path, n.href))?.label ?? (path.startsWith('/settings') ? 'Settings' : 'LabPal');
  return (
    <div className="shell">
      <a href="#main" className="skip-link">
        Skip to content
      </a>
      <aside className="sidebar" aria-label="Primary">
        <Link href="/" className="brand">
          <BrandMark />
          <span>LabPal</span>
          {demo ? <span className="chip" style={{ marginLeft: 'auto' }}>Demo</span> : null}
        </Link>
        <nav className="nav" aria-label="Main">
          {NAV.map(({ href, label, Icon }) => (
            <Link key={href} href={href} aria-current={isActive(path, href) ? 'page' : undefined}>
              <Icon />
              {label}
            </Link>
          ))}
        </nav>
        <div className="sidebar-foot nav">
          <Link href="/settings" aria-current={path.startsWith('/settings') ? 'page' : undefined}>
            <IconGear />
            Settings
          </Link>
          <Link href="/status" target="_blank" rel="noopener">
            <IconPulse />
            Status page
          </Link>
          <ThemeToggle withLabel />
          {!demo ? (
            <button type="button" className="btn btn-ghost nav-btn" onClick={signOut}>
              <IconLogout />
              Sign out
            </button>
          ) : null}
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <BrandMark />
          <span style={{ fontWeight: 600, marginLeft: 'var(--s-2)' }}>{title}</span>
          {demo ? <span className="chip" style={{ marginLeft: 'var(--s-2)' }}>Demo</span> : null}
          <span className="spacer" />
          <ThemeToggle />
          <Link href="/settings" className="btn btn-ghost btn-icon" aria-label="Settings" aria-current={path.startsWith('/settings') ? 'page' : undefined}>
            <IconGear />
          </Link>
        </header>
        <main id="main" tabIndex={-1}>
          {children}
        </main>
      </div>
      <nav className="tabbar" aria-label="Main">
        {NAV.map(({ href, label, Icon }) => (
          <Link key={href} href={href} aria-current={isActive(path, href) ? 'page' : undefined}>
            <Icon />
            <span>{label}</span>
          </Link>
        ))}
      </nav>
    </div>
  );
}
