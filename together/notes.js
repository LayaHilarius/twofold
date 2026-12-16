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

// tidy names that come from folder names (apis → APIs)
const NICE = { Apis: 'APIs', Javascript: 'JavaScript', Css: 'CSS', Typescript: 'TypeScript', Dsa: 'DSA' };
const nice = (t) => String(t || '').split(' ').map((w) => NICE[w] || w).join(' ');
function tidy(d) {
  if (!d || !d.pages) return d;
  d.sections.forEach((s) => { s.name = nice(s.name); });
  d.pages.forEach((p) => { p.topic = nice(p.topic); });
  return d;
}

export function createNotes(ctx) {
  const { S, rec, save, render, esc, today, toast } = ctx;
  const N = { data: null, loading: false, err: null, view: 'home', sid: null, topic: null, back: null, deck: [], i: 0, flip: false, deckName: '', open: {}, fc: new Set() };
  try { const c = JSON.parse(localStorage.getItem(CACHE) || 'null'); if (c && c.pages) N.data = tidy(c); } catch { /* */ }

  function load(force) {
    if (N.loading || (N.data && !force && N.fetchedAt && Date.now() - N.fetchedAt < 10 * 60000)) return;
    N.loading = true;
    fetch(SRC, { cache: 'no-cache' }).then((r) => { if (!r.ok) throw new Error(r.status); return r.json(); })
      .then((d) => { N.data = tidy(d); N.err = null; N.fetchedAt = Date.now(); try { localStorage.setItem(CACHE, JSON.stringify(d)); } catch { /* full */ } })
      .catch((e) => { console.warn(e); N.err = 'offline'; N.fetchedAt = Date.now(); })
      .finally(() => { N.loading = false; if (S.tab === 'study') render(); });
  }

  const mine = () => ({ read: {}, cards: {}, ...((rec('notes') || {})[S.me] || {}) });
  const pages = () => (N.data ? N.data.pages : []);
    const cardsOf = (p) => p.cards.map((c) => ({ ...c, k: key(p.id + '|' + c.q), pid: p.id, title: p.title }));
  const isRead = (p) => !!mine().read[key(p.id)];
  function due() {
    const m = mine(); const t = today();
    return pages().filter(isRead).flatMap(cardsOf).filter((c) => { const s = m.cards[c.k]; return !s || s.due <= t; });
  }

  /* ---------------- views */
  // Notes live inside Study › Laya: subject cards → subtopic cards → one page per subtopic.
  const ICON = { 'system-design': '🏗️', dsa: '🧩', javascript: '🟨', react: '⚛️', 'frontend-system-design': '🖥️', css: '🎨', typescript: '🔷' };
  const sections = () => (N.data ? N.data.sections : []);
  const secName = (id) => (sections().find((s) => s.id === id) || { name: id }).name;
  const topicsOf = (sid) => [...new Set(pages().filter((p) => p.section === sid).map((p) => p.topic))];
  const topicPages = (sid, t) => pages().filter((p) => p.section === sid && p.topic === t);
  const bar = (d, l) => `<span class="bar thin"><i style="width:${l ? Math.round((d / l) * 100) : 0}%"></i></span>`;
  const loadingCard = () => `<section class="card center"><p class="muted small">${N.err ? 'Can’t load notes — check your internet.' : 'Loading notes…'}</p></section>`;

  const deep = () => !!N.data && N.view !== 'home';

  function home() {
    if (!N.data && !N.loading && !N.err) load();
    if (!N.data) return `<h2 class="nt-sec">Notes</h2>${loadingCard()}`;
    if (!N.fetchedAt && !N.loading) load();
    const d = due();
    return `<div class="row between nt-sechead"><h2 class="nt-sec">Notes</h2><button class="btn link small" data-act="nt" data-v="refresh">${N.loading ? 'Updating…' : '↻'}</button></div>
      ${d.length ? `<button class="card nt-due" data-act="nt" data-v="rev-due"><span class="grow"><b>🃏 ${d.length} flashcard${d.length > 1 ? 's' : ''} to revise</b><span class="small muted">From pages you’ve read</span></span><span class="btn primary small">Start</span></button>` : ''}
      <div class="nt-grid">${sections().map((s) => {
        const ps = pages().filter((p) => p.section === s.id); const r = ps.filter(isRead).length;
        return `<button class="nt-tile ${ps.length ? '' : 'empty'}" data-act="nt" data-v="subject" data-id="${esc(s.id)}">
          <span class="nt-ico">${ICON[s.id] || '📘'}</span><b>${esc(s.name)}</b>
          <span class="small muted">${ps.length ? `${topicsOf(s.id).length} topics · ${r}/${ps.length} read` : 'Notes come as you learn'}</span>
          ${ps.length ? bar(r, ps.length) : ''}</button>`; }).join('')}</div>`;
  }

  function view() {
    if (!N.data) return loadingCard();
    if (N.view === 'cards' && N.deck.length) return cardView();
    if (N.view === 'topic' && topicPages(N.sid, N.topic).length) return topicView();
    return subjectView();
  }

  function subjectView() {
    const sid = N.sid; const ts = topicsOf(sid);
    return `<div class="nt-page">
      <button class="btn link small" data-act="nt" data-v="home">‹ Study</button>
      <h2 class="nt-h1 serif">${ICON[sid] || '📘'} ${esc(secName(sid))}</h2>
      ${ts.length ? `<div class="nt-grid">${ts.map((t, i) => {
        const tp = topicPages(sid, t); const r = tp.filter(isRead).length;
        return `<button class="nt-tile ${r === tp.length ? 'done' : ''}" data-act="nt" data-v="topic" data-id="${esc(t)}">
          <span class="nt-num">${r === tp.length ? '✓' : i + 1}</span><b>${esc(t)}</b>
          <span class="small muted">${tp.length} part${tp.length > 1 ? 's' : ''} · ${r}/${tp.length} read</span>${bar(r, tp.length)}</button>`; }).join('')}</div>`
        : '<section class="card"><p class="muted">No notes here yet. They get added as you finish each video or course.</p></section>'}
      ${ts.length ? `<button class="btn wide mt" data-act="nt" data-v="rev-sub">🃏 All ${esc(secName(sid))} flashcards</button>` : ''}
    </div>`;
  }

  function topicView() {
    const sid = N.sid; const t = N.topic; const tp = topicPages(sid, t);
    const ts = topicsOf(sid); const i = ts.indexOf(t); const next = ts[i + 1]; const prev = ts[i - 1];
    const cards = tp.flatMap(cardsOf);
    return `<div class="nt-page">
      <button class="btn link small" data-act="nt" data-v="subject" data-id="${esc(sid)}">‹ ${esc(secName(sid))}</button>
      <div class="kicker mt">${esc(secName(sid))} · ${i + 1} of ${ts.length}</div>
      <h2 class="nt-h1 serif">${esc(t)}</h2>
      ${tp.length > 1 ? `<div class="nt-toc">${tp.map((p, j) => `<a href="#nt-${j}" class="chip small">${isRead(p) ? '✓ ' : ''}${esc(p.title)}</a>`).join('')}</div>` : ''}
      ${tp.map((p, j) => `<section class="nt-part" id="nt-${j}">
        <h3 class="nt-h2">${esc(p.title)}</h3>
        ${p.idea ? `<p class="nt-callout">${esc(p.idea)}</p>` : ''}
        <article class="nt-body">${p.html}</article>
        <button class="btn ${isRead(p) ? '' : 'primary'} small" data-act="nt" data-v="read" data-id="${esc(p.id)}">${isRead(p) ? '✓ Read' : 'Mark as read'}</button>
      </section>`).join('')}
      ${cards.length ? `<section class="card mt"><div class="row between"><h3 class="h2">Flashcards</h3><button class="btn link small" data-act="nt" data-v="rev-topic">Practise ›</button></div>
        ${cards.map((c) => `<button class="nt-fc" data-act="nt" data-v="fc" data-id="${c.k}"><span class="nt-fcq">${N.fc.has(c.k) ? '▾' : '▸'} ${esc(c.q)}</span>${N.fc.has(c.k) ? `<span class="nt-fca">${esc(c.a)}</span>` : ''}</button>`).join('')}</section>` : ''}
      <div class="row between mt">
        ${prev ? `<button class="btn link small" data-act="nt" data-v="topic" data-id="${esc(prev)}">‹ ${esc(prev)}</button>` : '<span></span>'}
        ${next ? `<button class="btn link small" data-act="nt" data-v="topic" data-id="${esc(next)}">${esc(next)} ›</button>` : ''}
      </div>
    </div>`;
  }

  function cardView() {
    const c = N.deck[N.i];
    return `<div class="nt-page">
      <div class="row between"><button class="btn link small" data-act="nt" data-v="stop">‹ Stop</button><span class="muted small">${esc(N.deckName)} · ${N.i + 1} / ${N.deck.length}</span></div>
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
    N.back = N.view === 'cards' ? N.back : N.view;
    N.deck = cards.sort(() => Math.random() - 0.5); N.i = 0; N.flip = false; N.deckName = name; N.view = 'cards';
    window.scrollTo(0, 0); render();
  }
  const go = (v) => { N.view = v; window.scrollTo(0, 0); render(); };
  function act(v, id) {
    if (v === 'fc') { N.fc.has(id) ? N.fc.delete(id) : N.fc.add(id); render(); return; }
    if (v === 'home') { go('home'); return; }
    if (v === 'subject') { N.sid = id; go('subject'); return; }
    if (v === 'topic') { N.topic = id; go('topic'); return; }
    if (v === 'stop') { N.deck = []; go(N.back || 'home'); return; }
    if (v === 'refresh') { load(true); render(); return; }
    if (v === 'read') {
      const k = key(id); const was = !!mine().read[k];
      save('notes', { [S.me]: { read: { [k]: was ? null : today() } } });
      if (!was) toast('Marked as read — its cards join your revision 🃏');
      return;
    }
    if (v === 'rev-due') { startDeck(due(), 'Due today'); return; }
    if (v === 'rev-sub') { startDeck(pages().filter((p) => p.section === N.sid).flatMap(cardsOf), secName(N.sid)); return; }
    if (v === 'rev-topic') { startDeck(topicPages(N.sid, N.topic).flatMap(cardsOf), N.topic); return; }
    if (v === 'flip') { if (!N.flip) { N.flip = true; render(); } return; }
    if (v === 'grade') {
      const c = N.deck[N.i]; const st = mine().cards[c.k] || { b: -1 };
      const b = id === '1' ? Math.min(st.b + 1, BOXES.length - 1) : 0;
      const days = id === '1' ? BOXES[b] : 1;
      const d = new Date(); d.setDate(d.getDate() + days);
      const dueOn = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      save('notes', { [S.me]: { cards: { [c.k]: { b, due: dueOn } } } });
      if (N.i + 1 < N.deck.length) { N.i++; N.flip = false; render(); } else { N.deck = []; toast('Deck done — gut gemacht! 🎉'); go(N.back || 'home'); }
    }
  }
  return { view, home, deep, act, load, dueCount: () => (N.data ? due().length : 0) };
}
