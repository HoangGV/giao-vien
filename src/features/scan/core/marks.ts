// Signatures, pen, highlighter, text and black-out boxes, stored as normalized coordinates.
import type { Point2D } from './geometry';

export type ScanMark =
  | { t: 'pen' | 'hl'; c: string; s: number; p: Point2D[] }
  | { t: 'box'; c: string; x: number; y: number; w: number; h: number }
  | { t: 'sign'; c: string; s: number; x: number; y: number; w: number; h: number; strokes: Point2D[][] }
  | { t: 'text'; c: string; s: number; x: number; y: number; v: string; r?: number };

export function drawMark(
  c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  m: ScanMark
): void {
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = m.c;
  const stroke = (pts: Point2D[], X: (x: number) => number, Y: (y: number) => number) => {
    c.beginPath();
    pts.forEach((p, i) => {
      const x = X(p[0]);
      const y = Y(p[1]);
      if (!i) c.moveTo(x, y);
      if (pts.length === 1) c.lineTo(x + 0.01, y);
      else if (i) {
        const q = pts[i - 1];
        c.quadraticCurveTo(X(q[0]), Y(q[1]), (X(q[0]) + x) / 2, (Y(q[1]) + y) / 2);
        if (i === pts.length - 1) c.lineTo(x, y);
      }
    });
    c.stroke();
  };
  if (m.t === 'pen' || m.t === 'hl') {
    if (m.t === 'hl') c.globalCompositeOperation = 'multiply';
    c.lineWidth = m.s * W;
    stroke(
      m.p,
      (x) => x * W,
      (y) => y * H
    );
  } else if (m.t === 'box') {
    c.fillRect(m.x * W, m.y * H, m.w * W, m.h * H);
  } else if (m.t === 'sign') {
    c.lineWidth = m.s * W;
    for (const s of m.strokes) {
      stroke(
        s,
        (x) => (m.x + x * m.w) * W,
        (y) => (m.y + y * m.h) * H
      );
    }
  } else if (m.t === 'text') {
    c.translate(m.x * W, m.y * H);
    c.rotate(((m.r || 0) * Math.PI) / 2);
    c.font = `${m.s * W}px system-ui, -apple-system, "Segoe UI", Roboto, sans-serif`;
    c.textBaseline = 'top';
    m.v.split('\n').forEach((l, i) => c.fillText(l, 0, i * m.s * W * 1.25));
  }
  c.restore();
}

export const drawMarks = (
  c: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D,
  W: number,
  H: number,
  marks?: ScanMark[]
): void => {
  for (const m of marks || []) drawMark(c, W, H, m);
};

// Keeps marks in place when the page turns 90 degrees clockwise. aspect = width / height before the turn.
export function turnMarks(marks: ScanMark[] | undefined, aspect: number): ScanMark[] {
  const p = ([x, y]: Point2D): Point2D => [1 - y, x];
  return (marks || []).map((m) => {
    if (m.t === 'pen' || m.t === 'hl') {
      return { ...m, s: m.s * aspect, p: m.p.map(p) };
    }
    if (m.t === 'box') {
      return { ...m, x: 1 - m.y - m.h, y: m.x, w: m.h, h: m.w };
    }
    if (m.t === 'sign') {
      return {
        ...m,
        s: m.s * aspect,
        x: 1 - m.y - m.h,
        y: m.x,
        w: m.h,
        h: m.w,
        strokes: m.strokes.map((s) => s.map(p)),
      };
    }
    if (m.t === 'text') {
      return {
        ...m,
        s: m.s * aspect,
        x: 1 - m.y,
        y: m.x,
        r: ((m.r || 0) + 1) % 4,
      };
    }
    return m;
  });
}
