/**
 * Waitlist plugins: mix and match per site with `plugins` in sites.json. Every
 * plugin is on unless the site says otherwise:
 *
 *   "plugins": ["form", "board"]           only these
 *   "plugins": { "faq": false }            all but these
 *
 * A plugin adds HTML to named slots of the page and may write files:
 *   head, hero, cards, sections, scripts.
 *
 *   book   the Profullstack pitch and our booking widget (<book-a-call>, OutreachGraph
 *          calendar, PairUX call). `"booking": {"handle": "chovy"}` picks the calendar.
 *   promo  "More from the network": sister properties from @profullstack/cross-promo.
 *          `"promoAudience": "developers"` (or a list) picks who the reader is.
 *   affiliate  referral links, place bumps and a leaderboard (`"affiliate": {...}`, see
 *          affiliateConfig); door sales credit the referrer when buyaday is on, and
 *          the page then states the paid terms (commissionPct / discountPct).
 *   builds  "Build this site": the community builds of this name (anyone may publish
 *          one on c0mpute under their own account), previews, member votes and the
 *          contributor commands (`"builds": {"enabled": true}`, see buildsConfig).
 *   topics  "From the small web": recent blog posts and podcast episodes on the name's
 *          subject from rssamp.com/topics/<keyword> (src/topics.js); also fills the news
 *          desk's source pool. `"topics": {"slugs": ["humor"]}` pins the keywords.
 *   weekly  "Top this week": a Weekly page (weekly/, weekly/<ISO week>/, weekly.json) ranking
 *          what people built and shared in public for the name that week (src/weekly.js).
 */
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import { dirname, join } from 'node:path';
import { offersHtml } from './hosted-apps.js';
import { esc } from './seo.js';
import { fetchSearch, searchCardHtml } from './search.js';
import { fetchNews } from './news.js';
import { fetchTopics, topicsHtml } from './topics.js';
import { eventFeedItems, eventsCardHtml, fetchEvents } from './events.js';

const require = createRequire(import.meta.url);

export const PLUGINS = ['form', 'stats', 'ab', 'faq', 'search', 'resources', 'topics', 'news', 'board', 'share', 'feed', 'buyaday', 'book', 'promo', 'affiliate', 'community', 'advisor', 'builder', 'builds', 'weekly', 'hosted-apps', 'events', 'boards', 'rss'];

/** Resolve a site's `plugins` setting to a Set (default: all of them). */
export function pluginSet(setting) {
  if (Array.isArray(setting)) return new Set(setting.filter((p) => PLUGINS.includes(p)));
  const on = new Set(PLUGINS);
  if (setting && typeof setting === 'object') for (const [k, v] of Object.entries(setting)) if (v === false) on.delete(k);
  return on;
}

/**
 * The `affiliate` plugin's settings from sites.json:
 *
 *   "affiliate": { "enabled": true, "bumpPlaces": 3, "leaderboard": true, "leaderboardLimit": 10,
 *                  "commissionPct": 20, "discountPct": 10 }
 *
 * bumpPlaces is how many places one confirmed referral moves someone up (0..50).
 *
 * commissionPct / discountPct are the paid referral terms the page states: what
 * a referrer earns of a calendar door a referred visitor pays for, and what that
 * visitor gets off (whole numbers, 0..50). They are wording only: holi.days
 * applies the discount and keeps the ledger from its own REFERRAL_COMMISSION_PCT
 * and REFERRAL_DISCOUNT_PCT, so keep the two in step. 0 leaves that part out;
 * both 0 and the site says nothing about money.
 */
export function affiliateConfig(raw) {
  const a = raw && typeof raw === 'object' ? raw : {};
  const int = (v, d, lo, hi) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(Math.max(Math.floor(Number(v)), lo), hi) : d);
  return {
    enabled: raw === false ? false : a.enabled !== false,
    bumpPlaces: int(a.bumpPlaces, 3, 0, 50),
    leaderboard: a.leaderboard !== false,
    leaderboardLimit: int(a.leaderboardLimit, 10, 1, 100),
    commissionPct: int(a.commissionPct, 20, 0, 50),
    discountPct: int(a.discountPct, 10, 0, 50),
  };
}

/**
 * The paid referral terms a site states, or zeros when it should say nothing
 * about money: affiliate off, or no `buyaday` (the buy-a-day block is the only
 * thing a referred visitor can pay for, so without it there is nothing to earn).
 */
export function referralTerms(s) {
  const on = s.plugins || pluginSet();
  const a = s.affiliate;
  if (!a || !on.has('affiliate') || !on.has('buyaday')) return { commissionPct: 0, discountPct: 0 };
  return { commissionPct: a.commissionPct || 0, discountPct: a.discountPct || 0 };
}

/** The one paragraph about money in "Move up the list" ('' when the site states no terms). */
export function referralTermsParagraph({ commissionPct, discountPct }) {
  if (!commissionPct && !discountPct) return '';
  const what = [commissionPct ? `you earn ${commissionPct}% of what they pay` : '', discountPct ? `they get ${discountPct}% off` : ''].filter(Boolean).join(' and ');
  const pay = commissionPct ? ' We pay commissions in USDC through CoinPay and email you at the address you joined with when you have earnings.' : '';
  return `When someone you refer buys a calendar door through your link, ${what}.${pay} Doors booked free with the holi.days badge do not count.`;
}

/**
 * Copy the @profullstack/marketing-widgets browser files FLAT into assets/ (as
 * mw-widgets.js + mw-core.js: versionAssets reads assets/ and would EISDIR on a
 * subfolder, and assets/core.js is already the comments package's). Once per build.
 */
async function copyMarketingWidgets(mw, out, slot) {
  if (slot._mw) return;
  slot._mw = true;
  const core = await readFile(mw.assetPath.core, 'utf8');
  const widgets = (await readFile(mw.assetPath.widgets, 'utf8')).replace(/from '\.\/core\.js'/, "from './mw-core.js'");
  await writeFile(join(out, 'assets', 'mw-core.js'), core);
  await writeFile(join(out, 'assets', 'mw-widgets.js'), widgets);
  slot.scripts.push('<script type="module" src="assets/mw-widgets.js"></script>');
}

/** The affiliate section: how referrals work, then the top referrers (baked, refreshed live). */
export async function affiliateHtml(s, { fetchImpl } = {}) {
  const a = s.affiliate;
  const mw = await import('@profullstack/marketing-widgets');
  const how = a.bumpPlaces > 0
    ? `Everyone who joins gets a personal link. Each friend who joins through yours and confirms their email moves you up ${a.bumpPlaces} ${a.bumpPlaces === 1 ? 'place' : 'places'}.`
    : 'Everyone who joins gets a personal link. Friends who join through yours and confirm their email put you on the board.';
  const board = a.leaderboard ? await mw.referralLeaderboardHtml({ dn: s.dn, api: s.api, limit: a.leaderboardLimit, fetchImpl }) : '';
  const money = referralTermsParagraph(referralTerms(s));
  return `<section class="stack waitlist-affiliate" aria-labelledby="referrals"><h2 id="referrals">Move up the list</h2>
    <p>${esc(how)}</p>
    ${money ? `<p class="waitlist-referral-terms">${esc(money)}</p>` : ''}
    ${board}
  </section>`;
}

/**
 * The `builds` plugin's settings from sites.json: `"builds": { "enabled": true }`.
 * On by default; `"builds": { "enabled": false }`, `"builds": false` or
 * `"plugins": { "builds": false }` turns it off.
 */
export function buildsConfig(raw) {
  const b = raw && typeof raw === 'object' ? raw : {};
  return { enabled: raw === false ? false : b.enabled !== false };
}

/**
 * The "Build this site" section: what community builds are, the current builds
 * (baked, refreshed live by <pf-builds>, which also runs voting and the start
 * flow), and the commands a contributor runs. A build is a link to the
 * contributor's own c0mpute site: nothing of it is copied into or framed on
 * this page.
 */
export async function buildsHtml(s, { fetchImpl } = {}) {
  const mw = await import('@profullstack/marketing-widgets');
  const list = await mw.buildsHtml({ dn: s.dn, api: s.api, fetchImpl });
  const why = `${s.title} is not built yet, and the community is building it. Anyone can publish their own version as a static site on c0mpute, under their own account, and submit it here. Confirmed waitlist members vote, and the owner picks the build that becomes the site.`;
  return `<section class="stack waitlist-builds" aria-labelledby="builds"><h2 id="builds">Build this site</h2>
    <p>${esc(why)}</p>
    ${list}
    <h3>Publish a build</h3>
    <p>Install c0mpute, start a build above to get your claim, then run:</p>
    <pre><code>${esc(`${mw.C0MPUTE_INSTALL}\n${mw.buildCommands({ dn: s.dn })}`)}</code></pre>
    <p class="muted">c0mpute prints a site id and a URL. Paste the id into "Start a build" to verify it. A build is a static site of 25 MiB or less, shown after the owner approves it. More at <a href="https://c0mpute.com" rel="noopener">c0mpute.com</a>.</p>
  </section>`;
}

const STOP = new Set('a an and are as at be by for from has have in into is it its of on or that the this to was we with you your our not yet will one all any get it\'s now new site'.split(' '));

/** Keywords for a site: its own list, else the name's labels and the tagline's meaningful words. */
export function keywordsFor(s) {
  if (s.keywords?.length) return s.keywords.slice(0, 10);
  const words = [...s.name.split('.'), ...String(s.tagline).toLowerCase().split(/[^a-z0-9+#-]+/)]
    .map((w) => w.trim()).filter((w) => w.length > 2 && !STOP.has(w));
  return [...new Set(words)].slice(0, 8);
}

/**
 * Resources from our own search (pit.world /api/search), fetched once at build and
 * cached on disk by query so rebuilds do not search again. Never throws.
 */
export async function fetchResources(s, { fetchImpl = globalThis.fetch, cacheDir = null, limit = 8, endpoint = 'https://pit.world/api/search', maxAgeMs = 20 * 3600_000, now = Date.now() } = {}) {
  const q = s.resourcesQuery || keywordsFor(s).slice(0, 4).join(' ');
  if (!q) return { query: '', results: [] };
  const key = createHash('sha256').update(q).digest('hex').slice(0, 16);
  const cacheFile = cacheDir ? join(cacheDir, `${key}.json`) : null;
  let stale = null;
  if (cacheFile) {
    try {
      const c = JSON.parse(await readFile(cacheFile, 'utf8'));
      if (now - Date.parse(c.fetchedAt) < maxAgeMs) return c;
      stale = c; // refresh it, but keep it if the search fails
    } catch { /* not cached */ }
  }
  let results = [];
  try {
    const r = await fetchImpl(`${endpoint}?q=${encodeURIComponent(q)}`, { headers: { accept: 'application/json', 'user-agent': '@profullstack/waitlist (+https://github.com/profullstack/waitlist)' }, signal: AbortSignal.timeout(20000) });
    const body = r.ok ? await r.json() : {};
    const seen = new Set();
    results = [...(body.featured || []), ...(body.results || [])]
      .filter((x) => x && /^https?:\/\//.test(x.url) && !seen.has(x.url) && seen.add(x.url))
      .slice(0, limit)
      .map((x) => ({ url: x.url, title: String(x.title || x.url).slice(0, 140), summary: String(x.description || x.snippet || '').replace(/\s+/g, ' ').trim().slice(0, 300), host: new URL(x.url).hostname.replace(/^www\./, '') }));
  } catch {
    results = [];
  }
  if (!results.length && stale) return stale;
  const out = { query: q, fetchedAt: new Date(now).toISOString(), results };
  if (cacheFile && results.length) { await mkdir(cacheDir, { recursive: true }); await writeFile(cacheFile, JSON.stringify(out, null, 2)); }
  return out;
}

export function resourcesHtml(s, res, { comments = false, share = false } = {}) {
  const thread = (r) => comments ? `<comments-board compact dn="${esc(s.dn)}" api="${esc(s.api)}" item="${esc(r.url)}" subject="${esc(`Re: ${r.title}`.slice(0, 120))}"${share ? ' share' : ''}></comments-board>` : '';
  if (!res?.results?.length) return '';
  return `<section class="stack" aria-labelledby="resources"><h2 id="resources">Resources</h2>
    <p class="muted">Useful reading on ${esc(s.title)} while you wait, from <a href="https://pit.world/search?q=${encodeURIComponent(res.query)}">pit.world search</a>.</p>
    <ul role="list" class="grid" data-columns="2">${res.results.map((r) => `<li class="card stack" data-space="sm" data-pit-result data-url="${esc(r.url)}" data-title="${esc(r.title)}" data-host="${esc(r.host)}" data-q="${esc(res.query)}" data-tab="web"><a href="${esc(r.url)}" rel="noopener"><strong>${esc(r.title)}</strong></a><small class="muted">${esc(r.host)}</small>${r.summary ? `<p>${esc(r.summary)}</p>` : ''}${thread(r)}</li>`).join('')}</ul>
  </section>`;
}

/** The latest desk briefing on the landing page. The full article lives under /news/. */
export function newsCardHtml(s, news) {
  if (!news?.live) return '';
  if (!news.article) return `<section class="wl-news-card card stack" aria-labelledby="news-desk"><p class="waitlist-kicker"><span class="badge">${esc(news.topic)} desk</span></p><h2 id="news-desk"><a href="${esc(`${s.url}news/`)}">${esc(s.title)} news</a></h2><p>Source-backed coverage appears when this desk has fresh items.</p><a class="button" href="${esc(`${s.url}news/`)}">Visit the news desk</a></section>`;
  const article = news.article;
  const url = article.url || `${s.url}news/${article.slug}/`;
  return `<section class="wl-news-card card stack" aria-labelledby="news-desk"><p class="waitlist-kicker"><span class="badge">${esc(news.topic)} desk</span> Source-backed coverage</p><h2 id="news-desk"><a href="${esc(url)}">${esc(article.title)}</a></h2><p>${esc(article.dek)}</p><ul class="wl-news-tags" aria-label="Topics" role="list">${(article.tags || []).map((tag) => `<li><span class="badge">${esc(tag)}</span></li>`).join('')}</ul><p class="muted">${article.sources?.length || 0} citations · updated ${esc(news.fetchedAt?.slice(0, 10) || 'recently')}</p><a class="button" href="${esc(url)}">Read the latest</a></section>`;
}

/** RSS 2.0 + JSON Feed for syndication: the page itself, its resources, its news and what is scheduled. */
export function feeds(s, res, news = null, events = null) {
  const items = [
    { id: s.url, url: s.url, title: `${s.title}: ${s.tagline}`, summary: s.summary || s.tagline, date: `${s.updated}T00:00:00Z` },
    ...(res?.results || []).map((r) => ({ id: r.url, url: r.url, title: r.title, summary: r.summary, date: res.fetchedAt })),
    ...(news?.articles || []).map((article) => ({ id: article.url, url: article.url, title: article.title, summary: article.dek, date: article.createdAt })),
    ...eventFeedItems(s, events),
  ];
  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(s.title)}</title><link>${esc(s.url)}</link><atom:link href="${esc(s.url)}feed.xml" rel="self" type="application/rss+xml"/><description>${esc(s.tagline)}</description>${items.map((i) => `<item><title>${esc(i.title)}</title><link>${esc(i.url)}</link><guid>${esc(i.id)}</guid><pubDate>${new Date(i.date).toUTCString()}</pubDate><description>${esc(i.summary)}</description></item>`).join('')}</channel></rss>\n`;
  const json = JSON.stringify({ version: 'https://jsonfeed.org/version/1.1', title: s.title, home_page_url: s.url, feed_url: `${s.url}feed.json`, description: s.tagline, items: items.map((i) => ({ id: i.id, url: i.url, title: i.title, summary: i.summary, date_published: new Date(i.date).toISOString() })) }, null, 2) + '\n';
  return { rss, json };
}

/** The plugins that need no build step (form, stats), as page slots. */
export function baseSlot(s) {
  const on = s.plugins || pluginSet();
  const slot = { head: [], hero: [], cards: [], sections: [], scripts: [] };
  if (on.has('form')) {
    const aff = on.has('affiliate') && s.affiliate;
    slot.hero.push(`<waitlist-form dn="${esc(s.dn)}" api="${esc(s.api)}" button="${esc(s.button)}"${aff ? ` bump="${aff.bumpPlaces}"` : ''}>
      <form class="stack" method="post" action="${esc(s.api)}/api/waitlist"><label for="wl-email">Email</label>
      <div class="field-group"><input id="wl-email" name="email" type="email" autocomplete="email" required><button type="submit">${esc(s.button)}</button></div></form>
    </waitlist-form>`);
    // Shown after a signup: place on the list, personal link, copy + share links.
    // commission-pct / discount-pct make it state the paid terms; absent, it says nothing about money.
    const terms = referralTerms(s);
    if (aff) slot.hero.push(`<pf-referral-share bump="${aff.bumpPlaces}"${terms.commissionPct ? ` commission-pct="${terms.commissionPct}"` : ''}${terms.discountPct ? ` discount-pct="${terms.discountPct}"` : ''}></pf-referral-share>`);
  }
  if (on.has('stats')) {
    slot.cards.push(`<section class="card stack" aria-labelledby="count"><h2 id="count">Who's waiting</h2>
      <waitlist-stats dn="${esc(s.dn)}" api="${esc(s.api)}" days="30"></waitlist-stats></section>`);
  }
  return slot;
}

/** Everything the plugins add to one page: { head, hero, cards, sections, scripts } and files to write. */
export async function runPlugins(s, out, { fetchImpl, cacheDir, maxAgeMs, searchOpts = {}, newsOpts = {} } = {}) {
  const on = s.plugins;
  const slot = baseSlot(s);
  if (on.has('hosted-apps')) { const offers = offersHtml(s); if (offers) slot.sections.push(offers); }
  let res = null;
  let search = null;
  let news = null;
  let events = null;
  if (on.has('search')) {
    search = await fetchSearch(s, { ...(fetchImpl ? { fetchImpl } : {}), cacheDir, ...(maxAgeMs ? { maxAgeMs } : {}), ...searchOpts });
    slot.cards.push(searchCardHtml(s, search));
  }
  if (on.has('resources')) {
    const web = search?.tabs?.web;
    // The All tab already searched the same words: reuse it instead of searching again.
    res = web?.results?.length && !s.resourcesQuery
      ? { query: web.query, fetchedAt: web.fetchedAt, results: web.results.slice(0, 8).map((r) => ({ url: r.url, title: r.title, summary: r.summary || '', host: r.host })) }
      : await fetchResources(s, { fetchImpl, cacheDir, maxAgeMs });
    slot.sections.push(resourcesHtml(s, res, { comments: on.has('board'), share: on.has('share') }));
    if (res.results.length) await writeFile(join(out, 'resources.json'), JSON.stringify(res, null, 2) + '\n');
    // pit.world's own tools under each resource: vote, Summarize, Listen (https://pit.world/widgets.js).
    if (res.results.length) slot.scripts.push('<script type="module" src="https://pit.world/widgets.js"></script>');
  }
  let topics = null;
  if (on.has('topics')) {
    topics = await fetchTopics(s, { ...(fetchImpl ? { fetchImpl } : {}), cacheDir, ...(maxAgeMs ? { maxAgeMs } : {}) });
    const html = topicsHtml(s, topics);
    if (html) {
      slot.sections.push(html);
      const { raw, ...rest } = topics;
      await writeFile(join(out, 'topics.json'), `${JSON.stringify(rest, null, 2)}\n`);
    }
  }
  if (on.has('news')) {
    news = await fetchNews(s, {
      fetchImpl,
      cacheDir,
      ...(maxAgeMs ? { sourceMaxAgeMs: maxAgeMs } : {}),
      extraItems: topics?.raw || [],
      ...newsOpts,
    });
    if (topics?.items?.length) news.backfill = { topics: topics.topics, items: topics.items, podcasts: topics.podcasts, fetchedAt: topics.fetchedAt };
    news.live = true;
    s.newsLive = true;
    slot.sections.push(newsCardHtml(s, news));
    await writeFile(join(out, 'news.json'), `${JSON.stringify(news, null, 2)}\n`);
    if (news.article) {
      // Reactions are public on pit.world. Article replies use the house comments board.
      const widgets = '<script type="module" src="https://pit.world/widgets.js"></script>';
      if (!slot.scripts.includes(widgets)) slot.scripts.push(widgets);
    }
  }
  if (on.has('board')) {
    const dir = dirname(require.resolve('@profullstack/comments'));
    await copyFile(join(dir, 'index.js'), join(out, 'assets', 'comments.js'));
    await copyFile(join(dir, 'core.js'), join(out, 'assets', 'core.js'));
    slot.sections.push(`<comments-board dn="${esc(s.dn)}" api="${esc(s.api)}" feed${on.has('share') ? ' share' : ''} title="Discussion"></comments-board>`);
    slot.scripts.push('<script type="module" src="assets/comments.js"></script>');
    slot.head.push(`<link rel="alternate" type="application/rss+xml" title="${esc(s.title)} discussion" href="${esc(s.api)}/api/comments/feed?dn=${encodeURIComponent(s.dn)}">`);
  }
  if (on.has('news') && news?.article && !on.has('board')) {
    const dir = dirname(require.resolve('@profullstack/comments'));
    await copyFile(join(dir, 'index.js'), join(out, 'assets', 'comments.js'));
    await copyFile(join(dir, 'core.js'), join(out, 'assets', 'core.js'));
  }
  if (on.has('buyaday')) {
    // @profullstack/marketing-widgets: sell holi.days doors, credited to this site.
    // Offers are baked in (no script needed, crawlers read them); the copied script
    // refreshes them live so taken doors drop off. An empty feed renders nothing.
    // With affiliate on, a door sold to a referred visitor credits the referrer too
    // (holi.days ref = <code>.<site>, from ?ref or the wl_ref cookie), and the offer
    // states the referral discount (needs marketing-widgets 0.3).
    const mw = await import('@profullstack/marketing-widgets');
    const html = await mw.buyADayHtml({ ref: s.host, keywords: s.buyadayKeywords || keywordsFor(s), limit: s.buyadayLimit || 3, fetchImpl, referrerCookie: on.has('affiliate'), ...referralTerms(s) });
    if (html.includes('pf-mw-offer')) {
      await copyMarketingWidgets(mw, out, slot);
      slot.sections.push(`<section class="stack" aria-label="Buy a day">${html}</section>`);
    }
  }
  if (on.has('affiliate')) {
    // Referral links, place bumps and a leaderboard (@profullstack/marketing-widgets
    // on moshcoding's /api/waitlist/referrals/*). The share panel sits under the form.
    const mw = await import('@profullstack/marketing-widgets');
    await copyMarketingWidgets(mw, out, slot);
    slot.sections.push(await affiliateHtml(s, { fetchImpl }));
  }
  if (on.has('builds')) {
    // Community builds of this name (@profullstack/marketing-widgets 0.4 on
    // moshcoding's /api/builds): the list is baked, <pf-builds> refreshes it and
    // runs voting and "Start a build". Previews are links to c0mpute, never frames.
    const mw = await import('@profullstack/marketing-widgets');
    await copyMarketingWidgets(mw, out, slot);
    slot.sections.push(await buildsHtml(s, { fetchImpl }));
  }
  if (on.has('book')) {
    await copyFile(join(dirname(new URL(import.meta.url).pathname), 'book.js'), join(out, 'assets', 'book.js'));
    slot.sections.push(bookHtml(s));
    slot.scripts.push('<script type="module" src="assets/book.js"></script>');
  }
  if (on.has('promo')) slot.sections.push(promoHtml(await fetchPromo(s)));
  if (on.has('events')) {
    // What is scheduled on the site's PairUX channel (and its NicheDB collection, when one fits).
    events = await fetchEvents(s, { ...(fetchImpl ? { fetchImpl } : {}), cacheDir, ...(maxAgeMs ? { maxAgeMs } : {}) });
    const card = eventsCardHtml(s, events);
    if (card) slot.cards.push(card);
  }
  if (on.has('feed')) {
    const f = feeds(s, res, news, events);
    await writeFile(join(out, 'feed.xml'), f.rss);
    await writeFile(join(out, 'feed.json'), f.json);
    slot.head.push(`<link rel="alternate" type="application/rss+xml" title="${esc(s.title)}" href="feed.xml">`, `<link rel="alternate" type="application/feed+json" title="${esc(s.title)}" href="feed.json">`);
  }
  return { slot, resources: res, search, news, events };
}

// --- book: the Profullstack pitch + our booking widget ------------------------

/** What Profullstack sells, in four lines. Short and true; the source is profullstack.com. */
export const PITCH = {
  heading: 'Need something built? Talk to the people who built this.',
  lead: 'Profullstack is an agentic engineering firm: senior engineers run fleets of AI coding agents on your codebase, and every change ships through review, tests and CI.',
  lines: [
    { title: 'Rent hardware', text: 'CPU, GPU and storage without a sales call or a long contract.', href: 'https://r4ck.dev' },
    { title: 'Cyber security', text: 'Catch attacks on your servers, with fixes shipped as pull requests.', href: 'https://threatcrush.com' },
    { title: 'Sales', text: 'Turn the people already engaging with you into a pipeline.', href: 'https://outreachgraph.com' },
    { title: 'Automation', text: 'Hand repeatable work to agents that check their own results.', href: 'https://profullstack.com' },
  ],
};

export function bookingFor(s) {
  const b = s.booking && typeof s.booking === 'object' ? s.booking : {};
  const handle = String(b.handle || 'chovy');
  const api = String(b.api || 'https://outreachgraph.com').replace(/\/$/, '');
  return { handle, api, url: `${api}/calendar/${encodeURIComponent(handle)}` };
}

const utm = (href, s, campaign) => {
  try {
    const u = new URL(href);
    u.searchParams.set('utm_source', s.host || s.name);
    u.searchParams.set('utm_medium', 'waitlist');
    u.searchParams.set('utm_campaign', campaign);
    return u.toString();
  } catch {
    return href;
  }
};

export function bookHtml(s) {
  const b = bookingFor(s);
  return `<section class="card stack waitlist-book" aria-labelledby="book"><h2 id="book">${esc(PITCH.heading)}</h2>
    <p>${esc(PITCH.lead)}</p>
    <ul role="list" class="grid waitlist-pitch" data-columns="2">${PITCH.lines.map((l) => `<li><a href="${esc(utm(l.href, s, 'pitch'))}" rel="noopener"><strong>${esc(l.title)}</strong></a><br><small class="muted">${esc(l.text)}</small></li>`).join('')}</ul>
    <h3>Book a free 30-minute call</h3>
    <book-a-call handle="${esc(b.handle)}" api="${esc(b.api)}"><p><a class="button" href="${esc(b.url)}" rel="noopener">Pick a time for a call</a></p></book-a-call>
  </section>`;
}

// --- promo: more from the network ------------------------------------------------

/** Who reads this site, for the cross-promo catalog: the spec's own, else by hierarchy. */
export function audienceFor(s) {
  if (s.promoAudience) return [].concat(s.promoAudience);
  const top = String(s.name).split('.')[0];
  if (top === 'comp' || top === 'sci') return ['developers', 'makers'];
  if (top === 'news' || top === 'talk') return ['publishers', 'makers'];
  return ['makers', 'publishers'];
}

export async function fetchPromo(s, { limit = 6 } = {}) {
  try {
    const { promoBlock } = await import('@profullstack/cross-promo');
    const block = await promoBlock({ site: s.host, audience: audienceFor(s), limit, utm: false });
    return block.items.map((i) => ({ ...i, href: utm(i.href, s, 'cross-promo') }));
  } catch (err) {
    process.emitWarning(`cross-promo skipped for ${s.host}: ${err.message}`);
    return [];
  }
}

export function promoHtml(items) {
  if (!items?.length) return '';
  return `<section class="stack waitlist-promo" aria-labelledby="network"><h2 id="network">More from the network</h2>
    <ul role="list" class="grid" data-columns="3">${items.map((i) => `<li class="card stack" data-space="sm"><a href="${esc(i.href)}" rel="noopener"><strong>${esc(i.name)}</strong></a><p>${esc(i.pitch)}</p></li>`).join('')}</ul>
  </section>`;
}
