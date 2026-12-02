import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PLUGINS, pluginSet, keywordsFor, fetchResources, feeds, resourcesHtml } from '../src/plugins.js';
import { normalize, buildSite } from '../src/build.js';

const searchBody = { featured: [], results: [
  { url: 'https://en.wikipedia.org/wiki/Atheism', title: 'Atheism - Wikipedia', description: 'Atheism, in the broadest sense, is an absence of belief.' },
  { url: 'https://en.wikipedia.org/wiki/Atheism', title: 'dup', description: 'dup' },
  { url: 'javascript:alert(1)', title: 'bad' },
  { url: 'https://example.org/<x>', title: '<script>x</script>', description: 'a & b' },
] };
const okFetch = (calls = []) => async (u) => { calls.push(u); return { ok: true, json: async () => searchBody }; };

test('every plugin is on by default; arrays pick, objects drop', () => {
  assert.deepEqual([...pluginSet(undefined)], PLUGINS);
  assert.deepEqual([...pluginSet(['form', 'board', 'nope'])], ['form', 'board']);
  assert.equal(pluginSet({ faq: false }).has('faq'), false);
  assert.equal(pluginSet({ faq: false }).size, PLUGINS.length - 1);
});

test('keywords come from the name and the tagline when not given', () => {
  const s = normalize({ name: 'alt.atheism', tagline: 'Arguing about god since 1989. Now without Usenet.' });
  assert.deepEqual(s.keywords.slice(0, 4), ['alt', 'atheism', 'arguing', 'about']);
  assert.deepEqual(keywordsFor({ ...s, keywords: ['x'] }), ['x']);
});

test('resources: deduped, safe URLs only, cached on disk', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wlc-'));
  const calls = [];
  const s = normalize({ name: 'alt.atheism', tagline: 'Atheism talk.' });
  const a = await fetchResources(s, { fetchImpl: okFetch(calls), cacheDir: dir });
  assert.equal(a.results.length, 2);
  assert.ok(a.results.every((r) => r.url.startsWith('https://')));
  const b = await fetchResources(s, { fetchImpl: okFetch(calls), cacheDir: dir });
  assert.equal(calls.length, 1);
  assert.deepEqual(b.results, a.results);
  const html = resourcesHtml(s, a);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>x/);
  assert.equal((await fetchResources(s, { fetchImpl: async () => { throw new Error('down'); } })).results.length, 0);
});

test('feeds: RSS and JSON Feed list the page then its resources', async () => {
  const s = normalize({ name: 'alt.atheism', tagline: 'Atheism talk.' });
  const res = await fetchResources(s, { fetchImpl: okFetch() });
  const f = feeds(s, res);
  assert.match(f.rss, /<rss version="2.0"/);
  assert.match(f.rss, /alt\.atheism\.pit\.world/);
  const j = JSON.parse(f.json);
  assert.equal(j.items.length, 3);
  assert.equal(j.items[0].url, 'https://alt.atheism.pit.world/');
});

test('a full build showcases every plugin by default', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wlb-'));
  await buildSite({ name: 'alt.atheism', tagline: 'Atheism talk.' }, dir, { footers: false, images: false, fetchImpl: okFetch() });
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  for (const needle of ['<waitlist-form', '<waitlist-stats', '__wlab', 'id="resources"', '<comments-board', ' share ', 'feed.xml', 'api/comments/feed']) assert.ok(html.includes(needle), needle);
  for (const f of ['feed.xml', 'feed.json', 'resources.json', 'assets/comments.js', 'assets/core.js']) await access(join(dir, f));
});

test('turning plugins off removes them', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wlo-'));
  await buildSite({ name: 'alt.atheism', plugins: ['form'] }, dir, { footers: false, images: false, fetchImpl: okFetch() });
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  assert.ok(html.includes('<waitlist-form'));
  for (const gone of ['<waitlist-stats', '__wlab', '<comments-board', 'id="resources"', 'feed.xml']) assert.ok(!html.includes(gone), gone);
});
