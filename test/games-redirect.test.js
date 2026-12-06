import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { buildSite, GAMES_HOME } from '../src/build.js';
import { PLUGINS, pluginSet } from '../src/plugins.js';

test('games are not a waitlist plugin any more', () => {
  assert.equal(PLUGINS.includes('games'), false);
  assert.equal(pluginSet().has('games'), false);
  assert.equal(pluginSet(['form']).has('games'), false);
});

test('a build serves no game: /games/ only sends visitors to pwamart.com/games', async () => {
  assert.equal(GAMES_HOME, 'https://pwamart.com/games');
  const out = await mkdtemp(join(process.cwd(), '.test-wl-games-'));
  try {
    await buildSite({ name: 'comp.os', title: 'Unix fans', tagline: 'Terminal games for system builders.', plugins: ['form'] }, out, { footers: false, images: false });
    const home = await readFile(join(out, 'index.html'), 'utf8');
    const stub = await readFile(join(out, 'games', 'index.html'), 'utf8');
    const client = await readFile(join(out, 'assets', 'waitlist.js'), 'utf8');
    const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8');
    assert.doesNotMatch(home, /games-optin|pf-games|href="games\/"/);
    assert.doesNotMatch(client, /daily-games-optin|subscribeDailyGames/);
    assert.match(stub, /<meta http-equiv="refresh" content="0; url=https:\/\/pwamart\.com\/games">/);
    assert.match(stub, /<link rel="canonical" href="https:\/\/pwamart\.com\/games">/);
    assert.match(stub, /noindex/);
    assert.doesNotMatch(stub, /data-pf-games|api\/games/);
    assert.doesNotMatch(sitemap, /\/games\//);
    await assert.rejects(stat(join(out, 'assets', 'games.js')));
  } finally {
    await rm(out, { recursive: true, force: true });
  }
});
