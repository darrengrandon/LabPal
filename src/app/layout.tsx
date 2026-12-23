import { THEME_META } from '@/lib/theme-meta';
import type { Metadata, Viewport } from 'next';
import { headers } from 'next/headers';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/ibm-plex-mono/400.css';
import '@fontsource/ibm-plex-mono/500.css';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'LabPal', template: '%s · LabPal' },
  description: 'Homelab command center: hardware, monitors, Docker and files.',
  applicationName: 'LabPal',
  appleWebApp: { capable: true, title: 'LabPal', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: THEME_META.darkSurface },
    { media: '(prefers-color-scheme: light)', color: THEME_META.lightSurface },
  ],
};

// Applies the saved theme before paint (no flash). Values: 'dark' | 'light' | absent = system.
const themeScript = `try{var t=localStorage.getItem('labpal-theme');if(t==='dark'||t==='light')document.documentElement.dataset.theme=t}catch(e){}`;

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // Set by src/proxy.ts; reading it also keeps every page dynamic, which a nonce needs.
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
