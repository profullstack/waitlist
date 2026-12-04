import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

import { inflateRawSync } from 'node:zlib';

const { builderConfig, builderCommands, builderSchema, dbmlEditorUrl, repoSlug, starterDbml, DBML_SHARE_MAX } = await import('../src/builder.js');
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
  assert.match(page, /href="https:\/\/dbml\.db\.pit\.world\/playground\/\?code=/);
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

const decode = (url) => JSON.parse(inflateRawSync(Buffer.from(new URL(url).searchParams.get('code'), 'base64url')).toString());

test('the starter schema names the site and its own create command', () => {
  const dbml = starterDbml(normalize({ name: 'comp.os', title: "Comp's OS" }));
  assert.match(dbml, /^Project comp_os \{/);
  assert.match(dbml, /Note: 'Starting schema for Comps OS\. .*c0mpute db create comp-os'/);
  for (const t of ['members', 'posts', 'comments']) assert.match(dbml, new RegExp(`Table ${t} \\{`));
  assert.match(dbml, /default: `now\(\)`/);
});

test('a site uses its own dbml when sites.json gives one', () => {
  const own = builderSchema(normalize({ name: 'comp.os', builder: { dbml: '  Table kernels { id int [pk] }  ' } }));
  assert.equal(own, 'Table kernels { id int [pk] }\n');
  assert.match(builderSchema(normalize({ name: 'comp.os' })), /Table members/);
});

test('the editor link carries the whole schema in the form dbml.db shares', () => {
  const dbml = starterDbml(normalize({ name: 'comp.os' }));
  const url = dbmlEditorUrl(dbml);
  assert.ok(url.startsWith('https://dbml.db.pit.world/playground/?code='));
  assert.deepEqual(decode(url), { files: { '/main.dbml': dbml }, folders: [] });
  assert.ok(new URL(url).searchParams.get('code').length < DBML_SHARE_MAX);
});

test('a schema too big for a link gets none', () => {
  const big = Array.from({ length: 4000 }, (_, i) => `Table t${i}_${Math.random().toString(36).slice(2)} { id int [pk] }`).join('\n');
  assert.equal(dbmlEditorUrl(big), null);
});

test('a built site publishes schema.dbml and links it open in dbml.db', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-builder-schema-'));
  await buildSite({ name: 'comp.os', plugins: ['form', 'builder'] }, out, { footers: false, images: false, fetchImpl: okFetch() });
  const file = await readFile(join(out, 'builder', 'schema.dbml'), 'utf8');
  assert.match(file, /^Project comp_os \{/);
  const page = await readFile(join(out, 'builder', 'index.html'), 'utf8');
  assert.match(page, /href="https:\/\/comp\.os\.pit\.world\/builder\/schema\.dbml"/);
  const link = /href="(https:\/\/dbml\.db\.pit\.world\/playground\/\?code=[^"]+)"/.exec(page)[1];
  assert.equal(decode(link).files['/main.dbml'], file);
  assert.match(page, /dbml\.db\.pit\.world\/mcp/);
});

test('the Build page links git.<name> and db.<name> and carries a live feature.agent builder', async () => {
  const { forgeHosts, builderClientConfig } = await import('../src/builder.js');
  assert.deepEqual(forgeHosts({ name: 'alt.atheism' }), { git: 'https://git.alt.atheism.pit.world/', db: 'https://db.alt.atheism.pit.world/' });
  assert.equal(forgeHosts({ name: 'not a name' }), null);
  const c = builderClientConfig({ name: 'alt.atheism', host: 'alt.atheism.pit.world', url: 'https://alt.atheism.pit.world/' });
  assert.equal(c.fa, 'https://feature.agent.pit.world');
  assert.equal(c.forge, 'https://pit.world/api/forge');
  assert.equal(c.git, 'https://git.alt.atheism.pit.world/');
});

test('the Build page ships the builder script and its config', async () => {
  const { mkdtemp, readFile, rm } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { buildSite } = await import('../src/build.js');
  const out = await mkdtemp(join(tmpdir(), 'wl-builder-'));
  try {
    await buildSite({ name: 'alt.atheism', plugins: ['form', 'builder'] }, out, { footers: false, images: false });
    const html = await readFile(join(out, 'builder', 'index.html'), 'utf8');
    assert.match(html, /<site-builder>/);
    assert.match(html, /git\.alt\.atheism\.pit\.world/);
    assert.match(html, /db\.alt\.atheism\.pit\.world/);
    assert.match(html, /assets\/builder\.js/);
    const js = await readFile(join(out, 'assets', 'builder.js'), 'utf8');
    assert.match(js, /customElements\.define\('site-builder'/);
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
