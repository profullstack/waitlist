import { readFile } from 'node:fs/promises';
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/** The same small games page used by waitlist builds and pit.world. */
export function gamesPageHtml({
  title = 'Daily games', site = 'pit.world', topic = 'daily trivia', look = 'neon',
  api = 'https://pit.world', assetBase = '/games/assets', assetVersion = '1',
  homeUrl = '/', footer = '',
} = {}) {
  const common = `${esc(assetBase).replace(/\/$/, '')}`;
  return `<!doctype html>
<html lang="en" data-look="${esc(look)}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="theme-color" content="#10151b">
<meta name="description" content="A short daily trivia round and a leaderboard for ${esc(site)}.">
<link rel="canonical" href="https://${esc(site)}/games/">
<link rel="stylesheet" href="${common}/games.css?v=${esc(assetVersion)}">
<title>${esc(title)} · Daily games</title>
</head>
<body>
<main class="pf-games-shell">
  <header class="pf-games-head">
    <a class="pf-games-back" href="${esc(homeUrl)}">← ${esc(site)}</a>
    <p class="pf-games-kicker">${esc(title)}</p>
    <h1>Today's quick round</h1>
    <p class="pf-games-intro">Ten questions, a few minutes, and today's leaderboard. The round is fresh each day.</p>
    <p class="pf-games-topic">Today's theme: ${esc(topic)}</p>
  </header>
  <section class="pf-games-panel" aria-label="Daily trivia" data-pf-games data-api="${esc(api)}" data-site="${esc(site)}" data-topic="${esc(topic)}">
    <p class="pf-games-status" data-game-status role="status">Loading today's round…</p>
    <div data-game-content></div>
  </section>
  <section class="pf-games-subscribe" aria-labelledby="pf-games-email-title">
    <h2 id="pf-games-email-title">Get a round by email</h2>
    <p>Opt in for one short daily game. We’ll send a confirmation link first, and every game email has a one-click unsubscribe.</p>
    <form data-games-subscribe data-api="${esc(api)}">
      <label for="pf-games-email">Email</label>
      <div class="pf-games-email-row"><input id="pf-games-email" name="email" type="email" autocomplete="email" required><button type="submit">Send me the daily round</button></div>
      <p data-games-subscribe-status role="status" aria-live="polite"></p>
    </form>
  </section>
  <section class="pf-games-board" aria-labelledby="pf-games-board-title">
    <div><p class="pf-games-kicker">Play fair</p><h2 id="pf-games-board-title">Today's leaderboard</h2></div>
    <ol data-game-leaderboard><li>Loading the board…</li></ol>
  </section>
  <p class="pf-games-note">Free to play. No prizes or payouts. <a href="https://pit.world/games/">More games on pit.world</a>.</p>
</main>
<footer class="pf-games-footer"><a href="${esc(homeUrl)}">Back to ${esc(site)}</a>${footer}</footer>
<script type="module" src="${common}/games.js?v=${esc(assetVersion)}"></script>
</body>
</html>`;
}

/** Assets for the small browser runtime, served by the package builder or pit.world. */
export async function gamesAsset(name) {
  if (name === 'js') return readFile(new URL('./games-client.js', import.meta.url), 'utf8');
  if (name === 'css') return readFile(new URL('./games.css', import.meta.url), 'utf8');
  throw new Error('unknown games asset');
}

