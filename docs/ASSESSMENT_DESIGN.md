# Thiết kế đề thi (assessment) và làm bài (attempt)

## Mô hình

- **Đề** (`assessments`): thuộc một lớp (hoặc là đề luyện tập công khai do Admin tạo), có loại (`practice | assignment | mock_test`), thời lượng, cửa sổ mở/đóng, số lượt, chính sách công bố kết quả.
- **Section** (`assessment_sections`): mỗi section một kỹ năng (Listening/Reading/...), có thể có thời lượng riêng.
- **Câu trong đề** (`assessment_questions`): tham chiếu câu hỏi gốc (`question_id`, chỉ để truy vết) và giữ **bản snapshot** của nội dung, đáp án, rubric, điểm, giải thích, đoạn đọc/audio của nhóm.

## Vòng đời và quy tắc bất biến

```
draft  --publish-->  published  --archive-->  archived
  |                      |
  +--archive-------------+            (duplicate: tạo draft mới từ bất kỳ đề nào)
```

1. **Đề nháp** đọc câu hỏi "sống": xem trước đúng như sẽ publish (kể cả điểm). Cấu trúc sửa tự do.
2. **Publish** (một transaction): khóa độc quyền dòng đề, khóa chia sẻ các câu nguồn, kiểm tra từng câu (`published`, đúng kỹ năng), rồi sao chép snapshot bằng một câu `UPDATE ... JOIN`, rồi đổi trạng thái.
3. **Đề đã publish chỉ đọc từ snapshot.** Sửa/lưu trữ câu hỏi hoặc nhóm gốc không làm đổi đề. Cấu trúc bị khóa (409). Chỉ sửa được các trường không làm đổi bài đang làm.
4. **Lưu trữ** ẩn đề khỏi học viên nhưng giữ nguyên dữ liệu (lịch sử làm bài sẽ tham chiếu đề này).
5. **Nhân bản** là cách duy nhất để "sửa" cấu trúc đề đã publish: tạo đề nháp mới, đề cũ giữ nguyên.

## Tạo đề tự động

Chọn ngẫu nhiên trong câu **đã publish** đúng kỹ năng của section, bỏ câu đã có trong đề. Hai chế độ: theo câu (lọc `topicId`, `difficulty`, `type`, `groupId`) hoặc theo **nhóm** (chọn trọn đoạn đọc/bài nghe). Dùng bộ sinh ngẫu nhiên có hạt giống (`seed`) nên **tái lập được**; tiêu chí và seed được lưu trong `selection_criteria_json`.

## Đã kiểm chứng

- Test tuần tự (bản giả lập + MySQL thật): quyền theo lớp, mặt nhìn của học viên không có câu hỏi/đáp án, publish, snapshot, khóa cấu trúc, nhân bản, tạo tự động.
- Test **đồng thời** trên MySQL thật: publish song song với thêm câu (cả hai thứ tự xuất hiện), hai publish cùng lúc (đúng một thắng), publish song song với sửa câu gốc (snapshot nhất quán).
- Kiểm tra đột biến: bỏ khóa dòng đề làm test đồng thời fail; bỏ từng bước sao chép snapshot (nội dung, đáp án, điểm, đoạn đọc) đều bị bắt.
- **Chưa có test:** khóa chia sẻ trên câu nguồn lúc kiểm tra (`LOCK IN SHARE MODE`) khi câu bị lưu trữ đúng lúc publish. Nội dung snapshot vẫn nhất quán nhờ sao chép bằng một câu lệnh, khóa này chỉ chặn trường hợp publish một câu vừa bị lưu trữ.

## Làm bài (attempt): các quyết định đã chốt và cài đặt ở M7

| # | Câu hỏi | Quyết định (đã cài đặt) |
|---|---|---|
| 1 | Deadline | `min(started_at + thời lượng, closesAt)`. Thời lượng = `timeLimitMinutes`; nếu đề không có thì tổng thời lượng section (chỉ khi section nào cũng có); không có nữa thì chỉ theo `closesAt`; trống cả hai thì không có deadline (`deadline_at = NULL`) |
| 2 | Thời lượng từng section | Không ép; chỉ để hiển thị |
| 3 | Số lượt | Mỗi học viên một lượt `in_progress` mỗi đề (UNIQUE qua cột sinh `open_flag`); bắt đầu lại trả lượt đó (idempotent); chỉ lượt đã chốt mới tính vào `maxAttempts` |
| 4 | Autosave sát deadline | Nhận tới deadline + `ATTEMPT_AUTOSAVE_GRACE_SECONDS` (mặc định 5s), sau đó 409 `ATTEMPT_CLOSED` và lượt được chốt |
| 5 | Hết giờ mà không nộp | Chốt khi có request chạm tới (lazy) + lệnh quét `npm run attempts:finalize`; trạng thái `auto_submitted`, **`submitted_at = deadline_at`** |
| 6 | Trộn | Seed sinh lúc bắt đầu, lưu ở `shuffle_seed`; thứ tự dẫn xuất từ seed nên tải lại vẫn như cũ. Chỉ trộn câu trong từng section; câu cùng nhóm đứng liền nhau; `shuffleOptions` chỉ cho `multiple_choice` |
| 7 | Xem đáp án/kết quả | Theo `releasePolicy` + `resultsReleased` (M8, đã cài đặt): `after_submit` ngay khi chốt; `after_grading` khi chấm xong; `after_close` từ đúng `closesAt` (không có `closesAt` thì không tự mở); `manual` khi `resultsReleased`; `resultsReleased = true` mở sớm cho mọi chính sách |
| 8 | Điểm hiển thị | Điểm thô và tỉ lệ đúng; **không** quy đổi band (đã cài đặt ở M8) |

### Nguyên tắc cài đặt

- **Khóa dòng thay vì tin thứ tự request:** `start` khóa dòng `users` của học viên (tuần tự hóa theo học viên); autosave và chốt khóa dòng `assessment_attempts` (`FOR UPDATE`) và chạy quyết định nghiệp vụ (`guard`/`decide`) **bên trong** transaction. Nhờ đó nộp song song autosave không để lọt câu trả lời vào lượt đã chốt.
- **Chỉ đọc snapshot:** payload làm bài đọc từ `assessment_questions.*_snapshot_json` (không JOIN câu hỏi gốc) và đi qua `modules/attempt/attemptView.js` (danh sách trắng field, không đáp án/giải thích/rubric).
- **Mốc thời gian cắt về giây:** `DATETIME` làm tròn mili-giây, nên mọi mốc lưu đều cắt về giây trước khi ghi để bản giả lập và MySQL thật cho cùng kết quả.
- **Audio bài nghe:** học viên có lượt làm của đề chứa nhóm dùng audio đó được phát (`fileService.canAccess`, tra theo `audioFileId` trong snapshot nhóm).

### Đã kiểm chứng (M7)

- 16 test API (bản giả lập và MySQL thật): bắt đầu/idempotent, phân quyền, cửa sổ mở/đóng, các nhánh tính deadline, số lượt, autosave và validate, lượt của người khác, hết giờ (đồng hồ giả), nộp idempotent, quét định kỳ, trộn, snapshot, audio, không lộ đáp án (quét khóa và giá trị).
- 9 test đồng thời/ràng buộc trên MySQL thật (bắt đầu song song, nộp song song quét, nộp chen giữa lúc autosave đang ghi, UNIQUE ở tầng DB...).
- **Kiểm tra đột biến:** 20 đột biến (bỏ ân hạn, bỏ kiểm tra chủ lượt/ghi danh/cửa sổ/số lượt, lộ đáp án, đọc câu hỏi sống thay vì snapshot, bỏ quyền audio, bỏ từng khóa dòng, trộn sai...) đều bị test bắt. Một đột biến (bỏ khóa dòng ở autosave) ban đầu **không** bị bắt cho tới khi thêm test cố ý làm chậm câu INSERT để mở rộng cửa sổ đua.
- **Chưa có:** smoke test và Postman cho 4 endpoint làm bài.

## Tự chấm và kết quả (M8)

- **Chấm trong transaction chốt:** `finalize` nhận một hàm chấm thuần (`modules/grading/autoGrade.js`), chạy **cùng khóa dòng** với việc chốt: đọc đáp án từ **snapshot** (`answer_key_snapshot_json`) và các câu trả lời, ghi `is_correct`/`auto_score`/`final_score` cho câu đã có dòng, rồi điểm của lượt (`objective_score`, `total_score`, `max_score`, `grading_status`). Chấm lỗi thì cả việc chốt bị hủy. Nộp song song với quét chỉ chấm một lần. `saved_at` được giữ nguyên (`saved_at = saved_at` chặn `ON UPDATE`).
- **Câu bỏ trống không có dòng:** tính 0 điểm khi đọc kết quả (điểm tối đa lấy từ snapshot nên vẫn đủ).
- **`grading_status` của lượt:** `not_required` khi mọi câu đều tự chấm; `pending` khi có câu cần giáo viên (M9). `status` giữ `submitted`/`auto_submitted`; `graded` dành cho M9.
- **Công bố:** `modules/attempt/release.js` (hàm thuần, fail-closed). Chưa công bố thì `resultView` chỉ trả trạng thái; test quét khóa và giá trị trên mọi payload.
- **Chuẩn hóa `normalized_exact`:** Unicode NFC, bỏ khoảng trắng thừa, không phân biệt hoa/thường; giữ dấu câu và dấu tiếng Việt. Bỏ trống (`null`/chuỗi rỗng) được xử lý riêng, không đi qua chuẩn hóa (tránh `String(null)` khớp đáp án đúng là chữ "null").
- **Đã kiểm chứng:** 11 test API kết quả + 6 test thuần chấm/bảng chân trị công bố + 4 test tích hợp MySQL (chấm trong transaction, song song, chấm lỗi giữa chừng, lịch sử). 20 đột biến đều bị bắt; hai đột biến ban đầu sống sót (bỏ trống bị coi là đúng khi đáp án là "null", quét định kỳ không chấm) đã được thêm test.

## Chấm tay Writing (M9b)

**Ý đồ chung:** chấm tay thêm một "người dùng" mới (giáo viên) tác động lên dữ liệu mà học viên và các tiến trình tự động cũng đang đụng tới. Phần khó không nằm ở công thức điểm mà ở **tính nhất quán**: điểm của lượt phải luôn khớp với điểm các câu, dù nhiều người chấm cùng lúc, chấm lại, hay lượt đang được tự chốt. Mọi quyết định thiết kế dưới đây hướng tới đó.

### Luồng và trạng thái
1. Lúc **chốt lượt** (M8), câu essay *có bài* được đánh dấu `grading_status = 'pending'` (chờ giáo viên, `final_score` còn trống); essay *bỏ trống* được cho 0 điểm và `not_required` (không có gì để chấm, và không chặn công bố `after_grading`). Điểm lượt lúc này chỉ gồm phần tự chấm, lượt `grading_status = 'pending'`.
2. Giáo viên chấm từng câu (`PATCH /answers/:id/grade`). Mỗi lần lưu, **cả điểm câu lẫn điểm lượt được tính lại trong cùng một transaction**: `teacher_score` = tổng điểm các câu chấm tay đã chấm; `total_score` = `objective_score` + `teacher_score`; `grading_status` = `partial` (còn câu chờ) hoặc `completed` (hết). Khi `completed`, `status` của lượt chuyển `graded` kèm người chấm/thời điểm cuối.
3. Chấm lại đi qua đúng đường đó (ghi đè điểm câu, tính lại tổng từ các câu, **không cộng dồn**).

### Điểm câu
`score = (trung bình 4 tiêu chí / 9) × points`, 2 chữ số thập phân (`grading/rubrics.js`, hàm thuần). Không làm tròn kiểu band; gọi là "điểm giáo viên chấm". Điểm theo tiêu chí lưu ở `rubric_scores_json`; `manual_score` và `final_score` hiện bằng nhau (`final_score` là cột sẽ khác `manual_score` nếu sau này có điều chỉnh/phạt).

### Quyền
Admin và giáo viên được phân công lớp của đề chấm được; Manager chỉ xem; đề luyện tập công khai (không có lớp) chỉ Admin chấm. Hàng đợi lọc theo lớp ngay trong truy vấn (`class_teachers`), không lọc sau khi lấy dữ liệu, để phân trang đúng.

### Đồng thời: bài học REPEATABLE READ
`saveGrade` khóa dòng lượt (`FOR UPDATE`) nên mọi người chấm cùng một lượt xếp hàng. Nhưng MySQL mặc định ở mức cách ly REPEATABLE READ: câu SELECT đọc thường đầu tiên của transaction chốt một "ảnh chụp", và các lần đọc thường sau đó (kể cả sau khi đã khóa) vẫn nhìn ảnh cũ. Bản đầu của `saveGrade` đọc tổng điểm bằng đọc thường nên khi hai giáo viên chấm hai câu song song, bên sau **không thấy** điểm câu kia và ghi đè mất nó (test đồng thời trên MySQL thật bắt được: tổng 10 thay vì 15, lượt kẹt ở `partial`). Cách sửa: mọi lần đọc *sau khi khóa* trong `saveGrade` đều là đọc có khóa (`FOR UPDATE`), luôn thấy dữ liệu mới nhất. Bản giả lập trong bộ test **không thể** phát hiện lớp lỗi này (nó xử lý tuần tự), nên các thay đổi kiểu này bắt buộc có test đồng thời trên MySQL thật.

### Riêng tư
Nhận xét và điểm theo tiêu chí của giáo viên chỉ có trong kết quả **đã công bố**; thu hồi công bố thì ẩn lại. Audit ghi điểm trước/sau và cờ chấm lại, **không** ghi nội dung bài viết hay nhận xét. Hàng đợi không chứa toàn văn bài viết.

### Đã kiểm chứng (M9b)
- 12 test API (bản giả lập và MySQL thật): soạn essay, làm bài/autosave, nộp (pending/trống), hàng đợi (phạm vi, thứ tự, phân trang, lọc, đề công khai), xem bài, chấm theo rubric (pending → partial → graded), chấm lại, lỗi 422/409/403/404, riêng tư, snapshot, tự chốt hết giờ.
- 4 test thuần cho rubric + cập nhật test hàm chấm; 7 test tích hợp MySQL mới cho chấm tay (SQL hàng đợi, transaction chấm, song song, hoàn tác).
- **Kiểm tra đột biến:** 21 đột biến, 19 bị bắt và 2 là đột biến tương đương (lớp bảo vệ dư thừa có chủ đích: quyền chấm của Manager chặn ở cả route lẫn service; trần 20.000 ký tự nằm ở cả validator lẫn service). Một đột biến ban đầu sống sót (đọc câu trả lời khi chấm không khóa làm `previous` trong audit sai) đã được thêm phép kiểm tra.

## Speaking: nộp tệp và quyền truy cập tệp (M9c)

**Ý đồ chung:** M9c không thêm cơ chế chấm mới (dùng lại hoàn toàn chấm tay của M9b); phần mới thật sự là **tệp**: học viên nộp ghi âm/video và **lần đầu có người khác ngoài người tải lên được đọc tệp của học viên**. Nên thiết kế tập trung vào (1) tính nhất quán giữa tệp gắn vào câu và điểm lúc chốt, và (2) quyền truy cập tệp.

### Mô hình dữ liệu
Câu trả lời của câu `file_submission` là các dòng `attempt_files` (kind `submission`) gắn vào dòng `attempt_answers` của câu đó (`answer_json` để trống). Tệp nhận xét của giáo viên cũng là `attempt_files` nhưng `kind = 'feedback'`. Cột sinh `submission_file_id` + `UNIQUE` chặn ở **tầng DB** việc dùng lại một tệp *bài nộp* cho nhiều câu, trong khi một tệp *nhận xét* vẫn đính kèm được cho nhiều câu (cùng khuôn với `open_flag` ở M7: cột sinh = NULL khi không áp dụng, UNIQUE bỏ qua NULL).

### Vì sao tải lên và gắn là hai bước riêng
Tải tệp lớn có thể mất lâu; gộp vào một request sẽ giữ khóa dòng lượt (và chặn autosave/nộp) suốt thời gian tải. Tách ra: `POST /files` không đụng lượt, còn `PUT .../files/:fileId` chỉ giữ khóa trong vài câu SQL. Gắn/gỡ tệp theo đúng khuôn của autosave: khóa dòng lượt, `guard` chạy trong transaction, đọc có khóa sau khi khóa.

### Nhất quán với việc chốt lượt
Lúc chốt, hàm chấm cần biết "câu này có bài hay trống". Với file_submission, `finalize` **đếm tệp ngay trong transaction chốt** (đã khóa lượt) rồi mới chấm: có tệp thì chờ giáo viên (`pending`), không có thì 0 điểm không chờ ai. Nhờ cùng một khóa, gắn tệp song song với chốt không thể để lọt tệp sau khi đã chấm "trống" (test đồng thời làm chậm câu INSERT để mở rộng cửa sổ đua và bắt được lỗi này khi bỏ khóa).

### Quyền truy cập tệp (`fileService.canAccess`)
| Tệp | Được tải |
|---|---|
| Bài nộp Speaking | người tải lên; giáo viên **phụ trách lớp của đề** (SQL lọc theo `class_teachers` ngay trong truy vấn); Admin; Manager |
| Tệp nhận xét | người tải; giáo viên phụ trách lớp; Admin; Manager; **học viên của lượt chỉ khi kết quả đã công bố** (dùng chính hàm `resultReleaseState` của chính sách công bố, nên không thể lệch với màn hình kết quả) |
Quyền được kiểm tra khi **cấp URL và khi dùng URL**, nên gỡ giáo viên khỏi lớp hay thu hồi công bố làm mất quyền ngay. Giáo viên **không** xem được tệp chưa gắn vào bài nộp nào (tránh biến API tệp thành kênh đọc kho tệp của học viên). Đề công khai (không có lớp): chỉ người tải + Admin/Manager.

### Còn để ngỏ (đã chốt hoãn)
Không tự xóa tệp ghi âm (giữ như các tệp khác, dọn dẹp để giai đoạn sau); không quét virus; không đo độ dài ghi âm; chưa có lệnh dọn tệp tải lên nhưng không gắn.

### Đã kiểm chứng (M9c)
- 11 test API (bản giả lập và MySQL thật): soạn câu (mặc định, lỗi cấu trúc/kỹ năng), payload làm bài, gắn/gỡ tệp (đúng chủ/loại/giới hạn/idempotent/một tệp một câu/sau khi nộp/hết giờ), tệp đang dùng không xóa được, chấm Speaking (pending/graded, rubric Speaking, chấm lại, quyền), snapshot, quyền tải tệp theo lớp (cả hai chiều, gỡ giáo viên khỏi lớp), tệp nhận xét (quyền, giới hạn 3, công bố/thu hồi).
- 5 test tích hợp MySQL mới: gắn song song (đúng số tệp), một tệp hai câu (kể cả ràng buộc UNIQUE của DB), gắn song song với chốt lượt (12 vòng, chèn chậm), chốt đếm tệp, tệp nhận xét song song + SQL quyền theo lớp.
- **Kiểm tra đột biến:** 20/20 đột biến bị bắt (bỏ phạm vi lớp, tải nhận xét khi chưa công bố, gắn tệp người khác, bỏ kiểm tra loại/giới hạn tệp, gỡ tệp sau khi nộp, bỏ khóa dòng lượt, bỏ đếm tệp khi chốt, bỏ kiểm tra tệp đã dùng, bỏ giới hạn nhận xét...).

