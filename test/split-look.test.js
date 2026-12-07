import assert from 'node:assert/strict';
import test from 'node:test';
import { readFile } from 'node:fs/promises';
import { newsArticleBody } from '../src/news.js';

// 2026-12-07: comp.os article under the `split` A/B arm had an indigo viewport panel
// behind every right-hand column and the headline squeezed into 52% of the page.
test('the split look is scoped to the landing hero, not the viewport', async () => {
  const css = await readFile(new URL('../src/waitlist.css', import.meta.url), 'utf8');
  assert.match(css, /:root\[data-look="split"\] body \{ background: var\(--pf-color-canvas/);
  assert.match(css, /:root\[data-look="split"\] body::before \{ display: none; \}/);
  assert.match(css, /:root\[data-look="split"\] main > header \{ max-inline-size: none; \}/);
  assert.match(css, /main > header:has\(waitlist-form\)::after/);
  assert.doesNotMatch(css, /\.wl-news-article \{[^}]*margin-inline: auto/);
});

test('related stories on an article use the spaced list', () => {
  const site = { title: 'comp.os', url: 'https://comp.os.pit.world/', dn: 'comp.os', api: 'https://moshcoding.com', host: 'comp.os.pit.world' };
  const article = { title: 'T', dek: 'D', createdAt: '2026-12-07T00:00:00Z', tags: [], sections: [], sources: [], url: 'https://comp.os.pit.world/news/t/', related: [{ url: 'https://a.example/', title: 'A story', publisher: 'pub' }] };
  assert.match(newsArticleBody(site, { topic: 'os', sources: [], mostRead: [] }, article), /<ul class="wl-news-related" role="list"><li><a href="https:\/\/a\.example\/"/);
});
