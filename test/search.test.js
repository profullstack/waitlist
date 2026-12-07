import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { TABS, tabPath, searchQuery, normalizeHit, fetchTab, sortHits, rebase, manifestJson } from '../src/search.js';
import { normalize, buildSite } from '../src/build.js';

const DAY = 86400_000;
const NOW = Date.parse('2026-12-02T00:00:00Z');
const hits = {
  web: [{ url: 'https://en.wikipedia.org/wiki/Operating_system', title: 'Operating system', description: 'An OS.' }],
  news: [
    { url: 'https://a.example/old', title: 'Old', date: '2026-11-22' },
    { url: 'https://b.example/new', title: 'New', date: '2026-12-01' },
    { url: 'javascript:alert(1)', title: 'bad' },
  ],
  podcasts: [{ url: 'https://p0dcasters.com/podcast/x', title: 'Pod', thumbnail: '/img?u=https%3A%2F%2Fx.example%2Fa.jpg' }],
};
const fakeFetch = (calls = []) => async (u) => {
  calls.push(u);
  const url = new URL(u);
  if (url.pathname === '/api/votes') return { ok: true, status: 200, json: async () => ({ items: url.searchParams.getAll('item').map((i) => ({ item: i, up: i.includes('a.example') ? 9 : 0, down: 0, score: 0.3 })) }) };
  const t = url.searchParams.get('t') || 'web';
  return { ok: true, status: 200, json: async () => ({ provider: 'test', featured: [], results: hits[t] || [] }) };
};

test('paths: All is /search/, a tab is /search/<tab>/, sorts are subfolders', () => {
  assert.equal(tabPath('web'), 'search/');
  assert.equal(tabPath('news'), 'search/news/');
  assert.equal(tabPath('news', 'recent'), 'search/news/recent/');
  assert.equal(TABS.length, 14);
});

test('default query skips Usenet labels and filler; searchQuery wins', () => {
  assert.equal(searchQuery(normalize({ name: 'comp.os', tagline: 'Operating systems talk, from kernels to init wars.' })), 'operating systems kernels');
  assert.equal(searchQuery(normalize({ name: 'comp.os', searchQuery: 'operating systems' })), 'operating systems');
});

test('hits: unsafe URLs dropped, relative thumbnails resolved on pit.world', () => {
  assert.equal(normalizeHit({ url: 'javascript:alert(1)' }), null);
  assert.equal(normalizeHit(hits.podcasts[0]).thumbnail, 'https://pit.world/img?u=https%3A%2F%2Fx.example%2Fa.jpg');
});

test('fetchTab caches per tab and keeps stale results when a search fails', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wls-'));
  const s = normalize({ name: 'comp.os', searchQuery: 'operating systems' });
  const calls = [];
  const a = await fetchTab(s, 'news', { fetchImpl: fakeFetch(calls), cacheDir: dir, now: NOW });
  assert.equal(a.results.length, 2);
  await fetchTab(s, 'news', { fetchImpl: fakeFetch(calls), cacheDir: dir, now: NOW + 3600_000 });
  assert.equal(calls.length, 1, 'second call served from cache');
  const failing = async () => ({ ok: false, status: 503, json: async () => ({}) });
  const b = await fetchTab(s, 'news', { fetchImpl: failing, cacheDir: dir, now: NOW + 2 * DAY });
  assert.deepEqual(b.results, a.results);
});

test('fetchTab waits out a 429 and retries', async () => {
  const s = normalize({ name: 'comp.os', searchQuery: 'operating systems' });
  let n = 0;
  const slept = [];
  const f = async (u) => (n++ === 0 ? { ok: false, status: 429, headers: { get: () => '7' } } : fakeFetch()(u));
  const r = await fetchTab(s, 'news', { fetchImpl: f, sleep: async (ms) => slept.push(ms), now: NOW });
  assert.equal(r.results.length, 2);
  assert.deepEqual(slept, [7000]);
});

test('sorts: recent is newest first, trending lets votes lift an older hit', () => {
  const list = hits.news.slice(0, 2).map(normalizeHit);
  assert.deepEqual(sortHits(list, 'recommended').map((h) => h.title), ['Old', 'New']);
  assert.deepEqual(sortHits(list, 'recent').map((h) => h.title), ['New', 'Old']);
  assert.deepEqual(sortHits(list, 'trending', new Map(), NOW).map((h) => h.title), ['New', 'Old']);
  const votes = new Map([['https://a.example/old', { up: 20, down: 0 }]]);
  assert.deepEqual(sortHits(list, 'trending', votes, NOW).map((h) => h.title), ['Old', 'New']);
});

test('rebase prefixes relative links only', () => {
  assert.equal(rebase('<a href="assets/x.css"></a><a href="https://x"></a><a href="#f"></a><a href="../y"></a>', '../../'),
    '<a href="../../assets/x.css"></a><a href="https://x"></a><a href="#f"></a><a href="../y"></a>');
  // Any scheme is absolute, not only http: phone, text and calendar links stay as written.
  const schemes = '<a href="tel:+18885264640"></a><a href="sms:+19166599471"></a><a href="webcal://pairux.com/c/x/calendar.ics"></a><a href="mailto:a@b.c"></a><img src="data:image/png;base64,AA">';
  assert.equal(rebase(schemes, '../'), schemes);
});

test('manifest: installable, with tab shortcuts', () => {
  const s = normalize({ name: 'comp.os' });
  const m = JSON.parse(manifestJson(s, { query: 'os', live: [TABS[1]] }));
  assert.equal(m.display, 'standalone');
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  assert.equal(m.shortcuts[0].url, 'search/news/');
});

test('build: static search pages per tab and sort, with SEO, sitemap, llms.txt, PWA files', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wlb-'));
  await buildSite({ name: 'comp.os', tagline: 'Operating systems talk.', searchQuery: 'operating systems', plugins: { board: false, buyaday: false } }, out, { footers: false, images: false, fetchImpl: fakeFetch() });
  for (const p of ['search/index.html', 'search/news/index.html', 'search/news/recent/index.html', 'search/news/trending/index.html', 'search/podcasts/index.html', 'search.json', 'site.webmanifest', 'sw.js', 'opensearch.xml']) await access(join(out, p));
  await assert.rejects(access(join(out, 'search/videos/index.html')), 'an empty tab gets no page');
  const page = await readFile(join(out, 'search/news/recent/index.html'), 'utf8');
  assert.match(page, /<link rel="canonical" href="https:\/\/comp\.os\.pit\.world\/search\/news\/">/);
  assert.match(page, /<meta property="og:image" content="https:\/\/comp\.os\.pit\.world\/search\/news\/og\.png">/);
  assert.match(page, /"@type":"ItemList"/);
  assert.match(page, /href="\.\.\/\.\.\/\.\.\/assets\/site\.css\?v=/);
  assert.match(page, /<link rel="manifest" href="\.\.\/\.\.\/\.\.\/site\.webmanifest">/);
  assert.ok(page.indexOf('>New<') < page.indexOf('>Old<'), 'recent puts the newest first');
  assert.match(page, /data-site="2cbffe9d/, 'crawlproof on search pages too');
  const home = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(home, /href="search\/news\/"/);
  const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /<loc>https:\/\/comp\.os\.pit\.world\/search\/news\/<\/loc>/);
  assert.doesNotMatch(sitemap, /recent/);
  const llms = await readFile(join(out, 'llms.txt'), 'utf8');
  assert.match(llms, /## Search/);
  assert.match(llms, /\[News\]\(https:\/\/comp\.os\.pit\.world\/search\/news\/\)/);
});
