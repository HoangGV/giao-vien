import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  Check,
  Maximize2,
  RotateCw,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import type { Point2D, Quad } from '../core/geometry';
import {
  callScanWorker,
  FULL_QUAD,
  type PreparedCropItem,
} from '../services/scanStore';
import { Button } from '../../../components/ui/Button';

interface PreScanCropModalProps {
  open: boolean;
  mode: 'camera' | 'files';
  items: PreparedCropItem[];
  saving?: boolean;
  savingText?: string;
  onCancel: () => void;
  /** Called in files mode (all items) or camera mode ("Lưu & Xong") */
  onConfirmDone: (items: PreparedCropItem[]) => Promise<void> | void;
  /** Called in camera mode ("Lưu & Chụp tiếp") */
  onConfirmAndContinue?: (item: PreparedCropItem) => Promise<void> | void;
}

function toVisual([x, y]: Point2D, rot: number): Point2D {
  const r = ((rot % 4) + 4) % 4;
  if (r === 1) return [1 - y, x];
  if (r === 2) return [1 - x, 1 - y];
  if (r === 3) return [y, 1 - x];
  return [x, y];
}

function fromVisual([vx, vy]: Point2D, rot: number): Point2D {
  const r = ((rot % 4) + 4) % 4;
  if (r === 1) return [vy, 1 - vx];
  if (r === 2) return [1 - vx, 1 - vy];
  if (r === 3) return [1 - vy, vx];
  return [vx, vy];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

export function PreScanCropModal({
  open,
  mode,
  items: initialItems,
  saving = false,
  savingText,
  onCancel,
  onConfirmDone,
  onConfirmAndContinue,
}: PreScanCropModalProps) {
  const [drafts, setDrafts] = useState<PreparedCropItem[]>(initialItems);
  const [activeIdx, setActiveIdx] = useState(0);
  const [draggingCorner, setDraggingCorner] = useState<number | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [rotatedUrl, setRotatedUrl] = useState<string | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement>(null);

  // Sync incoming items whenever modal opens with new items
  useEffect(() => {
    if (open) {
      setDrafts(initialItems);
      setActiveIdx(0);
      setDraggingCorner(null);
    }
  }, [open, initialItems]);

  const safeIdx = Math.min(activeIdx, Math.max(0, drafts.length - 1));
  const current = drafts[safeIdx] || null;

  // Generate rotated preview URL cleanly when rot !== 0 so bounding box & pointer coords match 1:1
  useEffect(() => {
    if (!open || !current) {
      setRotatedUrl(null);
      return;
    }
    const r = ((current.rot % 4) + 4) % 4;
    if (r === 0) {
      setRotatedUrl(current.previewUrl);
      return;
    }

    let alive = true;
    let objUrl: string | null = null;
    const img = new Image();
    img.onload = () => {
      if (!alive) return;
      const swap = r % 2 === 1;
      const c = document.createElement('canvas');
      c.width = swap ? img.naturalHeight : img.naturalWidth;
      c.height = swap ? img.naturalWidth : img.naturalHeight;
      const ctx = c.getContext('2d')!;
      ctx.translate(c.width / 2, c.height / 2);
      ctx.rotate((r * Math.PI) / 2);
      ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
      c.toBlob(
        (blob) => {
          c.width = c.height = 0;
          if (!alive || !blob) return;
          objUrl = URL.createObjectURL(blob);
          setRotatedUrl(objUrl);
        },
        'image/jpeg',
        0.88
      );
    };
    img.src = current.previewUrl;
    return () => {
      alive = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [open, current?.id, current?.previewUrl, current?.rot]);

  const visualCorners = useMemo<Quad>(() => {
    if (!current) return FULL_QUAD;
    return current.quad.map((pt) => toVisual(pt, current.rot)) as Quad;
  }, [current]);

  const updateCurrent = (updater: (item: PreparedCropItem) => PreparedCropItem) => {
    setDrafts((prev) => prev.map((it, i) => (i === safeIdx ? updater(it) : it)));
  };

  // Update floating zoom magnifier loupe while dragging a corner
  useEffect(() => {
    if (draggingCorner === null || !loupeCanvasRef.current || !imgRef.current) return;
    const img = imgRef.current;
    if (!img.complete || !img.naturalWidth) return;
    const [vx, vy] = visualCorners[draggingCorner];
    const canvas = loupeCanvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const size = canvas.width;
    const zoom = 2.4;
    const srcW = (img.naturalWidth / zoom) * 0.28;
    const srcH = srcW;
    const sx = vx * img.naturalWidth - srcW / 2;
    const sy = vy * img.naturalHeight - srcH / 2;

    ctx.clearRect(0, 0, size, size);
    ctx.fillStyle = '#0a0a0a';
    ctx.fillRect(0, 0, size, size);
    ctx.drawImage(img, sx, sy, srcW, srcH, 0, 0, size, size);

    // Crisp crosshair
    ctx.strokeStyle = '#4168e1';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(size / 2 - 14, size / 2);
    ctx.lineTo(size / 2 + 14, size / 2);
    ctx.moveTo(size / 2, size / 2 - 14);
    ctx.lineTo(size / 2, size / 2 + 14);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(size / 2, size / 2, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#4168e1';
    ctx.stroke();
  }, [draggingCorner, visualCorners, rotatedUrl]);

  // Keyboard arrow fine-tuning for accessibility & desktop precision
  useEffect(() => {
    if (!open || draggingCorner === null || !current) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const step = e.shiftKey ? 0.002 : 0.01;
      let dx = 0;
      let dy = 0;
      if (e.key === 'ArrowLeft') dx = -step;
      else if (e.key === 'ArrowRight') dx = step;
      else if (e.key === 'ArrowUp') dy = -step;
      else if (e.key === 'ArrowDown') dy = step;
      else return;
      e.preventDefault();
      updateCurrent((item) => {
        const vis = item.quad.map((pt) => toVisual(pt, item.rot)) as Quad;
        const target = vis[draggingCorner];
        const movedVis: Point2D = [clamp01(target[0] + dx), clamp01(target[1] + dy)];
        const origPt = fromVisual(movedVis, item.rot);
        const nextQuad = item.quad.map((pt, i) => (i === draggingCorner ? origPt : pt)) as Quad;
        return { ...item, quad: nextQuad, check: false };
      });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, draggingCorner, current?.id, current?.rot]);

  const moveCornerFromClientPoint = (cornerIdx: number, clientX: number, clientY: number) => {
    const box = stageRef.current?.getBoundingClientRect();
    if (!box || !box.width || !box.height || !current) return;
    const vx = clamp01((clientX - box.left) / box.width);
    const vy = clamp01((clientY - box.top) / box.height);
    const origPt = fromVisual([vx, vy], current.rot);
    updateCurrent((item) => {
      const nextQuad = item.quad.map((pt, i) => (i === cornerIdx ? origPt : pt)) as Quad;
      return { ...item, quad: nextQuad, check: false };
    });
  };

  const handleCornerPointerDown = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setDraggingCorner(idx);
  };

  const handleCornerPointerMove = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingCorner !== idx) return;
    moveCornerFromClientPoint(idx, e.clientX, e.clientY);
  };

  const handleCornerPointerUp = (idx: number, e: React.PointerEvent<HTMLButtonElement>) => {
    if (draggingCorner === idx) {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      setDraggingCorner(null);
    }
  };

  const handleAutoDetect = async () => {
    if (!current || detecting) return;
    if (current.detectedQuad) {
      updateCurrent((it) => ({ ...it, quad: it.detectedQuad! }));
      return;
    }
    setDetecting(true);
    try {
      const q = await callScanWorker<Quad | null>('detect', { blob: current.origBlob });
      if (q) {
        updateCurrent((it) => ({ ...it, quad: q, detectedQuad: q }));
      }
    } finally {
      setDetecting(false);
    }
  };

  const handleRemoveCurrent = () => {
    if (drafts.length <= 1) {
      onCancel();
      return;
    }
    setDrafts((prev) => prev.filter((_, i) => i !== safeIdx));
    setActiveIdx((idx) => Math.max(0, Math.min(idx, drafts.length - 2)));
  };

  if (!open || !current) return null;

  const polyPoints = visualCorners.map(([x, y]) => `${x * 100},${y * 100}`).join(' ');
  const maskPath = `M0,0 H100 V100 H0 Z M${visualCorners
    .map(([x, y]) => `${x * 100},${y * 100}`)
    .join(' L')} Z`;

  // Place zoom loupe on the side opposite the dragged corner so user's finger never covers it
  const draggedX = draggingCorner !== null ? visualCorners[draggingCorner][0] : 0;
  const loupeRight = draggedX < 0.5;

  return (
    <div
      className="fixed inset-0 z-[60] flex flex-col bg-neutral-950 text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Căn chỉnh khung cắt tài liệu trước khi lưu"
    >
      {/* Top Bar */}
      <div className="flex items-center justify-between gap-2 border-b border-white/15 bg-neutral-950 px-3 py-2.5 safe-top sm:px-5 sm:py-3">
        <button
          type="button"
          onClick={onCancel}
          disabled={saving}
          className="inline-flex min-h-11 shrink-0 cursor-pointer items-center gap-1.5 rounded-md px-2.5 text-sm font-medium text-white/85 hover:bg-white/10 disabled:opacity-40"
        >
          <X className="h-4 w-4 shrink-0" />
          <span>{mode === 'camera' ? 'Chụp lại' : 'Hủy'}</span>
        </button>

        <div className="min-w-0 flex-1 text-center">
          <p className="truncate text-sm font-semibold text-white">
            Căn chỉnh khung cắt
            {drafts.length > 1 ? ` (${safeIdx + 1}/${drafts.length})` : ''}
          </p>
          <p className="truncate text-[11px] text-white/65">
            Kéo 4 chấm tròn vào 4 góc tờ giấy rồi bấm Lưu
          </p>
        </div>

        <button
          type="button"
          onClick={() => updateCurrent((it) => ({ ...it, rot: (it.rot + 1) % 4 }))}
          disabled={saving}
          aria-label="Xoay 90 độ"
          title="Xoay 90 độ"
          className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md text-white/90 hover:bg-white/10 disabled:opacity-40"
        >
          <RotateCw className="h-5 w-5" />
        </button>
      </div>

      {/* Main Interactive Crop Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-5 sm:p-8">
        {/* Magnifier Loupe (visible while dragging any corner) */}
        {draggingCorner !== null && (
          <div
            className={`pointer-events-none absolute top-3 z-20 overflow-hidden rounded-full border-2 border-white shadow-lg ${
              loupeRight ? 'right-3' : 'left-3'
            }`}
          >
            <canvas ref={loupeCanvasRef} width={104} height={104} className="block h-24 w-24 sm:h-28 sm:w-28" />
          </div>
        )}

        {rotatedUrl ? (
          <div
            ref={stageRef}
            className="relative inline-block max-h-full max-w-full select-none touch-none"
          >
            <img
              ref={imgRef}
              src={rotatedUrl}
              alt={current.label}
              draggable={false}
              className="block max-h-[calc(100dvh-16.5rem)] w-auto max-w-full rounded-xs object-contain sm:max-h-[calc(100dvh-15.5rem)]"
            />

            {/* Dimmed outside mask + crisp selection frame */}
            <svg
              className="pointer-events-none absolute inset-0 h-full w-full"
              viewBox="0 0 100 100"
              preserveAspectRatio="none"
            >
              <path d={maskPath} fill="rgba(0,0,0,0.48)" fillRule="evenodd" />
              <polygon
                points={polyPoints}
                fill="none"
                stroke="#4168e1"
                strokeWidth="0.7"
                vectorEffect="non-scaling-stroke"
              />
              <polygon
                points={polyPoints}
                fill="none"
                stroke="rgba(255,255,255,0.85)"
                strokeWidth="0.3"
                strokeDasharray="1.5 1.5"
                vectorEffect="non-scaling-stroke"
              />
            </svg>

            {/* 4 Corner Handles (44x44 touch hit-box around visible handle) */}
            {visualCorners.map(([vx, vy], idx) => (
              <button
                key={idx}
                type="button"
                aria-label={`Góc số ${idx + 1}`}
                onPointerDown={(e) => handleCornerPointerDown(idx, e)}
                onPointerMove={(e) => handleCornerPointerMove(idx, e)}
                onPointerUp={(e) => handleCornerPointerUp(idx, e)}
                onPointerCancel={(e) => handleCornerPointerUp(idx, e)}
                style={{ left: `${vx * 100}%`, top: `${vy * 100}%` }}
                className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 cursor-grab touch-none items-center justify-center active:cursor-grabbing"
              >
                <span
                  className={`flex h-6 w-6 items-center justify-center rounded-full border-2 border-white bg-brand text-[10px] font-bold text-white transition-transform ${
                    draggingCorner === idx ? 'scale-125 ring-4 ring-brand/40' : ''
                  }`}
                >
                  {idx + 1}
                </span>
              </button>
            ))}
          </div>
        ) : (
          <p className="text-sm text-white/70">Đang chuẩn bị ảnh...</p>
        )}
      </div>

      {/* Multi-page Filmstrip (when importing multiple photos) */}
      {drafts.length > 1 && (
        <div className="border-t border-white/15 bg-neutral-900/90 px-3 py-2">
          <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
            {drafts.map((it, idx) => {
              const active = idx === safeIdx;
              return (
                <button
                  key={it.id}
                  type="button"
                  onClick={() => setActiveIdx(idx)}
                  className={`relative h-14 w-11 shrink-0 cursor-pointer overflow-hidden rounded border-2 transition-colors ${
                    active ? 'border-brand ring-1 ring-brand' : 'border-white/20 opacity-75 hover:opacity-100'
                  }`}
                >
                  <img
                    src={it.previewUrl}
                    alt={`Trang ${idx + 1}`}
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute bottom-0.5 left-0.5 rounded bg-black/75 px-1 font-mono text-[10px] text-white tabular-nums">
                    {idx + 1}
                  </span>
                  {it.check && (
                    <span
                      title="Nên kiểm tra lại viền trang này"
                      className="absolute top-0.5 right-0.5 flex h-3.5 w-3.5 items-center justify-center rounded-full bg-warn text-white"
                    >
                      <AlertTriangle className="h-2.5 w-2.5" />
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Quick Tools + Save Actions */}
      <div className="space-y-2.5 border-t border-white/15 bg-neutral-950 px-3 py-3 safe-bottom sm:px-5">
        {/* Quick crop presets */}
        <div className="flex flex-wrap items-center justify-center gap-1.5 sm:gap-2">
          <button
            type="button"
            disabled={saving || detecting}
            onClick={() => void handleAutoDetect()}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-white/20 bg-white/5 px-3 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-40"
          >
            <Wand2 className="h-3.5 w-3.5 shrink-0" />
            {detecting ? 'Đang tìm...' : 'Tự tìm viền'}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => updateCurrent((it) => ({ ...it, quad: FULL_QUAD, check: false }))}
            className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-white/20 bg-white/5 px-3 text-xs font-medium text-white hover:bg-white/15 disabled:opacity-40"
          >
            <Maximize2 className="h-3.5 w-3.5 shrink-0" />
            Giữ toàn ảnh
          </button>
          {drafts.length > 1 && (
            <button
              type="button"
              disabled={saving}
              onClick={handleRemoveCurrent}
              className="inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-md border border-red-400/40 bg-red-500/10 px-3 text-xs font-medium text-red-200 hover:bg-red-500/20 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5 shrink-0" />
              Bỏ ảnh này
            </button>
          )}
        </div>

        {/* Primary Confirm Bar */}
        {savingText && (
          <p className="text-center text-xs text-blue-300">{savingText}</p>
        )}

        <div className="mx-auto flex max-w-xl items-center justify-center gap-2">
          {mode === 'camera' && onConfirmAndContinue ? (
            <>
              <Button
                variant="secondary"
                disabled={saving}
                onClick={() => void onConfirmAndContinue(current)}
                className="flex-1 border-white/25 bg-white/10 text-white hover:bg-white/20"
              >
                <Camera className="h-4 w-4" />
                {saving ? 'Đang lưu...' : 'Lưu & Chụp tiếp'}
              </Button>
              <Button
                variant="primary"
                disabled={saving}
                onClick={() => void onConfirmDone([current])}
                className="flex-1"
              >
                <Check className="h-4 w-4" />
                {saving ? 'Đang xử lý...' : 'Lưu & Xong'}
              </Button>
            </>
          ) : (
            <Button
              variant="primary"
              disabled={saving}
              onClick={() => void onConfirmDone(drafts)}
              className="w-full sm:w-auto sm:min-w-56"
            >
              <Check className="h-4 w-4" />
              {saving
                ? savingText || 'Đang xử lý & lưu...'
                : drafts.length > 1
                  ? `Xác nhận & Lưu (${drafts.length} trang)`
                  : 'Xác nhận & Lưu vào kho'}
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
