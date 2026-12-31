// Build independent source archives. Read everything (even versions) from the same commit.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const [out, ref = 'HEAD', ...selected] = process.argv.slice(2);
if (!out || (ref !== 'HEAD' && !/^[0-9a-f]{40}$/.test(ref))) {
  throw new Error('Usage: node scripts/releases.mjs NEW_DIRECTORY [HEAD|FULL_COMMIT] [PLUGIN_FOLDER ...]');
}

function git(...args) {
  return execFileSync('git', [
    '--no-replace-objects', '-c', 'tar.umask=0022', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: new URL('../', import.meta.url), maxBuffer: 32 * 1024 * 1024 });
}

const commit = git('rev-parse', '--verify', `${ref}^{commit}`).toString().trim();
if (ref !== 'HEAD' && ref !== commit) throw new Error('Pin a commit, not a tag object');
const folders = git('ls-tree', '-d', '--name-only', '-z', `${commit}:plugins`)
  .toString().split('\0').filter(Boolean);
const slugs = selected.length ? selected.toSorted() : folders;
if (!slugs.length || new Set(slugs).size !== slugs.length) throw new Error('Empty or duplicate plugin selection');

// A full source distribution, not a checkout of arbitrary files. Fail on new asset types
// so a maintainer reviews what gets distributed instead of silently losing runtime files.
const configFiles = new Set([
  '.gitignore', 'biome.json', 'package.json', 'package-lock.json', 'plugin.json', 'tsconfig.json',
]);
const sourceFile = /^(?:(?:test|docs)\/)?[a-zA-Z0-9][a-zA-Z0-9.-]*\.(?:tsx?|css|mjs|md)$/;
function checkSources(path) {
  const entries = git('ls-tree', '-rz', commit, '--', 'LICENSE', path).toString().split('\0').filter(Boolean);
  const files = new Set();
  for (const entry of entries) {
    const [header, file, extra] = entry.split('\t');
    if (!/^100(644|755) blob /.test(header) || extra !== undefined) {
      throw new Error(`Not a regular source file: ${file}`);
    }
    const relative = file.slice(path.length + 1);
    if (file !== 'LICENSE' && !configFiles.has(relative) &&
        (!sourceFile.test(relative) || relative.includes('.local.'))) {
      throw new Error(`Unexpected source file: ${file}`);
    }
    files.add(file);
  }
  for (const file of ['LICENSE', `${path}/plugin.json`, `${path}/package.json`, `${path}/plugin.ts`, `${path}/README.md`]) {
    if (!files.has(file)) throw new Error(`Missing source file: ${file}`);
  }
}

const names = new Set();
const plugins = slugs.map((slug) => {
  if (!/^[a-z][a-z0-9-]*$/.test(slug) || !folders.includes(slug)) throw new Error(`Unknown plugin: ${slug}`);
  const path = `plugins/${slug}`;
  checkSources(path);
  const { name, version, title, description, requires = [] } = JSON.parse(git('show', `${commit}:${path}/plugin.json`));
  const pkg = JSON.parse(git('show', `${commit}:${path}/package.json`));
  const piRoam = pkg.peerDependencies?.['@earendil-works/pi-roam'];
  const node = pkg.engines?.node;
  if (![name, version, title, description, piRoam, node].every((s) => typeof s === 'string' && s.trim()) ||
      names.has(name) || !Array.isArray(requires) || version !== pkg.version ||
      !/^\d+\.\d+\.\d+(?:[-+][a-zA-Z0-9.+-]+)?$/.test(version)) {
    throw new Error(`Check ${path} manifest, unique name and matching package version`);
  }
  names.add(name);
  const archive = `${slug}-${version}-${commit}.tar.gz`;
  return { slug, name, version, title, description, requires, piRoam, node, path, archive };
});

mkdirSync(out); // Never overwrite an earlier build or mix files from two selections.
const checksums = [];
function emit(file, data) {
  const sha256 = createHash('sha256').update(data).digest('hex');
  writeFileSync(join(out, file), data, { flag: 'wx' });
  checksums.push(`${sha256}  ${file}\n`);
  return sha256;
}

const catalog = plugins.map((plugin) => {
  const tar = git('archive', '--format=tar', commit, '--', 'LICENSE', plugin.path);
  const sha256 = emit(plugin.archive, gzipSync(tar, { level: 9 }));
  return { ...plugin, sha256 };
});
emit('catalog.json', `${JSON.stringify({ schemaVersion: 1, commit, plugins: catalog }, null, 2)}\n`);
writeFileSync(join(out, 'SHA256SUMS'), checksums.join(''), { flag: 'wx' });
