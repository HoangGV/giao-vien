/* Phiếu làm bài: toạ độ (đơn vị px trên khổ A4 794×1123) và bản vẽ SVG.
   GIỮ NGUYÊN 100% vị trí ô tô, mốc định vị và màu đỏ #B8143A / hồng #FCE9EC để phiếu đã in vẫn chấm chính xác. */

export const W = 794;
export const H = 1123;
export const RED = '#B8143A';
export const PINK = '#FCE9EC';
export const INK = '#111111';

export const MAX_TN = 30;
export const MAX_DS = 10;
export const COLS_SBD = 8;
export const COLS_MADE = 4;
export const R = 6;
export const RD = 6.5;
export const MARK = 18;
export const MX: readonly [number, number] = [33, 761];
export const FRONT_Y = [33, 264, 410, 546, 1090] as const;
export const BACK_Y = [33, 123, 1090] as const;
export const X1_Y = [33, 264, 1090] as const;
export const X2_Y = [33, 166, 1090] as const;
export const MAX_THEM = 3;

export type SheetSide = 'front' | 'back' | 'x1' | 'x2';

export interface SheetPoint {
  x: number;
  y: number;
}

export const to = (i: number): SheetPoint => ({ x: 722, y: 108 + i * 34 });
export const TICKS: number[] = [59].concat(Array.from({ length: 10 }, (_, i) => 83 + i * 16.8));

export const sbd = (c: number, d: number): SheetPoint => ({
  x: 544.88 + 15.75 * c,
  y: 83.39 + 16.8 * d,
});
export const made = (c: number, d: number): SheetPoint => ({
  x: 686.75 + 15.5 * c,
  y: 83.39 + 16.8 * d,
});
export const tn = (q: number, o: number): SheetPoint => ({
  x: 92.91 + 139.6 * Math.floor(q / 6) + 23.893 * o,
  y: 302 + 16 * (q % 6),
});
export const ds = (q: number, y: number, o: number): SheetPoint => ({
  x: 84 + 139.6 * Math.floor(q / 2) + 59 * (q % 2) + 26 * o,
  y: 463 + 18 * y,
});

export interface EssayBox {
  x: number;
  y: number;
  w: number;
  h: number;
  lines: number;
}

export const ESSAY: Record<SheetSide, EssayBox> = {
  front: { x: 52, y: 557, w: 690, h: 514, lines: 15 },
  back: { x: 52, y: 134, w: 690, h: 937, lines: 29 },
  x1: { x: 52, y: 276, w: 690, h: 795, lines: 25 },
  x2: { x: 52, y: 177, w: 690, h: 894, lines: 28 },
};

export const BACK_ID = { x: 508, y: 40, w: 238, h: 36 } as const;

export interface SheetFillOptions {
  school?: string;
  className?: string;
  name?: string;
  birth?: string;
  subject?: string;
  test?: string;
  date?: string;
  sbd?: string;
  made?: string;
  to?: number;
  font?: string;
  width?: number;
  height?: number;
  dots?: Array<{ x: number; y: number; r?: number; c?: string; a?: number }>;
  hand?: Array<{ x: number; y: number; t: string; s?: number; font?: string }>;
}

const esc = (s: unknown): string =>
  String(s == null ? '' : s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c] || c)
  );

export function svg(side: SheetSide, f: SheetFillOptions = {}): string {
  const o: string[] = [];
  const font = f.font || 'Roboto';
  const rect = (x: number, y: number, w: number, h: number, a: string) =>
    o.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" ${a}/>`);
  const line = (x1: number, y1: number, x2: number, y2: number, a: string) =>
    o.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" ${a}/>`);
  const text = (x: number, y: number, s: string | number, size: number, a?: string) =>
    o.push(
      `<text x="${x}" y="${y}" font-size="${size}" ${a || ''} fill="${
        /fill=/.test(a || '') ? '' : INK
      }">${esc(s)}</text>`.replace(' fill=""', '')
    );
  const circ = (p: SheetPoint, r: number) =>
    o.push(`<circle cx="${p.x}" cy="${p.y}" r="${r - 0.5}" fill="none" stroke="${RED}" stroke-width="1"/>`);
  const dots = (x1: number, x2: number, y: number) =>
    line(x1, y, x2, y, 'stroke="#7a7a7a" stroke-width="1" stroke-dasharray="1.2 2"');
  const field = (
    x: number,
    y: number,
    label: string,
    x2: number,
    val: string | undefined,
    size: number,
    lw: number
  ) => {
    text(x, y, label, size || 14);
    dots(x + lw, x2, y + 1);
    if (val) text(x + lw + 4, y - 1, val, size || 14, 'font-weight="bold"');
  };
  const B = 'font-weight="bold"';
  const IT = 'font-style="italic"';
  const MID = 'text-anchor="middle"';
  const frame = (x: number, y: number, w: number, h: number) =>
    rect(x + 0.5, y + 0.5, w - 1, h - 1, `fill="#ffffff" stroke="${RED}" stroke-width="1"`);

  rect(0, 0, W, H, 'fill="#ffffff"');
  const ys = { front: FRONT_Y, back: BACK_Y, x1: X1_Y, x2: X2_Y }[side];
  const pinkY = { front: 253, back: 112, x1: 254, x2: 155 }[side];
  rect(46, pinkY, 702, 1077 - pinkY, `fill="${PINK}"`);
  for (const y of ys) for (const x of MX) rect(x - 9, y - 9, MARK, MARK, `fill="${INK}"`);
  const head = (y: number, t: string, note: string, nx: number) => {
    text(52, y, t, 14.5, B);
    text(nx, y, note, 11.5, IT);
  };

  if (side === 'x1') {
    text(287, 46, 'TỜ LÀM THÊM', 24, `${B} ${MID}`);
    text(287, 68, 'Dùng khi hết chỗ ở mặt sau của phiếu chính', 12.5, `${IT} ${MID}`);
    field(52, 100, 'Họ và tên:', 522, f.name, 14, 68);
    field(52, 128, 'Lớp:', 200, f.className, 14, 32);
    field(212, 128, 'Môn:', 522, f.subject, 14, 34);
    field(52, 156, 'Bài kiểm tra:', 522, f.test, 14, 84);
    frame(52, 172, 470, 72);
    text(64, 192, '1. Tô số báo danh giống phiếu chính.', 13);
    text(64, 212, '2. Tô "Tờ 1" nếu đây là tờ thêm đầu tiên, "Tờ 2" nếu là tờ thứ hai.', 13);
    text(64, 232, '3. Câu đang làm dở thì ghi lại số câu ở đầu dòng rồi viết tiếp.', 13);
    const n = 8;
    const x = 536;
    text(x, 43, 'Số báo danh', 12.5);
    text(678, 43, 'Tờ thêm số', 12.5);
    frame(x, 48, n * 16, 22);
    for (let i = 1; i < n; i++) line(x + i * 16, 48, x + i * 16, 70, `stroke="${RED}" stroke-width="1"`);
    frame(x, 74, n * 16, 170);
    frame(678, 74, 64, 136);
    for (let c = 0; c < n; c++) {
      for (let d = 0; d < 10; d++) {
        const p = sbd(c, d);
        circ(p, RD);
        text(p.x, p.y + 3.1, d, 8.5, `${MID} fill="${RED}"`);
      }
    }
    for (let i = 0; i < MAX_THEM; i++) {
      circ(to(i), RD);
      text(687, to(i).y + 4.4, `Tờ ${i + 1}`, 12.5);
    }
    if (f.sbd) {
      String(f.sbd)
        .slice(0, n)
        .split('')
        .forEach((ch, c) => {
          text(x + c * 16 + 8, 64, ch, 13, `${B} ${MID}`);
          if (/\d/.test(ch)) {
            const p = sbd(c, +ch);
            o.push(`<circle cx="${p.x}" cy="${p.y}" r="${RD}" fill="#222222"/>`);
          }
        });
    }
    if (f.to) {
      o.push(`<circle cx="${to(f.to - 1).x}" cy="${to(f.to - 1).y}" r="${RD}" fill="#222222"/>`);
    }
    for (const y of TICKS) rect(752, y - 3, 18, 6, `fill="${INK}"`);
    head(
      270,
      'PHẦN III. TỰ LUẬN (tiếp theo)',
      'Ghi số câu ngay đầu bài làm, ví dụ "Câu 1a". Không viết vào cột Điểm.',
      286
    );
  } else if (side === 'x2') {
    text(52, 42, 'TỜ LÀM THÊM (mặt sau)', 17, B);
    field(52, 78, 'Họ và tên:', 492, f.name, 14, 68);
    field(52, 110, 'Lớp:', 196, f.className, 14, 32);
    field(206, 110, 'Môn:', 492, f.subject, 14, 34);
    text(52, 140, 'Hết chỗ thì xin thêm tờ khác và tô "Tờ 2" ở mặt trước tờ đó.', 11.5, IT);
    text(512, 37, 'Số báo danh', 12.5);
    frame(512, 44, 144, 28);
    for (let i = 1; i < 8; i++) line(512 + i * 18, 44, 512 + i * 18, 72, `stroke="${RED}" stroke-width="1"`);
    if (f.sbd) {
      String(f.sbd)
        .slice(0, 8)
        .split('')
        .forEach((ch, c) => text(512 + c * 18 + 9, 64, ch, 16, `${B} ${MID}`));
    }
    head(
      171,
      'PHẦN III. TỰ LUẬN (tiếp theo)',
      'Ghi số câu ngay đầu bài làm, ví dụ "Câu 1a". Không viết vào cột Điểm.',
      286
    );
  } else if (side !== 'back') {
    text(287, 45, 'PHIẾU LÀM BÀI KIỂM TRA', 24, `${B} ${MID}`);
    field(112, 70, 'Bài kiểm tra:', 462, f.test, 14, 84);
    field(52, 93, 'Môn:', 320, f.subject, 14, 34);
    field(330, 93, 'Ngày:', 522, f.date, 14, 38);
    frame(52, 104, 150, 140);
    line(52, 166, 202, 166, `stroke="${RED}" stroke-width="1"`);
    text(127, 121, 'Điểm', 14, MID);
    text(127, 183, 'Nhận xét của giáo viên', 13, MID);
    frame(210, 104, 312, 140);
    field(221, 127, '1. Trường:', 511, f.school, 13.5, 68);
    field(221, 153, '2. Lớp:', 511, f.className, 13.5, 50);
    field(221, 179, '3. Họ và tên:', 511, f.name, 13.5, 82);
    field(221, 205, '4. Ngày sinh:', 511, f.birth, 13.5, 84);
    field(221, 231, '5. Chữ ký học sinh:', 511, '', 13.5, 122);
    const grids: Array<[number, string, number, string | undefined, (c: number, d: number) => SheetPoint]> = [
      [536, '6. Số báo danh', 8, f.sbd, sbd],
      [678, '7. Mã đề', 4, f.made, made],
    ];
    for (const [x, t, n, v, pos] of grids) {
      text(x, 43, t, 12.5);
      frame(x, 48, n * 16, 22);
      for (let i = 1; i < n; i++) line(x + i * 16, 48, x + i * 16, 70, `stroke="${RED}" stroke-width="1"`);
      frame(x, 74, n * 16, 170);
      for (let c = 0; c < n; c++) {
        for (let d = 0; d < 10; d++) {
          const p = pos(c, d);
          circ(p, RD);
          text(p.x, p.y + 3.1, d, 8.5, `${MID} fill="${RED}"`);
        }
      }
      if (v) {
        String(v)
          .slice(0, n)
          .split('')
          .forEach((ch, c) => {
            text(x + c * 16 + 8, 64, ch, 13, `${B} ${MID}`);
            if (/\d/.test(ch)) {
              const p = pos(c, +ch);
              o.push(`<circle cx="${p.x}" cy="${p.y}" r="${RD}" fill="#222222"/>`);
            }
          });
      }
    }
    for (const y of TICKS) rect(752, y - 3, 18, 6, `fill="${INK}"`);
    head(270, 'PHẦN I. TRẮC NGHIỆM', 'Mỗi câu tô kín một ô tròn.', 226);
    head(416, 'PHẦN II. ĐÚNG – SAI', 'Mỗi ý a), b), c), d) tô kín một ô Đúng hoặc Sai.', 218);
    for (let b = 0; b < 5; b++) {
      const x = 52 + 139.6 * b;
      frame(x, 275, 131.6, 120);
      frame(x, 421, 131.6, 110);
      line(x + 74.5, 421, x + 74.5, 531, `stroke="${RED}" stroke-width="1"`);
      for (let k = 0; k < 4; k++) text(tn(b * 6, k).x, 291, 'ABCD'[k], 12, `${B} ${MID} fill="${RED}"`);
      for (let i = 0; i < 6; i++) {
        const q = b * 6 + i;
        text(x + 23, tn(q, 0).y + 4.3, q + 1, 12, `${B} text-anchor="end"`);
        for (let k = 0; k < 4; k++) circ(tn(q, k), R);
      }
      for (let j = 0; j < 2; j++) {
        const q = b * 2 + j;
        const p = ds(q, 0, 0);
        text(p.x + 13, 436, `Câu ${q + 1}`, 12, `${B} ${MID}`);
        text(p.x, 450, 'Đúng', 10, MID);
        text(p.x + 26, 450, 'Sai', 10, MID);
        for (let y = 0; y < 4; y++) for (let k = 0; k < 2; k++) circ(ds(q, y, k), R);
      }
      for (let y = 0; y < 4; y++) text(x + 10, 463 + 18 * y + 4.2, `${'abcd'[y]})`, 12, MID);
    }
    head(
      552,
      'PHẦN III. TỰ LUẬN',
      'Ghi số câu ngay đầu bài làm, ví dụ "Câu 1a". Không viết vào cột Điểm.',
      200
    );
  } else {
    field(52, 38, 'Họ và tên:', 492, f.name, 14, 68);
    field(52, 71, 'Lớp:', 196, f.className, 14, 32);
    field(206, 71, 'Môn:', 492, f.subject, 14, 34);
    text(52, 101, 'Ghi lại họ tên, lớp, số báo danh và mã đề giống mặt trước.', 11.5, IT);
    const backGrids: Array<[number, string, number, string | undefined]> = [
      [512, 'Số báo danh', 8, f.sbd],
      [670, 'Mã đề', 4, f.made],
    ];
    for (const [x, t, n, v] of backGrids) {
      text(x, 37, t, 12.5);
      frame(x, 44, n * 18, 28);
      for (let i = 1; i < n; i++) line(x + i * 18, 44, x + i * 18, 72, `stroke="${RED}" stroke-width="1"`);
      if (v) {
        String(v)
          .slice(0, n)
          .split('')
          .forEach((ch, c) => text(x + c * 18 + 9, 64, ch, 16, `${B} ${MID}`));
      }
    }
    head(
      129,
      'PHẦN III. TỰ LUẬN (tiếp theo)',
      'Ghi số câu ngay đầu bài làm, ví dụ "Câu 1a". Không viết vào cột Điểm.',
      286
    );
  }

  const e = ESSAY[side];
  frame(e.x, e.y, e.w, e.h);
  line(691.5, e.y, 691.5, e.y + e.h, `stroke="${RED}" stroke-width="1"`);
  text(372, e.y + 16, 'Bài làm', 12.5, `${B} ${MID} fill="${RED}"`);
  text(717, e.y + 16, 'Điểm', 12.5, `${B} ${MID} fill="${RED}"`);
  const y0 = e.y + e.h - 1 - (e.lines + 1) * 30;
  for (let i = 1; i <= e.lines; i++) dots(62, 683, y0 + i * 30);
  text(
    397,
    1094,
    {
      front: 'Trang 1 · Viết tiếp ở mặt sau · GV Star',
      back: 'Trang 2 · Hết chỗ thì viết sang tờ làm thêm · GV Star',
      x1: 'Tờ làm thêm, mặt trước · Viết tiếp ở mặt sau · GV Star',
      x2: 'Tờ làm thêm, mặt sau · GV Star',
    }[side],
    11.5,
    MID
  );
  for (let i = 0, n = { front: 1, back: 2, x1: 3, x2: 4 }[side]; i < n; i++) {
    rect(540 + i * 24, 1087, 16, 6, `fill="${INK}"`);
  }
  for (const d of f.dots || []) {
    o.push(
      `<circle cx="${d.x}" cy="${d.y}" r="${d.r || 5.6}" fill="${d.c || '#333333'}" fill-opacity="${
        d.a == null ? 1 : d.a
      }"/>`
    );
  }
  for (const h of f.hand || []) {
    o.push(
      `<text x="${h.x}" y="${h.y}" font-size="${h.s || 19}" font-family="${
        h.font || 'cursive'
      }" fill="#1b2a6b">${esc(h.t)}</text>`
    );
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${f.width || W}" height="${
    f.height || H
  }" viewBox="0 0 ${W} ${H}" font-family="${font}">${o.join('')}</svg>`;
}
