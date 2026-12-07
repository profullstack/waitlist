/**
 * The `search` plugin: every pit.world search tab (All, News, Videos, Live, ...)
 * for the site's own keywords, rendered as static pages in the site's look at
 * build time (server-side, no client fetch), so crawlers and answer engines read
 * the results:
 *
 *   /search/                 All, recommended order (pit.world's own, vote-reranked)
 *   /search/<tab>/           one tab
 *   /search/<tab>/recent/    newest first
 *   /search/<tab>/trending/  votes + rank, decayed by age
 *
 * Every page has its own title, description, canonical, Open Graph card (og.png
 * per tab), JSON-LD (CollectionPage + ItemList + BreadcrumbList) and is listed in
 * sitemap.xml, llms.txt and search.json. Tabs that come back empty get no page.
 * Results are cached on disk per (query, tab), so the daily rebuild searches at
 * most once a day per tab (slow-moving tabs once a week), paced under pit.world's
 * per-IP limit. Nothing here throws: a failed tab keeps its last good results.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { esc, clip, headTags, paletteFor } from './seo.js';
import { keywordsFor } from './plugins.js';

const H = 3600_000;

/** The tabs, in pit.world's order. `maxAge` is how long a cached tab is good for at least. */
export const TABS = [
  { id: 'web', label: 'All', type: 'WebPage', maxAge: 20 * H },
  { id: 'news', label: 'News', type: 'NewsArticle', maxAge: 20 * H },
  { id: 'videos', label: 'Videos', type: 'VideoObject', maxAge: 20 * H },
  { id: 'live', label: 'Live', type: 'VideoObject', maxAge: 20 * H },
  { id: 'images', label: 'Images', type: 'ImageObject', maxAge: 144 * H },
  { id: 'music', label: 'Music', type: 'MusicRecording', maxAge: 144 * H },
  { id: 'podcasts', label: 'Podcasts', type: 'PodcastSeries', maxAge: 20 * H },
  { id: 'blogs', label: 'Blogs', type: 'BlogPosting', maxAge: 20 * H },
  { id: 'social', label: 'Social', type: 'SocialMediaPosting', maxAge: 20 * H },
  { id: 'books', label: 'Books', type: 'Book', maxAge: 144 * H },
  { id: 'scholar', label: 'Scholar', type: 'ScholarlyArticle', maxAge: 144 * H },
  { id: 'shopping', label: 'Shopping', type: 'Product', maxAge: 144 * H },
  { id: 'places', label: 'Places', type: 'Place', maxAge: 144 * H },
  { id: 'mcps', label: 'MCPs', type: 'SoftwareApplication', maxAge: 144 * H },
];

export const SORTS = [
  { id: 'recommended', label: 'Recommended' },
  { id: 'recent', label: 'Recent' },
  { id: 'trending', label: 'Trending' },
];

const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';

/** Path of a tab (and sort) under the site root: '' | 'search/' | 'search/news/recent/'. */
export function tabPath(tab, sort = 'recommended') {
  const base = tab === 'web' ? 'search/' : `search/${tab}/`;
  return sort === 'recommended' ? base : `${base}${sort}/`;
}

/** Words that make a poor search on their own: Usenet hierarchy labels and filler. */
const WEAK = new Set(['comp', 'alt', 'sci', 'rec', 'soc', 'talk', 'misc', 'news', 'whatever', 'yeah', 'pit', 'agent', 'indie', 'from', 'since', 'every', 'way', 'what', 'who', 'how', 'out', 'one', 'still', 'more', 'less', 'just', 'like', 'about']);

/** The query every tab searches: searchQuery, else resourcesQuery, else three strong keywords. */
export function searchQuery(s) {
  if (s.searchQuery || s.resourcesQuery) return s.searchQuery || s.resourcesQuery;
  const kw = keywordsFor(s);
  const strong = kw.filter((w) => !WEAK.has(w));
  return (strong.length ? strong : kw).slice(0, 3).join(' ');
}

function safeUrl(u, base) {
  try {
    const url = new URL(String(u || ''), base);
    return /^https?:$/.test(url.protocol) ? url.href : null;
  } catch { return null; }
}

/** One API hit -> the fields we render. null when it has no safe URL. */
export function normalizeHit(x) {
  const url = safeUrl(x?.url);
  if (!url || !/^https?:\/\//.test(String(x.url))) return null;
  const str = (v, n) => (v == null || v === '' ? undefined : clip(String(v).replace(/\s+/g, ' '), n));
  const thumb = x.thumbnail ? safeUrl(x.thumbnail, 'https://pit.world/') : null;
  const hit = {
    url,
    title: str(x.title, 160) || url,
    host: str(x.host, 80) || new URL(url).hostname.replace(/^www\./, ''),
    summary: str(x.description || x.snippet || x.about, 300),
    thumbnail: thumb && thumb.startsWith('https:') ? thumb : undefined,
    date: str(x.date, 40),
    duration: str(x.duration, 20),
    channel: str(x.channel, 80),
    author: str(x.author, 160),
    extra: str(x.extra, 80),
    // pit.world's signed Share link for this hit (its own page there).
    share: typeof x.share === 'string' && x.share.startsWith('https://pit.world/share?') ? x.share : undefined,
  };
  for (const k of Object.keys(hit)) if (hit[k] === undefined) delete hit[k];
  return hit;
}

let lastCall = 0;
const sleepReal = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * One tab's results for a site: { tab, query, fetchedAt, provider, results }.
 * Cached on disk by (query, tab); a failed search returns the stale copy, or no results.
 */
export async function fetchTab(s, tab, {
  fetchImpl = globalThis.fetch, cacheDir = null, maxAgeMs = 20 * H, now = Date.now(), n = 20,
  endpoint = 'https://pit.world/api/search', gapMs = 0, sleep = sleepReal,
} = {}) {
  const t = TABS.find((x) => x.id === tab) || TABS[0];
  const q = searchQuery(s);
  const empty = { tab: t.id, query: q, fetchedAt: new Date(now).toISOString(), provider: null, results: [] };
  if (!q) return empty;
  const key = createHash('sha256').update(`${q}\0${t.id}`).digest('hex').slice(0, 16);
  const cacheFile = cacheDir ? join(cacheDir, `search-${key}.json`) : null;
  let stale = null;
  if (cacheFile) {
    try {
      const c = JSON.parse(await readFile(cacheFile, 'utf8'));
      if (now - Date.parse(c.fetchedAt) < Math.max(maxAgeMs, t.maxAge)) return c;
      stale = c;
    } catch { /* not cached */ }
  }
  let out = null;
  for (let attempt = 0; attempt < 3 && !out; attempt++) {
    const wait = lastCall + gapMs - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    try {
      const r = await fetchImpl(`${endpoint}?q=${encodeURIComponent(q)}&t=${t.id}&n=${n}`, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(30000) });
      if (r.status === 429) {
        const ra = Number(r.headers?.get?.('retry-after')) || 30;
        await sleep(Math.min(ra, 60) * 1000);
        continue;
      }
      if (!r.ok) break;
      const body = await r.json();
      if (!Array.isArray(body.results)) break;
      const seen = new Set();
      const results = [...(t.id === 'web' ? body.featured || [] : []), ...body.results]
        .map(normalizeHit)
        .filter((h) => h && !seen.has(h.url) && seen.add(h.url));
      out = { tab: t.id, query: q, fetchedAt: new Date(now).toISOString(), provider: body.provider || null, results };
    } catch {
      break;
    }
  }
  if (!out) return stale || empty;
  if (!out.results.length && stale?.results?.length) return stale;
  if (cacheFile) { await mkdir(cacheDir, { recursive: true }); await writeFile(cacheFile, JSON.stringify(out, null, 2)); }
  return out;
}

/** pit.world vote tallies for result URLs: Map url -> { up, down, score }. Never throws. */
export async function fetchVotes(urls, { fetchImpl = globalThis.fetch, endpoint = 'https://pit.world/api/votes' } = {}) {
  const out = new Map();
  const list = [...new Set(urls)];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      const qs = chunk.map((u) => `item=${encodeURIComponent(`result:${u}`)}`).join('&');
      const r = await fetchImpl(`${endpoint}?${qs}`, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
      if (!r.ok) continue;
      const body = await r.json();
      (body.items || []).forEach((it, j) => {
        const u = chunk[j];
        if (u && (it.up || it.down)) out.set(u, { up: it.up | 0, down: it.down | 0, score: Number(it.score) || 0 });
      });
    } catch { /* votes are a bonus */ }
  }
  return out;
}

/** A hit's date as ms, or null. A bare year counts as Jan 1 of that year. */
export function hitTime(h) {
  if (!h?.date) return null;
  const d = String(h.date).trim();
  if (/^\d{4}$/.test(d)) return Date.UTC(Number(d), 0, 1);
  const t = Date.parse(d);
  return Number.isFinite(t) ? t : null;
}

/**
 * Order hits: recommended keeps pit.world's order (already vote-reranked);
 * recent is newest first (undated last, in their order); trending is
 * (1 + net votes + rank bonus) / (age in days + 2)^1.2, so new and voted-up rise.
 */
export function sortHits(hits, sort, votes = new Map(), now = Date.now()) {
  const list = hits.map((h, i) => ({ h, i }));
  if (sort === 'recent') {
    return list.sort((a, b) => (hitTime(b.h) ?? -Infinity) - (hitTime(a.h) ?? -Infinity) || a.i - b.i).map((x) => x.h);
  }
  if (sort === 'trending') {
    const n = hits.length || 1;
    const score = ({ h, i }) => {
      const v = votes.get(h.url);
      const points = 1 + (v ? v.up - v.down : 0) + (2 * (n - i)) / n;
      const t = hitTime(h);
      const days = t == null ? 365 : Math.max(0, (now - t) / (24 * H));
      return points / (days + 2) ** 1.2;
    };
    return list.map((x) => ({ ...x, s: score(x) })).sort((a, b) => b.s - a.s || a.i - b.i).map((x) => x.h);
  }
  return hits.slice();
}

/** Fetch every tab (and the votes on their results) for a site. */
export async function fetchSearch(s, opts = {}) {
  const tabs = {};
  for (const t of TABS) tabs[t.id] = await fetchTab(s, t.id, opts);
  const urls = Object.values(tabs).flatMap((d) => d.results.map((r) => r.url));
  const votes = await fetchVotes(urls, opts);
  return { query: searchQuery(s), tabs, votes, live: TABS.filter((t) => tabs[t.id].results.length) };
}

function fmtDate(h) {
  const t = hitTime(h);
  if (t == null) return h.date || '';
  return /^\d{4}$/.test(h.date) ? h.date : new Date(t).toISOString().slice(0, 10);
}

/** The script that draws pit.world's tools (vote, Summarize, Listen, Share) under every marked result. */
export const TOOLS_SCRIPT = '<script type="module" src="https://pit.world/widgets.js"></script>';

/**
 * Marks a result for pit.world's tools (https://pit.world/widgets.js). They work without an
 * account; signing in with CoinPay (OAuth 2.1) on a pit.world host raises the limits.
 */
export function toolAttrs(h, { q = '', tab = 'web', tools = '' } = {}) {
  return ` data-pit-result data-url="${esc(h.url)}" data-title="${esc(h.title)}" data-host="${esc(h.host)}" data-q="${esc(q)}" data-tab="${esc(tab)}"${h.share ? ` data-share="${esc(h.share)}"` : ''}${tools ? ` data-tools="${esc(tools)}"` : ''}`;
}

function hitHtml(h, tab, v, q = '') {
  const meta = [h.host, h.author, h.channel, fmtDate(h), h.duration, h.extra].filter(Boolean).map(esc).join(' · ');
  // Without script the count stands alone; with it, the vote buttons carry the live count.
  const voted = v ? `<noscript> <span class="badge" title="pit.world votes">▲ ${v.up - v.down}</span></noscript>` : '';
  if (tab === 'images') {
    return `<li class="card wl-hit wl-hit-image"${toolAttrs(h, { q, tab, tools: 'vote share' })}><a href="${esc(h.url)}" rel="noopener">${h.thumbnail ? `<img src="${esc(h.thumbnail)}" alt="${esc(h.title)}" loading="lazy" decoding="async" referrerpolicy="no-referrer">` : ''}<span>${esc(h.title)}</span></a><small class="muted">${esc(h.host)}</small></li>`;
  }
  const thumb = h.thumbnail ? `<img class="wl-thumb" src="${esc(h.thumbnail)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" width="96" height="96">` : '';
  return `<li class="card wl-hit"${toolAttrs(h, { q, tab })}>${thumb}<div class="stack" data-space="xs" data-pit-tools><a href="${esc(h.url)}" rel="noopener"><strong>${esc(h.title)}</strong></a>${voted}<small class="muted">${meta}</small>${h.summary ? `<p>${esc(h.summary)}</p>` : ''}</div></li>`;
}

/** The SEO fields of one search page. */
export function searchPageMeta(s, tabId, data, sort = 'recommended') {
  const t = TABS.find((x) => x.id === tabId);
  const q = data.query;
  const n = data.results.length;
  const url = `${s.url}${tabPath(tabId)}`;
  const what = tabId === 'web' ? 'results' : `${t.label.toLowerCase()} results`;
  const top = data.results.slice(0, 3).map((r) => r.title).join('; ');
  return {
    url,
    pageUrl: `${s.url}${tabPath(tabId, sort)}`,
    h1: tabId === 'web' ? `${s.title} search: ${q}` : `${t.label} on ${s.title}: ${q}`,
    seoTitle: clip(tabId === 'web' ? `${q}: search ${s.title}` : `${q}: ${t.label} on ${s.title}`, 70),
    description: clip(`${n} ${what} for "${q}" on ${s.title}, from pit.world search, updated daily. ${top}`, 160),
    answer: `${s.title} lists the top ${n} ${what} for "${q}" from pit.world search, refreshed every day (last updated ${data.fetchedAt.slice(0, 10)}). Sort them by recommended, most recent or trending.`,
    image: `${url}og.png`,
    imageAlt: `${t.label} results for ${q} on ${s.title}`,
  };
}

/** JSON-LD for one search page: CollectionPage + ItemList + BreadcrumbList. */
export function searchJsonLd(s, tabId, data, hits, m) {
  const t = TABS.find((x) => x.id === tabId);
  const item = (h) => {
    const o = { '@type': t.type, name: h.title, url: h.url };
    if (h.summary) o.description = h.summary;
    const time = hitTime(h);
    if (time != null) o[t.type === 'VideoObject' ? 'uploadDate' : 'datePublished'] = new Date(time).toISOString().slice(0, 10);
    if (h.thumbnail) o[t.type === 'ImageObject' ? 'contentUrl' : t.type === 'VideoObject' ? 'thumbnailUrl' : 'image'] = h.thumbnail;
    if (h.author) o.author = { '@type': 'Person', name: h.author };
    return o;
  };
  const crumbs = [{ name: s.title, url: s.url }, { name: 'Search', url: `${s.url}search/` }];
  if (tabId !== 'web') crumbs.push({ name: t.label, url: m.url });
  const graph = [
    { '@type': 'CollectionPage', '@id': `${m.url}#page`, url: m.url, name: m.seoTitle, description: m.description, inLanguage: s.lang, dateModified: data.fetchedAt, isPartOf: { '@type': 'WebSite', '@id': `${s.url}#website`, name: s.title, url: s.url }, primaryImageOfPage: { '@type': 'ImageObject', url: m.image }, about: data.query, mainEntity: { '@id': `${m.url}#list` } },
    { '@type': 'ItemList', '@id': `${m.url}#list`, name: m.h1, numberOfItems: hits.length, itemListOrder: 'https://schema.org/ItemListOrderDescending', itemListElement: hits.map((h, i) => ({ '@type': 'ListItem', position: i + 1, url: h.url, item: item(h) })) },
    { '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, name: c.name, item: c.url })) },
  ];
  return `<script type="application/ld+json">${JSON.stringify({ '@context': 'https://schema.org', '@graph': graph }).replace(/</g, '\\u003c')}</script>`;
}

/**
 * Rewrite the page's relative links (assets/, llms.txt, ...) for a page `depth` folders down.
 * Anything with a scheme is left alone, not only http: the footer's tel: and sms: links and a
 * webcal: calendar link used to come out as ../tel:+1... on every page below the home page.
 */
export function rebase(html, prefix) {
  if (!prefix) return html;
  return html.replace(/((?:href|src)=")(?![a-zA-Z][a-zA-Z0-9+.-]*:|\/|#|\.\.\/)([^"]*)(")/g, `$1${prefix}$2$3`);
}

/**
 * One static search page. `chrome` renders the shared page shell:
 * chrome({ head, body, noindex }) -> full HTML with the site's look, footers and scripts.
 */
export function searchPageHtml(s, search, tabId, sort, { chrome }) {
  const data = search.tabs[tabId];
  const m = searchPageMeta(s, tabId, data, sort);
  const hits = sortHits(data.results, sort, search.votes);
  const ps = { ...s, url: m.url, seoTitle: m.seoTitle, description: m.description, image: m.image, imageAlt: m.imageAlt };
  const depth = tabPath(tabId, sort).split('/').filter(Boolean).length;
  const up = '../'.repeat(depth);
  const tabs = search.live.map((t) => `<li><a href="${up}${tabPath(t.id)}"${t.id === tabId ? ' aria-current="page"' : ''}>${esc(t.label)} <small>${search.tabs[t.id].results.length}</small></a></li>`).join('');
  const sorts = SORTS.map((x) => `<li><a href="${up}${tabPath(tabId, x.id)}"${x.id === sort ? ' aria-current="page"' : ''}>${esc(x.label)}</a></li>`).join('');
  const tabMeta = TABS.find((x) => x.id === tabId);
  const head = [
    headTags(ps),
    `<meta property="og:updated_time" content="${esc(data.fetchedAt)}">`,
    searchJsonLd(s, tabId, data, hits, m),
  ].join('\n');
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="${up || './'}">← ${esc(s.title)}</a> <span class="badge">Search</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">${esc(m.answer)}</p>
    <form class="wl-search" role="search" method="get" action="https://pit.world/search"><label for="wl-q" class="visually-hidden">Search pit.world</label>
      <div class="field-group"><input id="wl-q" name="q" type="search" value="${esc(data.query)}" required>${tabId === 'web' ? '' : `<input type="hidden" name="t" value="${esc(tabId)}">`}<button type="submit">Search</button></div></form>
  </header>
  <nav class="wl-tabs" aria-label="Search tabs"><ul role="list">${tabs}</ul></nav>
  <nav class="wl-sorts" aria-label="Sort"><ul role="list">${sorts}</ul></nav>
  <section aria-labelledby="results" class="stack"><h2 id="results" class="visually-hidden">${esc(tabMeta.label)} results</h2>
    <ol role="list" class="wl-results${tabId === 'images' ? ' wl-results-images' : ''}">${hits.map((h) => hitHtml(h, tabId, search.votes.get(h.url), data.query)).join('')}</ol>
    <p data-pit-account></p>
    <p class="muted">Results from <a href="https://pit.world/search?q=${encodeURIComponent(data.query)}${tabId === 'web' ? '' : `&amp;t=${tabId}`}">pit.world search</a>${data.provider ? ` (${esc(data.provider)})` : ''}, updated ${esc(data.fetchedAt.slice(0, 10))}.</p>
  </section>
  ${TOOLS_SCRIPT}`;
  return { html: rebase(chrome({ head, body, spec: ps }), up), path: tabPath(tabId, sort), meta: m };
}

/** The home page card linking every tab that has results. */
export function searchCardHtml(s, search) {
  if (!search.live.length) return '';
  return `<section class="card stack" aria-labelledby="browse"><h2 id="browse">Browse ${esc(s.title)}</h2>
    <p class="muted">What the web is saying about ${esc(search.query)}, from pit.world search.</p>
    <ul role="list" class="wl-tabs">${search.live.map((t) => `<li><a href="${tabPath(t.id)}">${esc(t.label)} <small>${search.tabs[t.id].results.length}</small></a></li>`).join('')}</ul>
  </section>`;
}

/** search.json: every tab's results, for agents. */
export function searchJson(s, search) {
  return JSON.stringify({
    site: s.url, query: search.query, source: 'https://pit.world/api/search',
    tabs: Object.fromEntries(search.live.map((t) => [t.id, { label: t.label, url: `${s.url}${tabPath(t.id)}`, fetchedAt: search.tabs[t.id].fetchedAt, results: search.tabs[t.id].results }])),
  }, null, 2) + '\n';
}

/** The llms.txt section listing the search pages and their top results. */
export function searchLlms(s, search) {
  if (!search?.live?.length) return '';
  const lines = ['## Search', '', `Static pages of pit.world search results for "${search.query}", refreshed daily. All of them as JSON: ${s.url}search.json`, ''];
  for (const t of search.live) {
    const d = search.tabs[t.id];
    lines.push(`### [${t.label}](${s.url}${tabPath(t.id)})`, '');
    for (const r of d.results.slice(0, 5)) lines.push(`- [${r.title.replace(/[[\]]/g, '')}](${r.url})${r.summary ? `: ${clip(r.summary, 140)}` : ''}`);
    lines.push('');
  }
  return lines.join('\n');
}

/** Web app manifest: installable, with the search tabs as shortcuts. */
export function manifestJson(s, search) {
  const p = paletteFor(s.look);
  return JSON.stringify({
    name: s.title,
    short_name: clip(s.name, 12),
    description: s.description,
    id: './',
    start_url: './',
    scope: './',
    display: 'standalone',
    background_color: p.bg,
    theme_color: s.themeColor || p.bg,
    lang: s.lang,
    categories: ['news', 'social'],
    icons: [
      { src: 'assets/icon.svg', sizes: 'any', type: 'image/svg+xml' },
      { src: 'assets/icon-192.png', sizes: '192x192', type: 'image/png' },
      { src: 'assets/icon-512.png', sizes: '512x512', type: 'image/png' },
      { src: 'assets/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
    shortcuts: (search?.live || []).slice(0, 4).map((t) => ({ name: `${t.label}: ${search.query}`, short_name: t.label, url: tabPath(t.id) })),
  }, null, 2) + '\n';
}

/** OpenSearch: lets browsers add pit.world search from this site. */
export function openSearchXml(s) {
  return `<?xml version="1.0" encoding="UTF-8"?>\n<OpenSearchDescription xmlns="http://a9.com/-/spec/opensearch/1.1/"><ShortName>${esc(clip(s.title, 16))}</ShortName><Description>Search the web from ${esc(s.title)} with pit.world</Description><InputEncoding>UTF-8</InputEncoding><Image width="192" height="192" type="image/png">${esc(s.url)}assets/icon-192.png</Image><Url type="text/html" template="https://pit.world/search?q={searchTerms}"/></OpenSearchDescription>\n`;
}

/**
 * Service worker: pages network-first (falling back to the cached copy, then the
 * home page, so it opens offline), assets stale-while-revalidate. `ver` names the cache.
 */
export function serviceWorker(ver) {
  return `const C = 'wl-${ver}';
self.addEventListener('install', (e) => { e.waitUntil(caches.open(C).then((c) => c.add('./')).catch(() => {})); self.skipWaiting(); });
self.addEventListener('activate', (e) => { e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== C).map((k) => caches.delete(k)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', (e) => {
  const r = e.request;
  if (r.method !== 'GET' || new URL(r.url).origin !== location.origin) return;
  if (r.mode === 'navigate') {
    e.respondWith(fetch(r).then((res) => { const copy = res.clone(); caches.open(C).then((c) => c.put(r, copy)); return res; })
      .catch(() => caches.match(r).then((m) => m || caches.match('./'))));
    return;
  }
  e.respondWith(caches.open(C).then((c) => c.match(r).then((m) => {
    const net = fetch(r).then((res) => { if (res.ok) c.put(r, res.clone()); return res; }).catch(() => m);
    return m || net;
  })));
});
`;
}

/** A full-bleed square icon for the maskable slot: the look's background, the letter in the safe zone. */
export function maskableIconSvg(s) {
  const p = paletteFor(s.look);
  const ch = esc((s.name.match(/[a-z0-9]/i) || ['?'])[0].toUpperCase());
  return `<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512"><rect width="512" height="512" fill="${p.bg}"/><rect x="128" y="128" width="256" height="256" rx="40" fill="none" stroke="${p.accent}" stroke-width="12"/><text x="256" y="330" text-anchor="middle" font-family="'DejaVu Sans Mono', monospace" font-size="180" font-weight="700" fill="${p.title}">${ch}</text></svg>\n`;
}
