// Turns OCR output of a portfolio screenshot (Groww, Kuvera, Coin, INDmoney…) into holdings.
// Layout assumption that fits most apps: fund name on the left, current value on the right,
// invested amount right below it in brackets, e.g.  ₹1,88,923 / (₹1,69,992).
// Pure functions — no DOM — so it can be tested outside the browser.

const TAG_WORDS = new Set(['sip', 'lumpsum', 'lump', 'sum', 'one-time', 'onetime', 'one', 'time', 'active', 'paused', 'stopped', '+', '&', '|', '•', '·']);
const NOISE_LINE = /(current|invested|returns|xirr|dashboard|explore|watchlist|import|external|holdings|total|mutual funds|stocks|loans|f&o|sort|filter|day'?s? p&l)/i;

// --- amounts -------------------------------------------------------------
const AMOUNT_TOKEN = /^\(?[^\d(]{0,2}\d[\d,]*(\.\d{1,2})?\)?[.,]?$/;

function isIndianGrouped(s) { return /^\d{1,2}(,\d{2})*,\d{3}(\.\d+)?$/.test(s) || /^\d{1,3}(\.\d+)?$/.test(s); }
function isWesternGrouped(s) { return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s) || /^\d{1,3}(\.\d+)?$/.test(s); }

// Returns {value, alt, paren} or null. `alt` = value with the first digit dropped,
// for when the ₹ sign was misread as a digit (₹ → 3 / 2 / 7 …).
export function parseAmount(token, currency = 'INR') {
  const t = token.trim();
  if (!AMOUNT_TOKEN.test(t) || /%$/.test(t)) return null;
  const paren = t.includes('(') || t.includes(')');
  let digits = t.replace(/^[^\d]+/, '').replace(/[^\d.,]+$/, '').replace(/[.,]$/, '');
  if (!/,/.test(digits) && digits.replace(/\D/g, '').length < 3) return null; // too small to be an amount
  const grouped = currency === 'INR' ? isIndianGrouped : isWesternGrouped;
  let value = Number(digits.replace(/,/g, ''));
  let alt = null;
  const dropped = digits.slice(1).replace(/^,/, '');
  if (!grouped(digits) && grouped(dropped)) { value = Number(dropped.replace(/,/g, '')); }
  else if (digits.length > 1 && grouped(dropped)) alt = Number(dropped.replace(/,/g, ''));
  if (!Number.isFinite(value)) return null;
  return { value, alt, paren };
}

// Fix a ₹-misread-as-digit by checking current vs invested make sense together.
function reconcile(cur, inv) {
  const cs = [cur.value, cur.alt].filter((v) => v != null);
  const is = inv ? [inv.value, inv.alt].filter((v) => v != null) : [null];
  let best = null;
  cs.forEach((c, ci) => is.forEach((i, ii) => {
    const bad = i != null && !(c / i > 0.3 && c / i < 3.5);
    const score = (bad ? 10 : 0) + ci + ii;
    if (!best || score < best.score) best = { c, i, score };
  }));
  return { current: best.c, invested: best.i, unsure: best.score >= 10 };
}

// --- main ----------------------------------------------------------------
// lines: [{ bbox:{x0,y0,x1,y1}, words:[{ text, bbox }] }]
export function parseHoldings(lines, width, height, currency = 'INR') {
  const amounts = [];
  const textLines = [];
  for (const line of lines) {
    const words = [];
    for (const w of line.words || []) {
      const a = w.bbox.x0 > width * 0.5 ? parseAmount(w.text, currency) : null;
      if (a) amounts.push({ ...a, y0: w.bbox.y0, y1: w.bbox.y1, x0: w.bbox.x0 });
      else if (w.bbox.x1 < width * 0.75) words.push(w);
    }
    const text = words.map((w) => w.text).join(' ').trim();
    if (!words.length) continue;
    const y0 = Math.min(...words.map((w) => w.bbox.y0));
    const y1 = Math.max(...words.map((w) => w.bbox.y1));
    textLines.push({ text, words, y0, y1 });
  }
  textLines.sort((a, b) => a.y0 - b.y0);
  amounts.sort((a, b) => a.y0 - b.y0);

  // Group text lines into blocks separated by bigger vertical gaps
  const lh = median(textLines.map((l) => l.y1 - l.y0)) || 30;
  const blocks = [];
  for (const l of textLines) {
    const b = blocks[blocks.length - 1];
    if (b && l.y0 - b.y1 < lh * 1.6) { b.lines.push(l); b.y1 = Math.max(b.y1, l.y1); }
    else blocks.push({ lines: [l], y0: l.y0, y1: l.y1 });
  }

  // Pair each current value with the bracketed invested value below it
  const used = new Set();
  const pairs = [];
  amounts.forEach((a, i) => {
    if (a.paren || used.has(i)) return;
    const j = amounts.findIndex((b, k) => k > i && b.paren && !used.has(k) && b.y0 - a.y1 < lh * 1.6 && b.y0 >= a.y0);
    used.add(i);
    if (j >= 0) used.add(j);
    pairs.push({ cur: a, inv: j >= 0 ? amounts[j] : null, y0: a.y0, y1: j >= 0 ? amounts[j].y1 : a.y1 });
  });

  const out = [];
  for (const p of pairs) {
    const mid = (p.y0 + p.y1) / 2;
    // block that overlaps the amounts, else the nearest one just above
    let block = blocks.find((b) => b.y0 - lh * 0.5 <= p.y1 && b.y1 + lh * 0.5 >= p.y0);
    if (!block) block = blocks.filter((b) => b.y1 <= mid && mid - b.y1 < lh * 3).pop();
    if (!block || block.used) continue;
    const nameLines = block.lines.filter((l) => !NOISE_LINE.test(l.text));
    const name = cleanName(nameLines.map((l) => l.text).join(' '));
    if (!name || name.replace(/[^a-z]/gi, '').length < 4) continue;
    // skip rows cut off at the very top/bottom of the screenshot
    if (block.y0 < height * 0.015 || p.y1 > height * 0.985) continue;
    block.used = true;
    const r = reconcile(p.cur, p.inv);
    out.push({ name, current: r.current, invested: r.invested, unsure: r.unsure, plan: tagOf(block) });
  }
  return out;
}

function tagOf(block) {
  const t = block.lines.map((l) => l.text.toLowerCase()).join(' ');
  if (/\bsip\b/.test(t)) return 'SIP';
  if (/lump/.test(t)) return 'Lumpsum';
  return '';
}

export function cleanName(s) {
  return s.split(/\s+/)
    .filter((w) => !TAG_WORDS.has(w.toLowerCase().replace(/[^a-z+&|•·-]/g, '')) && /[a-z0-9]/i.test(w))
    .map((w) => w.replace(/^[^a-z0-9(]+|[^a-z0-9)]+$/gi, ''))
    .filter((w) => w.length > 0 && !(w.length <= 2 && /^[a-z]+$/.test(w) && w !== w.toUpperCase()))
    .join(' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function median(a) { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; }

// --- matching ------------------------------------------------------------
const STOP = new Set(['direct', 'growth', 'plan', 'option', 'regular', 'fund', 'the', 'idcw', 'g', 'dir', 'gr']);
export function nameKey(s) {
  return String(s).toLowerCase().replace(/&/g, ' and ').replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/).filter((w) => w && !STOP.has(w)).join(' ');
}
function bigrams(s) { const t = s.replace(/\s+/g, ''); const m = new Map(); for (let i = 0; i < t.length - 1; i++) { const g = t.slice(i, i + 2); m.set(g, (m.get(g) || 0) + 1); } return m; }
export function similarity(a, b) {
  const A = nameKey(a), B = nameKey(b);
  if (!A || !B) return 0;
  if (A === B) return 1;
  const x = bigrams(A), y = bigrams(B);
  let inter = 0, nx = 0, ny = 0;
  x.forEach((v, k) => { nx += v; inter += Math.min(v, y.get(k) || 0); });
  y.forEach((v) => { ny += v; });
  return (2 * inter) / (nx + ny || 1);
}
export const SAME = 0.86;

// Merge rows from several screenshots, dropping repeats.
export function mergeRows(rows) {
  const out = [];
  for (const r of rows) {
    const hit = out.find((o) => similarity(o.name, r.name) >= SAME);
    if (!hit) { out.push({ ...r, seen: 1 }); continue; }
    hit.seen++;
    if (r.name.length > hit.name.length) hit.name = r.name; // keep the most complete name
    if (hit.unsure && !r.unsure) Object.assign(hit, { current: r.current, invested: r.invested, unsure: false });
    else if (!hit.invested && r.invested) hit.invested = r.invested;
    if (r.current !== hit.current && !r.unsure && !hit.unsure) hit.conflict = true;
  }
  return out;
}

export function guessType(name) {
  const n = name.toLowerCase();
  if (/gold|sgb/.test(n)) return 'gold';
  if (/fund|index|etf|growth|direct|flexi|cap|nifty|sensex|hybrid|balanced|debt|liquid|elss/.test(n)) return 'mf';
  return 'stocks';
}
