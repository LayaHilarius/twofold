// Twofold Trips — a day-by-day trip planner for two.
// Same login, vault passphrase and end-to-end encryption as Twofold.
import { FIREBASE_CONFIG } from '../js/config.js';
import { LocalStore, FirebaseStore } from '../js/store.js';
import * as C from '../js/crypto.js';
import * as F from '../js/faceid.js';
import { parseItinerary, splitTime } from './parse.js';

const S = {
  store: null, user: null, meta: null, key: null, remembered: false,
  recs: new Map(), cache: new Map(), seq: 0, unsub: null, view: 'boot',
  names: { a: 'Me', b: 'Partner' }, photoURL: new Map(), pendingImport: null, loaded: false,
};
let P = null;   // planner collection (trips + days)
let PH = null;  // planner photos collection

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const LOOKS = [['matching', 'Matching'], ['snow', 'Snow-day'], ['cozy', 'Cozy'], ['dressy', 'Dressy']];
const EMOJIS = ['🏔️', '🏖️', '🏝️', '🏙️', '🌲', '⛩️', '🕌', '🏕️', '🚗', '✈️', '🚆', '❄️', '🌸', '🎒'];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function newId() { return crypto.randomUUID ? crypto.randomUUID() : C.toB64(C.randomBytes(15)).replace(/[+/=]/g, 'x'); }
function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function parseDate(s) { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); }
function addDays(s, n) {
  if (!s) return '';
  const d = parseDate(s); d.setDate(d.getDate() + n);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function fmt(s, opts) { return s ? parseDate(s).toLocaleDateString('en-IN', opts) : ''; }
const fmtShort = (s) => fmt(s, { day: 'numeric', month: 'short' });
const fmtDay = (s) => fmt(s, { weekday: 'short', day: 'numeric', month: 'short' });
function daysUntil(s) { return Math.round((parseDate(s) - parseDate(todayStr())) / 86400000); }
function toast(msg) {
  $toast.textContent = msg; $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 2400);
}
function pad2(n) { return String(n).padStart(2, '0'); }
// Turn emails and phone numbers in already-escaped text into links
function linkify(escaped) {
  return escaped
    .replace(/([\w.+-]+@[\w-]+\.[\w.]+)/g, '<a href="mailto:$1">$1</a>')
    .replace(/(\+?\d[\d\s-]{8,}\d)/g, (m) => `<a href="tel:${m.replace(/[^\d+]/g, '')}">${m}</a>`);
}
function mapLink(place, trip) {
  const q = encodeURIComponent([place, trip && trip.destination].filter(Boolean).join(', '));
  return `https://maps.apple.com/?q=${q}`;
}

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */
const trips = () => [...S.recs.values()].filter((r) => r.kind === 'trip')
  .sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
const daysOf = (tripId) => [...S.recs.values()].filter((r) => r.kind === 'day' && r.tripId === tripId)
  .sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

async function save(obj, quiet) {
  obj.id = obj.id || newId();
  obj.updatedAt = Date.now();
  const enc = await C.encryptJSON(S.key, obj, obj.id);
  S.cache.set(obj.id, { ct: enc.ct, obj });
  S.recs.set(obj.id, obj);
  if (!quiet) render();
  P.put({ id: obj.id, ...enc, updatedAt: obj.updatedAt }).catch((e) => syncError(e));
  return obj;
}
function removeRec(id) {
  S.recs.delete(id); S.cache.delete(id);
  P.remove(id).catch((e) => syncError(e));
}
function syncError(e) {
  if (e && e.code === 'permission-denied') return renderRulesNeeded();
  toast(`Not saved: ${(e && (e.code || e.message)) || e}`);
}

async function onRaw(raw) {
  const seq = ++S.seq;
  const next = new Map();
  for (const r of raw) {
    const c = S.cache.get(r.id);
    if (c && c.ct === r.ct) { next.set(r.id, c.obj); continue; }
    try {
      const obj = await C.decryptJSON(S.key, r, r.id);
      obj.id = r.id;
      S.cache.set(r.id, { ct: r.ct, obj });
      next.set(r.id, obj);
    } catch { /* not ours / corrupted */ }
    if (!S.key) return;
  }
  if (seq !== S.seq || !S.key) return;
  S.recs = next;
  S.loaded = true;
  if (S.pendingImport) { const p = S.pendingImport; S.pendingImport = null; importSheet(p); }
  render();
}

/* ------------------------------------------------------------------ */
/* Boot, auth, vault (same vault as Twofold)                            */
/* ------------------------------------------------------------------ */
async function boot() {
  gateMsg('Opening…', true);
  readImportFromHash();
  S.store = FIREBASE_CONFIG ? new FirebaseStore(FIREBASE_CONFIG) : new LocalStore();
  try { await S.store.init(); } catch {
    return gateMsg('Couldn’t load. Check your internet and try again.', false, true);
  }
  S.store.onAuth((user) => {
    S.user = user;
    if (!user) { clearSession(); renderLogin(); return; }
    afterAuth();
  });
}

async function afterAuth() {
  gateMsg('Checking your vault…', true);
  try { S.meta = await S.store.getMeta(); } catch (e) {
    if (e && e.code === 'permission-denied') return gate(`<h1>Not allowed</h1><p class="muted center">This account isn’t on Twofold’s allow-list.</p>${signOutBtn()}`);
    return gateMsg(e.message || String(e), false, true);
  }
  if (!S.meta) return gate(`<h1>Set up Twofold first</h1><p class="muted center">Open the Twofold app and create your vault, then come back here.</p><a class="btn primary" href="../">Open Twofold</a>`);
  const k = await C.loadRememberedKey();
  if (k && await C.checkVerifier(k, S.meta.verifier)) { S.remembered = true; return openVault(k); }
  renderUnlock();
}

async function openVault(key) {
  S.key = key;
  P = S.store.col('planner');
  PH = S.store.col('plannerPhotos');
  S.view = 'main';
  try {
    const rec = await S.store.getItem('settings');
    if (rec) { const s = await C.decryptJSON(key, rec, 'settings'); if (s && s.names) S.names = { ...S.names, ...s.names }; }
  } catch { /* names are optional */ }
  render();
  S.unsub = P.subscribe(onRaw, (e) => syncError(e));
}

function clearSession() {
  if (S.unsub) { try { S.unsub(); } catch { /* ignore */ } }
  S.unsub = null; S.key = null; S.recs = new Map(); S.cache = new Map(); S.seq++; S.loaded = false;
  S.photoURL.forEach((u) => URL.revokeObjectURL(u)); S.photoURL.clear();
  closeSheet();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { S.hiddenAt = Date.now(); return; }
  if (S.key && !S.remembered && S.hiddenAt && Date.now() - S.hiddenAt > 3 * 60 * 1000) { clearSession(); renderUnlock(); }
});

/* ---------- gate screens ---------- */
const LOGO = '<div class="logo">🏔️</div>';
function gate(inner) { S.view = 'gate'; $app.innerHTML = `<div class="gate">${LOGO}${inner}</div>`; }
function gateMsg(msg, spin, retry) {
  gate(`<p class="muted center">${esc(msg)}</p>${spin ? '<div class="spinner"></div>' : ''}${retry ? '<button class="btn primary" data-act="reload">Try again</button>' : ''}`);
}
function signOutBtn() { return S.store && S.store.mode === 'firebase' ? '<button class="btn link" data-act="signout">Sign out</button>' : ''; }

function renderLogin(err = '') {
  gate(`
    <h1>Twofold Trips</h1>
    <p class="muted center">Sign in with your Twofold account.</p>
    <form class="stack" id="auth-form">
      <input class="input" name="email" type="email" placeholder="Email" autocomplete="username" required>
      <input class="input" name="pw" type="password" placeholder="Password" autocomplete="current-password" required>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn primary" type="submit">Sign in</button>
    </form>`);
  const f = document.getElementById('auth-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    try { await S.store.signIn(f.email.value.trim(), f.pw.value); }
    catch (er) { renderLogin(/invalid|wrong|not-found/.test(er.code || '') ? 'Email or password is wrong.' : (er.message || 'Sign-in failed.')); }
  };
}

function renderUnlock(err = '') {
  const face = !!F.faceInfo();
  gate(`
    <h1>Unlock</h1>
    ${face ? '<button class="btn primary" data-act="face-unlock">Unlock with Face ID</button>' : ''}
    <p class="muted center">${face ? 'or enter' : 'Enter'} your Twofold vault passphrase.</p>
    <form class="stack" id="unlock-form">
      <input class="input" name="p" type="password" placeholder="Vault passphrase" required autocomplete="current-password">
      <label class="check"><input type="checkbox" name="remember" checked> Keep unlocked on this iPhone</label>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn ${face ? '' : 'primary'}" type="submit">Unlock</button>
    </form>
    ${signOutBtn()}`);
  const f = document.getElementById('unlock-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const p = f.p.value, remember = f.remember.checked;
    gateMsg('Unlocking…', true);
    const key = await C.deriveKey(p, S.meta.salt, S.meta.iterations || C.ITERATIONS);
    if (!(await C.checkVerifier(key, S.meta.verifier))) return renderUnlock('That passphrase doesn’t match.');
    S.remembered = remember ? await C.rememberKey(key) : false;
    openVault(key);
  };
}

function renderRulesNeeded() {
  clearSession();
  gate(`<h1>One more step</h1>
    <p class="muted center">Firebase doesn’t allow the trip planner yet. Paste the updated <b>firestore.rules</b> into Firebase → Firestore → Rules and click Publish, then reopen this page.</p>
    <button class="btn primary" data-act="reload">I’ve published them</button>`);
}

/* ------------------------------------------------------------------ */
/* Routing: #/  ·  #/t/<tripId>/<page>  (page 0 = overview, 1..n = days) */
/* ------------------------------------------------------------------ */
function route() {
  const m = location.hash.match(/^#\/t\/([^/]+)(?:\/(\d+))?/);
  return m ? { tripId: m[1], page: Number(m[2] || 0) } : { tripId: null, page: 0 };
}
function go(tripId, page = 0) {
  const h = tripId ? `#/t/${tripId}/${page}` : '#/';
  if (location.hash !== h) location.hash = h; else render();
}
window.addEventListener('hashchange', () => { if (!readImportFromHash()) { render(); window.scrollTo(0, 0); } });

function render() {
  if (S.view !== 'main' || !S.key) return;
  if (!S.loaded) { $app.innerHTML = '<div class="gate"><div class="spinner"></div></div>'; return; }
  const { tripId, page } = route();
  const trip = tripId && S.recs.get(tripId);
  if (!trip) { $app.innerHTML = viewTrips(); return; }
  const days = daysOf(trip.id);
  const pg = Math.min(page, days.length);
  $app.innerHTML = `
    <div class="shell">
      ${topbar(trip, days, pg)}
      <main id="view" class="page">${pg === 0 ? viewOverview(trip, days) : viewDay(trip, days[pg - 1], pg, days.length)}</main>
    </div>`;
  const chip = document.querySelector('.chips .on');
  if (chip) chip.scrollIntoView({ inline: 'center', block: 'nearest' });
  hydratePhotos();
}

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */
function viewTrips() {
  const list = trips();
  const upcoming = list.filter((t) => !t.start || daysUntil(addDays(t.start, Math.max(0, daysOf(t.id).length - 1))) >= 0);
  const past = list.filter((t) => !upcoming.includes(t)).reverse();
  const card = (t) => {
    const n = daysOf(t.id).length;
    const d = t.start ? daysUntil(t.start) : null;
    return `<a class="tripcard" href="#/t/${t.id}/0">
      <span class="tc-emoji">${esc(t.emoji || '🧳')}</span>
      <span class="tc-body"><span class="tc-name">${esc(t.name)}</span>
        <span class="tc-sub">${esc(t.destination || '')}${t.start ? ` · ${fmtShort(t.start)} – ${fmtShort(addDays(t.start, Math.max(0, n - 1)))}` : ''} · ${n} day${n === 1 ? '' : 's'}</span></span>
      ${d != null && d > 0 ? `<span class="tc-count"><b>${d}</b>days to go</span>` : d === 0 ? '<span class="tc-count"><b>🎉</b>today</span>' : ''}
    </a>`;
  };
  return `
    <div class="home">
      <header class="hometop"><div><p class="kicker">Twofold</p><h1 class="serif">Our trips</h1></div>
        <a class="btn small ghost" href="../">‹ Money</a></header>
      ${upcoming.length ? upcoming.map(card).join('') : '<div class="empty"><p>No trips yet</p><p class="muted small">Create one, or paste an itinerary from your travel agent.</p></div>'}
      <button class="btn primary wide" data-act="trip-new">+ New trip</button>
      ${past.length ? `<h2 class="sec">Past trips</h2>${past.map(card).join('')}` : ''}
    </div>`;
}

function topbar(trip, days, pg) {
  return `
    <header class="topbar">
      <div class="tb-row">
        <a class="back" href="#/">‹ Trips</a>
        <span class="tb-title">${esc(trip.emoji || '')} ${esc(trip.name)}</span>
        <span class="tb-spacer"></span>
      </div>
      <nav class="chips">
        <a class="chip ${pg === 0 ? 'on' : ''}" href="#/t/${trip.id}/0">Overview</a>
        ${days.map((d, i) => `<a class="chip ${pg === i + 1 ? 'on' : ''}" href="#/t/${trip.id}/${i + 1}">
          <b>Day ${i + 1}</b>${trip.start ? `<span>${fmtShort(addDays(trip.start, i))}</span>` : ''}</a>`).join('')}
      </nav>
    </header>`;
}

function viewOverview(trip, days) {
  const n = days.length;
  const end = trip.start ? addDays(trip.start, Math.max(0, n - 1)) : '';
  const d = trip.start ? daysUntil(trip.start) : null;
  const todos = days.flatMap((x) => x.todos || []);
  const done = todos.filter((t) => t.done).length;
  // group consecutive nights at the same stay
  const stays = [];
  days.forEach((x, i) => {
    const s = (x.stay || '').trim();
    if (!s) return;
    const last = stays[stays.length - 1];
    if (last && last.name === s && last.to === i - 1) last.to = i; else stays.push({ name: s, from: i, to: i });
  });
  return `
    <section class="hero">
      <p class="kicker">${esc(trip.destination || 'Trip')}</p>
      <h1 class="serif big">${esc(trip.name)}</h1>
      <p class="muted">${trip.start ? `${fmt(trip.start, { weekday: 'short', day: 'numeric', month: 'long' })} – ${fmt(end, { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })}` : 'No dates yet'} · ${n} day${n === 1 ? '' : 's'}</p>
      ${d != null && d > 0 ? `<p class="countdown">${d} days to go</p>` : d === 0 ? '<p class="countdown">Starts today ✨</p>' : ''}
    </section>

    ${todos.length ? `<section class="card">
      <div class="row-between"><span class="label">To-dos across the trip</span><b>${done}/${todos.length}</b></div>
      <span class="bar"><span style="width:${(done / todos.length) * 100}%"></span></span>
    </section>` : ''}

    <h2 class="sec">Days</h2>
    <section class="card list">
      ${days.map((x, i) => `
        <a class="dayrow" href="#/t/${trip.id}/${i + 1}">
          <span class="dr-num">${pad2(i + 1)}</span>
          <span class="dr-body"><span class="dr-title">${esc(x.title || `Day ${i + 1}`)}</span>
            <span class="dr-sub">${trip.start ? fmtDay(addDays(trip.start, i)) : ''}${x.stay ? ` · 🛏 ${esc(x.stay)}` : ''}</span></span>
          <span class="dr-go">›</span>
        </a>`).join('')}
    </section>
    <button class="btn wide" data-act="day-add" data-trip="${trip.id}" data-after="${n}">+ Add a day</button>

    ${stays.length ? `<h2 class="sec">Where we’re staying</h2>
      <section class="card list">${stays.map((s) => `
        <div class="srow"><span>🛏</span><span class="grow"><b>${esc(s.name)}</b>
          <span class="muted small">${trip.start ? `${fmtShort(addDays(trip.start, s.from))}${s.to > s.from ? ` – ${fmtShort(addDays(trip.start, s.to + 1))}` : ` – ${fmtShort(addDays(trip.start, s.from + 1))}`}` : `Day ${s.from + 1}${s.to > s.from ? `–${s.to + 1}` : ''}`}</span></span></div>`).join('')}
      </section>` : ''}

    <div class="sec-head"><h2 class="sec">Trip details</h2><button class="edit" data-act="trip-edit" data-trip="${trip.id}">Edit</button></div>
    <section class="card">${trip.info ? `<p class="prewrap">${linkify(esc(trip.info))}</p>` : '<p class="muted small">Package, bookings, contacts, PNRs… tap Edit.</p>'}</section>

    <div class="pager">
      <span></span>
      ${n ? `<a class="btn primary" href="#/t/${trip.id}/1">Start with Day 1 ›</a>` : ''}
    </div>`;
}

function viewDay(trip, day, pg, total) {
  const date = trip.start ? addDays(trip.start, pg - 1) : '';
  const plan = day.plan || [];
  const places = day.places || [];
  const todos = day.todos || [];
  const look = day.look || [];
  const outfit = (who) => {
    const o = (day.outfits || {})[who] || {};
    const photos = o.photos || [];
    return `
      <div class="outfit">
        <p class="who"><span class="dot dot-${who}"></span>${esc(S.names[who])}</p>
        <div class="pgrid">
          ${photos.map((p) => `<button class="ph" data-act="photo-view" data-day="${day.id}" data-who="${who}" data-pid="${p.id}"><img data-pid="${p.id}" alt="Outfit photo"></button>`).join('')}
          <label class="ph add"><span>＋</span><small>Photo</small><input type="file" accept="image/*" multiple hidden data-upload="1" data-day="${day.id}" data-who="${who}"></label>
        </div>
        <button class="onote ${o.note ? '' : 'muted'}" data-act="outfit-note" data-day="${day.id}" data-who="${who}">${o.note ? esc(o.note) : '+ What I’m wearing'}</button>
      </div>`;
  };
  const sec = (title, act, extra = '') => `<div class="sec-head"><h2 class="sec">${title}</h2>${act ? `<button class="edit" data-act="${act}" data-day="${day.id}">Edit</button>` : ''}${extra}</div>`;

  return `
    <section class="hero day">
      <p class="kicker">Day ${pad2(pg)}${date ? ` · ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}` : ''}</p>
      <h1 class="serif big">${esc(day.title || `Day ${pg}`)}</h1>
      <button class="edit corner" data-act="day-edit" data-day="${day.id}">Edit</button>
    </section>

    <button class="stay ${day.stay ? '' : 'empty-stay'}" data-act="day-edit" data-day="${day.id}">
      <span class="stay-ico">🛏</span>
      <span class="grow"><span class="label">Tonight</span><b>${day.stay ? esc(day.stay) : 'Add where you’re staying'}</b></span>
    </button>

    ${day.headsup ? `<section class="headsup"><b>Heads-up</b><p>${esc(day.headsup)}</p></section>` : ''}

    ${sec('Plan', 'plan-edit')}
    ${plan.length ? `<ol class="timeline ${plan.some((p) => p.time) ? '' : 'no-times'}">${plan.map((p) => `
      <li><span class="t-time">${esc(p.time || '')}</span><span class="t-dot"></span><span class="t-text">${esc(p.text)}</span></li>`).join('')}</ol>`
      : '<div class="empty small-empty"><p class="muted small">Nothing planned yet. Tap Edit.</p></div>'}

    ${sec('Places to cover', 'places-edit')}
    ${places.length ? `<section class="card list">${places.map((p) => `
      <div class="prow ${p.done ? 'done' : ''}">
        <button class="tick" data-act="place-toggle" data-day="${day.id}" data-id="${p.id}" aria-label="Visited">${p.done ? '✓' : ''}</button>
        <span class="grow"><span class="p-name">${esc(p.name)}</span>${p.note ? `<span class="muted small">${esc(p.note)}</span>` : ''}</span>
        <a class="maplink" href="${mapLink(p.name, trip)}" target="_blank" rel="noopener">Map</a>
      </div>`).join('')}</section>`
      : '<div class="empty small-empty"><p class="muted small">No places yet. Tap Edit.</p></div>'}

    <div class="sec-head"><h2 class="sec">What we’re wearing</h2></div>
    <section class="card">
      <div class="looks">${LOOKS.map(([k, l]) => `<button class="look ${look.includes(k) ? 'on' : ''}" data-act="look" data-day="${day.id}" data-look="${k}">${l}</button>`).join('')}</div>
      <div class="outfits">${outfit('a')}${outfit('b')}</div>
    </section>

    ${sec('To-do')}
    <section class="card list">
      ${todos.map((t) => `
        <div class="prow ${t.done ? 'done' : ''}">
          <button class="tick" data-act="todo-toggle" data-day="${day.id}" data-id="${t.id}" aria-label="Done">${t.done ? '✓' : ''}</button>
          <span class="grow p-name">${esc(t.text)}</span>
          <button class="x" data-act="todo-del" data-day="${day.id}" data-id="${t.id}" aria-label="Remove">×</button>
        </div>`).join('')}
      <form class="todo-add" data-day="${day.id}"><input class="input" name="text" placeholder="Add a to-do" maxlength="160" autocomplete="off"><button class="btn small" type="submit">Add</button></form>
    </section>

    ${sec('Notes', 'notes-edit')}
    <section class="card">${day.notes ? `<p class="prewrap">${linkify(esc(day.notes))}</p>` : '<p class="muted small">Food to try, booking numbers, reminders…</p>'}</section>

    <div class="pager">
      <a class="btn" href="#/t/${trip.id}/${pg - 1}">‹ ${pg === 1 ? 'Overview' : `Day ${pg - 1}`}</a>
      ${pg < total ? `<a class="btn primary" href="#/t/${trip.id}/${pg + 1}">Day ${pg + 1} ›</a>` : '<span class="muted small">Last day 🏁</span>'}
    </div>
    <div class="dayfoot">
      <button class="btn link small" data-act="day-add" data-trip="${trip.id}" data-after="${pg}">+ Add a day after this</button>
      <button class="btn link small danger" data-act="day-del" data-day="${day.id}">Delete this day</button>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Photos (compressed on the phone, encrypted, synced)                  */
/* ------------------------------------------------------------------ */
async function compress(file) {
  let src;
  try { src = await createImageBitmap(file); } catch {
    const url = URL.createObjectURL(file);
    src = new Image(); src.src = url; await src.decode(); URL.revokeObjectURL(url);
  }
  const encode = (max, q) => {
    const s = Math.min(1, max / Math.max(src.width, src.height));
    const c = document.createElement('canvas');
    c.width = Math.round(src.width * s); c.height = Math.round(src.height * s);
    c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, 'image/jpeg', q));
  };
  let blob = await encode(1400, 0.78);
  if (blob.size > 520000) blob = await encode(1100, 0.68);
  if (blob.size > 520000) blob = await encode(900, 0.6);
  if (src.close) src.close();
  return new Uint8Array(await blob.arrayBuffer());
}

async function uploadPhotos(dayId, who, files) {
  if (!files.length) return;
  toast(`Adding ${files.length} photo${files.length === 1 ? '' : 's'}…`);
  const added = [];
  for (const f of files) {
    try {
      const bytes = await compress(f);
      const pid = newId();
      const enc = await C.encryptBytes(S.key, bytes, pid);
      await PH.put({ id: pid, ...enc, updatedAt: Date.now() });
      S.photoURL.set(pid, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
      added.push({ id: pid });
    } catch (e) {
      if (e && e.code === 'permission-denied') return renderRulesNeeded();
      toast(`A photo couldn’t be added: ${e.message || e}`);
    }
  }
  const day = S.recs.get(dayId);
  if (!day || !added.length) return;
  const outfits = { ...(day.outfits || {}) };
  const o = { ...(outfits[who] || {}) };
  o.photos = [...(o.photos || []), ...added];
  outfits[who] = o;
  await save({ ...day, outfits });
  toast('Photo added');
}

async function photoURL(pid) {
  if (S.photoURL.has(pid)) return S.photoURL.get(pid);
  const rec = await PH.get(pid);
  if (!rec) return null;
  const bytes = await C.decryptBytes(S.key, rec, pid);
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  S.photoURL.set(pid, url);
  return url;
}

function hydratePhotos() {
  document.querySelectorAll('img[data-pid]').forEach(async (img) => {
    try { const u = await photoURL(img.dataset.pid); if (u) img.src = u; else img.closest('.ph').classList.add('missing'); }
    catch { img.closest('.ph').classList.add('missing'); }
  });
}

/* ------------------------------------------------------------------ */
/* Sheets                                                              */
/* ------------------------------------------------------------------ */
function openSheet(title, body) {
  $sheet.innerHTML = `
    <div class="backdrop" data-act="close-sheet"></div>
    <div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <header><button class="btn link" data-act="close-sheet">Cancel</button><h3>${esc(title)}</h3><span style="width:56px"></span></header>
      <div class="panel-body">${body}</div>
    </div>`;
  $sheet.classList.add('open');
  document.body.classList.add('noscroll');
}
function closeSheet() { $sheet.classList.remove('open'); $sheet.innerHTML = ''; document.body.classList.remove('noscroll'); }

// fields: [{ name, label, type: text|date|number|textarea|emoji, placeholder, hint, rows }]
function formSheet({ title, fields, values = {}, submit = 'Save', onSubmit, danger }) {
  const input = (f) => {
    const v = values[f.name] ?? '';
    if (f.type === 'textarea') return `<textarea class="input" name="${f.name}" rows="${f.rows || 4}" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
    if (f.type === 'emoji') return `<div class="emojis">${EMOJIS.map((e) => `<label><input type="radio" name="${f.name}" value="${e}" ${v === e ? 'checked' : ''}><span>${e}</span></label>`).join('')}</div>`;
    return `<input class="input" type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" ${f.type === 'number' ? 'inputmode="numeric" min="1" max="60"' : ''} ${f.required ? 'required' : ''}>`;
  };
  openSheet(title, `
    <form id="sheet-form" class="stack">
      ${fields.map((f) => `<div class="field"><label class="lbl">${esc(f.label)}</label>${input(f)}${f.hint ? `<p class="hint">${esc(f.hint)}</p>` : ''}</div>`).join('')}
      <button class="btn primary" type="submit">${esc(submit)}</button>
      ${danger ? `<button class="btn link danger" type="button" id="sheet-danger">${esc(danger.label)}</button>` : ''}
    </form>`);
  const form = document.getElementById('sheet-form');
  form.onsubmit = async (e) => {
    e.preventDefault();
    const out = {};
    fields.forEach((f) => { const el = form.elements[f.name]; out[f.name] = el ? String(el.value).trim() : ''; });
    form.querySelector('button[type=submit]').disabled = true;
    await onSubmit(out);
    closeSheet();
  };
  if (danger) document.getElementById('sheet-danger').onclick = async () => {
    if (confirm(danger.confirm)) { await danger.run(); closeSheet(); }
  };
}

/* ---------- trip ---------- */
function tripSheet(trip) {
  const isNew = !trip;
  formSheet({
    title: isNew ? 'New trip' : 'Edit trip',
    values: trip || { emoji: '🏔️', days: 4 },
    fields: [
      { name: 'name', label: 'Trip name', placeholder: 'Manali & Kasol', required: true },
      { name: 'destination', label: 'Where', placeholder: 'Himachal Pradesh' },
      { name: 'start', label: 'First day', type: 'date' },
      ...(isNew ? [{ name: 'days', label: 'Number of days', type: 'number' }] : []),
      { name: 'emoji', label: 'Icon', type: 'emoji' },
      { name: 'info', label: 'Trip details', type: 'textarea', rows: 5, placeholder: 'Package, price, hotel list, agent contacts, PNRs…' },
      ...(isNew ? [{ name: 'itinerary', label: 'Paste itinerary (optional)', type: 'textarea', rows: 6,
        placeholder: 'Day 01 | Arrival… • … Day 02 | …', hint: 'Paste the day-wise plan from your travel agent. Days, stays, places and warnings are filled in for you.' }] : []),
    ],
    submit: isNew ? 'Create trip' : 'Save',
    onSubmit: async (v) => {
      if (!isNew) { await save({ ...trip, name: v.name, destination: v.destination, start: v.start, emoji: v.emoji || trip.emoji, info: v.info }); return; }
      const parsed = v.itinerary ? parseItinerary(v.itinerary) : [];
      const count = Math.max(parsed.length, Math.min(60, Math.max(1, Number(v.days) || 1)));
      const t = await save({ kind: 'trip', name: v.name, destination: v.destination, start: v.start, emoji: v.emoji || '🧳', info: v.info }, true);
      for (let i = 0; i < count; i++) {
        const p = parsed[i] || {};
        await save(blankDay(t.id, i, {
          title: p.title || '',
          stay: p.stay || '',
          headsup: p.headsup || '',
          plan: (p.plan || []).map((x) => ({ id: newId(), ...splitTime(x) })),
          places: (p.places || []).map((name) => ({ id: newId(), name, note: '', done: false })),
        }), true);
      }
      if (parsed.length) toast(`Filled in ${parsed.length} days from the itinerary`);
      go(t.id, 0);
    },
    danger: isNew ? null : {
      label: 'Delete this trip', confirm: 'Delete this trip and all its days and photos? This can’t be undone.',
      run: async () => {
        for (const d of daysOf(trip.id)) { deletePhotos(d); removeRec(d.id); }
        removeRec(trip.id);
        go(null);
      },
    },
  });
}

function blankDay(tripId, order, extra = {}) {
  return { kind: 'day', tripId, order, title: '', stay: '', headsup: '', plan: [], places: [], todos: [], notes: '', look: [], outfits: { a: { photos: [], note: '' }, b: { photos: [], note: '' } }, ...extra };
}
function deletePhotos(day) {
  ['a', 'b'].forEach((w) => (((day.outfits || {})[w] || {}).photos || []).forEach((p) => PH.remove(p.id).catch(() => {})));
}

async function renumber(tripId) {
  const ds = daysOf(tripId);
  for (let i = 0; i < ds.length; i++) if (ds[i].order !== i) await save({ ...ds[i], order: i }, true);
}

/* ---------- day editors ---------- */
const dayOf = (id) => S.recs.get(id);

function dayEditSheet(day) {
  formSheet({
    title: 'Edit day',
    values: day,
    fields: [
      { name: 'title', label: 'Title', placeholder: 'Solang Valley & Atal Tunnel' },
      { name: 'stay', label: 'Staying tonight', placeholder: 'Hotel name · room type' },
      { name: 'headsup', label: 'Heads-up', type: 'textarea', rows: 3, placeholder: 'Roads may close after snowfall…' },
    ],
    onSubmit: (v) => save({ ...dayOf(day.id), ...v }),
  });
}

function planSheet(day) {
  const text = (day.plan || []).map((p) => (p.time ? `${p.time} ${p.text}` : p.text)).join('\n');
  formSheet({
    title: 'Plan for the day',
    values: { plan: text },
    fields: [{ name: 'plan', label: 'One item per line', type: 'textarea', rows: 10, placeholder: '07:30 Breakfast\n08:30 Leave for Solang Valley\nLunch at a dhaba', hint: 'Start a line with a time (e.g. 08:30) to show it on the timeline.' }],
    onSubmit: (v) => save({ ...dayOf(day.id), plan: v.plan.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => ({ id: newId(), ...splitTime(l) })) }),
  });
}

function placesSheet(day) {
  const old = day.places || [];
  const text = old.map((p) => (p.note ? `${p.name} — ${p.note}` : p.name)).join('\n');
  formSheet({
    title: 'Places to cover',
    values: { places: text },
    fields: [{ name: 'places', label: 'One place per line', type: 'textarea', rows: 10, placeholder: 'Hadimba Devi Temple\nMall Road — try the momos', hint: 'Add a note after a dash ( — ). Each place gets a Map button.' }],
    onSubmit: (v) => {
      const places = v.places.split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
        const [name, ...rest] = l.split(/\s+[—–-]\s+/);
        const prev = old.find((p) => p.name.toLowerCase() === name.trim().toLowerCase());
        return { id: prev ? prev.id : newId(), name: name.trim(), note: rest.join(' — ').trim(), done: prev ? prev.done : false };
      });
      return save({ ...dayOf(day.id), places });
    },
  });
}

function notesSheet(day) {
  formSheet({
    title: 'Notes', values: day,
    fields: [{ name: 'notes', label: 'Notes for this day', type: 'textarea', rows: 10 }],
    onSubmit: (v) => save({ ...dayOf(day.id), notes: v.notes }),
  });
}

function outfitNoteSheet(day, who) {
  const o = (day.outfits || {})[who] || {};
  formSheet({
    title: `${S.names[who]}’s outfit`, values: { note: o.note || '' },
    fields: [{ name: 'note', label: 'What I’m wearing', type: 'textarea', rows: 4, placeholder: 'Beige puffer, white beanie, brown snow boots' }],
    onSubmit: (v) => {
      const d = dayOf(day.id);
      const outfits = { ...(d.outfits || {}) };
      outfits[who] = { ...(outfits[who] || {}), note: v.note };
      return save({ ...d, outfits });
    },
  });
}

function photoViewer(day, who, pid) {
  openSheet(`${S.names[who]}’s outfit`, `
    <div class="viewer"><img id="viewer-img" alt="Outfit photo"></div>
    <div class="stack"><button class="btn link danger" data-act="photo-del" data-day="${day.id}" data-who="${who}" data-pid="${pid}">Delete photo</button></div>`);
  photoURL(pid).then((u) => { const i = document.getElementById('viewer-img'); if (i && u) i.src = u; });
}

/* ---------- private import link (#import=…) ---------- */
function readImportFromHash() {
  const m = location.hash.match(/^#import=([A-Za-z0-9_-]+)/);
  if (!m) return false;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    const json = new TextDecoder().decode(C.fromB64(b64 + '==='.slice((b64.length + 3) % 4)));
    S.pendingImport = JSON.parse(json);
  } catch { toast('That import link is broken'); }
  history.replaceState(null, '', location.pathname + '#/');
  if (S.pendingImport && S.loaded) { const p = S.pendingImport; S.pendingImport = null; importSheet(p); }
  return true;
}

function importSheet(data) {
  if (!data || !data.trip || !Array.isArray(data.days)) return toast('That import link is broken');
  const exists = trips().find((t) => t.name === data.trip.name && t.start === data.trip.start);
  openSheet('Add trip', `
    <div class="stack">
      <p class="big-emoji">${esc(data.trip.emoji || '🧳')}</p>
      <p><b>${esc(data.trip.name)}</b><br><span class="muted">${esc(data.trip.destination || '')}${data.trip.start ? ` · from ${fmtShort(data.trip.start)}` : ''} · ${data.days.length} days</span></p>
      ${exists ? '<p class="warn">You already have a trip with this name and date. Adding it again will create a copy.</p>' : ''}
      <button class="btn primary" data-act="import-go">Add to our trips</button>
    </div>`);
  S.importData = data;
}

async function runImport() {
  const data = S.importData; S.importData = null;
  const t = await save({ kind: 'trip', name: data.trip.name, destination: data.trip.destination || '', start: data.trip.start || '', emoji: data.trip.emoji || '🧳', info: data.trip.info || '' }, true);
  for (let i = 0; i < data.days.length; i++) {
    const d = data.days[i];
    await save(blankDay(t.id, i, {
      title: d.title || '', stay: d.stay || '', headsup: d.headsup || '', notes: d.notes || '',
      plan: (d.plan || []).map((p) => ({ id: newId(), ...(typeof p === 'string' ? splitTime(p) : p) })),
      places: (d.places || []).map((p) => ({ id: newId(), done: false, note: '', ...(typeof p === 'string' ? { name: p } : p) })),
      todos: (d.todos || []).map((x) => ({ id: newId(), done: false, ...(typeof x === 'string' ? { text: x } : x) })),
    }), true);
  }
  closeSheet();
  toast('Trip added');
  go(t.id, 0);
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */
function toggleIn(day, listName, id) {
  const d = dayOf(day);
  if (!d) return;
  save({ ...d, [listName]: (d[listName] || []).map((x) => (x.id === id ? { ...x, done: !x.done } : x)) });
}

const ACT = {
  reload: () => location.reload(),
  signout: async () => { await C.forgetKey(); clearSession(); await S.store.signOut(); },
  'face-unlock': async () => {
    try {
      const key = await F.unlockWithFace();
      if (!(await C.checkVerifier(key, S.meta.verifier))) throw new Error('Face ID key doesn’t match');
      openVault(key);
    } catch (e) { renderUnlock(e && e.name === 'NotAllowedError' ? '' : (e.message || 'Face ID didn’t work')); }
  },
  'close-sheet': () => closeSheet(),
  'trip-new': () => tripSheet(null),
  'trip-edit': (d) => tripSheet(S.recs.get(d.trip)),
  'day-add': async (d) => {
    const ds = daysOf(d.trip);
    const after = Number(d.after);
    const created = await save(blankDay(d.trip, after - 0.5), true);
    await renumber(d.trip);
    const idx = daysOf(d.trip).findIndex((x) => x.id === created.id);
    go(d.trip, idx + 1);
    if (ds.length >= 0) dayEditSheet(S.recs.get(created.id));
  },
  'day-del': async (d) => {
    const day = dayOf(d.day);
    if (!day || !confirm('Delete this day with its plan, to-dos and outfit photos?')) return;
    const { tripId } = day;
    const { page } = route();
    deletePhotos(day);
    removeRec(day.id);
    await renumber(tripId);
    go(tripId, Math.max(0, page - 1));
  },
  'day-edit': (d) => dayEditSheet(dayOf(d.day)),
  'plan-edit': (d) => planSheet(dayOf(d.day)),
  'places-edit': (d) => placesSheet(dayOf(d.day)),
  'notes-edit': (d) => notesSheet(dayOf(d.day)),
  'place-toggle': (d) => toggleIn(d.day, 'places', d.id),
  'todo-toggle': (d) => toggleIn(d.day, 'todos', d.id),
  'todo-del': (d) => { const x = dayOf(d.day); if (x) save({ ...x, todos: (x.todos || []).filter((t) => t.id !== d.id) }); },
  look: (d) => {
    const x = dayOf(d.day); if (!x) return;
    const look = x.look || [];
    save({ ...x, look: look.includes(d.look) ? look.filter((l) => l !== d.look) : [...look, d.look] });
  },
  'outfit-note': (d) => outfitNoteSheet(dayOf(d.day), d.who),
  'photo-view': (d) => photoViewer(dayOf(d.day), d.who, d.pid),
  'photo-del': async (d) => {
    if (!confirm('Delete this photo?')) return;
    const x = dayOf(d.day);
    const outfits = { ...(x.outfits || {}) };
    outfits[d.who] = { ...(outfits[d.who] || {}), photos: ((outfits[d.who] || {}).photos || []).filter((p) => p.id !== d.pid) };
    closeSheet();
    await save({ ...x, outfits });
    PH.remove(d.pid).catch(() => {});
  },
  'import-go': () => runImport(),
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el.dataset); }
});

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!f.classList.contains('todo-add')) return;
  e.preventDefault();
  const text = f.text.value.trim();
  const d = dayOf(f.dataset.day);
  if (!text || !d) return;
  save({ ...d, todos: [...(d.todos || []), { id: newId(), text, done: false }] }).then(() => {
    const inp = document.querySelector(`.todo-add[data-day="${d.id}"] input`);
    if (inp) inp.focus();
  });
});

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset && el.dataset.upload) uploadPhotos(el.dataset.day, el.dataset.who, [...el.files]);
});

// Swipe left/right between days
let touch = null;
document.addEventListener('touchstart', (e) => {
  if ($sheet.classList.contains('open') || e.touches.length !== 1) { touch = null; return; }
  touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), inChips: !!e.target.closest('.chips, .pgrid, input, textarea') };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch || touch.inChips) return;
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  const quick = Date.now() - touch.t < 600;
  touch = null;
  if (!quick || Math.abs(dx) < 70 || Math.abs(dy) > 50) return;
  const { tripId, page } = route();
  if (!tripId) return;
  const n = daysOf(tripId).length;
  if (dx < 0 && page < n) go(tripId, page + 1);
  if (dx > 0 && page > 0) go(tripId, page - 1);
}, { passive: true });

if (window.top !== window.self) { document.body.innerHTML = '<p style="padding:24px">Open this page directly.</p>'; throw new Error('framed'); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js').catch(() => {});

boot();
