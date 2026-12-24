import { useState, useRef } from 'react';
import {
  FileUp,
  Plus,
  Trash2,
  ScanLine,
  Printer,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../hooks/useToast';
import { hasAiKey } from '../../../lib/ai';
import * as C from '../core/core';
import * as S from '../core/sheet';
import type {
  ClassView,
  ExamCodeKey,
  ExamRecord,
  GradingConfig,
  RubricQuestion,
} from '../core/types';
import {
  importExamWithAi,
  importRubricWithAi,
  scanPhotoFile,
} from '../services/gradingStore';
import { exportSheetPDF, safeFilename, saveBlob } from '../services/export';

interface ExamEditorModalProps {
  open: boolean;
  onClose: () => void;
  initialExam: ExamRecord | null;
  cfg: GradingConfig;
  selectedClass: ClassView | null;
  onSave: (exam: ExamRecord) => Promise<void>;
}

function makeEmptyExam(): ExamRecord {
  return {
    id: C.uid(),
    name: '',
    subject: '',
    date: new Date().toLocaleDateString('vi-VN'),
    nTN: 12,
    nDS: 2,
    pTN: 0.25,
    pDS: 0.25,
    oneSide: false,
    codes: [{ code: '101', tn: '', ds: ['    ', '    '] }],
    rubrics: { '*': [] },
  };
}

export function ExamEditorModal({
  open,
  onClose,
  initialExam,
  cfg,
  selectedClass,
  onSave,
}: ExamEditorModalProps) {
  const { showToast } = useToast();
  const [draft, setDraft] = useState<ExamRecord>(() =>
    initialExam ? structuredClone(initialExam) : makeEmptyExam()
  );
  const [activeCodeIdx, setActiveCodeIdx] = useState(0);
  const [tab, setTab] = useState<'info' | 'tn' | 'ds' | 'tl' | 'print'>('info');
  const [busyMsg, setBusyMsg] = useState('');
  const [notes, setNotes] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const importExamRef = useRef<HTMLInputElement>(null);
  const importRubricRef = useRef<HTMLInputElement>(null);
  const scanKeyRef = useRef<HTMLInputElement>(null);

  const codes = draft.codes.length ? draft.codes : [{ code: '101', tn: '', ds: [] }];
  const safeIdx = Math.min(activeCodeIdx, codes.length - 1);
  const curCode = codes[safeIdx];
  const rubricKey = draft.rubrics[curCode.code] ? curCode.code : '*';
  const curRubric: RubricQuestion[] = draft.rubrics[rubricKey] || [];

  function updateCode(idx: number, patch: Partial<ExamCodeKey>) {
    setDraft((prev) => {
      const nextCodes = prev.codes.map((c, i) => (i === idx ? { ...c, ...patch } : c));
      return { ...prev, codes: nextCodes };
    });
  }

  function setTnChar(qIndex: number, letter: string) {
    const arr = Array.from({ length: draft.nTN }, (_, i) => curCode.tn[i] || ' ');
    arr[qIndex] = arr[qIndex] === letter ? ' ' : letter;
    updateCode(safeIdx, { tn: arr.join('') });
  }

  function setDsChar(qIndex: number, subIndex: number, ch: 'Đ' | 'S') {
    const nextDs = Array.from({ length: draft.nDS }, (_, i) => curCode.ds[i] || '    ');
    const chars = Array.from({ length: 4 }, (_, j) => nextDs[qIndex][j] || ' ');
    chars[subIndex] = chars[subIndex] === ch ? ' ' : ch;
    nextDs[qIndex] = chars.join('');
    updateCode(safeIdx, { ds: nextDs });
  }

  function addCode() {
    const baseNum = parseInt(codes[codes.length - 1]?.code || '100', 10);
    const nextCodeStr = Number.isFinite(baseNum) ? String(baseNum + 1) : `M${codes.length + 1}`;
    setDraft((prev) => ({
      ...prev,
      codes: [
        ...prev.codes,
        {
          code: nextCodeStr,
          tn: '',
          ds: Array.from({ length: prev.nDS }, () => '    '),
        },
      ],
    }));
    setActiveCodeIdx(codes.length);
  }

  function removeCode(idx: number) {
    if (codes.length <= 1) return;
    setDraft((prev) => ({
      ...prev,
      codes: prev.codes.filter((_, i) => i !== idx),
    }));
    setActiveCodeIdx(Math.max(0, idx - 1));
  }

  function updateRubric(next: RubricQuestion[]) {
    setDraft((prev) => ({
      ...prev,
      rubrics: { ...prev.rubrics, [rubricKey]: next },
    }));
  }

  function addRubricQuestion() {
    const nextSo = String(curRubric.length + 1);
    updateRubric([
      ...curRubric,
      {
        so: nextSo,
        kt: '',
        y: [{ id: C.uid(), mota: '', diem: 0.5 }],
      },
    ]);
  }

  async function handleAiExamImport(files: FileList | null) {
    if (!files || !files.length) return;
    if (!hasAiKey()) {
      showToast('Vui lòng nhập khóa API AI trong mục Cài đặt trước khi đọc đề tự động.', 'error');
      return;
    }
    setBusyMsg('Đang mở tệp đề và đáp án...');
    try {
      const res = await importExamWithAi(Array.from(files), cfg, setBusyMsg, initialExam);
      setDraft({ ...res.exam, id: draft.id });
      setNotes(res.notes);
      setActiveCodeIdx(0);
      showToast('AI đã dựng xong khung điểm. Thầy cô kiểm tra lại trước khi lưu.', 'success');
    } catch (err) {
      const msg = (err as { vi?: string; message?: string })?.vi || (err as Error)?.message;
      showToast(msg || 'Không đọc được tệp đề bằng AI.', 'error');
    } finally {
      setBusyMsg('');
      if (importExamRef.current) importExamRef.current.value = '';
    }
  }

  async function handleAiRubricImport(files: FileList | null) {
    if (!files || !files.length) return;
    if (!hasAiKey()) {
      showToast('Vui lòng nhập khóa API AI trong mục Cài đặt trước khi tách hướng dẫn chấm.', 'error');
      return;
    }
    setBusyMsg('Đang tách hướng dẫn chấm tự luận...');
    try {
      const rb = await importRubricWithAi(Array.from(files), setBusyMsg);
      updateRubric(rb);
      showToast(`Đã tách ${rb.length} câu tự luận. Hãy kiểm tra lại số điểm từng ý.`, 'success');
    } catch (err) {
      const msg = (err as { vi?: string; message?: string })?.vi || (err as Error)?.message;
      showToast(msg || 'Không tách được hướng dẫn chấm.', 'error');
    } finally {
      setBusyMsg('');
      if (importRubricRef.current) importRubricRef.current.value = '';
    }
  }

  async function handleScanKeySheet(files: FileList | null) {
    if (!files || !files.length) return;
    setBusyMsg('Đang quét phiếu đáp án gốc bằng OMR...');
    try {
      const { result } = await scanPhotoFile(files[0], { full: cfg.full, faint: cfg.faint });
      if (!result.ok || result.side !== 'front') {
        showToast('Không nhận diện được mặt trước phiếu đáp án. Chụp thẳng từ trên xuống.', 'error');
        return;
      }
      const tnStr = (result.tn || [])
        .slice(0, draft.nTN)
        .map((b) => (b.v >= 0 ? C.LETTER[b.v] : ' '))
        .join('');
      const dsArr = (result.ds || [])
        .slice(0, draft.nDS)
        .map((row) => row.map((b) => (b.v >= 0 ? C.DS[b.v] : ' ')).join(''));
      const detectedCode = result.made?.s && !/\?/.test(result.made.s) ? result.made.s : curCode.code;
      updateCode(safeIdx, { code: detectedCode, tn: tnStr, ds: dsArr });
      showToast(`Đã đọc đáp án từ phiếu gốc (Mã đề ${detectedCode}).`, 'success');
    } catch (err) {
      showToast((err as Error)?.message || 'Không quét được phiếu đáp án.', 'error');
    } finally {
      setBusyMsg('');
      if (scanKeyRef.current) scanKeyRef.current.value = '';
    }
  }

  async function handlePrintSheets(mode: '2p' | '4p' | 'extra' | 'class') {
    setBusyMsg('Đang tạo tệp PDF phiếu làm bài...');
    try {
      const examMeta: S.SheetFillOptions = {
        school: cfg.school,
        test: draft.name || 'Bài kiểm tra',
        subject: draft.subject,
        date: draft.date,
        className: selectedClass?.name || '',
      };
      if (mode === 'class') {
        if (!selectedClass || !selectedClass.students.length) {
          showToast('Lớp đang chọn chưa có danh sách học sinh.', 'error');
          return;
        }
        const fills: S.SheetFillOptions[] = selectedClass.students.map((st) => ({
          ...examMeta,
          name: st.name,
          sbd: st.sbd,
          className: selectedClass.name,
        }));
        const [fname, blob] = await exportSheetPDF(
          fills,
          `GVStar_Phieu_${safeFilename(selectedClass.name)}_${safeFilename(draft.name || 'kiem_tra')}.pdf`,
          ['front', 'back']
        );
        saveBlob(fname, blob);
        showToast(`Đã xuất phiếu in sẵn tên cho ${fills.length} học sinh.`, 'success');
      } else {
        const sides: S.SheetSide[] =
          mode === '2p'
            ? ['front', 'back']
            : mode === '4p'
              ? ['front', 'back', 'x1', 'x2']
              : ['x1', 'x2'];
        const suffix = mode === '2p' ? '2trang' : mode === '4p' ? '4trang' : 'to_them';
        const [fname, blob] = await exportSheetPDF(
          [examMeta],
          `GVStar_Phieu_${suffix}_${safeFilename(draft.name || 'mau')}.pdf`,
          sides
        );
        saveBlob(fname, blob);
        showToast('Đã tải tệp PDF phiếu làm bài. In đúng khổ A4 100%, không co giãn.', 'success');
      }
    } catch (err) {
      showToast((err as Error)?.message || 'Không xuất được PDF phiếu làm bài.', 'error');
    } finally {
      setBusyMsg('');
    }
  }

  async function handleSubmit() {
    const cleanName = draft.name.trim() || 'Bài kiểm tra chưa đặt tên';
    const normalizedCodes = draft.codes.map((c, idx) => ({
      ...c,
      code: c.code.trim() || String(101 + idx),
      tn: C.parseTN(c.tn, draft.nTN),
      ds: Array.from({ length: draft.nDS }, (_, i) => C.parseDS(c.ds[i] || '')),
    }));
    setSaving(true);
    try {
      await onSave({
        ...draft,
        name: cleanName,
        codes: normalizedCodes,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  }

  const totalMax = C.maxAll(draft, curCode.code);

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={initialExam ? 'Chỉnh sửa đề & đáp án' : 'Tạo bài kiểm tra mới'}
      size="xl"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3 w-full">
          <div className="text-sm text-[var(--color-muted)] tabular-nums">
            Tổng điểm thang chuẩn:{' '}
            <strong className="text-[var(--color-fg)]">{C.fmt(totalMax)} điểm</strong>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="secondary" onClick={onClose} disabled={saving || Boolean(busyMsg)}>
              Hủy
            </Button>
            <Button variant="primary" onClick={handleSubmit} disabled={saving || Boolean(busyMsg)}>
              {saving ? 'Đang lưu...' : 'Lưu bài kiểm tra'}
            </Button>
          </div>
        </div>
      }
    >
      <div className="space-y-4">
        {/* AI quick import bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border border-[var(--color-border)] bg-[var(--color-surface-subtle)] p-3 rounded-[var(--radius-md)]">
          <div className="min-w-0">
            <p className="text-sm font-medium text-[var(--color-fg)]">
              Tự dựng khung điểm từ tệp đề & đáp án (PDF, Word .docx hoặc ảnh)
            </p>
            <p className="text-xs text-[var(--color-muted)]">
              AI đọc bảng đáp án và hướng dẫn chấm, sau đó thầy cô kiểm tra lại từng phần.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <input
              ref={importExamRef}
              type="file"
              multiple
              accept=".pdf,.docx,image/*"
              className="hidden"
              onChange={(e) => handleAiExamImport(e.target.files)}
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => importExamRef.current?.click()}
              disabled={Boolean(busyMsg)}
            >
              <Sparkles className="w-4 h-4" />
              Đọc từ PDF / Word / Ảnh
            </Button>
          </div>
        </div>

        {busyMsg && (
          <div className="border border-[var(--color-brand)]/40 bg-[var(--color-brand-soft)] px-3 py-2 text-sm text-[var(--color-brand-ink)] rounded-[var(--radius-sm)]">
            {busyMsg}
          </div>
        )}

        {notes.length > 0 && (
          <div className="border border-amber-500/40 bg-amber-50 dark:bg-amber-950/30 p-3 rounded-[var(--radius-sm)] space-y-1">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              Lưu ý từ AI cần kiểm tra lại:
            </div>
            <ul className="list-disc pl-5 text-xs text-amber-900 dark:text-amber-200 space-y-0.5">
              {notes.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          </div>
        )}

        {/* Section Tabs */}
        <div className="flex flex-wrap gap-1 border-b border-[var(--color-border)]">
          {(
            [
              ['info', 'Thông tin'],
              ['tn', `P1: TN (${draft.nTN})`],
              ['ds', `P2: Đ/S (${draft.nDS})`],
              ['tl', `P3: Tự luận (${curRubric.length})`],
              ['print', 'In phiếu'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[40px] sm:min-h-[44px] px-2.5 sm:px-3 text-xs sm:text-sm font-medium border-b-2 transition-colors ${
                tab === id
                  ? 'border-[var(--color-brand)] text-[var(--color-brand-ink)]'
                  : 'border-transparent text-[var(--color-muted)] hover:text-[var(--color-fg)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Code Selector for TN / DS / TL */}
        {(tab === 'tn' || tab === 'ds') && (
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-xs font-medium text-[var(--color-muted)] mr-1">Mã đề:</span>
              {codes.map((c, idx) => (
                <div key={idx} className="inline-flex items-center border border-[var(--color-border)] rounded-[var(--radius-sm)] overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setActiveCodeIdx(idx)}
                    className={`min-h-[36px] px-3 text-sm font-medium tabular-nums ${
                      idx === safeIdx
                        ? 'bg-[var(--color-brand)] text-white'
                        : 'bg-[var(--color-surface)] text-[var(--color-fg)] hover:bg-[var(--color-surface-subtle)]'
                    }`}
                  >
                    {c.code || `#${idx + 1}`}
                  </button>
                  {codes.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeCode(idx)}
                      title="Xóa mã đề này"
                      className="min-h-[36px] px-2 text-[var(--color-muted)] hover:text-red-600 border-l border-[var(--color-border)]"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              ))}
              <Button variant="ghost" size="sm" onClick={addCode}>
                <Plus className="w-4 h-4" />
                Thêm mã đề
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <label className="text-xs text-[var(--color-muted)]">Sửa mã:</label>
              <input
                type="text"
                maxLength={3}
                value={curCode.code}
                onChange={(e) =>
                  updateCode(safeIdx, { code: e.target.value.replace(/\D/g, '').slice(0, 3) })
                }
                className="w-20 min-h-[36px] px-2 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
              <input
                ref={scanKeyRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleScanKeySheet(e.target.files)}
              />
              <Button
                variant="secondary"
                size="sm"
                onClick={() => scanKeyRef.current?.click()}
                disabled={Boolean(busyMsg)}
              >
                <ScanLine className="w-4 h-4" />
                Quét phiếu gốc
              </Button>
            </div>
          </div>
        )}

        {/* TAB 1: INFO */}
        {tab === 'info' && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <label className="block space-y-1">
              <span className="text-sm font-medium">Tên bài kiểm tra</span>
              <input
                type="text"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                placeholder="VD: Kiểm tra giữa học kì I"
                className="w-full min-h-[44px] px-3 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-sm font-medium">Môn học</span>
              <input
                type="text"
                value={draft.subject}
                onChange={(e) => setDraft({ ...draft, subject: e.target.value })}
                placeholder="VD: Toán 8, Vật lí 9..."
                className="w-full min-h-[44px] px-3 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
              />
            </label>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-sm font-medium">Số câu Trắc nghiệm (0–30)</span>
                <input
                  type="number"
                  min={0}
                  max={S.MAX_TN}
                  value={draft.nTN}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      nTN: Math.max(0, Math.min(S.MAX_TN, Number(e.target.value) || 0)),
                    })
                  }
                  className="w-full min-h-[44px] px-3 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium">Điểm mỗi câu TN</span>
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  value={draft.pTN}
                  onChange={(e) => setDraft({ ...draft, pTN: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full min-h-[44px] px-3 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-sm font-medium">Số câu Đúng/Sai (0–5)</span>
                <input
                  type="number"
                  min={0}
                  max={S.MAX_DS}
                  value={draft.nDS}
                  onChange={(e) => {
                    const nDS = Math.max(0, Math.min(S.MAX_DS, Number(e.target.value) || 0));
                    setDraft((prev) => ({
                      ...prev,
                      nDS,
                      codes: prev.codes.map((c) => ({
                        ...c,
                        ds: Array.from({ length: nDS }, (_, i) => c.ds[i] || '    '),
                      })),
                    }));
                  }}
                  className="w-full min-h-[44px] px-3 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-sm font-medium">Điểm mỗi ý Đ/S</span>
                <input
                  type="number"
                  step="0.05"
                  min={0}
                  value={draft.pDS}
                  onChange={(e) => setDraft({ ...draft, pDS: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-full min-h-[44px] px-3 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                />
              </label>
            </div>

            <label className="md:col-span-2 flex items-start gap-3 p-3 border border-[var(--color-border)] rounded-[var(--radius-sm)] cursor-pointer">
              <input
                type="checkbox"
                checked={Boolean(draft.oneSide)}
                onChange={(e) => setDraft({ ...draft, oneSide: e.target.checked })}
                className="mt-1 w-4 h-4 accent-[var(--color-brand)]"
              />
              <div>
                <div className="text-sm font-medium">Chỉ chấm 1 mặt (không cần đợi mặt sau)</div>
                <div className="text-xs text-[var(--color-muted)]">
                  Bật mục này nếu học sinh chỉ làm phần tự luận ngắn ngay ở mặt trước để AI chấm ngay sau khi quét mặt trước.
                </div>
              </div>
            </label>
          </div>
        )}

        {/* TAB 2: TN */}
        {tab === 'tn' && (
          <div className="space-y-3">
            {draft.nTN === 0 ? (
              <p className="text-sm text-[var(--color-muted)] py-6 text-center">
                Đề này không có câu Trắc nghiệm. Chỉnh số câu ở tab Thông tin & Cấu trúc.
              </p>
            ) : (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs text-[var(--color-muted)]">Dán nhanh chuỗi đáp án:</label>
                  <input
                    type="text"
                    value={curCode.tn}
                    onChange={(e) =>
                      updateCode(safeIdx, {
                        tn: e.target.value.toUpperCase().replace(/[^ABCD ]/g, '').slice(0, draft.nTN),
                      })
                    }
                    placeholder="VD: BADCABDCCABD"
                    className="flex-1 min-w-[200px] min-h-[40px] px-3 text-sm font-mono tracking-widest border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                  />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                  {Array.from({ length: draft.nTN }, (_, q) => {
                    const ans = curCode.tn[q] || ' ';
                    return (
                      <div
                        key={q}
                        className="flex items-center justify-between gap-2 px-3 py-1.5 border border-[var(--color-border)] rounded-[var(--radius-sm)]"
                      >
                        <span className="text-sm font-medium tabular-nums w-12">Câu {q + 1}</span>
                        <div className="flex gap-1">
                          {C.LETTER.map((lt) => (
                            <button
                              key={lt}
                              type="button"
                              onClick={() => setTnChar(q, lt)}
                              className={`w-9 h-9 text-sm font-semibold rounded-[var(--radius-sm)] border transition-colors ${
                                ans === lt
                                  ? 'bg-[var(--color-brand)] text-white border-[var(--color-brand)]'
                                  : 'bg-[var(--color-surface)] text-[var(--color-fg)] border-[var(--color-border)] hover:bg-[var(--color-surface-subtle)]'
                              }`}
                            >
                              {lt}
                            </button>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        )}

        {/* TAB 3: DS */}
        {tab === 'ds' && (
          <div className="space-y-3">
            {draft.nDS === 0 ? (
              <p className="text-sm text-[var(--color-muted)] py-6 text-center">
                Đề này không có câu Đúng/Sai. Chỉnh số câu ở tab Thông tin & Cấu trúc.
              </p>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {Array.from({ length: draft.nDS }, (_, q) => {
                  const row = curCode.ds[q] || '    ';
                  return (
                    <div
                      key={q}
                      className="border border-[var(--color-border)] p-3 rounded-[var(--radius-sm)] space-y-2"
                    >
                      <div className="text-sm font-semibold">Câu {q + 1}</div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {(['a', 'b', 'c', 'd'] as const).map((sub, sIdx) => {
                          const ch = row[sIdx] || ' ';
                          return (
                            <div
                              key={sub}
                              className="flex items-center justify-between gap-2 px-2 py-1 bg-[var(--color-surface-subtle)] rounded-[var(--radius-sm)]"
                            >
                              <span className="text-sm font-medium">Ý {sub})</span>
                              <div className="flex gap-1">
                                {C.DS.map((opt) => (
                                  <button
                                    key={opt}
                                    type="button"
                                    onClick={() => setDsChar(q, sIdx, opt)}
                                    className={`w-9 h-9 text-sm font-semibold rounded-[var(--radius-sm)] border ${
                                      ch === opt
                                        ? 'bg-[var(--color-brand)] text-white border-[var(--color-brand)]'
                                        : 'bg-[var(--color-surface)] text-[var(--color-fg)] border-[var(--color-border)]'
                                    }`}
                                  >
                                    {opt}
                                  </button>
                                ))}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* TAB 4: RUBRIC (Tự luận) */}
        {tab === 'tl' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-sm text-[var(--color-muted)] tabular-nums">
                Tổng điểm Tự luận: <strong className="text-[var(--color-fg)]">{C.fmt(C.rubricMax(curRubric))} điểm</strong>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  ref={importRubricRef}
                  type="file"
                  multiple
                  accept=".pdf,.docx,image/*"
                  className="hidden"
                  onChange={(e) => handleAiRubricImport(e.target.files)}
                />
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => importRubricRef.current?.click()}
                  disabled={Boolean(busyMsg)}
                >
                  <FileUp className="w-4 h-4" />
                  Đọc hướng dẫn chấm bằng AI
                </Button>
                <Button variant="secondary" size="sm" onClick={addRubricQuestion}>
                  <Plus className="w-4 h-4" />
                  Thêm câu tự luận
                </Button>
              </div>
            </div>

            {curRubric.length === 0 ? (
              <p className="text-sm text-[var(--color-muted)] py-6 text-center border border-dashed border-[var(--color-border)] rounded-[var(--radius-sm)]">
                Chưa có câu tự luận nào. Nếu đề chỉ chấm Trắc nghiệm & Đúng/Sai thì để trống.
              </p>
            ) : (
              <div className="space-y-3">
                {curRubric.map((q, qIdx) => (
                  <div
                    key={qIdx}
                    className="border border-[var(--color-border)] p-3 rounded-[var(--radius-sm)] space-y-2"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-medium text-[var(--color-muted)]">Câu:</span>
                      <input
                        type="text"
                        value={q.so}
                        onChange={(e) => {
                          const next = curRubric.map((item, i) =>
                            i === qIdx ? { ...item, so: e.target.value } : item
                          );
                          updateRubric(next);
                        }}
                        className="w-20 min-h-[38px] px-2 text-sm font-semibold border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                      />
                      <input
                        type="text"
                        value={q.kt || ''}
                        onChange={(e) => {
                          const next = curRubric.map((item, i) =>
                            i === qIdx ? { ...item, kt: e.target.value } : item
                          );
                          updateRubric(next);
                        }}
                        placeholder="Kiến thức kiểm tra (tùy chọn, dùng cho nhận xét)"
                        className="flex-1 min-w-[180px] min-h-[38px] px-2.5 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                      />
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => updateRubric(curRubric.filter((_, i) => i !== qIdx))}
                        title="Xóa câu này"
                      >
                        <Trash2 className="w-4 h-4 text-red-600" />
                      </Button>
                    </div>

                    <div className="space-y-1.5 pl-2 border-l-2 border-[var(--color-border)]">
                      {q.y.map((pt, pIdx) => (
                        <div key={pt.id} className="flex flex-wrap sm:flex-nowrap items-center gap-1.5 sm:gap-2">
                          <input
                            type="text"
                            value={pt.mota}
                            onChange={(e) => {
                              const next = curRubric.map((item, i) =>
                                i === qIdx
                                  ? {
                                      ...item,
                                      y: item.y.map((yy, j) =>
                                        j === pIdx ? { ...yy, mota: e.target.value } : yy
                                      ),
                                    }
                                  : item
                              );
                              updateRubric(next);
                            }}
                            placeholder="Nội dung bước làm / yêu cầu chấm điểm..."
                            className="min-w-0 flex-1 basis-full sm:basis-auto min-h-[38px] px-2.5 text-sm border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                          />
                          <div className="flex items-center gap-1.5 ml-auto sm:ml-0 shrink-0">
                            <input
                              type="number"
                              step="0.25"
                              min={0}
                              value={pt.diem}
                              onChange={(e) => {
                                const next = curRubric.map((item, i) =>
                                  i === qIdx
                                    ? {
                                        ...item,
                                        y: item.y.map((yy, j) =>
                                          j === pIdx
                                            ? { ...yy, diem: Math.max(0, Number(e.target.value) || 0) }
                                            : yy
                                        ),
                                      }
                                    : item
                                );
                                updateRubric(next);
                              }}
                              className="w-20 min-h-[38px] px-2 text-sm tabular-nums text-right border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                const next = curRubric.map((item, i) =>
                                  i === qIdx
                                    ? { ...item, y: item.y.filter((_, j) => j !== pIdx) }
                                    : item
                                );
                                updateRubric(next);
                              }}
                              className="min-w-[36px] min-h-[36px] inline-flex shrink-0 items-center justify-center text-[var(--color-muted)] hover:text-red-600"
                              title="Xóa ý"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        </div>
                      ))}
                      <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => {
                          const next = curRubric.map((item, i) =>
                            i === qIdx
                              ? {
                                  ...item,
                                  y: [...item.y, { id: C.uid(), mota: '', diem: 0.25 }],
                                }
                              : item
                          );
                          updateRubric(next);
                        }}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        Thêm ý chấm điểm
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* TAB 5: PRINT SHEETS */}
        {tab === 'print' && (
          <div className="space-y-3">
            <p className="text-sm text-[var(--color-muted)]">
              Mẫu phiếu chuẩn khổ A4 của GV Star giữ nguyên vị trí ô tô và mốc định vị (tương thích phiếu đã in). Khi in chọn{' '}
              <strong>khổ A4, tỉ lệ 100% (Actual size)</strong>, không chọn co vừa trang.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="border border-[var(--color-border)] p-4 rounded-[var(--radius-md)] flex flex-col justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-sm">Phiếu trống chuẩn (2 trang)</h4>
                  <p className="text-xs text-[var(--color-muted)] mt-1">
                    Mặt trước (Trắc nghiệm, Đúng/Sai, Tự luận) + Mặt sau (Tự luận). In 2 mặt trên 1 tờ A4.
                  </p>
                </div>
                <Button variant="secondary" onClick={() => handlePrintSheets('2p')} disabled={Boolean(busyMsg)}>
                  <Printer className="w-4 h-4" />
                  Tải PDF 2 trang
                </Button>
              </div>

              <div className="border border-[var(--color-border)] p-4 rounded-[var(--radius-md)] flex flex-col justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-sm">In sẵn tên & tô sẵn SBD cho cả lớp</h4>
                  <p className="text-xs text-[var(--color-muted)] mt-1">
                    {selectedClass
                      ? `Lớp ${selectedClass.name} (${selectedClass.students.length} học sinh) — giảm tối đa lỗi tô nhầm SBD.`
                      : 'Chọn một lớp có học sinh ở Bước 1 để dùng tính năng in sẵn tên.'}
                  </p>
                </div>
                <Button
                  variant="primary"
                  onClick={() => handlePrintSheets('class')}
                  disabled={Boolean(busyMsg) || !selectedClass?.students.length}
                >
                  <Printer className="w-4 h-4" />
                  Tải PDF cho cả lớp
                </Button>
              </div>

              <div className="border border-[var(--color-border)] p-4 rounded-[var(--radius-md)] flex flex-col justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-sm">Phiếu 4 trang (kèm 1 tờ làm thêm)</h4>
                  <p className="text-xs text-[var(--color-muted)] mt-1">
                    Phù hợp bài kiểm tra có phần tự luận dài.
                  </p>
                </div>
                <Button variant="secondary" onClick={() => handlePrintSheets('4p')} disabled={Boolean(busyMsg)}>
                  <Printer className="w-4 h-4" />
                  Tải PDF 4 trang
                </Button>
              </div>

              <div className="border border-[var(--color-border)] p-4 rounded-[var(--radius-md)] flex flex-col justify-between gap-3">
                <div>
                  <h4 className="font-semibold text-sm">Chỉ tờ làm thêm (2 trang)</h4>
                  <p className="text-xs text-[var(--color-muted)] mt-1">
                    Phát thêm khi học sinh làm hết giấy ở phiếu chính.
                  </p>
                </div>
                <Button variant="secondary" onClick={() => handlePrintSheets('extra')} disabled={Boolean(busyMsg)}>
                  <Printer className="w-4 h-4" />
                  Tải PDF tờ làm thêm
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
