/**
 * @profullstack/waitlist/build: write a complete static waitlist site (no server)
 * for one name, ready for `c0mpute hosting publish <dir> --name <site>`.
 */
import { mkdir, writeFile, copyFile, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = dirname(fileURLToPath(import.meta.url));

/** The crawlproof project every Moshpit landing and parked page reports to. */
export const MOSHPIT_STATS_SITE = '2cbffe9d-1b6e-43f0-85f3-3cadee132048';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/** Every look @profullstack/css/looks ships. */
export const LOOKS = ['neon', 'matrix', 'terminal', 'amber', 'synthwave', 'geocities', 'vaporwave'];

/**
 * A look that fits the name when none is given: newsgroup hierarchies get their
 * era (comp.* a terminal, alt.* a GeoCities page, sci.* the matrix, rec.* synthwave),
 * anything else a stable pick from the name.
 */
export function lookFor(name) {
  const first = name.split('.')[0];
  const byPrefix = { comp: 'terminal', news: 'amber', alt: 'geocities', sci: 'matrix', rec: 'synthwave', soc: 'vaporwave', talk: 'neon', misc: 'amber' };
  if (byPrefix[first]) return byPrefix[first];
  const ending = name.split('.').pop();
  const byEnding = { cli: 'terminal', pit: 'terminal', dns: 'terminal', v6: 'terminal', onions: 'matrix', agent: 'matrix', desktop: 'vaporwave', politics: 'neon', lobby: 'amber', whatever: 'geocities', yeah: 'synthwave', rank: 'neon' };
  if (byEnding[ending]) return byEnding[ending];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return LOOKS[h % LOOKS.length];
}

/** A Moshpit name (label.ending, no dot-TLD of the old internet) -> its pit.world relay host. */
export function relayHost(name) {
  return name.endsWith('.pit.world') ? name : `${name}.pit.world`;
}

/** Fill defaults and validate one site spec. */
export function normalize(spec) {
  const name = String(spec.name || '').trim().toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) throw new Error(`bad name: ${spec.name}`);
  const moshpit = spec.moshpit ?? !/\.(com|org|net|io|dev|app|sh|xyz|me|info|co|ai)$/.test(name);
  const host = spec.host || (moshpit ? relayHost(name) : name);
  return {
    name,
    host,
    moshpit,
    dn: spec.dn || name,
    title: spec.title || name,
    tagline: spec.tagline || `${name} is coming soon.`,
    about: spec.about || '',
    points: Array.isArray(spec.points) ? spec.points : [],
    kicker: spec.kicker || (moshpit ? 'Coming soon on the Moshpit' : 'Coming soon'),
    button: spec.button || 'Join the waitlist',
    api: spec.api || 'https://moshcoding.com',
    theme: spec.theme || 'dark',
    look: LOOKS.includes(spec.look) ? spec.look : lookFor(name),
    marquee: spec.marquee || `Welcome to ${name}! You are visitor #000${(name.length * 7919) % 9000 + 1000}. Sign the waitlist below!`,
    crawlproof: spec.crawlproof === undefined ? (moshpit ? MOSHPIT_STATS_SITE : null) : spec.crawlproof,
  };
}

/** The page HTML. `footers` is pre-rendered HTML (webring row, pit.world footer) placed last. */
export function pageHtml(s, { footers = '' } = {}) {
  const url = `https://${s.host}/`;
  const desc = `${s.tagline} Join the waitlist.`;
  const points = s.points.length
    ? `<section class="stack" aria-labelledby="what"><h2 id="what">What's coming</h2><ul class="waitlist-points">${s.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul></section>`
    : '';
  const about = s.about ? `<p>${esc(s.about)}</p>` : '';
  const ld = { '@context': 'https://schema.org', '@type': 'WebSite', name: s.title, url, description: desc };
  return `<!doctype html>
<html lang="en" data-theme="${esc(s.theme)}" data-look="${esc(s.look)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(s.title)}: ${esc(s.tagline)}</title>
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:title" content="${esc(s.title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta name="twitter:card" content="summary">
<link rel="icon" href="assets/icon.svg" type="image/svg+xml">
<link rel="stylesheet" href="assets/profullstack.css">
<link rel="stylesheet" href="assets/looks.css">
<link rel="stylesheet" href="assets/charts.css">
<link rel="stylesheet" href="assets/waitlist.css">
<script type="application/ld+json">${JSON.stringify(ld).replace(/</g, '\\u003c')}</script>
</head>
<body class="waitlist-page">
<div data-look-marquee aria-hidden="true"><span>${esc(s.marquee)}</span></div>
<main class="container">
  <header class="waitlist-hero stack" data-space="lg">
    <p class="waitlist-kicker"><span class="badge">${esc(s.kicker)}</span></p>
    <h1>${esc(s.title)}</h1>
    <p class="waitlist-tagline">${esc(s.tagline)}</p>
    ${about}
    <waitlist-form dn="${esc(s.dn)}" api="${esc(s.api)}" button="${esc(s.button)}">
      <form class="stack" method="post" action="${esc(s.api)}/api/waitlist"><label for="wl-email">Email</label>
      <div class="field-group"><input id="wl-email" name="email" type="email" autocomplete="email" required><button type="submit">${esc(s.button)}</button></div></form>
    </waitlist-form>
  </header>
  <div class="grid" data-columns="2">
    ${points ? `<div class="card">${points}</div>` : ''}
    <section class="card stack" aria-labelledby="count"><h2 id="count">Who's waiting</h2>
      <waitlist-stats dn="${esc(s.dn)}" api="${esc(s.api)}" days="30"></waitlist-stats>
    </section>
  </div>
  <p class="waitlist-meta">${s.moshpit ? `Also at <a href="https://${esc(s.name)}">https://${esc(s.name)}</a> on the Moshpit. ` : ''}One email when it opens, nothing else. Hosted on <a href="https://c0mpute.com/hosting">c0mpute</a>.</p>
</main>
<footer class="site-footer container"><p class="waitlist-meta">${esc(s.title)} · <a href="https://pit.world/directory">pit.world directory</a></p></footer>
${footers}
<script src="assets/charts.global.js"></script>
<script type="module" src="assets/waitlist.js"></script>
${s.crawlproof ? `<script defer data-site="${esc(s.crawlproof)}" src="https://crawlproof.com/stats.js"></script>` : ''}
</body>
</html>
`;
}

export function iconSvg(name) {
  const ch = esc((name.match(/[a-z0-9]/i) || ['?'])[0].toUpperCase());
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="#111"/><text x="32" y="44" text-anchor="middle" font-family="ui-monospace,monospace" font-size="36" font-weight="700" fill="#7CFC00">${ch}</text></svg>\n`;
}

/** Render the shared footers for a host: the Profullstack webring row, then (Moshpit names only) the pit.world footer. */
export async function renderFooters(s, { fetchImpl = globalThis.fetch } = {}) {
  let out = '';
  try {
    const { footerHtml } = await import('@profullstack/footer');
    out += await footerHtml({ site: `https://${s.host}/`, since: 2026 });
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

/** Write the site for one spec into `out`. Returns the normalized spec. */
export async function buildSite(spec, out, { footers = true, fetchImpl } = {}) {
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
  await writeFile(join(out, 'assets', 'icon.svg'), iconSvg(s.name));
  const foot = footers ? await renderFooters(s, { fetchImpl }) : '';
  const html = pageHtml(s, { footers: foot });
  await writeFile(join(out, 'index.html'), html);
  await writeFile(join(out, '404.html'), html);
  await writeFile(join(out, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: https://${s.host}/sitemap.xml\n`);
  await writeFile(join(out, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"><url><loc>https://${s.host}/</loc></url></urlset>\n`);
  await writeFile(join(out, '.well-known', 'openwebring.json'), JSON.stringify({ name: s.title, url: `https://${s.host}/`, ring: 'profullstack', description: s.tagline }, null, 2) + '\n');
  return s;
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
