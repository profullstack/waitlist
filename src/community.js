/**
 * community: a branded "Community" link to the name's own board, and the site's brand for it.
 *
 * Every Moshpit name has a tsbb board at https://bbs.<name>.pit.world (pit.world makes it on the
 * first visit; people sign in with their pit.world account, which is CoinPay OAuth 2.1, or with
 * `tsbb login <board> --with coinpay` from a terminal). Its HTTPS certificate arrives with the
 * name's, so the link is drawn only once the board answers over HTTPS: the daily rebuild adds it
 * as certificates land, and a page never links to a broken board.
 *
 * brand.json tells the board how to look like this site: the look, its colours, light or dark,
 * and the closest tsbb skin. pit.world's board seed reads it.
 */
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

const require = createRequire(import.meta.url);

/** The closest tsbb skin (modern, classic, terminal, paper) for each @profullstack/css look. */
const SKIN = {
  terminal: 'terminal', matrix: 'terminal', amber: 'terminal', bbs: 'terminal', minitel: 'terminal', compuserve: 'terminal',
  geocities: 'classic', aol: 'classic', prodigy: 'classic', brutalist: 'classic',
  editorial: 'paper', swiss: 'paper',
};

let looksCss = null;
async function looks() {
  looksCss ??= await readFile(join(dirname(require.resolve('@profullstack/css/css')), 'looks.css'), 'utf8');
  return looksCss;
}

/** A look's palette from @profullstack/css: { scheme, primary, canvas, ink }. Missing values are null. */
export async function lookPalette(look) {
  const css = await looks();
  const at = css.indexOf(`:root[data-look="${look}"] {`);
  if (at < 0) return { scheme: null, primary: null, canvas: null, ink: null };
  const block = css.slice(at, css.indexOf('}', at));
  const v = (name) => block.match(new RegExp(`--pf-color-${name}\\s*:\\s*(#[0-9a-fA-F]{3,8})`))?.[1] ?? null;
  return { scheme: block.match(/color-scheme:\s*(light|dark)/)?.[1] ?? null, primary: v('primary'), canvas: v('canvas'), ink: v('ink') };
}

export function boardUrl(s) {
  return s.moshpit ? `https://bbs.${s.name}.pit.world/` : null;
}

/**
 * The name's newsgroups: Usenet-style threaded groups at https://social.<name>.pit.world
 * (profullstack/pit-usenet; one account on every name, Sign in with CoinPay).
 */
export function socialUrl(s) {
  return s.moshpit ? `https://social.${s.name}.pit.world/` : null;
}

/** True when the newsgroups answer over HTTPS. `/health` is the app's own: with the app down the relay answers 5xx. Never throws. */
export async function socialLive(url, { fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  if (!url) return false;
  try {
    const r = await fetchImpl(`${url}health`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': '@profullstack/waitlist (+https://github.com/profullstack/waitlist)' } });
    return r.status === 200;
  } catch {
    return false;
  }
}

export async function brandJson(s) {
  const p = await lookPalette(s.look);
  return {
    name: s.name,
    title: s.title,
    tagline: s.tagline,
    url: s.url,
    look: s.look,
    scheme: p.scheme ?? (s.theme === 'light' ? 'light' : 'dark'),
    primary: p.primary,
    canvas: p.canvas,
    ink: p.ink,
    skin: SKIN[s.look] ?? 'modern',
    icon: `${s.url}assets/icon-192.png`,
    community: boardUrl(s),
    // The look A/B test the site runs, for the board and social feed to share (same wl-unit cookie).
    ab: s.ab ? { experiment: s.ab.experiment, arms: s.ab.arms } : null,
  };
}

/** True when the board answers over HTTPS (any status below 500). Never throws. */
export async function boardLive(url, { fetchImpl = globalThis.fetch, timeoutMs = 10000 } = {}) {
  if (!url) return false;
  try {
    const r = await fetchImpl(`${url}healthz`, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs), headers: { 'user-agent': '@profullstack/waitlist (+https://github.com/profullstack/waitlist)' } });
    return r.status < 500;
  } catch {
    return false;
  }
}

/**
 * The header bar: the site's name, then its pages (News, Search, Events, Advisor, Build, RSS)
 * and the ways out (Live on PairUX, Boards on hoshin.lean, Community when the board is live).
 */
export function navHtml(s, { community = null, esc }) {
  const prefix = s.pagePrefix || '';
  const links = [
    s.newsLive ? `<a href="${esc(`${prefix}news/`)}">News</a>` : '',
    s.searchLive ? `<a href="${esc(`${prefix}search/`)}">Search</a>` : '',
    s.eventsLive ? `<a href="${esc(`${prefix}events/`)}">Events</a>` : '',
    s.liveUrl ? `<a href="${esc(s.liveUrl)}" rel="noopener" title="Live streams and meetings on PairUX">Live</a>` : '',
    s.boardsLive ? `<a href="${esc(s.boardsUrl)}" rel="noopener" title="Request a feature on the board">Boards</a>` : '',
    s.advisorLive ? `<a href="${esc(`${prefix}advisor/`)}">Advisor</a>` : '',
    s.builderLive ? `<a href="${esc(`${prefix}builder/`)}">Build</a>` : '',
    s.weeklyLive ? `<a href="${esc(`${prefix}weekly/`)}">Weekly</a>` : '',
    s.rssLive ? `<a href="${esc(`${prefix}rss/`)}">RSS</a>` : '',
    s.social ? `<a href="${esc(s.social)}" rel="noopener" title="Threaded plain-text newsgroups for ${esc(s.title)}">Newsgroups</a>` : '',
    community ? `<a class="waitlist-community" href="${esc(community)}" rel="noopener">Community</a>` : '',
  ].filter(Boolean);
  if (!links.length) return '';
  return `<nav class="waitlist-nav container" aria-label="${esc(s.title)}"><a class="waitlist-nav-home" href="${esc(prefix || './')}">${esc(s.title)}</a><span class="waitlist-nav-links">${links.join('')}</span></nav>`;
}
