import 'server-only';

export type DockerTarget = { socketPath: string } | { protocol: 'http'; host: string; port: number };

/**
 * Where the Docker API is. `DOCKER_HOST` (tcp:// for a socket proxy, or unix://) wins over
 * `DOCKER_SOCKET`; the default is the local socket. Plain tcp is meant for a proxy on the same
 * compose network only: the Docker API has no authentication of its own.
 */
export function dockerTarget(e: Record<string, string | undefined>): DockerTarget {
  const h = e.DOCKER_HOST?.trim();
  if (!h) return { socketPath: e.DOCKER_SOCKET || '/var/run/docker.sock' };
  if (h.startsWith('unix://')) {
    const p = h.slice('unix://'.length);
    if (!p.startsWith('/')) throw new Error('DOCKER_HOST unix:// needs an absolute socket path');
    return { socketPath: p };
  }
  if (h.startsWith('tcp://')) {
    const u = new URL(`http://${h.slice('tcp://'.length)}`);
    const port = u.port ? Number(u.port) : 2375;
    if (!u.hostname || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('DOCKER_HOST should look like tcp://socket-proxy:2375');
    return { protocol: 'http', host: u.hostname, port };
  }
  throw new Error('DOCKER_HOST must be tcp:// or unix://');
}
