import * as XLSX from 'xlsx-js-style';
import mammoth from 'mammoth';
import type { StudentRecord } from '../../lib/storage/db';

const pad2 = (n: number | string) => String(n).padStart(2, '0');

export function parseStudentsFromRows(rows: unknown[][]): StudentRecord[] {
  const out: StudentRecord[] = [];
  let seq = 1;
  for (const r of rows) {
    const cells = (r || []).map((c) => String(c ?? '').trim()).filter(Boolean);
    if (!cells.length) continue;
    let sbd = '';
    let name = '';
    if (cells.length >= 2 && /^\d{1,6}$/.test(cells[0])) {
      sbd = cells[0].padStart(2, '0');
      name = cells.slice(1).join(' ');
    } else if (cells.length === 1) {
      const m = cells[0].match(/^(\d{1,6})[\s.,;:-]+(.+)$/);
      if (m) {
        sbd = m[1].padStart(2, '0');
        name = m[2].trim();
      } else {
        name = cells[0];
      }
    } else {
      const idx = cells.findIndex((c) => /^\d{1,6}$/.test(c));
      if (idx >= 0) {
        sbd = cells[idx].padStart(2, '0');
        name = cells.filter((_, i) => i !== idx).join(' ');
      } else {
        name = cells.join(' ');
      }
    }
    if (/^(stt|sbd|số báo danh|họ|tên|họ và tên|họ tên|lớp|danh sách|ghi chú)$/i.test(name.trim())) {
      continue;
    }
    if (/^(họ và tên|họ tên)\b/i.test(name.trim())) {
      continue;
    }
    if (!name || name.length < 2) continue;
    out.push({ sbd: sbd || pad2(seq), name });
    seq++;
  }
  return out;
}

export function parseStudentsFromText(text: string): StudentRecord[] {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.split(/\t|;|,/).map((c) => c.trim()));
  return parseStudentsFromRows(lines);
}

export async function parseStudentsFromFile(file: File): Promise<StudentRecord[]> {
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  if (ext === 'docx') {
    const buf = await file.arrayBuffer();
    const res = await mammoth.extractRawText({ arrayBuffer: buf });
    return parseStudentsFromText(res.value || '');
  }
  if (ext === 'csv' || ext === 'txt') {
    const text = await file.text();
    return parseStudentsFromText(text);
  }
  // Excel (.xlsx, .xls)
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array' });
  const firstSheet = wb.SheetNames[0];
  if (!firstSheet) return [];
  const ws = wb.Sheets[firstSheet];
  const rows = XLSX.utils.sheet_to_json<unknown[]>(ws, { header: 1, blankrows: false });
  return parseStudentsFromRows(rows);
}

export function downloadStudentTemplateXlsx(): void {
  const rows = [
    ['SBD', 'Họ và tên'],
    ['01', 'Nguyễn Minh Anh'],
    ['02', 'Trần Gia Bảo'],
    ['03', 'Lê Thảo Chi'],
    ['04', 'Phạm Hoàng Dũng'],
    ['05', 'Vũ Khánh Linh'],
  ];
  const ws = XLSX.utils.aoa_to_sheet(rows);
  ws['!cols'] = [{ wch: 10 }, { wch: 30 }];
  ['A1', 'B1'].forEach((addr) => {
    if (ws[addr]) {
      ws[addr].s = {
        font: { bold: true, color: { rgb: 'FFFFFF' } },
        fill: { fgColor: { rgb: '4168E1' } },
        alignment: { horizontal: 'center', vertical: 'center' },
      };
    }
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Danh sach lop');
  XLSX.writeFile(wb, 'GV-Star-Mau-Danh-Sach-Lop.xlsx');
}

export function downloadStudentTemplateCsv(): void {
  const csv = [
    'SBD,Họ và tên',
    '01,Nguyễn Minh Anh',
    '02,Trần Gia Bảo',
    '03,Lê Thảo Chi',
    '04,Phạm Hoàng Dũng',
    '05,Vũ Khánh Linh',
  ].join('\n');
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'GV-Star-Mau-Danh-Sach-Lop.csv';
  a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
