import { Link } from 'react-router';
import { ArrowLeft } from 'lucide-react';
import { Button } from '../components/ui/Button';

export default function NotFoundPage() {
  return (
    <div className="mx-auto max-w-xl px-4 py-16 text-center sm:px-6">
      <p className="font-mono text-sm font-semibold text-brand-ink">404</p>
      <h1 className="mt-2 text-2xl font-bold tracking-tight text-ink">
        Không tìm thấy trang này
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">
        Đường dẫn bạn vừa mở không tồn tại hoặc đã thay đổi. Vui lòng quay về trang chủ GV Star.
      </p>
      <div className="mt-6 flex justify-center">
        <Link to="/">
          <Button variant="primary">
            <ArrowLeft className="h-4 w-4" />
            Về trang chủ
          </Button>
        </Link>
      </div>
    </div>
  );
}
