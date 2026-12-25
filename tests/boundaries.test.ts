import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const walk = (dir: string): string[] =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    return d.isDirectory() ? walk(p) : /\.(ts|tsx|mjs|cjs|js)$/.test(d.name) ? [p] : [];
  });

/** Server modules that may load outside Next, with the reason. */
const NOT_SERVER_ONLY: Record<string, string> = {
  'src/server/db/schema.ts': 'drizzle-kit loads it to generate migrations',
};

describe('module boundaries', () => {
  it('every module under src/server imports server-only first, so a client import fails the build', () => {
    const missing = walk(path.resolve('src/server'))
      .map((f) => path.relative(process.cwd(), f).split(path.sep).join('/'))
      .filter((f) => !NOT_SERVER_ONLY[f])
      .filter((f) => !/^import 'server-only';\n/.test(fs.readFileSync(f, 'utf8').replace(/^(\/\/[^\n]*\n|\/\*[\s\S]*?\*\/\n)*/, '')));
    expect(missing).toEqual([]);
  });

  it('no NEXT_PUBLIC_ variables: nothing is inlined into the client bundle from the environment', () => {
    const files = [...walk(path.resolve('src')), 'next.config.ts', '.env.example', 'Dockerfile', 'docker-compose.yml', 'README.md'].filter((f) => fs.existsSync(f));
    const hits = files.filter((f) => fs.readFileSync(f, 'utf8').includes('NEXT_PUBLIC_'));
    expect(hits).toEqual([]);
  });
});

describe('secrets', () => {
  it('tokens, MACs and password hashes are never compared with == / !=', () => {
    const names = /(token|secret|hash|mac|password|signature)/i;
    const hits: string[] = [];
    for (const f of [...walk(path.resolve('src/server')), ...walk(path.resolve('src/app/api'))]) {
      fs.readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          // a === b / a !== b where either side names a secret (null/undefined/length checks are fine)
          for (const m of line.matchAll(/([\w.$\]\[']+)\s*[!=]==?\s*([\w.$\]\[']+)/g)) {
            const [, a, b] = m as unknown as [string, string, string];
            if (![a, b].some((x) => names.test(x))) continue;
            if ([a, b].some((x) => /^(null|undefined|''|0|true|false)$|\.length$|\.type$|\.source$|^typeof/.test(x))) continue;
            hits.push(`${path.relative(process.cwd(), f)}:${i + 1}: ${line.trim()}`);
          }
        });
    }
    expect(hits).toEqual([]);
  });
});

describe('build pins', () => {
  const nvmrc = fs.readFileSync('.nvmrc', 'utf8').trim();

  it('Docker builds on one exact Node release, pinned by digest, the same one CI tests', () => {
    const docker = fs.readFileSync('Dockerfile', 'utf8');
    const m = /^ARG NODE_IMAGE=node:(\d+\.\d+\.\d+)-bookworm-slim@sha256:[0-9a-f]{64}$/m.exec(docker);
    expect(m, 'ARG NODE_IMAGE=node:<x.y.z>-bookworm-slim@sha256:<digest>').not.toBeNull();
    expect(m![1]).toBe(nvmrc);
    const froms = docker.split('\n').filter((l) => l.startsWith('FROM '));
    for (const f of froms) expect(f, f).toMatch(/^FROM (\$\{NODE_IMAGE\}|base) AS \w+$/);
    expect(fs.readFileSync('.github/workflows/ci.yml', 'utf8')).toMatch(/node-version-file: \.nvmrc/);
  });
});

describe('container hardening', () => {
  const compose = fs.readFileSync('docker-compose.yml', 'utf8');
  const proxy = fs.readFileSync('deploy/socket-proxy.yml', 'utf8');
  /** The block of one service: from its "  name:" line to the next top-level service or section. */
  const service = (yml: string, name: string) => {
    const m = new RegExp(`^  ${name}:\\n((?:    .*\\n|\\n)*)`, 'm').exec(yml);
    if (!m) throw new Error(`no service ${name}`);
    return m[1]!;
  };

  it('LabPal runs with no capabilities, no privilege gain and a read-only root', () => {
    const s = service(compose, 'labpal');
    expect(s).toMatch(/^    cap_drop: \[ALL\]$/m);
    expect(s).not.toMatch(/cap_add/);
    expect(s).toMatch(/- no-new-privileges:true/);
    expect(s).toMatch(/^    read_only: true$/m);
    expect(s).toMatch(/^      - \/tmp$/m);
    expect(s).toMatch(/net\.ipv4\.ping_group_range: "0 2147483647"/); // ping without NET_RAW
    expect(s).not.toMatch(/privileged: true|network_mode: host|pid: host/);
  });

  it('docker compose up works with zero env vars and mounts host DMI/hostname/hwmon read-only', () => {
    expect(compose).not.toMatch(/\$\{TS_AUTHKEY:\?/);
    const s = service(compose, 'labpal');
    expect(s).toContain('/sys/class/dmi/id:/host/sys/class/dmi/id:ro');
    expect(s).toContain('/etc/hostname:/host/etc/hostname:ro');
    expect(s).toContain('/sys/class/hwmon:/host/sys/class/hwmon:ro');
    expect(s).toContain('/var/run/docker.sock:/var/run/docker.sock:ro');
  });

  it('the image drops root and pins its base; every third-party image is pinned by digest', () => {
    const docker = fs.readFileSync('Dockerfile', 'utf8');
    expect(docker).toMatch(/^USER labpal$/m);
    expect(docker).toContain('setcap -r /usr/bin/ping');
    expect(docker).toContain('install -m 0755 /usr/bin/ping');
    const images = [...`${compose}\n${proxy}`.matchAll(/^\s+image: (\S+)$/gm)].map((m) => m[1]!).filter((i) => !i.startsWith('labpal:'));
    expect(images.length).toBeGreaterThanOrEqual(2);
    for (const i of images) expect(i, i).toMatch(/^[\w./-]+:[\w.-]+@sha256:[0-9a-f]{64}$/);
  });

  it('socket proxy: LabPal loses the raw socket; the proxy is read-only, unpublished, mounted ro', () => {
    const l = service(proxy, 'labpal');
    expect(l).toMatch(/DOCKER_HOST: tcp:\/\/socket-proxy:2375/);
    expect(l).toMatch(/volumes: !reset/);
    expect(l).not.toMatch(/docker\.sock/);
    const p = service(proxy, 'socket-proxy');
    expect(p).not.toMatch(/^    ports:/m);
    expect(p).toMatch(/docker\.sock:\/var\/run\/docker\.sock:ro/);
    for (const k of ['POST', 'EXEC', 'ALLOW_START', 'ALLOW_STOP', 'ALLOW_RESTARTS', 'IMAGES', 'VOLUMES']) expect(p, k).toMatch(new RegExp(`^      ${k}: 0$`, 'm'));
    expect(p).toMatch(/- no-new-privileges:true/);
  });
});
