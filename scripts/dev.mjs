// A local dev Pi per physical checkout. Never fall back to the caller's Pi.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  lstatSync, mkdirSync, readdirSync, readFileSync, readlinkSync, realpathSync,
  symlinkSync, writeFileSync,
} from 'node:fs';
import { dirname, isAbsolute, join, resolve } from 'node:path';

const repo = realpathSync(resolve(import.meta.dirname, '..'));
const id = createHash('sha256').update(repo).digest('hex').slice(0, 16);
const ids = new Map([
  ['commit-viewer', 'jsonp.commits'],
  ['subscription-usage', 'jsonp.subscription-usage'],
  ['voice', 'jsonp.voice'],
]);
const plugins = [...ids.keys()];
const host = '127.0.0.1';
const stat = path => lstatSync(path, { throwIfNoEntry: false });

class Refusal extends Error {}
function requireSafe(ok, message = 'Unsafe development directory or link; refusing to continue.') {
  if (!ok) throw new Refusal(message);
}

function privateDirectory(path) {
  const st = stat(path);
  requireSafe(st?.isDirectory() && st.uid === process.getuid() && (st.mode & 0o777) === 0o700);
}

function prepare(root, home, dir, action) {
  const marker = join(root, 'checkout');
  const links = join(dir, 'plugins');
  const folders = [home, dir, links, join(home, 'tmp'), join(home, 'run')];
  if (!stat(root)) {
    if (action !== 'start') {
      requireSafe(action !== 'apply' && action !== 'login', 'Start the dev Pi first.');
      console.log('Dev Pi: stopped.');
      return false;
    }
    mkdirSync(root);
    for (const folder of folders) mkdirSync(folder);
    for (const name of plugins) symlinkSync(join(repo, 'plugins', name), join(links, name));
    writeFileSync(marker, repo, { flag: 'wx' });
  }
  privateDirectory(root);
  for (const folder of folders) privateDirectory(folder);
  requireSafe(stat(marker)?.isFile() && readFileSync(marker, 'utf8') === repo);

  // Reject redirected sockets, config, logs and XDG paths, not just a linked --dir.
  function checkTree(folder) {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) requireSafe(folder === links && plugins.includes(entry.name));
      if (entry.isDirectory()) checkTree(join(folder, entry.name));
    }
  }
  checkTree(root);
  requireSafe(readdirSync(links).length === plugins.length);
  for (const name of plugins) {
    const source = join(repo, 'plugins', name);
    const link = join(links, name);
    requireSafe(stat(link)?.isSymbolicLink() && readlinkSync(link) === source);
    if (action === 'start' || action === 'apply') {
      requireSafe(stat(join(repo, 'plugins'))?.isDirectory() && stat(source)?.isDirectory());
      requireSafe(stat(join(source, 'plugin.json'))?.isFile());
    }
  }
  return true;
}

function main(action, ...extra) {
  requireSafe(['start', 'apply', 'status', 'stop', 'login'].includes(action) && !extra.length,
    'Usage: node scripts/dev.mjs start|apply|status|stop|login');
  requireSafe(isAbsolute(process.env.HOME ?? ''), 'Expected an absolute HOME.');
  const root = join(realpathSync(process.env.HOME), `.pi-roam-dev-${id}`);
  requireSafe(!root.startsWith(`${repo}/`), 'Dev state must be outside this checkout.');
  const home = join(root, 'home');
  const dir = join(root, 'pi');
  process.umask(0o077);
  if (!prepare(root, home, dir, action)) return;

  const cli = process.env.PATH?.split(':').filter(isAbsolute).map(p => join(p, 'pi-roam')).find(p => stat(p));
  requireSafe(cli, 'Install Pi Roam on PATH first.');
  const env = {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin`,
    HOME: home, TMPDIR: join(home, 'tmp'), XDG_RUNTIME_DIR: join(home, 'run'),
    XDG_CONFIG_HOME: join(home, 'config'), XDG_DATA_HOME: join(home, 'data'),
    XDG_CACHE_HOME: join(home, 'cache'), XDG_STATE_HOME: join(home, 'state'),
  };
  function run(command, ...args) {
    const prefix = command === 'plugin list' ? ['plugin', 'list'] : [command];
    // start prints an owner sign-in link. Never relay even stderr or thrown CLI output.
    const { status, stdout } = spawnSync(cli, [...prefix, '--dir', dir, ...args], {
      cwd: home, env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    });
    const stopped = command === 'status' && status === 1 && stdout?.startsWith('not running\n');
    requireSafe(status === 0 || stopped, `Dev Pi ${command} failed. Inspect the private dev log.`);
    return stdout;
  }

  const paths = JSON.parse(run('paths', '--json'));
  requireSafe(paths.data === dir && paths.config === dir && paths.state === dir &&
    paths.cache === join(dir, 'cache') && paths.plugins?.length === 1 &&
    paths.plugins[0] === join(dir, 'plugins'), 'Pi Roam did not confirm the isolated --dir.');
  function status() {
    const report = run('status');
    requireSafe(report.match(/^\s*data directory +(.+)$/m)?.[1] === dir, 'Unexpected Pi data directory.');
    if (report.startsWith('not running\n')) return null;
    const port = Number(report.match(/^\s*port +(\d+)$/m)?.[1]);
    requireSafe(report.startsWith('running\n') && report.match(/^\s*listens on +(.+)$/m)?.[1] === host &&
      port > 0 && port <= 65535, 'Expected a running loopback-only dev Pi.');
    return port;
  }

  console.log(`Dev Pi directory: ${dir}`);
  let port = status();
  if (action === 'start' && process.env.PI_ROAM_DEV_SYSTEMD === '1') {
    // A systemd Type=forking service must own the supervisor it starts.
    requireSafe(!port, 'Stop the manually started dev Pi before enabling the service.');
  }
  if (action === 'start' && !port) {
    run('start', '--host', host, '--port', '0');
    port = status();
    requireSafe(port, 'Dev Pi did not start.');
  } else if (action === 'stop' && port) {
    run('stop', '--wait', '60');
    requireSafe(!status(), 'Dev Pi did not stop.');
    port = null;
  } else if (action === 'apply') {
    requireSafe(port, 'Start the dev Pi first.');
    run('apply');
    const list = JSON.parse(run('plugin list', '--json')).plugins;
    for (const [folder, name] of ids) {
      const rows = list.filter(p => p.name === name);
      requireSafe(rows.length === 1 && rows[0].origin === 'yours' &&
        rows[0].state === 'loaded' && rows[0].needs?.length === 0,
        `Check ${folder} on the development Pi's Plugins page; not loaded cleanly.`);
    }
    console.log('Applied dev plugins; all three loaded.');
  } else if (action === 'login') {
    requireSafe(port, 'Start the dev Pi first.');
    requireSafe(process.stdin.isTTY && process.stdout.isTTY && process.stderr.isTTY,
      'Use a private interactive terminal for Radius sign-in.');
    // Only the owner at a terminal should see the device code. Never capture it.
    const result = spawnSync(cli, ['login', '--radius', '--dir', dir, '--host', host, '--port', String(port)], {
      cwd: home, env, stdio: 'inherit',
    });
    requireSafe(result.status === 0, 'Development Radius sign-in failed.');
  }
  console.log(port ? `Dev Pi: http://${host}:${port}` : 'Dev Pi: stopped.');
}

try {
  main(...process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Refusal ? error.message : 'Cannot verify the development Pi. Check paths and permissions.');
  process.exitCode = 1;
}
