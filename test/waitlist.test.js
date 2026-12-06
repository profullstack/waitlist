import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cleanEmail, refFrom, messageFor, join as joinList, stats, chartsFn } from '../src/index.js';
import { normalize, pageHtml, lookFor, LOOKS, relayHost, buildSite, esc } from '../src/build.js';
import { jsonLd, llmsTxt, robotsTxt, sitemapXml, ogSvg, svgToPng, pngSize, OG_WIDTH, OG_HEIGHT, clip, wrap, pingIndexNow } from '../src/seo.js';

test('cleanEmail and refFrom', () => {
  assert.equal(cleanEmail('  a@b.co '), 'a@b.co');
  assert.equal(cleanEmail('nope'), null);
  assert.equal(refFrom('https://x.y/?ref=ab<c>d'), 'abcd');
  assert.equal(refFrom('https://x.y/'), null);
});

test('messageFor covers pending, already, error', () => {
  assert.equal(messageFor({ ok: true, pending: true }, 'a@b.co').tone, 'success');
  assert.match(messageFor({ ok: true, already: true }, 'a@b.co').text, /already/);
  assert.equal(messageFor({ ok: false, error: 'x' }).text, 'x');
});

test('join posts JSON to the API and never throws', async () => {
  let seen;
  const fetchImpl = async (url, init) => { seen = { url, body: JSON.parse(init.body) }; return { ok: true, status: 200, json: async () => ({ ok: true, pending: true }) }; };
  const r = await joinList({ email: 'a@b.co', dn: 'alt.atheism', api: 'https://api.test', fetchImpl });
  assert.equal(seen.url, 'https://api.test/api/waitlist');
  assert.deepEqual(seen.body, { email: 'a@b.co', dn: 'alt.atheism', ref: null });
  assert.equal(r.ok, true);
  const down = await joinList({ email: 'a@b.co', dn: 'x.y', fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(down.ok, false);
  assert.equal((await joinList({ email: 'bad', dn: 'x.y' })).status, 400);
});

test('stats returns null on failure', async () => {
  assert.equal(await stats({ dn: 'x.y', fetchImpl: async () => ({ ok: false }) }), null);
  const s = await stats({ dn: 'x.y', fetchImpl: async (u) => ({ ok: true, json: async () => ({ total: 2, url: u }) }) });
  assert.match(s.url, /dn=x\.y/);
});

test('chartsFn accepts the function, a namespace, or nothing', () => {
  const f = () => {};
  assert.equal(chartsFn(f), f);
  assert.equal(chartsFn({ default: f }), f);
  assert.equal(chartsFn(undefined), null);
});

test('lookFor maps newsgroup hierarchies to eras and is stable', () => {
  assert.equal(lookFor('comp.unix'), 'terminal');
  assert.equal(lookFor('alt.atheism'), 'geocities');
  assert.equal(lookFor('sci.crypt'), 'matrix');
  assert.equal(lookFor('rec.humor'), 'synthwave');
  assert.ok(LOOKS.includes(lookFor('hawaiian.chicken')));
  assert.equal(lookFor('hawaiian.chicken'), lookFor('hawaiian.chicken'));
});

test('normalize: Moshpit names relay through pit.world; explicit look wins', () => {
  const s = normalize({ name: 'alt.atheism', look: 'neon' });
  assert.equal(s.host, 'alt.atheism.pit.world');
  assert.equal(s.look, 'neon');
  assert.equal(s.moshpit, true);
  assert.equal(normalize({ name: 'example.com' }).host, 'example.com');
  assert.equal(relayHost('a.b.pit.world'), 'a.b.pit.world');
  assert.throws(() => normalize({ name: 'bad name' }));
});

test('pageHtml escapes copy and wires the look, form and stats', () => {
  const html = pageHtml(normalize({ name: 'alt.atheism', tagline: '<b>hi</b>', points: ['x & y'] }));
  assert.match(html, /data-look="geocities"/);
  assert.match(html, /<waitlist-form dn="alt\.atheism"/);
  assert.match(html, /<waitlist-stats dn="alt\.atheism"/);
  assert.match(html, /&lt;b&gt;hi&lt;\/b&gt;/);
  assert.match(html, /x &amp; y/);
  assert.match(html, /data-look-marquee/);
  assert.match(html, /crawlproof\.com\/stats\.js/);
  assert.equal(esc('"'), '&quot;');
});

test('buildSite writes a complete static site offline', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wl-'));
  await buildSite({ name: 'comp.unix', tagline: 'Unix.' }, dir, { footers: false, fetchImpl: async () => ({ ok: false }) });
  for (const f of ['index.html', '404.html', 'robots.txt', 'sitemap.xml', '.well-known/openwebring.json', 'assets/looks.css', 'assets/charts.global.js', 'assets/waitlist.js', 'assets/icon.svg']) await access(join(dir, f));
  assert.match(await readFile(join(dir, 'index.html'), 'utf8'), /data-look="terminal"/);
});

// ---------- SEO / AEO / GEO ----------

const spec = { name: 'california.oranges', tagline: 'Fresh "navel" oranges <direct> from groves & farms.', points: ['Weekly boxes', 'Grove-to-door in 48 hours'] };

function metas(html) {
  const m = {};
  for (const [, k, v] of html.matchAll(/<meta (?:name|property)="([^"]+)" content="([^"]*)">/g)) m[k] = v;
  return m;
}

test('head tags: unique title, description, canonical, OG + Twitter cards, all escaped', () => {
  const s = normalize(spec);
  const html = pageHtml(s);
  const m = metas(html);
  assert.match(html, /<title>california\.oranges: Fresh &quot;navel&quot; oranges &lt;direct&gt; from groves &amp; farms<\/title>/);
  assert.match(html, /<link rel="canonical" href="https:\/\/california\.oranges\.pit\.world\/">/);
  assert.match(html, /<link rel="alternate" href="https:\/\/california\.oranges\/"/);
  assert.match(html, /<html lang="en"/);
  for (const k of ['description', 'robots', 'theme-color', 'og:title', 'og:description', 'og:url', 'og:type', 'og:site_name', 'og:image', 'og:image:width', 'og:image:height', 'og:image:alt', 'twitter:card', 'twitter:title', 'twitter:description', 'twitter:image']) assert.ok(m[k], `missing ${k}`);
  assert.equal(m['og:image'], 'https://california.oranges.pit.world/og.png');
  assert.equal(m['og:image:width'], '1200');
  assert.equal(m['og:image:height'], '630');
  assert.equal(m['twitter:card'], 'summary_large_image');
  assert.ok(m.description.length <= 160);
  assert.doesNotMatch(html.split('</head>')[0].replace(/<script[\s\S]*?<\/script>/g, ''), /<direct>/);
  assert.match(pageHtml(s, { noindex: true }), /content="noindex, follow"/);
});

test('JSON-LD is valid JSON with WebSite, Organization and an FAQPage that is also on the page', () => {
  const s = normalize(spec);
  const html = pageHtml(s);
  const raw = html.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1];
  assert.doesNotMatch(raw, /<\//);
  const ld = JSON.parse(raw);
  const types = ld['@graph'].map((n) => n['@type']);
  for (const t of ['WebSite', 'Organization', 'WebPage', 'FAQPage']) assert.ok(types.includes(t), t);
  const faq = ld['@graph'].find((n) => n['@type'] === 'FAQPage').mainEntity;
  assert.ok(faq.length >= 3 && faq.length <= 5);
  for (const q of faq) assert.ok(html.includes(`<summary>${esc(q.name)}</summary>`), q.name);
  assert.match(faq[1].acceptedAnswer.text, /Weekly boxes; Grove-to-door/);
  assert.doesNotThrow(() => JSON.parse(jsonLd(normalize({ name: 'x.y', tagline: '</script><script>alert(1)</script>' }))));
});

test('every derived field can be overridden from sites.json', () => {
  const s = normalize({ ...spec, url: 'https://oranges.example', image: 'https://cdn.example/o.png', seoTitle: 'T', description: 'D', faq: [{ question: 'Q?', answer: 'A.' }], keywords: ['citrus'] });
  assert.equal(s.url, 'https://oranges.example/');
  const m = metas(pageHtml(s));
  assert.equal(m['og:image'], 'https://cdn.example/o.png');
  assert.equal(m['og:title'], 'T');
  assert.equal(m.description, 'D');
  assert.equal(m.keywords, 'citrus');
  assert.deepEqual(s.faq, [{ q: 'Q?', a: 'A.' }]);
  assert.equal(normalize({ name: 'example.com' }).nativeUrl, 'https://example.com/');
});

test('llms.txt, robots.txt and sitemap.xml describe the site for answer engines', () => {
  const s = normalize(spec);
  const llms = llmsTxt(s);
  assert.match(llms, /^# california\.oranges\n\n> /);
  assert.match(llms, /Status: waitlist/);
  assert.match(llms, /How to join: .*https:\/\/moshcoding\.com\/api\/waitlist/);
  assert.match(llms, /- Weekly boxes/);
  assert.doesNotMatch(llms, /^- .*\n\n- How to join/m, 'no blank line inside the facts list');
  const robots = robotsTxt(s);
  for (const b of ['GPTBot', 'ClaudeBot', 'PerplexityBot', 'Google-Extended']) assert.match(robots, new RegExp(`User-agent: ${b}`));
  assert.doesNotMatch(robots, /Disallow/);
  assert.match(robots, /Sitemap: https:\/\/california\.oranges\.pit\.world\/sitemap\.xml/);
  assert.match(sitemapXml(s), /<loc>https:\/\/california\.oranges\.pit\.world\/<\/loc>/);
});

test('og:image renders a 1200x630 PNG in every look, with escaped copy', async () => {
  for (const look of LOOKS) {
    const svg = ogSvg(normalize({ ...spec, look }));
    assert.match(svg, /width="1200" height="630"/);
    assert.match(svg, /&lt;direct&gt;/);
  }
  const png = await svgToPng(ogSvg(normalize(spec)));
  assert.deepEqual(pngSize(png), { width: OG_WIDTH, height: OG_HEIGHT });
});

test('clip and wrap keep copy inside the card', () => {
  assert.equal(clip('short', 10), 'short');
  assert.ok(clip('a long sentence that keeps going', 15).length <= 15);
  assert.ok(wrap('one two three four five six seven eight nine ten', 10, 2).length <= 2);
});

test('buildSite writes og.png, llms.txt and the IndexNow key', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wl-'));
  const s = await buildSite(spec, dir, { footers: false, fetchImpl: async () => ({ ok: false }) });
  assert.deepEqual(pngSize(await readFile(join(dir, 'og.png'))), { width: 1200, height: 630 });
  assert.deepEqual(pngSize(await readFile(join(dir, 'assets/icon-192.png'))), { width: 192, height: 192 });
  for (const f of ['llms.txt', 'robots.txt', 'sitemap.xml', `${s.indexnowKey}.txt`, 'og.svg']) await access(join(dir, f));
  assert.match(await readFile(join(dir, '404.html'), 'utf8'), /noindex/);
});

test('pingIndexNow posts host, key and URLs and never throws', async () => {
  const s = normalize(spec);
  let body;
  const r = await pingIndexNow([s], { fetchImpl: async (_u, init) => { body = JSON.parse(init.body); return { status: 202 }; } });
  assert.equal(r[0].status, 202);
  assert.equal(body.host, 'california.oranges.pit.world');
  assert.equal(body.keyLocation, `https://california.oranges.pit.world/${s.indexnowKey}.txt`);
  const down = await pingIndexNow([s], { fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(down[0].status, 0);
});

test('head script picks the same arm as @profullstack/abtest assignArm', async () => {
  const { assignArm } = await import('@profullstack/abtest');
  const { abHeadScript, DEFAULT_AB } = await import('../src/build.js');
  const body = abHeadScript(DEFAULT_AB, 'geocities').replace(/^<script>/, '').replace(/<\/script>$/, '');
  for (const unit of ['abc123def456', 'zzzzzzzzzzzz', 'q1w2e3r4t5y6', 'unit_0000001', 'x9y8z7w6v5u4']) {
    const store = new Map([['wl-unit', unit]]);
    const g = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
    const doc = { documentElement: { dataset: {} }, cookie: '' };
    new Function('localStorage', 'crypto', 'document', 'window', 'location', body)(g.localStorage, globalThis.crypto, doc, g, { hostname: 'alt.atheism.pit.world', protocol: 'https:' });
    assert.equal(g.__wlab.arm, assignArm(DEFAULT_AB.experiment, unit, DEFAULT_AB.arms), unit);
    assert.equal(doc.documentElement.dataset.look, g.__wlab.arm === 'themed' ? 'geocities' : g.__wlab.arm);
  }
});

test('a stored winner wins', async () => {
  const { abHeadScript, DEFAULT_AB } = await import('../src/build.js');
  const body = abHeadScript(DEFAULT_AB, 'terminal').replace(/^<script>/, '').replace(/<\/script>$/, '');
  const store = new Map([['wl-unit', 'abc123def456'], ['wl-winner:waitlist-look-v1', 'clarity']]);
  const g = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
  const doc = { documentElement: { dataset: {} }, cookie: '' };
  new Function('localStorage', 'crypto', 'document', 'window', 'location', body)(g.localStorage, globalThis.crypto, doc, g, { hostname: 'alt.atheism.pit.world', protocol: 'https:' });
  assert.equal(doc.documentElement.dataset.look, 'clarity');
  assert.equal(g.__wlab.winner, true);
});

test('join sends the ab context with the signup', async () => {
  const { join } = await import('../src/index.js');
  let sent;
  const fetchImpl = async (u, init) => { sent = JSON.parse(init.body); return { ok: true, status: 200, json: async () => ({ ok: true }) }; };
  await join({ email: 'a@b.co', dn: 'x.y', fetchImpl, ab: { experiment: 'waitlist-look-v1', unit: 'abc123def456' } });
  assert.deepEqual(sent.ab, { experiment: 'waitlist-look-v1', unit: 'abc123def456' });
});

test('new looks: newsgroup hierarchies map to walled gardens', async () => {
  const { lookFor } = await import('../src/build.js');
  assert.equal(lookFor('news.admin'), 'compuserve');
  assert.equal(lookFor('soc.history'), 'aol');
  assert.equal(lookFor('talk.bizarre'), 'bbs');
});

test('the A/B unit is shared with bbs. and social. through a cookie on the site host', async () => {
  const { abHeadScript, DEFAULT_AB } = await import('../src/build.js');
  const body = abHeadScript(DEFAULT_AB, 'terminal').replace(/^<script>|<\/script>$/g, '');
  const store = new Map([['wl-unit', 'fromstorage1']]);
  const g = { localStorage: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } };
  const doc = { documentElement: { dataset: {} }, cookie: 'x=1; wl-unit=fromcookie123' };
  new Function('localStorage', 'crypto', 'document', 'window', 'location', body)(g.localStorage, globalThis.crypto, doc, g, { hostname: 'comp.os.pit.world', protocol: 'https:' });
  assert.equal(g.__wlab.unit, 'fromcookie123', 'the cookie (set by the board or the feed) wins');
  assert.equal(store.get('wl-unit'), 'fromcookie123');
  assert.match(doc.cookie, /^wl-unit=fromcookie123; Domain=comp\.os\.pit\.world; Path=\/; Max-Age=31536000; SameSite=Lax; Secure$/);
});

test('a page loads one stylesheet, with every sheet inlined in cascade order', async () => {
  const { mkdtemp, readFile } = await import('node:fs/promises');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');
  const { buildSite } = await import('../src/build.js');
  const dir = await mkdtemp(join(tmpdir(), 'wl-css-'));
  await buildSite({ name: 'comp.unix', tagline: 'Unix.', plugins: ['form'] }, dir, { footers: false, images: false, fetchImpl: async () => ({ ok: false }) });
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  assert.equal(html.match(/<link rel="stylesheet"/g).length, 1);
  assert.match(html, /<link rel="stylesheet" href="assets\/site\.css\?v=[0-9a-f]+">/);
  assert.match(html, /<script defer src="assets\/charts\.global\.js/);
  const css = await readFile(join(dir, 'assets', 'site.css'), 'utf8');
  assert.ok(!/@import\b/.test(css.replace(/\/\*[\s\S]*?\*\//g, '')), 'no @import left to chain a second request');
  assert.ok(css.trimStart().startsWith('@layer pf.tokens'), 'the layer order statement stays first');
  const at = (needle) => css.indexOf(needle);
  const order = ['/* tokens.css */', '/* widgets.css */', '/* platform.css */', '@layer pf.reset', '/* looks.css */', '/* charts.css */', '/* waitlist.css */'].map(at);
  assert.ok(order.every((n) => n >= 0), 'every sheet is in the bundle');
  assert.deepEqual([...order].sort((a, b) => a - b), order, 'in the order the separate files cascaded');
  assert.match(css, /\.waitlist-footers/);
  // The separate files are still there for anything that links them by name.
  await readFile(join(dir, 'assets', 'profullstack.css'), 'utf8');
});

test('nothing in the stylesheet reaches past the page edge except a shadow', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = await readFile(new URL('../src/waitlist.css', import.meta.url), 'utf8');
  // A positioned box pushed out by 100vmax widens the page; 0.20.1 shipped one under the nav.
  assert.ok(!/inset(-inline)?:\s*-100vmax/.test(css), 'no element is placed 100vmax outside its box');
  assert.ok(!/(left|right|margin-inline|margin-left|margin-right):\s*-100vmax/.test(css));
  assert.match(css, /\.waitlist-nav \{[^}]*box-shadow: 0 0 0 100vmax/);
});

