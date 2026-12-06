import { createHash } from 'node:crypto';
import { esc } from './seo.js';

import { readFileSync } from 'node:fs';
const snapshot = JSON.parse(readFileSync(new URL('./hosted-fleet.json', import.meta.url), 'utf8'));
export const catalog = Object.freeze(
  Object.fromEntries(snapshot.entries.map((row) => [row.app, Object.freeze(row)])),
);
export function verifyFleet(source) {
  const body = source.split('export const FLEET_SITES:')[1] || '';
  const expected = [...body.matchAll(/site\(\s*'[^']+'\s*,\s*'([^']+)'/g)].map((m) => m[1]).sort();
  const actual = snapshot.entries
    .filter((r) => r.role === 'verified-fleet')
    .map((r) => r.host)
    .sort();
  if (!expected.length || JSON.stringify(expected) !== JSON.stringify(actual))
    throw Error('Verified fleet changed. Reconcile the catalog against FLEET_SITES.');
  return actual.length;
}
export function fleetPages(namespace) {
  return Object.entries(catalog).map(([app, p]) => ({
    name: appHost(app, namespace).dn,
    title: p.title + ' on .' + nativeName(namespace),
    tagline: p.pitch,
    about: 'Join the early-access list for a c0mpute-hosted edition.',
    plugins: ['form', 'hosted-apps'],
    hostedApps: { namespace: nativeName(namespace), excludeSelf: true },
  }));
}
const label = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
function nativeName(v) {
  if (typeof v !== 'string') throw Error('Expected a Moshpit namespace');
  const n = v.toLowerCase().replace(/\.pit\.world$/, '');
  if (!n || n === 'pit.world' || !n.split('.').every((x) => label.test(x)))
    throw Error('Invalid Moshpit namespace');
  return n;
}
export function appHost(app, ns) {
  if (!Object.hasOwn(catalog, app)) throw Error('Unknown app');
  const dn = app + '.' + nativeName(ns);
  const host = dn + '.pit.world';
  if (host.length > 253) throw Error('Hostname too long');
  return { dn, host };
}
export function offersFor(s) {
  if (!s.moshpit || s.hostedApps === false) return [];
  const spec = s.hostedApps || {};
  const name = nativeName(s.name);
  const [first, ...rest] = name.split('.');
  const ns =
    spec.namespace ?? (rest.length && Object.hasOwn(catalog, first) ? rest.join('.') : name);
  const keys = spec.apps ?? Object.keys(catalog);
  if (!Array.isArray(keys)) throw Error('hostedApps.apps must be a list of catalog keys');
  return [...new Set(keys)]
    .map((app) => ({ app, ...catalog[app], ...appHost(app, ns), primary: catalog[app].host }))
    .filter((o) => !spec.excludeSelf || o.dn !== name);
}
/**
 * The hosted apps as a directory with ONE signup, not a form per app.
 *
 * This used to render a <details> with its own <waitlist-form> for every app:
 * 32 email forms on one page. Now each app is a row (name, what it does, a link
 * to the property that exists today) on a card, so the text never sits on a
 * patterned page background, and a single form with an app picker
 * joins that app's list. <waitlist-form> reads its `dn` when it is submitted,
 * so the picker only has to set that attribute.
 */
export function offersHtml(s) {
  const offers = offersFor(s);
  if (!offers.length) return '';
  const ns = offers[0].dn.slice(offers[0].app.length + 1);
  const rows = offers
    .map(
      (o) =>
        `<li><a href="https://${esc(o.primary)}" rel="noopener"><strong>${esc(o.title)}</strong></a> <span>${esc(o.pitch)}</span></li>`,
    )
    .join('');
  const options = offers.map((o) => `<option value="${esc(o.dn)}">${esc(o.title)}</option>`).join('');
  return `<section class="stack hosted-apps" aria-labelledby="hosted-apps-h"><h2 id="hosted-apps-h">Apps for this namespace</h2>
  <p>${offers.length} apps are planned as managed editions under ${esc(ns)}, on the c0mpute peer-to-peer cloud. None is open yet. Each name links to the app as it runs today.</p>
  <div class="card hosted-apps-dir"><ul class="hosted-apps-list" role="list">${rows}</ul></div>
  <div class="card stack hosted-apps-join"><h3>Get early access to one</h3>
    <p><label for="hosted-apps-pick">Which app?</label> <select id="hosted-apps-pick" data-hosted-apps-pick>${options}</select></p>
    <waitlist-form data-hosted-apps-form dn="${esc(offers[0].dn)}" api="${esc(s.api)}" label="Email for early access" button="Join that list"></waitlist-form>
    <p class="waitlist-meta">One email when that app opens here. Pick another app and join again to follow more than one.</p>
  </div>
  <script>(function(){var p=document.querySelector("[data-hosted-apps-pick]"),f=document.querySelector("[data-hosted-apps-form]");if(p&&f)p.addEventListener("change",function(){f.setAttribute("dn",p.value)})})()</script></section>`;
}
/** Pure release plan. Never runs a command, resolves a hostname or accepts an app secret. */
export function deployPlan({ app, namespace, image, peers, port, health }) {
  const { host } = appHost(app, namespace);
  const repo = catalog[app].repository;
  if (!repo) throw Error('The deployment source for this property has not been verified');
  const prefix = 'ghcr.io/profullstack/' + repo + '@sha256:';
  if (
    typeof image !== 'string' ||
    !image.startsWith(prefix) ||
    !/^[0-9a-f]{64}$/.test(image.slice(prefix.length))
  )
    throw Error('Supply a digest-pinned image from the catalog repository');
  if (
    !Array.isArray(peers) ||
    peers.length < 2 ||
    peers.length > 5 ||
    new Set(peers).size !== peers.length ||
    !peers.every(
      (p) =>
        typeof p === 'string' &&
        /^(12D3KooW[1-9A-HJ-NP-Za-km-z]{44}|Qm[1-9A-HJ-NP-Za-km-z]{44})$/.test(p),
    )
  )
    throw Error('Supply two to five distinct approved peer IDs');
  port = port ?? (app === 'pay' ? 8080 : null);
  health = health ?? (app === 'pay' ? '/api/health' : null);
  if (
    !Number.isInteger(port) ||
    port < 1 ||
    port > 65535 ||
    typeof health !== 'string' ||
    health.includes('//') ||
    !/^\/[a-zA-Z0-9/_-]*$/.test(health)
  )
    throw Error('Specify the tested container port and HTTP health path');
  const name =
    'pit-' +
    host.replaceAll('.', '-').slice(0, 38) +
    '-' +
    createHash('sha256').update(host).digest('hex').slice(0, 12);
  return {
    host,
    source: 'https://github.com/profullstack/' + repo,
    state: 'planned',
    argv: [
      'c0mpute',
      'apps',
      'deploy',
      '--pull',
      image,
      '--key',
      'account',
      '--name',
      name,
      '--domain',
      host,
      '--port',
      String(port),
      '--health',
      health,
      '--replicas',
      String(peers.length),
      ...(app === 'pay' ? ['--memory-mb', '1024'] : []),
      ...peers.flatMap((p) => ['--host', p]),
    ],
    ownership: { name: '_c0mpute-app.' + host, value: 'app=<signed deployment app ID>' },
  };
}
