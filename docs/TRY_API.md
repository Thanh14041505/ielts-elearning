# Thử API nhanh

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
Ở terminal khác: `cd backend && npm run smoke`. Script tạo giáo viên, 2 học viên, khóa học, lớp, bài học rồi chạy 26 kiểm tra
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

## Lưu ý
- Refresh token nằm trong cookie HttpOnly (`/auth/refresh` dùng cookie). Swagger UI/curl cần `-c/-b cookiejar` nếu muốn thử refresh.
- Dữ liệu thử nằm trong DB thật; muốn dọn: `DROP DATABASE ielts_elearning;` rồi chạy lại 3 file SQL.
