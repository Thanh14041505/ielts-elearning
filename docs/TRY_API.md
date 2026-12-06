# Thử API nhanh

> Bản đầy đủ, chi tiết từng bước kèm JSON mẫu và bảng test case: **`HUONG_DAN_SU_DUNG_API.md`**. Bộ test Postman: thư mục `postman/`.

## Chuẩn bị (một lần)
```bash
mysql -u root -p < sql/01_create_database.sql
mysql -u root -p < sql/02_schema.sql
mysql -u root -p < sql/03_seed_reference_data.sql
cd backend && npm install && cp .env.example .env     # điền DB_*, JWT_ACCESS_SECRET, ADMIN_*
npm run seed:admin
npm run dev                                           # http://localhost:4000
```

## Cách 1: chạy tự động cả luồng (khuyến nghị)
Ở terminal khác: `cd backend && npm run smoke`. Script tạo giáo viên, 2 học viên, khóa học, lớp, bài học, tải tệp rồi chạy 139 kiểm tra (gồm đổi mật khẩu, làm bài, chấm Writing, thống kê, thảo luận, import/export Excel)
(gồm các phép thử "bị chặn": Student gọi API Admin, Teacher xem lớp không được phân công, v.v.). Chạy lại nhiều lần được.

## Cách 2: Swagger UI
`http://localhost:4000/api/v1/docs` → mở `POST /auth/login` → **Try it out** → đăng nhập Admin → copy `accessToken`
→ nút **Authorize** (góc phải) → dán token → thử các endpoint. Access token sống 15 phút; hết hạn thì đăng nhập lại.

## Cách 3: curl
```bash
B=http://localhost:4000/api/v1
TOKEN=$(curl -s -X POST $B/auth/login -H 'Content-Type: application/json' \
  -d '{"email":"admin@example.com","password":"<ADMIN_PASSWORD>"}' | node -p "JSON.parse(require('fs').readFileSync(0)).data.accessToken")

# Tạo khóa học và lớp
curl -s -X POST $B/courses -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"code":"ielts-foundation","title":"IELTS Foundation","status":"published"}'
curl -s -X POST $B/classes -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' \
  -d '{"courseId":1,"code":"if-2026-a","name":"Lớp A","capacity":30,"status":"active"}'
```

## Luồng gợi ý để kiểm tra bằng tay
1. Admin tạo user vai trò `teacher` và `student` (`POST /users`).
2. Admin tạo khóa học → lớp → phân công giáo viên (`POST /classes/:classId/teachers`) → ghi danh học viên (`POST /classes/:classId/enrollments`).
3. Giáo viên đăng nhập, tạo bài học (`POST /courses/:courseId/lessons`, `status: "published"`), thêm link (`POST /lessons/:lessonId/resources`).
4. Học viên đăng nhập, xem bài, `PUT /lessons/:lessonId/progress`, xem `GET /me/progress`.
5. Thử chặn: dùng token học viên gọi `GET /users` (kỳ vọng 403); dùng token giáo viên xem lớp không được phân công (kỳ vọng 403).

## Thử tệp và ngân hàng câu hỏi demo
```bash
# Tải tệp lên (nhớ KHÔNG tự đặt Content-Type; curl tự thêm boundary)
curl -s -X POST $B/files -H "Authorization: Bearer $TEACHER_TOKEN" -F purpose=lesson_resource -F "file=@./giao-trinh.pdf"
# Đổi đuôi một tệp bất kỳ thành .pdf rồi tải lên => 415 FILE_TYPE_NOT_ALLOWED (server kiểm tra nội dung thật)

# Lấy URL có chữ ký để phát audio/video trong trình duyệt (không cần header Authorization)
curl -s -X POST $B/files/1/access-url -H "Authorization: Bearer $TOKEN"

# Nạp ngân hàng câu hỏi demo (2 nhóm, 20 câu); xem demo-data/README.md
cd backend && npm run seed:demo-questions -- --dry-run
npm run seed:demo-questions
```
Dữ liệu demo xem được qua API (`GET /question-groups`, `GET /questions`, cần token Admin/Giáo viên) hoặc bằng SQL. JSON mẫu tạo câu hỏi: `HUONG_DAN_SU_DUNG_API.md`, bước 10.

## Lưu ý
- Refresh token nằm trong cookie HttpOnly (`/auth/refresh` dùng cookie). Swagger UI/curl cần `-c/-b cookiejar` nếu muốn thử refresh.
- Dữ liệu thử nằm trong DB thật; muốn dọn: `DROP DATABASE ielts_elearning;` rồi chạy lại 3 file SQL.
