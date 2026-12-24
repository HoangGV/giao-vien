import * as ort from 'onnxruntime-web/wasm';
import { glance, locate, type CornerRunner } from '../core/locate';
import { FILTER_FOR, guessKind, type ScanKind } from '../core/kind';
import { outputSize, rotate90, warp } from '../core/warp';
import { applyFilter, FILTERS } from '../core/filters';
import { BLURRY, pageSharp } from '../core/sharp';
import { drawMarks, type ScanMark } from '../core/marks';
import { decode, draw, sniff, tiffPages, type SniffedKind } from '../core/decode';
import type { Point2D, Quad } from '../core/geometry';

export interface ProcessSpec {
  kind: ScanKind;
  quad: Quad | null;
  rot: number;
  filter: string;
  brightness: number;
  contrast: number;
  marks: ScanMark[];
}

const free = (c: OffscreenCanvas) => {
  c.width = c.height = 0;
};
const jpeg = (c: OffscreenCanvas, quality: number) =>
  c.convertToBlob({ type: 'image/jpeg', quality });

const toPx = (q: Point2D[], w: number, h: number): Quad =>
  q.map((p) => [p[0] * w, p[1] * h]) as Quad;
const toFrac = (q: Point2D[], w: number, h: number): Quad =>
  q.map((p) => [p[0] / w, p[1] / h]) as Quad;

const trim = (q: Quad): Quad => {
  const c: Point2D = [
    q.reduce((s, p) => s + p[0], 0) / 4,
    q.reduce((s, p) => s + p[1], 0) / 4,
  ];
  return q.map((p) => [
    c[0] + (p[0] - c[0]) * 0.992,
    c[1] + (p[1] - c[1]) * 0.992,
  ]) as Quad;
};

function canvasFrom(data: Uint8ClampedArray, w: number, h: number): OffscreenCanvas {
  const c = new OffscreenCanvas(w, h);
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('Không tạo được ngữ cảnh 2D');
  // Avoid redundant full-buffer copy when data is already a tightly-packed ArrayBuffer
  const isTightArrayBuffer =
    data.buffer instanceof ArrayBuffer &&
    data.byteOffset === 0 &&
    data.byteLength === w * h * 4;
  const imgData = isTightArrayBuffer
    ? new ImageData(data as Uint8ClampedArray<ArrayBuffer>, w, h)
    : (() => {
        const copy = new Uint8ClampedArray(w * h * 4);
        copy.set(data);
        return new ImageData(copy, w, h);
      })();
  ctx.putImageData(imgData, 0, 0);
  return c;
}

/**
 * Fast Laplacian focus score on a small live-preview RGBA frame (< 0.5 ms on 320px).
 * Higher values indicate sharper, better-focused text/edges.
 */
function quickFocusScore(rgba: Uint8ClampedArray, w: number, h: number): number {
  let sum = 0;
  let sumSq = 0;
  let count = 0;
  const step = 2;
  const row = w * 4;
  for (let y = 2; y < h - 2; y += step) {
    for (let x = 2; x < w - 2; x += step) {
      const i = y * row + x * 4;
      const c = (rgba[i] * 77 + rgba[i + 1] * 150 + rgba[i + 2] * 29) >> 8;
      const u = (rgba[i - row] * 77 + rgba[i - row + 1] * 150 + rgba[i - row + 2] * 29) >> 8;
      const d = (rgba[i + row] * 77 + rgba[i + row + 1] * 150 + rgba[i + row + 2] * 29) >> 8;
      const l = (rgba[i - 4] * 77 + rgba[i - 3] * 150 + rgba[i - 2] * 29) >> 8;
      const r = (rgba[i + 4] * 77 + rgba[i + 5] * 150 + rgba[i + 6] * 29) >> 8;
      const lap = u + d + l + r - 4 * c;
      sum += lap;
      sumSq += lap * lap;
      count++;
    }
  }
  if (!count) return 0;
  const mean = sum / count;
  return sumSq / count - mean * mean;
}

// Corner model (DocAligner LCNet, Apache-2.0) running locally via ONNX Runtime Web
let modelPromise: Promise<CornerRunner | null> | null = null;

function loadModel(): Promise<CornerRunner | null> {
  if (!modelPromise) {
    modelPromise = (async () => {
      ort.env.wasm.numThreads = 1;
      ort.env.wasm.wasmPaths = `${self.location.origin}/ort/`;
      ort.env.logLevel = 'error';
      const r = await fetch(`${self.location.origin}/models/page-corners.onnx`);
      if (!r.ok) throw new Error('Thiếu tệp mô hình nhận diện góc trang');
      const session = await ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()), {
        executionProviders: ['wasm'],
      });
      const runner: CornerRunner = async (x: Float32Array) => {
        const res = await session.run({
          [session.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 256, 256]),
        });
        const out = res[session.outputNames[0]].data as Float32Array;
        return out.slice();
      };
      return runner;
    })().catch((e: unknown) => {
      console.warn('Corner model fallback to edge finder:', e);
      self.setTimeout(() => {
        modelPromise = null;
      }, 30000);
      return null;
    });
  }
  return modelPromise;
}

function smallCrop(px: Uint8ClampedArray, w: number, h: number, quad: Quad | null) {
  const q = toPx(
    quad || [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    w,
    h
  );
  const [a, b]: [number, number] = quad
    ? outputSize(q, w, h, 500, 'other')
    : [Math.round((w * 500) / Math.max(w, h)), Math.round((h * 500) / Math.max(w, h))];
  return { d: warp(px, w, h, q, a, b), a, b };
}

function flatten(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  spec: ProcessSpec,
  maxSide: number
) {
  const q = toPx(
    spec.quad || [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
    ],
    sw,
    sh
  );
  const k = Math.min(1, maxSide / Math.max(sw, sh));
  const [w, h]: [number, number] = spec.quad
    ? outputSize(q, sw, sh, maxSide, spec.kind)
    : [Math.round(sw * k), Math.round(sh * k)];
  const flat = !spec.quad && w === sw && h === sh ? src : warp(src, sw, sh, q, w, h);
  return rotate90(flat, w, h, spec.rot || 0);
}

async function straighten(
  blob: Blob,
  spec: ProcessSpec,
  maxSide: number,
  decodeSide = 4000
) {
  const bmp = await decode(blob);
  const s = draw(bmp, decodeSide);
  bmp.close();
  const src = s.x.getImageData(0, 0, s.w, s.h).data;
  free(s.c);
  return flatten(src, s.w, s.h, spec, maxSide);
}

async function finish(
  { data, w, h }: { data: Uint8ClampedArray; w: number; h: number },
  spec: ProcessSpec
) {
  applyFilter(data, w, h, spec.filter, spec);
  const c = canvasFrom(data, w, h);
  const ctx = c.getContext('2d');
  if (ctx) drawMarks(ctx, w, h, spec.marks);
  // Crisp output quality (0.90) + high-DPI thumbnails (480px, 0.84)
  const p = await jpeg(c, 0.9);
  const t = draw(c, 480);
  const th = await jpeg(t.c, 0.84);
  free(c);
  free(t.c);
  return { p, t: th, w, h };
}

let cached: { key: string; data: Uint8ClampedArray; w: number; h: number } | null = null;

const ops: Record<string, (arg: any) => Promise<unknown>> = {
  async live({ data, w, h }: { data: Uint8ClampedArray; w: number; h: number }) {
    const r = await glance(data, w, h, await loadModel());
    if (!r) return null;
    const focus = quickFocusScore(data, w, h);
    return { quad: toFrac(r.quad, w, h), score: r.score, focus };
  },
  async ready() {
    return Boolean(await loadModel());
  },
  async count({ file }: { file: Blob & { name?: string } }) {
    const kind = await sniff(file);
    return { kind, n: kind === 'tiff' ? await tiffPages(file) : 1 };
  },

  /**
   * Pre-scan step: decode image once at high resolution, detect corners once via ONNX,
   * store clean original blob + fast 1400px preview blob for interactive pre-save cropping.
   */
  async prepareCrop({
    file,
    kind,
    index,
    crop,
    side = 3600,
    hint,
  }: {
    file: Blob & { name?: string };
    kind?: SniffedKind;
    index?: number;
    crop: boolean;
    side?: number;
    hint?: Quad | null;
  }) {
    const bmp = await decode(file, kind, index || 0);
    const big = Math.max(bmp.width, bmp.height) > side;
    const s = draw(bmp, side);
    bmp.close();
    const px = s.x.getImageData(0, 0, s.w, s.h).data;

    let quad: Quad | null = null;
    let check = false;
    let maybe: Quad | null = null;
    let conf = 1;

    if (crop) {
      const r = await locate(px, s.w, s.h, await loadModel());
      if (r) {
        maybe = trim(toFrac(r.quad, s.w, s.h));
        conf = r.conf;
      }
      if (r?.use) {
        quad = maybe;
        check = !r.sure;
      } else {
        check = r ? r.conf > 0.12 : true;
        if (hint) {
          quad = hint;
          check = true;
        } else if (maybe && conf > 0.25) {
          quad = maybe;
          check = true;
        }
      }
    }

    const origW = s.w;
    const origH = s.h;

    const previewCanvas = draw(s.c, 1400);
    const preview = await jpeg(previewCanvas.c, 0.85);
    free(previewCanvas.c);

    const o =
      kind === 'jpeg' && !big
        ? new Blob([await file.arrayBuffer()], { type: 'image/jpeg' })
        : await jpeg(s.c, 0.94);
    free(s.c);

    return {
      o,
      preview,
      origW,
      origH,
      quad,
      maybe,
      conf,
      check,
    };
  },

  /**
   * Finalize an already-prepared & user-cropped image (skips ONNX corner detection completely!).
   */
  async ingestPrepared({
    o,
    quad,
    rot = 0,
    filter,
    maxSide,
  }: {
    o: Blob;
    quad: Quad | null;
    rot?: number;
    filter?: string;
    maxSide: number;
  }) {
    const bmp = await decode(o);
    const s = draw(bmp, 4000);
    bmp.close();
    const px = s.x.getImageData(0, 0, s.w, s.h).data;
    const origW = s.w;
    const origH = s.h;
    free(s.c);

    const { d, a, b } = smallCrop(px, origW, origH, quad);
    const guess = guessKind(d, a, b, a / b, Boolean(quad));
    const look = filter || FILTER_FOR[guess];
    const spec: ProcessSpec = {
      kind: guess,
      quad,
      rot,
      filter: look,
      brightness: 0,
      contrast: 0,
      marks: [],
    };
    const flat = flatten(px, origW, origH, spec, maxSide);
    const crisp = look === 'photo' ? null : pageSharp(flat.data, flat.w, flat.h);

    return {
      blur: crisp !== null && crisp < BLURRY,
      guess,
      filter: look,
      ...(await finish(flat, spec)),
    };
  },

  async ingest({
    file,
    kind,
    index,
    crop,
    side,
    hint,
    filter,
    maxSide,
  }: {
    file: Blob & { name?: string };
    kind?: SniffedKind;
    index?: number;
    crop: boolean;
    side: number;
    hint?: Quad | null;
    filter?: string;
    maxSide: number;
  }) {
    const bmp = await decode(file, kind, index || 0);
    const big = Math.max(bmp.width, bmp.height) > side;
    const s = draw(bmp, side);
    bmp.close();
    const px = s.x.getImageData(0, 0, s.w, s.h).data;

    let quad: Quad | null = null;
    let check = false;
    let maybe: Quad | null = null;
    let conf = 1;

    if (crop) {
      const r = await locate(px, s.w, s.h, await loadModel());
      if (r) {
        maybe = trim(toFrac(r.quad, s.w, s.h));
        conf = r.conf;
      }
      if (r?.use) {
        quad = maybe;
        check = !r.sure;
      } else {
        check = r ? r.conf > 0.12 : false;
        if (hint) {
          quad = hint;
          check = true;
        }
      }
    }

    const { d, a, b } = smallCrop(px, s.w, s.h, quad);
    const guess = guessKind(d, a, b, a / b, Boolean(quad));
    const o =
      kind === 'jpeg' && !big
        ? new Blob([await file.arrayBuffer()], { type: 'image/jpeg' })
        : await jpeg(s.c, 0.94);
    const origW = s.w;
    const origH = s.h;
    free(s.c);

    const look = filter || FILTER_FOR[guess];
    const spec: ProcessSpec = {
      kind: guess,
      quad,
      rot: 0,
      filter: look,
      brightness: 0,
      contrast: 0,
      marks: [],
    };
    const flat = flatten(px, origW, origH, spec, maxSide);
    const crisp = look === 'photo' ? null : pageSharp(flat.data, flat.w, flat.h);

    return {
      o,
      origW,
      origH,
      quad,
      conf,
      check,
      blur: crisp !== null && crisp < BLURRY,
      maybe: quad ? null : maybe,
      guess,
      filter: look,
      ...(await finish(flat, spec)),
    };
  },
  async detect({ blob }: { blob: Blob }) {
    const bmp = await decode(blob);
    const s = draw(bmp, 2400);
    bmp.close();
    const r = await locate(s.x.getImageData(0, 0, s.w, s.h).data, s.w, s.h, await loadModel());
    free(s.c);
    return r && r.conf > 0.05 ? trim(toFrac(r.quad, s.w, s.h)) : null;
  },
  async process({ blob, spec, maxSide }: { blob: Blob; spec: ProcessSpec; maxSide: number }) {
    return finish(await straighten(blob, spec, maxSide), spec);
  },
  async preview({
    blob,
    spec,
    key,
    side = 1100,
    noMarks = false,
  }: {
    blob: Blob;
    spec: ProcessSpec;
    key: string;
    side?: number;
    noMarks?: boolean;
  }) {
    if (cached?.key !== key) cached = { key, ...(await straighten(blob, spec, side, 1800)) };
    const d = cached.data.slice();
    const { w, h } = cached;
    applyFilter(d, w, h, spec.filter, spec);
    const c = canvasFrom(d, w, h);
    const ctx = c.getContext('2d');
    if (!noMarks && ctx) drawMarks(ctx, w, h, spec.marks);
    const out = await jpeg(c, 0.88);
    free(c);
    return out;
  },
  async chips({ blob, spec, key }: { blob: Blob; spec: ProcessSpec; key: string }) {
    if (cached?.key !== key) cached = { key, ...(await straighten(blob, spec, 1100, 1800)) };
    const big = canvasFrom(cached.data.slice(), cached.w, cached.h);
    const s = draw(big, 260);
    free(big);
    const px = s.x.getImageData(0, 0, s.w, s.h).data;
    const out: Record<string, Blob> = {};
    for (const [f] of FILTERS) {
      const d = px.slice();
      applyFilter(d, s.w, s.h, f);
      const cc = canvasFrom(d, s.w, s.h);
      out[f] = await jpeg(cc, 0.82);
      free(cc);
    }
    free(s.c);
    return out;
  },
  async combine({ blobs }: { blobs: Blob[] }) {
    const W = 1654;
    const H = 2339;
    const c = new OffscreenCanvas(W, H);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, W, H);
    const cell = H / blobs.length;
    for (let i = 0; i < blobs.length; i++) {
      const b = await createImageBitmap(blobs[i]);
      const r = b.width / b.height;
      const card = Math.abs(r / 1.586 - 1) < 0.08;
      const mw = card ? 1000 : W * 0.86;
      const mh = cell * 0.88;
      const s = Math.min(mw / b.width, mh / b.height);
      const w = b.width * s;
      const h = b.height * s;
      x.drawImage(b, (W - w) / 2, cell * i + (cell - h) / 2, w, h);
      b.close();
    }
    const o = await jpeg(c, 0.92);
    free(c);
    return o;
  },
};

self.onmessage = async (event: MessageEvent<{ id: number; op: string; arg: unknown }>) => {
  const { id, op, arg } = event.data;
  try {
    const fn = ops[op];
    if (!fn) throw new Error(`Không hỗ trợ lệnh ${op}`);
    self.postMessage({ id, ok: await fn(arg) });
  } catch (e: unknown) {
    self.postMessage({ id, err: e instanceof Error ? e.message : String(e) });
  }
};
