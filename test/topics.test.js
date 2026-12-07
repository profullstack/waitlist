import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite, normalize } from '../src/build.js';
import { fetchTopics, mentions, topicCandidates, topicSlug, topicsConfig, topicsHtml } from '../src/topics.js';

const NOW = Date.now();
const post = (slug, i, extra = {}) => ({
  id: `https://${slug}.example/p/${i}`,
  url: `https://${slug}.example/p/${i}`,
  title: `${slug} post ${i}`,
  summary: `<p>About ${slug}, part ${i}.</p>`,
  date_published: new Date(NOW - (i + 1) * 3600_000).toISOString(),
  _rssamplifier: { feed_title: `${slug} blog ${i}`, feed_page: `https://rssamp.com/${slug}-blog` },
  ...extra,
});

/** A fake RSSAmp: `topics` maps slug -> [feeds, itemCount]; anything else 404s. */
function rssamp(topics, calls = []) {
  return async (url) => {
    const u = String(url);
    calls.push(u);
    const m = u.match(/\/topics\/([^/.]+)(\/podcasts)?\.json$/);
    const t = m && topics[decodeURIComponent(m[1])];
    if (!t) return { ok: false, status: 404, json: async () => ({}) };
    const [feeds, n] = t;
    const items = Array.from({ length: m[2] ? Math.min(n, 3) : n }, (_, i) => post(m[2] ? `${m[1]}-cast` : m[1], i));
    return { ok: true, json: async () => ({ description: `Recent posts from the ${feeds} feeds in the RSSAmp directory that cover ${m[1]}.`, items }) };
  };
}

test('slugs and candidates: the phrase first, then its distinctive words', () => {
  assert.equal(topicSlug('Jokes & Humor'), 'jokes-humor');
  assert.deepEqual(topicCandidates(normalize({ name: 'rec.humor', searchQuery: 'jokes humor' })), { phrase: 'jokes-humor', pairs: [], words: ['jokes', 'humor'] });
  assert.deepEqual(topicCandidates(normalize({ name: 'comp.unix', searchQuery: 'unix' })), { phrase: 'unix', pairs: [], words: [] });
  // Generic words never stand for the niche.
  assert.deepEqual(topicCandidates(normalize({ name: 'help.gambling', searchQuery: 'gambling addiction help' })).words, ['gambling', 'addiction']);
  assert.deepEqual(topicCandidates(normalize({ name: 'alt.drugs', searchQuery: 'harm reduction drugs' })).pairs, ['harm-reduction', 'reduction-drugs']);
  assert.ok(mentions({ title: 'Fresh Oranges in December', summary: '' }, 'oranges'));
  assert.ok(!mentions({ title: 'Vikings host Panthers', summary: '' }, 'gopher'));
  assert.deepEqual(topicsConfig({ slugs: ['Git', 'git', 'merge conflicts'] }).slugs, ['git', 'merge-conflicts']);
  assert.equal(topicsConfig(false).enabled, false);
});

test('a phrase RSSAmp knows is used alone when it has enough posts', async () => {
  const calls = [];
  const t = await fetchTopics(normalize({ name: 'comp.lang', searchQuery: 'programming languages' }), {
    fetchImpl: rssamp({ 'programming-languages': [240, 53], programming: [900, 53] }, calls), now: NOW,
  });
  assert.deepEqual(t.topics.map((x) => x.slug), ['programming-languages']);
  assert.equal(t.topics[0].feeds, 240);
  assert.equal(t.topics[0].url, 'https://rssamp.com/topics/programming-languages');
  assert.equal(t.items.length, 8);
  assert.equal(t.items[0].title, 'programming-languages post 0');
  assert.equal(t.items[0].summary, 'About programming-languages, part 0.');
  assert.equal(t.podcasts.length, 3);
  assert.ok(!calls.some((u) => u.endsWith('/programming.json')), 'words are not tried when the phrase is enough');
});

test('an unknown phrase falls back to its rarest words, skipping ones too common to mean anything', async () => {
  const t = await fetchTopics(normalize({ name: 'talk.bizarre', searchQuery: 'bizarre weird stuff' }), {
    fetchImpl: rssamp({ bizarre: [15, 12], weird: [111, 53], stuff: [9000, 53] }), now: NOW,
  });
  // bizarre (15 feeds) first, weird next to reach 20 items; stuff (9000 feeds) is skipped.
  assert.deepEqual(t.topics.map((x) => x.slug), ['bizarre', 'weird']);
  assert.ok(t.raw.length >= 20);
});

test('pinned slugs win, sponsored and future items are dropped, and the result is cached', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'wl-topics-'));
  const calls = [];
  const base = rssamp({ git: [676, 5] }, calls);
  const fetchImpl = async (url) => {
    const r = await base(url);
    if (!String(url).endsWith('/git.json')) return r;
    const body = await r.json();
    body.items.push(post('ads', 1, { tags: ['sponsored'] }), post('later', 1, { date_published: new Date(NOW + 86400_000).toISOString() }));
    return { ok: true, json: async () => body };
  };
  const site = normalize({ name: 'scrambled.merge', searchQuery: 'git merge conflicts', topics: { slugs: ['git'] } });
  const t = await fetchTopics(site, { fetchImpl, cacheDir: cache, now: NOW });
  assert.deepEqual(t.topics.map((x) => x.slug), ['git']);
  assert.equal(t.items.length, 5);
  assert.ok(!t.items.some((x) => /ads|later/.test(x.url)));
  assert.ok(!t.raw.some((x) => /ads\.example/.test(x.url)));
  const before = calls.length;
  const again = await fetchTopics(site, { fetchImpl, cacheDir: cache, now: NOW + 3600_000 });
  assert.equal(calls.length, before, 'served from cache');
  assert.equal(again.items.length, 5);
});

test('posts that mention the topic come first; broken and foreign-script titles are dropped', async () => {
  const fetchImpl = async (url) => {
    const items = String(url).includes('/podcasts') ? [] : [
      post('x', 0, { title: 'NFL scores, week 13' }),
      post('x', 1, { title: 'Gopher holes &#038; why they matter' }),
      post('x', 2, { title: 'Running a gopher server' }),
      post('x', 3, { title: '\uFFFD\uFFFD\uFFFD gopher' }),
      post('x', 4, { title: 'Гофер протокол сегодня' }),
      post('x', 5, { title: 'Gopherspace in 2026' }),
      post('x', 6, { title: 'The gopher protocol, again' }),
    ];
    return { ok: true, json: async () => ({ description: 'from the 25 feeds', items }) };
  };
  const t = await fetchTopics(normalize({ name: 'comp.infosystems', searchQuery: 'gopher' }), { fetchImpl, now: NOW });
  assert.deepEqual(t.items.map((x) => x.title), ['Gopher holes & why they matter', 'Running a gopher server', 'Gopherspace in 2026', 'The gopher protocol, again']);
});

test('nothing on RSSAmp means no section', async () => {
  const t = await fetchTopics(normalize({ name: 'original.sploof', searchQuery: 'sploof' }), { fetchImpl: rssamp({}), now: NOW });
  assert.equal(t.items.length, 0);
  assert.equal(topicsHtml(normalize({ name: 'original.sploof' }), t), '');
});

test('a built site shows the small web on its home page and its news desk, and feeds the desk', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-topics-site-'));
  const cache = await mkdtemp(join(tmpdir(), 'wl-topics-site-cache-'));
  const topics = rssamp({ jokes: [49, 30], humor: [119, 53] });
  const fetchImpl = async (url) => (String(url).includes('rssamp.com/topics/') && !String(url).includes('/news.json')
    ? topics(url)
    : { ok: true, json: async () => ({ items: [] }) });
  let sourcesSeen = 0;
  await buildSite({ name: 'rec.humor', title: 'rec.humor', searchQuery: 'jokes humor', plugins: ['form', 'topics', 'news'] }, out, {
    footers: false, images: false, fetchImpl, cacheDir: cache, now: NOW,
    newsOpts: { now: NOW, generationGapMs: 0, generateStory: async ({ sources }) => { sourcesSeen = sources.length; return null; } },
  });
  const home = await readFile(join(out, 'index.html'), 'utf8');
  const desk = await readFile(join(out, 'news', 'index.html'), 'utf8');
  const data = JSON.parse(await readFile(join(out, 'topics.json'), 'utf8'));
  assert.match(home, /From the small web/);
  assert.match(home, /href="https:\/\/rssamp\.com\/topics\/jokes"/);
  assert.match(home, /href="https:\/\/rssamp\.com\/topics\/jokes\.rss"/);
  assert.match(home, /jokes post 0/);
  assert.match(home, /Podcasts/);
  assert.match(desk, /From the small web/);
  assert.match(desk, /id="news-small-web"/);
  assert.deepEqual(data.topics.map((x) => x.slug), ['jokes']);
  assert.equal(data.raw, undefined, 'raw items stay out of the published file');
  // "jokes post N" titles mention the topic word, so they reach the desk's source pool.
  assert.ok(sourcesSeen > 0);
});

test('topics can be turned off per site', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-topics-off-'));
  const calls = [];
  const site = await buildSite({ name: 'rec.humor', searchQuery: 'jokes humor', topics: false, plugins: ['form', 'topics'] }, out, {
    footers: false, images: false, fetchImpl: rssamp({ jokes: [49, 30] }, calls),
  });
  assert.equal(site.plugins.has('topics'), false);
  assert.equal(calls.length, 0);
  assert.doesNotMatch(await readFile(join(out, 'index.html'), 'utf8'), /From the small web/);
});
