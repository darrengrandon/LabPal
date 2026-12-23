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
  async headers() {
    // The file route sets its own (it frames PDFs same-origin and sandboxes user files).
    return [
      { source: '/((?!api/files/raw).*)', headers: [...SECURITY_HEADERS] },
      { source: '/api/((?!files/raw).*)', headers: [{ key: 'Content-Security-Policy', value: API_CSP }] },
    ];
  },
};

export default nextConfig;
