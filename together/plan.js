// Laya's 8-month SDE plan inside Study: today's tasks to tick, and how much of the plan is done.
// The tasks live in plan-laya.js (generated from the plan sheet). Only ticks go to Firebase:
// record "plan" → { laya: { done: { d20261216n: '2026-12-16' } } }
import { PLAN } from './plan-laya.js';

const SLOT = { m: ['🌅', 'Morning · DSA'], o: ['💼', 'Office'], n: ['🌙', 'Night'] };
const MONTHS = {
  '2026-12': 'System design videos + DSA basics', '2027-01': 'HTML + CSS, DSA basics', '2027-02': 'JavaScript', '2027-03': 'JS internals + TypeScript',
  '2027-04': 'React', '2027-05': 'Machine coding, testing, Node, SQL', '2027-06': 'Next.js + capstone', '2027-07': 'Performance + frontend system design',
  '2027-08': 'Company practice, resume, mocks',
};
const MNAME = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const key = (d, s) => 'd' + d.replace(/-/g, '') + s;
const fmt = (d) => { const [y, m, dd] = d.split('-'); return `${+dd} ${MNAME[+m - 1]}`; };
const wday = (d) => ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][new Date(d + 'T12:00').getDay()];

export function createPlan(ctx) {
  const { S, rec, save, esc, today, toast } = ctx;
  const P = { catchup: false, months: false };
  const ALL = PLAN.flatMap((day) => day.t.map(([s, text, link]) => ({ d: day.d, s, text, link, k: key(day.d, s), w: day.w })));
  const done = () => ({ ...((rec('plan').laya || {}).done || {}) });
  const isDone = (t, D) => !!D[t.k];

  function row(t, D, mine, showDate) {
    const ok = isDone(t, D);
    return `<div class="pl-row ${ok ? 'ok' : ''}">
      <button class="tickbox" ${mine ? `data-act="pl" data-v="tick" data-id="${t.k}"` : 'disabled'} aria-label="Done">${ok ? '✓' : ''}</button>
      <div class="grow"><div class="small muted">${SLOT[t.s][0]} ${SLOT[t.s][1]}${showDate ? ` · ${wday(t.d)} ${fmt(t.d)}` : ''}</div>
        <div class="pl-text">${esc(t.text)}</div>
        ${t.link ? `<a class="btn link small pl-link" href="${esc(t.link)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</div>
    </div>`;
  }

  function todayCard(mine) {
    const t0 = today(); const D = done();
    const first = PLAN[0].d; const last = PLAN[PLAN.length - 1].d;
    const day = PLAN.find((x) => x.d === t0);
    const list = ALL.filter((t) => t.d === t0);
    const missed = ALL.filter((t) => t.d < t0 && !isDone(t, D));
    let body;
    if (t0 < first) body = `<p class="muted small">The plan starts on ${fmt(first)}.</p>`;
    else if (t0 > last) body = `<p class="okc">The 8-month plan is over. Time to apply! 🎉</p>`;
    else if (!list.length) body = `<p class="muted">Rest day 🌿 Nothing planned today.</p>`;
    else body = list.map((t) => row(t, D, mine)).join('');
    const doneToday = list.filter((t) => isDone(t, D)).length;
    return `<section class="card">
      <div class="row between"><div><div class="kicker">Today · ${wday(t0)} ${fmt(t0)}</div><h2 class="h2">${esc(day && day.w ? day.w : 'Today’s tasks')}</h2></div>
        ${list.length ? `<span class="pill">${doneToday}/${list.length}</span>` : ''}</div>
      ${body}
      ${missed.length ? `<button class="btn link small" data-act="pl" data-v="catchup">${P.catchup ? '▾' : '▸'} ${missed.length} earlier task${missed.length > 1 ? 's' : ''} not ticked</button>
        ${P.catchup ? missed.slice(-12).reverse().map((t) => row(t, D, mine, true)).join('') : ''}` : ''}
    </section>`;
  }

  function progressCard() {
    const t0 = today(); const D = done();
    const total = ALL.length; const n = ALL.filter((t) => isDone(t, D)).length;
    const due = ALL.filter((t) => t.d <= t0).length;
    const pct = Math.round((n / total) * 100); const duePct = Math.round((due / total) * 100);
    const behind = ALL.filter((t) => t.d <= t0 && !isDone(t, D)).length;
    const dayNo = PLAN.filter((x) => x.d <= t0).length;
    const slots = ['m', 'o', 'n'].map((s) => { const l = ALL.filter((t) => t.s === s); const d = l.filter((t) => isDone(t, D)).length; return { s, d, l: l.length }; });
    const months = Object.keys(MONTHS).map((m) => {
      const l = ALL.filter((t) => t.d.startsWith(m)); const d = l.filter((t) => isDone(t, D)).length;
      return { m, d, l: l.length, now: t0.startsWith(m), past: t0.slice(0, 7) > m };
    });
    const bar = (d, l) => `<span class="bar thin"><i style="width:${l ? Math.round((d / l) * 100) : 0}%"></i></span>`;
    return `<section class="card">
      <div class="row between"><h2 class="h2">8-month plan</h2><span class="pill">Day ${Math.max(1, dayNo)} of ${PLAN.length}</span></div>
      <div class="ring-row">
        <div class="ring" style="--p:${pct}"><b>${pct}%</b><span>done</span></div>
        <div class="grow small">
          <div><b>${n}</b> of ${total} tasks done</div>
          <div class="muted">Planned by today: ${due} (${duePct}%)</div>
          <div>${behind ? `<b class="warnc">${behind} to catch up</b>` : '<span class="okc">On track ✓</span>'}</div>
          <div class="muted">16 Dec 2026 → 31 Aug 2027</div>
        </div>
      </div>
      <div class="pl-slots">${slots.map((x) => `<div><div class="small"><b>${SLOT[x.s][0]} ${SLOT[x.s][1]}</b> <span class="muted">${x.d}/${x.l}</span></div>${bar(x.d, x.l)}</div>`).join('')}</div>
      <button class="btn link small" data-act="pl" data-v="months">${P.months ? '▾' : '▸'} Month by month</button>
      ${P.months ? `<div class="pl-months">${months.map((x) => `<div class="pl-month ${x.now ? 'now' : ''}">
        <div class="row between small"><b>${MNAME[+x.m.slice(5) - 1]} ${x.m.slice(0, 4)}</b><span class="muted">${x.d}/${x.l}${x.past && x.d === x.l ? ' ✓' : ''}</span></div>
        <div class="small muted">${esc(MONTHS[x.m])}</div>${bar(x.d, x.l)}</div>`).join('')}</div>` : ''}
    </section>`;
  }

  function act(v, id) {
    if (v === 'catchup') { P.catchup = !P.catchup; ctx.render(); return; }
    if (v === 'months') { P.months = !P.months; ctx.render(); return; }
    if (v === 'tick') {
      if (S.me !== 'laya') return;
      const was = !!done()[id];
      save('plan', { laya: { done: { [id]: was ? null : today() } } });
      if (!was) {
        const t0 = today(); const D = { ...done(), [id]: today() };
        const list = ALL.filter((t) => t.d === t0);
        if (list.length && list.every((t) => D[t.k])) toast('All of today’s tasks done 🎉');
      }
    }
  }
  return { todayCard, progressCard, act };
}
