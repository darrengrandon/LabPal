import type { NextConfig } from 'next';
import { API_CSP, SECURITY_HEADERS } from './src/lib/csp';

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  devIndicators: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
  serverExternalPackages: ['better-sqlite3', 'dockerode', 'docker-modem', 'ssh2', 'cpu-features', 'systeminformation'],
  outputFileTracingIncludes: { '/*': ['./drizzle/**/*'] },
  // File tracing turns runtime paths it cannot scope into globs over the project and ships the
  // matches (sources, local databases, untracked files). Such paths carry `turbopackIgnore` at
  // the source, which also covers the instrumentation trace; Turbopack applies these excludes to
  // routes only, as a backstop so local data never ships. e2e/build.spec.ts checks the output.
  outputFileTracingExcludes: { '**': ['./src/**/*', './data/**/*', './test-results/**/*'] },
  async headers() {
    // The file route sets its own (it frames PDFs same-origin and sandboxes user files).
    return [
      { source: '/((?!api/files/raw).*)', headers: [...SECURITY_HEADERS] },
      { source: '/api/((?!files/raw).*)', headers: [{ key: 'Content-Security-Policy', value: API_CSP }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache' }, { key: 'Service-Worker-Allowed', value: '/' }] },
    ];
  },
};

export default nextConfig;
