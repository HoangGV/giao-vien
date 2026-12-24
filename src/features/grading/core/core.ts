/* Luật tính điểm, danh sách việc cần kiểm tra, thống kê. Giữ nguyên thuật toán lõi. */
import type {
  ClassView,
  EssayResult,
  ExamCodeKey,
  ExamRecord,
  GradeResult,
  GradedTNItem,
  PaperExtraPage,
  PaperRecord,
  RubricQuestion,
  StudentView,
} from './types';

export const r2 = (x: number): number => Math.round((x + Number.EPSILON) * 100) / 100;
export const normId = (s: unknown): string =>
  String(s == null ? '' : s)
    .trim()
    .replace(/^0+(?=.)/, '');
export const uid = (): string => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
export const fmt = (x: number | null | undefined): string =>
  x == null ? '–' : String(r2(x)).replace('.', ',');

export const LETTER = ['A', 'B', 'C', 'D'] as const;
export const DS = ['Đ', 'S'] as const;

export const CO: Record<string, string> = {
  khac: 'cách giải khác hướng dẫn chấm',
  kho: 'chữ khó đọc hoặc gạch xóa nhiều',
  hinh: 'có hình vẽ, đồ thị',
  khongso: 'không ghi số câu',
  logic: 'kết quả và các bước không khớp nhau',
  lech: 'AI chấm hai lượt ra điểm khác nhau',
  dai: 'bài dài, AI chấm qua bản chép lại từng trang',
  matsau: 'số báo danh ở mặt sau khác mặt trước',
  thieu: 'AI trả lời thiếu ý, cần xem lại',
};

export function parseTN(s: unknown, n: number): string {
  const t = String(s || '')
    .toUpperCase()
    .replace(/[^A-D-]/g, '');
  return t.slice(0, n).padEnd(n, '-');
}

export function parseDS(s: unknown): string {
  const t = String(s || '')
    .toUpperCase()
    .replace(/ĐÚNG|DUNG/g, 'Đ')
    .replace(/SAI/g, 'S')
    .replace(/D/g, 'Đ')
    .replace(/[^ĐS-]/g, '');
  return t.slice(0, 4).padEnd(4, '-');
}

export function keyOf(exam: ExamRecord, made: unknown): ExamCodeKey | null {
  const codes = exam.codes || [];
  const k = normId(made);
  if (k) {
    const f = codes.find((c) => normId(c.code) === k);
    if (f) return f;
  }
  if (!k && codes.length === 1) return codes[0];
  return null;
}

export const rubricOf = (exam: ExamRecord, code?: string): RubricQuestion[] => {
  const r = exam.rubrics || {};
  const own = code && r[code];
  return (own && own.length ? own : r['*']) || [];
};

export const rubricMax = (rb: RubricQuestion[]): number =>
  r2(rb.reduce((s, c) => s + c.y.reduce((a, y) => a + (+y.diem || 0), 0), 0));

export const maxTN = (e: ExamRecord): number => r2((e.nTN || 0) * (e.pTN == null ? 0.25 : e.pTN));
export const maxDS = (e: ExamRecord): number =>
  r2((e.nDS || 0) * 4 * (e.pDS == null ? 0.25 : e.pDS));
export const maxAll = (e: ExamRecord, code?: string): number =>
  r2(maxTN(e) + maxDS(e) + rubricMax(rubricOf(e, code)));

export function studentOf(paper: PaperRecord, cls: ClassView | null): StudentView | null {
  if (!cls || cls.students.length === 0) return null;
  if (paper.student) return cls.students.find((s) => s.id === paper.student) || null;
  const k = normId(paper.sbd && paper.sbd.s);
  if (!k || /\?/.test(k)) return null;
  return cls.students.find((s) => normId(s.sbd || s.stt) === k) || null;
}

export const tlPoint = (paper: PaperRecord, y: { id: string; d: number }): number => {
  const o = (paper.ov || {})[`y:${y.id}`];
  return o == null ? y.d : o;
};

export const looseExam = (e: ExamRecord): ExamRecord => ({
  ...e,
  nTN: 0,
  nDS: 0,
  codes: e.codes && e.codes.length ? e.codes : [{ code: '1', tn: '', ds: [] }],
});

export function compare(list: Array<{ ai: number | null; gv: number | null }>) {
  const d = list.filter((x) => x.ai != null && x.gv != null).map((x) => r2(x.ai! - x.gv!));
  if (!d.length) return null;
  const a = d.map(Math.abs);
  return {
    n: d.length,
    mean: r2(a.reduce((s, x) => s + x, 0) / d.length),
    near: a.filter((x) => x <= 0.25).length,
    max: Math.max(...a),
    bias: r2(d.reduce((s, x) => s + x, 0) / d.length),
  };
}

export function grade(paper: PaperRecord, examIn: ExamRecord, cls: ClassView | null): GradeResult {
  const exam = paper.loose ? looseExam(examIn) : examIn;
  const ov = paper.ov || {};
  const ok = paper.ok || {};
  const key = keyOf(exam, paper.code || (paper.made && paper.made.s));
  const st = studentOf(paper, cls);
  const g: GradeResult = {
    key,
    student: st,
    code: key ? key.code : '',
    tn: [],
    ds: [],
    tnOK: 0,
    dsOK: 0,
    tnP: null,
    dsP: null,
    tlP: null,
    total: null,
    partial: null,
    issues: [],
    status: 'cho',
  };
  const add = (k: string, part: 'id' | 'tn' | 'ds' | 'tl', label: string, hard = false) => {
    if (!ok[k]) g.issues.push({ k, part, label, hard });
  };

  // Allow grading even when no class is selected (cls === null or empty):
  // Only flag SBD mismatch if a real class list exists!
  if (cls && cls.students.length > 0) {
    if (!st) {
      add(
        'sbd',
        'id',
        paper.sbd && paper.sbd.s
          ? `Số báo danh ${paper.sbd.s} không khớp danh sách lớp`
          : 'Chưa đọc được số báo danh',
        true
      );
    } else if (!paper.student && paper.sbd && paper.sbd.f) {
      add('sbd', 'id', 'Số báo danh tô chưa rõ');
    }
  } else if (paper.sbd && paper.sbd.f) {
    add('sbd', 'id', 'Số báo danh tô chưa rõ');
  }

  if (!key) {
    add(
      'made',
      'id',
      paper.made && paper.made.s
        ? `Mã đề ${paper.made.s} không có trong bài kiểm tra`
        : 'Chưa đọc được mã đề',
      true
    );
  } else if (!paper.code && paper.made && paper.made.f && paper.made.s) {
    add('made', 'id', 'Mã đề tô chưa rõ');
  }

  for (const t of paper.pg || []) {
    if (t.f) {
      add(
        `pg:${t.n}`,
        'tl',
        t.f === 'khac'
          ? `Tờ làm thêm ghi số báo danh ${t.sbd}, khác phiếu chính`
          : 'Tờ làm thêm chưa tô rõ số báo danh, hệ thống gắn vào bài chụp ngay trước'
      );
    }
  }

  const why: Record<string, string> = {
    mo: 'tô mờ',
    nhieu: 'tô từ 2 ô',
    tay: 'có vết tẩy chưa sạch',
  };

  if (key) {
    for (let q = 0; q < (exam.nTN || 0); q++) {
      const a = (paper.tn || [])[q] || { v: -1, f: '' };
      const k = `tn${q}`;
      const v = ov[k] != null ? ov[k] : a.v;
      const right = (key.tn || '')[q] || '-';
      const good = v >= 0 && LETTER[v] === right;
      if (good) g.tnOK++;
      g.tn.push({ v, key: right, good, f: a.f, fixed: ov[k] != null });
      if (a.f) add(k, 'tn', `Trắc nghiệm câu ${q + 1}: ${why[a.f] || a.f}`);
      if (!right || right === '-') g.noKey = true;
    }

    for (let q = 0; q < (exam.nDS || 0); q++) {
      const row: GradedTNItem[] = [];
      for (let y = 0; y < 4; y++) {
        const a = ((paper.ds || [])[q] || [])[y] || { v: -1, f: '' };
        const k = `ds${q}${'abcd'[y]}`;
        const v = ov[k] != null ? ov[k] : a.v;
        const right = ((key.ds || [])[q] || '')[y] || '-';
        const good = v >= 0 && DS[v] === right;
        if (good) g.dsOK++;
        row.push({ v, key: right, good, f: a.f, fixed: ov[k] != null });
        if (a.f) add(k, 'ds', `Đúng sai câu ${q + 1}${'abcd'[y]}: ${why[a.f] || a.f}`);
        if (!right || right === '-') g.noKey = true;
      }
      g.ds.push(row);
    }

    g.tnP = r2(g.tnOK * (exam.pTN == null ? 0.25 : exam.pTN));
    g.dsP = r2(g.dsOK * (exam.pDS == null ? 0.25 : exam.pDS));
    const rb = rubricOf(exam, key.code);
    const tl = paper.tl || ({} as Partial<EssayResult>);
    g.tlMax = rubricMax(rb);
    g.hasTL = rb.length > 0;

    if (!rb.length) {
      g.tlP = 0;
    } else if (tl.st === 'done' && tl.cau) {
      g.tlP = 0;
      g.cau = [];
      for (const c of tl.cau) {
        const p = r2(c.y.reduce((s, y) => s + (tlPoint(paper, y) || 0), 0));
        g.tlP += p;
        g.cau.push({ so: c.so, p, max: r2(c.y.reduce((s, y) => s + y.max, 0)) });
        for (const f of c.co || []) add(`tl:${c.so}:${f}`, 'tl', `Tự luận câu ${c.so}: ${CO[f] || f}`);
      }
      g.tlP = r2(g.tlP);
      for (const f of tl.co || []) add(`tl:*:${f}`, 'tl', `Tự luận: ${CO[f] || f}`);
    } else if (tl.st === 'error') {
      add('tlerr', 'tl', `Tự luận chưa chấm được: ${tl.err || 'lỗi kết nối AI'}`, true);
    }

    g.total = g.tlP == null ? null : r2(g.tnP + g.dsP + g.tlP);
  }

  g.partial = g.tnP == null ? null : r2(g.tnP + (g.dsP || 0) + (g.tlP || 0));
  g.status = g.issues.length ? 'kt' : g.total == null ? 'cho' : 'xong';
  return g;
}

const PKIND: Record<string, '' | 'back' | 'x1' | 'x2'> = { l: '', b: 'back', x1: 'x1', x2: 'x2' };

export function pagesOf(p: PaperRecord) {
  const list: PaperExtraPage[] =
    p.pg || Array.from({ length: p.pages || 0 }, (_, i) => ({ k: 'b' as const, n: i + 1 }));
  return list
    .map((g) => ({
      ...g,
      side: PKIND[g.k],
      name:
        g.k === 'l'
          ? `Trang ${g.n}`
          : g.k === 'b'
            ? 'Mặt sau phiếu chính'
            : `Tờ thêm ${g.to}, ${g.k === 'x1' ? 'mặt trước' : 'mặt sau'}`,
    }))
    .sort(
      (a, b) =>
        (a.to ? a.to * 2 + (a.k === 'x2' ? 1 : 0) : 0) -
          (b.to ? b.to * 2 + (b.k === 'x2' ? 1 : 0) : 0) || a.n - b.n
    );
}

export function markDup(papers: PaperRecord[], cls: ClassView | null): Record<string, number> {
  const seen: Record<string, string> = {};
  const dup: Record<string, number> = {};
  for (const p of papers) {
    const s = studentOf(p, cls);
    if (!s) continue;
    if (seen[s.id]) {
      dup[p.id] = 1;
      dup[seen[s.id]] = 1;
    } else {
      seen[s.id] = p.id;
    }
  }
  return dup;
}

export const clampPt = (v: unknown, max: number, step: number): number | null => {
  let num = Number(String(v).replace(',', '.'));
  if (!isFinite(num)) return null;
  num = Math.min(max, Math.max(0, num));
  return r2(Math.min(max, Math.round(num / step) * step));
};

export function mergeTL(
  rubric: RubricQuestion[],
  a: Record<string, any> | null,
  b: Record<string, any> | null,
  step = 0.25
): EssayResult {
  const find = (r: Record<string, any> | null, so: string) =>
    ((r && r.cau) || []).find((c: any) => normId(c.so) === normId(so)) || null;
  const bool = (x: unknown) => x === true || x === 'true';
  const out: EssayResult = {
    st: 'done',
    cau: [],
    co: [],
    nx: String((a && a.nhan_xet) || '').slice(0, 600),
  };
  if (a && a.loi_khuyen != null) out.lk = String(a.loi_khuyen).slice(0, 600);

  for (const c of rubric) {
    const A = find(a, c.so);
    const B = b ? find(b, c.so) : null;
    const co = new Set<string>();
    const get = (r: any, y: { id: string }) =>
      ((r && r.y) || []).find((t: any) => String(t.id) === String(y.id));
    const ys = c.y.map((y) => {
      const pa = get(A, y);
      const pb = get(B, y);
      const max = +y.diem || 0;
      const d1 = pa ? clampPt(pa.diem, max, step) : null;
      const d2 = pb ? clampPt(pb.diem, max, step) : null;
      if (d1 == null && d2 == null && (!A || A.co_lam !== false)) co.add('thieu');
      return {
        id: y.id,
        max,
        d: d1 == null ? (d2 == null ? 0 : d2) : d1,
        d2: b ? d2 : undefined,
        cc: String((pa && pa.can_cu) || (pb && pb.can_cu) || '').slice(0, 500),
        ly: String((pa && pa.ly_do) || (pb && pb.ly_do) || '').slice(0, 500),
      };
    });
    const sumKey = (k: 'd' | 'd2') => r2(ys.reduce((t, y) => t + (y[k] || 0), 0));
    if (b && sumKey('d') !== sumKey('d2')) co.add('lech');
    const anyFlag = (f: string) => bool(A && A[f]) || bool(B && B[f]);
    if (anyFlag('cach_khac')) co.add('khac');
    if (anyFlag('kho_doc')) co.add('kho');
    if (anyFlag('co_hinh')) co.add('hinh');
    if (anyFlag('khong_ghi_so')) co.add('khongso');
    if (anyFlag('mau_thuan')) co.add('logic');
    const lam = !((A && A.co_lam === false) && (!B || B.co_lam === false));
    if (!lam) co.delete('thieu');
    out.cau!.push({
      so: c.so,
      lam,
      chep: String((A && A.chep_lai) || '').slice(0, 4000),
      khac: String((A && A.mo_ta_cach_khac) || (B && B.mo_ta_cach_khac) || '').slice(0, 800),
      y: ys,
      co: [...co],
      vt: (A && A.vi_tri) || undefined,
      loi: (A && Array.isArray(A.loi) ? A.loi : [])
        .slice(0, 6)
        .map((l: any) => ({
          ...(l || {}),
          ly: String((l && l.giai_thich) || '').trim().slice(0, 300),
        }))
        .filter((l: any) => l.ly),
    });
  }
  return out;
}

export function placeTL(
  tl: EssayResult,
  meta: Array<{ n: number; x: number; y: number; w: number; h: number }>,
  lines?: Array<{ anh: number; box_2d?: number[] }>
): EssayResult {
  const at = (v: any) => {
    const l = v && lines && v.dong ? lines[Math.round(+v.dong) - 1] : v;
    return l && meta[Math.round(+l.anh) - 1] ? { ...l, g: meta[Math.round(+l.anh) - 1] } : null;
  };
  const box = (l: any) => {
    let b = l.box_2d;
    if (!Array.isArray(b) || b.length !== 4) return null;
    b = b.map(Number);
    if (!b.every(isFinite)) return null;
    if (Math.max(...b) <= 1) b = b.map((x: number) => x * 1000);
    let [t, a, d, r] = b.map((x: number) => Math.min(1000, Math.max(0, x)));
    if (t > d) [t, d] = [d, t];
    if (a > r) [a, r] = [r, a];
    if (d - t < 2 || r - a < 2) return null;
    const g = l.g;
    return {
      n: g.n,
      x: Math.round(g.x + (a / 1000) * g.w),
      y: Math.round(g.y + (t / 1000) * g.h),
      w: Math.round(((r - a) / 1000) * g.w),
      h: Math.round(((d - t) / 1000) * g.h),
    };
  };
  for (const c of tl.cau || []) {
    const v = at(c.vt);
    delete c.vt;
    if (v && c.lam) {
      const q = box(v);
      let y = parseFloat(v.y);
      if (q) c.vt = { n: q.n, y: q.y };
      else if (isFinite(y) && y >= 0 && y <= 1000) {
        if (y > 0 && y < 1) y *= 1000;
        c.vt = { n: v.g.n, y: Math.round(v.g.y + (y / 1000) * v.g.h) };
      }
    }
    c.loi = (c.loi || []).map((l) => {
      const q = at(l);
      const o = { ly: l.ly };
      const b2 = q && box(q);
      return b2 ? { ...b2, ...o } : o;
    });
  }
  return tl;
}

export interface MarkEntry {
  k: 'cau' | 'loi';
  y: number;
  h: number;
  c: number;
  so?: string;
  p?: number;
  max?: number;
  sub?: Array<{ p: number; max: number }> | null;
  gv?: boolean;
  lam?: boolean;
  t?: string;
  no?: number;
  box?: { x: number; y: number; w: number; h: number };
  L?: string[];
}

export function marksOf(
  paper: PaperRecord,
  pages: Array<{ n: number; top: number; bot: number }>,
  high: (m: MarkEntry) => number
): Record<number, MarkEntry[]> & { tran?: boolean } {
  const out: Record<number, MarkEntry[]> & { tran?: boolean } = {};
  const tl = paper.tl || ({} as Partial<EssayResult>);
  pages.forEach((g) => {
    out[g.n] = [];
  });
  if (tl.st !== 'done' || !pages.length || !tl.cau) return out;
  const at = (n: number) => pages.find((g) => g.n === n);
  const last = pages[pages.length - 1];
  let cur = pages[0];
  let y = cur.top;
  let no = 0;
  let nh = 0;
  const skip: MarkEntry[] = [];
  const put = (g: { n: number }, m: MarkEntry, yy: number) => {
    m.h = high(m);
    m.y = yy;
    m.c = nh;
    out[g.n].push(m);
  };

  for (const c of tl.cau) {
    nh++;
    const pts = c.y.map((t) => tlPoint(paper, t) || 0);
    const m: MarkEntry = {
      k: 'cau',
      y: 0,
      h: 0,
      c: nh,
      so: c.so,
      p: r2(pts.reduce((a, b) => a + b, 0)),
      max: r2(c.y.reduce((a, t) => a + t.max, 0)),
      sub: pts.length > 1 ? pts.map((p, i) => ({ p, max: c.y[i].max })) : null,
      gv: c.y.some((t) => (paper.ov || {})[`y:${t.id}`] != null),
      lam: c.lam,
    };
    if (!c.lam) {
      skip.push(m);
      continue;
    }
    const vt = c.vt as { n?: number; y?: number } | undefined;
    let g = vt && vt.n != null ? at(vt.n) : undefined;
    if (g && vt?.y != null) {
      cur = g;
      y = Math.min(g.bot, Math.max(g.top, vt.y));
    }
    put(cur, m, y);
    y += m.h;
    if ((m.p ?? 0) >= (m.max ?? 0)) continue;
    let L = c.loi || [];
    if (!L.length) {
      L = c.y.filter((t, i) => pts[i] < t.max && t.ly).map((t) => ({ ly: t.ly }));
    }
    for (const l of L) {
      const o: MarkEntry = { k: 'loi', y: 0, h: 0, c: nh, t: l.ly };
      g = l.n != null ? at(l.n) : undefined;
      if (g && l.x != null && l.y != null && l.w != null && l.h != null) {
        o.no = ++no;
        o.box = { x: l.x, y: l.y, w: l.w, h: l.h };
        cur = g;
        y = Math.min(g.bot, Math.max(g.top, l.y));
      }
      put(cur, o, y);
      y += o.h;
    }
  }

  skip.forEach((m) => {
    m.h = high(m);
  });
  let b = last.bot - skip.reduce((s, m) => s + m.h + 4, 0);
  for (const m of skip) {
    m.y = b;
    m.c = ++nh;
    b += m.h + 4;
    out[last.n].push(m);
  }
  for (const g of pages) {
    const dau: Record<number, number> = {};
    for (const m of out[g.n]) if (!(m.c in dau)) dau[m.c] = m.y;
    const L = out[g.n]
      .map((m, i) => ({ m, i }))
      .sort((a, b2) => dau[a.m.c] - dau[b2.m.c] || a.i - b2.i)
      .map((x) => x.m);
    out[g.n] = L;
    let e = g.top;
    for (const m of L) {
      m.y = Math.max(m.y, e);
      e = m.y + m.h + 4;
    }
    e = g.bot;
    for (let i = L.length - 1; i >= 0; i--) {
      L[i].y = Math.min(L[i].y, e - L[i].h);
      e = L[i].y - 4;
    }
    if (L.length && L[0].y < g.top - 1) out.tran = true;
  }
  return out;
}

export function nhanXet(paper: PaperRecord, exam: ExamRecord, g: GradeResult | null) {
  if (!g || !g.key || g.total == null) return { tot: '', ren: '' };
  const kt = g.key.kt || {};
  const rb = rubricOf(exam, g.code);
  const tl = paper.tl || ({} as Partial<EssayResult>);
  const sua = Object.keys(paper.ov || {}).some((k) => /^y:/.test(k));
  const tot: string[] = [];
  const weak: Array<[string | undefined, 'tn' | 'ds' | 'tl', string]> = [];
  const low = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
  const max = maxAll(exam, g.code);
  const k = max ? g.total / max : 0;
  const nTN = g.tn.length;
  const nDS = g.ds.length * 4;
  const mo =
    k >= 0.9
      ? 'Em làm bài rất tốt'
      : k >= 0.8
        ? 'Em làm bài tốt'
        : k >= 0.65
          ? 'Em làm bài khá'
          : k >= 0.5
            ? 'Em đã đạt yêu cầu của bài'
            : 'Em đã cố gắng làm bài';
  if (nTN && g.tnOK === nTN) tot.push(`đúng cả ${nTN} câu trắc nghiệm`);
  else if (nTN && g.tnOK >= nTN / 2) tot.push(`đúng ${g.tnOK}/${nTN} câu trắc nghiệm`);
  if (nDS && g.dsOK === nDS) tot.push('đúng hết phần đúng sai');
  else if (nDS && g.dsOK >= nDS * 0.75) tot.push(`đúng ${g.dsOK}/${nDS} ý đúng sai`);

  const topic = (so: string) => {
    const c = rb.find((z) => z.so === so);
    return (c && c.kt) || '';
  };
  const full = (g.cau || []).filter((c) => c.max && c.p >= c.max);
  if (full.length && full.length === (g.cau || []).length) tot.push('trọn điểm phần tự luận');
  else if (full.length) {
    tot.push(
      `trọn điểm tự luận câu ${full
        .slice(0, 4)
        .map((c) => c.so + (topic(c.so) ? ` (${low(topic(c.so))})` : ''))
        .join(', ')}${full.length > 4 ? ` và ${full.length - 4} câu khác` : ''}`
    );
  }
  let a = mo + (tot.length ? `: ${tot.join(', ')}.` : '.');
  if (tl.lk != null && tl.nx && !sua) a += ` ${tl.nx.trim()}`;

  g.tn.forEach((x, i) => {
    if (!x.good && x.key && x.key !== '-') weak.push([kt.tn && kt.tn[i], 'tn', String(i + 1)]);
  });
  g.ds.forEach((r, q) =>
    r.forEach((x, y) => {
      if (!x.good && x.key && x.key !== '-') {
        weak.push([kt.ds && kt.ds[q] && kt.ds[q][y], 'ds', `${q + 1}${'abcd'[y]}`]);
      }
    })
  );
  const ai = tl.lk && !sua ? tl.lk.trim() : '';
  if (!ai) {
    (g.cau || []).forEach((c) => {
      if (c.p < c.max) weak.push([topic(c.so), 'tl', c.so]);
    });
  }

  const N = { tn: 'trắc nghiệm câu', ds: 'đúng sai câu', tl: 'tự luận câu' };
  const names = (l: typeof weak) =>
    (['tn', 'ds', 'tl'] as const)
      .map((t) => {
        const z = l.filter((w) => w[1] === t).map((w) => w[2]);
        return z.length ? `${N[t]} ${z.join(', ')}` : '';
      })
      .filter(Boolean)
      .join('; ');

  const by = new Map<string, [string, typeof weak]>();
  weak
    .filter((w): w is [string, 'tn' | 'ds' | 'tl', string] => Boolean(w[0]))
    .forEach((w) => {
      const q = w[0].toLowerCase();
      if (!by.has(q)) by.set(q, [w[0], []]);
      by.get(q)![1].push(w);
    });
  const s: string[] = [];
  const bare = weak.filter((w) => !w[0]);
  if (by.size) {
    s.push(
      `Em nên xem lại: ${[...by.values()]
        .map(([t, l]) => `${low(t)} (${names(l)})`)
        .join('; ')}.`
    );
  }
  if (bare.length) s.push(`Em nên làm lại: ${names(bare)}.`);
  if (ai) s.push(ai);
  return {
    tot: a,
    ren: s.join(' ') || 'Em đạt trọn điểm. Em hãy giữ vững và thử sức với các bài nâng cao.',
  };
}

export function checkBack(sbdFront: string, sbdBack: string): boolean {
  const a = normId(sbdFront);
  const b = normId(String(sbdBack || '').replace(/\D/g, ''));
  return !a || !b || /\?/.test(a) || a === b;
}

export function stats(papers: PaperRecord[], exam: ExamRecord, cls: ClassView | null) {
  const gs = papers.map((p) => ({ p, g: grade(p, exam, cls) }));
  const done = gs.filter((x) => x.g.total != null);
  const t = done.map((x) => x.g.total!);
  const avg = t.length ? r2(t.reduce((a, b) => a + b, 0) / t.length) : null;
  const bands = (
    [
      ['Dưới 3,5', -1, 3.5],
      ['3,5 – dưới 5', 3.5, 5],
      ['5 – dưới 6,5', 5, 6.5],
      ['6,5 – dưới 8', 6.5, 8],
      ['8 – 10', 8, 1e9],
    ] as const
  ).map(([n, a, b]) => ({ n, c: t.filter((x) => x >= a && x < b).length }));
  const wrong: Record<string, [number, number]> = {};
  for (const { g } of gs) {
    g.tn.forEach((a, i) => {
      const k = `${g.code}|Câu ${i + 1} trắc nghiệm`;
      (wrong[k] = wrong[k] || [0, 0])[1]++;
      if (!a.good) wrong[k][0]++;
    });
    g.ds.forEach((r, i) =>
      r.forEach((a, y) => {
        const k = `${g.code}|Câu ${i + 1}${'abcd'[y]} đúng sai`;
        (wrong[k] = wrong[k] || [0, 0])[1]++;
        if (!a.good) wrong[k][0]++;
      })
    );
  }
  const many = (exam.codes || []).length > 1;
  const hard = Object.entries(wrong)
    .filter(([, v]) => v[0])
    .map(([k, v]) => {
      const [c, n] = k.split('|');
      return { n: many ? `${n} (mã ${c})` : n, w: v[0], t: v[1], r: v[0] / v[1] };
    })
    .sort((a, b) => b.r - a.r || b.w - a.w)
    .slice(0, 5);
  return {
    n: papers.length,
    done: done.length,
    avg,
    max: t.length ? Math.max(...t) : null,
    min: t.length ? Math.min(...t) : null,
    bands,
    hard,
    check: gs.filter((x) => x.g.issues.length).length,
  };
}

export interface ScoreRow {
  s: StudentView | null;
  i?: number;
  p?: PaperRecord;
  g?: GradeResult;
  dup?: boolean;
  star: boolean;
}

export function rows(papers: PaperRecord[], exam: ExamRecord, cls: ClassView | null): ScoreRow[] {
  const dup = markDup(papers, cls);
  const by: Record<string, { p: PaperRecord; g: GradeResult }> = {};
  const orphan: Array<{ p: PaperRecord; g: GradeResult }> = [];
  for (const p of papers.slice().sort((a, b) => a.at - b.at)) {
    const g = grade(p, exam, cls);
    if (g.student) by[g.student.id] = { p, g };
    else orphan.push({ p, g });
  }
  const out: ScoreRow[] = (cls ? cls.students : []).map((s, i) => {
    const x = by[s.id];
    return {
      s,
      i,
      p: x?.p,
      g: x?.g,
      dup: Boolean(x && dup[x.p.id]),
      star: Boolean(x && (x.g.issues.length || dup[x.p.id])),
    };
  });
  orphan.forEach((x) =>
    out.push({
      s: null,
      p: x.p,
      g: x.g,
      star: Boolean(x.g.issues.length || (cls && cls.students.length > 0)),
    })
  );
  return out;
}

const toNum = (v: unknown) => {
  const x = parseFloat(String(v == null ? '' : v).replace(',', '.'));
  return isFinite(x) && x > 0 ? r2(x) : 0;
};
const codeNum = (s: unknown) => {
  const t = String(s == null ? '' : s).trim();
  const d = t.replace(/\D/g, '').slice(0, 4);
  if (d) return d;
  const m = t.toUpperCase().match(/(?:^|\s)([A-H])$/);
  return m ? String('ABCDEFGH'.indexOf(m[1]) + 1) : '';
};
const ktText = (v: unknown) =>
  v == null || typeof v === 'object'
    ? ''
    : String(v)
        .replace(/\s+/g, ' ')
        .replace(/[.;,\s]+$/, '')
        .trim()
        .slice(0, 80);

export function cleanPass(x: Record<string, any> | null) {
  const src = x || {};
  const P = (k: string) => {
    const o = src[k] || {};
    return {
      n: Math.round(toNum(o.so_cau)),
      d: toNum(o.diem_moi_cau),
      y: toNum(o.diem_moi_y),
      tong: toNum(o.tong_diem),
      bac: o.tinh_theo_bac === true,
    };
  };
  const keyed = <T,>(o: any, f: (v: any) => T): Record<number, T> => {
    const r: Record<number, T> = {};
    if (Array.isArray(o)) o.forEach((v, i) => (r[i + 1] = f(v)));
    else {
      for (const k in o || {}) {
        const i = parseInt(String(k).replace(/\D/g, ''), 10);
        if (i > 0) r[i] = f(o[k]);
      }
    }
    return r;
  };
  const codes: Record<
    string,
    {
      raw: string;
      tn: Record<number, string>;
      ds: Record<number, string>;
      ngan: Record<number, string>;
      ktn: Record<number, string>;
      kds: Record<number, string[]>;
    }
  > = {};

  for (const m of src.ma_de || []) {
    const c = codeNum(m.ma);
    const t =
      codes[c] ||
      (codes[c] = { raw: String(m.ma || ''), tn: {}, ds: {}, ngan: {}, ktn: {}, kds: {} });
    const tnMap = keyed(m.trac_nghiem, (v) => {
      const l = String(v || '')
        .toUpperCase()
        .match(/[A-D]/);
      return l ? l[0] : '';
    });
    const dsMap = keyed(m.dung_sai, (v) =>
      parseDS(
        Array.isArray(v)
          ? v
              .map((z) =>
                (z === true
                  ? 'Đ'
                  : z === false
                    ? 'S'
                    : String(z || '').trim().toUpperCase()[0] || '-'
                )
                  .replace('D', 'Đ')
                  .replace('T', 'Đ')
                  .replace('F', 'S')
              )
              .join('')
          : v
      )
    );
    for (const k in tnMap) if (tnMap[k]) t.tn[Number(k)] = tnMap[k];
    for (const k in dsMap) if (/[ĐS]/.test(dsMap[k])) t.ds[Number(k)] = dsMap[k];
    const kt = keyed(m.kien_thuc_tn, ktText);
    const kd = keyed(m.kien_thuc_ds, (v) =>
      Array.isArray(v)
        ? v.slice(0, 4).map(ktText)
        : v && typeof v === 'object'
          ? ['a', 'b', 'c', 'd'].map((z) => ktText(v[z]))
          : Array(4).fill(ktText(v))
    );
    for (const k in kt) if (kt[k]) t.ktn[Number(k)] = kt[k];
    for (const k in kd) if (kd[k].some(Boolean)) t.kds[Number(k)] = kd[k];
    Object.assign(
      t.ngan,
      keyed(m.tra_loi_ngan, (v) => String(v == null ? '' : v).slice(0, 200))
    );
  }
  const tl = (src.tu_luan || [])
    .map((c: any) => ({
      ma: codeNum(c.ma),
      so: String(c.so || '')
        .replace(/^(câu|bài)\s*/i, '')
        .trim()
        .slice(0, 8),
      kt: ktText(c.kien_thuc),
      y: (c.y || [])
        .map((y: any) => ({ mota: String(y.noi_dung || '').slice(0, 2000), diem: toNum(y.diem) }))
        .filter((y: any) => y.mota || y.diem),
    }))
    .filter((c: any) => c.so && c.y.length);
  return {
    ten: String(src.ten || '').slice(0, 120),
    mon: String(src.mon || '').slice(0, 40),
    tn: P('trac_nghiem'),
    ds: P('dung_sai'),
    ngan: P('tra_loi_ngan'),
    tlTong: toNum((src.tu_luan_tong || {}).tong_diem || src.tu_luan_tong),
    codes,
    tl,
    luuy: (src.luu_y || [])
      .map((t: unknown) => String(t).slice(0, 300))
      .filter(Boolean)
      .slice(0, 6),
  };
}

export function joinParts(parts: Array<Record<string, any>>) {
  const big = (k: string) =>
    parts.reduce((o: Record<string, any>, p) => {
      const q = p[k] || {};
      for (const f in q) if (q[f] && (!o[f] || (f === 'so_cau' && +q[f] > +o[f]))) o[f] = q[f];
      return o;
    }, {});
  const first = (k: string) => (parts.find((p) => p[k]) || {})[k] || '';
  const all = (k: string) => parts.flatMap((p) => p[k] || []);
  return {
    ten: first('ten'),
    mon: first('mon'),
    trac_nghiem: big('trac_nghiem'),
    dung_sai: big('dung_sai'),
    tra_loi_ngan: big('tra_loi_ngan'),
    tu_luan_tong: first('tu_luan_tong'),
    ma_de: all('ma_de'),
    tu_luan: all('tu_luan'),
    luu_y: all('luu_y'),
  };
}

export function buildExam(
  a: Record<string, any> | null,
  b?: Record<string, any> | null,
  old?: Partial<ExamRecord>
): { exam: ExamRecord; notes: string[] } {
  const A = cleanPass(a);
  const B = b ? cleanPass(b) : null;
  const notes: string[] = [];
  const chk: Record<string, number> = {};
  const say = (t: string) => notes.push(t);
  const e: ExamRecord = {
    id: (old && old.id) || uid(),
    name: (old && old.name) || A.ten || (B && B.ten) || 'Bài kiểm tra mới',
    subject: (old && old.subject) || A.mon || (B && B.mon) || '',
    date: (old && old.date) || '',
    nTN: 0,
    nDS: 0,
    pTN: 0.25,
    pDS: 0.25,
    codes: [],
    rubrics: { '*': [] },
    oneSide: Boolean(old && old.oneSide),
    multi: Boolean(old && old.multi),
    chk,
  };

  const names = [...new Set([...Object.keys(A.codes), ...Object.keys((B && B.codes) || {})])];
  const top = (k: 'tn' | 'ds' | 'ngan') =>
    Math.max(
      A[k].n,
      B ? B[k].n : 0,
      0,
      ...names
        .flatMap((c) => [A.codes[c], B && B.codes[c]])
        .filter((x): x is NonNullable<typeof x> => Boolean(x))
        .flatMap((c) => Object.keys(c[k]).map(Number))
    );
  const wide = (k: 'tn' | 'ds', max: number, what: string) => {
    const n = top(k);
    if (n > max) {
      say(`Đề có ${n} câu ${what}, phiếu chỉ có ${max} câu. Các câu từ ${max + 1} trở đi chưa được tính.`);
    }
    return Math.min(n, max);
  };
  e.nTN = wide('tn', 30, 'trắc nghiệm');
  e.nDS = wide('ds', 10, 'đúng sai');

  const pt = (k: 'tn' | 'ds' | 'ngan', f: 'd' | 'y', what: string) => {
    const x = A[k][f];
    const y = B ? B[k][f] : 0;
    if (x && y && x !== y) {
      say(`Hai lượt đọc ra hai mức điểm ${what}: ${fmt(x)} và ${fmt(y)}. Đang dùng ${fmt(x)}.`);
    }
    return x || y;
  };
  e.pTN = e.nTN ? pt('tn', 'd', 'mỗi câu trắc nghiệm') || (A.tn.tong && r2(A.tn.tong / e.nTN)) || 0 : 0.25;
  if (!e.pTN) {
    e.pTN = 0.25;
    say('Tài liệu không ghi điểm mỗi câu trắc nghiệm, đang đặt 0,25.');
  }
  e.pDS = 0.25;
  if (e.nDS) {
    const dy = pt('ds', 'y', 'mỗi ý đúng sai');
    const dc = pt('ds', 'd', 'mỗi câu đúng sai');
    e.pDS =
      dy ||
      (dc && Math.round((dc / 4) * 1000) / 1000) ||
      (A.ds.tong && Math.round((A.ds.tong / e.nDS / 4) * 1000) / 1000) ||
      0;
    if (!e.pDS) {
      e.pDS = 0.25;
      say('Tài liệu không ghi điểm phần đúng sai, đang đặt 0,25 mỗi ý.');
    }
    if (A.ds.bac || (B && B.ds.bac)) {
      say(`Tài liệu tính đúng sai theo bậc. Hệ thống tính đều ${fmt(e.pDS)} điểm mỗi ý đúng.`);
    }
  }

  names.forEach((c, i) => {
    const x = A.codes[c];
    const y = B && B.codes[c];
    const s = x || y;
    const code = c || (names.length === 1 ? '1' : String(i + 1));
    const miss: string[] = [];
    if (!c) {
      say(
        names.length === 1
          ? 'Đề không ghi mã, đặt tạm là mã 1. Học sinh không cần tô mã đề.'
          : `Có một bộ đáp án không ghi mã, đặt tạm là mã ${code}.`
      );
    } else if (s && !/\d/.test(s.raw)) {
      say(`"${s.raw}" được đổi thành mã ${code} để học sinh tô được trên phiếu.`);
    }
    let tnStr = '';
    for (let q = 1; q <= e.nTN; q++) {
      const u = x && x.tn[q];
      const v = y && y.tn[q];
      tnStr += u || v || '-';
      if (!u && !v) miss.push(`câu ${q}`);
      if (B && (u || '') !== (v || '')) chk[`${code}|tn${q - 1}`] = 1;
    }
    const dsArr: string[] = [];
    for (let q = 1; q <= e.nDS; q++) {
      const u = (x && x.ds[q]) || '----';
      const v = (y && y.ds[q]) || '----';
      let r = '';
      for (let k = 0; k < 4; k++) {
        r += u[k] !== '-' ? u[k] : v[k];
        if (B && u[k] !== v[k]) chk[`${code}|ds${q - 1}${'abcd'[k]}`] = 1;
      }
      if (/-/.test(r)) miss.push(`đúng sai câu ${q}`);
      dsArr.push(r);
    }
    if (miss.length) {
      say(
        `Mã ${code} chưa có đáp án: ${miss.slice(0, 8).join(', ')}${
          miss.length > 8 ? ` và ${miss.length - 8} chỗ khác` : ''
        }.`
      );
    }
    const kt: { tn: Record<number, string>; ds: Record<number, string[]> } = { tn: {}, ds: {} };
    for (let q = 1; q <= e.nTN; q++) {
      const v = (x && x.ktn[q]) || (y && y.ktn[q]);
      if (v) kt.tn[q - 1] = v;
    }
    for (let q = 1; q <= e.nDS; q++) {
      const v = (x && x.kds[q]) || (y && y.kds[q]);
      if (v) kt.ds[q - 1] = v;
    }
    e.codes.push({ code, tn: tnStr, ds: dsArr, kt });
  });

  if (!names.length && (e.nTN || e.nDS)) {
    e.codes.push({ code: '1', tn: ''.padEnd(e.nTN, '-'), ds: Array(e.nDS).fill('----') });
    say('Không tìm thấy bảng đáp án trong tệp. Thầy cô nhập đáp án ở bên dưới.');
  }
  if (!e.codes.length) e.codes.push({ code: '1', tn: '', ds: [] });
  const diff = Object.keys(chk).length;
  if (diff) say(`${diff} đáp án đọc chưa chắc, đã đánh dấu cần kiểm tra trong bảng đáp án.`);

  const T = A.tl.length ? A.tl : B ? B.tl : [];
  const mk = (y: { mota: string; diem: number }) => ({
    id: uid() + Math.random().toString(36).slice(2, 5),
    mota: y.mota,
    diem: y.diem,
  });
  const known = new Set(e.codes.map((c) => normId(c.code)));
  for (const c of T) {
    const w =
      c.ma && e.codes.length > 1 && known.has(normId(c.ma))
        ? e.codes.find((k) => normId(k.code) === normId(c.ma))!.code
        : '*';
    const L = (e.rubrics[w] = e.rubrics[w] || []);
    const had = L.find((z) => z.so === c.so);
    if (had) {
      if (!c.y.every((y: any) => had.y.some((z) => z.mota === y.mota))) had.y.push(...c.y.map(mk));
    } else {
      L.push({ so: c.so, kt: c.kt, y: c.y.map(mk) });
    }
    if (c.y.some((y: any) => !y.diem)) say(`Tự luận câu ${c.so} có ý chưa ghi điểm, đang để 0.`);
    if (B && A.tl.length) {
      const o = B.tl.find((z: any) => z.so === c.so && z.ma === c.ma);
      const sumQ = (z: any) => r2(z.y.reduce((t: number, y: any) => t + y.diem, 0));
      if (!o) say(`Tự luận câu ${c.so} chỉ thấy ở một lượt đọc, cần đối chiếu.`);
      else if (sumQ(o) !== sumQ(c)) {
        say(
          `Tự luận câu ${c.so}: hai lượt đọc ra ${fmt(sumQ(c))} và ${fmt(sumQ(o))} điểm. Đang dùng ${fmt(sumQ(c))}.`
        );
      }
    }
  }

  const nN = top('ngan');
  if (nN) {
    const d =
      pt('ngan', 'd', 'mỗi câu trả lời ngắn') || (A.ngan.tong && r2(A.ngan.tong / nN)) || 0.25;
    const shortQ = (c: string) => {
      const s = A.codes[c] || (B && B.codes[c]) || { ngan: {} as Record<number, string> };
      return Array.from({ length: nN }, (_, i) => ({
        so: `TLN${i + 1}`,
        y: [mk({ mota: `Trả lời ngắn câu ${i + 1}. Đáp số: ${s.ngan[i + 1] || '[chưa có]'}`, diem: d })],
      }));
    };
    const shared = e.rubrics['*'];
    if (names.length <= 1) e.rubrics['*'] = [...shortQ(names[0] || ''), ...shared];
    else {
      names.forEach((c, i) => {
        const w = e.codes[i].code;
        e.rubrics[w] = [
          ...shortQ(c),
          ...(e.rubrics[w] && e.rubrics[w].length
            ? e.rubrics[w]
            : shared.map((z) => ({ so: z.so, kt: z.kt, y: z.y.map(mk) }))),
        ];
      });
    }
    say(
      `Đề có ${nN} câu trả lời ngắn: đã chuyển sang phần tự luận (học sinh ghi "TLN1", "TLN2"... ở đầu dòng).`
    );
  }
  if (!T.length && !nN) {
    say('Không thấy hướng dẫn chấm tự luận trong tệp. Nếu đề có tự luận, thầy cô có thể thêm bên dưới.');
  }
  const parts: Array<[string, number, number]> = [
    ['trắc nghiệm', A.tn.tong, maxTN(e)],
    ['đúng sai', A.ds.tong, maxDS(e)],
  ];
  if (!nN) parts.push(['tự luận', A.tlTong, rubricMax(e.rubrics['*'])]);
  for (const [n, doc, now] of parts) {
    if (doc && now && Math.abs(doc - now) > 0.011) {
      say(`Tài liệu ghi phần ${n} ${fmt(doc)} điểm, cộng từng câu lại được ${fmt(now)}.`);
    }
  }
  const off = e.codes.filter((c) => maxAll(e, c.code) !== 10);
  if (off.length) {
    say(
      `Tổng điểm đang là ${fmt(maxAll(e, off[0].code))}${
        e.codes.length > 1 ? ` (mã ${off.map((c) => c.code).join(', ')})` : ''
      }, khác 10.`
    );
  }
  A.luuy.forEach(say);
  return { exam: e, notes };
}
