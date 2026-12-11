import { FIREBASE_CONFIG } from './config.js';
import { LocalStore, FirebaseStore } from './store.js';
import * as C from './crypto.js';
import * as F from './faceid.js';

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */
const S = {
  store: null, user: null, meta: null, key: null, remembered: false,
  recs: new Map(), cache: new Map(), seq: 0, unsub: null, view: 'boot',
  tab: 'home', month: monthOf(today()), tripId: null, owner: 'all',
  tf: { tripId: null, days: [], cats: [], who: 'all', from: '', to: '' },
  hiddenAt: 0,
};

const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');

/* ------------------------------------------------------------------ */
/* Reference data                                                      */
/* ------------------------------------------------------------------ */
const CATS = [
  ['food', 'Food & dining', '🍜'], ['groceries', 'Groceries', '🛒'], ['bills', 'Rent & bills', '🏠'],
  ['transport', 'Transport', '🚕'], ['shopping', 'Shopping', '🛍️'], ['fun', 'Entertainment', '🎬'],
  ['travel', 'Travel', '✈️'], ['health', 'Health', '💊'], ['gifts', 'Gifts', '🎁'], ['other', 'Other', '📦'],
];
const INV = [
  ['stocks', 'Stocks', '#4F7CAC'], ['mf', 'Mutual funds', '#2A9D8F'], ['fd', 'Fixed deposit', '#E9C46A'],
  ['gold', 'Gold', '#B8862B'], ['pf', 'PPF / EPF', '#8E7DBE'], ['nps', 'NPS', '#5E8C61'],
  ['crypto', 'Crypto', '#E76F51'], ['cash', 'Savings / cash', '#94A3B8'], ['other', 'Other', '#B5B5B5'],
];
const GOAL_ICONS = ['🏠', '🚗', '💍', '✈️', '🎓', '👶', '🐶', '💻', '🌱', '🛋️', '⭐'];
const CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'SGD', 'AED', 'KRW'];
const catOf = (k) => CATS.find((c) => c[0] === k) || CATS[CATS.length - 1];
const invOf = (k) => INV.find((c) => c[0] === k) || INV[INV.length - 1];

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function newId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  return C.toB64(C.randomBytes(15)).replace(/[+/=]/g, 'x');
}
function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function monthOf(date) { return String(date || '').slice(0, 7); }
function shiftMonth(m, by) {
  const [y, mo] = m.split('-').map(Number);
  const d = new Date(y, mo - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}
function monthLabel(m) {
  const [y, mo] = m.split('-').map(Number);
  return new Date(y, mo - 1, 1).toLocaleString('en-IN', { month: 'long', year: 'numeric' });
}
function parseDate(s) { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); }
function fmtDate(s, withYear) {
  if (!s) return '';
  const d = parseDate(s);
  const opts = { day: 'numeric', month: 'short' };
  if (withYear || d.getFullYear() !== new Date().getFullYear()) opts.year = 'numeric';
  return d.toLocaleDateString('en-IN', opts);
}
function daysUntil(s) { return Math.round((parseDate(s) - parseDate(today())) / 86400000); }
function num(v) { const n = parseFloat(String(v ?? '').replace(/[,\s₹$€£]/g, '')); return Number.isFinite(n) ? n : 0; }
function money(n, compact) {
  const cur = settings().currency || 'INR';
  const opts = { style: 'currency', currency: cur, maximumFractionDigits: Math.abs(n) >= 1000 || Number.isInteger(n) ? 0 : 2 };
  if (compact && Math.abs(n) >= 100000) { opts.notation = 'compact'; opts.maximumFractionDigits = 1; }
  try { return new Intl.NumberFormat(cur === 'INR' ? 'en-IN' : undefined, opts).format(n); } catch { return `${cur} ${Math.round(n)}`; }
}
function pct(n) { return `${n >= 0 ? '+' : ''}${n.toFixed(1)}%`; }
function list(kind) { return [...S.recs.values()].filter((r) => r.kind === kind); }
function settings() {
  const s = S.recs.get('settings') || {};
  return { names: { a: 'Me', b: 'Partner', ...(s.names || {}) }, currency: s.currency || 'INR', quickKey: s.quickKey || '' };
}
function nm(who) { const n = settings().names; return who === 'a' ? n.a : who === 'b' ? n.b : 'Joint'; }
function toast(msg) {
  $toast.textContent = msg; $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 2400);
}
function dot(who) { return `<span class="dot dot-${who}"></span>`; }

/* ------------------------------------------------------------------ */
/* Data: encrypt → store, decrypt ← store                              */
/* ------------------------------------------------------------------ */
async function save(obj) {
  obj.id = obj.id || newId();
  obj.updatedAt = Date.now();
  const enc = await C.encryptJSON(S.key, obj, obj.id);
  S.cache.set(obj.id, { ct: enc.ct, obj });
  S.recs.set(obj.id, obj);
  renderMain();
  S.store.put({ id: obj.id, ...enc, updatedAt: obj.updatedAt }).catch((e) => toast(`Not saved: ${e.code || e.message}`));
  return obj;
}
async function remove(id) {
  S.recs.delete(id); S.cache.delete(id); renderMain();
  S.store.remove(id).catch((e) => toast(`Not deleted: ${e.code || e.message}`));
}
async function onRaw(raw) {
  const seq = ++S.seq;
  const next = new Map();
  let bad = 0;
  for (const r of raw) {
    const c = S.cache.get(r.id);
    if (c && c.ct === r.ct) { next.set(r.id, c.obj); continue; }
    try {
      const obj = await C.decryptJSON(S.key, r, r.id);
      obj.id = r.id;
      S.cache.set(r.id, { ct: r.ct, obj });
      next.set(r.id, obj);
    } catch { bad++; }
    if (!S.key) return;
  }
  if (seq !== S.seq || !S.key) return;
  S.recs = next;
  if (bad) toast(`${bad} record(s) couldn't be decrypted`);
  renderMain();
  startInbox();
  if (!S.fixing && list('expense').some((r) => String(r.id).startsWith('qa-') && !r.qaChecked)) { S.fixing = true; fixOldQuickAdds().finally(() => { S.fixing = false; }); }
}

/* ------------------------------------------------------------------ */
/* Boot, auth, vault                                                   */
/* ------------------------------------------------------------------ */
async function boot() {
  renderBoot('Opening Twofold…');
  S.store = FIREBASE_CONFIG ? new FirebaseStore(FIREBASE_CONFIG) : new LocalStore();
  try { await S.store.init(); } catch (e) {
    return renderMessage('Couldn’t load', 'Twofold needs a connection the first time it opens. Check your internet and try again.', true);
  }
  S.store.onAuth((user) => {
    S.user = user;
    if (!user) { clearSession(); renderLogin(); return; }
    afterAuth();
  });
}

async function afterAuth() {
  renderBoot('Checking your vault…');
  let meta;
  try { meta = await S.store.getMeta(); } catch (e) {
    if (e && e.code === 'permission-denied') return renderNotAllowed();
    return renderMessage('Couldn’t reach your vault', esc(e.message || e), true);
  }
  S.meta = meta;
  if (!meta) return renderVaultCreate();
  if (F.faceInfo()) return renderVaultUnlock('', true);
  const k = await C.loadRememberedKey();
  if (k && await C.checkVerifier(k, meta.verifier)) { S.remembered = true; return openVault(k); }
  renderVaultUnlock();
}

/* ------------------------------------------------------------------ */
/* Quick add inbox (Back Tap → Shortcut → Firestore inbox → here)       */
/* ------------------------------------------------------------------ */
function startInbox() {
  const k = settings().quickKey;
  if (!k || !S.key || !S.store.col || S.inboxKey === k) return;
  if (S.inboxUnsub) { try { S.inboxUnsub(); } catch { /* ignore */ } }
  S.inboxKey = k;
  S.inbox = S.store.col(`inbox/${k}/entries`);
  S.inboxStatus = 'connecting';
  S.inboxUnsub = S.inbox.subscribe((list) => { S.inboxStatus = 'ok'; S.inboxSeen = (S.inboxSeen || 0) + list.length; processInbox(list); updateInboxLine(); },
    (e) => { S.inboxStatus = `error: ${(e && (e.code || e.message)) || e}`; updateInboxLine(); });
}
function stopInbox() {
  if (S.inboxUnsub) { try { S.inboxUnsub(); } catch { /* ignore */ } }
  S.inboxUnsub = null; S.inboxKey = null; S.inbox = null;
}
function catFromLabel(label) {
  const l = String(label || '').toLowerCase().replace(/[^a-z& ]/g, '').trim();
  if (!l) return 'other';
  const hit = CATS.find((c) => c[1].toLowerCase() === l || c[0] === l) || CATS.find((c) => c[1].toLowerCase().includes(l) || l.includes(c[1].toLowerCase().split(' ')[0]));
  return hit ? hit[0] : 'other';
}
// Back Tap expenses created by an older version of the app (on either phone) were split
// equally. Correct each one once; after that, a manual change to the split is kept.
async function fixOldQuickAdds() {
  if (!S.key) return;
  for (const r of list('expense')) {
    if (String(r.id).startsWith('qa-') && !r.qaChecked) {
      await save({ ...r, split: r.split === 'equal' ? (r.paidBy === 'b' ? 'b' : 'a') : r.split, qaChecked: 1 });
    }
  }
}
async function processInbox(entries) {
  if (!S.key || !entries || !entries.length) return;
  const added = [], skipped = [];
  for (const e of entries) {
    const id = `qa-${e.id}`;
    const amount = num(e.amount);
    if (!S.recs.has(id) && amount > 0) {
      const category = catFromLabel(e.category);
      const date = /^\d{4}-\d{2}-\d{2}$/.test(e.date || '') ? e.date : today();
      const note = String(e.note || '').trim();
      // same id on both phones → never added twice
      await save({ id, kind: 'expense', title: note || catOf(category)[1], amount, category, date, paidBy: e.by === 'b' ? 'b' : 'a', split: e.by === 'b' ? 'b' : 'a', tripId: '', note: 'Added with Back Tap', qaChecked: 1 });
      added.push(`${money(amount)} ${catOf(category)[2]}`);
    } else if (!S.recs.has(id)) {
      skipped.push(String(e.amount || '').slice(0, 12));
    }
    S.inbox.remove(e.id).catch(() => {});
  }
  if (added.length) toast(`⚡ Added ${added.join(', ')}`);
  else if (skipped.length) toast(`⚠️ Back Tap entry skipped: the amount was “${skipped[0]}”, not a number. In the shortcut’s Text, replace AMOUNT with the Provided Input variable.`);
}

function inboxLine() {
  const st = S.inboxStatus;
  if (st === 'ok') return '✅ Twofold is listening for Back Tap entries.';
  if (st === 'connecting' || !st) return '⏳ Connecting to the inbox…';
  return `⚠️ Twofold can’t read the inbox (${esc(st.replace('error: ', ''))}). Check that the latest rules are published in Firebase.`;
}
function updateInboxLine() { const el = document.getElementById('inbox-line'); if (el) el.innerHTML = inboxLine(); }

const SHORTCUT_CATS = () => CATS.map((c) => c[1]).join('\n');
function quickURL(k) {
  return `https://firestore.googleapis.com/v1/projects/${FIREBASE_CONFIG ? FIREBASE_CONFIG.projectId : 'PROJECT'}/databases/(default)/documents/inbox/${k}/entries?key=${FIREBASE_CONFIG ? FIREBASE_CONFIG.apiKey : 'KEY'}`;
}
function quickBody(by) {
  return `{"fields":{"amount":{"stringValue":"AMOUNT"},"category":{"stringValue":"CATEGORY"},"note":{"stringValue":"NOTE"},"by":{"stringValue":"${by}"}}}`;
}
async function quickSheet() {
  let k = settings().quickKey;
  if (!k) {
    k = [...crypto.getRandomValues(new Uint8Array(20))].map((b) => b.toString(16).padStart(2, '0')).join('');
    await save({ ...(S.recs.get('settings') || {}), id: 'settings', kind: 'settings', quickKey: k });
    startInbox();
  }
  let by = 'a';
  try { by = localStorage.getItem('tf_quick_by') || 'a'; } catch { /* ignore */ }
  const n = settings().names;
  const step = (i, html) => `<li><span class="qs-n">${i}</span><div>${html}</div></li>`;
  const copy = (what, label) => `<button class="btn small" data-act="copy" data-what="${what}">${label}</button>`;
  openSheet('⚡ Back Tap quick add', `
    <div class="stack">
      <p class="card info small" id="inbox-line">${inboxLine()}</p>
      <p class="muted">You build this once per phone in Apple’s <b>Shortcuts</b> app (about 5 minutes). After that: double-tap the back of the iPhone, type the amount, pick a category, add a note if you like, and it lands here.</p>
      <div class="field"><label class="lbl">This phone belongs to (who paid)</label>
        <div class="seg">${[['a', n.a], ['b', n.b]].map(([w, l]) => `<label><input type="radio" name="qby" value="${w}" ${by === w ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div></div>
      <ol class="qsteps">
        ${step(1, 'Open <b>Shortcuts</b> → <b>+</b> → name it <b>Add expense</b>.')}
        ${step(2, 'Add <b>Ask for Input</b> → Input type <b>Number</b> → prompt <i>Amount</i>.')}
        ${step(3, `Add <b>List</b> and paste these categories (one per line): ${copy('cats', 'Copy categories')}`)}
        ${step(4, 'Add <b>Choose from List</b> → prompt <i>Category</i>.')}
        ${step(5, 'Add <b>Ask for Input</b> → Input type <b>Text</b> → prompt <i>Description (optional)</i>.')}
        ${step(6, `Add <b>Text</b> and paste this: ${copy('body', 'Copy text')}<br><span class="small muted">Then replace 3 words with variables (delete the word, then tap the variable in the bar above the keyboard): <b>AMOUNT</b> → Provided Input (the amount), <b>CATEGORY</b> → Chosen Item, <b>NOTE</b> → Provided Input (the description). Expenses are dated today.</span>`)}
        ${step(7, `Add <b>Get Contents of URL</b> → paste the address: ${copy('url', 'Copy address')}<br><span class="small muted">Tap ▸ → Method <b>POST</b> → Headers: add <b>Content-Type</b> = <b>application/json</b> → Request Body <b>File</b> → choose <b>Text</b>.</span>`)}
        ${step(8, 'Optional: add <b>Show Notification</b> → <i>Added to Twofold ✓</i>.')}
        ${step(9, 'iPhone <b>Settings → Accessibility → Touch → Back Tap → Double Tap</b> → pick <b>Add expense</b>.')}
      </ol>
      <p class="small muted">The address contains a private key for your inbox. Only your two Twofold accounts can read the inbox, and each entry is moved into your encrypted expenses and deleted as soon as Twofold is open. Don’t share it. Avoid typing double quotes (") in the description.</p>
      <p class="small muted">Expenses are paid by and for the person picked above (not split). You can edit them in Twofold anytime.</p>
    </div>`);
  document.querySelectorAll('input[name="qby"]').forEach((r) => r.addEventListener('change', () => { try { localStorage.setItem('tf_quick_by', r.value); } catch { /* ignore */ } }));
}

function openVault(key) {
  S.key = key;
  S.view = 'main';
  renderShell();
  S.unsub = S.store.subscribe(onRaw, (e) => {
    if (e && e.code === 'permission-denied') renderNotAllowed();
    else toast(`Sync problem: ${e.code || e.message}`);
  });
}

function clearSession() {
  stopInbox();
  if (S.unsub) { try { S.unsub(); } catch { /* ignore */ } }
  S.unsub = null; S.key = null; S.recs = new Map(); S.cache = new Map(); S.seq++;
  closeSheet();
}

function lock() {
  clearSession();
  if (S.meta) renderVaultUnlock(); else afterAuth();
}

document.addEventListener('visibilitychange', () => {
  if (document.hidden) { S.hiddenAt = Date.now(); return; }
  // Auto-lock after time in the background (1 min with Face ID, 3 min with passphrase)
  // unless the key is remembered on this device.
  const limit = F.faceInfo() ? 60 * 1000 : 3 * 60 * 1000;
  if (S.key && !S.remembered && S.hiddenAt && Date.now() - S.hiddenAt > limit) lock();
});

/* ------------------------------------------------------------------ */
/* Gate screens                                                        */
/* ------------------------------------------------------------------ */
const LOGO = `<div class="logo"><span></span><span></span></div>`;

function gate(inner) {
  S.view = 'gate';
  $app.innerHTML = `<div class="gate">${LOGO}${inner}</div>`;
}
function renderBoot(msg) { gate(`<p class="muted center">${esc(msg)}</p><div class="spinner"></div>`); }
function renderMessage(title, body, retry) {
  gate(`<h1>${esc(title)}</h1><p class="muted center">${body}</p>${retry ? '<button class="btn primary" data-act="reload">Try again</button>' : ''}`);
}

function renderLogin(mode = 'in', err = '') {
  gate(`
    <h1>Twofold</h1>
    <p class="muted center">Money, trips and plans — for the two of you.</p>
    <form class="stack" id="auth-form" autocomplete="on">
      <input class="input" name="email" type="email" placeholder="Email" autocomplete="username" required>
      <input class="input" name="pw" type="password" placeholder="Password (8+ characters)" minlength="8"
        autocomplete="${mode === 'in' ? 'current-password' : 'new-password'}" required>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn primary" type="submit">${mode === 'in' ? 'Sign in' : 'Create account'}</button>
    </form>
    <button class="btn link" data-act="auth-toggle" data-mode="${mode === 'in' ? 'up' : 'in'}">
      ${mode === 'in' ? 'New here? Create an account' : 'Have an account? Sign in'}</button>
    ${mode === 'in' ? '<button class="btn link small" data-act="auth-reset">Forgot password</button>' : ''}`);
  const f = document.getElementById('auth-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const email = f.email.value.trim(), pw = f.pw.value;
    f.querySelector('button').disabled = true;
    try { mode === 'in' ? await S.store.signIn(email, pw) : await S.store.signUp(email, pw); }
    catch (er) { renderLogin(mode, authError(er)); }
  };
}
function authError(e) {
  const c = (e && e.code) || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found')) return 'Email or password is wrong.';
  if (c.includes('email-already-in-use')) return 'That email already has an account. Sign in instead.';
  if (c.includes('weak-password')) return 'Use a stronger password (8+ characters).';
  if (c.includes('too-many-requests')) return 'Too many tries. Wait a few minutes.';
  if (c.includes('admin-restricted') || c.includes('operation-not-allowed')) return 'New sign-ups are switched off for this app.';
  if (c.includes('network')) return 'No connection.';
  return e.message || 'Something went wrong.';
}

function renderNotAllowed() {
  clearSession();
  gate(`
    <h1>Almost there</h1>
    <p class="muted center">This account isn’t on Twofold’s allow-list yet. Add this user ID to <b>firestore.rules</b> and deploy, then reopen the app.</p>
    <div class="code" id="uid">${esc(S.user && S.user.uid)}</div>
    <button class="btn" data-act="copy-uid">Copy user ID</button>
    <button class="btn link" data-act="signout">Sign out</button>`);
}

function renderVaultCreate(err = '') {
  gate(`
    <h1>Create your vault</h1>
    <p class="muted center">Pick one passphrase you’ll <b>both</b> use. Everything is encrypted with it on your phone before it’s synced, so not even Google can read it.</p>
    <p class="warn">If you both forget this passphrase, your data can’t be recovered. Write it down somewhere safe.</p>
    <form class="stack" id="vault-form">
      <div class="row2">
        <input class="input" name="a" placeholder="Your name" required maxlength="20">
        <input class="input" name="b" placeholder="Partner’s name" required maxlength="20">
      </div>
      <input class="input" name="p1" type="password" placeholder="Vault passphrase (12+ characters)" minlength="12" required autocomplete="new-password">
      <input class="input" name="p2" type="password" placeholder="Repeat passphrase" required autocomplete="new-password">
      <label class="check"><input type="checkbox" name="remember" checked> Keep unlocked on this iPhone</label>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn primary" type="submit">Create vault</button>
    </form>`);
  const f = document.getElementById('vault-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.p1.value !== f.p2.value) return renderVaultCreate('Passphrases don’t match.');
    renderBoot('Securing your vault…');
    try {
      const salt = C.newSalt();
      const key = await C.deriveKey(f.p1.value, salt);
      const meta = { v: 1, kdf: 'PBKDF2-SHA256', iterations: C.ITERATIONS, salt, verifier: await C.makeVerifier(key), createdAt: Date.now() };
      await S.store.createMeta(meta);
      S.meta = meta;
      if (f.remember.checked) S.remembered = await C.rememberKey(key);
      openVault(key);
      await save({ id: 'settings', kind: 'settings', names: { a: f.a.value.trim(), b: f.b.value.trim() }, currency: 'INR' });
    } catch (er) {
      if (er && er.code === 'permission-denied') return renderNotAllowed();
      renderVaultCreate(er.message || 'Could not create the vault.');
    }
  };
}

const FACE_ICON = `<svg viewBox="0 0 24 24" class="faceicon" aria-hidden="true"><path d="M7 3H5a2 2 0 0 0-2 2v2M17 3h2a2 2 0 0 1 2 2v2M7 21H5a2 2 0 0 1-2-2v-2M17 21h2a2 2 0 0 0 2-2v-2M9 9v1.5M15 9v1.5M12 9v4.5h-1M9 16.5c1.8 1.4 4.2 1.4 6 0"/></svg>`;

function renderVaultUnlock(err = '', tryFace = false) {
  const face = !!F.faceInfo();
  gate(`
    <h1>Unlock</h1>
    ${face ? `
      <button class="btn primary facebtn" data-act="face-unlock">${FACE_ICON} Unlock with Face ID</button>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <details class="fallback"><summary>Use passphrase instead</summary>` : '<p class="muted center">Enter your shared vault passphrase.</p>'}
    <form class="stack" id="unlock-form">
      <input class="input" name="p" type="password" placeholder="Vault passphrase" required autocomplete="current-password" ${face ? '' : 'autofocus'}>
      ${face ? '' : '<label class="check"><input type="checkbox" name="remember" checked> Keep unlocked on this iPhone</label>'}
      ${err && !face ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn ${face ? '' : 'primary'}" type="submit">Unlock</button>
    </form>
    ${face ? '</details>' : ''}
    ${S.store && S.store.mode === 'firebase' ? '<button class="btn link small" data-act="signout">Sign out</button>' : ''}`);
  if (face && tryFace) setTimeout(() => ACT['face-unlock']({ auto: '1' }), 250);
  const f = document.getElementById('unlock-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const p = f.p.value, remember = f.remember ? f.remember.checked : false;
    renderBoot('Unlocking…');
    const key = await C.deriveKey(p, S.meta.salt, S.meta.iterations || C.ITERATIONS);
    if (!(await C.checkVerifier(key, S.meta.verifier))) return renderVaultUnlock('That passphrase doesn’t match.');
    S.remembered = remember ? await C.rememberKey(key) : false;
    openVault(key);
  };
}

/* ------------------------------------------------------------------ */
/* Shell + tabs                                                        */
/* ------------------------------------------------------------------ */
const ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z"/>',
  spend: '<rect x="3" y="6" width="18" height="13" rx="2"/><path d="M3 10h18M16 15h2"/>',
  invest: '<path d="M4 19V5M4 19h16M8 15l4-4 3 3 5-6"/>',
  trips: '<path d="M2.5 13.5 21 6l-4.5 14-4.5-6-6 3z"/><path d="m12 14 9-8"/>',
  plans: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>',
};
const TABS = [['home', 'Home'], ['spend', 'Spend'], ['invest', 'Invest'], ['trips', 'Trips'], ['plans', 'Plans']];
const icon = (k) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[k]}</svg>`;

function renderShell() {
  $app.innerHTML = `
    <div class="shell">
      <main id="view"></main>
      <nav class="tabbar">${TABS.map(([k, l]) => `
        <button data-act="tab" data-tab="${k}" class="${S.tab === k ? 'on' : ''}">${icon(k)}<span>${l}</span></button>`).join('')}
      </nav>
    </div>`;
  renderMain();
}

function renderMain() {
  if (S.view !== 'main' || !S.key) return;
  const v = document.getElementById('view');
  if (!v) return;
  document.querySelectorAll('.tabbar button').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  const views = { home: viewHome, spend: viewSpend, invest: viewInvest, trips: viewTrips, plans: viewPlans };
  v.innerHTML = views[S.tab]();
}

/* ------------------------------------------------------------------ */
/* Calculations                                                        */
/* ------------------------------------------------------------------ */
function shareA(e) {
  const amt = num(e.amount);
  if (e.split === 'a') return amt;
  if (e.split === 'b') return 0;
  if (e.split === 'custom') return Math.min(amt, num(e.shareA));
  return amt / 2;
}
// > 0  → B owes A;  < 0 → A owes B
function balance() {
  let net = 0;
  for (const e of list('expense')) net += (e.paidBy === 'a' ? num(e.amount) : 0) - shareA(e);
  for (const s of list('settle')) net += s.from === 'a' ? num(s.amount) : -num(s.amount);
  return Math.round(net * 100) / 100;
}
function monthExpenses(m) { return list('expense').filter((e) => monthOf(e.date) === m); }
function sum(arr, f) { return arr.reduce((t, x) => t + f(x), 0); }
function goalSaved(g) { return sum(g.contributions || [], (c) => num(c.amount)); }
function emiOf(principal, rate, years) {
  const n = Math.round(num(years) * 12);
  if (!(principal > 0) || !(n > 0)) return 0;
  const r = num(rate) / 1200;
  if (!r) return principal / n;
  const f = Math.pow(1 + r, n);
  return (principal * r * f) / (f - 1);
}
// Full money plan for a goal: costs, loans, other money → what you must save yourselves.
function goalPlan(g) {
  const base = num(g.target);
  const items = g.funding || [];
  const amt = (it) => (it.mode === 'pct' ? (base * num(it.pct)) / 100 : num(it.amount));
  const extras = items.filter((i) => i.type === 'cost');
  const loans = items.filter((i) => i.type === 'loan');
  const others = items.filter((i) => i.type === 'other');
  const extraTotal = sum(extras, amt);
  const total = base + extraTotal;
  const loanTotal = sum(loans, amt);
  const otherTotal = sum(others, amt);
  const own = Math.max(0, total - loanTotal - otherTotal);
  const saved = goalSaved(g);
  const remaining = Math.max(0, own - saved);
  const loanCalc = loans.map((l) => {
    const P = amt(l), emi = emiOf(P, l.rate, l.years);
    return { ...l, principal: P, emi, interest: Math.max(0, emi * Math.round(num(l.years) * 12) - P) };
  });
  const emi = sum(loanCalc, (l) => l.emi);
  const interest = sum(loanCalc, (l) => l.interest);
  const days = g.deadline ? daysUntil(g.deadline) : null;
  const months = days != null && days > 0 ? Math.max(1, Math.ceil(days / 30.44)) : null;
  return {
    base, amt, extras, loans: loanCalc, others, extraTotal, total, loanTotal, otherTotal, own, saved, remaining,
    emi, interest, months, monthly: months ? remaining / months : 0, overFunded: loanTotal + otherTotal > total,
    hasPlan: items.length > 0, income: num(g.income),
  };
}
function tripSpent(t) { return sum(list('expense').filter((e) => e.tripId === t.id), (e) => num(e.amount)); }
function tripMoney(t) {
  const spent = tripSpent(t);
  const planned = sum(t.planned || [], (p) => num(p.amount));
  const saved = sum(t.savings || [], (x) => num(x.amount));
  const total = spent + planned;
  return { spent, planned, saved, total, budget: num(t.budget), toSave: Math.max(0, total - saved) };
}
function sortByDateDesc(a, b) { return (b.date || '').localeCompare(a.date || '') || (b.updatedAt || 0) - (a.updatedAt || 0); }

function balanceCard() {
  const n = settings().names, b = balance();
  const settled = Math.abs(b) < 1;
  const text = settled ? 'All settled up' : b > 0 ? `${esc(n.b)} owes ${esc(n.a)}` : `${esc(n.a)} owes ${esc(n.b)}`;
  return `
    <section class="card balance">
      <div>
        <p class="eyebrow">Between you</p>
        <p class="bal-text">${text}</p>
        ${settled ? '' : `<p class="big">${money(Math.abs(b))}</p>`}
      </div>
      ${settled ? '<span class="ok">✓</span>' : '<button class="btn small" data-act="settle">Settle up</button>'}
    </section>`;
}

/* ------------------------------------------------------------------ */
/* Home                                                                */
/* ------------------------------------------------------------------ */
function viewHome() {
  const n = settings().names;
  const m = monthOf(today());
  const spent = sum(monthExpenses(m), (e) => num(e.amount));
  const last = sum(monthExpenses(shiftMonth(m, -1)), (e) => num(e.amount));
  const holdings = list('holding');
  const worth = sum(holdings, (h) => num(h.current));
  const invested = sum(holdings, (h) => num(h.invested));
  const nextTrip = list('trip').filter((t) => t.status !== 'done' && t.start && daysUntil(t.end || t.start) >= 0)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  const goals = list('goal').filter((g) => g.goalType !== 'milestone' && num(g.target) > 0).slice(0, 3);
  const recent = list('expense').sort(sortByDateDesc).slice(0, 4);
  const delta = last ? ((spent - last) / last) * 100 : null;

  return `
    <header class="top">
      <div><p class="eyebrow">${new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</p>
      <h1>${esc(n.a)} <span class="amp">&amp;</span> ${esc(n.b)}</h1></div>
      <button class="iconbtn" data-act="settings" aria-label="Settings">
        <svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>
      </button>
    </header>

    <section class="card hero" data-act="tab" data-tab="spend">
      <p class="eyebrow">Spent together in ${monthLabel(m).split(' ')[0]}</p>
      <p class="huge">${money(spent)}</p>
      <p class="muted small">${delta === null ? 'Nothing logged last month' : `${delta <= 0 ? '↓' : '↑'} ${Math.abs(delta).toFixed(0)}% vs last month`}</p>
    </section>

    ${balanceCard()}

    <div class="grid2">
      <section class="card tile" data-act="tab" data-tab="invest">
        <p class="eyebrow">Net worth</p>
        <p class="big">${money(worth, true)}</p>
        <p class="small ${worth - invested >= 0 ? 'pos' : 'neg'}">${invested ? pct(((worth - invested) / invested) * 100) : 'Add holdings'}</p>
      </section>
      <section class="card tile" data-act="${nextTrip ? 'open-trip' : 'tab'}" data-tab="trips" data-id="${nextTrip ? nextTrip.id : ''}">
        <p class="eyebrow">Next trip</p>
        ${nextTrip ? `<p class="big ellipsis">${esc(nextTrip.name)}</p><p class="small muted">${countdown(nextTrip)}</p>`
                   : '<p class="big muted">—</p><p class="small muted">Plan one</p>'}
      </section>
    </div>

    ${goals.length ? `
      <h2 class="sec">Saving for</h2>
      <section class="card">${goals.map((g) => goalBar(g)).join('')}</section>` : ''}

    <h2 class="sec">Recent</h2>
    ${recent.length ? `<section class="card list">${recent.map(expenseRow).join('')}</section>`
                    : empty('No expenses yet', 'Tap Spend → + to log your first one.')}
    ${fab()}`;
}

function countdown(t) {
  const d = daysUntil(t.start);
  if (d > 1) return `in ${d} days · ${fmtDate(t.start)}`;
  if (d === 1) return 'tomorrow!';
  if (d === 0) return 'today!';
  return 'happening now';
}
function empty(title, sub) { return `<div class="empty"><p>${esc(title)}</p><p class="muted small">${esc(sub)}</p></div>`; }
function fab() { return `<button class="fab" data-act="add" aria-label="Add">+</button>`; }

/* ------------------------------------------------------------------ */
/* Spend                                                               */
/* ------------------------------------------------------------------ */
function expenseRow(e) {
  const c = catOf(e.category);
  const n = settings().names;
  const splitTxt = e.split === 'a' ? `for ${esc(n.a)}` : e.split === 'b' ? `for ${esc(n.b)}`
    : e.split === 'custom' ? `${esc(n.a)} ${money(shareA(e))} · ${esc(n.b)} ${money(num(e.amount) - shareA(e))}` : 'split equally';
  return `
    <button class="row" data-act="edit" data-id="${e.id}">
      <span class="emoji">${c[2]}</span>
      <span class="grow"><span class="title">${esc(e.title)}</span>
        <span class="sub">${dot(e.paidBy)}${esc(nm(e.paidBy))} paid · ${splitTxt}</span></span>
      <span class="amt">${money(num(e.amount))}</span>
    </button>`;
}
function settleRow(s) {
  return `
    <button class="row" data-act="edit" data-id="${s.id}">
      <span class="emoji">🤝</span>
      <span class="grow"><span class="title">${esc(nm(s.from))} paid back ${esc(nm(s.to))}</span>
        <span class="sub">Settlement</span></span>
      <span class="amt muted">${money(num(s.amount))}</span>
    </button>`;
}

function viewSpend() {
  const m = S.month;
  const exp = monthExpenses(m);
  const items = [...exp, ...list('settle').filter((s) => monthOf(s.date) === m)].sort(sortByDateDesc);
  const total = sum(exp, (e) => num(e.amount));
  const aShare = sum(exp, shareA);
  const byCat = {};
  exp.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + num(e.amount); });
  const cats = Object.entries(byCat).sort((x, y) => y[1] - x[1]);
  const max = cats.length ? cats[0][1] : 1;
  const n = settings().names;

  const groups = [];
  items.forEach((it) => {
    const g = groups[groups.length - 1];
    if (g && g.date === it.date) g.items.push(it); else groups.push({ date: it.date, items: [it] });
  });

  return `
    <header class="top">
      <h1>Spending</h1>
      <div class="monthnav">
        <button class="iconbtn" data-act="month" data-by="-1" aria-label="Previous month">‹</button>
        <span>${monthLabel(m)}</span>
        <button class="iconbtn" data-act="month" data-by="1" aria-label="Next month" ${m >= monthOf(today()) ? 'disabled' : ''}>›</button>
      </div>
    </header>

    <section class="card">
      <p class="eyebrow">Total this month</p>
      <p class="huge">${money(total)}</p>
      <div class="split">
        <div><span class="muted small">${dot('a')}${esc(n.a)}’s share</span><b>${money(aShare)}</b></div>
        <div><span class="muted small">${dot('b')}${esc(n.b)}’s share</span><b>${money(total - aShare)}</b></div>
      </div>
    </section>

    ${balanceCard()}

    ${cats.length ? `
      <h2 class="sec">By category</h2>
      <section class="card">${cats.map(([k, v]) => {
        const c = catOf(k);
        return `<div class="bar-row"><span class="emoji sm">${c[2]}</span><span class="grow">
          <span class="bar-label"><span>${c[1]}</span><span>${money(v)}</span></span>
          <span class="bar"><span style="width:${Math.max(3, (v / max) * 100)}%"></span></span></span></div>`;
      }).join('')}</section>` : ''}

    <h2 class="sec">Transactions</h2>
    ${groups.length ? groups.map((g) => `
      <p class="day">${fmtDate(g.date)}</p>
      <section class="card list">${g.items.map((i) => (i.kind === 'settle' ? settleRow(i) : expenseRow(i))).join('')}</section>`).join('')
      : empty('Nothing this month', 'Tap + to add an expense.')}
    ${fab()}`;
}

/* ------------------------------------------------------------------ */
/* Invest                                                              */
/* ------------------------------------------------------------------ */
function viewInvest() {
  const all = list('holding');
  const hs = all.filter((h) => S.owner === 'all' || h.owner === S.owner).sort((a, b) => num(b.current) - num(a.current));
  const cur = sum(hs, (h) => num(h.current));
  const inv = sum(hs, (h) => num(h.invested));
  const gain = cur - inv;
  const byType = {};
  hs.forEach((h) => { byType[h.type] = (byType[h.type] || 0) + num(h.current); });
  const types = Object.entries(byType).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const n = settings().names;
  const chips = [['all', 'Everyone'], ['a', n.a], ['b', n.b], ['joint', 'Joint']];

  return `
    <header class="top"><h1>Investments</h1>
      <button class="btn small" data-act="import-shots"><svg viewBox="0 0 24 24" class="faceicon sm"><rect x="3" y="5" width="18" height="15" rx="2"/><circle cx="12" cy="12.5" r="3.5"/><path d="M8 5l1.5-2h5L16 5"/></svg> Import screenshots</button>
    </header>
    <div class="chips">${chips.map(([k, l]) => `<button class="chip ${S.owner === k ? 'on' : ''}" data-act="owner" data-owner="${k}">${esc(l)}</button>`).join('')}</div>

    <section class="card">
      <p class="eyebrow">Current value</p>
      <p class="huge">${money(cur)}</p>
      <div class="split">
        <div><span class="muted small">Invested</span><b>${money(inv)}</b></div>
        <div><span class="muted small">Gain / loss</span><b class="${gain >= 0 ? 'pos' : 'neg'}">${gain >= 0 ? '+' : '−'}${money(Math.abs(gain))}${inv ? ` · ${pct((gain / inv) * 100)}` : ''}</b></div>
      </div>
      ${types.length ? `
        <div class="stack-bar">${types.map(([k, v]) => `<span style="width:${(v / cur) * 100}%;background:${invOf(k)[2]}"></span>`).join('')}</div>
        <div class="legend">${types.map(([k, v]) => `<span><i style="background:${invOf(k)[2]}"></i>${invOf(k)[1]} ${((v / cur) * 100).toFixed(0)}%</span>`).join('')}</div>` : ''}
    </section>

    <h2 class="sec">Holdings</h2>
    ${hs.length ? `<section class="card list">${hs.map((h) => {
      const g = num(h.current) - num(h.invested);
      const p = num(h.invested) ? (g / num(h.invested)) * 100 : 0;
      return `<button class="row" data-act="edit" data-id="${h.id}">
        <span class="swatch" style="background:${invOf(h.type)[2]}"></span>
        <span class="grow"><span class="title">${esc(h.name)}</span>
          <span class="sub">${invOf(h.type)[1]} · ${dot(h.owner)}${esc(nm(h.owner))}${h.asOf ? ` · ${fmtDate(h.asOf)}` : ''}</span></span>
        <span class="amt">${money(num(h.current))}<span class="small ${g >= 0 ? 'pos' : 'neg'}">${num(h.invested) ? pct(p) : ''}</span></span>
      </button>`;
    }).join('')}</section>` : empty('No holdings yet', 'Add stocks, mutual funds, FDs, gold… Values are entered by hand.')}
    <p class="hint">Tip: tap a holding to update its current value whenever you check your apps.</p>
    ${fab()}`;
}

/* ------------------------------------------------------------------ */
/* Trips                                                               */
/* ------------------------------------------------------------------ */
function viewTrips() {
  if (S.tripId) {
    const t = S.recs.get(S.tripId);
    if (t) return viewTrip(t);
    S.tripId = null;
  }
  const trips = list('trip');
  const upcoming = trips.filter((t) => t.status !== 'done').sort((a, b) => (a.start || '9').localeCompare(b.start || '9'));
  const past = trips.filter((t) => t.status === 'done').sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  const card = (t) => {
    const m = tripMoney(t);
    const spent = m.spent, budget = m.budget;
    return `<button class="card trip" data-act="open-trip" data-id="${t.id}">
      <span class="trip-head"><span><span class="title">${esc(t.name)}</span>
        <span class="sub">${esc(t.destination || '')}${t.start ? ` · ${fmtDate(t.start)}${t.end ? ` – ${fmtDate(t.end)}` : ''}` : ''}</span></span>
        <span class="pill ${t.status || 'planning'}">${t.status === 'booked' ? 'Booked' : t.status === 'done' ? 'Done' : 'Planning'}</span></span>
      ${t.start && t.status !== 'done' ? `<span class="countdown">${countdown(t)}</span>` : ''}
      ${budget ? `<span class="bar ${spent > budget ? 'over' : ''}"><span style="width:${Math.min(100, (spent / budget) * 100)}%"></span></span>
        <span class="sub">${money(spent)} of ${money(budget)} budget</span>` : ''}
      ${m.saved || m.planned ? `<span class="sub">Saved ${money(m.saved)}${m.planned ? ` · ${money(m.planned)} still to spend` : ''}</span>` : ''}
    </button>`;
  };
  return `
    <header class="top"><h1>Trips</h1><a class="btn small" href="./trips/">🗺️ Day plans</a></header>
    ${upcoming.length ? upcoming.map(card).join('') : empty('No trips planned', 'Tap + to start planning one.')}
    ${past.length ? `<h2 class="sec">Past trips</h2>${past.map(card).join('')}` : ''}
    ${fab()}`;
}

function tripMoneyCard(t) {
  const m = tripMoney(t);
  const pctOf = (v) => (m.total ? (v / Math.max(m.total, m.budget || 0)) * 100 : 0);
  const funded = m.total > 0 && m.saved >= m.total;
  return `
    <section class="card">
      <p class="eyebrow">Trip cost</p>
      <p class="huge">${money(m.total)}${m.budget ? `<span class="muted small"> of ${money(m.budget)} budget</span>` : ''}</p>
      ${m.total || m.budget ? `<span class="stack-bar trip-bar">
        <span style="width:${pctOf(m.spent)}%;background:var(--accent)"></span>
        <span style="width:${pctOf(m.planned)}%;background:color-mix(in srgb, var(--accent) 35%, transparent)"></span>
      </span>` : ''}
      <div class="money3">
        <div><span class="lbl"><i style="background:var(--accent)"></i>Spent</span><b>${money(m.spent)}</b></div>
        <div><span class="lbl"><i style="background:color-mix(in srgb, var(--accent) 35%, transparent)"></i>To be spent</span><b>${money(m.planned)}</b></div>
        <div><span class="lbl"><i style="background:var(--pos)"></i>Saved</span><b>${money(m.saved)}</b></div>
      </div>
      <p class="small ${funded ? 'pos' : 'muted'} money-note">${
        m.total === 0 ? 'Add what you’ve spent and what’s still to come.'
        : funded ? `✓ Savings cover the whole trip${m.saved > m.total ? ` (${money(m.saved - m.total)} extra)` : ''}`
        : `${money(m.toSave)} more to save to cover the trip`}${
        m.budget && m.total > m.budget ? ` · <span class="neg">${money(m.total - m.budget)} over budget</span>` : m.budget ? ` · ${money(m.budget - m.total)} under budget` : ''}</p>
    </section>`;
}


/* Trip spending filters: pick days (or a date range), categories and whose share */
function tripFilter(t) {
  if (S.tf.tripId !== t.id) S.tf = { tripId: t.id, days: [], cats: [], who: 'all', from: '', to: '' };
  return S.tf;
}
function tripDays(t) {
  if (!t.start) return [];
  const end = t.end && t.end >= t.start ? t.end : t.start;
  const out = []; let d = t.start;
  while (d <= end && out.length < 31) { out.push(d); d = addDaysStr(d, 1); }
  return out;
}
function addDaysStr(s, n) { const d = parseDate(s); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; }
function dayKey(t, date) {
  if (t.start && date < t.start) return 'before';
  const end = t.end && t.end >= t.start ? t.end : t.start;
  if (end && date > end) return 'after';
  return date;
}
function whoAmt(e, who) { return who === 'a' ? shareA(e) : who === 'b' ? num(e.amount) - shareA(e) : num(e.amount); }
function tripFiltered(t, exp, { ignoreDays = false } = {}) {
  const f = tripFilter(t);
  return exp.filter((e) => {
    if (f.cats.length && !f.cats.includes(e.category)) return false;
    if (f.who !== 'all' && whoAmt(e, f.who) <= 0) return false;
    if (ignoreDays) return true;
    if (f.from && (e.date || '') < f.from) return false;
    if (f.to && (e.date || '') > f.to) return false;
    if (f.days.length && !f.days.includes(dayKey(t, e.date || ''))) return false;
    return true;
  });
}
function tripSpendFilters(t, exp) {
  const f = tripFilter(t); const n = settings().names;
  const days = tripDays(t);
  const keys = new Set(exp.map((e) => dayKey(t, e.date || '')));
  const dayChips = [
    ...(keys.has('before') ? [['before', 'Before trip']] : []),
    ...days.map((d, i) => [d, `Day ${i + 1} · ${fmtDate(d)}`]),
    ...(keys.has('after') ? [['after', 'After trip']] : []),
  ];
  // spent dates outside the trip days that aren't before/after (trip has no dates)
  if (!t.start) [...new Set(exp.map((e) => e.date).filter(Boolean))].sort().forEach((d) => dayChips.push([d, fmtDate(d)]));
  const cats = [...new Set(exp.map((e) => e.category))];
  const rangeOn = f.from || f.to;
  const anyOn = f.days.length || f.cats.length || f.who !== 'all' || rangeOn;
  return `
    <div class="tf">
      <div class="chips">
        <button class="chip ${!f.days.length && !rangeOn ? 'on' : ''}" data-act="tf-day" data-v="">All days</button>
        ${dayChips.map(([k, l]) => `<button class="chip ${f.days.includes(k) ? 'on' : ''}" data-act="tf-day" data-v="${k}">${esc(l)}</button>`).join('')}
        <button class="chip ${rangeOn ? 'on' : ''}" data-act="tf-range" data-id="${t.id}">📅 ${rangeOn ? `${f.from ? fmtDate(f.from) : '…'} – ${f.to ? fmtDate(f.to) : '…'}` : 'Date range'}</button>
      </div>
      ${cats.length > 1 ? `<div class="chips">
        <button class="chip ${!f.cats.length ? 'on' : ''}" data-act="tf-cat" data-v="">All categories</button>
        ${cats.map((c) => `<button class="chip ${f.cats.includes(c) ? 'on' : ''}" data-act="tf-cat" data-v="${c}">${catOf(c)[2]} ${esc(catOf(c)[1])}</button>`).join('')}
      </div>` : ''}
      <div class="chips">
        ${[['all', 'Both of us'], ['a', `${n.a}’s share`], ['b', `${n.b}’s share`]].map(([k, l]) => `<button class="chip ${f.who === k ? 'on' : ''}" data-act="tf-who" data-v="${k}">${esc(l)}</button>`).join('')}
        ${anyOn ? '<button class="chip" data-act="tf-clear">✕ Clear filters</button>' : ''}
      </div>
    </div>`;
}

function tripSpentBlock(t, exp) {
  const f = tripFilter(t); const n = settings().names;
  const sel = tripFiltered(t, exp);
  const amt = (e) => whoAmt(e, f.who);
  const total = sum(sel, amt);
  const aShare = sum(sel, shareA);
  // per-day totals (category/person filters applied, all days shown so you can compare)
  const perDay = {};
  tripFiltered(t, exp, { ignoreDays: true }).forEach((e) => { const k = dayKey(t, e.date || ''); perDay[k] = (perDay[k] || 0) + amt(e); });
  const days = tripDays(t);
  const dayRows = [
    ...(perDay.before ? [['before', 'Before trip', perDay.before]] : []),
    ...days.map((d, i) => [d, `Day ${i + 1} · ${fmtDate(d)}`, perDay[d] || 0]),
    ...(perDay.after ? [['after', 'After trip', perDay.after]] : []),
    ...(!t.start ? Object.entries(perDay).sort().map(([d, v]) => [d, fmtDate(d) || 'No date', v]) : []),
  ];
  const maxDay = Math.max(1, ...dayRows.map((r) => r[2]));
  const tripDaysSpent = dayRows.filter((r) => r[0] !== 'before' && r[0] !== 'after' && r[2] > 0);
  const onTrip = sum(tripDaysSpent, (r) => r[2]);
  const byCat = {};
  sel.forEach((e) => { byCat[e.category] = (byCat[e.category] || 0) + amt(e); });
  const cats = Object.entries(byCat).sort((x, y) => y[1] - x[1]);
  const maxCat = cats.length ? cats[0][1] : 1;
  const groups = [];
  [...sel].sort(sortByDateDesc).forEach((it) => { const g = groups[groups.length - 1]; if (g && g.date === it.date) g.items.push(it); else groups.push({ date: it.date, items: [it] }); });
  const filtered = sel.length !== exp.length || f.who !== 'all';
  const label = f.days.length === 1 ? (dayRows.find((r) => r[0] === f.days[0]) || [0, 'Selected day'])[1]
    : f.days.length > 1 ? `${f.days.length} days selected` : (f.from || f.to) ? `${f.from ? fmtDate(f.from) : 'Start'} – ${f.to ? fmtDate(f.to) : 'now'}` : 'Whole trip';
  const nDays = f.from && f.to ? Math.round((parseDate(f.to) - parseDate(f.from)) / 86400000) + 1 : f.days.filter((d) => d !== 'before' && d !== 'after').length;
  return `
    ${tripSpendFilters(t, exp)}
    <section class="card">
      <p class="eyebrow">${esc(label)}${f.who !== 'all' ? ` · ${esc(f.who === 'a' ? n.a : n.b)}’s share` : ''}${f.cats.length ? ` · ${f.cats.map((c) => catOf(c)[1]).join(', ')}` : ''}</p>
      <p class="huge">${money(total)}</p>
      <p class="muted small">${sel.length} expense${sel.length === 1 ? '' : 's'}${nDays > 1 ? ` · ${money(total / nDays)} a day on average` : !f.days.length && tripDaysSpent.length > 1 && !(f.from || f.to) ? ` · ${money(onTrip / tripDaysSpent.length)} a day on the trip` : ''}</p>
      ${f.who === 'all' && total ? `<div class="split">
        <div><span class="muted small">${dot('a')}${esc(n.a)}’s share</span><b>${money(aShare)}</b></div>
        <div><span class="muted small">${dot('b')}${esc(n.b)}’s share</span><b>${money(total - aShare)}</b></div>
      </div>` : ''}
    </section>
    ${dayRows.length > 1 ? `<h3 class="subsec">Per day <span class="muted small">· tap a day to pick it</span></h3>
    <section class="card">${dayRows.map(([k, l, v]) => `
      <button class="bar-row plain daybar ${f.days.includes(k) ? 'on' : ''}" data-act="tf-day" data-v="${k}">
        <span class="grow"><span class="bar-label"><span>${esc(l)}</span><span>${money(v)}</span></span>
        <span class="bar"><span style="width:${v ? Math.max(3, (v / maxDay) * 100) : 0}%"></span></span></span></button>`).join('')}
    </section>` : ''}
    ${cats.length > 1 ? `<h3 class="subsec">By category</h3><section class="card">${cats.map(([k, v]) => { const c = catOf(k);
      return `<div class="bar-row"><span class="emoji sm">${c[2]}</span><span class="grow"><span class="bar-label"><span>${c[1]}</span><span>${money(v)}</span></span>
        <span class="bar"><span style="width:${Math.max(3, (v / maxCat) * 100)}%"></span></span></span></div>`; }).join('')}</section>` : ''}
    ${groups.length ? groups.map((g) => `<p class="day">${g.date ? fmtDate(g.date) : 'No date'} <span class="muted">· ${money(sum(g.items, amt))}</span></p>
      <section class="card list">${g.items.map(expenseRow).join('')}</section>`).join('')
      : empty(filtered ? 'Nothing matches these filters' : 'Nothing spent yet', filtered ? 'Try another day or clear the filters.' : '')}`;
}

function tripMoneySections(t, exp) {
  const n = settings().names;
  const planned = [...(t.planned || [])].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  const savings = [...(t.savings || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const byA = sum(savings.filter((x) => x.by === 'a'), (x) => num(x.amount));
  const byB = sum(savings.filter((x) => x.by === 'b'), (x) => num(x.amount));
  return `
    <h2 class="sec">Already spent <span class="sec-amt">${money(sum(exp, (e) => num(e.amount)))}</span></h2>
    ${exp.length ? tripSpentBlock(t, exp) : empty('Nothing spent yet', 'Bookings, advances, shopping for the trip…')}
    <button class="btn wide" data-act="add-trip-expense" data-id="${t.id}">+ Add expense</button>

    <h2 class="sec">Savings <span class="sec-amt">${money(byA + byB)}</span></h2>
    ${savings.length ? `
      <section class="card list">
        <div class="row split-row">${dot('a')}<span class="grow small">${esc(n.a)}</span><b>${money(byA)}</b></div>
        <div class="row split-row">${dot('b')}<span class="grow small">${esc(n.b)}</span><b>${money(byB)}</b></div>
        ${savings.map((x) => `
          <button class="row" data-act="saving-edit" data-id="${t.id}" data-pid="${x.id}">
            <span class="emoji">🐷</span>
            <span class="grow"><span class="title">${esc(x.note || 'Put aside')}</span>
              <span class="sub">${dot(x.by)}${esc(nm(x.by))} · ${fmtDate(x.date)}</span></span>
            <span class="amt pos">+${money(num(x.amount))}</span>
          </button>`).join('')}
      </section>` : empty('No savings yet', 'Log money each of you puts aside for this trip.')}
    <button class="btn wide" data-act="saving-add" data-id="${t.id}">+ Add savings</button>

    <h2 class="sec">To be spent <span class="sec-amt">${money(sum(planned, (p) => num(p.amount)))}</span></h2>
    ${planned.length ? `<section class="card list">${planned.map((p) => `
      <div class="row">
        <button class="grow plain row-btn" data-act="planned-edit" data-id="${t.id}" data-pid="${p.id}">
          <span class="title">${catOf(p.category)[2]} ${esc(p.title)}</span>
          <span class="sub">${p.date ? `due ${fmtDate(p.date)}` : 'no date yet'}${p.note ? ` · ${esc(p.note)}` : ''}</span>
        </button>
        <span class="amt">${money(num(p.amount))}</span>
        <button class="btn small paid" data-act="planned-paid" data-id="${t.id}" data-pid="${p.id}">Paid</button>
      </div>`).join('')}</section>` : empty('Nothing planned yet', 'Hotel balance, cab, activities, food estimate…')}
    <button class="btn wide" data-act="planned-add" data-id="${t.id}">+ Add cost to come</button>
    <p class="hint">Tap <b>Paid</b> when you pay for something. It moves to Already spent as a shared expense.</p>`;
}

function plannedForm(t, p = {}) {
  formSheet({
    title: p.id ? 'Edit cost' : 'Cost to come',
    values: p,
    fields: [
      { name: 'amount', label: 'Estimated amount', type: 'money', required: true },
      { name: 'title', label: 'What for', placeholder: 'Hotel balance', required: true },
      { name: 'category', label: 'Category', type: 'select', options: CATS.map((c) => [c[0], `${c[2]}  ${c[1]}`]), default: 'travel' },
      { name: 'date', label: 'When', type: 'date' },
      { name: 'note', label: 'Note', placeholder: 'Pay at check-in' },
    ],
    onSubmit: (v) => {
      const cur = S.recs.get(t.id) || t;
      const list_ = cur.planned || [];
      const planned = p.id ? list_.map((x) => (x.id === p.id ? { ...x, ...v } : x)) : [...list_, { id: newId(), ...v }];
      return save({ ...cur, planned });
    },
    onDelete: p.id ? () => { const cur = S.recs.get(t.id) || t; return save({ ...cur, planned: (cur.planned || []).filter((x) => x.id !== p.id) }); } : null,
  });
}

function savingForm(t, x = {}) {
  formSheet({
    title: x.id ? 'Edit savings' : 'Add savings',
    values: x,
    fields: [
      { name: 'amount', label: 'Amount put aside', type: 'money', required: true },
      { name: 'by', label: 'Saved by', type: 'seg', options: who2(), default: 'a' },
      { name: 'date', label: 'Date', type: 'date', default: today() },
      { name: 'note', label: 'Note', placeholder: 'Monthly transfer' },
    ],
    onSubmit: (v) => {
      const cur = S.recs.get(t.id) || t;
      const list_ = cur.savings || [];
      const savings = x.id ? list_.map((y) => (y.id === x.id ? { ...y, ...v } : y)) : [...list_, { id: newId(), ...v }];
      return save({ ...cur, savings });
    },
    onDelete: x.id ? () => { const cur = S.recs.get(t.id) || t; return save({ ...cur, savings: (cur.savings || []).filter((y) => y.id !== x.id) }); } : null,
  });
}

function viewTrip(t) {
  const exp = list('expense').filter((e) => e.tripId === t.id).sort(sortByDateDesc);
  const spent = sum(exp, (e) => num(e.amount));
  const budget = num(t.budget);
  const plan = [...(t.plan || [])].sort((a, b) => (a.date || '9').localeCompare(b.date || '9'));
  return `
    <header class="top">
      <button class="back" data-act="close-trip">‹ Trips</button>
      <button class="btn small" data-act="edit" data-id="${t.id}">Edit</button>
    </header>
    <h1 class="trip-title">${esc(t.name)}</h1>
    <p class="muted">${esc(t.destination || '')}${t.start ? ` · ${fmtDate(t.start, true)}${t.end ? ` – ${fmtDate(t.end, true)}` : ''}` : ''}</p>
    ${t.start && t.status !== 'done' ? `<p class="countdown">${countdown(t)}</p>` : ''}

    ${tripMoneyCard(t)}

    <h2 class="sec">Plan</h2>
    <section class="card list">
      ${plan.map((p) => `
        <div class="row plan ${p.done ? 'done' : ''}">
          <button class="tick" data-act="plan-toggle" data-id="${t.id}" data-pid="${p.id}" aria-label="Toggle">${p.done ? '✓' : ''}</button>
          <span class="grow"><span class="title">${esc(p.text)}</span>${p.date ? `<span class="sub">${fmtDate(p.date)}${p.time ? ` · ${esc(p.time)}` : ''}</span>` : ''}</span>
          <button class="x" data-act="plan-del" data-id="${t.id}" data-pid="${p.id}" aria-label="Remove">×</button>
        </div>`).join('')}
      <form class="plan-add" id="plan-add" data-id="${t.id}">
        <input class="input" name="text" placeholder="Add to plan — e.g. Coffee estate walk" required maxlength="140">
        <div class="row2"><input class="input" type="date" name="date" value="${esc(t.start || '')}"><input class="input" type="time" name="time"></div>
        <button class="btn small" type="submit">Add</button>
      </form>
    </section>

    ${tripMoneySections(t, exp)}

    ${t.notes ? `<h2 class="sec">Notes</h2><section class="card"><p class="notes">${esc(t.notes)}</p></section>` : ''}`;
}

/* ------------------------------------------------------------------ */
/* Plans (goals + milestones)                                          */
/* ------------------------------------------------------------------ */
function goalBar(g) {
  const gp = goalPlan(g);
  const saved = gp.saved, target = gp.own;
  const p = target ? Math.min(100, (saved / target) * 100) : saved > 0 ? 100 : 0;
  return `<div class="goalbar" data-act="open-goal" data-id="${g.id}">
    <span class="bar-label"><span>${g.icon || '⭐'} ${esc(g.title)}</span><span>${p.toFixed(0)}%</span></span>
    <span class="bar"><span style="width:${Math.max(2, p)}%"></span></span></div>`;
}

function viewPlans() {
  if (S.goalId) {
    const g = S.recs.get(S.goalId);
    if (g) return viewGoal(g);
    S.goalId = null;
  }
  const goals = list('goal');
  const money_ = goals.filter((g) => g.goalType !== 'milestone').sort((a, b) => (a.deadline || '9').localeCompare(b.deadline || '9'));
  const miles = goals.filter((g) => g.goalType === 'milestone').sort((a, b) => (a.done - b.done) || (a.deadline || '9').localeCompare(b.deadline || '9'));
  return `
    <header class="top"><h1>Our plans</h1></header>
    <h2 class="sec">Savings goals</h2>
    ${money_.length ? money_.map((g) => {
      const gp = goalPlan(g);
      const p = gp.own ? Math.min(100, (gp.saved / gp.own) * 100) : 0;
      let pace = '';
      if (gp.own && gp.remaining <= 0) pace = 'Goal reached 🎉';
      else if (g.deadline && daysUntil(g.deadline) < 0) pace = 'Target date passed';
      else if (gp.months && gp.remaining) pace = `Save ${money(gp.monthly)}/month to make it by ${fmtDate(g.deadline, true)}`;
      return `<section class="card goal">
        <div class="trip-head" data-act="open-goal" data-id="${g.id}">
          <span class="goal-icon">${g.icon || '⭐'}</span>
          <span class="grow"><span class="title">${esc(g.title)}</span><span class="sub">${dot(g.owner || 'joint')}${esc(nm(g.owner || 'joint'))}${gp.loanTotal ? ` · loan ${money(gp.loanTotal, true)}` : ''}</span></span>
          <span class="amt">${money(gp.saved)}<span class="small muted">of ${money(gp.own)}${gp.hasPlan ? ' to save' : ''}</span></span>
        </div>
        <span class="bar"><span style="width:${Math.max(2, p)}%"></span></span>
        <div class="goal-foot"><span class="small muted">${pace}</span><button class="btn small" data-act="contrib" data-id="${g.id}">+ Add money</button></div>
      </section>`;
    }).join('') : empty('No savings goals yet', 'A house, a car, a wedding, an emergency fund…')}

    <h2 class="sec">Milestones & someday</h2>
    ${miles.length ? `<section class="card list">${miles.map((g) => `
      <div class="row plan ${g.done ? 'done' : ''}">
        <button class="tick" data-act="goal-toggle" data-id="${g.id}" aria-label="Toggle">${g.done ? '✓' : ''}</button>
        <button class="grow plain" data-act="edit" data-id="${g.id}"><span class="title">${g.icon || '⭐'} ${esc(g.title)}</span>
          ${g.deadline ? `<span class="sub">by ${fmtDate(g.deadline, true)}</span>` : ''}</button>
      </div>`).join('')}</section>` : empty('No milestones yet', 'Move in together, learn to dive, visit Japan…')}
    ${fab()}`;
}

function viewGoal(g) {
  const gp = goalPlan(g);
  const n = settings().names;
  const pctTxt = (it) => (it.mode === 'pct' ? ` · ${num(it.pct)}% of price` : '');
  const fRow = (it, value, sub, cls = '') => `
    <button class="row" data-act="fund-edit" data-id="${g.id}" data-fid="${it.id}">
      <span class="grow"><span class="title">${esc(it.label)}</span><span class="sub">${sub}</span></span>
      <span class="amt ${cls}">${value}</span>
    </button>`;
  const p = gp.own ? Math.min(100, (gp.saved / gp.own) * 100) : 0;
  const cs = [...(g.contributions || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  const byA = sum(cs.filter((c) => c.by === 'a'), (c) => num(c.amount));
  const byB = sum(cs.filter((c) => c.by === 'b'), (c) => num(c.amount));
  const emiShare = gp.income && gp.emi ? (gp.emi / gp.income) * 100 : 0;

  return `
    <header class="top">
      <button class="back" data-act="close-goal">‹ Plans</button>
      <button class="btn small" data-act="edit" data-id="${g.id}">Edit</button>
    </header>
    <div class="goal-title"><span class="goal-icon">${g.icon || '⭐'}</span><div>
      <h1>${esc(g.title)}</h1>
      <p class="muted small">${dot(g.owner || 'joint')}${esc(nm(g.owner || 'joint'))}${g.deadline ? ` · by ${fmtDate(g.deadline, true)}` : ''}</p></div></div>

    <section class="card">
      <p class="eyebrow">You need to save</p>
      <p class="huge">${money(gp.remaining)}</p>
      <span class="bar"><span style="width:${Math.max(2, p)}%"></span></span>
      <p class="small muted">${money(gp.saved)} saved of ${money(gp.own)} you need to arrange yourselves</p>
      ${gp.months && gp.remaining ? `<p class="pace">Save <b>${money(gp.monthly)}</b>/month for ${gp.months} month${gp.months === 1 ? '' : 's'} to make it by ${fmtDate(g.deadline, true)}</p>`
        : gp.own && !gp.remaining ? '<p class="pace pos">✓ You’ve saved enough for your share</p>'
        : !g.deadline && gp.remaining ? '<p class="small muted">Add a target date to see how much to save each month.</p>' : ''}
      <div class="calc">
        <div><span>Price</span><b>${money(gp.base)}</b></div>
        ${gp.extraTotal ? `<div><span>+ Extra costs</span><b>${money(gp.extraTotal)}</b></div>` : ''}
        ${gp.extraTotal ? `<div class="sumline"><span>Total cost</span><b>${money(gp.total)}</b></div>` : ''}
        ${gp.loanTotal ? `<div><span>− Loans</span><b>${money(gp.loanTotal)}</b></div>` : ''}
        ${gp.otherTotal ? `<div><span>− Other money</span><b>${money(gp.otherTotal)}</b></div>` : ''}
        <div class="sumline"><span>You arrange</span><b>${money(gp.own)}</b></div>
        <div><span>− Saved so far</span><b>${money(gp.saved)}</b></div>
        <div class="sumline strong"><span>Left to save</span><b>${money(gp.remaining)}</b></div>
      </div>
      ${gp.overFunded ? '<p class="small warn-text">Loans and other money add up to more than the total cost.</p>' : ''}
    </section>

    ${gp.loans.length ? `
    <section class="card">
      <p class="eyebrow">After you buy</p>
      <p class="big">${money(gp.emi)}<span class="muted small"> EMI / month</span></p>
      <p class="small muted">${money(gp.interest)} total interest over the loan${gp.loans.length > 1 ? 's' : ''}</p>
      ${gp.income ? `<p class="small ${emiShare > 50 ? 'neg' : 'muted'}">That’s ${emiShare.toFixed(0)}% of your ${money(gp.income)} monthly take-home · ${money(Math.max(0, gp.income - gp.emi))} left each month</p>`
        : '<p class="small muted">Add your monthly take-home in Edit to see how the EMI fits.</p>'}
    </section>` : ''}

    <h2 class="sec">Extra costs <span class="sec-amt">${money(gp.extraTotal)}</span></h2>
    ${gp.extras.length ? `<section class="card list">${gp.extras.map((it) => fRow(it, money(gp.amt(it)), `Extra cost${pctTxt(it)}`)).join('')}</section>`
      : empty('No extra costs', 'Stamp duty, registration, interiors, moving…')}
    <button class="btn wide" data-act="fund-add" data-id="${g.id}" data-type="cost">+ Add extra cost</button>

    <h2 class="sec">Loans <span class="sec-amt">${money(gp.loanTotal)}</span></h2>
    ${gp.loans.length ? `<section class="card list">${gp.loans.map((l) => fRow(l, money(l.principal),
      `${num(l.rate)}% · ${num(l.years)} yrs${pctTxt(l)} · EMI ${money(l.emi)}`)).join('')}</section>`
      : empty('No loans', 'Home loan, car loan, personal loan…')}
    <button class="btn wide" data-act="fund-add" data-id="${g.id}" data-type="loan">+ Add loan</button>

    <h2 class="sec">Other money <span class="sec-amt">${money(gp.otherTotal)}</span></h2>
    ${gp.others.length ? `<section class="card list">${gp.others.map((it) => fRow(it, money(gp.amt(it)), `Not from savings${pctTxt(it)}`)).join('')}</section>`
      : empty('Nothing else yet', 'Gift from family, PF withdrawal, selling a car…')}
    <button class="btn wide" data-act="fund-add" data-id="${g.id}" data-type="other">+ Add other money</button>

    <h2 class="sec">Saved so far <span class="sec-amt">${money(gp.saved)}</span></h2>
    ${cs.length ? `<section class="card list">
      <div class="row split-row">${dot('a')}<span class="grow small">${esc(n.a)}</span><b>${money(byA)}</b></div>
      <div class="row split-row">${dot('b')}<span class="grow small">${esc(n.b)}</span><b>${money(byB)}</b></div>
      ${cs.map((c) => `
        <div class="row"><span class="emoji">🐷</span><span class="grow"><span class="title">${money(num(c.amount))}</span>
          <span class="sub">${dot(c.by)}${esc(nm(c.by))} · ${fmtDate(c.date)}</span></span>
          <button class="x" data-act="contrib-del" data-id="${g.id}" data-cid="${c.id}" aria-label="Remove">×</button></div>`).join('')}
    </section>` : empty('Nothing saved yet', 'Log money as you put it aside.')}
    <button class="btn wide" data-act="contrib" data-id="${g.id}">+ Add money</button>
    ${g.notes ? `<h2 class="sec">Notes</h2><section class="card"><p class="notes">${esc(g.notes)}</p></section>` : ''}`;
}

const FUND_META = {
  cost: { title: 'Extra cost', label: 'What for', ph: 'Stamp duty & registration' },
  loan: { title: 'Loan', label: 'Loan name', ph: 'Home loan' },
  other: { title: 'Other money', label: 'Source', ph: 'Gift from family' },
};

function fundForm(g, type, it = {}) {
  const m = FUND_META[type];
  const fields = [
    { name: 'label', label: m.label, placeholder: m.ph, required: true },
    { name: 'mode', label: 'Enter as', type: 'seg', options: [['amt', 'Amount'], ['pct', '% of price']], default: 'amt' },
    { name: 'amount', label: 'Amount', type: 'money', showIf: ['mode', 'amt'] },
    { name: 'pct', label: `% of price (${money(num(g.target))})`, type: 'money', showIf: ['mode', 'pct'] },
  ];
  if (type === 'loan') {
    fields.push({ name: 'rate', label: 'Interest rate (% per year)', type: 'money', default: '' });
    fields.push({ name: 'years', label: 'Tenure (years)', type: 'money', default: '' });
  }
  fields.push({ name: 'note', label: 'Note', placeholder: type === 'loan' ? 'Bank, processing fee…' : '' });
  formSheet({
    title: it.id ? `Edit ${m.title.toLowerCase()}` : `Add ${m.title.toLowerCase()}`,
    values: it,
    fields,
    onSubmit: (v) => {
      const val = v.mode === 'pct' ? num(v.pct) : num(v.amount);
      if (!(val > 0)) { document.getElementById('form-err').textContent = 'Enter an amount.'; throw new Error('invalid'); }
      if (type === 'loan' && !(num(v.years) > 0)) { document.getElementById('form-err').textContent = 'Enter the loan tenure in years.'; throw new Error('invalid'); }
      const cur = S.recs.get(g.id) || g;
      const funding = cur.funding || [];
      const next = it.id ? funding.map((x) => (x.id === it.id ? { ...x, ...v, type } : x)) : [...funding, { id: newId(), ...v, type }];
      return save({ ...cur, funding: next });
    },
    onDelete: it.id ? () => { const cur = S.recs.get(g.id) || g; return save({ ...cur, funding: (cur.funding || []).filter((x) => x.id !== it.id) }); } : null,
  });
}

/* ------------------------------------------------------------------ */
/* Sheets & forms                                                      */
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
function closeSheet() {
  $sheet.classList.remove('open');
  $sheet.innerHTML = '';
  document.body.classList.remove('noscroll');
}

function field(f, values) {
  const v = values[f.name] ?? f.default ?? '';
  const show = f.showIf ? `data-show-if="${f.showIf[0]}=${f.showIf[1]}"` : '';
  const req = f.required ? 'required' : '';
  let input;
  switch (f.type) {
    case 'seg':
      input = `<div class="seg">${f.options.map(([k, l]) => `<label><input type="radio" name="${f.name}" value="${k}" ${String(v) === k ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div>`;
      break;
    case 'select':
      input = `<select class="input" name="${f.name}">${f.options.map(([k, l]) => `<option value="${esc(k)}" ${String(v) === String(k) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
      break;
    case 'emoji':
      input = `<div class="emojis">${f.options.map((e) => `<label><input type="radio" name="${f.name}" value="${e}" ${v === e ? 'checked' : ''}><span>${e}</span></label>`).join('')}</div>`;
      break;
    case 'textarea':
      input = `<textarea class="input" name="${f.name}" rows="3" maxlength="2000" placeholder="${esc(f.placeholder || '')}">${esc(v)}</textarea>`;
      break;
    case 'money':
      input = `<input class="input money" name="${f.name}" inputmode="decimal" autocomplete="off" placeholder="0" value="${v === '' ? '' : esc(v)}" ${req}>`;
      break;
    default:
      input = `<input class="input" type="${f.type || 'text'}" name="${f.name}" value="${esc(v)}" placeholder="${esc(f.placeholder || '')}" maxlength="140" ${req}>`;
  }
  return `<div class="field" ${show}><label class="lbl">${esc(f.label)}</label>${input}</div>`;
}

function formSheet({ title, fields, values = {}, submit = 'Save', onSubmit, onDelete, extra = '' }) {
  openSheet(title, `
    <form id="sheet-form" class="stack">
      ${fields.map((f) => field(f, values)).join('')}
      <p class="error" id="form-err"></p>
      <button class="btn primary" type="submit">${esc(submit)}</button>
      ${onDelete ? '<button class="btn danger" type="button" id="form-del">Delete</button>' : ''}
    </form>${extra}`);
  const form = document.getElementById('sheet-form');
  const sync = () => form.querySelectorAll('[data-show-if]').forEach((el) => {
    const [k, val] = el.dataset.showIf.split('=');
    el.hidden = (form.elements[k] && form.elements[k].value) !== val;
  });
  form.addEventListener('change', sync); sync();
  form.onsubmit = async (e) => {
    e.preventDefault();
    const out = {};
    for (const f of fields) {
      const el = form.elements[f.name];
      let v = el ? el.value : '';
      if (f.type === 'money') v = num(v);
      if (typeof v === 'string') v = v.trim();
      out[f.name] = v;
    }
    const err = fields.find((f) => f.required && f.type === 'money' && !(out[f.name] > 0) && !f.showIf);
    if (err) { document.getElementById('form-err').textContent = `Enter ${err.label.toLowerCase()}.`; return; }
    try { await onSubmit(out); } catch (e) { if (e && e.message === 'invalid') return; throw e; }
    closeSheet();
  };
  if (onDelete) document.getElementById('form-del').onclick = async () => {
    if (confirm('Delete this? It will be removed for both of you.')) { await onDelete(); closeSheet(); }
  };
}

const who2 = () => { const n = settings().names; return [['a', n.a], ['b', n.b]]; };
const who3 = () => [...who2(), ['joint', 'Joint']];

function expenseForm(e = {}, preset = {}, after = null) {
  const n = settings().names;
  const trips = list('trip').sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  formSheet({
    title: e.id ? 'Edit expense' : 'New expense',
    values: { ...preset, ...e },
    fields: [
      { name: 'amount', label: 'Amount', type: 'money', required: true },
      { name: 'title', label: 'What for', placeholder: 'Dinner at Toit', required: true },
      { name: 'category', label: 'Category', type: 'select', options: CATS.map((c) => [c[0], `${c[2]}  ${c[1]}`]), default: 'food' },
      { name: 'paidBy', label: 'Paid by', type: 'seg', options: who2(), default: 'a' },
      { name: 'split', label: 'Split', type: 'seg', options: [['equal', 'Equally'], ['a', `Only ${n.a}`], ['b', `Only ${n.b}`], ['custom', 'Custom']], default: 'equal' },
      { name: 'shareA', label: `${n.a}’s share`, type: 'money', showIf: ['split', 'custom'] },
      { name: 'date', label: 'Date', type: 'date', default: today() },
      { name: 'tripId', label: 'Trip', type: 'select', options: [['', 'Not part of a trip'], ...trips.map((t) => [t.id, t.name])] },
      { name: 'note', label: 'Note', type: 'textarea' },
    ],
    onSubmit: async (v) => { await save({ ...e, ...v, kind: 'expense' }); if (after) await after(); },
    onDelete: e.id ? () => remove(e.id) : null,
  });
}

function settleForm(s = {}) {
  const b = balance();
  const dflt = b > 0 ? 'b' : 'a';
  formSheet({
    title: s.id ? 'Edit settlement' : 'Settle up',
    values: s.id ? s : { from: dflt, amount: Math.abs(b) || '' },
    submit: 'Record payment',
    fields: [
      { name: 'from', label: 'Who paid back', type: 'seg', options: who2() },
      { name: 'amount', label: 'Amount', type: 'money', required: true },
      { name: 'date', label: 'Date', type: 'date', default: today() },
    ],
    onSubmit: (v) => save({ ...s, ...v, to: v.from === 'a' ? 'b' : 'a', kind: 'settle' }),
    onDelete: s.id ? () => remove(s.id) : null,
  });
}

function holdingForm(h = {}) {
  formSheet({
    title: h.id ? 'Update holding' : 'New holding',
    values: h,
    fields: [
      { name: 'name', label: 'Name', placeholder: 'Nifty 50 index fund', required: true },
      { name: 'type', label: 'Type', type: 'select', options: INV.map((t) => [t[0], t[1]]), default: 'mf' },
      { name: 'owner', label: 'Belongs to', type: 'seg', options: who3(), default: 'a' },
      { name: 'invested', label: 'Amount invested', type: 'money', required: true },
      { name: 'current', label: 'Current value', type: 'money', required: true },
      { name: 'asOf', label: 'Value as of', type: 'date', default: today() },
      { name: 'note', label: 'Note', type: 'textarea', placeholder: 'Platform, SIP amount, maturity date…' },
    ],
    onSubmit: (v) => save({ ...h, ...v, kind: 'holding' }),
    onDelete: h.id ? () => remove(h.id) : null,
  });
}

function tripForm(t = {}) {
  formSheet({
    title: t.id ? 'Edit trip' : 'New trip',
    values: t,
    fields: [
      { name: 'name', label: 'Trip name', placeholder: 'Birthday getaway', required: true },
      { name: 'destination', label: 'Where', placeholder: 'Chikmagalur' },
      { name: 'start', label: 'From', type: 'date' },
      { name: 'end', label: 'To', type: 'date' },
      { name: 'budget', label: 'Budget', type: 'money' },
      { name: 'status', label: 'Status', type: 'seg', options: [['planning', 'Planning'], ['booked', 'Booked'], ['done', 'Done']], default: 'planning' },
      { name: 'notes', label: 'Notes', type: 'textarea', placeholder: 'Bookings, packing list, ideas…' },
    ],
    onSubmit: async (v) => { const saved = await save({ plan: [], ...t, ...v, kind: 'trip' }); S.tripId = saved.id; S.tab = 'trips'; renderMain(); },
    onDelete: t.id ? async () => { S.tripId = null; await remove(t.id); } : null,
  });
}

function goalForm(g = {}) {
  formSheet({
    title: g.id ? 'Edit plan' : 'New plan',
    values: g,
    fields: [
      { name: 'goalType', label: 'Type', type: 'seg', options: [['money', 'Savings goal'], ['milestone', 'Milestone']], default: 'money' },
      { name: 'title', label: 'Name', placeholder: 'Emergency fund', required: true },
      { name: 'icon', label: 'Icon', type: 'emoji', options: GOAL_ICONS, default: '⭐' },
      { name: 'target', label: 'Target amount / price', type: 'money', showIf: ['goalType', 'money'] },
      { name: 'income', label: 'Combined monthly take-home (optional, for EMI check)', type: 'money', showIf: ['goalType', 'money'] },
      { name: 'deadline', label: 'Target date', type: 'date' },
      { name: 'owner', label: 'Whose goal', type: 'seg', options: who3(), default: 'joint' },
      { name: 'notes', label: 'Notes', type: 'textarea' },
    ],
    onSubmit: async (v) => {
      const saved = await save({ contributions: [], funding: [], done: false, ...g, ...v, kind: 'goal' });
      if (!g.id && v.goalType !== 'milestone') { S.goalId = saved.id; renderMain(); }
    },
    onDelete: g.id ? async () => { S.goalId = null; await remove(g.id); } : null,
  });
}

function contribForm(g) {
  const cs = [...(g.contributions || [])].sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  formSheet({
    title: `Add to ${g.title}`,
    submit: 'Add money',
    fields: [
      { name: 'amount', label: 'Amount', type: 'money', required: true },
      { name: 'by', label: 'From', type: 'seg', options: who2(), default: 'a' },
      { name: 'date', label: 'Date', type: 'date', default: today() },
    ],
    onSubmit: (v) => save({ ...g, contributions: [...(g.contributions || []), { id: newId(), ...v }] }),
    extra: cs.length ? `<h4 class="sec">History</h4><div class="card list">${cs.map((c) => `
      <div class="row"><span class="grow"><span class="title">${money(num(c.amount))}</span>
        <span class="sub">${dot(c.by)}${esc(nm(c.by))} · ${fmtDate(c.date)}</span></span>
        <button class="x" data-act="contrib-del" data-id="${g.id}" data-cid="${c.id}" aria-label="Remove">×</button></div>`).join('')}</div>` : '',
  });
}

function settingsSheet() {
  const s = settings();
  const fb = S.store.mode === 'firebase';
  openSheet('Settings', `
    <form id="settings-form" class="stack">
      <div class="row2">
        <div class="field"><label class="lbl">Name 1 (you)</label><input class="input" name="a" value="${esc(s.names.a)}" maxlength="20" required></div>
        <div class="field"><label class="lbl">Name 2</label><input class="input" name="b" value="${esc(s.names.b)}" maxlength="20" required></div>
      </div>
      <div class="field"><label class="lbl">Currency</label><select class="input" name="currency">${CURRENCIES.map((c) => `<option ${c === s.currency ? 'selected' : ''}>${c}</option>`).join('')}</select></div>
      <button class="btn primary" type="submit">Save</button>
    </form>

    <h4 class="sec">Security</h4>
    <div class="card info">
      <p>🔒 End-to-end encrypted (AES-256-GCM). ${fb ? 'Firebase only stores scrambled data.' : 'Single-device mode: data stays on this phone.'}</p>
      ${fb ? `<p class="small muted">Signed in as ${esc(S.user && S.user.email)}</p><p class="small muted">User ID: <span class="mono">${esc(S.user && S.user.uid)}</span></p>` : ''}
      <p class="small muted">${F.faceInfo() ? 'Face ID unlock is on. Locks after 1 minute in the background.' : S.remembered ? 'Stays unlocked on this iPhone.' : 'Locks after 3 minutes in the background.'}</p>
    </div>
    <div class="stack">
      ${faceSettingsHTML()}
      <button class="btn" data-act="lock">Lock now${S.remembered ? ' & forget on this device' : ''}</button>
      ${fb ? '<button class="btn" data-act="signout">Sign out</button>' : ''}
    </div>

    <h4 class="sec">Quick add</h4>
    <div class="stack">
      <button class="btn" data-act="quick-setup">⚡ Add expenses with Back Tap</button>
      <p class="small muted">Double-tap the back of your iPhone → amount, category, note → added here.</p>
    </div>

    <h4 class="sec">Backup</h4>
    <div class="stack">
      <button class="btn" data-act="export">Export backup (.json)</button>
      <label class="btn">Import backup<input type="file" id="import-file" accept="application/json,.json" hidden></label>
      <p class="small muted">The export is <b>not</b> encrypted — keep it somewhere private, like your iCloud Drive.</p>
    </div>
    <p class="small muted center">Twofold v1.0</p>`);
  const f = document.getElementById('settings-form');
  f.onsubmit = async (e) => {
    e.preventDefault();
    await save({ ...(S.recs.get('settings') || {}), id: 'settings', kind: 'settings', names: { a: f.a.value.trim(), b: f.b.value.trim() }, currency: f.currency.value });
    closeSheet(); toast('Saved');
  };
  document.getElementById('import-file').onchange = (e) => importBackup(e.target.files[0]);
}

function faceSettingsHTML() {
  const fi = F.faceInfo();
  if (fi) {
    return `<p class="small muted">${FACE_ICON.replace('class="faceicon"', 'class="faceicon sm"')} Face ID: ${fi.mode === 'strong' ? 'on (key sealed by Face ID)' : 'on (basic)'}</p>
      <button class="btn" data-act="face-off">Turn off Face ID</button>`;
  }
  if (!F.faceSupported()) return '<p class="small muted">Face ID unlock needs iOS 16 or later.</p>';
  return `<button class="btn primary" data-act="face-on">${FACE_ICON} Turn on Face ID unlock</button>`;
}

// Face ID setup: 1) confirm passphrase  2) create passkey (tap)  3) confirm (tap, only if needed)
function faceSetupSheet(step = 'pass', err = '') {
  const label = (S.user && S.user.email) || settings().names.a;
  if (step === 'pass') {
    openSheet('Face ID unlock', `
      <form id="face-form" class="stack">
        <p class="muted">Enter the vault passphrase once to link it to Face ID on this iPhone.</p>
        <input class="input" name="p" type="password" placeholder="Vault passphrase" required autocomplete="current-password">
        ${err ? `<p class="error">${esc(err)}</p>` : ''}
        <button class="btn primary" type="submit">Continue</button>
      </form>`);
    const f = document.getElementById('face-form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      f.querySelector('button').disabled = true;
      const iters = S.meta.iterations || C.ITERATIONS;
      const raw = await C.deriveRaw(f.p.value, S.meta.salt, iters);
      const key = await C.importRaw(raw);
      if (!(await C.checkVerifier(key, S.meta.verifier))) return faceSetupSheet('pass', 'That passphrase doesn’t match.');
      S.faceSetup = { raw, key, label };
      faceSetupSheet('create');
    };
    return;
  }
  const msg = step === 'create'
    ? 'Tap below and look at your iPhone. It saves a passkey for Twofold in your iCloud Keychain.'
    : 'One more Face ID check to finish linking.';
  openSheet('Face ID unlock', `
    <div class="stack">
      <p class="muted">${msg}</p>
      ${err ? `<p class="error">${esc(err)}</p>` : ''}
      <button class="btn primary facebtn" data-act="${step === 'create' ? 'face-create' : 'face-confirm'}">${FACE_ICON} ${step === 'create' ? 'Set up Face ID' : 'Confirm with Face ID'}</button>
    </div>`);
}

async function finishFace(out) {
  const s = S.faceSetup;
  const mode = await F.finishSetup({ raw: s.raw, key: s.key, credId: s.credId, prfSalt: s.prfSalt, out });
  S.faceSetup = null;
  S.remembered = false;
  closeSheet();
  toast(mode === 'strong' ? 'Face ID unlock is on' : 'Face ID unlock is on (basic mode)');
}

function faceError(e) {
  if (e && e.name === 'NotAllowedError') return 'Face ID was cancelled or timed out. Try again.';
  if (e && e.name === 'InvalidStateError') return 'A Twofold passkey already exists. Try again.';
  if (e && e.name === 'SecurityError') return 'Face ID only works on the real app address (https).';
  return (e && e.message) || 'Face ID didn’t work.';
}

/* ------------------------------------------------------------------ */
/* Import holdings from screenshots (on-device OCR)                     */
/* ------------------------------------------------------------------ */
function importSheet() {
  openSheet('Import from screenshots', `
    <div class="stack">
      <p class="muted">Screenshot your holdings in Groww, Kuvera, Coin, INDmoney or your broker app. Scroll and take more screenshots until every fund is covered. Overlaps are fine: repeats are merged.</p>
      <p class="small muted">🔒 Screenshots are read on this phone and never uploaded.</p>
      <label class="btn primary">Choose screenshots<input type="file" id="shots" accept="image/*" multiple hidden></label>
    </div>`);
  document.getElementById('shots').onchange = (e) => runImport([...e.target.files]);
}

async function runImport(files) {
  if (!files.length) return;
  const n = files.length;
  openSheet('Reading screenshots', `
    <div class="stack">
      <p id="imp-msg" class="muted center">Getting the text reader ready…</p>
      <span class="bar"><span id="imp-bar" style="width:2%"></span></span>
      <p class="small muted center">The first time takes longer (a one-time ~7 MB download). Keep the app open.</p>
    </div>`);
  const set = (msg, pct) => {
    const m = document.getElementById('imp-msg'), b = document.getElementById('imp-bar');
    if (m && msg) m.textContent = msg;
    if (b && pct != null) b.style.width = `${Math.max(2, Math.min(100, pct * 100))}%`;
  };
  let idx = 0;
  try {
    const [OCR, P] = await Promise.all([import('./ocr.js'), import('./ocr-parse.js')]);
    const res = await OCR.readScreenshots(files, settings().currency, (p) => {
      if (p.index != null) idx = p.index;
      if (p.phase === 'loading') set('Getting the text reader ready…', (p.pct || 0) * 0.15);
      else set(`Reading screenshot ${idx + 1} of ${n}…`, 0.15 + 0.85 * ((idx + (p.pct || 0)) / n));
    });
    reviewImport(res, n, P);
  } catch (e) {
    openSheet('Import from screenshots', `<div class="stack"><p class="error">${esc(e.message || e)}</p>
      <button class="btn" data-act="import-shots">Try again</button></div>`);
  }
}

function reviewImport(res, nFiles, P) {
  const holdings = list('holding');
  const rows = res.rows;
  if (!rows.length) {
    openSheet('Nothing found', `<div class="stack">
      <p class="muted">I couldn’t find any holdings. Make sure each screenshot shows the fund names with their current and invested amounts, and isn’t cropped.</p>
      <button class="btn primary" data-act="import-shots">Choose other screenshots</button></div>`);
    return;
  }
  rows.forEach((r) => {
    let best = null, bs = 0;
    holdings.forEach((h) => { const sc = P.similarity(h.name, r.name); if (sc > bs) { bs = sc; best = h; } });
    r.match = bs >= P.SAME ? best : null;
    r.type = r.match ? r.match.type : P.guessType(r.name);
  });
  S.importRows = rows;
  const nNew = rows.filter((r) => !r.match).length;
  const nUpd = rows.length - nNew;
  const fmt = (v) => (v == null ? '' : Number(v).toLocaleString('en-IN'));
  openSheet('Review import', `
    <div class="stack">
      <p class="muted small">Found <b>${rows.length}</b> holding${rows.length === 1 ? '' : 's'} in ${nFiles} screenshot${nFiles === 1 ? '' : 's'}${res.repeats ? ` · ${res.repeats} repeat${res.repeats === 1 ? '' : 's'} merged` : ''}.
        ${nUpd ? `${nUpd} will update existing holdings.` : ''} Check the numbers, then save.</p>
      ${nNew ? `<div class="field"><label class="lbl">New holdings belong to</label>
        <div class="seg">${who3().map(([k, l]) => `<label><input type="radio" name="imp-owner" value="${k}" ${k === 'a' ? 'checked' : ''}><span>${esc(l)}</span></label>`).join('')}</div></div>` : ''}
      <div class="imp-list">${rows.map((r, i) => `
        <div class="imp-row ${r.unsure || r.conflict ? 'warn-row' : ''}">
          <div class="imp-head"><input type="checkbox" class="imp-on" data-i="${i}" checked aria-label="Include">
            <input class="input imp-name" data-i="${i}" value="${esc(r.name)}" maxlength="140"></div>
          <div class="row2">
            <div class="field"><label class="lbl">Current value</label><input class="input imp-cur" data-i="${i}" inputmode="decimal" value="${fmt(r.current)}"></div>
            <div class="field"><label class="lbl">Invested</label><input class="input imp-inv" data-i="${i}" inputmode="decimal" value="${fmt(r.invested)}"></div>
          </div>
          <p class="small ${r.match ? 'upd' : 'muted'}">${r.match
            ? `↻ Updates “${esc(r.match.name)}” · was ${money(num(r.match.current))}`
            : `＋ New · ${invOf(r.type)[1]}${r.plan ? ` · ${r.plan}` : ''}`}</p>
          ${r.unsure || r.conflict ? '<p class="small warn-text">⚠ These numbers look unusual. Please check them against the screenshot.</p>' : ''}
        </div>`).join('')}</div>
      <button class="btn primary" data-act="import-save">Save ${rows.length} holding${rows.length === 1 ? '' : 's'}</button>
      <p class="small muted center">Holdings that aren’t in these screenshots stay as they are.</p>
    </div>`);
}

async function saveImport() {
  const rows = S.importRows || [];
  const panel = $sheet;
  const ownerEl = panel.querySelector('input[name="imp-owner"]:checked');
  const owner = ownerEl ? ownerEl.value : 'a';
  const val = (cls, i) => { const el = panel.querySelector(`.${cls}[data-i="${i}"]`); return el ? el.value : ''; };
  let upd = 0, add = 0;
  for (let i = 0; i < rows.length; i++) {
    const on = panel.querySelector(`.imp-on[data-i="${i}"]`);
    if (!on || !on.checked) continue;
    const r = rows[i];
    const name = val('imp-name', i).trim();
    const cur = num(val('imp-cur', i));
    const inv = num(val('imp-inv', i));
    if (!name || !(cur > 0)) continue;
    if (r.match) {
      await save({ ...r.match, current: cur, invested: inv > 0 ? inv : r.match.invested, asOf: today() });
      upd++;
    } else {
      await save({ kind: 'holding', name, type: r.type, owner, invested: inv > 0 ? inv : cur, current: cur, asOf: today(),
        note: r.plan ? `${r.plan} · added from screenshot` : 'Added from screenshot' });
      add++;
    }
  }
  S.importRows = null;
  closeSheet();
  toast([upd && `${upd} updated`, add && `${add} added`].filter(Boolean).join(' · ') || 'Nothing saved');
}

async function exportBackup() {
  const data = JSON.stringify({ app: 'twofold', version: 1, exportedAt: new Date().toISOString(), records: [...S.recs.values()] }, null, 2);
  const name = `twofold-backup-${today()}.json`;
  const file = new File([data], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: name }); return; }
  } catch (e) { if (e.name === 'AbortError') return; }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

async function importBackup(file) {
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (data.app !== 'twofold' || !Array.isArray(data.records)) throw new Error('Not a Twofold backup');
    if (!confirm(`Import ${data.records.length} records? Records with the same ID will be overwritten.`)) return;
    const out = [];
    for (const r of data.records) {
      if (!r || !r.id || !r.kind) continue;
      const enc = await C.encryptJSON(S.key, r, r.id);
      out.push({ id: r.id, ...enc, updatedAt: Date.now() });
    }
    await S.store.putMany(out);
    closeSheet(); toast(`Imported ${out.length} records`);
  } catch (e) { toast(`Import failed: ${e.message}`); }
}

/* ------------------------------------------------------------------ */
/* Actions                                                             */
/* ------------------------------------------------------------------ */
const ACT = {
  reload: () => location.reload(),
  'auth-toggle': (d) => renderLogin(d.mode),
  'auth-reset': async () => {
    const email = prompt('Email for the reset link:');
    if (!email) return;
    try { await S.store.resetPassword(email.trim()); toast('Reset link sent if the account exists'); } catch (e) { toast(authError(e)); }
  },
  'copy-uid': async () => { try { await navigator.clipboard.writeText(S.user.uid); toast('Copied'); } catch { toast('Select and copy it manually'); } },
  signout: async () => { await F.disableFace(); await C.forgetKey(); S.remembered = false; clearSession(); await S.store.signOut(); },
  lock: async () => { if (S.remembered) { await C.forgetKey(); S.remembered = false; } lock(); },
  tab: (d) => { S.tab = d.tab; if (d.tab !== 'trips') S.tripId = null; if (d.tab !== 'plans') S.goalId = null; renderMain(); window.scrollTo(0, 0); },
  'open-goal': (d) => { S.tab = 'plans'; S.goalId = d.id; renderMain(); window.scrollTo(0, 0); },
  'close-goal': () => { S.goalId = null; renderMain(); },
  'fund-add': (d) => { const g = S.recs.get(d.id); if (g) fundForm(g, d.type); },
  'fund-edit': (d) => { const g = S.recs.get(d.id); const it = g && (g.funding || []).find((x) => x.id === d.fid); if (it) fundForm(g, it.type, it); },
  month: (d) => { S.month = shiftMonth(S.month, Number(d.by)); renderMain(); },
  owner: (d) => { S.owner = d.owner; renderMain(); },
  'tf-day': (d) => {
    const f = S.tf; f.from = ''; f.to = '';
    if (!d.v) f.days = []; else f.days = f.days.includes(d.v) ? f.days.filter((x) => x !== d.v) : [...f.days, d.v];
    renderMain();
  },
  'tf-cat': (d) => { const f = S.tf; if (!d.v) f.cats = []; else f.cats = f.cats.includes(d.v) ? f.cats.filter((x) => x !== d.v) : [...f.cats, d.v]; renderMain(); },
  'tf-who': (d) => { S.tf.who = d.v; renderMain(); },
  'tf-clear': () => { S.tf = { ...S.tf, days: [], cats: [], who: 'all', from: '', to: '' }; renderMain(); },
  'tf-range': (d) => {
    const t = S.recs.get(d.id);
    formSheet({
      title: 'Pick dates', values: { from: S.tf.from || (t && t.start) || '', to: S.tf.to || (t && t.end) || '' },
      fields: [{ name: 'from', label: 'From', type: 'date' }, { name: 'to', label: 'To', type: 'date' }],
      submit: 'Show',
      onSubmit: (v) => { S.tf.days = []; S.tf.from = v.from || ''; S.tf.to = v.to || ''; if (S.tf.from && S.tf.to && S.tf.from > S.tf.to) [S.tf.from, S.tf.to] = [S.tf.to, S.tf.from]; renderMain(); },
    });
  },
  settings: () => settingsSheet(),
  settle: () => settleForm(),
  'close-sheet': () => closeSheet(),
  'open-trip': (d) => { S.tab = 'trips'; S.tripId = d.id || null; renderMain(); window.scrollTo(0, 0); },
  'close-trip': () => { S.tripId = null; renderMain(); },
  'add-trip-expense': (d) => expenseForm({}, { tripId: d.id, category: 'travel' }),
  add: () => ({ home: () => expenseForm(), spend: () => expenseForm(), invest: () => holdingForm(), trips: () => tripForm(), plans: () => goalForm() })[S.tab](),
  edit: (d) => {
    const r = S.recs.get(d.id);
    if (!r) return;
    ({ expense: expenseForm, settle: settleForm, holding: holdingForm, trip: tripForm, goal: goalForm })[r.kind](r);
  },
  contrib: (d) => { const g = S.recs.get(d.id); if (g) contribForm(g); },
  'contrib-del': (d) => {
    const g = S.recs.get(d.id);
    if (!g || !confirm('Remove this contribution?')) return;
    save({ ...g, contributions: (g.contributions || []).filter((c) => c.id !== d.cid) });
    closeSheet();
  },
  'goal-toggle': (d) => { const g = S.recs.get(d.id); if (g) save({ ...g, done: !g.done }); },
  'plan-toggle': (d) => {
    const t = S.recs.get(d.id); if (!t) return;
    save({ ...t, plan: (t.plan || []).map((p) => (p.id === d.pid ? { ...p, done: !p.done } : p)) });
  },
  'plan-del': (d) => {
    const t = S.recs.get(d.id); if (!t) return;
    save({ ...t, plan: (t.plan || []).filter((p) => p.id !== d.pid) });
  },
  export: () => exportBackup(),
  'planned-add': (d) => { const t = S.recs.get(d.id); if (t) plannedForm(t); },
  'planned-edit': (d) => { const t = S.recs.get(d.id); const p = t && (t.planned || []).find((x) => x.id === d.pid); if (p) plannedForm(t, p); },
  'planned-paid': (d) => {
    const t = S.recs.get(d.id); const p = t && (t.planned || []).find((x) => x.id === d.pid);
    if (!p) return;
    expenseForm({}, { title: p.title, amount: p.amount, category: p.category || 'travel', date: today(), tripId: t.id, note: p.note || '' },
      () => { const cur = S.recs.get(t.id); if (cur) return save({ ...cur, planned: (cur.planned || []).filter((x) => x.id !== p.id) }); });
  },
  'saving-add': (d) => { const t = S.recs.get(d.id); if (t) savingForm(t); },
  'saving-edit': (d) => { const t = S.recs.get(d.id); const x = t && (t.savings || []).find((y) => y.id === d.pid); if (x) savingForm(t, x); },
  'import-shots': () => importSheet(),
  'import-save': () => saveImport(),
  'face-on': () => faceSetupSheet('pass'),
  'quick-setup': () => quickSheet(),
  copy: async (d) => {
    let by = 'a';
    try { by = localStorage.getItem('tf_quick_by') || 'a'; } catch { /* ignore */ }
    const text = d.what === 'url' ? quickURL(settings().quickKey) : d.what === 'body' ? quickBody(by) : SHORTCUT_CATS();
    try { await navigator.clipboard.writeText(text); toast('Copied'); }
    catch { prompt('Copy this:', text); }
  },
  'face-create': async () => {
    const s = S.faceSetup;
    if (!s) return faceSetupSheet('pass');
    try {
      const { credId, prfSalt, out } = await F.createCredential(s.label);
      Object.assign(s, { credId, prfSalt });
      if (out) return finishFace(out);
      faceSetupSheet('confirm');
    } catch (e) { faceSetupSheet('create', faceError(e)); }
  },
  'face-confirm': async () => {
    const s = S.faceSetup;
    if (!s) return faceSetupSheet('pass');
    try { finishFace(await F.assertFace(s.credId, s.prfSalt)); }
    catch (e) { faceSetupSheet('confirm', faceError(e)); }
  },
  'face-off': async () => {
    if (!confirm('Turn off Face ID? You’ll unlock with the passphrase again.')) return;
    await F.disableFace(); S.remembered = false; closeSheet(); toast('Face ID unlock is off');
  },
  'face-unlock': async (d) => {
    try {
      const key = await F.unlockWithFace();
      if (!(await C.checkVerifier(key, S.meta.verifier))) throw new Error('Face ID key doesn’t match this vault. Use your passphrase, then set up Face ID again.');
      S.remembered = false;
      openVault(key);
    } catch (e) {
      if (!d.auto) renderVaultUnlock(faceError(e));
    }
  },
};

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) { e.preventDefault(); fn(el.dataset); }
});

document.addEventListener('submit', (e) => {
  if (e.target.id !== 'plan-add') return;
  e.preventDefault();
  const f = e.target;
  const t = S.recs.get(f.dataset.id);
  if (!t || !f.text.value.trim()) return;
  save({ ...t, plan: [...(t.plan || []), { id: newId(), text: f.text.value.trim(), date: f.date.value, time: f.time.value, done: false }] });
});

// GitHub Pages can't send anti-framing headers, so refuse to run inside another site's frame.
if (window.top !== window.self) {
  document.body.innerHTML = '<p style="padding:24px">Open Twofold directly.</p>';
  throw new Error('framed');
}

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('./sw.js').catch(() => {});
}

boot();
