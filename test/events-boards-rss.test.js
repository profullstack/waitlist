import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

const { collectionFor, eventsConfig, parseIcs, icsDate, nextStart, repeatLabel, fetchEvents, eventFeedItems, DEFAULT_CHANNEL } = await import('../src/events.js');
const { boardsUrlFor, seedCards, createBoard, ensureBoards, HOSHIN } = await import('../src/boards.js');
const { feedList, submitCandidates, submitFeeds, feedAnswers, readLedger, rssampSlug, rssampListing } = await import('../src/syndicate.js');
const { normalize, buildSite } = await import('../src/build.js');
const { PLUGINS } = await import('../src/plugins.js');
const { navHtml } = await import('../src/community.js');
const { esc } = await import('../src/seo.js');

const NOW = Date.parse('2026-12-07T12:00:00Z');
const H = 3600_000;
const D = 24 * H;
const stamp = (ms) => new Date(ms).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
/** A channel calendar around `base`: one in 3 days, a weekly series begun 5 weeks back, one long over, one with a bad link. */
const icsAt = (base) => [
  'BEGIN:VCALENDAR', 'VERSION:2.0',
  'BEGIN:VEVENT', 'UID:event-1@pairux.com', `DTSTART:${stamp(base + 3 * D + 5 * H)}`, `DTEND:${stamp(base + 3 * D + 6 * H)}`, 'SUMMARY:Build comp.lang live\\, part 1', 'DESCRIPTION:We take requests from the board.\\nBring one.', 'URL:https://pairux.com/e/abc', 'END:VEVENT',
  // A folded line: the line break and ONE leading space are the fold, the second space is content.
  'BEGIN:VEVENT', 'UID:event-2@pairux.com', `DTSTART:${stamp(base - 36 * D - 3 * H)}`, `DTEND:${stamp(base - 36 * D - 2 * H)}`, 'RRULE:FREQ=WEEKLY;COUNT=20', 'SUMMARY:Weekly office', '  hours', 'URL:https://pairux.com/e/def', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:event-3@pairux.com', `DTSTART:${stamp(base - 67 * D)}`, 'SUMMARY:Long over', 'URL:https://pairux.com/e/old', 'END:VEVENT',
  'BEGIN:VEVENT', 'UID:event-4@pairux.com', `DTSTART:${stamp(base + 3 * D + 21 * H)}`, 'SUMMARY:Bad link', 'URL:javascript:alert(1)', 'END:VEVENT',
  'END:VCALENDAR',
].join('\r\n');
const ICS = icsAt(NOW);

const res = (body, { status = 200 } = {}) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body)), json: async () => (typeof body === 'string' ? JSON.parse(body) : body) });
const down = async () => res('', { status: 503 });

test('events, boards and rss are plugins, on by default', () => {
  for (const p of ['events', 'boards', 'rss']) assert.ok(PLUGINS.includes(p), p);
  const s = normalize({ name: 'comp.lang' });
  assert.ok(s.plugins.has('events') && s.plugins.has('boards') && s.plugins.has('rss'));
  assert.equal(s.events.channel, DEFAULT_CHANNEL);
  assert.equal(s.boardsUrl, `${HOSHIN}/`);
});

test('a NicheDB collection is used only when a whole label of the name fits', () => {
  assert.equal(collectionFor('sci.space'), 'space');
  assert.equal(collectionFor('rec.games.board'), 'games');
  assert.equal(collectionFor('comp.lang'), null);
  assert.equal(collectionFor('gamestop.x'), null);
  assert.equal(eventsConfig({ collection: false }, 'sci.space').collection, null);
  assert.equal(eventsConfig({ collection: 'music' }, 'comp.lang').collection, 'music');
  assert.equal(eventsConfig({ collection: '../x', channel: 'a b' }, 'comp.lang').collection, null);
  assert.equal(eventsConfig({ channel: 'a b' }, 'comp.lang').channel, DEFAULT_CHANNEL);
  assert.equal(eventsConfig({ channel: 'profullstack', days: 500 }, 'x.y').days, 90);
  assert.ok(eventsConfig(null, 'x.y').elsewhere.length >= 4);
  assert.deepEqual(eventsConfig({ elsewhere: [{ label: 'Ours', url: 'https://e.example/' }, { label: 'Bad', url: 'javascript:1' }] }, 'x.y').elsewhere, [{ label: 'Ours', url: 'https://e.example/', about: '' }]);
  assert.deepEqual(eventsConfig({ elsewhere: [] }, 'x.y').elsewhere, []);
});

test('iCalendar: folded lines, escapes, dates', () => {
  const evs = parseIcs(ICS);
  assert.equal(evs.length, 4);
  assert.equal(evs[0].title, 'Build comp.lang live, part 1');
  assert.equal(evs[0].description, 'We take requests from the board. Bring one.');
  assert.equal(evs[0].start, '2026-12-10T17:00:00.000Z');
  assert.equal(evs[1].title, 'Weekly office hours');
  assert.equal(icsDate('20261126'), '2026-11-26T00:00:00.000Z');
  assert.equal(icsDate('nope'), null);
  assert.deepEqual(parseIcs('BEGIN:VCALENDAR\r\nEND:VCALENDAR'), []);
});

test('a weekly series rolls forward to its next start; a finished event drops out', () => {
  const [, weekly, over] = parseIcs(ICS);
  assert.equal(nextStart(weekly, NOW), '2026-12-13T09:00:00.000Z'); // Sundays 09:00 from Nov 1
  assert.equal(nextStart(over, NOW), null);
  assert.equal(repeatLabel('FREQ=WEEKLY;COUNT=20'), 'weekly');
  assert.equal(repeatLabel('FREQ=WEEKLY;INTERVAL=2'), 'every 2 weeks');
  assert.equal(repeatLabel(''), '');
  // An event in progress still counts as on.
  assert.equal(nextStart({ start: '2026-12-07T11:30:00.000Z', end: '2026-12-07T12:30:00.000Z' }, NOW), '2026-12-07T11:30:00.000Z');
  assert.equal(nextStart({ start: '2026-11-01T09:00:00.000Z', rrule: 'FREQ=WEEKLY;UNTIL=20261201T000000Z' }, NOW), null);
});

test('fetchEvents: soonest first, unsafe links fall back to the channel, cached per channel', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'wl-ev-'));
  const asked = [];
  const fetchImpl = async (url) => {
    asked.push(url);
    if (url.includes('/calendar.ics')) return res(ICS);
    if (url.includes('items/upcoming')) return res({ items: [
      { title: 'Falcon 9 | Starlink', url: 'https://example.com/launch/1', published_at: '2026-12-09T03:00:00Z', time_known: true, kind: 'launch' },
      { title: 'Day only', url: 'https://example.com/launch/2', published_at: '2026-12-08T00:00:00Z', time_known: false, kind: 'launch' },
      { title: 'Already gone', url: 'https://example.com/launch/0', published_at: '2026-12-01T00:00:00Z' },
      { title: 'No link', url: 'javascript:1', published_at: '2026-12-09T00:00:00Z' },
      { title: 'Some time this year', url: 'https://example.com/launch/3', published_at: '2026-12-31T00:00:00Z', time_known: false, precision: 'year' },
      { title: 'This month', url: 'https://example.com/launch/4', published_at: '2026-12-31T00:00:00Z', time_known: false, precision: 'month' },
    ] });
    return res('', { status: 404 });
  };
  const s = normalize({ name: 'sci.space' });
  const ev = await fetchEvents(s, { fetchImpl, cacheDir, now: NOW });
  assert.deepEqual(ev.streams.map((e) => e.title), ['Build comp.lang live, part 1', 'Bad link', 'Weekly office hours']);
  assert.equal(ev.streams[1].url, 'https://pairux.com/@moshcoding');
  assert.equal(ev.streams[2].repeats, 'weekly');
  assert.equal(ev.streams[2].end, '2026-12-13T10:00:00.000Z');
  // A year-only placeholder is not a date and is left out; a month shows as a month.
  assert.deepEqual(ev.upcoming.map((e) => [e.title, e.precision]), [['Day only', 'day'], ['Falcon 9 | Starlink', 'time'], ['This month', 'month']]);
  assert.equal(ev.upcoming[0].timeKnown, false);
  assert.equal(ev.webcalUrl, 'webcal://pairux.com/c/moshcoding/calendar.ics');
  // A second site on the same channel and collection asks nothing.
  const before = asked.length;
  await fetchEvents(normalize({ name: 'alt.space' }), { fetchImpl, cacheDir, now: NOW });
  assert.equal(asked.length, before);
  assert.equal(eventFeedItems(s, ev).length, 6);
  assert.match(eventFeedItems(s, ev).at(-1).summary, /^December 2026\.$/);
});

test('fetchEvents never fails a build: PairUX down means an empty schedule', async () => {
  const ev = await fetchEvents(normalize({ name: 'comp.lang' }), { fetchImpl: down, now: NOW });
  assert.deepEqual(ev.streams, []);
  assert.deepEqual(ev.upcoming, []);
  assert.equal(ev.channelUrl, 'https://pairux.com/@moshcoding');
});

test('the header links Events, Live, Boards and RSS', () => {
  const s = { ...normalize({ name: 'comp.lang', boards: { url: 'https://hoshin.lean.pit.world/b/abc?t=hv_x' } }), eventsLive: true, liveUrl: 'https://pairux.com/@moshcoding', boardsLive: true, rssLive: true };
  const nav = navHtml(s, { esc });
  assert.match(nav, /<a href="events\/">Events<\/a>/);
  assert.match(nav, /<a href="https:\/\/pairux\.com\/@moshcoding" rel="noopener"[^>]*>Live<\/a>/);
  assert.match(nav, /<a href="https:\/\/hoshin\.lean\.pit\.world\/b\/abc\?t=hv_x" rel="noopener"[^>]*>Boards<\/a>/);
  assert.match(nav, /<a href="rss\/">RSS<\/a>/);
  assert.match(navHtml({ ...s, pagePrefix: '../' }, { esc }), /<a href="\.\.\/events\/">Events<\/a>/);
});

test('a board link must be https, else the site links to hoshin.lean itself', () => {
  assert.equal(boardsUrlFor({ url: 'https://hoshin.lean.pit.world/b/abc?t=hv_x' }), 'https://hoshin.lean.pit.world/b/abc?t=hv_x');
  assert.equal(boardsUrlFor('https://example.com/board'), 'https://example.com/board');
  for (const bad of [undefined, null, {}, { url: 'javascript:alert(1)' }, { url: 'http://insecure.example/' }, 'nope']) assert.equal(boardsUrlFor(bad), `${HOSHIN}/`);
});

test('a new board is seeded with a request card and the site points, and its read link is returned', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, auth: init.headers.authorization, body: JSON.parse(init.body) });
    return url.endsWith('/api/v1/boards') ? res({ id: 'b1', view_token: 'hv_view', edit_token: 'he_edit' }, { status: 201 }) : res({ id: 'c' }, { status: 201 });
  };
  const spec = { name: 'comp.lang', title: 'comp.lang', tagline: 'Languages, discussed.', points: ['Threads', 'Search'] };
  assert.deepEqual(seedCards(spec).map((c) => c.title), ['Feature requests: reply here', 'Threads', 'Search']);
  const board = await createBoard(spec, { key: 'hk_test', fetchImpl, gapMs: 0 });
  assert.equal(board.url, 'https://hoshin.lean.pit.world/b/b1?t=hv_view');
  assert.ok(!board.url.includes('he_edit'), 'the edit link is never published');
  assert.equal(calls.length, 4);
  assert.ok(calls.every((c) => c.auth === 'Bearer hk_test'));
  assert.equal(calls[0].body.title, 'comp.lang roadmap');
  assert.equal(board.seeded, 3);
  await assert.rejects(createBoard(spec, { key: '', fetchImpl }), /HOSHIN_KEY/);
  // A card that will not save does not orphan the board: it is still returned, to be linked.
  let cardCalls = 0;
  const flaky = async (url, init) => (url.endsWith('/api/v1/boards') ? res({ id: 'b2', view_token: 'hv_v2' }, { status: 201 }) : (++cardCalls, cardCalls === 1 ? res({ id: 'c' }, { status: 201 }) : res({ error: 'busy' }, { status: 503 })));
  const partial = await createBoard(spec, { key: 'hk_test', fetchImpl: flaky, gapMs: 0 });
  assert.deepEqual([partial.url, partial.seeded], ['https://hoshin.lean.pit.world/b/b2?t=hv_v2', 1]);
  assert.equal(cardCalls, 3, 'the failed card is tried twice, then seeding stops');
  // Sites that have a board are left alone.
  const specs = [{ name: 'a.b', boards: { url: 'https://hoshin.lean.pit.world/b/x?t=hv_y' } }, { name: 'c.d' }];
  const { made } = await ensureBoards(specs, { key: 'hk_test', fetchImpl, gapMs: 0 });
  assert.deepEqual(made, ['c.d']);
  assert.equal(specs[1].boards.url, 'https://hoshin.lean.pit.world/b/b1?t=hv_view');
});

test('feeds listed are the ones the build has', () => {
  const s = normalize({ name: 'comp.lang' });
  const all = feedList({ ...s, community: 'https://bbs.comp.lang.pit.world/' }, { news: { live: true, topic: 'languages' }, events: { calendarUrl: 'https://pairux.com/c/moshcoding/calendar.ics' } });
  assert.deepEqual(all.map((f) => f.id), ['niche', 'news', 'events', 'community', 'discussion']);
  assert.equal(all[3].url, 'https://bbs.comp.lang.pit.world/feed.xml');
  assert.deepEqual(feedList(normalize({ name: 'comp.lang', plugins: ['rss'] })).map((f) => f.id), []);
  assert.deepEqual(submitCandidates(s), ['https://comp.lang.pit.world/feed.xml', 'https://bbs.comp.lang.pit.world/feed.xml']);
  assert.deepEqual(submitCandidates(normalize({ name: 'example.com' })), ['https://example.com/feed.xml']);
});

test('submitFeeds sends only feeds that answer, once, and keeps a ledger', async () => {
  const cacheDir = await mkdtemp(join(tmpdir(), 'wl-rss-'));
  const sites = [normalize({ name: 'comp.lang' }), normalize({ name: 'sci.space' })];
  const FEED = '<?xml version="1.0"?><rss version="2.0"><channel/></rss>';
  const listed = new Map(); // feed URL -> directory record
  const fetchImpl = async (url) => {
    if (url.startsWith('https://rssamp.com/api/feeds/')) {
      const hit = [...listed.values()].find((f) => url.endsWith(`/${f.slug}`));
      return hit ? res(hit) : res({ error: 'not found' }, { status: 404 });
    }
    return url.startsWith('https://bbs.sci.space') ? res('', { status: 502 }) : res(FEED);
  };
  const sent = [];
  const asked = [];
  const submit = async (site, what, opts) => {
    asked.push({ site, email: what.email, auth: opts.headers?.authorization });
    sent.push(what.urls);
    return { ok: true, accepted: [{ url: what.urls[0], slug: 'comp-lang-pit-world', page: 'https://rssamp.com/comp-lang-pit-world', existing: false }], rejected: [{ url: what.urls[1], error: 'no-items' }], queued: 1, total: 3 };
  };
  assert.equal(rssampSlug('https://bbs.comp.lang.pit.world/feed.xml'), 'bbs-comp-lang-pit-world');
  // RSSAmp asks who is submitting: with no key and no address nothing is sent.
  const anon = await submitFeeds(sites, { fetchImpl, cacheDir, submit, now: NOW, email: '', apiKey: '' });
  assert.match(anon.error, /RSSAMP_API_KEY or RSSAMP_EMAIL/);
  assert.equal(sent.length, 0);
  const r = await submitFeeds(sites, { fetchImpl, cacheDir, submit, now: NOW, email: 'feeds@example.com', apiKey: 'key1' });
  assert.deepEqual(asked, [{ site: 'https://rssamp.com', email: 'feeds@example.com', auth: 'Bearer key1' }]);
  assert.deepEqual(sent, [['https://comp.lang.pit.world/feed.xml', 'https://bbs.comp.lang.pit.world/feed.xml', 'https://sci.space.pit.world/feed.xml']]);
  assert.deepEqual([r.sent, r.accepted, r.rejected, r.queued, r.dead], [3, 1, 1, 1, 1]);
  let ledger = await readLedger(cacheDir);
  assert.equal(ledger['https://comp.lang.pit.world/feed.xml'].page, 'https://rssamp.com/comp-lang-pit-world');
  assert.equal(ledger['https://sci.space.pit.world/feed.xml'].status, 'queued');
  // Next day the queued feed is in the directory: it is marked listed without being sent again,
  // and nothing else goes out either (listed, refused this week, still not answering).
  listed.set('https://sci.space.pit.world/feed.xml', { slug: 'sci-space-pit-world', feedUrl: 'https://sci.space.pit.world/feed.xml', page: 'https://rssamp.com/sci-space-pit-world', status: 'pending' });
  sent.length = 0;
  const again = await submitFeeds(sites, { fetchImpl, cacheDir, submit, email: 'feeds@example.com', now: NOW + 86400_000 });
  assert.deepEqual(sent, []);
  assert.deepEqual([again.sent, again.accepted, again.skipped, again.dead], [0, 1, 2, 1]);
  ledger = await readLedger(cacheDir);
  assert.equal(ledger['https://sci.space.pit.world/feed.xml'].page, 'https://rssamp.com/sci-space-pit-world');
  // A record for some other feed under the same slug is not ours.
  assert.equal(await rssampListing('https://x.example/feed.xml', { fetchImpl: async () => res({ slug: 'x-example', feedUrl: 'https://x.example/other.xml', page: 'https://rssamp.com/x-example' }) }), null);
  // A week on, the refused feed is tried again; a rate limit stops the run without losing the ledger.
  const limited = await submitFeeds(sites, { fetchImpl, cacheDir, email: 'feeds@example.com', now: NOW + 8 * 86400_000, submit: async () => { throw Object.assign(new Error('slow down'), { code: 'rate-limited', status: 429 }); } });
  assert.match(limited.error, /rate-limited/);
  assert.equal((await readLedger(cacheDir))['https://comp.lang.pit.world/feed.xml'].status, 'accepted');
  assert.equal(await feedAnswers('https://x.example/feed.xml', { fetchImpl: async () => res('<html>not a feed</html>') }), false);
});

test('a build writes the Events and RSS pages, links them, and lists them for crawlers', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-build-'));
  const cacheDir = await mkdtemp(join(tmpdir(), 'wl-cache-'));
  const fetchImpl = async (url) => (String(url).includes('/calendar.ics') ? res(icsAt(Date.now())) : res('', { status: 503 }));
  const s = await buildSite({ name: 'comp.lang', boards: { url: 'https://hoshin.lean.pit.world/b/abc?t=hv_x' }, updated: '2026-12-07' }, out, { fetchImpl, cacheDir, footers: false, images: false });
  assert.equal(s.eventsLive, true);
  const home = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(home, /<a href="events\/">Events<\/a>/);
  assert.match(home, />Live<\/a>/);
  assert.match(home, /hoshin\.lean\.pit\.world\/b\/abc\?t=hv_x"[^>]*>Boards<\/a>/);
  assert.match(home, /<a href="rss\/">RSS<\/a>/);
  const events = await readFile(join(out, 'events', 'index.html'), 'utf8');
  assert.match(events, /<h1>comp\.lang events<\/h1>/);
  assert.match(events, /Build comp\.lang live, part 1/);
  assert.match(events, /"@type":"Event"/);
  assert.match(events, /href="\.\.\/assets\/site\.css\?v=/);
  assert.match(events, /webcal:\/\/pairux\.com\/c\/moshcoding\/calendar\.ics/);
  assert.match(events, /Request a feature on the board/);
  assert.match(events, /<h2 id="events-elsewhere">More events<\/h2>/);
  assert.match(events, /href="https:\/\/luma\.com\/profullstack"/);
  // Its own feed, not the site feed one folder up; and the feeds page.
  assert.match(events, /<a href="\.\.\/events\/feed\.xml">events RSS<\/a>/);
  assert.match(events, /<a href="\.\.\/rss\/">every comp\.lang feed<\/a>/);
  assert.match(events, /<link rel="canonical" href="https:\/\/comp\.lang\.pit\.world\/events\/">/);
  assert.ok(!events.includes('javascript:alert'));
  assert.match(await readFile(join(out, 'events', 'feed.xml'), 'utf8'), /<title>Live: Build comp\.lang live, part 1<\/title>/);
  const rss = await readFile(join(out, 'rss', 'index.html'), 'utf8');
  assert.match(rss, /<h1>comp\.lang feeds<\/h1>/);
  assert.match(rss, /value="https:\/\/comp\.lang\.pit\.world\/feed\.xml"/);
  assert.match(rss, /value="https:\/\/comp\.lang\.pit\.world\/events\/feed\.xml"/);
  assert.match(await readFile(join(out, 'feed.xml'), 'utf8'), /Live: Weekly office hours/);
  const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /comp\.lang\.pit\.world\/events\//);
  assert.match(sitemap, /comp\.lang\.pit\.world\/rss\//);
  assert.match(await readFile(join(out, 'llms.txt'), 'utf8'), /## Events[\s\S]*## Feeds/);
});

test('turning the plugins off removes the pages and the links', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-off-'));
  await buildSite({ name: 'comp.lang', plugins: { events: false, boards: false, rss: false } }, out, { fetchImpl: down, footers: false, images: false });
  const home = await readFile(join(out, 'index.html'), 'utf8');
  for (const label of ['Events', 'Live', 'Boards', 'RSS']) assert.ok(!home.includes(`>${label}</a>`), label);
  await assert.rejects(access(join(out, 'events', 'index.html')));
  await assert.rejects(access(join(out, 'rss', 'index.html')));
});
