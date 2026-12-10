# Bàn giao cho FE: màn hình làm bài (M7)

> Dành cho bạn làm giao diện (và AI hỗ trợ). Đọc cùng `docs/API_CONTRACT.md` (mục "Quyết định Làm bài") và Swagger `/api/v1/docs` (tag **Attempts**).
> Backend M7 (làm bài), M8 (tự chấm + kết quả) và M9a-M9b (matching, short_answer, essay + chấm tay Writing) đã chạy và có test. **M9d (chọn nhiều đáp án, dạng `multiple_select`) đã có: đọc mục 18.** **Đọc mục 10 (Writing), mục 11 (giao diện chấm của giáo viên) và mục 12 (Speaking: nộp tệp, nghe/chấm, tệp nhận xét).** Màn hình "Làm bài" hiện dùng 8 dạng câu hỏi (dạng thứ 8 `multiple_select`, mục 18): `multiple_choice`, `true_false_not_given`, `fill_blank`, `matching`, `short_answer` (mục 9), `essay` (Writing, mục 10) và `file_submission` (Speaking, mục 12).

## 1. Việc FE cần làm (checklist)

- [ ] **Nút "Làm bài" / "Tiếp tục"** trên trang chi tiết đề: gọi `POST /assessments/:id/attempts`. Trả **201** (lượt mới) hoặc **200** (lượt đang làm dở): xử lý như nhau, đều dẫn vào màn hình làm bài.
  Khi `availability` của đề là `not_open_yet` hoặc `closed` thì ẩn/vô hiệu nút (server vẫn chặn bằng 409).
- [ ] **Màn hình làm bài**: dựng từ `sections[].questions[]` **theo đúng thứ tự mảng nhận được** (server đã trộn), đánh số bằng `question.number`.
- [ ] **Đoạn đọc / bài nghe**: ghép câu với nhóm bằng `question.groupId` ↔ `section.groups[].id`. Đoạn đọc (`passageText`) chỉ gửi **một lần** mỗi nhóm; câu cùng nhóm đứng liền nhau.
- [ ] **Audio**: với nhóm có `audioFileId`, gọi `POST /files/:audioFileId/access-url` (Bearer) lấy `{ url, expiresInSeconds }`, ghép `url` vào origin của API rồi gán cho thẻ `<audio>`. URL hết hạn thì xin lại. Không lưu URL lâu dài.
- [ ] **Đếm ngược**: hiển thị từ `remainingSeconds`, **đồng bộ lại mỗi lần nhận response** (start, GET, autosave đều trả `remainingSeconds` và `serverTime`). `remainingSeconds === null` nghĩa là không giới hạn thời gian (ẩn đồng hồ).
- [ ] **Autosave** từng câu bằng `PUT` (xem mục 3), **gửi tuần tự theo từng câu**.
- [ ] **Hết giờ / nộp bài** (xem mục 4).
- [ ] **Tải lại trang giữa chừng**: gọi lại `POST /assessments/:id/attempts` (hoặc `GET /attempts/:id` nếu đã biết id). Câu trả lời đã lưu nằm trong `question.answer`, điền lại vào giao diện.
- [ ] **Hiển thị lỗi** theo envelope `{ error: { code, message, details }, requestId }` (xem mục 5).
- [ ] **Nhãn lựa chọn A/B/C/D**: tạo theo **vị trí hiển thị** (lựa chọn có thể bị trộn), nhưng khi gửi lên server dùng `option.value`.

**FE không nên làm:** tự tính hết giờ bằng đồng hồ máy để khóa bài/nộp hộ (chỉ dùng để hiển thị); tự đánh số câu; tự trộn thứ tự; lưu đáp án vào localStorage thay cho autosave.

## 2. Luồng tổng quát

```
Trang đề ──POST /assessments/:id/attempts──► Màn hình làm bài (attempt in_progress)
                                               │  mỗi lần chọn/gõ: PUT /attempts/:id/answers/:aqId  (tuần tự theo câu)
                                               │  tải lại trang:   POST .../attempts (200) hoặc GET /attempts/:id
                                               ▼
                           bấm Nộp bài  ──POST /attempts/:id/submit──►  status = submitted
                           hết giờ (remainingSeconds = 0) ─ gửi nốt autosave rồi submit ─► submitted hoặc auto_submitted
                           (server cũng tự chốt khi có request chạm tới/lệnh quét: auto_submitted)
```

Trạng thái lượt: `in_progress` → `submitted` | `auto_submitted` (M8 sẽ thêm `graded`). Sau khi chốt, lượt chỉ đọc.

## 3. Các endpoint (JSON mẫu lấy từ response thật)

### 3.1 Bắt đầu: `POST /assessments/:assessmentId/attempts` (không có body)

```jsonc
// 201 (mới) hoặc 200 (lượt đang làm dở). Đã rút gọn.
{ "data": {
  "id": 1, "assessmentId": 1, "attemptNo": 1, "status": "in_progress",
  "startedAt": "2026-12-01T09:00:00.000Z", "deadlineAt": "2026-12-01T10:00:00.000Z",   // deadlineAt = null nếu không giới hạn
  "submittedAt": null, "timeSpentSeconds": null,
  "serverTime": "2026-12-01T09:00:00.000Z", "remainingSeconds": 3600,
  "assessment": { "id": 1, "title": "Reading mock 1", "type": "mock_test", "instructions": null, "timeLimitMinutes": 60 },
  "sections": [ {
    "id": 1, "skill": "reading", "title": "Reading", "instructions": null, "position": 1, "timeLimitMinutes": null,
    "groups": [ { "id": 1, "title": "Passage 1", "instructions": null, "passageText": "Wetlands were once seen as ...", "audioFileId": null, "hasAudio": false } ],
    "questions": [
      { "id": 1, "number": 1, "type": "true_false_not_given", "points": 1, "groupId": 1, "answer": null, "savedAt": null,
        "content": { "prompt": "The marsh was drained in 1950.", "responseType": "single_choice",
                     "options": [ { "value": "TRUE", "text": "Option TRUE" }, { "value": "FALSE", "text": "..." }, { "value": "NOT GIVEN", "text": "..." } ] } },
      { "id": 2, "number": 2, "type": "multiple_choice", "points": 1, "groupId": 1, "answer": null, "savedAt": null,
        "content": { "prompt": "What is the main idea?", "responseType": "single_choice",
                     "options": [ { "value": "C", "text": "Option C" }, { "value": "B", "text": "Option B" } /* ... đã bị trộn */ ] } },
      { "id": 3, "number": 3, "type": "fill_blank", "points": 1, "groupId": null, "answer": null, "savedAt": null,
        "content": { "prompt": "The project began in ______.", "responseType": "text", "maxWords": 1, "placeholder": "One word" } }
    ] } ]
} }
```

- `question.id` chính là `assessmentQuestionId` dùng cho autosave.
- `fill_blank`: `maxWords` là gợi ý "không quá N từ" (server **không chặn** lúc gõ; việc áp giới hạn là lúc chấm).
- `groupId: null` = câu lẻ không thuộc đoạn đọc/bài nghe.

### 3.2 Tiếp tục / xem lại: `GET /attempts/:attemptId`

Cùng cấu trúc như trên, `question.answer` là câu trả lời đã lưu (hoặc `null`). Nếu lượt đã quá hạn, request này **chốt lượt** và trả `status: "auto_submitted"`.

### 3.3 Autosave: `PUT /attempts/:attemptId/answers/:assessmentQuestionId`

```jsonc
// Body
{ "answer": "B" }      // multiple_choice / true_false_not_given: một option.value. fill_blank: chuỗi (≤ 300 ký tự). null = bỏ chọn/xóa
// 200
{ "data": { "assessmentQuestionId": 1, "answer": "TRUE", "savedAt": "2026-12-01T09:05:30.000Z", "status": "in_progress",
            "serverTime": "2026-12-01T09:05:30.000Z", "remainingSeconds": 3270 } }
```

- `answer` của `multiple_choice`/`true_false_not_given` phải đúng `value` (phân biệt hoa/thường), sai thì 422.
- `fill_blank`: server cắt khoảng trắng hai đầu; chuỗi chỉ có khoảng trắng nghĩa là xóa (`answer: null` trong response).
- **Gửi tuần tự theo từng câu.** Cách an toàn: mỗi câu giữ một hàng đợi nhỏ, chỉ gửi bản mới nhất sau khi lần trước đã trả về (debounce khi gõ, gửi ngay khi chọn đáp án). Retry khi mất mạng là an toàn (cùng nội dung ghi đè cùng nội dung).
- Nhận được tới `deadlineAt` + 5 giây (ân hạn). Quá mức đó: **409 `ATTEMPT_CLOSED`**.

### 3.4 Nộp bài: `POST /attempts/:attemptId/submit` (không có body)

```jsonc
{ "data": { "id": 1, "assessmentId": 1, "attemptNo": 1, "status": "submitted",
            "startedAt": "...", "deadlineAt": "...", "submittedAt": "2026-12-01T09:20:00.000Z", "timeSpentSeconds": 1200,
            "serverTime": "...", "remainingSeconds": 0 } }
```

Gọi lại nhiều lần vẫn trả đúng kết quả đó (idempotent), nên nút "Nộp" có thể bấm hai lần hoặc tự retry khi mạng lỗi. Chưa có điểm trong response (M8).

## 4. Xử lý hết giờ (khuyến nghị)

```js
// Khi đồng hồ hiển thị về 0 (hoặc người dùng bấm Nộp):
await flushPendingAutosaves();                 // gửi nốt các câu đang chờ (nếu còn trong ân hạn thì server vẫn nhận)
const res = await post(`/attempts/${id}/submit`);
if (res.ok) showSubmittedScreen(res.data);     // status: 'submitted' hoặc 'auto_submitted'
// Nếu bất kỳ request nào trả 409 ATTEMPT_CLOSED: lượt đã bị chốt -> GET /attempts/:id rồi chuyển sang màn hình đã nộp.
```

Vì server tự chốt khi hết giờ, màn hình "đã nộp" phải hiển thị được cả hai trạng thái `submitted` và `auto_submitted` (có thể ghi chú "Hết giờ, bài đã được tự động nộp").

## 5. Mã lỗi liên quan

| HTTP | `error.code` | Khi nào | FE nên làm |
|---|---|---|---|
| 401 | `UNAUTHENTICATED` | Token hết hạn | Refresh token rồi thử lại (xem API_CONTRACT mục 0) |
| 403 | `FORBIDDEN` | Không phải học viên / không đúng lớp | Báo không có quyền |
| 404 | `NOT_FOUND` | Đề nháp/lưu trữ/không có; lượt không phải của mình; câu không thuộc lượt | Quay về danh sách |
| 409 | `ASSESSMENT_NOT_OPEN` | Chưa tới `opensAt` | Báo "chưa mở", hiển thị `opensAt` |
| 409 | `ASSESSMENT_CLOSED` | Đã qua `closesAt` | Báo "đã đóng" |
| 409 | `ATTEMPT_LIMIT_REACHED` | Hết số lượt (`maxAttempts`) | Báo hết lượt |
| 409 | `ATTEMPT_CLOSED` | Autosave khi lượt đã nộp hoặc quá hạn (với câu trả lời hợp lệ; câu trả lời sai định dạng vẫn nhận 422 trước) | `GET /attempts/:id`, chuyển sang màn hình đã nộp |
| 422 | `VALIDATION_ERROR` | Câu trả lời sai (không thuộc lựa chọn, quá dài, field lạ) | Báo lỗi, không retry nguyên văn |

## 6. Dữ liệu để FE tự thử (test nhanh)

1. Admin tạo khóa học, lớp, ghi danh học viên; giáo viên (hoặc Admin) tạo câu hỏi (có thể dùng `npm run seed:demo-questions`), tạo đề, thêm section/câu, **publish** (`POST /assessments/:id/publish`).
2. Đăng nhập bằng học viên đã ghi danh, gọi `POST /assessments/:id/attempts`.
3. Muốn thử hết giờ nhanh: tạo đề `timeLimitMinutes: 1`, bắt đầu, đợi ~70 giây rồi `GET /attempts/:id`: `status` sẽ là `auto_submitted`.
4. Muốn thử trộn: bật `randomizeQuestions` và `shuffleOptions` khi tạo đề (không đổi được sau publish).

## 7. Việc sẽ đến ở các bước sau (để FE chuẩn bị chỗ trên giao diện)

- ~~**M9d:** dạng câu chọn nhiều đáp án~~ đã có (mục 18); hàng đợi chấm của giáo viên và trạng thái lượt `graded` đã có từ M9b. (`releaseReason: "waiting_for_grading"` với chính sách `after_grading` xem mục 10.)

## 8. Màn hình kết quả và lịch sử (M8)

### 8.1 Việc FE cần làm (checklist)

- [ ] **Sau khi nộp** (hoặc khi nhận `409 ATTEMPT_CLOSED`/`auto_submitted`): gọi `GET /attempts/:id/result` và rẽ nhánh theo **`released`** (không tự suy ra từ `status`).
- [ ] **`released: false`** → màn hình "Đã nộp, chờ công bố kết quả". Hiển thị lý do theo `releaseReason` (bảng bên dưới); nếu `releasesAt` khác `null` thì hiển thị "Kết quả mở lúc ...". **Không có** điểm/đáp án trong trường hợp này, đừng chờ.
- [ ] **`released: true`** → màn hình kết quả: điểm tổng (`score.rawScore` / `score.maxScore`), **tỉ lệ đúng `score.percentage`**, số câu đúng/đã làm/tổng. **Không hiển thị band** (hệ thống không quy đổi band).
- [ ] **Từng câu:** dựng lại đề bằng `sections[].questions[]` (đúng thứ tự, `number`, `groups` cho đoạn đọc/bài nghe giống màn làm bài). Mỗi câu có `answer` (câu trả lời của học viên, `null` = bỏ trống), `isCorrect`, `score`/`maxScore`, `correctAnswer`, `explanation`; câu `fill_blank` có thêm `acceptedAnswers` (các đáp án chấp nhận). Điểm theo section: `sections[].score`.
- [ ] **Lịch sử:** trang "Bài đã làm" gọi `GET /me/attempts?page=&pageSize=` (và `&assessmentId=` để lọc theo đề). Hiển thị `score` nếu khác `null`; nút "Xem kết quả" chỉ bật khi `released` là `true`, còn lại hiển thị trạng thái chờ.
- [ ] Lượt `in_progress` trong lịch sử: cho phép "Tiếp tục làm" (gọi lại `POST /assessments/:id/attempts`). Lưu ý lượt đã quá hạn mà chưa ai chạm tới có thể còn hiện `in_progress` cho tới khi mở lại (khi đó server chốt và chấm nó) hoặc lệnh quét chạy.

### 8.2 Bảng `releaseReason`

| `released` | `releaseReason` | Nghĩa | Gợi ý hiển thị |
|---|---|---|---|
| false | `not_submitted` | Lượt chưa nộp/chưa chốt | "Bài đang làm dở" |
| false | `waiting_for_close` | Chính sách `after_close`, chưa tới `closesAt` | "Kết quả mở lúc {releasesAt}" |
| false | `no_close_time` | `after_close` nhưng đề không có giờ đóng | "Giáo viên sẽ công bố kết quả" |
| false | `waiting_for_teacher` | Chính sách `manual`, giáo viên chưa công bố | "Chờ giáo viên công bố" |
| false | `waiting_for_grading` | Chính sách `after_grading`, còn câu chờ chấm (M9) | "Đang chấm" |
| false | `not_graded` / `unknown_policy` | Hiếm gặp (dữ liệu chưa chấm / chính sách lạ) | "Chưa có kết quả" |
| true | `after_submit` / `after_grading` / `after_close` / `released_by_teacher` | Đã công bố | Hiển thị đầy đủ |

Giáo viên có thể công bố sớm (hoặc thu hồi) bằng `PATCH /assessments/:id` với `{ "resultsReleased": true|false }`; FE staff nên có công tắc này trên trang quản lý đề (nếu chưa có thì ghi vào danh sách việc cần làm của giao diện giáo viên).

### 8.3 JSON mẫu (lấy từ response thật, đã rút gọn)

```jsonc
// GET /attempts/1/result: ĐÃ công bố
{ "data": {
  "id": 1, "assessmentId": 1, "attemptNo": 1, "status": "submitted",
  "startedAt": "2026-12-01T09:00:00.000Z", "submittedAt": "2026-12-01T09:20:00.000Z", "timeSpentSeconds": 1200,
  "released": true, "releasePolicy": "after_submit", "releaseReason": "after_submit", "releasesAt": null,
  "score": { "rawScore": 1, "maxScore": 3, "percentage": 33.3, "correctCount": 1, "answeredCount": 2, "totalQuestions": 2 },
  "assessment": { "id": 1, "title": "Reading mock 1", "type": "mock_test" },
  "sections": [ { "id": 1, "skill": "reading", "title": "Reading", "position": 1, "score": { "rawScore": 1, "maxScore": 3 }, "groups": [],
    "questions": [
      { "id": 1, "number": 1, "type": "multiple_choice", "points": 1, "groupId": null,
        "content": { "prompt": "What is the main idea?", "responseType": "single_choice", "options": [ { "value": "A", "text": "Option A" }, { "value": "B", "text": "Option B" }, { "value": "C", "text": "Option C" } ] },
        "answer": "B", "isCorrect": true, "score": 1, "maxScore": 1, "correctAnswer": "B", "explanation": "Paragraph B states the main idea." },
      { "id": 2, "number": 2, "type": "fill_blank", "points": 2, "groupId": null,
        "content": { "prompt": "The project began in ______.", "responseType": "text", "maxWords": 1 },
        "answer": "2020", "isCorrect": false, "score": 0, "maxScore": 2, "correctAnswer": "2019", "acceptedAnswers": ["2019"], "explanation": "See paragraph B." } ] } ]
} }

// GET /attempts/2/result: CHƯA công bố (chính sách manual): chỉ có trạng thái
{ "data": { "id": 2, "assessmentId": 2, "attemptNo": 1, "status": "submitted", "startedAt": "...", "submittedAt": "...", "timeSpentSeconds": 1200,
            "released": false, "releasePolicy": "manual", "releaseReason": "waiting_for_teacher", "releasesAt": null } }

// GET /me/attempts
{ "data": [ { "id": 2, "attemptNo": 1, "status": "submitted", "assessment": { "id": 2, "title": "Reading mock 1", "type": "mock_test" },
              "startedAt": "...", "submittedAt": "...", "timeSpentSeconds": 1200, "released": false, "releaseReason": "waiting_for_teacher", "releasesAt": null, "score": null },
            { "id": 1, "attemptNo": 1, "status": "submitted", "assessment": { "id": 1, "title": "Reading mock 1", "type": "mock_test" },
              "startedAt": "...", "submittedAt": "...", "timeSpentSeconds": 1200, "released": true, "releaseReason": "after_submit", "releasesAt": null,
              "score": { "rawScore": 1, "maxScore": 3, "percentage": 33.3 } } ],
  "pagination": { "page": 1, "pageSize": 20, "totalItems": 2, "totalPages": 1 } }
```

### 8.4 Quy tắc chấm (để hiển thị cho học viên hiểu)

Chấm tự động cho `multiple_choice`, `true_false_not_given`, `fill_blank`, `matching`, `short_answer`: so khớp không phân biệt hoa/thường và bỏ khoảng trắng thừa, nhưng **vẫn phân biệt dấu câu và dấu tiếng Việt** (ví dụ "Café" khác "Cafe"). Đúng được trọn điểm của câu, sai hoặc bỏ trống được 0 (không có điểm một phần).

## 9. Hai dạng câu hỏi mới: `matching` và `short_answer` (M9a)

Cả hai dùng **đúng các endpoint và payload** ở mục 3 (không có endpoint mới), chỉ khác giá trị `type` và cách hiển thị. FE chỉ cần thêm hai cách hiển thị.

### 9.1 `matching` (ghép tiêu đề với đoạn văn)

- **Mỗi mục cần ghép là một câu** trong `sections[].questions[]` (ví dụ "Paragraph B"), cùng `groupId` với đoạn đọc. `content.options` là **danh sách tiêu đề** (`value`: `i`, `ii`, `iii`... và `text`: nội dung tiêu đề).
- **Cách hiển thị gợi ý:** mỗi mục một dropdown/ô chọn lấy từ `content.options` của chính câu đó. Cũng có thể hiển thị danh sách tiêu đề **một lần** phía trên nhóm (lấy `content.options` của câu đầu tiên trong nhóm) rồi cho mỗi mục chọn; hai cách đều đúng vì danh sách tiêu đề giống nhau ở mọi câu của nhóm.
- **Không trộn:** thứ tự `options` luôn cố định theo đề (kể cả khi đề bật `shuffleOptions`); hãy hiển thị đúng thứ tự nhận được.
- **Gửi lên server** đúng `option.value` (ví dụ `"iii"`), **không** gửi nhãn hiển thị (`text`). Gửi giá trị không có trong danh sách hoặc sai hoa/thường thì 422.
- Một tiêu đề **được phép chọn cho nhiều mục** (đề IELTS có thể ghi "you may use any heading more than once"): đừng tự ý khóa tiêu đề đã chọn trừ khi hướng dẫn của đề (`instructions`) nói khác.
- Bỏ chọn: gửi `{ "answer": null }`.

```jsonc
{ "id": 11, "number": 3, "type": "matching", "points": 1, "groupId": 4, "answer": null, "savedAt": null,
  "content": { "prompt": "Which heading fits paragraph B?", "responseType": "single_choice",
               "options": [ { "value": "i", "text": "The origins of the river" }, { "value": "ii", "text": "A surprising discovery" }, { "value": "iii", "text": "Early trade routes" } /* ... */ ] } }
```

### 9.2 `short_answer` (trả lời ngắn)

- Giống `fill_blank` về dữ liệu (`content.responseType: "text"`, `maxWords`, `placeholder`) và cách gửi (`{ "answer": "chuỗi" }`), nhưng **câu hỏi đứng riêng, không có ô trống `______`**: hiển thị `content.prompt` như một câu hỏi và một ô nhập bên dưới.
- `maxWords` là gợi ý "không quá N từ" (server không chặn lúc gõ; việc áp giới hạn là lúc chấm). Nên hiển thị bộ đếm từ hoặc nhắc nhở.
- Kết quả đã công bố có thêm `acceptedAnswers` (các cách viết được chấp nhận) giống `fill_blank`.

### 9.3 Kết quả của hai dạng mới

Dùng đúng cấu trúc ở mục 8: mỗi câu có `answer`, `isCorrect`, `score`, `maxScore`, `correctAnswer`, `explanation`. Khác biệt nhỏ: `matching` **không** có `acceptedAnswers` (chỉ một tiêu đề đúng, hiển thị `correctAnswer`), còn `short_answer` có `acceptedAnswers`. Mỗi mục `matching` được chấm **độc lập** (đúng mục nào được điểm mục đó, kể cả khi hai mục cùng đáp án).

## 10. Học viên làm bài Writing (`essay`, M9b)

### 10.1 Việc FE cần làm (giao diện học viên)

- [ ] **Ô soạn thảo nhiều dòng** cho câu `type: "essay"` (`content.responseType = "long_text"`). Hiển thị `content.prompt`, `content.placeholder`.
- [ ] **Bộ đếm từ** và nhắc **"Viết ít nhất `content.minWords` từ"**. `minWords` chỉ là hướng dẫn: **không chặn nộp** (IELTS trừ điểm chứ không cấm bài ngắn); chỉ cảnh báo khi nộp mà chưa đủ. Dùng `wordCount` trong response autosave làm số chuẩn (cùng cách đếm giáo viên thấy), có thể tự đếm tạm phía client giữa hai lần autosave.
- [ ] **Autosave** vẫn là `PUT /attempts/:id/answers/:assessmentQuestionId` với `{ "answer": "văn bản" }` (debounce khi gõ, gửi **tuần tự theo câu** như mục 3.3). Server giữ **nguyên văn** (xuống dòng, khoảng trắng); tối đa **20.000 ký tự** (quá thì 422); chuỗi toàn khoảng trắng nghĩa là bỏ trống.
- [ ] **Kết quả:** câu essay có thể ở trạng thái **chờ chấm** (xem 10.3). Đừng hiển thị 0 điểm cho câu đang chờ.
- [ ] Một đề có thể có **cả câu tự chấm lẫn essay** (ví dụ section Reading + section Writing). Mỗi section có `skill` riêng: hiển thị theo `sections[]` như thường.

```jsonc
// Câu essay trong payload làm bài (start/get). KHÔNG có rubric, điểm hay đáp án.
{ "id": 1, "number": 1, "type": "essay", "points": 9, "groupId": null, "answer": null, "savedAt": null,
  "content": { "prompt": "The chart shows internet use by age group. Summarise the information.", "responseType": "long_text", "minWords": 150, "placeholder": "Write at least 150 words" } }
// Response autosave của essay có thêm wordCount
{ "data": { "assessmentQuestionId": 1, "answer": "The chart compares ...", "savedAt": "...", "status": "in_progress", "serverTime": "...", "remainingSeconds": 3600, "wordCount": 19 } }
```

### 10.2 Cách tính điểm (để giải thích cho học viên)

Giáo viên chấm **4 tiêu chí IELTS Writing**, mỗi tiêu chí 0-9 (bước 0,5): Task Achievement / Response, Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy. **Điểm câu = trung bình 4 tiêu chí / 9 × điểm tối đa của câu** (ví dụ Task 1 = 9 điểm, Task 2 = 18 điểm, tùy đề). Hệ thống **không** làm tròn kiểu band và gọi đó là "điểm giáo viên chấm".

### 10.3 Kết quả có câu chờ chấm

Khi lượt có essay có bài, giáo viên chưa chấm xong thì `status` của lượt vẫn là `submitted`/`auto_submitted` (khi chấm xong hết: `graded`). Tùy `releasePolicy`:

- `after_grading`: `GET /attempts/:id/result` trả `released: false`, `releaseReason: "waiting_for_grading"`: hiển thị "Đang chấm bài". Khi giáo viên chấm xong hết thì mở (`released: true`, `status: "graded"`).
- `after_submit` / `after_close` / `manual` (đã tới lúc mở): trả kết quả **tạm thời**: `score.complete = false`, `score.pendingCount > 0`, `score.percentage = null`, `score.rawScore` chỉ gồm phần đã chấm; câu essay có `gradingStatus: "pending"` và `score: null`. **Chỉ hiện tỉ lệ khi `complete = true`.**
- Essay **bỏ trống** có `gradingStatus: "not_required"`, `score: 0` và không chờ ai chấm.

```jsonc
// Câu essay trong kết quả ĐÃ công bố và đã chấm (đã rút gọn)
{ "id": 1, "number": 1, "type": "essay", "points": 9, "answer": "The chart compares ...", "isCorrect": null,
  "score": 6.75, "maxScore": 9, "gradingStatus": "graded", "wordCount": 19,
  "rubricScores": [ { "key": "task_response", "label": "Task Achievement / Response", "score": 7, "maxScore": 9 },
                    { "key": "coherence_cohesion", "label": "Coherence and Cohesion", "score": 6.5, "maxScore": 9 },
                    { "key": "lexical_resource", "label": "Lexical Resource", "score": 6.5, "maxScore": 9 },
                    { "key": "grammatical_range_accuracy", "label": "Grammatical Range and Accuracy", "score": 7, "maxScore": 9 } ],
  "feedback": "Clear overview. Add more data comparisons and watch article use.", "gradedAt": "2026-12-01T10:00:00.000Z", "explanation": "Band 7 answers describe the main trends." }
// score của lượt (essay duy nhất đã chấm)
"score": { "rawScore": 6.75, "maxScore": 9, "percentage": 75, "complete": true, "correctCount": 0, "answeredCount": 1, "totalQuestions": 1, "pendingCount": 0 }
```

Lưu ý: câu essay **không có** `correctAnswer`/`acceptedAnswers` (không có đáp án chuẩn) và `isCorrect` là `null`; `correctCount` chỉ đếm câu tự chấm. `feedback` và `rubricScores` chỉ có khi kết quả đã công bố và câu đã chấm. Nếu giáo viên **chấm lại** sau khi đã công bố thì điểm đổi theo, nên FE đừng cache kết quả quá lâu.

## 11. Giao diện chấm của giáo viên (M9b)

Dành cho **giao diện giáo viên/Admin**. Quyền: **Admin** và **giáo viên được phân công lớp của đề** chấm được; **Manager chỉ xem** (`canGrade: false`: ẩn/vô hiệu nút Lưu điểm); giáo viên lớp khác nhận 403; đề luyện tập công khai (không thuộc lớp) chỉ Admin chấm.

### 11.1 Việc FE cần làm (checklist)

- [ ] **Trang "Hàng đợi chấm"** gọi `GET /grading/queue` (Bearer): bảng gồm học viên (`student.fullName`), đề (`assessment.title`), lớp (`class.name`, có thể `null` với đề công khai), câu (`question.prompt`), số từ (`wordCount`), giờ nộp (`submittedAt`), trạng thái (`gradingStatus`). Mặc định **chờ chấm, cũ nhất trước** (chấm bài nộp sớm trước). Có bộ lọc `classId`, `assessmentId`, tab `status=pending|graded`, phân trang. Giáo viên chỉ thấy lớp mình; Admin/Manager thấy tất cả.
- [ ] **Trang "Chấm bài"** (bấm vào một dòng): gọi `GET /answers/:answerId` lấy bài viết (`answer.text`, giữ xuống dòng), `answer.wordCount`, `question.minWords`, `question.prompt`, `question.explanation` (gợi ý/đáp án mẫu của giáo viên), `question.rubric.criteria` (4 tiêu chí kèm nhãn) và kết quả đã chấm (nếu chấm lại).
- [ ] **Form chấm:** 4 ô điểm theo `rubric.criteria[].key`, mỗi ô **0-9, bước 0,5** (dropdown hoặc input step 0.5); ô nhận xét (`feedback`, ≤ 5.000 ký tự, tùy chọn); nút **Lưu điểm** gọi `PATCH /answers/:answerId/grade`. FE nên **hiển thị trước điểm câu** (trung bình 4 ô / 9 × `question.maxScore`) để giáo viên thấy ngay, nhưng điểm chính thức là `grading.score` do server trả về.
- [ ] **Sau khi lưu:** response trả lại đúng cấu trúc của `GET /answers/:answerId` (đã có `grading`), dùng để cập nhật màn hình; chuyển sang bài kế tiếp trong hàng đợi.
- [ ] **Chấm lại:** cho phép mở bài `graded` và sửa điểm/nhận xét (vẫn `PATCH` cùng endpoint). Nếu kết quả đã công bố thì điểm học viên đổi theo: nên có cảnh báo "Học viên sẽ thấy điểm mới".
- [ ] **Xử lý lỗi:** 422 (chỉ rõ tiêu chí sai: `details[].field` dạng `rubricScores.task_response`), 409 `NOT_GRADABLE`/`ATTEMPT_NOT_SUBMITTED` (bài không còn chấm được: tải lại hàng đợi), 403 (hết quyền), 404.
- [ ] **Công tắc công bố** `resultsReleased` trên trang quản lý đề (mục 8.2) cho chính sách `manual`.

### 11.2 JSON mẫu (từ response thật, đã rút gọn)

```jsonc
// GET /grading/queue
{ "data": [ { "answerId": 1, "attemptId": 1, "attemptNo": 1, "submittedAt": "2026-12-01T09:30:00.000Z", "gradingStatus": "pending", "score": null, "gradedAt": null,
              "student": { "id": 5, "fullName": "Nguyen Van A" }, "assessment": { "id": 1, "title": "Writing Task 1" }, "class": { "id": 1, "name": "Lớp A" },
              "question": { "assessmentQuestionId": 1, "type": "essay", "prompt": "The chart shows ...", "minWords": 150, "maxWords": null, "maxScore": 9 }, "wordCount": 19 } ],
  "pagination": { "page": 1, "pageSize": 20, "totalItems": 1, "totalPages": 1 } }

// GET /answers/1
{ "data": { "answerId": 1, "attemptId": 1, "attemptNo": 1, "attemptStatus": "submitted", "submittedAt": "...",
            "student": { "id": 5, "fullName": "..." }, "assessment": { "id": 1, "title": "Writing Task 1" }, "class": { "id": 1, "name": "Lớp A" },
            "question": { "assessmentQuestionId": 1, "type": "essay", "prompt": "...", "minWords": 150, "maxWords": null, "maxScore": 9, "explanation": "Band 7 answers describe the main trends.",
                          "rubric": { "version": 1, "scale": { "min": 0, "max": 9, "step": 0.5 },
                                      "criteria": [ { "key": "task_response", "label": "Task Achievement / Response" }, { "key": "coherence_cohesion", "label": "Coherence and Cohesion" },
                                                    { "key": "lexical_resource", "label": "Lexical Resource" }, { "key": "grammatical_range_accuracy", "label": "Grammatical Range and Accuracy" } ] } },
            "answer": { "text": "The chart compares ...\n\nOverall, ...", "wordCount": 19, "savedAt": "..." },
            "grading": { "status": "pending", "rubricScores": null, "score": null, "feedback": null, "gradedBy": null, "gradedAt": null },
            "canGrade": true } }

// PATCH /answers/1/grade
// Body
{ "rubricScores": { "task_response": 7, "coherence_cohesion": 6.5, "lexical_resource": 6.5, "grammatical_range_accuracy": 7 }, "feedback": "Clear overview. Add more data comparisons." }
// 200: cùng cấu trúc GET /answers/1, với
"grading": { "status": "graded", "rubricScores": { "task_response": 7, "coherence_cohesion": 6.5, "lexical_resource": 6.5, "grammatical_range_accuracy": 7 }, "score": 6.75,
             "feedback": "Clear overview. Add more data comparisons.", "gradedBy": { "id": 3, "fullName": "..." }, "gradedAt": "2026-12-01T10:00:00.000Z" }
// 422 điểm sai (ví dụ 6.25 không phải bội của 0,5): details[0] = { "field": "rubricScores.lexical_resource", "message": "Score must be a multiple of 0.5." }
```

### 11.3 Quy tắc cần biết

- Điểm câu = (trung bình 4 tiêu chí / 9) × `question.maxScore`; ví dụ (7 + 6,5 + 6,5 + 7) / 4 = 6,75: `maxScore 9` ra 6,75, `maxScore 18` ra 13,5. **Không** làm tròn kiểu band.
- Lượt chỉ chuyển sang **`graded`** (và chính sách `after_grading` mới mở cho học viên) khi **mọi** câu chấm tay của lượt đã chấm. Chấm xong một câu mà lượt còn câu khác thì lượt ở trạng thái "đã chấm một phần".
- **Essay bỏ trống không có trong hàng đợi** (0 điểm tự động).
- Nhiều giáo viên có thể chấm các câu khác nhau của cùng một lượt cùng lúc; server tính lại tổng đúng (có test đồng thời trên MySQL).

## 12. Speaking: nộp tệp ghi âm/video, giáo viên nghe và chấm, tệp nhận xét (`file_submission`, M9c)

### 12.1 Học viên: việc FE cần làm

- [ ] **Câu `type: "file_submission"`**: hiển thị `content.prompt` và khu vực ghi âm/tải lên. Hướng dẫn lấy từ `content`: `maxFiles` (số tệp tối đa), `allowedExtensions` (loại tệp: mp3, wav, mp4, webm), `maxDurationSeconds` (thời lượng gợi ý, **chỉ để hiển thị**: server không đo được độ dài, chỉ chặn theo dung lượng tối đa của hệ thống nên **FE nên tự kiểm tra thời lượng phía client**).
- [ ] **Quy trình nộp 2 bước** (học viên ghi âm bằng `MediaRecorder` hoặc chọn tệp có sẵn):
  1. `POST /files` (multipart/form-data: `file`, `purpose=submission`) → response có `data.id`. Hiện thanh tiến độ tải lên.
  2. `PUT /attempts/:attemptId/answers/:assessmentQuestionId/files/:fileId` (không body) → gắn tệp vào câu; response trả toàn bộ danh sách tệp hiện có của câu. Gọi lại là an toàn (idempotent).
  Muốn bỏ/thay tệp: `DELETE` cùng đường dẫn (gỡ khỏi câu), rồi tải tệp mới.
- [ ] **Hiển thị tệp đã nộp** từ `question.files` (`[{ fileId, name, extension, mimeType, sizeBytes }]`; `[]` nếu chưa có), kể cả khi tải lại trang. Cho học viên **nghe lại**: `POST /files/:fileId/access-url` rồi gán `url` vào thẻ `<audio>`/`<video>` (xem mục 1, phần audio).
- [ ] **Câu `file_submission` không có văn bản:** `answer` luôn `null`; đừng gọi autosave văn bản cho câu này (422 kể cả `null`).
- [ ] **Xử lý lỗi gắn tệp:** 409 `FILE_LIMIT_REACHED` (đã đủ `maxFiles`: yêu cầu gỡ bớt), 409 `FILE_ALREADY_USED` (tệp đang gắn ở câu khác: hiếm), 409 `ATTEMPT_CLOSED` (đã nộp/hết giờ: `GET /attempts/:id` rồi chuyển sang màn hình đã nộp), 422 (sai loại tệp: hiển thị `allowedExtensions`; câu không nhận tệp), 404 (tệp không tồn tại hoặc không phải của mình).
- [ ] **Nộp bài** (`POST /attempts/:id/submit`) như mọi câu khác. **Đừng bắt học viên nộp tệp mới khi hết giờ:** tải tệp lớn có thể chậm; nên gắn tệp ngay khi tải xong và để dành thời gian cho việc đó trước khi hết giờ (sau deadline + ân hạn, gắn tệp bị từ chối).
- [ ] **Chưa nộp tệp nào = bỏ trống** (0 điểm, không chờ chấm). Nên cảnh báo trước khi nộp bài còn câu Speaking chưa có tệp.

```jsonc
// Câu trong payload làm bài (start/get). KHÔNG có rubric/điểm/nhận xét.
{ "id": 1, "number": 1, "type": "file_submission", "points": 9, "groupId": null, "answer": null, "savedAt": null, "files": [],
  "content": { "prompt": "Describe your hometown. You should say where it is, what it is like and why you like it.", "responseType": "file",
               "maxFiles": 1, "allowedExtensions": ["mp3", "wav", "mp4", "webm"], "maxDurationSeconds": 120 } }

// POST /files -> data.id (dùng làm :fileId)
{ "data": { "id": 1, "originalName": "sample.mp3", "mimeType": "audio/mpeg", "extension": "mp3", "sizeBytes": 2095, "purpose": "submission", "accessLevel": "private", "uploadedBy": 5, "createdAt": "..." } }

// PUT /attempts/1/answers/1/files/1  (200)
{ "data": { "assessmentQuestionId": 1, "files": [ { "fileId": 1, "name": "sample.mp3", "extension": "mp3", "mimeType": "audio/mpeg", "sizeBytes": 2095 } ],
            "status": "in_progress", "serverTime": "2026-12-01T09:00:00.000Z", "remainingSeconds": 1800 } }

// Gắn tệp thứ hai vào câu maxFiles = 1 (409)
{ "error": { "code": "FILE_LIMIT_REACHED", "message": "You have reached the maximum number of files for this question.", "details": [] }, "requestId": "..." }
```

### 12.2 Kết quả của câu Speaking (học viên)

Cùng cấu trúc mục 8 và 10.3. Với câu `file_submission` đã công bố: `files` (bài đã nộp), **`feedbackFiles`** (tệp nhận xét giáo viên đính kèm: hiển thị nút tải/nghe qua `access-url`), `gradingStatus`, `rubricScores` (4 tiêu chí Speaking kèm nhãn), `feedback`; **không có** `wordCount`/`correctAnswer`; `isCorrect = null`. Câu đang chờ chấm: `gradingStatus: "pending"`, `score: null` (đừng hiện 0). Tệp nhận xét **chỉ tải được khi kết quả đã công bố**; nếu giáo viên thu hồi công bố thì không tải được nữa (403), nên xử lý lỗi 403 khi xin URL.

```jsonc
// Câu Speaking trong kết quả ĐÃ công bố và đã chấm (đã rút gọn)
{ "id": 1, "number": 1, "type": "file_submission", "points": 9, "answer": null, "isCorrect": null, "score": 6.75, "maxScore": 9, "gradingStatus": "graded",
  "files": [ { "fileId": 1, "name": "sample.mp3", "extension": "mp3", "mimeType": "audio/mpeg", "sizeBytes": 2095 } ],
  "feedbackFiles": [ { "fileId": 3, "name": "sample.docx", "extension": "docx", "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "sizeBytes": 540 } ],
  "rubricScores": [ { "key": "fluency_coherence", "label": "Fluency and Coherence", "score": 7, "maxScore": 9 }, { "key": "lexical_resource", "label": "Lexical Resource", "score": 6.5, "maxScore": 9 },
                    { "key": "grammatical_range_accuracy", "label": "Grammatical Range and Accuracy", "score": 6.5, "maxScore": 9 }, { "key": "pronunciation", "label": "Pronunciation", "score": 7, "maxScore": 9 } ],
  "feedback": "Good fluency.", "gradedAt": "2026-12-01T09:10:00.000Z", "explanation": "Look for extended answers." }
```

### 12.3 Giáo viên/Admin: việc FE cần làm (bổ sung cho mục 11)

- [ ] **Hàng đợi:** với câu Speaking, mỗi dòng có **`fileCount`** (số tệp đã nộp) thay cho `wordCount`; `question.type = "file_submission"`. Cột "Độ dài" nên hiển thị theo dạng câu (số từ cho essay, số tệp cho Speaking).
- [ ] **Trang chấm bài:** `GET /answers/:answerId` có `answer.files` (tệp học viên nộp; `answer.text = null`). Mỗi tệp: nút phát (`<audio>`/`<video>` qua `POST /files/:fileId/access-url`) và nút tải. Giáo viên **chỉ xem được tệp của lớp mình phụ trách** (403 nếu khác); Admin/Manager xem được tất cả.
- [ ] **Form chấm:** dùng `question.rubric.criteria` để dựng **động** các ô điểm theo `key` (Speaking có 4 tiêu chí khác Writing: `fluency_coherence`, `lexical_resource`, `grammatical_range_accuracy`, `pronunciation`). **Đừng viết cứng** danh sách tiêu chí của Writing: gửi tiêu chí sai thì 422 (`Unknown criterion`).
- [ ] **Tệp nhận xét** (cho cả essay lẫn Speaking): hiển thị `grading.feedbackFiles`; nút **Đính kèm tệp nhận xét**: (1) `POST /files` (`purpose=feedback`) → `id`; (2) `PUT /answers/:answerId/feedback-files/:fileId` → response là chi tiết bài đã cập nhật; nút xóa gọi `DELETE` cùng đường dẫn. Tối đa **3 tệp/câu** (409 `FEEDBACK_FILE_LIMIT`). Manager chỉ xem (ẩn nút). Học viên chỉ thấy/tải tệp khi kết quả đã công bố: nên ghi chú điều này trong giao diện.
- [ ] **Cảnh báo quyền riêng tư:** bài nộp Speaking là giọng nói/hình ảnh của học viên; chỉ giáo viên phụ trách và Admin/Manager xem được. Đừng cache `url` đã ký lâu dài (hết hạn sau ít phút; xin lại khi cần).

```jsonc
// GET /grading/queue (mục Speaking)
{ "answerId": 1, "attemptId": 1, "attemptNo": 1, "submittedAt": "2026-12-01T09:10:00.000Z", "gradingStatus": "pending", "score": null, "gradedAt": null,
  "student": { "id": 5, "fullName": "..." }, "assessment": { "id": 1, "title": "Speaking Part 2" }, "class": { "id": 1, "name": "Lớp A" },
  "question": { "assessmentQuestionId": 1, "type": "file_submission", "prompt": "Describe your hometown. ...", "minWords": null, "maxWords": null, "maxScore": 9 }, "fileCount": 1 }

// PUT /answers/1/feedback-files/3 -> chi tiết bài (rút gọn phần grading)
"grading": { "feedbackFiles": [ { "fileId": 3, "name": "sample.docx", "extension": "docx", "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "sizeBytes": 540 } ],
             "status": "pending", "rubricScores": null, "score": null, "feedback": null, "gradedBy": null, "gradedAt": null }

// Điểm Speaking: PATCH /answers/1/grade
{ "rubricScores": { "fluency_coherence": 7, "lexical_resource": 6.5, "grammatical_range_accuracy": 6.5, "pronunciation": 7 }, "feedback": "Good fluency." }  // -> grading.score = 6.75 (points = 9)
```

### 12.4 Bảng quyền tải tệp (để FE biết khi nào xin `access-url` bị 403)

| Tệp | Ai tải được |
|---|---|
| Bài nộp Speaking (`submission`) | Học viên đã tải; giáo viên phụ trách lớp của đề; Admin; Manager |
| Tệp nhận xét (`feedback`) | Người tải; giáo viên phụ trách lớp; Admin; Manager; **học viên của lượt đó chỉ khi kết quả đã công bố** |
| Audio của đề Listening | Học viên đã có lượt làm của đề đó (và staff theo quy tắc tệp thường) |

Gỡ giáo viên khỏi lớp thì hết quyền xem bài nộp ngay. Giáo viên không xem được tệp chưa gắn vào bài nộp nào của lớp mình.

---

## 13. Thống kê (M10): dashboard học viên, thống kê lớp, tổng quan

**Ý đồ:** ba màn hình chỉ-đọc. BE đã tính sẵn mọi số liệu; FE chỉ hiển thị, **không tự tính lại** (tránh lệch quy tắc: lượt tốt nhất, lượt chờ chấm, công bố).

### 13.1 Việc FE cần làm
- [ ] **Dashboard học viên** (`GET /me/dashboard`, chỉ Student): thẻ "% trung bình" (`averageBestPercentage`), biểu đồ cột theo kỹ năng (`skills[]`), bảng theo đề (`assessments[]`: điểm tốt nhất, lượt mới nhất, số lượt), danh sách bài tập (`assignments[]` kèm `state` và hạn `closesAt`).
- [ ] Hiển thị `awaitingResultCount` dạng "Có N bài đang chờ công bố/chấm" (**chỉ là số lượng, không có điểm**).
- [ ] **Thống kê lớp** (`GET /classes/:classId/analytics`, Admin/Manager/giáo viên của lớp): tổng quan lớp, bảng theo đề, bảng theo học viên, theo kỹ năng, bảng tình trạng nộp bài tập (tô màu `overdue`).
- [ ] **Tổng quan hệ thống** (`GET /analytics/overview`, Admin/Manager): thẻ số người dùng theo vai trò, lớp đang hoạt động, lượt nộp 30 ngày, bài chờ chấm; biểu đồ % theo kỹ năng.
- [ ] Mọi `percentage`/`averageBestPercentage` có thể là **`null`** = chưa có dữ liệu: hiển thị "Chưa có", **không** hiển thị 0%.
- [ ] Ẩn mục menu theo vai trò (UI chỉ để tiện; BE vẫn kiểm quyền: giáo viên lớp khác 403, học viên gọi API staff 403).
- [ ] **Không hiển thị band** (hệ thống chỉ có điểm thô và %).

### 13.2 JSON mẫu (lấy từ response thật, rút gọn)
`GET /me/dashboard` (học viên, đã có 2 lượt đã công bố):
```json
{ "data": { "generatedAt": "2026-12-01T09:05:00.000Z", "averageBestPercentage": 100, "countedAssessmentCount": 2, "awaitingResultCount": 0,
  "skills": [ { "skillCode": "reading", "percentage": 100, "rawScore": 14, "maxScore": 14, "attemptCount": 2 } ],
  "assessments": [ { "id": 1, "title": "Reading mock 1", "type": "mock_test",
    "best": { "attemptNo": 2, "rawScore": 7, "maxScore": 7, "percentage": 100 },
    "latest": { "attemptNo": 2, "percentage": 100, "submittedAt": "2026-12-01T09:00:00.000Z" },
    "countedAttempts": 2, "submittedAttempts": 2 } ],
  "assignments": [ { "id": 2, "title": "Homework 1", "className": "Lớp A", "closesAt": "2026-12-01T11:00:00.000Z", "state": "submitted", "bestPercentage": 100 } ] } }
```
`GET /classes/:classId/analytics` (giáo viên của lớp), rút gọn:
```json
{ "data": { "class": { "id": 1, "code": "CLASS-A", "name": "Lớp A", "status": "active" }, "studentCount": 2, "gradedAssessmentCount": 3,
  "pendingGradingCount": 0, "averageBestPercentage": 85.7,
  "skills": [ { "skillCode": "reading", "percentage": 85.7, "rawScore": 18, "maxScore": 21, "attemptCount": 3 } ],
  "assessments": [ { "id": 1, "title": "Reading mock 1", "type": "mock_test", "closesAt": null, "studentCount": 2, "attemptedStudents": 2, "gradedStudents": 2, "pendingGradingCount": 0, "averageBestPercentage": 78.6 } ],
  "students": [ { "id": 5, "fullName": "…", "email": "student1@x.co", "gradedAssessments": 2, "averageBestPercentage": 100, "pendingGradingCount": 0, "lastSubmittedAt": "2026-12-01T09:00:00.000Z" } ],
  "assignments": [ { "id": 2, "title": "Homework 1", "closesAt": "2026-12-01T11:00:00.000Z",
    "counts": { "submitted": 1, "inProgress": 0, "notStarted": 1, "overdue": 0 },
    "students": [ { "id": 5, "fullName": "…", "state": "submitted" }, { "id": 6, "fullName": "…", "state": "not_started" } ] } ] } }
```
`GET /analytics/overview` (Admin/Manager): `{ users: { total, byRole: { admin, manager, teacher, student } }, activeClasses, recentSubmissions: { days: 30, count }, pendingGradingCount, skills: [...] }`.

### 13.3 Lưu ý hiển thị
- `state` của bài tập: `submitted` (đã nộp, kể cả tự chốt lúc hết giờ) · `in_progress` (đang làm) · `not_started` (chưa làm, còn hạn hoặc không có hạn) · `overdue` (chưa nộp và đã quá hạn).
- Số `skills[].percentage` của **lớp/dashboard** tính trên lượt tốt nhất; của **tổng quan hệ thống** tính trên mọi lượt đã chấm xong, nên hai nơi có thể lệch nhau (cố ý, xem `API_CONTRACT.md` mục "Quyết định Thống kê").
- Dữ liệu là ảnh chụp tại `generatedAt`; làm mới bằng cách gọi lại (không có realtime).

---

## 14. Thảo luận lớp (M11)

**Ý đồ:** khu hỏi đáp trong từng lớp. Quy tắc quyền nằm hết ở BE; FE chỉ dùng các cờ `permissions`/`canDelete` để ẩn/hiện nút.

### 14.1 Việc FE cần làm
- [ ] Trang **danh sách bài** của lớp (`GET /classes/:classId/discussions?page=&pageSize=&status=`): tiêu đề, `preview`, tác giả (`author.fullName`, `author.role`), `replyCount`, `lastActivityAt`, nhãn trạng thái (`closed` = đã đóng; `hidden` = chỉ staff thấy, hiển thị mờ + nhãn "Đã ẩn").
- [ ] Form **đăng bài** (`POST`, tiêu đề ≤ 200, nội dung ≤ 5000 ký tự). Hiển thị lỗi 422 theo `details[].field`.
- [ ] Trang **chi tiết bài** (`GET /discussions/:threadId`): nội dung + danh sách trả lời (cũ nhất trước, phân trang theo trả lời) + ô trả lời (≤ 3000 ký tự).
- [ ] **Hiển thị nút theo cờ:** `permissions.canReply` (ô trả lời), `canEdit` (nút Sửa), `canDelete` (nút Xóa), `canModerate` (nút Đóng/Mở/Ẩn/Hiện); từng trả lời có `canDelete`. Manager chỉ xem: không có nút nào.
- [ ] Xử lý lỗi: `409 THREAD_NOT_OPEN` (bài vừa bị đóng: tải lại và hiện thông báo), `409 CLASS_ARCHIVED`, `404` (bài đã bị ẩn/xóa: quay lại danh sách), `403`.
- [ ] **Escape nội dung** khi hiển thị (BE lưu văn bản thuần, **không lọc HTML**). Giữ xuống dòng bằng CSS (`white-space: pre-wrap`), không biến thành HTML.
- [ ] Không có đính kèm tệp, không có sửa trả lời (chỉ xóa) ở MVP.

### 14.2 JSON mẫu (lấy từ response thật)
`POST /classes/1/discussions` body `{ "title": "Câu hỏi về Task 2", "body": "Em chưa hiểu cách mở bài." }` → **201**:
```json
{ "data": { "id": 1, "classId": 1, "title": "Câu hỏi về Task 2", "body": "Em chưa hiểu cách mở bài.", "status": "open",
  "author": { "id": 5, "fullName": "…", "role": "student" }, "replyCount": 0,
  "lastActivityAt": "2026-12-01T09:00:00.000Z", "createdAt": "2026-12-01T09:00:00.000Z", "updatedAt": "2026-12-01T09:00:00.000Z",
  "permissions": { "canReply": true, "canEdit": true, "canDelete": true, "canModerate": false } } }
```
`GET /discussions/1` (học viên) → **200** (rút gọn): `data` như trên kèm `replies: [{ "id": 1, "threadId": 1, "body": "Em thử mở bài bằng câu paraphrase đề nhé.", "status": "visible", "author": { "id": 3, "fullName": "…", "role": "teacher" }, "createdAt": "2026-12-01T09:05:00.000Z", "canDelete": false }]` và `pagination` (theo trả lời).
Giáo viên đóng bài: `PATCH /discussions/1` `{ "status": "closed" }` → **200**, `permissions.canReply = false`. Trả lời tiếp → **409**:
```json
{ "error": { "code": "THREAD_NOT_OPEN", "message": "This thread is not open for replies.", "details": [] }, "requestId": "…" }
```

### 14.3 Quy tắc ngắn gọn (để FE khỏi đoán)
| Hành động | Ai làm được |
|---|---|
| Xem | Admin, Manager, giáo viên của lớp, học viên ghi danh |
| Đăng bài / trả lời | Admin, giáo viên của lớp, học viên ghi danh (Manager: không) |
| Sửa tiêu đề/nội dung bài | Chỉ **tác giả**, khi bài `open` |
| Đóng / mở lại / ẩn / hiện lại bài, ẩn/hiện trả lời | Admin + giáo viên của lớp |
| Xóa mềm bài / trả lời | Tác giả hoặc Admin/giáo viên của lớp (tác giả không tự khôi phục) |

- Bài/trả lời đã ẩn: học viên **không thấy** (404 nếu gọi thẳng); staff thấy kèm `status = "hidden"`.
- Sau khi tác giả tự xóa bài, với họ bài biến mất (404), đúng như thiết kế.

---

## 15. Import/Export Excel (M12, phần 1)

**Ý đồ:** nhập hàng loạt câu hỏi từ Excel và xuất dữ liệu ra Excel. BE kiểm tra **toàn bộ** tệp trước khi ghi; FE chủ yếu lo luồng tải lên, hiển thị **bảng lỗi theo dòng**, và tải tệp xuống.

### 15.1 Việc FE cần làm
- [ ] **Trang "Import câu hỏi"** (Admin/giáo viên): nút tải **tệp mẫu** (`GET /questions/import/template`), chọn tệp `.xlsx`, bước 1 `POST /files` (multipart, field `file`, field text `purpose=import`) → nhận `id`, bước 2 `POST /questions/import` `{ fileId, status?, dryRun? }`.
- [ ] Nên có nút **"Kiểm tra trước"** (`dryRun: true`) rồi mới **"Import"**. `status` cho câu mới: `published` (mặc định) hoặc `draft`.
- [ ] **Bảng lỗi** khi `422 IMPORT_FAILED` (hoặc `dryRun` trả `valid: false`): các cột **Sheet / Dòng / Cột / Thông báo** lấy từ `error.details[]` (hoặc `data.errors[]` của dryRun). `row` là **số dòng thật trong Excel** (người dùng mở tệp là tìm đúng dòng). Chỉ có tối đa 200 lỗi đầu: hiển thị "và N lỗi khác" nếu `errorCount` lớn hơn (`GET /imports/:id` có `errorCount`).
- [ ] Khi thành công (201): hiển thị `summary` (số nhóm/câu tạo mới, cập nhật).
- [ ] **Lịch sử import** (`GET /imports`, `GET /imports/:id`): trạng thái `completed/failed`, thời gian, số dòng, báo cáo lỗi.
- [ ] Xử lý lỗi khác: `413` (tệp > 5 MB), `422` ở field `fileId` (sai loại tệp, tệp hỏng, tệp "quá lớn khi giải nén"), `409 IMPORT_CONFLICT` (có import khác đang đổi cùng mục: cho nút **Thử lại**), `404` (tệp không phải của mình), `403`.
- [ ] **Nút "Xuất Excel"** ở ngân hàng câu hỏi (`GET /questions/export?...` kèm các bộ lọc đang chọn; Admin/Manager/giáo viên) và ở trang thống kê lớp (`GET /classes/:id/results/export`; Admin/Manager/giáo viên của lớp). Đây là **tệp tải về**: gọi kèm `Authorization` rồi lưu blob (không dùng thẻ `<a href>` thuần vì cần header token). Tên tệp lấy từ header `Content-Disposition`.
- [ ] Xuất câu hỏi có thể trả `422 EXPORT_TOO_LARGE` (quá 5000 câu): gợi ý người dùng thêm bộ lọc.
- [ ] Ẩn nút theo vai trò: học viên không thấy import/xuất; Manager chỉ thấy **xuất** (không import).
- [ ] Hướng dẫn người dùng đọc sheet **"Hướng dẫn"** trong tệp mẫu (đã mô tả từng cột); nhắc **xóa các dòng ví dụ `EXAMPLE-...`** trước khi import.

### 15.2 JSON mẫu (lấy từ response thật)
Bước 1: `POST /files` (`purpose=import`) → `201` `{ "data": { "id": 1, "purpose": "import", "extension": "xlsx", ... } }`.
Bước 2a: `POST /questions/import` `{ "fileId": 1, "dryRun": true }` → **200**:
```json
{ "data": { "dryRun": true, "valid": true, "totalRows": 3, "errorCount": 0, "errors": [],
  "summary": { "groupsCreated": 1, "groupsUpdated": 0, "questionsCreated": 2, "questionsUpdated": 0 } } }
```
Bước 2b: `POST /questions/import` `{ "fileId": 1 }` → **201**:
```json
{ "data": { "id": 1, "type": "questions", "status": "completed", "fileId": 1, "totalRows": 3, "successRows": 3, "errorCount": 0,
  "summary": { "groupsCreated": 1, "groupsUpdated": 0, "questionsCreated": 2, "questionsUpdated": 0 }, "errors": [],
  "createdBy": 3, "createdAt": "2026-12-01T09:00:00.000Z" } }
```
Tệp có lỗi → **422** (không lưu gì):
```json
{ "error": { "code": "IMPORT_FAILED", "message": "Import failed with 3 error(s); nothing was saved (job #2).",
  "details": [
    { "in": "file", "sheet": "Questions", "row": 2, "field": "answer", "message": "Answer \"Z\" is not one of the options." },
    { "in": "file", "sheet": "Questions", "row": 3, "field": "maxWords", "message": "maxWords is required for type \"fill_blank\" (1-10)." },
    { "in": "file", "sheet": "Questions", "row": 4, "field": "type", "message": "Type \"essay\" is graded by a teacher and cannot be imported from Excel; create it in the system." } ] },
  "requestId": "…" }
```
`GET /imports` → `{ "data": [ { "id": 2, "type": "questions", "status": "failed", "totalRows": 3, "successRows": 0, "errorCount": 3, "summary": null, ... }, ... ], "pagination": { ... } }` (danh sách không kèm `errors`; `GET /imports/:id` có đủ).

### 15.3 Quy tắc ngắn gọn (để FE khỏi đoán)
| Việc | Ai | Ghi chú |
|---|---|---|
| Import, tệp mẫu, lịch sử import | Admin, giáo viên | Manager/học viên 403 |
| Xuất câu hỏi (có đáp án) | Admin, Manager, giáo viên | Giáo viên: mục đã publish của mọi người + của mình |
| Xuất kết quả lớp | Admin, Manager, giáo viên của lớp | Điểm thô và %, không band |

- Cập nhật (cùng `externalId`) **không đổi trạng thái** câu. Import lại tệp cũ không tạo trùng.
- Câu **essay/file_submission không import được**; chúng nằm ở sheet `Manual` khi xuất (chỉ để xem).
- Nội dung xuất ra có thể bắt đầu bằng dấu `'` ở ô văn bản bắt đầu bằng `= + - @`: đó là **chống chèn công thức**, import sẽ gỡ lại; đừng tự xử lý.

## 16. Mật khẩu, nhật ký đăng nhập và import học viên (AUTH-06, AUTH-05, M12 phần 2)

JSON mẫu đầy đủ (lấy từ response thật): `docs/HUONG_DAN_SU_DUNG_API.md` Bước 20-22. Quy tắc: `docs/API_CONTRACT.md` các khối "Quyết định Mật khẩu..." và "Quyết định Import học viên".

### 16.1 Việc FE cần làm (checklist)

**Đổi mật khẩu (mọi vai trò):**
- [ ] Trang "Đổi mật khẩu" trong hồ sơ: `currentPassword`, `newPassword` (+ ô nhập lại ở FE), nút gửi `POST /auth/change-password`.
- [ ] **Thành công trả cả phiên mới** (`accessToken`, cookie refresh mới): thay access token đang giữ trong bộ nhớ bằng token trong response. Không cần đăng nhập lại.
- [ ] **Sai mật khẩu hiện tại là 422 (field `currentPassword`), KHÔNG phải 401**: hiển thị lỗi ngay ở ô đó. Đừng để interceptor coi là phiên hết hạn.
- [ ] Hiển thị luật mật khẩu mới: ít nhất 8 ký tự, tối đa 72 **byte** (tiếng Việt/emoji chiếm nhiều byte), phải khác mật khẩu hiện tại.
- [ ] Sau khi đổi, các thiết bị khác sẽ bị đăng xuất khi access token của chúng hết hạn (tối đa 15 phút): nói rõ trong thông báo thành công.

**Mật khẩu tạm (sau reset hoặc import):**
- [ ] Hệ thống **chưa có cờ bắt đổi mật khẩu lần đầu**. FE nên gợi ý/dẫn người dùng tới trang đổi mật khẩu (ví dụ banner sau lần đăng nhập đầu); chưa có dữ liệu để biết "đây có phải mật khẩu tạm không", nên chỉ có thể nhắc theo hướng dẫn của Admin.

**Admin: đặt lại mật khẩu** (`POST /users/:id/reset-password`, không body):
- [ ] Nút "Đặt lại mật khẩu" ở chi tiết người dùng, có hộp xác nhận.
- [ ] Hiển thị `temporaryPassword` **đúng một lần** trong hộp thoại có nút Sao chép; cảnh báo rõ "không xem lại được". Không lưu vào state lâu dài, không ghi vào log/URL.
- [ ] Ẩn nút với chính tài khoản đang đăng nhập (server trả 403).

**Admin: nhật ký đăng nhập** (tùy chọn): tab "Nhật ký đăng nhập" ở chi tiết người dùng, `GET /users/:id/login-events` (phân trang, bộ lọc thành công/thất bại).

**Admin: import học viên** (`/users/import`):
- [ ] Nút tải tệp mẫu `GET /users/import/template` (trả `.xlsx`; gọi bằng fetch có token rồi lưu file, vì link trực tiếp không gửi được header Authorization).
- [ ] Chọn tệp → `POST /files` (`purpose = import`) → **chạy thử** `POST /users/import { fileId, dryRun: true }` → hiển thị bảng lỗi (`sheet, row, field, message`) hoặc tóm tắt `summary`.
- [ ] Xác nhận → import thật. Hai cách nhận mật khẩu tạm: (a) `responseFormat: "xlsx"`: nhận **tệp** để lưu ngay (đọc `Content-Type`; lỗi 422 vẫn là JSON nên phải kiểm tra `res.ok` trước khi coi là tệp); (b) JSON mặc định: FE tự dựng bảng `accounts[]` có nút Sao chép/Tải CSV.
- [ ] Cảnh báo rõ: mật khẩu tạm **không xem lại được** sau khi đóng màn hình.
- [ ] `409 IMPORT_CONFLICT` hoặc `422` do lớp vừa đầy: cho thử lại / sửa tệp.
- [ ] Lưu ý quy mô: tối đa **500 dòng**/tệp, 5 MB.

### 16.2 Lưu ý
- Tệp import học viên **không có cột mật khẩu**; cột lạ bị từ chối.
- Email đã có tài khoản học viên chỉ được ghi danh thêm, **không bị đổi mật khẩu/họ tên**; hiển thị `created: false` / `temporaryPassword: null` cho dòng đó.
- Chỉ Admin thấy các màn trên; giáo viên/Manager không có quyền (server trả 403).

## 17. Nối API thật cho các module FE đang mock: những chỗ FE đang gọi KHÁC backend

> **Cập nhật (bản gộp FE+BE 12/2026):** phần lớn bảng dưới đã được xử lý bằng lớp adapter `frontend/src/api/real/`. Xem `docs/FE_BE_INTEGRATION.md` để biết đã nối gì và còn thiếu gì.

Các adapter "thật" trong `frontend/src/api/services.js` của 6 module (câu hỏi, đề thi, làm bài, chấm bài, thống kê, thảo luận) được viết theo hợp đồng **đề xuất** lúc backend chưa xong; backend chọn đường dẫn/body hơi khác. Bảng dưới là kết quả **đọc code** (chưa chạy FE nối BE thật), nên hãy xác nhận lại bằng Network tab khi sửa. Quy ước của dự án: **chỉ sửa trong `services.js`**, sau đó tắt từng cờ `VITE_USE_MOCK_*`.

| FE đang gọi (chế độ thật) | Backend thật | Việc cần sửa ở FE |
|---|---|---|
| `GET /me/assessments` (đề cho học viên) | Không có. Dùng `GET /assessments` (học viên chỉ thấy thông tin đề đã publish của lớp mình) và `GET /me/attempts` | Sửa `attemptsApi.available` |
| `GET /grading/attempts/:attemptId` | Không có. Luồng BE: `GET /grading/queue` rồi `GET /answers/:answerId` | Đổi mô hình chấm sang theo `answerId` |
| `PATCH /attempts/:id/answers/:aqId/grade` | `PATCH /answers/:answerId/grade` (`answerId` của bảng `attempt_answers`) | Đổi id và đường dẫn |
| `POST /grading/attempts/:id/finish` | Không có; lượt tự chuyển `graded` khi mọi câu chấm tay xong | Bỏ nút hoặc chỉ tải lại |
| `GET /assessments/:id/results` | Không có. Dùng `GET /classes/:id/analytics` và `GET /classes/:id/results/export` | Dựng trang kết quả theo lớp từ analytics |
| `GET /discussions?classId=` | `GET /classes/:classId/discussions` | Đổi đường dẫn |
| `PATCH /discussion-replies/:id` | `PATCH /discussions/:threadId/replies/:replyId` | Thêm `threadId` |
| `POST /questions/import` body `{ rows }` | Body **strict** `{ fileId, status?, dryRun? }`: upload `.xlsx` bằng `POST /files` (`purpose: "import"`) trước | Đổi từ gửi từng dòng sang upload tệp (FE hiện đọc Excel ở trình duyệt) |
| `GET /analytics/overview` | Có | Chưa đối chiếu hình dạng JSON |

Khớp (không cần sửa): `start`, `get`, `saveAnswer`, `submit`, `result`, `mine` của luồng làm bài; `/questions` và `/assessments` (CRUD, publish) về đường dẫn (tên field chưa đối chiếu từng cái).

## 18. Trắc nghiệm chọn nhiều đáp án (M9d, dạng `multiple_select`)

Quy tắc đầy đủ: `docs/API_CONTRACT.md` khối "Quyết định Trắc nghiệm chọn nhiều đáp án"; JSON mẫu: `docs/HUONG_DAN_SU_DUNG_API.md` Bước 23.

### 18.1 Checklist FE
**Màn hình làm bài (học viên):**
- [ ] Nhận dạng câu theo `type === "multiple_select"` (không dùng `responseType` để suy luận vì `multi_choice` là giá trị mới).
- [ ] Hiển thị **checkbox** (không phải radio) cho `content.options`; ghi rõ hướng dẫn "Choose **`content.selectCount`** answers".
- [ ] **Chặn chọn quá N ngay ở giao diện** (vô hiệu hóa các ô còn lại khi đã đủ N) nhưng vẫn xử lý **422 field `answer`** từ server (có thể gặp khi hai tab). Chọn **ít hơn N được phép** (điểm một phần), đừng bắt buộc đủ N khi nộp.
- [ ] Autosave: `PUT /attempts/:id/answers/:assessmentQuestionId` với `{ "answer": ["A", "C"] }` (**mảng** giá trị, không phải chuỗi nối). Bỏ hết lựa chọn: gửi `[]` hoặc `null`. Response trả lại `answer` đã chuẩn hóa theo thứ tự lựa chọn (có thể khác thứ tự bạn gửi).
- [ ] Khi tải lại lượt, `answer` của câu này là **mảng** (hoặc `null`): đừng giả định luôn là chuỗi (các dạng khác vẫn là chuỗi).
- [ ] **Đánh số:** dùng `number` và `numberEnd` do server trả: câu chiếm 2 số hiển thị "Questions 5-6", câu kế tiếp bắt đầu từ `numberEnd + 1`. Đừng tự cộng 1 mỗi câu. Bảng điều hướng câu nên có đủ N ô cho câu này (cùng trỏ về một câu).
- [ ] **Không trộn lựa chọn:** server luôn trả `options` theo thứ tự cố định cho dạng này.

**Màn hình kết quả:**
- [ ] `answer` (mảng đã chọn), `correctAnswers` (mảng đúng), `selectedCorrectCount`, `score`/`maxScore` (điểm một phần, ví dụ 1/2), `isCorrect` (`true` chỉ khi đạt **trọn** điểm). Dạng này **không có** `correctAnswer` đơn lẻ.
- [ ] Hiển thị từng lựa chọn: đúng/chọn đúng, đúng/bỏ sót, sai/đã chọn (suy ra từ `answer` và `correctAnswers`).
- [ ] `totalQuestions`/`correctCount` đếm theo **câu trong đề**, không theo số hiển thị.

**Giáo viên (soạn câu):**
- [ ] Form tạo/sửa: `options` (3-10), `selectCount` (2-5, nhỏ hơn số lựa chọn), tích chọn đúng đúng N đáp án => gửi `answerKey: { answers: [...], gradingMethod: "normalized_exact" }`. Điểm bỏ trống = N (hiển thị mặc định).
- [ ] Lỗi 422 trả `details[].field` dạng `answerKey.answers`, `content.selectCount`, `content.options`.
- [ ] Import Excel: cột `answer` ghi `B|D`; xem mẫu `GET /questions/import/template` (có dòng ví dụ).

### 18.2 Lưu ý nâng cấp
Dùng DB đã có dữ liệu: chạy `sql/04_migration_m9d_multiple_select.sql` (chỉ mở rộng ENUM, chạy lặp được). DB mới dựng từ `sql/02_schema.sql` đã có sẵn.

