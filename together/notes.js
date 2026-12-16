// Notes — read study notes from the public GitHub repo LayaHilarius/study-notes
// (dist/notes.json, built from Markdown) and revise them as flashcards.
// The notes themselves are NOT stored in Firebase. Only each person's progress is:
// record "notes" → { laya: { read: { pageKey: date }, cards: { cardKey: { b, due } } }, abhi: {...} }
const SRC = 'https://raw.githubusercontent.com/LayaHilarius/study-notes/main/dist/notes.json';
const CACHE = 'zs_notes_v1';
const BOXES = [1, 3, 7, 14, 30, 60];

// short stable key (Firestore-safe) from any string
function key(s) {
  let h1 = 0x811c9dc5, h2 = 0x1b873593;
  for (let i = 0; i < s.length; i++) { const c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 16777619); h2 = Math.imul(h2 ^ c, 2246822507); }
  return 'k' + (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

export function createNotes(ctx) {
  const { S, rec, save, render, esc, today, toast } = ctx;
  const N = { data: null, loading: false, err: null, view: 'list', pid: null, deck: [], i: 0, flip: false, deckName: '', open: {}, fc: new Set() };
  try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && c.pages) N.data = c; } catch { /* */ }

  function load(force) {
    if (N.loading || (N.data && !force && N.fetchedAt && Date.now() - N.fetchedAt < 10 * 60000)) return;
    N.loading = true;
    fetch(SRC, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => { N.data = d; N.err = null; N.fetchedAt = Date.now(); try { localStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* full */ } })
      .catch((e) => { console.warn(e); N.err = 'offline'; })
      .finally(() => { N.loading = false; if (S.tab === 'notes') render(); });
  }

  const mine = () => ({ read: {}, cards: {}, ...((rec('notes') || {})[S.me] || {}) });
  const pages = () => (N.data ? N.data.pages : []);
  const page = (pid) => pages().find((p) => p.id === pid);
  const cardsOf = (p) => p.cards.map((c) => ({ ...c, k: key(p.id + '|' + c.q), pid: p.id, title: p.title }));
  const isRead = (p) => !!mine().read[key(p.id)];
  function due() {
    const m = mine(); const t = today();
    return pages().filter(isRead).flatMap(cardsOf).filter((c) => { const s = m.cards[c.k]; return !s || s.due <= t; });
  }

  /* ---------------- views */
  function view() {
    if (!N.data && !N.loading && !N.err) load();
    if (!N.data) return `<section class="card center"><div class="spinner" style="margin:10px auto"></div><p class="muted">${N.err ? 'Can’t load notes — check your internet.' : 'Loading notes…'}</p></section>`;
    if (N.view === 'page' && page(N.pid)) return pageView(page(N.pid));
    if (N.view === 'cards' && N.deck.length) return cardView();
    return listView();
  }

  function listView() {
    const d = due(); const all = pages(); const readN = all.filter(isRead).length;
    const secs = N.data.sections.filter((s) => all.some((p) => p.section === s.id));
    const out = [`<section class="card nt-hero">
      <div class="row between"><div><div class="kicker">Revise</div><div class="h2">${d.length ? `${d.length} card${d.length > 1 ? 's' : ''} due today` : 'Nothing due today'}</div></div>
      ${d.length ? `<button class="btn primary" data-act="nt" data-v="rev-due">Start</button>` : ''}</div>
      <p class="muted small">${readN} of ${all.length} pages read. Cards from pages you’ve read come back after 1, 3, 7, 14, 30 days.</p>
    </section>`];
    for (const s of secs) {
      const ps = all.filter((p) => p.section === s.id);
      const topics = [...new Set(ps.map((p) => p.topic))];
      out.push(`<h2 class="nt-sec">${esc(s.name)}</h2>`);
      for (const t of topics) {
        const tp = ps.filter((p) => p.topic === t); const done = tp.filter(isRead).length;
        const open = N.open[s.id + t] ?? done < tp.length;
        out.push(`<section class="card nt-topic">
          <button class="row between nt-thead" data-act="nt" data-v="toggle" data-id="${esc(s.id + t)}">
            <span class="h2">${esc(t)}</span><span class="muted small">${done}/${tp.length} ${open ? '▾' : '▸'}</span></button>
          ${open ? tp.map((p) => `<button class="nt-row" data-act="nt" data-v="open" data-id="${esc(p.id)}">
              <span class="nt-tick ${isRead(p) ? 'on' : ''}">${isRead(p) ? '✓' : ''}</span>
              <span class="grow"><span class="nt-title">${esc(p.title)}</span>${p.idea ? `<span class="muted small nt-idea">${esc(p.idea)}</span>` : ''}</span>
              <span class="muted">›</span></button>`).join('') : ''}
          ${open && tp.some((p) => p.cards.length) ? `<button class="btn link small" data-act="nt" data-v="rev-topic" data-id="${esc(s.id + '|' + t)}">🃏 Flashcards for ${esc(t)}</button>` : ''}
        </section>`);
      }
    }
    out.push(`<p class="muted small center">Notes come from github.com/LayaHilarius/study-notes · <button class="btn link small" data-act="nt" data-v="refresh">${N.loading ? 'Updating…' : 'Check for new notes'}</button></p>`);
    return out.join('');
  }

  function pageView(p) {
    const list = pages().filter((x) => x.section === p.section); const i = list.indexOf(p);
    const next = list[i + 1]; const prev = list[i - 1];
    const read = isRead(p);
    return `<div class="nt-page">
      <button class="btn link small" data-act="nt" data-v="list">‹ All notes</button>
      <div class="kicker mt">${esc(p.topic)}</div>
      <h2 class="nt-h1 serif">${esc(p.title)}</h2>
      ${p.idea ? `<p class="nt-callout">${esc(p.idea)}</p>` : ''}
      <article class="nt-body">${p.html}</article>
      ${p.cards.length ? `<section class="card"><div class="row between"><h3 class="h2">Flashcards</h3><button class="btn link small" data-act="nt" data-v="rev-page" data-id="${esc(p.id)}">Practise ›</button></div>
        ${p.cards.map((c, j) => `<button class="nt-fc" data-act="nt" data-v="fc" data-id="${j}"><span class="nt-fcq">${N.fc.has(p.id + j) ? '▾' : '▸'} ${esc(c.q)}</span>${N.fc.has(p.id + j) ? `<span class="nt-fca">${esc(c.a)}</span>` : ''}</button>`).join('')}</section>` : ''}
      <button class="btn ${read ? '' : 'primary'} wide big" data-act="nt" data-v="read" data-id="${esc(p.id)}">${read ? '✓ Read' : 'Mark as read'}</button>
      <div class="row between mt">
        ${prev ? `<button class="btn link small" data-act="nt" data-v="open" data-id="${esc(prev.id)}">‹ ${esc(prev.title)}</button>` : '<span></span>'}
        ${next ? `<button class="btn link small" data-act="nt" data-v="open" data-id="${esc(next.id)}">${esc(next.title)} ›</button>` : ''}
      </div>
    </div>`;
  }

  function cardView() {
    const c = N.deck[N.i];
    return `<div class="nt-page">
      <div class="row between"><button class="btn link small" data-act="nt" data-v="list">‹ Stop</button><span class="muted small">${esc(N.deckName)} · ${N.i + 1} / ${N.deck.length}</span></div>
      <section class="card nt-card" data-act="nt" data-v="flip">
        <div class="kicker">${esc(c.title)}</div>
        <p class="nt-q">${esc(c.q)}</p>
        ${N.flip ? `<hr><p class="nt-a">${esc(c.a)}</p>` : `<p class="muted small">Say the answer out loud, then tap to check.</p>`}
      </section>
      ${N.flip ? `<div class="duo"><button class="btn big nt-again" data-act="nt" data-v="grade" data-id="0">Again</button><button class="btn big primary" data-act="nt" data-v="grade" data-id="1">Got it ✓</button></div>`
        : `<button class="btn primary wide big" data-act="nt" data-v="flip">Show answer</button>`}
    </div>`;
  }

  /* ---------------- actions */
  function startDeck(cards, name) {
    if (!cards.length) { toast('No cards here yet'); return; }
    N.deck = cards.sort(() => Math.random() - 0.5); N.i = 0; N.flip = false; N.deckName = name; N.view = 'cards';
    window.scrollTo(0, 0); render();
  }
  function act(v, id) {
    if (v === 'fc') { const k = N.pid + id; N.fc.has(k) ? N.fc.delete(k) : N.fc.add(k); render(); return; }
    if (v === 'open') { N.view = 'page'; N.pid = id; window.scrollTo(0, 0); render(); return; }
    if (v === 'list') { N.view = 'list'; render(); return; }
    if (v === 'toggle') { N.open[id] = !(N.open[id] ?? true); render(); return; }
    if (v === 'refresh') { load(true); render(); return; }
    if (v === 'read') {
      const k = key(id); const was = !!mine().read[k];
      save('notes', { [S.me]: { read: { [k]: was ? null : today() } } });
      if (!was) toast('Marked as read — its cards join your revision 🃏');
      return;
    }
    if (v === 'rev-due') { startDeck(due(), 'Due today'); return; }
    if (v === 'rev-page') { const p = page(id); if (p) startDeck(cardsOf(p), p.title); return; }
    if (v === 'rev-topic') { const [s, t] = id.split('|'); startDeck(pages().filter((p) => p.section === s && p.topic === t).flatMap(cardsOf), t); return; }
    if (v === 'flip') { if (!N.flip) { N.flip = true; render(); } return; }
    if (v === 'grade') {
      const c = N.deck[N.i]; const st = mine().cards[c.k] || { b: -1 };
      const b = id === '1' ? Math.min(st.b + 1, BOXES.length - 1) : 0;
      const days = id === '1' ? BOXES[b] : 1;
      const d = new Date(); d.setDate(d.getDate() + days);
      const dueOn = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      save('notes', { [S.me]: { cards: { [c.k]: { b, due: dueOn } } } });
      if (N.i + 1 < N.deck.length) { N.i++; N.flip = false; render(); } else { N.view = 'list'; N.deck = []; toast('Deck done — gut gemacht! 🎉'); render(); }
    }
  }
  return { view, act, load, dueCount: () => (N.data ? due().length : 0) };
}
