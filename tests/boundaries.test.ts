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
