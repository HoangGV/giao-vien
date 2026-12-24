/* Đọc phiếu từ ảnh chụp bằng OpenCV: tìm ô vuông đen → nắn thẳng → đo độ đậm từng ô. */
(function (root) {
  'use strict';
  const S = (typeof module !== 'undefined' && module.exports) ? require('./sheet.js') : root.Sheet;
  const SCALE = 2, OW = S.W * SCALE, OH = S.H * SCALE;

  // ---- hình học -------------------------------------------------------------
  function homography(src, dst) {           // 4 cặp điểm → ma trận 3x3 (src → dst)
    const A = [];
    for (let i = 0; i < 4; i++) {
      const [x, y] = src[i], [u, v] = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u], [0, 0, 0, x, y, 1, -v * x, -v * y, v]);
    }
    for (let c = 0; c < 8; c++) {
      let p = c; for (let r = c + 1; r < 8; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r;
      if (Math.abs(A[p][c]) < 1e-9) return null;
      [A[c], A[p]] = [A[p], A[c]];
      for (let r = 0; r < 8; r++) if (r !== c) { const k = A[r][c] / A[c][c]; for (let j = c; j < 9; j++) A[r][j] -= k * A[c][j]; }
    }
    const h = A.map((r, i) => r[8] / r[i]); h.push(1); return h;
  }
  const apply = (h, x, y) => { const w = h[6] * x + h[7] * y + h[8]; return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]; };

  const TPL = {
    front: { ys: S.FRONT_Y, extra: S.TICKS.map((y) => [761, y]) },
    back: { ys: S.BACK_Y, extra: [] },
    x1: { ys: S.X1_Y, extra: S.TICKS.map((y) => [761, y]) },
    x2: { ys: S.X2_Y, extra: [] },
  };

  // ---- tìm ô vuông đen ------------------------------------------------------
  function findBlobs(cv, gray) {
    const W = gray.cols, H = gray.rows, side = Math.min(W, H);
    const bin = new cv.Mat(), cs = new cv.MatVector(), hi = new cv.Mat();
    let block = Math.round(side / 12) | 1; if (block < 15) block = 15;
    cv.adaptiveThreshold(gray, bin, 255, cv.ADAPTIVE_THRESH_MEAN_C, cv.THRESH_BINARY_INV, block, 18);
    cv.findContours(bin, cs, hi, cv.RETR_LIST, cv.CHAIN_APPROX_NONE);
    const sq = [], bars = [];
    const lo = side * 0.009, up = side * 0.05;
    for (let i = 0; i < cs.size(); i++) {
      const c = cs.get(i), r = cv.boundingRect(c);
      if (r.width >= lo * 0.5 && r.height >= lo * 0.5 && r.width <= up * 1.5 && r.height <= up * 1.5) {
        const a = cv.contourArea(c), rr = cv.minAreaRect(c), w = Math.max(rr.size.width, rr.size.height), h = Math.min(rr.size.width, rr.size.height);
        if (h > 0 && a / (w * h) > 0.8) {
          const m = cv.moments(c), p = { x: m.m10 / m.m00, y: m.m01 / m.m00, s: Math.sqrt(a) };
          const dark = gray.ucharPtr(Math.round(p.y), Math.round(p.x))[0];
          if (dark < 140) {
            if (w / h < 1.75 && w >= lo && w <= up) sq.push(p);
            else if (w / h < 5.5) bars.push(p);
          }
        }
      }
      c.delete();
    }
    bin.delete(); cs.delete(); hi.delete();
    return { sq, bars };
  }

  // ---- khớp 4 góc với mẫu (mặt trước/sau, 4 hướng xoay) ----------------------
  function locate(blobs, W, H) {
    const sq = blobs.sq.slice().sort((a, b) => b.s - a.s).slice(0, 60);
    if (sq.length < 4) return null;
    const pick = (f) => sq.slice().sort((a, b) => f(a) - f(b)).slice(0, 7);
    const TL = pick((p) => p.x + p.y), TR = pick((p) => p.y - p.x), BR = pick((p) => -p.x - p.y), BL = pick((p) => p.x - p.y);
    let best = null;
    const near = (list, q, t) => { let b = null, d = t; for (const p of list) { const e = Math.hypot(p.x - q[0], p.y - q[1]); if (e < d) { d = e; b = p; } } return b; };
    for (const a of TL) for (const b of TR) for (const c of BR) for (const d of BL) {
      if (a === b || b === c || c === d || a === d || a === c || b === d) continue;
      const ss = [a.s, b.s, c.s, d.s], mx = Math.max(...ss), mn = Math.min(...ss);
      if (mx > mn * 2) continue;
      const top = Math.hypot(a.x - b.x, a.y - b.y), bot = Math.hypot(c.x - d.x, c.y - d.y), lef = Math.hypot(a.x - d.x, a.y - d.y), rig = Math.hypot(b.x - c.x, b.y - c.y);
      if (Math.min(top, bot) < Math.max(top, bot) * 0.5 || Math.min(lef, rig) < Math.max(lef, rig) * 0.5) continue;
      // cạnh ô vuông phải đúng tỉ lệ so với bề rộng phiếu (18/728)
      const per = (top + bot + lef + rig) / 2, exp = per * 18 / (728 + 1057), av = (mx + mn) / 2;
      if (av < exp * 0.55 || av > exp * 1.6) continue;
      const q = [a, b, c, d];
      for (let rot = 0; rot < 4; rot++) {
        const im = [0, 1, 2, 3].map((i) => q[(i + rot) % 4]);
        const wide = Math.hypot(im[0].x - im[1].x, im[0].y - im[1].y), tall = Math.hypot(im[0].x - im[3].x, im[0].y - im[3].y);
        if (wide > tall * 1.25) continue;
        for (const side of ['front', 'back', 'x1', 'x2']) {
          const ys = TPL[side].ys, yb = ys[ys.length - 1];
          const h = homography([[33, ys[0]], [761, ys[0]], [761, yb], [33, yb]], im.map((p) => [p.x, p.y]));
          if (!h) continue;
          const tol = wide / 728 * 11;
          let hit = 0, miss = 0; const marks = {};
          for (let r = 0; r < ys.length; r++) for (let k = 0; k < 2; k++) {
            const p = near(sq, apply(h, S.MX[k], ys[r]), tol);
            if (p) { hit++; marks[r + '_' + k] = [p.x, p.y]; } else miss++;
          }
          let ex = 0; for (const t of TPL[side].extra) if (near(blobs.bars, apply(h, t[0], t[1]), tol)) ex++;
          // mặt trước phiếu chính có thêm ô vuông ở Phần II, III: thấy một ô đó thì không phải tờ làm thêm
          if (side === 'x1' && [410, 546].some((y) => S.MX.some((x) => near(sq, apply(h, x, y), tol)))) continue;
          const score = side === 'front' ? hit * 1 + ex * 0.6 - miss * 1.5 : hit * 1.6 - miss * 3;
          const ok = side === 'front' ? hit >= 7 && ex >= 5 : side === 'x1' ? hit === 6 && ex >= 5 : hit === 6;
          if (ok && (!best || score > best.score)) best = { score, side, h, marks, hit, ex, wide };
        }
      }
    }
    return best;
  }

  // ---- nắn từng dải theo các ô vuông hai bên mép (bù giấy cong) ---------------
  function warp(cv, rgba, loc) {
    const ys = TPL[loc.side].ys, out = new cv.Mat(OH, OW, cv.CV_8UC4, new cv.Scalar(255, 255, 255, 255));
    const at = (r, k) => loc.marks[r + '_' + k] || apply(loc.h, S.MX[k], ys[r]);
    for (let r = 0; r < ys.length - 1; r++) {
      const img = [at(r, 0), at(r, 1), at(r + 1, 1), at(r + 1, 0)];
      const y0 = r === 0 ? 0 : ys[r], y1 = r === ys.length - 2 ? S.H : ys[r + 1];
      const src = cv.matFromArray(4, 1, cv.CV_32FC2, img.flat());
      const t = (x, y) => [x * SCALE, (y - y0) * SCALE];
      const dst = cv.matFromArray(4, 1, cv.CV_32FC2, [t(33, ys[r]), t(761, ys[r]), t(761, ys[r + 1]), t(33, ys[r + 1])].flat());
      const M = cv.getPerspectiveTransform(src, dst), band = new cv.Mat(), h = Math.round((y1 - y0) * SCALE);
      cv.warpPerspective(rgba, band, M, new cv.Size(OW, h), cv.INTER_LINEAR, cv.BORDER_REPLICATE);
      const roi = out.roi(new cv.Rect(0, Math.round(y0 * SCALE), OW, h)); band.copyTo(roi);
      roi.delete(); src.delete(); dst.delete(); M.delete(); band.delete();
    }
    return out;
  }

  // ---- độ đậm: kênh đỏ (mực in đỏ biến mất, chì và bút xanh còn lại) chia nền giấy ---
  function inkMap(cv, warped) {
    const ch = new cv.MatVector(); cv.split(warped, ch);
    const red = ch.get(0), small = new cv.Mat(), bg = new cv.Mat();
    cv.resize(red, small, new cv.Size(OW / 8, Math.round(OH / 8)), 0, 0, cv.INTER_AREA);
    const k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9));
    cv.dilate(small, small, k); cv.medianBlur(small, small, 15);
    cv.resize(small, bg, new cv.Size(OW, OH), 0, 0, cv.INTER_LINEAR);
    const ink = new cv.Mat(); cv.divide(red, bg, ink, 255);
    small.delete(); bg.delete(); k.delete(); ch.delete(); red.delete();
    return ink;                            // 255 = giấy trắng, 0 = đen
  }
  // ảnh để xem và gửi AI: chia từng kênh màu cho nền giấy → giấy trắng, hết bóng tối
  function whiten(cv, warped) {
    const ch = new cv.MatVector(), k = cv.getStructuringElement(cv.MORPH_ELLIPSE, new cv.Size(9, 9)); cv.split(warped, ch);
    const outs = new cv.MatVector(), keep = [];
    for (let i = 0; i < 3; i++) {
      const c = ch.get(i), sm = new cv.Mat(), bg = new cv.Mat(), o = new cv.Mat();
      cv.resize(c, sm, new cv.Size(OW / 8, Math.round(OH / 8)), 0, 0, cv.INTER_AREA); cv.dilate(sm, sm, k); cv.medianBlur(sm, sm, 21); cv.resize(sm, bg, new cv.Size(OW, OH), 0, 0, cv.INTER_LINEAR);
      cv.divide(c, bg, o, 250); outs.push_back(o); keep.push(c, sm, bg, o);
    }
    const a = ch.get(3); outs.push_back(a); const res = new cv.Mat(); cv.merge(outs, res);
    keep.forEach((m) => m.delete()); a.delete(); ch.delete(); outs.delete(); k.delete(); return res;
  }
  function darkness(ink, p, r) {
    const R = r * 0.74 * SCALE, cx = p.x * SCALE, cy = p.y * SCALE, d = ink.data, w = ink.cols;
    let s = 0, n = 0;
    for (let y = Math.ceil(cy - R); y <= cy + R; y++) for (let x = Math.ceil(cx - R); x <= cx + R; x++)
      if ((x - cx) ** 2 + (y - cy) ** 2 <= R * R) { s += 255 - d[y * w + x]; n++; }
    return s / n / 255;
  }
  function median(a) { const b = a.slice().sort((x, y) => x - y); return b.length ? b[b.length >> 1] : 0; }

  /* Quy tắc đã thống nhất:
     1 ô rõ → tính; 1 ô mờ → tạm tính + đánh dấu; ≥2 ô → 0 điểm + đánh dấu;
     1 đậm + vết tẩy → tính ô đậm + đánh dấu; trống → 0 điểm. */
  function decide(levels, th) {
    const strong = [], faint = [];
    levels.forEach((v, i) => { if (v >= th.full) strong.push(i); else if (v >= th.faint) faint.push(i); });
    if (strong.length > 1) return { v: -1, f: 'nhieu' };
    if (strong.length === 1) return { v: strong[0], f: faint.length ? 'tay' : '' };
    if (faint.length > 1) return { v: -1, f: 'nhieu' };
    if (faint.length === 1) return { v: faint[0], f: 'mo' };
    // tưởng bỏ trống nhưng có một vệt chì nổi hơn hẳn các ô còn lại → coi là tô rất mờ, để giáo viên xem
    const o = levels.slice().sort((a, b) => b - a);
    if (th.hint !== false && o[0] >= th.faint * 0.5 && o[0] >= 3 * o[1] + 0.01) return { v: levels.indexOf(o[0]), f: 'mo' };
    return { v: -1, f: '' };
  }
  function digits(ink, pos, cols, base, th) {
    const out = []; let flag = '';
    for (let c = 0; c < cols; c++) {
      const lv = []; for (let d = 0; d < 10; d++) lv.push(Math.max(0, darkness(ink, pos(c, d), S.RD) - base));
      const r = decide(lv, { full: th.full, faint: Math.max(th.faint, 0.16), hint: false });
      out.push(r); if (r.f) flag = flag || r.f;
    }
    const s = out.map((r) => (r.v < 0 ? (r.f ? '?' : ' ') : String(r.v))).join('').trim();
    if (/ /.test(s)) flag = flag || 'thieu';
    return { s: s.replace(/ /g, '?'), f: flag };
  }

  function readExtra(ink, th) {                             // tờ làm thêm: số báo danh + tờ số mấy
    const dig = []; for (let c = 0; c < 8; c++) for (let d = 0; d < 10; d++) dig.push(darkness(ink, S.sbd(c, d), S.RD));
    const l = []; for (let i = 0; i < S.MAX_THEM; i++) l.push(darkness(ink, S.to(i), S.RD));
    const t = decide(l, th); return { sbd: digits(ink, S.sbd, S.COLS_SBD, Math.min(0.2, median(dig)), th), to: t.v + 1, toF: t.f };
  }

  const r3 = (x) => Math.round(x * 1000) / 1000;
  function read(cv, ink, th) {
    const all = [];
    for (let q = 0; q < S.MAX_TN; q++) for (let o = 0; o < 4; o++) all.push(darkness(ink, S.tn(q, o), S.R));
    for (let q = 0; q < S.MAX_DS; q++) for (let y = 0; y < 4; y++) for (let o = 0; o < 2; o++) all.push(darkness(ink, S.ds(q, y, o), S.R));
    const base = Math.min(0.08, median(all));
    const dig = []; for (let c = 0; c < 8; c++) for (let d = 0; d < 10; d++) dig.push(darkness(ink, S.sbd(c, d), S.RD));
    const baseD = Math.min(0.2, median(dig));
    const lv = all.map((v) => r3(Math.max(0, v - base)));
    const tn = [], ds = [];
    for (let q = 0; q < S.MAX_TN; q++) { const l = lv.slice(q * 4, q * 4 + 4); tn.push(Object.assign(decide(l, th), { l })); }
    for (let q = 0; q < S.MAX_DS; q++) { const row = []; for (let y = 0; y < 4; y++) { const i = 120 + q * 8 + y * 2, l = lv.slice(i, i + 2); row.push(Object.assign(decide(l, th), { l })); } ds.push(row); }
    return { tn, ds, sbd: digits(ink, S.sbd, S.COLS_SBD, baseD, th), made: digits(ink, S.made, S.COLS_MADE, baseD, th) };
  }

  /* image: {width,height,data RGBA}. Trả về {ok, side, warped(ImageData-like), sbd, made, tn, ds, sharp} */
  function scan(cv, image, th) {
    th = Object.assign({ full: 0.30, faint: 0.10 }, th || {});
    const rgba = cv.matFromImageData(image), g0 = new cv.Mat(), g = new cv.Mat();
    const del = [rgba, g0, g];
    try {
      cv.cvtColor(rgba, g0, cv.COLOR_RGBA2GRAY);
      let loc = null;
      for (const long of [1400, 2000]) {
        const k = Math.min(1, long / Math.max(g0.cols, g0.rows));
        cv.resize(g0, g, new cv.Size(Math.round(g0.cols * k), Math.round(g0.rows * k)), 0, 0, cv.INTER_AREA);
        const l = locate(findBlobs(cv, g), g.cols, g.rows);
        if (l) {
          const z = homography([[0, 0], [g.cols, 0], [g.cols, g.rows], [0, g.rows]], [[0, 0], [g0.cols, 0], [g0.cols, g0.rows], [0, g0.rows]]);
          for (const key in l.marks) l.marks[key] = apply(z, ...l.marks[key]);
          const ys = TPL[l.side].ys, yb = ys[ys.length - 1], c = [[33, ys[0]], [761, ys[0]], [761, yb], [33, yb]];
          l.h = homography(c, c.map((p) => apply(z, ...apply(l.h, p[0], p[1])))); l.wide /= k;
          loc = l; break;
        }
      }
      if (!loc) return { ok: false, why: 'marks' };
      const out = warp(cv, rgba, loc); del.push(out);
      const res = { ok: true, side: loc.side, marks: loc.hit, small: loc.wide < 700 };
      // độ nét: phương sai Laplace quanh vùng chữ in
      const gg = new cv.Mat(), lap = new cv.Mat(), m = new cv.Mat(), sd = new cv.Mat(); del.push(gg, lap, m, sd);
      const roi = out.roi(new cv.Rect(90, loc.side === 'front' ? 500 : loc.side === 'x1' ? 320 : 220, 1400, loc.side === 'front' ? 560 : loc.side === 'x1' ? 180 : 60)); del.push(roi);
      cv.cvtColor(roi, gg, cv.COLOR_RGBA2GRAY); cv.Laplacian(gg, lap, cv.CV_64F); cv.meanStdDev(lap, m, sd);
      res.sharp = Math.round(sd.data64F[0] ** 2);
      if (loc.side === 'x1') { const ink = inkMap(cv, out); del.push(ink); Object.assign(res, readExtra(ink, th)); }
      if (loc.side === 'front') { const ink = inkMap(cv, out); del.push(ink); Object.assign(res, read(cv, ink, th)); }
      const nice = whiten(cv, out); del.push(nice);
      res.warped = { width: OW, height: OH, data: new Uint8ClampedArray(nice.data) };
      return res;
    } finally { del.forEach((x) => x.delete()); }
  }
  const api = { scan, decide, SCALE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.OMR = api;
})(typeof self !== 'undefined' ? self : this);
