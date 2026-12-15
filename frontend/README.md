# Frontend — IELTS E-learning

React 18 + Vite 5 + React Router 6, JavaScript thuần (không TypeScript, chưa dùng thư viện UI).
Đọc kèm `../docs/FE_BE_INTEGRATION.md` (adapter FE↔BE, đã kiểm chứng gì, còn thiếu gì), `../docs/API_CONTRACT.md` (hợp đồng API) và `../docs/PRD.md` (mục 0) trước khi thêm trang mới.

## Chạy local

Yêu cầu: **Node.js ≥ 20.11** và backend đang chạy ở `http://localhost:4000` (xem `../backend/README.md`; hướng dẫn từng bước + kịch bản demo: `../docs/HUONG_DAN_CHAY_VA_DEMO.md`).

```powershell
cd frontend
npm install
Copy-Item .env.example .env     # macOS/Linux: cp .env.example .env
npm run dev                     # http://localhost:5173
```

- Phải mở bằng **`http://localhost:5173`** (không dùng `127.0.0.1`), vì CORS của backend chỉ cho phép `CLIENT_ORIGIN=http://localhost:5173`.
- Đăng nhập bằng Admin tạo qua `npm run seed:admin` (backend). Muốn có sẵn lớp học/đề/học viên để thử: `npm run seed:demo-classroom` (backend).
- `npm run build` tạo bản production trong `dist/`.

| Biến | Ý nghĩa |
|---|---|
| `VITE_API_BASE_URL` | URL gốc của API, mặc định `http://localhost:4000/api/v1` |
| `VITE_USE_MOCK_QUESTIONS` / `_ASSESSMENTS` / `_ATTEMPTS` / `_GRADING` / `_ANALYTICS` / `_DISCUSSIONS` | **Mặc định `false` = gọi API THẬT** (qua adapter `src/api/real/`). Đặt `true` cho module nào muốn quay lại dữ liệu giả lưu trong trình duyệt (chạy FE khi chưa bật backend). Tính năng chỉ có ở BE thật (chọn nhiều đáp án, bộ ghép nối, tệp nhận xét...) không dùng được/ẩn khi mock |

## Cấu trúc

```text
src/
├── main.jsx, App.jsx        # BrowserRouter + AuthProvider; bản đồ route + phân quyền theo vai trò
├── api/
│   ├── client.js            # API client DUY NHẤT: token, tự refresh, lỗi ApiError; request / upload (multipart) / download (tệp nhị phân)
│   ├── services.js          # Hàm gọi từng endpoint; chọn mock hay thật theo cờ; excelApi (nhập/xuất)
│   ├── real/                # ADAPTER API thật theo module (questions, assessments, attempts, grading, analytics, discussions)
│   └── mock/                # API mô phỏng (localStorage) cho chế độ không có backend
├── auth/                    # AuthContext, RequireAuth, roles.js (menu theo vai trò)
├── components/              # ui.jsx, useAsync, format, download.js
├── layouts/AppLayout.jsx
└── pages/                   # admin, courses, classes (+ClassAnalyticsPage), lessons, questions, assessments, attempts, grading,
                             # discussions, analytics, imports (ExcelImportCard), student, Home/Login/Register/Profile
```

## Quy ước bắt buộc

1. **Không gọi `fetch` trong component.** Thêm hàm vào `src/api/services.js` (và adapter trong `src/api/real/` nếu hình dạng dữ liệu BE khác cái page đọc).
2. **Hợp đồng FE↔BE chỉ đổi ở `src/api/real/*`.** Page đọc dữ liệu theo hình dạng của bản mock; adapter đổi dữ liệu BE về hình dạng đó. Khi BE đổi response/route: sửa adapter rồi chạy `../tools/e2e-fe-be` (99 kiểm tra), thêm kiểm tra cho tính năng mới.
3. **Xác thực:** access token chỉ ở bộ nhớ; refresh token là cookie HttpOnly. Client tự gửi `credentials: 'include'` + `Authorization: Bearer`, gặp 401 tự refresh một lần rồi thử lại. Đổi mật khẩu trả phiên MỚI: phải gọi `setAccessToken` với token mới.
4. **Lỗi:** mọi lỗi API là `ApiError` (`status`, `code`, `message`, `details`). Hiển thị bằng `<Alert error={err} />`; lỗi 422 theo field qua `err.fieldErrors.<field>`.
5. **Phân quyền ở FE chỉ để ẩn/hiện.** Backend mới kiểm tra quyền thật.
6. **Nội dung bài học là văn bản thuần** (React tự escape). Nếu đổi sang Markdown/HTML phải sanitize.
7. **Tệp:** tải lên bằng `api.upload('/files', formData)` với field text `purpose` đặt **trước** field `file`; tải về bằng `api.download` rồi `saveBlob` (liên kết thường không gửi được token). Audio/video/tài liệu riêng tư dùng URL ký có hạn (`POST /files/:id/access-url`).
8. **Đổi tên field/route:** cập nhật `../docs/API_CONTRACT.md` và adapter, không đổi âm thầm.

## Trạng thái (v2.7)

Mọi trang theo 4 vai trò đều gọi **API thật**. Đã kiểm chứng bằng `vite build` và bộ kiểm tra tích hợp `../tools/e2e-fe-be` (gọi đúng `services.js` vào backend thật, MySQL 8 và MariaDB); **chưa được bấm thử trên trình duyệt thật** (xem checklist ở `../docs/FE_BE_INTEGRATION.md` mục 7).

| Nhóm | Có |
|---|---|
| Tài khoản, khóa học, lớp, bài học, tiến độ, hồ sơ, **đổi mật khẩu** | ✅ |
| Ngân hàng câu hỏi: 8 dạng gồm **chọn nhiều đáp án** và **bộ ghép nối** (soạn một lần), lọc, xem trước, lưu trữ, **nhập/xuất Excel của hệ thống** (tệp mẫu → kiểm tra thử → nhập, lỗi theo dòng/cột) | ✅ |
| Đề thi: soạn theo phần, chọn câu, công bố + đóng băng, nhân bản, kết quả theo đề | ✅ |
| Làm bài: đồng hồ theo giờ server, tự lưu, đoạn đọc + audio theo nhóm, **Speaking ghi âm micro hoặc tải tệp**, nộp, kết quả theo chính sách công bố, lịch sử | ✅ |
| Chấm bài: hàng đợi, rubric (điểm câu do BE tính), nghe bài nộp, nhận xét câu + **tệp nhận xét** + **nhận xét chung** | ✅ |
| Thống kê (Admin/Manager), **thống kê lớp** (kèm xuất Excel), **kết quả học tập của học viên** | ✅ |
| Hỏi đáp trong lớp, nhập học viên từ Excel (Admin) | ✅ |
| Còn thiếu | sửa cả bộ ghép nối cùng lúc, lịch sử import, sắp xếp lại section/câu, điểm tự chấm riêng của lượt (xem `../docs/FE_BE_INTEGRATION.md` mục 4) |

## Chế độ mock (tùy chọn)

`src/api/mock/*Mock.js` trả dữ liệu đúng hình dạng API, lưu trong localStorage của trình duyệt (xóa: DevTools → Application → Local Storage → các khóa `mock.*`). Dữ liệu giả nằm trong **một trình duyệt**: tạo đề và làm bài phải dùng cùng trình duyệt. Mô hình `matching` của mock (items/options/pairs) khác BE (mỗi mục một câu) nên chỉ dùng khi mock. `src/api/mock/grading.js` còn được dùng chung (hàm `isAnswered`...) ở cả chế độ thật.

## Thêm một trang mới

1. Thêm hàm vào `src/api/services.js` (+ adapter nếu cần), đặt tên field theo Swagger `/api/v1/docs`.
2. Tạo trang trong `src/pages/<module>/`, dùng `useAsync` và `components/ui.jsx`.
3. Thêm route trong `App.jsx` và mục menu trong `auth/roles.js`.
4. Thêm kiểm tra vào `../tools/e2e-fe-be`, cập nhật bảng trạng thái ở trên.
