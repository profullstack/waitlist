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

Each site gets `index.html`, `404.html`, `og.png`, `llms.txt`, `robots.txt`, `sitemap.xml`, the CSS and chart
assets, the Profullstack webring footer and (for Moshpit names) the pit.world footer, plus
the network's crawlproof tag. Leave `--look` out and one is picked from the name: `comp.*`
terminal, `alt.*` GeoCities, `sci.*` matrix, `rec.*` synthwave, `soc.*` vaporwave,
`news.*` amber, `talk.*` neon.

## SEO, social cards, AEO and GEO

Every site is built with its own search and share metadata, written from that site's name,
tagline and points (no generic copy):

- **Head:** unique `<title>`, meta description (160 chars max), canonical, robots,
  theme-color (the look's canvas), SVG + PNG icons, `lang`.
- **Social:** `og:*` (title, description, url, type, site_name, locale, image with
  width/height/alt) and `twitter:card=summary_large_image`.
- **`og.png`:** a real 1200x630 PNG rendered at build time in the site's look (colors,
  type, decoration) with its name, tagline and call to action, via `@resvg/resvg-js`
  (prebuilt, no system deps). `og.svg` sits next to it.
- **AEO:** JSON-LD `@graph` with WebSite, Organization, WebPage and FAQPage. The same 3-5
  Q&As show on the page as a visible FAQ, under an answer-first summary.
- **GEO:** `/llms.txt` (what it is, status: waitlist, how to join, FAQ), `sitemap.xml`
  (with the image), `robots.txt` that names and allows the AI crawlers (GPTBot,
  ClaudeBot, PerplexityBot, Google-Extended, ...), and an IndexNow key file;
  `waitlist indexnow sites.json` pings IndexNow after publishing.

Canonical URL: a Moshpit name only resolves through a Moshpit-aware resolver, so its
canonical (and every absolute URL in the cards) is the pit.world relay,
`https://<name>.pit.world/`, with `https://<name>/` as the alternate. Clearnet names use
`https://<name>/`.

Override anything per site in `sites.json`: `url`, `nativeUrl`, `image`, `imageAlt`,
`seoTitle`, `description`, `summary`, `faq` (`[{ q, a }]`), `keywords`, `sameAs`,
`audience`, `lang`, `locale`, `siteName`, `themeColor`, `twitter`, `publisher`,
`schema` (extra JSON-LD nodes), `indexnowKey`, `updated`.

```js
import { normalize } from '@profullstack/waitlist/build';
import { headTags, jsonLd, llmsTxt, ogSvg, svgToPng } from '@profullstack/waitlist/seo';
```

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

- `POST /api/waitlist` `{ email, dn, ref?, site?, bump? }` -> `{ ok, pending, already, referral? }` or `{ error }`;
  `referral` is `{ code, link, position, total, referrals, bump }`
- `GET /api/waitlist/stats?dn=&days=` -> `{ total, verified, days: [{ day, n }] }` (counts only)
- `GET /api/waitlist/referrals/leaderboard?dn=&limit=` -> `{ dn, updatedAt, entries: [{ rank, name, handle, referrals }] }`
  (names are chosen handles or masked emails)

All send `Access-Control-Allow-Origin: *`. A launch page is static, so the leaderboard
endpoint lives on the API host, not on the page's own host.

MIT

## Installable (PWA) and search pages (0.8)

Every site ships `site.webmanifest` (icons 192/512 + maskable, the search tabs as shortcuts),
`sw.js` (pages network-first with an offline copy, assets stale-while-revalidate; turn off
with `"pwa": false`), `opensearch.xml`, and the `search` plugin's static result pages.

Trending = (1 + net pit.world votes + a rank bonus) / (age in days + 2)^1.2; Recent = newest
first; Recommended = pit.world's own order. Search results are cached per (query, tab) in
`--cache`: daily for News/Videos/Live/Podcasts/Blogs/Social/All, weekly for the rest. The CLI
spaces searches `--search-gap-ms` apart (default 3100, under pit.world's 20/min per-IP limit),
so a first build of many sites takes about 45 s per site; later builds mostly hit the cache.

Analytics: `crawlproof` per site in `sites.json` sets that site's own CrawlProof id on every
page (home and search); without it Moshpit names report to the shared Moshpit project.

## A/B testing the look (0.3)

Every built page runs one experiment by default, `waitlist-look-v1`: the page's own themed
look (control) against the high converting looks from `@profullstack/css` (`clarity`,
`split`, `midnight`, `urgency`). A tiny script in `<head>` gives each visitor a sticky id and
picks their arm before first paint, with the same hash as `@profullstack/abtest`, so the
page and [CrawlProof](https://crawlproof.com/dashboard/experiments/waitlist-look-v1) agree.
The page reports one exposure a day; a signup is the conversion. Both go through the
waitlist API, which holds the CrawlProof token. Stop the experiment with a winner in
CrawlProof and every page switches to it. Turn it off per site with `"ab": false`.

## Plugins (0.4; buyaday 0.6; book + promo 0.7; affiliate 0.9; paid referral terms 0.13; advisor 0.14; builder 0.15; builds 0.17; news 0.18; weekly 0.21; events + boards + rss 0.22; topics 0.24)

Every page showcases all plugins by default. Pick plugins per site in `sites.json`;
arrays select the listed plugins, and `"plugins": { "<name>": false }` turns one off.

Games are not a waitlist plugin (removed in 0.20). They live on one domain,
https://pwamart.com/games. Since 0.20.2 a build writes no `/games/` path at all,
so the old 0.19 per-site URLs are a plain 404.

| plugin | adds |
| --- | --- |
| `form` | the waitlist signup |
| `stats` | who's waiting: a count and a signup chart |
| `ab` | the look A/B test (see above) |
| `faq` | visible questions and answers (the FAQPage JSON-LD stays) |
| `search` | every pit.world search tab (All, News, Videos, Live, Images, Music, Podcasts, Blogs, Social, Books, Scholar, Shopping, Places, MCPs) rendered at build time as static pages in the site's look: `/search/`, `/search/<tab>/`, plus `recent/` and `trending/` sorts. Each page has its own title, description, canonical, og.png, JSON-LD (CollectionPage + ItemList + BreadcrumbList) and is listed in `sitemap.xml`, `llms.txt` and `search.json`. Empty tabs get no page. Query: `searchQuery` per site, else three strong keywords |
| `resources` | useful reading from our own search: `pit.world/api/search?q=<keywords>` at build time, cached in `--cache` (default `.waitlist-cache`), shown with summaries, saved as `resources.json` |
| `topics` | **From the small web**: recent independent blog posts and podcast episodes on the name's subject from [RSSAmp topics](https://rssamp.com/topics) (`rssamp.com/topics/<keyword>.json` and `/<keyword>/podcasts.json`), on the home page and the news desk, linking back to the topic page and its RSS. The keyword comes from `searchQuery`: the whole phrase first, then adjacent word pairs, then single words (rarest first, words used by over 3,000 feeds skipped) until there are 20 posts, at most 3 topics. Posts that mention the topic come first, at most two per feed; broken and non-English titles are dropped. The same posts join the news desk's source pool, judged against their own topic word. Pin keywords with `"topics": {"slugs": ["git"], "limit": 8}`; `"topics": false` turns it off. Cached 20 hours as `topics-v1-<hash>.json`; writes `topics.json` |
| `news` | a niche news desk built from keyless NicheDB news search and RSSAmp topic feeds. Each build writes a cited article under `/news/<slug>/`, a desk index, RSS and JSON Feeds, a source ticker, related stories, tags, a separate double-opt-in newsletter list, article comments and pit.world vote/share controls. Articles stay in the local build cache for 14 days. NicheDB/RSSAmp inputs cache for 20 hours; model output is reused for 24 hours by default. |
| `board` | WWWThreads-style posts and replies, plus a compact thread on every resource and FAQ answer ([@profullstack/comments](https://www.npmjs.com/package/@profullstack/comments)); reading is open, posting needs **Sign in with CoinPay**; RSS of the posts |
| `share` | a Share button on the board, also behind CoinPay sign-in |
| `feed` | `feed.xml` (RSS) and `feed.json` (JSON Feed) of the page and its resources, for syndication |
| `buyaday` | `<pf-buy-a-day>` from [@profullstack/marketing-widgets](https://github.com/profullstack/marketing-widgets): the next free doors on [holi.days](https://holi.days.pit.world/calendars) calendars (ones matching the site's keywords first), baked in and refreshed live, every sale credited to this site with `?ref=<host>`. Nothing shows when the feed is down. `buyadayKeywords` / `buyadayLimit` in `sites.json` override the keywords and count (default 3) |
| `book` | The Profullstack pitch (four solution lines) and `<book-a-call>`, our booking widget: open times from the OutreachGraph public calendar in the reader's own time zone, booked inline as a PairUX call. A plain link to the booking page without script. `"booking": {"handle": "chovy"}` picks the calendar |
| `promo` | "More from the network": sister properties from the live `@profullstack/cross-promo` catalog, tagged `utm_medium=waitlist`. `"promoAudience": "developers"` (or a list) overrides the audience picked from the hierarchy |
| `community` | A header bar with Search and a branded **Community** button to the name's own tsbb board (`https://bbs.<name>.pit.world`, sign in with pit.world / CoinPay OAuth 2.1, or `tsbb login <board> --with coinpay`). Linked only once the board answers over HTTPS, so new names gain it as their certificate lands. Also adds a **Newsgroups** link to the name's Usenet-style groups (`https://social.<name>.pit.world`, [pit-usenet](https://github.com/profullstack/pit-usenet)) once they answer, and lists their Atom feed on the RSS page (0.23). Writes `brand.json` (look, colours, light/dark, closest tsbb skin) that pit.world's board seed uses to match the site |
| `advisor` | An **Advisor** page (`advisor/`) that answers questions about the site's own topic from what the build holds: the pitch, the FAQ, the resources and the text search results. The visitor signs in with their own c0mpute account (OAuth 2.1 + PKCE, scope `inference`, through CoinPay or a passkey) and the page calls c0mpute's chat API with that key, billed to them: no server and no key on the site. Also writes `advisor/dataset.jsonl` (the same notes as a `c0mpute train lora` dataset), `context.json` and `prompt.txt`, and prints the CLI commands to ask or train from a terminal. Skipped when the build holds fewer than 3 documents. Settings: `advisor: { clientId, model }` (the page registers its own OAuth client on first sign-in when no `clientId` is given). Asking from the browser needs c0mpute to allow cross-origin calls to `/v1/chat/completions` (profullstack/c0mpute#718) |
| `weekly` | A **Weekly** page (`weekly/`): the top 10 things people built and shared in public for the name that week, with an archive by ISO week (`weekly/2026-W50/`) and `weekly/weekly.json` for agents. It ranks what already exists in public: community builds (with member votes, from `/api/builds`), and the features, public repos and open-data views the name's admin published on pit-forge. Those sources carry no dates, so the build keeps `weekly-<hash>.json` in the cache directory (first-seen date and week-start votes per item): an item is on the week's board when it is new that week or gained votes that week, votes gained first. Use `--cache`, or every build starts a fresh board and no archive is kept. A week with nothing says so and links to the Build page; a board that has never had an entry is `noindex` and stays out of the sitemap. Adds a home card, a nav link, a section in `llms.txt` and an `ItemList` in JSON-LD |
| `builder` | A **Build** page (`builder/`) so the people waiting can help build the app: start or clone its repo on c0mpute git (public repos are kept by the network and free to clone), open the site's schema in dbml.db (a static `builder/schema.dbml`, from `builder.dbml` in sites.json or a starter, linked with the editor's own `?code=` share format, so there is no database service to run) and create a live Postgres with `c0mpute db create`, prototype features with feature.agent (linked with `?ref=<host>`), and take ideas to the name's board. Plain HTML, no script, no server. Settings: `builder: { repo: "c0mpute://<owner key>/<repo>", dbml: "Table ... { }", schema: "https://..." }` (`schema` overrides the dbml.db link); without `repo` the page shows how to start one |
| (search, resources, news) | Every search item, resource and generated article carries pit.world's result tools from `https://pit.world/widgets.js`: vote, Summarize, Listen and Share. They work without an account; on a pit.world host, "Sign in with CoinPay" (OAuth 2.1 + PKCE through pit.world) raises the limits. From a terminal the same account is `pit login` |
| `affiliate` | Referrals (0.9). Every signup gets a personal link `https://<site>/?ref=<code>`, shown right after joining by `<pf-referral-share>` ("You are #X of Y, N people referred.", copy button, plain X/Bluesky/LinkedIn/email links) and in the confirmation email with a signed status page. A visitor who arrives with `?ref=` keeps a 30-day first-party, first-touch cookie `wl_ref`; their signup credits the referrer once they confirm. Each confirmed referral moves the referrer up `bumpPlaces`. A "Move up the list" section bakes `<pf-referral-leaderboard>` (handles or masked emails only). With `buyaday` on, a door sold to a referred visitor credits the referrer too (holi.days `ref=<code>.<site>`), and since 0.13 the page states the paid terms: the referrer earns `commissionPct` of what that visitor pays and the visitor gets `discountPct` off. See below |
| `builds` | Community builds (0.17). A "Build this site" section: one paragraph saying the community is building this name, the current builds baked into the page as `<pf-builds>` (title, author, summary, votes, a Preview link that opens the contributor's own c0mpute site in a new tab, Vote and Report), and the commands a contributor runs. Confirmed waitlist members vote; the owner approves builds and picks the winner. Nothing a contributor publishes is copied into or framed on the page. See below |
| `events` | An **Events** page (`events/`) and a **Live** link in the header (0.22). Live streams and meetings run on [PairUX](https://pairux.com); the page lists what the site's channel has scheduled, read at build time from the channel's public calendar (`/c/<handle>/calendar.ics`), with add-to-calendar links, `Event` JSON-LD and `events/feed.xml`. A site whose name fits a NicheDB collection (`sci.space`, `rec.games`, `rec.music`) also lists that collection's upcoming dates. See [Events](#events-boards-and-feeds-022). |
| `boards` | A **Boards** link in the header (0.22) to the name's feature board on [hoshin.lean](https://hoshin.lean.pit.world): anyone can open it and reply on a card to ask for a feature, no account needed. `waitlist boards sites.json` makes one board per site. |
| `rss` | A **RSS** page (`rss/`) listing every feed the build has (the niche feed, news, events, the community board, the discussion), each with its address to copy (0.22). `waitlist submit-feeds sites.json` publishes them to [RSSAmp](https://rssamp.com). |

### Events, boards and feeds (0.22)

Three plugins, on by default, that give the people waiting somewhere to go: a schedule to
follow, a board to ask on, and feeds to subscribe to.

```json
{
  "name": "sci.space",
  "events": { "channel": "moshcoding", "collection": "space", "days": 30 },
  "boards": { "url": "https://hoshin.lean.pit.world/b/<id>?t=hv_..." }
}
```

- **`events.channel`** is the PairUX channel handle whose public events the page lists and
  the header's Live link opens (`https://pairux.com/@<handle>`). Default `moshcoding`.
  Schedule a public event on that channel and it is on every site's Events page at the next
  build. With nothing scheduled the page still says where streams happen and how to follow
  them, so it is always written.
- **`events.collection`** is a [NicheDB](https://nichedb.dev) collection of dated items.
  It is picked from the name when a whole label fits (`space`, `games`, `music`, `tv`),
  never guessed from keywords: NicheDB's upcoming list filters by collection, not by words,
  so an unrelated site gets none. `false` turns it off. Items whose date is only known to
  the year are left out, and a month-only date is shown as a month.
- **`boards.url`** is a hoshin.lean read link. A read link lets anyone open the board and
  reply on any card, which is how requests come in; the edit link is never put on a page.
  Without one the header links to hoshin.lean itself.

```sh
HOSHIN_KEY=hk_... waitlist boards sites.json     # one board per site that has none; writes boards.url back
RSSAMP_EMAIL=you@example.com waitlist submit-feeds sites.json --cache .waitlist-cache
```

`waitlist boards` seeds each new board with a "Feature requests: reply here" card and the
site's own `points`. `waitlist submit-feeds` runs after publishing: it checks each feed
answers, sends the ones RSSAmp does not hold yet (one list request, so one notice), and
keeps a ledger (`rssamp.json` in the cache dir). A feed RSSAmp queued is looked up in the
directory on the next run instead of being sent again, and the next build links each
listed feed's RSSAmp page from `rss/`. RSSAmp asks who is submitting: set `RSSAMP_API_KEY`
or an address (`RSSAMP_EMAIL` / `--email`); with neither, nothing is sent.

### Niche news (`news`, 0.18)

The plugin is on by default. It uses a site's `searchQuery` as its topic, or the first few
site keywords. Set `newsTopic` or `news.topic` when the site's newsroom needs a more specific
beat:

```json
{ "name": "comp.lang", "searchQuery": "programming languages", "newsTopic": "programming language releases" }
```

Each rebuild reads the public NicheDB news search and the matching RSSAmp topic feed. The
story generator uses `@profullstack/ai-providers` (c0mpute first, OpenAI/Anthropic fallback)
with a short c0mpute timeout. Set `C0MPUTE_API_KEY` and at least one working paid fallback
key in the build environment. It asks for an original briefing based on the source snippets,
requires source ids on each section, and links every citation to its original publisher. If
all providers fail, the desk keeps a short source-only briefing instead of inventing details.
The source list, current article and 14-day history are cached in `--cache`; the default topic
query cache lasts 20 hours, and generated copy is reused for 24 hours. `news.articleMaxAgeHours`
can extend or shorten that reuse window (1 to 168 hours). Generation is sequential with a
1.5-second gap between uncached sites.

The article page includes the latest source ticker, tags, related reports, source notes, the
house comments board, pit.world vote/share actions and a separate `<waitlist-form>` list at
`<site dn>.news` for newsletter signups. Confirmation and list storage use the existing
moshcoding waitlist API. Newsletter delivery is handled by the existing mailing process.
The "Most read" panel is built from real CrawlProof page counts when `CRAWLPROOF_TOKEN` is
available to the build; until a story has reads, the page explains that counts will appear.
No ad unit is added to the home page, news pages or footers.

### Community builds (`builds`, 0.17)

```json
{ "name": "comp.lang", "builds": { "enabled": true } }
```

On by default. `"builds": { "enabled": false }` or `"plugins": { "builds": false }` turns it
off. The registry lives on the API (moshcoding.com, `/api/builds`); the element is
`<pf-builds>` from `@profullstack/marketing-widgets` 0.4.

- The list is baked at build time, so it shows with no script and crawlers read it. A full
  rebuild of every site takes hours, so `<pf-builds>` refreshes the list live on every visit and
  runs voting and "Start a build" in the browser.
- A build is a static site the contributor publishes on c0mpute under their own account. The
  page links to it at `https://gateway.c0mpute.com/s/<site_id>/` (a sandboxed origin that cannot
  read this site's cookies) with `target="_blank"` and `rel="noopener noreferrer nofollow ugc"`.
  There is no iframe.
- The commands on the page:

  ```sh
  curl -fsSL https://c0mpute.com/install.sh | sh
  mkdir -p site/.well-known && echo "<your claim>" > site/.well-known/pit-build.txt
  c0mpute hosting publish ./site --name comp-lang
  ```

  "Start a build" signs the contributor in with CoinPay, gives them their claim, and verifies
  the site id c0mpute printed. The build shows once the owner approves it.
- Voting is for confirmed waitlist members. The link back to the site on the "email confirmed"
  page (and on the signed status page from the confirmation email) carries a member credential
  in its fragment; `<pf-builds>` keeps it in `localStorage` and sends it with each vote.

### Referrals (`affiliate`)

```json
{ "name": "comp.lang", "affiliate": { "enabled": true, "bumpPlaces": 3, "leaderboard": true, "leaderboardLimit": 10, "commissionPct": 20, "discountPct": 10 } }
```

All keys are optional (shown with their defaults); `"affiliate": { "enabled": false }` or
`"plugins": { "affiliate": false }` turns it off. The rules live on the API (moshcoding.com):
no self-referral (same normalized email: case, `+tags`, Gmail dots), one credit per referred
person per list, only confirmed signups count, at most 3 credited signups per hashed IP per
list per day (IPs are HMAC'd, never stored).

#### Paid referrals (0.13)

The only thing a waitlist site sells is a door on a [holi.days](https://holi.days.pit.world)
calendar, through the `buyaday` block. When a visitor who arrived through someone's referral
link pays for a door, holi.days takes `discountPct` off the price and records `commissionPct`
of the amount paid as owed to the referrer.

| Key | Default | Meaning |
| --- | --- | --- |
| `commissionPct` | `20` | Percent of what a referred buyer pays that the referrer earns. Whole number, 0..50. |
| `discountPct` | `10` | Percent off a paid door for the referred buyer. Whole number, 0..50. |

With either above 0 (and both `affiliate` and `buyaday` on) the site says so in three places:

- "Move up the list" gains one paragraph: "When someone you refer buys a calendar door through
  your link, you earn 20% of what they pay and they get 10% off. We pay commissions in USDC
  through CoinPay and email you at the address you joined with when you have earnings. Doors
  booked free with the holi.days badge do not count." The place-bump sentence stays.
- `<pf-referral-share commission-pct="20" discount-pct="10">`, shown after a signup: "Earn 20%
  of what people you refer pay. They get 10% off."
- `<pf-buy-a-day discount-pct="10" commission-pct="20">`: "10% off a paid door with a referral
  link. Referrers earn 20% of what the buyer pays."

`0` leaves that half out. `"commissionPct": 0, "discountPct": 0` turns the money wording off for
a site, and it reads as it did before 0.13. A site without `buyaday` says nothing about money
either: there is nothing on it to buy.

What to know before turning it on:

- **These two keys are wording.** The waitlist moves no money. holi.days applies the discount
  and keeps the commission ledger from its own `REFERRAL_DISCOUNT_PCT` and
  `REFERRAL_COMMISSION_PCT` (defaults 10 and 20; live values at
  `https://holi.days.pit.world/api/v1/referral-terms`). Keep the site's numbers equal to those.
- **Paid doors need holi.days payments to be open.** holi.days sells a door through CoinPay
  only when its `COINPAY_API_KEY` is set (`paidBookingOpen` in the terms JSON). While it is
  closed, nobody can pay for a door, so nobody earns a commission or gets a discount; doors are
  then only bookable free with the holi.days badge, which never counts.
- **Payouts are made by hand.** Commissions are owed once the buyer's payment confirms, and
  paid in USDC through CoinPay by whoever runs holi.days (its admin API lists what is owed per
  code). The email to the referrer is sent by that person: nothing in this package sends it.
- A commission is void if the door is refunded, released or hidden before the payout, and a
  door bought through your own link earns nothing.

Snippet for any page on the same API:

```html
<waitlist-form dn="comp.lang" bump="3"></waitlist-form>
<pf-referral-share bump="3" commission-pct="20" discount-pct="10"></pf-referral-share>
<pf-referral-leaderboard dn="comp.lang"></pf-referral-leaderboard>
<script type="module" src="https://cdn.jsdelivr.net/npm/@profullstack/waitlist/src/index.js"></script>
<script type="module" src="https://cdn.jsdelivr.net/npm/@profullstack/marketing-widgets/src/widgets.js"></script>
```

`keywords` (also the `<meta name="keywords">`) default to the name's labels plus the tagline's
meaningful words; set `keywords` or `resourcesQuery` per site to steer the resources.

## App waitlists on pit.world

The shared Moshpit template offers all 30 properties in [CoinPay’s verified fleet](https://github.com/profullstack/coinpayportal/blob/050467f43ceecf34d585bcf7fe7a6b8184edd025/src/lib/partners/logos.ts), plus CoinPay and c0mpute. Each offer uses the existing double-opt-in form with its own native domain as the list key. For example, CoinPay uses `pay.whatever` for the planned host `pay.whatever.pit.world`. Other domains are unaffected. Set `hostedApps: false` to opt out, or choose an operator-owned namespace and a subset using `"hostedApps": {"namespace":"whatever","apps":["pay","gigs"]}`. By default a waitlist gets its own namespace. A named app waitlist shares its parent namespace. The catalog in `src/hosted-fleet.json` records each property and its public deployment source where established. Membership verifies CoinPay API use. It does not verify container readiness or a live hosted instance. If a public deployment source has not been established, the form still works and the planner refuses to deploy. Before release, run `waitlist fleet-check /path/to/coinpayportal/src/lib/partners/logos.ts` against the current CoinPay checkout.

Build the 32 example landing pages with `waitlist build-many examples/whatever-apps.json --out dist`. For another namespace use `waitlist fleet-pages <namespace> --out dist`. Register each native name/list in the owner account and test confirmation before publishing. Publish these static pages using the existing waitlist publishing process. No application endpoint is linked or advertised as live.

### Releasing the app behind a name

1. Build the reviewed upstream commit for the actual hostname and publish the container to its matching GHCR repository. Record its immutable digest and verify the provenance and license. A source repository alone does not establish deployment rights or runtime compatibility.
2. Create a release JSON with `app`, `namespace`, `image` (the full GHCR digest reference) and `peers` (two to five distinct, operator-approved peer IDs). Set `port` and `health` for the tested container. CoinPay defaults to port 8080 and `/api/health`. Run `waitlist apps-plan release.json` to print the exact argument vector. Planning neither registers a name nor deploys a container.
3. Review every holder, then use the account signing key to deploy on those nodes. Provision secrets separately using the c0mpute Apps secret workflow. Container operators can read process memory. Use dedicated approved hosts for payment and financial data. Configure tenant-specific database, document vault, persistence and backups explicitly. Test restoration and failover before accepting data.
4. On a staging hostname verify the full login and OAuth round trip, outbound routes, database isolation, health and TLS. The Apps gateway has size and timeout limits. Use a separately tested private upload/download path and asynchronous jobs for large documents or long inference. Test the network paths for PairUX signaling and c0mpute workers independently before advertising those services.
5. Switch the individual public hostname from its static waitlist only after staging passes. Set its gateway records and the ownership TXT printed in the plan using the real app ID. Verify the exact hostname certificate, the app identity and functional checks externally. A wildcard for `*.pit.world` does not cover `pay.whatever.pit.world`. Retain the prior waitlist target for rollback.
