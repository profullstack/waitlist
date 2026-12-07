import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

const { isoWeek, weekLabel, buildItems, forgeItems, rankWeek } = await import('../src/weekly.js');
const { normalize, buildSite } = await import('../src/build.js');
const { PLUGINS } = await import('../src/plugins.js');

const at = (s) => Date.parse(s);
const SITE = 'ab'.repeat(10);
const build = (id, title, votes, extra = {}) => ({ id, title, author: 'riotcoder', summary: `About ${title}.`, previewUrl: `https://gateway.c0mpute.com/s/${SITE}/`, votes, verifiedSeq: '1', changed: false, winner: false, ...extra });
const forge = { name: 'rec.horror', git: { url: 'https://git.rec.horror.pit.world/', repos: [{ repo: 'crypt', license: 'MIT', description: 'The crypt.', url: 'https://git.rec.horror.pit.world/crypt' }] }, db: { views: [] }, features: [{ slug: 'darkmode1', title: 'Dark <mode>', summary: 'A toggle.', url: 'https://feature.agent.pit.world/f/darkmode1' }] };

/** A fetch that serves the builds and forge APIs from `data`, and fails everything else. */
const feeds = (data) => async (url) => {
  const u = String(url);
  if (u.includes('/api/builds')) return data.builds ? new Response(JSON.stringify({ dn: 'rec.horror', builds: data.builds }), { status: 200 }) : new Response('{}', { status: 503 });
  if (u.includes('/api/forge/sites/')) return data.forge ? new Response(JSON.stringify(data.forge), { status: 200 }) : new Response('{}', { status: 503 });
  return new Response('{}', { status: 404 });
};
const got = (builds, f = null) => ({ items: [...buildItems({ builds }), ...(f ? forgeItems(f) : [])], sources: { builds: true, forge: Boolean(f) } });

test('weekly is a plugin, on by default', () => {
  assert.ok(PLUGINS.includes('weekly'));
  assert.ok(normalize({ name: 'rec.horror' }).plugins.has('weekly'));
  assert.ok(!normalize({ name: 'rec.horror', plugins: { weekly: false } }).plugins.has('weekly'));
});

test('ISO weeks: Monday to Sunday, year of the Thursday', () => {
  assert.deepEqual(isoWeek(at('2026-12-07T06:00:00Z')), { id: '2026-W50', year: 2026, week: 50, start: '2026-12-07', end: '2026-12-13' });
  assert.equal(isoWeek(at('2026-12-06T23:59:59Z')).id, '2026-W49');
  assert.equal(isoWeek(at('2027-01-01T00:00:00Z')).id, '2026-W53'); // a Friday: still 2026's last week
  assert.equal(isoWeek(at('2024-12-30T00:00:00Z')).id, '2025-W01'); // a Monday in December: next year's first
  assert.equal(isoWeek(at('2021-01-03T12:00:00Z')).id, '2020-W53');
  assert.equal(weekLabel('2026-W05'), 'Week 5, 2026');
});

test('items: bad records are dropped and only https links survive', () => {
  const items = buildItems({ builds: [build('00112233', 'One', 3), { id: '../x', title: 'bad id' }, { id: '44556677', title: '' }, build('8899aabb', 'Two', -4, { previewUrl: 'javascript:alert(1)' })] });
  assert.deepEqual(items.map((i) => [i.key, i.votes, i.url]), [['build:00112233', 3, `https://gateway.c0mpute.com/s/${SITE}/`], ['build:8899aabb', 0, null]]);
  assert.deepEqual(forgeItems(forge).map((i) => i.key), ['feature:darkmode1', 'repo:crypt']);
  assert.deepEqual(forgeItems({ features: [{ slug: 'x' }], git: { repos: [{ repo: 'Bad Repo' }] } }), []);
});

test('a week ranks what is new or gained votes; the next week starts from the last counts', () => {
  // Week 49: two builds appear. Both are new, ranked by votes.
  let r = rankWeek(null, got([build('aaaa1111', 'Alpha', 2), build('bbbb2222', 'Beta', 5)]), { now: at('2026-12-01T05:30:00Z') });
  assert.deepEqual(r.board.week.entries.map((e) => [e.rank, e.title, e.isNew]), [[1, 'Beta', true], [2, 'Alpha', true]]);
  // Later that week Alpha passes Beta: still both new, ranked by votes gained.
  r = rankWeek(r.state, got([build('aaaa1111', 'Alpha', 9), build('bbbb2222', 'Beta', 5)]), { now: at('2026-12-05T05:30:00Z') });
  assert.deepEqual(r.board.week.entries.map((e) => e.title), ['Alpha', 'Beta']);
  // Week 50: Beta gains 3, Alpha none, Gamma is new with 1 vote.
  r = rankWeek(r.state, got([build('aaaa1111', 'Alpha', 9), build('bbbb2222', 'Beta', 8), build('cccc3333', 'Gamma', 1)]), { now: at('2026-12-08T05:30:00Z') });
  assert.equal(r.board.week.id, '2026-W50');
  assert.deepEqual(r.board.week.entries.map((e) => [e.title, e.gained, e.isNew]), [['Beta', 3, false], ['Gamma', 1, true]]);
  assert.deepEqual(r.board.allTime.map((e) => e.title), ['Alpha', 'Beta', 'Gamma']);
  // Week 49 is kept as it ended.
  assert.deepEqual(r.board.weeks.map((w) => w.id), ['2026-W50', '2026-W49']);
  assert.deepEqual(r.board.weeks[1].entries.map((e) => e.title), ['Alpha', 'Beta']);
  // A quiet week has an empty board, and all-time still lists everything.
  r = rankWeek(r.state, got([build('aaaa1111', 'Alpha', 9), build('bbbb2222', 'Beta', 8), build('cccc3333', 'Gamma', 1)]), { now: at('2026-12-15T05:30:00Z') });
  assert.deepEqual(r.board.week.entries, []);
  assert.equal(r.board.allTime.length, 3);
});

test('a source that did not answer keeps its items; one that answered without them drops them', () => {
  let r = rankWeek(null, got([build('aaaa1111', 'Alpha', 2)], forge), { now: at('2026-12-01T05:30:00Z') });
  assert.equal(r.board.total, 3);
  // The builds API is down: Alpha stays. Forge answered with nothing: its two items go.
  r = rankWeek(r.state, { items: [], sources: { builds: false, forge: true } }, { now: at('2026-12-02T05:30:00Z') });
  assert.deepEqual(r.board.allTime.map((e) => e.title), ['Alpha']);
  // The builds API answers again without Alpha: it goes too.
  r = rankWeek(r.state, { items: [], sources: { builds: true, forge: true } }, { now: at('2026-12-03T05:30:00Z') });
  assert.equal(r.board.total, 0);
});

test('only the top ten make the board', () => {
  const many = Array.from({ length: 14 }, (_, i) => build(`id00${String(i).padStart(4, '0')}`, `Build ${i}`, i));
  const r = rankWeek(null, got(many), { now: at('2026-12-01T05:30:00Z') });
  assert.equal(r.board.week.entries.length, 10);
  assert.equal(r.board.week.entries[0].title, 'Build 13');
});

test('a built site has the Weekly page, the archive, weekly.json, nav, card, sitemap and llms.txt', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-weekly-'));
  const cacheDir = await mkdtemp(join(tmpdir(), 'wl-weekly-cache-'));
  const spec = { name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'builder', 'weekly'] };
  const opts = { footers: false, images: false, cacheDir };
  await buildSite(spec, out, { ...opts, fetchImpl: feeds({ builds: [build('aaaa1111', 'Crypt <one>', 4)], forge }), now: at('2026-12-01T05:30:00Z') });
  await buildSite(spec, out, { ...opts, fetchImpl: feeds({ builds: [build('aaaa1111', 'Crypt <one>', 6)], forge }), now: at('2026-12-08T05:30:00Z') });

  const page = await readFile(join(out, 'weekly', 'index.html'), 'utf8');
  assert.match(page, /<h1>Top of rec\.horror this week<\/h1>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/rec\.horror\.pit\.world\/weekly\/">/);
  assert.match(page, /index, follow/);
  assert.match(page, /Week 50, 2026/);
  assert.match(page, /Crypt &lt;one&gt;/); // user text is escaped
  assert.doesNotMatch(page, /Crypt <one>/);
  assert.match(page, /6 votes <small>\+2 this week<\/small>/);
  assert.match(page, /All-time leaders/);
  assert.match(page, /Dark &lt;mode&gt;/);
  assert.match(page, /href="\.\.\/weekly\/2026-W49\/">Week 49, 2026<\/a>/);
  assert.match(page, /href="\.\.\/assets\/site\.css/);
  assert.match(page, /href="\.\.\/builder\/">Get on the board/);
  assert.match(page, /"@type":"ItemList"/);
  assert.match(page, /rel="noopener nofollow ugc"/);

  const past = await readFile(join(out, 'weekly', '2026-W49', 'index.html'), 'utf8');
  assert.match(past, /<h1>Top of rec\.horror: Week 49, 2026<\/h1>/);
  assert.match(past, /<link rel="canonical" href="https:\/\/rec\.horror\.pit\.world\/weekly\/2026-W49\/">/);
  assert.match(past, /4 votes/);
  assert.match(past, /href="\.\.\/\.\.\/assets\/site\.css/);
  assert.match(past, /href="\.\.\/\.\.\/weekly\/2026-W50\/">Week 50, 2026<\/a>/);
  assert.doesNotMatch(past, /All-time leaders/);

  const json = JSON.parse(await readFile(join(out, 'weekly', 'weekly.json'), 'utf8'));
  assert.equal(json.current.id, '2026-W50');
  assert.deepEqual(json.current.entries.map((e) => [e.rank, e.id, e.gained]), [[1, 'build:aaaa1111', 2]]);
  assert.deepEqual(json.weeks.map((w) => w.id), ['2026-W50', '2026-W49']);
  assert.equal(json.all_time.length, 3);

  const home = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(home, /<h2 id="weekly-card">Top this week<\/h2>/);
  assert.match(home, /<a href="weekly\/">Weekly<\/a>/);
  const sitemap = await readFile(join(out, 'sitemap.xml'), 'utf8');
  assert.match(sitemap, /https:\/\/rec\.horror\.pit\.world\/weekly\/<\/loc>/);
  assert.match(sitemap, /https:\/\/rec\.horror\.pit\.world\/weekly\/2026-W49\/<\/loc>/);
  assert.match(await readFile(join(out, 'llms.txt'), 'utf8'), /## Weekly board[\s\S]*1\. \[Crypt <one>\]/);
});

test('an empty board says so, invents nothing, and stays out of the index', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-weekly-empty-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'builder', 'weekly'] }, out, { footers: false, images: false, fetchImpl: feeds({ builds: [], forge: { features: [], git: { repos: [] }, db: { views: [] } } }), now: at('2026-12-08T05:30:00Z') });
  const page = await readFile(join(out, 'weekly', 'index.html'), 'utf8');
  assert.match(page, /Nothing shipped for rec\.horror this week yet/);
  assert.match(page, /noindex, follow/);
  assert.doesNotMatch(page, /wl-weekly-list|All-time leaders|"@type":"ItemList"/);
  assert.doesNotMatch(await readFile(join(out, 'sitemap.xml'), 'utf8'), /\/weekly\//);
  // The APIs being down is the same page, not a failed build.
  const down = await mkdtemp(join(tmpdir(), 'wl-weekly-down-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'weekly'] }, down, { footers: false, images: false, fetchImpl: async () => { throw new Error('offline'); } });
  assert.match(await readFile(join(down, 'weekly', 'index.html'), 'utf8'), /Nothing shipped/);
});

test('with the plugin off there is no Weekly page or link', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-weekly-off-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', plugins: ['form', 'builder'] }, out, { footers: false, images: false, fetchImpl: feeds({}) });
  await assert.rejects(access(join(out, 'weekly', 'index.html')));
  assert.doesNotMatch(await readFile(join(out, 'index.html'), 'utf8'), /weekly\//);
});
