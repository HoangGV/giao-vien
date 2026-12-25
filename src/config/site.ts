export interface MenuItemConfig {
  id: string;
  label: string;
  shortLabel: string;
  description: string;
  path: string;
  icon: 'scan' | 'grading' | 'whiteboard' | 'random' | 'settings';
  group: 'tools' | 'system';
  status?: 'active' | 'coming-soon';
}

export interface LicenseNotice {
  name: string;
  license: string;
  note: string;
}

export const SITE_CONFIG = {
  name: 'GV Star',
  version: '1.0.0',
  description:
    'Bộ công cụ chạy trực tiếp trên trình duyệt dành cho giáo viên: scan tài liệu thành PDF sắc nét, chấm phiếu trắc nghiệm và bảng trắng giảng dạy.',
  url: 'https://gv.ndh.io.vn',
  ogImage: '/ndh-gv-star.webp',
  logo: '/icon.svg',
  storagePrefix: 'gv-star',
} as const;

export const MENU_ITEMS: MenuItemConfig[] = [
  {
    id: 'scan',
    label: 'Scan tài liệu',
    shortLabel: 'Scan',
    description:
      'Chụp hoặc chọn ảnh tài liệu, tự nhận viền giấy, khử bóng, ghi chú, nhận dạng chữ (OCR) và xuất PDF, JPG, ZIP ngay trên máy.',
    path: '/scan',
    icon: 'scan',
    group: 'tools',
    status: 'active',
  },
  {
    id: 'grading',
    label: 'Chấm phiếu trắc nghiệm',
    shortLabel: 'Chấm phiếu',
    description:
      'Quản lý đề kiểm tra, in phiếu tô, chấm tự động trắc nghiệm & đúng/sai bằng camera, hỗ trợ AI chấm tự luận và xuất bảng điểm PDF, Excel.',
    path: '/cham-trac-nghiem',
    icon: 'grading',
    group: 'tools',
    status: 'active',
  },
  {
    id: 'whiteboard',
    label: 'Bảng trắng',
    shortLabel: 'Bảng trắng',
    description:
      'Bảng viết vô hạn nhiều tab để giảng dạy trực quan: vẽ hình, sơ đồ tư duy, nhập trang PDF, chèn video/YouTube, đồng hồ đếm ngược và gọi tên.',
    path: '/bang-trang',
    icon: 'whiteboard',
    group: 'tools',
    status: 'active',
  },
  {
    id: 'random-picker',
    label: 'Gọi tên ngẫu nhiên',
    shortLabel: 'Gọi tên',
    description:
      'Chọn ngẫu nhiên học sinh từ danh sách lớp để kiểm tra bài cũ, phát biểu hoặc chia nhóm hoạt động.',
    path: '/goi-ten',
    icon: 'random',
    group: 'tools',
    status: 'coming-soon',
  },
  {
    id: 'settings',
    label: 'Cài đặt',
    shortLabel: 'Cài đặt',
    description: 'Cấu hình AI, danh sách lớp dùng chung, giao diện sáng/tối và sao lưu dữ liệu.',
    path: '/cai-dat',
    icon: 'settings',
    group: 'system',
    status: 'active',
  },
];

export const TOOL_MENU_ITEMS = MENU_ITEMS.filter((item) => item.group === 'tools');
export const SETTINGS_MENU_ITEM = MENU_ITEMS.find((item) => item.id === 'settings')!;

export const OPEN_SOURCE_LICENSES: LicenseNotice[] = [
  {
    name: 'React & React Router',
    license: 'MIT',
    note: 'Giao diện và định tuyến ứng dụng web.',
  },
  {
    name: 'DocAligner (fastvit / LCNet page-corners.onnx)',
    license: 'Apache-2.0',
    note: 'Mô hình nhận diện 4 góc trang tài liệu chạy ngoại tuyến qua ONNX Runtime Web.',
  },
  {
    name: 'ONNX Runtime Web',
    license: 'MIT',
    note: 'Thực thi mô hình nhận diện trang tài liệu trực tiếp trên trình duyệt.',
  },
  {
    name: 'OpenCV.js (@techstark/opencv-js)',
    license: 'Apache-2.0',
    note: 'Xử lý thị giác máy tính và nhận dạng ô tô trên phiếu trắc nghiệm (OMR).',
  },
  {
    name: 'Tesseract.js',
    license: 'Apache-2.0',
    note: 'Nhận dạng chữ tiếng Việt và tiếng Anh (OCR) trên ảnh scan.',
  },
  {
    name: 'PDF.js (pdfjs-dist) & pdfmake',
    license: 'Apache-2.0 / MIT',
    note: 'Đọc file PDF đề thi và tạo file PDF phiếu làm bài, bảng điểm, chi tiết bài làm.',
  },
  {
    name: 'Dexie.js, SheetJS (xlsx-js-style), Mammoth, UTIF2, libheif-js, Lucide',
    license: 'Apache-2.0 / MIT / BSD / LGPL-3.0 / ISC',
    note: 'Lưu trữ IndexedDB, xuất/nhập Excel và Word, giải mã ảnh TIFF/HEIC và bộ biểu tượng.',
  },
];
