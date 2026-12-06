// Turns a travel agent's itinerary text ("Day 01 | 14 January – Arrival… • … • …")
// into day objects: { title, stay, plan[], places[], headsup }.
// Pure functions, no DOM.

const MONTHS = 'jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec';
const DATE_PREFIX = new RegExp(`^(\\w+day,?\\s+)?\\d{1,2}(st|nd|rd|th)?\\s+(${MONTHS})[a-z]*\\.?(\\s+'?\\d{2,4})?\\s*[-–—|:,]?\\s*`, 'i');
const BOILERPLATE = /(an award-winning|regd\.? office|email:|e-mail:|\bph:|phone:|www\.|approved & recognised|terms and conditions|inclusions?:|exclusions?:|package price)/i;
const WARN = /^(important|note|nb|please note)\s*:|not guaranteed|4x4|will require|road (is )?(closed|block)|heavy snow/i;

export function parseItinerary(text) {
  const t = String(text || '').replace(/\r/g, '');
  const re = /Day\s*0?(\d{1,2})\s*[|:–—-]\s*/gi;
  const marks = [];
  let m;
  while ((m = re.exec(t))) marks.push({ i: m.index, end: re.lastIndex, n: Number(m[1]) });
  return marks.map((mk, k) => parseDay(t.slice(mk.end, k + 1 < marks.length ? marks[k + 1].i : t.length)));
}

function squash(s) { return s.replace(/\s+/g, ' ').trim(); }

function parseDay(body) {
  // Drop letterhead/contact text (it often sits in the middle of a day), keep the bullets around it
  const parts = body.split(/[•▪●◦]|\n\s*[-*]\s+/).map((p) => { const c = p.search(BOILERPLATE); return c >= 0 ? p.slice(0, c) : p; });
  let title = squash(parts.shift() || '').replace(DATE_PREFIX, '').replace(/^[-–—|:\s]+/, '');
  if (title.length > 90) title = `${title.slice(0, 87)}…`;
  const plan = [];
  const warn = [];
  for (const raw of parts) {
    const b = squash(raw);
    if (!b) continue;
    const sentences = b.split(/(?<=[.!])\s+(?=[A-Z(])/);
    const keep = [];
    for (const s of sentences) (WARN.test(s) ? warn : keep).push(s.replace(/^(important|note)\s*:\s*/i, ''));
    if (keep.length) plan.push(keep.join(' '));
  }
  // Text after the last bullet that's a warning (e.g. "Important: …") can sit in the title chunk too
  const stay = findStay(plan);
  return { title: title || 'Day', stay, plan, places: findPlaces(plan), headsup: warn.join(' ') };
}

function findStay(plan) {
  const all = plan.join(' ');
  let m = all.match(/[Oo]vernight stay (?:at|in)\s+(?:the\s+)?(?:[Hh]otel\s+(?:in|at)\s+)?([A-Z][\w'’]+(?:\s+[A-Z][\w'’]+)*)/);
  if (m) return m[1];
  if (/overnight (journey|drive|bus|train)/i.test(all)) return 'Overnight journey';
  if (/(depart|departure|drop|proceed towards .* airport|flight back)/i.test(all) && !/overnight/i.test(all)) return '';
  return '';
}

const VERBS = /\b(?:visit(?:ing)?(?:\s+to)?|depart(?:ing)? for|proceed(?:ing)? towards|continue(?:s)? towards|journey towards|head(?:ing)? (?:to|towards)|explore|explore the|drive to|stop at)\s+(?:the\s+)?/gi;
const STOP = /\s(?:if|for|at a|at the|subject|subjected|by|to enjoy|and enjoy|with|where|which|during|before|after|on the way)\b|[.;(]/i;
const GENERIC = /^(hotel|the hotel|it|there|here|local|surrounding|leisure|time|evening|morning|your|our|market$)/i;

export function findPlaces(plan) {
  const out = [];
  for (const line of plan) {
    VERBS.lastIndex = 0;
    let m;
    while ((m = VERBS.exec(line))) {
      let chunk = line.slice(m.index + m[0].length);
      const stop = chunk.search(STOP);
      if (stop >= 0) chunk = chunk.slice(0, stop);
      for (let name of chunk.split(/,|\s&\s|\sand\s/)) {
        name = name.replace(/^\s*(the|a|an)\s+/i, '').replace(/\s+/g, ' ').trim().replace(/[.:]+$/, '');
        if (!name || name.length < 3 || name.length > 48) continue;
        if (!/^[A-Z]/.test(name) || GENERIC.test(name)) continue;
        const key = name.toLowerCase().split(/[\s/]/)[0];
        if (out.some((p) => p.toLowerCase().split(/[\s/]/)[0] === key)) continue;
        out.push(name);
      }
    }
  }
  return out;
}

// Split "08:30 Breakfast" / "8.30am - Breakfast" into time + text
export function splitTime(line) {
  const m = String(line).match(/^\s*(\d{1,2}[:.]\d{2}\s*(?:am|pm)?|\d{1,2}\s*(?:am|pm))\s*[-–—:]?\s*(.*)$/i);
  return m ? { time: m[1].replace('.', ':').replace(/\s+/g, '').toLowerCase(), text: m[2].trim() } : { time: '', text: String(line).trim() };
}
