import { dist, rectToQuad, snapAspect, trueAspect, type Point2D } from './geometry';

export function outputSize(
  q: Point2D[],
  imgW: number,
  imgH: number,
  maxSide: number,
  kind?: string
): [number, number] {
  const [tl, tr, br, bl] = q;
  const w0 = Math.max(dist(tl, tr), dist(bl, br));
  const h0 = Math.max(dist(tl, bl), dist(tr, br));
  const r = snapAspect(trueAspect(q, imgW, imgH), kind);
  const w = Math.sqrt(w0 * h0 * r);
  const h = w / r;
  const s = Math.min(1, maxSide / Math.max(w, h));
  return [Math.max(16, Math.round(w * s)), Math.max(16, Math.round(h * s))];
}

export function warp(
  src: Uint8ClampedArray,
  sw: number,
  sh: number,
  q: Point2D[],
  dw: number,
  dh: number,
  dst: Uint8ClampedArray = new Uint8ClampedArray(dw * dh * 4)
): Uint8ClampedArray {
  const m = rectToQuad(dw, dh, q);
  const shrinkBy = Math.max(dist(q[0], q[1]) / dw, dist(q[0], q[3]) / dh);
  const off = shrinkBy > 1.4 ? [0.25, 0.75] : [0.5];
  const n = off.length ** 2;
  const X = sw - 1.001;
  const Y = sh - 1.001;
  for (let y = 0, o = 0; y < dh; y++) {
    for (let x = 0; x < dw; x++, o += 4) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (const oy of off) {
        for (const ox of off) {
          const u = x + ox;
          const v = y + oy;
          const z = m[6] * u + m[7] * v + 1;
          let sx = (m[0] * u + m[1] * v + m[2]) / z - 0.5;
          let sy = (m[3] * u + m[4] * v + m[5]) / z - 0.5;
          sx = sx < 0 ? 0 : sx > X ? X : sx;
          sy = sy < 0 ? 0 : sy > Y ? Y : sy;
          const ix = sx | 0;
          const iy = sy | 0;
          const fx = sx - ix;
          const fy = sy - iy;
          const i = (iy * sw + ix) * 4;
          const j = i + sw * 4;
          const a = (1 - fx) * (1 - fy);
          const c = fx * (1 - fy);
          const d = (1 - fx) * fy;
          const e = fx * fy;
          r += src[i] * a + src[i + 4] * c + src[j] * d + src[j + 4] * e;
          g += src[i + 1] * a + src[i + 5] * c + src[j + 1] * d + src[j + 5] * e;
          b += src[i + 2] * a + src[i + 6] * c + src[j + 2] * d + src[j + 6] * e;
        }
      }
      dst[o] = r / n;
      dst[o + 1] = g / n;
      dst[o + 2] = b / n;
      dst[o + 3] = 255;
    }
  }
  return dst;
}

export function rotate90(
  src: Uint8ClampedArray,
  w: number,
  h: number,
  turns: number
): { data: Uint8ClampedArray; w: number; h: number } {
  const t = ((turns % 4) + 4) % 4;
  if (!t) return { data: src, w, h };
  const s = new Uint32Array(src.buffer, src.byteOffset, w * h);
  const nw = t === 2 ? w : h;
  const nh = t === 2 ? h : w;
  const out = new Uint32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const v = s[y * w + x];
      if (t === 1) out[x * nw + (h - 1 - y)] = v;
      else if (t === 2) out[(h - 1 - y) * w + (w - 1 - x)] = v;
      else out[(w - 1 - x) * nw + y] = v;
    }
  }
  return { data: new Uint8ClampedArray(out.buffer), w: nw, h: nh };
}
