/**
 * Colours for places CSS variables cannot reach (<meta name="theme-color">, the PWA manifest,
 * SVG badges embedded on other sites).
 * They mirror tokens in src/app/globals.css; tests/tokens.test.ts fails if they drift.
 */
export const THEME_META = {
  darkSurface: '#181b1a', // dark --surface
  lightSurface: '#fafaf8', // light --surface
  darkBg: '#121413', // dark --bg
} as const;

/** Uptime badges: the light theme's status tokens (readable on white READMEs) and its text. */
export const BADGE_COLORS = {
  up: '#23703f', // light --up
  degraded: '#855a0c', // light --degraded
  down: '#b0322a', // light --down
  maintenance: '#42617a', // light --maint
  none: '#575d59', // light --text-muted
  label: '#1a1c1b', // light --text
  text: '#fafaf8', // light --surface
} as const;
