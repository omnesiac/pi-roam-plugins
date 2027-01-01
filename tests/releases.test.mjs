import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import test from 'node:test';

const git = (...args) => execFileSync('git', args);
const commit = git('rev-parse', 'HEAD').toString().trim();
const build = (...args) => execFileSync(process.execPath, ['scripts/releases.mjs', ...args], { stdio: 'pipe' });
const json = (file) => JSON.parse(readFileSync(file));
const digest = (file) => createHash('sha256').update(readFileSync(file)).digest('hex');

function sandbox(t) {
  const root = mkdtempSync('.release test-');
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}

test('archives match the committed plugin sources, with independent metadata and checksums', (t) => {
  const root = sandbox(t);
  const out = join(root, 'all');
  build(out);
  const catalog = json(join(out, 'catalog.json'));
  assert.equal(catalog.schemaVersion, 1);
  assert.equal(catalog.commit, commit);
  const slugs = git('ls-tree', '-d', '--name-only', `${commit}:plugins`).toString().trim().split('\n');
  assert.deepEqual(catalog.plugins.map((p) => p.slug), slugs);
  assert.ok(slugs.includes('subscription-usage'));
  const sums = [];
  for (const plugin of catalog.plugins) {
    const { slug, name, version, archive, path, piRoam, node, sha256, ...details } = plugin;
    assert.equal(path, `plugins/${slug}`);
    assert.equal(archive, `${slug}-${version}-${commit}.tar.gz`);
    const file = join(out, archive);
    assert.equal(sha256, digest(file));
    sums.push(`${sha256}  ${archive}`);

    // Each archive extracts independently; compare all bytes, not just the manifest.
    const expected = git('ls-tree', '-r', '--name-only', commit, '--', 'LICENSE', path)
      .toString().trim().split('\n');
    const files = execFileSync('tar', ['-tzf', file]).toString().trim().split('\n');
    assert.deepEqual(files.filter((p) => !p.endsWith('/')), expected);
    const dst = join(root, slug);
    mkdirSync(dst);
    execFileSync('tar', ['-xzf', file, '-C', dst]);
    assert.deepEqual(readdirSync(join(dst, 'plugins')), [slug]);
    for (const source of expected) {
      assert.deepEqual(readFileSync(join(dst, source)), git('show', `${commit}:${source}`));
    }
    const manifest = json(join(dst, path, 'plugin.json'));
    const pkg = json(join(dst, path, 'package.json'));
    assert.equal(name, manifest.name);
    assert.equal(version, manifest.version);
    assert.equal(version, pkg.version);
    assert.equal(piRoam, pkg.peerDependencies['@earendil-works/pi-roam']);
    assert.equal(node, pkg.engines.node);
    assert.deepEqual(details, {
      title: manifest.title, description: manifest.description, requires: manifest.requires ?? [],
    });
    // A selective build at the full pin must produce an identical artifact.
    const single = join(dst, 'single');
    build(single, commit, slug);
    assert.deepEqual(readdirSync(single).sort(), ['SHA256SUMS', 'catalog.json', archive].sort());
    assert.deepEqual(json(join(single, 'catalog.json')).plugins, [plugin]);
    assert.equal(digest(join(single, archive)), sha256);
  }
  sums.push(`${digest(join(out, 'catalog.json'))}  catalog.json`);
  assert.equal(readFileSync(join(out, 'SHA256SUMS'), 'utf8'), `${sums.join('\n')}\n`);
});

test('reject invalid pins, unknown or duplicate folders, and output reuse', (t) => {
  const root = sandbox(t);
  const out = join(root, 'bad');
  assert.throws(() => build(out, 'main'), /Usage:/);
  assert.throws(() => build(out, commit, '../voice'), /Unknown plugin/);
  assert.throws(() => build(out, commit, 'not-a-plugin'), /Unknown plugin/);
  assert.throws(() => build(out, commit, 'voice', 'voice'), /duplicate plugin/);
  assert.deepEqual(readdirSync(root), []);
  assert.throws(() => build(root, commit, 'voice'), /EEXIST/);
});
