// The `advisor` plugin: an Advisor page on every site that answers questions
// about that site's own topic, from what the build already holds (the pitch,
// the FAQ, the resources and the baked search results).
//
// Nothing here has a server or a key. The visitor signs in with their own
// c0mpute account (OAuth 2.1 + PKCE, which signs in through CoinPay) and the
// page calls c0mpute's chat API with the key that grant returns, billed to
// them. The same corpus is written as a JSONL dataset so anyone can train a
// LoRA adapter on it with `c0mpute train lora`.
//
// Files written under advisor/: index.html, context.json, prompt.txt, dataset.jsonl.
import { esc, headTags, clip } from './seo.js';

export const C0MPUTE = 'https://c0mpute.com';
/** Where a site published with `c0mpute hosting publish` is served. */
export const GATEWAY = 'https://gateway.c0mpute.com';
/** Small on purpose: workers train LoRA in fp32, on CPU as often as GPU. */
export const TRAIN_BASE = 'Qwen/Qwen2.5-0.5B-Instruct';
export const ADVISOR_PATH = 'advisor/';

const MAX_CONTEXT_CHARS = 14_000;
const PER_TAB = 6;

const clean = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/**
 * Everything the site knows, as documents: { kind, title, text, url? }.
 * `search` and `resources` are what runPlugins fetched (either may be null).
 */
export function advisorCorpus(s, { search = null, resources = null } = {}) {
  const docs = [];
  const about = [s.tagline, s.summary, s.about].map(clean).filter(Boolean).join(' ');
  if (about) docs.push({ kind: 'site', title: s.title, text: about, url: s.url });
  if (s.points?.length) docs.push({ kind: 'site', title: `What is coming on ${s.title}`, text: s.points.map(clean).filter(Boolean).join('; '), url: s.url });
  for (const f of s.faq ?? []) {
    const q = clean(f.q);
    const a = clean(f.a);
    if (q && a) docs.push({ kind: 'faq', title: q, text: a, url: s.url });
  }
  const seen = new Set();
  const add = (kind, r) => {
    const url = clean(r?.url);
    const title = clean(r?.title);
    if (!url || !title || seen.has(url)) return;
    seen.add(url);
    docs.push({ kind, title, text: clean(r.summary) || title, url });
  };
  for (const r of resources?.results ?? []) add('resource', r);
  for (const t of search?.live ?? []) {
    // Image and video tabs are thumbnails with thin titles: no use to a text model.
    if (t.id === 'images' || t.id === 'videos') continue;
    for (const r of (search.tabs?.[t.id]?.results ?? []).slice(0, PER_TAB)) add(t.id, r);
  }
  return docs;
}

/** The corpus as numbered text for the prompt, cut at whole documents to fit a small model. */
export function advisorContext(corpus, maxChars = MAX_CONTEXT_CHARS) {
  const out = [];
  let used = 0;
  for (const [i, d] of corpus.entries()) {
    const line = `[${i + 1}] ${d.title}\n${clip(d.text, 600)}${d.url ? `\nSource: ${d.url}` : ''}`;
    if (used + line.length > maxChars) break;
    out.push(line);
    used += line.length + 2;
  }
  return out.join('\n\n');
}

export function advisorSystem(s) {
  return `You are the ${s.title} advisor, on ${s.host}. ${clean(s.tagline)}
Answer questions about this site's topic from the numbered notes below, and say which note a fact came from by its number. The notes are the site's own FAQ and a daily snapshot of web results about the topic.
- Lead with the answer in one or two sentences, then the detail.
- If the notes do not cover the question, say so plainly and answer from general knowledge, marked as such. Never invent a source.
- ${s.title} itself has not opened yet: for anything about the product, the notes are all that is known.
- Keep it under about 200 words unless asked for more.`;
}

/**
 * The corpus as a `c0mpute train lora` dataset: one {"title","text"} per line.
 * FAQ entries keep their question and answer together so the adapter learns the pair.
 */
export function advisorDataset(s, corpus) {
  return corpus
    .map((d) => {
      const text = d.kind === 'faq' ? `Question: ${d.title}\nAnswer: ${d.text}` : `${d.text}${d.url && d.kind !== 'site' ? `\nSource: ${d.url}` : ''}`;
      return JSON.stringify({ title: d.kind === 'faq' ? `${s.title} FAQ` : d.title, text });
    })
    .join('\n') + (corpus.length ? '\n' : '');
}

/** What the <site-advisor> element needs, baked into the page. */
export function advisorConfig(s, corpus) {
  return {
    site: s.title,
    host: s.host,
    api: C0MPUTE,
    clientId: s.advisor?.clientId || null,
    model: s.advisor?.model || 'auto',
    system: `${advisorSystem(s)}\n\nNotes:\n\n${advisorContext(corpus)}`,
    examples: (s.faq ?? []).map((f) => clean(f.q)).filter(Boolean).slice(0, 3),
  };
}

const slug = (name) => clean(name).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'site';

/** The shell commands shown on the page: train an adapter, and ask from the CLI. */
export function advisorCommands(s) {
  const base = `${s.url}${ADVISOR_PATH}`;
  return {
    train: [
      'c0mpute login',
      `curl -sO ${base}dataset.jsonl`,
      `c0mpute train lora --base ${TRAIN_BASE} --dataset dataset.jsonl --name ${slug(s.name)}-advisor`,
    ],
    ask: [`c0mpute chat --system "$(curl -s ${base}prompt.txt)" "What is ${s.title}?"`],
    // What to do with the adapter `train` leaves in ./adapter.
    use: [`c0mpute infernet text chat --adapter adapter "What is ${s.title}?"`],
    publish: [`c0mpute hosting publish adapter --name ${slug(s.name)}-advisor`],
    fetch: [
      'mkdir adapter && cd adapter',
      `for f in adapter_config.json adapter_model.safetensors manifest.json; do curl -sO ${GATEWAY}/s/SITE_ID/$f; done`,
      `cd .. && c0mpute infernet text chat --adapter adapter "What is ${s.title}?"`,
    ],
    serve: [
      'npm i -g @infernetprotocol/cli',
      'infernet model runtime setup --peft --yes',
      'c0mpute node link',
      'c0mpute infernet text serve',
    ],
    hire: [`c0mpute infernet text chat --adapter adapter --worker YOUR_PEER_ID "What is ${s.title}?"`],
  };
}

export function advisorMeta(s, corpus) {
  const url = `${s.url}${ADVISOR_PATH}`;
  return {
    url,
    seoTitle: clip(`Ask the ${s.title} advisor`, 60),
    description: clip(`Ask anything about ${s.title} and its topic. Answers come from this site's FAQ and ${corpus.length} notes it keeps, on open models on the c0mpute network.`, 158),
    h1: `Ask the ${s.title} advisor`,
  };
}

/** The home page card that links to the Advisor page. */
export function advisorCardHtml(s, corpus) {
  return `<section class="card stack" aria-labelledby="advisor-card"><h2 id="advisor-card">Ask the advisor</h2>
      <p>Questions about ${esc(s.title)} and its topic, answered from the ${corpus.length} notes this site keeps.</p>
      <p><a class="button" href="${ADVISOR_PATH}">Ask a question</a></p></section>`;
}

/**
 * The Advisor page. `chrome({ head, body, spec })` renders the shared shell.
 * Everything useful is in the HTML (what it knows, how to ask from a CLI, how
 * to train): the element only adds sign-in and the question box.
 */
export function advisorPageHtml(s, corpus, { chrome, rebase }) {
  const m = advisorMeta(s, corpus);
  const ps = { ...s, url: m.url, seoTitle: m.seoTitle, description: m.description };
  const cfg = JSON.stringify(advisorConfig(s, corpus)).replace(/</g, '\\u003c');
  const cmd = advisorCommands(s);
  const base = esc(m.url);
  const known = corpus
    .filter((d) => d.kind !== 'site')
    .slice(0, 24)
    .map((d) => `<li>${d.url && d.kind !== 'faq' ? `<a href="${esc(d.url)}" rel="noopener nofollow">${esc(d.title)}</a>` : esc(d.title)} <small class="muted">${esc(d.kind)}</small></li>`)
    .join('');
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="../">← ${esc(s.title)}</a> <span class="badge">Advisor</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">Ask about ${esc(s.title)} and its topic. Answers come from this site's FAQ and a daily snapshot of ${corpus.length} notes, on open models on the <a href="${C0MPUTE}">c0mpute</a> network.</p>
  </header>
  <section class="card stack" aria-labelledby="advisor-ask"><h2 id="advisor-ask">Ask a question</h2>
    <site-advisor><script type="application/json">${cfg}</script>
      <p class="muted">Asking needs JavaScript and a c0mpute account. Without them, the commands below do the same from a terminal.</p>
    </site-advisor>
    <p class="muted">You sign in with your own c0mpute account (through CoinPay or a passkey). Each answer is charged to your compute balance, or runs on the free tier when it is empty. This site has no server and never sees your key.</p>
  </section>
  <section class="stack advisor-section" aria-labelledby="advisor-cli"><h2 id="advisor-cli">From a terminal</h2>
    <p>The same notes, with the <a href="${C0MPUTE}/docs">c0mpute CLI</a>:</p>
    <pre><code>${esc(cmd.ask.join('\n'))}</code></pre>
  </section>
  <section class="stack advisor-section" aria-labelledby="advisor-train"><h2 id="advisor-train">Train your own</h2>
    <p>The notes are also a training set (<a href="${base}dataset.jsonl">dataset.jsonl</a>, ${corpus.length} rows, rebuilt daily). This trains a small LoRA adapter on it with a c0mpute worker and downloads it to you:</p>
    <pre><code>${esc(cmd.train.join('\n'))}</code></pre>
    <p class="muted">The last command only checks the data and shows a preview. Add <code>--yes</code> to send it to a worker; training is paid from your c0mpute balance at the price the worker bids.</p>
  </section>
  <section class="stack advisor-section" aria-labelledby="advisor-sell"><h2 id="advisor-sell">Use it, publish it, rent it out</h2>
    <p>Training leaves the adapter in <code>adapter/</code>. Ask it a question: a worker on the network loads it and answers, and you pay that worker's bid (up to $0.05 an answer unless you set <code>--max-price</code>).</p>
    <pre><code>${esc(cmd.use.join('\n'))}</code></pre>
    <p><strong>Let others use it.</strong> Publish the folder on c0mpute hosting. The network keeps three copies and prints a public address with a site id:</p>
    <pre><code>${esc(cmd.publish.join('\n'))}</code></pre>
    <p>Anyone with that site id can download the adapter and ask it, on any worker (put the id in place of <code>SITE_ID</code>):</p>
    <pre><code>${esc(cmd.fetch.join('\n'))}</code></pre>
    <p><strong>Rent it out on your node.</strong> Turn your machine into a worker that trains and answers with adapters, yours included. Each job's bid is charged to the buyer's c0mpute balance and paid to your node, less the 5% house fee:</p>
    <pre><code>${esc(cmd.serve.join('\n'))}</code></pre>
    <p>The last command prints your peer id. Share it with the site id, and a buyer sends their questions to your node only (anyone else running the same four commands can serve the adapter too, and is paid the same way):</p>
    <pre><code>${esc(cmd.hire.join('\n'))}</code></pre>
    <p class="muted">A job is paid when the buyer's machine is linked to a c0mpute account (<code>c0mpute node link</code>); a worker bids the buyer's cap. A published adapter is public: anyone can download it and serve it. There is no private, paid listing for a single adapter yet.</p>
  </section>
  ${known ? `<section class="stack advisor-section" aria-labelledby="advisor-knows"><h2 id="advisor-knows">What it knows</h2><ul class="waitlist-points">${known}</ul>
    <p class="muted">Machine-readable: <a href="${base}context.json">context.json</a> · <a href="${base}prompt.txt">prompt.txt</a></p></section>` : ''}`;
  const head = headTags(ps);
  return { html: rebase(chrome({ head, body, spec: ps }), '../'), path: 'advisor', meta: m };
}

/** context.json: the prompt and the documents, for agents and the CLI. */
export function advisorContextJson(s, corpus) {
  const cfg = advisorConfig(s, corpus);
  return JSON.stringify({ site: s.title, host: s.host, updated: s.updated, model: cfg.model, system: cfg.system, documents: corpus, dataset: `${s.url}${ADVISOR_PATH}dataset.jsonl`, train: { base: TRAIN_BASE, commands: advisorCommands(s).train, use: advisorCommands(s).use, publish: advisorCommands(s).publish, serve: advisorCommands(s).serve } }, null, 2) + '\n';
}
