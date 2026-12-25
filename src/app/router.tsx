import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { AppShell } from '../components/layout/AppShell';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

const HomePage = lazy(() => import('../pages/HomePage'));
const ScanPage = lazy(() => import('../features/scan/ScanPage'));
const GradingPage = lazy(() => import('../features/grading/GradingPage'));
const WhiteboardPage = lazy(() => import('../features/whiteboard/WhiteboardPage'));
const RandomPickerPage = lazy(() => import('../features/random-picker/RandomPickerPage'));
const SettingsPage = lazy(() => import('../features/settings/SettingsPage'));
const PrivacyPolicyPage = lazy(() => import('../pages/PrivacyPolicyPage'));
const NotFoundPage = lazy(() => import('../pages/NotFoundPage'));

function RouteFallback() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-12 sm:px-6" role="status" aria-live="polite">
      <div className="h-6 w-48 animate-pulse rounded bg-surface-subtle" />
      <div className="mt-4 h-32 animate-pulse rounded-md border border-line bg-surface-subtle/60" />
    </div>
  );
}

function FullscreenFallback() {
  return (
    <div
      className="flex h-dvh w-screen items-center justify-center bg-surface text-sm text-ink-muted"
      role="status"
      aria-live="polite"
    >
      Đang mở bảng trắng…
    </div>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Routes>
        <Route
          path="/bang-trang"
          element={
            <ErrorBoundary title="Không thể hiển thị Bảng trắng">
              <Suspense fallback={<FullscreenFallback />}>
                <WhiteboardPage />
              </Suspense>
            </ErrorBoundary>
          }
        />
        <Route
          path="*"
          element={
            <AppShell>
              <ErrorBoundary title="Không thể hiển thị mục này">
                <Suspense fallback={<RouteFallback />}>
                  <Routes>
                    <Route path="/" element={<HomePage />} />
                    <Route path="/scan" element={<ScanPage />} />
                    <Route path="/cham-trac-nghiem" element={<GradingPage />} />
                    <Route path="/goi-ten" element={<RandomPickerPage />} />
                    <Route path="/cai-dat" element={<SettingsPage />} />
                    <Route path="/chinh-sach-bao-mat" element={<PrivacyPolicyPage />} />
                    <Route path="*" element={<NotFoundPage />} />
                  </Routes>
                </Suspense>
              </ErrorBoundary>
            </AppShell>
          }
        />
      </Routes>
    </BrowserRouter>
  );
}
