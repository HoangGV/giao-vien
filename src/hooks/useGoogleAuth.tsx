import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { User } from 'firebase/auth';
import {
  clearGoogleAccessToken,
  getGoogleAccessToken,
  initGoogleAuth,
  mapGoogleAuthError,
  signInWithGoogleDrive,
  signOutGoogle,
} from '../lib/google/driveAuth';
import { DriveAuthError, type PickedDriveFolder } from '../lib/google/driveApi';
import { Modal } from '../components/ui/Modal';
import { Button } from '../components/ui/Button';

interface GoogleAuthContextValue {
  user: User | null;
  accessToken: string | null;
  isDriveConnected: boolean;
  isCheckingAuth: boolean;
  isSigningIn: boolean;
  authError: string | null;
  lastDriveFolder: PickedDriveFolder | null;
  setLastDriveFolder: (folder: PickedDriveFolder | null) => void;
  signIn: () => Promise<string | null>;
  signOut: () => Promise<void>;
  handleDriveError: (err: unknown) => string;
  openConnectModal: (options?: { reason?: string; onConnected?: (token: string) => void }) => void;
}

const GoogleAuthContext = createContext<GoogleAuthContextValue | null>(null);

export function GoogleLogo({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
      />
      <path
        fill="#34A853"
        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
      />
      <path
        fill="#EA4335"
        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
      />
    </svg>
  );
}

export function GoogleDriveLogo({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 87.3 78" aria-hidden="true">
      <path
        fill="#0066DA"
        d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3L27.5 53H0c0 1.55.4 3.1 1.2 4.5z"
      />
      <path
        fill="#00AC47"
        d="M43.65 25L29.9 1.2c-1.35.8-2.5 1.9-3.3 3.3L1.2 48.5A9.06 9.06 0 0 0 0 53h27.5z"
      />
      <path
        fill="#EA4335"
        d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H59.8l5.85 11.5z"
      />
      <path
        fill="#00832D"
        d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.9 0H34.4c-1.6 0-3.15.45-4.5 1.2z"
      />
      <path
        fill="#2684FC"
        d="M59.8 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.5 1.2h50.8c1.6 0 3.15-.45 4.5-1.2z"
      />
      <path
        fill="#FFBA00"
        d="M73.4 26.5l-12.7-22c-.8-1.4-1.95-2.5-3.3-3.3L43.65 25 59.8 53h27.45c0-1.55-.4-3.1-1.2-4.5z"
      />
    </svg>
  );
}

interface GoogleSignInButtonProps {
  onClick: () => void;
  loading?: boolean;
  label?: string;
  compact?: boolean;
  className?: string;
}

export function GoogleSignInButton({
  onClick,
  loading = false,
  label = 'Đăng nhập bằng Google',
  compact = false,
  className = '',
}: GoogleSignInButtonProps) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={loading}
      className={`inline-flex cursor-pointer items-center justify-center gap-2.5 rounded-md border border-[#747775]/45 bg-white font-medium text-[#1f1f1f] transition-colors hover:bg-[#f8f9fa] active:bg-[#f1f3f4] disabled:cursor-not-allowed disabled:opacity-60 dark:border-[#8e918f]/50 dark:bg-[#131314] dark:text-[#e3e3e3] dark:hover:bg-[#1f2022] ${
        compact ? 'min-h-10 px-3 text-xs sm:text-sm' : 'min-h-11 px-4 text-sm'
      } ${className}`}
    >
      <GoogleLogo className={compact ? 'h-4 w-4 shrink-0' : 'h-4.5 w-4.5 shrink-0'} />
      <span className="truncate">{loading ? 'Đang đăng nhập...' : label}</span>
    </button>
  );
}

export function GoogleAuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(() => getGoogleAccessToken());
  const [isCheckingAuth, setIsCheckingAuth] = useState(true);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [lastDriveFolder, setLastDriveFolder] = useState<PickedDriveFolder | null>(null);

  const [connectOpen, setConnectOpen] = useState(false);
  const [connectReason, setConnectReason] = useState('');
  const pendingCallbackRef = useRef<((token: string) => void) | null>(null);

  useEffect(() => {
    const unsub = initGoogleAuth((nextUser) => {
      setUser(nextUser);
      if (!nextUser) {
        setAccessToken(null);
        setLastDriveFolder(null);
      }
      setIsCheckingAuth(false);
    });
    return unsub;
  }, []);

  const signIn = useCallback(async (): Promise<string | null> => {
    setIsSigningIn(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogleDrive();
      setUser(res.user);
      setAccessToken(res.accessToken);
      return res.accessToken;
    } catch (err) {
      const msg = mapGoogleAuthError(err);
      setAuthError(msg);
      return null;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(async () => {
    await signOutGoogle();
    setUser(null);
    setAccessToken(null);
    setLastDriveFolder(null);
    setAuthError(null);
  }, []);

  const openConnectModal = useCallback(
    (options?: { reason?: string; onConnected?: (token: string) => void }) => {
      setAuthError(null);
      setConnectReason(
        options?.reason ||
          'Đăng nhập tài khoản Google để chọn bài học sinh từ Google Drive và lưu kết quả trực tiếp vào thư mục "GV Star" trên Drive của bạn.'
      );
      pendingCallbackRef.current = options?.onConnected || null;
      setConnectOpen(true);
    },
    []
  );

  const handleDriveError = useCallback(
    (err: unknown): string => {
      if (err instanceof DriveAuthError) {
        clearGoogleAccessToken();
        setAccessToken(null);
        openConnectModal({
          reason:
            'Phiên truy cập Google Drive đã hết hạn (mã truy cập chỉ lưu tạm trong bộ nhớ để bảo mật). Vui lòng bấm Đăng nhập bằng Google để kết nối lại.',
        });
        return err.message;
      }
      return err instanceof Error && err.message
        ? err.message
        : 'Không thể thao tác với Google Drive lúc này.';
    },
    [openConnectModal]
  );

  const handleModalSignIn = async () => {
    const token = await signIn();
    if (token) {
      const cb = pendingCallbackRef.current;
      pendingCallbackRef.current = null;
      setConnectOpen(false);
      if (cb) cb(token);
    }
  };

  const value = useMemo<GoogleAuthContextValue>(
    () => ({
      user,
      accessToken,
      isDriveConnected: Boolean(user && accessToken),
      isCheckingAuth,
      isSigningIn,
      authError,
      lastDriveFolder,
      setLastDriveFolder,
      signIn,
      signOut,
      handleDriveError,
      openConnectModal,
    }),
    [
      user,
      accessToken,
      isCheckingAuth,
      isSigningIn,
      authError,
      lastDriveFolder,
      signIn,
      signOut,
      handleDriveError,
      openConnectModal,
    ]
  );

  return (
    <GoogleAuthContext.Provider value={value}>
      {children}

      <Modal
        open={connectOpen}
        onClose={() => {
          pendingCallbackRef.current = null;
          setConnectOpen(false);
        }}
        title={user ? 'Kết nối lại Google Drive' : 'Đăng nhập bằng Google'}
        description={
          user
            ? `Đang dùng tài khoản ${user.email || user.displayName || 'Google'}`
            : 'Kết nối Google Drive cho GV Star'
        }
        size="sm"
        footer={
          <Button
            variant="secondary"
            onClick={() => {
              pendingCallbackRef.current = null;
              setConnectOpen(false);
            }}
            disabled={isSigningIn}
          >
            Để sau
          </Button>
        }
      >
        <div className="space-y-4">
          <p className="text-sm leading-relaxed text-ink-secondary">{connectReason}</p>

          <div className="rounded-md border border-line bg-surface-subtle p-3 text-xs leading-relaxed text-ink-muted space-y-1">
            <p className="font-medium text-ink">Quyền truy cập an toàn &amp; tối thiểu:</p>
            <p>• Chỉ mở các tệp ảnh/PDF do chính bạn chọn trong cửa sổ Google Picker.</p>
            <p>• Chỉ lưu kết quả xuất ra vào thư mục riêng <strong>GV Star</strong> trên Drive của bạn.</p>
            <p>• Mã truy cập chỉ giữ tạm trong bộ nhớ phiên hiện tại, tự xóa khi đóng trang hoặc đăng xuất.</p>
          </div>

          {authError && (
            <div className="rounded-md border border-danger/40 bg-danger-soft px-3 py-2 text-xs text-danger">
              {authError}
            </div>
          )}

          <div className="flex justify-center pt-1">
            <GoogleSignInButton
              onClick={() => void handleModalSignIn()}
              loading={isSigningIn}
              label={user ? 'Cấp lại quyền Google Drive' : 'Đăng nhập bằng Google'}
              className="w-full"
            />
          </div>
        </div>
      </Modal>
    </GoogleAuthContext.Provider>
  );
}

export function useGoogleAuth(): GoogleAuthContextValue {
  const ctx = useContext(GoogleAuthContext);
  if (!ctx) {
    throw new Error('useGoogleAuth must be used inside GoogleAuthProvider');
  }
  return ctx;
}
