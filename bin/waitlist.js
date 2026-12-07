#!/usr/bin/env node
import { buildSite, buildMany, readSpecs, normalize } from '../src/build.js';
import { readFile, writeFile } from 'node:fs/promises';
import { ensureBoards } from '../src/boards.js';
import { submitFeeds } from '../src/syndicate.js';
import { deployPlan, fleetPages, verifyFleet } from '../src/hosted-apps.js';
import { pingIndexNow } from '../src/seo.js';

const HELP = `waitlist: build static waitlist sites (@profullstack/css + @profullstack/charts)

usage:
  waitlist build --name <name> [--title T] [--tagline T] [--about T] [--point P]... [--out dir]
  waitlist build-many <sites.json> [--out dir]      one folder per site under --out
  waitlist fleet-pages <namespace> [--out dir]      build waitlists for the whole CoinPay fleet
  waitlist fleet-check <coinpay logos.ts>           compare the catalog with CoinPay FLEET_SITES
  waitlist apps-plan <release.json>                  print c0mpute argv without deploying
  waitlist indexnow <sites.json>                    ping IndexNow for every site (after publishing)
  waitlist submit-feeds <sites.json> [--email a@b]  list every live feed on rssamp.com (after publishing);
                                                    needs RSSAMP_API_KEY or an address (--email / RSSAMP_EMAIL)
  waitlist boards <sites.json>                      make a hoshin.lean feature board for each site without one
                                                    (HOSHIN_KEY=hk_...; writes boards.url back into the file)

flags:
  --api <url>          waitlist API (default https://moshcoding.com)
  --host <host>        public host (default <name>.pit.world for Moshpit names)
  --url <url>          canonical URL (default https://<host>/)
  --image <url>        og:image URL (default <url>og.png, rendered at build time)
  --description <t>    meta description (default: derived from tagline + points)
  --theme dark|light
  --look <look>        neon|matrix|terminal|amber|synthwave|geocities|vaporwave (default: picked from the name)
  --cache <dir>      where pit.world search results are cached (default .waitlist-cache)
  --max-age-hours <n> refresh cached search results older than this (default 20)
  --no-footers         skip the webring + pit.world footers (offline builds)
  --no-images          skip the PNG renders (og.png, icons)
  --search-gap-ms <n>  wait between pit.world searches (default 3100: under its 20/min per-IP limit)

Every site field (seoTitle, description, summary, faq, image, imageAlt, keywords, sameAs,
audience, lang, locale, themeColor, twitter, schema, ...) can be set per site in sites.json.

publish:  c0mpute hosting publish <dir> --name waitlist-<name>
          moshcode name c0mpute <name> <site_id>`;

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flags = { point: [] };
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--no-footers') flags.footers = false;
  else if (a === '--no-images') flags.images = false;
  else if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = argv[++i];
    if (k === 'point') flags.point.push(v);
    else flags[k] = v;
  } else pos.push(a);
}

const opts = { footers: flags.footers !== false, images: flags.images !== false, cacheDir: flags.cache || '.waitlist-cache', maxAgeMs: flags['max-age-hours'] ? Number(flags['max-age-hours']) * 3600_000 : undefined, searchOpts: { gapMs: flags['search-gap-ms'] ? Number(flags['search-gap-ms']) : 3100 } };
const pick = (o) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
if (cmd === 'fleet-pages' && pos[0]) {
  const pages = await buildMany(fleetPages(pos[0]), flags.out || './sites', opts);
  console.log('built ' + pages.length + ' app waitlists');
} else if (cmd === 'fleet-check' && pos[0]) {
  console.log(verifyFleet(await readFile(pos[0], 'utf8')) + ' verified CoinPay fleet properties represented');
} else if (cmd === 'apps-plan' && pos[0]) {
  console.log(JSON.stringify(deployPlan(JSON.parse(await readFile(pos[0], 'utf8'))), null, 2));
} else if (cmd === 'build') {
  const s = await buildSite(pick({ name: flags.name, title: flags.title, tagline: flags.tagline, about: flags.about, points: flags.point, api: flags.api, host: flags.host, url: flags.url, image: flags.image, description: flags.description, theme: flags.theme, look: flags.look }), flags.out || `./${flags.name}`, opts);
  console.log(`built ${s.name} -> ${flags.out || `./${s.name}`}`);
} else if (cmd === 'build-many' && pos[0]) {
  const specs = await readSpecs(pos[0]);
  const done = await buildMany(specs.map((s) => ({ ...pick({ api: flags.api, theme: flags.theme }), ...s })), flags.out || './sites', opts);
  console.log(`built ${done.length} sites -> ${flags.out || './sites'}`);
} else if (cmd === 'indexnow' && pos[0]) {
  const sites = (await readSpecs(pos[0])).map(normalize);
  for (const r of await pingIndexNow(sites)) console.log(`${r.host}\t${r.status}${r.error ? `\t${r.error}` : ''}`);
} else if (cmd === 'submit-feeds' && pos[0]) {
  const sites = (await readSpecs(pos[0])).map(normalize);
  const r = await submitFeeds(sites, { cacheDir: opts.cacheDir, ...(flags.email ? { email: flags.email } : {}) });
  console.log(`sent ${r.sent}: ${r.accepted} listed, ${r.rejected} refused, ${r.queued} queued; ${r.skipped} already settled, ${r.dead} not answering yet${r.error ? `; stopped: ${r.error}` : ''}`);
  if (r.error && !r.sent) process.exitCode = 1;
} else if (cmd === 'boards' && pos[0]) {
  const data = JSON.parse(await readFile(pos[0], 'utf8'));
  const specs = Array.isArray(data) ? data : data.sites;
  let made = [];
  try {
    ({ made } = await ensureBoards(specs, { key: process.env.HOSHIN_KEY, log: (line) => console.log(line) }));
  } finally {
    // Boards already made keep their links even when a later one fails.
    await writeFile(pos[0], JSON.stringify(data, null, 2) + '\n');
  }
  console.log(`made ${made.length} boards; ${specs.length - made.length} sites already had one`);
} else {
  console.log(HELP);
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 1 : 0);
}
