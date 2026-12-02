import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

const { bookingClient, groupByDay, addDays, ymd } = await import('../src/book.js');
const { bookHtml, bookingFor, audienceFor, promoHtml, fetchPromo } = await import('../src/plugins.js');
const { normalize, buildSite } = await import('../src/build.js');

test('dates: add days across a month end, read a date in a zone', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(ymd(Date.parse('2026-12-03T02:00:00Z'), 'America/Los_Angeles'), '2026-12-02');
});

test('slots regroup by the guest’s own day', () => {
  const slots = [
    { start: '2026-12-03T07:30:00Z', end: '2026-12-03T08:00:00Z' },
    { start: '2026-12-02T20:00:00Z', end: '2026-12-02T20:30:00Z' },
  ];
  const tokyo = groupByDay(slots, 'Asia/Tokyo');
  assert.deepEqual(tokyo.map(([d, s]) => [d, s.length]), [['2026-12-03', 2]]);
  const la = groupByDay(slots, 'America/Los_Angeles');
  assert.deepEqual(la.map(([d]) => d), ['2026-12-02']);
  assert.equal(la[0][1].length, 2);
});

test('the client reads the page and slots, books, and surfaces a 409', async () => {
  const calls = [];
  const fetchImpl = async (url, init = {}) => {
    calls.push([url, init.method ?? 'GET', init.body]);
    if (url.endsWith('/calendar/chovy')) return { ok: true, status: 200, json: async () => ({ page: { handle: 'chovy', title: 'Intro call' } }) };
    if (url.includes('/slots?')) return { ok: true, status: 200, json: async () => ({ slots: [{ start: 'a', end: 'b' }] }) };
    if (url.endsWith('/book') && JSON.parse(init.body).start === 'taken') return { ok: false, status: 409, json: async () => ({ error: { message: 'That time was just taken.' } }) };
    return { ok: true, status: 201, json: async () => ({ booking: { id: 'bk1', meetingUrl: 'https://pairux.com/r/x' } }) };
  };
  const c = bookingClient({ fetchImpl });
  assert.equal((await c.page()).title, 'Intro call');
  assert.equal((await c.slots('2026-12-02', 9)).length, 1);
  assert.match(calls[1][0], /\/api\/v1\/public\/calendar\/chovy\/slots\?from=2026-12-02&days=9$/);
  const booked = await c.book({ start: 'ok', name: 'Ann', email: 'ann@example.com', timezone: 'UTC' });
  assert.equal(booked.id, 'bk1');
  assert.deepEqual(JSON.parse(calls[2][2]), { start: 'ok', name: 'Ann', email: 'ann@example.com', note: '', timezone: 'UTC' });
  await assert.rejects(c.book({ start: 'taken', name: 'Ann', email: 'ann@example.com' }), (e) => e.status === 409 && /just taken/.test(e.message));
});

test('the pitch carries a working link for readers without script', () => {
  const s = normalize({ name: 'comp.os' });
  const out = bookHtml(s);
  assert.match(out, /<book-a-call handle="chovy" api="https:\/\/outreachgraph.com">/);
  assert.match(out, /href="https:\/\/outreachgraph.com\/calendar\/chovy"/, 'fallback link to the booking page');
  assert.match(out, /utm_source=comp.os.pit.world&amp;utm_medium=waitlist/);
  assert.equal(bookingFor(normalize({ name: 'comp.os', booking: { handle: 'someone' } })).handle, 'someone');
  assert.match(bookHtml(normalize({ name: 'comp.os', booking: { handle: '"><x>' } })), /handle="&quot;&gt;&lt;x&gt;"/);
});

test('promo audience follows the hierarchy unless the site says', () => {
  assert.deepEqual(audienceFor(normalize({ name: 'comp.os' })), ['developers', 'makers']);
  assert.deepEqual(audienceFor(normalize({ name: 'rec.music' })), ['makers', 'publishers']);
  assert.deepEqual(audienceFor(normalize({ name: 'rec.music', promoAudience: 'podcasters' })), ['podcasters']);
});

test('promo lists sister properties, never the site itself, tagged as waitlist traffic', async () => {
  const items = await fetchPromo(normalize({ name: 'comp.os' }));
  assert.ok(items.length > 0);
  assert.ok(items.every((i) => /utm_medium=waitlist/.test(i.href)));
  assert.equal(promoHtml([]), '');
  assert.match(promoHtml([{ name: '<b>', pitch: 'x & y', href: 'https://e.x/' }]), /&lt;b&gt;.*x &amp; y/s);
});

test('a built site ships the widget, the pitch and the network block', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-book-'));
  await buildSite({ name: 'comp.os', plugins: ['form', 'book', 'promo'] }, out, { footers: false, images: false });
  const html = await readFile(join(out, 'index.html'), 'utf8');
  await access(join(out, 'assets', 'book.js'));
  assert.match(html, /<book-a-call /);
  assert.match(html, /src="assets\/book.js\?v=[0-9a-f]{10}"/);
  assert.match(html, /More from the network/);
  const off = await mkdtemp(join(tmpdir(), 'wl-book-off-'));
  await buildSite({ name: 'comp.os', plugins: { book: false, promo: false, resources: false, board: false } }, off, { footers: false, images: false });
  const plain = await readFile(join(off, 'index.html'), 'utf8');
  assert.doesNotMatch(plain, /book-a-call|More from the network/);
});
