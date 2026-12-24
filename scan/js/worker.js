import { locate, glance } from '../core/locate.js';
import { guessKind, FILTER_FOR } from '../core/kind.js';
import { warp, outputSize, rotate90 } from '../core/warp.js';
import { applyFilter, FILTERS } from '../core/filters.js';
import { pageSharp, BLURRY } from '../core/sharp.js';
import { drawMarks } from '../core/marks.js';
import { decode, draw, sniff, tiffPages } from './decode.js';

const free = c => { c.width = c.height = 0; }; // Safari holds canvas memory until told otherwise
const jpeg = (c, quality) => c.convertToBlob({ type: 'image/jpeg', quality });
const toPx = (q, w, h) => q.map(p => [p[0] * w, p[1] * h]);
const toFrac = (q, w, h) => q.map(p => [p[0] / w, p[1] / h]);
// A hair inside the edge, so no strip of table shows along slightly curled paper.
const trim = q => { const c = [0, 1].map(k => q.reduce((s, p) => s + p[k], 0) / 4); return q.map(p => p.map((v, k) => c[k] + (v - c[k]) * 0.992)); };

function canvasFrom(data, w, h) {
  const c = new OffscreenCanvas(w, h);
  c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0);
  return c;
}

// The corner model (DocAligner LCNet, Apache-2.0) runs here, on the device. Without it the edge finder works alone.
let model;
const loadModel = () => model ||= (async () => {
  const at = new URL('../vendor/', import.meta.url).href, ort = await import('../vendor/ort/ort.wasm.min.mjs');
  ort.env.wasm.numThreads = 1; ort.env.wasm.wasmPaths = at + 'ort/'; ort.env.logLevel = 'error';
  const r = await fetch(at + 'model/page-corners.onnx');
  if (!r.ok) throw new Error('model missing');
  const s = await ort.InferenceSession.create(new Uint8Array(await r.arrayBuffer()));
  return async x => (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, 256, 256]) }))[s.outputNames[0]].data.slice();
})().catch(e => { console.warn('Corner model unavailable:', e.message); setTimeout(() => { model = null; }, 30000); return null; });

const smallCrop = (px, w, h, quad) => {
  const q = toPx(quad || [[0, 0], [1, 0], [1, 1], [0, 1]], w, h), [a, b] = quad ? outputSize(q, w, h, 500, 'other') : [w, h].map(v => Math.round(v * 500 / Math.max(w, h)));
  return { d: warp(px, w, h, q, a, b), a, b };
};

async function straighten(blob, spec, maxSide, decodeSide) {
  const bmp = await decode(blob);
  const s = draw(bmp, decodeSide || 4000);
  bmp.close();
  const src = s.x.getImageData(0, 0, s.w, s.h).data;
  free(s.c);
  return flatten(src, s.w, s.h, spec, maxSide);
}
function flatten(src, sw, sh, spec, maxSide) {
  const q = toPx(spec.quad || [[0, 0], [1, 0], [1, 1], [0, 1]], sw, sh), k = Math.min(1, maxSide / Math.max(sw, sh));
  const [w, h] = spec.quad ? outputSize(q, sw, sh, maxSide, spec.kind) : [Math.round(sw * k), Math.round(sh * k)];
  const flat = !spec.quad && w === sw && h === sh ? src : warp(src, sw, sh, q, w, h);
  return rotate90(flat, w, h, spec.rot || 0);
}
async function finish({ data, w, h }, spec) {
  applyFilter(data, w, h, spec.filter, spec);
  const c = canvasFrom(data, w, h);
  drawMarks(c.getContext('2d'), w, h, spec.marks);
  const p = await jpeg(c, 0.86), t = draw(c, 420), th = await jpeg(t.c, 0.8);
  free(c); free(t.c);
  return { p, t: th, w, h };
}

let cached = null; // small straightened copy, so sliders and filter previews feel instant

const ops = {
  async live({ data, w, h }) {
    const r = await glance(data, w, h, await loadModel());
    return r && { quad: toFrac(r.quad, w, h), score: r.score };
  },
  ready: async () => !!await loadModel(),
  async count({ file }) {
    const kind = await sniff(file);
    return { kind, n: kind === 'tiff' ? await tiffPages(file) : 1 };
  },
  // Reads a new picture, finds the page and finishes it in one go, so the photo is only decoded once.
  async ingest({ file, kind, index, crop, side, hint, filter, maxSide }) {
    const bmp = await decode(file, kind, index), big = Math.max(bmp.width, bmp.height) > side;
    const s = draw(bmp, side);
    bmp.close();
    const px = s.x.getImageData(0, 0, s.w, s.h).data;
    // hint: the outline seen in the live view, used if the still photo is harder to read.
    let quad = null, check = false, maybe = null;
    if (crop) {
      const r = await locate(px, s.w, s.h, await loadModel());
      if (r) maybe = trim(toFrac(r.quad, s.w, s.h));
      if (r?.use) { quad = maybe; check = !r.sure; } else { check = r ? r.conf > 0.12 : false; if (hint) { quad = hint; check = true; } }
    }
    const { d, a, b } = smallCrop(px, s.w, s.h, quad), guess = guessKind(d, a, b, a / b, !!quad);
    const o = kind === 'jpeg' && !big ? new Blob([await file.arrayBuffer()], { type: 'image/jpeg' }) : await jpeg(s.c, 0.92);
    free(s.c);
    const look = filter || FILTER_FOR[guess], spec = { kind: guess, quad, rot: 0, filter: look, brightness: 0, contrast: 0, marks: [] };
    const flat = flatten(px, s.w, s.h, spec, maxSide), crisp = look === 'photo' ? null : pageSharp(flat.data, flat.w, flat.h);
    return { o, quad, check, blur: crisp !== null && crisp < BLURRY, maybe: quad ? null : maybe, guess, filter: look, ...await finish(flat, spec) };
  },
  async detect({ blob }) {
    const bmp = await decode(blob), s = draw(bmp, 2400);
    bmp.close();
    const r = await locate(s.x.getImageData(0, 0, s.w, s.h).data, s.w, s.h, await loadModel());
    free(s.c);
    return r && r.conf > 0.05 && trim(toFrac(r.quad, s.w, s.h));
  },
  async process({ blob, spec, maxSide }) {
    return finish(await straighten(blob, spec, maxSide), spec);
  },
  async preview({ blob, spec, key, side = 1100, noMarks }) {
    if (cached?.key !== key) cached = { key, ...await straighten(blob, spec, side, 1800) };
    const d = cached.data.slice(), { w, h } = cached;
    applyFilter(d, w, h, spec.filter, spec);
    const c = canvasFrom(d, w, h);
    if (!noMarks) drawMarks(c.getContext('2d'), w, h, spec.marks);
    return jpeg(c, 0.85);
  },
  async chips({ blob, spec, key }) {
    if (cached?.key !== key) cached = { key, ...await straighten(blob, spec, 1100, 1800) };
    const big = canvasFrom(cached.data.slice(), cached.w, cached.h), s = draw(big, 260);
    free(big);
    const px = s.x.getImageData(0, 0, s.w, s.h).data, out = {};
    for (const [f] of FILTERS) {
      const d = px.slice();
      applyFilter(d, s.w, s.h, f);
      out[f] = await jpeg(canvasFrom(d, s.w, s.h), 0.8);
    }
    return out;
  },
  // Front and back of a card (or any pages) on one A4 sheet.
  async combine({ blobs }) {
    const W = 1654, H = 2339, c = new OffscreenCanvas(W, H), x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
    const cell = H / blobs.length;
    for (let i = 0; i < blobs.length; i++) {
      const b = await createImageBitmap(blobs[i]), r = b.width / b.height;
      const card = Math.abs(r / 1.586 - 1) < 0.08, mw = card ? 1000 : W * 0.86, mh = cell * 0.88;
      const s = Math.min(mw / b.width, mh / b.height), w = b.width * s, h = b.height * s;
      x.drawImage(b, (W - w) / 2, cell * i + (cell - h) / 2, w, h);
      b.close();
    }
    const o = await jpeg(c, 0.92);
    free(c);
    return o;
  },
};

self.onmessage = async ({ data: { id, op, arg } }) => {
  try { self.postMessage({ id, ok: await ops[op](arg) }); }
  catch (e) { self.postMessage({ id, err: e?.message || String(e) }); }
};
