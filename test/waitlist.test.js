import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { cleanEmail, refFrom, messageFor, join as joinList, stats, chartsFn } from '../src/index.js';
import { normalize, pageHtml, lookFor, LOOKS, relayHost, buildSite, esc } from '../src/build.js';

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
  await buildSite({ name: 'comp.unix', tagline: 'Unix.' }, dir, { footers: false });
  for (const f of ['index.html', '404.html', 'robots.txt', 'sitemap.xml', '.well-known/openwebring.json', 'assets/looks.css', 'assets/charts.global.js', 'assets/waitlist.js', 'assets/icon.svg']) await access(join(dir, f));
  assert.match(await readFile(join(dir, 'index.html'), 'utf8'), /data-look="terminal"/);
});
