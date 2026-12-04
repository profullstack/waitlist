// <site-builder>: build a feature for this site with feature.agent, right on the
// Build page, and list the features the site's admin published.
//
// feature.agent (https://feature.agent.pit.world) is keyless to start: the first
// build makes an anonymous account (30-day trial, no card) and its fa_ key stays in
// this browser's localStorage, sent only to feature.agent. A finished feature is
// shared with one click; the site's admin publishes the link on git.<name>, and it
// then shows here for everyone (from pit.world/api/forge, which pit-forge serves).
//
// Config is the JSON script inside the element (src/builder.js builderClientConfig).

const KEY = 'site-builder:fa-key';

async function call(url, init) {
  try {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
  } catch {
    return { ok: false, status: 0, body: {} };
  }
}

export function explain(status, body) {
  const msg = body?.error?.message || (typeof body?.error === 'string' ? body.error : '');
  if (status === 0) return 'feature.agent could not be reached from this page. Try again in a minute.';
  if (status === 429) return msg || 'That is all the builds for today on this browser. Come back tomorrow, or go Pro on feature.agent.';
  return msg || `feature.agent answered ${status}. Try again.`;
}

const store = () => {
  try { return localStorage; } catch { return null; }
};

const h = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) if (k != null) n.append(k);
  return n;
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

if (typeof HTMLElement !== 'undefined') {
  class SiteBuilder extends HTMLElement {
    #cfg = null;
    #busy = false;
    #step = '';
    #error = '';
    #feature = null;
    #published = [];

    async connectedCallback() {
      if (this.#cfg) return;
      try { this.#cfg = JSON.parse(this.querySelector('script[type="application/json"]')?.textContent || 'null'); } catch { this.#cfg = null; }
      if (!this.#cfg?.fa) return; // keep the static links
      this.#render();
      const r = await call(`${this.#cfg.forge}/sites/${encodeURIComponent(this.#cfg.name)}`);
      if (r.ok && Array.isArray(r.body.features)) {
        this.#published = r.body.features;
        this.#render();
      }
    }

    async #key() {
      const s = store();
      const have = s?.getItem(KEY);
      if (have) return have;
      const r = await call(`${this.#cfg.fa}/api/v1/signup`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ label: `builder on ${this.#cfg.site}` }) });
      if (!r.ok || !r.body.key) throw new Error(explain(r.status, r.body));
      s?.setItem(KEY, r.body.key);
      return r.body.key;
    }

    async #build(prompt) {
      if (this.#busy || prompt.trim().length < 4) return;
      this.#busy = true;
      this.#error = '';
      this.#feature = null;
      this.#step = 'Starting';
      this.#render();
      try {
        const key = await this.#key();
        const auth = { authorization: `Bearer ${key}`, 'content-type': 'application/json' };
        const start = await call(`${this.#cfg.fa}/api/v1/features/build`, { method: 'POST', headers: auth, body: JSON.stringify({ url: this.#cfg.url, prompt }) });
        if (start.status === 401) store()?.removeItem(KEY);
        if (!start.ok || !start.body.job) throw new Error(explain(start.status, start.body));
        for (let i = 0; i < 90; i++) {
          await sleep(2000);
          const j = await call(`${this.#cfg.fa}/api/v1/jobs/${start.body.job}`, { headers: auth });
          if (!j.ok) continue;
          this.#step = j.body.step || this.#step;
          this.#render();
          if (j.body.state === 'failed') throw new Error(j.body.error || 'the build failed; try again');
          if (j.body.state === 'done' || j.body.result?.feature) {
            this.#feature = j.body.result?.feature ?? null;
            break;
          }
        }
        if (!this.#feature) throw new Error('the build is taking long; it will be in your feature.agent account');
      } catch (e) {
        this.#error = e.message;
      } finally {
        this.#busy = false;
        this.#render();
      }
    }

    async #share() {
      const f = this.#feature;
      if (!f) return;
      const key = store()?.getItem(KEY);
      const r = await call(`${this.#cfg.fa}/api/v1/features/${f.id}/share`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{"on":true}' });
      if (r.ok) this.#feature = r.body;
      else this.#error = explain(r.status, r.body);
      this.#render();
    }

    #render() {
      const cfg = this.#cfg;
      const out = [];
      if (this.#published.length)
        out.push(h('div', { class: 'stack' }, h('h3', {}, `Features published on ${cfg.site}`), h('ul', {}, ...this.#published.map((f) => h('li', {}, h('a', { href: f.url, rel: 'noopener' }, f.title || f.slug), f.summary ? ` — ${f.summary}` : '')))));
      const ta = h('textarea', { rows: '3', placeholder: `Describe a feature for ${cfg.site}, e.g. "a dark mode toggle" or "a button that copies the page link"`, 'aria-label': 'Feature description', disabled: this.#busy });
      out.push(
        h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); void this.#build(ta.value); } }, ta,
          h('p', {}, h('button', { type: 'submit', class: 'button', disabled: this.#busy }, this.#busy ? `${this.#step}…` : 'Build it with feature.agent'))),
      );
      if (this.#error) out.push(h('p', { class: 'advisor-error', role: 'alert' }, this.#error));
      const f = this.#feature;
      if (f) {
        out.push(h('div', { class: 'card stack' }, h('h3', {}, f.name || 'Your feature'), f.summary ? h('p', {}, f.summary) : null,
          h('details', {}, h('summary', {}, 'The code'), h('pre', {}, h('code', {}, `${f.css ? `/* CSS */\n${f.css}\n\n` : ''}${f.js || ''}`))),
          f.share_url
            ? h('p', {}, 'Shared: ', h('a', { href: f.share_url, rel: 'noopener' }, f.share_url), `. Install it with the feature.agent extension, or send the link to the ${cfg.site} admin to publish it on `, h('a', { href: cfg.git }, cfg.git.replace(/^https:\/\//, '').replace(/\/$/, '')), '.')
            : h('p', {}, h('button', { type: 'button', class: 'button', onclick: () => void this.#share() }, 'Share it'), ' to install it with the feature.agent extension or propose it for the site.')));
      }
      out.push(h('p', { class: 'muted' }, 'No card, no sign-up: the first build makes a feature.agent trial key in this browser (30 days, then a few builds a day free).'));
      this.querySelector('.site-builder-live')?.replaceChildren(...out);
    }
  }
  if (!customElements.get('site-builder')) customElements.define('site-builder', SiteBuilder);
}
