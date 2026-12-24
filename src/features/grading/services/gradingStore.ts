import {
  db,
  getSetting,
  putSetting,
  listClasses,
  saveClass,
  type ClassRecord,
} from '../../../lib/storage/db';
import {
  AI_MAX_IMAGES,
  askAi,
  buildCopyPrompt,
  buildExamPrompt,
  buildGradePrompt,
  RUBRIC_PROMPT,
  type AiError,
} from '../../../lib/ai';
import * as C from '../core/core';
import * as S from '../core/sheet';
import type { OmrThresholds } from '../core/omr';
import { pdfPages, planPages, readDocxText } from './export';
import {
  DEFAULT_GRADING_CONFIG,
  type ClassView,
  type EssayResult,
  type ExamRecord,
  type GradingConfig,
  type OmrScanResult,
  type PaperExtraPage,
  type PaperRecord,
  type RubricQuestion,
} from '../core/types';

// ============================================================
// ClassRecord -> ClassView bridge (shared with Settings)
// ============================================================

export function toClassView(rec: ClassRecord): ClassView {
  return {
    id: rec.id,
    name: rec.name,
    schoolYear: rec.schoolYear,
    students: rec.students.map((st, idx) => ({
      id: `${rec.id}_hs_${idx}`,
      stt: idx + 1,
      sbd: st.sbd,
      name: st.name,
      birth: '',
    })),
  };
}

export async function loadClassViews(): Promise<ClassView[]> {
  const rows = await listClasses();
  return rows.map(toClassView);
}

// ============================================================
// Dexie CRUD for Exams, Papers, Photos, Grading Config
// ============================================================

export async function loadGradingConfig(): Promise<GradingConfig> {
  return getSetting<GradingConfig>('grading-config', DEFAULT_GRADING_CONFIG);
}

export async function saveGradingConfig(cfg: Partial<GradingConfig>): Promise<GradingConfig> {
  const cur = await loadGradingConfig();
  const next: GradingConfig = { ...cur, ...cfg };
  await putSetting('grading-config', next);
  return next;
}

export async function listExams(): Promise<ExamRecord[]> {
  const rows = await db.exams.orderBy('updatedAt').reverse().toArray();
  return rows.map((r) => r.data as unknown as ExamRecord);
}

export async function saveExam(exam: ExamRecord): Promise<ExamRecord> {
  await db.exams.put({
    id: exam.id,
    data: exam as unknown as Record<string, unknown>,
    updatedAt: Date.now(),
  });
  return exam;
}

export async function deleteExam(examId: string): Promise<void> {
  const papers = await listPapersByExam(examId);
  await db.transaction('rw', [db.exams, db.papers, db.gradePhotos], async () => {
    await db.exams.delete(examId);
    for (const p of papers) {
      await deletePaperPhotosInTx(p);
      await db.papers.delete(p.id);
    }
  });
}

export async function listPapersByExam(examId: string): Promise<PaperRecord[]> {
  const rows = await db.papers.where('examId').equals(examId).toArray();
  return rows
    .map((r) => r.data as unknown as PaperRecord)
    .sort((a, b) => (b.at || 0) - (a.at || 0));
}

export async function savePaper(paper: PaperRecord): Promise<PaperRecord> {
  await db.papers.put({
    id: paper.id,
    examId: paper.examId,
    data: paper as unknown as Record<string, unknown>,
    updatedAt: Date.now(),
  });
  return paper;
}

async function deletePaperPhotosInTx(paper: PaperRecord): Promise<void> {
  const keys = [`${paper.id}_f`];
  for (const g of C.pagesOf(paper)) {
    keys.push(`${paper.id}_b${g.n}`);
  }
  await db.gradePhotos.bulkDelete(keys);
}

export async function deletePaper(paper: PaperRecord): Promise<void> {
  await db.transaction('rw', [db.papers, db.gradePhotos], async () => {
    await deletePaperPhotosInTx(paper);
    await db.papers.delete(paper.id);
  });
}

export async function putGradePhoto(id: string, blob: Blob): Promise<void> {
  await db.gradePhotos.put({ id, blob, updatedAt: Date.now() });
}

export async function getGradePhoto(id: string): Promise<Blob | null> {
  const rec = await db.gradePhotos.get(id);
  return rec ? rec.blob : null;
}

// ============================================================
// Image Utilities
// ============================================================

export async function blobToImageData(blob: Blob): Promise<ImageData> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth;
    canvas.height = img.naturalHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, canvas.width, canvas.height);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Không mở được ảnh.'));
    img.src = src;
  });
}

export function imageDataToCanvas(img: {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d')!;
  const idata = new ImageData(new Uint8ClampedArray(img.data), img.width, img.height);
  ctx.putImageData(idata, 0, 0);
  return c;
}

export function canvasToJpegBlob(canvas: HTMLCanvasElement, quality = 0.84): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh JPEG.'))),
      'image/jpeg',
      quality
    );
  });
}

export async function downscaleImageBlob(blob: Blob, maxSide = 1800, quality = 0.88): Promise<Blob> {
  const url = URL.createObjectURL(blob);
  try {
    const img = await loadImage(url);
    const k = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k);
    c.height = Math.round(img.naturalHeight * k);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(img, 0, 0, c.width, c.height);
    return await canvasToJpegBlob(c, quality);
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ============================================================
// OMR Web Worker RPC Bridge
// ============================================================

interface PendingRpc {
  resolve: (value: unknown) => void;
  reject: (err: Error) => void;
}

class OmrWorkerClient {
  private worker: Worker | null = null;
  private seq = 1;
  private pending = new Map<number, PendingRpc>();
  public ready = false;

  private ensureWorker(): Worker {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/omr.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = (ev: MessageEvent) => {
        const { id, ok, result, error } = ev.data;
        const job = this.pending.get(id);
        if (!job) return;
        this.pending.delete(id);
        if (ok) {
          this.ready = true;
          job.resolve(result);
        } else {
          job.reject(new Error(error || 'Lỗi đọc phiếu OMR.'));
        }
      };
      this.worker.onerror = (ev) => {
        const err = new Error(ev.message || 'Worker OMR gặp sự cố.');
        for (const [, job] of this.pending) job.reject(err);
        this.pending.clear();
        this.worker?.terminate();
        this.worker = null;
        this.ready = false;
      };
    }
    return this.worker;
  }

  public init(): Promise<void> {
    const worker = this.ensureWorker();
    const id = this.seq++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, {
        resolve: () => resolve(),
        reject,
      });
      worker.postMessage({ id, type: 'init' });
    });
  }

  public async scanImageData(
    img: ImageData,
    th?: Partial<OmrThresholds>
  ): Promise<OmrScanResult> {
    const worker = this.ensureWorker();
    const id = this.seq++;
    const copy = new Uint8ClampedArray(img.data);
    const buffer = copy.buffer;
    const raw = (await new Promise<unknown>((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage(
        { id, type: 'scan', image: { width: img.width, height: img.height, buffer }, th },
        [buffer]
      );
    })) as Omit<OmrScanResult, 'warped'> & {
      warped?: { width: number; height: number; buffer: ArrayBuffer };
    };

    const { warped, ...rest } = raw;
    if (warped) {
      return {
        ...rest,
        warped: {
          width: warped.width,
          height: warped.height,
          data: new Uint8ClampedArray(warped.buffer),
        },
      };
    }
    return rest;
  }
}

export const omrClient = new OmrWorkerClient();

export interface ScannedSheetPhoto {
  result: OmrScanResult;
  warpedBlob: Blob | null;
}

export async function scanPhotoFile(
  file: Blob,
  th?: Partial<OmrThresholds>
): Promise<ScannedSheetPhoto> {
  const imgData = await blobToImageData(file);
  const result = await omrClient.scanImageData(imgData, th);
  let warpedBlob: Blob | null = null;
  if (result.ok && result.warped) {
    const canvas = imageDataToCanvas(result.warped);
    warpedBlob = await canvasToJpegBlob(canvas, 0.82);
    delete result.warped;
  }
  return { result, warpedBlob };
}

// ============================================================
// Multi-page Grouping & Paper Creation
// ============================================================

export interface BatchScanItem {
  id: string;
  file: File;
  thumbUrl: string;
  kind: 'front' | 'back' | 'x1' | 'x2' | 'loi' | '';
  scanned?: ScannedSheetPhoto;
}

export interface BatchStudentGroup {
  front: BatchScanItem | null;
  items: Array<{ item: BatchScanItem; index: number }>;
  warning: string;
}

export function groupBatchItems(items: BatchScanItem[]): BatchStudentGroup[] {
  const out: BatchStudentGroup[] = [];
  items.forEach((item, i) => {
    if (item.kind === 'front' || !out.length) {
      out.push({ front: item.kind === 'front' ? item : null, items: [], warning: '' });
    }
    out[out.length - 1].items.push({ item, index: i + 1 });
  });
  out.forEach((g) => {
    const ks = g.items.map((y) => y.item.kind);
    const backs = ks.filter((v) => v === 'back').length;
    g.warning =
      !g.front && ks[0]
        ? 'Không có mặt trước ở đầu.'
        : backs > 1
          ? 'Có hai mặt sau, có thể thiếu mặt trước của một em.'
          : '';
  });
  return out;
}

export function needEssay(paper: PaperRecord, exam: ExamRecord): boolean {
  const key = C.keyOf(exam, paper.code || paper.made?.s || '');
  return Boolean(key && C.rubricOf(exam, key.code).length);
}

export function nextExtraSheetNumber(paper: PaperRecord): number {
  const used = new Set(C.pagesOf(paper).map((g) => g.to || 0));
  for (let i = 1; i <= S.MAX_THEM; i++) {
    if (!used.has(i)) return i;
  }
  return used.size + 1;
}

export async function attachExtraPageToPaper(
  paper: PaperRecord,
  pageInfo: Omit<PaperExtraPage, 'n'>,
  blob: Blob,
  soft?: boolean
): Promise<PaperRecord> {
  const pages = C.pagesOf(paper);
  const nextN = pages.reduce((m, g) => Math.max(m, g.n), 0) + 1;
  const nextPg: PaperExtraPage[] = [...pages.map(({ k, n, to, f, sbd }) => ({ k, n, to, f, sbd })), { ...pageInfo, n: nextN }];
  await putGradePhoto(`${paper.id}_b${nextN}`, blob);
  const updated: PaperRecord = {
    ...paper,
    pg: nextPg,
    pages: nextPg.length,
    soft: paper.soft || soft,
    rev: (paper.rev || 0) + 1,
    tl:
      paper.tl?.st === 'wait' || paper.tl?.st === 'done' || paper.tl?.st === 'error'
        ? { st: 'pending' }
        : paper.tl,
  };
  await savePaper(updated);
  return updated;
}

export async function ingestScannedBatch(params: {
  items: Array<{ file: File; preScanned?: ScannedSheetPhoto }>;
  exam: ExamRecord;
  cls: ClassView | null;
  existingPapers: PaperRecord[];
  th: Partial<OmrThresholds>;
  onProgress?: (current: number, total: number) => void;
}): Promise<{ createdOrUpdated: PaperRecord[]; errors: string[] }> {
  const { items, exam, cls, th, onProgress } = params;
  const classId = cls ? cls.id : '';
  const allPapers = [...params.existingPapers];
  const touched = new Map<string, PaperRecord>();
  const errors: string[] = [];
  let waitingId = '';
  let lastId = '';
  let extraState: { id: string; to: number } | null = null;

  const findPaper = (id: string) => allPapers.find((p) => p.id === id) || null;
  const releaseWaiting = async () => {
    if (!waitingId) return;
    const p = findPaper(waitingId);
    if (p && p.tl?.st === 'wait') {
      p.tl = { st: 'pending' };
      await savePaper(p);
      touched.set(p.id, p);
    }
    waitingId = '';
  };

  for (let i = 0; i < items.length; i++) {
    onProgress?.(i + 1, items.length);
    const idx = i + 1;
    try {
      const { result: r, warpedBlob: blob } =
        items[i].preScanned || (await scanPhotoFile(items[i].file, th));
      if (!r.ok || !blob) {
        errors.push(
          `Ảnh ${idx}: không thấy đủ các ô vuông đen ở mép phiếu. Chụp thẳng từ trên xuống, lấy trọn 4 góc, tránh bóng tay.`
        );
        continue;
      }
      const soft = (r.sharp ?? 100) < 60;
      if (r.side === 'front') {
        await releaseWaiting();
        extraState = null;
        const p: PaperRecord = {
          id: C.uid(),
          examId: exam.id,
          classId,
          at: Date.now() + i,
          sbd: r.sbd || { s: '', f: '' },
          made: r.made || { s: '', f: '' },
          tn: (r.tn || []).slice(0, S.MAX_TN),
          ds: r.ds || [],
          ov: {},
          ok: {},
          pages: 0,
          pg: [],
          sharp: r.sharp,
          small: r.small,
          soft,
          tl: { st: 'none' },
        };
        if (needEssay(p, exam)) {
          p.tl = { st: exam.oneSide ? 'pending' : 'wait' };
        }
        await putGradePhoto(`${p.id}_f`, blob);
        await savePaper(p);
        allPapers.push(p);
        touched.set(p.id, p);
        lastId = p.id;
        waitingId = p.tl?.st === 'wait' ? p.id : '';
      } else {
        const isHere = (p: PaperRecord | null): p is PaperRecord =>
          Boolean(p && p.examId === exam.id && p.classId === classId);
        const near = [findPaper(waitingId), findPaper(lastId)].find(isHere) || null;

        if (r.side === 'back') {
          if (near && C.pagesOf(near).some((g) => g.k === 'b')) {
            errors.push(
              `Ảnh ${idx} là mặt sau, nhưng bài vừa rồi đã có mặt sau. Có thể thầy cô quên chụp mặt trước của bài tiếp theo.`
            );
            continue;
          }
          if (!near) {
            errors.push(
              `Ảnh ${idx} là mặt sau nhưng chưa có mặt trước đi kèm. Hãy chụp mặt trước trước.`
            );
            continue;
          }
          extraState = null;
          const up = await attachExtraPageToPaper(near, { k: 'b' }, blob, soft);
          const pos = allPapers.findIndex((x) => x.id === up.id);
          if (pos >= 0) allPapers[pos] = up;
          touched.set(up.id, up);
          if (waitingId === up.id) waitingId = '';
        } else if (r.side === 'x1') {
          const idNorm = C.normId(r.sbd?.s || '');
          const clear = Boolean(idNorm && !/\?/.test(idNorm));
          const same = (p: PaperRecord) => {
            const st = C.studentOf(p, cls);
            return C.normId(p.sbd?.s) === idNorm || (st && C.normId(st.sbd) === idNorm);
          };
          const mine = clear
            ? near && same(near)
              ? near
              : allPapers.filter((p) => isHere(p) && same(p)).pop() || null
            : null;
          if (clear && !r.sbd?.f && !mine) {
            errors.push(
              `Ảnh ${idx} là tờ làm thêm của SBD ${r.sbd?.s}, nhưng chưa có phiếu chính của em này.`
            );
            continue;
          }
          const target = mine || near;
          if (!target) {
            errors.push(
              `Ảnh ${idx} là tờ làm thêm chưa rõ SBD và chưa có phiếu chính trước đó.`
            );
            continue;
          }
          const to = r.to || nextExtraSheetNumber(target);
          const up = await attachExtraPageToPaper(
            target,
            { k: 'x1', to, f: mine ? '' : 'sbd', sbd: r.sbd?.s },
            blob,
            soft
          );
          const pos = allPapers.findIndex((x) => x.id === up.id);
          if (pos >= 0) allPapers[pos] = up;
          touched.set(up.id, up);
          extraState = { id: up.id, to };
        } else if (r.side === 'x2') {
          const target = extraState ? findPaper(extraState.id) : null;
          if (
            !isHere(target) ||
            C.pagesOf(target).some((g) => g.k === 'x2' && g.to === extraState?.to)
          ) {
            errors.push(
              `Ảnh ${idx} là mặt sau tờ làm thêm nhưng chưa chụp mặt trước của tờ làm thêm đó.`
            );
            continue;
          }
          const up = await attachExtraPageToPaper(
            target,
            { k: 'x2', to: extraState!.to },
            blob,
            soft
          );
          const pos = allPapers.findIndex((x) => x.id === up.id);
          if (pos >= 0) allPapers[pos] = up;
          touched.set(up.id, up);
        }
      }
    } catch (err) {
      const msg = (err as { vi?: string; message?: string })?.vi || (err as Error)?.message;
      errors.push(msg || `Không xử lý được ảnh ${idx}.`);
    }
  }

  await releaseWaiting();
  return { createdOrUpdated: [...touched.values()], errors };
}

// ============================================================
// AI Exam & Rubric Import
// ============================================================

const isPDF = (f: File) => /\.pdf$/i.test(f.name) || f.type === 'application/pdf';
const isDocx = (f: File) => /\.docx$/i.test(f.name);
const isImg = (f: File) => /^image\//.test(f.type);

async function readSourcePages(
  files: File[],
  onProgress?: (msg: string) => void,
  maxPages = 30
): Promise<Array<{ text: string; blob: Blob | null }>> {
  const out: Array<{ text: string; blob: Blob | null }> = [];
  for (const f of files) {
    if (isPDF(f)) {
      const pages = await pdfPages(
        f,
        (i, n) => onProgress?.(`Đang mở trang ${i}/${n} của ${f.name}...`),
        maxPages
      );
      out.push(...pages);
    } else if (isDocx(f)) {
      onProgress?.(`Đang đọc tệp Word ${f.name}...`);
      out.push({ text: await readDocxText(f), blob: null });
    } else if (isImg(f)) {
      onProgress?.(`Đang chuẩn bị ảnh ${f.name}...`);
      out.push({ text: '', blob: await downscaleImageBlob(f, 1600, 0.88) });
    } else {
      throw {
        vi: /\.doc$/i.test(f.name)
          ? 'Tệp .doc đời cũ chưa đọc được. Mở bằng Word rồi lưu thành .docx hoặc PDF.'
          : 'Chỉ hỗ trợ tệp PDF, Word (.docx) hoặc ảnh.',
      };
    }
  }
  return out;
}

export async function importExamWithAi(
  files: File[],
  cfg: GradingConfig,
  onProgress?: (msg: string) => void,
  existing?: ExamRecord | null
): Promise<{ exam: ExamRecord; notes: string[]; multi: boolean }> {
  const pages = await readSourcePages(files, onProgress, 30);
  if (!pages.length) throw { vi: 'Tệp tải lên không có nội dung.' };

  const plan = planPages(
    pages.map((p) => ({ text: p.text, blob: p.blob || new Blob() })),
    AI_MAX_IMAGES
  );
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const passA: Array<Record<string, any>> = [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const passB: Array<Record<string, any>> = [];

  for (let i = 0; i < plan.length; i++) {
    onProgress?.(
      plan.length > 1
        ? `AI đang đọc đáp án và thang điểm (phần ${i + 1}/${plan.length})...`
        : 'AI đang đọc đáp án và dựng khung điểm...'
    );
    const prompt = buildExamPrompt(plan[i].text, i + 1, plan.length);
    const imgs = plan[i].pages
      .map((idx) => pages[idx].blob)
      .filter((b): b is Blob => Boolean(b));
    const calls = cfg.doublePass ? [askAi(prompt, imgs), askAi(prompt, imgs)] : [askAi(prompt, imgs)];
    const settled = await Promise.allSettled(calls);
    const ok = settled
      .filter(
        (r): r is PromiseFulfilledResult<Record<string, unknown>> =>
          r.status === 'fulfilled' && Boolean(r.value) && typeof r.value === 'object'
      )
      .map((r) => r.value);
    if (!ok.length) {
      const firstErr = settled.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      throw firstErr?.reason || { vi: 'AI trả lời không đúng mẫu, vui lòng thử lại.' };
    }
    passA.push(ok[0]);
    if (ok[1]) passB.push(ok[1]);
  }

  const partA = passA.length > 1 ? C.joinParts(passA) : passA[0];
  const partB = passB.length ? (passB.length > 1 ? C.joinParts(passB) : passB[0]) : null;
  const built = C.buildExam(partA, partB, existing || undefined);
  return { exam: built.exam, notes: built.notes, multi: Boolean(built.exam.multi) };
}

export async function importRubricWithAi(
  files: File[],
  onProgress?: (msg: string) => void
): Promise<RubricQuestion[]> {
  const pages = await readSourcePages(files, onProgress, 12);
  const imgs = pages.map((p) => p.blob).filter((b): b is Blob => Boolean(b)).slice(0, AI_MAX_IMAGES);
  const text = pages.map((p) => p.text).filter(Boolean).join('\n\n');
  onProgress?.('AI đang tách hướng dẫn chấm tự luận...');
  const prompt = text ? `${RUBRIC_PROMPT}\n\nNỘI DUNG:\n"""\n${text.slice(0, 40000)}\n"""` : RUBRIC_PROMPT;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const res = await askAi<{ cau?: Array<Record<string, any>> }>(prompt, imgs);
  const cau = Array.isArray(res?.cau) ? res.cau : [];
  if (!cau.length) {
    throw { vi: 'Không tìm thấy câu tự luận nào trong tài liệu.' };
  }
  return cau.map((c, idx) => ({
    so: String(c.so || idx + 1),
    kt: String(c.kien_thuc || '').trim(),
    y: (Array.isArray(c.y) ? c.y : []).map((y: Record<string, unknown>, j: number) => ({
      id: C.uid() + j,
      mota: String(y.noi_dung || y.mota || '').trim(),
      diem: Math.max(0, Number(y.diem) || 0),
    })),
  }));
}

// ============================================================
// AI Essay Grading Engine (Preserves split/copy-first/doublePass)
// ============================================================

async function buildEssayImages(paper: PaperRecord): Promise<{
  imgs: Blob[];
  labels: string[];
  hasBack: boolean;
  long: boolean;
  meta: Array<{ n: number; x: number; y: number; w: number; h: number }>;
}> {
  const pages = [
    ...(paper.loose
      ? []
      : [{ id: `${paper.id}_f`, box: S.ESSAY.front as { x: number; y: number; w: number; h: number } | null, name: 'trang 1', k: '' as string, n: 0 }]),
    ...C.pagesOf(paper).map((g, i) => ({
      id: `${paper.id}_b${g.n}`,
      box: (g.side && S.ESSAY[g.side] ? S.ESSAY[g.side] : null) as { x: number; y: number; w: number; h: number } | null,
      name: `trang ${i + (paper.loose ? 1 : 2)}`,
      k: g.k as string,
      n: g.n,
    })),
  ];

  const max = AI_MAX_IMAGES;
  const long = pages.length > max;
  const split = (paper.loose ? 2 * pages.length : 1 + 2 * (pages.length - 1)) <= max;
  const imgs: Blob[] = [];
  const labels: string[] = [];
  const meta: Array<{ n: number; x: number; y: number; w: number; h: number }> = [];
  let hasBack = false;

  for (const g of pages) {
    const blob = await getGradePhoto(g.id);
    if (!blob) {
      throw { vi: 'Ảnh bài này không có trên thiết bị đang mở. Chụp lại bài để chấm tự luận.' } satisfies AiError;
    }
    const url = URL.createObjectURL(blob);
    try {
      const im = await loadImage(url);
      const k = im.naturalWidth / S.W;
      const box = g.box || { x: 0, y: 0, w: S.W, h: im.naturalHeight / k };
      const half = box.h / 2 + 22;
      const cuts: Array<[{ x: number; y: number; w: number; h: number }, string]> =
        split && g.k && box.h > 500
          ? [
              [{ ...box, h: half }, ' nửa trên'],
              [{ ...box, y: box.y + box.h - half, h: half }, ' nửa dưới'],
            ]
          : [[box, '']];

      for (let i = 0; i < cuts.length; i++) {
        const [b, t] = cuts[i];
        const strip = !long && g.k === 'b' && !hasBack && i === cuts.length - 1;
        const I = S.BACK_ID;
        const c = document.createElement('canvas');
        c.width = Math.round(b.w * k);
        c.height = Math.round((b.h + (strip ? I.h + 14 : 0)) * k);
        const ctx = c.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, c.width, c.height);
        ctx.drawImage(im, b.x * k, b.y * k, b.w * k, b.h * k, 0, 0, b.w * k, b.h * k);
        if (strip) {
          ctx.drawImage(im, I.x * k, I.y * k, I.w * k, I.h * k, 20 * k, (b.h + 8) * k, I.w * k, I.h * k);
          hasBack = true;
        }
        meta.push({ n: g.n, x: b.x, y: b.y, w: b.w, h: c.height / k });
        imgs.push(await canvasToJpegBlob(c, 0.88));
        labels.push(g.name + t + (strip ? ' (kèm ô số báo danh)' : ''));
      }
    } finally {
      URL.revokeObjectURL(url);
    }
  }
  return { imgs, labels, hasBack, long, meta };
}

async function copyLongEssayPages(
  imgs: Blob[],
  labels: string[]
): Promise<{ text: string; lines: Array<{ anh: number; box_2d?: number[] }> }> {
  const max = AI_MAX_IMAGES;
  const out: string[] = [];
  const lines: Array<{ anh: number; box_2d?: number[] }> = [];
  for (let i = 0; i < imgs.length; i += max) {
    const L = labels.slice(i, i + max);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const r = await askAi<{ trang?: Array<Record<string, any>> }>(
      buildCopyPrompt(L),
      imgs.slice(i, i + max)
    );
    if (!r || !Array.isArray(r.trang) || r.trang.length !== L.length) {
      throw { vi: 'AI chép thiếu trang của bài dài, bấm chấm lại.' } satisfies AiError;
    }
    r.trang.forEach((t, k) => {
      const dongs: Array<{ chep?: string; box_2d?: number[] }> =
        t && Array.isArray(t.dong)
          ? t.dong
          : String((t && t.chep) || '')
              .split('\n')
              .map((chep) => ({ chep }));
      const body = dongs
        .filter((d) => d && d.chep)
        .map((d) => `#${lines.push({ anh: i + k + 1, box_2d: d.box_2d })} ${d.chep}`)
        .join('\n');
      out.push(`[${L[k]}]\n${body}`);
    });
  }
  return { text: out.join('\n\n'), lines };
}

export async function gradeEssayForPaper(
  paper: PaperRecord,
  exam: ExamRecord,
  cfg: GradingConfig
): Promise<EssayResult> {
  const key = C.keyOf(exam, paper.code || paper.made?.s || '');
  if (!key) return { st: 'hold' };
  const rb = C.rubricOf(exam, key.code);
  if (!rb.length) return { st: 'none' };

  const { imgs, labels, hasBack, long, meta } = await buildEssayImages(paper);

  const runOnce = async () => {
    if (!long) {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return askAi<Record<string, any>>(
        buildGradePrompt(exam, rb, cfg.step, labels, hasBack, '', Boolean(paper.loose)),
        imgs
      );
    }
    const copied = await copyLongEssayPages(imgs, labels);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const res = await askAi<Record<string, any>>(
      buildGradePrompt(exam, rb, cfg.step, labels, false, copied.text, Boolean(paper.loose)),
      []
    );
    if (res) res.dongChep = copied.lines;
    return res;
  };

  const rs = await Promise.allSettled(cfg.doublePass ? [runOnce(), runOnce()] : [runOnce()]);
  const good = rs
    .filter(
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (r): r is PromiseFulfilledResult<Record<string, any>> =>
        r.status === 'fulfilled' && Boolean(r.value) && Array.isArray(r.value.cau)
    )
    .map((r) => r.value);

  if (!good.length) {
    const rej = rs.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
    throw rej?.reason || ({ vi: 'AI trả lời không đúng mẫu, bấm chấm lại.' } satisfies AiError);
  }

  const merged = C.mergeTL(rb, good[0], good[1] || null, cfg.step);
  const tl = C.placeTL(merged, meta, good[0].dongChep) as EssayResult;
  if (cfg.doublePass && good.length < 2) tl.one = true;
  if (long) {
    tl.co = tl.co || [];
    tl.co.push('dai');
  }
  if (hasBack && !C.checkBack(paper.sbd?.s || '', String(good[0].sbd_mat_sau || ''))) {
    tl.co = tl.co || [];
    tl.co.push('matsau');
    tl.sbdSau = String(good[0].sbd_mat_sau || '').slice(0, 12);
  }
  return tl;
}

// ============================================================
// Demo Data Generator (offline-ready test with real OMR scan)
// ============================================================

async function renderSvgToBlob(svgText: string): Promise<Blob> {
  const url = URL.createObjectURL(new Blob([svgText], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const im = await loadImage(url);
    const c = document.createElement('canvas');
    c.width = S.W * 2;
    c.height = S.H * 2;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(im, 0, 0, c.width, c.height);
    return await canvasToJpegBlob(c, 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function createDemoSession(cfg: GradingConfig): Promise<{
  cls: ClassView;
  exam: ExamRecord;
  papers: PaperRecord[];
}> {
  const existingClasses = await listClasses();
  let clsRec = existingClasses.find((c) => c.id === 'demo-lop');
  if (!clsRec) {
    clsRec = await saveClass({
      id: 'demo-lop',
      name: 'Lớp 8A1 (Mẫu)',
      schoolYear: '2025 - 2026',
      students: [
        { sbd: '000001', name: 'Nguyễn Minh Anh' },
        { sbd: '000002', name: 'Trần Quốc Bảo' },
        { sbd: '000003', name: 'Lê Thu Cúc' },
        { sbd: '000004', name: 'Phạm Gia Duy' },
        { sbd: '000005', name: 'Võ Ngọc Hân' },
      ],
      updatedAt: Date.now(),
    });
  }

  const existingExams = await listExams();
  let exam = existingExams.find((e) => e.id === 'demo-de');
  if (!exam) {
    exam = await saveExam({
      id: 'demo-de',
      demo: true,
      name: 'Kiểm tra giữa kì I (Mẫu)',
      subject: 'Toán 8',
      date: new Date().toLocaleDateString('vi-VN'),
      nTN: 12,
      nDS: 2,
      pTN: 0.25,
      pDS: 0.25,
      oneSide: true,
      codes: [
        {
          code: '101',
          tn: 'BADCABDCCABD',
          ds: ['ĐSĐS', 'SĐĐS'],
        },
      ],
      rubrics: {
        '*': [
          {
            so: '1',
            kt: 'Giải phương trình bậc nhất',
            y: [
              { id: 'd1a', mota: 'Giải phương trình 2x + 3 = 11. Chuyển vế: 2x = 8', diem: 1 },
              { id: 'd1b', mota: 'Tìm được x = 4 và kết luận nghiệm', diem: 1 },
            ],
          },
          {
            so: '2',
            kt: 'Bài toán phần trăm thực tế',
            y: [
              { id: 'd2a', mota: 'Tính số tiền giảm giá 20% của 150.000đ = 30.000đ', diem: 1.5 },
              { id: 'd2b', mota: 'Tính giá sau giảm 150.000 − 30.000 = 120.000đ', diem: 1.5 },
            ],
          },
        ],
      },
    });
  }

  const existingPapers = await listPapersByExam(exam.id);
  const clsView = toClassView(clsRec);
  if (existingPapers.length > 0) {
    return { cls: clsView, exam, papers: existingPapers };
  }

  // Render 3 realistic filled sheets and run real OMR scanner on them
  const makeDots = (tn: string, ds: string[]) => {
    const dots: Array<{ x: number; y: number; r?: number; c?: string; a?: number }> = [];
    for (let q = 0; q < tn.length; q++) {
      const idx = C.LETTER.indexOf(tn[q] as (typeof C.LETTER)[number]);
      if (idx >= 0) dots.push({ ...S.tn(q, idx), r: S.R - 1 });
    }
    for (let q = 0; q < ds.length; q++) {
      for (let y = 0; y < 4; y++) {
        const idx = C.DS.indexOf(ds[q][y] as (typeof C.DS)[number]);
        if (idx >= 0) dots.push({ ...S.ds(q, y, idx), r: S.R - 1 });
      }
    }
    return dots;
  };
  const makeHand = (lines: string[]) =>
    lines.map((t, idx) => ({ x: 64, y: 610 + idx * 28, t, s: 14 }));

  const samples: Array<{ sbd: string; fill: S.SheetFillOptions }> = [
    {
      sbd: '000001',
      fill: {
        name: 'Nguyễn Minh Anh',
        className: clsRec.name,
        subject: exam.subject,
        test: exam.name,
        sbd: '000001',
        made: '101',
        dots: makeDots('BADCABDCCABD', ['ĐSĐS', 'SĐĐS']),
        hand: makeHand([
          'Câu 1: 2x + 3 = 11',
          '       2x = 11 - 3 = 8',
          '       x = 4. Vậy nghiệm là x = 4.',
          '',
          'Câu 2: Số tiền được giảm: 150 000 x 20% = 30 000 đồng.',
          '       Giá sau khi giảm: 150 000 - 30 000 = 120 000 đồng.',
        ]),
      },
    },
    {
      sbd: '000002',
      fill: {
        name: 'Trần Quốc Bảo',
        className: clsRec.name,
        subject: exam.subject,
        test: exam.name,
        sbd: '000002',
        made: '101',
        dots: makeDots('BADCABDCBABD', ['ĐSĐĐ', 'SĐĐS']),
        hand: makeHand([
          'Câu 1: 2x + 3 = 11 => 2x = 14 => x = 7.',
          'Câu 2: Giảm 20% là 30 000 đồng. Còn 120 000 đồng.',
        ]),
      },
    },
    {
      sbd: '000003',
      fill: {
        name: 'Lê Thu Cúc',
        className: clsRec.name,
        subject: exam.subject,
        test: exam.name,
        sbd: '000003',
        made: '101',
        dots: makeDots('BAACABDCCAB ', ['ĐSĐS', 'SSĐS']),
        hand: makeHand([
          'Câu 1: 2x = 8 => x = 4.',
          'Câu 2: Em chưa làm kịp.',
        ]),
      },
    },
  ];

  const created: PaperRecord[] = [];
  for (let i = 0; i < samples.length; i++) {
    const svg = S.svg('front', samples[i].fill);
    const rawBlob = await renderSvgToBlob(svg);
    const { result, warpedBlob } = await scanPhotoFile(rawBlob, {
      full: cfg.full,
      faint: cfg.faint,
    });
    if (result.ok && warpedBlob) {
      const p: PaperRecord = {
        id: C.uid(),
        examId: exam.id,
        classId: clsView.id,
        at: Date.now() + i,
        sbd: result.sbd || { s: samples[i].sbd, f: '' },
        made: result.made || { s: '101', f: '' },
        tn: (result.tn || []).slice(0, S.MAX_TN),
        ds: result.ds || [],
        ov: {},
        ok: {},
        pages: 0,
        pg: [],
        sharp: result.sharp,
        small: result.small,
        tl: { st: 'pending' },
      };
      await putGradePhoto(`${p.id}_f`, warpedBlob);
      await savePaper(p);
      created.push(p);
    }
  }

  return { cls: clsView, exam, papers: created };
}
