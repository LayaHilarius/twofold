// Zusammen — a shared app for Laya & Abhi: German speaking practice together,
// study check-ins, care checklists, meet countdown and thinking-of-you.
// No login, no vault. Every record lives in the open Firestore collection
// "together" and is updated with field-level merges, so both phones stay in sync.
import { FIREBASE_CONFIG } from '../js/config.js';
import { LocalStore, FirebaseStore } from '../js/store.js';
import { STAGES, UNITS, PHRASES, PHRASE, dialogueOf, stageUnits } from './german.js';
import { gloss, baseWords } from './words.js';
import { PATTERNS } from './patterns.js';
import { SUBJECTS, EXAM_DEFAULT, SOURCE_NOTE, marks } from './neet.js';
import { createNotes } from './notes.js';
import { createPlan } from './plan.js';

const NAMES = { laya: 'Laya', abhi: 'Abhi' };
const OTHER = { laya: 'abhi', abhi: 'laya' };
const HE = { laya: 'she', abhi: 'he' };
const HIM = { laya: 'her', abhi: 'him' };
const SRS = [1, 3, 7, 14, 30, 60];
const PLAN_CHOICES = [30, 60, 90, 120];
const WD = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const LAYA_TOPICS = ['LeetCode', 'System design', 'FDE prep', 'Reading'];
const ABHI_EXTRA = [['qbank', 'QBank / MCQs'], ['test', 'Grand test'], ['revision', 'Revision']];

const S = {
  col: null, recs: new Map(), loaded: false, me: null, tab: 'today', studyWho: null,
  inSession: false, unsub: null, retry: null, lastSnap: 0, err: null, pending: false, celebrated: new Set(), lastHugSeen: 0, presenceTimer: null,
};
const $app = document.getElementById('app');
const $sheet = document.getElementById('sheet');
const $toast = document.getElementById('toast');
const $over = document.getElementById('overlay');

/* ---------------------------------------------------------------- helpers */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pad = (n) => String(n).padStart(2, '0');
const dstr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => dstr(new Date());
const parseDate = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, (m || 1) - 1, d || 1); };
const addDays = (s, n) => { const d = parseDate(s); d.setDate(d.getDate() + n); return dstr(d); };
const daysBetween = (a, b) => Math.round((parseDate(b) - parseDate(a)) / 86400000);
const fmtDate = (s, o = { day: 'numeric', month: 'short' }) => (s ? parseDate(s).toLocaleDateString('en-IN', o) : '');
const fmtMins = (m) => { m = Math.max(0, Math.round(m || 0)); const h = Math.floor(m / 60); return h ? `${h}h${m % 60 ? ` ${m % 60}m` : ''}` : `${m}m`; };
const clock = (ts) => new Date(ts).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const t12 = (hhmm) => { if (!hhmm) return ''; const [h, m] = hhmm.split(':').map(Number); const d = new Date(); d.setHours(h, m, 0, 0); return clock(d); };
const newId = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2)).replace(/-/g, '').slice(0, 20);
const shuffle = (a) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const monthId = (date) => `log-${date.slice(0, 7)}`;
function ago(ts) {
  const s = Math.round((Date.now() - ts) / 1000);
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`; return `${Math.floor(s / 86400)} d ago`;
}
function weekStart(d = today()) { const wd = (parseDate(d).getDay() + 6) % 7; return addDays(d, -wd); }

function toast(msg) {
  $toast.textContent = msg; $toast.classList.add('show');
  clearTimeout(toast.t); toast.t = setTimeout(() => $toast.classList.remove('show'), 2800);
}
function save(id, fields) {
  applyLocal(id, fields);
  return S.col.patch(id, fields).catch((e) => { console.warn(e); toast('Could not save — check your internet'); });
}

/* ---------------------------------------------------------------- speech */
let deVoice = null;
function pickVoice() {
  try {
    const vs = speechSynthesis.getVoices();
    deVoice = vs.find((v) => /de[-_]DE/i.test(v.lang) && /anna|helena|google|enhanced|premium/i.test(v.name)) || vs.find((v) => /^de/i.test(v.lang)) || null;
  } catch { /* no speech */ }
}
try { pickVoice(); speechSynthesis.onvoiceschanged = pickVoice; } catch { /* */ }
function speak(text) {
  try {
    const u = new SpeechSynthesisUtterance(String(text).replace(/[…]/g, '').replace(/\s+–\s+/g, '. '));
    u.lang = 'de-DE'; if (deVoice) u.voice = deVoice; u.rate = 0.95;
    speechSynthesis.cancel(); speechSynthesis.speak(u);
  } catch { /* */ }
}

/* ---------------------------------------------------------------- data views */
const rec = (id) => S.recs.get(id) || {};
function settings() {
  const s = rec('settings');
  return {
    germanMinutes: 60, examDate: EXAM_DEFAULT, revBuffer: 60, revGaps: [15, 45, 90], meetDate: '', meetTime: '', meetNote: '',
    ...s, goals: { laya: 120, abhi: 360, ...(s.goals || {}) }, phones: { ...(s.phones || {}) },
  };
}
const german = () => ({ stage: 1, cards: {}, days: {}, milestones: {}, ...rec('german') });
function session() {
  const s = rec('session');
  if (!s.active) return null;
  if (Date.now() - (s.startedAt || 0) > 6 * 3600000) return null; // stale
  return s;
}
const live = (who) => ({ on: false, ...(rec('live')[who] || {}) });
function logs() {
  const out = [];
  for (const [id, r] of S.recs) if (id.startsWith('log-') && r.entries) for (const [eid, e] of Object.entries(r.entries)) if (e && !e.del) out.push({ eid, mid: id, ...e });
  return out;
}
let NOTES = null; let PLANS = null; // created after the helpers below
const items = (prefix) => [...S.recs.entries()].filter(([id, r]) => id.startsWith(prefix) && !r.del).map(([id, r]) => ({ ...r, id }));

function minsOn(who, date, withLive = true) {
  let m = logs().filter((e) => e.who === who && e.date === date).reduce((a, e) => a + (e.mins || 0), 0);
  const L = live(who);
  if (withLive && L.on && date === today()) m += (Date.now() - L.since) / 60000;
  return m;
}
function minsRange(who, from, to) { return logs().filter((e) => e.who === who && e.date >= from && e.date <= to).reduce((a, e) => a + (e.mins || 0), 0); }
function studyStreak(who) {
  let d = today(); if (minsOn(who, d) < 30) d = addDays(d, -1);
  let n = 0; while (minsOn(who, d, false) >= 30 && n < 999) { n++; d = addDays(d, -1); }
  return n;
}
function germanStreak() {
  const days = german().days; const ok = (d) => days[d] && (days[d].done || days[d].skip);
  let d = today(); if (!ok(d)) d = addDays(d, -1);
  let n = 0; while (ok(d) && n < 9999) { n++; d = addDays(d, -1); }
  return n;
}
function skipsThisWeek() { const days = german().days; let n = 0; for (let i = 0; i < 7; i++) if (days[addDays(today(), -i)]?.skip) n++; return n; }
function planToday() { const d = german().days[today()] || {}; return d.skip ? 0 : (d.plan || settings().germanMinutes); }

NOTES = createNotes({ S, rec, save, render: () => render(), esc, today, toast });
PLANS = createPlan({ S, rec, save, render: () => render(), esc, today, toast });

/* ---------------------------------------------------------------- NEET */
function neet() { return { order: null, subjects: {}, ...rec('neet') }; }
function subjState(id) {
  const base = SUBJECTS.find((s) => s.id === id);
  const st = neet().subjects[id] || {};
  const topics = st.topics || base.topics.map((n) => ({ n, d: '' }));
  return { ...base, ...st, topics, revs: st.revs || {} };
}
function orderedSubjects() {
  const ord = neet().order;
  const ids = SUBJECTS.map((s) => s.id);
  const list = ord && ord.length ? [...ord.filter((x) => ids.includes(x)), ...ids.filter((x) => !ord.includes(x))] : ids;
  return list.map(subjState);
}
const subjDone = (s) => !!s.completed;
const subjFrac = (s) => (s.topics.length ? s.topics.filter((t) => t.d).length / s.topics.length : 0);
function subjMins(id) { return logs().filter((e) => e.who === 'abhi' && e.subject === id).reduce((a, e) => a + e.mins, 0); }
function neetPlan() {
  const st = settings();
  const end = addDays(st.examDate, -st.revBuffer);
  let cursor = today();
  const rem = orderedSubjects().filter((s) => !subjDone(s));
  const weightOf = (s) => s.q * Math.max(0.15, 1 - subjFrac(s));
  const out = [];
  let total = rem.reduce((a, s) => a + weightOf(s), 0);
  for (const s of rem) {
    const daysLeft = Math.max(rem.length - out.length, daysBetween(cursor, end));
    const share = total ? Math.max(1, Math.round(daysLeft * weightOf(s) / total)) : 1;
    const target = s.target || addDays(cursor, share);
    out.push({ s, from: cursor, target, behind: today() > target });
    total -= weightOf(s);
    cursor = target > cursor ? target : cursor;
  }
  return { end, list: out };
}
function revsDue() {
  const gaps = settings().revGaps; const out = [];
  for (const s of orderedSubjects()) {
    if (!s.completed) continue;
    for (let i = 0; i < 3; i++) {
      const k = `r${i + 1}`; if (s.revs[k]) continue;
      const base = i === 0 ? s.completed : s.revs[`r${i}`];
      if (!base) break;
      out.push({ s, k, label: `R${i + 1}`, due: addDays(s.completed, gaps[i]) });
      break;
    }
  }
  return out.sort((a, b) => a.due.localeCompare(b.due));
}

/* ---------------------------------------------------------------- care */
function careStatus(item, d = today()) {
  const wd = parseDate(d).getDay();
  if (item.days && item.days.length && item.days.length < 7 && !item.days.includes(wd)) return null;
  if (item.from && d < item.from) return null;
  const tick = item.ticks && item.ticks[d];
  let dueTs = null;
  if (item.time) { const [h, m] = item.time.split(':').map(Number); const x = parseDate(d); x.setHours(h, m, 0, 0); dueTs = +x; }
  const late = !tick && dueTs && d === today() && Date.now() > dueTs + 10 * 60000;
  return { tick, dueTs, late };
}
function careToday(who) {
  return items('care-').filter((c) => !who || c.who === who).map((c) => ({ c, st: careStatus(c) })).filter((x) => x.st)
    .sort((a, b) => (a.c.time || '99').localeCompare(b.c.time || '99'));
}

/* ---------------------------------------------------------------- boot */
async function boot() {
  const as = new URLSearchParams(location.search).get('as'); // ?as=abhi — handy for testing two people in one browser
  S.me = NAMES[as] ? as : localStorage.getItem('zs_me');
  S.studyWho = S.me;
  render();
  try {
    let store;
    if (FIREBASE_CONFIG) { store = new FirebaseStore(FIREBASE_CONFIG); await store.init(); } else { store = new LocalStore(); }
    S.col = store.col('together');
    listen();
    // iPhone pauses home-screen apps in the background; reconnect when it comes back
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && (S.err || Date.now() - S.lastSnap > 60000)) listen(); });
  } catch (e) { console.warn(e); S.err = 'offline'; render(); }
  setInterval(tick, 1000);
  setInterval(() => { if (!(S.tab === 'study' && NOTES.deep())) render(); }, 30000); // don't disturb reading
}
// Bump to wipe everything once and start fresh on both phones
const EPOCH = 3;
function onList(list) {
  S.recs = new Map(list.map((r) => [r.id, r]));
  if ((rec('meta').epoch || 0) < EPOCH) {
    // Epoch 3 restarts German only — study time, NEET, LeetCode, to-dos, schedules and checklists stay
    const ids = [...S.recs.keys()].filter((id) => (rec('meta').epoch || 0) < 2 || ['german', 'session', 'hugs'].includes(id));
    ids.forEach((id) => S.col.remove(id).catch(() => {}));
    Object.keys(localStorage).filter((k) => /^zs_(cel|hugseen)_/.test(k)).forEach((k) => localStorage.removeItem(k));
    ids.forEach((id) => S.recs.delete(id));
    S.recs.set('meta', { id: 'meta', epoch: EPOCH });
    S.inSession = false;
    S.col.put({ id: 'meta', epoch: EPOCH, at: Date.now() }).catch(() => {});
  }
  S.loaded = true; S.err = null; S.lastSnap = Date.now();
  afterData();
  render();
  const a = document.activeElement;
  if (S.sheetFor && !(a && $sheet.contains(a) && /^(TEXTAREA|SELECT)$|^INPUT$/.test(a.tagName) && !/checkbox|radio/.test(a.type))) refreshSheet();
}
function listen() {
  if (S.unsub) { try { S.unsub(); } catch { /* */ } }
  clearTimeout(S.retry);
  S.unsub = S.col.subscribe(onList, (e) => {
    console.warn(e); S.loaded = true; S.err = (e && e.code) || 'error'; render();
    S.retry = setTimeout(listen, S.err === 'permission-denied' ? 30000 : 5000); // keep trying
  });
}
// Firestore-style merge: nested objects merge, arrays and plain values replace
function merge(a, b) {
  const out = { ...(a || {}) };
  for (const [k, v] of Object.entries(b)) out[k] = v && typeof v === 'object' && !Array.isArray(v) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k]) ? merge(out[k], v) : v;
  return out;
}
// Show a change on this phone straight away; the server copy replaces it when it arrives
function applyLocal(id, fields, replace) {
  S.recs.set(id, replace ? { ...fields, id } : merge(S.recs.get(id) || { id }, fields));
  afterData(); render();
}
function afterData() {
  // thinking-of-you from partner
  if (S.me) {
    const h = rec('hugs')[OTHER[S.me]];
    const seenKey = `zs_hugseen_${S.me}`;
    const seen = +(localStorage.getItem(seenKey) || 0);
    if (h && h.last > seen) {
      localStorage.setItem(seenKey, String(h.last));
      if (seen && Date.now() - h.last < 3600000) showHug(OTHER[S.me]);
    }
    checkCelebrate();
  }
  if (S.inSession && !session()) { S.inSession = false; toast('Session finished — gut gemacht! 🎉'); stopPresence(); }
}

/* ---------------------------------------------------------------- render */
function isEditing() { const a = document.activeElement; return a && $app.contains(a) && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName); }
function render() {
  if (isEditing()) { S.pending = true; return; }
  S.pending = false;
  const y = window.scrollY;
  $app.innerHTML = view();
  if (!S.inSession) window.scrollTo(0, y);
  tick();
}
document.addEventListener('focusout', () => setTimeout(() => { if (S.pending && !isEditing()) render(); }, 80));

function view() {
  if (!S.me) return pickMe();
  if (!S.loaded) return `<div class="gate"><div class="logo">💞</div><div class="spinner"></div><p class="muted">${S.err ? 'Can’t reach the server — check your internet.' : 'Loading…'}</p></div>`;
  if (S.inSession && session()) return sessionView();
  const body = { today: todayView, german: germanView, study: studyView, care: careView }[S.tab]();
  return `
    <div class="page">
      <header class="top">
        <div><div class="kicker">${greeting()}</div><h1 class="serif">${{ today: 'Zusammen', german: 'Deutsch', study: 'Study', care: 'Care' }[S.tab]}</h1></div>
        <button class="avatar ${S.me}" data-act="settings" aria-label="Settings">${NAMES[S.me][0]}</button>
      </header>
      ${S.err ? `<p class="warn">${S.err === 'permission-denied' ? '⚠️ Not syncing: the Firebase rules need updating (see the rules Claude gave you).' : '⚠️ Not syncing right now — check your internet. Retrying…'}</p>` : ''}
      ${body}
    </div>
    <nav class="tabs">${[['today', '🏠', 'Today'], ['german', '🇩🇪', 'German'], ['study', '📚', 'Study'], ['care', '💊', 'Care']].map(([k, i, l]) =>
      `<button data-act="tab" data-v="${k}" class="${S.tab === k ? 'on' : ''}"><span>${i}</span>${l}${k === 'care' && careAlert() ? '<i class="dot"></i>' : ''}</button>`).join('')}</nav>`;
}
function greeting() {
  const h = new Date().getHours();
  const g = h < 11 ? 'Guten Morgen' : h < 17 ? 'Guten Tag' : h < 22 ? 'Guten Abend' : 'Gute Nacht';
  return `${g}, ${NAMES[S.me]}`;
}
function careAlert() { return careToday().some((x) => x.st.late); }

function pickMe() {
  return `<div class="gate">
    <div class="logo">💞</div><h1 class="serif">Zusammen</h1>
    <p class="muted center">German, study, care — together.<br>Who’s using this phone?</p>
    <div class="pick">
      <button class="btn big laya" data-act="me" data-v="laya">I’m Laya</button>
      <button class="btn big abhi" data-act="me" data-v="abhi">I’m Abhi</button>
    </div>
  </div>`;
}

/* ---------------- Today */
function todayView() {
  const st = settings();
  const parts = [];
  // care alerts
  const late = careToday().filter((x) => x.st.late);
  if (late.length) {
    const byWho = {};
    late.forEach((x) => { (byWho[x.c.who] = byWho[x.c.who] || []).push(x); });
    for (const [who, list] of Object.entries(byWho)) {
      const mine = who === S.me; const phone = st.phones[who];
      parts.push(`<section class="card alert">
        <div class="kicker">${mine ? 'Not ticked yet' : `${NAMES[who]} hasn’t ticked`}</div>
        ${list.map((x) => `<div class="alertrow"><span>${x.c.kind === 'task' ? '🔁' : '💊'} ${esc(x.c.text)}</span><span class="muted small">${t12(x.c.time)}</span>
          ${mine ? `<button class="btn small" data-act="care-tick" data-id="${x.c.id}">Done ✓</button>` : ''}</div>`).join('')}
        ${!mine ? (phone ? `<a class="btn primary wide" href="tel:${esc(phone)}">📞 Call ${NAMES[who]}</a>` : `<p class="small">Call ${HIM[who]} 📞 <button class="btn link small" data-act="settings">Add ${HIM[who]} number for a call button</button></p>`) : ''}
      </section>`);
    }
  }
  // meet + hugs
  parts.push(`<div class="duo">${meetCard()}${hugCard()}</div>`);
  // German
  parts.push(germanTodayCard());
  // study live
  parts.push(`<section class="card">
    <div class="row between"><h2 class="h2">Study now</h2><button class="btn link small" data-act="tab" data-v="study">Open</button></div>
    <div class="duo">${['abhi', 'laya'].map(liveMini).join('')}</div>
    ${weekLine()}
  </section>`);
  // care today (compact)
  const mineCare = careToday();
  if (mineCare.length) {
    parts.push(`<section class="card"><div class="row between"><h2 class="h2">Today’s checklist</h2><button class="btn link small" data-act="tab" data-v="care">Open</button></div>
      ${mineCare.map(careRow).join('')}</section>`);
  }
  // NEET revision due
  const rd = revsDue().filter((r) => r.due <= today());
  if (rd.length) parts.push(`<section class="card"><h2 class="h2">Revision due (Abhi)</h2>${rd.map((r) => `<div class="alertrow"><span>📘 ${esc(r.s.name)} · ${r.label}</span><span class="muted small">since ${fmtDate(r.due)}</span></div>`).join('')}</section>`);
  return parts.join('');
}
function meetCard() {
  const st = settings();
  if (!st.meetDate || st.meetDate < today()) {
    return `<button class="card tile" data-act="meet-edit"><div class="tile-ico">📅</div><div class="tile-big">Next meet?</div><div class="muted small">Tap to set the date</div></button>`;
  }
  let target = parseDate(st.meetDate); if (st.meetTime) { const [h, m] = st.meetTime.split(':').map(Number); target.setHours(h, m); }
  const days = daysBetween(today(), st.meetDate);
  return `<button class="card tile meet" data-act="meet-edit">
    <div class="tile-ico">🫶</div>
    <div class="tile-big" data-countdown="${+target}">${days === 0 ? 'Today!' : `${days} day${days === 1 ? '' : 's'}`}</div>
    <div class="muted small">${days === 0 ? 'We meet today 💛' : 'until we meet'}${st.meetNote ? ` · ${esc(st.meetNote)}` : ''}</div>
  </button>`;
}
function hugCard() {
  const h = rec('hugs'); const other = OTHER[S.me];
  const them = h[other]; const mine = h[S.me];
  const tCount = them && them.day === today() ? them.today : 0;
  const mCount = mine && mine.day === today() ? mine.today : 0;
  return `<button class="card tile hug" data-act="hug">
    <div class="tile-ico heart">💭</div>
    <div class="tile-big">Thinking of you</div>
    <div class="muted small">${them && them.last ? `${NAMES[other]}: ${tCount}× today · ${ago(them.last)}` : `Tap to tell ${NAMES[other]}`}${mCount ? ` · you ${mCount}×` : ''}</div>
  </button>`;
}
function weekLine() {
  const ws = weekStart();
  return `<p class="muted small center mt">This week · Abhi ${fmtMins(minsRange('abhi', ws, today()) + liveExtra('abhi'))} · Laya ${fmtMins(minsRange('laya', ws, today()) + liveExtra('laya'))}</p>`;
}
const liveExtra = (who) => { const L = live(who); return L.on ? (Date.now() - L.since) / 60000 : 0; };
function liveMini(who) {
  const L = live(who); const goal = settings().goals[who]; const m = minsOn(who, today());
  const pct = Math.min(100, Math.round((m / goal) * 100));
  return `<div class="mini ${who}">
    <div class="row"><span class="avatar sm ${who}">${NAMES[who][0]}</span><b>${NAMES[who]}</b>${L.on ? '<span class="pill live">● Studying</span>' : ''}</div>
    <div class="small muted">${L.on ? `${esc(subjLabel(who, L))} · <span data-since="${L.since}">${fmtMins((Date.now() - L.since) / 60000)}</span>` : 'Not checked in'}</div>
    <div class="bar"><i style="width:${pct}%"></i></div>
    <div class="small"><b data-today="${who}">${fmtMins(m)}</b> <span class="muted">/ ${fmtMins(goal)} · 🔥 ${studyStreak(who)}</span></div>
  </div>`;
}
function subjLabel(who, L) {
  if (L.label) return L.label;
  const s = SUBJECTS.find((x) => x.id === L.subject); if (s) return s.name;
  const e = ABHI_EXTRA.find((x) => x[0] === L.subject); return e ? e[1] : (L.subject || 'Study');
}

/* ---------------- German */
function germanTodayCard() {
  const s = session(); const g = german(); const d = g.days[today()] || {};
  const plan = planToday();
  let main;
  if (s) {
    const starter = NAMES[s.by] || 'Someone';
    main = `<button class="btn primary wide big" data-act="join">${s.by === S.me ? 'Back to our session' : `▶ Join ${starter}’s session`}</button>
      <button class="btn wide" data-act="restart">↺ Start over${isRedoToday() ? ' — Day 1 word by word, with pattern' : ' with a new session'}</button>`;
  } else if (d.done) {
    main = `<div class="done-line">✓ Done today · ${fmtMins(d.mins)} together. Wunderbar!</div>${todaysUnits().length ? `<button class="btn primary wide" data-act="revisit">🔁 Revisit today’s class (Unit ${todaysUnits().join(', ')})</button>` : ''}<button class="btn wide" data-act="start">Do another round — next phrases</button>`;
  } else if (d.skip) {
    main = `<div class="done-line">😴 Rest day — your streak is safe.</div><button class="btn wide" data-act="plan" data-v="${settings().germanMinutes}">Actually, let’s learn</button>`;
  } else {
    main = `<button class="btn primary wide big" data-act="start">▶ ${isRedoToday() ? 'Start: Day 1 again, word by word' : `Start today’s session · ${fmtMins(plan)}`}</button>`;
  }
  const due = dueCount();
  return `<section class="card german">
    <div class="row between"><h2 class="h2">German today</h2><span class="pill">🔥 ${germanStreak()} day${germanStreak() === 1 ? '' : 's'}</span></div>
    <p class="muted small">${isRedoToday() ? `<b>Day ${courseDay() - 1} again</b> · Unit ${learnedUnits().join(', ')} word by word — what each word means` : (d.done && d.redo ? `<b>Day ${courseDay() - 1} again ✓</b> · tomorrow: ${nextLessonText().replace('Next: ', '')}` : `<b>Day ${courseDay()}${d.done ? " ✓ done" : ""}</b> · ${nextLessonText()}`)}${due && !isRedoToday() ? ` · ${due} to revisit` : ''}</p>
    <div class="chips">
      ${PLAN_CHOICES.map((m) => `<button class="chip ${!d.skip && plan === m ? 'on' : ''}" data-act="plan" data-v="${m}">${fmtMins(m)}</button>`).join('')}
      <button class="chip ${d.skip ? 'on' : ''}" data-act="skip">Skip today</button>
    </div>
    ${main}
  </section>`;
}
function dueCount() { const c = german().cards; const t = today(); return Object.values(c).filter((x) => x.due <= t).length; }
function nextPhrase() { const g = german(); return PHRASES.find((p) => !g.cards[p.id] && p.stage <= g.stage); }
function nextLessonText() {
  const g = german(); const p = nextPhrase();
  if (p) { const u = UNITS.find((x) => x.id === p.unit); return `Next: Unit ${u.id} · ${u.title}`; }
  if (g.stage <= 5 && !(g.milestones[g.stage] && g.milestones[g.stage].passed)) return `Next: 🏁 Stage ${g.stage} milestone check`;
  return 'Course complete — keep revisiting & talking!';
}
function unitStatus(u) {
  const g = german(); const ph = PHRASES.filter((p) => p.unit === u.id);
  const learned = ph.filter((p) => g.cards[p.id]).length;
  return { learned, total: ph.length, locked: u.stage > g.stage, done: learned === ph.length };
}
function germanView() {
  const g = german(); const learned = Object.keys(g.cards).length;
  const strong = Object.values(g.cards).filter((c) => c.lvl >= 3).length;
  const last14 = [...Array(14)].map((_, i) => addDays(today(), i - 13));
  return `
    ${germanTodayCard()}
    <section class="card">
      <div class="stats">
        <div><b>${learned}</b><span>phrases learned</span></div>
        <div><b>${strong}</b><span>strong (3+ revisits)</span></div>
        <div><b>${dueCount()}</b><span>due to revisit</span></div>
      </div>
      <div class="days">${last14.map((d) => { const x = g.days[d] || {}; return `<i class="${x.done ? 'ok' : x.skip ? 'skip' : ''} ${d === today() ? 'today' : ''}" title="${fmtDate(d)}">${x.done ? '✓' : WD[parseDate(d).getDay()][0]}</i>`; }).join('')}</div>
      <p class="muted small center">Last 2 weeks · ✓ = learned together · grey = rest day (max 2 a week keeps the streak)</p>
    </section>
    <h2 class="h2 pad">Course map</h2>
    ${STAGES.map((stg) => {
      const ms = g.milestones[stg.id];
      const locked = stg.id > g.stage;
      return `<section class="card stage ${locked ? 'locked' : ''}">
        <div class="kicker">Stage ${stg.id} · ${esc(stg.de)}</div>
        <h3 class="serif">${esc(stg.title)}</h3>
        <p class="muted small">${esc(stg.goal)}</p>
        ${stageUnits(stg.id).map((u) => { const us = unitStatus(u); return `<button class="unit" data-act="unit" data-v="${u.id}">
          <span class="u-num ${us.done ? 'ok' : us.learned ? 'half' : ''}">${us.done ? '✓' : us.locked ? '🔒' : u.id}</span>
          <span class="u-body"><b>${esc(u.title)}</b><span class="muted small">${us.learned}/${us.total} phrases</span></span><span class="chev">›</span></button>`; }).join('')}
        <div class="milestone ${ms && ms.passed ? 'ok' : ''}">🏁 Milestone check ${ms ? `· ${ms.score}% ${ms.passed ? '✓ passed' : '— needs 80%, revisit & retry'}` : '· 80% to unlock the next stage'}</div>
      </section>`;
    }).join('')}
    <p class="muted small center pad">How it works: every session revisits old phrases (after 1, 3, 7, 14, 30, 60 days), teaches new ones, tests you both, then role-play, a speed round and free talk. Speaking only.</p>`;
}
function unitSheet(id) {
  const u = UNITS.find((x) => x.id === id); const g = german();
  const dl = dialogueOf(id);
  openSheet(`Unit ${u.id}`, `
    <h3 class="serif">${esc(u.title)}</h3>
    <p class="muted small">Tap a phrase to hear it. Under each phrase: what every word means.</p>
    ${unitStatus(u).learned ? `<button class="btn primary wide" data-act="redo" data-v="${u.id}">🔁 Redo this unit together, word by word</button>` : ''}
    <div class="plist">${PHRASES.filter((p) => p.unit === id).map((p) => { const c = g.cards[p.id];
      return `<button class="phrase" data-act="say" data-v="${esc(p.de)}"><span class="de">${esc(p.de)}</span><span class="en">${esc(p.en)}</span>${glossHtml(p.de, 'small')}${c ? `<span class="lvl">${'●'.repeat(Math.min(c.lvl, 6))}${'○'.repeat(6 - Math.min(c.lvl, 6))}</span>` : ''}</button>`; }).join('')}</div>
    ${PATTERNS[id] ? `<h4 class="h2 mt">💡 ${esc(PATTERNS[id].title)}</h4><p class="small">${esc(PATTERNS[id].rule)}</p>
    <div class="plist">${PATTERNS[id].ex.map((x) => { const [de, en] = x.split('|'); return `<div class="phrase"><span class="de">${esc(de)}</span><span class="en">${esc(en)}</span></div>`; }).join('')}</div>` : ''}
    <h4 class="h2 mt">Role-play</h4>
    <div class="plist">${dl.map((l) => `<button class="phrase" data-act="say" data-v="${esc(l.de)}"><span class="who">${l.who}</span><span class="de">${esc(l.de)}</span><span class="en">${esc(l.en)}</span></button>`).join('')}</div>
    <h4 class="h2 mt">Free talk: ${esc(u.talk.topic)}</h4>
    <ul class="small">${u.talk.prompts.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`);
}

/* ---------------- word meanings */
// Each German word with what it means underneath, e.g.  Ich | heiße | Laya  →  I | am called | Laya
function glossHtml(de, cls = '') {
  return `<div class="gloss ${cls}">${gloss(de).map((g) => `<span class="gw"><b>${esc(g.w)}</b><i>${esc(g.m.replace(/\s*\(.*\)$/, '') || '·')}</i>${g.base ? `<u>${esc(g.base)}</u>` : ''}</span>`).join('')}</div>`;
}
// Dictionary words of some phrases, first time each appears, with an example phrase
function wordsFor(ids, skipKnownBefore) {
  const known = new Set();
  if (skipKnownBefore) PHRASES.filter((p) => p.unit < skipKnownBefore).forEach((p) => baseWords(p.de).forEach((b) => known.add(b.key)));
  const out = []; const seen = new Set();
  for (const id of ids) {
    const p = PHRASE[id];
    for (const b of baseWords(p.de)) {
      if (seen.has(b.key) || known.has(b.key)) continue;
      seen.add(b.key);
      out.push(`${b.word}|${b.m}|${id}`);
    }
  }
  return out;
}
// The day we redo Day 1, focusing on what each word means
const REDO_DAY = ''; // no automatic redo day

/* ---------------- Learn-together session */
function buildRedo(units, mins) {
  const ids = PHRASES.filter((p) => units.includes(p.unit)).map((p) => p.id);
  const steps = [
    { k: 'words', items: wordsFor(ids, 0) },
    { k: 'pattern', items: units.filter((u) => PATTERNS[u]).map(String) },
    { k: 'learn', items: ids },
    { k: 'test', items: shuffle(ids) },
    { k: 'listen', items: shuffle(ids).slice(0, 8) },
  ];
  const rp = [];
  for (const u of units) for (const swap of [0, 1]) dialogueOf(u).forEach((_, i) => rp.push(`${u}:${i}:${swap}`));
  steps.push({ k: 'roleplay', items: rp });
  steps.push({ k: 'speed', items: shuffle(ids).slice(0, 12) });
  steps.push({ k: 'talk', mins: Math.max(5, Math.round(mins * 0.15)), unit: units[units.length - 1] });
  steps.push({ k: 'summary', items: [] });
  return steps;
}
// Units first learned today (to revisit today's class)
function todaysUnits() { const c = german().cards; return [...new Set(Object.entries(c).filter(([, x]) => x.since === today()).map(([id]) => PHRASE[id]?.unit).filter(Boolean))].sort((a, b) => a - b); }
function learnedUnits() { const c = german().cards; return [...new Set(Object.keys(c).map((id) => PHRASE[id]?.unit).filter(Boolean))].sort((a, b) => a - b); }
function isRedoToday() { const d = german().days[today()] || {}; return today() === REDO_DAY && !d.done && learnedUnits().length > 0; }
function courseDay() { const days = german().days; return Object.entries(days).filter(([d, x]) => x && x.done && !x.redo && d < today()).length + 1; }
function buildSession(mins) {
  const g = german(); const t = today();
  const cards = g.cards;
  const due = Object.entries(cards).filter(([, c]) => c.due <= t).sort((a, b) => a[1].due.localeCompare(b[1].due) || a[1].lvl - b[1].lvl).map(([id]) => id);
  const review = due.slice(0, Math.max(8, Math.round(mins / 2)));
  const nNew = Math.max(6, Math.round((mins / 60) * 13));
  const avail = PHRASES.filter((p) => !cards[p.id] && p.stage <= g.stage);
  let take = Math.min(nNew, avail.length);
  // finish the unit instead of leaving 1–4 phrases for tomorrow
  const restOfUnit = avail.slice(take).filter((p) => take && p.unit === avail[take - 1].unit).length;
  if (restOfUnit && restOfUnit <= 4) take += restOfUnit;
  const fresh = avail.slice(0, take).map((p) => p.id);
  const steps = [];
  const stageDone = !PHRASES.some((p) => p.stage === g.stage && !cards[p.id]);
  const msPassed = g.milestones[g.stage] && g.milestones[g.stage].passed;
  if (!fresh.length && stageDone && g.stage <= 5 && !msPassed) {
    // milestone day: warm up on weak phrases of this stage, then the check
    const weak = PHRASES.filter((p) => p.stage === g.stage && cards[p.id] && cards[p.id].lvl <= 2).map((p) => p.id);
    const warm = [...new Set([...review, ...shuffle(weak)])].slice(0, Math.max(8, Math.round(mins / 3)));
    if (warm.length) steps.push({ k: 'review', items: warm });
    const pool = shuffle(PHRASES.filter((p) => p.stage === g.stage).map((p) => p.id)).slice(0, 20);
    steps.push({ k: 'milestone', items: pool, stage: g.stage });
    steps.push({ k: 'talk', mins: Math.max(5, Math.round(mins * 0.15)), unit: Math.max(...stageUnits(g.stage).map((u) => u.id)) });
  } else {
    if (review.length) steps.push({ k: 'review', items: review });
    if (fresh.length) {
      const w = wordsFor(fresh, Math.min(...fresh.map((id) => PHRASE[id].unit)));
      if (w.length) steps.push({ k: 'words', items: w });
      const pu = [...new Set(fresh.map((id) => PHRASE[id].unit))].filter((u) => PATTERNS[u]).map(String);
      if (pu.length) steps.push({ k: 'pattern', items: pu });
      steps.push({ k: 'learn', items: fresh });
      steps.push({ k: 'test', items: shuffle(fresh) });
      steps.push({ k: 'listen', items: shuffle([...fresh, ...review]).slice(0, Math.max(6, Math.round(mins / 8))) });
    }
    const units = [...new Set(fresh.map((id) => PHRASE[id].unit))];
    const lastUnit = units.length ? units : [Math.max(1, ...Object.keys(cards).map((id) => PHRASE[id]?.unit || 1))];
    const rp = [];
    for (const u of lastUnit) for (const swap of [0, 1]) dialogueOf(u).forEach((_, i) => rp.push(`${u}:${i}:${swap}`));
    steps.push({ k: 'roleplay', items: rp });
    const speed = shuffle([...fresh, ...review]).slice(0, Math.max(10, Math.round(mins / 4)));
    if (speed.length < 6) speed.push(...shuffle(Object.keys(cards)).slice(0, 10 - speed.length));
    if (speed.length) steps.push({ k: 'speed', items: speed });
    steps.push({ k: 'talk', mins: Math.max(5, Math.round(mins * 0.2)), unit: lastUnit[lastUnit.length - 1] });
  }
  steps.push({ k: 'summary', items: [] });
  return steps;
}
const STEP_META = {
  review: ['🔁', 'Revisit', 'Say it in German. Your partner grades.'],
  pattern: ['💡', 'Pattern', 'One small rule — then make your own sentences out loud.'],
  listen: ['👂', 'Listening', 'No text: listen, then say what it means in English.'],
  words: ['🔤', 'Words', 'One word at a time: what it means. Say it out loud.'],
  learn: ['🌱', 'New phrases', 'Listen, then say it out loud — twice.'],
  test: ['🎯', 'Check', 'English only now. Say it in German, partner grades.'],
  roleplay: ['🎭', 'Role-play', 'Read your line in German. Then swap roles.'],
  speed: ['⚡', 'Speed round', '5 seconds per phrase. Go!'],
  talk: ['💬', 'Free talk', 'Only German. Count your English slips!'],
  milestone: ['🏁', 'Milestone check', 'One try each. 80% unlocks the next stage.'],
  summary: ['🎉', 'Done', ''],
};
function startSession(redoUnits) {
  const mins = planToday() || settings().germanMinutes;
  const redo = Array.isArray(redoUnits) ? redoUnits : isRedoToday() ? learnedUnits() : null;
  const steps = redo ? buildRedo(redo, mins) : buildSession(mins);
  const s = {
    id: 'session', active: true, sid: newId(), by: S.me, date: today(), startedAt: Date.now(), plan: mins,
    steps, si: 0, i: 0, reveal: false, timerEnd: stepTimer(steps[0], Date.now()),
    stats: { laya: { ok: 0, no: 0 }, abhi: { ok: 0, no: 0 } }, first: {}, slips: { laya: 0, abhi: 0 },
    presence: { [S.me]: Date.now() }, saved: false, redo: redo || null, newCount: redo ? 0 : steps.find((x) => x.k === 'learn')?.items.length || 0,
  };
  applyLocal('session', s, true);
  S.col.put(s).catch(() => toast('Could not start — check your internet'));
  S.inSession = true; startPresence(); render();
}
function stepTimer(step, now) {
  if (!step) return 0;
  if (step.k === 'speed') return now + 5000;
  if (step.k === 'talk') return now + step.mins * 60000;
  return 0;
}
function speakerOf(s, step, i) {
  if (step.k === 'roleplay') {
    const [, line, swap] = step.items[i].split(':').map(Number);
    const who = dialogueOf(+step.items[i].split(':')[0])[line].who;
    const aIs = swap ? 'abhi' : 'laya';
    return who === 'A' ? aIs : OTHER[aIs];
  }
  const first = s.si % 2 ? 'abhi' : 'laya';
  return i % 2 ? OTHER[first] : first;
}
function partnerHere(s) { const p = (s.presence || {})[OTHER[S.me]]; return p && Date.now() - p < 50000; }
function sessionView() {
  const s = session(); const step = s.steps[s.si]; const [ico, title0, hint] = STEP_META[step.k];
  const title = s.redo && step.k === 'learn' ? 'Phrases, word by word' : title0;
  const total = s.steps.length - 1;
  const elapsed = (Date.now() - s.startedAt) / 60000;
  const here = partnerHere(s);
  let body = '';
  if (step.k === 'summary') body = summaryCard(s);
  else if (step.k === 'talk') body = talkCard(s, step);
  else body = cardFor(s, step);
  return `<div class="session">
    <header class="s-top">
      <button class="btn small" data-act="leave">‹ Leave</button>
      <div class="s-prog">${s.steps.slice(0, total).map((x, k) => `<i class="${k < s.si ? 'ok' : k === s.si ? 'on' : ''}" title="${STEP_META[x.k][1]}">${STEP_META[x.k][0]}</i>`).join('')}</div>
      <span class="small muted" data-elapsed="${s.startedAt}">${fmtMins(elapsed)}</span>
    </header>
    <div class="s-who">${['laya', 'abhi'].map((w) => { const on = w === S.me || here; return `<span class="${on ? 'here' : ''}">${on ? '●' : '○'} ${NAMES[w]}${w === S.me ? ' (you)' : here ? '' : ' — not joined yet'}</span>`; }).join('')}</div>
    ${step.k !== 'summary' ? `<div class="s-step"><span class="kicker">${ico} ${title}</span><span class="row">${step.items && step.items.length ? `<span class="muted small">${Math.min(s.i + 1, step.items.length)} / ${step.items.length}</span>` : ''}${s.si > 0 || s.i > 0 ? `<button class="btn small" data-act="s-back" data-i="${s.i}" data-si="${s.si}">‹ Back</button>` : ''}</span></div>
    <p class="muted small s-hint">${hint}</p>` : ''}
    ${body}
  </div>`;
}
function cardFor(s, step) {
  const i = s.i; const key = step.items[i];
  if (key === undefined) return `<div class="s-card"><button class="btn primary wide" data-act="s-next" data-i="${i}" data-si="${s.si}">Continue</button></div>`;
  const who = speakerOf(s, step, i); const mine = who === S.me;
  const timedOut = step.k === 'speed' && s.timerEnd && Date.now() > s.timerEnd;
  const reveal = s.reveal || timedOut;
  let en, de, extra = '';
  if (step.k === 'roleplay') {
    const [u, line, swap] = key.split(':').map(Number);
    const dl = dialogueOf(u); const l = dl[line];
    en = l.en; de = l.de;
    const prev = line > 0 ? dl[line - 1] : null;
    extra = `<div class="rp-meta small muted">Unit ${u} · ${swap ? 'Round 2 (swapped)' : 'Round 1'}</div>${prev ? `<div class="rp-prev"><span class="muted small">${prev.who === l.who ? '' : 'They said:'}</span> ${esc(prev.de)}</div>` : ''}`;
  } else if (step.k === 'pattern') {
    const pt = PATTERNS[+key];
    return `<div class="s-card pattern">
      <div class="kicker center">Unit ${key}</div>
      <h3 class="serif center">${esc(pt.title)}</h3>
      <p class="rule">${esc(pt.rule)}</p>
      <div class="plist">${pt.ex.map((x) => { const [de, en] = x.split('|'); return `<button class="phrase" data-act="say" data-v="${esc(de.split('→').pop().split(' / ')[0])}"><span class="de">${esc(de)} 🔊</span><span class="en">${esc(en)}</span></button>`; }).join('')}</div>
      <div class="make"><span class="kicker">Your turn — both of you</span><p>${esc(pt.make)}</p><p class="muted small">Laya first, then Abhi. The other one listens and helps fix it.</p></div>
      <div class="s-actions"><button class="btn primary wide big" data-act="s-next" data-i="${i}" data-si="${s.si}">We both did it ✓ Next</button></div>
    </div>`;
  } else if (step.k === 'listen') {
    const p = PHRASE[key]; const who1 = speakerOf(s, step, i); const mine1 = who1 === S.me;
    const grader1 = partnerHere(s) ? !mine1 : true;
    const c1 = `data-i="${i}" data-si="${s.si}"`;
    return `<div class="s-card">
      <div class="turn ${who1}">${mine1 ? '👂 Your turn — listen, then say it in English' : `👂 ${NAMES[who1]} listens and translates`}</div>
      ${mine1 ? `<button class="btn wide big" data-act="say" data-v="${esc(p.de)}">🔊 Play it again</button>` : '<p class="muted center">It plays on their phone. You can hear it too: tap to play on yours.</p><button class="btn wide" data-act="say" data-v="' + esc(p.de) + '">🔊 Play here</button>'}
      ${s.reveal ? `<div class="big-de reveal">${esc(p.de)}</div><div class="big-en">${esc(p.en)}</div>${glossHtml(p.de)}` : `<button class="btn wide big" data-act="s-reveal" ${c1}>Show what it was</button>`}
      <div class="s-actions">${s.reveal && grader1 ? `<button class="btn big no" data-act="s-grade" data-ok="0" ${c1}>✗ Not yet</button><button class="btn big yes" data-act="s-grade" data-ok="1" ${c1}>✓ Understood</button>` : s.reveal ? `<p class="muted small center">${NAMES[OTHER[who1]]} is grading…</p>` : ''}</div>
    </div>`;
  } else if (step.k === 'words') {
    const [word, m, pid] = key.split('|'); const ex = PHRASE[pid];
    const who0 = speakerOf(s, step, i); const mine0 = who0 === S.me;
    return `<div class="s-card">
      <div class="turn ${who0}">${mine0 ? '🎙️ Your turn — say the word' : `🎙️ ${NAMES[who0]} says it`}</div>
      <div class="big-de">${esc(word)}</div>
      <div class="big-en">${esc(m)}</div>
      <button class="btn wide" data-act="say" data-v="${esc(word)}">🔊 Hear it</button>
      <div class="example"><span class="kicker">In a phrase</span><button class="phrase" data-act="say" data-v="${esc(ex.de)}"><span class="de">${esc(ex.de)}</span><span class="en">${esc(ex.en)}</span></button>${glossHtml(ex.de)}</div>
      <div class="s-actions"><button class="btn primary wide big" data-act="s-next" data-i="${i}" data-si="${s.si}">Got it ✓ Next</button></div>
    </div>`;
  } else { const p = PHRASE[key]; en = p.en; de = p.de; }
  const turn = `<div class="turn ${who}">${mine ? '🎙️ Your turn — say it' : `🎙️ ${NAMES[who]}’s turn — listen`}</div>`;
  const grader = partnerHere(s) ? !mine : true;
  const graded = ['review', 'test', 'speed', 'milestone'].includes(step.k);
  const common = `data-i="${i}" data-si="${s.si}"`;
  if (step.k === 'learn') {
    return `<div class="s-card">${turn}
      <div class="big-de">${esc(de)}</div><div class="big-en">${esc(en)}</div>
      ${glossHtml(de)}
      <button class="btn wide" data-act="say" data-v="${esc(de)}">🔊 Listen again</button>
      <div class="s-actions"><button class="btn primary wide big" data-act="s-next" ${common}>Said it twice ✓ Next</button></div>
      <p class="muted small center">Speaker repeats it twice. Partner: listen and fix the sound.</p>
    </div>`;
  }
  const timer = step.k === 'speed' && !reveal ? `<div class="timer" data-timer="${s.timerEnd}">5</div>` : '';
  return `<div class="s-card">${extra}${turn}
    <div class="big-en">${esc(en)}</div>
    ${timer}
    ${reveal ? `<div class="big-de reveal">${esc(de)}</div>${glossHtml(de)}<button class="btn wide" data-act="say" data-v="${esc(de)}">🔊 Hear it</button>`
      : `<button class="btn wide big" data-act="s-reveal" ${common}>${mine ? 'Show answer' : 'Reveal answer'}</button>`}
    <div class="s-actions">
      ${graded ? (reveal && grader ? `<button class="btn big no" data-act="s-grade" data-ok="0" ${common}>✗ Not yet</button><button class="btn big yes" data-act="s-grade" data-ok="1" ${common}>✓ Got it</button>`
        : reveal ? `<p class="muted small center">${NAMES[OTHER[who]]} is grading…</p>` : '')
        : `<button class="btn primary wide big" data-act="s-next" ${common}>Next line</button>`}
    </div>
  </div>`;
}
function talkCard(s, step) {
  const u = UNITS.find((x) => x.id === step.unit) || UNITS[0];
  return `<div class="s-card">
    <div class="timer big" data-timer="${s.timerEnd}" data-long="1">${step.mins}:00</div>
    <h3 class="serif center">${esc(u.talk.topic)}</h3>
    <ul class="prompts">${u.talk.prompts.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>
    <p class="muted small center">Stuck? Say <b>„Wie sagt man … auf Deutsch?“</b></p>
    <div class="slips">${['laya', 'abhi'].map((w) => `<button class="slip" data-act="slip" data-w="${w}"><span>${NAMES[w]}</span><b>${(s.slips || {})[w] || 0}</b><span class="small muted">English slips · tap</span></button>`).join('')}</div>
    <button class="btn primary wide big" data-act="s-next" data-i="0" data-si="${s.si}">Finish talking</button>
  </div>`;
}
function summaryCard(s) {
  const st = s.stats || {}; const ms = s.steps.find((x) => x.k === 'milestone');
  const line = (w) => { const x = st[w] || { ok: 0, no: 0 }; const n = x.ok + x.no; return `<div><b>${NAMES[w]}</b><span>${n ? Math.round((x.ok / n) * 100) : 0}% right · ${x.ok}/${n}</span><span class="muted small">${(s.slips || {})[w] || 0} English slips</span></div>`; };
  return `<div class="s-card center">
    <div class="logo">🎉</div>
    <h2 class="serif">Gut gemacht, ihr zwei!</h2>
    ${ms ? `<p class="${s.msResult && s.msResult.passed ? 'okc' : 'warnc'}">${s.msResult ? (s.msResult.passed ? `🏁 Milestone passed with ${s.msResult.score}% — Stage ${ms.stage + 1} unlocked!` : `🏁 ${s.msResult.score}% — need 80%. Next session revisits the weak ones, then try again.`) : ''}</p>` : `<p>${s.redo ? `Unit ${s.redo.join(', ')} again — now you know every word` : s.newCount ? `${s.newCount} new phrases learned` : 'Revisit day'} · ${fmtMins((Date.now() - s.startedAt) / 60000)} together</p>`}
    <div class="stats">${line('laya')}${line('abhi')}</div>
    <p class="pill big">🔥 ${germanStreak()} day streak</p>
    <button class="btn primary wide big" data-act="s-close">Close</button>
  </div>`;
}
function sessionNext(fromI, fromSi, extra = {}) {
  const s = session(); if (!s || s.si !== fromSi || s.i !== fromI) return; // someone else already moved on
  const step = s.steps[s.si];
  const patch = { reveal: false, ...extra };
  const itemsLen = ((extra.steps ? extra.steps[s.si] : step).items || []).length;
  if (step.k !== 'talk' && fromI + 1 < itemsLen) {
    patch.i = fromI + 1; patch.timerEnd = stepTimer(step, Date.now());
  } else {
    patch.si = s.si + 1; patch.i = 0; patch.timerEnd = stepTimer(s.steps[s.si + 1], Date.now());
    if (s.steps[s.si + 1] && s.steps[s.si + 1].k === 'summary') Object.assign(patch, finalize(s, patch));
  }
  save('session', patch);
}
// Go back one card (or to the last card of the previous step). Grades already given stay.
function sessionBack(fromI, fromSi) {
  const s = session(); if (!s || s.si !== fromSi || s.i !== fromI) return;
  let si = s.si; let i = s.i - 1;
  if (i < 0) {
    si = s.si - 1; if (si < 0) return;
    const prev = s.steps[si];
    i = prev.k === 'talk' ? 0 : Math.max(0, (prev.items || []).length - 1);
  }
  save('session', { si, i, reveal: false, timerEnd: stepTimer(s.steps[si], Date.now()) });
}
function finalize(s, patch) {
  const g = german(); const d = today();
  const mins = Math.min(240, Math.max(1, Math.round((Date.now() - s.startedAt) / 60000)));
  const prev = g.days[d] || {};
  const gp = { days: { [d]: { done: true, skip: false, mins: (prev.done ? prev.mins || 0 : 0) + mins, plan: s.plan, redo: prev.done ? !!prev.redo : !!s.redo } } };
  const ms = s.steps.find((x) => x.k === 'milestone');
  const out = { saved: true };
  if (ms) {
    const first = { ...(s.first || {}), ...(patch.first || {}) };
    const tried = ms.items.filter((id) => first[`m:${id}`] !== undefined);
    const ok = tried.filter((id) => first[`m:${id}`]).length;
    const score = tried.length ? Math.round((ok / tried.length) * 100) : 0;
    const passed = score >= 80 && tried.length >= Math.min(10, ms.items.length);
    gp.milestones = { [ms.stage]: { score, passed, date: d } };
    if (passed) gp.stage = Math.min(5, ms.stage + 1);
    if (passed && ms.stage === 5) gp.stage = 6;
    out.msResult = { score, passed };
  }
  save('german', gp);
  return out;
}
function grade(ok, fromI, fromSi) {
  const s = session(); if (!s || s.si !== fromSi || s.i !== fromI) return;
  const step = s.steps[s.si]; const id = step.items[fromI];
  const who = speakerOf(s, step, fromI);
  const stats = { [who]: { ...(s.stats?.[who] || { ok: 0, no: 0 }) } };
  stats[who][ok ? 'ok' : 'no']++;
  const extra = { stats };
  if (step.k === 'milestone') {
    if ((s.first || {})[`m:${id}`] === undefined) extra.first = { [`m:${id}`]: !!ok };
  } else {
    // spaced revisits
    const c = german().cards[id];
    if (step.k === 'listen') { /* comprehension practice: counts in today’s score only */ }
    else if (step.k === 'speed') { if (!ok && c) save('german', { cards: { [id]: { ...c, lvl: 0, due: addDays(today(), 1), no: (c.no || 0) + 1 } } }); }
    else {
      const cur = c || { lvl: 0, ok: 0, no: 0 };
      const firstTry = (s.first || {})[`${s.si}:${id}`] === undefined;
      if (firstTry) {
        extra.first = { [`${s.si}:${id}`]: !!ok };
        const lvl = ok ? Math.min(6, (cur.lvl || 0) + 1) : 0;
        save('german', { cards: { [id]: { lvl, due: addDays(today(), ok ? SRS[lvl - 1] : 1), ok: (cur.ok || 0) + (ok ? 1 : 0), no: (cur.no || 0) + (ok ? 0 : 1), seen: today(), ...(c ? {} : { since: today() }) } } });
      }
      if (!ok) {
        // say it again later in this step
        const count = step.items.filter((x) => x === id).length;
        if (count < 3) {
          const steps = s.steps.map((x, k) => (k === s.si ? { ...x, items: [...x.items, id] } : x));
          extra.steps = steps;
        }
      }
    }
  }
  sessionNext(fromI, fromSi, extra);
}
function startPresence() {
  stopPresence();
  const ping = () => { if (S.inSession && session()) save('session', { presence: { [S.me]: Date.now() } }); };
  ping(); S.presenceTimer = setInterval(ping, 20000);
}
function stopPresence() { clearInterval(S.presenceTimer); S.presenceTimer = null; }
let lastSpoken = '';
function autoSpeak() {
  // On each new learn card, the speaker's phone plays the German once (the other phone hears it through the call)
  const s = S.inSession && session(); if (!s) return;
  const step = s.steps[s.si]; if (!step || (step.k !== 'learn' && step.k !== 'listen')) return;
  const key = `${s.sid}:${s.si}:${s.i}`; if (key === lastSpoken) return;
  lastSpoken = key;
  if (speakerOf(s, step, s.i) === S.me && step.items[s.i]) speak(PHRASE[step.items[s.i]].de);
}

/* ---------------- Study */
function studyView() {
  const who = S.studyWho || S.me;
  if (who === 'laya' && NOTES.deep()) return NOTES.view();
  const L = live(who); const st = settings(); const goal = st.goals[who]; const m = minsOn(who, today());
  const mine = who === S.me;
  const ws = weekStart();
  const todays = logs().filter((e) => e.who === who && e.date === today()).sort((a, b) => a.start - b.start);
  return `
    <div class="seg">${['abhi', 'laya'].map((w) => `<button class="${w === who ? 'on' : ''}" data-act="study-who" data-v="${w}">${NAMES[w]}${live(w).on ? ' ●' : ''}</button>`).join('')}</div>
    <section class="card ${who}">
      <div class="row between"><h2 class="h2">${mine ? 'You' : NAMES[who]} today</h2><span class="pill">🔥 ${studyStreak(who)}</span></div>
      <div class="ring-row">
        <div class="ring" style="--p:${Math.min(100, (m / goal) * 100)}"><b data-today="${who}">${fmtMins(m)}</b><span>of ${fmtMins(goal)}</span></div>
        <div class="grow">
          ${L.on ? `<div class="pill live">● Checked in · ${esc(subjLabel(who, L))}</div><div class="small muted">since ${clock(L.since)} · <span data-since="${L.since}">${fmtMins((Date.now() - L.since) / 60000)}</span></div>` : `<div class="small muted">${mine ? 'Not checked in' : `${NAMES[who]} isn’t studying right now`}</div>`}
          <div class="small muted">This week ${fmtMins(minsRange(who, ws, today()) + liveExtra(who))}</div>
          ${mine ? `<button class="btn link small" data-act="goal">Daily goal: ${fmtMins(goal)} ✎</button>` : ''}
        </div>
      </div>
      ${mine ? (L.on ? `<button class="btn primary wide big" data-act="checkout">Check out</button>` : `<button class="btn primary wide big" data-act="checkin">Check in</button>`) : ''}
      ${todays.length ? `<div class="logs">${todays.map((e) => `<div class="logrow"><span>${clock(e.start)}–${clock(e.end)}</span><span class="grow">${esc(subjLabel(who, e))}</span><b>${fmtMins(e.mins)}</b>${mine ? `<button class="x" data-act="log-del" data-mid="${e.mid}" data-eid="${e.eid}" aria-label="Remove">×</button>` : ''}</div>`).join('')}</div>` : ''}
    </section>
    ${who === 'abhi' ? neetSection(mine) : `${PLANS.todayCard(mine)}${PLANS.progressCard()}${NOTES.home()}${leetSection(mine)}`}
    ${scheduleSection(who, mine)}
    ${todoSection(who, mine)}`;
}
function neetSection(mine) {
  const st = settings(); const subs = orderedSubjects();
  const daysLeft = daysBetween(today(), st.examDate);
  const totalW = subs.reduce((a, s) => a + s.q, 0);
  const doneW = subs.reduce((a, s) => a + s.q * (s.completed ? 1 : subjFrac(s)), 0);
  const plan = neetPlan(); const planMap = Object.fromEntries(plan.list.map((p) => [p.s.id, p]));
  const focus = subs.find((s) => !s.completed);
  const revs = revsDue();
  return `<section class="card">
    <div class="row between"><h2 class="h2">NEET PG plan</h2><button class="btn link small" data-act="exam">${fmtDate(st.examDate, { day: 'numeric', month: 'short', year: 'numeric' })} ✎</button></div>
    <div class="stats">
      <div><b>${daysLeft}</b><span>days to exam</span></div>
      <div><b>${Math.round((doneW / totalW) * 100)}%</b><span>done (by marks)</span></div>
      <div><b>${subs.filter((s) => s.completed).length}/${subs.length}</b><span>subjects</span></div>
    </div>
    <p class="muted small">Exam date not announced yet — expected around mid-2027. Syllabus target: finish by ${fmtDate(plan.end)} to leave ${st.revBuffer} days for revision.</p>
    ${focus ? `<button class="focus" data-act="subj" data-v="${focus.id}"><span class="kicker">Focus now</span><b>${esc(focus.name)}</b><span class="small muted">~${focus.lo}–${focus.hi} Qs · ${marks(focus)} marks · ${Math.round(subjFrac(focus) * 100)}% · aim to finish by ${fmtDate(planMap[focus.id]?.target)}</span></button>` : '<p class="okc">All subjects done — revision mode! 💪</p>'}
    ${revs.length ? `<div class="revs">${revs.slice(0, 4).map((r) => `<button class="revrow ${r.due <= today() ? 'due' : ''}" data-act="subj" data-v="${r.s.id}">📘 ${esc(r.s.name)} · ${r.label}<span class="small">${r.due <= today() ? 'due now' : fmtDate(r.due)}</span></button>`).join('')}</div>` : ''}
  </section>
  <section class="card">
    <div class="row between"><h2 class="h2">Subjects by marks</h2>${mine ? '<span class="muted small">tap to edit</span>' : ''}</div>
    ${subs.map((s, k) => { const p = planMap[s.id]; const f = subjFrac(s); return `<button class="subj ${s.completed ? 'done' : ''}" data-act="subj" data-v="${s.id}">
      <span class="s-rank">${s.completed ? '✓' : k + 1}</span>
      <span class="grow"><b>${esc(s.name)}</b><span class="small muted">${s.lo}–${s.hi} Qs · ${marks(s)} marks · ${fmtMins(subjMins(s.id))}${s.completed ? ` · done ${fmtDate(s.completed)}` : p ? ` · by ${fmtDate(p.target)}${p.behind ? ' <em class="warnc">behind</em>' : ''}` : ''}</span>
        <span class="bar thin"><i style="width:${s.completed ? 100 : Math.round(f * 100)}%"></i></span></span>
      <span class="chev">›</span></button>`; }).join('')}
    <p class="muted small mt">${esc(SOURCE_NOTE)} 180 questions · +4 / −1.</p>
  </section>`;
}
function subjSheet(id) {
  const s = subjState(id); const mine = S.me === 'abhi';
  const st = settings(); const plan = neetPlan().list.find((p) => p.s.id === id);
  const done = s.topics.filter((t) => t.d).length;
  const ms = subjMins(id); const sessions = logs().filter((e) => e.who === 'abhi' && e.subject === id).length;
  const gaps = st.revGaps;
  const revRows = s.completed ? [0, 1, 2].map((i) => { const k = `r${i + 1}`; const due = addDays(s.completed, gaps[i]);
    return `<label class="check"><input type="checkbox" data-act="rev" data-id="${id}" data-k="${k}" ${s.revs[k] ? 'checked' : ''} ${mine ? '' : 'disabled'}> R${i + 1} · ${s.revs[k] ? `done ${fmtDate(s.revs[k])}` : `due ${fmtDate(due)}`}</label>`; }).join('') : '';
  openSheet(s.name, `
    <div class="stats">
      <div><b>${s.lo}–${s.hi}</b><span>questions (est.)</span></div>
      <div><b>${marks(s)}</b><span>marks</span></div>
      <div><b>${fmtMins(ms)}</b><span>${sessions} sessions</span></div>
    </div>
    <p class="small muted">${esc(s.group)} · ${done}/${s.topics.length} topics${s.started ? ` · started ${fmtDate(s.started)}` : ''}${s.completed ? ` · <b>completed ${fmtDate(s.completed)}</b>` : ''}</p>
    ${s.completed ? `<div class="summary okbg">✓ ${esc(s.name)} finished on ${fmtDate(s.completed, { day: 'numeric', month: 'long' })} after ${fmtMins(ms)} of study. ${s.topics.length} topics covered.</div>` : ''}
    <h4 class="h2 mt">Topics</h4>
    <div class="topics">${s.topics.map((t, i) => `<div class="topic"><label class="check grow"><input type="checkbox" data-act="topic" data-id="${id}" data-i="${i}" ${t.d ? 'checked' : ''} ${mine ? '' : 'disabled'}> <span>${esc(t.n)}</span></label>${t.d ? `<span class="small muted">${fmtDate(t.d)}</span>` : ''}${mine ? `<button class="x" data-act="topic-del" data-id="${id}" data-i="${i}" aria-label="Remove">×</button>` : ''}</div>`).join('')}</div>
    ${mine ? `<form class="addrow" data-form="topic-add" data-id="${id}"><input class="input" name="t" placeholder="Add a topic"><button class="btn small">Add</button></form>` : ''}
    <h4 class="h2 mt">Schedule</h4>
    ${mine ? `<label class="field"><span class="lbl">Finish by (leave empty for auto)</span><input class="input" type="date" data-act="target" data-id="${id}" value="${esc(s.target || '')}"></label>` : ''}
    <p class="small muted">${s.completed ? '' : plan ? `Auto plan: ${fmtDate(plan.from)} → ${fmtDate(plan.target)}${plan.behind ? ' · behind schedule' : ''}` : ''}</p>
    ${mine ? `<div class="row gap"><button class="btn small" data-act="move" data-id="${id}" data-v="-1">↑ Earlier</button><button class="btn small" data-act="move" data-id="${id}" data-v="1">↓ Later</button></div>` : ''}
    <h4 class="h2 mt">How to revisit</h4>
    <p class="small">R1 at +${gaps[0]} days: re-read your notes and do 100 MCQs. R2 at +${gaps[1]} days: previous-year questions and weak topics. R3 at +${gaps[2]} days: quick rapid revision, then a subject test.</p>
    ${revRows ? `<div class="stack">${revRows}</div>` : '<p class="small muted">Revisions get dates once the subject is completed.</p>'}
    ${mine ? `<button class="btn wide mt" data-act="complete" data-id="${id}">${s.completed ? 'Mark as not completed' : 'Mark subject completed'}</button>` : ''}`);
}
function leetSection(mine) {
  const l = { easy: 0, medium: 0, hard: 0, target: 300, days: {}, ...rec('leet') };
  const total = l.easy + l.medium + l.hard;
  const week = [...Array(7)].map((_, i) => addDays(weekStart(), i)).reduce((a, d) => a + (l.days[d] || 0), 0);
  return `<section class="card">
    <div class="row between"><h2 class="h2">LeetCode</h2>${mine ? `<button class="btn link small" data-act="leet-target">Target ${l.target} ✎</button>` : `<span class="muted small">target ${l.target}</span>`}</div>
    <div class="ring-row">
      <div class="ring" style="--p:${Math.min(100, (total / l.target) * 100)}"><b>${total}</b><span>solved</span></div>
      <div class="grow small muted">Today ${l.days[today()] || 0} · this week ${week}</div>
    </div>
    <div class="leet">${[['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']].map(([k, lbl]) => `<div class="lc ${k}"><span>${lbl}</span><b>${l[k]}</b>${mine ? `<div class="row gap"><button class="btn small" data-act="lc" data-k="${k}" data-v="-1">−</button><button class="btn small primary" data-act="lc" data-k="${k}" data-v="1">+1</button></div>` : ''}</div>`).join('')}</div>
  </section>`;
}
function scheduleSection(who, mine) {
  const list = items('sch-').filter((x) => x.who === who).sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const wd = new Date().getDay();
  const todayList = list.filter((x) => !x.days || !x.days.length || x.days.includes(wd));
  const nowHM = `${pad(new Date().getHours())}:${pad(new Date().getMinutes())}`;
  return `<section class="card">
    <div class="row between"><h2 class="h2">${mine ? 'My' : `${NAMES[who]}’s`} schedule</h2>${mine ? '<button class="btn link small" data-act="sch-add">+ Add</button>' : ''}</div>
    ${list.length ? '' : `<p class="muted small">${mine ? 'Add study blocks — e.g. 7:00–9:00 “Marrow videos”, every weekday.' : 'Nothing planned yet.'}</p>`}
    ${todayList.length ? `<div class="kicker mt">Today</div>${todayList.map((x) => `<button class="schrow ${x.start <= nowHM && (x.end || '99') > nowHM ? 'now' : ''}" ${mine ? `data-act="sch-edit" data-id="${x.id}"` : ''}><span class="small">${t12(x.start)}${x.end ? `–${t12(x.end)}` : ''}</span><b>${esc(x.text)}</b></button>`).join('')}` : ''}
    ${list.length > todayList.length ? `<details class="mt"><summary class="small muted">Whole week (${list.length})</summary>${list.map((x) => `<button class="schrow" ${mine ? `data-act="sch-edit" data-id="${x.id}"` : ''}><span class="small">${x.days && x.days.length && x.days.length < 7 ? x.days.map((d) => WD[d]).join(' ') : 'Daily'} · ${t12(x.start)}</span><b>${esc(x.text)}</b></button>`).join('')}</details>` : ''}
  </section>`;
}
function todoSection(who, mine) {
  const list = items('todo-').filter((x) => x.who === who).sort((a, b) => (!!a.done - !!b.done) || (a.created - b.created));
  const doneN = list.filter((x) => x.done).length;
  return `<section class="card">
    <div class="row between"><h2 class="h2">${mine ? 'My' : `${NAMES[who]}’s`} to-dos</h2>${doneN && mine ? '<button class="btn link small" data-act="todo-clear">Clear done</button>' : ''}</div>
    ${list.map((t) => `<div class="todo ${t.done ? 'done' : ''}"><label class="check grow"><input type="checkbox" data-act="todo" data-id="${t.id}" ${t.done ? 'checked' : ''} ${mine ? '' : 'disabled'}> <span>${esc(t.text)}</span></label>${mine ? `<button class="x" data-act="todo-del" data-id="${t.id}" aria-label="Delete">×</button>` : ''}</div>`).join('')}
    ${mine ? `<form class="addrow" data-form="todo-add"><input class="input" name="t" placeholder="Add a to-do" enterkeyhint="done"><button class="btn small">Add</button></form>` : (list.length ? '' : '<p class="muted small">No to-dos.</p>')}
  </section>`;
}

/* ---------------- Care */
function careRow({ c, st }) {
  const mine = c.who === S.me;
  return `<div class="care ${st.tick ? 'ok' : st.late ? 'late' : ''}">
    <button class="tickbox" ${mine ? `data-act="care-tick" data-id="${c.id}"` : 'disabled'} aria-label="Tick">${st.tick ? '✓' : ''}</button>
    <div class="grow"><b>${c.kind === 'task' ? '🔁' : '💊'} ${esc(c.text)}</b>
      <div class="small muted">${NAMES[c.who]}${c.time ? ` · ${t12(c.time)}` : ''}${st.tick ? ` · done ${clock(st.tick.at)}` : st.late ? ' · <b class="warnc">not ticked</b>' : ''}</div></div>
    <button class="btn link small" data-act="care-edit" data-id="${c.id}">Edit</button>
  </div>`;
}
function careView() {
  const all = items('care-');
  const sec = (who) => {
    const list = careToday(who);
    const other = all.filter((c) => c.who === who && !careStatus(c));
    const doneN = list.filter((x) => x.st.tick).length;
    return `<section class="card">
      <div class="row between"><h2 class="h2">${who === S.me ? 'My' : `${NAMES[who]}’s`} checklist</h2><span class="pill">${doneN}/${list.length} today</span></div>
      ${list.map(careRow).join('') || '<p class="muted small">Nothing for today.</p>'}
      ${other.length ? `<details><summary class="small muted">Not today (${other.length})</summary>${other.map((c) => `<div class="care"><div class="grow small">${c.kind === 'task' ? '🔁' : '💊'} ${esc(c.text)} · ${c.days.map((d) => WD[d]).join(' ')}</div><button class="btn link small" data-act="care-edit" data-id="${c.id}">Edit</button></div>`).join('')}</details>` : ''}
    </section>`;
  };
  const late = careToday().filter((x) => x.st.late && x.c.who !== S.me);
  return `
    ${late.length ? `<p class="warn">${NAMES[OTHER[S.me]]} hasn’t ticked ${late.length} item${late.length > 1 ? 's' : ''} — maybe give ${HIM[OTHER[S.me]]} a call 📞</p>` : ''}
    ${sec('laya')}${sec('abhi')}
    <button class="btn primary wide" data-act="care-add">+ Add medicine or repeating task</button>
    <p class="muted small center pad">No reminders or nudges — if something isn’t ticked 10 minutes after its time, it turns red on both phones.</p>`;
}
function careSheet(id) {
  const c = id ? rec(id) : { who: 'laya', kind: 'med', text: '', time: '', days: [0, 1, 2, 3, 4, 5, 6] };
  const days = c.days && c.days.length ? c.days : [0, 1, 2, 3, 4, 5, 6];
  openSheet(id ? 'Edit item' : 'New item', `<form class="stack" data-form="care" data-id="${id || ''}">
    <div class="seg small">${['laya', 'abhi'].map((w) => `<label><input type="radio" name="who" value="${w}" ${c.who === w ? 'checked' : ''}><span>For ${NAMES[w]}</span></label>`).join('')}</div>
    <div class="seg small">${[['med', '💊 Medicine'], ['task', '🔁 Task']].map(([k, l]) => `<label><input type="radio" name="kind" value="${k}" ${c.kind === k ? 'checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <label class="field"><span class="lbl">What</span><input class="input" name="text" value="${esc(c.text)}" placeholder="e.g. Iron tablet after dinner / Take out the trash" required></label>
    <label class="field"><span class="lbl">Time (optional — turns red if not ticked)</span><input class="input" type="time" name="time" value="${esc(c.time || '')}"></label>
    <div class="field"><span class="lbl">Repeat on</span><div class="wdays">${WD.map((d, i) => `<label><input type="checkbox" name="d${i}" ${days.includes(i) ? 'checked' : ''}><span>${d[0]}${d[1]}</span></label>`).join('')}</div></div>
    <button class="btn primary wide">Save</button>
    ${id ? '<button type="button" class="btn link danger" data-act="care-del" data-id="' + id + '">Delete</button>' : ''}
  </form>`);
}

/* ---------------- sheets & overlay */
function openSheet(title, body) {
  $sheet.innerHTML = `<div class="backdrop" data-act="close"></div><div class="panel" role="dialog" aria-modal="true">
    <div class="grabber"></div><header><button class="btn link" data-act="close">Close</button><h3>${esc(title)}</h3><span style="width:56px"></span></header>
    <div class="panel-body">${body}</div></div>`;
  $sheet.classList.add('open'); document.body.classList.add('noscroll');
  S.sheetFor = null;
}
function closeSheet() { $sheet.classList.remove('open'); $sheet.innerHTML = ''; document.body.classList.remove('noscroll'); S.sheetFor = null; if (S.pending) render(); }
function refreshSheet() { if (S.sheetFor) { const [k, v] = S.sheetFor; const y = $sheet.querySelector('.panel')?.scrollTop || 0; if (k === 'subj') subjSheet(v); S.sheetFor = [k, v]; const p = $sheet.querySelector('.panel'); if (p) { p.style.animation = 'none'; p.scrollTop = y; const b = $sheet.querySelector('.backdrop'); if (b) b.style.animation = 'none'; } } }
function formSheet(title, fields, onSubmit) {
  openSheet(title, `<form class="stack" data-form="generic">${fields.map((f) => `<label class="field"><span class="lbl">${esc(f.label)}</span>${f.type === 'select'
    ? `<select class="input" name="${f.name}">${f.options.map(([v, l]) => `<option value="${esc(v)}" ${String(f.value) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`
    : `<input class="input" name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" placeholder="${esc(f.placeholder || '')}" ${f.type === 'number' ? 'inputmode="decimal"' : ''}>`}${f.hint ? `<span class="hint">${esc(f.hint)}</span>` : ''}</label>`).join('')}
    <button class="btn primary wide">Save</button></form>`);
  S.formHandler = onSubmit;
}
function showOverlay(html, ms = 0) {
  $over.innerHTML = `<div class="ov-card">${html}<button class="btn primary wide" data-act="ov-close">Yay!</button></div>`;
  $over.classList.add('show');
  if (ms) setTimeout(() => $over.classList.remove('show'), ms);
}
function showHug(from) {
  $over.innerHTML = `<div class="hearts">${'💗'.repeat(1)}</div><div class="ov-card small-card"><div class="logo">💭</div><h2 class="serif">${NAMES[from]} is thinking of you</h2><button class="btn primary wide" data-act="ov-close">💗</button></div>`;
  $over.classList.add('show');
  try { navigator.vibrate && navigator.vibrate([60, 40, 60]); } catch { /* */ }
}
function checkCelebrate() {
  const goals = settings().goals; const d = today();
  for (const who of ['laya', 'abhi']) {
    const m = minsOn(who, d, false); const key = `zs_cel_${S.me}_${who}_${d}`;
    if (m >= goals[who] && !localStorage.getItem(key)) {
      localStorage.setItem(key, '1');
      if (who === S.me) {
        showOverlay(`<div class="confetti">🎉✨🎊</div><h2 class="serif">Wow, you did it!</h2><p>${fmtMins(m)} of study today.</p><p class="big-love">${NAMES[OTHER[who]]} is proud of you 💛</p>`);
      } else {
        showOverlay(`<div class="confetti">🎉</div><h2 class="serif">${NAMES[who]} did it!</h2><p>${HE[who][0].toUpperCase() + HE[who].slice(1)} studied ${fmtMins(m)} today and hit ${HIM[who] === 'him' ? 'his' : 'her'} goal.</p><p class="big-love">Tell ${HIM[who]} you’re proud 💛</p>`);
      }
    }
  }
}

/* ---------------- live ticking (no full re-render) */
function tick() {
  const now = Date.now();
  document.querySelectorAll('[data-since]').forEach((el) => { el.textContent = fmtMins((now - +el.dataset.since) / 60000); });
  document.querySelectorAll('[data-elapsed]').forEach((el) => { el.textContent = fmtMins((now - +el.dataset.elapsed) / 60000); });
  document.querySelectorAll('[data-timer]').forEach((el) => {
    const left = Math.max(0, +el.dataset.timer - now);
    if (el.dataset.long) { const s = Math.ceil(left / 1000); el.textContent = `${Math.floor(s / 60)}:${pad(s % 60)}`; el.classList.toggle('over', !left); }
    else { el.textContent = String(Math.ceil(left / 1000)); if (!left && !el.dataset.fired) { el.dataset.fired = '1'; render(); } }
  });
  document.querySelectorAll('[data-countdown]').forEach((el) => {
    const left = +el.dataset.countdown - now; if (left <= 0) return;
    const d = Math.floor(left / 86400000);
    if (d < 2) { const h = Math.floor(left / 3600000); const m = Math.floor((left % 3600000) / 60000); el.textContent = `${h}h ${m}m`; }
  });
  if (S.inSession) autoSpeak();
}

/* ---------------- actions */
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]'); if (!el) return;
  const act = el.dataset.act; const v = el.dataset.v; const id = el.dataset.id;
  if (el.tagName === 'INPUT') return; // handled on change
  const A = {
    me: () => { localStorage.setItem('zs_me', v); S.me = v; S.studyWho = v; render(); },
    tab: () => { if (v === 'study' && S.tab === 'study' && NOTES.deep()) NOTES.act('home'); S.tab = v; S.inSession = false; window.scrollTo(0, 0); render(); },
    nt: () => NOTES.act(v, id),
    pl: () => PLANS.act(v, id),
    close: closeSheet,
    'ov-close': () => $over.classList.remove('show'),
    settings: settingsSheet,
    say: () => speak(v),
    hug: () => {
      const h = rec('hugs')[S.me] || {};
      const n = h.day === today() ? (h.today || 0) + 1 : 1;
      save('hugs', { [S.me]: { last: Date.now(), day: today(), today: n, total: (h.total || 0) + 1 } });
      el.classList.add('pop'); toast(`Sent to ${NAMES[OTHER[S.me]]} 💭`);
    },
    'meet-edit': () => { const st = settings(); formSheet('Next meet', [
      { name: 'meetDate', label: 'Date', type: 'date', value: st.meetDate }, { name: 'meetTime', label: 'Time (optional)', type: 'time', value: st.meetTime },
      { name: 'meetNote', label: 'Note', value: st.meetNote, placeholder: 'e.g. Manali trip! / Bengaluru weekend' }], (f) => save('settings', f)); },
    plan: () => { save('german', { days: { [today()]: { plan: +v, skip: false } } }); },
    skip: () => {
      const d = german().days[today()] || {};
      if (d.done) return toast('You already learned today 🙂');
      if (!d.skip && skipsThisWeek() >= 2) return toast('Already 2 rest days this week — even 15 minutes keeps the streak!');
      save('german', { days: { [today()]: { skip: !d.skip } } });
    },
    start: () => startSession(),
    revisit: () => startSession(todaysUnits()),
    restart: () => { if (!confirm('End the current session for both of you and start a fresh one?')) return; startSession(); },
    redo: () => { closeSheet(); startSession([+v]); },
    join: () => { S.inSession = true; startPresence(); window.scrollTo(0, 0); render(); },
    leave: () => { S.inSession = false; stopPresence(); render(); },
    unit: () => { const u = UNITS.find((x) => x.id === +v); if (u.stage > german().stage) return toast(`Unlocks after the Stage ${u.stage - 1} milestone`); unitSheet(+v); },
    's-next': () => sessionNext(+el.dataset.i, +el.dataset.si),
    's-back': () => sessionBack(+el.dataset.i, +el.dataset.si),
    's-reveal': () => { const s = session(); if (s && s.i === +el.dataset.i && s.si === +el.dataset.si) save('session', { reveal: true }); },
    's-grade': () => grade(el.dataset.ok === '1', +el.dataset.i, +el.dataset.si),
    's-close': () => { save('session', { active: false }); S.inSession = false; stopPresence(); S.tab = 'german'; render(); },
    slip: () => { const s = session(); if (s) save('session', { slips: { [el.dataset.w]: ((s.slips || {})[el.dataset.w] || 0) + 1 } }); },
    'study-who': () => { S.studyWho = v; if (NOTES.deep()) NOTES.act('home'); render(); },
    checkin: checkinSheet,
    checkout,
    goal: () => formSheet('Daily study goal', [{ name: 'h', label: 'Hours per day', type: 'number', value: settings().goals[S.me] / 60, hint: 'When you reach it, you get a little celebration 🎉' }],
      (f) => { const m = Math.round(parseFloat(f.h) * 60); if (m > 0) save('settings', { goals: { [S.me]: m } }); }),
    'log-del': () => { if (confirm('Remove this study session?')) save(el.dataset.mid, { entries: { [el.dataset.eid]: { del: true } } }); },
    exam: () => { const st = settings(); formSheet('NEET PG date', [
      { name: 'examDate', label: 'Exam date', type: 'date', value: st.examDate, hint: 'NEET PG 2027 date isn’t announced yet — update it when NBEMS announces.' },
      { name: 'revBuffer', label: 'Days kept for revision before the exam', type: 'number', value: st.revBuffer },
      { name: 'gaps', label: 'Revision gaps R1, R2, R3 (days after finishing)', value: st.revGaps.join(', ') }],
      (f) => { const gaps = String(f.gaps).split(/[ ,]+/).map(Number).filter((n) => n > 0).slice(0, 3); save('settings', { examDate: f.examDate || EXAM_DEFAULT, revBuffer: Math.max(0, +f.revBuffer || 0), revGaps: gaps.length === 3 ? gaps : st.revGaps }); }); },
    subj: () => { subjSheet(v); S.sheetFor = ['subj', v]; },
    'topic-del': () => { const s = subjState(id); const topics = s.topics.filter((_, i) => i !== +el.dataset.i); save('neet', { subjects: { [id]: { topics } } }); },
    move: () => {
      const ids = orderedSubjects().map((s) => s.id); const i = ids.indexOf(id); const j = i + +v;
      if (j < 0 || j >= ids.length) return; [ids[i], ids[j]] = [ids[j], ids[i]]; save('neet', { order: ids });
    },
    complete: () => { const s = subjState(id); save('neet', { subjects: { [id]: { completed: s.completed ? '' : today() } } }); },
    'leet-target': () => formSheet('LeetCode target', [{ name: 't', label: 'Problems to solve', type: 'number', value: (rec('leet').target || 300) }], (f) => save('leet', { target: Math.max(1, +f.t || 300) })),
    lc: () => { const l = rec('leet'); const k = el.dataset.k; const n = +v; const cur = l[k] || 0; if (cur + n < 0) return;
      save('leet', { [k]: cur + n, days: { [today()]: Math.max(0, ((l.days || {})[today()] || 0) + n) } }); },
    'sch-add': () => schSheet(null),
    'sch-edit': () => schSheet(id),
    'sch-del': () => { save(id, { del: true }); closeSheet(); },
    'todo-del': () => save(id, { del: true }),
    'todo-clear': () => items('todo-').filter((t) => t.who === S.me && t.done).forEach((t) => save(t.id, { del: true })),
    'care-add': () => careSheet(null),
    'care-edit': () => careSheet(id),
    'care-del': () => { if (confirm('Delete this item?')) { save(id, { del: true }); closeSheet(); } },
    'care-tick': () => { const c = rec(id); const on = c.ticks && c.ticks[today()]; save(id, { ticks: { [today()]: on ? null : { at: Date.now(), by: S.me } } }); },
  };
  if (A[act]) { e.preventDefault(); A[act](); }
});
document.addEventListener('change', (e) => {
  const el = e.target; const act = el.dataset.act; if (!act) return;
  const id = el.dataset.id;
  if (act === 'topic') {
    const s = subjState(id); const topics = s.topics.map((t, i) => (i === +el.dataset.i ? { ...t, d: el.checked ? today() : '' } : t));
    const fields = { topics };
    if (!s.started && el.checked) fields.started = today();
    if (topics.every((t) => t.d) && !s.completed) { fields.completed = today(); setTimeout(() => showOverlay(`<div class="confetti">🏆</div><h2 class="serif">${esc(s.name)} complete!</h2><p>${fmtMins(subjMins(id))} of study · ${topics.length} topics.</p><p class="big-love">Laya is proud of you 💛</p><p class="small muted">Revision R1 is scheduled in ${settings().revGaps[0]} days.</p>`), 300); }
    save('neet', { subjects: { [id]: fields } });
  } else if (act === 'rev') {
    save('neet', { subjects: { [id]: { revs: { [el.dataset.k]: el.checked ? today() : '' } } } });
  } else if (act === 'target') {
    save('neet', { subjects: { [id]: { target: el.value || '' } } });
  } else if (act === 'todo') {
    save(id, { done: el.checked ? Date.now() : null });
  }
});
document.addEventListener('submit', (e) => {
  const f = e.target; const kind = f.dataset.form; if (!kind) return;
  e.preventDefault();
  const data = Object.fromEntries(new FormData(f).entries());
  if (kind === 'generic') { S.formHandler && S.formHandler(data); closeSheet(); return; }
  if (kind === 'todo-add') { const t = (data.t || '').trim(); if (!t) return; save(`todo-${newId()}`, { who: S.me, text: t, done: null, created: Date.now() }); f.reset(); f.querySelector('input').focus(); return; }
  if (kind === 'topic-add') { const t = (data.t || '').trim(); if (!t) return; const s = subjState(f.dataset.id); save('neet', { subjects: { [f.dataset.id]: { topics: [...s.topics, { n: t, d: '' }], completed: '' } } }); return; }
  if (kind === 'care') {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((i) => data[`d${i}`]);
    const fields = { who: data.who, kind: data.kind, text: (data.text || '').trim(), time: data.time || '', days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] };
    if (!fields.text) return;
    save(f.dataset.id || `care-${newId()}`, f.dataset.id ? fields : { ...fields, created: Date.now(), from: today() });
    closeSheet(); return;
  }
  if (kind === 'sch') {
    const days = [0, 1, 2, 3, 4, 5, 6].filter((i) => data[`d${i}`]);
    const fields = { who: S.me, text: (data.text || '').trim(), start: data.start || '', end: data.end || '', days: days.length ? days : [0, 1, 2, 3, 4, 5, 6] };
    if (!fields.text) return;
    save(f.dataset.id || `sch-${newId()}`, fields); closeSheet(); return;
  }
  if (kind === 'checkin') {
    const subject = data.subject || ''; const label = subject === 'other' ? (data.label || '').trim() || 'Study' : '';
    save('live', { [S.me]: { on: true, since: Date.now(), subject: subject === 'other' ? '' : subject, label } });
    closeSheet(); toast('Checked in — focus mode 💪'); return;
  }
  if (kind === 'checkout') { finishCheckout(Math.max(0, Math.round(+data.mins || 0))); closeSheet(); }
});

function checkinSheet() {
  const opts = S.me === 'abhi'
    ? [...orderedSubjects().map((s) => [s.id, `${s.completed ? '✓ ' : ''}${s.name}`]), ...ABHI_EXTRA]
    : LAYA_TOPICS.map((t) => [t, t]);
  const L = live(S.me);
  const focus = S.me === 'abhi' ? (orderedSubjects().find((s) => !s.completed) || {}).id : 'LeetCode';
  const pre = L.subject || focus;
  openSheet('Check in', `<form class="stack" data-form="checkin">
    <label class="field"><span class="lbl">What are you studying?</span><select class="input" name="subject">${opts.map(([v, l]) => `<option value="${esc(v)}" ${v === pre ? 'selected' : ''}>${esc(l)}</option>`).join('')}<option value="other">Something else…</option></select></label>
    <label class="field"><span class="lbl">If something else</span><input class="input" name="label" placeholder="e.g. Marrow test 12"></label>
    <button class="btn primary wide big">Check in</button></form>`);
}
function checkout() {
  const L = live(S.me); if (!L.on) return;
  const mins = Math.round((Date.now() - L.since) / 60000);
  if (mins > 300) {
    openSheet('Check out', `<form class="stack" data-form="checkout"><p>You were checked in for ${fmtMins(mins)}. Forgot to check out? Fix the minutes:</p>
      <label class="field"><span class="lbl">Minutes actually studied</span><input class="input" type="number" inputmode="numeric" name="mins" value="${mins}"></label>
      <button class="btn primary wide">Save</button></form>`);
    return;
  }
  finishCheckout(mins);
}
function finishCheckout(mins) {
  const L = live(S.me); const end = Date.now(); const date = dstr(new Date(L.since));
  if (mins >= 1) {
    const e = { who: S.me, date, start: L.since, end, mins, subject: L.subject || '', label: L.label || '' };
    save(monthId(date), { entries: { [newId()]: e } });
    if (S.me === 'abhi' && SUBJECTS.some((s) => s.id === L.subject) && !subjState(L.subject).started) save('neet', { subjects: { [L.subject]: { started: date } } });
  }
  save('live', { [S.me]: { on: false } });
  toast(mins >= 1 ? `Checked out · ${fmtMins(mins)} 👏` : 'Checked out');
}
function schSheet(id) {
  const x = id ? rec(id) : { text: '', start: '', end: '', days: [1, 2, 3, 4, 5, 6, 0] };
  openSheet(id ? 'Edit block' : 'New schedule block', `<form class="stack" data-form="sch" data-id="${id || ''}">
    <label class="field"><span class="lbl">What</span><input class="input" name="text" value="${esc(x.text)}" placeholder="${S.me === 'abhi' ? 'e.g. Pathology videos' : 'e.g. 2 LeetCode mediums'}" required></label>
    <div class="row gap"><label class="field grow"><span class="lbl">From</span><input class="input" type="time" name="start" value="${esc(x.start)}"></label><label class="field grow"><span class="lbl">To</span><input class="input" type="time" name="end" value="${esc(x.end)}"></label></div>
    <div class="field"><span class="lbl">Days</span><div class="wdays">${WD.map((d, i) => `<label><input type="checkbox" name="d${i}" ${(x.days || []).includes(i) ? 'checked' : ''}><span>${d.slice(0, 2)}</span></label>`).join('')}</div></div>
    <button class="btn primary wide">Save</button>
    ${id ? `<button type="button" class="btn link danger" data-act="sch-del" data-id="${id}">Delete</button>` : ''}
  </form>`);
}
function settingsSheet() {
  const st = settings();
  formSheet('Settings', [
    { name: 'me', label: 'This phone belongs to', type: 'select', value: S.me, options: [['laya', 'Laya'], ['abhi', 'Abhi']] },
    { name: 'germanMinutes', label: 'Usual German session', type: 'select', value: st.germanMinutes, options: PLAN_CHOICES.map((m) => [m, fmtMins(m)]) },
    { name: 'phone_laya', label: 'Laya’s phone number (for the call button)', type: 'tel', value: st.phones.laya || '', placeholder: '+91…' },
    { name: 'phone_abhi', label: 'Abhi’s phone number', type: 'tel', value: st.phones.abhi || '', placeholder: '+91…' },
  ], (f) => {
    if (f.me !== S.me) { localStorage.setItem('zs_me', f.me); S.me = f.me; S.studyWho = f.me; }
    save('settings', { germanMinutes: +f.germanMinutes, phones: { laya: f.phone_laya.trim(), abhi: f.phone_abhi.trim() } });
    render();
  });
}

boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('../sw.js').catch(() => {});
