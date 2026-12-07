/**
 * events: an Events page for the name, and a "Live" link in the header.
 *
 * Live streams and meetings run on PairUX (https://pairux.com). A PairUX channel
 * publishes its public schedule as an iCalendar feed (/c/<handle>/calendar.ics),
 * which this reads at build time, so the page lists what is scheduled without a
 * server. Every site shares the network's build channel unless it names its own:
 *
 *   "events": { "channel": "moshcoding", "collection": "space", "days": 30 }
 *
 * `collection` adds dated items from a NicheDB collection (rocket launches for a
 * space site, releases for a games site). NicheDB's upcoming list is filtered by
 * collection, not by words, so it is only shown when a collection fits the name;
 * `"collection": false` turns it off.
 *
 * The page is always written: with nothing scheduled it still says where the
 * streams happen, how to follow them and how to ask for one.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { esc, headTags } from './seo.js';

export const EVENTS_PATH = 'events/';
export const PAIRUX = 'https://pairux.com';
export const DEFAULT_CHANNEL = 'moshcoding';
/**
 * Other places our events live, listed under the schedule. Override per site with
 * "events": { "elsewhere": [{ "label": "...", "url": "https://...", "about": "..." }] }, or [] for none.
 */
export const ELSEWHERE = [
  { label: 'Profullstack on Luma', url: 'https://luma.com/profullstack', about: 'Meetups and launch events.' },
  { label: 'Merge & Launch on Luma', url: 'https://luma.com/mergenlaunch', about: 'Demo nights for things people shipped.' },
  { label: 'Book a call', url: 'https://outreachgraph.com/calendar/chovy', about: 'A one-to-one call about building it.' },
  { label: 'holi.days', url: 'https://holi.days.pit.world/', about: 'Advent calendars for every holiday.' },
];

export const NICHEDB_UPCOMING = 'https://nichedb.dev/api/v1/items/upcoming';

const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';
function safeUrl(v) { try { const u = new URL(String(v)); return /^https?:$/.test(u.protocol) ? u.href : null; } catch { return null; } }
const clip = (v, n) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

/** NicheDB collections that hold dated, upcoming items, by a label in the name. */
const COLLECTION_FOR = {
  space: 'space', astro: 'space', rockets: 'space',
  games: 'games', game: 'games', gaming: 'games',
  music: 'music',
  tv: 'screen', movies: 'screen', film: 'screen',
};

/** The collection a name points at, or null. Only whole labels count: "rec.games" yes, "gamestop.x" no. */
export function collectionFor(name) {
  for (const label of String(name || '').toLowerCase().split(/[.-]/)) if (COLLECTION_FOR[label]) return COLLECTION_FOR[label];
  return null;
}

export function eventsConfig(raw, name) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const channel = /^[A-Za-z0-9_-]{1,40}$/.test(String(r.channel || '')) ? String(r.channel) : DEFAULT_CHANNEL;
  let collection = collectionFor(name);
  if (r.collection === false) collection = null;
  else if (/^[a-z0-9-]{1,40}$/.test(String(r.collection || ''))) collection = String(r.collection);
  const elsewhere = Array.isArray(r.elsewhere)
    ? r.elsewhere.map((e) => ({ label: clip(e?.label, 60), url: safeUrl(e?.url), about: clip(e?.about, 120) })).filter((e) => e.label && e.url)
    : ELSEWHERE;
  return { channel, collection, days: Math.max(1, Math.min(90, Number(r.days) || 30)), elsewhere };
}

export const channelUrl = (channel) => `${PAIRUX}/@${channel}`;
export const calendarUrl = (channel) => `${PAIRUX}/c/${channel}/calendar.ics`;
export const webcalUrl = (channel) => calendarUrl(channel).replace(/^https:/, 'webcal:');

/* ---------- iCalendar ---------- */

const unescapeIcs = (v) => String(v).replace(/\\n/gi, ' ').replace(/\\([,;\\])/g, '$1');

/** 20261126T170000Z, 20261126T170000 (read as UTC) or 20261126 -> ISO string, or null. */
export function icsDate(value) {
  const m = String(value || '').trim().match(/^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})Z?)?$/);
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0), +(m[6] || 0));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** The VEVENTs of an iCalendar document: { uid, title, description, url, start, end, rrule }. */
export function parseIcs(text) {
  const lines = String(text || '').replace(/\r\n?/g, '\n').replace(/\n[ \t]/g, '').split('\n');
  const out = [];
  let ev = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { ev = {}; continue; }
    if (line === 'END:VEVENT') { if (ev?.start && ev.title) out.push(ev); ev = null; continue; }
    if (!ev) continue;
    const at = line.indexOf(':');
    if (at < 0) continue;
    const key = line.slice(0, at).split(';')[0].toUpperCase();
    const value = line.slice(at + 1);
    if (key === 'UID') ev.uid = value.trim();
    else if (key === 'SUMMARY') ev.title = clip(unescapeIcs(value), 200);
    else if (key === 'DESCRIPTION') ev.description = clip(unescapeIcs(value), 400);
    else if (key === 'URL') ev.url = value.trim();
    else if (key === 'DTSTART') ev.start = icsDate(value);
    else if (key === 'DTEND') ev.end = icsDate(value);
    else if (key === 'RRULE') ev.rrule = value.trim();
  }
  return out;
}

const STEP_MS = { DAILY: 86400_000, WEEKLY: 7 * 86400_000 };

/** "weekly", "every 2 weeks", "daily" for the rules we can state plainly; '' otherwise. */
export function repeatLabel(rrule) {
  const f = /FREQ=(DAILY|WEEKLY|MONTHLY)/.exec(rrule || '')?.[1];
  if (!f) return '';
  const n = Number(/INTERVAL=(\d+)/.exec(rrule)?.[1] || 1);
  const unit = { DAILY: 'day', WEEKLY: 'week', MONTHLY: 'month' }[f];
  return n > 1 ? `every ${n} ${unit}s` : { DAILY: 'daily', WEEKLY: 'weekly', MONTHLY: 'monthly' }[f];
}

/**
 * The next start of an event at or after `now`: its own start, or for a daily or
 * weekly series the next step forward. null when it is over.
 */
export function nextStart(ev, now = Date.now()) {
  const start = Date.parse(ev.start);
  if (!Number.isFinite(start)) return null;
  const length = Math.max(0, (Date.parse(ev.end) || start) - start);
  if (start + length >= now) return ev.start;
  const f = /FREQ=(DAILY|WEEKLY)/.exec(ev.rrule || '')?.[1];
  if (!f) return null;
  const step = STEP_MS[f] * Math.max(1, Number(/INTERVAL=(\d+)/.exec(ev.rrule)?.[1] || 1));
  const until = icsDate(/UNTIL=([0-9TZ]+)/.exec(ev.rrule)?.[1]);
  const next = start + Math.ceil((now - length - start) / step) * step;
  if (until && next > Date.parse(until)) return null;
  return new Date(next).toISOString();
}


/**
 * How exactly an item's date is known: 'time', 'day' or 'month'. null when the
 * source only knows the quarter or the year, which is not worth listing.
 */
export function precisionOf(item) {
  const p = String(item?.precision || '').toLowerCase();
  if (p === 'year' || p === 'quarter') return null;
  if (p === 'month') return 'month';
  if (p === 'day' || item?.time_known === false) return 'day';
  return 'time';
}

/* ---------- fetch ---------- */

async function cached(file, maxAgeMs, now, load) {
  let old = null;
  if (file) { try { old = JSON.parse(await readFile(file, 'utf8')); } catch { /* no cache yet */ } }
  if (old && now - Date.parse(old.fetchedAt) < maxAgeMs) return old;
  try {
    const fresh = { ...(await load()), fetchedAt: new Date(now).toISOString() };
    if (file) { await mkdir(join(file, '..'), { recursive: true }); await writeFile(file, JSON.stringify(fresh, null, 2) + '\n'); }
    return fresh;
  } catch (err) {
    // A stale schedule beats none; nothing cached means an empty one, never a failed build.
    return old ? { ...old, stale: true } : { items: [], fetchedAt: new Date(now).toISOString(), error: String(err?.message || err) };
  }
}

async function get(fetchImpl, url, timeoutMs = 20000) {
  const r = await fetchImpl(url, { headers: { 'user-agent': UA, accept: '*/*' }, signal: AbortSignal.timeout(timeoutMs) });
  if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
  return r;
}

/**
 * What is coming up for a site: { channel, channelUrl, calendarUrl, webcalUrl,
 * streams: [{ title, start, end, url, description, repeats }],
 * upcoming: [{ title, start, timeKnown, precision, url, kind }], collection, fetchedAt }.
 * Cached per channel and per collection, so 72 sites on one channel ask once.
 */
export async function fetchEvents(s, { fetchImpl = globalThis.fetch, cacheDir = null, maxAgeMs = 20 * 3600_000, now = Date.now() } = {}) {
  const cfg = s.events || eventsConfig(null, s.name);
  const file = (n) => (cacheDir ? join(cacheDir, n) : null);
  const cal = await cached(file(`_pairux.${cfg.channel}.json`), maxAgeMs, now, async () => ({
    items: parseIcs(await (await get(fetchImpl, calendarUrl(cfg.channel))).text()),
  }));
  const streams = (cal.items || [])
    .map((ev) => ({ title: ev.title, description: ev.description || '', url: safeUrl(ev.url) || channelUrl(cfg.channel), start: nextStart(ev, now), end: ev.end || null, repeats: repeatLabel(ev.rrule), length: Math.max(0, (Date.parse(ev.end) || Date.parse(ev.start)) - Date.parse(ev.start)) }))
    .filter((ev) => ev.start)
    .map(({ length, ...ev }) => ({ ...ev, end: length ? new Date(Date.parse(ev.start) + length).toISOString() : null }))
    .sort((a, b) => a.start.localeCompare(b.start))
    .slice(0, 20);
  let upcoming = [];
  if (cfg.collection) {
    const up = await cached(file(`_nichedb-upcoming.${cfg.collection}.json`), maxAgeMs, now, async () => ({
      items: (await (await get(fetchImpl, `${NICHEDB_UPCOMING}?collection=${encodeURIComponent(cfg.collection)}&days=${cfg.days}&limit=40`)).json()).items || [],
    }));
    const seen = new Set();
    upcoming = (up.items || [])
      .map((i) => ({ title: clip(i.title, 160), url: safeUrl(i.url), start: i.published_at, timeKnown: i.time_known !== false, precision: precisionOf(i), kind: clip(i.kind, 30) }))
      // "Some time this year" is not a date: a placeholder at Dec 31 would read as one.
      .filter((i) => i.precision && i.title && i.url && Date.parse(i.start) >= now - 3600_000 && !seen.has(i.url) && seen.add(i.url))
      .sort((a, b) => a.start.localeCompare(b.start))
      .slice(0, 12);
  }
  return {
    channel: cfg.channel, channelUrl: channelUrl(cfg.channel), calendarUrl: calendarUrl(cfg.channel), webcalUrl: webcalUrl(cfg.channel),
    collection: cfg.collection, elsewhere: cfg.elsewhere || [], rssUrl: `${PAIRUX}/c/${cfg.channel}/rss.xml`, streams, upcoming, fetchedAt: cal.fetchedAt,
  };
}

/* ---------- render ---------- */

const day = (iso) => new Date(iso).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
const month = (iso) => new Date(iso).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const clock = (iso) => new Date(iso).toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'UTC' });

/** A <time> the page's script rewrites into the reader's own zone. */
function whenHtml(iso, precision = 'time') {
  if (precision === 'month') return `<time datetime="${esc(iso.slice(0, 7))}">${esc(month(iso))}</time>`;
  if (precision === 'day') return `<time datetime="${esc(iso.slice(0, 10))}">${esc(day(iso))}</time>`;
  return `<time datetime="${esc(iso)}" data-wl-local>${esc(`${day(iso)}, ${clock(iso)} UTC`)}</time>`;
}

/** Times are baked in UTC; this shows them in the reader's zone. */
export const LOCAL_TIME_SCRIPT = '<script>document.querySelectorAll("time[data-wl-local]").forEach(function(t){var d=new Date(t.dateTime);if(!isNaN(d))t.textContent=d.toLocaleString([], {weekday:"short",month:"short",day:"numeric",hour:"2-digit",minute:"2-digit",timeZoneName:"short"})})</script>';

export function eventsMeta(s) {
  return {
    url: `${s.url}${EVENTS_PATH}`,
    seoTitle: clip(`${s.title} events: live streams and meetings`, 60),
    description: clip(`Live build streams, meetings and what is coming up for ${s.title}. Watch on PairUX in a browser, follow the calendar, or ask for a session.`, 158),
    h1: `${s.title} events`,
  };
}

/** The home page card: only when something is actually scheduled. */
export function eventsCardHtml(s, events) {
  const next = events?.streams?.[0];
  if (!next) return '';
  return `<section class="card stack" aria-labelledby="next-live"><p class="waitlist-kicker"><span class="badge">Next live</span></p><h2 id="next-live"><a href="${EVENTS_PATH}">${esc(next.title)}</a></h2><p>${whenHtml(next.start)}${next.repeats ? `, ${esc(next.repeats)}` : ''}</p><p><a class="button" href="${esc(next.url)}" rel="noopener">Watch on PairUX</a> <a href="${EVENTS_PATH}">All events</a></p>${LOCAL_TIME_SCRIPT}</section>`;
}

function structuredData(s, events) {
  if (!events.streams.length) return '';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: `${s.title} events`,
    itemListElement: events.streams.map((ev, i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Event', name: ev.title, startDate: ev.start, ...(ev.end ? { endDate: ev.end } : {}), url: ev.url,
        ...(ev.description ? { description: ev.description } : {}),
        eventAttendanceMode: 'https://schema.org/OnlineEventAttendanceMode',
        eventStatus: 'https://schema.org/EventScheduled',
        location: { '@type': 'VirtualLocation', url: ev.url },
        organizer: { '@type': 'Organization', name: s.siteName || s.title, url: s.url },
      },
    })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** The Events page. `chrome` renders the shared shell; `rebase` fixes relative links one folder down. */
export function eventsPageHtml(s, events, { chrome, rebase }) {
  const m = eventsMeta(s);
  const ps = { ...s, url: m.url, siteUrl: s.url, pagePrefix: '../', seoTitle: m.seoTitle, description: m.description };
  const handle = `@${events.channel}`;
  const streams = events.streams.length
    ? `<ul class="wl-events" role="list">${events.streams.map((ev) => `<li><p class="wl-event-when">${whenHtml(ev.start)}${ev.repeats ? ` <span class="badge">${esc(ev.repeats)}</span>` : ''}</p><p class="wl-event-title"><a href="${esc(ev.url)}" rel="noopener">${esc(ev.title)}</a></p>${ev.description ? `<p class="muted">${esc(ev.description)}</p>` : ''}</li>`).join('')}</ul>`
    : `<p>Nothing is on the schedule right now. Follow the calendar and the next stream shows up in it the moment it is scheduled.</p>`;
  const upcoming = events.upcoming.length
    ? `<section class="stack wl-events-section" aria-labelledby="events-niche"><h2 id="events-niche">Coming up</h2><ul class="wl-events" role="list">${events.upcoming.map((i) => `<li><p class="wl-event-when">${whenHtml(i.start, i.precision)}${i.kind ? ` <span class="badge">${esc(i.kind)}</span>` : ''}</p><p class="wl-event-title"><a href="${esc(i.url)}" rel="noopener nofollow">${esc(i.title)}</a></p></li>`).join('')}</ul><p class="muted">Dates from <a href="https://nichedb.dev/c/${esc(events.collection)}" rel="noopener">NicheDB</a>. A date without a time means the day is known and the hour is not; a month alone means the day is not set yet.</p></section>`
    : '';
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="../">← ${esc(s.title)}</a> <span class="badge">Events</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">${esc(s.title)} is built in the open. The streams and meetings run on <a href="${PAIRUX}" rel="noopener">PairUX</a>: they open in a browser, with nothing to install.</p>
  </header>
  <div class="grid" data-columns="2">
    <section class="card stack" aria-labelledby="events-live"><h2 id="events-live">Live streams and meetings</h2>
      ${streams}
      <p><a class="button" href="${esc(events.channelUrl)}" rel="noopener">Watch ${esc(handle)} on PairUX</a></p>
      <p><a href="${esc(events.webcalUrl)}">Add the calendar</a> · <a href="${esc(events.calendarUrl)}">calendar.ics</a> · <a href="${PAIRUX}/live" rel="noopener">Every public stream</a></p>
    </section>
    <section class="card stack" aria-labelledby="events-ask"><h2 id="events-ask">Ask for a session</h2>
      <p>Want something built for ${esc(s.title)}? Put it on the board. Requests are picked up from there and built live on a stream, so you can watch it happen and say what to change.</p>
      <p><a class="button" href="${esc(s.boardsUrl)}" rel="noopener">Request a feature on the board</a></p>
      <p class="muted">Running your own stream or meeting about ${esc(s.title)}? <a href="${PAIRUX}/channels" rel="noopener">Start a PairUX channel</a>, schedule it as a public event, and it gets a page and a calendar link of its own.</p>
    </section>
  </div>
  ${upcoming}
  ${(events.elsewhere || []).length ? `<section class="stack wl-events-section" aria-labelledby="events-elsewhere"><h2 id="events-elsewhere">More events</h2><ul class="wl-events" role="list">${events.elsewhere.map((e) => `<li><p class="wl-event-title"><a href="${esc(e.url)}" rel="noopener">${esc(e.label)}</a></p>${e.about ? `<p class="muted">${esc(e.about)}</p>` : ''}</li>`).join('')}</ul></section>` : ''}
  <p class="muted">Feeds: <a href="${EVENTS_PATH}feed.xml">events RSS</a>${s.rssLive ? ` · <a href="rss/">every ${esc(s.title)} feed</a>` : ''}</p>`;
  return { html: rebase(chrome({ head: `${headTags(ps)}\n${structuredData(s, events)}\n<link rel="alternate" type="application/rss+xml" title="${esc(s.title)} events" href="${esc(m.url)}feed.xml">\n<link rel="alternate" type="text/calendar" title="${esc(handle)} on PairUX" href="${esc(events.calendarUrl)}">`, body, spec: ps }), '../'), meta: m };
}

/** Feed items for what is scheduled: streams first, then the niche's dated items. */
export function eventFeedItems(s, events) {
  if (!events) return [];
  const label = (iso, precision = 'time') => (precision === 'month' ? month(iso) : precision === 'day' ? day(iso) : `${day(iso)}, ${clock(iso)} UTC`);
  return [
    ...events.streams.map((ev) => ({ id: `${ev.url}#${ev.start}`, url: ev.url, title: `Live: ${ev.title}`, summary: `${label(ev.start)}${ev.repeats ? `, ${ev.repeats}` : ''} on PairUX.${ev.description ? ` ${ev.description}` : ''}`, date: events.fetchedAt })),
    ...events.upcoming.map((i) => ({ id: i.url, url: i.url, title: i.title, summary: `${label(i.start, i.precision)}.`, date: events.fetchedAt })),
  ];
}

export function eventsFeedXml(s, events) {
  const m = eventsMeta(s);
  const items = eventFeedItems(s, events);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(s.title)} events</title><link>${esc(m.url)}</link><atom:link href="${esc(m.url)}feed.xml" rel="self" type="application/rss+xml"/><description>${esc(`Live streams, meetings and dates for ${s.title}.`)}</description>${items.map((i) => `<item><title>${esc(i.title)}</title><link>${esc(i.url)}</link><guid isPermaLink="false">${esc(i.id)}</guid><pubDate>${new Date(i.date).toUTCString()}</pubDate><description>${esc(i.summary)}</description></item>`).join('')}</channel></rss>\n`;
}
