import assert from 'node:assert/strict';
import test from 'node:test';
import { access, mkdtemp, readFile, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { buildSite } from '../src/build.js';
import { gamesAsset, gamesPageHtml } from '../src/games.js';
import { subscribeDailyGames } from '../src/index.js';

test('games page escapes site copy and points at the shared client', () => {
  const html = gamesPageHtml({ title: '<games>', site: 'comp.os.pit.world', topic: 'A & B', assetVersion: 'v42' });
  assert.match(html, /&lt;games&gt;/);
  assert.match(html, /A &amp; B/);
  assert.match(html, /assets\/games\.js\?v=v42/);
  assert.doesNotMatch(html, /<games>/);
});

test('every waitlist build includes a niche themed games route and an unchecked signup opt in', async () => {
  const out = await mkdtemp(join(process.cwd(), '.test-wl-games-'));
  try {
    await buildSite({ name: 'comp.os', title: 'Unix fans', tagline: 'Terminal games for system builders.', plugins: ['form'] }, out, { footers: false, images: false });
    const home = await readFile(join(out, 'index.html'), 'utf8');
    const games = await readFile(join(out, 'games', 'index.html'), 'utf8');
    const client = await readFile(join(out, 'assets', 'waitlist.js'), 'utf8');
    const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8');
    assert.match(home, /games-optin/);
    assert.match(client, /name="daily-games-optin"/);
    assert.match(client, /Confirm the email we sent to get one daily game/);
    assert.match(home, /Play today&#39;s round|Play today's round/);
    assert.match(games, /Today's theme: Terminal games for system builders\./);
    assert.match(games, /Get a round by email/);
    assert.match(sitemap, /https:\/\/comp\.os\.pit\.world\/games\//);
    await access(join(out, 'assets', 'games.js'));
    await access(join(out, 'assets', 'games.css'));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});

test('daily games email is a separate unchecked subscription routed through pit.world', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return { ok: true, status: 200, json: async () => ({ ok: true, status: 'check-inbox' }) };
  };
  const result = await subscribeDailyGames({ email: 'person@example.com', fetchImpl });
  assert.equal(result.ok, true);
  assert.deepEqual(calls, [{
    url: 'https://pit.world/api/subscribe',
    body: { email: 'person@example.com', site: 'games.pit.world' },
  }]);
});

test('games browser assets contain no third party game dependency', async () => {
  const js = await gamesAsset('js');
  const css = await gamesAsset('css');
  assert.match(js, /\/api\/games\/play/);
  assert.match(js, /\/api\/games\/score/);
  assert.doesNotMatch(js, /https?:\/\/(?!pit\.world)/);
  assert.match(css, /pf-games-board/);
});
