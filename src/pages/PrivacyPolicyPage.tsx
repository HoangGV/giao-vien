import { Link } from 'react-router';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { SITE_CONFIG } from '../config/site';

export default function PrivacyPolicyPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6 sm:py-10">
      <div className="mb-6">
        <Link
          to="/"
          className="inline-flex min-h-10 items-center gap-1.5 text-sm font-medium text-brand-ink hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Quay lại trang chủ {SITE_CONFIG.name}
        </Link>
      </div>

      <header className="border-b border-line pb-6">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="h-6 w-6 text-brand-ink" />
          <h1 className="text-2xl font-bold tracking-tight text-ink">
            Chính sách bảo mật (Privacy Policy)
          </h1>
        </div>
        <p className="mt-2 text-sm text-ink-muted">
          Áp dụng cho ứng dụng web <strong>{SITE_CONFIG.name}</strong> ({SITE_CONFIG.url})
        </p>
      </header>

      <article className="mt-8 space-y-6 text-sm leading-relaxed text-ink-secondary">
        <section className="space-y-2">
          <h2 className="text-base font-semibold text-ink">1. Nguyên tắc xử lý dữ liệu cục bộ</h2>
          <p>
            <strong>{SITE_CONFIG.name}</strong> là bộ công cụ dành cho giáo viên (Scan tài liệu,
            Chấm phiếu trắc nghiệm &amp; tự luận) chạy hoàn toàn trên trình duyệt của người dùng và{' '}
            <strong>không có máy chủ lưu trữ trung gian</strong>. Ảnh bài làm, tài liệu scan, danh
            sách lớp và bảng điểm được xử lý trực tiếp trên thiết bị của bạn và lưu cục bộ trong
            trình duyệt (IndexedDB / localStorage).
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-ink">
            2. Quyền truy cập Tài khoản Google &amp; Google Drive
          </h2>
          <p>
            Việc đăng nhập tài khoản Google là hoàn toàn tự nguyện. Khi bạn đăng nhập để kết nối
            Google Drive, {SITE_CONFIG.name} chỉ yêu cầu thông tin hồ sơ cơ bản (tên, email, ảnh
            đại diện để hiển thị trạng thái đăng nhập) và phạm vi quyền không nhạy cảm duy nhất là{' '}
            <code className="rounded bg-surface-subtle px-1.5 py-0.5 font-mono text-xs text-ink">
              https://www.googleapis.com/auth/drive.file
            </code>
            .
          </p>
          <ul className="list-disc space-y-1.5 pl-5">
            <li>
              <strong>Chỉ truy cập tệp và thư mục do chính bạn chọn:</strong> Ứng dụng chỉ tải ảnh/PDF
              mà bạn chủ động chọn trong cửa sổ Google Picker và chỉ tải kết quả xuất ra (PDF, JPG,
              ZIP, Excel) vào đúng thư mục bạn chọn trên Google Drive.
            </li>
            <li>
              <strong>Không đọc toàn bộ Google Drive:</strong> Ứng dụng không thể xem, quét, chia sẻ
              hay xóa các tệp khác trong Google Drive của bạn.
            </li>
            <li>
              <strong>Không lưu mã truy cập lâu dài:</strong> OAuth Access Token chỉ được giữ tạm
              trong bộ nhớ RAM của phiên trình duyệt hiện tại và tự động xóa khi bạn đóng trang hoặc
              đăng xuất.
            </li>
            <li>
              <strong>Không bán hay chia sẻ dữ liệu:</strong> Dữ liệu lấy từ Google API không bao
              giờ được gửi tới máy chủ của bên thứ ba, không dùng cho quảng cáo và không dùng để
              huấn luyện mô hình AI.
            </li>
          </ul>
          <p className="text-xs text-ink-muted">
            Việc sử dụng và truyền tải dữ liệu nhận được từ Google API của {SITE_CONFIG.name} tuân
            thủ đầy đủ{' '}
            <a
              href="https://developers.google.com/terms/api-services-user-data-policy"
              target="_blank"
              rel="noreferrer"
              className="text-brand-ink underline underline-offset-2"
            >
              Google API Services User Data Policy
            </a>
            , bao gồm các yêu cầu về Limited Use.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-ink">3. Khóa API AI (tùy chọn)</h2>
          <p>
            Nếu bạn nhập khóa API Gemini hoặc Claude trong mục Cài đặt để dùng tính năng đọc đề
            hoặc chấm tự luận, khóa API chỉ lưu trên trình duyệt của bạn, gửi trực tiếp từ trình
            duyệt tới nhà cung cấp AI bạn chọn khi bạn thao tác, và không bao giờ được đưa vào tệp
            sao lưu JSON.
          </p>
        </section>

        <section className="space-y-2">
          <h2 className="text-base font-semibold text-ink">
            4. Quyền kiểm soát &amp; Thu hồi quyền truy cập
          </h2>
          <p>
            Bạn có thể xóa toàn bộ dữ liệu cục bộ bất kỳ lúc nào trong mục{' '}
            <Link to="/cai-dat" className="font-medium text-brand-ink underline underline-offset-2">
              Cài đặt
            </Link>
            , hoặc thu hồi quyền truy cập Google Drive của {SITE_CONFIG.name} bất cứ lúc nào tại{' '}
            <a
              href="https://myaccount.google.com/permissions"
              target="_blank"
              rel="noreferrer"
              className="font-medium text-brand-ink underline underline-offset-2"
            >
              myaccount.google.com/permissions
            </a>
            .
          </p>
        </section>
      </article>
    </div>
  );
}
