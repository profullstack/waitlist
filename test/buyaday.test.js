import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite } from '../src/build.js';

const offer = { calendar: 'halloween', name: 'Halloween', emoji: '🎃', year: 2027, door: 1, date: '2027-10-01', price: 39, doorsLeft: 31, bookUrl: 'https://holi.days.pit.world/book/halloween/2027/1?ref=rec.horror.pit.world', calendarUrl: '' };

test('buyaday bakes holi.days offers credited to the site, with the live script', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wl-buyaday-'));
  let asked = '';
  const fetchImpl = async (url) => {
    if (String(url).includes('/api/v1/offers')) {
      asked = String(url);
      return new Response(JSON.stringify({ offers: [offer] }), { status: 200 });
    }
    return { ok: false };
  };
  const s = await buildSite({ name: 'rec.horror', tagline: 'Horror and Halloween.', plugins: ['buyaday'] }, dir, { footers: false, images: false, fetchImpl });
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  assert.match(asked, new RegExp(`ref=${s.host.replace(/\./g, '\\.')}`));
  assert.match(html, /<pf-buy-a-day ref="/);
  assert.match(html, /book\/halloween\/2027\/1\?ref=/);
  assert.match(html, /assets\/mw-widgets\.js\?v=/);
  const assets = await readdir(join(dir, 'assets'));
  assert.ok(assets.includes('mw-core.js') && assets.includes('mw-widgets.js'));
  assert.match(await readFile(join(dir, 'assets', 'mw-widgets.js'), 'utf8'), /from '\.\/mw-core\.js\?v=/);
});

test('buyaday renders nothing when the feed is down', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wl-buyaday-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['buyaday'] }, dir, { footers: false, images: false, fetchImpl: async () => { throw new Error('down'); } });
  const html = await readFile(join(dir, 'index.html'), 'utf8');
  assert.doesNotMatch(html, /pf-buy-a-day|mw-widgets/);
});
