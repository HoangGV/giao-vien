// Finds the page in a photo. Input is RGBA pixels, output is an ordered quad in pixels.
import { dist, isConvex, orderQuad, quadArea, type Point2D, type Quad } from './geometry';

export interface PlanarImage<T extends Uint8Array | Float32Array = Uint8Array> {
  ch: [T, T, T];
  w: number;
  h: number;
}

interface GradMap {
  gx: Float32Array;
  gy: Float32Array;
  mag: Float32Array;
  w: number;
  h: number;
}

interface HoughLine {
  t?: number;
  r: number;
  c: number;
  s: number;
  v?: number;
  border: boolean;
}

interface SupportResult {
  hit: number;
  pol: number;
  str: number;
  spill?: number;
}

// Area-average shrink of RGBA to three planar channels.
export function shrink(
  rgba: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  maxSide: number,
  fw?: number,
  fh?: number
): PlanarImage<Uint8Array> {
  const s = Math.min(1, maxSide / Math.max(W, H));
  const w = fw || Math.max(8, Math.round(W * s));
  const h = fh || Math.max(8, Math.round(H * s));
  const ch: [Uint8Array, Uint8Array, Uint8Array] = [
    new Uint8Array(w * h),
    new Uint8Array(w * h),
    new Uint8Array(w * h),
  ];
  for (let y = 0; y < h; y++) {
    const y0 = Math.floor((y * H) / h);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * H) / h));
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * W) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * W) / w));
      const sy = Math.max(1, (y1 - y0) >> 2);
      const sx = Math.max(1, (x1 - x0) >> 2);
      let r = 0;
      let g = 0;
      let b = 0;
      let n = 0;
      for (let v = y0; v < y1; v += sy) {
        for (let u = x0; u < x1; u += sx) {
          const i = (v * W + u) * 4;
          r += rgba[i];
          g += rgba[i + 1];
          b += rgba[i + 2];
          n++;
        }
      }
      const o = y * w + x;
      ch[0][o] = r / n;
      ch[1][o] = g / n;
      ch[2][o] = b / n;
    }
  }
  return { ch, w, h };
}

// Separable max (sign=1) or min (sign=-1) filter.
export function morph(src: Uint8Array, w: number, h: number, r: number, sign: number): Uint8Array {
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  const pick = sign > 0 ? (a: number, b: number) => (a > b ? a : b) : (a: number, b: number) => (a < b ? a : b);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = src[y * w + x];
      for (let k = Math.max(0, x - r), e = Math.min(w - 1, x + r); k <= e; k++) {
        m = pick(m, src[y * w + k]);
      }
      tmp[y * w + x] = m;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let m = tmp[y * w + x];
      for (let k = Math.max(0, y - r), e = Math.min(h - 1, y + r); k <= e; k++) {
        m = pick(m, tmp[k * w + x]);
      }
      out[y * w + x] = m;
    }
  }
  return out;
}

function blur3(src: Uint8Array | Float32Array, w: number, h: number): Float32Array {
  const t = new Float32Array(w * h);
  const o = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      t[i] =
        (src[y * w + Math.max(0, x - 1)] + 2 * src[i] + src[y * w + Math.min(w - 1, x + 1)]) / 4;
    }
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      o[i] =
        (t[Math.max(0, y - 1) * w + x] + 2 * t[i] + t[Math.min(h - 1, y + 1) * w + x]) / 4;
    }
  }
  return o;
}

// Lightly smoothed colour planes.
export const planes = ({ ch, w, h }: PlanarImage<Uint8Array>): PlanarImage<Float32Array> => ({
  ch: [blur3(ch[0], w, h), blur3(ch[1], w, h), blur3(ch[2], w, h)],
  w,
  h,
});

function gradients({ ch, w, h }: PlanarImage<Uint8Array>, closeR: number): GradMap {
  const gx = new Float32Array(w * h);
  const gy = new Float32Array(w * h);
  const mag = new Float32Array(w * h);
  for (const c of ch) {
    const s = blur3(closeR ? morph(morph(c, w, h, closeR, 1), w, h, closeR, -1) : c, w, h);
    for (let y = 1; y < h - 1; y++) {
      for (let x = 1; x < w - 1; x++) {
        const i = y * w + x;
        const a = s[i - w - 1];
        const b = s[i - w];
        const d = s[i - w + 1];
        const e = s[i - 1];
        const f = s[i + 1];
        const g = s[i + w - 1];
        const k = s[i + w];
        const l = s[i + w + 1];
        const X = (d + 2 * f + l - a - 2 * e - g) / 4;
        const Y = (g + 2 * k + l - a - 2 * b - d) / 4;
        const m = Math.hypot(X, Y);
        if (m > mag[i]) {
          mag[i] = m;
          gx[i] = X;
          gy[i] = Y;
        }
      }
    }
  }
  return { gx, gy, mag, w, h };
}

function thin({ gx, gy, mag, w, h }: GradMap): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = mag[i];
      if (m < 2) continue;
      const ax = Math.abs(gx[i]);
      const ay = Math.abs(gy[i]);
      let d: number;
      if (ax > 2.4 * ay) d = 1;
      else if (ay > 2.4 * ax) d = w;
      else d = gx[i] * gy[i] > 0 ? w + 1 : w - 1;
      if (m >= mag[i - d] && m > mag[i + d]) out[i] = m;
    }
  }
  return out;
}

const NT = 180;
const COS = Float32Array.from({ length: NT }, (_, t) => Math.cos((t * Math.PI) / NT));
const SIN = Float32Array.from({ length: NT }, (_, t) => Math.sin((t * Math.PI) / NT));

function houghLines(g: GradMap, edges: Float32Array, thr: number, count: number): HoughLine[] {
  const { gx, gy, w, h } = g;
  const R = Math.ceil(Math.hypot(w, h));
  const nr = 2 * R + 1;
  const acc = new Float32Array(NT * nr);
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const m = edges[i];
      if (m < thr) continue;
      const t0 = Math.round((Math.atan2(gy[i], gx[i]) * NT) / Math.PI);
      const v = Math.min(3, Math.sqrt(m / thr));
      for (let k = -5; k <= 5; k++) {
        const t = (((t0 + k) % NT) + NT) % NT;
        acc[t * nr + Math.round(x * COS[t] + y * SIN[t]) + R] += v;
      }
    }
  }
  const sm = new Float32Array(acc.length);
  for (let t = 0; t < NT; t++) {
    for (let r = 1; r < nr - 1; r++) {
      const i = t * nr + r;
      sm[i] = acc[i] + 0.7 * (acc[i - 1] + acc[i + 1]);
    }
  }
  const lines: HoughLine[] = [];
  const minVote = Math.min(w, h) * 0.12;
  const cand: Array<[number, number, number]> = [];
  for (let t = 0; t < NT; t++) {
    for (let r = 1; r < nr - 1; r++) {
      const i = t * nr + r;
      const v = sm[i];
      if (v > minVote && v >= sm[i - 1] && v > sm[i + 1]) cand.push([v, t, r - R]);
    }
  }
  cand.sort((a, b) => b[0] - a[0]);
  for (const [v, t, r] of cand) {
    if (lines.length >= count) break;
    let dup = false;
    for (const l of lines) {
      let dt = Math.abs((l.t ?? 0) - t);
      let lr = l.r;
      if (dt > NT / 2) {
        dt = NT - dt;
        lr = -lr;
      }
      if (dt <= 7) {
        const c = COS[t];
        const s = SIN[t];
        const lt = l.t ?? 0;
        const c2 = COS[lt] * (lr === l.r ? 1 : -1);
        const s2 = SIN[lt] * (lr === l.r ? 1 : -1);
        const mid = Math.abs(((w / 2) * c + (h / 2) * s - r) - ((w / 2) * c2 + (h / 2) * s2 - lr));
        if (mid < 5) {
          dup = true;
          break;
        }
      }
    }
    if (!dup) lines.push({ t, r, c: COS[t], s: SIN[t], v, border: false });
  }
  return lines;
}

function meet(a: { c: number; s: number; r: number }, b: { c: number; s: number; r: number }): Point2D | null {
  const d = a.c * b.s - a.s * b.c;
  if (Math.abs(d) < 0.2) return null;
  return [(a.r * b.s - b.r * a.s) / d, (a.c * b.r - b.c * a.r) / d];
}

function support(g: GradMap, a: Point2D, b: Point2D, thr: number): SupportResult {
  const { gx, gy, mag, w, h } = g;
  const L = dist(a, b);
  const n = Math.max(12, Math.min(48, Math.round(L / 5)));
  const nx = -(b[1] - a[1]) / L;
  const ny = (b[0] - a[0]) / L;
  let hit = 0;
  let pol = 0;
  let str = 0;
  for (let k = 0; k < n; k++) {
    const f = (k + 0.5) / n;
    const px = a[0] + (b[0] - a[0]) * f;
    const py = a[1] + (b[1] - a[1]) * f;
    let best = 0;
    let sg = 0;
    for (let o = -2; o <= 2; o++) {
      const x = Math.round(px + nx * o);
      const y = Math.round(py + ny * o);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) continue;
      const i = y * w + x;
      const d = gx[i] * nx + gy[i] * ny;
      if (Math.abs(d) > best && Math.abs(d) > 0.8 * mag[i]) {
        best = Math.abs(d);
        sg = Math.sign(d);
      }
    }
    if (best > thr) {
      hit++;
      pol += sg;
      str += Math.min(1, best / (thr * 5));
    }
  }
  return { hit: hit / n, pol: hit ? pol / hit : 0, str: str / n };
}

function contrastAcross({ ch, w, h }: PlanarImage<Uint8Array>, q: Quad): number {
  const diffs: number[] = [];
  for (let k = 0; k < 4; k++) {
    const a = q[k];
    const b = q[(k + 1) % 4];
    const L = dist(a, b);
    const nx = -(b[1] - a[1]) / L;
    const ny = (b[0] - a[0]) / L;
    const vals: number[] = [];
    for (let i = 0; i < 24; i++) {
      const f = 0.08 + (0.84 * i) / 23;
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      const at = (o: number) => {
        const x = Math.round(px + nx * o);
        const y = Math.round(py + ny * o);
        return x < 0 || y < 0 || x >= w || y >= h ? -1 : y * w + x;
      };
      const i1 = at(6);
      const i2 = at(-6);
      if (i1 < 0 || i2 < 0) continue;
      vals.push(
        Math.max(
          Math.abs(ch[0][i1] - ch[0][i2]),
          Math.abs(ch[1][i1] - ch[1][i2]),
          Math.abs(ch[2][i1] - ch[2][i2])
        )
      );
    }
    if (vals.length > 8) {
      vals.sort((x, y) => x - y);
      diffs.push(vals[vals.length >> 1]);
    }
  }
  if (!diffs.length) return 0;
  diffs.sort((x, y) => x - y);
  return diffs[diffs.length >> 1];
}

function findQuad(
  g: GradMap,
  thr: number,
  nLines: number,
  px: PlanarImage<Uint8Array>
): { q: Quad; score: number; min: number; support: number } | null {
  const { w, h } = g;
  const lines = houghLines(g, thin(g), thr, nLines);
  const B = 1;
  lines.push(
    { c: 1, s: 0, r: B, border: true },
    { c: 1, s: 0, r: w - 1 - B, border: true },
    { c: 0, s: 1, r: B, border: true },
    { c: 0, s: 1, r: h - 1 - B, border: true }
  );
  const pairs: Array<{ a: HoughLine; b: HoughLine; nx: number; ny: number }> = [];
  const minSide = Math.min(w, h) * 0.16;
  for (let i = 0; i < lines.length; i++) {
    for (let j = i + 1; j < lines.length; j++) {
      const a = lines[i];
      const b = lines[j];
      const d = Math.abs(a.c * b.c + a.s * b.s);
      if (d < 0.78) continue;
      const sg = a.c * b.c + a.s * b.s > 0 ? 1 : -1;
      const sep = Math.abs(
        (w / 2) * a.c + (h / 2) * a.s - a.r - sg * ((w / 2) * b.c + (h / 2) * b.s - b.r)
      );
      if (sep < minSide) continue;
      const mx = a.c + sg * b.c;
      const my = a.s + sg * b.s;
      const ml = Math.hypot(mx, my);
      pairs.push({ a, b, nx: mx / ml, ny: my / ml });
    }
  }
  const cache = new Map<string, SupportResult>();
  let best: { q: Quad; score: number; min: number; support: number } | null = null;
  const total = w * h;
  const pad = 0.04 * Math.max(w, h);
  for (let i = 0; i < pairs.length; i++) {
    for (let j = i + 1; j < pairs.length; j++) {
      const P = pairs[i];
      const Q = pairs[j];
      if (Math.abs(P.nx * Q.nx + P.ny * Q.ny) > 0.55) continue;
      const borders = Number(P.a.border) + Number(P.b.border) + Number(Q.a.border) + Number(Q.b.border);
      if (borders > 2) continue;
      const raw = [meet(P.a, Q.a), meet(P.a, Q.b), meet(P.b, Q.b), meet(P.b, Q.a)];
      if (
        raw.some(
          (p) => !p || p[0] < -pad || p[1] < -pad || p[0] > w + pad || p[1] > h + pad
        )
      ) {
        continue;
      }
      const q = orderQuad(raw as Point2D[]);
      const area = quadArea(q) / total;
      if (area < 0.06 || !isConvex(q)) continue;
      let ok = true;
      let minAng = 1;
      for (let k = 0; k < 4 && ok; k++) {
        const p = q[k];
        const a = q[(k + 3) % 4];
        const b = q[(k + 1) % 4];
        const la = dist(p, a);
        const lb = dist(p, b);
        if (la < minSide || lb < minSide) {
          ok = false;
          break;
        }
        const cos = Math.abs(
          ((a[0] - p[0]) * (b[0] - p[0]) + (a[1] - p[1]) * (b[1] - p[1])) / (la * lb)
        );
        if (cos > 0.62) ok = false;
        minAng = Math.min(minAng, 1 - cos);
      }
      if (!ok) continue;
      let sum = 0;
      let min = 1;
      let pol = 0;
      let str = 0;
      let spill = 0;
      for (let k = 0; k < 4; k++) {
        const a = q[k];
        const b = q[(k + 1) % 4];
        const onBorder =
          (a[0] < 3 && b[0] < 3) ||
          (a[1] < 3 && b[1] < 3) ||
          (a[0] > w - 4 && b[0] > w - 4) ||
          (a[1] > h - 4 && b[1] > h - 4);
        let s: SupportResult;
        if (onBorder) {
          s = { hit: 0.55, pol: 0, str: 0.1 };
        } else {
          const key = `${a[0].toFixed(1)},${a[1].toFixed(1)},${b[0].toFixed(1)},${b[1].toFixed(1)}`;
          const cachedVal = cache.get(key);
          if (cachedVal) {
            s = cachedVal;
          } else {
            s = support(g, a, b, thr);
            const e = 0.14;
            const ex: Point2D = [(b[0] - a[0]) * e, (b[1] - a[1]) * e];
            s.spill =
              support(
                g,
                [a[0] - ex[0], a[1] - ex[1]],
                [a[0] - ex[0] * 0.25, a[1] - ex[1] * 0.25],
                thr
              ).hit +
              support(
                g,
                [b[0] + ex[0] * 0.25, b[1] + ex[1] * 0.25],
                [b[0] + ex[0], b[1] + ex[1]],
                thr
              ).hit;
            cache.set(key, s);
          }
          spill += s.spill ?? 0;
        }
        sum += s.hit;
        min = Math.min(min, s.hit);
        pol += s.pol;
        str += s.str;
      }
      if (min < 0.35) continue;
      let score =
        ((0.5 * sum) / 4 + 0.5 * min) *
        (0.55 + (0.45 * Math.abs(pol)) / 4) *
        (pol < 0 ? 0.85 : 1) *
        (0.55 + 0.45 * Math.min(1, Math.sqrt(area / 0.5))) *
        (0.75 + (0.25 * str) / 4) *
        (0.85 + 0.15 * minAng) *
        (1 - 0.04 * spill);
      if (best && score <= best.score) continue;
      score *= 0.4 + 0.6 * Math.min(1, contrastAcross(px, q) / 9);
      if (!best || score > best.score) best = { q, score, min, support: sum / 4 };
    }
  }
  return best;
}

function refine(g: GradMap, q: Quad, reach: number): Quad {
  const { gx, gy, w, h } = g;
  const sides: Array<{ c: number; s: number; r: number }> = [];
  for (let k = 0; k < 4; k++) {
    const a = q[k];
    const b = q[(k + 1) % 4];
    const L = dist(a, b);
    const nx = -(b[1] - a[1]) / L;
    const ny = (b[0] - a[0]) / L;
    const keep = {
      c: nx,
      s: ny,
      r: (nx * (a[0] + b[0])) / 2 + (ny * (a[1] + b[1])) / 2,
    };
    const at = (px: number, py: number) => {
      const x = Math.round(px);
      const y = Math.round(py);
      if (x < 1 || y < 1 || x >= w - 1 || y >= h - 1) return 0;
      const i = y * w + x;
      return gx[i] * nx + gy[i] * ny;
    };
    const N = 60;
    const pos = new Float32Array(2 * reach + 1);
    const neg = new Float32Array(2 * reach + 1);
    for (let i = 0; i < N; i++) {
      const f = 0.05 + (0.9 * i) / (N - 1);
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      for (let o = -reach; o <= reach; o++) {
        const d = at(px + nx * o, py + ny * o);
        if (d > 0) pos[o + reach] += d;
        else neg[o + reach] -= d;
      }
    }
    const sg = Math.max(...pos) >= Math.max(...neg) * 0.8 ? 1 : -1;
    const pts: Point2D[] = [];
    for (let i = 0; i < N; i++) {
      const f = 0.05 + (0.9 * i) / (N - 1);
      const px = a[0] + (b[0] - a[0]) * f;
      const py = a[1] + (b[1] - a[1]) * f;
      let bv = 4;
      let bo: number | null = null;
      for (let o = -reach; o <= reach; o++) {
        const v = sg * at(px + nx * o, py + ny * o) * (1 - (0.4 * Math.abs(o)) / reach);
        if (v > bv) {
          bv = v;
          bo = o;
        }
      }
      if (bo !== null) pts.push([(f - 0.5) * L, bo]);
    }
    let line: [number, number] | null = null;
    if (pts.length > N * 0.35) {
      const sl: number[] = [];
      for (let i = 0; i < pts.length; i++) {
        for (let j = i + 5; j < pts.length; j += 3) {
          sl.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
        }
      }
      sl.sort((x, y) => x - y);
      let m = sl[sl.length >> 1] || 0;
      const cs = pts.map((p) => p[1] - m * p[0]).sort((x, y) => x - y);
      let c = cs[cs.length >> 1];
      for (let it = 0; it < 3; it++) {
        const inl = pts.filter((p) => Math.abs(p[1] - m * p[0] - c) < reach * 0.3 + 1);
        if (inl.length < N * 0.3) break;
        const n = inl.length;
        const mx = inl.reduce((s, p) => s + p[0], 0) / n;
        const my = inl.reduce((s, p) => s + p[1], 0) / n;
        let xy = 0;
        let xx = 0;
        for (const p of inl) {
          xy += (p[0] - mx) * (p[1] - my);
          xx += (p[0] - mx) ** 2;
        }
        m = xy / xx;
        c = my - m * mx;
        line = [m, c];
      }
    }
    if (line) {
      const [m, c] = line;
      const mx = (a[0] + b[0]) / 2;
      const my = (a[1] + b[1]) / 2;
      const tx = (b[0] - a[0]) / L;
      const ty = (b[1] - a[1]) / L;
      const p1: Point2D = [
        mx - (tx * L) / 2 + nx * (c - (m * L) / 2),
        my - (ty * L) / 2 + ny * (c - (m * L) / 2),
      ];
      const p2: Point2D = [
        mx + (tx * L) / 2 + nx * (c + (m * L) / 2),
        my + (ty * L) / 2 + ny * (c + (m * L) / 2),
      ];
      const l = dist(p1, p2);
      const cc = -(p2[1] - p1[1]) / l;
      const ss = (p2[0] - p1[0]) / l;
      sides.push({ c: cc, s: ss, r: cc * p1[0] + ss * p1[1] });
    } else {
      sides.push(keep);
    }
  }
  const out = [0, 1, 2, 3].map((k) => meet(sides[(k + 3) % 4], sides[k]));
  if (out.some((p) => !p)) return q;
  const quad = out as Quad;
  if (quad.some((p, i) => dist(p, q[i]) > reach * 2.5) || !isConvex(quad)) return q;
  return quad;
}

function edgeThreshold(mag: Float32Array): number {
  const hist = new Uint32Array(256);
  for (let i = 0; i < mag.length; i++) hist[Math.min(255, mag[i] | 0)]++;
  let n = 0;
  let t = 255;
  while (t > 0 && n < mag.length * 0.1) n += hist[t--];
  return Math.max(3.5, Math.min(16, t * 0.8));
}

export function detectPage(
  rgba: Uint8ClampedArray | Uint8Array,
  W: number,
  H: number,
  opt: { fast?: boolean; least?: number } = {}
): { quad: Quad; score: number } | null {
  const small = shrink(rgba, W, H, opt.fast ? 256 : 384);
  let best: { q: Quad; score: number; min: number; support: number } | null = null;
  for (const r of opt.fast ? [3] : [4, 2]) {
    const g = gradients(small, r);
    const f = findQuad(g, edgeThreshold(g.mag), opt.fast ? 16 : 26, small);
    if (f && (!best || f.score > best.score)) best = f;
    if (best && best.score > 0.72) break;
  }
  if (!best || best.score < (opt.least || 0.42)) return null;
  let q: Quad = best.q;
  let sx = W / small.w;
  let sy = H / small.h;
  if (!opt.fast && Math.max(W, H) > 600) {
    const mid = shrink(rgba, W, H, 1200);
    const k = mid.w / small.w;
    const ky = mid.h / small.h;
    const g = gradients(mid, 3);
    q = refine(
      g,
      q.map((p) => [p[0] * k, p[1] * ky]) as Quad,
      Math.ceil(k * 3.5)
    );
    q = refine(g, q, Math.ceil(k * 1.5));
    sx = W / mid.w;
    sy = H / mid.h;
  }
  const quad = q.map((p) => [
    Math.min(W, Math.max(0, (p[0] + 0.5) * sx)),
    Math.min(H, Math.max(0, (p[1] + 0.5) * sy)),
  ]) as Quad;
  return { quad, score: best.score };
}
