import { useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Crop,
  FileText,
  Highlighter,
  Maximize2,
  PenTool,
  RotateCw,
  ScanSearch,
  SlidersHorizontal,
  Square,
  Trash2,
  Type,
  Undo2,
  Wand2,
} from 'lucide-react';
import type { ScanPageRecord, ScanSignatureRecord } from '../../../lib/storage/db';
import { FILTERS, type ScanFilterId } from '../core/filters';
import { KINDS, type ScanKind } from '../core/kind';
import { drawMarks, turnMarks, type ScanMark } from '../core/marks';
import type { Point2D, Quad } from '../core/geometry';
import {
  callScanWorker,
  deleteSignature,
  getScanBlob,
  getScanPrefs,
  listSignatures,
  reprocessPage,
  saveSignature,
  specFromPage,
} from '../services/scanStore';
import { runPageOcr } from '../services/ocr';
import { Modal } from '../../../components/ui/Modal';
import { Button } from '../../../components/ui/Button';
import { useToast } from '../../../hooks/useToast';

type EditorTab = 'crop' | 'filter' | 'markup' | 'ocr';
type MarkupTool = 'pen' | 'hl' | 'box' | 'text' | 'sign';

interface PageEditorModalProps {
  page: ScanPageRecord | null;
  onClose: () => void;
  onSaved: (updated: ScanPageRecord) => void;
  onApplyFilterToAll: (filter: string, brightness: number, contrast: number) => Promise<void>;
}

const FULL_QUAD: Quad = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
];

const MARKUP_COLORS = ['#111827', '#4168e1', '#dc2626', '#15803d', '#facc15'];

export function PageEditorModal({
  page,
  onClose,
  onSaved,
  onApplyFilterToAll,
}: PageEditorModalProps) {
  const { showToast } = useToast();
  const [tab, setTab] = useState<EditorTab>('filter');
  const [saving, setSaving] = useState(false);

  // Working state
  const [corners, setCorners] = useState<Quad>(FULL_QUAD);
  const [kind, setKind] = useState<ScanKind>('page');
  const [rotation, setRotation] = useState(0);
  const [filter, setFilter] = useState<ScanFilterId>('auto');
  const [brightness, setBrightness] = useState(0);
  const [contrast, setContrast] = useState(0);
  const [marks, setMarks] = useState<ScanMark[]>([]);
  const [ocrText, setOcrText] = useState('');
  const [ocrBusy, setOcrBusy] = useState(false);

  // Preview URLs
  const [origUrl, setOrigUrl] = useState<string | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [chipUrls, setChipUrls] = useState<Record<string, string>>({});

  // Crop interaction
  const cropBoxRef = useRef<HTMLDivElement>(null);
  const [activeCorner, setActiveCorner] = useState<number | null>(null);
  const [detectingEdges, setDetectingEdges] = useState(false);

  // Markup interaction
  const markupCanvasRef = useRef<HTMLCanvasElement>(null);
  const markupImgRef = useRef<HTMLImageElement>(null);
  const [markupTool, setMarkupTool] = useState<MarkupTool>('pen');
  const [markupColor, setMarkupColor] = useState('#111827');
  const [textDraft, setTextDraft] = useState('');
  const drawingRef = useRef<{
    active: boolean;
    points: Point2D[];
    start?: Point2D;
  }>({ active: false, points: [] });

  // Signature pad
  const [signatures, setSignatures] = useState<ScanSignatureRecord[]>([]);
  const [sigPadOpen, setSigPadOpen] = useState(false);
  const sigCanvasRef = useRef<HTMLCanvasElement>(null);
  const sigStrokesRef = useRef<Point2D[][]>([]);
  const sigDrawingRef = useRef(false);

  // Initialize from page
  useEffect(() => {
    if (!page) return;
    setCorners(
      page.corners.length === 4 ? (page.corners as Quad) : FULL_QUAD
    );
    setKind((page.kind as ScanKind) || 'page');
    setRotation(page.rotation || 0);
    setFilter((page.filter as ScanFilterId) || 'auto');
    setBrightness(page.brightness || 0);
    setContrast(page.contrast || 0);
    setMarks((page.marks as ScanMark[]) || []);
    setOcrText(page.ocrText || '');
    setTab(page.cornersConf < 0.85 ? 'crop' : 'filter');

    let revoked = false;
    let oUrl: string | null = null;
    let pUrl: string | null = null;
    const cUrls: string[] = [];

    async function loadImages() {
      if (!page) return;
      const [oBlob, pBlob] = await Promise.all([
        getScanBlob(page.id, 'o'),
        getScanBlob(page.id, 'p'),
      ]);
      if (revoked) return;
      if (oBlob) {
        oUrl = URL.createObjectURL(oBlob);
        setOrigUrl(oUrl);
      }
      if (pBlob) {
        pUrl = URL.createObjectURL(pBlob);
        setPreviewUrl(pUrl);
      }
      const baseBlob = oBlob || pBlob;
      if (baseBlob) {
        try {
          const chips = await callScanWorker<Record<string, Blob>>('chips', {
            blob: baseBlob,
            spec: specFromPage(page),
            key: `${page.id}:${page.rotation}:${JSON.stringify(page.corners)}`,
          });
          if (!revoked) {
            const map: Record<string, string> = {};
            for (const [k, b] of Object.entries(chips)) {
              const u = URL.createObjectURL(b);
              cUrls.push(u);
              map[k] = u;
            }
            setChipUrls(map);
          }
        } catch {
          // ignore chip error
        }
      }
    }

    void loadImages();
    void listSignatures().then(setSignatures);

    return () => {
      revoked = true;
      if (oUrl) URL.revokeObjectURL(oUrl);
      if (pUrl) URL.revokeObjectURL(pUrl);
      cUrls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [page]);

  // Live preview update when filter/brightness/contrast/rotation/corners change
  useEffect(() => {
    if (!page || tab === 'crop') return;
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      const baseBlob = (await getScanBlob(page.id, 'o')) || (await getScanBlob(page.id, 'p'));
      if (!baseBlob || cancelled) return;
      const tempPage: ScanPageRecord = {
        ...page,
        corners,
        kind,
        rotation,
        filter,
        brightness,
        contrast,
        marks,
      };
      try {
        const blob = await callScanWorker<Blob>('preview', {
          blob: baseBlob,
          spec: specFromPage(tempPage),
          key: `${page.id}:${rotation}:${kind}:${JSON.stringify(corners)}`,
          noMarks: tab === 'markup',
        });
        if (!cancelled) {
          const nextUrl = URL.createObjectURL(blob);
          setPreviewUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return nextUrl;
          });
        }
      } catch {
        // ignore
      }
    }, 120);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [page, tab, filter, brightness, contrast, rotation, kind, corners, marks]);

  // Draw markup overlay canvas
  useEffect(() => {
    if (tab !== 'markup') return;
    const canvas = markupCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMarks(ctx, canvas.width, canvas.height, marks);
  }, [tab, marks, previewUrl]);

  // Keyboard arrow nudge for active crop corner
  useEffect(() => {
    if (tab !== 'crop' || activeCorner === null) return;
    const onKey = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 0.02 : 0.004;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      setCorners((prev) =>
        prev.map((p, i) =>
          i === activeCorner
            ? [Math.min(1, Math.max(0, p[0] + dx)), Math.min(1, Math.max(0, p[1] + dy))]
            : p
        ) as Quad
      );
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, activeCorner]);

  if (!page) return null;

  const handleAutoDetectCorners = async () => {
    const orig = await getScanBlob(page.id, 'o');
    if (!orig) {
      showToast('Ảnh gốc đã được giải phóng, không thể tự tìm viền lại.', 'warning');
      return;
    }
    setDetectingEdges(true);
    try {
      const found = await callScanWorker<Quad | null>('detect', { blob: orig });
      if (found) {
        setCorners(found);
        showToast('Đã tự động xác định 4 góc trang.', 'success');
      } else {
        showToast('Không tìm thấy viền rõ ràng. Bạn có thể kéo 4 góc thủ công.', 'warning');
      }
    } finally {
      setDetectingEdges(false);
    }
  };

  const handleRotate = () => {
    const aspect = page.width / Math.max(1, page.height);
    setRotation((r) => (r + 1) % 4);
    setMarks((prev) => turnMarks(prev, aspect));
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const updated = await reprocessPage(page, {
        corners,
        cornersConf: 1,
        kind,
        rotation,
        filter,
        brightness,
        contrast,
        marks,
      });
      onSaved(updated);
      onClose();
      showToast('Đã lưu thay đổi trang scan.', 'success');
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Không thể lưu trang.', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleRunOcr = async () => {
    setOcrBusy(true);
    try {
      const prefs = await getScanPrefs();
      const res = await runPageOcr(page, prefs.ocrLang);
      setOcrText(res.text);
      onSaved({ ...page, ocrText: res.text, ocrWords: res.words });
      showToast(
        res.text ? 'Nhận dạng chữ thành công.' : 'Không phát hiện chữ rõ ràng trên trang này.',
        res.text ? 'success' : 'info'
      );
    } catch (e: unknown) {
      showToast(e instanceof Error ? e.message : 'Lỗi nhận dạng chữ OCR.', 'error');
    } finally {
      setOcrBusy(false);
    }
  };

  // Crop pointer drag
  const handleCornerPointerDown = (idx: number, e: React.PointerEvent) => {
    e.preventDefault();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    setActiveCorner(idx);
  };

  const handleCropPointerMove = (e: React.PointerEvent) => {
    if (activeCorner === null || !cropBoxRef.current) return;
    const rect = cropBoxRef.current.getBoundingClientRect();
    const x = Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width));
    const y = Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height));
    setCorners((prev) => prev.map((p, i) => (i === activeCorner ? [x, y] : p)) as Quad);
  };

  // Markup pointer handlers
  const normPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point2D => {
    const rect = e.currentTarget.getBoundingClientRect();
    return [
      Math.min(1, Math.max(0, (e.clientX - rect.left) / rect.width)),
      Math.min(1, Math.max(0, (e.clientY - rect.top) / rect.height)),
    ];
  };

  const handleMarkupDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = normPoint(e);
    if (markupTool === 'text') {
      const val = textDraft.trim();
      if (!val) {
        showToast('Hãy nhập nội dung chữ vào ô bên dưới trước rồi chạm vào ảnh để đặt.', 'info');
        return;
      }
      setMarks((prev) => [
        ...prev,
        { t: 'text', c: markupColor, s: 0.036, x: pt[0], y: pt[1], v: val },
      ]);
      setTextDraft('');
      return;
    }
    if (markupTool === 'sign') {
      if (!signatures.length) {
        setSigPadOpen(true);
        return;
      }
      const sig = signatures[0];
      const strokes = JSON.parse(sig.dataUrl) as Point2D[][];
      const w = 0.28;
      const h = w / Math.max(0.4, sig.aspect || 2.2);
      setMarks((prev) => [
        ...prev,
        {
          t: 'sign',
          c: markupColor,
          s: 0.0045,
          x: Math.max(0, pt[0] - w / 2),
          y: Math.max(0, pt[1] - h / 2),
          w,
          h,
          strokes,
        },
      ]);
      return;
    }
    drawingRef.current = { active: true, points: [pt], start: pt };
  };

  const handleMarkupMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active) return;
    const pt = normPoint(e);
    drawingRef.current.points.push(pt);
    const canvas = markupCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    drawMarks(ctx, canvas.width, canvas.height, marks);
    if (markupTool === 'box' && drawingRef.current.start) {
      const [sx, sy] = drawingRef.current.start;
      drawMarks(ctx, canvas.width, canvas.height, [
        {
          t: 'box',
          c: '#111827',
          x: Math.min(sx, pt[0]),
          y: Math.min(sy, pt[1]),
          w: Math.abs(pt[0] - sx),
          h: Math.abs(pt[1] - sy),
        },
      ]);
    } else if (markupTool === 'pen' || markupTool === 'hl') {
      drawMarks(ctx, canvas.width, canvas.height, [
        {
          t: markupTool,
          c: markupTool === 'hl' ? '#fde047' : markupColor,
          s: markupTool === 'hl' ? 0.032 : 0.005,
          p: drawingRef.current.points,
        },
      ]);
    }
  };

  const handleMarkupUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawingRef.current.active) return;
    drawingRef.current.active = false;
    const pt = normPoint(e);
    if (markupTool === 'box' && drawingRef.current.start) {
      const [sx, sy] = drawingRef.current.start;
      const w = Math.abs(pt[0] - sx);
      const h = Math.abs(pt[1] - sy);
      if (w > 0.01 && h > 0.01) {
        setMarks((prev) => [
          ...prev,
          { t: 'box', c: '#111827', x: Math.min(sx, pt[0]), y: Math.min(sy, pt[1]), w, h },
        ]);
      }
    } else if (markupTool === 'pen' || markupTool === 'hl') {
      setMarks((prev) => [
        ...prev,
        {
          t: markupTool,
          c: markupTool === 'hl' ? '#fde047' : markupColor,
          s: markupTool === 'hl' ? 0.032 : 0.005,
          p: [...drawingRef.current.points],
        },
      ]);
    }
    drawingRef.current.points = [];
  };

  const handleSaveSignaturePad = async () => {
    const strokes = sigStrokesRef.current;
    if (!strokes.length) {
      showToast('Hãy vẽ chữ ký trước khi lưu.', 'warning');
      return;
    }
    const allPts = strokes.flat();
    const minX = Math.min(...allPts.map((p) => p[0]));
    const maxX = Math.max(...allPts.map((p) => p[0]));
    const minY = Math.min(...allPts.map((p) => p[1]));
    const maxY = Math.max(...allPts.map((p) => p[1]));
    const w = Math.max(0.01, maxX - minX);
    const h = Math.max(0.01, maxY - minY);
    const norm = strokes.map((s) =>
      s.map(([x, y]): Point2D => [(x - minX) / w, (y - minY) / h])
    );
    const saved = await saveSignature(norm, (w * 320) / (h * 140), 'Chữ ký mới');
    setSignatures((prev) => [saved, ...prev]);
    sigStrokesRef.current = [];
    setSigPadOpen(false);
    setMarkupTool('sign');
    showToast('Đã lưu chữ ký. Chạm lên ảnh trang để dán chữ ký.', 'success');
  };

  return (
    <Modal
      open={Boolean(page)}
      onClose={saving ? () => {} : onClose}
      title="Chỉnh sửa trang scan"
      size="xl"
      footer={
        <div className="flex w-full flex-wrap items-center justify-between gap-2">
          <Button variant="secondary" size="sm" onClick={handleRotate} disabled={saving}>
            <RotateCw className="h-4 w-4" />
            Xoay 90°
          </Button>
          <div className="ml-auto flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose} disabled={saving}>
              Hủy
            </Button>
            <Button variant="primary" size="sm" onClick={() => void handleSave()} disabled={saving}>
              <Check className="h-4 w-4" />
              {saving ? 'Đang lưu...' : 'Lưu trang'}
            </Button>
          </div>
        </div>
      }
    >
      {/* Editor Tabs */}
      <div className="mb-4 grid grid-cols-2 gap-1.5 border-b border-line pb-3 sm:flex sm:flex-wrap sm:gap-1">
        {(
          [
            ['crop', 'Cắt viền', Crop],
            ['filter', 'Bộ lọc & Sáng tối', SlidersHorizontal],
            ['markup', 'Ghi chú & Chữ ký', PenTool],
            ['ocr', 'Nhận dạng chữ', FileText],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`inline-flex min-h-11 min-w-0 cursor-pointer items-center justify-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors sm:justify-start sm:gap-2 sm:px-3.5 sm:text-sm ${
              tab === id
                ? 'border-brand/40 bg-brand-soft text-brand-ink'
                : 'border-line text-ink-secondary hover:bg-surface-subtle hover:text-ink sm:border-transparent'
            }`}
          >
            <Icon className="h-4 w-4 shrink-0" />
            <span className="truncate">{label}</span>
          </button>
        ))}
      </div>

      {/* TAB 1: CROP */}
      {tab === 'crop' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                onClick={() => void handleAutoDetectCorners()}
                disabled={detectingEdges}
              >
                <Wand2 className="h-4 w-4" />
                {detectingEdges ? 'Đang tìm viền...' : 'Tự tìm viền'}
              </Button>
              <Button size="sm" variant="secondary" onClick={() => setCorners(FULL_QUAD)}>
                <Maximize2 className="h-4 w-4" />
                Giữ toàn ảnh
              </Button>
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="scan-kind" className="text-xs font-medium text-ink-muted">
                Loại giấy:
              </label>
              <select
                id="scan-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as ScanKind)}
                className="min-h-10 rounded-md border border-line-strong bg-surface px-2.5 text-sm text-ink"
              >
                {KINDS.map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex justify-center rounded-md border border-line bg-surface-subtle p-5 sm:p-6">
            {origUrl || previewUrl ? (
              <div
                ref={cropBoxRef}
                onPointerMove={handleCropPointerMove}
                onPointerUp={() => setActiveCorner(null)}
                className="relative inline-block max-h-[54dvh] select-none touch-none"
              >
                <img
                  src={origUrl || previewUrl || ''}
                  alt="Ảnh gốc để cắt viền"
                  className="block max-h-[54dvh] w-auto max-w-full rounded"
                  draggable={false}
                />
                <svg
                  className="pointer-events-none absolute inset-0 h-full w-full"
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                >
                  <polygon
                    points={corners.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                    fill="rgba(65,104,225,0.16)"
                    stroke="#4168e1"
                    strokeWidth="0.6"
                  />
                </svg>
                {corners.map(([x, y], idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Góc số ${idx + 1} (dùng phím mũi tên để tinh chỉnh)`}
                    onPointerDown={(e) => handleCornerPointerDown(idx, e)}
                    onFocus={() => setActiveCorner(idx)}
                    style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
                    className={`absolute flex h-8 w-8 -translate-x-1/2 -translate-y-1/2 cursor-grab items-center justify-center rounded-full border-2 border-white bg-brand text-[10px] font-bold text-white ${
                      activeCorner === idx ? 'ring-2 ring-brand ring-offset-2' : ''
                    }`}
                  >
                    {idx + 1}
                  </button>
                ))}
              </div>
            ) : (
              <p className="py-12 text-sm text-ink-muted">Đang tải ảnh...</p>
            )}
          </div>
          <p className="text-xs text-ink-muted">
            Kéo 4 điểm tròn hoặc bấm chọn một góc rồi dùng các phím mũi tên trên bàn phím để căn chỉnh chính xác.
          </p>
        </div>
      )}

      {/* TAB 2: FILTER */}
      {tab === 'filter' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-[1fr_280px]">
          <div className="flex items-center justify-center rounded-md border border-line bg-surface-subtle p-3">
            {previewUrl ? (
              <img
                src={previewUrl}
                alt="Xem trước bộ lọc"
                className="max-h-[54dvh] w-auto max-w-full rounded border border-line"
              />
            ) : (
              <p className="py-12 text-sm text-ink-muted">Đang xử lý xem trước...</p>
            )}
          </div>

          <div className="space-y-5">
            <div>
              <p className="text-xs font-semibold text-ink-muted uppercase">Bộ lọc màu</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {FILTERS.map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setFilter(id)}
                    className={`flex cursor-pointer flex-col items-center gap-1.5 rounded-md border p-2 text-xs font-medium transition-colors ${
                      filter === id
                        ? 'border-brand bg-brand-soft text-brand-ink'
                        : 'border-line bg-surface text-ink-secondary hover:border-line-strong'
                    }`}
                  >
                    {chipUrls[id] ? (
                      <img
                        src={chipUrls[id]}
                        alt={label}
                        className="h-12 w-full rounded object-cover"
                      />
                    ) : (
                      <div className="h-12 w-full rounded bg-surface-subtle" />
                    )}
                    <span>{label}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-3 border-t border-line pt-4">
              <div>
                <div className="flex justify-between text-xs font-medium text-ink-secondary">
                  <label htmlFor="scan-bright">Độ sáng</label>
                  <span className="font-mono tabular-nums">{brightness}</span>
                </div>
                <input
                  id="scan-bright"
                  type="range"
                  min={-60}
                  max={60}
                  value={brightness}
                  onChange={(e) => setBrightness(Number(e.target.value))}
                  className="mt-1.5 w-full accent-brand"
                />
              </div>
              <div>
                <div className="flex justify-between text-xs font-medium text-ink-secondary">
                  <label htmlFor="scan-contrast">Độ tương phản</label>
                  <span className="font-mono tabular-nums">{contrast}</span>
                </div>
                <input
                  id="scan-contrast"
                  type="range"
                  min={-60}
                  max={60}
                  value={contrast}
                  onChange={(e) => setContrast(Number(e.target.value))}
                  className="mt-1.5 w-full accent-brand"
                />
              </div>
              {(brightness !== 0 || contrast !== 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setBrightness(0);
                    setContrast(0);
                  }}
                  className="cursor-pointer text-xs font-medium text-brand-ink hover:underline"
                >
                  Đặt lại sáng & tương phản
                </button>
              )}
            </div>

            <div className="border-t border-line pt-4">
              <Button
                variant="secondary"
                size="sm"
                className="w-full"
                onClick={() => void onApplyFilterToAll(filter, brightness, contrast)}
              >
                Áp dụng bộ lọc này cho cả tài liệu
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: MARKUP */}
      {tab === 'markup' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  ['pen', 'Bút vẽ', PenTool],
                  ['hl', 'Bút dạ quang', Highlighter],
                  ['box', 'Che đen', Square],
                  ['text', 'Thêm chữ', Type],
                  ['sign', 'Chữ ký', Check],
                ] as const
              ).map(([id, label, Icon]) => (
                <Button
                  key={id}
                  size="sm"
                  variant={markupTool === id ? 'primary' : 'secondary'}
                  onClick={() => setMarkupTool(id)}
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </Button>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {MARKUP_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setMarkupColor(c)}
                  aria-label={`Chọn màu ${c}`}
                  style={{ backgroundColor: c }}
                  className={`h-8 w-8 shrink-0 cursor-pointer rounded-full border-2 ${
                    markupColor === c ? 'scale-110 border-brand' : 'border-line'
                  }`}
                />
              ))}
              <Button
                size="sm"
                variant="secondary"
                disabled={marks.length === 0}
                onClick={() => setMarks((prev) => prev.slice(0, -1))}
              >
                <Undo2 className="h-4 w-4" />
                Hoàn tác
              </Button>
              {marks.length > 0 && (
                <Button size="sm" variant="danger" onClick={() => setMarks([])} aria-label="Xóa toàn bộ ghi chú">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </div>

          {markupTool === 'text' && (
            <div className="flex items-center gap-2">
              <input
                type="text"
                value={textDraft}
                onChange={(e) => setTextDraft(e.target.value)}
                placeholder="Nhập nội dung chữ rồi chạm lên vị trí cần đặt trên ảnh..."
                className="min-h-11 flex-1 rounded-md border border-line-strong bg-surface px-3 text-sm text-ink"
              />
            </div>
          )}

          {markupTool === 'sign' && (
            <div className="rounded-md border border-line bg-surface-subtle p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs text-ink-secondary">
                  {signatures.length
                    ? 'Chạm vào trang bên dưới để dán chữ ký đã lưu, hoặc vẽ chữ ký mới.'
                    : 'Chưa có chữ ký nào. Bấm "Vẽ chữ ký mới" để tạo.'}
                </p>
                <div className="flex gap-2">
                  <Button size="sm" variant="secondary" onClick={() => setSigPadOpen((v) => !v)}>
                    {sigPadOpen ? 'Đóng bảng ký' : 'Vẽ chữ ký mới'}
                  </Button>
                  {signatures.length > 0 && (
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={async () => {
                        await deleteSignature(signatures[0].id);
                        setSignatures((prev) => prev.slice(1));
                      }}
                    >
                      Xóa chữ ký cũ
                    </Button>
                  )}
                </div>
              </div>

              {sigPadOpen && (
                <div className="mt-3 space-y-2">
                  <canvas
                    ref={sigCanvasRef}
                    width={320}
                    height={140}
                    onPointerDown={(e) => {
                      e.currentTarget.setPointerCapture(e.pointerId);
                      sigDrawingRef.current = true;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pt: Point2D = [
                        (e.clientX - rect.left) / rect.width,
                        (e.clientY - rect.top) / rect.height,
                      ];
                      sigStrokesRef.current.push([pt]);
                    }}
                    onPointerMove={(e) => {
                      if (!sigDrawingRef.current) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const pt: Point2D = [
                        (e.clientX - rect.left) / rect.width,
                        (e.clientY - rect.top) / rect.height,
                      ];
                      const cur = sigStrokesRef.current[sigStrokesRef.current.length - 1];
                      cur.push(pt);
                      const ctx = e.currentTarget.getContext('2d')!;
                      ctx.clearRect(0, 0, 320, 140);
                      ctx.strokeStyle = '#111827';
                      ctx.lineWidth = 2.5;
                      ctx.lineCap = 'round';
                      ctx.lineJoin = 'round';
                      for (const st of sigStrokesRef.current) {
                        ctx.beginPath();
                        st.forEach(([x, y], i) =>
                          i === 0 ? ctx.moveTo(x * 320, y * 140) : ctx.lineTo(x * 320, y * 140)
                        );
                        ctx.stroke();
                      }
                    }}
                    onPointerUp={() => {
                      sigDrawingRef.current = false;
                    }}
                    className="w-full max-w-xs touch-none rounded border border-line-strong bg-white"
                  />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        sigStrokesRef.current = [];
                        sigCanvasRef.current?.getContext('2d')?.clearRect(0, 0, 320, 140);
                      }}
                    >
                      Vẽ lại
                    </Button>
                    <Button size="sm" variant="primary" onClick={() => void handleSaveSignaturePad()}>
                      Lưu chữ ký
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}

          <div className="flex justify-center rounded-md border border-line bg-surface-subtle p-3">
            {previewUrl && (
              <div className="relative inline-block max-h-[52dvh] select-none">
                <img
                  ref={markupImgRef}
                  src={previewUrl}
                  alt="Ảnh để ghi chú"
                  onLoad={(e) => {
                    const img = e.currentTarget;
                    const c = markupCanvasRef.current;
                    if (c) {
                      c.width = img.naturalWidth || 1000;
                      c.height = img.naturalHeight || 1400;
                      const ctx = c.getContext('2d');
                      if (ctx) {
                        ctx.clearRect(0, 0, c.width, c.height);
                        drawMarks(ctx, c.width, c.height, marks);
                      }
                    }
                  }}
                  className="block max-h-[52dvh] w-auto max-w-full rounded"
                  draggable={false}
                />
                <canvas
                  ref={markupCanvasRef}
                  onPointerDown={handleMarkupDown}
                  onPointerMove={handleMarkupMove}
                  onPointerUp={handleMarkupUp}
                  className="absolute inset-0 h-full w-full cursor-crosshair touch-none"
                />
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: OCR */}
      {tab === 'ocr' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-secondary">
              Nhận dạng văn bản tiếng Việt / tiếng Anh trực tiếp trên máy (Tesseract.js).
            </p>
            <div className="flex gap-2">
              <Button
                variant="primary"
                size="sm"
                disabled={ocrBusy}
                onClick={() => void handleRunOcr()}
              >
                <ScanSearch className="h-4 w-4" />
                {ocrBusy ? 'Đang nhận dạng...' : ocrText ? 'Đọc lại văn bản' : 'Nhận dạng chữ'}
              </Button>
              {ocrText && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    void navigator.clipboard.writeText(ocrText);
                    showToast('Đã sao chép văn bản OCR.', 'success');
                  }}
                >
                  <Copy className="h-4 w-4" />
                  Sao chép
                </Button>
              )}
            </div>
          </div>

          <textarea
            rows={12}
            value={ocrText}
            onChange={(e) => setOcrText(e.target.value)}
            placeholder="Chưa có văn bản nhận dạng. Bấm 'Nhận dạng chữ' để trích xuất nội dung từ trang scan này."
            className="w-full rounded-md border border-line-strong bg-surface p-3 text-sm leading-relaxed text-ink"
          />
        </div>
      )}
    </Modal>
  );
}
