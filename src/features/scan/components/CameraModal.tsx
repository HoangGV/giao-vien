import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Flashlight, RefreshCw, Sparkles, Upload, X } from 'lucide-react';
import {
  callScanWorker,
  prepareSinglePhotoForCrop,
  type PreparedCropItem,
} from '../services/scanStore';
import type { Quad } from '../core/geometry';
import { Button } from '../../../components/ui/Button';
import { PreScanCropModal } from './PreScanCropModal';

interface ImageCaptureLike {
  takePhoto: () => Promise<Blob>;
}

interface WindowWithImageCapture extends Window {
  ImageCapture?: new (track: MediaStreamTrack) => ImageCaptureLike;
}

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onConfirmCropped: (item: PreparedCropItem) => Promise<void>;
}

export function CameraModal({ open, onClose, onConfirmCropped }: CameraModalProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const overlayRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const nativeInputRef = useRef<HTMLInputElement>(null);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [autoShoot, setAutoShoot] = useState(true);
  const [torchOn, setTorchOn] = useState(false);
  const [canTorch, setCanTorch] = useState(false);
  const [capturedCount, setCapturedCount] = useState(0);
  const [busyCapture, setBusyCapture] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [statusHint, setStatusHint] = useState('Đặt tài liệu vào khung hình...');

  // Pre-scan crop review state (shown immediately after each shot, BEFORE saving)
  const [reviewItem, setReviewItem] = useState<PreparedCropItem | null>(null);
  const [savingCrop, setSavingCrop] = useState(false);

  const lastQuadRef = useRef<Quad | null>(null);
  const steadyFramesRef = useRef(0);
  const busyCaptureRef = useRef(false);
  const reviewOpenRef = useRef(false);

  useEffect(() => {
    reviewOpenRef.current = Boolean(reviewItem);
  }, [reviewItem]);

  const clearReviewItem = () => {
    setReviewItem((prev) => {
      if (prev?.previewUrl) URL.revokeObjectURL(prev.previewUrl);
      return null;
    });
  };

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      stopStream();
      clearReviewItem();
      setCapturedCount(0);
      setCameraError(null);
      return;
    }

    let cancelled = false;
    setCameraError(null);
    setTorchOn(false);
    setCanTorch(false);
    lastQuadRef.current = null;
    steadyFramesRef.current = 0;

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error('Trình duyệt không hỗ trợ mở camera trực tiếp.');
        }
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: facing },
            width: { ideal: 3840 },
            height: { ideal: 2160 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as
          | { torch?: boolean; focusMode?: string[] }
          | undefined;
        setCanTorch(Boolean(caps?.torch));

        // Request continuous autofocus when hardware/browser supports it
        if (track && caps?.focusMode?.includes('continuous')) {
          try {
            await track.applyConstraints({
              advanced: [{ focusMode: 'continuous' } as MediaTrackConstraintSet],
            });
          } catch {
            // ignore unsupported focus constraint
          }
        }

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
      } catch (e: unknown) {
        if (!cancelled) {
          setCameraError(
            e instanceof Error
              ? `Không mở được camera: ${e.message}`
              : 'Không thể truy cập camera trên thiết bị này.'
          );
        }
      }
    }

    void start();
    return () => {
      cancelled = true;
      stopStream();
    };
  }, [open, facing]);

  const openPreCropForBlob = async (blob: Blob, hint: Quad | null) => {
    setStatusHint('Đang nhận diện khung viền tờ giấy...');
    const prepared = await prepareSinglePhotoForCrop(blob, {
      hint,
      source: 'camera',
      label: `Trang chụp #${capturedCount + 1}`,
    });
    setReviewItem(prepared);
    steadyFramesRef.current = 0;
    lastQuadRef.current = null;
  };

  const shootFrame = async (hint: Quad | null) => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || busyCaptureRef.current || reviewOpenRef.current) return;
    busyCaptureRef.current = true;
    setBusyCapture(true);
    setStatusHint('Đang chụp độ phân giải cao...');
    try {
      let blob: Blob | null = null;
      let usedVideoFallback = false;

      // Prefer full-sensor hardware photo via ImageCapture.takePhoto() when available
      const track = streamRef.current?.getVideoTracks()[0];
      const ImageCaptureCtor = (window as WindowWithImageCapture).ImageCapture;
      if (track && ImageCaptureCtor && track.readyState === 'live') {
        try {
          const ic = new ImageCaptureCtor(track);
          blob = await Promise.race<Blob>([
            ic.takePhoto(),
            new Promise<never>((_, reject) =>
              window.setTimeout(() => reject(new Error('takePhoto timeout')), 3000)
            ),
          ]);
        } catch {
          blob = null;
        }
      }

      // Fallback to highest-resolution video frame snapshot
      if (!blob) {
        usedVideoFallback = true;
        const c = document.createElement('canvas');
        c.width = video.videoWidth;
        c.height = video.videoHeight;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(video, 0, 0);
        blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.95));
        c.width = c.height = 0;
      }

      if (blob) {
        // Only pass video preview hint when falling back to same-aspect video snapshot;
        // full-sensor takePhoto() runs crisp ONNX corner detection directly on the 12MP+ photo.
        await openPreCropForBlob(blob, usedVideoFallback ? hint : null);
      }
    } catch {
      setStatusHint('Không chụp được ảnh, thử lại nhé.');
    } finally {
      busyCaptureRef.current = false;
      setBusyCapture(false);
    }
  };

  // Live corner detection + focus check loop
  useEffect(() => {
    if (!open || cameraError) return;
    let active = true;
    let running = false;
    const sampleCanvas = document.createElement('canvas');
    const sampleCtx = sampleCanvas.getContext('2d', { willReadFrequently: true });

    const drawOverlay = (quad: Quad | null, steadyRatio: number) => {
      const canvas = overlayRef.current;
      const video = videoRef.current;
      if (!canvas || !video || !video.videoWidth) return;
      const rect = video.getBoundingClientRect();
      if (canvas.width !== Math.round(rect.width) || canvas.height !== Math.round(rect.height)) {
        canvas.width = Math.max(1, Math.round(rect.width));
        canvas.height = Math.max(1, Math.round(rect.height));
      }
      const ctx = canvas.getContext('2d')!;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      if (!quad) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      const scale = Math.min(canvas.width / vw, canvas.height / vh);
      const dw = vw * scale;
      const dh = vh * scale;
      const ox = (canvas.width - dw) / 2;
      const oy = (canvas.height - dh) / 2;

      ctx.beginPath();
      quad.forEach(([x, y], i) => {
        const px = ox + x * dw;
        const py = oy + y * dh;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.closePath();
      ctx.fillStyle = steadyRatio > 0.6 ? 'rgba(65, 104, 225, 0.24)' : 'rgba(65, 104, 225, 0.14)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = steadyRatio > 0.6 ? '#4ade80' : '#4168e1';
      ctx.stroke();
    };

    const timer = window.setInterval(async () => {
      if (!active || running || busyCaptureRef.current || reviewOpenRef.current) return;
      const video = videoRef.current;
      if (!video || video.readyState < 2 || !video.videoWidth || !sampleCtx) return;
      running = true;
      try {
        const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
        const w = Math.max(64, Math.round(video.videoWidth * scale));
        const h = Math.max(64, Math.round(video.videoHeight * scale));
        sampleCanvas.width = w;
        sampleCanvas.height = h;
        sampleCtx.drawImage(video, 0, 0, w, h);
        const data = sampleCtx.getImageData(0, 0, w, h).data;
        const res = await callScanWorker<{ quad: Quad; score: number; focus: number } | null>(
          'live',
          { data, w, h },
          { transfer: [data.buffer], preferPrimary: true }
        );

        if (!active || reviewOpenRef.current) return;
        if (res?.quad) {
          const prev = lastQuadRef.current;
          const moved = prev
            ? Math.max(
                ...res.quad.map((p, i) => Math.hypot(p[0] - prev[i][0], p[1] - prev[i][1]))
              )
            : 1;
          lastQuadRef.current = res.quad;
          const isSharpEnough = (res.focus ?? 100) >= 38;
          if (moved < 0.032) {
            steadyFramesRef.current++;
            if (!isSharpEnough && steadyFramesRef.current < 5) {
              setStatusHint('Đang lấy nét rõ chữ, giữ yên tay...');
            } else {
              setStatusHint(
                autoShoot ? 'Giữ yên tay để tự động chụp...' : 'Đã nhận diện khung trang.'
              );
            }
          } else {
            steadyFramesRef.current = 0;
            setStatusHint('Đã thấy tài liệu, giữ yên máy...');
          }
          drawOverlay(res.quad, Math.min(1, steadyFramesRef.current / 3));
          if (
            autoShoot &&
            ((steadyFramesRef.current >= 3 && isSharpEnough) || steadyFramesRef.current >= 6)
          ) {
            steadyFramesRef.current = 0;
            await shootFrame(res.quad);
          }
        } else {
          lastQuadRef.current = null;
          steadyFramesRef.current = 0;
          drawOverlay(null, 0);
          setStatusHint('Đưa toàn bộ trang giấy vào khung hình...');
        }
      } catch {
        // ignore transient frame errors
      } finally {
        running = false;
      }
    }, 300);

    return () => {
      active = false;
      window.clearInterval(timer);
      sampleCanvas.width = sampleCanvas.height = 0;
    };
  }, [open, cameraError, autoShoot]);

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track) return;
    const next = !torchOn;
    try {
      await track.applyConstraints({
        advanced: [{ torch: next } as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      // ignore unsupported torch
    }
  };

  const handleSaveAndContinue = async (item: PreparedCropItem) => {
    setSavingCrop(true);
    try {
      await onConfirmCropped(item);
      setCapturedCount((n) => n + 1);
      clearReviewItem();
      setStatusHint('Đã lưu! Đưa trang tiếp theo vào khung hoặc bấm Xong.');
    } finally {
      setSavingCrop(false);
    }
  };

  const handleSaveAndDone = async (items: PreparedCropItem[]) => {
    if (!items[0]) return;
    setSavingCrop(true);
    try {
      await onConfirmCropped(items[0]);
      clearReviewItem();
      onClose();
    } finally {
      setSavingCrop(false);
    }
  };

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Chụp tài liệu bằng camera"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between gap-1 border-b border-white/15 px-2 py-2.5 safe-top sm:px-4 sm:py-3">
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 min-w-11 shrink-0 cursor-pointer items-center justify-center rounded-md hover:bg-white/10"
          aria-label="Đóng camera"
        >
          <X className="h-5 w-5" />
        </button>

        <p className="min-w-0 flex-1 truncate px-1 text-center text-xs font-medium sm:px-2 sm:text-sm">
          {statusHint}
        </p>

        <div className="flex shrink-0 items-center gap-1">
          {canTorch && (
            <button
              type="button"
              onClick={() => void toggleTorch()}
              aria-label="Bật/tắt đèn flash"
              className={`flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md ${
                torchOn ? 'bg-brand text-white' : 'hover:bg-white/10'
              }`}
            >
              <Flashlight className="h-5 w-5" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setFacing((f) => (f === 'environment' ? 'user' : 'environment'))}
            aria-label="Đổi camera trước/sau"
            className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md hover:bg-white/10"
          >
            <RefreshCw className="h-5 w-5" />
          </button>
        </div>
      </div>

      {/* Camera viewport */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden bg-black">
        {cameraError ? (
          <div className="mx-auto max-w-sm rounded-md border border-white/20 bg-white/5 p-6 text-center">
            <p className="text-sm text-white/90">{cameraError}</p>
            <p className="mt-2 text-xs text-white/65">
              Bạn vẫn có thể dùng camera mặc định của máy hoặc chọn ảnh từ thư viện.
            </p>
            <div className="mt-4 flex flex-col gap-2">
              <Button variant="primary" onClick={() => nativeInputRef.current?.click()}>
                <Upload className="h-4 w-4" />
                Mở camera hệ thống / chọn ảnh
              </Button>
              <Button
                variant="secondary"
                onClick={onClose}
                className="border-white/25 bg-transparent text-white hover:bg-white/10"
              >
                Đóng
              </Button>
            </div>
          </div>
        ) : (
          <>
            <video
              ref={videoRef}
              playsInline
              muted
              className="h-full w-full object-contain"
            />
            <canvas
              ref={overlayRef}
              className="pointer-events-none absolute inset-0 h-full w-full"
            />
          </>
        )}
      </div>

      <input
        ref={nativeInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="hidden"
        onChange={async (e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) {
            setBusyCapture(true);
            try {
              await openPreCropForBlob(f, null);
            } finally {
              setBusyCapture(false);
            }
          }
        }}
      />

      {/* Bottom shutter bar */}
      <div className="grid grid-cols-3 items-center gap-2 border-t border-white/15 px-3 py-3 safe-bottom sm:px-5 sm:py-4">
        <button
          type="button"
          onClick={() => setAutoShoot((v) => !v)}
          className={`flex min-h-11 max-w-full cursor-pointer items-center justify-center justify-self-start gap-1 rounded-md border px-2.5 text-xs font-medium sm:gap-1.5 sm:px-3 ${
            autoShoot
              ? 'border-brand bg-brand/30 text-white'
              : 'border-white/25 text-white/75 hover:bg-white/10'
          }`}
        >
          <Sparkles className="h-4 w-4 shrink-0" />
          <span className="truncate">Tự chụp: {autoShoot ? 'Bật' : 'Tắt'}</span>
        </button>

        <button
          type="button"
          disabled={Boolean(cameraError) || busyCapture}
          onClick={() => void shootFrame(lastQuadRef.current)}
          aria-label="Chụp trang"
          className="flex h-15 w-15 cursor-pointer items-center justify-center justify-self-center rounded-full border-4 border-white bg-brand text-white transition-transform active:scale-95 disabled:opacity-40 sm:h-16 sm:w-16"
        >
          <Camera className="h-6 w-6" />
        </button>

        <Button
          size="sm"
          variant={capturedCount > 0 ? 'primary' : 'secondary'}
          onClick={onClose}
          className={`justify-self-end ${
            capturedCount > 0
              ? ''
              : 'border-white/25 bg-transparent text-white hover:bg-white/10'
          }`}
        >
          <Check className="h-4 w-4" />
          Xong ({capturedCount})
        </Button>
      </div>

      {/* Immediate Pre-Scan Crop Review Modal (before saving to library) */}
      <PreScanCropModal
        open={Boolean(reviewItem)}
        mode="camera"
        items={reviewItem ? [reviewItem] : []}
        saving={savingCrop}
        savingText={savingCrop ? 'Đang cắt viền, làm sạch nền và lưu trang...' : undefined}
        onCancel={() => {
          clearReviewItem();
          setStatusHint('Đặt tài liệu vào khung hình để chụp lại...');
        }}
        onConfirmAndContinue={handleSaveAndContinue}
        onConfirmDone={handleSaveAndDone}
      />
    </div>
  );
}
