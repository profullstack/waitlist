/**
 * @profullstack/waitlist: the browser side.
 *
 *   <waitlist-form dn="alt.atheism"></waitlist-form>
 *   <waitlist-stats dn="alt.atheism"></waitlist-stats>
 *   <script type="module">import '@profullstack/waitlist';</script>
 *
 * Signups go to the house waitlist API (moshcoding.com, double opt-in, one list per
 * domain, shown to the domain owner in the moshcoding dashboard). Point `api` at any
 * server that speaks the same two routes:
 *   POST {api}/api/waitlist        {email, dn, ref?} -> {ok, pending, already} | {error}
 *   GET  {api}/api/waitlist/stats  ?dn=&days=        -> {total, verified, days:[{day,n}]}
 */

export const DEFAULT_API = 'https://moshcoding.com';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Trimmed email when it looks valid, else null. */
export function cleanEmail(raw) {
  const e = String(raw ?? '').trim();
  return EMAIL_RE.test(e) && e.length <= 254 ? e : null;
}

/** ?ref=<code> from a URL, URL-safe and bounded, or null. */
export function refFrom(href) {
  try {
    const r = new URL(href).searchParams.get('ref') || '';
    return r.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) || null;
  } catch {
    return null;
  }
}

/** The first-party cookie that remembers a referral code (first touch, 30 days). */
export const REF_COOKIE = 'wl_ref';

/** A referral code from a cookie string, or null. */
export function refFromCookie(cookie) {
  const m = String(cookie ?? '').match(/(?:^|;\s*)wl_ref=([A-Za-z0-9]{6,16})(?:;|$)/);
  return m ? m[1].toLowerCase() : null;
}

/**
 * The referral code in force for this visit: a first-touch cookie wins; else
 * ?ref= on this URL, which is then remembered for 30 days. Null without either.
 */
export function captureRef(doc = globalThis.document, href = globalThis.location?.href) {
  const kept = refFromCookie(doc?.cookie);
  if (kept) return kept;
  const ref = href ? refFrom(href) : null;
  if (ref && doc && /^[A-Za-z0-9]{6,16}$/.test(ref)) {
    doc.cookie = `${REF_COOKIE}=${ref.toLowerCase()}; Max-Age=${30 * 86400}; Path=/; SameSite=Lax${String(href).startsWith('https:') ? '; Secure' : ''}`;
  }
  return ref;
}

/** The message to show for an API answer. */
export function messageFor(res, email) {
  if (res && res.ok) {
    if (res.pending) return { tone: 'success', text: `Almost there: we sent a confirmation link to ${email}.` };
    if (res.already) return { tone: 'success', text: `${email} is already on the list.` };
    return { tone: 'success', text: `You're on the list, ${email}.` };
  }
  return { tone: 'danger', text: (res && res.error) || 'Could not save that. Try again.' };
}

/** POST one signup. Resolves to the API body plus `status`; never throws on HTTP errors. */
/** The page's A/B context set by the head script (window.__wlab), or null. */
export function abContext() {
  const a = globalThis.__wlab;
  return a && a.experiment && a.unit ? { experiment: a.experiment, unit: a.unit } : null;
}

/**
 * Report that this visitor saw their arm (once per day per experiment), and adopt a
 * winner when the experiment has been stopped with one.
 */
export async function reportExposure({ api = DEFAULT_API, dn, fetchImpl = globalThis.fetch, storage = globalThis.localStorage } = {}) {
  const a = globalThis.__wlab;
  if (!a || a.winner) return null;
  try {
    const st = await fetchImpl(new URL(`/api/waitlist/ab?experiment=${encodeURIComponent(a.experiment)}`, api).href).then((r) => (r.ok ? r.json() : null));
    if (st && st.status === 'stopped' && st.winner) {
      storage?.setItem(`wl-winner:${a.experiment}`, st.winner);
      if (globalThis.document) document.documentElement.dataset.look = st.winner === 'themed' ? a.themed : st.winner;
      return { winner: st.winner };
    }
    const key = `wl-exposed:${a.experiment}:${new Date().toISOString().slice(0, 10)}`;
    if (storage?.getItem(key)) return { already: true };
    await fetchImpl(new URL('/api/waitlist/ab', api).href, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ experiment: a.experiment, unit: a.unit, dn }) });
    storage?.setItem(key, '1');
    return { exposed: a.arm };
  } catch {
    return null;
  }
}

/**
 * POST one signup. `site` is this page's origin (so the referral link points at the
 * host people reach, e.g. the pit.world relay) and `bump` the places one confirmed
 * referral is worth on this site. The answer carries `referral` when the API has it.
 */
export async function join({ email, dn, ref = null, api = DEFAULT_API, fetchImpl = globalThis.fetch, ab = abContext(), site = null, bump = null }) {
  const clean = cleanEmail(email);
  if (!clean) return { ok: false, status: 400, error: "That doesn't look like an email." };
  const payload = { email: clean, dn, ref };
  if (site) payload.site = site;
  if (bump !== null && bump !== undefined && bump !== '') payload.bump = Number(bump);
  if (ab) payload.ab = ab;
  try {
    const res = await fetchImpl(new URL('/api/waitlist', api).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await res.json().catch(() => ({}));
    return { ...body, ok: Boolean(res.ok && body.ok), status: res.status };
  } catch (err) {
    return { ok: false, status: 0, error: 'Could not reach the waitlist. Try again.' };
  }
}

/** A separate, unchecked opt-in to the daily games list. Pit.world sends a clean confirmation first. */
export async function subscribeDailyGames({ email, api = 'https://pit.world', fetchImpl = globalThis.fetch }) {
  const clean = cleanEmail(email);
  if (!clean) return { ok: false, error: "That doesn't look like an email." };
  try {
    const res = await fetchImpl(new URL('/api/subscribe', api).href, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: clean, site: 'games.pit.world' }),
    });
    const body = await res.json().catch(() => ({}));
    return { ...body, ok: Boolean(res.ok && body.ok), status: res.status };
  } catch {
    return { ok: false, status: 0, error: 'Could not reach the games email sign-up. Try again.' };
  }
}

/** GET the public, email-free counts for a domain. Null when unavailable. */
export async function stats({ dn, days = 30, api = DEFAULT_API, fetchImpl = globalThis.fetch }) {
  try {
    const u = new URL('/api/waitlist/stats', api);
    u.searchParams.set('dn', dn);
    u.searchParams.set('days', String(days));
    const res = await fetchImpl(u.href);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

const HTMLElementBase = globalThis.HTMLElement ?? class {};

/** <waitlist-form dn="name" [api] [button] [placeholder] [label]>: light DOM, styled by @profullstack/css. */
export class WaitlistForm extends HTMLElementBase {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    reportExposure({ api: this.getAttribute('api') || DEFAULT_API, dn: this.getAttribute('dn') || location.hostname });
    captureRef();
    const id = `wl-${Math.random().toString(36).slice(2, 8)}`;
    const gamesOptIn = this.hasAttribute('games-optin');
    this.innerHTML = `
      <form class="stack waitlist-form" novalidate>
        <label for="${id}">${esc(this.getAttribute('label') || 'Email')}</label>
        <div class="field-group">
          <input id="${id}" name="email" type="email" autocomplete="email" required
                 placeholder="${esc(this.getAttribute('placeholder') || 'you@example.com')}" aria-describedby="${id}-msg">
          <button type="submit">${esc(this.getAttribute('button') || 'Join the waitlist')}</button>
        </div>
        ${gamesOptIn ? `<label class="waitlist-games-optin"><input type="checkbox" name="daily-games-optin"> Send me one short daily game by email. Confirm separately, unsubscribe in one click.</label>` : ''}
        <p id="${id}-msg" class="alert" role="status" hidden></p>
      </form>`;
    const form = this.querySelector('form');
    const input = this.querySelector('input');
    const button = this.querySelector('button');
    const msg = this.querySelector('[role="status"]');
    const say = ({ tone, text }) => {
      msg.hidden = false;
      msg.dataset.tone = tone;
      msg.textContent = text;
      input.setAttribute('aria-invalid', tone === 'danger' ? 'true' : 'false');
    };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = cleanEmail(input.value);
      if (!email) return say({ tone: 'danger', text: "That doesn't look like an email." });
      const dailyGames = Boolean(this.querySelector('[name="daily-games-optin"]')?.checked);
      button.disabled = true;
      say({ tone: 'warning', text: 'Saving…' });
      const res = await join({
        email,
        dn: this.getAttribute('dn') || location.hostname,
        ref: captureRef(),
        api: this.getAttribute('api') || DEFAULT_API,
        site: location.origin,
        bump: this.getAttribute('bump'),
      });
      if (res.ok && dailyGames) {
        const gameMail = await subscribeDailyGames({ email, api: this.getAttribute('api-games') || 'https://pit.world' });
        say(gameMail.ok
          ? { tone: 'success', text: `You're on the waitlist. Confirm the email we sent to get one daily game.` }
          : { tone: 'warning', text: `You're on the waitlist, but the daily game sign-up did not go through. ${gameMail.error || 'Please try again.'}` });
      } else say(messageFor(res, email));
      button.disabled = false;
      if (res.ok) {
        form.reset();
        this.dispatchEvent(new CustomEvent('waitlist:joined', { bubbles: true, detail: { email, ...res } }));
      }
    });
  }
}

/**
 * <waitlist-stats dn="name" [api] [days]>: a KPI and a per-day bar chart drawn with
 * @profullstack/charts (window.pfcharts from charts.global.js, else the ESM bundle).
 * Refreshes after a signup on the same page.
 */
export class WaitlistStats extends HTMLElementBase {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    this.innerHTML = `<div class="stack waitlist-stats"><div data-kpi></div><div data-chart></div><p data-empty hidden></p></div>`;
    this.refresh();
    document.addEventListener('waitlist:joined', () => setTimeout(() => this.refresh(), 800));
  }

  async refresh() {
    const dn = this.getAttribute('dn') || location.hostname;
    const s = await stats({ dn, days: Number(this.getAttribute('days')) || 30, api: this.getAttribute('api') || DEFAULT_API });
    const kpi = this.querySelector('[data-kpi]');
    const chartEl = this.querySelector('[data-chart]');
    const empty = this.querySelector('[data-empty]');
    if (!s) {
      kpi.textContent = '';
      chartEl.hidden = true;
      empty.hidden = false;
      empty.textContent = 'The list is open. Be one of the first.';
      return;
    }
    const charts = await loadCharts();
    const series = s.days.map((d) => ({ day: d.day.slice(5), signups: d.n }));
    if (!charts) {
      kpi.textContent = `${s.total} on the waitlist`;
      return;
    }
    if (this._kpi) this._kpi.update({ value: s.total, trend: s.days.map((d) => d.n) });
    else this._kpi = charts(kpi).chart('stat', { value: s.total, trend: s.days.map((d) => d.n) }, { title: 'On the waitlist', table: false });
    if (s.total === 0) {
      empty.hidden = false;
      empty.textContent = 'Nobody yet. Be the first.';
      chartEl.hidden = true;
      return;
    }
    empty.hidden = true;
    chartEl.hidden = false;
    const opts = { title: `Signups, last ${s.days.length} days`, height: 180, format: 'd', legend: false };
    if (this._chart) this._chart.update(series, opts);
    else this._chart = charts(chartEl).chart('bar', series, opts);
  }
}

/** The charts `$` from charts.global.js (window.pfcharts) or the ESM bundle; null when neither loads. */
export function chartsFn(g) {
  if (typeof g === 'function') return g;
  if (g && typeof g.default === 'function') return g.default;
  if (g && typeof g.$ === 'function') return g.$;
  return null;
}

async function loadCharts() {
  const fromGlobal = chartsFn(globalThis.pfcharts);
  if (fromGlobal) return fromGlobal;
  try {
    return chartsFn(await import('@profullstack/charts/bundle'));
  } catch {
    return null;
  }
}

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

/**
 * Background effects for the louder looks: matrix rain on a canvas. Static (one
 * frame) under prefers-reduced-motion, so the look survives without the motion.
 */
export function startLookEffects(doc = globalThis.document) {
  if (!doc || !doc.documentElement) return;
  const look = doc.documentElement.dataset.look;
  if (look !== 'matrix' || doc.querySelector('canvas[data-look-fx]')) return;
  const c = doc.createElement('canvas');
  c.setAttribute('data-look-fx', '');
  c.setAttribute('aria-hidden', 'true');
  doc.body.prepend(c);
  const ctx = c.getContext('2d');
  if (!ctx) return;
  const glyphs = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ<>/$#*+=:;{}[]|';
  const size = 16;
  let drops = [];
  const resize = () => {
    c.width = innerWidth;
    c.height = innerHeight;
    drops = Array.from({ length: Math.ceil(c.width / size) }, () => Math.random() * -50);
  };
  resize();
  addEventListener('resize', resize);
  const frame = () => {
    ctx.fillStyle = 'rgba(0,0,0,0.08)';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.font = `${size}px monospace`;
    drops.forEach((y, i) => {
      ctx.fillStyle = Math.random() > 0.975 ? '#d7ffe0' : '#00ff41';
      ctx.fillText(glyphs[(Math.random() * glyphs.length) | 0], i * size, y * size);
      drops[i] = y * size > c.height && Math.random() > 0.975 ? 0 : y + 1;
    });
  };
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    for (let i = 0; i < 80; i++) frame();
    return;
  }
  setInterval(frame, 55);
}

/** Register the elements (runs on import in a browser). */
export function defineWaitlist() {
  if (!globalThis.customElements) return;
  if (!customElements.get('waitlist-form')) customElements.define('waitlist-form', WaitlistForm);
  if (!customElements.get('waitlist-stats')) customElements.define('waitlist-stats', WaitlistStats);
}

defineWaitlist();
if (globalThis.document) {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => startLookEffects());
  else startLookEffects();
}
