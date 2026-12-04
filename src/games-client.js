const root = document.querySelector('[data-pf-games]');

if (root) {
  const api = root.dataset.api || 'https://pit.world';
  const site = root.dataset.site || location.hostname;
  const status = root.querySelector('[data-game-status]');
  const content = root.querySelector('[data-game-content]');
  const board = document.querySelector('[data-game-leaderboard]');
  const subscribeForm = document.querySelector('[data-games-subscribe]');
  const storageKey = 'pf-games-player-v1';
  const playerId = (() => {
    try {
      let id = localStorage.getItem(storageKey);
      if (!id) { id = crypto.randomUUID(); localStorage.setItem(storageKey, id); }
      return id;
    } catch { return crypto.randomUUID(); }
  })();

  const request = async (path, init) => {
    const response = await fetch(new URL(path, api), {
      ...init,
      headers: { accept: 'application/json', ...(init?.body ? { 'content-type': 'application/json' } : {}), ...(init?.headers || {}) },
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'The game server is taking a break. Try again soon.');
    return data;
  };

  const loadBoard = async () => {
    try {
      const q = new URLSearchParams({ site });
      const data = await request(`/api/games/leaderboard?${q}`);
      board.replaceChildren();
      if (!data.scores?.length) {
        const item = document.createElement('li'); item.textContent = 'No scores yet. You can be first.'; board.append(item); return;
      }
      for (const row of data.scores) {
        const item = document.createElement('li');
        const strong = document.createElement('strong'); strong.textContent = `${row.name} · ${row.score}/10`;
        item.append(strong, document.createTextNode(` · ${Math.round(row.durationMs / 1000)} sec`));
        board.append(item);
      }
    } catch {
      board.replaceChildren();
      const item = document.createElement('li'); item.textContent = 'The board is unavailable right now.'; board.append(item);
    }
  };

  const showError = (error) => { status.textContent = error?.message || 'The round could not load.'; };
  const h = (tag, attrs = {}, text = '') => {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    return node;
  };

  async function start() {
    status.textContent = 'Starting today’s round…';
    content.replaceChildren();
    try {
      const game = await request('/api/games/play', {
        method: 'POST', body: JSON.stringify({ site, playerId }),
      });
      if (game.alreadyPlayed) {
        status.textContent = 'You have already played this round on this browser.';
        return;
      }
      const questions = game.round.questions;
      const answers = [];
      let current = 0;
      status.textContent = `Question 1 of ${questions.length}`;
      const draw = () => {
        if (current >= questions.length) { void finish(game.playId, answers); return; }
        status.textContent = `Question ${current + 1} of ${questions.length}`;
        content.replaceChildren();
        const question = questions[current];
        content.append(h('h2', { class: 'pf-games-question' }, question.prompt));
        const choices = h('div', { class: 'pf-games-options' });
        question.options.forEach((choice, index) => {
          const button = h('button', { type: 'button' }, choice);
          button.addEventListener('click', () => {
            answers.push({ id: question.id, answer: index });
            current++;
            draw();
          }, { once: true });
          choices.append(button);
        });
        content.append(choices);
      };
      draw();
    } catch (error) { showError(error); }
  }

  async function finish(playId, answers) {
    status.textContent = 'Saving your score…';
    content.replaceChildren();
    try {
      let name = '';
      try { name = localStorage.getItem('pf-games-name') || ''; } catch {}
      const label = h('label', {}, 'Name for today’s board');
      const input = h('input', { class: 'pf-games-name', maxlength: '24', autocomplete: 'nickname', value: name, required: 'required' });
      const button = h('button', { class: 'pf-games-start', type: 'button' }, 'Save score');
      const form = h('div'); form.append(label, h('br'), input, button); content.append(form);
      button.addEventListener('click', async () => {
        const displayName = input.value.trim().slice(0, 24);
        if (!displayName) { input.focus(); return; }
        button.disabled = true;
        try {
          const result = await request('/api/games/score', {
            method: 'POST', body: JSON.stringify({ playId, playerId, name: displayName, answers }),
          });
          try { localStorage.setItem('pf-games-name', displayName); } catch {}
          status.textContent = `You scored ${result.score}/10. ${result.message || 'Nice round.'}`;
          content.replaceChildren(h('p', {}, `Your score is on today’s board: ${result.score}/10.`));
          await loadBoard();
        } catch (error) { button.disabled = false; showError(error); }
      }, { once: true });
    } catch (error) { showError(error); }
  }

  const launch = h('button', { class: 'pf-games-start', type: 'button' }, 'Play today’s round');
  launch.addEventListener('click', () => { launch.remove(); void start(); }, { once: true });
  content.append(launch);
  status.textContent = 'Ten questions. One daily round.';
  void loadBoard();

  if (subscribeForm) {
    const email = subscribeForm.querySelector('input[type="email"]');
    const feedback = subscribeForm.querySelector('[data-games-subscribe-status]');
    const button = subscribeForm.querySelector('button[type="submit"]');
    subscribeForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      if (!email?.validity.valid) { email?.focus(); return; }
      button.disabled = true;
      feedback.textContent = 'Sending confirmation…';
      try {
        const response = await fetch(new URL('/api/subscribe', subscribeForm.dataset.api || api), {
          method: 'POST',
          headers: { accept: 'application/json', 'content-type': 'application/json' },
          body: JSON.stringify({ email: email.value.trim(), site: 'games.pit.world' }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok || !result.ok) throw new Error(result.error || 'Could not sign you up. Try again.');
        feedback.textContent = 'Check your inbox to confirm one daily game email.';
        subscribeForm.reset();
      } catch (error) {
        feedback.textContent = error.message || 'Could not sign you up. Try again.';
      } finally { button.disabled = false; }
    });
  }
}
