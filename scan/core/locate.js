// Finds the item in a photo by asking two independent finders, the corner model and the edge finder,
// then sliding the result onto the real edges. Says how sure it is, so doubtful crops can be shown to the user.
import { detectPage, shrink, planes, morph } from './detect.js';
import { dist, isConvex, quadArea } from './geometry.js';

/* corner model: 256 x 256 RGB in, four 128 x 128 heat maps out */
export const MODEL_SIZE = 256;
const pack = ch => {
  const n = ch[0].length, x = new Float32Array(3 * n);
  for (let i = 0; i < n; i++) { x[i] = ch[2][i] / 255; x[n + i] = ch[1][i] / 255; x[2 * n + i] = ch[0][i] / 255; }
  return x;
};
// Second looks for faint scenes: even out the light, then stretch the small differences that are left.
function boost({ ch, w, h }, close, gain) {
  return ch.map(c => {
    const s = close ? morph(morph(c, w, h, close, 1), w, h, close, -1) : c, o = new Uint8Array(w * h), sums = new Float64Array((w + 1) * (h + 1));
    for (let y = 0; y < h; y++) for (let x = 0, r = 0; x < w; x++) { r += s[y * w + x]; sums[(y + 1) * (w + 1) + x + 1] = sums[y * (w + 1) + x + 1] + r; }
    const R = 80;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - R), x1 = Math.min(w, x + R), y0 = Math.max(0, y - R), y1 = Math.min(h, y + R);
      const m = (sums[y1 * (w + 1) + x1] - sums[y0 * (w + 1) + x1] - sums[y1 * (w + 1) + x0] + sums[y0 * (w + 1) + x0]) / ((x1 - x0) * (y1 - y0));
      o[y * w + x] = Math.max(0, Math.min(255, 150 + (s[y * w + x] - m) * gain));
    }
    return o;
  });
}
export function readHeat(heat, W, H, S = 128) {
  const quad = [];
  let conf = 1;
  for (let k = 0; k < 4; k++) {
    const o = k * S * S;
    let bi = 0, bv = -1;
    for (let i = 0; i < S * S; i++) if (heat[o + i] > bv) { bv = heat[o + i]; bi = i; }
    const by = (bi / S) | 0, bx = bi % S;
    let s = 0, sx = 0, sy = 0;
    for (let y = Math.max(0, by - 4); y <= Math.min(S - 1, by + 4); y++) for (let x = Math.max(0, bx - 4); x <= Math.min(S - 1, bx + 4); x++) {
      const v = heat[o + y * S + x];
      if (v > 0.3 * bv) { s += v; sx += v * x; sy += v * y; }
    }
    quad.push([(sx / s + 0.5) / S * W, (sy / s + 0.5) / S * H]);
    conf = Math.min(conf, bv);
  }
  return { quad, conf };
}

/* Slides both ends of a side to where the whole side, added up, crosses the strongest edge.
   Summing along the side brings out edges too faint to see at any one point, like white paper on a white desk. */
function settle(p, q, reach) {
  const { ch, w, h } = p, out = [], lines = [];
  let faint = Infinity;
  for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4], L = dist(a, b), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, N = 72, R = reach, D = 2 * R + 1;
    // Profile of brightness steps across the side, per sample point and offset.
    const g = new Float32Array(N * D);
    for (let i = 0; i < N; i++) {
      const f = 0.04 + 0.92 * i / (N - 1), px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f;
      for (let o = -R; o <= R; o++) {
        let v = 0;
        for (let c = 0; c < 3; c++) {
          let d = 0;
          for (const t of [1, 2]) {
            const x1 = Math.round(px + nx * (o + t)), y1 = Math.round(py + ny * (o + t)), x0 = Math.round(px + nx * (o - t)), y0 = Math.round(py + ny * (o - t));
            if (x0 < 0 || y0 < 0 || x1 < 0 || y1 < 0 || x0 >= w || x1 >= w || y0 >= h || y1 >= h) { d = 0; break; }
            d += ch[c][y1 * w + x1] - ch[c][y0 * w + x0];
          }
          v += d / 6;
        }
        g[i * D + o + R] = Math.max(-14, Math.min(14, v)); // one strong spot must not outvote the whole side
      }
    }
    let best = -1, bo = [0, 0];
    for (let o1 = -R; o1 <= R; o1++) for (let o2 = -R; o2 <= R; o2++) {
      let s = 0;
      for (let i = 0; i < N; i++) s += g[i * D + Math.round(o1 + (o2 - o1) * i / (N - 1)) + R];
      const v = Math.abs(s) / N * (1 - 0.35 * (Math.abs(o1) + Math.abs(o2)) / (2 * R));
      if (v > best) { best = v; bo = [o1, o2]; }
    }
    const move = best > 0.5 ? bo : [0, 0], A = [a[0] + nx * move[0], a[1] + ny * move[0]], B = [b[0] + nx * move[1], b[1] + ny * move[1]];
    const l = dist(A, B), c = -(B[1] - A[1]) / l, s = (B[0] - A[0]) / l;
    lines.push([c, s, c * A[0] + s * A[1]]);
    faint = Math.min(faint, best);
  }
  for (let k = 0; k < 4; k++) {
    const [c1, s1, r1] = lines[(k + 3) % 4], [c2, s2, r2] = lines[k], d = c1 * s2 - s1 * c2;
    if (Math.abs(d) < 0.2) return { q, faint };
    out.push([(r1 * s2 - r2 * s1) / d, (c1 * r2 - c2 * r1) / d]);
  }
  if (!isConvex(out) || out.some((c, i) => dist(c, q[i]) > reach * 2.2)) return { q, faint };
  return { q: out, faint };
}

export function overlap(a, b) {
  const clip = (poly, p, q) => {
    const side = r => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]), o = [];
    poly.forEach((c, i) => {
      const e = poly[(i + 1) % poly.length], s1 = side(c), s2 = side(e);
      if (s1 >= 0) o.push(c);
      if (s1 * s2 < 0) { const t = s1 / (s1 - s2); o.push([c[0] + (e[0] - c[0]) * t, c[1] + (e[1] - c[1]) * t]); }
    });
    return o;
  };
  let p = a;
  for (let i = 0; i < 4 && p.length; i++) p = clip(p, b[i], b[(i + 1) % 4]);
  if (p.length < 3) return 0;
  let s = 0;
  p.forEach((c, i) => { const e = p[(i + 1) % p.length]; s += c[0] * e[1] - e[0] * c[1]; });
  const inter = Math.abs(s) / 2;
  return inter / (quadArea(a) + quadArea(b) - inter);
}

/* How much each side looks like a real physical edge: a step of the same sign all the way along.
   Lines of text line up too, but their "edge" comes and goes. */
function evidence(p, ink, q) {
  const { ch, w, h } = p, sides = [];
  for (let k = 0; k < 4; k++) {
    const a = q[k], b = q[(k + 1) % 4], L = dist(a, b), nx = -(b[1] - a[1]) / L, ny = (b[0] - a[0]) / L, N = 80, d = [[], [], []];
    for (let i = 0; i < N; i++) {
      const f = 0.03 + 0.94 * i / (N - 1), px = a[0] + (b[0] - a[0]) * f, py = a[1] + (b[1] - a[1]) * f;
      const at = o => { const x = Math.round(px + nx * o), y = Math.round(py + ny * o); return x < 1 || y < 1 || x >= w - 1 || y >= h - 1 ? -1 : y * w + x; };
      const i2 = at(2), i3 = at(4), o2 = at(-2), o3 = at(-4);
      if (i2 < 0 || i3 < 0 || o2 < 0 || o3 < 0) continue;
      for (let c = 0; c < 3; c++) d[c].push((ch[c][i2] + ch[c][i3] - ch[c][o2] - ch[c][o3]) / 2);
    }
    let best = { t: 0, same: 0.5, step: 0 };
    if (d[0].length > N * 0.4) for (const v of d) {
      const m = v.reduce((s, x) => s + x, 0) / v.length, sd = Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / v.length) + 0.6, t = Math.abs(m) / sd;
      if (t > best.t) best = { t, same: v.filter(x => x * m > 0).length / v.length, step: Math.abs(m) };
    } else best = { t: 0.6, same: 0.75, step: 4 }; // runs along the picture's border: no evidence either way
    sides.push(best);
  }
  // Writing just outside the outline means it probably hugs a block of text, not the page.
  const grow = f => { const c = [0, 1].map(k => q.reduce((s, z) => s + z[k], 0) / 4); return q.map(z => [c[0] + (z[0] - c[0]) * f, c[1] + (z[1] - c[1]) * f]); };
  const inside = (P, x, y) => { let r = true; for (let k = 0; k < 4 && r; k++) { const a = P[k], b = P[(k + 1) % 4]; r = (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]) >= 0; } return r; };
  const A = grow(1.015), B = grow(1.22);
  let n = 0, m = 0;
  for (let y = 2; y < h; y += 4) for (let x = 2; x < w; x += 4) if (inside(B, x, y) && !inside(A, x, y)) { n++; m += ink[y * w + x]; }
  const t = sides.map(z => z.t).sort((x, y) => x - y), c = sides.map(z => z.same).sort((x, y) => x - y), st = sides.map(z => z.step).sort((x, y) => x - y);
  return { t0: Math.min(t[0], 4), t1: Math.min(t[1], 4), c0: c[0], c1: c[1], s0: Math.min(st[0], 12), ink: n ? m / n : 0 };
}

export const NAMES = ['heat', 'plain', 'backing', 'edge', 't0', 't1', 'c0', 'c1', 's0', 'ink', 'area', 'level', 'holds', 'held'];
/* Every outline any finder proposed, with the evidence for and against it. */
export async function candidates(rgba, W, H, run) {
  const small = shrink(rgba, W, H, 1000), p = planes(small), sx = W / p.w, sy = H / p.h, n = p.w * p.h;
  const list = [], add = (q, src) => { if (isConvex(q) && quadArea(q) > 0.03 * n) list.push({ q, ...src }); };
  if (run) {
    const sm = shrink(rgba, W, H, 0, MODEL_SIZE, MODEL_SIZE), looks = [sm.ch, boost(sm, 0, 4), boost(sm, 2, 7)], reach = Math.max(3, Math.round(Math.max(p.w, p.h) / 128 * 0.4));
    for (let i = 0; i < 3; i++) {
      const r = readHeat(await run(pack(looks[i])), p.w, p.h);
      if (r.conf > 0.08) add(settle(p, r.quad.map(c => [c[0] - 0.5, c[1] - 0.5]), reach).q, { heat: r.conf, look: i });
      if (i === 0 && r.conf > 0.9) break; // clear-cut, save the time
    }
  }
  const e = detectPage(rgba, W, H, { least: 0.3 });
  if (e) add(e.quad.map(c => [c[0] / sx - 0.5, c[1] / sy - 0.5]), { edge: e.score });
  if (!list.length) return [];
  const g = new Uint8Array(n);
  for (let i = 0; i < n; i++) g[i] = small.ch[1][i];
  const shut = morph(morph(g, p.w, p.h, 5, 1), p.w, p.h, 5, -1), ink = new Uint8Array(n);
  for (let i = 0; i < n; i++) ink[i] = shut[i] - g[i] > 30 ? 1 : 0;
  for (const c of list) {
    const ev = evidence(p, ink, c.q), mates = list.filter(o => o !== c && overlap(o.q, c.q) > 0.92), rest = list.filter(o => o !== c && !mates.includes(o));
    const encl = (o, i) => { const u = overlap(o.q, i.q); return Math.abs(u - quadArea(i.q) / quadArea(o.q)) < 0.05; };
    c.f = { heat: Math.max(c.heat || 0, ...mates.map(m => m.heat || 0)), plain: Math.max(c.look === 0 ? c.heat : 0, ...mates.map(m => (m.look === 0 ? m.heat : 0))), backing: mates.length, edge: Math.max(c.edge || 0, ...mates.map(m => m.edge || 0)),
      ...ev, area: quadArea(c.q) / n, level: level(c.q, p.w, p.h) ? 1 : 0, holds: rest.some(o => encl(c, o)) ? 1 : 0, held: rest.some(o => encl(o, c)) ? 1 : 0 };
    c.quad = c.q.map(z => [Math.min(W, Math.max(0, (z[0] + 0.5) * sx)), Math.min(H, Math.max(0, (z[1] + 0.5) * sy))]);
  }
  return list;
}
const level = (q, W, H) => Math.max(Math.abs(q[0][1] - q[1][1]), Math.abs(q[2][1] - q[3][1])) < 0.0035 * H && Math.max(Math.abs(q[0][0] - q[3][0]), Math.abs(q[1][0] - q[2][0])) < 0.0035 * W;

// Weights fitted on labelled pictures (test/fit.py), kept apart from the pictures used to measure it.
const FIT = /*FIT*/{"bias": -14.9584, "w": {"heat": 2.755, "plain": 3.717, "backing": 0.2487, "edge": 0.5834, "t0": -0.0414, "t1": -0.4974, "c0": 5.0888, "c1": 9.1874, "s0": 0.0678, "ink": -21.5405, "area": 4.364, "level": -6.3328, "holds": 1.2595, "held": -2.123}}/*END*/;
export const chance = f => {
  let s = FIT.bias; for (const k of NAMES) s += (FIT.w[k] || 0) * f[k]; 
  const p = 1 / (1 + Math.exp(-s));
  // On its own, a near-certain corner model has been right on every real test photo.
  return f.plain > 0.9 && !f.level ? Math.max(p, f.backing || f.edge ? 0.92 : 0.85) : p;
};

/**
 * @param run async (Float32Array 1x3x256x256) => heat maps, or null when the model is not available
 * @returns {{quad, use, sure, conf} | null} use: crop to it. Otherwise keep the whole picture and offer it as a suggestion
 */
export async function locate(rgba, W, H, run) {
  let best = null;
  for (const c of await candidates(rgba, W, H, run)) { const conf = chance(c.f); if (!best || conf > best.conf) best = { quad: c.quad, conf, f: c.f }; }
  return best && { ...best, use: best.conf > 0.5, sure: best.conf > 0.9 };
}

/* For the live camera view: one look, no second pass. */
export async function glance(rgba, W, H, run) {
  if (run) {
    const r = readHeat(await run(pack(shrink(rgba, W, H, 0, MODEL_SIZE, MODEL_SIZE).ch)), W, H);
    if (r.conf > 0.55 && isConvex(r.quad)) return { quad: r.quad, score: r.conf };
  }
  const e = detectPage(rgba, W, H, { fast: true });
  return e && (!run || e.score > 0.8) ? e : null;
}
