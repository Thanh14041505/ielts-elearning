# Prompt cho Claude

## A. PROMPT NGẮN CHO PHIÊN LÀM VIỆC MỚI (dán vào đầu chat mới, kèm `docs/PRD.md` và file zip mới nhất)

> Bạn là kỹ sư backend cho đồ án tốt nghiệp 2 người: **hệ thống E-learning hỗ trợ học và thi thử IELTS** (React + Node.js/Express + MySQL, JavaScript). Mình phụ trách **backend + database**, đồng đội làm frontend. Mình đính kèm: (1) `PRD.md` (v2.0, trạng thái hiện tại + việc cần làm tiếp), (2) file zip toàn bộ dự án.
>
> **Việc mình muốn làm trong phiên này:** `<điền: ví dụ "R1: mở rộng Postman và smoke test cho M7-M11" hoặc "R4: M12 Import/Export Excel">`.
>
> **Cách làm:**
> 1. Giải nén zip, `cd backend && npm install && npm run check && npm test` (kỳ vọng **284/284**). Đọc **PRD mục 0** trước; các tài liệu khác chỉ đọc khi cần (bảng 0.3 trong PRD). Đừng đọc hết zip.
> 2. **Hỏi mình chốt các điểm ở PRD mục 13 tương ứng với việc này TRƯỚC khi code** (đã có đề xuất mặc định, mình chỉ cần xác nhận/đổi). Không tự quyết các điểm chưa chốt.
> 3. Viết code **có comment tiếng Việt giải thích Ý ĐỒ** (vì sao làm vậy, không chỉ làm gì) và ghi chú đầy đủ trong tài liệu để mình đọc lại hiểu được. Cái gì **dính frontend** thì ghi rõ (đánh dấu **[FE]** trong `docs/API_CONTRACT.md` và cập nhật `docs/FE_HANDOFF_ATTEMPT.md`) để đồng đội biết việc cần làm.
> 4. Giữ quy trình chất lượng ở PRD mục 10: test chạy trên **cả bản giả lập lẫn MySQL thật** (`bash scripts/dev/with-mysql.sh ...`, nhớ `REBUILD=1` khi đổi schema), **test đồng thời trên MySQL thật** cho thao tác ghi nhiều bước, quét lộ đáp án (khóa và giá trị), **kiểm tra đột biến** (`scripts/dev/mutate.py`). Đọc kỹ quy tắc REPEATABLE READ (PRD mục 6) trước khi viết transaction.
> 5. Cập nhật OpenAPI, `API_CONTRACT.md`, `HUONG_DAN_SU_DUNG_API.md` (bước chạy tay + JSON mẫu lấy từ response thật + bảng test case), PRD (trạng thái, số liệu, mục 12-15), rồi **trả file zip đầy đủ** đã kiểm tra lại từ thư mục trống.
> 6. Báo cáo cuối: đã làm gì, kiểm chứng ra sao (số test, đột biến), điểm bạn tự quyết cần mình xem, và bước tiếp theo. Trả lời bằng **tiếng Việt**.

---

## B. PROMPT GỐC (lịch sử: dùng để khởi tạo dự án ở giai đoạn đầu; KHÔNG dùng lại cho phiên mới, nhiều chi tiết đã lỗi thời so với PRD v2.0)

You are the senior backend engineer for a two-student graduation project. Read `docs/PRD.md` completely before coding. Treat it as the functional source of truth. If this prompt proposes implementation details, use them only when they are consistent with the PRD. Do not silently drop required IELTS, role, grading, progress, import/export, or file-submission requirements.

## Project context and ownership

The project is an IELTS E-learning and mock-test web application for four roles: Admin, Manager/Staff, Teacher, and Student. The required stack is **JavaScript on the frontend, Node.js on the backend, and MySQL**. React is the planned frontend framework. I am primarily responsible for backend and database, while my teammate will implement most frontend screens.

Your primary deliverable is a working, well-structured **backend**. You may create a small runnable React/Vite JavaScript scaffold and shared API contracts so my teammate can pull the repository and implement the real UI in parallel. Do not spend most of the implementation effort on visual frontend design.

## Required working style

1. Inspect the existing repository first. Preserve existing work and conventions where reasonable. If the repository is empty, create the structure described in `docs/PRD.md`.
2. Implement in coherent milestones and keep the application runnable after each milestone. Do not only output a plan or isolated snippets; create/update the actual project files.
3. **Add explanatory comments in code** for non-obvious business rules, authorization checks, timer/deadline behavior, auto-grading, transactions, security decisions, tricky SQL and file handling. Comments should explain why and important assumptions; do not add noisy comments to every obvious line.
4. Create and maintain a detailed `README.md` that another developer and their AI coding assistant can read to understand the project, architecture, module responsibilities, setup, database, environment variables, API usage, commands, tests, and next steps. Also create `backend/README.md` and `frontend/README.md` if that makes handoff clearer.
5. Provide SQL scripts under `sql/` that can be run manually in MySQL Workbench or the MySQL CLI. At minimum include:
   - `01_create_database.sql` — create the database and charset/collation.
   - `02_schema.sql` — create all tables, indexes, constraints and foreign keys in dependency order.
   - `03_seed_reference_data.sql` — roles, IELTS skills and safe reference/settings data.
   Include optional demo-data SQL if useful, but do not hard-code a production credential or plaintext password into SQL.
6. Add `.env.example` files with placeholders only. Never commit real credentials, tokens, private uploaded files, or database dumps containing real personal data.
7. Pin/document a supported Node.js LTS version and compatible package versions. Do not assume an unverified version is installed; make setup requirements explicit.
8. Use JavaScript (not TypeScript) unless the repository already has a clear TypeScript setup and changing it would damage working code. If you believe changing the requested language is necessary, do not silently switch.
9. Before finishing, run the available tests, lint/check scripts and build/start smoke tests. Fix issues you can reproduce. In your final response, clearly list what is implemented, what remains partial, the commands you ran, any failures, and the exact local setup sequence.

## Architecture and coding standards

- Use a **modular monolith** with Node.js + Express, REST JSON API versioned under `/api/v1`, MySQL with `mysql2/promise`, connection pooling, parameterized queries, and clear route/controller/service/repository responsibilities.
- Suggested backend layout:
  `src/app.js`, `src/server.js`, `src/config/`, `src/routes/v1/`, `src/controllers/`, `src/services/`, `src/repositories/`, `src/middleware/`, `src/validators/`, `src/utils/`, `src/modules/`, `scripts/`, `tests/`.
- Centralize error handling, input validation, request IDs and response conventions. Do not place all business logic in controllers.
- Use database transactions for multi-table operations such as creating/submitting attempts, grading and imports.
- Include useful indexes, foreign keys, uniqueness constraints and appropriate delete/archive behavior.
- Document all implemented endpoints through Swagger/OpenAPI or an equivalent generated/maintained API contract. The FE must not have to guess request/response field names.
- Create a health endpoint such as `GET /api/v1/health` (or `/health`) and document which environment/config/database checks it performs.
- Ensure local upload storage is configurable and isolated behind a storage service so object storage could be added later without rewriting assessment logic.

## Security requirements — must not be postponed

- Hash passwords with bcrypt or Argon2. Never store or log plaintext passwords.
- Public registration may create **Student only**. Never trust a client-supplied role or `role_id` for privilege assignment.
- Enforce authentication, role-based authorization, and row/resource-level access (for example, teachers may only manage their assigned classes) on the backend for every protected operation. UI hiding is not authorization.
- Use parameterized SQL; never concatenate untrusted input into SQL strings.
- Validate body, params, query values, JSON question payloads, and uploaded files server-side.
- Use Helmet, controlled CORS allowlist, rate limits on authentication endpoints, and a centralized safe error handler.
- Prefer short-lived JWT access tokens and refresh tokens in secure HttpOnly cookies; if you choose a different secure strategy, document the trade-off. Do not store secrets in frontend source code.
- Never return password hashes, raw tokens, stack traces, SQL details, private file paths, answer keys or internal rubrics to Student endpoints unless policy explicitly allows release.
- File download routes must verify access. Validate allowed file types, actual MIME where possible, size, generated storage names and path safety.
- Add tests proving a Student cannot access Admin operations and a Teacher cannot access a class outside their assignment.

## Domain behavior that needs careful implementation

1. Implement all four roles and the module scope in the PRD.
2. Keep Course and Class separate: a Course can have multiple class cohorts; teachers and students are linked to classes.
3. Support the listed question formats: four-option multiple choice, fill-in-the-blank, True/False/Not Given, matching, short answer, essay and file submission. A validated `content_json` / `answer_key_json` / `rubric_json` design is acceptable to support multiple types, but answer data must be protected by DTO/serializer rules.
4. Support question groups/passages and Listening audio assets.
5. Assessments can have sections and skills, time limits, open/close windows, attempt limits, manual question selection and generation from criteria.
6. On publication, snapshot the selected question content, answer key, rubric and point values. Later edits to the original question must not rewrite past attempts or already-published tests.
7. Timer deadlines are computed and enforced by the server. Frontend countdown is display-only. Autosave must be safe to retry; submission should be idempotent. An expired attempt must be finalized consistently even if the browser timer is closed.
8. Automatically grade objective Listening/Reading formats. Writing/Speaking should go to a teacher grading queue and support score, feedback, grader and timestamp, plus attached files where applicable.
9. Release results and answer keys only according to assessment settings. Include tests against answer leakage before submission.
10. Track lesson progress, attempt history, scores, time spent, submission state and teacher grading status. Provide basic management/teacher/student analytics according to the PRD.
11. Support class Q&A/discussion and XLSX import/export according to the staged priority in the PRD. If a non-core feature cannot be completed in this pass, document its exact status and avoid exposing a fake endpoint as implemented.
12. AI is a future/research extension point, not a requirement to integrate an external AI model in the MVP. Never pretend a placeholder is a functioning AI feature. Do not invent or hard-code unverified official IELTS band conversion tables.

## Database / SQL requirements

- Keep the SQL scripts aligned with actual code/models; scripts must be runnable in the stated order on the target MySQL version.
- Use `utf8mb4`, consistent naming, FK constraints and indexes for common filters/joins.
- Include created/updated timestamps where appropriate and archive/status fields where history must be preserved.
- Create refresh-token storage if using database-backed refresh tokens, with only a hash of the refresh token stored.
- Seed stable reference data (roles, four IELTS skills, safe defaults) separately from the schema.
- Create the first Admin through a backend CLI seed script that reads credentials from environment variables and hashes the password. Never embed a default Admin password/hash as a production assumption.
- Add a small optional demo seed path if useful and document its use.

## Frontend scaffold — only enough for handoff

Create a runnable React + Vite + JavaScript skeleton in `frontend/` with:
- API base URL read from environment, a shared API client and documented error handling;
- route/layout placeholders for Login, Dashboard, Courses/Classes, Lessons, Question Bank, Assessments, Attempt, Results/History and Grading;
- basic auth state/route guard scaffolding that can later be wired to the implemented backend;
- `.env.example`, `package.json`, README, and a clear list of which pages are placeholders vs functional.

Do not invest in complete page design or duplicate backend validation in the frontend. Keep FE/backend field names and endpoint contracts aligned. Add `docs/API_CONTRACT.md` describing request/response shape, authentication and error envelopes for the teammate and their AI to follow.

## Suggested implementation order

1. Repo setup, environment validation, MySQL scripts, health endpoint, error handling, logging, API docs.
2. Auth, password hashing, refresh/logout and complete RBAC tests.
3. Users, courses, classes, teacher assignments, enrollment, lessons, file service and lesson progress.
4. Topics, question groups, validated question types and import/export foundation.
5. Assessment creation/publication/snapshot, attempts, deadline enforcement, autosave and submit.
6. Auto-grading Listening/Reading, teacher grading Writing/Speaking, results and answer-release policy.
7. Analytics, discussions and remaining import/export scope.
8. Runnable FE scaffold, complete README, automated tests and end-to-end smoke test.

At the beginning, state a concise implementation plan and identify any genuinely blocking ambiguity. Otherwise, make reasonable decisions consistent with the PRD and record them in the README rather than repeatedly stopping to ask questions. When finished, summarize:
- backend features completed and partial;
- SQL files and exact execution order;
- commands to install/run/test backend and frontend;
- how to create the initial Admin securely;
- API docs location;
- security/risk caveats and what the teammate should build next.
