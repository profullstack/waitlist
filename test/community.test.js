import assert from 'node:assert/strict';
import test from 'node:test';
import { boardLive, boardUrl, brandJson, lookPalette, navHtml, socialLive, socialUrl } from '../src/community.js';
import { normalize } from '../src/build.js';
import { esc } from '../src/seo.js';

test('a look\'s palette comes from @profullstack/css', async () => {
  assert.deepEqual(await lookPalette('terminal'), { scheme: 'dark', primary: '#5fd700', canvas: '#0b0b0b', ink: '#d0d0d0' });
  assert.equal((await lookPalette('no-such-look')).primary, null);
});

test('brand.json names the board, the colours and the closest tsbb skin', async () => {
  const b = await brandJson(normalize({ name: 'comp.os', tagline: 'Operating systems talk.' }));
  assert.equal(b.community, 'https://bbs.comp.os.pit.world/');
  assert.equal(b.skin, 'terminal');
  assert.equal(b.scheme, 'dark');
  assert.equal(b.primary, '#5fd700');
  assert.equal(boardUrl(normalize({ name: 'example.com' })), null, 'only Moshpit names have a pit.world board');
});

test('the board is linked only when it answers over HTTPS', async () => {
  assert.equal(await boardLive('https://bbs.x.pit.world/', { fetchImpl: async () => ({ status: 200 }) }), true);
  assert.equal(await boardLive('https://bbs.x.pit.world/', { fetchImpl: async () => ({ status: 502 }) }), false);
  assert.equal(await boardLive('https://bbs.x.pit.world/', { fetchImpl: async () => { throw new Error('tls'); } }), false);
  const s = { ...normalize({ name: 'comp.os' }), searchLive: true };
  assert.match(navHtml(s, { community: 'https://bbs.comp.os.pit.world/', esc }), /class="waitlist-community" href="https:\/\/bbs\.comp\.os\.pit\.world\/"[^>]*>Community</);
  assert.doesNotMatch(navHtml(s, { community: null, esc }), /Community/);
  assert.equal(navHtml({ ...s, searchLive: false }, { community: null, esc }), '');
});

test('the newsgroups are linked only when social.<name>.pit.world answers 200', async () => {
  const s = { ...normalize({ name: 'comp.os' }), searchLive: true };
  assert.equal(socialUrl(s), 'https://social.comp.os.pit.world/');
  assert.equal(socialUrl(normalize({ name: 'example.com' })), null, 'only Moshpit names have newsgroups');
  const seen = [];
  assert.equal(await socialLive('https://social.x.pit.world/', { fetchImpl: async (u) => (seen.push(u), { status: 200 }) }), true);
  assert.equal(seen[0], 'https://social.x.pit.world/health');
  assert.equal(await socialLive('https://social.x.pit.world/', { fetchImpl: async () => ({ status: 503 }) }), false);
  assert.equal(await socialLive('https://social.x.pit.world/', { fetchImpl: async () => ({ status: 302 }) }), false);
  assert.equal(await socialLive('https://social.x.pit.world/', { fetchImpl: async () => { throw new Error('tls'); } }), false);
  assert.equal(await socialLive(null), false);
  assert.match(navHtml({ ...s, social: 'https://social.comp.os.pit.world/' }, { community: null, esc }), /<a href="https:\/\/social\.comp\.os\.pit\.world\/"[^>]*>Newsgroups</);
  assert.doesNotMatch(navHtml(s, { community: null, esc }), /Newsgroups/);
});
