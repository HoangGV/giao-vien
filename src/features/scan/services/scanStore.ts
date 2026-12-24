import * as pdfjsLib from 'pdfjs-dist';
import {
  createId,
  db,
  getSetting,
  putSetting,
  type ScanDocRecord,
  type ScanPageRecord,
  type ScanSignatureRecord,
} from '../../../lib/storage/db';
import type { Quad } from '../core/geometry';
import type { ScanFilterId } from '../core/filters';
import type { ScanKind } from '../core/kind';
import type { ScanMark } from '../core/marks';
import type { ProcessSpec } from '../workers/scan.worker';
import type { ScanExportOptions } from '../workers/export.worker';
import type { OcrLang } from './ocr';

pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';

export interface ScanPreferences {
  autoCrop: boolean;
  defaultFilter: '' | ScanFilterId;
  ocrLang: OcrLang;
  maxSide: number;
}

export const DEFAULT_SCAN_PREFS: ScanPreferences = {
  autoCrop: true,
  defaultFilter: '',
  ocrLang: 'vie+eng',
  maxSide: 2200,
};

export async function getScanPrefs(): Promise<ScanPreferences> {
  return getSetting<ScanPreferences>('scan_prefs', DEFAULT_SCAN_PREFS);
}

export async function saveScanPrefs(next: Partial<ScanPreferences>): Promise<ScanPreferences> {
  const cur = await getScanPrefs();
  const merged = { ...cur, ...next };
  await putSetting('scan_prefs', merged);
  return merged;
}

// Singleton Worker RPC Bridge
let workerInstance: Worker | null = null;
let rpcSeq = 1;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function getScanWorker(): Worker {
  if (!workerInstance) {
    workerInstance = new Worker(new URL('../workers/scan.worker.ts', import.meta.url), {
      type: 'module',
    });
    workerInstance.onmessage = (
      ev: MessageEvent<{ id: number; ok?: unknown; err?: string }>
    ) => {
      const slot = pending.get(ev.data.id);
      if (!slot) return;
      pending.delete(ev.data.id);
      if (ev.data.err) slot.reject(new Error(ev.data.err));
      else slot.resolve(ev.data.ok);
    };
    workerInstance.onerror = (err) => {
      for (const [, slot] of pending) {
        slot.reject(new Error(err.message || 'Lỗi xử lý ảnh trong Web Worker'));
      }
      pending.clear();
      workerInstance?.terminate();
      workerInstance = null;
    };
  }
  return workerInstance;
}

export function callScanWorker<T = unknown>(op: string, arg: unknown): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = rpcSeq++;
    pending.set(id, { resolve, reject });
    getScanWorker().postMessage({ id, op, arg });
  });
}

// ============================================================
// Document & Page CRUD
// ============================================================

export function defaultDocName(): string {
  const d = new Date();
  const z = (n: number) => String(n).padStart(2, '0');
  return `GV Star Scan ${z(d.getDate())}-${z(d.getMonth() + 1)}-${d.getFullYear()} ${z(
    d.getHours()
  )}h${z(d.getMinutes())}`;
}

export async function listScanDocs(): Promise<ScanDocRecord[]> {
  return db.scanDocs.orderBy('updatedAt').reverse().toArray();
}

export async function createScanDoc(name?: string): Promise<ScanDocRecord> {
  const now = Date.now();
  const doc: ScanDocRecord = {
    id: createId('doc'),
    name: name?.trim() || defaultDocName(),
    createdAt: now,
    updatedAt: now,
    pageIds: [],
    pdfSize: 'a4',
    pdfQuality: 1,
  };
  await db.scanDocs.put(doc);
  return doc;
}

export async function renameScanDoc(id: string, name: string): Promise<void> {
  const trimmed = name.trim();
  if (!trimmed) return;
  await db.scanDocs.update(id, { name: trimmed, updatedAt: Date.now() });
}

export async function deleteScanDoc(id: string): Promise<void> {
  const doc = await db.scanDocs.get(id);
  const pages = await db.scanPages.where('docId').equals(id).toArray();
  const pageIds = new Set([...(doc?.pageIds || []), ...pages.map((p) => p.id)]);
  const blobIds: string[] = [];
  for (const pid of pageIds) {
    blobIds.push(`${pid}:o`, `${pid}:p`, `${pid}:t`);
  }
  await db.transaction('rw', [db.scanDocs, db.scanPages, db.scanBlobs], async () => {
    await db.scanDocs.delete(id);
    await db.scanPages.bulkDelete([...pageIds]);
    await db.scanBlobs.bulkDelete(blobIds);
  });
}

export async function getDocPages(docId: string): Promise<ScanPageRecord[]> {
  const doc = await db.scanDocs.get(docId);
  if (!doc) return [];
  const all = await db.scanPages.where('docId').equals(docId).toArray();
  const map = new Map(all.map((p) => [p.id, p]));
  const ordered: ScanPageRecord[] = [];
  for (const pid of doc.pageIds) {
    const p = map.get(pid);
    if (p) ordered.push(p);
  }
  for (const p of all) {
    if (!doc.pageIds.includes(p.id)) ordered.push(p);
  }
  return ordered;
}

export async function getScanBlob(pageId: string, kind: 'o' | 'p' | 't'): Promise<Blob | null> {
  const rec = await db.scanBlobs.get(`${pageId}:${kind}`);
  return rec?.blob ?? null;
}

async function putScanBlobs(pageId: string, blobs: Partial<Record<'o' | 'p' | 't', Blob>>) {
  const now = Date.now();
  const items: Array<{ id: string; blob: Blob; updatedAt: number }> = [];
  (['o', 'p', 't'] as const).forEach((k) => {
    const b = blobs[k];
    if (b) items.push({ id: `${pageId}:${k}`, blob: b, updatedAt: now });
  });
  if (items.length) await db.scanBlobs.bulkPut(items);
}

// Rasterize SVG file to PNG blob on main thread
async function rasterizeSvg(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh SVG.'));
      el.src = url;
    });
    const w = Math.max(1, Math.min(2400, img.naturalWidth || 1600));
    const h = Math.max(1, Math.min(2400, img.naturalHeight || 2200));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
    if (!out) throw new Error('Không chuyển đổi được ảnh SVG.');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Render PDF pages to JPEG blobs for import
async function extractPdfBlobs(file: Blob): Promise<Blob[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const blobs: Blob[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 2.0 });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.9));
    c.width = c.height = 0;
    if (b) blobs.push(b);
  }
  const pdfAny = pdf as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
  if (pdfAny.destroy) await pdfAny.destroy();
  else if (pdfAny.cleanup) await pdfAny.cleanup();
  return blobs;
}

export async function ingestFilesIntoDoc(
  docId: string,
  files: File[] | Blob[],
  options?: { hint?: Quad | null; autoCropOverride?: boolean; source?: string }
): Promise<ScanPageRecord[]> {
  const prefs = await getScanPrefs();
  const created: ScanPageRecord[] = [];

  for (const rawFile of files) {
    const info = await callScanWorker<{ kind: string; n: number }>('count', { file: rawFile });
    let blobsToIngest: Array<{ blob: Blob; kind: string; index: number; crop: boolean }> = [];

    if (info.kind === 'pdf') {
      const pdfBlobs = await extractPdfBlobs(rawFile);
      blobsToIngest = pdfBlobs.map((b) => ({ blob: b, kind: 'jpeg', index: 0, crop: false }));
    } else if (info.kind === 'svg') {
      const b = await rasterizeSvg(rawFile);
      blobsToIngest = [{ blob: b, kind: 'jpeg', index: 0, crop: false }];
    } else if (info.kind === 'tiff' && info.n > 1) {
      for (let i = 0; i < info.n; i++) {
        blobsToIngest.push({
          blob: rawFile,
          kind: 'tiff',
          index: i,
          crop: options?.autoCropOverride ?? prefs.autoCrop,
        });
      }
    } else {
      blobsToIngest.push({
        blob: rawFile,
        kind: info.kind,
        index: 0,
        crop: options?.autoCropOverride ?? prefs.autoCrop,
      });
    }

    for (const item of blobsToIngest) {
      const res = await callScanWorker<{
        o: Blob;
        p: Blob;
        t: Blob;
        w: number;
        h: number;
        origW: number;
        origH: number;
        quad: Quad | null;
        conf: number;
        check: boolean;
        blur: boolean;
        guess: ScanKind;
        filter: string;
      }>('ingest', {
        file: item.blob,
        kind: item.kind,
        index: item.index,
        crop: item.crop,
        side: 3200,
        hint: options?.hint ?? null,
        filter: prefs.defaultFilter || undefined,
        maxSide: prefs.maxSide,
      });

      const pageId = createId('pg');
      const now = Date.now();
      const fullQuad: Quad = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ];
      const page: ScanPageRecord = {
        id: pageId,
        docId,
        createdAt: now,
        updatedAt: now,
        width: res.w,
        height: res.h,
        origW: res.origW,
        origH: res.origH,
        corners: res.quad || fullQuad,
        cornersConf: res.check ? Math.min(res.conf, 0.75) : 1,
        kind: res.guess,
        filter: res.filter,
        brightness: 0,
        contrast: 0,
        rotation: 0,
        marks: [],
        source: options?.source || 'file',
        blurry: res.blur,
      };

      await putScanBlobs(pageId, { o: res.o, p: res.p, t: res.t });
      await db.scanPages.put(page);
      const doc = await db.scanDocs.get(docId);
      if (doc) {
        await db.scanDocs.update(docId, {
          pageIds: [...doc.pageIds, pageId],
          updatedAt: Date.now(),
        });
      }
      created.push(page);
    }
  }

  return created;
}

export function specFromPage(page: ScanPageRecord): ProcessSpec {
  const isFull =
    page.corners.length === 4 &&
    Math.abs(page.corners[0][0]) < 0.001 &&
    Math.abs(page.corners[0][1]) < 0.001 &&
    Math.abs(page.corners[1][0] - 1) < 0.001 &&
    Math.abs(page.corners[1][1]) < 0.001 &&
    Math.abs(page.corners[2][0] - 1) < 0.001 &&
    Math.abs(page.corners[2][1] - 1) < 0.001 &&
    Math.abs(page.corners[3][0]) < 0.001 &&
    Math.abs(page.corners[3][1] - 1) < 0.001;

  return {
    kind: (page.kind as ScanKind) || 'page',
    quad: isFull ? null : (page.corners as Quad),
    rot: page.rotation || 0,
    filter: page.filter || 'auto',
    brightness: page.brightness || 0,
    contrast: page.contrast || 0,
    marks: (page.marks as ScanMark[]) || [],
  };
}

export async function reprocessPage(
  page: ScanPageRecord,
  patch: Partial<ScanPageRecord>
): Promise<ScanPageRecord> {
  const updated: ScanPageRecord = {
    ...page,
    ...patch,
    updatedAt: Date.now(),
  };
  const orig = (await getScanBlob(page.id, 'o')) || (await getScanBlob(page.id, 'p'));
  if (!orig) throw new Error('Không tìm thấy dữ liệu ảnh gốc của trang.');
  const prefs = await getScanPrefs();
  const res = await callScanWorker<{ p: Blob; t: Blob; w: number; h: number }>('process', {
    blob: orig,
    spec: specFromPage(updated),
    maxSide: prefs.maxSide,
  });
  updated.width = res.w;
  updated.height = res.h;
  // Clear stale OCR if geometry or filter changed
  if (
    patch.corners !== undefined ||
    patch.rotation !== undefined ||
    patch.filter !== undefined ||
    patch.brightness !== undefined ||
    patch.contrast !== undefined
  ) {
    updated.ocrText = undefined;
    updated.ocrWords = undefined;
  }
  await putScanBlobs(page.id, { p: res.p, t: res.t });
  await db.scanPages.put(updated);
  await db.scanDocs.update(page.docId, { updatedAt: Date.now() });
  return updated;
}

export async function deleteScanPages(docId: string, pageIds: string[]): Promise<void> {
  const removeSet = new Set(pageIds);
  const blobIds: string[] = [];
  for (const id of pageIds) blobIds.push(`${id}:o`, `${id}:p`, `${id}:t`);
  await db.transaction('rw', [db.scanDocs, db.scanPages, db.scanBlobs], async () => {
    const doc = await db.scanDocs.get(docId);
    if (doc) {
      await db.scanDocs.update(docId, {
        pageIds: doc.pageIds.filter((id) => !removeSet.has(id)),
        updatedAt: Date.now(),
      });
    }
    await db.scanPages.bulkDelete(pageIds);
    await db.scanBlobs.bulkDelete(blobIds);
  });
}

export async function reorderDocPages(docId: string, newPageIds: string[]): Promise<void> {
  await db.scanDocs.update(docId, { pageIds: newPageIds, updatedAt: Date.now() });
}

export async function duplicateScanPage(page: ScanPageRecord): Promise<ScanPageRecord> {
  const newId = createId('pg');
  const now = Date.now();
  const [o, p, t] = await Promise.all([
    getScanBlob(page.id, 'o'),
    getScanBlob(page.id, 'p'),
    getScanBlob(page.id, 't'),
  ]);
  const copy: ScanPageRecord = {
    ...page,
    id: newId,
    createdAt: now,
    updatedAt: now,
  };
  await putScanBlobs(newId, { o: o || undefined, p: p || undefined, t: t || undefined });
  await db.scanPages.put(copy);
  const doc = await db.scanDocs.get(page.docId);
  if (doc) {
    const idx = doc.pageIds.indexOf(page.id);
    const next = [...doc.pageIds];
    next.splice(idx >= 0 ? idx + 1 : next.length, 0, newId);
    await db.scanDocs.update(page.docId, { pageIds: next, updatedAt: now });
  }
  return copy;
}

export async function combinePagesOnA4(
  docId: string,
  pageIds: string[]
): Promise<ScanPageRecord> {
  const blobs: Blob[] = [];
  for (const id of pageIds) {
    const b = await getScanBlob(id, 'p');
    if (b) blobs.push(b);
  }
  if (blobs.length < 2) throw new Error('Chọn ít nhất 2 trang để ghép trên 1 tờ A4.');
  const combinedBlob = await callScanWorker<Blob>('combine', { blobs });
  const [created] = await ingestFilesIntoDoc(docId, [combinedBlob], {
    autoCropOverride: false,
    source: 'combined',
  });
  return created;
}

export async function mergeDocsIntoTarget(targetDocId: string, sourceDocId: string): Promise<void> {
  if (targetDocId === sourceDocId) return;
  const [target, source] = await Promise.all([
    db.scanDocs.get(targetDocId),
    db.scanDocs.get(sourceDocId),
  ]);
  if (!target || !source) return;
  await db.transaction('rw', [db.scanDocs, db.scanPages], async () => {
    for (const pid of source.pageIds) {
      await db.scanPages.update(pid, { docId: targetDocId });
    }
    await db.scanDocs.update(targetDocId, {
      pageIds: [...target.pageIds, ...source.pageIds],
      updatedAt: Date.now(),
    });
    await db.scanDocs.delete(sourceDocId);
  });
}

export async function dropOriginalBlobs(): Promise<number> {
  const pages = await db.scanPages.toArray();
  const toDelete: string[] = [];
  for (const p of pages) {
    if (!p.origDropped) {
      toDelete.push(`${p.id}:o`);
    }
  }
  await db.transaction('rw', [db.scanPages, db.scanBlobs], async () => {
    await db.scanBlobs.bulkDelete(toDelete);
    for (const p of pages) {
      if (!p.origDropped) {
        await db.scanPages.update(p.id, { origDropped: true });
      }
    }
  });
  return toDelete.length;
}

// Saved Signatures
export async function listSignatures(): Promise<ScanSignatureRecord[]> {
  return db.scanSignatures.orderBy('createdAt').reverse().toArray();
}

export async function saveSignature(
  strokes: Array<Array<[number, number]>>,
  aspect: number,
  name = 'Chữ ký'
): Promise<ScanSignatureRecord> {
  const rec: ScanSignatureRecord = {
    id: createId('sig'),
    name,
    createdAt: Date.now(),
    dataUrl: JSON.stringify(strokes),
    aspect,
  };
  await db.scanSignatures.put(rec);
  return rec;
}

export async function deleteSignature(id: string): Promise<void> {
  await db.scanSignatures.delete(id);
}

// Export via Export Web Worker
export function exportScanPages(
  pageIds: string[],
  options: ScanExportOptions,
  onProgress?: (ratio: number) => void
): Promise<Array<{ name: string; type: string; blob: Blob; size: number }>> {
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('../workers/export.worker.ts', import.meta.url), {
      type: 'module',
    });
    w.onmessage = (
      ev: MessageEvent<{
        progress?: number;
        files?: Array<{ name: string; type: string; blob: Blob; size: number }>;
        err?: string;
      }>
    ) => {
      if (typeof ev.data.progress === 'number') {
        onProgress?.(ev.data.progress);
      } else if (ev.data.err) {
        w.terminate();
        reject(new Error(ev.data.err));
      } else if (ev.data.files) {
        w.terminate();
        resolve(ev.data.files);
      }
    };
    w.onerror = (err) => {
      w.terminate();
      reject(new Error(err.message || 'Lỗi xuất tệp'));
    };
    w.postMessage({ ids: pageIds, o: options });
  });
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}
