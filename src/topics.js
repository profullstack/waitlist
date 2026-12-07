/**
 * Topic backfill from RSSAmp: rssamp.com/topics/<keyword> lists recent posts from
 * every feed in the directory that covers a keyword (blogs, podcasts, news,
 * video), with a JSON Feed at /topics/<keyword>.json and per-kind feeds such as
 * /topics/<keyword>/podcasts.json. A waitlist site has no content of its own
 * yet, so this is what fills it: the small web on the name's subject.
 *
 * Which keyword: a site's searchQuery ("jokes humor") is often not a topic
 * RSSAmp knows (a phrase 404s), but its words usually are. The phrase is tried
 * first, then the words from least to most common, skipping words so common
 * they say nothing about the niche ("news", "world"), until there are enough
 * items. `"topics": {"slugs": ["git"]}` in sites.json pins the choice.
 */
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { esc } from './seo.js';

const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';
const HOUR = 60 * 60 * 1000;
/** Enough posts that the section reads as a living page, not a stub. */
const ENOUGH_ITEMS = 20;
const MAX_TOPICS = 3;
/** A word covered by more feeds than this is too general to stand for a niche. */
const MAX_FEEDS = 3000;
const STOP = new Set(['and', 'for', 'the', 'with', 'from', 'about', 'into', 'news', 'help', 'list', 'lists', 'links', 'services', 'world', 'local', 'public', 'web']);

export const TOPICS_BASE = 'https://rssamp.com/topics';

/** "Jokes & Humor" -> "jokes-humor", the slug RSSAmp's topic URLs use. */
export const topicSlug = (value) => String(value ?? '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9+#]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

/** The `topics` settings from sites.json: `"topics": {"slugs": ["humor"], "limit": 8}` or `false`. */
export function topicsConfig(raw) {
  const t = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const list = Array.isArray(raw) ? raw : Array.isArray(t.slugs) ? t.slugs : [];
  const limit = Number(t.limit);
  return {
    enabled: raw !== false && t.enabled !== false,
    slugs: [...new Set(list.map(topicSlug).filter(Boolean))].slice(0, MAX_TOPICS),
    limit: Number.isFinite(limit) && limit > 0 ? Math.min(Math.floor(limit), 24) : 8,
  };
}

/** The phrase the site is about, then its distinctive words, as topic slugs (best first). */
export function topicCandidates(site) {
  const phrase = String(site.newsConfig?.topic || site.searchQuery || (site.keywords || []).slice(0, 3).join(' ') || '').trim();
  const slug = topicSlug(phrase);
  const parts = slug.split('-');
  const words = parts.filter((w) => w.length > 2 && !STOP.has(w));
  if (parts.length < 2) return { phrase: slug, pairs: [], words: [] };
  // Adjacent pairs keep meaning that single words lose: "harm reduction", "command line".
  const pairs = parts.length > 2 ? parts.slice(0, -1).map((w, i) => `${w}-${parts[i + 1]}`)
    .filter((p) => p.split('-').every((w) => w.length > 1 && !STOP.has(w))).slice(0, 4) : [];
  return { phrase: slug, pairs, words: [...new Set(words)].slice(0, 5) };
}

/** Does the post mention the topic? Every word of it, loosely stemmed ("oranges" ~ "orange"). */
export function mentions(item, slug) {
  const text = ` ${`${item.title} ${item.summary}`.toLowerCase().replace(/[^a-z0-9+#]+/g, ' ')} `;
  return slug.split('-').filter(Boolean).every((w) => {
    const stem = w.length > 4 ? w.replace(/(ies|es|s)$/, '') : w;
    return text.includes(` ${stem}`);
  });
}

const plain = (value, max) => String(value ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'").replace(/&lt;/gi, '<').replace(/&gt;/gi, '>')
  .replace(/&nbsp;/gi, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(Math.min(parseInt(n, 16), 0x10ffff)))
  .replace(/\s+/g, ' ').trim().slice(0, max);

/** The sites are in English: skip broken encodings and titles mostly in another script. */
function readable(title) {
  if (title.includes('\uFFFD')) return false;
  const letters = title.match(/\p{L}/gu) || [];
  const latin = letters.filter((c) => /\p{Script=Latin}/u.test(c)).length;
  return letters.length > 0 && latin / letters.length >= 0.9;
}

function safeUrl(value) {
  try { const u = new URL(String(value)); return ['http:', 'https:'].includes(u.protocol) ? u.href : null; } catch { return null; }
}

const isSponsored = (item) => Boolean(item?._crawlproof) || /^tag:crawlproof\.com/i.test(String(item?.id || '')) ||
  (Array.isArray(item?.tags) && item.tags.some((tag) => String(tag).toLowerCase() === 'sponsored'));

/** One JSON Feed item as the section renders it, or null when it is unusable. */
export function topicItem(item, now = Date.now()) {
  const url = safeUrl(item?.url || item?.external_url);
  const title = plain(item?.title, 180);
  const date = new Date(item?.date_published || item?.date_modified || 0);
  if (!url || !title || !readable(title) || isSponsored(item) || Number.isNaN(date.getTime()) || date.getTime() <= 0 || date.getTime() > now + 15 * 60 * 1000) return null;
  const meta = item._rssamplifier || {};
  return {
    url,
    title,
    summary: plain(item.summary || item.content_text, 280),
    publisher: plain(meta.feed_title || item.authors?.[0]?.name || new URL(url).hostname.replace(/^www\./, ''), 100),
    feedPage: safeUrl(meta.feed_page),
    publishedAt: date.toISOString(),
  };
}

async function readJson(path) {
  try { return JSON.parse(await readFile(path, 'utf8')); } catch { return null; }
}

/** One topic feed: { slug, feeds, items } with feeds = how many directory feeds cover it (0 if unknown). */
async function topicFeed(fetchImpl, base, slug, kind = '') {
  try {
    const r = await fetchImpl(`${base}/${encodeURIComponent(slug)}${kind ? `/${kind}` : ''}.json`, {
      headers: { accept: 'application/feed+json, application/json', 'user-agent': UA },
      signal: AbortSignal.timeout(20000),
    });
    if (!r.ok) return { slug, feeds: 0, items: [] };
    const body = await r.json();
    const feeds = Number(String(body?.description || '').match(/from the ([\d,]+) feeds?/)?.[1]?.replace(/,/g, '')) || 0;
    return { slug, feeds, items: Array.isArray(body?.items) ? body.items : [] };
  } catch { return { slug, feeds: 0, items: [] }; }
}

const byDate = (a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt);

/**
 * Newest first across topics. A topic feed is every recent post from feeds that
 * cover the word, and those feeds post about other things too, so posts that
 * mention it come first; the rest only fill in when fewer than 3 do.
 */
function merge(groups, now, limit) {
  const seen = new Set();
  const all = groups.flatMap((g) => g.items.map((item) => {
    const x = topicItem(item, now);
    return x && { ...x, onTopic: mentions(x, g.slug) };
  })).filter((x) => x && !seen.has(x.url) && seen.add(x.url)).sort(byDate);
  const on = all.filter((x) => x.onTopic);
  // At most two posts from one feed, so a daily poster does not fill the list.
  const per = new Map();
  return (on.length >= 3 ? on : all).filter((x) => {
    const n = per.get(x.publisher) || 0;
    per.set(x.publisher, n + 1);
    return n < 2;
  }).slice(0, limit).map(({ onTopic, ...x }) => x);
}

/**
 * Recent posts and podcast episodes on the site's subject from RSSAmp topics,
 * cached per site. Never throws; an empty result keeps yesterday's.
 *
 * Returns { topics: [{ slug, feeds, url }], items, podcasts, raw, fetchedAt }:
 * `raw` is the JSON Feed items (for the news desk's source pool).
 */
export async function fetchTopics(site, {
  fetchImpl = globalThis.fetch,
  cacheDir = null,
  maxAgeMs = 20 * HOUR,
  now = Date.now(),
  base = TOPICS_BASE,
} = {}) {
  const cfg = site.topicsConfig || topicsConfig(site.topics);
  const empty = { topics: [], items: [], podcasts: [], raw: [], fetchedAt: new Date(now).toISOString() };
  const { phrase, pairs, words } = topicCandidates(site);
  const key = cfg.slugs.length ? cfg.slugs.join(',') : `${phrase}|${pairs.join(',')}|${words.join(',')}`;
  if (!key || key === '||') return empty;
  const file = cacheDir ? join(cacheDir, `topics-v1-${createHash('sha256').update(key).digest('hex').slice(0, 16)}.json`) : null;
  const stale = file ? await readJson(file) : null;
  if (stale && now - Date.parse(stale.fetchedAt) < maxAgeMs) return stale;

  const chosen = [];
  if (cfg.slugs.length) {
    chosen.push(...(await Promise.all(cfg.slugs.map((slug) => topicFeed(fetchImpl, base, slug)))).filter((t) => t.items.length));
  } else {
    const first = phrase ? await topicFeed(fetchImpl, base, phrase) : { items: [] };
    if (first.items.length) chosen.push(first);
    if (first.items.length < ENOUGH_ITEMS && (pairs.length || words.length)) {
      // Pairs before single words, and rarest first within each: "gambling" says
      // more about help.gambling than "addiction" does.
      const usable = (list) => list.filter((t) => t.items.length && (!t.feeds || t.feeds <= MAX_FEEDS))
        .sort((a, b) => (a.feeds || MAX_FEEDS) - (b.feeds || MAX_FEEDS));
      const [p, w] = await Promise.all([pairs, words].map((list) => Promise.all(list.map((slug) => topicFeed(fetchImpl, base, slug)))));
      const rest = [...usable(p), ...usable(w)];
      let total = first.items.length;
      for (const t of rest) {
        if (chosen.length >= MAX_TOPICS || total >= ENOUGH_ITEMS) break;
        chosen.push(t);
        total += t.items.length;
      }
    }
  }
  if (!chosen.length) return stale || empty;
  const casts = await Promise.all(chosen.map((t) => topicFeed(fetchImpl, base, t.slug, 'podcasts')));
  // Each raw item says which topic it came from, so the news desk judges it against that word.
  const raw = chosen.flatMap((t) => t.items.map((item) => ({ ...item, _topic: t.slug.replace(/-/g, ' ') }))).filter((item) => !isSponsored(item));
  const out = {
    topics: chosen.map((t) => ({ slug: t.slug, feeds: t.feeds, url: `${base}/${t.slug}` })),
    podcasts: merge(casts, now, Math.min(cfg.limit, 6)),
    raw,
    fetchedAt: new Date(now).toISOString(),
  };
  // Episodes show under Podcasts, so the posts list leaves them out.
  const episodes = new Set(out.podcasts.map((x) => x.url));
  out.items = merge(chosen.map((t) => ({ ...t, items: t.items.filter((item) => !episodes.has(topicItem(item, now)?.url)) })), now, cfg.limit);
  if (!out.items.length && stale?.items?.length) return stale;
  if (file && out.items.length) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, `${JSON.stringify(out, null, 2)}\n`);
  }
  return out;
}

const day = (iso) => new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(iso));

function listHtml(items) {
  return `<ul role="list" class="wl-topics-list stack" data-space="sm">${items.map((x) => `<li data-pit-result data-url="${esc(x.url)}" data-title="${esc(x.title)}" data-tab="web"><a href="${esc(x.url)}" rel="noopener"><strong>${esc(x.title)}</strong></a> <small class="muted">${x.feedPage ? `<a href="${esc(x.feedPage)}" rel="noopener">${esc(x.publisher)}</a>` : esc(x.publisher)} · <time datetime="${esc(x.publishedAt)}">${esc(day(x.publishedAt))}</time></small></li>`).join('')}</ul>`;
}

/**
 * "From the small web": the backfill section. `id` keeps two copies on one page
 * apart; `heading` is h2 on the home page, h2 under the news desk too.
 */
export function topicsHtml(s, t, { id = 'small-web' } = {}) {
  if (!t?.items?.length) return '';
  const names = t.topics.map((x) => `<a href="${esc(x.url)}" rel="noopener">${esc(x.slug.replace(/-/g, ' '))}</a>`).join(', ');
  const main = t.topics[0];
  return `<section class="wl-topics stack" aria-labelledby="${esc(id)}"><h2 id="${esc(id)}">From the small web</h2>
    <p class="muted">Independent blogs and podcasts covering ${names}, via <a href="https://rssamp.com" rel="noopener">RSSAmp</a>, while ${esc(s.title)} gets built.</p>
    <div class="grid" data-columns="2">
      <section class="card stack" aria-labelledby="${esc(id)}-posts"><h3 id="${esc(id)}-posts">Latest posts</h3>${listHtml(t.items)}</section>
      ${t.podcasts?.length ? `<section class="card stack" aria-labelledby="${esc(id)}-podcasts"><h3 id="${esc(id)}-podcasts">Podcasts</h3>${listHtml(t.podcasts)}</section>` : ''}
    </div>
    <p><a href="${esc(main.url)}" rel="noopener">More on ${esc(main.slug.replace(/-/g, ' '))} at RSSAmp</a> · <a href="${esc(`${main.url}.rss`)}" rel="noopener">RSS</a></p>
  </section>`;
}
