// On-device OCR via Tesseract.js with self-hosted worker and WASM core.
import { createWorker, type Worker as TesseractWorker } from 'tesseract.js';
import { db, type ScanPageRecord } from '../../../lib/storage/db';

export type OcrLang = 'vie+eng' | 'vie' | 'eng';

let activeWorker: TesseractWorker | null = null;
let activeLang = '';

async function ensureWorker(langs: OcrLang): Promise<TesseractWorker> {
  if (activeWorker && activeLang === langs) return activeWorker;
  await stopOcrWorker();
  const base = `${window.location.origin}/tesseract`;
  activeLang = langs;
  activeWorker = await createWorker(langs.split('+'), 1, {
    workerPath: `${base}/worker.min.js`,
    corePath: base,
    workerBlobURL: false,
  });
  return activeWorker;
}

export async function stopOcrWorker(): Promise<void> {
  const w = activeWorker;
  activeWorker = null;
  activeLang = '';
  if (w) await w.terminate();
}

export async function runPageOcr(
  page: ScanPageRecord,
  langs: OcrLang = 'vie+eng'
): Promise<{ text: string; words: Array<[string, number, number, number, number]> }> {
  if (page.ocrText !== undefined && page.ocrWords !== undefined) {
    return {
      text: page.ocrText,
      words: page.ocrWords as Array<[string, number, number, number, number]>,
    };
  }
  const blobRec = await db.scanBlobs.get(`${page.id}:p`);
  if (!blobRec?.blob) {
    throw new Error('Không tìm thấy ảnh trang để nhận dạng chữ.');
  }
  const worker = await ensureWorker(langs);
  const res = await worker.recognize(blobRec.blob, {}, { blocks: true, text: true });
  const r = res.data;
  const words: Array<[string, number, number, number, number]> = [];
  const pw = Math.max(1, page.width);
  const ph = Math.max(1, page.height);

  for (const b of r.blocks || []) {
    for (const pa of b.paragraphs) {
      for (const l of pa.lines) {
        for (const x of l.words) {
          const t = x.text.normalize('NFC').trim();
          if (!t || x.confidence < 25) continue;
          const y0 = Math.max(l.bbox.y0, x.bbox.y0 - 0.5 * (x.bbox.y1 - x.bbox.y0));
          const y1 = Math.min(l.bbox.y1, x.bbox.y1 + 0.5 * (x.bbox.y1 - x.bbox.y0));
          words.push([
            t,
            Number((x.bbox.x0 / pw).toFixed(5)),
            Number((y0 / ph).toFixed(5)),
            Number(((x.bbox.x1 - x.bbox.x0) / pw).toFixed(5)),
            Number(((y1 - y0) / ph).toFixed(5)),
          ]);
        }
      }
    }
  }

  const text = (r.text || '').normalize('NFC').trim();
  await db.scanPages.update(page.id, {
    ocrText: text,
    ocrWords: words,
    updatedAt: Date.now(),
  });
  return { text, words };
}
