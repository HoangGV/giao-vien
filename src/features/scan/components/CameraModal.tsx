import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Flashlight, RefreshCw, Sparkles, Upload, X } from 'lucide-react';
import { callScanWorker } from '../services/scanStore';
import type { Quad } from '../core/geometry';
import { Button } from '../../../components/ui/Button';

interface CameraModalProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob, hint: Quad | null) => Promise<void>;
}

export function CameraModal({ open, onClose, onCapture }: CameraModalProps) {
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

  const lastQuadRef = useRef<Quad | null>(null);
  const steadyFramesRef = useRef(0);
  const busyCaptureRef = useRef(false);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    if (!open) {
      stopStream();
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
            width: { ideal: 1920 },
            height: { ideal: 1080 },
          },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
        setCanTorch(Boolean(caps?.torch));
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

  const shootFrame = async (hint: Quad | null) => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || busyCaptureRef.current) return;
    busyCaptureRef.current = true;
    setBusyCapture(true);
    try {
      const c = document.createElement('canvas');
      c.width = video.videoWidth;
      c.height = video.videoHeight;
      const ctx = c.getContext('2d')!;
      ctx.drawImage(video, 0, 0);
      const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', 0.92));
      c.width = c.height = 0;
      if (blob) {
        await onCapture(blob, hint);
        setCapturedCount((n) => n + 1);
        steadyFramesRef.current = 0;
        setStatusHint('Đã chụp! Đưa trang tiếp theo vào khung hoặc bấm Xong.');
      }
    } finally {
      busyCaptureRef.current = false;
      setBusyCapture(false);
    }
  };

  // Live corner detection loop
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

      // Map video coordinates inside object-cover / object-contain box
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
      if (!active || running || busyCaptureRef.current) return;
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
        const res = await callScanWorker<{ quad: Quad; score: number } | null>('live', {
          data,
          w,
          h,
        });

        if (!active) return;
        if (res?.quad) {
          const prev = lastQuadRef.current;
          const moved = prev
            ? Math.max(
                ...res.quad.map((p, i) => Math.hypot(p[0] - prev[i][0], p[1] - prev[i][1]))
              )
            : 1;
          lastQuadRef.current = res.quad;
          if (moved < 0.035) {
            steadyFramesRef.current++;
            setStatusHint(autoShoot ? 'Giữ yên tay để tự động chụp...' : 'Đã nhận diện khung trang.');
          } else {
            steadyFramesRef.current = 0;
            setStatusHint('Đã thấy tài liệu, giữ yên máy...');
          }
          drawOverlay(res.quad, Math.min(1, steadyFramesRef.current / 3));
          if (autoShoot && steadyFramesRef.current >= 3) {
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
    }, 420);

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

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-black text-white"
      role="dialog"
      aria-modal="true"
      aria-label="Chụp tài liệu bằng camera"
    >
      {/* Top bar */}
      <div className="flex items-center justify-between border-b border-white/15 px-4 py-3 safe-top">
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md hover:bg-white/10"
          aria-label="Đóng camera"
        >
          <X className="h-5 w-5" />
        </button>

        <p className="truncate px-2 text-center text-sm font-medium">{statusHint}</p>

        <div className="flex items-center gap-1">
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
              <Button
                variant="primary"
                onClick={() => nativeInputRef.current?.click()}
              >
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
            await onCapture(f, null);
            setCapturedCount((n) => n + 1);
          }
        }}
      />

      {/* Bottom shutter bar */}
      <div className="flex items-center justify-between border-t border-white/15 px-5 py-4 safe-bottom">
        <button
          type="button"
          onClick={() => setAutoShoot((v) => !v)}
          className={`flex min-h-11 cursor-pointer items-center gap-1.5 rounded-md border px-3 text-xs font-medium ${
            autoShoot
              ? 'border-brand bg-brand/30 text-white'
              : 'border-white/25 text-white/75 hover:bg-white/10'
          }`}
        >
          <Sparkles className="h-4 w-4" />
          Tự chụp: {autoShoot ? 'Bật' : 'Tắt'}
        </button>

        <button
          type="button"
          disabled={Boolean(cameraError) || busyCapture}
          onClick={() => void shootFrame(lastQuadRef.current)}
          aria-label="Chụp trang"
          className="flex h-16 w-16 cursor-pointer items-center justify-center rounded-full border-4 border-white bg-brand text-white transition-transform active:scale-95 disabled:opacity-40"
        >
          <Camera className="h-6 w-6" />
        </button>

        <Button
          variant={capturedCount > 0 ? 'primary' : 'secondary'}
          onClick={onClose}
          className={
            capturedCount > 0
              ? ''
              : 'border-white/25 bg-transparent text-white hover:bg-white/10'
          }
        >
          <Check className="h-4 w-4" />
          Xong ({capturedCount})
        </Button>
      </div>
    </div>
  );
}
