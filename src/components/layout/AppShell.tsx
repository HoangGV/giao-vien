import { useState, type ReactNode } from 'react';
import { Link, NavLink, useLocation } from 'react-router';
import {
  CheckSquare,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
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

const SIDEBAR_STORAGE_KEY = 'gv-star:sidebar-collapsed';

function MenuIcon({ icon, className = 'h-5 w-5' }: { icon: MenuItemConfig['icon']; className?: string }) {
  switch (icon) {
    case 'scan':
      return <ScanLine className={className} />;
    case 'grading':
      return <CheckSquare className={className} />;
    case 'random':
      return <Shuffle className={className} />;
    case 'settings':
      return <Settings className={className} />;
  }
}

export function AppShell({ children }: { children: ReactNode }) {
  const { theme, toggleTheme } = useTheme();
  const location = useLocation();
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });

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

          {/* Right controls: Light / Dark toggle */}
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              title={theme === 'dark' ? 'Chuyển sang giao diện sáng' : 'Chuyển sang giao diện tối'}
              className="flex min-h-11 min-w-11 cursor-pointer items-center justify-center gap-2 rounded-md border border-line px-3 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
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
        className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-4 border-t border-line bg-surface safe-bottom md:hidden"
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
