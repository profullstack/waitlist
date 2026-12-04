/**
 * @profullstack/waitlist/seo: everything a search engine, a link unfurler or an
 * answer engine reads about one waitlist site, derived from its spec.
 *
 * - head tags: title, description, canonical, robots, theme-color, icons,
 *   Open Graph and Twitter cards with a real 1200x630 PNG
 * - JSON-LD: WebSite + Organization + WebPage + FAQPage (the same Q&As are on the page)
 * - llms.txt, robots.txt (AI crawlers allowed), sitemap.xml, IndexNow key file
 *
 * Every derived value can be overridden per site in sites.json (see normalize in build.js).
 */
import { createHash } from 'node:crypto';

export function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

export const OG_WIDTH = 1200;
export const OG_HEIGHT = 630;

const MONO = "'DejaVu Sans Mono', 'Liberation Mono', 'Courier New', monospace";
const SANS = "'DejaVu Sans', 'Liberation Sans', Arial, sans-serif";

/** Colors and type per look, mirrored from @profullstack/css/looks.css. */
export const PALETTES = {
  neon: { bg: '#07020f', bg2: '#1b0830', ink: '#f2e9ff', muted: '#c7b4e8', title: '#ff2bd6', accent: '#33f6ff', onAccent: '#07020f', font: SANS, deco: 'glow' },
  matrix: { bg: '#000000', bg2: '#001a06', ink: '#b6ffc8', muted: '#6fdc8c', title: '#00ff41', accent: '#00ff41', onAccent: '#000000', font: MONO, deco: 'rain' },
  terminal: { bg: '#0b0b0b', bg2: '#1c1c1c', ink: '#d0d0d0', muted: '#9e9e9e', title: '#5fd700', accent: '#5fd700', onAccent: '#000000', font: MONO, deco: 'prompt' },
  amber: { bg: '#0d0800', bg2: '#1e1200', ink: '#ffb000', muted: '#d99a2b', title: '#ffb000', accent: '#ffcc66', onAccent: '#1a0f00', font: MONO, deco: 'scan' },
  synthwave: { bg: '#12002b', bg2: '#2b0057', ink: '#ffffff', muted: '#f3c6ff', title: '#ffd319', accent: '#ff2975', onAccent: '#ffffff', font: SANS, deco: 'grid' },
  geocities: { bg: '#000033', bg2: '#000080', ink: '#ffffff', muted: '#00ff00', title: '#ffff00', accent: '#c0c0c0', onAccent: '#000000', font: "'Comic Neue', 'Comic Sans MS', " + SANS, deco: 'stars' },
  vaporwave: { bg: '#ffd6f5', bg2: '#c2f0ff', ink: '#2d1b46', muted: '#5b3f7a', title: '#ff71ce', accent: '#b967ff', onAccent: '#ffffff', font: SANS, deco: 'shadow' },
};

export function paletteFor(look) {
  return PALETTES[look] || PALETTES.terminal;
}

/** Cut to `max` chars on a word boundary, adding an ellipsis when cut. */
export function clip(text, max) {
  const t = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(' ');
  return (sp > max * 0.6 ? cut.slice(0, sp) : cut).replace(/[\s,.;:]+$/, '') + '…';
}

/** Greedy word wrap at ~`width` chars per line, at most `lines` lines. */
export function wrap(text, width, lines = 3) {
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= width) cur += ' ' + w;
    else { out.push(cur); cur = w; }
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = clip(kept[lines - 1] + ' ' + out.slice(lines).join(' '), width);
    return kept;
  }
  return out;
}

function sentence(t) {
  const s = String(t ?? '').trim();
  return !s || /[.!?…]$/.test(s) ? s : s + '.';
}

/** Default derived SEO fields for a normalized spec `s` (overrides already applied by the caller). */
export function seoDefaults(s) {
  const points = s.points || [];
  const where = s.moshpit ? ` on the Moshpit` : '';
  return {
    seoTitle: clip(`${s.title}: ${s.tagline.replace(/[.!]$/, '')}`, 70),
    description: clip(`${sentence(s.tagline)}${points.length ? ` ${sentence(points.slice(0, 2).join('. '))}` : ''} Join the waitlist.`, 160),
    summary: `${s.title} is a new site${where} that is not open yet. ${sentence(s.tagline)} Join the waitlist to get one email when it opens.`,
    imageAlt: `${s.title}: ${s.tagline}`,
    faq: defaultFaq(s),
  };
}

/** 3-5 Q&As written from the site's own name, tagline and points. */
export function defaultFaq(s) {
  const points = s.points || [];
  const faq = [{ q: `What is ${s.title}?`, a: `${sentence(s.tagline)} ${s.title} is not open yet: this page is its waitlist.` }];
  if (points.length) faq.push({ q: `What will ${s.title} offer?`, a: sentence(points.map((p) => p.replace(/[.]$/, '')).join('; ')) });
  faq.push({ q: `When does ${s.title} open, and how do I get in?`, a: `There is no public launch date yet. Enter your email on this page and confirm it; you get one email when ${s.title} opens, nothing else.` });
  faq.push({ q: `Does joining the ${s.title} waitlist cost anything?`, a: `No. Joining is free and needs only an email address. Each confirmed address counts once, and the live count of who is waiting is shown on the page.` });
  if (s.moshpit) {
    faq.push({ q: `Where is ${s.title} on the web?`, a: `${s.name} is a Moshpit name: it opens at https://${s.name} in a Moshpit-aware browser or resolver, and at https://${s.host}/ on the regular web through the pit.world relay.` });
  }
  return faq.slice(0, 5);
}

/** The <head> tags for SEO and social cards. `s` is a normalized spec with seo fields. */
export function headTags(s, { noindex = false } = {}) {
  const p = paletteFor(s.look);
  const t = [
    `<title>${esc(s.seoTitle)}</title>`,
    `<meta name="description" content="${esc(s.description)}">`,
    `<meta name="robots" content="${noindex ? 'noindex, follow' : 'index, follow, max-image-preview:large, max-snippet:-1'}">`,
    `<link rel="canonical" href="${esc(s.url)}">`,
    s.moshpit && s.nativeUrl !== s.url ? `<link rel="alternate" href="${esc(s.nativeUrl)}" title="${esc(s.name)} on the Moshpit">` : '',
    `<meta name="theme-color" content="${esc(s.themeColor || p.bg)}">`,
    `<meta name="color-scheme" content="${s.look === 'vaporwave' ? 'light' : 'dark'}">`,
    `<link rel="icon" href="assets/icon.svg" type="image/svg+xml">`,
    `<link rel="icon" href="assets/icon-192.png" type="image/png" sizes="192x192">`,
    `<link rel="apple-touch-icon" href="assets/icon-180.png">`,
    `<link rel="alternate" type="text/plain" href="${esc(s.siteUrl || s.url)}llms.txt" title="llms.txt">`,
    `<link rel="manifest" href="site.webmanifest">`,
    `<link rel="search" type="application/opensearchdescription+xml" href="opensearch.xml" title="${esc(s.title)}">`,
    `<meta name="application-name" content="${esc(s.title)}">`,
    `<meta name="apple-mobile-web-app-title" content="${esc(s.title)}">`,
    `<meta name="mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-capable" content="yes">`,
    `<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">`,
    `<meta property="og:type" content="${esc(s.ogType || 'website')}">`,
    `<meta property="og:site_name" content="${esc(s.siteName)}">`,
    `<meta property="og:locale" content="${esc(s.locale)}">`,
    `<meta property="og:title" content="${esc(s.seoTitle)}">`,
    `<meta property="og:description" content="${esc(s.description)}">`,
    `<meta property="og:url" content="${esc(s.url)}">`,
    `<meta property="og:image" content="${esc(s.image)}">`,
    s.image.startsWith('https:') ? `<meta property="og:image:secure_url" content="${esc(s.image)}">` : '',
    `<meta property="og:image:type" content="image/png">`,
    `<meta property="og:image:width" content="${OG_WIDTH}">`,
    `<meta property="og:image:height" content="${OG_HEIGHT}">`,
    `<meta property="og:image:alt" content="${esc(s.imageAlt)}">`,
    `<meta name="twitter:card" content="summary_large_image">`,
    `<meta name="twitter:title" content="${esc(s.seoTitle)}">`,
    `<meta name="twitter:description" content="${esc(s.description)}">`,
    `<meta name="twitter:image" content="${esc(s.image)}">`,
    `<meta name="twitter:image:alt" content="${esc(s.imageAlt)}">`,
    s.twitter ? `<meta name="twitter:site" content="${esc(s.twitter)}">` : '',
    s.keywords?.length ? `<meta name="keywords" content="${esc(s.keywords.join(', '))}">` : '',
  ];
  return t.filter(Boolean).join('\n');
}

/** JSON-LD @graph: WebSite, Organization, WebPage and FAQPage (plus any `schema` extras from the spec). */
export function jsonLd(s) {
  const id = (frag) => `${s.url}#${frag}`;
  const graph = [
    { '@type': 'WebSite', '@id': id('website'), name: s.title, alternateName: s.moshpit ? [s.name, s.host] : undefined, url: s.url, description: s.description, inLanguage: s.lang, publisher: { '@id': id('org') } },
    { '@type': 'Organization', '@id': id('org'), name: s.title, url: s.url, logo: { '@type': 'ImageObject', url: `${s.url}assets/icon-192.png`, width: 192, height: 192 }, sameAs: s.sameAs?.length ? s.sameAs : undefined, parentOrganization: s.publisher ? { '@type': 'Organization', name: s.publisher.name, url: s.publisher.url } : undefined },
    { '@type': 'WebPage', '@id': id('page'), url: s.url, name: s.seoTitle, description: s.summary, inLanguage: s.lang, isPartOf: { '@id': id('website') }, about: { '@id': id('org') }, primaryImageOfPage: { '@type': 'ImageObject', url: s.image, width: OG_WIDTH, height: OG_HEIGHT }, potentialAction: { '@type': 'JoinAction', name: s.button, target: s.url } },
    { '@type': 'FAQPage', '@id': id('faq'), mainEntity: s.faq.map((f) => ({ '@type': 'Question', name: f.q, acceptedAnswer: { '@type': 'Answer', text: f.a } })) },
    ...(Array.isArray(s.schema) ? s.schema : s.schema ? [s.schema] : []),
  ];
  return JSON.stringify({ '@context': 'https://schema.org', '@graph': graph });
}

/** Inline-safe JSON-LD script tag (no `</script>` breakout). */
export function jsonLdTag(s) {
  return `<script type="application/ld+json">${jsonLd(s).replace(/</g, '\\u003c')}</script>`;
}

/** The visible FAQ section: same questions as the FAQPage JSON-LD. */
export function faqHtml(s, { comments = false } = {}) {
  if (!s.faq.length) return '';
  const thread = (f, i) => comments ? `<comments-board compact dn="${esc(s.dn)}" api="${esc(s.api)}" item="faq:${i + 1}" subject="${esc(`Re: ${f.q}`.slice(0, 120))}"></comments-board>` : '';
  return `<section class="card stack waitlist-faq" aria-labelledby="faq"><h2 id="faq">Questions</h2>
    ${s.faq.map((f, i) => `<details><summary>${esc(f.q)}</summary><p>${esc(f.a)}</p>${thread(f, i)}</details>`).join('\n    ')}
  </section>`;
}

/** llms.txt (llmstxt.org): what it is, who it's for, status, how to join. */
export function llmsTxt(s, { extra = '' } = {}) {
  const lines = [
    `# ${s.title}`,
    '',
    `> ${s.summary}`,
    '',
    `- Status: waitlist (not launched yet)`,
    `- Site: ${s.url}`,
    s.moshpit ? `- Moshpit name: https://${s.name}` : null,
    s.audience ? `- Who it is for: ${s.audience}` : null,
    `- How to join: enter an email at ${s.url} and confirm it, or POST {"email":"you@example.com","dn":"${s.dn}"} to ${s.api}/api/waitlist`,
    `- Waitlist count: ${s.api}/api/waitlist/stats?dn=${encodeURIComponent(s.dn)}`,
    '',
  ].filter((l) => l !== null);
  if (s.points.length) lines.push('## What is coming', '', ...s.points.map((p) => `- ${p}`), '');
  lines.push('## Questions', '');
  for (const f of s.faq) lines.push(`### ${f.q}`, '', f.a, '');
  if (extra) lines.push(extra);
  lines.push('## Links', '', `- [Home](${s.url}): the waitlist page`, `- [Sitemap](${s.url}sitemap.xml)`, `- [Web app manifest](${s.url}site.webmanifest)`);
  if (extra) lines.push(`- [Search results as JSON](${s.url}search.json)`);
  if (s.moshpit) lines.push(`- [pit.world directory](https://pit.world/directory): other Moshpit names`);
  return lines.join('\n') + '\n';
}

/** AI and answer-engine crawlers we welcome by name (plus everyone else via *). */
export const AI_CRAWLERS = [
  'GPTBot', 'OAI-SearchBot', 'ChatGPT-User', 'ClaudeBot', 'Claude-SearchBot', 'Claude-User', 'anthropic-ai',
  'PerplexityBot', 'Perplexity-User', 'Google-Extended', 'Applebot', 'Applebot-Extended', 'Bingbot', 'DuckDuckBot',
  'DuckAssistBot', 'CCBot', 'Meta-ExternalAgent', 'Amazonbot', 'cohere-ai', 'MistralAI-User', 'YouBot', 'PhindBot',
];

export function robotsTxt(s) {
  return `# ${s.title}: crawlers and AI answer engines welcome.\n${AI_CRAWLERS.map((b) => `User-agent: ${b}`).join('\n')}\nAllow: /\n\nUser-agent: *\nAllow: /\n\nSitemap: ${s.url}sitemap.xml\n`;
}

/** sitemap.xml: the home page, then `extra` pages ({ url, lastmod, image, changefreq }). */
export function sitemapXml(s, extra = []) {
  const url = (u) => `  <url><loc>${esc(u.url)}</loc><lastmod>${u.lastmod}</lastmod><changefreq>${u.changefreq || 'weekly'}</changefreq>${u.image ? `<image:image><image:loc>${esc(u.image)}</image:loc></image:image>` : ''}</url>\n`;
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${[{ url: s.url, lastmod: s.updated, image: s.image }, ...extra].map(url).join('')}</urlset>\n`;
}

/** A stable IndexNow key for a name (hex, 32 chars); override with spec.indexnowKey. */
export function indexNowKey(name) {
  return createHash('sha256').update(`waitlist-indexnow:${name}`).digest('hex').slice(0, 32);
}

/** Ping IndexNow (Bing, Yandex, Seznam, Naver share it) for each built site. Never throws. */
export async function pingIndexNow(sites, { fetchImpl = globalThis.fetch, endpoint = 'https://api.indexnow.org/indexnow' } = {}) {
  const results = [];
  for (const s of sites) {
    const host = new URL(s.url).host;
    try {
      const res = await fetchImpl(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key: s.indexnowKey, keyLocation: `${s.url}${s.indexnowKey}.txt`, urlList: [s.url, `${s.url}llms.txt`, ...(s.extraUrls || [])].slice(0, 100) }),
      });
      results.push({ host, status: res.status });
    } catch (err) {
      results.push({ host, status: 0, error: err.message });
    }
  }
  return results;
}

// ---------- images ----------

function decoration(p, w, h, name) {
  let h32 = 0;
  for (const ch of name) h32 = (h32 * 31 + ch.charCodeAt(0)) >>> 0;
  const rnd = () => ((h32 = (h32 * 1103515245 + 12345) >>> 0) / 2 ** 32);
  switch (p.deco) {
    case 'grid': {
      let g = `<rect y="${h * 0.62}" width="${w}" height="${h * 0.38}" fill="#12002b"/>`;
      for (let i = 0; i <= 8; i++) { const y = h * 0.62 + (h * 0.38) * (i / 8) ** 2; g += `<line x1="0" y1="${y.toFixed(1)}" x2="${w}" y2="${y.toFixed(1)}" stroke="#ff2975" stroke-opacity=".55" stroke-width="2"/>`; }
      for (let i = -12; i <= 12; i++) g += `<line x1="${w / 2 + i * 40}" y1="${h * 0.62}" x2="${w / 2 + i * 220}" y2="${h}" stroke="#ff2975" stroke-opacity=".55" stroke-width="2"/>`;
      return `<circle cx="${w * 0.8}" cy="${h * 0.62}" r="150" fill="url(#sun)"/>${g}`;
    }
    case 'stars': {
      let g = '';
      for (let i = 0; i < 90; i++) g += `<circle cx="${(rnd() * w).toFixed(0)}" cy="${(rnd() * h).toFixed(0)}" r="${(1 + rnd() * 2).toFixed(1)}" fill="${rnd() > 0.5 ? '#ffffff' : '#ffff66'}"/>`;
      return g + `<rect x="10" y="10" width="${w - 20}" height="${h - 20}" fill="none" stroke="#c0c0c0" stroke-width="8"/>`;
    }
    case 'rain': {
      let g = '';
      for (let x = 20; x < w; x += 46) {
        const len = 4 + Math.floor(rnd() * 10), y0 = Math.floor(rnd() * 12);
        for (let j = 0; j < len; j++) g += `<text x="${x}" y="${(y0 + j) * 34}" font-family="${MONO}" font-size="26" fill="#00ff41" fill-opacity="${(0.08 + 0.25 * (j / len)).toFixed(2)}">${rnd() > 0.5 ? '1' : '0'}</text>`;
      }
      return g;
    }
    case 'scan': {
      let g = '';
      for (let y = 0; y < h; y += 6) g += `<rect y="${y}" width="${w}" height="2" fill="#000" fill-opacity=".35"/>`;
      return g;
    }
    case 'prompt':
      return `<rect x="40" y="36" width="${w - 80}" height="44" rx="8" fill="#1c1c1c"/><circle cx="70" cy="58" r="8" fill="#ff5f56"/><circle cx="96" cy="58" r="8" fill="#ffbd2e"/><circle cx="122" cy="58" r="8" fill="#27c93f"/>`;
    case 'glow':
      return `<rect x="24" y="24" width="${w - 48}" height="${h - 48}" rx="28" fill="none" stroke="#ff2bd6" stroke-width="4" filter="url(#glow)"/>`;
    case 'shadow':
      return `<rect x="56" y="56" width="${w - 112}" height="${h - 112}" fill="#2d1b46"/><rect x="40" y="40" width="${w - 112}" height="${h - 112}" fill="#ffffff" fill-opacity=".85" stroke="#2d1b46" stroke-width="4"/>`;
    default:
      return '';
  }
}

/** The 1200x630 Open Graph card as SVG, in the site's look. */
export function ogSvg(s) {
  const p = paletteFor(s.look);
  const W = OG_WIDTH, H = OG_HEIGHT, X = 80;
  const mono = p.font === MONO;
  const titleText = s.look === 'terminal' ? `$ ${s.title}_` : s.look === 'vaporwave' ? s.title.toUpperCase() : s.title;
  const charW = s.look === "vaporwave" ? 0.8 : mono ? 0.62 : 0.66;
  const titleSize = Math.max(56, Math.min(124, Math.floor((W - 2 * X) / (titleText.length * charW))));
  const tagSize = 42;
  const tagLines = wrap(s.tagline, Math.floor((W - 2 * X) / (tagSize * (mono ? 0.61 : 0.53))), 3);
  const titleY = 268;
  const tagY0 = titleY + 40 + tagSize;
  const shadow = s.look === 'geocities' ? `<text x="${X + 5}" y="${titleY + 5}" font-family="${p.font}" font-size="${titleSize}" font-weight="700" fill="#ff0000">${esc(titleText)}</text>`
    : s.look === 'vaporwave' ? `<text x="${X + 5}" y="${titleY + 5}" font-family="${p.font}" font-size="${titleSize}" font-weight="700" fill="#01cdfe">${esc(titleText)}</text>` : '';
  const glow = ['neon', 'matrix', 'amber', 'synthwave'].includes(s.look) ? ' filter="url(#glow)"' : '';
  const kicker = esc(s.kicker.toUpperCase());
  const kickerW = Math.min(W - 2 * X, kicker.length * 17 + 48);
  const cta = esc(s.button);
  const ctaW = cta.length * 17 + 56;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${p.bg}"/><stop offset="1" stop-color="${p.bg2}"/></linearGradient>
  <radialGradient id="sun"><stop offset="0" stop-color="#ffd319"/><stop offset="1" stop-color="#ff2975"/></radialGradient>
  <filter id="glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="6" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter>
</defs>
<rect width="${W}" height="${H}" fill="url(#bg)"/>
${decoration(p, W, H, s.name)}
<rect x="${X}" y="84" width="${kickerW}" height="44" rx="${s.look === 'geocities' || s.look === 'vaporwave' ? 0 : 22}" fill="${p.accent}" fill-opacity=".16" stroke="${p.accent}" stroke-width="2"/>
<text x="${X + 22}" y="114" font-family="${MONO}" font-size="22" letter-spacing="2" fill="${p.accent}">${kicker}</text>
${shadow}<text x="${X}" y="${titleY}" font-family="${p.font}" font-size="${titleSize}" font-weight="700" fill="${p.title}"${glow}>${esc(titleText)}</text>
${tagLines.map((l, i) => `<text x="${X}" y="${tagY0 + i * (tagSize + 14)}" font-family="${p.font}" font-size="${tagSize}" fill="${p.ink}">${esc(l)}</text>`).join('\n')}
<rect x="${X}" y="${H - 122}" width="${ctaW}" height="62" rx="${s.look === 'geocities' || s.look === 'vaporwave' ? 0 : 12}" fill="${p.accent}"/>
<text x="${X + 28}" y="${H - 81}" font-family="${SANS}" font-size="28" font-weight="700" fill="${p.onAccent}">${cta}</text>
<text x="${W - X}" y="${H - 80}" text-anchor="end" font-family="${MONO}" font-size="26" fill="${p.muted}">${esc(s.moshpit ? s.name : new URL(s.url).host)}</text>
</svg>
`;
}

/** Square icon SVG in the look's colors. */
export function iconSvg(s) {
  const p = paletteFor(s.look);
  const ch = esc((s.name.match(/[a-z0-9]/i) || ['?'])[0].toUpperCase());
  return `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${p.bg}"/><rect x="2" y="2" width="60" height="60" rx="12" fill="none" stroke="${p.accent}" stroke-width="3"/><text x="32" y="45" text-anchor="middle" font-family="${MONO}" font-size="36" font-weight="700" fill="${p.title}">${ch}</text></svg>\n`;
}

let resvg;
/** SVG -> PNG with @resvg/resvg-js (prebuilt native, no system deps). `width` scales the output. */
export async function svgToPng(svg, { width, fontFiles = [] } = {}) {
  resvg ??= (await import('@resvg/resvg-js')).Resvg;
  const r = new resvg(svg, {
    fitTo: width ? { mode: 'width', value: width } : { mode: 'original' },
    font: { loadSystemFonts: true, fontFiles, defaultFontFamily: 'DejaVu Sans' },
    background: 'rgba(0,0,0,0)',
  });
  return Buffer.from(r.render().asPng());
}

/** Width and height from a PNG's IHDR chunk. */
export function pngSize(buf) {
  if (buf.length < 24 || buf.readUInt32BE(0) !== 0x89504e47 || buf.toString('latin1', 12, 16) !== 'IHDR') return null;
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}
