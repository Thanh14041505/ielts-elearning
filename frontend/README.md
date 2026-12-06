# Frontend — IELTS E-learning

React 18 + Vite 5 + React Router 6, JavaScript thuần (không TypeScript, chưa dùng thư viện UI).
Đọc kèm `../docs/API_CONTRACT.md` (contract với backend) và `../docs/PRD.md` trước khi thêm trang mới.

## Chạy local

Yêu cầu: **Node.js ≥ 20.11** và backend đang chạy ở `http://localhost:4000` (xem `../backend/README.md`).

```powershell
cd frontend
npm install
Copy-Item .env.example .env     # macOS/Linux: cp .env.example .env
npm run dev                     # http://localhost:5173
```

- Phải mở bằng **`http://localhost:5173`** (không dùng `127.0.0.1`), vì CORS của backend chỉ cho phép `CLIENT_ORIGIN=http://localhost:5173`.
- Đăng nhập bằng Admin đã tạo qua `npm run seed:admin` ở backend. Admin tạo tiếp giáo viên, học viên, khóa học, lớp.
- `npm run build` tạo bản production trong `dist/`.

| Biến | Ý nghĩa |
|---|---|
| `VITE_API_BASE_URL` | URL gốc của API, mặc định `http://localhost:4000/api/v1` |
| `VITE_USE_MOCK_QUESTIONS` | `true` (mặc định) = ngân hàng câu hỏi dùng dữ liệu giả; `false` = gọi API thật `/questions` |
| `VITE_USE_MOCK_ASSESSMENTS` | Tương tự cho đề thi `/assessments` |
| `VITE_USE_MOCK_ATTEMPTS` | Tương tự cho làm bài / kết quả |
| `VITE_USE_MOCK_GRADING` | Tương tự cho chấm bài |
| `VITE_USE_MOCK_ANALYTICS` | Tương tự cho trang Thống kê (`/analytics/overview`) |
| `VITE_USE_MOCK_DISCUSSIONS` | Tương tự cho Hỏi đáp trong lớp (`/discussions`) |

## Cấu trúc

```text
src/
├── main.jsx               # Khởi động app: BrowserRouter + AuthProvider
├── App.jsx                # Bản đồ route + phân quyền theo vai trò
├── styles.css             # CSS toàn cục (giao diện tối giản, có thể thay)
├── api/
│   ├── client.js          # API client DUY NHẤT: token, refresh, lỗi
│   └── services.js        # Hàm gọi từng endpoint theo module
├── auth/
│   ├── AuthContext.jsx    # user hiện tại, login/logout, khôi phục phiên khi F5
│   ├── RequireAuth.jsx    # Chặn route theo đăng nhập/vai trò
│   └── roles.js           # Nhãn vai trò + menu sidebar từng vai trò
├── components/            # ui.jsx (Button, Field, Card, Alert...), useAsync, format
├── layouts/AppLayout.jsx  # Sidebar + khung trang; AuthLayout cho login/register
└── pages/                 # Trang theo module
```

## Quy ước bắt buộc (khớp với backend)

1. **Không gọi `fetch` trong component.** Thêm hàm vào `src/api/services.js`, rồi gọi hàm đó.
2. **Xác thực:** access token chỉ giữ trong bộ nhớ; refresh token là cookie HttpOnly do backend đặt. Client tự gửi `credentials: 'include'` và `Authorization: Bearer`. Gặp 401 thì client tự gọi `/auth/refresh` một lần rồi thử lại; nếu vẫn lỗi thì đưa người dùng về `/login`. Khi F5, `AuthContext` khôi phục phiên bằng `/auth/refresh`.
3. **Lỗi:** mọi lỗi API là `ApiError` với `status`, `code`, `message`, `details`. Hiển thị bằng `<Alert error={err} />` (đã có câu tiếng Việt theo mã lỗi). Lỗi validate (422) lấy theo từng field qua `err.fieldErrors.<tênField>`.
4. **Phân quyền ở FE chỉ để ẩn/hiện.** Backend mới là nơi kiểm tra quyền thật; đừng dựa vào FE để chặn.
5. **Nội dung bài học là văn bản thuần.** React tự escape nên an toàn. Nếu đổi sang render Markdown/HTML thì phải sanitize (ví dụ DOMPurify).
6. **Đổi tên field/route:** báo Thanh và cập nhật `docs/API_CONTRACT.md`, không tự đổi trong im lặng.

## Trạng thái các trang

| Trang | Route | Vai trò | Trạng thái |
|---|---|---|---|
| Đăng nhập / Đăng ký học viên | `/login`, `/register` | Khách | ✅ Chạy với API thật |
| Tổng quan (truy cập nhanh; học viên có thẻ tiến độ) | `/` | Tất cả | ✅ |
| Hồ sơ cá nhân (sửa họ tên, SĐT) | `/profile` | Tất cả | ✅ |
| Quản lý người dùng (lọc, tạo, khóa/mở) | `/users` | Admin | ✅ |
| Khóa học: danh sách, tạo/sửa, chi tiết | `/courses`, `/courses/:id` | Tất cả (ghi: Admin) | ✅ |
| Bài học: tạo/sửa, nội dung, tài nguyên link | `/lessons/:id` | Admin, GV (ghi) · HV (xem) | ✅ |
| Lớp học: danh sách, tạo/sửa, phân công GV, ghi danh/rút, tiến độ cả lớp, đề đã giao + nút giao đề cho lớp | `/classes`, `/classes/:id` | Admin (ghi), Manager/GV (xem) | ✅ |
| Lớp của tôi + đánh dấu học xong bài | `/classes/:id`, `/lessons/:id?classId=` | Học viên | ✅ |
| Tiến độ học tập | `/my-progress` | Học viên | ✅ |
| Ngân hàng câu hỏi: danh sách, lọc, tạo/sửa 7 dạng, xem trước phía học viên, lưu trữ; **xuất Excel** các câu đang lọc; **nhập câu trắc nghiệm từ Excel `.xlsx` hoặc CSV** (`/questions/import`, có file mẫu, báo lỗi theo dòng, tùy chọn tạo đề luyện tập) | `/questions`, `/questions/new`, `/questions/:id` | Admin, GV (soạn) · Manager (xem) | 🟡 Chạy bằng **dữ liệu giả**, chờ API `/questions` |
| Đề thi / bài tập: danh sách, soạn đề theo phần, chọn câu thủ công/tự động, công bố + đóng băng, xem như học viên | `/assessments`, `/assessments/new`, `/assessments/:id` | Admin, GV (soạn) · Manager (xem) | 🟡 Chạy bằng **dữ liệu giả**, chờ API `/assessments` |
| Chấm bài Writing/Speaking: hàng đợi theo lớp phụ trách, chấm theo rubric từng tiêu chí, nhận xét từng câu + nhận xét chung, hoàn tất → học viên thấy điểm; kết quả cả lớp theo đề | `/grading`, `/grading/:attemptId`, `/assessments/:id/results` | GV, Admin (chấm) · Manager (theo dõi) | 🟡 Chạy bằng **dữ liệu giả**, chờ API grading |
| Luyện tập & thi thử: danh sách đề được giao, làm bài (đồng hồ theo giờ server, tự lưu từng câu, đánh dấu, tự nộp khi hết giờ), kết quả theo chính sách công bố, lịch sử | `/my-tests`, `/attempts/:id`, `/attempts/:id/result`, `/my-results` | Học viên | 🟡 Chạy bằng **dữ liệu giả**, chờ API attempts |
| Hỏi đáp trong lớp: danh sách theo lớp/trạng thái/tìm kiếm, đặt câu hỏi, trả lời, đóng/mở lại; GV/Admin ẩn chủ đề hoặc câu trả lời; thẻ hỏi đáp trong trang lớp | `/discussions`, `/discussions/:id` | HV, GV, Admin (đăng) · Manager (xem) | 🟡 Chạy bằng **dữ liệu giả**, chờ API discussions |
| Thống kê: lọc theo khóa/lớp; số học viên, lớp, % hoàn thành bài học, lượt nộp, điểm TB, bài chờ chấm; điểm theo kỹ năng, phân bố điểm, lượt nộp 14 ngày; bảng theo lớp và theo đề | `/analytics` | Admin, Manager | 🟡 Khóa/lớp/tiến độ lấy **API thật**; đề/lượt/điểm lấy **dữ liệu giả**, chờ `GET /analytics/overview` |
| Upload tệp tài nguyên / bài nộp | — | — | ⏳ Chờ `POST /files` |

Đã kiểm thử end-to-end trên trình duyệt với backend thật (MySQL 8): Admin tạo người dùng, khóa học, lớp, phân công GV, ghi danh; GV tạo bài học và tài nguyên; HV học bài, đánh dấu hoàn thành, xem tiến độ 100%; Admin thấy tiến độ lớp; đăng xuất; đăng ký; F5 vẫn giữ phiên; GV vào `/users` bị chặn.

## Dữ liệu giả (mock) cho module backend chưa xong

- `src/api/mock/questionsMock.js`, `assessmentsMock.js`, `attemptsMock.js`, `gradingMock.js`, `analyticsMock.js`, `discussionsMock.js` trả dữ liệu đúng hình dạng API đề xuất (`{ data, pagination }`, lỗi `ApiError` 422 theo field), lưu trong localStorage của trình duyệt.
- Page chỉ gọi `questionsApi` trong `services.js`; `services.js` tự chọn mock hay API thật theo `VITE_USE_MOCK_QUESTIONS`. Nhờ vậy khi đổi sang API thật, page không phải sửa.
- Muốn xóa dữ liệu giả: DevTools → Application → Local Storage → xóa khóa `mock.questions.v2`, `mock.assessments.v2`, `mock.attempts.v2`, `mock.discussions.v1`.
- **Dữ liệu giả nằm trong trình duyệt**: Admin tạo đề và học viên làm bài phải dùng **cùng một trình duyệt** (đăng xuất rồi đăng nhập tài khoản khác). Cửa sổ ẩn danh hay trình duyệt khác sẽ không thấy đề đã tạo.
- `src/api/mock/grading.js`: quy tắc chấm tự động mô phỏng — BE dùng làm tham chiếu.
- Contract đề xuất cho backend: `../docs/FE_PROPOSAL_QUESTIONS.md`.

## Thêm một trang mới (ví dụ ngân hàng câu hỏi)

1. Thêm `questionsApi` vào `src/api/services.js`, đặt tên field theo Swagger `/api/v1/docs`.
2. Tạo `src/pages/questions/QuestionsPage.jsx`. Dùng `useAsync` để tải dữ liệu và các component trong `components/ui.jsx`.
3. Trong `App.jsx`, thay `PlaceholderPage` của route đó bằng trang mới.
4. Bỏ cờ `soon: true` của menu tương ứng trong `auth/roles.js`.
5. Cập nhật bảng trạng thái ở trên.
