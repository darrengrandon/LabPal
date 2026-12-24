'use client';
import { useEffect, useState } from 'react';
import { MAT_TOKENS, type Mat } from '@/lib/hardware/shapes';

export const matToken = (m: Mat) => MAT_TOKENS[m];
const HW_KEYS = Object.values(MAT_TOKENS);

const KEYS = ['scene-bg', 'scene-floor', 'scene-grid', 'scene-chassis', 'scene-chassis-light', 'scene-bezel', 'scene-slot', 'scene-rail', 'scene-select', 'scene-heat', 'scene-led-off', 'scene-light-key', 'scene-light-rim', 'scene-light-sky', 'scene-studio-bg', 'scene-studio-floor', 'scene-shadow', 'up', 'degraded', 'down', 'maint', ...HW_KEYS] as const;
export type SceneColors = Record<(typeof KEYS)[number], string>;

/**
 * Scene colors come from the CSS tokens in globals.css (single source), re-read on theme change.
 * Returns null until every token resolves (stylesheet not applied yet): the 3D view waits.
 */
export function readSceneColors(): SceneColors | null {
  const cs = getComputedStyle(document.documentElement);
  const entries = KEYS.map((k) => [k, cs.getPropertyValue(`--${k}`).trim()] as const);
  return entries.every(([, v]) => v) ? (Object.fromEntries(entries) as SceneColors) : null;
}

export function useSceneColors(): SceneColors | null {
  const [c, setC] = useState<SceneColors | null>(null);
  useEffect(() => {
    const update = () => setC(readSceneColors());
    update();
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    window.addEventListener('labpal-theme', update);
    mq.addEventListener('change', update);
    return () => {
      window.removeEventListener('labpal-theme', update);
      mq.removeEventListener('change', update);
    };
  }, []);
  return c;
}
