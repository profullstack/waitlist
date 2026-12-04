import assert from 'node:assert/strict';
import test from 'node:test';
import { access, mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite, normalize } from '../src/build.js';
import { fetchNews, fetchNewsSources, resetNewsGenerationThrottle, rssampTopicFor } from '../src/news.js';

const stories = Array.from({ length: 12 }, (_, i) => ({
  id: `https://source-${i}.example/story-${i}`,
  url: `https://source-${i}.example/story-${i}`,
  title: `Sample programming languages story ${i}`,
  summary: `A sourced programming languages update, number ${i}.`,
  date_published: new Date(Date.parse('2026-12-04T12:00:00Z') - i * 60_000).toISOString(),
  _rssamplifier: { feed_title: `Publisher ${i}` },
}));

function sourceFetch(calls = []) {
  return async (url) => {
    calls.push(String(url));
    if (String(url).startsWith('https://nichedb.dev/api/v1/search')) {
      return { ok: true, json: async () => ({ items: stories.slice(0, 5).map((x) => ({ ...x, source_name: `Niche source ${x.title}` })) }) };
    }
    if (String(url).includes('/topics/')) return { ok: true, json: async () => ({ items: [
      ...stories,
      { url: 'https://ads.example/slot', title: 'Sponsored placement', summary: 'News sponsored by a brand.', date_published: '2026-12-04T11:00:00Z', tags: ['sponsored'] },
      { url: 'https://fashion.example/story', title: 'Tommy Bahama releases summer collection', summary: 'A new seasonal fashion collection.' },
    ] }) };
    throw new Error(`unexpected URL: ${url}`);
  };
}

const generated = async ({ topic, sources }) => ({
  provider: 'c0mpute',
  model: 'test-model',
  value: {
    title: `${topic} briefing: evidence in the latest reports`,
    dek: 'A short sourced overview of new developments.',
    summary: 'A short sourced overview of new developments.',
    sections: [
      { heading: 'What changed', text: sources[0].summary, citations: [sources[0].id] },
      { heading: 'What to watch', text: sources[1].summary, citations: [sources[1].id] },
    ],
    tags: [topic, 'updates'],
  },
});

test('news sources merge NicheDB and RSSAmp, deduplicate URLs, and cache by topic', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'wl-news-src-'));
  const calls = [];
  const site = normalize({ name: 'comp.lang', searchQuery: 'programming languages' });
  const first = await fetchNewsSources(site, { fetchImpl: sourceFetch(calls), cacheDir: cache });
  assert.equal(first.topic, 'programming languages');
  assert.equal(first.items.length, 12);
  assert.equal(first.items[0].sourceType, 'NicheDB');
  assert.equal(first.items.at(-1).sourceType, 'RSS Amplifier');
  assert.ok(calls.some((url) => url.includes('/topics/technology/news.json')));
  assert.ok(!first.items.some((item) => item.title.includes('Tommy Bahama')));
  assert.ok(!first.items.some((item) => item.title.includes('Sponsored')));
  await fetchNewsSources(site, { fetchImpl: sourceFetch(calls), cacheDir: cache });
  assert.equal(calls.length, 2);
});

test('RSSAmp topics are mapped to supported newsroom desks', () => {
  assert.equal(rssampTopicFor({ newsConfig: { topic: 'artificial intelligence' } }), 'technology');
  assert.equal(rssampTopicFor({ newsConfig: { topic: 'small farm cooking' } }), 'food');
  assert.equal(rssampTopicFor({ newsConfig: { topic: 'local politics' } }), 'politics');
  assert.equal(rssampTopicFor(normalize({ name: 'science.foo', news: { topic: 'technology', rssampTopic: 'science' } })), 'science');
});

test('a passing summary cannot make an unrelated headline an AI story', async () => {
  const site = normalize({ name: 'ai.news', searchQuery: 'AI' });
  const fetchImpl = async (url) => ({
    ok: true,
    json: async () => String(url).includes('nichedb.dev')
      ? { items: [{ url: 'https://world.example/story', title: 'Ukraine strikes weapons plant', summary: 'An AI powered tracker mentioned the event.' }] }
      : { items: [{ url: 'https://tech.example/story', title: 'New AI model enters public testing', summary: 'The developers announced availability.', date_published: new Date().toISOString() }] },
  });
  const result = await fetchNewsSources(site, { fetchImpl });
  assert.deepEqual(result.items.map((item) => item.title), ['New AI model enters public testing']);
});

test('NicheDB URLs decode escaped ampersands before they are linked', async () => {
  const site = normalize({ name: 'comp.lang', searchQuery: 'programming languages' });
  const fetchImpl = async (url) => ({
    ok: true,
    json: async () => String(url).includes('nichedb.dev')
      ? { items: [{ url: 'https://source.example/report?a=1&#038;b=2', title: 'Programming languages add a new feature', summary: 'A report on programming languages.' }] }
      : { items: [] },
  });
  const result = await fetchNewsSources(site, { fetchImpl });
  assert.equal(result.items[0].url, 'https://source.example/report?a=1&b=2');
});

test('news articles cite only supplied sources and retain a dated story history', async () => {
  resetNewsGenerationThrottle();
  const cache = await mkdtemp(join(tmpdir(), 'wl-news-story-'));
  const calls = [];
  const site = normalize({ name: 'comp.lang', title: 'comp.lang', searchQuery: 'programming languages' });
  const now = Date.parse('2026-12-04T18:00:00Z');
  const result = await fetchNews(site, {
    fetchImpl: sourceFetch(calls), cacheDir: cache, now, generationGapMs: 0, generateStory: generated,
  });
  assert.equal(result.article.provider, 'c0mpute');
  assert.equal(result.articles.length, 1);
  assert.ok(result.article.sections.every((section) => section.citations.length > 0));
  assert.ok(result.article.sections.flatMap((section) => section.citations).every((id) => result.article.sources.some((source) => source.id === id)));
  assert.ok(result.article.url.startsWith('https://comp.lang.pit.world/news/'));

  const cached = await fetchNews(site, {
    fetchImpl: sourceFetch(calls), cacheDir: cache, now: now + 1000, generationGapMs: 0,
    generateStory: async () => { throw new Error('cache should avoid a second model call'); },
  });
  assert.equal(cached.article.slug, result.article.slug);
  assert.equal(cached.articles.length, 1);
});

test('most-read stories come from CrawlProof counts for this site', async () => {
  const cache = await mkdtemp(join(tmpdir(), 'wl-news-most-read-'));
  const site = normalize({ name: 'comp.lang', title: 'Programming Languages', searchQuery: 'programming languages', crawlproof: 'site-project' });
  const now = Date.parse('2026-12-04T18:00:00Z');
  const first = await fetchNews(site, { fetchImpl: sourceFetch(), cacheDir: cache, now, generationGapMs: 0, generateStory: generated });
  const priorToken = process.env.CRAWLPROOF_TOKEN;
  process.env.CRAWLPROOF_TOKEN = 'test-token';
  try {
    const refresh = await fetchNews(site, {
      cacheDir: cache, now: now + 1000, generationGapMs: 0,
      fetchImpl: async (url, options) => {
        if (String(url).includes('crawlproof.com/api/tracker/v1/stats')) {
          assert.match(options.headers.authorization, /^Bearer test-token$/);
          return { ok: true, json: async () => ({ pages: [{ label: new URL(first.article.url).pathname, value: 13 }] }) };
        }
        return sourceFetch()(url, options);
      },
    });
    assert.equal(refresh.mostRead[0].reads, 13);
    assert.equal(refresh.mostRead[0].slug, first.article.slug);
  } finally {
    if (priorToken === undefined) delete process.env.CRAWLPROOF_TOKEN;
    else process.env.CRAWLPROOF_TOKEN = priorToken;
  }
});

test('invalid model citations fall back to a source briefing without claiming generation', async () => {
  resetNewsGenerationThrottle();
  const site = normalize({ name: 'comp.lang', title: 'Programming Languages', searchQuery: 'programming languages' });
  const result = await fetchNews(site, {
    fetchImpl: sourceFetch(),
    cacheDir: await mkdtemp(join(tmpdir(), 'wl-news-invalid-citations-')),
    generationGapMs: 0,
    generateStory: async () => ({
      provider: 'anthropic', model: 'test-model',
      value: {
        title: 'Unverified generated title', dek: 'A dek', summary: 'A summary', tags: ['updates'],
        sections: [
          { heading: 'One', text: 'Unsupported assertion.', citations: ['source-999'] },
          { heading: 'Two', text: 'Another unsupported assertion.', citations: ['source-999'] },
        ],
      },
    }),
  });
  assert.equal(result.article.generated, false);
  assert.equal(result.article.provider, null);
  assert.match(result.article.title, /Sample programming languages story/);
});

test('the news plugin writes linked index and article pages with participation and no ads', async () => {
  resetNewsGenerationThrottle();
  const out = await mkdtemp(join(tmpdir(), 'wl-news-site-'));
  const cache = await mkdtemp(join(tmpdir(), 'wl-news-cache-'));
  const site = await buildSite({
    name: 'comp.lang',
    title: 'comp.lang',
    tagline: 'Programming language news.',
    searchQuery: 'programming languages',
    plugins: ['form', 'news', 'feed'],
  }, out, {
    footers: false,
    images: false,
    fetchImpl: sourceFetch(),
    cacheDir: cache,
    newsOpts: { generationGapMs: 0, generateStory: generated },
  });
  assert.equal(site.newsLive, true);
  const home = await readFile(join(out, 'index.html'), 'utf8');
  const index = await readFile(join(out, 'news', 'index.html'), 'utf8');
  const feed = JSON.parse(await readFile(join(out, 'news', 'feed.json'), 'utf8'));
  const records = JSON.parse(await readFile(join(out, 'news.json'), 'utf8'));
  const article = records.article;
  const detail = await readFile(join(out, 'news', article.slug, 'index.html'), 'utf8');
  for (const page of [home, index, detail]) assert.doesNotMatch(page, /data-cp-ad|crawlproof\.com\/api\/ads\/frame/i);
  assert.match(home, /href="news\/"/);
  assert.match(home, /Source-backed coverage/);
  assert.match(index, /Most read this week/);
  assert.match(index, /Related stories/);
  assert.match(index, /wl-newsletter/);
  assert.match(detail, /NewsArticle/);
  assert.match(detail, /id="source-source-1"/);
  assert.match(detail, /wl-news-citation/);
  assert.match(detail, /<comments-board compact/);
  assert.match(detail, /data-pit-tools="vote share"/);
  assert.match(detail, /Most read this week/);
  assert.match(detail, /Related stories/);
  assert.match(detail, /application\/rss\+xml/);
  assert.match(detail, /\.\.\/\.\.\/assets\/comments\.js\?v=/);
  assert.match(detail, /href="\.\.\/\.\.\/assets\/site\.css\?v=/);
  assert.match(feed.items[0].url, /\/news\//);
  assert.match(await readFile(join(out, 'sitemap.xml'), 'utf8'), new RegExp(article.slug));
  assert.match(await readFile(join(out, 'llms.txt'), 'utf8'), new RegExp(article.slug));
  await access(join(out, 'assets', 'comments.js'));
  await access(join(out, 'assets', 'core.js'));
});

test('the news plugin can be turned off and does not invoke generation without source items', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-news-off-'));
  let generatedCalls = 0;
  const fetchEmpty = async () => ({ ok: true, json: async () => ({ items: [] }) });
  const site = await buildSite({ name: 'comp.lang', plugins: ['form'] }, out, {
    footers: false, images: false, fetchImpl: fetchEmpty,
    newsOpts: { generateStory: async () => { generatedCalls += 1; } },
  });
  assert.equal(site.newsLive, false);
  assert.equal(generatedCalls, 0);
  await assert.rejects(access(join(out, 'news')));
  assert.doesNotMatch(await readFile(join(out, 'index.html'), 'utf8'), /News/);
});

test('an empty news desk stays visible with its signup and feeds, without inventing an article', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-news-empty-'));
  const cache = await mkdtemp(join(tmpdir(), 'wl-news-empty-cache-'));
  let generatedCalls = 0;
  const fetchEmpty = async () => ({ ok: true, json: async () => ({ items: [] }) });
  const site = await buildSite({ name: 'comp.lang', title: 'comp.lang', searchQuery: 'programming languages', plugins: ['form', 'news'] }, out, {
    footers: false,
    images: false,
    fetchImpl: fetchEmpty,
    cacheDir: cache,
    newsOpts: { generateStory: async () => { generatedCalls += 1; } },
  });
  assert.equal(site.newsLive, true);
  assert.equal(generatedCalls, 0);
  const home = await readFile(join(out, 'index.html'), 'utf8');
  const index = await readFile(join(out, 'news', 'index.html'), 'utf8');
  const data = JSON.parse(await readFile(join(out, 'news.json'), 'utf8'));
  const feed = JSON.parse(await readFile(join(out, 'news', 'feed.json'), 'utf8'));
  assert.match(home, /href="news\/"/);
  assert.match(home, /Visit the news desk/);
  assert.match(index, /No fresh reports yet/);
  assert.match(index, /Most read this week/);
  assert.match(index, /Related stories/);
  assert.match(index, /Email roundup/);
  assert.match(index, /waitlist-form dn="comp\.lang\.news"/);
  assert.match(index, /comp\.lang news/);
  assert.equal(data.article, null);
  assert.equal(data.live, true);
  assert.deepEqual(feed.items, []);
  assert.doesNotMatch(home, /data-cp-ad|crawlproof\.com\/api\/ads\/frame/i);
  assert.doesNotMatch(index, /data-cp-ad|crawlproof\.com\/api\/ads\/frame/i);
  assert.match(await readFile(join(out, 'sitemap.xml'), 'utf8'), /\/news\//);
  await assert.rejects(access(join(out, 'news', 'undefined', 'index.html')));
});
