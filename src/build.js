/**
 * @profullstack/waitlist/build: write a complete static waitlist site (no server)
 * for one name, ready for `c0mpute hosting publish <dir> --name <site>`.
 */
import { mkdir, writeFile, copyFile, readFile, readdir } from 'node:fs/promises';
import { pluginSet, keywordsFor, runPlugins, baseSlot, affiliateConfig, buildsConfig } from './plugins.js';
import { topicsConfig } from './topics.js';
import { ADVISOR_PATH, advisorCardHtml, advisorContextJson, advisorCorpus, advisorConfig, advisorDataset, advisorMeta, advisorPageHtml } from './advisor.js';
import { WEEKLY_PATH, fetchWeekly, weeklyCardHtml, weeklyJson, weeklyLlms, weeklyMeta, weeklyPageHtml } from './weekly.js';
import { BUILDER_PATH, builderCardHtml, builderConfig, builderMeta, builderPageHtml, builderSchema } from './builder.js';
import { boardLive, boardUrl, brandJson, navHtml, socialLive, socialUrl } from './community.js';
import { EVENTS_PATH, eventsConfig, eventsFeedXml, eventsMeta, eventsPageHtml, LOCAL_TIME_SCRIPT } from './events.js';
import { boardsUrlFor } from './boards.js';
import { RSS_PATH, feedList, readLedger, rssMeta, rssPageHtml } from './syndicate.js';
import {
  TABS, SORTS, tabPath, searchPageHtml, searchPageMeta, searchJson, searchLlms, manifestJson,
  openSearchXml, serviceWorker, maskableIconSvg, rebase,
} from './search.js';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import {
  newsArticleBody, newsCollectionStructuredData, newsIndexBody, newsStructuredData,
} from './news.js';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  esc, seoDefaults, headTags, jsonLdTag, faqHtml, llmsTxt, robotsTxt, sitemapXml,
  indexNowKey, ogSvg, iconSvg as lookIconSvg, svgToPng,
} from './seo.js';

export { esc };

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

/** The crawlproof project every Moshpit landing and parked page reports to. */
export const MOSHPIT_STATS_SITE = '2cbffe9d-1b6e-43f0-85f3-3cadee132048';

/**
 * The default A/B test: the page's themed look (control) against the high
 * converting looks from @profullstack/css, recorded in CrawlProof through the
 * waitlist API (moshcoding.com /api/waitlist/ab). Pass `ab: false` to turn it off.
 */
export const DEFAULT_AB = { experiment: 'waitlist-look-v1', arms: ['themed', 'clarity', 'split', 'midnight', 'urgency'] };

/**
 * Runs in <head> before first paint: a sticky visitor id, the arm from the same
 * cyrb53 hash as @profullstack/abtest's assignArm (equal weights), or a declared
 * winner. Sets data-look and window.__wlab. Tiny and dependency-free on purpose.
 */
export function abHeadScript(ab, themed) {
  const cfg = JSON.stringify({ e: ab.experiment, a: ab.arms, t: themed }).replace(/</g, '\\u003c');
  // The unit lives in localStorage and in a wl-unit cookie on this host, which bbs.<host> and
  // social.<host> read too (tsbb 0.18+ board.lookAb): one visitor, one arm, across all three.
  return `<script>(function(c){try{var L=localStorage,m=document.cookie.match(/(?:^|; )wl-unit=([a-z0-9]{6,32})/),u=(m&&m[1])||L.getItem("wl-unit");if(!u){u=Array.from(crypto.getRandomValues(new Uint8Array(12)),function(b){return(b%36).toString(36)}).join("")}L.setItem("wl-unit",u);
document.cookie="wl-unit="+u+"; Domain="+location.hostname.replace(/^www\\./,"")+"; Path=/; Max-Age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":"");
function h(s){var a=3735928559,b=1103547991;for(var i=0;i<s.length;i++){var k=s.charCodeAt(i);a=Math.imul(a^k,2654435761);b=Math.imul(b^k,1597334677)}a=Math.imul(a^a>>>16,2246822507);a^=Math.imul(b^b>>>13,3266489909);b=Math.imul(b^b>>>16,2246822507);b^=Math.imul(a^a>>>13,3266489909);return 4294967296*(2097151&b)+(a>>>0)}
var w=L.getItem("wl-winner:"+c.e),arm=w&&c.a.indexOf(w)>=0?w:c.a[Math.floor(h(c.e+"\\0"+u)/Math.pow(2,53)*c.a.length)],d=document.documentElement;
d.dataset.look=arm==="themed"?c.t:arm;d.dataset.abArm=arm;window.__wlab={experiment:c.e,unit:u,arm:arm,themed:c.t,winner:!!w}}catch(x){}})(${cfg});</script>`;
}

/** Every look @profullstack/css/looks ships (0.6). */
export const LOOKS = [
  'neon', 'matrix', 'terminal', 'amber', 'synthwave', 'geocities', 'vaporwave',
  'prodigy', 'aol', 'compuserve', 'bbs', 'minitel',
  'editorial', 'swiss', 'brutalist', 'glass', 'bento',
  'clarity', 'split', 'midnight', 'urgency',
  'whitecube', 'darkroom', 'polaroid', 'storefront', 'boutique', 'market',
];
/** Looks a name can get by default (its themed look); the high converting ones belong to the A/B test. */
const THEMED = ['neon', 'matrix', 'terminal', 'amber', 'synthwave', 'geocities', 'vaporwave', 'prodigy', 'aol', 'compuserve', 'bbs', 'minitel', 'editorial', 'swiss', 'brutalist', 'glass', 'bento'];

/**
 * A look that fits the name when none is given: newsgroup hierarchies get their
 * era (comp.* a terminal, alt.* a GeoCities page, sci.* the matrix, rec.* synthwave),
 * anything else a stable pick from the name.
 */
export function lookFor(name) {
  const first = name.split('.')[0];
  const byPrefix = { comp: 'terminal', news: 'compuserve', alt: 'geocities', sci: 'matrix', rec: 'synthwave', soc: 'aol', talk: 'bbs', misc: 'prodigy' };
  if (byPrefix[first]) return byPrefix[first];
  const ending = name.split('.').pop();
  const byEnding = { cli: 'terminal', pit: 'terminal', dns: 'terminal', v6: 'amber', onions: 'matrix', agent: 'matrix', desktop: 'vaporwave', politics: 'editorial', lobby: 'swiss', whatever: 'geocities', yeah: 'synthwave', rank: 'glass', station: 'minitel', indie: 'bento', gambling: 'brutalist' };
  if (byEnding[ending]) return byEnding[ending];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return THEMED[h % THEMED.length];
}

/** A Moshpit name (label.ending, no dot-TLD of the old internet) -> its pit.world relay host. */
export function relayHost(name) {
  return name.endsWith('.pit.world') ? name : `${name}.pit.world`;
}

function withSlash(u) {
  return u.endsWith('/') ? u : `${u}/`;
}

/**
 * Fill defaults and validate one site spec. Every field below can be set per site in
 * sites.json; SEO fields (seoTitle, description, summary, imageAlt, faq) are derived
 * from the site's own name, tagline and points when left out.
 */
export function normalize(spec) {
  const name = String(spec.name || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error(`bad name: ${spec.name}`);
  const moshpit = spec.moshpit ?? !/\.(com|org|net|io|dev|app|sh|xyz|me|info|co|ai)$/.test(name);
  const host = spec.host || (moshpit ? relayHost(name) : name);
  // Canonical: the host a crawler can resolve. A Moshpit name only resolves through a
  // Moshpit-aware resolver, so its canonical is the pit.world relay and https://<name> the alternate.
  const url = withSlash(spec.url || `https://${host}/`);
  const s = {
    name,
    host,
    moshpit,
    url,
    nativeUrl: withSlash(spec.nativeUrl || (moshpit ? `https://${name}/` : url)),
    dn: spec.dn || name,
    title: spec.title || name,
    tagline: spec.tagline || `${name} is coming soon.`,
    about: spec.about || '',
    points: Array.isArray(spec.points) ? spec.points : [],
    kicker: spec.kicker || (moshpit ? 'Coming soon on the Moshpit' : 'Coming soon'),
    button: spec.button || 'Join the waitlist',
    api: (spec.api || 'https://moshcoding.com').replace(/\/$/, ''),
    theme: spec.theme || 'dark',
    look: LOOKS.includes(spec.look) ? spec.look : lookFor(name),
    marquee: spec.marquee || `Welcome to ${name}! You are visitor #000${(name.length * 7919) % 9000 + 1000}. Sign the waitlist below!`,
    crawlproof: spec.crawlproof === undefined ? (moshpit ? MOSHPIT_STATS_SITE : null) : spec.crawlproof,
    plugins: pluginSet(spec.plugins),
    hostedApps: spec.hostedApps,
    affiliate: affiliateConfig(spec.affiliate),
    builds: buildsConfig(spec.builds),
    ab: spec.ab === false ? null : { ...DEFAULT_AB, ...(spec.ab || {}) },
    lang: spec.lang || 'en',
    locale: spec.locale || 'en_US',
    siteName: spec.siteName || spec.title || name,
    image: spec.image || `${url}og.png`,
    themeColor: spec.themeColor || null,
    twitter: spec.twitter || null,
    keywords: Array.isArray(spec.keywords) ? spec.keywords : [],
    sameAs: Array.isArray(spec.sameAs) ? spec.sameAs : [],
    publisher: spec.publisher === undefined ? { name: 'Profullstack', url: 'https://profullstack.com' } : spec.publisher,
    schema: spec.schema || null,
    audience: spec.audience || '',
    promoAudience: spec.promoAudience || null,
    booking: spec.booking && typeof spec.booking === 'object' ? spec.booking : null,
    advisor: spec.advisor && typeof spec.advisor === 'object' ? spec.advisor : null,
    builder: builderConfig(spec.builder, name),
    events: eventsConfig(spec.events, name),
    boardsUrl: boardsUrlFor(spec.boards),
    indexnowKey: spec.indexnowKey || indexNowKey(name),
    updated: spec.updated || new Date().toISOString().slice(0, 10),
  };
  const d = seoDefaults(s);
  s.seoTitle = spec.seoTitle || d.seoTitle;
  s.description = spec.description || d.description;
  s.summary = spec.summary || d.summary;
  s.imageAlt = spec.imageAlt || d.imageAlt;
  if (!s.plugins.has('ab')) s.ab = null;
  if (!s.affiliate.enabled) s.plugins.delete('affiliate');
  if (!s.builds.enabled) s.plugins.delete('builds');
  if (!s.keywords.length) s.keywords = keywordsFor(s);
  s.resourcesQuery = spec.resourcesQuery || '';
  s.searchQuery = spec.searchQuery || '';
  const newsSpec = spec.news && typeof spec.news === 'object' ? spec.news : {};
  s.newsConfig = {
    topic: String(newsSpec.topic || spec.newsTopic || s.searchQuery || s.keywords.slice(0, 4).join(' ')).trim().slice(0, 100),
    rssampTopic: String(newsSpec.rssampTopic || '').trim().slice(0, 31),
    articleMaxAgeHours: Math.max(1, Math.min(168, Number(newsSpec.articleMaxAgeHours) || 24)),
  };
  s.topicsConfig = topicsConfig(spec.topics);
  if (!s.topicsConfig.enabled) s.plugins.delete('topics');
  s.pwa = spec.pwa !== false;
  s.faq = Array.isArray(spec.faq) && spec.faq.length ? spec.faq.map((f) => ({ q: f.q ?? f.question, a: f.a ?? f.answer })) : d.faq;
  return s;
}

/**
 * Everything under <main>: the site's own links and small print, then the
 * network footers, on one band in the look's surface colour so the text never
 * sits straight on a patterned page background (geocities stars, matrix rain).
 *
 * The site's block is a <div>, not a <footer>: @profullstack/footer hides every
 * other <footer> on a page it is on, which used to hide these links.
 *
 * "Also at <native name>" only helps on an address other than the native one.
 * The pit.world relay rewrites Moshpit links to its own host, which turned the
 * sentence into a link to the page you are on; the script hides it then.
 */
export function footZoneHtml(s, footers = '') {
  const prefix = s.pagePrefix || '';
  const links = [
    `<a href="${esc(prefix || './')}">${esc(s.title)}</a>`,
    s.newsLive ? `<a href="${esc(`${prefix}news/`)}">News</a>` : '',
    s.searchLive ? `<a href="${esc(`${prefix}search/`)}">Search</a>` : '',
    s.advisorLive ? `<a href="${esc(`${prefix}advisor/`)}">Advisor</a>` : '',
    s.builderLive ? `<a href="${esc(`${prefix}builder/`)}">Build</a>` : '',
    s.weeklyLive ? `<a href="${esc(`${prefix}weekly/`)}">Weekly</a>` : '',
    s.eventsLive ? `<a href="${esc(`${prefix}events/`)}">Events</a>` : '',
    s.rssLive ? `<a href="${esc(`${prefix}rss/`)}">RSS</a>` : '',
    `<a href="${esc(`${prefix}llms.txt`)}">llms.txt</a>`,
    s.moshpit ? '<a href="https://pit.world/directory">pit.world directory</a>' : '',
  ].filter(Boolean);
  const native = s.moshpit && s.nativeUrl !== s.url
    ? ` <span data-wl-native>Also at <a href="${esc(s.nativeUrl)}">${esc(s.nativeUrl.replace(/\/$/, ''))}</a> on the Moshpit.</span>`
    : '';
  return `<div class="waitlist-footers">
<div class="waitlist-foot container">
  <p class="waitlist-foot-links">${links.join('<span aria-hidden="true"> · </span>')}</p>
  <p class="waitlist-meta">One email when it opens, nothing else. Hosted on <a href="https://c0mpute.com/hosting">c0mpute</a>.${native}</p>
</div>
${footers}
</div>
${native ? '<script>document.querySelectorAll("[data-wl-native]").forEach(function(n){var a=n.querySelector("a");if(a&&a.host===location.host)n.hidden=true})</script>' : ''}`;
}

/**
 * The page shell every page shares: look, A/B script, stylesheets, marquee,
 * footers, scripts and the crawlproof tag. `head` is the page's own SEO head;
 * `main` the inside of <main>.
 */
export function shellHtml(s, { head, main, footers = '', slot = baseSlot(s) }) {
  return `<!doctype html>
<html lang="${esc(s.lang)}" data-theme="${esc(s.theme)}" data-look="${esc(s.look)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
${s.ab ? abHeadScript(s.ab, s.look) : ''}
${head}
<link rel="stylesheet" href="assets/site.css">
${slot.head.join('\n')}
</head>
<body class="waitlist-page">
<div data-look-marquee aria-hidden="true"><span>${esc(s.marquee)}</span></div>
${navHtml(s, { community: s.community ?? null, esc })}
<main class="container">
  ${main}
</main>
${footZoneHtml(s, footers)}
<script defer src="assets/charts.global.js"></script>
<script type="module" src="assets/waitlist.js"></script>
${slot.scripts.join('\n')}
${s.pwa ? '<script>if("serviceWorker"in navigator){var m=document.querySelector(\'link[rel="manifest"]\');if(m)navigator.serviceWorker.register(new URL("sw.js",m.href)).catch(function(){})}</script>' : ''}
${s.crawlproof ? `<script defer data-site="${esc(s.crawlproof)}" src="https://crawlproof.com/stats.js"></script>` : ''}
</body>
</html>
`;
}

/** The page HTML. `footers` is pre-rendered HTML (webring row, pit.world footer) placed last. */
export function pageHtml(s, { footers = '', noindex = false, slot = baseSlot(s) } = {}) {
  const points = s.points.length
    ? `<section class="stack" aria-labelledby="what"><h2 id="what">What's coming</h2><ul class="waitlist-points">${s.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>`
    : '';
  const about = s.about ? `<p>${esc(s.about)}</p>` : '';
  const main = `<header class="waitlist-hero stack" data-space="lg">
    <p class="waitlist-kicker"><span class="badge">${esc(s.kicker)}</span></p>
    <h1>${esc(s.title)}</h1>
    <p class="waitlist-tagline">${esc(s.tagline)}</p>
    <p class="waitlist-answer">${esc(s.summary)}</p>
    ${about}
    ${slot.hero.join('\n')}
  </header>
  <div class="grid" data-columns="2">
    ${points ? `<div class="card">${points}</div>` : ''}
    ${slot.cards.join('\n')}
  </div>
  ${s.plugins.has('faq') ? faqHtml(s, { comments: s.plugins.has('board') }) : ''}
  ${slot.sections.join('\n')}`;
  return shellHtml(s, { head: `${headTags(s, { noindex })}\n${jsonLdTag(s)}`, main, footers, slot });
}

/**
 * Every stylesheet a page needs, as one file.
 *
 * The page used to link four stylesheets, and profullstack.css @imports three
 * more, which a browser only discovers after the first has arrived. That is
 * seven requests in two rounds before anything paints, and one slow answer
 * from a gateway holds the whole page blank. One file is one request.
 *
 * Order is the cascade order the separate files had: profullstack.css with its
 * @imports put in where they stood (its @layer statement stays first), then
 * looks, charts and the waitlist layer. The separate files are still written,
 * for anything that links them by name.
 */
export async function bundleCss(cssDir, chartsCss, waitlistCss) {
  const read = (f) => readFile(f, 'utf8');
  let base = await read(join(cssDir, 'profullstack.css'));
  for (const m of [...base.matchAll(/@import\s+url\(["']?\.\/([\w.-]+\.css)["']?\)\s*;/g)]) {
    base = base.replace(m[0], `/* ${m[1]} */\n${await read(join(cssDir, m[1]))}`);
  }
  if (/@import\b/.test(base.replace(/\/\*[\s\S]*?\*\//g, ''))) throw new Error('profullstack.css has an @import the bundler does not know how to inline');
  const rest = [];
  for (const [label, file] of [['looks.css', join(cssDir, 'looks.css')], ['charts.css', chartsCss], ['waitlist.css', waitlistCss]]) rest.push(`/* ${label} */\n${await read(file)}`);
  return [base, ...rest].join('\n');
}

/** Square icon in the look's colors (takes a normalized spec or a bare name). */
export function iconSvg(s) {
  return lookIconSvg(typeof s === 'string' ? normalize({ name: s }) : s);
}

/** Render the shared footers for a host: the Profullstack webring row, then (Moshpit names only) the pit.world footer. */
export async function renderFooters(s, { fetchImpl = globalThis.fetch } = {}) {
  let out = '';
  try {
    const { footerHtml } = await import('@profullstack/footer');
    const site = `https://${s.host}/`;
    // The baked copy is what crawlers and the ring verifier read; embed.js swaps in the @latest one in the
    // browser, so a footer release shows at once instead of after the next daily rebuild.
    out += `<div data-profullstack-footer data-site="${esc(site)}" data-since="2026">${await footerHtml({ site, since: 2026 })}</div>
<script type="module" src="https://cdn.jsdelivr.net/npm/@profullstack/footer@latest/src/embed.js"></script>`;
  } catch (err) {
    process.emitWarning(`webring footer skipped for ${s.host}: ${err.message}`);
  }
  if (s.moshpit) {
    try {
      const res = await fetchImpl(`https://pit.world/snippets/footer.html?site=${encodeURIComponent(s.host)}`);
      if (res.ok) out += '\n' + (await res.text());
    } catch (err) {
      process.emitWarning(`pit.world footer skipped for ${s.host}: ${err.message}`);
    }
  }
  return out;
}

/**
 * Write the site for one spec into `out`. Returns the normalized spec.
 * `images: false` skips the PNG renders (og.png, icons), e.g. where @resvg/resvg-js cannot load.
 */
export async function buildSite(spec, out, { footers = true, images = true, fetchImpl, cacheDir = null, maxAgeMs, searchOpts = {}, newsOpts = {}, now } = {}) {
  const s = normalize(spec);
  await mkdir(join(out, 'assets'), { recursive: true });
  await mkdir(join(out, '.well-known'), { recursive: true });
  const cssDir = dirname(require.resolve('@profullstack/css/css'));
  for (const f of ['profullstack.css', 'tokens.css', 'widgets.css', 'platform.css', 'looks.css']) await copyFile(join(cssDir, f), join(out, 'assets', f));
  const chartsDir = dirname(require.resolve('@profullstack/charts/global'));
  await copyFile(join(chartsDir, 'charts.global.js'), join(out, 'assets', 'charts.global.js'));
  await copyFile(join(chartsDir, 'charts.css'), join(out, 'assets', 'charts.css'));
  await copyFile(join(here, 'index.js'), join(out, 'assets', 'waitlist.js'));
  await copyFile(join(here, 'waitlist.css'), join(out, 'assets', 'waitlist.css'));
  await writeFile(join(out, 'assets', 'site.css'), await bundleCss(cssDir, join(chartsDir, 'charts.css'), join(here, 'waitlist.css')));
  const icon = iconSvg(s);
  await writeFile(join(out, 'assets', 'icon.svg'), icon);
  const og = ogSvg(s);
  await writeFile(join(out, 'og.svg'), og);
  if (images) {
    await writeFile(join(out, 'og.png'), await svgToPng(og));
    await writeFile(join(out, 'assets', 'icon-192.png'), await svgToPng(icon, { width: 192 }));
    await writeFile(join(out, 'assets', 'icon-180.png'), await svgToPng(icon, { width: 180 }));
    await writeFile(join(out, 'assets', 'icon-512.png'), await svgToPng(icon, { width: 512 }));
    await writeFile(join(out, 'assets', 'icon-maskable-512.png'), await svgToPng(maskableIconSvg(s), { width: 512 }));
  }
  const foot = footers ? await renderFooters(s, { fetchImpl }) : '';
  const { slot, search, resources, news, events } = await runPlugins(s, out, { fetchImpl, cacheDir, maxAgeMs, searchOpts, newsOpts });
  s.searchLive = Boolean(search?.live?.length);
  s.newsLive = Boolean(news?.live);
  // events, boards, rss: header links. Events and RSS are pages of this site; Live and Boards lead out.
  s.eventsLive = Boolean(events);
  s.liveUrl = events ? events.channelUrl : null;
  s.boardsLive = s.plugins.has('boards');
  s.rssLive = s.plugins.has('rss') && feedList(s, { news, events }).length > 0;
  // advisor: a page that answers from what this build holds. Too little to go on, no page.
  const corpus = s.plugins.has('advisor') ? advisorCorpus(s, { search, resources }) : [];
  s.advisorLive = corpus.length >= ADVISOR_MIN_DOCS;
  if (s.advisorLive) {
    await copyFile(join(here, 'advisor-client.js'), join(out, 'assets', 'advisor.js'));
    slot.cards.push(advisorCardHtml(s, corpus));
  }
  s.builderLive = s.plugins.has('builder');
  if (s.builderLive) slot.cards.push(builderCardHtml(s));
  // weekly: what people built and shared for this name this week, and the weeks before.
  const weekly = s.plugins.has('weekly') ? await fetchWeekly(s, { fetchImpl, cacheDir, ...(now ? { now } : {}) }) : null;
  s.weeklyLive = Boolean(weekly?.live);
  if (s.weeklyLive) slot.cards.push(weeklyCardHtml(s, weekly));
  // community: the name's own board, linked once it answers over HTTPS; brand.json for its look.
  if (s.plugins.has('community')) {
    s.community = (await boardLive(boardUrl(s), { fetchImpl })) ? boardUrl(s) : null;
    // The name's newsgroups (social.<name>.pit.world), linked the same way: only once they answer.
    s.social = (await socialLive(socialUrl(s), { fetchImpl })) ? socialUrl(s) : null;
    await writeFile(join(out, 'brand.json'), JSON.stringify(await brandJson(s), null, 2) + '\n');
  }
  // Assets are cached by browsers and gateways (max-age 1 h), so a page must name the
  // exact build of every script and stylesheet it needs, or a new page runs old code.
  const ver = await versionAssets(out);
  await writeFile(join(out, 'index.html'), withAssetVersion(pageHtml(s, { footers: foot, slot }), ver));
  await writeFile(join(out, '404.html'), withAssetVersion(pageHtml(s, { footers: foot, noindex: true, slot }), ver));
  const pages = s.searchLive ? await writeSearch(s, search, out, { footers: foot, slot, ver, images }) : [];
  if (s.newsLive) pages.push(...await writeNews(s, news, out, { footers: foot, ver }));
  // Games live on ONE domain, pwamart.com/games (2026-12-06). Waitlist sites have no /games/ at all,
  // not even a redirect (Anthony 2026-12-06): the path is a plain 404.
  if (s.advisorLive) pages.push(await writeAdvisor(s, corpus, out, { footers: foot, slot, ver }));
  if (s.builderLive) pages.push(await writeBuilder(s, out, { footers: foot, slot, ver }));
  if (s.weeklyLive) pages.push(...await writeWeekly(s, weekly, out, { footers: foot, slot, ver }));
  if (s.eventsLive) pages.push(await writeEvents(s, events, out, { footers: foot, slot, ver }));
  // After community is known: the board's feed is listed only when the board answers.
  const feedsHere = s.rssLive ? feedList(s, { news, events }) : [];
  if (s.rssLive) pages.push(await writeRss(s, feedsHere, out, { footers: foot, slot, ver, listing: await readLedger(cacheDir) }));
  s.extraUrls = pages.map((p) => p.url);
  await writeFile(join(out, 'site.webmanifest'), manifestJson(s, s.searchLive ? search : null));
  await writeFile(join(out, 'opensearch.xml'), openSearchXml(s));
  if (s.pwa) await writeFile(join(out, 'sw.js'), serviceWorker(ver));
  await writeFile(join(out, 'robots.txt'), robotsTxt(s));
  await writeFile(join(out, 'sitemap.xml'), sitemapXml(s, pages));
  const newsLlms = s.newsLive ? `\n\n## News\n\n${news.articles.map((article) => `- [${article.title}](${article.url}): ${article.dek}`).join('\n')}` : '';
  const eventsLlms = s.eventsLive ? `\n\n## Events\n\n- [${s.title} events](${s.url}${EVENTS_PATH}): live streams and meetings on PairUX (${events.channelUrl}); calendar ${events.calendarUrl}${events.streams.map((ev) => `\n- ${ev.start}: [${ev.title}](${ev.url})`).join('')}` : '';
  const feedsLlms = feedsHere.length ? `\n\n## Feeds\n\n${feedsHere.map((f) => `- [${f.title}](${f.url}): ${f.about}`).join('\n')}` : '';
  await writeFile(join(out, 'llms.txt'), llmsTxt(s, { extra: `${s.searchLive ? searchLlms(s, search) : ''}${newsLlms}${weeklyLlms(s, weekly)}${eventsLlms}${feedsLlms}` }));
  await writeFile(join(out, `${s.indexnowKey}.txt`), `${s.indexnowKey}\n`);
  await writeFile(join(out, '.well-known', 'openwebring.json'), JSON.stringify({ name: s.title, url: s.url, ring: 'profullstack', description: s.tagline }, null, 2) + '\n');
  return s;
}

/**
 * Write the static search pages: one per tab that has results, times each sort,
 * plus an Open Graph card per tab and search.json. Returns the sitemap entries
 * (the recommended view of each tab; the sorted views point their canonical at it).
 */
async function writeSearch(s, search, out, { footers, slot, ver, images }) {
  const pages = [];
  // The waitlist form rides along on every search page; the home page's own sections do not.
  const pageSlot = { ...slot, cards: [], sections: [] };
  for (const t of search.live) {
    const data = search.tabs[t.id];
    for (const sort of SORTS) {
      const { html, path } = searchPageHtml(s, search, t.id, sort.id, {
        chrome: ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: `${body}\n<section class="card stack" aria-label="Waitlist"><h2>Get ${esc(s.title)} when it opens</h2>${slot.hero.join('\n')}</section>`, footers, slot: pageSlot }), ver),
      });
      await mkdir(join(out, path), { recursive: true });
      await writeFile(join(out, path, 'index.html'), html);
    }
    const m = searchPageMeta(s, t.id, data);
    if (images) {
      const card = ogSvg({ ...s, kicker: `Search · ${t.label}`, title: s.title, tagline: `${t.label}: ${data.query}`, button: 'Browse the results' });
      await writeFile(join(out, tabPath(t.id), 'og.png'), await svgToPng(card));
    }
    pages.push({ url: m.url, lastmod: data.fetchedAt.slice(0, 10), image: m.image, changefreq: 'daily' });
  }
  await writeFile(join(out, 'search.json'), searchJson(s, search));
  return pages;
}

/**
 * Write the Weekly pages: weekly/ (this week), weekly/<ISO week>/ for every
 * recorded week, and weekly/weekly.json. Returns the sitemap entries; a board
 * with nothing on it yet is written (noindex) but left out of the sitemap.
 */
async function writeWeekly(s, weekly, out, { footers, slot, ver }) {
  const root = join(out, WEEKLY_PATH);
  await mkdir(root, { recursive: true });
  const pageSlot = { ...slot, cards: [], sections: [] };
  const chrome = ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: `${body}\n<section class="card stack" aria-label="Waitlist"><h2>Get ${esc(s.title)} when it opens</h2>${slot.hero.join('\n')}</section>`, footers, slot: pageSlot }), ver);
  await writeFile(join(root, 'index.html'), weeklyPageHtml(s, weekly, weekly.week, { chrome, rebase }).html);
  await writeFile(join(root, 'weekly.json'), weeklyJson(s, weekly));
  const pages = weekly.hasContent ? [{ url: weeklyMeta(s, weekly.week).url, lastmod: s.updated, changefreq: 'daily' }] : [];
  for (const week of weekly.weeks) {
    await mkdir(join(root, week.id), { recursive: true });
    await writeFile(join(root, week.id, 'index.html'), weeklyPageHtml(s, weekly, week, { chrome, rebase, current: false }).html);
    if (week.entries.length) pages.push({ url: weeklyMeta(s, week, { current: false }).url, lastmod: (week.updatedAt || week.end).slice(0, 10), changefreq: week.id === weekly.week.id ? 'daily' : 'yearly' });
  }
  return pages;
}

/** Write the Build page. Returns the sitemap entry. */
async function writeBuilder(s, out, { footers, slot, ver }) {
  const dir = join(out, BUILDER_PATH);
  await mkdir(dir, { recursive: true });
  const pageSlot = { ...slot, cards: [], sections: [], scripts: [...slot.scripts, '<script type="module" src="assets/builder.js"></script>'] };
  await mkdir(join(out, 'assets'), { recursive: true });
  await copyFile(join(here, 'builder-client.js'), join(out, 'assets', 'builder.js'));
  const { html } = builderPageHtml(s, {
    rebase,
    chrome: ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: `${body}\n<section class="card stack" aria-label="Waitlist"><h2>Get ${esc(s.title)} when it opens</h2>${slot.hero.join('\n')}</section>`, footers, slot: pageSlot }), ver),
  });
  await writeFile(join(dir, 'index.html'), html);
  // The schema is a static file on the site: nothing to run, and dbml.db opens it from the link.
  await writeFile(join(dir, 'schema.dbml'), builderSchema(s));
  return { url: builderMeta(s).url, lastmod: s.updated, changefreq: 'weekly' };
}

/** Write the Events page and its feed. Returns the sitemap entry. */
async function writeEvents(s, events, out, { footers, slot, ver }) {
  const dir = join(out, EVENTS_PATH);
  await mkdir(dir, { recursive: true });
  // The waitlist form rides along; the home page's cards and sections do not.
  const pageSlot = { ...slot, cards: [], sections: [], scripts: [...slot.scripts, LOCAL_TIME_SCRIPT] };
  const { html } = eventsPageHtml(s, events, {
    rebase,
    chrome: ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: `${body}\n<section class="card stack" aria-label="Waitlist"><h2>Get ${esc(s.title)} when it opens</h2>${slot.hero.join('\n')}</section>`, footers, slot: pageSlot }), ver),
  });
  await writeFile(join(dir, 'index.html'), html);
  await writeFile(join(dir, 'feed.xml'), eventsFeedXml(s, events));
  await writeFile(join(dir, 'events.json'), JSON.stringify(events, null, 2) + '\n');
  return { url: eventsMeta(s).url, lastmod: s.updated, changefreq: 'daily' };
}

/** Write the feeds page. Returns the sitemap entry. */
async function writeRss(s, list, out, { footers, slot, ver, listing }) {
  const dir = join(out, RSS_PATH);
  await mkdir(dir, { recursive: true });
  const pageSlot = { ...slot, cards: [], sections: [] };
  const { html } = rssPageHtml(s, list, {
    rebase,
    listing,
    chrome: ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: body, footers, slot: pageSlot }), ver),
  });
  await writeFile(join(dir, 'index.html'), html);
  await writeFile(join(dir, 'feeds.json'), JSON.stringify(list, null, 2) + '\n');
  return { url: rssMeta(s).url, lastmod: s.updated, changefreq: 'weekly' };
}

/** Below this many documents an advisor would only be guessing. */
export const ADVISOR_MIN_DOCS = 3;

/**
 * Write the Advisor page and its data: the prompt and documents (context.json,
 * prompt.txt) and the training set (dataset.jsonl). Returns the sitemap entry.
 */
async function writeAdvisor(s, corpus, out, { footers, slot, ver }) {
  const dir = join(out, ADVISOR_PATH);
  await mkdir(dir, { recursive: true });
  // The waitlist form rides along; the home page's cards and sections do not.
  const pageSlot = { ...slot, cards: [], sections: [], scripts: [...slot.scripts, '<script type="module" src="assets/advisor.js"></script>'] };
  const { html } = advisorPageHtml(s, corpus, {
    rebase,
    chrome: ({ head, body, spec }) => withAssetVersion(shellHtml(spec, { head, main: `${body}\n<section class="card stack" aria-label="Waitlist"><h2>Get ${esc(s.title)} when it opens</h2>${slot.hero.join('\n')}</section>`, footers, slot: pageSlot }), ver),
  });
  await writeFile(join(dir, 'index.html'), html);
  await writeFile(join(dir, 'context.json'), advisorContextJson(s, corpus));
  await writeFile(join(dir, 'prompt.txt'), advisorConfig(s, corpus).system + '\n');
  await writeFile(join(dir, 'dataset.jsonl'), advisorDataset(s, corpus));
  return { url: advisorMeta(s, corpus).url, lastmod: s.updated, changefreq: 'daily' };
}

/** Write the niche news index and its source-cited article pages. */
async function writeNews(s, news, out, { footers, ver }) {
  if (!news?.live) return [];
  const root = join(out, 'news');
  await mkdir(root, { recursive: true });
  const pageSlot = {
    head: [
      `<link rel="alternate" type="application/feed+json" title="${esc(s.title)} news" href="${esc(`${s.url}news/feed.json`)}">`,
      `<link rel="alternate" type="application/rss+xml" title="${esc(s.title)} news" href="${esc(`${s.url}news/feed.xml`)}">`,
      `<link rel="alternate" type="application/rss+xml" title="${esc(s.title)} comments" href="${esc(`${s.api}/api/comments/feed?dn=${encodeURIComponent(s.dn)}`)}">`,
    ],
    hero: [], cards: [], sections: [],
    scripts: news.article ? [
      '<script type="module" src="assets/comments.js"></script>',
      '<script type="module" src="https://pit.world/widgets.js"></script>',
    ] : [],
  };
  const pages = [];
  const indexUrl = `${s.url}news/`;
  const indexSpec = {
    ...s,
    url: indexUrl,
    siteUrl: s.url,
    pagePrefix: '../',
    seoTitle: `${s.title} news: ${news.topic}`,
    description: `Source-linked news and niche reporting about ${news.topic} from ${s.title}.`,
    image: s.image,
  };
  const indexHead = `${headTags(indexSpec)}\n${newsCollectionStructuredData(s, news)}`;
  const indexHtml = rebase(withAssetVersion(shellHtml(indexSpec, {
    head: indexHead,
    main: newsIndexBody(s, news),
    footers,
    slot: pageSlot,
  }), ver), '../');
  await writeFile(join(root, 'index.html'), indexHtml);
  pages.push({ url: indexUrl, lastmod: news.fetchedAt?.slice(0, 10) || s.updated, changefreq: 'daily' });

  for (const article of news.articles) {
    const dir = join(root, article.slug);
    await mkdir(dir, { recursive: true });
    const spec = {
      ...s,
      url: article.url,
      siteUrl: s.url,
      pagePrefix: '../../',
      seoTitle: `${article.title} | ${s.title}`,
      description: article.dek,
      summary: article.summary || article.dek,
      image: s.image,
      imageAlt: `${article.title} news article`,
      ogType: 'article',
    };
    const head = `${headTags(spec)}\n${newsStructuredData(s, article)}\n<meta property="article:published_time" content="${esc(article.createdAt)}">`;
    const html = rebase(withAssetVersion(shellHtml(spec, {
      head,
      main: newsArticleBody(s, news, article),
      footers,
      slot: pageSlot,
    }), ver), '../../');
    await writeFile(join(dir, 'index.html'), html);
    pages.push({ url: article.url, lastmod: article.createdAt?.slice(0, 10) || s.updated, changefreq: 'daily' });
  }

  const feedItems = news.articles.map((article) => ({
    id: article.url, url: article.url, title: article.title, summary: article.dek, date_published: article.createdAt,
  }));
  const jsonFeed = {
    version: 'https://jsonfeed.org/version/1.1',
    title: `${s.title} news`,
    home_page_url: indexUrl,
    feed_url: `${indexUrl}feed.json`,
    description: `Source-linked articles about ${news.topic}.`,
    items: feedItems,
  };
  const rssItems = feedItems.map((item) => `<item><title>${esc(item.title)}</title><link>${esc(item.url)}</link><guid>${esc(item.id)}</guid><pubDate>${new Date(item.date_published).toUTCString()}</pubDate><description>${esc(item.summary)}</description></item>`).join('');
  const rss = `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${esc(s.title)} news</title><link>${esc(indexUrl)}</link><atom:link href="${esc(`${indexUrl}feed.xml`)}" rel="self" type="application/rss+xml"/><description>${esc(`Source-linked articles about ${news.topic}.`)}</description>${rssItems}</channel></rss>\n`;
  await writeFile(join(root, 'feed.json'), `${JSON.stringify(jsonFeed, null, 2)}\n`);
  await writeFile(join(root, 'feed.xml'), rss);
  return pages;
}

/** A short hash of everything in assets/; module imports between assets carry it too. */
export async function versionAssets(out) {
  const dir = join(out, 'assets');
  const names = (await readdir(dir)).sort();
  const h = createHash('sha256');
  for (const n of names) h.update(n).update(await readFile(join(dir, n)));
  const ver = h.digest('hex').slice(0, 10);
  for (const n of names.filter((x) => x.endsWith('.js'))) {
    const f = join(dir, n);
    const src = await readFile(f, 'utf8');
    const next = src.replace(/(from\s+|import\s*\(\s*)(['"])(\.\/[^'"?]+\.js)\2/g, (_, pre, q, path) => `${pre}${q}${path}?v=${ver}${q}`);
    if (next !== src) await writeFile(f, next);
  }
  return ver;
}

/** assets/x.css -> assets/x.css?v=<ver> in href/src attributes. */
export function withAssetVersion(html, ver) {
  return html.replace(/((?:href|src)=")((?:\.\.\/)*assets\/[^"?#]+)(")/g, `$1$2?v=${ver}$3`);
}

/** Build many: specs is an array; each lands in `${outRoot}/${name}`. */
export async function buildMany(specs, outRoot, opts = {}) {
  const done = [];
  for (const spec of specs) done.push(await buildSite(spec, join(outRoot, spec.name), opts));
  return done;
}

export async function readSpecs(file) {
  const data = JSON.parse(await readFile(file, 'utf8'));
  return Array.isArray(data) ? data : data.sites;
}

