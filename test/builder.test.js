import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

const { builderConfig, builderCommands, repoSlug } = await import('../src/builder.js');
const { normalize, buildSite } = await import('../src/build.js');
const { PLUGINS } = await import('../src/plugins.js');

const OWNER = 'a'.repeat(64);
const okFetch = () => async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' });

test('builder is a plugin, on by default', () => {
  assert.ok(PLUGINS.includes('builder'));
  assert.ok(normalize({ name: 'comp.os' }).plugins.has('builder'));
});

test('repo names fit what c0mpute git accepts', () => {
  assert.equal(repoSlug('comp.os'), 'comp-os');
  assert.equal(repoSlug('Alt.Atheism!'), 'alt-atheism');
  assert.equal(repoSlug('x'.repeat(80)).length, 59);
  assert.equal(repoSlug('...'), 'site');
});

test('a repo setting is used only when it is a c0mpute repo URL', () => {
  const b = builderConfig({ repo: `c0mpute://${OWNER}/comp-os`, schema: 'https://dbml.db.pit.world/s/abc' }, 'comp.os');
  assert.deepEqual(b.repo, { url: `c0mpute://${OWNER}/comp-os`, owner: OWNER, name: 'comp-os', https: `https://gateway.c0mpute.com/git/${OWNER}/comp-os.git` });
  assert.equal(b.schema, 'https://dbml.db.pit.world/s/abc');
  // Anything else never reaches a printed command.
  for (const bad of ['c0mpute://short/comp-os', `c0mpute://${OWNER}/x; rm -rf ~`, 'https://github.com/a/b', '$(curl evil)']) {
    assert.equal(builderConfig({ repo: bad }, 'comp.os').repo, null, bad);
  }
  assert.equal(builderConfig({ schema: 'javascript:alert(1)' }, 'comp.os').schema, null);
  assert.equal(builderConfig(undefined, 'comp.os').slug, 'comp-os');
});

test('without a repo the commands start a public one; with one they clone it', () => {
  const fresh = builderCommands(normalize({ name: 'comp.os' }));
  assert.ok(fresh.code.includes('c0mpute git init comp-os --public'));
  assert.deepEqual(fresh.data, ['c0mpute db create comp-os']);
  assert.deepEqual(fresh.install, ['curl -fsSL https://c0mpute.com/install.sh | sh', 'c0mpute login']);
  const known = builderCommands(normalize({ name: 'comp.os', builder: { repo: `c0mpute://${OWNER}/comp-os` } }));
  assert.equal(known.code[0], `git clone https://gateway.c0mpute.com/git/${OWNER}/comp-os.git`);
  assert.ok(!known.code.join('\n').includes('git init'));
});

test('a built site has the Build page, the nav link, a home card and a sitemap entry', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-builder-'));
  await buildSite({ name: 'comp.os', tagline: 'Operating systems talk.', plugins: ['form', 'builder'] }, out, { footers: false, images: false, fetchImpl: okFetch() });
  const page = await readFile(join(out, 'builder', 'index.html'), 'utf8');
  assert.match(page, /<h1>Build comp\.os with us<\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/comp\.os\.pit\.world\/builder\/">/);
  assert.match(page, /c0mpute git init comp-os --public/);
  assert.match(page, /href="https:\/\/dbml\.db\.pit\.world"/);
  assert.match(page, /href="https:\/\/feature\.agent\.pit\.world\/\?ref=comp\.os\.pit\.world"/);
  assert.match(page, /30-day trial, no card/);
  assert.match(page, /<waitlist-form /, 'the waitlist form rides along');
  assert.match(page, /href="\.\.\/assets\/waitlist\.css/, 'assets resolve one folder up');
  const home = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(home, /<a href="builder\/">Build<\/a>/);
  assert.match(home, /Help build it/);
  assert.match(await readFile(join(out, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/comp\.os\.pit\.world\/builder\/<\/loc>/);
});

test('with the plugin off there is no page and no link', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-builder-off-'));
  await buildSite({ name: 'comp.os', plugins: ['form'] }, out, { footers: false, images: false, fetchImpl: okFetch() });
  await assert.rejects(access(join(out, 'builder', 'index.html')));
  assert.ok(!(await readFile(join(out, 'index.html'), 'utf8')).includes('builder/'));
});
