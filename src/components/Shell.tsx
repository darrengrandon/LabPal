'use client';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { signOut, UNAUTHORIZED_EVENT } from './client';
import { CommandPalette } from './CommandPalette';
import { InboxProvider, NotificationTrigger, PinnedBanner, type InboxSummaryData } from './NotificationInbox';
import { TransferProvider } from './files/TransferContext';
import { TransferTray } from './files/TransferTray';
import { UploadDestinationDialog } from './files/UploadDestinationDialog';
import { BrandMark, IconBox, IconFolder, IconGear, IconList, IconLogout, IconNetwork, IconPulse, IconRack, IconSearch } from './icons';
import { ThemeToggle } from './ThemeToggle';
import { isPaletteShortcut } from '@/lib/palette';

const NAV = [
  { href: '/', label: 'Rack', Icon: IconRack },
  // The phone tab bar keeps five tabs; the network map is linked from the Rack page there.
  { href: '/topology', label: 'Network', Icon: IconNetwork, desktopOnly: true },
  { href: '/monitors', label: 'Monitors', Icon: IconPulse },
  { href: '/files', label: 'Files', Icon: IconFolder },
  { href: '/docker', label: 'Docker', Icon: IconBox },
  { href: '/logs', label: 'Logs', Icon: IconList },
];

const noSubscribe = () => () => {};
const isApple = () => /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

function isActive(path: string, href: string) {
  return href === '/' ? path === '/' : path === href || path.startsWith(`${href}/`);
}

export function Shell({ children, demo, initialInbox }: { children: ReactNode; demo: boolean; initialInbox?: InboxSummaryData }) {
  const path = usePathname() ?? '/';
  const router = useRouter();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const apple = useSyncExternalStore(noSubscribe, isApple, () => false);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!isPaletteShortcut(e)) return;
      e.preventDefault();
      setPaletteOpen((v) => !v);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => {
    const onUnauthorized = () => router.replace('/login');
    window.addEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, onUnauthorized);
  }, [router]);
  const title = NAV.find((n) => isActive(path, n.href))?.label ?? (path.startsWith('/settings') ? 'Settings' : 'LabPal');
  return (
    <InboxProvider initial={initialInbox}>
      <TransferProvider>
        <div className="shell">
          <a href="#main" className="skip-link">
            Skip to content
          </a>
          <aside className="sidebar" aria-label="Primary">
            <Link href="/" className="brand">
              <BrandMark />
              <span>LabPal</span>
              {demo ? <span className="chip ml-auto">Demo</span> : null}
            </Link>
            <div className="palette-trigger-wrap">
              <button type="button" className="palette-trigger" onClick={() => setPaletteOpen(true)} aria-keyshortcuts="Control+K Meta+K">
                <IconSearch width={16} height={16} />
                <span className="grow">Search</span>
                <kbd className="kbd" aria-hidden="true">{apple ? '⌘K' : 'Ctrl K'}</kbd>
              </button>
            </div>
            <nav className="nav" aria-label="Main">
              {NAV.map(({ href, label, Icon }) => (
                <Link key={href} href={href} aria-current={isActive(path, href) ? 'page' : undefined}>
                  <Icon />
                  {label}
                </Link>
              ))}
            </nav>
            <div className="sidebar-foot nav">
              <NotificationTrigger withLabel />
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
              <NotificationTrigger />
              <button type="button" className="btn btn-ghost btn-icon" aria-label="Search" aria-keyshortcuts="Control+K Meta+K" onClick={() => setPaletteOpen(true)}>
                <IconSearch />
              </button>
              <ThemeToggle />
              <Link href="/settings" className="btn btn-ghost btn-icon" aria-label="Settings" aria-current={path.startsWith('/settings') ? 'page' : undefined}>
                <IconGear />
              </Link>
            </header>
            <PinnedBanner />
            <main id="main" tabIndex={-1}>
              {children}
            </main>
          </div>
          <nav className="tabbar" aria-label="Main">
            {NAV.filter((n) => !('desktopOnly' in n)).map(({ href, label, Icon }) => (
              <Link key={href} href={href} aria-current={isActive(path, href) ? 'page' : undefined}>
                <Icon />
                <span>{label}</span>
              </Link>
            ))}
          </nav>
          <TransferTray />
          <UploadDestinationDialog />
          <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
        </div>
      </TransferProvider>
    </InboxProvider>
  );
}
