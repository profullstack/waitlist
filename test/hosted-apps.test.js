import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { appHost, catalog, deployPlan, offersFor } from '../src/hosted-apps.js';
import { buildMany, readSpecs } from '../src/build.js';

test('is scoped to Moshpit domains, with explicit opt outs and registered products', () => {
  assert.deepEqual(offersFor({ moshpit: false, name: 'sample.com' }), []);
  assert.deepEqual(offersFor({ moshpit: true, name: 'site.whatever', hostedApps: false }), []);
  assert.equal(
    offersFor({ moshpit: true, name: 'site.whatever' })[0].host,
    'pay.site.whatever.pit.world',
  );
  assert.equal(
    offersFor({ moshpit: true, name: 'pay.whatever.pit.world' })[0].host,
    'pay.whatever.pit.world',
  );
  assert.throws(() => appHost('pay', 'foo/../../x'));
  assert.throws(() => appHost('__proto__', 'owned'));
});
test('All fleet entry pages collect separate signups without linking to unlaunched domains', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'pit-launch-'));
  try {
    const pages = await readSpecs(new URL('../examples/whatever-apps.json', import.meta.url));
    await buildMany(pages, dir, { footers: false, images: false });
    for (const key of Object.keys(catalog)) {
      const html = await readFile(join(dir, key + '.whatever', 'index.html'), 'utf8');
      // The page's own app is its main form; every other app keeps its own list,
      // reached through the one picker instead of a form each.
      assert.match(html, new RegExp('<waitlist-form dn="' + key + '\\.whatever"'));
      for (const other of Object.keys(catalog)) {
        if (other === key) continue; // the page's own address is its canonical link
        assert.ok(html.includes('<option value="' + other + '.whatever">'), other);
        // No link to a hosted address that does not exist yet.
        assert.ok(!html.includes('href="https://' + other + '.whatever.pit.world'), other);
      }
      assert.equal(html.match(/<waitlist-form/g).length, 2, 'the site form and one app form');
      assert.match(html, /planned as managed editions/);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
const spec = {
  app: 'pay',
  namespace: 'whatever',
  image: 'ghcr.io/profullstack/coinpayportal@sha256:' + 'a'.repeat(64),
  peers: ['12D3KooW' + 'a'.repeat(44), '12D3KooW' + 'b'.repeat(44)],
};
test('deploy plan pins repo, digest and every replica; never deploys', () => {
  assert.throws(() => deployPlan({ ...spec, app: 'ads' }), /source/);
  const p = deployPlan(spec);
  assert.equal(p.host, 'pay.whatever.pit.world');
  assert.equal(p.state, 'planned');
  assert.ok(p.argv.includes('/api/health'));
  assert.equal(p.argv.filter((x) => x === '--host').length, 2);
  assert.equal(p.ownership.name, '_c0mpute-app.pay.whatever.pit.world');
  for (const patch of [
    { peers: [] },
    { peers: [spec.peers[0], spec.peers[0]] },
    { image: spec.image.replace('coinpayportal', 'other') },
    { image: 'ghcr.io/profullstack/coinpayportal:latest' },
    { app: 'unknown' },
    { port: 0 },
    { health: '//evil.com' },
  ])
    assert.throws(() => deployPlan({ ...spec, ...patch }));
});

test('the example includes every registry entry and adding or removing verified sites fails the drift check', async () => {
  const { verifyFleet, fleetPages } = await import('../src/hosted-apps.js');
  const rows = Object.values(catalog).filter((row) => row.role === 'verified-fleet');
  assert.equal(rows.length, 30);
  assert.equal(Object.keys(catalog).length, 32);
  const body =
    'export const FLEET_SITES: LogoItem[] = [\n' +
    rows.map((r) => "site('name', '" + r.host + "', null),").join('\n') +
    '\n];';
  assert.equal(verifyFleet(body), 30);
  assert.throws(() => verifyFleet(body.replace(rows[0].host, 'unlisted.test')));
  assert.deepEqual(
    await readSpecs(new URL('../examples/whatever-apps.json', import.meta.url)),
    fleetPages('whatever'),
  );
});

test('the apps are a directory with one signup form, not a form per app', async () => {
  const { offersHtml, offersFor } = await import('../src/hosted-apps.js');
  const s = { moshpit: true, name: 'comp.os', api: 'https://moshcoding.com' };
  const offers = offersFor(s);
  assert.ok(offers.length > 20);
  const html = offersHtml(s);
  // One form, however many apps.
  assert.equal(html.match(/<waitlist-form/g).length, 1);
  assert.ok(!html.includes('<details'));
  // Every app is a row and an option in the picker.
  assert.equal(html.match(/<li>/g).length, offers.length);
  assert.equal(html.match(/<option /g).length, offers.length);
  for (const o of offers) {
    assert.ok(html.includes(`<option value="${o.dn}">`), o.dn);
    assert.ok(html.includes(`href="https://${o.primary}"`), o.primary);
  }
  // The form starts on the first app's list and the picker moves it.
  assert.ok(html.includes(`dn="${offers[0].dn}"`));
  assert.match(html, /setAttribute\("dn",p\.value\)/);
  assert.ok(html.includes(`${offers.length} apps are planned as managed editions under comp.os`));
  assert.equal(offersHtml({ moshpit: true, name: 'comp.os', hostedApps: false }), '');
});
