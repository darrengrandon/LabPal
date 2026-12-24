import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

// The installer runs for real, without root: --destdir stages into a temp folder from a minimal
// fake checkout (--skip-build), so no build, systemd or user accounts are involved.
const repo = path.resolve(__dirname, '..');
const linux = process.platform === 'linux';
const read = (p: string) => fs.readFileSync(p, 'utf8');

describe.runIf(linux)('install.sh', () => {
  let src: string;
  let dest: string;
  const run = (...args: string[]) => spawnSync('bash', [path.join(src, 'install.sh'), ...args], { encoding: 'utf8', env: { ...process.env, SUDO_USER: '' } });

  beforeAll(() => {
    src = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-inst-src-'));
    dest = fs.mkdtempSync(path.join(os.tmpdir(), 'labpal-inst-dest-'));
    fs.copyFileSync(path.join(repo, 'install.sh'), path.join(src, 'install.sh'));
    for (const f of ['package.json', 'pnpm-lock.yaml']) fs.writeFileSync(path.join(src, f), '{}');
    fs.mkdirSync(path.join(src, 'drizzle/meta'), { recursive: true });
    fs.writeFileSync(path.join(src, 'drizzle/0000_x.sql'), '-- migration');
    fs.mkdirSync(path.join(src, 'scripts'));
    fs.copyFileSync(path.join(repo, 'scripts/peer.mjs'), path.join(src, 'scripts/peer.mjs'));
    fs.mkdirSync(path.join(src, 'deploy'));
    fs.copyFileSync(path.join(repo, 'deploy/labpal.service'), path.join(src, 'deploy/labpal.service'));
    fs.mkdirSync(path.join(src, '.next/standalone/data'), { recursive: true });
    fs.writeFileSync(path.join(src, '.next/standalone/server.js'), '// v1');
    fs.writeFileSync(path.join(src, '.next/standalone/data/labpal.db'), 'build machine data');
    fs.writeFileSync(path.join(src, '.next/standalone/.env'), 'SECRET=1');
    fs.mkdirSync(path.join(src, '.next/static/chunks'), { recursive: true });
    fs.writeFileSync(path.join(src, '.next/static/chunks/a.js'), '//');
    fs.mkdirSync(path.join(src, 'public/fonts'), { recursive: true });
    fs.writeFileSync(path.join(src, 'public/fonts/x.woff2'), '');
  });
  afterAll(() => {
    fs.rmSync(src, { recursive: true, force: true });
    fs.rmSync(dest, { recursive: true, force: true });
  });

  it('is valid bash, and documents every option', () => {
    execFileSync('bash', ['-n', path.join(repo, 'install.sh')]);
    const help = run('--help');
    expect(help.status).toBe(0);
    for (const o of ['--port', '--storage', '--docker', '--prefix', '--no-service', '--skip-build', '--destdir', '--uninstall', '--purge']) expect(help.stdout).toContain(o);
  });

  it('refuses bad options before touching anything', () => {
    const bad: [string[], RegExp][] = [
      [['--bogus'], /unknown option: --bogus/],
      [['--port', '70000'], /1-65535/],
      [['--port', '30a'], /must be a number/],
      [['--prefix', 'opt/labpal'], /absolute path/],
      [['--prefix', '/'], /whole system/],
      [['--storage', '/srv/my files'], /may only use/],
      [['--storage', '/srv/$(id)'], /may only use/],
      [['--purge'], /only goes with --uninstall/],
    ];
    for (const [args, msg] of bad) {
      const r = run('--destdir', dest, ...args);
      expect(r.status, args.join(' ')).toBe(1);
      expect(r.stderr).toMatch(msg);
    }
    expect(fs.readdirSync(dest)).toEqual([]);
    // Without --destdir it needs root (the test does not run as root).
    if (process.getuid?.() !== 0) expect(run('--skip-build').stderr).toMatch(/run it with sudo/);
  });

  it('stages the server, settings and unit; never ships build-machine data or secrets', () => {
    const r = run('--destdir', dest, '--skip-build', '--port', '3100', '--storage', '/srv/labpal-files', '--docker');
    expect(r.stderr).toBe('');
    expect(r.status).toBe(0);
    const opt = path.join(dest, 'opt/labpal');
    for (const f of ['server.js', 'peer.mjs', '.next/static/chunks/a.js', 'public/fonts/x.woff2', 'drizzle/0000_x.sql']) expect(fs.existsSync(path.join(opt, f)), f).toBe(true);
    expect(fs.existsSync(path.join(opt, 'data'))).toBe(false);
    expect(fs.existsSync(path.join(opt, '.env'))).toBe(false);
    expect(fs.readdirSync(path.join(dest, 'opt')).filter((n) => n.includes('.new.'))).toEqual([]);

    const env = read(path.join(dest, 'etc/labpal/labpal.env'));
    expect(env).toMatch(/^PORT=3100$/m);
    expect(env).toMatch(/^DATA_DIR=\/var\/lib\/labpal$/m);
    expect(env).toMatch(/^STORAGE_ROOT=\/srv\/labpal-files$/m);
    expect(fs.statSync(path.join(dest, 'etc/labpal/labpal.env')).mode & 0o777).toBe(0o640);
    expect(fs.statSync(path.join(dest, 'var/lib/labpal')).mode & 0o777).toBe(0o750);

    const unit = read(path.join(dest, 'etc/systemd/system/labpal.service'));
    expect(unit).toMatch(/^WorkingDirectory=\/opt\/labpal$/m);
    expect(unit).toContain(`ExecStart=${execFileSync('bash', ['-c', 'command -v node'], { encoding: 'utf8' }).trim()} --import ./peer.mjs server.js`);
    expect(unit).toMatch(/^User=labpal$/m);
    const dropin = read(path.join(dest, 'etc/systemd/system/labpal.service.d/10-install.conf'));
    expect(dropin).toContain('ReadWritePaths=/srv/labpal-files');
    expect(dropin).toContain('SupplementaryGroups=docker');
  });

  it('upgrades in place: keeps settings and the drop-in, changes only what is asked, keeps the previous version', () => {
    fs.appendFileSync(path.join(dest, 'etc/labpal/labpal.env'), 'DOCKER_HOST=tcp://127.0.0.1:2375\n');
    fs.writeFileSync(path.join(src, '.next/standalone/server.js'), '// v2');
    const r = run('--destdir', dest, '--skip-build', '--port', '3200');
    expect(r.status).toBe(0);
    expect(r.stdout).toContain('Kept /etc/labpal/labpal.env');
    const env = read(path.join(dest, 'etc/labpal/labpal.env'));
    expect(env).toMatch(/^PORT=3200$/m);
    expect(env).not.toMatch(/^PORT=3100$/m);
    expect(env).toContain('DOCKER_HOST=tcp://127.0.0.1:2375');
    expect(read(path.join(dest, 'opt/labpal/server.js'))).toBe('// v2');
    expect(read(path.join(dest, 'opt/labpal.previous/server.js'))).toBe('// v1');
    const dropin = read(path.join(dest, 'etc/systemd/system/labpal.service.d/10-install.conf'));
    expect(dropin).toContain('ReadWritePaths=/srv/labpal-files');
    expect(dropin).toContain('SupplementaryGroups=docker');
  });

  it('uninstall keeps data and settings; purge removes them', () => {
    fs.writeFileSync(path.join(dest, 'var/lib/labpal/labpal.db'), 'monitors');
    expect(run('--destdir', dest, '--uninstall').status).toBe(0);
    expect(fs.existsSync(path.join(dest, 'opt/labpal'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'opt/labpal.previous'))).toBe(false);
    expect(read(path.join(dest, 'var/lib/labpal/labpal.db'))).toBe('monitors');
    expect(fs.existsSync(path.join(dest, 'etc/labpal/labpal.env'))).toBe(true);
    expect(run('--destdir', dest, '--uninstall', '--purge').status).toBe(0);
    expect(fs.existsSync(path.join(dest, 'var/lib/labpal'))).toBe(false);
    expect(fs.existsSync(path.join(dest, 'etc/labpal'))).toBe(false);
  });
});

describe('labpal.service', () => {
  const unit = read(path.join(repo, 'deploy/labpal.service'));
  it('runs unprivileged and hardened, with no Linux capabilities (ping uses ICMP sockets)', () => {
    for (const line of ['User=labpal', 'NoNewPrivileges=true', 'ProtectSystem=strict', 'PrivateTmp=true', 'StateDirectory=labpal', 'CapabilityBoundingSet=', 'AmbientCapabilities=', 'EnvironmentFile=-/etc/labpal/labpal.env', 'Restart=on-failure']) expect(unit).toMatch(new RegExp(`^${line}$`, 'm'));
    expect(unit).not.toMatch(/^SupplementaryGroups=/m); // Docker access is opt-in (install.sh --docker)
    expect(unit).not.toMatch(/^MemoryDenyWriteExecute=/m); // breaks V8's JIT
    expect(unit).toMatch(/^ExecStart=\/usr\/bin\/env node --import \.\/peer\.mjs server\.js$/m);
  });
  it.runIf(linux && spawnSync('systemd-analyze', ['--version']).status === 0)('passes systemd-analyze verify', () => {
    const r = spawnSync('systemd-analyze', ['verify', path.join(repo, 'deploy/labpal.service')], { encoding: 'utf8' });
    // verify also reports unrelated units installed on the machine; only this one matters.
    expect(`${r.stdout}${r.stderr}`.split('\n').filter((l) => l.includes('labpal.service'))).toEqual([]);
  });
});
