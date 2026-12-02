#!/usr/bin/env node
import { buildSite, buildMany, readSpecs } from '../src/build.js';

const HELP = `waitlist: build static waitlist sites (@profullstack/css + @profullstack/charts)

usage:
  waitlist build --name <name> [--title T] [--tagline T] [--about T] [--point P]... [--out dir]
  waitlist build-many <sites.json> [--out dir]      one folder per site under --out

flags:
  --api <url>        waitlist API (default https://moshcoding.com)
  --host <host>      public host (default <name>.pit.world for Moshpit names)
  --theme dark|light
  --look <look>      neon|matrix|terminal|amber|synthwave|geocities|vaporwave (default: picked from the name)
  --no-footers       skip the webring + pit.world footers (offline builds)

publish:  c0mpute hosting publish <dir> --name waitlist-<name>
          moshcode name c0mpute <name> <site_id>`;

const argv = process.argv.slice(2);
const cmd = argv.shift();
const flags = { point: [] };
const pos = [];
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--no-footers') flags.footers = false;
  else if (a.startsWith('--')) {
    const k = a.slice(2);
    const v = argv[++i];
    if (k === 'point') flags.point.push(v);
    else flags[k] = v;
  } else pos.push(a);
}

const opts = { footers: flags.footers !== false };
if (cmd === 'build') {
  const s = await buildSite({ name: flags.name, title: flags.title, tagline: flags.tagline, about: flags.about, points: flags.point, api: flags.api, host: flags.host, theme: flags.theme, look: flags.look }, flags.out || `./${flags.name}`, opts);
  console.log(`built ${s.name} -> ${flags.out || `./${s.name}`}`);
} else if (cmd === 'build-many' && pos[0]) {
  const specs = await readSpecs(pos[0]);
  const done = await buildMany(specs.map((s) => ({ api: flags.api, theme: flags.theme, ...s })), flags.out || './sites', opts);
  console.log(`built ${done.length} sites -> ${flags.out || './sites'}`);
} else {
  console.log(HELP);
  process.exit(cmd && cmd !== 'help' && cmd !== '--help' ? 1 : 0);
}
