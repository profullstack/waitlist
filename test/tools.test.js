import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeHit, toolAttrs, TOOLS_SCRIPT } from '../src/search.js';

test('a hit keeps pit.world\'s signed share link and nothing else as one', () => {
  const ok = normalizeHit({ url: 'https://example.org/a', title: 'A', share: 'https://pit.world/share?u=x&s=y' });
  assert.equal(ok.share, 'https://pit.world/share?u=x&s=y');
  assert.equal(normalizeHit({ url: 'https://example.org/a', title: 'A', share: 'https://evil.example/share?u=x' }).share, undefined);
  assert.equal(normalizeHit({ url: 'https://example.org/a', title: 'A', share: 'javascript:alert(1)' }).share, undefined);
});

test('results are marked for the pit.world tools, escaped', () => {
  const h = normalizeHit({ url: 'https://example.org/a?b="c"', title: 'A <b>"q"</b>', share: 'https://pit.world/share?u=x&s=y' });
  const attrs = toolAttrs(h, { q: 'operating "systems"', tab: 'videos' });
  assert.match(attrs, /^ data-pit-result data-url="https:\/\/example\.org\/a\?b=%22c%22"/);
  assert.match(attrs, /data-title="A &lt;b&gt;&quot;q&quot;&lt;\/b&gt;"/);
  assert.match(attrs, /data-q="operating &quot;systems&quot;" data-tab="videos" data-share="https:\/\/pit\.world\/share\?u=x&amp;s=y"/);
  assert.match(toolAttrs(h, { tools: 'vote share' }), /data-tools="vote share"$/);
  assert.match(TOOLS_SCRIPT, /src="https:\/\/pit\.world\/widgets\.js"/);
});
