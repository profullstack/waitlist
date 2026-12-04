// The `builder` plugin: a Build page on every site, so the people waiting for
// a name can help build it instead of only waiting.
//
// It is a hub over things that already run on the network, each with the
// exact command or link to start:
//   code      c0mpute git (repos the network keeps; public ones are free to clone)
//   data      dbml.db for the schema, `c0mpute db` for a live Postgres
//   features  feature.agent, which builds features for a site from the browser
//   ideas     the name's own board, when it is live
//
// Sign-in is the visitor's own c0mpute account (CoinPay or a passkey), in the
// CLI (`c0mpute login`) and on the Advisor page. This page has no server.
import { esc, headTags, clip } from './seo.js';

export const BUILDER_PATH = 'builder/';
export const FEATURE_AGENT = 'https://feature.agent.pit.world';
export const DBML_DB = 'https://dbml.db.pit.world';
export const C0MPUTE = 'https://c0mpute.com';

/** A repo name c0mpute git accepts: 1-59 of a-z, 0-9 and '-'. */
export function repoSlug(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 59) || 'site';
}

/**
 * `builder` in sites.json:
 *   "builder": { "repo": "c0mpute://<64 hex owner key>/<repo>", "schema": "https://dbml.db.pit.world/..." }
 * Both optional. Without `repo` the page shows how to start one; a value that
 * is not a c0mpute repo URL is ignored rather than printed into a command.
 */
export function builderConfig(raw, name) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const m = /^c0mpute:\/\/([0-9a-f]{64})\/([a-z0-9-]{1,59})$/.exec(String(r.repo ?? ''));
  let schema = null;
  try {
    const u = new URL(String(r.schema ?? ''));
    if (u.protocol === 'https:') schema = u.href;
  } catch {}
  return {
    slug: repoSlug(name),
    repo: m ? { url: m[0], owner: m[1], name: m[2], https: `https://gateway.c0mpute.com/git/${m[1]}/${m[2]}.git` } : null,
    schema,
  };
}

/** The shell commands the page prints. */
export function builderCommands(s) {
  const b = s.builder;
  return {
    install: ['curl -fsSL https://c0mpute.com/install.sh | sh', 'c0mpute login'],
    code: b.repo
      ? [`git clone ${b.repo.https}`, `# or, with the c0mpute helper:`, `c0mpute git clone ${b.repo.url}`]
      : ['c0mpute git install-helper', `mkdir ${b.slug} && cd ${b.slug} && git init`, `c0mpute git init ${b.slug} --public`, 'git push origin main', 'c0mpute git url   # the clone URL to share'],
    data: [`c0mpute db create ${b.slug}`],
  };
}

export function builderMeta(s) {
  return {
    url: `${s.url}${BUILDER_PATH}`,
    seoTitle: clip(`Build ${s.title} with us`, 60),
    description: clip(`${s.title} is being built in the open. Get the code, the schema and the tools to add a feature yourself, on the c0mpute network.`, 158),
    h1: `Build ${s.title} with us`,
  };
}

/** The home page card that links to the Build page. */
export function builderCardHtml(s) {
  return `<section class="card stack" aria-labelledby="builder-card"><h2 id="builder-card">Help build it</h2>
      <p>${esc(s.title)} is not open yet. The code, the schema and the tools to add a feature are.</p>
      <p><a class="button" href="${BUILDER_PATH}">Start building</a></p></section>`;
}

const pre = (lines) => `<pre><code>${esc(lines.join('\n'))}</code></pre>`;

/**
 * The Build page. `chrome({ head, body, spec })` renders the shared shell.
 * Plain HTML: every step is a link or a command, so it works with no script.
 */
export function builderPageHtml(s, { chrome, rebase }) {
  const m = builderMeta(s);
  const ps = { ...s, url: m.url, seoTitle: m.seoTitle, description: m.description };
  const b = s.builder;
  const cmd = builderCommands(s);
  const ref = encodeURIComponent(s.host);
  const body = `<header class="waitlist-hero stack" data-space="md">
    <p class="waitlist-kicker"><a href="../">← ${esc(s.title)}</a> <span class="badge">Build</span></p>
    <h1>${esc(m.h1)}</h1>
    <p class="waitlist-answer">${esc(s.title)} is not open yet, and it does not have to be built behind a door. Everything below runs on the <a href="${C0MPUTE}">c0mpute</a> network: take the code, shape the data, or add a feature from your browser.</p>
  </header>
  <div class="grid" data-columns="2">
    <section class="card stack" aria-labelledby="build-code"><h2 id="build-code">1. Code</h2>
      <p>${b.repo ? `The ${esc(s.title)} repo is public and kept by the network. Clone it:` : `There is no shared ${esc(s.title)} repo yet. Start one: public repos are kept by the network and free to clone.`}</p>
      ${pre(cmd.code)}
      <p class="muted">Repos are signed by your key and kept in three copies. Private repos are end-to-end encrypted.</p>
    </section>
    <section class="card stack" aria-labelledby="build-data"><h2 id="build-data">2. Data</h2>
      <p>Design the schema in DBML, review it, then turn it into a live Postgres on the network.</p>
      <p><a class="button" href="${esc(b.schema || DBML_DB)}" rel="noopener">${b.schema ? `Open the ${esc(s.title)} schema` : 'Open dbml.db'}</a></p>
      ${pre(cmd.data)}
    </section>
    <section class="card stack" aria-labelledby="build-features"><h2 id="build-features">3. Features</h2>
      <p><a href="${FEATURE_AGENT}/?ref=${ref}" rel="noopener">feature.agent</a> builds a feature for any site from a description and runs it in your browser. Use it to prototype what ${esc(s.title)} should do, on the sites you already use.</p>
      <p><a class="button" href="${FEATURE_AGENT}/?ref=${ref}" rel="noopener">Try feature.agent</a></p>
      <p class="muted">30-day trial, no card. Then a few builds a day free, or Pro.</p>
    </section>
    <section class="card stack" aria-labelledby="build-ideas"><h2 id="build-ideas">4. Ideas</h2>
      <p>Say what you want built, or pick up what someone else asked for.</p>
      <p>${s.community ? `<a class="button" href="${esc(s.community)}" rel="noopener">Open the ${esc(s.title)} board</a>` : `<a class="button" href="../">Join the discussion on the home page</a>`}${s.advisorLive ? ` <a href="../advisor/">Ask the advisor</a>` : ''}</p>
    </section>
  </div>
  <section class="stack builder-section" aria-labelledby="build-start"><h2 id="build-start">Set up once</h2>
    <p>One sign-in covers all of it: your c0mpute account, through CoinPay or a passkey.</p>
    ${pre(cmd.install)}
  </section>`;
  return { html: rebase(chrome({ head: headTags(ps), body, spec: ps }), '../'), path: 'builder', meta: m };
}
