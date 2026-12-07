/**
 * rss: the name's feeds on one page (/rss/), and their listing on RSSAmp.
 *
 * A waitlist site already publishes several feeds: the niche feed (the site,
 * its resources, its news and what is scheduled), the news desk, events, the
 * community board and the discussion under the page. /rss/ lists the ones this
 * build has, each with its address to copy into a reader.
 *
 * Publishing back: `waitlist submit-feeds <sites.json>` sends each live feed to
 * rssamp.com (RSSAmp, rssamplifier.com) through @profullstack/submit-feed, after
 * checking the feed answers, and keeps a ledger (rssamp.json in the cache dir) so a listed feed is
 * never sent twice. The next build reads the ledger and links each feed's page
 * on RSSAmp.
 *
 * RSSAmp wants to know who is submitting: an API key (RSSAMP_API_KEY, sent as a
 * Bearer token) or an address it writes to when the feeds are listed
 * (RSSAMP_EMAIL). With neither set nothing is sent.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { esc, headTags } from './seo.js';
import { EVENTS_PATH } from './events.js';

export const RSS_PATH = 'rss/';
export const RSSAMP = 'https://rssamp.com';
export const LEDGER = 'rssamp.json';

const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** The community board's feed for a Moshpit name (tsbb serves /feed.xml). */
export const communityFeedUrl = (s) => (s.moshpit ? `https://bbs.${s.name}.pit.world/feed.xml` : null);

/**
 * The feeds this build has: [{ id, title, about, url, json?, extra? }].
 * `s.community` is set by the build only when the board answers, so a feed is
 * listed only when it can be fetched.
 */
export function feedList(s, { news = null, events = null } = {}) {
  const list = [];
  if (s.plugins.has('feed')) list.push({ id: 'niche', title: s.title, about: `Everything from ${s.title} in one feed: the news desk, what is scheduled and the best of the web on the subject.`, url: `${s.url}feed.xml`, json: `${s.url}feed.json` });
  if (news?.live) list.push({ id: 'news', title: `${s.title} news`, about: `Source-linked articles from the ${s.title} news desk.`, url: `${s.url}news/feed.xml`, json: `${s.url}news/feed.json` });
  if (events) list.push({ id: 'events', title: `${s.title} events`, about: 'Live streams, meetings and dates as they are scheduled.', url: `${s.url}${EVENTS_PATH}feed.xml`, extra: { label: 'calendar.ics', url: events.calendarUrl } });
  if (s.community) list.push({ id: 'community', title: `${s.title} community`, about: 'New topics and replies on the community board.', url: `${s.community}feed.xml` });
  if (s.social) list.push({ id: 'newsgroups', title: `${s.title} newsgroups`, about: 'New threads in the newsgroups.', url: `${s.social}atom.xml` });
  if (s.plugins.has('board')) list.push({ id: 'discussion', title: `${s.title} discussion`, about: 'Comments left on this site.', url: `${s.api}/api/comments/feed?dn=${encodeURIComponent(s.dn)}` });
  return list;
}

export function rssMeta(s) {
  return {
    url: `${s.url}${RSS_PATH}`,
    seoTitle: clip(`${s.title} RSS feeds`, 60),
    description: clip(`Every ${s.title} feed in one place: the niche feed, news, events and the community board. Copy an address into any reader.`, 158),
    h1: `${s.title} feeds`,
  };
}

/** <link rel="alternate"> tags for a list of feeds, for the page head. */
export const alternateLinks = (list) => list.map((f) => `<link rel="alternate" type="application/rss+xml" title="${esc(f.title)}" href="${esc(f.url)}">`).join('\n');

/** The /rss/ page. `listing` maps a feed URL to its ledger entry ({ status, page }). */
export function rssPageHtml(s, list, { chrome, rebase, listing = {} }) {
  const m = rssMeta(s);
  const ps = { ...s, url: m.url, siteUrl: s.url, pagePrefix: '../', seoTitle: m.seoTitle, description: m.description };
  const row = (f) => {
    const page = listing[f.url]?.status === 'accepted' ? listing[f.url].page : null;
    return `<section class="card stack wl-feed" aria-labelledby="feed-${esc(f.id)}"><h2 id="feed-${esc(f.id)}">${esc(f.title)}</h2>
      <p>${esc(f.about)}</p>
      <p><input class="wl-feed-url" type="url" readonly value="${esc(f.url)}" aria-label="${esc(f.title)} feed address" onfocus="this.select()"></p>
      <p><a class="button" href="${esc(f.url)}" rel="noopener">RSS</a>${f.json ? ` <a href="${esc(f.json)}">JSON Feed</a>` : ''}${f.extra ? ` <a href="${esc(f.extra.url)}" rel="noopener">${esc(f.extra.label)}</a>` : ''}${page ? ` <a href="${esc(page)}" rel="noopener">On RSSAmp</a>` : ''}</p>
    </section>`;
  };
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="../">← ${esc(s.title)}</a> <span class="badge">RSS</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">Follow ${esc(s.title)} without an account or an algorithm. Copy a feed address into any reader, and new items arrive as they are published.</p>
  </header>
  <div class="grid" data-columns="2">
    ${list.map(row).join('\n')}
  </div>
  <p class="muted wl-feed-note">These feeds are published to <a href="${RSSAMP}" rel="noopener">RSSAmp</a>, an open directory of independent feeds, where they can be read next to others on the same subject.</p>`;
  return { html: rebase(chrome({ head: `${headTags(ps)}\n${alternateLinks(list)}`, body, spec: ps }), '../'), meta: m };
}

/* ---------- publishing to RSSAmp ---------- */

export async function readLedger(cacheDir) {
  if (!cacheDir) return {};
  try { return JSON.parse(await readFile(join(cacheDir, LEDGER), 'utf8')); } catch { return {}; }
}

/** True when the URL answers 200 with something that reads as a feed. Never throws. */
export async function feedAnswers(url, { fetchImpl = globalThis.fetch, timeoutMs = 15000 } = {}) {
  try {
    const r = await fetchImpl(url, { headers: { 'user-agent': UA, accept: 'application/rss+xml, application/xml, text/xml, */*' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return false;
    return /<(rss|feed)[\s>]/i.test((await r.text()).slice(0, 2000));
  } catch {
    return false;
  }
}

/** The feeds worth listing for a site: its niche feed and, for a Moshpit name, its board. */
export function submitCandidates(s) {
  return [s.plugins.has('feed') ? `${s.url}feed.xml` : null, s.plugins.has('community') ? communityFeedUrl(s) : null].filter(Boolean);
}

const RETRY_MS = 7 * 86400_000;

/** RSSAmp files a feed under its host: comp.lang.pit.world -> comp-lang-pit-world. */
export const rssampSlug = (feedUrl) => new URL(feedUrl).hostname.toLowerCase().replace(/^www\./, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The directory's record for a feed ({ slug, page, status }) when it holds this exact feed, else null. Never throws. */
export async function rssampListing(feedUrl, { fetchImpl = globalThis.fetch, site = RSSAMP, timeoutMs = 15000 } = {}) {
  try {
    const r = await fetchImpl(`${site}/api/feeds/${rssampSlug(feedUrl)}`, { headers: { 'user-agent': UA, accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) });
    if (!r.ok) return null;
    const f = await r.json();
    return f?.feedUrl === feedUrl && f.page ? { slug: f.slug, page: f.page, status: f.status || null } : null;
  } catch {
    return null;
  }
}

/**
 * Send every live, not-yet-listed feed of `sites` (normalized specs) to RSSAmp.
 * Returns { ledger, sent, accepted, rejected, queued, skipped, dead, error }.
 *
 * Per feed: listed already (in the ledger, or found in the directory) means
 * nothing to do. Otherwise it is sent when it answers, unless it was refused or
 * queued inside the last week. RSSAmp queues a list rather than resolving it in
 * the request, so a feed is usually "queued" on the day it is sent and found in
 * the directory on the next run, without being sent (or announced) twice.
 */
export async function submitFeeds(sites, { fetchImpl = globalThis.fetch, cacheDir = null, site = RSSAMP, now = Date.now(), batch = 50, submit = null, email = process.env.RSSAMP_EMAIL || '', apiKey = process.env.RSSAMP_API_KEY || '' } = {}) {
  const ledger = await readLedger(cacheDir);
  const out = { ledger, sent: 0, accepted: 0, rejected: 0, queued: 0, skipped: 0, dead: 0, error: null };
  if (!email && !apiKey) return { ...out, error: 'not sent: set RSSAMP_API_KEY or RSSAMP_EMAIL (RSSAmp asks who is submitting)' };
  const at = new Date(now).toISOString();
  const todo = [];
  for (const s of sites) {
    for (const url of submitCandidates(s)) {
      const seen = ledger[url];
      if (seen?.status === 'accepted') { out.skipped++; continue; }
      const listed = await rssampListing(url, { fetchImpl, site });
      if (listed) { ledger[url] = { status: 'accepted', at, slug: listed.slug, page: listed.page, existing: true }; out.accepted++; continue; }
      if (seen && now - Date.parse(seen.at) < RETRY_MS) { out.skipped++; continue; }
      if (await feedAnswers(url, { fetchImpl })) todo.push(url);
      else out.dead++;
    }
  }
  const send = submit || (await import('@profullstack/submit-feed')).submitFeed;
  for (let i = 0; i < todo.length; i += batch) {
    const urls = todo.slice(i, i + batch);
    let reply;
    try {
      reply = await send(site, { urls, ...(email ? { email } : {}) }, { fetch: fetchImpl, ...(apiKey ? { headers: { authorization: `Bearer ${apiKey}` } } : {}) });
    } catch (err) {
      // Rate limited or down: keep what is already recorded and stop; the next run picks up.
      out.error = `${err?.code || err?.status || 'error'}: ${err?.message || err}`;
      break;
    }
    out.sent += urls.length;
    const settled = new Set();
    for (const a of reply.accepted || []) { ledger[a.url] = { status: 'accepted', at, slug: a.slug, page: a.page, existing: Boolean(a.existing) }; settled.add(a.url); out.accepted++; }
    for (const r of reply.rejected || []) { ledger[r.url] = { status: 'rejected', at, error: r.error, message: clip(r.message, 200) }; settled.add(r.url); out.rejected++; }
    for (const url of urls) if (!settled.has(url)) { ledger[url] = { status: 'queued', at, statusUrl: reply.statusUrl || null }; out.queued++; }
  }
  if (cacheDir) {
    const file = join(cacheDir, LEDGER);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(ledger, null, 2) + '\n');
  }
  return out;
}
