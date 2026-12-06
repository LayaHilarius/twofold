// Twofold Trips — a live, shared day-by-day trip planner for two.
// No login. Everything is stored as small separate records (one per to-do, place,
// plan item, photo, comment) with field-level merges, so two people can edit the
// same day at the same time without overwriting each other.
import { FIREBASE_CONFIG } from '../js/config.js';
import { LocalStore, FirebaseStore } from '../js/store.js';
import { parseItinerary, splitTime } from './parse.js';
import * as V from './vault.js';
import { encryptBytes, decryptBytes } from '../js/crypto.js';

const S = {
  store: null, recs: new Map(), unsub: null, view: 'boot', loaded: false,
  photoURL: new Map(), pendingImport: null, pendingRender: false, flash: new Set(),
  showHeadsup: new Set(), lastPresence: 0, undo: null, dragging: false, offline: {}, offlineBusy: false,
};
let D = null;   // this vault's items (every value encrypted)
let PH = null;  // this vault's photos (encrypted bytes)
let VAULT = null; // { id, key, name } once unlocked

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

const FACE_ICON = '<svg viewBox="0 0 24 24" class="faceicon" aria-hidden="true"><path d="M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2M9 9v1.5M15 9v1.5M12 9v4.5h-1M9 16.5c1.8 1.4 4.2 1.4 6 0"/></svg>';
const LOOKS = [['matching', 'Matching'], ['snow', 'Snow-day'], ['cozy', 'Cozy'], ['dressy', 'Dressy']];
const EMOJIS = ['🏔️', '🏖️', '🏝️', '🏙️', '🌲', '⛩️', '🕌', '🏕️', '🚗', '✈️', '🚆', '❄️', '🌸', '🎒'];
const REACTIONS = ['❤️', '🔥', '😍', '👀'];
const SHOT_TYPES = [['photo', '📸', 'Photo'], ['video', '🎥', 'Video'], ['reel', '🎞️', 'Reel']];
const KEY_RE = /\b(bus|volvo|flight|train|cab|taxi|pick-?up|check[- ]?in|check[- ]?out|depart(ure)?|boarding|ferry|airport|station|ticket|arriv(e|al)|driver|meet the driver)\b/i;
const KIND_WORD = { plan: 'a plan item', place: 'a place', todo: 'a to-do', photo: 'an outfit photo', comment: 'a message', day: 'a day', trip: 'a trip', shot: 'a shot idea' };

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function bytesToB64(u8) { let s = ''; for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000)); return btoa(s); }
function b64ToBytes(b64) { const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); return u8; }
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
function pad2(n) { return String(n).padStart(2, '0'); }
function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  return `${Math.round(s / 86400)}d ago`;
}
function linkify(escaped) {
  return escaped
    .replace(/([\w.+-]+@[\w-]+\.[\w.]+)/g, '<a href="mailto:$1">$1</a>')
    .replace(/(\+?\d[\d\s-]{8,}\d)/g, (m) => `<a href="tel:${m.replace(/[^\d+]/g, '')}">${m}</a>`);
}
function mapLink(place, trip) {
  const q = encodeURIComponent([place, trip && trip.destination].filter(Boolean).join(', '));
  return `https://www.google.com/maps/search/?api=1&query=${q}`;
}
function fmtTime(t) {
  if (!t) return '';
  const [h, m] = t.split(':').map(Number);
  return new Date(2000, 0, 1, h || 0, m || 0).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
}
// Important = marked by you, or has a time and mentions a bus/flight/train/check-in… (unless you unmarked it)
function isKey(r) { return r.important === true || (r.important !== false && !!r.time && KEY_RE.test(r.text || '')); }
function whenOf(date, time) {
  if (!date || !time) return null;
  const [h, m] = time.split(':').map(Number);
  const d = parseDate(date); d.setHours(h || 0, m || 0, 0, 0);
  return d;
}
function countdownTo(dt) {
  if (!dt) return '';
  const ms = dt - Date.now();
  if (ms < -2 * 3600000) return '';
  if (ms < 0) return 'now';
  const mins = Math.round(ms / 60000);
  if (mins < 60) return `in ${mins} min`;
  const h = Math.floor(mins / 60);
  if (h < 24) return `in ${h}h ${mins % 60}m`;
  const d = Math.round(h / 24);
  return `in ${d} day${d === 1 ? '' : 's'}`;
}
function safeUrl(u) { try { const x = new URL(String(u).trim()); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } }
function linkName(u) { return /instagram\.com|instagr\.am/i.test(u) ? 'Instagram' : /pinterest\.|pin\.it/i.test(u) ? 'Pinterest' : /youtu/i.test(u) ? 'YouTube' : 'link'; }

// ---------- photos kept on this phone (IndexedDB) so they open without internet ----------
let idbP = null;
function idb() {
  if (!idbP) idbP = new Promise((res, rej) => {
    const r = indexedDB.open('tt-photo-cache', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('p');
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return idbP;
}
async function idbGet(id) {
  try { const db = await idb(); return await new Promise((res) => { const q = db.transaction('p').objectStore('p').get(id); q.onsuccess = () => res(q.result || null); q.onerror = () => res(null); }); }
  catch { return null; }
}
async function idbHas(id) {
  try { const db = await idb(); return await new Promise((res) => { const q = db.transaction('p').objectStore('p').getKey(id); q.onsuccess = () => res(q.result !== undefined); q.onerror = () => res(false); }); }
  catch { return false; }
}
async function idbPut(id, bytes) {
  try { const db = await idb(); await new Promise((res) => { const tx = db.transaction('p', 'readwrite'); tx.objectStore('p').put(bytes, id); tx.oncomplete = res; tx.onerror = res; }); }
  catch { /* storage full or private mode */ }
}
async function idbDel(id) {
  try { const db = await idb(); await new Promise((res) => { const tx = db.transaction('p', 'readwrite'); tx.objectStore('p').delete(id); tx.oncomplete = res; tx.onerror = res; }); }
  catch { /* ignore */ }
}
function dropPhoto(id) { PH.remove(id).catch(() => {}); idbDel(id); }

// Never wait forever: reject after ms with a TimeoutError
function withTimeout(promise, ms, what) {
  let t;
  return Promise.race([promise, new Promise((_, rej) => { t = setTimeout(() => { const e = new Error(`${what} took too long`); e.name = 'TimeoutError'; rej(e); }, ms); })])
    .finally(() => clearTimeout(t));
}
// Direct Firestore REST calls for the vault record (simple, no local cache to get stuck)
function restUrl(id, query = '') {
  const c = FIREBASE_CONFIG;
  return `https://firestore.googleapis.com/v1/projects/${c.projectId}/databases/(default)/documents/vaults/${id}?key=${encodeURIComponent(c.apiKey)}${query}`;
}
async function restFetch(url, opts, ms) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try { return await fetch(url, { ...opts, signal: ctrl.signal, cache: 'no-store', credentials: 'omit' }); }
  finally { clearTimeout(t); }
}
async function getVaultMeta(id) {
  if (FIREBASE_CONFIG) {
    try {
      const r = await restFetch(restUrl(id), {}, 9000);
      if (r.status === 404) return null;
      if (r.status === 403) { const e = new Error('permission'); e.code = 'permission-denied'; throw e; }
      if (r.ok) { const j = await r.json(); return { id, check: j.fields && j.fields.check && j.fields.check.stringValue }; }
    } catch (e) { if (e && e.code === 'permission-denied') throw e; /* fall back to the SDK (e.g. offline cache) */ }
  }
  return withTimeout(S.store.col('vaults').get(id), 12000, 'Contacting the vault');
}
async function createVaultMeta(id, check) {
  const createdAt = Date.now();
  if (FIREBASE_CONFIG) {
    try {
      const r = await restFetch(restUrl(id, '&currentDocument.exists=false'), {
        method: 'PATCH', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { v: { integerValue: '1' }, check: { stringValue: check }, createdAt: { integerValue: String(createdAt) } } }),
      }, 12000);
      if (r.ok) return;
      if (r.status === 403) { const e = new Error('permission'); e.code = 'permission-denied'; throw e; }
    } catch (e) { if (e && e.code === 'permission-denied') throw e; }
  }
  await withTimeout(S.store.col('vaults').put({ id, v: 1, check, createdAt }), 15000, 'Creating the vault');
}

function stuckScreen(title, detail) {
  gate(`<h1>${esc(title)}</h1><p class="muted center">${esc(detail)}</p>
    <button class="btn primary" data-act="reload">Try again</button>
    ${V.faceInfo() ? '<button class="btn" data-act="use-pass">Use passphrase instead</button>' : ''}
    <button class="btn link small" data-act="reset-phone">Still stuck? Reset this phone’s vault settings</button>`);
}

function toast(msg, action) {
  $toast.innerHTML = `<span>${esc(msg)}</span>${action ? `<button data-act="${action.act}">${esc(action.label)}</button>` : ''}`;
  $toast.classList.toggle('has-action', !!action);
  $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), action ? 5500 : 2600);
}

/* ---------- who's using this phone ---------- */
(function readAsParam() {
  const m = location.search.match(/[?&]as=(a|b)/);
  if (m) sessionStorage.setItem('tt_me', m[1]);
})();
function me() { try { return sessionStorage.getItem('tt_me') || localStorage.getItem('tt_me') || ''; } catch { return ''; } }
function setMe(w) { try { localStorage.setItem('tt_me', w); sessionStorage.removeItem('tt_me'); } catch { /* ignore */ } }
const other = (w) => (w === 'a' ? 'b' : 'a');
function names() { const n = S.recs.get('names'); return { a: (n && n.a) || 'Me', b: (n && n.b) || 'Partner' }; }
const nameOf = (w) => names()[w] || 'Someone';

/* ------------------------------------------------------------------ */
/* Data                                                                */
/* ------------------------------------------------------------------ */
const all = (kind) => [...S.recs.values()].filter((r) => r.kind === kind);
const trips = () => all('trip').sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
const daysOf = (tripId) => all('day').filter((d) => d.tripId === tripId).sort(byOrder);
const itemsOf = (kind, dayId) => all(kind).filter((x) => x.dayId === dayId).sort(byOrder);
function byOrder(a, b) { return (a.order ?? 0) - (b.order ?? 0) || (a.createdAt || 0) - (b.createdAt || 0); }
function nextOrder(list) { return list.length ? Math.max(...list.map((x) => x.order ?? 0)) + 1 : 0; }
function orderAfter(list, item) {
  const i = list.indexOf(item);
  if (i < 0) return nextOrder(list);
  const n = list[i + 1];
  return n ? ((item.order ?? 0) + (n.order ?? 0)) / 2 : (item.order ?? 0) + 1;
}

function deepMerge(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) {
    if (v === undefined) continue;
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' ? deepMerge(out[k], v) : v;
  }
  return out;
}

// Write only the fields that changed. Applied locally at once, synced in the background.
function patch(id, fields, opts = {}) {
  const stamp = { ...fields, by: me() || '', updatedAt: Date.now() };
  delete stamp.id;
  S.recs.set(id, deepMerge(S.recs.get(id) || { id }, stamp));
  if (!opts.quiet) render();
  writeEnc(id, stamp);
  return S.recs.get(id);
}
// Encrypt then send, strictly in order (so a later edit never lands before an earlier one)
let writeQ = Promise.resolve();
function writeEnc(id, fields) {
  const v = VAULT;
  writeQ = writeQ.then(async () => {
    if (!v || v !== VAULT) return;
    const enc = await V.encFields(v.key, fields);
    D.patch(id, enc).catch(syncError);
  }).catch(() => {});
}
function create(kind, fields, opts) {
  const { id: given, ...rest } = fields;
  const id = given || newId();
  patch(id, { kind, createdAt: Date.now(), ...rest }, opts);
  return S.recs.get(id);
}
// Delete with Undo. `afterGone` runs only if Undo isn't pressed (e.g. delete photo files).
function removeMany(ids, label, afterGone) {
  const copies = ids.map((id) => S.recs.get(id)).filter(Boolean);
  ids.forEach((id) => { S.recs.delete(id); D.remove(id).catch(syncError); });
  render();
  if (!label || !copies.length) { if (afterGone) afterGone(); return; }
  S.undo = copies;
  toast(`${label} deleted`, { act: 'undo', label: 'Undo' });
  if (afterGone) setTimeout(() => { if (S.undo === copies) afterGone(); }, 7000);
}
function syncError(e) {
  if (e && e.code === 'permission-denied') return renderRulesNeeded();
  toast(`Couldn’t sync: ${(e && (e.code || e.message)) || e}`);
}

// Snapshot from the server/cache: everything, every time. Decrypt what changed.
const decCache = new Map();
let rawSeq = 0;
async function onRaw(raw) {
  const seq = ++rawSeq;
  const v = VAULT;
  const next = new Map();
  for (const r of raw) {
    const c = decCache.get(r.id);
    if (c && c.updatedAt === r.updatedAt && c.n === Object.keys(r).length) { next.set(r.id, c.obj); continue; }
    try {
      const obj = await V.decFields(v.key, r);
      obj.id = r.id;
      decCache.set(r.id, { updatedAt: r.updatedAt, n: Object.keys(r).length, obj });
      next.set(r.id, obj);
    } catch { /* not readable with this key */ }
    if (v !== VAULT) return;
  }
  if (seq !== rawSeq || v !== VAULT) return;
  const prev = S.recs;
  if (S.loaded) {
    const mine = me();
    const changes = [];
    next.forEach((r, id) => {
      if (r.kind === 'presence' || !r.by || r.by === mine) return;
      const p = prev.get(id);
      if (p && p.updatedAt === r.updatedAt) return;
      changes.push({ r, isNew: !p, wasDone: p && p.done });
      S.flash.add(id);
    });
    if (changes.length) toast(describe(changes));
  }
  S.recs = next;
  const first = !S.loaded;
  S.loaded = true;
  if (S.view === 'gate' && VAULT && first) S.view = 'main';
  if (first) {
    setTimeout(() => pingPresence(true), 0);
    if (S.pendingImport) { const p = S.pendingImport; S.pendingImport = null; importSheet(p); }
    else if (!me()) askWho();
  }
  render();
}

function describe(changes) {
  const c = changes[0];
  const who = nameOf(c.r.by);
  if (changes.length > 1) return `${who} made ${changes.length} changes`;
  const label = c.r.text || c.r.name || c.r.title || '';
  if (c.isNew) return `${who} added ${KIND_WORD[c.r.kind] || 'something'}${label ? `: ${label}` : ''}`;
  if (c.r.done !== undefined && c.r.done !== c.wasDone) return `${who} ${c.r.done ? 'ticked' : 'unticked'} ${label}`;
  if (c.r.kind === 'photo') return `${who} reacted to an outfit`;
  return `${who} edited ${label || KIND_WORD[c.r.kind] || 'something'}`;
}

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */
async function boot() {
  gateMsg('Opening…', true);
  readImportFromHash();
  S.store = FIREBASE_CONFIG ? new FirebaseStore(FIREBASE_CONFIG) : new LocalStore();
  try { await S.store.init(); } catch {
    return gateMsg('Couldn’t load. Check your internet and try again.', false, true);
  }
  if (V.faceInfo()) renderFaceGate(true);
  else {
    const saved = await V.loadVault();
    if (saved && saved.id && saved.key) await openSpace(saved);
    else renderVaultGate();
  }
  // With Face ID: after a minute away, reopen fresh so Face ID is asked again
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { S.hiddenAt = Date.now(); return; }
    if (V.faceInfo() && VAULT && S.hiddenAt && Date.now() - S.hiddenAt > 60000) location.reload();
  });
  setInterval(() => pingPresence(), 25000);
  setInterval(checkAlarms, 30000);
  setTimeout(checkAlarms, 3000);
  // refresh "edited 2m ago" and presence without interrupting typing
  setInterval(() => { if (S.view === 'main' && !$sheet.classList.contains('open') && document.querySelector('.kt-cd, .edited, .presence-mini, .presence-line, .bubble span')) render(); }, 60000);
}

async function openSpace(v) {
  if (S.unsub) { try { S.unsub(); } catch { /* ignore */ } S.unsub = null; }
  VAULT = v;
  D = S.store.col(`vaults/${v.id}/items`);
  PH = S.store.col(`vaults/${v.id}/photos`);
  S.recs = new Map(); S.loaded = false; decCache.clear();
  S.view = 'main';
  renderNow();
  S.unsub = D.subscribe(onRaw, syncError);
  const opened = VAULT;
  setTimeout(() => {
    if (VAULT === opened && !S.loaded) stuckScreen('Still loading your trips…', 'Your vault is open but the trips haven’t arrived yet. Check your internet, and that the latest rules are published in Firebase → Firestore → Rules.');
  }, 20000);
  setTimeout(offerLegacyMove, 1500);
}

function renderVaultGate(err = '') {
  gate(`
    <h1>Our trip vault</h1>
    <p class="muted center">A private, encrypted space for the two of you. Use the same vault name and passphrase on both phones.</p>
    <form class="stack" id="vault-form" autocomplete="off">
      <input class="input" name="vname" placeholder="Vault name (e.g. laya-and-abhi)" required autocapitalize="none" autocorrect="off" spellcheck="false">
      <input class="input" name="vpass" type="password" placeholder="Passphrase (10+ characters)" minlength="10" required autocomplete="current-password">
      <label class="check"><input type="checkbox" name="remember" checked> Keep unlocked on this phone</label>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn primary" type="submit">Open vault</button>
    </form>
    <p class="hint center">New here? Enter a new name and passphrase and we’ll create the vault. Share them only with your partner. If you both forget the passphrase, nobody can recover the trips.</p>`);
  const f = document.getElementById('vault-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const name = f.vname.value.trim(), pass = f.vpass.value, remember = f.remember.checked;
    if (V.normName(name).length < 3) return renderVaultGate('Use a vault name of at least 3 characters.');
    gateMsg('Checking the passphrase…', true);
    let v;
    try { v = await withTimeout(V.deriveVault(name, pass), 20000, 'Checking the passphrase'); } catch { return renderVaultGate('This phone couldn’t check the passphrase. Try again.'); }
    let doc = null;
    gateMsg('Contacting your vault…', true);
    try { doc = await getVaultMeta(v.id); } catch (er) {
      if (er && er.code === 'permission-denied') return renderRulesNeeded();
      if (er && er.name === 'TimeoutError') return stuckScreen('Can’t reach the vault', 'The database didn’t answer. Check your internet, and that the latest rules are published in Firebase → Firestore → Rules.');
      return renderVaultGate(`Couldn’t reach the vault (${er.code || er.message}). Check your internet.`);
    }
    if (doc) {
      if (!(await V.verifyCheck(v.key, doc.check))) return renderVaultGate('That name and passphrase don’t match.');
      const full = { ...v, name };
      if (remember && !V.faceInfo()) await V.rememberVault({ id: v.id, key: v.key, name });
      await openSpace(full);
      setTimeout(offerFace, 1200);
      return;
    }
    // New vault
    S.newVault = { ...v, name, remember };
    gate(`
      <h1>Create “${esc(name)}”?</h1>
      <p class="muted center">There’s no vault with this name and passphrase yet. If your partner already made one, go back and check the spelling.</p>
      <form class="stack" id="vault-new">
        <div class="row2"><input class="input" name="a" placeholder="Your name" required maxlength="20"><input class="input" name="b" placeholder="Partner’s name" required maxlength="20"></div>
        <button class="btn primary" type="submit">Create our vault</button>
      </form>
      <button class="btn link" data-act="vault-back">‹ Back</button>`);
    document.getElementById('vault-new').onsubmit = async (ev) => {
      ev.preventDefault();
      const fn = ev.target;
      const nv = S.newVault; S.newVault = null;
      gateMsg('Creating your vault…', true);
      try {
        await createVaultMeta(nv.id, await V.encryptCheck(nv.key));
      } catch (er) {
        if (er && er.code === 'permission-denied') return renderRulesNeeded();
        if (er && er.name === 'TimeoutError') return stuckScreen('Can’t reach the vault', 'The database didn’t answer. Check your internet, and that the latest rules are published in Firebase → Firestore → Rules.');
        return renderVaultGate('Couldn’t create the vault. Check your internet.');
      }
      const full = { id: nv.id, key: nv.key, name: nv.name, secret: nv.secret };
      if (nv.remember) await V.rememberVault({ id: nv.id, key: nv.key, name: nv.name });
      setMe('a');
      await openSpace(full);
      patch('names', { kind: 'names', a: fn.a.value.trim(), b: fn.b.value.trim() });
      toast('Vault created. Share the name and passphrase with your partner.');
      setTimeout(offerFace, 2500);
    };
  };
}

function renderFaceGate(auto, err = '') {
  const fi = V.faceInfo() || {};
  if (auto) {
    gate(`<div class="faceauto">${FACE_ICON.replace('class="faceicon"', 'class="faceicon xl"')}<p class="muted">Unlocking ${esc(fi.name || 'your vault')}…</p></div>`);
    const go = () => ACT['face-unlock']({ auto: '1' });
    if (document.visibilityState === 'visible') go();
    else document.addEventListener('visibilitychange', function once() {
      if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', once); go(); }
    });
    return;
  }
  gate(`
    <h1>Our trip vault</h1>
    <p class="muted center">🔐 ${esc(fi.name || '')}</p>
    <button class="btn primary facebtn" data-act="face-unlock">${FACE_ICON} Unlock with Face ID</button>
    ${err ? `<p class="error">${esc(err)}</p>` : ''}
    <button class="btn link" data-act="use-pass">Use passphrase instead</button>`);
}

function offerFace() {
  if (!VAULT || V.faceInfo() || !V.faceSupported()) return;
  try { if (localStorage.getItem('tt_face_skip')) return; } catch { /* ignore */ }
  if ($sheet.classList.contains('open')) { setTimeout(offerFace, 3000); return; }
  openSheet('Use Face ID next time?', `
    <div class="stack">
      <p class="big-emoji">🙂</p>
      <p>Open your vault with a glance instead of typing the passphrase. It also locks again when you leave the app for more than a minute.</p>
      <button class="btn primary facebtn" data-act="face-setup">${FACE_ICON} Set up Face ID</button>
      <button class="btn link" data-act="face-skip">Not now</button>
    </div>`);
}
function faceStep(step, err = '') {
  const body = {
    pass: `<form class="stack" id="face-pass"><p>Enter your vault passphrase once to link it to Face ID on this phone.</p>
      <input class="input" name="p" type="password" placeholder="Vault passphrase" required autocomplete="current-password">
      ${err ? `<p class="error">${esc(err)}</p>` : ''}<button class="btn primary" type="submit">Continue</button></form>`,
    create: `<div class="stack"><p>Tap below and look at your phone. It saves a passkey for Twofold Trips in your iCloud Keychain.</p>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}<button class="btn primary facebtn" data-act="face-create">${FACE_ICON} Set up Face ID</button></div>`,
    confirm: `<div class="stack"><p>One more Face ID check to finish.</p>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}<button class="btn primary facebtn" data-act="face-confirm">${FACE_ICON} Confirm with Face ID</button></div>`,
  }[step];
  openSheet('Face ID', body);
  const f = document.getElementById('face-pass');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    f.querySelector('button').disabled = true;
    const secret = await V.stretch(VAULT.name, f.p.value);
    const check = await V.fromSecret(secret);
    if (check.id !== VAULT.id) return faceStep('pass', 'That passphrase doesn’t match this vault.');
    VAULT.secret = secret;
    faceStep('create');
  };
}
async function finishFace(out) {
  const mode = await V.faceFinish({ vault: VAULT, credId: S.faceCred.credId, prfSalt: S.faceCred.prfSalt, out });
  S.faceCred = null;
  closeSheet();
  renderNow();
  toast(mode === 'strong' ? 'Face ID is on 🙂' : 'Face ID is on (basic mode)');
}
function faceErr(e) {
  if (e && e.name === 'TimeoutError') return 'Face ID didn’t respond. Tap to try again, or use the passphrase.';
  if (e && e.name === 'NotAllowedError') return 'Face ID was cancelled or timed out. Try again.';
  if (e && e.name === 'SecurityError') return 'Face ID only works on the real app address.';
  return (e && e.message) || 'Face ID didn’t work.';
}

// Trips made before vaults existed (open storage): offer to move them in, then delete the open copies
function offerLegacyMove() {
  let seen = false;
  try { seen = !!localStorage.getItem('tt_me'); } catch { /* ignore */ }
  if (!seen || !VAULT) return;
  const old = S.store.col('tripData');
  let done = false, stop = null;
  stop = old.subscribe((list) => {
    if (done) return; done = true;
    setTimeout(() => { try { if (stop) stop(); } catch { /* ignore */ } }, 0);
    const tripsOld = list.filter((r) => r.kind === 'trip');
    if (!tripsOld.length) return;
    S.legacy = list;
    openSheet('Move trips into your vault', `
      <div class="stack">
        <p>These trips were made before the vault and are still open to anyone with the link:</p>
        <p><b>${tripsOld.map((t) => `${esc(t.emoji || '🧳')} ${esc(t.name || 'Trip')}`).join('<br>')}</b></p>
        <button class="btn primary" data-act="legacy-move">Move them into this vault</button>
        <button class="btn link" data-act="close-sheet">Not ours, leave them</button>
      </div>`);
  }, () => { done = true; });
}
async function moveLegacy() {
  const list = S.legacy || []; S.legacy = null;
  closeSheet();
  const oldD = S.store.col('tripData'), oldPH = S.store.col('openTripPhotos');
  let n = 0;
  toast('Moving into the vault…');
  for (const r of list) {
    if (r.kind === 'presence') { oldD.remove(r.id).catch(() => {}); continue; }
    const { id, ...rest } = r;
    if (r.kind === 'photo') {
      try {
        const ph = await oldPH.get(id);
        if (ph && ph.b64) {
          const bytes = b64ToBytes(ph.b64);
          const enc = await encryptBytes(VAULT.key, bytes, id);
          await PH.put({ id, ...enc, updatedAt: Date.now() });
          idbPut(id, bytes);
          oldPH.remove(id).catch(() => {});
        }
      } catch { /* keep going */ }
    }
    if (id === 'names' && S.recs.has('names')) { oldD.remove(id).catch(() => {}); continue; }
    S.recs.set(id, { id, ...rest });
    writeEnc(id, rest);
    oldD.remove(id).catch(() => {});
    if (r.kind === 'trip') n++;
  }
  renderNow();
  toast(`Moved ${n} trip${n === 1 ? '' : 's'} into your vault 🔐`);
}

/* ---------- presence ---------- */
function pingPresence(force) {
  const w = me();
  if (!w || !D || document.hidden) return;
  const { tripId, page } = route();
  const now = Date.now();
  if (!force && now - S.lastPresence < 20000) return;
  S.lastPresence = now;
  writeEnc(`presence-${w}`, { kind: 'presence', who: w, tripId: tripId || '', page: page || 0, at: now, by: w, updatedAt: now });
}
function partnerHere() {
  const w = me();
  if (!w) return null;
  const p = S.recs.get(`presence-${other(w)}`);
  return p && Date.now() - (p.at || 0) < 70000 ? p : null;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) pingPresence(true); });

/* ---------- gate screens ---------- */
function gate(inner) { S.view = 'gate'; $app.innerHTML = `<div class="gate"><div class="logo">🏔️</div>${inner}</div>`; }
function gateMsg(msg, spin, retry) {
  gate(`<p class="muted center">${esc(msg)}</p>${spin ? '<div class="spinner"></div>' : ''}${retry ? '<button class="btn primary" data-act="reload">Try again</button>' : ''}`);
}
function renderRulesNeeded() {
  if (S.unsub) { try { S.unsub(); } catch { /* ignore */ } S.unsub = null; }
  gate(`<h1>One more step</h1>
    <p class="muted center">Firebase doesn’t allow the trip planner yet. Paste the updated <b>firestore.rules</b> into Firebase → Firestore → Rules and click Publish, then reopen this page.</p>
    <button class="btn primary" data-act="reload">I’ve published them</button>`);
}

function askWho() {
  const n = names();
  openSheet('Who’s using this phone?', `
    <div class="stack">
      <p class="muted">So your partner can see who changed what.</p>
      <div class="whopick">
        <button class="whobtn" data-act="set-me" data-who="a">${avatar('a')}${esc(n.a)}</button>
        <button class="whobtn" data-act="set-me" data-who="b">${avatar('b')}${esc(n.b)}</button>
      </div>
      <button class="btn link" data-act="names-edit">Change names</button>
    </div>`);
}

/* ------------------------------------------------------------------ */
/* Routing                                                             */
/* ------------------------------------------------------------------ */
function route() {
  const m = location.hash.match(/^#\/t\/([^/]+)(?:\/(\d+))?/);
  return m ? { tripId: m[1], page: Number(m[2] || 0) } : { tripId: null, page: 0 };
}
function go(tripId, page = 0) {
  const h = tripId ? `#/t/${tripId}/${page}` : '#/';
  if (location.hash !== h) location.hash = h; else renderNow();
}
window.addEventListener('hashchange', () => {
  if (readImportFromHash()) return;
  if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  renderNow(); window.scrollTo(0, 0); pingPresence(true);
});

/* ------------------------------------------------------------------ */
/* Rendering (never while you're typing)                                */
/* ------------------------------------------------------------------ */
function isEditing() {
  const a = document.activeElement;
  return !!(a && $app.contains(a) && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && !['checkbox', 'radio', 'file', 'button'].includes(a.type))));
}
function render() {
  if (S.view !== 'main') return;
  if (isEditing() || S.dragging) { S.pendingRender = true; return; }
  const sinceScroll = Date.now() - (S.lastScroll || 0);
  if (sinceScroll < 700) {
    S.pendingRender = true;
    clearTimeout(S.renderTimer);
    S.renderTimer = setTimeout(render, 750 - sinceScroll);
    return;
  }
  renderNow();
}
window.addEventListener('scroll', () => { S.lastScroll = Date.now(); }, { passive: true });
document.addEventListener('touchmove', () => { S.lastScroll = Date.now(); }, { passive: true });
document.addEventListener('focusout', () => setTimeout(() => { if (S.pendingRender && !isEditing() && !S.dragging) renderNow(); }, 60));

function renderNow() {
  if (S.view !== 'main') return;
  S.pendingRender = false;
  clearTimeout(S.renderTimer);
  const key = location.hash;
  const keepY = key === S.lastRouteKey ? window.scrollY : null;
  S.lastRouteKey = key;
  const doc = document.documentElement;
  // hold the page height while redrawing so the phone doesn't clamp the scroll position
  if (keepY != null) doc.style.minHeight = `${doc.scrollHeight}px`;
  renderInner();
  if (keepY != null) {
    window.scrollTo(0, keepY);
    requestAnimationFrame(() => { doc.style.minHeight = ''; if (Math.abs(window.scrollY - keepY) > 2) window.scrollTo(0, keepY); });
  }
}
function renderInner() {
  if (!S.loaded) { $app.innerHTML = '<div class="gate"><p class="muted center">Loading your trips…</p><div class="spinner"></div></div>'; return; }
  const { tripId, page } = route();
  const trip = tripId && S.recs.get(tripId);
  if (!trip || trip.kind !== 'trip') { $app.innerHTML = viewTrips(); finish(); return; }
  const days = daysOf(trip.id);
  const pg = Math.min(page, days.length);
  $app.innerHTML = `
    <div class="shell">
      ${topbar(trip, days, pg)}
      <main id="view" class="page">${pg === 0 ? viewOverview(trip, days) : viewDay(trip, days[pg - 1], pg, days.length)}</main>
    </div>`;
  centerChip();
  finish();
}
// Scroll only the day-tabs strip sideways (never the page)
function centerChip() {
  const strip = document.querySelector('.chips');
  const chip = strip && strip.querySelector('.on');
  if (!chip) return;
  strip.scrollLeft = chip.offsetLeft - (strip.clientWidth - chip.offsetWidth) / 2;
}
function finish() {
  document.querySelectorAll('textarea.auto').forEach(autosize);
  document.querySelectorAll('input[data-val]').forEach((el) => { el.value = el.dataset.val; });
  const { tripId } = route();
  if (tripId && S.recs.has(tripId) && navigator.onLine && !S.offlineBusy && !(S.offlineDone || (S.offlineDone = new Set())).has(tripId)) {
    S.offlineDone.add(tripId);
    setTimeout(() => saveTripOffline(tripId, false), 1500);
  }
  hydratePhotos();
  if (S.flash.size) {
    S.flash.forEach((id) => document.querySelectorAll(`[data-rid="${CSS.escape(id)}"]`).forEach((el) => el.classList.add('flash')));
    S.flash.clear();
  }
}
function autosize(t) { t.style.height = 'auto'; t.style.height = `${t.scrollHeight}px`; }

/* ------------------------------------------------------------------ */
/* Views                                                               */
/* ------------------------------------------------------------------ */
function avatar(w, extra = '') {
  if (!w) return '';
  return `<span class="av av-${w} ${extra}" title="${esc(nameOf(w))}">${esc(nameOf(w).slice(0, 1).toUpperCase())}</span>`;
}

// An input that saves itself as you type: data-id = record, data-f = field
function field(rec, f, { tag = 'input', cls = '', ph = '', type = 'text', rows = 1, enter = '' } = {}) {
  const v = rec[f] ?? '';
  const attrs = `data-id="${rec.id}" data-f="${f}" placeholder="${esc(ph)}"${enter ? ` data-enter="${enter}"` : ''}`;
  if (tag === 'textarea') return `<textarea class="ed auto ${cls}" ${attrs} rows="${rows}">${esc(v)}</textarea>`;
  if (type === 'time' || type === 'date') return `<input class="ed ${cls}" ${attrs} type="${type}" data-val="${esc(v)}" autocomplete="off">`;
  return `<input class="ed ${cls}" ${attrs} type="${type}" value="${esc(v)}" autocomplete="off">`;
}

function viewTrips() {
  const list = trips();
  const lastDay = (t) => addDays(t.start, Math.max(0, daysOf(t.id).length - 1));
  const upcoming = list.filter((t) => !t.start || daysUntil(lastDay(t)) >= 0);
  const past = list.filter((t) => !upcoming.includes(t)).reverse();
  const p = partnerHere();
  const card = (t) => {
    const n = daysOf(t.id).length;
    const d = t.start ? daysUntil(t.start) : null;
    const todos = all('todo').filter((x) => x.tripId === t.id);
    return `<a class="tripcard" href="#/t/${t.id}/0" data-rid="${t.id}">
      <span class="tc-emoji">${esc(t.emoji || '🧳')}</span>
      <span class="tc-body"><span class="tc-name">${esc(t.name || 'Untitled trip')}</span>
        <span class="tc-sub">${esc(t.destination || '')}${t.start ? ` · ${fmtShort(t.start)} – ${fmtShort(lastDay(t))}` : ''} · ${n} day${n === 1 ? '' : 's'}</span>
        ${todos.length ? `<span class="tc-sub">✓ ${todos.filter((x) => x.done).length}/${todos.length} to-dos done</span>` : ''}</span>
      ${p && p.tripId === t.id ? avatar(p.who, 'live') : ''}
      ${d != null && d > 0 ? `<span class="tc-count"><b>${d}</b>days to go</span>` : d === 0 ? '<span class="tc-count"><b>🎉</b>today</span>' : ''}
    </a>`;
  };
  const w = me();
  return `
    <div class="home">
      <header class="hometop"><div><p class="kicker">Twofold</p><h1 class="serif">Our trips</h1></div>
        <a class="btn small ghost" href="../">‹ Money</a></header>
      ${p ? `<p class="presence-line">${avatar(p.who, 'live')} ${esc(nameOf(p.who))} is here now</p>` : ''}
      ${upcoming.length ? upcoming.map(card).join('') : '<div class="empty"><p>No trips yet</p><p class="muted small">Create one, or paste an itinerary from your travel agent.</p></div>'}
      <button class="btn primary wide" data-act="trip-new">+ New trip</button>
      ${past.length ? `<h2 class="sec">Past trips</h2>${past.map(card).join('')}` : ''}
      <p class="whoami">
        ${w ? `On this phone: ${avatar(w)} <b>${esc(nameOf(w))}</b> · <button data-act="ask-who">switch</button>` : '<button data-act="ask-who">Tell us who you are</button>'}
        · <button data-act="names-edit">edit names</button>
      </p>
      <p class="whoami">🔐 Vault <b>${esc((VAULT && VAULT.name) || '')}</b> · end-to-end encrypted · <button data-act="vault-lock">lock</button></p>
      <p class="whoami">${V.faceInfo() ? `🙂 Face ID is on · <button data-act="face-off">turn off</button>` : V.faceSupported() ? `<button data-act="face-offer">🙂 Unlock with Face ID</button>` : ''}</p>
    </div>`;
}

function topbar(trip, days, pg) {
  const p = partnerHere();
  const there = p && p.tripId === trip.id ? p : null;
  return `
    <header class="topbar">
      <div class="tb-row">
        <a class="back" href="#/">‹ Trips</a>
        <span class="tb-title">${esc(trip.emoji || '')} ${esc(trip.name || 'Trip')}</span>
        <span class="tb-right">${there ? avatar(there.who, 'live') : ''}</span>
      </div>
      ${there ? `<p class="presence-mini">${esc(nameOf(there.who))} is on ${there.page ? `Day ${there.page}` : 'the overview'} right now</p>` : ''}
      <nav class="chips">
        <a class="chip ${pg === 0 ? 'on' : ''}" href="#/t/${trip.id}/0"><b>Overview</b>${there && there.page === 0 ? '<i class="pdot"></i>' : ''}</a>
        ${days.map((d, i) => {
          const left = itemsOf('todo', d.id).filter((x) => !x.done).length;
          return `<a class="chip ${pg === i + 1 ? 'on' : ''}" href="#/t/${trip.id}/${i + 1}">
            <b>Day ${i + 1}</b>${trip.start ? `<span>${fmtShort(addDays(trip.start, i))}</span>` : ''}
            ${there && there.page === i + 1 ? '<i class="pdot"></i>' : ''}${left ? `<em>${left}</em>` : ''}</a>`;
        }).join('')}
      </nav>
    </header>`;
}

function itemDate(r) {
  if (!r) return '';
  if (String(r.dayId || '').startsWith('pre:')) return r.date || '';
  const day = S.recs.get(r.dayId);
  const trip = day && S.recs.get(day.tripId);
  if (!day || !trip || !trip.start) return r.date || '';
  return addDays(trip.start, daysOf(trip.id).findIndex((x) => x.id === day.id));
}
function alarmLabel(m) {
  m = Number(m);
  if (m >= 1440 && m % 1440 === 0) return `${m / 1440} day${m === 1440 ? '' : 's'} before`;
  if (m >= 60 && m % 60 === 0) return `${m / 60} hour${m === 60 ? '' : 's'} before`;
  return `${m} min before`;
}
function timeExtras(r) {
  if (!r.time) return '';
  return `<button class="tclear" data-act="time-clear" data-id="${r.id}" aria-label="Clear time">× time</button>
    <button class="alarm ${r.alarm ? 'on' : ''}" data-act="alarm" data-id="${r.id}">🔔 ${r.alarm ? alarmLabel(r.alarm) : 'Alarm'}</button>`;
}
function icsEscape(t) { return String(t || '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n'); }
function icsStamp(d) { return `${d.getUTCFullYear()}${pad2(d.getUTCMonth() + 1)}${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}${pad2(d.getUTCMinutes())}${pad2(d.getUTCSeconds())}Z`; }
function icsLocal(d) { return `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}T${pad2(d.getHours())}${pad2(d.getMinutes())}00`; }
function buildICS(r, when, minutes, tripName) {
  const end = new Date(when.getTime() + 30 * 60000);
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Twofold Trips//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${r.id}-${minutes}@twofold-trips`,
    `DTSTAMP:${icsStamp(new Date())}`,
    `DTSTART:${icsLocal(when)}`,
    `DTEND:${icsLocal(end)}`,
    `SUMMARY:${icsEscape(`⏰ ${r.text || 'Trip reminder'}`)}`,
    `DESCRIPTION:${icsEscape(`${tripName || 'Trip'} · added from Twofold Trips`)}`,
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${icsEscape(r.text || 'Trip reminder')}`, `TRIGGER:-PT${minutes}M`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n');
}
function openICS(name, ics) {
  const file = new File([ics], name, { type: 'text/calendar' });
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.rel = 'noopener';
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 20000);
}
function addedHere(id) { try { return JSON.parse(localStorage.getItem('tt_alarms') || '{}')[id]; } catch { return null; } }
function markAdded(id, minutes) {
  try { const m = JSON.parse(localStorage.getItem('tt_alarms') || '{}'); m[id] = minutes; localStorage.setItem('tt_alarms', JSON.stringify(m)); } catch { /* ignore */ }
}

const LEADS = [[10, '10 min'], [30, '30 min'], [60, '1 hour'], [120, '2 hours'], [1440, '1 day']];
function alarmSheet(id, pick) {
  const r = S.recs.get(id);
  if (!r) return;
  const date = itemDate(r);
  const minutes = Number(pick || r.alarm || 30);
  const here = addedHere(id);
  openSheet('🔔 Alarm', `
    <div class="stack">
      <p><b>${esc(r.text || 'Untitled')}</b><br><span class="muted">${date ? fmt(date, { weekday: 'short', day: 'numeric', month: 'short' }) : 'Pick a date below'} · ${esc(fmtTime(r.time))}</span></p>
      ${date ? '' : `<div class="field"><label class="lbl">Date</label><input class="input" type="date" id="alarm-date"></div>`}
      <div class="field"><label class="lbl">Ring how long before?</label>
        <div class="leads">${LEADS.map(([m, l]) => `<button class="lead ${m === minutes ? 'on' : ''}" data-act="alarm-pick" data-id="${id}" data-min="${m}">${l}</button>`).join('')}</div></div>
      <button class="btn primary" data-act="alarm-set" data-id="${id}" data-min="${minutes}">Add alarm to my Calendar</button>
      <p class="hint">Your iPhone Calendar rings at ${esc(alarmLabel(minutes))}, even when Twofold is closed. Tap <b>Add</b> on the next screen. Each of you adds it on your own phone.</p>
      ${here ? `<p class="small pos">✓ Added on this phone (${esc(alarmLabel(here))})</p>` : ''}
      ${r.alarm ? `<button class="btn link danger" data-act="alarm-off" data-id="${id}">Remove alarm</button>` : ''}
    </div>`);
}

// While the app is open, also pop up a reminder at alarm time
function checkAlarms() {
  if (S.view !== 'main' || !S.loaded) return;
  const now = Date.now();
  let rang = {};
  try { rang = JSON.parse(localStorage.getItem('tt_rang') || '{}'); } catch { /* ignore */ }
  for (const r of S.recs.values()) {
    if (!r.alarm || !r.time || r.done) continue;
    const when = whenOf(itemDate(r), r.time);
    if (!when) continue;
    const fire = when.getTime() - Number(r.alarm) * 60000;
    const key = `${r.id}@${fire}`;
    if (now >= fire && now < when.getTime() + 5 * 60000 && !rang[key]) {
      rang[key] = 1;
      try { localStorage.setItem('tt_rang', JSON.stringify(rang)); } catch { /* ignore */ }
      openSheet('⏰ Reminder', `<div class="stack center"><p class="big-emoji">⏰</p><p><b>${esc(r.text)}</b></p>
        <p class="muted">${esc(fmtTime(r.time))} · ${esc(countdownTo(when) || 'now')}</p><button class="btn primary" data-act="close-sheet">OK</button></div>`);
      if ('Notification' in window && Notification.permission === 'granted' && navigator.serviceWorker) {
        navigator.serviceWorker.ready.then((reg) => reg.showNotification('⏰ ' + (r.text || 'Trip reminder'), { body: `${fmtTime(r.time)} · ${countdownTo(when) || 'now'}` })).catch(() => {});
      }
      break;
    }
  }
}

function impBtn(r, compact) {
  const on = isKey(r);
  return `<button class="imp ${on ? 'on' : ''} ${compact ? 'compact' : ''}" data-act="imp" data-id="${r.id}" aria-label="${on ? 'Unmark important' : 'Mark as important'}">⏰${on && !compact ? ' Important' : ''}</button>`;
}
function todoRow(t, withTime) {
  const key = withTime && isKey(t);
  return `
    <div class="prow todo ${t.done ? 'done' : ''} ${key ? 'key' : ''}" data-rid="${t.id}">
      <button class="tick" data-act="toggle" data-id="${t.id}" aria-label="Done">${t.done ? '✓' : ''}</button>
      <span class="grow">${field(t, 'text', { tag: 'textarea', cls: 'p-name', ph: 'To-do', enter: 'todo' })}
        ${withTime ? `<span class="meta">${field(t, 'time', { type: 'time', cls: `mini-time ${t.time ? '' : 'empty'}` })}${timeExtras(t)}${impBtn(t)}</span>` : ''}</span>
      <button class="assign" data-act="assign" data-id="${t.id}" aria-label="Assign">${t.assignee ? avatar(t.assignee) : '<span class="av av-none">+</span>'}</button>
      <span class="handle" data-drag="1" aria-label="Drag to reorder">⋮⋮</span>
      <button class="x" data-act="item-del" data-id="${t.id}" aria-label="Delete">×</button>
    </div>`;
}
function shotRow(sh) {
  const refs = itemsOf('photo', sh.dayId).filter((p) => p.shotId === sh.id);
  const ty = SHOT_TYPES.find((t) => t[0] === sh.type) || SHOT_TYPES[0];
  const withWho = sh.with === 'a' || sh.with === 'b' ? nameOf(sh.with) : 'Both of us';
  const url = safeUrl(sh.link);
  return `
    <div class="shot ${sh.done ? 'done' : ''}" data-rid="${sh.id}">
      <div class="shot-top">
        <button class="tick" data-act="toggle" data-id="${sh.id}" aria-label="Taken">${sh.done ? '✓' : ''}</button>
        <button class="pill-btn" data-act="shot-type" data-id="${sh.id}">${ty[1]} ${ty[2]}</button>
        <button class="pill-btn" data-act="shot-with" data-id="${sh.id}">${sh.with === 'a' || sh.with === 'b' ? avatar(sh.with) : '👫'} ${esc(withWho)}</button>
        <span class="grow"></span>
        <span class="handle" data-drag="1" aria-label="Drag to reorder">⋮⋮</span>
        <button class="x" data-act="item-del" data-id="${sh.id}" aria-label="Delete">×</button>
      </div>
      ${field(sh, 'title', { tag: 'textarea', cls: 'shot-title', ph: 'Describe the shot, e.g. walking hand in hand on the snow', enter: 'shot' })}
      <div class="refs">
        ${refs.map((r) => `<div class="ph ref" data-rid="${r.id}"><button class="ph-open" data-act="photo-view" data-id="${r.id}"><img data-pid="${r.id}" alt="Pose idea"></button></div>`).join('')}
        <label class="ph add ref"><span>＋</span><small>Pose pic</small><input type="file" accept="image/*" multiple hidden data-upload="1" data-day="${sh.dayId}" data-shot="${sh.id}"></label>
      </div>
      <div class="shot-link">
        ${field(sh, 'link', { type: 'url', cls: 'link-in', ph: 'Paste an Instagram or Pinterest link' })}
        ${url ? `<a class="open-link" href="${esc(url)}" target="_blank" rel="noopener">Open ${linkName(url)} ↗</a>` : ''}
      </div>
      ${field(sh, 'note', { tag: 'textarea', cls: 'shot-note', ph: 'Notes: angle, time of day, outfit…' })}
    </div>`;
}
function keyTimesBox(list, heading) {
  if (!list.length) return '';
  return `<section class="keytimes"><b>⏰ ${heading}</b>${list.map((k) => {
    const cd = countdownTo(k.when);
    return `<div class="kt"><span class="kt-time">${k.day != null ? `<small>Day ${k.day + 1}</small>` : ''}${esc(fmtTime(k.time))}</span>
      <span class="kt-text">${esc(k.text || 'Untitled')}</span>${cd ? `<span class="kt-cd">${cd}</span>` : ''}</div>`;
  }).join('')}</section>`;
}

function viewOverview(trip, days) {
  const n = days.length;
  const end = trip.start ? addDays(trip.start, Math.max(0, n - 1)) : '';
  const d = trip.start ? daysUntil(trip.start) : null;
  const todos = all('todo').filter((x) => x.tripId === trip.id);
  const done = todos.filter((t) => t.done).length;
  const stays = [];
  days.forEach((x, i) => {
    const s = (x.stay || '').trim();
    if (!s) return;
    const last = stays[stays.length - 1];
    if (last && last.name === s && last.to === i - 1) last.to = i; else stays.push({ name: s, from: i, to: i });
  });
  const mineOpen = todos.filter((t) => !t.done && t.assignee && t.assignee === me());
  const contacts = (trip.info || '').match(/[\w.+-]+@[\w-]+\.[\w.]+|\+?\d[\d\s-]{8,}\d/g) || [];
  return `
    <section class="hero" data-rid="${trip.id}">
      <button class="emoji-btn" data-act="emoji" data-id="${trip.id}" aria-label="Change icon">${esc(trip.emoji || '🧳')}</button>
      ${field(trip, 'destination', { cls: 'kicker-in', ph: 'Where to?' })}
      ${field(trip, 'name', { tag: 'textarea', cls: 'serif big', ph: 'Trip name' })}
      <div class="daterow"><span class="label">Starts</span>${field(trip, 'start', { type: 'date', cls: 'date-in' })}
        <span class="muted small">${n} day${n === 1 ? '' : 's'}${end ? ` · until ${fmtDay(end)}` : ''}</span></div>
      ${d != null && d > 0 ? `<p class="countdown">${d} days to go</p>` : d === 0 ? '<p class="countdown">Starts today ✨</p>' : ''}
    </section>

    ${(() => {
      const keys = [];
      days.forEach((x, i) => {
        const date = trip.start ? addDays(trip.start, i) : '';
        [...itemsOf('plan', x.id), ...itemsOf('todo', x.id)].filter((r) => r.time && isKey(r) && !r.done)
          .forEach((r) => keys.push({ day: i, time: r.time, text: r.text, when: whenOf(date, r.time) }));
      });
      keys.sort((a, b) => a.day - b.day || a.time.localeCompare(b.time));
      return keyTimesBox(keys, 'Important times');
    })()}

    <div class="sec-head"><h2 class="sec">Before we go</h2><span class="sec-note">${(() => { const pre = itemsOf('todo', `pre:${trip.id}`); return pre.length ? `${pre.filter((t) => t.done).length}/${pre.length} done` : ''; })()}</span></div>
    <section class="card list">
      ${itemsOf('todo', `pre:${trip.id}`).map((t) => todoRow(t, false)).join('')}
      <button class="rowadd" data-act="add-item" data-kind="todo" data-day="pre:${trip.id}">+ Add (bookings, packing, cash…)</button>
    </section>

    ${todos.length ? `<section class="card">
      <div class="row-between"><span class="label">To-dos across the trip</span><b>${done}/${todos.length}</b></div>
      <span class="bar"><span style="width:${(done / todos.length) * 100}%"></span></span>
      ${mineOpen.length ? `<p class="small muted mt8">${avatar(me())} ${mineOpen.length} on you: ${mineOpen.slice(0, 3).map((t) => esc(t.text)).join(' · ')}${mineOpen.length > 3 ? '…' : ''}</p>` : ''}
    </section>` : ''}

    <h2 class="sec">Days</h2>
    <section class="card list">
      ${days.map((x, i) => {
        const td = itemsOf('todo', x.id);
        const ph = itemsOf('photo', x.id).filter((p) => !p.shotId).length;
        const shots = itemsOf('shot', x.id).length;
        const msgs = itemsOf('comment', x.id).length;
        return `<a class="dayrow" href="#/t/${trip.id}/${i + 1}" data-rid="${x.id}">
          <span class="dr-num">${pad2(i + 1)}</span>
          <span class="dr-body"><span class="dr-title">${esc(x.title || `Day ${i + 1}`)}</span>
            <span class="dr-sub">${trip.start ? fmtDay(addDays(trip.start, i)) : ''}${x.stay ? ` · 🛏 ${esc(x.stay)}` : ''}</span>
            ${td.length || ph || msgs || shots ? `<span class="dr-meta">${td.length ? `✓ ${td.filter((t) => t.done).length}/${td.length}` : ''}${ph ? ` · 👗 ${ph}` : ''}${shots ? ` · 📸 ${shots}` : ''}${msgs ? ` · 💬 ${msgs}` : ''}</span>` : ''}</span>
          <span class="dr-go">›</span>
        </a>`;
      }).join('')}
    </section>
    <button class="btn wide" data-act="day-add" data-trip="${trip.id}" data-after="${n}">+ Add a day</button>

    ${stays.length ? `<h2 class="sec">Where we’re staying</h2>
      <section class="card list">${stays.map((s) => `
        <div class="srow"><span>🛏</span><span class="grow"><b>${esc(s.name)}</b>
          <span class="muted small">${trip.start ? `${fmtShort(addDays(trip.start, s.from))} – ${fmtShort(addDays(trip.start, s.to + 1))}` : `Day ${s.from + 1}${s.to > s.from ? `–${s.to + 1}` : ''}`}</span></span></div>`).join('')}
      </section>` : ''}

    <h2 class="sec">Trip details</h2>
    <section class="card">
      ${field(trip, 'info', { tag: 'textarea', cls: 'plain-in', ph: 'Package, price, hotels, agent contacts, PNRs…', rows: 3 })}
      ${contacts.length ? `<p class="links-row">${contacts.map((c) => linkify(esc(c))).join('')}</p>` : ''}
    </section>

    <h2 class="sec">Offline</h2>
    <section class="card offline">
      <p id="offline-status" class="small">${offlineLine(trip.id)}</p>
      <p class="hint">Plans and lists already work without internet. Save the photos too, in case the hills have no signal.</p>
      <button class="btn small" data-act="offline-save" data-trip="${trip.id}">📥 Save all photos on this phone</button>
    </section>

    <div class="pager"><span></span>${n ? `<a class="btn primary" href="#/t/${trip.id}/1">Start with Day 1 ›</a>` : ''}</div>
    <div class="dayfoot"><span></span><button class="btn link small danger" data-act="trip-del" data-id="${trip.id}">Delete this trip</button></div>`;
}

function viewDay(trip, day, pg, total) {
  const date = trip.start ? addDays(trip.start, pg - 1) : '';
  const plan = itemsOf('plan', day.id);
  const places = itemsOf('place', day.id);
  const todos = itemsOf('todo', day.id);
  const comments = itemsOf('comment', day.id).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0));
  const look = day.look || {};
  const w = me();
  const showHeads = day.headsup || S.showHeadsup.has(day.id);
  // latest change on this day by anyone
  const dayRecs = [day, ...plan, ...places, ...todos, ...itemsOf('photo', day.id)];
  const latest = dayRecs.reduce((m, r) => ((r.updatedAt || 0) > (m.updatedAt || 0) ? r : m), {});

  const outfit = (who) => {
    const photos = itemsOf('photo', day.id).filter((p) => p.who === who && !p.shotId);
    return `
      <div class="outfit">
        <p class="who">${avatar(who)}${esc(nameOf(who))}</p>
        <div class="pgrid">
          ${photos.map((p) => {
            const rx = Object.entries(p.reactions || {}).filter(([, v]) => v);
            const mineR = (p.reactions || {})[w];
            return `<div class="ph" data-rid="${p.id}">
              <button class="ph-open" data-act="photo-view" data-id="${p.id}"><img data-pid="${p.id}" alt="Outfit photo"></button>
              <button class="ph-heart ${mineR ? 'on' : ''}" data-act="react" data-id="${p.id}" data-r="❤️" aria-label="React">${mineR || '♡'}</button>
              ${rx.length ? `<span class="ph-rx">${rx.map(([k, v]) => `<i title="${esc(nameOf(k))}">${v}</i>`).join('')}</span>` : ''}
            </div>`;
          }).join('')}
          <label class="ph add"><span>＋</span><small>Photo</small><input type="file" accept="image/*" multiple hidden data-upload="1" data-day="${day.id}" data-who="${who}"></label>
        </div>
        ${field(day, who === 'a' ? 'noteA' : 'noteB', { tag: 'textarea', cls: 'onote', ph: 'What I’m wearing…' })}
      </div>`;
  };
  const tools = (r) => `<span class="handle" data-drag="1" aria-label="Drag to reorder">⋮⋮</span>
    <button class="x" data-act="item-del" data-id="${r.id}" aria-label="Delete">×</button>`;

  return `
    <section class="hero day" data-rid="${day.id}">
      <p class="kicker">Day ${pad2(pg)}${date ? ` · ${fmt(date, { weekday: 'long', day: 'numeric', month: 'short' })}` : ''}</p>
      ${field(day, 'title', { tag: 'textarea', cls: 'serif big', ph: `What’s Day ${pg} about?` })}
      ${latest.by && latest.updatedAt ? `<p class="edited">${avatar(latest.by)} last edit ${ago(latest.updatedAt)}</p>` : ''}
    </section>

    <div class="stay" data-rid="${day.id}">
      <span class="stay-ico">🛏</span>
      <span class="grow"><span class="label">Tonight</span>${field(day, 'stay', { cls: 'stay-in', ph: 'Where are you staying?' })}</span>
    </div>

    ${showHeads ? `<section class="headsup"><b>Heads-up</b>${field(day, 'headsup', { tag: 'textarea', cls: 'heads-in', ph: 'Roads may close after snowfall…' })}</section>`
      : `<button class="add-heads" data-act="show-heads" data-day="${day.id}">⚠︎ Add a heads-up</button>`}

    ${keyTimesBox([...plan, ...todos].filter((r) => r.time && isKey(r) && !r.done).sort((a, b) => a.time.localeCompare(b.time))
      .map((r) => ({ time: r.time, text: r.text, when: whenOf(date, r.time) })), 'Don’t miss')}

    <div class="sec-head"><h2 class="sec">Plan</h2><span class="sec-note">${plan.length > 1 ? 'hold ⋮⋮ to reorder' : ''}</span></div>
    <ol class="timeline">
      ${plan.map((p) => `
        <li class="titem ${isKey(p) ? 'key' : ''}" data-rid="${p.id}">
          ${field(p, 'time', { type: 'time', cls: `t-time ${p.time ? '' : 'empty'}` })}
          <span class="t-dot"></span>
          <span class="t-body">${field(p, 'text', { tag: 'textarea', cls: 't-text', ph: 'What’s happening?', enter: 'plan' })}
            ${p.time ? `<span class="meta">${timeExtras(p)}</span>` : ''}</span>
          ${impBtn(p, true)}
          ${tools(p)}
        </li>`).join('')}
      <li class="tadd"><button data-act="add-item" data-kind="plan" data-day="${day.id}">+ Add to plan</button></li>
    </ol>

    <div class="sec-head"><h2 class="sec">Places to cover</h2><span class="sec-note">${places.length ? `${places.filter((p) => p.done).length}/${places.length} visited` : ''}</span></div>
    <section class="card list">
      ${places.map((p) => `
        <div class="prow ${p.done ? 'done' : ''}" data-rid="${p.id}">
          <button class="tick" data-act="toggle" data-id="${p.id}" aria-label="Visited">${p.done ? '✓' : ''}</button>
          <span class="grow">${field(p, 'name', { cls: 'p-name', ph: 'Place', enter: 'place' })}${field(p, 'note', { cls: 'p-note', ph: 'Add a note' })}</span>
          ${p.name ? `<a class="maplink" href="${mapLink(p.name, trip)}" target="_blank" rel="noopener">Map</a>` : ''}
          ${tools(p)}
        </div>`).join('')}
      <button class="rowadd" data-act="add-item" data-kind="place" data-day="${day.id}">+ Add a place</button>
    </section>

    <div class="sec-head"><h2 class="sec">What we’re wearing</h2></div>
    <section class="card">
      <div class="looks">${LOOKS.map(([k, l]) => `<button class="look ${look[k] ? 'on' : ''}" data-act="look" data-day="${day.id}" data-look="${k}">${l}</button>`).join('')}</div>
      <div class="outfits">${outfit('a')}${outfit('b')}</div>
    </section>

    <div class="sec-head"><h2 class="sec">Shot list</h2><span class="sec-note">${(() => { const sh = itemsOf('shot', day.id); return sh.length ? `${sh.filter((x) => x.done).length}/${sh.length} taken` : 'photos & reels to take'; })()}</span></div>
    <section class="shots">
      ${itemsOf('shot', day.id).map(shotRow).join('')}
    </section>
    <button class="btn wide" data-act="add-item" data-kind="shot" data-day="${day.id}">+ Add a shot idea</button>

    <div class="sec-head"><h2 class="sec">To-do</h2><span class="sec-note">${todos.length ? `${todos.filter((t) => t.done).length}/${todos.length} done` : ''}</span></div>
    <section class="card list">
      ${todos.map((t) => todoRow(t, true)).join('')}
      <button class="rowadd" data-act="add-item" data-kind="todo" data-day="${day.id}">+ Add a to-do</button>
    </section>

    <h2 class="sec">Notes</h2>
    <section class="card">${field(day, 'notes', { tag: 'textarea', cls: 'plain-in', ph: 'Food to try, booking numbers, reminders…', rows: 2 })}</section>

    <h2 class="sec">Chat about this day</h2>
    <section class="card chat">
      ${comments.length ? comments.map((c) => `
        <div class="msg ${c.who === w ? 'mine' : ''}" data-rid="${c.id}">
          ${c.who !== w ? avatar(c.who) : ''}
          <div class="bubble"><p>${linkify(esc(c.text))}</p><span>${esc(nameOf(c.who))} · ${ago(c.createdAt || c.updatedAt)}</span></div>
          ${c.who === w ? `<button class="x" data-act="item-del" data-id="${c.id}" aria-label="Delete">×</button>` : ''}
        </div>`).join('') : '<p class="muted small">Ideas, questions, “should we skip this?”…</p>'}
      <form class="chat-add" data-day="${day.id}"><input class="input" name="text" placeholder="Message" maxlength="1000" autocomplete="off"><button class="btn small primary" type="submit">Send</button></form>
    </section>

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
/* Inline editing                                                      */
/* ------------------------------------------------------------------ */
const pendingEdits = new Map();
function queueEdit(el) {
  const key = `${el.dataset.id}|${el.dataset.f}`;
  clearTimeout(pendingEdits.get(key));
  pendingEdits.set(key, setTimeout(() => commitEdit(el), 500));
}
function commitEdit(el) {
  const key = `${el.dataset.id}|${el.dataset.f}`;
  clearTimeout(pendingEdits.get(key)); pendingEdits.delete(key);
  const rec = S.recs.get(el.dataset.id);
  if (!rec) return;
  const v = el.value;
  if ((rec[el.dataset.f] ?? '') === v) return;
  patch(rec.id, { [el.dataset.f]: v }, { quiet: true });
}
document.addEventListener('input', (e) => {
  const el = e.target;
  if (!el.classList || !el.classList.contains('ed')) return;
  if (el.tagName === 'TEXTAREA') autosize(el);
  queueEdit(el);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.classList && el.classList.contains('ed')) {
    commitEdit(el);
    if (el.type === 'date' || el.type === 'time') { el.blur(); renderNow(); }
    return;
  }
  if (el.dataset && el.dataset.upload) uploadPhotos(el.dataset.day, el.dataset.who || '', [...el.files], el.dataset.shot || '');
});
document.addEventListener('focusout', (e) => { const el = e.target; if (el.classList && el.classList.contains('ed')) commitEdit(el); });

// Enter = new item below; Backspace on an empty item = delete it
document.addEventListener('keydown', (e) => {
  const el = e.target;
  if (!el.dataset || !el.dataset.enter) return;
  const rec = S.recs.get(el.dataset.id);
  if (!rec) return;
  const f = rec.kind === 'place' ? 'name' : rec.kind === 'shot' ? 'title' : 'text';
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    commitEdit(el);
    const list = itemsOf(rec.kind, rec.dayId);
    const created = newItem(rec.kind, rec.dayId, { order: orderAfter(list, S.recs.get(rec.id)) });
    focusLater(created.id, f);
  } else if (e.key === 'Backspace' && el.value === '' && el.dataset.f === f) {
    e.preventDefault();
    const list = itemsOf(rec.kind, rec.dayId);
    const prev = list[list.indexOf(rec) - 1];
    removeMany([rec.id]);
    if (prev) focusLater(prev.id, f, true); else { el.blur(); renderNow(); }
  }
});
function focusLater(id, f, atEnd) {
  const a = document.activeElement;
  if (a && a.blur) a.blur();
  renderNow();
  requestAnimationFrame(() => {
    const el = document.querySelector(`.ed[data-id="${CSS.escape(id)}"][data-f="${f}"]`);
    if (!el) return;
    el.focus();
    if (atEnd && el.setSelectionRange) el.setSelectionRange(el.value.length, el.value.length);
  });
}
function newItem(kind, dayId, extra = {}) {
  const day = S.recs.get(dayId);
  const tripId = day ? day.tripId : String(dayId).startsWith('pre:') ? dayId.slice(4) : '';
  const base = { tripId, dayId, order: extra.order ?? nextOrder(itemsOf(kind, dayId)) };
  const fields = {
    plan: { time: '', text: '' },
    place: { name: '', note: '', done: false },
    todo: { text: '', done: false, assignee: '', time: '' },
    shot: { title: '', type: 'photo', with: 'both', link: '', note: '', done: false },
  }[kind];
  return create(kind, { ...fields, ...extra, ...base }, { quiet: true });
}

/* ------------------------------------------------------------------ */
/* Drag to reorder (touch + mouse), via the ⋮⋮ handle                  */
/* ------------------------------------------------------------------ */
document.addEventListener('pointerdown', (e) => {
  const h = e.target.closest('[data-drag]');
  if (!h) return;
  const row = h.closest('[data-rid]');
  const listEl = row && row.parentElement;
  if (!row || !listEl) return;
  e.preventDefault();
  const rows = [...listEl.children].filter((r) => r.dataset && r.dataset.rid);
  const rects = rows.map((r) => r.getBoundingClientRect());
  const from = rows.indexOf(row);
  const startY = e.clientY;
  let to = from;
  S.dragging = true;
  row.classList.add('dragging');
  document.body.classList.add('drag-active');
  try { h.setPointerCapture(e.pointerId); } catch { /* ignore */ }
  const move = (ev) => {
    const dy = ev.clientY - startY;
    row.style.transform = `translateY(${dy}px)`;
    const y = rects[from].top + rects[from].height / 2 + dy;
    to = rects.findIndex((r) => y < r.top + r.height / 2);
    if (to < 0) to = rects.length - 1;
    const shift = rects[from].height;
    rows.forEach((r, i) => {
      if (r === row) return;
      r.style.transform = from < to && i > from && i <= to ? `translateY(${-shift}px)` : from > to && i >= to && i < from ? `translateY(${shift}px)` : '';
    });
  };
  const up = () => {
    h.removeEventListener('pointermove', move);
    h.removeEventListener('pointerup', up);
    h.removeEventListener('pointercancel', up);
    rows.forEach((r) => { r.style.transform = ''; });
    row.classList.remove('dragging');
    document.body.classList.remove('drag-active');
    window.getSelection && window.getSelection().removeAllRanges();
    S.dragging = false;
    if (to === from) { renderNow(); return; }
    const recs = rows.map((r) => S.recs.get(r.dataset.rid));
    const moving = recs[from];
    const rest = recs.filter((_, i) => i !== from);
    const before = rest[to - 1], after = rest[to];
    const order = before && after ? ((before.order ?? 0) + (after.order ?? 0)) / 2 : before ? (before.order ?? 0) + 1 : (after.order ?? 0) - 1;
    patch(moving.id, { order });
  };
  h.addEventListener('pointermove', move);
  h.addEventListener('pointerup', up);
  h.addEventListener('pointercancel', up);
});

/* ------------------------------------------------------------------ */
/* Photos                                                              */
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

async function uploadPhotos(dayId, who, files, shotId = '') {
  if (!files.length) return;
  toast(`Adding ${files.length} photo${files.length === 1 ? '' : 's'}…`);
  const day = S.recs.get(dayId);
  let order = nextOrder(itemsOf('photo', dayId).filter((p) => (shotId ? p.shotId === shotId : p.who === who && !p.shotId)));
  let ok = 0;
  for (const f of files) {
    try {
      const bytes = await compress(f);
      const pid = newId();
      await PH.put({ id: pid, ...(await encryptBytes(VAULT.key, bytes, pid)), updatedAt: Date.now() });
      S.photoURL.set(pid, URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' })));
      idbPut(pid, bytes);
      create('photo', { id: pid, tripId: day.tripId, dayId, who: shotId ? '' : who, shotId, order: order++, reactions: {} });
      ok++;
    } catch (e) {
      if (e && e.code === 'permission-denied') return renderRulesNeeded();
      toast(`A photo couldn’t be added: ${e.message || e}`);
    }
  }
  if (ok) {
    const a = document.activeElement;
    if (a && a.blur && $app.contains(a)) a.blur();
    renderNow();
    toast(ok === 1 ? 'Photo added' : `${ok} photos added`);
  }
}

async function photoURL(pid) {
  if (S.photoURL.has(pid)) return S.photoURL.get(pid);
  let bytes = await idbGet(pid);
  if (!bytes) {
    bytes = await fetchPhoto(pid);
    if (!bytes) return null;
    idbPut(pid, bytes);
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
  S.photoURL.set(pid, url);
  return url;
}

// Download every photo of a trip onto this phone (runs quietly when online)
async function fetchPhoto(pid) {
  const rec = await PH.get(pid);
  if (!rec || !rec.ct) return null;
  return decryptBytes(VAULT.key, rec, pid);
}
async function saveTripOffline(tripId, loud) {
  if (S.offlineBusy) return;
  const ids = all('photo').filter((p) => p.tripId === tripId).map((p) => p.id);
  S.offlineBusy = true;
  let have = 0, failed = 0;
  for (const id of ids) {
    if (await idbHas(id)) { have++; continue; }
    try {
      const bytes = await fetchPhoto(id);
      if (bytes) { await idbPut(id, bytes); have++; } else failed++;
    } catch { failed++; }
    if (loud) toast(`Saving photos for offline… ${have}/${ids.length}`);
  }
  S.offlineBusy = false;
  S.offline[tripId] = { have, total: ids.length };
  const el = document.getElementById('offline-status');
  if (el) el.innerHTML = offlineLine(tripId);
  if (loud) toast(failed ? `${have}/${ids.length} saved. Try again with better internet.` : `All ${ids.length} photos saved on this phone ✓`);
}
function offlineLine(tripId) {
  const o = S.offline[tripId];
  if (!o) return 'Checking offline photos…';
  if (!o.total) return 'No photos yet';
  const word = o.total === 1 ? 'photo' : 'photos';
  return o.have >= o.total ? `✓ ${o.total === 1 ? 'The' : `All ${o.total}`} ${word} saved on this phone` : `${o.have}/${o.total} ${word} saved on this phone`;
}
function hydratePhotos() {
  document.querySelectorAll('img[data-pid]').forEach(async (img) => {
    try { const u = await photoURL(img.dataset.pid); if (u) img.src = u; else img.closest('.ph').classList.add('missing'); }
    catch { const ph = img.closest('.ph'); if (ph) ph.classList.add('missing'); }
  });
}

function photoViewer(id) {
  const p = S.recs.get(id);
  if (!p) return;
  const w = me();
  const rx = p.reactions || {};
  openSheet(`${nameOf(p.who)}’s outfit`, `
    <div class="viewer"><img id="viewer-img" alt="Outfit photo"></div>
    <div class="reacts">${REACTIONS.map((r) => `<button class="react ${rx[w] === r ? 'on' : ''}" data-act="react" data-id="${id}" data-r="${r}" data-sheet="1">${r}</button>`).join('')}</div>
    <p class="muted small center">${['a', 'b'].filter((k) => rx[k]).map((k) => `${esc(nameOf(k))} ${rx[k]}`).join(' · ') || 'React to this look'}</p>
    <div class="stack"><button class="btn link danger" data-act="photo-del" data-id="${id}">Delete photo</button></div>`);
  photoURL(id).then((u) => { const i = document.getElementById('viewer-img'); if (i && u) i.src = u; });
}

/* ------------------------------------------------------------------ */
/* Sheets                                                              */
/* ------------------------------------------------------------------ */
function openSheet(title, body) {
  $sheet.innerHTML = `
    <div class="backdrop" data-act="close-sheet"></div>
    <div class="panel" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <div class="grabber"></div>
      <header><button class="btn link" data-act="close-sheet">Close</button><h3>${esc(title)}</h3><span style="width:56px"></span></header>
      <div class="panel-body">${body}</div>
    </div>`;
  $sheet.classList.add('open');
  document.body.classList.add('noscroll');
}
function closeSheet() {
  $sheet.classList.remove('open'); $sheet.innerHTML = ''; document.body.classList.remove('noscroll');
  if (S.pendingRender) render();
}

function formSheet({ title, fields, values = {}, submit = 'Save', onSubmit }) {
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
    </form>`);
  const form = document.getElementById('sheet-form');
  form.onsubmit = (e) => {
    e.preventDefault();
    const out = {};
    fields.forEach((f) => { const el = form.elements[f.name]; out[f.name] = el ? String(el.value).trim() : ''; });
    closeSheet();
    onSubmit(out);
  };
}

function tripSheet() {
  formSheet({
    title: 'New trip',
    values: { emoji: '🏔️', days: 4 },
    fields: [
      { name: 'name', label: 'Trip name', placeholder: 'Manali & Kasol', required: true },
      { name: 'destination', label: 'Where', placeholder: 'Himachal Pradesh' },
      { name: 'start', label: 'First day', type: 'date' },
      { name: 'days', label: 'Number of days', type: 'number' },
      { name: 'emoji', label: 'Icon', type: 'emoji' },
      { name: 'itinerary', label: 'Paste itinerary (optional)', type: 'textarea', rows: 6,
        placeholder: 'Day 01 | Arrival… • … Day 02 | …', hint: 'Paste the day-wise plan from your travel agent. Days, stays, places and warnings are filled in for you.' },
    ],
    submit: 'Create trip',
    onSubmit: (v) => {
      const parsed = v.itinerary ? parseItinerary(v.itinerary) : [];
      const count = Math.max(parsed.length, Math.min(60, Math.max(1, Number(v.days) || 1)));
      const t = createTrip({ name: v.name, destination: v.destination, start: v.start, emoji: v.emoji || '🧳', info: '' },
        Array.from({ length: count }, (_, i) => {
          const p = parsed[i] || {};
          return { title: p.title || '', stay: p.stay || '', headsup: p.headsup || '', plan: p.plan || [], places: p.places || [] };
        }));
      if (parsed.length) toast(`Filled in ${parsed.length} days from the itinerary`);
      go(t.id, 0);
    },
  });
}

// days: [{ title, stay, headsup, notes, plan:[str|{time,text}], places:[str|{name,note}], todos:[str] }]
function createTrip(info, days) {
  const q = { quiet: true };
  const t = create('trip', info, q);
  days.forEach((d, i) => {
    const day = create('day', { tripId: t.id, order: i, title: d.title || '', stay: d.stay || '', headsup: d.headsup || '', notes: d.notes || '', look: {}, noteA: '', noteB: '' }, q);
    const base = { tripId: t.id, dayId: day.id };
    (d.plan || []).forEach((p, k) => create('plan', { ...base, order: k, ...(typeof p === 'string' ? splitTime(p) : { time: p.time || '', text: p.text || '' }) }, q));
    (d.places || []).forEach((p, k) => create('place', { ...base, order: k, done: false, ...(typeof p === 'string' ? { name: p, note: '' } : { name: p.name || '', note: p.note || '' }) }, q));
    (d.todos || []).forEach((x, k) => create('todo', { ...base, order: k, done: false, assignee: '', text: typeof x === 'string' ? x : (x.text || '') }, q));
  });
  renderNow();
  return t;
}

function childIds(dayId) { return [...S.recs.values()].filter((r) => r.dayId === dayId).map((r) => r.id); }
function photoIdsIn(ids) { return ids.filter((id) => (S.recs.get(id) || {}).kind === 'photo'); }

/* ---------- private import link (#import=…) ---------- */
function readImportFromHash() {
  const m = location.hash.match(/^#import=([A-Za-z0-9_-]+)/);
  if (!m) return false;
  try {
    const b64 = m[1].replace(/-/g, '+').replace(/_/g, '/');
    S.pendingImport = JSON.parse(new TextDecoder().decode(b64ToBytes(b64 + '==='.slice((b64.length + 3) % 4))));
  } catch { toast('That import link is broken'); }
  history.replaceState(null, '', location.pathname + location.search + '#/');
  if (S.pendingImport && S.loaded) { const p = S.pendingImport; S.pendingImport = null; importSheet(p); }
  return true;
}
function importSheet(data) {
  if (!data || !data.trip || !Array.isArray(data.days)) return toast('That import link is broken');
  const exists = trips().find((t) => t.name === data.trip.name && t.start === data.trip.start);
  S.importData = data;
  openSheet('Add trip', `
    <div class="stack">
      <p class="big-emoji">${esc(data.trip.emoji || '🧳')}</p>
      <p><b>${esc(data.trip.name)}</b><br><span class="muted">${esc(data.trip.destination || '')}${data.trip.start ? ` · from ${fmtShort(data.trip.start)}` : ''} · ${data.days.length} days</span></p>
      ${exists ? '<p class="warn">You already have this trip. Adding it again will create a copy.</p>' : ''}
      <button class="btn primary" data-act="import-go">Add to our trips</button>
    </div>`);
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */
const ACT = {
  reload: () => location.reload(),
  'close-sheet': () => closeSheet(),
  'ask-who': () => askWho(),
  'set-me': (d) => { setMe(d.who); closeSheet(); renderNow(); pingPresence(true); toast(`Hi ${nameOf(d.who)} 👋`); },
  'names-edit': () => formSheet({
    title: 'Our names', values: names(),
    fields: [{ name: 'a', label: 'Name 1', required: true }, { name: 'b', label: 'Name 2', required: true }],
    onSubmit: (v) => { patch('names', { kind: 'names', a: v.a, b: v.b }); if (!me()) askWho(); },
  }),
  'trip-new': () => tripSheet(),
  'trip-del': (d) => {
    const t = S.recs.get(d.id);
    if (!t || !confirm(`Delete “${t.name || 'this trip'}” with all its days, photos and chat?`)) return;
    const ids = [...S.recs.values()].filter((r) => r.tripId === t.id).map((r) => r.id);
    const photos = photoIdsIn(ids);
    go(null);
    removeMany([...ids, t.id], 'Trip', () => photos.forEach(dropPhoto));
  },
  emoji: (d) => openSheet('Trip icon', `<div class="emojis big">${EMOJIS.map((e) => `<button data-act="emoji-set" data-id="${d.id}" data-e="${e}">${e}</button>`).join('')}</div>`),
  'emoji-set': (d) => { closeSheet(); patch(d.id, { emoji: d.e }); },
  'day-add': (d) => {
    const ds = daysOf(d.trip);
    const after = Number(d.after);
    const prev = ds[after - 1];
    const order = prev ? orderAfter(ds, prev) : ds.length ? (ds[0].order ?? 0) - 1 : 0;
    const day = create('day', { tripId: d.trip, order, title: '', stay: '', headsup: '', notes: '', look: {}, noteA: '', noteB: '' }, { quiet: true });
    const idx = daysOf(d.trip).findIndex((x) => x.id === day.id);
    go(d.trip, idx + 1);
    requestAnimationFrame(() => focusLater(day.id, 'title'));
  },
  'day-del': (d) => {
    const day = S.recs.get(d.day);
    if (!day || !confirm('Delete this day with its plan, places, to-dos, photos and chat?')) return;
    const { page } = route();
    const ids = [...childIds(day.id), day.id];
    const photos = photoIdsIn(ids);
    go(day.tripId, Math.max(0, page - 1));
    removeMany(ids, 'Day', () => photos.forEach(dropPhoto));
  },
  'show-heads': (d) => { S.showHeadsup.add(d.day); focusLater(d.day, 'headsup'); },
  'add-item': (d) => { const r = newItem(d.kind, d.day); focusLater(r.id, d.kind === 'place' ? 'name' : d.kind === 'shot' ? 'title' : 'text'); },
  'item-del': (d) => {
    const r = S.recs.get(d.id);
    if (!r) return;
    const refs = r.kind === 'shot' ? all('photo').filter((p) => p.shotId === r.id).map((p) => p.id) : [];
    removeMany([r.id, ...refs], { plan: 'Plan item', place: 'Place', todo: 'To-do', comment: 'Message', shot: 'Shot' }[r.kind] || 'Item', () => refs.forEach(dropPhoto));
  },
  undo: () => {
    const items = S.undo; S.undo = null;
    $toast.classList.remove('show');
    (items || []).forEach((r) => { const { id, ...rest } = r; S.recs.set(id, r); writeEnc(id, rest); });
    renderNow();
    toast('Restored');
  },
  toggle: (d) => { const r = S.recs.get(d.id); if (r) patch(r.id, { done: !r.done }); },
  assign: (d) => {
    const r = S.recs.get(d.id); if (!r) return;
    const nextA = { '': 'a', a: 'b', b: '' }[r.assignee || ''];
    patch(r.id, { assignee: nextA });
    toast(nextA ? `Assigned to ${nameOf(nextA)}` : 'Unassigned');
  },
  look: (d) => { const x = S.recs.get(d.day); if (x) patch(x.id, { look: { [d.look]: !(x.look || {})[d.look] } }); },
  react: (d) => {
    const w = me();
    if (!w) return askWho();
    const p = S.recs.get(d.id); if (!p) return;
    const cur = (p.reactions || {})[w];
    patch(p.id, { reactions: { [w]: cur === d.r ? '' : d.r } });
    if (d.sheet) photoViewer(d.id);
  },
  'photo-view': (d) => photoViewer(d.id),
  'photo-del': (d) => {
    closeSheet();
    removeMany([d.id], 'Photo', () => dropPhoto(d.id));
  },
  'face-unlock': async (d) => {
    if (!d.auto) gateMsg('Look at your phone…', true);
    try {
      // automatic try: give up quickly if iPhone doesn't show Face ID; a tap gets longer
      const v = await V.faceUnlock(d.auto ? 12000 : 30000);
      await openSpace(v);
    } catch (e) {
      V.cancelFace();
      const quiet = d.auto && e && (e.name === 'NotAllowedError' || e.name === 'TimeoutError');
      renderFaceGate(false, quiet ? '' : faceErr(e));
    }
  },
  'reset-phone': async () => {
    if (!confirm('Reset vault settings on this phone? Your trips stay safe in the vault. You’ll enter the vault name and passphrase again.')) return;
    V.cancelFace();
    await V.faceOff();
    try { localStorage.removeItem('tt_face_skip'); } catch { /* ignore */ }
    location.reload();
  },
  'use-pass': () => renderVaultGate(),
  'face-skip': () => { try { localStorage.setItem('tt_face_skip', '1'); } catch { /* ignore */ } closeSheet(); toast('You can turn on Face ID later at the bottom of the trips list'); },
  'face-offer': () => { try { localStorage.removeItem('tt_face_skip'); } catch { /* ignore */ } faceStep(VAULT && VAULT.secret ? 'create' : 'pass'); },
  'face-setup': () => (VAULT && VAULT.secret ? ACT['face-create']() : faceStep('pass')),
  'face-create': async () => {
    try {
      S.faceCred = await V.faceCreate(`Trips · ${VAULT.name}`);
      if (S.faceCred.out) return finishFace(S.faceCred.out);
      faceStep('confirm');
    } catch (e) { faceStep('create', faceErr(e)); }
  },
  'face-confirm': async () => {
    try { await finishFace(await V.faceAssert(S.faceCred.credId, S.faceCred.prfSalt)); }
    catch (e) { faceStep('confirm', faceErr(e)); }
  },
  'face-off': async () => {
    if (!confirm('Turn off Face ID? This phone will stay unlocked instead.')) return;
    await V.faceOff();
    if (VAULT) await V.rememberVault({ id: VAULT.id, key: VAULT.key, name: VAULT.name });
    renderNow(); toast('Face ID is off');
  },
  'vault-back': () => { S.newVault = null; renderVaultGate(); },
  'legacy-move': () => moveLegacy(),
  'vault-lock': async () => {
    if (V.faceInfo()) { location.reload(); return; }
    if (!confirm('Lock the vault on this phone? You’ll need the name and passphrase again.')) return;
    await V.forgetVault();
    if (S.unsub) { try { S.unsub(); } catch { /* ignore */ } S.unsub = null; }
    VAULT = null; S.recs = new Map(); S.loaded = false; decCache.clear();
    renderVaultGate();
  },
  'time-clear': (d) => { const r = S.recs.get(d.id); if (r) { patch(r.id, { time: '', alarm: 0 }); toast('Time cleared'); } },
  alarm: (d) => alarmSheet(d.id),
  'alarm-pick': (d) => alarmSheet(d.id, d.min),
  'alarm-set': (d) => {
    const r = S.recs.get(d.id); if (!r) return;
    const minutes = Number(d.min) || 30;
    const dateEl = document.getElementById('alarm-date');
    let date = itemDate(r);
    if (!date && dateEl) { date = dateEl.value; if (!date) { toast('Pick a date first'); return; } }
    const when = whenOf(date, r.time);
    if (!when) return toast('This item needs a time');
    const day = S.recs.get(r.dayId);
    const trip = S.recs.get(r.tripId || (day && day.tripId));
    patch(r.id, { alarm: minutes, ...(String(r.dayId || '').startsWith('pre:') ? { date } : {}) });
    markAdded(r.id, minutes);
    closeSheet();
    openICS(`${(r.text || 'reminder').replace(/[^\w ]+/g, '').trim().slice(0, 40) || 'reminder'}.ics`, buildICS(r, when, minutes, trip && trip.name));
    if ('Notification' in window && Notification.permission === 'default') Notification.requestPermission().catch(() => {});
    toast(`Alarm ${alarmLabel(minutes)}. Tap Add in Calendar`);
  },
  'alarm-off': (d) => { const r = S.recs.get(d.id); if (!r) return; patch(r.id, { alarm: 0 }); closeSheet(); toast('Alarm removed here. Delete the event in Calendar too.'); },
  imp: (d) => { const r = S.recs.get(d.id); if (!r) return; const on = !isKey(r); patch(r.id, { important: on }); toast(on ? (r.time ? 'Marked important ⏰' : 'Marked important. Add a time to see it in Don’t miss.') : 'Not important'); },
  'shot-type': (d) => { const r = S.recs.get(d.id); if (!r) return; const i = SHOT_TYPES.findIndex((t) => t[0] === r.type); patch(r.id, { type: SHOT_TYPES[(i + 1) % SHOT_TYPES.length][0] }); },
  'shot-with': (d) => { const r = S.recs.get(d.id); if (!r) return; patch(r.id, { with: { both: 'a', a: 'b', b: 'both' }[r.with || 'both'] }); },
  'offline-save': (d) => saveTripOffline(d.trip, true),
  'import-go': () => {
    const data = S.importData; S.importData = null;
    closeSheet();
    const t = createTrip({ name: data.trip.name || 'Trip', destination: data.trip.destination || '', start: data.trip.start || '', emoji: data.trip.emoji || '🧳', info: data.trip.info || '' }, data.days);
    toast('Trip added');
    go(t.id, 0);
    if (!me()) setTimeout(askWho, 400);
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el.dataset); }
});

document.addEventListener('submit', (e) => {
  const f = e.target;
  if (!f.classList.contains('chat-add')) return;
  e.preventDefault();
  const text = f.text.value.trim();
  const day = S.recs.get(f.dataset.day);
  if (!text || !day) return;
  const w = me();
  if (!w) return askWho();
  f.text.value = '';
  create('comment', { tripId: day.tripId, dayId: day.id, who: w, text, order: Date.now() }, { quiet: true });
  f.text.blur();
  renderNow();
  requestAnimationFrame(() => { const inp = document.querySelector('.chat-add input'); if (inp) inp.focus(); });
});

// Swipe left/right between days (not while editing or dragging)
let touch = null;
document.addEventListener('touchstart', (e) => {
  if ($sheet.classList.contains('open') || e.touches.length !== 1) { touch = null; return; }
  touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), skip: !!e.target.closest('.chips, .pgrid, input, textarea, [data-drag]') };
}, { passive: true });
document.addEventListener('touchend', (e) => {
  if (!touch || touch.skip || S.dragging || isEditing()) { touch = null; return; }
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  const quick = Date.now() - touch.t < 600;
  touch = null;
  if (!quick || Math.abs(dx) < 90 || Math.abs(dx) < Math.abs(dy) * 2.5) return;
  const { tripId, page } = route();
  if (!tripId) return;
  const n = daysOf(tripId).length;
  if (dx < 0 && page < n) go(tripId, page + 1);
  if (dx > 0 && page > 0) go(tripId, page - 1);
}, { passive: true });

if (window.top !== window.self) { document.body.innerHTML = '<p style="padding:24px">Open this page directly.</p>'; throw new Error('framed'); }
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js').catch(() => {});

boot();
