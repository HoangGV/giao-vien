import { Link } from 'react-router';
import { ArrowLeft, Shuffle } from 'lucide-react';
import { Button } from '../../components/ui/Button';

export default function RandomPickerPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-12 sm:px-6">
      <div className="rounded-md border border-line bg-surface-raised p-8">
        <div className="flex h-12 w-12 items-center justify-center rounded-md border border-line bg-surface-subtle text-ink-muted">
          <Shuffle className="h-6 w-6" />
        </div>
        <p className="mt-5 text-xs font-semibold tracking-wider text-ink-muted uppercase">
          Trạng thái công cụ
        </p>
        <h1 className="mt-1 text-2xl font-bold tracking-tight text-ink">
          Gọi tên ngẫu nhiên — Đang phát triển
        </h1>
        <p className="mt-3 max-w-xl text-sm leading-relaxed text-ink-secondary">
          Tính năng này đang được hoàn thiện để dùng trực tiếp danh sách lớp đã lưu trong mục
          Cài đặt. Khi sẵn sàng, thầy cô có thể gọi tên ngẫu nhiên không lặp lại, lưu lịch sử
          gọi tên và chia nhóm nhanh trên lớp.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Link to="/">
            <Button variant="primary">
              <ArrowLeft className="h-4 w-4" />
              Về trang chủ
            </Button>
          </Link>
          <Link to="/cai-dat">
            <Button variant="secondary">Chuẩn bị danh sách lớp</Button>
          </Link>
        </div>
      </div>
    </div>
  );
}
