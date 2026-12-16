# Prompt cho AI (bàn giao phiên làm việc mới)

Dùng khi đưa zip này cho một AI để code tiếp. **Mục A** dán vào đầu chat (điền 1 dòng việc cần làm). **Mục B** là danh sách việc tiếp theo kèm dòng việc viết sẵn. **Mục C** là bản đồ "việc gì thì đọc file nào" (để tốn ít token nhất). **Mục D** là lệnh kiểm chứng, **mục E** là các bẫy đã gặp.
Prompt gốc cũ (đã lỗi thời): `docs/archive/PROMPT_GOC_LICH_SU.md`, đừng dùng.

---

## A. PROMPT NGẮN (dán vào đầu chat mới, đính kèm file zip)

> Bạn là kỹ sư full-stack cho đồ án tốt nghiệp 2 người: **hệ thống E-learning học và thi thử IELTS** (React + Vite ở `frontend/`, Node.js + Express ở `backend/`, MySQL 8 hoặc MariaDB 10.11; JavaScript). Repo gồm cả FE và BE đã nối với nhau. Mình phụ trách backend + database, đồng đội làm frontend; mình đọc/viết **tiếng Việt**.
>
> **Việc phiên này:** `<điền: ví dụ "R9: sửa lỗi sau khi mình bấm thử giao diện (mình sẽ dán lỗi)" hoặc "R10: kiểm tra đột biến + Postman cho code mới v2.7">`
>
> **Cách làm (giữ token thấp):**
> 1. Giải nén zip. Chỉ đọc `docs/PRD.md` **từ đầu đến hết mục 0.4** (trạng thái, việc tiếp theo, bản đồ tài liệu). Mọi file khác chỉ đọc khi việc cần, theo bảng ở `CLAUDE_PROMPT.md` mục C. **Không đọc cả zip, không đọc nguyên `API_CONTRACT.md`, `HUONG_DAN_SU_DUNG_API.md`, `FE_HANDOFF_ATTEMPT.md` (rất lớn)**: dùng `grep -n` rồi đọc đúng đoạn.
> 2. Chạy `cd backend && npm install && npm run check && npm run lint && npm test` (kỳ vọng **305/305**) và `cd ../frontend && npm install && npx vite build` để xác nhận nền sạch. Chỉ in phần cuối của output (`| tail`), đừng dán output dài.
> 3. Nếu việc có điểm chưa chốt ở PRD mục 13, **hỏi mình xác nhận trước khi code** (đã có đề xuất mặc định). Đừng tự quyết các điểm chưa chốt.
> 4. Sửa bằng **patch nhỏ** (str_replace/đoạn nhỏ), không viết lại cả file; không đọc lại file vừa sửa trừ khi cần. Code có **comment tiếng Việt giải thích Ý ĐỒ** (vì sao, không chỉ làm gì). Hợp đồng FE↔BE chỉ đổi ở `frontend/src/api/real/*` và `docs/API_CONTRACT.md` (đánh dấu **[FE]**).
> 5. SQL mới phải chạy được trên **cả MySQL 8 và MariaDB** (mục E). Kiểm chứng đủ theo mục D tương ứng với phần đã đổi; **nói rõ cái gì chưa kiểm chứng** (đặc biệt: bạn không bấm thử được giao diện trình duyệt).
> 6. Cập nhật tài liệu liên quan (OpenAPI nếu đổi API, `API_CONTRACT.md`, `docs/FE_BE_INTEGRATION.md`, PRD: trạng thái/số liệu/mục 0.1). Cuối cùng **trả zip đầy đủ** (loại `node_modules`, `dist`, `.env`, `storage`), đã giải nén sạch và kiểm tra lại.
> 7. Báo cáo cuối **ngắn**, tiếng Việt: đã làm gì, kiểm chứng ra sao (số test), điểm bạn tự quyết cần mình xem, bước tiếp theo.

---

## B. Việc tiếp theo (thứ tự đề xuất; chi tiết ở `docs/PRD.md` mục 0.1 và 12)

| # | Việc | Dòng viết sẵn để điền vào mục A |
|---|---|---|
| R9 | Sửa lỗi sau khi bấm thử giao diện thật (P0 trước bảo vệ) | `R9: mình vừa bấm thử giao diện và gặp lỗi sau, hãy tái hiện bằng tools/e2e-fe-be (nếu liên quan API) rồi sửa. Lỗi: <màn hình, thao tác, thông báo/ảnh, request trong Network tab>` |
| R10 | Chất lượng cho code mới v2.7 | `R10: kiểm tra đột biến cho code mới của v2.7 (nhận xét chung, tạo/thay cấu trúc đề, nhóm kèm câu con, kết quả theo đề, summaries, submissionsByDay, scoreBands), thêm Postman nhóm 20 + smoke, thêm test đồng thời MySQL cho replaceStructure/createGroupWithQuestions, và cập nhật các mẫu đột biến cũ bị lệch` |
| R11a | FE: màn lịch sử import | `R11: thêm màn lịch sử import (GET /imports, GET /imports/:id) cho Admin/giáo viên, kèm kiểm tra trong tools/e2e-fe-be` |
| R11b | FE: sửa cả bộ ghép nối | `R11: cho sửa CẢ BỘ ghép nối cùng lúc (thêm/bớt mục, đổi danh sách tiêu đề). Hỏi mình hợp đồng BE trước (cần endpoint cập nhật nhóm + câu con trong một transaction?)` |
| R11c | Sắp xếp lại section/câu trong đề nháp | `R11: UI + (nếu cần) API sắp xếp lại thứ tự section/câu trong đề nháp; ưu tiên dùng PUT /assessments/:id/structure đã có` |
| M14 | Hoàn thiện bảo vệ | `M14: rà audit log phủ thao tác nhạy cảm, rate limit dùng chung (Redis hoặc DB) nếu cần, kiểm chứng Windows, và rà kịch bản demo ở docs/HUONG_DAN_CHAY_VA_DEMO.md` |
| Tính năng mới | Bất kỳ yêu cầu mới | Mô tả ngắn + người dùng nào + màn hình/API; AI phải hỏi các điểm chưa chốt trước |

---

## C. Bản đồ đọc tiết kiệm token: "việc gì thì đọc gì"

Luôn đọc: `docs/PRD.md` mục 0 → 0.4. Còn lại chỉ đọc theo việc (dùng `grep -n` tìm đúng đoạn, đọc theo khoảng dòng):

| Việc thuộc loại | Đọc thêm (và chỉ đoạn liên quan) |
|---|---|
| Sửa FE / hợp đồng FE↔BE | `docs/FE_BE_INTEGRATION.md` (nhỏ, đọc hết), adapter tương ứng `frontend/src/api/real/<module>Real.js`, `frontend/src/api/services.js`, page liên quan |
| Thêm/sửa endpoint BE | luồng `routes/v1/<x>Routes.js` → `controllers` → `services/<x>Service.js` → `repositories/<x>Repository.js` **và** `backend/tests/helpers/memoryRepos.js` (bản giả lập phải cùng hợp đồng); validator trong `validators/`; OpenAPI `src/docs/openapi.js` |
| Thiết kế đề thi/làm bài/chấm | `docs/ASSESSMENT_DESIGN.md`, PRD mục 5-6 (bất biến, REPEATABLE READ) trước khi viết transaction |
| Dạng câu hỏi | `docs/QUESTION_BANK_DESIGN.md`, `backend/src/modules/questionBank/questionSchemas.js`, `questionTypes.js` |
| Quy tắc API đã chốt | `docs/API_CONTRACT.md`: chỉ `grep -n` đúng endpoint/mục |
| Chạy tay/kịch bản demo | `docs/HUONG_DAN_CHAY_VA_DEMO.md`; `docs/HUONG_DAN_SU_DUNG_API.md` chỉ khi cần JSON mẫu của một bước (**133 KB, tuyệt đối không đọc hết**) |
| Schema DB | `sql/02_schema.sql` (grep tên bảng), `docs/SQL_REVIEW.md` |
| Lỗi môi trường | PRD mục 14 |

Quy tắc chung để ít token: (1) `grep -n`/`sed -n 'a,bp'` thay vì đọc cả file; (2) pipe test qua `| tail -n 15`; (3) sửa bằng patch nhỏ, nhiều thay đổi gom vào một lệnh; (4) không dán lại nội dung file dài vào câu trả lời; (5) không viết lại tài liệu lớn, chỉ sửa đúng dòng; (6) báo cáo cuối ngắn.

---

## D. Lệnh kiểm chứng (từ thư mục gốc repo)

| Mục đích | Lệnh | Kỳ vọng |
|---|---|---|
| Nền sạch (không cần DB) | `cd backend && npm run check && npm run lint && npm test` | 168 file, lint sạch, **305/305** |
| DB thật: MySQL 8 | `cd backend && REBUILD=1 bash scripts/dev/with-mysql.sh npm run test:integration` | **305/305** |
| DB thật: MariaDB | `cd backend && REBUILD=1 bash scripts/dev/with-mariadb.sh npm run test:integration` | **305/305** |
| FE build | `cd frontend && npm install && npx vite build` | build sạch |
| Tích hợp FE↔BE (giả lập) | `cd tools/e2e-fe-be && npm install && bash run-all.sh` | **99** kiểm tra, 6 ✅ |
| Tích hợp FE↔BE (DB thật) | `cd backend && REBUILD=1 bash scripts/dev/with-mysql.sh bash -c 'cd ../tools/e2e-fe-be && REAL=1 bash run-all.sh'` | **99** |
| Smoke | bật server + `npm run seed:admin`, rồi `npm run smoke` (đặt `AUTH_RATE_LIMIT_MAX` cao) | **155/155** |
| Postman | server cổng **4000**, `cd docs/postman && npx newman run ielts-api.postman_collection.json -e ielts-local.postman_environment.json --env-var adminPassword=... --working-dir .` | **310 request / 452 kiểm tra, 0 lỗi** |
| Đột biến | `python3 backend/scripts/dev/mutate.py --check` rồi chạy mẫu liên quan (xem PRD mục 14, mỗi mẫu cần DB ~40-70 giây) | mọi mẫu bị bắt |

Chỉ chạy các dòng liên quan phần đã đổi trong lúc làm; chạy **đủ bộ** một lần trước khi trả zip.

---

## E. Bẫy đã gặp (đọc nhanh, tránh mất thời gian)

- **SQL chỉ chạy được trên MySQL 8 là lỗi thật** (người dùng dùng MariaDB và gặp 500): không dùng `FOR SHARE`, `FOR UPDATE OF`, `INSERT ... AS new`, `CAST(... AS JSON)`; dùng `LOCK IN SHARE MODE`, `VALUES(col)`, truy vấn con. Test chỉ-giả-lập không bắt được.
- **Bản giả lập (`memoryRepos.js`) phải cùng hợp đồng với repository MySQL**: thêm hàm repo mới thì thêm ở cả hai.
- **Không có trình duyệt trong sandbox**: giao diện chỉ kiểm chứng tới `vite build` + `tools/e2e-fe-be`; luôn nói "chưa bấm thử giao diện".
- **Tiến trình nền bị dừng giữa các lệnh**: bật DB/server và chạy test trong **cùng một lệnh** (`with-mysql.sh bash -c '...'`). `REBUILD=1` đặt **trước** `bash`. Một lệnh tối đa ~300 giây.
- `cut -c`/`head -c` cắt giữa ký tự tiếng Việt gây lỗi UTF-8: đọc bằng Python hoặc công cụ xem tệp. `pkill -f <tên>` có thể tự giết shell nếu lệnh chứa tên đó: dùng `pkill -x`.
- Postman/URL ký trỏ cứng `localhost:4000`: server phải ở cổng 4000, chạy newman từ `docs/postman` với `--working-dir .`. Đăng nhập bị giới hạn (`AUTH_RATE_LIMIT_MAX` mặc định 20/15 phút) nên khi test nhiều lần phải tăng.
- **FE:** page đọc dữ liệu theo hình dạng của mock; BE khác thì sửa adapter `api/real/*`, không sửa page. `POST /assessments/:id/sections` trả về **cả đề** (không phải riêng section). Field text `purpose` phải đặt **trước** field `file` khi upload multipart. Mô hình `matching` của mock (items/options/pairs) khác BE (mỗi mục một câu trong nhóm).
- Sau khi sửa `sql/`: dựng lại DB (`REBUILD=1`), cập nhật bản giả lập và nhắc người dùng dựng lại DB của họ. Chưa có hệ migration.
- Zip trả về **không** chứa `.env`, `node_modules`, `dist`, `storage`.
