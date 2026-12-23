'use client';
import { useSyncExternalStore } from 'react';
import { IconMoon, IconSun } from './icons';

type Theme = 'dark' | 'light';

function current(): Theme {
  const t = document.documentElement.dataset.theme;
  if (t === 'dark' || t === 'light') return t;
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
}

function subscribe(cb: () => void) {
  const mq = window.matchMedia('(prefers-color-scheme: light)');
  window.addEventListener('labpal-theme', cb);
  mq.addEventListener('change', cb);
  return () => {
    window.removeEventListener('labpal-theme', cb);
    mq.removeEventListener('change', cb);
  };
}

export function useTheme(): Theme | null {
  return useSyncExternalStore(subscribe, current, () => null);
}

export function ThemeToggle({ withLabel }: { withLabel?: boolean }) {
  const theme = useTheme();
  const next: Theme = theme === 'dark' ? 'light' : 'dark';
  const label = `Switch to ${next} theme`;
  return (
    <button
      type="button"
      className={withLabel ? 'btn btn-ghost nav-btn' : 'btn btn-ghost btn-icon'}
      aria-label={label}
      title={label}
      onClick={() => {
        document.documentElement.dataset.theme = next;
        try {
          localStorage.setItem('labpal-theme', next);
        } catch {}
        window.dispatchEvent(new Event('labpal-theme'));
      }}
    >
      {theme === 'light' ? <IconMoon /> : <IconSun />}
      {withLabel ? <span>{theme === 'light' ? 'Dark theme' : 'Light theme'}</span> : null}
    </button>
  );
}
