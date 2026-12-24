'use client';
import { Component, useSyncExternalStore, type ReactNode } from 'react';
import type * as THREE from 'three';

export class SceneBoundary extends Component<{ onError: () => void; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    this.props.onError();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

let glCache: boolean | null = null;
function webglAvailable() {
  if (glCache === null) {
    try {
      const c = document.createElement('canvas');
      glCache = !!(c.getContext('webgl2') || c.getContext('webgl'));
    } catch {
      glCache = false;
    }
  }
  return glCache;
}

const noop = () => () => {};
export function useWebglAvailable(): boolean {
  return useSyncExternalStore(noop, webglAvailable, () => true);
}

const MODE_KEY = 'labpal-rack-mode';
function subscribeMode(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(MODE_KEY, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(MODE_KEY, cb);
  };
}
function savedMode(): '3d' | '2d' {
  try {
    return localStorage.getItem(MODE_KEY) === '2d' ? '2d' : '3d';
  } catch {
    return '3d';
  }
}
export function useRackMode(): '3d' | '2d' {
  return useSyncExternalStore(subscribeMode, savedMode, () => '3d' as const);
}
export function setRackMode(m: '3d' | '2d') {
  try {
    localStorage.setItem(MODE_KEY, m);
  } catch {}
  window.dispatchEvent(new Event(MODE_KEY));
}

const STUDIO_KEY = 'labpal-inspector-studio';
function subscribeStudio(cb: () => void) {
  window.addEventListener('storage', cb);
  window.addEventListener(STUDIO_KEY, cb);
  return () => {
    window.removeEventListener('storage', cb);
    window.removeEventListener(STUDIO_KEY, cb);
  };
}
function savedStudio() {
  try {
    return localStorage.getItem(STUDIO_KEY) === '1';
  } catch {
    return false;
  }
}
export function useStudioBackdrop(): boolean {
  return useSyncExternalStore(subscribeStudio, savedStudio, () => false);
}
export function setStudioBackdrop(on: boolean) {
  try {
    localStorage.setItem(STUDIO_KEY, on ? '1' : '0');
  } catch {}
  window.dispatchEvent(new Event(STUDIO_KEY));
}

/**
 * Shared WebGL context-loss/restore listener for R3F canvases.
 * Prevents default teardown, suppresses unmount `forceContextLoss` warnings, and notifies caller only while mounted.
 */
export function bindWebglContextLoss(gl: THREE.WebGLRenderer, isMounted: () => boolean, onError: () => void): () => void {
  const canvas = gl.domElement;
  const onLost = (e: Event) => {
    e.preventDefault();
    gl.forceContextLoss = () => undefined;
    if (isMounted()) onError();
  };
  const onRestored = () => {
    gl.resetState?.();
  };
  canvas.addEventListener('webglcontextlost', onLost);
  canvas.addEventListener('webglcontextrestored', onRestored);
  return () => {
    canvas.removeEventListener('webglcontextlost', onLost);
    canvas.removeEventListener('webglcontextrestored', onRestored);
  };
}
