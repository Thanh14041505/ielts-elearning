# Kiểm thử tích hợp FE↔BE (99 kiểm tra)

Gọi **đúng các hàm trong `frontend/src/api/services.js`** (chế độ API thật, qua các adapter `frontend/src/api/real/`) vào một backend chạy thật, đủ 4 vai trò.
Bắt lỗi lệch hợp đồng FE↔BE (tên field, đường dẫn, mã lỗi) mà test riêng của backend hoặc `vite build` không thấy. **Không cần trình duyệt.**

| Script | Phủ |
|---|---|
| `01-luong-chinh.mjs` | tạo câu hỏi → đề → publish → làm bài → nộp → chấm → kết quả → thống kê → hỏi đáp |
| `02-multiple-select-speaking.mjs` | chọn nhiều đáp án; Speaking: tải tệp, gỡ, giáo viên nghe và chấm |
| `03-ghep-noi.mjs` | form bộ ghép nối, sửa từng mục, học viên làm và xem kết quả |
| `04-dashboard-thong-ke-mat-khau.mjs` | dashboard học viên, thống kê lớp, đổi mật khẩu |
| `05-excel.mjs` | tệp mẫu, dryRun, nhập, xuất, nhập học viên, đường báo lỗi |
| `06-tep-nhan-xet.mjs` | tệp nhận xét của giáo viên, học viên xem |

## Chạy (bản giả lập, không cần MySQL)
```bash
cd backend && npm install && cd ../frontend && npm install && cd ../tools/e2e-fe-be && npm install
bash run-all.sh              # hoặc: bash run.sh 01-luong-chinh.mjs
```
Kỳ vọng: 6 dòng ✅, tổng **99** kiểm tra. Cổng 4000 phải rảnh (không bật backend thật cùng lúc).

## Chạy trên MySQL/MariaDB thật
```bash
cd backend
REBUILD=1 bash scripts/dev/with-mysql.sh bash -c 'cd ../tools/e2e-fe-be && REAL=1 bash run-all.sh'
# MariaDB: thay with-mysql.sh bằng with-mariadb.sh
```

## Khi thêm tính năng
Thêm kiểm tra vào script phù hợp (hoặc script `07-...mjs` mới, `run-all.sh` tự chạy mọi file `0*.mjs`). Mỗi tính năng FE↔BE mới nên có ít nhất một kiểm tra ở đây.
