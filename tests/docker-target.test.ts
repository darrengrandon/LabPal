import { describe, expect, it } from 'vitest';
import { dockerTarget } from '@/server/docker/target';

describe('dockerTarget', () => {
  it('defaults to the local socket, or DOCKER_SOCKET', () => {
    expect(dockerTarget({})).toEqual({ socketPath: '/var/run/docker.sock' });
    expect(dockerTarget({ DOCKER_SOCKET: '/run/user/1000/docker.sock' })).toEqual({ socketPath: '/run/user/1000/docker.sock' });
  });
  it('DOCKER_HOST wins: tcp (socket proxy) and unix', () => {
    expect(dockerTarget({ DOCKER_HOST: 'tcp://socket-proxy:2375', DOCKER_SOCKET: '/x' })).toEqual({ protocol: 'http', host: 'socket-proxy', port: 2375 });
    expect(dockerTarget({ DOCKER_HOST: 'tcp://10.0.0.2' })).toEqual({ protocol: 'http', host: '10.0.0.2', port: 2375 });
    expect(dockerTarget({ DOCKER_HOST: 'unix:///var/run/docker.sock' })).toEqual({ socketPath: '/var/run/docker.sock' });
  });
  it('refuses what it cannot use safely', () => {
    expect(() => dockerTarget({ DOCKER_HOST: 'ssh://user@host' })).toThrow(/tcp:\/\/ or unix:\/\//);
    expect(() => dockerTarget({ DOCKER_HOST: 'tcp://host:99999' })).toThrow();
    expect(() => dockerTarget({ DOCKER_HOST: 'unix://' })).toThrow();
  });
});
