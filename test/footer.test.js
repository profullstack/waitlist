import assert from 'node:assert/strict';
import test from 'node:test';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test
process.env.PROFULLSTACK_FOOTER_VERSION = 'bundled';

const { normalize, footZoneHtml, shellHtml, renderFooters } = await import('../src/build.js');

test('the foot zone is one band: site links, small print, then the network footers', () => {
  const s = { ...normalize({ name: 'alt.atheism' }), searchLive: true, advisorLive: true };
  const html = footZoneHtml(s, '<footer data-pfs-footer class="pfs-footer">NETWORK</footer>');
  assert.match(html, /^<div class="waitlist-footers">/);
  assert.ok(html.indexOf('waitlist-foot-links') < html.indexOf('NETWORK'), 'the site block comes first');
  for (const href of ['./', 'search/', 'advisor/', 'llms.txt', 'https://pit.world/directory']) assert.ok(html.includes(`href="${href}"`), href);
  assert.match(html, /One email when it opens, nothing else\./);
});

test('the site block is not a <footer>, which @profullstack/footer would hide', () => {
  const s = normalize({ name: 'alt.atheism' });
  const html = footZoneHtml(s, '');
  assert.ok(!/<footer/.test(html));
  assert.ok(!shellHtml(s, { head: '', main: '' }).includes('site-footer'));
});

test('links that are not live are left out', () => {
  const html = footZoneHtml(normalize({ name: 'alt.atheism' }), '');
  assert.ok(!html.includes('search/'));
  assert.ok(!html.includes('advisor/'));
});

test('"Also at" names the native address and hides itself where it would link to the same host', () => {
  const html = footZoneHtml(normalize({ name: 'alt.atheism' }), '');
  assert.match(html, /<span data-wl-native>Also at <a href="https:\/\/alt\.atheism\/">https:\/\/alt\.atheism<\/a> on the Moshpit\.<\/span>/);
  assert.match(html, /a\.host===location\.host\)n\.hidden=true/);
});

test('a clearnet site has no Moshpit line, no directory link and no script', () => {
  const html = footZoneHtml(normalize({ name: 'example.com' }), '');
  assert.ok(!html.includes('data-wl-native'));
  assert.ok(!html.includes('pit.world'));
  assert.ok(!html.includes('<script'));
});

test('the shared footer is baked in and follows @latest in the browser', async () => {
  const html = await renderFooters(normalize({ name: 'example.com' }));
  assert.match(html, /<div data-profullstack-footer data-site="https:\/\/example\.com\/" data-since="2026"><footer class="pfs-footer"/);
  assert.match(html, /webring/);
  assert.match(html, /<script type="module" src="https:\/\/cdn\.jsdelivr\.net\/npm\/@profullstack\/footer@latest\/src\/embed\.js">/);
});
