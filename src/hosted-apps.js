import { createHash } from 'node:crypto';
import { esc } from './seo.js';

export const catalog = Object.freeze({
  pay: {
    title: 'CoinPay',
    repository: 'coinpayportal',
    pitch: 'Accept crypto payments and keep track of bank, card and wallet activity.',
  },
  gigs: {
    title: 'Ugig',
    repository: 'ugig.net',
    pitch: 'Publish paid gigs for people and AI agents.',
  },
  seo: {
    title: 'CrawlProof',
    repository: 'crawlproof.com',
    pitch: 'Measure site traffic and discoverability.',
  },
  pair: {
    title: 'PairUX',
    repository: 'pairux.com',
    pitch: 'Share a screen and collaborate on support sessions.',
  },
  compute: {
    title: 'c0mpute',
    repository: 'c0mpute',
    pitch: 'Run jobs across distributed compute workers.',
  },
});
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
  return [...new Set(keys)].map((app) => ({ app, ...appHost(app, ns), ...catalog[app] }));
}
export function offersHtml(s) {
  const offers = offersFor(s);
  if (!offers.length) return '';
  return `<section class="stack" aria-label="Hosted apps"><h2>Apps for this namespace</h2>
  <p>Join an early-access list for a managed edition on the c0mpute peer-to-peer cloud. Each app has its own list.</p>
  ${offers
    .map(
      (
        o,
      ) => `<details class="card"><summary><strong>${esc(o.title)}</strong> · ${esc(o.host)}</summary>
  <p>${esc(o.pitch)}</p><p>Planned service · <a href="https://github.com/profullstack/${esc(o.repository)}">Source repository</a></p>
  <waitlist-form dn="${esc(o.dn)}" api="${esc(s.api)}" label="Email for ${esc(o.title)} early access" button="Join the ${esc(o.title)} list"></waitlist-form></details>`,
    )
    .join('')}</section>`;
}
/** Pure release plan. Never runs a command, resolves a hostname or accepts an app secret. */
export function deployPlan({ app, namespace, image, peers, port, health }) {
  const { host } = appHost(app, namespace);
  const repo = catalog[app].repository;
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
