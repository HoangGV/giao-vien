/// <reference lib="webworker" />

import { scanSheet, type CvInstance, type OmrThresholds } from '../core/omr';

let cvPromise: Promise<CvInstance> | null = null;

async function ensureCv(): Promise<CvInstance> {
  if (cvPromise) return cvPromise;
  cvPromise = (async () => {
    const url = new URL('/opencv/opencv.js', self.location.origin).href;
    const res = await fetch(url);
    if (!res.ok) {
      throw new Error(`Không tải được OpenCV (${res.status}).`);
    }
    const code = await res.text();
    // Execute OpenCV UMD bundle in worker scope without bloating Vite JS bundle
    const loader = new Function(
      'self',
      `var module = undefined; var exports = undefined;\n${code}\nreturn self.cv;`
    ) as (scope: typeof self) => unknown;
    const raw = loader(self);
    // OpenCV.js 5.x returns a Promise (or factory/thenable) that resolves to the ready cv object
    const cv =
      raw && typeof (raw as Promise<CvInstance>).then === 'function'
        ? await (raw as Promise<CvInstance>)
        : raw;

    if (!cv || typeof (cv as CvInstance).Mat !== 'function') {
      // Fallback for older runtime initialization hooks
      await new Promise<void>((resolve) => {
        if ((cv as CvInstance)?.Mat) {
          resolve();
          return;
        }
        if (cv && typeof cv === 'object') {
          (cv as CvInstance).onRuntimeInitialized = () => resolve();
        } else {
          resolve();
        }
      });
    }
    return cv as CvInstance;
  })().catch((err) => {
    cvPromise = null;
    throw err;
  });
  return cvPromise;
}

interface WorkerRequest {
  id: number;
  type: 'init' | 'scan';
  image?: { width: number; height: number; buffer: ArrayBuffer };
  th?: Partial<OmrThresholds>;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const { id, type, image, th } = event.data;
  try {
    const cv = await ensureCv();
    if (type === 'init') {
      self.postMessage({ id, ok: true });
      return;
    }
    if (type === 'scan' && image) {
      const result = scanSheet(
        cv,
        {
          width: image.width,
          height: image.height,
          data: new Uint8ClampedArray(image.buffer),
        },
        th
      );
      if (result.warped) {
        const buffer = result.warped.data.buffer;
        self.postMessage(
          {
            id,
            ok: true,
            result: {
              ...result,
              warped: {
                width: result.warped.width,
                height: result.warped.height,
                buffer,
              },
            },
          },
          [buffer]
        );
      } else {
        self.postMessage({ id, ok: true, result });
      }
      return;
    }
    throw new Error('Yêu cầu OMR không hợp lệ.');
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Lỗi xử lý ảnh OMR.';
    self.postMessage({ id, ok: false, error: message });
  }
};
