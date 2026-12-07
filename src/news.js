/**
 * Niche news for a waitlist site. The build reads NicheDB and RSSAmp, writes a
 * source-grounded desk briefing, and keeps the last two weeks of articles for
 * related and most-read lists. Source-only pages are still useful when every
 * model provider is unavailable.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { esc } from './seo.js';
import { topicsHtml } from './topics.js';

const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';
const HOUR = 60 * 60 * 1000;
const MAX_SOURCES = 8;
const HISTORY_DAYS = 14;
const HISTORY_LIMIT = 20;
const ARTICLE_GENERATOR_VERSION = 2;
const RSSAMP_TOPICS = new Set([
  'world', 'us', 'politics', 'business', 'technology', 'science', 'health',
  'sport', 'climate', 'entertainment', 'food', 'travel',
]);
const TOPIC_ALIASES = new Map([
  ['ai', ['artificial intelligence', 'machine learning', 'generative ai', 'large language model', 'llm', 'chatgpt', 'openai']],
  ['artificial intelligence', ['ai', 'machine learning', 'generative ai', 'large language model', 'llm', 'chatgpt', 'openai']],
  ['crypto', ['cryptocurrency', 'bitcoin', 'blockchain', 'digital asset']],
  ['cryptocurrency', ['crypto', 'bitcoin', 'blockchain', 'digital asset']],
  ['programming languages', ['programming language', 'compiler', 'software development', 'coding']],
  ['video games', ['video game', 'gaming', 'game studio', 'game developer']],
]);
const STOP_WORDS = new Set(['about', 'after', 'among', 'from', 'into', 'news', 'with', 'and', 'for', 'the', 'that', 'this']);
let lastGenerationAt = 0;

const hash = (value) => createHash('sha256').update(String(value)).digest('hex').slice(0, 20);
const plain = (value, max = 1200) => String(value ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
  .replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
  .replace(/\s+/g, ' ').trim().slice(0, max);

function safeUrl(value) {
  try {
    const u = new URL(plain(value, 4000));
    return ['http:', 'https:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}

function asDate(value) {
  const d = new Date(value || 0);
  return Number.isNaN(d.getTime()) || d.getTime() <= 0 ? null : d.toISOString();
}

function isSponsored(item) {
  return Boolean(item?._crawlproof) ||
    (Array.isArray(item?.tags) && item.tags.some((tag) => String(tag).toLowerCase() === 'sponsored')) ||
    /^tag:crawlproof\.com/i.test(String(item?.id || ''));
}

function normalizeSource(item, kind, index, now = Date.now()) {
  const url = safeUrl(item?.url || item?.link || item?.id);
  const title = plain(item?.title || item?.name, 180);
  if (!url || !title) return null;
  const publishedAt = asDate(item?.date_published || item?.published_at || item?.publishedAt || item?.published || item?.date);
  if (kind === 'rssamp' && (!publishedAt || Date.parse(publishedAt) > now + 15 * 60 * 1000 || isSponsored(item))) return null;
  const rssamp = item?._rssamplifier || item?.rssamplifier || {};
  return {
    id: `source-${index + 1}`,
    url,
    title,
    summary: plain(item?.summary || item?.description || item?.snippet || item?.abstract, 700),
    publisher: plain(
      rssamp.feed_title || item?.source_name || item?.sourceName || item?.publisher || item?.source ||
      item?.feed_title || (kind === 'rssamp' ? new URL(url).hostname.replace(/^www\./, '') : 'NicheDB'),
      100,
    ),
    publishedAt,
    sourceType: kind === 'rssamp' ? 'RSS Amplifier' : 'NicheDB',
    ...(item?._topic ? { matchTopic: plain(item._topic, 60) } : {}),
  };
}

/** Topic used by both public source indexes. Each site's explicit searchQuery is preferred. */
export function newsTopicFor(site) {
  const configured = site.newsConfig?.topic || site.newsTopic || site.searchQuery;
  if (configured) return plain(configured, 100);
  return (site.keywords || [site.name]).slice(0, 4).join(' ');
}

function topicWords(value) {
  return plain(value, 100).toLowerCase().match(/[a-z0-9+#]+/g)?.map((word) => {
    if (word.length > 4 && word.endsWith('ies')) return `${word.slice(0, -3)}y`;
    if (word.length > 4 && word.endsWith('s')) return word.slice(0, -1);
    return word;
  }).filter((word) => !STOP_WORDS.has(word)) || [];
}

/** RSSAmp serves twelve named newsroom desks, not arbitrary URL keywords. */
export function rssampTopicFor(site, topic = newsTopicFor(site)) {
  const configured = String(site.newsConfig?.rssampTopic || '').trim().toLowerCase();
  if (RSSAMP_TOPICS.has(configured)) return configured;
  const words = topicWords(topic);
  const text = words.join(' ');
  if (RSSAMP_TOPICS.has(text)) return text;
  if (/\b(politic|government|election|policy|law|legal)\b/.test(text)) return 'politics';
  if (/\b(business|startup|company|finance|market|stock|crypto|bitcoin|blockchain)\b/.test(text)) return 'business';
  if (/\b(health|medical|medicine|wellness|fitness|nutrition)\b/.test(text)) return 'health';
  if (/\b(climate|weather|environment|energy|sustainability)\b/.test(text)) return 'climate';
  if (/\b(science|biology|physics|chemistry|research|space|astronomy)\b/.test(text)) return 'science';
  if (/\b(food|cooking|recipe|restaurant|culinary)\b/.test(text)) return 'food';
  if (/\b(travel|tourism|hotel|airline)\b/.test(text)) return 'travel';
  if (/\b(sport|football|soccer|basketball|baseball|tennis)\b/.test(text)) return 'sport';
  if (/\b(film|movie|music|television|game|gaming|entertainment)\b/.test(text)) return 'entertainment';
  return 'technology';
}

function isAboutTopic(item, topic) {
  const text = `${item.title} ${item.summary}`.toLowerCase();
  const normalized = text.replace(/[^a-z0-9+#]+/g, ' ').replace(/\s+/g, ' ').trim();
  const title = item.title.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').replace(/\s+/g, ' ').trim();
  const phrase = plain(topic, 100).toLowerCase().replace(/[^a-z0-9+#]+/g, ' ').replace(/\s+/g, ' ').trim();
  const haystack = ` ${normalized} `;
  const headline = ` ${title} `;
  const terms = topicWords(topic);
  if (phrase && headline.includes(` ${phrase} `)) return true;
  if (phrase && terms.length > 1 && haystack.includes(` ${phrase} `)) return true;
  const aliases = TOPIC_ALIASES.get(phrase) || [];
  if (aliases.some((alias) => (alias.length <= 3 ? headline : haystack).includes(` ${alias} `))) return true;
  if (!terms.length) return false;
  const present = new Set(topicWords(terms.length === 1 ? title : normalized));
  const matches = terms.filter((word) => present.has(word)).length;
  return matches >= (terms.length <= 2 ? terms.length : Math.max(2, Math.ceil(terms.length * 0.6)));
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

async function fetchJson(fetchImpl, url, timeoutMs = 25000) {
  const response = await fetchImpl(url, {
    headers: { accept: 'application/json', 'user-agent': UA },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`source returned ${response.status}`);
  return response.json();
}

/** Read recent, public stories from the NicheDB news collection and RSSAmp topic feed. */
export async function fetchNewsSources(site, {
  fetchImpl = globalThis.fetch,
  cacheDir = null,
  maxAgeMs = 20 * HOUR,
  now = Date.now(),
  nichedbEndpoint = 'https://nichedb.dev/api/v1/search',
  rssampBase = 'https://rssamp.com/topics',
  extraItems = [],
} = {}) {
  const topic = newsTopicFor(site);
  if (!topic) return { topic, fetchedAt: new Date(now).toISOString(), items: [] };
  const file = cacheDir ? join(cacheDir, `news-sources-${hash(topic)}.json`) : null;
  const stale = file ? await readJson(file) : null;
  if (stale && now - Date.parse(stale.fetchedAt) < maxAgeMs) return stale;

  const q = encodeURIComponent(topic);
  const rssTopic = rssampTopicFor(site, topic);
  const urls = [
    `${nichedbEndpoint}?q=${q}&collection=news&limit=20`,
    `${rssampBase}/${encodeURIComponent(rssTopic)}/news.json?limit=100`,
  ];
  const responses = await Promise.allSettled(urls.map((url) => fetchJson(fetchImpl, url)));
  const ndbBody = responses[0].status === 'fulfilled' ? responses[0].value : null;
  const rssBody = responses[1].status === 'fulfilled' ? responses[1].value : null;
  const raw = [
    ...(ndbBody?.items || []).map((x) => ({ item: x, kind: 'nichedb' })),
    ...(rssBody?.items || []).map((x) => ({ item: x, kind: 'rssamp' })),
    // Keyword topic feeds (rssamp.com/topics/<keyword>), fetched once by the topics plugin.
    ...(Array.isArray(extraItems) ? extraItems : []).map((x) => ({ item: x, kind: 'rssamp' })),
  ];
  const seen = new Set();
  const items = raw
    .map(({ item, kind }, i) => normalizeSource(item, kind, i, now))
    .filter((x) => x && isAboutTopic(x, x.matchTopic || topic))
    .map(({ matchTopic, ...x }) => x)
    .filter((x) => x && !seen.has(x.url) && seen.add(x.url))
    .sort((a, b) => Date.parse(b.publishedAt || 0) - Date.parse(a.publishedAt || 0))
    .slice(0, 30)
    .map((item, i) => ({ ...item, id: `source-${i + 1}` }));
  const out = { topic, fetchedAt: new Date(now).toISOString(), items };
  if (!items.length && stale?.items?.length) return stale;
  if (file && items.length) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, `${JSON.stringify(out, null, 2)}\n`);
  }
  return out;
}

function validStory(value, sources, topic) {
  if (!value || typeof value !== 'object') return null;
  const ids = new Set(sources.map((s) => s.id));
  const title = plain(value.title, 140);
  const dek = plain(value.dek || value.description, 260);
  const summary = plain(value.summary || value.dek, 600);
  const sections = Array.isArray(value.sections) ? value.sections.slice(0, 5).map((section) => ({
    heading: plain(section?.heading || section?.title, 80),
    text: plain(section?.text || section?.body, 1400),
    citations: Array.isArray(section?.citations) ? [...new Set(section.citations.map(String).filter((id) => ids.has(id)))] : [],
  })).filter((section) => section.heading && section.text && section.citations.length) : [];
  const tags = Array.isArray(value.tags) ? [...new Set(value.tags.map((t) => plain(t, 30).toLowerCase()).filter(Boolean))].slice(0, 6) : [];
  if (!title || !dek || sections.length < 2) return null;
  if (!tags.length) tags.push(...topic.split(/[^a-z0-9]+/i).filter((t) => t.length > 2).slice(0, 4));
  return { title, dek, summary, sections, tags };
}

function fallbackStory(topic, sources) {
  const lead = sources[0];
  const facts = sources.slice(1, 4);
  const sections = [{
    heading: 'The report',
    text: lead.summary || `${lead.publisher} published “${lead.title}.” Read the source for the full report.`,
    citations: [lead.id],
  }];
  if (facts.length) sections.push({
    heading: 'What else is moving',
    text: facts.map((item) => `${item.publisher}: ${item.title}${item.summary ? `: ${item.summary}` : ''}`).join(' '),
    citations: facts.map((item) => item.id),
  });
  else sections.push({ heading: 'Follow the source', text: `The original report is linked below. This ${topic} desk adds sourced coverage as the feed updates.`, citations: [lead.id] });
  return {
    title: lead.title,
    dek: lead.summary || `The latest report from ${lead.publisher}, selected for ${topic}.`,
    summary: lead.summary || `${lead.publisher} reports: ${lead.title}.`,
    sections,
    tags: topic.split(/[^a-z0-9+#]+/i).filter((t) => t.length > 2).slice(0, 5),
    generated: false,
    provider: null,
    model: null,
  };
}

async function waitForGeneration(gapMs, sleep) {
  const wait = lastGenerationAt + gapMs - Date.now();
  if (wait > 0) await sleep(wait);
  lastGenerationAt = Date.now();
}

/** Build original copy from the supplied snippets only; cite each section by source id. */
export async function generateNewsStory({ site, topic, sources }) {
  // The house router must get a short chance on c0mpute before its paid fallbacks.
  process.env.C0MPUTE_TIMEOUT_MS ||= '12000';
  process.env.C0MPUTE_STALL_MS ||= '8000';
  const { generateObject } = await import('@profullstack/ai-providers');
  const compactSources = sources.slice(0, MAX_SOURCES).map(({ id, title, summary, publisher, url, publishedAt }) => ({
    id, title, summary: summary.slice(0, 500), publisher, url, publishedAt,
  }));
  const sourceIds = compactSources.map((source) => source.id);
  const jsonSchema = {
    type: 'object',
    additionalProperties: false,
    properties: {
      title: { type: 'string', minLength: 1, maxLength: 140 },
      dek: { type: 'string', minLength: 1, maxLength: 260 },
      summary: { type: 'string', minLength: 1, maxLength: 600 },
      sections: {
        type: 'array', minItems: 2, maxItems: 4,
        items: {
          type: 'object', additionalProperties: false,
          properties: {
            heading: { type: 'string', minLength: 1, maxLength: 80 },
            text: { type: 'string', minLength: 1, maxLength: 1400 },
            citations: { type: 'array', minItems: 1, items: { type: 'string', enum: sourceIds } },
          },
          required: ['heading', 'text', 'citations'],
        },
      },
      tags: { type: 'array', maxItems: 6, items: { type: 'string', maxLength: 30 } },
    },
    required: ['title', 'dek', 'summary', 'sections', 'tags'],
  };
  const schema = (value) => {
    const story = validStory(value, compactSources, topic);
    if (!story) throw new Error('Article needs a title, a dek, and at least two sections citing supplied source ids.');
    return story;
  };
  const response = await generateObject({
    name: 'SourceCitedNewsArticle',
    schema,
    jsonSchema,
    maxTokens: 1500,
    repairs: 1,
    system: [
      `You are the news editor for ${site}. Write a concise, original briefing about ${topic}.`,
      'Use only the supplied source records. Do not add facts, forecasts, quotes, market numbers, or dates that are not in those records.',
      'Do not copy source wording. Do not use Markdown or em dashes. Never invent or alter a URL.',
      'Use 2 to 4 sections. Cite at least one supplied id in every section. Keep the title under 100 characters and the dek under 180.',
    ].join(' '),
    user: JSON.stringify({ site, topic, sources: compactSources }),
  });
  return { value: response.object, provider: response.provider || null, model: response.model || null };
}

function articleSlug(title, signature) {
  const base = plain(title, 120).toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 64) || 'desk-briefing';
  return `${base}-${signature.slice(0, 6)}`;
}

async function fetchMostRead(site, history, {
  fetchImpl = globalThis.fetch,
  cacheDir = null,
  now = Date.now(),
} = {}) {
  const token = process.env.CRAWLPROOF_TOKEN;
  const file = cacheDir ? join(cacheDir, `news-most-read-${hash(site.name)}.json`) : null;
  const cached = file ? await readJson(file) : null;
  if (cached && now - Date.parse(cached.fetchedAt) < 6 * HOUR) return cached.items || [];
  if (!token || !site.crawlproof) return cached?.items || [];
  try {
    const url = `https://crawlproof.com/api/tracker/v1/stats?site=${encodeURIComponent(site.crawlproof)}&range=1w&who=humans`;
    const response = await fetchImpl(url, {
      headers: { accept: 'application/json', authorization: `Bearer ${token}`, 'user-agent': UA },
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) return cached?.items || [];
    const body = await response.json();
    const rows = body.pages || body.data?.pages || [];
    const byPath = new Map(history.map((article) => [new URL(article.url).pathname.replace(/\/$/, ''), article]));
    const items = rows.map((row) => {
      let path;
      try { path = new URL(row.page_path || row.label || row.path || row.url || row.page, site.url).pathname.replace(/\/$/, ''); } catch { return null; }
      const article = byPath.get(path);
      const reads = Number(row.value ?? row.pageviews ?? row.views ?? row.count ?? 0);
      return article && reads > 0 ? { slug: article.slug, title: article.title, url: article.url, reads } : null;
    }).filter(Boolean).sort((a, b) => b.reads - a.reads).slice(0, 5);
    if (file) {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(file, `${JSON.stringify({ fetchedAt: new Date(now).toISOString(), items }, null, 2)}\n`);
    }
    return items;
  } catch { return cached?.items || []; }
}

/** Fetch source material, generate/carry forward today's story, and retain recent article pages. */
export async function fetchNews(site, {
  fetchImpl = globalThis.fetch,
  cacheDir = null,
  now = Date.now(),
  sourceMaxAgeMs = 20 * HOUR,
  articleMaxAgeMs = 24 * HOUR,
  generationGapMs = 1500,
  sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  generateStory = generateNewsStory,
  extraItems = [],
} = {}) {
  const configuredAge = Number(site.newsConfig?.articleMaxAgeHours);
  if (Number.isFinite(configuredAge) && configuredAge > 0) articleMaxAgeMs = Math.min(168, configuredAge) * HOUR;
  const fetched = await fetchNewsSources(site, { fetchImpl, cacheDir, maxAgeMs: sourceMaxAgeMs, now, extraItems });
  const sources = fetched.items || [];
  const topic = fetched.topic || newsTopicFor(site);
  if (!sources.length) return { topic, fetchedAt: fetched.fetchedAt, article: null, articles: [], sources: [], mostRead: [] };

  const currentSources = sources.slice(0, MAX_SOURCES);
  const sourceSignature = hash(currentSources.map((x) => x.url).join('\n'));
  const cacheFile = cacheDir ? join(cacheDir, `news-current-${hash(site.name)}.json`) : null;
  const current = cacheFile ? await readJson(cacheFile) : null;
  let article = null;
  if (current?.article && current.generatorVersion === ARTICLE_GENERATOR_VERSION && current.sourceSignature === sourceSignature && now - Date.parse(current.generatedAt) < articleMaxAgeMs) {
    article = current.article;
  } else {
    let generated = null;
    if (generateStory) {
      try {
        await waitForGeneration(generationGapMs, sleep);
        generated = await generateStory({ site: site.title || site.name, topic, sources: currentSources });
      } catch { generated = null; }
    }
    const parsed = validStory(generated?.value || generated, currentSources, topic);
    const content = parsed || (current?.article && current.generatorVersion === ARTICLE_GENERATOR_VERSION && now - Date.parse(current.generatedAt) < 7 * 24 * HOUR
      ? current.article
      : fallbackStory(topic, currentSources));
    const madeByModel = Boolean(parsed);
    article = {
      ...content,
      slug: articleSlug(content.title, sourceSignature),
      sourceSignature,
      topic,
      createdAt: madeByModel ? new Date(now).toISOString() : (current?.article?.createdAt || new Date(now).toISOString()),
      generated: madeByModel || Boolean(content.generated),
      provider: madeByModel ? (generated?.provider || null) : (content.provider || null),
      model: madeByModel ? (generated?.model || null) : (content.model || null),
      sources: currentSources,
      related: sources.slice(MAX_SOURCES, MAX_SOURCES + 6),
    };
    if (cacheFile) {
      await mkdir(cacheDir, { recursive: true });
      await writeFile(cacheFile, `${JSON.stringify({ generatorVersion: ARTICLE_GENERATOR_VERSION, generatedAt: new Date(now).toISOString(), sourceSignature, article }, null, 2)}\n`);
    }
  }

  article.url = new URL(`news/${article.slug}/`, site.url).href;
  const historyFile = cacheDir ? join(cacheDir, `news-history-${hash(site.name)}.json`) : null;
  const prior = historyFile ? await readJson(historyFile) : null;
  const cutoff = now - HISTORY_DAYS * 24 * HOUR;
  const history = [article, ...(prior?.articles || [])]
    .filter((item, index, all) => Date.parse(item.createdAt || 0) >= cutoff && all.findIndex((x) => x.slug === item.slug) === index)
    .slice(0, HISTORY_LIMIT);
  if (historyFile) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(historyFile, `${JSON.stringify({ updatedAt: new Date(now).toISOString(), articles: history }, null, 2)}\n`);
  }
  const mostRead = await fetchMostRead(site, history, { fetchImpl, cacheDir, now });
  return {
    topic,
    fetchedAt: fetched.fetchedAt,
    article,
    articles: history.map((item) => ({ ...item, url: new URL(`news/${item.slug}/`, site.url).href })),
    sources,
    mostRead,
  };
}

function dateLabel(value) {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' }).format(d) + ' UTC' : 'Recently';
}

/** News tape from the real source feed. */
export function newsTickerHtml(news) {
  const items = (news.sources || []).slice(0, 6);
  if (!items.length) return '';
  return `<section class="wl-news-ticker stack" aria-label="Latest updates"><p class="waitlist-kicker"><span class="badge">Live desk</span> Updated ${esc(dateLabel(news.fetchedAt))}</p><ol role="list">${items.map((item) => `<li><time datetime="${esc(item.publishedAt || news.fetchedAt)}">${esc(dateLabel(item.publishedAt))}</time> <a href="${esc(item.url)}" rel="noopener">${esc(item.title)}</a><small>${esc(item.publisher)}</small></li>`).join('')}</ol></section>`;
}

function tagsHtml(tags) {
  return `<ul class="wl-news-tags" aria-label="Topics" role="list">${tags.map((tag) => `<li><span class="badge">${esc(tag)}</span></li>`).join('')}</ul>`;
}

/** A separate list, captured through the same double-opt-in API and kept apart from waitlist signups. */
export function newsNewsletterHtml(site) {
  const dn = `${site.dn}.news`;
  return `<section class="wl-newsletter card stack" aria-labelledby="news-letter"><p class="waitlist-kicker"><span class="badge">Email roundup</span></p><h2 id="news-letter">Stay close to ${esc(site.title)}</h2><p>Get a concise roundup of new stories from this desk. Confirm your address to subscribe.</p><waitlist-form dn="${esc(dn)}" api="${esc(site.api)}" button="Subscribe"><form class="stack" method="post" action="${esc(site.api)}/api/waitlist"><label for="wl-news-email">Email</label><div class="field-group"><input id="wl-news-email" name="email" type="email" autocomplete="email" required><button type="submit">Subscribe</button></div></form></waitlist-form></section>`;
}

export function newsIndexBody(site, news) {
  const article = news.article;
  if (!article) {
    const mostRead = news.mostRead?.length
      ? `<ol>${news.mostRead.map((x) => `<li><a href="${esc(x.url)}">${esc(x.title)}</a> <small>${Number(x.reads).toLocaleString()} reads</small></li>`).join('')}</ol>`
      : '<p class="muted">Reader counts will appear as people open stories on this desk.</p>';
    const briefings = news.articles?.length
      ? `<ol>${news.articles.map((item) => `<li><a href="${esc(item.url)}">${esc(item.title)}</a> <small>${esc(dateLabel(item.createdAt))}</small></li>`).join('')}</ol>`
      : '<p class="muted">No fresh reports yet. This desk will publish when its sources have relevant updates.</p>';
    return `<header class="waitlist-hero stack"><p class="waitlist-kicker"><span class="badge">${esc(news.topic)} desk</span></p><h1>${esc(site.title)} news</h1><p>Source-backed coverage for ${esc(news.topic)} will appear when this desk has fresh items.</p></header>
      ${newsTickerHtml(news)}
      <div class="grid" data-columns="2"><section class="card stack" aria-labelledby="most-read"><h2 id="most-read">Most read this week</h2>${mostRead}</section><section class="card stack" aria-labelledby="related-stories"><h2 id="related-stories">Related stories</h2><p class="muted">Related coverage will appear as this desk adds fresh reports.</p></section></div>
      ${topicsHtml(site, news.backfill, { id: 'news-small-web' })}
      ${newsNewsletterHtml(site)}
      <section class="stack" aria-labelledby="all-stories"><h2 id="all-stories">Recent briefings</h2>${briefings}</section>`;
  }
  const mostRead = news.mostRead?.length
    ? `<ol>${news.mostRead.map((x) => `<li><a href="${esc(x.url)}">${esc(x.title)}</a> <small>${Number(x.reads).toLocaleString()} reads</small></li>`).join('')}</ol>`
    : '<p class="muted">Reader counts will appear as people open stories on this desk.</p>';
  const related = article.related?.length
    ? `<ul class="wl-news-related" role="list">${article.related.slice(0, 5).map((x) => `<li><a href="${esc(x.url)}" rel="noopener">${esc(x.title)}</a><small>${esc(x.publisher)}</small></li>`).join('')}</ul>`
    : '';
  return `<header class="waitlist-hero stack"><p class="waitlist-kicker"><span class="badge">${esc(news.topic)} desk</span></p><h1>${esc(site.title)} news</h1><p>Original, source-linked briefings and the reporting behind them.</p></header>
    ${newsTickerHtml(news)}
    <article class="wl-news-feature card stack" data-pit-result data-pit-tools="vote share" data-url="${esc(article.url)}" data-title="${esc(article.title)}" data-host="${esc(site.host)}" data-q="${esc(news.topic)}" data-tab="news"><p class="waitlist-kicker"><span class="badge">Featured briefing</span> ${esc(dateLabel(article.createdAt))}</p><h2><a href="${esc(article.url)}">${esc(article.title)}</a></h2><p class="waitlist-tagline">${esc(article.dek)}</p>${tagsHtml(article.tags)}<a class="button" href="${esc(article.url)}">Read the article</a></article>
    <div class="grid" data-columns="2"><section class="card stack" aria-labelledby="most-read"><h2 id="most-read">Most read this week</h2>${mostRead}</section><section class="card stack" aria-labelledby="related-stories"><h2 id="related-stories">Related stories</h2>${related || '<p class="muted">More related coverage is coming with the next source update.</p>'}</section></div>
    ${topicsHtml(site, news.backfill, { id: 'news-small-web' })}
    ${newsNewsletterHtml(site)}
    <section class="stack" aria-labelledby="all-stories"><h2 id="all-stories">Recent briefings</h2><ol>${news.articles.map((item) => `<li><a href="${esc(item.url)}">${esc(item.title)}</a> <small>${esc(dateLabel(item.createdAt))}</small></li>`).join('')}</ol></section>`;
}

function sourcesHtml(sources) {
  return `<section class="wl-news-sources stack" aria-labelledby="sources"><h2 id="sources">Sources</h2><ol>${sources.map((source, i) => `<li id="source-${esc(source.id)}"><a href="${esc(source.url)}" rel="noopener">${esc(source.title)}</a><small>${esc(source.publisher)}${source.publishedAt ? ` · ${esc(dateLabel(source.publishedAt))}` : ''}</small></li>`).join('')}</ol></section>`;
}

export function newsArticleBody(site, news, article) {
  const parts = article.sections.map((section) => `<section class="stack" aria-labelledby="section-${esc(section.heading.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}"><h2 id="section-${esc(section.heading.toLowerCase().replace(/[^a-z0-9]+/g, '-'))}">${esc(section.heading)}</h2><p>${esc(section.text)} ${section.citations.map((id) => `<a class="wl-news-citation" href="#source-${esc(id)}" aria-label="Source ${esc(id.replace('source-', ''))}">[${esc(id.replace('source-', ''))}]</a>`).join(' ')}</p></section>`).join('');
  const related = `<section class="card stack" aria-labelledby="related"><h2 id="related">Related stories</h2>${article.related?.length
    ? `<ul class="wl-news-related" role="list">${article.related.slice(0, 5).map((item) => `<li><a href="${esc(item.url)}" rel="noopener">${esc(item.title)}</a><small>${esc(item.publisher)}</small></li>`).join('')}</ul>`
    : '<p class="muted">Related coverage will appear as this desk adds sources.</p>'}</section>`;
  const reads = `<section class="card stack" aria-labelledby="most-read"><h2 id="most-read">Most read this week</h2>${news.mostRead?.length
    ? `<ol>${news.mostRead.map((item) => `<li><a href="${esc(item.url)}">${esc(item.title)}</a> <small>${Number(item.reads).toLocaleString()} reads</small></li>`).join('')}</ol>`
    : '<p class="muted">Reader counts will appear as people open stories on this desk.</p>'}</section>`;
  return `<header class="waitlist-hero stack"><p class="waitlist-kicker"><a href="${esc(new URL('news/', site.url).href)}">${esc(site.title)} news</a> <span class="badge">${esc(news.topic)}</span></p><h1>${esc(article.title)}</h1><p class="waitlist-tagline">${esc(article.dek)}</p><p class="muted">Updated ${esc(dateLabel(article.createdAt))} · ${article.generated ? 'AI-assisted, source checked' : 'Source briefing'}</p>${tagsHtml(article.tags)}</header>
    ${newsTickerHtml(news)}
    <article class="wl-news-article stack" data-pit-result data-pit-tools="vote share" data-url="${esc(article.url)}" data-title="${esc(article.title)}" data-host="${esc(site.host)}" data-q="${esc(news.topic)}" data-tab="news">${parts}</article>
    ${sourcesHtml(article.sources)}
    <comments-board compact dn="${esc(site.dn)}" api="${esc(site.api)}" item="${esc(article.url)}" subject="${esc(`Re: ${article.title}`.slice(0, 120))}" feed></comments-board>
    ${related}${reads}${newsNewsletterHtml(site)}`;
}

export function newsStructuredData(site, article) {
  const graph = {
    '@context': 'https://schema.org',
    '@type': 'NewsArticle',
    headline: article.title,
    description: article.dek,
    datePublished: article.createdAt,
    dateModified: article.createdAt,
    mainEntityOfPage: article.url,
    articleSection: article.tags,
    isBasedOn: article.sources.map((source) => ({ '@type': 'CreativeWork', name: source.title, url: source.url, publisher: { '@type': 'Organization', name: source.publisher } })),
    publisher: { '@type': 'Organization', name: site.title, url: site.url },
  };
  return `<script type="application/ld+json">${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>`;
}

export function newsCollectionStructuredData(site, news) {
  const graph = {
    '@context': 'https://schema.org',
    '@type': 'CollectionPage',
    name: `${site.title} news`,
    url: new URL('news/', site.url).href,
    about: news.topic,
    mainEntity: { '@type': 'ItemList', itemListElement: news.articles.map((article, i) => ({ '@type': 'ListItem', position: i + 1, url: article.url, name: article.title })) },
  };
  return `<script type="application/ld+json">${JSON.stringify(graph).replace(/</g, '\\u003c')}</script>`;
}

export function resetNewsGenerationThrottle() { lastGenerationAt = 0; }
