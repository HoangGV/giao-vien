/* Luật tính điểm, danh sách việc cần kiểm tra, thống kê. Không đụng giao diện nên kiểm thử được riêng. */
(function (root) {
  'use strict';
  const r2 = (x) => Math.round((x + Number.EPSILON) * 100) / 100;
  const normId = (s) => String(s == null ? '' : s).trim().replace(/^0+(?=.)/, '');
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const fmt = (x) => (x == null ? '–' : String(r2(x)).replace('.', ','));
  const LETTER = ['A', 'B', 'C', 'D'], DS = ['Đ', 'S'];

  // chuẩn hoá chuỗi đáp án: "1A 2B..." / "ABCD" / "Đ S Đ S"
  function parseTN(s, n) {
    const t = String(s || '').toUpperCase().replace(/[^A-D\-]/g, '');
    return t.slice(0, n).padEnd(n, '-');
  }
  function parseDS(s) {
    const t = String(s || '').toUpperCase().replace(/ĐÚNG|DUNG/g, 'Đ').replace(/SAI/g, 'S').replace(/D/g, 'Đ').replace(/[^ĐS\-]/g, '');
    return t.slice(0, 4).padEnd(4, '-');
  }
  function keyOf(exam, made) {
    const codes = exam.codes || [];
    const k = normId(made);
    if (k) { const f = codes.find((c) => normId(c.code) === k); if (f) return f; }
    if (!k && codes.length === 1) return codes[0];           // đề chỉ có một mã: không bắt buộc tô
    return null;
  }
  const rubricOf = (exam, code) => { const r = exam.rubrics || {}; const own = code && r[code]; return (own && own.length ? own : r['*']) || []; };
  const rubricMax = (rb) => r2(rb.reduce((s, c) => s + c.y.reduce((a, y) => a + (+y.diem || 0), 0), 0));
  const maxTN = (e) => r2((e.nTN || 0) * (e.pTN == null ? 0.25 : e.pTN));
  const maxDS = (e) => r2((e.nDS || 0) * 4 * (e.pDS == null ? 0.25 : e.pDS));
  const maxAll = (e, code) => r2(maxTN(e) + maxDS(e) + rubricMax(rubricOf(e, code)));

  function studentOf(paper, cls) {
    if (!cls) return null;
    if (paper.student) return cls.students.find((s) => s.id === paper.student) || null;
    const k = normId(paper.sbd && paper.sbd.s);
    if (!k || /\?/.test(k)) return null;
    return cls.students.find((s) => normId(s.sbd || s.stt) === k) || null;
  }

  // điểm tự luận của một ý: giáo viên sửa > lượt chấm 1
  const tlPoint = (paper, y) => { const o = (paper.ov || {})['y:' + y.id]; return o == null ? y.d : o; };

  // chấm thử từ phiếu khác: chỉ có phần tự luận, không có ô tô
  const looseExam = (e) => ({ ...e, nTN: 0, nDS: 0, codes: e.codes && e.codes.length ? e.codes : [{ code: '1', tn: '', ds: [] }] });
  // so điểm AI với điểm giáo viên chấm tay
  function compare(list) {
    const d = list.filter((x) => x.ai != null && x.gv != null).map((x) => r2(x.ai - x.gv)); if (!d.length) return null;
    const a = d.map(Math.abs); return { n: d.length, mean: r2(a.reduce((s, x) => s + x, 0) / d.length), near: a.filter((x) => x <= 0.25).length, max: Math.max(...a), bias: r2(d.reduce((s, x) => s + x, 0) / d.length) };
  }
  function grade(paper, exam, cls) {
    if (paper.loose) exam = looseExam(exam);
    const ov = paper.ov || {}, ok = paper.ok || {};
    const key = keyOf(exam, paper.code || (paper.made && paper.made.s));
    const st = studentOf(paper, cls);
    const g = { key, student: st, code: key ? key.code : '', tn: [], ds: [], tnOK: 0, dsOK: 0, tnP: null, dsP: null, tlP: null, total: null, issues: [] };
    const add = (k, part, label, hard) => { if (!ok[k]) g.issues.push({ k, part, label, hard: !!hard }); };

    if (!st) add('sbd', 'id', paper.sbd && paper.sbd.s ? `Số báo danh ${paper.sbd.s} không khớp danh sách lớp` : 'Chưa đọc được số báo danh', true);
    else if (!paper.student && paper.sbd && paper.sbd.f) add('sbd', 'id', 'Số báo danh tô chưa rõ');
    if (!key) add('made', 'id', paper.made && paper.made.s ? `Mã đề ${paper.made.s} không có trong bài kiểm tra` : 'Chưa đọc được mã đề', true);
    else if (!paper.code && paper.made && paper.made.f && paper.made.s) add('made', 'id', 'Mã đề tô chưa rõ');

    for (const t of paper.pg || []) if (t.f) add('pg:' + t.n, 'tl', t.f === 'khac' ? `Tờ làm thêm ghi số báo danh ${t.sbd}, khác phiếu chính` : 'Tờ làm thêm chưa tô rõ số báo danh, app gắn vào bài chụp ngay trước');
    const why = { mo: 'tô mờ', nhieu: 'tô từ 2 ô', tay: 'có vết tẩy chưa sạch' };
    if (key) {
      for (let q = 0; q < (exam.nTN || 0); q++) {
        const a = (paper.tn || [])[q] || { v: -1, f: '' }, k = 'tn' + q, v = ov[k] != null ? ov[k] : a.v;
        const right = (key.tn || '')[q], good = v >= 0 && LETTER[v] === right;
        if (good) g.tnOK++;
        g.tn.push({ v, key: right, good, f: a.f, fixed: ov[k] != null });
        if (a.f) add(k, 'tn', `Trắc nghiệm câu ${q + 1}: ${why[a.f]}`);
        if (!right || right === '-') g.noKey = true;
      }
      for (let q = 0; q < (exam.nDS || 0); q++) {
        const row = [];
        for (let y = 0; y < 4; y++) {
          const a = ((paper.ds || [])[q] || [])[y] || { v: -1, f: '' }, k = `ds${q}${'abcd'[y]}`, v = ov[k] != null ? ov[k] : a.v;
          const right = ((key.ds || [])[q] || '')[y], good = v >= 0 && DS[v] === right;
          if (good) g.dsOK++;
          row.push({ v, key: right, good, f: a.f, fixed: ov[k] != null });
          if (a.f) add(k, 'ds', `Đúng sai câu ${q + 1}${'abcd'[y]}: ${why[a.f]}`);
          if (!right || right === '-') g.noKey = true;
        }
        g.ds.push(row);
      }
      g.tnP = r2(g.tnOK * (exam.pTN == null ? 0.25 : exam.pTN));
      g.dsP = r2(g.dsOK * (exam.pDS == null ? 0.25 : exam.pDS));
      const rb = rubricOf(exam, key.code), tl = paper.tl || {};
      g.tlMax = rubricMax(rb); g.hasTL = rb.length > 0;
      if (!rb.length) g.tlP = 0;
      else if (tl.st === 'done' && tl.cau) {
        g.tlP = 0; g.cau = [];
        for (const c of tl.cau) {
          const p = r2(c.y.reduce((s, y) => s + (tlPoint(paper, y) || 0), 0)); g.tlP += p;
          g.cau.push({ so: c.so, p, max: r2(c.y.reduce((s, y) => s + y.max, 0)) });
          for (const f of c.co || []) add(`tl:${c.so}:${f}`, 'tl', `Tự luận câu ${c.so}: ${CO[f] || f}`);
        }
        g.tlP = r2(g.tlP);
        for (const f of tl.co || []) add(`tl:*:${f}`, 'tl', 'Tự luận: ' + (CO[f] || f));
      } else if (tl.st === 'error') add('tlerr', 'tl', 'Tự luận chưa chấm được: ' + (tl.err || 'lỗi kết nối AI'), true);
      g.total = g.tlP == null ? null : r2(g.tnP + g.dsP + g.tlP);
    }
    g.partial = g.tnP == null ? null : r2(g.tnP + g.dsP + (g.tlP || 0));
    g.status = g.issues.length ? 'kt' : g.total == null ? 'cho' : 'xong';
    return g;
  }
  // các trang viết thêm của một bài, theo đúng thứ tự đọc: mặt sau phiếu chính → tờ thêm 1 (trước, sau) → tờ thêm 2…
  const PKIND = { l: '', b: 'back', x1: 'x1', x2: 'x2' };
  const pagesOf = (p) => (p.pg || Array.from({ length: p.pages || 0 }, (_, i) => ({ k: 'b', n: i + 1 }))).map((g) => ({ ...g, side: PKIND[g.k], name: g.k === 'l' ? `Trang ${g.n}` : g.k === 'b' ? 'Mặt sau phiếu chính' : `Tờ thêm ${g.to}, ${g.k === 'x1' ? 'mặt trước' : 'mặt sau'}` })).sort((a, b) => (a.to ? a.to * 2 + (a.k === 'x2' ? 1 : 0) : 0) - (b.to ? b.to * 2 + (b.k === 'x2' ? 1 : 0) : 0) || a.n - b.n);
  const CO = {
    khac: 'cách giải khác hướng dẫn chấm', kho: 'chữ khó đọc hoặc gạch xóa nhiều', hinh: 'có hình vẽ, đồ thị',
    khongso: 'không ghi số câu', logic: 'kết quả và các bước không khớp nhau', lech: 'AI chấm hai lượt ra điểm khác nhau',
    dai: 'bài dài, AI chấm qua bản chép lại từng trang', matsau: 'số báo danh ở mặt sau khác mặt trước', thieu: 'AI trả lời thiếu ý, cần xem lại',
  };

  // hai bài trùng học sinh trong cùng lớp + đề
  function markDup(papers, cls) {
    const seen = {}, dup = {};
    for (const p of papers) { const s = studentOf(p, cls); if (!s) continue; if (seen[s.id]) { dup[p.id] = 1; dup[seen[s.id]] = 1; } else seen[s.id] = p.id; }
    return dup;
  }

  // ---- gộp hai lượt chấm tự luận của AI, ép điểm vào khung hướng dẫn chấm ------
  const clampPt = (v, max, step) => { v = Number(String(v).replace(',', '.')); if (!isFinite(v)) return null; v = Math.min(max, Math.max(0, v)); return r2(Math.min(max, Math.round(v / step) * step)); };
  function mergeTL(rubric, a, b, step) {
    step = step || 0.25;
    const find = (r, so) => ((r && r.cau) || []).find((c) => normId(c.so) === normId(so)) || null;
    const bool = (x) => x === true || x === 'true';
    const out = { st: 'done', cau: [], co: [], nx: String((a && a.nhan_xet) || '').slice(0, 600) };
    if (a && a.loi_khuyen != null) out.lk = String(a.loi_khuyen).slice(0, 600);
    for (const c of rubric) {
      const A = find(a, c.so), B = b ? find(b, c.so) : null, co = new Set();
      const get = (r, y) => ((r && r.y) || []).find((t) => String(t.id) === String(y.id));
      const ys = c.y.map((y) => {
        const pa = get(A, y), pb = get(B, y), max = +y.diem || 0;
        const d1 = pa ? clampPt(pa.diem, max, step) : null, d2 = pb ? clampPt(pb.diem, max, step) : null;
        if (d1 == null && d2 == null && (!A || A.co_lam !== false)) co.add('thieu');
        return { id: y.id, max, d: d1 == null ? (d2 == null ? 0 : d2) : d1, d2: b ? d2 : undefined, cc: String((pa && pa.can_cu) || (pb && pb.can_cu) || '').slice(0, 500), ly: String((pa && pa.ly_do) || (pb && pb.ly_do) || '').slice(0, 500) };
      });
      const s = (k) => r2(ys.reduce((t, y) => t + (y[k] || 0), 0));
      if (b && s('d') !== s('d2')) co.add('lech');
      const any = (f) => bool(A && A[f]) || bool(B && B[f]);
      if (any('cach_khac')) co.add('khac'); if (any('kho_doc')) co.add('kho'); if (any('co_hinh')) co.add('hinh');
      if (any('khong_ghi_so')) co.add('khongso'); if (any('mau_thuan')) co.add('logic');
      const lam = !((A && A.co_lam === false) && (!B || B.co_lam === false));
      if (!lam) co.delete('thieu');
      out.cau.push({ so: c.so, lam, chep: String((A && A.chep_lai) || '').slice(0, 4000), khac: String((A && A.mo_ta_cach_khac) || (B && B.mo_ta_cach_khac) || '').slice(0, 800), y: ys, co: [...co], vt: (A && A.vi_tri) || undefined, loi: (A && Array.isArray(A.loi) ? A.loi : []).slice(0, 6).map((l) => ({ ...(l || {}), ly: String((l && l.giai_thich) || '').trim().slice(0, 300) })).filter((l) => l.ly) });
    }
    return out;
  }
  /* Vị trí AI trả về (ảnh thứ mấy, thang 0–1000; hoặc số dòng của bản chép) → trang và toạ độ trên phiếu.
     meta[i] = { n: trang, x, y, w, h } là vùng phiếu mà ảnh i chụp; lines[i] = { anh, box_2d } là dòng thứ i+1 của bản chép. */
  function placeTL(tl, meta, lines) {
    const at = (v) => { const l = v && lines && v.dong ? lines[Math.round(+v.dong) - 1] : v; return l && meta[Math.round(+l.anh) - 1] ? { ...l, g: meta[Math.round(+l.anh) - 1] } : null; };
    const box = (l) => {
      let b = l.box_2d; if (!Array.isArray(b) || b.length !== 4) return null; b = b.map(Number); if (!b.every(isFinite)) return null;
      if (Math.max(...b) <= 1) b = b.map((x) => x * 1000); let [t, a, d, r] = b.map((x) => Math.min(1000, Math.max(0, x))); if (t > d) [t, d] = [d, t]; if (a > r) [a, r] = [r, a];
      if (d - t < 2 || r - a < 2) return null; const g = l.g; return { n: g.n, x: Math.round(g.x + a / 1000 * g.w), y: Math.round(g.y + t / 1000 * g.h), w: Math.round((r - a) / 1000 * g.w), h: Math.round((d - t) / 1000 * g.h) };
    };
    for (const c of tl.cau) {
      const v = at(c.vt); delete c.vt;
      if (v && c.lam) { const q = box(v); let y = parseFloat(v.y); if (q) c.vt = { n: q.n, y: q.y }; else if (isFinite(y) && y >= 0 && y <= 1000) { if (y > 0 && y < 1) y *= 1000; c.vt = { n: v.g.n, y: Math.round(v.g.y + y / 1000 * v.g.h) }; } }
      c.loi = (c.loi || []).map((l) => { const q = at(l), o = { ly: l.ly }, b2 = q && box(q); return b2 ? { ...b2, ...o } : o; });
    }
    return tl;
  }
  /* Những gì ghi ở cột Điểm, theo thứ tự đọc: mỗi câu một dòng điểm, rồi từng chỗ sai (số thứ tự trùng với số cạnh khung đỏ trên bài).
     pages = [{ n, top, bot }]; high(mục) = chiều cao chữ. Trả về { n: [{ k: 'cau' | 'loi', y, h, … }] }, các mục không đè lên nhau. */
  function marksOf(paper, pages, high) {
    const out = {}, tl = paper.tl || {}; pages.forEach((g) => { out[g.n] = []; }); if (tl.st !== 'done' || !pages.length) return out;
    const at = (n) => pages.find((g) => g.n === n), last = pages[pages.length - 1], put = (g, m, y) => { m.h = high(m); m.y = y; m.c = nh; out[g.n].push(m); };
    let cur = pages[0], y = cur.top, no = 0, nh = 0; const skip = [];
    for (const c of tl.cau) {
      nh++; const pts = c.y.map((t) => tlPoint(paper, t) || 0), m = { k: 'cau', so: c.so, p: r2(pts.reduce((a, b) => a + b, 0)), max: r2(c.y.reduce((a, t) => a + t.max, 0)), sub: pts.length > 1 ? pts.map((p, i) => ({ p, max: c.y[i].max })) : null, gv: c.y.some((t) => (paper.ov || {})['y:' + t.id] != null), lam: c.lam };
      if (!c.lam) { skip.push(m); continue; }
      let g = c.vt && at(c.vt.n); if (g) { cur = g; y = Math.min(g.bot, Math.max(g.top, c.vt.y)); } put(cur, m, y); y += m.h;
      if (m.p >= m.max) continue;
      let L = c.loi || []; if (!L.length) L = c.y.filter((t, i) => pts[i] < t.max && t.ly).map((t) => ({ ly: t.ly }));
      for (const l of L) { const o = { k: 'loi', t: l.ly }; g = l.n != null && at(l.n); if (g) { o.no = ++no; o.box = { x: l.x, y: l.y, w: l.w, h: l.h }; cur = g; y = Math.min(g.bot, Math.max(g.top, l.y)); } put(cur, o, y); y += o.h; }
    }
    skip.forEach((m) => { m.h = high(m); }); let b = last.bot - skip.reduce((s, m) => s + m.h + 4, 0); for (const m of skip) { m.y = b; m.c = ++nh; b += m.h + 4; out[last.n].push(m); }
    for (const g of pages) {                                    // đẩy xuống cho khỏi đè, rồi dồn ngược lên nếu tràn đáy
      const dau = {}; for (const m of out[g.n]) if (!(m.c in dau)) dau[m.c] = m.y;   // lời giải thích luôn đứng liền câu của nó
      const L = out[g.n].map((m, i) => ({ m, i })).sort((a, b2) => dau[a.m.c] - dau[b2.m.c] || a.i - b2.i).map((x) => x.m); out[g.n] = L;
      let e = g.top; for (const m of L) { m.y = Math.max(m.y, e); e = m.y + m.h + 4; }
      e = g.bot; for (let i = L.length - 1; i >= 0; i--) { L[i].y = Math.min(L[i].y, e - L[i].h); e = L[i].y - 4; }
      if (L.length && L[0].y < g.top - 1) out.tran = true;
    }
    return out;
  }
  // ---- nhận xét tích cực và lời khuyên, dựa đúng vào câu được điểm và câu mất điểm --------
  function nhanXet(paper, exam, g) {
    if (!g || !g.key || g.total == null) return { tot: '', ren: '' };
    const kt = g.key.kt || {}, rb = rubricOf(exam, g.code), tl = paper.tl || {}, sua = Object.keys(paper.ov || {}).some((k) => /^y:/.test(k)), tot = [], weak = [], low = (s) => s.charAt(0).toLowerCase() + s.slice(1);
    const max = maxAll(exam, g.code), k = max ? g.total / max : 0, nTN = g.tn.length, nDS = g.ds.length * 4;
    const mo = k >= 0.9 ? 'Em làm bài rất tốt' : k >= 0.8 ? 'Em làm bài tốt' : k >= 0.65 ? 'Em làm bài khá' : k >= 0.5 ? 'Em đã đạt yêu cầu của bài' : 'Em đã cố gắng làm bài';
    if (nTN && g.tnOK === nTN) tot.push(`đúng cả ${nTN} câu trắc nghiệm`); else if (nTN && g.tnOK >= nTN / 2) tot.push(`đúng ${g.tnOK}/${nTN} câu trắc nghiệm`);
    if (nDS && g.dsOK === nDS) tot.push('đúng hết phần đúng sai'); else if (nDS && g.dsOK >= nDS * 0.75) tot.push(`đúng ${g.dsOK}/${nDS} ý đúng sai`);
    const topic = (so) => { const c = rb.find((z) => z.so === so); return (c && c.kt) || ''; }, full = (g.cau || []).filter((c) => c.max && c.p >= c.max);
    if (full.length && full.length === (g.cau || []).length) tot.push('trọn điểm phần tự luận'); else if (full.length) tot.push(`trọn điểm tự luận câu ${full.slice(0, 4).map((c) => c.so + (topic(c.so) ? ` (${low(topic(c.so))})` : '')).join(', ')}${full.length > 4 ? ` và ${full.length - 4} câu khác` : ''}`);
    let a = mo + (tot.length ? `: ${tot.join(', ')}.` : '.'); if (tl.lk != null && tl.nx && !sua) a += ' ' + tl.nx.trim();
    g.tn.forEach((x, i) => { if (!x.good && x.key && x.key !== '-') weak.push([kt.tn && kt.tn[i], 'tn', String(i + 1)]); });
    g.ds.forEach((r, q) => r.forEach((x, y) => { if (!x.good && x.key && x.key !== '-') weak.push([kt.ds && kt.ds[q] && kt.ds[q][y], 'ds', `${q + 1}${'abcd'[y]}`]); }));
    const ai = tl.lk && !sua ? tl.lk.trim() : ''; if (!ai) (g.cau || []).forEach((c) => { if (c.p < c.max) weak.push([topic(c.so), 'tl', c.so]); });
    const N = { tn: 'trắc nghiệm câu', ds: 'đúng sai câu', tl: 'tự luận câu' }, names = (l) => ['tn', 'ds', 'tl'].map((t) => { const z = l.filter((w) => w[1] === t).map((w) => w[2]); return z.length ? `${N[t]} ${z.join(', ')}` : ''; }).filter(Boolean).join('; ');
    const by = new Map(); weak.filter((w) => w[0]).forEach((w) => { const q = w[0].toLowerCase(); if (!by.has(q)) by.set(q, [w[0], []]); by.get(q)[1].push(w); });
    const s = [], bare = weak.filter((w) => !w[0]); if (by.size) s.push(`Em nên xem lại: ${[...by.values()].map(([t, l]) => `${low(t)} (${names(l)})`).join('; ')}.`); if (bare.length) s.push(`Em nên làm lại: ${names(bare)}.`); if (ai) s.push(ai);
    return { tot: a, ren: s.join(' ') || 'Em đạt trọn điểm. Em hãy giữ vững và thử sức với các bài nâng cao.' };
  }
  function checkBack(sbdFront, sbdBack) {
    const a = normId(sbdFront), b = normId(String(sbdBack || '').replace(/\D/g, ''));
    return !a || !b || /\?/.test(a) || a === b;
  }

  // ---- thống kê ---------------------------------------------------------------
  function stats(papers, exam, cls) {
    const gs = papers.map((p) => ({ p, g: grade(p, exam, cls) }));
    const done = gs.filter((x) => x.g.total != null), t = done.map((x) => x.g.total);
    const avg = t.length ? r2(t.reduce((a, b) => a + b, 0) / t.length) : null;
    const bands = [['Dưới 3,5', -1, 3.5], ['3,5 – dưới 5', 3.5, 5], ['5 – dưới 6,5', 5, 6.5], ['6,5 – dưới 8', 6.5, 8], ['8 – 10', 8, 1e9]].map(([n, a, b]) => ({ n, c: t.filter((x) => x >= a && x < b).length }));
    const wrong = {};
    for (const { g } of gs) {
      g.tn.forEach((a, i) => { const k = `${g.code}|Câu ${i + 1} trắc nghiệm`; (wrong[k] = wrong[k] || [0, 0])[1]++; if (!a.good) wrong[k][0]++; });
      g.ds.forEach((r, i) => r.forEach((a, y) => { const k = `${g.code}|Câu ${i + 1}${'abcd'[y]} đúng sai`; (wrong[k] = wrong[k] || [0, 0])[1]++; if (!a.good) wrong[k][0]++; }));
    }
    const many = (exam.codes || []).length > 1;
    const hard = Object.entries(wrong).filter(([, v]) => v[0]).map(([k, v]) => { const [c, n] = k.split('|'); return { n: many ? `${n} (mã ${c})` : n, w: v[0], t: v[1], r: v[0] / v[1] }; }).sort((a, b) => b.r - a.r || b.w - a.w).slice(0, 5);
    return { n: papers.length, done: done.length, avg, max: t.length ? Math.max(...t) : null, min: t.length ? Math.min(...t) : null, bands, hard, check: gs.filter((x) => x.g.issues.length).length };
  }
  // bảng điểm: mỗi học sinh một dòng theo thứ tự danh sách lớp; bài chưa rõ chủ để cuối
  function rows(papers, exam, cls) {
    const dup = markDup(papers, cls), by = {}, orphan = [];
    for (const p of papers.slice().sort((a, b) => a.at - b.at)) { const g = grade(p, exam, cls); if (g.student) by[g.student.id] = { p, g }; else orphan.push({ p, g }); }
    const out = (cls ? cls.students : []).map((s, i) => { const x = by[s.id]; return { s, i, p: x && x.p, g: x && x.g, dup: x && dup[x.p.id], star: !!(x && (x.g.issues.length || dup[x.p.id])) }; });
    orphan.forEach((x) => out.push({ s: null, p: x.p, g: x.g, star: true }));
    return out;
  }

  // ---- danh sách lớp từ bảng tính / văn bản dán --------------------------------
  function parseStudents(aoa) {
    const T = aoa.map((r) => (r || []).map((c) => (c == null ? '' : String(c).trim())));
    const H = { stt: /^(stt|tt|số tt|số thứ tự)$/i, sbd: /^(sbd|số báo danh|mã hs|mã học sinh|mã định danh.*)$/i, name: /^(họ và tên|họ tên|họ và tên học sinh|tên học sinh|học sinh|họ tên học sinh)$/i, ho: /^(họ|họ đệm|họ và tên đệm|họ và đệm|họ lót)$/i, ten: /^(tên|tên hs)$/i, birth: /^(ngày sinh|năm sinh|ngày tháng năm sinh|sinh ngày)$/i };
    let hr = -1, col = {};
    for (let i = 0; i < Math.min(T.length, 25); i++) {
      const c = {}; T[i].forEach((v, j) => { for (const k in H) if (c[k] == null && H[k].test(v.replace(/\s+/g, ' '))) c[k] = j; });
      if (c.name != null || (c.ho != null && c.ten != null)) { hr = i; col = c; break; }
    }
    const out = [];
    const push = (stt, sbd, name, birth) => { name = name.replace(/\s+/g, ' ').trim(); if (!name || /^(tổng|cộng|giáo viên|người lập|hiệu trưởng)/i.test(name)) return; out.push({ id: uid() + out.length, stt: out.length + 1, sbd: String(sbd || '').replace(/\D/g, '').slice(0, 12), name, birth: birth || '' }); };
    if (hr >= 0) {
      for (const r of T.slice(hr + 1)) {
        let name = col.name != null ? r[col.name] : `${r[col.ho] || ''} ${r[col.ten] || ''}`;
        if (col.name != null && col.ten != null && col.ten > col.name && r[col.ten] && !(' ' + name).endsWith(' ' + r[col.ten])) name += ' ' + r[col.ten];
        else if (col.name != null && col.ten == null && r[col.name + 1] && T[hr][col.name + 1] === '' && /^\p{L}+$/u.test(r[col.name + 1])) name += ' ' + r[col.name + 1];
        push(r[col.stt], col.sbd != null ? r[col.sbd] : '', name || '', col.birth != null ? r[col.birth] : '');
      }
    } else {
      for (const r of T) {
        const ws = r.filter((c) => c !== ''); if (!ws.length) continue;
        const nm = ws.filter((c) => /\p{L}{2,}/u.test(c) && !/\d/.test(c)); if (!nm.length) { const m = ws.join(' ').match(/^\d*[.)\s]*(\p{L}[\p{L}\s'-]+)$/u); if (m) push('', '', m[1], ''); continue; }
        const bd = ws.find((c) => /^\d{1,2}[\/.-]\d{1,2}[\/.-]\d{2,4}$/.test(c)), nums = ws.filter((c) => /^\d+$/.test(c));
        push('', nums.length > 1 ? nums[1] : '', nm.slice(0, 2).join(' '), bd || '');
      }
    }
    // số báo danh trên phiếu tối đa 8 chữ số và phải khác nhau; nếu không dùng được thì lấy số thứ tự
    const bad = out.some((s) => !s.sbd || s.sbd.length > 8) || new Set(out.map((s) => normId(s.sbd))).size !== out.length;
    if (bad) out.forEach((s) => { s.sbd = String(s.stt).padStart(2, '0'); });
    return out;
  }
  // ---- dựng bài kiểm tra từ đề + đáp án mà AI đọc được (hai lượt a, b để đối chiếu) ------
  const toNum = (v) => { const x = parseFloat(String(v == null ? '' : v).replace(',', '.')); return isFinite(x) && x > 0 ? r2(x) : 0; };
  const codeNum = (s) => { const t = String(s == null ? '' : s).trim(), d = t.replace(/\D/g, '').slice(0, 4); if (d) return d; const m = t.toUpperCase().match(/(?:^|\s)([A-H])$/); return m ? String('ABCDEFGH'.indexOf(m[1]) + 1) : ''; };
  const ktText = (v) => (v == null || typeof v === 'object' ? '' : String(v).replace(/\s+/g, ' ').replace(/[.;,\s]+$/, '').trim().slice(0, 80));
  function cleanPass(x) {
    x = x || {};
    const P = (k) => { const o = x[k] || {}; return { n: Math.round(toNum(o.so_cau)), d: toNum(o.diem_moi_cau), y: toNum(o.diem_moi_y), tong: toNum(o.tong_diem), bac: o.tinh_theo_bac === true }; };
    const keyed = (o, f) => { const r = {}; if (Array.isArray(o)) o.forEach((v, i) => { r[i + 1] = f(v); }); else for (const k in o || {}) { const i = parseInt(String(k).replace(/\D/g, ''), 10); if (i > 0) r[i] = f(o[k]); } return r; };
    const codes = {};
    for (const m of x.ma_de || []) {
      const c = codeNum(m.ma), t = (codes[c] = codes[c] || { raw: String(m.ma || ''), tn: {}, ds: {}, ngan: {}, ktn: {}, kds: {} });
      const tn = keyed(m.trac_nghiem, (v) => { const l = String(v || '').toUpperCase().match(/[A-D]/); return l ? l[0] : ''; });
      const ds = keyed(m.dung_sai, (v) => parseDS(Array.isArray(v) ? v.map((z) => (z === true ? 'Đ' : z === false ? 'S' : String(z || '').trim().toUpperCase()[0] || '-').replace('D', 'Đ').replace('T', 'Đ').replace('F', 'S')).join('') : v));
      for (const k in tn) if (tn[k]) t.tn[k] = tn[k]; for (const k in ds) if (/[ĐS]/.test(ds[k])) t.ds[k] = ds[k];
      const kt = keyed(m.kien_thuc_tn, ktText), kd = keyed(m.kien_thuc_ds, (v) => (Array.isArray(v) ? v.slice(0, 4).map(ktText) : v && typeof v === 'object' ? ['a', 'b', 'c', 'd'].map((z) => ktText(v[z])) : Array(4).fill(ktText(v))));
      for (const k in kt) if (kt[k]) t.ktn[k] = kt[k]; for (const k in kd) if (kd[k].some(Boolean)) t.kds[k] = kd[k];
      Object.assign(t.ngan, keyed(m.tra_loi_ngan, (v) => String(v == null ? '' : v).slice(0, 200)));
    }
    const tl = (x.tu_luan || []).map((c) => ({ ma: codeNum(c.ma), so: String(c.so || '').replace(/^(câu|bài)\s*/i, '').trim().slice(0, 8), kt: ktText(c.kien_thuc), y: (c.y || []).map((y) => ({ mota: String(y.noi_dung || '').slice(0, 2000), diem: toNum(y.diem) })).filter((y) => y.mota || y.diem) })).filter((c) => c.so && c.y.length);
    return { ten: String(x.ten || '').slice(0, 120), mon: String(x.mon || '').slice(0, 40), tn: P('trac_nghiem'), ds: P('dung_sai'), ngan: P('tra_loi_ngan'), tlTong: toNum((x.tu_luan_tong || {}).tong_diem || x.tu_luan_tong), codes, tl, luuy: (x.luu_y || []).map((t) => String(t).slice(0, 300)).filter(Boolean).slice(0, 6) };
  }
  // tệp dài được đọc thành nhiều phần: gộp lại thành một kết quả
  function joinParts(parts) {
    const big = (k) => parts.reduce((o, p) => { const q = p[k] || {}; for (const f in q) if (q[f] && (!o[f] || (f === 'so_cau' && +q[f] > +o[f]))) o[f] = q[f]; return o; }, {});
    const first = (k) => (parts.find((p) => p[k]) || {})[k] || '';
    const all = (k) => parts.flatMap((p) => p[k] || []);
    return { ten: first('ten'), mon: first('mon'), trac_nghiem: big('trac_nghiem'), dung_sai: big('dung_sai'), tra_loi_ngan: big('tra_loi_ngan'), tu_luan_tong: first('tu_luan_tong'), ma_de: all('ma_de'), tu_luan: all('tu_luan'), luu_y: all('luu_y') };
  }
  function buildExam(a, b, old) {
    const A = cleanPass(a), B = b ? cleanPass(b) : null, notes = [], chk = {}, say = (t) => notes.push(t);
    const e = { id: (old && old.id) || uid(), name: (old && old.name) || A.ten || (B && B.ten) || '', subject: (old && old.subject) || A.mon || (B && B.mon) || '', date: '', codes: [], rubrics: { '*': [] }, oneSide: !!(old && old.oneSide), multi: !!(old && old.multi), chk };
    const names = [...new Set([...Object.keys(A.codes), ...Object.keys((B && B.codes) || {})])];
    const top = (k) => Math.max(A[k].n, B ? B[k].n : 0, 0, ...names.flatMap((c) => [A.codes[c], B && B.codes[c]]).filter(Boolean).flatMap((c) => Object.keys(c[k]).map(Number)));
    const wide = (k, max, what) => { const n = top(k); if (n > max) say(`Đề có ${n} câu ${what}, phiếu chỉ có ${max} câu. Các câu từ ${max + 1} trở đi chưa được tính.`); return Math.min(n, max); };
    e.nTN = wide('tn', 30, 'trắc nghiệm'); e.nDS = wide('ds', 10, 'đúng sai');
    const pt = (k, f, what) => { const x = A[k][f], y = B ? B[k][f] : 0; if (x && y && x !== y) say(`Hai lượt đọc ra hai mức điểm ${what}: ${fmt(x)} và ${fmt(y)}. Đang dùng ${fmt(x)}.`); return x || y; };
    e.pTN = e.nTN ? pt('tn', 'd', 'mỗi câu trắc nghiệm') || (A.tn.tong && r2(A.tn.tong / e.nTN)) || 0 : 0.25;
    if (!e.pTN) { e.pTN = 0.25; say('Tài liệu không ghi điểm mỗi câu trắc nghiệm, đang đặt 0,25.'); }
    e.pDS = 0.25;
    if (e.nDS) {
      const dy = pt('ds', 'y', 'mỗi ý đúng sai'), dc = pt('ds', 'd', 'mỗi câu đúng sai'); e.pDS = dy || (dc && Math.round(dc / 4 * 1000) / 1000) || (A.ds.tong && Math.round(A.ds.tong / e.nDS / 4 * 1000) / 1000) || 0;
      if (!e.pDS) { e.pDS = 0.25; say('Tài liệu không ghi điểm phần đúng sai, đang đặt 0,25 mỗi ý.'); }
      if (A.ds.bac || (B && B.ds.bac)) { say(`Tài liệu tính đúng sai theo bậc (đúng càng nhiều ý, điểm càng tăng nhanh). App tính đều ${fmt(e.pDS)} điểm mỗi ý đúng.`); }
    }
    names.forEach((c, i) => {
      const x = A.codes[c], y = B && B.codes[c], s = x || y, code = c || (names.length === 1 ? '1' : String(i + 1)), miss = [];
      if (!c) say(names.length === 1 ? 'Đề không ghi mã, app đặt tạm là mã 1. Học sinh không cần tô mã đề.' : `Có một bộ đáp án không ghi mã, app đặt tạm là mã ${code}.`);
      else if (!/\d/.test(s.raw)) say(`"${s.raw}" được đổi thành mã ${code} để học sinh tô được trên phiếu.`);
      let tn = ''; for (let q = 1; q <= e.nTN; q++) { const u = x && x.tn[q], v = y && y.tn[q]; tn += u || v || '-'; if (!u && !v) miss.push(`câu ${q}`); if (B && (u || '') !== (v || '')) chk[`${code}|tn${q - 1}`] = 1; }
      const ds = []; for (let q = 1; q <= e.nDS; q++) { const u = (x && x.ds[q]) || '----', v = (y && y.ds[q]) || '----'; let r = ''; for (let k = 0; k < 4; k++) { r += u[k] !== '-' ? u[k] : v[k]; if (B && u[k] !== v[k]) chk[`${code}|ds${q - 1}${'abcd'[k]}`] = 1; } if (/-/.test(r)) miss.push(`đúng sai câu ${q}`); ds.push(r); }
      if (miss.length) say(`Mã ${code} chưa có đáp án: ${miss.slice(0, 8).join(', ')}${miss.length > 8 ? ` và ${miss.length - 8} chỗ khác` : ''}.`);
      const kt = { tn: {}, ds: {} }; for (let q = 1; q <= e.nTN; q++) { const v = (x && x.ktn[q]) || (y && y.ktn[q]); if (v) kt.tn[q - 1] = v; } for (let q = 1; q <= e.nDS; q++) { const v = (x && x.kds[q]) || (y && y.kds[q]); if (v) kt.ds[q - 1] = v; }
      e.codes.push({ code, tn, ds, kt });
    });
    if (!names.length && (e.nTN || e.nDS)) { e.codes.push({ code: '1', tn: ''.padEnd(e.nTN, '-'), ds: Array(e.nDS).fill('----') }); say('Không tìm thấy bảng đáp án trong tệp. Thầy cô nhập đáp án ở bên dưới.'); }
    if (!e.codes.length) e.codes.push({ code: '1', tn: '', ds: [] });
    const diff = Object.keys(chk).length; if (diff) say(`${diff} đáp án đọc chưa chắc, được khoanh cam trong bảng đáp án.`);
    // tự luận: gộp theo mã (trống = dùng chung)
    const T = A.tl.length ? A.tl : B ? B.tl : [], mk = (y) => ({ id: uid() + Math.random().toString(36).slice(2, 5), mota: y.mota, diem: y.diem }), known = new Set(e.codes.map((c) => normId(c.code)));
    for (const c of T) {
      const w = c.ma && e.codes.length > 1 && known.has(normId(c.ma)) ? e.codes.find((k) => normId(k.code) === normId(c.ma)).code : '*', L = (e.rubrics[w] = e.rubrics[w] || []);
      const had = L.find((z) => z.so === c.so); if (had) { if (!c.y.every((y) => had.y.some((z) => z.mota === y.mota))) had.y.push(...c.y.map(mk)); } else L.push({ so: c.so, kt: c.kt, y: c.y.map(mk) });
      if (c.y.some((y) => !y.diem)) say(`Tự luận câu ${c.so} có ý chưa ghi điểm, đang để 0.`);
      if (B && A.tl.length) { const o = B.tl.find((z) => z.so === c.so && z.ma === c.ma), s = (z) => r2(z.y.reduce((t, y) => t + y.diem, 0)); if (!o) say(`Tự luận câu ${c.so} chỉ thấy ở một lượt đọc, cần đối chiếu.`); else if (s(o) !== s(c)) say(`Tự luận câu ${c.so}: hai lượt đọc ra ${fmt(s(c))} và ${fmt(s(o))} điểm. Đang dùng ${fmt(s(c))}.`); }
    }
    // trả lời ngắn: phiếu không có ô riêng → học sinh viết ở phần tự luận, AI chấm theo đáp số
    const nN = top('ngan');
    if (nN) {
      const d = pt('ngan', 'd', 'mỗi câu trả lời ngắn') || (A.ngan.tong && r2(A.ngan.tong / nN)) || 0.25, short = (c) => { const s = A.codes[c] || (B && B.codes[c]) || { ngan: {} }; return Array.from({ length: nN }, (_, i) => ({ so: 'TLN' + (i + 1), y: [mk({ mota: `Trả lời ngắn câu ${i + 1}. Đáp số: ${s.ngan[i + 1] || '[chưa có]'}`, diem: d })] })); };
      const shared = e.rubrics['*'];
      if (names.length <= 1) e.rubrics['*'] = [...short(names[0] || ''), ...shared];
      else names.forEach((c, i) => { const w = e.codes[i].code; e.rubrics[w] = [...short(c), ...((e.rubrics[w] && e.rubrics[w].length) ? e.rubrics[w] : shared.map((z) => ({ so: z.so, kt: z.kt, y: z.y.map(mk) })))]; });
      say(`Đề có ${nN} câu trả lời ngắn mà phiếu không có ô riêng. App chuyển sang phần tự luận: học sinh ghi "TLN1", "TLN2"… ở đầu dòng rồi viết đáp số.`);
    }
    if (!T.length && !nN) say('Không thấy hướng dẫn chấm tự luận trong tệp. Nếu đề có tự luận, thầy cô thêm ở bên dưới.');
    const parts = [['trắc nghiệm', A.tn.tong, maxTN(e)], ['đúng sai', A.ds.tong, maxDS(e)]]; if (!nN) parts.push(['tự luận', A.tlTong, rubricMax(e.rubrics['*'])]);
    for (const [n, doc, now] of parts) if (doc && now && Math.abs(doc - now) > 0.011) say(`Tài liệu ghi phần ${n} ${fmt(doc)} điểm, cộng từng câu lại được ${fmt(now)}.`);
    const off = e.codes.filter((c) => maxAll(e, c.code) !== 10); if (off.length) say(`Tổng điểm đang là ${fmt(maxAll(e, off[0].code))}${e.codes.length > 1 ? ` (mã ${off.map((c) => c.code).join(', ')})` : ''}, khác 10.`);
    A.luuy.forEach(say);
    return { exam: e, notes };
  }
  const api = { placeTL, marksOf, nhanXet, looseExam, compare, pagesOf, buildExam, joinParts, r2, normId, uid, fmt, LETTER, DS, CO, parseTN, parseDS, keyOf, rubricOf, rubricMax, maxTN, maxDS, maxAll, studentOf, tlPoint, grade, markDup, clampPt, mergeTL, checkBack, stats, rows, parseStudents };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Core = api;
})(typeof self !== 'undefined' ? self : this);
