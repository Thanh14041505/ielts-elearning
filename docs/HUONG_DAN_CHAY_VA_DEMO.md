# Hướng dẫn chạy local (BE + FE) và kịch bản test / demo

Dành cho Windows (PowerShell). Trên macOS/Linux các lệnh giống nhau, chỉ khác cách đặt biến môi trường (`export TEN=gia_tri`).
Mỗi bước có **"Kỳ vọng"**: thấy đúng như vậy mới sang bước sau.

---

## PHẦN A. Chuẩn bị

| Cần có | Phiên bản | Kiểm tra |
|---|---|---|
| Node.js | 20.11 trở lên (đã chạy thử trên 22) | `node -v` |
| MySQL Server | **8.0 trở lên** (khuyến nghị). MariaDB 10.11+ (ví dụ đi kèm XAMPP mới) cũng đã chạy thử đạt 305/305 test | `mysql --version`; dịch vụ MySQL/MariaDB đang chạy |
| Trình duyệt | Chrome hoặc Edge (ghi âm micro ổn nhất) | |
| (Tùy chọn) 1 file mp3 bất kỳ | để demo audio Listening | |

Giải nén `ielts-elearning-merged.zip`. Dưới đây gọi thư mục giải nén là `ielts-elearning`, có `backend`, `frontend`, `sql`, `docs`.

---

## PHẦN B. Chạy Backend

Mở **PowerShell thứ nhất** (để chạy backend, không đóng).

### B1. Cài thư viện và tạo file cấu hình
```powershell
cd ielts-elearning\backend
npm install
copy .env.example .env
```
**Kỳ vọng:** `npm install` xong không báo lỗi đỏ; có file `backend\.env`.

### B2. Sửa `backend\.env` (mở bằng VS Code/Notepad)
Chỉ cần sửa các dòng sau, giữ nguyên phần còn lại:

| Biến | Điền |
|---|---|
| `DB_USER`, `DB_PASSWORD` | tài khoản MySQL của bạn (dùng `root` cũng được khi chạy local) |
| `JWT_ACCESS_SECRET` | chuỗi ngẫu nhiên ≥ 32 ký tự. Tạo nhanh: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"` |
| `ADMIN_EMAIL` | ví dụ `admin@example.com` |
| `ADMIN_PASSWORD` | **≥ 12 ký tự**, ví dụ `Admin-Passw0rd-123` |
| `AUTH_RATE_LIMIT_MAX` | **đổi 20 thành 200** (nếu để 20, khi demo đăng nhập/đăng xuất nhiều lần sẽ bị chặn lỗi 429 trong 15 phút) |

Các biến khác (`PORT=4000`, `CLIENT_ORIGIN=http://localhost:5173`, `COOKIE_SECURE=false`...) giữ nguyên.

### B3. Tạo database
```powershell
npm run db:setup
```
**Kỳ vọng:** báo đã tạo database `ielts_elearning` và các bảng/dữ liệu tham chiếu. (Lệnh này không cần cài sẵn lệnh `mysql` trong PATH.)
Nếu báo DB đã có bảng: bạn đã chạy rồi, bỏ qua. Nếu báo thiếu quyền tạo DB: đổi `DB_USER=root` trong `.env`.

### B4. Tạo tài khoản Admin và nạp câu hỏi mẫu
```powershell
npm run seed:admin
npm run seed:demo-questions
```
**Kỳ vọng:** `seed:admin` báo đã tạo Admin; `seed:demo-questions` nạp 20 câu (10 Reading, 10 Listening) và có thể in cảnh báo thiếu file audio (bình thường).

*Muốn có audio cho Listening:* đặt một file mp3 vào một thư mục, **đổi tên thành `listening-campus-services.mp3`**, rồi chạy
`npm run seed:demo-questions -- --audio-dir C:\duong\dan\thu-muc` (chạy lại an toàn, không tạo trùng). Audio chỉ để minh họa trình phát;
đáp án Listening cố định nên không khớp nội dung file bạn lấy.

### B5. Chạy server
```powershell
npm run dev
```
**Kỳ vọng:** terminal in server đang nghe cổng 4000. Mở trình duyệt:

- http://localhost:4000/api/v1/health → thấy `"status":"ok"` và `"database":"ok"`.
- http://localhost:4000/api/v1/docs → trang Swagger (tài liệu API).

### B6. Dựng lớp demo (mở **PowerShell thứ hai**, giữ server đang chạy)
```powershell
cd ielts-elearning\backend
$env:DEMO_PASSWORD='Demo-Passw0rd-1234'
npm run seed:demo-classroom
```
**Kỳ vọng:** in 4 mục "1. Tài khoản demo … 4. Bài làm mẫu" và cuối cùng "Xong." kèm danh sách tài khoản. Chạy lại lần nữa vẫn được (không tạo trùng).
Sau bước này có thể **xóa dòng `ADMIN_PASSWORD=...` trong `.env`** (khuyến nghị bảo mật); đăng nhập Admin trên web vẫn dùng mật khẩu đó.

---

## PHẦN C. Chạy Frontend

Mở **PowerShell thứ ba**:
```powershell
cd ielts-elearning\frontend
npm install
copy .env.example .env
npm run dev
```
**Kỳ vọng:** in địa chỉ `http://localhost:5173`. Mở **đúng địa chỉ `localhost`** (không dùng `127.0.0.1`, vì backend chỉ cho phép origin `http://localhost:5173`).
Thấy trang đăng nhập là xong. File `frontend\.env` mặc định đã trỏ về backend thật (`VITE_API_BASE_URL=http://localhost:4000/api/v1`, mọi `VITE_USE_MOCK_*=false`).

---

## PHẦN D. Tài khoản và dữ liệu có sẵn để demo

| Vai trò | Email | Mật khẩu |
|---|---|---|
| Quản trị viên | `ADMIN_EMAIL` trong `.env` | `ADMIN_PASSWORD` trong `.env` |
| Giáo viên | `demo.teacher@example.com` | `Demo-Passw0rd-1234` |
| Học viên 1 | `demo.student1@example.com` | `Demo-Passw0rd-1234` |
| Học viên 2, 3 | `demo.student2@…`, `demo.student3@…` | `Demo-Passw0rd-1234` |
| Cán bộ quản lý | chưa có sẵn: Admin tự tạo ở mục UC2 | |

Dữ liệu: khóa học **IELTS Demo Course** (3 bài học), lớp **Lớp demo K1** (giáo viên demo + 3 học viên), đề **Demo Full Mock Test**
(Listening + Reading + Writing + Speaking, 120 phút, làm tối đa 2 lần, **công bố kết quả sau khi chấm xong**).
**Học viên 1 đã nộp sẵn một bài** (có Writing, Speaking để trống) nên giáo viên có bài để chấm ngay; học viên 2, 3 chưa làm gì.

**Mẹo:** dùng **2 trình duyệt (hoặc 1 cửa sổ thường + 1 cửa sổ ẩn danh)** để đăng nhập giáo viên và học viên cùng lúc.

---

## PHẦN E. Test từng use case (làm theo thứ tự)

Ký hiệu: 👤 tài khoản dùng · ▶ thao tác · ✅ kỳ vọng.

### UC1. Đăng nhập, đăng xuất, phân quyền
👤 Học viên 1
1. ▶ Nhập sai mật khẩu. ✅ Báo lỗi, không vào được.
2. ▶ Đăng nhập đúng. ✅ Thấy menu: Tổng quan, Lớp của tôi, Khóa học, Tiến độ học tập, Luyện tập & thi thử, Lịch sử kết quả, Hỏi đáp.
3. ▶ Gõ thẳng `http://localhost:5173/users` lên thanh địa chỉ. ✅ Bị chuyển sang trang "không có quyền" (học viên không vào được).
4. ▶ Đăng xuất, đăng nhập Admin. ✅ Menu khác hẳn (có Người dùng, Thống kê…).
5. ▶ (Phiên đăng nhập) Để yên ~16 phút rồi bấm sang trang khác. ✅ Vẫn đăng nhập (tự làm mới phiên). Nếu bị đẩy ra trang đăng nhập → xem Phần F.

### UC2. Admin quản lý người dùng, khóa học, lớp
👤 Admin
1. ▶ **Người dùng** → "+ Tạo người dùng": tạo 1 **Cán bộ quản lý** (email/mật khẩu bạn đặt). ✅ Xuất hiện trong danh sách.
2. ▶ Ở dòng một học viên bất kỳ bấm "Khóa" rồi "Mở khóa". ✅ Trạng thái đổi; tài khoản bị khóa thì không đăng nhập được.
3. ▶ **Khóa học** → "+ Tạo khóa học" → điền mã/tên → "Lưu". Vào khóa học vừa tạo, thêm một bài học (card "Bài học"). ✅ Bài học hiện trong khóa.
4. ▶ **Lớp học** → "+ Tạo lớp" (chọn khóa) → "Lưu". Vào lớp: card "Phân công giáo viên" thêm giáo viên; card "Học viên" bấm "Ghi danh" cho một học viên. ✅ Giáo viên/học viên hiện trong lớp. Ghi danh trùng báo lỗi "đã được ghi danh".

### UC3. Học viên học bài và theo dõi tiến độ
👤 Học viên 1 (hoặc học viên 2)
1. ▶ **Lớp của tôi** → Lớp demo K1 → card "Bài học trong lớp" → mở bài 1 → "Bắt đầu học" → "Đánh dấu đã hoàn thành".
2. ▶ Vào **Tiến độ học tập** và **Tổng quan**. ✅ % hoàn thành tăng (1/3 bài ≈ 33%).

### UC4. Giáo viên soạn ngân hàng câu hỏi
👤 Giáo viên → **Ngân hàng câu hỏi** → "+ Tạo câu hỏi". Với mỗi dạng, bấm "Lưu" rồi kiểm tra trong danh sách (dùng bộ lọc kỹ năng/dạng).
1. ▶ **Trắc nghiệm**: nhập câu hỏi, 4 lựa chọn, chọn đáp án đúng. ✅ Lưu được. Thử bỏ trống đáp án → báo lỗi.
2. ▶ **Chọn nhiều đáp án**: câu hỏi, "Số đáp án phải chọn" = 2, tick đúng 2 đáp án. ✅ Lưu được. Thử tick 1 đáp án → báo lỗi ở ô lựa chọn.
3. ▶ **Ghép nối (bộ nhiều mục)**: đặt tên bộ, nhập 4–5 tiêu đề (i, ii, iii…), các mục "Paragraph A/B/C", mỗi mục chọn tiêu đề đúng. ✅ Lưu xong về danh sách thấy **mỗi mục là một câu "Ghép nối"**; mở một mục để sửa được như trắc nghiệm.
4. ▶ **Viết luận (Writing)** (kỹ năng Writing, tối thiểu 150 từ) và **Nộp tệp (Speaking)**. ✅ Không có ô đáp án đúng (giáo viên chấm tay).
5. ▶ Bấm **"Xuất Excel"**. ✅ Tải về file `.xlsx` mở được bằng Excel.

### UC5. Nhập câu hỏi hàng loạt từ Excel
👤 Giáo viên → Ngân hàng câu hỏi → "Nhập từ file"
1. ▶ Ở thẻ "Nhập câu hỏi từ tệp Excel của hệ thống": **"Tải tệp mẫu (.xlsx)"**, mở xem sheet `Questions` / `Hướng dẫn`.
2. ▶ Chọn lại chính tệp đó, trạng thái "Lưu nháp" → **"Kiểm tra tệp"**. ✅ "Tệp hợp lệ: N dòng — sẽ tạo … câu mới" (chưa ghi gì).
3. ▶ **"Nhập vào hệ thống"**. ✅ "Đã nhập xong: … câu mới". Câu có mã `EXAMPLE-…` xuất hiện trong ngân hàng (nháp).
4. ▶ Chọn lại tệp, xóa một cột bắt buộc (ví dụ cột `type`) trong Excel rồi lưu → "Kiểm tra tệp". ✅ Bảng lỗi nêu **sheet, dòng, cột** sai; không thể nhập.

### UC6. Tạo đề thi, giao cho lớp, công bố
👤 Giáo viên → **Đề thi / bài tập** → "+ Tạo đề" (hoặc vào lớp → "+ Giao đề cho lớp")
1. ▶ Card "Cài đặt chung": tên đề, loại (thi thử), lớp, giới hạn thời gian, số lần làm, **chính sách công bố kết quả**.
2. ▶ "+ Thêm phần" (chọn kỹ năng) → "+ Thêm câu hỏi từ ngân hàng" → chọn các câu vừa tạo (câu phải cùng kỹ năng với phần) → dùng ↑ ↓ sắp xếp, ✕ xóa.
3. ▶ **"Lưu nháp"**, thoát ra rồi mở lại. ✅ Cấu trúc còn nguyên.
4. ▶ **"Công bố đề"**. ✅ Đề chuyển "đã công bố"; học viên của lớp thấy đề. Thử sửa cấu trúc đề đã công bố → bị chặn (muốn đổi phải nhân bản đề).

### UC7. Học viên làm bài
👤 Học viên 2 → **Luyện tập & thi thử** → đề "Demo Full Mock Test" → "Bắt đầu làm bài"
1. ✅ Có đồng hồ "Thời gian còn lại"; câu Reading hiện **đoạn văn** phía trên; câu Listening hiện **trình phát audio** (nếu đã nạp audio ở B4).
2. ▶ Trả lời vài câu (trắc nghiệm; câu "chọn nhiều" chỉ tick tối đa N ô). ▶ **Tải lại trang (F5)**. ✅ Các câu vừa trả lời **vẫn còn** (tự lưu).
3. ▶ Writing: gõ bài, xem bộ đếm từ.
4. ▶ Speaking: bấm **"🎙 Ghi âm trực tiếp"** (cho phép micro) → nói vài giây → "Dừng" → nghe lại → **"Dùng bản ghi này"**. ✅ Tệp hiện trong danh sách kèm nút "Gỡ". (Không ghi âm được thì dùng nút chọn tệp mp3/wav.)
5. ▶ **"Nộp bài"** → xác nhận. ✅ Chuyển sang trang kết quả, báo kết quả sẽ có sau khi giáo viên chấm (đề này công bố sau khi chấm xong).
6. ▶ Quay lại **Luyện tập & thi thử**. ✅ Đề hiện "Đã làm 1/2 lượt" và nút "Làm lại" (còn một lượt nữa).

### UC8. Giáo viên chấm bài
👤 Giáo viên → **Chấm bài**
1. ✅ Ở tab **"Chờ chấm"** thấy bài của học viên 1 (đã nộp sẵn) và học viên 2, mỗi dòng ghi "0/N câu tự luận" và nút "Chấm bài".
2. ▶ Mở bài học viên 2: câu Writing hiện bài viết và số từ; câu Speaking có **trình phát nghe bài nộp**.
3. ▶ Chấm Writing theo rubric 4 tiêu chí (0–9, bước 0,5). ✅ Có "Gợi ý theo rubric". ▶ Cố nhập "Điểm câu" khác gợi ý rồi "Lưu điểm câu này" → báo lỗi vì điểm do hệ thống tính từ rubric. Sửa lại cho khớp → lưu được ("Đã lưu ✓").
4. ▶ Thêm "Nhận xét cho câu này" và đính kèm 1 **tệp nhận xét** (pdf/mp3…). ▶ Chấm câu Speaking.
5. ▶ Ở card "Nhận xét chung" gõ nhận xét → **"Lưu nhận xét"**.
6. ✅ Khi chấm xong hết câu tự luận của một bài, bài đó chuyển sang tab **"Đã chấm xong"** (không có nút "Hoàn tất", hệ thống tự chốt). **Cứ để nguyên bài của học viên 1 chưa chấm** để dùng ở UC9 bước 3.

### UC9. Học viên xem kết quả
👤 Học viên 2 → **Lịch sử kết quả** → "Xem"
1. ✅ Điểm tổng, từng câu đúng/sai kèm **đáp án đúng và giải thích**; câu chọn nhiều hiện điểm một phần; điểm Writing/Speaking, nhận xét câu, **tệp nhận xét** (nghe/tải được), **nhận xét chung**.
2. ▶ Về **Tổng quan**. ✅ Card "Kết quả học tập": điểm trung bình, điểm theo kỹ năng, bảng từng đề.
3. ▶ Đăng nhập học viên 1: trước khi giáo viên chấm bài của bạn ấy, vào kết quả → "chưa công bố"; chấm xong mới thấy điểm.

### UC10. Thống kê và báo cáo
👤 Giáo viên hoặc Admin
1. ▶ **Lớp học** → Lớp demo K1 → **"Thống kê lớp"**. ✅ Số học viên, điểm trung bình, lượt đã nộp/chờ chấm, điểm theo kỹ năng, phân bố điểm, bảng theo đề và theo học viên. Nút **"Xuất kết quả (Excel)"** tải được file.
2. ▶ Trong trang lớp, card "Đề đã giao cho lớp này" → **"Kết quả"**. ✅ Bảng từng học viên: số lượt, điểm lượt tốt nhất, trạng thái; học viên chờ chấm có link "Chấm / xem".
3. 👤 Admin hoặc Cán bộ quản lý → **Thống kê**. ✅ Tổng quan toàn hệ thống (lọc theo khóa/lớp), biểu đồ lượt nộp 14 ngày (chỉ hiện khi không lọc). Cán bộ quản lý **chỉ xem**, không sửa/chấm được.

### UC11. Hỏi đáp trong lớp
1. 👤 Học viên → **Hỏi đáp** → "+ Đặt câu hỏi" → chọn lớp, nhập tiêu đề/nội dung → "Đăng câu hỏi".
2. 👤 Giáo viên → **Hỏi đáp** → mở câu hỏi → "Gửi trả lời". ✅ Học viên thấy trả lời; giáo viên có thể **đóng** câu hỏi hoặc **ẩn** một trả lời.

### UC12. Hồ sơ và đổi mật khẩu
👤 bất kỳ → liên kết **Hồ sơ** ở thanh bên trái (ngay trên nút "Đăng xuất") → sửa họ tên, số điện thoại → Lưu. Card "Đổi mật khẩu": nhập sai mật khẩu hiện tại → báo lỗi; nhập đúng → "Đã đổi mật khẩu", vẫn dùng tiếp được; đăng xuất và đăng nhập lại bằng mật khẩu mới.

### UC13. Nhập học viên hàng loạt (Admin)
👤 Admin → **Người dùng** → "Nhập học viên từ Excel": "Tải tệp mẫu" → sửa cột `classCode` thành mã lớp **đã tồn tại** (ví dụ `DEMO-K1`) và email mới → "Kiểm tra tệp" → "Nhập vào hệ thống". ✅ Trình duyệt tải về **tệp kết quả có mật khẩu tạm** của từng học viên (chỉ tải một lần).

---

## PHẦN F. Gặp lỗi thì xem đây

| Hiện tượng | Nguyên nhân thường gặp | Cách xử lý |
|---|---|---|
| `npm run dev` (BE) báo lỗi biến môi trường | thiếu `JWT_ACCESS_SECRET` (< 32 ký tự) hoặc `DB_*` sai | sửa `backend\.env` theo B2 |
| `/health` báo `database` lỗi | MySQL chưa chạy hoặc sai user/mật khẩu | bật dịch vụ MySQL; kiểm tra `DB_USER/DB_PASSWORD` |
| `db:setup` từ chối | DB đã có bảng | Giữ DB hiện tại. Nếu bảng `users` thiếu hai cột hồ sơ thì dùng migration D1. |
| FE báo lỗi đăng nhập 500, BE ghi `Unknown column 'u.date_of_birth'` | Backend mới kết nối DB trước migration D1 | Dừng backend, sao lưu DB và chạy `npm run db:migrate:profile -- ielts_elearning` từ thư mục `backend` (thay bằng tên trong `DB_NAME`). Nếu thiếu cả hai cột, chạy lại với `--apply`, bật backend và đăng nhập bằng tài khoản cũ. |
| `seed:demo-classroom` báo "Chưa có câu hỏi demo Reading/Listening" | chưa chạy `seed:demo-questions` | chạy B4 rồi chạy lại |
| `seed:demo-classroom` báo đăng nhập Admin thất bại | server chưa chạy hoặc `ADMIN_*` sai/đã xóa | bật `npm run dev`; đặt lại `ADMIN_PASSWORD` trong `.env` |
| Trang web báo lỗi mạng / CORS | mở bằng `127.0.0.1` hoặc cổng khác 5173 | dùng `http://localhost:5173`; hoặc sửa `CLIENT_ORIGIN` trong `backend\.env` rồi khởi động lại BE |
| Lỗi 429 "thao tác quá nhanh" | vượt giới hạn đăng nhập | đặt `AUTH_RATE_LIMIT_MAX=200` (B2), khởi động lại BE; hoặc đợi 15 phút |
| Bị đăng xuất sau ~15 phút | cookie phiên không được gửi (khác site) | chạy FE bằng `localhost:5173` và BE `localhost:4000`; khi deploy xem `docs/FE_BE_INTEGRATION.md` mục 6 |
| Ghi âm Speaking không hiện nút / không thu được | trình duyệt không hỗ trợ hoặc chưa cho phép micro | dùng Chrome/Edge, bấm cho phép micro (biểu tượng ổ khóa cạnh thanh địa chỉ); hoặc dùng nút chọn tệp |
| Câu Listening không có audio | chưa nạp audio (B4) | chạy lại `seed:demo-questions -- --audio-dir …` |
| Sửa code FE nhưng không đổi | cache trình duyệt | Ctrl+F5 |

Dừng: bấm `Ctrl+C` ở từng cửa sổ PowerShell. Chạy lại lần sau chỉ cần `npm run dev` ở `backend` và `frontend` (không cần làm lại B1–B4, B6).

---

## PHẦN G. Gợi ý kịch bản demo ~12 phút

**Chuẩn bị trước (30 phút trước giờ demo):** chạy một lượt đầy đủ Phần B–C; mở sẵn 2 cửa sổ trình duyệt (giáo viên / học viên); chuẩn bị 1 file mp3 ngắn để upload Speaking dự phòng; bấm thử micro trên máy sẽ demo.
Muốn có "bản chuẩn" để quay lại: sau khi seed xong chạy `mysqldump -u root -p ielts_elearning > demo-snapshot.sql`; cần khôi phục thì xóa DB, tạo lại (`db:setup`) rồi nạp lại file này.

| Phút | Nội dung | UC |
|---|---|---|
| 0–1 | Giới thiệu 4 vai trò; đăng nhập Admin, xem Thống kê tổng quan | UC1, UC10 |
| 1–3 | Admin tạo khóa/lớp/ghi danh (hoặc chỉ mở lớp demo có sẵn) | UC2 |
| 3–5 | Giáo viên soạn nhanh 1 câu "Chọn nhiều đáp án" + 1 bộ "Ghép nối"; nhắc có thể nhập hàng loạt bằng Excel | UC4, UC5 |
| 5–6 | Ghép câu thành đề, công bố | UC6 |
| 6–9 | Học viên làm đề: đoạn đọc, audio, tự lưu khi F5, ghi âm Speaking, nộp | UC7 |
| 9–11 | Giáo viên chấm: rubric tự tính điểm, nhận xét + tệp, nhận xét chung | UC8 |
| 11–12 | Học viên xem kết quả chi tiết; giáo viên xem Thống kê lớp và xuất Excel | UC9, UC10 |

**Điểm nên chủ động nói rõ khi demo** (đã biết, không phải lỗi): điểm Writing/Speaking do hệ thống tính từ rubric nên giáo viên chỉnh điểm từng tiêu chí chứ không gõ điểm tay;
đề đã công bố không sửa cấu trúc (phải nhân bản); chưa có màn "sửa cả bộ ghép nối" cùng lúc (sửa từng mục); ghi âm micro cần trình duyệt Chrome/Edge và cấp quyền micro.

## Demo sau buổi review

Dùng DB demo riêng. DB mới chạy `npm run db:setup` với `DB_NAME` của database demo rỗng. Nếu DB demo được sao chép từ bản cũ, kiểm tra backup và chạy preflight D1 trước khi bật backend mới. Hướng dẫn migration nằm trong [Bổ sung sau buổi review](POST_REVIEW_ENHANCEMENTS.md).

1. Seed Admin, bật backend, chạy `npm run seed:demo-questions` và `npm run seed:demo-classroom`. Bật FE ở chế độ API thật. Giữ thông tin đăng nhập tài khoản demo trong môi trường chạy.
2. Admin vào **Người dùng → Nhập học viên từ Excel**, dùng mẫu **INPUT**. Nhập ba người giả, chọn khóa Email hoặc Mã học viên mỗi dòng, đặt Mã lớp `DEMO-K1`. Để trống ngày/nơi sinh của ít nhất một người. Chạy **Kiểm tra tệp**, xác nhận rồi mở OUTPUT. Chỉ chia sẻ từng dòng tài khoản qua kênh riêng.
3. Nhập lại cùng mã để thấy tài khoản có sẵn và ô mật khẩu trống. Thử thêm một tệp mẫu **Students** theo email để minh họa tương thích. Sửa hoặc bỏ ngày/nơi sinh qua **Sửa hồ sơ**.
4. Student dùng username từ OUTPUT, mở **Hồ sơ** và đổi mật khẩu. Đăng xuất rồi đăng nhập lại với cùng username và mật khẩu mới. Mở bài học của lớp và đánh dấu hoàn thành. Admin hoặc Teacher phụ trách mở lớp và kiểm tra **Mức độ tham gia học của lớp**.
5. Student chọn đề mock của lớp, làm một câu tự chấm và câu Writing hoặc Speaking, chờ lưu rồi tải lại trang. Nộp bài và kiểm tra trạng thái chờ công bố. Teacher phụ trách vào **Chấm bài**, lọc lớp và đề, chấm theo rubric. Teacher ngoài lớp không có bài này trong hàng đợi. Manager có thể theo dõi với quyền đọc.
6. Student xem điểm và nhận xét khi kết quả đủ điều kiện công bố. Admin hoặc Teacher phụ trách mở **Thống kê lớp → Xuất kết quả (Excel)**.
7. Admin mở đề mock đã công bố, chọn **Phiếu dự thi**, tích ba người trên cùng trang rồi **In / Lưu PDF**. Chọn máy in PDF của trình duyệt. Kiểm tra mã tham chiếu, giờ Việt Nam và nhãn dữ liệu thiếu. Bản in dùng mật khẩu hiện tại hoặc thông tin đã được cấp riêng.
