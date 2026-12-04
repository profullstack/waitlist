import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildSite, normalize } from '../src/build.js';
import { buildsConfig, PLUGINS } from '../src/plugins.js';

const SITE_ID = 'ab'.repeat(10);
const builds = {
  dn: 'rec.horror',
  builds: [
    { id: '00112233445566ff', title: 'Crypt <one>', author: 'riotcoder', summary: 'A static horror index.', previewUrl: `https://gateway.c0mpute.com/s/${SITE_ID}/`, votes: 4, verifiedSeq: '7', changed: false, winner: false },
  ],
};

const feeds = (asked = []) => async (url) => {
  asked.push(String(url));
  if (String(url).includes('/api/builds')) return new Response(JSON.stringify(builds), { status: 200 });
  return new Response('{}', { status: 404 });
};

const page = async (spec, fetchImpl) => {
  const dir = await mkdtemp(join(tmpdir(), 'wl-builds-'));
  await buildSite({ name: 'rec.horror', tagline: 'Horror.', ...spec }, dir, { footers: false, images: false, fetchImpl });
  return { dir, html: await readFile(join(dir, 'index.html'), 'utf8') };
};

test('builds config: on by default, off three ways', () => {
  assert.ok(PLUGINS.includes('builds'));
  assert.deepEqual(buildsConfig(undefined), { enabled: true });
  assert.deepEqual(buildsConfig({ enabled: true }), { enabled: true });
  assert.deepEqual(buildsConfig({ enabled: false }), { enabled: false });
  assert.deepEqual(buildsConfig(false), { enabled: false });
  assert.ok(normalize({ name: 'rec.horror' }).plugins.has('builds'));
  assert.ok(!normalize({ name: 'rec.horror', builds: { enabled: false } }).plugins.has('builds'));
  assert.ok(!normalize({ name: 'rec.horror', builds: false }).plugins.has('builds'));
  assert.ok(!normalize({ name: 'rec.horror', plugins: { builds: false } }).plugins.has('builds'));
  assert.ok(!normalize({ name: 'rec.horror', plugins: ['form'] }).plugins.has('builds'));
});

test('builds bakes the section: the paragraph, the current builds and the contributor commands', async () => {
  const asked = [];
  const { dir, html } = await page({ plugins: ['form', 'builds'] }, feeds(asked));
  assert.ok(asked.includes('https://moshcoding.com/api/builds?dn=rec.horror'));
  const section = /<section class="stack waitlist-builds"[\s\S]*?<\/section>/.exec(html)[0];
  assert.match(section, /<h2 id="builds">Build this site<\/h2>/);
  assert.match(section, /is not built yet, and the community is building it\. Anyone can publish their own version as a static site on c0mpute, under their own account, and submit it here\. Confirmed waitlist members vote, and the owner picks the build that becomes the site\./);
  // The baked list, in the element the browser script refreshes.
  assert.match(section, /<pf-builds dn="rec.horror">/);
  assert.match(section, /Crypt &lt;one&gt;/);
  assert.match(section, /by riotcoder/);
  assert.match(section, /4 votes/);
  assert.match(section, new RegExp(`<a class="pf-mw-preview" href="https://gateway\\.c0mpute\\.com/s/${SITE_ID}/" target="_blank" rel="noopener noreferrer nofollow ugc">Preview</a>`));
  assert.match(section, /It is not our site\./);
  assert.match(section, /Sign in to start a build/);
  // The contributor commands, with the install line from c0mpute.com.
  assert.ok(section.includes('curl -fsSL https://c0mpute.com/install.sh | sh\nmkdir -p site/.well-known &amp;&amp; echo &quot;&lt;your claim&gt;&quot; &gt; site/.well-known/pit-build.txt\nc0mpute hosting publish ./site --name rec-horror'));
  assert.match(section, /href="https:\/\/c0mpute\.com"/);
  // Nothing of a build is framed or loaded here.
  assert.doesNotMatch(html, /<iframe/i);
  assert.equal((html.match(/gateway\.c0mpute\.com\/s\//g) || []).length, 1, 'the only gateway reference is the preview link');
  assert.doesNotMatch(section, /\u2014/, 'no em dashes in the copy');
  // The widget script, once, copied flat into assets/.
  assert.equal(html.match(/assets\/mw-widgets\.js/g).length, 1);
  const assets = await readdir(join(dir, 'assets'));
  assert.ok(assets.includes('mw-widgets.js') && assets.includes('mw-core.js'));
  assert.match(await readFile(join(dir, 'assets', 'mw-widgets.js'), 'utf8'), /customElements\.define\('pf-builds', Builds\)/);
});

test('builds with affiliate and buyaday: one widget script for all three', async () => {
  const { html } = await page({ plugins: ['form', 'affiliate', 'buyaday', 'builds'] }, feeds());
  assert.equal(html.match(/assets\/mw-widgets\.js/g).length, 1);
  assert.match(html, /<pf-builds dn="rec.horror">/);
  assert.match(html, /<pf-referral-leaderboard dn="rec.horror">/);
});

test('builds feed down: the page still builds, with an empty list the browser refreshes', async () => {
  const { html } = await page({ plugins: ['form', 'builds'] }, async () => { throw new Error('down'); });
  assert.match(html, /<pf-builds dn="rec.horror">.*No builds yet\. Yours could be the first\./s);
  assert.match(html, /c0mpute hosting publish \.\/site --name rec-horror/);
});

test('builds off: no section, no element, no request', async () => {
  for (const spec of [{ plugins: ['form', 'affiliate'] }, { plugins: ['form', 'builds'], builds: { enabled: false } }, { plugins: ['form', 'builds'], builds: false }]) {
    const asked = [];
    const { html } = await page(spec, feeds(asked));
    assert.doesNotMatch(html, /pf-builds|waitlist-builds|Build this site/, JSON.stringify(spec));
    assert.ok(!asked.some((u) => u.includes('/api/builds')), JSON.stringify(spec));
  }
});
