// Text recognition on the device, with Tesseract. Its files are fetched once and then kept for offline use.
import * as db from './db.js';
import { prefs } from './store.js';
const at = new URL('../vendor/tesseract/', import.meta.url).href;
let w = null, lang = '';

async function worker() {
  if (w && lang === prefs.langs) return w;
  await stop();
  const T = (await import('../vendor/tesseract/tesseract.esm.min.js')).default;
  lang = prefs.langs;
  w = await T.createWorker(lang.split('+'), 1, { workerPath: at + 'worker.min.js', corePath: at.replace(/\/$/, ''), langPath: at.replace(/\/$/, ''), workerBlobURL: false, cacheMethod: 'none' });
  return w;
}
export async function stop() { const x = w; w = null; await x?.terminate(); }

export async function read(p) {
  if (p.ocr) return p.ocr;
  const v = p.v, r = (await (await worker()).recognize(await db.blob(p.id, 'p'), {}, { blocks: true, text: true })).data, words = [];
  for (const b of r.blocks || []) for (const pa of b.paragraphs) for (const l of pa.lines) for (const x of l.words) {
    const t = x.text.normalize('NFC').trim();
    if (!t || x.confidence < 25) continue;
    const y0 = Math.max(l.bbox.y0, x.bbox.y0 - 0.5 * (x.bbox.y1 - x.bbox.y0)), y1 = Math.min(l.bbox.y1, x.bbox.y1 + 0.5 * (x.bbox.y1 - x.bbox.y0));
    words.push([t, x.bbox.x0 / p.w, y0 / p.h, (x.bbox.x1 - x.bbox.x0) / p.w, (y1 - y0) / p.h].map(n => (typeof n === 'number' ? +n.toFixed(5) : n)));
  }
  const ocr = { text: r.text.normalize('NFC').trim(), words };
  if (p.v === v) { p.ocr = ocr; await db.savePage(p); }
  return ocr;
}
// Fetches the reader's files ahead of time so it also works on a plane.
export async function warm() { await worker(); await stop(); }
