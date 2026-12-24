/* Đọc phiếu từ ảnh chụp bằng OpenCV: tìm ô vuông đen → nắn thẳng → đo độ đậm từng ô.
   Port nguyên bản thuật toán từ /grade/js/omr.js sang TypeScript. */

import * as S from './sheet';
import type { BubbleChoice, DigitsChoice, OmrScanResult } from './types';

export const SCALE = 2;
const OW = S.W * SCALE;
const OH = S.H * SCALE;

export interface OmrThresholds {
  full: number;
  faint: number;
  hint?: boolean;
}

export interface OmrImageInput {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

interface BlobPoint {
  x: number;
  y: number;
  s: number;
}

interface LocateResult {
  score: number;
  side: 'front' | 'back' | 'x1' | 'x2';
  h: number[];
  marks: Record<string, [number, number]>;
  hit: number;
  ex: number;
  wide: number;
}

// Minimal OpenCV.js typing for OMR operations
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type CvInstance = any;

// ---- hình học -------------------------------------------------------------
function homography(src: Array<[number, number]>, dst: Array<[number, number]>): number[] | null {
  const A: number[][] = [];
  for (let i = 0; i < 4; i++) {
    const [x, y] = src[i];
    const [u, v] = dst[i];
    A.push(
      [x, y, 1, 0, 0, 0, -u * x, -u * y, u],
      [0, 0, 0, x, y, 1, -v * x, -v * y, v]
    );
  }
  for (let c = 0; c < 8; c++) {
    let p = c;
    for (let r = c + 1; r < 8; r++) {
      if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
    }
    if (Math.abs(A[p][c]) < 1e-9) return null;
    [A[c], A[p]] = [A[p], A[c]];
    for (let r = 0; r < 8; r++) {
      if (r !== c) {
        const k = A[r][c] / A[c][c];
        for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j];
      }
    }
  }
  const h = A.map((r, i) => r[8] / r[i]);
  h.push(1);
  return h;
}

function applyH(h: number[], x: number, y: number): [number, number] {
  const w = h[6] * x + h[7] * y + h[8];
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w];
}

const TPL: Record<'front' | 'back' | 'x1' | 'x2', { ys: readonly number[]; extra: Array<[number, number]> }> = {
  front: { ys: S.FRONT_Y, extra: S.TICKS.map((y) => [761, y]) },
  back: { ys: S.BACK_Y, extra: [] },
  x1: { ys: S.X1_Y, extra: S.TICKS.map((y) => [761, y]) },
  x2: { ys: S.X2_Y, extra: [] },
};

// ---- tìm ô vuông đen ------------------------------------------------------
function findBlobs(cv: CvInstance, gray: CvInstance): { sq: BlobPoint[]; bars: BlobPoint[] } {
  const W = gray.cols;
  const H = gray.rows;
  const side = Math.min(W, H);
  const bin = new cv.Mat();
  const cs = new cv.MatVector();
  const hi = new cv.Mat();
  let block = Math.round(side / 12) | 1;
  if (block < 15) block = 15;
  cv.adaptiveThreshold(gray, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 18);
  cv.findContours(bin, cs, hi, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);
  const sq: BlobPoint[] = [];
  const bars: BlobPoint[] = [];
  const lo = side * 0.009;
  const up = side * 0.05;
  for (let i = 0; i < cs.size(); i++) {
    const c = cs.get(i);
    const r = cv.boundingRect(c);
    if (
      r.width >= lo * 0.5 &&
      r.height >= lo * 0.5 &&
      r.width <= up * 1.5 &&
      r.height <= up * 1.5
    ) {
      const a = cv.contourArea(c);
      const rr = cv.minAreaRect(c);
      const w = Math.max(rr.size.width, rr.size.height);
      const h = Math.min(rr.size.width, rr.size.height);
      if (h > 0 && a / (w * h) > 0.8) {
        const m = cv.moments(c);
        const p: BlobPoint = { x: m.m10 / m.m00, y: m.m01 / m.m00, s: Math.sqrt(a) };
        const dark = gray.ucharPtr(Math.round(p.y), Math.round(p.x))[0];
        if (dark < 140) {
          if (w / h < 1.75 && w >= lo && w <= up) sq.push(p);
          else if (w / h < 5.5) bars.push(p);
        }
      }
    }
    c.delete();
  }
  bin.delete();
  cs.delete();
  hi.delete();
  return { sq, bars };
}

// ---- khớp 4 góc với mẫu (mặt trước/sau, 4 hướng xoay) ----------------------
function locate(blobs: { sq: BlobPoint[]; bars: BlobPoint[] }): LocateResult | null {
  const sq = blobs.sq.slice().sort((a, b) => b.s - a.s).slice(0, 60);
  if (sq.length < 4) return null;
  const pick = (f: (p: BlobPoint) => number) => sq.slice().sort((a, b) => f(a) - f(b)).slice(0, 7);
  const TL = pick((p) => p.x + p.y);
  const TR = pick((p) => p.y - p.x);
  const BR = pick((p) => -p.x - p.y);
  const BL = pick((p) => p.x - p.y);
  let best: LocateResult | null = null;
  const near = (list: BlobPoint[], q: [number, number], t: number): BlobPoint | null => {
    let b: BlobPoint | null = null;
    let d = t;
    for (const p of list) {
      const e = Math.hypot(p.x - q[0], p.y - q[1]);
      if (e < d) {
        d = e;
        b = p;
      }
    }
    return b;
  };

  for (const a of TL) {
    for (const b of TR) {
      for (const c of BR) {
        for (const d of BL) {
          if (a === b || b === c || c === d || a === d || a === c || b === d) continue;
          const ss = [a.s, b.s, c.s, d.s];
          const mx = Math.max(...ss);
          const mn = Math.min(...ss);
          if (mx > mn * 2) continue;
          const top = Math.hypot(a.x - b.x, a.y - b.y);
          const bot = Math.hypot(c.x - d.x, c.y - d.y);
          const lef = Math.hypot(a.x - d.x, a.y - d.y);
          const rig = Math.hypot(b.x - c.x, b.y - c.y);
          if (
            Math.min(top, bot) < Math.max(top, bot) * 0.5 ||
            Math.min(lef, rig) < Math.max(lef, rig) * 0.5
          ) {
            continue;
          }
          const per = (top + bot + lef + rig) / 2;
          const exp = (per * 18) / (728 + 1057);
          const av = (mx + mn) / 2;
          if (av < exp * 0.55 || av > exp * 1.6) continue;
          const q = [a, b, c, d];
          for (let rot = 0; rot < 4; rot++) {
            const im = [0, 1, 2, 3].map((i) => q[(i + rot) % 4]);
            const wide = Math.hypot(im[0].x - im[1].x, im[0].y - im[1].y);
            const tall = Math.hypot(im[0].x - im[3].x, im[0].y - im[3].y);
            if (wide > tall * 1.25) continue;
            for (const side of ['front', 'back', 'x1', 'x2'] as const) {
              const ys = TPL[side].ys;
              const yb = ys[ys.length - 1];
              const h = homography(
                [
                  [33, ys[0]],
                  [761, ys[0]],
                  [761, yb],
                  [33, yb],
                ],
                im.map((p) => [p.x, p.y] as [number, number])
              );
              if (!h) continue;
              const tol = (wide / 728) * 11;
              let hit = 0;
              let miss = 0;
              const marks: Record<string, [number, number]> = {};
              for (let r = 0; r < ys.length; r++) {
                for (let k = 0; k < 2; k++) {
                  const p = near(sq, applyH(h, S.MX[k], ys[r]), tol);
                  if (p) {
                    hit++;
                    marks[`${r}_${k}`] = [p.x, p.y];
                  } else {
                    miss++;
                  }
                }
              }
              let ex = 0;
              for (const t of TPL[side].extra) {
                if (near(blobs.bars, applyH(h, t[0], t[1]), tol)) ex++;
              }
              if (
                side === 'x1' &&
                [410, 546].some((y) => S.MX.some((x) => near(sq, applyH(h, x, y), tol)))
              ) {
                continue;
              }
              const score =
                side === 'front' ? hit * 1 + ex * 0.6 - miss * 1.5 : hit * 1.6 - miss * 3;
              const ok =
                side === 'front'
                  ? hit >= 7 && ex >= 5
                  : side === 'x1'
                    ? hit === 6 && ex >= 5
                    : hit === 6;
              if (ok && (!best || score > best.score)) {
                best = { score, side, h, marks, hit, ex, wide };
              }
            }
          }
        }
      }
    }
  }
  return best;
}

// ---- nắn từng dải theo các ô vuông hai bên mép (bù giấy cong) ---------------
function warp(cv: CvInstance, rgba: CvInstance, loc: LocateResult): CvInstance {
  const ys = TPL[loc.side].ys;
  const out = new cv.Mat(OH, OW, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255));
  const at = (r: number, k: number): [number, number] =>
    loc.marks[`${r}_${k}`] || applyH(loc.h, S.MX[k], ys[r]);
  for (let r = 0; r < ys.length - 1; r++) {
    const img = [at(r, 0), at(r, 1), at(r + 1, 1), at(r + 1, 0)];
    const y0 = r === 0 ? 0 : ys[r];
    const y1 = r === ys.length - 2 ? S.H : ys[r + 1];
    const src = cv.matFromArray(4, 1, cv.CV_32FC2, img.flat());
    const t = (x: number, y: number): [number, number] => [x * SCALE, (y - y0) * SCALE];
    const dst = cv.matFromArray(
      4,
      1,
      cv.CV_32FC2,
      [t(33, ys[r]), t(761, ys[r]), t(761, ys[r + 1]), t(33, ys[r + 1])].flat()
    );
    const M = cv.getPerspectiveTransform(src, dst);
    const band = new cv.Mat();
    const h = Math.round((y1 - y0) * SCALE);
    cv.warpPerspective(rgba, band, M, new cv.Size(OW, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
    const roi = out.roi(new cv.Rect(0, Math.round(y0 * SCALE), OW, h));
    band.copyTo(roi);
    roi.delete();
    src.delete();
    dst.delete();
    M.delete();
    band.delete();
  }
  return out;
}

// ---- độ đậm: kênh đỏ (mực in đỏ biến mất, chì và bút xanh còn lại) chia nền giấy ---
function inkMap(cv: CvInstance, warped: CvInstance): CvInstance {
  const ch = new cv.MatVector();
  cv.split(warped, ch);
  const red = ch.get(0);
  const small = new cv.Mat();
  const bg = new cv.Mat();
  cv.resize(red, small, new cv.Size(OW / 8, Math.round(OH / 8)), 0, 0, cv.INTER_AREA);
  const k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9));
  cv.dilate(small, small, k);
  cv.medianBlur(small, small, 15);
  cv.resize(small, bg, new cv.Size(OW, OH), 0, 0, cv.INTER_LINEAR);
  const ink = new cv.Mat();
  cv.divide(red, bg, ink, 255);
  small.delete();
  bg.delete();
  k.delete();
  ch.delete();
  red.delete();
  return ink;
}

// ảnh để xem và gửi AI: chia từng kênh màu cho nền giấy → giấy trắng, hết bóng tối
function whiten(cv: CvInstance, warped: CvInstance): CvInstance {
  const ch = new cv.MatVector();
  const k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9));
  cv.split(warped, ch);
  const outs = new cv.MatVector();
  const keep: CvInstance[] = [];
  for (let i = 0; i < 3; i++) {
    const c = ch.get(i);
    const sm = new cv.Mat();
    const bg = new cv.Mat();
    const o = new cv.Mat();
    cv.resize(c, sm, new cv.Size(OW / 8, Math.round(OH / 8)), 0, 0, cv.INTER_AREA);
    cv.dilate(sm, sm, k);
    cv.medianBlur(sm, sm, 21);
    cv.resize(sm, bg, new cv.Size(OW, OH), 0, 0, cv.INTER_LINEAR);
    cv.divide(c, bg, o, 250);
    outs.push_back(o);
    keep.push(c, sm, bg, o);
  }
  const a = ch.get(3);
  outs.push_back(a);
  const res = new cv.Mat();
  cv.merge(outs, res);
  keep.forEach((m) => m.delete());
  a.delete();
  ch.delete();
  outs.delete();
  k.delete();
  return res;
}

function darkness(ink: CvInstance, p: { x: number; y: number }, r: number): number {
  const R = r * 0.74 * SCALE;
  const cx = p.x * SCALE;
  const cy = p.y * SCALE;
  const d = ink.data as Uint8Array;
  const w = ink.cols as number;
  let s = 0;
  let n = 0;
  for (let y = Math.ceil(cy - R); y <= cy + R; y++) {
    for (let x = Math.ceil(cx - R); x <= cx + R; x++) {
      if ((x - cx) ** 2 + (y - cy) ** 2 <= R * R) {
        s += 255 - d[y * w + x];
        n++;
      }
    }
  }
  return s / n / 255;
}

function median(a: number[]): number {
  const b = a.slice().sort((x, y) => x - y);
  return b.length ? b[b.length >> 1] : 0;
}

export function decide(levels: number[], th: OmrThresholds): BubbleChoice {
  const strong: number[] = [];
  const faint: number[] = [];
  levels.forEach((v, i) => {
    if (v >= th.full) strong.push(i);
    else if (v >= th.faint) faint.push(i);
  });
  if (strong.length > 1) return { v: -1, f: 'nhieu' };
  if (strong.length === 1) return { v: strong[0], f: faint.length ? 'tay' : '' };
  if (faint.length > 1) return { v: -1, f: 'nhieu' };
  if (faint.length === 1) return { v: faint[0], f: 'mo' };
  const o = levels.slice().sort((a, b) => b - a);
  if (th.hint !== false && o[0] >= th.faint * 0.5 && o[0] >= 3 * o[1] + 0.01) {
    return { v: levels.indexOf(o[0]), f: 'mo' };
  }
  return { v: -1, f: '' };
}

function digits(
  ink: CvInstance,
  pos: (col: number, digit: number) => { x: number; y: number },
  cols: number,
  base: number,
  th: OmrThresholds
): DigitsChoice {
  const out: BubbleChoice[] = [];
  let flag = '';
  for (let c = 0; c < cols; c++) {
    const lv: number[] = [];
    for (let d = 0; d < 10; d++) {
      lv.push(Math.max(0, darkness(ink, pos(c, d), S.RD) - base));
    }
    const r = decide(lv, { full: th.full, faint: Math.max(th.faint, 0.16), hint: false });
    out.push(r);
    if (r.f) flag = flag || r.f;
  }
  const s = out.map((r) => (r.v < 0 ? (r.f ? '?' : ' ') : String(r.v))).join('').trim();
  if (/ /.test(s)) flag = flag || 'thieu';
  return { s: s.replace(/ /g, '?'), f: flag };
}

function readExtra(
  ink: CvInstance,
  th: OmrThresholds
): { sbd: DigitsChoice; to: number; toF: string } {
  const dig: number[] = [];
  for (let c = 0; c < 8; c++) {
    for (let d = 0; d < 10; d++) dig.push(darkness(ink, S.sbd(c, d), S.RD));
  }
  const l: number[] = [];
  for (let i = 0; i < S.MAX_THEM; i++) l.push(darkness(ink, S.to(i), S.RD));
  const t = decide(l, th);
  return {
    sbd: digits(ink, S.sbd, S.COLS_SBD, Math.min(0.2, median(dig)), th),
    to: t.v + 1,
    toF: t.f,
  };
}

const r3 = (x: number) => Math.round(x * 1000) / 1000;

function readFront(
  ink: CvInstance,
  th: OmrThresholds
): { tn: BubbleChoice[]; ds: BubbleChoice[][]; sbd: DigitsChoice; made: DigitsChoice } {
  const all: number[] = [];
  for (let q = 0; q < S.MAX_TN; q++) {
    for (let o = 0; o < 4; o++) all.push(darkness(ink, S.tn(q, o), S.R));
  }
  for (let q = 0; q < S.MAX_DS; q++) {
    for (let y = 0; y < 4; y++) {
      for (let o = 0; o < 2; o++) all.push(darkness(ink, S.ds(q, y, o), S.R));
    }
  }
  const base = Math.min(0.08, median(all));
  const dig: number[] = [];
  for (let c = 0; c < 8; c++) {
    for (let d = 0; d < 10; d++) dig.push(darkness(ink, S.sbd(c, d), S.RD));
  }
  const baseD = Math.min(0.2, median(dig));
  const lv = all.map((v) => r3(Math.max(0, v - base)));
  const tn: BubbleChoice[] = [];
  const ds: BubbleChoice[][] = [];
  for (let q = 0; q < S.MAX_TN; q++) {
    const l = lv.slice(q * 4, q * 4 + 4);
    tn.push(Object.assign(decide(l, th), { l }));
  }
  for (let q = 0; q < S.MAX_DS; q++) {
    const row: BubbleChoice[] = [];
    for (let y = 0; y < 4; y++) {
      const i = 120 + q * 8 + y * 2;
      const l = lv.slice(i, i + 2);
      row.push(Object.assign(decide(l, th), { l }));
    }
    ds.push(row);
  }
  return {
    tn,
    ds,
    sbd: digits(ink, S.sbd, S.COLS_SBD, baseD, th),
    made: digits(ink, S.made, S.COLS_MADE, baseD, th),
  };
}

export function scanSheet(
  cv: CvInstance,
  image: OmrImageInput,
  thresholds?: Partial<OmrThresholds>
): OmrScanResult {
  const th: OmrThresholds = { full: 0.3, faint: 0.1, ...(thresholds || {}) };
  const rgba = cv.matFromImageData(image);
  const g0 = new cv.Mat();
  const g = new cv.Mat();
  const del: CvInstance[] = [rgba, g0, g];
  try {
    cv.cvtColor(rgba, g0, cv.COLOR_RGBA2GRAY);
    let loc: LocateResult | null = null;
    for (const long of [1400, 2000]) {
      const k = Math.min(1, long / Math.max(g0.cols, g0.rows));
      cv.resize(
        g0,
        g,
        new cv.Size(Math.round(g0.cols * k), Math.round(g0.rows * k)),
        0,
        0,
        cv.INTER_AREA
      );
      const l = locate(findBlobs(cv, g));
      if (l) {
        const z = homography(
          [
            [0, 0],
            [g.cols, 0],
            [g.cols, g.rows],
            [0, g.rows],
          ],
          [
            [0, 0],
            [g0.cols, 0],
            [g0.cols, g0.rows],
            [0, g0.rows],
          ]
        );
        if (z) {
          for (const key in l.marks) {
            const pt = l.marks[key];
            l.marks[key] = applyH(z, pt[0], pt[1]);
          }
          const ys = TPL[l.side].ys;
          const yb = ys[ys.length - 1];
          const c: Array<[number, number]> = [
            [33, ys[0]],
            [761, ys[0]],
            [761, yb],
            [33, yb],
          ];
          const nextH = homography(
            c,
            c.map((p) => {
              const q = applyH(l.h, p[0], p[1]);
              return applyH(z, q[0], q[1]);
            })
          );
          if (nextH) l.h = nextH;
          l.wide /= k;
          loc = l;
          break;
        }
      }
    }
    if (!loc) return { ok: false, why: 'marks' };
    const out = warp(cv, rgba, loc);
    del.push(out);
    const res: OmrScanResult = {
      ok: true,
      side: loc.side,
      marks: loc.hit,
      small: loc.wide < 700,
    };
    const gg = new cv.Mat();
    const lap = new cv.Mat();
    const m = new cv.Mat();
    const sd = new cv.Mat();
    del.push(gg, lap, m, sd);
    const roi = out.roi(
      new cv.Rect(
        90,
        loc.side === 'front' ? 500 : loc.side === 'x1' ? 320 : 220,
        1400,
        loc.side === 'front' ? 560 : loc.side === 'x1' ? 180 : 60
      )
    );
    del.push(roi);
    cv.cvtColor(roi, gg, cv.COLOR_RGBA2GRAY);
    cv.Laplacian(gg, lap, cv.CV_64F);
    cv.meanStdDev(lap, m, sd);
    res.sharp = Math.round(sd.data64F[0] ** 2);
    if (loc.side === 'x1') {
      const ink = inkMap(cv, out);
      del.push(ink);
      Object.assign(res, readExtra(ink, th));
    }
    if (loc.side === 'front') {
      const ink = inkMap(cv, out);
      del.push(ink);
      Object.assign(res, readFront(ink, th));
    }
    const nice = whiten(cv, out);
    del.push(nice);
    res.warped = { width: OW, height: OH, data: new Uint8ClampedArray(nice.data) };
    return res;
  } finally {
    del.forEach((x) => x.delete());
  }
}
