# Đề xuất API ngân hàng câu hỏi, đề thi, làm bài, chấm bài, thống kê và hỏi đáp (FE → BE)

> Người viết: FE (Đức). Trạng thái: **đề xuất**, chờ Thanh xác nhận hoặc sửa.
> FE đang chạy bằng dữ liệu giả có đúng hình dạng dưới đây (`frontend/src/api/mock/questionsMock.js`, `assessmentsMock.js`, `attemptsMock.js`, `gradingMock.js`).
> Khi API thật xong: đặt `VITE_USE_MOCK_QUESTIONS` / `_ASSESSMENTS` / `_ATTEMPTS` / `_GRADING` = `false` trong `frontend/.env`. Nếu Thanh đổi tên field hay route, ghi vào đây để FE sửa `src/api/services.js`.

Mọi field đều bám theo bảng `questions` trong `sql/02_schema.sql`, viết theo camelCase giống các DTO hiện có:
`content_json` → `content`, `answer_key_json` → `answerKey`, `rubric_json` → `rubric`, `skill_id` → `skill` (mã chữ), `question_type` → `type`.

> **Cập nhật 29/11:** FE đã đổi theo `docs/QUESTION_BANK_DESIGN.md` và `questionSchemas.js` của Thanh (commit `6af4f8c` trên `main`):
> field `type` (không còn `questionType`), lựa chọn `{ value, text }`, đáp án `{ answer, acceptedAnswers, gradingMethod: "normalized_exact" }`,
> trắc nghiệm một đáp án (`responseType: "single_choice"`), điền từ mỗi câu một chỗ trống có `maxWords`. FE kiểm tra dữ liệu giống hệt `validateQuestionPayload`.
> 4 dạng còn lại (`matching`, `short_answer`, `essay`, `file_submission`) vẫn là **đề xuất của FE**, chờ Thanh chốt (xem câu hỏi cuối `QUESTION_BANK_DESIGN.md`).

## Endpoint

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | `/questions` | Admin, Teacher | Query: `page, pageSize, q, skill, topicId, difficulty, type, status`. Bỏ trống `status` thì trả nháp + đã công bố (ẩn `archived`). |
| GET | `/questions/:questionId` | Admin, Teacher | Có `answerKey`, `rubric` (màn quản trị). |
| POST | `/questions` | Admin, Teacher | Body như DTO, trừ `id`, `createdBy`, các mốc thời gian. Trả `201 { data }`. |
| PATCH | `/questions/:questionId` | Admin, Teacher (chủ câu hỏi?) | Gửi từng phần. **Không đổi được `type`.** Lưu trữ = `{ "status": "archived" }`. |
| GET | `/topics` | Đã đăng nhập | `[{ id, slug, name }]`, chỉ topic `active`. |

Lỗi validate dùng format hiện tại: `422 VALIDATION_ERROR` với `details[].field` dạng đường dẫn, ví dụ `content.prompt`, `content.options`, `content.maxWords`, `answerKey.answer`, `answerKey.acceptedAnswers`, `answerKey.maxWords`, `rubric` (giống `path` trong `validateQuestionPayload`). FE đang hiển thị lỗi dưới đúng ô theo các tên này.

## Question DTO

```json
{
  "id": 1,
  "skill": "listening",
  "topicId": 1,
  "topicName": "Education",
  "type": "multiple_choice",
  "difficulty": "easy",
  "points": 1,
  "status": "published",
  "content": { "...": "theo dạng, xem bên dưới" },
  "answerKey": { "...": "theo dạng; null với essay/file_submission" },
  "rubric": null,
  "explanation": "…",
  "createdBy": { "id": 1, "fullName": "System Admin" },
  "createdAt": "2026-10-26T16:00:00.000Z",
  "updatedAt": "2026-10-26T16:00:00.000Z"
}
```

## `content` / `answerKey` theo từng dạng

| type | content | answerKey | Trạng thái |
|---|---|---|---|
| `multiple_choice` | `{ prompt, responseType: "single_choice", options: [{ value: "A", text }] }` (2–8 lựa chọn) | `{ answer: "A", acceptedAnswers: ["A"], gradingMethod: "normalized_exact" }` | ✅ giống BE |
| `true_false_not_given` | `{ prompt, responseType: "single_choice", options: [TRUE, FALSE, NOT GIVEN] }` hoặc YES/NO/NOT GIVEN, mỗi option `{ value, text }` | `{ answer: "NOT GIVEN", acceptedAnswers: ["NOT GIVEN"], gradingMethod }` | ✅ giống BE |
| `fill_blank` | `{ prompt: "The project began in ______.", responseType: "text", maxWords: 1, placeholder? }` | `{ answer: "2019", acceptedAnswers: ["2019"], maxWords: 1, gradingMethod }` | ✅ giống BE |
| `short_answer` | `{ prompt, responseType: "text", maxWords }` | `{ answer, acceptedAnswers, maxWords, gradingMethod }` (giống `fill_blank`, chỉ khác là đề không có ô trống) | ⏳ FE đề xuất |
| `matching` | `{ prompt, items: [{ id: "1", text }], options: [{ id: "A", text }] }` | `{ pairs: { "1": "B", "2": "A" } }` | ⏳ FE đề xuất |
| `essay` | `{ prompt, minWords }` | `null`; `rubric: { criteria: [{ name, maxScore }] }` | ⏳ FE đề xuất |
| `file_submission` | `{ prompt, allowedTypes: ["mp3","wav","webm"], maxFiles }` | `null`; `rubric` như essay | ⏳ FE đề xuất |

Quy tắc chấm tự động FE đang dùng (giống `normalized_exact` của BE):
- Bỏ khoảng trắng thừa, chuẩn hóa NFC, không phân biệt hoa/thường; đúng khi khớp **một** giá trị trong `acceptedAnswers`.
- Câu trắc nghiệm, TFNG, điền từ, trả lời ngắn: đúng thì được đủ `points`, sai thì 0.

## Câu hỏi cần Thanh chốt

1. Giáo viên được sửa câu hỏi của người khác không, hay chỉ câu mình tạo? (FE chưa chặn.)
2. ~~Có cần nhóm câu hỏi ngay không?~~ Thanh đã có `question_groups` + `group_position`. FE sẽ làm màn soạn nhóm (đoạn đọc/audio + các câu) khi có API; cần chốt route, vd `GET/POST /question-groups`.
3. Đồng ý dùng `skill` dạng mã chữ (`listening`…) thay vì `skillId` số?


---

# Phần 2 — Đề thi / bài tập (`/assessments`)

Bám theo bảng `assessments`, `assessment_sections`, `assessment_questions`. FE gửi và nhận **cả cây** phần → câu hỏi trong một đối tượng.

## Endpoint

| Method | Path | Quyền | Ghi chú |
|---|---|---|---|
| GET | `/assessments` | Admin, Manager, Teacher (lớp mình) | Query: `page, pageSize, q, assessmentType, classId, status`. Bỏ trống `status` = nháp + đã công bố. Mỗi dòng kèm `questionCount, totalPoints, sectionCount`, không kèm `sections`. |
| GET | `/assessments/:assessmentId` | như trên | Kèm `sections[].questions[]`. |
| POST | `/assessments` | Admin, Teacher (lớp mình) | Tạo nháp, body như DTO (không có id/status). |
| PATCH | `/assessments/:assessmentId` | Admin, Teacher | **Nháp**: sửa mọi field kể cả `sections` (gửi cả cây; phần/câu có `id` = giữ, không có = thêm, thiếu = xóa). **Đã công bố**: chỉ `title, description, instructions, opensAt, closesAt, releasePolicy`; field khác → `409 CONFLICT`. Lưu trữ = `{ "status": "archived" }`. |
| POST | `/assessments/:assessmentId/publish` | Admin, Teacher | Kiểm tra rồi **đóng băng**: chép `content/answerKey/rubric/explanation` của từng câu vào `*_snapshot_json`. Lỗi → `422` với `details[].field` = `sections`, `sections.<i>`, `classId`... |

Điều kiện công bố FE đang giả định: có tên, có lớp (hoặc `isPublicPractice` — chỉ Admin), ≥ 1 phần, mỗi phần ≥ 1 câu, mọi câu đang `published` trong ngân hàng, `closesAt > opensAt`.

## Assessment DTO

```json
{
  "id": 1,
  "classId": 3,
  "isPublicPractice": false,
  "title": "Mock test tuần 3",
  "description": "",
  "instructions": "",
  "assessmentType": "mock_test",
  "timeLimitMinutes": 60,
  "opensAt": "2026-11-02T01:00:00.000Z",
  "closesAt": null,
  "maxAttempts": 1,
  "releasePolicy": "after_grading",
  "resultsReleased": false,
  "randomizeQuestions": false,
  "shuffleOptions": false,
  "status": "published",
  "publishedAt": "2026-10-29T16:00:00.000Z",
  "questionCount": 3,
  "totalPoints": 4.5,
  "manualGradedCount": 0,
  "sections": [
    {
      "id": 10, "skill": "listening", "title": "Listening", "instructions": "", "position": 0, "timeLimitMinutes": null,
      "questions": [
        {
          "id": 100, "questionId": 2, "position": 0, "type": "fill_blank", "points": 2.5,
          "question": { "id": 2, "skill": "listening", "difficulty": "medium", "topicName": "Travel and Transport", "content": { "...": "..." } }
        }
      ]
    }
  ],
  "createdBy": { "id": 1, "fullName": "System Admin" },
  "createdAt": "…", "updatedAt": "…"
}
```

- `sections[].questions[].id` = `assessment_question_id` (sau này dùng cho autosave `PUT /attempts/:attemptId/answers/:assessmentQuestionId`).
- `question.content`: khi nháp lấy từ ngân hàng; khi đã công bố lấy từ **snapshot**. Màn quản trị có thể nhận thêm đáp án; màn học viên làm bài **không bao giờ** nhận `answerKey`/`rubric`.
- Thời gian là ISO UTC; FE tự đổi sang giờ máy khi hiển thị.

## Câu hỏi cần Thanh chốt (đề thi)

4. PATCH nhận cả cây `sections` như trên, hay tách endpoint riêng cho phần/câu hỏi?
5. Giáo viên có được tạo đề "luyện tập công khai" không (FE đang chỉ cho Admin)?
6. Chọn tự động (ASSESS-03) FE đang làm ở phía client (lấy ngẫu nhiên rồi lưu như chọn tay). Có cần lưu `selectionCriteria` để backend tự chọn lại mỗi lần làm bài không?


---

# Phần 3 — Làm bài và kết quả (học viên)

Bám theo bảng `assessment_attempts`, `attempt_answers`. Quy tắc chấm tự động FE đang mô phỏng nằm ở `frontend/src/api/mock/grading.js` (có thể dùng làm tham chiếu khi viết code chấm ở BE).

## Endpoint

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/me/assessments` | Đề đã công bố của lớp học viên đang học + luyện tập công khai. Mỗi dòng như list `/assessments` kèm `window` (`open` \| `not_open` \| `closed`), `attemptsUsed`, `inProgressAttemptId`, `lastAttemptId`. **Đề xuất mới** (chưa có trong API_CONTRACT). |
| POST | `/assessments/:assessmentId/attempts` | **Idempotent**: đang có lượt `in_progress` thì trả lại lượt đó. Kiểm tra lớp, cửa sổ mở/đóng, `maxAttempts` → `403` / `409`. Server tính `deadlineAt = min(startedAt + timeLimit, closesAt)`. |
| GET | `/attempts/:attemptId` | Chỉ chủ lượt. Trả đề **không có đáp án** + `answers` đã lưu + `serverNow` (FE tính lệch đồng hồ). Lượt quá hạn → server tự chốt trước khi trả. |
| PUT | `/attempts/:attemptId/answers/:assessmentQuestionId` | Body `{ "answer": {...} }`, upsert, gửi lại nhiều lần an toàn. Sau `deadlineAt` + 5 giây ân hạn → `409 ATTEMPT_EXPIRED`; đã nộp → `409 ATTEMPT_ALREADY_SUBMITTED`. |
| POST | `/attempts/:attemptId/submit` | **Idempotent**. Nộp khi đã chạm `deadlineAt` → `auto_submitted`, trước hạn → `submitted`. Chấm tự động câu khách quan, câu essay/file → `grading_status = pending`. |
| GET | `/attempts/:attemptId/result` | Theo `releasePolicy`: chưa được xem → `{ ..., "released": false }` (không điểm, không đáp án). Được xem → kèm điểm, câu trả lời, đáp án đúng, giải thích, nhận xét. |
| GET | `/me/attempts` | Lịch sử của chính học viên; điểm chỉ có khi `released`. |

Server cần một job định kỳ chốt các lượt `in_progress` đã quá `deadlineAt` (học viên đóng trình duyệt) → `auto_submitted` (PRD ATTEMPT-04). Mock đang chốt "lười" mỗi khi lượt đó được đọc.

## Định dạng `answer` theo dạng câu

Theo `content.responseType` của câu:

| type | answer |
|---|---|
| `multiple_choice`, `true_false_not_given` (`single_choice`) | `{ "value": "A" }` / `{ "value": "NOT GIVEN" }` |
| `fill_blank`, `short_answer` (`text`) | `{ "text": "2019" }` |
| `matching` | `{ "pairs": { "1": "B", "2": "A" } }` |
| `essay` | `{ "text": "..." }` |
| `file_submission` | `{ "files": [{ "fileId": 12 }] }`. FE hiện chỉ có `{ name, size }`, sẽ đổi sang `fileId` khi nối `POST /files` (purpose `submission`) |

Chấm: `matching` chấm từng mục, điểm chia đều. Câu dạng text vượt `maxWords` không thể khớp đáp án (vì `acceptedAnswers` đã ≤ `maxWords`), nên tự động bị tính sai; FE chỉ cảnh báo khi đang gõ.

## Câu hỏi cần Thanh chốt (làm bài)

7. Đồng ý thêm `GET /me/assessments` cho màn "Luyện tập & thi thử" không?
8. Điểm từng phần cho câu nhiều chỗ trống/ghép nối (partial credit) — giữ hay chấm cả câu đúng/sai?
9. ~~Trả lời ngắn vượt số từ~~: theo cách chấm của Thanh thì tự bị sai, FE làm theo.


---

# Phần 4 — Nhập câu hỏi từ file (QB-05)

FE đã làm màn `/questions/import`: **FE đọc file Excel `.xlsx`** (sheet đầu tiên) **hoặc CSV** (UTF-8 hoặc Windows-1258, dấu `,` hoặc `;`), kiểm tra từng dòng để xem trước, rồi gửi các dòng hợp lệ dạng JSON. Logic đọc/kiểm tra ở `frontend/src/pages/questions/importCsv.js` và `questionExcel.js`.

**Xuất Excel:** nút "Xuất Excel" ở `/questions` (Admin, GV, Manager) xuất các câu đang lọc, FE tự tạo file `.xlsx` từ `GET /questions` (gọi lần lượt từng trang, `pageSize=100`). Cột giống file nhập nên sửa xong nhập lại được (câu trắc nghiệm).

| Method | Path | Ghi chú |
|---|---|---|
| POST | `/questions/import` | Body `{ "rows": [{ "line": 2, "payload": { ...như body POST /questions } }], "status": "draft" \| "published" }`. Server **kiểm tra lại từng dòng** (không tin FE), nhập dòng hợp lệ, trả `{ createdCount, created: [{ line, id }], failed: [{ line, errors: [] }] }`. |

Khác với API_CONTRACT (đang ghi multipart XLSX): đề xuất nhận JSON để BE không phải tự đọc file Excel. Nếu Thanh muốn BE nhận file (xlsx) thì FE đổi sang gửi multipart.

## Câu hỏi cần Thanh chốt (nhập file)

10. Nhận JSON như trên hay nhận file xlsx/csv multipart?
11. Chủ đề trong file không có trong bảng `topics` (vd "Grammar - Tenses"): để trống (FE đang làm) hay cho Admin tạo topic mới khi nhập?
18. Để xuất Excel, `GET /questions` (với Admin/GV/Manager) có trả kèm `answerKey` và `explanation` không? Nếu danh sách không trả đáp án thì cần thêm `GET /questions/export?…bộ lọc…` trả đủ, hoặc FE phải gọi `GET /questions/:id` cho từng câu (chậm).


---

# Phần 5 — Giáo viên chấm Writing/Speaking (GRADE-02, 03, 05)

Quyền: **Admin** và **giáo viên được phân công lớp** của đề được chấm; **Manager chỉ xem** (theo dõi); đề luyện tập công khai chỉ Admin. Mọi lần chấm lưu `graded_by`, `graded_at`.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/grading/queue` | Query `status=pending\|completed`, `assessmentId`. Mỗi dòng = một lượt đã nộp có câu tự luận: `{ attemptId, assessmentId, title, classId, className, student: { id, fullName }, attemptNo, submittedAt, gradingStatus, manualCount, gradedCount, objectiveScore, totalScore, maxScore }`. Sắp theo `submittedAt` tăng dần. |
| GET | `/grading/attempts/:attemptId` | Như trên + `overallFeedback`, `canGrade`, `sections[].questions[]` gồm `content`, `answer`, `answerKey`, `rubric` (snapshot), `manual`, `isCorrect`, `autoScore`, `manualScore`, `finalScore`, `rubricScores`, `feedback`, `gradingStatus`, `gradedBy`, `gradedAt`. |
| PATCH | `/attempts/:attemptId/answers/:assessmentQuestionId/grade` | Body `{ "rubricScores": [{ "name": "Task Response", "score": 7 }], "score": 6.5, "feedback": "…" }`. `0 ≤ score ≤ points`, mỗi tiêu chí `0 ≤ score ≤ maxScore` → sai trả `422` (field `score`, `rubricScores.<i>`). Ghi `manual_score`, `final_score`, `rubric_scores_json`, `feedback`, `graded_by/at`, `grading_status = graded`. Nếu lượt đã `completed` thì tính lại điểm tổng. |
| POST | `/grading/attempts/:attemptId/finish` | Body `{ "overallFeedback": "…", "complete": true }`. `complete=true` khi còn câu chưa chấm → `409`. Hoàn tất: `teacher_score = Σ final_score câu tự luận`, `total_score = objective + teacher`, `grading_status = completed`, `status = graded`. |
| GET | `/assessments/:assessmentId/results` | Kết quả cả lớp: `{ assessment, rows: [mỗi học viên: lượt điểm cao nhất + số lượt], stats: { submitted, pendingGrading, average } }`. Admin / Manager / giáo viên lớp đó. |

Ghi chú:
- API_CONTRACT đang ghi `PATCH /answers/:answerId/grade`. FE đề xuất dùng `attemptId + assessmentQuestionId` vì FE chưa có `answer_id` (câu bỏ trống có thể chưa có dòng `attempt_answers`). Nếu giữ `answerId` thì DTO ở `GET /grading/attempts/:id` cần trả `answerId` cho từng câu.
- Điểm gợi ý từ rubric ở FE = (tổng điểm tiêu chí / tổng tối đa) × điểm câu, giáo viên sửa được. **Không** tự quy đổi band IELTS (GRADE-06).
- Đính kèm tệp nhận xét (GRADE-02) chờ API `POST /files`.

## Câu hỏi cần Thanh chốt (chấm bài)

12. Dùng `attemptId + assessmentQuestionId` hay `answerId` cho API chấm?
13. Học viên làm nhiều lượt: kết quả lớp lấy lượt **cao nhất** (FE đang làm) hay lượt **mới nhất**?

# Phần 6 — Thống kê (PROGRESS-03, API_CONTRACT mục 8)

`GET /analytics/overview?courseId=&classId=` — Admin / Manager (toàn hệ thống). Cả hai tham số tùy chọn, dùng để lọc phạm vi. Mọi số liệu tính từ dữ liệu thật (PRD AI-02), nên làm bằng SQL `GROUP BY` thay vì tải hết về Node.

```json
{
  "data": {
    "generatedAt": "2026-10-31T14:41:05Z",
    "scope": { "courseId": null, "classId": null },
    "totals": { "courses": 3, "classes": 5, "activeClasses": 4, "students": 42, "publishedAssessments": 9, "submittedAttempts": 120, "pendingGrading": 7 },
    "learning": { "averageCompletion": 63.5, "completedStudents": 8, "notStartedStudents": 5 },
    "scores": {
      "averagePercent": 68.2, "gradedAttempts": 113,
      "bySkill": [{ "skill": "listening", "answers": 540, "averagePercent": 71.4 }, { "skill": "reading", "answers": 0, "averagePercent": null }],
      "distribution": [{ "label": "Dưới 50%", "count": 12 }, { "label": "50–64%", "count": 30 }, { "label": "65–79%", "count": 45 }, { "label": "80–100%", "count": 26 }]
    },
    "activity": [{ "date": "2026-10-18", "submitted": 4 }],
    "classes": [{ "classId": 1, "code": "CA01", "name": "Demo Reading", "courseTitle": "…", "status": "active", "studentCount": 10, "averageCompletion": 55, "assessments": 2, "submittedAttempts": 18, "averageScorePercent": 70.1, "pendingGrading": 1 }],
    "assessments": [{ "assessmentId": 3, "title": "…", "assessmentType": "mock_test", "classId": 1, "className": "Demo Reading", "studentCount": 10, "studentsSubmitted": 8, "submittedAttempts": 9, "averageScorePercent": 72, "pendingGrading": 1, "closesAt": null }]
  }
}
```

Cách FE đang tính (để BE làm giống, file `frontend/src/api/mock/analyticsMock.js`):
- `students`: học viên **khác nhau** có ghi danh `active` trong các lớp thuộc phạm vi. `averageCompletion`: trung bình % hoàn thành bài học (lấy % cao nhất nếu một học viên học nhiều lớp).
- Chỉ tính đề đã công bố (không tính `draft`) và đề **gắn với lớp**; đề luyện tập công khai không thuộc lớp nào nên không vào thống kê theo khóa/lớp.
- Điểm một lượt = `total_score / max_score × 100`; lượt còn chờ chấm (`total_score` null) **không** tính vào điểm trung bình và phân bố.
- `bySkill`: Σ `final_score` / Σ `points` của các câu **đã có điểm**, nhóm theo kỹ năng của phần (section). Câu tự luận chưa chấm bị bỏ qua.
- `activity`: số lượt nộp theo ngày trong 14 ngày gần nhất (giờ địa phương), ngày không có lượt vẫn trả `0`.

## Câu hỏi cần Thanh chốt (thống kê)

14. Giáo viên có được xem thống kê của các lớp mình phụ trách không (PRD 4.2 có nhắc)? FE hiện chỉ mở cho Admin/Manager; nếu cho phép thì BE lọc theo phân công, FE chỉ cần thêm menu.
15. Ngày trong `activity` tính theo múi giờ nào? FE đề xuất `Asia/Ho_Chi_Minh`.

# Phần 7 — Hỏi đáp trong lớp (COMM-01, COMM-02, API_CONTRACT mục 7)

Dùng đúng 2 bảng có sẵn trong `sql/02_schema.sql`: `discussion_threads` (`status` open | closed | hidden) và `discussion_replies` (`status` visible | hidden). Không cần đổi schema.

Quyền (COMM-02, BE kiểm tra ở mọi endpoint):
- **Xem:** học viên có ghi danh `active` trong lớp, giáo viên được phân công lớp, Admin, Cán bộ quản lý.
- **Đặt câu hỏi / trả lời:** học viên của lớp, giáo viên của lớp, Admin. **Manager chỉ xem.**
- **Đóng / mở lại:** người hỏi, giáo viên của lớp, Admin. Chủ đề `closed` không nhận trả lời mới (`409 CONFLICT`).
- **Ẩn / hiện (kiểm duyệt):** giáo viên của lớp, Admin. Học viên không thấy chủ đề/câu trả lời bị ẩn: chủ đề ẩn trả `404`, câu trả lời ẩn bị lọc khỏi danh sách.

| Method | Path | Ghi chú |
|---|---|---|
| GET | `/discussions` | **FE đề xuất thêm.** Chủ đề trong mọi lớp người dùng được xem. Query `classId`, `status`, `q` (tìm trong tiêu đề + nội dung), `mine=true`, `page`, `pageSize`. Mặc định bỏ `hidden`; sắp theo `lastActivityAt` giảm dần. Mỗi dòng: `{ id, classId, className, classCode, title, status, author: { id, fullName, role }, replyCount, teacherReplied, createdAt, lastActivityAt, isMine }`. |
| GET | `/classes/:classId/discussions` | Giống trên nhưng một lớp (như API_CONTRACT). FE dùng được cả hai. |
| POST | `/classes/:classId/discussions` | Body `{ "title": "…", "body": "…" }`. `title` 5–200 ký tự, `body` 1–5000 → sai trả `422` theo field. Trả về chi tiết chủ đề. |
| GET | `/discussions/:threadId` | Như dòng danh sách + `body`, `replies: [{ id, author, body, status, createdAt }]`, `permissions: { reply, close, moderate }` để FE ẩn/hiện nút. |
| POST | `/discussions/:threadId/replies` | Body `{ "body": "…" }`. Cập nhật `lastActivityAt` của chủ đề. Trả về chi tiết chủ đề. |
| PATCH | `/discussions/:threadId` | Body `{ "status": "open" \| "closed" \| "hidden" }`. Trả về chi tiết chủ đề. |
| PATCH | `/discussion-replies/:replyId` | Body `{ "status": "visible" \| "hidden" }`. |

Ghi chú:
- `replyCount` và `teacherReplied` chỉ tính câu trả lời `visible`. `teacherReplied` = có câu trả lời của giáo viên/Admin (để học viên biết câu hỏi đã được giải đáp).
- `lastActivityAt` = thời điểm câu trả lời mới nhất, hoặc `created_at` nếu chưa có. Có thể tính bằng `MAX(reply.created_at)` hoặc thêm cột.
- Nội dung là văn bản thuần, FE hiển thị qua React (tự escape), không render HTML.

## Câu hỏi cần Thanh chốt (hỏi đáp)

16. Có thêm `GET /discussions` (gộp mọi lớp) được không, hay FE chỉ gọi theo từng lớp?
17. Người viết có được **sửa / xóa** câu hỏi, câu trả lời của mình không? FE hiện chưa làm (schema không có cột `edited_at`).
