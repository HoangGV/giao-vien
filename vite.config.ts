import { defineConfig } from 'vite';
import react, { reactCompilerPreset } from '@vitejs/plugin-react';
import babel from '@rolldown/plugin-babel';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    babel({
      presets: [reactCompilerPreset()],
    }),
    tailwindcss(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'ndh-gv-star.webp'],
      manifest: {
        name: 'GV Star',
        short_name: 'GV Star',
        description:
          'Bộ công cụ chạy trên trình duyệt dành cho giáo viên: scan tài liệu thành PDF và chấm phiếu trắc nghiệm, tự luận.',
        lang: 'vi',
        start_url: '/',
        scope: '/',
        display: 'standalone',
        orientation: 'any',
        theme_color: '#4168e1',
        background_color: '#ffffff',
        icons: [
          {
            src: '/icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any maskable',
          },
        ],
      },
      workbox: {
        maximumFileSizeToCacheInBytes: 16 * 1024 * 1024,
        globPatterns: ['**/*.{js,css,html,svg,webp,png}'],
        globIgnores: ['**/node_modules/**/*', 'opencv/**', 'ort/**', 'tesseract/**', 'pdfjs/**', 'models/**'],
        navigateFallback: '/index.html',
        navigateFallbackDenylist: [/^\/api\//],
        runtimeCaching: [
          {
            urlPattern: ({ url }) =>
              url.hostname === 'generativelanguage.googleapis.com' ||
              url.hostname === 'api.anthropic.com',
            handler: 'NetworkOnly',
          },
          {
            urlPattern: ({ url }) =>
              url.pathname.startsWith('/opencv/') ||
              url.pathname.startsWith('/ort/') ||
              url.pathname.startsWith('/tesseract/') ||
              url.pathname.startsWith('/pdfjs/') ||
              url.pathname.startsWith('/models/') ||
              url.pathname.endsWith('.traineddata.gz') ||
              url.pathname.endsWith('.traineddata') ||
              url.pathname.endsWith('.wasm') ||
              url.pathname.endsWith('.onnx'),
            handler: 'CacheFirst',
            options: {
              cacheName: 'gv-star-offline-engines',
              expiration: {
                maxEntries: 40,
                maxAgeSeconds: 60 * 60 * 24 * 90,
              },
              cacheableResponse: {
                statuses: [0, 200],
              },
            },
          },
        ],
      },
      devOptions: {
        enabled: false,
      },
    }),
  ],
  resolve: {
    conditions: ['onnxruntime-web-use-extern-wasm'],
  },
  worker: {
    format: 'es',
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    strictPort: true,
  },
  preview: {
    host: '0.0.0.0',
    port: 3000,
  },
  optimizeDeps: {
    exclude: ['onnxruntime-web', 'onnxruntime-web/wasm', '@techstark/opencv-js'],
  },
});
