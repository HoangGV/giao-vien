// Pure geometry helpers. A quad is [tl, tr, br, bl], each point [x, y].
export type Point2D = [number, number];
export type Quad = [Point2D, Point2D, Point2D, Point2D];

export const dist = (a: Point2D, b: Point2D): number => Math.hypot(a[0] - b[0], a[1] - b[1]);

export function orderQuad(pts: Point2D[]): Quad {
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
  const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  const p = [...pts].sort(
    (a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx)
  );
  let k = 0;
  let best = Infinity;
  for (let i = 0; i < 4; i++) {
    const s = p[i][0] + p[i][1];
    if (s < best) {
      best = s;
      k = i;
    }
  }
  return [p[k % 4], p[(k + 1) % 4], p[(k + 2) % 4], p[(k + 3) % 4]];
}

export function quadArea(q: Point2D[]): number {
  let s = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    s += a[0] * b[1] - b[0] * a[1];
  }
  return Math.abs(s) / 2;
}

export function isConvex(q: Point2D[]): boolean {
  let sign = 0;
  for (let i = 0; i < 4; i++) {
    const a = q[i];
    const b = q[(i + 1) % 4];
    const c = q[(i + 2) % 4];
    const z = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(z) < 1e-9) return false;
    if (sign && Math.sign(z) !== sign) return false;
    sign = Math.sign(z);
  }
  return true;
}

// Homography mapping the rectangle (0,0)-(w,h) onto quad q. Returns 9 numbers, row-major.
export function rectToQuad(w: number, h: number, q: Point2D[]): number[] {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q;
  const dx1 = x1 - x2;
  const dx2 = x3 - x2;
  const sx = x0 - x1 + x2 - x3;
  const dy1 = y1 - y2;
  const dy2 = y3 - y2;
  const sy = y0 - y1 + y2 - y3;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = (sx * dy2 - dx2 * sy) / den;
  const k = (dx1 * sy - sx * dy1) / den;
  return [
    (x1 - x0 + g * x1) / w,
    (x3 - x0 + k * x3) / h,
    x0,
    (y1 - y0 + g * y1) / w,
    (y3 - y0 + k * y3) / h,
    y0,
    g / w,
    k / h,
    1,
  ];
}

// True width/height ratio of the flat rectangle seen as quad q in an imgW x imgH photo
// (Zhang & He, "Whiteboard scanning"). Falls back to mean side lengths.
export function trueAspect(
  q: Point2D[],
  imgW: number,
  imgH: number,
  lo = 0.5,
  hi = 1,
  usual = 0.65
): number {
  const [tl, tr, br, bl] = q;
  const simple = (dist(tl, tr) + dist(bl, br)) / (dist(tl, bl) + dist(tr, br));
  const u0 = imgW / 2;
  const v0 = imgH / 2;
  const m1: [number, number, number] = [tl[0] - u0, tl[1] - v0, 1];
  const m2: [number, number, number] = [tr[0] - u0, tr[1] - v0, 1];
  const m3: [number, number, number] = [bl[0] - u0, bl[1] - v0, 1];
  const m4: [number, number, number] = [br[0] - u0, br[1] - v0, 1];
  const cross = (a: [number, number, number], b: [number, number, number]): [number, number, number] => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const dot = (a: [number, number, number], b: [number, number, number]) =>
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
  const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
  const n2 = m2.map((v, i) => k2 * v - m1[i]) as [number, number, number];
  const n3 = m3.map((v, i) => k3 * v - m1[i]) as [number, number, number];
  const diag = Math.hypot(imgW, imgH);
  let f2 = -(n2[0] * n3[0] + n2[1] * n3[1]) / (n2[2] * n3[2]);
  if (!(f2 > (lo * diag) ** 2 && f2 < (hi * diag) ** 2)) f2 = (usual * diag) ** 2;
  const len = (n: [number, number, number]) =>
    Math.sqrt((n[0] * n[0] + n[1] * n[1]) / f2 + n[2] * n[2]);
  const r = len(n2) / len(n3);
  return r > simple / 1.6 && r < simple * 1.6 ? r : simple;
}

// Snap to A4 / Letter / card proportions when the estimate is already very close.
export function snapAspect(r: number, kind?: string): number {
  const tall = r < 1;
  const a = tall ? 1 / r : r;
  let best = a;
  let err = kind === 'id' ? 0.12 : 0.045;
  const targets =
    kind === 'id'
      ? [85.6 / 53.98]
      : kind === 'page' || !kind
        ? [Math.SQRT2, 11 / 8.5]
        : [];
  for (const s of targets) {
    const e = Math.abs(a / s - 1);
    if (e < err) {
      err = e;
      best = s;
    }
  }
  return tall ? 1 / best : best;
}
