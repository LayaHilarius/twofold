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
  // Flexible: the plan is a queue of "plan days", not fixed dates. Skipped or unfinished tasks
  // simply stay first in line; finish a day early and you can pull the next one in.
  const { S, rec, save, esc, today, toast } = ctx;
  const P = { more: false, sunday: false, months: false, moreOn: null };
  const isContest = (text) => /^LeetCode weekly contest/.test(text);
  const DAYS = PLAN.map((day) => ({ d: day.d, w: day.w, t: day.t.filter(([, text]) => !isContest(text)).map(([s, text, link]) => ({ d: day.d, s, text, link, k: key(day.d, s) })) }))
    .filter((day) => day.t.length);
  const ALL = DAYS.flatMap((day) => day.t);
  const done = () => ({ ...((rec('plan').laya || {}).done || {}) });
  const isDone = (t, D) => !!D[t.k];
  const curIdx = (D) => { const i = DAYS.findIndex((day) => day.t.some((t) => !isDone(t, D))); return i < 0 ? DAYS.length : i; };
  const isSun = (d) => new Date(d + 'T12:00').getDay() === 0;
  const addD = (d, n) => { const x = new Date(d + 'T12:00'); x.setDate(x.getDate() + n); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  // calendar date when the remaining plan days end, resting on Sundays
  function finishOn(remaining) { let d = today(); let n = remaining; if (!n) return d; while (n > 0) { if (!isSun(d)) n--; if (n > 0) d = addD(d, 1); } return d; }

  function row(t, D, mine, tag) {
    const ok = isDone(t, D);
    return `<div class="pl-row ${ok ? 'ok' : ''}">
      <button class="tickbox" ${mine ? `data-act="pl" data-v="tick" data-id="${t.k}"` : 'disabled'} aria-label="Done">${ok ? '✓' : ''}</button>
      <div class="grow"><div class="small muted">${SLOT[t.s][0]} ${SLOT[t.s][1]}${tag ? ` · <b>${tag}</b>` : ''}</div>
        <div class="pl-text">${esc(t.text)}</div>
        ${t.link ? `<a class="btn link small pl-link" href="${esc(t.link)}" target="_blank" rel="noopener">Open ↗</a>` : ''}</div>
    </div>`;
  }

  function todayCard(mine) {
    const t0 = today(); const D = done(); const i = curIdx(D);
    if (P.moreOn !== t0) { P.more = false; P.sunday = false; P.moreOn = t0; }
    const head = (title, pill) => `<div class="row between"><div><div class="kicker">Today · ${wday(t0)} ${fmt(t0)}</div><h2 class="h2">${esc(title)}</h2></div>${pill ? `<span class="pill">${pill}</span>` : ''}</div>`;
    const contest = isSun(t0) && t0 >= '2027-03-07' && t0 <= '2027-08-29'
      ? `<p class="small muted">Optional: LeetCode weekly contest, 8:00–9:30 AM. <a class="btn link small" href="https://leetcode.com/contest/" target="_blank" rel="noopener">Open ↗</a></p>` : '';
    if (i >= DAYS.length) return `<section class="card">${head('The whole plan is done 🎉')}<p class="okc">Time to apply!</p></section>`;
    if (isSun(t0) && !P.sunday) return `<section class="card">${head('Sunday: rest 🌿')}${contest}
      ${mine ? '<button class="btn link small" data-act="pl" data-v="sunday">Feeling productive? Show the next tasks</button>' : ''}</section>`;
    const finishedToday = DAYS.some((day) => day.t.every((t) => isDone(t, D)) && day.t.some((t) => D[t.k] === t0));
    if (finishedToday && !P.more) return `<section class="card">${head('Done for today 🎉')}
      <p class="small muted">Rest, or keep going if you have energy.</p>
      ${mine ? '<button class="btn primary wide" data-act="pl" data-v="more">I’m productive: show the next day</button>' : ''}</section>`;
    const cur = DAYS[i];
    const partial = cur.t.some((t) => D[t.k] && D[t.k] < t0); // started on an earlier day, not finished
    let list = cur.t.filter((t) => !isDone(t, D) || D[t.k] === t0).map((t) => row(t, D, mine, partial && !isDone(t, D) ? 'left from before' : ''));
    // leftovers from an earlier day come first, then the next plan day
    if (partial && DAYS[i + 1]) list = list.concat(DAYS[i + 1].t.map((t) => row(t, D, mine)));
    const all = cur.t.length; const n = cur.t.filter((t) => isDone(t, D)).length;
    return `<section class="card">${head(cur.w || 'Today’s tasks', `${n}/${all}`)}
      <p class="small muted">Plan day ${i + 1} of ${DAYS.length}. Anything you don’t finish just moves to the next day.</p>
      ${list.join('')}${contest}</section>`;
  }

  function progressCard() {
    const t0 = today(); const D = done();
    const total = ALL.length; const n = ALL.filter((t) => isDone(t, D)).length;
    const pct = Math.round((n / total) * 100);
    const i = curIdx(D); const remaining = DAYS.length - i;
    const planned = DAYS.filter((day) => day.d <= t0).length; // where the original dates would put you
    const diff = i - planned; // + = ahead, - = behind (in plan days)
    const end = finishOn(remaining);
    const slots = ['m', 'o', 'n'].map((s) => { const l = ALL.filter((t) => t.s === s); const d = l.filter((t) => isDone(t, D)).length; return { s, d, l: l.length }; });
    const months = Object.keys(MONTHS).map((m) => {
      const l = ALL.filter((t) => t.d.startsWith(m)); const d = l.filter((t) => isDone(t, D)).length;
      return { m, d, l: l.length, now: (DAYS[i] || DAYS[DAYS.length - 1]).d.startsWith(m) };
    });
    const bar = (d, l) => `<span class="bar thin"><i style="width:${l ? Math.round((d / l) * 100) : 0}%"></i></span>`;
    return `<section class="card">
      <div class="row between"><h2 class="h2">8-month plan</h2><span class="pill">Day ${Math.min(i + 1, DAYS.length)} of ${DAYS.length}</span></div>
      <div class="ring-row">
        <div class="ring" style="--p:${pct}"><b>${pct}%</b><span>done</span></div>
        <div class="grow small">
          <div><b>${n}</b> of ${total} tasks done</div>
          <div>${diff > 0 ? `<span class="okc">${diff} day${diff > 1 ? 's' : ''} ahead ✓</span>` : diff < 0 ? `<span class="muted">${-diff} day${diff < -1 ? 's' : ''} behind the first dates. That’s fine.</span>` : '<span class="okc">On the first dates ✓</span>'}</div>
          <div class="muted">At this pace you finish on <b>${fmt(end)} ${end.slice(0, 4)}</b></div>
        </div>
      </div>
      <div class="pl-slots">${slots.map((x) => `<div><div class="small"><b>${SLOT[x.s][0]} ${SLOT[x.s][1]}</b> <span class="muted">${x.d}/${x.l}</span></div>${bar(x.d, x.l)}</div>`).join('')}</div>
      <button class="btn link small" data-act="pl" data-v="months">${P.months ? '▾' : '▸'} Month by month</button>
      ${P.months ? `<div class="pl-months">${months.map((x) => `<div class="pl-month ${x.now ? 'now' : ''}">
        <div class="row between small"><b>${MNAME[+x.m.slice(5) - 1]} ${x.m.slice(0, 4)}</b><span class="muted">${x.d}/${x.l}${x.d === x.l ? ' ✓' : ''}</span></div>
        <div class="small muted">${esc(MONTHS[x.m])}</div>${bar(x.d, x.l)}</div>`).join('')}</div>` : ''}
    </section>`;
  }

  function act(v, id) {
    if (v === 'more') { P.more = true; ctx.render(); return; }
    if (v === 'sunday') { P.sunday = true; ctx.render(); return; }
    if (v === 'months') { P.months = !P.months; ctx.render(); return; }
    if (v === 'tick') {
      if (S.me !== 'laya') return;
      const was = !!done()[id];
      save('plan', { laya: { done: { [id]: was ? null : today() } } });
      if (!was) {
        const D = { ...done(), [id]: today() }; const day = DAYS.find((x) => x.t.some((t) => t.k === id));
        if (day && day.t.every((t) => D[t.k])) { P.more = false; toast('Day done 🎉'); }
      }
    }
  }
  return { todayCard, progressCard, act };
}
