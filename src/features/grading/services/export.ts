/* Xuất PDF (pdfmake), Excel (xlsx-js-style), đọc DOCX (mammoth) & PDF (pdfjs-dist).
   Giữ nguyên logic xuất file từ /grade/js/export.js, đổi thương hiệu sang GV Star. */

import * as C from '../core/core';
import * as S from '../core/sheet';
import type {
  ClassView,
  ExamRecord,
  GradingConfig,
  PaperRecord,
} from '../core/types';

const RED = '#B8143A';

export function safeFilename(s: string): string {
  return (
    String(s || '')
      .normalize('NFC')
      .replace(/[^\p{L}\p{N}\s._-]/gu, ' ')
      .replace(/\s+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 80) || 'tep'
  );
}

export function saveBlob(filename: string, blob: Blob): boolean {
  const a = document.createElement('a');
  const url = URL.createObjectURL(blob);
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
  return true;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PdfMakeApi = any;

let pdfMakeReady: Promise<{ pdfMake: PdfMakeApi; vfs: Record<string, string> }> | null = null;

async function getPdfMake(): Promise<{ pdfMake: PdfMakeApi; vfs: Record<string, string> }> {
  if (!pdfMakeReady) {
    pdfMakeReady = (async () => {
      const pmMod = await import('pdfmake/build/pdfmake');
      const vfsMod = await import('pdfmake/build/vfs_fonts');
      const pdfMake = pmMod.default ?? pmMod;
      const vfs = (vfsMod.default ?? vfsMod) as Record<string, string>;
      if (typeof pdfMake.addVirtualFileSystem === 'function') {
        pdfMake.addVirtualFileSystem(vfs);
      } else {
        pdfMake.vfs = vfs;
      }
      return { pdfMake, vfs };
    })();
  }
  return pdfMakeReady;
}

async function pdfBlob(docDefinition: Record<string, unknown>): Promise<Blob> {
  const { pdfMake } = await getPdfMake();
  const pdfDoc = pdfMake.createPdf(docDefinition);
  const res = pdfDoc.getBlob();
  if (res && typeof (res as Promise<Blob>).then === 'function') {
    return res as Promise<Blob>;
  }
  return new Promise<Blob>((resolve, reject) => {
    try {
      pdfDoc.getBlob((blob: Blob) => resolve(blob));
    } catch (e) {
      reject(e);
    }
  });
}

function baseDoc(landscape = false): Record<string, unknown> {
  return {
    pageSize: 'A4',
    pageOrientation: landscape ? 'landscape' : 'portrait',
    pageMargins: [36, 36, 36, 44],
    defaultStyle: { font: 'Roboto', fontSize: 10, color: '#17110f' },
    footer: (p: number, n: number) => ({
      text: `GV Star · Trang ${p}/${n}`,
      alignment: 'center',
      fontSize: 8.5,
      color: '#666',
      margin: [0, 14, 0, 0],
    }),
  };
}

const thCell = (t: string, o?: Record<string, unknown>) => ({
  text: t,
  bold: true,
  color: '#fff',
  fillColor: RED,
  alignment: 'center',
  fontSize: 9,
  margin: [0, 2, 0, 2],
  ...(o || {}),
});

const tableLayout = {
  hLineWidth: () => 0.6,
  vLineWidth: () => 0.6,
  hLineColor: () => '#d9a9b3',
  vLineColor: () => '#d9a9b3',
  paddingTop: () => 3,
  paddingBottom: () => 3,
};

export async function exportClassPDF(params: {
  exam: ExamRecord;
  cls: ClassView | null;
  papers: PaperRecord[];
  cfg: GradingConfig;
}): Promise<[string, Blob]> {
  const { exam, cls, papers, cfg } = params;
  const clsName = cls?.name || 'Tu_do';
  const clsLabel = cls ? `Lớp ${cls.name}` : 'Chấm nhanh (không theo lớp)';
  const rs = C.rows(papers, exam, cls);
  const st = C.stats(papers, exam, cls);
  const f = C.fmt;
  const mid = (t: string, o?: Record<string, unknown>) => ({
    text: t,
    alignment: 'center',
    ...(o || {}),
  });

  const body: unknown[][] = [
    [
      thCell('STT'),
      thCell('SBD'),
      thCell('Họ và tên', { alignment: 'left' }),
      thCell('Mã đề'),
      thCell('Phần I\n(câu đúng)'),
      thCell('Điểm\nPhần I'),
      thCell('Điểm\nPhần II'),
      thCell('Điểm\nPhần III'),
      thCell('Tổng'),
    ],
  ];

  rs.forEach((r, i) => {
    const g = r.g;
    const n = r.s
      ? r.s.name
      : `Chưa rõ học sinh (SBD ${(r.p?.sbd && r.p.sbd.s) || '?'})`;
    body.push([
      mid(r.s ? String(r.s.stt || i + 1) : String(i + 1)),
      mid(r.s ? r.s.sbd : (r.p?.sbd && r.p.sbd.s) || ''),
      n,
      ...(g && g.key
        ? [
            mid(g.code),
            mid(`${g.tnOK}/${exam.nTN}`),
            mid(f(g.tnP)),
            mid(f(g.dsP)),
            mid(
              g.tlP == null ? 'chưa chấm' : f(g.tlP),
              g.tlP == null ? { fontSize: 8, color: '#a33' } : {}
            ),
            mid((g.total == null ? '' : f(g.total)) + (r.star ? ' *' : ''), {
              bold: true,
            }),
          ]
        : g
          ? [mid('?'), '', '', '', '', mid('*', { bold: true })]
          : [
              {
                text: 'chưa có bài',
                colSpan: 6,
                alignment: 'center',
                color: '#888',
                italics: true,
              },
              '',
              '',
              '',
              '',
              '',
            ]),
    ]);
  });

  const doc = baseDoc();
  const star = rs.some((r) => r.star);
  doc.info = {
    title: `GV Star - Bảng điểm ${clsLabel} – ${exam.name}`,
    creator: 'GV Star',
  };
  doc.content = [
    {
      columns: [
        { text: (cfg.school || '').toUpperCase(), bold: true },
        {
          text: `Ngày xuất: ${new Date().toLocaleDateString('vi-VN')}`,
          alignment: 'right',
          color: '#555',
        },
      ],
    },
    { text: 'BẢNG ĐIỂM', alignment: 'center', fontSize: 17, bold: true, margin: [0, 10, 0, 2] },
    {
      text: exam.name + (exam.subject ? ` – Môn ${exam.subject}` : ''),
      alignment: 'center',
      fontSize: 12,
    },
    {
      text: clsLabel + (cfg.teacher ? ` – Giáo viên: ${cfg.teacher}` : ''),
      alignment: 'center',
      margin: [0, 2, 0, 10],
    },
    {
      table: {
        headerRows: 1,
        dontBreakRows: true,
        widths: [24, 54, '*', 36, 46, 38, 38, 44, 38],
        body,
      },
      layout: tableLayout,
    },
    star
      ? {
          text: '* Bài còn mục chưa được giáo viên kiểm tra, điểm là điểm tạm.',
          italics: true,
          fontSize: 9,
          margin: [0, 5, 0, 0],
          color: RED,
        }
      : '',
    {
      unbreakable: true,
      margin: [0, 12, 0, 0],
      columns: [
        {
          width: '*',
          stack: [
            { text: 'Tổng hợp', bold: true, fontSize: 11, margin: [0, 0, 0, 3] },
            cls
              ? `Sĩ số: ${cls.students.length}    Số bài đã chấm: ${st.n}    Có điểm: ${st.done}`
              : `Số bài đã chấm: ${st.n}    Có điểm: ${st.done}`,
            `Điểm trung bình: ${f(st.avg)}    Cao nhất: ${f(st.max)}    Thấp nhất: ${f(st.min)}`,
            {
              margin: [0, 5, 0, 0],
              table: {
                widths: [86, 46, 46],
                body: [
                  [thCell('Mức điểm'), thCell('Số bài'), thCell('Tỉ lệ')],
                  ...st.bands.map((b) => [
                    b.n,
                    mid(String(b.c)),
                    mid(st.done ? Math.round((b.c * 100) / st.done) + '%' : '–'),
                  ]),
                ],
              },
              layout: tableLayout,
            },
          ],
        },
        {
          width: '*',
          stack: [
            { text: 'Các câu sai nhiều nhất', bold: true, fontSize: 11, margin: [0, 0, 0, 3] },
            st.hard.length
              ? { ol: st.hard.map((h) => `${h.n}: ${h.w}/${h.t} bài sai`) }
              : { text: 'Chưa có dữ liệu', color: '#888' },
            { text: 'Giáo viên', alignment: 'center', margin: [0, 18, 0, 34] },
            { text: cfg.teacher || '', alignment: 'center', bold: true },
          ],
        },
      ],
      columnGap: 20,
    },
  ];
  return [`GVStar_Bang_diem_${safeFilename(clsName)}_${safeFilename(exam.name)}.pdf`, await pdfBlob(doc)];
}

// chữ Roboto trong tệp PDF thiếu vài kí hiệu toán: đổi sang cách viết có sẵn
const GL: Record<string, string> = {
  '⇒': '=>',
  '→': '->',
  '⇔': '<=>',
  '∈': ' thuộc ',
  '∉': ' không thuộc ',
  '∠': 'góc ',
  '△': 'Δ',
  '⊥': ' vuông góc ',
  '∥': '//',
  '⫽': '//',
  '✓': 'đúng',
  '✗': 'sai',
  '⋅': '·',
  '∙': '·',
  '∶': ':',
  '∽': ' đồng dạng ',
  '∼': '~',
  '∪': ' hợp ',
  '∩': ' giao ',
  '∅': 'rỗng',
  '⩽': '≤',
  '⩾': '≥',
  '\u0302': '',
};

const gl = (t: unknown) =>
  String(t == null ? '' : t)
    .normalize('NFC')
    .replace(/[⇒→⇔∈∉∠△⊥∥⫽✓✗⋅∙∶∽∼∪∩∅⩽⩾\u0302]/g, (c) => GL[c] ?? c)
    .replace(/\s+/g, ' ')
    .trim();

const xe = (t: string) =>
  String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] || c));

type MeasureFn = (text: string, size: number, bold?: boolean) => number;
let pen: MeasureFn | null = null;

async function ruler(): Promise<MeasureFn> {
  if (pen) return pen;
  const { vfs } = await getPdfMake();
  const by = (n: string) => Uint8Array.from(atob(vfs[n]), (c) => c.charCodeAt(0)).buffer;
  try {
    for (const [n, w] of [
      ['Roboto-Regular.ttf', '400'],
      ['Roboto-Medium.ttf', '700'],
    ]) {
      if (vfs[n]) {
        document.fonts.add(await new FontFace('RobotoPDF', by(n), { weight: w }).load());
      }
    }
  } catch {
    // fallback font measurement
  }
  const ctx = document.createElement('canvas').getContext('2d')!;
  pen = (t: string, z: number, bold?: boolean) => {
    ctx.font = `${bold ? 700 : 400} ${z}px RobotoPDF, Roboto, Arial, sans-serif`;
    return ctx.measureText(t).width;
  };
  return pen;
}

function wrapText(w: MeasureFn, t: string, z: number, most: number, bold?: boolean): string[] {
  const L: string[] = [];
  const ks = gl(t)
    .replace(/ ([=+−<>≤≥≈·:×/-]+) /g, '\u00a0$1\u00a0')
    .split(' ')
    .flatMap((k) => (w(k, z, bold) > most ? k.split('\u00a0') : [k]));
  let s = '';
  for (let k of ks) {
    if (s && w(s + ' ' + k, z, bold) > most) {
      L.push(s);
      s = '';
    }
    while (w(k, z, bold) > most) {
      let i = k.length - 1;
      while (i > 1 && w(k.slice(0, i), z, bold) > most) i--;
      L.push(k.slice(0, i));
      k = k.slice(i);
    }
    s = s ? s + ' ' + k : k;
  }
  if (s) L.push(s);
  return L;
}

const RW = 1020;
const CX = 692;
const CR = 1012;
const PW = 555.28;
const KK = PW / RW;
const TOP = 62;

export async function exportDetailPDF(params: {
  exam: ExamRecord;
  cls: ClassView | null;
  papers: PaperRecord[];
  cfg: GradingConfig;
  getPhoto: (id: string) => Promise<Blob | null>;
  onStep?: (i: number, total: number) => void;
}): Promise<[string, Blob]> {
  const { exam, cls, papers, getPhoto, onStep } = params;
  const W = await ruler();
  const clsName = cls?.name || 'Tu_do';
  const clsLabel = cls ? `Lớp ${cls.name}` : 'Chấm nhanh';
  const f = C.fmt;
  const L = C.LETTER;
  const rs = C.rows(papers, exam, cls).filter((r) => r.g && r.g.key && r.p);
  if (!rs.length) throw { vi: 'Chưa có bài nào đọc được mã đề để xuất.' };

  const doc = baseDoc();
  const cont: unknown[] = [];
  const RC = '#D0021B';
  const OKC = '#1B7F4B';
  doc.pageMargins = [20, 24, 20, 40];
  let no = 0;

  const cell = (t: string, a?: boolean | null) => ({
    text: t,
    alignment: 'center',
    fontSize: 9,
    color: a == null ? '#17110f' : a ? OKC : RC,
    bold: a === false,
  });

  async function shot(id: string): Promise<string | null> {
    const b = await getPhoto(id);
    if (!b) return null;
    const u = URL.createObjectURL(b);
    try {
      const im = await new Promise<HTMLImageElement>((ok, no2) => {
        const i = new Image();
        i.onload = () => ok(i);
        i.onerror = no2;
        i.src = u;
      });
      const c = document.createElement('canvas');
      c.width = 1240;
      c.height = Math.round((1240 * im.naturalHeight) / im.naturalWidth);
      const x = c.getContext('2d')!;
      x.imageSmoothingQuality = 'high';
      x.drawImage(im, 0, 0, c.width, c.height);
      const o = c.toDataURL('image/jpeg', 0.7);
      c.width = c.height = 1;
      return o;
    } catch {
      return null;
    } finally {
      URL.revokeObjectURL(u);
    }
  }

  const T = (o: string[], x: number, y: number, t: string, z: number, a?: string) =>
    o.push(
      `<text x="${x}" y="${y.toFixed(1)}" font-family="Roboto" font-size="${z}" ${a || ''}${
        /fill=/.test(a || '') ? '' : ' fill="#17110f"'
      }>${xe(gl(t))}</text>`
    );
  const BO = 'font-weight="bold"';
  const RE = `fill="${RC}"`;
  const badge = (o: string[], x: number, y: number, n: number) => {
    o.push(`<circle cx="${x}" cy="${y}" r="9.5" fill="${RC}"/>`);
    T(o, x, y + 4.6, String(n), 13, `${BO} text-anchor="middle" fill="#ffffff"`);
  };
  const oval = (
    o: string[],
    b: { x: number; y: number; w: number; h: number },
    no2?: number
  ) => {
    const p = 5;
    const x = Math.max(24, b.x - p);
    const y = b.y - p;
    const w = Math.min(CX - 4 - x, b.w + 2 * p);
    const h = b.h + 2 * p;
    o.push(
      `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${Math.min(14, h / 2)}" ry="${Math.min(
        14,
        h / 2
      )}" fill="none" stroke="${RC}" stroke-width="2.4"/>`
    );
    if (no2) badge(o, Math.max(20, x), y + 1, no2);
  };

  function front(o: string[], r: (typeof rs)[number]) {
    const g = r.g!;
    const ring = (p: { x: number; y: number }) =>
      o.push(`<circle cx="${p.x}" cy="${p.y}" r="9" fill="none" stroke="${RC}" stroke-width="2.6"/>`);
    g.tn.forEach((a, q) => {
      const k = L.indexOf(a.key as (typeof L)[number]);
      if (!a.good && k >= 0) ring(S.tn(q, k));
    });
    g.ds.forEach((row, q) =>
      row.forEach((a, y) => {
        const k = C.DS.indexOf(a.key as (typeof C.DS)[number]);
        if (!a.good && k >= 0) ring(S.ds(q, y, k));
      })
    );
    if (exam.nTN) T(o, 800, 269, `Phần I: ${f(g.tnP)}/${f(C.maxTN(exam))}`, 18, `${BO} ${RE}`);
    if (exam.nDS) T(o, 800, 415, `Phần II: ${f(g.dsP)}/${f(C.maxDS(exam))}`, 18, `${BO} ${RE}`);
  }

  function column(
    o: string[],
    box: { x: number; y: number; w: number; h: number },
    items: C.MarkEntry[],
    z: number
  ) {
    o.push(
      `<rect x="${CX}" y="${box.y}" width="${CR - CX}" height="${box.h}" fill="#ffffff" stroke="${RED}" stroke-width="1"/>`
    );
    T(o, (CX + CR) / 2, box.y + 16, 'Điểm và chỗ sai', 13, `${BO} text-anchor="middle" fill="${RED}"`);
    for (const m of items) {
      let y = (m.y ?? box.y) + z;
      if (m.k === 'cau') {
        const t = `Câu ${gl(m.so)}: `;
        const u = `${f(m.p)}/${f(m.max)}`;
        T(o, CX + 8, y, t, z + 1, BO);
        T(o, CX + 8 + W(t, z + 1, true) + 3, y, u, z + 3, `${BO} ${RE}`);
        if (!m.lam || m.gv) {
          T(
            o,
            CX + 20 + W(t, z + 1, true) + W(u, z + 3, true),
            y,
            !m.lam ? 'Không làm' : 'Thầy cô chấm lại',
            z - 2,
            'fill="#666666"'
          );
        }
        (m.L || []).forEach((s) => {
          y += z * 1.25;
          T(o, CX + 8, y, s, z - 2, 'fill="#555555"');
        });
      } else {
        if (m.no) badge(o, CX + 16, y - z * 0.32, m.no);
        (m.L || []).forEach((s, i) => T(o, CX + 30, y + i * z * 1.25, s, z, ''));
      }
      if (m.box) oval(o, m.box, m.no);
    }
  }

  function marks(
    p: PaperRecord,
    pages: Array<{ n: number; top: number; bot: number }>
  ): [Record<number, C.MarkEntry[]> & { tran?: boolean }, number] {
    let M: Record<number, C.MarkEntry[]> & { tran?: boolean } = { tran: false };
    let z = 15;
    for (z of [15, 13.5, 12, 10.5, 9]) {
      const zz = z;
      M = C.marksOf(p, pages, (m) => {
        m.L =
          m.k === 'cau'
            ? m.sub && (m.p ?? 0) < (m.max ?? 0) && m.lam
              ? wrapText(
                  W,
                  'Từng bước: ' + m.sub.map((s) => `${f(s.p)}/${f(s.max)}`).join('; '),
                  zz - 2,
                  CR - CX - 16
                )
              : []
            : wrapText(W, m.t || '', zz, CR - CX - 38);
        return m.k === 'cau'
          ? zz * 1.35 + m.L.length * zz * 1.25
          : m.L.length * zz * 1.25 + 2;
      });
      if (!M.tran) break;
    }
    return [M, z];
  }

  function bang(r: (typeof rs)[number]): unknown[] {
    const g = r.g!;
    const p = r.p!;
    const o: unknown[] = [
      {
        text: 'Ảnh bài làm của em này không có trên máy đang dùng, nên chỉ in bảng điểm. Mở app trên máy đã chụp để có ảnh.',
        italics: true,
        color: '#555',
        margin: [0, 0, 0, 6],
      },
    ];
    if (exam.nTN) {
      o.push({
        text: `Phần I: đúng ${g.tnOK}/${exam.nTN} câu, ${f(g.tnP)} điểm`,
        bold: true,
        margin: [0, 4, 0, 3],
      });
      for (let s = 0; s < exam.nTN; s += 15) {
        const a = g.tn.slice(s, s + 15);
        o.push({
          margin: [0, 0, 0, 4],
          table: {
            widths: [46, ...a.map(() => 24)],
            body: [
              [{ text: 'Câu', fontSize: 9 }, ...a.map((_, k) => cell(String(s + k + 1)))],
              [
                { text: 'Chọn', fontSize: 9 },
                ...a.map((x) => cell(x.v < 0 ? (x.f === 'nhieu' ? '≥2 ô' : '–') : L[x.v], x.good)),
              ],
              [{ text: 'Đáp án', fontSize: 9 }, ...a.map((x) => cell(x.key))],
            ],
          },
          layout: tableLayout,
        });
      }
    }
    if (exam.nDS) {
      o.push({
        text: `Phần II: đúng ${g.dsOK}/${exam.nDS * 4} ý, ${f(g.dsP)} điểm`,
        bold: true,
        margin: [0, 6, 0, 3],
      });
      for (let s = 0; s < exam.nDS; s += 5) {
        const a = g.ds.slice(s, s + 5);
        o.push({
          margin: [0, 0, 0, 4],
          table: {
            widths: a.map(() => 92),
            body: [
              a.map((_, k) => cell(`Câu ${s + k + 1}`)),
              a.map((row) => ({
                fontSize: 9,
                alignment: 'center',
                text: row.map((x, y) => ({
                  text: ` ${'abcd'[y]}) ${x.v < 0 ? '–' : C.DS[x.v]} `,
                  color: x.good ? OKC : RC,
                  bold: !x.good,
                })),
              })),
            ],
          },
          layout: tableLayout,
        });
      }
    }
    if (g.cau && p.tl?.cau) {
      const mo: Record<string, string> = {};
      C.rubricOf(exam, g.code).forEach((c) => c.y.forEach((y) => (mo[y.id] = y.mota)));
      o.push(
        { text: `Phần III: ${f(g.tlP)}/${f(g.tlMax)} điểm`, bold: true, margin: [0, 6, 0, 3] },
        {
          table: {
            headerRows: 1,
            widths: [34, '*', '*', 46],
            body: [
              [
                thCell('Câu'),
                thCell('Yêu cầu', { alignment: 'left' }),
                thCell('Nhận xét', { alignment: 'left' }),
                thCell('Điểm'),
              ],
              ...p.tl.cau.flatMap((c) =>
                c.y.map((y, k) => [
                  k ? '' : cell(c.so),
                  { text: gl(mo[y.id]), fontSize: 9 },
                  { text: c.lam ? gl(y.ly) : 'Không làm', fontSize: 9 },
                  cell(`${f(C.tlPoint(p, y))}/${f(y.max)}`),
                ])
              ),
            ],
          },
          layout: tableLayout,
        }
      );
    }
    return o;
  }

  for (const r of rs) {
    const g = r.g!;
    const p = r.p!;
    const max = C.maxAll(exam, g.code);
    const name = r.s ? r.s.name : `Học sinh SBD ${p.sbd?.s || '?'}`;
    const tot = g.total == null ? 'Chưa đủ' : f(g.total) + (r.star ? ' *' : '');
    if (onStep) onStep(++no, rs.length);
    await new Promise((ok) => setTimeout(ok, 0));

    const pages = [
      { id: `${p.id}_f`, n: 0, box: S.ESSAY.front },
      ...C.pagesOf(p).map((t) => ({
        id: `${p.id}_b${t.n}`,
        n: t.n,
        box: t.side ? S.ESSAY[t.side] : S.ESSAY.back,
        name: t.name,
      })),
    ].map((t) => ({ ...t, top: t.box.y + 26, bot: t.box.y + t.box.h - 6 }));
    const use = g.hasTL ? pages : pages.slice(0, 1);
    const pics: Array<string | null> = [];
    for (const t of use) pics.push(await shot(t.id));

    const sub = [
      exam.nTN ? `Phần I: ${f(g.tnP)}` : '',
      exam.nDS ? `Phần II: ${f(g.dsP)}` : '',
      g.hasTL ? `Phần III: ${g.tlP == null ? 'chưa chấm' : f(g.tlP)}` : '',
    ]
      .filter(Boolean)
      .join('    ');

    const cap = (i: number) => [
      {
        columns: [
          {
            width: '*',
            stack: [
              { text: name + (i ? ` (trang ${i + 1})` : ''), fontSize: 15, bold: true },
              {
                text: `${clsLabel}    SBD: ${r.s ? r.s.sbd : p.sbd?.s || '?'}    Mã đề: ${g.code}    ${exam.name}`,
                fontSize: 9,
                color: '#555',
              },
            ],
          },
          {
            width: 190,
            stack: [
              {
                text: [
                  { text: tot, fontSize: 21, bold: true, color: RC },
                  { text: `  /${f(max)}`, fontSize: 10 },
                ],
                alignment: 'right',
              },
              { text: sub, alignment: 'right', fontSize: 9 },
            ],
          },
        ],
        pageBreak: cont.length ? 'before' : undefined,
      },
    ];

    const nx = C.nhanXet(p, exam, g);
    const loi = [
      nx.tot ? { text: [{ text: 'Nhận xét: ', bold: true }, gl(nx.tot)], margin: [0, 6, 0, 0] } : '',
      nx.ren ? { text: [{ text: 'Lời khuyên: ', bold: true }, gl(nx.ren)], margin: [0, 3, 0, 0] } : '',
      r.star
        ? {
            text: '* Bài còn mục chưa được giáo viên kiểm tra, điểm là điểm tạm.',
            italics: true,
            fontSize: 9,
            color: RC,
            margin: [0, 4, 0, 0],
          }
        : '',
    ];

    if (!pics[0]) {
      cont.push(...cap(0), { text: '', margin: [0, 6, 0, 0] }, ...bang(r), ...loi);
      continue;
    }

    const ok = use.filter((_, i) => pics[i]);
    const [M, z] = marks(p, ok);
    use.forEach((t, i) => {
      if (!pics[i]) return;
      cont.push(...cap(i));
      const o: string[] = [];
      if (!i) {
        front(o, r);
        if (g.total != null) T(o, 127, 152, f(g.total), 34, `${BO} ${RE} text-anchor="middle"`);
      }
      if (g.hasTL) {
        if (g.cau) column(o, t.box, (M[t.n] as C.MarkEntry[]) || [], z);
        else {
          column(o, t.box, [], z);
          T(o, CX + 8, t.box.y + 44, 'Tự luận chưa chấm.', 14, 'fill="#666666"');
        }
      }
      const h = S.H * KK;
      cont.push(
        { image: pics[i], width: S.W * KK, absolutePosition: { x: 20, y: TOP } },
        {
          svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${RW} ${S.H}" width="${RW}" height="${S.H}">${o.join('')}</svg>`,
          width: PW,
          absolutePosition: { x: 20, y: TOP },
        }
      );
      if (t === ok[ok.length - 1]) {
        cont.push({ text: '', fontSize: 1, margin: [0, TOP + h - 24 - 44, 0, 0] }, ...loi);
      }
    });
  }

  doc.content = cont;
  doc.info = {
    title: `GV Star - Bài làm từng em ${clsLabel} – ${exam.name}`,
    creator: 'GV Star',
  };
  return [
    `GVStar_Bai_lam_tung_em_${safeFilename(clsName)}_${safeFilename(exam.name)}.pdf`,
    await pdfBlob(doc),
  ];
}

export async function exportClassXLSX(params: {
  exam: ExamRecord;
  cls: ClassView | null;
  papers: PaperRecord[];
  cfg: GradingConfig;
}): Promise<[string, Blob]> {
  const { exam, cls, papers, cfg } = params;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const X = (await import('xlsx-js-style')) as any;
  const XLSX = X.default ?? X;
  const clsName = cls?.name || 'Tu_do';
  const clsHeader = cls ? `LỚP ${cls.name}` : 'CHẤM NHANH';
  const rs = C.rows(papers, exam, cls);
  const wb = XLSX.utils.book_new();
  const round1 = (x: number) => Math.round((x + 1e-9) * 10) / 10;
  const A = (c: number) => XLSX.utils.encode_col(c);
  const nTN = exam.nTN || 0;
  const nDS = exam.nDS || 0;

  const seen = new Map<string, number>();
  (exam.codes || []).forEach((k) => C.rubricOf(exam, k.code).forEach((c) => seen.set(c.so, 1)));
  papers.forEach((p) => (p.tl?.cau || []).forEach((c) => seen.set(c.so, 1)));
  const so = [...seen.keys()];
  const pTN = exam.pTN == null ? 0.25 : exam.pTN;
  const pDS = exam.pDS == null ? 0.25 : exam.pDS;

  interface ColDef {
    t: string;
    w: number;
    pt?: number;
    b?: number;
    r?: number;
    l?: number;
  }

  const cols: ColDef[] = (
    [
      ['STT', 5],
      ['SBD', 9],
      ['Họ và tên', 26],
      ['Ngày sinh', 12],
      ['Mã đề', 7],
    ] as Array<[string, number]>
  ).map(([t, w]) => ({ t, w }));
  const grp: Array<[string, number, number]> = [];
  const part: Array<{ s: number; e: number; sum: number }> = [];
  const add = (name: string, list: string[], max: number) => {
    if (!list.length) return;
    const s = cols.length;
    list.forEach((t) => cols.push({ t, w: 6.5, pt: 1 }));
    part.push({ s, e: cols.length - 1, sum: cols.length });
    cols.push({ t: 'Cộng', w: 7.5, pt: 1, b: 1 });
    grp.push([name + (max ? ` (${C.fmt(max)} điểm)` : ''), s, cols.length - 1]);
  };
  add(
    'Phần I. Trắc nghiệm',
    Array.from({ length: nTN }, (_, i) => 'Câu ' + (i + 1)),
    C.maxTN(exam)
  );
  add(
    'Phần II. Đúng sai',
    Array.from({ length: nDS * 4 }, (_, i) => `${(i >> 2) + 1}${'abcd'[i % 4]}`),
    C.maxDS(exam)
  );
  add(
    'Phần III. Tự luận',
    so.map((t) => 'Câu ' + t),
    so.length ? C.rubricMax(C.rubricOf(exam, exam.codes[0]?.code)) : 0
  );

  const cT = cols.length;
  cols.push(
    { t: 'Tổng', w: 8, pt: 1, b: 1 },
    { t: 'Làm tròn', w: 8, r: 1 },
    { t: 'Nhận xét', w: 48, l: 1 },
    { t: 'Lời khuyên', w: 60, l: 1 },
    { t: 'Ghi chú', w: 20, l: 1 }
  );

  const n = cols.length;
  const H = 4;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const ws: Record<string, any> = {};
  const bd = { style: 'thin', color: { rgb: 'D9A9B3' } };
  const B = { top: bd, bottom: bd, left: bd, right: bd };
  const put = (r: number, c: number, v: unknown, o?: Record<string, unknown>) => {
    ws[A(c) + (r + 1)] = Object.assign(
      typeof v === 'number' ? { t: 'n', v } : { t: 's', v: v == null ? '' : String(v) },
      o || {}
    );
  };
  const mer: Array<{ s: { r: number; c: number }; e: { r: number; c: number } }> = [];
  const hs = {
    border: B,
    font: { bold: true, color: { rgb: 'FFFFFF' } },
    fill: { fgColor: { rgb: 'B8143A' } },
    alignment: { horizontal: 'center', vertical: 'center', wrapText: true },
  };

  put(0, 0, cfg.school ? `${cfg.school} · GV Star` : 'GV Star', { s: { font: { bold: true } } });
  put(
    1,
    0,
    `BẢNG ĐIỂM ${clsHeader} – ${exam.name}${exam.subject ? ' – MÔN ' + exam.subject.toUpperCase() : ''}`,
    { s: { font: { bold: true, sz: 14 } } }
  );
  for (let c = 0; c < n; c++) {
    put(H - 1, c, '', { s: hs });
    put(H, c, '', { s: hs });
  }
  const inG = new Set<number>();
  grp.forEach(([t, a, b]) => {
    put(H - 1, a, t, { s: hs });
    mer.push({ s: { r: H - 1, c: a }, e: { r: H - 1, c: b } });
    for (let c = a; c <= b; c++) {
      inG.add(c);
      put(H, c, cols[c].t, { s: hs });
    }
  });
  cols.forEach((k, c) => {
    if (!inG.has(c)) {
      put(H - 1, c, k.t, { s: hs });
      mer.push({ s: { r: H - 1, c }, e: { r: H, c } });
    }
  });

  const rowsH: Array<{ hpt?: number }> = [{}, { hpt: 24 }, {}, { hpt: 22 }, { hpt: 22 }];
  rs.forEach((r, i) => {
    const g = r.g;
    const k = Boolean(g && g.key);
    const R = H + 1 + i;
    const nx = k && r.p && g ? C.nhanXet(r.p, exam, g) : { tot: '', ren: '' };
    const v: Array<string | number> = [
      r.s ? r.s.stt || i + 1 : i + 1,
      r.s ? r.s.sbd : r.p?.sbd?.s || '',
      r.s ? r.s.name : 'Chưa rõ học sinh',
      r.s?.birth || '',
      k && g ? g.code : '',
    ];
    if (k && g) {
      v.push(...g.tn.map((x) => (x.good ? pTN : 0)));
      if (nTN) v.push(g.tnP ?? 0);
      v.push(...g.ds.flat().map((x) => (x.good ? pDS : 0)));
      if (nDS) v.push(g.dsP ?? 0);
      if (so.length) {
        const m: Record<string, number> = {};
        (g.cau || []).forEach((c) => {
          m[c.so] = c.p;
        });
        v.push(...so.map((t) => (m[t] == null ? '' : m[t])), g.tlP == null ? '' : g.tlP);
      }
      v.push(g.total == null ? '' : g.total, g.total == null ? '' : round1(g.total));
    }
    while (v.length < cT + 2) v.push('');
    v.push(
      nx.tot,
      nx.ren,
      !g
        ? 'Chưa có bài'
        : r.star
          ? 'Cần kiểm tra' + (r.dup ? ' (trùng học sinh)' : '')
          : !k
            ? 'Chưa rõ mã đề'
            : g.total == null
              ? 'Chưa chấm tự luận'
              : ''
    );
    v.forEach((x, c) => {
      const q = cols[c];
      const o: Record<string, unknown> = {
        s: {
          border: B,
          font: { bold: Boolean(q.b) },
          fill: q.b ? { fgColor: { rgb: 'FCE9EC' } } : undefined,
          alignment: {
            horizontal: c === 2 || q.l ? 'left' : 'center',
            vertical: q.l ? 'top' : 'center',
            wrapText: Boolean(q.l),
          },
        },
      };
      if (q.pt || q.r) o.z = q.r ? '0.0' : '0.##';
      if (q.b && typeof x === 'number') o.z = '0.00';
      put(R, c, x, o);
    });
    if (k) {
      const y = R + 1;
      part.forEach((p) => {
        const c = ws[A(p.sum) + y];
        if (c && c.t === 'n') c.f = `SUM(${A(p.s)}${y}:${A(p.e)}${y})`;
      });
      const t = ws[A(cT) + y];
      if (t && t.t === 'n') {
        t.f = part.map((p) => A(p.sum) + y).join('+');
        if (ws[A(cT + 1) + y]) ws[A(cT + 1) + y].f = `ROUND(${A(cT)}${y},1)`;
      }
    }
    rowsH[R] = {
      hpt: Math.max(
        20,
        15.5 * Math.max(Math.ceil(nx.tot.length / 50), Math.ceil(nx.ren.length / 62))
      ),
    };
  });

  ws['!ref'] = `A1:${A(n - 1)}${H + 1 + rs.length}`;
  ws['!cols'] = cols.map((k) => ({ wch: k.w }));
  ws['!rows'] = rowsH;
  ws['!merges'] = mer;
  XLSX.utils.book_append_sheet(wb, ws, 'Bảng điểm');

  const h2 = [
    'SBD',
    'Họ và tên',
    'Mã đề',
    ...Array.from({ length: nTN }, (_, i) => `TN${i + 1}`),
    ...Array.from({ length: nDS }, (_, i) => [0, 1, 2, 3].map((y) => `ĐS${i + 1}${'abcd'[y]}`)).flat(),
  ];
  const a2: unknown[][] = [h2];
  rs.filter((r) => r.g && r.g.key).forEach((r) => {
    const g = r.g!;
    a2.push([
      r.s ? r.s.sbd : r.p?.sbd?.s || '',
      r.s ? r.s.name : '?',
      g.code,
      ...g.tn.map((x) => (x.v < 0 ? '' : C.LETTER[x.v])),
      ...g.ds.flat().map((x) => (x.v < 0 ? '' : C.DS[x.v])),
    ]);
  });
  if (nTN + nDS) {
    const w2 = XLSX.utils.aoa_to_sheet(a2);
    w2['!cols'] = h2.map((_, i) => ({ wch: i === 1 ? 28 : 7 }));
    XLSX.utils.book_append_sheet(wb, w2, 'Đáp án đã chọn');
  }

  let out = XLSX.write(wb, { type: 'array', bookType: 'xlsx' });
  try {
    if (XLSX.CFB) {
      const z = XLSX.CFB.read(new Uint8Array(out), { type: 'array' });
      const e = XLSX.CFB.find(z, '/xl/worksheets/sheet1.xml');
      if (e) {
        const t = new TextDecoder().decode(new Uint8Array(e.content));
        const pane = `<pane xSplit="3" ySplit="${H + 1}" topLeftCell="D${H + 2}" activePane="bottomRight" state="frozen"/>`;
        const u = /<sheetView [^>]*\/>/.test(t)
          ? t.replace(/<sheetView ([^>]*)\/>/, `<sheetView $1>${pane}</sheetView>`)
          : t.replace(/(<sheetView [^>]*>)/, `$1${pane}`);
        if (u !== t) {
          e.content = new TextEncoder().encode(u);
          e.size = e.content.length;
          out = XLSX.CFB.write(z, { fileType: 'zip', type: 'array' });
        }
      }
    }
  } catch {
    // ignore freeze pane fallback
  }

  return [
    `GVStar_Bang_diem_${safeFilename(clsName)}_${safeFilename(exam.name)}.xlsx`,
    new Blob([out instanceof ArrayBuffer ? out : new Uint8Array(out)], {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    }),
  ];
}

export async function exportSheetPDF(
  list: S.SheetFillOptions[] | null,
  filename?: string,
  sides: S.SheetSide[] = ['front', 'back']
): Promise<[string, Blob]> {
  const items: S.SheetFillOptions[] = list && list.length ? list : [{}];
  const content: unknown[] = [];
  items.forEach((f, i) =>
    sides.forEach((s, k) =>
      content.push(
        { svg: S.svg(s, f), width: 595.28, absolutePosition: { x: 0, y: 0 } },
        i === items.length - 1 && k === sides.length - 1 ? '' : { text: '', pageBreak: 'after' }
      )
    )
  );
  const blob = await pdfBlob({
    pageSize: 'A4',
    pageMargins: 0,
    content,
    defaultStyle: { font: 'Roboto', fontSize: 1 },
    info: { title: 'GV Star - Phiếu làm bài', creator: 'GV Star' },
  });
  return [filename || 'GVStar_Phieu_lam_bai.pdf', blob];
}

export async function readDocxText(file: File): Promise<string> {
  const mammoth = await import('mammoth');
  const buf = await file.arrayBuffer();
  const h = (await mammoth.convertToHtml({ arrayBuffer: buf })).value;
  const d = new DOMParser().parseFromString(h, 'text/html');
  d.querySelectorAll('tr').forEach((r) => r.append('\n'));
  d.querySelectorAll('td,th').forEach((c) => c.append(' | '));
  d.querySelectorAll('p,li').forEach((c) => c.append('\n'));
  return (d.body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

export interface RenderedPdfPage {
  text: string;
  blob: Blob;
}

export async function pdfPages(
  file: File,
  onPage?: (page: number, total: number) => void,
  most = 30
): Promise<RenderedPdfPage[]> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
  let doc;
  try {
    doc = await pdfjs.getDocument({
      data: new Uint8Array(await file.arrayBuffer()),
    }).promise;
  } catch (e: unknown) {
    const err = e as { name?: string };
    throw {
      vi:
        err?.name === 'PasswordException'
          ? 'Tệp PDF này có mật khẩu. Bỏ mật khẩu rồi tải lại.'
          : 'Không mở được tệp PDF này, có thể tệp bị hỏng.',
    };
  }

  const destroyDoc = async () => {
    const d = doc as unknown as { destroy?: () => Promise<void>; cleanup?: () => Promise<void> };
    if (d.destroy) await d.destroy();
    else if (d.cleanup) await d.cleanup();
  };

  if (doc.numPages > most) {
    const n = doc.numPages;
    await destroyDoc();
    throw {
      vi: `Tệp có ${n} trang, ứng dụng chỉ nhận tối đa ${most} trang mỗi lần. Tách tệp thành các phần nhỏ hơn.`,
    };
  }

  const out: RenderedPdfPage[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    if (onPage) onPage(i, doc.numPages);
    const p = await doc.getPage(i);
    const t = await p.getTextContent();
    let s = '';
    for (const it of t.items) {
      if ('str' in it) {
        s += (it.str || '') + (it.hasEOL ? '\n' : ' ');
      }
    }
    const v0 = p.getViewport({ scale: 1 });
    const v = p.getViewport({ scale: 1600 / Math.max(v0.width, v0.height) });
    const c = document.createElement('canvas');
    c.width = Math.round(v.width);
    c.height = Math.round(v.height);
    const x = c.getContext('2d')!;
    x.fillStyle = '#fff';
    x.fillRect(0, 0, c.width, c.height);
    await p.render({ canvas: c, canvasContext: x, viewport: v, background: '#fff' }).promise;
    const blob = await new Promise<Blob>((resolve, reject) =>
      c.toBlob((b) => (b ? resolve(b) : reject(new Error('Không tạo được ảnh trang PDF'))), 'image/jpeg', 0.88)
    );
    out.push({ text: s.replace(/[ \t]+/g, ' ').trim(), blob });
    p.cleanup();
  }
  await destroyDoc();
  return out;
}

export function planPages(
  pages: RenderedPdfPage[],
  max: number
): Array<{ pages: number[]; text: string }> {
  const all = pages.map((_, i) => i);
  const text = (ix: number[]) =>
    ix
      .map((i) => (pages[i].text ? `[Trang ${i + 1}]\n${pages[i].text}` : ''))
      .filter(Boolean)
      .join('\n\n');
  const chunk = (ix: number[]) => {
    const o: number[][] = [];
    for (let i = 0; i < ix.length; i += max) o.push(ix.slice(i, i + max));
    return o;
  };
  if (pages.length <= max) return [{ pages: all, text: text(all) }];
  const scanned = pages.filter((p) => p.text.length < 80).length > pages.length / 3;
  const first = pages.findIndex(
    (p, i) =>
      i > 0 &&
      /hướng\s*dẫn\s*(chấm|giải)|biểu\s*điểm|thang\s*điểm|bảng\s*đáp\s*án|đáp\s*án\s*(và|chi\s*tiết|[-–:]|đề|mã)|^\s*đáp\s*án/im.test(
        p.text.normalize('NFC')
      )
  );
  if (!scanned && first > 0) {
    const g = chunk(all.slice(first));
    return g.map((ix, i) => ({
      pages: ix,
      text: i ? text(ix) : text(all.slice(0, first).concat(ix)),
    }));
  }
  return chunk(all).map((ix) => ({ pages: ix, text: text(ix) }));
}
