import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join as pjoin } from 'node:path';
import { buildSite, normalize } from '../src/build.js';
import { affiliateConfig, referralTerms, referralTermsParagraph } from '../src/plugins.js';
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
  assert.deepEqual(affiliateConfig(undefined), { enabled: true, bumpPlaces: 3, leaderboard: true, leaderboardLimit: 10, commissionPct: 20, discountPct: 10 });
  assert.deepEqual(affiliateConfig({ bumpPlaces: 5, leaderboard: false, leaderboardLimit: 500 }), { enabled: true, bumpPlaces: 5, leaderboard: false, leaderboardLimit: 100, commissionPct: 20, discountPct: 10 });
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
  assert.match(html, /<pf-referral-share bump="5" commission-pct="20" discount-pct="10"><\/pf-referral-share>/);
  assert.match(html, /<pf-referral-leaderboard dn="rec.horror" limit="7">/);
  assert.match(html, /riotcoder/);
  assert.match(html, /moves you up 5 places/);
  assert.match(html, /<pf-buy-a-day [^>]*referrer-cookie commission-pct="20" discount-pct="10">/, 'door sales credit the referrer too');
  assert.equal(html.match(/assets\/mw-widgets\.js/g).length, 1, 'widget script once, even with buyaday on');
  // The default terms, stated once in the section, once in the offer; the place-bump line stays.
  assert.match(html, /<p class="waitlist-referral-terms">When someone you refer buys a calendar door through your link, you earn 20% of what they pay and they get 10% off\. We pay commissions in USDC through CoinPay and email you at the address you joined with when you have earnings\. Doors booked free with the holi\.days badge do not count\.<\/p>/);
  assert.match(html, /<p class="pf-mw-terms">10% off a paid door with a referral link\. Referrers earn 20% of what the buyer pays\.<\/p>/);
  assert.doesNotMatch(html, /\u2014/, 'no em dashes in the copy');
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

test('paid referral terms: config keys, defaults 20 and 10, clamped to 0..50', () => {
  assert.equal(affiliateConfig({}).commissionPct, 20);
  assert.equal(affiliateConfig({}).discountPct, 10);
  assert.deepEqual(pick(affiliateConfig({ commissionPct: 25, discountPct: 5 })), { commissionPct: 25, discountPct: 5 });
  assert.deepEqual(pick(affiliateConfig({ commissionPct: 0, discountPct: 0 })), { commissionPct: 0, discountPct: 0 });
  assert.deepEqual(pick(affiliateConfig({ commissionPct: '30', discountPct: 12.9 })), { commissionPct: 30, discountPct: 12 });
  assert.deepEqual(pick(affiliateConfig({ commissionPct: 95, discountPct: -4 })), { commissionPct: 50, discountPct: 0 });
  assert.deepEqual(pick(affiliateConfig({ commissionPct: 'lots', discountPct: null })), { commissionPct: 20, discountPct: 10 });
  assert.deepEqual(pick(normalize({ name: 'rec.horror', affiliate: { commissionPct: 15 } }).affiliate), { commissionPct: 15, discountPct: 10 });
});

test('paid referral terms: only a site that can sell a door states them', () => {
  const site = (spec) => normalize({ name: 'rec.horror', ...spec });
  assert.deepEqual(referralTerms(site({})), { commissionPct: 20, discountPct: 10 });
  assert.deepEqual(referralTerms(site({ affiliate: { commissionPct: 30, discountPct: 0 } })), { commissionPct: 30, discountPct: 0 });
  const none = { commissionPct: 0, discountPct: 0 };
  assert.deepEqual(referralTerms(site({ plugins: { buyaday: false } })), none, 'nothing to buy without buyaday');
  assert.deepEqual(referralTerms(site({ plugins: ['form', 'affiliate'] })), none);
  assert.deepEqual(referralTerms(site({ affiliate: { enabled: false } })), none);
  assert.deepEqual(referralTerms(site({ affiliate: { commissionPct: 0, discountPct: 0 } })), none);
});

test('paid referral terms: the paragraph follows the numbers', () => {
  assert.equal(
    referralTermsParagraph({ commissionPct: 20, discountPct: 10 }),
    'When someone you refer buys a calendar door through your link, you earn 20% of what they pay and they get 10% off. We pay commissions in USDC through CoinPay and email you at the address you joined with when you have earnings. Doors booked free with the holi.days badge do not count.',
  );
  assert.match(referralTermsParagraph({ commissionPct: 35, discountPct: 5 }), /you earn 35% of what they pay and they get 5% off\./);
  assert.equal(referralTermsParagraph({ commissionPct: 20, discountPct: 0 }), 'When someone you refer buys a calendar door through your link, you earn 20% of what they pay. We pay commissions in USDC through CoinPay and email you at the address you joined with when you have earnings. Doors booked free with the holi.days badge do not count.');
  assert.equal(referralTermsParagraph({ commissionPct: 0, discountPct: 10 }), 'When someone you refer buys a calendar door through your link, they get 10% off. Doors booked free with the holi.days badge do not count.');
  assert.equal(referralTermsParagraph({ commissionPct: 0, discountPct: 0 }), '');
});

test('paid referral terms: a site sets its own numbers and they reach the panel, the offer and the section', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate', 'buyaday'], affiliate: { commissionPct: 25, discountPct: 5 } }, dir, { footers: false, images: false, fetchImpl: feeds() });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.match(html, /<pf-referral-share bump="3" commission-pct="25" discount-pct="5"><\/pf-referral-share>/);
  assert.match(html, /<pf-buy-a-day [^>]*referrer-cookie commission-pct="25" discount-pct="5">/);
  assert.match(html, /you earn 25% of what they pay and they get 5% off\./);
  assert.match(html, /5% off a paid door with a referral link\. Referrers earn 25% of what the buyer pays\./);
  assert.match(html, /moves you up 3 places/, 'the place-bump wording stays');
  assert.doesNotMatch(html, /20%|10%/, 'no default number leaks in');
});

test('paid referral terms: 0 and 0 turn the money wording off for a site', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate', 'buyaday'], affiliate: { bumpPlaces: 5, commissionPct: 0, discountPct: 0 } }, dir, { footers: false, images: false, fetchImpl: feeds() });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.match(html, /<pf-referral-share bump="5"><\/pf-referral-share>/);
  assert.match(html, /<pf-buy-a-day [^>]*referrer-cookie>/);
  assert.match(html, /moves you up 5 places/);
  assert.doesNotMatch(html, /commission|payout|\bearn\b|class="waitlist-referral-terms"|class="pf-mw-terms"|% off/i, 'no money promised');
});

test('paid referral terms: one half at 0 leaves only the other', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate', 'buyaday'], affiliate: { commissionPct: 0 } }, dir, { footers: false, images: false, fetchImpl: feeds() });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.match(html, /<pf-referral-share bump="3" discount-pct="10"><\/pf-referral-share>/);
  assert.match(html, /<p class="waitlist-referral-terms">When someone you refer buys a calendar door through your link, they get 10% off\. Doors booked free with the holi\.days badge do not count\.<\/p>/);
  assert.doesNotMatch(html, /commission|\bearn\b|USDC/i);
});

test('paid referral terms: a site with no buy-a-day block says nothing about money', async () => {
  const dir = await mkdtemp(pjoin(tmpdir(), 'wl-aff-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'affiliate'] }, dir, { footers: false, images: false, fetchImpl: feeds() });
  const html = await readFile(pjoin(dir, 'index.html'), 'utf8');
  assert.match(html, /<pf-referral-share bump="3"><\/pf-referral-share>/);
  assert.match(html, /moves you up 3 places/);
  assert.doesNotMatch(html, /commission|payout|\bearn\b|class="waitlist-referral-terms"|% off/i);
});

function pick(a) {
  return { commissionPct: a.commissionPct, discountPct: a.discountPct };
}
