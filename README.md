# @profullstack/waitlist

An email waitlist for any launch page: a `<waitlist-form>` web component, a live signup
chart drawn with [@profullstack/charts](https://www.npmjs.com/package/@profullstack/charts),
and a static-site builder on [@profullstack/css](https://www.npmjs.com/package/@profullstack/css)
with its retro **looks** (neon, matrix, terminal, amber CRT, synthwave, GeoCities, vaporwave).
No server of your own: sites publish to c0mpute hosting and signups go to the house waitlist API.

```sh
npm i @profullstack/waitlist
```

## Build a site

```sh
npx @profullstack/waitlist build --name alt.atheism \
  --tagline "Arguing about god since 1989." --point "Threaded discussion" --look geocities --out site
c0mpute hosting publish site --name waitlist-alt-atheism
moshcode name c0mpute alt.atheism <site_id>        # https://alt.atheism and alt.atheism.pit.world
```

`waitlist build-many sites.json --out sites` builds one folder per entry
(`[{ name, title, tagline, about, points, look, kicker }]`).

Each site gets `index.html`, `404.html`, `robots.txt`, `sitemap.xml`, the CSS and chart
assets, the Profullstack webring footer and (for Moshpit names) the pit.world footer, plus
the network's crawlproof tag. Leave `--look` out and one is picked from the name: `comp.*`
terminal, `alt.*` GeoCities, `sci.*` matrix, `rec.*` synthwave, `soc.*` vaporwave,
`news.*` amber, `talk.*` neon.

## Use the components on any page

```html
<link rel="stylesheet" href="https://unpkg.com/@profullstack/css/css/profullstack.css">
<link rel="stylesheet" href="https://unpkg.com/@profullstack/css/css/looks.css">
<script src="https://unpkg.com/@profullstack/charts/dist/charts.global.js"></script>
<script type="module" src="https://unpkg.com/@profullstack/waitlist/src/index.js"></script>

<waitlist-form dn="example.com"></waitlist-form>
<waitlist-stats dn="example.com" days="30"></waitlist-stats>
```

Attributes: `dn` (the list; defaults to the page's host), `api` (default
`https://moshcoding.com`), `button`, `label`, `placeholder`. A successful signup fires
`waitlist:joined`. From JavaScript: `join({ email, dn })`, `stats({ dn })`.

## The API

Any server with these two routes works (moshcoding.com runs them: double opt-in email,
a list per domain in the owner's dashboard, `waitlist.signup` domain webhooks):

- `POST /api/waitlist` `{ email, dn, ref? }` -> `{ ok, pending, already }` or `{ error }`
- `GET /api/waitlist/stats?dn=&days=` -> `{ total, verified, days: [{ day, n }] }` (counts only)

Both send `Access-Control-Allow-Origin: *`.

MIT
