# GV Star - Hướng dẫn cài đặt

## Phần 1: Tạo dự án trên Firebase Console
1. Mở trình duyệt vào [console.firebase.google.com](https://console.firebase.google.com) và đăng nhập Gmail của bạn.
2. Bấm **Create a new Firebase project** (Tạo dự án Firebase mới):
- Đặt tên dự án, ví dụ: `gv-star` → bấm Continue (Tiếp tục).
- Tắt công tắc **Google Analytics** (không cần thiết) → bấm **Create project** (Tạo dự án).
- Chờ tạo xong thì bấm **Continue** (Tiếp tục).

## Phần 2: Bật đăng nhập Google & tìm mục Authorized domains
1. Nhìn sang cột menu bên trái → bấm vào mục **Build** (Xây dựng) để xổ menu xuống → bấm **Authentication** (Xác thực).
2. Nếu thấy màn hình giới thiệu, bấm nút xanh Get started (Bắt đầu).
3. Lúc này ở phía trên màn hình sẽ hiện dãy tab ngang:
`Users` | `Sign-in method` | `Templates` | `Usage` | `Settings`.
4. Bật đăng nhập Google:
- Bấm tab `Sign-in method` (Phương thức đăng nhập).
  - Bấm **Google** (hoặc bấm **Add new provider** → chọn **Google**).
  - Gạt công tắc **Enable** (Bật) sang màu xanh.
  - Ở ô **Support email for project** (Email hỗ trợ dự án), chọn Gmail của bạn.
  - Bấm **Save** (Lưu).
- Thêm tên miền (Authorized domains): bấm vào tab **Settings** (Cài đặt).
  - Bấm vào **Authorized domains** (Miền được ủy quyền).
  - Bấm nút **Add domain** (Thêm miền).
  - Gõ tên miền của bạn, ví dụ: `gv.ndh.io.vn` (chỉ gõ tên miền, không gõ `https://`)
  - Bấm Add (Thêm).

## Phần 3: Lấy mã cấu hình để gắn vào GV Star
1. Ở góc trên bên trái màn hình Firebase, bấm vào biểu tượng bánh răng ⚙️ ngay cạnh chữ **Project Overview** → chọn **Project settings** (Cài đặt dự án).
2. Kéo xuống dưới cùng mục **Your apps** (Ứng dụng của bạn) → bấm vào biểu tượng tròn hình thẻ web **</>**.
3. Nhập tên bất kỳ (vd: GV Star Web), **KHÔNG** cần tích **Firebase Hosting** → bấm **Register app** (Đăng ký ứng dụng).
4. Màn hình hiện ra đoạn mã const firebaseConfig = { ... }. Bạn copy các giá trị `projectId`, `appId`, `apiKey`, `authDomain`, `storageBucket`, `messagingSenderId` thay vào file `firebase-applet-config.json` ở thư mục gốc của mã nguồn GV Star.

## Phần 4: Cấu hình Google Drive API trên Google Cloud Console
> Mẹo quan trọng: Dự án Firebase bạn vừa tạo cũng chính là dự án trên Google Cloud (cùng tên, cùng ID).
1. Mở [console.cloud.google.com](https://console.cloud.google.com) bằng đúng tài khoản Gmail ở trên.
2. Chọn đúng dự án: Nhìn góc trên cùng bên trái (ngay bên phải chữ **Google Cloud**), bấm vào ô thả xuống tên dự án → chọn dự án `gv-star` (tên đã tạo ở **Phần 1**).
3. Bấm nút 3 gạch ngang ☰ ở góc trên cùng bên trái màn hình → kéo xuống bấm chọn **APIs & Services** (API và dịch vụ).
4. Bật 2 API bắt buộc, trên thanh tìm kiếm:
- Gõ chữ **Google Drive API** vào thanh tìm kiếm trên cùng → bấm vào kết quả có dòng **Marketplace / API** → bấm nút xanh **ENABLE** (BẬT).
- Tiếp tục gõ chữ **Google Picker API** vào thanh tìm kiếm trên cùng → bấm vào → bấm nút xanh **ENABLE** (BẬT).
5. Thêm tên miền vào OAuth Client ID:
- Gõ **Credentials** vào thanh tìm kiếm trên cùng → bấm vào **Credentials (APIs & Services)**.
- Nhìn xuống bảng **OAuth 2.0 Client IDs**, bấm vào dòng có tên **Web client (auto created by Google Service)** (Firebase đã tự tạo sẵn dòng này khi bạn làm Phần 2).
- Kéo xuống mục **Authorized JavaScript origins** (Nguồn gốc JavaScript được ủy quyền) → bấm + **ADD URI**:
  - Gõ `https://gv.ndh.io.vn` (tên miền của bạn) (ở đây phải có `https://` và không có dấu `/` ở cuối).
  - Nếu chạy thử trên máy tính thì bấm thêm 1 dòng http://localhost:3000.
- Kéo xuống dưới cùng bấm **SAVE** (LƯU).
6. Cấu hình màn hình xin quyền & danh sách giáo viên dùng thử:
- Gõ **Google Auth Platform** vào thanh tìm kiếm trên cùng và mở nó.
- Vào mục **Branding** (Thương hiệu): điền tên ứng dụng là **GV Star**, chọn email hỗ trợ → **Save**.
- Vào mục **Data Access** (Quyền truy cập dữ liệu): bấm **Add or remove scopes**, thêm 2 dòng này rồi bấm Update → Save:
  - `https://www.googleapis.com/auth/drive.file`
  - `https://www.googleapis.com/auth/drive.metadata.readonly`
- Vào mục **Audience** (Đối tượng):
  - Nếu đang ở trạng thái **Testing**: kéo xuống mục **Test users** → bấm **+ Add users** → nhập Gmail của bạn (và các thầy cô dùng thử, tối đa 100 người) → **Save**.
  - Khi nào muốn mọi giáo viên tự đăng nhập không cần thêm email trước thì bấm **Publish app** để chuyển sang **Production** (Google sẽ yêu cầu xác minh tên ứng dụng & trang chính sách bảo mật, hoàn toàn miễn phí).










