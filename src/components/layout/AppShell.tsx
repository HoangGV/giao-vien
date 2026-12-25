import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  CheckSquare,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Presentation,
  ScanLine,
  Settings,
  Shuffle,
  Sun,
} from 'lucide-react';
import {
  MENU_ITEMS,
  SETTINGS_MENU_ITEM,
  SITE_CONFIG,
  TOOL_MENU_ITEMS,
  type MenuItemConfig,
} from '../../config/site';
import { useTheme } from '../../hooks/useTheme';
import {
  GoogleDriveLogo,
  GoogleSignInButton,
  useGoogleAuth,
} from '../../hooks/useGoogleAuth';
import { useToast } from '../../hooks/useToast';

const SIDEBAR_STORAGE_KEY = 'gv-star:sidebar-collapsed';

function MenuIcon({ icon, className = 'h-5 w-5' }: { icon: MenuItemConfig['icon']; className?: string }) {
  switch (icon) {
    case 'scan':
      return <ScanLine className={className} />;
    case 'grading':
      return <CheckSquare className={className} />;
    case 'whiteboard':
      return <Presentation className={className} />;
    case 'random':
      return <Shuffle className={className} />;
    case 'settings':
      return <Settings className={className} />;
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const { user, isDriveConnected, isSigningIn, signIn, signOut } = useGoogleAuth();
  const { showToast } = useToast();
  const location = useLocation();
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onPointerDown = (e: MouseEvent) => {
      if (accountMenuRef.current && !accountMenuRef.current.contains(e.target as Node)) {
        setAccountMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [accountMenuOpen]);

  const handleHeaderSignIn = async () => {
    const token = await signIn();
    if (token) {
      setAccountMenuOpen(false);
      showToast('Đã kết nối tài khoản Google & Google Drive.', 'success');
    }
  };

  const handleHeaderSignOut = async () => {
    await signOut();
    setAccountMenuOpen(false);
    showToast('Đã đăng xuất tài khoản Google.', 'info');
  };

  const toggleSidebar = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(SIDEBAR_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // ignore
      }
      return next;
    });
  };

  const activeItem = MENU_ITEMS.find((item) =>
    location.pathname === item.path || location.pathname.startsWith(`${item.path}/`)
  );

  const pageTitle = activeItem ? activeItem.label : 'Trang chủ';

  return (
    <div className="flex min-h-dvh w-full overflow-x-clip bg-surface text-ink">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Điều hướng chính"
        className={`sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-line bg-surface-subtle transition-[width] duration-150 md:flex ${
          collapsed ? 'w-[72px]' : 'w-64'
        }`}
      >
        {/* Top: Logo + Brand */}
        <div
          className={`flex h-16 shrink-0 items-center border-b border-line ${
            collapsed ? 'justify-center px-2' : 'justify-between px-4'
          }`}
        >
          <Link
            to="/"
            className="flex min-h-11 items-center gap-2.5 rounded-md px-1.5 text-ink hover:opacity-90"
            title={SITE_CONFIG.name}
          >
            <img
              src={SITE_CONFIG.logo}
              alt={SITE_CONFIG.name}
              width={28}
              height={28}
              className="h-7 w-7 shrink-0"
            />
            {!collapsed && (
              <span className="text-base font-bold tracking-tight text-ink">
                {SITE_CONFIG.name}
              </span>
            )}
          </Link>
          {!collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Thu gọn thanh bên"
              title="Thu gọn thanh bên"
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Middle: 3 Tools */}
        <nav className="flex flex-1 flex-col gap-1 overflow-y-auto px-2.5 py-4" aria-label="Danh sách công cụ">
          {!collapsed && (
            <p className="mb-1 px-2.5 text-[11px] font-semibold tracking-wider text-ink-muted uppercase">
              Công cụ
            </p>
          )}
          {TOOL_MENU_ITEMS.map((item) => (
            <NavLink
              key={item.id}
              to={item.path}
              title={collapsed ? item.label : undefined}
              className={({ isActive }) =>
                `flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors ${
                  collapsed ? 'justify-center px-0' : ''
                } ${
                  isActive
                    ? 'border border-brand/25 bg-brand-soft text-brand-ink'
                    : 'border border-transparent text-ink-secondary hover:bg-surface hover:text-ink'
                }`
              }
            >
              <MenuIcon icon={item.icon} className="h-5 w-5 shrink-0" />
              {!collapsed && <span className="truncate">{item.label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Bottom: Pinned Settings + Expand button when collapsed */}
        <div className="shrink-0 border-t border-line p-2.5">
          {collapsed && (
            <button
              type="button"
              onClick={toggleSidebar}
              aria-label="Mở rộng thanh bên"
              title="Mở rộng thanh bên"
              className="mb-1 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-md text-ink-muted hover:bg-surface hover:text-ink"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          )}
          <NavLink
            to={SETTINGS_MENU_ITEM.path}
            title={collapsed ? SETTINGS_MENU_ITEM.label : undefined}
            className={({ isActive }) =>
              `flex min-h-11 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors ${
                collapsed ? 'justify-center px-0' : ''
              } ${
                isActive
                  ? 'border border-brand/25 bg-brand-soft text-brand-ink'
                  : 'border border-transparent text-ink-secondary hover:bg-surface hover:text-ink'
              }`
            }
          >
            <MenuIcon icon={SETTINGS_MENU_ITEM.icon} className="h-5 w-5 shrink-0" />
            {!collapsed && <span className="truncate">{SETTINGS_MENU_ITEM.label}</span>}
          </NavLink>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Header (Mobile & Desktop) */}
        <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center justify-between border-b border-line bg-surface/95 px-4 backdrop-blur-xs safe-top md:h-16 md:px-6">
          {/* Mobile Brand */}
          <div className="flex items-center gap-2.5 md:hidden">
            <Link to="/" className="flex min-h-11 items-center gap-2.5">
              <img
                src={SITE_CONFIG.logo}
                alt={SITE_CONFIG.name}
                width={26}
                height={26}
                className="h-6.5 w-6.5 shrink-0"
              />
              <span className="text-base font-bold tracking-tight text-ink">
                {SITE_CONFIG.name}
              </span>
            </Link>
          </div>

          {/* Desktop Breadcrumb / Title */}
          <div className="hidden items-center gap-2 md:flex">
            <Link
              to="/"
              className="text-sm font-medium text-ink-muted hover:text-ink"
            >
              {SITE_CONFIG.name}
            </Link>
            {activeItem && (
              <>
                <span className="text-line-strong" aria-hidden="true">/</span>
                <span className="text-sm font-semibold text-ink">{pageTitle}</span>
              </>
            )}
          </div>

          {/* Right controls: Google Account + Light / Dark toggle */}
          <div className="flex items-center gap-2">
            {!user ? (
              <GoogleSignInButton
                compact
                loading={isSigningIn}
                label="Google"
                onClick={() => void handleHeaderSignIn()}
                className="min-h-10 px-2.5 sm:px-3"
              />
            ) : (
              <div ref={accountMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen((v) => !v)}
                  aria-expanded={accountMenuOpen}
                  aria-label="Tài khoản Google"
                  className="flex min-h-10 max-w-[180px] cursor-pointer items-center gap-2 rounded-md border border-line bg-surface px-2 py-1 text-left text-sm hover:bg-surface-subtle sm:max-w-[230px] sm:px-2.5"
                >
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Google'}
                      referrerPolicy="no-referrer"
                      className="h-6 w-6 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-semibold text-brand-ink">
                      {(user.displayName || user.email || 'G').slice(0, 1).toUpperCase()}
                    </span>
                  )}
                  <span className="hidden truncate text-xs font-medium text-ink sm:inline">
                    {user.displayName || user.email}
                  </span>
                  <span
                    title={isDriveConnected ? 'Google Drive đã kết nối' : 'Cần kết nối lại Google Drive'}
                    className={`h-2 w-2 shrink-0 rounded-full ${
                      isDriveConnected ? 'bg-ok' : 'bg-warn'
                    }`}
                  />
                </button>

                {accountMenuOpen && (
                  <div className="absolute right-0 z-50 mt-1.5 w-72 max-w-[calc(100vw-2rem)] rounded-md border border-line bg-surface-raised p-3 shadow-sm">
                    <div className="border-b border-line pb-2.5">
                      <p className="truncate text-sm font-semibold text-ink">
                        {user.displayName || 'Tài khoản Google'}
                      </p>
                      <p className="truncate text-xs text-ink-muted">{user.email}</p>
                      <p className="mt-1.5 flex items-center gap-1.5 text-xs">
                        <GoogleDriveLogo className="h-3.5 w-3.5 shrink-0" />
                        <span className={isDriveConnected ? 'text-ok font-medium' : 'text-warn font-medium'}>
                          {isDriveConnected
                            ? 'Google Drive đã sẵn sàng'
                            : 'Cần cấp lại quyền Drive cho phiên này'}
                        </span>
                      </p>
                    </div>

                    <div className="mt-2.5 flex flex-col gap-1.5">
                      {!isDriveConnected && (
                        <GoogleSignInButton
                          compact
                          loading={isSigningIn}
                          label="Kết nối lại Google Drive"
                          onClick={() => void handleHeaderSignIn()}
                          className="w-full"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => void handleHeaderSignOut()}
                        className="flex min-h-10 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-danger"
                      >
                        <LogOut className="h-4 w-4 shrink-0" />
                        Đăng xuất Google
                      </button>
                    </div>
                  </div>
                )}
              </div>
            )}

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              title={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="flex min-h-10 min-w-10 cursor-pointer items-center justify-center gap-2 rounded-md border border-line px-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink sm:min-h-11 sm:min-w-11 sm:px-3"
            >
              {theme === 'dark' ? (
                <>
                  <Sun className="h-4 w-4" />
                  <span className="hidden sm:inline">Sáng</span>
                </>
              ) : (
                <>
                  <Moon className="h-4 w-4" />
                  <span className="hidden sm:inline">Tối</span>
                </>
              )}
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="min-w-0 flex-1 pb-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:pb-8">
          {children}
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Điều hướng di động"
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-line bg-surface safe-bottom md:hidden"
      >
        {MENU_ITEMS.map((item) => (
          <NavLink
            key={item.id}
            to={item.path}
            className={({ isActive }) =>
              `flex min-h-14 min-w-0 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors ${
                isActive ? 'text-brand-ink' : 'text-ink-muted hover:text-ink'
              }`
            }
          >
            {({ isActive }) => (
              <>
                <MenuIcon
                  icon={item.icon}
                  className={`h-5 w-5 shrink-0 ${isActive ? 'stroke-[2.25]' : 'stroke-[1.75]'}`}
                />
                <span className="max-w-full truncate">{item.shortLabel}</span>
              </>
            )}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

export { Menu };
