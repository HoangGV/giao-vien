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
  maxSide: 2600,
};

export const FULL_QUAD: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

export interface PreparedCropItem {
  id: string;
  label: string;
  origBlob: Blob;
  previewBlob: Blob;
  previewUrl: string;
  origW: number;
  origH: number;
  quad: Quad;
  detectedQuad: Quad | null;
  conf: number;
  check: boolean;
  rot: number;
  source: string;
}

export async function getScanPrefs(): Promise<ScanPreferences> {
  return getSetting<ScanPreferences>('scan_prefs', DEFAULT_SCAN_PREFS);
}

export async function saveScanPrefs(next: Partial<ScanPreferences>): Promise<ScanPreferences> {
  const cur = await getScanPrefs();
  const merged = { ...cur, ...next };
  await putSetting('scan_prefs', merged);
  return merged;
}

// ============================================================
// Multi-Worker RPC Pool (up to 2 workers on 4+ core devices)
// ============================================================
interface WorkerSlot {
  worker: Worker;
  inFlight: number;
  pending: Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>;
}

const POOL_SIZE =
  typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;

const workerPool: Array<WorkerSlot | null> = Array.from({ length: POOL_SIZE }, () => null);
let rpcSeq = 1;

function createSlot(index: number): WorkerSlot {
  const worker = new Worker(new URL('../workers/scan.worker.ts', import.meta.url), {
    type: 'module',
  });
  const slot: WorkerSlot = {
    worker,
    inFlight: 0,
    pending: new Map(),
  };
  worker.onmessage = (ev: MessageEvent<{ id: number; ok?: unknown; err?: string }>) => {
    const req = slot.pending.get(ev.data.id);
    if (!req) return;
    slot.pending.delete(ev.data.id);
    slot.inFlight = Math.max(0, slot.inFlight - 1);
    if (ev.data.err) req.reject(new Error(ev.data.err));
    else req.resolve(ev.data.ok);
  };
  worker.onerror = (err) => {
    for (const [, req] of slot.pending) {
      req.reject(new Error(err.message || 'Lỗi xử lý ảnh trong Web Worker'));
    }
    slot.pending.clear();
    slot.inFlight = 0;
    worker.terminate();
    workerPool[index] = null;
  };
  workerPool[index] = slot;
  return slot;
}

function pickWorkerSlot(preferPrimary: boolean): WorkerSlot {
  if (preferPrimary || POOL_SIZE === 1) {
    return workerPool[0] || createSlot(0);
  }
  // Pick initialized worker with fewest in-flight jobs, or spawn next slot if worker 0 is busy
  let bestIdx = 0;
  let bestLoad = Infinity;
  for (let i = 0; i < POOL_SIZE; i++) {
    const s = workerPool[i];
    if (!s) {
      if (bestLoad > 0) return createSlot(i);
      continue;
    }
    if (s.inFlight < bestLoad) {
      bestLoad = s.inFlight;
      bestIdx = i;
    }
  }
  return workerPool[bestIdx] || createSlot(bestIdx);
}

const PRIMARY_OPS = new Set(['live', 'preview', 'chips', 'ready']);

export function callScanWorker<T = unknown>(
  op: string,
  arg: unknown,
  options?: { transfer?: Transferable[]; preferPrimary?: boolean }
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const id = rpcSeq++;
    const preferPrimary = options?.preferPrimary ?? PRIMARY_OPS.has(op);
    const slot = pickWorkerSlot(preferPrimary);
    slot.inFlight++;
    slot.pending.set(id, { resolve, reject });
    if (options?.transfer?.length) {
      slot.worker.postMessage({ id, op, arg }, options.transfer);
    } else {
      slot.worker.postMessage({ id, op, arg });
    }
  });
}

/**
 * Preload ONNX corner detection model & WASM runtime in background
 * so the first capture/upload has zero cold-start lag.
 */
export function preloadScanWorker(): void {
  void callScanWorker<boolean>('ready', {}, { preferPrimary: true }).catch(() => {
    // ignore preload errors
  });
}

async function runPool<T, R>(
  items: T[],
  concurrency: number,
  workerFn: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await workerFn(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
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
    name: (name || '').trim() || defaultDocName(),
    createdAt: now,
    updatedAt: now,
    pageIds: [],
  };
  await db.scanDocs.put(doc);
  return doc;
}

export async function renameScanDoc(docId: string, name: string): Promise<void> {
  const clean = name.trim();
  if (!clean) return;
  await db.scanDocs.update(docId, { name: clean, updatedAt: Date.now() });
}

export async function deleteScanDoc(docId: string): Promise<void> {
  const doc = await db.scanDocs.get(docId);
  if (!doc) return;
  const blobKeys: string[] = [];
  for (const pid of doc.pageIds) {
    blobKeys.push(`${pid}:o`, `${pid}:p`, `${pid}:t`);
  }
  await db.transaction('rw', [db.scanDocs, db.scanPages, db.scanBlobs], async () => {
    await db.scanBlobs.bulkDelete(blobKeys);
    await db.scanPages.bulkDelete(doc.pageIds);
    await db.scanDocs.delete(docId);
  });
}

export async function getDocPages(docId: string): Promise<ScanPageRecord[]> {
  const doc = await db.scanDocs.get(docId);
  if (!doc) return [];
  const all = await db.scanPages.where('docId').equals(docId).toArray();
  const map = new Map(all.map((p) => [p.id, p]));
  return doc.pageIds.map((id) => map.get(id)).filter((p): p is ScanPageRecord => Boolean(p));
}

export async function getScanBlob(pageId: string, kind: 'o' | 'p' | 't'): Promise<Blob | null> {
  const rec = await db.scanBlobs.get(`${pageId}:${kind}`);
  return rec?.blob || null;
}

export async function putScanBlobs(
  pageId: string,
  blobs: { o?: Blob; p?: Blob; t?: Blob }
): Promise<void> {
  const updatedAt = Date.now();
  const rows: Array<{ id: string; blob: Blob; updatedAt: number }> = [];
  if (blobs.o) rows.push({ id: `${pageId}:o`, blob: blobs.o, updatedAt });
  if (blobs.p) rows.push({ id: `${pageId}:p`, blob: blobs.p, updatedAt });
  if (blobs.t) rows.push({ id: `${pageId}:t`, blob: blobs.t, updatedAt });
  if (rows.length) await db.scanBlobs.bulkPut(rows);
}

// Rasterize SVG to JPEG Blob on main thread
async function rasterizeSvg(file: Blob): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Không đọc được ảnh SVG.'));
      el.src = url;
    });
    const w = Math.max(1, Math.min(2600, img.naturalWidth || 1600));
    const h = Math.max(1, Math.min(2600, img.naturalHeight || 2200));
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    const out = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.94));
    if (!out) throw new Error('Không chuyển đổi được ảnh SVG.');
    return out;
  } finally {
    URL.revokeObjectURL(url);
  }
}

// Render PDF pages to high-res JPEG blobs for import
async function extractPdfBlobs(file: Blob): Promise<Blob[]> {
  const data = new Uint8Array(await file.arrayBuffer());
  const pdf = await pdfjsLib.getDocument({ data }).promise;
  const blobs: Blob[] = [];
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const vp = page.getViewport({ scale: 2.2 });
    const c = document.createElement('canvas');
    c.width = Math.round(vp.width);
    c.height = Math.round(vp.height);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, c.width, c.height);
    await page.render({ canvas: c, canvasContext: ctx, viewport: vp }).promise;
    const b = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
    c.width = c.height = 0;
    if (b) blobs.push(b);
  }
  const pdfAny = pdf as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
  if (pdfAny.destroy) await pdfAny.destroy();
  else if (pdfAny.cleanup) await pdfAny.cleanup();
  return blobs;
}

export function isFullQuad(quad: Quad | null | undefined): boolean {
  if (!quad || quad.length !== 4) return true;
  return (
    Math.abs(quad[0][0]) < 0.002 &&
    Math.abs(quad[0][1]) < 0.002 &&
    Math.abs(quad[1][0] - 1) < 0.002 &&
    Math.abs(quad[1][1]) < 0.002 &&
    Math.abs(quad[2][0] - 1) < 0.002 &&
    Math.abs(quad[2][1] - 1) < 0.002 &&
    Math.abs(quad[3][0]) < 0.002 &&
    Math.abs(quad[3][1] - 1) < 0.002
  );
}

/**
 * Prepare a single captured photo (from Camera) for immediate interactive pre-save cropping.
 */
export async function prepareSinglePhotoForCrop(
  blob: Blob,
  options?: { hint?: Quad | null; source?: string; label?: string }
): Promise<PreparedCropItem> {
  const prefs = await getScanPrefs();
  const info = await callScanWorker<{ kind: string; n: number }>('count', { file: blob });
  const res = await callScanWorker<{
    o: Blob;
    preview: Blob;
    origW: number;
    origH: number;
    quad: Quad | null;
    maybe: Quad | null;
    conf: number;
    check: boolean;
  }>('prepareCrop', {
    file: blob,
    kind: info.kind,
    index: 0,
    crop: prefs.autoCrop,
    side: 3600,
    hint: options?.hint ?? null,
  });

  const initialQuad = res.quad || res.maybe || FULL_QUAD;
  return {
    id: createId('crop'),
    label: options?.label || 'Ảnh vừa chụp',
    origBlob: res.o,
    previewBlob: res.preview,
    previewUrl: URL.createObjectURL(res.preview),
    origW: res.origW,
    origH: res.origH,
    quad: initialQuad,
    detectedQuad: res.quad || res.maybe || null,
    conf: res.conf,
    check: res.check,
    rot: 0,
    source: options?.source || 'camera',
  };
}

/**
 * Prepare uploaded files (images/TIFF/HEIC + PDF/SVG) for pre-save cropping.
 * Digital PDF/SVG pages bypass corner cropping and return in `directBlobs`.
 */
export async function prepareFilesForCrop(
  files: File[] | Blob[],
  options?: {
    source?: string;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<{ cropItems: PreparedCropItem[]; directBlobs: Blob[] }> {
  const prefs = await getScanPrefs();
  const directBlobs: Blob[] = [];
  const rawCropTasks: Array<{ blob: Blob; kind: string; index: number; label: string }> = [];

  for (const rawFile of files) {
    const fileName = 'name' in rawFile && rawFile.name ? rawFile.name : 'Ảnh tài liệu';
    const info = await callScanWorker<{ kind: string; n: number }>('count', { file: rawFile });
    if (info.kind === 'pdf') {
      const pdfBlobs = await extractPdfBlobs(rawFile);
      directBlobs.push(...pdfBlobs);
    } else if (info.kind === 'svg') {
      directBlobs.push(await rasterizeSvg(rawFile));
    } else if (info.kind === 'tiff' && info.n > 1) {
      for (let i = 0; i < info.n; i++) {
        rawCropTasks.push({
          blob: rawFile,
          kind: 'tiff',
          index: i,
          label: `${fileName} (trang ${i + 1})`,
        });
      }
    } else {
      rawCropTasks.push({
        blob: rawFile,
        kind: info.kind,
        index: 0,
        label: fileName,
      });
    }
  }

  let doneCount = 0;
  const total = rawCropTasks.length;
  const cropItems = await runPool(rawCropTasks, POOL_SIZE, async (task) => {
    const res = await callScanWorker<{
      o: Blob;
      preview: Blob;
      origW: number;
      origH: number;
      quad: Quad | null;
      maybe: Quad | null;
      conf: number;
      check: boolean;
    }>('prepareCrop', {
      file: task.blob,
      kind: task.kind,
      index: task.index,
      crop: prefs.autoCrop,
      side: 3600,
      hint: null,
    });
    doneCount++;
    options?.onProgress?.(doneCount, total);
    const initialQuad = res.quad || res.maybe || FULL_QUAD;
    return {
      id: createId('crop'),
      label: task.label,
      origBlob: res.o,
      previewBlob: res.preview,
      previewUrl: URL.createObjectURL(res.preview),
      origW: res.origW,
      origH: res.origH,
      quad: initialQuad,
      detectedQuad: res.quad || res.maybe || null,
      conf: res.conf,
      check: res.check,
      rot: 0,
      source: options?.source || 'file',
    };
  });

  return { cropItems, directBlobs };
}

/**
 * Finalize user-approved crop items (warps, filters & saves in parallel across worker pool
 * without re-running ONNX corner detection!).
 */
export async function finalizeCroppedItemsIntoDoc(
  docId: string,
  items: PreparedCropItem[],
  onProgress?: (done: number, total: number) => void
): Promise<ScanPageRecord[]> {
  if (!items.length) return [];
  const prefs = await getScanPrefs();
  let done = 0;

  const processed = await runPool(items, POOL_SIZE, async (item) => {
    const effectiveQuad = isFullQuad(item.quad) ? null : item.quad;
    const res = await callScanWorker<{
      p: Blob;
      t: Blob;
      w: number;
      h: number;
      blur: boolean;
      guess: ScanKind;
      filter: string;
    }>('ingestPrepared', {
      o: item.origBlob,
      quad: effectiveQuad,
      rot: item.rot || 0,
      filter: prefs.defaultFilter || undefined,
      maxSide: prefs.maxSide,
    });
    done++;
    onProgress?.(done, items.length);
    return { item, res };
  });

  const created: ScanPageRecord[] = [];
  const newIds: string[] = [];
  const now = Date.now();

  for (const { item, res } of processed) {
    const pageId = createId('pg');
    const page: ScanPageRecord = {
      id: pageId,
      docId,
      createdAt: now,
      updatedAt: now,
      width: res.w,
      height: res.h,
      origW: item.origW,
      origH: item.origH,
      corners: item.quad,
      // User already visually verified/adjusted crop before saving
      cornersConf: 1,
      kind: res.guess,
      filter: res.filter,
      brightness: 0,
      contrast: 0,
      rotation: item.rot || 0,
      marks: [],
      source: item.source,
      blurry: res.blur,
    };
    await putScanBlobs(pageId, { o: item.origBlob, p: res.p, t: res.t });
    await db.scanPages.put(page);
    created.push(page);
    newIds.push(pageId);
  }

  const doc = await db.scanDocs.get(docId);
  if (doc) {
    await db.scanDocs.update(docId, {
      pageIds: [...doc.pageIds, ...newIds],
      updatedAt: Date.now(),
    });
  }

  return created;
}

export async function ingestFilesIntoDoc(
  docId: string,
  files: File[] | Blob[],
  options?: {
    hint?: Quad | null;
    autoCropOverride?: boolean;
    source?: string;
    onProgress?: (done: number, total: number) => void;
  }
): Promise<ScanPageRecord[]> {
  const prefs = await getScanPrefs();
  const blobsToIngest: Array<{ blob: Blob; kind: string; index: number; crop: boolean }> = [];

  for (const rawFile of files) {
    const info = await callScanWorker<{ kind: string; n: number }>('count', { file: rawFile });
    if (info.kind === 'pdf') {
      const pdfBlobs = await extractPdfBlobs(rawFile);
      blobsToIngest.push(
        ...pdfBlobs.map((b) => ({ blob: b, kind: 'jpeg', index: 0, crop: false }))
      );
    } else if (info.kind === 'svg') {
      const b = await rasterizeSvg(rawFile);
      blobsToIngest.push({ blob: b, kind: 'jpeg', index: 0, crop: false });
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
  }

  let done = 0;
  const processed = await runPool(blobsToIngest, POOL_SIZE, async (item) => {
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
      side: 3600,
      hint: options?.hint ?? null,
      filter: prefs.defaultFilter || undefined,
      maxSide: prefs.maxSide,
    });
    done++;
    options?.onProgress?.(done, blobsToIngest.length);
    return res;
  });

  const created: ScanPageRecord[] = [];
  const newIds: string[] = [];
  const now = Date.now();

  for (const res of processed) {
    const pageId = createId('pg');
    const page: ScanPageRecord = {
      id: pageId,
      docId,
      createdAt: now,
      updatedAt: now,
      width: res.w,
      height: res.h,
      origW: res.origW,
      origH: res.origH,
      corners: res.quad || FULL_QUAD,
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
    created.push(page);
    newIds.push(pageId);
  }

  const doc = await db.scanDocs.get(docId);
  if (doc) {
    await db.scanDocs.update(docId, {
      pageIds: [...doc.pageIds, ...newIds],
      updatedAt: Date.now(),
    });
  }

  return created;
}

export function specFromPage(page: ScanPageRecord): ProcessSpec {
  const isFull = isFullQuad(page.corners as Quad);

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
