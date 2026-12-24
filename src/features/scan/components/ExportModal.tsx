import { useState } from 'react';
import { Download, FileArchive, FileImage, FileText, Share2 } from 'lucide-react';
import type { ScanDocRecord, ScanPageRecord } from '../../../lib/storage/db';
import {
  exportScanPages,
  getScanPrefs,
  triggerBlobDownload,
} from '../services/scanStore';
import { runPageOcr } from '../services/ocr';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../hooks/useToast';

interface ExportModalProps {
  open: boolean;
  doc: ScanDocRecord | null;
  pages: ScanPageRecord[];
  onClose: () => void;
}

const QUALITY_PRESETS = [
  { id: 'small', label: 'Nhỏ gọn (gửi nhanh)', side: 1400, q: 0.72 },
  { id: 'balanced', label: 'Tiêu chuẩn (khuyên dùng)', side: 2000, q: 0.84 },
  { id: 'high', label: 'Chất lượng cao (in ấn)', side: 0, q: 0.92 },
] as const;

export function ExportModal({ open, doc, pages, onClose }: ExportModalProps) {
  const { showToast } = useToast();
  const [format, setFormat] = useState<'pdf' | 'jpg' | 'zip' | 'txt'>('pdf');
  const [size, setSize] = useState<'a4' | 'letter' | 'fit'>('a4');
  const [qualityId, setQualityId] = useState<'small' | 'balanced' | 'high'>('balanced');
  const [searchable, setSearchable] = useState(false);
  const [splitPages, setSplitPages] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [statusText, setStatusText] = useState('');

  if (!doc) return null;

  const canShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

  const runExport = async (mode: 'download' | 'share') => {
    if (!pages.length) {
      showToast('Tài liệu chưa có trang nào để xuất.', 'warning');
      return;
    }
    setBusy(true);
    setProgress(0);
    setStatusText('Đang chuẩn bị tệp...');

    try {
      const title = doc.name.trim() || 'GV-Star-Scan';
      const prefs = await getScanPrefs();

      if (format === 'txt') {
        const blocks: string[] = [];
        for (let i = 0; i < pages.length; i++) {
          setStatusText(`Đang nhận dạng chữ trang ${i + 1}/${pages.length}...`);
          const res = await runPageOcr(pages[i], prefs.ocrLang);
          blocks.push(`--- Trang ${i + 1} ---\n${res.text}`);
          setProgress((i + 1) / pages.length);
        }
        const blob = new Blob([blocks.join('\n\n')], { type: 'text/plain;charset=utf-8' });
        const fileName = `${title}.txt`;
        if (mode === 'share' && canShare) {
          const f = new File([blob], fileName, { type: 'text/plain' });
          await navigator.share({ files: [f], title });
        } else {
          triggerBlobDownload(blob, fileName);
        }
        showToast('Đã xuất văn bản OCR (.txt).', 'success');
        onClose();
        return;
      }

      if (format === 'pdf' && searchable) {
        for (let i = 0; i < pages.length; i++) {
          if (!pages[i].ocrWords) {
            setStatusText(`Đang nhận dạng chữ trang ${i + 1}/${pages.length} để nhúng vào PDF...`);
            await runPageOcr(pages[i], prefs.ocrLang);
          }
          setProgress(((i + 1) / pages.length) * 0.6);
        }
      }

      const preset = QUALITY_PRESETS.find((p) => p.id === qualityId) || QUALITY_PRESETS[1];
      setStatusText('Đang tạo tệp xuất...');
      const files = await exportScanPages(
        pages.map((p) => p.id),
        {
          format,
          title,
          size,
          quality: { side: preset.side, q: preset.q },
          searchable: format === 'pdf' && searchable,
          split: format === 'pdf' ? splitPages : 0,
        },
        (ratio) => setProgress(searchable && format === 'pdf' ? 0.6 + ratio * 0.4 : ratio)
      );

      if (mode === 'share' && canShare) {
        const shareFiles = files.map((f) => new File([f.blob], f.name, { type: f.type }));
        await navigator.share({ files: shareFiles, title });
      } else {
        for (const f of files) {
          triggerBlobDownload(f.blob, f.name);
        }
      }

      showToast(
        files.length > 1
          ? `Đã xuất ${files.length} tệp thành công.`
          : `Đã xuất tệp ${files[0]?.name || ''}.`,
        'success'
      );
      onClose();
    } catch (e: unknown) {
      if (e instanceof Error && e.name === 'AbortError') return;
      showToast(e instanceof Error ? e.message : 'Không thể xuất tệp.', 'error');
    } finally {
      setBusy(false);
      setStatusText('');
      setProgress(0);
    }
  };

  return (
    <Modal
      open={open}
      onClose={busy ? () => {} : onClose}
      title={`Xuất tài liệu — ${doc.name}`}
      description={`${pages.length} trang sẽ được đóng gói trực tiếp trên trình duyệt.`}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            Đóng
          </Button>
          {canShare && (
            <Button variant="secondary" onClick={() => void runExport('share')} disabled={busy}>
              <Share2 className="h-4 w-4" />
              Chia sẻ
            </Button>
          )}
          <Button variant="primary" onClick={() => void runExport('download')} disabled={busy}>
            <Download className="h-4 w-4" />
            {busy ? 'Đang xuất...' : 'Tải xuống'}
          </Button>
        </>
      }
    >
      <div className="space-y-5">
        {/* Format */}
        <div>
          <p className="text-xs font-semibold text-ink-muted uppercase">Định dạng tệp</p>
          <div className="mt-2 grid grid-cols-2 gap-2 sm:grid-cols-4">
            {(
              [
                ['pdf', 'PDF', FileText],
                ['jpg', 'Ảnh JPG', FileImage],
                ['zip', 'Gói ZIP', FileArchive],
                ['txt', 'Văn bản OCR', FileText],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                onClick={() => setFormat(id)}
                className={`flex min-h-12 cursor-pointer flex-col items-center justify-center gap-1 rounded-md border px-2 py-2 text-xs font-medium ${
                  format === id
                    ? 'border-brand bg-brand-soft text-brand-ink'
                    : 'border-line-strong bg-surface text-ink-secondary hover:bg-surface-subtle'
                }`}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* PDF specific */}
        {format === 'pdf' && (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="exp-size" className="block text-sm font-medium text-ink">
                Khổ giấy PDF
              </label>
              <select
                id="exp-size"
                value={size}
                onChange={(e) => setSize(e.target.value as 'a4' | 'letter' | 'fit')}
                className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
              >
                <option value="a4">A4 tiêu chuẩn</option>
                <option value="letter">Letter</option>
                <option value="fit">Khớp đúng kích thước ảnh</option>
              </select>
            </div>
            <div>
              <label htmlFor="exp-split" className="block text-sm font-medium text-ink">
                Tách tệp theo số trang
              </label>
              <select
                id="exp-split"
                value={splitPages}
                onChange={(e) => setSplitPages(Number(e.target.value))}
                className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
              >
                <option value={0}>Không tách (1 tệp duy nhất)</option>
                <option value={5}>Mỗi 5 trang một tệp</option>
                <option value={10}>Mỗi 10 trang một tệp</option>
                <option value={20}>Mỗi 20 trang một tệp</option>
              </select>
            </div>
          </div>
        )}

        {/* Quality */}
        {format !== 'txt' && (
          <div>
            <label htmlFor="exp-quality" className="block text-sm font-medium text-ink">
              Chất lượng hình ảnh
            </label>
            <select
              id="exp-quality"
              value={qualityId}
              onChange={(e) => setQualityId(e.target.value as 'small' | 'balanced' | 'high')}
              className="mt-1.5 min-h-11 w-full rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
            >
              {QUALITY_PRESETS.map((q) => (
                <option key={q.id} value={q.id}>
                  {q.label}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Searchable PDF */}
        {format === 'pdf' && (
          <label className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-line bg-surface-subtle p-3">
            <input
              type="checkbox"
              checked={searchable}
              onChange={(e) => setSearchable(e.target.checked)}
              className="mt-1 h-4 w-4 accent-brand"
            />
            <span className="text-sm leading-snug text-ink-secondary">
              <strong className="font-medium text-ink">Nhúng lớp chữ tìm kiếm được (OCR)</strong>
              <span className="mt-0.5 block text-xs text-ink-muted">
                Cho phép bôi đen, sao chép và tìm kiếm chữ ngay trong tệp PDF sau khi xuất.
              </span>
            </span>
          </label>
        )}

        {busy && (
          <div className="space-y-2 rounded-md border border-line bg-surface-subtle p-3">
            <div className="flex justify-between text-xs text-ink-secondary">
              <span>{statusText}</span>
              <span className="font-mono tabular-nums">{Math.round(progress * 100)}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-line">
              <div
                className="h-full bg-brand transition-all duration-150"
                style={{ width: `${Math.max(5, Math.round(progress * 100))}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}
