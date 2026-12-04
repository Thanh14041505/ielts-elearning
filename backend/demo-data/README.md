# Dữ liệu demo ngân hàng câu hỏi

`question_bank_demo.json`: 2 bộ đề gốc dùng để phát triển và thử nghiệm (1 Reading 10 câu, 1 Listening 10 câu).
Đây **không phải** đề IELTS chính thức và không đại diện cho điểm band chính thức (xem mục `notice` và `credits` trong file).

## Khác biệt so với file gốc nhận được

Bộ kiểm tra dữ liệu (`questionSchemas.js`) phát hiện 2 chỗ **đáp án chấp nhận vượt quá giới hạn số từ** của chính câu hỏi.
Theo quy tắc IELTS, bài làm vượt giới hạn từ bị tính sai, nên các biến thể này mâu thuẫn với đáp án mẫu và sẽ làm bộ chấm tự động
cho kết quả khó đoán. Đã bỏ các biến thể vượt giới hạn, không đổi gì khác:

| Câu | maxWords | Trước | Sau |
|---|---|---|---|
| `listen-q04` ("Shift start time") | 2 | `3:30`, `half past three`, `3.30` | `3:30`, `3.30` |
| `listen-q07` ("Induction room") | 1 | `204`, `two-oh-four`, `two hundred and four` | `204`, `two-oh-four` |

Nếu muốn giữ các biến thể đó thì phải tăng `max_words` của câu (và hiển thị giới hạn mới cho học viên).

## Nạp vào DB

```bash
cd backend
npm run seed:demo-questions -- --dry-run        # chỉ kiểm tra, không ghi DB
npm run seed:demo-questions                     # nạp (cần Admin đã tạo bằng seed:admin)
npm run seed:demo-questions -- --audio-dir ./thu-muc-chua-audio   # kèm file listening-campus-services.mp3
```

- Chạy lại nhiều lần an toàn (upsert theo `external_id`); chạy lại sẽ ghi đè nội dung câu demo bằng nội dung trong file này.
- File audio `listening-campus-services.mp3` **không đi kèm** gói nhận được. Không có `--audio-dir` hoặc không thấy file thì nhóm Listening
  vẫn được nạp nhưng không có audio (script in cảnh báo).
- Cũng có thể nạp bằng API: tạo nhóm rồi `POST /questions` cho từng câu (đổi `snake_case` sang `camelCase`, xem `docs/HUONG_DAN_SU_DUNG_API.md` bước 10.12). Test tự động kiểm tra cả 20 câu đều được API chấp nhận.
- `duration_seconds`, `test_type`, `assessment_type` của từng bộ chưa được dùng: chúng thuộc về *đề thi/assessment* (làm ở bước sau),
  không phải ngân hàng câu hỏi.
