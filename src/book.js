/**
 * <book-a-call>: our booking widget for any static page.
 *
 *   <book-a-call handle="chovy"><a href="https://outreachgraph.com/calendar/chovy">Book a call</a></book-a-call>
 *   <script type="module" src="assets/book.js"></script>
 *
 * It is the guest side of an OutreachGraph booking page (outreachgraph.com/calendar/<handle>):
 * pick a time in your own time zone, give a name and an email, get a PairUX video call. The
 * booking lands in the host's OutreachGraph CRM. Whatever is inside the element is the
 * no-script fallback, and it comes back if the calendar cannot be reached.
 *
 * Talks to OutreachGraph's keyless public API (CORS open):
 *   GET  {api}/api/v1/public/calendar/{handle}                      -> {page}
 *   GET  {api}/api/v1/public/calendar/{handle}/slots?from=&days=    -> {slots:[{start,end}]}
 *   POST {api}/api/v1/public/calendar/{handle}/book {start,name,email,note,timezone} -> {booking}
 */

export const DEFAULT_BOOKING_API = 'https://outreachgraph.com';
export const DEFAULT_HANDLE = 'chovy';
const DAY_MS = 86_400_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** "YYYY-MM-DD" for an instant as seen in a zone. */
export function ymd(ms, zone) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(ms));
}

export function addDays(date, days) {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Slots grouped by the date the guest sees, in order: [[ 'YYYY-MM-DD', [slot...] ], ...]. */
export function groupByDay(slots, zone) {
  const days = new Map();
  for (const slot of slots) {
    const key = ymd(Date.parse(slot.start), zone);
    if (!days.has(key)) days.set(key, []);
    days.get(key).push(slot);
  }
  return [...days.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

export function guestZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

const fmt = (opts, zone) => new Intl.DateTimeFormat(undefined, { timeZone: zone, ...opts });

/** Small client for the public calendar API. */
export function bookingClient({ api = DEFAULT_BOOKING_API, handle = DEFAULT_HANDLE, fetchImpl = globalThis.fetch } = {}) {
  const base = `${api.replace(/\/$/, '')}/api/v1/public/calendar/${encodeURIComponent(handle)}`;
  const json = async (res) => ({ res, body: await res.json().catch(() => ({})) });
  return {
    async page() {
      const { res, body } = await json(await fetchImpl(base, { headers: { accept: 'application/json' } }));
      if (!res.ok || !body.page) throw new Error('booking page not found');
      return body.page;
    },
    async slots(from, days = 7) {
      const { res, body } = await json(await fetchImpl(`${base}/slots?from=${from}&days=${days}`, { headers: { accept: 'application/json' } }));
      if (!res.ok) throw new Error('could not load times');
      return Array.isArray(body.slots) ? body.slots : [];
    },
    async book({ start, name, email, note = '', timezone = guestZone() }) {
      const { res, body } = await json(
        await fetchImpl(`${base}/book`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ start, name, email, note, timezone }),
        }),
      );
      if (!res.ok || !body.booking) {
        const err = new Error(body.error?.message ?? body.message ?? 'That did not work. Try another time.');
        err.status = res.status;
        throw err;
      }
      return body.booking;
    },
  };
}

const HTMLElementBase = globalThis.HTMLElement ?? class {};

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'text') node.textContent = v;
    else if (k.startsWith('on')) node.addEventListener(k.slice(2), v);
    else node.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children.flat()) if (c != null && c !== false) node.append(c);
  return node;
}

/** <book-a-call [handle] [api] [heading]>: light DOM, styled by @profullstack/css. */
export class BookACall extends HTMLElementBase {
  connectedCallback() {
    if (this.dataset.ready) return;
    this.dataset.ready = '1';
    this.fallback = [...this.childNodes];
    this.zone = guestZone();
    this.client = bookingClient({ api: this.getAttribute('api') || DEFAULT_BOOKING_API, handle: this.getAttribute('handle') || DEFAULT_HANDLE });
    this.state = { page: null, from: null, days: null, day: null, chosen: null, booked: null, error: null, busy: false };
    this.start();
  }

  async start() {
    try {
      const page = await this.client.page();
      this.state.page = page;
      this.today = ymd(Date.now(), page.timezone);
      this.lastDay = ymd(Date.now() + page.maxDaysAhead * DAY_MS, page.timezone);
      await this.load(this.today);
    } catch {
      this.replaceChildren(...this.fallback); // the plain link still works
    }
  }

  async load(from) {
    this.state.from = from;
    this.state.days = null;
    this.state.chosen = null;
    this.render();
    try {
      // One day either side, so slots near midnight regroup into the guest's own day.
      const slots = await this.client.slots(addDays(from, -1), 9);
      const now = Date.now();
      this.state.days = groupByDay(slots.filter((s) => Date.parse(s.start) > now), this.zone);
      this.state.day = this.state.days[0]?.[0] ?? null;
    } catch {
      this.state.days = [];
      this.state.error = 'Could not load times. Try again in a moment.';
    }
    this.render();
  }

  async submit(form) {
    const data = new FormData(form);
    const name = String(data.get('name') ?? '').trim();
    const email = String(data.get('email') ?? '').trim();
    if (!name || !EMAIL_RE.test(email)) {
      this.state.error = 'Enter your name and a valid email.';
      return this.render();
    }
    this.state.busy = true;
    this.state.error = null;
    this.render();
    try {
      this.state.booked = await this.client.book({ start: this.state.chosen.start, name, email, note: String(data.get('note') ?? ''), timezone: this.zone });
      this.state.email = email;
    } catch (err) {
      this.state.error = err.message;
      if (err.status === 409) return this.load(this.state.from);
    } finally {
      this.state.busy = false;
    }
    this.render();
  }

  render() {
    const { page, days, day, chosen, booked, error, busy } = this.state;
    const zone = this.zone;
    const long = (iso) => fmt({ weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }, zone).format(new Date(iso));
    const head = el('div', { class: 'book-head' },
      el('strong', { text: `${page.title} with ${page.hostName || page.handle}` }),
      el('small', { class: 'muted', text: `${page.durationMinutes} minutes · PairUX video call · times in ${zone}` }));

    if (booked) {
      return this.replaceChildren(el('div', { class: 'book-call stack', 'data-state': 'booked' },
        el('p', { class: 'badge', text: 'Booked' }),
        el('h3', { text: long(booked.startsAt) }),
        el('p', { text: `${page.title} with ${page.hostName || page.handle}. A confirmation is on its way to ${this.state.email}.` }),
        el('div', { class: 'cluster' },
          el('a', { class: 'button', href: booked.meetingUrl, rel: 'noopener', text: 'Call link' }),
          el('a', { href: booked.icsUrl, rel: 'noopener', text: 'Add to calendar' }),
          el('a', { href: booked.manageUrl, rel: 'noopener', text: 'Reschedule or cancel' }))));
    }

    const status = error ? el('p', { class: 'alert', role: 'status', 'data-tone': 'error', text: error }) : null;

    if (chosen) {
      const form = el('form', { class: 'stack', novalidate: true, onsubmit: (e) => { e.preventDefault(); this.submit(form); } },
        el('p', {}, el('strong', { text: long(chosen.start) }), ' ', el('button', { type: 'button', class: 'link', onclick: () => { this.state.chosen = null; this.state.error = null; this.render(); }, text: 'change' })),
        el('label', { for: 'bk-name', text: 'Your name' }), el('input', { id: 'bk-name', name: 'name', autocomplete: 'name', required: true }),
        el('label', { for: 'bk-email', text: 'Email' }), el('input', { id: 'bk-email', name: 'email', type: 'email', autocomplete: 'email', required: true }),
        el('label', { for: 'bk-note', text: 'What do you want to talk about? (optional)' }), el('textarea', { id: 'bk-note', name: 'note', rows: 3, maxlength: 1000 }),
        status,
        el('button', { type: 'submit', disabled: busy, text: busy ? 'Booking…' : 'Book this time' }));
      return this.replaceChildren(el('div', { class: 'book-call stack' }, head, form));
    }

    const canBack = this.state.from > this.today;
    const canNext = addDays(this.state.from, 7) <= this.lastDay;
    const nav = el('div', { class: 'cluster book-nav' },
      el('button', { type: 'button', 'data-variant': 'ghost', disabled: !canBack, onclick: () => this.load(addDays(this.state.from, -7)), text: '← Earlier' }),
      el('button', { type: 'button', 'data-variant': 'ghost', disabled: !canNext, onclick: () => this.load(addDays(this.state.from, 7)), text: 'Later →' }));

    let body;
    if (days === null) body = el('p', { class: 'muted', role: 'status', text: 'Loading open times…' });
    else if (!days.length) body = el('p', { class: 'muted', text: 'No open times this week. Try later.' });
    else {
      const dayLabel = (key) => fmt({ weekday: 'short', month: 'short', day: 'numeric' }, 'UTC').format(new Date(`${key}T12:00:00Z`));
      const current = days.find(([k]) => k === day) ?? days[0];
      body = el('div', { class: 'stack', 'data-space': 'sm' },
        el('div', { class: 'cluster book-days', role: 'group', 'aria-label': 'Day' },
          days.map(([key]) => el('button', { type: 'button', 'data-variant': key === current[0] ? null : 'secondary', 'aria-pressed': String(key === current[0]), onclick: () => { this.state.day = key; this.render(); }, text: dayLabel(key) }))),
        el('div', { class: 'cluster book-times', role: 'group', 'aria-label': 'Time' },
          current[1].map((slot) => el('button', { type: 'button', 'data-variant': 'secondary', onclick: () => { this.state.chosen = slot; this.state.error = null; this.render(); }, text: fmt({ hour: 'numeric', minute: '2-digit' }, zone).format(new Date(slot.start)) }))));
    }
    this.replaceChildren(el('div', { class: 'book-call stack' }, head, body, status, nav));
  }
}

export function defineBooking() {
  if (globalThis.customElements && !customElements.get('book-a-call')) customElements.define('book-a-call', BookACall);
}

defineBooking();
