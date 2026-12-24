import type { ReactNode } from 'react';
import { ThemeProvider } from '../hooks/useTheme';
import { ToastProvider } from '../hooks/useToast';
import { PwaProvider } from '../components/pwa/PwaProvider';
import { ErrorBoundary } from '../components/ui/ErrorBoundary';

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ErrorBoundary title="Ứng dụng gặp sự cố">
      <ThemeProvider>
        <ToastProvider>
          <PwaProvider>{children}</PwaProvider>
        </ToastProvider>
      </ThemeProvider>
    </ErrorBoundary>
  );
}
