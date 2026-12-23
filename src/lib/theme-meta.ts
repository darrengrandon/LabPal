/**
 * Colours for places CSS variables cannot reach (<meta name="theme-color">, the PWA manifest).
 * They mirror tokens in src/app/globals.css; tests/tokens.test.ts fails if they drift.
 */
export const THEME_META = {
  darkSurface: '#181b1a', // dark --surface
  lightSurface: '#fafaf8', // light --surface
  darkBg: '#121413', // dark --bg
} as const;
