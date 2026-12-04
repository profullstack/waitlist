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
import { deflateRawSync } from 'node:zlib';
import { esc, headTags, clip } from './seo.js';

export const BUILDER_PATH = 'builder/';
export const FEATURE_AGENT = 'https://feature.agent.pit.world';
export const DBML_DB = 'https://dbml.db.pit.world';
export const C0MPUTE = 'https://c0mpute.com';
/** pit-forge's public JSON (pit.world proxies it): published features, repos, open data. */
export const FORGE_API = 'https://pit.world/api/forge';

/** git.<name> and db.<name>: the name's free git host and open database (pit-forge). */
export function forgeHosts(s) {
  const name = String(s.name ?? '').toLowerCase();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(name)) return null;
  return { git: `https://git.${name}.pit.world/`, db: `https://db.${name}.pit.world/` };
}

/** What <site-builder> (src/builder-client.js) needs, baked into the page. */
export function builderClientConfig(s) {
  const f = forgeHosts(s);
  return { site: s.host, name: s.name, url: s.url, fa: FEATURE_AGENT, forge: FORGE_API, git: f?.git ?? null };
}
/** dbml.db refuses to share a project whose encoded form is longer than this. */
export const DBML_SHARE_MAX = 15000;
const DBML_MAX_CHARS = 60_000;

/**
 * A starting schema for a name with none of its own: members who post and
 * comment. It is a starting point to edit, not a claim about the product.
 * Valid DBML, 100 on dbml.db's review (indexes on every foreign key).
 */
export function starterDbml(s) {
  const slug = repoSlug(s.name);
  return `Project ${slug.replace(/-/g, '_')} {
  database_type: 'PostgreSQL'
  Note: 'Starting schema for ${String(s.title).replace(/[\\']/g, '')}. Edit it in dbml.db, then create the database with: c0mpute db create ${slug}'
}

Table members {
  id uuid [pk]
  handle text [not null, unique]
  email text [not null, unique]
  created_at timestamptz [not null, default: \`now()\`]
}

Table posts {
  id uuid [pk]
  member_id uuid [not null, ref: > members.id]
  title text [not null]
  body text [not null]
  created_at timestamptz [not null, default: \`now()\`]

  indexes {
    member_id
    created_at
  }
}

Table comments {
  id uuid [pk]
  post_id uuid [not null, ref: > posts.id]
  member_id uuid [not null, ref: > members.id]
  body text [not null]
  created_at timestamptz [not null, default: \`now()\`]

  indexes {
    post_id
    member_id
  }
}
`;
}

/** The site's schema: `builder.dbml` from sites.json when given, else the starter. */
export function builderSchema(s) {
  const own = typeof s.builder?.dbml === 'string' ? s.builder.dbml.trim() : '';
  return own ? `${own.slice(0, DBML_MAX_CHARS)}\n` : starterDbml(s);
}

/**
 * A link that opens a schema in the dbml.db editor: the project (one file)
 * deflated and base64url-encoded into ?code=, the format the editor's own
 * Share button writes. Null when the schema is too big for a link; the page
 * then links the editor and the raw file instead.
 */
export function dbmlEditorUrl(dbml) {
  const code = deflateRawSync(Buffer.from(JSON.stringify({ files: { '/main.dbml': dbml }, folders: [] }))).toString('base64url');
  return code.length > DBML_SHARE_MAX ? null : `${DBML_DB}/playground/?code=${code}`;
}

/** A repo name c0mpute git accepts: 1-59 of a-z, 0-9 and '-'. */
export function repoSlug(name) {
  return String(name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 59) || 'site';
}

/**
 * `builder` in sites.json:
 *   "builder": { "repo": "c0mpute://<64 hex owner key>/<repo>", "dbml": "Table ... { }", "schema": "https://..." }
 * All optional. `dbml` is the schema itself (the site publishes it as builder/schema.dbml
 * and links it open in dbml.db); `schema` overrides that link with one of your own. Without `repo` the page shows how to start one; a value that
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
    dbml: typeof r.dbml === 'string' && r.dbml.trim() ? r.dbml : null,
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
  const forge = forgeHosts(s);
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
      ${forge ? `<p><a class="button" href="${esc(forge.git)}" rel="noopener">${esc(s.name)} on git</a> Free git for ${esc(s.title)}'s open-source and public-domain projects: browse, clone, and (for the name's holder) add repos.</p>` : ''}
    </section>
    <section class="card stack" aria-labelledby="build-data"><h2 id="build-data">2. Data</h2>
      <p>${b.dbml ? `The ${esc(s.title)} schema` : `A starting schema for ${esc(s.title)}`} is a plain <a href="${esc(m.url)}schema.dbml">schema.dbml</a> file on this site. Open it in dbml.db to edit, review and diagram it, then turn it into a live Postgres on the network.</p>
      <p><a class="button" href="${esc(b.schema || dbmlEditorUrl(builderSchema(s)) || `${DBML_DB}/playground/`)}" rel="noopener">Open the schema in dbml.db</a></p>
      ${pre(cmd.data)}
      <p class="muted">For agents: dbml.db speaks MCP at <code>${DBML_DB}/mcp</code>.</p>
      ${forge ? `<p><a class="button" href="${esc(forge.db)}" rel="noopener">${esc(s.name)} open data</a> The site's database: what its admin publishes, as a table, JSON or CSV.</p>` : ''}
    </section>
    <section class="card stack" aria-labelledby="build-features"><h2 id="build-features">3. Features</h2>
      <p><a href="${FEATURE_AGENT}/?ref=${ref}" rel="noopener">feature.agent</a> builds a feature for ${esc(s.title)} from a description. Describe it here; share what it builds, and the site's admin can publish it.</p>
      <site-builder><script type="application/json">${JSON.stringify(builderClientConfig(s)).replace(/</g, '\\u003c')}</script><div class="site-builder-live stack">
      <p><a class="button" href="${FEATURE_AGENT}/?ref=${ref}" rel="noopener">Try feature.agent</a></p>
      <p class="muted">30-day trial, no card. Then a few builds a day free, or Pro.</p></div></site-builder>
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
