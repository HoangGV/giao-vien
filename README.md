# GV Star

Bộ công cụ web tĩnh (PWA) chạy hoàn toàn trên trình duyệt dành cho giáo viên Việt Nam, không cần máy chủ backend và giữ toàn bộ dữ liệu học sinh ngay trên thiết bị.

## Công cụ tích hợp

1. **Scan tài liệu (`/scan`)**: Chụp hoặc chọn ảnh tài liệu, tự động phát hiện 4 góc (ONNX DocAligner), nắn phẳng phối cảnh, áp bộ lọc màu/trắng đen/tài liệu, xoay, đánh dấu/chữ ký, nhận diện chữ OCR (Tesseract.js), xuất PDF tìm kiếm được, ZIP hoặc ảnh JPG.
2. **Chấm phiếu trắc nghiệm & tự luận (`/cham-trac-nghiem`)**: Quản lý đề & đáp án (nhập tay, quét phiếu gốc OMR, hoặc đọc từ PDF/Word/ảnh bằng AI), in phiếu chuẩn A4 (trống hoặc in sẵn tên & SBD cả lớp), quét phiếu OMR bằng OpenCV.js (Web Worker), chấm phần tự luận bằng AI (Google Gemini / Anthropic Claude), xuất bảng điểm PDF, Excel (`.xlsx`) và PDF chi tiết từng học sinh.
3. **Gọi tên ngẫu nhiên (`/goi-ten`)**: Đang phát triển.
4. **Cài đặt dùng chung (`/cai-dat`)**: Cấu hình khóa API AI (chỉ lưu `localStorage`, không sao lưu trong JSON), quản lý danh sách lớp dùng chung (nhập tay, dán, nhập từ Excel/CSV/Word, tải tệp mẫu), giao diện Sáng/Tối, sao lưu & khôi phục JSON, cài đặt ứng dụng PWA ngoại tuyến.

## Phát triển cục bộ

Yêu cầu: Node.js 22+.

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:3000`.

## Đóng gói & Triển khai (Cloudflare Workers Static Assets)

Trước khi triển khai lên tên miền thật, hãy thay `https://YOUR-DOMAIN` bằng tên miền của bạn trong:
- `index.html` (các thẻ OpenGraph, Twitter và JSON-LD)
- `src/config/site.ts` (`SITE_URL`)

Kiểm tra TypeScript và đóng gói:

```bash
npm run lint
npm run build
```

Triển khai lên Cloudflare Workers (cấu hình sẵn trong `wrangler.jsonc`):

```bash
npx wrangler login
npm run deploy
```

## Bản quyền & Ghi nhận

- Thuật toán lõi công cụ Scan tài liệu được chuyển đổi từ mã nguồn của **Hoàng Lê**.
- Thuật toán lõi công cụ Chấm bài OMR & Tự luận được chuyển đổi từ mã nguồn của **Minh Sơn**.
- Xem danh sách đầy đủ các thư viện mã nguồn mở trong mục **Cài đặt → Giấy phép mã nguồn mở**.
