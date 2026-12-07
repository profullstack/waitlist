import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, readFile, access } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.CROSS_PROMO = 'bundled'; // never reach the CDN from a test

const { advisorCorpus, advisorContext, advisorDataset, advisorConfig, advisorCommands, advisorSystem, TRAIN_BASE } = await import('../src/advisor.js');
const { authorizeUrl, chatBody, explain, pkceChallenge, redirectUri } = await import('../src/advisor-client.js');
const { normalize, buildSite } = await import('../src/build.js');
const { PLUGINS } = await import('../src/plugins.js');

const spec = { name: 'comp.os', tagline: 'Operating systems talk.', faq: [{ q: 'When does comp.os open?', a: 'No date yet. Join the list.' }] };
const resources = { results: [{ url: 'https://example.org/kernel', title: 'How a kernel boots', summary: 'From firmware to init.', host: 'example.org' }] };
const search = {
  live: [{ id: 'web', label: 'All' }, { id: 'images', label: 'Images' }, { id: 'news', label: 'News' }],
  tabs: {
    web: { results: [{ url: 'https://example.org/kernel', title: 'How a kernel boots', summary: 'dup' }, { url: 'https://example.com/sched', title: 'Schedulers compared', summary: 'CFS and EEVDF.' }] },
    images: { results: [{ url: 'https://img.example/1.png', title: 'tux' }] },
    news: { results: [{ url: 'https://news.example/bsd', title: 'A BSD release', summary: '' }] },
  },
};

test('advisor is a plugin, on by default', () => {
  assert.ok(PLUGINS.includes('advisor'));
  assert.ok(normalize(spec).plugins.has('advisor'));
});

test('the corpus is the pitch, the FAQ, the resources and text search hits, each URL once', () => {
  const corpus = advisorCorpus(normalize(spec), { search, resources });
  assert.deepEqual(corpus.map((d) => d.kind), ['site', 'faq', 'resource', 'web', 'news']);
  assert.equal(corpus.filter((d) => d.url === 'https://example.org/kernel').length, 1);
  assert.ok(!corpus.some((d) => d.kind === 'images'), 'image hits are left out');
  assert.equal(corpus.at(-1).text, 'A BSD release', 'a hit with no summary falls back to its title');
  assert.equal(advisorCorpus(normalize({ name: 'x.y', faq: [] }), {}).filter((d) => d.kind !== 'site' && d.kind !== 'faq').length, 0);
});

test('the context is numbered, sourced and cut at whole documents', () => {
  const corpus = advisorCorpus(normalize(spec), { search, resources });
  const ctx = advisorContext(corpus);
  assert.match(ctx, /^\[1\] comp\.os\n/);
  assert.match(ctx, /\[3\] How a kernel boots\nFrom firmware to init\.\nSource: https:\/\/example\.org\/kernel/);
  const short = advisorContext(corpus, 120);
  assert.ok(short.length <= 120);
  assert.ok(!short.includes('[3]'));
});

test('the system prompt names the site and tells the model not to invent sources', () => {
  const sys = advisorSystem(normalize(spec));
  assert.match(sys, /You are the comp\.os advisor/);
  assert.match(sys, /Never invent a source/);
});

test('the dataset is one {title,text} JSON object per line, FAQ pairs kept together', () => {
  const s = normalize(spec);
  const lines = advisorDataset(s, advisorCorpus(s, { search, resources })).trimEnd().split('\n').map((l) => JSON.parse(l));
  assert.equal(lines.length, 5);
  for (const l of lines) assert.deepEqual(Object.keys(l), ['title', 'text']);
  assert.deepEqual(lines[1], { title: 'comp.os FAQ', text: 'Question: When does comp.os open?\nAnswer: No date yet. Join the list.' });
  assert.match(lines[2].text, /Source: https:\/\/example\.org\/kernel$/);
  assert.equal(advisorDataset(s, []), '');
});

test('the config carries the prompt and c0mpute, and never a key', () => {
  const s = normalize({ ...spec, advisor: { clientId: 'c0c_abc', model: 'auto:fast' } });
  const cfg = advisorConfig(s, advisorCorpus(s, { search, resources }));
  assert.equal(cfg.api, 'https://c0mpute.com');
  assert.equal(cfg.clientId, 'c0c_abc');
  assert.equal(cfg.model, 'auto:fast');
  assert.match(cfg.system, /Notes:\n\n\[1\] comp\.os/);
  assert.deepEqual(cfg.examples, ['When does comp.os open?']);
  assert.ok(!/c0k_|secret|token/i.test(JSON.stringify(cfg)));
});

test('the commands train a small base on the site\'s own dataset and never pass --yes', () => {
  const cmd = advisorCommands(normalize(spec));
  assert.deepEqual(cmd.train, [
    'c0mpute login',
    'curl -sO https://comp.os.pit.world/advisor/dataset.jsonl',
    `c0mpute train lora --base ${TRAIN_BASE} --dataset dataset.jsonl --name comp-os-advisor`,
  ]);
  assert.ok(!cmd.train.join(' ').includes('--yes'));
  // After training: ask the adapter, publish it, and rent a node out.
  assert.deepEqual(cmd.use, ['c0mpute infernet text chat --adapter adapter "What is comp.os?"']);
  assert.deepEqual(cmd.publish, ['c0mpute hosting publish adapter --name comp-os-advisor']);
  assert.match(cmd.fetch[1], /curl -sO https:\/\/gateway\.c0mpute\.com\/s\/SITE_ID\/\$f/);
  assert.deepEqual(cmd.serve.slice(-2), ['c0mpute node link', 'c0mpute infernet text serve']);
  assert.match(cmd.hire[0], /--worker YOUR_PEER_ID/);
  assert.match(cmd.ask[0], /curl -s https:\/\/comp\.os\.pit\.world\/advisor\/prompt\.txt/);
});

test('client: PKCE, the authorize URL and the redirect URI', async () => {
  // RFC 7636 appendix B.
  assert.equal(await pkceChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk'), 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM');
  assert.equal(redirectUri('https://comp.os.pit.world/advisor/?code=x&state=y#z'), 'https://comp.os.pit.world/advisor/');
  const u = new URL(authorizeUrl({ api: 'https://c0mpute.com', clientId: 'c0c_abc', redirect: 'https://comp.os.pit.world/advisor/', challenge: 'CH', state: 'ST' }));
  assert.equal(u.origin + u.pathname, 'https://c0mpute.com/oauth/authorize');
  assert.deepEqual(Object.fromEntries(u.searchParams), { response_type: 'code', client_id: 'c0c_abc', redirect_uri: 'https://comp.os.pit.world/advisor/', code_challenge: 'CH', code_challenge_method: 'S256', scope: 'inference', state: 'ST' });
});

test('client: the chat body leads with the notes and keeps the last three exchanges', () => {
  const history = Array.from({ length: 10 }, (_, i) => ({ role: i % 2 ? 'assistant' : 'user', content: `m${i}` }));
  const body = chatBody({ model: 'auto', system: 'NOTES' }, history, 'next?');
  assert.equal(body.stream, false);
  assert.deepEqual(body.messages[0], { role: 'system', content: 'NOTES' });
  assert.deepEqual(body.messages.slice(1).map((m) => m.content), ['m4', 'm5', 'm6', 'm7', 'm8', 'm9', 'next?']);
});

test('client: errors are things a person can act on', () => {
  assert.match(explain(401, {}), /Sign in again/);
  assert.match(explain(402, {}), /balance is empty/);
  assert.equal(explain(429, { error: { message: 'rate limit: too many chats this hour' } }), 'rate limit: too many chats this hour');
  assert.match(explain(0, {}), /could not be reached/);
  assert.equal(explain(400, { error_description: 'bad redirect' }), 'bad redirect');
});

const okFetch = () => async () => ({ ok: false, status: 503, json: async () => ({}), text: async () => '' });

test('a built site has the Advisor page, its data files, the nav link and a sitemap entry', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-advisor-'));
  await buildSite({ name: 'comp.os', tagline: 'Operating systems talk.', plugins: ['form', 'faq', 'advisor'] }, out, { footers: false, images: false, fetchImpl: okFetch() });
  const page = await readFile(join(out, 'advisor', 'index.html'), 'utf8');
  assert.match(page, /<h1>Ask the comp\.os advisor<\/h1>/);
  assert.match(page, /<site-advisor><script type="application\/json">\{"site":"comp\.os"/);
  assert.match(page, /<script type="module" src="\.\.\/assets\/advisor\.js\?v=[0-9a-f]+"><\/script>/);
  assert.match(page, /<link rel="canonical" href="https:\/\/comp\.os\.pit\.world\/advisor\/">/);
  assert.match(page, /href="https:\/\/comp\.os\.pit\.world\/advisor\/dataset\.jsonl"/);
  assert.match(page, /c0mpute train lora --base Qwen\/Qwen2\.5-0\.5B-Instruct --dataset dataset\.jsonl --name comp-os-advisor/);
  assert.match(page, /<h2 id="advisor-sell">Use it, publish it, rent it out<\/h2>/);
  assert.match(page, /c0mpute hosting publish adapter --name comp-os-advisor/);
  assert.match(page, /c0mpute infernet text serve/);
  assert.match(page, /<waitlist-form /, 'the waitlist form rides along');
  await access(join(out, 'assets', 'advisor.js'));
  const ctx = JSON.parse(await readFile(join(out, 'advisor', 'context.json'), 'utf8'));
  assert.equal(ctx.site, 'comp.os');
  assert.ok(ctx.documents.length >= 3);
  assert.equal(ctx.train.base, 'Qwen/Qwen2.5-0.5B-Instruct');
  assert.match(await readFile(join(out, 'advisor', 'prompt.txt'), 'utf8'), /^You are the comp\.os advisor/);
  const rows = (await readFile(join(out, 'advisor', 'dataset.jsonl'), 'utf8')).trimEnd().split('\n');
  assert.equal(rows.length, ctx.documents.length);
  const home = await readFile(join(out, 'index.html'), 'utf8');
  assert.match(home, /<a href="advisor\/">Advisor<\/a>/);
  assert.match(home, /Ask the advisor/);
  assert.match(await readFile(join(out, 'sitemap.xml'), 'utf8'), /<loc>https:\/\/comp\.os\.pit\.world\/advisor\/<\/loc>/);
});

test('with the plugin off there is no page and no link', async () => {
  const out = await mkdtemp(join(tmpdir(), 'wl-advisor-off-'));
  await buildSite({ name: 'comp.os', tagline: 'Operating systems talk.', plugins: ['form', 'faq'] }, out, { footers: false, images: false, fetchImpl: okFetch() });
  await assert.rejects(access(join(out, 'advisor', 'index.html')));
  assert.ok(!(await readFile(join(out, 'index.html'), 'utf8')).includes('advisor/'));
});
