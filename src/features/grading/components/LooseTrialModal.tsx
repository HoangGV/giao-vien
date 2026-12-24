import { useState, useRef } from 'react';
import { Upload, RotateCw, Trash2, Sparkles } from 'lucide-react';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../hooks/useToast';
import * as C from '../core/core';
import { dropRed } from '../core/dropRed';
import type { ExamRecord, PaperExtraPage, PaperRecord } from '../core/types';
import {
  canvasToJpegBlob,
  loadImage,
  putGradePhoto,
  savePaper,
} from '../services/gradingStore';

interface LooseTrialModalProps {
  open: boolean;
  onClose: () => void;
  exam: ExamRecord;
  classId: string;
  onCreated: (papers: PaperRecord[]) => void;
}

interface DraftLooseImg {
  id: string;
  file: File;
  previewUrl: string;
  rot: number;
}

async function processLooseImage(
  file: File,
  rot: number,
  removeRed: boolean
): Promise<Blob> {
  const url = URL.createObjectURL(file);
  try {
    const im = await loadImage(url);
    const swap = rot % 180 !== 0;
    const w0 = swap ? im.naturalHeight : im.naturalWidth;
    const h0 = swap ? im.naturalWidth : im.naturalHeight;
    const k = Math.min(1, 1800 / Math.max(w0, h0));
    const c = document.createElement('canvas');
    c.width = Math.round(w0 * k);
    c.height = Math.round(h0 * k);
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.save();
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate((rot * Math.PI) / 180);
    ctx.drawImage(
      im,
      (-im.naturalWidth * k) / 2,
      (-im.naturalHeight * k) / 2,
      im.naturalWidth * k,
      im.naturalHeight * k
    );
    ctx.restore();
    if (removeRed) {
      dropRed(c);
    }
    return await canvasToJpegBlob(c, 0.88);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LooseTrialModal({
  open,
  onClose,
  exam,
  classId,
  onCreated,
}: LooseTrialModalProps) {
  const { showToast } = useToast();
  const [items, setItems] = useState<DraftLooseImg[]>([]);
  const [pagesPerPaper, setPagesPerPaper] = useState(1);
  const [removeRed, setRemoveRed] = useState(true);
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function addFiles(files: FileList | null) {
    if (!files || !files.length) return;
    const added = Array.from(files)
      .filter((f) => f.type.startsWith('image/'))
      .map((file) => ({
        id: C.uid(),
        file,
        previewUrl: URL.createObjectURL(file),
        rot: 0,
      }));
    setItems((prev) => [...prev, ...added]);
    if (inputRef.current) inputRef.current.value = '';
  }

  function clearAndClose() {
    items.forEach((it) => URL.revokeObjectURL(it.previewUrl));
    setItems([]);
    onClose();
  }

  async function handleSave() {
    if (!items.length) return;
    const rb = C.rubricOf(exam, exam.codes[0]?.code);
    if (!rb.length) {
      showToast('Đề đang chọn chưa có hướng dẫn chấm tự luận.', 'error');
      return;
    }
    setBusy(true);
    try {
      const created: PaperRecord[] = [];
      const per = Math.max(1, pagesPerPaper);
      for (let i = 0; i < items.length; i += per) {
        const chunk = items.slice(i, i + per);
        const pid = C.uid();
        const pg: PaperExtraPage[] = [];
        for (let j = 0; j < chunk.length; j++) {
          const blob = await processLooseImage(chunk[j].file, chunk[j].rot, removeRed);
          const n = j + 1;
          await putGradePhoto(`${pid}_b${n}`, blob);
          pg.push({ k: 'l', n });
        }
        const paper: PaperRecord = {
          id: pid,
          examId: exam.id,
          classId,
          loose: true,
          code: exam.codes[0]?.code || '',
          at: Date.now() + i,
          sbd: { s: '', f: '' },
          made: { s: exam.codes[0]?.code || '', f: '' },
          tn: [],
          ds: [],
          ov: {},
          ok: {},
          pages: pg.length,
          pg,
          tl: { st: 'pending' },
        };
        await savePaper(paper);
        created.push(paper);
      }
      showToast(`Đã thêm ${created.length} bài tự luận ngoài mẫu vào hàng đợi chấm AI.`, 'success');
      onCreated(created);
      clearAndClose();
    } catch (err) {
      showToast((err as Error)?.message || 'Không xử lý được ảnh bài làm.', 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal
      open={open}
      onClose={clearAndClose}
      title="Chấm thử tự luận từ phiếu / giấy kiểm tra khác"
      size="lg"
      footer={
        <div className="flex flex-wrap items-center justify-end gap-2 w-full">
          <Button variant="secondary" size="sm" onClick={clearAndClose} disabled={busy}>
            Hủy
          </Button>
          <Button variant="primary" size="sm" onClick={handleSave} disabled={busy || !items.length}>
            <Sparkles className="w-4 h-4" />
            {busy ? 'Đang chuẩn bị ảnh...' : `Tạo ${Math.ceil(items.length / Math.max(1, pagesPerPaper))} bài chấm thử`}
          </Button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-sm text-[var(--color-muted)]">
          Chụp hoặc chọn ảnh bài tự luận trên giấy kiểm tra thông thường (không cần mẫu phiếu GV Star). Hệ thống có thể tự tẩy mực chấm đỏ cũ trước khi gửi AI chấm độc lập.
        </p>

        <div className="flex flex-wrap items-center gap-4 border border-[var(--color-border)] p-3 rounded-[var(--radius-sm)]">
          <label className="flex items-center gap-2 text-sm">
            <span>Số trang mỗi bài:</span>
            <input
              type="number"
              min={1}
              max={10}
              value={pagesPerPaper}
              onChange={(e) => setPagesPerPaper(Math.max(1, Number(e.target.value) || 1))}
              className="w-16 min-h-[38px] px-2 text-sm tabular-nums border border-[var(--color-border)] bg-[var(--color-surface)] rounded-[var(--radius-sm)]"
            />
          </label>
          <label className="flex items-center gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              checked={removeRed}
              onChange={(e) => setRemoveRed(e.target.checked)}
              className="w-4 h-4 accent-[var(--color-brand)]"
            />
            <span>Tự động xóa dấu bút đỏ đã chấm sẵn</span>
          </label>
        </div>

        <div>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept="image/*"
            className="hidden"
            onChange={(e) => addFiles(e.target.files)}
          />
          <Button variant="secondary" onClick={() => inputRef.current?.click()}>
            <Upload className="w-4 h-4" />
            Chọn ảnh bài làm
          </Button>
        </div>

        {items.length > 0 && (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
            {items.map((it, idx) => (
              <div
                key={it.id}
                className="border border-[var(--color-border)] rounded-[var(--radius-sm)] overflow-hidden bg-[var(--color-surface-subtle)]"
              >
                <div className="aspect-[3/4] overflow-hidden flex items-center justify-center p-1">
                  <img
                    src={it.previewUrl}
                    alt={`Trang ${idx + 1}`}
                    style={{ transform: `rotate(${it.rot}deg)` }}
                    className="max-w-full max-h-full object-contain transition-transform"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 px-2 py-1 border-t border-[var(--color-border)] bg-[var(--color-surface)]">
                  <span className="truncate text-xs tabular-nums text-[var(--color-muted)]">
                    Ảnh {idx + 1}
                  </span>
                  <div className="flex shrink-0 items-center gap-0.5">
                    <button
                      type="button"
                      onClick={() =>
                        setItems((prev) =>
                          prev.map((x) => (x.id === it.id ? { ...x, rot: (x.rot + 90) % 360 } : x))
                        )
                      }
                      className="flex min-h-8 min-w-8 items-center justify-center rounded text-[var(--color-muted)] hover:text-[var(--color-fg)]"
                      title="Xoay 90 độ"
                    >
                      <RotateCw className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        URL.revokeObjectURL(it.previewUrl);
                        setItems((prev) => prev.filter((x) => x.id !== it.id));
                      }}
                      className="flex min-h-8 min-w-8 items-center justify-center rounded text-[var(--color-muted)] hover:text-red-600"
                      title="Xóa"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}
