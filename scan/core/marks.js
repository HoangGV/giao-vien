// Signatures, pen, highlighter, text and black-out boxes, stored as numbers and drawn on export.
// x and y are fractions of the page; sizes are fractions of the page width.
export function drawMark(c, W, H, m) {
  c.save();
  c.lineCap = c.lineJoin = 'round';
  c.strokeStyle = c.fillStyle = m.c;
  const stroke = (pts, X, Y) => {
    c.beginPath();
    pts.forEach((p, i) => {
      const x = X(p[0]), y = Y(p[1]);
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
    stroke(m.p, x => x * W, y => y * H);
  } else if (m.t === 'box') {
    c.fillRect(m.x * W, m.y * H, m.w * W, m.h * H);
  } else if (m.t === 'sign') {
    c.lineWidth = m.s * W;
    for (const s of m.strokes) stroke(s, x => (m.x + x * m.w) * W, y => (m.y + y * m.h) * H);
  } else if (m.t === 'text') {
    c.translate(m.x * W, m.y * H);
    c.rotate((m.r || 0) * Math.PI / 2);
    c.font = `${m.s * W}px Verdana, sans-serif`;
    c.textBaseline = 'top';
    m.v.split('\n').forEach((l, i) => c.fillText(l, 0, i * m.s * W * 1.25));
  }
  c.restore();
}
export const drawMarks = (c, W, H, marks) => { for (const m of marks || []) drawMark(c, W, H, m); };

// Keeps marks in place when the page turns 90 degrees clockwise. aspect = width / height before the turn.
export function turnMarks(marks, aspect) {
  const p = ([x, y]) => [1 - y, x];
  return (marks || []).map(m => {
    const n = { ...m };
    if (m.s) n.s = m.s * aspect;
    if (m.p) n.p = m.p.map(p);
    if (m.strokes) n.strokes = m.strokes.map(s => s.map(p));
    if (m.w !== undefined) { n.x = 1 - m.y - m.h; n.y = m.x; n.w = m.h; n.h = m.w; }
    else if (m.t === 'text') { n.x = 1 - m.y; n.y = m.x; n.r = ((m.r || 0) + 1) % 4; }
    return n;
  });
}
