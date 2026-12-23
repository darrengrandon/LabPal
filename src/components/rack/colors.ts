'use client';
import { useEffect, useState } from 'react';

const KEYS = ['scene-bg', 'scene-floor', 'scene-grid', 'scene-chassis', 'scene-chassis-light', 'scene-bezel', 'scene-slot', 'scene-rail', 'scene-select', 'scene-heat', 'scene-led-off', 'up', 'degraded', 'down', 'maint'] as const;
export type SceneColors = Record<(typeof KEYS)[number], string>;

/** Scene colors come from the CSS tokens in globals.css (single source), re-read on theme change. */
export function readSceneColors(): SceneColors {
  const cs = getComputedStyle(document.documentElement);
  return Object.fromEntries(KEYS.map((k) => [k, cs.getPropertyValue(`--${k}`).trim() || '#808080'])) as SceneColors;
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
