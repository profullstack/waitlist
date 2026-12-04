// <site-advisor>: the question box on a site's Advisor page.
//
// The page is static, so the visitor brings the account: "Sign in with
// c0mpute" runs OAuth 2.1 + PKCE against c0mpute.com (scope `inference`),
// which signs them in through CoinPay or a passkey. The key that comes back
// stays in this tab's sessionStorage and is sent only to c0mpute.
//
// The page registers itself as a public OAuth client the first time someone
// signs in (c0mpute's open registration endpoint), unless the build baked a
// client id into the config. Config is the JSON script inside the element
// (src/advisor.js advisorConfig).

const SCOPE = 'inference';
const b64url = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function randomToken(bytes = 32) {
  return b64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** PKCE S256: the challenge for a verifier. */
export async function pkceChallenge(verifier) {
  return b64url(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)));
}

/** The page's own address without query or hash: the redirect URI. */
export function redirectUri(href) {
  const u = new URL(href);
  return `${u.origin}${u.pathname}`;
}

export function authorizeUrl({ api, clientId, redirect, challenge, state }) {
  const q = new URLSearchParams({ response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: 'S256', scope: SCOPE, state });
  return `${api}/oauth/authorize?${q}`;
}

/** The chat request: the site's notes as the system message, then the conversation so far. */
export function chatBody(cfg, history, question) {
  return {
    model: cfg.model || 'auto',
    stream: false,
    messages: [{ role: 'system', content: cfg.system }, ...history.slice(-6), { role: 'user', content: question }],
  };
}

/** A message a person can act on, from whatever c0mpute (or the network) said. */
export function explain(status, body) {
  const msg = body?.error?.message || body?.error_description || (typeof body?.error === 'string' ? body.error : '');
  if (status === 401) return 'Your c0mpute sign-in is no longer valid. Sign in again.';
  if (status === 402) return msg || 'Your c0mpute balance is empty. Top it up at c0mpute.com/checkout.';
  if (status === 429) return msg || 'Too many questions for now. Try again in a few minutes.';
  if (status === 0) return 'c0mpute could not be reached from this page. Try again, or ask from a terminal with the command below.';
  return msg || `c0mpute answered ${status}. Try again in a minute.`;
}

const store = (kind) => {
  try {
    return kind === 'local' ? localStorage : sessionStorage;
  } catch {
    return null;
  }
};

async function call(url, init) {
  try {
    const res = await fetch(url, init);
    const body = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, body };
  } catch {
    // A network failure and a refused cross-origin call look the same from here.
    return { ok: false, status: 0, body: {} };
  }
}

const h = (tag, props = {}, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') n.className = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== false && v != null) n.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids) n.append(k);
  return n;
};

if (typeof HTMLElement !== 'undefined') {
  class SiteAdvisor extends HTMLElement {
    #cfg = null;
    #key = null;
    #who = null;
    #history = [];
    #busy = false;
    #error = '';
    #log = [];

    async connectedCallback() {
      if (this.#cfg) return;
      try {
        this.#cfg = JSON.parse(this.querySelector('script[type="application/json"]')?.textContent || 'null');
      } catch {
        this.#cfg = null;
      }
      if (!this.#cfg?.system) return; // leave the static fallback text in place
      this.#key = store('session')?.getItem(this.#k('key')) ?? null;
      this.#render();
      await this.#finishSignIn();
      if (this.#key) void this.#loadWho();
    }

    #k(name) {
      return `site-advisor:${this.#cfg.api}:${name}`;
    }

    async #clientId() {
      if (this.#cfg.clientId) return this.#cfg.clientId;
      const redirect = redirectUri(location.href);
      const cacheKey = this.#k(`client:${redirect}`);
      const cached = store('local')?.getItem(cacheKey);
      if (cached) return cached;
      const r = await call(`${this.#cfg.api}/api/oauth/register`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ client_name: `${this.#cfg.site} advisor (${location.host})`, redirect_uris: [redirect], token_endpoint_auth_method: 'none', grant_types: ['authorization_code'], response_types: ['code'] }),
      });
      if (!r.ok || !r.body.client_id) throw new Error(explain(r.status, r.body));
      store('local')?.setItem(cacheKey, r.body.client_id);
      return r.body.client_id;
    }

    async #signIn() {
      this.#error = '';
      this.#busy = true;
      this.#render();
      try {
        const clientId = await this.#clientId();
        const verifier = randomToken(48);
        const state = randomToken(16);
        const redirect = redirectUri(location.href);
        store('session')?.setItem(this.#k('pending'), JSON.stringify({ verifier, state, clientId, redirect }));
        location.assign(authorizeUrl({ api: this.#cfg.api, clientId, redirect, challenge: await pkceChallenge(verifier), state }));
      } catch (e) {
        this.#busy = false;
        this.#error = e.message;
        this.#render();
      }
    }

    /** Back from c0mpute with ?code&state: swap the code for a key, then clean the address bar. */
    async #finishSignIn() {
      const q = new URLSearchParams(location.search);
      if (!q.has('code') && !q.has('error')) return;
      const pending = JSON.parse(store('session')?.getItem(this.#k('pending')) || 'null');
      store('session')?.removeItem(this.#k('pending'));
      history.replaceState(null, '', redirectUri(location.href));
      if (q.has('error')) {
        this.#error = q.get('error') === 'access_denied' ? 'Sign-in was cancelled.' : `Sign-in failed: ${q.get('error_description') || q.get('error')}`;
      } else if (!pending || pending.state !== q.get('state')) {
        this.#error = 'Sign-in could not be completed in this tab. Start it again.';
      } else {
        const r = await call(`${this.#cfg.api}/api/oauth/token`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ grant_type: 'authorization_code', code: q.get('code'), code_verifier: pending.verifier, client_id: pending.clientId, redirect_uri: pending.redirect }),
        });
        if (r.ok && r.body.access_token) {
          this.#key = r.body.access_token;
          store('session')?.setItem(this.#k('key'), this.#key);
        } else this.#error = explain(r.status, r.body);
      }
      this.#render();
    }

    async #loadWho() {
      const r = await call(`${this.#cfg.api}/api/v1/me`, { headers: { authorization: `Bearer ${this.#key}` } });
      if (r.status === 401) return this.#signOut('Your c0mpute sign-in is no longer valid. Sign in again.');
      if (r.ok) {
        this.#who = { name: r.body.name || 'your c0mpute account', balance: r.body.balance?.spendable_usd ?? null };
        this.#render();
      }
    }

    #signOut(message = '') {
      const key = this.#key;
      this.#key = null;
      this.#who = null;
      this.#history = [];
      store('session')?.removeItem(this.#k('key'));
      if (key && !message) void call(`${this.#cfg.api}/api/oauth/revoke`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: key }) });
      this.#error = message;
      this.#render();
    }

    async #ask(question) {
      const q = question.trim();
      if (!q || this.#busy) return;
      this.#busy = true;
      this.#error = '';
      this.#log.push({ role: 'user', text: q });
      this.#render();
      const r = await call(`${this.#cfg.api}/v1/chat/completions`, {
        method: 'POST',
        headers: { authorization: `Bearer ${this.#key}`, 'content-type': 'application/json' },
        body: JSON.stringify(chatBody(this.#cfg, this.#history, q)),
      });
      this.#busy = false;
      const answer = r.body?.choices?.[0]?.message?.content;
      if (r.ok && answer) {
        this.#history.push({ role: 'user', content: q }, { role: 'assistant', content: answer });
        this.#log.push({ role: 'assistant', text: answer, model: r.body.model });
      } else if (r.status === 401) {
        this.#log.pop();
        return this.#signOut('Your c0mpute sign-in is no longer valid. Sign in again.');
      } else {
        this.#log.pop();
        this.#error = r.ok ? 'The model returned no answer. Try rephrasing.' : explain(r.status, r.body);
      }
      this.#render();
      this.querySelector('input[name="q"]')?.focus();
    }

    #render() {
      const cfg = this.#cfg;
      const out = [];
      if (this.#log.length) {
        out.push(h('div', { class: 'advisor-log stack', 'aria-live': 'polite' }, ...this.#log.map((m) => h('div', { class: `advisor-turn advisor-${m.role}` }, h('p', { class: 'advisor-who muted' }, m.role === 'user' ? 'You' : `${cfg.site} advisor${m.model ? ` · ${m.model}` : ''}`), h('div', { class: 'advisor-text' }, m.text)))));
      }
      if (this.#error) out.push(h('p', { class: 'advisor-error', role: 'alert' }, this.#error));
      if (!this.#key) {
        out.push(h('p', {}, h('button', { type: 'button', disabled: this.#busy, onclick: () => void this.#signIn() }, this.#busy ? 'Opening c0mpute…' : 'Sign in with c0mpute to ask')));
      } else {
        const input = h('input', { name: 'q', type: 'text', required: true, maxlength: '1000', autocomplete: 'off', placeholder: cfg.examples?.[0] || `Ask about ${cfg.site}`, 'aria-label': 'Your question', disabled: this.#busy });
        out.push(
          h('form', { class: 'stack', onsubmit: (e) => { e.preventDefault(); void this.#ask(input.value); } }, h('div', { class: 'field-group' }, input, h('button', { type: 'submit', disabled: this.#busy }, this.#busy ? 'Thinking…' : 'Ask'))),
        );
        if (cfg.examples?.length && !this.#log.length) {
          out.push(h('p', { class: 'advisor-examples' }, ...cfg.examples.map((ex) => h('button', { type: 'button', class: 'advisor-example', disabled: this.#busy, onclick: () => void this.#ask(ex) }, ex))));
        }
        out.push(
          h('p', { class: 'muted' }, this.#who ? `Signed in as ${this.#who.name}${this.#who.balance != null ? `, balance $${Number(this.#who.balance).toFixed(2)}` : ''}. ` : 'Signed in. ', h('button', { type: 'button', class: 'advisor-link', onclick: () => this.#signOut() }, 'Sign out')),
        );
      }
      this.replaceChildren(...out);
    }
  }
  if (!customElements.get('site-advisor')) customElements.define('site-advisor', SiteAdvisor);
}
