import 'server-only';

const root = globalThis as typeof globalThis & { __labpal?: Record<string, unknown> };

/**
 * Process-wide state, shared between Next's separately bundled entry points (instrumentation and
 * route handlers each get their own copy of a module, so module-level variables would exist once
 * per bundle). `init` runs once per process for each key; keys are per module.
 */
export function shared<T extends object>(key: string, init: () => T): T {
  const all = (root.__labpal ??= {});
  return (all[key] ??= init()) as T;
}
