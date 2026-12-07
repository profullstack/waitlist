// The `weekly` plugin: a Weekly page on every site, the top things people built
// and shared in public for this name during the week, with an archive by ISO week.
//
// What counts is what already exists in public for a name:
//   build    a community build of the site on c0mpute (moshcoding /api/builds), with member votes
//   feature  a feature.agent feature the name's admin published (pit-forge)
//   repo     a public repo on git.<name> (pit-forge)
//   data     an open-data view on db.<name> (pit-forge)
//
// None of those sources carries a date, so the build keeps a small state file
// in its cache directory: when each item was first seen and how many votes it
// had when the week began. An item is on the week's board when it is new that
// week or gained votes that week. Past weeks are frozen as they were recorded.
// Nothing is invented: a week with no activity says so and links to the Build page.
import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { clip, esc, headTags } from './seo.js';

export const WEEKLY_PATH = 'weekly/';
export const WEEKLY_TOP = 10;
export const FORGE_SITES = 'https://pit.world/api/forge/sites';
const UA = '@profullstack/waitlist (+https://github.com/profullstack/waitlist)';
const DAY = 86_400_000;
const MAX_WEEKS = 104;
const WEEK_ID = /^\d{4}-W\d{2}$/;

export const KINDS = {
  build: { label: 'Community build', order: 0 },
  feature: { label: 'Feature', order: 1 },
  repo: { label: 'Repo', order: 2 },
  data: { label: 'Open data', order: 3 },
};

const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

/** The ISO 8601 week a moment falls in (UTC): id "2026-W50", Monday `start` and Sunday `end`. */
export function isoWeek(now = Date.now()) {
  const d = new Date(now);
  const day = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const dow = (new Date(day).getUTCDay() + 6) % 7; // Monday 0
  const monday = day - dow * DAY;
  const thursday = monday + 3 * DAY; // the week belongs to the year of its Thursday
  const year = new Date(thursday).getUTCFullYear();
  const week = Math.floor((thursday - Date.UTC(year, 0, 1)) / (7 * DAY)) + 1;
  return { id: `${year}-W${String(week).padStart(2, '0')}`, year, week, start: ymd(monday), end: ymd(monday + 6 * DAY) };
}

/** "Week 50, 2026" for a week id. */
export function weekLabel(id) {
  const m = /^(\d{4})-W(\d{2})$/.exec(String(id));
  return m ? `Week ${Number(m[2])}, ${m[1]}` : String(id);
}

/** "Dec 7 to Dec 13, 2026" for a stored week. */
export function weekRange(w) {
  const f = (s, year) => new Date(`${s}T00:00:00Z`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC', ...(year ? { year: 'numeric' } : {}) });
  return `${f(w.start)} to ${f(w.end, true)}`;
}

const text = (v, max) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const httpsUrl = (v) => {
  try {
    const u = new URL(String(v ?? ''));
    return u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
};

/** Community builds as board items. Records without an id or title are dropped. */
export function buildItems(body) {
  return (Array.isArray(body?.builds) ? body.builds : [])
    .filter((b) => b && /^[A-Za-z0-9_-]{4,64}$/.test(String(b.id)) && text(b.title, 1))
    .map((b) => ({
      key: `build:${b.id}`,
      kind: 'build',
      title: text(b.title, 120),
      by: text(b.author, 60),
      summary: text(b.summary, 300),
      url: httpsUrl(b.previewUrl),
      votes: Math.max(0, Math.floor(Number(b.votes) || 0)),
      winner: Boolean(b.winner),
    }));
}

/** A name's published features, public repos and open-data views (pit-forge) as board items. */
export function forgeItems(body) {
  const out = [];
  for (const f of Array.isArray(body?.features) ? body.features : []) {
    if (!f || !/^[A-Za-z0-9_-]{4,40}$/.test(String(f.slug))) continue;
    out.push({ key: `feature:${f.slug}`, kind: 'feature', title: text(f.title || f.slug, 120), by: '', summary: text(f.summary, 300), url: httpsUrl(f.url), votes: 0, winner: false });
  }
  for (const r of Array.isArray(body?.git?.repos) ? body.git.repos : []) {
    if (!r || !/^[a-z0-9-]{1,59}$/.test(String(r.repo))) continue;
    out.push({ key: `repo:${r.repo}`, kind: 'repo', title: r.repo, by: '', summary: text(r.description, 300), url: httpsUrl(r.url), votes: 0, winner: false, license: text(r.license, 40) });
  }
  for (const v of Array.isArray(body?.db?.views) ? body.db.views : []) {
    if (!v || !/^[A-Za-z0-9_-]{1,64}$/.test(String(v.view))) continue;
    out.push({ key: `data:${v.view}`, kind: 'data', title: text(v.title || v.view, 120), by: '', summary: '', url: httpsUrl(v.json), votes: 0, winner: false });
  }
  return out;
}

async function getJson(fetchImpl, url) {
  try {
    const r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': UA }, signal: AbortSignal.timeout(15000) });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  }
}

/**
 * Everything public for a name right now. `sources` says which of the two
 * services answered: a source that did not answer must not look like "its
 * items were removed" (rankWeek keeps the last known ones). Never throws.
 */
export async function fetchWeeklyItems(s, { fetchImpl = globalThis.fetch } = {}) {
  const [b, f] = await Promise.all([
    getJson(fetchImpl, `${s.api}/api/builds?dn=${encodeURIComponent(s.dn)}`),
    s.moshpit ? getJson(fetchImpl, `${FORGE_SITES}/${encodeURIComponent(s.name)}`) : null,
  ]);
  const builds = b && Array.isArray(b.builds);
  const forge = f && typeof f === 'object' && (Array.isArray(f.features) || f.git);
  return { items: [...(builds ? buildItems(b) : []), ...(forge ? forgeItems(f) : [])], sources: { builds: Boolean(builds), forge: Boolean(forge) } };
}

const byRank = (a, b) => b.gained - a.gained || b.votes - a.votes || Number(b.isNew) - Number(a.isNew) || KINDS[a.kind].order - KINDS[b.kind].order || a.title.localeCompare(b.title);
const byAllTime = (a, b) => Number(b.winner) - Number(a.winner) || b.votes - a.votes || KINDS[a.kind].order - KINDS[b.kind].order || a.title.localeCompare(b.title);

/**
 * Fold this build's items into the state and rank the current week. Pure:
 * returns the next state and the board, writes nothing.
 *
 * state = { items: { key: { firstSeen, votes, item } }, baseline: { week, votes: { key: n } }, weeks: { id: week } }
 *
 * `baseline` is each item's vote count when the week began (the last count the
 * previous week recorded), so `gained` is votes earned this week. An item first
 * seen this week has a baseline of 0. A source that did not answer keeps its
 * items from the last build; one that answered without an item removes it.
 */
export function rankWeek(prev, fetched, { now = Date.now(), top = WEEKLY_TOP } = {}) {
  const week = isoWeek(now);
  const state = { items: { ...(prev?.items || {}) }, baseline: prev?.baseline || null, weeks: { ...(prev?.weeks || {}) } };
  if (state.baseline?.week !== week.id) {
    state.baseline = { week: week.id, votes: Object.fromEntries(Object.entries(state.items).map(([k, v]) => [k, v.votes || 0])) };
  }
  const answered = { build: fetched.sources.builds, feature: fetched.sources.forge, repo: fetched.sources.forge, data: fetched.sources.forge };
  const seen = new Set(fetched.items.map((i) => i.key));
  for (const key of Object.keys(state.items)) {
    if (!seen.has(key) && answered[key.split(':')[0]]) delete state.items[key];
  }
  for (const item of fetched.items) {
    const had = state.items[item.key];
    state.items[item.key] = { firstSeen: had?.firstSeen || new Date(now).toISOString(), votes: item.votes, item };
  }
  const all = Object.values(state.items).map(({ firstSeen, item }) => {
    const isNew = firstSeen.slice(0, 10) >= week.start;
    const base = isNew ? 0 : state.baseline.votes[item.key] ?? item.votes;
    return { ...item, firstSeen, isNew, gained: Math.max(0, item.votes - base) };
  });
  const entries = all.filter((e) => e.isNew || e.gained > 0).sort(byRank).slice(0, top).map((e, i) => ({ rank: i + 1, ...e }));
  state.weeks[week.id] = { ...week, updatedAt: new Date(now).toISOString(), entries };
  for (const id of Object.keys(state.weeks).sort().reverse().slice(MAX_WEEKS)) delete state.weeks[id];
  const allTime = [...all].sort(byAllTime).slice(0, top).map((e, i) => ({ rank: i + 1, ...e }));
  const weeks = Object.values(state.weeks).filter((w) => WEEK_ID.test(w.id)).sort((a, b) => b.id.localeCompare(a.id));
  return { state, board: { week: state.weeks[week.id], weeks, allTime, total: all.length } };
}

const stateFile = (cacheDir, s) => join(cacheDir, `weekly-${createHash('sha256').update(s.name).digest('hex').slice(0, 16)}.json`);

/**
 * The site's weekly board: fetch what is public, rank the week, remember it.
 * Without a cache directory there is no memory, so every build starts a fresh
 * board and past weeks are not kept: pass `--cache` (build-many does).
 */
export async function fetchWeekly(s, { fetchImpl = globalThis.fetch, cacheDir = null, now = Date.now() } = {}) {
  const file = cacheDir ? stateFile(cacheDir, s) : null;
  let prev = null;
  if (file) {
    try { prev = JSON.parse(await readFile(file, 'utf8')); } catch { prev = null; }
  }
  const fetched = await fetchWeeklyItems(s, { fetchImpl });
  const { state, board } = rankWeek(prev, fetched, { now });
  if (file) {
    await mkdir(cacheDir, { recursive: true });
    await writeFile(file, `${JSON.stringify(state, null, 2)}\n`);
  }
  return { ...board, sources: fetched.sources, live: true, hasContent: board.total > 0 || board.weeks.some((w) => w.entries.length) };
}

export function weeklyMeta(s, week, { current = true } = {}) {
  const url = current ? `${s.url}${WEEKLY_PATH}` : `${s.url}${WEEKLY_PATH}${week.id}/`;
  const h1 = current ? `Top of ${s.title} this week` : `Top of ${s.title}: ${weekLabel(week.id)}`;
  return {
    url,
    h1,
    seoTitle: clip(current ? `${s.title} weekly: top builds this week` : `${s.title} weekly: ${weekLabel(week.id)}`, 60),
    description: clip(`The top community builds, features, repos and open data people shared for ${s.title} in ${weekLabel(week.id)}, ranked by member votes.`, 158),
  };
}

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function entryHtml(e, { week = true } = {}) {
  const kind = KINDS[e.kind] || KINDS.build;
  const title = e.url
    ? `<a href="${esc(e.url)}" rel="noopener nofollow ugc">${esc(e.title)}</a>`
    : esc(e.title);
  const flags = [
    `<span class="badge">${esc(kind.label)}</span>`,
    e.winner ? '<span class="badge">Winner</span>' : '',
    week && e.isNew ? '<span class="badge">New</span>' : '',
  ].filter(Boolean).join(' ');
  const score = e.kind === 'build'
    ? `<span class="wl-weekly-score">${esc(plural(e.votes, 'vote', 'votes'))}${week && e.gained > 0 && !e.isNew ? ` <small>+${e.gained} this week</small>` : ''}</span>`
    : '';
  const meta = [e.by ? `by ${esc(e.by)}` : '', e.license ? esc(e.license) : ''].filter(Boolean).join(' · ');
  return `<li class="wl-weekly-entry"><span class="wl-weekly-rank" aria-hidden="true">${e.rank}</span><div class="stack" data-space="xs">
      <h3>${title}</h3>
      <p class="wl-weekly-meta">${flags}${meta ? ` <span class="muted">${meta}</span>` : ''}</p>
      ${e.summary ? `<p>${esc(e.summary)}</p>` : ''}
    </div>${score}</li>`;
}

const listHtml = (entries, opts) => `<ol class="wl-weekly-list" role="list">${entries.map((e) => entryHtml(e, opts)).join('')}</ol>`;

/** schema.org ItemList of a week's entries (those with a link). */
export function weeklyStructuredData(s, week, meta) {
  const items = week.entries.filter((e) => e.url);
  if (!items.length) return '';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: meta.h1,
    url: meta.url,
    numberOfItems: items.length,
    itemListOrder: 'https://schema.org/ItemListOrderDescending',
    itemListElement: items.map((e, i) => ({ '@type': 'ListItem', position: i + 1, name: e.title, url: e.url, ...(e.summary ? { description: e.summary } : {}) })),
  };
  return `<script type="application/ld+json">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>`;
}

/** The home page card that links to the Weekly page. */
export function weeklyCardHtml(s, weekly) {
  const top = weekly.week.entries.slice(0, 3);
  const body = top.length
    ? `<ol>${top.map((e) => `<li>${esc(e.title)} <small class="muted">${esc((KINDS[e.kind] || KINDS.build).label)}</small></li>`).join('')}</ol>`
    : `<p>Nothing shipped for ${esc(s.title)} this week yet. The first build tops the board.</p>`;
  return `<section class="card stack" aria-labelledby="weekly-card"><h2 id="weekly-card">Top this week</h2>
      ${body}
      <p><a class="button" href="${WEEKLY_PATH}">See the weekly board</a></p></section>`;
}

/**
 * One Weekly page: the current week (`weekly/`) or a recorded one (`weekly/<id>/`).
 * `chrome({ head, body, spec })` renders the shared shell. Plain HTML, no script.
 */
export function weeklyPageHtml(s, weekly, week, { chrome, rebase, current = true }) {
  const m = weeklyMeta(s, week, { current });
  const ps = { ...s, url: m.url, siteUrl: s.url, seoTitle: m.seoTitle, description: m.description };
  const buildHref = s.builderLive ? 'builder/' : './';
  const empty = current
    ? `<div class="card stack wl-weekly-empty"><p><strong>Nothing shipped for ${esc(s.title)} this week yet.</strong> The first build, feature or repo shared this week goes straight to number one.</p>
      <p><a class="button" href="${buildHref}">Build something for ${esc(s.title)}</a></p></div>`
    : `<p class="muted">Nothing was shared for ${esc(s.title)} that week.</p>`;
  const allTime = current && weekly.allTime.length
    ? `<section class="stack wl-weekly-section" aria-labelledby="weekly-all"><h2 id="weekly-all">All-time leaders</h2>
      <p class="muted">Everything public for ${esc(s.title)} right now, by total votes.</p>
      ${listHtml(weekly.allTime, { week: false })}</section>`
    : '';
  const archive = weekly.weeks.filter((w) => w.id !== week.id || !current);
  const archiveHtml = archive.length
    ? `<section class="stack wl-weekly-section" aria-labelledby="weekly-archive"><h2 id="weekly-archive">Archive</h2>
      <ul class="wl-weekly-archive" role="list">${archive.map((w) => `<li>${w.id === week.id ? `<strong>${esc(weekLabel(w.id))}</strong>` : `<a href="${WEEKLY_PATH}${esc(w.id)}/">${esc(weekLabel(w.id))}</a>`} <small class="muted">${esc(plural(w.entries.length, 'entry', 'entries'))}</small></li>`).join('')}</ul></section>`
    : '';
  const how = `<section class="stack wl-weekly-section" aria-labelledby="weekly-how"><h2 id="weekly-how">How the board works</h2>
      <p>${esc(s.title)} is being built in public. The board lists what people shared for it: community builds of the site on <a href="https://c0mpute.com" rel="noopener">c0mpute</a>, features made with <a href="https://feature.agent.pit.world" rel="noopener">feature.agent</a>, public repos and open data.</p>
      <p>Something is on a week's board when it was first shared that week or gained member votes that week. Votes gained in the week rank first, then total votes. Each week runs Monday to Sunday (UTC) and is kept as it ended.</p>
      <p><a class="button" href="${buildHref}">Get on the board</a>${s.plugins.has('builds') ? ' <a href="./#builds">Vote on the builds</a>' : ''}</p></section>`;
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="${current ? './' : WEEKLY_PATH}">← ${esc(current ? s.title : `${s.title} weekly`)}</a> <span class="badge">Weekly</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">The top ${WEEKLY_TOP} things people built and shared in public for ${esc(s.title)}, ${esc(weekLabel(week.id))} (<time datetime="${esc(week.start)}">${esc(weekRange(week))}</time>).</p>
  </header>
  <section class="stack wl-weekly-section" aria-label="${esc(weekLabel(week.id))}">
    ${week.entries.length ? listHtml(week.entries) : empty}
  </section>
  ${allTime}
  ${how}
  ${archiveHtml}`;
  const head = `${headTags(ps, { noindex: !weekly.hasContent })}\n${weeklyStructuredData(s, week, m)}\n<link rel="alternate" type="application/json" href="${esc(`${s.url}${WEEKLY_PATH}weekly.json`)}" title="${esc(s.title)} weekly board">`;
  return { html: rebase(chrome({ head, body, spec: ps }), current ? '../' : '../../'), meta: m };
}

/** weekly/weekly.json: the board for agents. */
export function weeklyJson(s, weekly) {
  const entry = ({ key, firstSeen, ...e }) => ({ ...e, id: key, first_seen: firstSeen });
  const week = (w) => ({ id: w.id, label: weekLabel(w.id), start: w.start, end: w.end, url: `${s.url}${WEEKLY_PATH}${w.id}/`, entries: w.entries.map(entry) });
  return `${JSON.stringify({
    site: s.url,
    name: s.name,
    updated_at: weekly.week.updatedAt,
    ranking: 'New this week or votes gained this week; votes gained first, then total votes. Weeks are ISO 8601, Monday to Sunday UTC.',
    current: week(weekly.week),
    all_time: weekly.allTime.map(entry),
    weeks: weekly.weeks.map(week),
  }, null, 2)}\n`;
}

/** The llms.txt section for the board ('' when it has nothing to say). */
export function weeklyLlms(s, weekly) {
  if (!weekly?.live) return '';
  const lines = weekly.week.entries.map((e) => `- ${e.rank}. ${e.url ? `[${e.title}](${e.url})` : e.title} (${(KINDS[e.kind] || KINDS.build).label.toLowerCase()}${e.kind === 'build' ? `, ${plural(e.votes, 'vote', 'votes')}` : ''})${e.summary ? `: ${e.summary}` : ''}`);
  return `\n\n## Weekly board\n\nWhat people built and shared for ${s.title} in ${weekLabel(weekly.week.id)}: ${s.url}${WEEKLY_PATH} (JSON: ${s.url}${WEEKLY_PATH}weekly.json)\n\n${lines.length ? lines.join('\n') : '- Nothing shared this week yet.'}\n`;
}
