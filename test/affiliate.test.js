import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { buildSite, normalize } from '../src/build.js';
import { affiliateConfig } from '../src/plugins.js';
import { captureRef, join, refFromCookie } from '../src/index.js';

const board = { dn: 'rec.horror', entries: [{ rank: 1, name: 'riotcoder', handle: true, referrals: 4 }, { rank: 2, name: 'a***@d***.com', handle: false, referrals: 1 }] };
const offer = { calendar: 'halloween', name: 'Halloween', emoji: '🎃', year: 2027, door: 1, date: '2027-10-01', price: 39, doorsLeft: 31, bookUrl: 'https://holi.days.pit.world/book/halloween/2027/1?ref=rec.horror.pit.world', calendarUrl: '' };

const feeds = (asked = []) => async (url) => {
  asked.push(String(url));
  if (String(url).includes('/api/waitlist/referrals/leaderboard')) return new Response(JSON.stringify(board), { status: 200 });
  if (String(url).includes('/api/v1/offers')) return new Response(JSON.stringify({ offers: [offer] }), { status: 200 });
  return new Response('{}', { status: 404 });
};

test('affiliate config: on by default, sites.json keys, clamped', () => {
  assert.deepEqual(affiliateConfig(undefined), { enabled: true, bumpPlaces: 3, leaderboard: true, leaderboardLimit: 10 });
  assert.deepEqual(affiliateConfig({ bumpPlaces: 5, leaderboard: false, leaderboardLimit: 500 }), { enabled: true, bumpPlaces: 5, leaderboard: false, leaderboardLimit: 100 });
  assert.equal(affiliateConfig({ bumpPlaces: -4 }).bumpPlaces, 0);
  assert.equal(affiliateConfig(false).enabled, false);
  assert.ok(normalize({ name: 'rec.horror' }).plugins.has('affiliate'));
  assert.ok(!normalize({ name: 'rec.horror', affiliate: { enabled: false } }).plugins.has('affiliate'));
  assert.ok(!normalize({ name: 'rec.horror', plugins: { affiliate: false } }).plugins.has('affiliate'));
});

test('affiliate bakes the leaderboard, the share panel and the bump into the page', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  const asked = [];
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate', 'buyaday'], affiliate: { bumpPlaces: 5, leaderboardLimit: 7 } }, dir, { footers: false, images: false, fetchImpl: feeds(asked) });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.ok(asked.some((u) => u === 'https://moshcoding.com/api/waitlist/referrals/leaderboard?dn=rec.horror&limit=7'));
  assert.match(html, /<waitlist-form dn="rec.horror" [^>]*bump="5">/);
  assert.match(html, /<pf-referral-share bump="5"><\/pf-referral-share>/);
  assert.match(html, /<pf-referral-leaderboard dn="rec.horror" limit="7">/);
  assert.match(html, /riotcoder/);
  assert.match(html, /moves you up 5 places/);
  assert.match(html, /<pf-buy-a-day [^>]*referrer-cookie>/, 'door sales credit the referrer too');
  assert.equal(html.match(/assets\/mw-widgets\.js/g).length, 1, 'widget script once, even with buyaday on');
  assert.doesNotMatch(html, /commission|payout|\bearn\b/i, 'no money promised');
  const assets = await readdir(pjoin(dir, 'assets'));
  assert.ok(assets.includes('mw-widgets.js') && assets.includes('mw-core.js'), 'copied flat into assets/');
});

test('affiliate off: no referral markup; leaderboard off: share panel only', async () => {
  const off = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form'], affiliate: { enabled: false } }, off, { footers: false, images: false, fetchImpl: feeds() });
  const h1 = await readFile(pjoin(off, 'index.html'), 'utf8');
  assert.doesNotMatch(h1, /pf-referral|bump=/);

  const noBoard = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  const asked = [];
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate'], affiliate: { leaderboard: false } }, noBoard, { footers: false, images: false, fetchImpl: feeds(asked) });
  const h2 = await readFile(pjoin(noBoard, 'index.html'), 'utf8');
  assert.match(h2, /<pf-referral-share bump="3">/);
  assert.doesNotMatch(h2, /<pf-referral-leaderboard/);
  assert.ok(!asked.some((u) => u.includes('leaderboard')));
});

test('leaderboard feed down: the page still builds with an empty board', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate'] }, dir, { footers: false, images: false, fetchImpl: async () => { throw new Error('down'); } });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.match(html, /<pf-referral-leaderboard dn="rec.horror">.*No referrals yet/s);
});

test('first touch: ?ref is kept in a 30-day cookie and an earlier referrer wins', () => {
  const doc = { cookie: '' };
  assert.equal(captureRef(doc, 'https://rec.horror.pit.world/?ref=abcdefgh'), 'abcdefgh');
  assert.match(doc.cookie, /^wl_ref=abcdefgh; Max-Age=2592000; Path=\/; SameSite=Lax; Secure$/);
  const first = { cookie: 'x=1; wl_ref=firsttch' };
  assert.equal(captureRef(first, 'https://rec.horror.pit.world/?ref=secondxx'), 'firsttch');
  assert.equal(refFromCookie('wl_ref=ABCDEFGH'), 'abcdefgh');
  assert.equal(refFromCookie('other=1'), null);
  assert.equal(captureRef({ cookie: '' }, 'https://rec.horror.pit.world/'), null);
});

test('join sends the referral code, the page origin and the bump; passes the referral back', async () => {
  let seen;
  const referral = { code: 'zzzzzzzz', link: 'https://rec.horror.pit.world/?ref=zzzzzzzz', position: 9, total: 9, referrals: 0, bump: 5 };
  const fetchImpl = async (url, init) => {
    seen = JSON.parse(init.body);
    return { ok: true, status: 200, json: async () => ({ ok: true, pending: true, referral }) };
  };
  const res = await join({ email: 'a@b.co', dn: 'rec.horror', ref: 'abcdefgh', site: 'https://rec.horror.pit.world', bump: '5', fetchImpl, ab: null });
  assert.deepEqual(seen, { email: 'a@b.co', dn: 'rec.horror', ref: 'abcdefgh', site: 'https://rec.horror.pit.world', bump: 5 });
  assert.deepEqual(res.referral, referral);
});
