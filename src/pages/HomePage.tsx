import { Link } from 'react-router';
import {
  ArrowRight,
  CheckSquare,
  Presentation,
  ScanLine,
  Settings,
  Shuffle,
  ShieldCheck,
} from 'lucide-react';
import { SITE_CONFIG, TOOL_MENU_ITEMS, type MenuItemConfig } from '../config/site';

function ToolCardIcon({ icon }: { icon: MenuItemConfig['icon'] }) {
  switch (icon) {
    case 'scan':
      return <ScanLine className="h-6 w-6 text-brand-ink" />;
    case 'grading':
      return <CheckSquare className="h-6 w-6 text-brand-ink" />;
    case 'whiteboard':
      return <Presentation className="h-6 w-6 text-brand-ink" />;
    case 'random':
      return <Shuffle className="h-6 w-6 text-ink-muted" />;
    default:
      return <Settings className="h-6 w-6 text-brand-ink" />;
  }
}

export default function HomePage() {
  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 sm:py-12">
      <header className="max-w-2xl border-b border-line pb-8">
        <div className="flex items-center gap-3">
          <img
            src={SITE_CONFIG.logo}
            alt={SITE_CONFIG.name}
            width={40}
            height={40}
            className="h-10 w-10 shrink-0"
          />
          <h1 className="text-2xl font-bold tracking-tight text-ink sm:text-3xl">
            {SITE_CONFIG.name}
          </h1>
        </div>
        <p className="mt-4 text-base leading-relaxed text-ink-secondary">
          Bộ công cụ hỗ trợ giáo viên trong công việc kiểm tra đánh giá, giúp tiết kiệm thời gian, tập trung tốt hơn vào chuyên môn.
        </p>
      </header>

      <section aria-label="Các công cụ chính" className="mt-8">
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {TOOL_MENU_ITEMS.map((tool, index) => {
            const isComingSoon = tool.status === 'coming-soon';
            return (
              <Link
                key={tool.id}
                to={tool.path}
                className="group flex flex-col justify-between rounded-md border border-line bg-surface-raised p-6 transition-colors hover:border-brand/60"
              >
                <div>
                  <div className="flex items-center justify-between">
                    <div className="flex h-11 w-11 items-center justify-center rounded-md border border-line bg-surface-subtle">
                      <ToolCardIcon icon={tool.icon} />
                    </div>
                    <span className="font-mono text-xs text-ink-muted tabular-nums">
                      0{index + 1}
                    </span>
                  </div>
                  <h2 className="mt-5 text-lg font-semibold tracking-tight text-ink group-hover:text-brand-ink">
                    {tool.label}
                  </h2>
                  <p className="mt-2 text-sm leading-relaxed text-ink-muted">
                    {tool.description}
                  </p>
                </div>

                <div className="mt-6 flex items-center justify-between border-t border-line pt-4 text-sm font-medium">
                  <span className={isComingSoon ? 'text-ink-muted' : 'text-brand-ink'}>
                    {isComingSoon ? 'Đang phát triển' : 'Mở công cụ'}
                  </span>
                  <ArrowRight
                    className={`h-4 w-4 transition-transform group-hover:translate-x-0.5 ${
                      isComingSoon ? 'text-ink-muted' : 'text-brand-ink'
                    }`}
                  />
                </div>
              </Link>
            );
          })}
        </div>
      </section>

      <section className="mt-10 grid grid-cols-1 gap-4 border-t border-line pt-8 sm:grid-cols-2">
        <div className="flex items-start gap-3">
          <ShieldCheck className="mt-0.5 h-5 w-5 shrink-0 text-brand-ink" />
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Dữ liệu nằm hoàn toàn trên máy của bạn
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              Ảnh tài liệu, danh sách lớp, đề thi và bài chấm đều được lưu trong trình duyệt.
              Bạn có thể sao lưu hoặc khôi phục bất kỳ lúc nào trong mục Cài đặt.
            </p>
          </div>
        </div>
        <div className="flex items-start gap-3">
          <Settings className="mt-0.5 h-5 w-5 shrink-0 text-brand-ink" />
          <div>
            <h3 className="text-sm font-semibold text-ink">
              Thiết lập dùng chung cho toàn bộ công cụ
            </h3>
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              Quản lý danh sách lớp học và cấu hình API key AI một lần duy nhất trong{' '}
              <Link to="/cai-dat" className="font-medium text-brand-ink underline underline-offset-2">
                Cài đặt
              </Link>{' '}
              để sử dụng xuyên suốt các công cụ.
            </p>
          </div>
        </div>
      </section>

      <footer className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-6 text-xs text-ink-muted">
        <span>{SITE_CONFIG.name} - Công cụ cho giáo viên</span>
        <Link
          to="/chinh-sach-bao-mat"
          className="font-medium text-ink-secondary underline underline-offset-2 hover:text-brand-ink"
        >
          Chính sách bảo mật (Privacy Policy)
        </Link>
      </footer>
    </div>
  );
}
