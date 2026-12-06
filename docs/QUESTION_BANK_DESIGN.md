# Thiết kế ngân hàng câu hỏi (phần nền, đã kiểm chứng bằng dữ liệu demo)

Trạng thái: schema DB, validate 7 dạng câu hỏi (3 dạng ban đầu + `matching`, `short_answer` ở M9a + `essay` ở M9b + `file_submission` ở M9c), serializer chống lộ đáp án và bộ import demo đã xong và có test.
**API đã có** (xem `API_CONTRACT.md`, Swagger `/api/v1/docs` và `HUONG_DAN_SU_DUNG_API.md` bước 10): kỹ năng, chủ đề, nhóm câu hỏi, câu hỏi 7 dạng, lọc/tìm kiếm, lưu trữ, quyền sở hữu.
Tài liệu này mô tả cấu trúc dữ liệu để FE và BE thống nhất.

## Mô hình

- **Nhóm câu hỏi** (`question_groups`): đoạn đọc / audio / hướng dẫn dùng chung cho nhiều câu. Có `external_id` ổn định.
- **Câu hỏi** (`questions`): thuộc một nhóm (tùy chọn), có `group_position` (số thứ tự câu trong nhóm), `question_type`, `difficulty`,
  `content_json` (phần học viên được thấy), `answer_key_json` (đáp án, **không bao giờ** gửi cho học viên), `explanation`.
- Mỗi bộ trong file demo = 1 nhóm. `duration_seconds`, `test_type`, `assessment_type` thuộc về **đề thi** (assessment) và chưa được dùng.

## `content_json` (JSON bên trong dùng camelCase)

```jsonc
// multiple_choice (2-8 lựa chọn, giá trị không trùng)
{ "prompt": "What was the main reason ...?", "responseType": "single_choice",
  "options": [ { "value": "A", "text": "To create ..." }, { "value": "B", "text": "..." } ] }

// true_false_not_given: đúng 3 lựa chọn, TRUE/FALSE/NOT GIVEN hoặc YES/NO/NOT GIVEN
{ "prompt": "The wetland site was previously used for housing.", "responseType": "single_choice",
  "options": [ { "value": "TRUE", "text": "TRUE" }, { "value": "FALSE", "text": "FALSE" }, { "value": "NOT GIVEN", "text": "NOT GIVEN" } ] }

// fill_blank: giới hạn số từ là HƯỚNG DẪN hiển thị cho học viên ("không quá N từ")
{ "prompt": "The pilot restoration project began in ______.", "responseType": "text", "maxWords": 1, "placeholder": "Enter a year" }
```

## `answer_key_json` (chỉ staff)

```jsonc
{ "answer": "FALSE", "acceptedAnswers": ["FALSE"], "gradingMethod": "normalized_exact" }
// fill_blank thêm "maxWords" (phải bằng content.maxWords)
```
Chấm `normalized_exact`: bỏ khoảng trắng thừa, không phân biệt hoa/thường. `acceptedAnswers` phải gồm `answer`, không trùng nhau,
và (với điền từ) mỗi đáp án không vượt `maxWords`.

## Quy tắc chống lộ đáp án

- Mọi schema `.strict()`: không thể lẫn field lạ (vd `correct: true`) vào `content_json`.
- API trả câu hỏi cho học viên chỉ được dùng `toStudentQuestion` / `toStudentGroup` (danh sách trắng field). Test kiểm tra cả 20 câu demo ở mọi cấp field.
- Học viên **không** nhận: `answerKey`, `acceptedAnswers`, `explanation`, `difficulty`, `status`, `externalId`, id file audio nội bộ.

## Kết quả kiểm chứng bằng dữ liệu demo

- 20/20 câu hợp lệ **sau khi sửa 2 chỗ** trong dữ liệu: `listen-q04` và `listen-q07` có đáp án chấp nhận vượt giới hạn số từ của chính câu (xem `demo-data/README.md`).
- Dữ liệu demo chỉ có 3 dạng câu hỏi: 4 TFNG, 4 trắc nghiệm, 12 điền từ.

## Quan hệ với đề thi

Đề thi **không đọc lại** câu hỏi gốc sau khi publish: nội dung, đáp án, điểm và đoạn đọc/audio được sao chép (snapshot) vào đề. Sửa hoặc lưu trữ câu hỏi/nhóm ở đây không làm đổi đề đã publish. Chỉ câu hỏi `published` mới dùng được để publish đề. Xem `ASSESSMENT_DESIGN.md`.

## Mô hình quyền (đã chốt)

Admin toàn quyền; Manager chỉ đọc; Teacher tạo mới, thấy mục đã publish của mọi người và mục của mình, chỉ sửa mục của mình; học viên không vào được ngân hàng.
PRD nói "giáo viên có quyền ngân hàng câu hỏi chung nếu Admin cấp": hiện mọi giáo viên đều có quyền này; nếu cần cấp theo từng người thì đó là một quyết định mới.

## Cần quyết định trước khi làm 4 dạng còn lại

PRD yêu cầu thêm `matching`, `short_answer`, `essay`, `file_submission`. **Đã chốt (người dùng đồng ý các mặc định đề xuất) và đã cài:** `matching` và `short_answer` (M9a, xem mục "Dạng matching và short_answer" ở cuối file). **`essay` (M9b) và `file_submission` (M9c) đã cài** (xem các mục "Dạng essay" và "Dạng file_submission" ở cuối file). **`multiple_select` (trắc nghiệm nhiều đáp án, M9d) đã cài** (xem mục "Dạng multiple_select" ở cuối file). Quyết định đã chốt:

1. **matching** ✅ M9a: mỗi mục cần ghép là **một câu riêng** có danh sách tiêu đề (options) và **một đáp án đúng**; một tiêu đề được dùng cho nhiều mục, có thể có tiêu đề gây nhiễu; lựa chọn **không bị trộn**. Ghép cặp 1-1 trong một câu có điểm một phần: hoãn.
2. **short_answer** ✅ M9a: cấu trúc và cách chấm **giống hệt** `fill_blank` (`maxWords`, `acceptedAnswers`, `normalized_exact`); chỉ khác là câu hỏi đứng riêng, không có ô trống `______`.
3. **essay (Writing)** ✅ M9b: học viên gõ trong bài (không đính kèm tệp); `minWords` đặt theo từng câu (gợi ý Task 1 = 150, Task 2 = 250) và **không chặn nộp**; rubric 4 tiêu chí IELTS Writing (Task Achievement/Response, Coherence and Cohesion, Lexical Resource, Grammatical Range and Accuracy), mỗi tiêu chí 0-9 bước 0,5; điểm câu = trung bình 4 tiêu chí quy theo `points` (mặc định 9), giữ 2 chữ số thập phân, không làm tròn kiểu band.
4. **file_submission (Speaking)** ✅ M9c: tải ghi âm/video `mp3, wav, mp4, webm` (quy tắc upload `submission` đã có sẵn, tối đa `MAX_UPLOAD_SIZE_MB`), mặc định 1 tệp/câu; thời lượng tối đa chỉ là hướng dẫn hiển thị (server không đo được độ dài, chặn bằng dung lượng); rubric 4 tiêu chí IELTS Speaking (Fluency and Coherence, Lexical Resource, Grammatical Range and Accuracy, Pronunciation); giáo viên được phân công lớp + Admin chấm, Manager chỉ xem; đề công khai (không thuộc lớp) chỉ Admin chấm.
5. **Trắc nghiệm nhiều đáp án** (chọn 2/3) ✅ M9d: mỗi đáp án đúng 1 điểm (mỗi đáp án được `points/N`), không trừ điểm sai, không tính thứ tự, bị chặn nếu chọn nhiều hơn N; chiếm N số câu hiển thị. Đây là chỗ duy nhất có điểm một phần trong các dạng tự chấm.
6. **Điểm từng câu:** `points` mặc định 1; IELTS Reading/Listening thường 1 điểm/câu. Chuyển điểm thô sang band chỉ làm khi có bảng quy đổi đã xác minh.

## Dạng matching và short_answer (M9a)

**Ý đồ chung:** hai dạng này đều *tự chấm*, nên được thiết kế để **tái dùng tối đa** cơ chế đã có thay vì tạo thêm đường xử lý riêng. Nhờ vậy mọi bảo đảm cũ (không lộ đáp án, snapshot bất biến, chấm trong transaction, công bố theo chính sách) tự động áp dụng cho chúng. Chỗ duy nhất quyết định "dạng nào xử lý theo kiểu nào" là `backend/src/modules/questionBank/questionTypes.js`: dạng **chọn đáp án** (`multiple_choice`, `true_false_not_given`, `matching`) và dạng **gõ chữ** (`fill_blank`, `short_answer`). Thêm dạng mới chỉ cần sửa ở đó (và schema), test sẽ bắt những chỗ còn lại.

### matching (ghép tiêu đề với đoạn văn)
```jsonc
// Mỗi mục cần ghép (vd "Paragraph B") là MỘT câu hỏi riêng; danh sách tiêu đề lặp lại ở mỗi câu của nhóm.
// content (học viên thấy)
{ "prompt": "Which heading fits paragraph B?", "responseType": "single_choice",
  "options": [ { "value": "i", "text": "The origins of the river" }, { "value": "ii", "text": "A surprising discovery" }, "... tối đa 20 lựa chọn" ] }
// answerKey (CHỈ staff thấy)
{ "answer": "iii", "acceptedAnswers": ["iii"], "gradingMethod": "normalized_exact" }
```
- **Vì sao mỗi mục là một câu:** chấm độc lập từng mục (đúng một mục vẫn được điểm mục đó), tái dùng được toàn bộ cơ chế chọn đáp án (autosave kiểm tra giá trị, chấm, kết quả từng câu), và không cần thêm schema "cặp ghép". Đổi lại danh sách tiêu đề bị lặp ở mỗi câu; FE chỉ cần dùng một dropdown cho mỗi mục (không cần đọc danh sách chung).
- **Vì sao lựa chọn không bị trộn:** nhãn tiêu đề (i, ii, iii...) cố định theo đề IELTS thật; trộn làm học viên khó tìm và không giống đề thật. (`shuffleOptions` của đề chỉ ảnh hưởng `multiple_choice`.)
- **Dùng lại một tiêu đề cho nhiều mục** được phép (hai mục có thể cùng đáp án `i`), và có thể có tiêu đề gây nhiễu (nhiều lựa chọn hơn số mục). Không có ràng buộc "mỗi tiêu đề dùng đúng một lần" ở cấp câu hỏi vì mỗi câu độc lập; nếu một đề cần ràng buộc đó thì là chuyện soạn đề.
- Giới hạn 20 lựa chọn (trắc nghiệm thường là 8) vì danh sách tiêu đề IELTS thường 6-10 mục cộng vài tiêu đề gây nhiễu.

### short_answer (trả lời ngắn)
```jsonc
// content
{ "prompt": "What is the oldest bridge in the city called?", "responseType": "text", "maxWords": 2, "placeholder": "No more than TWO words" }
// answerKey
{ "answer": "Smith Bridge", "acceptedAnswers": ["Smith Bridge", "Smith"], "maxWords": 2, "gradingMethod": "normalized_exact" }
```
- **Vì sao dùng chung cấu trúc với `fill_blank`:** khác biệt thật sự chỉ ở *trình bày* (câu hỏi đứng riêng, không có ô trống `______`). Dùng cùng schema/cách chấm tránh hai dạng "gần giống nhau" mà lệch quy tắc theo thời gian. Quy tắc chấm: xem `autoGrade.js` (chuẩn hóa NFC, bỏ khoảng trắng thừa, không phân biệt hoa/thường, giữ dấu câu và dấu tiếng Việt). Kết quả đã công bố có kèm `acceptedAnswers` (vì có nhiều cách viết đúng); dạng chọn đáp án chỉ hiện một đáp án đúng.

### Quy tắc kỹ năng
Hai dạng đều là dạng tự chấm nên **chỉ hợp lệ cho `listening`/`reading`** (giống ba dạng cũ). Quy tắc này nằm ở `questionBankService.assertPayload`; M9b/M9c sẽ phải tách theo dạng khi thêm `essay` (chỉ Writing) và `file_submission` (chỉ Speaking).

## Dạng essay (M9b, Writing, giáo viên chấm)

**Ý đồ:** essay là dạng đầu tiên **không có đáp án chuẩn**: điểm do giáo viên nhập theo các tiêu chí. Vì vậy nó khác hẳn hai họ trước (chọn đáp án, gõ chữ) và được tách thành họ thứ ba trong `questionTypes.js` (`MANUAL_GRADED_TYPES`). Mọi thứ khác (snapshot, publish, autosave, nộp, công bố theo chính sách) dùng lại cơ chế cũ.

```jsonc
// POST /questions  (kỹ năng phải là writing; KHÔNG gửi answerKey; KHÔNG gửi rubric)
{ "skillCode": "writing", "type": "essay", "difficulty": "medium", "status": "published",
  "content": { "prompt": "The chart shows ... Summarise the information.", "responseType": "long_text", "minWords": 150, "maxWords": 400, "placeholder": "Write at least 150 words" },
  "explanation": "Gợi ý/đáp án mẫu cho giáo viên khi chấm." }
// Response (staff): points = 9 (mặc định), answerKey = null, và rubric do server gắn:
"rubric": { "version": 1, "scale": { "min": 0, "max": 9, "step": 0.5 },
            "criteria": [ { "key": "task_response", "label": "Task Achievement / Response" }, { "key": "coherence_cohesion", "label": "Coherence and Cohesion" },
                          { "key": "lexical_resource", "label": "Lexical Resource" }, { "key": "grammatical_range_accuracy", "label": "Grammatical Range and Accuracy" } ] }
```

- **Vì sao `minWords` không chặn nộp:** IELTS trừ điểm bài ngắn (Task Achievement/Response) chứ không cấm nộp; học viên có thể nộp dở khi hết giờ. Nên chỉ là hướng dẫn hiển thị và giáo viên thấy số từ khi chấm.
- **Vì sao rubric do server gắn, không cho client tự đặt:** mọi câu essay dùng cùng bộ 4 tiêu chí IELTS để chấm nhất quán và điểm so sánh được giữa các đề; cũng loại bỏ cả một lớp dữ liệu sai (tiêu chí lạ, thang điểm lạ). Rubric được lưu ở cột `rubric_json` của câu và **sao vào `rubric_snapshot_json` lúc publish**, nên bài đã làm luôn được chấm theo bộ tiêu chí lúc ra đề dù sau này mặc định thay đổi.
- **Vì sao `answerKey` phải trống (SQL NULL):** để không ai nhầm essay là có chấm tự động. Gửi `answerKey` thật bị 422. (`answer_key_json` là SQL NULL, không phải JSON `null`: chi tiết được kiểm tra trên MySQL thật.)
- **`points` mặc định 9** (các dạng tự chấm mặc định 1) vì điểm câu = trung bình tiêu chí / 9 × `points`: với 9 điểm thì điểm câu chính là trung bình tiêu chí. Task 2 thường đặt 18 (tính gấp đôi Task 1).
- **Quy tắc kỹ năng:** essay chỉ hợp lệ cho `writing`; dạng tự chấm chỉ cho `listening`/`reading` (`questionTypes.allowedSkillsFor`).
- **Giới hạn bài viết khi làm bài:** tối đa 20.000 ký tự, giữ nguyên văn (xuống dòng, khoảng trắng); chuỗi toàn khoảng trắng coi là bỏ trống.

## Dạng file_submission (M9c, Speaking, giáo viên chấm)

**Ý đồ:** `file_submission` là dạng thứ hai chấm tay (cùng họ với essay: không có đáp án chuẩn, rubric do server gắn) nhưng câu trả lời là **tệp**, không phải văn bản. Vì vậy nó có thêm họ nhỏ `FILE_TYPES` trong `questionTypes.js` và câu trả lời nằm ở bảng `attempt_files` (không phải `answer_json`).

```jsonc
// POST /questions (kỹ năng phải là speaking; KHÔNG gửi answerKey, KHÔNG gửi rubric)
{ "skillCode": "speaking", "type": "file_submission", "difficulty": "medium", "status": "published",
  "content": { "prompt": "Describe your hometown.", "responseType": "file", "maxFiles": 1, "allowedExtensions": ["mp3", "wav", "mp4", "webm"], "maxDurationSeconds": 120 },
  "explanation": "Gợi ý cho giáo viên khi chấm." }
// maxFiles (mặc định 1, tối đa 3) và allowedExtensions (mặc định cả 4) được ĐIỀN SẴN khi lưu, nên nội dung đọc ra luôn đầy đủ.
// Response (staff): points = 9, answerKey = null, rubric Speaking: fluency_coherence, lexical_resource, grammatical_range_accuracy, pronunciation (0-9, bước 0,5)
```

- **Vì sao điền sẵn giá trị mặc định lúc lưu:** snapshot lúc publish sao nguyên nội dung câu; nếu mặc định chỉ "suy ra lúc đọc" thì đổi mặc định sau này sẽ làm đổi luật của bài đã làm. Lưu tường minh giữ luật cố định.
- **Vì sao `maxDurationSeconds` chỉ là hướng dẫn:** server không đo được độ dài ghi âm (không có `ffprobe`, và không muốn thêm phụ thuộc nhị phân ngoài). Chặn thực tế là dung lượng (`MAX_UPLOAD_SIZE_MB`). FE kiểm tra thời lượng phía client.
- **Vì sao chỉ mp3/wav/mp4/webm:** khớp quy tắc upload `submission` đã có và là các định dạng trình duyệt ghi/phát được; không cho tài liệu (pdf/docx) vì Speaking cần giọng nói.
- **Rubric Speaking cùng thang và cùng công thức với Writing** để giáo viên chấm hai kỹ năng theo một cách và để toàn bộ cơ chế chấm tay dùng chung (chỉ khác bộ tiêu chí). Rubric được sao vào snapshot lúc publish như essay.
- **Quy tắc kỹ năng:** `file_submission` chỉ cho `speaking`, `essay` chỉ cho `writing`, dạng tự chấm chỉ cho `listening`/`reading` (`questionTypes.allowedSkillsFor`); thông báo lỗi nêu đúng kỹ năng được phép của từng dạng.

## Dạng multiple_select (M9d)

**Ý đồ:** IELTS có các câu "Choose TWO letters, A-E" (chọn 2 trong 5, đôi khi 3 trong 7). Về dữ liệu đây không phải "trắc nghiệm một đáp án nhiều lần": câu trả lời là **một tập** giá trị, điểm có thể một phần, và hai (ba) số câu hiển thị thuộc về cùng một câu hỏi. Vì vậy là một dạng riêng chứ không nhét vào `multiple_choice`.

| Mục | Quy tắc |
|---|---|
| `content` | `{ prompt, responseType: "multi_choice", options (3-10), selectCount (N, 2-5, < số lựa chọn) }` |
| `answerKey` | `{ answers: [N giá trị khác nhau trong options], gradingMethod }`; không có `answer`/`acceptedAnswers` |
| Điểm | `points` mặc định N; mỗi đáp án đúng `points/N`; **không trừ điểm sai**; làm tròn 2 chữ số |
| Làm bài | câu trả lời là **mảng**, tối đa N phần tử, không trùng, lưu theo thứ tự lựa chọn của câu; ít hơn N được phép |
| Chấm | điểm một phần; `isCorrect` chỉ khi trọn điểm; chọn quá N (dữ liệu sửa tay) = 0 |
| Hiển thị | chiếm N số (`number`..`numberEnd`); `totalQuestions` vẫn đếm theo câu |
| Trộn | KHÔNG trộn lựa chọn (nhãn A-E được tham chiếu trong đề) |
| Kết quả | `correctAnswers` (mảng), `selectedCorrectCount`; không có `correctAnswer` đơn |
| Excel | `answer` = nhãn đúng ngăn cách bằng `|` (vd `B|D`); N = số nhãn; `points` bỏ trống = N |

**Cố ý KHÔNG làm:** trừ điểm khi chọn sai (IELTS không trừ); chấm "đúng thứ tự"; chọn nhiều hơn N rồi lấy N đầu (chặn ngay ở lúc lưu để học viên biết mình sai chỗ nào).

