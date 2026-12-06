// Reads portfolio screenshots on the phone itself (Tesseract, bundled in /vendor).
// Images never leave the device.
import { parseHoldings, mergeRows } from './ocr-parse.js';

const BASE = new URL('../vendor/tesseract/', import.meta.url).href;
let workerPromise = null;
let statusCb = null;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    if (window.Tesseract) return resolve();
    const s = document.createElement('script');
    s.src = src;
    s.onload = resolve;
    s.onerror = () => reject(new Error('Couldn’t load the text reader. Check your connection.'));
    document.head.appendChild(s);
  });
}

async function getWorker() {
  if (!workerPromise) {
    workerPromise = (async () => {
      await loadScript(`${BASE}tesseract.min.js`);
      return window.Tesseract.createWorker('eng', 1, {
        workerPath: `${BASE}worker.min.js`,
        corePath: `${BASE}core/`,
        langPath: `${BASE}lang`,
        gzip: true,
        workerBlobURL: false,
        logger: (m) => statusCb && statusCb(m),
      });
    })();
  }
  try { return await workerPromise; } catch (e) { workerPromise = null; throw e; }
}

async function decode(file) {
  if (window.createImageBitmap) {
    try { return await createImageBitmap(file); } catch { /* fall back */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
}

// High-contrast black-on-white version: makes green/grey amounts readable,
// and flips dark-mode screenshots.
async function prepare(file) {
  const src = await decode(file);
  const sw = src.width, sh = src.height;
  const scale = Math.min(1, 1400 / sw);
  const w = Math.round(sw * scale), h = Math.round(sh * scale);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(src, 0, 0, w, h);
  if (src.close) src.close();
  const img = ctx.getImageData(0, 0, w, h);
  const p = img.data;
  const lum = new Uint8ClampedArray(w * h);
  let sum = 0;
  for (let i = 0, j = 0; i < p.length; i += 4, j++) {
    const v = 0.299 * p[i] + 0.587 * p[i + 1] + 0.114 * p[i + 2];
    lum[j] = v; sum += v;
  }
  const dark = sum / lum.length < 110;
  for (let i = 0, j = 0; i < p.length; i += 4, j++) {
    const v = dark ? 255 - lum[j] : lum[j];
    const out = v < 215 ? 0 : 255;
    p[i] = p[i + 1] = p[i + 2] = out; p[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return { canvas: c, w, h };
}

// files: File[]; onProgress({ index, total, phase, pct })
export async function readScreenshots(files, currency, onProgress) {
  const total = files.length;
  statusCb = (m) => {
    if (m.status === 'recognizing text') onProgress && onProgress({ phase: 'reading', pct: m.progress });
    else if (/loading|initializ/.test(m.status || '')) onProgress && onProgress({ phase: 'loading', pct: m.progress });
  };
  onProgress && onProgress({ phase: 'loading', index: 0, total, pct: 0 });
  const worker = await getWorker();
  const all = [];
  const perFile = [];
  for (let i = 0; i < total; i++) {
    onProgress && onProgress({ phase: 'reading', index: i, total, pct: 0 });
    const { canvas, w, h } = await prepare(files[i]);
    const { data } = await worker.recognize(canvas, {}, { blocks: true });
    const lines = (data.blocks || []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines));
    const rows = parseHoldings(lines, w, h, currency).map((r) => ({ ...r, file: i }));
    perFile.push(rows.length);
    all.push(...rows);
  }
  statusCb = null;
  const merged = mergeRows(all);
  return { rows: merged, found: all.length, perFile, repeats: all.length - merged.length };
}
