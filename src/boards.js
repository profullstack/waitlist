/**
 * boards: a "Boards" link in the header to the name's feature board on hoshin.lean.
 *
 * hoshin.lean (https://hoshin.lean.pit.world) is a kanban board with share links.
 * A board's read link lets anyone open it and reply on any card without an
 * account, which is how a waitlist takes feature requests: the board is seeded
 * with a "Feature requests" card and the site's own "what's coming" points, and
 * the header links to it.
 *
 *   "boards": { "url": "https://hoshin.lean.pit.world/b/<id>?t=hv_..." }
 *
 * Without a board of its own a site links to hoshin.lean itself, where anyone
 * can start one. `waitlist boards <sites.json>` makes the missing boards and
 * writes their links back into the file.
 */
export const HOSHIN = 'https://hoshin.lean.pit.world';

/** The board link for a site: its own share link when set and https, else hoshin.lean. */
export function boardsUrlFor(raw) {
  const url = raw && typeof raw === 'object' ? raw.url : raw;
  try {
    const u = new URL(String(url || ''));
    if (u.protocol === 'https:') return u.href;
  } catch { /* fall through to the default */ }
  return `${HOSHIN}/`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The cards a new board starts with: where to ask, then what is already planned. */
export function seedCards(spec) {
  const title = spec.title || spec.name;
  return [
    { level: 'priority', status: 'do', title: 'Feature requests: reply here', notes: `Say what you want ${title} to do. One reply per idea is easiest to follow. Requests are picked up from this card and built live on a PairUX stream.` },
    ...(Array.isArray(spec.points) ? spec.points : []).slice(0, 8).map((p) => ({ level: 'priority', status: 'plan', title: String(p).slice(0, 300), notes: 'Planned. Reply with what matters most to you about this.' })),
  ];
}

/**
 * Make a board for a site and seed it. `key` is the workspace key (hk_...) that
 * will own it. Returns { id, url, seeded } where url is the public read link.
 *
 * Once the board exists it is returned whatever happens next: a card that fails
 * to save (after one retry) ends the seeding with `seeded` short of the full
 * count, instead of throwing away a board nothing would then link to.
 */
export async function createBoard(spec, { key, fetchImpl = globalThis.fetch, base = HOSHIN, gapMs = 300 } = {}) {
  if (!/^hk_/.test(String(key || ''))) throw new Error('a hoshin workspace key (hk_...) is needed: set HOSHIN_KEY');
  const call = async (path, body) => {
    const r = await fetchImpl(`${base}${path}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(`hoshin ${path}: HTTP ${r.status} ${data.error || ''}`.trim());
    return data;
  };
  const title = spec.title || spec.name;
  const board = await call('/api/v1/boards', { title: `${title} roadmap`.slice(0, 140), vision: String(spec.tagline || `What ${title} is building, and what people have asked for.`).slice(0, 2000), horizon: '' });
  if (!board.id || !board.view_token) throw new Error('hoshin did not return a board id and read link');
  let seeded = 0;
  for (const card of seedCards(spec)) {
    await sleep(gapMs);
    try {
      await call(`/api/v1/boards/${board.id}/cards`, card);
    } catch {
      await sleep(gapMs * 5);
      try { await call(`/api/v1/boards/${board.id}/cards`, card); } catch { break; }
    }
    seeded++;
  }
  return { id: board.id, url: `${base}/b/${board.id}?t=${board.view_token}`, seeded };
}

/**
 * Give every site in `specs` a board that lacks one. Mutates and returns the
 * specs; `made` lists the names that got a new board. A board that cannot be
 * made stops the run with what was made so far already written into the specs.
 */
export async function ensureBoards(specs, { key, fetchImpl = globalThis.fetch, base = HOSHIN, gapMs = 300, log = () => {} } = {}) {
  const made = [];
  for (const spec of specs) {
    if (spec.boards && boardsUrlFor(spec.boards) !== `${HOSHIN}/`) continue;
    const board = await createBoard(spec, { key, fetchImpl, base, gapMs });
    spec.boards = { url: board.url };
    made.push(spec.name);
    log(`${spec.name}\t${board.url}${board.seeded < seedCards(spec).length ? `\t(only ${board.seeded} of ${seedCards(spec).length} cards saved)` : ''}`);
    await sleep(gapMs);
  }
  return { specs, made };
}
